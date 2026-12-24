import { NextResponse } from "next/server";
import { sanitizeProxyUrl } from "@/lib/connectors/live-apis";
import { ArkApiError } from "@/lib/llm/ark-client";
import { runPipeline } from "@/lib/pipeline/orchestrator";
import { PipelineRunRequestSchema } from "@/lib/schemas/pipeline";

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", message: "请求体不是合法的 JSON。" },
      { status: 400 },
    );
  }

  const parsed = PipelineRunRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        code: "INVALID_REQUEST",
        message: parsed.error.issues
          .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
          .join("; "),
      },
      { status: 400 },
    );
  }

  const headerApiKey = request.headers.get("x-ark-api-key")?.trim() || undefined;
  const amapKey = request.headers.get("x-amap-key")?.trim() || undefined;
  const dianpingProxyUrl = sanitizeProxyUrl(
    request.headers.get("x-dianping-proxy-url"),
  );
  const dianpingApiKey =
    request.headers.get("x-dianping-api-key")?.trim() || undefined;

  try {
    const blueprint = await runPipeline(parsed.data, {
      apiKey: headerApiKey,
      connectorCredentials: { amapKey, dianpingProxyUrl, dianpingApiKey },
    });
    return NextResponse.json({ ok: true, blueprint });
  } catch (err) {
    if (err instanceof ArkApiError) {
      return NextResponse.json(
        {
          ok: false,
          code: err.code,
          message: err.message,
        },
        { status: err.status >= 400 && err.status < 600 ? err.status : 500 },
      );
    }

    return NextResponse.json(
      {
        ok: false,
        code: "PIPELINE_ERROR",
        message: err instanceof Error ? err.message : "管线执行失败。",
      },
      { status: 500 },
    );
  }
}
