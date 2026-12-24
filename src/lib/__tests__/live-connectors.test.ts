import { describe, expect, it } from "vitest";
import {
  downsamplePolyline,
  gcj02ToWgs84,
  wgs84ToGcj02,
} from "@/lib/connectors/geo-coords";
import {
  fetchLivePlaces,
  fetchLiveRoute,
  fetchLiveWeather,
  wmoCodeToZh,
} from "@/lib/connectors/live-apis";
import {
  detectGroundingNeeds,
  gatherLiveGrounding,
} from "@/lib/connectors/grounding";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";
import { projectMapStops } from "@/lib/runtime/map-projection";

function makeJsonFetch(map: Record<string, unknown>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    for (const [needle, body] of Object.entries(map)) {
      if (url.includes(needle)) {
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
    }
    return new Response(JSON.stringify({ error: `unmatched ${url}` }), {
      status: 404,
    });
  }) as typeof fetch;
}

describe("Geo coordinate conversion & polyline downsampling", () => {
  it("converts China mainland WGS84 <-> GCJ-02 accurately and keeps Tokyo unchanged", () => {
    const shanghaiWgs = { lat: 31.2304, lng: 121.4737 };
    const gcj = wgs84ToGcj02(shanghaiWgs.lat, shanghaiWgs.lng);
    expect(Math.abs(gcj.lng - shanghaiWgs.lng)).toBeGreaterThan(0.002);
    const back = gcj02ToWgs84(gcj.lat, gcj.lng);
    expect(Math.abs(back.lat - shanghaiWgs.lat)).toBeLessThan(0.0005);
    expect(Math.abs(back.lng - shanghaiWgs.lng)).toBeLessThan(0.0005);

    // Outside China: identity transform
    const tokyo = wgs84ToGcj02(35.6762, 139.6503);
    expect(tokyo.lat).toBe(35.6762);
    expect(tokyo.lng).toBe(139.6503);
  });

  it("downsamples long polylines while keeping exact start and end vertices", () => {
    const pts = Array.from({ length: 200 }, (_, i) => i);
    const sampled = downsamplePolyline(pts, 40);
    expect(sampled).toHaveLength(40);
    expect(sampled[0]).toBe(0);
    expect(sampled[sampled.length - 1]).toBe(199);
  });
});

