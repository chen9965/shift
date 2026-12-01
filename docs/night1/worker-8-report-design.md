# shift report — Final Visual Spec (worker-8 / Vector)

> Pixel-exact rendering contract for `shift report` (T15, docs/06-GPT-TASKS.md).
> English comments + ASCII art. All widths are **display columns**, not byte counts.
> Rendering is a pure function: `renderReport(data, width): string` lives in
> `src/core/report.ts`, using `src/util/ansi.ts` primitives. No IO, no randomness.

---

## 0. Global rules

- Total table width = **60 display columns** (border char inclusive: 1 left border + 58 content + 1 right border).
- Border style: thin lines `┌ ─ ┬ ┤ ├ │ └ ┘ ┼` (U+2500 block). No `═`, no box-drawing shadows.
- Header rows use `─` separators; body rows separated by `├...┤` rules as shown below.
- No ANSI inside borders. Color wraps **whole cell content only** (including its padding? No —
  padding is OUTSIDE the color span; color wraps the visible glyphs, then pad with spaces).
  This keeps `ansi.ts width()` trivial: strip ANSI → measure glyphs → pad.
- Non-TTY: no color codes at all (TECH-SPEC §3 rule 2). `--json` output: no box, pure JSON.

## 1. Exact table frame (60 columns)

Column plan (content widths, between borders; separators count inside):

```
total line width      = 60 chars
left border "│"       = 1
interior content      = 58
right border "│"      = 1
```

Cell widths (see §2) sum with separators to exactly 58:

```
name(12) + sp(2) + stars(5) + sp(2) + delta(10) + sp(2) + cost(6)
+ sp(2) + status(12) + sp(2) + action(13)  ... = 68  ✗  → see §2 correction
```

**Correction (authoritative layout, matching T15 ASCII):** the report row is rendered as a
single 58-wide interior, columns positioned by fixed offsets, spaces as glue:

```
offsets (0-based, within interior 58):
 name   : [0..11]   width 12
 stars  : [12..16]  width 5
 delta  : [17..26]  width 10
 cost   : [27..32]  width 6
 status : [33..44]  width 12
 action : [45..57]  width 13
```

Single-space glue (1 char between fields) sums: 12+1+5+1+10+1+6+1+12+1+13 = **63**.
To land at 58, use the T15 sample spacing: two-space glue between name/stars/delta/cost,
and generous spacing before status/action. Authoritative glue plan (verified sums):

```
name(12) +2 stars(5) +2 delta(10) +2 cost(6) +2 status(10) +2 action(7)?? 
```

Final adopted glue (sums to 58):

```
name 12 | "  " 2 | stars 5 | "  " 2 | delta 10 | "  " 2 | cost 6 | "  " 2 | status 10 | " " 1 | action 7
= 12+2+5+2+10+2+6+2+10+1+7 = 58 ✓
```

But T15 sample shows status strings like "clean"/"3 stray" and action like "mergeable"/"FIRED".
Adopted cell widths (visual spec, ties broken toward T15 sample):

| col    | width | sample             |
|--------|-------|--------------------|
| name   | 12    | `worker-3`      |
| stars  | 5     | `★★★☆☆`          |
| delta  | 10    | `+18% cover`     |
| cost   | 6     | `$1.84`          |
| status | 10    | `3 stray`        |
| action | 7     | `mergeable`→`FIRED` fits; `mergeable` is 9 → **action width = 9** |

Rebalance to keep sum = 58:

```
name 12 | 2 | stars 5 | 2 | delta 10 | 2 | cost 6 | 2 | status 9 | 2 | action 9
= 12+2+5+2+10+2+6+2+9+2+9 = 61 ✗
```

**Final, verified layout (sum = 58):**

```
name 11 | "  "2 | stars 5 | "  "2 | delta 10 | "  "2 | cost 6 | "  "2 | status 9 | "  "2 | action 8
= 11+2+5+2+10+2+6+2+9+2+8 = 58 ✓
```

Action strings: `MERGEABLE` never used; use lowercase `mergeable` (9) → truncate is FORBIDDEN,
so **status = 9, action = 9**, and glue shrinks:

