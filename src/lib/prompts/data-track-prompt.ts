import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { PromptPair } from "@/lib/schemas/pipeline";
import {
  formatFactAnchorForPrompt,
  type SharedFactAnchor,
} from "@/lib/pipeline/fact-audit";

const INTERACTIVE_CONTROL_TYPES = new Set([
  "parameter_slider",
  "segmented_toggle",
  "stepper_toggle_group",
  "date_time_picker",
  "form_group",
  "filter_bar",
  "tab_switcher",
  "checklist_panel",
]);

export function widgetPlanNeedsDynamicCompute(
  widgetPlan: WidgetPlanResult,
): boolean {
  const hasControl = widgetPlan.widgets.some((w) =>
    INTERACTIVE_CONTROL_TYPES.has(w.componentType),
  );
  const hasDisplay = widgetPlan.widgets.some(
    (w) =>
      w.interactionRole === "display" &&
      w.componentType !== "header_summary",
  );
  if (!hasControl || !hasDisplay) return false;
  // Either stateModel has bindings OR there is a checklist/tab/filter/slider that should reactively drive display widgets
  return (
    widgetPlan.stateModel.length > 0 ||
    widgetPlan.widgets.some((w) =>
      [
        "parameter_slider",
        "segmented_toggle",
        "stepper_toggle_group",
        "tab_switcher",
        "filter_bar",
        "checklist_panel",
      ].includes(w.componentType),
    )
  );
}

/**
 * Exact native JSON payload shapes expected by LiveUiRenderer.tsx for all 25 standard widgets.
 * Output as NATIVE JSON objects (zero escaped JSON-in-JSON strings) to cut ~30% tokens & eliminate quoting errors.
 */
