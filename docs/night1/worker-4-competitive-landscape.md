# Competitive Landscape Snapshot — shift, as of 2026-12

> Sources: `docs/17-MARKET-SURVEY.md`, `docs/11-COMPETITORS.md`, `docs/18-MARKET-SURVEY-II.md`, `docs/_CORE-BRIEF.md` §3.8. All star counts pulled 2026-12-01 via GitHub/HN Algolia APIs.

## 1. Three tiers

The parallel-agent market has stratified into three layers, each with 10k+ incumbents:

| Tier | Players | Stars | What they sell |
|---|---|---|---|
| **Orchestration frameworks** | deer-flow, ruflo | 86k, 82k | Big swarm harnesses |
| **Desktop GUI workbenches** | Paradev, cc-haha, emdash | 17k, 15.6k, 6.3k | Multi-agent visual workspaces (Paradev: MIT, per-task worktree, cloud + phone) |
| **CLI / worktree tools** | worktrunk, Claude Squad, jmux/Thurbox/Batty | 12.8k, low, sub-3k | Pure worktree/tmux management |

Plus an adjacent "Claude Code enhancement" layer (oh-my-claudecode 41k, wshobson/agents 43k) and hardcore minimal harnesses (Codewhale 41k, jcode 22k).

**shift's layer**: CLI tool tier by form factor, but it is *not* a pure worktree manager — it occupies the intersection cell nobody else claims: **local + multi-session + cross-harness + file allowlist with branch-discard + USD hard budget cap**. The gap map in `11-COMPETITORS.md` shows the top-right quadrant (allowlist gate × budget gate) empty across all 14 products surveyed. Structurally, subscription vendors won't add dollar caps (compresses revenue) and IDE vendors won't auto-discard branches (generates bad reviews) — that emptiness is durable by design, not by accident.

## 2. The empty intersection

The sharpest validated finding: **"named personas × real expert skills × parallel orchestration" is a blank intersection.** GitHub search for "expert agents parallel" returns **51 results with a maximum of 28 stars**; "famous developer agent" returns 2 results at 0 stars (`18-MARKET-SURVEY-II.md` §6.3).

Meanwhile the supply side is mature: GitHub "claude skills" has 125k+ repos, and persona-based skills (karpathy-skills 237k, ECC 313k) prove people subscribe to *named expert identities*, not just features. Adjacent competitors are either role abstractions with no expert persona, or single-persona skill packs with no parallel orchestration. shift's worker/roster system is the orchestration layer that stitches them together: `shift hire --persona karpathy` — a multi-persona parallel team, where every other player covers at most one axis.

## 3. One-sentence positioning (CORE-BRIEF §3.8)

> **shift = turn "juggling N agents" into "managing a team."**

Every headline feature maps to a measured user quote: Employee Report ↔ review-bandwidth collapse ("review-as-trust stops being physically possible", HN 48059031); `shift watch` ↔ opacity ("The opacity problem is the one I hit hard", openclaw user, 47605931); roster/shared memory ↔ context-relay pain (49727930); concurrency budget ↔ "how many agents?" has no computable answer. Users don't hate parallelism — they hate juggling. shift's value is reducing juggling, not adding it.

## 4. What would kill us

- **Anthropic promotes agent view from research preview to GA** (and agent teams from experimental-off to default-on). At that point local parallel becomes Claude Code's default world, and the "why not built-in?" objection gets a linkable answer. Then `--max-cost` / per-session USD budget appears — the thin wrapper Anthropic lacks — and shift's isolation layer loses its increment for single-harness users. Verifiable tripwires: "Experimental and disabled by default" removed from agent-teams docs; a `--max-cost` or per-session budget key in settings.
- **Paradev ships a role/persona marketplace.** Paradev already has the largest surface (GUI + CLI + cloud + phone, 17k stars, MIT, every harness). If it adds named personas with expert skills — the exact empty intersection — shift's #2 differentiator collapses, and the remaining moat narrows to the dollar cap, branch discard, and the Autonomy Cliff dataset.

**Net position**: shift survives only at the intersection — not in any single tier. The window is measured in months (Anthropic GA timeline: 0–6 months per the threat timeline). Publish the Autonomy Cliff data before either kill condition fires.
