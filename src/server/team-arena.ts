import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { diffArgs, git, snapshotChanges, withGitSnapshot } from '../core/git-index.js';
import { auditUnifiedDiff, type PatchAuditReport } from '../core/patch-audit.js';
import { canReturnChanges } from './arena-destination.js';
import { isSensitiveWorkspacePath } from './approval-policy.js';
import type { ArenaCheckOutcome as Outcome, ArenaReview, TeamRun, TeamTask } from '../shared/team.js';
import type { Event, StoredSession } from './protocol.js';
import type { Store } from './store.js';

export const ARENA_CHECK_VERSION = 3;

export function isArena(run: Pick<TeamRun,'preset'>) {
  return run.preset === 'arena' || run.preset === 'arena-fast' || run.preset === 'arena-adaptive';
}

function pythonTestModule(args:string[]) {
  let i=0;
  while (/^-[BuEsSI]+$/.test(args[i]??'')) i++;
  return args[i]==='-m'?args[i+1]:undefined;
}

// This is an evidence classifier only. It never authorizes or starts commands.
export function testRunner(program: string, args: string[]) {
  const exe = basename(program).toLowerCase().replace(/\.(?:exe|cmd)$/, '');
  if (args.some(a => /^(?:--help|-h|--version|--list|--collect-only|--dry-run|--listTests)$/.test(a))) return false;
  if (/^(pytest|py\.test|vitest|jest|ctest)$/.test(exe)) return true;
  if (/^python[0-9.]*$/.test(exe)) return /^(pytest|unittest)$/.test(pythonTestModule(args) ?? '');
  if (exe === 'node') return args[0] === '--test' || (args[0]==='--no-warnings' && args[1]==='--test');
  if (/^(npm|pnpm|yarn|bun)$/.test(exe)) return /^test(?::[\w-]+)?$/.test(args[args[0]==='run' ? 1 : 0] ?? '');
  return /^(cargo|go|dotnet)$/.test(exe) && args[0] === 'test';
}

