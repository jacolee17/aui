import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";
import {
  callArkResponsesWebSearch,
  callArkStructured,
  formatWebSourceLabel,
} from "@/lib/llm/ark-client";
import { searchWebFacts } from "@/lib/connectors/web-search";
import {
  buildSharedFactAnchor,
  promptWantsWebImages,
} from "@/lib/pipeline/fact-anchor";
import {
  applyWebFactPatchesToBlueprint,
  type WebFactCheckReport,
} from "@/lib/pipeline/fact-audit";
import { extractLayoutFactQueries } from "@/lib/pipeline/fact-check-agent";
import {
  computeWidgetPriorityMap,
  enforceUniversalPriorityLayout,
  filterVisiblePrioritySections,
  isWidgetHiddenByPriorityPolicy,
  pruneP3WidgetPlanOnly,
  pruneP3WidgetsBeforeDownstream,
  sortWidgetPayloadByPriority,
} from "@/lib/pipeline/priority-engine";
import {
  TURBO_WIRE_COMPACT_SCHEMA_HINT,
  buildTurboPlanPrompt,
  sanitizeShortTextList,
} from "@/lib/prompts/turbo-plan-prompt";
import {
  extractKnownCities,
  extractLocalPlaceCue,
} from "@/lib/connectors/grounding";
import { fetchLiveWeather } from "@/lib/connectors/live-apis";
import {
  buildDataTrackPrompt,
  widgetPlanNeedsDynamicCompute,
} from "@/lib/prompts/data-track-prompt";
import { TtlDedupeCache } from "@/lib/connectors/ttl-cache";
import {
  runPipeline,
  synthesizeGroundedFallbackDataTrack,
} from "@/lib/pipeline/orchestrator";
import { validatePipelineIntegrity } from "@/lib/pipeline/validator";
import { validateComputeScriptSafety } from "@/lib/runtime/dynamic-compute";
import { POST as factCheckPost } from "@/app/api/pipeline/fact-check/route";
import type { HardwareScenarioId } from "@/lib/catalog/hardware";
import type { LayoutPlanResult } from "@/lib/schemas/layout";

