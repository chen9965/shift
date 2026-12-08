// Only the research operator supplies endpoint and credentials. The experiment never reads desktop profiles.
export async function completion(base, key, model, prompt, limit, timeoutSeconds, onText) {
  const started = performance.now();
  const record = {
    requestedModel: model,
    reportedModel: null,
    inputTokens: null,
    outputTokens: null,
    providerCost: null,
    costUsd: null,
    costSource: 'unavailable',
    responseId: null,
    finish: null,
    status: null,
    text: '',
    error: null,
  };
  const headers = { authorization: 'Bearer ' + key, 'content-type': 'application/json' };
  const accept = async (event, streaming) => {
    if (event.error)
      throw new Error(
        'Gateway response error: ' + String(event.error.type || event.error.code || 'upstream'),
      );
    if (typeof event.id === 'string') record.responseId = event.id;
    if (typeof event.model === 'string') record.reportedModel = event.model;
    const choice = event.choices?.[0];
    const text = streaming ? choice?.delta?.content : choice?.message?.content;
    if (typeof text === 'string' && text) {
      record.text += text;
      await onText(text);
    }
    if (choice?.finish_reason) record.finish = choice.finish_reason;
    const usage = event.usage;
    if (!usage) return;
    if (Number.isSafeInteger(usage.prompt_tokens)) record.inputTokens = usage.prompt_tokens;
    if (Number.isSafeInteger(usage.completion_tokens))
      record.outputTokens = usage.completion_tokens;
    if (typeof usage.cost === 'number' && Number.isFinite(usage.cost))
      record.providerCost = usage.cost;
    const usd = usage.cost_usd ?? (usage.currency === 'USD' ? usage.cost : null);
    if (typeof usd === 'number' && Number.isFinite(usd) && usd >= 0) {
      record.costUsd = usd;
      record.costSource = 'reported';
    }
  };
  try {
    const response = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutSeconds * 1000),
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: limit,
        stream: true,
        stream_options: { include_usage: true },
      }),
    });
    record.status = response.status;
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Gateway HTTP ' + response.status);
    }
    if (/application\/json/i.test(response.headers.get('content-type') || '')) {
      await accept(await response.json(), false);
    } else {
      const decoder = new TextDecoder();
      let pending = '';
      async function line(input) {
        if (!input.startsWith('data:')) return;
        const data = input.slice(5).trim();
        if (data && data !== '[DONE]') await accept(JSON.parse(data), true);
      }
      for await (const chunk of response.body) {
        pending += decoder.decode(chunk, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const fragment of lines) await line(fragment);
      }
      await line(pending + decoder.decode());
    }
    if (!record.finish) throw new Error('Missing provider finish reason');
  } catch (e) {
    record.error = e instanceof Error ? e.message : 'Gateway request failed';
  }
  return { ...record, elapsedMs: Math.round(performance.now() - started) };
}
