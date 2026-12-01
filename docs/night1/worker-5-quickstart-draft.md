# 30-Second Quickstart — Zero to Report

Assumes `npm i -g @shift-run/cli` just finished, you are inside a clean git repo
on a named branch (`main`), and one harness (`claude`/`codex`/`aider`/`gemini`)
is on `PATH`. Never use `npx shift` — that package name belongs to something else.

**1. `shift init`**
✓ Prints a box: `agent claude (/usr/local/bin/claude)`, `base main @ <sha>`,
`budget $12.00 / shift`, `locked 14 globs`, plus `next: shift hire 4 --task "…"`.
✗ `shift: no coding agent found on PATH` → install a harness (exit code is still 0; init doesn't fail).

**2. `shift hire 2 --dry-run --task "add tests for utils"`**
✓ Prints a split table (`#  files  owns`), e.g. `1 │ 41 │ src/utils/**, test/**`.
Zero disk changes. Checks: file counts differ <30%; no two workers own the same directory.
✗ `this task cannot be parallelised` (exit 3) → lower worker count or widen `roots`.

**3. `shift hire 2 --task "add tests for utils"`**
✓ Same table plus `branch shift/<date>/<id>/worker-{1..2}` and `next: shift run`.
`git worktree list` now shows 2 extra checkouts.

**4. `shift run`**
✓ Terminal board every 250 ms: two rows go `queued` → `run`, `cost` climbs from `$0.00`,
rows end in `done`. `Ctrl-C` kills workers but keeps branches (`--resume` continues).

**5. `shift ls`**
✓ Status table: session header (duration, spend), then `done` per worker.
✗ `stray` → diff touched a locked/foreign file; `failed` → check `shift logs 1`.

**6. `shift merge worker-1`**
✓ Guard check → your `testCommand` → `git merge --no-ff` lands on `main`.
✗ `working tree is dirty` (exit 3) → commit or stash first; add `.shift/` to `.gitignore`.

**7. `shift report`**
✓ Final box: cost per worker, star ratings, merge/fired outcomes, and
`autonomy: 1h42m = 0.5× the 3.5h cap`. That table is your morning coffee.

Failures cascade forward: fix `init` before `hire`, `hire` before `run`.
Full diagnostics: `shift doctor`, `shift logs <worker>`, `docs/13-OPS-RUNBOOK.md`.
