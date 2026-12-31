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
  <a href="https://github.com/chen9965/shift/releases/tag/v0.4.0"><img src="https://img.shields.io/badge/release-v0.4.0-365ABA?style=flat-square" alt="Release v0.4.0" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1F2937?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-4B5563?style=flat-square" alt="macOS | Linux | Windows" />
  <a href="#benchmarks"><img src="https://img.shields.io/badge/HARD--51%20%281017%29-48%2F51%20historical-16A34A?style=flat-square" alt="Historical Flash 1017 run · HARD-51 48/51" /></a>
</p>

<p align="center">
  <strong><a href="https://github.com/chen9965/shift/releases/download/v0.4.0/Shift-Setup-0.4.0-x64.exe">Download for Windows x64</a></strong> · <a href="https://github.com/chen9965/shift/releases/tag/v0.4.0">v0.4.0 release</a> · <a href="#mcp-and-skills">CLI / MCP</a><br />
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="#quickstart">Quickstart</a> · <a href="#architecture">Architecture</a> · <a href="#skill-market">Skill Market</a> · <a href="#benchmarks">Benchmarks</a>
</p>

**A cache setting of zero turns into 60 seconds after restart.** Two patches pass the usual cases. One uses `ttl || 60`, the other `ttl ?? 60`. A test written from the contract alone separates them: an explicit zero must stay zero.

