import {
  getCanonicalWidgetPriority,
  getGlassesWidgetPriority,
  isOpticalHudHardware,
  type HardwareScenarioId,
} from "@/lib/catalog/hardware";
import type { WidgetType } from "@/lib/catalog/components";
import type { QuadrantId } from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import type { LayoutPlanResult, LayoutSlot } from "@/lib/schemas/layout";
import type { DataTrackPayload } from "@/lib/schemas/runtime";
import type { WidgetPlanResult, WidgetSpec } from "@/lib/schemas/widgets";

export type PriorityTier = "P1" | "P2" | "P3";

export interface WidgetPriorityMeta {
  widgetId: string;
  rank: number;
  tier: PriorityTier;
  score: number;
  reason: string;
}

const SECTION_ROLE_ORDER: Record<
  LayoutPlanResult["sections"][number]["role"],
  number
> = {
  header: 0,
  controls: 1,
  primary_workspace: 2,
  secondary_insights: 3,
  footer_actions: 4,
};

const QUADRANT_TYPE_PRIORITY: Record<
  QuadrantId,
  Partial<Record<WidgetType, number>>
> = {
  Q1_TOOL: {
    header_summary: 0,
    alert_callout: 1,
    kpi_metric_row: 2,
    gauge_activity_ring: 3,
    segmented_toggle: 4,
    stepper_toggle_group: 5,
    parameter_slider: 6,
    date_time_picker: 7,
    form_group: 8,
    tab_switcher: 9,
    filter_bar: 10,
    bar_line_chart: 11,
    donut_breakdown_chart: 12,
    comparison_table: 13,
    media_gallery: 14,
    item_card_grid: 15,
    timeline_schedule: 16,
    map_route_placeholder: 17,
    step_progress: 18,
    checklist_panel: 19,
    key_value_details: 20,
    disclosure_sheet: 21,
    markdown_brief: 22,
    calendar_agenda: 23,
    action_bar: 24,
  },
  Q2_WORKBENCH: {
    header_summary: 0,
    alert_callout: 1,
    kpi_metric_row: 2,
    gauge_activity_ring: 3,
    tab_switcher: 4,
    filter_bar: 5,
    segmented_toggle: 6,
    stepper_toggle_group: 7,
    parameter_slider: 8,
    date_time_picker: 9,
    timeline_schedule: 10,
    map_route_placeholder: 11,
    bar_line_chart: 12,
    comparison_table: 13,
    calendar_agenda: 14,
    media_gallery: 15,
    item_card_grid: 16,
    donut_breakdown_chart: 17,
    step_progress: 18,
    form_group: 19,
    checklist_panel: 20,
    key_value_details: 21,
    disclosure_sheet: 22,
    markdown_brief: 23,
    action_bar: 24,
  },
  Q3_BRIEF: {
    header_summary: 0,
    alert_callout: 1,
    kpi_metric_row: 2,
    markdown_brief: 3,
    comparison_table: 4,
    bar_line_chart: 5,
    donut_breakdown_chart: 6,
    gauge_activity_ring: 7,
    media_gallery: 8,
    item_card_grid: 9,
    segmented_toggle: 10,
    tab_switcher: 11,
    filter_bar: 12,
    timeline_schedule: 13,
    map_route_placeholder: 14,
    step_progress: 15,
    key_value_details: 16,
    disclosure_sheet: 17,
    checklist_panel: 18,
    parameter_slider: 19,
    stepper_toggle_group: 20,
    date_time_picker: 21,
    form_group: 22,
    calendar_agenda: 23,
    action_bar: 24,
  },
  Q4_CARD: {
    header_summary: 0,
    alert_callout: 1,
    kpi_metric_row: 2,
    gauge_activity_ring: 3,
    media_gallery: 4,
    key_value_details: 5,
    markdown_brief: 6,
    step_progress: 7,
    segmented_toggle: 8,
    stepper_toggle_group: 9,
    date_time_picker: 10,
    parameter_slider: 11,
    tab_switcher: 12,
    filter_bar: 13,
    checklist_panel: 14,
    disclosure_sheet: 15,
    item_card_grid: 16,
    timeline_schedule: 17,
    map_route_placeholder: 18,
    bar_line_chart: 19,
    donut_breakdown_chart: 20,
    comparison_table: 21,
    form_group: 22,
    calendar_agenda: 23,
    action_bar: 24,
  },
};