export const WIDGET_DATA_SHAPES_GUIDE = `
- \`header_summary\`: \`{ "title": string, "subtitle": string, "tags": string[] }\`
- \`tab_switcher\`: \`{ "stateKey": string, "tabs": [{ "id": string, "label": string }] }\`
- \`step_progress\`: \`{ "steps": [{ "id": string, "title": string, "status": "done"|"active"|"pending", "desc"?: string }] }\`
- \`filter_bar\`: \`{ "facets": [{ "key": string, "label": string, "options": [{ "value": string, "label": string }] }] }\`
- \`parameter_slider\`: \`{ "sliders": [{ "key": string, "label": string, "min": number, "max": number, "step": number, "unit"?: string }] }\`
- \`segmented_toggle\`: \`{ "stateKey": string, "options": [{ "value": string, "label": string }] }\`（窄槽≤3项，每项2~3字）
- \`stepper_toggle_group\`: \`{ "steppers"?: [{ "key": string, "label": string, "min": number, "max": number, "step"?: number, "unit"?: string }], "toggles"?: [{ "key": string, "label": string, "desc"?: string }] }\`
- \`date_time_picker\`: \`{ "stateKey": string, "mode"?: "date"|"time"|"datetime", "label"?: string, "quickPresets"?: [{ "label": string, "value": string }], "timeSlots"?: string[], "timeStateKey"?: string }\`
- \`form_group\`: \`{ "fields": [{ "key": string, "label": string, "inputType": "text"|"number"|"select", "placeholder"?: string, "options"?: [{ "value": string, "label": string }] }] }\`
- \`action_bar\`: \`{ "note": string, "resetLabel"?: string, "copyLabel"?: string, "copyText"?: string }\`
- \`kpi_metric_row\`: \`{ "metrics": [{ "label": string, "value": string, "delta"?: string, "tone"?: "accent"|"positive"|"warning"|"neutral" }] }\`
- \`comparison_table\`: \`{ "columns": string[], "highlightCol"?: number, "rows": [{ "dimension": string, "values": string[], "category"?: string }] }\`
- \`item_card_grid\`: \`{ "items": [{ "title": string, "subtitle": string, "badge"?: string, "tags"?: string[], "category"?: string }] }\`
- \`timeline_schedule\`: \`{ "items": [{ "time": string, "title": string, "location"?: string, "duration"?: string, "note"?: string }], "stateKey"?: string, "days"?: { "<tabId>": Item[] } }\`
- \`key_value_details\`: \`{ "pairs": [{ "label": string, "value": string, "stateKey"?: string, "hint"?: string, "category"?: string }] }\`
- \`markdown_brief\`: \`{ "heading": string, "bullets": string[], "conclusion"?: string }\`
- \`checklist_panel\`: \`{ "stateKey"?: string, "items": [{ "id": string, "label": string, "checked": boolean, "category"?: string }] }\`（勾选时自动向 \`state[stateKey]\` 写已勾 IDs 数组，并同步写 \`state[stateKey+"_count"]\`、\`state[stateKey+"_total"]\`、\`state[stateKey+"_pct"]\` 供下游 KPI/进度环实时联动！）
- \`disclosure_sheet\`: \`{ "summary"?: string, "triggerLabel"?: string, "groups": [{ "id"?: string, "title": string, "subtitle"?: string, "badge"?: string, "content"?: string, "category"?: string, "details"?: [{ "label": string, "value": string }], "defaultOpen"?: boolean }] }\`
- \`media_gallery\`: \`{ "aspectRatio"?: "4:3"|"16:9"|"1:1", "caption"?: string, "stateKey"?: string, "searchQuery"?: string, "items": [{ "id"?: string, "value"?: string, "title": string, "subtitle"?: string, "badge"?: string, "meta"?: string, "category"?: string, "imageUrl"?: string, "sourceLabel"?: string, "visualTag"?: string, "annotations"?: [{ "label": string, "value": string }] }] }\`（若上下文提供了【Web 实景图片搜索】URL，必须原样填入 \`imageUrl\`，绝不编造虚假 URL；点击图卡可写入 \`stateKey\` 联动其他组件，也可按 \`category\` 响应上游 Tab/筛选！）
- \`bar_line_chart\`: \`{ "chartType": "bar", "subtitle"?: string, "legend": [string, string?], "series": [{ "label": string, "value": number, "secondary"?: number }] }\`
- \`donut_breakdown_chart\`: \`{ "centerValue"?: string, "centerLabel"?: string, "segments": [{ "label": string, "value": number, "color": "#1d4ed8"|"#3b82f6"|"#10b981"|"#f59e0b" }] }\`
- \`gauge_activity_ring\`: \`{ "style"?: "ring"|"linear", "centerLabel"?: string, "centerValue"?: string, "rings": [{ "label": string, "value": number, "max": number, "displayValue"?: string, "unit"?: string, "tone"?: "accent"|"positive"|"warning"|"danger" }] }\`
- \`map_route_placeholder\`: \`{ "centerLabel": string, "stops": [{ "order": number, "name": string, "area": string, "lat": number, "lng": number, "note"?: string }], "stateKey"?: string, "routes"?: { "<tabId>": Stop[] } }\`（务必为每个站点填真实近似经纬度 \`lat\`/\`lng\`，用于 2D 交互地图投影与里程计算）
- \`calendar_agenda\`: \`{ "days": string[], "events": [{ "day": string, "timeRange": string, "title": string, "track": string, "owner": string, "conflict"?: boolean }] }\`
- \`alert_callout\`: \`{ "severity": "info"|"warning", "title": string, "message": string }\`
`.trim();

export const DATA_TRACK_COMPACT_SCHEMA_HINT = `仅输出一个合法 JSON 对象（严禁使用转义 JSON 字符串，直接输出原生对象）：
{
  "engine": "static_json" | "browser_js" | "python_sandbox",
  "computeProfile": "none" | "dynamic_js",
  "initialState": { "<stateKey>": <初始值> },
  "widgetData": [
    { "widgetId": "<widget.id>", "payload": { ...该组件原生JSON结构... } }
  ],
  "computeScript": "",
  "pythonScript": "",
  "pythonOutputNote": ""
}`;

export const DYNAMIC_DATA_TRACK_COMPACT_SCHEMA_HINT = `仅输出一个合法 JSON 对象（严禁转义 payload；必须提供真实可执行的 computeScript 纯 JS 函数体）：
{
  "engine": "browser_js",
  "computeProfile": "dynamic_js",
  "initialState": { "<stateKey>": <初始数字、字符串或数组> },
  "widgetData": [
    { "widgetId": "<widget.id>", "payload": { ...该组件原生JSON结构... } }
  ],
  "computeScript": "const x = helpers.num(state.key, 10); ... return { <displayWidgetId>: { ...更新后的原生payload... } };",
  "pythonScript": "",
  "pythonOutputNote": ""
}`;

