import dns from "node:dns";
import net from "node:net";
import type { ZodType } from "zod";
import { zodToStrictJsonSchema } from "@/lib/schemas/json-schema";
import type {
  PromptPair,
  ReasoningEffort,
  StageModelConfig,
  StageTelemetry,
  ThinkingMode,
} from "@/lib/schemas/pipeline";

try {
  dns.setDefaultResultOrder("ipv4first");
  if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === "function") {
    net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
  }
} catch {
  // Ignore on non-Node runtimes
}

export class ArkApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 500, code = "ARK_API_ERROR") {
    super(message);
    this.name = "ArkApiError";
    this.status = status;
    this.code = code;
  }
}

export interface ArkStructuredRequest<T> {
  schemaName: string;
  zodSchema: ZodType<T>;
  /** Optional base schema used for wire response_format.json_schema when zodSchema includes runtime superRefine checks */
  wireSchema?: ZodType<unknown>;
  /** Start directly in response_format: json_object (avoids strict-schema stringification for arbitrary native JSON objects) */
  preferJsonObject?: boolean;
  /** Optional concise schema hint appended in json_object mode instead of dumping the full raw JSON Schema */
  compactSchemaHint?: string;
  prompt: PromptPair;
  config: StageModelConfig;
  baseUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
}

export interface ArkStructuredResponse<T> {
  data: T;
  reasoningContent?: string;
  rawText: string;
  telemetry: StageTelemetry;
}

interface ArkChatMessage {
  content?: string | null;
  reasoning_content?: string | null;
}

interface ArkUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  completion_tokens_details?: {
    reasoning_tokens?: number;
  };
}

