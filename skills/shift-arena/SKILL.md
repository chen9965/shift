---
name: shift-arena
description: Compare independent fixes for the same bug or tricky refactor. Use Shift Arena for isolated candidates, independent tests, and a final review when different implementations can expose different failures.
license: MIT
---

# Shift Arena

Use Arena when competing implementations or independent checks could uncover a failure. For a straightforward edit, avoid the cost of multiple attempts. Prefer `shift_parallel_run` for unrelated subtasks.

## Using Shift MCP

1. Check `shift_connections` and inspect the available tool schema. Preserve the user's model and account choices. Use a second model only when the user or project has configured one.
2. Specify the goal, acceptance criteria and a permitted `workspacePath`. For edits, start at the root of a clean Git repository with a branch and a commit. Use read-only mode for analysis.
3. Call `shift_arena_solve` with `tier: "fast"` for two candidates or `tier: "full"` for three candidates and differential checks. When supported, `workerModel` and `workerConnectionId` select the candidate and check models. The main model makes the final review. An optional installed `taskSkillId` applies to candidates only.
4. Keep the run ID. If work is pending, check `shift_run_status` before starting anything else. A review request, interruption, or incomplete test evidence requires follow-up. Inspect the actual candidate diffs, command results and workspace state before applying any changes.
5. Report what ran, what passed and what remains uncertain. Keep plan allowance, list prices and provider-reported charges separate. Missing usage is unknown.

For setup, use [Shift's installation guide](https://github.com/chen9965/shift#mcp-and-skills). With a local CLI that supports `shift setup --mcp-json`, merge the generated entry into the client's existing configuration. Do not overwrite other servers or include secrets.

---

### Path B — Native Parallel Protocol (Works in any agent with subagents, zero MCP needed)

When the user's environment allows independent agents, use this workflow. Identify a manual run separately from a Shift MCP run.

#### Wave 1 — Parallel Read-Only Scouts (Scoped Context, Never Dump Full History)
Launch read-only scouts in parallel (no file edits):
1. **Code & Interface Scout**: Locate exact files, symbol definitions, call chains, and public contracts with line numbers.
2. **Test & Spec Scout**: Find and run one fast, concrete local test command; break the user request into a numbered checklist `[R1..Rn]`.
3. **Edge-Case Scout** *(Full tier)*: Audit backward compatibility, null/empty/malformed inputs, exact error messages, platform differences, and existing callers.

Pass **only compact structured handoffs** (file paths, line numbers, `[R1..Rn]`, exact test command) to Wave 2 — do NOT replay raw conversation logs.

#### Wave 2 — Isolated Rival Candidates + Blind Spec Tests
Run independent builders in **separate Git worktrees** (or clean isolated branches) so they never corrupt the main workspace or each other:
1. **Candidate A (Minimal Surgical)**: Smallest clean diff matching existing repository style; covers `[R1..Rn]` and passes regression tests.
2. **Candidate B (Clean-Room / Edge-Case Specialist)**: Works from the original spec + test command without inheriting Candidate A's assumptions; defends every boundary, malformed input, and caller contract.
3. **Candidate C (Optional Full Tier — Defensive Specialist)**: Focuses specifically on failure paths, error messages, and backwards compatibility.
4. **Blind Spec-Test Author (Read-Only)**: Without reading any candidate's code, writes adversarial test cases covering both `[R1..Rn]` and negative edge cases.

#### Wave 3 — Fresh-Context Verification & Differential Matrix
Never trust a builder's self-reported "all tests pass":
1. Inspect each candidate's `git status` and `git diff` in a fresh context:
   - Reject skipped/focused tests (`.skip`, `.only`), weakened/deleted assertions, empty catch blocks, hardcoded secrets, or untracked temp files.
2. Run the blind spec tests and affected module test suites against each candidate.
3. **Differential Check**: Whenever Candidate A and Candidate B disagree on an edge case, write a small discriminating test anchored to the original specification to prove which behavior is right.

#### Wave 4 — Cross-Audit Synthesis & Clean Handoff
1. Pick the cleanest passing candidate (`WINNER: A | B | C`).
2. Cherry-pick any genuine edge-case improvements from rival candidates without bloating the diff.
3. Run permitted checks, report failures, check for leftover probe files and present a concise diff and verification summary.