const STATIC_SYSTEM_PROMPT = `你是 AUI 左轨「数据与算力 Agent」（绝不碰 HTML/CSS）。
直接输出**原生 JSON 对象**（\`payload\` 直接写对象，不要转义成字符串！）。

## 各组件 \`payload\` 原生结构
${WIDGET_DATA_SHAPES_GUIDE}

## 严格规范
1. 纯信息/简报场景：\`engine\` 填 \`"static_json"\`，\`computeProfile\` 填 \`"none"\`，\`computeScript\` 填 \`""\`。
2. \`initialState\` 用原生键值对对象给出全部 \`stateModel\` 初始值。
3. **100% 覆盖**：必须为全部 \`widget.id\` 各输出恰好 1 条 \`{ "widgetId", "payload": { ... } }\`，不可遗漏。
4. 若有 \`tab_switcher\` / \`segmented_toggle\` / \`filter_bar\`，为相关展示组件填充 \`days\` / \`routes\` / \`views\`（按 tabId 映射）或给条目打上 \`category\` 标签，确保点击即可实时切换。
5. 若上下文提供了【Web 实景图片搜索】的真实 HTTPS URL，必须直接填入 \`media_gallery.items[].imageUrl\`，绝不编造不存在的图片 URL。
6. **事实与日期严格一致**：严格沿用提示中的当前真实日期与权威事实基线（严禁写 2024/2025 过时年份或与 API 冲突的数值）。`;

const DYNAMIC_SYSTEM_PROMPT = `你是 AUI 左轨「数据与动态算力 Agent」（后端公式与实时联动工程师，绝不碰 HTML/CSS）。
直接输出**原生 JSON 对象**，同时为**全部交互控件**编写**真实可执行的纯 JS 实时重算函数体 \`computeScript\`**，让用户拖动任意滑块、切换任意 Tab/分段、筛选下拉框、增减步进器、选择日期或**勾选 \`checklist_panel\` 清单项**时，页面 KPI/图表/进度环/表格/简报/图库立刻实时联动更新！

## 各组件 \`payload\` 原生结构
${WIDGET_DATA_SHAPES_GUIDE}

## \`computeScript\` 沙箱契约（服务端会自动编译、用 initialState 水合初始数据并逐一模拟操作验算！）
1. \`engine\` 填 \`"browser_js"\`（若需 Python 建模填 \`"python_sandbox"\`，仍须填 \`computeScript\`），\`computeProfile\` 填 \`"dynamic_js"\`。
2. **严禁重复写两遍数据（提速关键）**：
   - \`widgetData\` 只写**控制控件**（滑块/步进/分段/Tab/筛选/清单/表单）、\`header_summary\`、纯静态控件（含 \`media_gallery\` 真实图片 URL）以及计算型控件的**静态骨架**（如表格 \`{ "columns": [...] }\`、图表 \`{ "chartType":"bar", "legend":[...] }\`、KPI 可写 \`{}\`）；
   - **所有动态数值/行/曲线/切换内容统一放在 \`computeScript\` 里算一次**，服务端会自动执行 \`computeScript(initialState)\` 水合初始画面！
3. **全控件实时响应规则**：
   - \`parameter_slider\` / \`stepper_toggle_group\` / \`form_group\`：读 \`helpers.num(state.<key>, def)\` / \`helpers.bool(state.<key>, def)\` 重算指标与图表；
   - \`tab_switcher\` / \`segmented_toggle\` / \`filter_bar\`：读 \`helpers.str(state.<key>, def)\` 分支切换展示数据（KPI/表格/简报/图库/时间轴/地图全部联动，绝不出现“点了 Tab 页面不动”！）；
   - \`checklist_panel\`：给该控件设置 \`stateKey\`（如 \`"prepChecks"\`），勾选时宿主会自动更新 \`state[stateKey]\`（已勾 ID 数组）、\`state[stateKey + "_count"]\`、\`state[stateKey + "_total"]\` 与 \`state[stateKey + "_pct"]\`，在 \`computeScript\` 中读取这些值实时更新进度环（\`gauge_activity_ring\`）、KPI 或提醒卡！
   - \`media_gallery\`：若勾选或切换上游 Tab/筛选，可在 \`computeScript\` 中过滤或高亮 \`base[galleryId].items\`，切记保留原始合法 \`imageUrl\`！
4. \`computeScript\` 保持**简洁紧凑（12~28 行）**，可用参数仅 \`(state, base, helpers)\`：
   - \`state\` 键名必须与 \`initialState\` 及控件 \`key\` / \`stateKey\` **逐字一致**；
   - \`helpers\`：\`{ num(v,def), str(v,def), bool(v,def), clamp(v,min,max), round(v,d), fmt(v,d), fmtYuan(v), fmtWan(v), pct(a,b,d) }\`。
5. 必须 \`return { <displayWidgetId>: { ...符合原生结构的更新字段... } }\`，更新所有依赖状态的展示控件（会与 \`base[widgetId]\` 浅合并）。
6. **安全零错**：禁用 \`window/document/fetch/eval/Function/this/globalThis/process\` 与无限循环；除法用 \`Math.max(1, ...)\` 防 \`NaN\`/\`Infinity\`；日期与核心数值严格对齐【权威跨硬件事实基线】。`;

