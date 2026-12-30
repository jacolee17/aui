import { describe, expect, it } from "vitest";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";
import {
  computeWidgetPriorityMap,
  filterVisiblePrioritySections,
} from "@/lib/pipeline/priority-engine";
import {
  computeLiveWidgetDataWithMeta,
  detectComputeHandledKeysByWidget,
  parseStateMap,
  parseWidgetDataMap,
} from "@/lib/runtime/compute-engine";
import {
  buildColocatedLayoutBlocks,
  reflowSlotsToFullRows,
} from "@/lib/runtime/control-colocation";
import { resolveReactiveWidgetData } from "@/lib/runtime/reactive-bridge";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { WidgetSpec } from "@/lib/schemas/widgets";

function makeWidget(
  overrides: Partial<WidgetSpec> & Pick<WidgetSpec, "id" | "componentType">,
): WidgetSpec {
  return {
    title: overrides.id,
    priority: "primary",
    interactionRole: "display",
    sizeHint: "wide",
    readsState: [],
    writesState: [],
    purpose: "test",
    propsSummary: [],
    ...overrides,
  };
}

describe("v0.9 — Toggle & Linked Information Co-Location", () => {
  it("groups Mock Dali (wave_q2_dali) into two independent Linked Modules pairing each toggle directly with its driven panels", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const widgetMap = new Map(bp.widgetPlan.widgets.map((w) => [w.id, w]));
    const priorityMap = computeWidgetPriorityMap(
      bp.intent,
      bp.widgetPlan,
      bp.layoutPlan,
    );
    const { visibleSections } = filterVisiblePrioritySections(
      bp.layoutPlan.sections,
      priorityMap,
      false,
    );
    const initialState = parseStateMap(bp.dataTrack.initialState);
    const baseWidgetData = parseWidgetDataMap(bp.dataTrack.widgetData);
    const computeHandled = detectComputeHandledKeysByWidget(
      bp.dataTrack.computeProfile,
      initialState,
      baseWidgetData,
      bp.dataTrack.computeScript,
      bp.widgetPlan.widgets,
    );

    const res = buildColocatedLayoutBlocks({
      visibleSections,
      widgetMap,
      priorityMap,
      baseWidgetData,
      computeHandledKeysByWidget: computeHandled,
      isSingleColumn: false,
    });

    // Block 0: Header stays standalone at top
    expect(res.blocks[0]).toMatchObject({
      kind: "section",
      role: "header",
    });
    expect(res.blocks[0].slots.map((s) => s.widgetId)).toEqual(["w_header"]);

    // Linked groups: Budget group (P1) and Daily Itinerary group (P2)
    const linkedGroups = res.blocks.filter((b) => b.kind === "linked_group");
    expect(linkedGroups.length).toBe(2);

    // Group 1 (P1): hotelTier toggle + budget slider fused directly with KPIs + Budget Donut (reflowed to 12 cols!)
    const budgetGrp = linkedGroups[0];
    expect(budgetGrp.highestTier).toBe("P1");
    expect(budgetGrp.controls.map((c) => c.id).sort()).toEqual([
      "w_budget_slider",
      "w_tier_toggle",
    ]);
    expect(budgetGrp.slots.map((s) => s.widgetId)).toEqual([
      "w_kpis",
      "w_budget_donut",
    ]);
    expect(budgetGrp.slots.every((s) => s.colSpan === 12)).toBe(true);

    // Group 2 (P2): Day tabs fused directly with Timeline (7) + Route Map (5)
    const dayGrp = linkedGroups[1];
    expect(dayGrp.controls.map((c) => c.id)).toEqual(["w_day_tabs"]);
    expect(dayGrp.slots.map((s) => s.widgetId)).toEqual([
      "w_timeline",
      "w_route_map",
    ]);
    expect(dayGrp.slots.map((s) => s.colSpan)).toEqual([7, 5]);
  });

  it("docks 1-to-1 toggles (even P1 and side-by-side controls) directly inside their respective target cards", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const widgets: WidgetSpec[] = [
      makeWidget({ id: "w_head", componentType: "header_summary" }),
      makeWidget({
        id: "w_city_toggle",
        componentType: "segmented_toggle",
        interactionRole: "input",
        writesState: ["city"],
      }),
      makeWidget({
        id: "w_date_toggle",
        componentType: "tab_switcher",
        interactionRole: "navigation",
        priority: "secondary",
        writesState: ["date"],
      }),
      makeWidget({
        id: "w_table",
        componentType: "comparison_table",
        readsState: ["city"],
      }),
      makeWidget({
        id: "w_chart",
        componentType: "bar_line_chart",
        priority: "secondary",
        readsState: ["date"],
      }),
    ];
    const layout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "s_h",
          title: "摘要",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_head", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
        {
          id: "s_ctrl",
          title: "控制条",
          role: "controls",
          layoutType: "grid",
          slots: [
            { widgetId: "w_city_toggle", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_date_toggle", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
        {
          id: "s_main",
          title: "主区",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_table", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "" },
            { widgetId: "w_chart", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };
    const wp = { ...bp.widgetPlan, widgets };
    const priorityMap = computeWidgetPriorityMap(bp.intent, wp, layout);
    const widgetMap = new Map(widgets.map((w) => [w.id, w]));

    const res = buildColocatedLayoutBlocks({
      visibleSections: layout.sections,
      widgetMap,
      priorityMap,
      baseWidgetData: {},
      isSingleColumn: false,
    });

    // Both toggles dock directly inside their respective cards (even though w_city_toggle is P1 and they shared a 6+6 row!)
    expect(res.dockedControlsByTarget.get("w_table")?.map((w) => w.id)).toEqual([
      "w_city_toggle",
    ]);
    expect(res.dockedControlsByTarget.get("w_chart")?.map((w) => w.id)).toEqual([
      "w_date_toggle",
    ]);

    // The old standalone `controls` section vanishes completely
    const allRemainingIds = res.blocks.flatMap((b) =>
      b.kind === "section"
        ? b.slots.map((s) => s.widgetId)
        : [...b.controls.map((c) => c.id), ...b.slots.map((s) => s.widgetId)],
    );
    expect(allRemainingIds).toEqual(["w_head", "w_table", "w_chart"]);
  });

  it("handles asymmetric nested scopes (global toggle wraps 2 panels while local toggle docks inside Panel 2)", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const widgets: WidgetSpec[] = [
      makeWidget({ id: "w_head", componentType: "header_summary" }),
      makeWidget({
        id: "w_city",
        componentType: "segmented_toggle",
        interactionRole: "input",
        writesState: ["city"],
      }),
      makeWidget({
        id: "w_sort",
        componentType: "segmented_toggle",
        interactionRole: "input",
        priority: "secondary",
        writesState: ["sortBy"],
      }),
      makeWidget({
        id: "w_kpi",
        componentType: "kpi_metric_row",
        readsState: ["city"],
      }),
      makeWidget({
        id: "w_table",
        componentType: "comparison_table",
        readsState: ["city", "sortBy"],
      }),
    ];
    const layout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "s_h",
          title: "头",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_head", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
        {
          id: "s_ctrl",
          title: "控",
          role: "controls",
          layoutType: "grid",
          slots: [
            { widgetId: "w_city", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_sort", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
        {
          id: "s_main",
          title: "主",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
            { widgetId: "w_table", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };
    const wp = { ...bp.widgetPlan, widgets };
    const priorityMap = computeWidgetPriorityMap(bp.intent, wp, layout);
    const widgetMap = new Map(widgets.map((w) => [w.id, w]));

    const res = buildColocatedLayoutBlocks({
      visibleSections: layout.sections,
      widgetMap,
      priorityMap,
      baseWidgetData: {},
      isSingleColumn: false,
    });

    // Local w_sort docks right inside w_table's card!
    expect(res.dockedControlsByTarget.get("w_table")?.map((w) => w.id)).toEqual([
      "w_sort",
    ]);

    // Global w_city wraps [w_kpi, w_table] inside a Linked Module Container!
    const linked = res.blocks.filter((b) => b.kind === "linked_group");
    expect(linked.length).toBe(1);
    expect(linked[0].controls.map((c) => c.id)).toEqual(["w_city"]);
    expect(linked[0].slots.map((s) => s.widgetId)).toEqual(["w_kpi", "w_table"]);
  });

  it("fuses shared multi-toggles with all linked panels and discovers targets from computeHandledKeysByWidget when readsState was omitted", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const widgets: WidgetSpec[] = [
      makeWidget({ id: "w_head", componentType: "header_summary" }),
      makeWidget({
        id: "w_date",
        componentType: "tab_switcher",
        interactionRole: "navigation",
        writesState: ["dateMode"],
      }),
      makeWidget({
        id: "w_city",
        componentType: "filter_bar",
        interactionRole: "input",
        writesState: ["city"],
      }),
      makeWidget({
        id: "w_kpi",
        componentType: "kpi_metric_row",
        readsState: ["dateMode", "city"],
      }),
      // Intentionally empty readsState — discovered via computeHandledKeysByWidget!
      makeWidget({
        id: "w_chart",
        componentType: "bar_line_chart",
        priority: "secondary",
        readsState: [],
      }),
      makeWidget({
        id: "w_alert",
        componentType: "alert_callout",
        readsState: ["dateMode", "city"],
      }),
    ];
    const layout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "s_h",
          title: "头",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_head", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
        {
          id: "s_ctrl",
          title: "控",
          role: "controls",
          layoutType: "grid",
          slots: [
            { widgetId: "w_date", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_city", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
        {
          id: "s_main",
          title: "主",
          role: "primary_workspace",
          layoutType: "grid",
          slots: [
            { widgetId: "w_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
            { widgetId: "w_chart", colSpan: 6, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
            { widgetId: "w_alert", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };
    const wp = { ...bp.widgetPlan, widgets };
    const priorityMap = computeWidgetPriorityMap(bp.intent, wp, layout);
    const widgetMap = new Map(widgets.map((w) => [w.id, w]));

    const res = buildColocatedLayoutBlocks({
      visibleSections: layout.sections,
      widgetMap,
      priorityMap,
      baseWidgetData: {
        w_city: {
          facets: [{ key: "city", label: "城市", options: [{ value: "昆明", label: "昆明" }] }],
        },
      },
      computeHandledKeysByWidget: {
        w_chart: new Set(["city"]),
      },
      isSingleColumn: false,
    });

    const linked = res.blocks.filter((b) => b.kind === "linked_group");
    expect(linked.length).toBe(1);
    expect(linked[0].controls.map((c) => c.id)).toEqual(["w_date", "w_city"]);
    expect(linked[0].slots.map((s) => s.widgetId)).toEqual([
      "w_kpi",
      "w_chart",
      "w_alert",
    ]);
    // w_chart (6) + w_alert (6) preserved side-by-side!
    expect(linked[0].slots.map((s) => s.colSpan)).toEqual([12, 6, 6]);
  });

  it("reflows stranded narrow slots cleanly without breaking 12-column paired rows", () => {
    const reflowed = reflowSlotsToFullRows(
      [
        { widgetId: "a", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
        { widgetId: "b", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
        { widgetId: "c", colSpan: 7, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
        { widgetId: "d", colSpan: 5, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
      ],
      false,
    );
    expect(reflowed.map((s) => s.colSpan)).toEqual([12, 12, 7, 5]);
  });

  it("preserves compute-resolved Day 2 items/stops in Mock Dali when activeDay is handled by computeDaliTripData", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const initialState = parseStateMap(bp.dataTrack.initialState);
    const baseData = parseWidgetDataMap(bp.dataTrack.widgetData);
    const handled = detectComputeHandledKeysByWidget(
      bp.dataTrack.computeProfile,
      initialState,
      baseData,
      bp.dataTrack.computeScript,
      bp.widgetPlan.widgets,
    );

    const day2State = { ...initialState, activeDay: "day2" };
    const live = computeLiveWidgetDataWithMeta(
      bp.dataTrack.computeProfile,
      day2State,
      baseData,
      bp.dataTrack.computeScript,
    ).data;

    const timelineWidget = bp.widgetPlan.widgets.find((w) => w.id === "w_timeline")!;
    const mapWidget = bp.widgetPlan.widgets.find((w) => w.id === "w_route_map")!;

    const tlResolved = resolveReactiveWidgetData(
      timelineWidget,
      live.w_timeline,
      day2State,
      bp.widgetPlan.widgets,
      live,
      handled.w_timeline,
    );
    const tlItems = tlResolved.data.items as Array<{ title: string }>;
    expect(tlItems[0].title).toContain("龙龛码头");

    const mapResolved = resolveReactiveWidgetData(
      mapWidget,
      live.w_route_map,
      day2State,
      bp.widgetPlan.widgets,
      live,
      handled.w_route_map,
    );
    const stops = mapResolved.data.stops as Array<{ name: string }>;
    expect(stops.length).toBe(4);
    expect(stops[0].name).toContain("龙龛码头");
  });
});
