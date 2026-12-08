import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { executable, runnerEnv, type Profile, type Runner } from './connections.js';
import { history, instructions } from './api-model.js';
import {
  workspaceFile,
  toolsFor,
  runTool,
  normalizeApprovalOutcome,
  type ApprovalMeta,
  type Context,
} from './tools.js';
import {
  assessShellStringRisk,
  isSensitiveWorkspacePath,
  suggestShellCommandRule,
} from './approval-policy.js';
import { clientInfo, Lines, Rpc, type Wire } from './runner-transport.js';
import type { Event } from './protocol.js';
import { StreamSample } from './stream-metrics.js';
import { codexActivityStatus } from './activity.js';

function isWithinWorkspace(root: string, candidatePath: string): boolean {
  if (!root || !candidatePath) return false;
  const resolved = path.resolve(root, candidatePath);
  const rel = path.relative(path.resolve(root), resolved);
  if (!rel || rel === '.' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel))) {
    return !/(?:^|[\\/])\.git(?:[\\/]|$)/i.test(rel);
  }
  return false;
}

function classifyAcpToolCall(toolCall: Wire | undefined, root: string): ApprovalMeta {
  const kind = String(toolCall?.kind ?? '').toLowerCase();
  const title = String(toolCall?.title ?? '').toLowerCase();
  const rawInput = (toolCall?.rawInput ?? {}) as Record<string, unknown>;
  const locations = Array.isArray(toolCall?.locations) ? toolCall.locations : [];

  if (kind === 'read' || kind === 'search' || /^(?:read|list|glob|grep|search)\b/i.test(title)) {
    const paths = [
      typeof rawInput.path === 'string' ? rawInput.path : null,
      typeof rawInput.file_path === 'string' ? rawInput.file_path : null,
      ...locations.map((loc: Wire) => (typeof loc?.path === 'string' ? loc.path : null)),
    ].filter((v): v is string => !!v);
    if (!paths.length || paths.every((p) => isWithinWorkspace(root, p))) {
      return { action: 'read', risk: 'read', filePath: paths[0] };
    }
    return { action: 'other', risk: 'dangerous', riskReason: '试图读取工作区外路径', filePath: paths[0] };
  }
  if (kind === 'edit' || kind === 'write' || /^(?:edit|write|create|patch|modify)\b/i.test(title)) {
    const paths = [
      typeof rawInput.path === 'string' ? rawInput.path : null,
      typeof rawInput.file_path === 'string' ? rawInput.file_path : null,
      ...locations.map((loc: Wire) => (typeof loc?.path === 'string' ? loc.path : null)),
    ].filter((v): v is string => !!v);
    if (paths.some((p) => !isWithinWorkspace(root, p))) {
      return { action: 'write_file', risk: 'dangerous', riskReason: '试图写入工作区外路径或 .git 目录', filePath: paths[0] };
    }
    const sensitive = paths.find((p) => isSensitiveWorkspacePath(p));
    if (sensitive) {
      return {
        action: 'write_file',
        risk: 'dangerous',
        riskReason: '涉及敏感凭据或环境配置文件，需手动确认',
        filePath: sensitive,
      };
    }
    return { action: 'write_file', risk: 'write', filePath: paths[0] };
  }
  const cmdText =
    typeof rawInput.command === 'string'
      ? rawInput.command
      : typeof rawInput.cmd === 'string'
        ? rawInput.cmd
        : Array.isArray(rawInput.args)
          ? [String(rawInput.program || ''), ...rawInput.args.map(String)].join(' ').trim()
          : '';
  if (kind === 'execute' || cmdText || /^(?:bash|shell|exec|run|terminal)/i.test(title)) {
    const assessed = assessShellStringRisk(cmdText || title, root);
    const suggestedRule = suggestShellCommandRule(cmdText, assessed.risk);
    return {
      action: 'run_command',
      risk: assessed.risk,
      riskReason: assessed.reason,
      commandText: cmdText || title,
      suggestedRule,
    };
  }
  return { action: 'other', risk: 'write' };
}

