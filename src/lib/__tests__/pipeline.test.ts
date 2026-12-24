import { describe, expect, it, vi } from "vitest";
import { zodToStrictJsonSchema } from "@/lib/schemas/json-schema";
import { IntentResultSchema } from "@/lib/schemas/intent";
import { WidgetPlanResultSchema } from "@/lib/schemas/widgets";
import { LayoutPlanResultSchema } from "@/lib/schemas/layout";
import {
  DataTrackPayloadSchema,
  ThemePolishSchema,
} from "@/lib/schemas/runtime";
import { PRESET_SCENARIOS } from "@/lib/llm/presets";
import { runPipeline } from "@/lib/pipeline/orchestrator";
import { validatePipelineIntegrity } from "@/lib/pipeline/validator";
import { buildPhase2Bundle } from "@/lib/pipeline/phase2-contract";
import { callArkStructured } from "@/lib/llm/ark-client";
import { buildIntentPrompt } from "@/lib/prompts/intent-prompt";
import { POST as runRoutePost } from "@/app/api/pipeline/run/route";
import { POST as streamRoutePost } from "@/app/api/pipeline/stream/route";

function assertStrictObjectCompliance(node: unknown, path = "$"): void {
  if (Array.isArray(node)) {
    node.forEach((item, idx) =>
      assertStrictObjectCompliance(item, `${path}[${idx}]`),
    );
    return;
  }
  if (typeof node !== "object" || node === null) return;
  const obj = node as Record<string, unknown>;
  expect(obj.$schema, `${path} should strip $schema`).toBeUndefined();
  if (obj.properties && typeof obj.properties === "object") {
    const props = obj.properties as Record<string, unknown>;
    expect(obj.additionalProperties, `${path}.additionalProperties`).toBe(false);
    expect(obj.required, `${path}.required`).toEqual(Object.keys(props));
    for (const [k, v] of Object.entries(props)) {
      assertStrictObjectCompliance(v, `${path}.${k}`);
    }
  }
  if (obj.items) {
    assertStrictObjectCompliance(obj.items, `${path}.items`);
  }
}

describe("Strict JSON Schema conversion", () => {
  it("produces strict schemas with additionalProperties: false and complete required lists", () => {
    const intentJson = zodToStrictJsonSchema(IntentResultSchema, "intent");
    const widgetsJson = zodToStrictJsonSchema(WidgetPlanResultSchema, "widgets");
    const layoutJson = zodToStrictJsonSchema(LayoutPlanResultSchema, "layout");
    const dataTrackJson = zodToStrictJsonSchema(DataTrackPayloadSchema, "data_track");
    const polishJson = zodToStrictJsonSchema(ThemePolishSchema, "polish");

    assertStrictObjectCompliance(intentJson.schema);
    assertStrictObjectCompliance(widgetsJson.schema);
    assertStrictObjectCompliance(layoutJson.schema);
    assertStrictObjectCompliance(dataTrackJson.schema);
    assertStrictObjectCompliance(polishJson.schema);
  });
});

describe("Mock provider & orchestrator", () => {
  it("passes Zod & integrity validation across all 4 presets and 2 novel prompts", async () => {
    const prompts = [
      ...PRESET_SCENARIOS.map((s) => s.prompt),
      "帮我设计一个 SaaS 留存率与渠道分析看板",
      "什么是 REST API？",
    ];

    for (const prompt of prompts) {
      const bp = await runPipeline(
        {
          prompt,
          provider: "mock",
          executionMode: "fast_merged",
          adaptiveThinking: true,
          llmPolish: false,
          startFrom: "intent",
        },
        { mockDelayMs: 0 },
      );

      expect(IntentResultSchema.safeParse(bp.intent).success).toBe(true);
      expect(WidgetPlanResultSchema.safeParse(bp.widgetPlan).success).toBe(true);
      expect(LayoutPlanResultSchema.safeParse(bp.layoutPlan).success).toBe(true);
      expect(bp.integrity.valid, `Integrity failed for: ${prompt}`).toBe(true);
      expect(bp.integrity.errors).toHaveLength(0);

      const phase2Bundle = buildPhase2Bundle(bp);
      expect(phase2Bundle.componentBindings.length).toBe(
        bp.widgetPlan.widgets.length,
      );
      expect(phase2Bundle.integrityValid).toBe(true);
    }

    const simpleBp = await runPipeline(
      {
        prompt: "什么是 REST API？",
        provider: "mock",
        executionMode: "fast_merged",
        adaptiveThinking: true,
        llmPolish: false,
        startFrom: "intent",
      },
      { mockDelayMs: 0 },
    );
    expect(simpleBp.intent.uiNeeded).toBe(false);
    expect(simpleBp.widgetPlan.widgets.length).toBeLessThanOrEqual(2);
  });

  it("supports partial downstream rerun from Stage 3 with edited widgetPlan", async () => {
    const initial = await runPipeline(
      {
        prompt: PRESET_SCENARIOS[0].prompt,
        provider: "mock",
        executionMode: "fast_merged",
        adaptiveThinking: true,
        llmPolish: false,
        startFrom: "intent",
      },
      { mockDelayMs: 0 },
    );

    const editedWidgetPlan = {
      ...initial.widgetPlan,
      widgets: [
        ...initial.widgetPlan.widgets,
        {
          id: "w_custom_note",
          componentType: "markdown_brief" as const,
          title: "自定义备注卡片",
          purpose: "验证上游编辑后阶段 3 会自动补充排布",
          priority: "supporting" as const,
          interactionRole: "display" as const,
          sizeHint: "full" as const,
          readsState: [],
          writesState: [],
          propsSummary: [{ key: "note", value: "手动新增控件" }],
        },
      ],
    };

    const rerun = await runPipeline(
      {
        prompt: PRESET_SCENARIOS[0].prompt,
        provider: "mock",
        executionMode: "fast_merged",
        adaptiveThinking: true,
        llmPolish: false,
        startFrom: "layout",
        overrideIntent: initial.intent,
        overrideWidgetPlan: editedWidgetPlan,
      },
      { mockDelayMs: 0 },
    );

    expect(rerun.integrity.valid).toBe(true);
    const placedIds = rerun.layoutPlan.sections.flatMap((s) =>
      s.slots.map((slot) => slot.widgetId),
    );
    expect(placedIds).toContain("w_custom_note");
    expect(rerun.telemetry.intent.latencyMs).toBe(0);
    expect(rerun.telemetry.widgets.latencyMs).toBe(0);
  });
});

