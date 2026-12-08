export type Level = 'info' | 'ok' | 'warn' | 'error' | 'debug';

const PREFIX: Record<Level, string> = {
  info: '•',
  ok: '✓',
  warn: '!',
  error: '✗',
  debug: '·',
};

let verbose = Boolean(process.env.SHIFT_VERBOSE);

export const setVerbose = (v: boolean): void => {
  verbose = v;
};

export const log = {
  info: (msg: string) => console.log(`${PREFIX.info} ${msg}`),
  ok: (msg: string) => console.log(`${PREFIX.ok} ${msg}`),
  warn: (msg: string) => console.log(`${PREFIX.warn} ${msg}`),
  error: (msg: string) => console.error(`${PREFIX.error} ${msg}`),
  debug: (msg: string) => {
    if (verbose) console.log(`${PREFIX.debug} ${msg}`);
  },
  plain: (msg = '') => console.log(msg),
  /** Section header used by ls / report. */
  head: (msg: string) => console.log(`\n${msg}`),
};

/** Thrown for expected, user-fixable failures. The CLI prints `.message` and exits 1. */
export class ShiftError extends Error {
  readonly hint?: string;
  constructor(message: string, hint?: string) {
    super(message);
    this.name = 'ShiftError';
    this.hint = hint;
  }
}

export function fail(message: string, hint?: string): never {
  throw new ShiftError(message, hint);
}