export function testOutputPassed(output: string, program = '', args: string[] = []) {
  const plain = output.replace(/\x1b\[[\d;]*m/g, '');
  if (/(?:^(?:#|ℹ) (?:fail|cancelled) [1-9]\d*|\b[1-9]\d* failed\b|^FAIL(?:\s|$)|^FAILED[\s(])/im.test(plain)) return false;
  const exe = basename(program).toLowerCase().replace(/\.(?:exe|cmd)$/, '');
  // A test can print "9 passed" from an earlier build. Read the runner's
  // final counts before considering generic output from package scripts.
  const node = [...plain.matchAll(/^(?:#|ℹ) pass (\d+)[ \t]*\r?$/gm)].at(-1);
  const packages = [...plain.matchAll(/^ok[ \t]+\S+[ \t]+(?:\d+(?:\.\d+)?s|\(cached\))(?=[ \t\r]|$)[^\r\n]*/gm)];
  const ranPackage = packages.some(row => !row[0].includes('[no tests to run]'));
  if (exe === 'node') return Number(node?.[1]) > 0;
  if (exe === 'go') return ranPackage;
  if (node?.[1] === '0' || (packages.length && !ranPackage)) return false;
  // For unittest, only its final complete summary can attest an ordinary pass.
  // Logs from the suite itself may also contain "N passed" or a prior summary.
  const runs = plain.split(/^Ran (?=\d+ tests? in )/m);
  if (runs.length > 1) {
    const summary = /^(\d+) tests? in \d+(?:\.\d+)?s[ \t]*\r?\n\s*OK(?: \(([^)\r\n]+)\))?[ \t]*(?=\r?\n|$)/.exec(runs.at(-1)!);
    if (!summary) return false;
    let passed = Number(summary[1]);
    if (!Number.isSafeInteger(passed)) return false;
    for (const field of summary[2]?.split(/,\s*/) ?? []) {
      const entry = /^(?:skipped|expected failures)=(\d+)$/.exec(field);
      if (!entry) return false;
      passed -= Number(entry[1]);
    }
    return passed > 0;
  }
  if (/^python[0-9.]*$/.test(exe) &&
      pythonTestModule(args)==='unittest') return false;
  return Number(node?.[1]) > 0 || ranPackage ||
    /(?:\b[1-9]\d* passed\b|^Passed!.*Passed:\s*[1-9]|100% tests passed, 0 tests failed out of [1-9])/m.test(plain);
}

export async function testTree(dir: string) {
  // Untracked and staged content count. Never modify the user's index.
  try { return await withGitSnapshot(dir, 'HEAD', tmpdir(), async tree => tree); }
  catch { return null; } // An unobservable tree can never yield evidence.
}

export function reviewDiff(patch: string, files?: PatchAuditReport['files']) {
  const audit = auditUnifiedDiff(patch, files);
  const blockers = new Set(audit.findings.filter(f => f.severity === 'blocker').map(f => f.rule));
  const sensitive = audit.files.some(file => isSensitiveWorkspacePath(file.path) ||
    (file.from && isSensitiveWorkspacePath(file.from))) ||
    /^(?:--- a\/|\+\+\+ b\/)(?:.*\/)?(?:\.env(?:\..*)?|[^/]+\.(?:key|pem))\s*$/im.test(patch) ||
    /(?:\b(?:oc_sk_|wbk_|gh[pousr]_|sk-|AIza)[\w-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:api[_-]?key|access[_-]?token|password)\s*[:=]\s*['"]?\S{8,})/i.test(patch);
  if (sensitive) blockers.add('sensitive-content');
  const hide = sensitive || blockers.has('secret-leak') || blockers.has('sensitive-file-touched') ||
    /^GIT binary patch$/m.test(patch);
  return { hasPatch:!!patch, blockers:[...blockers], withheld:hide, truncated:hide || patch.length > 5500,
    preview:hide ? '' : patch.slice(0,5500), sha256:createHash('sha256').update(patch).digest('hex') };
}

async function isolatedCandidate(session: StoredSession) {
  const { baseline, executionPath: dir } = session;
  if (session.mode !== 'isolated' || !dir || !baseline || !session.workspacePath ||
      !relative(session.workspacePath,dir) || relative(dir,await realpath(dir))) throw Error('缺少独立工作树或基线。');
  return { dir, baseline };
}

// Recording a worker checkpoint requires only the immutable tree. The judge
// still obtains a complete, independent snapshot before and after its review.
export async function candidateTree(session: StoredSession) {
  const { dir, baseline } = await isolatedCandidate(session);
  return withGitSnapshot(dir, baseline, tmpdir(), async tree => tree);
}

export async function candidateSnapshot(session: StoredSession, options: { archive?: string; extended?: boolean; capture?: (text:string)=>void; checkDestination?: boolean } = {}) {
  const { dir, baseline } = await isolatedCandidate(session);
  return withGitSnapshot(dir, baseline, tmpdir(), async (tree, temp, env) => {
    const output = join(temp, 'candidate.patch');
    await git(dir, [...diffArgs, '--binary', '--full-index', '--output=' + output, baseline, tree, '--', '.'], env);
    const { size } = await stat(output);
    const files = size ? await snapshotChanges(dir, baseline, tree, env) : [];
    // Keep the original inspection limit. A larger patch still has a stable identity,
    // but a partial inspection must never authorize applying it or expose a prefix.
    if (size > 12 * 1024 * 1024) {
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(output)) hash.update(chunk);
      const review = reviewDiff('', files);
      return { ...review, tree, baseline, hasPatch: true, truncated: true,
        blockers: [...review.blockers, 'patch-truncated'], sha256: hash.digest('hex') };
    }
    const raw = await readFile(output);
    const patch = raw.toString('utf8');
    const review = reviewDiff(patch, files);
    if ((options.archive || options.extended || options.checkDestination) && review.hasPatch &&
        !review.withheld && session.workspacePath && !await canReturnChanges(session.workspacePath,
          files.flatMap(x=>x.from?[x.from,x.path]:[x.path]))) {
      review.blockers.push('destination-not-writable');
      review.withheld=true;
      review.preview='';
    }
    if (options.archive || options.extended) {
      if (!raw.equals(Buffer.from(patch))) {
        review.blockers.push('non-utf8');
        review.withheld = true;
        review.preview = '';
        review.sha256 = createHash('sha256').update(raw).digest('hex');
      }
      if (review.hasPatch && !review.withheld && !review.blockers.length) {
        if (options.archive) {
          // Content addressed, never overwrite an earlier candidate or expose the path to tools.
          const root = join(options.archive, 'arena-patches');
          await mkdir(root, { recursive: true, mode: 0o700 });
          if (relative(await realpath(options.archive), await realpath(root)) !== 'arena-patches')
            throw Error('候选存档目录已变更。');
          const dest = join(root, review.sha256 + '.patch');
          try { await writeFile(dest, raw, { flag: 'wx', mode: 0o600 }); }
          catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !(await readFile(dest)).equals(raw)) throw error;
          }
        }
        if (options.extended) {
          // Only for this review job. Never store the complete body in a session or its manifest.
          options.capture?.(patch);
          review.preview = patch.slice(0, 32000);
          review.truncated = patch.length > review.preview.length;
        }
      }
    }
    return { tree, baseline, ...review };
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

type TestEvents = (task: TeamTask) => Pick<Event, 'kind' | 'data'>[];
type Snapshots = Map<string, Awaited<ReturnType<typeof candidateSnapshot>>>;

// Only old positive receipts need replay. Never return their raw output,
// program, or arguments to the model, a client or the new run record.
function legacyPass(output: unknown) {
  if (typeof output !== 'string') return true;
  try {
    const {stdout,stderr,exitCode,timedOut,truncated} = JSON.parse(output);
    return exitCode === 0 && !timedOut && !truncated &&
      testOutputPassed(String(stdout ?? '') + '\n' + String(stderr ?? ''));
  } catch { return false; }
}

export function storedTestEvents(store: Store, task: TeamTask): ReturnType<TestEvents> {
  const a = task.attempts.at(-1);
  if (!a?.turnId || (task.status !== 'completed' && !(task.status === 'failed' && a.checkpoint?.state === 'partial'))) return [];
  const rows = store.db.prepare(`SELECT json_extract(data,'$.testId') AS testId,
    json_extract(data,'$.checkedTree') AS checkedTree, json_extract(data,'$.ok') AS ok,
    json_extract(data,'$.testsPassed') AS passed,
    CASE WHEN json_extract(data,'$.checkVersion') IS NOT ? AND json_extract(data,'$.testsPassed')=1
      THEN coalesce(json_extract(data,'$.output'),'') END AS prior
    FROM events WHERE sessionId=? AND turnId=? AND kind='tool.result' AND json_extract(data,'$.name')='run_command'
    AND json_type(data,'$.testId')='text' ORDER BY seq`).all(ARENA_CHECK_VERSION, a.sessionId, a.turnId);
  return rows.map(row => ({ kind:'tool.result', data:{ name:'run_command', testId:row.testId,
    checkedTree:row.checkedTree, ok:row.ok === 1 ? true : row.ok === 0 ? false : undefined,
    testsPassed:row.passed === 1 && legacyPass(row.prior) } }));
}

// Use the same rules for in-turn feedback, repair allocation and the final comparison.
export function testOutcome(tree:string, d:{checkedTree?:unknown;ok?:unknown;testsPassed?:unknown}):Outcome {
  return !d.checkedTree ? 'unconfirmed' : d.checkedTree !== tree ? 'stale'
    : d.ok === false ? 'failed' : d.ok === true && d.testsPassed === true ? 'passed' : 'unconfirmed';
}

// The verifier runs in the candidate checkout after its author. The last run of a
// command supersedes earlier receipts, including an earlier pass on a different tree.
function latestTests(run: TeamRun, id: string, tree: string, events: TestEvents) {
  const tests = new Map<string, Outcome>();
  for (const taskId of [id, 'verifier_' + id.slice(-1)]) {
    const task = run.tasks.find(t => t.id === taskId);
    if (!task) continue;
    for (const { kind, data: d } of events(task)) {
      if (kind !== 'tool.result' || d.name !== 'run_command' || typeof d.testId !== 'string' || !d.testId) continue;
      tests.set(d.testId, testOutcome(tree,d));
    }
  }
  return tests;
}

function patchIssue(winner: string, blockers: string[]) {
  if (blockers.includes('patch-truncated'))
    return '候选 ' + winner + ' 的补丁超过 12 MiB，未完整审查。请拆分改动后重新检查。';
  if (blockers.includes('test-file-deleted') || blockers.includes('test-file-moved'))
    return '候选 ' + winner + ' 删除了测试或将其移出了测试路径。请核对测试范围并重新运行。';
  if (blockers.length) return '候选 ' + winner + ' 存在静态检查风险。请核对敏感文件、测试及改动。';
}

// Reopen old approvals against the original attempts, never today's model
// text. A command that lost its pass must keep its counterpart on other
// candidates visible. The stored report is left untouched.
export function recheckReceipt(store: Store, run: TeamRun,
  snapshot: Pick<Awaited<ReturnType<typeof candidateSnapshot>>, 'tree'|'blockers'>): ArenaReview | undefined {
  const review = run.arenaReview;
  if (!review?.winner) return;
  const rejected = review.status === 'needs-review';
  if (rejected) {
    if (review.checkVersion === ARENA_CHECK_VERSION ||
        !review.candidateChecks?.some(row => Object.values(row.commands).includes('passed'))) return;
  } else if (review.status !== 'checks-passed') return;
  let issue = patchIssue(review.winner, snapshot.blockers);
  let candidateChecks = review.candidateChecks;
  if (review.checkVersion !== ARENA_CHECK_VERSION) {
    const selected = 'candidate_' + review.winner.toLowerCase();
    const trees = new Map<string, {tree:string}>();
    for (const task of run.tasks) {
      if (!task.id.startsWith('candidate_')) continue;
      const tree = task.id === selected ? snapshot.tree : task.attempts.at(-1)?.arenaTree;
      if (tree) trees.set(task.id, {tree});
    }
    const rows = commandRows(run,trees,task => storedTestEvents(store,task));
    const tests = Object.values(rows.find(row => row.id === selected)?.tests ?? {});
    if (rejected) {
      // Some old rejection messages also recommended another candidate.
      // Keep the actual rejection, but withdraw an unsupported recommendation.
      const updated = checkTable(run,rows);
      const withdrawn = review.candidateChecks?.some(old => {
        const now = updated.find(row => row.sessionId === old.sessionId);
        return Object.entries(old.commands).some(([key,state]) => state === 'passed' && now?.commands[key] !== 'passed');
      });
      if (!withdrawn) return;
      const summary = review.summary.replace(/终审时，候选 [ABC](?:、[ABC])* 跑通了相同命令。请对照差异和测试范围。$/, '');
      return {...review, candidateChecks:updated, checks:Math.min(review.checks,tests.filter(t=>t==='passed').length),
        summary:summary + '部分旧版测试记录未能确认通过，请核对候选并重跑测试。'};
    }
    const expected = review.candidateChecks?.find(row => row.candidate === review.winner);
    if (tests.some(outcome => outcome !== 'passed') || ((expected || tests.length) && tests.length !== review.checks))
      issue ??= '旧版测试记录无法确认有用例实际通过。请在该候选工作树重跑测试。';
    if (candidateChecks) candidateChecks = checkTable(run, rows);
  }
  if (issue) return {...review, status:'needs-review', checks:0, candidateChecks, summary:'尚未验收。' + issue};
  if (JSON.stringify(candidateChecks) !== JSON.stringify(review.candidateChecks)) return {...review,candidateChecks};
}

// Aliases compare the same command across candidates without leaking its arguments,
// output or file paths. The judge sees the same evidence used by the final gate.
function commandRows(run: TeamRun, snapshots: ReadonlyMap<string,{tree:string}>, events: TestEvents) {
  const aliases = new Map<string, string>();
  return [...snapshots].sort(([a], [b]) => a.localeCompare(b)).map(([id, s]) => {
    const tests: Record<string, Outcome> = {};
    for (const [key, outcome] of latestTests(run, id, s.tree, events)) {
      const alias = aliases.get(key) ?? 'T' + (aliases.size + 1);
      aliases.set(key, alias);
      tests[alias] = outcome;
    }
    return {id,tests};
  });
}

function checkTable(run: TeamRun, rows: ReturnType<typeof commandRows>) {
  return rows.flatMap(({id, tests}) => {
    const sessionId = run.tasks.find(t => t.id === id)?.attempts.at(-1)?.sessionId;
    return sessionId ? [{candidate:id.slice(-1).toUpperCase(), sessionId, commands:tests}] : [];
  });
}

export function arenaEvidence(run: TeamRun, snapshots: Snapshots, events: TestEvents) {
  return commandRows(run,snapshots,events).map(({id,tests}) => {
    const s = snapshots.get(id)!;
    return { id, tests, sha256: s.sha256, blockers: s.blockers, truncated: s.truncated, patch: s.preview };
  });
}

export function arenaVerdict(run: TeamRun, response: string, snapshots: Snapshots,
  events: TestEvents): ArenaReview {
  if (run.mode === 'plan') return { status:'read-only', checks:0, summary:'只读分析已结束，没有修改或验证文件。' };
  const winner = marker(response, 'WINNER');
  const candidate = run.tasks.find(t => t.id === 'candidate_' + winner?.toLowerCase());
  const attempt = candidate?.attempts.at(-1);
  const evidence = arenaEvidence(run, snapshots, events);
  const review: ArenaReview = {status:'needs-review', checkVersion:ARENA_CHECK_VERSION, checks:0, summary:''};
  if (evidence.length) review.candidateChecks = checkTable(run,evidence);
  const fail = (issue: string, next = '') => ({...review, summary:'尚未验收。' + issue + next});
  if (winner === 'NONE' && run.preset === 'arena-adaptive') return fail('终审没有找到可交付的候选。');
  if (!candidate || !attempt || !winner || !/^[ABC]$/.test(winner))
    return fail('终审没有明确选中一份候选。','请比较候选改动后重新审查。');
  review.winner = winner;
  const current = snapshots.get(candidate.id);
  if (!current?.hasPatch) return fail('候选 ' + winner + ' 没有可核对的改动。','请打开候选会话确认文件和工作树。');
  if (run.preset === 'arena-adaptive' && (current.withheld || current.blockers.length ||
      current.baseline !== run.arenaBaseline || current.tree !== attempt.arenaTree ||
      current.sha256 !== attempt.checkpoint?.sha256 || current.tree !== attempt.checkpoint.tree ||
      !((candidate.status === 'completed' && attempt.checkpoint.state === 'ready') ||
        (candidate.status === 'failed' && attempt.checkpoint.state === 'partial'))))
    return fail('该候选与封存版本不一致或存在静态风险。');
  review.deliverySessionId = attempt.sessionId;
  review.patchSha256 = current.sha256;
  const issue = patchIssue(winner, current.blockers);
  if (issue) return fail(issue);
  if (run.preset === 'arena-adaptive' && attempt.checkpoint?.state === 'partial')
    return fail('候选 ' + winner + ' 的执行未完成。仅保留其已封存的改动，需手动复核。');
  if ((run.preset !== 'arena-adaptive' && snapshots.size !== run.tasks.filter(t => t.id.startsWith('candidate_')).length) ||
      [...snapshots.values()].some(s => s.baseline !== current.baseline))
    return fail('候选基线不一致或无法读取。','请在同一份干净的项目上重新对比。');
  const verifier = run.tasks.find(t => t.id === 'verifier_' + winner.toLowerCase());
  const verification = verifier?.attempts.at(-1)?.result ?? '';
  if (run.preset === 'arena' && (marker(verification, 'VERDICT') !== 'PASS' ||
      /VERDICT\s*[:：]\s*REVISE/i.test(verification.replace(/[*\x60]/g,''))))
    return fail('候选 ' + winner + ' 尚未通过独立审查。','请查看该候选的审查意见并修复。');
  if (marker(response,'POLISH_NEEDED') !== 'NO' || /(?:VERDICT\s*[:：]\s*REVISE|POLISH_NEEDED\s*[:：]\s*YES)/i.test(response.replace(/[*\x60]/g,'')))
    return fail('终审仍有待确认或待修改的内容。','请查看候选 ' + winner + ' 的改动和终审意见。');
  // Only successful test receipts on this exact Git tree count. A model's PASS
  // assertion, a generic successful command or a stale test cannot satisfy this.
  const latest = evidence.find(row => row.id === candidate.id)!.tests;
  const outcomes = Object.values(latest);
  review.checks = outcomes.filter(state => state === 'passed').length;
  const failures = outcomes.filter(state => state === 'failed').length;
  if (failures) {
    const others = evidence.filter(({id, tests, blockers}) =>
      id !== candidate.id && snapshots.get(id)?.hasPatch && !blockers.length &&
      Object.keys(latest).every(key => tests[key] === 'passed') &&
      Object.values(tests).every(state => state === 'passed'),
    ).map(({id}) => id.slice(-1).toUpperCase());
    const hint = others.length ? '终审时，候选 ' + others.join('、') + ' 跑通了相同命令。请对照差异和测试范围。'
      : '请打开候选会话查看失败项，修复后重跑。';
    return fail('候选 ' + winner + ' 有 ' + failures + ' 条测试命令失败。', hint);
  }
  if (outcomes.includes('stale'))
    return fail('候选 ' + winner + ' 的测试记录属于其他版本。', '请在当前版本重跑测试。');
  if (!review.checks || review.checks !== outcomes.length)
    return fail('缺少候选 ' + winner + ' 当前版本的完整测试通过记录。','请在该候选工作树运行相关测试并检查失败项。');
  return {...review, status:'checks-passed', summary:'候选 ' + winner + ' 有 ' + review.checks +
    ' 条本地测试命令通过。请核对改动和需求后再应用，尚未合入主工作区。'};
}
