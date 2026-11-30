/**
 * Zero-dependency ANSI + terminal layout toolkit.
 *
 * shift ships with no runtime dependencies on purpose:
 *   - `npx shift` installs in well under a second
 *   - no supply-chain surface in a tool you hand your repo to
 *   - the report renderer must be deterministic across machines
 *
 * Everything here is synchronous, pure, and safe to call from a worker.
 */

const ESC = '\u001B[';

export const isTTY = (): boolean => Boolean(process.stdout.isTTY && process.env.NO_COLOR === undefined && process.env.TERM !== 'dumb');

const wrap = (open: number, close: number) => (s: string): string => (isTTY() ? `${ESC}${open}m${s}${ESC}${close}m` : s);

export const c = {
  reset: (s: string) => wrap(0, 0)(s),
  bold: wrap(1, 22),
  dim: wrap(2, 22),
  italic: wrap(3, 23),
  underline: wrap(4, 24),
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  blue: wrap(34, 39),
  magenta: wrap(35, 39),
  cyan: wrap(36, 39),
  white: wrap(37, 39),
  gray: wrap(90, 39),
  brightRed: wrap(91, 39),
  brightGreen: wrap(92, 39),
  brightYellow: wrap(93, 39),
  brightBlue: wrap(94, 39),
  brightMagenta: wrap(95, 39),
  brightCyan: wrap(96, 39),
  inverse: wrap(7, 27),
  strike: wrap(9, 29),
};

/** Strip ANSI SGR sequences so width math never counts escape bytes. */
export const stripAnsi = (s: string): string => s.replace(/\u001B\[[0-9;]*m/g, '');

/** True when the code point occupies two terminal cells (CJK, fullwidth, most emoji). */
function isWide(cp: number): boolean {
  return (
    cp >= 0x1100 && cp <= 0x115f ||
    cp === 0x2329 || cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3041 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

/** Display width in terminal cells. Handles CJK wide chars and zero-width joiners. */
export function width(s: string): number {
  const plain = stripAnsi(s);
  let w = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff) continue;
    if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) continue;
    w += isWide(cp) ? 2 : 1;
  }
  return w;
}

export function padEnd(s: string, target: number, fill = ' '): string {
  const d = target - width(s);
  return d > 0 ? s + fill.repeat(d) : s;
}

export function padStart(s: string, target: number, fill = ' '): string {
  const d = target - width(s);
  return d > 0 ? fill.repeat(d) + s : s;
}

/** Truncate to a display width, appending an ellipsis when cut. ANSI-lossy by design. */
export function truncate(s: string, target: number, ellipsis = '…'): string {
  if (width(s) <= target) return s;
  const plain = stripAnsi(s);
  let out = '';
  let w = 0;
  const budget = target - width(ellipsis);
  for (const ch of plain) {
    const cp = ch.codePointAt(0) ?? 0;
    const cw = isWide(cp) ? 2 : 1;
    if (w + cw > budget) break;
    out += ch;
    w += cw;
  }
  return out + ellipsis;
}

// ── Box drawing ────────────────────────────────────────────────────────────

export type Align = 'left' | 'right' | 'center';

export interface Column {
  header: string;
  align?: Align;
  /** Hard cap on rendered width, applied before padding. */
  max?: number;
  /** Never shrink below this width during auto-fit. */
  min?: number;
  /** Prefer dropping this column first when the table overflows the terminal. */
  priority?: number;
}

function fitCell(value: string, widthTarget: number, align: Align): string {
  return align === 'right' ? padStart(value, widthTarget) : align === 'center' ? center(value, widthTarget) : padEnd(value, widthTarget);
}

function center(s: string, target: number): string {
  const d = target - width(s);
  if (d <= 0) return s;
  const left = Math.floor(d / 2);
  return ' '.repeat(left) + s + ' '.repeat(d - left);
}

/**
 * Render a plain ASCII table. Deterministic given the same input and terminal width,
 * which is what makes it safe to diff in CI and to screenshot for the docs.
 */
