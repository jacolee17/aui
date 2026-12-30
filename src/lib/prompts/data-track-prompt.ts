import type { WidgetType } from "@/lib/catalog/components";
import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { PromptPair } from "@/lib/schemas/pipeline";
import {
  formatFactAnchorForPrompt,
  type SharedFactAnchor,
} from "@/lib/pipeline/fact-audit";

const FORMULA_CONTROL_TYPES = new Set<WidgetType>([
  "parameter_slider",
  "stepper_toggle_group",
  "date_time_picker",
  "form_group",
]);

const VIEW_SWITCH_CONTROL_TYPES = new Set<WidgetType>([
  "tab_switcher",
  "segmented_toggle",
  "filter_bar",
]);

const NUMERIC_CHART_TYPES = new Set<WidgetType>([
  "bar_line_chart",
  "donut_breakdown_chart",
  "gauge_activity_ring",
]);

/**
 * Determines whether Hop 2 truly requires a dynamic JS `computeScript`:
 * - Required for formula/numeric/form controls (`parameter_slider`, `stepper_toggle_group`, `date_time_picker`, `form_group`),
 *   explicit computeEngine (`browser_js`/`python_sandbox`), reactive checklists feeding KPIs/rings,
 *   or view-switch controls driving numeric charts.
 * - NOT required for pure static view/category switching (`tab_switcher`/`segmented_toggle`/`filter_bar` with `computeEngine: "none"`),
 *   which `LiveUiRenderer` handles natively via declarative `views`/`days`/`routes`/`category` with zero JS failure/retry risk.
 */
export function widgetPlanNeedsDynamicCompute(
  widgetPlan: WidgetPlanResult,
): boolean {
  const hasDisplay = widgetPlan.widgets.some(
    (w) =>
      w.interactionRole === "display" &&
      w.componentType !== "header_summary",
  );
  if (!hasDisplay) return false;

  const hasFormulaControl = widgetPlan.widgets.some((w) =>
    FORMULA_CONTROL_TYPES.has(w.componentType),
  );
  if (hasFormulaControl) return true;

  const hasChecklist = widgetPlan.widgets.some(
    (w) => w.componentType === "checklist_panel",
  );
  const hasViewSwitch = widgetPlan.widgets.some((w) =>
    VIEW_SWITCH_CONTROL_TYPES.has(w.componentType),
  );
  if (!hasChecklist && !hasViewSwitch) return false;

  // Explicit compute engine requested by Phase 1 (e.g., calculations/simulations)
  if (widgetPlan.dataContract.computeEngine !== "none") {
    return true;
  }

  // Reactive checklist driving downstream display widgets
  if (
    hasChecklist &&
    widgetPlan.widgets.some(
      (w) =>
        w.componentType === "checklist_panel" &&
        w.writesState.length > 0 &&
        widgetPlan.widgets.some(
          (other) =>
            other.id !== w.id &&
            other.readsState.some((rk) => w.writesState.includes(rk)),
        ),
    )
  ) {
    return true;
  }

  // View switch driving numeric chart recalculation (charts don't use category filtering)
  if (
    hasViewSwitch &&
    widgetPlan.stateModel.length > 0 &&
    widgetPlan.widgets.some(
      (w) =>
        NUMERIC_CHART_TYPES.has(w.componentType) && w.readsState.length > 0,
    )
  ) {
    return true;
  }

  return false;
}

