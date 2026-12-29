import { z } from "zod";
import {
  HARDWARE_SCENARIO_IDS,
  type HardwareScenarioId,
} from "@/lib/catalog/hardware";
import { IntentResultSchema, type IntentResult } from "./intent";
import { WidgetPlanResultSchema, type WidgetPlanResult } from "./widgets";
import type { LiveDataSourceTrace } from "@/lib/connectors/types";
import type { LayoutPlanResult } from "./layout";
import {
  FUSION_ROUTES,
  type CustomSlotPayload,
  type DataTrackPayload,
  type FusionRoute,
  type ThemePolish,
} from "./runtime";
import {
  SharedFactAnchorSchema,
  type FactVerificationReport,
  type SharedFactAnchor,
  type WebFactCheckReport,
} from "@/lib/pipeline/fact-audit";

export const PROVIDER_MODES = ["auto", "mock", "ark"] as const;
export const STAGE_NAMES = ["intent", "widgets", "layout"] as const;
export const THINKING_MODES = ["disabled", "enabled", "auto"] as const;
export const REASONING_EFFORTS = ["minimal", "low", "medium", "high"] as const;

export type ProviderMode = (typeof PROVIDER_MODES)[number];
export type ResolvedProvider = "mock" | "ark";
export type StageName = (typeof STAGE_NAMES)[number];
export type ThinkingMode = (typeof THINKING_MODES)[number];
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export const StageModelConfigSchema = z.object({
  model: z.string().min(1),
  thinkingMode: z.enum(THINKING_MODES),
  reasoningEffort: z.enum(REASONING_EFFORTS).optional(),
  temperature: z.number().min(0).max(2).optional(),
});

export type StageModelConfig = z.infer<typeof StageModelConfigSchema>;

export interface StageTelemetry {
  provider: ResolvedProvider;
  model: string;
  thinkingMode: ThinkingMode;
  reasoningEffort?: ReasoningEffort;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens?: number;
  totalTokens: number;
  structuredOutputFallback?: boolean;
  repairedByRetry?: boolean;
  thinkingParamOmitted?: boolean;
}

export interface StageExecutionResult<T> {
  stage: StageName;
  data: T;
  reasoningContent?: string;
  rawText?: string;
  telemetry: StageTelemetry;
}

export interface IntegrityIssue {
  code:
    | "UNKNOWN_WIDGET_REF"
    | "UNPLACED_WIDGET"
    | "DUPLICATE_WIDGET_PLACEMENT"
    | "INVALID_COL_SPAN"
    | "ROW_OVERFLOW_GAP"
    | "UNDECLARED_STATE_READ"
    | "UNDECLARED_STATE_WRITE"
    | "UI_NOT_NEEDED_WARNING"
    | "QUADRANT_SCORE_MISMATCH"
    | "QUADRANT_ARCHETYPE_MISMATCH"
    | "QUADRANT_WIDGET_BUDGET"
    | "HARDWARE_WIDGET_UNSUITABLE"
    | "UNKNOWN_CONTRACT_WIDGET_REF"
    | "DEAD_INTERACTIVE_CONTROL"
    | "REDUNDANT_WIDGET_OVERLAP";
  severity: "error" | "warning";
  message: string;
  widgetId?: string;
  sectionId?: string;
}

export interface IntegrityReport {
  valid: boolean;
  score: number;
  errors: IntegrityIssue[];
  warnings: IntegrityIssue[];
  stats: {
    widgetCount: number;
    placedCount: number;
    sectionCount: number;
    stateBindingsCount: number;
  };
}

export interface PromptPair {
  system: string;
  user: string;
}

export const EXECUTION_MODES = ["fast_merged", "turbo_2hop", "debug_staged"] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

export interface PrunedWidgetNotice {
  id: string;
  title: string;
  componentType: string;
  reason: string;
}