export function table(columns: Column[], rows: string[][], opts: { maxWidth?: number; border?: boolean } = {}): string {
  const maxWidth = opts.maxWidth ?? (process.stdout.columns ?? 100);
  const border = opts.border ?? true;

  const natural = columns.map((col, i) => {
    const cells = [col.header, ...rows.map((r) => r[i] ?? '')];
    const w = Math.max(...cells.map((cell) => width(cell)));
    return Math.min(Math.max(w, col.min ?? 0), col.max ?? Infinity);
  });

  // Shrink the widest, lowest-priority columns until the table fits.
  const overhead = border ? columns.length * 3 + 1 : columns.length - 1;
  let budget = maxWidth - overhead;
  const order = columns.map((col, i) => ({ i, p: col.priority ?? 0 })).sort((a, b) => a.p - b.p);
  let total = natural.reduce((a, b) => a + b, 0);
  while (total > budget) {
    let shrunk = false;
    for (const { i } of order) {
      const min = columns[i]?.min ?? Math.min(4, natural[i] ?? 4);
      if ((natural[i] ?? 0) > min) {
        natural[i] = (natural[i] ?? 0) - 1;
        total--;
        shrunk = true;
        if (total <= budget) break;
      }
    }
    if (!shrunk) break;
  }

  const line = (l: string, m: string, r: string) => l + natural.map((w) => m.repeat(w + 2)).join(m === '─' ? '┬' : '┼') + r;
  const out: string[] = [];

  const renderRow = (cells: string[], bold = false) =>
    (border ? '│' : '') +
    columns
      .map((col, i) => {
        const cell = truncate(cells[i] ?? '', natural[i] ?? 0);
        const padded = fitCell(cell, natural[i] ?? 0, col.align ?? 'left');
        return ` ${bold ? c.bold(padded) : padded} `;
      })
      .join(border ? '│' : ' ') +
    (border ? '│' : '');

  if (border) out.push(c.gray(line('┌', '─', '┐')));
  out.push(renderRow(columns.map((col) => col.header), true));
  if (border) out.push(c.gray(natural.map((w) => '├' + '─'.repeat(w + 2)).join('┼') + '┤'));
  for (const row of rows) out.push(renderRow(row));
  if (border) out.push(c.gray(line('└', '─', '┘')));
  return out.join('\n');
}

// ── Bars & sparklines ─────────────────────────────────────────────────────

const BLOCKS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉', '█'];

/** Eighth-block progress bar: smooth at any width, single-line. */
export function bar(ratio: number, cells = 24, color: (s: string) => string = c.green): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const eighths = Math.round(clamped * cells * 8);
  const full = Math.floor(eighths / 8);
  const rem = eighths % 8;
  const body = '█'.repeat(full) + (BLOCKS[rem] ?? '');
  const rest = '░'.repeat(Math.max(0, cells - full - (rem > 0 ? 1 : 0)));
  return color(body) + c.gray(rest);
}

const SPARK = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

/** Sparkline for the autonomy-cliff curves. One cell per sample. */
export function sparkline(values: number[], color: (s: string) => string = c.cyan): string {
  if (values.length === 0) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return color(values.map((v) => SPARK[Math.min(7, Math.floor(((v - min) / span) * 7.999))]).join(''));
}

// ── Screen control ─────────────────────────────────────────────────────────

export const screen = {
  clear: () => (isTTY() ? process.stdout.write(`${ESC}2J${ESC}H`) : undefined),
  hideCursor: () => (isTTY() ? process.stdout.write(`${ESC}?25l`) : undefined),
  showCursor: () => (isTTY() ? process.stdout.write(`${ESC}?25h`) : undefined),
  moveHome: () => (isTTY() ? process.stdout.write(`${ESC}H`) : undefined),
  clearDown: () => (isTTY() ? process.stdout.write(`${ESC}0J`) : undefined),
};

export const termWidth = (): number => process.stdout.columns ?? 100;

/** Ruler used by `shift doctor` to prove the width math is right. */
export function ruler(n = termWidth()): string {
  return c.gray(Array.from({ length: n }, (_, i) => (i % 10 === 0 ? '|' : '·')).join(''));
}