function priorityTierRank(priority: WidgetSpec["priority"]): number {
  if (priority === "primary") return 0;
  if (priority === "secondary") return 1;
  return 2;
}

export function getContextualWidgetPriorityScore(
  widget: WidgetSpec,
  quadrant: QuadrantId,
  hardware: HardwareScenarioId,
): number {
  if (widget.componentType === "header_summary") return -100;
  if (widget.componentType === "action_bar") return 999;

  if (isOpticalHudHardware(hardware)) {
    const base = getGlassesWidgetPriority(widget.componentType);
    return base * 10 + priorityTierRank(widget.priority) * 2;
  }

  const quadPriority =
    QUADRANT_TYPE_PRIORITY[quadrant]?.[widget.componentType] ??
    getCanonicalWidgetPriority(widget.componentType, hardware);

  // Alert / KPI anchors always stay at the very top of their section
  if (widget.componentType === "alert_callout") return 5;
  if (widget.componentType === "kpi_metric_row") return 10;

  return quadPriority * 10 + priorityTierRank(widget.priority) * 6;
}

/**
 * Splits a section's slots into horizontal 12-column rows so multi-column
 * pairings (e.g., 4+8, 7+5, 6+6, 4+4+4) stay intact when rows are reordered.
 */
function groupSlotsIntoRows(slots: LayoutSlot[]): LayoutSlot[][] {
  const rows: LayoutSlot[][] = [];
  let currentRow: LayoutSlot[] = [];
  let usedCols = 0;

  for (const slot of slots) {
    const span = Math.min(12, Math.max(1, slot.colSpan));
    if (currentRow.length > 0 && usedCols + span > 12) {
      rows.push(currentRow);
      currentRow = [];
      usedCols = 0;
    }
    currentRow.push(slot);
    usedCols += span;
    if (usedCols >= 12) {
      rows.push(currentRow);
      currentRow = [];
      usedCols = 0;
    }
  }
  if (currentRow.length > 0) {
    rows.push(currentRow);
  }
  return rows;
}

/**
 * Enforces deterministic information & widget priority ordering across ALL 5 hardware platforms:
 * - Optical HUD (`ai_glasses_rgb`, `android_xr_glasses`): strict single-column priority stack.
 * - Smartphone (`smartphone`): canonical section role order + single-column priority sort.
 * - Desktop (`default`) & PICO OS 6 (`pico_os_6`): canonical section role order (`header -> controls -> primary_workspace -> secondary_insights -> footer_actions`),
 *   hard invariants (`header_summary` pinned top, `action_bar` pinned bottom), and row-preserving vertical priority sorting so 12-col pairings never shatter.
 */
