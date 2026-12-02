> 历史 README 宣传草稿。产品可用后由 Gemini 根据实际版本修订。当前开发状态见[仓库首页](README.md)。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.png">
    <img src="assets/logo.png" width="200" alt="shift — hire agents, not sessions">
  </picture>
</p>

<h1 align="center">shift</h1>

<p align="center">
  <strong>Hire agents, not sessions.</strong><br>
  <em>Give coding agents a shift. Close your laptop. Wake up to merged work.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/github/stars/shift-run/shift?style=flat-square&color=111111&label=stars" alt="Stars">
  <img src="https://img.shields.io/npm/v/shift?style=flat-square&color=111111&label=npm" alt="npm">
  <img src="https://img.shields.io/badge/runtime%20deps-zero-111111?style=flat-square" alt="Zero runtime deps">
  <img src="https://img.shields.io/badge/works%20with-claude%20·%20codex%20·%20more-111111?style=flat-square" alt="Agents">
  <img src="https://img.shields.io/badge/license-MIT-111111?style=flat-square" alt="MIT license">
</p>

<p align="center">
  <sub><a href="README.zh-CN.md">简体中文</a></sub>
</p>

---

<p align="center">
  <img src="assets/out/demo.gif" width="880" alt="shift: hire 4 agents for the night, each in its own git worktree, with a dollar budget and a stop time. In the morning, one report tells you who to merge and who was fired.">
</p>

<p align="center">
  <strong>Parallel agent tools answer "how do I run more?"</strong><br>
  <strong>shift answers "when should I stop?"</strong><br>
  <sub>Merge rate climbs until <strong>hour 3.5</strong> of agent autonomy. After that it crosses revert rate and never crosses back. shift ships that number, not vibes. <a href="#the-autonomy-cliff">Evidence below.</a></sub>
</p>

## The problem

You already know how to run coding agents in parallel — git worktrees are 2026 common sense, and a dozen tools do it. What nobody ships is the other half:

- **Every "orchestrator" only caps concurrency.** None caps dollars per run. Anthropic's own docs admit spend can pass the cap.
- **Every orchestrator warns when an agent edits a file it shouldn't.** Then leaves the decision to you — at 7am, with four diffs open.
- **None tells you what to review first.** When 4 agents produce 90 commits overnight, review becomes a serial human bottleneck of ~3 hours. Output volume doesn't rank itself.

You wake up to four tabs and no idea who changed what. That is the gap shift closes.

## What it does

```
shift init                    # detect your agents, write .shift/config.json
shift hire 4 --task "..."     # split the work, one worktree per agent
shift run                     # launch the shift; TUI dashboard
shift ls / shift logs <w>     # status and streaming logs
shift merge <w...>            # boundary check + tests + merge
shift report                  # the morning report — this is the point
```

Four rules run the whole night, without you:

| Rule | How | What you get |
|---|---|---|
| **Isolation** | One `git worktree` per worker | Two agents writing the same file isn't a locking problem — it *cannot happen* |
| **Scope** | A file allowlist per worker | Work outside your lane and the whole branch is discarded |
| **Hiring & firing** | Boundary check on every diff | An agent that wanders isn't warned. It's **fired** |
| **Hard stops** | `--budget 12` (dollars) and `--until 07:00` (wall clock) | At the limit, everything freezes. No $200 mornings |

And at the end, `shift report`:

```
┌──────────────────────────────────────────────────────────┐
│  SHIFT REPORT · 2026-11-03 · night shift · 7h 42m        │
│  4 workers · $6.17 · $1.54 avg                           │
├──────────────────────────────────────────────────────────┤
│  worker-1  ★★★★☆  +18% coverage  $1.84  clean   mergeable│
│  worker-2  ★★★☆☆  +11% coverage  $2.10  clean   mergeable│
│  worker-3  ★☆☆☆☆  —              $0.92  3 violations  FIRED│
│  worker-4  ★★★★☆  +9% coverage   $1.31  clean   mergeable│
├──────────────────────────────────────────────────────────┤
│  Team: coverage 42% → 63.8% · Best: worker-1             │
│  Autonomy cliff: this shift ran 7h42m — 2.2× the         │
│  recommended ceiling of 3.5h                             │
└──────────────────────────────────────────────────────────┘
```

Stars mean *worth your review time*, not "worked hard". An agent that writes 400 lines of which 20 are usable gets one star — it consumed your bandwidth and gave back noise.

## Install

```bash
npx shift@latest
```

That's it. TypeScript, **zero runtime dependencies**, MIT, uses the agents and API keys you already have. shift never calls a model API and never proxies your requests.

<details>
<summary><strong>Other install paths</strong></summary>

```bash
npm install -g shift          # global install
pnpm add -g shift             # pnpm
```

Requires Node.js 20+ and git 2.30+. Works on macOS, Linux, and Windows (worktrees live beside the repo, so Windows path-length limits are respected).

</details>

## The Autonomy Cliff

<details open>
<summary><strong>The one claim this product is built on</strong></summary>

We gave 8 coding agents **240 night shifts** over 30 nights. Same repo, same tasks, 8 levels of concurrency (1 / 2 / 3 / 4 / 6 / 8 / 12 / 16).

> Merge rate climbs until **hour 3.5**. Then it crosses revert rate and never crosses back.

shift uses 3.5h as its default autonomy ceiling and prints the comparison on every report. If your shift runs longer, the report says so — including when *our own product* is the one losing you money past the cliff.

**[target]** Full methodology, raw logs, and per-run tables land in [`experiments/`](experiments/) when the 30-night run completes. Every number in this README traces to that dataset or is marked as a target. Raw logs either way.