function promptFor(ctx: Context, events: Event[], skill: string, dynamicTools: boolean) {
  const messages = history(events);
  const current = messages.pop();
  return [
    instructions(ctx, skill, dynamicTools),
    messages.length
      ? 'Previous conversation and recorded tool results (JSON):\n' + JSON.stringify(messages)
      : '',
    'Current user message:\n' + (current?.content || ''),
  ]
    .filter(Boolean)
    .join('\n\n');
}
function publicPlan(ctx: Context, items: Wire[]) {
  ctx.emit('plan.updated', {
    items: items.map((item) => ({
      text: String(item.step ?? item.content ?? ''),
      status:
        item.status === 'completed'
          ? 'completed'
          : ['in_progress', 'inProgress'].includes(item.status)
            ? 'in_progress'
            : 'pending',
    })),
  });
}
function summary(value: unknown) {
  return (typeof value === 'string' ? value : JSON.stringify(value ?? '')).slice(0, 40000);
}
async function codexTurn(io: Lines, ctx: Context, p: Profile, cwd: string, prompt: string) {
  const rpc = new Rpc(io, false);
  let rootThread = '';
  const threads = new Map<string, { sample: StreamSample; tools: Map<string, string> }>();
  function trackThread(id: string) {
    if (!threads.has(id)) threads.set(id, { sample: new StreamSample(), tools: new Map() });
  }
  let result!: (v: void) => void, failed!: (e: Error) => void;
  const complete = new Promise<void>((resolve, reject) => {
    result = resolve;
    failed = reject;
  });
  void complete.catch(() => {});
  rpc.request = async (m, a) => {
    if (m === 'item/tool/call') {
      if (a.threadId !== rootThread && ['delegate_tasks', 'collect_results', 'read_handoff', 'read_task_input', 'model_info'].includes(a.tool))
        return { contentItems:[{ type:'inputText', text:'此工具只属于发起这项工作的会话。' }], success:false };
      const work = runTool(ctx, a.tool, a.arguments, a.callId);
      ctx.pendingTools.add(work);
      const out = await work.finally(() => ctx.pendingTools.delete(work));
      return {
        contentItems: [{ type: 'inputText', text: out }],
        success: !Object.hasOwn(JSON.parse(out), 'error'),
      };
    }
    if (m === 'item/commandExecution/requestApproval') {
      if (ctx.session.mode === 'plan' || !ctx.session.executionPath) return { decision: 'decline' };
      const cmdText = Array.isArray(a?.command) ? a.command.map(String).join(' ') : String(a?.command ?? a?.parsedCmd ?? '');
      const assessed = assessShellStringRisk(cmdText, ctx.session.executionPath);
      const outcome = normalizeApprovalOutcome(
        await ctx.approve('Codex Command', summary(a), {
          action: 'run_command',
          risk: assessed.risk,
          riskReason: assessed.reason,
          commandText: cmdText,
          suggestedRule: suggestShellCommandRule(cmdText, assessed.risk),
        }),
      );
      return { decision: outcome.allow ? 'accept' : 'decline' };
    }
    if (m === 'item/fileChange/requestApproval') {
      if (ctx.session.mode === 'plan' || !ctx.session.executionPath) return { decision: 'decline' };
      const outcome = normalizeApprovalOutcome(
        await ctx.approve('Codex File Change', summary(a), {
          action: 'write_file',
          risk: 'write',
        }),
      );
      return { decision: outcome.allow ? 'accept' : 'decline' };
    }
    if (m === 'item/permissions/requestApproval') return { permissions: {}, scope: 'turn' };
    throw new Error('Unsupported client request: ' + m);
  };
  rpc.notify = (m, a) => {
    if (m === 'thread/started') {
      const spawned = a.thread?.source?.subagent?.thread_spawn;
      if (spawned && threads.has(spawned.parent_thread_id) && a.thread.id) {
        trackThread(a.thread.id);
        ctx.emit('agent.activity', {
          root: rootThread,
          parent: spawned.parent_thread_id,
          child: a.thread.id,
          relation: 'spawnAgent',
          path: spawned.agent_path,
          title: spawned.agent_nickname || spawned.agent_path,
        });
      }
      return;
    }
    const thread = threads.get(a.threadId);
    if (!thread) return;
    const isRoot = a.threadId === rootThread;
    if (m === 'model/rerouted' && typeof a.toModel === 'string' && a.toModel) {
      if (isRoot)
        ctx.emit('model', { provider: p.label, model: a.toModel, requestedModel: p.model || null, fromModel: a.fromModel });
      else
        ctx.emit('agent.activity', { root: rootThread, child: a.threadId, model: a.toModel });
      return;
    }
    const item = a.item;
    if (m === 'item/completed' && item?.type === 'subAgentActivity' && item.agentThreadId) {
      trackThread(item.agentThreadId);
      ctx.emit('agent.activity', {
        root: rootThread,
        child: item.agentThreadId,
        path: item.agentPath,
        title: item.agentPath,
        model: item.model,
        status: codexActivityStatus(item.kind),
      });
    }
    if ((m === 'item/started' || m === 'item/completed') && item?.type === 'collabAgentToolCall') {
      for (const child of item.receiverThreadIds || []) {
        const state = item.agentsStates?.[child];
        if (item.tool === 'spawnAgent' && item.status !== 'completed') continue;
        if (item.tool !== 'spawnAgent' && !threads.has(child) && (!state || state.status === 'notFound'))
          continue;
        trackThread(child);
        ctx.emit('agent.activity', {
          root: rootThread,
          parent: item.senderThreadId,
          child,
          relation: item.tool,
          title: item.tool === 'spawnAgent' ? String(item.prompt || '').slice(0, 80) : undefined,
          model: item.model ?? null,
          status: state?.status === 'errored' ? 'failed' : state?.status,
        });
      }
    }
    const reportChild = (data: Wire) =>
      ctx.emit('agent.activity', { root: rootThread, child: a.threadId, ...data });
    if (!isRoot && m === 'turn/started') {
      thread.tools.clear();
      thread.sample = new StreamSample();
      reportChild({ status: 'running', plan: null, tool: null, tokensPerSecond: null, speedSource: null });
    }
    if (m === 'item/agentMessage/delta') {
      thread.sample.chunk();
      if (isRoot) ctx.emit('assistant.delta', { text: a.delta });
    }
    if (m === 'item/completed' && item?.type === 'agentMessage' && item.text) {
      thread.sample.message();
      if (isRoot) ctx.emit('assistant.message', { text: item.text });
    }
    if (
      m === 'item/started' &&
      item &&
      !['agentMessage', 'reasoning', 'userMessage'].includes(item.type)
    )
      thread.sample.exclude();
    if (
      (m === 'item/started' || m === 'item/completed') &&
      ['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch'].includes(item?.type)
    ) {
      if (!isRoot) {
        if (m === 'item/started') thread.tools.set(item.id, item.type);
        else thread.tools.delete(item.id);
        reportChild({ tool: [...thread.tools.values()].at(-1) ?? null });
      } else if (m === 'item/started')
        ctx.emit('tool.start', {
          id: item.id,
          name: item.type,
          detail: summary(item.command ?? item.query ?? item.tool ?? item.changes),
        });
      else
        ctx.emit('tool.result', {
          id: item.id,
          name: item.type,
          ...(item.type==='fileChange' && Array.isArray(item.changes) ? {fileChanges:item.changes.map((c:any)=>({path:c.path,kind:c.kind}))} : {}),
          output: summary(item.aggregatedOutput ?? item.result ?? item.changes ?? item.status),
          ok:
            !['failed', 'declined'].includes(item.status) &&
            (!('exitCode' in item) || item.exitCode === 0),
        });
    }
    if (m === 'turn/plan/updated') {
      const items = a.plan || [];
      if (isRoot) publicPlan(ctx, items);
      else {
        const completed = items.filter((i: Wire) => i.status === 'completed').length;
        reportChild({ plan: items.length ? { completed, total: items.length } : null });
      }
    }
    if (m === 'thread/tokenUsage/updated' && a.tokenUsage?.last) {
      const u = a.tokenUsage.last,
        rate = thread.sample.metric(
          typeof u.reasoningOutputTokens === 'number' ? u.outputTokens - u.reasoningOutputTokens : null,
        );
      const source = rate.tokensPerSecond
        ? 'Codex · 可见输出 token / 本机接收窗口（估算）'
        : 'Codex app-server · tokenUsage.last';
      if (isRoot)
        ctx.emit('usage', { inputTokens: a.tokenUsage.total?.inputTokens ?? u.inputTokens, outputTokens: a.tokenUsage.total?.outputTokens ?? u.outputTokens, ...rate, source: a.tokenUsage.total ? 'Codex app-server · tokenUsage.total' : source });
      else if (rate.tokensPerSecond)
        reportChild({ tokensPerSecond: rate.tokensPerSecond, speedSource: source });
      thread.sample = new StreamSample();
    }
    if (m === 'turn/completed') {
      if (!isRoot) {
        thread.tools.clear();
        reportChild({ status: a.turn.status, tool: null });
        return;
      }
      if (a.turn.status === 'completed') result();
      else failed(new Error(a.turn.error?.message || 'Codex ' + a.turn.status));
    }
  };
  await rpc.call(
    'initialize',
    {
      clientInfo: { ...clientInfo, title: 'Shift' },
      capabilities: { experimentalApi: true },
    },
    90000,
  );
  rpc.note('initialized');
  const thread = await rpc.call(
    'thread/start',
    {
      cwd,
      ephemeral: true,
      approvalPolicy: 'never',
      sandbox: 'read-only',
      ...(p.model ? { model: p.model } : {}),
      config: { 'features.shell_tool': false, 'features.apply_patch_freeform': false },
      dynamicTools: toolsFor(ctx).map((t) => ({
        type: 'function',
        name: t.function.name,
        description: t.function.description,
        inputSchema: t.function.parameters,
      })),
      developerInstructions:
        'Use only Shift-provided tools for workspace changes and commands. The user approves them in Shift.',
    },
    90000,
  );
  rootThread = thread.thread.id;
  trackThread(rootThread);
  ctx.emit('model', {
    provider: p.label,
    model: thread.model ?? null,
    requestedModel: p.model || null,
    upstreamThreadId: rootThread,
  });
  await rpc.call(
    'turn/start',
    { threadId: rootThread, input: [{ type: 'text', text: prompt, text_elements: [] }] },
    90000,
  );
  await Promise.race([complete, io.ended]);
}
async function acpTurn(io: Lines, ctx: Context, p: Profile, cwd: string, prompt: string) {
  const rpc = new Rpc(io, true);
  const blocks: string[] = [];
  const sample = new StreamSample();
  function flush() {
    if (blocks.length) {
      sample.message();
      ctx.emit('assistant.message', { text: blocks.splice(0).join('') });
    }
  }
  rpc.request = async (m, a) => {
    if (m !== 'session/request_permission') throw new Error('Unsupported client request: ' + m);
    const options = (a.options || []) as Wire[];
    const option =
      options.find((o) => o.kind === 'allow_once') ??
      options.find((o) => o.kind === 'allow_always') ??
      options.find((o) => /^allow/i.test(String(o.kind || '')));
    const root = ctx.session.executionPath || '';
    const meta = classifyAcpToolCall(a.toolCall, root);
    const planPermitted =
      ctx.session.mode !== 'plan' ||
      meta.action === 'read' ||
      (!!ctx.allowVerifyCommands && meta.action === 'run_command' && (meta.risk === 'read' || meta.risk === 'safe-dev'));
    const allowed =
      planPermitted &&
      !!root &&
      !!option &&
      normalizeApprovalOutcome(await ctx.approve(a.toolCall?.title || p.label, summary(a.toolCall), meta)).allow;
    return {
      outcome: allowed ? { outcome: 'selected', optionId: option!.optionId } : { outcome: 'cancelled' },
    };
  };
  rpc.notify = (m, a) => {
    if (m !== 'session/update') return;
    const u = a.update;
    if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') {
      if (u.content.text) sample.chunk();
      blocks.push(u.content.text);
      ctx.emit('assistant.delta', { text: u.content.text });
    }
    if (u.sessionUpdate === 'agent_thought_chunk') sample.exclude();
    if (u.sessionUpdate === 'plan') publicPlan(ctx, u.entries || []);
    if (u.sessionUpdate === 'tool_call') {
      sample.exclude();
      flush();
      ctx.emit('tool.start', {
        id: u.toolCallId,
        name: u.title || u.kind,
        fileKind:u.kind, paths:(u.locations ?? []).map((loc:any)=>loc.path),
        detail: summary(u.rawInput || u.locations),
      });
    }
    if (u.sessionUpdate === 'tool_call_update' && ['completed', 'failed'].includes(u.status))
      ctx.emit('tool.result', {
        id: u.toolCallId,
        name: u.title || p.label,
        ok: u.status === 'completed',
        output: summary(u.rawOutput ?? u.content ?? u.status),
      });
  };
  await rpc.call(
    'initialize',
    { protocolVersion: 1, clientCapabilities: {}, clientInfo },
    90000,
  );
  const session = await rpc.call('session/new', { cwd, mcpServers: [] }, 90000);
  const modelOption = session.configOptions?.find(
    (v: Wire) => v.category === 'model' || v.id === 'model',
  );
  let effective = session.models?.currentModelId || modelOption?.currentValue || null;
  if (p.model) {
    if (session.models?.availableModels?.some((m: Wire) => m.modelId === p.model)) {
      // Google exposes exact model/effort variants here. Its config option lists families.
      if (effective !== p.model)
        await rpc.call('session/set_model', { sessionId: session.sessionId, modelId: p.model }, 90000);
      effective = p.model;
    } else if (modelOption?.options?.some((v: Wire) =>
      v.value === p.model || v.options?.some((o: Wire) => o.value === p.model))) {
      const update = await rpc.call('session/set_config_option', {
        sessionId: session.sessionId, configId: modelOption.id, value: p.model,
      }, 90000);
      effective = update.configOptions?.find((v: Wire) => v.id === modelOption.id)?.currentValue;
      if (effective !== p.model) throw new Error(p.label + ' 未确认所选模型 ' + p.model + '。');
    } else throw new Error(p.label + ' 未向此会话提供模型 ' + p.model + '。');
  }
  if (effective) ctx.emit('model', { provider: p.label, model: effective, requestedModel: p.model || null });
  if (ctx.session.mode === 'plan' || !ctx.session.executionPath) {
    const planning = session.modes?.availableModes?.find((m: Wire) => /plan|read.only/i.test(m.id));
    const option = session.configOptions?.find((v: Wire) => v.category === 'mode' || v.id === 'mode');
    const choices: Wire[] = (option?.options ?? []).flatMap((v: Wire) => v.options ?? [v]);
    const plan = choices.find((v: Wire) => /^(plan|read.only)$/i.test(v.value));
    if (planning)
      await rpc.call('session/set_mode', { sessionId: session.sessionId, modeId: planning.id }, 90000);
    else if (plan && option) {
      if (option.currentValue !== plan.value)
        await rpc.call('session/set_config_option', { sessionId: session.sessionId, configId: option.id, value: plan.value }, 90000);
    } else if (ctx.session.mode === 'plan' || p.kind === 'opencode') throw new Error(p.label + ' 未提供只读模式。');
  }
  const r = await rpc.call('session/prompt', {
    sessionId: session.sessionId,
    prompt: [{ type: 'text', text: prompt }],
  });
  flush();
  if (r.stopReason !== 'end_turn') throw new Error(p.label + ' · ' + r.stopReason);
  if (r.usage) {
    if (typeof r.usage.thoughtTokens === 'number' && r.usage.thoughtTokens > 0) sample.exclude();
    const speed = sample.metric(r.usage.outputTokens);
    ctx.emit('usage', {
      inputTokens: r.usage.inputTokens,
      outputTokens: r.usage.outputTokens,
      ...speed,
      source: p.label + ' ACP · prompt.usage' + (speed.rateMethod ? ' · 本机接收窗口估算' : ''),
    });
  }
}
async function claudeTurn(io: Lines, ctx: Context, p: Profile, prompt: string) {
  let done!: (v: void) => void, fail!: (e: Error) => void;
  const complete = new Promise<void>((r, j) => {
    done = r;
    fail = j;
  });
  void complete.catch(() => {});
  let saw = false,
    sample = new StreamSample();
  let reportedModel: string | null = null;
  io.onMessage = (m) => {
    const model =
      m.type === 'system' && m.subtype === 'init' ? m.model :
      m.type === 'assistant' && !m.error && !m.isSynthetic ? m.message?.model :
      m.type === 'stream_event' && m.event?.type === 'message_start' ? m.event.message?.model : null;
    if (typeof model === 'string' && model && model !== reportedModel) {
      reportedModel = model;
      ctx.emit('model', { provider: p.label, model, requestedModel: p.model || null });
    }
    if (m.type === 'control_request') {
      const r = m.request || {};
      const decide = async () => {
        if (r.subtype !== 'can_use_tool') {
          io.send({
            type: 'control_response',
            response: { subtype: 'error', request_id: m.request_id, error: 'Unsupported request' },
          });
          return;
        }
        const root = ctx.session.executionPath || '';
        const toolName = String(r.tool_name || '');
        const toolInput = (r.input && typeof r.input === 'object' ? r.input : {}) as Record<string, unknown>;
        const readTools = new Set(['Read', 'Glob', 'Grep', 'LS']);
        const writeTools = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
        let allow = false;
        let denyMsg = '未授权此操作。';

        if (!root) {
          allow = false;
        } else if (toolName === 'TodoWrite') {
          allow = true;
        } else if (readTools.has(toolName)) {
          const targetPath =
            typeof toolInput.file_path === 'string'
              ? toolInput.file_path
              : typeof toolInput.path === 'string'
                ? toolInput.path
                : null;
          if (!targetPath) {
            allow = true;
          } else if (toolName === 'Read') {
            allow = await workspaceFile(root, targetPath).then(() => true, () => false);
            if (!allow) denyMsg = '拒绝读取工作区以外或受保护路径。';
          } else {
            allow = isWithinWorkspace(root, targetPath);
            if (!allow) denyMsg = '拒绝检索工作区以外或受保护路径。';
          }
        } else if (writeTools.has(toolName)) {
          const targetPath =
            typeof toolInput.file_path === 'string'
              ? toolInput.file_path
              : typeof toolInput.notebook_path === 'string'
                ? toolInput.notebook_path
                : '';
          if (ctx.session.mode === 'plan') {
            allow = false;
            denyMsg = '计划模式只读，不允许修改文件。';
          } else if (!targetPath || !isWithinWorkspace(root, targetPath)) {
            allow = false;
            denyMsg = '拒绝写入工作区以外或 .git 目录。';
          } else {
            const sensitive = isSensitiveWorkspacePath(targetPath);
            const writeRisk = sensitive ? 'dangerous' : 'write';
            const writeReason = sensitive ? '涉及敏感凭据或环境配置文件，需手动确认' : undefined;
            const outcome = normalizeApprovalOutcome(
              await ctx.approve(
                toolName,
                JSON.stringify({
                  ...toolInput,
                  risk: writeRisk,
                  ...(writeReason ? { riskReason: writeReason } : {}),
                }),
                {
                  action: 'write_file',
                  risk: writeRisk,
                  riskReason: writeReason,
                  filePath: targetPath,
                },
              ),
            );
            allow = outcome.allow;
            if (!allow && outcome.reason) denyMsg = outcome.reason;
          }
        } else if (toolName === 'Bash') {
          const cmd = typeof toolInput.command === 'string' ? toolInput.command : '';
          const assessed = assessShellStringRisk(cmd, root);
          const suggestedRule = suggestShellCommandRule(cmd, assessed.risk);
          if (ctx.session.mode === 'plan' && (!ctx.allowVerifyCommands || (assessed.risk !== 'read' && assessed.risk !== 'safe-dev'))) {
            allow = false;
            denyMsg = '计划/只读模式不允许执行该命令。';
          } else {
            const outcome = normalizeApprovalOutcome(
              await ctx.approve(
                toolName,
                JSON.stringify({
                  ...toolInput,
                  risk: assessed.risk,
                  ...(assessed.reason ? { riskReason: assessed.reason } : {}),
                  ...(suggestedRule ? { suggestedRule } : {}),
                }),
                {
                  action: 'run_command',
                  risk: assessed.risk,
                  riskReason: assessed.reason,
                  commandText: cmd,
                  suggestedRule,
                },
              ),
            );
            allow = outcome.allow;
            if (!allow && outcome.reason) denyMsg = outcome.reason;
          }
        } else if (ctx.session.mode !== 'plan') {
          const outcome = normalizeApprovalOutcome(
            await ctx.approve(toolName, JSON.stringify(toolInput), { action: 'other', risk: 'write' }),
          );
          allow = outcome.allow;
          if (!allow && outcome.reason) denyMsg = outcome.reason;
        }
        io.send({
          type: 'control_response',
          response: {
            subtype: 'success',
            request_id: m.request_id,
            response: allow
              ? { behavior: 'allow', updatedInput: r.input }
              : { behavior: 'deny', message: denyMsg },
          },
        });
      };
      void decide().catch(fail);
      return;
    }
    if (m.type === 'stream_event' && m.event?.type === 'message_start') sample = new StreamSample();
    if (m.type === 'stream_event' && m.event?.delta?.type === 'text_delta') {
      sample.chunk();
      ctx.emit('assistant.delta', { text: m.event.delta.text });
    }
    if (
      m.type === 'stream_event' &&
      m.event?.type === 'content_block_start' &&
      m.event.content_block?.type !== 'text'
    )
      sample.exclude();
    if (m.type === 'assistant')
      for (const b of m.message?.content || []) {
        if (b.type === 'text' && b.text) {
          saw = true;
          sample.message();
          ctx.emit('assistant.message', { text: b.text });
        }
        if (b.type === 'tool_use') {
          ctx.emit('tool.start', { id: b.id, name: b.name, ...(typeof b.input?.file_path==='string' ? {filePath:b.input.file_path} : {}), detail: summary(b.input) });
          if (b.name === 'TodoWrite' && Array.isArray(b.input?.todos)) publicPlan(ctx, b.input.todos);
        }
      }
    if (m.type === 'assistant' && m.message?.usage) {
      const rate = sample.metric(m.message.usage.output_tokens);
      if (rate.tokensPerSecond)
        ctx.emit('usage', { ...rate, source: 'Claude Code · 输出 token / 本机接收窗口（估算）' });
    }
    if (m.type === 'user' && Array.isArray(m.message?.content))
      for (const b of m.message.content) {
        if (b.type === 'tool_result')
          ctx.emit('tool.result', {
            id: b.tool_use_id,
            name: 'Claude Code',
            ok: !b.is_error,
            output: summary(b.content),
          });
      }
    if (m.type === 'result') {
      if (m.usage)
        ctx.emit('usage', {
          inputTokens: m.usage.input_tokens,
          outputTokens: m.usage.output_tokens,
          ...(Number.isFinite(m.total_cost_usd) && m.total_cost_usd >= 0 ? { reportedUsd: m.total_cost_usd } : {}),
          source: 'Claude Code · result.usage',
        });
      if (m.is_error || m.subtype !== 'success')
        fail(new Error(summary(m.result || m.errors || m.subtype)));
      else {
        if (!saw && m.result) ctx.emit('assistant.message', { text: m.result });
        done();
      }
    }
  };
  io.send({
    type: 'user',
    message: { role: 'user', content: prompt },
    parent_tool_use_id: null,
    session_id: '',
  });
  await Promise.race([complete, io.ended]);
}
export async function runnerTurn(
  ctx: Context,
  p: Profile,
  events: Event[],
  skill: string,
  dataDir: string,
) {
  const kind = p.kind as Runner,
    bin = executable(kind);
  if (!bin) throw new Error('未找到 ' + p.label + ' 的官方客户端。');
  const cwd = ctx.session.executionPath || path.join(dataDir, 'scratch', ctx.session.id);
  if (!ctx.session.executionPath) await mkdir(cwd, { recursive: true });
  const prompt = promptFor(ctx, events, skill, kind === 'codex');
  const args =
    kind === 'codex'
      ? ['app-server']
      : kind === 'opencode' ? ['acp']
      : kind === 'antigravity'
        ? ['acp', '--sandbox', '--log-file', path.join(dataDir, 'acp-' + ctx.session.id + '.log')]
        : [
            '-p',
            '--verbose',
            '--input-format',
            'stream-json',
            '--output-format',
            'stream-json',
            '--include-partial-messages',
            '--permission-prompt-tool',
            'stdio',
            '--permission-mode',
            ctx.session.mode === 'plan' && !ctx.allowVerifyCommands ? 'plan' : 'default',
            '--no-session-persistence',
            '--tools',
            ctx.session.executionPath
              ? ctx.session.mode === 'plan'
                ? ctx.allowVerifyCommands
                  ? 'Read,Glob,Grep,Bash,TodoWrite'
                  : 'Read,Glob,Grep'
                : 'Read,Glob,Grep,Write,Edit,MultiEdit,Bash,TodoWrite'
              : '',
            ...(p.model ? ['--model', p.model] : []),
          ];
  const io = new Lines(bin, args, cwd, ctx.signal, runnerEnv(p));
  try {
    if (kind === 'codex') await codexTurn(io, ctx, p, cwd, prompt);
    else if (kind === 'antigravity' || kind === 'opencode') await acpTurn(io, ctx, p, cwd, prompt);
    else await claudeTurn(io, ctx, p, prompt);
  } finally {
    await io.close();
  }
}
