import { z } from "zod";
import {
  WIDGET_CATALOG_MAP,
  WIDGET_TYPES,
  formatCompactCatalogForPrompt,
  type WidgetType,
} from "@/lib/catalog/components";
import {
  HARDWARE_SCENARIOS,
  getDefaultHardwareAdaptation,
  getGlassesWidgetPriority,
  isOpticalHudHardware,
  promptNeedsPhysicalSensor,
  type HardwareScenarioId,
} from "@/lib/catalog/hardware";
import {
  formatFactAnchorForPrompt,
  type SharedFactAnchor,
} from "@/lib/pipeline/fact-audit";
import {
  QUADRANT_IDS,
  QUADRANT_SHELLS,
  resolveQuadrantFromScores,
  type QuadrantId,
} from "@/lib/catalog/quadrants";
import {
  ACQUISITION_CHANNELS,
  COMPUTE_RUNTIMES,
  IntentResultSchema,
  PRIMARY_INTENTS,
  type IntentResult,
} from "@/lib/schemas/intent";
import {
  WidgetPlanResultSchema,
  type InteractionRole,
  type WidgetPlanResult,
} from "@/lib/schemas/widgets";
import {
  LAYOUT_ARCHETYPES,
  LayoutPlanResultSchema,
  SECTION_LAYOUT_TYPES,
  SECTION_ROLES,
  SLOT_EMPHASIS_LEVELS,
  type LayoutPlanResult,
} from "@/lib/schemas/layout";
import type { PromptPair } from "@/lib/schemas/pipeline";

export const TurboPlanResultSchema = z.object({
  intent: IntentResultSchema,
  widgetPlan: WidgetPlanResultSchema,
  layoutPlan: LayoutPlanResultSchema,
});

export type TurboPlanResult = z.infer<typeof TurboPlanResultSchema>;

/**
 * Ultra-compact wire schema for 2-hop turbo execution (~520 output tokens vs ~2,300 tokens).
 * Deterministic hydration expands this losslessly into canonical IntentResult + WidgetPlanResult + LayoutPlanResult.
 */
export const TurboWireSchema = z.object({
  intent: z.object({
    uiNeeded: z.boolean().default(true),
    primaryIntent: z.enum(PRIMARY_INTENTS).catch("calculate_simulate"),
    taskDomain: z.string().min(1),
    taskTitle: z.string().min(1),
    coreProblem: z.coerce.string().min(1),
    nextActions: z
      .array(z.coerce.string().transform((s) => s.trim()))
      .transform((arr) => arr.filter(Boolean))
      .pipe(z.array(z.string().min(1)).min(1)),
    decisions: z
      .array(
        z.object({
          k: z.coerce.string().min(1),
          q: z.coerce.string().min(1),
          range: z.union([z.string(), z.number(), z.array(z.unknown())]).transform((v) =>
            typeof v === "string" ? v : Array.isArray(v) ? v.join("/") : String(v),
          ),
        }),
      )
      .default([]),
    requiredInfo: z
      .array(z.coerce.string().transform((s) => s.trim()))
      .transform((arr) => arr.filter(Boolean))
      .pipe(z.array(z.string().min(1)).min(1)),
    acq: z
      .array(
        z.object({
          n: z.coerce.string().min(1),
          ch: z.enum(ACQUISITION_CHANNELS).catch("llm_knowledge"),
          rt: z.enum(COMPUTE_RUNTIMES).catch("none"),
          d: z.coerce.string().default("").transform((v) => v.trim() || "按硬件与算力规则获取"),
        }),
      )
      .default([]),
    hw: z
      .object({
        inputs: z
          .union([z.array(z.coerce.string()), z.coerce.string()])
          .default([])
          .transform((v) =>
            (Array.isArray(v) ? v : [v]).map((s) => s.trim()).filter(Boolean),
          ),
        sensors: z
          .union([z.array(z.coerce.string()), z.coerce.string()])
          .default([])
          .transform((v) =>
            (Array.isArray(v) ? v : [v]).map((s) => s.trim()).filter(Boolean),
          ),
        constraint: z.coerce.string().default(""),
        shift: z.coerce.string().default(""),
      })
      .optional(),
    runtime: z
      .enum(["browser_js", "python_sandbox", "static_json"])
      .catch("static_json"),
    eff: z.coerce.number().min(1).max(10),
    cnt: z.coerce.number().min(1).max(10),
    quadrant: z.enum(QUADRANT_IDS),
    rationale: z.string().min(1),
  }),
  state: z
    .array(
      z.object({
        k: z.string().min(1),
        label: z.string().min(1),
        t: z
          .enum(["string", "number", "boolean", "string_array", "object"])
          .catch("string"),
        def: z.unknown().transform((v) => {
          if (typeof v === "string") return v;
          if (v === undefined || v === null) return "";
          if (typeof v === "number" || typeof v === "boolean") return String(v);
          return JSON.stringify(v);
        }),
      }),
    )
    .default([]),
  widgets: z
    .array(
      z.object({
        id: z.string().min(2),
        type: z.enum(WIDGET_TYPES),
        title: z.string().min(1),
        reads: z.array(z.string()).default([]),
        writes: z.array(z.string()).default([]),
        hint: z.string().default(""),
      }),
    )
    .min(1)
    .max(12),
  layout: z.object({
    archetype: z.enum(LAYOUT_ARCHETYPES).catch("single_column_flow"),
    sections: z
      .array(
        z.object({
          role: z.enum(SECTION_ROLES).catch("primary_workspace"),
          title: z.string().min(1),
          type: z.enum(SECTION_LAYOUT_TYPES).catch("stack"),
          slots: z
            .array(
              z.object({
                w: z.string().min(1),
                span: z.coerce.number().int().min(1).max(12).catch(12),
                emp: z.enum(SLOT_EMPHASIS_LEVELS).catch("normal"),
              }),
            )
            .min(1),
        }),
      )
      .min(1),
  }),
});

