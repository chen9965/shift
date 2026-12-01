# Autonomy Cliff Curve Rendering Spec

Owner: worker-10, shift (night1). Scope: canonical rendering recipe for the "Autonomy Cliff" figure — the plot of agent autonomy level vs. task completion rate that shows where parallel coding agents fall off a cliff as task complexity rises. This spec is the single source of truth; any notebook or script that draws the figure must match it.

## Data contract

Input is a CSV produced by the shift runner's eval harness (one row per autonomy level × task bucket):

    autonomy_level,task_bucket,n,p25,median,p75

- `autonomy_level`: 0–5 (0 = suggest-only, 5 = full autonomous merge; mirrors `AgentConfig.autonomy` in `src/config.ts`).
- `task_bucket`: `trivial | small | medium | large | refactor` — the same buckets used by `src/planner.ts` when it splits work across worktrees.
- `p25/p75`: precomputed quartiles. We render from precomputed quartiles so the figure is reproducible without shipping the raw per-run data (shift is zero-dep; the CSV is checked into `docs/night1/data/autonomy-cliff.csv`).

## Rendering recipe (matplotlib)

```python
import pandas as pd, matplotlib.pyplot as plt

df = pd.read_csv("docs/night1/data/autonomy-cliff.csv")
fig, ax = plt.subplots(figsize=(8, 5), dpi=150)

for bucket, g in df.groupby("task_bucket"):
    g = g.sort_values("autonomy_level")
    ax.plot(g.autonomy_level, g["median"], marker="o", lw=2, label=bucket)
    ax.fill_between(g.autonomy_level, g.p25, g.p75, alpha=0.18)
```

- IQR band: `fill_between(p25, p75)`, alpha 0.18, same hue as its line. Never shade min–max; outliers (e.g. agent loops that burn the whole context window) would flatten the bands and hide the cliff.
- One line per task bucket, single axes. Do not facet; the whole point is comparing where each bucket's cliff sits.
- X ticks at 0–5 with the autonomy labels from `src/config.ts` (Suggest, Auto-edit, Auto-run, Auto-test, Auto-commit, Auto-merge) rotated 30°.

## Crossover annotation

The cliff point for a bucket is the first autonomy level where median completion drops more than 20 points in one step. Mark it:

```python
cliffs = {}
for bucket, g in df.groupby("task_bucket"):
    d = g.sort_values("autonomy_level")["median"].diff()
    idx = d[d < -20].index
    if len(idx): cliffs[bucket] = int(df.loc[idx[0], "autonomy_level"])
```

Annotate each cliff with `ax.annotate` — a downward arrow, 8 px offset, text `"{bucket} cliff @ L{level}"`, fontsize 9, gray. Draw a dashed vertical line (`axvline`, ls=":", alpha=0.4) at each cliff level behind the bands (set `zorder=0` so lines and IQR shading stay legible).

Also annotate the crossover: the autonomy level where the `large` and `refactor` buckets drop below 50% while `trivial`/`small` stay above 80%. Mark it with a shaded vertical span (`axvspan`, color `#d9534f`, alpha 0.08) labeled "autonomy crossover".

## Style and output

- Title: "Autonomy Cliff: completion rate vs. autonomy level".
- Y axis: "completion rate (%)", limits 0–100. X axis: "autonomy level".
- Legend upper right outside axes (`bbox_to_anchor=(1.02, 1)`); grid on y only, alpha 0.3.
- Output: `docs/night1/autonomy-cliff.png`, plus an SVG for the README. Keep the script at `scripts/plot_autonomy_cliff.py` — matplotlib is dev-only; it never becomes a runtime dependency, consistent with shift's zero-dep guarantee in `package.json`.
- Regenerate on data change and commit both PNG and CSV together so the figure is always traceable to its numbers.
