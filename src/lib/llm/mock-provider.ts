import {
  HARDWARE_SCENARIOS,
  getDefaultHardwareAdaptation,
  getGlassesWidgetPriority,
  promptNeedsPhysicalSensor,
  type HardwareScenarioId,
} from "@/lib/catalog/hardware";
import {
  QUADRANT_SHELLS,
  resolveQuadrantFromScores,
} from "@/lib/catalog/quadrants";
import {
  buildWaveBlueprint,
  matchEvalWave,
} from "@/lib/eval/simulated-waves";
import { buildIntentPrompt } from "@/lib/prompts/intent-prompt";
import { buildWidgetsPrompt } from "@/lib/prompts/widgets-prompt";
import { buildLayoutPrompt } from "@/lib/prompts/layout-prompt";
import { buildMarkdownSpec } from "@/lib/pipeline/markdown-spec";
import { enforceUniversalPriorityLayout } from "@/lib/pipeline/priority-engine";
import { validatePipelineIntegrity } from "@/lib/pipeline/validator";
import { runDeterministicPolish } from "@/lib/runtime/polish-engine";
import {
  computeLiveWidgetData,
  parseStateMap,
  parseWidgetDataMap,
} from "@/lib/runtime/compute-engine";
import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { DataTrackPayload } from "@/lib/schemas/runtime";
import type {
  StageExecutionResult,
  StageModelConfig,
  UiBlueprint,
} from "@/lib/schemas/pipeline";

interface MockBundle {
  match: (prompt: string) => boolean;
  intent: IntentResult;
  intentReasoning: string;
  widgetPlan: WidgetPlanResult;
  widgetReasoning: string;
  layoutPlan: LayoutPlanResult;
  layoutReasoning: string;
  dataTrack: DataTrackPayload;
}

const TOKYO_BUNDLE: MockBundle = {
  match: (p) => /东京|自由行|旅游|行程|京都|大阪|旅行|travel|itinerary/i.test(p),
  intent: {
    uiNeeded: true,
    uiRationale:
      "多日旅行规划涉及按天切换、预算动态调整、路线空间感知与行前清单核对，用动态工作台承载效率远高于纯文本列表。",
    primaryIntent: "plan_itinerary",
    taskDomain: "旅行规划",
    taskTitle: "东京 3 日漫步行程台",
    userGoal: "在 6000 元预算内完成偏爱咖啡、漫步与夜景的东京 3 天 2 晚路线及费用分配。",
    interactionMode: "exploratory_view",
    complexity: "complex",
    fiveQuestions: {
      coreProblem: "想在 3 天 6000 元内串联东京咖啡馆、Citywalk 与夜景且路线顺路不折返。",
      nextActions: ["按天核对每日动线", "拖动预算滑块看住宿/餐饮弹性", "勾选行前预约清单"],
      decisionsToMake: [
        { key: "activeDay", question: "查看哪一天的路线？", optionsOrRange: "Day 1 ~ Day 3", impact: "联动刷新时间轴与路线图" },
        { key: "budgetCny", question: "总预算设定多少？", optionsOrRange: "4000 ~ 12000 元", impact: "联动刷新 KPI 与费用环形占比" },
      ],
      requiredInfo: ["分日时间轴", "地理站点顺序", "预算四项占比", "预约清单"],
      acquisitionPlan: [
        { infoName: "预算上限", channel: "user_input", runtime: "none", detail: "滑块调节" },
        { infoName: "景点与咖啡馆推荐", channel: "llm_knowledge", runtime: "none", detail: "清澄白河/代官山/六本木路线" },
        { infoName: "预算分项测算", channel: "compute", runtime: "browser_js", detail: "按比例实时重算" },
      ],
    },
    quadrantAssessment: {
      efficiencyScore: 8,
      efficiencyReason: "需要按天切换、调预算与勾选清单，交互密度高。",
      contentScore: 8,
      contentReason: "覆盖 3 日行程、动线地图与预算构成，信息维度丰富。",
      quadrant: "Q2_WORKBENCH",
      quadrantRationale: "高效率×高内容复合旅行规划场景，锁定 Q2 标签页工作台。",
    },
    hardwareAdaptation: getDefaultHardwareAdaptation("default"),
    entities: [
      { key: "destination", label: "目的地", value: "东京", editable: false },
      { key: "days", label: "天数", value: "3 天 2 晚", editable: true },
      { key: "budget_cny", label: "预算上限", value: "6000 元", editable: true },
      { key: "preferences", label: "旅行偏好", value: "咖啡馆 / 城市漫步 / 夜景", editable: true },
    ],
    dataRequirements: [
      { name: "分日景点与咖啡馆时间表", source: "llm_knowledge", description: "按早午晚组织的点位与停留时长" },
      { name: "预算分项估算", source: "mock_or_api", description: "住宿、餐饮咖啡、交通、门票占比" },
    ],
    suggestedInteractions: [
      "切换 Day 1 / Day 2 / Day 3 同步刷新时间轴与路线图",
      "拖动总预算滑块实时缩放住宿与餐饮档位",
    ],
  },
  intentReasoning: "五问拆解识别出 activeDay 与 budgetCny 两个可调变量；效率 8 × 内容 8 → Q2_WORKBENCH。",
  widgetPlan: {
    summary: "顶部摘要 + KPI + 日期标签作为导航骨架，主区 7:5 展示时间轴与路线图，底部 4+4+4 放置预算滑块、环形占比与行前清单。",
    stateModel: [
      { key: "activeDay", label: "当前查看天数", valueType: "string", defaultValue: "day1", description: "驱动时间轴与地图路线切换" },
      { key: "budgetCny", label: "总预算 (元)", valueType: "number", defaultValue: "6000", description: "驱动 KPI 与预算环形图重算" },
    ],
    dataContract: {
      computeEngine: "browser_js",
      outputFields: [
        { key: "budgetKpis", label: "预算指标行", shape: "Array<{label,value,delta}>", consumedByWidgets: ["w_kpis"] },
        { key: "dayTimeline", label: "当日行程节点", shape: "Array<{time,title,location}>", consumedByWidgets: ["w_timeline"] },
        { key: "routeStops", label: "当日站点动线", shape: "Array<{order,name,area}>", consumedByWidgets: ["w_route_map"] },
        { key: "budgetDonut", label: "费用构成", shape: "Array<{label,value,color}>", consumedByWidgets: ["w_budget_donut"] },
      ],
    },
    widgets: [
      { id: "w_header", componentType: "header_summary", title: "东京 3 天 2 晚漫步方案", purpose: "交代核心偏好标签与预算概览", priority: "primary", interactionRole: "display", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "tags", value: "咖啡探店 / Citywalk / 东京夜景" }] },
      { id: "w_kpis", componentType: "kpi_metric_row", title: "核心预算与强度指标", purpose: "查看总预算、住宿参考与步数", priority: "primary", interactionRole: "display", sizeHint: "full", readsState: ["budgetCny"], writesState: [], propsSummary: [{ key: "metrics", value: "预算 / 住宿 / 餐咖 / 步数" }] },
      { id: "w_day_tabs", componentType: "tab_switcher", title: "按天切换行程", purpose: "按日拆解降低单屏密度", priority: "primary", interactionRole: "navigation", sizeHint: "full", readsState: ["activeDay"], writesState: ["activeDay"], propsSummary: [{ key: "tabs", value: "Day 1 ~ Day 3" }] },
      { id: "w_budget_slider", componentType: "parameter_slider", title: "预算上限调节", purpose: "动态调节预算并联动 KPI 与环图", priority: "secondary", interactionRole: "input", sizeHint: "compact", readsState: ["budgetCny"], writesState: ["budgetCny"], propsSummary: [{ key: "slider", value: "4000~12000 元" }] },
      { id: "w_timeline", componentType: "timeline_schedule", title: "当日时间轴日程", purpose: "按时间展示景点与咖啡馆", priority: "primary", interactionRole: "display", sizeHint: "wide", readsState: ["activeDay"], writesState: [], propsSummary: [{ key: "sync", value: "随 activeDay 切换" }] },
      { id: "w_route_map", componentType: "map_route_placeholder", title: "当日动线地图", purpose: "核对站点顺路程度", priority: "secondary", interactionRole: "display", sizeHint: "medium", readsState: ["activeDay"], writesState: [], propsSummary: [{ key: "sync", value: "随 activeDay 切换" }] },
      { id: "w_budget_donut", componentType: "donut_breakdown_chart", title: "预算分项构成", purpose: "展示住宿、餐咖、交通与门票占比", priority: "secondary", interactionRole: "display", sizeHint: "compact", readsState: ["budgetCny"], writesState: [], propsSummary: [{ key: "unit", value: "元" }] },
      { id: "w_checklist", componentType: "checklist_panel", title: "行前准备清单", purpose: "跟踪预约与交通卡准备", priority: "supporting", interactionRole: "input", sizeHint: "compact", readsState: [], writesState: [], propsSummary: [{ key: "items", value: "4 项行前准备" }] },
    ],
    omittedConsiderations: ["未加入 comparison_table，避免单目的地规划臃肿"],
  },
  widgetReasoning: "8 个控件落在 Q2 推荐范围（5~10），双轨契约完整。",
  layoutPlan: {
    archetype: "tabbed_workspace",
    viewport: "expanded_canvas",
    gridColumns: 12,
    sections: [
      { id: "sec_header", title: "行程概览与关键指标", role: "header", layoutType: "stack", slots: [
        { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "顶部锚点" },
        { widgetId: "w_kpis", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "KPI 指标行" },
      ] },
      { id: "sec_nav", title: "日期切换导航", role: "controls", layoutType: "stack", slots: [
        { widgetId: "w_day_tabs", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "日期 Tab" },
      ] },
      { id: "sec_workspace", title: "每日行程与空间动线", role: "primary_workspace", layoutType: "split", slots: [
        { widgetId: "w_timeline", colSpan: 7, rowSpan: 1, minHeight: "lg", emphasis: "hero", notes: "当日时间轴" },
        { widgetId: "w_route_map", colSpan: 5, rowSpan: 1, minHeight: "lg", emphasis: "normal", notes: "站点动线" },
      ] },
      { id: "sec_insights", title: "预算调节、分项与行前核对", role: "secondary_insights", layoutType: "grid", slots: [
        { widgetId: "w_budget_slider", colSpan: 4, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "预算滑块" },
        { widgetId: "w_budget_donut", colSpan: 4, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "预算环图" },
        { widgetId: "w_checklist", colSpan: 4, rowSpan: 1, minHeight: "md", emphasis: "subtle", notes: "准备清单" },
      ] },
    ],
    designNotes: "采用 Q2 tabbed_workspace 原型，每行严格凑满 12 列（12 / 12 / 12 / 7+5 / 4+4+4）。",
    responsiveRules: ["移动端（<768px）：所有槽位折叠为单列 12 栅格"],
  },
  layoutReasoning: "8 个控件恰好落位一次，符合 Q2 工作台。",
  dataTrack: {
    engine: "browser_js",
    computeProfile: "tokyo_budget_trip",
    initialState: [
      { key: "activeDay", valueJson: "\"day1\"" },
      { key: "budgetCny", valueJson: "6000" },
    ],
    widgetData: [
      { widgetId: "w_header", payloadJson: JSON.stringify({ title: "东京 3 天 2 晚漫步方案", subtitle: "清澄白河 · 浅草 · 代官山 · 六本木动线", tags: ["咖啡探店", "Citywalk", "东京夜景"] }) },
      { widgetId: "w_day_tabs", payloadJson: JSON.stringify({ stateKey: "activeDay", tabs: [{ id: "day1", label: "Day 1 清澄白河·浅草" }, { id: "day2", label: "Day 2 代官山·涩谷" }, { id: "day3", label: "Day 3 表参道·六本木" }] }) },
      { widgetId: "w_budget_slider", payloadJson: JSON.stringify({ sliders: [{ key: "budgetCny", label: "总预算上限", min: 4000, max: 12000, step: 500, unit: "元" }] }) },
      { widgetId: "w_timeline", payloadJson: JSON.stringify({ days: {
        day1: [
          { time: "09:30", title: "Blue Bottle 清澄白河旗舰店", location: "清澄白河", duration: "1h", note: "开启手冲晨间漫步" },
          { time: "11:30", title: "清澄庭园散步", location: "江东区", duration: "1h", note: "静谧日式回游庭园" },
          { time: "14:00", title: "浅草寺周边小巷探索", location: "浅草", duration: "2h", note: "避开主街逛手作店" },
          { time: "18:30", title: "隅田川河岸夜景", location: "浅草→晴空塔", duration: "1.5h", note: "晴空塔倒影拍照" },
        ],
        day2: [
          { time: "10:00", title: "代官山茑屋书店与早餐", location: "代官山", duration: "2h", note: "设计感街区慢逛" },
          { time: "13:30", title: "中目黑沿河咖啡店", location: "目黑川", duration: "2h", note: "推荐 Onibus Coffee" },
          { time: "17:00", title: "SHIBUYA SKY 落日夜景", location: "涩谷", duration: "1.5h", note: "需提前两周预约" },
        ],
        day3: [
          { time: "10:00", title: "表参道建筑巡礼", location: "表参道", duration: "2h", note: "Koffee Mameya 体验" },
          { time: "14:00", title: "根津美术馆", location: "南青山", duration: "1.5h", note: "竹林入口超好拍" },
          { time: "18:30", title: "六本木之丘展望台", location: "六本木", duration: "1.5h", note: "东京塔经典机位" },
        ],
      } }) },
      { widgetId: "w_route_map", payloadJson: JSON.stringify({ centerLabel: "东京市区 2D 动线", routes: {
        day1: [
          { order: 1, name: "清澄白河", area: "咖啡", lat: 35.682, lng: 139.802, note: "Blue Bottle 旗舰店手冲与清澄庭园" },
          { order: 2, name: "浅草寺", area: "街区", lat: 35.715, lng: 139.797, note: "避开仲见世主街漫步周边手作小巷" },
          { order: 3, name: "隅田川", area: "夜景", lat: 35.710, lng: 139.810, note: "河岸晴空塔倒影与晚风散步" },
        ],
        day2: [
          { order: 1, name: "代官山", area: "书店", lat: 35.649, lng: 139.700, note: "茑屋书店早餐与设计感街区" },
          { order: 2, name: "目黑川", area: "漫步", lat: 35.644, lng: 139.699, note: "Onibus Coffee 等沿河独立咖啡馆" },
          { order: 3, name: "涩谷", area: "展望", lat: 35.658, lng: 139.702, note: "SHIBUYA SKY 落日夜景机位" },
        ],
        day3: [
          { order: 1, name: "表参道", area: "建筑", lat: 35.665, lng: 139.712, note: "建筑巡礼与 Koffee Mameya 品鉴" },
          { order: 2, name: "根津美术馆", area: "艺术", lat: 35.662, lng: 139.717, note: "竹林入口与静谧日式庭园" },
          { order: 3, name: "六本木", area: "夜景", lat: 35.660, lng: 139.729, note: "六本木之丘展望台东京塔夜景" },
        ],
      } }) },
      { widgetId: "w_checklist", payloadJson: JSON.stringify({ items: [
        { id: "t1", label: "预约 SHIBUYA SKY 落日场", checked: false },
        { id: "t2", label: "Apple Wallet 添加 Suica 西瓜卡", checked: true },
        { id: "t3", label: "准备 eSIM 流量卡", checked: true },
        { id: "t4", label: "确认酒店入住时间与行李寄存", checked: false },
      ] }) },
    ],
    computeScript: "",
    pythonScript: "",
    pythonOutputNote: "",
  },
};

