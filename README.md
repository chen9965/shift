<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/images/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/images/logo-light.svg" />
    <img src="assets/images/logo-light.svg" alt="Shift" height="48" />
  </picture>
</p>

<p align="center">
  <strong>Shift · One bug, competing patches, independent tests.</strong><br />
  An open-source coding agent harness for Claude Code, Codex, your terminal or a local workspace.
</p>

<p align="center">
  <a href="https://github.com/chen9965/shift/releases/tag/v0.4.1-preview.15"><img src="https://img.shields.io/badge/preview-v0.4.1--preview.15-365ABA?style=flat-square" alt="Preview v0.4.1-preview.15" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1F2937?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-4B5563?style=flat-square" alt="macOS | Linux | Windows" />
  <a href="#benchmarks"><img src="https://img.shields.io/badge/HARD--51%20%281017%29-48%2F51%20historical-16A34A?style=flat-square" alt="Historical Flash 1017 run · HARD-51 48/51" /></a>
</p>

<p align="center">
  <strong><a href="https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/Shift-Setup-0.4.1-preview.15-x64.exe">Download Windows x64 preview</a></strong> · <a href="https://github.com/chen9965/shift/releases/tag/v0.4.1-preview.15">v0.4.1-preview.15 release</a> · <a href="#mcp-and-skills">CLI / MCP</a><br />
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="#quickstart">Quickstart</a> · <a href="#architecture">Architecture</a> · <a href="#skill-market">Skill Market</a> · <a href="#benchmarks">Benchmarks</a>
</p>

**A cache setting of zero turns into 60 seconds after restart.** Two patches pass the usual cases. One uses `ttl || 60`, the other `ttl ?? 60`. A test written from the contract alone separates them: an explicit zero must stay zero.

