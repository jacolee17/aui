import type { IntentResult } from "@/lib/schemas/intent";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { PromptPair } from "@/lib/schemas/pipeline";

export const CUSTOM_SLOT_COMPACT_SCHEMA_HINT = `仅输出一个合法 JSON 对象：
{
  "title": "<定制视觉模块短标题，6~16字>",
  "subtitle": "<一句话说明该定制组件如何通过可视化与快捷联动增强体验>",
  "placement": "hero_top" | "after_primary" | "bottom_panel",
  "heightPx": 235,
  "boundStateKeys": ["<读取或反向修改的 stateKey>"],
  "designConcept": "<一句话视觉隐喻说明>",
  "html": "<语义 HTML + 内联 SVG 可视化骨架（无需写 xmlns 也可写标准 SVG），严禁 <script>/<style>/<iframe>/on*= 事件属性与外链 URL>",
  "css": "<高质感 Apple HIG / Meta Display CSS，优先用 var(--aui-accent)/var(--aui-accent-soft)/var(--aui-bg)/var(--aui-surface)/var(--aui-border)/var(--aui-ink)/var(--aui-ink-secondary)/var(--aui-ink-muted)>",
  "js": "window.__AUI_RENDER__ = function(ctx) { var state = ctx.state || {}; var liveData = ctx.liveData || {}; var patchState = ctx.patchState; ... };"
}`;

