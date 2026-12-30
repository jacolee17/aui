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

  it("extracts Traditional Chinese & open-vocabulary local POI queries (中关村附近铁板燒 / 螺蛳粉 / 攀岩馆) without hijacking weather/itineraries", async () => {
    const {
      extractLocalPlaceCue,
      isMainlandChinaCity,
      normalizeCommonTradToSimp,
    } = await import("@/lib/connectors/city-detect");
    const { extractImageSearchQuery } = await import("@/lib/connectors/image-search");
    const { promptWantsWebImages } = await import("@/lib/pipeline/fact-anchor");

    expect(normalizeCommonTradToSimp("中關村附近鐵板燒")).toBe("中关村附近铁板烧");
    expect(extractLocalPlaceCue("中关村附近铁板燒")).toEqual({
      keyword: "铁板烧",
      district: "中关村",
      isLocalRanking: true,
    });
    expect(extractLocalPlaceCue("中關村附近鐵板燒")).toEqual({
      keyword: "铁板烧",
      district: "中关村",
      isLocalRanking: true,
    });
    expect(promptWantsWebImages("中关村附近铁板燒")).toBe(true);
    expect(extractImageSearchQuery("中关村附近铁板燒")).toBe("中关村 铁板烧");

    // Open-vocabulary venues NOT in any hardcoded food list
    const climbing = extractLocalPlaceCue("望京附近室内攀岩馆");
    expect(climbing.district).toBe("望京");
    expect(climbing.keyword).toBe("室内攀岩馆");
    expect(climbing.isLocalRanking).toBe(true);

    const pharmacy = extractLocalPlaceCue("三里屯周边推荐24小时药店");
    expect(pharmacy.district).toBe("三里屯");
    expect(pharmacy.keyword).toBe("24小时药店");
    expect(pharmacy.isLocalRanking).toBe(true);

    // Must NOT falsely classify weather comparisons or multi-day itineraries as single-venue rankings
    expect(extractLocalPlaceCue("元旦去昆明还是厦门天气怎么样").isLocalRanking).toBe(false);
    expect(extractLocalPlaceCue("大理3天2晚环洱海松弛感行程").isLocalRanking).toBe(false);

    expect(isMainlandChinaCity("北京")).toBe(true);
    expect(isMainlandChinaCity("东京")).toBe(false);
    expect(isMainlandChinaCity("台北")).toBe(false);
  });

  it("queries AMap POI 2.0 (v5/place/around) with built-in Zhongguancun anchor coords, openTime, and HTTPS merchant photoUrl", async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("restapi.amap.com/v5/place/around")) {
        return new Response(
          JSON.stringify({
            status: "1",
            pois: [
              {
                id: "B0FFG123",
                name: "大渔铁板烧（中关村食宝街店）",
                type: "餐饮服务;外国餐厅;日本料理",
                address: "海淀区中关村大街15号食宝街2层",
                location: "116.322800,39.984500",
                distance: "340",
                business: {
                  rating: "4.8",
                  cost: "198.00",
                  tel: "010-82610001",
                  opentime_today: "11:00-21:30",
                },
                photos: [
                  { url: "http://store.is.autonavi.com/showpic/teppan-1.jpg", title: "招牌铁板烧" },
                ],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    };

    const res = await fetchLivePlaces({
      query: "铁板燒",
      city: "北京",
      district: "中关村",
      credentials: { amapKey: "test-amap-v5-key" },
      fetchImpl: mockFetch,
    });

    expect(requestedUrls[0]).toContain("restapi.amap.com/v5/place/around");
    expect(requestedUrls[0]).toContain("show_fields=business,photos");
    expect(decodeURIComponent(requestedUrls[0])).toContain("keywords=铁板烧");
    expect(res.provider).toBe("amap");
    expect(res.providerLabel).toBe("高德地图 POI 2.0 API");
    expect(res.places).toHaveLength(1);
    expect(res.places[0].name).toBe("大渔铁板烧（中关村食宝街店）");
    expect(res.places[0].rating).toBe("4.8分");
    expect(res.places[0].cost).toBe("人均 ¥198");
    expect(res.places[0].openTime).toBe("11:00-21:30");
    expect(res.places[0].photoUrl).toBe("https://store.is.autonavi.com/showpic/teppan-1.jpg");
    expect(res.places[0].distanceM).toBe(340);
  });

  it("runs hybrid Step 0 fact-anchor: AMap POI 2.0 primary + shop-anchored web_search enrichment, and normalized web_search fallback when no AMap key", async () => {
    const { buildSharedFactAnchor } = await import("@/lib/pipeline/fact-anchor");

    // Case A: With AMAP key -> locks real AMap venues & merchant photos FIRST, then enriches those exact shops
    const capturedBodiesA: string[] = [];
    const amapHybridFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("restapi.amap.com/v5/place/around")) {
        return new Response(
          JSON.stringify({
            status: "1",
            pois: [
              {
                id: "AMAP-1",
                name: "大渔铁板烧（中关村店）",
                type: "餐饮服务;铁板烧",
                address: "中关村食宝街2层",
                location: "116.322800,39.984500",
                distance: "320",
                business: { rating: "4.8", cost: "198", opentime_today: "11:00-21:30" },
                photos: [{ url: "https://store.is.autonavi.com/showpic/dayu.jpg" }],
              },
              {
                id: "AMAP-2",
                name: "第五季铁板烧（海淀黄庄店）",
                type: "餐饮服务;铁板烧",
                address: "知春路118号",
                location: "116.326000,39.978000",
                distance: "880",
                business: { rating: "4.7", cost: "235", opentime_today: "11:30-22:00" },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/responses")) {
        const body = String(init?.body ?? "");
        capturedBodiesA.push(body);
        return new Response(
          JSON.stringify({
            output_text: "大渔铁板烧招牌火焰牛排、法式鹅肝；第五季铁板烧招牌黑椒牛仔骨与现烤生蚝。",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    coreVerdict: "中关村周边高德实测铁板烧首推大渔与第五季",
                    canonicalFacts: [
                      { key: "top1", label: "首推", value: "大渔铁板烧（中关村店）4.8分 ¥198" },
                      { key: "top2", label: "备选", value: "第五季铁板烧（海淀黄庄店）4.7分 ¥235" },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    };

    const anchorA = await buildSharedFactAnchor({
      prompt: "中关村附近铁板燒",
      provider: "ark",
      baseUrl: "https://ark.example.com/api/v3",
      apiKey: "test-ark-key",
      credentials: { amapKey: "test-amap-key" },
      fetchImpl: amapHybridFetch,
    });

    expect(anchorA.liveGroundingSnippet).toContain("高德地图 POI 2.0 API");
    expect(anchorA.liveGroundingSnippet).toContain("大渔铁板烧（中关村店）");
    expect(anchorA.liveGroundingSnippet).toContain("招牌火焰牛排");
    expect(anchorA.webImages[0]?.imageUrl).toBe("https://store.is.autonavi.com/showpic/dayu.jpg");
    // Verify web_search enrichment was anchored strictly to AMap's exact shop names
    expect(capturedBodiesA[0]).toContain("大渔铁板烧（中关村店）");

    // Case B: Without AMAP key -> triggers normalized web_search ("北京中关村铁板烧", NOT "景点")
    const capturedBodiesB: string[] = [];
    const fallbackFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/responses")) {
        capturedBodiesB.push(String(init?.body ?? ""));
        return new Response(
          JSON.stringify({
            output_text:
              "1. 大渔铁板烧（中关村店）｜4.8分｜人均¥198｜火焰牛排、鹅肝｜食宝街2层\n" +
              "2. 第五季铁板烧｜4.7分｜人均¥235｜牛仔骨、生蚝｜海淀黄庄",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    coreVerdict: "中关村附近铁板烧首推大渔铁板烧",
                    canonicalFacts: [
                      { key: "t1", label: "Top1", value: "大渔铁板烧 4.8分 ¥198" },
                      { key: "t2", label: "Top2", value: "第五季铁板烧 4.7分 ¥235" },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    };

    const anchorB = await buildSharedFactAnchor({
      prompt: "中关村附近铁板燒",
      provider: "ark",
      baseUrl: "https://ark.example.com/api/v3",
      apiKey: "test-ark-key",
      fetchImpl: fallbackFetch,
    });

    expect(capturedBodiesB[0]).toContain("北京中关村铁板烧");
    expect(anchorB.liveGroundingSnippet).toContain("大渔铁板烧");
    expect(anchorB.canonicalFacts.some((f) => f.key === "live_local_top_1")).toBe(true);
  });

  it("defensively strips stray numeric placeholders inside TurboWireSchema intent.decisions and intent.acq", async () => {
    const { TurboWireSchema } = await import("@/lib/prompts/turbo-plan-prompt");
    const parsed = TurboWireSchema.parse({
      intent: {
        uiNeeded: true,
        primaryIntent: "compare_options",
        taskDomain: "本地美食",
        taskTitle: "中关村铁板烧",
        coreProblem: "选出中关村附近高分铁板烧",
        nextActions: ["看门店对比", "按人均筛选"],
        decisions: [1, 2, { k: "budget", q: "人均预算", range: "100-300" }],
        requiredInfo: ["评分与人均"],
        acq: [1, 2, { n: "实测榜单", ch: "tool_or_api", rt: "external_api", d: "高德/联网" }],
        runtime: "static_json",
        eff: 6,
        cnt: 7,
        quadrant: "Q2_WORKBENCH",
        rationale: "多店横评与筛选",
      },
      state: [],
      widgets: [
        { id: "w_h", type: "header_summary", title: "中关村铁板烧", reads: [], writes: [], hint: "结论" },
        { id: "w_kpi", type: "kpi_metric_row", title: "核心指标", reads: [], writes: [], hint: "人均与评分" },
      ],
      layout: {
        archetype: "single_column_flow",
        sections: [
          {
            role: "primary_workspace",
            title: "HUD",
            type: "stack",
            slots: [
              { w: "w_h", span: 12, emp: "normal" },
              { w: "w_kpi", span: 12, emp: "hero" },
            ],
          },
        ],
      },
    });
    expect(parsed.intent.decisions).toEqual([
      { k: "budget", q: "人均预算", range: "100-300" },
    ]);
    expect(parsed.intent.acq).toHaveLength(1);
    expect(parsed.intent.acq[0].n).toBe("实测榜单");
  });
});
