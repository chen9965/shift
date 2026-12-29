// A unified diff contains fragments, not necessarily a parseable JS/TS file.
// Keep line boundaries and string arguments, but do not count examples inside
// comments or literals as assertions or calls. Each hunk starts independently.
function codeLines(lines: string[], names: Map<string, number>) {
  const literals = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*(?:\x60|$)/g;
  return lines.join('\n').replace(literals, value => {
    // Keep literal identities comparable across both sides without exposing
    // the contents of a test title to the code and assertion matchers.
    const breaks = '\n'.repeat(value.split('\n').length - 1);
    if (value.startsWith('/')) return ' ' + breaks;
    const name = value.slice(1, -1);
    if (!names.has(name)) names.set(name, names.size);
    const token = /^(skip|only|todo)$/.test(name) ? name : names.get(name);
    return '"' + token + '"' + breaks;
  }).split('\n');
}

type TestCall = { title?: string; flags: Map<string, number> };

// The top frame distinguishes test options and callback bodies from nested
// objects or callbacks where a similarly named parameter can mean something else.
function nodeOptions(lines: string[], rows: string[], previous?: Set<string>) {
  const options = new Map<number, Set<string>>();
  const stack: { call?: TestCall; options?: TestCall; callback?: TestCall; context?: string }[] = [];
  const calls: TestCall[] = [];
  const tokens: { value: string; line: number }[] = [];
  for (const [line, text] of lines.entries()) {
    for (const [value] of text.matchAll(/"[^"]*"|[\w$]+|=>|[^\s]/g)) tokens.push({ value, line });
  }
  const at = (i: number) => tokens[i]?.value ?? '';
  for (const [i, token] of tokens.entries()) {
    const { value, line } = token;
    const parent = stack.at(-1);
    if ('({['.includes(value)) {
      const todo = at(i - 1) === 'todo' && at(i - 2) === '.';
      if (value === '(' && /^(test|it|describe|suite)$/.test(at(i - (todo ? 3 : 1)))) {
        const call: TestCall = { title: at(i + 1).startsWith('"') ? at(i + 1) : undefined, flags: new Map() };
        if (todo) call.flags.set('todo', tokens[i - 1]!.line);
        calls.push(call);
        stack.push({ call });
      } else if (value === '{' && parent?.call && /^[,(]$/.test(at(i - 1))) {
        stack.push({ options: parent.call });
      } else if (value === '{' && parent?.call) {
        // t => { ... }, (t) => { ... } or function (t) { ... }
        const end = at(i - 1) === '=>' ? i - 2 : i - 1;
        const context = at(end) === ')' && at(end - 2) === '(' ? at(end - 1) : at(end);
        stack.push({ context, callback: parent.call });
      } else stack.push({});
    } else if (')}]'.includes(value)) {
      stack.pop();
    } else if ((value === 'skip' || value === 'todo') && at(i + 1) === '(' && at(i - 1) === '.' &&
        parent?.callback && parent.context === at(i - 2) && at(i - 3) !== '.') {
      parent.callback.flags.set(value, line);
    } else if (at(i + 1) === ':') {
      const flags = parent?.options?.flags;
      if (!flags || !/^[,{]$/.test(at(i - 1))) continue;
      const key = value.replace(/"/g, '');
      const literal = at(i + 2);
      if (key !== 'skip' && key !== 'only' && key !== 'todo') continue;
      flags.delete(key); // Later properties override earlier ones.
      if (literal !== 'true' && !(key !== 'only' && literal.startsWith('"'))) continue;
      if (!/^[,}]$/.test(at(i + 3))) continue;
      const changed = rows[line]?.startsWith('+') ? line : tokens[i + 2]!.line;
      flags.set(key, changed);
    }
  }
  // A new TODO is only a regression when a runnable test with the same
  // literal title disappears. Leave existing TODOs and new placeholders alone.
  const active = new Set(calls.filter(c => c.title && !c.flags.has('todo') && !c.flags.has('skip')).map(c => c.title!));
  for (const { title, flags } of calls) {
    for (const [key, changed] of flags) {
      if (key === 'todo' && (!title || !previous?.has(title) || active.has(title))) continue;
      if (!options.has(changed)) options.set(changed, new Set());
      options.get(changed)!.add(key);
    }
  }
  return { options, active };
}

export function nodeTestDiff(source: { hunks: string[][]; added: { line: number }[] }) {
  const added: { line: number; text: string; skip: boolean; only: boolean; todo: boolean }[] = [];
  const removed: { text: string }[] = [];
  for (const hunk of source.hunks) {
    const old = hunk.filter(row => row[0] !== '+');
    const next = hunk.filter(row => row[0] !== '-');
    const names = new Map<string, number>();
    const before = codeLines(old.map(row => row.slice(1)), names);
    const after = codeLines(next.map(row => row.slice(1)), names);
    const previous = after.some(line => /\btodo\b/.test(line)) ? nodeOptions(before, old).active : undefined;
    const options = previous || after.some(line => /\b(skip|only)\b/.test(line))
      ? nodeOptions(after, next, previous).options : undefined;
    let left = 0, right = 0;
    for (const row of hunk) {
      if (row[0] === '-') {
        removed.push({ text: before[left++]! });
      } else if (row[0] === '+') {
        const flags = options?.get(right);
        added.push({ line: source.added[added.length]!.line, text: after[right++]!,
          skip: !!flags?.has('skip'), only: !!flags?.has('only'), todo: !!flags?.has('todo') });
      } else {
        // A new block comment can disable unchanged lines between its delimiters.
        if (!after[right]!.trim() && before[left]!.trim()) removed.push({ text: before[left]! });
        left++;
        right++;
      }
    }
  }
  return { added, removed };
}
