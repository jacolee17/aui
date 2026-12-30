import { z } from "zod";
import {
  WIDGET_CATALOG_MAP,
  WIDGET_TYPES,
  formatCompactCatalogForHardware,
  type WidgetType,
} from "@/lib/catalog/components";
import {
  HARDWARE_SCENARIOS,
  getDefaultHardwareAdaptation,
  isOpticalHudHardware,
  promptNeedsPhysicalSensor,
  type HardwareScenarioId,
} from "@/lib/catalog/hardware";
import {
  formatFactAnchorForPrompt,
  type SharedFactAnchor,
} from "@/lib/pipeline/fact-audit";
import { enforceUniversalPriorityLayout } from "@/lib/pipeline/priority-engine";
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

const PLACEHOLDER_LIST_ITEM_RE =
  /^(?:结合硬件的)?(?:下一步|关键信息|本硬件核心交互模态|交互模态|模态|步骤|行动|选项|项目)\s*\d+$/;
const PURE_DIGIT_OR_PUNCT_RE = /^[\d\s.,、:：;；\-–—•·*_/\\()（）【】[\]]+$/;

/**
 * Cleans short LLM text arrays (`nextActions`, `requiredInfo`, `hw.inputs`):
 * strips leading list ordinals ("1. " / "1、" / "• "), drops stray numbers ("1")
 * or echoed prompt placeholders ("下一步1"), and deduplicates while preserving order.
 */
