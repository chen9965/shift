import path from 'node:path';
import { realpath } from 'node:fs/promises';
import type { TeamRun } from '../shared/team.js';
import { workspaceHead, canIsolate, checkOriginal, verifyAppliedPatch } from './git.js';
import { ARENA_CHECK_VERSION, candidateSnapshot, isArena, recheckReceipt } from './team-arena.js';
import type { StoredSession } from './protocol.js';
import type { Store } from './store.js';

export function workspaceKey(p: string) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function paths(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  try {
    const list: unknown = JSON.parse(value);
    if (Array.isArray(list) && list.every(item => typeof item === 'string')) return list;
  } catch { /* No usable receipt. */ }
  return [];
}

export function applicationContext(store: Store, session: StoredSession) {
  const intent = store.db.prepare('SELECT originalRef, pending FROM git_intents WHERE sessionId=?').get(session.id);
  const originalRef = intent ? String(intent.originalRef) : '';
  const pending = intent?.pending ? String(intent.pending) : null;
  const workspace = session.workspacePath && session.baseline
    ? store.db.prepare('SELECT indexTree,files FROM workspace_applied WHERE workspacePath=? AND baseCommit=?')
        .get(workspaceKey(session.workspacePath), session.baseline)
    : undefined;
  const previous = session.applied && workspace
    ? store.db.prepare(`SELECT json_extract(data,'$.files') AS files FROM events
        WHERE sessionId=? AND kind='patch.applied' AND json_extract(data,'$.baseline')=?
        ORDER BY seq DESC LIMIT 1`).get(session.id, session.applied)
    : undefined;
  const options = workspace ? {
    acceptedIndexTree: String(workspace.indexTree),
    appliedFiles: paths(workspace.files),
    candidateFiles: paths(previous?.files),
  } : undefined;
  return { originalRef, pending, options };
}

export type Application = 'applied' | 'unapplied' | 'unknown' | 'not-applicable';
export type ReviewValidity = 'current' | 'changed' | 'unavailable' | 'not-applicable';

// A persisted receipt describes the last application. Verify what is still in the original workspace.
export async function patchApplication(store: Store, session: StoredSession, token: string | null):
    Promise<{application: Application; canReapply?: boolean}> {
  if (!token || session.mode !== 'isolated') return { application:'not-applicable' };
  if (session.applied !== token) return { application:'unapplied' };
  const { originalRef, options } = applicationContext(store, session);
  try {
    await verifyAppliedPatch(session, token, store.dir, originalRef, options);
    return { application:'applied' };
  } catch (error) {
    if ((error as {code?:string}).code === 'hidden_workspace_changes') return { application:'unknown' };
    // Offer a deliberate second application only on the original, clean branch.
    const root = session.workspacePath;
    try {
      if (root && originalRef && !path.relative(root, await realpath(root))) {
        const head = await workspaceHead(root);
        if (head?.baseline === session.baseline && head?.originalRef === originalRef && await canIsolate(root))
          return { application:'unapplied', canReapply:true };
      }
    } catch { /* Detached, moved or unreadable. */ }
    return { application:'unknown' };
  }
}

