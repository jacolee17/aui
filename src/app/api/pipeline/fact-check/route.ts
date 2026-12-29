import { NextResponse } from "next/server";
import { runStandaloneWebFactCheck } from "@/lib/pipeline/fact-check-agent";
import type { UiBlueprint } from "@/lib/schemas/pipeline";

export async function POST(request: Request) {
  const startedAt = Date.now();
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", message: "请求体不是合法 JSON。" },
      { status: 400 },
    );
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { ok: false, code: "INVALID_REQUEST", message: "请求体必须是对象。" },
      { status: 400 },
    );
  }

  const body = rawBody as {
    blueprint?: UiBlueprint;
    provider?: "auto" | "ark" | "mock";
  };

  if (
    !body.blueprint ||
    typeof body.blueprint.prompt !== "string" ||
    !body.blueprint.intent ||
    !body.blueprint.widgetPlan ||
    !body.blueprint.layoutPlan ||
    !body.blueprint.dataTrack
  ) {
    return NextResponse.json(
      {
        ok: false,
        code: "INVALID_BLUEPRINT",
        message: "缺少完整的 blueprint（需含 intent / widgetPlan / layoutPlan / dataTrack）。",
      },
      { status: 400 },
    );
  }

  const headerApiKey = request.headers.get("x-ark-api-key")?.trim() || undefined;
  const provider =
    body.provider === "mock" || body.provider === "ark" ? body.provider : "auto";

  try {
    const report = await runStandaloneWebFactCheck(body.blueprint, {
      apiKey: headerApiKey,
      provider,
    });
    return NextResponse.json(
      {
        ok: true,
        latencyMs: Math.max(1, Date.now() - startedAt),
        report,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        code: "FACT_CHECK_ERROR",
        message: err instanceof Error ? err.message : "联网核对执行失败。",
      },
      { status: 502 },
    );
  }
}
