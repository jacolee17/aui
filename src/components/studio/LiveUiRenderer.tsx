"use client";

import { Component, type ReactNode, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Info,
  RotateCcw,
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
} from "lucide-react";
import { InteractiveMap2D } from "@/components/studio/InteractiveMap2D";
import { CustomSlotSandbox } from "@/components/studio/CustomSlotSandbox";
import {
  fetchClientFx,
  fetchClientWeather,
} from "@/lib/connectors/client-tools";
import { detectTargetCity } from "@/lib/connectors/grounding";
import type {
  LiveFxResponse,
  LiveWeatherResponse,
} from "@/lib/connectors/types";
import type {
  MapStopInput,
  MapWaterFeatureInput,
} from "@/lib/runtime/map-projection";
import { resolveMockCustomSlot } from "@/lib/runtime/mock-custom-slots";
import type { FusionRoute } from "@/lib/schemas/runtime";
import {
  HARDWARE_SCENARIOS,
  type PreviewDeviceMode,
} from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import {
  computeLiveWidgetDataWithMeta,
  parseStateMap,
  parseWidgetDataMap,
} from "@/lib/runtime/compute-engine";
import type { UiBlueprint } from "@/lib/schemas/pipeline";
import type { WidgetSpec } from "@/lib/schemas/widgets";