export function enforceUniversalPriorityLayout(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
): LayoutPlanResult {
  const hardware = intent.hardwareAdaptation?.hardware ?? "default";
  const quadrant = intent.quadrantAssessment.quadrant;
  const widgetMap = new Map(widgetPlan.widgets.map((w) => [w.id, w]));

  // 1. Optical HUDs: single flattened priority-sorted column
  if (isOpticalHudHardware(hardware)) {
    const allSlots = layoutPlan.sections.flatMap((s) => s.slots);
    const seen = new Set<string>();
    const uniqueSlots = allSlots.filter((s) => {
      if (!widgetMap.has(s.widgetId) || seen.has(s.widgetId)) return false;
      seen.add(s.widgetId);
      return true;
    });
    const sortedSlots = uniqueSlots
      .map((slot, idx) => {
        const w = widgetMap.get(slot.widgetId)!;
        return {
          slot,
          idx,
          score: getContextualWidgetPriorityScore(w, quadrant, hardware),
        };
      })
      .sort((a, b) => a.score - b.score || a.idx - b.idx)
      .map(({ slot }) => ({ ...slot, colSpan: 12 }));

    return {
      ...layoutPlan,
      archetype: "single_column_flow",
      viewport: "inline_card",
      sections: [
        {
          id:
            hardware === "android_xr_glasses"
              ? "s_1_android_xr_hud"
              : "s_1_glasses_hud",
          title:
            hardware === "android_xr_glasses"
              ? "Android XR Glimmer 主动视觉 HUD（按优先级排序）"
              : "Meta Display 主动视觉 HUD（按优先级排序）",
          role: "primary_workspace",
          layoutType: "stack",
          slots: sortedSlots,
        },
      ],
    };
  }

  // 2. Desktop / PICO OS 6 / Smartphone: enforce macro section role order + invariants + row-safe vertical sort
  let headerSummarySlot: LayoutSlot | null = null;
  const footerActionSlots: LayoutSlot[] = [];

  const cleanedSections = layoutPlan.sections
    .map((sec, origIdx) => {
      const remaining: LayoutSlot[] = [];
      for (const slot of sec.slots) {
        const w = widgetMap.get(slot.widgetId);
        if (!w) continue;
        // Pull misplaced header_summary (outside header section) to top
        if (
          w.componentType === "header_summary" &&
          sec.role !== "header" &&
          !headerSummarySlot
        ) {
          headerSummarySlot = { ...slot, colSpan: 12 };
          continue;
        }
        // Pull misplaced action_bar (outside footer_actions section) to bottom
        if (
          w.componentType === "action_bar" &&
          sec.role !== "footer_actions"
        ) {
          footerActionSlots.push({ ...slot, colSpan: 12 });
          continue;
        }
        remaining.push(slot);
      }
      return { sec, origIdx, remaining };
    })
    .filter((entry) => entry.remaining.length > 0);

  // Re-attach pulled header_summary at top of header section (or prepend a new header section)
  if (headerSummarySlot) {
    const existingHeader = cleanedSections.find((e) => e.sec.role === "header");
    if (existingHeader) {
      existingHeader.remaining = [headerSummarySlot, ...existingHeader.remaining];
    } else {
      cleanedSections.unshift({
        sec: {
          id: "sec_auto_header",
          title: "核心摘要",
          role: "header",
          layoutType: "stack",
          slots: [],
        },
        origIdx: -1,
        remaining: [headerSummarySlot],
      });
    }
  }

  // Re-attach pulled action_bar at bottom of footer_actions (or append new footer section)
  if (footerActionSlots.length > 0) {
    const existingFooter = cleanedSections.find(
      (e) => e.sec.role === "footer_actions",
    );
    if (existingFooter) {
      existingFooter.remaining = [
        ...existingFooter.remaining,
        ...footerActionSlots,
      ];
    } else {
      cleanedSections.push({
        sec: {
          id: "sec_auto_footer",
          title: "操作与导出",
          role: "footer_actions",
          layoutType: "stack",
          slots: [],
        },
        origIdx: 999,
        remaining: footerActionSlots,
      });
    }
  }

  // Sort sections canonically by role (`header -> controls -> primary_workspace -> secondary_insights -> footer_actions`)
  cleanedSections.sort((a, b) => {
    const ra = SECTION_ROLE_ORDER[a.sec.role] ?? 2;
    const rb = SECTION_ROLE_ORDER[b.sec.role] ?? 2;
    return ra - rb || a.origIdx - b.origIdx;
  });

  // Within each section, group slots into intact 12-col rows and sort rows vertically by best priority score
  const isSmartphone = hardware === "smartphone";
  const sortedSections = cleanedSections.map(({ sec, remaining }) => {
    const normalizedSlots = isSmartphone
      ? remaining.map((slot) => ({ ...slot, colSpan: 12 }))
      : remaining;
    const rows = groupSlotsIntoRows(normalizedSlots);
    const rankedRows = rows.map((row, rowIdx) => {
      const scores = row.map((slot) => {
        const w = widgetMap.get(slot.widgetId);
        return w
          ? getContextualWidgetPriorityScore(w, quadrant, hardware)
          : 500;
      });
      const bestScore = Math.min(...scores);
      return { row, rowIdx, bestScore };
    });

    rankedRows.sort((a, b) => a.bestScore - b.bestScore || a.rowIdx - b.rowIdx);

    return {
      ...sec,
      layoutType: isSmartphone ? ("stack" as const) : sec.layoutType,
      slots: rankedRows.flatMap((r) => r.row),
    };
  });

  return {
    ...layoutPlan,
    sections: sortedSections,
  };
}

