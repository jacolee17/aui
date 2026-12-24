import type { QuadrantId } from "@/lib/catalog/quadrants";
import { IntentResultSchema, type IntentResult } from "@/lib/schemas/intent";
import {
  WidgetPlanResultSchema,
  type WidgetPlanResult,
} from "@/lib/schemas/widgets";
import {
  LayoutPlanResultSchema,
  type LayoutPlanResult,
} from "@/lib/schemas/layout";
import {
  DataTrackPayloadSchema,
  type DataTrackPayload,
} from "@/lib/schemas/runtime";
import type {
  ExecutionMode,
  ModelPreset,
  PipelineRunRequest,
  PipelineStreamEvent,
  PromptPair,
  PublicStudioConfig,
  ReasoningEffort,
  ResolvedProvider,
  StageModelConfig,
  StageName,
  StageTelemetry,
  ThinkingMode,
  UiBlueprint,
} from "@/lib/schemas/pipeline";
import { buildIntentPrompt } from "@/lib/prompts/intent-prompt";
import { buildWidgetsPrompt } from "@/lib/prompts/widgets-prompt";
import { buildLayoutPrompt } from "@/lib/prompts/layout-prompt";
import {
  MergedPlanResultSchema,
  buildMergedPlanPrompt,
} from "@/lib/prompts/merged-plan-prompt";
import { buildDataTrackPrompt } from "@/lib/prompts/data-track-prompt";
import { ArkApiError, callArkStructured } from "@/lib/llm/ark-client";
import {
  resolveMockDataTrack,
  runMockIntent,
  runMockLayout,
  runMockMergedPlan,
  runMockWidgets,
} from "@/lib/llm/mock-provider";
import { buildMarkdownSpec } from "./markdown-spec";
import { validatePipelineIntegrity } from "./validator";
import { runDeterministicPolish } from "@/lib/runtime/polish-engine";

export const DOUBAO_SEED_PRESETS: ModelPreset[] = [
  {
    id: "doubao-seed-2-2-turbo-261215",
    label: "Doubao Seed 2.2 Turbo",
    tier: "豆包 · 均衡主力",
    description: "1M 上下文，结构化输出与工具编排表现优秀，适合合并规划与 Q2 复杂工作台。",
  },
  {
    id: "doubao-seed-2-1-lite-260915",
    label: "Doubao Seed 2.1 Lite",
    tier: "豆包 · 高速低成本",
    description: "响应延迟低，适合关闭思考后执行阶段 1 五问拆解与左轨轻量数据生成。",
  },
  {
    id: "deepseek-v4-1-flash-261214",
    label: "DeepSeek V4.1 Flash",
    tier: "DeepSeek · 极速对比主力",
    description: "火山方舟最新 261214 版，原生支持 strict json_schema 与思考开关，延迟低、Agent/结构化能力强。",
  },
  {
    id: "deepseek-v4-flash-ga-260731",
    label: "DeepSeek V4 Flash GA",
    tier: "DeepSeek · 正式稳定版",
    description: "火山方舟 260731 正式版，适合与 Doubao Seed / V4.1 Flash 做横向基线对比。",
  },
  {
    id: "doubao-seed-2-1-pro-260915",
    label: "Doubao Seed 2.1 Pro",
    tier: "豆包 · 旗舰深思",
    description: "适合复杂多控件联动、高约束布局规划与后续定制槽位代码生成。",
  },
  {
    id: "doubao-seed-evolving",
    label: "Doubao Seed Evolving",
    tier: "豆包 · 持续演进",
    description: "统一 Model ID 自动追踪火山方舟最新 Seed 迭代版本。",
  },
];

const LITE_MODEL_ID = "doubao-seed-2-1-lite-260915";

function isDoubaoSeedModel(modelId: string): boolean {
  return modelId.toLowerCase().startsWith("doubao-seed");
}

function parseThinkingEnv(raw: string | undefined, fallback: ThinkingMode): ThinkingMode {
  if (raw === "disabled" || raw === "enabled" || raw === "auto") return raw;
  return fallback;
}

function parseEffortEnv(
  raw: string | undefined,
  fallback: ReasoningEffort | undefined,
): ReasoningEffort | undefined {
  if (raw === "minimal" || raw === "low" || raw === "medium" || raw === "high") {
    return raw;
  }
  return fallback;
}

function parseExecutionModeEnv(raw: string | undefined): ExecutionMode {
  return raw === "debug_staged" ? "debug_staged" : "fast_merged";
}

