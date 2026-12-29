import type {
  LiveFxResponse,
  LiveImagesResponse,
  LivePlacesResponse,
  LiveRouteResponse,
  LiveWeatherResponse,
  RouteTravelMode,
} from "./types";

export const AMAP_KEY_STORAGE = "aui_studio_amap_key";
export const DIANPING_PROXY_STORAGE = "aui_studio_dianping_proxy_url";
const ARK_KEY_STORAGE = "aui_studio_ark_api_key";

export function readBrowserConnectorHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (typeof window === "undefined") return headers;
  try {
    const amapKey = window.localStorage.getItem(AMAP_KEY_STORAGE)?.trim();
    if (amapKey) headers["x-amap-key"] = amapKey;
    const dianpingUrl = window.localStorage
      .getItem(DIANPING_PROXY_STORAGE)
      ?.trim();
    if (dianpingUrl) headers["x-dianping-proxy-url"] = dianpingUrl;
    const arkKey = window.localStorage.getItem(ARK_KEY_STORAGE)?.trim();
    if (arkKey) headers["x-ark-api-key"] = arkKey;
  } catch {
    // localStorage unavailable
  }
  return headers;
}

async function callToolGet<T>(
  params: Record<string, string | number | undefined>,
  overrideHeaders?: Record<string, string>,
): Promise<{ data: T; latencyMs: number }> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") {
      sp.set(k, String(v));
    }
  }
  const mergedHeaders: Record<string, string> = {
    ...readBrowserConnectorHeaders(),
  };
  if (overrideHeaders) {
    for (const [k, v] of Object.entries(overrideHeaders)) {
      if (v.trim()) {
        mergedHeaders[k] = v.trim();
      } else {
        delete mergedHeaders[k];
      }
    }
  }
  const res = await fetch(`/api/tools?${sp.toString()}`, {
    method: "GET",
    headers: mergedHeaders,
  });
  const rawText = await res.text();
  let json: {
    ok?: boolean;
    data?: T;
    latencyMs?: number;
    message?: string;
  } | null = null;
  try {
    json = JSON.parse(rawText) as {
      ok?: boolean;
      data?: T;
      latencyMs?: number;
      message?: string;
    };
  } catch {
    json = null;
  }
  if (!res.ok || !json?.ok || !json.data) {
    throw new Error(
      json?.message || `外部 API 请求暂不可用 (HTTP ${res.status})`,
    );
  }
  return { data: json.data, latencyMs: json.latencyMs ?? 0 };
}

export function fetchClientWeather(
  city: string,
  opts?: { lat?: number; lng?: number; overrideHeaders?: Record<string, string> },
) {
  return callToolGet<LiveWeatherResponse>(
    { action: "weather", city, lat: opts?.lat, lng: opts?.lng },
    opts?.overrideHeaders,
  );
}

export function fetchClientPlaces(params: {
  query: string;
  city?: string;
  lat?: number;
  lng?: number;
  limit?: number;
}) {
  return callToolGet<LivePlacesResponse>({
    action: "places",
    query: params.query,
    city: params.city,
    lat: params.lat,
    lng: params.lng,
    limit: params.limit ?? 4,
  });
}

export function fetchClientRoute(params: {
  points: Array<{ lat: number; lng: number }>;
  mode: RouteTravelMode;
}) {
  const encoded = params.points
    .map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
    .join(";");
  return callToolGet<LiveRouteResponse>({
    action: "route",
    mode: params.mode,
    points: encoded,
  });
}

export function fetchClientFx(base = "CNY") {
  return callToolGet<LiveFxResponse>({ action: "fx", base });
}

export function fetchClientImages(query: string, limit = 4) {
  return callToolGet<LiveImagesResponse>({
    action: "images",
    query: query.trim(),
    limit,
  });
}

export async function fetchClientImagesBatch(
  items: Array<{ id: string; query: string }>,
): Promise<{
  results: Record<
    string,
    {
      imageUrl: string;
      title: string;
      sourceLabel: string;
      sourceUrl?: string;
    }
  >;
  latencyMs: number;
}> {
  const res = await fetch("/api/tools", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...readBrowserConnectorHeaders(),
    },
    body: JSON.stringify({ action: "images_batch", items }),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    latencyMs?: number;
    data?: {
      results?: Record<
        string,
        {
          imageUrl: string;
          title: string;
          sourceLabel: string;
          sourceUrl?: string;
        }
      >;
    };
  };
  if (!res.ok || !json.ok || !json.data?.results) {
    return { results: {}, latencyMs: 0 };
  }
  return { results: json.data.results, latencyMs: json.latencyMs ?? 0 };
}
