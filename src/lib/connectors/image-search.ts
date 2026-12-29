import type {
  ImageProviderId,
  LiveImagesResponse,
  WebImageResult,
} from "./types";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { DataTrackPayload } from "@/lib/schemas/runtime";

const USER_AGENT = "AUI-Studio/0.4 (+https://github.com/jacolee17/aui)";

const UNSUPPORTED_EXT_RE = /\.(svg|pdf|ogg|ogv|oga|webm|mp4|tif|tiff|djvu|flac|wav|mp3)(\?|$)/i;
const STUB_TITLE_RE = /(flag_of|logo|icon|coat_of_arms|map_of|locator|blank_map|stub|placeholder|diagram|chart|graph)/i;

export function isSafeWebImageUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
    ) {
      return false;
    }
    if (UNSUPPORTED_EXT_RE.test(parsed.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchJsonTimeout<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 3500,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWikipediaPageImages(
  lang: "zh" | "en",
  query: string,
  limit: number,
  fetchImpl: typeof fetch,
): Promise<WebImageResult[]> {
  const url =
    `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${Math.min(10, limit + 4)}` +
    `&prop=pageimages|info&inprop=url&pithumbsize=640&pilimit=${Math.min(10, limit + 4)}&format=json`;
  const data = await fetchJsonTimeout<{
    query?: {
      pages?: Record<
        string,
        {
          pageid?: number;
          index?: number;
          title?: string;
          fullurl?: string;
          thumbnail?: { source?: string; width?: number; height?: number };
        }
      >;
    };
  }>(url, {}, 3000, fetchImpl);

  const pages = Object.values(data.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 999) - (b.index ?? 999),
  );
  const out: WebImageResult[] = [];
  for (const page of pages) {
    const src = page.thumbnail?.source;
    if (!isSafeWebImageUrl(src)) continue;
    const title = (page.title ?? query).trim();
    if (STUB_TITLE_RE.test(src) || STUB_TITLE_RE.test(title)) continue;
    out.push({
      id: `wiki-${lang}-${page.pageid ?? out.length}`,
      title,
      imageUrl: src,
      sourceUrl: page.fullurl,
      sourceLabel: lang === "zh" ? "中文维基百科" : "Wikipedia",
      width: page.thumbnail?.width,
      height: page.thumbnail?.height,
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchWikimediaCommonsImages(
  query: string,
  limit: number,
  fetchImpl: typeof fetch,
): Promise<WebImageResult[]> {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
    `&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${Math.min(12, limit + 6)}` +
    `&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=640&format=json`;
  const data = await fetchJsonTimeout<{
    query?: {
      pages?: Record<
        string,
        {
          pageid?: number;
          index?: number;
          title?: string;
          imageinfo?: Array<{
            url?: string;
            thumburl?: string;
            descriptionurl?: string;
            mime?: string;
            thumbwidth?: number;
            thumbheight?: number;
          }>;
        }
      >;
    };
  }>(url, {}, 3200, fetchImpl);

  const pages = Object.values(data.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 999) - (b.index ?? 999),
  );
  const out: WebImageResult[] = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const mime = (info.mime ?? "").toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp)$/.test(mime)) continue;
    const imgUrl = info.thumburl || info.url;
    if (!isSafeWebImageUrl(imgUrl)) continue;
    const rawTitle = (page.title ?? "")
      .replace(/^File:/i, "")
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/_/g, " ")
      .trim();
    if (!rawTitle || STUB_TITLE_RE.test(rawTitle) || STUB_TITLE_RE.test(imgUrl)) {
      continue;
    }
    out.push({
      id: `commons-${page.pageid ?? out.length}`,
      title: rawTitle.slice(0, 48),
      imageUrl: imgUrl,
      sourceUrl: info.descriptionurl,
      sourceLabel: "Wikimedia Commons",
      width: info.thumbwidth,
      height: info.thumbheight,
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchSerperImages(
  query: string,
  limit: number,
  apiKey: string,
  fetchImpl: typeof fetch,
): Promise<WebImageResult[]> {
  const data = await fetchJsonTimeout<{
    images?: Array<{
      title?: string;
      imageUrl?: string;
      thumbnailUrl?: string;
      link?: string;
      source?: string;
      imageWidth?: number;
      imageHeight?: number;
    }>;
  }>(
    "https://google.serper.dev/images",
    {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ q: query, num: Math.min(10, limit + 3), hl: "zh-cn" }),
    },
    3200,
    fetchImpl,
  );
  const out: WebImageResult[] = [];
  for (const item of data.images ?? []) {
    const candidate = isSafeWebImageUrl(item.thumbnailUrl)
      ? item.thumbnailUrl
      : isSafeWebImageUrl(item.imageUrl)
        ? item.imageUrl
        : null;
    if (!candidate) continue;
    out.push({
      id: `serper-${out.length}`,
      title: (item.title ?? query).slice(0, 48),
      imageUrl: candidate,
      sourceUrl: item.link,
      sourceLabel: item.source ? `Web · ${item.source}` : "Google Images",
      width: item.imageWidth,
      height: item.imageHeight,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Cleans verbose Chinese user prompts into crisp visual image search terms.
 */
export function extractImageSearchQuery(raw: string): string {
  const cleaned = raw
    .replace(
      /(我要|我想|帮我|请问|请给|给我|准备|但不确定|需要|怎么|如何|推荐|攻略|方案|界面|对比|分析|计划|一下|多少|几天|预算|左右|元|块|人民币|的|了|吗|呢)/g,
      " ",
    )
    .replace(/[，。！？、；：（）()【】\[\]""''<>《》\n\r\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const tokens = cleaned.split(" ").filter((t) => t.length >= 2).slice(0, 4);
  return tokens.join(" ") || raw.trim().slice(0, 24);
}

/**
 * Searches verified public HTTPS web images for visual widgets (`media_gallery`).
 * Tier 1: Serper Google Images (if SERPER_API_KEY configured).
 * Tier 2: Zero-key parallel Chinese Wikipedia + Wikimedia Commons (+ English Wikipedia fallback).
 */
export async function searchWebImages(params: {
  query: string;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<LiveImagesResponse> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const query = params.query.trim();
  const limit = Math.min(8, Math.max(1, params.limit ?? 4));
  const fetchedAt = new Date().toISOString();

  if (!query) {
    return {
      query: "",
      provider: "wikimedia",
      providerLabel: "Wikimedia / Wikipedia 实景图库",
      images: [],
      fetchedAt,
    };
  }

  const serperKey = process.env.SERPER_API_KEY?.trim();
  if (serperKey) {
    try {
      const serperImages = await fetchSerperImages(query, limit, serperKey, fetchImpl);
      if (serperImages.length > 0) {
        return {
          query,
          provider: "serper",
          providerLabel: "Serper Web 图片搜索",
          images: serperImages,
          fetchedAt,
        };
      }
    } catch {
      // Fall back to zero-key Wikipedia + Wikimedia Commons
    }
  }

  const [zhWikiRes, commonsRes] = await Promise.allSettled([
    fetchWikipediaPageImages("zh", query, limit, fetchImpl),
    fetchWikimediaCommonsImages(query, limit, fetchImpl),
  ]);

  const combined: WebImageResult[] = [];
  const seenUrls = new Set<string>();
  const pushUnique = (list: WebImageResult[]) => {
    for (const img of list) {
      const norm = img.imageUrl.toLowerCase();
      if (seenUrls.has(norm)) continue;
      seenUrls.add(norm);
      combined.push(img);
      if (combined.length >= limit) break;
    }
  };

  if (zhWikiRes.status === "fulfilled") pushUnique(zhWikiRes.value);
  if (combined.length < limit && commonsRes.status === "fulfilled") {
    pushUnique(commonsRes.value);
  }

  if (combined.length < Math.min(2, limit)) {
    try {
      const enWiki = await fetchWikipediaPageImages("en", query, limit, fetchImpl);
      pushUnique(enWiki);
    } catch {
      // ignore fallback error
    }
  }

  const provider: ImageProviderId =
    combined[0]?.id.startsWith("wiki-") ? "wikipedia" : "wikimedia";
  return {
    query,
    provider,
    providerLabel:
      provider === "wikipedia"
        ? "Wikipedia / Wikimedia 实时图源 (免 Key)"
        : "Wikimedia Commons 实时图源 (免 Key)",
    images: combined.slice(0, limit),
    fetchedAt,
  };
}

/**
 * Hydrates any `media_gallery` widget entries in `dataTrack` that lack valid HTTPS image URLs
 * with verified images returned from Web Search, while preserving annotations and titles.
 */
export function hydrateMediaGalleriesWithWebImages(
  widgetPlan: WidgetPlanResult,
  dataTrack: DataTrackPayload,
  webImages: WebImageResult[],
  searchQuery?: string,
): DataTrackPayload {
  if (webImages.length === 0) return dataTrack;
  const galleryIds = new Set(
    widgetPlan.widgets
      .filter((w) => w.componentType === "media_gallery")
      .map((w) => w.id),
  );
  if (galleryIds.size === 0) return dataTrack;

  const updatedWidgetData = dataTrack.widgetData.map((entry) => {
    if (!galleryIds.has(entry.widgetId)) return entry;
    try {
      const parsed = JSON.parse(entry.payloadJson) as Record<string, unknown>;
      const rawItems = Array.isArray(parsed.items)
        ? (parsed.items as Array<Record<string, unknown>>)
        : [];
      let imgCursor = 0;

      const hydratedItems =
        rawItems.length > 0
          ? rawItems.map((it) => {
              if (isSafeWebImageUrl(it.imageUrl)) return it;
              const matched = webImages[imgCursor % webImages.length];
              imgCursor += 1;
              return {
                ...it,
                imageUrl: matched.imageUrl,
                sourceLabel: matched.sourceLabel,
                sourceUrl: matched.sourceUrl,
                visualTag: it.visualTag || matched.sourceLabel,
              };
            })
          : webImages.map((img, idx) => ({
              id: img.id || `web-img-${idx}`,
              title: img.title,
              subtitle: img.caption || img.sourceLabel,
              badge: "Web 实图",
              imageUrl: img.imageUrl,
              sourceLabel: img.sourceLabel,
              sourceUrl: img.sourceUrl,
              visualTag: img.sourceLabel,
            }));

      return {
        ...entry,
        payloadJson: JSON.stringify({
          ...parsed,
          searchQuery:
            typeof parsed.searchQuery === "string" && parsed.searchQuery.trim()
              ? parsed.searchQuery
              : searchQuery,
          items: hydratedItems,
        }),
      };
    } catch {
      return entry;
    }
  });

  return {
    ...dataTrack,
    widgetData: updatedWidgetData,
  };
}