/**
 * Computes human-readable P1 / P2 / P3 visual priority ranks for every placed widget,
 * surfaced in LiveUiRenderer, WireframeCanvas, and StageInspector.
 */
export function computeWidgetPriorityMap(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
): Record<string, WidgetPriorityMeta> {
  const hardware = intent.hardwareAdaptation?.hardware ?? "default";
  const quadrant = intent.quadrantAssessment.quadrant;
  const widgetMap = new Map(widgetPlan.widgets.map((w) => [w.id, w]));
  const result: Record<string, WidgetPriorityMeta> = {};

  let rank = 1;
  for (const sec of layoutPlan.sections) {
    for (const slot of sec.slots) {
      const w = widgetMap.get(slot.widgetId);
      if (!w || result[w.id]) continue;
      const score = getContextualWidgetPriorityScore(w, quadrant, hardware);

      let tier: PriorityTier = "P2";
      let reason = "主交互 / 核心视图";
      const isCorePrimaryView =
        sec.role === "primary_workspace" &&
        (w.componentType === "timeline_schedule" ||
          w.componentType === "comparison_table" ||
          w.componentType === "bar_line_chart" ||
          w.componentType === "donut_breakdown_chart" ||
          w.componentType === "map_route_placeholder" ||
          w.componentType === "calendar_agenda" ||
          w.componentType === "item_card_grid");

      if (
        w.componentType === "header_summary" ||
        w.componentType === "alert_callout" ||
        w.componentType === "kpi_metric_row" ||
        w.componentType === "gauge_activity_ring" ||
        (w.priority === "primary" && slot.emphasis === "hero")
      ) {
        tier = "P1";
        reason =
          w.componentType === "alert_callout"
            ? "关键风险 / 核心判定前置"
            : w.componentType === "kpi_metric_row" ||
                w.componentType === "gauge_activity_ring"
              ? "一眼直达量化指标"
              : w.componentType === "header_summary"
                ? "任务锚点与结论标题"
                : "主工作区 Hero 核心模块";
      } else if (
        w.componentType === "action_bar" ||
        w.componentType === "disclosure_sheet" ||
        sec.role === "footer_actions"
      ) {
        tier = "P3";
        reason =
          w.componentType === "action_bar"
            ? "底部快捷操作 / 导出"
            : "渐进披露明细（按需展开）";
      } else if (
        w.interactionRole === "input" ||
        w.interactionRole === "navigation" ||
        sec.role === "controls"
      ) {
        tier = "P2";
        reason = "核心决策控参 / 视图切换";
      } else if (isCorePrimaryView || w.priority !== "supporting") {
        tier = "P2";
        reason = "主工作区核心数据 / 对比视图";
      } else {
        tier = "P3";
        reason = "辅助说明 / 备查参考";
      }

      result[w.id] = {
        widgetId: w.id,
        rank,
        tier,
        score,
        reason,
      };
      rank += 1;
    }
  }

  return result;
}

function extractRequiredInfoTokens(intent: IntentResult): string[] {
  return intent.fiveQuestions.requiredInfo
    .flatMap((line) =>
      line
        .split(/[、，,/\s·：:（）()]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2),
    )
    .slice(0, 12);
}

function scoreTextAgainstRequiredInfo(
  text: string,
  requiredTokens: string[],
): number {
  let score = 0;
  for (let i = 0; i < requiredTokens.length; i += 1) {
    if (text.includes(requiredTokens[i])) {
      score += Math.max(1, 6 - Math.floor(i / 2));
    }
  }
  return score;
}

/**
 * Deterministically aligns intra-widget item ordering with Five-Questions `requiredInfo`
 * and tone urgency (`accent` / `warning` first in KPI rows, verdict pairs first in KV details,
 * action-critical items first in checklists) without disturbing well-ordered payloads.
 */