const PHONE_BUNDLE: MockBundle = {
  match: (p) => /手机|比价|横评|对比|推荐|选购|laptop|phone|compare/i.test(p),
  intent: {
    uiNeeded: true,
    uiRationale: "多款旗舰横评比价天然需要预算过滤、权重滑块、表格/卡片切换联动。",
    primaryIntent: "compare_options",
    taskDomain: "消费决策",
    taskTitle: "5000~7000 元旗舰手机横评台",
    userGoal: "在拍照、续航、轻薄手感三个偏好权重下筛选并锁定最合适的旗舰机型。",
    interactionMode: "comparison_decision",
    complexity: "medium",
    fiveQuestions: {
      coreProblem: "4 款旗舰参数接近，难以按个人偏好权重直观选出最值得买的一台。",
      nextActions: ["调节维度权重重排榜单", "切换表格与卡片视图核对细节"],
      decisionsToMake: [
        { key: "maxPrice", question: "最高能接受多少元？", optionsOrRange: "4999 ~ 7000 元", impact: "过滤超预算机型" },
        { key: "cameraWeight", question: "拍照 / 续航 / 手感各自看重几分？", optionsOrRange: "10 ~ 70 权重", impact: "重算综合分并重新排序" },
        { key: "viewMode", question: "偏好哪种浏览形态？", optionsOrRange: "表格 | 卡片", impact: "切换主对比区重点视图" },
      ],
      requiredInfo: ["机型价格/重量/电池矩阵", "加权评分柱图", "首选推荐说明"],
      acquisitionPlan: [
        { infoName: "偏好权重与预算", channel: "user_input", runtime: "none", detail: "滑块与切换条" },
        { infoName: "加权打分排序", channel: "compute", runtime: "browser_js", detail: "实时重排并生成推荐简报" },
      ],
    },
    quadrantAssessment: {
      efficiencyScore: 8,
      efficiencyReason: "强筛选、调权重、切视图交互。",
      contentScore: 7,
      contentReason: "4 款机型 × 多参数横向矩阵 + 图表 + 结论。",
      quadrant: "Q2_WORKBENCH",
      quadrantRationale: "高效率×高内容横评场景，锁定 Q2 对比矩阵框架。",
    },
    hardwareAdaptation: getDefaultHardwareAdaptation("default"),
    entities: [
      { key: "price_range", label: "价格区间", value: "5000~7000 元", editable: true },
      { key: "candidate_count", label: "候选数量", value: "4 款", editable: false },
    ],
    dataRequirements: [
      { name: "候选机型规格参数", source: "mock_or_api", description: "售价、重量、电池、影像评分" },
    ],
    suggestedInteractions: ["拖动权重滑块实时重排", "切换表格/卡片视图"],
  },
  intentReasoning: "五问拆解明确 3 项交互决策变量；效率 8 × 内容 7 → Q2_WORKBENCH。",
  widgetPlan: {
    summary: "顶部切换视图，左侧权重与预算滑块实时重排右侧表格、卡片与评分柱图。",
    stateModel: [
      { key: "viewMode", label: "视图模式", valueType: "string", defaultValue: "table", description: "表格或卡片" },
      { key: "maxPrice", label: "最高预算", valueType: "number", defaultValue: "7000", description: "过滤超预算机型" },
      { key: "cameraWeight", label: "影像权重", valueType: "number", defaultValue: "40", description: "影响总分" },
      { key: "batteryWeight", label: "续航权重", valueType: "number", defaultValue: "35", description: "影响总分" },
      { key: "ergonomicsWeight", label: "手感权重", valueType: "number", defaultValue: "25", description: "影响总分" },
    ],
    dataContract: {
      computeEngine: "browser_js",
      outputFields: [
        { key: "rankedPhones", label: "加权排序机型表", shape: "Array", consumedByWidgets: ["w_compare_table", "w_card_grid", "w_score_chart", "w_brief"] },
      ],
    },
    widgets: [
      { id: "w_header", componentType: "header_summary", title: "旗舰手机横评与选型结论", purpose: "概括价格档位与机型池", priority: "primary", interactionRole: "display", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "tags", value: "5000~7000 元 / 影像旗舰" }] },
      { id: "w_view_toggle", componentType: "segmented_toggle", title: "视图模式", purpose: "切换参数表格与卡片速览", priority: "primary", interactionRole: "navigation", sizeHint: "full", readsState: ["viewMode"], writesState: ["viewMode"], propsSummary: [{ key: "options", value: "参数表格 | 卡片速览" }] },
      { id: "w_weight_slider", componentType: "parameter_slider", title: "预算与偏好权重", purpose: "实时调整总分计算公式", priority: "primary", interactionRole: "input", sizeHint: "compact", readsState: ["maxPrice", "cameraWeight", "batteryWeight", "ergonomicsWeight"], writesState: ["maxPrice", "cameraWeight", "batteryWeight", "ergonomicsWeight"], propsSummary: [{ key: "sliders", value: "预算 / 影像 / 续航 / 手感" }] },
      { id: "w_compare_table", componentType: "comparison_table", title: "核心参数横评表", purpose: "逐行对比参数", priority: "primary", interactionRole: "display", sizeHint: "wide", readsState: ["maxPrice", "cameraWeight", "batteryWeight", "ergonomicsWeight"], writesState: [], propsSummary: [{ key: "highlightCol", value: "首选机型" }] },
      { id: "w_card_grid", componentType: "item_card_grid", title: "候选机型亮点卡片", purpose: "卡片视角速览", priority: "secondary", interactionRole: "display", sizeHint: "wide", readsState: ["maxPrice", "cameraWeight", "batteryWeight", "ergonomicsWeight"], writesState: [], propsSummary: [{ key: "layout", value: "2x2 卡片" }] },
      { id: "w_score_chart", componentType: "bar_line_chart", title: "加权综合得分对比", purpose: "柱图直观对比", priority: "secondary", interactionRole: "display", sizeHint: "medium", readsState: ["cameraWeight", "batteryWeight", "ergonomicsWeight"], writesState: [], propsSummary: [{ key: "chartType", value: "分组柱图" }] },
      { id: "w_brief", componentType: "markdown_brief", title: "选购建议与取舍说明", purpose: "输出实时首选结论", priority: "supporting", interactionRole: "display", sizeHint: "medium", readsState: ["maxPrice", "cameraWeight", "batteryWeight", "ergonomicsWeight"], writesState: [], propsSummary: [{ key: "dynamic", value: "随滑块更新首选" }] },
    ],
    omittedConsiderations: ["未加入地图与时间轴组件"],
  },
  widgetReasoning: "7 个控件在 Q2 推荐范围内，状态读写全闭环。",
  layoutPlan: {
    archetype: "comparison_matrix",
    viewport: "expanded_canvas",
    gridColumns: 12,
    sections: [
      { id: "sec_header", title: "标题与视图切换", role: "header", layoutType: "stack", slots: [
        { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "顶部标题" },
        { widgetId: "w_view_toggle", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "视图切换" },
      ] },
      { id: "sec_matrix", title: "权重与横评主工作区", role: "primary_workspace", layoutType: "split", slots: [
        { widgetId: "w_weight_slider", colSpan: 4, rowSpan: 2, minHeight: "lg", emphasis: "normal", notes: "左侧权重滑块" },
        { widgetId: "w_compare_table", colSpan: 8, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "对比矩阵" },
        { widgetId: "w_card_grid", colSpan: 8, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "卡片速览" },
      ] },
      { id: "sec_conclusion", title: "评分图与建议", role: "secondary_insights", layoutType: "grid", slots: [
        { widgetId: "w_score_chart", colSpan: 6, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "得分柱图" },
        { widgetId: "w_brief", colSpan: 6, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "结论简报" },
      ] },
    ],
    designNotes: "遵循 Q2 comparison_matrix 原型，左侧常驻权重面板。",
    responsiveRules: ["窄屏下权重滑块置于表格上方，表格支持横向滚动"],
  },
  layoutReasoning: "7 个控件完整落位，符合 Q2。",
  dataTrack: {
    engine: "browser_js",
    computeProfile: "phone_weight_rank",
    initialState: [
      { key: "viewMode", valueJson: "\"table\"" },
      { key: "maxPrice", valueJson: "7000" },
      { key: "cameraWeight", valueJson: "40" },
      { key: "batteryWeight", valueJson: "35" },
      { key: "ergonomicsWeight", valueJson: "25" },
    ],
    widgetData: [
      { widgetId: "w_header", payloadJson: JSON.stringify({ title: "旗舰手机横评与选型结论", subtitle: "拖动影像/续航/手感权重实时重排榜单", tags: ["5000~7000元", "4款旗舰", "权重打分"] }) },
      { widgetId: "w_view_toggle", payloadJson: JSON.stringify({ stateKey: "viewMode", options: [{ value: "table", label: "参数表格" }, { value: "card", label: "卡片速览" }] }) },
      { widgetId: "w_weight_slider", payloadJson: JSON.stringify({ sliders: [
        { key: "maxPrice", label: "最高预算", min: 5000, max: 7000, step: 200, unit: "元" },
        { key: "cameraWeight", label: "影像权重", min: 10, max: 70, step: 5, unit: "分" },
        { key: "batteryWeight", label: "续航权重", min: 10, max: 70, step: 5, unit: "分" },
        { key: "ergonomicsWeight", label: "轻薄手感权重", min: 10, max: 70, step: 5, unit: "分" },
      ] }) },
    ],
    computeScript: "",
    pythonScript: "",
    pythonOutputNote: "",
  },
};