describe("Cross-stage integrity validator", () => {
  it("flags hallucinated widgetIds and unplaced orphan widgets", async () => {
    const bp = await runPipeline(
      {
        prompt: PRESET_SCENARIOS[1].prompt,
        provider: "mock",
        executionMode: "fast_merged",
        adaptiveThinking: true,
        llmPolish: false,
        startFrom: "intent",
      },
      { mockDelayMs: 0 },
    );

    const brokenLayout = structuredClone(bp.layoutPlan);
    brokenLayout.sections[0].slots[0].widgetId = "w_ghost_widget";

    const report = validatePipelineIntegrity(
      bp.intent,
      bp.widgetPlan,
      brokenLayout,
    );

    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.code === "UNKNOWN_WIDGET_REF")).toBe(true);
    expect(report.errors.some((e) => e.code === "UNPLACED_WIDGET")).toBe(true);
  });
});

describe("Volcengine Ark client", () => {
  const sampleIntent = {
    uiNeeded: true,
    uiRationale: "需要参数调节与图表对比。",
    primaryIntent: "calculate_simulate" as const,
    taskDomain: "金融试算",
    taskTitle: "测试计算器",
    userGoal: "测算利息节省。",
    interactionMode: "interactive_tool" as const,
    complexity: "medium" as const,
    fiveQuestions: {
      coreProblem: "想测算利息节省金额",
      nextActions: ["调整参数查看变化"],
      decisionsToMake: [
        {
          key: "amount",
          question: "提前还款金额？",
          optionsOrRange: "10~50 万",
          impact: "影响总利息",
        },
      ],
      requiredInfo: ["节省利息", "新月供"],
      acquisitionPlan: [
        {
          infoName: "摊销公式",
          channel: "compute" as const,
          runtime: "browser_js" as const,
          detail: "本地实时计算",
        },
      ],
    },
    quadrantAssessment: {
      efficiencyScore: 9,
      efficiencyReason: "高频滑块试算",
      contentScore: 3,
      contentReason: "核心结果紧凑",
      quadrant: "Q1_TOOL" as const,
      quadrantRationale: "高效率×低内容，锁定 Q1 工具台",
    },
    hardwareAdaptation: {
      hardware: "default" as const,
      primaryInputModalities: ["键盘输入", "鼠标拖拽"],
      sensorInputs: [],
      displayConstraint: "桌面 12 栅格宽画布",
      quadrantShiftNote: "默认桌面画布，按标准阈值路由",
    },
    entities: [
      { key: "amount", label: "金额", value: "100 万", editable: true },
    ],
    dataRequirements: [
      { name: "公式", source: "user_input" as const, description: "本地计算" },
    ],
    suggestedInteractions: ["拖动滑块"],
  };

  it("sends Bearer auth, omits reasoning_effort when disabled, and extracts reasoning_content", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify(sampleIntent),
                reasoning_content: "示例思维链内容",
              },
            },
          ],
          usage: {
            prompt_tokens: 120,
            completion_tokens: 80,
            total_tokens: 200,
            completion_tokens_details: { reasoning_tokens: 12 },
          },
        }),
        { status: 200 },
      ),
    );

    const result = await callArkStructured({
      schemaName: "intent_test",
      zodSchema: IntentResultSchema,
      prompt: buildIntentPrompt("测试"),
      config: {
        model: "deepseek-v4-1-flash-261214",
        thinkingMode: "disabled",
        reasoningEffort: "medium",
      },
      apiKey: "test-key-123",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3/",
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://ark.cn-beijing.volces.com/api/v3/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-key-123",
    );
    const sentBody = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sentBody.thinking).toEqual({ type: "disabled" });
    expect(sentBody.reasoning_effort).toBeUndefined();
    expect(result.reasoningContent).toBe("示例思维链内容");
    expect(result.telemetry.reasoningTokens).toBe(12);
    expect(result.data.taskTitle).toBe("测试计算器");
  });

  it("falls back from json_schema to json_object on HTTP 400 naming response_format", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: "response_format json_schema strict is not supported" },
          }),
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              { message: { content: "```json\n" + JSON.stringify(sampleIntent) + "\n```" } },
            ],
            usage: { prompt_tokens: 150, completion_tokens: 90, total_tokens: 240 },
          }),
          { status: 200 },
        ),
      );

    const result = await callArkStructured({
      schemaName: "intent_test",
      zodSchema: IntentResultSchema,
      prompt: buildIntentPrompt("测试降级"),
      config: {
        model: "doubao-seed-2-2-turbo-261215",
        thinkingMode: "enabled",
        reasoningEffort: "low",
      },
      apiKey: "test-key",
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(
      String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;
    expect(secondBody.response_format).toEqual({ type: "json_object" });
    expect(secondBody.reasoning_effort).toBe("low");
    expect(result.telemetry.structuredOutputFallback).toBe(true);
    expect(result.data.primaryIntent).toBe("calculate_simulate");
  });

  it("retries once to repair invalid Zod schema output", async () => {
    const brokenIntent = { ...sampleIntent, primaryIntent: "invalid_enum_value" };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(brokenIntent) } }],
            usage: { prompt_tokens: 100, completion_tokens: 60 },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(sampleIntent) } }],
            usage: { prompt_tokens: 130, completion_tokens: 65 },
          }),
          { status: 200 },
        ),
      );

    const result = await callArkStructured({
      schemaName: "intent_test",
      zodSchema: IntentResultSchema,
      prompt: buildIntentPrompt("测试修复"),
      config: {
        model: "doubao-seed-2-2-turbo-261215",
        thinkingMode: "enabled",
        reasoningEffort: "low",
      },
      apiKey: "test-key",
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.telemetry.repairedByRetry).toBe(true);
    expect(result.telemetry.totalTokens).toBe(355);
    expect(result.data.primaryIntent).toBe("calculate_simulate");
  });
});

