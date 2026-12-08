<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/images/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/images/logo-light.svg" />
    <img src="assets/images/logo-light.svg" alt="Shift" height="48" />
  </picture>
</p>

<p align="center">
  <strong>The open-source parallel workspace for coding agents.</strong><br />
  A unique multi-agent architecture + hire industry experts as AI employees via the built-in Skill Market — affordable, fast, and local-first on macOS, Linux, or Windows.
</p>

<p align="center">
  <a href="https://github.com/chen9965/shift/releases/tag/v0.2.1"><img src="https://img.shields.io/badge/release-v0.2.1-365ABA?style=flat-square" alt="Release v0.2.1" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1F2937?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-4B5563?style=flat-square" alt="macOS | Linux | Windows" />
  <a href="#benchmarks"><img src="https://img.shields.io/badge/HARD--51-94.12%25%20%C2%B7%20%240.38%2Ftask-16A34A?style=flat-square" alt="SWE-bench Pro HARD-51 94.12%" /></a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="#quickstart">Quickstart</a> · <a href="#architecture">Architecture</a> · <a href="#skill-market">Skill Market</a> · <a href="#benchmarks">Benchmarks</a>
</p>

<br />

<p align="center">
  <img src="assets/images/ui-diff.png" alt="Shift parallel agent execution and isolated Git worktree diff review" width="100%" />
</p>

```text
Give Shift a goal
  ├─ Unique Architecture: DAG scheduler splits dependencies; independent branches start in parallel
  ├─ Expert Employees: Hire industry playbooks from the built-in Skill Market onto your team
  ├─ Isolated Worktrees: Every worker edits & tests without touching main; read-only silent, danger gated
  └─ Unified Delivery: Progress, interactive previews & +/- diffs return to one thread → adopt in one click
```

Shift is built around two ideas that make everyday AI coding **both cheap and genuinely reliable**: a **unique parallel orchestration architecture** (dependency DAG + scoped handoffs + isolated Git worktrees + automated verification) and a **Skill-powered AI Employee roster** where you can hire proven industry playbooks straight from the built-in **Skill Market**. Mix affordable models like DeepSeek or local Ollama with your existing subscriptions on **macOS, Linux, or Windows**.

---

## Quickstart

### 1. macOS / Linux / Windows · One-Line Local Web Workspace (No Electron download)

Requires Node.js 24+ and Git. Run directly inside any repository — zero `git clone` needed:

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.2.1/shift-run-cli-0.2.1.tgz
```

Or build and run locally from source:

```bash
git clone https://github.com/chen9965/shift.git
cd shift
npm ci
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm --prefix desktop ci
npm run build:web
npm run web -- --workspace /path/to/your-repo
```

This binds `127.0.0.1` with a one-time bootstrap token, pre-grants your current repository, and opens the full Shift workspace in your default browser. Native local subscriptions (`claude`, `codex`, `opencode`, `agy`), Ollama/LM Studio, and environment-variable API keys (e.g. `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`) work out of the box. Use `--workspace <dir>`, `--port <n>` for SSH forwarding, or `--no-open` on headless hosts.

### 2. Windows x64 · Native Desktop Installer

- **One-prompt install via your existing coding agent** (paste into Claude Code, Codex, or OpenCode):
  ```text
  Read https://github.com/chen9965/shift/blob/main/AGENTS.md, download the latest GitHub Release, verify SHA256SUMS, install Shift, and connect my current model.
  ```
- **Manual installer**: Download `Shift-Setup-<version>-x64.exe`, `Install-Shift.ps1`, `Connect-Shift.ps1`, and `SHA256SUMS` from [GitHub Releases](https://github.com/chen9965/shift/releases).

### 3. Native Electron Desktop App from Source (macOS / Linux / Windows)

```bash
git clone https://github.com/chen9965/shift.git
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
### Unique Parallel Architecture

Most coding tools run a single serial chat loop or leave you juggling messy terminal tabs. Shift is built on a dedicated parallel orchestration architecture designed to get flagship-grade results even from low-cost models:

