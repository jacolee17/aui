"use client";

import { useMemo, useState } from "react";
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
    return /天气|气温|降雨|带伞|穿衣|气象|weather|forecast/i.test(combined);
  }, [blueprint.prompt, blueprint.intent.taskTitle, blueprint.intent.taskDomain]);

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
    data: LiveWeatherResponse | null;
    loading: boolean;
    error: string | null;
    latencyMs: number;
  }>({ data: null, loading: false, error: null, latencyMs: 0 });

  const [liveFx, setLiveFx] = useState<{
    data: LiveFxResponse | null;
    loading: boolean;
    error: string | null;
  }>({ data: null, loading: false, error: null });

  const handleFetchLiveWeather = async (cityOverride?: string) => {
    const target = (cityOverride ?? weatherCityInput).trim() || "台北";
    if (cityOverride !== undefined) setWeatherCityInput(cityOverride);
    setLiveWeather((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const { data, latencyMs } = await fetchClientWeather(target);
      setLiveWeather({ data, loading: false, error: null, latencyMs });
    } catch (err) {
      setLiveWeather((prev) => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : "实时天气查询失败",
      }));
    }
  };

  const handleFetchLiveFx = async () => {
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

  // Overlay live weather API response directly onto weather blueprint widgets
  const liveData = useMemo(() => {
    const base = computeOutcome.data;
    if (!isWeatherBlueprint || !liveWeather.data) return base;
    const w = liveWeather.data;
    const patched: Record<string, Record<string, unknown>> = { ...base };
    const forecastBullets = w.daily.map(
      (d) =>
        `${d.date}：${d.condition}，${d.minC}~${d.maxC}°C（降水概率 ${d.precipProbPct}%）`,
    );

    for (const widget of blueprint.widgetPlan.widgets) {
      if (widget.componentType === "header_summary") {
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
        patched[widget.id] = {
          severity: w.rainWarning ? "warning" : "info",
          title: w.rainWarning
            ? `${w.resolvedName} 实况降水提醒（${w.precipProbPct}%）`
            : `${w.resolvedName} 实况降水风险低（${w.precipProbPct}%）`,
          message: w.umbrellaAdvice,
        };
      } else if (widget.componentType === "markdown_brief") {
        patched[widget.id] = {
          heading: `${w.resolvedName} 实时穿衣与未来 3 日预报`,
          bullets: [w.clothingAdvice, ...forecastBullets],
          conclusion: `实时来源：${w.providerLabel}（经纬度 ${w.lat.toFixed(2)}°N, ${w.lng.toFixed(2)}°E）`,
        };
      } else if (widget.componentType === "key_value_details") {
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

  const accent = ACCENT_HEX[blueprint.polish.accent] ?? "#1d4ed8";
  const accentSoft = ACCENT_SOFT[blueprint.polish.accent] ?? "#eef3ff";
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
        const tags = (data.tags as string[] | undefined) ?? [];
        return (
          <div className="flex flex-col gap-2">
            <h3
              className={`font-semibold tracking-tight text-[var(--ink-primary)] ${
                isEditorial ? "text-[18px]" : "text-[15.5px]"
              }`}
            >
              {(data.title as string) ?? widget.title}
            </h3>
            {data.subtitle ? (
              <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                {String(data.subtitle)}
              </p>
            ) : null}
            {tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {tags.map((tag) => (
                  <span
                    key={tag}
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
        const metrics =
          (data.metrics as KpiMetric[] | undefined) ??
          (data.items as KpiMetric[] | undefined) ??
          [];
        const cols =
          (device === "mobile" || device === "glasses")
            ? "grid-cols-2"
            : metrics.length <= 3
              ? "grid-cols-3"
              : "grid-cols-4";
        return (
          <div className={`grid gap-2.5 ${cols}`}>
            {metrics.map((m) => (
              <div
                key={m.label}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2.5"
              >
                <div className="text-[10.5px] leading-snug text-[var(--ink-muted)]">
                  {m.label}
                </div>
                <div
                  className="mt-1 font-mono text-[16px] font-semibold tracking-tight"
                  style={{
                    color:
                      m.tone === "accent"
                        ? accent
                        : m.tone === "positive"
                          ? "#047857"
                          : m.tone === "warning"
                            ? "#b45309"
                            : "#171717",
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
        const sliders: SliderItem[] = Array.isArray(data.sliders)
          ? (data.sliders as SliderItem[])
          : typeof data.key === "string" || typeof data.stateKey === "string"
            ? [
                {
                  key: String(data.key ?? data.stateKey),
                  label: String(data.label ?? widget.title),
                  min: Number(data.min ?? 0),
                  max: Number(data.max ?? 100),
                  step: Number(data.step ?? 1),
                  unit: data.unit ? String(data.unit) : undefined,
                },
              ]
            : [];
        return (
          <div className="flex flex-col gap-3.5">
            {sliders.map((s) => {
              const current = Number(state[s.key] ?? s.min);
              const pct = Math.min(
                100,
                Math.max(0, ((current - s.min) / Math.max(1, s.max - s.min)) * 100),
              );
              const displayValue =
                s.unit === "元" && current >= 10000
                  ? `${(current / 10000).toFixed(current % 10000 === 0 ? 0 : 1)} 万`
                  : `${current}${s.unit ? ` ${s.unit}` : ""}`;
              return (
                <div key={s.key} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <label
                      htmlFor={`live-slider-${s.key}`}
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
                    id={`live-slider-${s.key}`}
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
        const stateKey = (data.stateKey as string) ?? "activeDay";
        const tabs =
          (data.tabs as Array<{ id: string; label: string }> | undefined) ?? [];
        const activeVal = String(state[stateKey] ?? tabs[0]?.id ?? "");
        return (
          <div className="flex flex-wrap gap-1.5 rounded-lg bg-[var(--surface-muted)] p-1">
            {tabs.map((tab) => {
              const active = activeVal === tab.id;
              return (
                <button
                  key={tab.id}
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
        const stateKey = (data.stateKey as string) ?? "strategy";
        const options =
          (data.options as Array<{ value: string; label: string }> | undefined) ?? [];
        const activeVal = String(state[stateKey] ?? options[0]?.value ?? "");
        return (
          <div
            className="grid gap-1 rounded-lg bg-[var(--surface-muted)] p-1"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))`,
            }}
          >
            {options.map((opt) => {
              const active = activeVal === opt.value;
              return (
                <button
                  key={opt.value}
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
        const facets =
          (data.facets as
            | Array<{
                key: string;
                label: string;
                options: Array<{ value: string; label: string }>;
              }>
            | undefined) ?? [];
        return (
          <div className="flex flex-wrap items-center gap-3">
            {facets.map((f) => (
              <div key={f.key} className="flex items-center gap-1.5">
                <span className="text-[11.5px] text-[var(--ink-muted)]">
                  {f.label}:
                </span>
                <select
                  value={String(state[f.key] ?? "all")}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => updateState(f.key, e.target.value)}
                  className="rounded-md border border-[var(--border-strong)] bg-white px-2 py-1 text-[12px] text-[var(--ink-primary)]"
                >
                  {f.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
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
        const series = (data.series as ChartPoint[] | undefined) ?? [];
        const legend = (data.legend as string[] | undefined) ?? ["主指标", "对照"];
        const maxVal = Math.max(
          1,
          ...series.flatMap((s) => [s.value, s.secondary ?? 0]),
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
                const h1 = (pt.value / maxVal) * plotH;
                const h2 = ((pt.secondary ?? 0) / maxVal) * plotH;
                return (
                  <g key={pt.label}>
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
                      {pt.value >= 10000 ? `${(pt.value / 10000).toFixed(1)}w` : pt.value}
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
                          {(pt.secondary ?? 0) >= 10000
                            ? `${((pt.secondary ?? 0) / 10000).toFixed(1)}w`
                            : pt.secondary}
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
        const segments = (data.segments as DonutSegment[] | undefined) ?? [];
        const total = Math.max(
          1,
          segments.reduce((s, seg) => s + seg.value, 0),
        );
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
                {arcs.map(({ seg, dash, offset }) => (
                  <circle
                    key={seg.label}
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
              {segments.map((seg) => (
                <div key={seg.label} className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)]">
                    <span
                      className="h-2.5 w-2.5 rounded-sm"
                      style={{ backgroundColor: seg.color }}
                    />
                    {seg.label}
                  </span>
                  <span className="font-mono text-[11px] font-medium text-[var(--ink-primary)]">
                    {seg.value} ({((seg.value / total) * 100).toFixed(0)}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case "comparison_table": {
        const columns = (data.columns as string[] | undefined) ?? [];
        const rows =
          (data.rows as Array<{ dimension: string; values: string[] }> | undefined) ?? [];
        const highlightCol = typeof data.highlightCol === "number" ? data.highlightCol : -1;
        return (
          <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)]">
            <table className="w-full border-collapse text-left text-[11.5px]">
              <thead>
                <tr className="bg-[var(--surface-muted)]">
                  {columns.map((col, idx) => (
                    <th
                      key={col}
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
                {rows.map((row) => (
                  <tr key={row.dimension} className="bg-white">
                    <td className="whitespace-nowrap px-2 py-1.5 font-medium text-[var(--ink-secondary)]">
                      {row.dimension}
                    </td>
                    {row.values.map((val, vIdx) => (
                      <td
                        key={`${row.dimension}-${vIdx}`}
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
        const stateKey = (data.stateKey as string) ?? "activeDay";
        const activeVal = String(state[stateKey] ?? data.activeDay ?? "");
        const daysMap = data.days as
          | Record<
              string,
              Array<{
                time: string;
                title: string;
                location?: string;
                duration?: string;
                note?: string;
              }>
            >
          | undefined;
        const items =
          (daysMap && activeVal ? daysMap[activeVal] : undefined) ??
          (data.items as
            | Array<{
                time: string;
                title: string;
                location?: string;
                duration?: string;
                note?: string;
              }>
            | undefined) ??
          (daysMap ? Object.values(daysMap)[0] : undefined) ??
          [];
        return (
          <div className="flex flex-col gap-2.5">
            {items.map((item) => (
              <div key={`${item.time}-${item.title}`} className="flex gap-3">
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
        const stateKey = (data.stateKey as string) ?? "activeDay";
        const activeVal = String(state[stateKey] ?? data.activeDay ?? "");
        const routesMap = data.routes as
          | Record<string, MapStopInput[]>
          | undefined;
        const stops =
          (routesMap && activeVal ? routesMap[activeVal] : undefined) ??
          (data.stops as MapStopInput[] | undefined) ??
          (routesMap ? Object.values(routesMap)[0] : undefined) ??
          [];
        const waterFeatures = data.waterFeatures as
          | MapWaterFeatureInput[]
          | undefined;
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
        const items =
          (data.items as Array<{ id: string; label: string; checked?: boolean }> | undefined) ?? [];
        return (
          <div className="flex flex-col gap-2">
            {items.map((item) => {
              const checked = checks[item.id] ?? Boolean(item.checked);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setChecks((prev) => ({ ...prev, [item.id]: !checked }));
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
        const items =
          (data.items as
            | Array<{
                title: string;
                subtitle: string;
                badge?: string;
                score?: string;
                tags?: string[];
              }>
            | undefined) ?? [];
        return (
          <div className={`grid gap-2.5 ${(device === "mobile" || device === "glasses") ? "grid-cols-1" : "grid-cols-2"}`}>
            {items.map((it) => (
              <div
                key={it.title}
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
                {it.tags ? (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {it.tags.map((t) => (
                      <span
                        key={t}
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
        const days = (data.days as string[] | undefined) ?? ["周一", "周二", "周三", "周四", "周五"];
        const events =
          (data.events as
            | Array<{
                day: string;
                timeRange: string;
                title: string;
                track: string;
                owner: string;
                conflict?: boolean;
              }>
            | undefined) ?? [];
        return (
          <div className={`grid gap-2 ${(device === "mobile" || device === "glasses") ? "grid-cols-1" : "grid-cols-5"}`}>
            {days.map((day) => {
              const dayEvents = events.filter((ev) => ev.day === day);
              return (
                <div
                  key={day}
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
                      dayEvents.map((ev) => (
                        <div
                          key={`${ev.day}-${ev.timeRange}-${ev.title}`}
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
        const bullets = (data.bullets as string[] | undefined) ?? [];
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
        const steps =
          (data.steps as
            | Array<{ id: string; title: string; status: string; desc?: string }>
            | undefined) ?? [];
        return (
          <div className={`grid gap-2.5 ${(device === "mobile" || device === "glasses") ? "grid-cols-1" : "grid-cols-3"}`}>
            {steps.map((st, idx) => (
              <div
                key={st.id}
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
        const fields =
          (data.fields as
            | Array<{
                key: string;
                label: string;
                inputType: "text" | "number" | "select";
                placeholder?: string;
                options?: Array<{ value: string; label: string }>;
              }>
            | undefined) ?? [];
        return (
          <div className={`grid gap-3 ${(device === "mobile" || device === "glasses") ? "grid-cols-1" : "grid-cols-2"}`}>
            {fields.map((field) => {
              const rawVal = state[field.key];
              const strVal = rawVal === undefined || rawVal === null ? "" : String(rawVal);
              return (
                <div key={field.key} className="flex flex-col gap-1">
                  <label
                    htmlFor={`live-form-${field.key}`}
                    className="text-[11.5px] font-medium text-[var(--ink-secondary)]"
                  >
                    {field.label}
                  </label>
                  {field.inputType === "select" ? (
                    <select
                      id={`live-form-${field.key}`}
                      value={strVal || field.options?.[0]?.value || ""}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => updateState(field.key, e.target.value)}
                      className="rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none"
                    >
                      {(field.options ?? []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={`live-form-${field.key}`}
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
        const pairs =
          (data.pairs as
            | Array<{
                label: string;
                value: string;
                stateKey?: string;
                hint?: string;
              }>
            | undefined) ?? [];
        return (
          <dl className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)]">
            {pairs.map((pair) => {
              const liveVal =
                pair.stateKey && state[pair.stateKey] !== undefined
                  ? String(state[pair.stateKey])
                  : pair.value;
              return (
                <div
                  key={pair.label}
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
                  weatherCityInput === c && liveWeather.data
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
                if (e.key === "Enter") {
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
            ) : null}
            {liveFx.data && fxCurrency && liveFx.data.rates[fxCurrency] ? (
              <span
                data-live-fx-pill="true"
                className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800"
              >
                1 CNY ≈ {liveFx.data.rates[fxCurrency]} {fxCurrency}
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
        className={`mx-auto flex w-full flex-col transition-all duration-200 ${
          isGlassesViewport
            ? "max-w-[440px] rounded-[24px] border border-emerald-500/40 bg-[#0b1220] p-4 shadow-[0_14px_34px_rgba(11,18,32,0.26)]"
            : device === "mobile"
              ? "max-w-[396px] rounded-[30px] border-2 border-neutral-800/85 bg-white p-3.5 shadow-[0_12px_28px_rgba(23,23,23,0.12)]"
              : isInlineCard
                ? "max-w-[520px] rounded-2xl border border-[var(--border-strong)] bg-white p-4 shadow-sm"
                : "w-full"
        } ${
          isGlassesViewport
            ? "gap-2.5"
            : blueprint.polish.density === "spacious"
              ? "gap-4"
              : "gap-3"
        }`}
      >
        {isGlassesViewport ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/25 bg-emerald-950/55 px-3 py-1.5 text-[10.5px] text-emerald-200">
            <span className="inline-flex items-center gap-1.5 font-mono font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <Camera className="h-3 w-3 text-emerald-300" />
              Meta Display · 12MP RGB · 600×600 · 20°
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-300/90">
              <Mic className="h-3 w-3" />
              Neural Band sEMG · 6 麦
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

        {activeCustomSlot &&
        activeCustomSlot.placement === "hero_top" &&
        blueprint.layoutPlan.sections[0]?.role !== "header" ? (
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

        {blueprint.layoutPlan.sections.map((section, sectionIdx) => {
          const showSlotAfterHeader =
            activeCustomSlot &&
            activeCustomSlot.placement === "hero_top" &&
            sectionIdx === 0 &&
            section.role === "header";
          const showSlotAfterPrimary =
            activeCustomSlot &&
            activeCustomSlot.placement === "after_primary" &&
            section.role === "primary_workspace";

          return (
            <div key={section.id} className="flex flex-col gap-3">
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
                {section.slots.map((slot) => {
                  const widget = widgetMap.get(slot.widgetId);
                  if (!widget) return null;
                  const isSelected = selectedWidgetId === widget.id;
                  const isAlert = widget.componentType === "alert_callout";

                  return (
                    <div
                      key={`${section.id}-${slot.widgetId}`}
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
                      className={`cursor-pointer rounded-xl transition-all ${
                        isAlert
                          ? ""
                          : `border ${
                              isGlassesViewport
                                ? "bg-white/95 border-emerald-200/70 p-3"
                                : `bg-white ${
                                    blueprint.polish.density === "spacious"
                                      ? "p-4"
                                      : "p-3.5"
                                  }`
                            }`
                      } ${
                        isSelected && !isAlert
                          ? isGlassesViewport
                            ? "ring-2 ring-emerald-400/60"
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
                          <span className="text-[12px] font-semibold text-[var(--ink-primary)]">
                            {widget.title}
                          </span>
                          <span className="font-mono text-[9.5px] text-[var(--ink-muted)]">
                            {widget.componentType}
                          </span>
                        </div>
                      ) : null}

                      {renderWidget(widget)}
                    </div>
                  );
                })}
              </div>

              {showSlotAfterHeader || showSlotAfterPrimary ? (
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

        {activeCustomSlot && activeCustomSlot.placement === "bottom_panel" ? (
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
          <div className="mt-0.5 flex items-center justify-between border-t border-slate-700/70 pt-2 font-mono text-[10px] text-slate-400">
            <span>Neural Band：轻捏确认 · 指尖滑动 · 旋腕微调</span>
            <span>HUD {blueprint.widgetPlan.widgets.length}/4 · 5000nits</span>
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
