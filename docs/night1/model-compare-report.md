# 跨模型对比 · 第一次实测（2026-12-01）

> 用号池的 8 个模型跑同一个 TypeScript 修复任务。
> 任务：修复 debounce 函数的 Promise rejection 泄漏。
> 评分标准：输出是否包含 abort/cancel/signal/unmount 等关键词（即是否意识到需要处理 unmount）。

## 结果

| 模型 | 时间 | 总 Tokens | 输出长度 | 修复相关 | 判定 |
|---|---|---|---|---|---|
| **glm-5.3-flash** | **5.1s** | 6,384 | 807 | ✅ | **✓ 通过** |
| **glm-5.4** | **5.6s** | 6,462 | 921 | ✅ | **✓ 通过** |
| glm-5.2 | 3.1s | 6,318 | 555 | ❌ | ✗ 未命中 |
| minimax-m3.1-flash | 14.4s | 6,223 | 1,349 | ✅ | ✓ 通过（第二次测试） |
| kimi-k3.1-pro | 24.2s | 6,751 | 618 | ❌ | ✗ 未命中（thinking tokens 消耗预算） |
| kimi-k2.8-preview | 29.0s | 6,922 | 324 | ❌ | ✗ 输出过短 |
| deepseek-v4-pro | 22.4s | 7,753 | 0 | ❌ | ✗ 空输出 |
| step-5 | 32.1s | 10,088 | 0 | ❌ | ✗ 空输出 |

## 发现

### GLM 系碾压
- glm-5.3-flash：5 秒出结果，正确修复了 bug，还附带 React 使用示例
- glm-5.4：同样正确，输出更长（更全面）
- glm-5.2：速度最快（3.1s）但没命中 bug 关键词

### Kimi 的问题是"想太多"
- kimi-k3.1-pro 有 reasoning_content（思考链），thinking tokens 消耗了大量预算
- 实际 output tokens 只有 ~100，不够输出完整修复代码
- **这不是能力问题，是推理预算配置问题** —— 减少 reasoning_effort 可能解决

### deepseek-v4-pro 和 step-5 返回空
- 可能是网关路由问题或模型配置问题
- 需要排查

### 对 shift 产品的含义

**GLM-5.3-flash（免费/最便宜）在 coding 任务上 > kimi-k3.1-pro（更贵的模型）**。

这个结论本身就是噱头：
> "The cheapest model in our pool beat the most expensive one. Not because it's smarter — because it doesn't waste tokens thinking about whether to answer."

这正好验证了 shift 的定位：**不是让 AI 更聪明，是让 AI 更高效地协作。**