- **Dependency-aware DAG scheduling**: Automatically decomposes a goal into a validated task graph, launches independent branches concurrently, and prioritizes the longest critical paths when slots are contested.
- **Scoped context handoffs (less bloat, lower cost)**: Each worker receives only its own task brief, relevant upstream conclusions, and file receipts — never replaying an entire bloated chat transcript.
- **Isolated Git worktrees & one-click unified diff**: Every branch edits and runs tests inside its own isolated Git worktree so `main` stays untouched; finished work surfaces in one clean `+/-` diff view to review and adopt.
- **Multi-candidate verification & rollback**: Built-in parallel scout, blind spec testing, differential verification, and monotonic rollback let affordable models like DeepSeek rival closed frontier quality at a fraction of the cost.
- **Inline interactive previews & session import**: Render self-contained HTML/SVG diagnostic reports right inside chat, and import existing Claude Code / Codex transcripts to inspect activity and diffs.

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
| **Local Subscriptions** | Direct reuse of signed-in **Claude Code, Codex, OpenCode, and Google Antigravity** accounts (including Opus 5.5, Fable 5.2, GPT-6.2) with zero double-billing. |
| **Models.dev 280+ & 4 Protocols** | Native `openai-compatible`, `openai-responses`, `anthropic-messages`, and `google-generative`; desktop stores keys in OS encrypted storage (DPAPI / Keychain), web mode reads env vars — never plaintext config. |
| **Local Runtimes** | Zero-key connection to **Ollama**, **LM Studio**, and **Magpie**. |
| **0ms Account Failover** | Ordered multi-account pools fail over in `0ms` on pre-first-byte `429 / 502 / 503 / 504 / 529` errors with full audit trace. |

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
## Benchmarks · Cheap Models, Flagship Results

Using **only `DeepSeek V4.1 Flash`** on all 51 tasks of **SWE-bench Pro V2 (HARD-51)** (offline containers, official grading):

- **`94.12%` (`48/51`)** vs `88.2%` (`45/51`) single-agent — **`+5.92%`** from parallel orchestration alone.
- **Under `$0.40` per task** (`$19.52` total across all 51 tasks, over 20× cheaper than closed frontier APIs) and **`2.18×`** faster wall-clock time.
- Every patch SHA-256 hash, cost receipt, and reproduction script is published in [experiments/swebench-pro/README.md](experiments/swebench-pro/README.md).

<p align="center">
  <img src="assets/images/benchmark-leaderboard.png" alt="SWE-bench Pro V2 HARD-51 public leaderboard comparison" width="100%" />
</p>

| # | Model / System | Harness | HARD-51 | vs Solo V4.1 Flash |
| :---: | :--- | :--- | :---: | :---: |
| 1 | Claude Opus 5 | Claude Code · `xhigh` | `98.0%` | `+9.8%` |
| **2** | **Shift Arena v5 · DeepSeek V4.1 Flash** | **12-Agent Clean-Room Arena** | **`94.12%` (48/51)** | **`+5.92%`** |
| 3 | Claude Fable 5.1 | Claude Code · `high` | `92.2%` | `+4.0%` |
| 4 | Gemini 4 Argon | mini-swe-agent · `high` | `92.16%` | `+3.96%` |
| 5 | GPT-6 Astra | Codex · `high` | `90.2%` | `+2.0%` |
| 6 | Claude Sonnet 5 | Claude Code · `xhigh` | `88.2%` | `0.0%` |
| 7 | DeepSeek-V4.1-Flash-1017 | Single-Agent Baseline | `88.2%` (45/51) | Baseline |
| 8 | GPT-5.6 Terra | Codex · `high` | `86.3%` | `-1.9%` |

<sub>Note (verified Dec 2026): Reference scores come from the 18 models published on Scale Labs' public SWE-bench Pro V2 HARD-51 board plus the public single-agent baseline. Newer late-2026 releases (Claude Opus 5.5, Fable 5.2, GPT-6.2 Astra, Gemini 4 Neon) are not yet listed on that split — and Shift supports plugging them in natively too.</sub>

<details>
<summary>Shift Arena v5 · 4-wave clean-room pipeline</summary>

