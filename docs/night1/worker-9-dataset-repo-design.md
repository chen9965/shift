# Dataset Repo Design: the Public Autonomy Cliff Repo

The Autonomy Cliff dataset ships as a standalone public repo, decoupled from the shift source repo. shift never touches it: the operator runs `shift export --share`, eyeballs the redacted preview, types `yes`, and copies the resulting `.share.json` in. One night equals one JSON file — append-only, reviewable per PR, diffable across nights.

## 1. Repo layout

```
autonomy-cliff-runs/
├── README.md               # what this is, how to read a run, contributor handles
├── LICENSE                 # CC0 1.0
├── manifest.json           # index: runId, date, concurrency, outcome, file hash
├── runs/                   # one <date>-<HHMM>.share.json per night
└── scripts/
    ├── validate.py         # docs/14 §7.1 checks: merge arithmetic, cost drift, duplicates, outliers
    ├── aggregate.py        # group by concurrency tier → median + IQR; no significance tests
    └── plots.py            # one command regenerates the three headline figures
```

Raw unredacted logs stay on the operator's machine (`experiments/raw/<date>/*.log`). The redaction rules of docs/14 §3 (no code, no paths, no commit bodies) are the hard boundary.

## 2. README opening paragraph

> **The Autonomy Cliff dataset.** 30 nights, 8 concurrency levels, one repo, raw logs either way. Every file in `runs/` is one overnight multi-agent coding run, exported by hand through `shift export --share` with source code, paths, commit messages, and task text stripped out. What survives is the shape of the night: worker counts, commits, reverts, costs, and hour-by-hour activity — including where autonomous output starts decaying. Some nights failed. All of them are here. This is not a reproducible bug report; it is a comparable run profile. Reuse it freely — CC0 — and add your own nights.

## 3. License: CC0 1.0

CC0 maximizes the flywheel: the dataset's value is aggregation across many contributors, and any attribution burden compounds with every added run and suppresses reuse and citation.

## 4. Example nightly JSON (docs/14 §2 schema)

```json
{
  "$schema": "https://shift.dev/schemas/run-v1.json",
  "schemaVersion": 1,
  "shiftVersion": "0.1.0",
  "runId": "2026-12-06-2200",
  "exportedAt": "2026-12-07T07:41:00Z",
  "environment": { "os": "win32", "arch": "x64", "nodeVersion": "20.11.0", "harness": "claude", "harnessVersion": "2.1.4" },
  "config": { "concurrency": 4, "budgetUsd": 12, "limitMinutes": 480, "autonomyCeilingHours": 3.5, "lockedFileCount": 3, "roots": ["src", "test"] },
  "task": { "lengthBuckets": "medium", "kind": "test-coverage", "splitOutcome": "ok" },
  "repo": { "language": "typescript", "assignableFiles": 214, "totalLoc": 48210, "hasTests": true, "isMonorepo": false },
  "outcome": { "workersTotal": 4, "workersMerged": 3, "workersFired": 1, "workersFailed": 0, "wallClockMinutes": 462, "costUsd": 6.17, "costSource": "reported" },
  "workers": [
    { "id": "worker-1", "status": "done",  "assignedFiles": 28, "filesChanged": 12, "strayFiles": 0, "commits": 14, "addedLines": 842, "removedLines": 119, "costUsd": 1.84, "durationMinutes": 462, "exitCode": 0, "notesFileWritten": true },
    { "id": "worker-2", "status": "stray", "assignedFiles": 21, "filesChanged": 7,  "strayFiles": 2, "commits": 6,  "addedLines": 310, "removedLines": 42,  "costUsd": 1.12, "durationMinutes": 401, "exitCode": 0, "notesFileWritten": false },
    { "id": "worker-3", "status": "done",  "assignedFiles": 25, "filesChanged": 9,  "strayFiles": 0, "commits": 9,  "addedLines": 520, "removedLines": 66,  "costUsd": 1.61, "durationMinutes": 462, "exitCode": 0, "notesFileWritten": true },
    { "id": "worker-4", "status": "done",  "assignedFiles": 24, "filesChanged": 11, "strayFiles": 0, "commits": 11, "addedLines": 640, "removedLines": 88,  "costUsd": 1.60, "durationMinutes": 462, "exitCode": 0, "notesFileWritten": true }
  ],
  "hourBuckets": [
    { "hour": 1, "commits": 5, "reverts": 0, "edits": 23, "repeatedEdits": 1, "costUsd": 0.81, "cumulativeMergeRate": null },
    { "hour": 2, "commits": 7, "reverts": 1, "edits": 31, "repeatedEdits": 3, "costUsd": 1.04, "cumulativeMergeRate": null },
    { "hour": 3, "commits": 6, "reverts": 1, "edits": 22, "repeatedEdits": 4, "costUsd": 0.93, "cumulativeMergeRate": null },
    { "hour": 4, "commits": 4, "reverts": 2, "edits": 15, "repeatedEdits": 5, "costUsd": 0.86, "cumulativeMergeRate": null },
    { "hour": 5, "commits": 3, "reverts": 1, "edits": 9,  "repeatedEdits": 3, "costUsd": 0.77, "cumulativeMergeRate": null },
    { "hour": 6, "commits": 4, "reverts": 0, "edits": 12, "repeatedEdits": 2, "costUsd": 0.71, "cumulativeMergeRate": null },
    { "hour": 7, "commits": 5, "reverts": 0, "edits": 11, "repeatedEdits": 1, "costUsd": 0.62, "cumulativeMergeRate": null },
    { "hour": 8, "commits": 9, "reverts": 0, "edits": 8,  "repeatedEdits": 0, "costUsd": 0.43, "cumulativeMergeRate": 0.75 }
  ]
}
```

Commits and edits fall through hours 4–6 and `repeatedEdits` peaks at hour 4 — the hour-bucket signature of the cliff. `cumulativeMergeRate` stays `null` until merge results exist.

## 5. How to reproduce

1. `git clone https://github.com/<handle>/autonomy-cliff-runs && cd autonomy-cliff-runs`
2. `pip install -r scripts/requirements.txt` (pandas + matplotlib; validate.py needs only stdlib)
3. `python scripts/validate.py && python scripts/plots.py --out figs/`
