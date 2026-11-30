# 05 — MARKETING PIPELINE（L0–L7 自动化宣传流水线）

> 事实来源：`docs/_CORE-BRIEF.md`。本文与其冲突之处，一律以 CORE BRIEF 为准。
> 目标读者：只有一个人的运营者（每天 30 分钟）。
> 本文所有第三方限制均为**本轮实际抓取**的官方文档数字，附抓取日期。抓不到的标 `[需核实]` / `[需实测]`。

---

## 0. 先给结论（不读全文也够用的部分）

| 问题 | 答案 |
|---|---|
| 谁发帖 | **人**。pipeline 只出 PR，不出请求。CI 里**没有任何发布凭据** |
| 数字从哪来 | `marketing/facts.db`（SQLite）。文案里只允许出现 `{{f:fact.id}}` 占位符，渲染时插值 |
| 一次增量跑多久 | ≤ 60s（实测预算 56s 见 §7） |
| 月总成本 | **≈ $3.0（含 LLM，含域名摊销）**；不含域名 ≈ $2.0；若加 Buffer Essentials 则 ≈ $8.0 |
| 每周人要做的事 | 3 件：审 PR、发 X/HN、回评论。合计 30 分钟 |
| 最大风险 | X 2026-02-23 起对 `POST /2/tweets` 的**程序化回复**加了"被召唤"限制，自建 thread 是否豁免 `[需实测]` —— 见 §9 F1 |

---

## 1. 设计原则

### 1.1 铁律一：数字与命令永不经过 LLM

从 CORE BRIEF §8「所有数字必须真测，不许编」派生。落到工程上不是纪律，是**类型系统**：

- 事实表里每一行有 `id` / `value` / `source_url` / `captured_at` / `hash`
- 文案模板里写 `{{f:cliff.crossover_hour}}`，渲染器做字符串插值，**LLM 从未见过这个数字的最终形态**
- LLM 只负责「这段话怎么讲」，不负责「这段话里的 3.5 是多少」

为什么不留一点余地：LLM 幻觉出一个 `4.2h` 混在真数据里，外部审计一次就废掉整个数据资产（CORE BRIEF §4.4 红线：指标被审计后撑不住）。

### 1.2 铁律二：content_hash 增量（单次 < 60s、< $0.2）

每件物料的 hash 定义：

```
material_hash = sha256(
  "v1" || channel || profile_digest || template_digest || facts_subset_digest
)
facts_subset_digest = sha256(sorted [(id, hash) for id in cited_fact_ids])
```

三者任一不变 → 跳过渲染与 LLM 调用，直接复用 `gen/` 里的旧产物。运行时把 hash 写进 `.cache/hashes.json`。

这条铁律的真实作用是**让"每天跑"变成免费操作**：30 天播报每天只变 1 条 X 文案，其余 7 件物料 hash 不变，一次增量 $0.001。

### 1.3 铁律三：人工闸门只有一处

唯一的人工闸门是 **最终 PR review**。不在中途加「确认这一步吗」，因为每加一个确认点，一个人运营时就会多一个漏掉的点。闸门前的一切必须机器可判定（§2.6 五个 gate）。

PR 里必须自带判断材料：diff、五个 gate 的结论、`gen/visual-review.html`（图/表/GIF 缩略图一页看完）、本次引用的所有 fact id 与 `source_url`。人只做「看 + 点 merge」。

### 1.4 新原则：失败要发出声音

静默失败是这套流水线唯一会真的伤到项目的模式：它不是发错内容，而是**你以为它在工作，其实已经三周没跑**。

三条硬要求：

1. 任何 step 非零退出 → 立刻 `gh issue create`（同一标签下已有 open issue 则改为 comment，避免刷屏）
2. **连续 2 天没有任何 pipeline 结论**（既没新 PR 也没 issue）→ 也是失败，由一个独立的 `watchdog` job 负责喊
3. gate 失败时必须在 PR/issue 正文里写出**哪一件物料、哪个 fact id、哪一行**，让人 30 秒内能判断是自己改 spec 改错了还是机器错了

> 依据实测：GitHub 公共仓库的 scheduled workflow 在**连续 60 天无仓库活动后会被自动禁用**（`docs.github.com` actions events 页，2026-06 抓取）。这就是「静默失败」的真实存在形式 —— 它不是崩溃，是悄悄停掉。

---

## 2. 七层架构

```
git commit / experiments / spec 改动
        │
     [L0 FACT STORE]      facts.db ← 唯一数字来源
        │
     [L1 IMPACT]          新东西 → 影响标签集合
        │
     [L2 ROUTER]          标签 → 物料清单（纯查表）
        │
     [L3 RENDERERS]       确定性出图/表/截图（零 LLM）
        │
     [L4 COPYWRITERS]     出文案（LLM，JSON schema 约束）
        │
     [L5 GATES]           5 个硬门禁
        │
     [L6 SHIP]            一个 PR
        │
     [L7 MEASURE]         UTM + 埋点 → winners.json → 下一轮
```

### L0 FACT STORE

| 项 | 内容 |
|---|---|
| 职责 | 所有可被引用的原子事实：数字、命令、bench 结果、对照表行、外部引用原话 |
| 输入 | `.shift/sessions/*/worker.json`（`src/core/state.ts` 的 `Worker` / `HourBucket`）、`git log`、`experiments/cliff/*.jsonl`、`spec/facts.manual.yaml`（人工录入的外部事实，如 HN 标题统计） |
| 输出 | `marketing/facts.db`（提交进 git）+ `marketing/gen/facts.json`（渲染器只读这个） |
| 实现 | Python `sqlite3`（stdlib，零安装） |
| 失败处理 | 任一 fact 缺 `source_url` → 整层中止（不是跳过）。宁可不出物料，不可出无源数字 |

```sql
CREATE TABLE fact (
  id           TEXT PRIMARY KEY,   -- 'cliff.crossover_hour'
  value        TEXT NOT NULL,      -- '3.5'（永远 TEXT，格式由渲染器决定）
  unit         TEXT,               -- 'h' | 'usd' | 'pct' | 'count' | NULL
  kind         TEXT NOT NULL,      -- 'number'|'command'|'string'|'url'|'quote'
  source_url   TEXT NOT NULL,
  captured_at  TEXT NOT NULL,      -- ISO8601 UTC
  hash         TEXT NOT NULL,      -- sha256(id \x1f value \x1f source_url \x1f captured_at)
  derived_from TEXT,               -- JSON array of fact ids（计算值必填）
  stale_after  TEXT                -- ISO8601，过期即 fail
);

CREATE TABLE fact_history (        -- append-only，用于"上周这个数字是多少"
  id TEXT, hash TEXT, value TEXT, captured_at TEXT,
  PRIMARY KEY (id, hash)
);
```

**为什么 SQLite 不选 JSON / DuckDB**

- vs JSON：事实会长到 4 位数（每夜 8 worker × 30 夜 × 若干指标）。JSON 没有 `UNIQUE(id)`，两个人（或两个 workflow）同时写就产生合并冲突，而合并冲突在 `gen/` 里是不可检出的错误。
- vs DuckDB：DuckDB 是列存 OLAP，单写者、整文件语义，适合「扫 240 行 parquet 算分位数」；当一张 10k 行、需要 `UPSERT` 与主键约束的**账本**用是错配。额外多 30MB 二进制，对一个人的项目是纯负担。
- SQLite 赢在：Python stdlib 自带、单文件、`UNIQUE` 能挡重复、`sqlite3 facts.db .dump` 可读可 diff。
- DuckDB 仍然有用，但只在**分析侧**：`experiments/` 的 240×N 行实验明细导出 parquet，用 DuckDB 算曲线点位（`read_parquet` + `quantile_cont`），算完把结果写回 fact 表。存储归 SQLite，分析归 DuckDB，两者不重叠。

### L1 IMPACT CLASSIFIER

| 项 | 内容 |
|---|---|
| 职责 | 把「发生了什么」翻译成一组**影响标签** |
| 输入 | `git diff --name-status <last_run_sha>..HEAD`、新增的 `experiments/**/*.jsonl`、`marketing/spec/**` 的 mtime |
| 输出 | `gen/impact.json`：`{"tags": ["cliff.data", "readme.claims"], "evidence": [...]}` |
| 实现 | **先规则，后 LLM**。`spec/routes.yaml` 的路径规则覆盖 95% 情况；剩下 5%（只有 commit message 有新信息）才调 `gpt-5-nano` 做一次 3k token 分类 |
| 失败处理 | LLM 超时/超预算 → 退化为「只按路径规则」，并在 `impact.json` 记 `degraded: true`，由 L5 把它写进 PR 正文（人不该被蒙住） |

