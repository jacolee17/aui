import { connection, NextResponse } from "next/server";
import {
  fetchLiveFx,
  fetchLivePlaces,
  fetchLiveRoute,
  fetchLiveWeather,
  resolveConnectorCredentials,
  sanitizeProxyUrl,
} from "@/lib/connectors/live-apis";
import { searchWebImages } from "@/lib/connectors/image-search";
import { searchWebFacts } from "@/lib/connectors/web-search";
import type {
  ConnectorCredentials,
  RouteTravelMode,
} from "@/lib/connectors/types";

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
  arkApiKey?: string,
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
              "百度全网实景图搜 / Wikimedia (免 Key)",
              "火山方舟原生 Web Search / 维基百科",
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
        arkApiKey,
        allowArkFallback: true,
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
        district: typeof params.district === "string" ? params.district : undefined,
        lat: parseOptionalNumber(params.lat),
        lng: parseOptionalNumber(params.lng),
        radiusM: parseOptionalNumber(params.radiusM),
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

    case "images": {
      const query = String(params.query ?? params.q ?? "").trim();
      if (!query) {
        return NextResponse.json(
          { ok: false, code: "MISSING_QUERY", message: "请提供图片搜索关键词 query" },
          { status: 400 },
        );
      }
      const data = await searchWebImages({
        query,
        limit: parseOptionalNumber(params.limit) ?? 4,
      });
      return NextResponse.json(
        { ok: true, action, latencyMs: Date.now() - startedAt, data },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    case "images_batch": {
      const rawItems = Array.isArray(params.items)
        ? (params.items as Array<{ id?: unknown; query?: unknown }>)
        : [];
      const batch = rawItems
        .map((it) => ({
          id: String(it?.id ?? "").trim(),
          query: String(it?.query ?? "").trim(),
        }))
        .filter((it) => it.id && it.query)
        .slice(0, 8);
      if (batch.length === 0) {
        return NextResponse.json(
          { ok: false, code: "MISSING_ITEMS", message: "请提供非空 items 列表 ({ id, query })" },
          { status: 400 },
        );
      }
      const usedUrls = new Set<string>();
      const settled = await Promise.all(
        batch.map(async (entry) => {
          try {
            const res = await searchWebImages({ query: entry.query, limit: 3 });
            return { id: entry.id, query: entry.query, res };
          } catch {
            return { id: entry.id, query: entry.query, res: null };
          }
        }),
      );
      const results: Record<
        string,
        {
          imageUrl: string;
          title: string;
          sourceLabel: string;
          sourceUrl?: string;
        }
      > = {};
      for (const s of settled) {
        const imgs = s.res?.images ?? [];
        const chosen =
          imgs.find((im) => !usedUrls.has(im.imageUrl.toLowerCase())) ?? imgs[0];
        if (chosen) {
          usedUrls.add(chosen.imageUrl.toLowerCase());
          results[s.id] = {
            imageUrl: chosen.imageUrl,
            title: chosen.title,
            sourceLabel: chosen.sourceLabel,
            sourceUrl: chosen.sourceUrl,
          };
        }
      }
      return NextResponse.json(
        { ok: true, action, latencyMs: Date.now() - startedAt, data: { results } },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    case "web_search": {
      const query = String(params.query ?? params.q ?? "").trim();
      if (!query) {
        return NextResponse.json(
          { ok: false, code: "MISSING_QUERY", message: "请提供联网检索关键词 query" },
          { status: 400 },
        );
      }
      const data = await searchWebFacts({
        query,
        apiKey: arkApiKey,
        limit: parseOptionalNumber(params.limit) ?? 5,
      });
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
          message: `不支持的 action: ${action}（可选: status | weather | places | route | fx | images | images_batch | web_search）`,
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
  const arkApiKey = request.headers.get("x-ark-api-key")?.trim() || undefined;

  try {
    return await handleToolAction(action, params, readCredentials(request), arkApiKey);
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
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", message: "请求体不是合法 JSON" },
      { status: 400 },
    );
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", message: "请求体必须是 JSON 对象" },
      { status: 400 },
    );
  }

  const body = raw as Record<string, unknown>;
  const action = String(body.action ?? "status");
  const arkApiKey = request.headers.get("x-ark-api-key")?.trim() || undefined;
  try {
    return await handleToolAction(action, body, readCredentials(request), arkApiKey);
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