describe("Live API connectors (AMap / Dianping adapter / OSM / OSRM / Open-Meteo)", () => {
  it("parses AMap POI v3 with rating, avg cost, and GCJ-02->WGS84 conversion", async () => {
    const mockFetch = makeJsonFetch({
      "restapi.amap.com/v3/place/around": {
        status: "1",
        pois: [
          {
            id: "B001",
            name: "洱海手冲咖啡馆",
            type: "餐饮服务;咖啡厅;咖啡厅",
            address: "大理镇人民路 88 号",
            location: "100.167000,25.692000",
            distance: "420",
            biz_ext: { rating: "4.8", cost: "42.00" },
          },
        ],
      },
    });

    const res = await fetchLivePlaces({
      query: "咖啡",
      lat: 25.691,
      lng: 100.163,
      credentials: { amapKey: "test-amap-key" },
      fetchImpl: mockFetch,
    });

    expect(res.provider).toBe("amap");
    expect(res.places).toHaveLength(1);
    expect(res.places[0].name).toBe("洱海手冲咖啡馆");
    expect(res.places[0].rating).toBe("4.8分");
    expect(res.places[0].cost).toBe("人均 ¥42");
    expect(res.places[0].distanceM).toBe(420);
  });

  it("supports Dianping enterprise proxy adapter when configured", async () => {
    const mockFetch = makeJsonFetch({
      "dp-proxy.example.com": {
        places: [
          {
            id: "dp-88",
            name: "白族石板烧小馆",
            address: "古城复兴路 12 号",
            category: "云南菜",
            lat: 25.692,
            lng: 100.164,
            rating: "4.9",
            cost: 78,
          },
        ],
      },
    });

    const res = await fetchLivePlaces({
      query: "美食",
      city: "大理",
      credentials: { dianpingProxyUrl: "https://dp-proxy.example.com/search" },
      fetchImpl: mockFetch,
    });

    expect(res.provider).toBe("dianping_proxy");
    expect(res.places[0].sourceLabel).toBe("大众点评");
    expect(res.places[0].cost).toBe("¥78/人");
  });

  it("falls back cleanly to zero-key OSM Nominatim when no commercial key is set", async () => {
    const mockFetch = makeJsonFetch({
      "nominatim.openstreetmap.org/search": [
        {
          place_id: 9912,
          name: "Blue Bottle Coffee",
          display_name: "Blue Bottle Coffee, 清澄白河, 江东区, 东京都, 日本",
          lat: "35.6820",
          lon: "139.8020",
          type: "cafe",
        },
      ],
    });

    const res = await fetchLivePlaces({
      query: "咖啡",
      city: "东京",
      fetchImpl: mockFetch,
    });

    expect(res.provider).toBe("osm");
    expect(res.places[0].name).toBe("Blue Bottle Coffee");
    expect(res.note).toContain("高德 Web Key");
  });

  it("fetches OSRM real road geometry and normalizes walking/cycling durations", async () => {
    const mockFetch = makeJsonFetch({
      "router.project-osrm.org/route/v1/foot": {
        code: "Ok",
        routes: [
          {
            distance: 4800,
            duration: 600,
            legs: [{ distance: 4800, duration: 600 }],
            geometry: {
              coordinates: [
                [100.184, 25.698],
                [100.182, 25.715],
                [100.167, 25.768],
              ],
            },
          },
        ],
      },
    });

    const route = await fetchLiveRoute({
      points: [
        { lat: 25.698, lng: 100.184 },
        { lat: 25.768, lng: 100.167 },
      ],
      mode: "walking",
      fetchImpl: mockFetch,
    });

    expect(route.provider).toBe("osrm");
    expect(route.distanceKm).toBe(4.8);
    expect(route.durationMin).toBe(60); // 4.8km at 4.8km/h = 60 min
    expect(route.polyline).toHaveLength(3);

    // Verify projected road polyline & extra POIs align cleanly in SVG space
    const proj = projectMapStops(
      [
        { order: 1, name: "A", lat: 25.698, lng: 100.184 },
        { order: 2, name: "B", lat: 25.768, lng: 100.167 },
      ],
      {
        roadPolyline: route.polyline,
        extraPois: [{ id: "p1", name: "咖啡馆", lat: 25.72, lng: 100.18 }],
      },
    );
    expect(proj.roadPolyline).toHaveLength(3);
    expect(proj.extraPois).toHaveLength(1);
  });

  it("fetches Open-Meteo live weather and generates accurate Chinese umbrella/clothing advice", async () => {
    expect(wmoCodeToZh(0).isRainy).toBe(false);
    expect(wmoCodeToZh(61).isRainy).toBe(true);

    const mockFetch = makeJsonFetch({
      "api.open-meteo.com/v1/forecast": {
        current: {
          time: "2026-12-24T19:00",
          temperature_2m: 18.4,
          apparent_temperature: 17.8,
          relative_humidity_2m: 78,
          wind_speed_10m: 14.2,
          weather_code: 61,
        },
        daily: {
          time: ["2026-12-24", "2026-12-25", "2026-12-26"],
          weather_code: [61, 2, 0],
          temperature_2m_max: [20, 22, 23],
          temperature_2m_min: [15, 16, 16],
          precipitation_probability_max: [75, 20, 5],
        },
      },
    });

    const weather = await fetchLiveWeather({
      city: "台北",
      fetchImpl: mockFetch,
    });

    expect(weather.provider).toBe("open_meteo");
    expect(weather.resolvedName).toBe("台北");
    expect(weather.rainWarning).toBe(true);
    expect(weather.precipProbPct).toBe(75);
    expect(weather.daily).toHaveLength(3);
  });

  it("detects grounding needs and gathers live weather + POI context cleanly", async () => {
    const dali = buildWaveBlueprint("wave_q2_dali");
    const needs = detectGroundingNeeds(dali.prompt, dali.intent, dali.widgetPlan);
    expect(needs.city).toBe("大理");
    expect(needs.needsWeather).toBe(true);
    expect(needs.needsPlaces).toBe(true);

    const mockFetch = makeJsonFetch({
      "api.open-meteo.com/v1/forecast": {
        current: {
          time: "2026-12-24T19:00",
          temperature_2m: 14.5,
          apparent_temperature: 13.8,
          relative_humidity_2m: 52,
          wind_speed_10m: 9.0,
          weather_code: 1,
        },
        daily: {
          time: ["2026-12-24"],
          weather_code: [1],
          temperature_2m_max: [18],
          temperature_2m_min: [6],
          precipitation_probability_max: [10],
        },
      },
      "nominatim.openstreetmap.org/search": [
        {
          place_id: 101,
          name: "大理古城",
          display_name: "大理古城, 大理市, 云南省",
          lat: "25.691",
          lon: "100.163",
          type: "attraction",
        },
      ],
    });

    const grounding = await gatherLiveGrounding(
      dali.prompt,
      dali.intent,
      dali.widgetPlan,
      { fetchImpl: mockFetch },
    );
    expect(grounding.traces.length).toBeGreaterThanOrEqual(2);
    expect(grounding.promptSnippet).toContain("14.5°C");
    expect(grounding.promptSnippet).toContain("大理古城");
  });
});
