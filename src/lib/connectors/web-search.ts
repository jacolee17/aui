import {
  callArkResponsesWebSearch,
  formatWebSourceLabel,
} from "@/lib/llm/ark-client";

export interface WebSearchCitation {
  title: string;
  url: string;
  sourceLabel: string;
  snippet?: string;
}

export interface WebSearchResult {
  provider: "tavily" | "bocha" | "serper" | "ark_web_search" | "wikipedia";
  providerLabel: string;
  query: string;
  summary: string;
  citations: WebSearchCitation[];
  latencyMs: number;
  searchCallCount: number;
}

export interface WebSearchOptions {
  query: string;
  systemInstructions?: string;
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  limit?: number;
  fetchImpl?: typeof fetch;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function searchViaTavily(
  query: string,
  apiKey: string,
  limit: number,
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<WebSearchResult> {
  const started = Date.now();
  const payload = await fetchJsonWithTimeout<{
    answer?: string;
    results?: Array<{ title?: string; url?: string; content?: string }>;
  }>(
    "https://api.tavily.com/search",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        max_results: limit,
        include_answer: true,
        search_depth: "basic",
      }),
    },
    timeoutMs,
    fetchFn,
  );
  const citations: WebSearchCitation[] = (payload.results ?? [])
    .filter((r) => typeof r.url === "string" && /^https?:\/\//i.test(r.url))
    .slice(0, limit)
    .map((r) => ({
      title: (r.title?.trim() || formatWebSourceLabel(r.url!)).slice(0, 80),
      url: r.url!,
      sourceLabel: formatWebSourceLabel(r.url!),
      snippet: r.content?.trim().slice(0, 220),
    }));
  const summary =
    payload.answer?.trim() ||
    citations
      .map((c) => `- [${c.sourceLabel}] ${c.title}: ${c.snippet ?? ""}`)
      .join("\n");
  return {
    provider: "tavily",
    providerLabel: "Tavily Web Search",
    query,
    summary,
    citations,
    latencyMs: Math.max(1, Date.now() - started),
    searchCallCount: 1,
  };
}

async function searchViaBocha(
  query: string,
  apiKey: string,
  limit: number,
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<WebSearchResult> {
  const started = Date.now();
  const payload = await fetchJsonWithTimeout<{
    data?: {
      webPages?: {
        value?: Array<{
          name?: string;
          url?: string;
          snippet?: string;
          siteName?: string;
        }>;
      };
    };
  }>(
    "https://api.bochaai.com/v1/web-search",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        summary: true,
        count: limit,
      }),
    },
    timeoutMs,
    fetchFn,
  );
  const items = payload.data?.webPages?.value ?? [];
  const citations: WebSearchCitation[] = items
    .filter((r) => typeof r.url === "string" && /^https?:\/\//i.test(r.url))
    .slice(0, limit)
    .map((r) => ({
      title: (r.name?.trim() || r.siteName || formatWebSourceLabel(r.url!)).slice(0, 80),
      url: r.url!,
      sourceLabel: r.siteName?.trim() || formatWebSourceLabel(r.url!),
      snippet: r.snippet?.trim().slice(0, 220),
    }));
  return {
    provider: "bocha",
    providerLabel: "博查 Web Search",
    query,
    summary: citations
      .map((c) => `- [${c.sourceLabel}] ${c.title}: ${c.snippet ?? ""}`)
      .join("\n"),
    citations,
    latencyMs: Math.max(1, Date.now() - started),
    searchCallCount: 1,
  };
}

async function searchViaSerper(
  query: string,
  apiKey: string,
  limit: number,
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<WebSearchResult> {
  const started = Date.now();
  const payload = await fetchJsonWithTimeout<{
    organic?: Array<{ title?: string; link?: string; snippet?: string }>;
  }>(
    "https://google.serper.dev/search",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-KEY": apiKey,
      },
      body: JSON.stringify({ q: query, hl: "zh-cn", num: limit }),
    },
    timeoutMs,
    fetchFn,
  );
  const citations: WebSearchCitation[] = (payload.organic ?? [])
    .filter((r) => typeof r.link === "string" && /^https?:\/\//i.test(r.link))
    .slice(0, limit)
    .map((r) => ({
      title: (r.title?.trim() || formatWebSourceLabel(r.link!)).slice(0, 80),
      url: r.link!,
      sourceLabel: formatWebSourceLabel(r.link!),
      snippet: r.snippet?.trim().slice(0, 220),
    }));
  return {
    provider: "serper",
    providerLabel: "Serper Web Search",
    query,
    summary: citations
      .map((c) => `- [${c.sourceLabel}] ${c.title}: ${c.snippet ?? ""}`)
      .join("\n"),
    citations,
    latencyMs: Math.max(1, Date.now() - started),
    searchCallCount: 1,
  };
}