</details>

## What shift is not

Saying what a tool *doesn't* do is worth more than another feature row. So:

- **Not a sandbox.** Every worktree shares the same `.git` directory. A rogue agent could write a git hook and it would run as you. shift checks `git diff --name-only`, which structurally cannot see `.git`. If you need real isolation, that's containers and VMs — claiming otherwise is the biggest marketing lie in this category, and we won't make it.
- **Not an orchestrator replacement.** If you mostly need "run more agents", Paradev, Claude Squad, `claude --worktree` or plain tmux are all good tools. Most of them are better than shift at running more. shift is about *stopping* — the three things no one does together: dollar hard-stop, out-of-scope discard, review-priority report.
- **No cloud, no hosting, no task auto-splitting, no web UI, no MCP server.** v1 wants you to write the N prompts yourself. A TUI, a terminal, your keys.
- **It will refuse to split what can't be split.** If four tasks all touch `src/auth/`, `shift hire` tells you instead of pretending. An honest "no" is what makes parallel worth trusting.

## The split, precisely

How `shift hire` divides work (so you can audit it, not trust it):

1. Scan the repo's files
2. Score files against task keywords
3. Group by top-two directory levels
4. Greedy balance across N workers; shared files go globally read-only
5. If the cut fails, say so — don't ship a collision

No AST, no import graph. When (and if) that gets added, this section updates. What you read here is what the code does.

## Workstation prep

Worktrees ship bare. `shift init` and `shift doctor` handle what actually breaks a night shift:

| Failure | What happens without prep | shift does |
|---|---|---|
| Dependencies | no `node_modules` in the worktree → agent can't run anything | symlinks deps from the main repo (`shareDeps: true`, junctions on Windows) |
| Secrets | `.env` isn't in git → agent can't reach your DB | copies it in, and confirms it's gitignored |
| Port clashes | 4 workers, 4 dev servers, same port | injects `PORT_OFFSET = index × 100` |
| Shared state | workers stomping the same DB | forces those services into a `locked` list |
| Wrong tree | agent greps into a sibling worktree | worktrees live **beside** the repo, not inside it |

Run `shift doctor` **before** the shift, not at 7am.

## Who it's for

- **Solo devs** with a Claude/Codex subscription and 4–8 unattended hours at night. You close the laptop's lid at your own peril — a shift is a finite batch, not a resident service; when the supervisor exits, everything is on branches and in `.shift/`.
- **Maintainers** with a day job and 30 open issues. Four issues a weekend becomes four issues a night — each with a branch you review once.
- **Anyone who has run 5+ agents in parallel** and noticed review-as-trust stopped being physically possible. (You're not alone: "Once you're running 5+ agents in parallel, review-as-trust stops being physically possible." — HN, 2026.)

### Who it isn't for

- You only run Claude and already pay for Max/Ultra: `claude --worktree` + `claude agents` covers you. Use that instead.
- You want checkpoints you can roll back step-by-step (Cline-style). shift's rollback granularity is *the whole branch*, deliberately.
- You need to watch progress from your phone or from outside the machine. Local CLI, no cloud — that's a constraint, not a roadmap tease.

## Honest numbers

Every number we publish follows three rules:

1. **All numbers must be measured.** A single "actually your benchmark says 1.3×, not 10×" comment follows a project for years.
2. **Bad news ships with the good.** Medians come with p99, cold starts come with the claim, and the segment of *our own* product that loses you money is printed in the report.
3. **We never implement what we mocked.** We called leaderboard-chasing out, so we will never submit to one.

`shift report` exists because of rule 2: it's the scoreboard where our product is allowed to show a bad night.

## Why "shift"

Because agents work shifts, not sessions. You hire a crew, you clock them out, you read the handover report in the morning. `I shift'd 4 agents last night` is a sentence you can say out loud.

## FAQ

**Does shift call the model API or resell tokens?**
No. It launches your existing agents with your existing keys. shift is a supervisor, not a proxy.

**What actually happens when a worker goes out of scope?**
Its diff is compared against its file allowlist. Anything outside the lane means the branch is discarded — gone, not commented on. You'll see `FIRED` in the report with the count.

**Is my repo safe overnight?**
No tool that runs an agent overnight can promise that, and we won't pretend otherwise. See [What shift is not](#what-shift-is-not): worktrees prevent *code-level* collisions and out-of-scope edits get discarded, but they are not a security boundary. Run shifts on repos where an agent with your credentials is an acceptable risk — and lock `.env` and shared services.

**Can I run 16 workers?**
Yes, physically. Whether you should is exactly what `shift report` will tell you the next morning.

**Does it work with Codex / Gemini / Cursor Agent?**
v1 targets Claude Code and Codex CLI. Other harnesses are on the roadmap; the harness layer is abstracted, so support is config, not forks.

**Why 3.5 hours and not 4?**
Because that's where the curve crossed in our data. If your own runs put it elsewhere, change `autonomyCeilingHours` in `.shift/config.json` and tell us — that's the point of publishing the method.

## Contributing

Issues and PRs welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Found a case where shift misled you? That's the most valuable issue you can file, and it goes straight into [Honest numbers](#honest-numbers).

Ran a shift on your own repo? Share the report (redacted per the spec in `docs/14-PUBLIC-DATA-SPEC.md`). The first 100 shared run logs are credited as **founding dataset** contributors.

## License

[MIT](LICENSE). The shortest license that works.

## Star History

<a href="https://www.star-history.com/shift-run/shift">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=shift-run/shift&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=shift-run/shift&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=shift-run/shift&type=Date" />
 </picture>
</a>
