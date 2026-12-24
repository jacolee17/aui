import { describe, expect, it } from "vitest";
import {
  APPLE_HIG_CATEGORY_LABELS,
  APPLE_HIG_GAP_CANDIDATES,
  WIDGET_CATALOG,
  WIDGET_CATALOG_MAP,
  WIDGET_TYPES,
  formatCatalogForPrompt,
  formatCompactCatalogForPrompt,
} from "@/lib/catalog/components";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";
import { buildPhase2Bundle } from "@/lib/pipeline/phase2-contract";
import { widgetPlanNeedsDynamicCompute } from "@/lib/prompts/data-track-prompt";
import { verifyDynamicComputeScript } from "@/lib/runtime/dynamic-compute";
import {
  computeScaleBar,
  haversineKm,
  projectMapStops,
} from "@/lib/runtime/map-projection";

describe("Apple HIG catalog alignment", () => {
  it("maps every single widget in WIDGET_CATALOG (25 total) to Apple HIG metadata", () => {
    expect(WIDGET_TYPES.length).toBe(25);
    expect(WIDGET_CATALOG.length).toBe(25);

    for (const entry of WIDGET_CATALOG) {
      expect(APPLE_HIG_CATEGORY_LABELS[entry.appleHigCategory]).toBeTruthy();
      expect(entry.appleHigComponents.length).toBeGreaterThan(0);
      expect(["navigation_control", "content_surface"]).toContain(
        entry.liquidGlassLayer,
      );
      expect(entry.higDesignNote.trim().length).toBeGreaterThan(8);
    }
  });

  it("propagates Apple HIG bindings in Phase 2 contract and prompt catalog", () => {
    const dali = buildWaveBlueprint("wave_q2_dali");
    const bundle = buildPhase2Bundle(dali);
    const mapBinding = bundle.componentBindings.find(
      (b) => b.componentType === "map_route_placeholder",
    );
    expect(mapBinding).toBeDefined();
    expect(mapBinding?.appleHigCategory).toBe("Content");
    expect(mapBinding?.appleHigComponents).toContain("Map View (MapKit)");

    const fullCatalogText = formatCatalogForPrompt();
    const compactCatalogText = formatCompactCatalogForPrompt();
    expect(fullCatalogText).toContain("Apple HIG: Map View (MapKit)");

    const newHigTypes = [
      "stepper_toggle_group",
      "date_time_picker",
      "disclosure_sheet",
      "media_gallery",
      "gauge_activity_ring",
    ] as const;
    for (const type of newHigTypes) {
      expect(WIDGET_CATALOG_MAP[type]).toBeDefined();
      expect(fullCatalogText).toContain(`\`${type}\``);
      expect(compactCatalogText).toContain(`\`${type}\``);
    }
  });

  it("marks all 5 Apple HIG gap candidates as implemented in the 25-widget library", () => {
    expect(APPLE_HIG_GAP_CANDIDATES).toHaveLength(5);
    for (const gap of APPLE_HIG_GAP_CANDIDATES) {
      expect(gap.status).toBe("implemented");
      expect(WIDGET_TYPES).toContain(gap.proposedType);
      expect(WIDGET_CATALOG_MAP[gap.proposedType]).toBeDefined();
    }
  });

  it("supports dynamic JS reactivity probes for stepper_toggle_group and date_time_picker", () => {
    const needsDynamic = widgetPlanNeedsDynamicCompute({
      summary: "餐厅预订与目标环联动",
      stateModel: [
        { key: "guests", valueType: "number", defaultValue: "4", label: "人数", description: "用餐人数" },
        { key: "sugarFree", valueType: "boolean", defaultValue: "true", label: "无糖饮品", description: "切换饮品糖分" },
        { key: "bookingDate", valueType: "string", defaultValue: "2026-12-26", label: "预订日期", description: "选择日期" },
        { key: "bookingSlot", valueType: "string", defaultValue: "18:30", label: "时段", description: "选择包厢时段" },
      ],
      dataContract: {
        computeEngine: "browser_js",
        outputFields: [
          {
            key: "rings",
            label: "目标达标环",
            shape: "Array<{label,value,max}>",
            consumedByWidgets: ["w_rings"],
          },
        ],
      },
      widgets: [
        {
          id: "w_controls",
          componentType: "stepper_toggle_group",
          title: "人数与偏好",
          purpose: "微调人数与无糖饮品",
          priority: "primary",
          interactionRole: "input",
          sizeHint: "compact",
          readsState: ["guests", "sugarFree"],
          writesState: ["guests", "sugarFree"],
          propsSummary: [{ key: "steppers", value: "guests" }],
        },
        {
          id: "w_datetime",
          componentType: "date_time_picker",
          title: "预订日期与时段",
          purpose: "选择日期与包厢时段",
          priority: "primary",
          interactionRole: "input",
          sizeHint: "compact",
          readsState: ["bookingDate", "bookingSlot"],
          writesState: ["bookingDate", "bookingSlot"],
          propsSummary: [{ key: "stateKey", value: "bookingDate" }],
        },
        {
          id: "w_rings",
          componentType: "gauge_activity_ring",
          title: "营养与预算目标环",
          purpose: "展示热量与预算达成率",
          priority: "primary",
          interactionRole: "display",
          sizeHint: "medium",
          readsState: ["guests", "sugarFree", "bookingDate", "bookingSlot"],
          writesState: [],
          propsSummary: [{ key: "style", value: "ring" }],
        },
      ],
      omittedConsiderations: [],
    });
    expect(needsDynamic).toBe(true);

    const script = `
      const guests = helpers.clamp(helpers.num(state.guests, 4), 1, 12);
      const sugarFree = helpers.bool(state.sugarFree, true);
      const slot = helpers.str(state.bookingSlot, "18:30");
      const kcal = guests * (sugarFree ? 420 : 540) + (slot === "20:00" ? 60 : 0);
      return {
        w_rings: {
          centerValue: helpers.fmt(kcal) + " kcal",
          centerLabel: helpers.str(state.bookingDate, "2026-12-26"),
          rings: [
            { label: "热量控制", value: kcal, max: 3000, unit: "kcal", tone: kcal > 2600 ? "warning" : "positive" }
          ]
        }
      };
    `;

    const checkStepper = verifyDynamicComputeScript(
      script,
      { guests: 4, sugarFree: true, bookingDate: "2026-12-26", bookingSlot: "18:30" },
      {
        w_controls: {
          steppers: [{ key: "guests", label: "人数", min: 1, max: 12, step: 1, unit: "人" }],
          toggles: [{ key: "sugarFree", label: "无糖饮品" }],
        },
        w_rings: {},
      },
    );
    expect(checkStepper.valid).toBe(true);
    expect(checkStepper.reactiveVerified).toBe(true);
    expect(checkStepper.testedStateKeys).toContain("guests");
    expect(checkStepper.testedStateKeys).toContain("sugarFree");

    const checkDate = verifyDynamicComputeScript(
      script,
      { guests: 4, sugarFree: true, bookingDate: "2026-12-26", bookingSlot: "18:30" },
      {
        w_datetime: {
          stateKey: "bookingDate",
          timeStateKey: "bookingSlot",
          quickPresets: [
            { label: "周六", value: "2026-12-26" },
            { label: "周日", value: "2026-12-27" },
          ],
          timeSlots: ["18:30", "20:00"],
        },
        w_rings: {},
      },
    );
    expect(checkDate.valid).toBe(true);
    expect(checkDate.reactiveVerified).toBe(true);
    expect(checkDate.testedStateKeys).toContain("bookingDate");
    expect(checkDate.testedStateKeys).toContain("bookingSlot");
  });
});

