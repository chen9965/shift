export type DiffLineKind = 'file-header' | 'hunk' | 'add' | 'del' | 'context' | 'meta';

export interface ParsedDiffRow {
  id: string;
  filePath: string | null;
  kind: DiffLineKind;
  oldLine: number | null;
  newLine: number | null;
  content: string;
}

const HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/;

function normalizeDiffHeaderPath(raw: string): string {
  const cleaned = raw.trim().replace(/^"|"$/g, '');
  if (cleaned === '/dev/null') {
    return cleaned;
  }
  return cleaned.replace(/^[ab]\//, '');
}

export function parseUnifiedPatch(patch: string): ParsedDiffRow[] {
  if (!patch || !patch.trim()) {
    return [];
  }

  const lines = patch.replace(/\r\n/g, '\n').split('\n');
  const rows: ParsedDiffRow[] = [];

  let currentFile: string | null = null;
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('diff --git ')) {
      inHunk = false;
      const parts = line.slice('diff --git '.length).trim().split(/\s+/);
      const bSide = parts[parts.length - 1] || '';
      currentFile = normalizeDiffHeaderPath(bSide);
      rows.push({
        id: `r-${i}`,
        filePath: currentFile,
        kind: 'file-header',
        oldLine: null,
        newLine: null,
        content: currentFile || line,
      });
      continue;
    }

    if (!inHunk && line.startsWith('+++ ')) {
      const target = normalizeDiffHeaderPath(line.slice(4));
      if (target && target !== '/dev/null') {
        currentFile = target;
        // If no preceding diff --git header created a file-header row, insert one
        const prev = rows[rows.length - 1];
        if (!prev || prev.filePath !== currentFile) {
          rows.push({
            id: `fh-${i}`,
            filePath: currentFile,
            kind: 'file-header',
            oldLine: null,
            newLine: null,
            content: currentFile,
          });
        }
      }
      continue;
    }

    if (!inHunk && (line.startsWith('--- ') || line.startsWith('index ') || line.startsWith('new file') || line.startsWith('deleted file'))) {
      continue;
    }

    const hunkMatch = line.match(HUNK_HEADER_RE);
    if (hunkMatch) {
      inHunk = true;
      oldLine = Number.parseInt(hunkMatch[1], 10) || 1;
      newLine = Number.parseInt(hunkMatch[2], 10) || 1;
      rows.push({
        id: `r-${i}`,
        filePath: currentFile,
        kind: 'hunk',
        oldLine: null,
        newLine: null,
        content: line,
      });
      continue;
    }

    if (inHunk) {
      if (line.startsWith('+')) {
        rows.push({
          id: `r-${i}`,
          filePath: currentFile,
          kind: 'add',
          oldLine: null,
          newLine: newLine++,
          content: line.slice(1),
        });
        continue;
      }
      if (line.startsWith('-')) {
        rows.push({
          id: `r-${i}`,
          filePath: currentFile,
          kind: 'del',
          oldLine: oldLine++,
          newLine: null,
          content: line.slice(1),
        });
        continue;
      }
      if (line.startsWith(' ')) {
        rows.push({
          id: `r-${i}`,
          filePath: currentFile,
          kind: 'context',
          oldLine: oldLine++,
          newLine: newLine++,
          content: line.slice(1),
        });
        continue;
      }
      if (line.startsWith('\\')) {
        rows.push({
          id: `r-${i}`,
          filePath: currentFile,
          kind: 'meta',
          oldLine: null,
          newLine: null,
          content: line,
        });
        continue;
      }
    }

    if (line.trim().length > 0) {
      rows.push({
        id: `r-${i}`,
        filePath: currentFile,
        kind: 'meta',
        oldLine: null,
        newLine: null,
        content: line,
      });
    }
  }

  return rows;
}

export function getDiffStatusBadge(status: string): {
  code: string;
  label: string;
  tone: 'add' | 'del' | 'mod';
} {
  const upper = (status || '').trim().toUpperCase();
  if (upper.startsWith('A') || upper === '??' || upper === 'UNTRACKED' || upper === 'ADDED') {
    return { code: 'A', label: '新增', tone: 'add' };
  }
  if (upper.startsWith('D') || upper === 'DELETED') {
    return { code: 'D', label: '删除', tone: 'del' };
  }
  if (upper.startsWith('R')) {
    return { code: 'R', label: '重命名', tone: 'mod' };
  }
  return { code: upper.slice(0, 1) || 'M', label: '修改', tone: 'mod' };
}
