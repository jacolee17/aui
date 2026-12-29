import { getDefaultHardwareAdaptation } from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS, type QuadrantId } from "@/lib/catalog/quadrants";
import { buildIntentPrompt } from "@/lib/prompts/intent-prompt";
import { buildWidgetsPrompt } from "@/lib/prompts/widgets-prompt";
import { buildLayoutPrompt } from "@/lib/prompts/layout-prompt";
import { buildMarkdownSpec } from "@/lib/pipeline/markdown-spec";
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
import type { UiBlueprint } from "@/lib/schemas/pipeline";

export type EvalWaveId =
  | "wave_q1_lamb"
  | "wave_q1_fitness_dyn"
  | "wave_q1_tax"
  | "wave_q2_dali"
  | "wave_q3_rag"
  | "wave_q4_weather"
  | "wave_q2_roi_py";

export interface EvalWaveDefinition {
  id: EvalWaveId;
  shortTag: string;
  label: string;
  quadrant: QuadrantId;
  prompt: string;
  intent: IntentResult;
  intentReasoning: string;
  widgetPlan: WidgetPlanResult;
  widgetReasoning: string;
  layoutPlan: LayoutPlanResult;
  layoutReasoning: string;
  dataTrack: DataTrackPayload;
}

const ROI_PYTHON_SCRIPT = `import json
import sys

payload = json.load(sys.stdin)
total_budget = float(payload.get("total_budget_wan", 50.0))
channels = payload.get("channels", [])
step = 0.5
steps = int(round(total_budget / step))

alloc = {c["id"]: 0.5 for c in channels}
remaining = max(0, steps - len(channels))

def gmv(c, x):
    return c["scale"] * (max(x, 0.05) ** c["alpha"])

def marginal(c, x):
    return gmv(c, x + step) - gmv(c, x)

for _ in range(remaining):
    best = max(channels, key=lambda c: marginal(c, alloc[c["id"]]))
    alloc[best["id"]] += step

results = []
total_gmv = 0.0
baseline_gmv = 0.0
for c in channels:
    b = round(alloc[c["id"]], 2)
    g = round(gmv(c, b), 2)
    bg = round(gmv(c, float(c["baseline"])), 2)
    total_gmv += g
    baseline_gmv += bg
    share = round((b / total_budget) * 100, 1)
    results.append({
        "id": c["id"],
        "name": c["name"],
        "budgetWan": b,
        "sharePct": share,
        "projectedGmvWan": g,
        "baselineGmvWan": bg,
        "roi": round(g / max(b, 0.05), 2),
    })

lift_pct = round(((total_gmv - baseline_gmv) / max(baseline_gmv, 1.0)) * 100, 1)
print(json.dumps({
    "totalBudgetWan": total_budget,
    "totalGmvWan": round(total_gmv, 2),
    "baselineGmvWan": round(baseline_gmv, 2),
    "liftPct": lift_pct,
    "blendedRoi": round(total_gmv / max(total_budget, 0.1), 2),
    "channels": results,
}, ensure_ascii=False))
`;