const MORTGAGE_BUNDLE: MockBundle = {
  match: (p) => /房贷|还款|计算器|利率|理财|试算|贷款|calculator|mortgage|loan/i.test(p),
  intent: {
    uiNeeded: true,
    uiRationale: "典型数值试算器：实时拖动参数观察月供与总利息变化。",
    primaryIntent: "calculate_simulate",
    taskDomain: "金融试算",
    taskTitle: "房贷提前还款试算器",
    userGoal: "模拟提前还款 10~50 万在缩短年限与减少月供两种策略下的月供和总利息节省。",
    interactionMode: "interactive_tool",
    complexity: "medium",
    fiveQuestions: {
      coreProblem: "手里有一笔闲钱，不确定提前还贷能省多少利息、选缩短年限还是减少月供更划算。",
      nextActions: ["拖动提前还款额滑块", "切换两种还款策略对比省息差"],
      decisionsToMake: [
        { key: "prepayWan", question: "提前还款多少万？", optionsOrRange: "10 ~ 50 万", impact: "改变节省总利息与新月供" },
        { key: "strategy", question: "选择哪种变更策略？", optionsOrRange: "缩短年限 | 减少月供", impact: "对比总省息 vs 现金流宽松度" },
      ],
      requiredInfo: ["节省总利息", "调整后月供", "剩余期数", "本息结构对比"],
      acquisitionPlan: [
        { infoName: "贷款与提前还款额", channel: "user_input", runtime: "none", detail: "滑块与策略切换" },
        { infoName: "等额本息摊销公式", channel: "compute", runtime: "browser_js", detail: "浏览器本地 PMT 即时求解" },
      ],
    },
    quadrantAssessment: {
      efficiencyScore: 9,
      efficiencyReason: "强滑块试算与策略一键切换。",
      contentScore: 3,
      contentReason: "核心输出聚焦省息额、月供与对比柱图。",
      quadrant: "Q1_TOOL",
      quadrantRationale: "典型高效率×低内容计算器，锁定 Q1 左参右果操控台。",
    },
    hardwareAdaptation: getDefaultHardwareAdaptation("default"),
    entities: [
      { key: "principal_wan", label: "剩余本金", value: "150 万元", editable: true },
      { key: "rate_pct", label: "年化利率", value: "3.5%", editable: true },
      { key: "prepay_wan", label: "提前还款额", value: "30 万元", editable: true },
    ],
    dataRequirements: [
      { name: "等额本息摊销公式", source: "user_input", description: "本地实时计算" },
    ],
    suggestedInteractions: ["拖动提前还款额滑块", "切换缩短年限/减少月供"],
  },
  intentReasoning: "强数值计算工具；效率 9 × 内容 3 → Q1_TOOL。",
  widgetPlan: {
    summary: "左侧集中滑块与策略切换，右侧突出 KPI、本息对比图与占比环图。",
    stateModel: [
      { key: "principalWan", label: "贷款总额(万)", valueType: "number", defaultValue: "150", description: "贷款本金" },
      { key: "annualRate", label: "年利率(%)", valueType: "number", defaultValue: "3.5", description: "年化利率" },
      { key: "prepayWan", label: "提前还款额(万)", valueType: "number", defaultValue: "30", description: "提前还金额" },
      { key: "strategy", label: "还款策略", valueType: "string", defaultValue: "shorten_term", description: "缩短年限 vs 减少月供" },
    ],
    dataContract: {
      computeEngine: "browser_js",
      outputFields: [
        { key: "mortgageKpis", label: "核心试算指标", shape: "Array", consumedByWidgets: ["w_kpis", "w_amort_chart", "w_ratio_donut"] },
      ],
    },
    widgets: [
      { id: "w_header", componentType: "header_summary", title: "房贷提前还款模拟台", purpose: "说明基准假设", priority: "primary", interactionRole: "display", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "badge", value: "本地实时计算 · 非投资建议" }] },
      { id: "w_prepay_slider", componentType: "parameter_slider", title: "贷款与提前还款参数", purpose: "实时调节本金、利率与提前还金额", priority: "primary", interactionRole: "input", sizeHint: "compact", readsState: ["principalWan", "annualRate", "prepayWan"], writesState: ["principalWan", "annualRate", "prepayWan"], propsSummary: [{ key: "range", value: "10~50 万" }] },
      { id: "w_strategy_toggle", componentType: "segmented_toggle", title: "变更策略", purpose: "切换缩短年限与减少月供", priority: "primary", interactionRole: "input", sizeHint: "compact", readsState: ["strategy"], writesState: ["strategy"], propsSummary: [{ key: "options", value: "缩短年限 | 减少月供" }] },
      { id: "w_kpis", componentType: "kpi_metric_row", title: "核心试算结果", purpose: "展示节省总利息与新月供", priority: "primary", interactionRole: "display", sizeHint: "wide", readsState: ["principalWan", "annualRate", "prepayWan", "strategy"], writesState: [], propsSummary: [{ key: "metrics", value: "4 项核心指标" }] },
      { id: "w_amort_chart", componentType: "bar_line_chart", title: "原方案 vs 提前还款利息对比", purpose: "直观对比累计利息", priority: "primary", interactionRole: "display", sizeHint: "wide", readsState: ["principalWan", "annualRate", "prepayWan", "strategy"], writesState: [], propsSummary: [{ key: "chartType", value: "双柱对比" }] },
      { id: "w_ratio_donut", componentType: "donut_breakdown_chart", title: "剩余本息结构", purpose: "展示剩余本金、利息与已省利息", priority: "secondary", interactionRole: "display", sizeHint: "full", readsState: ["prepayWan", "strategy"], writesState: [], propsSummary: [{ key: "unit", value: "万" }] },
    ],
    omittedConsiderations: ["未加入清单与复杂长文，保持 Q1 紧凑操控体验"],
  },
  widgetReasoning: "6 个控件契合 Q1 工具型（3~8）。",
  layoutPlan: {
    archetype: "sidebar_controls_main_canvas",
    viewport: "expanded_canvas",
    gridColumns: 12,
    sections: [
      { id: "sec_top", title: "标题栏", role: "header", layoutType: "stack", slots: [
        { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "口径提示" },
      ] },
      { id: "sec_calc", title: "参数调节与结果画布", role: "primary_workspace", layoutType: "grid", slots: [
        { widgetId: "w_prepay_slider", colSpan: 4, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "参数滑块" },
        { widgetId: "w_kpis", colSpan: 8, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "核心指标" },
        { widgetId: "w_strategy_toggle", colSpan: 4, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "策略切换" },
        { widgetId: "w_amort_chart", colSpan: 8, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "利息对比图" },
      ] },
      { id: "sec_breakdown", title: "本息构成", role: "secondary_insights", layoutType: "stack", slots: [
        { widgetId: "w_ratio_donut", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "占比环图" },
      ] },
    ],
    designNotes: "经典 Q1 sidebar_controls_main_canvas 布局（12 / 4+8 / 4+8 / 12）。",
    responsiveRules: ["移动端将输入控件收拢在 KPI 下方单列排布"],
  },
  layoutReasoning: "所有 6 个控件满栅格对齐。",
  dataTrack: {
    engine: "browser_js",
    computeProfile: "mortgage_calc",
    initialState: [
      { key: "principalWan", valueJson: "150" },
      { key: "annualRate", valueJson: "3.5" },
      { key: "prepayWan", valueJson: "30" },
      { key: "strategy", valueJson: "\"shorten_term\"" },
    ],
    widgetData: [
      { widgetId: "w_header", payloadJson: JSON.stringify({ title: "房贷提前还款模拟台", subtitle: "等额本息剩余 25 年，本地实时演算省息收益", tags: ["浏览器实时计算", "双策略对比"] }) },
      { widgetId: "w_prepay_slider", payloadJson: JSON.stringify({ sliders: [
        { key: "principalWan", label: "剩余本金", min: 50, max: 500, step: 10, unit: "万" },
        { key: "annualRate", label: "年化利率", min: 2.5, max: 5.5, step: 0.1, unit: "%" },
        { key: "prepayWan", label: "提前还款额", min: 10, max: 50, step: 5, unit: "万" },
      ] }) },
      { widgetId: "w_strategy_toggle", payloadJson: JSON.stringify({ stateKey: "strategy", options: [{ value: "shorten_term", label: "缩短年限" }, { value: "reduce_monthly", label: "减少月供" }] }) },
    ],
    computeScript: "",
    pythonScript: "",
    pythonOutputNote: "",
  },
};

