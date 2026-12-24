import { describe, expect, it } from "vitest";
import {
  buildCustomSlotSrcDoc,
  validateCustomSlotCode,
} from "@/lib/runtime/custom-slot-guard";
import { resolveMockCustomSlot } from "@/lib/runtime/mock-custom-slots";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";
import { runPipeline } from "@/lib/pipeline/orchestrator";
import { buildCustomSlotPrompt } from "@/lib/prompts/custom-slot-prompt";

describe("Route B custom slot safety guard & srcDoc builder", () => {
  it("accepts clean HTML/CSS/JS custom slots and builds CSP-locked srcDoc", () => {
    const lamb = buildWaveBlueprint("wave_q1_lamb");
    const slot = resolveMockCustomSlot(lamb.prompt, lamb.intent, lamb.widgetPlan);
    const guard = validateCustomSlotCode(slot);
    expect(guard.valid).toBe(true);

    const srcDoc = buildCustomSlotSrcDoc(slot, "slot-test-1", {
      accent: "#1d4ed8",
      accentSoft: "#eef3ff",
      isDarkHud: false,
    });
    expect(srcDoc).toContain("Content-Security-Policy");
    expect(srcDoc).toContain("default-src 'none'");
    expect(srcDoc).toContain("aui_slot_patch_state");
    expect(srcDoc).toContain("aui_host_state");
    expect(srcDoc).toContain("--aui-accent: #1d4ed8");
  });

  it("blocks forbidden HTML tags, inline handlers, external URLs, and dangerous JS APIs", () => {
    expect(
      validateCustomSlotCode({
        html: "<div><script>alert(1)</script></div>",
        css: "",
        js: "",
      }).valid,
    ).toBe(false);

    expect(
      validateCustomSlotCode({
        html: '<button onclick="alert(1)">x</button>',
        css: "",
        js: "",
      }).valid,
    ).toBe(false);

    expect(
      validateCustomSlotCode({
        html: '<img src="https://evil.example/a.png" />',
        css: "",
        js: "",
      }).valid,
    ).toBe(false);

    expect(
      validateCustomSlotCode({
        html: "<div>ok</div>",
        css: "",
        js: "fetch('/secret');",
      }).valid,
    ).toBe(false);

    expect(
      validateCustomSlotCode({
        html: "<div>ok</div>",
        css: "",
        js: "const x = document.cookie;",
      }).valid,
    ).toBe(false);

    expect(
      validateCustomSlotCode({
        html: "<div>ok</div>",
        css: "",
        js: "function broken( {",
      }).valid,
    ).toBe(false);
  });

  it("validates all built-in mock custom slots (lamb, tax, dali, universal)", () => {
    for (const waveId of [
      "wave_q1_lamb",
      "wave_q1_tax",
      "wave_q2_dali",
      "wave_q3_rag",
    ] as const) {
      const bp = buildWaveBlueprint(waveId);
      const slot = resolveMockCustomSlot(bp.prompt, bp.intent, bp.widgetPlan);
      const check = validateCustomSlotCode(slot);
      expect(check.valid, `${waveId}: ${check.error}`).toBe(true);
    }
  });
});

describe("Route B parallel orchestrator integration", () => {
  it("populates customSlot across turbo_2hop, fast_merged, and debug_staged when fusionRoute=route_b", async () => {
    for (const mode of ["turbo_2hop", "fast_merged", "debug_staged"] as const) {
      const bp = await runPipeline(
        {
          prompt: "我要准备烤羊肉，但不确定准备多少料",
          provider: "mock",
          executionMode: mode,
          fusionRoute: "route_b",
        },
        { mockDelayMs: 1 },
      );
      expect(bp.fusionRoute).toBe("route_b");
      expect(bp.customSlot).toBeDefined();
      expect(bp.customSlot?.title).toContain("烤盘");
      expect(bp.customSlotTelemetry).toBeDefined();
      expect(validateCustomSlotCode(bp.customSlot!).valid).toBe(true);
    }
  });

  it("keeps customSlot undefined when fusionRoute=route_a (default)", async () => {
    const bp = await runPipeline(
      {
        prompt: "我要准备烤羊肉，但不确定准备多少料",
        provider: "mock",
        executionMode: "turbo_2hop",
        fusionRoute: "route_a",
      },
      { mockDelayMs: 1 },
    );
    expect(bp.fusionRoute).toBe("route_a");
    expect(bp.customSlot).toBeUndefined();
  });

  it("allows standard W3C SVG xmlns declarations while still rejecting external URLs", () => {
    expect(
      validateCustomSlotCode({
        html: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="40" /></svg>',
        css: "",
        js: "",
      }).valid,
    ).toBe(true);

    expect(
      validateCustomSlotCode({
        html: '<img src="http://www.w3.org/2000/svg" />',
        css: "",
        js: "",
      }).valid,
    ).toBe(false);
  });

  it("renders Meta Ray-Ban Display additive-light CSS tokens (#000000 canvas + Noto Sans + focus ring) when isDarkHud=true", () => {
    const lamb = buildWaveBlueprint("wave_q1_lamb");
    const slot = resolveMockCustomSlot(lamb.prompt, lamb.intent, lamb.widgetPlan);
    const darkDoc = buildCustomSlotSrcDoc(slot, "slot-hud-1", {
      accent: "#52a9ff",
      accentSoft: "rgba(82, 169, 255, 0.22)",
      isDarkHud: true,
    });
    expect(darkDoc).toContain("--aui-bg: #000000;");
    expect(darkDoc).toContain("--aui-surface: #15181e;");
    expect(darkDoc).toContain("Noto Sans");
    expect(darkDoc).toContain("button:focus-visible");
  });

  it("injects rich Phase 1 5-questions, entities, decisions, layoutPlan, and shared grounding into Route B prompt", () => {
    const dali = buildWaveBlueprint("wave_q2_dali");
    const pair = buildCustomSlotPrompt(dali.prompt, dali.intent, dali.widgetPlan, {
      layoutPlan: dali.layoutPlan,
      liveGroundingSnippet: "- 【实时气象】大理 19°C 晴",
    });
    expect(pair.user).toContain(dali.intent.fiveQuestions.coreProblem);
    expect(pair.user).toContain("待决策变量与候选范围");
    expect(pair.user).toContain(dali.layoutPlan.archetype);
    expect(pair.user).toContain("大理 19°C 晴");
    expect(pair.system).toContain("ctx.liveData");
  });
});

