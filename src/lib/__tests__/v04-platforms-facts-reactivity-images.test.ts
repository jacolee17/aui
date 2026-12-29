import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  GLASSES_BG_SCENES,
  HARDWARE_SCENARIOS,
  isOpticalHudHardware,
  promptNeedsPhysicalSensor,
} from "@/lib/catalog/hardware";
import {
  extractImageSearchQuery,
  hydrateMediaGalleriesWithWebImages,
  isSafeWebImageUrl,
  searchWebImages,
} from "@/lib/connectors/image-search";
import {
  auditBlueprintFacts,
  auditCrossHardwareConsistency,
  buildSharedFactAnchor,
  formatTodayDateInfo,
} from "@/lib/pipeline/fact-anchor";
import { runPipeline } from "@/lib/pipeline/orchestrator";
import { validatePipelineIntegrity } from "@/lib/pipeline/validator";
import { buildIntentPrompt } from "@/lib/prompts/intent-prompt";
import {
  TurboWireSchema,
  buildTurboPlanPrompt,
  hydrateTurboWire,
} from "@/lib/prompts/turbo-plan-prompt";
import {
  computeLiveWidgetData,
  parseStateMap,
  parseWidgetDataMap,
} from "@/lib/runtime/compute-engine";
import { buildStatePerturbations } from "@/lib/runtime/dynamic-compute";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";

