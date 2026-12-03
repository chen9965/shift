import { createHash, randomUUID } from 'node:crypto';
import { access, appendFile, mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { tasks } from './cases.mjs';
import { candidate, judge } from './judge.mjs';
import { completion } from './gateway.mjs';

const phases = ['plan', 'implement', 'review'];
const originalLimits = { plan: 900, implement: 2200, review: 2000 };
const instructions = {
  plan: 'Give a concise implementation and edge-case plan. Do not deliver the final function.',
  implement:
    'Return a complete standalone JavaScript function named solve. No imports, exports or host APIs. Provide only code.',
  review:
    'Review the candidate against the stated behavior and correct bugs. Output exactly KEEP to adopt a complete candidate, or return the complete corrected JavaScript function solve with no other prose. If there is no candidate, implement it.',
};
const hash = (data) => createHash('sha256').update(data).digest('hex');
const json = (object) => JSON.stringify(object, null, 2) + '\n';
const read = async (file) => JSON.parse(await readFile(file, 'utf8'));
const exclusive = (file, value) => writeFile(file, json(value), { flag: 'wx' });
function passInterval(passed, total) {
  if (!total) return null;
  const z = 1.95996398454,
    p = passed / total,
    divisor = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / divisor;
  const margin = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / divisor;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}
async function exists(file) {
  try {
    await access(file);
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}
async function sourceHash() {
  const files = ['cases.mjs', 'judge.mjs', 'gateway.mjs', 'study.mjs', 'package-lock.json'];
  const sources = await Promise.all(
    files.map((f) => readFile(new URL(f, import.meta.url), 'utf8')),
  );
  return hash(sources.map((s) => s.replace(/\r\n/g, '\n')).join('\0'));
}

async function freeze(folder, design) {
  const arms = design.arms ?? design;
  const limits = design.limits ?? originalLimits;
  const timeoutSecondsPerCall = design.timeoutSecondsPerCall ?? 120;
  if (
    !phases.every((p) => Number.isSafeInteger(limits[p]) && limits[p] > 0) ||
    !Number.isSafeInteger(timeoutSecondsPerCall) ||
    timeoutSecondsPerCall <= 0 ||
    timeoutSecondsPerCall * 1000 > 2147483647
  )
    throw Error('The shared per-phase token limits and request timeout must be positive integers.');
  if (
    Object.keys(arms).sort().join(',') !== 'bare,single,team' ||
    ![arms.team, arms.single].every((a) => Array.isArray(a) && a.length === 3) ||
    !Array.isArray(arms.bare) ||
    arms.bare.length !== 1 ||
    !Object.values(arms)
      .flat()
      .every((s) => typeof s === 'string' && s.trim())
  )
    throw Error(
      'Design needs three explicit team models, the same single model for all three phases, and one bare model.',
    );
  if (new Set(arms.single).size !== 1 || arms.bare[0] !== arms.single[0])
    throw Error('The single and bare controls must use the same model.');
  await mkdir(path.dirname(folder), { recursive: true });
  await mkdir(folder);
  const assignments = [];
  for (const [i, task] of tasks.entries()) {
    // Rotate the order across tasks, then keep outputs anonymous at the judge.
    const order = ['team', 'single', 'bare'];
    for (let j = 0; j < order.length; j++)
      assignments.push({
        task: task.id,
        arm: order[(j + i) % order.length],
        blindId: randomUUID(),
      });
  }
  const blueprint = {
    schema: 1,
    preregisteredAt: new Date().toISOString(),
    codeHash: await sourceHash(),
    arms,
    limits,
    timeoutSecondsPerCall,
    primary: 'fully accepted tasks',
    secondary: 'fraction of frozen behavior checks passed per task',
    cost: 'sum actual reported USD across all attempts and phases divided by accepted tasks; unknown if any receipt lacks documented USD',
    stages: phases,
    instructions,
    taskHashes: tasks.map((t) => ({
      id: t.id,
      source: t.source,
      base: t.baseline,
      sha256: hash(json(t)),
    })),
    assignments,
  };
  await exclusive(path.join(folder, 'protocol.json'), blueprint);
  console.log('Frozen ' + assignments.length + ' assignments in ' + folder);
}

async function runEntry(folder, entry, protocol, base, key) {
  const task = tasks.find((t) => t.id === entry.task);
  const dir = path.join(folder, entry.blindId);
  await mkdir(dir, { recursive: true });
  if (await exists(path.join(dir, 'complete.json'))) return;
  const stages = entry.arm === 'bare' ? ['implement'] : phases;
  const notes = {};
  for (const [index, stage] of stages.entries()) {
    const receipt = path.join(dir, stage + '.json');
    if (await exists(receipt)) {
      notes[stage] = await read(receipt);
      continue;
    }
    const marker = path.join(dir, stage + '.started.json');
    if (await exists(marker))
      throw Error(
        'A request already began without a final receipt at ' +
          marker +
          '. Its partial output is preserved. Do not resend it.',
      );
    const prompt = [
      instructions[stage],
      task.brief,
      'Existing implementation:\n' + task.starter,
      stage === 'implement' && notes.plan?.text ? 'Plan:\n' + notes.plan.text : '',
      stage === 'review' ? 'Candidate:\n' + (notes.implement?.text || '(none)') : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const model = protocol.arms[entry.arm][index];
    await exclusive(marker, {
      startedAt: new Date().toISOString(),
      promptHash: hash(prompt),
      model,
      phase: stage,
    });
    const output = await completion(
      base,
      key,
      model,
      prompt,
      protocol.limits[stage],
      protocol.timeoutSecondsPerCall,
      (text) => appendFile(path.join(dir, stage + '.partial.txt'), text),
    );
    const temporary = receipt + '.new';
    await writeFile(temporary, json(output), { flag: 'wx' });
    await rename(temporary, receipt);
    notes[stage] = output;
    console.log(
      task.id,
      entry.arm,
      stage,
      output.status,
      output.finish,
      output.text.length,
      output.error ?? '',
    );
  }
  const draft = candidate(notes.implement.text);
  const final =
    entry.arm === 'bare' || notes.review.text.trim() === 'KEEP'
      ? draft
      : candidate(notes.review.text);
  await writeFile(path.join(dir, 'first.js'), draft);
  await writeFile(path.join(dir, 'final.js'), final);
  await exclusive(path.join(dir, 'complete.json'), {
    finishedAt: new Date().toISOString(),
    draftHash: hash(draft),
    finalHash: hash(final),
  });
}

async function report(folder, protocol) {
  // The deterministic judge receives only candidate text and arguments. No names, timings, plan, or billing fields enter it.
  const rows = [];
  for (const entry of protocol.assignments) {
    const dir = path.join(folder, entry.blindId);
    if (!(await exists(path.join(dir, 'complete.json')))) continue;
    const complete = await read(path.join(dir, 'complete.json'));
    const task = tasks.find((t) => t.id === entry.task);
    const first = await readFile(path.join(dir, 'first.js'), 'utf8'),
      last = await readFile(path.join(dir, 'final.js'), 'utf8');
    if (hash(first) !== complete.draftHash || hash(last) !== complete.finalHash)
      throw Error('Changed candidate ' + entry.blindId);
    const firstScore = await judge(first, task.cases),
      finalScore = first === last ? firstScore : await judge(last, task.cases);
    const calls = [];
    for (const phase of entry.arm === 'bare' ? ['implement'] : phases) {
      const {
        requestedModel,
        reportedModel,
        finish,
        error,
        inputTokens,
        outputTokens,
        costUsd,
        costSource,
        elapsedMs,
      } = await read(path.join(dir, phase + '.json'));
      calls.push({
        phase,
        requestedModel,
        reportedModel,
        finish,
        error,
        inputTokens,
        outputTokens,
        costUsd,
        costSource,
        elapsedMs,
      });
    }
    rows.push({ task: task.id, arm: entry.arm, first: firstScore, final: finalScore, calls });
  }
  const sums = (list, key) =>
    list.every((c) => typeof c[key] === 'number') ? list.reduce((a, c) => a + c[key], 0) : null;
  const groups = {};
  for (const arm of Object.keys(protocol.arms)) {
    const armRows = rows.filter((r) => r.arm === arm),
      calls = armRows.flatMap((r) => r.calls);
    const accepted = armRows.filter((r) => r.final.accepted).length;
    const allUsd = calls.length ? sums(calls, 'costUsd') : null;
    groups[arm] = {
      tasks: armRows.length,
      firstAccepted: armRows.filter((r) => r.first.accepted).length,
      accepted,
      passedChecks: armRows.reduce((a, r) => a + r.final.passed, 0),
      checks: armRows.reduce((a, r) => a + r.final.total, 0),
      acceptedRateWilson95: passInterval(accepted, armRows.length),
      calls: calls.length,
      reportedCharges: calls.filter((c) => c.costSource === 'reported').length,
      inputTokens: calls.length ? sums(calls, 'inputTokens') : null,
      outputTokens: calls.length ? sums(calls, 'outputTokens') : null,
      totalUsd: allUsd,
      costPerAcceptedUsd:
        accepted && allUsd !== null && armRows.length === tasks.length ? allUsd / accepted : null,
      aggregateCallMs: calls.reduce((a, c) => a + c.elapsedMs, 0),
    };
  }
  const paired = {
    teamWins: 0,
    ties: 0,
    singleWins: 0,
    metric: 'checks passed on each identical task',
  };
  for (const task of tasks) {
    const a = rows.find((r) => r.arm === 'team' && r.task === task.id),
      b = rows.find((r) => r.arm === 'single' && r.task === task.id);
    if (a && b)
      paired[
        a.final.passed === b.final.passed
          ? 'ties'
          : a.final.passed > b.final.passed
            ? 'teamWins'
            : 'singleWins'
      ]++;
  }
  const summary = {
    protocol: hash(json(protocol)),
    status: rows.length === protocol.assignments.length ? 'complete' : 'partial',
    taskCount: tasks.length,
    scope:
      'Three public-source-derived function-repair exercises, one run per configuration and task. Deterministic blinded checks.',
    groups,
    paired,
    rows,
  };
  await writeFile(path.join(folder, 'summary.json'), json(summary));
  console.log(json({ status: summary.status, groups, paired }));
}

async function main() {
  const [command, dir, designPath] = process.argv.slice(2);
  if (command === 'baseline') {
    for (const t of tasks) {
      const score = await judge(t.starter, t.cases);
      if (score.accepted) throw Error('No reproducing case for ' + t.id);
      console.log(t.id, score.passed + '/' + score.total);
    }
    return;
  }
  if (!dir || !['freeze', 'run', 'score'].includes(command))
    throw Error('Usage: study.mjs baseline | freeze DIR MODELS.json | run DIR | score DIR');
  const folder = path.resolve(dir);
  if (command === 'freeze') return freeze(folder, await read(designPath));
  const protocol = await read(path.join(folder, 'protocol.json'));
  if (protocol.codeHash !== (await sourceHash()))
    throw Error('Use the same committed study code that froze this run.');
  if (command === 'score') return report(folder, protocol);
  const base = process.env.SHIFT_RESEARCH_ENDPOINT?.replace(/\/$/, ''),
    key = process.env.SHIFT_PROJECT_RESEARCH_KEY;
  if (!base || !key)
    throw Error('Set the designated project endpoint and credential in the operator environment.');
  const endpoint = new URL(base);
  if (
    !['http:', 'https:'].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  )
    throw Error('Invalid research endpoint.');
  const response = await fetch(base + '/models', {
    headers: { authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error('Project model catalogue returned HTTP ' + response.status);
  const available = new Set((await response.json()).data.map((m) => m.id));
  for (const id of Object.values(protocol.arms).flat())
    if (!available.has(id)) throw Error('Project model unavailable: ' + id);
  // Two independent requests at a time. A completed receipt is never billed again on resume.
  for (let i = 0; i < protocol.assignments.length; i += 2) {
    const batch = await Promise.allSettled(
      protocol.assignments.slice(i, i + 2).map((e) => runEntry(folder, e, protocol, base, key)),
    );
    for (const r of batch) if (r.status === 'rejected') throw r.reason;
  }
  await report(folder, protocol);
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
