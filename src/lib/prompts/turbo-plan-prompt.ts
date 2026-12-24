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
  type HardwareScenarioId,
} from "@/lib/catalog/hardware";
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
): TurboPlanResult {
  const hwDefaults = getDefaultHardwareAdaptation(hardware);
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
          if (hardware === "ai_glasses_rgb" && idx === 0) {
            return {
              infoName: info,
              channel: "camera_vision" as const,
              runtime: "edge_vlm" as const,
              detail: "第一视角 RGB 镜头实时识图/估重/OCR",
            };
          }
          if (hardware === "smartphone" && idx === 0 && runtime === "static_json") {
            return {
              infoName: info,
              channel: "device_sensor" as const,
              runtime: "none" as const,
              detail: "结合定位/拍照快速采集",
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

  // Validate archetype against quadrant shell (AI Glasses HUD always uses single_column_flow)
  const archetype =
    hardware === "ai_glasses_rgb"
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
          colSpan: hardware === "ai_glasses_rgb" ? 12 : slot.span,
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
        layoutType: hardware === "ai_glasses_rgb" ? "stack" : sec.type,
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

  const layoutPlan: LayoutPlanResult = {
    archetype,
    viewport: hardware === "ai_glasses_rgb" ? "inline_card" : shell.defaultViewport,
    gridColumns: 12,
    sections,
    designNotes: `${shell.shellName} · ${HARDWARE_SCENARIOS[hardware].shortLabel} · ${wire.intent.rationale}`,
    responsiveRules:
      hardware === "ai_glasses_rgb"
        ? ["Meta Ray-Ban Display 单目 600×600 · 20° HUD：单栏高对比轻卡，Neural Band 肌电微手势与 6 麦语音免手操作"]
        : hardware === "smartphone"
          ? ["iPhone 18 Pro 6.3\" ProMotion 竖屏：单手拇指单列堆叠，支持灵动岛 Live Activities 挂起"]
          : ["移动端与窄屏自动折叠为 12 列单列堆叠"],
  };

  return TurboPlanResultSchema.parse({ intent, widgetPlan, layoutPlan });
}

const QUADRANT_COMPACT_TABLE = (
  ["Q1_TOOL", "Q2_WORKBENCH", "Q3_BRIEF", "Q4_CARD"] as QuadrantId[]
)
  .map((id) => {
    const s = QUADRANT_SHELLS[id];
    return `- \`${id}\`(${s.labelZh}): 严控${s.recommendedWidgetRange[0]}~${s.recommendedWidgetRange[1]}个控件 | archetype:${s.allowedArchetypes.join("/")}`;
  })
  .join("\n");

export function buildTurboPlanPrompt(
  userPrompt: string,
  hardware: HardwareScenarioId = "default",
): PromptPair {
  const hwSpec = HARDWARE_SCENARIOS[hardware];
  const hardwareBudgetLine =
    hardware === "ai_glasses_rgb"
      ? `- **Meta Ray-Ban Display 单目 HUD 硬约束**：控件总数**严控 2~4 个**（纯展示无切换选 \`Q4_CARD\` 且限 **2~3 个**控件；若带 1 个 Neural Band 快捷切换 \`segmented_toggle\` 且 3~4 个控件请给 \`eff:6, cnt:3\` 走极简 \`Q1_TOOL\`），\`layout.archetype\` 填 \`"single_column_flow"\`，所有 \`slots[].span\` 填 \`12\`（\`type:"stack"\`）；**严禁使用** \`comparison_table\` / \`form_group\` / \`calendar_agenda\`；\`intent.acq\` 必须体现 12MP RGB 镜头的 \`ch:"camera_vision"\` + \`rt:"edge_vlm"\` 视觉感知替代手填！`
      : hardware === "smartphone"
        ? `- **iPhone 18 Pro 竖屏硬约束**：控件总数控制在 **3~6 个**，适配 6.3\" ProMotion 单手竖屏与灵动岛实时活动，禁用 \`calendar_agenda\`，优先滑块/短胶囊切换/卡片列表/勾选清单；\`intent.acq\` 涉及实物/营养表/远近价签用 48MP Visual Intelligence（\`camera_vision\`+\`edge_vlm\`），涉及测距/体积/位置用 LiDAR 或双频 GPS（\`device_sensor\`）。`
        : `- 为压低端到端延迟，推荐精简高信噪比控件数：\`Q4_CARD\` 2~3 个、\`Q3_BRIEF\` 4~5 个、\`Q1_TOOL\` 4~6 个、\`Q2_WORKBENCH\` 5~7 个。`;

  return {
    system: `你是 AUI 硬件感知的极限 2 跳规划器（Turbo Wire 第 1 跳）：结合目标硬件特性，用最精简 JSON 一次产出五问象限、硬件适配、控件与 12 栅格排布。

## 0. 目标硬件场景：${hwSpec.labelZh}（\`${hwSpec.id}\` · 对标：${hwSpec.benchmarkDevice}）
${hwSpec.phase1PromptGuidance}
- 排布规划约束：${hwSpec.planningPromptGuidance}

## 1. 2×2 象限（\`eff\`=交互操控密度，\`cnt\`=信息复杂度，阈值 5.5）
- \`eff\` 高(7~10)：必须有滑块/表单/筛选/多态试算；纯阅读/技术选型简报/概念问答/天气穿衣 \`eff\` 必须 ≤4！
- \`cnt\` 高(7~10)：多日行程/多维技术对比/长简报；单点计算/简短问答/AI 眼镜 HUD \`cnt\` 必须 ≤5！
- 面向负责人的方案选型简报（无参数滑块/试算需求）走 \`Q3_BRIEF\`（\`eff<=4, cnt>=7\`）；带多参数调节+多视图的工作台才走 \`Q2_WORKBENCH\`。
${QUADRANT_COMPACT_TABLE}
${hardwareBudgetLine}

## 2. 25 标准组件白名单
${formatCompactCatalogForPrompt()}

## 3. 硬约束（100 分零告警）
1. 控件总数严格遵循所选象限与目标硬件上限；\`widgets[].type\` 仅用白名单且避开当前硬件禁用组件；\`layout.archetype\` 必须合法。
2. 每个 \`widgets[].id\` 在 \`layout.sections[].slots[].w\` 恰好出现 1 次。
3. \`reads\`/\`writes\` 仅填 \`state[].k\`；无联动时 \`state:[]\`。
4. **每个 section 独占 12 列**：左 4 参 + 右 8 果放进同一个 \`type:"split"\` section；\`grid\` 每行 \`span\` 凑满 12（AI 眼镜全部单列 \`span:12\`）。
5. \`span<=4\` 的 \`segmented_toggle\` 最多 3 项、每项 2~3 字。
6. 必填 \`intent.acq\`（2~3 条，含真实传感器/视觉/算力分工）与 \`intent.hw\`（结合本任务填写 \`inputs\` / \`sensors\` / \`constraint\` / \`shift\`），所有文本 ≤20 字，无多余解释。`,
    user: `目标硬件：${hwSpec.labelZh}（${hwSpec.id}）\n用户需求：${userPrompt}\n请严格结合该硬件特性完成 Phase 1 推理，直接输出符合极简 Wire 结构的紧凑 JSON 对象。`,
  };
}
