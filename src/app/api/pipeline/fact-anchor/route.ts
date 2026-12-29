import { NextResponse } from "next/server";
import {
  resolveConnectorCredentials,
  sanitizeProxyUrl,
} from "@/lib/connectors/live-apis";
import { buildSharedFactAnchor } from "@/lib/pipeline/fact-anchor";
import { resolveServerArkConfig } from "@/lib/pipeline/orchestrator";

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
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    return NextResponse.json(
      { ok: false, code: "MISSING_PROMPT", message: "请提供 prompt" },
      { status: 400 },
    );
  }

  const serverCfg = resolveServerArkConfig();
  const headerApiKey = request.headers.get("x-ark-api-key")?.trim() || undefined;
  const effectiveKey = headerApiKey || process.env.ARK_API_KEY?.trim() || undefined;
  const requestedProvider =
    body.provider === "mock" || body.provider === "ark" ? body.provider : "auto";
  const provider: "ark" | "mock" =
    requestedProvider === "mock"
      ? "mock"
      : requestedProvider === "ark" || Boolean(effectiveKey)
        ? effectiveKey
          ? "ark"
          : "mock"
        : "mock";

  const credentials = resolveConnectorCredentials({
    amapKey: request.headers.get("x-amap-key")?.trim() || undefined,
    dianpingProxyUrl: sanitizeProxyUrl(
      request.headers.get("x-dianping-proxy-url"),
    ),
    dianpingApiKey:
      request.headers.get("x-dianping-api-key")?.trim() || undefined,
  });

  try {
    const anchor = await buildSharedFactAnchor({
      prompt,
      provider,
      model:
        typeof body.model === "string" && body.model.trim()
          ? body.model.trim()
          : serverCfg.defaultDataModel,
      baseUrl: serverCfg.baseUrl,
      apiKey: effectiveKey,
      credentials,
    });

    console.info(
      `[AUI][fact-anchor] done in ${anchor.latencyMs}ms | facts=${anchor.canonicalFacts.length} | sources=${anchor.liveDataSources
        .map((s) => `${s.kind}:${s.provider}(${s.ok ? "ok" : "fail"})`)
        .join(",") || "none"}`,
    );

    return NextResponse.json(
      { ok: true, anchor },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error(
      `[AUI][fact-anchor] failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return NextResponse.json(
      {
        ok: false,
        code: "FACT_ANCHOR_ERROR",
        message: err instanceof Error ? err.message : "事实基线构建失败",
      },
      { status: 500 },
    );
  }
}