export function sanitizeShortTextList(
  raw: unknown,
  fallback: string[] = [],
): string[] {
  const arr = Array.isArray(raw) ? raw : raw !== undefined && raw !== null ? [raw] : [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of arr) {
    if (typeof item === "number" || typeof item === "boolean") continue;
    const rawStr = typeof item === "string" ? item : String(item ?? "");
    const stripped = rawStr
      .trim()
      .replace(/^\s*(?:[•·\-–—*]|\d+\s*[.、)）:：])\s*/, "")
      .trim();
    if (!stripped) continue;
    if (PURE_DIGIT_OR_PUNCT_RE.test(stripped)) continue;
    if (PLACEHOLDER_LIST_ITEM_RE.test(stripped)) continue;
    if (stripped.length < 2) continue;
    if (seen.has(stripped)) continue;
    seen.add(stripped);
    cleaned.push(stripped);
  }
  return cleaned.length > 0 ? cleaned : fallback;
}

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
      .union([z.array(z.unknown()), z.string()])
      .transform((v) => sanitizeShortTextList(v, ["查看核心结论与关键指标"])),
    decisions: z
      .array(z.unknown())
      .default([])
      .transform((arr) => {
        const out: Array<{ k: string; q: string; range: string }> = [];
        for (const item of arr) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const rec = item as Record<string, unknown>;
          const k = String(rec.k ?? rec.key ?? "").trim();
          const q = String(rec.q ?? rec.question ?? "").trim();
          if (!k || !q) continue;
          const rawRange = rec.range;
          const range =
            typeof rawRange === "string"
              ? rawRange
              : Array.isArray(rawRange)
                ? rawRange.join("/")
                : rawRange !== undefined && rawRange !== null
                  ? String(rawRange)
                  : "可选";
          out.push({ k, q, range });
        }
        return out;
      }),
    requiredInfo: z
      .union([z.array(z.unknown()), z.string()])
      .transform((v) => sanitizeShortTextList(v, ["核心结论与实测数据"])),
    acq: z
      .array(z.unknown())
      .default([])
      .transform((arr) => {
        const chSchema = z.enum(ACQUISITION_CHANNELS).catch("llm_knowledge");
        const rtSchema = z.enum(COMPUTE_RUNTIMES).catch("none");
        const out: Array<{
          n: string;
          ch: (typeof ACQUISITION_CHANNELS)[number];
          rt: (typeof COMPUTE_RUNTIMES)[number];
          d: string;
        }> = [];
        for (const item of arr) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const rec = item as Record<string, unknown>;
          const n = String(rec.n ?? rec.infoName ?? "").trim();
          if (!n) continue;
          const d = String(rec.d ?? rec.detail ?? "").trim() || "按硬件与算力规则获取";
          out.push({
            n,
            ch: chSchema.parse(rec.ch ?? rec.channel),
            rt: rtSchema.parse(rec.rt ?? rec.runtime),
            d,
          });
        }
        return out;
      }),
    hw: z
      .object({
        inputs: z
          .union([z.array(z.unknown()), z.string()])
          .default([])
          .transform((v) => sanitizeShortTextList(v)),
        sensors: z
          .union([z.array(z.unknown()), z.string()])
          .default([])
          .transform((v) => sanitizeShortTextList(v)),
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
    "nextActions": ["结合本硬件的下一步动作(勿写纯数字或序号)", "另一条下一步动作"],
    "decisions": [{"k":"snake_key","q":"决策问题","range":"可选范围"}],
    "requiredInfo": ["关键决策信息", "支撑数据"],
    "acq": [{"n":"信息项","ch":"user_input|camera_vision|device_sensor|llm_knowledge|tool_or_api|compute","rt":"none|edge_vlm|browser_js|python_sandbox|external_api","d":"14字内获取方式"}],
    "hw": {"inputs":["本硬件核心交互模态","辅助输入模态"],"sensors":["传感器自动采集免手填项(桌面可空[])"],"constraint":"20字内显示约束","shift":"24字内硬件对打分/象限的影响"},
    "runtime": "browser_js|python_sandbox|static_json",
    "eff": "1-10数字(交互操控密度:纯阅读/问答/简报1~3,滑块/筛选/试算7~10)",
    "cnt": "1-10数字(按任务真实信息复杂度如实打分:单一短问答1~4,多对象横评/探店榜单/多日行程6~9,严禁因眼镜硬件人为压低)",
    "quadrant": "Q1_TOOL|Q2_WORKBENCH|Q3_BRIEF|Q4_CARD",
    "rationale": "16字内象限理由"
  },
  "state": [{"k":"camelKey","label":"中文名","t":"number|string|boolean|string_array","def":"默认值"}],
  "widgets": [{"id":"w_xxx","type":"catalog_type","title":"短标题","reads":["camelKey"],"writes":["camelKey"],"hint":"核心配置"}],
  "layout": {
    "archetype": "允许原型之一",
    "sections": [{"role":"header|controls|primary_workspace|secondary_insights","title":"区标题","type":"stack|grid|split|tabs","slots":[{"w":"w_xxx","span":12,"emp":"hero|normal|subtle"}]}]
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

  const baseLayoutPlan: LayoutPlanResult = {
    archetype,
    viewport: isOpticalHud ? "inline_card" : shell.defaultViewport,
    gridColumns: 12,
    sections,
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

  const layoutPlan = enforceUniversalPriorityLayout(
    intent,
    widgetPlan,
    baseLayoutPlan,
  );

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
  const anchorBlock = formatFactAnchorForPrompt(sharedFactAnchor, {
    includeWebImages: false,
  });
  const hwCompactRule =
    hardware === "ai_glasses_rgb"
      ? `- **Meta Ray-Ban Display 600×600 光学 HUD**：**主动视觉全显，严禁默认用户会语音追问**，必须完整覆盖与宽屏同等的核心决策信息（4~6 个高密度 P1/P2 单列模块）；虽禁用宽表 \`comparison_table\`，但探店/榜单/多对象对比须用 \`kpi_metric_row\` + \`item_card_grid\`（逐家列评分/人均/招牌/地址）+ \`alert_callout\`（营业/预约/避坑提示）+ 精简 \`segmented_toggle\`（\`media_gallery\` 仅当看图本身是 P1 主视觉时才用）；强制 \`archetype:"single_column_flow"\`、\`type:"stack"\`、全部 \`span:12\`；Neural Band 捏合/旋腕微调；仅眼前实物/地标任务启用 \`camera_vision\`/\`device_sensor\`，否则 \`hw.sensors:[]\`。`
      : hardware === "android_xr_glasses"
        ? `- **Android XR AI 眼镜（Jetpack Compose Glimmer · Jetpack Projected）**：**主动视觉全显，严禁默认用户会语音追问**，必须完整覆盖与宽屏同等的核心决策信息（4~6 个高密度 P1/P2 单列模块）；虽禁用宽表 \`comparison_table\`，但探店/榜单/多对象对比须用 \`kpi_metric_row\` + \`item_card_grid\`（逐家列评分/人均/招牌/地址）+ \`alert_callout\`（营业/预约/避坑提示）+ 精简切换（\`media_gallery\` 仅当看图本身是 P1 主视觉时才用）；黑底全透明、翡翠青轮廓焦点、强制 \`archetype:"single_column_flow"\`、\`type:"stack"\`、全部 \`span:12\`；传感器按需启用否则 \`hw.sensors:[]\`。`
        : hardware === "pico_os_6"
          ? `- **PICO OS 6 Cloud Crystal 空间 MR（40~45 PPD 宽画布）**：支持完整 12 栅格多栏工作台（4~7 个高密度 P1/P2 模块，探店/榜单/对比主动组合 KPI + 营业/避坑提醒(\`alert_callout\`) + 筛选 + 对比表 / 地图；\`media_gallery\` 仅当看图是 P1 主视觉时才规划），眼动注视捏合与键鼠无缝切换；仅空间测量/实景叠加启用透视传感器，否则 \`hw.sensors:[]\`。`
          : hardware === "smartphone"
            ? `- **iPhone 18 Pro 6.3" XDR 竖屏**：3~6 个高密度 P1/P2 合并卡片，单列拇指友好、支持灵动岛 Live Activity；探店/榜单/多对象推荐须与桌面同等信息完整度，主动组合 核心KPI + 营业/预约提醒(\`alert_callout\`) + 快捷筛选/切换 + 候选对比(\`comparison_table\`/\`item_card_grid\`)（\`media_gallery\` 仅当看图是 P1 主视觉时才规划）；仅实景识物/测距/导航按需启用 48MP Visual Intelligence / LiDAR（\`camera_vision\`/\`device_sensor\`），否则 \`hw.sensors:[]\`。`
            : `- **桌面 12 栅格宽画布**（4~7 个高密度 P1/P2 模块）：充分发挥 12 列多栏画布优势（\`Q4_CARD\` 2~4 个、\`Q3_BRIEF\`/\`Q1_TOOL\`/\`Q2_WORKBENCH\` 4~7 个）；探店/榜单/多对象对比/行程类主动组合 核心KPI + 营业/风险提醒(\`alert_callout\`) + 筛选/切换 + 对比表(\`comparison_table\`) / 地图（\`media_gallery\` 仅当看图/视觉选型本身是 P1 主视觉时才规划）；\`hw.sensors:[]\`。`;

  return {
    system: `你是 AUI 硬件感知的极限 2 跳规划器（Turbo Wire 第 1 跳）：一次用极简 JSON 产出五问象限、硬件适配、高密度 P1/P2 控件与 12 栅格排布。

## 0. 目标硬件：${hwSpec.labelZh}（\`${hwSpec.id}\` · ${hwSpec.benchmarkDevice}）
${hwCompactRule}

## 1. 2×2 象限（\`eff\`=交互操控密度，\`cnt\`=信息复杂度，阈值 5.5）
- 纯阅读/问答/天气穿衣 \`eff<=4\`；带筛选/排序/滑块/试算 \`eff>=6\`；多日行程/多店探店榜单/多维对比 \`cnt>=6\`（无论哪种硬件均按真实信息复杂度打分，绝不因眼镜而压低 \`cnt\`）；单点计算/简短问答 \`cnt<=5\`。
${QUADRANT_COMPACT_TABLE}

## 2. 本硬件可用 P1/P2 组件白名单（已剔除禁用与 P3 组件）
${formatCompactCatalogForHardware(hwSpec.avoidWidgets)}

## 3. 核心硬约束（100 分零告警）
1. **源头省略 P3 & 非 P1 图片控件不展示**：终端**只展示 P1（标题/判定告警/核心指标/进度环/主视觉 Hero）与 P2（核心控参/主数据视图/图表/地图/对比表/卡片/日程）**；**严禁规划 \`action_bar\`、\`disclosure_sheet\`、\`footer_actions\` 或无联动的凑数 \`supporting\` 卡片**；**图片控件 \`media_gallery\` 仅在「看图/视觉选型/打卡机位/外观风格」属于任务 P1 核心主视图（须 \`p:"primary"\` 且 \`emp:"hero"\`）时才规划**，若只是评分对比/行程/算账的 P2 附带配图则**不要规划 \`media_gallery\`**（系统会自动跳过非 P1 图集）；探店/榜单/出行务必规划 \`alert_callout\` 营业/预约/避坑提示。
2. **零死控件 & 零无效选项 & 零重复堆积**：交互控件（\`tab_switcher\`/\`segmented_toggle\`/\`filter_bar\`/\`parameter_slider\`/\`stepper_toggle_group\`/\`date_time_picker\`）必须有非空 \`writes\` 且被 ≥1 个展示控件 \`reads\` 消费，且**每个选项都必须真正改变对应面板的数据/视图（绝不生成无实际作用的装饰性 Toggle、单维度硬凑的开关或无数据可筛的选项；若某维度静态无需切换则不要放 Toggle）**；**对比表与对象卡片二选一**（桌面/PICO/手机优先 \`comparison_table\`，光学眼镜用 \`item_card_grid\`），**筛选栏与分段切换二选一**，严禁同屏堆叠两张重复榜单或两个重复筛选器；**精确绑定 \`reads\` 作用域**：只给真正随该控参改变数据的控件写 \`reads\`；同类 KPI 合并进 1 个 \`kpi_metric_row\`。
3. **100% 落位 & 12 栅格**：每个 \`widgets[].id\` 在 \`layout.sections[].slots[].w\` 恰好出现 1 次并按 \`P1 → P2\` 排序；\`reads\`/\`writes\` 仅填 \`state[].k\`；\`split\`/\`grid\` 每行 \`span\` 凑满 12（光学眼镜全部 \`span:12\`）；\`span<=4\` 的 \`segmented_toggle\` ≤3 项且每项 2~3 字。
4. 所有文本 ≤20 字，极致精简输出 Token。`,
    user: `目标硬件：${hwSpec.labelZh}（${hwSpec.id}）${anchorBlock}\n用户需求：${userPrompt}\n仅规划需展示的 P1/P2 高密度控件（非 P1 勿规划 \`media_gallery\`，跨端保持同等完整信息维度），直接输出紧凑合法的 Wire JSON。`,
  };
}