export type TurboWirePayload = z.infer<typeof TurboWireSchema>;

export const TURBO_WIRE_COMPACT_SCHEMA_HINT = `{
  "intent": {
    "uiNeeded": true,
    "primaryIntent": "plan_itinerary|compare_options|calculate_simulate|schedule_organize|explore_information|collect_input|track_monitor|general_answer",
    "taskDomain": "4字内领域",
    "taskTitle": "10字内界面标题",
    "coreProblem": "18字内核心问题",
    "nextActions": ["结合硬件的下一步1", "下一步2"],
    "decisions": [{"k":"snake_key","q":"决策问题","range":"可选范围"}],
    "requiredInfo": ["关键信息1", "关键信息2"],
    "acq": [{"n":"信息项","ch":"user_input|camera_vision|device_sensor|llm_knowledge|tool_or_api|compute","rt":"none|edge_vlm|browser_js|python_sandbox|external_api","d":"14字内获取方式"}],
    "hw": {"inputs":["本硬件核心交互模态1","模态2"],"sensors":["传感器自动采集免手填项(桌面可空[])"],"constraint":"20字内显示约束","shift":"24字内硬件对打分/象限的影响"},
    "runtime": "browser_js|python_sandbox|static_json",
    "eff": "1-10数字(交互操控密度:纯阅读/问答/简报1~3,滑块/筛选/试算7~10)",
    "cnt": "1-10数字(信息复杂度:简短问答/单点计算/眼镜HUD 1~4,多日行程/深度对比/简报7~10)",
    "quadrant": "Q1_TOOL|Q2_WORKBENCH|Q3_BRIEF|Q4_CARD",
    "rationale": "16字内象限理由"
  },
  "state": [{"k":"camelKey","label":"中文名","t":"number|string|boolean|string_array","def":"默认值"}],
  "widgets": [{"id":"w_xxx","type":"catalog_type","title":"短标题","reads":["camelKey"],"writes":["camelKey"],"hint":"核心配置"}],
  "layout": {
    "archetype": "允许原型之一",
    "sections": [{"role":"header|controls|primary_workspace|secondary_insights|footer_actions","title":"区标题","type":"stack|grid|split|tabs","slots":[{"w":"w_xxx","span":12,"emp":"hero|normal|subtle"}]}]
  }
}`;

const CATEGORY_TO_ROLE: Record<string, InteractionRole> = {
  structure: "navigation",
  control: "input",
  display: "display",
  visualization: "display",
};

const QUADRANT_INTERACTION_MODE: Record<
  QuadrantId,
  IntentResult["interactionMode"]