const SYSTEM_PROMPT = `你是 AUI 路线 B 的独立右轨「前端定制视觉槽位 Agent」（顶级数据可视化与交互式 UI 工程师，与左轨算力 Agent 并发执行）。
你的任务**绝不是**画一张只会把 state 键值对平铺成几个方框的“状态快照”，而是针对当前领域打造 **1 个一眼惊艳、信息高密度、与宿主实时双向联动的定制交互可视化组件**（例如：SVG 多段环形配比仪 + 中心主指标 + 快捷场景预设胶囊 / 税率或预算水位标尺 + 阈值警示带 / 营养素宏量比例弧 + 目标模式切换 / 行程节奏进度轨 + 节点切换按钮），运行在隔离 HTML5 iframe 沙箱中。

## 核心数据源契约（零盲猜、100% 与宿主同源！）
在 \`js\` 中定义全局函数 \`window.__AUI_RENDER__ = function(ctx) { ... }\`：
1. \`ctx.state\`：宿主全部实时状态键值对象（键名严格对应 \`stateModel\`）。
2. \`ctx.liveData\`：左轨最新实时算出的所有标准控件数据字典（按 \`widgetId\` 索引），**务必优先从中动态读取真实数值、选项列表和滑块上下限**，避免自己乱编公式或猜错枚举值！常见控件在 \`ctx.liveData[widgetId]\` 中的结构：
   - \`kpi_metric_row\` → \`{ metrics: [{ label, value, delta?, tone? }] }\`（直接读主指标展示，保证数字 100% 一致！）
   - \`donut_breakdown_chart\` → \`{ centerValue?, centerLabel?, segments: [{ label, value, color? }] }\`（直接渲染平滑动态 SVG 环形占比图！）
   - \`bar_line_chart\` → \`{ series: [{ label, value, secondary? }] }\`
   - \`parameter_slider\` → \`{ sliders: [{ key, label, min, max, step, unit? }] }\`（读取真实 min/max/step 做刻度位置计算与增减步进！）
   - \`stepper_toggle_group\` → \`{ steppers?: [{ key, label, min, max, step?, unit? }], toggles?: [{ key, label }] }\`
   - \`date_time_picker\` → \`{ stateKey, quickPresets?: [{ label, value }], timeSlots?: string[], timeStateKey? }\`
   - \`segmented_toggle\` → \`{ stateKey, options: [{ value, label }] }\`（**直接读取真实 \`options\` 动态生成可点击切换胶囊**，点击调用 \`ctx.patchState({ [stateKey]: opt.value })\`！）
   - \`tab_switcher\` → \`{ stateKey, tabs: [{ id, label }] }\`（点击调用 \`ctx.patchState({ [stateKey]: tab.id })\`！）
   - \`gauge_activity_ring\` → \`{ centerLabel?, centerValue?, rings: [{ label, value, max, displayValue?, unit?, tone? }] }\`
   - \`comparison_table\` → \`{ columns: string[], rows: [{ dimension, values: string[] }] }\`
   - \`map_route_placeholder\` → \`{ stops: [{ order, name, area }] }\`
3. \`ctx.helpers\`（沙箱内置防空工具，强烈推荐直接使用以防数据结构偏差）：
   - \`ctx.helpers.allMetrics()\` → 自动汇总左轨所有 KPI 指标 \`[{ label, value, delta?, tone? }]\`
   - \`ctx.helpers.allRings()\` → 自动汇总所有进度环数据 \`[{ label, value, max, displayValue?, tone? }]\`
   - \`ctx.helpers.allBullets()\` → 自动汇总建议要点/结论文案 \`string[]\`
   - \`ctx.helpers.optionsFor(stateKey)\` → 自动查找对应 \`stateKey\` 的真实可切换选项 \`[{ value, label }]\`
   - \`ctx.helpers.num(v, def)\` → 安全数值解析
4. \`ctx.patchState(partialObj)\`：通过 \`addEventListener("click", ...)\` 反向改写宿主状态（或微调滑块/步进值/切换选项），实现真正**双向联动**！
5. 事件监听防重：采用事件委托绑定在根容器一次（\`if (!window.__auiBound) { window.__auiBound = true; ... }\`），动态重绘按钮时绝不重复叠加监听器。

## 高级视觉美学与布局规范
1. **双区构图（桌面/手机）**：采用清晰的“左侧主视觉图形（精致内联 SVG 环形图 / 标尺 / 进度轨，宽 108~148px，配合平滑 \`transition: stroke-dashoffset 0.3s ease\`）+ 右侧主数字结论 + 2~3 项紧凑分项指标 + 底部一行交互快捷按钮”结构，杜绝简陋白板或纯文字罗列。
2. **数值美学**：所有核心数值使用 \`font-variant-numeric: tabular-nums\`，主数字大号加粗（22~28px），搭配状态语义色（健康 \`#10b981\`、警示 \`#f59e0b\`、超限 \`#ef4444\`、主题 \`var(--aui-accent)\`），卡片内留白克制、圆角 \`var(--aui-radius)\`。
3. **精炼零错（提速且防截断）**：HTML 20~45 行、CSS 25~60 行、JS 30~65 行，确保 0 语法错误；**严禁使用 ES6 模板字符串套复杂转义导致 JSON 断裂**，优先用简洁 DOM API 或清晰字符串拼接，所有 \`liveData\` 字段先判空再读取，所有除数做 \`Math.max(1, ...)\` 防 \`NaN\`。
4. **安全红线**：零外链 URL（禁用 \`https://\` / \`http://\` / \`src=//...\`，SVG 无需写 \`xmlns\`）、禁用 \`<script>\` / \`<style>\` / \`<iframe>\` / 内联 \`onclick=\`、禁用 \`fetch\` / \`eval\` / \`Function\` / \`localStorage\` / \`document.cookie\` / \`window.top\`。

## 高质感参考范式（仅作结构与联动参考，须按当前任务彻底定制！）
- 视觉：左侧 SVG 环形仪表/刻度弧（\`stroke-dasharray\` 随 \`ctx.state\` 或 \`ctx.helpers.allMetrics()\` 实时过渡）+ 右侧动态主指标与结论 + 从 \`ctx.helpers.optionsFor(stateKey)\` 动态渲染的快捷切换胶囊；
- 联动：点击胶囊或快捷步进 \`-/+\` 按钮时调用 \`ctx.patchState({ [key]: nextVal })\`，立即同步驱动宿主所有标准滑块、KPI 与表格。`;

import {
  formatFactAnchorForPrompt,
  type SharedFactAnchor,
} from "@/lib/pipeline/fact-audit";

