import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { PromptPair } from "@/lib/schemas/pipeline";

/**
 * Exact JSON payload shapes expected by LiveUiRenderer.tsx for all 20 standard widgets.
 * Embedded into the Left-Track prompt so unseen Doubao Seed prompts render immediately with zero glue code.
 */
export const WIDGET_DATA_SHAPES_GUIDE = `
- \`header_summary\`: \`{ "title": string, "subtitle": string, "tags": string[] }\`
- \`tab_switcher\`: \`{ "stateKey": string, "tabs": [{ "id": string, "label": string }] }\`
- \`step_progress\`: \`{ "steps": [{ "id": string, "title": string, "status": "done"|"active"|"pending", "desc"?: string }] }\`
- \`filter_bar\`: \`{ "facets": [{ "key": string, "label": string, "options": [{ "value": string, "label": string }] }] }\`
- \`parameter_slider\`: \`{ "sliders": [{ "key": string, "label": string, "min": number, "max": number, "step": number, "unit"?: string }] }\`
- \`segmented_toggle\`: \`{ "stateKey": string, "options": [{ "value": string, "label": string }] }\`（≥3 项放窄槽时 label 用 2~3 字）
- \`form_group\`: \`{ "fields": [{ "key": string, "label": string, "inputType": "text"|"number"|"select", "placeholder"?: string, "options"?: [{ "value": string, "label": string }] }] }\`
- \`action_bar\`: \`{ "note": string, "resetLabel"?: string, "copyLabel"?: string, "copyText"?: string }\`
- \`kpi_metric_row\`: \`{ "metrics": [{ "label": string, "value": string, "delta"?: string, "tone"?: "accent"|"positive"|"warning"|"neutral" }] }\`
- \`comparison_table\`: \`{ "columns": string[], "highlightCol"?: number, "rows": [{ "dimension": string, "values": string[] }] }\`（values.length === columns.length - 1）
- \`item_card_grid\`: \`{ "items": [{ "title": string, "subtitle": string, "badge"?: string, "score"?: string, "tags"?: string[] }] }\`
- \`timeline_schedule\`: \`{ "items": [{ "time": string, "title": string, "location"?: string, "duration"?: string, "note"?: string }], "stateKey"?: string, "days"?: { "<tabId>": Item[] } }\`
- \`key_value_details\`: \`{ "pairs": [{ "label": string, "value": string, "stateKey"?: string, "hint"?: string }] }\`
- \`markdown_brief\`: \`{ "heading": string, "bullets": string[], "conclusion"?: string }\`
- \`checklist_panel\`: \`{ "items": [{ "id": string, "label": string, "checked": boolean }] }\`
- \`bar_line_chart\`: \`{ "chartType": "bar", "unit"?: string, "subtitle"?: string, "legend": [string, string?], "series": [{ "label": string, "value": number, "secondary"?: number }] }\`
- \`donut_breakdown_chart\`: \`{ "centerValue"?: string, "centerLabel"?: string, "segments": [{ "label": string, "value": number, "color": "#1d4ed8"|"#3b82f6"|"#10b981"|"#f59e0b" }] }\`
- \`map_route_placeholder\`: \`{ "centerLabel": string, "stops": [{ "order": number, "name": string, "area": string }], "stateKey"?: string, "routes"?: { "<tabId>": Stop[] } }\`
- \`calendar_agenda\`: \`{ "days": string[], "events": [{ "day": string, "timeRange": string, "title": string, "track": string, "owner": string, "conflict"?: boolean }] }\`
- \`alert_callout\`: \`{ "severity": "info"|"warning", "title": string, "message": string }\`
`.trim();

export const DATA_TRACK_SYSTEM_PROMPT = `你是 AUI 双轨架构的「左轨 · 数据与算力引擎（Data / Compute Worker）」。
你的职责是**完全不碰任何 HTML / CSS / DOM**，仅根据阶段 1 五问拆解与阶段 2 的 \`dataContract\`，输出可直接注入右侧 \`LiveUiRenderer\` 标准组件的纯 JSON 数据（\`DataTrackPayload\`）。

## 各标准组件 \`widgetData[].payloadJson\` 精确格式
${WIDGET_DATA_SHAPES_GUIDE}

## 严格规范
1. 对于未预设前端公式的新需求，请将 \`computeProfile\` 设为 \`"none"\`，\`engine\` 设为 \`"static_json"\`（或需要 Python 建模时设为 \`"python_sandbox"\` 并提供读取 \`sys.stdin\` JSON、向 \`sys.stdout\` 输出 JSON 的无外部依赖 Python 3 脚本）；否则保持 \`pythonScript: ""\`, \`pythonOutputNote: ""\`。
2. \`initialState\` 列出所有 \`stateModel\` 键的初始 JSON 序列化值（如数字 \`"6"\`、字符串 \`"\\"day1\\""\`）。
3. **100% 控件覆盖与合法 JSON**：必须为阶段 2 的**每一个** \`widget.id\` 生成**恰好 1 条** \`widgetData\`，且 \`payloadJson\` 必须是单行无多余尾缀的严格合法 JSON 字符串（将被 \`JSON.parse\` 严格校验）。
4. 若存在 \`tab_switcher\` 控制 \`timeline_schedule\` 或 \`map_route_placeholder\`，请同步填充 \`days\` / \`routes\` 字典与对应 \`stateKey\`，让前端无需额外函数即可开箱切换。
5. **紧凑提速**：表格控制在 4~6 行、列表/清单控制在 4~6 项，文案精炼直接，减少不必要输出 token。`;

export function buildDataTrackPrompt(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
): PromptPair {
  const requiredIds = widgetPlan.widgets.map((w) => w.id);
  return {
    system: DATA_TRACK_SYSTEM_PROMPT,
    user: `用户需求：${userPrompt}
任务标题：${intent.taskTitle}
象限：${intent.quadrantAssessment.quadrant}
计算引擎契约：${widgetPlan.dataContract.computeEngine}
状态模型：${JSON.stringify(widgetPlan.stateModel)}
数据契约字段：${JSON.stringify(widgetPlan.dataContract.outputFields)}
控件列表（共 ${requiredIds.length} 个，全部必须逐一产出 widgetData）：${JSON.stringify(
      widgetPlan.widgets.map((w) => ({
        id: w.id,
        type: w.componentType,
        title: w.title,
        propsSummary: w.propsSummary,
      })),
    )}

必须覆盖的 widgetId 列表（缺一不可、不可重复）：${requiredIds.join(", ")}
请输出严格符合 DataTrackPayloadSchema 的左轨紧凑数据。`,
  };
}