const SCHEDULE_BUNDLE: MockBundle = {
  match: (p) => /日程|评审|待办|会议|排期|周计划|任务|schedule|agenda|todo/i.test(p),
  intent: {
    uiNeeded: true,
    uiRationale: "跨团队周评审包含冲突告警、负责人筛选、周历块视图与待办核对，适合工作台承载。",
    primaryIntent: "schedule_organize",
    taskDomain: "团队协作",
    taskTitle: "产品评审周日程与待办台",
    userGoal: "统筹需求评审、设计走查、技术评议 3 条线排期，发现并消解冲突，跟进会前待办。",
    interactionMode: "interactive_tool",
    complexity: "medium",
    fiveQuestions: {
      coreProblem: "下周 3 条评审线排期密集，存在时间重叠且会前文档准备情况分散。",
      nextActions: ["识别冲突时段", "按评审线/负责人筛选周历", "勾选会前待办"],
      decisionsToMake: [
        { key: "selectedTrack", question: "筛选哪条评审线？", optionsOrRange: "全部 / 需求 / 设计 / 技术", impact: "过滤周历会议块" },
        { key: "selectedOwner", question: "聚焦哪位负责人？", optionsOrRange: "全部 / 林薇 / 陈宇 / 周航", impact: "快速核查个人冲突" },
      ],
      requiredInfo: ["冲突预警", "周一至周五议程块", "会前待办清单"],
      acquisitionPlan: [
        { infoName: "筛选维度", channel: "user_input", runtime: "none", detail: "筛选栏实时切换" },
        { infoName: "会议列表与冲突检测", channel: "compute", runtime: "browser_js", detail: "前端即时过滤高亮" },
      ],
    },
    quadrantAssessment: {
      efficiencyScore: 7,
      efficiencyReason: "支持多维筛选、待办勾选与快捷导出。",
      contentScore: 7,
      contentReason: "覆盖 5 天 3 线会议与待办清单。",
      quadrant: "Q2_WORKBENCH",
      quadrantRationale: "高效率×高内容协作工作台，锁定 Q2 split_master_detail 原型。",
    },
    hardwareAdaptation: getDefaultHardwareAdaptation("default"),
    entities: [
      { key: "timeframe", label: "周期", value: "下周", editable: false },
      { key: "tracks", label: "评审线", value: "需求 / 设计 / 技术", editable: true },
    ],
    dataRequirements: [
      { name: "周评审会议与冲突", source: "mock_or_api", description: "时间块、负责人与冲突标志" },
    ],
    suggestedInteractions: ["按评审线与负责人筛选周历", "勾选会前待办清单"],
  },
  intentReasoning: "效率 7 × 内容 7 → Q2_WORKBENCH。",
  widgetPlan: {
    summary: "顶部冲突预警条 + 筛选栏联动周历与会前清单。",
    stateModel: [
      { key: "selectedTrack", label: "评审线过滤", valueType: "string", defaultValue: "all", description: "过滤评审线" },
      { key: "selectedOwner", label: "负责人", valueType: "string", defaultValue: "all", description: "过滤负责人" },
    ],
    dataContract: {
      computeEngine: "browser_js",
      outputFields: [
        { key: "filteredEvents", label: "筛选后周历事件", shape: "Array", consumedByWidgets: ["w_calendar"] },
      ],
    },
    widgets: [
      { id: "w_header", componentType: "header_summary", title: "下周产品评审总览", purpose: "概括 3 条评审线", priority: "primary", interactionRole: "display", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "tags", value: "需求评审 / 设计走查 / 技术方案评议" }] },
      { id: "w_conflict_alert", componentType: "alert_callout", title: "检测到 2 处时间冲突", purpose: "高亮重叠时段", priority: "primary", interactionRole: "display", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "severity", value: "warning" }] },
      { id: "w_filter_bar", componentType: "filter_bar", title: "按评审线与负责人筛选", purpose: "收窄周历视图", priority: "secondary", interactionRole: "input", sizeHint: "full", readsState: ["selectedTrack", "selectedOwner"], writesState: ["selectedTrack", "selectedOwner"], propsSummary: [{ key: "facets", value: "评审线 / 负责人" }] },
      { id: "w_calendar", componentType: "calendar_agenda", title: "周历议程视图", purpose: "展示周一至周五时间块", priority: "primary", interactionRole: "display", sizeHint: "wide", readsState: ["selectedTrack", "selectedOwner"], writesState: [], propsSummary: [{ key: "days", value: "周一~周五" }] },
      { id: "w_checklist", componentType: "checklist_panel", title: "会前待办清单", purpose: "核对前置材料", priority: "secondary", interactionRole: "input", sizeHint: "compact", readsState: [], writesState: [], propsSummary: [{ key: "items", value: "4 项会前任务" }] },
    ],
    omittedConsiderations: ["保持 5 个核心协作控件，避免干扰阅读冲突"],
  },
  widgetReasoning: "5 个控件契合 Q2 工作台。",
  layoutPlan: {
    archetype: "split_master_detail",
    viewport: "expanded_canvas",
    gridColumns: 12,
    sections: [
      { id: "sec_header", title: "总览与冲突预警", role: "header", layoutType: "stack", slots: [
        { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "总览" },
        { widgetId: "w_conflict_alert", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "冲突预警" },
      ] },
      { id: "sec_filters", title: "筛选条", role: "controls", layoutType: "stack", slots: [
        { widgetId: "w_filter_bar", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "过滤条件" },
      ] },
      { id: "sec_main", title: "周历与待办", role: "primary_workspace", layoutType: "split", slots: [
        { widgetId: "w_calendar", colSpan: 8, rowSpan: 1, minHeight: "lg", emphasis: "hero", notes: "周历议程" },
        { widgetId: "w_checklist", colSpan: 4, rowSpan: 1, minHeight: "lg", emphasis: "normal", notes: "会前待办" },
      ] },
    ],
    designNotes: "风险前置 → 筛选 → 8:4 主从工作区。",
    responsiveRules: ["窄屏下周历切为纵向列表"],
  },
  layoutReasoning: "5 个控件完整落位，满足 Q2。",
  dataTrack: {
    engine: "browser_js",
    computeProfile: "schedule_conflict_check",
    initialState: [
      { key: "selectedTrack", valueJson: "\"all\"" },
      { key: "selectedOwner", valueJson: "\"all\"" },
    ],
    widgetData: [
      { widgetId: "w_header", payloadJson: JSON.stringify({ title: "下周产品评审总览", subtitle: "覆盖需求、设计与技术 3 条评审线", tags: ["周历协同", "冲突检测"] }) },
      { widgetId: "w_conflict_alert", payloadJson: JSON.stringify({ severity: "warning", title: "检测到 2 处时间冲突", message: "周二 14:00「需求评审」与「设计走查」同时涉及林薇；周四 10:00 存在会议室重叠。" }) },
      { widgetId: "w_filter_bar", payloadJson: JSON.stringify({ facets: [
        { key: "selectedTrack", label: "评审线", options: [{ value: "all", label: "全部" }, { value: "需求评审", label: "需求评审" }, { value: "设计走查", label: "设计走查" }, { value: "技术评议", label: "技术评议" }] },
        { key: "selectedOwner", label: "负责人", options: [{ value: "all", label: "全部" }, { value: "林薇", label: "林薇" }, { value: "陈宇", label: "陈宇" }, { value: "周航", label: "周航" }] },
      ] }) },
      { widgetId: "w_calendar", payloadJson: JSON.stringify({ days: ["周一", "周二", "周三", "周四", "周五"], events: [
        { day: "周一", timeRange: "10:00–11:30", title: "Q1 路线图需求预审", track: "需求评审", owner: "林薇", conflict: false },
        { day: "周二", timeRange: "14:00–15:30", title: "GenUI 工作台需求评审", track: "需求评审", owner: "林薇", conflict: true },
        { day: "周二", timeRange: "14:30–16:00", title: "移动端组件设计走查", track: "设计走查", owner: "林薇", conflict: true },
        { day: "周三", timeRange: "15:00–16:30", title: "Ark 并发限流技术评议", track: "技术评议", owner: "周航", conflict: false },
        { day: "周四", timeRange: "10:00–11:30", title: "双轨数据契约设计走查", track: "设计走查", owner: "陈宇", conflict: false },
        { day: "周五", timeRange: "16:00–17:00", title: "本周评审结论复盘", track: "技术评议", owner: "周航", conflict: false },
      ] }) },
      { widgetId: "w_checklist", payloadJson: JSON.stringify({ items: [
        { id: "s1", label: "PRD 终稿链接发到评审群", checked: true },
        { id: "s2", label: "确认周二冲突会议改期方案", checked: false },
        { id: "s3", label: "Figma 组件标注补充空状态", checked: false },
        { id: "s4", label: "准备 Ark 接口压测数据", checked: false },
      ] }) },
    ],
    computeScript: "",
    pythonScript: "",
    pythonOutputNote: "",
  },
};

const PRESET_BUNDLES: MockBundle[] = [
  TOKYO_BUNDLE,
  PHONE_BUNDLE,
  MORTGAGE_BUNDLE,
  SCHEDULE_BUNDLE,
];

