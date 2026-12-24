import { describe, expect, it, vi } from "vitest";
import { zodToStrictJsonSchema } from "@/lib/schemas/json-schema";
import { MergedPlanResultSchema } from "@/lib/prompts/merged-plan-prompt";
import { TurboPlanResultSchema } from "@/lib/prompts/turbo-plan-prompt";
import {
  NativeDataTrackPayloadSchema,
  normalizeNativeDataTrack,
} from "@/lib/schemas/runtime";
import {
  BENCHMARK_CASES,
  evaluateBlueprintAgainstCase,
  formatEvalScorecardMarkdown,
} from "@/lib/eval/benchmark-suite";
import {
  PRIMARY_MODEL_ID,
  CONTROL_MODEL_ID,
  resolveAdaptiveStageConfig,
  resolveServerArkConfig,
  runPipeline,
} from "@/lib/pipeline/orchestrator";
import { buildWaveBlueprint } from "@/lib/eval/simulated-waves";

function assertStrict(node: unknown, path = "$"): void {
  if (Array.isArray(node)) {
    node.forEach((n, i) => assertStrict(n, `${path}[${i}]`));
    return;
  }
  if (typeof node !== "object" || node === null) return;
  const obj = node as Record<string, unknown>;
  expect(obj.$schema, path).toBeUndefined();
  if (obj.properties && typeof obj.properties === "object") {
    const props = obj.properties as Record<string, unknown>;
    expect(obj.additionalProperties, `${path}.additionalProperties`).toBe(false);
    expect(obj.required, `${path}.required`).toEqual(Object.keys(props));
    for (const [k, v] of Object.entries(props)) {
      assertStrict(v, `${path}.${k}`);
    }
  }
  if (obj.items) assertStrict(obj.items, `${path}.items`);
}

