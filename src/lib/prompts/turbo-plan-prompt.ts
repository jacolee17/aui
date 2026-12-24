import { z } from "zod";
import {
  WIDGET_CATALOG_MAP,
  WIDGET_TYPES,
  formatCompactCatalogForPrompt,
  type WidgetType,
} from "@/lib/catalog/components";
import {
  QUADRANT_IDS,
  QUADRANT_SHELLS,
  resolveQuadrantFromScores,
  type QuadrantId,
} from "@/lib/catalog/quadrants";
import {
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
 * Ultra-compact wire schema for 2-hop turbo execution (~450 output tokens vs ~2,300 tokens).
 * Deterministic hydration expands this losslessly into canonical IntentResult + WidgetPlanResult + LayoutPlanResult.
 */
export const TurboWireSchema = z.object({
  intent: z.object({
    uiNeeded: z.boolean().default(true),
    primaryIntent: z.enum(PRIMARY_INTENTS).catch("calculate_simulate"),
    taskDomain: z.string().min(1),
    taskTitle: z.string().min(1),
    coreProblem: z.string().min(1),
    nextActions: z.array(z.string().min(1)).min(1),
    decisions: z
      .array(
        z.object({
          k: z.string().min(1),
          q: z.string().min(1),
          range: z.union([z.string(), z.number(), z.array(z.unknown())]).transform((v) =>
            typeof v === "string" ? v : Array.isArray(v) ? v.join("/") : String(v),
          ),
        }),
      )
      .default([]),
    requiredInfo: z.array(z.string().min(1)).min(1),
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
    "nextActions": ["下一步1", "下一步2"],
    "decisions": [{"k":"snake_key","q":"决策问题","range":"可选范围"}],
    "requiredInfo": ["关键信息1", "关键信息2"],
    "runtime": "browser_js|python_sandbox|static_json",
    "eff": "1-10数字(交互操控密度:纯阅读/问答/简报1~3,滑块/筛选/试算7~10)",
    "cnt": "1-10数字(信息复杂度:简短问答/单点计算1~4,多日行程/深度对比/简报7~10)",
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

export function hydrateTurboWire(wire: TurboWirePayload): TurboPlanResult {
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
      acquisitionPlan: wire.intent.requiredInfo.slice(0, 3).map((info, idx) => ({
        infoName: info,
        channel:
          idx === 0 && runtime !== "static_json"
            ? "compute"
            : wire.intent.decisions.length > 0 && idx === 1
              ? "user_input"
              : "llm_knowledge",
        runtime:
          idx === 0 && runtime !== "static_json" ? runtime : "none",
        detail:
          idx === 0 && runtime !== "static_json"
            ? `由 ${runtime} 实时计算输出`
            : "结构化领域知识或用户输入汇总",
      })),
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
    summary: `${shell.shellName}，编排 ${widgets.length} 个标准控件完成${wire.intent.taskTitle}。`,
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
      `按 ${quadrant} 预算克制在 ${widgets.length} 个控件内，避免多余表单与装饰。`,
    ],
  };

  // Validate archetype against quadrant shell
  const archetype = shell.allowedArchetypes.includes(wire.layout.archetype)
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
          colSpan: slot.span,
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
        layoutType: sec.type,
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
    viewport: shell.defaultViewport,
    gridColumns: 12,
    sections,
    designNotes: `${shell.shellName} · ${wire.intent.rationale}`,
    responsiveRules: ["移动端与窄屏自动折叠为 12 列单列堆叠"],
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

export function buildTurboPlanPrompt(userPrompt: string): PromptPair {
  return {
    system: `你是 AUI 极限 2 跳规划器（Turbo Wire 第 1 跳）：用最精简 JSON 一次产出五问象限、控件与 12 栅格排布。

## 1. 2×2 象限（\`eff\`=交互操控密度，\`cnt\`=信息复杂度，阈值 5.5）
- \`eff\` 高(7~10)：必须有滑块/表单/筛选/多态试算；纯阅读/技术选型简报/概念问答/天气穿衣 \`eff\` 必须 ≤4！
- \`cnt\` 高(7~10)：多日行程/多维技术对比/长简报；单点计算/简短问答 \`cnt\` 必须 ≤4！
- 面向负责人的方案选型简报（无参数滑块/试算需求）走 \`Q3_BRIEF\`（\`eff<=4, cnt>=7\`）；带多参数调节+多视图的工作台才走 \`Q2_WORKBENCH\`。
${QUADRANT_COMPACT_TABLE}
- 为压低端到端延迟，推荐精简高信噪比控件数：\`Q4_CARD\` 2~3 个、\`Q3_BRIEF\` 4~5 个、\`Q1_TOOL\` 4~6 个、\`Q2_WORKBENCH\` 5~7 个。

## 2. 20 标准组件白名单
${formatCompactCatalogForPrompt()}

## 3. 硬约束（100 分零告警）
1. 控件总数严格在所选象限范围内；\`widgets[].type\` 仅用白名单；\`layout.archetype\` 必须属于该象限。
2. 每个 \`widgets[].id\` 在 \`layout.sections[].slots[].w\` 恰好出现 1 次。
3. \`reads\`/\`writes\` 仅填 \`state[].k\`；无联动时 \`state:[]\`。
4. **每个 section 独占 12 列**：左 4 参 + 右 8 果放进同一个 \`type:"split"\` section；\`grid\` 每行 \`span\` 凑满 12。
5. \`span<=4\` 的 \`segmented_toggle\` 最多 3 项、每项 2~3 字。
6. 严守紧凑 JSON 字段，所有文本 ≤16 字，无多余解释。`,
    user: `用户需求：${userPrompt}\n请直接输出符合极简 Wire 结构的紧凑 JSON 对象。`,
  };
}