function parseBoolEnv(raw: string | undefined, fallback: boolean): boolean {
  if (raw === "false" || raw === "0") return false;
  if (raw === "true" || raw === "1") return true;
  return fallback;
}

export function resolveServerArkConfig(): PublicStudioConfig {
  const defaultModel =
    process.env.ARK_DEFAULT_MODEL?.trim() || "doubao-seed-2-2-turbo-261215";
  const baseUrl = (
    process.env.ARK_BASE_URL?.trim() || "https://ark.cn-beijing.volces.com/api/v3"
  ).replace(/\/+$/, "");

  const intentThinking = parseThinkingEnv(process.env.ARK_THINKING_INTENT, "disabled");
  const widgetsThinking = parseThinkingEnv(process.env.ARK_THINKING_WIDGETS, "enabled");
  const layoutThinking = parseThinkingEnv(process.env.ARK_THINKING_LAYOUT, "enabled");

  return {
    arkConfigured: Boolean(process.env.ARK_API_KEY?.trim()),
    baseUrl,
    defaultExecutionMode: parseExecutionModeEnv(process.env.ARK_EXECUTION_MODE),
    defaultAdaptiveThinking: parseBoolEnv(process.env.ARK_ADAPTIVE_THINKING, true),
    defaultDataModel: process.env.ARK_MODEL_DATA?.trim() || LITE_MODEL_ID,
    defaultModels: {
      intent: process.env.ARK_MODEL_INTENT?.trim() || LITE_MODEL_ID,
      widgets: process.env.ARK_MODEL_WIDGETS?.trim() || defaultModel,
      layout: process.env.ARK_MODEL_LAYOUT?.trim() || defaultModel,
    },
    defaultThinking: {
      intent: { thinkingMode: intentThinking },
      widgets: {
        thinkingMode: widgetsThinking,
        reasoningEffort: parseEffortEnv(process.env.ARK_REASONING_EFFORT_WIDGETS, "low"),
      },
      layout: {
        thinkingMode: layoutThinking,
        reasoningEffort: parseEffortEnv(process.env.ARK_REASONING_EFFORT_LAYOUT, "medium"),
      },
    },
    presets: DOUBAO_SEED_PRESETS,
  };
}

/**
 * Quadrant-adaptive model & thinking policy to keep Q1/Q3/Q4 fast (<3-5s)
 * while reserving low-effort reasoning strictly for complex Q2 workbenches.
 * Preserves the caller's model family (e.g. DeepSeek V4 Flash is never silently
 * swapped onto Doubao Seed Lite).
 */
export function resolveAdaptiveStageConfig(
  quadrant: QuadrantId,
  stage: "widgets" | "layout" | "merged" | "data",
  baseCfg: StageModelConfig,
  adaptive: boolean,
  dataModelOverride?: string,
  forceDataModel?: boolean,
): StageModelConfig {
  if (!adaptive) {
    if (stage === "data") {
      return {
        ...baseCfg,
        model: forceDataModel && dataModelOverride ? dataModelOverride : baseCfg.model,
        thinkingMode: "disabled",
        reasoningEffort: undefined,
      };
    }
    return baseCfg;
  }

  const sameFamilyDoubao = isDoubaoSeedModel(baseCfg.model);

  if (stage === "data") {
    let resolvedDataModel = baseCfg.model;
    if (forceDataModel && dataModelOverride) {
      resolvedDataModel = dataModelOverride;
    } else if (sameFamilyDoubao && (quadrant === "Q1_TOOL" || quadrant === "Q4_CARD")) {
      resolvedDataModel = dataModelOverride || LITE_MODEL_ID;
    }
    return {
      ...baseCfg,
      model: resolvedDataModel,
      thinkingMode: "disabled",
      reasoningEffort: undefined,
    };
  }

  if (quadrant === "Q4_CARD") {
    return {
      ...baseCfg,
      model: sameFamilyDoubao ? LITE_MODEL_ID : baseCfg.model,
      thinkingMode: "disabled",
      reasoningEffort: undefined,
    };
  }

  if (quadrant === "Q1_TOOL" || quadrant === "Q3_BRIEF") {
    return {
      ...baseCfg,
      thinkingMode: "disabled",
      reasoningEffort: undefined,
    };
  }

  // Q2_WORKBENCH keeps lightweight minimal reasoning to balance structure & speed
  return {
    ...baseCfg,
    thinkingMode: "enabled",
    reasoningEffort: "minimal",
  };
}

