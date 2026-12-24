import { describe, expect, it, vi } from "vitest";
import { zodToStrictJsonSchema } from "@/lib/schemas/json-schema";
import { MergedPlanResultSchema } from "@/lib/prompts/merged-plan-prompt";
import {
  BENCHMARK_CASES,
  evaluateBlueprintAgainstCase,
  formatEvalScorecardMarkdown,
} from "@/lib/eval/benchmark-suite";
import {
  resolveAdaptiveStageConfig,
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

describe("Tomorrow Ark tuning readiness", () => {
  it("MergedPlanResultSchema produces strict JSON Schema", () => {
    const strict = zodToStrictJsonSchema(MergedPlanResultSchema, "aui_merged_plan");
    assertStrict(strict.schema);
  });

  it("resolveAdaptiveStageConfig disables thinking on Q1/Q3/Q4 and keeps low effort on Q2", () => {
    const base = {
      model: "doubao-seed-2-2-turbo-261215",
      thinkingMode: "enabled" as const,
      reasoningEffort: "medium" as const,
    };

    const q1 = resolveAdaptiveStageConfig("Q1_TOOL", "merged", base, true);
    expect(q1.thinkingMode).toBe("disabled");
    expect(q1.reasoningEffort).toBeUndefined();

    const q3 = resolveAdaptiveStageConfig("Q3_BRIEF", "merged", base, true);
    expect(q3.thinkingMode).toBe("disabled");

    const q4 = resolveAdaptiveStageConfig("Q4_CARD", "merged", base, true);
    expect(q4.thinkingMode).toBe("disabled");
    expect(q4.model).toBe("doubao-seed-2-1-lite-260915");

    const q2 = resolveAdaptiveStageConfig("Q2_WORKBENCH", "merged", base, true);
    expect(q2.thinkingMode).toBe("enabled");
    expect(q2.reasoningEffort).toBe("minimal");

    const q2Data = resolveAdaptiveStageConfig("Q2_WORKBENCH", "data", base, true);
    expect(q2Data.thinkingMode).toBe("disabled");

    const q1Data = resolveAdaptiveStageConfig(
      "Q1_TOOL",
      "data",
      base,
      true,
      "doubao-seed-2-1-lite-260915",
    );
    expect(q1Data.model).toBe("doubao-seed-2-1-lite-260915");
    expect(q1Data.thinkingMode).toBe("disabled");

    // DeepSeek V4.1 Flash must NEVER be silently swapped to Doubao Seed Lite
    const dsBase = {
      model: "deepseek-v4-1-flash-261214",
      thinkingMode: "enabled" as const,
      reasoningEffort: "low" as const,
    };
    const dsQ4 = resolveAdaptiveStageConfig("Q4_CARD", "merged", dsBase, true);
    expect(dsQ4.model).toBe("deepseek-v4-1-flash-261214");
    expect(dsQ4.thinkingMode).toBe("disabled");

    const dsQ1Data = resolveAdaptiveStageConfig(
      "Q1_TOOL",
      "data",
      dsBase,
      true,
      "doubao-seed-2-1-lite-260915",
    );
    expect(dsQ1Data.model).toBe("deepseek-v4-1-flash-261214");
    expect(dsQ1Data.thinkingMode).toBe("disabled");
  });

  it("8-case benchmark passes 100% in both fast_merged and debug_staged modes (Mock)", async () => {
    const mergedScores = [];
    const stagedScores = [];

    for (const tc of BENCHMARK_CASES) {
      const mergedBp = await runPipeline(
        {
          prompt: tc.prompt,
          provider: "mock",
          executionMode: "fast_merged",
          adaptiveThinking: true,
          startFrom: "intent",
        },
        { mockDelayMs: 0 },
      );
      expect(mergedBp.executionMode).toBe("fast_merged");
      expect(mergedBp.llmHops).toBe(3);
      mergedScores.push(evaluateBlueprintAgainstCase(mergedBp, tc));

      const stagedBp = await runPipeline(
        {
          prompt: tc.prompt,
          provider: "mock",
          executionMode: "debug_staged",
          adaptiveThinking: true,
          startFrom: "intent",
        },
        { mockDelayMs: 0 },
      );
      expect(stagedBp.executionMode).toBe("debug_staged");
      expect(stagedBp.llmHops).toBe(3);
      stagedScores.push(evaluateBlueprintAgainstCase(stagedBp, tc));
    }

    const mergedMd = formatEvalScorecardMarkdown(mergedScores, "fast_merged");
    const stagedMd = formatEvalScorecardMarkdown(stagedScores, "debug_staged");
    expect(mergedMd).toContain("8/8");
    expect(stagedMd).toContain("8/8");
    expect(mergedScores.every((s) => s.passed)).toBe(true);
    expect(stagedScores.every((s) => s.passed)).toBe(true);
  });

  it("fast_merged executes exactly 3 Ark HTTP calls (intent -> merged -> dataTrack)", async () => {
    const wave = buildWaveBlueprint("wave_q1_lamb");
    const calls: string[] = [];

    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as {
        response_format?: { json_schema?: { name?: string } };
        thinking?: { type?: string };
      };
      const schemaName = body.response_format?.json_schema?.name ?? "unknown";
      calls.push(`${schemaName}:${body.thinking?.type ?? "none"}`);

      let payload: unknown;
      if (schemaName === "aui_intent_result") {
        payload = wave.intent;
      } else if (schemaName === "aui_merged_plan") {
        payload = { widgetPlan: wave.widgetPlan, layoutPlan: wave.layoutPlan };
      } else {
        payload = wave.dataTrack;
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
        startFrom: "intent",
      },
      { apiKey: "mock-ark-key", fetchImpl: fetchMock },
    );

    expect(calls).toEqual([
      "aui_intent_result:disabled",
      "aui_merged_plan:disabled",
      "aui_data_track:disabled",
    ]);
    expect(bp.llmHops).toBe(3);
    expect(bp.integrity.score).toBe(100);
  });

  it("debug_staged runs layout and dataTrack concurrently in 4 Ark HTTP calls (3 wall-clock hops)", async () => {
    const wave = buildWaveBlueprint("wave_q2_dali");
    const calls: string[] = [];

    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as {
        response_format?: { json_schema?: { name?: string } };
        thinking?: { type?: string };
      };
      const schemaName = body.response_format?.json_schema?.name ?? "unknown";
      calls.push(`${schemaName}:${body.thinking?.type ?? "none"}`);

      let payload: unknown;
      if (schemaName === "aui_intent_result") payload = wave.intent;
      else if (schemaName === "aui_widget_plan") payload = wave.widgetPlan;
      else if (schemaName === "aui_layout_plan") payload = wave.layoutPlan;
      else payload = wave.dataTrack;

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
        executionMode: "debug_staged",
        adaptiveThinking: true,
        startFrom: "intent",
      },
      { apiKey: "mock-ark-key", fetchImpl: fetchMock },
    );

    expect(calls).toHaveLength(4);
    expect(calls[0]).toBe("aui_intent_result:disabled");
    expect(calls[1]).toBe("aui_widget_plan:enabled");
    expect(calls.slice(2).sort()).toEqual([
      "aui_data_track:disabled",
      "aui_layout_plan:enabled",
    ]);
    expect(bp.llmHops).toBe(3);
    expect(bp.integrity.score).toBe(100);
  });
});
