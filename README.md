# AUI Studio — AI 生成动态界面系统（v0.3.0）

基于 **「五问任务拆解 + 效率×内容 2×2 象限大框架 + 左轨动态算力 Agent（沙箱纯 JS 公式 + Python 求解）+ 右轨 20 标准 React 组件 + 并发融合优化 Polish Agent」** 思路实现的 GenUI 全链路工作台。默认主力模型为火山方舟 **`deepseek-v4-1-flash-261214`**，保留 **`doubao-seed-2-2-turbo-261215`** 作为对照组，使用 **Next.js 16 (App Router) + TypeScript + Tailwind CSS v4 + Zod + Vitest**。

核心特性：
- **左轨真动态算力（Route A）**：针对任意陌生需求，左轨 Agent 自动合成受限沙箱可执行的纯 JS 重算函数 `computeScript`（禁 DOM/网络/危险全局对象），服务端完成编译、初始水合与**参数扰动双态联动探针**，前端拖动任意滑块/切换任意选项 60fps 实时重算。
- **右轨确定性标准组件 + 并发 LLM Polish Agent**：20 个预置标准 React 组件零幻觉渲染，融合优化 Agent 与左轨通过 `Promise.all` 并发输出领域配色/密度/材质与微调建议（0ms 额外墙钟等待）。
- **三种执行模式**：默认 **`turbo_2hop`**（极限 2 跳 + Compact Wire），同时支持 **`fast_merged`**（3 跳渐进上屏）与 **`debug_staged`**（分步并行调试）。
- **内置 7 个全链路实测波次**（含 1 个零预置、纯 LLM 动态 JS 算力驱动的 `wave_q1_fitness_dyn` 健身热量配比计算器）。

## 快速启动

```bash
npm install
npm run dev
```

## 常用脚本

```bash
npm run dev              # 启动开发服务器
npm run typecheck        # TypeScript 类型检查
npm run test             # 运行 Vitest 单元测试（含动态 JS 沙箱安全与联动探针、Python 3 沙箱、8 用例基线）
npm run lint             # ESLint 检查
npm run build            # 生产构建
npm run eval:mock        # 本地 Mock 模式运行 8 用例基准评测
npm run eval:ark:turbo   # 主力模型 DeepSeek V4.1 Flash 运行 turbo_2hop（极限 2 跳）8 用例真机评测
npm run eval:ark:novel   # 运行 3 个零预置公式的全新陌生 Prompt 真机动态 JS 联动评测
npm run eval:ark:modes   # 对比 fast_merged（3 跳）vs turbo_2hop（2 跳）的真实端到端延迟与质量得分
npm run eval:ark:models  # 同 Key 横向对比 DeepSeek V4.1 Flash（主力）vs Doubao Seed 2.2 Turbo（对照）
```

## 火山方舟 Ark 实测与模型对比

1. 复制 `.env.example` 为 `.env.local`（也可在工作台「模型配置」弹窗一键复制模板），填入 `ARK_API_KEY`。
2. 重启 `npm run dev`，确认顶部「火山方舟 Ark」指示灯变绿；顶部可直接一键切换 **DeepSeek V4.1（主力）** / **Seed 2.2 Turbo（对照）**。
3. 在「模型配置」中可自由切换 `turbo_2hop` / `fast_merged` / `debug_staged` 及「合二为一 Polish Agent（LLM 并发 vs 确定性规则）」开关，并在 Tab 04 查看左轨现场生成的动态 JS 代码。

更多架构细节与实测说明见 [docs/architecture.md](./docs/architecture.md)。