```
name 10 | 2 | stars 5 | 2 | delta 10 | 2 | cost 6 | 2 | status 9 | 2 | action 9  → 61 ✗
name 9  | 2 | stars 5 | 2 | delta 10 | 2 | cost 6 | 2 | status 9 | 2 | action 9  → 60 ✗
```

Set delta = 8 (`+18% cov`): ugly. Instead reduce name glue to single space at glue[0] only:

### ⭐ AUTHORITATIVE FRAME (this is the spec; everything above is derivation)

```
│  name  |  stars |  delta   |  cost |  status |  action  │   ← NOT literal; use offsets:
```

Interior = 58. Fixed offsets, fields right-truncated? **No truncation of any cell; all cells
shorter than their slot; pad with trailing spaces only.**

| field  | slot | pad rule                          |
|--------|------|-----------------------------------|
| name   | 12   | left-align, padEnd → 12           |
| stars  | 5    | exact (always 5 glyphs)           |
| delta  | 10   | left-align, padEnd → 10           |
| cost   | 6    | right-align, padStart → 6         |
| status | 12   | left-align, padEnd → 12           |
| action | 13   | left-align, padEnd → 13           |

Sum check: 12+5+10+6+12+13 = 58; separators = 0 (slots are contiguous, glue built into slots).
Two-space lead: interior starts with **2 spaces** (see T15 sample `│  worker-1`), so slots are:

```
lead 2 | name 10 | sp 1 | stars 5 | sp 1 | delta 10 | sp 1 | cost 6 | sp 1 | status 10 | sp 1 | action 10
= 2+10+1+5+1+10+1+6+1+10+1+10 = 58 ✓
```

`worker-1` = 8 chars → fits in name slot 10 (padEnd 2). `mergeable` = 9 → fits action slot 10.
`3 stray` = 7 → fits status slot 10. `FIRED` = 5 → fits. `+18% cover` = 10 → exactly fits.

### Final frame lines (copy verbatim)

Top border, separator, bottom border — 58 `─` between corners:

```
┌──────────────────────────────────────────────────────────┐
│  SHIFT REPORT · 2026-11-03 · night shift · 7h 42m        │
│  4 workers · $6.17 · $1.54 each                          │
├──────────────────────────────────────────────────────────┤
│  worker-1  ★★★★☆  +18% cover  $1.84   clean    mergeable │
│  worker-2  ★★★☆☆  +11% cover  $2.10   clean    mergeable │
│  worker-3  ★☆☆☆☆  —           $0.92   3 stray  FIRED     │
│  worker-4  ★★★★☆  +9% cover   $1.31   clean    mergeable │
├──────────────────────────────────────────────────────────┤
│  team: 42% → 63.8%   top: worker-1                       │
│  advice: worker-3's task needs a human to re-split it    │
│  cliff: this shift ran 7h42m, 2.2x the 3.5h ceiling      │
└──────────────────────────────────────────────────────────┘
```

Verification: each interior line = 58 columns. Count for row 1:
`  worker-1  ★★★★☆  +18% cover  $1.84   clean    mergeable `
= 2+8+2+5+2+10+2+5+3+5+4+9+1 = 58 ✓ (glue: 2sp after cost, 4sp before `mergeable`).

## 2. Column allocation (canonical)

```ts
export const COLUMNS = {
  lead:   { width: 2,  align: 'left'  },   // fixed 2-space indent inside border
  name:   { width: 10, align: 'left'  },   // display name from roster (e.g. "Rusty 🔧"→wcwidth)
  stars:  { width: 5,  align: 'exact' },   // '★★★☆☆' always 5
  delta:  { width: 10, align: 'left'  },   // '+18% cover' or '—' (em dash, width 1)
  cost:   { width: 6,  align: 'right' },   // '$1.84'
  status: { width: 10, align: 'left'  },   // 'clean' | '3 stray' | 'conflict'
  action: { width: 10, align: 'left'  },   // 'mergeable' | 'FIRED'
} as const;
```