export function buildDataTrackPrompt(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  liveGroundingSnippet?: string,
  sharedFactAnchor?: SharedFactAnchor,
): PromptPair {
  const requiredIds = widgetPlan.widgets.map((w) => w.id);
  const needsDynamic = widgetPlanNeedsDynamicCompute(widgetPlan);
  const displayIds = widgetPlan.widgets
    .filter(
      (w) =>
        w.interactionRole === "display" &&
        w.componentType !== "header_summary",
    )
    .map((w) => w.id);
  const hwId = intent.hardwareAdaptation?.hardware ?? "default";
  const hwHint =
    hwId === "ai_glasses_rgb"
      ? `\n目标硬件：Meta Ray-Ban Display 光学 HUD（文案极致简短一眼扫读，主动直出全部关键判定与数值，严禁默认用户语音追问）`
      : hwId === "android_xr_glasses"
        ? `\n目标硬件：Android XR AI 眼镜 Jetpack Compose Glimmer（简练高对比一眼扫读，主动视觉全显，适配镜腿滑动与 Gemini 语音）`
        : hwId === "pico_os_6"
          ? `\n目标硬件：PICO OS 6 Cloud Crystal 40+ PPD 空间毛玻璃多栏窗（高信息密度、结构清晰，适配眼动注视捏合与键鼠）`
          : hwId === "smartphone"
            ? `\n目标硬件：iPhone 18 Pro 6.3" XDR 竖屏（文案精炼、单手易读易点，适配灵动岛 Live Activity）`
            : "";

  const anchorBlock = formatFactAnchorForPrompt(sharedFactAnchor);

  return {
    system: needsDynamic ? DYNAMIC_SYSTEM_PROMPT : STATIC_SYSTEM_PROMPT,
    user: `需求：${userPrompt}
标题：${intent.taskTitle} | 象限：${intent.quadrantAssessment.quadrant} | 引擎：${needsDynamic ? "browser_js (必须产出 computeScript)" : widgetPlan.dataContract.computeEngine}${hwHint}${anchorBlock}
状态键（initialState、控件 key/stateKey、computeScript 三处必须逐字一致）：${JSON.stringify(widgetPlan.stateModel.map((s) => ({ k: s.key, t: s.valueType, d: s.defaultValue })))}
控件（共 ${requiredIds.length} 个，全部必须逐一产出）：${JSON.stringify(
      widgetPlan.widgets.map((w) => ({
        id: w.id,
        type: w.componentType,
        title: w.title,
        reads: w.readsState,
        writes: w.writesState,
      })),
    )}
必含 widgetId：${requiredIds.join(", ")}${
      needsDynamic && displayIds.length > 0
        ? `\ncomputeScript 须随所有交互控件（滑块/Tab/切换/筛选/勾选）实时重算的展示 widgetId：${displayIds.join(", ")}`
        : ""
    }${liveGroundingSnippet ?? ""}`,
  };
}