function buildStageConfigs(
  req: PipelineRunRequest,
  serverCfg: PublicStudioConfig,
): Record<StageName, StageModelConfig> {
  return {
    intent: {
      model: req.stageConfigs?.intent?.model || serverCfg.defaultModels.intent,
      thinkingMode:
        req.stageConfigs?.intent?.thinkingMode ||
        serverCfg.defaultThinking.intent.thinkingMode,
      reasoningEffort:
        req.stageConfigs?.intent?.reasoningEffort ??
        serverCfg.defaultThinking.intent.reasoningEffort,
      temperature: req.stageConfigs?.intent?.temperature ?? 0.15,
    },
    widgets: {
      model: req.stageConfigs?.widgets?.model || serverCfg.defaultModels.widgets,
      thinkingMode:
        req.stageConfigs?.widgets?.thinkingMode ||
        serverCfg.defaultThinking.widgets.thinkingMode,
      reasoningEffort:
        req.stageConfigs?.widgets?.reasoningEffort ??
        serverCfg.defaultThinking.widgets.reasoningEffort,
      temperature: req.stageConfigs?.widgets?.temperature ?? 0.25,
    },
    layout: {
      model: req.stageConfigs?.layout?.model || serverCfg.defaultModels.layout,
      thinkingMode:
        req.stageConfigs?.layout?.thinkingMode ||
        serverCfg.defaultThinking.layout.thinkingMode,
      reasoningEffort:
        req.stageConfigs?.layout?.reasoningEffort ??
        serverCfg.defaultThinking.layout.reasoningEffort,
      temperature: req.stageConfigs?.layout?.temperature ?? 0.2,
    },
  };
}

function makeReusedTelemetry(
  provider: ResolvedProvider,
  model: string,
  thinkingMode: ThinkingMode,
): StageTelemetry {
  return {
    provider,
    model: `${model} (已复用)`,
    thinkingMode,
    latencyMs: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  };
}

export interface OrchestratorOptions {
  fetchImpl?: typeof fetch;
  mockDelayMs?: number;
  apiKey?: string;
}