function buildAdaptiveMock(prompt: string): MockBundle {
  const cleanPrompt = prompt.trim();
  const isSimpleQuestion =
    cleanPrompt.length < 30 &&
    /(什么是|是什么|为什么|怎么读|含义|解释|你好|hi\b|hello\b)/i.test(cleanPrompt) &&
    !/(规划|对比|计算|清单|表|图|日程|预算|推荐|方案|模拟)/.test(cleanPrompt);

  if (isSimpleQuestion) {
    const quadrant = resolveQuadrantFromScores(2, 2, false);
    return {
      match: () => true,
      intent: {
        uiNeeded: false,
        uiRationale: "简短概念解释或问候，轻量内联微卡片即可高效回答。",
        primaryIntent: "general_answer",
        taskDomain: "通用问答",
        taskTitle: "简明解答卡片",
        userGoal: `准确回答：${cleanPrompt.slice(0, 30)}`,
        interactionMode: "summary_card",
        complexity: "simple",
        fiveQuestions: {
          coreProblem: cleanPrompt,
          nextActions: ["直接阅读结论"],
          decisionsToMake: [],
          requiredInfo: ["一句话定义与关键要点"],
          acquisitionPlan: [
            { infoName: "概念解释", channel: "llm_knowledge", runtime: "none", detail: "模型直接输出" },
          ],
        },
        quadrantAssessment: {
          efficiencyScore: 2,
          efficiencyReason: "无参数调节需求。",
          contentScore: 2,
          contentReason: "单卡片短文本即可覆盖。",
          quadrant,
          quadrantRationale: "锁定 Q4 内联微卡片，避免过度渲染。",
        },
        hardwareAdaptation: getDefaultHardwareAdaptation("default"),
        entities: [{ key: "topic", label: "核心主题", value: cleanPrompt.slice(0, 20), editable: false }],
        dataRequirements: [{ name: "核心解释", source: "llm_knowledge", description: "要点列表" }],
        suggestedInteractions: ["阅读简短结论"],
      },
      intentReasoning: "识别为简短问答，效率 2 × 内容 2 → Q4_CARD。",
      widgetPlan: {
        summary: "克制使用 2 个轻量展示控件。",
        stateModel: [],
        dataContract: { computeEngine: "none", outputFields: [] },
        widgets: [
          { id: "w_brief", componentType: "markdown_brief", title: "核心解答", purpose: "简洁回答用户提问", priority: "primary", interactionRole: "display", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "format", value: "要点列表" }] },
          { id: "w_notice", componentType: "alert_callout", title: "已路由至 Q4 轻量卡片", purpose: "避免简单问答过度 UI 化", priority: "supporting", interactionRole: "display", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "severity", value: "info" }] },
        ],
        omittedConsiderations: ["已省略滑块、图表和表格"],
      },
      widgetReasoning: "基于 Q4_CARD 仅保留 2 个组件。",
      layoutPlan: {
        archetype: "single_column_flow",
        viewport: "inline_card",
        gridColumns: 12,
        sections: [
          { id: "sec_card", title: "内联微卡片", role: "primary_workspace", layoutType: "stack", slots: [
            { widgetId: "w_brief", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "内联解答" },
            { widgetId: "w_notice", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "象限说明" },
          ] },
        ],
        designNotes: "Q4 inline_card 单栏形态。",
        responsiveRules: ["全端单栏堆叠"],
      },
      layoutReasoning: "简单卡片单栏流式排布。",
      dataTrack: {
        engine: "static_json",
        computeProfile: "none",
        initialState: [],
        widgetData: [
          { widgetId: "w_brief", payloadJson: JSON.stringify({ heading: `关于「${cleanPrompt}」`, bullets: ["这是离线自适应演示卡片；接入 ARK_API_KEY 后将由 Doubao Seed 生成完整准确解答。"], conclusion: "简单问题不展开重看板，保持对话轻量。" }) },
          { widgetId: "w_notice", payloadJson: JSON.stringify({ severity: "info", title: "Q4 轻量路由生效", message: "评分位于低效率×低内容象限，仅渲染 2 个轻组件。" }) },
        ],
        computeScript: "",
        pythonScript: "",
        pythonOutputNote: "",
      },
    };
  }

  const shortTitle = cleanPrompt.replace(/[，。！？,.!?].*$/, "").slice(0, 18) || "动态交互工作台";
  const hasActionWords = /筛选|切换|调|滑块|计算|对比|排|管理|规划|看板/.test(cleanPrompt);
  const eff = hasActionWords ? 7 : 4;
  const cnt = 7;
  const quadrant = resolveQuadrantFromScores(eff, cnt, hasActionWords);

  return {
    match: () => true,
    intent: {
      uiNeeded: true,
      uiRationale: "自适应解析器根据任务复杂度路由至对应象限大框架。",
      primaryIntent: "explore_information",
      taskDomain: "综合分析",
      taskTitle: `${shortTitle}工作台`,
      userGoal: `围绕「${cleanPrompt.slice(0, 48)}」组织结构化信息与决策支持界面。`,
      interactionMode: hasActionWords ? "exploratory_view" : "summary_card",
      complexity: "medium",
      fiveQuestions: {
        coreProblem: cleanPrompt,
        nextActions: ["查看核心结论", hasActionWords ? "筛选或对比关键项" : "顺畅阅读要点"],
        decisionsToMake: hasActionWords
          ? [{ key: "filterMode", question: "优先关注哪一类条目？", optionsOrRange: "全部 / 核心 / 备选", impact: "收窄浏览范围" }]
          : [],
        requiredInfo: ["摘要标题", "核心指标", "对照卡片或图表", "总结建议"],
        acquisitionPlan: [
          { infoName: "核心信息条目", channel: "llm_knowledge", runtime: "none", detail: "离线自适应样例" },
        ],
      },
      quadrantAssessment: {
        efficiencyScore: eff,
        efficiencyReason: hasActionWords ? "检测到筛选/规划/对比等动作词。" : "以结构化阅读为主。",
        contentScore: cnt,
        contentReason: "属于多维度信息组织任务。",
        quadrant,
        quadrantRationale: `按二维评分自动锁定 ${quadrant} 大框架。`,
      },
      hardwareAdaptation: getDefaultHardwareAdaptation("default"),
      entities: [{ key: "topic", label: "主题目标", value: shortTitle, editable: false }],
      dataRequirements: [{ name: "结构化内容", source: "llm_knowledge", description: "示例数据" }],
      suggestedInteractions: ["查看结构化内容并结合实际业务接入 ARK_API_KEY"],
    },
    intentReasoning: `未命中预设波次，自适应评分（效率 ${eff} / 内容 ${cnt}）→ ${quadrant}。`,
    widgetPlan: {
      summary: "采用摘要头 + KPI + 简报 + 柱图 + 要点列表的平衡组合。",
      stateModel: [],
      dataContract: { computeEngine: "none", outputFields: [] },
      widgets: [
        { id: "w_header", componentType: "header_summary", title: `${shortTitle}`, purpose: "任务锚点", priority: "primary", interactionRole: "display", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "mode", value: quadrant }] },
        { id: "w_kpis", componentType: "kpi_metric_row", title: "核心摘要指标", purpose: "提炼量化锚点", priority: "primary", interactionRole: "display", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "metrics", value: "3 项摘要指标" }] },
        { id: "w_brief", componentType: "markdown_brief", title: "核心结论与建议", purpose: "结构化文字说明", priority: "primary", interactionRole: "display", sizeHint: "wide", readsState: [], writesState: [], propsSummary: [{ key: "format", value: "要点 + 结论" }] },
        { id: "w_chart", componentType: "bar_line_chart", title: "维度概览图", purpose: "可视化辅读", priority: "secondary", interactionRole: "display", sizeHint: "wide", readsState: [], writesState: [], propsSummary: [{ key: "chartType", value: "柱图" }] },
        { id: "w_checklist", componentType: "checklist_panel", title: "下一步行动", purpose: "可执行检查项", priority: "supporting", interactionRole: "input", sizeHint: "full", readsState: [], writesState: [], propsSummary: [{ key: "items", value: "行动清单" }] },
      ],
      omittedConsiderations: ["接入 ARK_API_KEY 后将由 Doubao Seed 为任意 Prompt 定制专属数据与控件"],
    },
    widgetReasoning: "5 个标准控件适配自适应场景。",
    layoutPlan: {
      archetype: quadrant === "Q3_BRIEF" ? "single_column_flow" : "bento_summary_grid",
      viewport: "expanded_canvas",
      gridColumns: 12,
      sections: [
        { id: "sec_all", title: "主内容区", role: "primary_workspace", layoutType: "stack", slots: [
          { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "标题" },
          { widgetId: "w_kpis", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "核心指标" },
          { widgetId: "w_brief", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "结论简报" },
          { widgetId: "w_chart", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "维度柱图" },
          { widgetId: "w_checklist", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "下一步" },
        ] },
      ],
      designNotes: "自适应单栏整洁布局。",
      responsiveRules: ["全端单栏 12 列堆叠"],
    },
    layoutReasoning: "5 个控件全覆盖，无留白冲突。",
    dataTrack: {
      engine: "static_json",
      computeProfile: "none",
      initialState: [],
      widgetData: [
        { widgetId: "w_header", payloadJson: JSON.stringify({ title: shortTitle, subtitle: cleanPrompt, tags: [quadrant, "自适应 Mock"] }) },
        { widgetId: "w_kpis", payloadJson: JSON.stringify({ metrics: [{ label: "象限落点", value: quadrant, delta: `效率 ${eff} / 内容 ${cnt}`, tone: "accent" }, { label: "控件数量", value: "5 个", delta: "标准白名单", tone: "neutral" }, { label: "校验状态", value: "100 分", delta: "契约一致", tone: "positive" }] }) },
        { widgetId: "w_brief", payloadJson: JSON.stringify({ heading: "离线自适应解析说明", bullets: ["当前未命中内置 5 个波次或 4 个预设，已按五问与二维评分自动组装骨架。"], conclusion: "填入 ARK_API_KEY 后将由 Doubao Seed 动态生成真实领域数据。" }) },
        { widgetId: "w_chart", payloadJson: JSON.stringify({ chartType: "bar", unit: "分", subtitle: "二维路由评分示意", series: [{ label: "交互效率", value: eff, secondary: 5.5 }, { label: "内容复杂度", value: cnt, secondary: 5.5 }], legend: ["当前评分", "象限阈值"] }) },
        { widgetId: "w_checklist", payloadJson: JSON.stringify({ items: [{ id: "a1", label: "在模型配置中填入真实 ARK_API_KEY", checked: false }, { id: "a2", label: "基于当前 Prompt 调优左轨数据契约", checked: false }] }) },
      ],
      computeScript: "",
    pythonScript: "",
      pythonOutputNote: "",
    },
  };
}

