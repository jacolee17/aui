import type {
  ImageProviderId,
  LiveImagesResponse,
  WebImageResult,
} from "./types";
import { TtlDedupeCache } from "./ttl-cache";
import { normalizeCommonTradToSimp } from "./city-detect";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { DataTrackPayload } from "@/lib/schemas/runtime";

const imageSearchCache = new TtlDedupeCache<LiveImagesResponse>(
  15 * 60 * 1000,
  300,
);

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WIKI_USER_AGENT = "AUI-Studio/0.4 (+https://github.com/jacolee17/aui)";

const UNSUPPORTED_EXT_RE =
  /\.(svg|pdf|ogg|ogv|oga|webm|mp4|tif|tiff|djvu|flac|wav|mp3|gif)(\?|$)/i;
const IRRELEVANT_TITLE_RE =
  /(flag_of|logo|icon|coat_of_arms|map_of|locator|blank_map|stub|placeholder|diagram|chart|graph|行政区划|铁路|火车站|高铁站|地铁线路|线路图|示意图|二维码|微信|公众号|表情包|壁纸文字|ppt|表格|截图)/i;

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

async function fetchTextTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 3500,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonTimeout<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 3500,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const text = await fetchTextTimeout(
    url,
    {
      ...init,
      headers: {
        "User-Agent": WIKI_USER_AGENT,
        Accept: "application/json",
        ...(init.headers ?? {}),
      },
    },
    timeoutMs,
    fetchImpl,
  );
  return JSON.parse(text) as T;
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreImageRelevance(
  title: string,
  query: string,
  width?: number,
  height?: number,
): number {
  let score = 0;
  const cleanTitle = title.toLowerCase();
  const tokens = query
    .toLowerCase()
    .split(/[\s,，、·/+\-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  for (const tk of tokens) {
    if (cleanTitle.includes(tk)) {
      score += 4;
    } else if (tk.length >= 3) {
      // Partial 2-char Chinese bigram overlap
      let bigramHit = false;
      for (let i = 0; i <= tk.length - 2; i += 1) {
        if (cleanTitle.includes(tk.slice(i, i + 2))) {
          bigramHit = true;
          break;
        }
      }
      if (bigramHit) score += 2;
    }
  }

  // Prefer crisp, landscape or 4:3 photos for media_gallery cards
  if (width && height && width >= 300 && height >= 200) {
    const ratio = width / height;
    if (ratio >= 1.0 && ratio <= 2.1) score += 3;
    else if (ratio >= 0.7 && ratio < 1.0) score += 1;
    else score -= 1;
  }

  if (IRRELEVANT_TITLE_RE.test(cleanTitle)) {
    score -= 10;
  }
  return score;
}

/**
 * Primary zero-key Web Image Search powered by Baidu Image Search JSON endpoint.
 * Delivers high Chinese visual relevance across landmarks, food, tech, and lifestyle,
 * returning direct HTTPS CDN thumbnails (`img0/1/2.baidu.com`) that load without Referer.
 */
async function fetchBaiduImages(
  query: string,
  limit: number,
  fetchImpl: typeof fetch,
): Promise<WebImageResult[]> {
  const fetchCount = Math.min(18, Math.max(8, limit * 3));
  const url =
    `https://image.baidu.com/search/acjson?tn=resultjson_com&ipn=rj&ct=201326592&fp=result` +
    `&word=${encodeURIComponent(query)}&pn=0&rn=${fetchCount}`;

  const rawText = await fetchTextTimeout(
    url,
    {
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9",
        Referer: "https://image.baidu.com/",
      },
    },
    3200,
    fetchImpl,
  );

  // Baidu acjson occasionally embeds unescaped control chars inside titles
  const sanitized = rawText.replace(/[\u0000-\u001f]+/g, " ");
  const data = JSON.parse(sanitized) as {
    data?: Array<{
      thumbURL?: string;
      middleURL?: string;
      hoverURL?: string;
      fromPageTitleEnc?: string;
      fromPageTitle?: string;
      fromURLHost?: string;
      width?: number;
      height?: number;
      di?: string;
    }>;
  };

  const candidates: Array<{ item: WebImageResult; score: number }> = [];
  const seenUrls = new Set<string>();

  for (const row of data.data ?? []) {
    if (!row || typeof row !== "object") continue;
    const rawCandidate = row.middleURL || row.thumbURL || row.hoverURL;
    if (!rawCandidate) continue;
    const httpsUrl = rawCandidate.replace(/^http:\/\//i, "https://").trim();
    if (!isSafeWebImageUrl(httpsUrl)) continue;
    const norm = httpsUrl.toLowerCase();
    if (seenUrls.has(norm)) continue;

    const w = typeof row.width === "number" ? row.width : undefined;
    const h = typeof row.height === "number" ? row.height : undefined;
    if (w && h && (w < 200 || h < 150)) continue;

    const rawTitle = stripHtmlTags(
      row.fromPageTitleEnc || row.fromPageTitle || query,
    );
    if (IRRELEVANT_TITLE_RE.test(rawTitle) || IRRELEVANT_TITLE_RE.test(httpsUrl)) {
      continue;
    }

    seenUrls.add(norm);
    const title = rawTitle ? rawTitle.slice(0, 42) : query;
    const rawHost = (row.fromURLHost ?? "").replace(/^www\./, "").toLowerCase();
    const hostLabel = rawHost.includes("baijiahao")
      ? "百家号"
      : rawHost.includes("mbd.baidu") || rawHost.includes("baidu.com")
        ? "百度实图"
        : rawHost.includes("mafengwo")
          ? "马蜂窝"
          : rawHost.includes("ctrip")
            ? "携程"
            : rawHost.includes("xiaohongshu")
              ? "小红书"
              : rawHost.includes("dianping")
                ? "大众点评"
                : rawHost.includes("zhihu")
                  ? "知乎"
                  : rawHost.includes("douyin")
                    ? "抖音"
                    : rawHost
                      ? rawHost.slice(0, 16)
                      : "全网实图";

    candidates.push({
      score: scoreImageRelevance(rawTitle, query, w, h),
      item: {
        id: `baidu-${row.di || candidates.length}`,
        title,
        imageUrl: httpsUrl,
        sourceUrl: row.fromURLHost ? `https://${row.fromURLHost}` : undefined,
        sourceLabel: hostLabel,
        width: w,
        height: h,
      },
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, limit).map((c) => c.item);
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
  }>(url, {}, 3000, fetchImpl);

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
    if (
      !rawTitle ||
      IRRELEVANT_TITLE_RE.test(rawTitle) ||
      IRRELEVANT_TITLE_RE.test(imgUrl)
    ) {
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

async function fetchWikipediaPageImages(
  lang: "zh" | "en",
  query: string,
  limit: number,
  fetchImpl: typeof fetch,
): Promise<WebImageResult[]> {
  const url =
    `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${Math.min(8, limit + 4)}` +
    `&prop=pageimages|info&inprop=url&pithumbsize=640&pilimit=${Math.min(8, limit + 4)}&format=json`;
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
  }>(url, {}, 2800, fetchImpl);

  const pages = Object.values(data.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 999) - (b.index ?? 999),
  );
  const out: WebImageResult[] = [];
  for (const page of pages) {
    const src = page.thumbnail?.source;
    if (!isSafeWebImageUrl(src)) continue;
    const title = (page.title ?? query).trim();
    if (IRRELEVANT_TITLE_RE.test(src) || IRRELEVANT_TITLE_RE.test(title)) {
      continue;
    }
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
      body: JSON.stringify({
        q: query,
        num: Math.min(10, limit + 3),
        hl: "zh-cn",
      }),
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
  const cleaned = normalizeCommonTradToSimp(raw)
    .replace(
      /(我要|我想|帮我|请问|请给|给我|准备|但不确定|需要|怎么|如何|推荐|攻略|方案|界面|对比|分析|计划|一下|多少|几天|预算|左右|元|块|人民币|参考图集|实景参考|附近|周边|旁边|一带|评分最高|评分最好|最好|最高|好吃|好玩|必吃|哪家|的|了|吗|呢)/g,
      " ",
    )
    .replace(/[，。！？、；：（）()【】\[\]""''<>《》\n\r\t·]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const tokens = cleaned.split(" ").filter((t) => t.length >= 2).slice(0, 4);
  return tokens.join(" ") || normalizeCommonTradToSimp(raw).trim().slice(0, 24);
}

/**
 * Builds a focused visual query for an individual `media_gallery` card title,
 * combining optional location/domain context without duplicating tokens.
 */
export function buildItemImageQuery(
  itemTitle: string,
  contextHint?: string,
): string {
  const cleanTitle = itemTitle
    .replace(/（[^）]*）|\([^)]*\)/g, " ")
    .replace(/(与|和|及|以及|必打卡|打卡|指南|推荐|体验|参考|方案|收尾|破冰|茶歇)/g, " ")
    .replace(/[·•、，。！？：:;；/\-|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const ctx = (contextHint ?? "").trim();
  if (
    ctx &&
    ctx.length >= 2 &&
    ctx.length <= 12 &&
    !cleanTitle.includes(ctx)
  ) {
    return `${ctx} ${cleanTitle}`.trim().slice(0, 36);
  }
  return (cleanTitle || itemTitle).trim().slice(0, 36);
}

/**
 * Searches verified public HTTPS web images for visual widgets (`media_gallery`).
 * Tier 1: Serper Google Images (if SERPER_API_KEY configured).
 * Tier 2: Zero-key Baidu Image Search (high Chinese visual relevance, direct HTTPS CDN).
 * Tier 3: Zero-key Wikimedia Commons / Wikipedia fallback (strictly filtered for real photos).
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
      provider: "baidu",
      providerLabel: "全网实景图搜 (免 Key)",
      images: [],
      fetchedAt,
    };
  }

  const normalizedKey = query.toLowerCase().replace(/\s+/g, " ");
  const fetchLimit = params.fetchImpl ? limit : Math.max(4, limit);

  const cachedOrLive = await imageSearchCache.getOrCompute(
    normalizedKey,
    async () => {
      const serperKey = process.env.SERPER_API_KEY?.trim();
      if (serperKey) {
        try {
          const serperImages = await fetchSerperImages(
            query,
            fetchLimit,
            serperKey,
            fetchImpl,
          );
          if (serperImages.length > 0) {
            return {
              query,
              provider: "serper",
              providerLabel: "Serper Google 图片搜索",
              images: serperImages,
              fetchedAt,
            };
          }
        } catch {
          // Fall back to zero-key Baidu Image Search
        }
      }

      // Tier 2: Baidu Image Search (primary zero-key general web image search)
      try {
        const baiduImages = await fetchBaiduImages(query, fetchLimit, fetchImpl);
        if (baiduImages.length > 0) {
          return {
            query,
            provider: "baidu",
            providerLabel: "百度全网实景图搜 (免 Key)",
            images: baiduImages.slice(0, fetchLimit),
            fetchedAt,
          };
        }
      } catch {
        // Fall back to Wikimedia Commons + Wikipedia
      }

      // Tier 3: Wikimedia Commons + Wikipedia fallback (strictly filtered)
      const [commonsRes, zhWikiRes] = await Promise.allSettled([
        fetchWikimediaCommonsImages(query, fetchLimit, fetchImpl),
        fetchWikipediaPageImages("zh", query, fetchLimit, fetchImpl),
      ]);

      const combined: WebImageResult[] = [];
      const seenUrls = new Set<string>();
      const pushUnique = (list: WebImageResult[]) => {
        for (const img of list) {
          const norm = img.imageUrl.toLowerCase();
          if (seenUrls.has(norm)) continue;
          seenUrls.add(norm);
          combined.push(img);
          if (combined.length >= fetchLimit) break;
        }
      };

      if (commonsRes.status === "fulfilled") pushUnique(commonsRes.value);
      if (combined.length < fetchLimit && zhWikiRes.status === "fulfilled") {
        pushUnique(zhWikiRes.value);
      }

      const provider: ImageProviderId =
        combined[0]?.id.startsWith("wiki-") ? "wikipedia" : "wikimedia";
      return {
        query,
        provider,
        providerLabel:
          provider === "wikipedia"
            ? "Wikipedia 实时图源 (降级)"
            : "Wikimedia Commons 实时图源 (降级)",
        images: combined.slice(0, fetchLimit),
        fetchedAt,
      };
    },
    {
      bypass: Boolean(params.fetchImpl),
      shouldCache: (res) => res.images.length > 0,
    },
  );

  return cachedOrLive.images.length <= limit
    ? cachedOrLive
    : { ...cachedOrLive, images: cachedOrLive.images.slice(0, limit) };
}

/**
 * Synchronous fallback hydration: replaces missing or unverified `imageUrl`s in `media_gallery`
 * with verified images from a pre-fetched pool. Rejects unverified LLM-hallucinated URLs.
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

  const verifiedPoolUrls = new Set(
    webImages.map((im) => im.imageUrl.trim().toLowerCase()),
  );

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
              const rawUrl =
                typeof it.imageUrl === "string" ? it.imageUrl.trim() : "";
              const isVerified =
                /^data:image\//i.test(rawUrl) ||
                (isSafeWebImageUrl(rawUrl) &&
                  verifiedPoolUrls.has(rawUrl.toLowerCase()));
              if (isVerified) return it;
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

/**
 * Per-item async hydration for `media_gallery` widgets:
 * Searches a dedicated, verified real photo for EACH card using its own `item.title` + context,
 * preventing cross-card mismatches and replacing any hallucinated LLM image URLs.
 */
export async function hydrateMediaGalleriesPerItemAsync(
  widgetPlan: WidgetPlanResult,
  dataTrack: DataTrackPayload,
  options: {
    fallbackImages?: WebImageResult[];
    contextHint?: string;
    searchQuery?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  } = {},
): Promise<DataTrackPayload> {
  const galleryIds = new Set(
    widgetPlan.widgets
      .filter((w) => w.componentType === "media_gallery")
      .map((w) => w.id),
  );
  if (galleryIds.size === 0) return dataTrack;

  const fallbackImages = options.fallbackImages ?? [];
  const verifiedPoolUrls = new Set(
    fallbackImages.map((im) => im.imageUrl.trim().toLowerCase()),
  );
  const usedUrls = new Set<string>();
  const timeoutMs = options.timeoutMs ?? 2200;

  const updatedEntries = await Promise.all(
    dataTrack.widgetData.map(async (entry) => {
      if (!galleryIds.has(entry.widgetId)) return entry;
      try {
        const parsed = JSON.parse(entry.payloadJson) as Record<string, unknown>;
        const rawItems = Array.isArray(parsed.items)
          ? (parsed.items as Array<Record<string, unknown>>)
          : [];

        if (rawItems.length === 0) {
          if (fallbackImages.length === 0) return entry;
          return {
            ...entry,
            payloadJson: JSON.stringify({
              ...parsed,
              searchQuery:
                typeof parsed.searchQuery === "string" && parsed.searchQuery.trim()
                  ? parsed.searchQuery
                  : options.searchQuery,
              items: fallbackImages.map((img, idx) => ({
                id: img.id || `web-img-${idx}`,
                title: img.title,
                subtitle: img.caption || img.sourceLabel,
                badge: "Web 实图",
                imageUrl: img.imageUrl,
                sourceLabel: img.sourceLabel,
                sourceUrl: img.sourceUrl,
                visualTag: img.sourceLabel,
              })),
            }),
          };
        }

        // Fetch per-item images in parallel (capped at 6 items to stay fast)
        const itemResults = new Map<number, WebImageResult[]>();
        const toQuery = rawItems.slice(0, 6).map((it, idx) => {
          const rawUrl =
            typeof it.imageUrl === "string" ? it.imageUrl.trim() : "";
          const alreadyVerified =
            /^data:image\//i.test(rawUrl) ||
            (isSafeWebImageUrl(rawUrl) &&
              verifiedPoolUrls.has(rawUrl.toLowerCase()));
          if (alreadyVerified) return null;
          const title = String(it.title ?? "").trim();
          const itemSpecificQ =
            typeof it.searchQuery === "string" && it.searchQuery.trim()
              ? it.searchQuery.trim()
              : title
                ? buildItemImageQuery(title, options.contextHint)
                : "";
          return itemSpecificQ ? { idx, query: itemSpecificQ } : null;
        });

        const activeTasks = toQuery
          .filter((x): x is { idx: number; query: string } => Boolean(x))
          .map(async ({ idx, query }) => {
            try {
              const res = await searchWebImages({
                query,
                limit: 3,
                fetchImpl: options.fetchImpl,
              });
              if (res.images.length > 0) {
                itemResults.set(idx, res.images);
              }
            } catch {
              // fallback handled below
            }
          });

        if (activeTasks.length > 0) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              Promise.allSettled(activeTasks),
              new Promise<void>((resolve) => {
                timer = setTimeout(resolve, timeoutMs);
              }),
            ]);
          } finally {
            if (timer !== undefined) clearTimeout(timer);
          }
        }

        let fallbackCursor = 0;
        const hydratedItems = rawItems.map((it, idx) => {
          const rawUrl =
            typeof it.imageUrl === "string" ? it.imageUrl.trim() : "";
          if (
            /^data:image\//i.test(rawUrl) ||
            (isSafeWebImageUrl(rawUrl) &&
              verifiedPoolUrls.has(rawUrl.toLowerCase()))
          ) {
            usedUrls.add(rawUrl.toLowerCase());
            return it;
          }

          const candidates = itemResults.get(idx) ?? [];
          const picked =
            candidates.find((c) => !usedUrls.has(c.imageUrl.toLowerCase())) ??
            candidates[0] ??
            fallbackImages.find((c) => !usedUrls.has(c.imageUrl.toLowerCase())) ??
            fallbackImages[fallbackCursor % Math.max(1, fallbackImages.length)];
          fallbackCursor += 1;

          if (!picked) {
            // Strip hallucinated unverified URL so UI renders clean placeholder instead of wrong photo
            const cleaned = { ...it };
            delete cleaned.imageUrl;
            return cleaned;
          }

          usedUrls.add(picked.imageUrl.toLowerCase());
          return {
            ...it,
            imageUrl: picked.imageUrl,
            sourceLabel: picked.sourceLabel,
            sourceUrl: picked.sourceUrl,
            visualTag: it.visualTag || picked.sourceLabel,
          };
        });

        return {
          ...entry,
          payloadJson: JSON.stringify({
            ...parsed,
            searchQuery:
              typeof parsed.searchQuery === "string" && parsed.searchQuery.trim()
                ? parsed.searchQuery
                : options.searchQuery,
            items: hydratedItems,
          }),
        };
      } catch {
        return entry;
      }
    }),
  );

  return {
    ...dataTrack,
    widgetData: updatedEntries,
  };
}