interface LiveUiRendererProps {
  blueprint: UiBlueprint;
  device: PreviewDeviceMode;
  fusionRouteOverride?: FusionRoute;
  selectedWidgetId: string | null;
  onSelectWidget: (widgetId: string) => void;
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
}: LiveUiRendererProps) {
  const effectiveFusionRoute: FusionRoute =
    fusionRouteOverride ?? blueprint.fusionRoute ?? "route_a";
  const activeCustomSlot = useMemo(() => {
    if (effectiveFusionRoute !== "route_b") return null;
    return (
      blueprint.customSlot ??
      resolveMockCustomSlot(
        blueprint.prompt,
        blueprint.intent,
        blueprint.widgetPlan,
      )
    );
  }, [
    effectiveFusionRoute,
    blueprint.customSlot,
    blueprint.prompt,
    blueprint.intent,
    blueprint.widgetPlan,
  ]);
  const initialStateMap = useMemo(
    () => parseStateMap(blueprint.dataTrack.initialState),
    [blueprint.dataTrack.initialState],
  );
  const baseWidgetData = useMemo(
    () => parseWidgetDataMap(blueprint.dataTrack.widgetData),
    [blueprint.dataTrack.widgetData],
  );

  const [state, setState] = useState<Record<string, unknown>>(initialStateMap);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [resetNotice, setResetNotice] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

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

  const detectedCity = useMemo(
    () => detectTargetCity(blueprint.prompt, blueprint.intent),
    [blueprint.prompt, blueprint.intent],
  );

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

  // Overlay live weather API response directly onto weather-focused blueprint widgets (at most 1 per type)
  const liveData = useMemo(() => {
    const base = computeOutcome.data;
    if (!isWeatherBlueprint || !liveWeather.data) return base;
    const w = liveWeather.data;
    const patched: Record<string, Record<string, unknown>> = { ...base };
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
    return patched;
  }, [
    computeOutcome.data,
    isWeatherBlueprint,
    liveWeather.data,
    blueprint.widgetPlan.widgets,
  ]);

  const isGlassesDevice = device === "glasses";
  const accent = isGlassesDevice
    ? "#52a9ff"
    : (ACCENT_HEX[blueprint.polish.accent] ?? "#1d4ed8");
  const accentSoft = isGlassesDevice
    ? "rgba(82, 169, 255, 0.2)"
    : (ACCENT_SOFT[blueprint.polish.accent] ?? "#eef3ff");
  const shell = QUADRANT_SHELLS[blueprint.intent.quadrantAssessment.quadrant];
  const isInlineCard =
    blueprint.layoutPlan.viewport === "inline_card" ||
    blueprint.intent.quadrantAssessment.quadrant === "Q4_CARD";
  const isEditorial = blueprint.polish.surfaceTone === "editorial";

  const widgetMap = new Map(blueprint.widgetPlan.widgets.map((w) => [w.id, w]));

  const updateState = (key: string, value: unknown) => {
    setState((prev) => ({ ...prev, [key]: value }));
  };

  const resetAll = () => {
    setState(initialStateMap);
    setChecks({});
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

  const renderWidget = (widget: WidgetSpec) => {
    const data = liveData[widget.id] ?? {};

    switch (widget.componentType) {
      case "header_summary": {
        const tags = asArray<unknown>(data.tags)
          .map((t) => String(t ?? "").trim())
          .filter(Boolean);
        return (
          <div className="flex flex-col gap-2">
            <h3
              className={`font-semibold tracking-tight text-[var(--ink-primary)] ${
                isEditorial || isGlassesDevice ? "text-[18px]" : "text-[15.5px]"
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
          device === "mobile" || device === "glasses"
            ? "grid-cols-2"
            : metrics.length <= 3
              ? "grid-cols-3"
              : "grid-cols-4";
        return (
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
                    isGlassesDevice ? "text-[20px]" : "text-[16px]"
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
        const stateKey = typeof data.stateKey === "string" && data.stateKey ? data.stateKey : "activeDay";
        const tabs = asRecordArray(data.tabs).map((t, idx) => ({
          id: String(t.id ?? t.value ?? `tab_${idx}`),
          label: String(t.label ?? t.title ?? `标签 ${idx + 1}`),
        }));
        const activeVal = String(state[stateKey] ?? tabs[0]?.id ?? "");
        return (
          <div className="flex flex-wrap gap-1.5 rounded-lg bg-[var(--surface-muted)] p-1">
            {tabs.map((tab, idx) => {
              const active = activeVal === tab.id;
              return (
                <button
                  key={`${tab.id}-${idx}`}
                  id={`live-tab-${tab.id}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateState(stateKey, tab.id);
                  }}
                  className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition ${
                    active
                      ? "bg-white text-[var(--ink-primary)] shadow-xs"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                  style={active ? { color: accent } : undefined}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        );
      }

      case "segmented_toggle": {
        const stateKey = typeof data.stateKey === "string" && data.stateKey ? data.stateKey : "strategy";
        const options = asRecordArray(data.options).map((o, idx) => ({
          value: String(o.value ?? o.id ?? `opt_${idx}`),
          label: String(o.label ?? o.value ?? `选项 ${idx + 1}`),
        }));
        const activeVal = String(state[stateKey] ?? options[0]?.value ?? "");
        return (
          <div
            className="grid gap-1 rounded-lg bg-[var(--surface-muted)] p-1"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))`,
            }}
          >
            {options.map((opt, idx) => {
              const active = activeVal === opt.value;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  id={`live-toggle-${stateKey}-${opt.value}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateState(stateKey, opt.value);
                  }}
                  className={`whitespace-nowrap rounded-md px-1.5 py-1.5 text-[11px] font-medium transition ${
                    active
                      ? "bg-white shadow-xs"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                  style={active ? { color: accent } : undefined}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        );
      }

      case "filter_bar": {
        const facets = asRecordArray(data.facets).map((f, idx) => ({
          key: String(f.key ?? `facet_${idx}`),
          label: String(f.label ?? `筛选 ${idx + 1}`),
          options: asRecordArray(f.options).map((o, oIdx) => ({
            value: String(o.value ?? `opt_${oIdx}`),
            label: String(o.label ?? o.value ?? `选项 ${oIdx + 1}`),
          })),
        }));
        return (
          <div
            className="flex flex-wrap items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            {facets.map((f, idx) => (
              <div key={`${f.key}-${idx}`} className="flex items-center gap-1.5">
                <span className="text-[11.5px] text-[var(--ink-muted)]">
                  {f.label}:
                </span>
                <select
                  value={String(state[f.key] ?? f.options[0]?.value ?? "all")}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => updateState(f.key, e.target.value)}
                  className="rounded-md border border-[var(--border-strong)] bg-white px-2 py-1 text-[12px] text-[var(--ink-primary)]"
                >
                  {f.options.map((opt, oIdx) => (
                    <option key={`${opt.value}-${oIdx}`} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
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
        const hasSecondary = series.some((s) => (s.secondary ?? 0) > 0);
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
        );
      }

      case "comparison_table": {
        const columns = asArray<unknown>(data.columns).map((c) => String(c ?? ""));
        const rows = asRecordArray(data.rows).map((row, idx) => ({
          dimension: String(row.dimension ?? row.label ?? `项 ${idx + 1}`),
          values: asArray<unknown>(row.values).map((v) => String(v ?? "")),
        }));
        const highlightCol = typeof data.highlightCol === "number" ? data.highlightCol : -1;
        return (
          <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)]">
            <table className="w-full border-collapse text-left text-[11.5px]">
              <thead>
                <tr className="bg-[var(--surface-muted)]">
                  {columns.map((col, idx) => (
                    <th
                      key={`${col}-${idx}`}
                      className="whitespace-nowrap border-b border-[var(--border-hairline)] px-2 py-1.5 font-semibold text-[var(--ink-primary)]"
                      style={
                        idx === highlightCol
                          ? { backgroundColor: accentSoft, color: accent }
                          : undefined
                      }
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {rows.map((row, rIdx) => (
                  <tr key={`${row.dimension}-${rIdx}`} className="bg-white">
                    <td className="whitespace-nowrap px-2 py-1.5 font-medium text-[var(--ink-secondary)]">
                      {row.dimension}
                    </td>
                    {row.values.map((val, vIdx) => (
                      <td
                        key={`${rIdx}-${vIdx}`}
                        className="px-2 py-1.5 text-[var(--ink-primary)]"
                        style={
                          vIdx + 1 === highlightCol
                            ? { backgroundColor: `${accentSoft}80`, fontWeight: 500 }
                            : undefined
                        }
                      >
                        {val}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "timeline_schedule": {
        const stateKey = typeof data.stateKey === "string" && data.stateKey ? data.stateKey : "activeDay";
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
        const activeDayItems = daysMap && activeVal ? pickDayItems(daysMap[activeVal]) : [];
        const fallbackDayItems = daysMap ? pickDayItems(Object.values(daysMap)[0]) : [];
        const rawItems =
          activeDayItems.length > 0
            ? activeDayItems
            : asRecordArray(data.items).length > 0
              ? asRecordArray(data.items)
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
            {items.map((item, idx) => (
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
            ))}
          </div>
        );
      }

      case "map_route_placeholder": {
        const stateKey = typeof data.stateKey === "string" && data.stateKey ? data.stateKey : "activeDay";
        const activeVal = String(state[stateKey] ?? data.activeDay ?? "");
        const routesMap =
          data.routes && typeof data.routes === "object" && !Array.isArray(data.routes)
            ? (data.routes as Record<string, unknown>)
            : undefined;
        const activeStops = routesMap && activeVal ? asArray<MapStopInput>(routesMap[activeVal]) : [];
        const fallbackStops = routesMap ? asArray<MapStopInput>(Object.values(routesMap)[0]) : [];
        const stops =
          activeStops.length > 0
            ? activeStops
            : asArray<MapStopInput>(data.stops).length > 0
              ? asArray<MapStopInput>(data.stops)
              : fallbackStops;
        const waterFeatures = Array.isArray(data.waterFeatures)
          ? (data.waterFeatures as MapWaterFeatureInput[])
          : undefined;
        return (
          <InteractiveMap2D
            centerLabel={String(data.centerLabel ?? "2D 空间动线")}
            stops={stops}
            waterFeatures={waterFeatures}
            accent={accent}
            device={device}
          />
        );
      }

      case "checklist_panel": {
        const items = asRecordArray(data.items).map((item, idx) => ({
          id:
            typeof item.id === "string" && item.id.trim()
              ? item.id.trim()
              : `chk-${idx}`,
          label: String(item.label ?? item.title ?? `清单项 ${idx + 1}`),
          checked: Boolean(item.checked),
        }));
        return (
          <div className="flex flex-col gap-2">
            {items.map((item, idx) => {
              const checkKey = `${widget.id}:${item.id}:${idx}`;
              const checked = checks[checkKey] ?? item.checked;
              return (
                <button
                  key={checkKey}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setChecks((prev) => ({
                      ...prev,
                      [checkKey]: !(prev[checkKey] ?? item.checked),
                    }));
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
          <div className={`grid gap-2.5 ${device === "mobile" || device === "glasses" ? "grid-cols-1" : "grid-cols-2"}`}>
            {items.map((it, idx) => (
              <div
                key={`${it.title}-${idx}`}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                      {it.title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {it.subtitle}
                    </div>
                  </div>
                  {it.badge ? (
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                      style={{ backgroundColor: accentSoft, color: accent }}
                    >
                      {it.badge}
                    </span>
                  ) : null}
                </div>
                {it.tags.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {it.tags.map((t, tIdx) => (
                      <span
                        key={`${t}-${tIdx}`}
                        className="rounded bg-white px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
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
          <div className={`grid gap-2 ${device === "mobile" || device === "glasses" ? "grid-cols-1" : "grid-cols-5"}`}>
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
          <div className={`grid gap-2.5 ${device === "mobile" || device === "glasses" ? "grid-cols-1" : "grid-cols-3"}`}>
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
          <div className={`grid gap-3 ${device === "mobile" || device === "glasses" ? "grid-cols-1" : "grid-cols-2"}`}>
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
  const isGlassesViewport = device === "glasses";
  const isSingleColumn =
    device === "mobile" || isGlassesViewport || isInlineCard;

  const sections = blueprint.layoutPlan.sections;
  const hasLeadingHeader = sections[0]?.role === "header";
  const primarySectionIdx = sections.findIndex(
    (s) => s.role === "primary_workspace",
  );
  const customSlotAfterSectionIdx = !activeCustomSlot
    ? -1
    : activeCustomSlot.placement === "hero_top" && hasLeadingHeader
      ? 0
      : activeCustomSlot.placement === "after_primary"
        ? primarySectionIdx >= 0
          ? primarySectionIdx
          : sections.length > 0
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
                : resolvedHwId === "smartphone"
                  ? "border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                  : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)]"
            }`}
          >
            {resolvedHwId === "ai_glasses_rgb" ? (
              <Glasses className="h-3 w-3" />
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
        <div className="font-mono text-[10px] text-[var(--ink-muted)]">
          theme: {blueprint.polish.accent} · {blueprint.polish.density} ·{" "}
          {blueprint.polish.surfaceTone}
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
            {(["台北", "大理", "东京", "上海", "北京"] as const).map((c) => (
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
      ) : detectedCity || fxCurrency ? (
        <div
          id="live-destination-api-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-[11px]"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--ink-secondary)]">
              <Radio className="h-3 w-3 text-emerald-600" />
              真实 API 快捷联动：
            </span>
            {detectedCity ? (
              <button
                type="button"
                data-live-api="fetch-city-weather"
                disabled={liveWeather.loading}
                onClick={() => handleFetchLiveWeather(detectedCity)}
                className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-sky-800 transition hover:border-sky-400 hover:bg-sky-50"
              >
                {liveWeather.loading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <CloudSun className="h-3 w-3 text-sky-600" />
                )}
                查{detectedCity}实况天气
              </button>
            ) : null}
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

      {/* Live UI Artboard */}
      <div
        id={
          isGlassesViewport
            ? "glasses-hud-frame"
            : device === "mobile"
              ? "iphone-18-pro-frame"
              : undefined
        }
        onKeyDown={
          isGlassesViewport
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
          isGlassesViewport
            ? "meta-display-hud max-w-[480px] rounded-[26px] border border-white/20 bg-black p-4 text-[14px]"
            : device === "mobile"
              ? "max-w-[396px] rounded-[30px] border-2 border-neutral-800/85 bg-white p-3.5 shadow-[0_12px_28px_rgba(23,23,23,0.12)]"
              : isInlineCard
                ? "max-w-[520px] rounded-2xl border border-[var(--border-strong)] bg-white p-4 shadow-sm"
                : "w-full"
        } ${
          isGlassesViewport
            ? "gap-3"
            : blueprint.polish.density === "spacious"
              ? "gap-4"
              : "gap-3"
        }`}
      >
        {isGlassesViewport ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/15 bg-[#14171d] px-3.5 py-2 text-[12px] text-[#edf2f7]">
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
        ) : device === "mobile" ? (
          <div className="mb-0.5 flex items-center justify-between gap-2 px-1 pt-0.5 text-[10px]">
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
        ) : null}

        {renderCustomSlotBeforeSections && activeCustomSlot ? (
          <CustomSlotSandbox
            slot={activeCustomSlot}
            state={state}
            liveData={liveData}
            accent={accent}
            accentSoft={accentSoft}
            device={device}
            onPatchState={(patch) =>
              setState((prev) => ({ ...prev, ...patch }))
            }
          />
        ) : null}

        {sections.map((section, sectionIdx) => {
          const showCustomSlotHere =
            activeCustomSlot && customSlotAfterSectionIdx === sectionIdx;

          return (
            <div key={`${section.id}-${sectionIdx}`} className="flex flex-col gap-3">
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
                {section.slots.map((slot, slotIdx) => {
                  const widget = widgetMap.get(slot.widgetId);
                  if (!widget) return null;
                  const isSelected = selectedWidgetId === widget.id;
                  const isAlert = widget.componentType === "alert_callout";

                  return (
                    <div
                      key={`${section.id}-${slot.widgetId}-${slotIdx}`}
                      id={`live-slot-${slot.widgetId}`}
                      onClick={() => onSelectWidget(slot.widgetId)}
                      style={
                        !isSingleColumn
                          ? {
                              gridColumn: `span ${Math.min(12, Math.max(1, slot.colSpan))} / span ${Math.min(12, Math.max(1, slot.colSpan))}`,
                              gridRow: `span ${Math.min(4, Math.max(1, slot.rowSpan))} / span ${Math.min(4, Math.max(1, slot.rowSpan))}`,
                            }
                          : undefined
                      }
                      className={`cursor-pointer transition-all ${
                        isGlassesViewport ? "rounded-2xl" : "rounded-xl"
                      } ${
                        isAlert
                          ? ""
                          : `border ${
                              isGlassesViewport
                                ? "border-white/15 bg-[#14171d] p-3.5"
                                : `bg-white ${
                                    blueprint.polish.density === "spacious"
                                      ? "p-4"
                                      : "p-3.5"
                                  }`
                            }`
                      } ${
                        isSelected && !isAlert
                          ? isGlassesViewport
                            ? "border-[#52a9ff] ring-2 ring-[#52a9ff]/45"
                            : "ring-2 ring-[var(--accent-cobalt)]/25"
                          : !isAlert && !isGlassesViewport
                            ? "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                            : ""
                      }`}
                    >
                      {!isAlert &&
                      widget.componentType !== "header_summary" &&
                      widget.componentType !== "tab_switcher" &&
                      widget.componentType !== "action_bar" ? (
                        <div className="mb-2.5 flex items-center justify-between gap-2">
                          <span
                            className={`font-semibold text-[var(--ink-primary)] ${
                              isGlassesViewport ? "text-[14px]" : "text-[12px]"
                            }`}
                          >
                            {widget.title}
                          </span>
                          {!isGlassesViewport ? (
                            <span className="font-mono text-[9.5px] text-[var(--ink-muted)]">
                              {widget.componentType}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      <WidgetErrorBoundary
                        key={widget.id}
                        widgetTitle={widget.title}
                      >
                        {renderWidget(widget)}
                      </WidgetErrorBoundary>
                    </div>
                  );
                })}
              </div>

              {showCustomSlotHere ? (
                <CustomSlotSandbox
                  slot={activeCustomSlot}
                  state={state}
                  liveData={liveData}
                  accent={accent}
                  accentSoft={accentSoft}
                  device={device}
                  onPatchState={(patch) =>
                    setState((prev) => ({ ...prev, ...patch }))
                  }
                />
              ) : null}
            </div>
          );
        })}

        {renderCustomSlotAtBottom && activeCustomSlot ? (
          <CustomSlotSandbox
            slot={activeCustomSlot}
            state={state}
            liveData={liveData}
            accent={accent}
            accentSoft={accentSoft}
            device={device}
            onPatchState={(patch) =>
              setState((prev) => ({ ...prev, ...patch }))
            }
          />
        ) : null}

        {isGlassesViewport ? (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/15 bg-[#14171d] px-3.5 py-2 font-mono text-[11px] text-[#a7b3c2]">
            <span>黑底=透明 · 深灰容器 · Noto Sans ≥16px · 系统 Back 返回</span>
            <span className="text-[#edf2f7]">
              HUD {blueprint.widgetPlan.widgets.length}/4 · 20° FOV
            </span>
          </div>
        ) : device === "mobile" ? (
          <div className="mt-0.5 flex flex-col items-center gap-1.5 border-t border-[var(--border-hairline)] pt-2">
            <div className="flex w-full items-center justify-between font-mono text-[9.5px] text-[var(--ink-muted)]">
              <span>Camera Control · 48MP + LiDAR</span>
              <span>6.3&quot; 120Hz · {blueprint.widgetPlan.widgets.length}/6 模块</span>
            </div>
            <div className="h-1 w-24 rounded-full bg-neutral-900/80" />
          </div>
        ) : null}
      </div>
    </div>
  );
}
