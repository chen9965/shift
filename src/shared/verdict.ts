import type { TeamPreset, TeamRun, TeamTask, Worker } from './team.js';

export type VerdictTone = 'pass' | 'warn' | 'fail';

export interface VerdictCriticScore {
  id: string;
  name: string;
  role: string;
  avatarSeed: string;
  score: number | null;
  quote: string;
}

export interface VerdictData {
  preset: TeamPreset | 'default';
  verdict: string;
  tone: VerdictTone;
  score: number;
  headline: string;
  summary: string;
  critics: VerdictCriticScore[];
  findings: string[];
  shipPrompt: string;
  shipLabel?: string;
  structured: boolean;
  cleanMarkdown: string;
}

export function isDreamTeamPreset(preset: TeamPreset | undefined | null): preset is 'roast-code' | 'yc-pitch' | 'content-studio' {
  return preset === 'roast-code' || preset === 'yc-pitch' || preset === 'content-studio';
}

function clampScore(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(Math.min(10, Math.max(0, value)) * 10) / 10;
  }
  if (typeof value === 'string') {
    const match = /([0-9]+(?:\.[0-9]+)?)\s*(?:\/\s*10)?/.exec(value.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n)) {
        return Math.round(Math.min(10, Math.max(0, n)) * 10) / 10;
      }
    }
  }
  return null;
}

function inferTone(verdict: string, score: number, rawTone?: unknown): VerdictTone {
  if (rawTone === 'pass' || rawTone === 'warn' || rawTone === 'fail') return rawTone;
  const v = verdict.toLowerCase();
  if (/\b(ship|pass|admit|admitted|greenlight|approve|approved|go)\b|通过|上线|录用|绿灯|可发/.test(v)) {
    return 'pass';
  }
  if (/\b(reject|rejected|rewrite|kill|fail|failed|scrap|drop|no)\b|淘汰|重写|劝退|拒绝|重做|枪毙/.test(v)) {
    return 'fail';
  }
  if (/\b(waitlist|fix|tune|revise|rework|borderline|caution)\b|候补|先修|微调|修改|待定/.test(v)) {
    return 'warn';
  }
  if (score >= 7.5) return 'pass';
  if (score <= 4.5) return 'fail';
  return 'warn';
}

function defaultVerdictLabel(preset: TeamPreset | 'default', score: number): string {
  if (preset === 'yc-pitch') {
    return score >= 7.5 ? 'ADMITTED' : score <= 4.5 ? 'REJECTED' : 'WAITLIST';
  }
  if (preset === 'content-studio') {
    return score >= 7.5 ? 'GREENLIGHT' : score <= 4.5 ? 'SCRAP & REWRITE' : 'TUNE HOOK';
  }
  return score >= 7.5 ? 'SHIP IT' : score <= 4.5 ? 'REWRITE NOW' : 'FIX FIRST';
}

// The release gate requires an explicit decision. Reviewer scores are advisory.
function patchDecision(text: string, tone?: unknown): { verdict: string; tone: VerdictTone } {
  const lines = text.trim().split(/\r?\n/).map(line =>
    cleanLine(line.trim()).replace(/^(?:verdict|裁决|结论)\s*[:：]\s*/i, '').toUpperCase(),
  );
  const explicitPass = lines[0] === 'PASS' || lines.at(-1) === 'PASS';
  if (explicitPass && !lines.some(line => /^(REVISE|FAIL)\b/.test(line)) && tone !== 'fail' && tone !== 'warn')
    return { verdict: 'PASS', tone: 'pass' };
  return { verdict: 'REVISE', tone: tone === 'fail' ? 'fail' : 'warn' };
}

function parseJsonSafe(raw: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    /* ignore malformed candidate */
  }
  return null;
}

function balancedObjectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function isVerdictPayload(obj: Record<string, unknown>): boolean {
  const hasVerdict = typeof obj.verdict === 'string' && obj.verdict.trim().length > 0;
  const hasScore = clampScore(obj.score) !== null;
  const hasCritics = Array.isArray(obj.critics) && obj.critics.length > 0;
  const hasFindings = Array.isArray(obj.findings) && obj.findings.length > 0;
  return (hasVerdict && (hasScore || hasCritics || hasFindings)) || (hasScore && (hasCritics || hasFindings));
}