describe("API Route Handlers", () => {
  it("POST /api/pipeline/run returns a validated UiBlueprint in mock mode", async () => {
    const req = new Request("http://localhost:3000/api/pipeline/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: PRESET_SCENARIOS[0].prompt,
        provider: "mock",
        startFrom: "intent",
      }),
    });

    const res = await runRoutePost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      blueprint: { integrity: { valid: boolean }; widgetPlan: { widgets: unknown[] } };
    };
    expect(json.ok).toBe(true);
    expect(json.blueprint.integrity.valid).toBe(true);
    expect(json.blueprint.widgetPlan.widgets.length).toBe(8);
  });

  it("POST /api/pipeline/stream emits NDJSON stage_start, stage_complete, and pipeline_complete events", async () => {
    const req = new Request("http://localhost:3000/api/pipeline/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: PRESET_SCENARIOS[2].prompt,
        provider: "mock",
        startFrom: "intent",
      }),
    });

    const res = await streamRoutePost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/x-ndjson");

    const text = await res.text();
    const events = text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { type: string; stage?: string });

    const types = events.map((e) => e.type);
    expect(types.filter((t) => t === "stage_start")).toHaveLength(3);
    expect(types.filter((t) => t === "stage_complete")).toHaveLength(3);
    expect(types.filter((t) => t === "assembly_start")).toHaveLength(1);
    expect(types.filter((t) => t === "assembly_complete")).toHaveLength(1);
    expect(types.indexOf("assembly_start")).toBeLessThan(
      types.indexOf("assembly_complete"),
    );
    expect(types.at(-1)).toBe("pipeline_complete");
  });

  it("POST /api/pipeline/run returns 401 MISSING_ARK_API_KEY when ark mode has neither env nor x-ark-api-key header", async () => {
    const prevKey = process.env.ARK_API_KEY;
    delete process.env.ARK_API_KEY;
    try {
      const req = new Request("http://localhost:3000/api/pipeline/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "测试缺少 API Key",
          provider: "ark",
          startFrom: "intent",
        }),
      });
      const res = await runRoutePost(req);
      expect(res.status).toBe(401);
      const json = (await res.json()) as { ok: boolean; code: string; message: string };
      expect(json.ok).toBe(false);
      expect(json.code).toBe("MISSING_ARK_API_KEY");
      expect(json.message).toContain("模型配置");
    } finally {
      if (prevKey !== undefined) {
        process.env.ARK_API_KEY = prevKey;
      }
    }
  });
});