export async function runPipelineStream(
  req: PipelineRunRequest,
  onEvent: (event: PipelineStreamEvent) => void,
  options: OrchestratorOptions = {},
): Promise<UiBlueprint> {
  const pipelineStartedAt = Date.now();
  const serverCfg = resolveServerArkConfig();
  const hasKey = Boolean((options.apiKey ?? process.env.ARK_API_KEY)?.trim());

  let provider: ResolvedProvider;
  if (req.provider === "ark") {
    if (!hasKey) {
      throw new ArkApiError(
        "当前选择了「火山方舟 Ark」模式，但服务端尚未配置 ARK_API_KEY。请在项目根目录创建 .env.local 添加 ARK_API_KEY 后重启服务，或切回 Mock 演示模式。",
        401,
        "MISSING_ARK_API_KEY",
      );
    }
    provider = "ark";
  } else if (req.provider === "mock") {
    provider = "mock";
  } else {
    provider = hasKey ? "ark" : "mock";
  }

  const executionMode: ExecutionMode = req.executionMode ?? serverCfg.defaultExecutionMode;
  const adaptiveThinking: boolean =
    req.adaptiveThinking ?? serverCfg.defaultAdaptiveThinking;
  const stageConfigs = buildStageConfigs(req, serverCfg);
  const mockDelay = options.mockDelayMs ?? 160;

  const telemetryMap = {} as Record<StageName, StageTelemetry>;
  const reasoningMap: Partial<Record<StageName, string>> = {};
  const promptsMap = {} as Record<StageName, PromptPair>;
  let llmHops = 0;

  // Stage 1: 5-Question + 2x2 Quadrant Routing
  const intentPrompt = buildIntentPrompt(req.prompt);
  promptsMap.intent = intentPrompt;
  let intent: IntentResult;

  if (req.startFrom !== "intent" && req.overrideIntent) {
    intent = IntentResultSchema.parse(req.overrideIntent);
    const t = makeReusedTelemetry(
      provider,
      stageConfigs.intent.model,
      stageConfigs.intent.thinkingMode,
    );
    telemetryMap.intent = t;
    onEvent({ type: "stage_start", stage: "intent", provider, model: stageConfigs.intent.model, reused: true });
    onEvent({ type: "stage_complete", stage: "intent", data: intent, telemetry: t, promptPair: intentPrompt, reused: true });
  } else {
    llmHops += 1;
    onEvent({ type: "stage_start", stage: "intent", provider, model: stageConfigs.intent.model });
    const res =
      provider === "ark"
        ? await callArkStructured({
            schemaName: "aui_intent_result",
            zodSchema: IntentResultSchema,
            prompt: intentPrompt,
            config: stageConfigs.intent,
            baseUrl: serverCfg.baseUrl,
            apiKey: options.apiKey,
            fetchImpl: options.fetchImpl,
          })
        : await runMockIntent(req.prompt, stageConfigs.intent, mockDelay);

    intent = res.data;
    telemetryMap.intent = res.telemetry;
    if (res.reasoningContent) reasoningMap.intent = res.reasoningContent;

    onEvent({
      type: "stage_complete",
      stage: "intent",
      data: intent,
      telemetry: res.telemetry,
      reasoningContent: res.reasoningContent,
      promptPair: intentPrompt,
    });
  }

  const quadrant = intent.quadrantAssessment.quadrant;
  const useMerged = executionMode === "fast_merged" && req.startFrom !== "layout";

  let widgetPlan: WidgetPlanResult;
  let layoutPlan: LayoutPlanResult;
  let dataTrack: DataTrackPayload;
  let dataTrackTelemetry: StageTelemetry | undefined;
  let assemblyLatencyMs = 0;

  const fetchDataTrack = async (wp: WidgetPlanResult): Promise<{
    payload: DataTrackPayload;
    latencyMs: number;
    telemetry?: StageTelemetry;
  }> => {
    const start = Date.now();
    if (provider === "ark") {
      const dataCfg = resolveAdaptiveStageConfig(
        quadrant,
        "data",
        stageConfigs.widgets,
        adaptiveThinking,
        req.dataModel ?? serverCfg.defaultDataModel,
        Boolean(req.dataModel),
      );
      onEvent({
        type: "assembly_start",
        provider: "ark",
        model: dataCfg.model,
      });
      const requiredWidgetIds = wp.widgets.map((w) => w.id);
      const strictDataSchema = DataTrackPayloadSchema.superRefine((val, ctx) => {
        const covered = new Set<string>();
        val.widgetData.forEach((entry, idx) => {
          try {
            const parsed = JSON.parse(entry.payloadJson) as unknown;
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
              ctx.addIssue({
                code: "custom",
                path: ["widgetData", idx, "payloadJson"],
                message: `widgetId=${entry.widgetId} 的 payloadJson 必须是合法 JSON 对象`,
              });
            } else {
              covered.add(entry.widgetId);
            }
          } catch (e) {
            ctx.addIssue({
              code: "custom",
              path: ["widgetData", idx, "payloadJson"],
              message: `widgetId=${entry.widgetId} 的 payloadJson JSON.parse 失败：${e instanceof Error ? e.message : String(e)}`,
            });
          }
        });
        const missing = requiredWidgetIds.filter((id) => !covered.has(id));
        if (missing.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["widgetData"],
            message: `遗漏以下 widgetId 的有效数据条目：${missing.join(", ")}`,
          });
        }
      });
      try {
        const dtRes = await callArkStructured({
          schemaName: "aui_data_track",
          zodSchema: strictDataSchema,
          wireSchema: DataTrackPayloadSchema,
          prompt: buildDataTrackPrompt(req.prompt, intent, wp),
          config: dataCfg,
          baseUrl: serverCfg.baseUrl,
          apiKey: options.apiKey,
          fetchImpl: options.fetchImpl,
        });
        return {
          payload: dtRes.data,
          latencyMs: dtRes.telemetry.latencyMs,
          telemetry: dtRes.telemetry,
        };
      } catch (err) {
        const code = err instanceof ArkApiError ? err.code : "DATA_TRACK_ERROR";
        const elapsed = Math.max(1, Date.now() - start);
        return {
          payload: resolveMockDataTrack(req.prompt),
          latencyMs: elapsed,
          telemetry: {
            provider: "mock",
            model: `${dataCfg.model} (mock fallback: ${code})`,
            thinkingMode: "disabled",
            latencyMs: elapsed,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
          },
        };
      }
    }
    onEvent({
      type: "assembly_start",
      provider: "mock",
      model: `${wp.dataContract.computeEngine} + polish`,
    });
    return {
      payload: resolveMockDataTrack(req.prompt),
      latencyMs: Math.max(1, Date.now() - start),
    };
  };

  if (useMerged) {
    // Hop 2: Merged Stage 2 + Stage 3 single structured call
    const mergedCfg = resolveAdaptiveStageConfig(
      quadrant,
      "merged",
      stageConfigs.widgets,
      adaptiveThinking,
    );
    const mergedPrompt = buildMergedPlanPrompt(req.prompt, intent);
    promptsMap.widgets = mergedPrompt;
    promptsMap.layout = buildLayoutPrompt(
      req.prompt,
      intent,
      // lightweight preview overwritten below once widgetPlan resolves
      { summary: "", stateModel: [], dataContract: { computeEngine: "none", outputFields: [] }, widgets: [], omittedConsiderations: [] },
    );

    llmHops += 1;
    onEvent({ type: "stage_start", stage: "widgets", provider, model: mergedCfg.model });
    onEvent({ type: "stage_start", stage: "layout", provider, model: mergedCfg.model });

    if (provider === "ark") {
      const mergedRes = await callArkStructured({
        schemaName: "aui_merged_plan",
        zodSchema: MergedPlanResultSchema,
        prompt: mergedPrompt,
        config: mergedCfg,
        baseUrl: serverCfg.baseUrl,
        apiKey: options.apiKey,
        fetchImpl: options.fetchImpl,
      });
      widgetPlan = mergedRes.data.widgetPlan;
      layoutPlan = mergedRes.data.layoutPlan;
      telemetryMap.widgets = {
        ...mergedRes.telemetry,
        model: `${mergedRes.telemetry.model} (merged)`,
      };
      telemetryMap.layout = {
        ...mergedRes.telemetry,
        model: `${mergedRes.telemetry.model} (同跳输出)`,
        latencyMs: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
      };
      if (mergedRes.reasoningContent) {
        reasoningMap.widgets = mergedRes.reasoningContent;
        reasoningMap.layout = "与阶段 2 合并单跳生成，省去 1 次串行 LLM 调用。";
      }
    } else {
      const mergedMock = await runMockMergedPlan(
        req.prompt,
        intent,
        mergedCfg,
        mockDelay + 40,
      );
      widgetPlan = mergedMock.widgetPlan;
      layoutPlan = mergedMock.layoutPlan;
      telemetryMap.widgets = mergedMock.widgetTelemetry;
      telemetryMap.layout = mergedMock.layoutTelemetry;
      reasoningMap.widgets = mergedMock.widgetReasoning;
      reasoningMap.layout = mergedMock.layoutReasoning;
    }

    promptsMap.layout = buildLayoutPrompt(req.prompt, intent, widgetPlan);

    onEvent({
      type: "stage_complete",
      stage: "widgets",
      data: widgetPlan,
      telemetry: telemetryMap.widgets,
      reasoningContent: reasoningMap.widgets,
      promptPair: mergedPrompt,
    });
    onEvent({
      type: "stage_complete",
      stage: "layout",
      data: layoutPlan,
      telemetry: telemetryMap.layout,
      reasoningContent: reasoningMap.layout,
      promptPair: promptsMap.layout,
    });

    // Hop 3: Left-Track data generation
    llmHops += 1;
    const dt = await fetchDataTrack(widgetPlan);
    dataTrack = dt.payload;
    assemblyLatencyMs = dt.latencyMs;
    dataTrackTelemetry = dt.telemetry;
  } else {
    // debug_staged (or partial rerun from layout): Stage 2 -> PARALLEL(Stage 3 layout, Stage 4 dataTrack)
    const widgetsPrompt = buildWidgetsPrompt(req.prompt, intent);
    promptsMap.widgets = widgetsPrompt;
    const widgetsCfg = resolveAdaptiveStageConfig(
      quadrant,
      "widgets",
      stageConfigs.widgets,
      adaptiveThinking,
    );

    if (req.startFrom === "layout" && req.overrideWidgetPlan) {
      widgetPlan = WidgetPlanResultSchema.parse(req.overrideWidgetPlan);
      const t = makeReusedTelemetry(
        provider,
        widgetsCfg.model,
        widgetsCfg.thinkingMode,
      );
      telemetryMap.widgets = t;
      onEvent({ type: "stage_start", stage: "widgets", provider, model: widgetsCfg.model, reused: true });
      onEvent({ type: "stage_complete", stage: "widgets", data: widgetPlan, telemetry: t, promptPair: widgetsPrompt, reused: true });
    } else {
      llmHops += 1;
      onEvent({ type: "stage_start", stage: "widgets", provider, model: widgetsCfg.model });
      const res =
        provider === "ark"
          ? await callArkStructured({
              schemaName: "aui_widget_plan",
              zodSchema: WidgetPlanResultSchema,
              prompt: widgetsPrompt,
              config: widgetsCfg,
              baseUrl: serverCfg.baseUrl,
              apiKey: options.apiKey,
              fetchImpl: options.fetchImpl,
            })
          : await runMockWidgets(req.prompt, intent, widgetsCfg, mockDelay + 40);

      widgetPlan = res.data;
      telemetryMap.widgets = res.telemetry;
      if (res.reasoningContent) reasoningMap.widgets = res.reasoningContent;

      onEvent({
        type: "stage_complete",
        stage: "widgets",
        data: widgetPlan,
        telemetry: res.telemetry,
        reasoningContent: res.reasoningContent,
        promptPair: widgetsPrompt,
      });
    }

    // Parallel Hop: Stage 3 Layout + Stage 4 Left-Track Data concurrently
    const layoutPrompt = buildLayoutPrompt(req.prompt, intent, widgetPlan);
    promptsMap.layout = layoutPrompt;
    const layoutCfg = resolveAdaptiveStageConfig(
      quadrant,
      "layout",
      stageConfigs.layout,
      adaptiveThinking,
    );

    llmHops += 1;
    onEvent({ type: "stage_start", stage: "layout", provider, model: layoutCfg.model });

    const [layoutRes, dt] = await Promise.all([
      provider === "ark"
        ? callArkStructured({
            schemaName: "aui_layout_plan",
            zodSchema: LayoutPlanResultSchema,
            prompt: layoutPrompt,
            config: layoutCfg,
            baseUrl: serverCfg.baseUrl,
            apiKey: options.apiKey,
            fetchImpl: options.fetchImpl,
          })
        : runMockLayout(req.prompt, intent, widgetPlan, layoutCfg, mockDelay + 20),
      fetchDataTrack(widgetPlan),
    ]);

    layoutPlan = layoutRes.data;
    telemetryMap.layout = layoutRes.telemetry;
    if (layoutRes.reasoningContent) reasoningMap.layout = layoutRes.reasoningContent;
    dataTrack = dt.payload;
    assemblyLatencyMs = dt.latencyMs;
    dataTrackTelemetry = dt.telemetry;

    onEvent({
      type: "stage_complete",
      stage: "layout",
      data: layoutPlan,
      telemetry: layoutRes.telemetry,
      reasoningContent: layoutRes.reasoningContent,
      promptPair: layoutPrompt,
    });
  }

  const integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan);
  const polish = runDeterministicPolish(intent, widgetPlan, layoutPlan, integrity);
  const markdownSpec = buildMarkdownSpec(
    intent,
    widgetPlan,
    layoutPlan,
    dataTrack,
    polish,
  );

  const assemblyTelemetry: StageTelemetry = dataTrackTelemetry
    ? {
        ...dataTrackTelemetry,
        model: `${dataTrackTelemetry.model} · ${dataTrack.engine}`,
      }
    : {
        provider,
        model: `${dataTrack.engine} + ${quadrant} + polish`,
        thinkingMode: "disabled",
        latencyMs: assemblyLatencyMs,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
      };

  onEvent({
    type: "assembly_complete",
    dataTrack,
    polish,
    telemetry: assemblyTelemetry,
  });

  const totalLatencyMs = Math.max(1, Date.now() - pipelineStartedAt);

  const blueprint: UiBlueprint = {
    version: "0.2.0",
    generatedAt: new Date().toISOString(),
    prompt: req.prompt,
    provider,
    executionMode,
    adaptiveThinking,
    totalLatencyMs,
    llmHops,
    intent,
    widgetPlan,
    layoutPlan,
    dataTrack,
    polish,
    markdownSpec,
    integrity,
    telemetry: telemetryMap,
    assemblyTelemetry,
    reasoning: reasoningMap,
    prompts: promptsMap,
  };

  onEvent({ type: "pipeline_complete", blueprint });
  return blueprint;
}

export async function runPipeline(
  req: PipelineRunRequest,
  options: OrchestratorOptions = {},
): Promise<UiBlueprint> {
  return runPipelineStream(req, () => {}, options);
}