[Fast Arena](src/server/team-plan.ts) gives one model three parallel jobs after scouting. Two workers approach the fix independently. A third designs checks from the requirements without seeing either patch. A judge compares diffs and test evidence. The cache example is illustrative. See the [task ledger](experiments/swebench-pro/README.md#task-ledger) for recorded cases.

**Historical benchmark** · DeepSeek V4.1 Flash **1017** resolved **48/51** tasks on SWE-bench Pro V2 HARD-51. Each attempt averaged **$0.38 in OpenCode Go allowance** or **$0.64 at the API list prices used then**. This subset has not been rerun on v0.4.1-preview.15. [Inspect the ledger and costs](#benchmarks).

**v0.4.1-preview.15** · [Try Arena Adaptive](#adaptive) · [Stable v0.4.0](https://github.com/chen9965/shift/releases/tag/v0.4.0) · [Review the scheduler](src/server/teams.ts)

![Reviewing a parallel run in Shift](assets/images/ui-diff.png)

---

## Quickstart

**Windows x64** — [Install Shift](https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/Shift-Setup-0.4.1-preview.15-x64.exe), connect a model in Settings and check its name in the composer. Model calls use your provider’s quota.

| What you need | How to start |
| --- | --- |
| Ask a question or make a focused edit | Choose **Chat**. Add a folder only when you need local files. Questions need no repository. |
| Split a goal across agents | Choose **Parallel**, describe the goal and send. **Auto** handles the assignments. In an existing chat, use **+** to start parallel work or type `/swarm`. |
| Compare patches for the same bug | Choose **Parallel → Team Setup**. **Arena Fast** compares two candidates. **Arena** compares three and adds cross-checks. |

**For Arena edits**, select the original [Git repository root](src/server/git.ts) on a branch with at least one commit and a clean working tree. Check for pending changes with `git status --short`. Each candidate edits a separate worktree. Review the diffs and test records before applying a patch. Choose **Plan** for read-only analysis.

**CLI and Web** require Node.js 24+. On the web, use a signed-in native client or set a provider environment variable before starting Shift and enter its name in Settings.

<a id="mcp-and-skills"></a>
### 1. Skill, MCP or CLI

Choose the command you need below. `arena` and `mcp` share `mcp-runtime` by default. Only one process can use a data directory at a time. Wait for the CLI to finish or quit the MCP client that started Shift. To run both, append `--data-dir` with a different absolute path to each command.

```bash
# Install portable skills from the repository. For the v0.4.1-preview.15 bundle, use setup below instead.
npx skills add chen9965/shift

# Register MCP for this project (macOS, Linux or WSL). For native Windows use the JSON below.
claude mcp add shift -- npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz mcp

# Install the skills bundled with this preview. Existing skill folders are skipped.
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz setup --install-skills

# Run Arena Fast from a clean Git repository root. Replace the example goal with your own.
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz arena "Fix retry backoff edge case" --tier fast
```

#### Claude Code on Windows 11

With Node.js 24+ and `npx` on PATH, merge the `shift` entry into the top-level `mcpServers` in `%USERPROFILE%\.claude.json` for [all projects](https://code.claude.com/docs/en/mcp#user-scope). Keep existing entries. Choose this or the CLI registration above.

```json
{
  "mcpServers": {
    "shift": {
      "command": "cmd.exe",
      "args": ["/d", "/c", "npx", "-y", "https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz", "mcp"],
      "env": {}
    }
  }
}
```

Restart Claude Code. In PowerShell, run `claude mcp get shift` and look for `Connected`. In Claude Code, open `/mcp` and check for `shift_connections`, `shift_arena_solve`, `shift_parallel_run` and `shift_run_status`. Call `shift_connections` to check available models before starting a task.

Use a signed-in native CLI or set a provider key in the environment that launches Claude Code. Keep secrets out of the JSON. [v0.4.1-preview.15](src/mcp/runtime.ts) detects `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` and `AIMLAPI_API_KEY`. Thanks to [@NikolayAIML](https://github.com/NikolayAIML) for adding AI/ML API environment support and featuring it in the provider picker in [PR #5](https://github.com/chen9965/shift/pull/5).

#### MCP data flow (v0.4.1-preview.15)

- **Model provider** — Each [worker](https://github.com/chen9965/shift/blob/v0.4.1-preview.15/src/server/team-plan.ts) sends its goal, instructions and applicable skills to the selected model. Requests can include upstream results, file references or excerpts, earlier messages in that Shift session and [tool output](https://github.com/chen9965/shift/blob/v0.4.1-preview.15/src/server/api-model.ts) such as file contents, diffs and test logs. Reviewers may also receive patch audit findings and code excerpts.
- **MCP client** — [Run results](https://github.com/chen9965/shift/blob/v0.4.1-preview.15/src/mcp/server.ts) can include workspace paths, summaries, usage and patches. Arena can return all candidate diffs. Other runs return diffs from up to four tasks. The client may forward these to its own model. `includeDiff: false` on `shift_run_status` omits the separate patches from that reply only.
- **Local storage** — Shift keeps Git worktrees and its session/event database (Windows default `%APPDATA%\Shift\data\mcp-runtime\shift.sqlite`) on disk. It does not automatically upload the whole repository or database. Keep secrets out of files and logs that agents can read. Package downloads, native CLIs and test commands can make their own network requests.

<a id="resume-arena"></a>
#### Resume an interrupted Arena run

On desktop or web, open the parallel task in the original conversation and select **Resume unfinished tasks**. For a CLI run, wait for the original process to exit. Replace `RUN_ID` with the `Arena runId` printed at startup. If you used `--data-dir`, append it with the same path.

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz arena --resume RUN_ID
```

Paused Fast, Full and Adaptive runs can resume. Completed branches, model choices and approval settings are preserved. Interrupted steps restart and consume quota. For edits, keep the original repository clean at the same commit and preserve the recorded candidate worktrees. Older write runs without snapshots cannot be verified.

**Reviewing results in this preview**

- In the parent chat, track progress, peak parallelism and provider-reported usage. Interrupted calls may have no usage data. Shift labels partial totals. Expand the candidate comparison to read each answer.
- For edits, keep the original branch and commit. Open the selected diff from the report. Changing a candidate or switching branches invalidates its earlier review. You must acknowledge any version without a complete review before applying it.
- Applying a patch stages it in the original workspace. You decide when to commit. If you discarded the patch, return to the clean original branch, refresh the diff and explicitly reapply it. A normal retry leaves discarded changes alone.

### 2. macOS / Linux / Windows · One-Line Local Web Workspace (No Electron download)

Requires Node.js 24+ and Git. Run directly inside any repository — zero `git clone` needed:

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz
```

Or build and run locally from source:

```bash
git clone --branch v0.4.1-preview.15 --depth 1 https://github.com/chen9965/shift.git
cd shift
npm ci
npm --prefix desktop ci
npm run build:web
npm run web -- --no-workspace
```

The web server listens on `127.0.0.1`. The one-line command grants access to the current directory. The source example starts without a folder. To choose one at launch, use `--workspace` with its path. Use `--no-open` for a headless host. Press `Ctrl+C` in the original terminal to stop the local server.

### 3. Windows x64 · Native Desktop Installer

- **One-prompt install via your existing coding agent** (paste into Claude Code, Codex, or OpenCode):
  ```text
  Read https://github.com/chen9965/shift/blob/v0.4.1-preview.15/AGENTS.md. Download the Windows x64 installer and both PowerShell helpers from https://github.com/chen9965/shift/releases/tag/v0.4.1-preview.15, verify them against SHA256SUMS, install Shift and connect my current model.
  ```
- **Manual install** — Get `Shift-Setup-0.4.1-preview.15-x64.exe` and `SHA256SUMS` from [the v0.4.1-preview.15 release](https://github.com/chen9965/shift/releases/tag/v0.4.1-preview.15). The `Install-Shift.ps1` and `Connect-Shift.ps1` scripts are optional.

### 4. Native Electron Desktop App from Source (macOS / Linux / Windows)

```bash
git clone --branch v0.4.1-preview.15 --depth 1 https://github.com/chen9965/shift.git
cd shift
npm ci
npm --prefix desktop ci
npm run build:desktop
npm run desktop
```

The desktop shell adds OS-encrypted credential storage (DPAPI / Keychain) and system tray notifications. To build the Windows NSIS installer and SHA-256 bundle, run `npm run package:win` (outputs to `desktop/release/<version>/publish/`). Staging rebuilds the service in memory and checks the backend and `app.asar` inside the actual installer. After `npm pack`, the release workflow also verifies every CLI runtime file against the build. To recheck a local preview without changing it, run `node scripts/release-assets.mjs --local --verify` from the corresponding build.

---

## Why Shift

<a id="architecture"></a>
### Choosing a parallel strategy

| Situation | How Shift handles it |
| --- | --- |
| Two plausible fixes for one bug | `--tier fast` pairs a minimal patch with an edge-case approach. A separate worker designs checks before the judge sees the candidates together. |
| Different patches pass the existing tests | `--tier full` adds a third implementation and a differential test author to look for inputs where the candidates disagree. |
| One writer may stall or need a correction | In this preview, `--tier adaptive` seals candidates separately and can add a repair when a counterexample or a gap in test evidence warrants it. |
| Several tasks with dependencies | MCP's `shift_parallel_run` schedules ready tasks together. Downstream workers get scoped findings and file references. |

When the [isolation checks](src/server/git.ts) pass, concurrent writers can work in separate Git worktrees. Review the diff and test output before adopting a change. Multiple model calls add overhead. Save them for ambiguous fixes where missing an edge case is expensive.

<a id="adaptive"></a>

#### Try Arena Adaptive

Choose **Parallel → Team Setup → Arena Adaptive**, use the CLI below, or set `tier="adaptive"` on the MCP tool `shift_arena_solve`. Fast remains the default.

From the clean root of a Git repository, with a model connected and Node.js 24 or later installed, run the following. Each candidate uses model quota.

```sh
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz arena "Fix duplicate writes after an interrupted transaction and verify that retries are idempotent" --tier adaptive -w "."
```

- A and B work independently. A separate worker proposes counterexamples. If the reviewer requests a fix or verification is insufficient, C gets its own checkout. When permitted, it starts with a complete sealed patch, prioritizing current test evidence before the reviewer’s recommendation. C must rerun its checks. A missing complete candidate, a policy requiring confirmation, or an unsupported change such as a deletion starts C at the original baseline. The final reviewer compares eligible patches and can abstain. A partial result always requires review. Applying changes remains a separate action.
- Reviewers with scoped tools can read further sections of a large diff by offset. Only checked candidates from this run are available. Destination checks never change permissions. Adoption still revalidates the actual working copy.
- If a built-in API writer is about to submit a blocked or untested change, or its test result is stale, it gets one diagnostic while at least two steps remain. Further work uses the same allowance. The last result of each test is classified as passed, failed, stale or unconfirmed. A peer's suggested command is never executed automatically.
- On the Responses API, each read-only comparison and final review starts with a 16,384-token output allowance. A reported length truncation doubles the next allowance up to twice. Usage is counted, and an incomplete decision is discarded. This does not change the response size of solo runs or file edits.
- Built-in API writers start with 40 model steps. Inheriting an existing tree earns no extra steps. A new tree can earn up to 16 more steps per checkpoint. New test evidence on the same tree can earn up to 8. Each writer can gain at most 64 extra steps from a shared pool of 96. Repeated reads earn none. Transport retries can increase request counts. Step limits do not enforce a monetary budget. Other presets and external clients retain their own limits.
- Eligible patch copies under `arena-patches/` in the Shift data directory can contain private code. Keep them and the worktrees local. Review still checks the live worktree, branch and baseline. Read-only analysis compares ideas without writing or adding a repair.
- In-window checks at steps 16 and 28 flag delivery problems while there is time to act. Final review retains independently proposed cases, real diffs and test receipts. It presents patches in digest order without author summaries or the previous recommendation. Candidate letters stay stable.

#### Optional command write restrictions on Linux

Git worktrees separate checkouts. An external command can still write to the original checkout through an absolute path. On Linux with [Landlock ABI 3 or newer](https://docs.kernel.org/6.8/userspace-api/landlock.html), compile the helper from the Shift source or unpacked package with recent Linux headers. Keep the trusted executable outside the project. Start Shift from the same shell after the build succeeds.

```sh
guard_dir=$(mktemp -d) &&
cc -std=c11 -O2 -fstack-protector-strong -D_FORTIFY_SOURCE=2 native/shift-write-guard.c -o "$guard_dir/shift-guard" &&
chmod 0500 "$guard_dir/shift-guard" &&
export SHIFT_LINUX_WRITE_GUARD="$(realpath "$guard_dir/shift-guard")"
```

When configured, the built-in isolated command runner restricts file writes by the program and descendants to the candidate checkout, private turn scratch and `/dev/null`. Read-only verification gets only scratch and `/dev/null`. Use `TMPDIR` for disposable files. The turn cleans up its scratch, so keep deliverables in the checkout. A missing configured helper or unsupported kernel prevents command execution. Unconfigured environments and Windows retain the existing worktree and approval controls.

The policy covers file contents and directory changes. It leaves reads, networking and some metadata operations unrestricted and does not cover separate external CLIs. Use a disposable container for untrusted code and check the original tree again before accepting delivery.

#### Models and approvals in this preview

On Chat Completions and Responses connections, each worker can run up to eight consecutive local lookups together when the model requests them in the same reply. For example, it can read several files before proposing an edit. Results keep their original order in the conversation and the next model request. Edits, commands and delegation wait for the preceding reads. This limit applies only to lookups within a single reply.

With the default storage location, new candidate worktrees live in `worktrees/` under the Shift data directory. They stay out of `git status` in your project. Keep that directory until you have reviewed the changes. Earlier sessions continue using their original paths.

On narrow screens, open the sidebar to switch conversations. Use **Esc** to dismiss it or **Ctrl+B** to toggle it. Switching back to a wide window restores your previous sidebar setting.

Open **Compare candidates** in the parent chat to inspect each diff. Files with the same name identify their source. When you return from a diff, the comparison stays open. Candidate summaries are labeled as model reports. When you reopen a conversation, Shift rechecks the workspace and any older approval against the current rules. For example, if an older run counted a fully skipped Python suite as a pass, Shift marks the command unconfirmed and asks you to review the patch. Other candidates keep their own results. The check runs locally, preserves the original record and sends no model requests. Identical commands share an identifier. Check what each suite actually covers. If a selected patch fails its tests, Shift keeps the reason and diffs for review. It will neither silently switch candidates nor apply the patch.

1. Start a new chat, choose **Parallel** and send the goal. Auto can answer simple questions directly when no tools, files or collaboration are needed. For independent checks, specify what to verify separately.
2. Open **Team Setup** to choose a worker model and account. Workers follow the main model by default. With separate models, the main model plans and summarizes, while workers handle the subtasks. In Arena, workers produce candidates and independent checks, and the main model reviews the result.
3. Open a subtask from the parent chat to inspect its work. Expand the receipt for API attempts including retries, peak concurrency and usage by model. Partial records are marked. Shift includes usage reported on truncated and failed OpenAI responses. An unreported fee is unknown. [OpenCode allowance, balance charges and list prices](https://opencode.ai/docs/console/api/inference/#cost) are separate figures that should never be added together.

For ordinary parallel work, Shift saves the child session, inputs and assignment together. You can stop queued work or tighten permissions before the first request. A rejected assignment leaves other ready workers free to start. The parent chat receives the result when the worker finishes. If the parent cannot save that receipt, Shift marks the task as failed and keeps the answer and reported usage in the child session. Arena separately checks the candidate worktrees and verification records.

Shift saves a worker's approval request and its parent notification together. A pending action can proceed only after the decision is saved. To remember a workspace rule, select a workspace first.

After building from source, run these commands from the project directory. Replace the IDs with your own. Omit `--worker-connection` when both models use the same account.

```bash
node dist/cli.js setup --mcp-json
node dist/cli.js connections --json
node dist/cli.js arena "Check retry boundaries and failure recovery" --tier fast --read-only --connection MAIN_ACCOUNT_ID --model MAIN_ID --worker-connection ACCOUNT_ID --worker-model WORKER_ID --json
```

- `setup --mcp-json` prints the local server command. Keep this installation in place. Merge the `shift` entry into a client that supports `mcpServers`. Pass a workspace to tool calls that need files. Use distinct `--data-dir` paths for simultaneous servers.
- MCP tools `shift_parallel_run` and `shift_arena_solve` accept `workerModel`, `workerConnectionId` and `taskSkillId`. In Arena, `--task-skill SKILL_ID` applies a locally installed skill to candidates only. Resumed runs keep their original settings. Only `--data-dir` and `--json` can accompany `--resume`.

Use `node dist/cli.js connections --json` to see the same account IDs as MCP's `shift_connections`. Use the same `--data-dir` for both commands. A saved selection or one configured account can run directly. When several accounts are available without a saved default, specify `--connection` to choose which account receives the work and pays for it. A model ID alone cannot select an account. After moving a custom gateway, set `SHIFT_BASE_URL` alongside `SHIFT_API_KEY` and supply the model ID. Existing tasks keep their original connection.

Arena checks the current Git snapshot before accepting a candidate. Removing a test or moving it out of a recognized test path requires review. A Python unittest run with only skips or expected failures earns no pass. For Node, the final TAP or spec pass count takes precedence over text in a log. Go packages marked `[no tests to run]` provide no passing evidence. When you reopen a result, Shift rechecks older receipts locally and withdraws unsupported recommendations. A patch above 12 MiB needs manual review. MCP withholds diffs flagged for sensitive content and leaves the other candidates visible. Always review what you share.

<table>
  <tr>
    <td width="50%"><img src="assets/images/ui-dag.png" alt="Live parallel task dependency DAG" /></td>
    <td width="50%"><img src="assets/images/ui-artifact.png" alt="Inline interactive HTML report preview" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Parallel board · live dependency DAG and worker status</sub></td>
    <td align="center"><sub>Interactive HTML diagnostics rendered directly in chat</sub></td>
  </tr>
</table>

<a id="skill-market"></a>
### Skill Market and saved agents

Open the Skill Market from the sidebar or the **+** menu beside the composer. In the preview you can browse by install count or trend, search, or paste a GitHub URL. Check the source, revision, license, instructions and bundled files before use.

- **Use for this run** keeps the current draft. **Install only** saves a skill locally. Installed skills can be discovered and loaded on demand.
- **Save to team** turns a workflow such as product review or test design into a reusable agent. Assign a model and role when setting up the team. The selected model performs the work. The author of the public method does not participate.
- In the preview, `setup --install-skills` skips existing folders to preserve local changes.

<table>
  <tr>
    <td width="50%"><img src="assets/images/ui-skill-market.png" alt="Built-in Skill Market with Garry Tan, Matt Pocock, and Obra playbooks" /></td>
    <td width="50%"><img src="assets/images/ui-employees.png" alt="Saved agents and parallel team setup" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Skill Market · check the source and version</sub></td>
    <td align="center"><sub>Saved agents · assign skills and models to a team</sub></td>
  </tr>
</table>

### Native Subscriptions & 4-Protocol Model Gateway

| Source | Built-in Behavior |
| :--- | :--- |
| **Local subscriptions** | Reuse signed-in Claude Code, Codex, OpenCode and Antigravity clients. Models and quotas depend on the provider. |
| **Models.dev 280+ & 4 Protocols** | Native `openai-compatible`, `openai-responses`, `anthropic-messages`, and `google-generative`; desktop stores keys in OS encrypted storage (DPAPI / Keychain), web mode reads env vars — never plaintext config. |
| **Local Runtimes** | Zero-key connection to **Ollama**, **LM Studio**, and **Magpie**. |
| **Account failover** | Ordered multi-account pools fail over on pre-first-byte `429 / 502 / 503 / 504 / 529` errors with full audit trace. |

### Workspace Controls & Prefix-Rule Approval

Execution controls and permissions inherit automatically across single chats, goals, worktrees, and parallel teams:

- **Muscle-memory controls**: Inline `Shift+Tab` Execute / Plan toggle, universal `Esc` stop brake, `/` slash commands, workspace-preserving `Ctrl+N`, and cross-provider model search.
- **Silent read-only + per-prefix "Always Allow"**: Safe read-only checks (`git status`, `git diff`, `rg`, `docker ps`) run silently in every mode; approval prompts suggest canonical prefixes (e.g. `run_command(npm run dev *)`) persisted per workspace or globally.
- **Declarative `Deny > Ask > Allow` engine**: Manage command-prefix and path-glob rules visually with safe wrapper stripping and quote-aware compound command splitting (`&&`, `|`). Attach feedback on deny to steer the model immediately.
- **Non-bypassable safety redlines**: Even in `auto` mode, destructive commands (`rm -rf`, `git reset --hard`, `git push --force`, `sudo`), **`.env` / private-key writes**, and out-of-workspace writes always require confirmation, and child processes scrub API-key env vars (`scrubCommandEnv`).

<table>
  <tr>
    <td width="50%"><img src="assets/images/ui-connections.png" alt="Native subscriptions and 280+ API providers" /></td>
    <td width="50%"><img src="assets/images/ui-approval.png" alt="Tiered approval modes and prefix rule manager" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Local subscriptions, local gateways & 280+ API catalog</sub></td>
    <td align="center"><sub>Approval modes & declarative prefix rules (Deny > Ask > Allow)</sub></td>
  </tr>
</table>

<details>
<summary>Keyboard shortcuts & slash commands</summary>

| Shortcut / Command | Action |
| :--- | :--- |
| `Shift+Tab` | Toggle **Execute** / read-only **Plan** mode in the composer |
| `Ctrl+Shift+A` | Open approval mode selector (`ask` / `auto-edit` / `auto`) |
| `Esc` | Dismiss popovers/drawers, or act as universal stop brake while running |
| `Ctrl+N` | New session inheriting the active project directory |
| `Ctrl+,` | Open Settings (Execution & Approval / Models & Connections) |
| `/plan` · `/goal` · `/swarm` · `/diff` · `/new` | Switch mode, open Diff view, or start a new session |

</details>

---

<a id="benchmarks"></a>
## Historical HARD-51 run (Flash 1017)

This historical Shift Arena v5 evaluation used separate containers across 11 repositories. The scores and costs below describe that run alone. We have not repeated this evaluation with v0.4.1-preview.15.

| Published measure | Result |
| --- | --- |
| DeepSeek V4.1 Flash **1017** | 48/51 resolved (94.12%). Misses: #7, #18, #48. |
| OpenCode Go allowance equivalent | $19.52 total · $0.38 per attempt |
| API list-price estimate at the time | $32.53 total · $0.64 per attempt |

**Model snapshot** · This run used 1017. The [historical single-agent reference](experiments/swebench-pro/runner.mjs#L47) is **45/51 (88.24%)**. The difference in totals is 3 tasks (5.88 percentage points). [DeepSeek released 1214 on December 14](https://api-docs.deepseek.com/updates/). We have no 1214 repeat of HARD-51.

Both prices describe the same run, including misses and excluding compute. The ledger records a switch to candidate C on Flipt #15 and Open Library #33, and a rollback on Navidrome #39. A matched solo run would be needed to measure the net gain from parallelism.

Run `node experiments/swebench-pro/ledger.mjs` from a checkout to recount the published rows offline. The raw patches and verifier logs are absent, so independent grading requires a fresh evaluation.

[Report a case where patches disagree](https://github.com/chen9965/shift/issues/new?template=arena-case.md) · [Task ledger and rerun instructions](experiments/swebench-pro/README.md) · [Agent code](experiments/swebench-pro/agents.mjs) · [v0.3.0 demo](assets/out/shift-v0.3.0-launch.mp4)

---

## Terminal-Bench 4.1 pilot (Flash 1214)

On three selected CPU tasks the V7 research runner solved **2/3**, matching historical V5. The historical single agent solved **0/3**. Both research runners solved WAL recovery and MVCC compaction. All missed the session-window task. Worker budgets differed. These results do not measure desktop v0.4.1-preview.15 or a full leaderboard run.

[Compare every candidate, costs and limits](experiments/terminal-bench-4.1/README.md) or run `node experiments/terminal-bench-4.1/recount.mjs` to recount the published records offline.

---

## Architecture & Development

| Path | Role |
| :--- | :--- |
| [`src/cli.ts`](src/cli.ts) & [`src/core/native-ui.ts`](src/core/native-ui.ts) | CLI entry (`shift`, `shift mcp`, `shift arena`, `shift setup`), local web launcher & OS integrations |
| [`src/mcp`](src/mcp) & [`skills/shift-arena`](skills/shift-arena/SKILL.md) | Zero-dependency stdio MCP server, headless parallel runtime, and portable `skills.sh` skill pack |
| [`src/server`](src/server) | Local orchestration service, adaptive Arena scheduler (`teams.ts`, `team-plan.ts`), prefix-rule approval engine (`approval-policy.ts`), and 4-protocol router |
| [`src/shared`](src/shared) | Shared DAG, handoff, verdict scorecard, and approval types |
| [`desktop/src`](desktop/src) | Bilingual (`EN / 中文`) Vue 3 workspace UI (Pixel Office, shareable Verdict PNG card, DAG board, unified Diff, Skill Market & rules manager) |
| [`desktop/electron`](desktop/electron) | Electron desktop shell, OS encrypted credential vault, and Windows installer integration |
| [`experiments/swebench-pro`](experiments/swebench-pro/README.md) | HARD-51 offline evaluation harness, 51-task ledger and cost report |

- **Local data paths** — Shift stores sessions, events and receipts on disk (`SHIFT_DATA_DIR`, `SHIFT_DESKTOP_USER_DATA`, `SHIFT_DESKTOP_CACHE_DIR`). See [MCP data flow](#mcp-data-flow-v040) and [SECURITY.md](SECURITY.md).
- **Contributing**: See [CONTRIBUTING.md](CONTRIBUTING.md) and [Issues](https://github.com/chen9965/shift/issues).

## License

MIT-licensed source ([LICENSE](LICENSE)). Bundled fonts, icons, and third-party components retain their respective licenses — see [licenses](licenses) and [scripts/distribution-notices.mjs](scripts/distribution-notices.mjs).