```python
# 规则优先：确定性、可测、0 成本
RULES = [
    (r"^src/core/(state|guard|split)\.ts$",      ["readme.claims", "gif.tui"]),
    (r"^experiments/cliff/.*\.jsonl$",           ["cliff.data", "x.daily", "report.img"]),
    (r"^marketing/spec/profiles/.*\.md$",        ["copy.*"]),
    (r"^README\.md$",                            ["readme.claims"]),
]
def classify(changed: list[str], commit_msgs: list[str]) -> dict:
    tags: set[str] = set()
    for path in changed:
        for pattern, hits in RULES:
            if re.search(pattern, path):
                tags.update(hits)
    tags = sorted(tags)
    if tags:
        return {"tags": tags, "method": "rules", "degraded": False}
    return llm_classify(commit_msgs)   # 只在这一条路上花钱
```

### L2 ARTIFACT ROUTER

| 项 | 内容 |
|---|---|
| 职责 | 影响标签 → 需要生成/更新的物料清单 |
| 输入 | `gen/impact.json` + `spec/routes.yaml` |
| 输出 | `gen/plan.json`：`[{"channel": "x-en-thread", "reason": "cliff.data"}]` |
| 实现 | 纯查表，YAML 就是规格书本身。**不允许 LLM 参与** |
| 失败处理 | 标签命中 0 条规则 → 输出空 plan 并以 exit 0 结束（不是失败：没有可宣传的变化是正常状态），但要写 `.cache/noop.log` 让 watchdog 能区分「没事干」和「挂了」 |

```yaml
# marketing/spec/routes.yaml —— 这是唯一一处决定"什么变化发什么"的地方
routes:
  cliff.data:
    - x-en-thread
    - x-daily
    - readme.cliff-table
    - report.img
    - release-notes
  readme.claims:
    - readme.vs-table
    - readme.mechanisms
  competitor.change:
    - readme.vs-table
  version.bump:
    - release-notes
    - x-en-single
  spec.hook:
    - x-en-thread
```

### L3 RENDERERS（零 LLM）

| 项 | 内容 |
|---|---|
| 职责 | 一切「有正确答案的像素」：曲线图、README 表格、vs 表、员工报告图、sparkline、GIF 帧序列 |
| 输入 | `gen/facts.json` + `gen/data/*.json` |
| 输出 | `gen/img/*.png|svg`、`gen/md/*.md`（片段） |
| 实现 | Python：matplotlib（`MPLBACKEND=Agg`）+ Pillow。**不用浏览器截图做静态图** |
| 失败处理 | 图片零字节/全白/尺寸异常 → gate-visual 拦（L5）；matplotlib 抛异常 → 带上 `fact_ids` 上下文写进 issue |

**为什么 Pillow 渲染报告图，不用 Playwright 截 TUI**

截图 = 不确定性（字体、子像素、DPI、窗口尺寸）。同一份数据今天出 3840×2160、明天出 3838×2160，`gen/` 的 git diff 就失去意义，人也没法靠"图变了"判断"数变了"。Pillow + 固定字体 + 固定画布 = 字节级可复现，diff 才可信。

Playwright 只在**真需要动**的地方出现（网页录屏，见 §4 `render-gif`）。

```python
# 骨架：曲线图（关键：坐标轴范围由事实锁定，不由数据自适应）
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

def render_curve(facts, series, out_png):
    fig, ax = plt.subplots(figsize=(8, 4.5), dpi=200)
    ax.plot(series["hours"], series["merge_rate"], label="merge rate", color="#22C55E")
    ax.plot(series["hours"], series["revert_rate"], label="revert rate", color="#F5A524")
    cross = float(facts["cliff.crossover_hour"])          # 来自 fact，不来自数据点
    ax.axvline(cross, ls="--", lw=1, color="#1A1A1A")
    ax.annotate(f"{cross}h", (cross, 0.5), xytext=(4, 0), textcoords="offset points")
    ax.set_xlabel("autonomy hours"); ax.set_ylabel("rate")
    ax.set_xlim(0, 16); ax.set_ylim(0, 1)                  # 固定，跨夜可比
    ax.grid(alpha=.25); ax.legend(frameon=False)
    fig.tight_layout(); fig.savefig(out_png, transparent=False)
```

### L4 COPYWRITERS

| 项 | 内容 |
|---|---|
| 职责 | 把「事实 + 模板骨架」写成各渠道的人话 |
| 输入 | `gen/plan.json`、`spec/profiles/<channel>.md`（人格 + few-shot）、`gen/facts.json` |
| 输出 | `gen/copy/<channel>.json`（结构化）+ `gen/copy/<channel>.md`（给人看的渲染版） |
| 实现 | 每渠道一次独立调用，`response_format=json_schema`，schema 见 §5.2 |
| 失败处理 | schema 校验失败 → 重试 1 次（带错误信息）；仍失败 → 该渠道标记 `blocked`，其余渠道继续，PR 里把失败渠道单独列出来。**一个渠道坏不阻塞另外七个** |

### L5 GATES

| gate | 拦什么 | 判定方式 | 失败后果 |
|---|---|---|---|
| `gate-facts` | 无源数字、未解析占位符、过期事实 | 数字白名单反查 + `stale_after` | block PR |
| `gate-banned` | CORE BRIEF §6.1 禁用词、AI 味结构 | 词表 + 结构启发式 | block PR |
| `gate-parity` | README 里的数字与 facts 不一致；中英文引用同一结论却引不同 fact | README 表格解析 vs facts | block PR |
| `gate-channel` | 超字数、超 thread 条数、超平台限制 | `twitter-text` 加权长度、每平台硬限制 | block PR |
| `gate-visual` | 空图、超大 GIF、缺图、图与数据不符 | 像素方差、帧数、体积、dpi | block PR（含 `[需实测]` 人工复核位） |

### L6 SHIP

| 项 | 内容 |
|---|---|
| 职责 | 把 `gen/` + `assets/` 的变更收成一个 PR |
| 输入 | 干净的 `gen/`、5 个 gate 的 JSON 结论 |
| 输出 | 一个 PR：分支 `marketing/<date>-<sha7>`，正文含 gate 结论表 + fact 引用清单 + 视觉复核页 |
| 实现 | `peter-evans/create-pull-request`（本轮抓取 latest 为 v8.1.3，pin 到 `@v8`） |
| 失败处理 | 已有同名分支 → 复用并 force-push（同一 run 内重试不该产生两个 PR）；PR 创建失败 → issue + exit 1 |

### L7 MEASURE

| 项 | 内容 |
|---|---|
| 职责 | 把「哪条赢了」写成下一轮的输入 |
| 输入 | X `GET /2/usage/tweets`（预算）、GitHub `/traffic/views|clones|popular/referrers`（需 push 权限）、HN Algolia（我们 URL 下的评论数）、UTM 命名规范 |
| 输出 | `spec/winners.json`（人 review 后 merge）、`gen/measure-<week>.md` |
| 实现 | CI 里只跑**免费且无需发布凭据**的部分（GitHub traffic + Algolia）；X 侧读数在本地 `make measure` 跑，token 永不出开发机 |
| 失败处理 | 任一数据源失败 → 该维度写 `unknown`，绝不填 0。0 和 unknown 在决策上是两件事 |

UTM 规范（唯一一处硬编码字符串，避免渠道间口径漂移）：

```
https://shift.dev/?utm_source={channel}&utm_medium=social&utm_campaign=cliff-d30&utm_content={hook_id}
```

---

## 3. 目录结构