const WIDGET_DATA_SHAPE_MAP: Record<WidgetType, string> = {
  header_summary:
    '- `header_summary`: `{ "title": string, "subtitle": string, "tags": string[] }`',
  tab_switcher:
    '- `tab_switcher`: `{ "stateKey": string, "tabs": [{ "id": string, "label": string }] }`',
  step_progress:
    '- `step_progress`: `{ "steps": [{ "id": string, "title": string, "status": "done"|"active"|"pending", "desc"?: string }] }`',
  filter_bar:
    '- `filter_bar`: `{ "facets": [{ "key": string, "label": string, "options": [{ "value": string, "label": string }] }] }`',
  parameter_slider:
    '- `parameter_slider`: `{ "sliders": [{ "key": string, "label": string, "min": number, "max": number, "step": number, "unit"?: string }] }`',
  segmented_toggle:
    '- `segmented_toggle`: `{ "stateKey": string, "options": [{ "value": string, "label": string }] }`（窄槽≤3项，每项2~3字）',
  stepper_toggle_group:
    '- `stepper_toggle_group`: `{ "steppers"?: [{ "key": string, "label": string, "min": number, "max": number, "step"?: number, "unit"?: string }], "toggles"?: [{ "key": string, "label": string, "desc"?: string }] }`',
  date_time_picker:
    '- `date_time_picker`: `{ "stateKey": string, "mode"?: "date"|"time"|"datetime", "label"?: string, "quickPresets"?: [{ "label": string, "value": string }], "timeSlots"?: string[], "timeStateKey"?: string }`',
  form_group:
    '- `form_group`: `{ "fields": [{ "key": string, "label": string, "inputType": "text"|"number"|"select", "placeholder"?: string, "options"?: [{ "value": string, "label": string }] }] }`',
  action_bar:
    '- `action_bar`: `{ "note": string, "resetLabel"?: string, "copyLabel"?: string, "copyText"?: string }`',
  kpi_metric_row:
    '- `kpi_metric_row`: `{ "metrics": [{ "label": string, "value": string, "delta"?: string, "tone"?: "accent"|"positive"|"warning"|"neutral" }], "stateKey"?: string, "views"?: { "<optionVal>": { "metrics": [...] } } }`',
  comparison_table:
    '- `comparison_table`: `{ "columns": string[], "highlightCol"?: number, "rows": [{ "dimension": string, "values": string[], "category"?: string }], "stateKey"?: string, "views"?: { "<optionVal>": { "columns"?: string[], "rows": [...] } } }`（双对象 A vs B 优先 `columns:["维度","A","B"]`；数值用规范单位如 `10~17°C`/`20%`/`4.9分`/`¥250` 以触发区间条与对比条）',
  item_card_grid:
    '- `item_card_grid`: `{ "items": [{ "title": string, "subtitle": string, "badge"?: string, "tags"?: string[], "category"?: string }], "stateKey"?: string, "views"?: { "<optionVal>": { "items": [...] } } }`（若受日期/档位切换控制务必按选项拆入 `views`，每视图仅保留当前档位对比对象，勿把多档位卡片混堆）',
  timeline_schedule:
    '- `timeline_schedule`: `{ "items": [{ "time": string, "title": string, "location"?: string, "duration"?: string, "note"?: string }], "stateKey"?: string, "days"?: { "<tabId>": Item[] } }`',
  key_value_details:
    '- `key_value_details`: `{ "pairs": [{ "label": string, "value": string, "stateKey"?: string, "hint"?: string, "category"?: string }], "views"?: { "<optionVal>": { "pairs": [...] } } }`',
  markdown_brief:
    '- `markdown_brief`: `{ "heading": string, "bullets": string[], "conclusion"?: string, "stateKey"?: string, "views"?: { "<optionVal>": { "heading": string, "bullets": string[], "conclusion"?: string } } }`',
  checklist_panel:
    '- `checklist_panel`: `{ "stateKey"?: string, "items": [{ "id": string, "label": string, "checked": boolean, "category"?: string }] }`（勾选自动同步 `state[stateKey+"_count"|"total"|"pct"]`）',
  disclosure_sheet:
    '- `disclosure_sheet`: `{ "summary"?: string, "triggerLabel"?: string, "groups": [{ "id"?: string, "title": string, "subtitle"?: string, "badge"?: string, "content"?: string, "category"?: string, "details"?: [{ "label": string, "value": string }], "defaultOpen"?: boolean }] }`',
  media_gallery:
    '- `media_gallery`: `{ "aspectRatio"?: "4:3"|"16:9"|"1:1", "caption"?: string, "stateKey"?: string, "searchQuery"?: string, "items": [{ "id"?: string, "value"?: string, "title": string, "subtitle"?: string, "badge"?: string, "meta"?: string, "category"?: string }] }`（严禁手写 `imageUrl`，只填准确景点/实物 `title`，服务端自动按标题并行匹配高清实图！）',
  bar_line_chart:
    '- `bar_line_chart`: `{ "chartType": "bar", "subtitle"?: string, "legend": [string, string?], "series": [{ "label": string, "value": number, "secondary"?: number }] }`',
  donut_breakdown_chart:
    '- `donut_breakdown_chart`: `{ "centerValue"?: string, "centerLabel"?: string, "segments": [{ "label": string, "value": number, "color": "#1d4ed8"|"#3b82f6"|"#10b981"|"#f59e0b" }] }`',
  gauge_activity_ring:
    '- `gauge_activity_ring`: `{ "style"?: "ring"|"linear", "centerLabel"?: string, "centerValue"?: string, "rings": [{ "label": string, "value": number, "max": number, "displayValue"?: string, "unit"?: string, "tone"?: "accent"|"positive"|"warning"|"danger" }] }`',
  map_route_placeholder:
    '- `map_route_placeholder`: `{ "centerLabel": string, "stops": [{ "order": number, "name": string, "area": string, "lat": number, "lng": number, "note"?: string }], "stateKey"?: string, "routes"?: { "<tabId>": Stop[] } }`（为每站填真实近似 `lat`/`lng`）',
  calendar_agenda:
    '- `calendar_agenda`: `{ "days": string[], "events": [{ "day": string, "timeRange": string, "title": string, "track": string, "owner": string, "conflict"?: boolean }] }`',
  alert_callout:
    '- `alert_callout`: `{ "severity": "info"|"warning", "title": string, "message": string, "stateKey"?: string, "views"?: { "<optionVal>": { "severity": "info"|"warning", "title": string, "message": string } } }`',
};

