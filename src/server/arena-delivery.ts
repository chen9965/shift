import { realpath } from 'node:fs/promises';
import { relative } from 'node:path';
import type { TeamRun } from '../shared/team.js';
import { diff, movedTarget } from './git.js';
import type { StoredSession } from './protocol.js';
import type { Store } from './store.js';
import { candidateSnapshot, isArena } from './team-arena.js';

export function originalRef(store: Store, id: string) {
  const row = store.db.prepare('SELECT originalRef FROM git_intents WHERE sessionId=?').get(id);
  return row ? String(row.originalRef) : undefined;
}

type Delivery = {
  validity: 'current' | 'changed' | 'unavailable' | 'not-applicable';
  application: 'applied' | 'unapplied' | 'unknown' | 'not-applicable';
  baseline: string | null;
  preview?: Awaited<ReturnType<typeof diff>>;
};

// The stored verdict describes the moment of review. Never persist a failed
// live check over that receipt: restoring the reviewed tree should validate it again.
export async function inspectDelivery(store: Store, run: TeamRun, checkApplication = true): Promise<Delivery> {
  const review = run.arenaReview;
  const selected = review?.deliverySessionId;
  if (!selected) return { validity: 'not-applicable', application: 'not-applicable', baseline: null };
  const unavailable: Delivery = { validity: 'unavailable', application: 'unknown', baseline: null };
  const task = run.tasks.find(t => t.id === 'candidate_' + review.winner?.toLowerCase());
  const attempt = task?.attempts.at(-1);
  if (!review.patchSha256 || !run.workspacePath || task?.status !== 'completed' ||
      attempt?.sessionId !== selected || attempt.status !== 'completed') return unavailable;
  try {
    const session = store.session(selected);
    const ref = originalRef(store, selected);
    if (!ref || session.teamId !== run.id || !session.workspacePath ||
        relative(run.workspacePath, session.workspacePath) || relative(run.workspacePath, await realpath(run.workspacePath)))
      return unavailable;
    const snapshot = await candidateSnapshot(session);
    const baseline = snapshot.baseline + ':' + snapshot.tree;
    const current = snapshot.hasPatch && snapshot.sha256 === review.patchSha256 &&
      snapshot.baseline === run.arenaBaseline && snapshot.tree === attempt.arenaTree &&
      !(await movedTarget(run.workspacePath, snapshot.baseline, ref));
    const preview = checkApplication && session.applied === baseline ? await diff(session, undefined, ref) : undefined;
    if (preview && preview.baseline !== baseline) return unavailable;
    const application = !checkApplication ? 'unknown' : preview?.applicationStatus === 'applied' ? 'applied'
      : preview?.applicationStatus === 'unverified' ? 'unknown' : 'unapplied';
    return { validity: current ? 'current' : 'changed', application, baseline, preview };
  } catch {
    return unavailable;
  }
}

function passed(run: TeamRun) {
  return run.arenaReview?.status === 'checks-passed' || run.arenaReview?.status === 'verified';
}

export async function deliveryMode(store: Store, run: TeamRun, session: StoredSession, baseline: string | null) {
  if (!isArena(run) || session.mode !== 'isolated') return undefined;
  if (!passed(run) || run.arenaReview?.deliverySessionId !== session.id) return 'manual';
  // The diff/apply handler already checks the original index and worktree.
  const live = await inspectDelivery(store, run, false);
  return run.status === 'completed' && live.validity === 'current' && live.baseline === baseline ? 'current' : 'changed';
}

export async function reviewDetails(store: Store, run: TeamRun) {
  const review = run.arenaReview;
  if (!isArena(run) || !review || !passed(run)) return run;
  const live = await inspectDelivery(store, run);
  if (run.status !== 'completed' || live.validity !== 'current') {
    run.arenaReview = { ...review, status: 'needs-review', checks: 0,
      summary: '无法确认当前候选与终审版本一致。请核对候选工作树和原分支后重新验收。' };
  } else if (live.application === 'applied') {
    run.arenaReview = { ...review, summary: '候选 ' + review.winner + ' 的终审版本已应用到主工作区。' };
  } else if (live.application === 'unknown' || live.preview) {
    run.arenaReview = { ...review, summary: '候选曾应用，但目前无法确认主工作区仍与该版本一致。请核对文件和暂存区。' };
  }
  return run;
}
