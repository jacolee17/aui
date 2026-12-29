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
      const writeEvent = (event: PipelineStreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // stream already closed by client
        }
      };

      try {
        await runPipelineStream(parsed.data, writeEvent, {
          apiKey: headerApiKey,
          connectorCredentials: { amapKey, dianpingProxyUrl, dianpingApiKey },
          streamWebFactCheck: parsed.data.enableWebFactCheck,
        });
      } catch (err) {
        if (err instanceof ArkApiError) {
          writeEvent({
            type: "error",
            code: err.code,
            message: err.message,
          });
        } else {
          writeEvent({
            type: "error",
            code: "PIPELINE_ERROR",
            message: err instanceof Error ? err.message : "管线执行失败。",
          });
        }
      } finally {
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