/**
 * Exact native JSON payload shapes expected by LiveUiRenderer.tsx for all 25 standard widgets.
 */
export const WIDGET_DATA_SHAPES_GUIDE = Object.values(
  WIDGET_DATA_SHAPE_MAP,
).join("\n");

function formatShapesForWidgetPlan(widgetPlan: WidgetPlanResult): string {
  const usedTypes = Array.from(
    new Set(widgetPlan.widgets.map((w) => w.componentType)),
  );
  return usedTypes
    .map((t) => WIDGET_DATA_SHAPE_MAP[t])
    .filter(Boolean)
    .join("\n");
}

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

function buildStaticSystemPrompt(shapesGuide: string): string {
  return `你是 AUI 左轨「数据与算力 Agent」（绝不碰 HTML/CSS）。
直接输出**原生 JSON 对象**（\`payload\` 直接写对象，不要转义成字符串！）。

## 本次涉及组件的 \`payload\` 原生结构
${shapesGuide}

## 严格规范
1. \`engine\` 填 \`"static_json"\`，\`computeProfile\` 填 \`"none"\`，\`computeScript\` 填 \`""\`。
2. \`initialState\` 用原生键值对对象给出全部 \`stateModel\` 初始值。
3. **100% 覆盖**：为全部 \`widget.id\` 各输出恰好 1 条 \`{ "widgetId", "payload": { ... } }\`，不可遗漏。
4. **声明式实时切换（含多 Toggle 联动多 Panel）**：每个 \`tab_switcher\` / \`segmented_toggle\` / \`filter_bar\` 的 \`stateKey\`（或 \`facets[].key\`）必须与 \`writesState\` 逐字一致；若 2 个及以上切换控件共同驱动多个展示面板，务必为**每一个**声明了对应 \`readsState\` 的面板提供完整响应（用组合键如 \`"v1_v2"\` / 嵌套 \`views[v1][v2]\`，或让控件 1 切 \`views\`、控件 2 通过 \`columns\`/\`legend\`/\`category\`/\`metrics\` 过滤），确保任意 Toggle 切换都能同时驱动所有绑定面板！
5. **\`media_gallery\` 提速规范**：只输出精准景点/门店/菜品 \`title\`、\`subtitle\`、\`badge\`、\`category\`，**不要输出 \`imageUrl\`**（服务端会自动按卡片标题并发补齐已验证的高清实图）。
6. **事实与榜单完整一致**：严格沿用提示中的当前真实日期与权威事实基线（严禁写 2024/2025 过时年份或与 API 冲突的数值）；当基线/联网检索给出多个上榜门店、方案或城市对比（如 Top 3~4 餐厅）时，表格/卡片/图集须**完整保留全部上榜项**及实测评分、人均、招牌菜、地址与营业/预约提示，勿只保留 1~2 条。`;
}

