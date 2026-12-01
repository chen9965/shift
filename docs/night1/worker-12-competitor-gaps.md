# Five Competitor Gaps We Can Occupy (Worker-12 / Ghost 👻)

Every gap below is a hole competitors have structurally chosen not to fix — not a missing feature they'll ship next sprint. Each cites an HN item id or GitHub repo verifiable at time of writing.

## Gap 1: openclaw's 9.5k open issues = a stockpile of unsolved user problems

**The gap.** openclaw (github.com/openclaw/openclaw) carries ~9.5k open issues. Each one is a documented, user-written complaint shift can mine instead of rediscovering pain from scratch.
**Evidence.** `gh api repos/openclaw/openclaw --jq .open_issues_count` (checked 2026-12-01); opacity complaints from openclaw's own users (HN 47605971).
**How shift occupies it.** Triage the top recurring issue themes weekly; ship a fix for one cluster per release and write a changelog line that names the issue class. Publish `docs/issues-we-fixed/` so searchers of those exact problems land on shift.
**If unoccupied.** Those users keep suffering in the biggest repo in the space; we relearn the same lessons at 10x cost.

## Gap 2: Paradev has no USD hard breaker

**The gap.** Paradev (github.com/…/Paradev, MIT) has cloud workspaces, GUI, and scale — but no per-worker dollar hard stop.
**Evidence.** HN 48059031 reviewers of parallel agents consistently flag cost blowout; docs/11-COMPETITORS.md §5.5 confirms only shift makes "budget $12 → freeze" a first-class primitive.
**How shift occupies it.** Keep `--max-cost` as a hard circuit breaker per worker, advertised as the only tool where a runaway agent is mathematically bounded.
**If unoccupied.** Cost anxiety keeps every buyer on subscription tools where "budget" is not money.

## Gap 3: Cursor/Anthropic compaction amnesia

**The gap.** Long sessions hit context compaction; Cursor and Claude Code summarize and lose worker state silently. No competitor surfaces what was forgotten.
**Evidence.** HN 47605971 (opacity of spawned agents) and 49727930 (context relay between agents is a headache) describe exactly this failure mode.
**How shift occupies it.** Every compaction event gets logged to the roster with a diff of what state was dropped; workers inherit a written memory, not a lossy summary.
**If unoccupied.** "My agent forgot the plan" stays the #1 unnameable complaint in every competitor's issues.

## Gap 4: No competitor ships a review-priority report

**The gap.** HN 48059031: "Once you're running 5+ agents in parallel, review-as-trust stops being physically possible." No product ranks which diffs a human must actually read.
**Evidence.** 48059031; openclaw 47605971 confirms even coordinator tools leave review to trust.
**How shift occupies it.** Employee Report ranks worktrees by blast radius (lines touched × whitelist violations × tests broken) so the human reviews 30 lines, not 30 branches.
**If unoccupied.** Parallel fatigue wins: "I don't want to spend my time juggling agents" (50305929) keeps people single-agent.

## Gap 5: Every competitor is bound to its own harness

**The gap.** Claude Code, Codex, Cursor each orchestrate only themselves. Nobody is neutral across harnesses.
**Evidence.** docs/11-COMPETITORS.md §6: "Cursor/Anthropic/OpenAI will never schedule a rival's agent"; HN 47495637 (users locked to one model's workflow).
**How shift occupies it.** shift drives any CLI; harness-neutrality is the moat GitHub reversed only via its own platform, and only locally we don't route through GitHub at all.
**If unoccupied.** Users stay siloed per vendor; shift becomes one more single-vendor tool.
