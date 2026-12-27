import type { TeamNotice, TeamRun, TimelineEntry, TeamSummary } from '../types/protocol';

// A terminal notice is permanent. Whether that patch is still applied is
// mutable, so never use the historic summary while reading the checkout.
export type ReviewState =
  | { state: 'checking' | 'unavailable' }
  | { state: 'ready'; phase: TeamRun['status']; review?: TeamRun['arenaReview'] };

export function currentReview(notice: TeamNotice, live?: ReviewState) {
  if (notice.phase !== 'completed' && notice.phase !== 'failed') return;
  return live?.state === 'ready' && live.phase === notice.phase ? live.review : undefined;
}

export function reportDetail(notice: TeamNotice, arena: boolean, live: ReviewState | undefined,
  labels: { checking: string; unavailable: string }) {
  if ((!arena && !notice.candidateChecks) || (notice.phase !== 'completed' && notice.phase !== 'failed'))
    return notice.detail;
  if (live?.state === 'checking') return labels.checking;
  if (live?.state !== 'ready' || live.phase !== notice.phase) return labels.unavailable;
  // A run can fail before reaching its judge. In that case detail describes
  // the failure rather than the application of a candidate.
  return live.review?.summary || notice.detail;
}

export function recordedChecks(notice: TeamNotice, review?: TeamRun['arenaReview']) {
  // A fresh review supersedes the embedded copy, even when it has no checks.
  return review ? review.candidateChecks : notice.candidateChecks;
}

// Use the candidate session, never row order. A retry can replace one child while
// keeping the rest of the report. Old reports have no instrumented checks.
export function deliveryRows(notice: TeamNotice, review?: TeamRun['arenaReview']) {
  const rows = new Map(recordedChecks(notice, review)?.map(row => [row.sessionId, row.commands]));
  return (notice.deliveries ?? []).map(out => {
    const tests = rows.get(out.sessionId);
    return { ...out, checks: tests ? Object.entries(tests) : undefined };
  });
}

// Same filename, different worktrees. Resolve identity by session even when a
// retry changes order. The display name must never be used as the file path.
export function deliveryFiles(notice: TeamNotice, review: TeamRun['arenaReview'], candidateLabel: string) {
  const files = notice.files ?? [];
  const candidates = new Map(recordedChecks(notice, review)?.map(row => [row.sessionId, row.candidate]));
  const titles = new Map(notice.deliveries?.map(row => [row.sessionId, row.title]));
  const names = new Map<string, number>();
  const owners = files.map(file => {
    const letter = candidates.get(file.sessionId);
    const owner = letter ? candidateLabel + ' ' + letter : titles.get(file.sessionId);
    const label = owner ? owner + ' · ' + file.path : file.path;
    names.set(file.path, (names.get(file.path) ?? 0) + 1);
    return label;
  });
  const labels = new Set<string>();
  const repeated = new Set<string>();
  for (const label of owners) {
    if (labels.has(label)) repeated.add(label);
    labels.add(label);
  }
  const selected = review?.status === 'checks-passed' ? review.deliverySessionId : undefined;
  return files.map((file, i) => {
    if (names.get(file.path) === 1) return { ...file, displayName: file.path };
    const label = owners[i];
    return { ...file, displayName: repeated.has(label) ? '#' + (i + 1) + ' · ' + label : label };
  }).sort((a,b) => Number(b.sessionId === selected) - Number(a.sessionId === selected));
}

type Report = Extract<TimelineEntry, {type: 'team-notice'}>;
const terminal = new Set(['completed', 'failed', 'cancelled']);

// Keep the event log and its reducer indices intact. A resumed task supersedes the
// old pause/failure card, while approvals for different children stay independent.
export function presentTimeline(entries: TimelineEntry[], teams: TeamSummary[], resolved: Set<string>) {
  const latest = new Map<string, Report>();
  const live = new Map(teams.map(team => [team.id, team]));
  const anchors = new Set<string>();
  for (const entry of entries) {
    if (entry.type === 'user' && entry.teamRunId) anchors.add(entry.teamRunId);
    if (entry.type !== 'team-notice' || entry.notice.phase === 'approval') continue;
    latest.set(entry.notice.runId, entry);
  }
  const visible: TimelineEntry[] = [];
  const reported = new Set<string>();
  for (const entry of entries) {
    if (entry.type === 'team-notice') {
      const {runId, phase, approvalId} = entry.notice;
      const team = live.get(runId);
      const last = latest.get(runId);
      if (phase === 'approval') {
        if ((approvalId && resolved.has(approvalId)) ||
            (last && last.seq > entry.seq && terminal.has(last.notice.phase)) ||
            (team && team.updatedAt >= entry.at && terminal.has(team.status))) continue;
      } else {
        if (entry !== last) continue;
        if (team && team.updatedAt > entry.at && team.status !== phase) continue;
        if (terminal.has(phase)) reported.add(runId);
        // The inline run card already shows progress and completion. Preserve
        // reports carrying content, files, actions or a missing parent card.
        if (phase === 'completed' && anchors.has(runId) && !entry.notice.detail &&
          !entry.notice.files?.length && !entry.notice.deliveries?.length && !entry.notice.childSessionId) continue;
      }
    }
    if (entry.type === 'tool' && entry.name === 'delegate_tasks') {
      let id = entry.teamRunId;
      if (!id && entry.ok && entry.output) {
        try {
          const result = JSON.parse(entry.output);
          if (typeof result?.runId === 'string') id = result.runId;
        } catch { /* Keep ordinary tool output. */ }
      }
      if (id) {
        if (anchors.has(id)) continue;
        anchors.add(id);
        if (!entry.teamRunId) {
          visible.push({...entry, teamRunId:id});
          continue;
        }
      }
    }
    if (entry.type === 'assistant' && entry.teamRunId) {
      const last = latest.get(entry.teamRunId);
      const detail = last?.notice.detail;
      if (detail && last && entry.seq < last.seq) {
        if (entry.text === detail) continue;
        if (entry.text.startsWith(detail + '\n\n')) {
          visible.push({...entry, text:entry.text.slice(detail.length + 2)});
          continue;
        }
      }
    }
    visible.push(entry);
  }
  return { visible, reported };
}