```
shift/
├── src/                                  # 产品（TS，零运行时依赖）
├── experiments/
│   ├── cliff/raw/*.jsonl                 # 30 夜原始数据（只 append，不修改）
│   └── cliff/agg.json                    # DuckDB 聚合后的曲线点位
├── marketing/
│   ├── facts.db                          # L0：事实账本（提交，可 diff）
│   ├── pyproject.toml                    # uv 管理，pinned（见 §6）
│   ├── uv.lock
│   ├── spec/                             # ★ 唯一人工编辑区 ★
│   │   ├── brand.yaml                    # 名字/一句话/色彩/术语表（抄 CORE BRIEF §7）
│   │   ├── channels.yaml                 # 8 个渠道的硬限制（字数/条数/链接策略）
│   │   ├── routes.yaml                   # L2 路由表：impact → materials
│   │   ├── facts.manual.yaml             # 人工录入的外部事实（HN 统计等）
│   │   ├── allowlist.txt                 # 允许出现但不来自 facts 的数字（如 2026）
│   │   ├── banned.txt                    # 禁用词 + 结构启发式配置
│   │   ├── hooks.yaml                    # 钩子候选池，L7 用它加权抽取
│   │   ├── winners.json                  # L7 回写（人 review）
│   │   └── profiles/                     # 每渠道一份人格 + few-shot
│   │       ├── x-en-thread.md
│   │       ├── x-en-single.md
│   │       ├── x-daily.md
│   │       ├── readme.md
│   │       ├── release-notes.md
│   │       ├── hn.md                     # ★ 只生成候选标题，正文人手写（§9 F3）
│   │       ├── reddit.md
│   │       └── blog-zh.md
│   ├── templates/                        # Jinja2，只有结构没有观点
│   │   ├── x-thread.j2
│   │   ├── readme-cliff-table.j2
│   │   ├── readme-vs-table.j2
│   │   ├── release-notes.j2
│   │   └── report-box.j2
│   ├── scripts/                          # 见 §4
│   │   ├── collect-facts.py
│   │   ├── route.py
│   │   ├── render-all.py
│   │   ├── render-curve.py
│   │   ├── render-report.py
│   │   ├── render-gif.sh
│   │   ├── write-copy.py
│   │   ├── gate-facts.py
│   │   ├── gate-banned.py
│   │   ├── gate-parity.py
│   │   ├── gate-channel.py
│   │   ├── gate-visual.py
│   │   ├── open-pr.py
│   │   ├── budget-guard.py
│   │   ├── measure-github.py
│   │   └── notify.sh
│   ├── gen/                              # ★ 机器产物，禁止手改（CI 覆盖）★
│   │   ├── facts.json                    # facts.db 的确定性导出
│   │   ├── impact.json / plan.json
│   │   ├── copy/*.json  copy/*.md
│   │   ├── md/*.md                       # 表格片段
│   │   ├── img/cliff.png  cliff.svg  report.png
│   │   ├── visual-review.html            # PR 里人看的那一页
│   │   └── GATE-REPORT.md
│   ├── assets/                           # ★ 人批准过、被 README 引用的二进制 ★
│   │   ├── demo.gif                      # 由 render-gif 生成候选，人 copy 进来
│   │   ├── report.png
│   │   └── fonts/JetBrainsMono-Regular.ttf
│   └── .cache/                           # gitignore：hashes/spend/llm 原始响应
│       ├── hashes.json
│       ├── spend.json
│       └── llm/<sha>.json
├── .github/workflows/marketing.yml
└── README.md                             # 唯一引用 assets/ 的地方
```

三个目录的边界，一句话讲清：

- `spec/` 只有人能写，改它就是改策略
- `gen/` 只有机器能写，人改了会在下一次 run 被覆盖 → 所以 gate 里有一条 `gen-dirty` 检查（`git diff` 里出现 `gen/` 但本次 run 没有对应 plan 项 = 有人手改了）
- `assets/` 是「人批准」的二进制，`gen/img/` 是候选。**批准动作 = 一次 copy**，不做二次编辑（否则下次复现不出同一张图）

---

## 4. 关键脚本规格

### 4.1 `collect-facts.py`

| 项 | 内容 |
|---|---|
| 输入 | `.shift/sessions/*/worker.json`、`git log --numstat`、`experiments/cliff/agg.json`、`spec/facts.manual.yaml` |
| 输出 | `facts.db`（UPSERT）、`gen/facts.json`、`gen/facts.delta.json`（本轮变化） |
| 依赖 | 仅 stdlib（`sqlite3`, `json`, `subprocess`, `hashlib`） |
| 耗时 | ~8s（30 夜 × 8 worker 规模） |

核心逻辑：

```python
def fact_hash(fid, value, source_url, captured_at):
    return hashlib.sha256(f"{fid}\x1f{value}\x1f{source_url}\x1f{captured_at}".encode()).hexdigest()

def upsert(conn, f: dict):
    # 同一 fact 的 value 变了 → 新 hash，旧行进 history
    conn.execute("INSERT OR REPLACE INTO fact_history SELECT id,hash,value,captured_at FROM fact WHERE id=?", (f["id"],))
    conn.execute("""INSERT INTO fact(id,value,unit,kind,source_url,captured_at,hash,derived_from,stale_after)
                    VALUES(:id,:value,:unit,:kind,:source_url,:captured_at,:hash,:derived_from,:stale_after)
                    ON CONFLICT(id) DO UPDATE SET value=excluded.value, captured_at=excluded.captured_at, hash=excluded.hash""", f)
```

抽事实的四条路：

1. **state → 数字**：`worker.json` 的 `hourBuckets[]`（`hour/commits/reverts/edits/repeatedEdits`）按 hour 聚合，得 `cliff.merge_rate@h`、`cliff.revert_rate@h`；交叉点 → `cliff.crossover_hour`（`derived_from` 必填，指向参与计算的 fact id）
2. **git → 字符串**：`git log -1 --format=%H` → `repo.head_sha`；`git log --numstat` 汇总 → `repo.loc_added_30n`
3. **实验 → 表**：`agg.json` → `cliff.table`（kind=`table`，value 存 JSON 字符串）
4. **人工 → 外部事实**：`spec/facts.manual.yaml` 里每条必须带 `source_url`；没有就抛错并指出行号

### 4.2 `render-curve.py`

| 项 | 内容 |
|---|---|
| 输入 | `gen/facts.json`（`cliff.merge_rate@*` / `cliff.revert_rate@*` / `cliff.crossover_hour`） |
| 输出 | `gen/img/cliff.png`（200dpi, 1600×900）、`gen/img/cliff.svg`、`gen/img/cliff.sparkline.txt`（README 用 `▁▂▃▄▅▆▇█`） |
| 依赖 | matplotlib 3.11.2、numpy |
| 耗时 | ~3s |
| 失败处理 | 数据点数 < 3 → 不画线，出「数据不足」占位图并在 `GATE-REPORT.md` 标 `blocked: insufficient_data`；这是唯一允许出占位图的情形 |

反常识但必要：**坐标轴范围写死在代码里**（x: 0–16h, y: 0–1）。如果让它自适应，第 10 夜的图和第 30 夜的图就没法直接比较，而「你看，曲线真的弯了」正是这条曲线的全部说服力。

### 4.3 `render-report.py`

| 项 | 内容 |
|---|---|
| 输入 | 某一个真实 session 的 `worker.json` 集合 |
| 输出 | `gen/img/report.png`（1x/2x 两版）、`gen/md/report-box.txt` |
| 依赖 | Pillow 13.0.0、`assets/fonts/JetBrainsMono-Regular.ttf` |
| 耗时 | ~2s |

核心逻辑：先用 `templates/report-box.j2` 生成**纯文本**（CORE BRIEF §4.3 的框线格式），再用 Pillow 按固定 12px 网格把文本画到固定画布。框线字符 `┌─┬─┐` 必须用支持 box-drawing 的字体，否则会出现豆腐块 —— 这是 `gate-visual` 要拦的经典事故。

星级、`已辞退`、`建议` 三处文字**由数据确定性生成**：`stars = round(5 * merge_ok_rate)`，`已辞退` 触发条件 = `status == 'stray' or strayFiles.length > 0`。术语必须用 `spec/brand.yaml` 里的表（CORE BRIEF §7 禁止叫 kill/terminate）。

### 4.4 `render-gif.sh`

| 项 | 内容 |
|---|---|
| 输入 | `tapes/demo.tape`（vhs）、或 `casts/session.cast`（asciinema）、或 `web/landing.spec.ts`（Playwright） |
| 输出 | `gen/assets-candidate/demo.gif`（人 review 后 copy 到 `assets/demo.gif`） |
| 依赖 | vhs 0.12.1（需 `ttyd` + `ffmpeg`）、asciinema 3.2.1 + agg 1.9.0、playwright 1.65.1、ffmpeg |
| 耗时 | 40–90s（**不进 CI**，见 §6 决策） |

三条路各自的分工：

```bash
# 1) vhs —— 产品 demo（"演"的，可控、可复现）
vhs tapes/demo.tape        # tape 里 Output gen/assets-candidate/demo.gif

# 2) asciinema + agg —— 真实夜班日志回放（"真"的，30 夜数据的声音）
asciinema rec -c "shift logs worker-3" casts/session.cast
agg --speed 1.5 --idle-time-limit 2 \
    --theme github-dark --font-family "JetBrains Mono" \
    --font-dir marketing/assets/fonts \
    casts/session.cast gen/assets-candidate/log.gif

# 3) Playwright recordVideo —— 网页/landing 动效
#    video 默认按视口缩放到 800x800 内，context.close() 时才落盘
```

```ts
// web/landing.spec.ts —— 关键：close 前 video 不存在
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: 'gen/assets-candidate/web', size: { width: 1280, height: 720 } },
});
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/');
await page.waitForTimeout(2500);
await ctx.close();                       // 必须 await，否则 webm 是 0 字节
```

```bash
# webm → 高质量小 GIF（两遍调色板，这是唯一能压到 10MB 以下的可靠做法）
ffmpeg -y -i gen/assets-candidate/web/*.webm \
  -vf "fps=15,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle" \
  -loop 0 gen/assets-candidate/demo.gif
```

