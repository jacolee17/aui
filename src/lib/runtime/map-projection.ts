export interface MapStopInput {
  order: number;
  name: string;
  area?: string;
  lat?: number;
  lng?: number;
  x?: number;
  y?: number;
  note?: string;
}

export interface MapWaterFeatureInput {
  label?: string;
  points: Array<{ lat: number; lng: number }>;
}

export interface ProjectedMapStop {
  order: number;
  name: string;
  area: string;
  note?: string;
  lat?: number;
  lng?: number;
  /** SVG viewport x coordinate */
  px: number;
  /** SVG viewport y coordinate */
  py: number;
  /** Distance from previous stop in kilometers (null when synthetic / first stop) */
  legKm: number | null;
}

export interface ProjectedWaterFeature {
  label?: string;
  points: Array<{ px: number; py: number }>;
  centroid: { px: number; py: number };
}

export interface ProjectedExtraPoi {
  id: string;
  name: string;
  lat: number;
  lng: number;
  px: number;
  py: number;
}

export interface MapProjectionResult {
  mode: "geo" | "planar" | "synthetic";
  stops: ProjectedMapStop[];
  waterFeatures: ProjectedWaterFeature[];
  roadPolyline: Array<{ px: number; py: number }>;
  extraPois: ProjectedExtraPoi[];
  totalKm: number | null;
  /** Real-world km represented by 1 SVG viewBox unit (only in geo mode) */
  kmPerUnit: number | null;
  bounds: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  } | null;
}

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const rawA =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const a = Math.min(1, Math.max(0, rawA));
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

