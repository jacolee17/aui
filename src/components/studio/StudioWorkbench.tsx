"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Play,
  SlidersHorizontal,
  Blocks,
  Download,
  Loader2,
  AlertCircle,
  Sparkles,
  Check,
  Monitor,
  Smartphone,
  Glasses,
  ScanEye,
  Box,
  ShieldCheck,
  LayoutGrid,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Layers,
} from "lucide-react";
import {
  HARDWARE_SCENARIO_IDS,
  HARDWARE_SCENARIOS,
  type HardwareScenarioId,
  type PreviewDeviceMode,
} from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import { EVAL_WAVES, type EvalWaveId } from "@/lib/eval/simulated-waves";
import { validatePipelineIntegrity } from "@/lib/pipeline/validator";
import {
  applyWebFactPatchesToBlueprint,
  auditCrossHardwareConsistency,
  type CrossHardwareConsistencyReport,
  type SharedFactAnchor,
  type WebFactCheckReport,
} from "@/lib/pipeline/fact-audit";
import type { IntentResult } from "@/lib/schemas/intent";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { FusionRoute } from "@/lib/schemas/runtime";
import type {
  ExecutionMode,
  ModelPreset,
  PipelineStreamEvent,
  ProviderMode,
  PublicStudioConfig,
  StageModelConfig,
  StageName,
  StageTelemetry,
  UiBlueprint,
} from "@/lib/schemas/pipeline";
import {
  StageStepper,
  type InspectorTab,
  type StageStatus,
} from "./StageStepper";
import { StageInspector } from "./StageInspector";
import { WireframeCanvas } from "./WireframeCanvas";
import { LiveUiRenderer } from "./LiveUiRenderer";
import { CatalogDrawer } from "./CatalogDrawer";
import { ArkSettingsModal } from "./ArkSettingsModal";
import {
  AMAP_KEY_STORAGE,
  DIANPING_PROXY_STORAGE,
  readBrowserConnectorHeaders,
} from "@/lib/connectors/client-tools";

const DEFAULT_STAGE_CONFIGS: Record<StageName, StageModelConfig> = {
  intent: {
    model: "deepseek-v4-1-flash-261214",
    thinkingMode: "disabled",
    temperature: 0.15,
  },
  widgets: {
    model: "deepseek-v4-1-flash-261214",
    thinkingMode: "disabled",
    reasoningEffort: "minimal",
    temperature: 0.25,
  },
  layout: {
    model: "deepseek-v4-1-flash-261214",
    thinkingMode: "disabled",
    reasoningEffort: "minimal",
    temperature: 0.2,
  },
};

interface MultiHardwareRunEntry {
  status: "idle" | "running" | "done" | "error";
  stageLabel: string;
  latencyMs: number;
  blueprint?: UiBlueprint;
  error?: string;
}

interface StudioWorkbenchProps {
  initialBlueprint: UiBlueprint;
  initialWaves: Record<EvalWaveId, UiBlueprint>;
}

