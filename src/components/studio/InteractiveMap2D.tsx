"use client";

import { useMemo, useRef, useState } from "react";
import {
  Compass,
  LocateFixed,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Route,
} from "lucide-react";
import {
  computeScaleBar,
  projectMapStops,
  type MapStopInput,
  type MapWaterFeatureInput,
} from "@/lib/runtime/map-projection";
import type { PreviewDeviceMode } from "@/lib/catalog/hardware";

interface InteractiveMap2DProps {
  centerLabel?: string;
  stops: MapStopInput[];
  waterFeatures?: MapWaterFeatureInput[];
  accent?: string;
  device?: PreviewDeviceMode;
}

const VIEW_W = 360;
const VIEW_H = 236;
const MIN_ZOOM = 0.85;
const MAX_ZOOM = 2.8;

function formatCoord(lat?: number, lng?: number): string | null {
  if (lat === undefined || lng === undefined) return null;
  const ns = lat >= 0 ? "N" : "S";
  const ew = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(3)}°${ns}, ${Math.abs(lng).toFixed(3)}°${ew}`;
}

/**
 * Builds a gentle rounded SVG path connecting projected route stops.
 */
function buildRoutePath(points: Array<{ px: number; py: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].px} ${points[0].py}`;
  if (points.length === 2) {
    return `M ${points[0].px} ${points[0].py} L ${points[1].px} ${points[1].py}`;
  }
  const cmds: string[] = [`M ${points[0].px} ${points[0].py}`];
  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i];
    const next = points[i + 1];
    const midX = ((curr.px + next.px) / 2).toFixed(2);
    const midY = ((curr.py + next.py) / 2).toFixed(2);
    cmds.push(`Q ${curr.px} ${curr.py} ${midX} ${midY}`);
  }
  const last = points[points.length - 1];
  cmds.push(`L ${last.px} ${last.py}`);
  return cmds.join(" ");
}

