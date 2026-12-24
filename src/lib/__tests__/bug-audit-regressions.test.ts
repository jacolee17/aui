import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  fetchLiveFx,
  fetchLivePlaces,
  fetchLiveWeather,
  resolveConnectorCredentials,
  sanitizeProxyUrl,
} from "@/lib/connectors/live-apis";
import { gatherLiveGrounding } from "@/lib/connectors/grounding";
import { POST as toolsPost } from "@/app/api/tools/route";
import {
  executeDynamicCompute,
  validateComputeScriptSafety,
} from "@/lib/runtime/dynamic-compute";
import {
  buildCustomSlotSrcDoc,
  validateCustomSlotCode,
} from "@/lib/runtime/custom-slot-guard";
import { computeLiveWidgetData } from "@/lib/runtime/compute-engine";
import { haversineKm, projectMapStops } from "@/lib/runtime/map-projection";
import { validatePipelineIntegrity } from "@/lib/pipeline/validator";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";
import { resolveMockCustomSlot } from "@/lib/runtime/mock-custom-slots";
import type { LayoutPlanResult } from "@/lib/schemas/layout";

describe("P0 Security: SSRF proxy sanitization & /api/tools request validation", () => {
  it("blocks non-HTTPS, credentials, localhost, IPv4 private/reserved, and bracketed IPv6 loopback/private hosts", () => {
    const blockedUrls = [
      "http://example.com/search",
      "https://user:pass@example.com/search",
      "https://localhost/search",
      "https://foo.local/search",
      "https://metadata.internal/search",
      "https://127.0.0.1/search",
      "https://127.0.0.2/search",
      "https://0.0.0.0/search",
      "https://10.0.0.5/search",
      "https://172.16.0.1/search",
      "https://192.168.1.10/search",
      "https://169.254.169.254/latest/meta-data",
      "https://100.64.0.1/search",
      "https://[::1]/search",
      "https://[::]/search",
      "https://[fc00::1]/search",
      "https://[fd12:3456::1]/search",
      "https://[fe80::1]/search",
      "https://[::ffff:127.0.0.1]/search",
      "https://[::ffff:169.254.169.254]/search",
      "not-a-url",
      "",
    ];

    for (const url of blockedUrls) {
      expect(sanitizeProxyUrl(url), `should block ${url}`).toBeUndefined();
    }

    expect(sanitizeProxyUrl("https://dp-proxy.example.com/v1/search")).toBe(
      "https://dp-proxy.example.com/v1/search",
    );
  });

  it("enforces sanitizeProxyUrl inside resolveConnectorCredentials", () => {
    const creds = resolveConnectorCredentials({
      dianpingProxyUrl: "https://[::1]:8443/steal",
    });
    expect(creds.dianpingProxyUrl).toBeUndefined();

    const okCreds = resolveConnectorCredentials({
      dianpingProxyUrl: "https://api.example.com/dianping",
    });
    expect(okCreds.dianpingProxyUrl).toBe("https://api.example.com/dianping");
  });

  it("returns 400 INVALID_JSON instead of 500 when /api/tools POST receives null, array, or primitive JSON", async () => {
    for (const payload of ["null", "[]", '"hello"', "123", "{invalid"]) {
      const req = new NextRequest("http://localhost:3000/api/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      });
      const res = await toolsPost(req);
      expect(res.status, `payload ${payload}`).toBe(400);
      const json = (await res.json()) as { ok?: boolean; code?: string };
      expect(json.ok).toBe(false);
      expect(json.code).toBe("INVALID_JSON");
    }
  });
});

describe("P0 Security: dynamic-compute lexical comment/template guard & prototype safety", () => {
  it("blocks comment-like string bypasses and template literal expression bypasses", () => {
    const commentBypass = `
      const decoy = "//"; const c = ({}).constructor;
      return { w_kpi: { items: [] } };
    `;
    expect(validateComputeScriptSafety(commentBypass).safe).toBe(false);

    const templateBypass = `
      const leak = \`prefix \${({}).constructor}\`;
      return { w_kpi: { items: [] } };
    `;
    expect(validateComputeScriptSafety(templateBypass).safe).toBe(false);

    const fetchInTemplate = `
      const x = \`\${fetch("/secret")}\`;
      return { w_kpi: {} };
    `;
    expect(validateComputeScriptSafety(fetchInTemplate).safe).toBe(false);
  });

  it("allows benign strings containing // URLs and template literals", () => {
    const cleanScript = `
      const note = "https://example.com // 参考说明";
      const label = \`人数: \${Number(state.people || 4)} 人\`;
      return { w_kpi: { note, label } };
    `;
    const check = validateComputeScriptSafety(cleanScript);
    expect(check.safe, check.reason).toBe(true);
    const exec = executeDynamicCompute(
      cleanScript,
      { people: 6 },
      { w_kpi: { note: "", label: "" } },
    );
    expect(exec.ok).toBe(true);
    expect(exec.data.w_kpi?.label).toBe("人数: 6 人");
  });

  it("ignores inherited Object.prototype keys when merging dynamic compute patches", () => {
    const script = `
      return {
        toString: { hacked: true },
        w_kpi: { value: 42 },
      };
    `;
    const res = executeDynamicCompute(
      script,
      {},
      { w_kpi: { value: 1 } },
    );
    expect(res.ok).toBe(true);
    expect(res.patchedWidgets).toEqual(["w_kpi"]);
    expect(Object.prototype.hasOwnProperty.call(res.data, "toString")).toBe(false);
  });
});

describe("P0 Security: Route B custom-slot-guard bypasses & srcDoc breakout escaping", () => {
  it("blocks string-comment bypass, style/script closing breakouts, style tags, Function(), parent.location, protocol-relative URLs", () => {
    const maliciousCases = [
      {
        label: "string // comment bypass in JS",
        slot: {
          html: "<div>ok</div>",
          css: "",
          js: `const s = "//"; fetch("/leak");`,
        },
      },
      {
        label: "CSS </style> breakout",
        slot: {
          html: "<div>ok</div>",
          css: `body {} </style ><script>alert(1)</script>`,
          js: "",
        },
      },
      {
        label: "JS </script> breakout",
        slot: {
          html: "<div>ok</div>",
          css: "",
          js: `const s = "</script><script>alert(1)</script>";`,
        },
      },
      {
        label: "HTML <style> tag",
        slot: {
          html: "<style>@import url(//evil.example/x.css);</style>",
          css: "",
          js: "",
        },
      },
      {
        label: "HTML protocol-relative URL",
        slot: {
          html: `<img src="//evil.example/p.png" />`,
          css: "",
          js: "",
        },
      },
      {
        label: "HTML data:text/html",
        slot: {
          html: `<a href="data:text/html,<script>alert(1)</script>">go</a>`,
          css: "",
          js: "",
        },
      },
      {
        label: "JS non-new Function() call",
        slot: {
          html: "<div>ok</div>",
          css: "",
          js: `const fn = Function("return 1"); fn();`,
        },
      },
      {
        label: "JS parent.location redirect",
        slot: {
          html: "<div>ok</div>",
          css: "",
          js: `parent.location = "https://evil.example";`,
        },
      },
    ];

    for (const tc of maliciousCases) {
      expect(
        validateCustomSlotCode(tc.slot).valid,
        `should reject ${tc.label}`,
      ).toBe(false);
    }
  });

  it("sanitizes unsafe theme CSS colors and escapes closing script/style tags in buildCustomSlotSrcDoc", () => {
    const srcDoc = buildCustomSlotSrcDoc(
      {
        title: "Test Slot",
        subtitle: "Security check",
        placement: "hero_top",
        heightPx: 220,
        boundStateKeys: [],
        designConcept: "Test",
        html: "<div id='box'>safe</div>",
        css: ".box { color: red; }",
        js: "const a = 1;",
      },
      "slot-1",
      {
        accent: "#1d4ed8; } </style><script>alert(1)</script>",
        accentSoft: "javascript:alert(1)",
        isDarkHud: false,
      },
    );
    expect(srcDoc).toContain("--aui-accent: #1d4ed8;");
    expect(srcDoc).toContain("--aui-accent-soft: #eef3ff;");
    expect(srcDoc).not.toContain("<script>alert(1)</script>");
  });

  it("supports skipSyntaxCompile option for CSP-restricted client environments", () => {
    const res = validateCustomSlotCode(
      { html: "<div>ok</div>", css: "", js: "const x = 1 + 2;" },
      { skipSyntaxCompile: true },
    );
    expect(res.valid).toBe(true);
  });
});

describe("P1 Live APIs & Grounding: 0°C weather, NaN cost/coords, empty city, FX cache & timeout race", () => {
  it("preserves 0°C current/min/max temperatures in AMap weather instead of falling back via ||", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          status: "1",
          lives: [
            {
              city: "北京市",
              weather: "晴",
              temperature: "0",
              humidity: "0",
              windpower: "≤3",
              reporttime: "2026-12-24 08:00:00",
            },
          ],
          forecasts: [
            {
              casts: [
                {
                  date: "2026-12-24",
                  dayweather: "晴",
                  daytemp: "0",
                  nighttemp: "-5",
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const w = await fetchLiveWeather({
      city: "北京",
      credentials: { amapKey: "test-amap-key" },
      fetchImpl: mockFetch,
    });
    expect(w.provider).toBe("amap");
    expect(w.tempC).toBe(0);
    expect(w.humidityPct).toBe(0);
    expect(w.daily[0]?.maxC).toBe(0);
    expect(w.daily[0]?.minC).toBe(-5);
  });

  it("omits non-numeric AMap cost instead of formatting 人均 ¥NaN and skips malformed coordinates", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          status: "1",
          pois: [
            {
              id: "p1",
              name: "故宫博物院",
              type: "风景名胜;博物馆",
              address: "景山前街4号",
              location: "116.397026,39.918058",
              biz_ext: { rating: "4.9", cost: "免费" },
            },
            {
              id: "p2",
              name: "无效坐标点",
              type: "餐饮",
              address: "未知",
              location: "abc,def",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const res = await fetchLivePlaces({
      query: "景点",
      city: "北京",
      credentials: { amapKey: "test-amap-key" },
      fetchImpl: mockFetch,
    });
    expect(res.places).toHaveLength(1);
    expect(res.places[0]?.name).toBe("故宫博物院");
    expect(res.places[0]?.cost).toBeUndefined();
    expect(res.places[0]?.rating).toBe("4.9分");
  });

  it("rejects suffix-only city name without upstream geocoding call and bypasses module FX cache for custom fetchImpl", async () => {
    let geocodingCalls = 0;
    await expect(
      fetchLiveWeather({
        city: "市",
        fetchImpl: async () => {
          geocodingCalls += 1;
          return new Response("{}", { status: 200 });
        },
      }),
    ).rejects.toThrow();
    expect(geocodingCalls).toBe(0);

    let calls = 0;
    const fxFetch: typeof fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          result: "success",
          time_last_update_utc: "2026-12-24",
          rates: { JPY: 21.5 + calls },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const r1 = await fetchLiveFx({ base: "CNY", fetchImpl: fxFetch });
    const r2 = await fetchLiveFx({ base: "CNY", fetchImpl: fxFetch });
    expect(calls).toBe(2);
    expect(r1.rates.JPY).not.toBe(r2.rates.JPY);
  });

  it("does not mutate returned grounding traces after timeout expires", async () => {
    const weatherWave = buildWaveBlueprint("wave_q4_weather");
    const deferred: { release?: () => void } = {};
    const slowFetch: typeof fetch = () =>
      new Promise((resolve) => {
        deferred.release = () =>
          resolve(
            new Response(
              JSON.stringify({
                current: {
                  temperature_2m: 22,
                  apparent_temperature: 22,
                  relative_humidity_2m: 60,
                  weather_code: 1,
                  wind_speed_10m: 8,
                },
                daily: {
                  time: ["2026-12-24"],
                  weather_code: [1],
                  temperature_2m_max: [24],
                  temperature_2m_min: [18],
                  precipitation_probability_max: [10],
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
      });

    const result = await gatherLiveGrounding(
      "台北今天天气怎么样需要带伞吗",
      weatherWave.intent,
      weatherWave.widgetPlan,
      { fetchImpl: slowFetch, timeoutMs: 25 },
    );
    const snapshotLen = result.traces.length;
    deferred.release?.();
    await new Promise((r) => setTimeout(r, 20));
    expect(result.traces.length).toBe(snapshotLen);
  });
});

describe("P1/P2 Compute, Map Projection, Validator & Route B Consistency", () => {
  it("computes finite mortgage results with zero NaN when annualRate is 0% or prepayWan is 0", () => {
    const outZeroRate = computeLiveWidgetData(
      "mortgage_calc",
      {
        loanAmountWan: 120,
        annualRate: 0,
        remainingYears: 20,
        prepayWan: 20,
      },
      {},
    );
    const serialized = JSON.stringify(outZeroRate);
    expect(serialized).not.toContain("NaN");
    expect(serialized).not.toContain("Infinity");

    const outZeroPrepay = computeLiveWidgetData(
      "mortgage_calc",
      {
        loanAmountWan: 100,
        annualRate: 4.1,
        remainingYears: 15,
        prepayWan: 0,
      },
      {},
    );
    const serialized2 = JSON.stringify(outZeroPrepay);
    expect(serialized2).not.toContain("NaN");
    expect(serialized2).not.toContain("Infinity");
  });

  it("coerces stringified coordinates and returns finite haversine distance for antipodal points", () => {
    const antipodal = haversineKm(0, 0, 0, 180);
    expect(Number.isFinite(antipodal)).toBe(true);
    expect(antipodal).toBeGreaterThan(20000);

    const projected = projectMapStops([
      {
        order: "1" as unknown as number,
        name: "A",
        lat: "25.69" as unknown as number,
        lng: "100.16" as unknown as number,
      },
      {
        order: "2" as unknown as number,
        name: "B",
        lat: "25.75" as unknown as number,
        lng: "100.22" as unknown as number,
      },
    ]);
    expect(projected.mode).toBe("geo");
    expect(projected.stops).toHaveLength(2);
    expect(projected.totalKm).not.toBeNull();
    expect(Number.isFinite(projected.totalKm ?? NaN)).toBe(true);
  });

  it("does not emit false ROW_OVERFLOW_GAP for a dense 12-column layout with rowSpan=2 sidebar", () => {
    const lamb = buildWaveBlueprint("wave_q1_lamb");
    const ids = lamb.widgetPlan.widgets.slice(0, 3).map((w) => w.id);
    const denseLayout: LayoutPlanResult = {
      ...lamb.layoutPlan,
      sections: [
        {
          id: "sec_main",
          role: "primary_workspace",
          title: "Main",
          layoutType: "grid",
          slots: [
            { widgetId: ids[0], colSpan: 4, rowSpan: 2, minHeight: "md", emphasis: "hero", notes: "" },
            { widgetId: ids[1], colSpan: 8, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
            { widgetId: ids[2], colSpan: 8, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };

    const report = validatePipelineIntegrity(
      lamb.intent,
      {
        ...lamb.widgetPlan,
        widgets: lamb.widgetPlan.widgets.slice(0, 3),
      },
      denseLayout,
    );
    expect(report.warnings.some((w) => w.code === "ROW_OVERFLOW_GAP")).toBe(false);

    const gappedLayout: LayoutPlanResult = {
      ...denseLayout,
      sections: [
        {
          ...denseLayout.sections[0],
          slots: [
            { widgetId: ids[0], colSpan: 8, rowSpan: 1, minHeight: "md", emphasis: "hero", notes: "" },
            { widgetId: ids[1], colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };
    const gapReport = validatePipelineIntegrity(
      lamb.intent,
      {
        ...lamb.widgetPlan,
        widgets: lamb.widgetPlan.widgets.slice(0, 2),
      },
      gappedLayout,
    );
    expect(gapReport.warnings.some((w) => w.code === "ROW_OVERFLOW_GAP")).toBe(true);
  });

  it("keeps Route B mock custom slot formulas aligned with compute-engine for Lamb BBQ and Dali Trip", () => {
    const lamb = buildWaveBlueprint("wave_q1_lamb");
    const lambSlot = resolveMockCustomSlot(lamb.prompt, lamb.intent, lamb.widgetPlan);
    expect(lambSlot.js).toContain("airfryer");
    expect(lambSlot.js).toContain("1.05");
    expect(lambSlot.js).toContain("35");
    expect(lambSlot.js).toContain("160");

    const dali = buildWaveBlueprint("wave_q2_dali");
    const daliSlot = resolveMockCustomSlot(dali.prompt, dali.intent, dali.widgetPlan);
    expect(daliSlot.js).toContain("6200");
    expect(daliSlot.js).toContain("3600");
    expect(daliSlot.js).toContain("2200");
  });
});
