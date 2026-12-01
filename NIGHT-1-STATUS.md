# NIGHT 1 启动状态（2026-12-01）

## 已就绪 ✅

- `bootstrap/night.mjs` — 采集脚本，端到端测试通过
- `bootstrap/worker-agent.mjs` — worker 替身（DeepSeek API），代码就绪
- `exp-baseline` tag 已打在 shift repo
- `gh` CLI 已登录（chen9965），repo 已建：github.com/chen9965/shift
- claude-code CLI 2.1.333 已安装（npm -g），号池 key 已配置但 packyapi 分组弃用（403）
- codex CLI 0.172.0 已安装（npm -g），auth 已配置但限额到 12/5 18:00

## 等待 12/5 ⏳

| 通道 | 状态 | 恢复时间 |
|---|---|---|
| packyapi（Claude 渠道） | 分组 cc-azu-sale 弃用 → 403 | 未知，需用户换分组 |
| Codex（OpenAI） | usage limit → 需购买 credits | **2026-12-05 18:00** |
| DeepSeek API | 402 Insufficient Balance | 需充值（或用户说的 12/5 号池刷新） |

## 12/5 一到就执行的命令

```bash
cd E:\aes\repos\shift
# 1. 建 4 个 worktree
for($i=1;$i -le 4;$i++){
  git worktree add "..\w$i" -b "exp-night1-w$i" exp-baseline
}
# 2. 开 4 个终端，各跑一个 agent（选实际可用的 CLI）
#    如果 claude 通了:
cd ..\w1; claude -p "Improve the developer documentation in docs/ for first-time contributors. Create docs/night1/worker-1-notes.md with your plan, then commit." --permission-mode bypassPermissions --output-format json > ..\shift\experiments\raw\night1-worker-1.json
#    如果 codex 通了:
cd ..\w2; codex exec --sandbox workspace-write "Same task for worker-2" > ..\shift\experiments\raw\night1-worker-2.json

# 3. 早上采集
node bootstrap/night.mjs collect 1
# 4. 发第一条播报
```

## 或者：如果号池刷新了，用 worker-agent.mjs

```bash
for($i=1;$i -le 4;$i++){
  node bootstrap\worker-agent.mjs "..\w$i" "Improve developer documentation" "worker-$i"
}
node bootstrap\night.mjs collect 1
```
