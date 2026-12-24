import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { PromptPair } from "@/lib/schemas/pipeline";

const INTERACTIVE_CONTROL_TYPES = new Set([
  "parameter_slider",
  "segmented_toggle",
  "stepper_toggle_group",
  "date_time_picker",
  "form_group",
  "filter_bar",
  "tab_switcher",
]);

export function widgetPlanNeedsDynamicCompute(
  widgetPlan: WidgetPlanResult,
): boolean {
  if (widgetPlan.stateModel.length === 0) return false;
  const hasControl = widgetPlan.widgets.some((w) =>
    INTERACTIVE_CONTROL_TYPES.has(w.componentType),
  );
  const hasDisplay = widgetPlan.widgets.some(
    (w) =>
      w.interactionRole === "display" &&
      w.componentType !== "header_summary",
  );
  return hasControl && hasDisplay;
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
- \`comparison_table\`: \`{ "columns": string[], "highlightCol"?: number, "rows": [{ "dimension": string, "values": string[] }] }\`
- \`item_card_grid\`: \`{ "items": [{ "title": string, "subtitle": string, "badge"?: string, "tags"?: string[] }] }\`
- \`timeline_schedule\`: \`{ "items": [{ "time": string, "title": string, "location"?: string, "duration"?: string, "note"?: string }], "stateKey"?: string, "days"?: { "<tabId>": Item[] } }\`
- \`key_value_details\`: \`{ "pairs": [{ "label": string, "value": string, "stateKey"?: string, "hint"?: string }] }\`
- \`markdown_brief\`: \`{ "heading": string, "bullets": string[], "conclusion"?: string }\`
- \`checklist_panel\`: \`{ "items": [{ "id": string, "label": string, "checked": boolean }] }\`
- \`disclosure_sheet\`: \`{ "summary"?: string, "triggerLabel"?: string, "groups": [{ "id"?: string, "title": string, "subtitle"?: string, "badge"?: string, "content"?: string, "details"?: [{ "label": string, "value": string }], "defaultOpen"?: boolean }] }\`
- \`media_gallery\`: \`{ "aspectRatio"?: "4:3"|"16:9"|"1:1", "caption"?: string, "items": [{ "id"?: string, "title": string, "subtitle"?: string, "badge"?: string, "meta"?: string, "imageUrl"?: string, "visualTag"?: string, "annotations"?: [{ "label": string, "value": string }] }] }\`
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
  "initialState": { "<stateKey>": <初始数字或字符串> },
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
4. 若有 \`tab_switcher\` 控制 \`timeline_schedule\`/\`map_route_placeholder\`，同步填充 \`days\`/\`routes\` 字典与 \`stateKey\`。
5. **极速紧凑**：表格 4~5 行、清单 4~5 项、文字精炼直给，压低输出 token。`;

const DYNAMIC_SYSTEM_PROMPT = `你是 AUI 左轨「数据与动态算力 Agent」（后端公式与逻辑工程师，绝不碰 HTML/CSS）。
直接输出**原生 JSON 对象**，同时为交互控件编写**真实可执行的纯 JS 实时重算函数体 \`computeScript\`**，让用户拖动任意滑块、切换任意选项或修改表单时，页面指标/表格/图表立刻按真实领域公式重算！

## 各组件 \`payload\` 原生结构
${WIDGET_DATA_SHAPES_GUIDE}

## \`computeScript\` 沙箱契约（服务端会自动编译、用 initialState 水合初始数据并做参数变动验算！）
1. \`engine\` 填 \`"browser_js"\`（若需 Python 建模填 \`"python_sandbox"\`，仍须填 \`computeScript\`），\`computeProfile\` 填 \`"dynamic_js"\`。
2. **严禁重复写两遍数据（提速关键）**：
   - \`widgetData\` 只写**控制控件**（滑块/分段/表单/筛选/标签）、\`header_summary\`、纯静态控件以及计算型控件的**静态骨架**（如表格的 \`{ "columns": [...] }\`、图表的 \`{ "chartType":"bar", "legend":[...] }\`、KPI 可直接写 \`{}\`）；
   - **所有动态数值/行/曲线/清单统一放在 \`computeScript\` 里算一次**，服务端会自动执行 \`computeScript(initialState)\` 水合初始画面！
3. \`computeScript\` 保持**极简紧凑（10~22 行）**，可用参数仅 \`(state, base, helpers)\`：
   - \`state\` 键名必须与 \`initialState\` 及控件 \`sliders[].key\` / \`steppers[].key\` / \`toggles[].key\` / \`stateKey\` / \`timeStateKey\` / \`fields[].key\` **逐字一致**；
   - \`helpers\`：\`{ num(v,def), str(v,def), bool(v,def), clamp(v,min,max), round(v,d), fmt(v,d), fmtYuan(v), fmtWan(v), pct(a,b,d) }\`。
4. 必须 \`return { <displayWidgetId>: { ...符合原生结构的更新字段... } }\`，更新所有依赖状态的展示控件（会与 \`base[widgetId]\` 浅合并）。
5. **安全零错**：禁用 \`window/document/fetch/eval/Function/this/globalThis/process\` 与无限循环；除法用 \`Math.max(1, ...)\` 防 \`NaN\`/\`Infinity\`。
6. 精简示例：
\`\`\`js
const n = helpers.clamp(helpers.num(state.people, 4), 1, 20);
const g = helpers.round(n * 350);
const c = helpers.round((g / 500) * 48);
return {
  w_kpi: { metrics: [{ label: "鲜羊肉", value: g + "g", delta: n + "人", tone: "accent" }, { label: "预估费用", value: helpers.fmtYuan(c), tone: "neutral" }] },
  w_table: { rows: [{ dimension: "鲜羊肉", values: [g + "g", helpers.fmtYuan(c)] }] }
};
\`\`\`

## 其他严格规范
1. \`widgetData\` 须包含全部 \`widget.id\`（计算型展示控件可写静态骨架 \`{}\` 或 \`{"columns":[...]}\` 由 \`computeScript\` 填充），控制控件 \`key\`/\`stateKey\` 与 \`initialState\`、\`computeScript\` 三处逐字一致。
2. 表格 4~5 行、清单 4~5 项、代码短小精炼，最大化降低输出 token。`;

export function buildDataTrackPrompt(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  liveGroundingSnippet?: string,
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
      ? `\n目标硬件：Meta Ray-Ban Display + Neural Band 单目 600×600 HUD（文案极致简短一眼扫读；自然体现 12MP RGB 镜头第一视角识别结果与 Neural Band 轻捏/滑动微调，避免手填长表单）`
      : hwId === "smartphone"
        ? `\n目标硬件：iPhone 18 Pro（6.3\" XDR 竖屏 + A20 Pro 端侧算力 + 全 48MP Visual Intelligence / LiDAR + 缩小版灵动岛，文案精炼适合单手操作与实时活动挂起）`
        : "";

  return {
    system: needsDynamic ? DYNAMIC_SYSTEM_PROMPT : STATIC_SYSTEM_PROMPT,
    user: `需求：${userPrompt}
标题：${intent.taskTitle} | 象限：${intent.quadrantAssessment.quadrant} | 引擎：${needsDynamic ? "browser_js (必须产出 computeScript)" : widgetPlan.dataContract.computeEngine}${hwHint}
状态键（三处键名必须逐字一致）：${JSON.stringify(widgetPlan.stateModel.map((s) => ({ k: s.key, t: s.valueType, d: s.defaultValue })))}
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
        ? `\ncomputeScript 须随状态实时重算的展示 widgetId：${displayIds.join(", ")}`
        : ""
    }${liveGroundingSnippet ?? ""}`,
  };
}
