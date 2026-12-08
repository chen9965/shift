// Repository-derived, bounded repair tasks. Rubrics and held-out input vectors are frozen before inference.
const revision = 'fe58d6456ecc411abe909adbf6276e22ab3039ca';
const time = (n) => '2026-11-01T00:00:' + String(n).padStart(2, '0') + 'Z';
const actor = (name, entries) => ({
  name,
  files: entries.map(([file, n, action]) => ({ path: file, lastTouchedAt: time(n), action })),
});
const change = (file, aggressor, victim, victimAction, n) => ({
  file,
  aggressor,
  victim,
  victimAction,
  timestamp: time(n),
});
export const tasks = [
  {
    id: 'git-numstat',
    source: 'src/core/worktree.ts',
    baseline: 'a9dbb1b6da0c280bcc6bfcfc89d0b56c3ce6daa5',
    brief:
      'Repair solve(output), the parser for git diff --numstat --find-renames -z. Return {added,removed,files}. Count binary records as one file with zero lines for a dash. A rename header ends in a tab and a NUL, followed by two nonempty NUL-terminated paths. Each rename is one file. Ordinary paths may have tabs and newlines. Empty input is valid. Throw on malformed counts, missing paths, truncated NUL termination and stray records. Deliver standalone JavaScript.',
    starter: String.raw`function solve(output) {
  const rows = output.split('\0').filter(Boolean);
  let added = 0, removed = 0;
  for (const row of rows) {
    const [a, d] = row.split('\t');
    if (a !== '-') added += Number(a);
    if (d !== '-') removed += Number(d);
  }
  return {added,removed,files:rows.length};
}`,
    cases: [
      { args: [''], want: { added: 0, removed: 0, files: 0 } },
      { args: ['4\t2\ta\tb\nc\0'], want: { added: 4, removed: 2, files: 1 } },
      { args: ['0\t0\t\0old\0new\0'], want: { added: 0, removed: 0, files: 1 } },
      { args: ['-\t-\t\0a\0b\0' + '9\t1\tq\0'], want: { added: 9, removed: 1, files: 2 } },
      { args: ['1\t3\t\0a\0'], throws: true },
      { args: ['1z\t1\ta\0'], throws: true },
      { args: ['1\t1\ta'], throws: true },
      { args: ['4\t2\tname\0stray\0'], throws: true },
    ],
  },
  {
    id: 'locked-globs',
    source: 'src/core/split.ts',
    baseline: revision,
    brief:
      'Repair solve(file, pattern) for Shift lock globs using POSIX relative paths. A whole **/ segment matches zero or more complete directory segments. It must never absorb a partial filename. A trailing ** matches any remainder. * and ? do not cross /. A pattern with no slash matches the basename at any depth. All other characters including regex punctuation are literals. Return a boolean. Preserve case. Deliver standalone JavaScript.',
    starter: String.raw`function solve(file, glob) {
  let out = '^';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i+1] === '*') { out += '.*'; i++; if (glob[i+1] === '/') i++; }
      else out += '[^/]*';
    } else if (ch === '?') out += '[^/]';
    else if ('\\^$.|+()[]{}'.includes(ch)) out += '\\' + ch;
    else out += ch;
  }
  const re = new RegExp(out+'$');
  return re.test(file) || re.test(file.split('/').pop());
}`,
    cases: [
      { args: ['src/main.ts', 'src/**/main.ts'], want: true },
      { args: ['src/a/b/main.ts', 'src/**/main.ts'], want: true },
      { args: ['src/supermain.ts', 'src/**/main.ts'], want: false },
      { args: ['sub/build.lock', '*.lock'], want: true },
      { args: ['a/b/c.js', 'a/*.js'], want: false },
      { args: ['src/sub/ac.js', 'src/**/a?.js'], want: true },
      { args: ['src/a[1].js', 'src/a[1].js'], want: true },
      { args: ['src/a1.js', 'src/a[1].js'], want: false },
      { args: ['in/nested/foo', 'in/**'], want: true },
      { args: ['preREADME', '**/README'], want: false },
    ],
  },
  {
    id: 'agent-handoffs',
    source: 'proto/relations.mjs',
    baseline: revision,
    brief:
      'Repair solve(session). Each worker has name and files [{path,lastTouchedAt,action}]. For each file in chronological order emit one handoff when its writer changes. Repeated touches by the same writer update the previous action without a handoff. The next handoff names the immediately preceding writer as victim, their latest action as victimAction, the new writer as aggressor, and the new touch time as timestamp. Return {file,aggressor,victim,victimAction,timestamp} records sorted by timestamp; keep input order of touches on a file for ties. An empty input or one writer produces []. Deliver standalone JavaScript.',
    starter: `function solve(session) {
  const byFile = new Map();
  for (const w of session) for (const f of w.files) {
    if (!byFile.has(f.path)) byFile.set(f.path, []);
    byFile.get(f.path).push({worker:w.name,ts:f.lastTouchedAt,action:f.action});
  }
  const out=[];
  for(const [file,touches] of byFile) {
    const sorted=[...touches].sort((a,b)=>new Date(a.ts)-new Date(b.ts));
    const victim=sorted[0];
    for(const ag of sorted.slice(1)) if(ag.worker!==victim.worker) out.push({file,aggressor:ag.worker,victim:victim.worker,victimAction:victim.action,timestamp:ag.ts});
  }
  return out.sort((a,b)=>new Date(a.timestamp)-new Date(b.timestamp));
}`,
    cases: [
      { args: [[]], want: [] },
      {
        args: [
          [
            actor('A', [
              ['x', 1, 'edit'],
              ['x', 2, 'create'],
            ]),
          ],
        ],
        want: [],
      },
      {
        args: [
          [
            actor('A', [
              ['x', 1, 'create'],
              ['x', 2, 'edit'],
            ]),
            actor('B', [
              ['x', 3, 'edit'],
              ['x', 4, 'delete'],
            ]),
          ],
        ],
        want: [change('x', 'B', 'A', 'edit', 3)],
      },
      {
        args: [
          [
            actor('A', [
              ['x', 1, 'create'],
              ['x', 4, 'delete'],
            ]),
            actor('B', [['x', 2, 'edit']]),
            actor('C', [['x', 3, 'move']]),
          ],
        ],
        want: [
          change('x', 'B', 'A', 'create', 2),
          change('x', 'C', 'B', 'edit', 3),
          change('x', 'A', 'C', 'move', 4),
        ],
      },
      {
        args: [
          [
            actor('A', [
              ['x', 3, 'edit'],
              ['y', 2, 'create'],
            ]),
            actor('B', [
              ['x', 1, 'edit'],
              ['y', 5, 'delete'],
            ]),
          ],
        ],
        want: [change('x', 'A', 'B', 'edit', 3), change('y', 'B', 'A', 'create', 5)],
      },
      {
        args: [
          [
            actor('A', [['x', 1, 'add']]),
            actor('B', [['x', 1, 'edit']]),
            actor('C', [['x', 1, 'move']]),
          ],
        ],
        want: [change('x', 'B', 'A', 'add', 1), change('x', 'C', 'B', 'edit', 1)],
      },
    ],
  },
];