function inferGlassesSensorDetail(prompt: string): string {
  if (/羊肉|烤|做饭|食材|菜|配料|煮|吃/i.test(prompt)) {
    return "Meta Ray-Ban Display 12MP RGB 镜头第一视角估测桌上羊肉分量/肥瘦与聚餐人数";
  }
  if (/超市|牛奶|手机|商品|买|挑|比价|选/i.test(prompt)) {
    return "Meta Ray-Ban Display 12MP RGB 镜头（3x 变焦）扫描货架价签与配料/营养表 OCR";
  }
  if (/旅行|大理|东京|路线|景点|逛|天气/i.test(prompt)) {
    return "Meta Ray-Ban Display 12MP RGB 镜头识别眼前路牌地标，协同手机定位导航";
  }
  return "Meta Ray-Ban Display 12MP RGB 镜头第一视角捕捉眼前物体与关键文字 OCR";
}

function adaptBundleForHardware(
  base: MockBundle,
  prompt: string,
  hardware: HardwareScenarioId,
): MockBundle {
  const bundle: MockBundle = {
    match: base.match,
    intent: structuredClone(base.intent),
    intentReasoning: base.intentReasoning,
    widgetPlan: structuredClone(base.widgetPlan),
    widgetReasoning: base.widgetReasoning,
    layoutPlan: structuredClone(base.layoutPlan),
    layoutReasoning: base.layoutReasoning,
    dataTrack: structuredClone(base.dataTrack),
  };
  if (hardware === "default") {
    return bundle;
  }

  const hwSpec = HARDWARE_SCENARIOS[hardware];
  const sensorNeed = promptNeedsPhysicalSensor(prompt);

  if (hardware === "ai_glasses_rgb" || hardware === "android_xr_glasses") {
    const isAndroidXr = hardware === "android_xr_glasses";
    const sensorDesc = inferGlassesSensorDetail(prompt);
    const trimmedDecisions = bundle.intent.fiveQuestions.decisionsToMake;
    const hasDecision = trimmedDecisions.length > 0;
    const newEff = hasDecision
      ? Math.min(7, Math.max(6, bundle.intent.quadrantAssessment.efficiencyScore))
      : Math.min(4, bundle.intent.quadrantAssessment.efficiencyScore);
    const realCnt = bundle.intent.quadrantAssessment.contentScore;
    const newQuadrant = resolveQuadrantFromScores(newEff, realCnt, hasDecision);

    const dynamicSensorInputs: string[] = [];
    if (sensorNeed.needsCamera) {
      dynamicSensorInputs.push(
        isAndroidXr
          ? "Jetpack Projected RGB 镜头 + Gemini Live 实景识别与 OCR"
          : sensorDesc,
      );
    }
    if (sensorNeed.needsLocation || sensorNeed.needsSpatialDepth) {
      dynamicSensorInputs.push(
        isAndroidXr
          ? "ARCore for Jetpack XR 空间定位与运动追踪"
          : "协同手机实时定位与空间方向感知",
      );
    }

    bundle.intent.hardwareAdaptation = isAndroidXr
      ? {
          hardware: "android_xr_glasses",
          primaryInputModalities: [
            "镜腿触控板滑动/轻点（Glimmer 翡翠青轮廓焦点）",
            "Gemini Live 语音指令（辅助微调）",
            ...(sensorNeed.needsCamera ? ["Jetpack Projected 第一视角识图"] : []),
          ],
          sensorInputs: dynamicSensorInputs,
          displayConstraint:
            "Android XR 光学透视 Glimmer · 黑底全透明 · 合并高密度单列 HUD（不限控件数）",
          quadrantShiftNote:
            "对照 Jetpack Compose Glimmer 主动视觉直出全部关键信息（不依赖语音追问），按需启用传感器并合并高密度卡片",
        }
      : {
          hardware: "ai_glasses_rgb",
          primaryInputModalities: [
            "Meta Neural Band sEMG 肌电微手势",
            "6 麦空间语音指令（辅助微调）",
            ...(sensorNeed.needsCamera ? ["12MP RGB 第一视角扫视/3x 变焦"] : []),
          ],
          sensorInputs: dynamicSensorInputs,
          displayConstraint:
            "右眼单目 600×600 · 主动视觉全显 · 合并高密度单列 HUD（不限控件数）",
          quadrantShiftNote:
            "对照 Meta Ray-Ban Display 主动视觉直出全部判定与关键数据（不默认用户语音追问），先不限控件再合并同类按优先级排布",
        };

    bundle.intent.fiveQuestions.nextActions = isAndroidXr
      ? [
          "抬眼在 Glimmer 光学卡片直接看清全部判定、指标与风险（无需语音追问）",
          "如需微调，轻滑镜腿触控板切焦轻点，或语音唤起 Gemini 辅助",
        ]
      : [
          "抬眼即可直接看清全部判定、关键指标与风险提示（无需语音追问）",
          "如需调整，用 Neural Band 轻捏/旋腕或语音微调核心选项",
        ];
    bundle.intent.fiveQuestions.decisionsToMake = trimmedDecisions;

    if (sensorNeed.needsCamera) {
      bundle.intent.fiveQuestions.acquisitionPlan = [
        {
          infoName: "第一视角场景与实物特征",
          channel: "camera_vision",
          runtime: "edge_vlm",
          detail: isAndroidXr
            ? "Jetpack Projected 镜头 + Gemini Live 实景 OCR/识物"
            : sensorDesc,
        },
        ...bundle.intent.fiveQuestions.acquisitionPlan
          .filter((a) => a.channel !== "camera_vision")
          .slice(0, 2),
      ];
    }

    bundle.intent.quadrantAssessment = {
      efficiencyScore: newEff,
      efficiencyReason: hasDecision
        ? isAndroidXr
          ? "同类微操合并后以镜腿滑选/轻点快调，Glimmer 轮廓清晰聚焦。"
          : "同类微操合并后以 Neural Band 手势/语音快调。"
        : "光学透视 HUD 主动视觉直出全部结论与关键条件。",
      contentScore: realCnt,
      contentReason: "按任务真实必要信息量如实评估，不因眼镜小屏人为隐去关键信息。",
      quadrant: newQuadrant,
      quadrantRationale: isAndroidXr
        ? `按 Jetpack Compose Glimmer 光学规范保留全部必要信息，合并同类后单列排布（${newQuadrant}）。`
        : `按 Meta Ray-Ban Display 主动视觉全显规范保留全部必要信息，合并同类后单列排布（${newQuadrant}）。`,
    };
    bundle.intentReasoning = isAndroidXr
      ? `[Android XR Glimmer] ${sensorNeed.needsCamera ? "按需启用实景视觉" : "无需强制摄像头"}；主动视觉全显 + 合并高密度单列 HUD → ${newQuadrant}。`
      : `[Meta Ray-Ban Display] ${sensorNeed.needsCamera ? sensorDesc : "纯计算/信息场景无需强制摄像头"}；主动视觉全显 + 不限控件合并排布 → ${newQuadrant}。`;

    // Convert avoidWidgets into HUD-compliant high-density equivalents instead of dropping info
    const convertedWidgets = bundle.widgetPlan.widgets.map((w) => {
      if (w.componentType === "comparison_table") {
        return { ...w, componentType: "key_value_details" as const };
      }
      if (w.componentType === "form_group") {
        return { ...w, componentType: "stepper_toggle_group" as const };
      }
      if (w.componentType === "calendar_agenda") {
        return { ...w, componentType: "timeline_schedule" as const };
      }
      return w;
    });

    const keptWidgets = [...convertedWidgets].sort(
      (a, b) =>
        getGlassesWidgetPriority(a.componentType) -
        getGlassesWidgetPriority(b.componentType),
    );
    const keptIds = new Set(keptWidgets.map((w) => w.id));
    const usedStateKeys = new Set<string>();
    for (const w of keptWidgets) {
      for (const k of w.readsState) usedStateKeys.add(k);
      for (const k of w.writesState) usedStateKeys.add(k);
    }
    const keptStateModel = bundle.widgetPlan.stateModel.filter((s) =>
      usedStateKeys.has(s.key),
    );
    const declaredKeys = new Set(keptStateModel.map((s) => s.key));
    for (const w of keptWidgets) {
      w.readsState = w.readsState.filter((k) => declaredKeys.has(k));
      w.writesState = w.writesState.filter((k) => declaredKeys.has(k));
    }
    bundle.widgetPlan.widgets = keptWidgets;
    bundle.widgetPlan.stateModel = keptStateModel;
    bundle.widgetPlan.dataContract.outputFields =
      bundle.widgetPlan.dataContract.outputFields
        .map((f) => ({
          ...f,
          consumedByWidgets: f.consumedByWidgets.filter((id) => keptIds.has(id)),
        }))
        .filter((f) => f.consumedByWidgets.length > 0);
    bundle.widgetPlan.summary = isAndroidXr
      ? `Android XR Glimmer 主动视觉 HUD（共 ${keptWidgets.length} 个合并模块，按优先级单列排序）。`
      : `Meta Ray-Ban Display 主动视觉全显 HUD（共 ${keptWidgets.length} 个合并模块，按信息优先级单列排序）。`;
    bundle.widgetPlan.omittedConsiderations = [
      "未删减任何必要决策信息；已将宽表/打字表单/周历等非眼镜规范组件无损替换为高密度键值卡/步进开关/时间轴。",
    ];
    bundle.widgetReasoning = `[${hwSpec.shortLabel}] 保留全部 ${keptWidgets.length} 个信息模块（转换 ${hwSpec.avoidWidgets.join("/")}），按优先级排序呈现。`;

    bundle.layoutPlan = {
      archetype: "single_column_flow",
      viewport: "inline_card",
      gridColumns: 12,
      sections: [
        {
          id: isAndroidXr ? "sec_android_xr_hud" : "sec_glasses_hud",
          title: isAndroidXr
            ? "Android XR Glimmer 主动视觉 HUD（按优先级排序）"
            : "Meta Display 主动视觉 HUD（按优先级排序）",
          role: "primary_workspace",
          layoutType: "stack",
          slots: keptWidgets.map((w, idx) => ({
            widgetId: w.id,
            colSpan: 12,
            rowSpan: 1,
            minHeight: "sm",
            emphasis: idx <= 2 ? "hero" : "normal",
            notes: w.title,
          })),
        },
      ],
      designNotes: isAndroidXr
        ? "Android XR Jetpack Compose Glimmer：黑底全透明、翡翠青轮廓焦点、合并高密度单列堆叠。"
        : "Meta Ray-Ban Display 主动视觉全显：不限控件数、合并同类提升密度，按信息优先级与交互规范单列堆叠。",
      responsiveRules: [
        isAndroidXr
          ? "Android XR OST 光学镜片：黑底全透明、目标间距≥8dp、镜腿滑动切焦与轻点确认"
          : "Meta Ray-Ban Display 600×600 · 主动视觉全显：全部必要信息直接展示，Neural Band 肌电微手势与语音仅作辅助微调",
      ],
    };
    bundle.layoutReasoning = `[${hwSpec.shortLabel}] 锁定 single_column_flow + 按信息优先级全量展示。`;
    return bundle;
  }

  if (hardware === "pico_os_6") {
    const spatialSensors: string[] = [];
    if (sensorNeed.needsSpatialDepth || sensorNeed.needsCamera) {
      spatialSensors.push("PICO Space Pro 12ms 彩色透视 + SensePack 房间网格/空间锚点");
    }
    bundle.intent.hardwareAdaptation = {
      hardware: "pico_os_6",
      primaryInputModalities: [
        "眼手协同（注视目标 + 捏合确认）",
        "PanoScreen 360° 空间多窗 / 蓝牙键鼠",
        "Cloud Crystal 自适应毛玻璃窗口",
      ],
      sensorInputs: spatialSensors,
      displayConstraint:
        "PICO OS 6 Cloud Crystal · 40~45 PPD 超清 12 栅格空间毛玻璃多栏工作台",
      quadrantShiftNote:
        "对照 PICO Space Pro (40+ PPD) 完整保留 12 栅格高密度多栏布局，按需启用空间透视感知",
    };
    bundle.intent.fiveQuestions.nextActions = [
      "眼动注视高频控件轻捏微调，在 Cloud Crystal 多栏窗并行核对指标与图表",
      "按需将辅助明细展开到 360dp 侧附窗（Subwindow）或结合键鼠深入编辑",
    ];
    if (sensorNeed.needsSpatialDepth) {
      bundle.intent.fiveQuestions.acquisitionPlan = [
        {
          infoName: "空间深度与房间透视参考",
          channel: "device_sensor",
          runtime: "none",
          detail: "PICO 12ms 彩色透视 + SensePack 空间建图按需采集",
        },
        ...bundle.intent.fiveQuestions.acquisitionPlan.slice(0, 2),
      ];
    }
    bundle.intentReasoning = `[PICO OS 6] ${bundle.intentReasoning} 依托 40~45 PPD Cloud Crystal 空间毛玻璃窗口承载高密度 12 栅格多栏工作台。`;
    bundle.widgetPlan.summary = `PICO OS 6 Cloud Crystal 空间多栏看板（共 ${bundle.widgetPlan.widgets.length} 个高密度模块，适配眼手捏合与键鼠）。`;
    bundle.layoutPlan.designNotes = `PICO OS 6 Cloud Crystal 12 栅格空间毛玻璃排布（40~45 PPD），支持眼手注视捏合与 PanoScreen 多窗并行。`;
    bundle.layoutPlan.responsiveRules = [
      "PICO OS 6 Shared Space：主窗保持 12 栅格高密度多栏，辅助明细可停靠 360dp 侧附窗 Subwindow",
    ];
    return bundle;
  }

  // smartphone (iPhone 18 Pro) — task-driven sensors only!
  const mobileSensors: string[] = [];
  if (sensorNeed.needsCamera) {
    mobileSensors.push("iPhone 18 Pro 全 48MP 三摄 Visual Intelligence 实景识图/OCR");
  }
  if (sensorNeed.needsSpatialDepth) {
    mobileSensors.push("LiDAR 激光雷达测距与体积估算");
  }
  if (sensorNeed.needsLocation) {
    mobileSensors.push("双频 GPS + U2 超宽带精准定位");
  }
  bundle.intent.hardwareAdaptation = {
    hardware: "smartphone",
    primaryInputModalities: [
      "6.3\" ProMotion 单手拇指触控",
      "缩小版灵动岛（3 项 Live Activities）",
      ...(sensorNeed.needsCamera
        ? ["Camera Control 视觉智能"]
        : ["系统一键分享 / A20 Pro 端侧重算"]),
    ],
    sensorInputs: mobileSensors,
    displayConstraint: "6.3\" Super Retina XDR 竖屏单列高密度卡片（3~7 模块，460 ppi · 120Hz）",
    quadrantShiftNote: "对照 iPhone 18 Pro 依托 A20 Pro 端侧算力按需调用传感器，收口为高信噪比单手竖屏卡片流",
  };
  bundle.intent.fiveQuestions.nextActions = sensorNeed.needsCamera
    ? [
        "按 Camera Control 一键 Visual Intelligence 拍图核对或测距",
        "单手微调核心参数并将关键进度挂起到灵动岛 Live Activity",
      ]
    : [
        "单手拇指滑动/切换核心参数，实时查看重算结果与建议",
        "勾选进度清单，将核心结论一键分享或挂起到灵动岛 Live Activity",
      ];
  if (sensorNeed.needsCamera || sensorNeed.needsSpatialDepth || sensorNeed.needsLocation) {
    const mobileAcq = [];
    if (sensorNeed.needsSpatialDepth || sensorNeed.needsLocation) {
      mobileAcq.push({
        infoName: sensorNeed.needsSpatialDepth ? "LiDAR 空间尺寸" : "双频 GPS 定位上下文",
        channel: "device_sensor" as const,
        runtime: "none" as const,
        detail: sensorNeed.needsSpatialDepth
          ? "iPhone 18 Pro LiDAR 按需测距与体积估算"
          : "双频 GPS 自动获取当前位置与周边距离",
      });
    }
    if (sensorNeed.needsCamera) {
      mobileAcq.push({
        infoName: "48MP Visual Intelligence 包装/实物识图",
        channel: "camera_vision" as const,
        runtime: "edge_vlm" as const,
        detail: "Camera Control 触发 A20 Pro 端侧视觉智能 OCR",
      });
    }
    bundle.intent.fiveQuestions.acquisitionPlan = [
      ...mobileAcq,
      ...bundle.intent.fiveQuestions.acquisitionPlan
        .filter((a) => a.channel !== "device_sensor" && a.channel !== "camera_vision")
        .slice(0, Math.max(1, 3 - mobileAcq.length)),
    ];
  }
  bundle.intentReasoning = `[iPhone 18 Pro] ${bundle.intentReasoning} 按需启用传感器，结合 6.3" ProMotion 单手竖屏精简高密度卡片。`;

  const shell = QUADRANT_SHELLS[bundle.intent.quadrantAssessment.quadrant];
  const maxMobile = Math.min(shell.recommendedWidgetRange[1], hwSpec.maxRecommendedWidgets);
  // Replace avoidWidgets (calendar_agenda -> timeline_schedule) and keep canonical priority ordering
  const adaptedWidgets = bundle.widgetPlan.widgets
    .map((w) =>
      hwSpec.avoidWidgets.includes(w.componentType)
        ? { ...w, componentType: "timeline_schedule" as const }
        : w,
    )
    .slice(0, maxMobile);
  const keptIds = new Set(adaptedWidgets.map((w) => w.id));
  const usedKeys = new Set<string>();
  for (const w of adaptedWidgets) {
    for (const k of w.readsState) usedKeys.add(k);
    for (const k of w.writesState) usedKeys.add(k);
  }
  const keptState = bundle.widgetPlan.stateModel.filter((s) => usedKeys.has(s.key));
  const declaredKeys = new Set(keptState.map((s) => s.key));
  for (const w of adaptedWidgets) {
    w.readsState = w.readsState.filter((k) => declaredKeys.has(k));
    w.writesState = w.writesState.filter((k) => declaredKeys.has(k));
  }
  bundle.widgetPlan.widgets = adaptedWidgets;
  bundle.widgetPlan.stateModel = keptState;
  bundle.widgetPlan.dataContract.outputFields =
    bundle.widgetPlan.dataContract.outputFields
      .map((f) => ({
        ...f,
        consumedByWidgets: f.consumedByWidgets.filter((id) => keptIds.has(id)),
      }))
      .filter((f) => f.consumedByWidgets.length > 0);
  bundle.widgetPlan.summary = `iPhone 18 Pro 6.3\" 竖屏高密度卡片（共 ${adaptedWidgets.length} 个模块），适配单手拇指操作与灵动岛挂起。`;
  bundle.widgetReasoning = `[iPhone 18 Pro] 精简至 ${adaptedWidgets.length} 个 6.3\" 竖屏友好控件。`;

  bundle.layoutPlan = {
    archetype: shell.allowedArchetypes[0],
    viewport: shell.defaultViewport,
    gridColumns: 12,
    sections: [
      {
        id: "sec_mobile_flow",
        title: "iPhone 18 Pro 单列竖屏视图",
        role: "primary_workspace",
        layoutType: "stack",
        slots: adaptedWidgets.map((w, idx) => ({
          widgetId: w.id,
          colSpan: 12,
          rowSpan: 1,
          minHeight: idx === 0 ? "sm" : "md",
          emphasis: idx === 1 ? "hero" : "normal",
          notes: w.title,
        })),
      },
    ],
    designNotes: "iPhone 18 Pro 6.3\" XDR 单列竖屏排布，零横向滚动。",
    responsiveRules: ["iPhone 18 Pro 6.3\" ProMotion 竖屏：单手拇指单列堆叠，支持灵动岛 Live Activities 挂起"],
  };
  bundle.layoutReasoning = `[iPhone 18 Pro] 单列竖屏流式排布，${adaptedWidgets.length} 个控件全覆盖。`;
  return bundle;
}

