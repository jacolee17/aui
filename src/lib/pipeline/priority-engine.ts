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
  componentType?: WidgetType;
  rank: number;
  tier: PriorityTier;
  score: number;
  reason: string;
  /** True when hidden from the Live UI canvas by priority policy (P3, or non-P1 media_gallery) */
  hiddenByPolicy?: boolean;
  /** Human-readable explanation when hiddenByPolicy is true */
  hiddenReason?: string;
  /** True when an interactive control is promoted to P1 because its writesState directly drives ≥1 P1 display widget */
  isP1ControlDriver?: boolean;
  /** IDs of P1 display widgets directly driven by this control */
  drivesP1WidgetIds?: string[];
  /** IDs of ALL non-header display widgets directly driven by this control (for HIG proximity & docking) */
  drivesWidgetIds?: string[];
}

/**
 * Priority visibility policy shared by upstream pruning and Live UI rendering:
 * - P3 widgets are never displayed on canvas.
 * - Image widget (`media_gallery`) is ONLY displayed when classified as P1
 *   (`priority === "primary" && emphasis === "hero"`). Non-P1 `media_gallery` is pruned/hidden.
 */
export function isWidgetHiddenByPriorityPolicy(
  componentType: WidgetType | undefined,
  tier: PriorityTier | undefined,
): boolean {
  if (!tier) return false;
  if (tier === "P3") return true;
  if (componentType === "media_gallery" && tier !== "P1") return true;
  return false;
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
  isP1ControlDriver = false,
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

  // Alert / P1-driving control / KPI anchors stay at the top of their section:
  // Desktop/PICO/Smartphone place a P1 driver control (score 8) right above the P1 KPI (10) it controls
  if (widget.componentType === "alert_callout") return 5;
  if (isP1ControlDriver) return 8;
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

const TIER_SORT_ORDER: Record<PriorityTier, number> = {
  P1: 0,
  P2: 1,
  P3: 2,
};

const P1_DRIVER_CONTROL_TYPES = new Set<WidgetType>([
  "segmented_toggle",
  "tab_switcher",
  "filter_bar",
  "parameter_slider",
  "stepper_toggle_group",
  "date_time_picker",
  "form_group",
]);

/**
 * Identifies interactive controls whose `writesState` directly drives ≥1 P1 display
 * widget (`alert_callout`, `kpi_metric_row`, `gauge_activity_ring`, or `primary+hero` display).
 * Excludes `header_summary` so cosmetic subtitle tags never falsely promote local switches.
 */
export function computeP1ControlDriverMap(
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
): Map<string, string[]> {
  const widgetMap = new Map(widgetPlan.widgets.map((w) => [w.id, w]));
  const p1ReadersByStateKey = new Map<string, Set<string>>();

  for (const sec of layoutPlan.sections) {
    for (const slot of sec.slots) {
      const w = widgetMap.get(slot.widgetId);
      if (
        !w ||
        w.componentType === "header_summary" ||
        w.interactionRole !== "display"
      ) {
        continue;
      }
      const base = classifyWidgetPriorityTier(w, sec.role, slot.emphasis);
      if (base.tier !== "P1") continue;
      for (const key of w.readsState) {
        if (!p1ReadersByStateKey.has(key)) {
          p1ReadersByStateKey.set(key, new Set());
        }
        p1ReadersByStateKey.get(key)!.add(w.id);
      }
    }
  }

  const driverMap = new Map<string, string[]>();
  if (p1ReadersByStateKey.size === 0) return driverMap;

  for (const w of widgetPlan.widgets) {
    if (
      !P1_DRIVER_CONTROL_TYPES.has(w.componentType) ||
      w.writesState.length === 0
    ) {
      continue;
    }
    const driven = new Set<string>();
    for (const key of w.writesState) {
      const readers = p1ReadersByStateKey.get(key);
      if (!readers) continue;
      for (const readerId of readers) {
        if (readerId !== w.id) driven.add(readerId);
      }
    }
    if (driven.size > 0) {
      driverMap.set(w.id, Array.from(driven));
    }
  }

  return driverMap;
}

/**
 * Maps every interactive control widget (`segmented_toggle`, `tab_switcher`, `filter_bar`,
 * `stepper_toggle_group`, `parameter_slider`, `date_time_picker`, `form_group`) to ALL
 * non-header display widgets whose `readsState` overlaps the control's `writesState`.
 * Used for Apple HIG Control-to-Target Proximity ordering and Docked Segmented Controls.
 */
export function computeControlTargetMap(
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
): Map<string, string[]> {
  const widgetMap = new Map(widgetPlan.widgets.map((w) => [w.id, w]));
  const readersByStateKey = new Map<string, string[]>();

  // Preserve visual section/slot reading order when recording driven targets
  for (const sec of layoutPlan.sections) {
    for (const slot of sec.slots) {
      const w = widgetMap.get(slot.widgetId);
      if (
        !w ||
        w.componentType === "header_summary" ||
        w.interactionRole !== "display"
      ) {
        continue;
      }
      for (const key of w.readsState) {
        const list = readersByStateKey.get(key) ?? [];
        if (!list.includes(w.id)) {
          list.push(w.id);
          readersByStateKey.set(key, list);
        }
      }
    }
  }

  const targetMap = new Map<string, string[]>();
  for (const w of widgetPlan.widgets) {
    if (
      !P1_DRIVER_CONTROL_TYPES.has(w.componentType) ||
      w.writesState.length === 0
    ) {
      continue;
    }
    const driven: string[] = [];
    for (const key of w.writesState) {
      const readers = readersByStateKey.get(key);
      if (!readers) continue;
      for (const readerId of readers) {
        if (readerId !== w.id && !driven.includes(readerId)) {
          driven.push(readerId);
        }
      }
    }
    if (driven.length > 0) {
      targetMap.set(w.id, driven);
    }
  }

  return targetMap;
}

/**
 * Apple HIG Proximity Ordering (Segmented Controls / Toggles / Scope Bars):
 * Within each contiguous same-tier band (preserving strict P1 -> P2 -> P3 monotonicity),
 * anchors any single-widget control immediately ABOVE the first display widget it drives
 * in that band, so a toggle/filter never appears below or separated from its target view.
 */
function applyControlTargetProximityOrder<T>(
  items: T[],
  getWidgetIds: (item: T) => string[],
  getTier: (item: T) => PriorityTier,
  widgetMap: Map<string, WidgetSpec>,
  controlTargetMap: Map<string, string[]>,
  options?: { preserveP1BandOrder?: boolean },
): T[] {
  if (items.length <= 1) return items;

  // Partition into contiguous same-tier bands so P1 -> P2 -> P3 order can never break
  const bands: Array<{ tier: PriorityTier; entries: T[] }> = [];
  for (const item of items) {
    const tier = getTier(item);
    const last = bands[bands.length - 1];
    if (last && last.tier === tier) {
      last.entries.push(item);
    } else {
      bands.push({ tier, entries: [item] });
    }
  }

  const result: T[] = [];
  for (const band of bands) {
    if (
      band.entries.length <= 1 ||
      (options?.preserveP1BandOrder && band.tier === "P1")
    ) {
      result.push(...band.entries);
      continue;
    }

    const widgetIdsInBand = new Set<string>();
    for (const entry of band.entries) {
      for (const id of getWidgetIds(entry)) widgetIdsInBand.add(id);
    }

    // Identify single-widget control items whose driven targets live inside this same band
    const movableControls: Array<{
      entry: T;
      controlId: string;
      inBandTargetIds: Set<string>;
    }> = [];
    const baseEntries: T[] = [];

    for (const entry of band.entries) {
      const ids = getWidgetIds(entry);
      if (ids.length === 1) {
        const w = widgetMap.get(ids[0]);
        const targets = w ? controlTargetMap.get(w.id) : undefined;
        if (w && P1_DRIVER_CONTROL_TYPES.has(w.componentType) && targets) {
          const inBandTargets = targets.filter((tid) => widgetIdsInBand.has(tid));
          if (inBandTargets.length > 0) {
            movableControls.push({
              entry,
              controlId: w.id,
              inBandTargetIds: new Set(inBandTargets),
            });
            continue;
          }
        }
      }
      baseEntries.push(entry);
    }

    if (movableControls.length === 0) {
      result.push(...band.entries);
      continue;
    }

    // Re-insert each movable control immediately BEFORE the first base entry containing any of its targets
    const placedControls = new Set<string>();
    const orderedBand: T[] = [];
    for (const baseEntry of baseEntries) {
      const baseIds = getWidgetIds(baseEntry);
      for (const ctrl of movableControls) {
        if (placedControls.has(ctrl.controlId)) continue;
        if (baseIds.some((id) => ctrl.inBandTargetIds.has(id))) {
          orderedBand.push(ctrl.entry);
          placedControls.add(ctrl.controlId);
        }
      }
      orderedBand.push(baseEntry);
    }
    // Append any unplaced control safely (defensive fallback)
    for (const ctrl of movableControls) {
      if (!placedControls.has(ctrl.controlId)) {
        orderedBand.push(ctrl.entry);
      }
    }

    result.push(...orderedBand);
  }

  return result;
}

/**
 * Single source of truth for P1 / P2 / P3 priority tier classification,
 * shared by BOTH `enforceUniversalPriorityLayout` (sort order) and `computeWidgetPriorityMap` (UI badges)
 * so P3 can NEVER sort ahead of P2, and P2 can NEVER sort ahead of P1.
 * When `p1DrivenIds` is non-empty for an interactive control, it is promoted to P1 (`P1 · 控参`).
 */
export function classifyWidgetPriorityTier(
  widget: WidgetSpec,
  sectionRole: LayoutPlanResult["sections"][number]["role"],
  slotEmphasis: LayoutSlot["emphasis"] = "normal",
  p1DrivenIds?: readonly string[],
): { tier: PriorityTier; reason: string; isP1ControlDriver?: boolean } {
  if (
    widget.componentType === "header_summary" ||
    widget.componentType === "alert_callout" ||
    widget.componentType === "kpi_metric_row" ||
    widget.componentType === "gauge_activity_ring" ||
    (widget.priority === "primary" && slotEmphasis === "hero")
  ) {
    return {
      tier: "P1",
      reason:
        widget.componentType === "alert_callout"
          ? "关键风险 / 核心判定前置"
          : widget.componentType === "kpi_metric_row" ||
              widget.componentType === "gauge_activity_ring"
            ? "一眼直达量化指标"
            : widget.componentType === "header_summary"
              ? "任务锚点与结论标题"
              : "主工作区 Hero 核心模块",
    };
  }

  // Dependency-aware P1 control promotion: a switch/slider/tab whose writesState directly
  // drives ≥1 P1 core display module inherits P1 priority (`P1 · 控参`)
  if (
    P1_DRIVER_CONTROL_TYPES.has(widget.componentType) &&
    p1DrivenIds &&
    p1DrivenIds.length > 0
  ) {
    return {
      tier: "P1",
      isP1ControlDriver: true,
      reason: "直接控制 P1 核心指标 / 判定",
    };
  }

  if (
    widget.componentType === "action_bar" ||
    widget.componentType === "disclosure_sheet" ||
    sectionRole === "footer_actions"
  ) {
    return {
      tier: "P3",
      reason:
        widget.componentType === "action_bar"
          ? "底部快捷操作 / 导出"
          : "渐进披露明细（按需展开）",
    };
  }

  // Supporting passive checklist in secondary_insights is P3; primary_workspace or reactive checklists are P2
  if (
    widget.componentType === "checklist_panel" &&
    widget.priority === "supporting" &&
    sectionRole === "secondary_insights" &&
    widget.writesState.length === 0 &&
    widget.readsState.length === 0
  ) {
    return {
      tier: "P3",
      reason: "辅助备查清单（低优先级）",
    };
  }

  if (
    widget.interactionRole === "input" ||
    widget.interactionRole === "navigation" ||
    sectionRole === "controls"
  ) {
    return {
      tier: "P2",
      reason: "核心决策控参 / 视图切换",
    };
  }

  const isCoreVisualOrDataView =
    widget.componentType === "timeline_schedule" ||
    widget.componentType === "comparison_table" ||
    widget.componentType === "bar_line_chart" ||
    widget.componentType === "donut_breakdown_chart" ||
    widget.componentType === "map_route_placeholder" ||
    widget.componentType === "calendar_agenda" ||
    widget.componentType === "item_card_grid" ||
    widget.componentType === "media_gallery";

  const isReactiveOrPrimaryChecklist =
    widget.componentType === "checklist_panel" &&
    (sectionRole === "primary_workspace" ||
      widget.readsState.length > 0 ||
      widget.writesState.length > 0);

  if (
    isCoreVisualOrDataView ||
    isReactiveOrPrimaryChecklist ||
    widget.priority !== "supporting"
  ) {
    return {
      tier: "P2",
      reason:
        widget.componentType === "media_gallery"
          ? "实景视觉参考视图"
          : isReactiveOrPrimaryChecklist
            ? "主区 / 联动执行清单"
            : "主工作区核心数据 / 对比视图",
    };
  }

  return {
    tier: "P3",
    reason: "辅助说明 / 备查参考",
  };
}

/**
 * Enforces deterministic information & widget priority ordering across ALL 5 hardware platforms:
 * - Dependency-aware P1 promotion: controls directly driving ≥1 P1 display widget inherit P1 (`P1 · 控参`).
 * - Strict tier monotonicity: P1 always precedes P2, and P2 always precedes P3.
 * - Optical HUD (`ai_glasses_rgb`, `android_xr_glasses`): Glance-first single-column stack
 *   (`header` -> P1 alert/KPI -> P1 control driver -> P2 views).
 * - Smartphone (`smartphone`), Desktop (`default`), PICO OS 6 (`pico_os_6`):
 *   canonical section order (`header -> controls -> primary_workspace -> secondary_insights -> footer_actions`);
 *   promoted P1 controls sit above/beside P1 KPIs, while independent P1 alerts/KPIs are lifted above
 *   P2-only `controls` sections so P2 never precedes P1.
 */
export function enforceUniversalPriorityLayout(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
): LayoutPlanResult {
  const hardware = intent.hardwareAdaptation?.hardware ?? "default";
  const quadrant = intent.quadrantAssessment.quadrant;
  const widgetMap = new Map(widgetPlan.widgets.map((w) => [w.id, w]));
  const p1DriverMap = computeP1ControlDriverMap(widgetPlan, layoutPlan);
  const controlTargetMap = computeControlTargetMap(widgetPlan, layoutPlan);

  // 1. Optical HUDs: Glance-first strictly tier-monotonic priority-sorted single column
  //    (header -> P1 verdict/KPI/ring -> promoted P1 control driver -> P2 [control-above-target] -> P3)
  if (isOpticalHudHardware(hardware)) {
    const allSlots = layoutPlan.sections.flatMap((s) =>
      s.slots.map((slot) => ({ slot, role: s.role })),
    );
    const seen = new Set<string>();
    const uniqueSlots = allSlots.filter(({ slot }) => {
      if (!widgetMap.has(slot.widgetId) || seen.has(slot.widgetId)) return false;
      seen.add(slot.widgetId);
      return true;
    });
    const rankedHudSlots = uniqueSlots
      .map(({ slot, role }, idx) => {
        const w = widgetMap.get(slot.widgetId)!;
        const drivenP1 = p1DriverMap.get(w.id);
        const { tier, isP1ControlDriver } = classifyWidgetPriorityTier(
          w,
          role,
          slot.emphasis,
          drivenP1,
        );
        return {
          slot,
          idx,
          tier,
          tierOrder: TIER_SORT_ORDER[tier],
          score: getContextualWidgetPriorityScore(
            w,
            quadrant,
            hardware,
            Boolean(isP1ControlDriver),
          ),
        };
      })
      .sort(
        (a, b) =>
          a.tierOrder - b.tierOrder || a.score - b.score || a.idx - b.idx,
      );

    // Apply Apple HIG control-to-target proximity inside P2 band while preserving glance-first P1 HUD order
    const proximityHudSlots = applyControlTargetProximityOrder(
      rankedHudSlots,
      (entry) => [entry.slot.widgetId],
      (entry) => entry.tier,
      widgetMap,
      controlTargetMap,
      { preserveP1BandOrder: true },
    );

    const sortedSlots = proximityHudSlots.map(({ slot }) => ({
      ...slot,
      colSpan: 12,
    }));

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

  // 2. Desktop / PICO OS 6 / Smartphone: enforce macro section role order + invariants + tier-monotonic row sort
  const isSmartphone = hardware === "smartphone";
  let headerSummarySlot: LayoutSlot | null = null;
  const footerActionSlots: LayoutSlot[] = [];
  const demotedP3Slots: LayoutSlot[] = [];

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

      // Demote pure-P3 rows out of header/controls/primary_workspace so P3 never precedes P2
      if (
        sec.role === "header" ||
        sec.role === "controls" ||
        sec.role === "primary_workspace"
      ) {
        const norm = isSmartphone
          ? remaining.map((s) => ({ ...s, colSpan: 12 }))
          : remaining;
        const kept: LayoutSlot[] = [];
        for (const row of groupSlotsIntoRows(norm)) {
          const allP3 = row.every((slot) => {
            const w = widgetMap.get(slot.widgetId);
            if (!w) return false;
            return (
              classifyWidgetPriorityTier(
                w,
                sec.role,
                slot.emphasis,
                p1DriverMap.get(w.id),
              ).tier === "P3"
            );
          });
          if (allP3) {
            demotedP3Slots.push(...row);
          } else {
            kept.push(...row);
          }
        }
        return { sec, origIdx, remaining: kept };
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

  // Prevent P2-only `controls` sections from sitting above independent full-width P1 alerts/KPIs:
  // If `controls` has NO P1 driver control, lift independent full-width P1 headline rows (`alert_callout` /
  // `kpi_metric_row` / `gauge_activity_ring`) from `primary_workspace` into `header` (right above `controls`).
  const controlsEntries = cleanedSections.filter((e) => e.sec.role === "controls");
  if (controlsEntries.length > 0) {
    const controlsHasP1 = controlsEntries.some((entry) =>
      entry.remaining.some((slot) => {
        const w = widgetMap.get(slot.widgetId);
        if (!w) return false;
        return (
          classifyWidgetPriorityTier(
            w,
            "controls",
            slot.emphasis,
            p1DriverMap.get(w.id),
          ).tier === "P1"
        );
      }),
    );
    if (!controlsHasP1) {
      const controlWriteKeys = new Set<string>();
      for (const entry of controlsEntries) {
        for (const slot of entry.remaining) {
          const w = widgetMap.get(slot.widgetId);
          if (!w) continue;
          for (const k of w.writesState) controlWriteKeys.add(k);
        }
      }

      const liftedHeadlineSlots: LayoutSlot[] = [];
      for (const entry of cleanedSections) {
        if (entry.sec.role !== "primary_workspace") continue;
        const norm = isSmartphone
          ? entry.remaining.map((s) => ({ ...s, colSpan: 12 }))
          : entry.remaining;
        const keptRows: LayoutSlot[] = [];
        for (const row of groupSlotsIntoRows(norm)) {
          const isIndependentP1Headline =
            row.length === 1 &&
            row[0].colSpan === 12 &&
            (() => {
              const w = widgetMap.get(row[0].widgetId);
              if (!w) return false;
              const isHeadlineType =
                w.componentType === "alert_callout" ||
                w.componentType === "kpi_metric_row" ||
                w.componentType === "gauge_activity_ring";
              if (!isHeadlineType) return false;
              return !w.readsState.some((rk) => controlWriteKeys.has(rk));
            })();

          if (isIndependentP1Headline) {
            liftedHeadlineSlots.push({ ...row[0], colSpan: 12 });
          } else {
            keptRows.push(...row);
          }
        }
        entry.remaining = keptRows;
      }

      if (liftedHeadlineSlots.length > 0) {
        const existingHeader = cleanedSections.find((e) => e.sec.role === "header");
        if (existingHeader) {
          existingHeader.remaining = [
            ...existingHeader.remaining,
            ...liftedHeadlineSlots,
          ];
        } else {
          cleanedSections.unshift({
            sec: {
              id: "sec_auto_header",
              title: "核心摘要与指标",
              role: "header",
              layoutType: "stack",
              slots: [],
            },
            origIdx: -1,
            remaining: liftedHeadlineSlots,
          });
        }
      }
    }
  }

  // Filter any section whose slots were all lifted cleanly
  const nonEmptySections = cleanedSections.filter((e) => e.remaining.length > 0);

  // Re-attach demoted pure-P3 slots into secondary_insights (strictly below primary_workspace P2)
  if (demotedP3Slots.length > 0) {
    const existingSecondary = nonEmptySections.find(
      (e) => e.sec.role === "secondary_insights",
    );
    if (existingSecondary) {
      existingSecondary.remaining = [
        ...existingSecondary.remaining,
        ...demotedP3Slots,
      ];
    } else {
      nonEmptySections.push({
        sec: {
          id: "sec_auto_secondary",
          title: "辅助参考（P3）",
          role: "secondary_insights",
          layoutType: "stack",
          slots: [],
        },
        origIdx: 998,
        remaining: demotedP3Slots,
      });
    }
  }

  // Re-attach pulled action_bar at bottom of footer_actions (or append new footer section)
  if (footerActionSlots.length > 0) {
    const existingFooter = nonEmptySections.find(
      (e) => e.sec.role === "footer_actions",
    );
    if (existingFooter) {
      existingFooter.remaining = [
        ...existingFooter.remaining,
        ...footerActionSlots,
      ];
    } else {
      nonEmptySections.push({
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
  nonEmptySections.sort((a, b) => {
    const ra = SECTION_ROLE_ORDER[a.sec.role] ?? 2;
    const rb = SECTION_ROLE_ORDER[b.sec.role] ?? 2;
    return ra - rb || a.origIdx - b.origIdx;
  });

  // Apple HIG Proximity across section boundary:
  // If a `controls` section holds a local P2 single-widget toggle/tab/filter whose driven targets
  // all live inside `primary_workspace` behind unrelated P2 widgets, move that control into
  // `primary_workspace` so proximity ordering anchors it immediately above its controlled view.
  const primarySectionEntry = nonEmptySections.find(
    (e) => e.sec.role === "primary_workspace",
  );
  if (primarySectionEntry) {
    const primaryIds = new Set(primarySectionEntry.remaining.map((s) => s.widgetId));
    const firstPrimaryWidgetId = primarySectionEntry.remaining[0]?.widgetId;
    const localRelocatableTypes = new Set<WidgetType>([
      "segmented_toggle",
      "tab_switcher",
      "filter_bar",
    ]);

    for (const entry of nonEmptySections) {
      if (entry.sec.role !== "controls") continue;
      const norm = isSmartphone
        ? entry.remaining.map((s) => ({ ...s, colSpan: 12 }))
        : entry.remaining;
      const kept: LayoutSlot[] = [];
      for (const row of groupSlotsIntoRows(norm)) {
        if (row.length === 1) {
          const slot = row[0];
          const w = widgetMap.get(slot.widgetId);
          const targets = w ? controlTargetMap.get(w.id) : undefined;
          const isP1 = w
            ? classifyWidgetPriorityTier(
                w,
                "controls",
                slot.emphasis,
                p1DriverMap.get(w.id),
              ).tier === "P1"
            : false;
          if (
            w &&
            !isP1 &&
            localRelocatableTypes.has(w.componentType) &&
            targets &&
            targets.length > 0 &&
            targets.every((tid) => primaryIds.has(tid)) &&
            !targets.includes(firstPrimaryWidgetId ?? "")
          ) {
            primarySectionEntry.remaining.push({ ...slot, colSpan: 12 });
            continue;
          }
        }
        kept.push(...row);
      }
      entry.remaining = kept;
    }
  }

  const finalSectionsInput = nonEmptySections.filter(
    (e) => e.remaining.length > 0,
  );

  // Within each section, group slots into intact 12-col rows, sort vertically by `(bestTierOrder, bestScore)`,
  // and apply Apple HIG control-to-target proximity inside each same-tier band.
  const sortedSections = finalSectionsInput.map(({ sec, remaining }) => {
    const normalizedSlots = isSmartphone
      ? remaining.map((slot) => ({ ...slot, colSpan: 12 }))
      : remaining;
    const rows = groupSlotsIntoRows(normalizedSlots);
    const rankedRows = rows.map((row, rowIdx) => {
      const tierOrders = row.map((slot) => {
        const w = widgetMap.get(slot.widgetId);
        if (!w) return 2;
        return TIER_SORT_ORDER[
          classifyWidgetPriorityTier(
            w,
            sec.role,
            slot.emphasis,
            p1DriverMap.get(w.id),
          ).tier
        ];
      });
      const scores = row.map((slot) => {
        const w = widgetMap.get(slot.widgetId);
        if (!w) return 500;
        const isDriver = Boolean(p1DriverMap.get(w.id)?.length);
        return getContextualWidgetPriorityScore(w, quadrant, hardware, isDriver);
      });
      const bestTierOrder = Math.min(...tierOrders);
      const bestScore = Math.min(...scores);
      return { row, rowIdx, bestTierOrder, bestScore };
    });

    rankedRows.sort(
      (a, b) =>
        a.bestTierOrder - b.bestTierOrder ||
        a.bestScore - b.bestScore ||
        a.rowIdx - b.rowIdx,
    );

    const proximityRows = applyControlTargetProximityOrder(
      rankedRows,
      (entry) => entry.row.map((s) => s.widgetId),
      (entry) =>
        entry.bestTierOrder === 0
          ? "P1"
          : entry.bestTierOrder === 1
            ? "P2"
            : "P3",
      widgetMap,
      controlTargetMap,
    );

    return {
      ...sec,
      layoutType: isSmartphone ? ("stack" as const) : sec.layoutType,
      slots: proximityRows.flatMap((r) => r.row),
    };
  });

  return {
    ...layoutPlan,
    sections: sortedSections,
  };
}

/**
 * Computes human-readable P1 / P2 / P3 visual priority ranks for every placed widget,
 * including dependency-aware `P1 · 控参` promotion when a control directly drives ≥1 P1 display widget.
 */
export function computeWidgetPriorityMap(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
): Record<string, WidgetPriorityMeta> {
  const hardware = intent.hardwareAdaptation?.hardware ?? "default";
  const quadrant = intent.quadrantAssessment.quadrant;
  const widgetMap = new Map(widgetPlan.widgets.map((w) => [w.id, w]));
  const p1DriverMap = computeP1ControlDriverMap(widgetPlan, layoutPlan);
  const controlTargetMap = computeControlTargetMap(widgetPlan, layoutPlan);
  const result: Record<string, WidgetPriorityMeta> = {};

  let rank = 1;
  for (const sec of layoutPlan.sections) {
    for (const slot of sec.slots) {
      const w = widgetMap.get(slot.widgetId);
      if (!w || result[w.id]) continue;
      const drivenP1Ids = p1DriverMap.get(w.id);
      const drivenAllIds = controlTargetMap.get(w.id);
      const { tier, reason, isP1ControlDriver } = classifyWidgetPriorityTier(
        w,
        sec.role,
        slot.emphasis,
        drivenP1Ids,
      );
      const score = getContextualWidgetPriorityScore(
        w,
        quadrant,
        hardware,
        Boolean(isP1ControlDriver),
      );

      const hiddenByPolicy = isWidgetHiddenByPriorityPolicy(
        w.componentType,
        tier,
      );
      const hiddenReason =
        w.componentType === "media_gallery" && tier !== "P1"
          ? "图片控件非 P1 不展示"
          : tier === "P3"
            ? "P3 低优先级不展示"
            : undefined;

      result[w.id] = {
        widgetId: w.id,
        componentType: w.componentType,
        rank,
        tier,
        score,
        reason,
        hiddenByPolicy: hiddenByPolicy || undefined,
        hiddenReason,
        isP1ControlDriver: isP1ControlDriver || undefined,
        drivesP1WidgetIds:
          isP1ControlDriver && drivenP1Ids && drivenP1Ids.length > 0
            ? drivenP1Ids
            : undefined,
        drivesWidgetIds:
          drivenAllIds && drivenAllIds.length > 0 ? drivenAllIds : undefined,
      };
      rank += 1;
    }
  }

  return result;
}

/**
 * Filters out undisplayed widgets from the Live UI canvas:
 * - all P3 widgets, AND
 * - any `media_gallery` widget whose tier is not P1 (P2/P3 image galleries are omitted).
 * Automatically reflows surviving 12-col rows so removing a hidden sibling
 * never leaves an awkward blank column gap.
 */
export function filterVisiblePrioritySections(
  sections: LayoutPlanResult["sections"],
  priorityMap: Record<string, WidgetPriorityMeta>,
  isSingleColumn: boolean,
  widgetTypeById?: ReadonlyMap<string, WidgetType>,
): {
  visibleSections: LayoutPlanResult["sections"];
  hiddenP3Count: number;
  hiddenNonP1MediaCount: number;
  hiddenPolicyCount: number;
} {
  let hiddenP3Count = 0;
  let hiddenNonP1MediaCount = 0;
  const visibleSections: LayoutPlanResult["sections"] = [];

  for (const sec of sections) {
    const rows = isSingleColumn
      ? sec.slots.map((s) => [s])
      : groupSlotsIntoRows(sec.slots);
    const nextSlots: LayoutSlot[] = [];

    for (const row of rows) {
      const kept = row.filter((slot) => {
        const meta = priorityMap[slot.widgetId];
        const resolvedType =
          meta?.componentType ?? widgetTypeById?.get(slot.widgetId);
        const isP3 = meta?.tier === "P3";
        const isNonP1Media =
          resolvedType === "media_gallery" &&
          meta != null &&
          meta.tier !== "P1";
        if (isP3) {
          hiddenP3Count += 1;
          return false;
        }
        if (isNonP1Media || meta?.hiddenByPolicy) {
          hiddenNonP1MediaCount += 1;
          return false;
        }
        return true;
      });
      if (kept.length === 0) continue;

      if (isSingleColumn) {
        nextSlots.push(...kept);
      } else if (kept.length === row.length) {
        nextSlots.push(...kept);
      } else if (kept.length === 1) {
        // Lone surviving sibling expands cleanly to full 12 columns
        nextSlots.push({ ...kept[0], colSpan: 12 });
      } else {
        // Proportionally scale surviving siblings so the row sums cleanly to 12 columns
        const totalSpan = kept.reduce(
          (acc, s) => acc + Math.max(1, s.colSpan),
          0,
        );
        let assigned = 0;
        kept.forEach((slot, idx) => {
          const span =
            idx === kept.length - 1
              ? Math.max(1, 12 - assigned)
              : Math.max(1, Math.round((slot.colSpan / totalSpan) * 12));
          assigned += span;
          nextSlots.push({ ...slot, colSpan: span });
        });
      }
    }

    if (nextSlots.length > 0) {
      visibleSections.push({
        ...sec,
        slots: nextSlots,
      });
    }
  }

  // Defensive safeguard: never return an empty canvas if every slot were hidden
  if (visibleSections.length === 0 && sections.length > 0) {
    return {
      visibleSections: sections,
      hiddenP3Count: 0,
      hiddenNonP1MediaCount: 0,
      hiddenPolicyCount: 0,
    };
  }

  return {
    visibleSections,
    hiddenP3Count,
    hiddenNonP1MediaCount,
    hiddenPolicyCount: hiddenP3Count + hiddenNonP1MediaCount,
  };
}

export interface PrunedP3WidgetSummary {
  id: string;
  title: string;
  componentType: WidgetType;
  reason: string;
}

const INTERACTIVE_PRUNE_CHECK_TYPES = new Set<WidgetType>([
  "tab_switcher",
  "segmented_toggle",
  "filter_bar",
  "parameter_slider",
  "stepper_toggle_group",
  "date_time_picker",
  "form_group",
]);

function buildPrunedWidgetPlan(
  widgetPlan: WidgetPlanResult,
  initialKept: WidgetSpec[],
  initialPruned: Array<{ widget: WidgetSpec; reason: string }>,
): {
  widgetPlan: WidgetPlanResult;
  keptIdSet: Set<string>;
  prunedWidgets: PrunedP3WidgetSummary[];
} {
  let keptWidgets = [...initialKept];
  let prunedEntries = [...initialPruned];

  // Never leave a header-only canvas if we can keep a non-action/disclosure content card
  const hasBodyContent = keptWidgets.some(
    (w) => w.componentType !== "header_summary",
  );
  if (!hasBodyContent && prunedEntries.length > 0) {
    const rescueIdx = prunedEntries.findIndex(
      (entry) =>
        entry.widget.componentType !== "action_bar" &&
        entry.widget.componentType !== "disclosure_sheet",
    );
    const pickIdx = rescueIdx >= 0 ? rescueIdx : 0;
    const [rescued] = prunedEntries.splice(pickIdx, 1);
    if (rescued) {
      keptWidgets.push(rescued.widget);
    }
  }

  if (prunedEntries.length === 0 || keptWidgets.length === 0) {
    return {
      widgetPlan,
      keptIdSet: new Set(widgetPlan.widgets.map((w) => w.id)),
      prunedWidgets: [],
    };
  }

  // Cascade-prune any interactive control whose SOLE reader(s) were among the pruned P3 widgets
  const prunedReadKeys = new Set(
    prunedEntries.flatMap((entry) => entry.widget.readsState),
  );
  if (prunedReadKeys.size > 0 && keptWidgets.length > 2) {
    const cascadeDropped: Array<{ widget: WidgetSpec; reason: string }> = [];
    const nextKept: WidgetSpec[] = [];
    for (const w of keptWidgets) {
      if (
        INTERACTIVE_PRUNE_CHECK_TYPES.has(w.componentType) &&
        w.writesState.length > 0
      ) {
        const consumedBySurviving = keptWidgets.some(
          (other) =>
            other.id !== w.id &&
            other.readsState.some((rk) => w.writesState.includes(rk)),
        );
        const onlyDrovePrunedP3 =
          !consumedBySurviving &&
          w.writesState.some((wk) => prunedReadKeys.has(wk));
        if (onlyDrovePrunedP3) {
          cascadeDropped.push({
            widget: w,
            reason: "所驱动的 P3 展示控件已前置跳过，级联跳过无效控制",
          });
          continue;
        }
      }
      nextKept.push(w);
    }
    if (
      cascadeDropped.length > 0 &&
      nextKept.some((w) => w.componentType !== "header_summary")
    ) {
      keptWidgets = nextKept;
      prunedEntries = [...prunedEntries, ...cascadeDropped];
    }
  }

  const keptIdSet = new Set(keptWidgets.map((w) => w.id));

  // Keep only stateModel keys still referenced by at least one surviving widget
  const referencedStateKeys = new Set<string>();
  for (const w of keptWidgets) {
    for (const k of w.readsState) referencedStateKeys.add(k);
    for (const k of w.writesState) referencedStateKeys.add(k);
  }
  const nextStateModel = widgetPlan.stateModel.filter((s) =>
    referencedStateKeys.has(s.key),
  );
  const validStateKeySet = new Set(nextStateModel.map((s) => s.key));

  const cleanedWidgets = keptWidgets.map((w) => ({
    ...w,
    readsState: w.readsState.filter((k) => validStateKeySet.has(k)),
    writesState: w.writesState.filter((k) => validStateKeySet.has(k)),
  }));

  // Clean dataContract.outputFields so no dangling consumer widget IDs remain
  let cleanedOutputFields = widgetPlan.dataContract.outputFields
    .map((field) => ({
      ...field,
      consumedByWidgets: field.consumedByWidgets.filter((id) =>
        keptIdSet.has(id),
      ),
    }))
    .filter((field) => field.consumedByWidgets.length > 0);

  if (cleanedOutputFields.length === 0 && cleanedWidgets.length > 0) {
    const primaryTarget =
      cleanedWidgets.find(
        (w) =>
          w.interactionRole === "display" &&
          w.componentType !== "header_summary",
      ) ?? cleanedWidgets[0];
    cleanedOutputFields = [
      {
        key: `${primaryTarget.id}_data`,
        label: primaryTarget.title,
        shape: "structured_widget_payload",
        consumedByWidgets: [primaryTarget.id],
      },
    ];
  }

  const stillHasInteractiveControl = cleanedWidgets.some(
    (w) =>
      INTERACTIVE_PRUNE_CHECK_TYPES.has(w.componentType) ||
      w.componentType === "checklist_panel",
  );
  const nextComputeEngine =
    !stillHasInteractiveControl && nextStateModel.length === 0
      ? ("none" as const)
      : widgetPlan.dataContract.computeEngine;

  const prunedWidgets: PrunedP3WidgetSummary[] = prunedEntries.map((entry) => ({
    id: entry.widget.id,
    title: entry.widget.title,
    componentType: entry.widget.componentType,
    reason: entry.reason,
  }));

  const prunedMediaCount = prunedWidgets.filter(
    (w) => w.componentType === "media_gallery",
  ).length;
  const prunedOtherCount = prunedWidgets.length - prunedMediaCount;
  const skipCategory =
    prunedMediaCount > 0 && prunedOtherCount > 0
      ? "非展示控件（P3 / 非 P1 图片）"
      : prunedMediaCount > 0
        ? "非 P1 图片控件"
        : "P3 控件";
  const skipNote = `已前置跳过 ${prunedWidgets.length} 个${skipCategory}（${prunedWidgets
    .map((w) => w.title)
    .join("、")}），不进入后续数据、图搜、润色与核验推理以节省时间。`;

  const nextWidgetPlan: WidgetPlanResult = {
    ...widgetPlan,
    stateModel: nextStateModel,
    dataContract: {
      computeEngine: nextComputeEngine,
      outputFields: cleanedOutputFields,
    },
    widgets: cleanedWidgets,
    omittedConsiderations: [...widgetPlan.omittedConsiderations, skipNote],
  };

  return {
    widgetPlan: nextWidgetPlan,
    keptIdSet,
    prunedWidgets,
  };
}

/**
 * Stage-2-only upstream pruning (used in `debug_staged` before Stage 3 Layout + Data Track + Route B run in parallel)
 * so guaranteed-P3 widgets and non-primary `media_gallery` widgets (which can never become P1)
 * never enter layout planning or Hop 2 inference.
 */
export function pruneP3WidgetPlanOnly(widgetPlan: WidgetPlanResult): {
  widgetPlan: WidgetPlanResult;
  prunedWidgets: PrunedP3WidgetSummary[];
} {
  const initialKept: WidgetSpec[] = [];
  const initialPruned: Array<{ widget: WidgetSpec; reason: string }> = [];

  for (const w of widgetPlan.widgets) {
    const classified = classifyWidgetPriorityTier(
      w,
      w.interactionRole === "input" || w.interactionRole === "navigation"
        ? "controls"
        : "secondary_insights",
      "normal",
    );
    if (classified.tier === "P3") {
      initialPruned.push({ widget: w, reason: classified.reason });
    } else if (
      w.componentType === "media_gallery" &&
      w.priority !== "primary"
    ) {
      // Only a `primary` media_gallery placed in a `hero` slot can become P1;
      // secondary/supporting media_gallery can never reach P1, so prune at Stage 2.
      initialPruned.push({
        widget: w,
        reason: "图片控件非 P1（仅 primary+hero 主视觉图集展示），前置跳过",
      });
    } else {
      initialKept.push(w);
    }
  }

  if (initialPruned.length === 0) {
    return { widgetPlan, prunedWidgets: [] };
  }

  const res = buildPrunedWidgetPlan(widgetPlan, initialKept, initialPruned);
  return {
    widgetPlan: res.widgetPlan,
    prunedWidgets: res.prunedWidgets,
  };
}

/**
 * Upstream priority pruning gate executed immediately after Hop 1 (`turbo_2hop` / `fast_merged`)
 * or Stage 3 Layout (`debug_staged`), BEFORE Hop 2 (`Data Track`, `Polish`, `Route B Custom UI`,
 * `Web Fact-Check`, and `Live Grounding` / per-item image hydration) runs.
 * Strips all P3 widgets AND any non-P1 `media_gallery` widgets from `widgetPlan` & `layoutPlan`,
 * cleans orphaned states/contracts, and auto-reflows surviving 12-col rows so downstream agents
 * spend 0 tokens and 0 image-search calls on undisplayed widgets.
 */
export function pruneP3WidgetsBeforeDownstream(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
): {
  widgetPlan: WidgetPlanResult;
  layoutPlan: LayoutPlanResult;
  prunedWidgets: PrunedP3WidgetSummary[];
} {
  const priorityMap = computeWidgetPriorityMap(intent, widgetPlan, layoutPlan);
  const initialKept: WidgetSpec[] = [];
  const initialPruned: Array<{ widget: WidgetSpec; reason: string }> = [];

  for (const w of widgetPlan.widgets) {
    const meta = priorityMap[w.id];
    if (meta?.tier === "P3") {
      initialPruned.push({ widget: w, reason: meta.reason });
    } else if (w.componentType === "media_gallery" && meta?.tier !== "P1") {
      initialPruned.push({
        widget: w,
        reason: "图片控件非 P1（仅 P1 主视觉图集展示），前置跳过",
      });
    } else {
      initialKept.push(w);
    }
  }

  if (initialPruned.length === 0) {
    return { widgetPlan, layoutPlan, prunedWidgets: [] };
  }

  const {
    widgetPlan: builtWidgetPlan,
    keptIdSet,
    prunedWidgets,
  } = buildPrunedWidgetPlan(widgetPlan, initialKept, initialPruned);

  if (prunedWidgets.length === 0) {
    return { widgetPlan, layoutPlan, prunedWidgets: [] };
  }

  const hardware = intent.hardwareAdaptation?.hardware ?? "default";
  const isSingleColumn =
    isOpticalHudHardware(hardware) ||
    hardware === "smartphone" ||
    layoutPlan.viewport === "inline_card";

  // Build effective tier map marking direct P3, non-P1 media_gallery, and cascade-pruned controls
  // as hidden for clean 12-col row reflow. If a sole body media_gallery was rescued, promote it to P1 hero.
  const rescuedMediaIds = new Set<string>();
  const effectiveTierMap: Record<string, WidgetPriorityMeta> = {
    ...priorityMap,
  };
  for (const w of widgetPlan.widgets) {
    if (!keptIdSet.has(w.id)) {
      effectiveTierMap[w.id] = {
        widgetId: w.id,
        componentType: w.componentType,
        rank: priorityMap[w.id]?.rank ?? 99,
        tier: "P3",
        score: priorityMap[w.id]?.score ?? 999,
        reason: "前置跳过非展示控件",
        hiddenByPolicy: true,
      };
    } else if (
      effectiveTierMap[w.id]?.tier === "P3" ||
      effectiveTierMap[w.id]?.hiddenByPolicy
    ) {
      // Rescued sole body widget stays visible
      if (w.componentType === "media_gallery") {
        rescuedMediaIds.add(w.id);
      }
      effectiveTierMap[w.id] = {
        ...effectiveTierMap[w.id],
        tier: w.componentType === "media_gallery" ? "P1" : "P2",
        hiddenByPolicy: undefined,
        hiddenReason: undefined,
      };
    }
  }

  const nextWidgetPlan: WidgetPlanResult =
    rescuedMediaIds.size > 0
      ? {
          ...builtWidgetPlan,
          widgets: builtWidgetPlan.widgets.map((w) =>
            rescuedMediaIds.has(w.id) ? { ...w, priority: "primary" as const } : w,
          ),
        }
      : builtWidgetPlan;

  const { visibleSections: rawSections } = filterVisiblePrioritySections(
    layoutPlan.sections,
    effectiveTierMap,
    isSingleColumn,
  );
  const visibleSections =
    rescuedMediaIds.size > 0
      ? rawSections.map((sec) => ({
          ...sec,
          slots: sec.slots.map((s) =>
            rescuedMediaIds.has(s.widgetId)
              ? { ...s, emphasis: "hero" as const }
              : s,
          ),
        }))
      : rawSections;

  const reflowedLayout = enforceUniversalPriorityLayout(
    intent,
    nextWidgetPlan,
    {
      ...layoutPlan,
      sections: visibleSections,
    },
  );

  return {
    widgetPlan: nextWidgetPlan,
    layoutPlan: reflowedLayout,
    prunedWidgets,
  };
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