| Wave | Roles & Mechanism |
| :--- | :--- |
| **Wave 1 · Parallel Scouts** | `scout-code`, `scout-tests`, and `scout-edge` concurrently map call graphs, offline tests, and regression traps. |
| **Wave 2 · Tri-Candidate Race + Blind Spec** | 3 isolated candidates (`minimal-patch`, `spec-first`, `edge-safety`) solve in separate worktrees while a blind `spec-tester` writes spec assertions without seeing implementations. |
| **Wave 3 · Differential Test + Fresh Audit** | `diff-tester` probes behavioral disagreements across candidates; 3 fresh-context `verifier` agents independently audit diffs and test runs. |
| **Wave 4 · Judge + Guardrails** | `patch-judge` picks the winner; **Monotonic Rollback Guard** reverts any polish regression; **Passing-Rival Fallback** promotes a clean-room passing rival if the top pick fails final checks. |

</details>

<details>
<summary>Cost ledger, 11-repo breakdown, 3 guardrail saves & 3 disclosed misses</summary>

<p align="center">
  <img src="assets/images/cost-ledger.png" alt="Shift Arena v5 cost, speedup, and prompt cache ledger" width="100%" />
</p>

- **`100.0%` sweeps (8 repos)**: `internetarchive/openlibrary` (`8/8`), `gravitational/teleport` (`6/6`), `protonmail/webclients` (`5/5`), `element-hq/element` (`4/4`), `future-architect/vuls` (`4/4`), `navidrome/navidrome` (`3/3`), `NodeBB/NodeBB` (`1/1`), `tutao/tutanota` (`1/1`).
- **Remaining 3 repos (all 3 misses disclosed)**: `ansible/ansible` (`7/8`, missed `ansible-de58`), `flipt-io/flipt` (`6/7`, missed `flipt-cd18`), `qutebrowser/qutebrowser` (`3/4`, missed `qutebrowser-c09e`).
- **3 verified guardrail saves (`+5.88%`)**: `navidrome-874b` (Monotonic Rollback Guard), `flipt-524f` & `openlibrary-6302` (Passing-Rival Fallback).

Full SHA-256 ledger and scripts: [`experiments/swebench-pro/README.md`](experiments/swebench-pro/README.md).

</details>

<details>
<summary>▶ Watch 52s demo preview (GIF / 1080p MP4)</summary>

<p align="center">
  <img src="assets/out/demo.gif" alt="Shift v0.2.0 demo highlight" width="100%" />
</p>

- Full 1080p launch video: [`assets/out/shift-launch-v0.2.0.mp4`](assets/out/shift-launch-v0.2.0.mp4)
- Cost vs performance overview chart: [`assets/images/deepseek-vs-flagships-en.png`](assets/images/deepseek-vs-flagships-en.png)

</details>

---

## Architecture & Development

| Path | Role |
| :--- | :--- |
| [`src/cli.ts`](src/cli.ts) & [`src/core/native-ui.ts`](src/core/native-ui.ts) | Cross-platform local web launcher, OS data-dir & native folder picker integration |
| [`src/server`](src/server) | Local orchestration service, scheduler (`teams.ts`, `team-plan.ts`), prefix-rule approval engine (`approval-policy.ts`), and 4-protocol router |
| [`src/shared/team.ts`](src/shared/team.ts) | Shared DAG, handoff, and approval types |
| [`desktop/src`](desktop/src) | Vue 3 workspace UI (composer, parallel board, diff viewer, connections & rules manager) |
| [`desktop/electron`](desktop/electron) | Electron desktop shell, OS encrypted credential vault, and Windows installer integration |
| [`experiments/swebench-pro`](experiments/swebench-pro/README.md) | HARD-51 offline evaluation harness, 51-task SHA-256 ledger, and audit report |

- **Local data paths**: Sessions, events, and receipts remain on disk (`SHIFT_DATA_DIR`, `SHIFT_DESKTOP_USER_DATA`, `SHIFT_DESKTOP_CACHE_DIR`). See [SECURITY.md](SECURITY.md).
- **Contributing**: See [CONTRIBUTING.md](CONTRIBUTING.md) and [Issues](https://github.com/chen9965/shift/issues).

## License

MIT-licensed source ([LICENSE](LICENSE)). Bundled fonts, icons, and third-party components retain their respective licenses — see [licenses](licenses) and [scripts/distribution-notices.mjs](scripts/distribution-notices.mjs).