export function sortWidgetPayloadByPriority(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  dataTrack: DataTrackPayload,
): DataTrackPayload {
  const requiredTokens = extractRequiredInfoTokens(intent);
  const typeById = new Map(
    widgetPlan.widgets.map((w) => [w.id, w.componentType]),
  );

  const updatedWidgetData = dataTrack.widgetData.map((entry) => {
    const type = typeById.get(entry.widgetId);
    if (
      type !== "kpi_metric_row" &&
      type !== "key_value_details" &&
      type !== "checklist_panel"
    ) {
      return entry;
    }

    try {
      const parsed = JSON.parse(entry.payloadJson) as Record<string, unknown>;

      if (type === "kpi_metric_row" && Array.isArray(parsed.metrics)) {
        const metrics = parsed.metrics as Array<Record<string, unknown>>;
        if (metrics.length >= 2) {
          const firstTone = String(metrics[0]?.tone ?? "neutral");
          const hasPromotedTone = metrics.some(
            (m) => m?.tone === "accent" || m?.tone === "warning",
          );
          // Only re-order if the model placed a neutral item at index 0 ahead of an accent/warning headline metric
          if (hasPromotedTone && firstTone === "neutral") {
            const toneWeight = (tone: unknown): number => {
              if (tone === "accent") return 0;
              if (tone === "warning") return 1;
              if (tone === "positive") return 2;
              return 3;
            };
            const sorted = metrics
              .map((m, idx) => ({
                m,
                idx,
                tw: toneWeight(m?.tone),
                rel: scoreTextAgainstRequiredInfo(
                  `${m?.label ?? ""} ${m?.value ?? ""}`,
                  requiredTokens,
                ),
              }))
              .sort((a, b) => a.tw - b.tw || b.rel - a.rel || a.idx - b.idx)
              .map((x) => x.m);
            return {
              ...entry,
              payloadJson: JSON.stringify({ ...parsed, metrics: sorted }),
            };
          }
        }
      }

      if (type === "key_value_details" && Array.isArray(parsed.pairs)) {
        const pairs = parsed.pairs as Array<Record<string, unknown>>;
        if (pairs.length >= 3) {
          const lowPriorityRe = /^(来源|数据来源|备注|说明|口径|参考来源|免责)/;
          const highPriorityRe = /(核心|结论|推荐|建议|总|预算|带伞|风险|判定|最优)/;
          const sorted = pairs
            .map((p, idx) => {
              const label = String(p?.label ?? "");
              const value = String(p?.value ?? "");
              let tier = 1;
              if (lowPriorityRe.test(label)) tier = 2;
              else if (highPriorityRe.test(label)) tier = 0;
              const rel = scoreTextAgainstRequiredInfo(
                `${label} ${value}`,
                requiredTokens,
              );
              return { p, idx, tier, rel };
            })
            .sort((a, b) => a.tier - b.tier || b.rel - a.rel || a.idx - b.idx)
            .map((x) => x.p);
          return {
            ...entry,
            payloadJson: JSON.stringify({ ...parsed, pairs: sorted }),
          };
        }
      }

      if (type === "checklist_panel" && Array.isArray(parsed.items)) {
        const items = parsed.items as Array<Record<string, unknown>>;
        if (items.length >= 3) {
          const urgentRe = /(必带|必须|预约|预订|主料|核对|确认|证件|防晒|带伞|核心)/;
          const optionalRe = /(可选|备用|加项|备选|随缘)/;
          const sorted = items
            .map((it, idx) => {
              const label = String(it?.label ?? "");
              const tier = urgentRe.test(label)
                ? 0
                : optionalRe.test(label)
                  ? 2
                  : 1;
              return { it, idx, tier };
            })
            .sort((a, b) => a.tier - b.tier || a.idx - b.idx)
            .map((x) => x.it);
          return {
            ...entry,
            payloadJson: JSON.stringify({ ...parsed, items: sorted }),
          };
        }
      }
    } catch {
      return entry;
    }

    return entry;
  });

  return {
    ...dataTrack,
    widgetData: updatedWidgetData,
  };
}