interface ArkChatResponse {
  choices?: Array<{
    message?: ArkChatMessage;
    finish_reason?: string | null;
  }>;
  usage?: ArkUsage;
  error?: {
    message?: string;
    code?: string;
  };
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function shouldFallbackStructuredOutput(status: number, bodyText: string): boolean {
  if (status !== 400 && status !== 422) return false;
  return /response_format|json_schema|strict|structured/i.test(bodyText);
}

function shouldOmitThinkingParams(status: number, bodyText: string): boolean {
  if (status !== 400 && status !== 422) return false;
  return /thinking|reasoning_effort/i.test(bodyText);
}

function normalizeBaseUrl(rawUrl?: string): string {
  const fallback = "https://ark.cn-beijing.volces.com/api/v3";
  return (rawUrl?.trim() || fallback).replace(/\/+$/, "");
}

function buildRequestBody(args: {
  model: string;
  system: string;
  user: string;
  temperature: number;
  maxTokens?: number;
  thinkingMode: ThinkingMode;
  reasoningEffort?: ReasoningEffort;
  useThinkingParams: boolean;
  responseFormatMode: "json_schema" | "json_object";
  schemaName: string;
  strictSchema?: Record<string, unknown>;
  compactSchemaHint?: string;
}): Record<string, unknown> {
  const schemaInstruction =
    args.responseFormatMode === "json_object"
      ? args.compactSchemaHint
        ? `\n\n${args.compactSchemaHint}`
        : args.strictSchema
          ? `\n\n请务必仅输出一个合法的 JSON 对象，并严格满足以下 JSON Schema：\n${JSON.stringify(args.strictSchema)}`
          : "\n\n请务必仅输出一个合法的 JSON 对象。"
      : "";

  const body: Record<string, unknown> = {
    model: args.model,
    messages: [
      { role: "system", content: `${args.system}${schemaInstruction}` },
      { role: "user", content: args.user },
    ],
    temperature: args.temperature,
    response_format:
      args.responseFormatMode === "json_schema" && args.strictSchema
        ? {
            type: "json_schema",
            json_schema: {
              name: args.schemaName,
              strict: true,
              schema: args.strictSchema,
            },
          }
        : { type: "json_object" },
  };

  if (typeof args.maxTokens === "number" && Number.isFinite(args.maxTokens) && args.maxTokens > 0) {
    body.max_tokens = Math.round(args.maxTokens);
  }

  if (args.useThinkingParams) {
    body.thinking = { type: args.thinkingMode };
    if (args.thinkingMode !== "disabled" && args.reasoningEffort) {
      body.reasoning_effort = args.reasoningEffort;
    }
  }

  return body;
}

/**
 * Call Volcengine Ark OpenAI-compatible Chat Completions endpoint (DeepSeek V4 Flash / Doubao Seed)
 * with strict JSON Schema or native json_object output, thinking controls, resilience fallbacks, and Zod repair.
 */
export async function callArkStructured<T>(
  request: ArkStructuredRequest<T>,
): Promise<ArkStructuredResponse<T>> {
  const rawApiKey = request.apiKey ?? process.env.ARK_API_KEY;
  if (!rawApiKey || !rawApiKey.trim()) {
    throw new ArkApiError(
      "未检测到 ARK_API_KEY。请在项目根目录创建 .env.local 并填入火山方舟 API Key，或先切换到 Mock 演示模式。",
      401,
      "MISSING_ARK_API_KEY",
    );
  }
  const trimmedApiKey = rawApiKey.trim();

  const baseUrl = normalizeBaseUrl(request.baseUrl ?? process.env.ARK_BASE_URL);
  const endpoint = `${baseUrl}/chat/completions`;
  const fetchFn = request.fetchImpl ?? fetch;
  const timeoutMs =
    request.timeoutMs ??
    (request.config.thinkingMode === "disabled" ? 45_000 : 65_000);
  const temperature = request.config.temperature ?? 0.2;

  const strictFormat = request.preferJsonObject
    ? undefined
    : zodToStrictJsonSchema(
        request.wireSchema ?? request.zodSchema,
        request.schemaName,
      );

  const startedAt = Date.now();
  let responseFormatMode: "json_schema" | "json_object" =
    request.preferJsonObject ? "json_object" : "json_schema";
  let useThinkingParams = true;
  let structuredOutputFallback = false;
  let thinkingParamOmitted = false;
  let repairedByRetry = false;

  let promptTokens = 0;
  let completionTokens = 0;
  let reasoningTokens = 0;
  let hasReasoningTokens = false;

  const sleepBackoff = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

  async function sendChat(
    userContent: string,
    retryOverrides?: {
      thinkingMode?: "enabled" | "disabled" | "auto";
      reasoningEffort?: "minimal" | "low" | "medium" | "high";
      temperature?: number;
    },
  ): Promise<{
    rawText: string;
    reasoningContent?: string;
    finishReason?: string;
  }> {
    let attempts = 0;
    let transportRetries = 0;
    let transientHttpRetries = 0;
    while (attempts < 6) {
      attempts += 1;
      const body = buildRequestBody({
        model: request.config.model,
        system: request.prompt.system,
        user: userContent,
        temperature: retryOverrides?.temperature ?? temperature,
        maxTokens: request.maxTokens,
        thinkingMode: retryOverrides?.thinkingMode ?? request.config.thinkingMode,
        reasoningEffort:
          retryOverrides?.reasoningEffort ?? request.config.reasoningEffort,
        useThinkingParams,
        responseFormatMode,
        schemaName: strictFormat?.name ?? request.schemaName,
        strictSchema: strictFormat?.schema,
        compactSchemaHint: request.compactSchemaHint,
      });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      let res: Response;
      try {
        res = await fetchFn(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${trimmedApiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (err) {
        clearTimeout(timer);
        const isAbort = err instanceof Error && err.name === "AbortError";
        if (!isAbort && transportRetries < 2) {
          transportRetries += 1;
          repairedByRetry = true;
          await sleepBackoff(500 * transportRetries + Math.round(Math.random() * 250));
          continue;
        }
        if (isAbort) {
          throw new ArkApiError(
            `调用火山方舟超时（>${Math.round(timeoutMs / 1000)}s）。如模型开启了深度思考，可尝试调低 reasoning_effort 或关闭 thinking。`,
            504,
            "ARK_TIMEOUT",
          );
        }
        throw new ArkApiError(
          `网络请求火山方舟失败：${err instanceof Error ? err.message : String(err)}`,
          502,
          "ARK_NETWORK_ERROR",
        );
      } finally {
        clearTimeout(timer);
      }

      const rawBodyText = await res.text();

      if (!res.ok) {
        if (
          (res.status === 429 ||
            res.status === 500 ||
            res.status === 502 ||
            res.status === 503 ||
            res.status === 504) &&
          transientHttpRetries < 2
        ) {
          transientHttpRetries += 1;
          repairedByRetry = true;
          const baseDelay = res.status === 429 ? 900 : 600;
          const jitter = Math.round(Math.random() * 400);
          // Skip real sleep when unit tests pass custom fetchImpl to stay fast
          if (!request.fetchImpl) {
            await sleepBackoff(baseDelay * transientHttpRetries + jitter);
          }
          continue;
        }
        if (
          responseFormatMode === "json_schema" &&
          shouldFallbackStructuredOutput(res.status, rawBodyText)
        ) {
          responseFormatMode = "json_object";
          structuredOutputFallback = true;
          continue;
        }
        if (useThinkingParams && shouldOmitThinkingParams(res.status, rawBodyText)) {
          useThinkingParams = false;
          thinkingParamOmitted = true;
          continue;
        }

        let errMsg = rawBodyText.slice(0, 400);
        let errCode = `ARK_HTTP_${res.status}`;
        try {
          const parsedErr = JSON.parse(rawBodyText) as ArkChatResponse;
          if (parsedErr.error?.message) {
            errMsg = parsedErr.error.message;
          }
          if (parsedErr.error?.code) {
            errCode = parsedErr.error.code;
          }
        } catch {
          // keep truncated raw text
        }

        throw new ArkApiError(
          `火山方舟返回错误 (${res.status})：${errMsg}`,
          res.status,
          errCode,
        );
      }

      let parsed: ArkChatResponse;
      try {
        parsed = JSON.parse(rawBodyText) as ArkChatResponse;
      } catch {
        throw new ArkApiError(
          "火山方舟返回了非 JSON 响应体，请检查 ARK_BASE_URL 配置。",
          502,
          "ARK_INVALID_ENVELOPE",
        );
      }

      if (parsed.usage) {
        promptTokens += parsed.usage.prompt_tokens ?? 0;
        completionTokens += parsed.usage.completion_tokens ?? 0;
        if (typeof parsed.usage.completion_tokens_details?.reasoning_tokens === "number") {
          reasoningTokens += parsed.usage.completion_tokens_details.reasoning_tokens;
          hasReasoningTokens = true;
        }
      }

      const choice = parsed.choices?.[0];
      const msg = choice?.message;
      const finishReason =
        typeof choice?.finish_reason === "string" ? choice.finish_reason : undefined;
      const content = msg?.content ?? "";
      const reasoningContent =
        typeof msg?.reasoning_content === "string" && msg.reasoning_content.trim()
          ? msg.reasoning_content.trim()
          : undefined;

      if (!content.trim()) {
        throw new ArkApiError(
          "模型返回了空的 content 内容。",
          502,
          "ARK_EMPTY_CONTENT",
        );
      }

      return { rawText: content, reasoningContent, finishReason };
    }

    throw new ArkApiError("火山方舟兼容重试次数耗尽。", 502, "ARK_RETRY_EXHAUSTED");
  }

  let firstAttempt = await sendChat(request.prompt.user);
  let lastReasoning = firstAttempt.reasoningContent;
  let lastRawText = firstAttempt.rawText;

  const validateRaw = (text: string) => {
    const cleaned = stripJsonCodeFences(text);
    let jsonObj: unknown;
    try {
      jsonObj = JSON.parse(cleaned);
    } catch (e) {
      return {
        ok: false as const,
        reason: `JSON 解析失败：${e instanceof Error ? e.message : String(e)}`,
      };
    }
    const result = request.zodSchema.safeParse(jsonObj);
    if (!result.success) {
      const issues = result.error.issues
        .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
        .join("; ");
      return {
        ok: false as const,
        reason: `Schema 校验未通过：${issues}`,
      };
    }
    return { ok: true as const, data: result.data };
  };

  let validation = validateRaw(lastRawText);

  if (!validation.ok) {
    repairedByRetry = true;
    const isArrayDegeneration =
      (validation.reason.match(/expected object, received (?:number|string)/g)
        ?.length ?? 0) >= 2;
    const truncatedHint =
      firstAttempt.finishReason === "length"
        ? "\n注意：上一次输出因超过 token 上限被中途截断（finish_reason=length），请务必精简代码长度，避免大段注释与冗余重复元素。"
        : "";
    const repairUserPrompt = isArrayDegeneration
      ? `${request.prompt.user}

---
注意：你上一次输出退化成了数字/字符串占位数组（${validation.reason.slice(0, 260)}）。
请完全重新生成合法 JSON：**state、widgets、layout.sections、decisions、acq 等数组中的每一项都必须是完整 JSON 对象 \`{...}\`，严禁输出 \`[1,2,3]\` 等数字或字符串占位**！直接输出完整合法 JSON 对象。`
      : `${request.prompt.user}

---
你上一次的 JSON 输出未通过校验：
${validation.reason}${truncatedHint}

上一次输出内容：
\`\`\`json
${lastRawText.slice(0, 4000)}
\`\`\`

请仅修复上述问题，并严格重新输出一个合法的 JSON 对象（不要输出额外解释）。`;

    firstAttempt = await sendChat(
      repairUserPrompt,
      isArrayDegeneration
        ? {
            thinkingMode:
              request.config.thinkingMode === "disabled"
                ? "enabled"
                : request.config.thinkingMode,
            reasoningEffort: "minimal",
            temperature: Math.min(0.45, temperature + 0.15),
          }
        : undefined,
    );
    lastRawText = firstAttempt.rawText;
    if (firstAttempt.reasoningContent) {
      lastReasoning = firstAttempt.reasoningContent;
    }
    validation = validateRaw(lastRawText);
  }

  if (!validation.ok) {
    throw new ArkApiError(
      `模型输出在自动修复重试后仍未通过 Schema 校验：${validation.reason}`,
      502,
      "ARK_SCHEMA_VALIDATION_FAILED",
    );
  }

  const latencyMs = Math.max(1, Date.now() - startedAt);
  return {
    data: validation.data,
    reasoningContent: lastReasoning,
    rawText: lastRawText,
    telemetry: {
      provider: "ark",
      model: request.config.model,
      thinkingMode: request.config.thinkingMode,
      reasoningEffort:
        request.config.thinkingMode === "disabled"
          ? undefined
          : request.config.reasoningEffort,
      latencyMs,
      promptTokens,
      completionTokens,
      reasoningTokens: hasReasoningTokens ? reasoningTokens : undefined,
      totalTokens: promptTokens + completionTokens,
      structuredOutputFallback: structuredOutputFallback || undefined,
      repairedByRetry: repairedByRetry || undefined,
      thinkingParamOmitted: thinkingParamOmitted || undefined,
    },
  };
}

export interface ArkWebSearchCitation {
  title: string;
  url: string;
  sourceLabel: string;
}

export interface ArkWebSearchRequest {
  input: string;
  systemInstructions?: string;
  /** Defaults to deepseek-v4-1-flash-261214 (verified to support /responses web_search) */
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  maxOutputTokens?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ArkWebSearchResponse {
  text: string;
  citations: ArkWebSearchCitation[];
  latencyMs: number;
  model: string;
  searchCallCount: number;
}

interface ArkResponsesOutputContent {
  type?: string;
  text?: string;
  annotations?: Array<{
    type?: string;
    title?: string;
    url?: string;
  }>;
}

interface ArkResponsesOutputItem {
  type?: string;
  content?: ArkResponsesOutputContent[];
}

interface ArkResponsesEnvelope {
  output?: ArkResponsesOutputItem[];
  output_text?: string;
  error?: {
    message?: string;
    code?: string;
  };
}

export function formatWebSourceLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
    if (host.includes("chinatax.gov.cn")) return "国家税务总局";
    if (host.includes("mof.gov.cn")) return "财政部";
    if (host.endsWith(".gov.cn")) return "中国政府网";
    if (host.includes("wikipedia.org")) return "维基百科";
    if (host.includes("baike.baidu.com")) return "百度百科";
    if (host.includes("mafengwo.cn")) return "马蜂窝";
    if (host.includes("ctrip.com")) return "携程";
    if (host.includes("dianping.com")) return "大众点评";
    if (host.includes("amap.com")) return "高德地图";
    if (host.includes("zhihu.com")) return "知乎";
    if (host.includes("xiaohongshu.com")) return "小红书";
    if (host.includes("apple.com")) return "Apple 官网";
    if (host.includes("meta.com")) return "Meta 官网";
    if (host.includes("android.com") || host.includes("google.com")) return "Google / Android";
    if (host.includes("picoxr.com")) return "PICO 官网";
    if (host.includes("weather.com.cn") || host.includes("cma.gov.cn")) return "中国天气网";
    if (host.includes("xinhuanet.com") || host.includes("news.cn")) return "新华网";
    if (host.includes("people.com.cn")) return "人民网";
    if (host.includes("12306.cn")) return "12306";
    if (host.includes("jd.com")) return "京东";
    if (host.includes("tmall.com") || host.includes("taobao.com")) return "淘宝/天猫";
    return host.split(".").slice(-2).join(".");
  } catch {
    return "全网来源";
  }
}

/**
 * Call Volcengine Ark Responses API (`/v3/responses`) with built-in `web_search` tool.
 * Reuses existing `ARK_API_KEY` with zero extra API keys needed.
 */
export async function callArkResponsesWebSearch(
  request: ArkWebSearchRequest,
): Promise<ArkWebSearchResponse> {
  const rawApiKey = request.apiKey ?? process.env.ARK_API_KEY;
  if (!rawApiKey || !rawApiKey.trim()) {
    throw new ArkApiError("未配置 ARK_API_KEY，无法调用方舟原生联网搜索。", 401, "MISSING_ARK_API_KEY");
  }
  const trimmedApiKey = rawApiKey.trim();
  const baseUrl = normalizeBaseUrl(request.baseUrl ?? process.env.ARK_BASE_URL);
  const endpoint = `${baseUrl}/responses`;
  const model = request.model?.trim() || "deepseek-v4-1-flash-261214";
  const fetchFn = request.fetchImpl ?? fetch;
  const timeoutMs = request.timeoutMs ?? 12_000;
  const startedAt = Date.now();

  const body: Record<string, unknown> = {
    model,
    input: request.systemInstructions
      ? [
          { role: "system", content: request.systemInstructions },
          { role: "user", content: request.input },
        ]
      : request.input,
    tools: [{ type: "web_search" }],
    thinking: { type: "disabled" },
    max_output_tokens: request.maxOutputTokens ?? 900,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${trimmedApiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const isAbort = err instanceof Error && err.name === "AbortError";
    throw new ArkApiError(
      isAbort
        ? `方舟原生联网搜索超时（>${Math.round(timeoutMs / 1000)}s）`
        : `方舟原生联网搜索网络异常：${err instanceof Error ? err.message : String(err)}`,
      isAbort ? 504 : 502,
      isAbort ? "ARK_WEB_SEARCH_TIMEOUT" : "ARK_WEB_SEARCH_NETWORK_ERROR",
    );
  } finally {
    clearTimeout(timer);
  }

  const rawText = await res.text();
  if (!res.ok) {
    let errMsg = rawText.slice(0, 300);
    let errCode = `ARK_RESPONSES_HTTP_${res.status}`;
    try {
      const parsedErr = JSON.parse(rawText) as ArkResponsesEnvelope;
      if (parsedErr.error?.message) errMsg = parsedErr.error.message;
      if (parsedErr.error?.code) errCode = parsedErr.error.code;
    } catch {
      // keep raw snippet
    }
    throw new ArkApiError(`方舟联网搜索失败 (${res.status})：${errMsg}`, res.status, errCode);
  }

  let parsed: ArkResponsesEnvelope;
  try {
    parsed = JSON.parse(rawText) as ArkResponsesEnvelope;
  } catch {
    throw new ArkApiError("方舟 /responses 返回了非 JSON 响应体。", 502, "ARK_RESPONSES_INVALID_JSON");
  }

  const texts: string[] = [];
  const citations: ArkWebSearchCitation[] = [];
  const seenUrls = new Set<string>();
  let searchCallCount = 0;

  for (const item of parsed.output ?? []) {
    if (item.type === "web_search_call") {
      searchCallCount += 1;
      continue;
    }
    if (item.type === "message" && Array.isArray(item.content)) {
      for (const block of item.content) {
        if (typeof block.text === "string" && block.text.trim()) {
          texts.push(block.text.trim());
        }
        for (const ann of block.annotations ?? []) {
          const url = typeof ann.url === "string" ? ann.url.trim() : "";
          if (!/^https?:\/\//i.test(url)) continue;
          const normUrl = url.replace(/#.*$/, "");
          if (seenUrls.has(normUrl)) continue;
          seenUrls.add(normUrl);
          citations.push({
            title: (ann.title?.trim() || formatWebSourceLabel(url)).slice(0, 80),
            url,
            sourceLabel: formatWebSourceLabel(url),
          });
        }
      }
    }
  }

  const combinedText = texts.join("\n").trim() || parsed.output_text?.trim() || "";
  return {
    text: combinedText,
    citations: citations.slice(0, 8),
    latencyMs: Math.max(1, Date.now() - startedAt),
    model,
    searchCallCount,
  };
}

