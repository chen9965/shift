# Your First Contribution to shift

Welcome. This guide gets you from clone to merged PR in one pass.

## What is shift

shift is a local CLI that schedules a batch of coding agents like a row of workers on a night shift: each gets its own `git worktree` ("workstation"), a prompt with a file allowlist (the job), and its own branch (the deliverable). You sleep, the workers run, and in the morning `shift report` shows which branches earned a merge and which got fired.

## Prerequisites

- **Node 18.17+**.
- **A harness on `PATH`** — `claude`, `codex`, `aider`, or `gemini`. You only need this to run shift itself; development uses the fake agent below.
- **Zero runtime dependencies is a hard constraint.** `npm ls --omit=dev` must list only `@shift-run/cli` itself. Use only Node standard library modules (`node:child_process`, `node:fs/promises`, `node:path`, `node:util`). ANSI colors, tables, and progress bars are hand-written in `src/util/ansi.ts` — no chalk, no cli-tables.
- **Do not run real agents for testing.** That burns your own API money and is slow. Use `scripts/fake-agent.mjs`, which simulates five behaviors: normal, out-of-bounds, hits a locked file, dies, and idles.

## Your first PR

1. **Fork and clone** the repo, then `npm install && npm run build`. Verify with `node dist/cli.js --help`.
2. **Branch from main**: `git checkout -b fix/short-descriptive-name`. One PR = one behavior. If you have two ideas, open two PRs.
3. **Pick a changeable area.** The pure functions `split`, `guard`, and `churn` are the highest-value targets — any behavior change there **must** come with tests.
4. **Write the change.** Error handling rule: throw a `ShiftError` with an actionable message for things the user can fix (e.g. "Move the repo to C:\s\ or set worktreeRoot."); let our bugs propagate — never `catch { console.log('error') }`, that hides bugs. Comments explain *why*, not *what* (✅ "Windows detached gives the child an unclosable console", ❌ "spawn a detached process").
5. **Test**: `npm run smoke` must be green. This runs the full pipeline against the fake agent — no cost, no harness needed. If you changed `split`/`guard`/`churn`, unit tests for the new behavior too.
6. **Commit and open the PR.** Commit messages and discussion in Chinese or English, both fine; code comments in English.

Reproduction-quality issues are top-tier too: attach `.shift/config.json` (sanitized), `.shift/sessions/<id>/session.json`, and the last 100 lines of the failing worker's `log.txt` — with those three files most bugs are diagnosable without reproduction.

## What we will NOT merge

These rules protect core product promises — the maintainer is one person and "no" usually means "this would break something more important."

- **Any runtime dependency.** Zero-dependency is the product promise; `npm ls --omit=dev` must stay self-only.
- **A web UI or desktop app.** The TUI is the endpoint.
- **Model API calls or proxying.** shift only drives the harness you already pay for; API calls change what the product is.
- **Changing `HourBucket` fields.** That is the experiment data format; changes break alignment with historical data.
- **Turning "out-of-bounds ⇒ fired" into a warning.** The discard gate is the core differentiator — discuss in an issue, do not PR.
- **Telemetry, analytics, crash reporting.** shift never touches the network; that is a selling point.
- **License changes.** MIT is a commitment.

If you are unsure whether "can we add X" fits, open an issue first. Many reasonable-looking features get declined solely because they break the zero-dependency or no-network promise.

## Common mistakes (Windows edition)

Most shift users are on Windows, and Windows is not a second-class platform. Two traps from `docs/15-FIELD-NOTES.md`:

1. **Windows path ceiling: pre-check at runtime, never judge by length.** The failure threshold varies by environment (git version, `core.longpaths`, drive): 131 chars passed on one machine, 271 failed on another, 216 failed on a third. It cannot be judged by string length alone: a worktree's `.git` is a *text file containing an absolute path*, so `core.longpaths` often does not save you, and shift nests another level via `.shift/worktrees/<worker>/`. Consequence: worktrees live beside the repo at a short path (not inside it), and `shift init`/`shift doctor` do a *real create-then-delete test*.
2. **No POSIX signals on Windows, and `detached: true` is a trap.** Node's `SIGTERM` is effectively a hard kill there, and `detached: true` gives the child its own unclosable console. The correct way to stop a process tree is `taskkill /PID <pid> /T /F` (the `/T` kills the whole tree), and `--detach` re-spawns itself instead of using the `detached` spawn flag. Follow this pattern in any process-management code.

## Code of conduct

One rule: criticize the tool, the design, or the maintainer's judgment — welcome. Attack a person — not welcome. No CLA, no sign-up; your contribution stays yours under MIT.

Security issues: do not open a public issue — see [SECURITY.md](../SECURITY.md).