export const EVAL_WAVE_DEFS: EvalWaveDefinition[] = [
  // Wave 0 / Latest Test: Q1_TOOL — 烤羊肉备料与配料计算台
  {
    id: "wave_q1_lamb",
    shortTag: "Q1 工具",
    label: "烤羊肉备料计算",
    quadrant: "Q1_TOOL",
    prompt: "我要准备烤羊肉，但不确定准备多少料",
    intent: {
      uiNeeded: true,
      uiRationale:
        "备料数量强依赖人数、饭量、烤法（串/带骨羊排/空气炸锅）和配菜占比，纯文字只能给粗略经验，交互式计算器能直接输出精准克重与可勾选采购清单。",
      primaryIntent: "calculate_simulate",
      taskDomain: "烹饪备料",
      taskTitle: "烤羊肉备料与配料计算台",
      userGoal: "按人数、饭量与烤法一键算出羊肉、肥瘦配比、腌料/撒料克重与配菜采购清单。",
      interactionMode: "interactive_tool",
      complexity: "medium",
      fiveQuestions: {
        coreProblem: "准备烤羊肉时不确定人数对应的肉量、肥瘦比、腌料/干撒料克重以及炭火/耗材怎么买，容易买多浪费或不够吃。",
        nextActions: [
          "拖动人数滑块并选择烤法与饭量",
          "按实时换算出的采购清单去菜场/超市勾选买齐",
          "参考对应烤法的腌制时间与控火防柴要点开烤",
        ],
        decisionsToMake: [
          {
            key: "guestCount",
            question: "一共几个人吃？",
            optionsOrRange: "2 ~ 16 人",
            impact: "线性缩放全部羊肉、腌料、配菜与竹签/木炭用量",
          },
          {
            key: "cookingStyle",
            question: "打算怎么烤？",
            optionsOrRange: "炭火羊肉串 | 烤箱羊排 | 空气炸锅肉块",
            impact: "切换部位（后腿+羊尾油 vs 带骨羊肋排 ×1.25）及炭火/锡纸/垫纸耗材",
          },
          {
            key: "appetiteLevel",
            question: "大家的食量水平？",
            optionsOrRange: "轻食少肉 220g | 常规聚餐 320g | 肉食狂欢 450g",
            impact: "调整人均基础净肉克重",
          },
          {
            key: "sideDishRatio",
            question: "解腻配菜与主食占比？",
            optionsOrRange: "20% ~ 50%",
            impact: "决定黄瓜、烤馒头、烤茄子或烤蔬菜的搭配重量",
          },
        ],
        requiredInfo: [
          "总需采购羊肉重量与换算份量",
          "肥瘦比例 / 腌料与干撒料精确克重",
          "耗材与炭火/锡纸建议",
          "可勾选采购清单与烤制要点",
        ],
        acquisitionPlan: [
          {
            infoName: "人数、烤法、饭量与配菜占比",
            channel: "user_input",
            runtime: "none",
            detail: "通过左侧滑块与分段切换实时收集",
          },
          {
            infoName: "肉量/盐量(1.2%)/洋葱/孜然/耗材精确换算",
            channel: "compute",
            runtime: "browser_js",
            detail: "前端纯 JS 实时联动全部 KPI、明细表与勾选清单",
          },
          {
            infoName: "不同烤法去膻腌制与控温防柴经验",
            channel: "llm_knowledge",
            runtime: "none",
            detail: "按炭火串 / 烤箱羊排 / 空气炸锅分别输出操作建议",
          },
        ],
      },
      quadrantAssessment: {
        efficiencyScore: 8,
        efficiencyReason: "含人数/配菜滑块、烤法切换、饭量切换与采购勾选，用户需要通过调节参数立即得到精准数字。",
        contentScore: 5,
        contentReason: "聚焦 8 行配料换算表、精简采购清单与 3 条烤制要点，信息紧凑不臃肿。",
        quadrant: "Q1_TOOL",
        quadrantRationale: "高效率×低中内容典型实用计算器场景，锁定 Q1 左参右果紧凑操控台。",
      },
      hardwareAdaptation: getDefaultHardwareAdaptation("default"),
      entities: [
        { key: "dish", label: "主菜", value: "烤羊肉", editable: false },
        { key: "guest_count", label: "聚餐人数", value: "6 人（默认）", editable: true },
        { key: "cooking_style", label: "烤制方式", value: "炭火羊肉串（可切换）", editable: true },
        { key: "appetite_level", label: "人均食量", value: "常规聚餐 320g/人", editable: true },
      ],
      dataRequirements: [
        {
          name: "中式烧烤配比经验系数",
          source: "llm_knowledge",
          description: "肥瘦比 4:1、细盐 1.2%、洋葱 12%、孜然 1.8%、辣椒面 1.0%、带骨损耗 ×1.25",
        },
      ],
      suggestedInteractions: [
        "拖动人数滑块实时更新全部食材克重与预算",
        "切换炭火羊肉串 / 烤箱羊排 / 空气炸锅肉块",
        "在购物时逐项勾选已买齐的食材与耗材",
      ],
    },
    intentReasoning:
      "用户 prompt 没有给出人数、食量和烤法这三个关键约束，因此第 3 问「要确定啥」直接识别出 4 个可调决策点（guestCount / cookingStyle / appetiteLevel / sideDishRatio），由 browser_js 实时换算；效率 8 × 内容 5 → Q1_TOOL。",
    widgetPlan: {
      summary: "Q1 左参右果紧凑布局：左侧集中 2 项滑块 + 2 组模式切换，右侧突出核心总量 KPI 与 8 行精确配料换算表，底部配带实时克重的可勾选采购清单与烤制要点。",
      stateModel: [
        { key: "guestCount", label: "用餐人数", valueType: "number", defaultValue: "6", description: "缩放全部主辅料与耗材" },
        { key: "cookingStyle", label: "烤法模式", valueType: "string", defaultValue: "skewer", description: "切换部位、系数与耗材" },
        { key: "appetiteLevel", label: "饭量档位", valueType: "string", defaultValue: "regular", description: "调整人均基础净肉克重" },
        { key: "sideDishRatio", label: "配菜占比(%)", valueType: "number", defaultValue: "30", description: "联动解腻配菜与主食重量" },
      ],
      dataContract: {
        computeEngine: "browser_js",
        outputFields: [
          { key: "portionKpis", label: "核心采购总量与预算指标", shape: "Array<{label,value,delta,tone}>", consumedByWidgets: ["w_kpis"] },
          { key: "ingredientRows", label: "8 行精确配料与换算明细", shape: "Array<{dimension,values[]}>", consumedByWidgets: ["w_ingredient_table"] },
          { key: "shoppingChecklist", label: "带动态克重的采购清单", shape: "Array<{id,label,checked}>", consumedByWidgets: ["w_checklist"] },
          { key: "cookingTips", label: "分烤法腌制与控火建议", shape: "{heading,bullets[],conclusion}", consumedByWidgets: ["w_tips"] },
        ],
      },
      widgets: [
        {
          id: "w_header",
          componentType: "header_summary",
          title: "烤羊肉备料与配料计算台",
          purpose: "明确按默认 6 人常规聚餐起步，提醒用户调整人数与烤法",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "tags", value: "精准配比 / 三种烤法 / 实时采购清单" }],
        },
        {
          id: "w_params",
          componentType: "parameter_slider",
          title: "人数与配菜比例",
          purpose: "实时调节聚餐人数与解腻配菜占比",
          priority: "primary",
          interactionRole: "input",
          sizeHint: "compact",
          readsState: ["guestCount", "sideDishRatio"],
          writesState: ["guestCount", "sideDishRatio"],
          propsSummary: [{ key: "sliders", value: "用餐人数 2~16 人 / 配菜占比 20%~50%" }],
        },
        {
          id: "w_mode_toggle",
          componentType: "segmented_toggle",
          title: "烤制方式",
          purpose: "在炭火串、烤箱羊排与空气炸锅之间切换",
          priority: "primary",
          interactionRole: "input",
          sizeHint: "compact",
          readsState: ["cookingStyle"],
          writesState: ["cookingStyle"],
          propsSummary: [{ key: "options", value: "炭火羊肉串 | 烤箱羊排 | 空气炸锅" }],
        },
        {
          id: "w_appetite_toggle",
          componentType: "segmented_toggle",
          title: "大家食量",
          purpose: "快速切换人均肉量档位",
          priority: "secondary",
          interactionRole: "input",
          sizeHint: "compact",
          readsState: ["appetiteLevel"],
          writesState: ["appetiteLevel"],
          propsSummary: [{ key: "options", value: "轻食少肉 | 常规聚餐 | 肉食狂欢" }],
        },
        {
          id: "w_kpis",
          componentType: "kpi_metric_row",
          title: "核心采购总览",
          purpose: "一眼看到总肉量、预计串数/根数、预估费用与腌制时长",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "wide",
          readsState: ["guestCount", "cookingStyle", "appetiteLevel", "sideDishRatio"],
          writesState: [],
          propsSummary: [{ key: "metrics", value: "总肉量 / 预计份量 / 预估费用 / 腌制时长" }],
        },
        {
          id: "w_ingredient_table",
          componentType: "comparison_table",
          title: "主料、腌料与耗材精确换算表",
          purpose: "逐项给出克重、日常量具换算及选购要点",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "wide",
          readsState: ["guestCount", "cookingStyle", "appetiteLevel", "sideDishRatio"],
          writesState: [],
          propsSummary: [{ key: "highlightCol", value: "建议用量" }],
        },
        {
          id: "w_checklist",
          componentType: "checklist_panel",
          title: "市场/超市采购清单（可勾选）",
          purpose: "买菜时对照清单随手打勾不漏买",
          priority: "secondary",
          interactionRole: "input",
          sizeHint: "wide",
          readsState: ["guestCount", "cookingStyle", "appetiteLevel", "sideDishRatio"],
          writesState: [],
          propsSummary: [{ key: "items", value: "6 项动态克重采购条目" }],
        },
        {
          id: "w_tips",
          componentType: "markdown_brief",
          title: "腌制与控火防柴要点",
          purpose: "随烤法自动切换对应火候与防翻车提示",
          priority: "supporting",
          interactionRole: "display",
          sizeHint: "medium",
          readsState: ["cookingStyle", "guestCount", "appetiteLevel"],
          writesState: [],
          propsSummary: [{ key: "dynamic", value: "按炭火串/羊排/炸锅定制" }],
        },
      ],
      omittedConsiderations: [
        "未加入图表（bar_line_chart / donut_breakdown_chart），因为做菜备料用户最需要的是能直接照买的克重表格与勾选清单",
      ],
    },
    widgetReasoning:
      "8 个控件精准卡在 Q1 推荐范围（3~8），刻意省掉凑数图表，把空间全让给换算明细表和可勾选采购清单。",
    layoutPlan: {
      archetype: "sidebar_controls_main_canvas",
      viewport: "expanded_canvas",
      gridColumns: 12,
      sections: [
        {
          id: "sec_header",
          title: "标题栏",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "默认 6 人常规聚餐起步" },
          ],
        },
        {
          id: "sec_calc",
          title: "左参右果备料计算区",
          role: "primary_workspace",
          layoutType: "split",
          slots: [
            { widgetId: "w_params", colSpan: 4, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "人数与配菜占比滑块" },
            { widgetId: "w_kpis", colSpan: 8, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "总量/份量/费用/腌制时长" },
            { widgetId: "w_mode_toggle", colSpan: 4, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "炭火串/烤箱羊排/空气炸锅" },
            { widgetId: "w_ingredient_table", colSpan: 8, rowSpan: 2, minHeight: "lg", emphasis: "hero", notes: "8 行精确克重换算表" },
            { widgetId: "w_appetite_toggle", colSpan: 4, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "轻食/常规/肉食狂欢" },
          ],
        },
        {
          id: "sec_prep",
          title: "采购清单与实操要点",
          role: "secondary_insights",
          layoutType: "grid",
          slots: [
            { widgetId: "w_checklist", colSpan: 7, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "可勾选采购清单" },
            { widgetId: "w_tips", colSpan: 5, rowSpan: 1, minHeight: "md", emphasis: "subtle", notes: "分烤法控温提示" },
          ],
        },
      ],
      designNotes:
        "严格遵循 Q1 sidebar_controls_main_canvas：左侧 4 列纵向排布滑块、烤法、食量，右侧 8 列专注结果 KPI 与换算表；下方 7+5 满栅格对齐采购清单与控火建议。",
      responsiveRules: [
        "移动端（<768px）：滑块与模式开关收拢在上方，换算表开启横向滚动，清单与贴士单栏堆叠",
      ],
    },
    layoutReasoning: "8 个控件恰好落位一次，sec_prep 行宽 7+5=12，sec_calc 为标准 4:8 分栏结构。",
    dataTrack: {
      engine: "browser_js",
      computeProfile: "lamb_bbq_calc",
      initialState: [
        { key: "guestCount", valueJson: "6" },
        { key: "cookingStyle", valueJson: "\"skewer\"" },
        { key: "appetiteLevel", valueJson: "\"regular\"" },
        { key: "sideDishRatio", valueJson: "30" },
      ],
      widgetData: [
        {
          widgetId: "w_header",
          payloadJson: JSON.stringify({
            title: "烤羊肉备料与配料计算台",
            subtitle: "你未指定人数与烤法，先按「6 人 · 常规聚餐 · 炭火羊肉串」给出起步值；拖动左侧参数可实时重算全部克重与购物清单。",
            tags: ["精准到克", "3 种烤法联动", "本地实时换算"],
          }),
        },
        {
          widgetId: "w_params",
          payloadJson: JSON.stringify({
            sliders: [
              { key: "guestCount", label: "聚餐人数", min: 2, max: 16, step: 1, unit: "人" },
              { key: "sideDishRatio", label: "解腻配菜与主食占比", min: 20, max: 50, step: 5, unit: "%" },
            ],
          }),
        },
        {
          widgetId: "w_mode_toggle",
          payloadJson: JSON.stringify({
            stateKey: "cookingStyle",
            options: [
              { value: "skewer", label: "炭烤串" },
              { value: "rack", label: "烤羊排" },
              { value: "airfryer", label: "炸锅" },
            ],
          }),
        },
        {
          widgetId: "w_appetite_toggle",
          payloadJson: JSON.stringify({
            stateKey: "appetiteLevel",
            options: [
              { value: "light", label: "轻食" },
              { value: "regular", label: "常规" },
              { value: "feast", label: "狂欢" },
            ],
          }),
        },
      ],
      computeScript: "",
      pythonScript: "",
      pythonOutputNote: "",
    },
  },

  // Wave 1b (v0.3.0 Route A): Q1_TOOL — 真机 DeepSeek V4.1 现场生成的动态 JS 健身热量与营养配比计算器（零预置计算函数）
  {
    id: "wave_q1_fitness_dyn",
    shortTag: "Q1 动态JS",
    label: "健身热量配比(动态JS)",
    quadrant: "Q1_TOOL",
    prompt:
      "帮我做一个减脂/增肌每日热量与蛋白质、碳水、脂肪配比计算器，能拖动体重和身高、切换活动强度和减脂/增肌目标，实时看到三大营养素克数与热量占比。",
    intent: {
      uiNeeded: true,
      uiRationale: "多参数实时试算，内容单点",
      primaryIntent: "calculate_simulate",
      taskDomain: "营养计算",
      taskTitle: "热量与三大营养素计算器",
      userGoal: "按体重身高目标算每日热量与配比",
      interactionMode: "interactive_tool",
      complexity: "medium",
      fiveQuestions: {
        coreProblem: "按体重身高目标算每日热量与配比",
        nextActions: ["调整体重身高", "切换活动强度", "切换减脂增肌"],
        decisionsToMake: [
          {
            key: "goal",
            question: "目标方向",
            optionsOrRange: "减脂/增肌",
            impact: "决定热量与三大营养素计算器的展示与计算结果",
          },
          {
            key: "activity",
            question: "活动强度",
            optionsOrRange: "低/中度/高",
            impact: "决定热量与三大营养素计算器的展示与计算结果",
          },
          {
            key: "weightKg",
            question: "体重",
            optionsOrRange: "40~150kg",
            impact: "决定热量与三大营养素计算器的展示与计算结果",
          },
          {
            key: "heightCm",
            question: "身高",
            optionsOrRange: "140~220cm",
            impact: "决定热量与三大营养素计算器的展示与计算结果",
          },
        ],
        requiredInfo: ["体重身高", "活动强度", "目标方向", "三大营养素克数", "热量占比"],
        acquisitionPlan: [
          {
            infoName: "体重身高",
            channel: "compute",
            runtime: "browser_js",
            detail: "由 LLM 现场生成的受限沙箱纯 JS 公式实时重算",
          },
          {
            infoName: "活动强度与目标",
            channel: "user_input",
            runtime: "none",
            detail: "分段切换控件输入",
          },
          {
            infoName: "Mifflin-St Jeor 代谢公式",
            channel: "llm_knowledge",
            runtime: "none",
            detail: "左轨算力 Agent 现场推导并经服务端双态探针验算",
          },
        ],
      },
      quadrantAssessment: {
        efficiencyScore: 8,
        efficiencyReason: "需交互调参、筛选或联动试算",
        contentScore: 4,
        contentReason: "核心结果紧凑明确",
        quadrant: "Q1_TOOL",
        quadrantRationale: "多参数实时试算，内容单点",
      },
      hardwareAdaptation: getDefaultHardwareAdaptation("default"),
      entities: [
        { key: "goal", label: "目标方向", value: "减脂/增肌", editable: true },
        { key: "activity", label: "活动强度", value: "低/中度/高", editable: true },
        { key: "weightKg", label: "体重", value: "40~150kg", editable: true },
        { key: "heightCm", label: "身高", value: "140~220cm", editable: true },
      ],
      dataRequirements: [
        { name: "体重身高", source: "user_input", description: "支撑热量与三大营养素计算器实时重算" },
        { name: "活动强度与目标", source: "user_input", description: "切换 TDEE 系数与盈余/缺口" },
      ],
      suggestedInteractions: ["调整体重身高", "切换活动强度", "切换减脂增肌"],
    },
    intentReasoning:
      "DeepSeek V4.1 Turbo Wire 真机实测产物：效率 8 × 内容 4 → Q1_TOOL，零预置公式，完全由左轨 Agent 现场合成 computeScript 驱动。",
    widgetPlan: {
      summary: "左参右果 / 紧凑操控台，编排 7 个标准控件完成热量与三大营养素计算器。",
      stateModel: [
        { key: "weightKg", label: "体重", valueType: "number", defaultValue: "70", description: "驱动热量与三大营养素计算器联动更新" },
        { key: "heightCm", label: "身高", valueType: "number", defaultValue: "175", description: "驱动热量与三大营养素计算器联动更新" },
        { key: "activity", label: "活动强度", valueType: "string", defaultValue: "中度", description: "驱动热量与三大营养素计算器联动更新" },
        { key: "goal", label: "目标", valueType: "string", defaultValue: "减脂", description: "驱动热量与三大营养素计算器联动更新" },
      ],
      dataContract: {
        computeEngine: "browser_js",
        outputFields: [
          { key: "w_kpi_data", label: "核心指标", shape: "metrics[{label,value,delta?,tone?}]", consumedByWidgets: ["w_kpi"] },
          { key: "w_donut_data", label: "热量占比", shape: "segments[{label,value,color}]", consumedByWidgets: ["w_donut"] },
          { key: "w_details_data", label: "配比详情", shape: "pairs[{label,value}]", consumedByWidgets: ["w_details"] },
        ],
      },
      widgets: [
        {
          id: "w_header",
          componentType: "header_summary",
          title: "每日热量与配比",
          purpose: "标题与当前目标摘要",
          priority: "primary",
          interactionRole: "navigation",
          sizeHint: "full",
          readsState: ["goal", "activity"],
          writesState: [],
          propsSummary: [{ key: "config", value: "标题与当前目标摘要" }],
        },
        {
          id: "w_sliders",
          componentType: "parameter_slider",
          title: "体重身高",
          purpose: "拖动体重与身高",
          priority: "primary",
          interactionRole: "input",
          sizeHint: "compact",
          readsState: ["weightKg", "heightCm"],
          writesState: ["weightKg", "heightCm"],
          propsSummary: [{ key: "config", value: "拖动体重与身高" }],
        },
        {
          id: "w_activity",
          componentType: "segmented_toggle",
          title: "活动强度",
          purpose: "低/中度/高",
          priority: "primary",
          interactionRole: "input",
          sizeHint: "medium",
          readsState: ["activity"],
          writesState: ["activity"],
          propsSummary: [{ key: "config", value: "低/中度/高" }],
        },
        {
          id: "w_goal",
          componentType: "segmented_toggle",
          title: "目标",
          purpose: "减脂/增肌",
          priority: "supporting",
          interactionRole: "input",
          sizeHint: "medium",
          readsState: ["goal"],
          writesState: ["goal"],
          propsSummary: [{ key: "config", value: "减脂/增肌" }],
        },
        {
          id: "w_kpi",
          componentType: "kpi_metric_row",
          title: "核心指标",
          purpose: "每日热量与三大营养素克数",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: ["weightKg", "heightCm", "activity", "goal"],
          writesState: [],
          propsSummary: [{ key: "config", value: "每日热量与三大营养素克数" }],
        },
        {
          id: "w_donut",
          componentType: "donut_breakdown_chart",
          title: "热量占比",
          purpose: "蛋白/碳水/脂肪占比",
          priority: "supporting",
          interactionRole: "display",
          sizeHint: "compact",
          readsState: ["weightKg", "heightCm", "activity", "goal"],
          writesState: [],
          propsSummary: [{ key: "config", value: "蛋白/碳水/脂肪占比" }],
        },
        {
          id: "w_details",
          componentType: "key_value_details",
          title: "配比详情",
          purpose: "克数与热量明细",
          priority: "supporting",
          interactionRole: "display",
          sizeHint: "compact",
          readsState: ["weightKg", "heightCm", "activity", "goal"],
          writesState: [],
          propsSummary: [{ key: "config", value: "克数与热量明细" }],
        },
      ],
      omittedConsiderations: ["按 Q1_TOOL 预算克制在 7 个控件内，避免多余表单与装饰。"],
    },
    widgetReasoning:
      "使用 parameter_slider + 2 组 segmented_toggle 控制 4 个状态键，驱动 w_kpi、w_donut 与 w_details 通过 LLM 现场生成的动态 JS 公式联动重算。",
    layoutPlan: {
      archetype: "sidebar_controls_main_canvas",
      viewport: "expanded_canvas",
      gridColumns: 12,
      sections: [
        {
          id: "s_1_header",
          title: "头部",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "每日热量与配比" },
          ],
        },
        {
          id: "s_2_controls",
          title: "参数调节",
          role: "controls",
          layoutType: "split",
          slots: [
            { widgetId: "w_sliders", colSpan: 4, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "体重身高" },
            { widgetId: "w_activity", colSpan: 4, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "活动强度" },
            { widgetId: "w_goal", colSpan: 4, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "目标" },
          ],
        },
        {
          id: "s_3_primary_workspace",
          title: "结果",
          role: "primary_workspace",
          layoutType: "split",
          slots: [
            { widgetId: "w_kpi", colSpan: 8, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "核心指标" },
            { widgetId: "w_donut", colSpan: 4, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "热量占比" },
          ],
        },
        {
          id: "s_4_secondary_insights",
          title: "明细",
          role: "secondary_insights",
          layoutType: "stack",
          slots: [
            { widgetId: "w_details", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "subtle", notes: "配比详情" },
          ],
        },
      ],
      designNotes: "左参右果 / 紧凑操控台 · 多参数实时试算，内容单点",
      responsiveRules: ["移动端与窄屏自动折叠为 12 列单列堆叠"],
    },
    layoutReasoning: "顶部摘要 12 列；操控行 4+4+4 紧凑排布；结果区 8+4 凸显 KPI 与营养素环形占比；底部明细全宽收尾。",
    dataTrack: {
      engine: "browser_js",
      computeProfile: "dynamic_js",
      initialState: [
        { key: "weightKg", valueJson: "70" },
        { key: "heightCm", valueJson: "175" },
        { key: "activity", valueJson: '"中度"' },
        { key: "goal", valueJson: '"减脂"' },
      ],
      widgetData: [
        {
          widgetId: "w_header",
          payloadJson: JSON.stringify({
            title: "每日热量与配比",
            subtitle: "输入体重身高，选择活动强度与目标，由 LLM 现场生成的动态 JS 公式实时计算三大营养素",
            tags: ["减脂", "增肌", "动态 JS 算力", "零预置公式"],
          }),
        },
        {
          widgetId: "w_sliders",
          payloadJson: JSON.stringify({
            sliders: [
              { key: "weightKg", label: "体重", min: 40, max: 150, step: 1, unit: "kg" },
              { key: "heightCm", label: "身高", min: 140, max: 220, step: 1, unit: "cm" },
            ],
          }),
        },
        {
          widgetId: "w_activity",
          payloadJson: JSON.stringify({
            stateKey: "activity",
            options: [
              { value: "低", label: "低" },
              { value: "中度", label: "中度" },
              { value: "高", label: "高" },
            ],
          }),
        },
        {
          widgetId: "w_goal",
          payloadJson: JSON.stringify({
            stateKey: "goal",
            options: [
              { value: "减脂", label: "减脂" },
              { value: "增肌", label: "增肌" },
            ],
          }),
        },
        {
          widgetId: "w_kpi",
          payloadJson: JSON.stringify({
            metrics: [
              { label: "每日目标热量", value: "2,194 kcal", delta: "减脂", tone: "accent" },
              { label: "蛋白质", value: "140 g", delta: "26%", tone: "positive" },
              { label: "碳水", value: "283 g", delta: "51%", tone: "neutral" },
              { label: "脂肪", value: "56 g", delta: "23%", tone: "warning" },
            ],
          }),
        },
        {
          widgetId: "w_donut",
          payloadJson: JSON.stringify({
            centerValue: "2,194",
            centerLabel: "kcal",
            segments: [
              { label: "蛋白质", value: 560, color: "#1d4ed8" },
              { label: "碳水", value: 1130, color: "#3b82f6" },
              { label: "脂肪", value: 504, color: "#10b981" },
            ],
          }),
        },
        {
          widgetId: "w_details",
          payloadJson: JSON.stringify({
            pairs: [
              { label: "基础代谢 BMR", value: "1,674 kcal" },
              { label: "活动系数", value: "1.55" },
              { label: "维持热量 TDEE", value: "2,594 kcal" },
              { label: "蛋白质", value: "140 g（26%）" },
              { label: "碳水", value: "283 g（51%）" },
              { label: "脂肪", value: "56 g（23%）" },
            ],
          }),
        },
      ],
      computeScript: `const w = helpers.clamp(helpers.num(state.weightKg, 70), 40, 150);
const h = helpers.clamp(helpers.num(state.heightCm, 175), 140, 220);
const act = helpers.str(state.activity, '中度');
const goal = helpers.str(state.goal, '减脂');
const bmr = 10 * w + 6.25 * h - 5 * 25 + 5;
const af = act === '低' ? 1.2 : act === '高' ? 1.725 : 1.55;
const tdee = bmr * af;
const target = goal === '减脂' ? tdee - 400 : tdee + 300;
const p = w * (goal === '减脂' ? 2.0 : 1.8);
const f = w * 0.8;
const c = Math.max(0, (target - p * 4 - f * 9) / 4);
const kp = p * 4, kf = f * 9, kc = c * 4;
const tot = Math.max(1, kp + kf + kc);
const pp = Math.round(kp / tot * 100), pf = Math.round(kf / tot * 100), pc = Math.max(0, 100 - pp - pf);
return {
  w_kpi: { metrics: [
    { label: '每日目标热量', value: helpers.fmt(target, 0) + ' kcal', delta: goal, tone: 'accent' },
    { label: '蛋白质', value: helpers.fmt(p, 0) + ' g', delta: pp + '%', tone: 'positive' },
    { label: '碳水', value: helpers.fmt(c, 0) + ' g', delta: pc + '%', tone: 'neutral' },
    { label: '脂肪', value: helpers.fmt(f, 0) + ' g', delta: pf + '%', tone: 'warning' }
  ] },
  w_donut: { centerValue: helpers.fmt(target, 0), centerLabel: 'kcal', segments: [
    { label: '蛋白质', value: Math.round(kp), color: '#1d4ed8' },
    { label: '碳水', value: Math.round(kc), color: '#3b82f6' },
    { label: '脂肪', value: Math.round(kf), color: '#10b981' }
  ] },
  w_details: { pairs: [
    { label: '基础代谢 BMR', value: helpers.fmt(bmr, 0) + ' kcal' },
    { label: '活动系数', value: af.toFixed(2) },
    { label: '维持热量 TDEE', value: helpers.fmt(tdee, 0) + ' kcal' },
    { label: '蛋白质', value: helpers.fmt(p, 0) + ' g（' + pp + '%）' },
    { label: '碳水', value: helpers.fmt(c, 0) + ' g（' + pc + '%）' },
    { label: '脂肪', value: helpers.fmt(f, 0) + ' g（' + pf + '%）' }
  ] }
};`,
      pythonScript: "",
      pythonOutputNote: "",
    },
  },

  // Wave 1: Q1_TOOL — 年终奖个税计算器
  {
    id: "wave_q1_tax",
    shortTag: "Q1 工具",
    label: "年终奖个税试算",
    quadrant: "Q1_TOOL",
    prompt:
      "帮我算下年终奖 12 万、平时月薪 2.5 万（年薪 30 万）、专项及社保扣除每年 3.6 万，单独计税和并入综合所得哪种更省税？我想能拖动年终奖和工资看跳档变化。",
    intent: {
      uiNeeded: true,
      uiRationale: "强数值计算与跳档临界点模拟诉求，用滑块实时重算比纯文字举例更直观安全。",
      primaryIntent: "calculate_simulate",
      taskDomain: "财税试算",
      taskTitle: "年终奖个税策略试算台",
      userGoal: "比较单独计税与并入综合所得的全年总税负，避开年终奖跳档盲区。",
      interactionMode: "interactive_tool",
      complexity: "medium",
      fiveQuestions: {
        coreProblem: "年终奖发放前不确定单独计税还是并入综合所得更省钱，容易踩中跳档多缴税。",
        nextActions: ["拖动年终奖/年薪滑块观察税额差值", "确认最优报税方式并记录税后净额"],
        decisionsToMake: [
          {
            key: "annualSalary",
            question: "全年工资薪金是多少？",
            optionsOrRange: "12万 ~ 120万",
            impact: "决定综合所得所处的边际税率档位",
          },
          {
            key: "bonusAmount",
            question: "年终奖发放多少？",
            optionsOrRange: "1万 ~ 50万",
            impact: "决定是否触发 3.6w / 14.4w / 30w / 42w 跳档临界点",
          },
          {
            key: "deduction",
            question: "年度专项附加及五险一金扣除是多少？",
            optionsOrRange: "0 ~ 12万",
            impact: "直接影响并入综合所得时的应纳税所得额",
          },
        ],
        requiredInfo: ["推荐计税方式", "可节省税额", "全年总税负对比", "年终奖税后到手净额"],
        acquisitionPlan: [
          {
            infoName: "个人薪资、年终奖与扣除额",
            channel: "user_input",
            runtime: "none",
            detail: "通过左侧滑块组实时采集用户输入",
          },
          {
            infoName: "中国现行 7 级超额累进税率计算",
            channel: "compute",
            runtime: "browser_js",
            detail: "前端纯 JS 精确查表实时重算，零延迟响应",
          },
        ],
      },
      quadrantAssessment: {
        efficiencyScore: 9,
        efficiencyReason: "用户明确要求拖动年终奖和工资看跳档变化，高频调参特征极其显著。",
        contentScore: 3,
        contentReason: "核心输出聚焦推荐方式、省税额与 2 种方案对照，信息简洁紧凑。",
        quadrant: "Q1_TOOL",
        quadrantRationale: "典型高效率×低内容工具型任务，锁定 Q1 左参右果紧凑操控台。",
      },
      hardwareAdaptation: getDefaultHardwareAdaptation("default"),
      entities: [
        { key: "annual_salary", label: "全年工资", value: "300,000 元", editable: true },
        { key: "bonus_amount", label: "年终奖", value: "120,000 元", editable: true },
        { key: "deduction", label: "专项及社保扣除", value: "36,000 元", editable: true },
      ],
      dataRequirements: [
        {
          name: "个人所得税累进税率表",
          source: "user_input",
          description: "内置综合所得年度表与年终奖月均速算表，前端实时演算",
        },
      ],
      suggestedInteractions: [
        "拖动年终奖滑块测试 14.4 万 vs 14.5 万的跳档变化",
        "调节专项附加扣除查看临界点如何移动",
      ],
    },
    intentReasoning:
      "五问拆解识别出 3 个强可调决策变量（annualSalary / bonusAmount / deduction），全部由 browser_js 实时算术驱动；效率 9 × 内容 3 → Q1_TOOL。",
    widgetPlan: {
      summary: "Q1 左参右果结构：左侧单个参数滑块组收拢 3 个输入，右侧 KPI + 柱图 + 对照表 + 结论简报毫秒级联动。",
      stateModel: [
        {
          key: "annualSalary",
          label: "全年工资(元)",
          valueType: "number",
          defaultValue: "300000",
          description: "参与综合所得应纳税所得额计算",
        },
        {
          key: "bonusAmount",
          label: "年终奖(元)",
          valueType: "number",
          defaultValue: "120000",
          description: "同时驱动单独计税与并入计税",
        },
        {
          key: "deduction",
          label: "扣除总额(元)",
          valueType: "number",
          defaultValue: "36000",
          description: "社保公积金与专项附加扣除合计",
        },
      ],
      dataContract: {
        computeEngine: "browser_js",
        outputFields: [
          {
            key: "taxSummary",
            label: "最优方式与省税指标",
            shape: "Array<{label,value,delta,tone}>",
            consumedByWidgets: ["w_kpis"],
          },
          {
            key: "taxComparisonChart",
            label: "税负对比柱图数据",
            shape: "Array<{label,value,secondary}>",
            consumedByWidgets: ["w_chart"],
          },
          {
            key: "taxDetailRows",
            label: "计税明细对照行",
            shape: "Array<{dimension,values[]}>",
            consumedByWidgets: ["w_compare"],
          },
        ],
      },
      widgets: [
        {
          id: "w_header",
          componentType: "header_summary",
          title: "年终奖个税策略试算台",
          purpose: "交代测算基准与免责声明",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [
            { key: "subtitle", value: "基于现行 7 级超额累进税率，内置 6 万基本减除费用" },
            { key: "tags", value: "实时计算 / 跳档预警 / 浏览器本地执行" },
          ],
        },
        {
          id: "w_sliders",
          componentType: "parameter_slider",
          title: "收入与扣除参数",
          purpose: "实时调整工资、年终奖与扣除额",
          priority: "primary",
          interactionRole: "input",
          sizeHint: "compact",
          readsState: ["annualSalary", "bonusAmount", "deduction"],
          writesState: ["annualSalary", "bonusAmount", "deduction"],
          propsSummary: [
            { key: "sliders", value: "年薪 12~100万 / 年终奖 1~50万 / 扣除 0~12万" },
          ],
        },
        {
          id: "w_kpis",
          componentType: "kpi_metric_row",
          title: "最优计税结论",
          purpose: "突出推荐策略、立省金额与税后净额",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "wide",
          readsState: ["annualSalary", "bonusAmount", "deduction"],
          writesState: [],
          propsSummary: [{ key: "metrics", value: "4 个核心结果卡" }],
        },
        {
          id: "w_chart",
          componentType: "bar_line_chart",
          title: "两种方案全年税额对比",
          purpose: "直观呈现税负差距",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "wide",
          readsState: ["annualSalary", "bonusAmount", "deduction"],
          writesState: [],
          propsSummary: [{ key: "chartType", value: "分组柱状图" }],
        },
        {
          id: "w_compare",
          componentType: "comparison_table",
          title: "计税明细对照",
          purpose: "逐项核对工资税、奖金税与到手净额",
          priority: "secondary",
          interactionRole: "display",
          sizeHint: "wide",
          readsState: ["annualSalary", "bonusAmount", "deduction"],
          writesState: [],
          propsSummary: [{ key: "columns", value: "对比维度 / 单独计税 / 并入综合所得" }],
        },
        {
          id: "w_brief",
          componentType: "markdown_brief",
          title: "跳档提醒与建议",
          purpose: "提示年终奖盲区临界点",
          priority: "supporting",
          interactionRole: "display",
          sizeHint: "full",
          readsState: ["annualSalary", "bonusAmount", "deduction"],
          writesState: [],
          propsSummary: [{ key: "focus", value: "动态生成结论与临界点提醒" }],
        },
      ],
      omittedConsiderations: [
        "未加入地图、清单或复杂 Tab，严格保持 Q1 工具型紧凑体验",
      ],
    },
    widgetReasoning:
      "6 个控件落在 Q1 推荐范围（3~8），dataContract 明确由 browser_js 提供 3 组结构化输出。",
    layoutPlan: {
      archetype: "sidebar_controls_main_canvas",
      viewport: "expanded_canvas",
      gridColumns: 12,
      sections: [
        {
          id: "sec_header",
          title: "顶部口径",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "标题与假设" },
          ],
        },
        {
          id: "sec_calc",
          title: "左参右果试算区",
          role: "primary_workspace",
          layoutType: "split",
          slots: [
            { widgetId: "w_sliders", colSpan: 4, rowSpan: 2, minHeight: "lg", emphasis: "normal", notes: "左侧集中输入" },
            { widgetId: "w_kpis", colSpan: 8, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "右上核心结论" },
            { widgetId: "w_chart", colSpan: 8, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "右下可视化对比" },
          ],
        },
        {
          id: "sec_details",
          title: "明细与跳档提醒",
          role: "secondary_insights",
          layoutType: "grid",
          slots: [
            { widgetId: "w_compare", colSpan: 7, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "分项核对" },
            { widgetId: "w_brief", colSpan: 5, rowSpan: 1, minHeight: "md", emphasis: "subtle", notes: "临界点文字提示" },
          ],
        },
      ],
      designNotes: "严格采用 Q1 的 sidebar_controls_main_canvas 原型，每行 12 / 4+8 / 7+5 满栅格对齐。",
      responsiveRules: [
        "移动端（<768px）：参数滑块组置于 KPI 正下方，所有图表与对照表转为 12 列堆叠",
      ],
    },
    layoutReasoning: "6 个控件全覆盖，无任何留白与越界。",
    dataTrack: {
      engine: "browser_js",
      computeProfile: "bonus_tax_calc",
      initialState: [
        { key: "annualSalary", valueJson: "300000" },
        { key: "bonusAmount", valueJson: "120000" },
        { key: "deduction", valueJson: "36000" },
      ],
      widgetData: [
        {
          widgetId: "w_header",
          payloadJson: JSON.stringify({
            title: "年终奖个税策略试算台",
            subtitle: "实时测算单独计税 vs 并入综合所得，覆盖中国现行 7 级累进税率（含 6 万元基本减除费用）",
            tags: ["实时 JS 计算", "跳档临界提醒", "隐私本地运算"],
          }),
        },
        {
          widgetId: "w_sliders",
          payloadJson: JSON.stringify({
            sliders: [
              { key: "annualSalary", label: "全年税前工资", min: 120000, max: 1000000, step: 10000, unit: "元" },
              { key: "bonusAmount", label: "年终奖金额", min: 10000, max: 500000, step: 5000, unit: "元" },
              { key: "deduction", label: "专项及社保扣除", min: 0, max: 120000, step: 6000, unit: "元" },
            ],
          }),
        },
      ],
      computeScript: "",
      pythonScript: "",
      pythonOutputNote: "",
    },
  },

  // Wave 2: Q2_WORKBENCH — 5 人云南大理 4 天团建规划台
  {
    id: "wave_q2_dali",
    shortTag: "Q2 工作台",
    label: "大理 4 天团队规划",
    quadrant: "Q2_WORKBENCH",
    prompt:
      "帮我们 5 人小团队规划云南大理 4 天团建行程，人均预算 3500 元，想按天切换看时间轴和环洱海路线，还能切换住宿档位和预算看总价结余，并附上团队行前清单。",
    intent: {
      uiNeeded: true,
      uiRationale: "涉及多天切换、住宿档位联动、地图空间动线、预算分布与清单核对，需高密度工作台协同呈现。",
      primaryIntent: "plan_itinerary",
      taskDomain: "团队旅行规划",
      taskTitle: "大理 4 天 5 人团建工作台",
      userGoal: "在人均 3500 元预算内统筹 5 人大理 4 天行程、环洱海路线、住宿档位与筹备清单。",
      interactionMode: "exploratory_view",
      complexity: "complex",
      fiveQuestions: {
        coreProblem: "5 人团建既要兼顾洱海慢生活与轻团建体验，又要控制人均总预算并确保每天动线顺路。",
        nextActions: ["按天审阅时间轴与顺路地图", "切换住宿档位确认预算不超支", "把筹备清单分配给成员勾选"],
        decisionsToMake: [
          {
            key: "activeDay",
            question: "当前查看哪一天行程？",
            optionsOrRange: "Day 1 ~ Day 4",
            impact: "切换当日时间轴与环洱海地图点位",
          },
          {
            key: "hotelTier",
            question: "团队住宿选哪一档？",
            optionsOrRange: "舒享客栈 / 海景精品 / 奢享民宿",
            impact: "联动影响住宿/餐饮成本与预算结余 KPI",
          },
          {
            key: "budgetPerPerson",
            question: "人均预算上限调整至多少？",
            optionsOrRange: "2500 ~ 6000 元",
            impact: "实时计算 5 人总预算与盈亏差额",
          },
        ],
        requiredInfo: ["分日行程节点与车程", "地理动线站点顺序", "5人预算构成占比", "团队行前核对清单"],
        acquisitionPlan: [
          {
            infoName: "住宿档位与预算上限偏好",
            channel: "user_input",
            runtime: "none",
            detail: "顶部控制条与滑块实时输入",
          },
          {
            infoName: "大理经典片区行程与顺路动线",
            channel: "llm_knowledge",
            runtime: "none",
            detail: "预置古城 / 环海西路 / 喜洲苍山 / 双廊四日路线",
          },
          {
            infoName: "5 人预算动态汇总与结余计算",
            channel: "compute",
            runtime: "browser_js",
            detail: "按档位系数与人数实时刷新 KPI 与环形图",
          },
        ],
      },
      quadrantAssessment: {
        efficiencyScore: 8,
        efficiencyReason: "包含按天 Tab、住宿档位切换、预算滑块与可勾选清单 4 类交互控制。",
        contentScore: 9,
        contentReason: "涵盖 4 日完整日程、空间路线、预算结构与筹备核对，信息维度丰富。",
        quadrant: "Q2_WORKBENCH",
        quadrantRationale: "典型高效率×高内容复合场景，锁定 Q2 顶栏控制 + 主从分栏工作台。",
      },
      hardwareAdaptation: getDefaultHardwareAdaptation("default"),
      entities: [
        { key: "headcount", label: "团队人数", value: "5 人", editable: false },
        { key: "days", label: "天数", value: "4 天", editable: false },
        { key: "budget_per_person", label: "人均预算", value: "3,500 元", editable: true },
        { key: "hotel_tier", label: "住宿档位", value: "海景精品", editable: true },
      ],
      dataRequirements: [
        { name: "4 日大理行程节点", source: "llm_knowledge", description: "时间、地点、时长、团队亮点" },
        { name: "分日路线点位", source: "mock_or_api", description: "古城、龙龛码头、S湾、喜洲、双廊顺序坐标" },
      ],
      suggestedInteractions: [
        "切换 Day 1~Day 4 联动时间轴与地图",
        "切换客栈/海景/奢享档位即时观察预算是否超支",
        "勾选行前包车、防晒与旅拍预订项",
      ],
    },
    intentReasoning: "五问清晰拆分出 3 组可调决策，效率 8 × 内容 9 稳定落入 Q2_WORKBENCH。",
    widgetPlan: {
      summary: "顶部摘要+KPI+日期 Tab，次行并排住宿档位与人均预算滑块，主区 7:5 对照时间轴和环洱海地图，底部 6:6 放预算环图和筹备清单。",
      stateModel: [
        { key: "activeDay", label: "当前天数", valueType: "string", defaultValue: "day1", description: "切换时间轴与路线图" },
        { key: "hotelTier", label: "住宿档位", valueType: "string", defaultValue: "seaview", description: "缩放住宿与餐饮预算" },
        { key: "budgetPerPerson", label: "人均预算", valueType: "number", defaultValue: "3500", description: "计算 5 人总预算与结余" },
      ],
      dataContract: {
        computeEngine: "browser_js",
        outputFields: [
          { key: "budgetKpis", label: "团队预算指标", shape: "Array<{label,value,delta}>", consumedByWidgets: ["w_kpis"] },
          { key: "dayTimeline", label: "当日行程列表", shape: "Array<{time,title,location,duration,note}>", consumedByWidgets: ["w_timeline"] },
          { key: "routeStops", label: "当日地图点位", shape: "Array<{order,name,area}>", consumedByWidgets: ["w_route_map"] },
          { key: "costBreakdown", label: "费用构成环图", shape: "Array<{label,value,color}>", consumedByWidgets: ["w_budget_donut"] },
        ],
      },
      widgets: [
        {
          id: "w_header",
          componentType: "header_summary",
          title: "大理 4 天 5 人轻团建方案",
          purpose: "交代人数、天数与整体节奏定位",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "tags", value: "5人小团 / 环洱海慢游 / 苍山轻徒步" }],
        },
        {
          id: "w_kpis",
          componentType: "kpi_metric_row",
          title: "预算与车程核心指标",
          purpose: "即时核对总预算、预估花销与结余",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: ["hotelTier", "budgetPerPerson"],
          writesState: [],
          propsSummary: [{ key: "metrics", value: "总预算 / 预估 / 结余 / 日均车程" }],
        },
        {
          id: "w_day_tabs",
          componentType: "tab_switcher",
          title: "按天切换",
          purpose: "把 4 天内容拆开避免滚动过长",
          priority: "primary",
          interactionRole: "navigation",
          sizeHint: "full",
          readsState: ["activeDay"],
          writesState: ["activeDay"],
          propsSummary: [{ key: "tabs", value: "Day 1 ~ Day 4" }],
        },
        {
          id: "w_tier_toggle",
          componentType: "segmented_toggle",
          title: "住宿档位",
          purpose: "快速对比三档住宿对总预算影响",
          priority: "secondary",
          interactionRole: "input",
          sizeHint: "medium",
          readsState: ["hotelTier"],
          writesState: ["hotelTier"],
          propsSummary: [{ key: "options", value: "舒享客栈 | 海景精品 | 奢享民宿" }],
        },
        {
          id: "w_budget_slider",
          componentType: "parameter_slider",
          title: "人均预算上限",
          purpose: "模拟 2500~6000 元预算区间",
          priority: "secondary",
          interactionRole: "input",
          sizeHint: "medium",
          readsState: ["budgetPerPerson"],
          writesState: ["budgetPerPerson"],
          propsSummary: [{ key: "range", value: "2500~6000 元" }],
        },
        {
          id: "w_timeline",
          componentType: "timeline_schedule",
          title: "当日时间轴日程",
          purpose: "展示集合、午餐、核心体验与自由活动",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "wide",
          readsState: ["activeDay"],
          writesState: [],
          propsSummary: [{ key: "sync", value: "随 activeDay 联动" }],
        },
        {
          id: "w_route_map",
          componentType: "map_route_placeholder",
          title: "当日顺路动线",
          purpose: "确认片区跨度与包车路线",
          priority: "secondary",
          interactionRole: "display",
          sizeHint: "medium",
          readsState: ["activeDay"],
          writesState: [],
          propsSummary: [{ key: "sync", value: "随 activeDay 联动" }],
        },
        {
          id: "w_budget_donut",
          componentType: "donut_breakdown_chart",
          title: "5 人预算构成",
          purpose: "拆解住宿、餐饮、包车与体验占比",
          priority: "secondary",
          interactionRole: "display",
          sizeHint: "medium",
          readsState: ["hotelTier", "budgetPerPerson"],
          writesState: [],
          propsSummary: [{ key: "unit", value: "元" }],
        },
        {
          id: "w_checklist",
          componentType: "checklist_panel",
          title: "团队筹备清单",
          purpose: "跟进包车、接机、高反防晒与破冰游戏道具",
          priority: "supporting",
          interactionRole: "input",
          sizeHint: "medium",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "items", value: "5 项团队准备任务" }],
        },
        {
          id: "w_gallery",
          componentType: "media_gallery",
          title: "大理实景参考图集（支持 Web 搜图与按天联动）",
          purpose: "随 activeDay 展示当日地标实景，并支持点击地图站点或搜索关键词实时拉取 Web 实景图",
          priority: "secondary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: ["activeDay"],
          writesState: [],
          propsSummary: [{ key: "searchQuery", value: "大理 洱海 崇圣寺三塔" }],
        },
      ],
      omittedConsiderations: ["未加入 comparison_table（本任务是单一目的地执行规划）"],
    },
    widgetReasoning: "10 个控件位于 Q2 推荐区间（5~10），含按天联动实景图集与 2D 动线地图，所有状态读写与数据契约完全闭环。",
    layoutPlan: {
      archetype: "tabbed_workspace",
      viewport: "expanded_canvas",
      gridColumns: 12,
      sections: [
        {
          id: "sec_header",
          title: "总览与预算 KPI",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "项目概览" },
            { widgetId: "w_kpis", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "4 卡核心指标" },
          ],
        },
        {
          id: "sec_controls",
          title: "日期与预算控制条",
          role: "controls",
          layoutType: "grid",
          slots: [
            { widgetId: "w_day_tabs", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "4 天 Tab" },
            { widgetId: "w_tier_toggle", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "住宿档位" },
            { widgetId: "w_budget_slider", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "人均预算" },
          ],
        },
        {
          id: "sec_main",
          title: "每日行程与空间动线",
          role: "primary_workspace",
          layoutType: "split",
          slots: [
            { widgetId: "w_timeline", colSpan: 7, rowSpan: 1, minHeight: "lg", emphasis: "hero", notes: "当日日程" },
            { widgetId: "w_route_map", colSpan: 5, rowSpan: 1, minHeight: "lg", emphasis: "normal", notes: "顺路站点图" },
          ],
        },
        {
          id: "sec_footer_insights",
          title: "实景参考、预算构成与行前筹备",
          role: "secondary_insights",
          layoutType: "grid",
          slots: [
            { widgetId: "w_gallery", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "按天联动实景图集" },
            { widgetId: "w_budget_donut", colSpan: 6, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "费用环形图" },
            { widgetId: "w_checklist", colSpan: 6, rowSpan: 1, minHeight: "md", emphasis: "subtle", notes: "筹备清单" },
          ],
        },
      ],
      designNotes: "遵循 Q2 tabbed_workspace 原型，所有行严格凑满 12 列（12 / 12 / 6+6 / 7+5 / 12 / 6+6）。",
      responsiveRules: ["窄屏下时间轴与地图、环图与清单自动堆叠为 12 列单栏"],
    },
    layoutReasoning: "控制区紧凑集中，主区 7:5 对照浏览并辅以按天联动的实景图集，体验最佳。",
    dataTrack: {
      engine: "browser_js",
      computeProfile: "dali_budget_trip",
      initialState: [
        { key: "activeDay", valueJson: "\"day1\"" },
        { key: "hotelTier", valueJson: "\"seaview\"" },
        { key: "budgetPerPerson", valueJson: "3500" },
      ],
      widgetData: [
        {
          widgetId: "w_header",
          payloadJson: JSON.stringify({
            title: "大理 4 天 5 人轻团建方案",
            subtitle: "古城漫步 · 环洱海骑行 · 喜洲扎染 · 苍山索道复盘",
            tags: ["5人小团", "轻度放松", "洱海东/西线"],
          }),
        },
        {
          widgetId: "w_day_tabs",
          payloadJson: JSON.stringify({
            stateKey: "activeDay",
            tabs: [
              { id: "day1", label: "Day 1 古城破冰" },
              { id: "day2", label: "Day 2 环海西线" },
              { id: "day3", label: "Day 3 苍山喜洲" },
              { id: "day4", label: "Day 4 双廊返程" },
            ],
          }),
        },
        {
          widgetId: "w_tier_toggle",
          payloadJson: JSON.stringify({
            stateKey: "hotelTier",
            options: [
              { value: "cozy", label: "舒享客栈" },
              { value: "seaview", label: "海景精品" },
              { value: "luxury", label: "奢享民宿" },
            ],
          }),
        },
        {
          widgetId: "w_budget_slider",
          payloadJson: JSON.stringify({
            sliders: [
              { key: "budgetPerPerson", label: "人均预算上限", min: 2500, max: 6000, step: 250, unit: "元/人" },
            ],
          }),
        },
        {
          widgetId: "w_timeline",
          payloadJson: JSON.stringify({
            days: {
              day1: [
                { time: "13:30", title: "大理机场/高铁站包车接站", location: "凤仪→古城", duration: "45m", note: "提前确认 7 座商务车" },
                { time: "15:00", title: "入住海景民宿 + 露台破冰茶歇", location: "才村片区", duration: "1.5h", note: "分发团建手册与胶片机" },
                { time: "17:30", title: "大理古城人民路自由漫步", location: "古城南门", duration: "2h", note: "推荐手冲与文创小店" },
                { time: "19:30", title: "欢迎晚宴：白族酸辣鱼与野生菌", location: "古城周边", duration: "1.5h", note: "同步确认次日骑行时间" },
              ],
              day2: [
                { time: "07:10", title: "龙龛码头看日出与晨间咖啡", location: "龙龛码头", duration: "1h", note: "建议带防风外套" },
                { time: "10:00", title: "生态廊道骑行（才村→磻溪 S 湾）", location: "洱海西岸", duration: "2.5h", note: "团队旅拍黄金段" },
                { time: "13:30", title: "海边院子午餐与午休", location: "廊道沿线", duration: "2h", note: "预留弹性休息避免暴晒" },
                { time: "18:00", title: "海边日落复盘会（轻松工作坊）", location: "民宿露台", duration: "1.5h", note: "年度目标共创便签墙" },
              ],
              day3: [
                { time: "09:00", title: "洗马潭/感通索道轻徒步", location: "苍山片区", duration: "3h", note: "注意天气风速停运提醒" },
                { time: "13:00", title: "喜洲古镇吃破酥粑粑与午饭", location: "喜洲四方街", duration: "1.5h", note: "逛稻田咖啡馆" },
                { time: "15:00", title: "团队非遗蓝染/扎染体验", location: "周城村", duration: "2h", note: "每人可带走一件帆布袋" },
                { time: "19:00", title: "自由烧烤晚餐", location: "院落草坪", duration: "2h", note: "轻松聊天互动" },
              ],
              day4: [
                { time: "09:30", title: "退房出发环海东路观景台", location: "小普陀→双廊", duration: "1.5h", note: "边走边拍团队合影" },
                { time: "11:30", title: "双廊海景早午餐收尾", location: "双廊古镇", duration: "1.5h", note: "整理旅拍与报销单据" },
                { time: "14:00", title: "包车返程机场/高铁站", location: "双廊→机场", duration: "1h", note: "建议预留 1.5 小时值机" },
              ],
            },
          }),
        },
        {
          widgetId: "w_route_map",
          payloadJson: JSON.stringify({
            centerLabel: "洱海环湖 2D 动线",
            waterFeatures: [
              {
                label: "洱海",
                points: [
                  { lat: 25.922, lng: 100.172 },
                  { lat: 25.916, lng: 100.205 },
                  { lat: 25.855, lng: 100.236 },
                  { lat: 25.785, lng: 100.234 },
                  { lat: 25.715, lng: 100.242 },
                  { lat: 25.642, lng: 100.238 },
                  { lat: 25.608, lng: 100.214 },
                  { lat: 25.652, lng: 100.192 },
                  { lat: 25.706, lng: 100.190 },
                  { lat: 25.768, lng: 100.172 },
                  { lat: 25.845, lng: 100.155 },
                ],
              },
            ],
            routes: {
              day1: [
                { order: 1, name: "大理站/机场", area: "接站", lat: 25.605, lng: 100.258, note: "7座商务车接站出发，沿环海西路前往才村" },
                { order: 2, name: "才村海景民宿", area: "入住", lat: 25.714, lng: 100.188, note: "一线洱海露台办理入住与团队破冰茶歇" },
                { order: 3, name: "大理古城人民路", area: "漫步", lat: 25.691, lng: 100.163, note: "南门入城逛手冲与文创小店，享白族酸辣鱼晚宴" },
              ],
              day2: [
                { order: 1, name: "龙龛码头", area: "日出", lat: 25.698, lng: 100.184, note: "07:10 水杉林看洱海日出与晨间咖啡" },
                { order: 2, name: "才村生态廊道", area: "骑行", lat: 25.722, lng: 100.183, note: "西岸生态廊道骑行，车少景美适合团队跟拍" },
                { order: 3, name: "磻溪 S 湾", area: "旅拍", lat: 25.768, lng: 100.167, note: "经典临海 S 弯道团队合影打卡" },
                { order: 4, name: "海边露台", area: "复盘", lat: 25.743, lng: 100.176, note: "18:00 落日余晖下的轻松目标共创工作坊" },
              ],
              day3: [
                { order: 1, name: "感通索道", area: "苍山", lat: 25.656, lng: 100.153, note: "玉带云游路与清碧溪轻徒步（注意风速公告）" },
                { order: 2, name: "喜洲稻田", area: "午餐", lat: 25.851, lng: 100.133, note: "四方街现烤破酥粑粑 + 稻田咖啡馆小憩" },
                { order: 3, name: "周城扎染坊", area: "非遗", lat: 25.899, lng: 100.119, note: "5人团建古法板蓝根扎染帆布袋体验" },
              ],
              day4: [
                { order: 1, name: "小普陀观景台", area: "东岸", lat: 25.788, lng: 100.228, note: "环海东路湖心礁岛与红嘴鸥打卡点" },
                { order: 2, name: "双廊古镇", area: "收尾", lat: 25.910, lng: 100.194, note: "南诏风情岛视角海景早午餐与旅拍复盘" },
                { order: 3, name: "大理机场", area: "返程", lat: 25.649, lng: 100.319, note: "包车直达机场，建议预留 1.5 小时值机" },
              ],
            },
          }),
        },
        {
          widgetId: "w_gallery",
          payloadJson: JSON.stringify({
            aspectRatio: "16:9",
            searchQuery: "大理 洱海",
            caption: "切换上方 Day 1–4 标签自动过滤当日打卡参考，点击「搜实景图」或地图站点即时拉取 Web 实景图",
            items: [
              {
                id: "dali_d1_city",
                day: "day1",
                title: "大理古城南门与人民路",
                subtitle: "白族飞檐建筑与独立手冲咖啡街区",
                badge: "Day 1",
                visualTag: "古城街景",
                annotations: [{ label: "机位", value: "古城南门" }, { label: "时段", value: "17:30" }],
              },
              {
                id: "dali_d1_caicun",
                day: "day1",
                title: "才村洱海露台茶歇",
                subtitle: "一线湖景露台适合 5 人团队破冰",
                badge: "Day 1",
                visualTag: "湖景民宿",
                annotations: [{ label: "片区", value: "才村" }, { label: "风速", value: "微风" }],
              },
              {
                id: "dali_d2_longkan",
                day: "day2",
                title: "龙龛码头日出与水杉林",
                subtitle: "07:10 黄金逆光机位与海鸥群",
                badge: "Day 2",
                visualTag: "日出机位",
                annotations: [{ label: "推荐到达", value: "07:00" }, { label: "防风", value: "需薄外套" }],
              },
              {
                id: "dali_d2_swan",
                day: "day2",
                title: "生态廊道 · 磻溪 S 湾",
                subtitle: "临海弧线骑行段，团队旅拍必出片",
                badge: "Day 2",
                visualTag: "骑行旅拍",
                annotations: [{ label: "骑行", value: "2.5h" }, { label: "地形", value: "平缓无机动车" }],
              },
              {
                id: "dali_d3_cangshan",
                day: "day3",
                title: "苍山感通索道与玉带路",
                subtitle: "高空俯瞰洱海全景与清碧溪",
                badge: "Day 3",
                visualTag: "山海全景",
                annotations: [{ label: "海拔", value: "2600m" }, { label: "时长", value: "3h" }],
              },
              {
                id: "dali_d3_xizhou",
                day: "day3",
                title: "喜洲稻田与周城扎染坊",
                subtitle: "转角楼、破酥粑粑与板蓝根古法扎染",
                badge: "Day 3",
                visualTag: "非遗人文",
                annotations: [{ label: "体验", value: "2h 扎染" }, { label: "伴手礼", value: "帆布袋" }],
              },
              {
                id: "dali_d4_shuanglang",
                day: "day4",
                title: "小普陀与双廊古镇观景台",
                subtitle: "环海东路远眺苍山十九峰的收尾早午餐",
                badge: "Day 4",
                visualTag: "东岸收尾",
                annotations: [{ label: "距机场", value: "约 1h" }, { label: "视角", value: "苍山全景" }],
              },
            ],
          }),
        },
        {
          widgetId: "w_checklist",
          payloadJson: JSON.stringify({
            items: [
              { id: "c1", label: "预订 7 座商务包车及接送站时间", checked: true },
              { id: "c2", label: "确认民宿海景房型与露台复盘投影仪", checked: true },
              { id: "c3", label: "统一准备高倍防晒霜、墨镜与防风外套", checked: false },
              { id: "c4", label: "提前预约周城 5 人扎染体验时段", checked: false },
              { id: "c5", label: "建立团队共享相册与 AA/报销记账表", checked: false },
            ],
          }),
        },
      ],
      computeScript: "",
      pythonScript: "",
      pythonOutputNote: "",
    },
  },

  // Wave 3: Q3_BRIEF — RAG vs Fine-tuning vs Long Context 深度架构简报
  {
    id: "wave_q3_rag",
    shortTag: "Q3 简报",
    label: "RAG vs 微调选型简报",
    quadrant: "Q3_BRIEF",
    prompt:
      "帮我做一份面向技术负责人的企业 AI 知识库选型简报，深度对比 RAG、Fine-tuning 与 Long Context 三条路线的成本、时效性、幻觉风险与演进路线图。",
    intent: {
      uiNeeded: true,
      uiRationale: "高密度架构选型分析适合杂志式阅读流（摘要 + 对比矩阵 + 评分柱图 + 阶段路线图），无需多余交互滑块。",
      primaryIntent: "explore_information",
      taskDomain: "技术架构研判",
      taskTitle: "企业知识库：RAG vs 微调 vs 长上下文",
      userGoal: "帮助技术负责人快速建立选型框架、量化权衡四维指标并落地分阶段演进方案。",
      interactionMode: "summary_card",
      complexity: "complex",
      fiveQuestions: {
        coreProblem: "团队在构建企业知识库时纠结该投 RAG 检索、做模型微调，还是直接堆长上下文。",
        nextActions: ["对齐团队的选型决策准则", "按三阶段演进路线排期 POC"],
        decisionsToMake: [],
        requiredInfo: ["TL;DR 结论", "多维工程参数对照表", "能力雷达/柱图比较", "落地演进路线图"],
        acquisitionPlan: [
          {
            infoName: "三条技术路线的工程特性与成本量级",
            channel: "llm_knowledge",
            runtime: "none",
            detail: "汇总时效性、可溯源性、初始投入、推理延迟与典型场景",
          },
        ],
      },
      quadrantAssessment: {
        efficiencyScore: 3,
        efficiencyReason: "目标为决策层阅读吸收，无需拖滑块或填表单。",
        contentScore: 9,
        contentReason: "涉及三条架构路线、8 项工程维度对比及分阶段落地步骤，信息密度高。",
        quadrant: "Q3_BRIEF",
        quadrantRationale: "低效率×高内容典型简报场景，锁定 Q3 杂志式阅读流，克制零多余控件。",
      },
      hardwareAdaptation: getDefaultHardwareAdaptation("default"),
      entities: [
        { key: "audience", label: "读者角色", value: "技术负责人", editable: false },
        { key: "options", label: "对比路线", value: "RAG / Fine-tuning / Long Context", editable: false },
      ],
      dataRequirements: [
        { name: "架构对比矩阵", source: "llm_knowledge", description: "覆盖知识更新、引用溯源、成本与准确率" },
      ],
      suggestedInteractions: ["按 TL;DR → 对照表 → 柱图 → 路线图顺畅阅读"],
    },
    intentReasoning: "无高频参数调节需求（decisionsToMake 为空），内容深度高 → 效率 3 × 内容 9 → Q3_BRIEF。",
    widgetPlan: {
      summary: "严格遵循 Q3 阅读节奏：摘要头 → 核心结论简报 → 参数对照矩阵 → 能力柱图 → 演进路线图，无任何冗余输入控件。",
      stateModel: [],
      dataContract: {
        computeEngine: "none",
        outputFields: [
          { key: "briefSummary", label: "选型要点", shape: "Object", consumedByWidgets: ["w_tldr"] },
          { key: "matrixRows", label: "工程对比矩阵", shape: "Array", consumedByWidgets: ["w_matrix"] },
          { key: "scoreChart", label: "能力评分柱图", shape: "Array", consumedByWidgets: ["w_scores"] },
        ],
      },
      widgets: [
        {
          id: "w_header",
          componentType: "header_summary",
          title: "企业知识库三条路线深度对比",
          purpose: "明确文档定位与决策结论前提",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "tags", value: "技术负责人必读 / 架构选型简报 / 2026" }],
        },
        {
          id: "w_tldr",
          componentType: "markdown_brief",
          title: "TL;DR 核心选型结论",
          purpose: "30 秒讲清“什么时候选哪条路”",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "format", value: "核心结论 + 3 条场景铁律" }],
        },
        {
          id: "w_matrix",
          componentType: "comparison_table",
          title: "8 维工程参数对比矩阵",
          purpose: "横向对照时效性、成本、溯源与维护难度",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "columns", value: "维度 / RAG / Fine-tuning / Long Context" }],
        },
        {
          id: "w_scores",
          componentType: "bar_line_chart",
          title: "综合适用度评分",
          purpose: "可视化比较实时性与实施性价比",
          priority: "secondary",
          interactionRole: "display",
          sizeHint: "wide",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "chartType", value: "分组柱状图" }],
        },
        {
          id: "w_roadmap",
          componentType: "step_progress",
          title: "推荐演进路线图",
          purpose: "提供先易后难的三阶段落地节奏",
          priority: "supporting",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "steps", value: "Phase 1 → Phase 2 → Phase 3" }],
        },
      ],
      omittedConsiderations: ["刻意省略 parameter_slider / filter_bar / form_group，保持简报纯净阅读体验"],
    },
    widgetReasoning: "5 个纯展示型控件落在 Q3 建议范围（3~6），zero input clutter。",
    layoutPlan: {
      archetype: "single_column_flow",
      viewport: "expanded_canvas",
      gridColumns: 12,
      sections: [
        {
          id: "sec_editorial",
          title: "简报正文流",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "报头" },
            { widgetId: "w_tldr", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "核心结论" },
            { widgetId: "w_matrix", colSpan: 12, rowSpan: 1, minHeight: "lg", emphasis: "hero", notes: "对比矩阵" },
            { widgetId: "w_scores", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "量化对比图" },
            { widgetId: "w_roadmap", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "落地路线" },
          ],
        },
      ],
      designNotes: "Q3 杂志式单栏阅读流，呼吸感充足，视线自上而下无跳跃。",
      responsiveRules: ["移动端保持单栏，表格自动支持横向滑动查看"],
    },
    layoutReasoning: "单栏 12 列流式结构是深度阅读型 Q3 的最佳大框架。",
    dataTrack: {
      engine: "static_json",
      computeProfile: "none",
      initialState: [],
      widgetData: [
        {
          widgetId: "w_header",
          payloadJson: JSON.stringify({
            title: "企业知识库：RAG vs 微调 vs 长上下文",
            subtitle: "面向 CTO / 架构师的选型判断框架：先解时效与溯源，再解风格与深度",
            tags: ["Q3 深度简报", "零冗余控件", "工程实践指南"],
          }),
        },
        {
          widgetId: "w_tldr",
          payloadJson: JSON.stringify({
            heading: "一句结论：90% 企业应以「混合 RAG」为底座，长上下文作补充，微调留到最后",
            bullets: [
              "知识频繁更新、要求逐句引用溯源（如法务/客服/内部 Wiki）→ 首选 RAG（Hybrid Search + Rerank）。",
              "文档总量可控（< 200 页）且注重跨章节综合推理（如单次合同审阅）→ 直接上 Long Context + Prompt Cache。",
              "需要固化输出风格、术语体系或特定 JSON/工具调用范式（而非灌入动态事实）→ 再引入 Fine-tuning。",
            ],
            conclusion: "最佳实践不是三选一，而是：RAG 管事实 + 长上下文管临时大附件 + 轻量微调管格式与语气。",
          }),
        },
        {
          widgetId: "w_matrix",
          payloadJson: JSON.stringify({
            columns: ["评估维度", "RAG 检索增强", "Fine-tuning 微调", "Long Context 长上下文"],
            highlightCol: 1,
            rows: [
              { dimension: "知识实时更新", values: ["秒级入库生效", "需重训周期（天级）", "每次塞入即生效"] },
              { dimension: "引用可溯源性", values: ["极强（精准到段落）", "较弱（隐式记忆）", "中强（可引原文）"] },
              { dimension: "幻觉控制能力", values: ["高（约束上下文回答）", "中（易混淆事实）", "中高（长文易失焦）"] },
              { dimension: "单次推理成本", values: ["低（仅送 Top-K）", "低（短 Prompt）", "高（可靠缓存降本）"] },
              { dimension: "权限隔离难度", values: ["简单（向量库 ACL）", "极难（权重混杂）", "简单（请求级拼接）"] },
              { dimension: "初始工程门槛", values: ["中（切块/召回调优）", "高（数据清洗/评测）", "极低（开箱即用）"] },
            ],
          }),
        },
        {
          widgetId: "w_scores",
          payloadJson: JSON.stringify({
            chartType: "bar",
            unit: "分",
            subtitle: "企业知识库综合适用度与性价比参考打分（满分 100）",
            series: [
              { label: "RAG 增强", value: 92, secondary: 88 },
              { label: "Long Context", value: 78, secondary: 90 },
              { label: "Fine-tuning", value: 64, secondary: 52 },
            ],
            legend: ["企业知识库适配度", "上手效率分"],
          }),
        },
        {
          widgetId: "w_roadmap",
          payloadJson: JSON.stringify({
            steps: [
              { id: "s1", title: "第 1-2 周 · 长上下文验证", status: "done", desc: "先用典型文档跑通基线评测集与 Prompt" },
              { id: "s2", title: "第 3-6 周 · 混合 RAG 上线", status: "active", desc: "接入权限隔离、BM25+向量双路召回与引用高亮" },
              { id: "s3", title: "第 2-3 月 · 评估微调增益", status: "pending", desc: "基于线上真实反馈数据微调路由或小模型降本" },
            ],
          }),
        },
      ],
      computeScript: "",
      pythonScript: "",
      pythonOutputNote: "",
    },
  },

  // Wave 4: Q4_CARD — 明天台北天气穿衣与带伞建议
  {
    id: "wave_q4_weather",
    shortTag: "Q4 微卡片",
    label: "台北明日天气建议",
    quadrant: "Q4_CARD",
    prompt: "明天台北天气怎么样？需不需要带伞、怎么穿衣服？",
    intent: {
      uiNeeded: false,
      uiRationale: "单一短查询与生活提示，不需要独立大画布，嵌入对话气泡的轻量微卡片即可高效回答。",
      primaryIntent: "general_answer",
      taskDomain: "生活查询",
      taskTitle: "台北明日出行微卡片",
      userGoal: "一眼判断是否带伞以及穿衣层数。",
      interactionMode: "summary_card",
      complexity: "simple",
      fiveQuestions: {
        coreProblem: "明天在台北出门怕淋雨或穿错厚薄。",
        nextActions: ["出门前随手塞折叠伞", "按早晚温差搭配外套"],
        decisionsToMake: [],
        requiredInfo: ["带伞预警", "气温/降雨概率/湿度", "穿衣一句话建议"],
        acquisitionPlan: [
          {
            infoName: "台北次日预报摘要（演示样例）",
            channel: "tool_or_api",
            runtime: "external_api",
            detail: "生产环境接气象 API，本波次以台北典型冬季东北季风样例演示 Q4 克制输出",
          },
        ],
      },
      quadrantAssessment: {
        efficiencyScore: 2,
        efficiencyReason: "无需任何交互控件或筛选操作。",
        contentScore: 2,
        contentReason: "只需 1 条结论提醒、3 个核心数字与 2 行穿衣建议。",
        quadrant: "Q4_CARD",
        quadrantRationale: "典型低效率×低内容，锁定 Q4 内联微卡片，严禁过度渲染大看板。",
      },
      hardwareAdaptation: getDefaultHardwareAdaptation("default"),
      entities: [
        { key: "city", label: "城市", value: "台北", editable: false },
        { key: "date", label: "日期", value: "明天", editable: false },
      ],
      dataRequirements: [
        { name: "天气预报", source: "mock_or_api", description: "气温区间、降雨概率、风力" },
      ],
      suggestedInteractions: ["直接阅读结论即可"],
    },
    intentReasoning: "极简事实问答 + 穿衣决策提示，效率 2 × 内容 2 → Q4_CARD，检验系统能否做到“克制不滥用组件”。",
    widgetPlan: {
      summary: "仅保留 3 个极简内联控件：带伞预警条 + 3 项天气指标 + 穿衣要点。",
      stateModel: [],
      dataContract: {
        computeEngine: "none",
        outputFields: [
          { key: "weatherSnapshot", label: "天气简报数值", shape: "Array<{label,value,delta}>", consumedByWidgets: ["w_weather_kpi"] },
        ],
      },
      widgets: [
        {
          id: "w_alert",
          componentType: "alert_callout",
          title: "建议携带折叠伞（午后至晚间有阵雨）",
          purpose: "置顶直给最重要判断",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "severity", value: "warning" }],
        },
        {
          id: "w_weather_kpi",
          componentType: "kpi_metric_row",
          title: "明日关键气象指标",
          purpose: "紧凑展示气温、降雨概率与湿度",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "metrics", value: "气温 / 降雨 / 风力（示例数据）" }],
        },
        {
          id: "w_tips",
          componentType: "markdown_brief",
          title: "穿衣与通勤建议",
          purpose: "2~3 条简短贴心提示",
          priority: "supporting",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "length", value: "极简 3 行" }],
        },
      ],
      omittedConsiderations: [
        "刻意省略 tab_switcher、bar_line_chart、filter_bar 与大卡片网格，杜绝杀鸡用牛刀",
      ],
    },
    widgetReasoning: "严格控制在 Q4 上限 3 个控件内。",
    layoutPlan: {
      archetype: "single_column_flow",
      viewport: "inline_card",
      gridColumns: 12,
      sections: [
        {
          id: "sec_card",
          title: "内联微卡片",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_alert", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "带伞结论" },
            { widgetId: "w_weather_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "核心数字" },
            { widgetId: "w_tips", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "穿衣建议" },
          ],
        },
      ],
      designNotes: "Q4 inline_card 紧凑单栏形态，最大宽度收敛到 520px，自然融入对话流。",
      responsiveRules: ["全端保持紧凑单栏卡片"],
    },
    layoutReasoning: "极简 3 模块垂直堆叠，首屏零干扰。",
    dataTrack: {
      engine: "static_json",
      computeProfile: "none",
      initialState: [],
      widgetData: [
        {
          widgetId: "w_alert",
          payloadJson: JSON.stringify({
            severity: "warning",
            title: "建议携带折叠伞（午后至晚间有阵雨）",
            message: "台北冬季受东北季风影响多地形阵雨；以下为演示样例预报，接入实时气象 API 后自动替换。",
          }),
        },
        {
          widgetId: "w_weather_kpi",
          payloadJson: JSON.stringify({
            metrics: [
              { label: "明日气温", value: "16–20°C", delta: "体感偏凉", tone: "accent" },
              { label: "降雨概率", value: "65%", delta: "15:00 后升", tone: "warning" },
              { label: "相对湿度", value: "82%", delta: "东北风 3-4 级", tone: "neutral" },
            ],
          }),
        },
        {
          widgetId: "w_tips",
          payloadJson: JSON.stringify({
            heading: "洋葱式穿搭建议",
            bullets: [
              "内搭长袖棉质上衣或薄针织，外穿轻便防泼水风衣/冲锋衣，进出捷运冷暖易调节。",
              "雨天路面偏滑，建议穿防滑运动鞋或短靴，避免浅色帆布鞋。",
            ],
            conclusion: "一句话总结：防风防泼水外套 + 折叠伞即可安心出门。",
          }),
        },
      ],
      computeScript: "",
      pythonScript: "",
      pythonOutputNote: "",
    },
  },

  // Wave 5: Q2_WORKBENCH + Python Sandbox — 渠道 ROI 建模与 50 万预算重分配
  {
    id: "wave_q2_roi_py",
    shortTag: "Q2·Py 算力",
    label: "ROI 预算优化(Python)",
    quadrant: "Q2_WORKBENCH",
    prompt:
      "基于过去 12 个月抖音、小红书、SEM 和私域 4 个渠道的边际递减模型，用 Python 算出 50 万月度预算的最优分配方案，并让我在界面上实时拖动总预算和渠道占比看预测 GMV 与 ROI。",
    intent: {
      uiNeeded: true,
      uiRationale: "需要重数学边际优化（Python 沙箱计算最优解）+ 多维渠道对照与实时灵敏度滑块调节，典型双轨协同场景。",
      primaryIntent: "track_monitor",
      taskDomain: "增长分析与优化",
      taskTitle: "50 万投放预算边际 ROI 优化台",
      userGoal: "借助 Python 边际收益求解最优渠道分配，并支持人工微调占比实时模拟 GMV 提升。",
      interactionMode: "interactive_tool",
      complexity: "complex",
      fiveQuestions: {
        coreProblem: "原 4 渠道预算分配拍脑袋导致 SEM 过饱和、私域与小红书投入不足，想用边际收益最大化总 GMV。",
        nextActions: ["对比 Python 最优解与原基准 GMV 提升", "拖动渠道占比滑块做人工约束模拟", "导出重分配执行表给投放团队"],
        decisionsToMake: [
          {
            key: "totalBudgetWan",
            question: "本月总预算上限设为多少？",
            optionsOrRange: "20 ~ 120 万",
            impact: "按边际曲线重新放大或收缩各渠道 GMV",
          },
          {
            key: "douyinShare",
            question: "抖音投放占比如何微调？",
            optionsOrRange: "10% ~ 60%",
            impact: "与其余渠道共享预算池并改变综合 ROI",
          },
          {
            key: "xhsShare",
            question: "小红书种草占比如何微调？",
            optionsOrRange: "10% ~ 50%",
            impact: "影响种草转化与剩余私域预算池",
          },
        ],
        requiredInfo: ["预测总 GMV 与提升率", "综合投产比 ROI", "各渠道新预算与边际 ROI 表", "分配占比环图与 GMV 对比柱图"],
        acquisitionPlan: [
          {
            infoName: "边际递减最优求解（水填充贪心算法）",
            channel: "compute",
            runtime: "python_sandbox",
            detail: "左轨 Python 3 脚本读取渠道响应参数，按 0.5 万步长迭代求出边际 ROI 均衡的最优解",
          },
          {
            infoName: "滑块拖动实时灵敏度试算",
            channel: "compute",
            runtime: "browser_js",
            detail: "基于同款幂函数响应曲线在前端毫秒级响应人工调参",
          },
        ],
      },
      quadrantAssessment: {
        efficiencyScore: 9,
        efficiencyReason: "强滑块调参、重分配对比与方案导出诉求。",
        contentScore: 8,
        contentReason: "涉及 4 渠道双口径 ROI、GMV 柱图、预算环图、明细表及 Python 求解代码摘要。",
        quadrant: "Q2_WORKBENCH",
        quadrantRationale: "高效率×高内容 + Python 重算力左轨，锁定 Q2 Bento 概览工作台。",
      },
      hardwareAdaptation: getDefaultHardwareAdaptation("default"),
      entities: [
        { key: "total_budget_wan", label: "月度总预算", value: "50 万元", editable: true },
        { key: "channels", label: "投放渠道", value: "抖音 / 小红书 / SEM / 私域", editable: false },
        { key: "lookback", label: "数据窗口", value: "过去 12 个月", editable: false },
      ],
      dataRequirements: [
        { name: "渠道幂函数响应曲线参数", source: "mock_or_api", description: "scale、alpha 弹性与原基准投入额" },
      ],
      suggestedInteractions: [
        "检视左轨 Python 边际收益求解脚本",
        "拖动总预算与抖音/小红书占比观察综合 ROI 与私域余量变化",
      ],
    },
    intentReasoning: "完美展现“Python 只做左轨算力、前端 JS 做实时微调、标准组件做右轨 UI”的解耦分工；效率 9 × 内容 8 → Q2_WORKBENCH。",
    widgetPlan: {
      summary: "顶部摘要 + KPI 指标行，主区左侧占比/预算滑块与右侧 GMV 对比柱图联动，次区 7:5 放明细表与分配环图，底部操作栏收尾。",
      stateModel: [
        { key: "totalBudgetWan", label: "总预算(万)", valueType: "number", defaultValue: "50", description: "预算池规模" },
        { key: "douyinShare", label: "抖音占比(%)", valueType: "number", defaultValue: "32", description: "渠道占比滑块" },
        { key: "xhsShare", label: "小红书占比(%)", valueType: "number", defaultValue: "28", description: "渠道占比滑块" },
        { key: "semShare", label: "SEM占比(%)", valueType: "number", defaultValue: "14", description: "渠道占比滑块" },
      ],
      dataContract: {
        computeEngine: "python_sandbox",
        outputFields: [
          { key: "optimizationKpis", label: "最优 GMV 与提升率", shape: "Array<{label,value,delta}>", consumedByWidgets: ["w_kpis"] },
          { key: "channelComparison", label: "渠道 GMV/ROI 对比", shape: "Array<{name,budget,gmv,roi,marginalRoi}>", consumedByWidgets: ["w_roi_chart", "w_channel_table"] },
          { key: "allocationShares", label: "预算分配环图", shape: "Array<{label,value,color}>", consumedByWidgets: ["w_alloc_donut"] },
        ],
      },
      widgets: [
        {
          id: "w_header",
          componentType: "header_summary",
          title: "50 万投放预算边际 ROI 优化台",
          purpose: "明确边际递减建模口径与 Python 求解来源",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "tags", value: "Python 沙箱求解 / 边际收益均衡 / 前端实时灵敏度" }],
        },
        {
          id: "w_kpis",
          componentType: "kpi_metric_row",
          title: "优化核心收益指标",
          purpose: "量化 GMV 预测、较基准提升幅度与综合 ROI",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "full",
          readsState: ["totalBudgetWan", "douyinShare", "xhsShare", "semShare"],
          writesState: [],
          propsSummary: [{ key: "metrics", value: "4 个核心投放 KPI" }],
        },
        {
          id: "w_budget_sliders",
          componentType: "parameter_slider",
          title: "总预算与渠道权重调节",
          purpose: "人工微调 Python 推荐解测试灵敏度",
          priority: "primary",
          interactionRole: "input",
          sizeHint: "compact",
          readsState: ["totalBudgetWan", "douyinShare", "xhsShare", "semShare"],
          writesState: ["totalBudgetWan", "douyinShare", "xhsShare", "semShare"],
          propsSummary: [{ key: "sliders", value: "总预算 / 抖音占比 / 小红书占比 / SEM占比" }],
        },
        {
          id: "w_roi_chart",
          componentType: "bar_line_chart",
          title: "优化预测 GMV vs 原基准 GMV",
          purpose: "直观展示从饱和渠道腾挪出的增量收益",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "wide",
          readsState: ["totalBudgetWan", "douyinShare", "xhsShare", "semShare"],
          writesState: [],
          propsSummary: [{ key: "chartType", value: "双柱对比图" }],
        },
        {
          id: "w_channel_table",
          componentType: "comparison_table",
          title: "渠道预算与边际 ROI 明细",
          purpose: "精确查看每个渠道新预算、平均 ROI 与边际 ROI",
          priority: "secondary",
          interactionRole: "display",
          sizeHint: "wide",
          readsState: ["totalBudgetWan", "douyinShare", "xhsShare", "semShare"],
          writesState: [],
          propsSummary: [{ key: "highlightCol", value: "边际 ROI" }],
        },
        {
          id: "w_alloc_donut",
          componentType: "donut_breakdown_chart",
          title: "重分配预算结构",
          purpose: "清晰查看四渠道预算占比",
          priority: "secondary",
          interactionRole: "display",
          sizeHint: "compact",
          readsState: ["totalBudgetWan", "douyinShare", "xhsShare", "semShare"],
          writesState: [],
          propsSummary: [{ key: "unit", value: "万" }],
        },
        {
          id: "w_actions",
          componentType: "action_bar",
          title: "方案操作栏",
          purpose: "一键恢复默认或导出预算调整建议",
          priority: "supporting",
          interactionRole: "action",
          sizeHint: "full",
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "actions", value: "重置推荐解 / 导出预算表" }],
        },
      ],
      omittedConsiderations: ["Python 仅承担左轨数值求解，绝不输出任何 HTML/CSS，彻底避免前后端耦合"],
    },
    widgetReasoning: "7 个控件覆盖 KPI、滑块、双柱对比、明细表、占比环图与动作栏，契合 Q2 工作台。",
    layoutPlan: {
      archetype: "bento_summary_grid",
      viewport: "expanded_canvas",
      gridColumns: 12,
      sections: [
        {
          id: "sec_top",
          title: "概览与核心收益",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_header", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "模型口径" },
            { widgetId: "w_kpis", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "GMV/ROI 指标行" },
          ],
        },
        {
          id: "sec_sim",
          title: "调参模拟与收益柱图",
          role: "primary_workspace",
          layoutType: "split",
          slots: [
            { widgetId: "w_budget_sliders", colSpan: 4, rowSpan: 1, minHeight: "lg", emphasis: "normal", notes: "4列控制" },
            { widgetId: "w_roi_chart", colSpan: 8, rowSpan: 1, minHeight: "lg", emphasis: "hero", notes: "8列收益图" },
          ],
        },
        {
          id: "sec_breakdown",
          title: "明细表与结构占比",
          role: "secondary_insights",
          layoutType: "grid",
          slots: [
            { widgetId: "w_channel_table", colSpan: 7, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "边际 ROI 核对" },
            { widgetId: "w_alloc_donut", colSpan: 5, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "预算占比" },
          ],
        },
        {
          id: "sec_footer",
          title: "导出与重置",
          role: "footer_actions",
          layoutType: "stack",
          slots: [
            { widgetId: "w_actions", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "快捷动作" },
          ],
        },
      ],
      designNotes: "典型 Q2 Bento 概览工作台，每行严格对齐 12 列（12 / 12 / 4+8 / 7+5 / 12）。",
      responsiveRules: ["窄屏下 4+8 与 7+5 自动堆叠为 12 列单栏"],
    },
    layoutReasoning: "兼顾调参即时性（顶部/左侧）与明细可核验性（底部表格+环图）。",
    dataTrack: {
      engine: "python_sandbox",
      computeProfile: "roi_budget_optimizer",
      initialState: [
        { key: "totalBudgetWan", valueJson: "50" },
        { key: "douyinShare", valueJson: "30" },
        { key: "xhsShare", valueJson: "27" },
        { key: "semShare", valueJson: "12" },
      ],
      widgetData: [
        {
          widgetId: "w_header",
          payloadJson: JSON.stringify({
            title: "50 万投放预算边际 ROI 优化台",
            subtitle: "左轨由 Python 边际水填充算法给出初始最优分配，右侧拖动滑块可做实时灵敏度复算",
            tags: ["Python 沙箱算力", "边际递减模型", "数据口径：示例模拟"],
          }),
        },
        {
          widgetId: "w_budget_sliders",
          payloadJson: JSON.stringify({
            sliders: [
              { key: "totalBudgetWan", label: "月度总预算", min: 20, max: 120, step: 5, unit: "万" },
              { key: "douyinShare", label: "抖音占比", min: 10, max: 55, step: 1, unit: "%" },
              { key: "xhsShare", label: "小红书占比", min: 10, max: 45, step: 1, unit: "%" },
              { key: "semShare", label: "SEM 竞价占比", min: 5, max: 40, step: 1, unit: "%" },
            ],
          }),
        },
        {
          widgetId: "w_actions",
          payloadJson: JSON.stringify({
            note: "私域预算由剩余额度自动补足（保底 4%），拖动滑块实时刷新全部图表。",
            primaryLabel: "导出重分配 JSON",
            resetLabel: "重置最优推荐",
          }),
        },
      ],
      computeScript: "",
      pythonScript: ROI_PYTHON_SCRIPT,
      pythonOutputNote:
        "实跑 Python 3（0.5 万步长水填充）最优解：抖音 9.0 万(18%)、小红书 8.5 万(17%)、SEM 1.5 万(3%)、私域 31.0 万(62%)，预测总 GMV 从基准 593.57 万提升至 703.73 万（+18.6%，综合 ROI 14.07）。上方滑块默认演示均衡配比（30/27/12/31% → 670.4 万，+12.9%），可自行拖动对比。",
    },
  },
];

