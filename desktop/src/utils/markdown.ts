export type InlineSpan =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: InlineSpan[] }
  | { type: 'em'; children: InlineSpan[] }
  | { type: 'link'; children: InlineSpan[]; href: string };

export type MarkdownNode =
  | { type: 'paragraph'; spans: InlineSpan[] }
  | { type: 'heading'; level: 1 | 2 | 3 | 4; spans: InlineSpan[] }
  | { type: 'code'; language: string; code: string; closed: boolean }
  | { type: 'blockquote'; lines: InlineSpan[][] }
  | { type: 'list'; ordered: boolean; start: number; items: InlineSpan[][] }
  | { type: 'table'; headers: InlineSpan[][]; rows: InlineSpan[][][] }
  | { type: 'hr' };

const INLINE_TOKEN_RE =
  /(`[^`\n]+`)|(\*\*(?!\s)(?:(?!\*\*)[^\n])+?\*\*)|(__[^\n]+?__)|(\*(?!\s)(?:(?!\*)[^\n])+?\*)|(\[([^\]\n]+)\]\((<[^>\n]+>|(?:[^()\n]|\([^()\n]*\))+)\))/g;

export function parseInline(input: string, depth = 0): InlineSpan[] {
  if (!input) {
    return [];
  }
  if (depth > 6) {
    return [{ type: 'text', text: input }];
  }
  const spans: InlineSpan[] = [];
  let lastIndex = 0;

  for (const match of input.matchAll(INLINE_TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      spans.push({ type: 'text', text: input.slice(lastIndex, idx) });
    }
    const full = match[0];
    if (match[1]) {
      spans.push({ type: 'code', text: full.slice(1, -1) });
    } else if (match[2] || match[3]) {
      spans.push({ type: 'strong', children: parseInline(full.slice(2, -2), depth + 1) });
    } else if (match[4]) {
      spans.push({ type: 'em', children: parseInline(full.slice(1, -1), depth + 1) });
    } else if (match[5] && match[6] && match[7]) {
      spans.push({
        type: 'link',
        children: parseInline(match[6], depth + 1),
        href: match[7].trim().replace(/^<(.+)>$/,'$1'),
      });
    } else {
      spans.push({ type: 'text', text: full });
    }
    lastIndex = idx + full.length;
  }

  if (lastIndex < input.length) {
    spans.push({ type: 'text', text: input.slice(lastIndex) });
  }
  return spans;
}

function isTableDivider(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) {
    return false;
  }
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function splitTableCells(line: string): InlineSpan[][] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => parseInline(cell.trim()));
}

export function parseMarkdownBlocks(raw: string): MarkdownNode[] {
  if (!raw) {
    return [];
  }

  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const nodes: MarkdownNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (``` or ~~~)
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})\s*([^\s`~]*)\s*$/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const language = fenceMatch[2] || '';
      const codeLines: string[] = [];
      let closed = false;
      i += 1;
      while (i < lines.length) {
        const candidate = lines[i];
        if (candidate.trim().startsWith(fence) && candidate.trim().slice(fence.length).trim() === '') {
          closed = true;
          i += 1;
          break;
        }
        codeLines.push(candidate);
        i += 1;
      }
      nodes.push({
        type: 'code',
        language,
        code: codeLines.join('\n'),
        closed,
      });
      continue;
    }

    // Horizontal rule
    if (/^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)) {
      nodes.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = line.match(/^\s*(#{1,6})\s+(.+?)\s*$/);
    if (headingMatch) {
      const rawLevel = headingMatch[1].length;
      const level = (Math.min(4, Math.max(1, rawLevel)) as 1 | 2 | 3 | 4);
      nodes.push({
        type: 'heading',
        level,
        spans: parseInline(headingMatch[2]),
      });
      i += 1;
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const headers = splitTableCells(line);
      const rows: InlineSpan[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableCells(lines[i]));
        i += 1;
      }
      nodes.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: InlineSpan[][] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(parseInline(lines[i].replace(/^\s*>\s?/, '')));
        i += 1;
      }
      nodes.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: InlineSpan[][] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(parseInline(lines[i].replace(/^\s*[-*+]\s+/, '')));
        i += 1;
      }
      nodes.push({ type: 'list', ordered: false, start: 1, items });
      continue;
    }

    // Ordered list
    const olMatch = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
    if (olMatch) {
      const start = Number.parseInt(olMatch[1], 10) || 1;
      const items: InlineSpan[][] = [];
      while (i < lines.length) {
        const m = lines[i].match(/^\s*\d+[.)]\s+(.+)$/);
        if (!m) {
          break;
        }
        items.push(parseInline(m[1]));
        i += 1;
      }
      nodes.push({ type: 'list', ordered: true, start, items });
      continue;
    }

    // Paragraph (join contiguous plain lines)
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i];
      const nextTrim = next.trim();
      if (
        !nextTrim ||
        /^\s*(`{3,}|~{3,})/.test(next) ||
        /^\s*#{1,6}\s+/.test(next) ||
        /^\s*>\s?/.test(next) ||
        /^\s*[-*+]\s+/.test(next) ||
        /^\s*\d+[.)]\s+/.test(next) ||
        /^(\*{3,}|-{3,}|_{3,})$/.test(nextTrim) ||
        (next.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    nodes.push({
      type: 'paragraph',
      spans: parseInline(paraLines.join('\n')),
    });
  }

  return nodes;
}