> = {
  Q1_TOOL: "interactive_tool",
  Q2_WORKBENCH: "exploratory_view",
  Q3_BRIEF: "comparison_decision",
  Q4_CARD: "summary_card",
};

const QUADRANT_COMPLEXITY: Record<QuadrantId, IntentResult["complexity"]> = {
  Q1_TOOL: "medium",
  Q2_WORKBENCH: "complex",
  Q3_BRIEF: "medium",
  Q4_CARD: "simple",
};

function inferMinHeight(type: WidgetType): "sm" | "md" | "lg" {
  if (
    type === "header_summary" ||
    type === "tab_switcher" ||
    type === "step_progress" ||
    type === "segmented_toggle" ||
    type === "stepper_toggle_group" ||
    type === "date_time_picker" ||
    type === "filter_bar" ||
    type === "action_bar" ||
    type === "alert_callout" ||
    type === "kpi_metric_row"
  ) {
    return "sm";
  }
  if (
    type === "bar_line_chart" ||
    type === "comparison_table" ||
    type === "timeline_schedule" ||
    type === "map_route_placeholder" ||
    type === "calendar_agenda"
  ) {
    return "lg";
  }
  return "md";
}

export function hydrateTurboWire(
  wire: TurboWirePayload,
  hardware: HardwareScenarioId = "default",
  userPrompt = "",
): TurboPlanResult {
  const hwDefaults = getDefaultHardwareAdaptation(hardware, userPrompt);
  const isOpticalHud = isOpticalHudHardware(hardware);
  const sensorNeed = promptNeedsPhysicalSensor(
    `${userPrompt} ${wire.intent.taskTitle} ${wire.intent.coreProblem}`,
  );
  const resolvedQuadrant = resolveQuadrantFromScores(
    wire.intent.eff,
    wire.intent.cnt,
    wire.intent.decisions.length > 0,
  );
  const quadrant: QuadrantId =
    wire.intent.quadrant === resolvedQuadrant
      ? wire.intent.quadrant
      : resolvedQuadrant;
  const shell = QUADRANT_SHELLS[quadrant];

  const runtime = wire.intent.runtime;
  const contractEngine: WidgetPlanResult["dataContract"]["computeEngine"] =
    runtime === "python_sandbox"
      ? "python_sandbox"
      : runtime === "browser_js"
        ? "browser_js"
        : "none";

  const hardwareAdaptation: IntentResult["hardwareAdaptation"] = {
    hardware,
    primaryInputModalities:
      wire.intent.hw?.inputs && wire.intent.hw.inputs.length > 0
        ? wire.intent.hw.inputs.slice(0, 4)
        : hwDefaults.primaryInputModalities,
    sensorInputs:
      wire.intent.hw && wire.intent.hw.sensors
        ? wire.intent.hw.sensors.slice(0, 4)
        : hwDefaults.sensorInputs,
    displayConstraint:
      wire.intent.hw?.constraint?.trim() || hwDefaults.displayConstraint,
    quadrantShiftNote:
      wire.intent.hw?.shift?.trim() || hwDefaults.quadrantShiftNote,
  };

  const acquisitionPlan: IntentResult["fiveQuestions"]["acquisitionPlan"] =
    wire.intent.acq.length > 0
      ? wire.intent.acq.slice(0, 4).map((a) => ({
          infoName: a.n,
          channel: a.ch,
          runtime: a.rt,
          detail: a.d,
        }))
      : wire.intent.requiredInfo.slice(0, 3).map((info, idx) => {
          if (isOpticalHud && idx === 0 && sensorNeed.needsCamera) {
            return {
              infoName: info,
              channel: "camera_vision" as const,
              runtime: "edge_vlm" as const,
              detail:
                hardware === "android_xr_glasses"
                  ? "Jetpack Projected 镜头 + Gemini 视觉识图/OCR"
                  : "第一视角 RGB 镜头实时识图/估重/OCR",
            };
          }
          if (
            (hardware === "smartphone" || hardware === "pico_os_6") &&
            idx === 0 &&
            (sensorNeed.needsLocation || sensorNeed.needsSpatialDepth)
          ) {
            return {
              infoName: info,
              channel: "device_sensor" as const,
              runtime: "none" as const,
              detail:
                hardware === "pico_os_6"
                  ? "按需调用 SensePack 空间深度/透视感知"
                  : "按需结合定位/LiDAR 快速采集",
            };
          }
          return {
            infoName: info,
            channel:
              idx === 0 && runtime !== "static_json"
                ? ("compute" as const)
                : wire.intent.decisions.length > 0 && idx === 1
                  ? ("user_input" as const)
                  : ("llm_knowledge" as const),
            runtime:
              idx === 0 && runtime !== "static_json" ? runtime : ("none" as const),
            detail:
              idx === 0 && runtime !== "static_json"
                ? `由 ${runtime} 实时计算输出`
                : "结构化领域知识或用户输入汇总",
          };
        });

  const intent: IntentResult = {
    uiNeeded: quadrant === "Q4_CARD" ? wire.intent.uiNeeded : true,
    uiRationale: wire.intent.rationale,
    primaryIntent: wire.intent.primaryIntent,
    taskDomain: wire.intent.taskDomain,
    taskTitle: wire.intent.taskTitle,
    userGoal: wire.intent.coreProblem,
    interactionMode: QUADRANT_INTERACTION_MODE[quadrant],
    complexity: QUADRANT_COMPLEXITY[quadrant],
    fiveQuestions: {
      coreProblem: wire.intent.coreProblem,
      nextActions: wire.intent.nextActions,
      decisionsToMake: wire.intent.decisions.map((d) => ({
        key: d.k,
        question: d.q,
        optionsOrRange: d.range,
        impact: `决定${wire.intent.taskTitle}的展示与计算结果`,
      })),
      requiredInfo: wire.intent.requiredInfo,
      acquisitionPlan,
    },
    quadrantAssessment: {
      efficiencyScore: wire.intent.eff,
      efficiencyReason:
        wire.intent.eff >= 5.5
          ? "需交互调参、筛选或联动试算"
          : "以阅读与直出结论为主",
      contentScore: wire.intent.cnt,
      contentReason:
        wire.intent.cnt >= 5.5
          ? "多维对象对比或长结构信息"
          : "核心结果紧凑明确",
      quadrant,
      quadrantRationale: wire.intent.rationale,
    },
    hardwareAdaptation,
    entities:
      wire.intent.decisions.length > 0
        ? wire.intent.decisions.map((d) => ({
            key: d.k,
            label: d.q.replace(/[？?]$/, ""),
            value: d.range,
            editable: true,
          }))
        : [
            {
              key: "topic",
              label: wire.intent.taskDomain,
              value: wire.intent.taskTitle,
              editable: false,
            },
          ],
    dataRequirements: wire.intent.requiredInfo.slice(0, 3).map((name) => ({
      name,
      source: runtime === "static_json" ? "llm_knowledge" : "user_input",
      description: `支撑${wire.intent.taskTitle}展示${name}`,
    })),
    suggestedInteractions: wire.intent.nextActions,
  };

  // Deduplicate widget IDs cleanly & validate state references
  const stateKeys = new Set(wire.state.map((s) => s.k));
  const seenIds = new Set<string>();
  const uniqueWidgets = wire.widgets.filter((w) => {
    if (seenIds.has(w.id)) return false;
    seenIds.add(w.id);
    return true;
  });

  const heroIds = new Set<string>();
  for (const sec of wire.layout.sections) {
    for (const slot of sec.slots) {
      if (slot.emp === "hero") heroIds.add(slot.w);
    }
  }

  const widgets = uniqueWidgets.map((w, idx) => {
    const meta = WIDGET_CATALOG_MAP[w.type];
    const role: InteractionRole =
      w.type === "action_bar"
        ? "action"
        : (CATEGORY_TO_ROLE[meta.category] ?? "display");
    return {
      id: w.id,
      componentType: w.type,
      title: w.title,
      purpose: w.hint || `呈现${w.title}`,
      priority:
        heroIds.has(w.id) || idx < 3
          ? ("primary" as const)
          : ("supporting" as const),
      interactionRole: role,
      sizeHint: meta.defaultSizeHint,
      readsState: w.reads.filter((k) => stateKeys.has(k)),
      writesState: w.writes.filter((k) => stateKeys.has(k)),
      propsSummary: [
        { key: "config", value: w.hint || meta.samplePropsHint },
      ],
    };
  });

  const displayWidgetIds = widgets
    .filter((w) => w.interactionRole === "display")
    .map((w) => w.id);

  const widgetPlan: WidgetPlanResult = {
    summary: `${shell.shellName}（${HARDWARE_SCENARIOS[hardware].shortLabel}），编排 ${widgets.length} 个标准控件完成${wire.intent.taskTitle}。`,
    stateModel: wire.state.map((s) => ({
      key: s.k,
      label: s.label,
      valueType: s.t,
      defaultValue: s.def,
      description: `驱动${wire.intent.taskTitle}联动更新`,
    })),
    dataContract: {
      computeEngine: contractEngine,
      outputFields: (displayWidgetIds.length > 0
        ? displayWidgetIds.slice(0, 4)
        : [widgets[0].id]
      ).map((wid) => {
        const w = widgets.find((item) => item.id === wid)!;
        return {
          key: `${wid}_data`,
          label: w.title,
          shape: WIDGET_CATALOG_MAP[w.componentType].samplePropsHint,
          consumedByWidgets: [wid],
        };
      }),
    },
    widgets,
    omittedConsiderations: [
      `按 ${quadrant} × ${HARDWARE_SCENARIOS[hardware].shortLabel} 预算克制在 ${widgets.length} 个控件内。`,
    ],
  };

  // Validate archetype against quadrant shell (Optical HUDs always use single_column_flow)
  const archetype = isOpticalHud
    ? "single_column_flow"
    : shell.allowedArchetypes.includes(wire.layout.archetype)
      ? wire.layout.archetype
      : shell.allowedArchetypes[0];

  // Filter unknown widget refs & ensure every widget is placed exactly once
  const validWidgetMap = new Map(widgets.map((w) => [w.id, w]));
  const placedIds = new Set<string>();
  const sections: LayoutPlanResult["sections"] = [];

  wire.layout.sections.forEach((sec, idx) => {
    const cleanSlots = sec.slots
      .filter((slot) => {
        if (!validWidgetMap.has(slot.w) || placedIds.has(slot.w)) return false;
        placedIds.add(slot.w);
        return true;
      })
      .map((slot) => {
        const w = validWidgetMap.get(slot.w)!;
        return {
          widgetId: slot.w,
          colSpan: isOpticalHud ? 12 : slot.span,
          rowSpan: 1,
          minHeight: inferMinHeight(w.componentType),
          emphasis: slot.emp,
          notes: w.title,
        };
      });

    if (cleanSlots.length > 0) {
      sections.push({
        id: `s_${idx + 1}_${sec.role}`,
        title: sec.title,
        role: sec.role,
        layoutType: isOpticalHud ? "stack" : sec.type,
        slots: cleanSlots,
      });
    }
  });

  // Append any unplaced widgets cleanly so integrity never fails on an orphan widget
  const unplaced = widgets.filter((w) => !placedIds.has(w.id));
  if (unplaced.length > 0) {
    sections.push({
      id: `s_${sections.length + 1}_extra`,
      title: "补充视图",
      role: "secondary_insights",
      layoutType: "stack",
      slots: unplaced.map((w) => ({
        widgetId: w.id,
        colSpan: 12,
        rowSpan: 1,
        minHeight: inferMinHeight(w.componentType),
        emphasis: "normal",
        notes: w.title,
      })),
    });
  }

  const finalSections: LayoutPlanResult["sections"] = isOpticalHud
    ? (() => {
        const allSlots = sections.flatMap((s) => s.slots);
        const sortedSlots = allSlots
          .map((slot, idx) => ({
            slot,
            idx,
            priority: getGlassesWidgetPriority(
              validWidgetMap.get(slot.widgetId)!.componentType,
            ),
          }))
          .sort((a, b) => a.priority - b.priority || a.idx - b.idx)
          .map(({ slot }) => ({ ...slot, colSpan: 12 }));
        return [
          {
            id:
              hardware === "android_xr_glasses"
                ? "s_1_android_xr_hud"
                : "s_1_glasses_hud",
            title:
              hardware === "android_xr_glasses"
                ? "Android XR Glimmer 主动视觉 HUD（按优先级排序）"
                : "Meta Display 主动视觉 HUD（按优先级排序）",
            role: "primary_workspace" as const,
            layoutType: "stack" as const,
            slots: sortedSlots,
          },
        ];
      })()
    : sections;

  const layoutPlan: LayoutPlanResult = {
    archetype,
    viewport: isOpticalHud ? "inline_card" : shell.defaultViewport,
    gridColumns: 12,
    sections: finalSections,
    designNotes: `${shell.shellName} · ${HARDWARE_SCENARIOS[hardware].shortLabel} · ${wire.intent.rationale}`,
    responsiveRules:
      hardware === "ai_glasses_rgb"
        ? [
            "Meta Ray-Ban Display 600×600 · 主动视觉全显：不限控件数、合并同类提升密度，按信息优先级与交互规范单列堆叠",
          ]
        : hardware === "android_xr_glasses"
          ? [
              "Android XR Jetpack Glimmer · 光学透视单列：黑底全透明、翡翠青轮廓焦点、目标间距≥8dp，主动视觉全显",
            ]
          : hardware === "pico_os_6"
            ? [
                "PICO OS 6 Cloud Crystal 40+ PPD：保持 12 栅格空间毛玻璃多栏，辅助明细支持停靠 360dp 侧附窗 Subwindow",
              ]
            : hardware === "smartphone"
              ? [
                  "iPhone 18 Pro 6.3\" ProMotion 竖屏：单手拇指单列堆叠，支持灵动岛 Live Activities 挂起",
                ]
              : ["移动端与窄屏自动折叠为 12 列单列堆叠"],
  };

  return TurboPlanResultSchema.parse({ intent, widgetPlan, layoutPlan });
}

