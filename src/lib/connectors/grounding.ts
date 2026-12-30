import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import {
  fetchLiveFx,
  fetchLivePlaces,
  fetchLiveWeather,
} from "./live-apis";
import {
  extractImageSearchQuery,
  searchWebImages,
} from "./image-search";
import type {
  ConnectorCredentials,
  LiveDataSourceTrace,
  WebImageResult,
} from "./types";

import {
  detectTargetCities,
  detectTargetCity,
  extractDistrictOrLandmark,
  extractKnownCities,
  extractLocalPlaceCue,
  normalizeCommonTradToSimp,
} from "./city-detect";

export {
  detectTargetCities,
  detectTargetCity,
  extractDistrictOrLandmark,
  extractKnownCities,
  extractLocalPlaceCue,
  normalizeCommonTradToSimp,
};

export function detectGroundingNeeds(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
): {
  city: string | null;
  cities: string[];
  district: string | null;
  isLocalRanking: boolean;
  needsWeather: boolean;
  needsPlaces: boolean;
  placesKeyword: string | null;
  needsFx: boolean;
  fxTargetCurrency: string | null;
  needsImages: boolean;
  imageQuery: string | null;
} {
  const combined = normalizeCommonTradToSimp(
    [
      userPrompt,
      intent.taskDomain,
      intent.taskTitle,
      intent.userGoal,
      ...intent.fiveQuestions.acquisitionPlan.map((a) => `${a.infoName} ${a.detail}`),
    ].join(" "),
  );

  const cities = detectTargetCities(userPrompt, intent, 3);
  const city = cities[0] ?? null;
  const placeCue = extractLocalPlaceCue(combined);
  const hasMapWidget = widgetPlan.widgets.some(
    (w) => w.componentType === "map_route_placeholder",
  );
  const hasExternalApiPlan = intent.fiveQuestions.acquisitionPlan.some(
    (a) => a.channel === "tool_or_api",
  );

  const needsWeather =
    cities.length > 0 &&
    (/天气|气温|下雨|带伞|穿衣|降雨|预报|出差|游玩|攻略|周末|旅游|旅行|行程|出行|气候|暖和|冷|热|避寒|避暑|过冬|度假|还是|对比|weather|forecast|rain/i.test(
      combined,
    ) ||
      (hasMapWidget && /旅行|行程|团建|旅游|出行|自由行/i.test(combined)));

  const needsPlaces =
    Boolean(city) &&
    (hasMapWidget ||
      Boolean(placeCue.keyword) ||
      (hasExternalApiPlan && /探店|附近|点评|高德|周边|好吃|好玩|打卡|路线|评分/i.test(combined)));

  const placesKeyword = placeCue.keyword ?? (hasMapWidget ? "景点" : null);

  let fxTargetCurrency: string | null = null;
  if (/东京|京都|大阪|日本|日元|JPY/i.test(combined)) fxTargetCurrency = "JPY";
  else if (/台北|台湾|台币|TWD/i.test(combined)) fxTargetCurrency = "TWD";
  else if (/香港|港币|HKD/i.test(combined)) fxTargetCurrency = "HKD";
  else if (/新加坡|新币|SGD/i.test(combined)) fxTargetCurrency = "SGD";
  else if (/首尔|韩国|韩元|KRW/i.test(combined)) fxTargetCurrency = "KRW";
  else if (/美国|美元|USD|汇率/i.test(combined)) fxTargetCurrency = "USD";

  const needsFx =
    Boolean(fxTargetCurrency) &&
    (/预算|汇率|费用|价格|花销|元|JPY|USD|TWD|budget/i.test(combined));

  const hasGalleryWidget = widgetPlan.widgets.some(
    (w) => w.componentType === "media_gallery",
  );
  const needsImages =
    hasGalleryWidget ||
    placeCue.isLocalRanking ||
    Boolean(placeCue.keyword) ||
    /实拍|图片|图集|照片|画廊|打卡|景点|美食|烤羊肉|咖啡馆|穿搭|风景|探店|日料|铁板烧/i.test(combined);
  const locationLabel = placeCue.district
    ? `${city ?? ""} ${placeCue.district}`.trim()
    : cities.slice(0, 2).join(" ");
  const imageQuery = needsImages
    ? extractImageSearchQuery(
        locationLabel
          ? `${locationLabel} ${placesKeyword ?? intent.taskTitle}`
          : `${userPrompt} ${intent.taskTitle}`,
      )
    : null;

  return {
    city,
    cities,
    district: placeCue.district,
    isLocalRanking: placeCue.isLocalRanking,
    needsWeather,
    needsPlaces,
    placesKeyword,
    needsFx,
    fxTargetCurrency,
    needsImages,
    imageQuery,
  };
}