// A preview can outlive its original branch. Keep the patch readable but don't
// suggest applying it when the same operation would fail the write-time guards.
export async function previewApplication(store: Store, session: StoredSession, token: string) {
  if (session.applied !== token && session.workspacePath && session.baseline) {
    const {originalRef} = applicationContext(store, session);
    try {
      await checkOriginal(session.workspacePath, session.baseline, originalRef);
    } catch (error) {
      const code = (error as {code?:string}).code;
      const applyBlocked = code === 'moved_branch' && originalRef
        ? '请切回原分支 ' + originalRef.replace(/^refs\/heads\//, '') + ' 后刷新。'
        : code === 'moved_base'
          ? '原分支已有新提交，请按当前版本重新审阅。'
          : '无法核对原工作区，请检查目录和分支后刷新。';
      return {application:'unapplied' as const, applyBlocked};
    }
  }
  return patchApplication(store, session, token);
}

// The diff token binds a manual choice to exact bytes. Automatic "checked" delivery only applies
// to the final reviewed task, never an alternative, a new attempt or edits made after review.
export function requiresManualReview(run: TeamRun | null, session: StoredSession, token: string) {
  if (!run || !isArena(run)) return false;
  const review=run.arenaReview;
  const candidate=run.tasks.find(t=>t.id==='candidate_'+review?.winner?.toLowerCase());
  const attempt=candidate?.attempts.at(-1);
  return run.status!=='completed' || review?.status!=='checks-passed' || !review.patchSha256 || !review.checks ||
    candidate?.status!=='completed' || attempt?.status!=='completed' || session.teamId!==run.id ||
    review.deliverySessionId!==session.id || attempt?.sessionId!==session.id || !attempt.arenaTree ||
    run.arenaBaseline!==session.baseline || token!==run.arenaBaseline+':'+attempt.arenaTree;
}

// A matching tree token cannot certify how an older version classified its tests.
// Recheck those receipts on the server even if a client skips the diff request.
export async function applicationNeedsReview(store: Store, run: TeamRun | null, session: StoredSession, token: string) {
  if (requiresManualReview(run, session, token)) return true;
  if (!run || !isArena(run) || run.arenaReview?.checkVersion === ARENA_CHECK_VERSION) return false;
  return requiresManualReview(await liveTeam(store, run), session, token);
}

export interface Evidence {
  revisedReview?: TeamRun['arenaReview'];
  reviewValidity: ReviewValidity;
  application: Application;
  selectedTree: string | null;
}

// Shared by desktop, HTTP and MCP. Never persist a status computed from a mutable checkout.
export async function inspectDelivery(store: Store, run: TeamRun): Promise<Evidence> {
  const review=run.arenaReview;
  const sid=review?.deliverySessionId;
  if (!isArena(run) || !sid) return {reviewValidity:'not-applicable',application:'not-applicable',selectedTree:null};
  const uncertain: Evidence = {reviewValidity:'unavailable',application:'unknown',selectedTree:null};
  try {
    const task=run.tasks.find(t=>t.attempts.at(-1)?.sessionId===sid);
    const session=store.session(sid);
    const partial = run.preset === 'arena-adaptive' && review.status === 'needs-review' &&
      task?.status === 'failed' && task.attempts.at(-1)?.checkpoint?.state === 'partial';
    if (!review.patchSha256 || !task || (task.status!=='completed' && !partial) || task.id!=='candidate_'+review.winner?.toLowerCase() ||
        session.teamId!==run.id || !run.workspacePath || !session.workspacePath ||
        path.relative(run.workspacePath,session.workspacePath) || path.relative(run.workspacePath,await realpath(run.workspacePath)))
      return uncertain;
    const snapshot=await candidateSnapshot(session);
    const token=snapshot.baseline+':'+snapshot.tree;
    const {originalRef}=applicationContext(store,session);
    // File identity is independent of the verdict. A failed check can describe the
    // current tree, and must keep its real failure reason after a reload.
    const head=await workspaceHead(run.workspacePath);
    const current=snapshot.hasPatch &&
      review.patchSha256===snapshot.sha256 && snapshot.baseline===run.arenaBaseline &&
      snapshot.tree===task.attempts.at(-1)?.arenaTree && originalRef &&
      (!run.arenaOriginalRef || run.arenaOriginalRef===originalRef) &&
      head?.baseline===snapshot.baseline && head.originalRef===originalRef;
    const {application}=await patchApplication(store,session,token);
    const revisedReview = current ? recheckReceipt(store,run,snapshot) : undefined;
    return {reviewValidity:current?'current':'changed',application,selectedTree:token, revisedReview};
  } catch {
    return uncertain;
  }
}

export async function liveTeam(store: Store, run: TeamRun): Promise<TeamRun> {
  if (!isArena(run) || !run.arenaReview?.deliverySessionId) return run;
  const { reviewValidity, application, revisedReview }=await inspectDelivery(store,run);
  const r=revisedReview ?? run.arenaReview;
  if (reviewValidity!=='current' || application==='unknown') {
    const summary=reviewValidity==='changed'
      ? '候选文件或原分支已改变，之前的验收已失效。请重新检查差异和测试。'
      : reviewValidity==='current'
        ? '无法确认原工作区是否仍包含此补丁。请检查分支、暂存区和文件。'
        : '无法核对候选工作树。请检查工作目录和原分支。';
    return {...run, arenaReview:{...r, status:'needs-review', checks:0, summary}};
  }
  if (revisedReview?.status==='needs-review') return {...run, arenaReview:revisedReview};
  if (run.status !== 'completed' && r.status !== 'needs-review')
    return {...run, arenaReview:{...r, status:'needs-review', checks:0, summary:'终审尚未完成，请核对当前任务状态。'}};
  if (application==='applied') return {...run, arenaReview:{...r,
    summary:'候选 '+r.winner+' 已应用到原工作区。'+(r.status==='checks-passed' && r.checks ? '该版本有 '+r.checks+' 条测试命令通过。' : '该版本未经完整验收。')}};
  return revisedReview ? {...run, arenaReview:revisedReview} : run;
}
