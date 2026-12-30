"use client";

import { Component, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Info,
  RotateCcw,
  ScanEye,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  CheckSquare,
  Square,
  Copy,
  Check,
  Glasses,
  Camera,
  Mic,
  Monitor,
  Smartphone,
  CloudSun,
  RefreshCw,
  Radio,
  Coins,
  Loader2,
  Minus,
  Plus,
  ChevronDown,
  ChevronUp,
  Calendar,
  Clock,
  PanelBottomOpen,
  ScanLine,
  X,
  Eye,
  EyeOff,
  Upload,
  ZoomIn,
  ArrowUpDown,
  Filter,
  Link2,
} from "lucide-react";
import { InteractiveMap2D } from "@/components/studio/InteractiveMap2D";
import { CustomSlotSandbox } from "@/components/studio/CustomSlotSandbox";
import {
  AppleComparisonCardGrid,
  AppleComparisonTable,
} from "@/components/studio/AppleComparisonViews";
import {
  fetchClientFx,
  fetchClientImages,
  fetchClientImagesBatch,
  fetchClientWeather,
} from "@/lib/connectors/client-tools";
import { detectTargetCities } from "@/lib/connectors/city-detect";
import { buildItemImageQuery } from "@/lib/connectors/image-search";
import type {
  LiveFxResponse,
  LiveWeatherResponse,
  WebImageResult,
} from "@/lib/connectors/types";
import type {
  MapStopInput,
  MapWaterFeatureInput,
} from "@/lib/runtime/map-projection";
import {
  matchesFocusedEntity,
  resolveReactiveWidgetData,
  type ReactiveWidgetMeta,
} from "@/lib/runtime/reactive-bridge";
import type { FusionRoute } from "@/lib/schemas/runtime";
import {
  GLASSES_BG_SCENES,
  GLASSES_BG_SCENE_IDS,
  GLASSES_BLEND_MODES,
  GLASSES_BLEND_MODE_LABELS,
  HARDWARE_SCENARIOS,
  detectGlassesBgScene,
  isOpticalHudDevice,
  isSpatialMrDevice,
  type GlassesBgSceneId,
  type GlassesBlendMode,
  type PreviewDeviceMode,
} from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import {
  computeWidgetPriorityMap,
  filterVisiblePrioritySections,
} from "@/lib/pipeline/priority-engine";
import {
  computeLiveWidgetDataWithMeta,
  detectComputeHandledKeysByWidget,
  parseStateMap,
  parseWidgetDataMap,
} from "@/lib/runtime/compute-engine";
import { buildColocatedLayoutBlocks } from "@/lib/runtime/control-colocation";
import { auditControlEffectiveness } from "@/lib/runtime/control-effectiveness";
import type { LayoutSlot } from "@/lib/schemas/layout";
import type { UiBlueprint } from "@/lib/schemas/pipeline";
import type { WidgetSpec } from "@/lib/schemas/widgets";

interface LiveUiRendererProps {
  blueprint: UiBlueprint;
  device: PreviewDeviceMode;
  fusionRouteOverride?: FusionRoute;
  selectedWidgetId: string | null;
  onSelectWidget: (widgetId: string) => void;
  onRunRouteB?: () => void;
  factCheckRunning?: boolean;
  factCheckQueries?: string[];
  onRunFactCheck?: () => void;
  isRunning?: boolean;
}

const ACCENT_HEX: Record<string, string> = {
  cobalt: "#1d4ed8",
  emerald: "#047857",
  amber: "#b45309",
  slate: "#334155",
};

const ACCENT_SOFT: Record<string, string> = {
  cobalt: "#eef3ff",
  emerald: "#ecfdf5",
  amber: "#fffbeb",
  slate: "#f1f5f9",
};

const DONUT_FALLBACK_COLORS = [
  "#1d4ed8",
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
];

function asArray<T>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

function asRecordArray(val: unknown): Array<Record<string, unknown>> {
  return Array.isArray(val)
    ? val.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item),
      )
    : [];
}

