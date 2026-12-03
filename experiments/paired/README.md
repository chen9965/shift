# Project-funded model comparison

This pilot measures three bounded repairs extracted from Shift's Git history. Each configuration sees identical starting code, a behavioral specification and the same function interface. The holdout contains 24 checks. The primary measure is the number of tasks passing every check. The report also gives paired task wins, ties and losses by checks passed, first-draft and final acceptance, token usage and per-call timings. Each task has one observation per configuration. The Wilson intervals describe sampling uncertainty for the task pass rate. A broader claim requires more tasks and repetitions.

The team uses different models for planning, implementation and review. The single-model control uses the same model for all three calls, with the same phase prompts and output limits. A separate bare control goes directly to implementation with that single model. These are text-in, code-out repairs. Repository navigation, tool approval, patch integration, and live application use belong to the full engineering study in the development plan.

Run from this directory with Node.js 24 and the study's own dependencies.

```text
npm ci
node study.mjs baseline
node study.mjs freeze STUDY_DIRECTORY MODELS_FILE
node study.mjs run STUDY_DIRECTORY
node study.mjs score STUDY_DIRECTORY
```

The model file contains arrays named `team`, `single` and `bare`. The first two list one model per phase. The bare array contains one model. Use explicit IDs from the project-funded connection. Set `SHIFT_RESEARCH_ENDPOINT` to its OpenAI-compatible API base and `SHIFT_PROJECT_RESEARCH_KEY` in the operator's process environment. The desktop product has no research-account dependency.

Freeze the protocol before making any inference. Study code, tasks and holdout inputs are hashed. Each request writes a started marker, streamed text and a final receipt. A resume reuses completed receipts and identifies an ambiguous in-flight call for inspection. The scorer passes only each anonymous candidate and its inputs to a new WebAssembly QuickJS context per test. Candidate code has no file or network bindings.

To study token budgets, provide the model arrays under `arms`, the three shared per-phase output-token ceilings under `limits`, and a shared `timeoutSecondsPerCall` in the design file. Each run freezes those values. Repeating a task at another budget is a sensitivity check on the same sample.

Charges are recorded only when the provider explicitly reports USD. Costs of all calls, including planning, reviewing and failed calls, enter the denominator-based comparison. A missing charge or zero accepted tasks leaves cost per accepted delivery unknown. The scope of provider-reported charges should be checked against the project invoice before publishing a monetary claim.

The [parallel architecture evaluation plan](../../docs/parallel-evaluation.md) describes the separate end-to-end study of dependency scheduling, workspace writes, task handoffs and cost per accepted delivery.