async function searchViaWikipediaZh(
  query: string,
  limit: number,
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<WebSearchResult> {
  const started = Date.now();
  const cleanQuery = query.replace(/\s+/g, " ").trim().slice(0, 100);
  const url = `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    cleanQuery,
  )}&srlimit=${limit}&srprop=snippet&format=json&origin=*`;
  const payload = await fetchJsonWithTimeout<{
    query?: {
      search?: Array<{ title?: string; pageid?: number; snippet?: string }>;
    };
  }>(
    url,
    {
      method: "GET",
      headers: {
        "User-Agent": "AUI-Studio/0.5 (factual-grounding)",
        Accept: "application/json",
      },
    },
    timeoutMs,
    fetchFn,
  );
  const rows = payload.query?.search ?? [];
  const citations: WebSearchCitation[] = rows.slice(0, limit).map((r) => {
    const title = r.title?.trim() || cleanQuery;
    const wikiUrl = `https://zh.wikipedia.org/wiki/${encodeURIComponent(title)}`;
    return {
      title,
      url: wikiUrl,
      sourceLabel: "维基百科",
      snippet: stripHtmlTags(r.snippet ?? "").slice(0, 220),
    };
  });
  return {
    provider: "wikipedia",
    providerLabel: "中文维基百科 (免 Key 兜底)",
    query: cleanQuery,
    summary:
      citations.length > 0
        ? citations
            .map((c) => `- [${c.sourceLabel}] ${c.title}: ${c.snippet ?? ""}`)
            .join("\n")
        : "",
    citations,
    latencyMs: Math.max(1, Date.now() - started),
    searchCallCount: 1,
  };
}

/**
 * Multi-tier factual web search connector:
 * 1. Optional external search key (`TAVILY_API_KEY` / `BOCHA_API_KEY` / `SERPER_API_KEY`)
 * 2. Volcano Ark native Responses API `web_search` tool (reuses `ARK_API_KEY`, zero extra key!)
 * 3. Chinese Wikipedia search fallback (zero-key)
 */
export async function searchWebFacts(
  options: WebSearchOptions,
): Promise<WebSearchResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const limit = Math.min(8, Math.max(1, options.limit ?? 5));
  const timeoutMs = options.timeoutMs ?? 11_000;
  const query = options.query.trim();

  // Tier 1: Optional dedicated web search API keys if configured
  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  if (tavilyKey) {
    try {
      const res = await searchViaTavily(query, tavilyKey, limit, timeoutMs, fetchFn);
      if (res.summary || res.citations.length > 0) return res;
    } catch {
      // fall through
    }
  }

  const bochaKey = process.env.BOCHA_API_KEY?.trim();
  if (bochaKey) {
    try {
      const res = await searchViaBocha(query, bochaKey, limit, timeoutMs, fetchFn);
      if (res.summary || res.citations.length > 0) return res;
    } catch {
      // fall through
    }
  }

  const serperKey = process.env.SERPER_API_KEY?.trim();
  if (serperKey) {
    try {
      const res = await searchViaSerper(query, serperKey, limit, timeoutMs, fetchFn);
      if (res.summary || res.citations.length > 0) return res;
    } catch {
      // fall through
    }
  }

  // Tier 2: Volcano Ark native Responses API web_search (zero extra key!)
  // Always pin to deepseek-v4-1-flash-261214 (verified to support /v3/responses web_search)
  const arkKey = (options.apiKey ?? process.env.ARK_API_KEY)?.trim();
  if (arkKey) {
    try {
      const arkRes = await callArkResponsesWebSearch({
        input: query,
        systemInstructions: options.systemInstructions,
        model: "deepseek-v4-1-flash-261214",
        baseUrl: options.baseUrl,
        apiKey: arkKey,
        maxOutputTokens: 850,
        timeoutMs,
        fetchImpl: options.fetchImpl,
      });
      if (arkRes.text || arkRes.citations.length > 0) {
        return {
          provider: "ark_web_search",
          providerLabel: "火山方舟原生 Web Search",
          query,
          summary: arkRes.text,
          citations: arkRes.citations.slice(0, limit),
          latencyMs: arkRes.latencyMs,
          searchCallCount: Math.max(1, arkRes.searchCallCount),
        };
      }
    } catch {
      // fall through to zero-key Wikipedia
    }
  }

  // Tier 3: Zero-key Chinese Wikipedia search fallback
  return searchViaWikipediaZh(query, limit, Math.min(timeoutMs, 6000), fetchFn);
}