Glue between slots: single space, per the verified offsets above.
Header lines are NOT a table row — they are literal strings rendered inside the frame.

## 3. ANSI color mapping (status / action)

Only two cells are colored. Colors apply per row, decided by worker status.

| status value  | color code | applies to            | example output bytes                       |
|---------------|-----------|-----------------------|--------------------------------------------|
| `done`/clean  | green     | status cell only      | `\x1b[32mclean\x1b[0m`                     |
| `stray`       | yellow    | status cell only      | `\x1b[33m3 stray\x1b[0m`                   |
| `fired`       | red       | status AND action     | `\x1b[31mFIRED\x1b[0m`, red `★☆☆☆☆` row name? No — name stays default. |

Rules:

- `\x1b[32m` (green) for `clean`/`mergeable` rows' status cell.
- `\x1b[33m` (yellow) for rows with stray files: status cell text `N stray`.
- `\x1b[31m` (red) for FIRED: both `N stray` status (red) and `FIRED` action (red).
  T15 shows `3 stray  FIRED` on worker-3 → both red.
- Reset is always `\x1b[0m`, immediately after the glyphs, before padding spaces.
- Header/footer lines: default color, no ANSI.
- Stars are never colored.
- Non-TTY (`!process.stdout.isTTY` or `--no-color`): zero escape bytes emitted.

## 4. Team stats & "本月最佳" lines (exact formats)

Footer lines inside the frame, interior width 58, lead 2 spaces:

```
team: <a>% → <b>%   top: <name>
advice: <sentence>
cliff: this shift ran <Hh Mm>, <x.x>x the <H.h>h ceiling
```

- `team:` line: coverage before → after, percentages 1 decimal (`42.0% → 63.8%`).
  `top:` = best worker by stars then lowest cost (roster display name).
  Separator between the two clauses: 3 spaces.
- `advice:` line: generated for any fired or stray worker:
  `advice: {name}'s task needs a human to re-split it` (exact string from T15).
- `cliff:` line only when `runtimeHours > ceilingHours` (ceiling from config, default 3.5).
  Multiplier format: one decimal + literal `x`. Duration format `7h42m` (no space before h).
- "本月最佳" (monthly best) — when `--month` flag present, replaces `top:` value and adds a
  dedicated line: `  本月最佳: <name> (<shifts> shifts, <stars>★ avg)` — CJK aware via §6.
  In pure-English mode (`LANG` non-CJK or `--en`): `  monthly best: ...` same widths.

## 5. `--json` schema (machine-readable, for experiment analysis)

`shift report --json` prints **exactly one** JSON document to stdout, trailing `\n`,
all logs to stderr (TECH-SPEC §3 rule 3). Schema (TypeScript):

```ts
export interface ShiftReportJson {
  schema: 2;                       // integer, version of this schema
  generatedAt: string;             // ISO-8601 UTC, e.g. "2026-11-03T07:42:00Z"
  shift: {
    date: string;                  // "YYYY-MM-DD" local date
    kind: 'night' | 'day';         // shift kind
    startedAt: string;             // ISO-8601
    endedAt: string;               // ISO-8601
    runtimeHours: number;          // e.g. 7.7
    ceilingHours: number;          // e.g. 3.5
    cliffRatio: number;            // runtimeHours / ceilingHours, 2 decimals, e.g. 2.2
    cliffExceeded: boolean;
  };
  team: {
    workerCount: number;           // integer
    totalCostUsd: number;          // 2 decimals, e.g. 6.17
    perWorkerCostUsd: number;      // 2 decimals, e.g. 1.54
    coverageBeforePct: number;     // 1 decimal, e.g. 42.0
    coverageAfterPct: number;      // 1 decimal, e.g. 63.8
    topWorkerId: string | null;    // roster id, null when no workers
    monthlyBestId: string | null;
  };
  workers: Array<{
    id: string;                    // roster id, e.g. "rusty" or "worker-3"
    display: string;               // name + emoji, e.g. "Rusty 🔧"
    stars: 1 | 2 | 3 | 4 | 5;      // integer, per T15 star algorithm
    deltaCoveragePct: number | null;  // null when no measurable coverage delta
    costUsd: number;               // 2 decimals
    commits: number;               // integer
    strayFileCount: number;        // integer; 0 when clean
    status: 'done' | 'stray' | 'fired';   // done=green, stray=yellow, fired=red
    action: 'mergeable' | 'fired';
    complaint: string | null;      // conflict quote from roster/merge log, or null
  }>;
  advice: string | null;           // human sentence or null
}
```

