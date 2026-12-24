import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { PromptPair } from "@/lib/schemas/pipeline";

/**
 * Exact native JSON payload shapes expected by LiveUiRenderer.tsx for all 20 standard widgets.
 * Output as NATIVE JSON objects (zero escaped JSON-in-JSON strings) to cut ~30% tokens & eliminate quoting errors.
 */
export const WIDGET_DATA_SHAPES_GUIDE = `
- \`header_summary\`: \`{ "title": string, "subtitle": string, "tags": string[] }\`
- \`tab_switcher\`: \`{ "stateKey": string, "tabs": [{ "id": string, "label": string }] }\`
- \`step_progress\`: \`{ "steps": [{ "id": string, "title": string, "status": "done"|"active"|"pending", "desc"?: string }] }\`
- \`filter_bar\`: \`{ "facets": [{ "key": string, "label": string, "options": [{ "value": string, "label": string }] }] }\`
- \`parameter_slider\`: \`{ "sliders": [{ "key": string, "label": string, "min": number, "max": number, "step": number, "unit"?: string }] }\`
- \`segmented_toggle\`: \`{ "stateKey": string, "options": [{ "value": string, "label": string }] }\`（窄槽≤3项，每项2~3字）
- \`form_group\`: \`{ "fields": [{ "key": string, "label": string, "inputType": "text"|"number"|"select", "placeholder"?: string, "options"?: [{ "value": string, "label": string }] }] }\`
- \`action_bar\`: \`{ "note": string, "resetLabel"?: string, "copyLabel"?: string, "copyText"?: string }\`
- \`kpi_metric_row\`: \`{ "metrics": [{ "label": string, "value": string, "delta"?: string, "tone"?: "accent"|"positive"|"warning"|"neutral" }] }\`
- \`comparison_table\`: \`{ "columns": string[], "highlightCol"?: number, "rows": [{ "dimension": string, "values": string[] }] }\`
- \`item_card_grid\`: \`{ "items": [{ "title": string, "subtitle": string, "badge"?: string, "tags"?: string[] }] }\`
- \`timeline_schedule\`: \`{ "items": [{ "time": string, "title": string, "location"?: string, "duration"?: string, "note"?: string }], "stateKey"?: string, "days"?: { "<tabId>": Item[] } }\`
- \`key_value_details\`: \`{ "pairs": [{ "label": string, "value": string, "stateKey"?: string, "hint"?: string }] }\`
- \`markdown_brief\`: \`{ "heading": string, "bullets": string[], "conclusion"?: string }\`
- \`checklist_panel\`: \`{ "items": [{ "id": string, "label": string, "checked": boolean }] }\`
- \`bar_line_chart\`: \`{ "chartType": "bar", "subtitle"?: string, "legend": [string, string?], "series": [{ "label": string, "value": number, "secondary"?: number }] }\`
- \`donut_breakdown_chart\`: \`{ "centerValue"?: string, "centerLabel"?: string, "segments": [{ "label": string, "value": number, "color": "#1d4ed8"|"#3b82f6"|"#10b981"|"#f59e0b" }] }\`
- \`map_route_placeholder\`: \`{ "centerLabel": string, "stops": [{ "order": number, "name": string, "area": string }], "stateKey"?: string, "routes"?: { "<tabId>": Stop[] } }\`
- \`calendar_agenda\`: \`{ "days": string[], "events": [{ "day": string, "timeRange": string, "title": string, "track": string, "owner": string, "conflict"?: boolean }] }\`
- \`alert_callout\`: \`{ "severity": "info"|"warning", "title": string, "message": string }\`
`.trim();

export const DATA_TRACK_COMPACT_SCHEMA_HINT = `仅输出一个合法 JSON 对象（严禁使用转义 JSON 字符串，直接输出原生对象）：
{
  "engine": "static_json" | "browser_js" | "python_sandbox",
  "computeProfile": "none",
  "initialState": { "<stateKey>": <初始值> },
  "widgetData": [
    { "widgetId": "<widget.id>", "payload": { ...该组件原生JSON结构... } }
  ],
  "pythonScript": "",
  "pythonOutputNote": ""
}`;

export const DATA_TRACK_SYSTEM_PROMPT = `你是 AUI 左轨「数据与算力引擎」（绝不碰 HTML/CSS）。
直接输出**原生 JSON 对象**（\`payload\` 直接写对象，不要转义成字符串！）。

## 各组件 \`payload\` 原生结构
${WIDGET_DATA_SHAPES_GUIDE}

## 严格规范
1. \`computeProfile\` 填 \`"none"\`，\`engine\` 填 \`"static_json"\`（仅需 Python 建模时填 \`"python_sandbox"\`）。
2. \`initialState\` 用原生键值对对象给出全部 \`stateModel\` 初始值。
3. **100% 覆盖**：必须为全部 \`widget.id\` 各输出恰好 1 条 \`{ "widgetId", "payload": { ... } }\`，不可遗漏。
4. 若有 \`tab_switcher\` 控制 \`timeline_schedule\`/\`map_route_placeholder\`，同步填充 \`days\`/\`routes\` 字典与 \`stateKey\`。
5. **极速紧凑**：表格 4~5 行、清单 4~5 项、文字精炼直给，压低输出 token。`;

export function buildDataTrackPrompt(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
): PromptPair {
  const requiredIds = widgetPlan.widgets.map((w) => w.id);
  return {
    system: DATA_TRACK_SYSTEM_PROMPT,
    user: `需求：${userPrompt}
标题：${intent.taskTitle} | 象限：${intent.quadrantAssessment.quadrant} | 引擎：${widgetPlan.dataContract.computeEngine}
状态：${JSON.stringify(widgetPlan.stateModel.map((s) => ({ k: s.key, d: s.defaultValue })))}
控件（共 ${requiredIds.length} 个，全部必须逐一产出）：${JSON.stringify(
      widgetPlan.widgets.map((w) => ({
        id: w.id,
        type: w.componentType,
        title: w.title,
      })),
    )}
必含 widgetId：${requiredIds.join(", ")}`,
  };
}