const QUADRANT_COMPACT_TABLE = (
  ["Q1_TOOL", "Q2_WORKBENCH", "Q3_BRIEF", "Q4_CARD"] as QuadrantId[]
)
  .map((id) => {
    const s = QUADRANT_SHELLS[id];
    return `- \`${id}\`(${s.labelZh}): 建议${s.recommendedWidgetRange[0]}~${s.recommendedWidgetRange[1]}个控件 | archetype:${s.allowedArchetypes.join("/")}`;
  })
  .join("\n");

export function buildTurboPlanPrompt(
  userPrompt: string,
  hardware: HardwareScenarioId = "default",
  sharedFactAnchor?: SharedFactAnchor,
): PromptPair {
  const hwSpec = HARDWARE_SCENARIOS[hardware];
  const isOpticalHud = isOpticalHudHardware(hardware);
  const anchorBlock = formatFactAnchorForPrompt(sharedFactAnchor);
  const hardwareBudgetLine = isOpticalHud
    ? `- **${hwSpec.shortLabel} 主动视觉 HUD 核心法则（覆盖默认象限数量限制）**：
  1. **主动视觉全显，严禁默认用户会语音追问**（所有即时可行性判定、核心数值、风险阈值、时间窗口与关键结论必须直接视觉展示）。
  2. **先不限控件数量，再合并同类控件提升信息密度，全部展示出来**：多项指标合并进 1 个 \`kpi_metric_row\`/\`gauge_activity_ring\`；多个步进与开关合并进 1 个 \`stepper_toggle_group\`；次要明细收入 \`disclosure_sheet\`；绝不放无下游联动的冗余 Tab/Checkbox。
  3. **按信息优先级与交互规范单列排序**（\`layout.archetype:"single_column_flow"\`，所有 \`slots[].span:12\`，\`type:"stack"\`），**禁用** \`comparison_table\` / \`form_group\` / \`calendar_agenda\`。
  4. **传感器按需启用**：仅实景识物/OCR/位置导航任务才写 \`camera_vision\` / \`device_sensor\`，纯计算/知识任务 \`hw.sensors:[]\`。`
    : hardware === "pico_os_6"
      ? `- **PICO OS 6 Cloud Crystal 空间 MR 规范（40~45 PPD 宽画布）**：支持完整 12 栅格多栏工作台（如左 4/5 控参或副栏 + 右 7/8 主区，5~8 个高信息密度模块），完整支持对比表、地图与实拍 \`media_gallery\`；仅空间测量/实景叠加任务启用透视传感器，否则 \`hw.sensors:[]\`。`
      : hardware === "smartphone"
        ? `- **iPhone 18 Pro 竖屏硬约束**：控件总数控制在 **3~7 个高密度合并卡片**，单手竖屏友好、禁用 \`calendar_agenda\`；仅实景识图/测距/出行任务按需启用 48MP Visual Intelligence / LiDAR / GPS，纯计算或知识任务 \`hw.sensors:[]\`。`
        : `- 桌面 12 栅格高信息密度推荐：\`Q4_CARD\` 2~3 个、\`Q3_BRIEF\` 4~5 个、\`Q1_TOOL\` 4~6 个、\`Q2_WORKBENCH\` 5~7 个；\`hw.sensors:[]\`。`;

  return {
    system: `你是 AUI 硬件感知的极限 2 跳规划器（Turbo Wire 第 1 跳）：结合目标硬件特性，用最精简 JSON 一次产出五问象限、硬件适配、高信息密度控件与 12 栅格排布。

## 0. 目标硬件场景：${hwSpec.labelZh}（\`${hwSpec.id}\` · 对标：${hwSpec.benchmarkDevice}）
${hwSpec.phase1PromptGuidance}
- 排布规划约束：${hwSpec.planningPromptGuidance}

## 1. 2×2 象限（\`eff\`=交互操控密度，\`cnt\`=信息复杂度，阈值 5.5）
- \`eff\` 高(7~10)：必须有滑块/表单/筛选/多态试算；纯阅读/技术选型简报/概念问答/天气穿衣 \`eff\` 必须 ≤4！
- \`cnt\` 高(7~10)：多日行程/多维技术对比/长简报；单点计算/简短问答 \`cnt\` 必须 ≤5（光学眼镜按真实信息量打分，不刻意压低）！
- 面向负责人的方案选型简报（无参数滑块/试算需求）走 \`Q3_BRIEF\`（\`eff<=4, cnt>=7\`）；带多参数调节+多视图的工作台才走 \`Q2_WORKBENCH\`。
${QUADRANT_COMPACT_TABLE}
${hardwareBudgetLine}

## 2. 25 标准组件白名单
${formatCompactCatalogForPrompt()}

## 3. 全平台高密度 & 零死控件硬约束（100 分零告警）
1. ${isOpticalHud ? "光学眼镜不限控件数量，先完整覆盖全部必要信息、再合并同类控件提升密度、全部单列展示" : "控件总数严格遵循所选象限与目标硬件上限"}；\`widgets[].type\` 仅用白名单且避开当前硬件禁用组件；\`layout.archetype\` 必须合法。
2. **零冗余 & 零死控件（极重要！）**：
   - 每个交互控件（\`tab_switcher\` / \`segmented_toggle\` / \`filter_bar\` / \`parameter_slider\` / \`stepper_toggle_group\` / \`date_time_picker\`）**必须**有非空 \`writes\` 且必须被 ≥1 个展示控件 \`reads\` 消费！没有真实切换/筛选需求绝不强加多余 Tab 或装饰性 Checkbox！
   - 同类指标合并进 **1 个** \`kpi_metric_row\`；多步进/开关合并进 **1 个** \`stepper_toggle_group\`；涉及旅游景点、实拍、美食、商品视觉参考时主动放入 \`media_gallery\`（接入 Web 实景搜索图源）。
   - 若放了 \`checklist_panel\`，尽量配置状态键让下游 KPI/进度环联动勾选完成率。
3. 每个 \`widgets[].id\` 在 \`layout.sections[].slots[].w\` 恰好出现 1 次，并按五问优先级从上到下排序（标题→提醒/主结论→高频操控/主指标→核心视图→清单/明细→操作条）。
4. \`reads\`/\`writes\` 仅填 \`state[].k\`；无联动时 \`state:[]\`。
5. **每个 section 独占 12 列**：左 4 参 + 右 8 果放进同一个 \`type:"split"\` section；\`grid\` 每行 \`span\` 凑满 12（光学眼镜全部单列 \`span:12\`）。
6. \`span<=4\` 的 \`segmented_toggle\` 最多 3 项、每项 2~3 字。
7. **传感器按需申报**：仅任务确实需要物理感知时在 \`intent.acq\` / \`intent.hw.sensors\` 中启用摄像头/LiDAR/空间锚点，否则 \`hw.sensors:[]\`；所有文本 ≤22 字，无多余解释。`,
    user: `目标硬件：${hwSpec.labelZh}（${hwSpec.id}）${anchorBlock}\n用户需求：${userPrompt}\n请严格结合该硬件特性与高信息密度零冗余原则完成 Phase 1 推理，直接输出符合极简 Wire 结构的紧凑 JSON 对象。`,
  };
}