[Fast Arena](src/server/team-plan.ts) gives one model three parallel jobs after scouting. Two workers approach the fix independently. A third designs checks from the requirements without seeing either patch. A judge compares diffs and test evidence. The cache example is illustrative. See the [task ledger](experiments/swebench-pro/README.md#task-ledger) for recorded cases.

**Historical benchmark** · DeepSeek V4.1 Flash **1017** resolved **48/51** tasks on SWE-bench Pro V2 HARD-51. Each attempt averaged **$0.38 in OpenCode Go allowance** or **$0.64 at the API list prices used then**. This subset has not been rerun on v0.4.0. [Inspect the ledger and costs](#benchmarks).

**v0.4.0** · [Resume an interrupted Arena run](#resume-arena) · [Inspect candidate checks](src/server/team-arena.ts) · [Read the scheduler](src/server/teams.ts)

![Reviewing a parallel run in Shift](assets/images/ui-diff.png)

---

## Quickstart

**Windows x64** — [Install Shift](https://github.com/chen9965/shift/releases/download/v0.4.0/Shift-Setup-0.4.0-x64.exe), connect a model in Settings and check its name in the composer. Model calls use your provider’s quota.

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
# Install portable skills from the repository. For the v0.4.0 bundle, use setup below instead.
npx skills add chen9965/shift

# Register MCP for this project (macOS, Linux or WSL). For native Windows use the JSON below.
claude mcp add shift -- npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz mcp

# Install the bundled v0.4.0 skills. This overwrites matching skill files.
npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz setup --install-skills

# Run Arena Fast from a clean Git repository root. Replace the example goal with your own.
npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz arena "Fix retry backoff edge case" --tier fast
```

#### Claude Code on Windows 11

With Node.js 24+ and `npx` on PATH, merge the `shift` entry into the top-level `mcpServers` in `%USERPROFILE%\.claude.json` for [all projects](https://code.claude.com/docs/en/mcp#user-scope). Keep existing entries. Choose this or the CLI registration above.

```json
{
  "mcpServers": {
    "shift": {
      "command": "cmd.exe",
      "args": ["/d", "/c", "npx", "-y", "https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz", "mcp"],
      "env": {}
    }
  }
}
```

Restart Claude Code. In PowerShell, run `claude mcp get shift` and look for `Connected`. In Claude Code, open `/mcp` and check for `shift_connections`, `shift_arena_solve`, `shift_parallel_run` and `shift_run_status`. Call `shift_connections` to check available models before starting a task.

Use a signed-in native CLI or set a provider key in the environment that launches Claude Code. Keep secrets out of the JSON. [v0.4.0](https://github.com/chen9965/shift/blob/v0.4.0/src/mcp/runtime.ts) detects `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` and `AIMLAPI_API_KEY`. Thanks to [@NikolayAIML](https://github.com/NikolayAIML) for adding AI/ML API environment support and featuring it in the provider picker in [PR #5](https://github.com/chen9965/shift/pull/5).

**Source builds after v0.4.0** · Run `shift_connections` before starting work. `TRUSTEDROUTER_API_KEY` is also detected. OpenRouter, AI/ML API, TrustedRouter and new relay presets require an explicit connection ID, a unique label or a saved default, even for a single connection or a failover group containing it. For example, pass `--connection "OpenRouter (env)"` to `shift arena` or set MCP `connectionId` to the ID returned by `shift_connections`. Use the same data directory. If `recommended` is null, choose a connection before starting a task.

Headless runs honor an explicit choice, then a saved default. If that default is unavailable, choose again. Without either, eligible custom connections using `SHIFT_API_KEY` come first, then direct DeepSeek, OpenAI, Anthropic and Gemini presets, other configured APIs, groups and native clients with a model. Ties require an explicit choice. A model override alone cannot choose a different connection. See the [provider policy](docs/provider-policy.md#english).

#### MCP data flow (v0.4.0)

- **Model provider** — Each [worker](https://github.com/chen9965/shift/blob/v0.4.0/src/server/team-plan.ts) sends its goal, instructions and applicable skills to the selected model. Requests can include upstream results, file references or excerpts, earlier messages in that Shift session and [tool output](https://github.com/chen9965/shift/blob/v0.4.0/src/server/api-model.ts) such as file contents, diffs and test logs. Reviewers may also receive patch audit findings and code excerpts.
- **MCP client** — [Run results](https://github.com/chen9965/shift/blob/v0.4.0/src/mcp/server.ts) can include workspace paths, summaries, usage and patches. Arena can return all candidate diffs. Other runs return diffs from up to four tasks. The client may forward these to its own model. `includeDiff: false` on `shift_run_status` omits the separate patches from that reply only.
- **Local storage** — Shift keeps Git worktrees and its session/event database (Windows default `%APPDATA%\Shift\data\mcp-runtime\shift.sqlite`) on disk. It does not automatically upload the whole repository or database. Keep secrets out of files and logs that agents can read. Package downloads, native CLIs and test commands can make their own network requests.

<a id="resume-arena"></a>
#### Resume an interrupted Arena run

On desktop or web, open the parallel task in the original conversation and select **Resume unfinished tasks**. For a CLI run, wait for the original process to exit. Replace `RUN_ID` with the `Arena runId` printed at startup. If you used `--data-dir`, append it with the same path.

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz arena --resume RUN_ID
```

Only paused Arena Fast and Arena runs can resume. Completed branches, model choices and approval settings are preserved. Interrupted steps restart and consume quota. For edits, keep the original repository clean at the same commit and preserve the recorded candidate worktrees. Older write runs without snapshots cannot be verified.

### 2. macOS / Linux / Windows · One-Line Local Web Workspace (No Electron download)

Requires Node.js 24+ and Git. Run directly inside any repository — zero `git clone` needed:

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz
```

Or build and run locally from source:

```bash
git clone --branch v0.4.0 --depth 1 https://github.com/chen9965/shift.git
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
  Read https://github.com/chen9965/shift/blob/v0.4.0/AGENTS.md. Download the Windows x64 installer and both PowerShell helpers from https://github.com/chen9965/shift/releases/tag/v0.4.0, verify them against SHA256SUMS, install Shift and connect my current model.
  ```
- **Manual install** — Get `Shift-Setup-0.4.0-x64.exe` and `SHA256SUMS` from [the v0.4.0 release](https://github.com/chen9965/shift/releases/tag/v0.4.0). The `Install-Shift.ps1` and `Connect-Shift.ps1` scripts are optional.

### 4. Native Electron Desktop App from Source (macOS / Linux / Windows)

```bash
git clone --branch v0.4.0 --depth 1 https://github.com/chen9965/shift.git
cd shift
npm ci
npm --prefix desktop ci
npm run build:desktop
npm run desktop
```

The desktop shell adds OS-encrypted credential storage (DPAPI / Keychain) and system tray notifications. To build the Windows NSIS installer and SHA-256 bundle, run `npm run package:win` (outputs to `desktop/release/<version>/publish/`).

---

## Why Shift

<a id="architecture"></a>
### Choosing a parallel strategy

| Situation | How Shift handles it |
| --- | --- |
| Two plausible fixes for one bug | `--tier fast` pairs a minimal patch with an edge-case approach. A separate worker designs checks before the judge sees the candidates together. |
| Different patches pass the existing tests | `--tier full` adds a third implementation and a differential test author to look for inputs where the candidates disagree. |
| Several tasks with dependencies | MCP's `shift_parallel_run` schedules ready tasks together. Downstream workers get scoped findings and file references. |

When the [isolation checks](src/server/git.ts) pass, concurrent writers can work in separate Git worktrees. Review the diff and test output before adopting a change. Multiple model calls add overhead. Save them for ambiguous fixes where missing an edge case is expensive.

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
### Hire Experts as AI Employees & Skill Market

Instead of pasting fragile prompt templates into every chat, Shift introduces an **Employee-based Skill system** backed by a **built-in Skill Market**:

- **Hire industry experts onto your team**: Turn proven open methodologies into persistent **AI Employees** on your roster — each with its own avatar, role title, and auditable work history.
- **Bundled expert playbooks out of the box**: Start immediately with open methodologies like **Garry Tan (`gstack` product review)** and **Matt Pocock (TDD red-green-refactor)**, ready to review scope or drive tests alongside your coding agents.
- **Built-in Skill Market**: Discover, search, and **1-click Hire** skills directly from **skills.sh**, **any GitHub repository**, or **your local folders** — pinned by commit or content hash so updates stay explicit and verifiable.
- **Compose specialist teams in parallel**: Assign different hired employees to separate roles inside the same parallel DAG (e.g., product reviewer + TDD engineer + implementation workers) or run any specialist one-on-one.

<table>
  <tr>
    <td width="50%"><img src="assets/images/ui-skill-market.png" alt="Built-in Skill Market with Garry Tan, Matt Pocock, and Obra playbooks" /></td>
    <td width="50%"><img src="assets/images/ui-employees.png" alt="Hired AI Employees roster staffed into Shift Arena parallel orchestration" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Built-in Skill Market · browse, pin & hire expert playbooks</sub></td>
    <td align="center"><sub>Hired AI Employees · pixel-art expert roster ready for parallel teams</sub></td>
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

This historical Shift Arena v5 evaluation used separate containers across 11 repositories. The scores and costs below describe that run alone. We have not repeated this evaluation with v0.4.0.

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

On three selected CPU tasks the V7 research runner solved **2/3**, matching historical V5. The historical single agent solved **0/3**. Both research runners solved WAL recovery and MVCC compaction. All missed the session-window task. Worker budgets differed. These results do not measure desktop v0.4.0 or a full leaderboard run.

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