describe("Interactive 2D Map projection engine", () => {
  it("computes accurate Haversine distance between Dali Old Town and Xizhou", () => {
    const km = haversineKm(25.691, 100.163, 25.851, 100.133);
    expect(km).toBeGreaterThan(17);
    expect(km).toBeLessThan(19);
  });

  it("projects real WGS84 stops and water polygons in geo mode with scale bar", () => {
    const res = projectMapStops(
      [
        { order: 1, name: "龙龛码头", area: "日出", lat: 25.698, lng: 100.184 },
        { order: 2, name: "才村生态廊道", area: "骑行", lat: 25.722, lng: 100.183 },
        { order: 3, name: "磻溪 S 湾", area: "旅拍", lat: 25.768, lng: 100.167 },
      ],
      {
        width: 440,
        height: 268,
        waterFeatures: [
          {
            label: "洱海",
            points: [
              { lat: 25.78, lng: 100.22 },
              { lat: 25.70, lng: 100.22 },
              { lat: 25.70, lng: 100.19 },
            ],
          },
        ],
      },
    );

    expect(res.mode).toBe("geo");
    expect(res.stops).toHaveLength(3);
    expect(res.stops[0].legKm).toBeNull();
    expect(res.stops[1].legKm).toBeGreaterThan(2);
    expect(res.stops[2].legKm).toBeGreaterThan(4);
    expect(res.totalKm).toBeGreaterThan(7);
    expect(res.waterFeatures).toHaveLength(1);
    expect(res.waterFeatures[0].label).toBe("洱海");

    // North-most stop (Panxi) must sit higher (smaller SVG y) than south-most (Longkan)
    expect(res.stops[2].py).toBeLessThan(res.stops[0].py);

    const scale = computeScaleBar(res.kmPerUnit, 1);
    expect(scale).not.toBeNull();
    expect(scale?.label).toMatch(/(km|m)$/);
  });

  it("supports planar 0~100 coordinates and graceful synthetic fallback", () => {
    const planar = projectMapStops([
      { order: 1, name: "入口", x: 10, y: 20 },
      { order: 2, name: "主展厅", x: 80, y: 75 },
    ]);
    expect(planar.mode).toBe("planar");
    expect(planar.stops[1].px).toBeGreaterThan(planar.stops[0].px);
    expect(planar.stops[1].py).toBeGreaterThan(planar.stops[0].py);

    const synthetic = projectMapStops([
      { order: 1, name: "第一站", area: "片区A" },
      { order: 2, name: "第二站", area: "片区B" },
      { order: 3, name: "第三站", area: "片区C" },
    ]);
    expect(synthetic.mode).toBe("synthetic");
    expect(synthetic.totalKm).toBeNull();
    expect(synthetic.stops[2].px).toBeGreaterThan(synthetic.stops[0].px);
  });

  it("verifies wave_q2_dali supplies real lat/lng across all 4 days", () => {
    const dali = buildWaveBlueprint("wave_q2_dali");
    const routeEntry = dali.dataTrack.widgetData.find(
      (w) => w.widgetId === "w_route_map",
    );
    expect(routeEntry).toBeDefined();
    const parsed = JSON.parse(routeEntry!.payloadJson) as {
      routes: Record<string, Array<{ lat?: number; lng?: number }>>;
      waterFeatures?: unknown[];
    };
    expect(parsed.waterFeatures?.length).toBeGreaterThan(0);
    for (const day of ["day1", "day2", "day3", "day4"]) {
      const stops = parsed.routes[day];
      expect(stops.length).toBeGreaterThanOrEqual(3);
      for (const s of stops) {
        expect(typeof s.lat).toBe("number");
        expect(typeof s.lng).toBe("number");
      }
    }
  });
});
