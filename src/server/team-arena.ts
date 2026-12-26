import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { realpath } from 'node:fs/promises';
import { basename, relative } from 'node:path';
import { git, withGitSnapshot } from '../core/git-index.js';
import { auditUnifiedDiff, snapshotAuditFiles, type PatchAuditReport } from '../core/patch-audit.js';
import { isSensitiveWorkspacePath } from './approval-policy.js';
import type { ArenaReview, TeamRun, TeamTask } from '../shared/team.js';
import type { Event, StoredSession } from './protocol.js';

export function isArena(run: Pick<TeamRun,'preset'>) {
  return run.preset === 'arena' || run.preset === 'arena-fast';
}

// This is an evidence classifier only. It never authorizes or starts commands.
export function testRunner(program: string, args: string[]) {
  const exe = basename(program).toLowerCase().replace(/\.(?:exe|cmd)$/, '');
  if (args.some(a => /^(?:--help|-h|--version|--list|--collect-only|--dry-run|--listTests)$/.test(a))) return false;
  if (exe === 'go' && args.some(a => /^--?(?:test\.)?list(?:=|$)/.test(a))) return false;
  if (/^(pytest|py\.test|vitest|jest|ctest)$/.test(exe)) return true;
  if (/^python[0-9.]*$/.test(exe)) return args[0] === '-m' && /^(pytest|unittest)$/.test(args[1] ?? '');
  if (exe === 'node') return args[0] === '--test';
  if (/^(npm|pnpm|yarn|bun)$/.test(exe)) return /^test(?::[\w-]+)?$/.test(args[args[0]==='run' ? 1 : 0] ?? '');
  return /^(cargo|go|dotnet)$/.test(exe) && args[0] === 'test';
}

