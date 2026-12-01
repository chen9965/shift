# Autonomy Cliff Dataset Repository Design

## Purpose and license boundary

`autonomy-cliff` should be a standalone dataset repository, not a directory inside `shift`. The existing `shift` repository remains MIT-licensed, as shown by `LICENSE`, and its TypeScript CLI remains the measurement harness described in `README.md` and configured by `package.json` and `tsconfig.json`. The dataset receives its own top-level `LICENSE` containing the CC0 1.0 Universal dedication. `README.md` must state explicitly: “Dataset content is CC0-1.0; the `shift` harness and other referenced software retain their original licenses.” Task prompts derived from third-party repositories must record upstream license and attribution metadata rather than being silently relicensed.

## Repository layout

```text
autonomy-cliff/
├── LICENSE                  # CC0 1.0 Universal
├── README.md                # scope, metric, citation, quick start
├── CITATION.cff
├── schema/
│   ├── task.schema.json
│   ├── run.schema.json
│   └── result.schema.json
├── tasks/
│   └── <task-id>/
│       ├── task.json        # repository, base commit, prompt, timeout
│       ├── tests.patch      # hidden evaluation tests, when applicable
│       └── evaluation.json  # checks, weights, pass threshold
├── runs/
│   └── <run-id>/
│       ├── run.json         # immutable provenance and configuration
│       ├── events.jsonl     # timestamped CLI and agent events
│       ├── result.json      # checks, score, cliff classification
│       ├── stdout.log
│       ├── stderr.log
│       └── artifacts/
│           ├── agent.patch
│           ├── tests.log
│           └── worktree-diffstat.txt
├── summaries/
│   ├── runs.csv
│   └── tasks.csv
├── scripts/
│   ├── validate.mjs
│   ├── summarize.mjs
│   └── reproduce.mjs
└── .github/workflows/validate.yml
```

A `run-id` should be `<task-id>__<agent>__<shift-commit>__<short-seed>`. Each `run.json` records the `shift` commit, task commit, agent/model identifier, CLI argument array, Node.js version, OS, start/end timestamps, timeout, token usage when available, and SHA-256 hashes of task inputs and patches. Logs contain observations only; reviewers must not edit them to change outcomes. Reruns create new directories.

`result.json` separates functional checks, tests passed, human review, elapsed time, intervention count, and failure reason. The “cliff” field is derived from documented thresholds, never hand-entered. `summaries/` is generated and excluded from manual editing.

## Reproducing a run

1. Clone `shift` and check out the commit in `run.json`. Follow its `README.md`; install development dependencies and use the build/test scripts declared in `package.json`. No additional runtime dependency is required by the dataset.
2. Clone the task repository, check out its recorded base commit, and verify the task input hashes.
3. Recreate the recorded agent environment and invoke `shift` with the exact argument array from `run.json`. Keep the task tests outside the agent’s worktree.
4. Export the worktree diff as `agent.patch`, then apply it to a fresh checkout of the same base commit.
5. Execute the checks in `evaluation.json`, preserving their output in `tests.log`.
6. Run `node scripts/validate.mjs runs/<run-id>` and `node scripts/summarize.mjs`. Validation checks schemas, hashes, required logs, unique IDs, and summary consistency.

The README should include one fully reproducible example run and note that agent nondeterminism means reproducing the procedure, not guaranteeing byte-identical output.