function extractVerdictJson(text: string): { payload: Record<string, unknown>; stripped: string } | null {
  const fencePattern = /\x60{3}[ \t]*([a-zA-Z0-9_-]*)[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}/g;
  for (const match of text.matchAll(fencePattern)) {
    const lang = (match[1] ?? '').toLowerCase();
    if (lang && lang !== 'json' && lang !== 'shift-verdict' && lang !== 'shift_verdict') continue;
    const candidate = parseJsonSafe((match[2] ?? '').trim());
    if (candidate && isVerdictPayload(candidate)) {
      const idx = match.index ?? 0;
      const before = text.slice(0, idx).replace(/#+\s*SHIFT_VERDICT_JSON\s*$/i, '').trimEnd();
      const after = text.slice(idx + match[0].length).trimStart();
      return {
        payload: candidate,
        stripped: [before, after].filter(Boolean).join('\n\n').trim(),
      };
    }
  }

  const markerIdx = text.indexOf('SHIFT_VERDICT_JSON');
  const searchStart = markerIdx >= 0 ? text.indexOf('{', markerIdx) : text.indexOf('{');
  let cursor = searchStart;
  let attempts = 0;
  while (cursor >= 0 && attempts < 24) {
    attempts++;
    const end = balancedObjectEnd(text, cursor);
    if (end > cursor) {
      const candidate = parseJsonSafe(text.slice(cursor, end + 1));
      if (candidate && isVerdictPayload(candidate)) {
        const before = text
          .slice(0, markerIdx >= 0 && markerIdx < cursor ? markerIdx : cursor)
          .trimEnd();
        const after = text.slice(end + 1).trimStart();
        return {
          payload: candidate,
          stripped: [before, after].filter(Boolean).join('\n\n').trim(),
        };
      }
      cursor = text.indexOf('{', end + 1);
    } else {
      cursor = text.indexOf('{', cursor + 1);
    }
  }

  return null;
}

function cleanLine(text: string): string {
  return text
    .replace(/^#+\s*/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+\.\s+/, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFirstPunchyLine(text: string, maxLen = 140): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('```') && !l.startsWith('---') && !/^SHIFT_VERDICT_JSON/i.test(l));

  for (const raw of lines) {
    const cleaned = cleanLine(raw);
    if (cleaned.length >= 12) {
      return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
    }
  }
  const fallback = cleanLine(lines[0] ?? '');
  return fallback.length > maxLen ? `${fallback.slice(0, maxLen - 1)}…` : fallback;
}

function extractScoreFromProse(text: string): number | null {
  const patterns = [
    /(?:总分|综合评分|评分|得分|score|rating)\s*[:：]?\s*([0-9]+(?:\.[0-9]+)?)\s*\/\s*10/i,
    /\b([0-9]+(?:\.[0-9]+)?)\s*\/\s*10\b/,
  ];
  for (const re of patterns) {
    const match = re.exec(text);
    if (match) {
      const score = clampScore(match[1]);
      if (score !== null) return score;
    }
  }
  return null;
}

function extractBulletFindings(text: string, limit = 4): string[] {
  const items: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!/^([-*+]|\d+\.)\s+/.test(trimmed)) continue;
    const cleaned = cleanLine(trimmed);
    if (cleaned.length < 10) continue;
    if (!items.includes(cleaned)) items.push(cleaned);
    if (items.length >= limit) break;
  }
  return items;
}