export function StudioWorkbench({
  initialBlueprint,
  initialWaves,
}: StudioWorkbenchProps) {
  const [prompt, setPrompt] = useState(initialBlueprint.prompt);
  const [activeWaveId, setActiveWaveId] = useState<EvalWaveId | null>(
    (initialBlueprint.waveId as EvalWaveId | undefined) ?? "wave_q1_lamb",
  );
  const [hardwareScenario, setHardwareScenario] = useState<HardwareScenarioId>(
    initialBlueprint.hardwareScenario ??
      initialBlueprint.intent.hardwareAdaptation?.hardware ??
      "default",
  );
  const [fusionRoute, setFusionRoute] = useState<FusionRoute>(
    initialBlueprint.fusionRoute ?? "route_a",
  );
  const [providerMode, setProviderMode] = useState<ProviderMode>("mock");
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(
    initialBlueprint.executionMode ?? "fast_merged",
  );
  const [adaptiveThinking, setAdaptiveThinking] = useState<boolean>(
    initialBlueprint.adaptiveThinking ?? true,
  );
  const [llmPolish, setLlmPolish] = useState<boolean>(
    initialBlueprint.llmPolish ?? true,
  );
  const [dataModel, setDataModel] = useState<string>("deepseek-v4-1-flash-261214");
  const [arkConfigured, setArkConfigured] = useState(false);
  const [browserApiKey, setBrowserApiKey] = useState("");
  const [amapConfigured, setAmapConfigured] = useState(false);
  const [dianpingConfigured, setDianpingConfigured] = useState(false);
  const [browserAmapKey, setBrowserAmapKey] = useState("");
  const [browserDianpingUrl, setBrowserDianpingUrl] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://ark.cn-beijing.volces.com/api/v3");
  const [presets, setPresets] = useState<ModelPreset[]>([]);
  const [stageConfigs, setStageConfigs] =
    useState<Record<StageName, StageModelConfig>>(DEFAULT_STAGE_CONFIGS);

  const [isRunning, setIsRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isMultiHwRunning, setIsMultiHwRunning] = useState(false);
  const [multiHwWallMs, setMultiHwWallMs] = useState(0);
  const [multiHwRuns, setMultiHwRuns] = useState<Record<
    HardwareScenarioId,
    MultiHardwareRunEntry
  > | null>(null);
  const [multiHwAnchor, setMultiHwAnchor] = useState<SharedFactAnchor | null>(null);
  const [multiHwConsistency, setMultiHwConsistency] =
    useState<CrossHardwareConsistencyReport | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [blueprint, setBlueprint] = useState<UiBlueprint>(initialBlueprint);
  const [statuses, setStatuses] = useState<Record<StageName, StageStatus>>({
    intent: "done",
    widgets: "done",
    layout: "done",
  });
  const [assemblyStatus, setAssemblyStatus] = useState<StageStatus>("done");
  const [telemetries, setTelemetries] = useState<
    Partial<Record<StageName, StageTelemetry>>
  >(initialBlueprint.telemetry);
  const [liveAssemblyTelemetry, setLiveAssemblyTelemetry] = useState<
    StageTelemetry | undefined
  >(initialBlueprint.assemblyTelemetry);

  const [activeTab, setActiveTab] = useState<InspectorTab>("intent");
  const userPinnedTabRef = useRef(false);
  const [previewMode, setPreviewMode] = useState<"live" | "wireframe">("live");
  const [device, setDevice] = useState<PreviewDeviceMode>(
    HARDWARE_SCENARIOS[
      initialBlueprint.hardwareScenario ??
        initialBlueprint.intent.hardwareAdaptation?.hardware ??
        "default"
    ].defaultPreviewDevice,
  );
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  const [intentDraftJson, setIntentDraftJson] = useState(
    JSON.stringify(initialBlueprint.intent, null, 2),
  );
  const [widgetDraftJson, setWidgetDraftJson] = useState(
    JSON.stringify(initialBlueprint.widgetPlan, null, 2),
  );

  const [catalogOpen, setCatalogOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exported, setExported] = useState(false);
  const [waveNonce, setWaveNonce] = useState(0);
  const [factCheckRunning, setFactCheckRunning] = useState(false);
  const [factCheckQueries, setFactCheckQueries] = useState<string[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const multiAbortControllersRef = useRef<AbortController[]>([]);
  const blueprintRef = useRef<UiBlueprint>(initialBlueprint);
  const hardwareScenarioRef = useRef<HardwareScenarioId>(hardwareScenario);
  useEffect(() => {
    blueprintRef.current = blueprint;
  }, [blueprint]);
  useEffect(() => {
    hardwareScenarioRef.current = hardwareScenario;
  }, [hardwareScenario]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      for (const ctrl of multiAbortControllersRef.current) {
        ctrl.abort();
      }
    };
  }, []);

  const applyCompletedBlueprint = useCallback((bp: UiBlueprint) => {
    setBlueprint(bp);
    setTelemetries(bp.telemetry);
    setLiveAssemblyTelemetry(bp.assemblyTelemetry);
    setStatuses({ intent: "done", widgets: "done", layout: "done" });
    setAssemblyStatus("done");
    setIntentDraftJson(JSON.stringify(bp.intent, null, 2));
    setWidgetDraftJson(JSON.stringify(bp.widgetPlan, null, 2));
    setSelectedWidgetId(null);
  }, []);

  const handleRunManualFactCheck = useCallback(async () => {
    const currentBp = blueprintRef.current;
    if (!currentBp || factCheckRunning) return;
    setFactCheckRunning(true);
    setFactCheckQueries([`${currentBp.intent.taskTitle} 最新数据核验`]);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (browserApiKey.trim()) {
        headers["x-ark-api-key"] = browserApiKey.trim();
      }
      const res = await fetch("/api/pipeline/fact-check", {
        method: "POST",
        headers,
        body: JSON.stringify({
          blueprint: currentBp,
          provider: providerMode,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        report?: WebFactCheckReport;
        message?: string;
      };
      if (res.ok && json.ok && json.report) {
        const nextReport = json.report;
        setBlueprint((prev) => applyWebFactPatchesToBlueprint(prev, nextReport));
        const activeHw = hardwareScenarioRef.current;
        setMultiHwRuns((prev) => {
          if (!prev || !prev[activeHw]?.blueprint) return prev;
          return {
            ...prev,
            [activeHw]: {
              ...prev[activeHw],
              blueprint: applyWebFactPatchesToBlueprint(
                prev[activeHw].blueprint!,
                nextReport,
              ),
            },
          };
        });
      }
    } catch {
      // non-blocking
    } finally {
      setFactCheckRunning(false);
    }
  }, [browserApiKey, factCheckRunning, providerMode]);

  const handleSelectHardwareScenario = useCallback(
    (next: HardwareScenarioId) => {
      setHardwareScenario(next);
      setDevice(HARDWARE_SCENARIOS[next].defaultPreviewDevice);
      const cached = multiHwRuns?.[next]?.blueprint;
      if (cached) {
        applyCompletedBlueprint(cached);
      }
    },
    [multiHwRuns, applyCompletedBlueprint],
  );

  const handleSaveBrowserApiKey = useCallback((nextKey: string) => {
    const trimmed = nextKey.trim();
    setBrowserApiKey(trimmed);
    try {
      if (trimmed) {
        window.localStorage.setItem("aui_studio_ark_api_key", trimmed);
      } else {
        window.localStorage.removeItem("aui_studio_ark_api_key");
      }
    } catch {
      // localStorage unavailable
    }
    if (trimmed) {
      setProviderMode("ark");
      setErrorMsg(null);
    }
  }, []);

  const handleSaveBrowserAmapKey = useCallback((nextKey: string) => {
    const trimmed = nextKey.trim();
    setBrowserAmapKey(trimmed);
    try {
      if (trimmed) {
        window.localStorage.setItem(AMAP_KEY_STORAGE, trimmed);
      } else {
        window.localStorage.removeItem(AMAP_KEY_STORAGE);
      }
    } catch {
      // localStorage unavailable
    }
  }, []);

  const handleSaveBrowserDianpingUrl = useCallback((nextUrl: string) => {
    const trimmed = nextUrl.trim();
    setBrowserDianpingUrl(trimmed);
    try {
      if (trimmed) {
        window.localStorage.setItem(DIANPING_PROXY_STORAGE, trimmed);
      } else {
        window.localStorage.removeItem(DIANPING_PROXY_STORAGE);
      }
    } catch {
      // localStorage unavailable
    }
  }, []);

  useEffect(() => {
    if (!isRunning) return;
    const startedAt = Date.now();
    const id = setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 100);
    return () => clearInterval(id);
  }, [isRunning]);

  useEffect(() => {
    if (!isMultiHwRunning) return;
    const startedAt = Date.now();
    const id = setInterval(() => {
      setMultiHwWallMs(Date.now() - startedAt);
    }, 100);
    return () => clearInterval(id);
  }, [isMultiHwRunning]);

  const handleManualTabChange = useCallback(
    (tab: InspectorTab) => {
      if (isRunning) {
        userPinnedTabRef.current = true;
      }
      setActiveTab(tab);
    },
    [isRunning],
  );

  const applyModelProfile = useCallback(
    (profileId: "deepseek_v4_1_flash" | "doubao_seed_turbo" | "deepseek_v4_flash_ga") => {
      const modelId =
        profileId === "deepseek_v4_1_flash"
          ? "deepseek-v4-1-flash-261214"
          : profileId === "doubao_seed_turbo"
            ? "doubao-seed-2-2-turbo-261215"
            : "deepseek-v4-flash-ga-260731";
      setStageConfigs({
        intent: { model: modelId, thinkingMode: "disabled", temperature: 0.15 },
        widgets: { model: modelId, thinkingMode: "disabled", reasoningEffort: "minimal", temperature: 0.25 },
        layout: { model: modelId, thinkingMode: "disabled", reasoningEffort: "minimal", temperature: 0.2 },
      });
      setDataModel(modelId);
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const readStorage = (key: string) => {
      try {
        return window.localStorage.getItem(key)?.trim() ?? "";
      } catch {
        return "";
      }
    };

    fetch("/api/config")
      .then((res) => res.json())
      .then((data: PublicStudioConfig) => {
        if (!active) return;
        const savedKey = readStorage("aui_studio_ark_api_key");
        if (savedKey) {
          setBrowserApiKey(savedKey);
        }
        const savedAmap = readStorage(AMAP_KEY_STORAGE);
        if (savedAmap) setBrowserAmapKey(savedAmap);
        const savedDp = readStorage(DIANPING_PROXY_STORAGE);
        if (savedDp) setBrowserDianpingUrl(savedDp);

        setArkConfigured(Boolean(data.arkConfigured));
        setAmapConfigured(Boolean(data.connectors?.amapConfigured));
        setDianpingConfigured(Boolean(data.connectors?.dianpingConfigured));
        setBaseUrl(data.baseUrl);
        setPresets(data.presets ?? []);
        if (data.defaultFusionRoute) {
          setFusionRoute(data.defaultFusionRoute);
        }
        if (data.defaultExecutionMode) {
          setExecutionMode(data.defaultExecutionMode);
        }
        if (typeof data.defaultAdaptiveThinking === "boolean") {
          setAdaptiveThinking(data.defaultAdaptiveThinking);
        }
        if (typeof data.defaultLlmPolish === "boolean") {
          setLlmPolish(data.defaultLlmPolish);
        }
        if (data.defaultDataModel) {
          setDataModel(data.defaultDataModel);
        }
        setStageConfigs({
          intent: {
            model: data.defaultModels.intent,
            thinkingMode: data.defaultThinking.intent.thinkingMode,
            reasoningEffort: data.defaultThinking.intent.reasoningEffort,
            temperature: 0.15,
          },
          widgets: {
            model: data.defaultModels.widgets,
            thinkingMode: data.defaultThinking.widgets.thinkingMode,
            reasoningEffort: data.defaultThinking.widgets.reasoningEffort,
            temperature: 0.25,
          },
          layout: {
            model: data.defaultModels.layout,
            thinkingMode: data.defaultThinking.layout.thinkingMode,
            reasoningEffort: data.defaultThinking.layout.reasoningEffort,
            temperature: 0.2,
          },
        });
        if (data.arkConfigured || savedKey) {
          setProviderMode("ark");
        }
      })
      .catch(() => {
        if (!active) return;
        const savedKey = readStorage("aui_studio_ark_api_key");
        if (savedKey) {
          setBrowserApiKey(savedKey);
          setProviderMode("ark");
        }
        const savedAmap = readStorage(AMAP_KEY_STORAGE);
        if (savedAmap) setBrowserAmapKey(savedAmap);
        const savedDp = readStorage(DIANPING_PROXY_STORAGE);
        if (savedDp) setBrowserDianpingUrl(savedDp);
      });

    return () => {
      active = false;
    };
  }, []);

  const cancelMultiHardwareRuns = useCallback(() => {
    for (const ctrl of multiAbortControllersRef.current) {
      ctrl.abort();
    }
    multiAbortControllersRef.current = [];
    setIsMultiHwRunning(false);
  }, []);

  const loadWave = (waveId: EvalWaveId) => {
    const bp = initialWaves[waveId];
    if (!bp) return;
    // Cancel any in-flight stream cleanly so old events never overwrite the selected wave
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    cancelMultiHardwareRuns();
    setMultiHwRuns(null);
    const waveHw =
      bp.hardwareScenario ?? bp.intent.hardwareAdaptation?.hardware ?? "default";
    setIsRunning(false);
    setErrorMsg(null);
    setActiveWaveId(waveId);
    setWaveNonce((n) => n + 1);
    setPrompt(bp.prompt);
    setHardwareScenario(waveHw);
    setDevice(HARDWARE_SCENARIOS[waveHw].defaultPreviewDevice);
    setBlueprint(bp);
    setTelemetries(bp.telemetry);
    setLiveAssemblyTelemetry(bp.assemblyTelemetry);
    setStatuses({ intent: "done", widgets: "done", layout: "done" });
    setAssemblyStatus("done");
    setIntentDraftJson(JSON.stringify(bp.intent, null, 2));
    setWidgetDraftJson(JSON.stringify(bp.widgetPlan, null, 2));
    setSelectedWidgetId(null);
  };

  const executePipeline = useCallback(
    async (
      targetPrompt: string,
      startFrom: StageName = "intent",
      fusionRouteOverride?: FusionRoute,
    ) => {
      const effectiveFusionRoute = fusionRouteOverride ?? fusionRoute;
      const trimmed = targetPrompt.trim();
      if (!trimmed) {
        setErrorMsg("请先输入你的界面需求描述。");
        return;
      }

      if (providerMode === "ark" && !arkConfigured && !browserApiKey.trim()) {
        setErrorMsg("尚未配置 ARK_API_KEY：请先在弹窗中粘贴你的火山方舟 API Key（仅存本机浏览器）。");
        setSettingsOpen(true);
        return;
      }

      let overrideIntent: unknown;
      let overrideWidgetPlan: unknown;

      if (startFrom !== "intent" && intentDraftJson.trim()) {
        try {
          overrideIntent = JSON.parse(intentDraftJson);
        } catch (e) {
          setErrorMsg(
            `阶段 1 JSON 解析失败：${e instanceof Error ? e.message : String(e)}`,
          );
          setActiveTab("intent");
          return;
        }
      }

      if (startFrom === "layout" && widgetDraftJson.trim()) {
        try {
          overrideWidgetPlan = JSON.parse(widgetDraftJson);
        } catch (e) {
          setErrorMsg(
            `阶段 2 JSON 解析失败：${e instanceof Error ? e.message : String(e)}`,
          );
          setActiveTab("widgets");
          return;
        }
      }

      // Abort any previous in-flight run before starting a new one
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      cancelMultiHardwareRuns();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const previousBlueprint = blueprintRef.current;

      setErrorMsg(null);
      setActiveWaveId(null);
      setElapsedMs(0);
      setIsRunning(true);
      setSelectedWidgetId(null);
      userPinnedTabRef.current = false;
      setActiveTab(startFrom);
      setStatuses({
        intent: startFrom === "intent" ? "running" : "reused",
        widgets: startFrom === "layout" ? "reused" : "idle",
        layout: "idle",
      });
      setAssemblyStatus("idle");
      setLiveAssemblyTelemetry(undefined);
      setTelemetries((prev) =>
        startFrom === "intent"
          ? {}
          : startFrom === "widgets"
            ? { intent: prev.intent }
            : { intent: prev.intent, widgets: prev.widgets },
      );

      const markRunningStagesErrored = () => {
        setStatuses((prev) => ({
          intent: prev.intent === "running" ? "error" : prev.intent,
          widgets: prev.widgets === "running" ? "error" : prev.widgets,
          layout: prev.layout === "running" ? "error" : prev.layout,
        }));
        setAssemblyStatus((prev) => (prev === "running" ? "error" : prev));
      };

      let completedBlueprint = false;

      const handleStreamLine = (rawLine: string) => {
        const clean = rawLine.trim();
        if (!clean) return;
        const event = JSON.parse(clean) as PipelineStreamEvent;

        if (event.type === "stage_start") {
          setStatuses((prev) => ({
            ...prev,
            [event.stage]: event.reused ? "reused" : "running",
          }));
        } else if (event.type === "stage_complete") {
          setStatuses((prev) => ({
            ...prev,
            [event.stage]: event.reused ? "reused" : "done",
          }));
          setTelemetries((prev) => ({
            ...prev,
            [event.stage]: event.telemetry,
          }));

          // Stream each stage immediately onto the live workbench UI
          if (event.stage === "intent") {
            const nextIntent = event.data as IntentResult;
            setIntentDraftJson(JSON.stringify(nextIntent, null, 2));
            setBlueprint((prev) => ({
              ...prev,
              waveId: undefined,
              prompt: trimmed,
              hardwareScenario:
                nextIntent.hardwareAdaptation?.hardware ?? hardwareScenario,
              intent: nextIntent,
              telemetry: { ...prev.telemetry, intent: event.telemetry },
              reasoning: {
                ...prev.reasoning,
                intent: event.reasoningContent,
              },
              prompts: { ...prev.prompts, intent: event.promptPair },
            }));
            if (!userPinnedTabRef.current) setActiveTab("intent");
          } else if (event.stage === "widgets") {
            const nextWidgets = event.data as WidgetPlanResult;
            setWidgetDraftJson(JSON.stringify(nextWidgets, null, 2));
            setBlueprint((prev) => ({
              ...prev,
              widgetPlan: nextWidgets,
              telemetry: { ...prev.telemetry, widgets: event.telemetry },
              reasoning: {
                ...prev.reasoning,
                widgets: event.reasoningContent,
              },
              prompts: { ...prev.prompts, widgets: event.promptPair },
            }));
            if (!userPinnedTabRef.current) setActiveTab("widgets");
          } else if (event.stage === "layout") {
            const nextLayout = event.data as LayoutPlanResult;
            setBlueprint((prev) => ({
              ...prev,
              layoutPlan: nextLayout,
              integrity: validatePipelineIntegrity(
                prev.intent,
                prev.widgetPlan,
                nextLayout,
              ),
              telemetry: { ...prev.telemetry, layout: event.telemetry },
              reasoning: {
                ...prev.reasoning,
                layout: event.reasoningContent,
              },
              prompts: { ...prev.prompts, layout: event.promptPair },
            }));
            if (!userPinnedTabRef.current) setActiveTab("layout");
          }
        } else if (event.type === "assembly_start") {
          setAssemblyStatus("running");
        } else if (event.type === "assembly_complete") {
          setAssemblyStatus("done");
          setLiveAssemblyTelemetry(event.telemetry);
          setBlueprint((prev) => ({
            ...prev,
            fusionRoute: effectiveFusionRoute,
            dataTrack: event.dataTrack,
            polish: event.polish,
            customSlot: event.customSlot,
            customSlotTelemetry: event.customSlotTelemetry,
            liveDataSources: event.liveDataSources,
            assemblyTelemetry: event.telemetry,
            polishTelemetry: event.polishTelemetry,
          }));
        } else if (event.type === "pipeline_complete") {
          completedBlueprint = true;
          setBlueprint(event.blueprint);
          setTelemetries(event.blueprint.telemetry);
          setLiveAssemblyTelemetry(event.blueprint.assemblyTelemetry);
          setAssemblyStatus("done");
          setIsRunning(false);
          setIntentDraftJson(JSON.stringify(event.blueprint.intent, null, 2));
          setWidgetDraftJson(
            JSON.stringify(event.blueprint.widgetPlan, null, 2),
          );
          if (!userPinnedTabRef.current) {
            setActiveTab("assembly");
          }
        } else if (event.type === "fact_patch_start") {
          setFactCheckRunning(true);
          setFactCheckQueries(event.queries);
        } else if (event.type === "fact_patch_complete") {
          setFactCheckRunning(false);
          setBlueprint((prev) =>
            applyWebFactPatchesToBlueprint(prev, event.report),
          );
        } else if (event.type === "error") {
          setErrorMsg(event.message);
          markRunningStagesErrored();
          setBlueprint(previousBlueprint);
        }
      };

      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          ...readBrowserConnectorHeaders(),
        };
        if (browserApiKey.trim()) {
          headers["x-ark-api-key"] = browserApiKey.trim();
        }
        const res = await fetch("/api/pipeline/stream", {
          method: "POST",
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            prompt: trimmed,
            provider: providerMode,
            hardwareScenario,
            fusionRoute: effectiveFusionRoute,
            executionMode,
            adaptiveThinking,
            llmPolish,
            enableWebFactCheck: true,
            dataModel,
            startFrom,
            overrideIntent,
            overrideWidgetPlan,
            stageConfigs,
          }),
        });

        if (!res.ok) {
          let message = `请求失败 (${res.status})`;
          try {
            const errJson = (await res.json()) as { message?: string };
            if (errJson.message) message = errJson.message;
          } catch {
            // keep default
          }
          setErrorMsg(message);
          setStatuses((prev) => ({
            intent: startFrom === "intent" ? "error" : prev.intent,
            widgets: startFrom === "widgets" ? "error" : prev.widgets,
            layout: startFrom === "layout" ? "error" : prev.layout,
          }));
          return;
        }

        if (!res.body) {
          setErrorMsg("服务端未返回可读流。");
          markRunningStagesErrored();
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            handleStreamLine(line);
          }
        }

        // Flush any remaining UTF-8 bytes & final NDJSON line without trailing newline
        buffer += decoder.decode();
        if (buffer.trim()) {
          for (const line of buffer.split("\n")) {
            handleStreamLine(line);
          }
        }

        if (!completedBlueprint && !controller.signal.aborted) {
          markRunningStagesErrored();
          setBlueprint(previousBlueprint);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setErrorMsg(
          `管线请求异常：${err instanceof Error ? err.message : String(err)}`,
        );
        markRunningStagesErrored();
        setBlueprint(previousBlueprint);
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setIsRunning(false);
          setFactCheckRunning(false);
        }
      }
    },
    [
      intentDraftJson,
      widgetDraftJson,
      providerMode,
      hardwareScenario,
      fusionRoute,
      arkConfigured,
      browserApiKey,
      executionMode,
      adaptiveThinking,
      llmPolish,
      dataModel,
      stageConfigs,
      cancelMultiHardwareRuns,
    ],
  );

  const executeAllHardwareParallel = useCallback(
    async (targetPrompt: string) => {
      const trimmed = targetPrompt.trim();
      if (!trimmed) {
        setErrorMsg("请先输入你的界面需求描述。");
        return;
      }

      if (providerMode === "ark" && !arkConfigured && !browserApiKey.trim()) {
        setErrorMsg("尚未配置 ARK_API_KEY：请先在弹窗中粘贴你的火山方舟 API Key（仅存本机浏览器）。");
        setSettingsOpen(true);
        return;
      }

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      cancelMultiHardwareRuns();

      const controllers = HARDWARE_SCENARIO_IDS.map(() => new AbortController());
      const anchorController = new AbortController();
      multiAbortControllersRef.current = [anchorController, ...controllers];

      const wallStartedAt = Date.now();
      setErrorMsg(null);
      setActiveWaveId(null);
      setIsRunning(false);
      setIsMultiHwRunning(true);
      setMultiHwWallMs(0);
      setMultiHwAnchor(null);
      setMultiHwConsistency(null);

      const makeInitialRuns = (label: string) =>
        Object.fromEntries(
          HARDWARE_SCENARIO_IDS.map((hwId) => [
            hwId,
            { status: "running" as const, stageLabel: label, latencyMs: 0 },
          ]),
        ) as Record<HardwareScenarioId, MultiHardwareRunEntry>;

      setMultiHwRuns(makeInitialRuns("锁定跨端权威事实基线…"));

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...readBrowserConnectorHeaders(),
      };
      if (browserApiKey.trim()) {
        headers["x-ark-api-key"] = browserApiKey.trim();
      }

      // Step 0: Build ONE shared canonical fact anchor before fanning out all 5 hardware platforms
      let sharedAnchor: SharedFactAnchor | undefined;
      try {
        const anchorRes = await fetch("/api/pipeline/fact-anchor", {
          method: "POST",
          headers,
          signal: anchorController.signal,
          body: JSON.stringify({
            prompt: trimmed,
            provider: providerMode,
            model: dataModel,
          }),
        });
        if (anchorRes.ok) {
          const anchorJson = (await anchorRes.json()) as {
            ok?: boolean;
            anchor?: SharedFactAnchor;
          };
          if (anchorJson.ok && anchorJson.anchor) {
            sharedAnchor = anchorJson.anchor;
            setMultiHwAnchor(anchorJson.anchor);
          }
        }
      } catch {
        if (anchorController.signal.aborted) return;
      }

      if (anchorController.signal.aborted) return;

      // Prioritize currently viewed hardware first, then remaining 4 platforms
      const activeHw = hardwareScenarioRef.current;
      const orderedHwIds: HardwareScenarioId[] = [
        activeHw,
        ...HARDWARE_SCENARIO_IDS.filter((id) => id !== activeHw),
      ];

      setMultiHwRuns(
        Object.fromEntries(
          HARDWARE_SCENARIO_IDS.map((hwId) => [
            hwId,
            {
              status: "running" as const,
              stageLabel: "阶段 01 推理中…",
              latencyMs: 0,
            },
          ]),
        ) as Record<HardwareScenarioId, MultiHardwareRunEntry>,
      );

      const runOneHardware = (
        hwId: HardwareScenarioId,
        controller: AbortController,
      ): Promise<UiBlueprint | null> =>
        new Promise<UiBlueprint | null>((resolveCore) => {
          const hwStart = Date.now();
          let finishedBp: UiBlueprint | null = null;
          let coreSettled = false;
          let timedOut = false;

          const finishCore = (bp: UiBlueprint | null) => {
            if (coreSettled) return;
            coreSettled = true;
            clearTimeout(safetyTimer);
            resolveCore(bp);
          };

          const safetyTimer = setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, 95_000);

          const updateEntry = (patch: Partial<MultiHardwareRunEntry>) => {
            if (controller.signal.aborted && !timedOut) return;
            setMultiHwRuns((prev) =>
              prev
                ? {
                    ...prev,
                    [hwId]: {
                      ...prev[hwId],
                      ...patch,
                    },
                  }
                : prev,
            );
          };

          updateEntry({ stageLabel: "阶段 01 推理中…" });

          const processLine = (rawLine: string) => {
            const clean = rawLine.trim();
            if (!clean) return;
            let event: PipelineStreamEvent;
            try {
              event = JSON.parse(clean) as PipelineStreamEvent;
            } catch {
              return;
            }
            if (event.type === "stage_complete") {
              const label =
                event.stage === "intent"
                  ? "阶段 2+3 排布中…"
                  : event.stage === "widgets"
                    ? "阶段 03 栅格中…"
                    : "阶段 04 双轨装配…";
              updateEntry({
                stageLabel: label,
                latencyMs: Math.max(1, Date.now() - hwStart),
              });
            } else if (event.type === "assembly_start") {
              updateEntry({
                stageLabel: "阶段 04 双轨装配…",
                latencyMs: Math.max(1, Date.now() - hwStart),
              });
            } else if (event.type === "pipeline_complete") {
              finishedBp = event.blueprint;
              updateEntry({
                status: "done",
                stageLabel: "完成",
                latencyMs:
                  event.blueprint.totalLatencyMs ||
                  Math.max(1, Date.now() - hwStart),
                blueprint: event.blueprint,
                error: undefined,
              });
              if (hardwareScenarioRef.current === hwId) {
                applyCompletedBlueprint(event.blueprint);
              }
              // Immediately unblock multi-hardware wall-clock & consistency audit;
              // background web fact-check patches continue streaming non-blockingly!
              finishCore(event.blueprint);
            } else if (event.type === "fact_patch_start") {
              if (hardwareScenarioRef.current === hwId) {
                setFactCheckRunning(true);
                setFactCheckQueries(event.queries);
              }
            } else if (event.type === "fact_patch_complete") {
              if (finishedBp) {
                finishedBp = applyWebFactPatchesToBlueprint(
                  finishedBp,
                  event.report,
                );
                updateEntry({
                  blueprint: finishedBp,
                });
              }
              if (hardwareScenarioRef.current === hwId) {
                setFactCheckRunning(false);
                setBlueprint((prev) =>
                  applyWebFactPatchesToBlueprint(prev, event.report),
                );
              }
            } else if (event.type === "error") {
              updateEntry({
                status: "error",
                stageLabel: "失败",
                latencyMs: Math.max(1, Date.now() - hwStart),
                error: event.message,
              });
            }
          };

          void (async () => {
            try {
              const res = await fetch("/api/pipeline/stream", {
                method: "POST",
                headers,
                signal: controller.signal,
                body: JSON.stringify({
                  prompt: trimmed,
                  provider: providerMode,
                  hardwareScenario: hwId,
                  fusionRoute,
                  executionMode,
                  adaptiveThinking,
                  llmPolish,
                  enableWebFactCheck: hwId === activeHw,
                  dataModel,
                  sharedFactAnchor: sharedAnchor,
                  startFrom: "intent",
                  stageConfigs,
                }),
              });

              if (!res.ok || !res.body) {
                let message = `HTTP ${res.status}`;
                try {
                  const errJson = (await res.json()) as { message?: string };
                  if (errJson.message) message = errJson.message;
                } catch {
                  // ignore
                }
                updateEntry({
                  status: "error",
                  stageLabel: "失败",
                  latencyMs: Math.max(1, Date.now() - hwStart),
                  error: message,
                });
                finishCore(null);
                return;
              }

              const reader = res.body.getReader();
              const decoder = new TextDecoder();
              let buffer = "";
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() ?? "";
                for (const line of lines) {
                  processLine(line);
                }
              }
              buffer += decoder.decode();
              if (buffer.trim()) {
                for (const line of buffer.split("\n")) {
                  processLine(line);
                }
              }

              if (!finishedBp && !controller.signal.aborted) {
                updateEntry({
                  status: "error",
                  stageLabel: "流中断",
                  latencyMs: Math.max(1, Date.now() - hwStart),
                  error: "连接已结束但未收到最终蓝图，请重试该端",
                });
              }
              finishCore(finishedBp);
            } catch (err) {
              if (timedOut) {
                updateEntry({
                  status: "error",
                  stageLabel: "超时",
                  latencyMs: Math.max(1, Date.now() - hwStart),
                  error: "单端生成超过 95s 超时，可点击该端重试",
                });
                finishCore(finishedBp);
                return;
              }
              if (controller.signal.aborted) {
                finishCore(null);
                return;
              }
              updateEntry({
                status: "error",
                stageLabel: "异常",
                latencyMs: Math.max(1, Date.now() - hwStart),
                error: err instanceof Error ? err.message : String(err),
              });
              finishCore(null);
            } finally {
              clearTimeout(safetyTimer);
              if (hardwareScenarioRef.current === hwId) {
                setFactCheckRunning(false);
              }
            }
          })();
        });

      try {
        // Launch all 5 hardware streams concurrently (fits inside browser 6-conn HTTP/1.1 limit, 120ms stagger to prevent Ark burst 429s)
        const MAX_PARALLEL_STREAMS = 5;
        const resultByHw: Partial<Record<HardwareScenarioId, UiBlueprint | null>> = {};
        let nextCursor = 0;

        const worker = async (workerIdx: number) => {
          if (workerIdx > 0) {
            await new Promise<void>((r) => setTimeout(r, workerIdx * 120));
          }
          while (nextCursor < orderedHwIds.length) {
            if (anchorController.signal.aborted) return;
            const myIdx = nextCursor;
            nextCursor += 1;
            const hwId = orderedHwIds[myIdx];
            const ctrlIdx = HARDWARE_SCENARIO_IDS.indexOf(hwId);
            const ctrl = controllers[ctrlIdx];
            if (!ctrl || ctrl.signal.aborted) return;
            resultByHw[hwId] = await runOneHardware(hwId, ctrl);
          }
        };

        await Promise.all(
          Array.from(
            { length: Math.min(MAX_PARALLEL_STREAMS, orderedHwIds.length) },
            (_, idx) => worker(idx),
          ),
        );

        const results = HARDWARE_SCENARIO_IDS.map(
          (hwId) => resultByHw[hwId] ?? null,
        );
        if (multiAbortControllersRef.current[0] === anchorController) {
          setMultiHwWallMs(Math.max(1, Date.now() - wallStartedAt));
          const bpMap: Partial<Record<HardwareScenarioId, UiBlueprint>> = {};
          HARDWARE_SCENARIO_IDS.forEach((hwId, idx) => {
            if (results[idx]) bpMap[hwId] = results[idx]!;
          });
          if (Object.keys(bpMap).length > 0) {
            setMultiHwConsistency(
              auditCrossHardwareConsistency(bpMap, sharedAnchor),
            );
          }

          const activeIdx = HARDWARE_SCENARIO_IDS.indexOf(
            hardwareScenarioRef.current,
          );
          const preferredBp =
            (activeIdx >= 0 ? results[activeIdx] : null) ??
            results.find((bp): bp is UiBlueprint => bp !== null) ??
            null;
          if (preferredBp) {
            const targetHw =
              preferredBp.hardwareScenario ?? hardwareScenarioRef.current;
            setHardwareScenario(targetHw);
            setDevice(HARDWARE_SCENARIOS[targetHw].defaultPreviewDevice);
            applyCompletedBlueprint(preferredBp);
          } else {
            setErrorMsg("多端并行生成均未返回结果，请检查模型配置或网络。");
          }
        }
      } finally {
        if (multiAbortControllersRef.current[0] === anchorController) {
          multiAbortControllersRef.current = [];
          setIsMultiHwRunning(false);
        }
      }
    },
    [
      providerMode,
      arkConfigured,
      browserApiKey,
      fusionRoute,
      executionMode,
      adaptiveThinking,
      llmPolish,
      dataModel,
      stageConfigs,
      cancelMultiHardwareRuns,
      applyCompletedBlueprint,
    ],
  );

  const handleSelectWidget = (widgetId: string) => {
    setSelectedWidgetId(widgetId);
    if (
      activeTab === "intent" ||
      activeTab === "prompts" ||
      activeTab === "integrity" ||
      activeTab === "markdown"
    ) {
      setActiveTab("widgets");
    }
  };

  const handleExportBlueprint = () => {
    const blob = new Blob([JSON.stringify(blueprint, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aui-blueprint-${blueprint.waveId ?? "custom"}-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExported(true);
    setTimeout(() => setExported(false), 1600);
  };

  const integrity = blueprint.integrity;
  const effectiveArkConfigured = arkConfigured || browserApiKey.trim().length > 0;
  const isDeepSeekV41Active =
    stageConfigs.widgets.model === "deepseek-v4-1-flash-261214";
  const isSeedTurboActive =
    stageConfigs.widgets.model === "doubao-seed-2-2-turbo-261215";

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top Studio Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--surface-canvas)]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--ink-primary)] text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-[16px] font-semibold tracking-tight text-[var(--ink-primary)]">
                AUI Studio
              </h1>
              <p className="text-[11px] text-[var(--ink-muted)]">
                五问拆解 · 2×2 象限壳子 · 动态 JS 算力左轨 + 25 标准组件右轨 · 7 波次实测
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-0.5"
              role="group"
              aria-label="模型运行模式"
            >
              <button
                id="provider-mock-btn"
                type="button"
                onClick={() => setProviderMode("mock")}
                className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
                  providerMode === "mock"
                    ? "bg-white text-[var(--ink-primary)] shadow-xs"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                }`}
              >
                本地波次/Mock
              </button>
              <button
                id="provider-ark-btn"
                type="button"
                onClick={() => setProviderMode("ark")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
                  providerMode === "ark"
                    ? "bg-white text-[var(--ink-primary)] shadow-xs"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    effectiveArkConfigured
                      ? "bg-[var(--status-ok)]"
                      : "bg-[var(--status-warn)]"
                  }`}
                />
                火山方舟 Ark
              </button>
            </div>

            {providerMode === "ark" ? (
              <div
                className="flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-0.5"
                role="group"
                aria-label="火山方舟模型快捷切换"
              >
                <button
                  id="quick-model-deepseek-btn"
                  type="button"
                  onClick={() => applyModelProfile("deepseek_v4_1_flash")}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                    isDeepSeekV41Active
                      ? "bg-white text-[var(--accent-cobalt)] shadow-xs"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  DeepSeek V4.1
                </button>
                <button
                  id="quick-model-turbo-btn"
                  type="button"
                  onClick={() => applyModelProfile("doubao_seed_turbo")}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                    isSeedTurboActive
                      ? "bg-white text-[var(--accent-cobalt)] shadow-xs"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Seed 2.2 Turbo
                </button>
              </div>
            ) : null}

            <button
              id="open-settings-btn"
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              模型配置
            </button>

            <button
              id="open-catalog-btn"
              type="button"
              onClick={() => setCatalogOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              <Blocks className="h-3.5 w-3.5" />
              组件目录 (25)
            </button>

            <button
              id="export-blueprint-btn"
              type="button"
              onClick={handleExportBlueprint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              {exported ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                  已导出 JSON
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  导出 Blueprint
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1560px] flex-1 flex-col gap-4 px-5 py-4">
        {/* Prompt Console + Evaluation Wave Switcher */}
        <section
          aria-label="Prompt 与实测波次"
          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(23,23,23,0.03)]"
        >
          <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-[var(--border-hairline)] pb-3">
            <span className="mr-1 text-[11.5px] font-semibold text-[var(--ink-primary)]">
              7 波次全链路实测（含动态 JS 算力与 Python 沙箱）:
            </span>
            {EVAL_WAVES.map((wave) => {
              const active = activeWaveId === wave.id;
              return (
                <button
                  key={wave.id}
                  id={`wave-${wave.id}`}
                  type="button"
                  onClick={() => loadWave(wave.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition ${
                    active
                      ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                      : "border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <span className="rounded bg-white px-1 py-0.2 font-mono text-[10px] border border-[var(--border-hairline)]">
                    {wave.shortTag}
                  </span>
                  <span>{wave.label}</span>
                </button>
              );
            })}
          </div>

          {/* Hardware Scenario Selector (drives Phase 1 reasoning & auto-syncs preview frame) */}
          <div
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2"
            role="group"
            aria-label="目标硬件场景选择"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11.5px] font-semibold text-[var(--ink-primary)]">
                目标硬件（决定生成内容）:
              </span>
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-0.5">
                {HARDWARE_SCENARIO_IDS.map((hwId) => {
                  const spec = HARDWARE_SCENARIOS[hwId];
                  const active = hardwareScenario === hwId;
                  return (
                    <button
                      key={hwId}
                      id={`hardware-${hwId}-btn`}
                      type="button"
                      onClick={() => handleSelectHardwareScenario(hwId)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
                        active
                          ? hwId === "ai_glasses_rgb"
                            ? "bg-white text-[#047857] shadow-xs ring-1 ring-[#a7f3d0]"
                            : hwId === "android_xr_glasses"
                              ? "bg-white text-teal-700 shadow-xs ring-1 ring-teal-300"
                              : hwId === "pico_os_6"
                                ? "bg-white text-sky-700 shadow-xs ring-1 ring-sky-300"
                                : hwId === "smartphone"
                                  ? "bg-white text-[var(--accent-cobalt)] shadow-xs ring-1 ring-[var(--accent-cobalt-border)]"
                                  : "bg-white text-[var(--ink-primary)] shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {hwId === "ai_glasses_rgb" ? (
                        <Glasses className="h-3.5 w-3.5" />
                      ) : hwId === "android_xr_glasses" ? (
                        <ScanEye className="h-3.5 w-3.5" />
                      ) : hwId === "pico_os_6" ? (
                        <Box className="h-3.5 w-3.5" />
                      ) : hwId === "smartphone" ? (
                        <Smartphone className="h-3.5 w-3.5" />
                      ) : (
                        <Monitor className="h-3.5 w-3.5" />
                      )}
                      <span>{spec.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
              <span id="hardware-tagline">{HARDWARE_SCENARIOS[hardwareScenario].tagline}</span>
              {(blueprint.hardwareScenario ??
                blueprint.intent.hardwareAdaptation?.hardware ??
                "default") !== hardwareScenario ? (
                <span className="rounded-full border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[10.5px] font-medium text-[#b45309]">
                  已切硬件 · 点右侧「运行」重跑 Phase 1
                </span>
              ) : null}
            </div>
          </div>

          {/* Dual-Track Fusion Route Selector (Route A Standard vs Route B Hybrid Custom Slot) */}
          <div
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2"
            role="group"
            aria-label="双轨融合路线选择"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11.5px] font-semibold text-[var(--ink-primary)]">
                双轨融合路线:
              </span>
              <div className="flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-0.5">
                <button
                  id="fusion-route-a-btn"
                  type="button"
                  onClick={() => setFusionRoute("route_a")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
                    fusionRoute === "route_a"
                      ? "bg-white text-[var(--ink-primary)] shadow-xs"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <Blocks className="h-3.5 w-3.5" />
                  <span>路线 A · 25 标准组件</span>
                </button>
                <button
                  id="fusion-route-b-btn"
                  type="button"
                  onClick={() => setFusionRoute("route_b")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
                    fusionRoute === "route_b"
                      ? "bg-white text-violet-700 shadow-xs ring-1 ring-violet-300"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>路线 B · 混合定制槽位</span>
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
              <span>
                {fusionRoute === "route_b"
                  ? "三路并发：左轨动态 JS 算力 + 右轨独立定制 HTML/CSS/JS 沙箱槽位（iframe 隔离双向联动）+ 融合优化 Agent"
                  : "稳态默认：左轨动态 JS 算力 + 右轨 25 标准组件零白屏渲染 + 并发融合优化 Polish Agent"}
              </span>
              {fusionRoute === "route_b" && !blueprint.customSlot ? (
                <span
                  id="route-b-rerun-hint"
                  className="rounded-full border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[10.5px] font-medium text-[#b45309]"
                >
                  已切路线 B · 点「运行」调用 LLM 生成定制槽位
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <div className="flex-1">
              <label
                htmlFor="prompt-input"
                className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-[var(--ink-secondary)]"
              >
                <span>用户输入 Prompt</span>
                <span className="font-mono text-[10.5px] text-[var(--ink-muted)]">
                  {providerMode === "ark"
                    ? effectiveArkConfigured
                      ? `真实调用 · ${stageConfigs.widgets.model} · ${HARDWARE_SCENARIOS[hardwareScenario].shortLabel}${browserApiKey.trim() ? " (浏览器Key)" : ""}`
                      : "未配置 ARK_API_KEY（点右上「模型配置」直接填入即可）"
                    : `本地 Mock · ${HARDWARE_SCENARIOS[hardwareScenario].shortLabel}（走 /api/pipeline/stream）`}
                </span>
              </label>
              <textarea
                id="prompt-input"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    if (isRunning || isMultiHwRunning) return;
                    void executePipeline(prompt, "intent");
                  }
                }}
                rows={2}
                placeholder="输入任意需求，切换上方硬件场景（默认 / Meta 眼镜 / Android XR / PICO OS 6 / iPhone 18 Pro），点击运行或 5 端并行对比…"
                className="w-full resize-none rounded-lg border border-[var(--border-strong)] bg-[var(--surface-canvas)] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-cobalt)] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                id="run-pipeline-btn"
                type="button"
                disabled={isRunning || isMultiHwRunning}
                onClick={() => void executePipeline(prompt, "intent")}
                className="inline-flex h-[46px] items-center justify-center gap-2 rounded-lg bg-[var(--accent-cobalt)] px-5 text-[13.5px] font-medium text-white shadow-[0_1px_2px_rgba(29,78,216,0.22)] transition hover:bg-[var(--accent-cobalt-hover)] disabled:opacity-60"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    生成中…
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    运行当前硬件
                  </>
                )}
              </button>

              <button
                id="run-all-hardware-btn"
                type="button"
                disabled={isRunning || isMultiHwRunning}
                onClick={() => void executeAllHardwareParallel(prompt)}
                className="inline-flex h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] px-4 text-[13px] font-medium text-[var(--accent-cobalt)] transition hover:bg-blue-100/80 disabled:opacity-60"
                title="先锁定 1 份跨端权威事实基线，再同时并发执行 5 大硬件平台（默认 / Meta / Android XR / PICO OS 6 / iPhone 18 Pro）并复核一致性"
              >
                {isMultiHwRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    5 端并行中 {(multiHwWallMs / 1000).toFixed(1)}s
                  </>
                ) : (
                  <>
                    <Layers className="h-4 w-4" />
                    5 端并行对比（同源事实）
                  </>
                )}
              </button>
            </div>
          </div>
        </section>

        {multiHwRuns ? (
          <section
            id="multi-hardware-results-bar"
            aria-label="5 端硬件并行耗时与事实一致性复核"
            className="rounded-xl border border-[var(--accent-cobalt-border)] bg-[var(--surface-card)] p-3.5 shadow-[0_1px_2px_rgba(23,23,23,0.03)]"
          >
            {(() => {
              const entries = HARDWARE_SCENARIO_IDS.map((id) => ({
                id,
                entry: multiHwRuns[id],
              }));
              const doneEntries = entries.filter((x) => x.entry?.status === "done");
              const serialSumMs = doneEntries.reduce(
                (acc, x) => acc + (x.entry?.latencyMs ?? 0),
                0,
              );
              const speedup =
                !isMultiHwRunning && multiHwWallMs > 0 && serialSumMs > 0
                  ? (serialSumMs / multiHwWallMs).toFixed(2)
                  : null;
              return (
                <>
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink-primary)]">
                        <Layers className="h-3.5 w-3.5 text-[var(--accent-cobalt)]" />
                        5 端并行耗时对照（点击卡片即时切换画布与检视器）
                      </span>
                      <span
                        id="multi-hw-wall-badge"
                        className="rounded-full border border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--accent-cobalt)]"
                      >
                        并行总墙钟 {(multiHwWallMs / 1000).toFixed(2)}s
                      </span>
                      {speedup ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[10.5px] text-emerald-700">
                          累计 {(serialSumMs / 1000).toFixed(2)}s · 提速 {speedup}×
                        </span>
                      ) : null}
                      {multiHwConsistency ? (
                        <span
                          id="multi-hw-consistency-badge"
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                            multiHwConsistency.discrepancies.length === 0
                              ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                              : "border-amber-300 bg-amber-50 text-amber-800"
                          }`}
                        >
                          <ShieldCheck className="h-3 w-3" />
                          跨硬件事实一致性 {multiHwConsistency.consistencyScore}/100
                        </span>
                      ) : null}
                    </div>
                    <span className="font-mono text-[10.5px] text-[var(--ink-muted)]">
                      已完成 {doneEntries.length}/{HARDWARE_SCENARIO_IDS.length} 端 · 当前查看：
                      {HARDWARE_SCENARIOS[hardwareScenario].shortLabel}
                    </span>
                  </div>

                  {multiHwAnchor || multiHwConsistency ? (
                    <div
                      id="multi-hw-fact-audit-panel"
                      className="mb-2.5 flex flex-col gap-1.5 rounded-lg border border-emerald-200/80 bg-emerald-50/45 px-3 py-2 text-[11px]"
                    >
                      {multiHwAnchor ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-900">
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                            共享权威基线（{multiHwAnchor.asOfDate} · {multiHwAnchor.latencyMs}ms）：
                          </span>
                          <span className="text-emerald-900">
                            {multiHwAnchor.coreVerdict}
                          </span>
                          {multiHwAnchor.canonicalFacts.slice(0, 5).map((f) => (
                            <span
                              key={f.key}
                              className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 font-mono text-[10px] text-emerald-800"
                            >
                              {f.label}: {f.value}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {multiHwConsistency ? (
                        <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
                          {multiHwConsistency.matchedFacts.map((m, i) => (
                            <span key={`m-${i}`} className="text-emerald-700">
                              ✓ {m}
                            </span>
                          ))}
                          {multiHwConsistency.discrepancies.map((d, i) => (
                            <span key={`d-${i}`} className="font-medium text-amber-800">
                              ⚠ {d}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                    {entries.map(({ id, entry }) => {
                      if (!entry) return null;
                      const spec = HARDWARE_SCENARIOS[id];
                      const isActive = hardwareScenario === id;
                      const bp = entry.blueprint;
                      return (
                        <button
                          key={id}
                          id={`multi-hw-card-${id}`}
                          type="button"
                          onClick={() => handleSelectHardwareScenario(id)}
                          className={`flex flex-col gap-1.5 rounded-lg border px-2.5 py-2 text-left transition ${
                            isActive
                              ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)]/55 ring-1 ring-[var(--accent-cobalt)]/30"
                              : "border-[var(--border-hairline)] bg-[var(--surface-canvas)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--ink-primary)]">
                              {id === "ai_glasses_rgb" ? (
                                <Glasses className="h-3.5 w-3.5 text-[#047857]" />
                              ) : id === "android_xr_glasses" ? (
                                <ScanEye className="h-3.5 w-3.5 text-teal-600" />
                              ) : id === "pico_os_6" ? (
                                <Box className="h-3.5 w-3.5 text-sky-600" />
                              ) : id === "smartphone" ? (
                                <Smartphone className="h-3.5 w-3.5 text-[var(--accent-cobalt)]" />
                              ) : (
                                <Monitor className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
                              )}
                              <span className="truncate">{spec.shortLabel}</span>
                            </span>
                            <span
                              data-multi-hw-latency={id}
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                entry.status === "done"
                                  ? "bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                                  : entry.status === "error"
                                    ? "bg-[var(--status-err-soft)] text-[var(--status-err)]"
                                    : "bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                              }`}
                            >
                              {entry.status === "running" ? (
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              ) : entry.status === "done" ? (
                                <CheckCircle2 className="h-2.5 w-2.5" />
                              ) : (
                                <AlertTriangle className="h-2.5 w-2.5" />
                              )}
                              {entry.latencyMs > 0
                                ? `${(entry.latencyMs / 1000).toFixed(2)}s`
                                : "运行中"}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-[var(--ink-muted)]">
                            {bp ? (
                              <>
                                <span>
                                  {bp.intent.quadrantAssessment.quadrant} ·{" "}
                                  {bp.widgetPlan.widgets.length} 控件
                                </span>
                                <span>
                                  校验 {bp.integrity.score}
                                  {bp.factVerification
                                    ? ` · 准确 ${bp.factVerification.score}`
                                    : ""}
                                </span>
                              </>
                            ) : entry.error ? (
                              <span
                                title={entry.error}
                                className="line-clamp-2 text-[var(--status-err)]"
                              >
                                {entry.stageLabel}：{entry.error}
                              </span>
                            ) : (
                              <span>{entry.stageLabel}</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </section>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-lg border border-[#fecdd3] bg-[var(--status-err-soft)] px-4 py-2.5 text-[12.5px] text-[var(--status-err)]"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          </div>
        ) : null}

        {/* 4-Stage Pipeline Stepper */}
        <StageStepper
          statuses={statuses}
          assemblyStatus={assemblyStatus}
          telemetries={telemetries}
          assemblyTelemetry={liveAssemblyTelemetry ?? blueprint.assemblyTelemetry}
          activeTab={activeTab}
          onSelectTab={handleManualTabChange}
        />

        {/* Split Debugging Workspace */}
        <div className="grid flex-1 grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-5">
            <StageInspector
              blueprint={blueprint}
              fusionRoute={fusionRoute}
              activeTab={activeTab}
              onChangeTab={handleManualTabChange}
              selectedWidgetId={selectedWidgetId}
              onSelectWidget={handleSelectWidget}
              intentDraftJson={intentDraftJson}
              widgetDraftJson={widgetDraftJson}
              onIntentDraftChange={setIntentDraftJson}
              onWidgetDraftChange={setWidgetDraftJson}
              onRerunFrom={(stage) => void executePipeline(prompt, stage)}
              isRunning={isRunning}
              stageStatuses={{ ...statuses, assembly: assemblyStatus }}
              integrity={integrity}
            />
          </div>

          <div className="xl:col-span-7">
            <section
              aria-label="预览画布"
              className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-[0_1px_2px_rgba(23,23,23,0.03)]"
            >
              {/* Right Pane Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-hairline)] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center rounded-md border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-0.5">
                    <button
                      id="preview-mode-live"
                      type="button"
                      onClick={() => setPreviewMode("live")}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                        previewMode === "live"
                          ? "bg-white text-[var(--ink-primary)] shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      实景动态 UI
                    </button>
                    <button
                      id="preview-mode-wireframe"
                      type="button"
                      onClick={() => setPreviewMode("wireframe")}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                        previewMode === "wireframe"
                          ? "bg-white text-[var(--ink-primary)] shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      12 栅格线框
                    </button>
                  </div>

                  {isRunning ? (
                    <span
                      id="live-running-badge"
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--accent-cobalt)]"
                    >
                      <Loader2 className="h-3 w-3 animate-spin" />
                      实时流式生成 · {(elapsedMs / 1000).toFixed(1)}s
                    </span>
                  ) : (
                    <>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                          integrity.valid && integrity.warnings.length === 0
                            ? "bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                            : integrity.valid
                              ? "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
                              : "bg-[var(--status-err-soft)] text-[var(--status-err)]"
                        }`}
                      >
                        {integrity.valid ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        {integrity.valid
                          ? `校验通过 ${integrity.score}分`
                          : `存在 ${integrity.errors.length} 个错误`}
                      </span>

                      <span
                        id="execution-telemetry-badge"
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]"
                      >
                        <span>
                          {blueprint.executionMode === "turbo_2hop"
                            ? "极限2跳"
                            : blueprint.executionMode === "fast_merged"
                              ? "极速合并"
                              : "分步并行"}
                        </span>
                        <span className="text-[var(--border-strong)]">·</span>
                        <span>{blueprint.llmHops}跳</span>
                        <span className="text-[var(--border-strong)]">·</span>
                        <span>{blueprint.totalLatencyMs}ms</span>
                        {blueprint.polishTelemetry?.provider === "ark" ? (
                          <>
                            <span className="text-[var(--border-strong)]">·</span>
                            <span className="text-[var(--accent-cobalt)]">LLM融合</span>
                          </>
                        ) : null}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    id="preview-viewport-label"
                    className="text-[10.5px] font-medium text-[var(--ink-muted)]"
                    title="仅切换当前画布外壳尺寸与光学/空间渲染样式，不修改蓝图内容、不重调大模型"
                  >
                    预览视口（仅换框）:
                  </span>
                  <div
                    className="flex flex-wrap items-center rounded-md border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-0.5"
                    role="group"
                    aria-label="预览视口画框切换（不重新生成内容）"
                  >
                    <button
                      id="viewport-desktop-btn"
                      type="button"
                      title="仅切宽屏 12 栅格画框，不重新生成蓝图"
                      onClick={() => setDevice("desktop")}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                        device === "desktop"
                          ? "bg-white text-[var(--ink-primary)] shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <Monitor className="h-3.5 w-3.5" />
                      宽屏
                    </button>
                    <button
                      id="viewport-glasses-btn"
                      type="button"
                      title="仅切 Meta Ray-Ban Display 光学波导画框，不重新生成蓝图"
                      onClick={() => setDevice("glasses")}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                        device === "glasses"
                          ? "bg-white text-[#047857] shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <Glasses className="h-3.5 w-3.5" />
                      Meta HUD
                    </button>
                    <button
                      id="viewport-android-xr-btn"
                      type="button"
                      title="仅切 Android XR Jetpack Glimmer 光学镜片画框，不重新生成蓝图"
                      onClick={() => setDevice("android_xr")}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                        device === "android_xr"
                          ? "bg-white text-teal-700 shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <ScanEye className="h-3.5 w-3.5" />
                      Android XR
                    </button>
                    <button
                      id="viewport-spatial-mr-btn"
                      type="button"
                      title="仅切 PICO OS 6 Cloud Crystal 空间毛玻璃窗口画框，不重新生成蓝图"
                      onClick={() => setDevice("spatial_mr")}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                        device === "spatial_mr"
                          ? "bg-white text-sky-700 shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <Box className="h-3.5 w-3.5" />
                      PICO MR
                    </button>
                    <button
                      id="viewport-mobile-btn"
                      type="button"
                      title="仅切 iPhone 18 Pro 竖屏画框，不重新生成蓝图"
                      onClick={() => setDevice("mobile")}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                        device === "mobile"
                          ? "bg-white text-[var(--accent-cobalt)] shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                      竖屏壳
                    </button>
                  </div>
                  {(() => {
                    const bpHw =
                      blueprint.hardwareScenario ??
                      blueprint.intent.hardwareAdaptation?.hardware ??
                      "default";
                    const expectedDev = HARDWARE_SCENARIOS[bpHw].defaultPreviewDevice;
                    if (device === expectedDev) return null;
                    return (
                      <span
                        id="viewport-mismatch-badge"
                        className="rounded-full border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[10px] font-medium text-[#b45309]"
                        title="当前画框与蓝图生成时的目标硬件不同；若需按新硬件重新推理生成内容，请使用上方「硬件场景」并点击运行"
                      >
                        当前为「{HARDWARE_SCENARIOS[bpHw].shortLabel}」蓝图套壳预览
                      </span>
                    );
                  })()}
                </div>
              </div>

              <div className="bg-[var(--surface-canvas)] p-4">
                {isRunning && statuses.layout !== "done" ? (
                  <div
                    id="live-progressive-stage-card"
                    className="flex min-h-[460px] flex-col justify-center gap-4 rounded-xl border border-dashed border-[var(--accent-cobalt-border)] bg-white p-6"
                  >
                    {statuses.intent === "done" || statuses.intent === "reused" ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-[var(--accent-cobalt-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-cobalt)]">
                                {QUADRANT_SHELLS[blueprint.intent.quadrantAssessment.quadrant].shortLabel}
                                {" · "}
                                {QUADRANT_SHELLS[blueprint.intent.quadrantAssessment.quadrant].shellName}
                              </span>
                              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ink-secondary)]">
                                硬件：{HARDWARE_SCENARIOS[blueprint.intent.hardwareAdaptation?.hardware ?? hardwareScenario].shortLabel}
                              </span>
                              <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                                效率 {blueprint.intent.quadrantAssessment.efficiencyScore}/10 × 内容{" "}
                                {blueprint.intent.quadrantAssessment.contentScore}/10
                              </span>
                            </div>
                            <h3 className="mt-1.5 text-[16px] font-semibold text-[var(--ink-primary)]">
                              {blueprint.intent.taskTitle}
                            </h3>
                          </div>
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-cobalt-soft)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent-cobalt)]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            正在规划控件与 12 栅格排布…
                          </span>
                        </div>

                        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5 text-[12.5px] text-[var(--ink-secondary)]">
                          <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                            阶段 01 已锁定核心问题
                          </div>
                          <div className="mt-1 text-[var(--ink-primary)]">
                            {blueprint.intent.fiveQuestions.coreProblem}
                          </div>
                          {blueprint.intent.fiveQuestions.decisionsToMake.length > 0 ? (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {blueprint.intent.fiveQuestions.decisionsToMake.map((d) => (
                                <span
                                  key={d.key}
                                  className="rounded-full border border-[var(--border-hairline)] bg-white px-2.5 py-0.5 text-[11px] text-[var(--ink-secondary)]"
                                >
                                  决策变量：{d.question}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-12 gap-3 opacity-65">
                          <div className="col-span-12 h-12 animate-pulse rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-muted)]" />
                          <div className="col-span-4 h-36 animate-pulse rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-muted)]" />
                          <div className="col-span-8 h-36 animate-pulse rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-muted)]" />
                        </div>
                      </>
                    ) : (
                      <div className="mx-auto flex max-w-md flex-col items-center gap-3 text-center">
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]">
                          <Loader2 className="h-6 w-6 animate-spin" />
                        </div>
                        <h3 className="text-[15px] font-semibold text-[var(--ink-primary)]">
                          阶段 01 运行中：五问拆解与 2×2 象限打分…
                        </h3>
                        <p className="text-[12.5px] leading-relaxed text-[var(--ink-muted)]">
                          每完成一个阶段，左侧检视器与右侧画布会立即流式更新：
                          01 五问象限坐标 → 02 控件契约 → 03 实时 12 栅格线框 → 04 实景动态 UI。
                        </p>
                      </div>
                    )}
                  </div>
                ) : isRunning ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] px-3.5 py-2 text-[12px] text-[var(--accent-cobalt)]">
                      <span className="inline-flex items-center gap-2 font-medium">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        阶段 1–3 已完成并先行渲染 12 栅格线框 · 正在生成左轨数据并灌入{" "}
                        {blueprint.widgetPlan.widgets.length} 个标准组件…
                      </span>
                      <span className="font-mono text-[11px]">
                        {(elapsedMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                    <WireframeCanvas
                      blueprint={blueprint}
                      device={device}
                      isRunning={isRunning}
                      selectedWidgetId={selectedWidgetId}
                      onSelectWidget={handleSelectWidget}
                      integrity={integrity}
                    />
                  </div>
                ) : previewMode === "live" ? (
                  <LiveUiRenderer
                    key={
                      blueprint.waveId
                        ? `${blueprint.waveId}-${waveNonce}`
                        : `${blueprint.intent.taskTitle}-${blueprint.generatedAt}`
                    }
                    blueprint={blueprint}
                    device={device}
                    fusionRouteOverride={fusionRoute}
                    selectedWidgetId={selectedWidgetId}
                    onSelectWidget={handleSelectWidget}
                    onRunRouteB={() => {
                      setFusionRoute("route_b");
                      void executePipeline(prompt, "intent", "route_b");
                    }}
                    factCheckRunning={factCheckRunning}
                    factCheckQueries={factCheckQueries}
                    onRunFactCheck={handleRunManualFactCheck}
                    isRunning={isRunning || isMultiHwRunning}
                  />
                ) : (
                  <WireframeCanvas
                    blueprint={blueprint}
                    device={device}
                    isRunning={isRunning}
                    selectedWidgetId={selectedWidgetId}
                    onSelectWidget={handleSelectWidget}
                    integrity={integrity}
                  />
                )}
              </div>
            </section>
          </div>
        </div>
      </main>

      <CatalogDrawer open={catalogOpen} onClose={() => setCatalogOpen(false)} />
      {settingsOpen ? (
        <ArkSettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          arkConfigured={arkConfigured}
          browserApiKey={browserApiKey}
          onSaveBrowserApiKey={handleSaveBrowserApiKey}
          amapConfigured={amapConfigured}
          dianpingConfigured={dianpingConfigured}
          browserAmapKey={browserAmapKey}
          browserDianpingUrl={browserDianpingUrl}
          onSaveBrowserAmapKey={handleSaveBrowserAmapKey}
          onSaveBrowserDianpingUrl={handleSaveBrowserDianpingUrl}
          baseUrl={baseUrl}
          presets={presets}
          executionMode={executionMode}
          adaptiveThinking={adaptiveThinking}
          llmPolish={llmPolish}
          dataModel={dataModel}
          onChangeExecutionMode={setExecutionMode}
          onChangeAdaptiveThinking={setAdaptiveThinking}
          onChangeLlmPolish={setLlmPolish}
          onChangeDataModel={setDataModel}
          onApplyProfile={applyModelProfile}
          stageConfigs={stageConfigs}
          onChangeStageConfig={(stage, next) =>
            setStageConfigs((prev) => ({ ...prev, [stage]: next }))
          }
        />
      ) : null}
    </div>
  );
}
