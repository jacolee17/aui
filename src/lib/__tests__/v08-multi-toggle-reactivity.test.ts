import { describe, expect, it } from "vitest";
import type { WidgetSpec } from "@/lib/schemas/widgets";
import {
  detectPriceRangeDirective,
  resolveReactiveWidgetData,
} from "@/lib/runtime/reactive-bridge";
import { detectComputeHandledKeysByWidget } from "@/lib/runtime/compute-engine";
import {
  buildStatePerturbations,
  executeDynamicCompute,
  verifyDynamicComputeScript,
} from "@/lib/runtime/dynamic-compute";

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

describe("v0.8 — Multi-Toggle × Multi-Panel Reactivity Hardening", () => {
  it("drives BOTH comparison_table and bar_line_chart across all 6 combinations of 2 toggles (city × date)", () => {
    const cityToggle = makeWidget({
      id: "w_city_toggle",
      componentType: "segmented_toggle",
      interactionRole: "input",
      writesState: ["city"],
    });
    const dateToggle = makeWidget({
      id: "w_date_toggle",
      componentType: "tab_switcher",
      interactionRole: "input",
      writesState: ["date"],
    });
    const tablePanel = makeWidget({
      id: "w_weather_table",
      componentType: "comparison_table",
      readsState: ["city", "date"],
    });
    const chartPanel = makeWidget({
      id: "w_temp_chart",
      componentType: "bar_line_chart",
      readsState: ["city", "date"],
    });

    const allWidgets = [cityToggle, dateToggle, tablePanel, chartPanel];
    const allWidgetData: Record<string, Record<string, unknown>> = {
      w_city_toggle: {
        stateKey: "city",
        options: [
          { value: "compare", label: "两地对比" },
          { value: "kunming", label: "昆明" },
          { value: "xiamen", label: "厦门" },
        ],
      },
      w_date_toggle: {
        stateKey: "date",
        tabs: [
          { id: "today", label: "今日实况" },
          { id: "jan1", label: "1/1 元旦" },
        ],
      },
      // Note: `views` is keyed by readsState[1] (`date`), while `city` slices columns & legend!
      w_weather_table: {
        views: {
          today: {
            columns: ["指标", "昆明", "厦门"],
            rows: [
              { dimension: "气温", values: ["10~18°C", "14~20°C"] },
              { dimension: "降水", values: ["5%", "15%"] },
            ],
          },
          jan1: {
            columns: ["指标", "昆明", "厦门"],
            rows: [
              { dimension: "气温", values: ["6~17°C", "10~19°C"] },
              { dimension: "降水", values: ["10%", "20%"] },
            ],
          },
        },
      },
      w_temp_chart: {
        views: {
          today: {
            legend: ["昆明", "厦门"],
            series: [
              { label: "早晨", value: 10, secondary: 14 },
              { label: "午后", value: 18, secondary: 20 },
            ],
          },
          jan1: {
            legend: ["昆明", "厦门"],
            series: [
              { label: "早晨", value: 6, secondary: 10 },
              { label: "午后", value: 17, secondary: 19 },
            ],
          },
        },
      },
    };

    const cases = [
      {
        city: "compare",
        date: "today",
        expectCols: ["指标", "昆明", "厦门"],
        expectTempRow: ["10~18°C", "14~20°C"],
        expectLegend: ["昆明", "厦门"],
        expectSeriesVals: [
          [10, 14],
          [18, 20],
        ],
      },
      {
        city: "kunming",
        date: "today",
        expectCols: ["指标", "昆明"],
        expectTempRow: ["10~18°C"],
        expectLegend: ["昆明"],
        expectSeriesVals: [
          [10, undefined],
          [18, undefined],
        ],
      },
      {
        city: "xiamen",
        date: "today",
        expectCols: ["指标", "厦门"],
        expectTempRow: ["14~20°C"],
        expectLegend: ["厦门"],
        expectSeriesVals: [
          [14, undefined],
          [20, undefined],
        ],
      },
      {
        city: "compare",
        date: "jan1",
        expectCols: ["指标", "昆明", "厦门"],
        expectTempRow: ["6~17°C", "10~19°C"],
        expectLegend: ["昆明", "厦门"],
        expectSeriesVals: [
          [6, 10],
          [17, 19],
        ],
      },
      {
        city: "kunming",
        date: "jan1",
        expectCols: ["指标", "昆明"],
        expectTempRow: ["6~17°C"],
        expectLegend: ["昆明"],
        expectSeriesVals: [
          [6, undefined],
          [17, undefined],
        ],
      },
      {
        city: "xiamen",
        date: "jan1",
        expectCols: ["指标", "厦门"],
        expectTempRow: ["10~19°C"],
        expectLegend: ["厦门"],
        expectSeriesVals: [
          [10, undefined],
          [19, undefined],
        ],
      },
    ];

    for (const c of cases) {
      const state = { city: c.city, date: c.date };
      const tbl = resolveReactiveWidgetData(
        tablePanel,
        allWidgetData.w_weather_table,
        state,
        allWidgets,
        allWidgetData,
      );
      expect(tbl.data.columns).toEqual(c.expectCols);
      const rows = tbl.data.rows as Array<{ dimension: string; values: string[] }>;
      expect(rows[0].values).toEqual(c.expectTempRow);

      const chart = resolveReactiveWidgetData(
        chartPanel,
        allWidgetData.w_temp_chart,
        state,
        allWidgets,
        allWidgetData,
      );
      expect(chart.data.legend).toEqual(c.expectLegend);
      const series = chart.data.series as Array<{ value: number; secondary?: number }>;
      expect(series.map((s) => [s.value, s.secondary])).toEqual(c.expectSeriesVals);
    }
  });

  it("resolves composite-key views and 2-level nested views across 2 toggles", () => {
    const t1 = makeWidget({
      id: "t1",
      componentType: "segmented_toggle",
      interactionRole: "input",
      writesState: ["city"],
    });
    const t2 = makeWidget({
      id: "t2",
      componentType: "segmented_toggle",
      interactionRole: "input",
      writesState: ["period"],
    });
    const panelComposite = makeWidget({
      id: "p_comp",
      componentType: "kpi_metric_row",
      readsState: ["city", "period"],
    });
    const panelNested = makeWidget({
      id: "p_nested",
      componentType: "alert_callout",
      readsState: ["city", "period"],
    });
    const allWidgets = [t1, t2, panelComposite, panelNested];
    const allData: Record<string, Record<string, unknown>> = {
      t1: {
        stateKey: "city",
        options: [
          { value: "km", label: "昆明" },
          { value: "xm", label: "厦门" },
        ],
      },
      t2: {
        stateKey: "period",
        options: [
          { value: "today", label: "今日" },
          { value: "nyd", label: "元旦" },
        ],
      },
      p_comp: {
        views: {
          "昆明_今日": { metrics: [{ label: "气温", value: "18°C" }] },
          "昆明_元旦": { metrics: [{ label: "气温", value: "17°C" }] },
          "厦门_今日": { metrics: [{ label: "气温", value: "20°C" }] },
          "厦门_元旦": { metrics: [{ label: "气温", value: "19°C" }] },
        },
      },
      p_nested: {
        views: {
          昆明: {
            今日: { severity: "info", title: "昆明今日", message: "晴朗干燥" },
            元旦: { severity: "warning", title: "昆明元旦", message: "早晚温差大" },
          },
          厦门: {
            今日: { severity: "info", title: "厦门今日", message: "海风舒适" },
            元旦: { severity: "warning", title: "厦门元旦", message: "微雨带伞" },
          },
        },
      },
    };

    const resComp = resolveReactiveWidgetData(
      panelComposite,
      allData.p_comp,
      { city: "xm", period: "nyd" },
      allWidgets,
      allData,
    );
    expect((resComp.data.metrics as Array<{ value: string }>)[0].value).toBe("19°C");

    const resNested = resolveReactiveWidgetData(
      panelNested,
      allData.p_nested,
      { city: "km", period: "nyd" },
      allWidgets,
      allData,
    );
    expect(resNested.data.title).toBe("昆明元旦");
    expect(resNested.data.message).toBe("早晚温差大");
  });

  it("recovers when Phase 2 forgets to list Toggle 2 in Panel 2 readsState without emptying unrelated panels", () => {
    const cityToggle = makeWidget({
      id: "w_city",
      componentType: "segmented_toggle",
      interactionRole: "input",
      writesState: ["city"],
    });
    const dateToggle = makeWidget({
      id: "w_date",
      componentType: "tab_switcher",
      interactionRole: "input",
      writesState: ["date"],
    });
    // Panel 2 ONLY declared readsState: ["date"] — forgot "city"!
    const chartMissingCity = makeWidget({
      id: "w_chart",
      componentType: "bar_line_chart",
      readsState: ["date"],
    });
    // Multi-dimension table with both city and date in column headers
    const multiColTable = makeWidget({
      id: "w_table",
      componentType: "comparison_table",
      readsState: ["city"], // forgot "date"!
    });
    const kpiPanel = makeWidget({
      id: "w_kpi",
      componentType: "kpi_metric_row",
      readsState: ["date"], // forgot "city"!
    });

    const allWidgets = [
      cityToggle,
      dateToggle,
      chartMissingCity,
      multiColTable,
      kpiPanel,
    ];
    const allData: Record<string, Record<string, unknown>> = {
      w_city: {
        stateKey: "city",
        options: [
          { value: "all", label: "全部" },
          { value: "km", label: "昆明" },
          { value: "xm", label: "厦门" },
        ],
      },
      w_date: {
        stateKey: "date",
        tabs: [
          { id: "all", label: "全部日期" },
          { id: "1/1", label: "1/1 元旦" },
        ],
      },
      w_chart: {
        legend: ["昆明", "厦门"],
        series: [
          { label: "12/30 今日", value: 18, secondary: 20 },
          { label: "1/1 元旦", value: 17, secondary: 19 },
        ],
      },
      w_table: {
        columns: ["维度", "昆明今日", "昆明元旦", "厦门今日", "厦门元旦"],
        rows: [{ dimension: "气温", values: ["18°C", "17°C", "20°C", "19°C"] }],
      },
      w_kpi: {
        items: [
          { label: "昆明元旦气温", value: "6~17°C" },
          { label: "厦门元旦气温", value: "10~19°C" },
        ],
      },
    };

    const state = { city: "xm", date: "1/1" };

    // Chart updates BOTH legend ("厦门") AND x-axis ("1/1 元旦")!
    const chartRes = resolveReactiveWidgetData(
      chartMissingCity,
      allData.w_chart,
      state,
      allWidgets,
      allData,
    );
    expect(chartRes.data.legend).toEqual(["厦门"]);
    expect(chartRes.data.series).toEqual([{ label: "1/1 元旦", value: 19 }]);

    // Table slices BOTH "厦门" AND "元旦" across multi-pass column slicing!
    const tableRes = resolveReactiveWidgetData(
      multiColTable,
      allData.w_table,
      state,
      allWidgets,
      allData,
    );
    expect(tableRes.data.columns).toEqual(["维度", "厦门元旦"]);
    expect(
      (tableRes.data.rows as Array<{ values: string[] }>)[0].values,
    ).toEqual(["19°C"]);

    // KPI row (even with `items` alias instead of `metrics`) slices to 厦门!
    const kpiRes = resolveReactiveWidgetData(
      kpiPanel,
      allData.w_kpi,
      state,
      allWidgets,
      allData,
    );
    expect(kpiRes.data.items).toEqual([{ label: "厦门元旦气温", value: "10~19°C" }]);
  });

  it("resolves English slug sort & budget filter tokens via control labels and allows explicit selectedPlace toggle", () => {
    const sortToggle = makeWidget({
      id: "w_sort",
      componentType: "segmented_toggle",
      interactionRole: "input",
      writesState: ["sortMode"],
    });
    const budgetFilter = makeWidget({
      id: "w_budget",
      componentType: "filter_bar",
      interactionRole: "input",
      writesState: ["budgetTier"],
    });
    const placeToggle = makeWidget({
      id: "w_place",
      componentType: "segmented_toggle",
      interactionRole: "input",
      writesState: ["selectedPlace"],
    });
    const grid = makeWidget({
      id: "w_grid",
      componentType: "item_card_grid",
      readsState: ["sortMode", "budgetTier"],
    });
    const brief = makeWidget({
      id: "w_brief",
      componentType: "markdown_brief",
      readsState: ["selectedPlace"],
    });

    const allWidgets = [sortToggle, budgetFilter, placeToggle, grid, brief];
    const allData: Record<string, Record<string, unknown>> = {
      w_sort: {
        stateKey: "sortMode",
        options: [
          { value: "default", label: "综合" },
          { value: "cheap_first", label: "人均从低到高" },
        ],
      },
      w_budget: {
        facets: [
          {
            key: "budgetTier",
            label: "预算",
            options: [
              { value: "any", label: "全部" },
              { value: "low_cap", label: "300元以下" },
            ],
          },
        ],
      },
      w_place: {
        stateKey: "selectedPlace",
        options: [
          { value: "all", label: "全部" },
          { value: "km", label: "昆明" },
          { value: "xm", label: "厦门" },
        ],
      },
      w_grid: {
        items: [
          { title: "高级铁板烧", subtitle: "人均 ¥480 · 评分 4.9" },
          { title: "大渔铁板烧", subtitle: "人均 ¥250 · 评分 4.8" },
          { title: "雅玛铁板烧", subtitle: "人均 ¥198 · 评分 4.6" },
        ],
      },
      w_brief: {
        bullets: [
          "昆明元旦晴朗干燥，紫外线强建议墨镜",
          "厦门元旦海风微凉，鼓浪屿建议早班船",
        ],
      },
    };

    const gridRes = resolveReactiveWidgetData(
      grid,
      allData.w_grid,
      { sortMode: "cheap_first", budgetTier: "low_cap" },
      allWidgets,
      allData,
    );
    const items = gridRes.data.items as Array<{ title: string }>;
    expect(items.map((i) => i.title)).toEqual(["雅玛铁板烧", "大渔铁板烧"]);
    expect(gridRes.meta?.activeSortLabel).toBe("人均从低到高");
    expect(gridRes.meta?.activeFilterTokens).toEqual(["300元以下"]);

    // Explicit toggle writing `selectedPlace` MUST filter `markdown_brief` bullets
    const briefRes = resolveReactiveWidgetData(
      brief,
      allData.w_brief,
      { selectedPlace: "km" },
      allWidgets,
      allData,
    );
    expect(briefRes.data.bullets).toEqual([
      "昆明元旦晴朗干燥，紫外线强建议墨镜",
    ]);

    // Meanwhile an UNCONTROLLED row-click `selectedShop` key must still be skipped
    const uncontrolledTable = makeWidget({
      id: "w_uncontrolled",
      componentType: "item_card_grid",
      readsState: ["selectedShop"],
    });
    const noCollapse = resolveReactiveWidgetData(
      uncontrolledTable,
      allData.w_grid,
      { selectedShop: "大渔铁板烧" },
      [uncontrolledTable],
      { w_uncontrolled: allData.w_grid },
    );
    expect((noCollapse.data.items as unknown[]).length).toBe(3);
  });

  it("chains timeline days / map routes switching with a 2nd toggle filter cleanly", () => {
    const dayTabs = makeWidget({
      id: "w_days",
      componentType: "tab_switcher",
      interactionRole: "input",
      writesState: ["activeDay"],
    });
    const moodToggle = makeWidget({
      id: "w_mood",
      componentType: "segmented_toggle",
      interactionRole: "input",
      writesState: ["sceneType"],
    });
    const timeline = makeWidget({
      id: "w_timeline",
      componentType: "timeline_schedule",
      readsState: ["activeDay", "sceneType"],
    });
    const map = makeWidget({
      id: "w_map",
      componentType: "map_route_placeholder",
      readsState: ["activeDay", "sceneType"],
    });
    const allWidgets = [dayTabs, moodToggle, timeline, map];
    const allData: Record<string, Record<string, unknown>> = {
      w_days: {
        stateKey: "activeDay",
        tabs: [
          { id: "day1", label: "Day 1" },
          { id: "day2", label: "Day 2" },
        ],
      },
      w_mood: {
        stateKey: "sceneType",
        options: [
          { value: "all", label: "全部" },
          { value: "indoor", label: "室内" },
          { value: "outdoor", label: "户外" },
        ],
      },
      w_timeline: {
        days: {
          day1: [
            { time: "09:00", title: "洱海骑行", note: "户外环海" },
            { time: "14:00", title: "美术馆下午茶", note: "室内避晒" },
          ],
          day2: [
            { time: "09:30", title: "苍山徒步", note: "户外登高" },
            { time: "15:00", title: "扎染工坊", note: "室内手作" },
          ],
        },
      },
      w_map: {
        routes: {
          day1: [
            { name: "才村码头", note: "户外起点", lat: 25.7, lng: 100.18 },
            { name: "先锋书店", note: "室内阅读", lat: 25.72, lng: 100.19 },
          ],
          day2: [
            { name: "感通索道", note: "户外缆车", lat: 25.67, lng: 100.14 },
            { name: "周城扎染馆", note: "室内体验", lat: 25.88, lng: 100.11 },
          ],
        },
      },
    };

    const tlRes = resolveReactiveWidgetData(
      timeline,
      allData.w_timeline,
      { activeDay: "day2", sceneType: "indoor" },
      allWidgets,
      allData,
    );
    expect((tlRes.data.items as Array<{ title: string }>).map((i) => i.title)).toEqual([
      "扎染工坊",
    ]);

    const mapRes = resolveReactiveWidgetData(
      map,
      allData.w_map,
      { activeDay: "day2", sceneType: "outdoor" },
      allWidgets,
      allData,
    );
    expect((mapRes.data.stops as Array<{ name: string }>).map((s) => s.name)).toEqual([
      "感通索道",
    ]);
  });

  it("strips stale static views in executeDynamicCompute so fresh 2-toggle computeScript output is never clobbered", () => {
    const baseData: Record<string, Record<string, unknown>> = {
      w_t1: {
        options: [
          { value: "km", label: "昆明" },
          { value: "xm", label: "厦门" },
        ],
      },
      w_t2: {
        stateKey: "date",
        tabs: [
          { id: "today", label: "今日" },
          { id: "jan1", label: "元旦" },
        ],
      },
      w_table: {
        // Stale single-key static views left in baseWidgetData
        views: {
          today: {
            columns: ["维度", "旧数据"],
            rows: [{ dimension: "气温", values: ["STALE"] }],
          },
        },
        columns: ["维度", "昆明", "厦门"],
        rows: [{ dimension: "气温", values: ["10~18°C", "14~20°C"] }],
      },
    };

    const widgets = [
      makeWidget({
        id: "w_t1",
        componentType: "segmented_toggle",
        interactionRole: "input",
        writesState: ["city"],
      }),
      makeWidget({
        id: "w_t2",
        componentType: "tab_switcher",
        interactionRole: "input",
        writesState: ["date"],
      }),
      makeWidget({
        id: "w_table",
        componentType: "comparison_table",
        readsState: ["city", "date"],
      }),
    ];

    const script = `
      const isJan1 = state.date === "jan1";
      const val = state.city === "xm"
        ? (isJan1 ? "10~19°C" : "14~20°C")
        : (isJan1 ? "6~17°C" : "10~18°C");
      return {
        w_table: {
          columns: ["维度", state.city === "xm" ? "厦门" : "昆明"],
          rows: [{ dimension: isJan1 ? "元旦气温" : "今日气温", values: [val] }],
        },
      };
    `;

    const exec = executeDynamicCompute(script, { city: "xm", date: "today" }, baseData);
    expect(exec.ok).toBe(true);
    // Stale `views` MUST be stripped from merged payload!
    expect(exec.data.w_table.views).toBeUndefined();

    // Downstream reactive-bridge must keep fresh computeScript rows instead of stale "STALE"
    const finalRes = resolveReactiveWidgetData(
      widgets[2],
      exec.data.w_table,
      { city: "xm", date: "today" },
      widgets,
      exec.data,
    );
    expect(finalRes.data.rows).toEqual([{ dimension: "今日气温", values: ["14~20°C"] }]);

    // buildStatePerturbations falls back to widget.writesState[0] when payload.stateKey is omitted (w_t1)
    const probes = buildStatePerturbations({ city: "km", date: "today" }, baseData, widgets);
    expect(probes.map((p) => p.key)).toEqual(["city", "date"]);

    const verified = verifyDynamicComputeScript(
      script,
      { city: "km", date: "today" },
      baseData,
      widgets,
    );
    expect(verified.valid).toBe(true);
    expect(verified.reactiveVerified).toBe(true);
    expect(verified.testedStateKeys).toEqual(["city", "date"]);
  });

  it("never misclassifies calendar date labels like '元旦 (01-01)' or '今日 (12-30)' as price ranges", () => {
    expect(detectPriceRangeDirective("元旦 (01-01)")).toBeNull();
    expect(detectPriceRangeDirective("今日 (12-30)")).toBeNull();
    expect(detectPriceRangeDirective("01-01")).toBeNull();
    expect(detectPriceRangeDirective("2026-12-30")).toBeNull();

    // Legitimate price ranges still match cleanly
    expect(detectPriceRangeDirective("100-300元")).toMatchObject({ min: 100, max: 300 });
    expect(detectPriceRangeDirective("¥150~300")).toMatchObject({ min: 150, max: 300 });
    expect(detectPriceRangeDirective("200-500")).toMatchObject({ min: 200, max: 500 });
    expect(detectPriceRangeDirective("300元以下")).toMatchObject({ max: 300 });
  });

  it("prevents reactive-bridge from double-filtering computeScript-owned panels while still rescuing unhandled toggles on sibling panels", () => {
    const filterBar = makeWidget({
      id: "w_filter",
      componentType: "filter_bar",
      interactionRole: "input",
      writesState: ["city", "compareCity", "dateMode"],
    });
    const kpiPanel = makeWidget({
      id: "w_kpi",
      componentType: "kpi_metric_row",
      readsState: ["city", "compareCity", "dateMode"],
    });
    const comparePanel = makeWidget({
      id: "w_compare",
      componentType: "comparison_table",
      readsState: ["city", "compareCity", "dateMode"],
    });
    const chartPanel = makeWidget({
      id: "w_chart",
      componentType: "bar_line_chart",
      readsState: ["city", "dateMode"],
    });
    const widgets = [filterBar, kpiPanel, comparePanel, chartPanel];

    const initialState = { city: "昆明", compareCity: "厦门", dateMode: "今日" };
    const baseData: Record<string, Record<string, unknown>> = {
      w_filter: {
        facets: [
          {
            key: "city",
            label: "主城市",
            options: [
              { value: "昆明", label: "昆明" },
              { value: "厦门", label: "厦门" },
            ],
          },
          {
            key: "compareCity",
            label: "对比城市",
            options: [
              { value: "厦门", label: "厦门" },
              { value: "昆明", label: "昆明" },
            ],
          },
          {
            key: "dateMode",
            label: "日期",
            options: [
              { value: "今日", label: "今日 (12-30)" },
              { value: "元旦", label: "元旦 (01-01)" },
            ],
          },
        ],
      },
      w_kpi: { metrics: [] },
      w_compare: { columns: ["维度", "昆明", "厦门"], rows: [] },
      w_chart: { legend: ["最高温", "最低温"], series: [] },
    };

    // Mirrors real LLM computeScript: w_kpi & w_compare read ALL 3 toggles,
    // while w_chart only branches on `city` (forgetting `dateMode`!)
    const script = `
      const city = helpers.str(state.city, "昆明");
      const compareCity = helpers.str(state.compareCity, "厦门");
      const dateMode = helpers.str(state.dateMode, "今日");
      const temps = {
        "昆明": { "今日": 16.7, "元旦": 19 },
        "厦门": { "今日": 15, "元旦": 18 },
      };
      const tA = temps[city]?.[dateMode] ?? 16.7;
      const tB = temps[compareCity]?.[dateMode] ?? 15;
      return {
        w_kpi: {
          metrics: [
            { label: city + " 当前气温", value: tA + "°C" },
            { label: compareCity + " 当前气温", value: tB + "°C" },
            { label: "两地温差", value: Math.abs(tA - tB) + "°C" },
          ],
        },
        w_compare: {
          columns: ["维度", city, compareCity],
          rows: [{ dimension: "气温", values: [tA + "°C", tB + "°C"] }],
        },
        w_chart: {
          legend: ["最高温", "最低温"],
          series: city === "厦门"
            ? [
                { label: "12-30", value: 20, secondary: 12 },
                { label: "01-01", value: 18, secondary: 9 },
              ]
            : [
                { label: "12-30", value: 21, secondary: 9 },
                { label: "01-01", value: 19, secondary: 6 },
              ],
        },
      };
    `;

    const handledByWidget = detectComputeHandledKeysByWidget(
      "dynamic_js",
      initialState,
      baseData,
      script,
      widgets,
    );

    expect(Array.from(handledByWidget.w_kpi ?? []).sort()).toEqual([
      "city",
      "compareCity",
      "dateMode",
    ]);
    expect(Array.from(handledByWidget.w_compare ?? []).sort()).toEqual([
      "city",
      "compareCity",
      "dateMode",
    ]);
    // w_chart only varied on `city`, NOT `dateMode`!
    expect(Array.from(handledByWidget.w_chart ?? [])).toEqual(["city"]);

    // Now simulate clicking `dateMode = "元旦"` with `city = "昆明"`, `compareCity = "厦门"`
    const nextState = { city: "昆明", compareCity: "厦门", dateMode: "元旦" };
    const exec = executeDynamicCompute(script, nextState, baseData);
    expect(exec.ok).toBe(true);

    // 1. w_kpi keeps ALL 3 cards intact (NOT collapsed to 1/3!)
    const kpiRes = resolveReactiveWidgetData(
      kpiPanel,
      exec.data.w_kpi,
      nextState,
      widgets,
      exec.data,
      handledByWidget.w_kpi,
    );
    expect((kpiRes.data.metrics as unknown[]).length).toBe(3);
    expect(kpiRes.meta).toBeNull();

    // 2. w_compare keeps BOTH city columns intact (NOT sliced to 1 column!)
    const compareRes = resolveReactiveWidgetData(
      comparePanel,
      exec.data.w_compare,
      nextState,
      widgets,
      exec.data,
      handledByWidget.w_compare,
    );
    expect(compareRes.data.columns).toEqual(["维度", "昆明", "厦门"]);
    expect(compareRes.meta).toBeNull();

    // 3. w_chart gets rescued by reactive-bridge on `dateMode = "元旦"` -> narrows to `01-01`!
    const chartRes = resolveReactiveWidgetData(
      chartPanel,
      exec.data.w_chart,
      nextState,
      widgets,
      exec.data,
      handledByWidget.w_chart,
    );
    expect(chartRes.data.series).toEqual([
      { label: "01-01", value: 19, secondary: 6 },
    ]);
    expect(chartRes.meta?.activeFilterTokens).toEqual(["元旦 (01-01)"]);
  });
});
