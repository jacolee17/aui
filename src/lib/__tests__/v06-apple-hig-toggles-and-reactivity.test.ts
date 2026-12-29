import { describe, expect, it } from "vitest";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";
import {
  computeControlTargetMap,
  computeWidgetPriorityMap,
  enforceUniversalPriorityLayout,
} from "@/lib/pipeline/priority-engine";
import {
  detectPriceRangeDirective,
  detectSortDirective,
  extractNumericDistanceMeters,
  extractNumericPrice,
  extractNumericRating,
  matchesFocusedEntity,
  normalizeEntityToken,
  resolveReactiveWidgetData,
} from "@/lib/runtime/reactive-bridge";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { WidgetSpec } from "@/lib/schemas/widgets";

describe("v0.6 — Apple HIG Toggle Proximity Placement & Cross-Widget Reactivity", () => {
  it("anchors local P2 segmented_toggle directly above its controlled table in Q3_BRIEF instead of below it", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const q3Intent = structuredClone(bp.intent);
    q3Intent.quadrantAssessment.quadrant = "Q3_BRIEF";
    q3Intent.hardwareAdaptation.hardware = "default";

    const widgets: WidgetSpec[] = [
      {
        id: "w_head",
        componentType: "header_summary",
        title: "中关村日料 Top 4",
        purpose: "摘要",
        priority: "primary",
        interactionRole: "display",
        sizeHint: "full",
        readsState: [],
        writesState: [],
        propsSummary: [],
      },
      {
        id: "w_kpi",
        componentType: "kpi_metric_row",
        title: "核心指标",
        purpose: "均分与人均",
        priority: "primary",
        interactionRole: "display",
        sizeHint: "full",
        readsState: [],
        writesState: [],
        propsSummary: [],
      },
      {
        id: "w_table",
        componentType: "comparison_table",
        title: "四店横评表",
        purpose: "对比评分与人均",
        priority: "secondary",
        interactionRole: "display",
        sizeHint: "full",
        readsState: ["sortBy"],
        writesState: [],
        propsSummary: [],
      },
      {
        id: "w_gallery",
        componentType: "media_gallery",
        title: "门店实拍图集",
        purpose: "看菜品环境",
        priority: "secondary",
        interactionRole: "display",
        sizeHint: "full",
        readsState: [],
        writesState: [],
        propsSummary: [],
      },
      {
        id: "w_sort",
        componentType: "segmented_toggle",
        title: "排序切换",
        purpose: "切换评分或人均排序",
        priority: "secondary",
        interactionRole: "input",
        sizeHint: "full",
        readsState: ["sortBy"],
        writesState: ["sortBy"],
        propsSummary: [],
      },
    ];

    const wp = {
      ...bp.widgetPlan,
      stateModel: [
        {
          key: "sortBy",
          label: "排序方式",
          valueType: "string" as const,
          defaultValue: "评分优先",
          description: "排序切换",
        },
      ],
      widgets,
    };

    const layout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "sec_h",
          title: "摘要",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_head", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
        {
          id: "sec_main",
          title: "主工作区",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
            { widgetId: "w_table", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
            { widgetId: "w_gallery", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
            { widgetId: "w_sort", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };

    const sorted = enforceUniversalPriorityLayout(q3Intent, wp, layout);
    const flatIds = sorted.sections.flatMap((s) => s.slots.map((x) => x.widgetId));
    expect(flatIds).toEqual(["w_head", "w_kpi", "w_sort", "w_table", "w_gallery"]);

    const prioMap = computeWidgetPriorityMap(q3Intent, wp, sorted);
    expect(prioMap.w_sort.drivesWidgetIds).toEqual(["w_table"]);

    const targetMap = computeControlTargetMap(wp, sorted);
    expect(targetMap.get("w_sort")).toEqual(["w_table"]);
  });

  it("relocates a local controls-section toggle directly above its target when unrelated widgets precede the target in primary_workspace", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const intent = structuredClone(bp.intent);
    intent.quadrantAssessment.quadrant = "Q3_BRIEF";
    intent.hardwareAdaptation.hardware = "default";

    const widgets: WidgetSpec[] = [
      { ...bp.widgetPlan.widgets[0], id: "w_head", componentType: "header_summary", priority: "primary", interactionRole: "display", readsState: [], writesState: [] },
      { ...bp.widgetPlan.widgets[0], id: "w_brief", componentType: "markdown_brief", priority: "secondary", interactionRole: "display", readsState: [], writesState: [] },
      { ...bp.widgetPlan.widgets[0], id: "w_cards", componentType: "item_card_grid", priority: "secondary", interactionRole: "display", readsState: ["priceFilter"], writesState: [] },
      { ...bp.widgetPlan.widgets[0], id: "w_filter", componentType: "segmented_toggle", priority: "secondary", interactionRole: "input", readsState: ["priceFilter"], writesState: ["priceFilter"] },
    ];

    const wp = { ...bp.widgetPlan, widgets };
    const layout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "sec_h",
          title: "头",
          role: "header",
          layoutType: "stack",
          slots: [{ widgetId: "w_head", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" }],
        },
        {
          id: "sec_ctrl",
          title: "控参",
          role: "controls",
          layoutType: "stack",
          slots: [{ widgetId: "w_filter", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" }],
        },
        {
          id: "sec_main",
          title: "主区",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_brief", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_cards", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };

    const sorted = enforceUniversalPriorityLayout(intent, wp, layout);
    const flatIds = sorted.sections.flatMap((s) => s.slots.map((x) => x.widgetId));
    // w_filter should move directly above w_cards rather than sitting above unrelated w_brief!
    expect(flatIds).toEqual(["w_head", "w_brief", "w_filter", "w_cards"]);
  });

  it("preserves Glance-first P1 order on Optical HUD while placing P2 local toggle directly above its P2 target", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const hudIntent = structuredClone(bp.intent);
    hudIntent.hardwareAdaptation.hardware = "ai_glasses_rgb";

    const widgets: WidgetSpec[] = [
      { ...bp.widgetPlan.widgets[0], id: "w_head", componentType: "header_summary", priority: "primary", interactionRole: "display", readsState: [], writesState: [] },
      { ...bp.widgetPlan.widgets[0], id: "w_kpi", componentType: "kpi_metric_row", priority: "primary", interactionRole: "display", readsState: [], writesState: [] },
      { ...bp.widgetPlan.widgets[0], id: "w_gallery", componentType: "media_gallery", priority: "secondary", interactionRole: "display", readsState: [], writesState: [] },
      { ...bp.widgetPlan.widgets[0], id: "w_cards", componentType: "item_card_grid", priority: "secondary", interactionRole: "display", readsState: ["sortBy"], writesState: [] },
      { ...bp.widgetPlan.widgets[0], id: "w_sort", componentType: "segmented_toggle", priority: "secondary", interactionRole: "input", readsState: ["sortBy"], writesState: ["sortBy"] },
    ];
    const wp = { ...bp.widgetPlan, widgets };
    const layout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "sec_hud",
          title: "HUD",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_head", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
            { widgetId: "w_gallery", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
            { widgetId: "w_cards", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
            { widgetId: "w_sort", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };

    const sorted = enforceUniversalPriorityLayout(hudIntent, wp, layout);
    const ids = sorted.sections[0].slots.map((s) => s.widgetId);
    // w_sort is anchored immediately above w_cards (the widget it drives), NOT above unrelated w_gallery!
    expect(ids.indexOf("w_sort")).toBe(ids.indexOf("w_cards") - 1);
    expect(ids[0]).toBe("w_head");
    expect(ids[1]).toBe("w_kpi");
  });

  it("parses sort & price-range directives and extracts rating/price/distance metrics accurately", () => {
    expect(detectSortDirective("评分优先")).toEqual({
      metric: "rating",
      direction: "desc",
      label: "评分优先",
    });
    expect(detectSortDirective("人均从低到高")).toEqual({
      metric: "price",
      direction: "asc",
      label: "人均从低到高",
    });
    expect(detectSortDirective("人均从高到低")).toEqual({
      metric: "price",
      direction: "desc",
      label: "人均从高到低",
    });
    expect(detectSortDirective("距离最近")).toEqual({
      metric: "distance",
      direction: "asc",
      label: "距离最近",
    });

    expect(detectPriceRangeDirective("300元以下")).toEqual({ max: 300, label: "300元以下" });
    expect(detectPriceRangeDirective("100-300元")).toEqual({ min: 100, max: 300, label: "100-300元" });
    expect(detectPriceRangeDirective("500元以上")).toEqual({ min: 500, label: "500元以上" });

    expect(extractNumericRating("4.9分 / 必吃榜")).toBe(4.9);
    expect(extractNumericPrice("人均¥156")).toBe(156);
    expect(extractNumericPrice("¥180-220")).toBe(200);
    expect(extractNumericDistanceMeters("步行 5 分钟")).toBe(400);
    expect(extractNumericDistanceMeters("1.2km")).toBe(1200);
  });

  it("live-sorts comparison_table and item_card_grid by rating/price and filters by numeric price range", () => {
    const tableWidget: WidgetSpec = {
      id: "w_table",
      componentType: "comparison_table",
      title: "中关村日料横评",
      purpose: "对比",
      priority: "secondary",
      interactionRole: "display",
      sizeHint: "full",
      readsState: ["sortBy", "budgetRange"],
      writesState: [],
      propsSummary: [],
    };
    const sortToggle: WidgetSpec = {
      id: "w_sort",
      componentType: "segmented_toggle",
      title: "排序",
      purpose: "排序",
      priority: "secondary",
      interactionRole: "input",
      sizeHint: "full",
      readsState: ["sortBy"],
      writesState: ["sortBy"],
      propsSummary: [],
    };

    const rawTable = {
      columns: ["门店", "大众点评评分", "人均消费", "特色"],
      rows: [
        { dimension: "筑底食堂", values: ["4.8分", "¥156", "鹅肝寿司/居酒屋"] },
        { dimension: "松鹤楼Omakase", values: ["4.9分", "¥680", "高端日料/板前"] },
        { dimension: "隐泉日式料理", values: ["4.7分", "¥215", "摩托罗拉卷"] },
      ],
    };

    // 1. Sort by rating DESC
    const byRating = resolveReactiveWidgetData(
      tableWidget,
      rawTable,
      { sortBy: "评分优先", budgetRange: "全部" },
      [sortToggle, tableWidget],
    );
    const ratingRows = byRating.data.rows as Array<{ dimension: string }>;
    expect(ratingRows.map((r) => r.dimension)).toEqual([
      "松鹤楼Omakase",
      "筑底食堂",
      "隐泉日式料理",
    ]);
    expect(byRating.meta?.activeSortLabel).toBe("评分优先");

    // 2. Sort by price ASC
    const byPriceAsc = resolveReactiveWidgetData(
      tableWidget,
      rawTable,
      { sortBy: "人均从低到高", budgetRange: "全部" },
      [sortToggle, tableWidget],
    );
    const priceAscRows = byPriceAsc.data.rows as Array<{ dimension: string }>;
    expect(priceAscRows.map((r) => r.dimension)).toEqual([
      "筑底食堂",
      "隐泉日式料理",
      "松鹤楼Omakase",
    ]);

    // 3. Filter by numeric price range (<= 300) + sort by rating DESC
    const under300 = resolveReactiveWidgetData(
      tableWidget,
      rawTable,
      { sortBy: "评分优先", budgetRange: "300元以下" },
      [sortToggle, tableWidget],
    );
    const under300Rows = under300.data.rows as Array<{ dimension: string }>;
    expect(under300Rows.map((r) => r.dimension)).toEqual([
      "筑底食堂",
      "隐泉日式料理",
    ]);
    expect(under300.meta?.visibleCount).toBe(2);
    expect(under300.meta?.totalCount).toBe(3);

    // 4. Selection state key (e.g. selectedShop) MUST NOT collapse the master table down to 1 row
    const withSelection = resolveReactiveWidgetData(
      { ...tableWidget, readsState: ["sortBy", "budgetRange", "selectedShop"] },
      rawTable,
      { sortBy: "人均从低到高", budgetRange: "全部", selectedShop: "筑底食堂" },
      [sortToggle, tableWidget],
    );
    expect((withSelection.data.rows as unknown[]).length).toBe(3);
    expect(withSelection.meta?.activeSortLabel).toBe("人均从低到高");
    expect(withSelection.meta?.activeFilterTokens).toEqual([]);

    // 5. Filter with 0 matches returns emptyByFilter + filterStateKeys for 1-click reset
    const impossible = resolveReactiveWidgetData(
      tableWidget,
      rawTable,
      { sortBy: "评分优先", budgetRange: "50元以下" },
      [sortToggle, tableWidget],
    );
    expect((impossible.data.rows as unknown[]).length).toBe(0);
    expect(impossible.meta?.emptyByFilter).toBe(true);
    expect(impossible.meta?.filterStateKeys).toContain("budgetRange");
  });

  it("matches focused entities cleanly across tables, cards, galleries, and map stops without false positives", () => {
    expect(normalizeEntityToken("1. 筑底食堂（中关村店）")).toBe("筑底食堂");
    expect(
      matchesFocusedEntity("1. 筑底食堂（中关村店）", ["筑底食堂 · 人均¥156"]),
    ).toBe(true);
    expect(
      matchesFocusedEntity("筑底食堂", ["筑底食堂（食宝街店）", "4.8分"]),
    ).toBe(true);
    expect(
      matchesFocusedEntity("筑底食堂", ["隐泉日式料理", "4.7分"]),
    ).toBe(false);
    expect(matchesFocusedEntity(null, ["筑底食堂"])).toBe(false);
  });
});
