# AUI Studio — AI 生成动态界面系统（v0.2.0）

基于 **「五问任务拆解 + 效率×内容 2×2 象限大框架 + 左右双轨（Data/Compute vs UI/View）+ 轻量融合优化」** 思路实现的 GenUI 全链路工作台，面向 **火山方舟 Doubao Seed** 系列模型设计，使用 **Next.js (App Router) + TypeScript + Tailwind CSS + Zod + Vitest**。

当前已内置 **6 个完整实测波次**（默认展示 `wave_q1_lamb` 烤羊肉备料台，覆盖 Q1/Q2/Q3/Q4 四大象限及 Python 沙箱算力轨），以及 **8 用例基准评测套件**、**`fast_merged`（3 跳极速合并）vs `debug_staged`（并行调试）** 双模式与**象限自适应思考**策略。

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
npm run eval:ark         # 火山方舟 Ark 真机模式运行 8 用例基准评测
npm run eval:ark:compare # 对比 fast_merged vs debug_staged 的延迟与质量得分
npm run eval:ark:models  # 同 Key 横向对比 Doubao Seed vs DeepSeek V4.1 Flash
```

## 火山方舟 Ark 实测与模型对比

1. 复制 `.env.example` 为 `.env.local`（也可在工作台「模型配置」弹窗一键复制模板），填入 `ARK_API_KEY`（同 Key 支持 Doubao Seed 与 DeepSeek V4 Flash 系列）。
2. 重启 `npm run dev`，确认顶部「火山方舟 Ark」指示灯变绿；顶部可直接一键切换 **Doubao Seed** / **DeepSeek V4.1**。
3. 运行 `npm run eval:ark:models`（可加 `-- --include-ga --save`），在 8 个基准用例上横向对比 Doubao Seed 与 DeepSeek V4 Flash 的耗时、完整性、左轨覆盖率与 Tokens。

更多架构细节、执行模式、自适应思考表与 6 个实测波次说明见 [docs/architecture.md](./docs/architecture.md)。

