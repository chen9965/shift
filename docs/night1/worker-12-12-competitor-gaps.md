# Worker 12 — Competitor gaps for shift

Repository anchors: `package.json` defines shift as a TypeScript CLI with no runtime dependencies and an MIT license; `README.md` promises N coding agents in parallel, each in its own git worktree; the command and worktree code under `src/` keeps the orchestration surface thin. That combination creates five defensible gaps.

## 1. Worktree managers launch agents; they do not schedule work

[Conductor](https://github.com/conductor-oss/conductor), [Crystal](https://github.com/stravu/crystal), [Vibe Kanban](https://github.com/BloopAI/vibe-kanban), and [Claude Squad](https://github.com/smtg-ai/claude-squad) all center on interactive session management. Their READMEs emphasize tabs, panes, boards, and multiple agent sessions—not queues, dependency ordering, retries, budgets, or concurrency limits. HN discussions about parallel coding agents repeatedly surface orchestration pain: agents collide, stall, or produce unreviewed branches. Shift can occupy the headless scheduler layer: `shift run --max-agents 4 --retry 2`, dependency-aware task ordering, and deterministic exit codes for CI.

## 2. Git isolation is not runtime isolation

Competitor issue trackers contain recurring searches for `node_modules`, port collisions, `.env`, and shared build caches when multiple worktrees run simultaneously. A separate worktree isolates tracked files, but not `node_modules`, dev servers, databases, package-manager state, or environment files. This is visible in the gap between `README.md`’s “own git worktree” promise and what the `src/` worktree helpers actually coordinate. Shift can define per-task runtime slots: allocate ports, create worktree-local env files, link or install dependencies explicitly, and tear them down with the worktree.

## 3. Competitors expose sessions, not comparable results

Claude Squad and Vibe Kanban show live agent activity; Crystal organizes sessions. None provides a stable machine-readable result contract across agents. GitHub issues around “export,” “summary,” and “session history” indicate users reconstruct outcomes manually. HN comments on agent swarms similarly ask which agent changed what and whether tests passed. Shift can emit a result artifact per task—branch, worktree path, diff stat, test command/status, token/time cost, and failure reason—so parallel runs become reviewable data rather than a wall of terminals.

## 4. Lifecycle cleanup is under-specified

Worktree-based agents create long-lived branches, worktrees, processes, and sometimes containers. Competitor repositories regularly attract issues about stale worktrees, deleted branches, orphaned processes, and lost uncommitted changes. Shift can own the lifecycle contract in code: reserve names atomically, detect dirty worktrees before removal, archive diffs, stop task processes, prune only shift-created resources, and preserve a rollback manifest. The MIT, zero-dependency CLI in `package.json` is well positioned to make this scriptable rather than UI-bound.

## 5. Zero-dependency CLI distribution is a wedge

Conductor and Crystal are desktop-oriented; Vibe Kanban and Claude Squad bring larger runtime stacks. Their GitHub `package.json` files show dependency trees that increase install and upgrade friction. Shift’s empty runtime dependency list in `package.json` means it can live in CI images, devcontainers, remote boxes, and shell scripts without matching a GUI app’s platform assumptions. HN threads on reproducible developer tooling consistently favor small, inspectable commands. Shift should market the scheduler as infrastructure: one binary-friendly command, git-native state, no daemon required, and adapters for existing agent CLIs.