export interface LiveGroundingResult {
  promptSnippet: string;
  traces: LiveDataSourceTrace[];
  webImages: WebImageResult[];
  imageQuery?: string;
}

/**
 * Fetches real-time external API context (multi-city weather, real POIs, live FX, web search images) in parallel
 * before Left-Track Data generation, bounded by a tight timeout so it never stalls the pipeline.
 */
export async function gatherLiveGrounding(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  options?: {
    credentials?: ConnectorCredentials;
    arkApiKey?: string;
    arkBaseUrl?: string;
    onlyCities?: string[];
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<LiveGroundingResult> {
  const needs = detectGroundingNeeds(userPrompt, intent, widgetPlan);
  const weatherCities =
    options?.onlyCities && options.onlyCities.length > 0
      ? options.onlyCities.slice(0, 3)
      : needs.cities.slice(0, 3);
  if (
    (!needs.needsWeather || weatherCities.length === 0) &&
    !needs.needsPlaces &&
    !needs.needsFx &&
    !needs.needsImages
  ) {
    return { promptSnippet: "", traces: [], webImages: [] };
  }

  const traces: LiveDataSourceTrace[] = [];
  const sections: string[] = [];
  let webImages: WebImageResult[] = [];
  const tasks: Array<Promise<void>> = [];
  let settled = false;

  const pushResult = (section: string | null, trace: LiveDataSourceTrace) => {
    if (settled) return;
    if (section) sections.push(section);
    traces.push(trace);
  };

  if (needs.needsWeather && weatherCities.length > 0) {
    for (const targetCity of weatherCities) {
      tasks.push(
        (async () => {
          const started = Date.now();
          try {
            const w = await fetchLiveWeather({
              city: targetCity,
              credentials: options?.credentials,
              arkApiKey: options?.arkApiKey,
              arkBaseUrl: options?.arkBaseUrl,
              fetchImpl: options?.fetchImpl,
            });
            const latencyMs = Date.now() - started;
            const forecastStr = w.daily
              .map(
                (d) =>
                  `${d.date}: ${d.condition} ${d.minC}~${d.maxC}°C(降水${d.precipProbPct}%)`,
              )
              .join(" | ");
            pushResult(
              `- 【实时气象 · ${w.providerLabel}】城市=${w.resolvedName}（观测 ${w.observedAt}）：当前 ${w.tempC}°C（体感 ${w.feelsLikeC}°C）、${w.condition}、湿度 ${w.humidityPct}%、风速 ${w.windKmh}km/h、今日降水概率 ${w.precipProbPct}%。带伞建议：${w.umbrellaAdvice} 穿衣建议：${w.clothingAdvice} 未来3日：${forecastStr}`,
              {
                kind: "weather",
                provider: w.provider,
                providerLabel: w.providerLabel,
                query: targetCity,
                latencyMs,
                summary: `${w.resolvedName} ${w.tempC}°C ${w.condition}（降水 ${w.precipProbPct}%）`,
                ok: true,
              },
            );
          } catch (err) {
            pushResult(null, {
              kind: "weather",
              provider: "open_meteo",
              providerLabel: "实时气象 API",
              query: targetCity,
              latencyMs: Date.now() - started,
              summary: err instanceof Error ? err.message : "查询超时",
              ok: false,
            });
          }
        })(),
      );
    }
  }

  if (needs.needsPlaces && needs.city && needs.placesKeyword) {
    const city = needs.city;
    const keyword = needs.placesKeyword;
    const district = needs.district ?? undefined;
    tasks.push(
      (async () => {
        const started = Date.now();
        try {
          const res = await fetchLivePlaces({
            query: keyword,
            city,
            district,
            limit: 5,
            credentials: options?.credentials,
            fetchImpl: options?.fetchImpl,
          });
          const latencyMs = Date.now() - started;
          if (res.places.length > 0) {
            const listStr = res.places
              .map(
                (p, i) =>
                  `${i + 1}.${p.name}(${p.category}, lat:${p.lat}, lng:${p.lng}${
                    p.rating ? `, ${p.rating}` : ""
                  }${p.cost ? `, ${p.cost}` : ""}${p.address ? `, ${p.address.slice(0, 28)}` : ""})`,
              )
              .join("；");
            pushResult(
              `- 【真实地点/商户 · ${res.providerLabel}】关键词「${city} ${keyword}」返回 ${res.places.length} 条真实结果：${listStr}`,
              {
                kind: "places",
                provider: res.provider,
                providerLabel: res.providerLabel,
                query: `${city} ${keyword}`,
                latencyMs,
                summary: `命中 ${res.places.length} 个真实点位（如 ${res.places[0].name}）`,
                ok: true,
              },
            );
          }
        } catch (err) {
          pushResult(null, {
            kind: "places",
            provider: "osm",
            providerLabel: "真实 POI API",
            query: `${city} ${keyword}`,
            latencyMs: Date.now() - started,
            summary: err instanceof Error ? err.message : "查询超时",
            ok: false,
          });
        }
      })(),
    );
  }

  if (needs.needsFx && needs.fxTargetCurrency) {
    const targetCur = needs.fxTargetCurrency;
    tasks.push(
      (async () => {
        const started = Date.now();
        try {
          const fx = await fetchLiveFx({ base: "CNY", fetchImpl: options?.fetchImpl });
          const rate = fx.rates[targetCur];
          if (rate) {
            pushResult(
              `- 【实时汇率 · ${fx.providerLabel}】1 CNY ≈ ${rate} ${targetCur}（更新 ${fx.updatedAt}）`,
              {
                kind: "fx",
                provider: fx.provider,
                providerLabel: fx.providerLabel,
                query: `CNY→${targetCur}`,
                latencyMs: Date.now() - started,
                summary: `1 CNY ≈ ${rate} ${targetCur}`,
                ok: true,
              },
            );
          }
        } catch (err) {
          pushResult(null, {
            kind: "fx",
            provider: "open_er_api",
            providerLabel: "实时汇率 API",
            query: `CNY→${targetCur}`,
            latencyMs: Date.now() - started,
            summary: err instanceof Error ? err.message : "查询超时",
            ok: false,
          });
        }
      })(),
    );
  }

  if (needs.needsImages && needs.imageQuery) {
    const imgQuery = needs.imageQuery;
    tasks.push(
      (async () => {
        const started = Date.now();
        try {
          const imgRes = await searchWebImages({
            query: imgQuery,
            limit: 4,
            fetchImpl: options?.fetchImpl,
          });
          const latencyMs = Date.now() - started;
          if (imgRes.images.length > 0) {
            if (!settled) webImages = imgRes.images;
            pushResult(null, {
              kind: "images",
              provider: imgRes.provider,
              providerLabel: imgRes.providerLabel,
              query: imgQuery,
              latencyMs,
              summary: `命中 ${imgRes.images.length} 张实景图（如 ${imgRes.images[0].title.slice(0, 14)}）`,
              ok: true,
            });
          }
        } catch (err) {
          pushResult(null, {
            kind: "images",
            provider: "wikimedia",
            providerLabel: "Web 图片搜索",
            query: imgQuery,
            latencyMs: Date.now() - started,
            summary: err instanceof Error ? err.message : "查询超时",
            ok: false,
          });
        }
      })(),
    );
  }

  const budgetMs = options?.timeoutMs ?? 2800;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(tasks),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, budgetMs);
      }),
    ]);
  } finally {
    settled = true;
    if (timer !== undefined) clearTimeout(timer);
  }

  const traceSnapshot = [...traces];
  const sectionSnapshot = [...sections];
  if (sectionSnapshot.length === 0) {
    return {
      promptSnippet: "",
      traces: traceSnapshot,
      webImages,
      imageQuery: needs.imageQuery ?? undefined,
    };
  }

  const promptSnippet = `\n\n【真实外部 API 实时返回数据（请优先采用以下实测数值、经纬度、天气、汇率与 Web 图片 URL 填入控件，不要编造冲突数字或虚假图床链接）】\n${sectionSnapshot.join(
    "\n",
  )}`;
  return {
    promptSnippet,
    traces: traceSnapshot,
    webImages,
    imageQuery: needs.imageQuery ?? undefined,
  };
}
