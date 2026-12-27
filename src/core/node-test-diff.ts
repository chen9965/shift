// A unified diff contains fragments, not necessarily a parseable JS/TS file.
// Keep line boundaries and string arguments, but do not count examples inside
// comments or literals as assertions or calls. Each hunk starts independently.
function codeLines(lines: string[]) {
  const literals = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*(?:\x60|$)/g;
  return lines.join('\n').replace(literals, value => {
    const token = value.startsWith('/') ? ' ' : /^['"](?:skip|only)['"]$/.test(value) ? value : '""';
    return token + '\n'.repeat(value.split('\n').length - 1);
  }).split('\n');
}

// Only inspect direct properties of a literal options argument. A nested
// object or the callback body can contain unrelated skip/only properties.
function nodeOptions(lines: string[], rows: string[]) {
  const options = new Map<number, Set<string>>();
  if (!lines.some(line => /\b(?:skip|only)\b/.test(line))) return options;
  const stack: (Map<string, number> | null)[] = [];
  const objects: Map<string, number>[] = [];
  const tokens: { value: string; line: number }[] = [];
  for (const [line, text] of lines.entries()) {
    for (const [value] of text.matchAll(/"[^"]*"|'[^']*'|[\w$]+|[^\s]/g)) tokens.push({ value, line });
  }
  for (const [i, token] of tokens.entries()) {
    const { value, line } = token;
    if ('({['.includes(value)) {
      // test({ ... }) or test(name, { ... }), with a single name token.
      const start = tokens[i - 1]?.value === ',' ? i - 3 : i - 1;
      const isOptions = value === '{' && tokens[start]?.value === '(' &&
        /^(?:test|it|describe|suite)$/.test(tokens[start - 1]?.value ?? '');
      const flags = isOptions ? new Map<string, number>() : null;
      stack.push(flags);
      if (flags) objects.push(flags);
    } else if (')}]'.includes(value)) {
      stack.pop();
    } else if (tokens[i + 1]?.value === ':') {
      const flags = stack.at(-1);
      if (!flags || !/^[,{]$/.test(tokens[i - 1]?.value ?? '')) continue;
      const key = value.replace(/['"]/g, '');
      const literal = tokens[i + 2]?.value;
      if (key !== 'skip' && key !== 'only') continue;
      flags.delete(key); // Later properties override earlier ones.
      if (literal !== 'true' && !(key === 'skip' && /^['"]/.test(literal ?? ''))) continue;
      if (!/^[,}]$/.test(tokens[i + 3]?.value ?? '')) continue;
      const changed = rows[line]?.startsWith('+') ? line : tokens[i + 2]!.line;
      flags.set(key, changed);
    }
  }
  // The closing brace can be outside the diff context.
  for (const flags of objects) {
    for (const [key, changed] of flags) {
      if (!options.has(changed)) options.set(changed, new Set());
      options.get(changed)!.add(key);
    }
  }
  return options;
}

export function nodeTestDiff(source: { hunks: string[][]; added: { line: number }[] }) {
  const added: { line: number; text: string; skip: boolean; only: boolean }[] = [];
  const removed: { text: string }[] = [];
  for (const hunk of source.hunks) {
    const old = hunk.filter(row => row[0] !== '+');
    const next = hunk.filter(row => row[0] !== '-');
    const before = codeLines(old.map(row => row.slice(1)));
    const after = codeLines(next.map(row => row.slice(1)));
    const options = nodeOptions(after, next);
    let left = 0, right = 0;
    for (const row of hunk) {
      if (row[0] === '-') {
        removed.push({ text: before[left++]! });
      } else if (row[0] === '+') {
        const flags = options.get(right);
        added.push({ line: source.added[added.length]!.line, text: after[right++]!,
          skip: !!flags?.has('skip'), only: !!flags?.has('only') });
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