export interface UiBlueprint {
  version: "0.2.0";
  generatedAt: string;
  prompt: string;
  provider: ResolvedProvider;
  hardwareScenario?: HardwareScenarioId;
  fusionRoute?: FusionRoute;
  executionMode: ExecutionMode;
  adaptiveThinking: boolean;
  llmPolish?: boolean;
  totalLatencyMs: number;
  llmHops: number;
  waveId?: string;
  waveLabel?: string;
  intent: IntentResult;
  widgetPlan: WidgetPlanResult;
  layoutPlan: LayoutPlanResult;
  dataTrack: DataTrackPayload;
  polish: ThemePolish;
  customSlot?: CustomSlotPayload;
  prunedP3Widgets?: PrunedWidgetNotice[];
  liveDataSources?: LiveDataSourceTrace[];
  sharedFactAnchor?: SharedFactAnchor;
  factVerification?: FactVerificationReport;
  webFactCheck?: WebFactCheckReport;
  markdownSpec: string;
  integrity: IntegrityReport;
  telemetry: Record<StageName, StageTelemetry>;
  assemblyTelemetry?: StageTelemetry;
  polishTelemetry?: StageTelemetry;
  customSlotTelemetry?: StageTelemetry;
  reasoning: Partial<Record<StageName, string>>;
  prompts: Record<StageName, PromptPair>;
}

export const PipelineRunRequestSchema = z.object({
  prompt: z.string().trim().min(1, "请输入用户需求描述").max(4000),
  provider: z.enum(PROVIDER_MODES).default("auto"),
  hardwareScenario: z.enum(HARDWARE_SCENARIO_IDS).default("default"),
  fusionRoute: z.enum(FUSION_ROUTES).default("route_a"),
  executionMode: z.enum(EXECUTION_MODES).default("turbo_2hop"),
  adaptiveThinking: z.boolean().default(true),
  llmPolish: z.boolean().default(true),
  enableWebFactCheck: z.boolean().default(true),
  startFrom: z.enum(STAGE_NAMES).default("intent"),
  dataModel: z.string().min(1).optional(),
  sharedFactAnchor: SharedFactAnchorSchema.optional(),
  overrideIntent: IntentResultSchema.optional(),
  overrideWidgetPlan: WidgetPlanResultSchema.optional(),
  stageConfigs: z
    .object({
      intent: StageModelConfigSchema.optional(),
      widgets: StageModelConfigSchema.optional(),
      layout: StageModelConfigSchema.optional(),
    })
    .optional(),
});

export type PipelineRunRequest = z.infer<typeof PipelineRunRequestSchema>;
export type PipelineRunRequestInput = z.input<typeof PipelineRunRequestSchema>;

export interface PipelineRunResponse {
  ok: true;
  blueprint: UiBlueprint;
}

export type PipelineStreamEvent =
  | {
      type: "stage_start";
      stage: StageName;
      provider: ResolvedProvider;
      model: string;
      reused?: boolean;
    }
  | {
      type: "stage_complete";
      stage: StageName;
      data: IntentResult | WidgetPlanResult | LayoutPlanResult;
      telemetry: StageTelemetry;
      reasoningContent?: string;
      promptPair: PromptPair;
      reused?: boolean;
    }
  | {
      type: "assembly_start";
      provider: ResolvedProvider;
      model: string;
    }
  | {
      type: "assembly_complete";
      dataTrack: DataTrackPayload;
      polish: ThemePolish;
      telemetry: StageTelemetry;
      polishTelemetry?: StageTelemetry;
      customSlot?: CustomSlotPayload;
      customSlotTelemetry?: StageTelemetry;
      liveDataSources?: LiveDataSourceTrace[];
    }
  | {
      type: "pipeline_complete";
      blueprint: UiBlueprint;
    }
  | {
      type: "fact_patch_start";
      queries: string[];
      provider: ResolvedProvider;
    }
  | {
      type: "fact_patch_complete";
      report: WebFactCheckReport;
    }
  | {
      type: "error";
      stage?: StageName;
      code: string;
      message: string;
    };

export interface ModelPreset {
  id: string;
  label: string;
  tier: string;
  description: string;
}

export interface PublicStudioConfig {
  arkConfigured: boolean;
  baseUrl: string;
  defaultFusionRoute?: FusionRoute;
  defaultExecutionMode: ExecutionMode;
  defaultAdaptiveThinking: boolean;
  defaultLlmPolish: boolean;
  defaultDataModel: string;
  defaultModels: Record<StageName, string>;
  defaultThinking: Record<
    StageName,
    { thinkingMode: ThinkingMode; reasoningEffort?: ReasoningEffort }
  >;
  presets: ModelPreset[];
  connectors?: {
    amapConfigured: boolean;
    dianpingConfigured: boolean;
    zeroKeyApis: string[];
  };
}
