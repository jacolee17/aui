# AUI Studio — AI 生成动态界面系统（v0.2.1）

基于 **「五问任务拆解 + 效率×内容 2×2 象限大框架 + 左右双轨（Native JSON Data/Compute vs 20 标准 React 组件）+ 并发融合优化 Polish Agent」** 思路实现的 GenUI 全链路工作台。默认主力模型为火山方舟 **`deepseek-v4-1-flash-261214`**，保留 **`doubao-seed-2-2-turbo-261215`** 作为对照组（已移除 `doubao-seed-2-1-lite`），使用 **Next.js 16 (App Router) + TypeScript + Tailwind CSS v4 + Zod + Vitest**。

当前已内置 **6 个完整实测波次**（默认展示 `wave_q1_lamb` 烤羊肉备料台，覆盖 Q1/Q2/Q3/Q4 四大象限及 Python 沙箱算力轨）、**8 用例基准评测套件**、三种执行模式（**`fast_merged` 3 跳流式 / `turbo_2hop` 极限 2 跳 / `debug_staged` 分步并行**）、**原生 JSON 对象左轨**、**全象限首遍关闭思考 + 错才升级自愈**，以及与左轨并发执行的 **LLM 合二为一 Polish Agent**。

## 快速启动

```bash
npm install
npm run dev
```

## 常用脚本

```bash
npm run dev              # 启动开发服务器
npm run typecheck        # TypeScript 类型检查
npm run test             # 运行 Vitest 单元测试（含 Python 3 沙箱实跑与 8 用例基准测试）
npm run lint             # ESLint 检查
npm run build            # 生产构建
npm run eval:mock        # 本地 Mock 模式运行 8 用例基准评测
npm run eval:ark         # 主力模型 DeepSeek V4.1 Flash 运行 fast_merged（3 跳）8 用例真机评测
npm run eval:ark:turbo   # 主力模型 DeepSeek V4.1 Flash 运行 turbo_2hop（极限 2 跳）8 用例真机评测
npm run eval:ark:modes   # 对比 fast_merged（3 跳）vs turbo_2hop（2 跳）的真实端到端延迟与质量得分
npm run eval:ark:compare # 对比 fast_merged vs debug_staged 的延迟与质量得分
npm run eval:ark:models  # 同 Key 横向对比 DeepSeek V4.1 Flash（主力）vs Doubao Seed 2.2 Turbo（对照）
```

## 火山方舟 Ark 实测与模型对比

1. 复制 `.env.example` 为 `.env.local`（也可在工作台「模型配置」弹窗一键复制模板），填入 `ARK_API_KEY`。
2. 重启 `npm run dev`，确认顶部「火山方舟 Ark」指示灯变绿；顶部可直接一键切换 **DeepSeek V4.1（主力）** / **Seed 2.2 Turbo（对照）**。
3. 在「模型配置」中可自由切换 `fast_merged` / `turbo_2hop` / `debug_staged` 及「合二为一 Polish Agent（LLM 并发 vs 确定性规则）」开关。

更多架构细节、执行模式、延迟优化策略与 6 个实测波次说明见 [docs/architecture.md](./docs/architecture.md)。