function asFiniteNum(val: unknown, fallback: number): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  if (typeof val === "string" && val.trim() !== "") {
    const cleaned = val.trim().replace(/,/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function isSafeImageUrl(val: unknown): val is string {
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  return (
    /^https:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  );
}

interface DisclosureGroupData {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  content?: string;
  details: Array<{ label: string; value: string }>;
  defaultOpen: boolean;
}

interface ActiveSheetData {
  title: string;
  summary?: string;
  groups: DisclosureGroupData[];
}

class WidgetErrorBoundary extends Component<
  { widgetTitle: string; children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { widgetTitle: string; children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(err: Error) {
    return {
      hasError: true,
      message: err?.message || "组件数据格式异常",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11.5px] text-amber-900">
          <div className="font-semibold">
            「{this.props.widgetTitle}」渲染降级保护
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-amber-800">
            {this.state.message}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface SliderItem {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

interface KpiMetric {
  label: string;
  value: string;
  delta?: string;
  tone?: "accent" | "positive" | "warning" | "neutral";
}

interface ChartPoint {
  label: string;
  value: number;
  secondary?: number;
}

interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function LiveUiRenderer({
  blueprint,
  device,
  fusionRouteOverride,
  selectedWidgetId,
  onSelectWidget,
  onRunRouteB,
  factCheckRunning,
  factCheckQueries,
  onRunFactCheck,
  isRunning,
}: LiveUiRendererProps) {
  const effectiveFusionRoute: FusionRoute =
    fusionRouteOverride ?? blueprint.fusionRoute ?? "route_a";
  const activeCustomSlot =
    effectiveFusionRoute === "route_b" ? (blueprint.customSlot ?? null) : null;
  const needsRouteBRun =
    effectiveFusionRoute === "route_b" && !blueprint.customSlot;
  const priorityMap = useMemo(
    () =>
      computeWidgetPriorityMap(
        blueprint.intent,
        blueprint.widgetPlan,
        blueprint.layoutPlan,
      ),
    [blueprint.intent, blueprint.widgetPlan, blueprint.layoutPlan],
  );
  const webFactStatusById = useMemo(() => {
    const map = new Map<
      string,
      NonNullable<UiBlueprint["webFactCheck"]>["widgetStatuses"][number]
    >();
    for (const s of blueprint.webFactCheck?.widgetStatuses ?? []) {
      map.set(s.widgetId, s);
    }
    return map;
  }, [blueprint.webFactCheck]);
  const initialStateMap = useMemo(
    () => parseStateMap(blueprint.dataTrack.initialState),
    [blueprint.dataTrack.initialState],
  );
  const baseWidgetData = useMemo(
    () => parseWidgetDataMap(blueprint.dataTrack.widgetData),
    [blueprint.dataTrack.widgetData],
  );

  const [state, setState] = useState<Record<string, unknown>>(initialStateMap);
  const [disclosureOpenMap, setDisclosureOpenMap] = useState<Record<string, boolean>>({});
  const [activeSheet, setActiveSheet] = useState<ActiveSheetData | null>(null);
  const [selectedMediaMap, setSelectedMediaMap] = useState<Record<string, number>>({});
  const [failedImgUrls, setFailedImgUrls] = useState<Record<string, boolean>>({});
  const [gallerySearchInputs, setGallerySearchInputs] = useState<Record<string, string>>({});
  const [galleryLiveImages, setGalleryLiveImages] = useState<
    Record<
      string,
      {
        loading: boolean;
        error: string | null;
        query: string;
        providerLabel: string | null;
        images: WebImageResult[];
      }
    >
  >({});
  const [lightboxMedia, setLightboxMedia] = useState<{
    title: string;
    subtitle?: string;
    imageUrl: string;
    sourceLabel?: string;
    sourceUrl?: string;
  } | null>(null);
  const [activeMapStop, setActiveMapStop] = useState<string | null>(null);
  const [focusedEntity, setFocusedEntity] = useState<{
    name: string;
    sourceWidgetId: string;
    seq: number;
  } | null>(null);
  const [hoveredControlId, setHoveredControlId] = useState<string | null>(null);
  const [livePulse, setLivePulse] = useState<{
    stateKey: string;
    stateKeys: string[];
    seq: number;
  } | null>(null);
  const pulseSeqRef = useRef(0);
  const focusSeqRef = useRef(0);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [resetNotice, setResetNotice] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const defaultGlassesScene = useMemo(
    () => detectGlassesBgScene(blueprint.prompt, blueprint.intent.taskTitle),
    [blueprint.prompt, blueprint.intent.taskTitle],
  );
  const [glassesScene, setGlassesScene] = useState<GlassesBgSceneId | "custom">(
    defaultGlassesScene,
  );
  const [customGlassesBgUrl, setCustomGlassesBgUrl] = useState<string | null>(null);
  const [glassesBlendMode, setGlassesBlendMode] =
    useState<GlassesBlendMode>("screen");
  const [glassesBlurPx, setGlassesBlurPx] = useState<number>(8);
  const [glassesBrightness, setGlassesBrightness] = useState<number>(52);
  const [spatialPassthroughOn, setSpatialPassthroughOn] = useState<boolean>(true);
  const [spatialBlurPx, setSpatialBlurPx] = useState<number>(10);
  const [spatialBrightness, setSpatialBrightness] = useState<number>(58);
  const [spatialScene, setSpatialScene] = useState<GlassesBgSceneId | "custom">("spatial_room");
  const [showHardwareIntro, setShowHardwareIntro] = useState<boolean>(false);
  const customBgInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (customGlassesBgUrl) {
        URL.revokeObjectURL(customGlassesBgUrl);
      }
    };
  }, [customGlassesBgUrl]);

  const activeGlassesBgUrl =
    glassesScene === "custom"
      ? customGlassesBgUrl
      : GLASSES_BG_SCENES[glassesScene].imageUrl;
  const hasGlassesPhoto = Boolean(activeGlassesBgUrl);

  const activeSpatialBgUrl =
    spatialScene === "custom"
      ? customGlassesBgUrl
      : GLASSES_BG_SCENES[spatialScene].imageUrl;

  useEffect(() => {
    if (!activeSheet && !lightboxMedia) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveSheet(null);
        setLightboxMedia(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSheet, lightboxMedia]);

  const computeOutcome = useMemo(
    () =>
      computeLiveWidgetDataWithMeta(
        blueprint.dataTrack.computeProfile,
        state,
        baseWidgetData,
        blueprint.dataTrack.computeScript,
      ),
    [
      blueprint.dataTrack.computeProfile,
      blueprint.dataTrack.computeScript,
      state,
      baseWidgetData,
    ],
  );

  const computeHandledKeysByWidget = useMemo(
    () =>
      detectComputeHandledKeysByWidget(
        blueprint.dataTrack.computeProfile,
        initialStateMap,
        baseWidgetData,
        blueprint.dataTrack.computeScript,
        blueprint.widgetPlan.widgets,
      ),
    [
      blueprint.dataTrack.computeProfile,
      blueprint.dataTrack.computeScript,
      initialStateMap,
      baseWidgetData,
      blueprint.widgetPlan.widgets,
    ],
  );

  const detectedCities = useMemo(
    () => detectTargetCities(blueprint.prompt, blueprint.intent, 3),
    [blueprint.prompt, blueprint.intent],
  );
  const detectedCity = detectedCities[0] ?? null;

  const [autoHydratedImages, setAutoHydratedImages] = useState<
    Record<string, { imageUrl: string; sourceLabel: string; sourceUrl?: string }>
  >({});

  useEffect(() => {
    let cancelled = false;
    const batch: Array<{ id: string; query: string }> = [];
    for (const w of blueprint.widgetPlan.widgets) {
      if (w.componentType !== "media_gallery") continue;
      if (priorityMap[w.id]?.tier !== "P1") continue;
      const payload = baseWidgetData[w.id];
      const rawItems = asRecordArray(payload?.items);
      rawItems.forEach((it, idx) => {
        if (isSafeImageUrl(it.imageUrl)) return;
        const itemId = String(it.id ?? `media-${idx}`);
        const cacheKey = `${w.id}:${itemId}`;
        const title = String(it.title ?? "").trim();
        if (!title) return;
        const explicitQ =
          typeof it.searchQuery === "string" && it.searchQuery.trim()
            ? it.searchQuery.trim()
            : buildItemImageQuery(title, detectedCity ?? undefined);
        if (!explicitQ) return;
        batch.push({ id: cacheKey, query: explicitQ });
      });
    }
    if (batch.length === 0) return;

    void fetchClientImagesBatch(batch.slice(0, 8))
      .then(({ results }) => {
        if (cancelled || Object.keys(results).length === 0) return;
        setAutoHydratedImages((prev) => ({ ...prev, ...results }));
      })
      .catch(() => {
        // non-blocking enhancement
      });
    return () => {
      cancelled = true;
    };
  }, [blueprint.widgetPlan.widgets, baseWidgetData, detectedCity, priorityMap]);

  const isWeatherBlueprint = useMemo(() => {
    const combined = `${blueprint.prompt} ${blueprint.intent.taskTitle} ${blueprint.intent.taskDomain}`;
    const mentionsWeather = /天气|气温|降雨|带伞|穿衣|气象|weather|forecast/i.test(combined);
    if (!mentionsWeather) return false;
    // Avoid clobbering multi-day itinerary/budget workbenches that only mention weather in passing
    const hasMapOrTimeline = blueprint.widgetPlan.widgets.some(
      (w) =>
        w.componentType === "map_route_placeholder" ||
        w.componentType === "timeline_schedule",
    );
    return !hasMapOrTimeline;
  }, [
    blueprint.prompt,
    blueprint.intent.taskTitle,
    blueprint.intent.taskDomain,
    blueprint.widgetPlan.widgets,
  ]);

  const fxCurrency = useMemo(() => {
    const combined = `${blueprint.prompt} ${blueprint.intent.taskTitle}`;
    if (/东京|京都|大阪|日本|日元|JPY/i.test(combined)) return "JPY";
    if (/台北|台湾|台币|TWD/i.test(combined)) return "TWD";
    if (/香港|港币|HKD/i.test(combined)) return "HKD";
    if (/新加坡|SGD/i.test(combined)) return "SGD";
    if (/美国|美元|USD|汇率/i.test(combined)) return "USD";
    return null;
  }, [blueprint.prompt, blueprint.intent.taskTitle]);

  const [weatherCityInput, setWeatherCityInput] = useState(
    detectedCity ?? "台北",
  );
  const [liveWeather, setLiveWeather] = useState<{
    fetchedCity: string | null;
    data: LiveWeatherResponse | null;
    loading: boolean;
    error: string | null;
    latencyMs: number;
  }>({ fetchedCity: null, data: null, loading: false, error: null, latencyMs: 0 });

  const [liveFx, setLiveFx] = useState<{
    data: LiveFxResponse | null;
    loading: boolean;
    error: string | null;
  }>({ data: null, loading: false, error: null });

  const handleFetchLiveWeather = async (cityOverride?: string) => {
    if (liveWeather.loading) return;
    const target = (cityOverride ?? weatherCityInput).trim() || "台北";
    if (cityOverride !== undefined) setWeatherCityInput(cityOverride);
    setLiveWeather((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const { data, latencyMs } = await fetchClientWeather(target);
      setLiveWeather({
        fetchedCity: target,
        data,
        loading: false,
        error: null,
        latencyMs,
      });
    } catch (err) {
      setLiveWeather((prev) => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : "实时天气查询失败",
      }));
    }
  };

  const handleFetchLiveFx = async () => {
    if (liveFx.loading) return;
    setLiveFx((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const { data } = await fetchClientFx("CNY");
      setLiveFx({ data, loading: false, error: null });
    } catch (err) {
      setLiveFx((prev) => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : "汇率查询失败",
      }));
    }
  };

  const handleFetchGalleryImages = async (widgetId: string, query: string) => {
    const cleanQuery = query.trim();
    if (!cleanQuery) return;
    setGallerySearchInputs((prev) => ({ ...prev, [widgetId]: cleanQuery }));
    setGalleryLiveImages((prev) => ({
      ...prev,
      [widgetId]: {
        loading: true,
        error: null,
        query: cleanQuery,
        providerLabel: prev[widgetId]?.providerLabel ?? null,
        images: prev[widgetId]?.images ?? [],
      },
    }));
    try {
      const { data } = await fetchClientImages(cleanQuery, 4);
      setGalleryLiveImages((prev) => ({
        ...prev,
        [widgetId]: {
          loading: false,
          error: data.images.length === 0 ? `未检索到「${cleanQuery}」实景图，请尝试更短关键词` : null,
          query: cleanQuery,
          providerLabel: data.providerLabel,
          images: data.images,
        },
      }));
      setSelectedMediaMap((prev) => ({ ...prev, [widgetId]: 0 }));
    } catch (err) {
      setGalleryLiveImages((prev) => ({
        ...prev,
        [widgetId]: {
          loading: false,
          error: err instanceof Error ? err.message : "Web 图片检索失败",
          query: cleanQuery,
          providerLabel: null,
          images: prev[widgetId]?.images ?? [],
        },
      }));
    }
  };

  // Overlay live weather API response + checklist-to-ring reactivity bridge
  const liveData = useMemo(() => {
    const base = computeOutcome.data;
    const patched: Record<string, Record<string, unknown>> = { ...base };
    let mutated = false;

    if (isWeatherBlueprint && liveWeather.data) {
      mutated = true;
      const w = liveWeather.data;
      const forecastBullets = w.daily.map(
        (d) =>
          `${d.date}：${d.condition}，${d.minC}~${d.maxC}°C（降水概率 ${d.precipProbPct}%）`,
      );
      const latHem = w.lat >= 0 ? "N" : "S";
      const lngHem = w.lng >= 0 ? "E" : "W";
      const coordLabel = `${Math.abs(w.lat).toFixed(2)}°${latHem}, ${Math.abs(w.lng).toFixed(2)}°${lngHem}`;
      const patchedTypes = new Set<string>();

      for (const widget of blueprint.widgetPlan.widgets) {
        if (patchedTypes.has(widget.componentType)) continue;
        if (widget.componentType === "header_summary") {
          patchedTypes.add(widget.componentType);
          patched[widget.id] = {
            ...(patched[widget.id] ?? {}),
            title: `${w.resolvedName} 实时天气与穿衣建议`,
            subtitle: `真实联网数据（${w.providerLabel} · 观测 ${w.observedAt}）`,
            tags: [
              w.condition,
              `${w.tempC}°C`,
              w.rainWarning ? "建议带伞" : "无需带伞",
            ],
          };
        } else if (widget.componentType === "kpi_metric_row") {
          patchedTypes.add(widget.componentType);
          patched[widget.id] = {
            metrics: [
              {
                label: "实测气温",
                value: `${w.tempC}°C`,
                delta: `体感 ${w.feelsLikeC}°C`,
                tone: "accent",
              },
              {
                label: "天气与降水",
                value: w.condition,
                delta: `降水 ${w.precipProbPct}%`,
                tone: w.rainWarning ? "warning" : "positive",
              },
              {
                label: "湿度 / 风速",
                value: `${w.humidityPct}%`,
                delta: `${w.windKmh} km/h`,
                tone: "neutral",
              },
              {
                label: "今日温差",
                value: w.daily[0]
                  ? `${w.daily[0].minC}~${w.daily[0].maxC}°C`
                  : `${Math.round(w.tempC)}°C`,
                delta: w.provider === "amap" ? "高德实况" : "Open-Meteo",
                tone: "neutral",
              },
            ],
          };
        } else if (widget.componentType === "alert_callout") {
          patchedTypes.add(widget.componentType);
          patched[widget.id] = {
            severity: w.rainWarning ? "warning" : "info",
            title: w.rainWarning
              ? `${w.resolvedName} 实况降水提醒（${w.precipProbPct}%）`
              : `${w.resolvedName} 实况降水风险低（${w.precipProbPct}%）`,
            message: w.umbrellaAdvice,
          };
        } else if (widget.componentType === "markdown_brief") {
          patchedTypes.add(widget.componentType);
          patched[widget.id] = {
            heading: `${w.resolvedName} 实时穿衣与未来 3 日预报`,
            bullets: [w.clothingAdvice, ...forecastBullets],
            conclusion: `实时来源：${w.providerLabel}（经纬度 ${coordLabel}）`,
          };
        } else if (widget.componentType === "key_value_details") {
          patchedTypes.add(widget.componentType);
          patched[widget.id] = {
            pairs: [
              { label: "实测城市", value: w.resolvedName, hint: w.providerLabel },
              { label: "当前气温 / 体感", value: `${w.tempC}°C / ${w.feelsLikeC}°C` },
              { label: "湿度 / 风速", value: `${w.humidityPct}% · ${w.windKmh} km/h` },
              { label: "带伞建议", value: w.rainWarning ? "建议带伞" : "无需带伞", hint: `降水概率 ${w.precipProbPct}%` },
              { label: "穿衣建议", value: w.clothingAdvice },
            ],
          };
        }
      }
    }

    // Bridge checklist completion percentage into bound gauge_activity_ring widgets if computeScript did not already patch them
    const alreadyPatched = new Set(computeOutcome.patchedWidgets);
    for (const widget of blueprint.widgetPlan.widgets) {
      if (
        widget.componentType !== "gauge_activity_ring" ||
        alreadyPatched.has(widget.id)
      ) {
        continue;
      }
      const boundCheckKey = widget.readsState.find(
        (rk) => typeof state[`${rk}_pct`] === "number",
      );
      if (!boundCheckKey) continue;
      const pct = asFiniteNum(state[`${boundCheckKey}_pct`], 0);
      const count = asFiniteNum(state[`${boundCheckKey}_count`], 0);
      const total = asFiniteNum(state[`${boundCheckKey}_total`], 1);
      const cur = patched[widget.id] ?? {};
      const existingRings = asRecordArray(cur.rings);
      if (existingRings.length > 0) {
        mutated = true;
        patched[widget.id] = {
          ...cur,
          centerValue: `${pct}%`,
          rings: existingRings.map((r, idx) =>
            idx === 0
              ? {
                  ...r,
                  value: pct,
                  max: 100,
                  displayValue: `${count}/${total} 项`,
                }
              : r,
          ),
        };
      }
    }

    // Overlay verified Web Fact-Check hot-patches for static factual widgets (or while state matches initial defaults)
    if (blueprint.webFactCheck && blueprint.webFactCheck.patches.length > 0) {
      const stateUntouched =
        JSON.stringify(state) === JSON.stringify(initialStateMap);
      const widgetById = new Map(
        blueprint.widgetPlan.widgets.map((w) => [w.id, w]),
      );
      for (const patch of blueprint.webFactCheck.patches) {
        const w = widgetById.get(patch.widgetId);
        if (!w) continue;
        if (w.readsState.length > 0 && !stateUntouched) continue;
        try {
          const parsed = JSON.parse(patch.patchedPayloadJson) as unknown;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            mutated = true;
            patched[patch.widgetId] = parsed as Record<string, unknown>;
          }
        } catch {
          // ignore invalid patch payload
        }
      }
    }

    return mutated ? patched : base;
  }, [
    computeOutcome.data,
    computeOutcome.patchedWidgets,
    isWeatherBlueprint,
    liveWeather.data,
    blueprint.widgetPlan.widgets,
    blueprint.webFactCheck,
    initialStateMap,
    state,
  ]);

  const isMetaHud = device === "glasses";
  const isAndroidXrHud = device === "android_xr";
  const isOpticalHud = isOpticalHudDevice(device);
  const isSpatialMr = isSpatialMrDevice(device);
  const isDarkSurface = isOpticalHud || isSpatialMr;
  const hasHardwareIntroChrome =
    isOpticalHud || isSpatialMr || device === "mobile";
  const accent = isAndroidXrHud
    ? "#34d399"
    : isSpatialMr
      ? "#38bdf8"
      : isMetaHud
        ? "#52a9ff"
        : (ACCENT_HEX[blueprint.polish.accent] ?? "#1d4ed8");
  const accentSoft = isAndroidXrHud
    ? "rgba(52, 211, 153, 0.2)"
    : isSpatialMr
      ? "rgba(56, 189, 248, 0.2)"
      : isMetaHud
        ? "rgba(82, 169, 255, 0.2)"
        : (ACCENT_SOFT[blueprint.polish.accent] ?? "#eef3ff");
  const shell = QUADRANT_SHELLS[blueprint.intent.quadrantAssessment.quadrant];
  const isInlineCard =
    blueprint.layoutPlan.viewport === "inline_card" ||
    blueprint.intent.quadrantAssessment.quadrant === "Q4_CARD";
  const isEditorial = blueprint.polish.surfaceTone === "editorial";

  const widgetMap = useMemo(
    () => new Map(blueprint.widgetPlan.widgets.map((w) => [w.id, w])),
    [blueprint.widgetPlan.widgets],
  );

  const triggerPulseForKeys = (keys: string[]) => {
    const cleanKeys = keys.filter(Boolean);
    if (cleanKeys.length === 0) return;
    pulseSeqRef.current += 1;
    setLivePulse({
      stateKey: cleanKeys[0],
      stateKeys: cleanKeys,
      seq: pulseSeqRef.current,
    });
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = setTimeout(() => {
      setLivePulse(null);
    }, 760);
  };

  const triggerPulseForKey = (key: string) => {
    triggerPulseForKeys([key]);
  };

  const updateState = (key: string, value: unknown) => {
    setState((prev) => ({ ...prev, [key]: value }));
    triggerPulseForKey(key);
  };

  const updateStateMany = (keys: string[], value: unknown) => {
    const unique = Array.from(new Set(keys.filter(Boolean)));
    if (unique.length === 0) return;
    setState((prev) => {
      const next = { ...prev };
      for (const k of unique) next[k] = value;
      return next;
    });
    triggerPulseForKeys(unique);
  };

  /**
   * Resolves the canonical primary key and all synced write keys for a toggle/tab control
   * so `widget.writesState[0]` and `payload.stateKey` NEVER drift apart across 2+ controls.
   */
  const resolveControlStateKeys = (
    widget: WidgetSpec,
    payloadKey: unknown,
    fallbackKey: string,
  ): { primaryKey: string; writeKeys: string[] } => {
    const rawPayloadKey =
      typeof payloadKey === "string" && payloadKey.trim()
        ? payloadKey.trim()
        : "";
    const declaredWrite = widget.writesState[0]?.trim() || "";
    const primaryKey =
      rawPayloadKey &&
      (widget.writesState.length === 0 || widget.writesState.includes(rawPayloadKey))
        ? rawPayloadKey
        : declaredWrite || rawPayloadKey || fallbackKey;
    const writeKeys = Array.from(
      new Set([primaryKey, rawPayloadKey, ...widget.writesState].filter(Boolean)),
    );
    return { primaryKey, writeKeys };
  };

  const controlResetValueMap = useMemo(() => {
    const OVERVIEW_OPT_RE =
      /^(all|全部|全部类型|全部预算|全部城市|全部日期|全部项目|全部维度|不限|默认|default|综合|综合排序|对比|横评|双城|两地|两地对比|总览|全览|compare|both|overview|all_days|all_cities|any|\*)$/i;
    const map: Record<string, unknown> = {};

    const registerReset = (
      keys: string[],
      options: Array<{ value: string; label: string }>,
    ) => {
      const overviewOpt = options.find(
        (o) =>
          OVERVIEW_OPT_RE.test(o.value.trim()) ||
          OVERVIEW_OPT_RE.test(o.label.trim()),
      );
      for (const k of keys) {
        const cleanKey = k.trim();
        if (!cleanKey) continue;
        if (overviewOpt) {
          map[cleanKey] = overviewOpt.value;
        } else if (Object.prototype.hasOwnProperty.call(initialStateMap, cleanKey)) {
          map[cleanKey] = initialStateMap[cleanKey];
        } else if (options[0]?.value !== undefined) {
          map[cleanKey] = options[0].value;
        }
      }
    };

    for (const w of blueprint.widgetPlan.widgets) {
      const payload = baseWidgetData[w.id];
      if (!payload) continue;
      const payloadKey =
        typeof payload.stateKey === "string" && payload.stateKey.trim()
          ? payload.stateKey.trim()
          : "";
      const keys = Array.from(
        new Set([payloadKey, ...w.writesState].filter(Boolean)),
      );
      if (w.componentType === "segmented_toggle" && Array.isArray(payload.options)) {
        registerReset(
          keys,
          asRecordArray(payload.options).map((o) => ({
            value: String(o.value ?? o.id ?? ""),
            label: String(o.label ?? o.value ?? ""),
          })),
        );
      } else if (w.componentType === "tab_switcher" && Array.isArray(payload.tabs)) {
        registerReset(
          keys,
          asRecordArray(payload.tabs).map((t) => ({
            value: String(t.id ?? t.value ?? ""),
            label: String(t.label ?? t.title ?? ""),
          })),
        );
      } else if (w.componentType === "filter_bar" && Array.isArray(payload.facets)) {
        asRecordArray(payload.facets).forEach((f, idx) => {
          const fk = String(f.key ?? f.stateKey ?? w.writesState[idx] ?? "").trim();
          const fKeys = Array.from(
            new Set([fk, w.writesState[idx] ?? ""].filter(Boolean)),
          );
          registerReset(
            fKeys,
            asRecordArray(f.options).map((o) => ({
              value: String(o.value ?? ""),
              label: String(o.label ?? o.value ?? ""),
            })),
          );
        });
      } else if (
        w.componentType === "date_time_picker" &&
        Array.isArray(payload.quickPresets)
      ) {
        registerReset(
          keys,
          asRecordArray(payload.quickPresets).map((p) => ({
            value: String(p.value ?? ""),
            label: String(p.label ?? p.value ?? ""),
          })),
        );
      }
    }
    return map;
  }, [blueprint.widgetPlan.widgets, baseWidgetData, initialStateMap]);

  const clearFilterKeys = (keys: string[]) => {
    if (keys.length === 0) return;
    setState((prev) => {
      const next = { ...prev };
      for (const k of keys) {
        if (Object.prototype.hasOwnProperty.call(controlResetValueMap, k)) {
          next[k] = controlResetValueMap[k];
        } else if (Object.prototype.hasOwnProperty.call(initialStateMap, k)) {
          next[k] = initialStateMap[k];
        } else {
          next[k] = "all";
        }
      }
      return next;
    });
    triggerPulseForKeys(keys);
  };

  const selectionStateKeys = useMemo(() => {
    const keys: string[] = [];
    for (const s of blueprint.widgetPlan.stateModel) {
      if (
        /(selected|active|focused|current)(shop|store|item|place|spot|restaurant|target|entity)/i.test(
          s.key,
        )
      ) {
        keys.push(s.key);
      }
    }
    return keys;
  }, [blueprint.widgetPlan.stateModel]);

  const toggleFocusedEntity = (rawName: string, sourceWidgetId: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    const isSame =
      focusedEntity !== null &&
      matchesFocusedEntity(focusedEntity.name, [clean]);
    if (isSame) {
      setFocusedEntity(null);
      setActiveMapStop(null);
      return;
    }
    focusSeqRef.current += 1;
    setFocusedEntity({
      name: clean,
      sourceWidgetId,
      seq: focusSeqRef.current,
    });
    setActiveMapStop(clean);
    if (selectionStateKeys.length > 0) {
      setState((prev) => {
        const next = { ...prev };
        for (const k of selectionStateKeys) next[k] = clean;
        return next;
      });
      triggerPulseForKey(selectionStateKeys[0]);
    }
  };

  const resetAll = () => {
    setState(initialStateMap);
    setDisclosureOpenMap({});
    setActiveSheet(null);
    setSelectedMediaMap({});
    setGalleryLiveImages({});
    setLightboxMedia(null);
    setActiveMapStop(null);
    setFocusedEntity(null);
    setHoveredControlId(null);
    setLivePulse(null);
    setLiveWeather({
      fetchedCity: null,
      data: null,
      loading: false,
      error: null,
      latencyMs: 0,
    });
    setLiveFx({ data: null, loading: false, error: null });
    setWeatherCityInput(detectedCity ?? "台北");
    setResetNotice(true);
    setTimeout(() => setResetNotice(false), 1200);
  };

  const copySummary = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 1400);
    } catch {
      // clipboard unavailable in headless sandbox
    }
  };

  const renderReactiveMetaStrip = (meta: ReactiveWidgetMeta | null) => {
    if (
      !meta ||
      (!meta.activeSortLabel &&
        meta.activeFilterTokens.length === 0 &&
        !meta.emptyByFilter)
    ) {
      return null;
    }
    return (
      <div
        data-reactive-status="true"
        onClick={(e) => e.stopPropagation()}
        className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px]"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {meta.activeSortLabel ? (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
              style={{ backgroundColor: accentSoft, color: accent }}
            >
              <ArrowUpDown className="h-2.5 w-2.5" />
              {meta.activeSortLabel}
            </span>
          ) : null}
          {meta.activeFilterTokens.length > 0 ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${
                isDarkSurface
                  ? "border-white/20 bg-white/8 text-[var(--ink-secondary)]"
                  : "border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)]"
              }`}
            >
              <Filter className="h-2.5 w-2.5" style={{ color: accent }} />
              {meta.activeFilterTokens.join(" · ")}（{meta.visibleCount}/{meta.totalCount}）
            </span>
          ) : null}
        </div>
        {meta.filterStateKeys.length > 0 ? (
          <button
            type="button"
            onClick={() => clearFilterKeys(meta.filterStateKeys)}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            显示全部
          </button>
        ) : null}
      </div>
    );
  };

  const renderWidget = (
    widget: WidgetSpec,
    options?: { compactDocked?: boolean; slotColSpan?: number },
  ) => {
    const rawData =
      controlEffectiveness.prunedControlPayloads[widget.id] ??
      liveData[widget.id] ??
      {};
    const { data, meta: reactiveMeta } = resolveReactiveWidgetData(
      widget,
      rawData,
      state,
      blueprint.widgetPlan.widgets,
      liveData,
      computeHandledKeysByWidget[widget.id],
    );

    switch (widget.componentType) {
      case "header_summary": {
        const tags = asArray<unknown>(data.tags)
          .map((t) => String(t ?? "").trim())
          .filter(Boolean);
        return (
          <div className="flex flex-col gap-2">
            <h3
              className={`font-semibold tracking-tight text-[var(--ink-primary)] ${
                isEditorial || isOpticalHud ? "text-[18px]" : "text-[15.5px]"
              }`}
            >
              {typeof data.title === "string" && data.title.trim()
                ? data.title
                : widget.title}
            </h3>
            {data.subtitle ? (
              <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                {String(data.subtitle)}
              </p>
            ) : null}
            {tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {tags.map((tag, idx) => (
                  <span
                    key={`${tag}-${idx}`}
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    style={{ backgroundColor: accentSoft, color: accent }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        );
      }

      case "kpi_metric_row": {
        const rawMetrics = asRecordArray(data.metrics).length > 0
          ? asRecordArray(data.metrics)
          : asRecordArray(data.items);
        const metrics: KpiMetric[] = rawMetrics.map((m, idx) => ({
          label: String(m.label ?? `指标 ${idx + 1}`),
          value: String(m.value ?? "-"),
          delta: m.delta !== undefined && m.delta !== null ? String(m.delta) : undefined,
          tone:
            m.tone === "accent" ||
            m.tone === "positive" ||
            m.tone === "warning" ||
            m.tone === "neutral"
              ? m.tone
              : "neutral",
        }));
        const cols =
          device === "mobile" || isOpticalHud || metrics.length <= 2
            ? "grid-cols-2"
            : metrics.length <= 3
              ? "grid-cols-3"
              : "grid-cols-4";
        return (
          <div className="flex flex-col">
            {renderReactiveMetaStrip(reactiveMeta)}
            <div className={`grid gap-2.5 ${cols}`}>
              {metrics.map((m, idx) => (
                <div
                  key={`${m.label}-${idx}`}
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2.5"
                >
                  <div className="text-[10.5px] leading-snug text-[var(--ink-muted)]">
                    {m.label}
                  </div>
                  <div
                    className={`mt-1 font-mono font-semibold tracking-tight ${
                      isOpticalHud ? "text-[20px]" : "text-[16px]"
                    }`}
                    style={{
                      color:
                        m.tone === "accent"
                          ? accent
                          : m.tone === "positive"
                            ? "var(--status-ok)"
                            : m.tone === "warning"
                              ? "var(--status-warn)"
                              : "var(--ink-primary)",
                    }}
                  >
                    {m.value}
                  </div>
                  {m.delta ? (
                    <div className="mt-0.5 text-[10.5px] text-[var(--ink-secondary)]">
                      {m.delta}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case "parameter_slider": {
        const rawSliders = asRecordArray(data.sliders);
        const sliders: SliderItem[] =
          rawSliders.length > 0
            ? rawSliders.map((s, idx) => {
                const rawMin = asFiniteNum(s.min, 0);
                const rawMax = asFiniteNum(s.max, rawMin + 100);
                const min = Math.min(rawMin, rawMax);
                const max = rawMax > min ? rawMax : min + 1;
                const rawStep = asFiniteNum(s.step, 1);
                return {
                  key: String(s.key ?? s.stateKey ?? `slider_${idx}`),
                  label: String(s.label ?? `参数 ${idx + 1}`),
                  min,
                  max,
                  step: rawStep > 0 ? rawStep : 1,
                  unit: s.unit ? String(s.unit) : undefined,
                };
              })
            : typeof data.key === "string" || typeof data.stateKey === "string"
              ? (() => {
                  const rawMin = asFiniteNum(data.min, 0);
                  const rawMax = asFiniteNum(data.max, rawMin + 100);
                  const min = Math.min(rawMin, rawMax);
                  const max = rawMax > min ? rawMax : min + 1;
                  const rawStep = asFiniteNum(data.step, 1);
                  return [
                    {
                      key: String(data.key ?? data.stateKey),
                      label: String(data.label ?? widget.title),
                      min,
                      max,
                      step: rawStep > 0 ? rawStep : 1,
                      unit: data.unit ? String(data.unit) : undefined,
                    },
                  ];
                })()
              : [];
        return (
          <div className="flex flex-col gap-3.5">
            {sliders.map((s, idx) => {
              const current = asFiniteNum(state[s.key], s.min);
              const span = s.max - s.min;
              const pct =
                span > 0
                  ? Math.min(100, Math.max(0, ((current - s.min) / span) * 100))
                  : 0;
              const displayValue =
                s.unit === "元" && current >= 10000
                  ? `${(current / 10000).toFixed(current % 10000 === 0 ? 0 : 1)} 万`
                  : `${current}${s.unit ? ` ${s.unit}` : ""}`;
              const sliderDomId = `live-slider-${s.key}`;
              return (
                <div key={`${s.key}-${idx}`} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <label
                      htmlFor={sliderDomId}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-[var(--ink-secondary)]"
                    >
                      {s.label}
                    </label>
                    <span
                      className="font-mono text-[12px] font-semibold"
                      style={{ color: accent }}
                    >
                      {displayValue}
                    </span>
                  </div>
                  <input
                    id={sliderDomId}
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={current}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => updateState(s.key, Number(e.target.value))}
                    className="h-2 w-full cursor-pointer appearance-none rounded-full bg-[#e6e3da]"
                    style={{
                      accentColor: accent,
                      background: `linear-gradient(to right, ${accent} ${pct}%, #e6e3da ${pct}%)`,
                    }}
                  />
                  <div className="flex justify-between font-mono text-[10px] text-[var(--ink-muted)]">
                    <span>{s.min}</span>
                    <span>{s.max}</span>
                  </div>
                </div>
              );
            })}
          </div>
        );
      }

      case "tab_switcher": {
        const { writeKeys } = resolveControlStateKeys(
          widget,
          data.stateKey,
          "activeDay",
        );
        const tabs = asRecordArray(data.tabs).map((t, idx) => ({
          id: String(t.id ?? t.value ?? `tab_${idx}`),
          label: String(t.label ?? t.title ?? `标签 ${idx + 1}`),
        }));
        const rawActiveVal =
          writeKeys
            .map((k) => state[k])
            .find((v) => v !== undefined && v !== null && String(v).trim() !== "") ??
          tabs[0]?.id ??
          "";
        const activeValStr = String(rawActiveVal);
        const matchedIdx = tabs.findIndex(
          (t) => t.id === activeValStr || t.label === activeValStr,
        );
        const activeIdx = matchedIdx >= 0 ? matchedIdx : 0;
        const activeTabId = tabs[activeIdx]?.id ?? activeValStr;
        const isCompact = Boolean(options?.compactDocked);
        const useEqualGrid = tabs.length >= 2 && tabs.length <= 4 && !isCompact;
        return (
          <div
            role="tablist"
            aria-label={widget.title}
            data-hig-segmented="tab_switcher"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (tabs.length < 2) return;
              if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
                e.preventDefault();
                e.stopPropagation();
                const nextIdx =
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? tabs.length - 1
                      : (activeIdx + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
                const nextTab = tabs[nextIdx];
                if (nextTab) updateStateMany(writeKeys, nextTab.id);
              }
            }}
            className={`${
              useEqualGrid ? "grid w-full" : "inline-flex flex-wrap"
            } items-center rounded-[10px] p-[3px] ${
              isDarkSurface
                ? "border border-white/15 bg-white/[0.07]"
                : "bg-black/[0.055]"
            }`}
            style={
              useEqualGrid
                ? { gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }
                : undefined
            }
          >
            {tabs.map((tab, idx) => {
              const active = activeTabId === tab.id;
              const showRightDivider =
                !active &&
                idx < tabs.length - 1 &&
                tabs[idx + 1]?.id !== activeTabId;
              return (
                <div
                  key={`${tab.id}-${idx}`}
                  className="relative flex min-w-0 flex-1 items-center"
                >
                  <button
                    id={`live-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateStateMany(writeKeys, tab.id);
                    }}
                    className={`w-full truncate rounded-[7.5px] font-medium transition-all duration-150 ${
                      isCompact
                        ? "px-2.5 py-1 text-[11px]"
                        : device === "mobile"
                          ? "min-h-[36px] px-2.5 py-1.5 text-[12px]"
                          : "min-h-[32px] px-3 py-1 text-[12px]"
                    } ${
                      active
                        ? isDarkSurface
                          ? "border font-semibold"
                          : "bg-white font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.12),0_0.5px_1px_rgba(0,0,0,0.06)]"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                    style={
                      active
                        ? isDarkSurface
                          ? {
                              backgroundColor: accentSoft,
                              borderColor: accent,
                              color: accent,
                            }
                          : { color: accent }
                        : undefined
                    }
                  >
                    {tab.label}
                  </button>
                  {showRightDivider ? (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none h-3.5 w-px shrink-0 ${
                        isDarkSurface ? "bg-white/15" : "bg-black/12"
                      }`}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        );
      }

      case "segmented_toggle": {
        const { primaryKey: stateKey, writeKeys } = resolveControlStateKeys(
          widget,
          data.stateKey,
          "strategy",
        );
        const optionsList = asRecordArray(data.options).map((o, idx) => ({
          value: String(o.value ?? o.id ?? `opt_${idx}`),
          label: String(o.label ?? o.value ?? `选项 ${idx + 1}`),
        }));
        const rawActiveVal =
          writeKeys
            .map((k) => state[k])
            .find((v) => v !== undefined && v !== null && String(v).trim() !== "") ??
          optionsList[0]?.value ??
          "";
        const activeValStr = String(rawActiveVal);
        const matchedIdx = optionsList.findIndex(
          (o) => o.value === activeValStr || o.label === activeValStr,
        );
        const activeIdx = matchedIdx >= 0 ? matchedIdx : 0;
        const activeOptVal = optionsList[activeIdx]?.value ?? activeValStr;
        const isCompact = Boolean(options?.compactDocked);
        const useEqualGrid = optionsList.length >= 2 && optionsList.length <= 4;
        return (
          <div
            role="radiogroup"
            aria-label={widget.title}
            data-hig-segmented="segmented_toggle"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (optionsList.length < 2) return;
              if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
                e.preventDefault();
                e.stopPropagation();
                const nextIdx =
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? optionsList.length - 1
                      : (activeIdx + (e.key === "ArrowRight" ? 1 : -1) + optionsList.length) % optionsList.length;
                const nextOpt = optionsList[nextIdx];
                if (nextOpt) updateStateMany(writeKeys, nextOpt.value);
              }
            }}
            className={`${
              useEqualGrid ? (isCompact ? "inline-grid" : "grid w-full") : "flex flex-wrap"
            } items-center rounded-[10px] p-[3px] ${
              isDarkSurface
                ? "border border-white/15 bg-white/[0.07]"
                : "bg-black/[0.055]"
            }`}
            style={
              useEqualGrid
                ? {
                    gridTemplateColumns: `repeat(${optionsList.length}, minmax(0, 1fr))`,
                  }
                : undefined
            }
          >
            {optionsList.map((opt, idx) => {
              const active = activeOptVal === opt.value;
              const showRightDivider =
                !active &&
                idx < optionsList.length - 1 &&
                optionsList[idx + 1]?.value !== activeOptVal;
              return (
                <div
                  key={`${opt.value}-${idx}`}
                  className="relative flex min-w-0 items-center"
                >
                  <button
                    id={`live-toggle-${stateKey}-${opt.value}`}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    tabIndex={active ? 0 : -1}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateStateMany(writeKeys, opt.value);
                    }}
                    className={`w-full truncate whitespace-nowrap rounded-[7.5px] font-medium transition-all duration-150 ${
                      isCompact
                        ? "px-2.5 py-1 text-[11px]"
                        : device === "mobile"
                          ? "min-h-[38px] px-2 py-1.5 text-[11.5px]"
                          : "min-h-[32px] px-2.5 py-1 text-[11.5px]"
                    } ${
                      active
                        ? isDarkSurface
                          ? "border font-semibold"
                          : "bg-white font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.12),0_0.5px_1px_rgba(0,0,0,0.06)]"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                    style={
                      active
                        ? isDarkSurface
                          ? {
                              backgroundColor: accentSoft,
                              borderColor: accent,
                              color: accent,
                            }
                          : { color: accent }
                        : undefined
                    }
                  >
                    {opt.label}
                  </button>
                  {showRightDivider ? (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none h-3.5 w-px shrink-0 ${
                        isDarkSurface ? "bg-white/15" : "bg-black/12"
                      }`}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        );
      }

      case "filter_bar": {
        const rawFacets = asRecordArray(data.facets).map((f, idx) => ({
          key: String(
            f.key ?? f.stateKey ?? widget.writesState[idx] ?? `facet_${idx}`,
          ),
          label: String(f.label ?? `筛选 ${idx + 1}`),
          options: asRecordArray(f.options).map((o, oIdx) => ({
            value: String(o.value ?? `opt_${oIdx}`),
            label: String(o.label ?? o.value ?? `选项 ${oIdx + 1}`),
          })),
        }));
        const declaredFacetKeySet = new Set(rawFacets.map((item) => item.key));
        const facets = rawFacets.map((f, idx) => {
          const declaredWrite = widget.writesState[idx]?.trim() || "";
          const writeKeys =
            declaredWrite &&
            (declaredWrite === f.key || !declaredFacetKeySet.has(declaredWrite))
              ? Array.from(new Set([f.key, declaredWrite]))
              : [f.key];
          return { ...f, writeKeys };
        });
        const dirtyFacetKeys = Array.from(
          new Set(
            facets
              .filter((f) => {
                const rawVal =
                  f.writeKeys
                    .map((k) => state[k])
                    .find(
                      (v) => v !== undefined && v !== null && String(v).trim() !== "",
                    ) ??
                  f.options[0]?.value ??
                  "";
                const cur = String(rawVal);
                const defaultVal = String(
                  controlResetValueMap[f.key] ??
                    initialStateMap[f.key] ??
                    f.options[0]?.value ??
                    "",
                );
                return cur !== defaultVal;
              })
              .flatMap((f) => f.writeKeys),
          ),
        );
        return (
          <div
            data-hig-scope-bar="true"
            className="flex flex-wrap items-center justify-between gap-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {facets.map((f, idx) => {
                const rawCurrent =
                  f.writeKeys
                    .map((k) => state[k])
                    .find(
                      (v) => v !== undefined && v !== null && String(v).trim() !== "",
                    ) ??
                  f.options[0]?.value ??
                  "all";
                const rawCurrentStr = String(rawCurrent);
                const matchedOpt = f.options.find(
                  (o) => o.value === rawCurrentStr || o.label === rawCurrentStr,
                );
                const currentVal = matchedOpt?.value ?? rawCurrentStr;
                const useScopePills =
                  f.options.length > 0 &&
                  f.options.length <= 4 &&
                  f.options.every((o) => o.label.length <= 10);
                return (
                  <div
                    key={`${f.key}-${idx}`}
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                      {f.label}
                    </span>
                    {useScopePills ? (
                      <div
                        role="radiogroup"
                        aria-label={f.label}
                        className="flex flex-wrap items-center gap-1"
                      >
                        {f.options.map((opt, oIdx) => {
                          const active = currentVal === opt.value;
                          return (
                            <button
                              key={`${opt.value}-${oIdx}`}
                              id={`live-filter-${f.key}-${opt.value}`}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={(e) => {
                                e.stopPropagation();
                                updateStateMany(f.writeKeys, opt.value);
                              }}
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                                device === "mobile" ? "min-h-[32px]" : ""
                              } ${
                                active
                                  ? "font-semibold"
                                  : isDarkSurface
                                    ? "border-white/15 bg-white/[0.04] text-[var(--ink-secondary)] hover:border-white/30"
                                    : "border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                              }`}
                              style={
                                active
                                  ? {
                                      backgroundColor: accentSoft,
                                      borderColor: accent,
                                      color: accent,
                                    }
                                  : undefined
                              }
                            >
                              {active ? <Check className="h-2.5 w-2.5 shrink-0" /> : null}
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <select
                        id={`live-filter-select-${f.key}`}
                        aria-label={f.label}
                        value={currentVal}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateStateMany(f.writeKeys, e.target.value)}
                        className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition focus:outline-none ${
                          isDarkSurface
                            ? "border-white/20 bg-[var(--surface-muted)] text-[var(--ink-primary)]"
                            : "border-[var(--border-strong)] bg-white text-[var(--ink-primary)] shadow-2xs"
                        }`}
                      >
                        {f.options.map((opt, oIdx) => (
                          <option key={`${opt.value}-${oIdx}`} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
            {dirtyFacetKeys.length > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  clearFilterKeys(dirtyFacetKeys);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                重置筛选
              </button>
            ) : null}
          </div>
        );
      }

      case "bar_line_chart": {
        const series: ChartPoint[] = asRecordArray(data.series).map((s, idx) => ({
          label: String(s.label ?? `#${idx + 1}`),
          value: asFiniteNum(s.value, 0),
          secondary:
            s.secondary !== undefined && s.secondary !== null
              ? asFiniteNum(s.secondary, 0)
              : undefined,
        }));
        const rawLegend = asArray<unknown>(data.legend).map((l) => String(l ?? ""));
        const legend = rawLegend.length > 0 ? rawLegend : ["主指标", "对照"];
        const maxVal = Math.max(
          1,
          ...series.flatMap((s) => [Math.max(0, s.value), Math.max(0, s.secondary ?? 0)]),
        );
        const hasSecondary = series.some(
          (s) => s.secondary !== undefined && s.secondary !== 0,
        );
        const svgW = 420;
        const svgH = 156;
        const padL = 16;
        const padB = 30;
        const padT = 18;
        const plotW = svgW - padL * 2;
        const plotH = svgH - padT - padB;
        const groupW = plotW / Math.max(1, series.length);

        return (
          <div className="flex flex-col gap-1.5">
            {renderReactiveMetaStrip(reactiveMeta)}
            {data.subtitle ? (
              <div className="text-[11px] text-[var(--ink-muted)]">
                {String(data.subtitle)}
              </div>
            ) : null}
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full" aria-hidden="true">
              <line
                x1={padL}
                y1={padT + plotH}
                x2={svgW - padL}
                y2={padT + plotH}
                stroke="#e0ddd4"
                strokeWidth="1"
              />
              {series.map((pt, i) => {
                const cx = padL + i * groupW + groupW / 2;
                const barW = hasSecondary ? Math.min(28, groupW * 0.3) : Math.min(40, groupW * 0.45);
                const h1 = (Math.max(0, pt.value) / maxVal) * plotH;
                const secVal = pt.secondary ?? 0;
                const h2 = (Math.max(0, secVal) / maxVal) * plotH;
                return (
                  <g key={`${pt.label}-${i}`}>
                    <rect
                      x={hasSecondary ? cx - barW - 2 : cx - barW / 2}
                      y={padT + plotH - h1}
                      width={barW}
                      height={Math.max(2, h1)}
                      rx="3"
                      fill={accent}
                    />
                    <text
                      x={hasSecondary ? cx - barW / 2 - 2 : cx}
                      y={padT + plotH - h1 - 4}
                      textAnchor="middle"
                      fontSize="9"
                      fill="#4e4c46"
                    >
                      {Math.abs(pt.value) >= 10000
                        ? `${(pt.value / 10000).toFixed(1)}w`
                        : pt.value}
                    </text>
                    {hasSecondary ? (
                      <>
                        <rect
                          x={cx + 2}
                          y={padT + plotH - h2}
                          width={barW}
                          height={Math.max(2, h2)}
                          rx="3"
                          fill="#93b4fa"
                        />
                        <text
                          x={cx + barW / 2 + 2}
                          y={padT + plotH - h2 - 4}
                          textAnchor="middle"
                          fontSize="8.5"
                          fill="#78746c"
                        >
                          {Math.abs(secVal) >= 10000
                            ? `${(secVal / 10000).toFixed(1)}w`
                            : secVal}
                        </text>
                      </>
                    ) : null}
                    <text
                      x={cx}
                      y={svgH - 10}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#52504b"
                    >
                      {pt.label}
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="flex items-center gap-4 text-[10.5px] text-[var(--ink-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: accent }} />
                {legend[0]}
              </span>
              {hasSecondary && legend[1] ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#93b4fa]" />
                  {legend[1]}
                </span>
              ) : null}
            </div>
          </div>
        );
      }

      case "donut_breakdown_chart": {
        const segments: DonutSegment[] = asRecordArray(data.segments).map((seg, idx) => ({
          label: String(seg.label ?? `项 ${idx + 1}`),
          value: Math.max(0, asFiniteNum(seg.value, 0)),
          color:
            typeof seg.color === "string" && seg.color.trim()
              ? seg.color.trim()
              : DONUT_FALLBACK_COLORS[idx % DONUT_FALLBACK_COLORS.length],
        }));
        const rawSum = segments.reduce((s, seg) => s + seg.value, 0);
        const total = rawSum > 0 ? rawSum : 1;
        const radius = 36;
        const circumference = 2 * Math.PI * radius;
        const arcs = segments.map((seg, idx) => {
          const prevSum = segments
            .slice(0, idx)
            .reduce((s, item) => s + item.value, 0);
          return {
            seg,
            dash: (seg.value / total) * circumference,
            offset: (prevSum / total) * circumference,
          };
        });

        return (
          <div className="flex flex-col">
            {renderReactiveMetaStrip(reactiveMeta)}
            <div className="flex flex-wrap items-center justify-center gap-5 py-1">
              <div className="relative h-[108px] w-[108px]">
                <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
                  {rawSum === 0 ? (
                    <circle
                      cx="50"
                      cy="50"
                      r={radius}
                      fill="none"
                      stroke="#e5e3dc"
                      strokeWidth="12"
                    />
                  ) : null}
                  {arcs.map(({ seg, dash, offset }, idx) => (
                    <circle
                      key={`${seg.label}-${idx}`}
                      cx="50"
                      cy="50"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="12"
                      strokeDasharray={`${dash} ${circumference}`}
                      strokeDashoffset={-offset}
                    />
                  ))}
                </svg>
                {data.centerValue ? (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-mono text-[13px] font-semibold text-[var(--ink-primary)]">
                      {String(data.centerValue)}
                    </span>
                    <span className="text-[9.5px] text-[var(--ink-muted)]">
                      {String(data.centerLabel ?? "")}
                    </span>
                  </div>
                ) : null}
              </div>
              <div className="flex flex-col gap-1.5 text-[11.5px]">
                {segments.map((seg, idx) => (
                  <div key={`${seg.label}-${idx}`} className="flex items-center justify-between gap-4">
                    <span className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)]">
                      <span
                        className="h-2.5 w-2.5 rounded-sm"
                        style={{ backgroundColor: seg.color }}
                      />
                      {seg.label}
                    </span>
                    <span className="font-mono text-[11px] font-medium text-[var(--ink-primary)]">
                      {seg.value} ({rawSum > 0 ? ((seg.value / rawSum) * 100).toFixed(0) : "0"}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      }

      case "comparison_table": {
        const columns = asArray<unknown>(data.columns).map((c) => String(c ?? ""));
        const rows = asRecordArray(data.rows).map((row, idx) => {
          const dimension = String(row.dimension ?? row.label ?? `项 ${idx + 1}`);
          const rawVals = asArray<unknown>(row.values).map((v) => String(v ?? ""));
          const values =
            columns.length > 1 &&
            rawVals.length === columns.length &&
            rawVals[0]?.trim() === dimension.trim()
              ? rawVals.slice(1)
              : rawVals;
          return { dimension, values };
        });
        const highlightCol = typeof data.highlightCol === "number" ? data.highlightCol : -1;
        return (
          <AppleComparisonTable
            widgetId={widget.id}
            columns={columns}
            rows={rows}
            highlightCol={highlightCol}
            accent={accent}
            accentSoft={accentSoft}
            isDarkSurface={isDarkSurface}
            isCompactViewport={device === "mobile" || isOpticalHud}
            focusedEntityName={focusedEntity?.name}
            onToggleFocus={toggleFocusedEntity}
            reactiveMeta={reactiveMeta}
            renderReactiveMetaStrip={renderReactiveMetaStrip}
            clearFilterKeys={clearFilterKeys}
          />
        );
      }

      case "timeline_schedule": {
        const stateKey =
          (typeof data.stateKey === "string" && data.stateKey.trim()) ||
          widget.readsState[0] ||
          "activeDay";
        const activeVal = String(state[stateKey] ?? data.activeDay ?? "");
        const daysMap =
          data.days && typeof data.days === "object" && !Array.isArray(data.days)
            ? (data.days as Record<string, unknown>)
            : undefined;
        const pickDayItems = (val: unknown) => {
          const direct = asRecordArray(val);
          if (direct.length > 0) return direct;
          if (val && typeof val === "object" && !Array.isArray(val)) {
            return asRecordArray((val as Record<string, unknown>).items);
          }
          return [];
        };
        const resolvedItems = asRecordArray(data.items);
        const activeDayItems = daysMap && activeVal ? pickDayItems(daysMap[activeVal]) : [];
        const fallbackDayItems = daysMap ? pickDayItems(Object.values(daysMap)[0]) : [];
        const rawItems =
          resolvedItems.length > 0 || reactiveMeta?.emptyByFilter
            ? resolvedItems
            : activeDayItems.length > 0
              ? activeDayItems
              : fallbackDayItems;
        const items = rawItems.map((it, idx) => ({
          time: String(it.time ?? `#${idx + 1}`),
          title: String(it.title ?? "行程节点"),
          location: it.location ? String(it.location) : undefined,
          duration: it.duration ? String(it.duration) : undefined,
          note: it.note ? String(it.note) : undefined,
        }));
        return (
          <div className="flex flex-col gap-2.5">
            {renderReactiveMetaStrip(reactiveMeta)}
            {items.length === 0 && reactiveMeta?.emptyByFilter ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--border-strong)] px-3 py-2.5 text-[11.5px] text-[var(--ink-muted)]">
                <span>当前筛选条件下暂无匹配的行程节点</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    clearFilterKeys(reactiveMeta.filterStateKeys);
                  }}
                  className="shrink-0 rounded-full border border-[var(--border-strong)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--ink-primary)]"
                >
                  显示全部
                </button>
              </div>
            ) : (
              items.map((item, idx) => (
                <div key={`${item.time}-${item.title}-${idx}`} className="flex gap-3">
                  <div className="w-12 shrink-0 pt-1 font-mono text-[11px] font-semibold" style={{ color: accent }}>
                    {item.time}
                  </div>
                  <div className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {item.title}
                      </span>
                      {item.duration ? (
                        <span className="shrink-0 font-mono text-[10px] text-[var(--ink-muted)]">
                          {item.duration}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {item.location ? `${item.location} · ` : ""}
                      {item.note ?? ""}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        );
      }

      case "map_route_placeholder": {
        const stateKey =
          (typeof data.stateKey === "string" && data.stateKey.trim()) ||
          widget.readsState[0] ||
          "activeDay";
        const activeVal = String(state[stateKey] ?? data.activeDay ?? "");
        const routesMap =
          data.routes && typeof data.routes === "object" && !Array.isArray(data.routes)
            ? (data.routes as Record<string, unknown>)
            : undefined;
        const resolvedStops = asArray<MapStopInput>(data.stops);
        const activeStops = routesMap && activeVal ? asArray<MapStopInput>(routesMap[activeVal]) : [];
        const fallbackStops = routesMap ? asArray<MapStopInput>(Object.values(routesMap)[0]) : [];
        const stops =
          resolvedStops.length > 0
            ? resolvedStops
            : activeStops.length > 0
              ? activeStops
              : fallbackStops;
        const waterFeatures = Array.isArray(data.waterFeatures)
          ? (data.waterFeatures as MapWaterFeatureInput[])
          : undefined;
        const mapWriteKey =
          (typeof data.selectStateKey === "string" && data.selectStateKey.trim()) ||
          widget.writesState[0] ||
          undefined;
        return (
          <div className="flex flex-col">
            {renderReactiveMetaStrip(reactiveMeta)}
            <InteractiveMap2D
              centerLabel={String(data.centerLabel ?? "2D 空间动线")}
              stops={stops}
              waterFeatures={waterFeatures}
              accent={accent}
              device={device}
              focusedStopName={focusedEntity?.name ?? null}
              focusedStopSeq={focusedEntity?.seq ?? 0}
              onSelectStop={(stop) => {
                toggleFocusedEntity(stop.name, widget.id);
                if (mapWriteKey) {
                  updateState(mapWriteKey, stop.name);
                }
              }}
            />
          </div>
        );
      }

      case "checklist_panel": {
        const seenIds = new Set<string>();
        const items = asRecordArray(data.items).map((item, idx) => {
          const baseId =
            typeof item.id === "string" && item.id.trim()
              ? item.id.trim()
              : `chk-${idx}`;
          const uniqueId = seenIds.has(baseId) ? `${baseId}-${idx}` : baseId;
          seenIds.add(uniqueId);
          return {
            id: uniqueId,
            label: String(item.label ?? item.title ?? `清单项 ${idx + 1}`),
            checked: Boolean(item.checked),
          };
        });
        const stateKey =
          (typeof data.stateKey === "string" && data.stateKey.trim()) ||
          widget.writesState[0] ||
          `checklist_${widget.id}`;
        const rawStored = state[stateKey];
        const checkedIdSet = Array.isArray(rawStored)
          ? new Set(rawStored.map((v) => String(v)))
          : new Set(items.filter((it) => it.checked).map((it) => it.id));
        const checkedCount = items.filter((it) => checkedIdSet.has(it.id)).length;
        const totalCount = items.length;
        const pct = Math.round((checkedCount / Math.max(1, totalCount)) * 100);

        return (
          <div className="flex flex-col gap-2">
            {totalCount > 0 ? (
              <div
                data-checklist-progress={widget.id}
                className="flex flex-col gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[var(--ink-secondary)]">
                    完成进度：{checkedCount} / {totalCount} 项
                  </span>
                  <span
                    className="font-mono font-semibold tabular-nums"
                    style={{ color: pct === 100 ? "var(--status-ok)" : accent }}
                  >
                    {pct}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: pct === 100 ? "var(--status-ok)" : accent,
                    }}
                  />
                </div>
              </div>
            ) : null}

            {items.map((item, idx) => {
              const checked = checkedIdSet.has(item.id);
              return (
                <button
                  key={`${widget.id}:${item.id}`}
                  id={`live-check-${widget.id}-${idx}`}
                  type="button"
                  aria-pressed={checked}
                  onClick={(e) => {
                    e.stopPropagation();
                    setState((prev) => {
                      const prevVal = prev[stateKey];
                      const nextSet = Array.isArray(prevVal)
                        ? new Set(prevVal.map((v) => String(v)))
                        : new Set(items.filter((it) => it.checked).map((it) => it.id));
                      if (nextSet.has(item.id)) {
                        nextSet.delete(item.id);
                      } else {
                        nextSet.add(item.id);
                      }
                      const nextIds = Array.from(nextSet);
                      const activeChecked = items.filter((it) =>
                        nextSet.has(it.id),
                      ).length;
                      return {
                        ...prev,
                        [stateKey]: nextIds,
                        [`${stateKey}_count`]: activeChecked,
                        [`${stateKey}_total`]: items.length,
                        [`${stateKey}_pct`]: Math.round(
                          (activeChecked / Math.max(1, items.length)) * 100,
                        ),
                      };
                    });
                    triggerPulseForKey(stateKey);
                  }}
                  className="flex items-center gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-left text-[12px] transition hover:border-[var(--border-strong)]"
                >
                  {checked ? (
                    <CheckSquare className="h-4 w-4 shrink-0 text-[#047857]" />
                  ) : (
                    <Square className="h-4 w-4 shrink-0 text-[#b4b0a5]" />
                  )}
                  <span
                    className={
                      checked
                        ? "text-[var(--ink-muted)] line-through"
                        : "text-[var(--ink-primary)]"
                    }
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        );
      }

      case "item_card_grid": {
        const items = asRecordArray(data.items).map((it, idx) => ({
          title: String(it.title ?? `条目 ${idx + 1}`),
          subtitle: String(it.subtitle ?? ""),
          badge: it.badge ? String(it.badge) : undefined,
          tags: asArray<unknown>(it.tags)
            .map((t) => String(t ?? "").trim())
            .filter(Boolean),
        }));
        return (
          <AppleComparisonCardGrid
            widgetId={widget.id}
            items={items}
            accent={accent}
            accentSoft={accentSoft}
            isDarkSurface={isDarkSurface}
            isCompactViewport={device === "mobile" || isOpticalHud}
            focusedEntityName={focusedEntity?.name}
            onToggleFocus={toggleFocusedEntity}
            reactiveMeta={reactiveMeta}
            renderReactiveMetaStrip={renderReactiveMetaStrip}
            clearFilterKeys={clearFilterKeys}
          />
        );
      }

      case "calendar_agenda": {
        const rawDays = asArray<unknown>(data.days).map((d) => String(d ?? "")).filter(Boolean);
        const days = rawDays.length > 0 ? rawDays : ["周一", "周二", "周三", "周四", "周五"];
        const events = asRecordArray(data.events).map((ev) => ({
          day: String(ev.day ?? ""),
          timeRange: String(ev.timeRange ?? ""),
          title: String(ev.title ?? "日程"),
          track: String(ev.track ?? ""),
          owner: String(ev.owner ?? ""),
          conflict: Boolean(ev.conflict),
        }));
        return (
          <div className={`grid gap-2 ${device === "mobile" || isOpticalHud ? "grid-cols-1" : "grid-cols-5"}`}>
            {days.map((day, dIdx) => {
              const dayEvents = events.filter((ev) => ev.day === day);
              return (
                <div
                  key={`${day}-${dIdx}`}
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2"
                >
                  <div className="mb-1.5 text-center text-[11px] font-semibold text-[var(--ink-secondary)]">
                    {day}
                  </div>
                  <div className="space-y-1.5">
                    {dayEvents.length === 0 ? (
                      <div className="py-3 text-center text-[10px] text-[var(--ink-muted)]">
                        无日程
                      </div>
                    ) : (
                      dayEvents.map((ev, eIdx) => (
                        <div
                          key={`${ev.day}-${ev.timeRange}-${ev.title}-${eIdx}`}
                          className={`rounded-md border p-1.5 text-[10.5px] ${
                            ev.conflict
                              ? "border-[#fca5a5] bg-[#fef2f2]"
                              : "border-[var(--border-hairline)] bg-white"
                          }`}
                        >
                          <div className="font-mono text-[9.5px] text-[var(--ink-muted)]">
                            {ev.timeRange}
                          </div>
                          <div className="mt-0.5 font-medium text-[var(--ink-primary)]">
                            {ev.title}
                          </div>
                          <div className="mt-0.5 text-[9.5px] text-[var(--ink-secondary)]">
                            {ev.owner} {ev.conflict ? "· 冲突" : ""}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        );
      }

      case "markdown_brief": {
        const bullets = asArray<unknown>(data.bullets).map((b) => String(b ?? "")).filter(Boolean);
        return (
          <div className="flex flex-col gap-2">
            {renderReactiveMetaStrip(reactiveMeta)}
            {data.heading ? (
              <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                {String(data.heading)}
              </div>
            ) : null}
            {bullets.length > 0 ? (
              <ul className="space-y-1.5 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                {bullets.map((b, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: accent }}
                    />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {data.conclusion ? (
              <div
                className="mt-1 rounded-md px-3 py-2 text-[12px] font-medium"
                style={{ backgroundColor: accentSoft, color: accent }}
              >
                {String(data.conclusion)}
              </div>
            ) : null}
          </div>
        );
      }

      case "step_progress": {
        const steps = asRecordArray(data.steps).map((st, idx) => ({
          id: String(st.id ?? `step-${idx}`),
          title: String(st.title ?? `步骤 ${idx + 1}`),
          status: String(st.status ?? "pending"),
          desc: st.desc ? String(st.desc) : undefined,
        }));
        return (
          <div className={`grid gap-2.5 ${device === "mobile" || isOpticalHud ? "grid-cols-1" : "grid-cols-3"}`}>
            {steps.map((st, idx) => (
              <div
                key={`${st.id}-${idx}`}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-semibold text-white"
                    style={{
                      backgroundColor:
                        st.status === "done"
                          ? "#047857"
                          : st.status === "active"
                            ? accent
                            : "#a39f96",
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span className="text-[12px] font-semibold text-[var(--ink-primary)]">
                    {st.title}
                  </span>
                </div>
                {st.desc ? (
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                    {st.desc}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        );
      }

      case "alert_callout": {
        const severity = String(data.severity ?? "warning");
        const isInfo = severity === "info";
        return (
          <div
            className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[12.5px] ${
              isInfo
                ? "border-[#bfd4fe] bg-[#eef3ff] text-[#1e3a8a]"
                : "border-[#fcd34d] bg-[#fffbeb] text-[#92400e]"
            }`}
          >
            {isInfo ? (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1d4ed8]" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309]" />
            )}
            <div>
              <div className="font-semibold">
                {String(data.title ?? widget.title)}
              </div>
              {data.message ? (
                <p className="mt-0.5 text-[12px] leading-relaxed opacity-90">
                  {String(data.message)}
                </p>
              ) : null}
            </div>
          </div>
        );
      }

      case "form_group": {
        const fields = asRecordArray(data.fields).map((field, idx) => ({
          key: String(field.key ?? `field_${idx}`),
          label: String(field.label ?? `字段 ${idx + 1}`),
          inputType:
            field.inputType === "number" || field.inputType === "select"
              ? field.inputType
              : ("text" as const),
          placeholder: field.placeholder ? String(field.placeholder) : undefined,
          options: asRecordArray(field.options).map((o, oIdx) => ({
            value: String(o.value ?? `opt_${oIdx}`),
            label: String(o.label ?? o.value ?? `选项 ${oIdx + 1}`),
          })),
        }));
        return (
          <div className={`grid gap-3 ${device === "mobile" || isOpticalHud ? "grid-cols-1" : "grid-cols-2"}`}>
            {fields.map((field, idx) => {
              const rawVal = state[field.key];
              const strVal = rawVal === undefined || rawVal === null ? "" : String(rawVal);
              const fieldDomId = `live-form-${widget.id}-${field.key}`;
              return (
                <div key={`${field.key}-${idx}`} className="flex flex-col gap-1">
                  <label
                    htmlFor={fieldDomId}
                    onClick={(e) => e.stopPropagation()}
                    className="text-[11.5px] font-medium text-[var(--ink-secondary)]"
                  >
                    {field.label}
                  </label>
                  {field.inputType === "select" ? (
                    <select
                      id={fieldDomId}
                      value={strVal || field.options[0]?.value || ""}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => updateState(field.key, e.target.value)}
                      className="rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none"
                    >
                      {field.options.map((opt, oIdx) => (
                        <option key={`${opt.value}-${oIdx}`} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={fieldDomId}
                      type={field.inputType === "number" ? "number" : "text"}
                      value={strVal}
                      placeholder={field.placeholder}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        updateState(
                          field.key,
                          field.inputType === "number"
                            ? e.target.value === ""
                              ? ""
                              : Number(e.target.value)
                            : e.target.value,
                        )
                      }
                      className="rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-cobalt)] focus:outline-none"
                    />
                  )}
                </div>
              );
            })}
          </div>
        );
      }

      case "key_value_details": {
        const pairs = asRecordArray(data.pairs).map((p, idx) => ({
          label: String(p.label ?? `项 ${idx + 1}`),
          value: String(p.value ?? "-"),
          stateKey: typeof p.stateKey === "string" ? p.stateKey : undefined,
          hint: p.hint ? String(p.hint) : undefined,
        }));
        return (
          <dl className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)]">
            {pairs.map((pair, idx) => {
              const liveVal =
                pair.stateKey && state[pair.stateKey] !== undefined
                  ? String(state[pair.stateKey])
                  : pair.value;
              return (
                <div
                  key={`${pair.label}-${idx}`}
                  className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-[12px]"
                >
                  <dt className="text-[var(--ink-muted)]">{pair.label}</dt>
                  <dd className="text-right">
                    <span className="font-medium text-[var(--ink-primary)]">
                      {liveVal}
                    </span>
                    {pair.hint ? (
                      <span className="ml-1.5 text-[10.5px] text-[var(--ink-muted)]">
                        {pair.hint}
                      </span>
                    ) : null}
                  </dd>
                </div>
              );
            })}
          </dl>
        );
      }

      case "action_bar": {
        const copyLabel = String(data.copyLabel ?? "复制摘要");
        const fallbackSummary = `${blueprint.intent.taskTitle}\n${JSON.stringify(state, null, 2)}`;
        const copyText =
          typeof data.copyText === "string" && data.copyText.trim().length > 0
            ? data.copyText
            : fallbackSummary;
        return (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] text-[var(--ink-muted)]">
              {String(data.note ?? "已与当前蓝图状态实时绑定")}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void copySummary(copyText);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                {copiedSummary ? (
                  <Check className="h-3.5 w-3.5 text-[#047857]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedSummary ? "已复制" : copyLabel}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  resetAll();
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                {resetNotice ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#047857]" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                {resetNotice ? "已重置" : String(data.resetLabel ?? "重置参数")}
              </button>
            </div>
          </div>
        );
      }

      case "stepper_toggle_group": {
        const rawSteppers = asRecordArray(data.steppers);
        const steppers = (
          rawSteppers.length > 0
            ? rawSteppers
            : typeof data.key === "string" && (data.min !== undefined || data.max !== undefined)
              ? [data]
              : []
        ).map((s, idx) => {
          const rawMin = asFiniteNum(s.min, 0);
          const rawMax = asFiniteNum(s.max, rawMin + 20);
          const min = Math.min(rawMin, rawMax);
          const max = rawMax > min ? rawMax : min + 1;
          const rawStep = asFiniteNum(s.step, 1);
          return {
            key: String(s.key ?? s.stateKey ?? `stepper_${idx}`),
            label: String(s.label ?? `数量 ${idx + 1}`),
            min,
            max,
            step: rawStep > 0 ? rawStep : 1,
            unit: s.unit ? String(s.unit) : undefined,
          };
        });
        const rawToggles = asRecordArray(data.toggles);
        const toggles = rawToggles.map((t, idx) => ({
          key: String(t.key ?? t.stateKey ?? `toggle_${idx}`),
          label: String(t.label ?? `开关 ${idx + 1}`),
          desc: t.desc ? String(t.desc) : undefined,
        }));

        const switchActiveBg = isDarkSurface ? accent : "#34C759";
        const switchInactiveBg = isDarkSurface
          ? "rgba(255, 255, 255, 0.16)"
          : "rgba(120, 120, 128, 0.24)";
        const isTouchSwitch = device === "mobile";

        return (
          <div
            data-hig-grouped-list="stepper_toggle_group"
            className={`divide-y overflow-hidden rounded-xl border ${
              isDarkSurface
                ? "divide-white/10 border-white/12 bg-white/[0.03]"
                : "divide-[var(--border-hairline)] border-[var(--border-hairline)] bg-[var(--surface-canvas)]"
            }`}
          >
            {steppers.map((s, idx) => {
              const current = asFiniteNum(state[s.key], s.min);
              const atMin = current <= s.min;
              const atMax = current >= s.max;
              const stepValue = (delta: number) => {
                const nextRaw = Math.min(s.max, Math.max(s.min, current + delta));
                const next = Math.round(nextRaw * 1000) / 1000;
                updateState(s.key, next);
              };
              return (
                <div
                  key={`${s.key}-${idx}`}
                  className={`flex flex-wrap items-center justify-between gap-2 px-3.5 ${
                    isTouchSwitch ? "min-h-[48px] py-2" : "min-h-[42px] py-2"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                      {s.label}
                    </div>
                    {!isOpticalHud ? (
                      <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                        范围 {s.min}–{s.max}
                        {s.unit ? ` ${s.unit}` : ""}
                      </div>
                    ) : null}
                  </div>
                  <div
                    className="inline-flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span
                      id={`live-stepper-${s.key}-val`}
                      className="min-w-[44px] text-right font-mono text-[12.5px] font-semibold tabular-nums"
                      style={{ color: accent }}
                    >
                      {current}
                      {s.unit ? ` ${s.unit}` : ""}
                    </span>
                    <div
                      className={`inline-flex items-center overflow-hidden rounded-[9px] border ${
                        isDarkSurface
                          ? "border-white/18 bg-white/[0.08]"
                          : "border-black/10 bg-black/[0.05]"
                      }`}
                    >
                      <button
                        id={`live-stepper-${s.key}-dec`}
                        type="button"
                        aria-label={`减少 ${s.label}`}
                        disabled={atMin}
                        onClick={(e) => {
                          e.stopPropagation();
                          stepValue(-s.step);
                        }}
                        className={`flex items-center justify-center text-[var(--ink-primary)] transition hover:bg-black/[0.06] disabled:cursor-not-allowed disabled:opacity-30 ${
                          isTouchSwitch ? "h-8 w-9" : "h-7 w-8"
                        }`}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span
                        aria-hidden="true"
                        className={`h-4 w-px ${
                          isDarkSurface ? "bg-white/18" : "bg-black/12"
                        }`}
                      />
                      <button
                        id={`live-stepper-${s.key}-inc`}
                        type="button"
                        aria-label={`增加 ${s.label}`}
                        disabled={atMax}
                        onClick={(e) => {
                          e.stopPropagation();
                          stepValue(s.step);
                        }}
                        className={`flex items-center justify-center text-[var(--ink-primary)] transition hover:bg-black/[0.06] disabled:cursor-not-allowed disabled:opacity-30 ${
                          isTouchSwitch ? "h-8 w-9" : "h-7 w-8"
                        }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {toggles.map((t, idx) => {
              const raw = state[t.key];
              const checked =
                typeof raw === "boolean"
                  ? raw
                  : raw === "true" || raw === 1 || raw === "1";
              const handleToggle = (e: React.MouseEvent) => {
                e.stopPropagation();
                updateState(t.key, !checked);
              };
              return (
                <div
                  key={`${t.key}-${idx}`}
                  onClick={handleToggle}
                  className={`flex cursor-pointer items-center justify-between gap-3 px-3.5 transition-colors ${
                    isTouchSwitch ? "min-h-[48px] py-2.5" : "min-h-[44px] py-2"
                  } ${
                    isDarkSurface
                      ? "hover:bg-white/[0.04]"
                      : "hover:bg-black/[0.02]"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                      {t.label}
                    </div>
                    {t.desc ? (
                      <div className="mt-0.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                        {t.desc}
                      </div>
                    ) : null}
                  </div>
                  <button
                    id={`live-switch-${t.key}`}
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={t.label}
                    data-hig-switch="true"
                    onClick={handleToggle}
                    className={`relative inline-flex shrink-0 items-center rounded-full p-[2px] transition-colors duration-200 ${
                      isTouchSwitch ? "h-[30px] w-[50px]" : "h-[26px] w-[44px]"
                    }`}
                    style={{
                      backgroundColor: checked ? switchActiveBg : switchInactiveBg,
                    }}
                  >
                    {/* Apple HIG Accessibility: non-color-only ON/OFF track glyphs */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-[7px] h-2 w-[1.5px] rounded-full transition-opacity ${
                        checked ? "bg-white/90 opacity-100" : "opacity-0"
                      }`}
                    />
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute right-[6.5px] h-2 w-2 rounded-full border-[1.5px] transition-opacity ${
                        checked
                          ? "opacity-0"
                          : isDarkSurface
                            ? "border-white/45 opacity-100"
                            : "border-black/28 opacity-100"
                      }`}
                    />
                    <span
                      className={`hig-switch-thumb inline-block rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.22),0_0.5px_1px_rgba(0,0,0,0.12)] transition-transform duration-200 ease-[cubic-bezier(0.34,1.3,0.64,1)] ${
                        isTouchSwitch
                          ? `h-[26px] w-[26px] ${checked ? "translate-x-[20px]" : "translate-x-0"}`
                          : `h-[22px] w-[22px] ${checked ? "translate-x-[18px]" : "translate-x-0"}`
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        );
      }

      case "date_time_picker": {
        const { primaryKey: stateKey, writeKeys } = resolveControlStateKeys(
          widget,
          data.stateKey,
          "selectedDate",
        );
        const mode =
          data.mode === "time" || data.mode === "datetime" ? data.mode : "date";
        const timeStateKey =
          typeof data.timeStateKey === "string" && data.timeStateKey.trim()
            ? data.timeStateKey.trim()
            : `${stateKey}Time`;
        const quickPresets = asRecordArray(data.quickPresets).map((p, idx) => ({
          label: String(p.label ?? p.value ?? `预设 ${idx + 1}`),
          value: String(p.value ?? p.label ?? ""),
        }));
        const timeSlots = asArray<unknown>(data.timeSlots)
          .map((s) => String(s ?? "").trim())
          .filter(Boolean);

        const rawDateVal =
          writeKeys
            .map((k) => state[k])
            .find((v) => v !== undefined && v !== null && String(v).trim() !== "") ??
          quickPresets[0]?.value ??
          "";
        const currentDateVal = String(rawDateVal);
        const currentTimeSlot = String(
          state[timeStateKey] ?? timeSlots[0] ?? "",
        );

        const inputType =
          mode === "time"
            ? "time"
            : mode === "datetime"
              ? "datetime-local"
              : "date";
        const isNativeIsoValid =
          mode === "time"
            ? /^\d{2}:\d{2}(:\d{2})?$/.test(currentDateVal)
            : mode === "datetime"
              ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(currentDateVal)
              : /^\d{4}-\d{2}-\d{2}$/.test(currentDateVal);

        return (
          <div className="flex flex-col gap-2.5" onClick={(e) => e.stopPropagation()}>
            {quickPresets.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {quickPresets.map((preset, idx) => {
                  const active =
                    currentDateVal === preset.value ||
                    currentDateVal === preset.label;
                  return (
                    <button
                      key={`${preset.value}-${idx}`}
                      id={`live-date-preset-${stateKey}-${idx}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateStateMany(writeKeys, preset.value);
                      }}
                      className={`rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition ${
                        active
                          ? "border-transparent"
                          : "border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                      }`}
                      style={
                        active
                          ? {
                              backgroundColor: accentSoft,
                              color: accent,
                              borderColor: accent,
                            }
                          : undefined
                      }
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2">
              <div className="flex items-center gap-2 text-[12px] text-[var(--ink-secondary)]">
                {mode === "time" ? (
                  <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
                ) : (
                  <Calendar className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
                )}
                <span className="font-medium text-[var(--ink-primary)]">
                  {typeof data.label === "string" && data.label.trim()
                    ? data.label
                    : mode === "time"
                      ? "选择时间"
                      : mode === "datetime"
                        ? "日期与时间"
                        : "选择日期"}
                </span>
                {currentDateVal && !isNativeIsoValid ? (
                  <span
                    className="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                    style={{ backgroundColor: accentSoft, color: accent }}
                  >
                    {currentDateVal}
                  </span>
                ) : null}
              </div>
              <input
                id={`live-datepicker-${stateKey}`}
                type={inputType}
                value={isNativeIsoValid ? currentDateVal : ""}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => {
                  if (e.target.value) updateStateMany(writeKeys, e.target.value);
                }}
                style={{ colorScheme: isDarkSurface ? "dark" : "light" }}
                className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-card)] px-2.5 py-1 font-mono text-[12px] text-[var(--ink-primary)] focus:outline-none"
              />
            </div>

            {timeSlots.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  可用时段
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {timeSlots.map((slot, idx) => {
                    const active = currentTimeSlot === slot;
                    return (
                      <button
                        key={`${slot}-${idx}`}
                        id={`live-timeslot-${timeStateKey}-${idx}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateState(timeStateKey, slot);
                        }}
                        className={`rounded-md border px-2.5 py-1 font-mono text-[11.5px] font-medium transition ${
                          active
                            ? ""
                            : "border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                        }`}
                        style={
                          active
                            ? {
                                backgroundColor: accentSoft,
                                color: accent,
                                borderColor: accent,
                              }
                            : undefined
                        }
                      >
                        {slot}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        );
      }

      case "disclosure_sheet": {
        const rawGroups =
          asRecordArray(data.groups).length > 0
            ? asRecordArray(data.groups)
            : asRecordArray(data.items);
        const groups: DisclosureGroupData[] = rawGroups.map((g, idx) => ({
          id: String(g.id ?? `grp-${idx}`),
          title: String(g.title ?? g.label ?? `明细组 ${idx + 1}`),
          subtitle: g.subtitle ? String(g.subtitle) : undefined,
          badge: g.badge ? String(g.badge) : undefined,
          content: g.content ? String(g.content) : undefined,
          details: asRecordArray(g.details).map((d, dIdx) => ({
            label: String(d.label ?? `项 ${dIdx + 1}`),
            value: String(d.value ?? "-"),
          })),
          defaultOpen:
            typeof g.defaultOpen === "boolean"
              ? g.defaultOpen
              : idx === 0 && rawGroups.length === 1,
        }));
        const summary =
          typeof data.summary === "string" && data.summary.trim()
            ? data.summary.trim()
            : undefined;
        const triggerLabel =
          typeof data.triggerLabel === "string" && data.triggerLabel.trim()
            ? data.triggerLabel.trim()
            : "展开明细抽屉";

        return (
          <div className="flex flex-col gap-2">
            {summary || groups.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                {summary ? (
                  <p className="text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                    {summary}
                  </p>
                ) : (
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    共 {groups.length} 组可展开明细
                  </span>
                )}
                {groups.length > 0 && !isOpticalHud ? (
                  <button
                    id={`live-sheet-trigger-${widget.id}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveSheet({
                        title: widget.title,
                        summary,
                        groups,
                      });
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--surface-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-primary)] transition hover:border-[var(--accent-cobalt)]"
                    style={{ color: accent }}
                  >
                    <PanelBottomOpen className="h-3 w-3" />
                    {triggerLabel}
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              {groups.map((grp, idx) => {
                const mapKey = `${widget.id}:${grp.id}:${idx}`;
                const isOpen = disclosureOpenMap[mapKey] ?? grp.defaultOpen;
                return (
                  <div
                    key={mapKey}
                    className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)]"
                  >
                    <button
                      id={`live-disclosure-${widget.id}-${idx}`}
                      type="button"
                      aria-expanded={isOpen}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDisclosureOpenMap((prev) => ({
                          ...prev,
                          [mapKey]: !(prev[mapKey] ?? grp.defaultOpen),
                        }));
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-[var(--surface-muted)]/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                            {grp.title}
                          </span>
                          {grp.badge ? (
                            <span
                              className="rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium"
                              style={{ backgroundColor: accentSoft, color: accent }}
                            >
                              {grp.badge}
                            </span>
                          ) : null}
                        </div>
                        {grp.subtitle ? (
                          <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                            {grp.subtitle}
                          </div>
                        ) : null}
                      </div>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                      )}
                    </button>

                    {isOpen ? (
                      <div className="border-t border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-2.5 text-[12px]">
                        {grp.content ? (
                          <p className="leading-relaxed text-[var(--ink-secondary)]">
                            {grp.content}
                          </p>
                        ) : null}
                        {grp.details.length > 0 ? (
                          <dl
                            className={`divide-y divide-[var(--border-hairline)] ${
                              grp.content ? "mt-2 border-t border-[var(--border-hairline)] pt-1" : ""
                            }`}
                          >
                            {grp.details.map((d, dIdx) => (
                              <div
                                key={`${d.label}-${dIdx}`}
                                className="flex items-baseline justify-between gap-3 py-1.5 text-[11.5px]"
                              >
                                <dt className="text-[var(--ink-muted)]">{d.label}</dt>
                                <dd className="font-mono font-medium text-[var(--ink-primary)] tabular-nums">
                                  {d.value}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      case "media_gallery": {
        const aspectRatio =
          data.aspectRatio === "16:9" || data.aspectRatio === "1:1"
            ? data.aspectRatio
            : "4:3";
        const aspectClass =
          aspectRatio === "16:9"
            ? "aspect-video"
            : aspectRatio === "1:1"
              ? "aspect-square"
              : "aspect-[4/3]";
        const galleryStateKey =
          (typeof data.stateKey === "string" && data.stateKey.trim()) ||
          widget.writesState[0] ||
          undefined;
        const liveEntry = galleryLiveImages[widget.id];
        const hasLiveImages = Boolean(liveEntry && liveEntry.images.length > 0);

        const anchorImages = blueprint.sharedFactAnchor?.webImages ?? [];
        const blueprintItems = asRecordArray(data.items).map((it, idx) => {
          const itemId = String(it.id ?? `media-${idx}`);
          const autoHit = autoHydratedImages[`${widget.id}:${itemId}`];
          const anchorHit =
            anchorImages.length > 0
              ? anchorImages[idx % anchorImages.length]
              : undefined;
          const resolvedImageUrl = isSafeImageUrl(it.imageUrl)
            ? it.imageUrl.trim()
            : autoHit && isSafeImageUrl(autoHit.imageUrl)
              ? autoHit.imageUrl.trim()
              : anchorHit && isSafeImageUrl(anchorHit.imageUrl)
                ? anchorHit.imageUrl.trim()
                : undefined;
          const resolvedSourceLabel = it.sourceLabel
            ? String(it.sourceLabel)
            : autoHit?.sourceLabel ?? anchorHit?.sourceLabel;
          const resolvedSourceUrl =
            typeof it.sourceUrl === "string" && /^https?:\/\//i.test(it.sourceUrl.trim())
              ? it.sourceUrl.trim()
              : autoHit?.sourceUrl ?? anchorHit?.sourceUrl;
          return {
            id: itemId,
            value: it.value !== undefined && it.value !== null ? String(it.value) : undefined,
            title: String(it.title ?? `视觉帧 ${idx + 1}`),
            subtitle: it.subtitle ? String(it.subtitle) : undefined,
            badge: it.badge ? String(it.badge) : undefined,
            meta: it.meta ? String(it.meta) : undefined,
            imageUrl: resolvedImageUrl,
            sourceLabel: resolvedSourceLabel,
            sourceUrl: resolvedSourceUrl,
            visualTag: it.visualTag ? String(it.visualTag) : undefined,
            annotations: asRecordArray(it.annotations).map((a, aIdx) => ({
              label: String(a.label ?? `标注 ${aIdx + 1}`),
              value: String(a.value ?? ""),
            })),
          };
        });

        const items = hasLiveImages
          ? liveEntry!.images.map((img, idx) => ({
              id: img.id || `web-img-${idx}`,
              value: img.title,
              title: img.title,
              subtitle: img.caption || `Web 实景检索 · ${liveEntry!.query}`,
              badge: "Web 实图",
              meta:
                img.width && img.height ? `${img.width}×${img.height}` : undefined,
              imageUrl: isSafeImageUrl(img.imageUrl) ? img.imageUrl.trim() : undefined,
              sourceLabel: img.sourceLabel,
              sourceUrl: img.sourceUrl,
              visualTag: "Web 实景图",
              annotations: [
                { label: "关键词", value: liveEntry!.query },
                { label: "来源", value: img.sourceLabel },
              ],
            }))
          : blueprintItems;

        const defaultSearchQuery =
          (typeof data.searchQuery === "string" && data.searchQuery.trim()) ||
          (activeMapStop
            ? `${detectedCity ?? ""} ${activeMapStop}`.trim()
            : detectedCity
              ? `${detectedCity} ${blueprint.intent.taskTitle.slice(0, 10)}`
              : blueprint.intent.taskTitle.slice(0, 16));
        const searchInputVal =
          gallerySearchInputs[widget.id] ?? defaultSearchQuery;

        const focusedEntityIdx = focusedEntity
          ? items.findIndex((it) =>
              matchesFocusedEntity(focusedEntity.name, [
                it.title,
                it.subtitle,
                it.value,
              ]),
            )
          : -1;
        const stateSelectedIdx =
          galleryStateKey && state[galleryStateKey] !== undefined
            ? items.findIndex(
                (it) =>
                  (it.value ?? it.id) === String(state[galleryStateKey]) ||
                  it.title === String(state[galleryStateKey]),
              )
            : -1;
        const selectedIdx =
          focusedEntityIdx >= 0
            ? focusedEntityIdx
            : stateSelectedIdx >= 0
              ? stateSelectedIdx
              : Math.min(
                  Math.max(0, selectedMediaMap[widget.id] ?? 0),
                  Math.max(0, items.length - 1),
                );
        const span = options?.slotColSpan ?? 12;
        const gridCols =
          device === "mobile" || isOpticalHud || span <= 5
            ? "grid-cols-1"
            : span <= 7
              ? "grid-cols-2"
              : items.length >= 3
                ? "grid-cols-3"
                : "grid-cols-2";

        const selectMediaItem = (idx: number) => {
          setSelectedMediaMap((prev) => ({
            ...prev,
            [widget.id]: idx,
          }));
          const chosen = items[idx];
          if (chosen) {
            toggleFocusedEntity(chosen.title, widget.id);
            if (galleryStateKey) {
              updateState(galleryStateKey, chosen.value ?? chosen.id ?? chosen.title);
            }
          }
        };

        return (
          <div className="flex flex-col gap-2.5">
            {renderReactiveMetaStrip(reactiveMeta)}
            <div
              className="flex flex-wrap items-center justify-between gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                {data.caption ? (
                  <span className="truncate">{String(data.caption)}</span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <ImageIcon className="h-3 w-3" style={{ color: accent }} />
                    实景图集（支持 Web 搜索与组件联动）
                  </span>
                )}
                {hasLiveImages && liveEntry?.providerLabel ? (
                  <span
                    className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium"
                    style={{ backgroundColor: accentSoft, color: accent }}
                  >
                    ✓ {liveEntry.providerLabel} · {liveEntry.images.length} 张
                  </span>
                ) : null}
              </div>

              {!isOpticalHud ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeMapStop ? (
                    <button
                      id={`live-media-sync-stop-${widget.id}`}
                      type="button"
                      disabled={liveEntry?.loading}
                      onClick={() => {
                        const q = `${detectedCity ?? ""} ${activeMapStop}`.trim();
                        void handleFetchGalleryImages(widget.id, q);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition hover:opacity-90 disabled:opacity-50"
                      style={{
                        borderColor: accent,
                        backgroundColor: accentSoft,
                        color: accent,
                      }}
                    >
                      <Search className="h-2.5 w-2.5" />
                      搜「{activeMapStop}」实景图
                    </button>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-1">
                    <input
                      id={`live-media-search-input-${widget.id}`}
                      type="text"
                      value={searchInputVal}
                      onChange={(e) =>
                        setGallerySearchInputs((prev) => ({
                          ...prev,
                          [widget.id]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !liveEntry?.loading) {
                          e.preventDefault();
                          void handleFetchGalleryImages(widget.id, searchInputVal);
                        }
                      }}
                      placeholder="搜 Web 实景图..."
                      className="min-w-[110px] flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--surface-card)] px-2 py-0.5 text-[11px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
                    />
                    <button
                      id={`live-media-search-btn-${widget.id}`}
                      type="button"
                      disabled={liveEntry?.loading}
                      onClick={() =>
                        void handleFetchGalleryImages(widget.id, searchInputVal)
                      }
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium text-white transition hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: accent }}
                    >
                      {liveEntry?.loading ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Search className="h-3 w-3" />
                      )}
                      搜实景图
                    </button>
                    {hasLiveImages ? (
                      <button
                        type="button"
                        onClick={() =>
                          setGalleryLiveImages((prev) => {
                            const next = { ...prev };
                            delete next[widget.id];
                            return next;
                          })
                        }
                        className="shrink-0 whitespace-nowrap rounded-md border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      >
                        还原
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            {liveEntry?.error ? (
              <div className="rounded-md border border-amber-300/60 bg-amber-50/70 px-2.5 py-1 text-[10.5px] text-amber-800">
                {liveEntry.error}
              </div>
            ) : null}

            <div className={`grid gap-2.5 ${gridCols}`}>
              {items.map((item, idx) => {
                const isSelected = idx === selectedIdx && items.length > 1;
                const canRenderImg =
                  Boolean(item.imageUrl) && !failedImgUrls[item.imageUrl!];
                return (
                  <div
                    key={`${item.id}-${idx}`}
                    id={`live-media-${widget.id}-${idx}`}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectMediaItem(idx);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        selectMediaItem(idx);
                      }
                    }}
                    className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-[var(--surface-canvas)] text-left transition"
                    style={{
                      borderColor: isSelected ? accent : "var(--border-hairline)",
                      boxShadow: isSelected ? `0 0 0 1px ${accent}` : undefined,
                    }}
                  >
                    <div
                      className={`relative w-full overflow-hidden bg-[var(--surface-muted)] ${aspectClass}`}
                    >
                      {canRenderImg ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImgUrls((prev) => ({
                              ...prev,
                              [item.imageUrl!]: true,
                            }))
                          }
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden p-3">
                          <svg
                            viewBox="0 0 200 130"
                            className="pointer-events-none absolute inset-0 h-full w-full opacity-70"
                            aria-hidden="true"
                          >
                            <defs>
                              <pattern
                                id={`vf-grid-${widget.id}-${idx}`}
                                width="20"
                                height="20"
                                patternUnits="userSpaceOnUse"
                              >
                                <path
                                  d="M 20 0 L 0 0 0 20"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="0.5"
                                  opacity="0.16"
                                />
                              </pattern>
                            </defs>
                            <rect
                              width="200"
                              height="130"
                              fill={`url(#vf-grid-${widget.id}-${idx})`}
                            />
                            <path
                              d="M14,26 L14,14 L26,14 M174,14 L186,14 L186,26 M14,104 L14,116 L26,116 M174,116 L186,116 L186,104"
                              fill="none"
                              stroke={accent}
                              strokeWidth="2"
                              strokeLinecap="round"
                              opacity="0.7"
                            />
                          </svg>
                          <div className="relative flex flex-col items-center gap-1 text-center">
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium"
                              style={{ backgroundColor: accentSoft, color: accent }}
                            >
                              <ScanLine className="h-3 w-3" />
                              {item.visualTag ?? "光学抓拍帧"}
                            </span>
                            {item.meta ? (
                              <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                                {item.meta}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      )}
                      {canRenderImg && item.sourceLabel ? (
                        <span className="absolute top-2 left-2 max-w-[54%] truncate rounded-full bg-black/65 px-2 py-0.5 text-[9.5px] font-medium text-white backdrop-blur-xs">
                          {item.sourceLabel}
                        </span>
                      ) : null}
                      {item.badge ? (
                        <span
                          className="absolute top-2 right-2 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-xs"
                          style={{
                            backgroundColor: isDarkSurface
                              ? "rgba(13, 16, 21, 0.85)"
                              : accentSoft,
                            color: accent,
                          }}
                        >
                          {item.badge}
                        </span>
                      ) : null}
                      {canRenderImg && !isOpticalHud ? (
                        <button
                          id={`live-media-zoom-${widget.id}-${idx}`}
                          type="button"
                          aria-label={`放大查看 ${item.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setLightboxMedia({
                              title: item.title,
                              subtitle: item.subtitle,
                              imageUrl: item.imageUrl!,
                              sourceLabel: item.sourceLabel,
                              sourceUrl: item.sourceUrl,
                            });
                          }}
                          className="absolute right-2 bottom-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white opacity-90 transition hover:bg-black/85"
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>

                    <div className="flex flex-1 flex-col gap-1 p-2.5">
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                          {item.title}
                        </div>
                        {isSelected ? (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold"
                            style={{ backgroundColor: accentSoft, color: accent }}
                          >
                            已选中
                          </span>
                        ) : null}
                      </div>
                      {item.subtitle ? (
                        <div className="text-[11px] leading-snug text-[var(--ink-secondary)]">
                          {item.subtitle}
                        </div>
                      ) : null}
                      {item.annotations.length > 0 ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {item.annotations.map((ann, aIdx) => (
                            <span
                              key={`${ann.label}-${aIdx}`}
                              className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--surface-card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]"
                            >
                              <span className="text-[var(--ink-muted)]">{ann.label}:</span>
                              <span className="font-medium text-[var(--ink-primary)]">
                                {ann.value}
                              </span>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      case "gauge_activity_ring": {
        const styleMode = data.style === "linear" ? "linear" : "ring";
        const rawRings =
          asRecordArray(data.rings).length > 0
            ? asRecordArray(data.rings)
            : asRecordArray(data.gauges).length > 0
              ? asRecordArray(data.gauges)
              : asRecordArray(data.items);
        const autoRingPalette = [accent, "#10b981", "#f59e0b", "#8b5cf6"];
        const rings = rawRings.map((r, idx) => {
          const max = Math.max(0.0001, asFiniteNum(r.max, 100));
          const value = Math.max(0, asFiniteNum(r.value, 0));
          const rawPct = Math.round((value / max) * 100);
          const clampedRatio = Math.min(1, Math.max(0, value / max));
          const tone =
            r.tone === "positive" ||
            r.tone === "warning" ||
            r.tone === "danger" ||
            r.tone === "accent"
              ? r.tone
              : "accent";
          const color =
            tone === "positive"
              ? "var(--status-ok)"
              : tone === "warning"
                ? "var(--status-warn)"
                : tone === "danger"
                  ? "var(--status-err)"
                  : idx === 0
                    ? accent
                    : autoRingPalette[idx % autoRingPalette.length];
          const unit = r.unit ? String(r.unit) : "";
          const displayValue =
            typeof r.displayValue === "string" && r.displayValue.trim()
              ? r.displayValue.trim()
              : `${value}${unit ? ` ${unit}` : ""} / ${max}${unit ? ` ${unit}` : ""}`;
          return {
            label: String(r.label ?? `目标 ${idx + 1}`),
            value,
            max,
            pct: rawPct,
            ratio: clampedRatio,
            displayValue,
            color,
          };
        });

        if (styleMode === "linear") {
          return (
            <div className="flex flex-col gap-3">
              {rings.map((ring, idx) => (
                <div key={`${ring.label}-${idx}`} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2 text-[12px]">
                    <span className="font-medium text-[var(--ink-primary)]">
                      {ring.label}
                    </span>
                    <span className="font-mono text-[11.5px] font-semibold tabular-nums text-[var(--ink-secondary)]">
                      {ring.displayValue} ·{" "}
                      <span style={{ color: ring.color }}>{ring.pct}%</span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, ring.pct)}%`,
                        backgroundColor: ring.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          );
        }

        const concentric = rings.slice(0, 3);
        const radii = [48, 36, 24];
        const avgPct =
          rings.length > 0
            ? Math.round(
                rings.reduce((acc, r) => acc + Math.min(100, r.pct), 0) /
                  rings.length,
              )
            : 0;
        const centerValue =
          typeof data.centerValue === "string" && data.centerValue.trim()
            ? data.centerValue.trim()
            : `${avgPct}%`;
        const centerLabel =
          typeof data.centerLabel === "string" && data.centerLabel.trim()
            ? data.centerLabel.trim()
            : "综合达标";

        return (
          <div className="flex flex-wrap items-center justify-center gap-5 py-1">
            <div className="relative h-[120px] w-[120px] shrink-0">
              <svg
                viewBox="0 0 120 120"
                className="h-full w-full -rotate-90"
                aria-hidden="true"
              >
                {concentric.map((ring, idx) => {
                  const r = radii[idx] ?? 24;
                  const c = 2 * Math.PI * r;
                  const dash = ring.ratio * c;
                  return (
                    <g key={`${ring.label}-${idx}`}>
                      <circle
                        cx="60"
                        cy="60"
                        r={r}
                        fill="none"
                        stroke={
                          isDarkSurface
                            ? "rgba(255, 255, 255, 0.14)"
                            : "var(--surface-subtle)"
                        }
                        strokeWidth="8.5"
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r={r}
                        fill="none"
                        stroke={ring.color}
                        strokeWidth="8.5"
                        strokeLinecap="round"
                        strokeDasharray={`${dash} ${c}`}
                      />
                    </g>
                  );
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-mono text-[15px] font-semibold tracking-tight text-[var(--ink-primary)] tabular-nums">
                  {centerValue}
                </span>
                <span className="text-[9.5px] text-[var(--ink-muted)]">
                  {centerLabel}
                </span>
              </div>
            </div>

            <div className="flex min-w-[160px] flex-1 flex-col gap-2 text-[12px]">
              {rings.map((ring, idx) => (
                <div
                  key={`${ring.label}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: ring.color }}
                    />
                    <span className="font-medium text-[var(--ink-primary)]">
                      {ring.label}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span className="text-[11px] text-[var(--ink-secondary)]">
                      {ring.displayValue}
                    </span>
                    <span
                      className="text-[11.5px] font-semibold"
                      style={{ color: ring.color }}
                    >
                      {ring.pct}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      }

      default:
        return (
          <div className="text-[12px] text-[var(--ink-muted)]">
            {widget.purpose}
          </div>
        );
    }
  };

  const resolvedHwId =
    blueprint.hardwareScenario ??
    blueprint.intent.hardwareAdaptation?.hardware ??
    "default";
  const hwSpec = HARDWARE_SCENARIOS[resolvedHwId];
  const isSingleColumn =
    device === "mobile" || isOpticalHud || isInlineCard;

  const {
    visibleSections: rawVisibleSections,
    hiddenP3Count,
    hiddenNonP1MediaCount,
  } = filterVisiblePrioritySections(
    blueprint.layoutPlan.sections,
    priorityMap,
    isSingleColumn,
  );

  const activeCustomSlotCode = activeCustomSlot
    ? `${activeCustomSlot.boundStateKeys.join(" ")} ${activeCustomSlot.js} ${activeCustomSlot.html}`
    : undefined;

  // Runtime Control Effectiveness Audit:
  // Simulates toggling every control/facet/option/slider/switch against visible display panels
  // and prunes any dead no-op control (or dead individual facet/option) so zero useless toggles render.
  const controlEffectiveness = useMemo(
    () =>
      auditControlEffectiveness({
        visibleSections: rawVisibleSections,
        allWidgets: blueprint.widgetPlan.widgets,
        widgetMap,
        initialState: initialStateMap,
        baseWidgetData,
        computeProfile: blueprint.dataTrack.computeProfile,
        computeScript: blueprint.dataTrack.computeScript,
        computeHandledKeysByWidget,
        activeCustomSlotCode,
      }),
    [
      rawVisibleSections,
      blueprint.widgetPlan.widgets,
      widgetMap,
      initialStateMap,
      baseWidgetData,
      blueprint.dataTrack.computeProfile,
      blueprint.dataTrack.computeScript,
      computeHandledKeysByWidget,
      activeCustomSlotCode,
    ],
  );

  // Co-locate toggles/controls directly with the exact information panels they drive:
  // - Proven dead controls are dropped cleanly before layout reflow.
  // - 1-to-1 toggles dock right inside their target card's header / top strip.
  // - Multi-panel toggles (and shared control clusters) fuse into a unified Linked Module Container
  //   with an integrated top control bar directly above their linked panels.
  const {
    blocks: colocatedBlocks,
    dockedControlsByTarget,
    resolvedTargetsByControl,
  } = useMemo(
    () =>
      buildColocatedLayoutBlocks({
        visibleSections: rawVisibleSections,
        widgetMap,
        priorityMap,
        baseWidgetData,
        computeHandledKeysByWidget,
        deadControlIds: controlEffectiveness.deadControlIds,
        effectiveTargetsByControl: controlEffectiveness.effectiveTargetsByControl,
        isSingleColumn,
      }),
    [
      rawVisibleSections,
      widgetMap,
      priorityMap,
      baseWidgetData,
      computeHandledKeysByWidget,
      controlEffectiveness.deadControlIds,
      controlEffectiveness.effectiveTargetsByControl,
      isSingleColumn,
    ],
  );

  const hoveredTargetIds = useMemo(() => {
    if (!hoveredControlId) return new Set<string>();
    return new Set(
      resolvedTargetsByControl.get(hoveredControlId) ??
        priorityMap[hoveredControlId]?.drivesWidgetIds ??
        [],
    );
  }, [hoveredControlId, resolvedTargetsByControl, priorityMap]);

  const controlWriteKeySet = useMemo(() => {
    const keys = new Set<string>();
    for (const w of blueprint.widgetPlan.widgets) {
      if (
        w.componentType === "segmented_toggle" ||
        w.componentType === "tab_switcher" ||
        w.componentType === "filter_bar" ||
        w.componentType === "date_time_picker"
      ) {
        for (const k of w.writesState) {
          if (k.trim()) keys.add(k.trim());
        }
        const payload = baseWidgetData[w.id];
        if (payload && typeof payload.stateKey === "string" && payload.stateKey.trim()) {
          keys.add(payload.stateKey.trim());
        }
        if (w.componentType === "filter_bar" && payload) {
          for (const f of asRecordArray(payload.facets)) {
            if (typeof f.key === "string" && f.key.trim()) keys.add(f.key.trim());
          }
        }
      }
    }
    return keys;
  }, [blueprint.widgetPlan.widgets, baseWidgetData]);

  const patchedWidgetIdSet = useMemo(
    () => new Set(computeOutcome.patchedWidgets),
    [computeOutcome.patchedWidgets],
  );
  const firstBlock = colocatedBlocks[0];
  const hasLeadingHeader =
    firstBlock?.kind === "section" && firstBlock.role === "header";
  const primarySectionIdx = colocatedBlocks.findIndex(
    (b) =>
      b.kind === "linked_group" ||
      (b.kind === "section" && b.role === "primary_workspace"),
  );
  const customSlotAfterSectionIdx = !activeCustomSlot
    ? -1
    : activeCustomSlot.placement === "hero_top" && hasLeadingHeader
      ? 0
      : activeCustomSlot.placement === "after_primary"
        ? primarySectionIdx >= 0
          ? primarySectionIdx
          : colocatedBlocks.length > 0
            ? 0
            : -1
        : -1;
  const renderCustomSlotBeforeSections = Boolean(
    activeCustomSlot &&
      activeCustomSlot.placement === "hero_top" &&
      customSlotAfterSectionIdx === -1,
  );
  const renderCustomSlotAtBottom = Boolean(
    activeCustomSlot &&
      !renderCustomSlotBeforeSections &&
      customSlotAfterSectionIdx === -1,
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Dual-track runtime bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
            style={{ backgroundColor: accentSoft, color: accent }}
          >
            <Sparkles className="h-3 w-3" />
            {shell.shortLabel} · {shell.shellName}
          </span>
          <span
            id="live-hardware-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
              resolvedHwId === "ai_glasses_rgb"
                ? "border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]"
                : resolvedHwId === "android_xr_glasses"
                  ? "border-teal-300 bg-teal-50 text-teal-800"
                  : resolvedHwId === "pico_os_6"
                    ? "border-sky-300 bg-sky-50 text-sky-800"
                    : resolvedHwId === "smartphone"
                      ? "border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                      : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)]"
            }`}
          >
            {resolvedHwId === "ai_glasses_rgb" ? (
              <Glasses className="h-3 w-3" />
            ) : resolvedHwId === "android_xr_glasses" ? (
              <ScanEye className="h-3 w-3" />
            ) : resolvedHwId === "pico_os_6" ? (
              <Box className="h-3 w-3" />
            ) : resolvedHwId === "smartphone" ? (
              <Smartphone className="h-3 w-3" />
            ) : (
              <Monitor className="h-3 w-3" />
            )}
            硬件: {hwSpec.shortLabel}
          </span>
          <span
            id="live-left-track-badge"
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] ${
              computeOutcome.mode === "dynamic_js" && !computeOutcome.error
                ? "border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]"
                : computeOutcome.error
                  ? "border-[#fde68a] bg-[#fffbeb] text-[#b45309]"
                  : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)]"
            }`}
          >
            <Cpu className="h-3 w-3" />
            {computeOutcome.mode === "dynamic_js" && !computeOutcome.error
              ? `左轨: dynamic_js · LLM 动态公式实时重算 (${computeOutcome.patchedWidgets.length} 控件)`
              : computeOutcome.error
                ? `左轨: dynamic_js 回退 (${computeOutcome.error.slice(0, 24)})`
                : `左轨: ${blueprint.dataTrack.engine}`}
          </span>
          {(() => {
            const upstreamPruned = blueprint.prunedP3Widgets ?? [];
            const upstreamNonP1MediaCount = upstreamPruned.filter(
              (w) => w.componentType === "media_gallery",
            ).length;
            const upstreamP3Count =
              upstreamPruned.length - upstreamNonP1MediaCount;
            const totalHiddenAtRender = hiddenP3Count + hiddenNonP1MediaCount;

            if (upstreamPruned.length > 0) {
              const skippedNames = upstreamPruned
                .map((w) => w.title)
                .join("、");
              const parts: string[] = [];
              if (upstreamP3Count > 0) parts.push(`${upstreamP3Count} P3`);
              if (upstreamNonP1MediaCount > 0)
                parts.push(`${upstreamNonP1MediaCount} 非P1图片`);
              return (
                <span
                  id="live-hidden-p3-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-800"
                  title={`已前置跳过 ${upstreamPruned.length} 个非展示控件（${skippedNames}），未进入后续数据/图搜/润色/核验推理以节省时间`}
                >
                  仅推理展示控件 · 已跳过 {parts.join(" + ")}
                  {totalHiddenAtRender > 0
                    ? ` (+隐藏 ${totalHiddenAtRender})`
                    : ""}
                </span>
              );
            }
            if (totalHiddenAtRender > 0) {
              const hiddenParts: string[] = [];
              if (hiddenP3Count > 0) hiddenParts.push(`${hiddenP3Count} P3`);
              if (hiddenNonP1MediaCount > 0)
                hiddenParts.push(`${hiddenNonP1MediaCount} 非P1图片`);
              return (
                <span
                  id="live-hidden-p3-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-white px-2 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]"
                  title="按优先级策略不展示 P3 控件与非 P1 图片控件"
                >
                  仅展核心 · 已隐藏 {hiddenParts.join(" + ")}
                </span>
              );
            }
            if (blueprint.provider === "ark") {
              return (
                <span
                  id="live-hidden-p3-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-2 py-0.5 font-mono text-[10px] text-emerald-800"
                  title="上游规划阶段已严格省略 P3 与非 P1 图片控件，全链路零冗余"
                >
                  仅推理展示控件 · 零冗余
                </span>
              );
            }
            return null;
          })()}
          {blueprint.factVerification ? (
            <span
              id="live-fact-verification-badge"
              title={blueprint.factVerification.checks
                .map((c) => c.message)
                .join(" | ")}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                blueprint.factVerification.warningCount === 0
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : blueprint.factVerification.score >= 70
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-rose-300 bg-rose-50 text-rose-800"
              }`}
            >
              {blueprint.factVerification.warningCount === 0 ? (
                <ShieldCheck className="h-3 w-3" />
              ) : (
                <ShieldAlert className="h-3 w-3" />
              )}
              事实复核 {blueprint.factVerification.score}分
            </span>
          ) : null}
          {effectiveFusionRoute === "route_b" ? (
            <span
              id="live-route-b-badge"
              className="inline-flex items-center gap-1 rounded-full border border-violet-300 bg-violet-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-700"
            >
              <Sparkles className="h-3 w-3" />
              路线 B · 混合定制槽位
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasHardwareIntroChrome ? (
            <button
              id="toggle-hardware-intro-btn"
              type="button"
              onClick={() => setShowHardwareIntro((v) => !v)}
              aria-pressed={showHardwareIntro}
              title="显示或隐藏 UI 顶部与底部的硬件规格介绍栏（默认隐藏）"
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition ${
                showHardwareIntro
                  ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                  : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              }`}
            >
              {showHardwareIntro ? (
                <Eye className="h-3 w-3" />
              ) : (
                <EyeOff className="h-3 w-3" />
              )}
              {showHardwareIntro ? "硬件介绍: 显示" : "硬件介绍: 隐藏"}
            </button>
          ) : null}
          <div className="font-mono text-[10px] text-[var(--ink-muted)]">
            theme: {blueprint.polish.accent} · {blueprint.polish.density} ·{" "}
            {blueprint.polish.surfaceTone}
          </div>
        </div>
      </div>

      {/* Live External API Grounding Traces (when real APIs grounded generation) */}
      {blueprint.liveDataSources && blueprint.liveDataSources.length > 0 ? (
        <div
          id="live-grounding-trace-bar"
          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/75 px-3 py-1.5 text-[11px] text-emerald-900"
        >
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
            <Radio className="h-3 w-3 animate-pulse text-emerald-600" />
            生成期已注入真实 API：
          </span>
          {blueprint.liveDataSources.map((src, idx) => (
            <span
              key={`${src.kind}-${idx}`}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                src.ok
                  ? "border-emerald-300 bg-white text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              {src.providerLabel} · {src.summary} ({src.latencyMs}ms)
            </span>
          ))}
        </div>
      ) : null}

      {/* Right-Track Layout-Driven Parallel Web Search & Fact-Check Hot-Patch Bar */}
      <div
        id="live-web-fact-check-bar"
        className={`flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-[11px] transition-colors ${
          factCheckRunning
            ? "border-indigo-200 bg-indigo-50/70 text-indigo-950"
            : blueprint.webFactCheck?.patches.length
              ? "border-amber-200/90 bg-amber-50/75 text-amber-950"
              : blueprint.webFactCheck?.status === "verified"
                ? "border-emerald-200/80 bg-emerald-50/55 text-emerald-950"
                : "border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)]"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {factCheckRunning ? (
              <>
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-600" />
                <span className="font-semibold text-indigo-900">
                  右轨联网核对中…（不阻塞交互）
                </span>
                {factCheckQueries && factCheckQueries[0] ? (
                  <span className="max-w-[320px] truncate rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700">
                    检索：{factCheckQueries[0]}
                  </span>
                ) : null}
              </>
            ) : blueprint.webFactCheck ? (
              <>
                {blueprint.webFactCheck.patches.length > 0 ? (
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                ) : (
                  <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                )}
                <span className="font-semibold">
                  {blueprint.webFactCheck.patches.length > 0
                    ? `右轨联网热修 ${blueprint.webFactCheck.patches.length} 处`
                    : "右轨联网核验 ✓"}
                </span>
                <span className="text-[11px] opacity-90">
                  {blueprint.webFactCheck.summary}
                </span>
                <span className="rounded bg-white/75 px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--ink-muted)]">
                  {blueprint.webFactCheck.providerLabel} ·{" "}
                  {(blueprint.webFactCheck.latencyMs / 1000).toFixed(1)}s
                </span>
              </>
            ) : (
              <>
                <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                <span className="font-medium text-[var(--ink-primary)]">
                  右轨联网核对
                </span>
                <span className="text-[10.5px] text-[var(--ink-muted)]">
                  按当前布局核心槽位实时联网检索权威来源，核对政策/票价/参数并支持无损热修
                </span>
              </>
            )}
          </div>

          {onRunFactCheck ? (
            <button
              id="run-web-fact-check-btn"
              type="button"
              disabled={Boolean(factCheckRunning || isRunning)}
              onClick={onRunFactCheck}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1 text-[10.5px] font-medium text-[var(--ink-primary)] shadow-2xs transition hover:border-emerald-500 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {factCheckRunning ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Globe className="h-3 w-3 text-emerald-600" />
              )}
              {blueprint.webFactCheck ? "重新核对" : "联网核对"}
            </button>
          ) : null}
        </div>

        {blueprint.webFactCheck && blueprint.webFactCheck.sources.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-medium opacity-75">来源：</span>
            {blueprint.webFactCheck.sources.slice(0, 5).map((src, sIdx) => (
              <a
                key={`${src.url}-${sIdx}`}
                href={src.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full border border-emerald-300/80 bg-white px-2 py-0.5 text-[10px] text-emerald-800 transition hover:border-emerald-500 hover:underline"
              >
                <span className="font-semibold">{src.sourceLabel}</span>
                <span className="max-w-[150px] truncate text-[var(--ink-muted)]">
                  {src.title}
                </span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" />
              </a>
            ))}
          </div>
        ) : null}

        {blueprint.webFactCheck && blueprint.webFactCheck.patches.length > 0 ? (
          <div
            id="live-web-fact-patches"
            className="mt-0.5 grid gap-1.5 sm:grid-cols-2"
          >
            {blueprint.webFactCheck.patches.map((p, pIdx) => (
              <div
                key={`${p.widgetId}-${pIdx}`}
                className="rounded-md border border-amber-200 bg-white/90 px-2.5 py-1.5 text-[10.5px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-amber-950">
                    {p.widgetTitle} · {p.fieldSummary}
                  </span>
                  {p.sourceUrl ? (
                    <a
                      href={p.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[9.5px] text-emerald-700 hover:underline"
                    >
                      {p.sourceLabel}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  ) : (
                    <span className="text-[9.5px] text-[var(--ink-muted)]">
                      {p.sourceLabel}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                  <span className="text-rose-700 line-through">
                    {p.beforeValue}
                  </span>
                  <span className="text-[var(--ink-muted)]">→</span>
                  <span className="font-semibold text-emerald-800">
                    {p.afterValue}
                  </span>
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--ink-secondary)]">
                  {p.reason}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Interactive Live External API Bar (real weather refresh / destination weather & FX) */}
      {isWeatherBlueprint ? (
        <div
          id="live-weather-api-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-sky-50/65 px-3 py-2 text-[11.5px]"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-semibold text-sky-900">
              <CloudSun className="h-3.5 w-3.5 text-sky-600" />
              真实气象 API 互动
            </span>
            {[
              ...detectedCities,
              ...(["台北", "大理", "东京", "上海", "北京"] as const).filter(
                (c) => !detectedCities.includes(c),
              ),
            ]
              .slice(0, 6)
              .map((c) => (
              <button
                key={c}
                type="button"
                data-weather-city-pill={c}
                disabled={liveWeather.loading}
                onClick={() => handleFetchLiveWeather(c)}
                className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition ${
                  liveWeather.fetchedCity === c && liveWeather.data
                    ? "border-sky-600 bg-sky-600 text-white"
                    : "border-sky-200 bg-white text-sky-900 hover:border-sky-400"
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={weatherCityInput}
              data-weather-city-input="true"
              onChange={(e) => setWeatherCityInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !liveWeather.loading) {
                  e.preventDefault();
                  handleFetchLiveWeather();
                }
              }}
              placeholder="输入任意城市..."
              className="w-24 rounded-md border border-sky-200 bg-white px-2 py-1 text-[11px] text-[var(--ink-primary)] focus:border-sky-500 focus:outline-none"
            />
            <button
              id="fetch-live-weather-btn"
              type="button"
              disabled={liveWeather.loading}
              onClick={() => handleFetchLiveWeather()}
              className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-[11px] font-medium text-white shadow-2xs transition hover:bg-sky-700 disabled:opacity-50"
            >
              {liveWeather.loading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              拉取实时天气
            </button>
          </div>

          {liveWeather.data ? (
            <div
              data-live-weather-status="true"
              className="w-full font-mono text-[10px] text-emerald-700"
            >
              ✓ 已实时刷新：{liveWeather.data.resolvedName} {liveWeather.data.tempC}°C{" "}
              {liveWeather.data.condition}（降水 {liveWeather.data.precipProbPct}% ·{" "}
              {liveWeather.data.providerLabel} · {liveWeather.latencyMs}ms）
            </div>
          ) : liveWeather.error ? (
            <div className="w-full text-[10.5px] text-amber-700">
              {liveWeather.error}
            </div>
          ) : null}
        </div>
      ) : detectedCities.length > 0 || fxCurrency ? (
        <div
          id="live-destination-api-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-[11px]"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--ink-secondary)]">
              <Radio className="h-3 w-3 text-emerald-600" />
              真实 API 快捷联动：
            </span>
            {detectedCities.map((cityItem) => (
              <button
                key={cityItem}
                type="button"
                data-live-api="fetch-city-weather"
                data-city={cityItem}
                disabled={liveWeather.loading}
                onClick={() => handleFetchLiveWeather(cityItem)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition ${
                  liveWeather.fetchedCity === cityItem && liveWeather.data
                    ? "border-sky-600 bg-sky-600 text-white"
                    : "border-sky-200 bg-white text-sky-800 hover:border-sky-400 hover:bg-sky-50"
                }`}
              >
                {liveWeather.loading && weatherCityInput === cityItem ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <CloudSun
                    className={`h-3 w-3 ${
                      liveWeather.fetchedCity === cityItem && liveWeather.data
                        ? "text-white"
                        : "text-sky-600"
                    }`}
                  />
                )}
                查{cityItem}实况天气
              </button>
            ))}
            {fxCurrency ? (
              <button
                type="button"
                data-live-api="fetch-fx"
                disabled={liveFx.loading}
                onClick={handleFetchLiveFx}
                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-amber-800 transition hover:border-amber-400 hover:bg-amber-50"
              >
                {liveFx.loading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Coins className="h-3 w-3 text-amber-600" />
                )}
                查 CNY→{fxCurrency} 实时汇率
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
            {liveWeather.data ? (
              <span
                data-live-weather-pill="true"
                className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800"
              >
                {liveWeather.data.resolvedName} {liveWeather.data.tempC}°C ·{" "}
                {liveWeather.data.condition} · 降水 {liveWeather.data.precipProbPct}%
              </span>
            ) : liveWeather.error ? (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">
                天气：{liveWeather.error}
              </span>
            ) : null}
            {liveFx.data && fxCurrency && liveFx.data.rates[fxCurrency] ? (
              <span
                data-live-fx-pill="true"
                className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800"
              >
                1 CNY ≈ {liveFx.data.rates[fxCurrency]} {fxCurrency}
              </span>
            ) : liveFx.error ? (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">
                汇率：{liveFx.error}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Optical Waveguide Simulator Controls (Meta Ray-Ban Display & Android XR Glimmer) */}
      {isOpticalHud ? (
        <div
          id="glasses-optical-controls"
          className="mx-auto flex w-full max-w-[480px] flex-col gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2.5 text-[11px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
              <Eye
                className="h-3.5 w-3.5"
                style={{ color: isAndroidXrHud ? "#059669" : "var(--accent-cobalt)" }}
              />
              {isAndroidXrHud
                ? "Android XR Glimmer 光学镜片模拟"
                : "Meta 光学波导实景模拟"}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {GLASSES_BG_SCENE_IDS.map((sceneId) => {
                const sc = GLASSES_BG_SCENES[sceneId];
                const active = glassesScene === sceneId;
                return (
                  <button
                    key={sceneId}
                    id={`glasses-scene-${sceneId}-btn`}
                    type="button"
                    onClick={() => setGlassesScene(sceneId)}
                    title={sc.caption}
                    className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition ${
                      active
                        ? isAndroidXrHud
                          ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                          : "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                        : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    {sc.labelZh}
                  </button>
                );
              })}
              <input
                ref={customBgInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const nextUrl = URL.createObjectURL(file);
                  setCustomGlassesBgUrl(nextUrl);
                  setGlassesScene("custom");
                  setSpatialScene("custom");
                  e.target.value = "";
                }}
              />
              <button
                id="glasses-scene-upload-btn"
                type="button"
                onClick={() => customBgInputRef.current?.click()}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition ${
                  glassesScene === "custom"
                    ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                    : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <Upload className="h-2.5 w-2.5" />
                自定义图
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-[var(--border-hairline)] pt-2">
            <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--ink-secondary)]">
              <span>混合:</span>
              <select
                id="glasses-blend-select"
                value={glassesBlendMode}
                onChange={(e) =>
                  setGlassesBlendMode(e.target.value as GlassesBlendMode)
                }
                disabled={!hasGlassesPhoto}
                className="rounded border border-[var(--border-strong)] bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--ink-primary)] disabled:opacity-45"
              >
                {GLASSES_BLEND_MODES.map((m) => (
                  <option key={m} value={m}>
                    {GLASSES_BLEND_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--ink-secondary)]">
              <span>模糊</span>
              <input
                id="glasses-blur-slider"
                type="range"
                min={0}
                max={20}
                step={1}
                value={glassesBlurPx}
                disabled={!hasGlassesPhoto}
                onChange={(e) => setGlassesBlurPx(Number(e.target.value))}
                className="h-1.5 w-16 cursor-pointer accent-[var(--accent-cobalt)] disabled:opacity-40"
              />
              <span className="w-7 font-mono text-[10px] tabular-nums text-[var(--ink-muted)]">
                {glassesBlurPx}px
              </span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--ink-secondary)]">
              <span>环境光</span>
              <input
                id="glasses-brightness-slider"
                type="range"
                min={25}
                max={85}
                step={1}
                value={glassesBrightness}
                disabled={!hasGlassesPhoto}
                onChange={(e) => setGlassesBrightness(Number(e.target.value))}
                className="h-1.5 w-16 cursor-pointer accent-[var(--accent-cobalt)] disabled:opacity-40"
              />
              <span className="w-7 font-mono text-[10px] tabular-nums text-[var(--ink-muted)]">
                {glassesBrightness}%
              </span>
            </label>
          </div>
        </div>
      ) : null}

      {/* PICO OS 6 Cloud Crystal MR Passthrough Controls */}
      {isSpatialMr ? (
        <div
          id="pico-spatial-controls"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-sky-50/65 px-3 py-2 text-[11px]"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-sky-900">
              <Box className="h-3.5 w-3.5 text-sky-600" />
              PICO OS 6 · Cloud Crystal 彩色透视模拟
            </span>
            <button
              id="pico-passthrough-toggle-btn"
              type="button"
              onClick={() => setSpatialPassthroughOn((v) => !v)}
              className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition ${
                spatialPassthroughOn
                  ? "border-sky-600 bg-sky-600 text-white"
                  : "border-sky-200 bg-white text-sky-900"
              }`}
            >
              {spatialPassthroughOn ? "彩色透视: 开" : "纯空间背景"}
            </button>
            {(["spatial_room", "street", "grill"] as const).map((sid) => {
              const sc = GLASSES_BG_SCENES[sid];
              const active = spatialScene === sid && spatialPassthroughOn;
              return (
                <button
                  key={sid}
                  type="button"
                  onClick={() => {
                    setSpatialScene(sid);
                    setSpatialPassthroughOn(true);
                  }}
                  className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition ${
                    active
                      ? "border-sky-500 bg-white text-sky-700 shadow-2xs"
                      : "border-sky-200/80 bg-white/70 text-sky-900/80 hover:border-sky-400"
                  }`}
                >
                  {sc.labelZh}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-[10.5px] text-sky-900">
              <span>景深模糊</span>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={spatialBlurPx}
                disabled={!spatialPassthroughOn}
                onChange={(e) => setSpatialBlurPx(Number(e.target.value))}
                className="h-1.5 w-16 cursor-pointer accent-sky-600 disabled:opacity-40"
              />
              <span className="w-7 font-mono text-[10px] tabular-nums text-sky-800">
                {spatialBlurPx}px
              </span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-[10.5px] text-sky-900">
              <span>环境亮度</span>
              <input
                type="range"
                min={30}
                max={85}
                step={1}
                value={spatialBrightness}
                disabled={!spatialPassthroughOn}
                onChange={(e) => setSpatialBrightness(Number(e.target.value))}
                className="h-1.5 w-16 cursor-pointer accent-sky-600 disabled:opacity-40"
              />
              <span className="w-7 font-mono text-[10px] tabular-nums text-sky-800">
                {spatialBrightness}%
              </span>
            </label>
          </div>
        </div>
      ) : null}

      {/* Live UI Artboard */}
      <div
        id={
          isOpticalHud
            ? "glasses-lens-stage"
            : isSpatialMr
              ? "pico-spatial-stage"
              : undefined
        }
        style={isOpticalHud ? { isolation: "isolate" } : undefined}
        className={
          isOpticalHud
            ? `relative mx-auto w-full max-w-[480px] overflow-hidden rounded-[28px] border bg-black shadow-[0_18px_46px_rgba(15,23,42,0.34)] ${
                isAndroidXrHud ? "border-emerald-500/40" : "border-neutral-800"
              }`
            : isSpatialMr
              ? "relative w-full overflow-hidden rounded-[26px] border border-sky-400/35 bg-[#0b1322] p-4 shadow-[0_22px_54px_rgba(8,15,32,0.45)]"
              : "w-full"
        }
      >
        {isOpticalHud && hasGlassesPhoto && activeGlassesBgUrl ? (
          <>
            <div
              id="glasses-bg-photo"
              aria-hidden="true"
              className="pointer-events-none absolute -inset-6 z-0 select-none overflow-hidden"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeGlassesBgUrl}
                alt=""
                className="h-full w-full object-cover transition-[filter] duration-150"
                style={{
                  filter: `blur(${glassesBlurPx}px) brightness(${glassesBrightness / 100}) saturate(1.06)`,
                  transform: "scale(1.06)",
                }}
              />
            </div>
            <div
              id="glasses-lens-vignette"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[1]"
              style={{
                background:
                  "radial-gradient(ellipse at 50% 42%, rgba(0,0,0,0.04) 0%, rgba(4,10,20,0.28) 72%, rgba(0,0,0,0.58) 100%)",
                boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.14)",
              }}
            />
          </>
        ) : null}

        {isSpatialMr && spatialPassthroughOn && activeSpatialBgUrl ? (
          <>
            <div
              id="pico-passthrough-bg"
              aria-hidden="true"
              className="pointer-events-none absolute -inset-6 z-0 select-none overflow-hidden"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeSpatialBgUrl}
                alt=""
                className="h-full w-full object-cover transition-[filter] duration-150"
                style={{
                  filter: `blur(${spatialBlurPx}px) brightness(${spatialBrightness / 100}) saturate(1.08)`,
                  transform: "scale(1.05)",
                }}
              />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[1]"
              style={{
                background:
                  "radial-gradient(ellipse at 50% 35%, rgba(56,189,248,0.08) 0%, rgba(10,18,34,0.34) 70%, rgba(6,12,24,0.62) 100%)",
              }}
            />
          </>
        ) : null}

        <div
          id={
            isAndroidXrHud
              ? "android-xr-hud-frame"
              : isMetaHud
                ? "glasses-hud-frame"
                : isSpatialMr
                  ? "pico-os6-spatial-frame"
                  : device === "mobile"
                    ? "iphone-18-pro-frame"
                    : undefined
          }
          data-optical-blend={
            isOpticalHud
              ? hasGlassesPhoto
                ? glassesBlendMode
                : "none"
              : undefined
          }
          data-optical-scene={isOpticalHud ? glassesScene : undefined}
          style={
            isOpticalHud && hasGlassesPhoto
              ? { mixBlendMode: glassesBlendMode }
              : undefined
          }
          onKeyDown={
            isOpticalHud
              ? (e) => {
                  if (
                    e.key !== "ArrowDown" &&
                    e.key !== "ArrowUp" &&
                    e.key !== "ArrowRight" &&
                    e.key !== "ArrowLeft"
                  ) {
                    return;
                  }
                  const target = e.target as HTMLElement | null;
                  if (
                    target &&
                    target.tagName === "INPUT" &&
                    (e.key === "ArrowLeft" || e.key === "ArrowRight")
                  ) {
                    return;
                  }
                  const container = e.currentTarget;
                  const focusables = Array.from(
                    container.querySelectorAll<HTMLElement>(
                      'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]',
                    ),
                  ).filter((el) => el.offsetParent !== null);
                  if (focusables.length === 0) return;
                  e.preventDefault();
                  const currentIdx = target ? focusables.indexOf(target) : -1;
                  const delta =
                    e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
                  const nextIdx =
                    currentIdx === -1
                      ? 0
                      : (currentIdx + delta + focusables.length) %
                        focusables.length;
                  focusables[nextIdx]?.focus();
                }
              : undefined
          }
          className={`mx-auto flex w-full flex-col transition-all duration-200 ${
            isAndroidXrHud
              ? `android-xr-glimmer-hud relative z-[2] p-4 text-[14px] ${
                  hasGlassesPhoto ? "bg-transparent" : "bg-black"
                } ${
                  hasGlassesPhoto && glassesBlendMode !== "normal"
                    ? "glimmer-optical-blend"
                    : ""
                }`
              : isMetaHud
                ? `meta-display-hud relative z-[2] p-4 text-[14px] ${
                    hasGlassesPhoto ? "bg-transparent" : "bg-black"
                  } ${
                    hasGlassesPhoto && glassesBlendMode !== "normal"
                      ? "meta-optical-blend"
                      : ""
                  }`
                : isSpatialMr
                  ? "pico-os6-spatial-window relative z-[2] rounded-[22px] border border-sky-200/30 bg-[#10192b]/68 p-4 shadow-[0_18px_48px_rgba(2,8,23,0.48)] backdrop-blur-xl"
                  : device === "mobile"
                    ? "max-w-[396px] rounded-[30px] border-2 border-neutral-800/85 bg-white p-3.5 shadow-[0_12px_28px_rgba(23,23,23,0.12)]"
                    : isInlineCard
                      ? "max-w-[520px] rounded-2xl border border-[var(--border-strong)] bg-white p-4 shadow-sm"
                      : "w-full"
          } ${
            isOpticalHud
              ? "gap-3"
              : blueprint.polish.density === "spacious"
                ? "gap-4"
                : "gap-3"
          }`}
        >
          {showHardwareIntro ? (
            isAndroidXrHud ? (
              <div
                data-hardware-intro="top"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-400/25 bg-[#121716] px-3.5 py-2 text-[12px] text-[#f2faf6]"
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="h-2 w-2 rounded-full bg-[#34d399]" />
                  <ScanEye className="h-3.5 w-3.5 text-[#34d399]" />
                  Android XR · Jetpack Compose Glimmer 光学镜片
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#9eb5ad]">
                  <Mic className="h-3 w-3 text-[#34d399]" />
                  轮廓焦点(无涟漪) · 镜腿轻触 / Gemini
                </span>
              </div>
            ) : isMetaHud ? (
              <div
                data-hardware-intro="top"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/15 bg-[#14171d] px-3.5 py-2 text-[12px] text-[#edf2f7]"
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="h-2 w-2 rounded-full bg-[#52a9ff]" />
                  <Camera className="h-3.5 w-3.5 text-[#52a9ff]" />
                  Meta Display · 600×600 加色光学 HUD
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#a7b3c2]">
                  <Mic className="h-3 w-3 text-[#52a9ff]" />
                  ↑↓←→ 焦点 · Enter 捏合
                </span>
              </div>
            ) : isSpatialMr ? (
              <div
                data-hardware-intro="top"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-200/25 bg-[#141d2e]/78 px-3.5 py-2 text-[11.5px] text-[#f4f8ff] backdrop-blur-md"
              >
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <span className="h-2 w-2 rounded-full bg-[#38bdf8] shadow-[0_0_8px_#38bdf8]" />
                  <Box className="h-3.5 w-3.5 text-[#38bdf8]" />
                  PICO OS 6 · Cloud Crystal 空间窗口 · 40+ PPD
                </span>
                <span className="inline-flex items-center gap-2 font-mono text-[10.5px] text-[#cbd9ee]">
                  <span>PanoScreen 360°</span>
                  <span>·</span>
                  <span>眼动注视 + 捏合</span>
                </span>
              </div>
            ) : device === "mobile" ? (
              <div
                data-hardware-intro="top"
                className="mb-0.5 flex items-center justify-between gap-2 px-1 pt-0.5 text-[10px]"
              >
                <span className="font-mono font-semibold text-[var(--ink-secondary)]">
                  9:41
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-3 py-1 font-mono text-[9.5px] font-medium text-white shadow-xs">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  iPhone 18 Pro · 灵动岛 (3 实时活动)
                </span>
                <span className="font-mono text-[9.5px] text-[var(--ink-muted)]">
                  A20 Pro
                </span>
              </div>
            ) : null
          ) : null}

        {needsRouteBRun ? (
          <div
            id="route-b-pending-run-card"
            data-route-b-slot="pending"
            onClick={(e) => e.stopPropagation()}
            className={`flex flex-wrap items-center justify-between gap-3 border px-4 py-3 text-[12px] ${
              isAndroidXrHud
                ? "rounded-2xl border-emerald-400/45 bg-[#121716] text-[#f2faf6]"
                : isMetaHud
                  ? "rounded-2xl border-[#52a9ff]/45 bg-[#14171d] text-[#edf2f7]"
                  : isSpatialMr
                    ? "rounded-2xl border-sky-300/35 bg-[#141d2e]/80 text-[#f4f8ff]"
                    : "rounded-xl border-violet-200 bg-violet-50/75 text-violet-950"
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <Sparkles
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isAndroidXrHud
                      ? "text-[#34d399]"
                      : isSpatialMr
                        ? "text-[#38bdf8]"
                        : isMetaHud
                          ? "text-[#52a9ff]"
                          : "text-violet-600"
                  }`}
                />
                当前蓝图由「路线 A」生成，尚未运行路线 B 定制视觉槽位
              </div>
              <p
                className={`mt-1 text-[11.5px] leading-relaxed ${
                  isDarkSurface ? "text-[#a7b3c2]" : "text-violet-900/85"
                }`}
              >
                点击右侧按钮将三路并发调用 LLM 定制代码 Agent，为「{blueprint.intent.taskTitle}」实时编写专属 HTML/SVG/JS 交互槽位（不再显示空白占位壳）。
              </p>
            </div>
            {onRunRouteB ? (
              <button
                id="run-route-b-now-btn"
                type="button"
                disabled={isRunning}
                onClick={(e) => {
                  e.stopPropagation();
                  onRunRouteB();
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-semibold transition disabled:opacity-50 ${
                  isAndroidXrHud
                    ? "border border-[#34d399]/60 bg-[#34d399]/20 text-[#a7f3d0] hover:bg-[#34d399]/30"
                    : isSpatialMr
                      ? "border border-[#38bdf8]/60 bg-[#38bdf8]/20 text-[#bae6fd] hover:bg-[#38bdf8]/30"
                      : isMetaHud
                        ? "border border-[#52a9ff]/60 bg-[#52a9ff]/20 text-[#93c5fd] hover:bg-[#52a9ff]/30"
                        : "bg-violet-600 text-white shadow-xs hover:bg-violet-700"
                }`}
              >
                {isRunning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {isRunning ? "路线 B 生成中…" : "立即用路线 B 生成"}
              </button>
            ) : null}
          </div>
        ) : null}

        {renderCustomSlotBeforeSections && activeCustomSlot ? (
          <CustomSlotSandbox
            slot={activeCustomSlot}
            telemetry={blueprint.customSlotTelemetry}
            state={state}
            liveData={liveData}
            accent={accent}
            accentSoft={accentSoft}
            device={device}
            onPatchState={(patch) =>
              setState((prev) => ({ ...prev, ...patch }))
            }
            onRetryRouteB={onRunRouteB}
            isRunning={isRunning}
          />
        ) : null}

        {focusedEntity ? (
          <div
            id="live-focused-entity-banner"
            onClick={(e) => e.stopPropagation()}
            className={`flex flex-wrap items-center justify-between gap-2 border px-3 py-1.5 text-[11.5px] transition-all ${
              isOpticalHud || isSpatialMr ? "rounded-2xl" : "rounded-xl"
            }`}
            style={{
              backgroundColor: isDarkSurface ? accentSoft : `${accentSoft}cc`,
              borderColor: isDarkSurface ? `${accent}88` : `${accent}55`,
              color: isDarkSurface ? "var(--ink-primary)" : accent,
            }}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
              <span className="truncate font-medium">
                已联动聚焦「{focusedEntity.name}」
              </span>
              {!isOpticalHud ? (
                <span className="hidden text-[10.5px] opacity-80 sm:inline">
                  · 表格 / 卡片 / 图集 / 地图同步高亮
                </span>
              ) : null}
            </div>
            <button
              id="live-clear-focus-entity-btn"
              type="button"
              onClick={() => {
                setFocusedEntity(null);
                setActiveMapStop(null);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-current/25 px-2 py-0.5 text-[10.5px] font-medium transition hover:bg-black/5"
            >
              <X className="h-3 w-3" />
              取消聚焦
            </button>
          </div>
        ) : null}

        {(() => {
          const renderSlotCard = (
            slot: LayoutSlot,
            slotIdx: number,
            containerKey: string,
            insideLinkedGroup = false,
          ) => {
            const widget = widgetMap.get(slot.widgetId);
            if (!widget) return null;
            const isSelected = selectedWidgetId === widget.id;
            const isAlert = widget.componentType === "alert_callout";
            const prio = priorityMap[widget.id];
            const factSt = webFactStatusById.get(widget.id);
            const isStandaloneControlStrip =
              widget.componentType === "segmented_toggle" ||
              widget.componentType === "tab_switcher" ||
              widget.componentType === "filter_bar";
            const drivenTargetIds =
              resolvedTargetsByControl.get(widget.id) ??
              prio?.drivesWidgetIds ??
              [];
            const drivenTargetNames = drivenTargetIds
              .map((id) => widgetMap.get(id)?.title)
              .filter((t): t is string => Boolean(t))
              .slice(0, 3);
            const isHoveredTarget = hoveredTargetIds.has(widget.id);
            const isPulsing = Boolean(
              livePulse &&
                widget.interactionRole === "display" &&
                (livePulse.stateKeys.some((k) =>
                  widget.readsState.includes(k),
                ) ||
                  patchedWidgetIdSet.has(widget.id) ||
                  (livePulse.stateKeys.some((k) =>
                    controlWriteKeySet.has(k),
                  ) &&
                    (widget.componentType === "comparison_table" ||
                      widget.componentType === "item_card_grid" ||
                      widget.componentType === "media_gallery" ||
                      widget.componentType === "calendar_agenda" ||
                      widget.componentType === "bar_line_chart" ||
                      widget.componentType === "kpi_metric_row" ||
                      widget.componentType === "donut_breakdown_chart" ||
                      widget.componentType === "timeline_schedule" ||
                      widget.componentType === "map_route_placeholder" ||
                      widget.componentType === "markdown_brief" ||
                      widget.componentType === "key_value_details"))),
            );
            const dockedControls = dockedControlsByTarget.get(widget.id) ?? [];
            const singleDockedCtrl =
              dockedControls.length === 1 ? dockedControls[0] : null;
            const singleDockedIsSegmented = Boolean(
              singleDockedCtrl &&
                (singleDockedCtrl.componentType === "segmented_toggle" ||
                  singleDockedCtrl.componentType === "tab_switcher"),
            );
            const singleDockedOptionCount = singleDockedCtrl
              ? (() => {
                  const d =
                    controlEffectiveness.prunedControlPayloads[singleDockedCtrl.id] ??
                    liveData[singleDockedCtrl.id] ??
                    {};
                  return singleDockedCtrl.componentType === "tab_switcher"
                    ? asRecordArray(d.tabs).length
                    : asRecordArray(d.options).length;
                })()
              : 0;
            const canInlineDockInHeader = Boolean(
              singleDockedCtrl &&
                singleDockedIsSegmented &&
                !isSingleColumn &&
                slot.colSpan >= 8 &&
                singleDockedOptionCount > 0 &&
                singleDockedOptionCount <= 3,
            );

            const cardPaddingClass = isStandaloneControlStrip
              ? "px-3 py-2.5"
              : blueprint.polish.density === "spacious"
                ? "p-4"
                : "p-3.5";

            return (
              <div
                key={`${containerKey}-${slot.widgetId}-${slotIdx}`}
                id={`live-slot-${slot.widgetId}`}
                data-priority-tier={prio?.tier}
                data-priority-rank={prio?.rank}
                data-p1-control-driver={
                  prio?.isP1ControlDriver ? "true" : undefined
                }
                data-hig-control-bar={
                  isStandaloneControlStrip ? "true" : undefined
                }
                data-hig-linked-highlight={
                  isHoveredTarget ? "true" : undefined
                }
                data-in-linked-group={insideLinkedGroup ? "true" : undefined}
                onMouseEnter={
                  drivenTargetIds.length > 0
                    ? () => setHoveredControlId(widget.id)
                    : undefined
                }
                onMouseLeave={
                  drivenTargetIds.length > 0
                    ? () =>
                        setHoveredControlId((prev) =>
                          prev === widget.id ? null : prev,
                        )
                    : undefined
                }
                onClick={() => onSelectWidget(slot.widgetId)}
                style={{
                  ...(!isSingleColumn
                    ? {
                        gridColumn: `span ${Math.min(12, Math.max(1, slot.colSpan))} / span ${Math.min(12, Math.max(1, slot.colSpan))}`,
                        gridRow: `span ${Math.min(4, Math.max(1, slot.rowSpan))} / span ${Math.min(4, Math.max(1, slot.rowSpan))}`,
                      }
                    : {}),
                  ...(isHoveredTarget && !isAlert
                    ? {
                        borderColor: accent,
                        boxShadow: `0 0 0 1.5px ${accent}`,
                      }
                    : {}),
                }}
                className={`cursor-pointer transition-all ${
                  isOpticalHud || isSpatialMr ? "rounded-2xl" : "rounded-xl"
                } ${isPulsing ? "hig-live-pulse" : ""} ${
                  isAlert
                    ? ""
                    : `border ${
                        isAndroidXrHud
                          ? `border-emerald-300/22 bg-[#121716] ${cardPaddingClass}`
                          : isMetaHud
                            ? `border-white/15 bg-[#14171d] ${cardPaddingClass}`
                            : isSpatialMr
                              ? `border-sky-100/18 bg-[#141d2e]/74 backdrop-blur-md ${cardPaddingClass}`
                              : `${
                                  isStandaloneControlStrip
                                    ? "bg-[var(--surface-canvas)]/95"
                                    : "bg-white"
                                } ${cardPaddingClass}`
                      }`
                } ${
                  isSelected && !isAlert
                    ? isAndroidXrHud
                      ? "border-[#34d399] ring-2 ring-[#34d399]/50"
                      : isMetaHud
                        ? "border-[#52a9ff] ring-2 ring-[#52a9ff]/45"
                        : isSpatialMr
                          ? "border-[#38bdf8] ring-2 ring-[#38bdf8]/45"
                          : "ring-2 ring-[var(--accent-cobalt)]/25"
                    : !isAlert && !isDarkSurface
                      ? "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                      : ""
                }`}
              >
                {!isAlert &&
                widget.componentType !== "header_summary" &&
                widget.componentType !== "action_bar" &&
                !(widget.componentType === "tab_switcher" && drivenTargetNames.length === 0) ? (
                  <div
                    className={`${
                      isStandaloneControlStrip ? "mb-2" : "mb-2.5"
                    } flex flex-wrap items-center justify-between gap-2`}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {prio ? (
                        <span
                          title={`优先级排序 #${prio.rank} · ${prio.reason}`}
                          className={`shrink-0 rounded border px-1.5 py-0.2 font-mono text-[9px] font-semibold ${
                            isDarkSurface
                              ? prio.tier === "P1"
                                ? "border-emerald-300/45 bg-emerald-400/15 text-emerald-200"
                                : "border-white/20 bg-white/8 text-white/75"
                              : prio.tier === "P1"
                                ? "border-[#93c5fd] bg-[#eff6ff] text-[#1d4ed8]"
                                : prio.tier === "P2"
                                  ? "border-[#cbd5e1] bg-[#f8fafc] text-[#334155]"
                                  : "border-[#e2e8f0] bg-[#fafafa] text-[#64748b]"
                          }`}
                        >
                          {prio.isP1ControlDriver ? "P1 · 控参" : prio.tier}
                        </span>
                      ) : null}
                      <span
                        className={`font-semibold text-[var(--ink-primary)] ${
                          isOpticalHud ? "text-[14px]" : "text-[12px]"
                        }`}
                      >
                        {widget.title}
                      </span>
                      {(isStandaloneControlStrip ||
                        (!isOpticalHud &&
                          (widget.componentType === "stepper_toggle_group" ||
                            widget.componentType === "parameter_slider"))) &&
                      drivenTargetNames.length > 0 ? (
                        <span
                          title={`联动控制：${drivenTargetNames.join("、")}`}
                          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.2 text-[9.5px] font-medium ${
                            isDarkSurface
                              ? "bg-white/10 text-white/75"
                              : "bg-black/[0.045] text-[var(--ink-muted)]"
                          }`}
                        >
                          <Link2 className="h-2.5 w-2.5" style={{ color: accent }} />
                          联动：{drivenTargetNames.join(" · ")}
                          {drivenTargetIds.length > drivenTargetNames.length
                            ? ` +${drivenTargetIds.length - drivenTargetNames.length}`
                            : ""}
                        </span>
                      ) : null}
                      {isPulsing ? (
                        <span
                          data-live-pulse-badge="true"
                          className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.2 text-[9.5px] font-semibold"
                          style={{ backgroundColor: accentSoft, color: accent }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: accent }}
                          />
                          已联动
                        </span>
                      ) : null}
                      {factSt ? (
                        <span
                          data-web-fact-status={factSt.status}
                          title={`${factSt.note}${factSt.sourceLabel ? ` · 来源：${factSt.sourceLabel}` : ""}`}
                          className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 py-0.2 text-[9.5px] font-medium ${
                            factSt.status === "patched"
                              ? isDarkSurface
                                ? "border-amber-300/45 bg-amber-400/20 text-amber-200"
                                : "border-amber-300 bg-amber-50 text-amber-800"
                              : factSt.status === "verified"
                                ? isDarkSurface
                                  ? "border-emerald-300/45 bg-emerald-400/20 text-emerald-200"
                                  : "border-emerald-300 bg-emerald-50 text-emerald-800"
                                : isDarkSurface
                                  ? "border-white/20 bg-white/10 text-white/70"
                                  : "border-slate-200 bg-slate-50 text-slate-600"
                          }`}
                        >
                          {factSt.status === "patched"
                            ? "已联网修正"
                            : factSt.status === "verified"
                              ? "已联网核验 ✓"
                              : "待复核"}
                        </span>
                      ) : null}
                    </div>

                    {canInlineDockInHeader && singleDockedCtrl ? (
                      <div
                        id={`live-slot-${singleDockedCtrl.id}`}
                        data-hig-docked="inline"
                        data-docked-to={widget.id}
                        data-priority-tier={priorityMap[singleDockedCtrl.id]?.tier}
                        data-priority-rank={priorityMap[singleDockedCtrl.id]?.rank}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectWidget(singleDockedCtrl.id);
                        }}
                        className="shrink-0"
                      >
                        <WidgetErrorBoundary
                          key={singleDockedCtrl.id}
                          widgetTitle={singleDockedCtrl.title}
                        >
                          {renderWidget(singleDockedCtrl, { compactDocked: true })}
                        </WidgetErrorBoundary>
                      </div>
                    ) : !isOpticalHud ? (
                      <span className="font-mono text-[9.5px] text-[var(--ink-muted)]">
                        {widget.componentType}
                      </span>
                    ) : null}
                  </div>
                ) : isAlert && factSt ? (
                  <div className="mb-1 flex justify-end">
                    <span
                      data-web-fact-status={factSt.status}
                      title={`${factSt.note}${factSt.sourceLabel ? ` · 来源：${factSt.sourceLabel}` : ""}`}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-medium ${
                        factSt.status === "patched"
                          ? "border-amber-300 bg-amber-50 text-amber-800"
                          : "border-emerald-300 bg-emerald-50 text-emerald-800"
                      }`}
                    >
                      {factSt.status === "patched"
                        ? `已联网修正 · ${factSt.sourceLabel ?? "最新依据"}`
                        : `已联网核验 ✓ · ${factSt.sourceLabel ?? "最新依据"}`}
                    </span>
                  </div>
                ) : null}

                {!canInlineDockInHeader && dockedControls.length > 0 ? (
                  <div
                    className={`mb-2.5 border-b pb-2.5 ${
                      isDarkSurface
                        ? "border-white/12"
                        : "border-[var(--border-hairline)]"
                    } ${
                      !isSingleColumn && dockedControls.length >= 2
                        ? "grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                        : "flex flex-col gap-2"
                    }`}
                  >
                    {dockedControls.map((ctrl) => (
                      <div
                        key={ctrl.id}
                        id={`live-slot-${ctrl.id}`}
                        data-hig-docked="attached"
                        data-docked-to={widget.id}
                        data-priority-tier={priorityMap[ctrl.id]?.tier}
                        data-priority-rank={priorityMap[ctrl.id]?.rank}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectWidget(ctrl.id);
                        }}
                        className="flex min-w-0 flex-col gap-1"
                      >
                        {dockedControls.length >= 2 ||
                        (ctrl.title && ctrl.title !== widget.title) ? (
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                            <span>{ctrl.title}</span>
                          </div>
                        ) : null}
                        <WidgetErrorBoundary
                          key={ctrl.id}
                          widgetTitle={ctrl.title}
                        >
                          {renderWidget(ctrl)}
                        </WidgetErrorBoundary>
                      </div>
                    ))}
                  </div>
                ) : null}

                <WidgetErrorBoundary
                  key={widget.id}
                  widgetTitle={widget.title}
                >
                  {renderWidget(widget, { slotColSpan: slot.colSpan })}
                </WidgetErrorBoundary>
              </div>
            );
          };

          return colocatedBlocks.map((block, blockIdx) => {
            const showCustomSlotHere =
              activeCustomSlot && customSlotAfterSectionIdx === blockIdx;

            if (block.kind === "linked_group") {
              const useTwoColControlBar =
                !isSingleColumn && block.controls.length >= 2;
              return (
                <div
                  key={`${block.id}-${blockIdx}`}
                  className="flex flex-col gap-3"
                >
                  <div
                    id={`live-linked-group-${block.id}`}
                    data-hig-linked-group="true"
                    data-linked-group-id={block.id}
                    data-priority-tier={block.highestTier}
                    className={`overflow-hidden border transition-all ${
                      isAndroidXrHud
                        ? "rounded-2xl border-emerald-300/32 bg-[#0d1211]"
                        : isMetaHud
                          ? "rounded-2xl border-white/22 bg-[#0f1318]"
                          : isSpatialMr
                            ? "rounded-[22px] border-sky-200/28 bg-[#0e1729]/58 backdrop-blur-md"
                            : "rounded-2xl border-[var(--border-strong)]/80 bg-[var(--surface-canvas)]/55 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                    }`}
                  >
                    {/* Integrated Control Header fused directly above its linked panels */}
                    <div
                      data-hig-linked-controls="true"
                      className={`border-b ${
                        isOpticalHud ? "px-3 py-2.5" : "px-3.5 py-2.5"
                      } ${
                        isAndroidXrHud
                          ? "border-emerald-300/18 bg-emerald-400/[0.04]"
                          : isMetaHud
                            ? "border-white/12 bg-white/[0.04]"
                            : isSpatialMr
                              ? "border-sky-200/18 bg-sky-400/[0.06]"
                              : "border-[var(--border-hairline)] bg-[var(--surface-canvas)]/95"
                      }`}
                    >
                      <div
                        className={
                          useTwoColControlBar
                            ? "grid grid-cols-1 items-start gap-3 md:grid-cols-2"
                            : "flex flex-col gap-2.5"
                        }
                      >
                        {block.controls.map((ctrl) => {
                          const ctrlPrio = priorityMap[ctrl.id];
                          const ctrlSelected = selectedWidgetId === ctrl.id;
                          const ctrlTargets =
                            resolvedTargetsByControl.get(ctrl.id) ??
                            ctrlPrio?.drivesWidgetIds ??
                            [];
                          return (
                            <div
                              key={ctrl.id}
                              id={`live-slot-${ctrl.id}`}
                              data-hig-grouped-control="true"
                              data-linked-group-id={block.id}
                              data-priority-tier={ctrlPrio?.tier}
                              data-priority-rank={ctrlPrio?.rank}
                              data-p1-control-driver={
                                ctrlPrio?.isP1ControlDriver ? "true" : undefined
                              }
                              onMouseEnter={
                                ctrlTargets.length > 0
                                  ? () => setHoveredControlId(ctrl.id)
                                  : undefined
                              }
                              onMouseLeave={
                                ctrlTargets.length > 0
                                  ? () =>
                                      setHoveredControlId((prev) =>
                                        prev === ctrl.id ? null : prev,
                                      )
                                  : undefined
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectWidget(ctrl.id);
                              }}
                              className={`flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg transition-all ${
                                ctrlSelected
                                  ? isDarkSurface
                                    ? "bg-white/[0.06] p-1.5 ring-1 ring-white/35"
                                    : "bg-white/80 p-1.5 ring-2 ring-[var(--accent-cobalt)]/25"
                                  : ""
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  {ctrlPrio ? (
                                    <span
                                      title={`优先级排序 #${ctrlPrio.rank} · ${ctrlPrio.reason}`}
                                      className={`shrink-0 rounded border px-1.5 py-0.2 font-mono text-[9px] font-semibold ${
                                        isDarkSurface
                                          ? ctrlPrio.tier === "P1"
                                            ? "border-emerald-300/45 bg-emerald-400/15 text-emerald-200"
                                            : "border-white/20 bg-white/8 text-white/75"
                                          : ctrlPrio.tier === "P1"
                                            ? "border-[#93c5fd] bg-[#eff6ff] text-[#1d4ed8]"
                                            : "border-[#cbd5e1] bg-[#f8fafc] text-[#334155]"
                                      }`}
                                    >
                                      {ctrlPrio.isP1ControlDriver
                                        ? "P1 · 控参"
                                        : ctrlPrio.tier}
                                    </span>
                                  ) : null}
                                  <span
                                    className={`truncate font-semibold text-[var(--ink-primary)] ${
                                      isOpticalHud ? "text-[13px]" : "text-[11.5px]"
                                    }`}
                                  >
                                    {ctrl.title}
                                  </span>
                                </div>
                                {!isOpticalHud && ctrlTargets.length > 0 ? (
                                  <span
                                    title={`联动下方：${ctrlTargets
                                      .map((tid) => widgetMap.get(tid)?.title)
                                      .filter(Boolean)
                                      .join("、")}`}
                                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.2 text-[9.5px] font-medium ${
                                      isDarkSurface
                                        ? "bg-white/10 text-white/70"
                                        : "bg-black/[0.045] text-[var(--ink-muted)]"
                                    }`}
                                  >
                                    <Link2
                                      className="h-2.5 w-2.5"
                                      style={{ color: accent }}
                                    />
                                    联动下方 {ctrlTargets.length} 项
                                  </span>
                                ) : null}
                              </div>
                              <WidgetErrorBoundary
                                key={ctrl.id}
                                widgetTitle={ctrl.title}
                              >
                                {renderWidget(ctrl)}
                              </WidgetErrorBoundary>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Linked Information Panels directly attached inside the same frame */}
                    <div
                      data-hig-linked-body="true"
                      className={`${
                        isOpticalHud ? "p-2.5" : "p-3"
                      } ${
                        isSingleColumn
                          ? "flex flex-col gap-2.5"
                          : "grid grid-cols-12 gap-3"
                      }`}
                      style={
                        !isSingleColumn
                          ? { gridAutoFlow: "row dense" }
                          : undefined
                      }
                    >
                      {block.slots.map((slot, slotIdx) =>
                        renderSlotCard(slot, slotIdx, block.id, true),
                      )}
                    </div>
                  </div>

                  {showCustomSlotHere ? (
                    <CustomSlotSandbox
                      slot={activeCustomSlot}
                      telemetry={blueprint.customSlotTelemetry}
                      state={state}
                      liveData={liveData}
                      accent={accent}
                      accentSoft={accentSoft}
                      device={device}
                      onPatchState={(patch) =>
                        setState((prev) => ({ ...prev, ...patch }))
                      }
                      onRetryRouteB={onRunRouteB}
                      isRunning={isRunning}
                    />
                  ) : null}
                </div>
              );
            }

            return (
              <div
                key={`${block.id}-${blockIdx}`}
                className="flex flex-col gap-3"
              >
                <div
                  className={
                    isSingleColumn
                      ? "flex flex-col gap-2.5"
                      : "grid grid-cols-12 gap-3"
                  }
                  style={
                    !isSingleColumn
                      ? { gridAutoFlow: "row dense" }
                      : undefined
                  }
                >
                  {block.slots.map((slot, slotIdx) =>
                    renderSlotCard(slot, slotIdx, block.id, false),
                  )}
                </div>

                {showCustomSlotHere ? (
                  <CustomSlotSandbox
                    slot={activeCustomSlot}
                    telemetry={blueprint.customSlotTelemetry}
                    state={state}
                    liveData={liveData}
                    accent={accent}
                    accentSoft={accentSoft}
                    device={device}
                    onPatchState={(patch) =>
                      setState((prev) => ({ ...prev, ...patch }))
                    }
                    onRetryRouteB={onRunRouteB}
                    isRunning={isRunning}
                  />
                ) : null}
              </div>
            );
          });
        })()}

        {renderCustomSlotAtBottom && activeCustomSlot ? (
          <CustomSlotSandbox
            slot={activeCustomSlot}
            telemetry={blueprint.customSlotTelemetry}
            state={state}
            liveData={liveData}
            accent={accent}
            accentSoft={accentSoft}
            device={device}
            onPatchState={(patch) =>
              setState((prev) => ({ ...prev, ...patch }))
            }
            onRetryRouteB={onRunRouteB}
            isRunning={isRunning}
          />
        ) : null}

        {showHardwareIntro ? (
          isAndroidXrHud ? (
            <div
              data-hardware-intro="bottom"
              className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-400/20 bg-[#121716] px-3.5 py-2 font-mono text-[11px] text-[#9eb5ad]"
            >
              <span>
                {hasGlassesPhoto
                  ? `Glimmer ${glassesBlendMode} · 模糊 ${glassesBlurPx}px · 黑底=全透明 · 无涟漪焦点`
                  : "Jetpack Compose Glimmer · 黑底=透明 · Google Sans Flex ≥14dp"}
              </span>
              <span className="text-[#f2faf6]">
                HUD {blueprint.widgetPlan.widgets.length} 模块 · 优先级排序 · Jetpack Projected
              </span>
            </div>
          ) : isMetaHud ? (
            <div
              data-hardware-intro="bottom"
              className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/15 bg-[#14171d] px-3.5 py-2 font-mono text-[11px] text-[#a7b3c2]"
            >
              <span>
                {hasGlassesPhoto
                  ? `光学混合 ${glassesBlendMode} · 模糊 ${glassesBlurPx}px · 黑底=全透明 · Noto Sans`
                  : "纯黑光机直出 · 黑底=透明 · 深灰容器 · Noto Sans ≥16px"}
              </span>
              <span className="text-[#edf2f7]">
                HUD {blueprint.widgetPlan.widgets.length} 模块 · 优先级排序 · 20° FOV
              </span>
            </div>
          ) : isSpatialMr ? (
            <div
              data-hardware-intro="bottom"
              className="mt-1 flex flex-col items-center gap-2 border-t border-sky-200/18 pt-2.5"
            >
              <div className="flex w-full flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#cbd9ee]">
                <span>Cloud Crystal 空间材质 · 12ms 彩色透视 · 12 栅格工作台</span>
                <span className="text-[#7dd3fc]">
                  Shared Space · {blueprint.widgetPlan.widgets.length} 空间模块
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-28 rounded-full bg-sky-200/45 shadow-[0_0_10px_rgba(56,189,248,0.45)]" />
                <span className="h-2.5 w-2.5 rounded-full border border-sky-200/45 bg-sky-200/15" />
              </div>
            </div>
          ) : device === "mobile" ? (
            <div
              data-hardware-intro="bottom"
              className="mt-0.5 flex flex-col items-center gap-1.5 border-t border-[var(--border-hairline)] pt-2"
            >
              <div className="flex w-full items-center justify-between font-mono text-[9.5px] text-[var(--ink-muted)]">
                <span>Camera Control · 48MP + LiDAR</span>
                <span>6.3&quot; 120Hz · {blueprint.widgetPlan.widgets.length} 模块 · 优先级排序</span>
              </div>
              <div className="h-1 w-24 rounded-full bg-neutral-900/80" />
            </div>
          ) : null
        ) : null}
        </div>
      </div>

      {activeSheet ? (
        <div
          id="live-disclosure-sheet-modal"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 backdrop-blur-[2px] sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={activeSheet.title}
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="flex max-h-[82vh] w-full max-w-[540px] flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)]/95 shadow-2xl backdrop-blur-md"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--surface-canvas)]/90 px-5 py-3.5">
              <div>
                <h3 className="text-[14.5px] font-semibold text-[var(--ink-primary)]">
                  {activeSheet.title}
                </h3>
                {activeSheet.summary ? (
                  <p className="mt-0.5 text-[11.5px] text-[var(--ink-secondary)]">
                    {activeSheet.summary}
                  </p>
                ) : null}
              </div>
              <button
                id="close-live-sheet-btn"
                type="button"
                aria-label="关闭明细抽屉"
                onClick={() => setActiveSheet(null)}
                className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {activeSheet.groups.map((grp, idx) => (
                <div
                  key={`${grp.id}-sheet-${idx}`}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                        {grp.title}
                      </div>
                      {grp.subtitle ? (
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          {grp.subtitle}
                        </div>
                      ) : null}
                    </div>
                    {grp.badge ? (
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium"
                        style={{ backgroundColor: accentSoft, color: accent }}
                      >
                        {grp.badge}
                      </span>
                    ) : null}
                  </div>
                  {grp.content ? (
                    <p className="mt-2 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                      {grp.content}
                    </p>
                  ) : null}
                  {grp.details.length > 0 ? (
                    <dl className="mt-2.5 divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] pt-1">
                      {grp.details.map((d, dIdx) => (
                        <div
                          key={`${d.label}-sheet-${dIdx}`}
                          className="flex items-baseline justify-between gap-3 py-1.5 text-[12px]"
                        >
                          <dt className="text-[var(--ink-muted)]">{d.label}</dt>
                          <dd className="font-mono font-medium text-[var(--ink-primary)] tabular-nums">
                            {d.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {lightboxMedia ? (
        <div
          id="live-media-lightbox"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxMedia.title}
          onClick={() => setLightboxMedia(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-[720px] flex-col overflow-hidden rounded-2xl border border-white/15 bg-neutral-950 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-semibold">
                  {lightboxMedia.title}
                </div>
                {lightboxMedia.subtitle ? (
                  <div className="truncate text-[11px] text-neutral-400">
                    {lightboxMedia.subtitle}
                  </div>
                ) : null}
              </div>
              <button
                id="close-live-lightbox-btn"
                type="button"
                aria-label="关闭大图预览"
                onClick={() => setLightboxMedia(null)}
                className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-hidden bg-black p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxMedia.imageUrl}
                alt={lightboxMedia.title}
                referrerPolicy="no-referrer"
                className="max-h-[65vh] w-auto max-w-full rounded-lg object-contain"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-2.5 text-[11px] text-neutral-300">
              <span>
                来源：{lightboxMedia.sourceLabel ?? "Web 实景检索"}
              </span>
              {lightboxMedia.sourceUrl ? (
                <a
                  href={lightboxMedia.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-sky-400 hover:underline"
                >
                  查看原图来源
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