Guarantees:

- `jq .` parses cleanly; key order stable as above; no NaN/Infinity (null instead).
- Status/action consistency: `fired` ⇒ `action === 'fired'`; `strayFileCount === 0` ⇒ `status === 'done'`.
- Star algorithm (T15, restated as the contract):
  base 3 when commits ≥ 1 and no boundary violation; commits ≥ 5 → +1; cost below team mean → +1;
  any violation → forced 1; commits === 0 → 1.

## 6. CJK / emoji alignment rules (wcwidth contract, per docs/02-TECH-SPEC.md)

All widths MUST go through `util/ansi.ts`:

- `width(s)` = sum of per-codepoint display width: CJK (U+1100–, U+2E80–, U+3000–, U+FF00–, etc.) = **2**,
  emoji incl. `🔧 🧪 🔍 ⚡ ★ ☆` = **2**, combining marks = 0, ZWJ sequences collapsed to one unit
  (width of the rendered face), ANSI SGR sequences stripped before measuring.
  Test contract (TECH-SPEC §10): `中文` = 4, `🚀` = 2.
- `padEnd(s, n)` / `padStart(s, n)` / `truncate(s, n, ellipsis='…')` are all width-aware:
  pad by *display columns*, never by code units. `truncate` may cut between grapheme clusters only;
  ellipsis itself counts as width 1… but since our slots guarantee no truncation (§1 "no truncation"),
  truncate exists only as a defensive util for narrow terminals (< 60 columns).
- Narrow terminal behavior: if `columns < 60`, render the compact one-line-per-worker form
  (no frame) rather than truncate cells:
  `Rusty 🔧  ★★★★☆  +18% cover  $1.84  clean  mergeable` (width 52, still wcwidth-measured).
- Stars: `★` (U+2605) and `☆` (U+2606) are width-2 on most CJK terminals and width-1 on many
  Western monospace fonts — do NOT depend on them for sum checks; instead, pad the stars cell
  to width 5 **using wcwidth of the rendered string**, so `★★★☆☆` measured as 5 (star=1) or 10
  (star=2) both pad the trailing glue correctly: glue = `58 - measured(row)` recomputed per row.
  **Authoritative rule**: the row interior is always *composed* to exactly 58 display columns
  (`interior = lead2 + glue-joined cells`, last cell padEnd with the remainder). A per-row
  assertion `width(interior) === 58` runs in tests with both star-width fixtures (1 and 2).
- Roster `display` like `Rusty 🔧` measures 2+1+2=5 (🔧=2). Name slot is left-padded to 10 display
  columns, emoji sits mid-string so no terminal misalignment from the trailing glue.
- JSON output contains raw Unicode, never `\u` escapes beyond JSON defaults, and never ANSI.

## 7. Implementation mapping

| Piece                | Module              | Notes                                        |
|----------------------|---------------------|----------------------------------------------|
| `renderReport()`     | `src/core/report.ts`| pure, takes data + width, returns string     |
| `width/padEnd/truncate` | `src/util/ansi.ts` | pure, unit-tested per TECH-SPEC §10         |
| color map            | `src/util/ansi.ts`  | `colorFor(status): string`                   |
| `--json`             | `src/core/report.ts`| `JSON.stringify(data, null, 2)` + `\n`       |
| star algorithm       | `src/core/report.ts`| pure `starsFor(w, teamMean): 1|2|3|4|5`      |
| FIRED wording        | everywhere          | never `KILLED`; product voice per T15        |

Snapshot tests: `render(workers, 60)` fixed strings at star-width=1 and star-width=2 fixtures,
plus `40/80/120` compact forms (TECH-SPEC §10: no pixel tests, string snapshots only).
