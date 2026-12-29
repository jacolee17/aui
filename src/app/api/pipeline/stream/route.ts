import { sanitizeProxyUrl } from "@/lib/connectors/live-apis";
import { ArkApiError } from "@/lib/llm/ark-client";
import { runPipelineStream } from "@/lib/pipeline/orchestrator";
import {
  PipelineRunRequestSchema,
  type PipelineStreamEvent,
} from "@/lib/schemas/pipeline";

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json(
      { ok: false, code: "INVALID_JSON", message: "请求体不是合法的 JSON。" },
      { status: 400 },
    );
  }

  const parsed = PipelineRunRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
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
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const startedAt = Date.now();
      const hw = parsed.data.hardwareScenario;
      let closed = false;

      const writeRaw = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      const writeEvent = (event: PipelineStreamEvent) => {
        writeRaw(`${JSON.stringify(event)}\n`);
      };

      // Send a lightweight newline keepalive every 7s so idle HTTP/1.1 streams never drop on proxies/browsers
      const heartbeat = setInterval(() => {
        writeRaw("\n");
      }, 7000);

      console.info(
        `[AUI][stream][hw=${hw}] start provider=${parsed.data.provider} mode=${parsed.data.executionMode} route=${parsed.data.fusionRoute} webFactCheck=${parsed.data.enableWebFactCheck}`,
      );

      try {
        const bp = await runPipelineStream(parsed.data, writeEvent, {
          apiKey: headerApiKey,
          connectorCredentials: { amapKey, dianpingProxyUrl, dianpingApiKey },
          streamWebFactCheck: parsed.data.enableWebFactCheck,
        });
        console.info(
          `[AUI][stream][hw=${hw}] done in ${Date.now() - startedAt}ms | widgets=${bp.widgetPlan.widgets.length} | prunedP3=${bp.prunedP3Widgets?.length ?? 0} | score=${bp.integrity.score} | data=${bp.assemblyTelemetry?.model ?? bp.dataTrack.engine}`,
        );
      } catch (err) {
        if (err instanceof ArkApiError) {
          console.error(
            `[AUI][stream][hw=${hw}] ArkApiError (${err.status}/${err.code}) in ${Date.now() - startedAt}ms: ${err.message}`,
          );
          writeEvent({
            type: "error",
            code: err.code,
            message: err.message,
          });
        } else {
          const msg = err instanceof Error ? err.message : "管线执行失败。";
          console.error(
            `[AUI][stream][hw=${hw}] PIPELINE_ERROR in ${Date.now() - startedAt}ms: ${msg}`,
          );
          writeEvent({
            type: "error",
            code: "PIPELINE_ERROR",
            message: msg,
          });
        }
      } finally {
        clearInterval(heartbeat);
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore double-close
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
