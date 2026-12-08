import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { fail, type ApprovalPolicy, type Data, type Event, type ModelSelection, type Status } from './protocol.js';
import type { Store } from './store.js';

export interface TurnOptions {
  intent?: 'normal' | 'plan' | 'goal';
  completion?: string;
  maxTurns?: number;
  continueGoal?: string;
  approvalPolicy?: ApprovalPolicy;
}
type GoalStatus = 'active' | 'paused' | 'blocked' | 'completed' | 'stopped';
interface Goal extends ModelSelection {
  id: string;
  turnId: string | null;
  objective: string;
  completion: string;
  status: GoalStatus;
  turns: number;
  maxTurns: number | null;
  summary: string;
  evidence: string[];
  progress: string[];
}
const checkpoint = z.object({
  status: z.enum(['continue', 'completed', 'blocked']),
  summary: z.string().trim().min(1).max(2000),
  delivered: z.string().trim().min(1).max(4000).optional(),
});
export const goalAction = z
  .object({ action: z.enum(['pause', 'resume', 'stop']), requestId: z.uuid() })
  .strict();
const marker = 'SHIFT_GOAL ';
export class GoalOutput {
  verdict: z.infer<typeof checkpoint> | null = null;
  private partial = '';
  private inLine = false;
  private hiding = false;
  // Withhold only a possible protocol prefix at the beginning of a line.
  delta(text: string) {
    let visible = '';
    for (const ch of text) {
      if (ch === '\n') {
        if (!this.hiding) visible += this.partial + ch;
        this.partial = '';
        this.inLine = false;
        this.hiding = false;
      } else if (!this.hiding) {
        if (this.inLine) {
          visible += ch;
          continue;
        }
        this.partial += ch;
        if (this.partial === marker) {
          this.hiding = true;
          this.partial = '';
        } else if (!marker.startsWith(this.partial)) {
          visible += this.partial;
          this.partial = '';
          this.inLine = true;
        }
      }
    }
    return visible;
  }
  message(text: string) {
    this.partial = '';
    this.inLine = false;
    this.hiding = false;
    this.verdict = null;
    const lines = text.trimEnd().split(/\r?\n/);
    const last = lines.at(-1) || '';
    if (!last.startsWith(marker)) return text;
    try {
      const result = checkpoint.safeParse(JSON.parse(last.slice(marker.length)));
      if (result.success) this.verdict = result.data;
    } catch {
      /* A malformed checkpoint blocks autonomous continuation. */
    }
    return lines.slice(0, -1).join('\n').trimEnd();
  }
}
function observed(events: Event[], delivered?: string) {
  const evidence: string[] = [],
    changes: string[] = [];
  for (const e of events) {
    const d: Data = e.data;
    if (e.kind === 'assistant.message' && String(d.text ?? '').trim()) {
      const text = String(d.text).trim().replace(/\s+/g, ' ');
      evidence.push('回复 #' + e.seq);
      const excerpt = delivered?.replace(/\s+/g, ' ');
      if (excerpt && text.includes(excerpt))
        changes.push(createHash('sha256').update('reply:' + excerpt).digest('hex'));
    }
    if (e.kind === 'tool.result' && d.ok === true && d.name !== 'set_plan') {
      const value = String(d.output ?? '');
      let file = '';
      if (d.name === 'write_file') {
        try {
          file = JSON.parse(value).path || '';
        } catch {
          /* Native receipt. */
        }
      }
      evidence.push((file ? '文件 ' + file : '工具 ' + String(d.name)) + ' · #' + e.seq);
      changes.push(createHash('sha256').update(String(d.name)).update(value).digest('hex'));
    }
    if (e.kind === 'plan.updated' && Array.isArray(d.items))
      for (const item of d.items)
        if (item?.status === 'completed')
          changes.push(
            createHash('sha256')
              .update('plan:' + item.text)
              .digest('hex'),
          );
  }
  return { evidence, changes };
}
export class Goals {
  constructor(private store: Store) {
    const rows = store.db
      .prepare("SELECT sessionId FROM goals WHERE json_extract(data,'$.status')='active'")
      .all();
    for (const row of rows) {
      const id = String(row.sessionId),
        goal = this.read(id)!;
      if (goal.turnId) {
        const receipt = observed(store.turnEvents(id, goal.turnId));
        goal.evidence = [...new Set([...goal.evidence, ...receipt.evidence])].slice(-120);
        goal.progress = [...new Set([...goal.progress, ...receipt.changes])].slice(-300);
      }
      goal.status = 'paused';
      goal.summary = '上次运行已中断，可从已保存的进度继续。';
      this.save(id, goal);
    }
  }
  read(id: string): Goal | null {
    const row = this.store.db.prepare('SELECT data FROM goals WHERE sessionId=?').get(id);
    return row ? JSON.parse(String(row.data)) : null;
  }
  public(id: string) {
    const goal = this.read(id);
    if (!goal) return null;
    const { objective, completion, status, turns, maxTurns, summary, evidence } = goal;
    return { objective, completion, status, turns, maxTurns, summary, evidence };
  }
  private save(id: string, g: Goal) {
    this.store.atomic(() => {
      this.store.db
        .prepare('INSERT INTO goals VALUES(?,?) ON CONFLICT(sessionId) DO UPDATE SET data=excluded.data')
        .run(id, JSON.stringify(g));
      this.store.event(id, g.turnId, 'goal.changed', { id: g.id, status: g.status, turns: g.turns });
    });
  }
  attach(
    id: string,
    turnId: string,
    text: string,
    choice: ModelSelection,
    options: TurnOptions,
  ): Goal | null {
    const old = this.read(id);
    if (options.continueGoal) {
      if (!old || old.id !== options.continueGoal || old.status !== 'active')
        fail(409, 'goal_state', '目标当前无法继续。');
      if (old.maxTurns !== null && old.turns >= old.maxTurns)
        fail(409, 'goal_limit', '已达到本目标的轮数上限。');
      old.turnId = turnId;
      old.turns++;
      this.save(id, old);
      return old;
    }
    if (old?.status === 'active') fail(409, 'goal_active', '请先暂停或停止正在执行的目标。');
    if (options.intent !== 'goal') return null;
    if (old && ['paused', 'blocked'].includes(old.status))
      fail(409, 'goal_pending', '请先继续或停止已有目标。');
    const g: Goal = {
      ...choice,
      id: randomUUID(),
      turnId,
      objective: text,
      completion: options.completion?.trim() || '',
      status: 'active',
      turns: 1,
      maxTurns: options.maxTurns ?? null,
      summary: '',
      evidence: [],
      progress: [],
    };
    this.save(id, g);
    return g;
  }
  instructions(g: Goal) {
    return [
      '持续完成用户的目标。目标：' + g.objective,
      g.completion ? '用户给出的完成条件：' + g.completion : '',
      g.summary ? '上轮进度：' + g.summary : '',
      '正常给出本轮交付或进展。在回复的最后单独一行写 SHIFT_GOAL 后接 JSON，包含 status（completed、continue 或 blocked）与 summary（具体进展、证据或需要用户做的决定）。达到目标时交付结果。有获准的下一步且本轮取得进展才继续。缺少条件时说明阻碍。',
      '纯文字任务若需要跨轮继续，在 JSON 的 delivered 字段逐字引用本轮交付给用户的一段新内容。已完成时直接返回 completed。',
    ]
      .filter(Boolean)
      .join('\n');
  }
  finish(id: string, turnId: string, state: Status, error: string, output: GoalOutput) {
    const g = this.read(id);
    if (!g || g.turnId !== turnId) return;
    const receipt = observed(this.store.turnEvents(id, turnId), output.verdict?.delivered);
    const novel = receipt.changes.filter((x) => !g.progress.includes(x));
    g.evidence = [...g.evidence, ...receipt.evidence].slice(-120);
    g.progress = [...new Set([...g.progress, ...novel])].slice(-300);
    if (g.status !== 'active') {
      this.save(id, g);
      return;
    }
    const verdict = output.verdict;
    g.summary = error || verdict?.summary || '模型未返回目标进度，已保留本轮记录。';
    if (state !== 'completed') g.status = state === 'failed' ? 'blocked' : 'paused';
    else if (!verdict) g.status = 'paused';
    else if (verdict.status === 'blocked') g.status = 'blocked';
    else if (verdict.status === 'completed' && receipt.evidence.length) g.status = 'completed';
    else if (verdict.status === 'completed') {
      g.status = 'blocked';
      g.summary = '本轮没有可核对的回复或工具交付。';
    } else if (g.maxTurns !== null && g.turns >= g.maxTurns) {
      g.status = 'paused';
      g.summary += ' 已达到轮数上限。';
    } else if (!novel.length) {
      g.status = 'paused';
      g.summary += ' 本轮没有产生新的回复、工具结果或已完成的计划项。';
    }
    this.save(id, g);
    return g.status === 'active' ? g.id : undefined;
  }
  block(id: string, expected: string, error: string) {
    const g = this.read(id);
    if (g && g.id === expected && g.status === 'active') {
      g.status = 'blocked';
      g.summary = error;
      this.save(id, g);
    }
  }
  pauseScheduled(id: string) {
    const g = this.read(id);
    if (!g || g.status !== 'active') return false;
    g.status = 'paused';
    this.save(id, g);
    return true;
  }
  command(id: string, cmd: z.infer<typeof goalAction>, busy: boolean) {
    return this.store.atomic(() => {
      const g = this.read(id);
      if (!g) fail(404, 'goal_missing', '此会话没有目标。');
      const row = this.store.db
        .prepare('SELECT action FROM goal_commands WHERE sessionId=? AND requestId=?')
        .get(id, cmd.requestId);
      if (row) {
        if (row.action !== cmd.action) fail(409, 'request_conflict', '此次请求已经用于其他目标操作。');
        return { applied: false, goal: g };
      }
      if (cmd.action === 'resume') {
        if (busy || !['paused', 'blocked'].includes(g.status))
          fail(409, 'goal_state', '当前无法继续这个目标。');
        if (g.maxTurns !== null && g.turns >= g.maxTurns) fail(409, 'goal_limit', '已达到本目标的轮数上限。');
        g.status = 'active';
      } else if (cmd.action === 'pause' && g.status === 'active') g.status = 'paused';
      else if (cmd.action === 'stop' && !['completed', 'stopped'].includes(g.status)) g.status = 'stopped';
      else fail(409, 'goal_state', '目标状态已经改变。');
      this.store.db.prepare('INSERT INTO goal_commands VALUES(?,?,?)').run(id, cmd.requestId, cmd.action);
      this.save(id, g);
      return { applied: true, goal: g };
    });
  }
}