**为什么两个录屏工具都要**

vhs = 写死的剧本，每次字节一致，适合"这个命令长这样"；asciinema+agg = 录真跑过的会话，带着真实延迟和真实输出，适合"这是那一夜真的发生了什么"。用 vhs 演真实数据是造假，用 asciinema 演功能演示是自找难堪。

### 4.5 `write-copy.py`

| 项 | 内容 |
|---|---|
| 输入 | `gen/plan.json`、`gen/facts.json`、`spec/profiles/*.md`、`spec/winners.json` |
| 输出 | `gen/copy/<channel>.json` + `.md`、`.cache/llm/<sha>.json`（原始响应，便于复盘） |
| 依赖 | `openai`（走 OpenRouter 兼容端点）、`jsonschema`、`jinja2` |
| 耗时 | 全量 25s（8 渠道并发）、增量 4s（1 渠道） |

核心逻辑：

```python
def write_one(channel, facts, profile, budget):
    msgs = [
      {"role":"system", "content": profile.system},          # 人格 + 铁律 + 禁止事项
      {"role":"user",   "content": profile.few_shot_block},  # 3–6 条该渠道真实样例
      {"role":"user",   "content": jinja_env.get_template(profile.template).render(
            facts=facts.view(profile.cited_ids),             # 只给该渠道需要的 fact
            hook=pick_hook(channel, winners),                # 加权抽取，避免每周同一个开头
            schema=profile.schema_hint)},
    ]
    out = llm.chat(model=profile.model, messages=msgs,
                   response_format={"type":"json_schema","json_schema":profile.schema},
                   max_tokens=profile.max_tokens, temperature=profile.temperature)
    validate(out, profile.schema)          # 失败重试 1 次，仍失败 → blocked
    assert_no_literal_numbers(out)         # 兜底：JSON 里不允许出现裸数字（只能有 fact id）
    return out
```

`assert_no_literal_numbers` 是这条流水线最重要的一行代码：**LLM 输出的 JSON 里，数字字段必须为空**，数字由渲染阶段从 fact id 插值。这样即使模型想编也编不出来。

### 4.6 `gate-facts.py`

| 项 | 内容 |
|---|---|
| 输入 | `gen/copy/**`、`gen/md/**`、`gen/facts.json`、`spec/allowlist.txt` |
| 输出 | `gen/GATE-REPORT.md` 的 facts 段落 + 退出码 |
| 依赖 | 仅 stdlib |

核心逻辑（数字白名单反查，不是"检查有没有引用"）：

```python
SAFE = [
  r"https?://\S+",                    # URL
  r"\bv?\d+\.\d+\.\d+\b",             # 版本号
  r"\b20\d\d-\d\d-\d\d\b",            # 日期
  r"\b[0-9a-f]{7,40}\b",             # commit sha
  r"`[^`]+`",                         # 行内代码（命令本身由 fact 生成）
]
def find_bare_numbers(text):
    for pat in SAFE: text = re.sub(pat, " ", text)
    return re.findall(r"(?<![\w.])\d+(?:[.,]\d+)?", text)

