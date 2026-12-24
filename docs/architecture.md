# AUI 架构设计说明（v0.3.0）

AUI（AI-Generated UI System）支持 **Route A（契约式 20 标准右轨 + 真动态算力左轨）** 与 **Route B（标准骨架 + 右轨独立定制槽位代码 Agent · 混合沙箱模式）** 一键切换：先通过「五问拆解 + 效率×内容 2×2 象限 + 硬件场景」锁定宏观 UX 框架，再由 **左轨动态算力 Agent**（沙箱纯 JS 公式 + 真实外部 API 实时注数）、**融合优化 Polish Agent** 与（路线 B 下并发启动的）**右轨定制槽位代码 Agent** 并发完成组装。

## 总体管线与三种执行模式

```text
用户输入 Prompt（可选硬件：默认 / Meta Display / iPhone 18 Pro；可选路线：路线 A / 路线 B）
      │
      ├─► turbo_2hop（默认，极限 2 跳）
      │     [Hop 1] 极简 Wire JSON 单跳直出 → 0ms 水合为 intent + widgetPlan + layoutPlan
      │     └─► [Hop 2] Promise.all([左轨 Dynamic JS + 真实API注数, 融合 Polish, (路线B)右轨定制代码])
      │
      ├─► fast_merged（3 跳，前端逐阶段流式上屏）
      │     [Hop 1] intent → [Hop 2] widgetPlan + layoutPlan → [Hop 3] 三路并发组装
      │
      └─► debug_staged（分步并行调试模式）
            [Hop 1] intent → [Hop 2] widgets → [Hop 3] Promise.all([layout, 左轨, (路线B)定制槽位]) → Polish
      │
      ├────────────────────────────────────┬────────────────────────────────────┐
      ▼ 左轨（动态算力 + 真实 API 数据）       ▼ 右轨（20 标准组件 + 路线 B 隔离沙箱）
[Dynamic JS Sandbox + /api/tools]        [LiveUiRenderer + CustomSlotSandbox]
• 含交互控件时现场生成纯 JS computeScript   • 20 个对标 Apple HIG 标准 React 组件，0 白屏
• 自动注入 Open-Meteo/高德/OSM/OSRM/汇率  • 路线 B 独立生成 HTML/CSS/JS 运行于 CSP 隔离 iframe
• 服务端编译 + 初始水合 + 双态联动探针      • postMessage 60fps 双向同步宿主状态 + Tab 04 看源码
      └────────────────────────────────────┴────────────────────────────────────┘
```

## 左轨动态算力沙箱（`src/lib/runtime/dynamic-compute.ts`）

针对任意**从未预设过公式的陌生需求**（如健身营养配比、定投复利收益、手冲咖啡粉水比），左轨 Agent 在单次 `json_object` 调用中同步产出：
1. `initialState` 与控制控件/静态骨架的 `widgetData`；
2. 紧凑纯 JS 函数体 `computeScript`（签名 `(state, base, helpers) => widgetPatchMap`）。

服务端 [`fetchDataTrack`](file:///home/antigravity/jacolee17/aui/src/lib/pipeline/orchestrator.ts) 在返回前端前自动完成 4 步验证与水合：
1. **静态安全守卫**：剥离字符串与注释后禁止 `window / document / fetch / eval / Function / process / __proto__ / constructor / while(true)` 等逃逸路径。
2. **编译与初始水合**：在遮蔽危险全局变量的 `"use strict"` 沙箱内运行 `computeScript(initialState, base, helpers)`，把计算出的初始数值/表格/图表直接水合回 `widgetData`（减少 LLM 重复输出 ~600 tokens）。
3. **NaN / 覆盖校验**：检查所有水合后的展示控件均为非空合法对象，且无 `NaN / Infinity / undefined`。
4. **参数扰动双态探针**：自动挑取滑块/分段开关/表单字段做极限值扰动重跑，验证展示控件数据确实随状态变化；若发生键名拼写错配或异常，立刻触发 Ark 自动修复重试。

## 7 个全链路内置实测波次（`src/lib/eval/simulated-waves.ts`）

| 波次 | 象限与算力引擎 | 场景 |
| --- | --- | --- |
| `wave_q1_lamb` | `Q1_TOOL` · `browser_js` | 烤羊肉备料与调料计算台（人数、食量档位、做法切换实时重算采购清单与成本） |
| `wave_q1_fitness_dyn` | `Q1_TOOL` · **`dynamic_js` (LLM 现场生成)** | 减脂/增肌每日热量与三大营养素配比计算器（DeepSeek V4.1 真机合成 Mifflin-St Jeor 公式，实时驱动 KPI/环形图/明细） |
| `wave_q1_tax` | `Q1_TOOL` · `browser_js` | 年终奖个税单独计税 vs 并入综合所得实时试算台（7 级累进税率表与跳档预警） |
| `wave_q2_dali` | `Q2_WORKBENCH` · `browser_js` | 5 人云南大理 4 天团建规划台（按天 Tab + 住宿档位 + 预算滑块 + 动线地图 + 清单） |
| `wave_q3_rag` | `Q3_BRIEF` · `static_json` | RAG vs Fine-tuning vs Long Context 技术选型深度简报 |
| `wave_q4_weather` | `Q4_CARD` · `static_json` | 明天台北天气穿衣与带伞建议（轻量微卡片） |
| `wave_q2_roi_py` | `Q2_WORKBENCH` · `python_sandbox` | 12 个月渠道边际 ROI 建模与 50 万预算重分配（真实 Python 3 水填充求解脚本） |

## 火山方舟 Ark 真机评测命令

1. **配置环境变量**：`cp .env.example .env.local` 并填入 `ARK_API_KEY`。
2. **验证单元测试（含沙箱安全与探针）**：`npm run test`。
3. **测试 3 个零预置陌生 Prompt 动态 JS 算力**：`npm run eval:ark:novel`。
4. **运行 8 用例全量真机基准 / 模型对照**：`npm run eval:ark:turbo`、`npm run eval:ark:models`。