function resolveBundle(
  prompt: string,
  hardware: HardwareScenarioId = "default",
): MockBundle {
  const wave = matchEvalWave(prompt);
  const base: MockBundle = wave
    ? {
        match: () => true,
        intent: wave.intent,
        intentReasoning: wave.intentReasoning,
        widgetPlan: wave.widgetPlan,
        widgetReasoning: wave.widgetReasoning,
        layoutPlan: wave.layoutPlan,
        layoutReasoning: wave.layoutReasoning,
        dataTrack: wave.dataTrack,
      }
    : PRESET_BUNDLES.find((b) => b.match(prompt)) ?? buildAdaptiveMock(prompt);
  const adapted = adaptBundleForHardware(base, prompt, hardware);
  adapted.layoutPlan = enforceUniversalPriorityLayout(
    adapted.intent,
    adapted.widgetPlan,
    adapted.layoutPlan,
  );
  return adapted;
}

export function resolveMockDataTrack(
  prompt: string,
  hardware: HardwareScenarioId = "default",
  widgetPlan?: WidgetPlanResult,
): DataTrackPayload {
  const bundle = resolveBundle(prompt, hardware);
  const track = structuredClone(bundle.dataTrack);
  const stateMap = parseStateMap(track.initialState);
  const baseDataMap = parseWidgetDataMap(track.widgetData);
  const liveMap = computeLiveWidgetData(track.computeProfile, stateMap, baseDataMap);
  const allowedIds = widgetPlan
    ? new Set(widgetPlan.widgets.map((w) => w.id))
    : null;
  track.widgetData = Object.entries(liveMap)
    .filter(([widgetId]) => !allowedIds || allowedIds.has(widgetId))
    .map(([widgetId, payload]) => ({
      widgetId,
      payloadJson: JSON.stringify(payload),
    }));
  return track;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function estimateTokens(obj: unknown): number {
  return Math.max(80, Math.round(JSON.stringify(obj).length * 0.65));
}

export async function runMockIntent(
  prompt: string,
  config: StageModelConfig,
  delayMs = 200,
  hardware: HardwareScenarioId = "default",
): Promise<StageExecutionResult<IntentResult>> {
  const startedAt = Date.now();
  await sleep(delayMs);
  const bundle = resolveBundle(prompt, hardware);
  const promptTokens = estimateTokens(prompt) + 400;
  const completionTokens = estimateTokens(bundle.intent);
  return {
    stage: "intent",
    data: structuredClone(bundle.intent),
    reasoningContent: bundle.intentReasoning,
    telemetry: {
      provider: "mock",
      model: `${config.model} (mock)`,
      thinkingMode: config.thinkingMode,
      reasoningEffort: config.thinkingMode === "disabled" ? undefined : config.reasoningEffort,
      latencyMs: Math.max(1, Date.now() - startedAt),
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    },
  };
}

export async function runMockWidgets(
  prompt: string,
  intent: IntentResult,
  config: StageModelConfig,
  delayMs = 260,
  hardware: HardwareScenarioId = intent.hardwareAdaptation?.hardware ?? "default",
): Promise<StageExecutionResult<WidgetPlanResult>> {
  const startedAt = Date.now();
  await sleep(delayMs);
  const bundle = resolveBundle(prompt, hardware);
  const promptTokens = estimateTokens(intent) + 900;
  const completionTokens = estimateTokens(bundle.widgetPlan);
  return {
    stage: "widgets",
    data: structuredClone(bundle.widgetPlan),
    reasoningContent: bundle.widgetReasoning,
    telemetry: {
      provider: "mock",
      model: `${config.model} (mock)`,
      thinkingMode: config.thinkingMode,
      reasoningEffort: config.thinkingMode === "disabled" ? undefined : config.reasoningEffort,
      latencyMs: Math.max(1, Date.now() - startedAt),
      promptTokens,
      completionTokens,
      reasoningTokens: config.thinkingMode === "disabled" ? undefined : 140,
      totalTokens: promptTokens + completionTokens,
    },
  };
}

function reconcileLayoutWithWidgets(
  baseLayout: LayoutPlanResult,
  widgetPlan: WidgetPlanResult,
): LayoutPlanResult {
  const validIds = new Set(widgetPlan.widgets.map((w) => w.id));
  const placedIds = new Set<string>();

  const cleanedSections = baseLayout.sections
    .map((sec) => {
      const keptSlots = sec.slots.filter((slot) => {
        if (!validIds.has(slot.widgetId) || placedIds.has(slot.widgetId)) {
          return false;
        }
        placedIds.add(slot.widgetId);
        return true;
      });
      return { ...sec, slots: keptSlots };
    })
    .filter((sec) => sec.slots.length > 0);

  const missingWidgets = widgetPlan.widgets.filter((w) => !placedIds.has(w.id));
  if (missingWidgets.length > 0) {
    cleanedSections.push({
      id: "sec_added_widgets",
      title: "补充排布控件",
      role: "secondary_insights",
      layoutType: "grid",
      slots: missingWidgets.map((w) => ({
        widgetId: w.id,
        colSpan:
          w.sizeHint === "full"
            ? 12
            : w.sizeHint === "wide"
              ? 8
              : w.sizeHint === "medium"
                ? 6
                : 4,
        rowSpan: 1,
        minHeight: "md",
        emphasis: w.priority === "primary" ? "hero" : "normal",
        notes: "根据上游修改后的控件清单自动补充落位",
      })),
    });
  }

  return { ...baseLayout, sections: cleanedSections };
}

export async function runMockLayout(
  prompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  config: StageModelConfig,
  delayMs = 220,
  hardware: HardwareScenarioId = intent.hardwareAdaptation?.hardware ?? "default",
): Promise<StageExecutionResult<LayoutPlanResult>> {
  const startedAt = Date.now();
  await sleep(delayMs);
  const bundle = resolveBundle(prompt, hardware);
  const reconciled = reconcileLayoutWithWidgets(
    structuredClone(bundle.layoutPlan),
    widgetPlan,
  );
  const layout = enforceUniversalPriorityLayout(intent, widgetPlan, reconciled);
  const promptTokens = estimateTokens(widgetPlan) + estimateTokens(intent) + 460;
  const completionTokens = estimateTokens(layout);
  return {
    stage: "layout",
    data: layout,
    reasoningContent: bundle.layoutReasoning,
    telemetry: {
      provider: "mock",
      model: `${config.model} (mock)`,
      thinkingMode: config.thinkingMode,
      reasoningEffort: config.thinkingMode === "disabled" ? undefined : config.reasoningEffort,
      latencyMs: Math.max(1, Date.now() - startedAt),
      promptTokens,
      completionTokens,
      reasoningTokens: config.thinkingMode === "disabled" ? undefined : 185,
      totalTokens: promptTokens + completionTokens,
    },
  };
}

export async function runMockMergedPlan(
  prompt: string,
  intent: IntentResult,
  config: StageModelConfig,
  delayMs = 260,
  hardware: HardwareScenarioId = intent.hardwareAdaptation?.hardware ?? "default",
): Promise<{
  widgetPlan: WidgetPlanResult;
  layoutPlan: LayoutPlanResult;
  widgetReasoning: string;
  layoutReasoning: string;
  widgetTelemetry: StageExecutionResult<WidgetPlanResult>["telemetry"];
  layoutTelemetry: StageExecutionResult<LayoutPlanResult>["telemetry"];
  mergedLatencyMs: number;
}> {
  const startedAt = Date.now();
  await sleep(delayMs);
  const bundle = resolveBundle(prompt, hardware);
  const mergedLatencyMs = Math.max(1, Date.now() - startedAt);
  const promptTokens = estimateTokens(intent) + 1020;
  const wc = estimateTokens(bundle.widgetPlan);
  const lc = estimateTokens(bundle.layoutPlan);

  return {
    widgetPlan: structuredClone(bundle.widgetPlan),
    layoutPlan: structuredClone(bundle.layoutPlan),
    widgetReasoning: bundle.widgetReasoning,
    layoutReasoning: bundle.layoutReasoning,
    widgetTelemetry: {
      provider: "mock",
      model: `${config.model} (mock·merged)`,
      thinkingMode: config.thinkingMode,
      reasoningEffort: config.thinkingMode === "disabled" ? undefined : config.reasoningEffort,
      latencyMs: mergedLatencyMs,
      promptTokens,
      completionTokens: wc,
      reasoningTokens: config.thinkingMode === "disabled" ? undefined : 90,
      totalTokens: promptTokens + wc,
    },
    layoutTelemetry: {
      provider: "mock",
      model: `${config.model} (同跳输出)`,
      thinkingMode: config.thinkingMode,
      reasoningEffort: config.thinkingMode === "disabled" ? undefined : config.reasoningEffort,
      latencyMs: 0,
      promptTokens: 0,
      completionTokens: lc,
      totalTokens: lc,
    },
    mergedLatencyMs,
  };
}

export function buildStaticDemoBlueprint(
  prompt: string,
  hardware: HardwareScenarioId = "default",
): UiBlueprint {
  const wave = matchEvalWave(prompt);
  if (wave && hardware === "default") {
    return buildWaveBlueprint(wave.id);
  }
  const bundle = resolveBundle(prompt, hardware);
  const intent = structuredClone(bundle.intent);
  const widgetPlan = structuredClone(bundle.widgetPlan);
  const layoutPlan = structuredClone(bundle.layoutPlan);
  const dataTrack = resolveMockDataTrack(prompt, hardware, widgetPlan);
  const integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan);
  const polish = runDeterministicPolish(intent, widgetPlan, layoutPlan, integrity);
  const markdownSpec = buildMarkdownSpec(
    intent,
    widgetPlan,
    layoutPlan,
    dataTrack,
    polish,
  );

  const ip = estimateTokens(prompt) + 400;
  const ic = estimateTokens(intent);
  const wp = estimateTokens(intent) + 900;
  const wc = estimateTokens(widgetPlan);
  const lc = estimateTokens(layoutPlan);

  return {
    version: "0.2.0",
    generatedAt: "2026-12-24T00:00:00.000Z",
    prompt,
    provider: "mock",
    hardwareScenario: hardware,
    executionMode: "fast_merged",
    adaptiveThinking: true,
    llmPolish: false,
    totalLatencyMs: 220 + 310 + 38,
    llmHops: 3,
    intent,
    widgetPlan,
    layoutPlan,
    dataTrack,
    polish,
    markdownSpec,
    integrity,
    telemetry: {
      intent: { provider: "mock", model: "deepseek-v4-1-flash-261214 (mock)", thinkingMode: "disabled", latencyMs: 220, promptTokens: ip, completionTokens: ic, totalTokens: ip + ic },
      widgets: { provider: "mock", model: "deepseek-v4-1-flash-261214 (mock·merged)", thinkingMode: "disabled", latencyMs: 310, promptTokens: wp, completionTokens: wc, totalTokens: wp + wc },
      layout: { provider: "mock", model: "deepseek-v4-1-flash-261214 (同跳输出)", thinkingMode: "disabled", latencyMs: 0, promptTokens: 0, completionTokens: lc, totalTokens: lc },
    },
    assemblyTelemetry: {
      provider: "mock",
      model: `${dataTrack.engine} + polish`,
      thinkingMode: "disabled",
      latencyMs: 38,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    },
    reasoning: {
      intent: bundle.intentReasoning,
      widgets: bundle.widgetReasoning,
      layout: bundle.layoutReasoning,
    },
    prompts: {
      intent: buildIntentPrompt(prompt, hardware),
      widgets: buildWidgetsPrompt(prompt, intent),
      layout: buildLayoutPrompt(prompt, intent, widgetPlan),
    },
  };
}
