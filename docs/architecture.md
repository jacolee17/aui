# AUI 架构设计说明（v0.2.1）

AUI（AI-Generated UI System）将自然语言 Prompt 拆解为 **4 个低耦合、可校验、可局部重跑的阶段**：先通过「五问拆解 + 效率×内容 2×2 象限」锁定宏观 UX 大框架，再规划标准控件清单与双轨数据契约，最后按 **左轨（原生 JSON Data / Compute）+ 右轨（20 个确定性标准 React 组件）** 解耦组装，并由与左轨并发运行的 **合二为一 Polish Agent** 输出主题、密度、材质与节奏融合配置。

## 总体管线与三种执行模式

```text
用户输入 Prompt
      │
      ├─► turbo_2hop（极限 2 跳，最低总延迟）
      │     [Hop 1] 单次合并输出 intent + widgetPlan + layoutPlan (turbo-plan-prompt.ts)
      │     └─► [Hop 2] Promise.all([左轨 Native JSON dataTrack, 融合 Polish Agent])
      │
      ├─► fast_merged（默认 3 跳，兼顾前端分步流式可视化）
      │     [Hop 1] 阶段 1 五问拆解与 2×2 象限路由 (intent) → 画布立刻亮出象限卡
      │     [Hop 2] 阶段 2+3 合并单跳 (widgetPlan + layoutPlan) → 画布立刻亮出 12 栅格线框
      │     └─► [Hop 3] Promise.all([左轨 Native JSON dataTrack, 融合 Polish Agent]) → 灌入实景 UI
      │
      └─► debug_staged（分步并行调试模式，4 次调用 / 3 墙钟跳）
            [Hop 1] intent → [Hop 2] widgets → [Hop 3] Promise.all([layout, dataTrack, polish])
      │
      ├──────────────────────────────┬──────────────────────────────┐
      ▼ 左轨（数据与算力，不碰 DOM）    ▼ 右轨（标准组件库 + 融合优化）
[Native JSON Data / Compute]     [LiveUiRenderer (20 组件) + Merge Polish Agent]
• response_format: json_object   • 右轨由 20 个预置标准 React 组件直接渲染，0 幻觉代码
• 原生嵌套对象 payload（无转义）   • 融合 Polish Agent 与左轨 Promise.all 并发，0 额外墙钟等待
• browser_js / python_sandbox    • 输出 accent / density / surfaceTone / visualRhythm / auditNotes
      └──────────────────────────────┴──────────────────────────────┘
```

## 模型策略与全象限首遍关闭思考（`ARK_ADAPTIVE_THINKING=true`）

- **主力模型**：全阶段默认 `deepseek-v4-1-flash-261214`（彻底移除易破坏 JSON 的 `doubao-seed-2-1-lite`）。
- **对照组模型**：全阶段 `doubao-seed-2-2-turbo-261215`（保留模型族隔离，不跨族混拼）。
- **思考策略**：全象限（含 `Q2_WORKBENCH`）首遍均以 `thinking: disabled` 极速直出，配合极简组件目录提示词（~350 tokens）；仅当 `validatePipelineIntegrity` 出现硬错误时，自动将规划阶段升级为 `thinking: enabled` + `reasoning_effort: minimal` 重试自愈一次。
- **左轨原生 JSON**：`fetchDataTrack` 直接走 `response_format: { type: "json_object" }` + 原生对象 `payload`，彻底消除旧版 `payloadJson` 字符串二次转义的 Token 浪费与解析失败。
- **合二为一 Polish Agent（`ARK_LLM_POLISH=true`）**：与左轨 `fetchDataTrack` 通过 `Promise.all` 并发执行，约 1–2s 内返回领域匹配的视觉 Token 与微调清单，完全被左轨耗时掩盖；若关闭或在 Mock 模式下自动退回 0ms 确定性 `runDeterministicPolish`。

在 `ArkSettingsModal` 中可实时切换 **DeepSeek V4.1（主力）/ Seed 2.2 Turbo（对照）/ DeepSeek V4 GA**、`fast_merged` / `turbo_2hop` / `debug_staged`、「首遍免思考自愈」与「合二为一 Polish Agent」开关，并在 `StudioWorkbench` 右侧工具栏和 Tab 04 查看真实模型、耗时、跳数与 Polish 遥测。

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

## 火山方舟 Ark 真机评测命令

1. **配置环境变量**：`cp .env.example .env.local` 并填入 `ARK_API_KEY`。
2. **重启服务并验证 Mock 基线**：重启 `npm run dev`，先跑 `npm run eval:mock` 确认 8/8 基线全绿。
3. **对比执行模式（3 跳 vs 2 跳）**：`npm run eval:ark:modes`。
4. **横向对比主力 DeepSeek V4.1 Flash vs 对照 Seed 2.2 Turbo**：`npm run eval:ark:models`（支持 `-- --mode=turbo_2hop` 与 `-- --polish=false`）。

