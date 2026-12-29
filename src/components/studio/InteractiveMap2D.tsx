"use client";

import { useId, useMemo, useRef, useState } from "react";
import {
  Bike,
  Car,
  Compass,
  Footprints,
  Loader2,
  LocateFixed,
  MapPin,
  Minus,
  Navigation,
  Plus,
  PlusCircle,
  Route,
  Search,
  Star,
  X,
} from "lucide-react";
import {
  computeScaleBar,
  projectMapStops,
  type MapStopInput,
  type MapWaterFeatureInput,
} from "@/lib/runtime/map-projection";
import {
  fetchClientPlaces,
  fetchClientRoute,
} from "@/lib/connectors/client-tools";
import type {
  LivePlaceResult,
  LiveRouteResponse,
  RouteTravelMode,
} from "@/lib/connectors/types";
import type { PreviewDeviceMode } from "@/lib/catalog/hardware";

import { matchesFocusedEntity } from "@/lib/runtime/reactive-bridge";

interface InteractiveMap2DProps {
  centerLabel?: string;
  stops: MapStopInput[];
  waterFeatures?: MapWaterFeatureInput[];
  accent?: string;
  device?: PreviewDeviceMode;
  focusedStopName?: string | null;
  focusedStopSeq?: number;
  onSelectStop?: (stop: { name: string; area?: string; order: number }) => void;
}

const VIEW_W = 360;
const VIEW_H = 236;
const MIN_ZOOM = 0.85;
const MAX_ZOOM = 2.8;

type MapRouteDisplayMode = "direct" | RouteTravelMode;

function formatCoord(lat?: number, lng?: number): string | null {
  if (lat === undefined || lng === undefined) return null;
  const ns = lat >= 0 ? "N" : "S";
  const ew = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(3)}°${ns}, ${Math.abs(lng).toFixed(3)}°${ew}`;
}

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

function buildPolylinePath(points: Array<{ px: number; py: number }>): string {
  if (points.length < 2) return "";
  return points
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.px} ${p.py}`)
    .join(" ");
}

function computeStopListKey(list: MapStopInput[]): string {
  return list
    .map((s, idx) => `${typeof s.order === "number" && Number.isFinite(s.order) ? s.order : idx + 1}:${String(s.name ?? "")}`)
    .join("|");
}