describe("v0.5 — 5-Platform Deterministic Priority Engine & Right-Track Web Fact-Check Agent", () => {
  it("enforces canonical section ordering, header/footer invariants, and row-safe 12-col priority sorting on Desktop & PICO OS 6", () => {
    const bp = buildWaveBlueprint("wave_q1_tax");
    const scrambledLayout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "sec_wrong_bottom_first",
          title: "辅助说明（乱序排在了最前）",
          role: "secondary_insights",
          layoutType: "grid",
          slots: [
            {
              widgetId: "w_compare",
              colSpan: 6,
              rowSpan: 1,
              minHeight: "md",
              emphasis: "normal",
              notes: "税率对比",
            },
            {
              widgetId: "w_brief",
              colSpan: 6,
              rowSpan: 1,
              minHeight: "sm",
              emphasis: "normal",
              notes: "跳档提醒",
            },
          ],
        },
        {
          id: "sec_main",
          title: "主区（把 header 误放到了中间）",
          role: "primary_workspace",
          layoutType: "grid",
          slots: [
            // Low-priority full-width row placed ahead of high-priority 4+8 row
            {
              widgetId: "w_chart",
              colSpan: 12,
              rowSpan: 1,
              minHeight: "lg",
              emphasis: "normal",
              notes: "税额对比图",
            },
            {
              widgetId: "w_sliders",
              colSpan: 4,
              rowSpan: 1,
              minHeight: "md",
              emphasis: "normal",
              notes: "参数滑块",
            },
            {
              widgetId: "w_kpis",
              colSpan: 8,
              rowSpan: 1,
              minHeight: "sm",
              emphasis: "hero",
              notes: "核心 KPI",
            },
            {
              widgetId: "w_header",
              colSpan: 12,
              rowSpan: 1,
              minHeight: "sm",
              emphasis: "normal",
              notes: "误放的标题",
            },
            {
              widgetId: "w_action_bar",
              colSpan: 12,
              rowSpan: 1,
              minHeight: "sm",
              emphasis: "subtle",
              notes: "误放的底部操作条",
            },
          ],
        },
      ],
    };

    const augmentedWidgetPlan = {
      ...bp.widgetPlan,
      widgets: [
        ...bp.widgetPlan.widgets,
        {
          id: "w_action_bar",
          componentType: "action_bar" as const,
          title: "快捷导出",
          purpose: "导出试算表",
          priority: "supporting" as const,
          interactionRole: "action" as const,
          sizeHint: "full" as const,
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "actions", value: "复制/重置" }],
        },
      ],
    };

    const sortedDesktop = enforceUniversalPriorityLayout(
      bp.intent,
      augmentedWidgetPlan,
      scrambledLayout,
    );

    // 1. Canonical section roles: header -> primary_workspace -> secondary_insights -> footer_actions
    expect(sortedDesktop.sections.map((s) => s.role)).toEqual([
      "header",
      "primary_workspace",
      "secondary_insights",
      "footer_actions",
    ]);

    // 2. Misplaced header_summary recovered to top, action_bar pinned to bottom
    expect(sortedDesktop.sections[0].slots[0].widgetId).toBe("w_header");
    expect(
      sortedDesktop.sections[sortedDesktop.sections.length - 1].slots[0].widgetId,
    ).toBe("w_action_bar");

    // 3. Within primary_workspace, the [4+8] row containing w_kpis is promoted ABOVE w_chart while preserving 4+8 pairing intact!
    const primarySlots = sortedDesktop.sections[1].slots;
    expect(primarySlots.map((s) => [s.widgetId, s.colSpan])).toEqual([
      ["w_sliders", 4],
      ["w_kpis", 8],
      ["w_chart", 12],
    ]);

    // 4. Priority map produces monotonic ranks & P1/P2/P3 tiers
    const prioMap = computeWidgetPriorityMap(
      bp.intent,
      augmentedWidgetPlan,
      sortedDesktop,
    );
    expect(prioMap.w_header.tier).toBe("P1");
    expect(prioMap.w_header.rank).toBe(1);
    expect(prioMap.w_kpis.tier).toBe("P1");
    expect(prioMap.w_action_bar.tier).toBe("P3");

    // 5. Same layout passes cleanly on PICO OS 6 too
    const picoIntent = structuredClone(bp.intent);
    picoIntent.hardwareAdaptation.hardware = "pico_os_6";
    const sortedPico = enforceUniversalPriorityLayout(
      picoIntent,
      augmentedWidgetPlan,
      scrambledLayout,
    );
    expect(sortedPico.sections[0].slots[0].widgetId).toBe("w_header");
    expect(sortedPico.sections[1].slots[0].colSpan).toBe(4);
    expect(sortedPico.sections[1].slots[1].colSpan).toBe(8);
  });

  it("enforces deterministic priority ordering across all 5 hardware platforms in full pipeline", async () => {
    const platforms: HardwareScenarioId[] = [
      "default",
      "ai_glasses_rgb",
      "android_xr_glasses",
      "pico_os_6",
      "smartphone",
    ];
    const results = await Promise.all(
      platforms.map((hw) =>
        runPipeline(
          {
            prompt: "帮我规划大理 3 天 2 晚环洱海松弛感行程",
            provider: "mock",
            hardwareScenario: hw,
          },
          { mockDelayMs: 0 },
        ),
      ),
    );

    for (const bp of results) {
      expect(bp.integrity.valid).toBe(true);
      expect(bp.integrity.score).toBe(100);
      const firstWidgetId = bp.layoutPlan.sections[0].slots[0].widgetId;
      const firstWidget = bp.widgetPlan.widgets.find((w) => w.id === firstWidgetId);
      expect(firstWidget?.componentType).toBe("header_summary");

      // Smartphone & Optical HUDs enforce single-column colSpan=12
      if (
        bp.hardwareScenario === "smartphone" ||
        bp.hardwareScenario === "ai_glasses_rgb" ||
        bp.hardwareScenario === "android_xr_glasses"
      ) {
        for (const sec of bp.layoutPlan.sections) {
          expect(sec.layoutType).toBe("stack");
          for (const slot of sec.slots) {
            expect(slot.colSpan).toBe(12);
          }
        }
      }
    }
  });

  it("sorts intra-widget payloads deterministically (KPI accent/warning first, KV verdict first & source last, checklist urgent first)", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const customWidgetPlan = {
      ...bp.widgetPlan,
      widgets: [
        {
          id: "w_kpi_test",
          componentType: "kpi_metric_row" as const,
          title: "核心指标",
          purpose: "测试",
          priority: "primary" as const,
          interactionRole: "display" as const,
          sizeHint: "full" as const,
          readsState: [],
          writesState: [],
          propsSummary: [],
        },
        {
          id: "w_kv_test",
          componentType: "key_value_details" as const,
          title: "核对明细",
          purpose: "测试",
          priority: "secondary" as const,
          interactionRole: "display" as const,
          sizeHint: "medium" as const,
          readsState: [],
          writesState: [],
          propsSummary: [],
        },
        {
          id: "w_chk_test",
          componentType: "checklist_panel" as const,
          title: "清单",
          purpose: "测试",
          priority: "supporting" as const,
          interactionRole: "input" as const,
          sizeHint: "compact" as const,
          readsState: [],
          writesState: [],
          propsSummary: [],
        },
      ],
    };

    const sorted = sortWidgetPayloadByPriority(bp.intent, customWidgetPlan, {
      engine: "static_json",
      computeProfile: "none",
      initialState: [],
      widgetData: [
        {
          widgetId: "w_kpi_test",
          payloadJson: JSON.stringify({
            metrics: [
              { label: "次要说明", value: "3 天", tone: "neutral" },
              { label: "风险提示", value: "紫外线强", tone: "warning" },
              { label: "核心总预算", value: "¥2,850", tone: "accent" },
            ],
          }),
        },
        {
          widgetId: "w_kv_test",
          payloadJson: JSON.stringify({
            pairs: [
              { label: "数据来源", value: "公开景点整理" },
              { label: "路线区域", value: "海西 + 海东" },
              { label: "核心推荐结论", value: "优先生态廊道骑行" },
            ],
          }),
        },
        {
          widgetId: "w_chk_test",
          payloadJson: JSON.stringify({
            items: [
              { id: "c1", label: "可选：喜洲拍照披肩", checked: false },
              { id: "c2", label: "普通：充电宝", checked: false },
              { id: "c3", label: "必带：高倍防晒霜与身份证件", checked: false },
            ],
          }),
        },
      ],
      computeScript: "",
      pythonScript: "",
      pythonOutputNote: "",
    });

    const kpis = JSON.parse(sorted.widgetData[0].payloadJson).metrics as Array<{
      label: string;
    }>;
    expect(kpis[0].label).toBe("核心总预算");
    expect(kpis[1].label).toBe("风险提示");

    const kv = JSON.parse(sorted.widgetData[1].payloadJson).pairs as Array<{
      label: string;
    }>;
    expect(kv[0].label).toBe("核心推荐结论");
    expect(kv[kv.length - 1].label).toBe("数据来源");

    const chk = JSON.parse(sorted.widgetData[2].payloadJson).items as Array<{
      label: string;
    }>;
    expect(chk[0].label).toContain("必带");
    expect(chk[chk.length - 1].label).toContain("可选");
  });

  it("extracts right-track layout factual queries and safely applies/filters hot-patches while blocking interactive control tampering", () => {
    const bp = buildWaveBlueprint("wave_q1_tax");
    const plan = extractLayoutFactQueries(
      bp.prompt,
      bp.intent,
      bp.widgetPlan,
      bp.layoutPlan,
    );
    expect(plan.queries.length).toBeGreaterThanOrEqual(2);
    expect(plan.targetWidgetIds.length).toBeGreaterThan(0);
    // Input controls must never appear as factual patch targets
    expect(plan.targetWidgetIds).not.toContain("w_sliders");

    const report: WebFactCheckReport = {
      status: "patched",
      providerLabel: "火山方舟原生 Web Search",
      asOfDate: "2026-12-29（周二）",
      latencyMs: 3200,
      queries: plan.queries,
      summary: "已按国家税务总局公告修正年终奖单独计税有效期至 2027-12-31。",
      sources: [
        {
          title: "关于延续实施全年一次性奖金个人所得税政策的公告",
          url: "https://www.chinatax.gov.cn/chinatax/n363/c5211076/content.html",
          sourceLabel: "国家税务总局",
        },
      ],
      widgetStatuses: [
        {
          widgetId: "w_brief",
          widgetTitle: "跳档提醒与建议",
          status: "patched",
          note: "已更新政策延续至 2027-12-31",
          sourceLabel: "国家税务总局",
          sourceUrl: "https://www.chinatax.gov.cn/chinatax/n363/c5211076/content.html",
        },
      ],
      patches: [
        {
          widgetId: "w_brief",
          widgetTitle: "跳档提醒与建议",
          fieldSummary: "政策截止日期",
          beforeValue: "未标注政策截止年限",
          afterValue: "单独计税政策延续至 2027-12-31",
          reason: "财政部 税务总局公告 2023 年第 30 号明确延续至 2027 年底",
          patchedPayloadJson: JSON.stringify({
            heading: "跳档盲区与政策有效期提醒（已联网核验）",
            bullets: [
              "经国家税务总局官网核实，全年一次性奖金单独计税政策延续执行至 2027 年 12 月 31 日。",
              "请留意 3.6 万、14.4 万、30 万等常见跳档盲区临界点。",
            ],
            conclusion: "以上口径已对照财政部/国家税务总局公告确认无误。",
          }),
          sourceLabel: "国家税务总局",
          sourceUrl: "https://www.chinatax.gov.cn/chinatax/n363/c5211076/content.html",
        },
        // Malicious/invalid patch targeting an interactive slider -> MUST be rejected!
        {
          widgetId: "w_sliders",
          widgetTitle: "误改滑块",
          fieldSummary: "非法改动控件",
          beforeValue: "a",
          afterValue: "b",
          reason: "测试拦截",
          patchedPayloadJson: JSON.stringify({ sliders: [] }),
          sourceLabel: "test",
        },
        // Malformed JSON patch -> MUST be dropped cleanly!
        {
          widgetId: "w_compare",
          widgetTitle: "损坏 JSON",
          fieldSummary: "测试坏 JSON",
          beforeValue: "a",
          afterValue: "b",
          reason: "测试拦截",
          patchedPayloadJson: "{broken-json",
          sourceLabel: "test",
        },
      ],
    };

    const patched = applyWebFactPatchesToBlueprint(bp, report);
    expect(patched.webFactCheck?.status).toBe("patched");
    // Only the 1 valid display widget patch survives!
    expect(patched.webFactCheck?.patches).toHaveLength(1);
    expect(patched.webFactCheck?.patches[0].widgetId).toBe("w_brief");

    const updatedBrief = patched.dataTrack.widgetData.find(
      (d) => d.widgetId === "w_brief",
    );
    expect(updatedBrief?.payloadJson).toContain("2027 年 12 月 31 日");
    expect(patched.factVerification?.score).toBe(100);
    expect(
      validatePipelineIntegrity(
        patched.intent,
        patched.widgetPlan,
        patched.layoutPlan,
      ).valid,
    ).toBe(true);
  });

  it("parses Volcano Ark Responses web_search citations and falls back gracefully to Wikipedia", async () => {
    expect(
      formatWebSourceLabel("https://www.chinatax.gov.cn/chinatax/test.html"),
    ).toBe("国家税务总局");
    expect(formatWebSourceLabel("https://www.mafengwo.cn/i/123.html")).toBe(
      "马蜂窝",
    );

    const mockArkFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          output: [
            { type: "web_search_call", id: "ws_1", status: "completed" },
            {
              type: "message",
              content: [
                {
                  type: "output_text",
                  text: "年终奖单独计税政策延续执行至2027年12月31日。",
                  annotations: [
                    {
                      type: "url_citation",
                      title: "财政部 税务总局公告2023年第30号",
                      url: "https://www.chinatax.gov.cn/chinatax/n363/c5211076/content.html",
                    },
                  ],
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const arkRes = await callArkResponsesWebSearch({
      input: "年终奖单独计税延续到哪一年",
      apiKey: "test-key",
      fetchImpl: mockArkFetch,
    });
    expect(arkRes.text).toContain("2027年12月31日");
    expect(arkRes.searchCallCount).toBe(1);
    expect(arkRes.citations).toHaveLength(1);
    expect(arkRes.citations[0].sourceLabel).toBe("国家税务总局");

    // Fallback test: Ark returns 404 -> falls back cleanly to Chinese Wikipedia
    const mockFallbackFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/responses")) {
        return new Response(
          JSON.stringify({ error: { message: "not enabled" } }),
          {
            status: 404,
          },
        );
      }
      return new Response(
        JSON.stringify({
          query: {
            search: [
              {
                title: "苍山",
                snippet:
                  "苍山位于云南省大理白族自治州，<span class='searchmatch'>感通索道</span>可达清碧溪。",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const wikiRes = await searchWebFacts({
      query: "大理苍山感通索道",
      apiKey: "test-key",
      fetchImpl: mockFallbackFetch,
    });
    expect(wikiRes.provider).toBe("wikipedia");
    expect(wikiRes.citations[0].title).toBe("苍山");
    expect(wikiRes.citations[0].snippet).toContain("感通索道");
  });

  it("serves POST /api/pipeline/fact-check cleanly in mock mode", async () => {
    const bp = buildWaveBlueprint("wave_q1_tax");
    const req = new Request("http://localhost:3000/api/pipeline/fact-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blueprint: bp, provider: "mock" }),
    });
    const res = await factCheckPost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      report: WebFactCheckReport;
    };
    expect(json.ok).toBe(true);
    expect(json.report.status).toBe("verified");
    expect(json.report.widgetStatuses.length).toBeGreaterThan(0);
  });

  it("allows benign object keys/properties like { location: ... } & stop.location in computeScript while still blocking bare global/prototype attacks", () => {
    const timelineScript = `
      const slot = helpers.str(state.departSlot, "08:00");
      const items = [
        { time: slot, title: "鼓浪屿登岛", location: "邮轮中心厦鼓码头", note: "提前30分钟检票" },
        { time: "14:00", title: "环岛路", location: "曾厝垵", note: "看海漫步" }
      ];
      const firstLoc = items[0].location;
      return { w_timeline: { items }, w_alert: { severity: "info", title: firstLoc, message: "ok" } };
    `;
    expect(validateComputeScriptSafety(timelineScript)).toEqual({ safe: true });

    // Bare global references & prototype gadgets MUST remain blocked!
    expect(validateComputeScriptSafety('location = "https://evil.test"; return {};').safe).toBe(false);
    expect(validateComputeScriptSafety("const u = location.href; return {};").safe).toBe(false);
    expect(validateComputeScriptSafety("window.location.reload(); return {};").safe).toBe(false);
    expect(validateComputeScriptSafety('alert("xss"); return {};').safe).toBe(false);
    expect(validateComputeScriptSafety("const c = ({}).constructor; return {};").safe).toBe(false);
    expect(validateComputeScriptSafety("const p = state.__proto__; return {};").safe).toBe(false);
  });

  it("retries transient HTTP 429 and 503 errors automatically in callArkStructured", async () => {
    let calls = 0;
    const flakyFetch: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: { message: "Rate limit" } }), { status: 429 });
      }
      if (calls === 2) {
        return new Response(JSON.stringify({ error: { message: "Service busy" } }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ ok: true }) }, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const res = await callArkStructured({
      schemaName: "retry_test",
      zodSchema: z.object({ ok: z.boolean() }),
      preferJsonObject: true,
      prompt: { system: "sys", user: "usr" },
      config: { model: "deepseek-v4-1-flash-261214", thinkingMode: "disabled" },
      apiKey: "test-key",
      fetchImpl: flakyFetch,
    });
    expect(res.data.ok).toBe(true);
    expect(calls).toBe(3);
    expect(res.telemetry.repairedByRetry).toBe(true);
  });

  it("falls back to Volcano Ark web_search for Xiamen weather when Open-Meteo is unreachable and preserves weather across all fallback widgets", async () => {
    const chinaBlockedFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("open-meteo.com") || url.includes("nominatim") || url.includes("image.baidu.com")) {
        throw new Error("ETIMEDOUT overseas API blocked");
      }
      if (url.includes("/responses")) {
        return new Response(
          JSON.stringify({
            output: [
              { type: "web_search_call", status: "completed" },
              {
                type: "message",
                content: [
                  {
                    type: "output_text",
                    text: "厦门今日阴有小雨 12~17°C（降水概率80%），明日多云 13~20°C，建议带折叠伞与防风薄外套。",
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      // Anchor structured JSON call
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  coreVerdict: "厦门今明12~20°C，今日有小雨需带伞",
                  canonicalFacts: [
                    { key: "xiamen_temp", label: "厦门气温", value: "12~20°C" },
                    { key: "xiamen_rain", label: "降水提醒", value: "今日小雨需带伞" },
                  ],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 20, total_tokens: 40 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const anchor = await buildSharedFactAnchor({
      prompt: "明天去厦门出差，看下厦门天气和鼓浪屿周边安排",
      provider: "ark",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      apiKey: "test-key",
      fetchImpl: chinaBlockedFetch,
    });

    const weatherTrace = anchor.liveDataSources.find((t) => t.kind === "weather");
    expect(weatherTrace?.ok).toBe(true);
    expect(weatherTrace?.provider).toBe("ark_web_search");
    expect(anchor.liveGroundingSnippet).toContain("厦门");
    expect(anchor.liveGroundingSnippet).toContain("12~17°C");

    // Verify grounded fallback synthesizer fills 100% of custom LLM widgetIds with real Xiamen weather
    const bp = buildWaveBlueprint("wave_q1_tax");
    const customWp = {
      ...bp.widgetPlan,
      widgets: [
        { ...bp.widgetPlan.widgets[0], id: "w_xm_header", componentType: "header_summary" as const, title: "厦门天气" },
        { ...bp.widgetPlan.widgets[2], id: "w_xm_alert", componentType: "alert_callout" as const, title: "降雨提醒" },
        { ...bp.widgetPlan.widgets[2], id: "w_xm_kpi", componentType: "kpi_metric_row" as const, title: "实时气温" },
        { ...bp.widgetPlan.widgets[5], id: "w_xm_details", componentType: "key_value_details" as const, title: "天气明细" },
      ],
    };
    const fallbackTrack = synthesizeGroundedFallbackDataTrack(
      "明天去厦门出差",
      bp.intent,
      customWp,
      anchor,
    );
    expect(fallbackTrack.widgetData.map((d) => d.widgetId)).toEqual([
      "w_xm_header",
      "w_xm_alert",
      "w_xm_kpi",
      "w_xm_details",
    ]);
    const serialized = JSON.stringify(fallbackTrack.widgetData);
    expect(serialized).toContain("厦门");
    expect(serialized).toContain("12~17°C");
  });

  it("guarantees P3 NEVER precedes P2 on any hardware platform and omits P3 from visible Live UI sections with clean 12-col reflow", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    // Construct a glasses HUD layout where a P3 supporting disclosure/brief was mistakenly placed ABOVE P2 controls & timeline
    const glassesIntent = structuredClone(bp.intent);
    glassesIntent.hardwareAdaptation.hardware = "ai_glasses_rgb";
    const mixedWp = {
      ...bp.widgetPlan,
      widgets: [
        { ...bp.widgetPlan.widgets[0], id: "w_h", componentType: "header_summary" as const, priority: "primary" as const, interactionRole: "display" as const },
        { ...bp.widgetPlan.widgets[0], id: "w_p3_disc", componentType: "disclosure_sheet" as const, priority: "supporting" as const, interactionRole: "display" as const },
        { ...bp.widgetPlan.widgets[0], id: "w_p3_brief", componentType: "markdown_brief" as const, priority: "supporting" as const, interactionRole: "display" as const },
        { ...bp.widgetPlan.widgets[0], id: "w_p2_ctrl", componentType: "stepper_toggle_group" as const, priority: "supporting" as const, interactionRole: "input" as const },
        { ...bp.widgetPlan.widgets[0], id: "w_p2_gallery", componentType: "media_gallery" as const, priority: "supporting" as const, interactionRole: "display" as const },
        { ...bp.widgetPlan.widgets[0], id: "w_p1_kpi", componentType: "kpi_metric_row" as const, priority: "primary" as const, interactionRole: "display" as const },
      ],
    };
    const scrambledHud: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "sec_hud",
          title: "HUD",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_p3_disc", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "" },
            { widgetId: "w_p3_brief", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "" },
            { widgetId: "w_p2_gallery", colSpan: 12, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
            { widgetId: "w_p2_ctrl", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_p1_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
            { widgetId: "w_h", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };

    const sortedHud = enforceUniversalPriorityLayout(glassesIntent, mixedWp, scrambledHud);
    const prioMap = computeWidgetPriorityMap(glassesIntent, mixedWp, sortedHud);
    const tierSeq = sortedHud.sections[0].slots.map((s) => prioMap[s.widgetId].tier);

    // Strictly monotonic: P1... -> P2... -> P3... (no P3 ever before P2!)
    const rankNum = (t: string) => (t === "P1" ? 1 : t === "P2" ? 2 : 3);
    for (let i = 1; i < tierSeq.length; i += 1) {
      expect(rankNum(tierSeq[i])).toBeGreaterThanOrEqual(rankNum(tierSeq[i - 1]));
    }
    expect(prioMap.w_p2_gallery.tier).toBe("P2");
    expect(prioMap.w_p3_disc.tier).toBe("P3");
    expect(prioMap.w_p3_brief.tier).toBe("P3");

    // Live UI filtering removes ALL P3 slots AND any non-P1 media_gallery cleanly
    const { visibleSections, hiddenP3Count, hiddenNonP1MediaCount } =
      filterVisiblePrioritySections(sortedHud.sections, prioMap, true);
    expect(hiddenP3Count).toBe(2);
    expect(hiddenNonP1MediaCount).toBe(1);
    const visibleIds = visibleSections.flatMap((s) =>
      s.slots.map((slot) => slot.widgetId),
    );
    expect(visibleIds).not.toContain("w_p2_gallery");
    const visibleTiers = visibleIds.map((id) => prioMap[id].tier);
    expect(visibleTiers).not.toContain("P3");

    // Desktop 12-col reflow: a 7+5 row whose 5-col sibling is P3 expands the surviving P2 sibling cleanly to colSpan 12!
    const desktopRowReflow = filterVisiblePrioritySections(
      [
        {
          id: "sec_pair",
          title: "配对测试",
          role: "primary_workspace",
          layoutType: "grid",
          slots: [
            { widgetId: "w_p2_ctrl", colSpan: 7, rowSpan: 1, minHeight: "md", emphasis: "normal", notes: "" },
            { widgetId: "w_p3_brief", colSpan: 5, rowSpan: 1, minHeight: "md", emphasis: "subtle", notes: "" },
          ],
        },
      ],
      prioMap,
      false,
    );
    expect(desktopRowReflow.hiddenP3Count).toBe(1);
    expect(desktopRowReflow.visibleSections[0].slots).toHaveLength(1);
    expect(desktopRowReflow.visibleSections[0].slots[0].colSpan).toBe(12);
  });

  it("prunes P3 widgets, cascade-orphaned controls, stateModel keys, and reflows 12-col grid upstream with score=100", () => {
    const bp = buildWaveBlueprint("wave_q1_tax");
    const customWp = {
      ...bp.widgetPlan,
      stateModel: [
        ...bp.widgetPlan.stateModel,
        {
          key: "onlyForP3Filter",
          label: "仅P3筛选",
          valueType: "string" as const,
          defaultValue: "all",
          description: "仅控制 P3 折叠抽屉",
        },
      ],
      dataContract: {
        ...bp.widgetPlan.dataContract,
        outputFields: [
          ...bp.widgetPlan.dataContract.outputFields,
          {
            key: "p3_disc_data",
            label: "折叠明细",
            shape: "object",
            consumedByWidgets: ["w_p3_disc"],
          },
        ],
      },
      widgets: [
        ...bp.widgetPlan.widgets.map((w) =>
          w.id === "w_brief" ? { ...w, priority: "supporting" as const } : w,
        ),
        {
          id: "w_p3_only_ctrl",
          componentType: "filter_bar" as const,
          title: "折叠筛选",
          purpose: "筛选 P3 抽屉",
          priority: "secondary" as const,
          interactionRole: "input" as const,
          sizeHint: "full" as const,
          readsState: ["onlyForP3Filter"],
          writesState: ["onlyForP3Filter"],
          propsSummary: [{ key: "facets", value: "all" }],
        },
        {
          id: "w_p3_disc",
          componentType: "disclosure_sheet" as const,
          title: "次要说明抽屉",
          purpose: "低优先级说明",
          priority: "supporting" as const,
          interactionRole: "display" as const,
          sizeHint: "medium" as const,
          readsState: ["onlyForP3Filter"],
          writesState: [],
          propsSummary: [{ key: "groups", value: "1" }],
        },
        {
          id: "w_p3_action",
          componentType: "action_bar" as const,
          title: "底部导出条",
          purpose: "复制分享",
          priority: "supporting" as const,
          interactionRole: "action" as const,
          sizeHint: "full" as const,
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "actions", value: "复制" }],
        },
      ],
    };

    const rawSections: LayoutPlanResult["sections"] = [
      ...bp.layoutPlan.sections,
      {
        id: "sec_p3_mix",
        title: "次要区",
        role: "secondary_insights",
        layoutType: "grid",
        slots: [
          { widgetId: "w_p3_only_ctrl", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          { widgetId: "w_p3_disc", colSpan: 6, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "" },
        ],
      },
      {
        id: "sec_footer",
        title: "底部操作",
        role: "footer_actions",
        layoutType: "stack",
        slots: [
          { widgetId: "w_p3_action", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "" },
        ],
      },
    ];
    const customLayout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: rawSections.filter((s) => s.slots.length > 0),
    };

    const pruned = pruneP3WidgetsBeforeDownstream(bp.intent, customWp, customLayout);
    const prunedIds = pruned.prunedWidgets.map((w) => w.id);
    expect(prunedIds).toContain("w_brief");
    expect(prunedIds).toContain("w_p3_disc");
    expect(prunedIds).toContain("w_p3_action");
    // Filter bar whose ONLY reader was pruned P3 disclosure_sheet is cascade-pruned too!
    expect(prunedIds).toContain("w_p3_only_ctrl");

    const keptIds = pruned.widgetPlan.widgets.map((w) => w.id);
    expect(keptIds).not.toContain("w_brief");
    expect(keptIds).not.toContain("w_p3_disc");
    expect(keptIds).not.toContain("w_p3_action");
    expect(keptIds).not.toContain("w_p3_only_ctrl");
    expect(pruned.widgetPlan.stateModel.map((s) => s.key)).not.toContain("onlyForP3Filter");
    expect(
      pruned.widgetPlan.dataContract.outputFields.some((f) =>
        f.consumedByWidgets.includes("w_p3_disc"),
      ),
    ).toBe(false);

    // Surviving w_compare sibling auto-expands from colSpan=6 to colSpan=12 with zero grid gaps!
    const compareSlot = pruned.layoutPlan.sections
      .flatMap((s) => s.slots)
      .find((s) => s.widgetId === "w_compare");
    expect(compareSlot?.colSpan).toBe(12);

    const integrity = validatePipelineIntegrity(
      bp.intent,
      pruned.widgetPlan,
      pruned.layoutPlan,
      { prunedP3Count: pruned.prunedWidgets.length },
    );
    expect(integrity.valid).toBe(true);
    expect(integrity.score).toBe(100);
  });

  it("skips ALL downstream Hop 2 LLM inference (Data Track & Polish) for pruned P3 widgets in turbo_2hop ark mode", async () => {
    const turboPrompt = buildTurboPlanPrompt(
      "明天去厦门出差，看下厦门天气和鼓浪屿周边安排",
      "ai_glasses_rgb",
    );
    expect(turboPrompt.system).toContain("源头省略 P3");
    expect(turboPrompt.system).toContain("action_bar");
    expect(turboPrompt.system).toContain("disclosure_sheet");

    const capturedPrompts: string[] = [];
    const mockArkFetch: typeof fetch = async (_url, init) => {
      const bodyStr = String(init?.body ?? "");
      capturedPrompts.push(bodyStr);
      const callIdx = capturedPrompts.length;

      // Call 1: Hop 1 TurboWire deliberately emits 3 P1/P2 widgets + 2 P3 widgets (disclosure_sheet & action_bar)
      if (callIdx === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: {
                      uiNeeded: true,
                      primaryIntent: "plan_itinerary",
                      taskDomain: "商旅出行",
                      taskTitle: "厦门商旅天气与鼓浪屿",
                      coreProblem: "掌握厦门天气与鼓浪屿半日高效安排",
                      nextActions: ["抬眼看天气与带伞判定", "按船班时间前往鼓浪屿"],
                      decisions: [],
                      requiredInfo: ["厦门气温降水", "鼓浪屿船票与路线"],
                      acq: [
                        {
                          n: "厦门实时天气",
                          ch: "tool_or_api",
                          rt: "external_api",
                          d: "实时天气接口",
                        },
                      ],
                      hw: {
                        inputs: ["Neural Band 捏合"],
                        sensors: [],
                        constraint: "600x600 单列 HUD",
                        shift: "主动视觉全显 P1/P2",
                      },
                      runtime: "static_json",
                      eff: 3,
                      cnt: 7,
                      quadrant: "Q3_BRIEF",
                      rationale: "以实时天气与日程为主",
                    },
                    state: [],
                    widgets: [
                      { id: "w_head", type: "header_summary", title: "厦门天气与鼓浪屿", reads: [], writes: [], hint: "摘要" },
                      { id: "w_kpi", type: "kpi_metric_row", title: "核心天气指标", reads: [], writes: [], hint: "气温/降水" },
                      { id: "w_timeline", type: "timeline_schedule", title: "鼓浪屿日程", reads: [], writes: [], hint: "船班与动线" },
                      { id: "w_p3_disc", type: "disclosure_sheet", title: "冗余折叠明细", reads: [], writes: [], hint: "P3 不应进 Hop2" },
                      { id: "w_p3_actions", type: "action_bar", title: "冗余底部操作", reads: [], writes: [], hint: "P3 不应进 Hop2" },
                    ],
                    layout: {
                      archetype: "single_column_flow",
                      sections: [
                        {
                          role: "primary_workspace",
                          title: "HUD",
                          type: "stack",
                          slots: [
                            { w: "w_head", span: 12, emp: "normal" },
                            { w: "w_kpi", span: 12, emp: "hero" },
                            { w: "w_timeline", span: 12, emp: "normal" },
                            { w: "w_p3_disc", span: 12, emp: "subtle" },
                            { w: "w_p3_actions", span: 12, emp: "subtle" },
                          ],
                        },
                      ],
                    },
                  }),
                },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 120, total_tokens: 220 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      // Call 2 or 3: Hop 2 Data Track OR Polish (runs in parallel)
      if (bodyStr.includes("widgetData") || bodyStr.includes("aui_data_track") || bodyStr.includes("左轨")) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    engine: "static_json",
                    computeProfile: "none",
                    initialState: {},
                    widgetData: [
                      { widgetId: "w_head", payload: { title: "厦门出差助手", subtitle: "明日 14~20°C 晴转多云", tags: ["厦门"] } },
                      { widgetId: "w_kpi", payload: { metrics: [{ label: "气温", value: "14~20°C", tone: "accent" }] } },
                      { widgetId: "w_timeline", payload: { items: [{ time: "09:00", title: "厦鼓码头乘船", location: "邮轮中心" }] } },
                    ],
                    computeScript: "",
                    pythonScript: "",
                    pythonOutputNote: "",
                  }),
                },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 80, completion_tokens: 90, total_tokens: 170 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      // Polish response
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  accent: "cobalt",
                  density: "compact",
                  surfaceTone: "crisp",
                  emphasisWidgetId: "w_kpi",
                  polishNotes: ["HUD 精简 P1/P2 优先"],
                }),
              },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 50, completion_tokens: 30, total_tokens: 80 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const bp = await runPipeline(
      {
        prompt: "明天去厦门出差，看下厦门天气和鼓浪屿周边安排",
        provider: "ark",
        hardwareScenario: "ai_glasses_rgb",
        executionMode: "turbo_2hop",
        llmPolish: true,
        enableWebFactCheck: false,
      },
      { apiKey: "test-key", fetchImpl: mockArkFetch },
    );

    // 1. Downstream Hop 2 prompts (Data Track & Polish) MUST NOT receive pruned P3 widget IDs!
    const hop2Prompts = capturedPrompts.slice(1);
    expect(hop2Prompts.length).toBeGreaterThanOrEqual(2);
    for (const p of hop2Prompts) {
      expect(p).not.toContain("w_p3_disc");
      expect(p).not.toContain("w_p3_actions");
    }

    // 2. Blueprint only carries P1/P2 widgets & data, and cleanly reports the 2 upstream-pruned P3 widgets
    expect(bp.widgetPlan.widgets.map((w) => w.id)).toEqual([
      "w_head",
      "w_kpi",
      "w_timeline",
    ]);
    expect(bp.dataTrack.widgetData.map((d) => d.widgetId)).toEqual([
      "w_head",
      "w_kpi",
      "w_timeline",
    ]);
    expect(bp.prunedP3Widgets?.map((w) => w.id)).toEqual([
      "w_p3_disc",
      "w_p3_actions",
    ]);
    expect(bp.integrity.valid).toBe(true);
    expect(bp.integrity.score).toBe(100);
  });

  it("deduplicates concurrent in-flight lookups and serves cached hits in TtlDedupeCache", async () => {
    const cache = new TtlDedupeCache<string>(60_000, 10);
    let runs = 0;
    const compute = async () => {
      runs += 1;
      await new Promise((r) => setTimeout(r, 15));
      return `val-${runs}`;
    };

    // 5 concurrent callers share a single in-flight promise
    const results = await Promise.all(
      Array.from({ length: 5 }, () => cache.getOrCompute("xiamen:日光岩", compute)),
    );
    expect(runs).toBe(1);
    expect(results).toEqual(["val-1", "val-1", "val-1", "val-1", "val-1"]);

    // Subsequent call hits TTL cache with 0 compute calls
    const cached = await cache.getOrCompute("xiamen:日光岩", compute);
    expect(cached).toBe("val-1");
    expect(runs).toBe(1);
  });

  it("avoids unnecessary dynamic_js computeScript on pure static view switches while keeping it for sliders/formulas", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const staticViewSwitchPlan = {
      ...bp.widgetPlan,
      dataContract: { ...bp.widgetPlan.dataContract, computeEngine: "none" as const },
      stateModel: [
        { key: "slot", label: "时段", valueType: "string" as const, defaultValue: "morning", description: "切换时段" },
      ],
      widgets: [
        { ...bp.widgetPlan.widgets[0], id: "w_h", componentType: "header_summary" as const, interactionRole: "display" as const, readsState: [], writesState: [] },
        { ...bp.widgetPlan.widgets[0], id: "w_seg", componentType: "segmented_toggle" as const, interactionRole: "input" as const, readsState: ["slot"], writesState: ["slot"] },
        { ...bp.widgetPlan.widgets[0], id: "w_tl", componentType: "timeline_schedule" as const, interactionRole: "display" as const, readsState: ["slot"], writesState: [] },
        { ...bp.widgetPlan.widgets[0], id: "w_gal", componentType: "media_gallery" as const, interactionRole: "display" as const, readsState: ["slot"], writesState: [] },
      ],
    };
    expect(widgetPlanNeedsDynamicCompute(staticViewSwitchPlan)).toBe(false);

    // Formula controls (slider) still trigger dynamic_js computeScript
    const sliderPlan = {
      ...staticViewSwitchPlan,
      widgets: [
        ...staticViewSwitchPlan.widgets,
        { ...bp.widgetPlan.widgets[0], id: "w_slider", componentType: "parameter_slider" as const, interactionRole: "input" as const, readsState: ["slot"], writesState: ["slot"] },
      ],
    };
    expect(widgetPlanNeedsDynamicCompute(sliderPlan)).toBe(true);

    // Scoped Hop 2 prompt ONLY includes schemas for the 4 widgets actually present & omits imageUrl copying
    const dtPrompt = buildDataTrackPrompt("厦门鼓浪屿半日游", bp.intent, staticViewSwitchPlan);
    expect(dtPrompt.system).toContain("`timeline_schedule`");
    expect(dtPrompt.system).toContain("`media_gallery`");
    expect(dtPrompt.system).toContain("不要输出 `imageUrl`");
    expect(dtPrompt.system).not.toContain("`calendar_agenda`");
    expect(dtPrompt.system).not.toContain("`donut_breakdown_chart`");

    // Scoped Hop 1 prompt omits forbidden glasses widgets & raw image URLs from anchor
    const glassesPrompt = buildTurboPlanPrompt("厦门天气和鼓浪屿", "ai_glasses_rgb", {
      asOfDate: "2026-12-29（周二）",
      isoDate: "2026-12-29",
      prompt: "厦门天气和鼓浪屿",
      coreVerdict: "明日 12~20°C 降水 0%",
      canonicalFacts: [{ key: "temp", label: "气温", value: "12~20°C", source: "live_api" }],
      liveGroundingSnippet: "",
      liveDataSources: [],
      webImages: [
        { id: "b1", title: "日光岩", imageUrl: "https://img0.baidu.com/very-long-fake-url.jpg", sourceLabel: "百度" },
      ],
      generatedAt: new Date().toISOString(),
      latencyMs: 500,
      provider: "ark",
    });
    expect(glassesPrompt.system).not.toContain("- `comparison_table`");
    expect(glassesPrompt.system).not.toContain("- `calendar_agenda`");
    expect(glassesPrompt.user).not.toContain("https://img0.baidu.com/very-long-fake-url.jpg");
    expect(glassesPrompt.system).toContain("精确绑定 `reads` 作用域");
  });

  it("promotes controls that drive P1 content to P1 · 控参, keeps HUD glance-first, and prevents P2-only controls from preceding independent P1 KPIs", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");

    // Case 1: segmented_toggle writes `dayMode` which is read by P1 `w_kpi`
    const p1DriverWp = {
      ...bp.widgetPlan,
      stateModel: [
        { key: "dayMode", label: "日期档位", valueType: "string" as const, defaultValue: "tomorrow", description: "切换今日/明日" },
      ],
      widgets: [
        { ...bp.widgetPlan.widgets[0], id: "w_head", componentType: "header_summary" as const, priority: "primary" as const, interactionRole: "display" as const, readsState: [], writesState: [] },
        { ...bp.widgetPlan.widgets[0], id: "w_alert", componentType: "alert_callout" as const, priority: "primary" as const, interactionRole: "display" as const, readsState: [], writesState: [] },
        { ...bp.widgetPlan.widgets[0], id: "w_kpi", componentType: "kpi_metric_row" as const, priority: "primary" as const, interactionRole: "display" as const, readsState: ["dayMode"], writesState: [] },
        { ...bp.widgetPlan.widgets[0], id: "w_toggle", componentType: "segmented_toggle" as const, priority: "secondary" as const, interactionRole: "input" as const, readsState: ["dayMode"], writesState: ["dayMode"] },
        { ...bp.widgetPlan.widgets[0], id: "w_timeline", componentType: "timeline_schedule" as const, priority: "secondary" as const, interactionRole: "display" as const, readsState: ["dayMode"], writesState: [] },
      ],
    };

    const stackedLayout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "sec_h",
          title: "头部",
          role: "header",
          layoutType: "stack",
          slots: [{ widgetId: "w_head", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" }],
        },
        {
          id: "sec_main",
          title: "主区",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_timeline", colSpan: 12, rowSpan: 1, minHeight: "lg", emphasis: "normal", notes: "" },
            { widgetId: "w_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
            { widgetId: "w_toggle", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_alert", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };

    // 1A. Desktop: promoted P1 control sorts right above P1 KPI (and strictly ahead of P2 timeline)
    const desktopSorted = enforceUniversalPriorityLayout(bp.intent, p1DriverWp, stackedLayout);
    const desktopMap = computeWidgetPriorityMap(bp.intent, p1DriverWp, desktopSorted);
    expect(desktopMap.w_toggle.tier).toBe("P1");
    expect(desktopMap.w_toggle.isP1ControlDriver).toBe(true);
    expect(desktopMap.w_toggle.drivesP1WidgetIds).toEqual(["w_kpi"]);
    expect(desktopSorted.sections.flatMap((s) => s.slots.map((x) => x.widgetId))).toEqual([
      "w_head",
      "w_alert",
      "w_toggle",
      "w_kpi",
      "w_timeline",
    ]);

    // 1B. Optical HUD (Meta Glasses): promoted to P1 · 控参, yet stays Glance-first (alert & KPI before toggle, toggle before P2 timeline)
    const glassesIntent = structuredClone(bp.intent);
    glassesIntent.hardwareAdaptation.hardware = "ai_glasses_rgb";
    const hudSorted = enforceUniversalPriorityLayout(glassesIntent, p1DriverWp, stackedLayout);
    const hudMap = computeWidgetPriorityMap(glassesIntent, p1DriverWp, hudSorted);
    expect(hudMap.w_toggle.tier).toBe("P1");
    expect(hudMap.w_toggle.isP1ControlDriver).toBe(true);
    expect(hudSorted.sections[0].slots.map((x) => x.widgetId)).toEqual([
      "w_head",
      "w_alert",
      "w_kpi",
      "w_toggle",
      "w_timeline",
    ]);

    // Case 2: Local P2 segmented_toggle ONLY drives P2 `w_timeline` while `w_kpi` is static P1
    const localSwitchWp = {
      ...p1DriverWp,
      widgets: p1DriverWp.widgets.map((w) =>
        w.id === "w_kpi" ? { ...w, readsState: [] } : w,
      ),
    };
    const controlsAbovePrimaryLayout: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "sec_h",
          title: "头部",
          role: "header",
          layoutType: "stack",
          slots: [{ widgetId: "w_head", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" }],
        },
        {
          id: "sec_ctrl",
          title: "局部切换",
          role: "controls",
          layoutType: "stack",
          slots: [{ widgetId: "w_toggle", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" }],
        },
        {
          id: "sec_main",
          title: "主区",
          role: "primary_workspace",
          layoutType: "stack",
          slots: [
            { widgetId: "w_alert", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
            { widgetId: "w_timeline", colSpan: 12, rowSpan: 1, minHeight: "lg", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };

    const localSorted = enforceUniversalPriorityLayout(bp.intent, localSwitchWp, controlsAbovePrimaryLayout);
    const localMap = computeWidgetPriorityMap(bp.intent, localSwitchWp, localSorted);
    expect(localMap.w_toggle.tier).toBe("P2");
    expect(localMap.w_toggle.isP1ControlDriver).toBeUndefined();
    // Independent P1 alert & KPI are lifted above P2 controls so strict P1 -> P2 order holds across sections!
    expect(localSorted.sections.flatMap((s) => s.slots.map((x) => x.widgetId))).toEqual([
      "w_head",
      "w_alert",
      "w_kpi",
      "w_toggle",
      "w_timeline",
    ]);
    const tierOrder = localSorted.sections
      .flatMap((s) => s.slots)
      .map((s) => localMap[s.widgetId].tier);
    expect(tierOrder).toEqual(["P1", "P1", "P1", "P2", "P2"]);
  });

  it("strips stray numbers, leading numbering prefixes, and echoed placeholders from nextActions", () => {
    expect(
      sanitizeShortTextList(
        [1, "1", "结合硬件的下一步1", "下一步2", "1. 对比昆明与厦门天气", "• 切换出行天数", "2、切换出行天数"],
        ["默认动作"],
      ),
    ).toEqual(["对比昆明与厦门天气", "切换出行天数"]);

    expect(sanitizeShortTextList(["1", "2.", "下一步1"], ["查看核心结论"])).toEqual([
      "查看核心结论",
    ]);
  });

  it("extracts multiple cities in prompt order and fetches BOTH Kunming & Xiamen weather in Step 0", async () => {
    expect(extractKnownCities("元旦去昆明还是厦门旅游？看下昆明和厦门的天气")).toEqual([
      "昆明",
      "厦门",
    ]);

    const queriedCoords: string[] = [];
    const dualWeatherFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("api.open-meteo.com/v1/forecast")) {
        queriedCoords.push(url);
        const isKunming = url.includes("latitude=25.039");
        return new Response(
          JSON.stringify({
            current: {
              time: "2026-12-29T20:00",
              temperature_2m: isKunming ? 16.0 : 15.0,
              apparent_temperature: isKunming ? 14.5 : 13.9,
              relative_humidity_2m: isKunming ? 50 : 83,
              wind_speed_10m: isKunming ? 8.0 : 12.0,
              weather_code: isKunming ? 1 : 61,
            },
            daily: {
              time: ["2026-12-29", "2026-12-30", "2026-12-31"],
              weather_code: isKunming ? [0, 1, 2] : [61, 45, 2],
              temperature_2m_max: isKunming ? [21, 22, 22] : [17, 20, 21],
              temperature_2m_min: isKunming ? [7, 9, 10] : [12, 12, 13],
              precipitation_probability_max: isKunming ? [0, 5, 10] : [86, 0, 0],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("image.baidu.com")) {
        throw new Error("skip images in unit test");
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  coreVerdict: "昆明晴暖无雨(7~21°C)，厦门今日有雨(12~17°C)",
                  canonicalFacts: [
                    { key: "km_temp", label: "昆明气温", value: "16°C" },
                    { key: "xm_temp", label: "厦门气温", value: "15°C" },
                  ],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 20, total_tokens: 40 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const anchor = await buildSharedFactAnchor({
      prompt: "元旦去昆明还是厦门旅游？看下两地天气对比",
      provider: "ark",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      apiKey: "test-key",
      fetchImpl: dualWeatherFetch,
    });

    expect(queriedCoords.length).toBe(2);
    const weatherTraces = anchor.liveDataSources.filter((t) => t.kind === "weather" && t.ok);
    expect(weatherTraces.map((t) => t.query).sort()).toEqual(["厦门", "昆明"]);
    expect(anchor.liveGroundingSnippet).toContain("城市=昆明");
    expect(anchor.liveGroundingSnippet).toContain("城市=厦门");
    expect(anchor.canonicalFacts.some((f) => f.label === "昆明实测气温")).toBe(true);
    expect(anchor.canonicalFacts.some((f) => f.label === "厦门实测气温")).toBe(true);
  });

  it("falls back to Volcano Ark Beijing web_search inside fetchLiveWeather when Open-Meteo fails on China networks", async () => {
    const chinaBlockedToolFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("open-meteo.com")) {
        throw new Error("ETIMEDOUT open-meteo blocked");
      }
      if (url.includes("/responses")) {
        return new Response(
          JSON.stringify({
            output: [
              { type: "web_search_call", status: "completed" },
              {
                type: "message",
                content: [
                  {
                    type: "output_text",
                    text: JSON.stringify({
                      tempC: 16.9,
                      feelsLikeC: 15.5,
                      humidityPct: 52,
                      windKmh: 9,
                      precipProbPct: 0,
                      condition: "晴",
                      daily: [
                        { date: "2026-12-29", minC: 7, maxC: 20, condition: "晴", precipProbPct: 0 },
                      ],
                    }),
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`unexpected url ${url}`);
    };

    const w = await fetchLiveWeather({
      city: "昆明",
      arkApiKey: "test-key",
      allowArkFallback: true,
      fetchImpl: chinaBlockedToolFetch,
    });
    expect(w.provider).toBe("ark_web_search");
    expect(w.resolvedName).toBe("昆明");
    expect(w.tempC).toBe(16.9);
    expect(w.condition).toBe("晴");
    expect(w.rainWarning).toBe(false);
    expect(w.daily[0]?.maxC).toBe(20);
  });

  it("maps Zhongguancun to Beijing, detects Japanese dining ranking cues, and grounds real top venues in Step 0 via Ark web_search", async () => {
    const query = "中关村附近评分最好的日料店";
    expect(extractKnownCities(query)).toEqual(["北京"]);
    expect(extractLocalPlaceCue(query)).toEqual({
      keyword: "日料店",
      district: "中关村",
      isLocalRanking: true,
    });
    expect(promptWantsWebImages(query)).toBe(true);

    let responsesCalled = 0;
    const localRankingFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/responses")) {
        responsesCalled += 1;
        return new Response(
          JSON.stringify({
            output: [
              { type: "web_search_call", status: "completed" },
              {
                type: "message",
                content: [
                  {
                    type: "output_text",
                    text: "1. 菊乃井日料（中关村店）4.9分 人均480元 招牌鹅肝寿司 中关村广场购物中心 11:30-22:00；2. 鸟阵烧鸟居酒屋（五道口）4.8分 人均198元 招牌提灯烤串；3. 将太无二（领展广场店）4.7分 人均165元 招牌CBD卷。",
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("image.baidu.com")) {
        throw new Error("skip image search in unit test");
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  coreVerdict: "中关村高分日料Top3：菊乃井4.9分、鸟阵4.8分、将太无二4.7分",
                  canonicalFacts: [
                    { key: "shop_1", label: "第1名", value: "菊乃井日料 4.9分 人均480元" },
                    { key: "shop_2", label: "第2名", value: "鸟阵烧鸟居酒屋 4.8分 人均198元" },
                    { key: "shop_3", label: "第3名", value: "将太无二 4.7分 人均165元" },
                  ],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 30, completion_tokens: 30, total_tokens: 60 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const anchor = await buildSharedFactAnchor({
      prompt: query,
      provider: "ark",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      apiKey: "test-key",
      fetchImpl: localRankingFetch,
    });

    expect(responsesCalled).toBe(1);
    const placesTrace = anchor.liveDataSources.find((t) => t.kind === "places" && t.ok);
    expect(placesTrace?.provider).toBe("ark_web_search");
    expect(anchor.liveGroundingSnippet).toContain("菊乃井日料");
    expect(anchor.liveGroundingSnippet).toContain("鸟阵烧鸟居酒屋");
    expect(anchor.canonicalFacts.some((f) => f.value.includes("将太无二"))).toBe(true);
  });

  it("removes optical-glasses cnt clamp and equalizes media_gallery + alert_callout guidance across all 5 hardware prompts", () => {
    expect(TURBO_WIRE_COMPACT_SCHEMA_HINT).not.toContain("眼镜HUD 1~4");
    const allHws: HardwareScenarioId[] = [
      "default",
      "ai_glasses_rgb",
      "android_xr_glasses",
      "pico_os_6",
      "smartphone",
    ];
    for (const hw of allHws) {
      const pair = buildTurboPlanPrompt("中关村附近评分最好的日料店", hw);
      expect(pair.system).toContain("media_gallery");
      expect(pair.system).toContain("alert_callout");
      if (hw === "ai_glasses_rgb" || hw === "android_xr_glasses") {
        expect(pair.system).toContain("item_card_grid");
        expect(pair.system).not.toContain("眼镜HUD 1~4");
      }
    }
  });

  it("hides and upstream-prunes non-P1 media_gallery (with 12-col reflow & cascade control pruning) while preserving P1 primary+hero media_gallery", () => {
    expect(isWidgetHiddenByPriorityPolicy("media_gallery", "P1")).toBe(false);
    expect(isWidgetHiddenByPriorityPolicy("media_gallery", "P2")).toBe(true);
    expect(isWidgetHiddenByPriorityPolicy("media_gallery", "P3")).toBe(true);
    expect(isWidgetHiddenByPriorityPolicy("comparison_table", "P2")).toBe(false);

    const bp = buildWaveBlueprint("wave_q2_dali");
    const desktopIntent = structuredClone(bp.intent);
    desktopIntent.hardwareAdaptation.hardware = "default";

    // Case A: Non-P1 (P2 side-rail) media_gallery alongside an 8-col P1 comparison_table
    const wpNonP1 = {
      ...bp.widgetPlan,
      stateModel: [
        {
          key: "galleryTab",
          label: "图集分类",
          valueType: "string" as const,
          defaultValue: "菜品",
          description: "仅控制侧栏非P1图集",
        },
      ],
      dataContract: {
        computeEngine: "browser_js" as const,
        outputFields: [
          {
            key: "table_data",
            label: "门店横评",
            shape: "table",
            consumedByWidgets: ["w_table"],
          },
          {
            key: "gallery_data",
            label: "侧栏图集",
            shape: "gallery",
            consumedByWidgets: ["w_gallery_p2"],
          },
        ],
      },
      widgets: [
        { ...bp.widgetPlan.widgets[0], id: "w_head", componentType: "header_summary" as const, priority: "primary" as const, interactionRole: "display" as const, readsState: [], writesState: [] },
        { ...bp.widgetPlan.widgets[0], id: "w_kpi", componentType: "kpi_metric_row" as const, priority: "primary" as const, interactionRole: "display" as const, readsState: [], writesState: [] },
        { ...bp.widgetPlan.widgets[0], id: "w_gal_ctrl", componentType: "segmented_toggle" as const, priority: "secondary" as const, interactionRole: "input" as const, readsState: ["galleryTab"], writesState: ["galleryTab"] },
        { ...bp.widgetPlan.widgets[0], id: "w_table", componentType: "comparison_table" as const, priority: "primary" as const, interactionRole: "display" as const, readsState: [], writesState: [] },
        { ...bp.widgetPlan.widgets[0], id: "w_gallery_p2", componentType: "media_gallery" as const, title: "实拍图集", priority: "secondary" as const, interactionRole: "display" as const, readsState: ["galleryTab"], writesState: [] },
      ],
    };

    const layoutNonP1: LayoutPlanResult = {
      ...bp.layoutPlan,
      sections: [
        {
          id: "sec_h",
          title: "头",
          role: "header",
          layoutType: "stack",
          slots: [
            { widgetId: "w_head", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "hero", notes: "" },
          ],
        },
        {
          id: "sec_main",
          title: "主区",
          role: "primary_workspace",
          layoutType: "split",
          slots: [
            { widgetId: "w_gal_ctrl", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "normal", notes: "" },
            { widgetId: "w_table", colSpan: 8, rowSpan: 1, minHeight: "lg", emphasis: "hero", notes: "" },
            { widgetId: "w_gallery_p2", colSpan: 4, rowSpan: 1, minHeight: "lg", emphasis: "normal", notes: "" },
          ],
        },
      ],
    };

    // 1. Render-time filter hides P2 media_gallery and expands 8-col table cleanly to 12 cols
    const prioNonP1 = computeWidgetPriorityMap(desktopIntent, wpNonP1, layoutNonP1);
    expect(prioNonP1.w_gallery_p2.tier).toBe("P2");
    expect(prioNonP1.w_gallery_p2.hiddenByPolicy).toBe(true);
    const filtered = filterVisiblePrioritySections(layoutNonP1.sections, prioNonP1, false);
    expect(filtered.hiddenNonP1MediaCount).toBe(1);
    const mainSlots = filtered.visibleSections.find((s) => s.id === "sec_main")!.slots;
    expect(mainSlots.map((s) => s.widgetId)).not.toContain("w_gallery_p2");
    expect(mainSlots.find((s) => s.widgetId === "w_table")?.colSpan).toBe(12);

    // 2. Upstream pruning strips P2 media_gallery AND cascade-drops w_gal_ctrl + orphaned galleryTab state
    const pruned = pruneP3WidgetsBeforeDownstream(desktopIntent, wpNonP1, layoutNonP1);
    expect(pruned.prunedWidgets.map((w) => w.id)).toEqual(
      expect.arrayContaining(["w_gallery_p2", "w_gal_ctrl"]),
    );
    expect(pruned.widgetPlan.widgets.map((w) => w.id)).not.toContain("w_gallery_p2");
    expect(pruned.widgetPlan.widgets.map((w) => w.id)).not.toContain("w_gal_ctrl");
    expect(pruned.widgetPlan.stateModel).toHaveLength(0);
    const prunedTableSlot = pruned.layoutPlan.sections
      .flatMap((s) => s.slots)
      .find((s) => s.widgetId === "w_table");
    expect(prunedTableSlot?.colSpan).toBe(12);

    // 3. Stage-2-only pruning drops secondary media_gallery early while keeping primary media_gallery for Stage 3
    const stage2Pruned = pruneP3WidgetPlanOnly(wpNonP1);
    expect(stage2Pruned.prunedWidgets.map((w) => w.id)).toContain("w_gallery_p2");

    // Case B: P1 visual-hero media_gallery (priority: "primary" + emphasis: "hero") MUST remain visible!
    const wpP1Hero = {
      ...wpNonP1,
      widgets: wpNonP1.widgets.map((w) =>
        w.id === "w_gallery_p2"
          ? { ...w, id: "w_gallery_p1", priority: "primary" as const }
          : w,
      ),
      dataContract: {
        ...wpNonP1.dataContract,
        outputFields: wpNonP1.dataContract.outputFields.map((f) => ({
          ...f,
          consumedByWidgets: f.consumedByWidgets.map((id) =>
            id === "w_gallery_p2" ? "w_gallery_p1" : id,
          ),
        })),
      },
    };
    const layoutP1Hero: LayoutPlanResult = {
      ...layoutNonP1,
      sections: layoutNonP1.sections.map((sec) => ({
        ...sec,
        slots: sec.slots.map((s) =>
          s.widgetId === "w_gallery_p2"
            ? { ...s, widgetId: "w_gallery_p1", emphasis: "hero" as const }
            : s,
        ),
      })),
    };

    const stage2Kept = pruneP3WidgetPlanOnly(wpP1Hero);
    expect(stage2Kept.widgetPlan.widgets.map((w) => w.id)).toContain("w_gallery_p1");

    const prioP1 = computeWidgetPriorityMap(desktopIntent, wpP1Hero, layoutP1Hero);
    expect(prioP1.w_gallery_p1.tier).toBe("P1");
    expect(prioP1.w_gallery_p1.hiddenByPolicy).toBeUndefined();

    const prunedP1 = pruneP3WidgetsBeforeDownstream(desktopIntent, wpP1Hero, layoutP1Hero);
    expect(prunedP1.prunedWidgets).toHaveLength(0);
    expect(prunedP1.widgetPlan.widgets.map((w) => w.id)).toContain("w_gallery_p1");

    const visibleP1 = filterVisiblePrioritySections(layoutP1Hero.sections, prioP1, false);
    expect(visibleP1.hiddenNonP1MediaCount).toBe(0);
    expect(
      visibleP1.visibleSections.flatMap((s) => s.slots.map((slot) => slot.widgetId)),
    ).toContain("w_gallery_p1");
  });
});