function buildFallbackShipPrompt(preset: TeamPreset | 'default', goal: string, findings: string[]): string {
  const isZh = /[\u4e00-\u9fff]/.test(goal);
  const bulletList = findings.map((f, i) => `${i + 1}. ${f}`).join('\n');
  if (preset === 'yc-pitch') {
    return isZh
      ? `基于刚才投委会的毒舌评审意见，直接为这个想法做一个可交互的高转化 Landing Page + 可点击 MVP 原型（单文件 HTML/CSS/JS 或项目内页面），正面解决以下核心短板：\n\n原始想法：${goal}\n\n必须解决的问题：\n${bulletList || '1. 强化核心价值主张与清晰定价\n2. 给出直观可交互的演示流程'}`
      : `Based on the pitch committee review, build a high-converting interactive Landing Page + clickable MVP prototype directly addressing every fatal flaw below:\n\nOriginal idea: ${goal}\n\nKey flaws to fix:\n${bulletList || '1. Sharpen core positioning and pricing\n2. Ship an interactive live workflow demo'}`;
  }
  if (preset === 'content-studio') {
    return isZh
      ? `基于刚才内容工作室的评审定稿，输出完整的逐秒拍摄/剪辑脚本 + 封面排版方案，并生成一个可视化分镜预览 HTML 文件，落实以下优化点：\n\n原始选题：${goal}\n\n核心优化项：\n${bulletList || '1. 重写黄金 3 秒强反差开场\n2. 补齐中段节奏反转与结尾强行动号召'}`
      : `Based on the content studio verdict, produce the complete beat-by-beat production script, thumbnail layout brief, and an interactive HTML storyboard preview implementing these upgrades:\n\nOriginal topic: ${goal}\n\nKey upgrades:\n${bulletList || '1. Rewrite the 3-second scroll-stopping hook\n2. Add mid-video payoff beats and a crisp closing CTA'}`;
  }
  return isZh
    ? `基于刚才代码毒舌评审的全部高优先级发现，立即并行修复以下问题并补齐自动化测试验证全绿（不要引入无关改动）：\n\n原始目标：${goal}\n\n优先修复清单：\n${bulletList || '1. 修复核心架构与边界缺陷\n2. 补充针对性回归测试并跑通'}`
    : `Fix all top-priority findings from the code roast review in parallel, add targeted regression tests, and verify everything passes cleanly:\n\nOriginal goal: ${goal}\n\nPriority fixes:\n${bulletList || '1. Resolve architecture and edge-case defects\n2. Add behavioral regression tests and verify green'}`;
}

function workerAvatarSeed(worker: Worker | undefined, taskId: string): string {
  if (!worker) return `shift-seat-${taskId}`;
  return worker.employeeId || worker.avatarSeed || `shift-worker-${worker.id}`;
}

function latestCompletedResult(task: TeamTask): string {
  for (let i = task.attempts.length - 1; i >= 0; i--) {
    const attempt = task.attempts[i];
    if (attempt?.status === 'completed' && attempt.result) return attempt.result;
  }
  return '';
}

