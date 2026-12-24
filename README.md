# AUI Studio — AI 生成动态界面系统（v0.3.0）

基于 **「五问任务拆解 + 效率×内容 2×2 象限大框架 + 左轨动态算力 Agent（沙箱纯 JS 公式 + Python 求解）+ 右轨 20 标准 React 组件 + 并发融合优化 Polish Agent」** 思路实现的 GenUI 全链路工作台。默认主力模型为火山方舟 **`deepseek-v4-1-flash-261214`**，保留 **`doubao-seed-2-2-turbo-261215`** 作为对照组，使用 **Next.js 16 (App Router) + TypeScript + Tailwind CSS v4 + Zod + Vitest**。

核心特性：
- **硬件感知的 Phase 1 推理（默认 / AI 眼镜 · 对照 Meta Ray-Ban Display + Neural Band / 手机 · 对照 iPhone 18 Pro）**：支持在控制台一键切换三种目标硬件，结合真实 flagship 传感器与交互模态（Meta 12MP RGB 3x 镜头 + 右眼 600×600 20° HUD + Neural Band sEMG 肌电微手势；iPhone 18 Pro 全 48MP 可变光圈三摄 Visual Intelligence + LiDAR 测距 + 缩小版灵动岛 3 项 Live Activities + A20 Pro）自动改写五问拆解与 2×2 象限收敛，并同步切换桌面 / **Meta Display HUD** / **iPhone 18 Pro** 预览画布。
- **左轨真动态算力（Route A）**：针对任意陌生需求，左轨 Agent 自动合成受限沙箱可执行的纯 JS 重算函数 `computeScript`（禁 DOM/网络/危险全局对象），服务端完成编译、初始水合与**参数扰动双态联动探针**，前端拖动任意滑块/切换任意选项 60fps 实时重算。
- **右轨确定性标准组件 + Apple HIG (iOS 26/27 Liquid Glass) 全量对标 + 2D 交互地图**：20 个预置标准 React 组件全部完成与 Apple HIG 官方法分类、组件原语、Liquid Glass 分层规范（悬浮控制层 vs 不透明内容层）及 5 项 HIG 缺口候选的对标；地图组件已升级为独立零外链 **2D 矢量交互地图（`InteractiveMap2D`）**，支持真实 WGS84 经纬度等比投影、Haversine 里程估算、比例尺、缩放/拖拽漫游、站点点击详情卡与无坐标优雅降级，并由融合优化 Polish Agent 并发微调。
- **真实外部 API 实时接入（生成期自动注数 + 运行期界面内交互）**：新增 `/api/tools` 统一后端代理，支持 **免 Key 开箱直连**（Open-Meteo 全球实况天气 + OSM Nominatim 真实 POI + OSRM 真实驾车/骑行/步行路网 + 实时汇率）以及 **高德地图 Web服务 API（`AMAP_WEB_KEY`，含商户评分/人均消费、GCJ-02→WGS84 纠偏与高德路网）** 和 **大众点评/美团企业代理适配器（`DIANPING_PROXY_URL`）**；生成期自动注入实况数据并展示溯源，运行期可在 2D 地图内实时切换真实道路导航、搜索周边真实咖啡/餐厅并一键加入路线，或在天气卡片内实时切换任意城市刷新实况。
- **双轨融合路线一键切换（路线 A 标准组件 / 路线 B 混合定制槽位）**：默认 **路线 A** 保持 20 标准组件零白屏渲染；切至 **路线 B** 时，新增独立右轨 **「前端定制槽位代码 Agent」** 与左轨动态 JS 算力、融合 Polish Agent **三路并发**，现场生成自包含 HTML/CSS/JS 交互可视化组件并在 `<iframe sandbox="allow-scripts">`（严格禁用 `allow-same-origin` + CSP `default-src 'none'` + 静态守卫）内与宿主状态 60fps 双向联动，同时支持内联及 Tab 04 源码检视。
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
npm run test             # 运行 Vitest 单元测试（含硬件场景、动态 JS 沙箱、Python 3 沙箱、8 用例基线）
npm run lint             # ESLint 检查
npm run build            # 生产构建
npm run eval:mock        # 本地 Mock 模式运行 8 用例基准评测
npm run eval:ark:turbo   # 主力模型 DeepSeek V4.1 Flash 运行 turbo_2hop（极限 2 跳）8 用例真机评测
npm run eval:ark:novel   # 运行 3 个零预置公式的全新陌生 Prompt 真机动态 JS 联动评测
npm run eval:ark:hardware # 同 Prompt 横向对比 default / ai_glasses_rgb / smartphone 三硬件真机推理
npm run eval:ark:modes   # 对比 fast_merged（3 跳）vs turbo_2hop（2 跳）的真实端到端延迟与质量得分
npm run eval:ark:models  # 同 Key 横向对比 DeepSeek V4.1 Flash（主力）vs Doubao Seed 2.2 Turbo（对照）
```

## 火山方舟 Ark 实测与模型对比

1. **免改 `.env.local`（最快）**：直接运行 `npm run dev`，打开网页点击右上角 **「模型配置」**，粘贴你的 `ARK_API_KEY` 点 **「保存至浏览器」**（仅存浏览器 `localStorage`，通过 `x-ark-api-key` 请求头传给本机后端，绝不入库）。
2. **命令行评测用 `.env.local`**：如需跑 `npm run eval:ark:*`，可复制 `.env.example` 为 `.env.local` 填入 `ARK_API_KEY`。
3. 顶部确认 **「火山方舟 Ark」绿灯**，可一键切换 **DeepSeek V4.1（主力）** / **Seed 2.2 Turbo（对照）**；在「模型配置」中切换 `turbo_2hop` / `fast_merged` / `debug_staged` 及「合二为一 Polish Agent」开关，并在 Tab 04 查看左轨现场生成的动态 JS 代码。

更多架构细节与实测说明见 [docs/architecture.md](./docs/architecture.md)。

