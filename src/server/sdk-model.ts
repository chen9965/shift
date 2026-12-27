import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { APICallError, streamText, isStepCount, jsonSchema, tool, type ModelMessage } from 'ai';
import { history, instructions, ToolLoopGuard } from './api-model.js';
import { EndpointFailure, sameOriginFetch } from './provider-endpoints.js';
import type { Profile } from './connections.js';
import type { Event } from './protocol.js';
import { checkpoint, runTool, toolsFor, type Context } from './tools.js';
import { StreamSample } from './stream-metrics.js';

export async function sdkTurn(
  ctx: Context,
  p: Profile,
  key: string | undefined,
  events: Event[],
  skill: string,
) {
  let failedStatus: number | null = null;
  const scopedFetch: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('User-Agent', 'Shift');
    // The provider SDKs accept an explicit empty key for self-hosted endpoints.
    if (!key) {
      headers.delete('x-api-key');
      headers.delete('x-goog-api-key');
    }
    const url = input instanceof Request ? input.url : input;
    await checkpoint(ctx, 'model.request', {});
    const res = await sameOriginFetch(url, { ...init, headers });
    failedStatus = res.ok ? null : res.status;
    if (res.ok) ctx.responseStarted?.();
    return res;
  };
  const settings = { baseURL: p.baseUrl!, apiKey: key ?? '', fetch: scopedFetch };
  const model =
    p.kind === 'anthropic-messages'
      ? createAnthropic(settings)(p.model)
      : createGoogleGenerativeAI(settings)(p.model);
  const loopGuard = new ToolLoopGuard();
  let anyProgress = false;
  const tools = Object.fromEntries(
    toolsFor(ctx).map(({ function: spec }) => [
      spec.name,
      tool({
        description: spec.description,
        inputSchema: jsonSchema<Record<string, unknown>>(spec.parameters),
        execute: async (input, options) => {
          anyProgress = true;
          const job = runTool(ctx, spec.name, input, options.toolCallId);
          ctx.pendingTools.add(job);
          try {
            let output = await job;
            const guardWarning = loopGuard.check(spec.name, JSON.stringify(input ?? {}));
            if (guardWarning) {
              try {
                const parsed = JSON.parse(output);
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                  output = JSON.stringify({ ...parsed, _shiftLoopGuard: guardWarning });
                } else {
                  output = `${output}\n\n${guardWarning}`;
                }
              } catch {
                output = `${output}\n\n${guardWarning}`;
              }
            }
            return output;
          } finally {
            ctx.pendingTools.delete(job);
          }
        },
      }),
    ]),
  );
  let delivered: ReturnType<NonNullable<Context['fileDelivery']>>;
  let lastModel = '',
    stepText = '',
    steps = 0,
    inputTotal = 0,
    outputTotal = 0,
    finished = false;
  let sample = new StreamSample(),
    partial = false;
  try {
    const result = streamText({
      model,
      system: instructions(ctx, skill),
      messages: history(events) as ModelMessage[],
      tools,
      prepareStep: ctx.adaptiveWindow ? ({ messages }) => ctx.adaptiveWindow?.notice
        ? { messages: [...messages, { role: 'user' as const, content: '[Shift execution record] ' + ctx.adaptiveWindow.notice }] }
        : {} : undefined,
      stopWhen: [ctx.adaptiveWindow
        ? async ({steps}) => !(await ctx.adaptiveWindow!.afterTools(steps.length))
        : isStepCount(40), ({ steps }) => {
        const calls = steps.at(-1)?.toolCalls;
        delivered = calls?.length === 1 && calls[0]?.toolName === 'delegate_tasks' ? ctx.fileDelivery?.() : undefined;
        return !!delivered;
      }],
      abortSignal: ctx.signal,
      maxRetries: 2,
      onError: () => {},
    });
    for await (const part of result.fullStream) {
      if (part.type === 'error') throw part.error;
      if (part.type === 'abort') {
        ctx.signal.throwIfAborted();
        throw new Error('模型连接已中断。');
      }
      if (part.type === 'start-step') {
        stepText = '';
        sample = new StreamSample();
      }
      if (part.type === 'text-start') sample.message();
      if (part.type === 'reasoning-start' || part.type === 'tool-call') sample.exclude();
      if (part.type === 'text-delta' && part.text) {
        sample.chunk();
        stepText += part.text;
        ctx.emit('assistant.delta', { text: part.text });
      }
      if (part.type === 'finish-step') {
        steps++;
        if (stepText.trim()) {
          anyProgress = true;
          ctx.emit('assistant.message', { text: stepText });
        }
        if (part.response.modelId && part.response.modelId !== lastModel) {
          lastModel = part.response.modelId;
          ctx.emit('model', { provider: p.label, model: lastModel, requestedModel: p.model });
        }
        inputTotal += part.usage.inputTokens ?? 0;
        outputTotal += part.usage.outputTokens ?? 0;
        if (part.usage.outputTokenDetails.reasoningTokens) sample.exclude();
        const speed = sample.metric(part.usage.outputTokens);
        partial ||= part.usage.inputTokens === undefined || part.usage.outputTokens === undefined;
        if (part.usage.inputTokens !== undefined || part.usage.outputTokens !== undefined)
          ctx.emit('usage', {
            ...(part.usage.inputTokens !== undefined ? { inputTokens: inputTotal } : {}),
            ...(part.usage.outputTokens !== undefined ? { outputTokens: outputTotal } : {}),
            ...speed,
            source: p.label + ' · usage' + (speed.rateMethod ? ' · 本机接收窗口估算' : '') + (partial ? ' · 仅已报告轮次' : ''),
          });
      }
      if (part.type === 'finish') {
        if (part.finishReason === 'tool-calls' && delivered) {
          ctx.emit('assistant.message', delivered);
          finished = true;
          continue;
        }
        if (ctx.adaptiveWindow?.stopped)
          throw new Error('候选达到进度检查点（' + steps + ' 次调用），已停止追加资源。');
        if (part.finishReason !== 'stop' && !(part.finishReason === 'length' && anyProgress))
          throw new Error(steps >= 40 ? '单轮已达到 40 次模型调用。' : '模型输出停止：' + part.finishReason);
        if (!stepText.trim() && !anyProgress) throw new Error('模型返回了空结果。');
        finished = true;
      }
    }
    if (!finished) throw new Error('模型连接提前断开。');
  } catch (error) {
    ctx.signal.throwIfAborted();
    if (failedStatus) {
      const data = APICallError.isInstance(error)
        ? (error.data as { error?: { message?: string } } | undefined)
        : undefined;
      throw new EndpointFailure(
        failedStatus,
        typeof data?.error?.message === 'string' ? data.error.message : undefined,
        key,
      );
    }
    const message = error instanceof Error ? error.message : '模型协议返回错误。';
    throw new Error((key ? message.split(key).join('[redacted]') : message).slice(0, 600));
  }
}