export function parseVerdictFromRun(run: Pick<TeamRun, 'goal' | 'preset' | 'status' | 'tasks' | 'workers' | 'finalArtifactTaskId'>): VerdictData | null {
  if (!run.tasks.length) return null;

  const completedTasks = run.tasks.filter((t) => t.attempts.some((a) => a.status === 'completed' && a.result.trim().length > 0));
  if (!completedTasks.length) return null;

  const preset: TeamPreset | 'default' = run.preset ?? 'default';
  const finalTask: TeamTask | undefined =
    (run.finalArtifactTaskId ? completedTasks.find((t) => t.id === run.finalArtifactTaskId) : undefined) ??
    completedTasks.find((t) => !completedTasks.some((other) => other.dependsOn.includes(t.id))) ??
    completedTasks.at(-1);

  if (!finalTask) return null;

  const isTerminal = run.status === 'completed' || run.status === 'failed' || run.status === 'cancelled';
  const finalCompleted = Boolean(run.finalArtifactTaskId && finalTask.id === run.finalArtifactTaskId);
  const verdictCapable = isDreamTeamPreset(run.preset) || run.preset === 'verify-patch';
  if (!verdictCapable && !finalCompleted) {
    return null;
  }
  if (!finalCompleted && !isTerminal) {
    return null;
  }

  const finalText = latestCompletedResult(finalTask);
  const extracted = extractVerdictJson(finalText);
  if (!extracted && !verdictCapable) {
    return null;
  }

  const workersById = new Map(run.workers.map((w) => [w.id, w]));
  const reviewerTasks = completedTasks.filter((t) => t.id !== finalTask.id);

  const fallbackCritics: VerdictCriticScore[] = (reviewerTasks.length ? reviewerTasks : [finalTask]).slice(0, 4).map((task) => {
    const worker = workersById.get(task.workerId);
    const result = latestCompletedResult(task);
    return {
      id: task.id,
      name: worker?.name || task.title || task.id,
      role: worker?.role || task.title || 'Reviewer',
      avatarSeed: workerAvatarSeed(worker, task.id),
      score: extractScoreFromProse(result),
      quote: extractFirstPunchyLine(result, 120) || task.title || task.id,
    };
  });

  if (extracted) {
    const p = extracted.payload;
    const rawCritics = Array.isArray(p.critics) ? p.critics : [];
    const critics: VerdictCriticScore[] = [];
    for (const item of rawCritics) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `critic-${critics.length + 1}`;
      const matchedTask = run.tasks.find((t) => t.id === id || t.workerId === id);
      const matchedWorker =
        (matchedTask ? workersById.get(matchedTask.workerId) : undefined) ??
        run.workers.find((w) => w.id === id || (typeof obj.name === 'string' && w.name === obj.name));
      const quote = typeof obj.quote === 'string' && obj.quote.trim() ? obj.quote.trim() : '';
      if (!quote && !matchedWorker) continue;
      critics.push({
        id,
        name:
          (typeof obj.name === 'string' && obj.name.trim()) ||
          matchedWorker?.name ||
          matchedTask?.title ||
          id,
        role:
          (typeof obj.role === 'string' && obj.role.trim()) ||
          matchedWorker?.role ||
          matchedTask?.title ||
          'Critic',
        avatarSeed: workerAvatarSeed(matchedWorker, id),
        score: clampScore(obj.score),
        quote: quote || extractFirstPunchyLine(matchedTask?.attempts.at(-1)?.result ?? '', 120),
      });
    }

    const finalCritics = critics.length > 0 ? critics.slice(0, 4) : fallbackCritics;
    const numericCriticScores = finalCritics.map((c) => c.score).filter((s): s is number => s !== null);
    const avgScore =
      numericCriticScores.length > 0
        ? Math.round((numericCriticScores.reduce((sum, v) => sum + v, 0) / numericCriticScores.length) * 10) / 10
        : 6.5;

    const score = clampScore(p.score) ?? avgScore;
    const label = typeof p.verdict === 'string' ? p.verdict.trim() : '';
    const fallback = label || defaultVerdictLabel(preset, score);
    const { verdict, tone } = preset === 'verify-patch'
      ? patchDecision(label, p.tone)
      : { verdict: fallback, tone: inferTone(fallback, score, p.tone) };
    const findings = Array.isArray(p.findings)
      ? p.findings
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
          .slice(0, 5)
      : extractBulletFindings(extracted.stripped, 4);
    const headline =
      (typeof p.headline === 'string' && p.headline.trim()) ||
      extractFirstPunchyLine(extracted.stripped, 110) ||
      verdict;
    const summary =
      (typeof p.summary === 'string' && p.summary.trim()) ||
      extractFirstPunchyLine(extracted.stripped, 200) ||
      headline;
    const shipPrompt =
      (typeof p.shipPrompt === 'string' && p.shipPrompt.trim()) ||
      buildFallbackShipPrompt(preset, run.goal, findings);
    const shipLabel =
      typeof p.shipLabel === 'string' && p.shipLabel.trim() ? p.shipLabel.trim() : undefined;

    return {
      preset,
      verdict,
      tone,
      score,
      headline,
      summary,
      critics: finalCritics,
      findings,
      shipPrompt,
      ...(shipLabel ? { shipLabel } : {}),
      structured: true,
      cleanMarkdown: extracted.stripped || finalText,
    };
  }

  // Resilient fallback when a cheap/local model ignores JSON fencing
  const criticScores = fallbackCritics.map((c) => c.score).filter((s): s is number => s !== null);
  const score =
    extractScoreFromProse(finalText) ??
    (criticScores.length
      ? Math.round((criticScores.reduce((sum, v) => sum + v, 0) / criticScores.length) * 10) / 10
      : 6.5);
  const fallback = defaultVerdictLabel(preset, score);
  const { verdict, tone } = preset === 'verify-patch'
    ? patchDecision(finalText)
    : { verdict: fallback, tone: inferTone(fallback, score) };
  const findings = extractBulletFindings(finalText, 4);
  const headline = extractFirstPunchyLine(finalText, 110) || verdict;

  return {
    preset,
    verdict,
    tone,
    score,
    headline,
    summary: extractFirstPunchyLine(finalText, 200) || headline,
    critics: fallbackCritics,
    findings,
    shipPrompt: buildFallbackShipPrompt(preset, run.goal, findings),
    structured: false,
    cleanMarkdown: finalText,
  };
}
