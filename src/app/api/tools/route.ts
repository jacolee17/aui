import { connection, NextResponse } from "next/server";
import {
  fetchLiveFx,
  fetchLivePlaces,
  fetchLiveRoute,
  fetchLiveWeather,
  resolveConnectorCredentials,
} from "@/lib/connectors/live-apis";
import type {
  ConnectorCredentials,
  RouteTravelMode,
} from "@/lib/connectors/types";

function sanitizeProxyUrl(raw: string | null | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return undefined;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function readCredentials(request: Request): ConnectorCredentials {
  return resolveConnectorCredentials({
    amapKey: request.headers.get("x-amap-key")?.trim() || undefined,
    dianpingProxyUrl: sanitizeProxyUrl(
      request.headers.get("x-dianping-proxy-url"),
    ),
    dianpingApiKey:
      request.headers.get("x-dianping-api-key")?.trim() || undefined,
  });
}

function parsePointsParam(
  raw: string | Array<{ lat: number; lng: number }> | undefined,
): Array<{ lat: number; lng: number }> {
  if (Array.isArray(raw)) {
    return raw
      .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) }))
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  }
  if (typeof raw !== "string" || !raw.trim()) return [];
  return raw
    .split(";")
    .map((pair) => {
      const [latStr, lngStr] = pair.split(",");
      return { lat: Number(latStr), lng: Number(lngStr) };
    })
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
}

function parseOptionalNumber(v: unknown): number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

async function handleToolAction(
  action: string,
  params: Record<string, unknown>,
  credentials: ConnectorCredentials,
) {
  const startedAt = Date.now();
  switch (action) {
    case "status": {
      return NextResponse.json(
        {
          ok: true,
          connectors: {
            amapConfigured: Boolean(credentials.amapKey),
            dianpingConfigured: Boolean(credentials.dianpingProxyUrl),
            zeroKeyApis: [
              "Open-Meteo 实时天气",
              "OpenStreetMap Nominatim 真实 POI",
              "OSRM 真实道路导航",
              "Open Exchange Rates 实时汇率",
            ],
          },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    case "weather": {
      const city = String(params.city ?? "台北").trim();
      const data = await fetchLiveWeather({
        city,
        lat: parseOptionalNumber(params.lat),
        lng: parseOptionalNumber(params.lng),
        credentials,
      });
      return NextResponse.json(
        { ok: true, action, latencyMs: Date.now() - startedAt, data },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    case "places": {
      const query = String(params.query ?? params.q ?? "").trim();
      if (!query) {
        return NextResponse.json(
          { ok: false, code: "MISSING_QUERY", message: "请提供搜索关键词 query" },
          { status: 400 },
        );
      }
      const data = await fetchLivePlaces({
        query,
        city: typeof params.city === "string" ? params.city : undefined,
        lat: parseOptionalNumber(params.lat),
        lng: parseOptionalNumber(params.lng),
        limit: parseOptionalNumber(params.limit),
        credentials,
      });
      return NextResponse.json(
        { ok: true, action, latencyMs: Date.now() - startedAt, data },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    case "route": {
      const points = parsePointsParam(
        params.points as string | Array<{ lat: number; lng: number }> | undefined,
      );
      if (points.length < 2) {
        return NextResponse.json(
          {
            ok: false,
            code: "INVALID_POINTS",
            message: "至少需要 2 个有效坐标点 (lat,lng;lat,lng)",
          },
          { status: 400 },
        );
      }
      const rawMode = String(params.mode ?? "driving");
      const mode: RouteTravelMode =
        rawMode === "walking" || rawMode === "cycling" ? rawMode : "driving";
      const data = await fetchLiveRoute({
        points,
        mode,
        credentials,
      });
      return NextResponse.json(
        { ok: true, action, latencyMs: Date.now() - startedAt, data },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    case "fx": {
      const base = String(params.base ?? "CNY");
      const data = await fetchLiveFx({ base });
      return NextResponse.json(
        { ok: true, action, latencyMs: Date.now() - startedAt, data },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    default:
      return NextResponse.json(
        {
          ok: false,
          code: "UNSUPPORTED_ACTION",
          message: `不支持的 action: ${action}（可选: status | weather | places | route | fx）`,
        },
        { status: 400 },
      );
  }
}

export async function GET(request: Request) {
  await connection();
  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action") ?? "status";
  const params: Record<string, unknown> = {};
  searchParams.forEach((value, key) => {
    params[key] = value;
  });

  try {
    return await handleToolAction(action, params, readCredentials(request));
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        code: "TOOL_API_ERROR",
        message: err instanceof Error ? err.message : "外部 API 调用失败",
      },
      { status: 502 },
    );
  }
}

export async function POST(request: Request) {
  await connection();
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", message: "请求体不是合法 JSON" },
      { status: 400 },
    );
  }

  const action = String(body.action ?? "status");
  try {
    return await handleToolAction(action, body, readCredentials(request));
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        code: "TOOL_API_ERROR",
        message: err instanceof Error ? err.message : "外部 API 调用失败",
      },
      { status: 502 },
    );
  }
}