export function testOutputPassed(output: string) {
  const plain = output.replace(/\x1b\[[\d;]*m/g, '');
  if (/(?:^(?:#|ℹ) fail [1-9]\d*|\b[1-9]\d* failed\b|^FAIL(?:\s|$)|^FAILED[\s(])/im.test(plain)) return false;
  // unittest includes skips and expected failures in the number of tests run.
  const unittest = /^Ran (\d+) tests? in [^\r\n]+\r?\n\s*OK(?: \(([^)\r\n]*)\))?[ \t]*$/m.exec(plain);
  if (unittest) {
    const skipped = Number(/skipped=(\d+)/.exec(unittest[2] ?? '')?.[1] ?? 0);
    const expected = Number(/expected failures=(\d+)/.exec(unittest[2] ?? '')?.[1] ?? 0);
    return Number(unittest[1]) > skipped + expected;
  }
  // Go emits "ok" even when -run matches nothing. Check each package independently.
  const goPackage = /^ok[ \t]+\S+[ \t]+(?:\d+(?:\.\d+)?s|\(cached\))(?!.*\[(?:no tests to run|no fuzz tests to fuzz|-fuzz matches))/m;
  return goPackage.test(plain) ||
    /(?:^(?:#|ℹ) pass [1-9]\d*\s*$|\b[1-9]\d* passed\b|^Passed!.*Passed:\s*[1-9]|100% tests passed, 0 tests failed out of [1-9])/m.test(plain);
}

export async function testTree(dir: string) {
  // Untracked and staged content count. Never modify the user's index.
  try { return await withGitSnapshot(dir, 'HEAD', tmpdir(), async tree => tree); }
  catch { return null; } // An unobservable tree can never yield evidence.
}

export function reviewDiff(patch: string, files?: PatchAuditReport['files']) {
  const audit = auditUnifiedDiff(patch, files);
  const blockers = new Set(audit.findings.filter(f => f.severity === 'blocker').map(f => f.rule));
  const sensitive = audit.files.some(file => isSensitiveWorkspacePath(file.path)) ||
    /^(?:--- a\/|\+\+\+ b\/)(?:.*\/)?(?:\.env(?:\..*)?|[^/]+\.(?:key|pem))\s*$/im.test(patch) ||
    /(?:\b(?:oc_sk_|wbk_|gh[pousr]_|sk-|AIza)[\w-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:api[_-]?key|access[_-]?token|password)\s*[:=]\s*['"]?\S{8,})/i.test(patch);
  if (sensitive) blockers.add('sensitive-content');
  const hide = sensitive || blockers.has('secret-leak') || blockers.has('sensitive-file-touched') ||
    /^GIT binary patch$/m.test(patch);
  return { hasPatch:!!patch, blockers:[...blockers], truncated:hide || patch.length > 5500,
    preview:hide ? '' : patch.slice(0,5500), sha256:createHash('sha256').update(patch).digest('hex') };
}

export async function candidateSnapshot(session: StoredSession) {
  const { baseline, executionPath: dir } = session;
  if (session.mode !== 'isolated' || !dir || !baseline || !session.workspacePath ||
      !relative(session.workspacePath,dir) || relative(dir,await realpath(dir))) throw Error('缺少独立工作树或基线。');
  return withGitSnapshot(dir, baseline, tmpdir(), async (tree, _, env) => {
    const patch = await git(dir, ['diff','--binary','--full-index','--no-ext-diff','--no-textconv',
      '--no-color',baseline,tree,'--','.'], env);
    const files = patch ? await snapshotAuditFiles(dir, baseline, tree, env) : [];
    return { tree, baseline, ...reviewDiff(patch, files) };
  });
}

function marker(text: string, key: string) {
  const lines = text.replace(/[*\x60]/g, '').split(/\r?\n/);
  const values = lines.map(l => l.trim().match(new RegExp('^' + key + '\\s*[:：]\\s*(\\S+)\\s*$', 'i'))?.[1]?.toUpperCase()).filter(Boolean);
  return values.length === 1 ? values[0] : undefined;
}

export function visibleText(text: string) {
  return text.split(/\r?\n/).filter(l => !/^\s*[*\x60]*(?:VERDICT|WINNER|POLISH_NEEDED)[*\x60]*\s*[:：]/i.test(l)).join('\n').trim();
}

export function taskLabel(run: TeamRun, task: TeamTask) {
  return task.title?.trim() || run.workers.find(w => w.id === task.workerId)?.name.trim() ||
    '任务 ' + (run.tasks.findIndex(t => t.id === task.id) + 1);
}

export function arenaVerdict(run: TeamRun, response: string, snapshots: Map<string,Awaited<ReturnType<typeof candidateSnapshot>>>,
  events: (task: TeamTask) => Event[]): ArenaReview {
  if (run.mode === 'plan') return { status:'read-only', checks:0, summary:'只读分析已结束，没有修改或验证文件。' };
  const winner = marker(response, 'WINNER');
  const candidate = run.tasks.find(t => t.id === 'candidate_' + winner?.toLowerCase());
  const attempt = candidate?.attempts.at(-1);
  const review: ArenaReview = {status:'needs-review', checks:0, summary:''};
  const fail = (issue: string, next: string) => ({...review, summary:'尚未验收。' + issue + next});
  if (!candidate || !attempt || !winner || !/^[ABC]$/.test(winner))
    return fail('终审没有明确选中一份候选。','请比较候选改动后重新审查。');
  review.winner = winner;
  const current = snapshots.get(candidate.id);
  if (!current?.hasPatch) return fail('候选 ' + winner + ' 没有可核对的改动。','请打开候选会话确认文件和工作树。');
  review.deliverySessionId = attempt.sessionId;
  review.patchSha256 = current.sha256;
  if (current.blockers.length)
    return fail('候选 ' + winner + ' 存在静态检查风险。','请核对敏感文件、测试及改动。');
  if (snapshots.size !== run.tasks.filter(t => t.id.startsWith('candidate_')).length ||
      [...snapshots.values()].some(s => s.baseline !== current.baseline))
    return fail('候选基线不一致或无法读取。','请在同一份干净的项目上重新对比。');
  // A verifier can test a different tree between candidate completion and final review.
  if (current.baseline !== run.arenaBaseline || current.tree !== attempt.arenaTree)
    return fail('候选 ' + winner + ' 与完成时的快照不一致或缺少记录。','请核对当前改动并重新审查。');
  const verifier = run.tasks.find(t => t.id === 'verifier_' + winner.toLowerCase());
  const verification = verifier?.attempts.at(-1)?.result ?? '';
  if (run.preset === 'arena' && (marker(verification, 'VERDICT') !== 'PASS' ||
      /VERDICT\s*[:：]\s*REVISE/i.test(verification.replace(/[*\x60]/g,''))))
    return fail('候选 ' + winner + ' 尚未通过独立审查。','请查看该候选的审查意见并修复。');
  if (marker(response,'POLISH_NEEDED') !== 'NO' || /(?:VERDICT\s*[:：]\s*REVISE|POLISH_NEEDED\s*[:：]\s*YES)/i.test(response.replace(/[*\x60]/g,'')))
    return fail('终审仍有待确认或待修改的内容。','请查看候选 ' + winner + ' 的改动和终审意见。');
  // Only successful test receipts on this exact Git tree count. A model's PASS
  // assertion, a generic successful command or a stale test cannot satisfy this.
  const latest = new Map<string, boolean>();
  for (const task of verifier ? [candidate,verifier] : [candidate]) {
    for (const e of events(task)) {
      const d = e.data;
      if (e.kind !== 'tool.result' || d.name !== 'run_command' || typeof d.testId !== 'string') continue;
      if (d.checkedTree === current.tree) latest.set(d.testId, d.ok === true && d.testsPassed === true);
      else latest.set(d.testId, false);
    }
  }
  review.checks = [...latest.values()].filter(Boolean).length;
  if (!review.checks || review.checks !== latest.size)
    return fail('缺少候选 ' + winner + ' 当前版本的完整测试通过记录。','请在该候选工作树运行相关测试并检查失败项。');
  return {...review, status:'checks-passed', summary:'候选 ' + winner + ' 有 ' + review.checks +
    ' 条本地测试命令通过。请核对改动和需求后再应用，尚未合入主工作区。'};
}