export function InteractiveMap2D({
  centerLabel = "2D 空间动线",
  stops,
  waterFeatures,
  accent = "#1d4ed8",
  device = "desktop",
}: InteractiveMap2DProps) {
  const isGlasses = device === "glasses";
  const isMobile = device === "mobile";

  const projection = useMemo(
    () =>
      projectMapStops(stops, {
        width: VIEW_W,
        height: VIEW_H,
        paddingX: 68,
        paddingY: 38,
        waterFeatures,
      }),
    [stops, waterFeatures],
  );

  // Track selection by stop key so changing tabs/days resets gracefully without setState-in-effect
  const routeKey = useMemo(
    () => projection.stops.map((s) => `${s.order}:${s.name}`).join("|"),
    [projection.stops],
  );

  const [selection, setSelection] = useState<{
    routeKey: string;
    index: number;
  }>({ routeKey, index: 0 });
  const [viewport, setViewport] = useState<{
    routeKey: string;
    zoom: number;
    panX: number;
    panY: number;
  }>({ routeKey, zoom: 1, panX: 0, panY: 0 });

  const activeIndex =
    selection.routeKey === routeKey &&
    selection.index >= 0 &&
    selection.index < projection.stops.length
      ? selection.index
      : 0;
  const zoom = viewport.routeKey === routeKey ? viewport.zoom : 1;
  const panX = viewport.routeKey === routeKey ? viewport.panX : 0;
  const panY = viewport.routeKey === routeKey ? viewport.panY : 0;

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  }>({ active: false, startX: 0, startY: 0, origPanX: 0, origPanY: 0 });

  const activeStop = projection.stops[activeIndex] ?? null;
  const scaleBar = useMemo(
    () => computeScaleBar(projection.kmPerUnit, zoom, 56),
    [projection.kmPerUnit, zoom],
  );
  const fullRoutePath = useMemo(
    () => buildRoutePath(projection.stops),
    [projection.stops],
  );

  // Determine whether route is predominantly north-south (vertical) vs east-west (horizontal)
  // so labels automatically stagger left/right on vertical corridors and top/bottom on horizontal routes.
  const isPredominantlyVertical = useMemo(() => {
    if (projection.stops.length < 2) return false;
    const xs = projection.stops.map((s) => s.px);
    const ys = projection.stops.map((s) => s.py);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    return spanY > spanX * 1.15;
  }, [projection.stops]);

  const updateZoom = (delta: number) => {
    setViewport((prev) => {
      const baseZoom = prev.routeKey === routeKey ? prev.zoom : 1;
      const basePanX = prev.routeKey === routeKey ? prev.panX : 0;
      const basePanY = prev.routeKey === routeKey ? prev.panY : 0;
      const nextZoom = Number(
        Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, baseZoom + delta)).toFixed(2),
      );
      return {
        routeKey,
        zoom: nextZoom,
        panX: basePanX,
        panY: basePanY,
      };
    });
  };

  const resetView = () => {
    setViewport({ routeKey, zoom: 1, panX: 0, panY: 0 });
  };

  const focusStop = (index: number) => {
    setSelection({ routeKey, index });
    const target = projection.stops[index];
    if (!target) return;
    setViewport((prev) => {
      const z = prev.routeKey === routeKey ? prev.zoom : 1;
      if (z <= 1.05) {
        return { routeKey, zoom: z, panX: 0, panY: 0 };
      }
      const nextPanX = (VIEW_W / 2 - target.px) * 0.55;
      const nextPanY = (VIEW_H / 2 - target.py) * 0.55;
      return {
        routeKey,
        zoom: z,
        panX: Math.max(-120, Math.min(120, nextPanX)),
        panY: Math.max(-80, Math.min(80, nextPanY)),
      };
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement)?.closest?.("[data-map-pin='true']")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: panX,
      origPanY: panY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const nextPanX = Math.max(-130, Math.min(130, dragRef.current.origPanX + dx));
    const nextPanY = Math.max(-90, Math.min(90, dragRef.current.origPanY + dy));
    setViewport({ routeKey, zoom, panX: nextPanX, panY: nextPanY });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const transformAttr = `translate(${(VIEW_W / 2 + panX).toFixed(1)}, ${(
    VIEW_H / 2 +
    panY
  ).toFixed(1)}) scale(${zoom}) translate(${(-VIEW_W / 2).toFixed(1)}, ${(-VIEW_H / 2).toFixed(1)})`;

  const routeColor = isGlasses ? "#34d399" : accent;
  const endPinColor = isGlasses ? "#22d3ee" : "#047857";
  const canvasHeightClass = isGlasses
    ? "h-[168px]"
    : isMobile
      ? "h-[196px]"
      : "h-[214px]";

  if (projection.stops.length === 0) {
    return (
      <div className="flex h-[160px] flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] bg-[#f4f6f2] text-[12px] text-[var(--ink-muted)]">
        <MapPin className="mb-1.5 h-4 w-4 opacity-70" />
        暂无可绘制的 2D 路线点位
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-2"
      data-map-widget="interactive-2d"
      data-map-mode={projection.mode}
    >
      {/* Top Meta Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <div
          className={`inline-flex items-center gap-1.5 font-medium ${
            isGlasses ? "text-emerald-200" : "text-[var(--ink-secondary)]"
          }`}
        >
          <Navigation
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: routeColor }}
          />
          <span>{centerLabel}</span>
          <span
            className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] ${
              isGlasses
                ? "border border-emerald-400/30 bg-emerald-950/60 text-emerald-300"
                : projection.mode === "geo"
                  ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border border-[var(--border-hairline)] bg-white text-[var(--ink-muted)]"
            }`}
          >
            {projection.mode === "geo"
              ? "2D 经纬度投影"
              : projection.mode === "planar"
                ? "2D 平面坐标"
                : "2D 空间动线"}
          </span>
        </div>

        <div
          className={`flex items-center gap-2 font-mono text-[10.5px] ${
            isGlasses ? "text-emerald-300/80" : "text-[var(--ink-muted)]"
          }`}
        >
          <span>共 {projection.stops.length} 站</span>
          {projection.totalKm !== null && projection.totalKm > 0 ? (
            <span
              className={`inline-flex items-center gap-0.5 font-semibold ${
                isGlasses ? "text-emerald-200" : "text-[var(--ink-primary)]"
              }`}
            >
              <Route className="h-3 w-3" style={{ color: routeColor }} />
              约 {projection.totalKm} km
            </span>
          ) : null}
        </div>
      </div>

      {/* Unified Apple Maps Container: 2D Canvas + Docked Bottom Detail Sheet (zero pin occlusion) */}
      <div
        className={`overflow-hidden rounded-xl border ${
          isGlasses
            ? "border-emerald-400/25 bg-[#0a1419]"
            : "border-[#d8ded2] bg-[#edf2e8]"
        }`}
      >
        <div className={`relative select-none ${canvasHeightClass}`}>
          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
            role="img"
            aria-label={`2D 交互地图：${centerLabel}，共 ${projection.stops.length} 站`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <defs>
              <pattern
                id={`map-grid-${isGlasses ? "hud" : "light"}`}
                width="32"
                height="32"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 32 0 L 0 0 0 32"
                  fill="none"
                  stroke={isGlasses ? "rgba(52, 211, 153, 0.11)" : "rgba(130, 146, 124, 0.16)"}
                  strokeWidth="0.75"
                />
              </pattern>
              <filter id="pin-shadow" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow
                  dx="0"
                  dy="1.5"
                  stdDeviation="1.6"
                  floodColor="#0f172a"
                  floodOpacity="0.22"
                />
              </filter>
            </defs>

            <rect
              x="0"
              y="0"
              width={VIEW_W}
              height={VIEW_H}
              fill={`url(#map-grid-${isGlasses ? "hud" : "light"})`}
            />

            <g transform={transformAttr}>
              {/* Subtle terrain / park / road backdrop cues */}
              {!isGlasses ? (
                <g aria-hidden="true">
                  <ellipse cx="58" cy="52" rx="48" ry="26" fill="#dfead4" opacity="0.72" />
                  <ellipse cx="308" cy="186" rx="54" ry="28" fill="#dfead4" opacity="0.65" />
                  <ellipse cx="196" cy="30" rx="40" ry="18" fill="#e2ecd9" opacity="0.58" />
                  <path
                    d="M -20 192 Q 120 162 220 176 T 390 138"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="4"
                    opacity="0.72"
                  />
                  <path
                    d="M 42 -10 Q 92 104 82 250"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="3.2"
                    opacity="0.7"
                  />
                  <path
                    d="M 244 -10 Q 224 108 272 250"
                    fill="none"
                    stroke="#f8efe0"
                    strokeWidth="3.5"
                    opacity="0.72"
                  />
                  <path
                    d="M -10 82 Q 160 102 380 64"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="2.2"
                    opacity="0.58"
                  />
                </g>
              ) : (
                <g aria-hidden="true">
                  <circle
                    cx={VIEW_W / 2}
                    cy={VIEW_H / 2}
                    r="78"
                    fill="none"
                    stroke="rgba(52, 211, 153, 0.14)"
                    strokeDasharray="3 5"
                  />
                  <circle
                    cx={VIEW_W / 2}
                    cy={VIEW_H / 2}
                    r="128"
                    fill="none"
                    stroke="rgba(52, 211, 153, 0.09)"
                  />
                </g>
              )}

              {/* Projected real water bodies (e.g. Erhai Lake) */}
              {projection.waterFeatures.map((wf, idx) => {
                const poly = wf.points.map((p) => `${p.px},${p.py}`).join(" ");
                return (
                  <g key={`${wf.label ?? "water"}-${idx}`}>
                    <polygon
                      points={poly}
                      fill={isGlasses ? "rgba(34, 211, 238, 0.12)" : "#c9e4f5"}
                      stroke={isGlasses ? "rgba(34, 211, 238, 0.35)" : "#9acbe9"}
                      strokeWidth="1.2"
                    />
                    {wf.label ? (
                      <text
                        x={wf.centroid.px}
                        y={wf.centroid.py}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="600"
                        letterSpacing="0.08em"
                        fill={isGlasses ? "rgba(103, 232, 249, 0.65)" : "#3b82b6"}
                      >
                        {wf.label}
                      </text>
                    ) : null}
                  </g>
                );
              })}

              {/* Route Polyline Casing + Main Stroke */}
              {fullRoutePath ? (
                <g>
                  <path
                    d={fullRoutePath}
                    fill="none"
                    stroke={isGlasses ? "rgba(10, 20, 25, 0.85)" : "#ffffff"}
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.92"
                  />
                  <path
                    d={fullRoutePath}
                    fill="none"
                    stroke={routeColor}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={fullRoutePath}
                    fill="none"
                    stroke={isGlasses ? "#a7f3d0" : "#ffffff"}
                    strokeWidth="1.1"
                    strokeDasharray="4 8"
                    strokeLinecap="round"
                    opacity="0.65"
                  />
                </g>
              ) : null}

              {/* Leg midpoint distance chips (only on long unobstructed segments >= 84 units) */}
              {projection.stops.map((stop, idx) => {
                if (idx === 0 || stop.legKm === null) return null;
                const prev = projection.stops[idx - 1];
                const distUnits = Math.hypot(stop.px - prev.px, stop.py - prev.py);
                if (distUnits < 84) return null;
                const mx = (prev.px + stop.px) / 2;
                const my = (prev.py + stop.py) / 2;
                const isActiveLeg = activeIndex === idx || activeIndex === idx - 1;
                return (
                  <g key={`leg-${idx}`} transform={`translate(${mx.toFixed(1)}, ${my.toFixed(1)})`}>
                    <rect
                      x="-20"
                      y="-8"
                      width="40"
                      height="16"
                      rx="8"
                      fill={
                        isGlasses
                          ? "rgba(15, 23, 42, 0.88)"
                          : isActiveLeg
                            ? "#1e293b"
                            : "rgba(255, 255, 255, 0.92)"
                      }
                      stroke={
                        isGlasses
                          ? "rgba(52, 211, 153, 0.45)"
                          : isActiveLeg
                            ? "#1e293b"
                            : "#cbd5e1"
                      }
                      strokeWidth="0.85"
                    />
                    <text
                      x="0"
                      y="2.8"
                      textAnchor="middle"
                      fontSize="8.5"
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                      fontWeight="600"
                      fill={
                        isGlasses
                          ? "#6ee7b7"
                          : isActiveLeg
                            ? "#ffffff"
                            : "#334155"
                      }
                    >
                      {stop.legKm}km
                    </text>
                  </g>
                );
              })}

              {/* Interactive Map Pins + Smart Non-Colliding Halo Labels */}
              {projection.stops.map((stop, idx) => {
                const isSelected = idx === activeIndex;
                const isLast =
                  idx === projection.stops.length - 1 &&
                  projection.stops.length > 1;
                const fill = isLast ? endPinColor : routeColor;

                let labelX = 0;
                let labelY = 20;
                let textAnchor: "start" | "middle" | "end" = "middle";

                if (isPredominantlyVertical) {
                  // Alternate left / right for vertical corridors so labels never stack vertically
                  const placeLeft =
                    stop.px > VIEW_W - 98 ? true : stop.px < 98 ? false : idx % 2 === 0;
                  labelX = placeLeft ? -14 : 14;
                  labelY = 3.5;
                  textAnchor = placeLeft ? "end" : "start";
                } else {
                  const placeAbove =
                    stop.py > VIEW_H * 0.62 || (idx % 2 === 1 && stop.py > 52);
                  labelY = placeAbove ? -15 : 20;
                  textAnchor =
                    stop.px < 82 ? "start" : stop.px > VIEW_W - 82 ? "end" : "middle";
                  labelX =
                    textAnchor === "start" ? -5 : textAnchor === "end" ? 5 : 0;
                }

                return (
                  <g
                    key={`${stop.order}-${stop.name}`}
                    data-map-pin="true"
                    data-pin-index={idx}
                    transform={`translate(${stop.px}, ${stop.py})`}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      focusStop(idx);
                    }}
                  >
                    {isSelected ? (
                      <circle
                        r="16"
                        fill={fill}
                        opacity={isGlasses ? "0.28" : "0.18"}
                      />
                    ) : null}

                    <circle r="17" fill="transparent" />

                    <circle
                      r={isSelected ? "10.5" : "8.5"}
                      fill={fill}
                      stroke="#ffffff"
                      strokeWidth={isSelected ? "2.4" : "1.8"}
                      filter={isGlasses ? undefined : "url(#pin-shadow)"}
                    />
                    <text
                      y="3.3"
                      textAnchor="middle"
                      fontSize={isSelected ? "10" : "9"}
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                      fontWeight="700"
                      fill={isGlasses ? "#042f2e" : "#ffffff"}
                    >
                      {stop.order}
                    </text>

                    <text
                      x={labelX}
                      y={labelY}
                      textAnchor={textAnchor}
                      fontSize={isSelected ? "10.5" : "9.5"}
                      fontWeight={isSelected ? "700" : "600"}
                      fill={isGlasses ? "#ecfdf5" : "#0f172a"}
                      stroke={isGlasses ? "#0a1419" : "#ffffff"}
                      strokeWidth="3.5"
                      paintOrder="stroke"
                    >
                      {stop.name}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Top-left Floating Liquid Glass Compass + Dynamic Scale Bar */}
          <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5">
            <div
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md ${
                isGlasses
                  ? "border border-emerald-400/30 bg-black/60 text-emerald-200"
                  : "border border-white/80 bg-white/82 text-[#1e293b] shadow-xs"
              }`}
            >
              <Compass className="h-3 w-3" style={{ color: routeColor }} />
              <span>N</span>
            </div>

            {scaleBar ? (
              <div
                className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 backdrop-blur-md ${
                  isGlasses
                    ? "border border-emerald-400/25 bg-black/55 text-emerald-200"
                    : "border border-white/80 bg-white/82 text-[#334155] shadow-xs"
                }`}
              >
                <div
                  className={`h-1.5 border-x border-b ${
                    isGlasses ? "border-emerald-300" : "border-[#334155]"
                  }`}
                  style={{ width: `${Math.max(22, Math.round(scaleBar.widthUnits * 0.56))}px` }}
                />
                <span className="font-mono text-[9.5px] font-semibold leading-none">
                  {scaleBar.label}
                </span>
              </div>
            ) : null}
          </div>

          {/* Top-right Apple HIG Liquid Glass Zoom & Fit Controls */}
          <div
            className={`absolute top-2 right-2 flex flex-col overflow-hidden rounded-xl backdrop-blur-md ${
              isGlasses
                ? "border border-emerald-400/30 bg-black/65 text-emerald-100"
                : "border border-white/85 bg-white/84 text-[#0f172a] shadow-sm"
            }`}
          >
            <button
              type="button"
              data-map-action="zoom-in"
              onClick={(e) => {
                e.stopPropagation();
                updateZoom(0.35);
              }}
              className={`flex h-6.5 w-6.5 items-center justify-center transition ${
                isGlasses ? "hover:bg-emerald-400/20" : "hover:bg-black/5"
              }`}
              aria-label="放大地图"
              title="放大"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <div
              className={`h-px w-full ${
                isGlasses ? "bg-emerald-400/20" : "bg-black/8"
              }`}
            />
            <button
              type="button"
              data-map-action="zoom-out"
              onClick={(e) => {
                e.stopPropagation();
                updateZoom(-0.35);
              }}
              className={`flex h-6.5 w-6.5 items-center justify-center transition ${
                isGlasses ? "hover:bg-emerald-400/20" : "hover:bg-black/5"
              }`}
              aria-label="缩小地图"
              title="缩小"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <div
              className={`h-px w-full ${
                isGlasses ? "bg-emerald-400/20" : "bg-black/8"
              }`}
            />
            <button
              type="button"
              data-map-action="reset-view"
              onClick={(e) => {
                e.stopPropagation();
                resetView();
              }}
              className={`flex h-6.5 w-6.5 items-center justify-center transition ${
                isGlasses ? "hover:bg-emerald-400/20" : "hover:bg-black/5"
              }`}
              aria-label="重置地图视角"
              title="复位全览"
            >
              <LocateFixed className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Docked Active Stop Detail Sheet (clean hairline attachment, zero map occlusion) */}
        {activeStop ? (
          <div
            data-map-callout="true"
            className={`border-t px-3 py-2 ${
              isGlasses
                ? "border-emerald-400/25 bg-[#0e1b21] text-emerald-50"
                : "border-[#d8ded2] bg-white/95 text-[var(--ink-primary)]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full font-mono text-[9.5px] font-bold text-white"
                  style={{
                    backgroundColor:
                      activeIndex === projection.stops.length - 1 &&
                      projection.stops.length > 1
                        ? endPinColor
                        : routeColor,
                  }}
                >
                  {activeStop.order}
                </span>
                <span className="truncate text-[12px] font-semibold">
                  {activeStop.name}
                </span>
                {activeStop.area ? (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium ${
                      isGlasses
                        ? "bg-emerald-400/20 text-emerald-200"
                        : "bg-[#f1f5f9] text-[#475569]"
                    }`}
                  >
                    {activeStop.area}
                  </span>
                ) : null}
              </div>

              <span
                className="shrink-0 font-mono text-[10px] font-medium"
                style={{ color: routeColor }}
              >
                {activeStop.legKm !== null
                  ? `距上站 ${activeStop.legKm} km`
                  : activeIndex === 0
                    ? "起点站"
                    : ""}
              </span>
            </div>

            {activeStop.note ? (
              <p
                className={`mt-1 text-[11px] leading-snug ${
                  isGlasses ? "text-emerald-200/85" : "text-[var(--ink-secondary)]"
                }`}
              >
                {activeStop.note}
              </p>
            ) : null}

            {formatCoord(activeStop.lat, activeStop.lng) ? (
              <div
                className={`mt-0.5 font-mono text-[9.5px] ${
                  isGlasses ? "text-emerald-300/75" : "text-[var(--ink-muted)]"
                }`}
              >
                WGS84 · {formatCoord(activeStop.lat, activeStop.lng)}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Clickable Stop Selector Strip */}
      <div className="flex flex-wrap gap-1.5">
        {projection.stops.map((stop, idx) => {
          const isSelected = idx === activeIndex;
          const isLast =
            idx === projection.stops.length - 1 && projection.stops.length > 1;
          return (
            <button
              key={`pill-${stop.order}-${stop.name}`}
              type="button"
              data-map-stop-pill={idx}
              onClick={(e) => {
                e.stopPropagation();
                focusStop(idx);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition ${
                isGlasses
                  ? isSelected
                    ? "border-emerald-400/70 bg-emerald-400/20 text-emerald-50"
                    : "border-emerald-400/25 bg-black/40 text-emerald-200/80 hover:border-emerald-400/45"
                  : isSelected
                    ? "border-transparent text-white shadow-2xs"
                    : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              }`}
              style={
                !isGlasses && isSelected
                  ? { backgroundColor: isLast ? endPinColor : routeColor }
                  : undefined
              }
            >
              <span className="font-mono text-[10px] font-bold opacity-90">
                {stop.order}
              </span>
              <span className="font-medium">{stop.name}</span>
              {stop.legKm !== null ? (
                <span className="font-mono text-[9.5px] opacity-80">
                  +{stop.legKm}km
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
