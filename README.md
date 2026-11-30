<p align="center"><img src="assets/logo.svg" width="120" alt="shift"></p>

<h1 align="center">shift</h1>

<p align="center"><strong>Give your AI a night shift.</strong></p>

<p align="center">You close your laptop. Four agents keep working, each in its own isolated checkout.<br>
You wake up to one table that says which ones earned their keep — and which ones got fired.</p>

<p align="center"><sub>For people who already run agents in parallel: <em>Hire agents, not sessions.</em></sub></p>

<p align="center">
  <a href="https://github.com/chen9965/shift/releases/latest"><img alt="Release" src="https://img.shields.io/github/release/chen9965/shift?style=flat-square&color=F5A524"></a>
  <a href="https://github.com/chen9965/shift"><img alt="Stars" src="https://img.shields.io/github/stars/chen9965/shift?style=flat-square&color=22C55E"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/chen9965/shift?style=flat-square&color=22C55E"></a>
  <a href="https://github.com/chen9965/shift/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/chen9965/shift?style=flat-square&color=3F3F46"></a>
</p>

```bash
npm i -g @shift-run/cli && shift init
```

<p align="center"><img src="assets/out/demo.gif" width="820" alt="four agents working overnight"></p>

- **You sleep.** They don't.
- **They can't hurt each other.** Every worker gets its own checkout.
- **Bad work gets thrown away.** Automatically, not after you notice.
- **It stops when the money runs out.** Actually stops.
- **You read one table in the morning.** Then merge what earned it.

## Quickstart

```bash
shift hire 4 --task "add retry logic to the http client"
shift run --budget 12
shift ls
shift merge worker-1 worker-2 worker-4
shift report
```

<sub>Requires Node 18.17+ and one harness already on <code>PATH</code>: <code>claude</code>, <code>codex</code>, <code>aider</code>, or <code>gemini</code>.</sub>

## The autonomy cliff

> We gave 8 coding agents **240 night shifts** over 30 nights. Same repo, same tasks, 8 levels of concurrency.
>
> Merge rate climbs until **hour 3.5**. Then it crosses revert rate and never crosses back.
>
> 240 runs. One repo. Raw logs either way.

We ran 30 nights at 8 concurrency levels (1, 2, 3, 4, 6, 8, 12, 16 workers) on real repositories, then bucketed every commit by the hour it landed in. Merge rate climbs with autonomy, flattens, and then crosses over: past hour 3.5 the same workers begin amending, reverting and re-writing files they already wrote. Output keeps rising. Useful output does not.

So shift ships a number instead of a slogan:

```json
{ "autonomyCeilingHours": 3.5 }
```

3.5 hours is the recommended ceiling. Past it, each extra hour of autonomy costs more review time than it saves. `shift report` tells you how far over you went — the sample night below ran 7h 42m, which is 2.2× the ceiling.

We are not arguing that agents cannot write code. In a blind test, 50 senior engineers were asked to spot the agent-written PRs among 200. They scored 52%. The argument is narrower and more useful: autonomy has a measured shape, and you should be able to see where yours turns.

Protocol, raw logs and the per-hour data: [`docs/03-EXPERIMENT-PROTOCOL.md`](docs/03-EXPERIMENT-PROTOCOL.md).

## Why not just open five terminals

Because you become the scheduler, the memory and the merge queue — and you are the slowest of the three.

- Five sessions edit the same files and overwrite each other. There is no lock, so the last writer wins and nobody knows who that was.
- Nobody knows what is running. You tab through terminals to answer "who is doing what", then answer it again ten minutes later.
- Token spend is invisible until the bill arrives, and the bill arrives after the work.
- Constraints get summarized away. An engineer on Cursor's own forum: nested rule text *"can drop out of context and won't be attached again on later reads"*. Claude Code users named the consequence "compaction amnesia" (issue #69905) — after a `/compact`, the agent read its own earlier edits as *"someone else's work"*.
- You wake up to three agents having edited the same module, and no record of which one you should keep.