allowed = {fmt(v) for v in facts.values()} | set(read_allowlist())
bad = [n for n in find_bare_numbers(render) if n not in allowed]
```

同时检查：

- `{{f:` 残留（渲染漏了）→ 直接 block
- `stale_after < now` 且该 fact 被引用 → block，理由写「需要人重跑实验/更新外部数据」
- `derived_from` 里有 fact 的 hash 变了但本 fact 未重算 → block（防止下游数字停留在旧上游）

### 4.7 `gate-banned.py`

| 项 | 内容 |
|---|---|
| 输入 | `gen/copy/**`、`spec/banned.txt` |
| 输出 | 同上 |

三层判定：

1. **词表**：CORE BRIEF §6.1 禁用词（`blazingly fast` / `seamless` / `next-generation` / `revolutionary` / `颠覆` / `王炸` / `封神`）+ 中文 AI 腔（`赋能` / `闭环` / `一站式` / `助力` / `绝了`）
2. **结构启发式**（AI 味真正的指纹不在词，在结构）：
   - 连续 3 段以同一个连接词开头
   - 破折号 `—`/`–` 密度 > 1/80 字（实测：HN 标题里含 `–` 是 **0.92× 负收益**，见 `docs/04-LAUNCH-COPY.md` §A0）
   - emoji 出现在正文而非结尾
   - 每条都以「完整句号句」结尾（人写 X 不会这样）
3. **自食其言检查**：`banned.txt` 里有一组 `[self-contradiction]` 规则，例如文案出现 `SWE-bench` 且出现 `我们提交` / `leaderboard` → block（CORE BRIEF §4.4 红线）

### 4.8 `open-pr.py`

| 项 | 内容 |
|---|---|
| 输入 | `gen/**`、`assets/**`、五个 gate 的 JSON |
| 输出 | PR（分支 `marketing/2026-12-06-a1b2c3d`）、`gen/visual-review.html` |
| 依赖 | `gh` CLI 或 create-pull-request action；`jinja2` |
| 耗时 | ~5s |

PR 正文模板（**人只看这一页**）：

```markdown
## marketing run 2026-12-06 (impact: cliff.data, readme.claims)

| gate | 结果 | 详情 |
|---|---|---|
| facts   | pass | 14 facts cited, 0 bare numbers |
| banned  | pass | — |
| parity  | pass | README 3 处数字与 facts 一致 |
| channel | pass | x-en-thread 7 posts, max 268/280 weighted |
| visual  | pass | cliff.png 1600×900, report.png 2x |

**改了什么**：cliff.png（曲线点位 +1 夜）、README 曲线表、x-daily 文案
**引用的 facts**：`cliff.crossover_hour`(3.5h) ← experiments/cliff/agg.json @ 2026-12-06
**要看图**：open `marketing/gen/visual-review.html`
**合并后你要做的**：① 发 X（见 gen/copy/x-daily.md）② 周五发 HN（正文自己写）
```

失败处理：分支已存在 → 复用；`gh` 403 → 打印所需权限（`contents:write`, `pull-requests:write`）并 exit 1；PR 正文超 65,535 字符 → 截断 + 附件。

---

## 5. LLM 调用设计

### 5.1 模型分工（价格为本轮 OpenRouter `/api/v1/models` 实抓，USD / 百万 token）

| 用途 | 模型 | 输入 | 输出 | 为什么 |
|---|---|---|---|---|
| L1 分类 | `openai/gpt-5-nano` | $0.05 | $0.40 | 只做「这段 commit message 属于哪个标签」，3k token 进 200 出，最便宜的够用档 |
| 文案（常规 7 渠道） | `anthropic/claude-haiku-5.5` | $0.10 | $0.50 | 中文短文案质量/价格比最好的档；8 渠道并发也只有几厘 |
| 文案（旗舰 thread） | `anthropic/claude-sonnet-4.6` | $3.00 | $15.00 | 全项目只有这一条 thread 决定第一印象，值得贵 20 倍 |
| 备选（中文长文） | `deepseek/deepseek-chat-v3.1` | $0.25 | $0.95 | 中文语感好，价格低；仅在 haiku 出稿被 gate 打回 2 次时升级尝试 |

不用的：`gemini-2.5-flash-lite`（$0.10/$0.40，价格与 haiku 同档但中文短句偏"说明书腔"）、`gpt-5.6-luna-pro`（$0.20/$1.20，中档但无明显优势）。

### 5.2 每渠道一个 profile + JSON schema

ProFile 结构（`spec/profiles/x-en-thread.md` 为例）：

```markdown
## voice
person: we            # 英文用 we，中文用我（CORE BRIEF §6.1）
max_sentence_words: 14
requires: one concrete number per post, via {{f:...}} only
forbids: em-dash chains, emoji in body, "excited to announce"

## few_shot
（3–6 条该渠道真实高表现帖，逐字给出，含作者、指标）

## output schema
{"type":"object","required":["posts","hook_fact_ids","cta_fact_id"],
 "properties":{
   "posts":{"type":"array","minItems":5,"maxItems":10,
     "items":{"type":"object","required":["i","text","fact_ids"],
       "properties":{"i":{"type":"integer"},"text":{"type":"string","maxLength":400},
                     "fact_ids":{"type":"array","items":{"type":"string"}}}}},
   "hook_fact_ids":{"type":"array","minItems":1},
   "cta_fact_id":{"type":"string"}},
 "additionalProperties":false}
```

八渠道的 schema 差异点：

| channel | 差异 |
|---|---|
| `x-en-thread` | 5–10 posts，post 1 必须含 `cliff.*` fact，最后一条不含链接（见 §9 F2） |
| `x-en-single` | `maxLength: 300`，schema 里只有一个 `text` 字段，逼它做单点 |
| `x-daily` | 必须含 `night_index`（1–30）与 `delta_fact_ids`，模板结构锁死，只换内容 |
| `readme` | 只产出表格**行**（`string[]`），不产出整表；整表由 Jinja 组装 |
| `release-notes` | `sections: [{kind: added|changed|fixed, items: string[]}]`，每条 item 必须带 fact id |
| `hn` | **只出标题候选 5 条**，`maxLength: 80`，且 `additionalProperties:false` —— 正文不由 LLM 产出（§9 F3） |
| `reddit` | 三个 sub 三份，`rules_ack` 字段必填（复述该 sub 的 self-promo 规则），否则 schema 不过 |
| `blog-zh` | 长文，`sections` 带 `h2`，允许 800–1500 字，唯一允许使用形容词的渠道 |

### 5.3 怎么避免「八个渠道同一腔调」

四个机械手段，全部可 gate：

1. **每渠道独立 few-shot**（不是共享一份）。few-shot 决定腔调的作用远大于 system prompt。
2. **首句禁同**：`gate-channel` 计算八渠道 opener 前 4 个词的两两 Levenshtein 相似度，> 0.5 即 block。同一句「We ran 8 agents for 30 nights」不许出现在两个渠道。
3. **音色指纹距离**：对每渠道产物算三个统计量（平均句长、句长方差、功能词 top-3 占比），任意两渠道的三维向量余弦相似度 > 0.9 → block。这是把"读起来一样"变成一个数字。
4. **视角强制不同**：`spec/profiles` 里每渠道写死 `entry_point`，分别是 `data` / `fear` / `mechanism` / `comparison` / `confession` / `instruction`。同一件事从六个入口进，天然不同腔。

### 5.4 成本估算

| 场景 | 计算 | 成本 |
|---|---|---|
| 增量（1 渠道，日更） | 分类 3k×0.05/1e6 + 200×0.4/1e6；文案 1.2k×0.10/1e6 + 600×0.50/1e6 | **$0.0007** |
| 全量（8 渠道） | 分类 + 7×haiku(1.2k/700) + 1×sonnet(3k/1.5k) | **$0.036** |
| 全量最坏（两次重试） | ×2.5 | $0.09 |
| 硬预算 | `PIPELINE_BUDGET_USD=0.20`，超了 `budget-guard` 先 exit 1 | 上限 $0.20 |

月 LLM：4 次全量 $0.144 + 26 次增量 $0.018 + 30% 重试 ≈ **$0.25**。

---

## 6. CI 配置

### 6.1 三个环境决策（先讲清楚，再看 YAML）

1. **GIF 不进 CI**。`vhs` 需要一个真正的 PTY + 字体渲染，容器里跑出来的帧经常是空的；而 GIF 是**一次性资产**（月度更新），不是每次 push 都要重生成的产物。所以 `render-gif` 走本地 `make gif`，人把结果 copy 进 `assets/`。CI 只做文本 + 静态图 —— 这条决定把 CI 的失败面砍掉一半。
2. **CI 里没有发布凭据**。只有 `OPENROUTER_API_KEY` 和 `GITHUB_TOKEN`。X/Reddit/B站 token 一个都不在仓库里，pipeline 也从不发请求。所以「密钥泄露导致乱发帖」这个失败模式在架构上不存在。
3. **容器 pin 到 digest**。示例里写 tag，生产环境必须换成 `@sha256:<digest>`（`docker buildx imagetools inspect <image>` 取）。

### 6.2 免费额度（本轮实抓）

- 公共仓库的 standard GitHub-hosted runner **免费**（`docs.github.com` billing 页原话：standard runners in public repositories 免费）
- 私有仓库：GitHub Free 每月含 **$12 计算额度**，标准 Linux runner **$0.006/分钟**（即约 2,000 分钟）
- `schedule`：最短间隔 **5 分钟**；默认 UTC，支持 `timezone:`（IANA）；**公共仓库连续 60 天无活动会自动禁用**；整点高负载时可能延迟甚至丢弃排队 job
- 缓存：每仓库 **10 GB**；artifact 存储 Free 档 **500 MB**

shift 是 MIT 公共仓库 → Actions 成本 **$0**。

### 6.3 `.github/workflows/marketing.yml`

```yaml
name: marketing

on:
  push:
    branches: [main]
    paths:
      - 'marketing/spec/**'
      - 'experiments/cliff/**'
      - 'src/core/**'
      - 'README.md'
  schedule:
    # 避开整点：高负载时整点 job 会被延迟甚至丢弃
    - cron: '17 1 * * *'
      timezone: 'Asia/Shanghai'
  workflow_dispatch:
    inputs:
      full:
        description: 'ignore content_hash, rebuild every material'
        type: boolean
        default: false
  release:
    types: [published]

permissions:
  contents: write
  pull-requests: write
  issues: write

concurrency:
  group: marketing-${{ github.ref }}
  cancel-in-progress: false        # 排队而不是取消：取消会留下半成品 gen/

env:
  PIPELINE_BUDGET_USD: '0.20'
  PYTHONUNBUFFERED: '1'
  MPLBACKEND: 'Agg'
  TZ: 'UTC'

jobs:
  build:
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    container:
      # 生产：换成 @sha256:<digest>
      image: ghcr.io/astral-sh/uv:python3.12-bookworm-slim
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0          # collect-facts 要 git log

      - name: system deps
        run: |
          apt-get update
          apt-get install -y --no-install-recommends \
            fonts-jetbrains-mono ffmpeg jq ca-certificates

      - uses: astral-sh/setup-uv@v10
        with:
          enable-cache: true
          cache-dependency-glob: marketing/uv.lock

      - name: sync
        run: uv sync --frozen --project marketing

      - name: budget guard (pre)
        run: uv run --project marketing python marketing/scripts/budget-guard.py --estimate 0.20

      - name: L0 collect facts
        run: uv run --project marketing python marketing/scripts/collect-facts.py

      - name: L1+L2 classify / route
        env:
          OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
          FULL: ${{ inputs.full }}
        run: uv run --project marketing python marketing/scripts/route.py

      - name: L3 render
        run: uv run --project marketing python marketing/scripts/render-all.py

      - name: L4 write copy
        env:
          OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
        run: uv run --project marketing python marketing/scripts/write-copy.py

      - name: L5 gates
        run: |
          set -o pipefail
          for g in facts banned parity channel visual; do
            echo "::group::gate-$g"
            uv run --project marketing python marketing/scripts/gate-$g.py | tee -a gen/gates-$g.log
            echo "::endgroup::"
          done

      - name: budget guard (commit ledger)
        if: always()
        run: uv run --project marketing python marketing/scripts/budget-guard.py --commit

      - name: L6 open PR
        run: uv run --project marketing python marketing/scripts/open-pr.py

      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: gen-${{ github.run_id }}
          path: marketing/gen
          retention-days: 7

      - name: notify on failure
        if: failure()
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: bash marketing/scripts/notify.sh

  # 独立 job：只在 schedule 跑，专门抓"事实过期"和"pipeline 已静默"
  drift:
    if: github.event_name == 'schedule'
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v7
      - name: stale facts
        run: uv run --project marketing python marketing/scripts/gate-facts.py --strict-stale
      - name: watchdog
        if: failure()
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: bash marketing/scripts/notify.sh --label needs-human --title "fact drift"
```

`notify.sh` 的核心（去重是重点，否则一天 3 次失败会开 3 个 issue）：

```bash
#!/usr/bin/env bash
set -euo pipefail
LABEL="pipeline-failure"
EXIST=$(gh issue list --label "$LABEL" --state open --json number --jq '.[0].number' || true)
BODY=$(printf 'run: %s\ncommit: %s\nbudget spent: %s\n\n%s' \
  "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" \
  "$GITHUB_SHA" "$(cat marketing/.cache/spend.json | jq -r .month_usd)" \
  "$(tail -40 marketing/gen/GATE-REPORT.md 2>/dev/null || echo 'no gate report')")
if [ -n "${EXIST:-}" ]; then
  gh issue comment "$EXIST" --body "$BODY"
else
  gh issue create --title "[pipeline] marketing failed $(date -u +%FT%TZ)" \
    --label "$LABEL" --body "$BODY"
fi
```

---

## 7. 成本与时间预算

### 7.1 单次运行（全量，实测口径）

| 环节 | 耗时 | 花费 | 说明 |
|---|---|---|---|
| checkout + apt + uv sync | 25s | $0 | 有 cache 时 12s |
| L0 collect-facts | 8s | $0 | 纯本地 |
| L1 classify | 1s | $0.0002 | 命中规则时 $0 |
| L2 route | <1s | $0 | 查表 |
| L3 render（curve + report + tables） | 12s | $0 | matplotlib + Pillow |
| L4 write-copy（8 渠道并发） | 25s | $0.036 | sonnet 只跑旗舰 thread |
| L5 五个 gate | 5s | $0 | 纯本地 |
| L6 open-pr | 5s | $0 | |
| **合计** | **~56s（墙钟）/ CI 计费 ~75s** | **$0.036** | 目标 <60s 达成 |

增量（1 渠道）：12s / $0.0007。

### 7.2 月度

| 项 | 频率 | 单价 | 月成本 |
|---|---|---|---|
| 全量 pipeline | 4 次/月（每周一次 spec 改动） | $0.036 | $0.14 |
| 增量 pipeline | 26 次/月（日更 x-daily） | $0.0007 | $0.02 |
| LLM 重试冗余（+30%） | — | — | $0.05 |
| **LLM 小计** | | | **$0.21** |
| X `POST /2/tweets` 无链接 | 54 条/月（26 日更 + 4 thread×7） | $0.015 | $0.81 |
| X `POST /2/tweets` 含链接 | 4 条/月（每周一条带 URL） | $0.200 | $0.80 |
| X 读取（Owned Reads 监控） | ~200 resource/月 | $0.001/resource | $0.20 |
| 字体/资产 | 一次性 | $0 | $0.00 |
| 域名 `shift.dev` | 年付摊销 | ~$12/年 | $1.00 |
| **合计** | | | **≈ $3.0** |

可选加项（按需）：

| 加什么 | 价格 | 触发条件 |
|---|---|---|
| Buffer Essentials | $5/月/渠道（$60/年） | 想在 X 之外同时排 LinkedIn/Bluesky 且不想自己写 API |
| Typefully | `[需核实]`（定价页客户端渲染，抓不到数字） | 若 §9 F1 的 summon 限制让自建 thread 不可行，用它的官方通道发 thread |
| X 预算缓冲（`auto-recharge` 上限） | 建议设 $10/月 | 防止 4 条带链接的帖子变成 40 条 |

### 7.3 人的时间

| 事 | 频率 | 时长 | 月合计 |
|---|---|---|---|
| 审 marketing PR | 每周 1 次 | 15 min | 60 min |
| 发 X + 发 HN（人手发） | 按发布节奏 | 10 min/次 | ~40 min |
| 回评论 | 发布后 48h | 15 min/天 × 集中几天 | ~60 min |
| **合计** | | | **≈ 2.7 小时/月（9 分钟/天）** |

远低于「每天 30 分钟」的约束 —— 因为闸门只有一个。

---

## 8. 人工介入点

**必须人做的 3 件事**（其余全自动）：

1. **审 PR 并 merge**。看 `gen/visual-review.html` + gate 结论 + fact 引用清单。这是唯一闸门。判断标准只有一条：**这个数字我敢在被人截图质询时拿出来吗**。不敢 → 不 merge，去改 fact 或改实验。
2. **发 X / 发 HN**。不是"建议人发"，是**技术上不自动**：
   - HN 指南原话（2026-06 抓取）："Please don't put generated text in HN posts. Write your text yourself" 与 "For the same reason, please don't automate posting"。所以 HN 的标题、正文、首评全部人手写，pipeline 只提供**标题候选 + 数据清单**。
   - X 侧：thread 的 summon 限制状态未知（§9 F1），且首条带链接要花 $0.20，人工发一次的成本是 0 且能临场改一个字。
3. **回评论**。这是唯一能把曝光换成信任的动作，也是最不适合自动化的（HN 对生成文本的态度同上；Reddit 的 self-promo 自动检测会把模板化回复算成 spam）。

**明确不做的 3 件事**（自动做了反而更差）：

- 自动回复任何评论 / 自动 DM
- 自动提交到 Product Hunt、V2EX、即刻（这些地方对"批处理投放"的识别极快）
- 自动 follow / 自动点like 换关注

**每周 30 分钟的标准动作**：`merge PR` → `copy gen/copy/x-daily.md 到 X` → `看 gen/measure-*.md 里上周哪条赢了` → 如果赢了的是钩子型，把它写进 `spec/hooks.yaml` 加权。

---

## 9. 失败模式与对策

| # | 症状 | 检测方式 | 自动对策 | 人工对策 |
|---|---|---|---|---|
| **F1** | 自建 thread 的第 2 条起被拒（403/`code: 88` 或语义错误） | `make x-probe`：发一条只有 2 条回复的测试 thread | 自动降级：`spec/channels.yaml` 里 `x.thread_mode` 从 `api-chain` 切 `typefully` 或 `single-long` | **上线前必做 15 分钟实测**：用测试号 `POST /2/tweets` 发 A，再 `in_reply_to_tweet_id=A` 发 B。X 在 2026-02-23 起限制「程序化回复需原作者 summon」，自己回复自己是否豁免 `[需实测]` |
| **F2** | 账单突然 $10+，但帖子数没变 | `budget-guard` 的 `spend.json` 日环比 > 3× | 立刻把 `x.link_policy` 切成 `bio-only`，并停掉所有含 URL 的排期 | 记住这条价差：X 的 `Post: Create` **$0.015**，`Post: Create (with URL)` **$0.20**（13.3×）。链接只放最后一条或放 bio |
| **F3** | HN 帖子被 flag 到死 / 账号被限 | Algolia 查该 `objectID` 的 `points` 与 `num_comments`，1 小时内 points ≤ 1 且 comments = 0 | 停止一切 HN 相关产物生成，把 `hn` 渠道标 `frozen` | 承认这条渠道是低概率的（CORE BRIEF §4：Show HN 中位数约 3 分）。**不要重发**（指南明令 "don't delete and repost"）；等下一个真实的里程碑 |
| **F4** | 数字对但结论错（最危险） | gate-parity 只比数字，比不了语义。用 `gate-facts --semantic` 检查「引用的 fact 组合是否与 `spec/claims.yaml` 里登记的结论一致」 | block PR，标 `needs-human:claim` | 人读一遍 PR 正文的「引用的 facts」清单，问自己：这几个数**真的支持**这句话吗 |
| **F5** | 三周没有任何 PR，也没报错 | 独立 `watchdog` job：若 `git log --since=10.days -- marketing/` 为空 → 失败 | 开 issue + 注释说明「可能是 schedule 被禁用」 | 检查 Settings → Actions：公共仓库 60 天无活动会自动禁用；点一次 re-enable |
| **F6** | `report.png` 全是豆腐块 / 空白 | gate-visual：非空白像素方差 < 阈值；检测框线字符渲染宽高比异常 | 用 `assets/fonts` 内置字体重渲染；仍失败 → 出文本版并 block 图片 | 本地跑一次 `render-report.py` 看实际输出，通常是把 `font_path` 指向了系统中文字体 |
| **F7** | `demo.gif` > 10MB，README 加载卡死 | gate-visual：`os.path.getsize > 10*1024*1024` | 自动重编码：fps 15→12、宽 960→800、`max_colors` 128→96 | 手动决定砍时长还是砍分辨率；README 里的 GIF 建议 ≤ 5MB |
| **F8** | 八个渠道读起来像同一个人 | gate-channel：opener 相似度 + 音色指纹余弦距离 | block，并自动重跑失败渠道（换 `entry_point`，temperature +0.2） | 如果重跑两次还是一样，是 few-shot 抄了同一批帖子 —— 去 `spec/profiles/` 换素材 |
| **F9** | 两个 run 同时改 `gen/`，PR 互相覆盖 | `concurrency` 已串行；额外检查 `gen/` 是否被非本次 plan 的项修改 | 后者等前者；若检测到手改 `gen/` → block 并指出文件 | 永远不手改 `gen/`。要改就改 `spec/` 或 `templates/` |
| **F10** | fact 的 `source_url` 404 / 数字过期 | `gate-facts --strict-stale`（drift job，每日） | 标 `stale`，相关物料全部 block | 重跑实验或删掉该 fact。**过期事实比没有事实更贵** |
| **F11** | 从 fork 的 PR 里偷 token | 只用 `pull_request` + `permissions:` 最小集，本 workflow 不接受 PR 触发 | — | 永远不要在 workflow 里用 `pull_request_target` 跑不可信代码 |
| **F12** | 仓库转私有后 Actions 开始花钱 | `usage` 页月环比 | 私有化前把 `schedule` 频率从每日降到每周 | 私有仓库 Free 档只有 **$12/月** 计算额度（约 2,000 分钟 @ $0.006/min） |

---

## 10. 从零搭建的顺序

原则：**先有能被审计的数字，再有能发出去的话**。顺序反了，你会先得到一堆漂亮但追不回来源的文案，然后被迫在发布前手工核对每一个数 —— 那等于把 pipeline 变成负担。

### 第 1 周：L0 + L3（一个渲染器）+ gate-facts —— 「能画出来且敢署名」

| 做什么 | 验收 |
|---|---|
| `facts.db` schema + `collect-facts.py` | 能从一个真实 session 抽出 ≥ 20 条 fact，每条都有 `source_url` |
| `render-curve.py` | 一张 1600×900 的 PNG + 一张 README 用的表格片段 |
| `render-report.py` | 一张员工报告图，星级/`已辞退` 由数据决定 |
| `gate-facts.py`（数字白名单反查） | 故意在模板里写 `4.2h` → 必须被拦 |

产物：一个只含「一张图 + 一张表」的 PR。**这张图就是整个项目的可信度底座**，它必须先存在。

### 第 2 周：L1 + L2 + L4（2 渠道）+ 剩下 4 个 gate + L6 —— 「机器能自己开 PR」

| 做什么 | 验收 |
|---|---|
| `routes.yaml` + `route.py` | 改一个 `src/core/*.ts` → plan 里出现预期物料 |
| `write-copy.py` + `x-en-thread` / `release-notes` 两个 profile | 两份 JSON 过 schema，且 `assert_no_literal_numbers` 通过 |
| `gate-banned` / `gate-parity` / `gate-channel` / `gate-visual` | 每个 gate 各有 1 个故意失败的测试用例 |
| `open-pr.py` + `notify.sh` | 断网跑一次，issue 必须被创建 |

产物：`marketing.yml` 上线，每天 01:17 自己跑，PR 自己开。

### 第 3 周：L7 + 其余 6 渠道 + GIF（本地）

| 做什么 | 验收 |
|---|---|
| `measure-github.py`（traffic API）+ Algolia 监控 | `gen/measure-<week>.md` 有数；失败时该维度写 `unknown` |
| `winners.json` 回流 `hooks.yaml` | 连续两周，hook 抽取分布确实变了 |
| 余下 6 个 profile（含 `hn` 只出标题） | 八渠道 opener 相似度检查通过 |
| `render-gif.sh`（本地 `make gif`） | `demo.gif` ≤ 5MB；`assets/` 里由人 copy |
| F1 的 15 分钟实测 | 结论写进 `spec/channels.yaml` 的注释 |

### 顺序反了会怎样（三条，都是真实会发生的）

1. **先做 L4（写文案）再做 L0**：你会得到一整套语气完美、数字来源是"我记得是 3.5"的文案。第一次被人问「3.5 怎么来的」就答不出，然后你必须手工重做全部。CORE BRIEF 的护栏（§8 数字必须真测）会因为工程顺序而被绕过 —— 这是纪律问题里最常见的一种。
2. **先做 L6（自动发帖）再做 L5（门禁）**：所有失败都会以"已经发出去了"的形式暴露，包括 F2（$0.20 链接税）和 F8（八渠道同腔）。发出去的东西删不掉，删了要重发又撞上 HN 的 "don't delete and repost" 和 X 的 summon 限制。
3. **先做 L7（测量）再做 L1/L2**：你会精确地测量一个没人看的东西。测量层的价值完全依赖"有东西被稳定产出"，没有产出时它只是在制造 dashboard 幻觉。

---

## 附录 A：工具调研结论（本轮实抓，附日期）

### A.1 X / Twitter API

| 项 | 结论 |
|---|---|
| 定价模型 | **已从订阅制改为 pay-per-usage（信用点制）**，2026-02-06 正式上线（`docs.x.com/changelog`） |
| Legacy Free 档 | 已终止；"recently active Legacy Free tier users receive a one-time $10 voucher" |
| Basic / Pro | changelog 2026-02-06 明确 "Basic and Pro plans remain available"；但当前文档只展示 pay-per-use 与 Enterprise 单价，**两档现价抓不到** `[需核实]` |
| 发帖单价 | `Post: Create` **$0.015/请求**；`Post: Create (with URL)` **$0.200/请求**；`Post: Create (summoned)` **$0.010/请求** |
| 读取单价 | Posts: Read $0.005/resource；Owned Reads（自己的数据）$0.001/resource；月上限 300 万 Post reads |
| 发帖 rate limit | `POST /2/tweets`：**10,000 / 24h（per app）**，**100 / 15min（per user）** |
| 能否程序化发 thread | 能：逐条 `POST /2/tweets` 带 `reply.in_reply_to_tweet_id` 串联。**但 2026-02-23 起**「程序化回复仅在原作者 summon（@提及或引用）该账号时允许」，自助档生效，Enterprise 不受影响。自建 thread 是否豁免 `[需实测]` |
| 字符计数 | 280 weighted；CJK **算 2**（中文上限 140 字）；URL 一律按 **23 字符**计；官方库 `twitter-text`（JS `parseTweet` / Py `parse_text`） |
| 免费额度 | 首次绑卡购买得 $20；首次 auto-recharge 匹配最高 $50；合计最高 **$70** |
| 其他限制 | 资源在 **24h UTC 窗口**内去重；auto-recharge **5 分钟**冷却；`GET /2/usage/tweets` 可做预算监控 |

**为什么直连 X API，不用 Typefully 做主通道**：pay-per-use 之后，54 条/月只要 $0.81，没有任何订阅门槛；而 Typefully/Buffer 都会在中间多一层"它们自己的 app"的限流与故障（Typefully 官方指南原话也是"不要用它做非个人用途的自动化"）。Typefully 保留为 F1 的降级方案。

### A.2 排期工具

| 工具 | API | 价格 | 决策 |
|---|---|---|---|
| **Typefully** | 有。REST API **v2（2025-12 发布）**，`Authorization: Bearer <API_KEY>`，支持 X/LinkedIn/Threads/Bluesky/Mastodon、drafts、media、webhooks | 定价页客户端渲染 `[需核实]` | 仅作 F1 降级 |
| **Hypefury** | 无公开 API 文档 `[需核实]` | Flexible **$6/月/平台**；Creator **$19/月**（年付 $190）；Pro **$39/月**（年付 $390） | 不选：无 API，价格是 Buffer 的 1.2–1.8 倍 |
| **Buffer** | 有。`developers.buffer.com`，REST + GraphQL 双轨，含 **Create Threaded Post** 端点 | Free **$0**（3 渠道，每渠道 10 条待发）；Essentials **$5/月/渠道**（年付 $60）；Team **$10/月/渠道** | 若要多平台排期就选它：免费档足够验证，$5 是最便宜的付费入口；API 限流数字抓不到 `[需核实]` |

**为什么主通道不用排期工具**：它们的 API 限流是黑盒（Buffer 的限流页要登录才看），而排期工具一旦限流，你会以为"内容发不出去"而不是"工具限流"。直连 X API 的限流是公开数字（10,000/24h），可预算、可断言。

### A.3 Hacker News

| 项 | 结论 |
|---|---|
| 发帖 API | **没有**。官方 Firebase API（`hacker-news.firebaseio.com/v0/`）是只读的，README 明确 "There is currently no rate limit"（读侧） |
| 社区对自动化的态度 | **明文禁止**。指南（`news.ycombinator.com/newsguidelines.html`，2026-06 抓取）："Please don't put generated text in HN posts. Write your text yourself"；"For the same reason, please don't automate posting"；另有 "Please don't use HN primarily for promotion"、"Don't solicit upvotes, comments, or submissions"、"Please don't delete and repost" |
| Algolia API | **可用于监控**。`https://hn.algolia.com/api/v1/search?query=...&tags=story` 返回 JSON（本轮实测通），Hits 里含 `objectID` / `points` / `num_comments` / `created_at` |
| 决策 | HN 的**所有文字人手写**。pipeline 只产出：① 5 条标题候选（≤80 字符）② 一张"可用数字清单"（每条带 source_url）③ 发布后 6h/24h 的 Algolia 读数 |

### A.4 Reddit

| 项 | 结论 |
|---|---|
| 定价 | 2023 年 API 变更后的公开口径为 **$0.24 / 1,000 calls**（12,000 calls/min 起，约 $12/月）；2025 起由 **Responsible Builder Policy** 管辖免费/非商业用途。**当前定价页对无登录抓取返回 403，具体数字 `[需核实]`** |
| PRAW | 仍可用，当前文档版本 **8.0.3**。特性：自动遵循 `X-Ratelimit-*` 响应头；`ratelimit_seconds` 默认 5s，Reddit 要求等待 ≤ 该值时自动 sleep 重试，否则抛 `RedditAPIException`；文档明言"还有其他未知限流" |
| self-promotion 自动检测 | 平台侧有自动判定：① 账号 karma 门槛（`r/ClaudeAI` 要求 >100）② 单账号 24h 内跨多个 sub 连发同一链接 ③ 链接占比过高。具体阈值不公开 `[需核实]` |
| 决策 | Reddit **只做草稿 + 人工发**，且三个 sub 分 D+1 / D+3 / D+7 发（CORE BRIEF 渠道表已如此规定）。pipeline 产出三份不同文案 + 各自 `rules_ack` |

### A.5 B 站 / biliup

| 项 | 结论 |
|---|---|
| 项目现状 | **已重写为 Rust workspace**（`crates/biliup` = 直播解析 + **B 站投稿与凭据管理**；`crates/biliup-cli` = 命令行 + REST API + WebUI 托管） |
| 版本 | PyPI `biliup` **1.3.6**（同时 GitHub latest tag = v1.3.6） |
| 命令行投稿 | 有：`biliup-cli` 提供 CLI 与 REST API；Python 侧 `stream_gears`（`maturin develop -m crates/stream-gears/Cargo.toml`）暴露上传/直链/登录 API |
| Agent 集成 | README 明示支持 `npx skills add biliup/biliup`（"让你的 Agent 成为 up 主"） |
| cookie 有效期 | `[需实测]`。`SESSDATA` 的实际有效期取决于登录方式与风控，官方未给数字；**必须做的对策**：投稿前先用一次 `nav` 接口探测登录态，失效即失败并通知，不做"默认还有效"的假设 |
| 决策 | B 站排在 D+7 之后，且**只在 42 秒主片做完之后**。pipeline 只负责生成投稿元信息（标题/简介/tag/封面），投稿动作由人在 WebUI 点一次 |

**为什么不用 bilibili 官方开放平台**：需要企业资质与审核，一个人的 MIT 项目拿不到；biliup 是同类里唯一还在活跃维护且提供 CLI/API 的。

### A.6 GitHub Actions

| 项 | 结论 |
|---|---|
| 定时 | `schedule` 支持 POSIX cron；**最短间隔 5 分钟**；默认 UTC，可加 `timezone: 'Asia/Shanghai'`；**只在默认分支最新 commit 上跑**；整点高负载会延迟甚至丢弃排队 job |
| 提交 PR | 可以。`permissions: pull-requests: write` + `create-pull-request`（latest v8.1.3，pin `@v8`）或 `gh pr create` |
| 免费额度 | **公共仓库的 standard runner 完全免费**（这是 shift 的实际情况 → Actions 成本 $0）。私有仓库：GitHub Free 含 **$12/月**计算额度，标准 Linux runner **$0.006/分钟**；缓存 **10GB/仓库**；artifact 存储 Free 档 **500MB** |
| 隐藏坑 | **公共仓库 60 天无活动 → 定时 workflow 自动禁用**。必须配 watchdog（§9 F5） |
| 版本 pin | `actions/checkout@v7`（latest 7.0.1）、`astral-sh/setup-uv@v10`（latest 10.4.0）、`softprops/action-gh-release@v3`（latest 3.0.5） |

### A.7 终端录屏

| 工具 | 现状 | 用法要点 | 决策 |
|---|---|---|---|
| **vhs** | **0.12.1**。Go 写的，`brew install vhs` / `scoop install vhs` / `docker run ghcr.io/charmbracelet/vhs` / `go install`；**依赖 `ttyd` 与 `ffmpeg` 在 PATH 上** | `.tape` 是命令脚本：`Output demo.gif`、`Set FontSize/Width/Height`、`Type "..."`、`Enter`、`Sleep 500ms`。整段就是一个可版本化的渲染程序 | 选它做产品功能演示：可复现、字节稳定、能 diff |
| **asciinema + agg** | asciinema **3.2.1**，agg **1.9.0** | `asciinema rec -c "<cmd>" out.cast` → `agg out.cast out.gif`。agg 支持 asciicast v1/v2/v3、10+ 内置主题、`--font-dir`、`--speed`、`--idle-time-limit`、`--font-family`，用 gifski 编码（帧时序准确） | 选它做真实日志回放：录的必须是真的 |
| 对比 | vhs = 「演的」；asciinema = 「录的」 | 两个都需要，用错场景等于造假 | — |

### A.8 网页录屏

| 项 | 结论 |
|---|---|
| Playwright 版本 | npm `playwright` **1.65.1** |
| `recordVideo` | `browser.newContext({ recordVideo: { dir, size: {width, height} } })`；**视频只在 `context.close()`（或 `page.close()`）后落盘**；视频尺寸默认按视口缩放到 800×800 内，左上角放置；可在 config 里加 `show: { actions: {...}, test: {...} }` 做动作高亮 |
| 取文件 | `const path = await page.video().path()`（close 之后才有效） |
| ffmpeg 转 GIF（两遍调色板） | `-vf "fps=15,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle" -loop 0 out.gif`。`palettegen` / `paletteuse` 均为 ffmpeg 内置滤镜（本轮在 ffmpeg-filters 文档中确认存在） |
| 体积控制 | GitHub README 的 GIF 建议 ≤5MB；先降 `fps`（15→12），再降宽（960→800），最后才降 `max_colors` —— 顺序反了会出现色带 |

### A.9 图片 / 图表

| 方案 | 版本 | 评价 |
|---|---|---|
| **matplotlib（Python）** | **3.11.2** | 选它：`MPLBACKEND=Agg` 完全无 GUI；`savefig(dpi=200)` 出 PNG，同参数字节稳定；能同时出 SVG 给网页用 |
| Pillow（Python） | **13.0.0** | 选它渲染员工报告图：文本 + 框线，不需要浏览器，像素级可控 |
| Chart.js / D3（Node） | — | 不选：要浏览器才能出像素，于是又回到"截图不可复现" |
| Vega-Lite | — | 不选：值域/刻度由 schema 推断，跨夜不可比 |

关键工程约束：**图和数必须同源**。`render-curve.py` 读的 `facts.json` 与 `gate-facts.py` 校验的 `facts.json` 是同一个文件 —— 这保证"图上的 3.5"和"文案里的 3.5"不可能是两个数。

### A.10 数据存储

| 方案 | 适合 | 不适合 | 本项目结论 |
|---|---|---|---|
| **SQLite** | 单文件、有 schema 与约束、单写者、Python/Node 都自带驱动 | 高并发写、跨机共享 | **选它做 fact store**：10k 行、`UNIQUE(id)` 挡重复、`.dump` 可 diff、0 依赖 |
| JSON | 配置、小型状态、给前端/LLM 直接读 | 4 位数以上记录、需要唯一约束、多人/多 workflow 同时写（合并冲突不可检出） | 只用作 **导出格式**（`gen/facts.json`）与配置（`spec/*.yaml` 的等价物） |
| DuckDB | 列存 OLAP：扫 parquet/CSV 算分位数、窗口函数、240×N 行实验明细 | 当作应用账本（单写者 + 整文件语义 + 多 30MB 二进制） | **用于 `experiments/` 的分析侧**：`read_parquet` 算曲线点位，结果写回 fact 表。版本 2.0.1 |

一句话总结三者关系：**事实存 SQLite，事实的分发格式是 JSON，实验明细的分析引擎是 DuckDB**。

---

## 附录 B：本文所有 `[需核实]` / `[需实测]` 清单

| 标号 | 待核实项 | 怎么验 | 影响 |
|---|---|---|---|
| 1 | X Basic（$200/mo?）/ Pro（$5,000/mo?）现价 | 登录 `console.x.com` 看 plan 页 | 若 pay-per-use 涨价才需要 |
| 2 | 自建 thread 是否触发 X 的 summon 限制 | 15 分钟双帖实测（§9 F1） | **高**：决定 thread 走 API 还是 Typefully |
| 3 | 「with URL」的判定粒度（正文含 URL？卡片？回复里含 URL？） | 用测试号各发 1 条，看 `GET /2/usage/tweets` 计费 | **高**：影响每月 $0.8 还是 $8 |
| 4 | Typefully 现价 | 定价页需浏览器渲染 | 中：只影响降级方案成本 |
| 5 | Buffer API 限流数字 | 登录 `developers.buffer.com` 看 Rate Limits 页 | 低：不打算做主通道 |
| 6 | Reddit 当前 API 定价与免费额度 | 登录 `support.reddithelp.com` 的 Data API 页 | 中：决定 Reddit 只做人工发 |
| 7 | Reddit 各 sub 的 karma 阈值与 self-promo 具体规则 | 逐个读 sub 的 rules 页（会变） | 中 |
| 8 | B 站 `SESSDATA` 有效期 | 投稿前探测登录态，记录失效间隔 | 中：影响 B 站自动化程度 |
| 9 | Alibaba/国内网络对 `hn.algolia.com` 的可达性 | 本地跑一次 `measure` | 低 |

---

*本文结束。任何与 `docs/_CORE-BRIEF.md` 冲突之处，以 CORE BRIEF 为准。*
