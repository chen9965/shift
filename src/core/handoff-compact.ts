const ANSI_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1B\\))/g;
const DATA_URI_RE = /data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]{120,}/gi;

const HIGH_SIGNAL_LINE_RE =
  /^\s*(?:#{1,4}\s|\[R\d+\]|VERDICT:|WINNER:|POLISH_NEEDED:|diff --git |@@ |\+\+\+ |--- |(?:PASS|FAIL|ERROR|WARN|BLOCKER)\b|(?:ok|not ok)\s+\d+)|(?:src|lib|app|pkg|tests?)\/[^\s:]+\.[a-z0-9]+(?::\d+)?/i;

/**
 * Deterministically strips terminal noise, duplicated lines, and oversized inline blobs
 * from upstream task results before passing scoped handoffs to downstream agents.
 * When output still exceeds `budget`, retains head, high-signal evidence lines, and tail.
 */
export function compactHandoffText(raw: string, budget?: number): string {
  if (!raw) return '';

  // 1. Strip ANSI escape codes & carriage-return spinner overwrites
  let cleaned = raw
    .replace(ANSI_RE, '')
    .replace(DATA_URI_RE, '[inline-image-omitted]')
    .replace(/\r\n/g, '\n');

  const rawLines = cleaned.split('\n').map((line) => {
    const crIdx = line.lastIndexOf('\r');
    return crIdx >= 0 ? line.slice(crIdx + 1) : line;
  });

  // 2. Collapse consecutive identical lines and >2 consecutive blank lines
  const deduped: string[] = [];
  let prev = '';
  let repeatCount = 0;
  let blankRun = 0;

  const flushRepeat = () => {
    if (repeatCount > 1) {
      deduped.push(`  [… repeated ${repeatCount} more times]`);
    } else if (repeatCount === 1) {
      deduped.push(prev);
    }
    repeatCount = 0;
  };

  for (const line of rawLines) {
    const trimmedRight = line.trimEnd();
    if (trimmedRight === '') {
      flushRepeat();
      blankRun++;
      if (blankRun <= 1) deduped.push('');
      prev = '';
      continue;
    }
    blankRun = 0;
    if (trimmedRight === prev) {
      repeatCount++;
      continue;
    }
    flushRepeat();
    deduped.push(trimmedRight);
    prev = trimmedRight;
  }
  flushRepeat();

  cleaned = deduped.join('\n').trim();
  if (!budget || budget <= 0 || cleaned.length <= budget) {
    return cleaned;
  }

  // 3. Signal-aware compaction when exceeding budget: preserve head, high-signal middle lines, and tail
  const lines = cleaned.split('\n');
  const prefix = (s: string, n: number) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, '');
  const suffix = (s: string, n: number) => s.slice(-n).replace(/^[\uDC00-\uDFFF]/, '');
  const gap = '\n[…]\n';
  if (budget <= gap.length) return prefix(cleaned, budget);
  if (lines.length === 1 || budget < 64) {
    const room = budget - gap.length;
    const tail = Math.ceil(room / 3);
    return prefix(cleaned, room - tail) + gap + suffix(cleaned, tail);
  }
  const headBudget = Math.floor(budget * 0.42);
  const tailBudget = Math.floor(budget * 0.25);
  const signalBudget = Math.max(0, budget - headBudget - tailBudget - 48);

  const headParts: string[] = [];
  let headLen = 0;
  let headEndIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    // Oversized edge lines must not crowd out the other sections.
    const l = i === 0 ? prefix(lines[i]!, headBudget) : lines[i]!;
    if (headLen + l.length + 1 > headBudget && headParts.length > 0) break;
    headParts.push(l);
    headLen += l.length + 1;
    headEndIdx = i + 1;
  }

  const tailParts: string[] = [];
  let tailLen = 0;
  let tailStartIdx = lines.length;
  for (let i = lines.length - 1; i >= headEndIdx; i--) {
    const l = i === lines.length - 1 ? suffix(lines[i]!, tailBudget) : lines[i]!;
    if (tailLen + l.length + 1 > tailBudget && tailParts.length > 0) break;
    tailParts.unshift(l);
    tailLen += l.length + 1;
    tailStartIdx = i;
  }

  const signalParts: string[] = [];
  let signalLen = 0;
  for (let i = headEndIdx; i < tailStartIdx; i++) {
    const l = lines[i]!;
    if (!HIGH_SIGNAL_LINE_RE.test(l)) continue;
    const clipped = l.length > 220 ? prefix(l, 219) + '…' : l;
    if (signalLen + clipped.length + 1 > signalBudget) break;
    signalParts.push(clipped);
    signalLen += clipped.length + 1;
  }

  const pieces = [headParts.join('\n')];
  if (signalParts.length > 0) {
    pieces.push('[… key evidence extracted …]\n' + signalParts.join('\n'));
  }
  if (tailParts.length > 0) {
    pieces.push('[…]\n' + tailParts.join('\n'));
  }

  return pieces.join('\n');
}
