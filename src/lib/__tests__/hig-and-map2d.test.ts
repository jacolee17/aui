import { describe, expect, it } from "vitest";
import {
  APPLE_HIG_CATEGORY_LABELS,
  APPLE_HIG_GAP_CANDIDATES,
  WIDGET_CATALOG,
  WIDGET_TYPES,
  formatCatalogForPrompt,
} from "@/lib/catalog/components";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";
import { buildPhase2Bundle } from "@/lib/pipeline/phase2-contract";
import {
  computeScaleBar,
  haversineKm,
  projectMapStops,
} from "@/lib/runtime/map-projection";

describe("Apple HIG catalog alignment", () => {
  it("maps every single widget in WIDGET_CATALOG to Apple HIG metadata", () => {
    expect(WIDGET_CATALOG.length).toBe(WIDGET_TYPES.length);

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
    expect(fullCatalogText).toContain("Apple HIG: Map View (MapKit)");
  });

  it("lists prioritized Apple HIG gap candidates", () => {
    expect(APPLE_HIG_GAP_CANDIDATES.length).toBeGreaterThanOrEqual(4);
    expect(
      APPLE_HIG_GAP_CANDIDATES.some((g) => g.priority === "P0"),
    ).toBe(true);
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