describe("Ark v0.2.1 tuning: DeepSeek V4.1 primary, native JSON data track, turbo_2hop, parallel LLM Polish", () => {
  it("MergedPlanResultSchema and TurboPlanResultSchema produce strict JSON Schemas", () => {
    assertStrict(zodToStrictJsonSchema(MergedPlanResultSchema, "aui_merged_plan").schema);
    assertStrict(zodToStrictJsonSchema(TurboPlanResultSchema, "aui_turbo_plan").schema);
  });

  it("defaults to DeepSeek V4.1 Flash primary with Seed 2.2 Turbo control (no 2.1-lite)", () => {
    expect(PRIMARY_MODEL_ID).toBe("deepseek-v4-1-flash-261214");
    expect(CONTROL_MODEL_ID).toBe("doubao-seed-2-2-turbo-261215");
    const cfg = resolveServerArkConfig();
    expect(cfg.presets.some((p) => p.id.includes("2-1-lite"))).toBe(false);
    expect(cfg.presets[0].id).toBe("deepseek-v4-1-flash-261214");
    expect(cfg.presets[1].id).toBe("doubao-seed-2-2-turbo-261215");
  });

  it("resolveAdaptiveStageConfig disables thinking across Q1-Q4 on first pass and never downgrades model family", () => {
    for (const modelId of [PRIMARY_MODEL_ID, CONTROL_MODEL_ID]) {
      const base = {
        model: modelId,
        thinkingMode: "enabled" as const,
        reasoningEffort: "low" as const,
      };
      for (const q of ["Q1_TOOL", "Q2_WORKBENCH", "Q3_BRIEF", "Q4_CARD"] as const) {
        const res = resolveAdaptiveStageConfig(q, "merged", base, true);
        expect(res.model).toBe(modelId);
        expect(res.thinkingMode).toBe("disabled");
        expect(res.reasoningEffort).toBeUndefined();
      }
      const dataCfg = resolveAdaptiveStageConfig("Q1_TOOL", "data", base, true);
      expect(dataCfg.model).toBe(modelId);
      expect(dataCfg.thinkingMode).toBe("disabled");
    }
  });

  it("NativeDataTrackPayloadSchema parses unescaped native objects and normalizes cleanly", () => {
    const parsed = NativeDataTrackPayloadSchema.parse({
      engine: "static_json",
      computeProfile: "none",
      initialState: { people: 6, style: "炭烤串" },
      widgetData: [
        { widgetId: "w_header", payload: { title: "烤羊肉", tags: ["6人"] } },
      ],
    });
    const normalized = normalizeNativeDataTrack(parsed);
    expect(normalized.initialState).toEqual([
      { key: "people", valueJson: "6" },
      { key: "style", valueJson: '"炭烤串"' },
    ]);
    expect(JSON.parse(normalized.widgetData[0].payloadJson)).toEqual({
      title: "烤羊肉",
      tags: ["6人"],
    });
  });

  it("8-case benchmark passes 100% across fast_merged, turbo_2hop, and debug_staged (Mock)", async () => {
    for (const executionMode of ["fast_merged", "turbo_2hop", "debug_staged"] as const) {
      const scores = [];
      for (const tc of BENCHMARK_CASES) {
        const bp = await runPipeline(
          {
            prompt: tc.prompt,
            provider: "mock",
            executionMode,
            adaptiveThinking: true,
            llmPolish: false,
            startFrom: "intent",
          },
          { mockDelayMs: 0 },
        );
        expect(bp.executionMode).toBe(executionMode);
        expect(bp.llmHops).toBe(executionMode === "turbo_2hop" ? 2 : 3);
        scores.push(evaluateBlueprintAgainstCase(bp, tc));
      }
      const md = formatEvalScorecardMarkdown(scores, executionMode);
      expect(md).toContain(`${BENCHMARK_CASES.length}/${BENCHMARK_CASES.length}`);
      expect(scores.every((s) => s.passed)).toBe(true);
    }
  });

  it("fast_merged runs native JSON dataTrack + parallel json_object LLM Polish Agent in 3 wall-clock hops (4 HTTP calls)", async () => {
    const wave = buildWaveBlueprint("wave_q1_lamb");
    const calls: string[] = [];

    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as {
        messages?: Array<{ role: string; content: string }>;
        response_format?: { type?: string; json_schema?: { name?: string } };
        thinking?: { type?: string };
      };
      const sys = body.messages?.[0]?.content ?? "";
      const tag =
        body.response_format?.type === "json_object"
          ? sys.includes("融合优化 Agent")
            ? "aui_theme_polish_json"
            : "aui_data_track_native"
          : (body.response_format?.json_schema?.name ?? "unknown");
      calls.push(`${tag}:${body.thinking?.type ?? "none"}`);

      let payload: unknown;
      if (tag === "aui_intent_result") {
        payload = wave.intent;
      } else if (tag === "aui_merged_plan") {
        payload = { widgetPlan: wave.widgetPlan, layoutPlan: wave.layoutPlan };
      } else if (tag === "aui_theme_polish_json") {
        payload = {
          accent: "amber",
          density: "compact",
          surfaceTone: "warm",
          polishScore: 98,
          polishAdjustments: ["美食场景切换暖琥珀主色"],
        };
      } else {
        payload = {
          engine: "browser_js",
          computeProfile: "dynamic_js",
          initialState: Object.fromEntries(
            wave.dataTrack.initialState.map((s) => [s.key, JSON.parse(s.valueJson)]),
          ),
          widgetData: wave.dataTrack.widgetData.map((w) => ({
            widgetId: w.widgetId,
            payload: JSON.parse(w.payloadJson),
          })),
          computeScript: `
            const guests = helpers.clamp(helpers.num(state.guestCount, 6), 1, 30);
            const meatG = helpers.round(guests * 350);
            return {
              w_kpis: {
                metrics: [
                  { label: "总需采购羊肉", value: (meatG / 500).toFixed(1) + " 斤", delta: guests + "人份", tone: "accent" },
                  { label: "总克重", value: meatG + " g", tone: "positive" },
                ],
              },
            };
          `,
        };
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(payload) } }],
          usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 },
        }),
        { status: 200 },
      );
    });

    const bp = await runPipeline(
      {
        prompt: wave.prompt,
        provider: "ark",
        executionMode: "fast_merged",
        adaptiveThinking: true,
        llmPolish: true,
        startFrom: "intent",
      },
      { apiKey: "mock-ark-key", fetchImpl: fetchMock },
    );

    expect(calls.slice(0, 2)).toEqual([
      "aui_intent_result:disabled",
      "aui_merged_plan:disabled",
    ]);
    expect(calls.slice(2).sort()).toEqual([
      "aui_data_track_native:disabled",
      "aui_theme_polish_json:disabled",
    ]);
    expect(bp.llmHops).toBe(3);
    expect(bp.polish.accent).toBe("amber");
    expect(bp.polishTelemetry?.provider).toBe("ark");
    expect(bp.dataTrack.computeProfile).toBe("dynamic_js");
    expect(bp.dataTrack.computeScript.length).toBeGreaterThan(20);
    expect(bp.integrity.score).toBe(100);
  });

  it("turbo_2hop uses compact wire JSON + dynamic computeScript + deterministic hydration in 2 wall-clock hops", async () => {
    const wave = buildWaveBlueprint("wave_q1_lamb");
    const calls: string[] = [];

    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as {
        messages?: Array<{ role: string; content: string }>;
        response_format?: { type?: string };
        thinking?: { type?: string };
      };
      const sys = body.messages?.[0]?.content ?? "";
      const tag = sys.includes("极限 2 跳规划器")
        ? "aui_turbo_wire"
        : sys.includes("融合优化 Agent")
          ? "aui_theme_polish_json"
          : "aui_data_track_native";
      calls.push(`${tag}:${body.response_format?.type}:${body.thinking?.type ?? "none"}`);

      let payload: unknown;
      if (tag === "aui_turbo_wire") {
        payload = {
          intent: {
            uiNeeded: true,
            primaryIntent: "calculate_simulate",
            taskDomain: "烹饪备料",
            taskTitle: "烤羊肉备料台",
            coreProblem: "按人数与食量估算羊肉和调料用量",
            nextActions: ["调整人数滑块", "核对清单备料"],
            decisions: [
              { k: "people", q: "几人份", range: "2~12人" },
              { k: "style", q: "做法", range: "炭烤/烤箱/羊排" },
            ],
            requiredInfo: ["羊肉总克数", "腌料配比", "采购清单"],
            runtime: "browser_js",
            eff: 8,
            cnt: 4,
            quadrant: "Q1_TOOL",
            rationale: "高频参数试算，适合 Q1 工具台",
          },
          state: [
            { k: "people", label: "人数", t: "number", def: "6" },
            { k: "style", label: "做法", t: "string", def: "炭烤串" },
          ],
          widgets: [
            { id: "w_header", type: "header_summary", title: "烤羊肉备料台", reads: ["people"], writes: [], hint: "摘要" },
            { id: "w_people", type: "parameter_slider", title: "用餐人数", reads: ["people"], writes: ["people"], hint: "2-12人" },
            { id: "w_style", type: "segmented_toggle", title: "烤制做法", reads: ["style"], writes: ["style"], hint: "炭烤/烤箱/羊排" },
            { id: "w_kpi", type: "kpi_metric_row", title: "总量与预算", reads: ["people", "style"], writes: [], hint: "羊肉/费用" },
            { id: "w_list", type: "checklist_panel", title: "采购与腌料清单", reads: ["people", "style"], writes: [], hint: "按克勾选" },
          ],
          layout: {
            archetype: "sidebar_controls_main_canvas",
            sections: [
              { role: "header", title: "标题", type: "stack", slots: [{ w: "w_header", span: 12, emp: "hero" }] },
              {
                role: "primary_workspace",
                title: "操控与结果",
                type: "split",
                slots: [
                  { w: "w_people", span: 4, emp: "normal" },
                  { w: "w_style", span: 4, emp: "normal" },
                  { w: "w_kpi", span: 8, emp: "hero" },
                  { w: "w_list", span: 8, emp: "normal" },
                ],
              },
            ],
          },
        };
      } else if (tag === "aui_theme_polish_json") {
        payload = wave.polish;
      } else {
        payload = {
          engine: "browser_js",
          computeProfile: "dynamic_js",
          initialState: { people: 6, style: "炭烤串" },
          widgetData: [
            { widgetId: "w_header", payload: { title: "烤羊肉备料台", subtitle: "6人份", tags: ["炭烤"] } },
            { widgetId: "w_people", payload: { sliders: [{ key: "people", label: "人数", min: 2, max: 12, step: 1, unit: "人" }] } },
            { widgetId: "w_style", payload: { stateKey: "style", options: [{ value: "炭烤串", label: "炭烤" }, { value: "烤箱", label: "烤箱" }] } },
            { widgetId: "w_kpi", payload: { metrics: [{ label: "鲜羊肉", value: "2.1 kg", tone: "accent" }] } },
            { widgetId: "w_list", payload: { items: [{ id: "1", label: "羊腿肉 2.1kg", checked: false }] } },
          ],
          computeScript: `
            const n = helpers.clamp(helpers.num(state.people, 6), 2, 12);
            const kg = helpers.round(n * 0.35, 2);
            return {
              w_kpi: { metrics: [{ label: "鲜羊肉", value: kg + " kg", delta: n + "人·" + helpers.str(state.style, "炭烤串"), tone: "accent" }] },
            };
          `,
        };
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(payload) } }],
          usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 },
        }),
        { status: 200 },
      );
    });

    const bp = await runPipeline(
      {
        prompt: wave.prompt,
        provider: "ark",
        executionMode: "turbo_2hop",
        adaptiveThinking: true,
        llmPolish: true,
        startFrom: "intent",
      },
      { apiKey: "mock-ark-key", fetchImpl: fetchMock },
    );

    expect(calls[0]).toBe("aui_turbo_wire:json_object:disabled");
    expect(calls.slice(1).sort()).toEqual([
      "aui_data_track_native:json_object:disabled",
      "aui_theme_polish_json:json_object:disabled",
    ]);
    expect(bp.llmHops).toBe(2);
    expect(bp.integrity.score).toBe(100);
    expect(bp.polishTelemetry?.provider).toBe("ark");
    expect(bp.dataTrack.computeProfile).toBe("dynamic_js");
    expect(bp.dataTrack.computeScript).toContain("state.people");
    expect(bp.widgetPlan.widgets).toHaveLength(5);
  });
});