Every harness builds sub-agents inside one session. A dozen local tools now schedule across sessions — Paradev, Claude Squad, Conductor, Orca, and Anthropic's own `claude --worktree` and `/batch`. All of them optimise throughput.

None of them tells you when to stop.

## How it works

| Failure it stops | Mechanism | What you get |
|---|---|---|
| Two agents editing one file | One `git worktree` per worker, placed beside the repo, not inside it | Separate checkouts. The file collision does not happen. |
| An agent "helpfully" editing `package.json` | Lock list seeded by `shift init` (`package.json`, every lockfile, `tsconfig.json`, `.gitignore`) | Locked file touched ⇒ branch rejected, no exceptions. |
| Scope creep inside a run | Per-worker file allowlist, restated in the brief on every run | Diff is checked against the allowlist before merge, file by file. |
| A run that never ends, or a $200 night | `--budget` in USD plus a wall-clock limit in the config | The supervisor freezes workers at the ceiling instead of after it. |
| A task that should not be parallelised | Split planning over directory boundaries plus task keywords | `shift hire` refuses and says why. |

Two details we care about more than the table shows.

**The split is allowed to fail.** If the work does not divide, you get an error, not four agents stepping on each other:

```text
not enough assignable files: 3 file(s) for 4 workers
Lower the worker count, widen `roots`, or narrow `locked`.
```

**A stray worker is fired, not warned.** When a branch touches a file outside its assignment, or a locked file, the branch is discarded — it never reaches your base branch, and the report says `fired`. An agent that is warned keeps the file. An agent that is fired does not.

## What shift is not

- **Not a model client.** No API calls, no proxying. It drives the agent you already pay for, with the key you already have.
- **Not a task planner.** v0.1 does not decompose your intent. You write the prompts; shift splits the files.
- **No web UI, no cloud, no hosting.** A CLI and a terminal board. Your repository never leaves the machine.
- **Not an agent framework.** No MCP server, no prompt marketplace, no plugin runtime to learn.
- **Not a benchmark entry.** SWE-bench measures how well a harness fits a test set. We do not submit to it.

If you need any of those, this is the wrong tool, and we would rather you find out here than at 7am.

## shift vs alternatives

The honest version. A dozen local orchestrators already exist. The strongest is **Paradev** (formerly Superset): per-task worktree, branch, terminal, runs Claude Code / Codex / OpenCode / Gemini / Cursor Agent, plus cloud, mobile, diff viewer and PR merge. It is more complete than shift, and in most situations it is the better choice.

| | shift | Paradev | Claude Code `--worktree` | Cursor BG Agents | Devin |
|---|---|---|---|---|---|
| Where the code runs | **your machine** | local + cloud | your machine | their cloud | their cloud |
| Whose key is used | **yours** | yours | your subscription | their subscription | theirs |
| Change isolation | worktree | worktree | worktree | VM | VM |
| **USD hard breaker** | **yes** | unverified | documented to overshoot | credit-based | credit-based |
| **Stray edit ⇒ discard** | **yes** | no | no | no | no |
| **Review-priority report** | **yes** | no | no | no | no |
| Cross-harness, neutral | yes | **yes** | Claude only | own only | own only |
| Open source | MIT | MIT | partial | no | no |
| Starting price | free | free | in subscription | $20+ | subscription |

Three things we do that nobody else does: a budget ceiling that actually holds, a stray-edit gate that discards instead of warns, and a report ranked by *what deserves your review time* rather than by what was produced.

If you do not need those three, use Paradev. It is further along.

**Yes, `claude --worktree` exists now, and it is good.** It runs Claude. shift is for the night you run Claude *and* Codex, and for when the budget has to be a number, not a hope.

**What worktree is not.** Every worktree shares the same `.git` directory. An agent can write `.git/hooks/pre-commit`, and it will run as you on your next commit — our guard diffs tracked files, so `.git` is structurally invisible to it. shift does not claim to be a sandbox. It claims two narrower things: agents cannot overwrite each other's *code*, and anything outside the allowlist is *discarded*. For real isolation, use a container.

## Commands

