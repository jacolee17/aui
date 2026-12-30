import { describe, expect, it } from "vitest";
import {
  EVAL_WAVES,
  buildWaveBlueprint,
} from "@/lib/eval/simulated-waves";
import {
  computeWidgetPriorityMap,
  filterVisiblePrioritySections,
} from "@/lib/pipeline/priority-engine";
import {
  detectComputeHandledKeysByWidget,
  parseStateMap,
  parseWidgetDataMap,
} from "@/lib/runtime/compute-engine";
import { buildColocatedLayoutBlocks } from "@/lib/runtime/control-colocation";
import { auditControlEffectiveness } from "@/lib/runtime/control-effectiveness";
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

describe("v1.0 — Zero No-Op Toggles Runtime Effectiveness Audit", () => {
  it("prunes dead toggles/tabs even when readsState was declared, while keeping effective toggles and co-locating them accurately", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const widgets: WidgetSpec[] = [
      makeWidget({ id: "w_head", componentType: "header_summary" }),
      makeWidget({
        id: "w_live_toggle",
        componentType: "segmented_toggle",
        interactionRole: "input",
        writesState: ["city"],
      }),
      makeWidget({
        id: "w_dead_toggle",
        componentType: "segmented_toggle",
        interactionRole: "input",
        writesState: ["uselessMood"],
      }),
      makeWidget({
        id: "w_dead_tabs",
        componentType: "tab_switcher",
        interactionRole: "navigation",
        priority: "secondary",
        writesState: ["unusedTab"],
      }),
      makeWidget({
        id: "w_table",
        componentType: "comparison_table",
        // Declares readsState for ALL 3 controls, even though only `city` truly changes the table!
        readsState: ["city", "uselessMood", "unusedTab"],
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
            { widgetId: "w_live_toggle", colSpan: 4, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_dead_toggle", colSpan: 4, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_dead_tabs", colSpan: 4, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
        {
          id: "s_main",
          title: "主",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_table", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "" },
          ],
        },
      ],
    };

    const baseData: Record<string, Record<string, unknown>> = {
      w_head: { title: "城市对比" },
      w_live_toggle: {
        stateKey: "city",
        options: [
          { value: "compare", label: "两地对比" },
          { value: "km", label: "昆明" },
          { value: "xm", label: "厦门" },
        ],
      },
      w_dead_toggle: {
        stateKey: "uselessMood",
        options: [
          { value: "chill", label: "躺平模式" },
          { value: "rush", label: "特种兵模式" },
        ],
      },
      w_dead_tabs: {
        stateKey: "unusedTab",
        tabs: [
          { id: "v1", label: "视角A" },
          { id: "v2", label: "视角B" },
        ],
      },
      w_table: {
        columns: ["维度", "昆明", "厦门"],
        rows: [{ dimension: "气温", values: ["17°C", "19°C"] }],
      },
    };

    const widgetMap = new Map(widgets.map((w) => [w.id, w]));
    const audit = auditControlEffectiveness({
      visibleSections: layout.sections,
      allWidgets: widgets,
      widgetMap,
      initialState: { city: "compare", uselessMood: "chill", unusedTab: "v1" },
      baseWidgetData: baseData,
      computeProfile: "none",
    });

    expect(audit.deadControlIds.has("w_dead_toggle")).toBe(true);
    expect(audit.deadControlIds.has("w_dead_tabs")).toBe(true);
    expect(audit.deadControlIds.has("w_live_toggle")).toBe(false);
    expect(audit.effectiveTargetsByControl.get("w_live_toggle")).toEqual(["w_table"]);

    // Feeding audit result into buildColocatedLayoutBlocks removes BOTH dead controls and docks w_live_toggle onto w_table!
    const wp = { ...bp.widgetPlan, widgets };
    const priorityMap = computeWidgetPriorityMap(bp.intent, wp, layout);
    const colocated = buildColocatedLayoutBlocks({
      visibleSections: layout.sections,
      widgetMap,
      priorityMap,
      baseWidgetData: baseData,
      deadControlIds: audit.deadControlIds,
      effectiveTargetsByControl: audit.effectiveTargetsByControl,
      isSingleColumn: false,
    });

    expect(colocated.dockedControlsByTarget.get("w_table")?.map((w) => w.id)).toEqual([
      "w_live_toggle",
    ]);
    const allRenderedIds = colocated.blocks.flatMap((b) =>
      b.kind === "section"
        ? b.slots.map((s) => s.widgetId)
        : [...b.controls.map((c) => c.id), ...b.slots.map((s) => s.widgetId)],
    );
    expect(allRenderedIds).not.toContain("w_dead_toggle");
    expect(allRenderedIds).not.toContain("w_dead_tabs");
  });

  it("prunes dead individual facets inside a multi-facet filter_bar and dead individual options inside a 3+ option toggle", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const widgets: WidgetSpec[] = [
      makeWidget({
        id: "w_filter",
        componentType: "filter_bar",
        interactionRole: "input",
        writesState: ["cuisine", "audience"],
      }),
      makeWidget({
        id: "w_sort",
        componentType: "segmented_toggle",
        interactionRole: "input",
        writesState: ["sortBy"],
      }),
      makeWidget({
        id: "w_grid",
        componentType: "item_card_grid",
        readsState: ["cuisine", "audience", "sortBy"],
      }),
    ];

    const layout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "s_main",
          title: "主",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_filter", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_sort", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_grid", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "" },
          ],
        },
      ],
    };

    const baseData: Record<string, Record<string, unknown>> = {
      w_filter: {
        facets: [
          {
            key: "cuisine",
            label: "品类",
            options: [
              { value: "all", label: "全部" },
              { value: "铁板烧", label: "铁板烧" },
              { value: "烧鸟", label: "烧鸟" },
            ],
          },
          {
            key: "audience",
            label: "人群",
            options: [
              { value: "all", label: "全部" },
              { value: "情侣", label: "情侣" },
              { value: "亲子", label: "亲子" },
            ],
          },
        ],
      },
      w_sort: {
        stateKey: "sortBy",
        options: [
          { value: "default", label: "综合" },
          { value: "rating", label: "评分优先" },
          { value: "price_asc", label: "人均从低到高" },
          // Items carry NO distances -> "距离最近" is a dead option!
          { value: "distance", label: "距离最近" },
        ],
      },
      w_grid: {
        items: [
          { title: "大渔铁板烧", subtitle: "人均 ¥250 · 评分 4.8", tags: ["铁板烧"] },
          { title: "鸟剑居酒屋", subtitle: "人均 ¥180 · 评分 4.9", tags: ["烧鸟"] },
        ],
      },
    };

    const audit = auditControlEffectiveness({
      visibleSections: layout.sections,
      allWidgets: widgets,
      widgetMap: new Map(widgets.map((w) => [w.id, w])),
      initialState: { cuisine: "all", audience: "all", sortBy: "default" },
      baseWidgetData: baseData,
      computeProfile: "none",
    });

    // Dead facet `audience` is pruned while working facet `cuisine` survives!
    expect(audit.deadControlIds.has("w_filter")).toBe(false);
    const prunedFacets = audit.prunedControlPayloads.w_filter?.facets as Array<{ key: string }>;
    expect(prunedFacets.map((f) => f.key)).toEqual(["cuisine"]);

    // Dead option `distance` ("距离最近") is pruned while working options survive!
    expect(audit.deadControlIds.has("w_sort")).toBe(false);
    const prunedSortOpts = audit.prunedControlPayloads.w_sort?.options as Array<{ value: string }>;
    expect(prunedSortOpts.map((o) => o.value)).toEqual(["default", "rating", "price_asc"]);
  });

  it("prunes orphaned toggle when its only target was hidden by P3/non-P1 media policy, and prunes dead sliders & switches", () => {
    const widgets: WidgetSpec[] = [
      makeWidget({
        id: "w_orphan_toggle",
        componentType: "segmented_toggle",
        interactionRole: "input",
        writesState: ["galleryTab"],
      }),
      makeWidget({
        id: "w_hidden_gallery",
        componentType: "media_gallery",
        priority: "secondary", // hidden on canvas!
        readsState: ["galleryTab"],
      }),
      makeWidget({
        id: "w_sliders",
        componentType: "parameter_slider",
        interactionRole: "input",
        writesState: ["people", "deadSlider"],
      }),
      makeWidget({
        id: "w_switches",
        componentType: "stepper_toggle_group",
        interactionRole: "input",
        writesState: ["spice", "deadSwitch"],
      }),
      makeWidget({
        id: "w_kpi",
        componentType: "kpi_metric_row",
        readsState: ["people", "spice"],
      }),
    ];

    // Note: w_hidden_gallery is NOT in visibleSections (already pruned by priority policy)
    const visibleSections: LayoutPlanResult["sections"] = [
      {
        id: "s_main",
        title: "主",
        role: "primary_workspace",
        layoutType: "stack",
        slots: [
          { widgetId: "w_orphan_toggle", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          { widgetId: "w_sliders", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          { widgetId: "w_switches", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          { widgetId: "w_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
        ],
      },
    ];

    const baseData: Record<string, Record<string, unknown>> = {
      w_orphan_toggle: {
        stateKey: "galleryTab",
        options: [
          { value: "day", label: "日景" },
          { value: "night", label: "夜景" },
        ],
      },
      w_sliders: {
        sliders: [
          { key: "people", label: "人数", min: 2, max: 10, step: 1 },
          { key: "deadSlider", label: "无用系数", min: 1, max: 5, step: 1 },
        ],
      },
      w_switches: {
        steppers: [],
        toggles: [
          { key: "spice", label: "加辣" },
          { key: "deadSwitch", label: "装饰开关" },
        ],
      },
      w_kpi: { metrics: [{ label: "总肉量", value: "2 kg" }] },
    };

    const script = `
      const n = helpers.num(state.people, 4);
      const sp = helpers.bool(state.spice, false);
      return {
        w_kpi: {
          metrics: [{ label: "总肉量", value: (n * 0.5) + " kg", delta: sp ? "加辣" : "原味" }],
        },
      };
    `;

    const audit = auditControlEffectiveness({
      visibleSections,
      allWidgets: widgets,
      widgetMap: new Map(widgets.map((w) => [w.id, w])),
      initialState: { galleryTab: "day", people: 4, deadSlider: 2, spice: false, deadSwitch: false },
      baseWidgetData: baseData,
      computeProfile: "dynamic_js",
      computeScript: script,
    });

    expect(audit.deadControlIds.has("w_orphan_toggle")).toBe(true);
    expect(audit.deadControlIds.has("w_sliders")).toBe(false);
    expect(
      (audit.prunedControlPayloads.w_sliders?.sliders as Array<{ key: string }>).map(
        (s) => s.key,
      ),
    ).toEqual(["people"]);

    expect(audit.deadControlIds.has("w_switches")).toBe(false);
    expect(
      (audit.prunedControlPayloads.w_switches?.toggles as Array<{ key: string }>).map(
        (t) => t.key,
      ),
    ).toEqual(["spice"]);
  });

  it("preserves controls referenced by an active Route B custom slot code", () => {
    const widgets: WidgetSpec[] = [
      makeWidget({
        id: "w_route_b_toggle",
        componentType: "segmented_toggle",
        interactionRole: "input",
        writesState: ["customLensMode"],
      }),
      makeWidget({ id: "w_kpi", componentType: "kpi_metric_row" }),
    ];

    const audit = auditControlEffectiveness({
      visibleSections: [
        {
          id: "s1",
          title: "s",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_route_b_toggle", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
          ],
        },
      ],
      allWidgets: widgets,
      widgetMap: new Map(widgets.map((w) => [w.id, w])),
      initialState: { customLensMode: "2d" },
      baseWidgetData: {
        w_route_b_toggle: {
          stateKey: "customLensMode",
          options: [
            { value: "2d", label: "2D" },
            { value: "3d", label: "3D" },
          ],
        },
        w_kpi: { metrics: [{ label: "A", value: "1" }] },
      },
      computeProfile: "none",
      activeCustomSlotCode: "window.__AUI_RENDER__ = ({ state }) => { return state.customLensMode; };",
    });

    expect(audit.deadControlIds.has("w_route_b_toggle")).toBe(false);
  });

  it("has ZERO false positives across all built-in real evaluation waves", () => {
    for (const wave of EVAL_WAVES) {
      const bp = buildWaveBlueprint(wave.id);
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
      const baseData = parseWidgetDataMap(bp.dataTrack.widgetData);
      const handled = detectComputeHandledKeysByWidget(
        bp.dataTrack.computeProfile,
        initialState,
        baseData,
        bp.dataTrack.computeScript,
        bp.widgetPlan.widgets,
      );

      const audit = auditControlEffectiveness({
        visibleSections,
        allWidgets: bp.widgetPlan.widgets,
        widgetMap,
        initialState,
        baseWidgetData: baseData,
        computeProfile: bp.dataTrack.computeProfile,
        computeScript: bp.dataTrack.computeScript,
        computeHandledKeysByWidget: handled,
      });

      expect(Array.from(audit.deadControlIds)).toEqual([]);
      expect(Object.keys(audit.prunedControlPayloads)).toEqual([]);
    }
  });
});