function parseFiniteCoord(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/**
 * Projects map stops onto a 2D SVG canvas viewBox (`width` x `height`).
 *
 * Priority:
 * 1. `geo`: when >= 1 stops supply valid numeric `lat` & `lng`, uses aspect-correct
 *    equirectangular projection scaled by cos(midLat) with padded auto-fit bounds
 *    and exact Haversine leg distances.
 * 2. `planar`: when stops supply 0~100 `x`/`y` coordinates (e.g. indoor/campus map).
 * 3. `synthetic`: when neither coordinates are provided, lays out stops along a clean
 *    organic 2D route curve so legacy/minimal payloads still render as a real 2D map.
 */
export function projectMapStops(
  rawStops: MapStopInput[],
  options?: {
    width?: number;
    height?: number;
    paddingX?: number;
    paddingY?: number;
    waterFeatures?: MapWaterFeatureInput[];
    roadPolyline?: Array<{ lat: number; lng: number }>;
    extraPois?: Array<{ id: string; name: string; lat: number; lng: number }>;
  },
): MapProjectionResult {
  const width = options?.width ?? 420;
  const height = options?.height ?? 260;
  const paddingX = options?.paddingX ?? 54;
  const paddingY = options?.paddingY ?? 42;
  const usableW = Math.max(40, width - paddingX * 2);
  const usableH = Math.max(40, height - paddingY * 2);

  const safeRawStops = Array.isArray(rawStops) ? rawStops : [];
  const stops = safeRawStops
    .filter((s): s is MapStopInput => Boolean(s) && typeof s === "object")
    .map((s, idx) => {
      const orderNum = parseFiniteCoord(s.order);
      return {
        order: orderNum !== undefined ? orderNum : idx + 1,
        name: String(s.name ?? `站点 ${idx + 1}`),
        area: String(s.area ?? ""),
        note: s.note ? String(s.note) : undefined,
        lat: parseFiniteCoord(s.lat),
        lng: parseFiniteCoord(s.lng),
        x: parseFiniteCoord(s.x),
        y: parseFiniteCoord(s.y),
      };
    });

  if (stops.length === 0) {
    return {
      mode: "synthetic",
      stops: [],
      waterFeatures: [],
      roadPolyline: [],
      extraPois: [],
      totalKm: null,
      kmPerUnit: null,
      bounds: null,
    };
  }

  const geoStops = stops.filter(
    (s) => s.lat !== undefined && s.lng !== undefined && Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180,
  );

  // Mode 1: Real geographic lat/lng projection
  if (geoStops.length > 0 && geoStops.length === stops.length) {
    const lats = geoStops.map((s) => s.lat!);
    const lngs = geoStops.map((s) => s.lng!);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const midLat = (minLat + maxLat) / 2;
    const cosLat = Math.max(0.15, Math.cos(toRad(midLat)));

    // Project into local tangent-plane kilometers around centroid
    const midLng = (minLng + maxLng) / 2;
    const kmPerDegLat = 111.32;
    const kmPerDegLng = 111.32 * cosLat;

    const toKmXY = (lat: number, lng: number) => ({
      kx: (lng - midLng) * kmPerDegLng,
      ky: (lat - midLat) * kmPerDegLat,
    });

    const kmPts = geoStops.map((s) => toKmXY(s.lat!, s.lng!));
    const minKx = Math.min(...kmPts.map((p) => p.kx));
    const maxKx = Math.max(...kmPts.map((p) => p.kx));
    const minKy = Math.min(...kmPts.map((p) => p.ky));
    const maxKy = Math.max(...kmPts.map((p) => p.ky));

    // Avoid degenerate zero span (single point or colinear)
    const rawSpanX = Math.max(maxKx - minKx, 0.8);
    const rawSpanY = Math.max(maxKy - minKy, 0.6);
    const unitsPerKm = Math.min(usableW / rawSpanX, usableH / rawSpanY);
    const centerKx = (minKx + maxKx) / 2;
    const centerKy = (minKy + maxKy) / 2;

    const projectLatLng = (lat: number, lng: number) => {
      const { kx, ky } = toKmXY(lat, lng);
      return {
        px: Number((width / 2 + (kx - centerKx) * unitsPerKm).toFixed(2)),
        py: Number((height / 2 - (ky - centerKy) * unitsPerKm).toFixed(2)),
      };
    };

    let totalKm = 0;
    const projectedStops: ProjectedMapStop[] = geoStops.map((s, idx) => {
      const { px, py } = projectLatLng(s.lat!, s.lng!);
      let legKm: number | null = null;
      if (idx > 0) {
        const prev = geoStops[idx - 1];
        legKm = Number(haversineKm(prev.lat!, prev.lng!, s.lat!, s.lng!).toFixed(1));
        totalKm += legKm;
      }
      return {
        order: s.order,
        name: s.name,
        area: s.area,
        note: s.note,
        lat: s.lat,
        lng: s.lng,
        px,
        py,
        legKm,
      };
    });

    const projectedWater: ProjectedWaterFeature[] = (
      Array.isArray(options?.waterFeatures) ? options.waterFeatures : []
    )
      .filter((wf) => wf && Array.isArray(wf.points) && wf.points.length >= 3)
      .map((wf): ProjectedWaterFeature | null => {
        const validPts = wf.points
          .map((p) => ({ lat: parseFiniteCoord(p?.lat), lng: parseFiniteCoord(p?.lng) }))
          .filter((p): p is { lat: number; lng: number } => p.lat !== undefined && p.lng !== undefined);
        if (validPts.length < 3) return null;
        const pts = validPts.map((p) => projectLatLng(p.lat, p.lng));
        const cx = pts.reduce((acc, p) => acc + p.px, 0) / pts.length;
        const cy = pts.reduce((acc, p) => acc + p.py, 0) / pts.length;
        return {
          label: wf.label,
          points: pts,
          centroid: { px: Number(cx.toFixed(1)), py: Number(cy.toFixed(1)) },
        };
      })
      .filter((wf): wf is ProjectedWaterFeature => wf !== null);

    const projectedRoadPolyline = (
      Array.isArray(options?.roadPolyline) ? options.roadPolyline : []
    )
      .map((p) => ({ lat: parseFiniteCoord(p?.lat), lng: parseFiniteCoord(p?.lng) }))
      .filter((p): p is { lat: number; lng: number } => p.lat !== undefined && p.lng !== undefined)
      .map((p) => projectLatLng(p.lat, p.lng));

    const projectedExtraPois: ProjectedExtraPoi[] = (
      Array.isArray(options?.extraPois) ? options.extraPois : []
    )
      .map((p) => ({
        id: p?.id,
        name: p?.name,
        lat: parseFiniteCoord(p?.lat),
        lng: parseFiniteCoord(p?.lng),
      }))
      .filter(
        (p): p is { id: string; name: string; lat: number; lng: number } =>
          typeof p.id === "string" &&
          typeof p.name === "string" &&
          p.lat !== undefined &&
          p.lng !== undefined,
      )
      .map((p) => {
        const { px, py } = projectLatLng(p.lat, p.lng);
        return { id: p.id, name: p.name, lat: p.lat, lng: p.lng, px, py };
      });

    return {
      mode: "geo",
      stops: projectedStops,
      waterFeatures: projectedWater,
      roadPolyline: projectedRoadPolyline,
      extraPois: projectedExtraPois,
      totalKm: Number(totalKm.toFixed(1)),
      kmPerUnit: Number((1 / Math.max(unitsPerKm, 0.0001)).toFixed(4)),
      bounds: { minLat, maxLat, minLng, maxLng },
    };
  }

  // Mode 2: Normalized 0~100 planar x/y coordinates
  const planarStops = stops.filter((s) => s.x !== undefined && s.y !== undefined);
  if (planarStops.length > 0 && planarStops.length === stops.length) {
    const xs = planarStops.map((s) => s.x!);
    const ys = planarStops.map((s) => s.y!);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(maxX - minX, 20);
    const spanY = Math.max(maxY - minY, 20);

    return {
      mode: "planar",
      stops: planarStops.map((s) => ({
        order: s.order,
        name: s.name,
        area: s.area,
        note: s.note,
        px: Number((paddingX + ((s.x! - minX) / spanX) * usableW).toFixed(2)),
        py: Number((paddingY + ((s.y! - minY) / spanY) * usableH).toFixed(2)),
        legKm: null,
      })),
      waterFeatures: [],
      roadPolyline: [],
      extraPois: [],
      totalKm: null,
      kmPerUnit: null,
      bounds: null,
    };
  }

  // Mode 3: Graceful synthetic 2D scenic route layout when coordinates are omitted
  const count = stops.length;
  const projectedStops: ProjectedMapStop[] = stops.map((s, idx) => {
    const t = count === 1 ? 0.5 : idx / (count - 1);
    const px = paddingX + t * usableW;
    // Gentle S-curve vertical undulation so stops read cleanly in 2D space
    const wave =
      count === 1
        ? 0
        : Math.sin(t * Math.PI * 1.45 - 0.35) * (usableH * 0.34) +
          (idx % 2 === 0 ? -usableH * 0.06 : usableH * 0.06);
    const py = Math.min(
      height - paddingY,
      Math.max(paddingY, height / 2 + wave),
    );
    return {
      order: s.order,
      name: s.name,
      area: s.area,
      note: s.note,
      px: Number(px.toFixed(2)),
      py: Number(py.toFixed(2)),
      legKm: null,
    };
  });

  return {
    mode: "synthetic",
    stops: projectedStops,
    waterFeatures: [],
    roadPolyline: [],
    extraPois: [],
    totalKm: null,
    kmPerUnit: null,
    bounds: null,
  };
}

/**
 * Formats a human-friendly scale bar label + SVG pixel width for a given km-per-unit.
 */
export function computeScaleBar(
  kmPerUnit: number | null,
  zoom: number,
  targetUnits = 70,
): { label: string; widthUnits: number } | null {
  if (!kmPerUnit || kmPerUnit <= 0) return null;
  const approxKm = (kmPerUnit / Math.max(zoom, 0.25)) * targetUnits;
  const niceStepsKm = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
  let best = niceStepsKm[0];
  let bestDiff = Math.abs(approxKm - best);
  for (const step of niceStepsKm) {
    const diff = Math.abs(approxKm - step);
    if (diff < bestDiff) {
      best = step;
      bestDiff = diff;
    }
  }
  const widthUnits = Math.max(
    28,
    Math.min(110, (best / kmPerUnit) * Math.max(zoom, 0.25)),
  );
  const label = best < 1 ? `${Math.round(best * 1000)} m` : `${best} km`;
  return { label, widthUnits: Number(widthUnits.toFixed(1)) };
}
