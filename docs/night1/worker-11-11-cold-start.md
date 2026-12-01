# Day 1: Cold Start With Zero Followers

Shipping “shift” matters more than building a launch audience first. The CLI has zero runtime dependencies and uses an MIT license, so the first content should demonstrate a quick install and a real parallel-agent workflow without turning the audience into a prerequisite for using the product.

## Post 1: Introduce the problem

Developers often need several coding agents working on independent tasks at the same time. The friction is not only launching agents; it is giving each agent a clean branch and an isolated git worktree so their edits, commits, and experiments do not collide.

Introduce shift in plain language: it schedules multiple coding agents in parallel, with each agent assigned its own git worktree.

Suggested caption:

> One repo. Multiple coding agents. No shared working directory chaos.  
> I built shift to schedule N coding agents in parallel, each in its own git worktree.  
> Zero runtime dependencies. MIT licensed. Your agents can work independently while you focus on the next task.

Link to the repository README and `package.json` so readers can verify the lightweight installation and project metadata.

## Post 2: Show the smallest useful workflow

Use the actual CLI entry point and command syntax documented in the repository. The content should present one realistic scenario, such as:

1. Start from a clean project directory.
2. Launch shift with the repository path and the number of agents.
3. Let shift create separate worktrees and scheduling records.
4. Review each agent’s branch, status, and resulting changes.

If the command implementation lives under `src/`, show the exact option names instead of inventing them. If the repository provides a demo fixture or example configuration, use that as the reproducible example and include its expected output.

Suggested caption:

> The first useful rule: give every agent its own git worktree.  
> That keeps parallel changes isolated and makes reviewing each agent’s work straightforward.  
> Try the documented command from the README, then compare the generated worktrees with `git worktree list`.

## Post 3: Explain why the project is easy to adopt

Call out concrete facts from the repository rather than broad claims. The `package.json` script section shows how the CLI is built and run, while the source layout shows that the implementation avoids a heavyweight dependency tree. The `LICENSE` file contains the MIT license, making it straightforward to inspect, modify, and contribute.

Suggested caption:

> A developer tool should not create another installation project.  
> shift is a TypeScript CLI with zero runtime dependencies and an MIT license.  
> Clone it, install the development tooling, run the build, and use the documented CLI.

## Post 4: Invite small, specific contributions

Ask for feedback on real workflows rather than generic stars. Suggested questions: How do you currently isolate parallel agents? Which worktree status details would help review completion? Which agent launchers should the scheduler support next?

Close with a concrete first contribution path: open an issue describing an agent command, reproduce the current behavior, and include the expected worktree and scheduler output. Direct readers to the existing source and test directories so the request is easy to act on.
