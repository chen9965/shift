import { Connections, type Profile } from './connections.js';
import { apiTurn } from './api-model.js';
import { sdkTurn } from './sdk-model.js';
import { runnerTurn } from './runners.js';
import { EndpointFailure } from './provider-endpoints.js';
import { reason, type Event } from './protocol.js';
import type { Context } from './tools.js';
import type { Store } from './store.js';

export async function dispatch(
  ctx: Context,
  connections: Connections,
  selected: Profile,
  events: Event[],
  skill: string,
  store: Store,
) {
  const group = selected.kind === 'routing-group' ? connections.group(selected.id)! : null;
  const members = group?.connectionIds ?? [selected.id];
  for (const [index, id] of members.entries()) {
    ctx.signal.throwIfAborted();
    const p = { ...connections.get(id), model: selected.model };
    let accepted = false,
      actualModel: string | null = null;
    const scoped: Context = {
      ...ctx,
      modelIdentity: () => ({ requestedModel:p.model || null, reportedModel:actualModel }),
      hasFailover: () => Boolean(group && !accepted && index + 1 < members.length),
      responseStarted: () => {
        accepted = true;
      },
      emit: (kind, data) => {
        if (kind === 'model' && typeof data.model === 'string') actualModel = data.model;
        ctx.emit(kind, data);
      },
    };
    if (group) ctx.emit('route.attempt', { groupId: group.id, connectionId: p.id, model: p.model, index });
    try {
      if (p.baseUrl) {
        const run = p.kind === 'anthropic-messages' || p.kind === 'google-generative' ? sdkTurn : apiTurn;
        await run(scoped, p, connections.key(p), events, skill);
      } else await runnerTurn(scoped, p, events, skill, store.dir);
      ctx.signal.throwIfAborted();
      // Commit success with the final answer and turn status. Failed attempts
      // must still be durable before trying the next connection.
      return { connectionId: p.id, model: p.model, actualModel, groupId: group?.id };
    } catch (error) {
      ctx.signal.throwIfAborted();
      const retry =
        !!group &&
        !accepted &&
        error instanceof EndpointFailure &&
        [429, 502, 503, 504, 529].includes(error.status) &&
        index + 1 < members.length;
      store.atomic(() => {
        connections.recordFailure(p.id, reason(error));
        if (group) {
          if (!retry) connections.recordFailure(group.id, reason(error));
          ctx.emit('route.result', { connectionId: p.id, model: p.model, error: reason(error), retry });
        }
      });
      if (!retry) throw error;
    }
  }
}
