import { describe, expect, it } from "vitest";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";
import {
  analyzeCardComparison,
  analyzeComparisonTable,
  computeRangeBarGeometry,
  getTempRangeGradient,
  parseComparableCell,
  sortComparisonTableRows,
} from "@/lib/runtime/comparison-visuals";
import {
  expandFilterTokenSynonyms,
  matchesFocusedEntityInCollection,
  resolveReactiveWidgetData,
} from "@/lib/runtime/reactive-bridge";

describe("v0.7 — Apple HIG Data Comparison Visuals, Table Sorting & Reactive Bug Fixes", () => {
  it("parses temperature/price ranges and scalar metrics while ignoring dates, hours, phones, and addresses", () => {
    const tempRange = parseComparableCell("10~17°C", "气温");
    expect(tempRange).toMatchObject({
      kind: "range",
      min: 10,
      max: 17,
      unit: "°C",
      domain: "temperature",
    });

    const priceRange = parseComparableCell("¥198-230", "人均");
    expect(priceRange).toMatchObject({
      kind: "range",
      min: 198,
      max: 230,
      unit: "¥",
      domain: "price",
      higherIsBetter: false,
    });

    const rating = parseComparableCell("4.9", "评分");
    expect(rating).toMatchObject({
      kind: "scalar",
      value: 4.9,
      domain: "rating",
      higherIsBetter: true,
    });

    const rain = parseComparableCell("20%", "降水概率");
    expect(rain).toMatchObject({
      kind: "scalar",
      value: 20,
      domain: "rain",
      higherIsBetter: false,
    });

    const dist = parseComparableCell("1.2km", "距离");
    expect(dist).toMatchObject({
      kind: "scalar",
      value: 1200,
      domain: "distance",
      higherIsBetter: false,
    });

    const windSpeed = parseComparableCell("16.4km/h", "风速");
    expect(windSpeed).toMatchObject({
      kind: "scalar",
      value: 16.4,
      unit: "km/h",
      domain: "number",
      higherIsBetter: false,
    });

    // Defensive non-metric guards
    expect(parseComparableCell("2026-12-30", "日期").kind).toBe("text");
    expect(parseComparableCell("11:30-14:00", "营业时间").kind).toBe("text");
    expect(parseComparableCell("中关村大街15号，电话8215 1999", "地址").kind).toBe("text");

    // Apple Weather thermal range bar geometry & gradient
    const geom = computeRangeBarGeometry(10, 17, 6, 19);
    expect(geom.startPct).toBeCloseTo(((10 - 6) / 13) * 100, 1);
    expect(geom.widthPct).toBeCloseTo(((17 - 10) / 13) * 100, 1);
    expect(getTempRangeGradient(6, 19)).toContain("linear-gradient(90deg");
  });

  it("analyzes Entity-Rows comparison tables with right-aligned tabular columns, best-value detection, and numeric column sorting", () => {
    const columns = ["门店", "评分", "人均", "招牌菜"];
    const rows = [
      { dimension: "水木锦堂", values: ["4.5", "¥268", "火焰海螺"] },
      { dimension: "大渔铁板烧", values: ["4.9", "约250元", "鹅肝"] },
      { dimension: "雅玛铁板烧", values: ["4.6", "¥198", "火焰牛排"] },
      { dimension: "悦鲸川", values: ["暂无", "约400元起", "干式熟成牛排"] },
    ];

    const analysis = analyzeComparisonTable(columns, rows);
    expect(analysis.layoutMode).toBe("entity_rows");

    // Col 1: 评分 -> right-aligned scalar, higherIsBetter=true, best=4.9
    expect(analysis.columns[0]).toMatchObject({
      header: "评分",
      kind: "scalar",
      align: "right",
      higherIsBetter: true,
      bestValue: 4.9,
    });
    // Col 2: 人均 -> right-aligned scalar, higherIsBetter=false, best=198
    expect(analysis.columns[1]).toMatchObject({
      header: "人均",
      kind: "scalar",
      align: "right",
      higherIsBetter: false,
      bestValue: 198,
    });
    // Col 3: 招牌菜 -> left-aligned text
    expect(analysis.columns[2]).toMatchObject({
      header: "招牌菜",
      kind: "text",
      align: "left",
    });

    // Click-to-sort by 评分 desc (missing value stays last!)
    const byRatingDesc = sortComparisonTableRows(rows, columns, 1, "desc");
    expect(byRatingDesc.map((r) => r.dimension)).toEqual([
      "大渔铁板烧",
      "雅玛铁板烧",
      "水木锦堂",
      "悦鲸川",
    ]);

    // Click-to-sort by 人均 asc
    const byPriceAsc = sortComparisonTableRows(rows, columns, 2, "asc");
    expect(byPriceAsc.map((r) => r.dimension)).toEqual([
      "雅玛铁板烧",
      "大渔铁板烧",
      "水木锦堂",
      "悦鲸川",
    ]);
  });

  it("detects A vs B Entity-Columns comparison matrices and computes shared range scales & deltas", () => {
    const columns = ["维度", "厦门", "昆明"];
    const rows = [
      { dimension: "气温区间", values: ["10~17°C", "6~19°C"] },
      { dimension: "降水概率", values: ["20%", "6%"] },
      { dimension: "穿衣建议", values: ["带伞防湿凉", "早晚加厚外套"] },
    ];

    const analysis = analyzeComparisonTable(columns, rows);
    expect(analysis.layoutMode).toBe("matrix_vs");
    expect(analysis.entityNames).toEqual(["厦门", "昆明"]);
    expect(analysis.matrixRows).toHaveLength(3);

    const tempRow = analysis.matrixRows![0];
    expect(tempRow.kind).toBe("range");
    expect(tempRow.globalMin).toBe(6);
    expect(tempRow.globalMax).toBe(19);
    expect(tempRow.deltaSummary).toContain("厦门低温高 +4°C");

    const rainRow = analysis.matrixRows![1];
    expect(rainRow.kind).toBe("scalar");
    expect(rainRow.winnerIdx).toBe(1);
    expect(rainRow.deltaSummary).toBe("昆明低 -14%");
  });

  it("elevates 2-city weather item_card_grid to Side-by-Side A vs B comparison with unified-scale bars and deduplicated tags", () => {
    // Exact user screenshot cards for 元旦 (1/1)
    const newYearAnalysis = analyzeCardComparison([
      {
        title: "厦门",
        subtitle: "元旦 10~17°C 小雨/阵雨 20%",
        badge: "更暖",
        tags: ["带伞", "湿凉"],
      },
      {
        title: "昆明",
        subtitle: "元旦 6~19°C 毛毛雨 6%",
        badge: "干冷",
        tags: ["无需带伞", "微雨"],
      },
    ]);

    expect(newYearAnalysis.viewMode).toBe("side_by_side_vs");
    expect(newYearAnalysis.items[0].heroValue).toBe("10~17°C");
    expect(newYearAnalysis.items[1].heroValue).toBe("6~19°C");
    expect(newYearAnalysis.items[0].conditionText).toBe("小雨/阵雨");
    expect(newYearAnalysis.items[1].conditionText).toBe("毛毛雨");

    const tempMetric = newYearAnalysis.metrics.find((m) => m.key === "tempRange");
    expect(tempMetric).toBeDefined();
    expect(tempMetric?.globalMin).toBe(6);
    expect(tempMetric?.globalMax).toBe(19);
    expect(tempMetric?.deltaSummary).toContain("+4°C");

    const rainMetric = newYearAnalysis.metrics.find((m) => m.key === "rainPct");
    expect(rainMetric?.winnerIdx).toBe(1);
    expect(rainMetric?.deltaSummary).toBe("昆明低 -14%");

    // Exact user screenshot cards for 今日实况 (deduplicates 降水24%/0% from bottom tags!)
    const liveAnalysis = analyzeCardComparison([
      {
        title: "厦门实况",
        subtitle: "18°C 体感18°C 有雾 湿度73%",
        badge: "今日",
        tags: ["降水24%", "无需带伞"],
      },
      {
        title: "昆明实况",
        subtitle: "17.8°C 体感13.6°C 局部多云 湿度34%",
        badge: "今日",
        tags: ["降水0%", "无需带伞"],
      },
    ]);

    expect(liveAnalysis.viewMode).toBe("side_by_side_vs");
    expect(liveAnalysis.metrics.map((m) => m.key)).toEqual(
      expect.arrayContaining(["tempScalar", "feelsLike", "rainPct", "humidityPct"]),
    );
    expect(liveAnalysis.items[0].cleanTags).toEqual(["无需带伞"]);
    expect(liveAnalysis.items[1].cleanTags).toEqual(["无需带伞"]);

    // 3+ items with metrics switch to aligned_metric_list
    const diningAnalysis = analyzeCardComparison([
      { title: "大渔铁板烧", subtitle: "4.9分 人均¥250 鹅肝", tags: ["中关村"] },
      { title: "水木锦堂", subtitle: "4.5分 人均¥268 火焰海螺", tags: ["五道口"] },
      { title: "雅玛铁板烧", subtitle: "4.6分 人均¥198 火焰牛排", tags: ["人大店"] },
    ]);
    expect(diningAnalysis.viewMode).toBe("aligned_metric_list");
    expect(diningAnalysis.metrics[0].key).toBe("rating");
    expect(diningAnalysis.metrics[0].entries[0].isBest).toBe(true);
  });

  it("filters 1/1 <-> 元旦 and 今日 <-> 实况 cleanly and prevents false double-focus on 厦门 vs 厦门实况", () => {
    expect(expandFilterTokenSynonyms("1/1")).toContain("元旦");
    expect(expandFilterTokenSynonyms("今日")).toContain("实况");
    expect(expandFilterTokenSynonyms("12/30")).toContain("12月30日");

    const bp = buildWaveBlueprint("wave_q2_dali");
    const toggleWidget = {
      ...bp.widgetPlan.widgets[0],
      id: "w_date_toggle",
      componentType: "segmented_toggle" as const,
      interactionRole: "input" as const,
      readsState: ["dateFocus"],
      writesState: ["dateFocus"],
    };
    const cardWidget = {
      ...bp.widgetPlan.widgets[0],
      id: "w_weather_cards",
      componentType: "item_card_grid" as const,
      interactionRole: "display" as const,
      readsState: ["dateFocus"],
      writesState: [],
    };
    const raw4Cards = {
      items: [
        { title: "厦门", subtitle: "元旦 10~17°C 小雨/阵雨 20%", badge: "更暖", tags: ["带伞", "湿凉"] },
        { title: "昆明", subtitle: "元旦 6~19°C 毛毛雨 6%", badge: "干冷", tags: ["无需带伞", "微雨"] },
        { title: "厦门实况", subtitle: "18°C 体感18°C 有雾 湿度73%", badge: "今日", tags: ["降水24%", "无需带伞"] },
        { title: "昆明实况", subtitle: "17.8°C 体感13.6°C 局部多云 湿度34%", badge: "今日", tags: ["降水0%", "无需带伞"] },
      ],
    };

    // Selecting "1/1" must isolate ONLY the 2 元旦 cards (not all 4!)
    const onJan1 = resolveReactiveWidgetData(
      cardWidget,
      raw4Cards,
      { dateFocus: "1/1" },
      [toggleWidget, cardWidget],
    );
    expect((onJan1.data.items as Array<{ title: string }>).map((x) => x.title)).toEqual([
      "厦门",
      "昆明",
    ]);

    // Selecting "今日" must isolate ONLY the 2 今日实况 cards!
    const onToday = resolveReactiveWidgetData(
      cardWidget,
      raw4Cards,
      { dateFocus: "今日" },
      [toggleWidget, cardWidget],
    );
    expect((onToday.data.items as Array<{ title: string }>).map((x) => x.title)).toEqual([
      "厦门实况",
      "昆明实况",
    ]);

    // viewsMap synonym resolution ("1/1" matches views["元旦"])
    const viewsResolved = resolveReactiveWidgetData(
      cardWidget,
      {
        stateKey: "dateFocus",
        views: {
          元旦: { items: [{ title: "厦门" }, { title: "昆明" }] },
          今日实况: { items: [{ title: "厦门实况" }, { title: "昆明实况" }] },
        },
      },
      { dateFocus: "1/1" },
      [toggleWidget, cardWidget],
    );
    expect((viewsResolved.data.items as Array<{ title: string }>).map((x) => x.title)).toEqual([
      "厦门",
      "昆明",
    ]);

    // Exact-match-first single selection: focusing "厦门" must NOT highlight "厦门实况" in the same widget!
    const peers = ["厦门", "昆明", "厦门实况", "昆明实况"];
    expect(matchesFocusedEntityInCollection("厦门", "厦门", ["厦门"], peers)).toBe(true);
    expect(
      matchesFocusedEntityInCollection("厦门", "厦门实况", ["厦门实况"], peers),
    ).toBe(false);
    // Cross-widget fuzzy focus still works when exact peer isn't present in that sibling widget
    expect(
      matchesFocusedEntityInCollection("厦门实况", "厦门", ["厦门"], ["厦门", "昆明"]),
    ).toBe(true);
  });
});
