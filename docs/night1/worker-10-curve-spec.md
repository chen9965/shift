# Worker-10 (Curve 📊) — Autonomy Cliff Curve Rendering Spec

This is the master-marketing figure of the project. It must be rendered from
real experiment data with matplotlib — never generated, mocked, or drawn by AI.
Protocol reference: `docs/03-EXPERIMENT-PROTOCOL.md` §6.1 (main figure) and §6.2
(crossing-point rule).

## 1. Figure specification

| Property | Value |
|---|---|
| Canvas | 1600 × 1000 logical px, saved at `dpi=200` with `figsize=(8,5)` → true 2x retina output (3200×2000 device px) |
| Fonts | Labels/ticks: DejaVu Sans (matplotlib default, byte-stable across machines); title/annotation emphasis at weight `bold`. Fixed `rcParams` so every environment renders identical PNG bytes |
| Colors | Amber `#F5A524`, charcoal `#1A1A1A`, grey only: `#8A8A8A` (axis/spine/grid), `#F5A524` at alpha for fills |
| Background | Pure white `#FFFFFF`; no grid except light grey horizontal lines `y` grid |
| Title | "The Autonomy Cliff" (charcoal, bold). Subtitle: merge vs revert rate by session hour, median across all tiers and nights |
| Axes | X: 0–12 (hours, truncate beyond 12 per §6.1), integer ticks; Y: 0–1 ratio, ticks at 0, 0.25, 0.5, 0.75, 1.0. Despine top/right |

## 2. Line styles

- **Merge rate**: solid amber line, `linewidth=2.5`, amber point markers at each hourly median.
- **Revert rate**: dashed charcoal line, `linewidth=2.5`, `dashes=(6, 3)`, charcoal point markers.
- Legend upper-left, frameless, grey text.

## 3. IQR shadow band

Per §6.1 use IQR (not std; the distribution is clearly non-normal). Compute
per-hour quantiles 0.25 and 0.75 over all workers × all tiers × all nights,
then `ax.fill_between(hours, q25, q75, color=AMBER, alpha=0.18, linewidth=0)`
for merge rate only (one band per line clutters the figure; merge band carries
the message). `linewidth=0` avoids edge artifacts. Bands are drawn **under**
lines (`zorder=1` vs `3`).

## 4. Crossing-point annotation

Per §6.2 the crossover is the **last** `h` where merge ≥ revert and merge[h+1]
< revert[h+1], refined by linear interpolation:

`t = h + (m[h]-r[h]) / ((m[h]-r[h]) - (m[h+1]-r[h+1]))`

Render as:

```python
ax.axvline(t, color="#1A1A1A", linewidth=1.5, linestyle=(0,(2,2)))
ax.annotate(f"autonomy cliff: {t:.1f}h", xy=(t, merge_at(t)),
            xytext=(t + 0.4, 0.9), arrowprops=dict(arrowstyle="-", color="#1A1A1A"),
            color="#1A1A1A", fontsize=13, fontweight="bold")
```

The "3.5" number must come from this formula — never eyeballed. If no crossing
exists, render the note "no crossing observed" instead of the vertical line.

## 5. Pipeline pseudocode (matplotlib, real data only)

```python
import json, glob
import numpy as np
import matplotlib
matplotlib.use("Agg")            # deterministic, no GUI
import matplotlib.pyplot as plt

AMBER, CHARCOAL, GREY = "#F5A524", "#1A1A1A", "#8A8A8A"

runs = [json.load(open(p)) for p in sorted(glob.glob("experiments/runs/*.json"))]
rows = []                                    # (hour, merged?, reverted?)
for r in runs:
    for w in r["workers"]:
        for b in w["hourBuckets"]:
            if b["hour"] <= 12:
                rows.append((b["hour"], b["commits"] > 0, b["reverts"] > 0))

hours = np.arange(0, 13)
merge = [np.median([m for h, m, _ in rows if h == H]) for H in hours]
revert = [np.median([rv for h, _, rv in rows if h == H]) for H in hours]
q25, q75 = zip(*[(np.percentile([m for h, m, _ in rows if h == H], 25),
                  np.percentile([m for h, m, _ in rows if h == H], 75)) for H in hours])

# §6.2 last crossing
cross = [h for h in hours[:-1] if merge[h] >= revert[h] and merge[h+1] < revert[h+1]]
t = (cross[-1] + (merge[cross[-1]] - revert[cross[-1]]) /
     ((merge[cross[-1]] - revert[cross[-1]]) - (merge[cross[-1]+1] - revert[cross[-1]+1]))
     if cross else None)

fig, ax = plt.subplots(figsize=(8, 5), dpi=200)
ax.fill_between(hours, q25, q75, color=AMBER, alpha=0.18, linewidth=0, zorder=1)
ax.plot(hours, merge, color=AMBER, lw=2.5, marker="o", zorder=3, label="merge rate")
ax.plot(hours, revert, color=CHARCOAL, lw=2.5, dashes=(6, 3), marker="o", zorder=3, label="revert rate")
if t: ax.axvline(t, color=CHARCOAL, lw=1.5, linestyle=(0,(2,2)))
ax.set(xlim=(0,12), ylim=(0,1), xlabel="session hour", ylabel="rate")
fig.savefig("docs/night1/autonomy-cliff.png", bbox_inches="tight")
```

## 6. Why not Chart.js

One sentence: **byte-level reproducibility** — matplotlib with fixed `Agg`
backend, pinned font, and pinned DPI produces a bit-identical PNG from the same
JSON, which a browser-canvas renderer with antialiasing nondeterminism can
never guarantee.