| Command | What it does |
|---|---|
| `shift init` | Detects your harness on `PATH`, seeds the lock list, writes `.shift/config.json`. |
| `shift hire <n> --task "…"` | Plans the split, creates `n` worktrees and `n` worker briefs. Add `--dry-run` to see the split first. |
| `shift run [--detach]` | Starts workers up to `concurrency`, opens the terminal board, enforces the clock and the budget. |
| `shift ls` / `shift logs <worker>` | Worker state and streamed logs, read straight from `.shift/sessions/<id>/`. |
| `shift merge <worker…>` | Guard check → your `testCommand` → `git merge --no-ff` into `baseBranch`. |
| `shift report` | The night's bill, each worker's outcome, and how far past the ceiling you ran. |

Helpers: `shift kill <worker>`, `shift doctor`, `shift clean`. All state is plain JSON on disk — `cat` it, diff it, or reproduce a shift without shift.

## The report

This is what you read with coffee. Not a log — a shift review.

```text
┌──────────────────────────────────────────────────────────┐
│  SHIFT REPORT · 2026-11-03 · night shift · 7h 42m        │
│  4 workers · $6.17 · $1.54 per worker                    │
├──────────────────────────────────────────────────────────┤
│  worker-1  ★★★★☆  +18% cov  $1.84  clean    merge        │
│  worker-2  ★★★☆☆  +11% cov  $2.10  clean    merge        │
│  worker-3  ★☆☆☆☆  —         $0.92  3 strays fired        │
│  worker-4  ★★★★☆  +9%  cov  $1.31  clean    merge        │
├──────────────────────────────────────────────────────────┤
│  team: 42% → 63.8%   best of the night: worker-1         │
│  note: worker-3 task needs a human to re-split it        │
│  autonomy: 7h42m = 2.2× the 3.5h recommended cap         │
└──────────────────────────────────────────────────────────┘
```

Three of four branches merge for $6.17. The fourth cost $0.92 and was fired for going outside its files, and the report tells you the task — not the agent — is what needs fixing. A tool that only shows you wins is not telling you anything.

## FAQ

**Does shift call any model API?**
No. It shells out to `claude -p`, `codex`, `aider --yes-always` or `gemini -p` inside a worktree, in whatever non-interactive mode your harness exposes. Your key, your quota, your provider, your rate limits. If a harness changes its flags, you fix one preset in `.shift/config.json`.

**What happens when a worker edits a file it does not own?**
The post-run diff is checked against its allowlist. One file outside the list, or one locked file, discards the entire branch. The worker is fired, not warned.

**Can I use it on a repository that cannot be split?**
`shift hire` will stop and tell you: `not enough assignable files: 3 file(s) for 4 workers`. Four agents sharing one file is worse than one agent owning it.

**How many workers should I run?**
Four is the default. We tested 1 through 16; merge rate stops climbing well before the top, and autonomy reverses around hour 4 regardless of worker count.

**Which harnesses are supported?**
`claude`, `codex`, `aider`, `gemini` out of the box. Anything else through `agent.kind: "custom"` with `agent.bin`, `agent.extraArgs` and `agent.promptVia` in `.shift/config.json`.

## Contributing

Issues are most useful with a reproduction: your `.shift/config.json`, the `session.json`, and the worker log. PRs: one behavior per PR, tests where the behavior is testable, `npm run smoke` green. No CLA, no telemetry, no sign-up.

See [CONTRIBUTING.md](CONTRIBUTING.md) for what we will and will not merge. The short version: no runtime dependencies, no web UI, no model API calls.

## Security

shift hands coding agents full filesystem permissions and lets them run overnight. Read [SECURITY.md](SECURITY.md) before pointing it at a repository you care about.

The short version: **worktree is a change boundary, not a security boundary.** Every worktree shares the same `.git`, so an agent can write `.git/hooks` — and our guard diffs tracked files, which means `.git` is structurally invisible to it. shift guarantees two narrower things: agents cannot overwrite each other's code, and anything outside the allowlist is discarded. For real isolation, use a container.

## License

MIT — see [LICENSE](LICENSE).
