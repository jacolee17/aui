import type { HardwareScenarioId } from "@/lib/catalog/hardware";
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
  CustomSlotPayloadSchema,
  NativeDataTrackPayloadSchema,
  ThemePolishSchema,
  normalizeNativeDataTrack,
  type CustomSlotPayload,
  type DataTrackPayload,
  type FusionRoute,
  type ThemePolish,
} from "@/lib/schemas/runtime";
import type {
  ExecutionMode,
  IntegrityReport,
  ModelPreset,
  PipelineRunRequestInput,
  PipelineStreamEvent,
  PromptPair,
  PrunedWidgetNotice,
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
import {
  TURBO_WIRE_COMPACT_SCHEMA_HINT,
  TurboWireSchema,
  buildTurboPlanPrompt,
  hydrateTurboWire,
} from "@/lib/prompts/turbo-plan-prompt";
import {
  DATA_TRACK_COMPACT_SCHEMA_HINT,
  DYNAMIC_DATA_TRACK_COMPACT_SCHEMA_HINT,
  buildDataTrackPrompt,
  widgetPlanNeedsDynamicCompute,
} from "@/lib/prompts/data-track-prompt";
import {
  POLISH_COMPACT_SCHEMA_HINT,
  buildPolishPrompt,
} from "@/lib/prompts/polish-prompt";
import {
  ArkApiError,
  callArkResponsesWebSearch,
  callArkStructured,
} from "@/lib/llm/ark-client";
import {
  resolveMockDataTrack,
  runMockIntent,
  runMockLayout,
  runMockMergedPlan,
  runMockWidgets,
} from "@/lib/llm/mock-provider";
import { buildMarkdownSpec } from "./markdown-spec";
import {
  enforceUniversalPriorityLayout,
  pruneP3WidgetPlanOnly,
  pruneP3WidgetsBeforeDownstream,
  sortWidgetPayloadByPriority,
} from "./priority-engine";
import { validatePipelineIntegrity } from "./validator";
import { runDeterministicPolish } from "@/lib/runtime/polish-engine";
import {
  parseStateMap,
  parseWidgetDataMap,
} from "@/lib/runtime/compute-engine";
import {
  executeDynamicCompute,
  verifyDynamicComputeScript,
} from "@/lib/runtime/dynamic-compute";
import {
  detectGroundingNeeds,
  detectTargetCity,
  extractDistrictOrLandmark,
  gatherLiveGrounding,
} from "@/lib/connectors/grounding";
import {
  hydrateMediaGalleriesPerItemAsync,
  hydrateMediaGalleriesWithWebImages,
} from "@/lib/connectors/image-search";
import {
  SharedFactAnchorSchema,
  auditBlueprintFacts,
} from "@/lib/pipeline/fact-anchor";
import {
  applyWebFactPatchesToBlueprint,
  type SharedFactAnchor,
} from "@/lib/pipeline/fact-audit";
import {
  collectLayoutWebEvidence,
  extractLayoutFactQueries,
  reconcileDataTrackWithWebEvidence,
  type LayoutWebEvidence,
} from "@/lib/pipeline/fact-check-agent";
import {
  CUSTOM_SLOT_COMPACT_SCHEMA_HINT,
  buildCustomSlotPrompt,
} from "@/lib/prompts/custom-slot-prompt";
import {
  sanitizeLlmCustomSlotPayload,
  validateCustomSlotCode,
} from "@/lib/runtime/custom-slot-guard";
import { resolveMockCustomSlot } from "@/lib/runtime/mock-custom-slots";
import type {
  ConnectorCredentials,
  LiveDataSourceTrace,
  WebImageResult,
} from "@/lib/connectors/types";

export const PRIMARY_MODEL_ID = "deepseek-v4-1-flash-261214";
export const CONTROL_MODEL_ID = "doubao-seed-2-2-turbo-261215";

export const DOUBAO_SEED_PRESETS: ModelPreset[] = [
  {
    id: "deepseek-v4-1-flash-261214",
    label: "DeepSeek V4.1 Flash",
    tier: "主力推荐 · 极速高稳",
    description: "主力默认模型：响应最快、100% 原生 JSON 零回退、结构化排布综合得分最高。",
  },
  {
    id: "doubao-seed-2-2-turbo-261215",
    label: "Doubao Seed 2.2 Turbo",
    tier: "对照组 · 豆包主力",
    description: "1M 上下文，用于与 DeepSeek V4.1 Flash 同 Ark Key 横向对照测试。",
  },
  {
    id: "deepseek-v4-flash-ga-260731",
    label: "DeepSeek V4 Flash GA",
    tier: "DeepSeek · 正式稳定版",
    description: "火山方舟 260731 正式版，适合作为 V4.1 Flash 的版本回归对照。",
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
  if (raw === "debug_staged") return "debug_staged";
  if (raw === "fast_merged") return "fast_merged";
  return "turbo_2hop";
}

function parseBoolEnv(raw: string | undefined, fallback: boolean): boolean {
  if (raw === "false" || raw === "0") return false;
  if (raw === "true" || raw === "1") return true;
  return fallback;
}

export function resolveServerArkConfig(): PublicStudioConfig {
  const defaultModel =
    process.env.ARK_DEFAULT_MODEL?.trim() || PRIMARY_MODEL_ID;
  const baseUrl = (
    process.env.ARK_BASE_URL?.trim() || "https://ark.cn-beijing.volces.com/api/v3"
  ).replace(/\/+$/, "");

  const intentThinking = parseThinkingEnv(process.env.ARK_THINKING_INTENT, "disabled");
  const widgetsThinking = parseThinkingEnv(process.env.ARK_THINKING_WIDGETS, "disabled");
  const layoutThinking = parseThinkingEnv(process.env.ARK_THINKING_LAYOUT, "disabled");

  return {
    arkConfigured: Boolean(process.env.ARK_API_KEY?.trim()),
    baseUrl,
    defaultFusionRoute:
      process.env.ARK_FUSION_ROUTE === "route_b" ? "route_b" : "route_a",
    defaultExecutionMode: parseExecutionModeEnv(process.env.ARK_EXECUTION_MODE),
    defaultAdaptiveThinking: parseBoolEnv(process.env.ARK_ADAPTIVE_THINKING, true),
    defaultLlmPolish: parseBoolEnv(process.env.ARK_LLM_POLISH, true),
    defaultDataModel: process.env.ARK_MODEL_DATA?.trim() || defaultModel,
    defaultModels: {
      intent: process.env.ARK_MODEL_INTENT?.trim() || defaultModel,
      widgets: process.env.ARK_MODEL_WIDGETS?.trim() || defaultModel,
      layout: process.env.ARK_MODEL_LAYOUT?.trim() || defaultModel,
    },
    defaultThinking: {
      intent: { thinkingMode: intentThinking },
      widgets: {
        thinkingMode: widgetsThinking,
        reasoningEffort: parseEffortEnv(process.env.ARK_REASONING_EFFORT_WIDGETS, "minimal"),
      },
      layout: {
        thinkingMode: layoutThinking,
        reasoningEffort: parseEffortEnv(process.env.ARK_REASONING_EFFORT_LAYOUT, "minimal"),
      },
    },
    presets: DOUBAO_SEED_PRESETS,
    connectors: {
      amapConfigured: Boolean(process.env.AMAP_WEB_KEY?.trim()),
      dianpingConfigured: Boolean(process.env.DIANPING_PROXY_URL?.trim()),
      zeroKeyApis: [
        "Open-Meteo 实时天气",
        "OSM Nominatim 真实 POI",
        "OSRM 真实道路导航",
        "Open Exchange Rates 实时汇率",
        "百度全网实景图搜 / Wikimedia (免 Key)",
        "火山方舟原生 Web Search / 维基百科",
      ],
    },
  };
}

/**
 * Adaptive speed policy (v0.2.1):
 * - ALL quadrants default to `thinkingMode: "disabled"` on first pass to hit <8-12s latency
 *   (Q2 automatically escalates to `minimal` thinking ONLY if integrity validation fails!).
 * - Never silently swaps model families (removed doubao-seed-2-1-lite completely).
 */
export function resolveAdaptiveStageConfig(
  _quadrant: QuadrantId,
  stage: "widgets" | "layout" | "merged" | "data" | "polish",
  baseCfg: StageModelConfig,
  adaptive: boolean,
  dataModelOverride?: string,
  forceDataModel?: boolean,
): StageModelConfig {
  if (stage === "data" || stage === "polish") {
    return {
      ...baseCfg,
      model: forceDataModel && dataModelOverride ? dataModelOverride : baseCfg.model,
      thinkingMode: "disabled",
      reasoningEffort: undefined,
    };
  }

  if (!adaptive) return baseCfg;

  // All quadrants stay fast (`disabled`) on first pass; Q2 escalates to `minimal` only on integrity error
  return {
    ...baseCfg,
    thinkingMode: "disabled",
    reasoningEffort: undefined,
  };
}

function buildStageConfigs(
  req: PipelineRunRequestInput,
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

/**
 * WidgetId-aware grounded fallback synthesizer:
 * Guarantees EVERY widget in `widgetPlan.widgets` gets a valid, schema-compliant payload
 * populated with `sharedFactAnchor` facts (including real city weather!), `intent` five-questions,
 * and `webImages` — preventing empty cards or mismatched mock widget IDs if LLM Data Track ever fails.
 */
export function synthesizeGroundedFallbackDataTrack(
  prompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  sharedFactAnchor?: SharedFactAnchor,
  webImages: WebImageResult[] = [],
  imageQuery?: string,
): DataTrackPayload {
  const initialState = widgetPlan.stateModel.map((s) => {
    let valueJson = JSON.stringify(s.defaultValue);
    if (s.valueType === "number") {
      const n = Number(s.defaultValue);
      valueJson = Number.isFinite(n) ? String(n) : "1";
    } else if (s.valueType === "boolean") {
      valueJson = s.defaultValue === "false" ? "false" : "true";
    } else if (s.valueType === "string_array") {
      valueJson = s.defaultValue.trim().startsWith("[") ? s.defaultValue : "[]";
    }
    return { key: s.key, valueJson };
  });

  const facts = sharedFactAnchor?.canonicalFacts ?? [];
  const verdict =
    sharedFactAnchor?.coreVerdict ||
    intent.fiveQuestions.coreProblem ||
    intent.userGoal;
  const weatherFact = facts.find((f) =>
    /weather|temp|气温|天气|降水|带伞/i.test(`${f.key} ${f.label}`),
  );
  const allFactPairs =
    facts.length > 0
      ? facts.map((f) => ({
          label: f.label,
          value: f.value,
          hint: f.source === "live_api" ? "实时实测" : "共享基线",
        }))
      : intent.entities.map((e) => ({ label: e.label, value: e.value }));

  const widgetData = widgetPlan.widgets.map((w) => {
    const stateKey = w.writesState[0] ?? w.readsState[0] ?? widgetPlan.stateModel[0]?.key ?? "mode";
    const stateDef = widgetPlan.stateModel.find((s) => s.key === stateKey);
    let payload: Record<string, unknown>;

    switch (w.componentType) {
      case "header_summary":
        payload = {
          title: intent.taskTitle,
          subtitle: verdict,
          tags: [
            intent.taskDomain,
            sharedFactAnchor?.asOfDate ?? "实时基线",
            ...intent.entities.slice(0, 2).map((e) => e.value),
          ].filter(Boolean),
        };
        break;
      case "alert_callout":
        payload = {
          severity: /雨|风险|预警|雾|提醒|注意/.test(
            `${verdict} ${weatherFact?.value ?? ""}`,
          )
            ? "warning"
            : "info",
          title: w.title,
          message: weatherFact
            ? `${verdict}（${weatherFact.label}：${weatherFact.value}）`
            : verdict,
        };
        break;
      case "kpi_metric_row": {
        const metrics = (facts.length > 0 ? facts.slice(0, 4) : intent.entities.slice(0, 4)).map(
          (item, idx) => {
            const label = "label" in item ? item.label : w.title;
            const value = "value" in item ? item.value : "";
            return {
              label,
              value: String(value).slice(0, 24),
              delta:
                "source" in item && item.source === "live_api"
                  ? "实时 API"
                  : idx === 0
                    ? "核心锚点"
                    : "已同步",
              tone:
                idx === 0
                  ? "accent"
                  : /带伞|雨|风险|预警/.test(`${label}${value}`)
                    ? "warning"
                    : "neutral",
            };
          },
        );
        payload = {
          metrics:
            metrics.length > 0
              ? metrics
              : [{ label: intent.taskDomain, value: intent.taskTitle, tone: "accent" }],
        };
        break;
      }
      case "key_value_details":
        payload = {
          pairs:
            allFactPairs.length > 0
              ? allFactPairs
              : [{ label: "核心结论", value: verdict }],
        };
        break;
      case "markdown_brief":
        payload = {
          heading: w.title,
          bullets: [
            verdict,
            ...facts.slice(0, 4).map((f) => `${f.label}：${f.value}`),
            ...intent.fiveQuestions.nextActions.slice(0, 2),
          ].slice(0, 6),
          conclusion: sharedFactAnchor
            ? `基于 ${sharedFactAnchor.asOfDate} 共享事实基线自动兜底补全`
            : `基于 ${intent.taskTitle} 意图分析整理`,
        };
        break;
      case "timeline_schedule":
        payload = {
          items: intent.fiveQuestions.nextActions.map((act, idx) => ({
            time: `0${Math.min(9, 8 + idx)}:30`,
            title: act,
            location: intent.entities[0]?.value || intent.taskDomain,
            duration: "1~2h",
            note: facts[idx] ? `${facts[idx].label}：${facts[idx].value}` : verdict,
          })),
        };
        break;
      case "checklist_panel":
        payload = {
          stateKey,
          items: [
            ...intent.fiveQuestions.nextActions,
            ...facts.slice(0, 2).map((f) => `核对 ${f.label}：${f.value}`),
          ]
            .slice(0, 5)
            .map((label, idx) => ({
              id: `chk_${idx + 1}`,
              label,
              checked: false,
            })),
        };
        break;
      case "comparison_table":
        payload = {
          columns: ["核对维度", "当前口径", "来源"],
          rows: allFactPairs.slice(0, 6).map((p) => ({
            dimension: p.label,
            values: [p.value, "hint" in p && p.hint ? p.hint : "基线"],
          })),
        };
        break;
      case "item_card_grid":
        payload = {
          items: allFactPairs.slice(0, 4).map((p) => ({
            title: p.label,
            subtitle: p.value,
            badge: "hint" in p && p.hint ? p.hint : intent.taskDomain,
          })),
        };
        break;
      case "disclosure_sheet":
        payload = {
          summary: verdict,
          triggerLabel: w.title,
          groups: [
            {
              title: "核心事实与天气/口径明细",
              defaultOpen: true,
              details: allFactPairs.slice(0, 6).map((p) => ({
                label: p.label,
                value: p.value,
              })),
            },
          ],
        };
        break;
      case "media_gallery":
        payload = {
          aspectRatio: "4:3",
          searchQuery: imageQuery ?? intent.taskTitle,
          items:
            webImages.length > 0
              ? webImages.slice(0, 4).map((im) => ({
                  id: im.id,
                  title: im.title,
                  subtitle: im.caption ?? intent.taskTitle,
                  imageUrl: im.imageUrl,
                  sourceLabel: im.sourceLabel,
                }))
              : [{ id: "m_1", title: intent.taskTitle, subtitle: verdict }],
        };
        break;
      case "segmented_toggle":
        payload = {
          stateKey,
          options: [
            { value: stateDef?.defaultValue || "opt_a", label: stateDef?.defaultValue || "标准" },
            { value: "opt_b", label: "紧凑" },
          ],
        };
        break;
      case "tab_switcher":
        payload = {
          stateKey,
          tabs: [
            { id: stateDef?.defaultValue || "tab_1", label: "核心方案" },
            { id: "tab_2", label: "备选明细" },
          ],
        };
        break;
      case "parameter_slider":
        payload = {
          sliders: (w.writesState.length > 0 ? w.writesState : [stateKey]).map((k) => {
            const st = widgetPlan.stateModel.find((s) => s.key === k);
            const defNum = Number(st?.defaultValue);
            const val = Number.isFinite(defNum) ? defNum : 50;
            return {
              key: k,
              label: st?.label ?? w.title,
              min: Math.max(0, Math.round(val * 0.5)),
              max: Math.max(10, Math.round(val * 2)),
              step: Math.max(1, Math.round(val * 0.1) || 1),
            };
          }),
        };
        break;
      case "stepper_toggle_group":
        payload = {
          toggles: (w.writesState.length > 0 ? w.writesState : [stateKey]).map((k) => {
            const st = widgetPlan.stateModel.find((s) => s.key === k);
            return { key: k, label: st?.label ?? w.title, desc: st?.description ?? "" };
          }),
        };
        break;
      case "filter_bar":
        payload = {
          facets: [
            {
              key: stateKey,
              label: stateDef?.label ?? w.title,
              options: [
                { value: "all", label: "全部" },
                { value: stateDef?.defaultValue || "focus", label: "重点" },
              ],
            },
          ],
        };
        break;
      case "action_bar":
        payload = {
          note: verdict.slice(0, 60),
          copyLabel: "复制要点",
          copyText: `${intent.taskTitle}\n${verdict}\n${allFactPairs
            .map((p) => `- ${p.label}: ${p.value}`)
            .join("\n")}`,
        };
        break;
      case "gauge_activity_ring":
        payload = {
          centerLabel: w.title,
          centerValue: "100%",
          rings: [{ label: "基线覆盖", value: 100, max: 100, displayValue: `${facts.length} 项`, tone: "accent" }],
        };
        break;
      case "step_progress":
        payload = {
          steps: intent.fiveQuestions.nextActions.slice(0, 4).map((act, idx) => ({
            id: `st_${idx + 1}`,
            title: act,
            status: idx === 0 ? "active" : "pending",
          })),
        };
        break;
      default:
        payload = {
          title: w.title,
          subtitle: verdict,
          pairs: allFactPairs.slice(0, 4),
          prompt,
        };
        break;
    }

    return { widgetId: w.id, payloadJson: JSON.stringify(payload) };
  });

  const track: DataTrackPayload = {
    engine: "static_json",
    computeProfile: "none",
    initialState,
    widgetData,
    computeScript: "",
    pythonScript: "",
    pythonOutputNote: "",
  };

  return hydrateMediaGalleriesWithWebImages(
    widgetPlan,
    track,
    webImages,
    imageQuery,
  );
}

export interface OrchestratorOptions {
  fetchImpl?: typeof fetch;
  mockDelayMs?: number;
  apiKey?: string;
  connectorCredentials?: ConnectorCredentials;
  /** When true (used by streaming endpoint), launches right-track Web Search in parallel with Hop 2 and emits fact_patch_* after pipeline_complete */
  streamWebFactCheck?: boolean;
}

export async function runPipelineStream(
  req: PipelineRunRequestInput,
  onEvent: (event: PipelineStreamEvent) => void,
  options: OrchestratorOptions = {},
): Promise<UiBlueprint> {
  const pipelineStartedAt = Date.now();
  const serverCfg = resolveServerArkConfig();
  const hasKey = Boolean((options.apiKey ?? process.env.ARK_API_KEY)?.trim());

  const providerMode = req.provider ?? "auto";
  const startFrom = req.startFrom ?? "intent";
  const hardwareScenario: HardwareScenarioId = req.hardwareScenario ?? "default";

  let provider: ResolvedProvider;
  if (providerMode === "ark") {
    if (!hasKey) {
      throw new ArkApiError(
        "当前选择了「火山方舟 Ark」模式，但尚未配置 ARK_API_KEY。请在右上角「模型配置」中直接粘贴 API Key（仅存本机浏览器），或在项目根目录 .env.local 中添加后重启服务。",
        401,
        "MISSING_ARK_API_KEY",
      );
    }
    provider = "ark";
  } else if (providerMode === "mock") {
    provider = "mock";
  } else {
    provider = hasKey ? "ark" : "mock";
  }

  const fusionRoute: FusionRoute =
    req.fusionRoute ?? serverCfg.defaultFusionRoute ?? "route_a";
  const executionMode: ExecutionMode =
    req.executionMode ?? serverCfg.defaultExecutionMode;
  const adaptiveThinking: boolean =
    req.adaptiveThinking ?? serverCfg.defaultAdaptiveThinking;
  const llmPolish: boolean =
    req.llmPolish ?? serverCfg.defaultLlmPolish;
  const stageConfigs = buildStageConfigs(req, serverCfg);
  const mockDelay = options.mockDelayMs ?? 160;

  const telemetryMap = {} as Record<StageName, StageTelemetry>;
  const reasoningMap: Partial<Record<StageName, string>> = {};
  const promptsMap = {} as Record<StageName, PromptPair>;
  let llmHops = 0;

  let intent!: IntentResult;
  let widgetPlan!: WidgetPlanResult;
  let layoutPlan!: LayoutPlanResult;
  let integrity!: IntegrityReport;
  let dataTrack!: DataTrackPayload;
  let polish!: ThemePolish;
  let customSlot: CustomSlotPayload | undefined;
  let prunedP3Widgets: PrunedWidgetNotice[] = [];
  let dataTrackTelemetry: StageTelemetry | undefined;
  let polishTelemetry: StageTelemetry | undefined;
  let customSlotTelemetry: StageTelemetry | undefined;
  const sharedFactAnchor = req.sharedFactAnchor
    ? SharedFactAnchorSchema.parse(req.sharedFactAnchor)
    : undefined;
  let liveDataSources: LiveDataSourceTrace[] =
    sharedFactAnchor?.liveDataSources ? [...sharedFactAnchor.liveDataSources] : [];
  let groundedWebImages: WebImageResult[] =
    sharedFactAnchor?.webImages ? [...sharedFactAnchor.webImages] : [];
  let groundedImageQuery: string | undefined;
  let assemblyLatencyMs = 0;

  const shouldRunParallelWebFactCheck =
    Boolean(options.streamWebFactCheck) &&
    req.enableWebFactCheck !== false &&
    provider === "ark" &&
    !options.fetchImpl;
  let webEvidencePromise: Promise<LayoutWebEvidence> | null = null;
  let webFactQueries: string[] = [];

  const startParallelWebEvidence = (
    currentIntent: IntentResult,
    wp: WidgetPlanResult,
    lp: LayoutPlanResult,
  ) => {
    if (!shouldRunParallelWebFactCheck || webEvidencePromise) return;
    const plan = extractLayoutFactQueries(req.prompt, currentIntent, wp, lp);
    webFactQueries = plan.queries;
    if (plan.targetWidgetIds.length === 0) return;
    webEvidencePromise = collectLayoutWebEvidence({
      prompt: req.prompt,
      intent: currentIntent,
      widgetPlan: wp,
      layoutPlan: lp,
      baseUrl: serverCfg.baseUrl,
      apiKey: options.apiKey,
      fetchImpl: options.fetchImpl,
    }).catch((err) => ({
      ok: false,
      asOfDate: plan.asOfDate,
      queries: plan.queries,
      targetWidgetIds: plan.targetWidgetIds,
      layoutContextSummary: plan.layoutContextSummary,
      providerLabel: "联网检索暂不可用",
      evidenceText: "",
      citations: [],
      latencyMs: 0,
      errorMessage: err instanceof Error ? err.message : String(err),
    }));
  };

  const fetchSharedGrounding = async (
    currentIntent: IntentResult,
    wp: WidgetPlanResult,
  ): Promise<string> => {
    const needs = detectGroundingNeeds(req.prompt, currentIntent, wp);
    if (sharedFactAnchor && (sharedFactAnchor.liveGroundingSnippet || sharedFactAnchor.liveDataSources.length > 0)) {
      liveDataSources = [...sharedFactAnchor.liveDataSources];
      groundedWebImages = [...sharedFactAnchor.webImages];
      const coveredWeatherQueries = new Set(
        liveDataSources
          .filter((t) => t.kind === "weather" && t.ok)
          .flatMap((t) => t.query.split(/[、,，/]+/).map((s) => s.trim())),
      );
      const missingCities = needs.needsWeather
        ? needs.cities.filter((c) => !coveredWeatherQueries.has(c))
        : [];
      if (missingCities.length === 0 || provider !== "ark" || options.fetchImpl) {
        return sharedFactAnchor.liveGroundingSnippet;
      }
      // Shared anchor missed one or more cities -> backfill only the missing cities cleanly
      const weatherBackfill = await gatherLiveGrounding(
        req.prompt,
        currentIntent,
        wp,
        {
          credentials: options.connectorCredentials,
          arkApiKey: options.apiKey,
          arkBaseUrl: serverCfg.baseUrl,
          onlyCities: missingCities,
          timeoutMs: 3200,
        },
      );
      const okWeathers = weatherBackfill.traces.filter(
        (t) => t.kind === "weather" && t.ok,
      );
      if (okWeathers.length > 0) {
        liveDataSources = [...okWeathers, ...liveDataSources];
        return `${sharedFactAnchor.liveGroundingSnippet}\n${weatherBackfill.promptSnippet}`;
      }
      return sharedFactAnchor.liveGroundingSnippet;
    }
    if (provider !== "ark" || options.fetchImpl) {
      return "";
    }
    const grounding = await gatherLiveGrounding(
      req.prompt,
      currentIntent,
      wp,
      {
        credentials: options.connectorCredentials,
        arkApiKey: options.apiKey,
        arkBaseUrl: serverCfg.baseUrl,
        timeoutMs: 3500,
      },
    );
    liveDataSources = [...grounding.traces];
    groundedWebImages = grounding.webImages;
    groundedImageQuery = grounding.imageQuery;
    let snippet = grounding.promptSnippet;

    // Mainland-China-safe weather fallback via Ark native web_search for ANY city whose direct API failed
    const coveredWeatherCities = new Set(
      liveDataSources
        .filter((t) => t.kind === "weather" && t.ok)
        .map((t) => t.query.trim()),
    );
    const missingWeatherCities = needs.needsWeather
      ? needs.cities.filter((c) => !coveredWeatherCities.has(c))
      : [];
    if (missingWeatherCities.length > 0) {
      const wsStart = Date.now();
      const cityLabel = missingWeatherCities.join("、");
      try {
        const ws = await callArkResponsesWebSearch({
          input: `请联网分别查询「${cityLabel}」今日与未来3天的实时天气预报（每座城市分别给出气温区间、天气现象、降水概率、穿衣与带伞建议），每城 90 字以内条列输出具体数字。`,
          systemInstructions:
            "你是气象事实查询助手。请务必先联网检索最新天气预报，为每座目标城市分别输出真实气温与降水信息。",
          apiKey: options.apiKey,
          baseUrl: serverCfg.baseUrl,
          maxOutputTokens: Math.min(480, 240 * missingWeatherCities.length),
          timeoutMs: 8500,
        });
        if (ws.text.trim()) {
          const compact = ws.text
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, Math.min(480, 240 * missingWeatherCities.length));
          liveDataSources = [
            {
              kind: "weather",
              provider: "ark_web_search",
              providerLabel: "火山方舟联网气象兜底",
              query: cityLabel,
              latencyMs: Date.now() - wsStart,
              summary: compact.slice(0, 64),
              ok: true,
            },
            ...liveDataSources.filter(
              (t) => !(t.kind === "weather" && !t.ok),
            ),
          ];
          snippet = `${snippet}\n- 【实时气象 · 火山方舟联网气象兜底】城市=${cityLabel}：${compact}`;
        }
      } catch {
        // non-blocking
      }
    }

    // Single-hardware run: enrich local dining/venue ranking queries with real Ark web_search口碑榜 when no AMap/Dianping key
    const hasRichPlacesTrace = liveDataSources.some(
      (t) =>
        t.kind === "places" &&
        t.ok &&
        (t.provider === "amap" ||
          t.provider === "dianping_proxy" ||
          t.provider === "ark_web_search"),
    );
    if (needs.isLocalRanking && !hasRichPlacesTrace) {
      const wsStart = Date.now();
      const locStr = [needs.city, needs.district]
        .filter((s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx)
        .join("");
      const topic = `${locStr}${needs.placesKeyword ?? ""}` || req.prompt.slice(0, 28);
      try {
        const ws = await callArkResponsesWebSearch({
          input: `${topic}评分最高Top4，每行1家严格按「1. 店名｜评分｜人均｜招牌菜｜地址/营业提示」输出，220字内。`,
          systemInstructions:
            "你是本地生活与美食探店检索员。务必先用 web_search 查询点评/携程/高德真实口碑，直接按要求输出 4 行真实高分门店，严禁编造。",
          apiKey: options.apiKey,
          baseUrl: serverCfg.baseUrl,
          maxOutputTokens: 340,
          timeoutMs: 11_000,
        });
        if (ws.text.trim()) {
          const compact = ws.text.replace(/\s+/g, " ").trim().slice(0, 680);
          liveDataSources = [
            {
              kind: "places",
              provider: "ark_web_search",
              providerLabel: "火山方舟联网探店榜单",
              query: topic,
              latencyMs: Date.now() - wsStart,
              summary: compact.slice(0, 64),
              ok: true,
            },
            ...liveDataSources.filter((t) => !(t.kind === "places" && !t.ok)),
          ];
          snippet = `${snippet}\n- 【真实探店榜单 · 火山方舟联网检索】检索「${topic}」：${compact}`;
        }
      } catch {
        // non-blocking
      }
    }

    return snippet;
  };

  const fetchDataTrack = async (
    currentIntent: IntentResult,
    wp: WidgetPlanResult,
    groundingSnippet = "",
  ): Promise<{
    payload: DataTrackPayload;
    latencyMs: number;
    telemetry?: StageTelemetry;
  }> => {
    const start = Date.now();
    const quadrant = currentIntent.quadrantAssessment.quadrant;
    if (provider === "ark") {
      const dataCfg = resolveAdaptiveStageConfig(
        quadrant,
        "data",
        stageConfigs.widgets,
        adaptiveThinking,
        req.dataModel ?? serverCfg.defaultDataModel,
        Boolean(req.dataModel),
      );
      const parallelParts = ["Data"];
      if (fusionRoute === "route_b") parallelParts.push("Custom UI");
      if (llmPolish) parallelParts.push("Polish");
      onEvent({
        type: "assembly_start",
        provider: "ark",
        model:
          parallelParts.length > 1
            ? `${dataCfg.model} (${parallelParts.join(" + ")} 并行)`
            : dataCfg.model,
      });

      const requiredWidgetIds = wp.widgets.map((w) => w.id);
      const needsDynamicCompute = widgetPlanNeedsDynamicCompute(wp);
      const hasFormulaControl = wp.widgets.some((w) =>
        [
          "parameter_slider",
          "segmented_toggle",
          "stepper_toggle_group",
          "date_time_picker",
          "form_group",
          "filter_bar",
          "tab_switcher",
        ].includes(w.componentType),
      );

      const strictNativeDataSchema = NativeDataTrackPayloadSchema.superRefine(
        (val, ctx) => {
          const normalized = normalizeNativeDataTrack(val);
          const rawMap: Record<string, Record<string, unknown>> = {};
          for (const wid of requiredWidgetIds) {
            rawMap[wid] = {};
          }
          normalized.widgetData.forEach((entry, idx) => {
            try {
              const parsed = JSON.parse(entry.payloadJson) as unknown;
              if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                ctx.addIssue({
                  code: "custom",
                  path: ["widgetData", idx, "payload"],
                  message: `widgetId=${entry.widgetId} 的 payload 必须是合法 JSON 对象`,
                });
              } else {
                rawMap[entry.widgetId] = parsed as Record<string, unknown>;
              }
            } catch (e) {
              ctx.addIssue({
                code: "custom",
                path: ["widgetData", idx, "payload"],
                message: `widgetId=${entry.widgetId} 解析失败：${e instanceof Error ? e.message : String(e)}`,
              });
            }
          });

          if (needsDynamicCompute && !normalized.computeScript) {
            ctx.addIssue({
              code: "custom",
              path: ["computeScript"],
              message:
                "当前界面含交互控件，必须生成纯 JS 实时重算函数体 computeScript（接收 state, base, helpers 并 return { [widgetId]: payload }）",
            });
            return;
          }

          let effectiveMap = rawMap;
          if (normalized.computeScript) {
            const stateMap = parseStateMap(normalized.initialState);
            const check = verifyDynamicComputeScript(
              normalized.computeScript,
              stateMap,
              rawMap,
              wp.widgets,
            );
            if (!check.valid) {
              ctx.addIssue({
                code: "custom",
                path: ["computeScript"],
                message: check.error ?? "computeScript 沙箱校验未通过",
              });
              return;
            }
            const hasNativeTabbedData = Object.values(rawMap).some(
              (p) =>
                (p.days && typeof p.days === "object") ||
                (p.routes && typeof p.routes === "object") ||
                (p.views && typeof p.views === "object"),
            );
            if (
              hasFormulaControl &&
              !hasNativeTabbedData &&
              check.testedStateKeys.length > 0 &&
              !check.reactiveVerified
            ) {
              ctx.addIssue({
                code: "custom",
                path: ["computeScript"],
                message: `修改状态键 [${check.testedStateKeys.join(", ")}] 后展示控件数据未变化，请核对 computeScript 中的 state.<key> 与控件 key 完全一致`,
              });
              return;
            }
            const hydratedRun = executeDynamicCompute(
              normalized.computeScript,
              stateMap,
              rawMap,
            );
            if (hydratedRun.ok) {
              effectiveMap = hydratedRun.data;
            }
          }

          const missing = requiredWidgetIds.filter(
            (id) => !effectiveMap[id] || Object.keys(effectiveMap[id]).length === 0,
          );
          if (missing.length > 0) {
            ctx.addIssue({
              code: "custom",
              path: ["widgetData"],
              message: `以下 widgetId 在水合后仍为空对象，请补充初始数据或在 computeScript 中返回：${missing.join(", ")}`,
            });
          }
        },
      );

      try {
        const dtRes = await callArkStructured({
          schemaName: "aui_data_track",
          zodSchema: strictNativeDataSchema,
          preferJsonObject: true,
          compactSchemaHint: needsDynamicCompute
            ? DYNAMIC_DATA_TRACK_COMPACT_SCHEMA_HINT
            : DATA_TRACK_COMPACT_SCHEMA_HINT,
          prompt: buildDataTrackPrompt(
            req.prompt,
            currentIntent,
            wp,
            groundingSnippet,
            sharedFactAnchor,
          ),
          config: dataCfg,
          baseUrl: serverCfg.baseUrl,
          apiKey: options.apiKey,
          fetchImpl: options.fetchImpl,
        });
        let normalized = normalizeNativeDataTrack(dtRes.data);

        // Materialize initial hydrated widget payloads so SSR/JSON export always has 100% populated widgets
        if (normalized.computeScript) {
          const baseMap: Record<string, Record<string, unknown>> = {};
          for (const wid of requiredWidgetIds) baseMap[wid] = {};
          Object.assign(baseMap, parseWidgetDataMap(normalized.widgetData));
          const hydratedRun = executeDynamicCompute(
            normalized.computeScript,
            parseStateMap(normalized.initialState),
            baseMap,
          );
          if (hydratedRun.ok) {
            normalized.widgetData = requiredWidgetIds.map((wid) => ({
              widgetId: wid,
              payloadJson: JSON.stringify(hydratedRun.data[wid] ?? {}),
            }));
          }
        }

        // Hydrate every media_gallery item by its own title with verified Web Search images (and strip hallucinated URLs)
        const hasMediaGallery = wp.widgets.some(
          (w) => w.componentType === "media_gallery",
        );
        if (hasMediaGallery) {
          if (!options.fetchImpl) {
            normalized = await hydrateMediaGalleriesPerItemAsync(wp, normalized, {
              fallbackImages: groundedWebImages,
              contextHint:
                [
                  detectTargetCity(req.prompt, currentIntent),
                  extractDistrictOrLandmark(req.prompt),
                ]
                  .filter((s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx)
                  .join(" ") || undefined,
              searchQuery: groundedImageQuery,
              timeoutMs: 2200,
            });
          } else if (groundedWebImages.length > 0) {
            normalized = hydrateMediaGalleriesWithWebImages(
              wp,
              normalized,
              groundedWebImages,
              groundedImageQuery,
            );
          }
        }

        return {
          payload: normalized,
          latencyMs: dtRes.telemetry.latencyMs,
          telemetry: {
            ...dtRes.telemetry,
            model: normalized.computeScript
              ? `${dtRes.telemetry.model} (dynamic_js ✓)`
              : dtRes.telemetry.model,
          },
        };
      } catch (err) {
        const code = err instanceof ArkApiError ? err.code : "DATA_TRACK_ERROR";
        const errMsg = err instanceof Error ? err.message : String(err);
        console.warn(
          `[AUI][data-track][hw=${hardwareScenario}] primary attempt failed (${code}): ${errMsg.slice(0, 220)}`,
        );

        // Tier-2 Graceful Rescue: if dynamic computeScript validation failed, rescue with a clean static_json LLM call
        // so we preserve 100% of real weather/grounded task data instead of dropping to empty mock!
        if (needsDynamicCompute && code === "ARK_SCHEMA_VALIDATION_FAILED") {
          try {
            const staticRescueSchema = NativeDataTrackPayloadSchema.superRefine(
              (val, ctx) => {
                const norm = normalizeNativeDataTrack(val);
                const present = new Set(norm.widgetData.map((d) => d.widgetId));
                const missing = requiredWidgetIds.filter((id) => !present.has(id));
                if (missing.length > 0) {
                  ctx.addIssue({
                    code: "custom",
                    path: ["widgetData"],
                    message: `请补齐控件数据：${missing.join(", ")}`,
                  });
                }
              },
            );
            const staticBasePrompt = buildDataTrackPrompt(
              req.prompt,
              currentIntent,
              {
                ...wp,
                stateModel: [],
                dataContract: { ...wp.dataContract, computeEngine: "none" },
              },
              groundingSnippet,
              sharedFactAnchor,
            );
            const rescueRes = await callArkStructured({
              schemaName: "aui_data_track_static_rescue",
              zodSchema: staticRescueSchema,
              preferJsonObject: true,
              compactSchemaHint: DATA_TRACK_COMPACT_SCHEMA_HINT,
              prompt: {
                system: staticBasePrompt.system,
                user: `${staticBasePrompt.user}\n\n注意：本次请输出纯静态完整数据（computeScript 留空 ""），务必保留全部实时天气、价格与事实基线数据。`,
              },
              config: { ...dataCfg, temperature: 0.15 },
              baseUrl: serverCfg.baseUrl,
              apiKey: options.apiKey,
              fetchImpl: options.fetchImpl,
            });
            let rescued = normalizeNativeDataTrack(rescueRes.data);
            rescued = { ...rescued, engine: "static_json", computeProfile: "none", computeScript: "" };
            if (wp.widgets.some((w) => w.componentType === "media_gallery")) {
              rescued = !options.fetchImpl
                ? await hydrateMediaGalleriesPerItemAsync(wp, rescued, {
                    fallbackImages: groundedWebImages,
                    contextHint:
                [
                  detectTargetCity(req.prompt, currentIntent),
                  extractDistrictOrLandmark(req.prompt),
                ]
                  .filter((s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx)
                  .join(" ") || undefined,
                    searchQuery: groundedImageQuery,
                    timeoutMs: 2200,
                  })
                : hydrateMediaGalleriesWithWebImages(
                    wp,
                    rescued,
                    groundedWebImages,
                    groundedImageQuery,
                  );
            }
            const elapsed = Math.max(1, Date.now() - start);
            return {
              payload: rescued,
              latencyMs: elapsed,
              telemetry: {
                ...rescueRes.telemetry,
                latencyMs: elapsed,
                repairedByRetry: true,
                model: `${rescueRes.telemetry.model} (static rescue ✓)`,
              },
            };
          } catch (rescueErr) {
            console.warn(
              `[AUI][data-track][hw=${hardwareScenario}] static rescue also failed: ${
                rescueErr instanceof Error ? rescueErr.message.slice(0, 160) : String(rescueErr)
              }`,
            );
          }
        }

        const elapsed = Math.max(1, Date.now() - start);
        const groundedFallback = synthesizeGroundedFallbackDataTrack(
          req.prompt,
          currentIntent,
          wp,
          sharedFactAnchor,
          groundedWebImages,
          groundedImageQuery,
        );
        return {
          payload: groundedFallback,
          latencyMs: elapsed,
          telemetry: {
            provider: "mock",
            model: `${dataCfg.model} (grounded fallback: ${code})`,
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
      payload: resolveMockDataTrack(req.prompt, hardwareScenario, wp),
      latencyMs: Math.max(1, Date.now() - start),
    };
  };

  const runPolishPass = async (
    currentIntent: IntentResult,
    wp: WidgetPlanResult,
    lp: LayoutPlanResult,
    currentIntegrity: IntegrityReport,
  ): Promise<{ polish: ThemePolish; telemetry?: StageTelemetry }> => {
    if (provider !== "ark" || !llmPolish) {
      return {
        polish: runDeterministicPolish(currentIntent, wp, lp, currentIntegrity),
        telemetry: {
          provider: "mock",
          model: "deterministic-polish",
          thinkingMode: "disabled",
          latencyMs: 1,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
        },
      };
    }

    const polishCfg = resolveAdaptiveStageConfig(
      currentIntent.quadrantAssessment.quadrant,
      "polish",
      stageConfigs.widgets,
      adaptiveThinking,
      req.dataModel ?? serverCfg.defaultDataModel,
      Boolean(req.dataModel),
    );
    try {
      const polishRes = await callArkStructured({
        schemaName: "aui_theme_polish",
        zodSchema: ThemePolishSchema,
        prompt: buildPolishPrompt(currentIntent, lp, currentIntegrity, wp),
        config: { ...polishCfg, temperature: 0.2 },
        preferJsonObject: true,
        compactSchemaHint: POLISH_COMPACT_SCHEMA_HINT,
        baseUrl: serverCfg.baseUrl,
        apiKey: options.apiKey,
        fetchImpl: options.fetchImpl,
      });
      return {
        polish: polishRes.data,
        telemetry: {
          ...polishRes.telemetry,
          model: `${polishRes.telemetry.model} (LLM Polish)`,
        },
      };
    } catch {
      return {
        polish: runDeterministicPolish(currentIntent, wp, lp, currentIntegrity),
        telemetry: {
          provider: "mock",
          model: `${polishCfg.model} (deterministic fallback)`,
          thinkingMode: "disabled",
          latencyMs: 1,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
        },
      };
    }
  };

  const runCustomSlotAgent = async (
    currentIntent: IntentResult,
    wp: WidgetPlanResult,
    lp?: LayoutPlanResult,
    groundingSnippet = "",
  ): Promise<{
    slot?: CustomSlotPayload;
    telemetry?: StageTelemetry;
  }> => {
    if (fusionRoute !== "route_b") {
      return {};
    }

    if (provider !== "ark") {
      const start = Date.now();
      const slot = resolveMockCustomSlot(req.prompt, currentIntent, wp);
      return {
        slot,
        telemetry: {
          provider: "mock",
          model: "route-b-custom-slot (模拟定制代码)",
          thinkingMode: "disabled",
          latencyMs: Math.max(1, Date.now() - start),
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
        },
      };
    }

    const slotCfg = resolveAdaptiveStageConfig(
      currentIntent.quadrantAssessment.quadrant,
      "data",
      stageConfigs.widgets,
      adaptiveThinking,
      req.dataModel ?? serverCfg.defaultDataModel,
      Boolean(req.dataModel),
    );

    const guardedSlotSchema = CustomSlotPayloadSchema.transform((val) =>
      sanitizeLlmCustomSlotPayload(val),
    ).superRefine((val, ctx) => {
      const check = validateCustomSlotCode(val);
      if (!check.valid) {
        ctx.addIssue({
          code: "custom",
          path: ["js"],
          message: `安全守卫/语法校验未通过：${check.error}`,
        });
      }
      if (!/__AUI_RENDER__\s*=/.test(val.js)) {
        ctx.addIssue({
          code: "custom",
          path: ["js"],
          message: "js 必须定义 window.__AUI_RENDER__ = function(ctx) { ... } 以响应宿主数据与状态更新",
        });
      }
    });

    const basePrompt = buildCustomSlotPrompt(req.prompt, currentIntent, wp, {
      layoutPlan: lp,
      liveGroundingSnippet: groundingSnippet,
      sharedFactAnchor,
    });

    const started = Date.now();
    try {
      const slotRes = await callArkStructured({
        schemaName: "aui_route_b_custom_slot",
        zodSchema: guardedSlotSchema,
        prompt: basePrompt,
        config: { ...slotCfg, temperature: 0.3 },
        preferJsonObject: true,
        compactSchemaHint: CUSTOM_SLOT_COMPACT_SCHEMA_HINT,
        maxTokens: 6144,
        timeoutMs: 55_000,
        baseUrl: serverCfg.baseUrl,
        apiKey: options.apiKey,
        fetchImpl: options.fetchImpl,
      });
      return {
        slot: slotRes.data,
        telemetry: {
          ...slotRes.telemetry,
          model: `${slotRes.telemetry.model} (Route B Custom UI ✓)`,
        },
      };
    } catch (firstErr) {
      const firstReason =
        firstErr instanceof ArkApiError
          ? `${firstErr.code}: ${firstErr.message}`
          : firstErr instanceof Error
            ? firstErr.message
            : String(firstErr);

      // Do not burn a second call on auth/key errors
      const isAuthFailure =
        firstErr instanceof ArkApiError &&
        (firstErr.code === "MISSING_ARK_API_KEY" ||
          firstErr.status === 401 ||
          firstErr.status === 403);

      if (!isAuthFailure) {
        try {
          const compactRetryPrompt = {
            system: basePrompt.system,
            user: `${basePrompt.user}

---
【精简重试指令】上一次生成未成功（原因：${firstReason.slice(0, 180)}）。
请务必输出更紧凑、零语法错误、100% 合法 JSON 的精简高质感版本：
1. HTML ≤ 30 行（含 1 个清晰 SVG 仪表/环形/标尺 + 右侧主指标 + 2~3 个快捷按钮），严禁 <style>/<script>/外链 URL；
2. CSS ≤ 40 行，仅用 --aui-* 主题变量；
3. JS ≤ 45 行，必须定义 window.__AUI_RENDER__ = function(ctx) { ... }，优先用 ctx.helpers.allMetrics() / ctx.helpers.optionsFor(key) 防空值，禁用 ES6 复杂嵌套模板字符串。`,
          };
          const retryRes = await callArkStructured({
            schemaName: "aui_route_b_custom_slot_retry",
            zodSchema: guardedSlotSchema,
            prompt: compactRetryPrompt,
            config: { ...slotCfg, temperature: 0.15 },
            preferJsonObject: true,
            compactSchemaHint: CUSTOM_SLOT_COMPACT_SCHEMA_HINT,
            maxTokens: 4096,
            timeoutMs: 45_000,
            baseUrl: serverCfg.baseUrl,
            apiKey: options.apiKey,
            fetchImpl: options.fetchImpl,
          });
          return {
            slot: retryRes.data,
            telemetry: {
              ...retryRes.telemetry,
              latencyMs: Math.max(1, Date.now() - started),
              repairedByRetry: true,
              model: `${retryRes.telemetry.model} (Route B Custom UI ✓ · 精简重试恢复)`,
            },
          };
        } catch (secondErr) {
          const secondReason =
            secondErr instanceof ArkApiError
              ? `${secondErr.code}: ${secondErr.message}`
              : secondErr instanceof Error
                ? secondErr.message
                : String(secondErr);
          return {
            slot: resolveMockCustomSlot(req.prompt, currentIntent, wp),
            telemetry: {
              provider: "mock",
              model: `${slotCfg.model} (Route B fallback: ${secondReason.slice(0, 96)})`,
              thinkingMode: "disabled",
              latencyMs: Math.max(1, Date.now() - started),
              promptTokens: 0,
              completionTokens: 0,
              totalTokens: 0,
            },
          };
        }
      }

      return {
        slot: resolveMockCustomSlot(req.prompt, currentIntent, wp),
        telemetry: {
          provider: "mock",
          model: `${slotCfg.model} (Route B fallback: ${firstReason.slice(0, 96)})`,
          thinkingMode: "disabled",
          latencyMs: Math.max(1, Date.now() - started),
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
        },
      };
    }
  };

  const useTurbo2Hop =
    executionMode === "turbo_2hop" &&
    startFrom === "intent" &&
    !req.overrideIntent &&
    !req.overrideWidgetPlan;

  if (useTurbo2Hop) {
    // Hop 1: Ultra-compact Wire JSON call hydrated deterministically into intent + widgetPlan + layoutPlan
    const turboPrompt = buildTurboPlanPrompt(
      req.prompt,
      hardwareScenario,
      sharedFactAnchor,
    );
    const turboCfg: StageModelConfig = {
      ...stageConfigs.widgets,
      thinkingMode: adaptiveThinking ? "disabled" : stageConfigs.widgets.thinkingMode,
      reasoningEffort: adaptiveThinking ? undefined : stageConfigs.widgets.reasoningEffort,
    };

    llmHops += 1;
    onEvent({ type: "stage_start", stage: "intent", provider, model: turboCfg.model });
    onEvent({ type: "stage_start", stage: "widgets", provider, model: turboCfg.model });
    onEvent({ type: "stage_start", stage: "layout", provider, model: turboCfg.model });

    if (provider === "ark") {
      let turboRes = await callArkStructured({
        schemaName: "aui_turbo_wire",
        zodSchema: TurboWireSchema,
        prompt: turboPrompt,
        config: turboCfg,
        preferJsonObject: true,
        compactSchemaHint: TURBO_WIRE_COMPACT_SCHEMA_HINT,
        baseUrl: serverCfg.baseUrl,
        apiKey: options.apiKey,
        fetchImpl: options.fetchImpl,
      });
      let hydrated = hydrateTurboWire(turboRes.data, hardwareScenario, req.prompt);
      let pruned = pruneP3WidgetsBeforeDownstream(
        hydrated.intent,
        hydrated.widgetPlan,
        hydrated.layoutPlan,
      );
      intent = hydrated.intent;
      widgetPlan = pruned.widgetPlan;
      layoutPlan = pruned.layoutPlan;
      prunedP3Widgets = pruned.prunedWidgets;
      integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan, {
        prunedP3Count: prunedP3Widgets.length,
      });

      // Self-healing: escalate to minimal thinking ONLY if hard integrity errors occurred
      if (!integrity.valid && adaptiveThinking) {
        llmHops += 1;
        const prevTel = turboRes.telemetry;
        const errSummary = integrity.errors.map((e) => e.message).join("; ");
        turboRes = await callArkStructured({
          schemaName: "aui_turbo_wire",
          zodSchema: TurboWireSchema,
          prompt: {
            system: turboPrompt.system,
            user: `${turboPrompt.user}\n\n上次输出存在校验错误，请修复后重新输出：${errSummary}`,
          },
          config: {
            ...turboCfg,
            thinkingMode: "enabled",
            reasoningEffort: "minimal",
          },
          preferJsonObject: true,
          compactSchemaHint: TURBO_WIRE_COMPACT_SCHEMA_HINT,
          baseUrl: serverCfg.baseUrl,
          apiKey: options.apiKey,
          fetchImpl: options.fetchImpl,
        });
        turboRes = {
          ...turboRes,
          telemetry: {
            ...turboRes.telemetry,
            latencyMs: prevTel.latencyMs + turboRes.telemetry.latencyMs,
            promptTokens: prevTel.promptTokens + turboRes.telemetry.promptTokens,
            completionTokens: prevTel.completionTokens + turboRes.telemetry.completionTokens,
            totalTokens: prevTel.totalTokens + turboRes.telemetry.totalTokens,
            repairedByRetry: true,
          },
        };
        hydrated = hydrateTurboWire(turboRes.data, hardwareScenario, req.prompt);
        pruned = pruneP3WidgetsBeforeDownstream(
          hydrated.intent,
          hydrated.widgetPlan,
          hydrated.layoutPlan,
        );
        intent = hydrated.intent;
        widgetPlan = pruned.widgetPlan;
        layoutPlan = pruned.layoutPlan;
        prunedP3Widgets = pruned.prunedWidgets;
        integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan, {
          prunedP3Count: prunedP3Widgets.length,
        });
      }

      telemetryMap.intent = {
        ...turboRes.telemetry,
        model: `${turboRes.telemetry.model} (turbo wire 1+2+3)`,
      };
      telemetryMap.widgets = {
        ...turboRes.telemetry,
        model: `${turboRes.telemetry.model} (同跳输出)`,
        latencyMs: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
      };
      telemetryMap.layout = {
        ...turboRes.telemetry,
        model: `${turboRes.telemetry.model} (同跳输出)`,
        latencyMs: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
      };
      if (turboRes.reasoningContent) {
        reasoningMap.intent = turboRes.reasoningContent;
      }
    } else {
      const intentRes = await runMockIntent(
        req.prompt,
        turboCfg,
        mockDelay,
        hardwareScenario,
      );
      intent = intentRes.data;
      const mergedMock = await runMockMergedPlan(
        req.prompt,
        intent,
        turboCfg,
        mockDelay,
        hardwareScenario,
      );
      widgetPlan = mergedMock.widgetPlan;
      layoutPlan = mergedMock.layoutPlan;
      integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan);
      telemetryMap.intent = {
        ...intentRes.telemetry,
        model: `${turboCfg.model} (turbo mock)`,
      };
      telemetryMap.widgets = mergedMock.widgetTelemetry;
      telemetryMap.layout = mergedMock.layoutTelemetry;
      reasoningMap.intent = intentRes.reasoningContent;
      reasoningMap.widgets = mergedMock.widgetReasoning;
      reasoningMap.layout = mergedMock.layoutReasoning;
    }

    promptsMap.intent = turboPrompt;
    promptsMap.widgets = buildMergedPlanPrompt(req.prompt, intent);
    promptsMap.layout = buildLayoutPrompt(req.prompt, intent, widgetPlan);

    onEvent({
      type: "stage_complete",
      stage: "intent",
      data: intent,
      telemetry: telemetryMap.intent,
      reasoningContent: reasoningMap.intent,
      promptPair: promptsMap.intent,
    });
    onEvent({
      type: "stage_complete",
      stage: "widgets",
      data: widgetPlan,
      telemetry: telemetryMap.widgets,
      reasoningContent: reasoningMap.widgets,
      promptPair: promptsMap.widgets,
    });
    onEvent({
      type: "stage_complete",
      stage: "layout",
      data: layoutPlan,
      telemetry: telemetryMap.layout,
      reasoningContent: reasoningMap.layout,
      promptPair: promptsMap.layout,
    });

    // Hop 2: PARALLEL Left-Track Data (native JSON) + Merge/Polish Agent + (Route B) Right-Track Custom UI Code Agent + Parallel Web Fact-Check
    llmHops += 1;
    const hop2Start = Date.now();
    startParallelWebEvidence(intent, widgetPlan, layoutPlan);
    const groundingSnippet = await fetchSharedGrounding(intent, widgetPlan);
    const [dt, polishRes, slotRes] = await Promise.all([
      fetchDataTrack(intent, widgetPlan, groundingSnippet),
      runPolishPass(intent, widgetPlan, layoutPlan, integrity),
      runCustomSlotAgent(intent, widgetPlan, layoutPlan, groundingSnippet),
    ]);
    dataTrack = dt.payload;
    dataTrackTelemetry = dt.telemetry;
    polish = polishRes.polish;
    polishTelemetry = polishRes.telemetry;
    customSlot = slotRes.slot;
    customSlotTelemetry = slotRes.telemetry;
    assemblyLatencyMs = Math.max(1, Date.now() - hop2Start);
  } else {
    // Stage 1: Hardware-aware 5-Question + 2x2 Quadrant Routing
    const intentPrompt = buildIntentPrompt(
      req.prompt,
      hardwareScenario,
      sharedFactAnchor,
    );
    promptsMap.intent = intentPrompt;

    if (startFrom !== "intent" && req.overrideIntent) {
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
          : await runMockIntent(
              req.prompt,
              stageConfigs.intent,
              mockDelay,
              hardwareScenario,
            );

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

    const effectiveHardware: HardwareScenarioId =
      intent.hardwareAdaptation?.hardware ?? hardwareScenario;
    const quadrant = intent.quadrantAssessment.quadrant;
    const useMerged = executionMode === "fast_merged" && startFrom !== "layout";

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

      llmHops += 1;
      onEvent({ type: "stage_start", stage: "widgets", provider, model: mergedCfg.model });
      onEvent({ type: "stage_start", stage: "layout", provider, model: mergedCfg.model });

      if (provider === "ark") {
        let mergedRes = await callArkStructured({
          schemaName: "aui_merged_plan",
          zodSchema: MergedPlanResultSchema,
          prompt: mergedPrompt,
          config: mergedCfg,
          baseUrl: serverCfg.baseUrl,
          apiKey: options.apiKey,
          fetchImpl: options.fetchImpl,
        });
        const sortedMergedLayout = enforceUniversalPriorityLayout(
          intent,
          mergedRes.data.widgetPlan,
          mergedRes.data.layoutPlan,
        );
        let prunedMerged = pruneP3WidgetsBeforeDownstream(
          intent,
          mergedRes.data.widgetPlan,
          sortedMergedLayout,
        );
        widgetPlan = prunedMerged.widgetPlan;
        layoutPlan = prunedMerged.layoutPlan;
        prunedP3Widgets = prunedMerged.prunedWidgets;
        integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan, {
          prunedP3Count: prunedP3Widgets.length,
        });

        // Self-healing: escalate to minimal thinking ONLY if hard integrity errors occurred
        if (!integrity.valid && adaptiveThinking) {
          llmHops += 1;
          const prevTel = mergedRes.telemetry;
          const errSummary = integrity.errors.map((e) => e.message).join("; ");
          mergedRes = await callArkStructured({
            schemaName: "aui_merged_plan",
            zodSchema: MergedPlanResultSchema,
            prompt: {
              system: mergedPrompt.system,
              user: `${mergedPrompt.user}\n\n上次输出存在校验错误，请修复后重新输出：${errSummary}`,
            },
            config: {
              ...mergedCfg,
              thinkingMode: "enabled",
              reasoningEffort: "minimal",
            },
            baseUrl: serverCfg.baseUrl,
            apiKey: options.apiKey,
            fetchImpl: options.fetchImpl,
          });
          mergedRes = {
            ...mergedRes,
            telemetry: {
              ...mergedRes.telemetry,
              latencyMs: prevTel.latencyMs + mergedRes.telemetry.latencyMs,
              promptTokens: prevTel.promptTokens + mergedRes.telemetry.promptTokens,
              completionTokens: prevTel.completionTokens + mergedRes.telemetry.completionTokens,
              totalTokens: prevTel.totalTokens + mergedRes.telemetry.totalTokens,
              repairedByRetry: true,
            },
          };
          const retrySortedLayout = enforceUniversalPriorityLayout(
            intent,
            mergedRes.data.widgetPlan,
            mergedRes.data.layoutPlan,
          );
          prunedMerged = pruneP3WidgetsBeforeDownstream(
            intent,
            mergedRes.data.widgetPlan,
            retrySortedLayout,
          );
          widgetPlan = prunedMerged.widgetPlan;
          layoutPlan = prunedMerged.layoutPlan;
          prunedP3Widgets = prunedMerged.prunedWidgets;
          integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan, {
            prunedP3Count: prunedP3Widgets.length,
          });
        }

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
          effectiveHardware,
        );
        widgetPlan = mergedMock.widgetPlan;
        layoutPlan = mergedMock.layoutPlan;
        integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan);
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

      // Hop 3: PARALLEL Left-Track Data (native JSON) + Merge/Polish Agent + (Route B) Right-Track Custom UI Code Agent + Parallel Web Fact-Check
      llmHops += 1;
      const hop3Start = Date.now();
      startParallelWebEvidence(intent, widgetPlan, layoutPlan);
      const groundingSnippet = await fetchSharedGrounding(intent, widgetPlan);
      const [dt, polishRes, slotRes] = await Promise.all([
        fetchDataTrack(intent, widgetPlan, groundingSnippet),
        runPolishPass(intent, widgetPlan, layoutPlan, integrity),
        runCustomSlotAgent(intent, widgetPlan, layoutPlan, groundingSnippet),
      ]);
      dataTrack = dt.payload;
      dataTrackTelemetry = dt.telemetry;
      polish = polishRes.polish;
      polishTelemetry = polishRes.telemetry;
      customSlot = slotRes.slot;
      customSlotTelemetry = slotRes.telemetry;
      assemblyLatencyMs = Math.max(1, Date.now() - hop3Start);
    } else {
      // debug_staged (or partial rerun from layout): Stage 2 -> PARALLEL(Stage 3 layout, Stage 4 dataTrack, Route B slot) -> Polish
      const widgetsPrompt = buildWidgetsPrompt(req.prompt, intent);
      promptsMap.widgets = widgetsPrompt;
      const widgetsCfg = resolveAdaptiveStageConfig(
        quadrant,
        "widgets",
        stageConfigs.widgets,
        adaptiveThinking,
      );

      if (startFrom === "layout" && req.overrideWidgetPlan) {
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
            : await runMockWidgets(
                req.prompt,
                intent,
                widgetsCfg,
                mockDelay + 40,
                effectiveHardware,
              );

        if (provider === "ark") {
          const prunedStage2 = pruneP3WidgetPlanOnly(res.data);
          widgetPlan = prunedStage2.widgetPlan;
          prunedP3Widgets = prunedStage2.prunedWidgets;
        } else {
          widgetPlan = res.data;
        }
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

      // Parallel Hop: Stage 3 Layout + Stage 4 Left-Track Data + (Route B) Right-Track Custom UI concurrently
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
      const stagedAssemblyStart = Date.now();
      const groundingSnippet = await fetchSharedGrounding(intent, widgetPlan);

      const [layoutRes, dt, slotRes] = await Promise.all([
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
          : runMockLayout(
              req.prompt,
              intent,
              widgetPlan,
              layoutCfg,
              mockDelay + 20,
              effectiveHardware,
            ),
        fetchDataTrack(intent, widgetPlan, groundingSnippet),
        runCustomSlotAgent(intent, widgetPlan, undefined, groundingSnippet),
      ]);

      layoutPlan = enforceUniversalPriorityLayout(
        intent,
        widgetPlan,
        layoutRes.data,
      );
      telemetryMap.layout = layoutRes.telemetry;
      if (layoutRes.reasoningContent) reasoningMap.layout = layoutRes.reasoningContent;
      dataTrack = dt.payload;
      dataTrackTelemetry = dt.telemetry;
      customSlot = slotRes.slot;
      customSlotTelemetry = slotRes.telemetry;

      if (provider === "ark") {
        const prunedStage3 = pruneP3WidgetsBeforeDownstream(
          intent,
          widgetPlan,
          layoutPlan,
        );
        if (prunedStage3.prunedWidgets.length > 0) {
          widgetPlan = prunedStage3.widgetPlan;
          layoutPlan = prunedStage3.layoutPlan;
          prunedP3Widgets = [...prunedP3Widgets, ...prunedStage3.prunedWidgets];
          const keptIds = new Set(widgetPlan.widgets.map((w) => w.id));
          dataTrack = {
            ...dataTrack,
            widgetData: dataTrack.widgetData.filter((d) =>
              keptIds.has(d.widgetId),
            ),
          };
        }
      }

      onEvent({
        type: "stage_complete",
        stage: "layout",
        data: layoutPlan,
        telemetry: layoutRes.telemetry,
        reasoningContent: layoutRes.reasoningContent,
        promptPair: layoutPrompt,
      });

      integrity = validatePipelineIntegrity(intent, widgetPlan, layoutPlan, {
        prunedP3Count: prunedP3Widgets.length,
      });
      startParallelWebEvidence(intent, widgetPlan, layoutPlan);
      const polishRes = await runPolishPass(intent, widgetPlan, layoutPlan, integrity);
      polish = polishRes.polish;
      polishTelemetry = polishRes.telemetry;
      assemblyLatencyMs = Math.max(1, Date.now() - stagedAssemblyStart);
    }
  }

  // Deterministic intra-widget item priority sorting (KPI accent/warning first, KV verdict first & source last, checklist urgent first)
  dataTrack = sortWidgetPayloadByPriority(intent, widgetPlan, dataTrack);

  const quadrant = intent.quadrantAssessment.quadrant;
  const resolvedHardware: HardwareScenarioId =
    intent.hardwareAdaptation?.hardware ?? hardwareScenario;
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
        latencyMs: Math.max(dataTrackTelemetry.latencyMs, assemblyLatencyMs),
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

  const activeLiveSources =
    liveDataSources.length > 0 ? liveDataSources : undefined;

  onEvent({
    type: "assembly_complete",
    dataTrack,
    polish,
    telemetry: assemblyTelemetry,
    polishTelemetry,
    customSlot,
    customSlotTelemetry,
    liveDataSources: activeLiveSources,
  });

  const totalLatencyMs = Math.max(1, Date.now() - pipelineStartedAt);

  const draftBlueprint: UiBlueprint = {
    version: "0.2.0",
    generatedAt: new Date().toISOString(),
    prompt: req.prompt,
    provider,
    hardwareScenario: resolvedHardware,
    fusionRoute,
    executionMode,
    adaptiveThinking,
    llmPolish,
    totalLatencyMs,
    llmHops,
    intent,
    widgetPlan,
    layoutPlan,
    dataTrack,
    polish,
    customSlot,
    prunedP3Widgets: prunedP3Widgets.length > 0 ? prunedP3Widgets : undefined,
    liveDataSources: activeLiveSources,
    sharedFactAnchor,
    markdownSpec,
    integrity,
    telemetry: telemetryMap,
    assemblyTelemetry,
    polishTelemetry,
    customSlotTelemetry,
    reasoning: reasoningMap,
    prompts: promptsMap,
  };

  const blueprint: UiBlueprint = {
    ...draftBlueprint,
    factVerification: auditBlueprintFacts(draftBlueprint, sharedFactAnchor),
  };

  onEvent({ type: "pipeline_complete", blueprint });

  if (webEvidencePromise) {
    onEvent({
      type: "fact_patch_start",
      queries: webFactQueries,
      provider,
    });
    try {
      const evidence = await webEvidencePromise;
      const report = await reconcileDataTrackWithWebEvidence({
        prompt: req.prompt,
        intent,
        widgetPlan,
        layoutPlan,
        dataTrack,
        evidence,
        baseUrl: serverCfg.baseUrl,
        apiKey: options.apiKey,
        fetchImpl: options.fetchImpl,
      });
      const patched = applyWebFactPatchesToBlueprint(blueprint, report);
      onEvent({
        type: "fact_patch_complete",
        report: patched.webFactCheck ?? report,
      });
      return patched;
    } catch {
      // Non-blocking: UI already rendered cleanly via pipeline_complete
    }
  }

  return blueprint;
}

export async function runPipeline(
  req: PipelineRunRequestInput,
  options: OrchestratorOptions = {},
): Promise<UiBlueprint> {
  return runPipelineStream(req, () => {}, options);
}
