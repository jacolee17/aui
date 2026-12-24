import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { PromptPair } from "@/lib/schemas/pipeline";

export const CUSTOM_SLOT_COMPACT_SCHEMA_HINT = `仅输出一个合法 JSON 对象：
{
  "title": "<定制视觉模块短标题，6~14字>",
  "subtitle": "<一句话说明该定制组件如何增强体验>",
  "placement": "hero_top" | "after_primary" | "bottom_panel",
  "heightPx": 230,
  "boundStateKeys": ["<读取或反向修改的 stateKey>"],
  "designConcept": "<一句话视觉隐喻说明>",
  "html": "<语义 HTML + 内联 SVG 骨架，严禁含 <script>/<iframe>/on*= 事件属性与外链 URL>",
  "css": "<精简现代 Apple HIG 风格 CSS，优先用 var(--aui-accent)/var(--aui-accent-soft)/var(--aui-surface)/var(--aui-border)/var(--aui-ink)>",
  "js": "window.__AUI_RENDER__ = function(ctx) { var state = ctx.state || {}; var patchState = ctx.patchState; ... };"
}`;

const SYSTEM_PROMPT = `你是 AUI 路线 B 的独立右轨「前端定制槽位代码 Agent」（高表现力交互式 UI 与 SVG 动效工程师，与左轨算力 Agent 并发执行）。
你的任务不是重复画表格或普通表单（那些已由 20 个标准组件负责），而是针对当前领域设计 **1 个高辨识度、可与宿主状态双向实时联动的定制交互可视化组件**（例如：SVG 动态仪表盘/能量环/餐盘配比图/炭火热度刻度/税率跃迁标尺/路线节奏仪表），运行在隔离的 HTML5 iframe 沙箱中。

## 宿主通信契约（必须遵守）
1. 在 \`js\` 中定义全局函数 \`window.__AUI_RENDER__ = function(ctx) { ... }\`：
   - \`ctx.state\`：宿主全部实时状态键值对象（键名严格对应 \`stateModel\`），用户拖动宿主滑块或切换分段开关时会自动高频调用 \`__AUI_RENDER__\`！
   - \`ctx.liveData\`：左轨最新算出的各标准控件渲染数据（可从中读取 KPI 或计算结果，也可直接基于 \`ctx.state\` 渲染实时图形）；
   - \`ctx.patchState(partialObj)\`：在定制组件内绑定快捷按钮点击事件（用 \`addEventListener\`）反向改写宿主状态（例如一键切换快捷预设档位），实现真正**双向联动**！
2. 首次绑定点击事件请做去重守卫（如 \`if (!window.__auiBound) { window.__auiBound = true; ... }\`），避免每次 \`__AUI_RENDER__\` 重复注册监听器。

## 严格安全与视觉红线
1. **零外链零危险 API**：严禁任何 \`http://\` / \`https://\` 外链、\`<script>\` 标签、\`<iframe>\`、内联 \`onclick=\` 属性、\`fetch\` / \`XMLHttpRequest\` / \`eval\` / \`localStorage\` / \`document.cookie\` / \`window.top\`。
2. **Apple HIG 视觉统一**：使用宿主注入的 CSS 变量 \`var(--aui-accent)\`、\`var(--aui-accent-soft)\`、\`var(--aui-bg)\`、\`var(--aui-surface)\`、\`var(--aui-ink)\`、\`var(--aui-ink-secondary)\`、\`var(--aui-border)\`，数字使用 \`font-variant-numeric: tabular-nums\`，圆角克制、呼吸感强、高度紧凑（190~270px）。
3. **代码精炼极速**：HTML 15~35 行、CSS 20~40 行、JS 20~45 行，确保 0 语法错误且首屏极速输出。`;

export function buildCustomSlotPrompt(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
): PromptPair {
  const hwId = intent.hardwareAdaptation?.hardware ?? "default";
  const hwNote =
    hwId === "ai_glasses_rgb"
      ? "目标硬件：Meta Ray-Ban Display 单目 600×600 暗色 HUD（背景深色高对比，只保留 1 个极简环形/仪表核心视觉，高度控制在 170~200px）"
      : hwId === "smartphone"
        ? "目标硬件：iPhone 18 Pro 6.3\" 单列竖屏（卡片紧凑、按钮 ≥36px 方便单手拇指点按，高度 210~260px）"
        : "目标硬件：桌面宽画布（支持左右分栏视觉图 + 交互快捷预设胶囊，高度 210~260px）";

  return {
    system: SYSTEM_PROMPT,
    user: `用户需求：${userPrompt}
任务标题：${intent.taskTitle} | 领域：${intent.taskDomain} | 象限：${intent.quadrantAssessment.quadrant}
${hwNote}
可用实时状态键（可读写）：${JSON.stringify(
      widgetPlan.stateModel.map((s) => ({
        key: s.key,
        label: s.label,
        type: s.valueType,
        defaultValue: s.defaultValue,
      })),
    )}
已有标准控件（请与其互补，切勿重复画表格）：${widgetPlan.widgets
      .map((w) => `${w.id}:${w.componentType}(${w.title})`)
      .join(", ")}`,
  };
}