export const ROI_PYTHON_TEST_INPUT = {
  total_budget_wan: 50,
  channels: [
    { id: "douyin", name: "抖音短视频/直播", baseline: 12, scale: 28, alpha: 0.72 },
    { id: "xiaohongshu", name: "小红书种草", baseline: 10, scale: 24, alpha: 0.76 },
    { id: "sem", name: "搜索竞价 SEM", baseline: 18, scale: 20, alpha: 0.62 },
    { id: "privateDomain", name: "私域复购触达", baseline: 10, scale: 26, alpha: 0.81 },
  ],
};

export interface EvalWaveMeta {
  id: EvalWaveId;
  shortTag: string;
  label: string;
  quadrant: QuadrantId;
  prompt: string;
  efficiencyScore: number;
  contentScore: number;
  engine: DataTrackPayload["engine"];
}

export const EVAL_WAVES: EvalWaveMeta[] = EVAL_WAVE_DEFS.map((w) => ({
  id: w.id,
  shortTag: w.shortTag,
  label: w.label,
  quadrant: w.quadrant,
  prompt: w.prompt,
  efficiencyScore: w.intent.quadrantAssessment.efficiencyScore,
  contentScore: w.intent.quadrantAssessment.contentScore,
  engine: w.dataTrack.engine,
}));