export function InteractiveMap2D({
  centerLabel = "2D 空间动线",
  stops,
  waterFeatures,
  accent = "#1d4ed8",
  device = "desktop",
  focusedStopName,
  focusedStopSeq = 0,
  onSelectStop,
}: InteractiveMap2DProps) {
  const svgUid = useId().replace(/:/g, "");
  const gridPatternId = `map-grid-${svgUid}`;
  const pinShadowId = `pin-shadow-${svgUid}`;
  const isGlasses =
    device === "glasses" || device === "android_xr" || device === "spatial_mr";
  const isMobile = device === "mobile";

  const safeStops = useMemo<MapStopInput[]>(
    () => (Array.isArray(stops) ? stops.filter((s) => Boolean(s) && typeof s === "object") : []),
    [stops],
  );

  const baseRouteKey = useMemo(() => computeStopListKey(safeStops), [safeStops]);

  // User-added real POI stops (scoped to current baseRouteKey so switching days resets cleanly)
  const [addedStopsState, setAddedStopsState] = useState<{
    routeKey: string;
    items: MapStopInput[];
  }>({ routeKey: baseRouteKey, items: [] });

  const extraStops = useMemo(
    () =>
      addedStopsState.routeKey === baseRouteKey ? addedStopsState.items : [],
    [addedStopsState, baseRouteKey],
  );

  const effectiveStops = useMemo<MapStopInput[]>(() => {
    if (extraStops.length === 0) return safeStops;
    return [
      ...safeStops,
      ...extraStops.map((s, i) => ({
        ...s,
        order: safeStops.length + i + 1,
      })),
    ];
  }, [safeStops, extraStops]);

  const routeKey = useMemo(() => computeStopListKey(effectiveStops), [effectiveStops]);

  const routeReqIdRef = useRef(0);
  const poiReqIdRef = useRef(0);

  // Live Road Route state (AMap Direction / OSRM)
  const [routeModeState, setRouteModeState] = useState<{
    routeKey: string;
    mode: MapRouteDisplayMode;
    data: LiveRouteResponse | null;
    loading: boolean;
    error: string | null;
  }>({
    routeKey,
    mode: "direct",
    data: null,
    loading: false,
    error: null,
  });

  const activeRouteMode =
    routeModeState.routeKey === routeKey ? routeModeState.mode : "direct";
  const liveRoute =
    routeModeState.routeKey === routeKey ? routeModeState.data : null;
  const routeLoading =
    routeModeState.routeKey === routeKey && routeModeState.loading;
  const routeError =
    routeModeState.routeKey === routeKey ? routeModeState.error : null;

  // Live Nearby POI Search state (Dianping proxy / AMap POI / OSM Nominatim)
  const [poiQuery, setPoiQuery] = useState("");
  const [poiState, setPoiState] = useState<{
    routeKey: string;
    loading: boolean;
    error: string | null;
    providerLabel: string | null;
    note: string | null;
    results: LivePlaceResult[];
  }>({
    routeKey: baseRouteKey,
    loading: false,
    error: null,
    providerLabel: null,
    note: null,
    results: [],
  });

  const poiResults = useMemo(
    () => (poiState.routeKey === baseRouteKey ? poiState.results : []),
    [poiState, baseRouteKey],
  );
  const poiLoading = poiState.routeKey === baseRouteKey && poiState.loading;
  const poiError = poiState.routeKey === baseRouteKey ? poiState.error : null;
  const poiProviderLabel =
    poiState.routeKey === baseRouteKey ? poiState.providerLabel : null;

  const addedStopNames = useMemo(
    () => new Set(effectiveStops.map((s) => s.name)),
    [effectiveStops],
  );

  const projection = useMemo(
    () =>
      projectMapStops(effectiveStops, {
        width: VIEW_W,
        height: VIEW_H,
        paddingX: 68,
        paddingY: 38,
        waterFeatures,
        roadPolyline: liveRoute?.polyline,
        extraPois: poiResults
          .filter((p) => !addedStopNames.has(p.name))
          .map((p) => ({
            id: p.id,
            name: p.name,
            lat: p.lat,
            lng: p.lng,
          })),
      }),
    [effectiveStops, waterFeatures, liveRoute, poiResults, addedStopNames],
  );

  const [selection, setSelection] = useState<{
    routeKey: string;
    index: number;
    seq: number;
  }>({ routeKey, index: 0, seq: 0 });
  const [viewport, setViewport] = useState<{
    routeKey: string;
    zoom: number;
    panX: number;
    panY: number;
  }>({ routeKey, zoom: 1, panX: 0, panY: 0 });

  const externalMatchedIndex = useMemo(() => {
    if (!focusedStopName) return -1;
    return projection.stops.findIndex((s) =>
      matchesFocusedEntity(focusedStopName, [s.name, s.area]),
    );
  }, [focusedStopName, projection.stops]);

  const activeIndex =
    externalMatchedIndex >= 0 && focusedStopSeq > selection.seq
      ? externalMatchedIndex
      : selection.routeKey === routeKey &&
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
  const fullRoutePath = useMemo(() => {
    if (projection.roadPolyline.length >= 2) {
      return buildPolylinePath(projection.roadPolyline);
    }
    return buildRoutePath(projection.stops);
  }, [projection.roadPolyline, projection.stops]);

  const isPredominantlyVertical = useMemo(() => {
    if (projection.stops.length < 2) return false;
    const xs = projection.stops.map((s) => s.px);
    const ys = projection.stops.map((s) => s.py);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    return spanY > spanX * 1.15;
  }, [projection.stops]);

  const handleSelectTravelMode = async (mode: MapRouteDisplayMode) => {
    const reqId = ++routeReqIdRef.current;
    const targetRouteKey = routeKey;
    if (mode === "direct") {
      setRouteModeState({
        routeKey: targetRouteKey,
        mode: "direct",
        data: null,
        loading: false,
        error: null,
      });
      return;
    }
    const geoPoints = projection.stops
      .filter((s) => s.lat !== undefined && s.lng !== undefined)
      .map((s) => ({ lat: s.lat!, lng: s.lng! }));
    if (geoPoints.length < 2) return;

    setRouteModeState({
      routeKey: targetRouteKey,
      mode,
      data: liveRoute,
      loading: true,
      error: null,
    });
    try {
      const { data } = await fetchClientRoute({ points: geoPoints, mode });
      if (routeReqIdRef.current !== reqId) return;
      setRouteModeState({
        routeKey: targetRouteKey,
        mode,
        data,
        loading: false,
        error: null,
      });
    } catch (err) {
      if (routeReqIdRef.current !== reqId) return;
      setRouteModeState({
        routeKey: targetRouteKey,
        mode: "direct",
        data: null,
        loading: false,
        error: err instanceof Error ? err.message : "路网查询失败",
      });
    }
  };

  const handleSearchPois = async (keywordInput?: string) => {
    if (poiLoading) return;
    const q = (keywordInput ?? poiQuery).trim();
    if (!q) return;
    if (keywordInput !== undefined) {
      setPoiQuery(keywordInput);
    }
    const reqId = ++poiReqIdRef.current;
    const targetBaseKey = baseRouteKey;
    const anchor = activeStop ?? projection.stops[0];
    setPoiState({
      routeKey: targetBaseKey,
      loading: true,
      error: null,
      providerLabel: null,
      note: null,
      results: poiResults,
    });
    try {
      const { data } = await fetchClientPlaces({
        query: q,
        city: centerLabel.replace(/2D|动线|环湖|市区|路线|地图/g, "").trim() || undefined,
        lat: anchor?.lat,
        lng: anchor?.lng,
        limit: 4,
      });
      if (poiReqIdRef.current !== reqId) return;
      setPoiState({
        routeKey: targetBaseKey,
        loading: false,
        error: data.places.length === 0 ? `附近暂未搜到「${q}」` : null,
        providerLabel: data.providerLabel,
        note: data.note ?? null,
        results: data.places,
      });
    } catch (err) {
      if (poiReqIdRef.current !== reqId) return;
      setPoiState({
        routeKey: targetBaseKey,
        loading: false,
        error: err instanceof Error ? err.message : "周边搜索失败",
        providerLabel: null,
        note: null,
        results: [],
      });
    }
  };

  const handleAddPoiToRoute = (place: LivePlaceResult) => {
    const alreadyExists = effectiveStops.some((s) => s.name === place.name);
    if (alreadyExists) return;
    if (
      projection.mode === "geo" &&
      (!Number.isFinite(place.lat) || !Number.isFinite(place.lng))
    ) {
      return;
    }
    const nextItem: MapStopInput = {
      order: effectiveStops.length + 1,
      name: place.name,
      area: place.rating ? `${place.category} · ${place.rating}` : place.category,
      lat: place.lat,
      lng: place.lng,
      note: [place.cost, place.address].filter(Boolean).join(" · ") || place.sourceLabel,
    };
    const nextExtras = [...extraStops, nextItem];
    setAddedStopsState({ routeKey: baseRouteKey, items: nextExtras });
    const nextEffective = [
      ...safeStops,
      ...nextExtras.map((s, i) => ({ ...s, order: safeStops.length + i + 1 })),
    ];
    const nextKey = computeStopListKey(nextEffective);
    setSelection({ routeKey: nextKey, index: nextEffective.length - 1, seq: focusedStopSeq });
  };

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
    setSelection({ routeKey, index, seq: focusedStopSeq });
    const target = projection.stops[index];
    if (!target) return;
    onSelectStop?.({
      name: target.name,
      area: target.area,
      order: target.order,
    });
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
      onClick={(e) => e.stopPropagation()}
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
                : liveRoute
                  ? "border border-emerald-300 bg-emerald-50 text-emerald-700"
                  : projection.mode === "geo"
                    ? "border border-emerald-200 bg-emerald-50/70 text-emerald-700"
                    : "border border-[var(--border-hairline)] bg-white text-[var(--ink-muted)]"
            }`}
          >
            {liveRoute
              ? liveRoute.provider === "amap"
                ? "高德真实路网"
                : "OSRM 真实路网"
              : projection.mode === "geo"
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
          {liveRoute ? (
            <span
              data-map-live-route-summary="true"
              className={`inline-flex items-center gap-1 font-semibold ${
                isGlasses ? "text-emerald-200" : "text-[#047857]"
              }`}
            >
              <Route className="h-3 w-3" />
              {liveRoute.distanceKm} km · 约 {liveRoute.durationMin} 分钟
            </span>
          ) : projection.totalKm !== null && projection.totalKm > 0 ? (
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

      {/* Live Road-Network Mode Bar (geo mode only, >=2 stops) */}
      {projection.mode === "geo" && projection.stops.length >= 2 && !isGlasses ? (
        <div
          className="flex flex-wrap items-center justify-between gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-0.5 text-[10.5px]">
            {(
              [
                { id: "direct", label: "直线", icon: Route },
                { id: "driving", label: "驾车路网", icon: Car },
                { id: "cycling", label: "骑行", icon: Bike },
                { id: "walking", label: "步行", icon: Footprints },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = activeRouteMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-map-route-mode={opt.id}
                  disabled={routeLoading}
                  onClick={() => handleSelectTravelMode(opt.id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition ${
                    active
                      ? "bg-[var(--ink-primary)] text-white shadow-2xs"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {routeLoading && active ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  ) : (
                    <Icon className="h-2.5 w-2.5" />
                  )}
                  {opt.label}
                </button>
              );
            })}
          </div>
          {routeError ? (
            <span className="text-[10px] text-amber-700">{routeError}</span>
          ) : liveRoute ? (
            <span className="font-mono text-[9.5px] text-emerald-700">
              ● 实时路网几何已叠加
            </span>
          ) : (
            <span className="text-[10px] text-[var(--ink-muted)]">
              点驾车/骑行/步行拉取真实道路
            </span>
          )}
        </div>
      ) : null}

      {/* Unified Apple Maps Container: 2D Canvas + Docked Bottom Detail Sheet */}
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
                id={gridPatternId}
                width="32"
                height="32"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 32 0 L 0 0 0 32"
                  fill="none"
                  stroke={
                    isGlasses
                      ? "rgba(52, 211, 153, 0.11)"
                      : "rgba(130, 146, 124, 0.16)"
                  }
                  strokeWidth="0.75"
                />
              </pattern>
              <filter id={pinShadowId} x="-30%" y="-30%" width="160%" height="160%">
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
              fill={`url(#${gridPatternId})`}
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

              {/* Projected real water bodies */}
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

              {/* Route Polyline (real AMap/OSRM road polyline when loaded, else smooth stop curve) */}
              {fullRoutePath ? (
                <g data-map-road-geometry={projection.roadPolyline.length >= 2 ? "real" : "direct"}>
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
                    stroke={projection.roadPolyline.length >= 2 ? "#059669" : routeColor}
                    strokeWidth={projection.roadPolyline.length >= 2 ? "3.4" : "3"}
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

              {/* Live Searched Nearby POI Markers (amber) */}
              {projection.extraPois.map((poi, poiIdx) => (
                <g
                  key={`${poi.id}-${poiIdx}`}
                  data-map-extra-poi="true"
                  transform={`translate(${poi.px}, ${poi.py})`}
                >
                  <circle
                    r="6"
                    fill="#f59e0b"
                    stroke="#ffffff"
                    strokeWidth="1.6"
                  />
                  <text
                    x="9"
                    y="3"
                    fontSize="8.5"
                    fontWeight="600"
                    fill="#92400e"
                    stroke="#ffffff"
                    strokeWidth="3"
                    paintOrder="stroke"
                  >
                    {poi.name.slice(0, 10)}
                  </text>
                </g>
              ))}

              {/* Leg midpoint distance chips */}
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

              {/* Interactive Map Pins */}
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
                    key={`${stop.order}-${stop.name}-${idx}`}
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
                      filter={isGlasses ? undefined : `url(#${pinShadowId})`}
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
                  style={{
                    width: `${Math.max(22, Math.round(scaleBar.widthUnits * 0.56))}px`,
                  }}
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
            <div className={`h-px w-full ${isGlasses ? "bg-emerald-400/20" : "bg-black/8"}`} />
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
            <div className={`h-px w-full ${isGlasses ? "bg-emerald-400/20" : "bg-black/8"}`} />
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

        {/* Docked Active Stop Detail Sheet */}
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
              key={`pill-${stop.order}-${stop.name}-${idx}`}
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

      {/* Live Nearby POI Search Bar (AMap POI / Dianping proxy / OSM Nominatim) */}
      {projection.mode === "geo" && !isGlasses ? (
        <div
          className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={poiQuery}
                data-map-poi-input="true"
                onChange={(e) => setPoiQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSearchPois();
                  }
                }}
                placeholder="搜周边真实咖啡/美食/景点（高德/OSM）"
                className="w-full rounded-md border border-[var(--border-hairline)] bg-white py-1 pr-2 pl-6.5 text-[11px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-cobalt)] focus:outline-none"
              />
            </div>
            <button
              type="button"
              data-map-poi-submit="true"
              disabled={poiLoading || !poiQuery.trim()}
              onClick={() => handleSearchPois()}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--ink-primary)] px-2 py-1 text-[10.5px] font-medium text-white transition hover:opacity-90 disabled:opacity-45"
            >
              {poiLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : "搜周边"}
            </button>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
            <div className="flex flex-wrap items-center gap-1">
              {(["咖啡", "餐厅", "景点"] as const).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  data-map-poi-quick={tag}
                  disabled={poiLoading}
                  onClick={() => handleSearchPois(tag)}
                  className="rounded-full border border-[var(--border-hairline)] bg-white px-2 py-0.5 text-[10px] text-[var(--ink-secondary)] transition hover:border-[var(--accent-cobalt)] hover:text-[var(--accent-cobalt)]"
                >
                  + 搜{tag}
                </button>
              ))}
            </div>
            {poiProviderLabel ? (
              <div className="flex items-center gap-1 text-[9.5px] text-[var(--ink-muted)]">
                <span className="font-mono text-amber-700">{poiProviderLabel}</span>
                {poiResults.length > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setPoiState({
                        routeKey: baseRouteKey,
                        loading: false,
                        error: null,
                        providerLabel: null,
                        note: null,
                        results: [],
                      })
                    }
                    className="rounded p-0.5 hover:bg-black/5"
                    aria-label="清除搜索结果"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {poiError ? (
            <p className="mt-1.5 text-[10.5px] text-amber-700">{poiError}</p>
          ) : null}

          {poiResults.length > 0 ? (
            <div
              data-map-poi-results="true"
              className="mt-2 flex flex-col gap-1.5"
            >
              {poiResults.map((place) => {
                const added = effectiveStops.some((s) => s.name === place.name);
                return (
                  <div
                    key={place.id}
                    className="flex items-start justify-between gap-2 rounded-md border border-amber-200/80 bg-white px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                        <span className="truncate font-semibold text-[var(--ink-primary)]">
                          {place.name}
                        </span>
                        {place.rating ? (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1 py-0.5 font-mono text-[9.5px] font-semibold text-amber-700">
                            <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                            {place.rating}
                          </span>
                        ) : null}
                        {place.cost ? (
                          <span className="font-mono text-[9.5px] text-[var(--ink-secondary)]">
                            {place.cost}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[var(--ink-muted)]">
                        {place.distanceM !== undefined
                          ? `${
                              place.distanceM >= 1000
                                ? `${(place.distanceM / 1000).toFixed(1)}km`
                                : `${place.distanceM}m`
                            } · `
                          : ""}
                        {place.address || place.category}
                      </div>
                    </div>

                    <button
                      type="button"
                      data-map-poi-add={place.id}
                      disabled={added}
                      onClick={() => handleAddPoiToRoute(place)}
                      className={`inline-flex shrink-0 items-center gap-0.5 rounded-md border px-2 py-1 text-[10px] font-medium transition ${
                        added
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)] hover:bg-[var(--accent-cobalt)] hover:text-white"
                      }`}
                    >
                      <PlusCircle className="h-3 w-3" />
                      {added ? "已加入" : "加路线"}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
