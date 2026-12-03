import path from 'node:path';

export function pathsOverlap(a: string, b: string) {
  const within = (parent: string, child: string) => {
    const relative = path.relative(parent, child);
    return (
      relative === '' ||
      (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
    );
  };
  return within(a, b) || within(b, a);
}
interface Mutation {
  path: string;
  done: Promise<void>;
}
const mutations = new Set<Mutation>();

// File writes reserve the target. Commands reserve their working directory.
// Take all earlier overlapping reservations in order so a command cannot starve.
export async function withMutation<T>(target: string, signal: AbortSignal, work: () => Promise<T>) {
  signal.throwIfAborted();
  const earlier = [...mutations].filter((m) => pathsOverlap(m.path, target)).map((m) => m.done);
  let release!: () => void;
  const mine = {
    path: target,
    done: new Promise<void>((resolve) => {
      release = resolve;
    }),
  };
  mutations.add(mine);
  let interrupt: (() => void) | undefined;
  try {
    if (earlier.length) {
      const stopped = new Promise<never>((_, reject) => {
        interrupt = () => reject(signal.reason);
        signal.addEventListener('abort', interrupt, { once: true });
      });
      await Promise.race([Promise.all(earlier), stopped]);
    }
    signal.throwIfAborted();
    return await work();
  } finally {
    if (interrupt) signal.removeEventListener('abort', interrupt);
    mutations.delete(mine);
    release();
  }
}
