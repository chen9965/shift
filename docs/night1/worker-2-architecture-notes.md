# shift · Core Data Flow — Architecture Notes (worker-2 / Ada)

> Sources: `docs/02-TECH-SPEC.md` §1, `src/core/state.ts`, `src/core/worktree.ts`, `docs/_CORE-BRIEF.md` §3.5.

## 1. The data flow: hire → run → collect → report → merge

1. **hire** — `src/cli/hire.ts` freezes `session.baseCommit` at the head of `baseBranch` (immutable thereafter), runs the split (scan → task-token scoring → directory aggregation → greedy balance), then `addWorktree()` creates one branch/worktree per worker off that commit, and writes `prompt.md` + empty `worker.json` (status `queued`) under `.shift/sessions/<id>/workers/<id>/`.
2. **run** — `src/core/runner.ts` pumps each queued worker through a semaphore: spawns the agent with `cwd` = its own worktree, streams `child.stdout` directly to `log.txt` via `fs.WriteStream` (log bytes never pass through supervisor memory), polls budget-fuse/control-files every 5 s, marks `running`.
3. **collect** — on child exit, `finishWorker()` measures from git only (`diffStat`, `commitTimestamps`, `revertCount` vs `baseCommit`) and recomputes the guard; results land on `worker.json` (`commits`, `strayFiles`, `hourBuckets`, …) with status `done | stray | failed | killed`. The supervisor is the sole writer of `.shift/`.
4. **report** — `src/core/report.ts` is display-only: aggregates `HourBucket`s into the autonomy-cliff curve (merge vs revert rate per hour) and renders ASCII tables; runs automatically at session end or on demand.
5. **merge** — `src/cli/merge.ts` processes workers in `endedAt` ascending order: re-runs the guard on the *final* diff (never trusts cache), rejects `stray` workers, then `checkout base + merge --no-ff`; tests run on the merged base, then `session.json` records `merged/mergedAt`.

**Hard invariant**: `session.baseCommit` never changes; every diff and guard verdict measures against it. Killing the supervisor and re-running `shift run` must resume from disk — this drives the atomic-write discipline and status-migration table.

## 2. Why JSON, not SQLite

From the `state.ts` header: everything shift knows lives in `.shift/sessions/<id>/` as **plain JSON plus raw agent logs**, so a shift is fully inspectable with `cat` and fully reproducible without shift itself — a hard requirement, because the pitch is "you can audit what ran on your machine last night". A database would couple the audit trail to a binary format and schema migrations, and turn `listSessions()`'s skip-corrupt resilience into recovery code instead of a `try/catch` around `JSON.parse`.

## 3. Why git worktree, not container

Per `worktree.ts` and CORE-BRIEF §3.5: git worktree ships with every developer's machine, is naturally mergeable (one branch per worker), and kills the top failure mode — two agents overwriting the same file becomes a non-event, since each agent's `cwd` *is* its own checkout.

But the scope must be stated precisely: **this is a change boundary, not a security boundary.** All worktrees share one `.git`: an agent could write `.git/hooks/pre-commit` executing under your identity later, and since the guard compares `git diff --name-only`, `.git` never appears in a diff — structurally invisible. No network, filesystem, or credential isolation either. shift promises exactly two things: agents never overwrite each other *at the code level*, and any out-of-scope change is dropped. It is not a sandbox — conflating the two is the standard marketing lie in this category, and honesty about the boundary is the trust asset.

## 4. HourBucket schema — five fields, frozen

| Field | Meaning | Why the name must survive |
|---|---|---|
| `hour` | Which hour of the run this bucket covers | x-axis of the cliff curve |
| `commits` | Commits in that hour | Numerator of merge rate |
| `reverts` | Revert/undo-signalled commits (subject heuristics) | Numerator of revert rate; the "3.5-hour" headline depends on it |
| `edits` | Total edits in the hour | Distinguishes quiet vs churning hours |
| `repeatedEdits` | Same file edited more than once — the "undoing itself" signal | Early-warning metric for self-destruction |

Renaming any field breaks every persisted `worker.json` (plain JSON, no migration layer), breaks `report.ts` aggregation, and destroys cross-run dataset comparability — the "240 runs, raw logs either way" credibility anchor requires a stable schema. Change semantics by adding a field, never by renaming.

— Ada 🧪, worker-2
