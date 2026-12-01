# Worker-3 (Kit 🔍) — First-Day Failure Scenarios From the User's Perspective

> Shift v0.1, first real night, first real user. This is not the risk register —
> the register (`docs/08-RISK-REGISTER.md`) tracks project-level risk. This file
> tracks **the five most likely ways an actual user's first shift run goes wrong**,
> described from inside the user's chair. Each scenario: what the user did, what
> happens, what the product should do about it, and whether the current design
> covers it (yes / no / partial). Sources: FIELD-NOTES (`docs/15-FIELD-NOTES.md`),
> SECURITY.md, RISK-REGISTER R01/R05/R09/R13.

---

## Scenario 1 — "The repo was fine yesterday, now `shift run` dies"

**What the user did:** Cloned a normal mid-size monorepo onto `D:\`, ran
`shift init` from a long path (Chinese username in `C:\Users\张三\...`, or a deep
`node_modules` tree), and hit `shift run`.

**What happens:** `git worktree add` exits 128 with `fatal: '$GIT_DIR' too big`.
Field evidence: two independent environments failed at **216 chars** and **271
chars** respectively — the threshold moves with `core.longpaths`, git version,
and drive letter, so no fixed number is trustworthy. Worse: the worktree `.git`
is a **plain text file containing an absolute path**, so `core.longpaths=true`
often does not save it. shift adds another 30–60 chars
(`.shift/worktrees/<worker>/`), pushing repos that were previously fine over the
260-limit. If the user also has `core.autocrlf=true` (the observed default on
Windows), even the workers that *do* start produce CRLF ghost diffs, and the
out-of-bounds guard fires on files nobody touched. The user's first experience:
"installed the tool, three of six commands broke, and the tool fired a good
worker for a change nobody made."

**Consequence:** First-night total failure; issue-tracker pile-up within 48h;
the "this tool is broken on Windows" reputation sticks.

**Product should:** (a) runtime precheck that does an **actual create-then-delete
test** of a worktree, not string-length arithmetic; (b) default worktree root at
a sibling short path (e.g. `C:\s\<repo-hash>\<worker>`) instead of inside the
repo; (c) check `LongPathsEnabled` registry + `core.autocrlf` and print one
pasteable fix command; (d) ship `--isolation=copy` (robocopy) as a guaranteed
fallback; (e) normalize pure line-ending diffs before the guard runs.

**Coverage:** **partial.** R01 lists all five actions, but the field notes show
the failure threshold is environment-dependent and CRLF ghost-diffs still reach
the guard — the precheck and CRLF normalization must be *implemented and gated
in CI*, not just registered as risk.

---

## Scenario 2 — "I nested a shift inside a shift"

**What the user did:** The user's shift session runs an agent whose task is,
innocently, "set up a second sub-project" — and the agent (or the user, manually)
runs `shift init` **inside an existing worktree**, creating worktree-of-worktree.
Path budget: parent worktree already consumed its allowance; the nested
`.shift/worktrees/` adds another layer. Additionally, `git worktree add --force`
has been observed to **exit 0 with no warning** when the target branch is already
checked out by another live worktree — two workers silently write the same
branch, and the last writer wins with no error anywhere.

**What happens:** Nested runs hit the path ceiling (Scenario 1 amplified), and
`--force` branch collisions produce **silent data corruption** — a worker's
commits vanish, the report looks green, and the user discovers the loss after
merging.

**Product should:** (a) refuse `shift init` when the working directory is already
inside a shift-managed worktree (detect the `.git` *file*, which marks a linked
worktree, versus the `.git` directory of the primary repo); (b) after every
`worktree add`, verify branch exclusivity (parse `git worktree list --porcelain`
and refuse duplicates even when git returned 0); (c) `-b` branch collisions exit
255 — map that exit code explicitly instead of treating all nonzero as "unknown".

**Coverage:** **no.** The register covers index.lock contention (R04) and shared
files (R05), but nested-worktree detection and the `--force` exit-0 silent-branch-
share trap are absent from both the register and the design docs.

---

## Scenario 3 — "The worker wrote into `.git/hooks`, and my own commits now run its code"

**What the user did:** Merged the night's report, accepted a worker branch that
looked clean, kept using the repo normally. Then, days later, pushed to a remote
and noticed a hook they never wrote.

**What happens:** All shift worktrees **share one `.git`**. A compromised or
prompt-injected agent can write `.git/hooks/pre-commit` or add a `core.pager`
hook in `.git/config`. The guard diffs `git diff --name-only`, and **`.git`
contents never appear in a diff** — the boundary guard is structurally blind
here. On Windows, hooks execute with the user's own identity on the user's own
next commit. SECURITY.md declares this "structural, not a bug" — but from the
user's chair it is a first-day hazard, not a footnote, because the *default* run
leaves hooks writable.

**Product should:** (a) on `init`, snapshot hook/config checksums and warn before
`merge`/`push` if they changed mid-shift; (b) optionally set
`core.hooksPath` to a shift-managed read-only location for the duration of a
shift; (c) print an explicit "worker touched `.git`" line in `shift report` —
the user currently gets zero signal; (d) keep the container recommendation
prominent in `shift run` output, not only in SECURITY.md.

**Coverage:** **partial.** SECURITY.md discloses the gap honestly and the threat-
model table marks it ❌ — but disclosure is not mitigation; no detection, no
reporting line, and no runtime guard exists.

---

## Scenario 4 — "The budget said $0 while the bill said $40"

**What the user did:** Set `--budget 10`, went to sleep. One harness under-reports
or reports nothing.

**What happens:** Budget triage depends on harness-reported cost, and the field
notes prove the sources lie in different directions: Claude Code's
`total_cost_usd` is officially a **client-side estimate, not the bill**, and its
own `--max-budget-usd` is documented as *"Spend can pass the cap"*; Codex's JSONL
carries **tokens but no USD** at all (cost must be computed from a price table
the user may never configure); aider has no unified cost field. An agent that
never emits cost events is invisible to the breaker — the 60-second checker sees
$0 and keeps the worker alive. Overnight, with 8 workers and high concurrency,
the register's own trigger fires: single-night spend 20%+ over budget, with a
>15% gap between `report` dollars and the provider bill. **The breaker is
trust-based, and the agent controls the trust source.**

**Product should:** (a) three-source metering, take the **max** (harness self-report
/ local token×price estimate / log parsing) as in R09; (b) token-count fallback:
if no USD is reported, compute it from the price table and *label the estimate*
in `report`; (c) soft-freeze new task launches at 80% and hard SIGTERM at 100%
**independent of cost reporting** — fall back to a wall-clock cap (`--until`)
as an agent-independent breaker; (d) in `shift report`, mark any worker with
zero cost telemetry as `cost: unknown`, never `$0.00`.

**Coverage:** **partial.** R09 specifies the three-source max and default budget
($10/worker), but the "agent emits no cost events at all" degenerate case has no
documented fallback, and SECURITY.md already warns "do not treat it as financial
insurance" — the product needs the token×price floor before launch day, not a
disclaimer.

---

## Scenario 5 — "I closed my laptop lid; in the morning all four workers are 'unknown'"

**What the user did:** Launched `shift run --detach` with 4 workers at 23:00 on a
laptop, then closed the lid / let Windows Update reboot the machine. Next morning:
`shift report`.

**What happens:** Sleep kills the worker processes silently. Windows complicates
recovery further: Node has no POSIX signals there — `SIGTERM` is effectively a
hard kill, `detached: true` gives children an **irreversible separate console**,
and the correct teardown is `taskkill /PID <pid> /T /F`. Without persisted state,
`report` cannot distinguish "worker crashed at 00:10" from "worker finished
successfully" — the register's R13 trigger appears verbatim: worker status
"unknown", no PID record, no heartbeats. Half-written diffs sit uncommitted in
worktrees; the user cannot tell salvage from garbage, and their instinct ("just
merge everything") produces the worst possible first-night outcome.

**Product should:** (a) PID + heartbeat file per worker (30s cadence) so `report`
classifies "interrupted" distinctly from "failed" (R13 already specifies this);
(b) `init` prints the concrete keep-alive command for the OS (`powercfg` guidance
on Windows, `caffeinate -s` on macOS) at `--detach` time, not in docs;
(c) on interrupted workers, run a salvage pass: stage-and-branch the uncommitted
diff as `salvage/<worker>` so nothing is silently lost; (d) test
`taskkill /T` against the real three-layer chain (shift → agent shell → tool)
on Windows — field notes flag this as an open `[待核实]` item; the sweep is
unproven until measured.

**Coverage:** **partial.** R13 lists PID/heartbeat and state-file mitigation, and
the taskkill Windows reality is documented in FIELD-NOTES §2.1 — but the salvage
of half-finished diffs and the "interrupted ≠ failed" report semantics are not
specified anywhere yet, and the `taskkill /T` depth question is still untested.

---

## Kit's closing note 🔍

Three of the five scenarios share one root pattern: **a component the product
trusts turns out to be untrustworthy** (git's exit codes, the agent's cost
self-report, the OS process tree). The other two are the classic "works on my
machine" path/OS drift. The register tracks them as R01/R09/R13 plus structural
disclosure — but on day one, the user does not read the risk register; they read
`shift report`. Everything above should be visible *in the report*, not just in
the threat model.