function estimateTokens(obj: unknown): number {
  return Math.max(90, Math.round(JSON.stringify(obj).length * 0.62));
}

export function buildWaveBlueprint(waveId: EvalWaveId): UiBlueprint {
  const wave = EVAL_WAVE_DEFS.find((w) => w.id === waveId) ?? EVAL_WAVE_DEFS[0];
  const intent = structuredClone(wave.intent);
  const widgetPlan = structuredClone(wave.widgetPlan);
  const layoutPlan = structuredClone(wave.layoutPlan);
  const dataTrack = structuredClone(wave.dataTrack);

  // Materialize computed baseline data cleanly into widgetData so serialized blueprints carry ready values
  const stateMap = parseStateMap(dataTrack.initialState);
  const baseDataMap = parseWidgetDataMap(dataTrack.widgetData);
  const liveMap = computeLiveWidgetData(dataTrack.computeProfile, stateMap, baseDataMap);
  const mergedEntries = Object.entries(liveMap).map(([widgetId, payload]) => ({
    widgetId,
    payloadJson: JSON.stringify(payload),
  }));
  dataTrack.widgetData = mergedEntries;

  const integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan);
  const polish = runDeterministicPolish(intent, widgetPlan, layoutPlan, integrity);
  const markdownSpec = buildMarkdownSpec(
    intent,
    widgetPlan,
    layoutPlan,
    dataTrack,
    polish,
  );

  const intentPrompt = buildIntentPrompt(wave.prompt, "default", {
    asOfDate: "2026-12-29（周二）",
    isoDate: "2026-12-29",
    prompt: wave.prompt,
    coreVerdict: wave.intent.userGoal,
    canonicalFacts: [],
    liveGroundingSnippet: "",
    liveDataSources: [],
    webImages: [],
    generatedAt: "2026-12-29T00:00:00.000Z",
    latencyMs: 0,
    provider: "mock",
  });
  const widgetsPrompt = buildWidgetsPrompt(wave.prompt, intent);
  const layoutPrompt = buildLayoutPrompt(wave.prompt, intent, widgetPlan);

  const ip = estimateTokens(wave.prompt) + 420;
  const ic = estimateTokens(intent);
  const wp = estimateTokens(intent) + 920;
  const wc = estimateTokens(widgetPlan);
  const lc = estimateTokens(layoutPlan);

  const shell = QUADRANT_SHELLS[wave.quadrant];

  return {
    version: "0.2.0",
    generatedAt: "2026-12-24T00:00:00.000Z",
    prompt: wave.prompt,
    provider: "mock",
    hardwareScenario: "default",
    executionMode: "fast_merged",
    adaptiveThinking: true,
    llmPolish: false,
    totalLatencyMs: 210 + 310 + (dataTrack.engine === "python_sandbox" ? 185 : 42),
    llmHops: 3,
    waveId: wave.id,
    waveLabel: `${wave.shortTag} · ${wave.label}`,
    intent,
    widgetPlan,
    layoutPlan,
    dataTrack,
    polish,
    markdownSpec,
    integrity,
    telemetry: {
      intent: {
        provider: "mock",
        model: "deepseek-v4-1-flash-261214 (波次实测)",
        thinkingMode: "disabled",
        latencyMs: 210,
        promptTokens: ip,
        completionTokens: ic,
        totalTokens: ip + ic,
      },
      widgets: {
        provider: "mock",
        model: "deepseek-v4-1-flash-261214 (波次·合并)",
        thinkingMode: "disabled",
        latencyMs: 310,
        promptTokens: wp,
        completionTokens: wc,
        totalTokens: wp + wc,
      },
      layout: {
        provider: "mock",
        model: "deepseek-v4-1-flash-261214 (同跳输出)",
        thinkingMode: "disabled",
        latencyMs: 0,
        promptTokens: 0,
        completionTokens: lc,
        totalTokens: lc,
      },
    },
    assemblyTelemetry: {
      provider: "mock",
      model: `${dataTrack.engine} + ${shell.id} + polish`,
      thinkingMode: "disabled",
      latencyMs: dataTrack.engine === "python_sandbox" ? 185 : 42,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    },
    reasoning: {
      intent: wave.intentReasoning,
      widgets: wave.widgetReasoning,
      layout: wave.layoutReasoning,
    },
    prompts: {
      intent: intentPrompt,
      widgets: widgetsPrompt,
      layout: layoutPrompt,
    },
  };
}

