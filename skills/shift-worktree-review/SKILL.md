---
name: shift-worktree-review
description: Fresh-context isolated Git diff and regression verification before merging AI-generated or human patches. Use when reviewing uncommitted changes, pull requests, or verifying that an implementation truly covers edge cases without hidden regressions or skipped tests.
license: MIT
---

# Shift Worktree Review — Fresh-Context Diff & Regression Gate

Review the actual Git diff and check behavioral edge cases independently of the implementation summary.

## Core Principles

1. **Trust `git diff` and real command exit codes — never self-reported summaries.**
2. **Never mutate or pollute the user's staging index (`git add` / `git commit`) during review.**
3. **Rank findings strictly by real engineering impact with exact `file:line` evidence.**

## Review Checklist

### 1. Scope & Hygiene Audit
- Inspect `git status` and `git diff` completely:
  - Flag untracked debug/probe scripts, temporary files, or unrelated dependency/lockfile churn.
  - Flag hardcoded secrets, `.env` edits, or unsafe shell/eval patterns.
  - Flag weakened test coverage: newly added `.skip` / `.only`, deleted assertions, deleted test files, or silent empty `catch` blocks.

### 2. Specification & Edge-Case Verification
- List the explicit acceptance criteria (`[R1..Rn]`) from the task or PR description.
- Check every caller and public contract for backward compatibility.
- Test or trace negative boundaries: empty/null inputs, malformed JSON/paths, permission errors, platform path differences (Windows vs POSIX), timeouts, and concurrency races.

### 3. Real Execution Proof
- Run the narrowest relevant test suite + typecheck/build command directly and capture exact exit codes.
- Do not claim tests pass unless you executed them on the final code state.

### 4. Structured Verdict Output
Always conclude with:
- **Verdict**: `SHIP IT` (ready), `FIX FIRST` (specific blockers to patch), or `REWRITE NOW` (architectural flaw)
- **Blockers** (with exact `file:line` and concrete reproduction/fix)
- **Verified Commands** (exact commands run and observed results)
