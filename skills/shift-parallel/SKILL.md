---
name: shift-parallel
description: Split multi-module work into independent tasks with explicit dependencies and scoped file ownership. Use for migrations, refactors, and parallel investigations across unrelated components.
license: MIT
---

# Shift Parallel — Dependency DAG & Scoped Handoff Protocol

Give each worker the smallest context it needs. Parallel work adds cost, so split only when at least two tasks can make useful progress independently.

## When to Use

- Implementing a feature spanning backend, frontend, schema, and tests
- Refactoring multiple independent modules or services simultaneously
- Running parallel investigation/audits across different subsystems before writing code
- Any task where serial single-thread execution wastes wall-clock time or bloats one context window

## If Shift MCP Is Connected

Call `shift_parallel_run` with a clear `goal` and a permitted `workspacePath` if files are needed. For analysis set `readOnly: true`. Check the tool schema before using `workerModel`, `workerConnectionId`, or `taskSkillId`. Use configured accounts only. Confirm actual file isolation and inspect the returned tasks and diffs before reporting completion. Check an existing run with `shift_run_status` to avoid launching duplicate work.

## Native Execution Protocol

### 1. Partition by Dependency & File Ownership
Before launching parallel work, build a small explicit DAG:
- **Independent branches** (no shared mutable files) start concurrently in **Wave 1**.
- **Single-writer rule**: Never assign two concurrent write tasks to the same file unless each runs in its own isolated Git worktree.
- **Explicit dependencies**: Only add `dependsOn` when a task strictly consumes another task's contract or artifact.
- **Critical-path priority**: When worker slots are limited, launch the branch with the longest downstream dependency chain first.

### 2. Scoped Handoffs (Never Replay Bloated History)
When passing results from Wave *N* to Wave *N+1*, hand off ONLY:
1. Exact touched file paths & exported interfaces / line anchors
2. Numbered requirements satisfied (`[R1..Rn]`) and remaining open items
3. Exact local verification command and concise pass/fail output (strip verbose build logs and ANSI noise)

### 3. Single Integration & Verification Gate
- After all parallel branches settle, inspect every file overlap cleanly.
- Run one unified typecheck + test pass across the combined result before reporting completion.
- If a task is tightly coupled around one shared state and splitting brings zero speedup, keep it as a single clean branch instead of forcing artificial parallelism.
