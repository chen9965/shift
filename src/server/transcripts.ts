import type { Data } from './protocol.js';
import { codexActivityStatus } from './activity.js';

type Entry = Record<string, any>;
interface Imported {
  kind: string;
  data: Data;
  at: number;
}
function content(input: unknown): string {
  if (typeof input === 'string') return input;
  if (!Array.isArray(input)) return '';
  return input
    .filter((b) => ['text', 'input_text', 'output_text'].includes(b?.type))
    .map((b) => b.text)
    .join('\n');
}
function normalizeModel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const model = value.trim();
  if (!model || model === '<synthetic>' || /[\x00-\x1f\x7f]/.test(model)) return null;
  return model.slice(0, 256);
}
function codexModel(r: Entry, p: Entry): string | null {
  let candidate: unknown;
  if (r.type === 'turn_context') candidate = p.model ?? r.model;
  else if (r.type === 'session_meta') candidate = p.model;
  else if (r.type === 'event_msg') {
    if (p.type === 'model_reroute') candidate = p.to_model ?? p.toModel;
    else if (p.item?.type !== 'SubAgentActivity') candidate = p.model ?? p.info?.model;
  } else if (r.type === 'response_item') {
    if (p.type === 'message' && p.role === 'assistant') candidate = p.model;
  } else if (r.turn_context && typeof r.turn_context === 'object') {
    candidate = r.turn_context.model;
  } else if (!r.type) {
    candidate = p.model ?? r.model;
  }
  return normalizeModel(candidate);
}
export function eventMapper(
  rows: Entry[],
  source: 'Codex' | 'Claude Code',
  alreadySeen: (key: string) => boolean,
  findTool: (key: string) => string | undefined,
  initialModel: string | null = null,
) {
  const events: Imported[] = [];
  const tools = new Map<string, string>();
  let currentModel = normalizeModel(initialModel);
  for (const r of rows) {
    const p = r.payload && typeof r.payload === 'object' ? r.payload : {},
      at = Date.parse(r.timestamp || '');
    const add = (kind: string, data: Data) =>
      events.push({ kind, data, at: Number.isFinite(at) ? at : 0 });
    const recordModel = (raw: unknown) => {
      const model = normalizeModel(raw);
      if (!model || model === currentModel) return;
      currentModel = model;
      add('model', { model, provider: source });
    };
    const addPlan = (items: Entry[]) =>
      add('plan.updated', {
        items: items.map((t) => ({
          text: t.step ?? t.content,
          status: t.status === 'inProgress' ? 'in_progress' : t.status,
        })),
      });
    if (source === 'Codex') {
      recordModel(codexModel(r, p));
      if (r.type === 'event_msg') {
        const item = p.item;
        if (p.type === 'item_completed' && item?.type === 'SubAgentActivity' && item.agent_thread_id) {
          add('agent.activity', {
            child: item.agent_thread_id,
            path: item.agent_path,
            title: item.agent_path,
            model: item.model,
            status: codexActivityStatus(item.kind),
          });
        }
        if (p.type === 'task_started') add('status', { status: 'running' });
        if (p.type === 'token_count') {
          const u = p.info?.last_token_usage;
          if (u)
            add('usage', {
              inputTokens: u.input_tokens,
              outputTokens: u.output_tokens,
              source: 'Codex · token_count.last_token_usage',
            });
        }
        if (p.type === 'task_complete') add('status', { status: 'completed' });
        if (p.type === 'turn_aborted') add('status', { status: 'cancelled' });
      }
      if (r.type !== 'response_item') continue;
      if (p.type === 'message' && ['user', 'assistant'].includes(p.role)) {
        const text = content(p.content);
        if (text) add(p.role + '.message', { text });
      }
      if (p.type === 'function_call' || p.type === 'custom_tool_call') {
        tools.set(p.call_id, p.name);
        add('tool.start', {
          id: p.call_id,
          name: p.name,
          detail: String(p.arguments ?? p.input ?? '').slice(0, 32000),
        });
        if (p.name === 'update_plan') {
          try {
            const args = JSON.parse(p.arguments);
            if (Array.isArray(args.plan)) addPlan(args.plan);
          } catch {}
        }
      }
      if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') {
        const name = tools.get(p.call_id) || findTool(p.call_id) || 'Codex';
        if (name === 'spawn_agent' || name === 'collaboration.spawn_agent') {
          let result;
          try {
            result = typeof p.output === 'string' ? JSON.parse(p.output) : p.output;
          } catch {
            // Only a structured, successful creation receipt establishes a collaboration edge.
          }
          const child = result?.agent_id ?? result?.task_name;
          if (typeof child === 'string' && child && !result.error)
            add('agent.activity', { child, path: result.task_name, title: result.task_name, relation: 'spawnAgent' });
        }
        // Tool output does not generally encode a process exit status.
        add('tool.result', {
          id: p.call_id,
          name,
          output: typeof p.output === 'string' ? p.output : JSON.stringify(p.output),
          ok: null,
        });
      }
    } else {
      if (r.uuid && alreadySeen('row:' + r.uuid)) continue;
      const m = r.message && typeof r.message === 'object' ? r.message : {};
      recordModel(m.model ?? r.model);
      if (!['user', 'assistant'].includes(r.type)) continue;
      const text = content(m.content);
      if (text) add(r.type + '.message', { text });
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b.type === 'tool_use') {
          tools.set(b.id, b.name);
          add('tool.start', { id: b.id, name: b.name, detail: JSON.stringify(b.input).slice(0, 32000) });
          if (b.name === 'TodoWrite' && Array.isArray(b.input?.todos)) addPlan(b.input.todos);
        } else if (b.type === 'tool_result')
          add('tool.result', {
            id: b.tool_use_id,
            name: tools.get(b.tool_use_id) || findTool(b.tool_use_id) || 'Claude Code',
            output: content(b.content),
            ok: b.is_error !== true,
          });
      }
      if (m.stop_reason === 'end_turn') add('status', { status: 'completed' });
      if (m.usage) {
        const metricId = 'usage:' + String(m.id ?? r.uuid);
        if (!alreadySeen(metricId)) {
          add('usage', {
            inputTokens: m.usage.input_tokens,
            outputTokens: m.usage.output_tokens,
            source: 'Claude Code · message.usage',
          });
        }
      }
    }
  }
  return events;
}
