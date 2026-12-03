# Shift

[中文](README.md) · [Build from source](#build-from-source) · [Evaluation plan (中文)](docs/parallel-evaluation.md) · [MIT license](LICENSE)

Shift is an open-source desktop agent harness for Windows x64. Give a goal to a planning model, let multiple workers take the parts they can do independently, and follow their work in the original conversation. Start with an empty chat or point Shift at an existing project.

Suppose an app loses its settings after a restart. One worker can trace the save and load paths while another finds earlier settings formats and test fixtures. An implementation task can depend on both findings. Open either child session to see its evidence, or stay in the parent conversation to review the delivery.

## What the parallel architecture gives you

| Design | What it does for a task |
| --- | --- |
| Dependency-aware scheduling | Shift validates the task graph and starts ready branches concurrently. When branches compete for a seat, it prioritizes the branch with the longest remaining dependency chain. Coordinators that support Shift's delegation tool can add work to the same run as they learn more. |
| Separate planning and execution models | Choose a planner and individual workers, or use automatic assignment. If the current connection advertises tool support and price multipliers, Shift prefers a lower-multiplier tool-capable worker. You can spend more on a hard decision and hand a well-specified edit to a cheaper model. |
| Scoped handoffs | Workers receive their assignment, relevant predecessor outputs and file receipts. With the corresponding tools, they can retrieve the original brief, upstream output or a verified file version on demand. This limits the need to send a full chat history to every worker. |
| Results in the parent conversation | Follow real child sessions, respond to approvals and see delivered files in the chat that started the work. Self-contained HTML, SVG and common images preview inline. A failed task links back to its execution record. |

The scheduler and handoff paths are open for inspection. The evaluation plan measures whether they improve time and cost per accepted delivery while preserving quality. There is no published comparative score for 0.1.9. [Scheduler](src/server/teams.ts) · [Task planning and handoff](src/server/team-plan.ts) · [Evaluation plan](docs/parallel-evaluation.md)

## First run

1. Build and start the desktop app using the commands below. In connection settings, select a signed-in local client or configure an API connection. Pick a model from its catalog.
2. Start a conversation and choose parallel work from the composer's **+** menu. Automatic assignment uses your selected connection. Custom assignment lets you select the planner, workers and skills.
3. Follow the child sessions and deliveries from the conversation. For an existing Git project, attach its directory to inspect diffs and review changes from an isolated worktree.

The embedded HTML preview runs inline scripts. Use the system browser for pages that depend on network resources or sibling assets. Terminal users can also import their own Codex or Claude Code session logs and inspect activity and Git diffs.

### Bring your connections

- **Native clients.** Use Codex, Claude Code, Google Antigravity or OpenCode with the account and model access configured in that client.
- **API providers and gateways.** Search for a provider or supply a compatible endpoint. Shift supports OpenAI Chat Completions, OpenAI Responses, Anthropic Messages and Google Generative. It reads the model catalog where available and accepts a model ID for services without a catalog.
- **Magpie and account groups.** Use an existing Magpie gateway and its model catalog. Multiple API connections serving the same model can form an ordered group. An initial HTTP 429 before generation can send the request to the next account. The conversation records the attempts.

### Hire a skill as an employee

Browse a skill in the marketplace, hire it and add it to a parallel task. The skill supplies the method and the session shows which model did the work. For example, one worker can follow Garry Tan's published product review method while another follows Matt Pocock's test-driven development method. Discover skills through skills.sh or select a GitHub repository or local directory. [gstack](https://github.com/garrytan/gstack) · [Matt Pocock's skills](https://github.com/mattpocock/skills)

## Build from source

Use Windows x64, Node.js 24, npm and Git. In PowerShell, run

```powershell
git clone https://github.com/chen9965/shift.git
cd shift
npm ci
npm --prefix desktop ci
npm run build:desktop
npm run desktop
```

Run `npm run package:win` to build an installer. The release bundle is written to `desktop/release/<version>/publish/`. The repository includes instructions for an existing agent to install and configure a published desktop release. [Agent setup guide (中文)](AGENTS.md)

Shift keeps its session database and task events locally. Set `SHIFT_DATA_DIR`, `SHIFT_DESKTOP_USER_DATA` and `SHIFT_DESKTOP_CACHE_DIR` to choose directories for run data, the Electron profile and the cache. Model requests go to your selected connection. Desktop API credentials can use OS-backed encryption or reference an environment variable. [Security and data handling](SECURITY.md)

## Contribute

The [local service](src/server) manages connections, tools, scheduling and persistence. The [shared task types](src/shared/team.ts), [Vue interface](desktop/src) and [Electron integration](desktop/electron) are tracked in the same repository. When reporting a scheduling issue, include a small reproducible task, the expected dependencies and what each worker actually delivered. [Contributing](CONTRIBUTING.md) · [Issues](https://github.com/chen9965/shift/issues)

Shift source is MIT-licensed. Bundled third-party assets and installed skills retain their respective licenses. [MIT license](LICENSE) · [Third-party licenses](licenses) · [Desktop distribution notices generator](scripts/distribution-notices.mjs)