function buildDynamicSystemPrompt(shapesGuide: string): string {
  return `你是 AUI 左轨「数据与动态算力 Agent」（后端公式与实时联动工程师，绝不碰 HTML/CSS）。
直接输出**原生 JSON 对象**，同时为交互控件编写**简洁可执行的纯 JS 重算函数体 \`computeScript\`**，让用户拖动滑块、调整步进/开关、切换 Tab/筛选或勾选清单时实时重算！

## 本次涉及组件的 \`payload\` 原生结构
${shapesGuide}

## \`computeScript\` 沙箱契约（服务端会自动编译、水合初始数据并逐一模拟操作验算！）
1. \`engine\` 填 \`"browser_js"\`（重建模填 \`"python_sandbox"\` 仍须填 \`computeScript\`），\`computeProfile\` 填 \`"dynamic_js"\`。
2. **严禁重复写两遍数据（提速关键）**：
   - \`widgetData\` 只写控制控件、\`header_summary\`、静态控件（\`media_gallery\` **不要写 \`imageUrl\`**，仅填精准 \`title\`/\`category\`）及动态控件的静态骨架（如表格 \`columns\`、图表 \`chartType/legend\`、KPI 可写 \`{}\`）；
   - 所有动态数值/行/曲线统一放在 \`computeScript\` 里算一次！
3. **全控件 × 全绑定面板 100% 响应与判空防错**：
   - 每个 \`segmented_toggle\`/\`tab_switcher\` 的 \`stateKey\` 与 \`filter_bar.facets[].key\` 必须与 \`writesState\` 逐字一致；**当存在 2 个及以上切换/筛选控件共同驱动 2 个及以上面板时，\`computeScript\` 必须同时读取每个控制键并更新每一个声明了对应 \`readsState\` 的面板**，严禁漏掉任意一个 Toggle 或任意一个 Panel！
   - 读取 \`base[id]\` 内部数组前**务必判空**（如 \`(base.w_gallery?.items || []).filter(...)\`），严禁对可能为 \`undefined\` 的字段直接调用 \`.map()\` / \`.filter()\`！
   - 控件取值统一用 \`helpers.num/str/bool\`；\`checklist_panel\` 可读 \`state[stateKey+"_count"|"total"|"pct"]\` 实时更新进度环/KPI。
4. \`computeScript\` 保持**简洁紧凑（12~26 行）**，可用参数仅 \`(state, base, helpers)\`：
   - \`helpers\`：\`{ num(v,def), str(v,def), bool(v,def), clamp(v,min,max), round(v,d), fmt(v,d), fmtYuan(v), fmtWan(v), pct(a,b,d) }\`。
5. 必须 \`return { <displayWidgetId>: { ...原生更新字段... } }\`，更新所有依赖状态的展示控件。
6. **安全零错 & 榜单完整**：禁用 \`window/document/fetch/eval/Function/this/globalThis/process\`；除法用 \`Math.max(1, ...)\`；日期、核心数值与多店口碑榜（Top 3~4 门店的评分/人均/招牌/地址/营业提示）严格完整对齐【权威跨硬件事实基线】。`;
}

export function buildDataTrackPrompt(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  liveGroundingSnippet?: string,
  sharedFactAnchor?: SharedFactAnchor,
): PromptPair {
  const requiredIds = widgetPlan.widgets.map((w) => w.id);
  const needsDynamic = widgetPlanNeedsDynamicCompute(widgetPlan);
  const scopedShapes = formatShapesForWidgetPlan(widgetPlan);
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
      ? `\n目标硬件：Meta Ray-Ban Display 光学 HUD（文案极致简短一眼扫读，主动直出全部关键判定与数值）`
      : hwId === "android_xr_glasses"
        ? `\n目标硬件：Android XR AI 眼镜 Jetpack Glimmer（简练高对比一眼扫读，主动视觉全显）`
        : hwId === "pico_os_6"
          ? `\n目标硬件：PICO OS 6 Cloud Crystal 空间毛玻璃多栏窗（高信息密度、结构清晰）`
          : hwId === "smartphone"
            ? `\n目标硬件：iPhone 18 Pro 6.3" 竖屏（文案精炼、单手易读）`
            : "";

  const anchorBlock = formatFactAnchorForPrompt(sharedFactAnchor, {
    includeWebImages: false,
  });

  return {
    system: needsDynamic
      ? buildDynamicSystemPrompt(scopedShapes)
      : buildStaticSystemPrompt(scopedShapes),
    user: `需求：${userPrompt}
标题：${intent.taskTitle} | 象限：${intent.quadrantAssessment.quadrant} | 引擎：${needsDynamic ? "browser_js (必须产出 computeScript)" : "static_json (纯声明式静态映射，computeScript 留空)"}${hwHint}${anchorBlock}
状态键：${JSON.stringify(widgetPlan.stateModel.map((s) => ({ k: s.key, t: s.valueType, d: s.defaultValue })))}
控件（共 ${requiredIds.length} 个，全部逐一产出）：${JSON.stringify(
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
        ? `\ncomputeScript 须实时重算的展示 widgetId：${displayIds.join(", ")}`
        : ""
    }${liveGroundingSnippet ?? ""}`,
  };
}