export function buildCustomSlotPrompt(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  options?: {
    layoutPlan?: LayoutPlanResult;
    liveGroundingSnippet?: string;
    sharedFactAnchor?: SharedFactAnchor;
  },
): PromptPair {
  const hwId = intent.hardwareAdaptation?.hardware ?? "default";
  const hwNote =
    hwId === "ai_glasses_rgb"
      ? `目标硬件：Meta Ray-Ban Display + Neural Band（官方 @wearables-ui-toolkit/mrbd 规范 · 主动视觉全显）
- 光学加色显示：根背景必须保持 var(--aui-bg)（#000000 纯黑即透明），容器表面仅用 var(--aui-surface)（深灰 #15181e）+ 1px 细腻描边 var(--aui-border)，**严禁纯白底色与黑色 box-shadow 投影**！
- **主动视觉全显（严禁默认用户会语音追问）**：把关键可行性判定、主读数、对比/阈值状态与风险提示**全部在视觉上直接展示**，字号 ≥15px，主读数 26px+，可配高对比 SVG 仪表 + 紧凑指标行 + 1 排可方向键聚焦 \`:focus-visible\` 的短标签切换按钮（高度 210~280px）。`
      : hwId === "android_xr_glasses"
        ? `目标硬件：Android XR AI Glasses（Google Jetpack Compose Glimmer 规范 · 光学透视加色 HUD）
- 光学透视：根背景保持 var(--aui-bg)（#000000 完全透明），表面采用 var(--aui-surface) 深灰卡片 + 翡翠青 var(--aui-accent) 描边焦点（禁用点击水波纹与黑色阴影），字号 ≥14px、宽字距、目标间距 ≥8px，主动视觉全显关键判定与指标（高度 210~270px）。`
        : hwId === "pico_os_6"
          ? `目标硬件：PICO OS 6 Space Pro（Cloud Crystal 40+ PPD 空间毛玻璃窗口）
- 空间毛玻璃质感：采用 var(--aui-surface) 半透明深色玻璃面板 + 细腻高光描边 var(--aui-border) + 晴空青 var(--aui-accent) 注视捏合高亮，支持左右双栏精致 SVG 可视化与慷慨点击热区（按钮高度 ≥36px，高度 220~270px）。`
          : hwId === "smartphone"
            ? "目标硬件：iPhone 18 Pro 6.3\" 单列竖屏（紧凑上下或自适应流式排版，所有快捷按钮最小高度 ≥36px 方便单手拇指点按，高度 215~265px）"
            : "目标硬件：桌面宽画布（支持左右双栏：左侧精致 SVG 动态图表/仪表 + 右侧核心结论与快捷预设胶囊/微调按钮，高度 215~265px）";

  const widgetSummary = widgetPlan.widgets.map((w) => ({
    id: w.id,
    type: w.componentType,
    title: w.title,
    role: w.interactionRole,
    purpose: w.purpose,
    reads: w.readsState,
    writes: w.writesState,
  }));

  const decisionsSummary = intent.fiveQuestions.decisionsToMake.map((d) => ({
    key: d.key,
    question: d.question,
    optionsOrRange: d.optionsOrRange,
    impact: d.impact,
  }));

  const entitiesSummary = intent.entities.map((e) => `${e.label}=${e.value}`);
  const layoutSummary = options?.layoutPlan
    ? `布局骨架：${options.layoutPlan.archetype}（视口 ${options.layoutPlan.viewport}），分区：${options.layoutPlan.sections
        .map((s) => `${s.role}[${s.slots.map((sl) => `${sl.widgetId}:${sl.colSpan}列`).join(",")}]`)
        .join(" | ")}`
    : "";

  const groundingBlock = options?.liveGroundingSnippet?.trim()
    ? `\n已拉取的外部实时 API 上下文（可直接体现在可视化标注中）：\n${options.liveGroundingSnippet.trim()}`
    : "";
  const anchorBlock = formatFactAnchorForPrompt(options?.sharedFactAnchor);

  return {
    system: SYSTEM_PROMPT,
    user: `用户需求：${userPrompt}
任务标题：${intent.taskTitle} | 领域：${intent.taskDomain} | 象限：${intent.quadrantAssessment.quadrant}（效率 ${intent.quadrantAssessment.efficiencyScore}/10 · 内容 ${intent.quadrantAssessment.contentScore}/10）
核心待解问题：${intent.fiveQuestions.coreProblem}
关键实体约束：${entitiesSummary.length > 0 ? entitiesSummary.join("；") : "无显式数值约束"}
用户下一步动作：${intent.fiveQuestions.nextActions.slice(0, 3).join(" / ")}
待决策变量与候选范围：${JSON.stringify(decisionsSummary)}
${hwNote}
${layoutSummary}${anchorBlock}
可用实时状态模型 stateModel：${JSON.stringify(
      widgetPlan.stateModel.map((s) => ({
        key: s.key,
        label: s.label,
        type: s.valueType,
        defaultValue: s.defaultValue,
      })),
    )}
左轨与标准控件清单（你可通过 ctx.liveData[widget.id] 直接读取它们实时算出的 metrics / segments / series / sliders / options / stops）：
${JSON.stringify(widgetSummary)}${groundingBlock}`,
  };
}