describe("v0.4 — Android XR, PICO OS 6, Fact Anchor, Density, Reactivity & Web Images", () => {
  it("supports Android XR AI Glasses (Glimmer) and PICO OS 6 (Cloud Crystal) end-to-end with distinct constraints", async () => {
    expect(isOpticalHudHardware("android_xr_glasses")).toBe(true);
    expect(isOpticalHudHardware("pico_os_6")).toBe(false);
    expect(HARDWARE_SCENARIOS.android_xr_glasses.defaultPreviewDevice).toBe("android_xr");
    expect(HARDWARE_SCENARIOS.pico_os_6.defaultPreviewDevice).toBe("spatial_mr");

    const xrPrompt = buildIntentPrompt("我要准备烤羊肉", "android_xr_glasses");
    expect(xrPrompt.system).toContain("Jetpack Compose Glimmer");
    expect(xrPrompt.system).toContain("Jetpack Projected");

    const picoPrompt = buildTurboPlanPrompt("比较两款旗舰手机参数", "pico_os_6");
    expect(picoPrompt.system).toContain("PICO OS 6");
    expect(picoPrompt.system).toContain("Cloud Crystal");

    const spatialBgPath = path.join(
      process.cwd(),
      "public",
      GLASSES_BG_SCENES.spatial_room.imageUrl!.replace(/^\//, ""),
    );
    expect(existsSync(spatialBgPath)).toBe(true);

    const prompt = "我要准备烤羊肉，但不确定准备多少料";
    const [xrBp, picoBp] = await Promise.all([
      runPipeline({ prompt, provider: "mock", hardwareScenario: "android_xr_glasses" }, { mockDelayMs: 0 }),
      runPipeline({ prompt, provider: "mock", hardwareScenario: "pico_os_6" }, { mockDelayMs: 0 }),
    ]);

    expect(xrBp.hardwareScenario).toBe("android_xr_glasses");
    expect(xrBp.layoutPlan.archetype).toBe("single_column_flow");
    expect(xrBp.layoutPlan.viewport).toBe("inline_card");
    expect(xrBp.integrity.valid).toBe(true);
    expect(xrBp.integrity.score).toBe(100);
    for (const w of xrBp.widgetPlan.widgets) {
      expect(HARDWARE_SCENARIOS.android_xr_glasses.avoidWidgets).not.toContain(w.componentType);
    }

    expect(picoBp.hardwareScenario).toBe("pico_os_6");
    expect(picoBp.layoutPlan.viewport).toBe("expanded_canvas");
    expect(picoBp.integrity.valid).toBe(true);
    expect(picoBp.integrity.score).toBe(100);

    // TurboWire hydration preserves single_column_flow for Android XR and 12-col for PICO OS 6
    const wire = TurboWireSchema.parse({
      intent: {
        uiNeeded: true,
        primaryIntent: "calculate_simulate",
        taskDomain: "烹饪备料",
        taskTitle: "烤羊肉备料",
        coreProblem: "按人数算肉量与腌料",
        nextActions: ["抬眼看份量与配方"],
        decisions: [{ k: "guests", q: "人数", range: "2-12" }],
        requiredInfo: ["肉量", "调料"],
        acq: [{ n: "肉量计算", ch: "compute", rt: "browser_js", d: "实时换算" }],
        hw: {
          inputs: ["镜腿轻触"],
          sensors: [],
          constraint: "Glimmer 单列全显",
          shift: "高密度单列",
        },
        runtime: "browser_js",
        eff: 7,
        cnt: 5,
        quadrant: "Q1_TOOL",
        rationale: "效率工具",
      },
      state: [{ k: "guests", label: "人数", t: "number", def: "4" }],
      widgets: [
        { id: "w_head", type: "header_summary", title: "烤羊肉", reads: [], writes: [], hint: "摘要" },
        { id: "w_step", type: "stepper_toggle_group", title: "人数", reads: ["guests"], writes: ["guests"], hint: "步进" },
        { id: "w_kpi", type: "kpi_metric_row", title: "指标", reads: ["guests"], writes: [], hint: "肉量" },
      ],
      layout: {
        archetype: "sidebar_controls_main_canvas",
        sections: [
          {
            role: "primary_workspace",
            title: "主区",
            type: "split",
            slots: [
              { w: "w_head", span: 12, emp: "normal" },
              { w: "w_step", span: 4, emp: "normal" },
              { w: "w_kpi", span: 8, emp: "hero" },
            ],
          },
        ],
      },
    });
    const hydratedXr = hydrateTurboWire(wire, "android_xr_glasses");
    expect(hydratedXr.layoutPlan.archetype).toBe("single_column_flow");
    const hydratedPico = hydrateTurboWire(wire, "pico_os_6");
    expect(hydratedPico.layoutPlan.archetype).toBe("sidebar_controls_main_canvas");
  });

  it("enforces task-driven optional sensors — does not fabricate cameras/LiDAR on pure finance/knowledge prompts", async () => {
    const taxNeeds = promptNeedsPhysicalSensor("我年终奖 12 万怎么报个税更划算");
    expect(taxNeeds.needsCamera).toBe(false);
    expect(taxNeeds.needsSpatialDepth).toBe(false);
    expect(taxNeeds.needsLocation).toBe(false);

    const bbqNeeds = promptNeedsPhysicalSensor("我要准备烤羊肉，看桌上食材估重");
    expect(bbqNeeds.needsCamera).toBe(true);

    const [xrTax, phoneTax, picoTax] = await Promise.all([
      runPipeline({ prompt: "我年终奖 12 万怎么报个税更划算", provider: "mock", hardwareScenario: "android_xr_glasses" }, { mockDelayMs: 0 }),
      runPipeline({ prompt: "我年终奖 12 万怎么报个税更划算", provider: "mock", hardwareScenario: "smartphone" }, { mockDelayMs: 0 }),
      runPipeline({ prompt: "我年终奖 12 万怎么报个税更划算", provider: "mock", hardwareScenario: "pico_os_6" }, { mockDelayMs: 0 }),
    ]);

    expect(xrTax.intent.hardwareAdaptation.sensorInputs).toEqual([]);
    expect(phoneTax.intent.hardwareAdaptation.sensorInputs).toEqual([]);
    expect(picoTax.intent.hardwareAdaptation.sensorInputs).toEqual([]);
  });

  it("flags DEAD_INTERACTIVE_CONTROL and REDUNDANT_WIDGET_OVERLAP in integrity validator", () => {
    const bp = buildWaveBlueprint("wave_q1_lamb");
    const pollutedWidgets = structuredClone(bp.widgetPlan);
    const pollutedLayout = structuredClone(bp.layoutPlan);

    pollutedWidgets.widgets.push(
      {
        id: "w_dead_tabs",
        componentType: "tab_switcher",
        title: "无用标签",
        purpose: "没有下游消费的装饰 Tab",
        priority: "supporting",
        interactionRole: "navigation",
        sizeHint: "full",
        readsState: [],
        writesState: [],
        propsSummary: [],
      },
      {
        id: "w_dup_kpi",
        componentType: "kpi_metric_row",
        title: "重复 KPI 行",
        purpose: "重复指标卡",
        priority: "supporting",
        interactionRole: "display",
        sizeHint: "full",
        readsState: [],
        writesState: [],
        propsSummary: [],
      },
    );
    pollutedLayout.sections[0].slots.push(
      { widgetId: "w_dead_tabs", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "dead" },
      { widgetId: "w_dup_kpi", colSpan: 12, rowSpan: 1, minHeight: "sm", emphasis: "subtle", notes: "dup" },
    );

    const report = validatePipelineIntegrity(bp.intent, pollutedWidgets, pollutedLayout);
    expect(report.warnings.some((w) => w.code === "DEAD_INTERACTIVE_CONTROL")).toBe(true);
    expect(report.warnings.some((w) => w.code === "REDUNDANT_WIDGET_OVERLAP")).toBe(true);
  });

  it("builds shared fact anchor, flags stale years / API mismatches, and scores cross-hardware consistency", async () => {
    const today = formatTodayDateInfo();
    expect(today.isoDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const anchor = await buildSharedFactAnchor({
      prompt: "我要准备烤羊肉，但不确定准备多少料",
      provider: "mock",
    });
    expect(anchor.isoDate).toBe(today.isoDate);
    expect(anchor.coreVerdict.length).toBeGreaterThan(0);

    const [bpDesktop, bpGlasses, bpXr, bpPico, bpPhone] = await Promise.all([
      runPipeline({ prompt: anchor.prompt, provider: "mock", hardwareScenario: "default", sharedFactAnchor: anchor }, { mockDelayMs: 0 }),
      runPipeline({ prompt: anchor.prompt, provider: "mock", hardwareScenario: "ai_glasses_rgb", sharedFactAnchor: anchor }, { mockDelayMs: 0 }),
      runPipeline({ prompt: anchor.prompt, provider: "mock", hardwareScenario: "android_xr_glasses", sharedFactAnchor: anchor }, { mockDelayMs: 0 }),
      runPipeline({ prompt: anchor.prompt, provider: "mock", hardwareScenario: "pico_os_6", sharedFactAnchor: anchor }, { mockDelayMs: 0 }),
      runPipeline({ prompt: anchor.prompt, provider: "mock", hardwareScenario: "smartphone", sharedFactAnchor: anchor }, { mockDelayMs: 0 }),
    ]);

    expect(bpDesktop.factVerification?.score).toBe(100);
    const consistency = auditCrossHardwareConsistency(
      {
        default: bpDesktop,
        ai_glasses_rgb: bpGlasses,
        android_xr_glasses: bpXr,
        pico_os_6: bpPico,
        smartphone: bpPhone,
      },
      anchor,
    );
    expect(consistency.comparedHardware).toHaveLength(5);
    expect(consistency.consistencyScore).toBeGreaterThanOrEqual(85);
    expect(consistency.discrepancies).toEqual([]);

    // Inject stale date (2024-05-01) and verify single-blueprint fact auditor catches it
    const staleBp = structuredClone(bpDesktop);
    staleBp.dataTrack.widgetData[0].payloadJson = JSON.stringify({
      title: "2024-05-01 旧日期数据",
      subtitle: "NaN 元",
    });
    const staleAudit = auditBlueprintFacts(staleBp, anchor);
    expect(staleAudit.warningCount).toBeGreaterThanOrEqual(2);
    expect(staleAudit.score).toBeLessThan(85);
  });

  it("updates downstream KPIs when checklist_panel items are toggled and switches phone viewMode reactively", () => {
    const lambBp = buildWaveBlueprint("wave_q1_lamb");
    const lambBase = parseWidgetDataMap(lambBp.dataTrack.widgetData);
    const lambInitial = parseStateMap(lambBp.dataTrack.initialState);

    const before = computeLiveWidgetData("lamb_bbq_calc", lambInitial, lambBase);
    const after = computeLiveWidgetData(
      "lamb_bbq_calc",
      {
        ...lambInitial,
        checklist_w_checklist: ["lamb_meat", "lamb_spice"],
        checklist_w_checklist_count: 2,
        checklist_w_checklist_total: 6,
        checklist_w_checklist_pct: 33,
      },
      lambBase,
    );
    expect(JSON.stringify(before.w_kpis)).toContain("建议腌制时长");
    expect(JSON.stringify(after.w_kpis)).toContain("采购备料进度");
    expect(JSON.stringify(after.w_kpis)).toContain("2/6 项");

    // Verify dynamic-compute perturbation generator probes filter_bar & checklist_panel
    const perturbations = buildStatePerturbations(
      { cat: "all", doneItems: [] },
      {
        w_filter: {
          facets: [
            {
              key: "cat",
              label: "类别",
              options: [
                { value: "all", label: "全部" },
                { value: "coffee", label: "咖啡" },
              ],
            },
          ],
        },
        w_chk: {
          stateKey: "doneItems",
          items: [
            { id: "a", label: "项 A", checked: false },
            { id: "b", label: "项 B", checked: false },
          ],
        },
      },
    );
    expect(perturbations.some((p) => p.key === "cat")).toBe(true);
    expect(perturbations.some((p) => p.key === "doneItems")).toBe(true);
  });

  it("validates Web Search image URLs, ranks Baidu Image Search results, filters railway/SVG noise, and hydrates media_gallery per item", async () => {
    expect(isSafeWebImageUrl("https://img2.baidu.com/it/u=200,347&fm=253")).toBe(true);
    expect(isSafeWebImageUrl("http://insecure.example.com/a.jpg")).toBe(false);
    expect(isSafeWebImageUrl("https://127.0.0.1/secret.png")).toBe(false);
    expect(isSafeWebImageUrl("https://upload.wikimedia.org/wikipedia/commons/logo.svg")).toBe(false);

    expect(extractImageSearchQuery("帮我做一份大理 3 天环洱海旅游攻略")).toContain("大理");

    // Mocked fetchImpl returning Baidu Image Search JSON (with 1 noise railway hit + 1 real Erhai photo)
    const mockFetch: typeof fetch = async (input) => {
      const urlStr = String(input);
      if (urlStr.includes("image.baidu.com")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                di: "noise-1",
                fromPageTitleEnc: "昆楚大铁路高铁站线路图",
                middleURL: "https://img0.baidu.com/it/u=999,111&fm=253",
                fromURLHost: "baike.baidu.com",
                width: 800,
                height: 600,
              },
              {
                di: "real-1",
                fromPageTitleEnc: "大理洱海日出实景航拍",
                middleURL: "https://img1.baidu.com/it/u=1575738489,4025447498&fm=253",
                fromURLHost: "www.mafengwo.cn",
                width: 1280,
                height: 720,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ query: { pages: {} } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const imgRes = await searchWebImages({ query: "大理 洱海", limit: 3, fetchImpl: mockFetch });
    expect(imgRes.provider).toBe("baidu");
    expect(imgRes.images).toHaveLength(1);
    expect(imgRes.images[0].imageUrl).toContain("1575738489");
    expect(imgRes.images[0].title).toContain("大理洱海日出");

    // Hydrate a media_gallery payload and verify hallucinated unverified URLs get replaced too
    const daliBp = buildWaveBlueprint("wave_q2_dali");
    const galleryIdx = daliBp.dataTrack.widgetData.findIndex((w) => w.widgetId === "w_gallery");
    const parsedGallery = JSON.parse(daliBp.dataTrack.widgetData[galleryIdx].payloadJson) as {
      items: Array<Record<string, unknown>>;
    };
    parsedGallery.items[0].imageUrl = "https://hallucinated.example.com/fake-photo.jpg";
    daliBp.dataTrack.widgetData[galleryIdx].payloadJson = JSON.stringify(parsedGallery);

    const hydratedTrack = hydrateMediaGalleriesWithWebImages(
      daliBp.widgetPlan,
      daliBp.dataTrack,
      imgRes.images,
      "大理 洱海",
    );
    const galleryEntry = hydratedTrack.widgetData.find((w) => w.widgetId === "w_gallery");
    expect(galleryEntry).toBeDefined();
    expect(galleryEntry!.payloadJson).toContain("1575738489");
    expect(galleryEntry!.payloadJson).not.toContain("hallucinated.example.com");
  });
});
