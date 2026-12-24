# AUI 架构设计说明（v0.2.0）

AUI（AI-Generated UI System）将自然语言 Prompt 拆解为 **4 个低耦合、可校验、可局部重跑的阶段**：先通过「五问拆解 + 效率×内容 2×2 象限」锁定宏观 UX 大框架，再规划标准控件清单与双轨数据契约，最后按 **左轨（Data / Compute）+ 右轨（UI / Theme）** 解耦组装并做轻量视觉融合优化。

## 总体管线与两种执行模式

```text
用户输入 Prompt
      │
      ▼
[阶段 1] 五问拆解与 2×2 象限路由 (intent)
  ├─ 五问：coreProblem / nextActions / decisionsToMake / requiredInfo / acquisitionPlan
  ├─ 效率分 (1–10) × 内容分 (1–10) → 阈值 5.5 + 边界 [4.5, 6.5] 决策点防抖
  └─ 锁定 4 象限固定大框架之一：Q1_TOOL / Q2_WORKBENCH / Q3_BRIEF / Q4_CARD
      │
      ├─► fast_merged（默认生产模式，3 跳，目标 3–5s）
      │     [阶段 2+3 合并单跳] widgetPlan + layoutPlan (merged-plan-prompt.ts)
      │     └─► [阶段 4] 左轨 dataTrack (lite 模型，关闭思考)
      │
      └─► debug_staged（调试并行模式，4 次调用 / 3 墙钟跳）
            [阶段 2] widgetPlan (widgets)
            └─► Promise.all([阶段 3 layout, 阶段 4 dataTrack]) 并行执行
      │
      ├─────────────────────────────┬─────────────────────────────┐
      ▼ 左轨（数据与算力，不碰 DOM）   ▼ 右轨（界面与交互，标准组件库）
[Data / Compute Track]          [LiveUiRenderer + Theme Polish]
• browser_js：实时公式/排序/过滤  • 确定性渲染全部 20 个标准控件
• python_sandbox：重优化求解      • 应用象限默认材质/密度/强调色 Token
• static_json：结构化知识与简报   • 轻量融合优化（不重写代码）
      └─────────────────────────────┴─────────────────────────────┘
```

## 象限自适应思考策略（`ARK_ADAPTIVE_THINKING=true`）

| 象限 | `intent` | `widgets` / 合并规划 | `layout`（调试模式） | `data`（左轨） |
| --- | --- | --- | --- | --- |
| `Q4_CARD` | `disabled` | `lite` + `disabled` | `lite` + `disabled` | `lite` + `disabled` |
| `Q1_TOOL` | `disabled` | 配置模型（Turbo）+ `disabled` | 配置模型（Turbo）+ `disabled` | `lite` + `disabled` |
| `Q3_BRIEF` | `disabled` | 配置模型（Turbo）+ `disabled` | 配置模型（Turbo）+ `disabled` | 配置模型（Turbo）+ `disabled` |
| `Q2_WORKBENCH` | `disabled` | 配置模型（Turbo / DeepSeek）+ `enabled` / `minimal` | 配置模型（Turbo / DeepSeek）+ `enabled` / `minimal` | 配置模型（Turbo / DeepSeek）+ `disabled` |

在 `ArkSettingsModal` 中可实时切换 **Doubao Seed 组合 / DeepSeek V4.1 Flash / DeepSeek V4 Flash GA**、`fast_merged` / `debug_staged` 与「象限自适应思考」开关（且保留模型族隔离，DeepSeek 不会被静默降级为 Doubao Lite），并在 `StudioWorkbench` 右侧工具栏查看总耗时、执行模式与 LLM 跳数（`totalLatencyMs` / `llmHops`）。

## 6 个全链路实测波次（`src/lib/eval/simulated-waves.ts`）

| 波次 | 象限与评分 | 计算引擎 | 场景 |
| --- | --- | --- | --- |
| `wave_q1_lamb` | `Q1_TOOL`（效率 8 × 内容 4） | `browser_js` | 烤羊肉备料与调料计算台（人数、食量档位、做法切换实时重算采购清单与成本） |
| `wave_q1_tax` | `Q1_TOOL`（效率 9 × 内容 3） | `browser_js` | 年终奖个税单独计税 vs 并入综合所得实时试算台（含真实 7 级累进税率表与跳档预警） |
| `wave_q2_dali` | `Q2_WORKBENCH`（效率 8 × 内容 9） | `browser_js` | 5 人云南大理 4 天团建规划台（按天 Tab + 住宿档位 + 预算滑块 + 动线地图 + 清单） |
| `wave_q3_rag` | `Q3_BRIEF`（效率 3 × 内容 9） | `static_json` | RAG vs Fine-tuning vs Long Context 技术选型深度简报（零多余交互滑块） |
| `wave_q4_weather` | `Q4_CARD`（效率 2 × 内容 2） | `static_json` | 明天台北天气穿衣与带伞建议（内联 3 模块微卡片，克制不滥用组件） |
| `wave_q2_roi_py` | `Q2_WORKBENCH`（效率 9 × 内容 8） | `python_sandbox` + `browser_js` | 12 个月渠道边际 ROI 建模与 50 万预算重分配（含真实可执行的 Python 3 水填充求解脚本） |

## 8 用例基准评测套件（`src/lib/eval/benchmark-suite.ts`）

除了以上 6 个波次，基准套件还包含 2 个边界回归用例：

- `edge_boundary_coffee`：手冲咖啡与全自动咖啡机选购对比（边界防抖 / 决策工作台路由验证）。
- `edge_simple_fact`：`"什么是 REST API？"`（简短概念问答，验证克制退回 `Q4_CARD`、不滥用交互控件）。

## 火山方舟 Ark 真机评测与调优命令

1. **配置环境变量**：`cp .env.example .env.local` 并填入 `ARK_API_KEY`（同一个 Key 同时支持 Doubao Seed 与 DeepSeek V4 Flash 系列）。
2. **重启服务并验证 Mock 基线**：重启 `npm run dev`，确认顶部「火山方舟 Ark」指示灯变绿；先跑 `npm run eval:mock` 确认 8/8 基线全绿。
3. **横向对比 Doubao Seed vs DeepSeek V4.1 Flash**：执行 `npm run eval:ark:models`（或加 `-- --include-ga --save` 同时纳入 `deepseek-v4-flash-ga-260731` 并保存报告）；执行 `npm run eval:ark:compare` 对比 `fast_merged` 与 `debug_staged`。