export function buildAllWaveBlueprints(): Record<EvalWaveId, UiBlueprint> {
  return {
    wave_q1_lamb: buildWaveBlueprint("wave_q1_lamb"),
    wave_q1_fitness_dyn: buildWaveBlueprint("wave_q1_fitness_dyn"),
    wave_q1_tax: buildWaveBlueprint("wave_q1_tax"),
    wave_q2_dali: buildWaveBlueprint("wave_q2_dali"),
    wave_q3_rag: buildWaveBlueprint("wave_q3_rag"),
    wave_q4_weather: buildWaveBlueprint("wave_q4_weather"),
    wave_q2_roi_py: buildWaveBlueprint("wave_q2_roi_py"),
  };
}

export function matchEvalWave(prompt: string): EvalWaveDefinition | undefined {
  if (/烤羊|羊肉串|烤羊排|羊腿/i.test(prompt)) {
    return EVAL_WAVE_DEFS.find((w) => w.id === "wave_q1_lamb");
  }
  if (/减脂|增肌|三大营养素|热量.*蛋白|碳水.*脂肪/.test(prompt)) {
    return EVAL_WAVE_DEFS.find((w) => w.id === "wave_q1_fitness_dyn");
  }
  if (/年终奖|个税|单独计税|并入综合/.test(prompt)) {
    return EVAL_WAVE_DEFS.find((w) => w.id === "wave_q1_tax");
  }
  if (/大理|团建/.test(prompt)) {
    return EVAL_WAVE_DEFS.find((w) => w.id === "wave_q2_dali");
  }
  if (/RAG|Fine-tuning|Long Context|企业.*知识库/i.test(prompt)) {
    return EVAL_WAVE_DEFS.find((w) => w.id === "wave_q3_rag");
  }
  if (/台北.*天气|带伞|穿衣服/.test(prompt)) {
    return EVAL_WAVE_DEFS.find((w) => w.id === "wave_q4_weather");
  }
  if (/ROI|边际递减|50\s*万.*预算|抖音.*小红书.*SEM/i.test(prompt)) {
    return EVAL_WAVE_DEFS.find((w) => w.id === "wave_q2_roi_py");
  }
  return undefined;
}
