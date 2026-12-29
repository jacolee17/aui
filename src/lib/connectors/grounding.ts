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

const KNOWN_CITIES = [
  "台北",
  "臺北",
  "大理",
  "东京",
  "北京",
  "上海",
  "深圳",
  "广州",
  "杭州",
  "成都",
  "重庆",
  "西安",
  "香港",
  "澳门",
  "京都",
  "大阪",
  "首尔",
  "新加坡",
  "丽江",
  "三亚",
  "厦门",
  "福州",
  "青岛",
  "苏州",
  "南京",
  "武汉",
  "长沙",
  "天津",
  "昆明",
  "桂林",
  "海口",
  "珠海",
  "宁波",
  "无锡",
  "济南",
  "郑州",
  "沈阳",
  "大连",
  "哈尔滨",
  "合肥",
  "南昌",
  "Taipei",
  "Tokyo",
  "Dali",
  "Shanghai",
  "Beijing",
  "Xiamen",
  "Hangzhou",
  "Chengdu",
  "Shenzhen",
  "Guangzhou",
];

export function detectTargetCity(
  userPrompt: string,
  intent: IntentResult,
): string | null {
  const combined = [
    userPrompt,
    intent.taskTitle,
    intent.userGoal,
    ...intent.entities.map((e) => `${e.label} ${e.value}`),
  ].join(" ");

  for (const city of KNOWN_CITIES) {
    if (combined.toLowerCase().includes(city.toLowerCase())) {
      return city === "臺北" ? "台北" : city;
    }
  }

  // Fallback: check destination/city/location entity
  const locEntity = intent.entities.find((e) =>
    /city|location|destination|城市|地点|目的地|区域/i.test(`${e.key} ${e.label}`),
  );
  if (locEntity && locEntity.value.trim().length >= 2 && locEntity.value.trim().length <= 12) {
    return locEntity.value.trim();
  }
  return null;
}

export function detectGroundingNeeds(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
): {
  city: string | null;
  needsWeather: boolean;
  needsPlaces: boolean;
  placesKeyword: string | null;
  needsFx: boolean;
  fxTargetCurrency: string | null;
  needsImages: boolean;
  imageQuery: string | null;
} {
  const combined = [
    userPrompt,
    intent.taskDomain,
    intent.taskTitle,
    intent.userGoal,
    ...intent.fiveQuestions.acquisitionPlan.map((a) => `${a.infoName} ${a.detail}`),
  ].join(" ");

  const city = detectTargetCity(userPrompt, intent);
  const hasMapWidget = widgetPlan.widgets.some(
    (w) => w.componentType === "map_route_placeholder",
  );
  const hasExternalApiPlan = intent.fiveQuestions.acquisitionPlan.some(
    (a) => a.channel === "tool_or_api",
  );

  const needsWeather =
    Boolean(city) &&
    (/天气|气温|下雨|带伞|穿衣|降雨|预报|出差|游玩|攻略|周末|weather|forecast|rain/i.test(combined) ||
      (hasMapWidget && /旅行|行程|团建|旅游|出行|自由行/i.test(combined)));

  const placeKeywordMatch = combined.match(
    /(咖啡馆|咖啡|餐厅|美食|小吃|火锅|烤肉|民宿|酒店|景点|酒吧|书店|茶馆|夜市|拉面|寿司|博物馆|美术馆)/,
  );
  const needsPlaces =
    Boolean(city) &&
    (hasMapWidget ||
      Boolean(placeKeywordMatch) ||
      (hasExternalApiPlan && /探店|附近|点评|高德|周边|好吃|好玩|打卡|路线/i.test(combined)));

  const placesKeyword = placeKeywordMatch?.[1] ?? (hasMapWidget ? "景点" : null);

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
    /实拍|图片|图集|照片|画廊|打卡|景点|美食|烤羊肉|咖啡馆|穿搭|风景/i.test(combined);
  const imageQuery = needsImages
    ? extractImageSearchQuery(
        city ? `${city} ${placesKeyword ?? intent.taskTitle}` : `${userPrompt} ${intent.taskTitle}`,
      )
    : null;

  return {
    city,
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
 * Fetches real-time external API context (weather, real POIs, live FX, web search images) in parallel
 * before Left-Track Data generation, bounded by a tight timeout so it never stalls the pipeline.
 */
export async function gatherLiveGrounding(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  options?: {
    credentials?: ConnectorCredentials;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<LiveGroundingResult> {
  const needs = detectGroundingNeeds(userPrompt, intent, widgetPlan);
  if (
    !needs.needsWeather &&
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

  if (needs.needsWeather && needs.city) {
    const city = needs.city;
    tasks.push(
      (async () => {
        const started = Date.now();
        try {
          const w = await fetchLiveWeather({
            city,
            credentials: options?.credentials,
            fetchImpl: options?.fetchImpl,
          });
          const latencyMs = Date.now() - started;
          const forecastStr = w.daily
            .map((d) => `${d.date}: ${d.condition} ${d.minC}~${d.maxC}°C(降水${d.precipProbPct}%)`)
            .join(" | ");
          pushResult(
            `- 【实时气象 · ${w.providerLabel}】城市=${w.resolvedName}（观测 ${w.observedAt}）：当前 ${w.tempC}°C（体感 ${w.feelsLikeC}°C）、${w.condition}、湿度 ${w.humidityPct}%、风速 ${w.windKmh}km/h、今日降水概率 ${w.precipProbPct}%。带伞建议：${w.umbrellaAdvice} 穿衣建议：${w.clothingAdvice} 未来3日：${forecastStr}`,
            {
              kind: "weather",
              provider: w.provider,
              providerLabel: w.providerLabel,
              query: city,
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
            query: city,
            latencyMs: Date.now() - started,
            summary: err instanceof Error ? err.message : "查询超时",
            ok: false,
          });
        }
      })(),
    );
  }

  if (needs.needsPlaces && needs.city && needs.placesKeyword) {
    const city = needs.city;
    const keyword = needs.placesKeyword;
    tasks.push(
      (async () => {
        const started = Date.now();
        try {
          const res = await fetchLivePlaces({
            query: keyword,
            city,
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
            const listStr = imgRes.images
              .map((im, idx) => `${idx + 1}.${im.title} (${im.imageUrl})`)
              .join("；");
            pushResult(
              `- 【Web 实景图片搜索 · ${imgRes.providerLabel}】关键词「${imgQuery}」返回 ${imgRes.images.length} 张已验证 HTTPS 实图（请优先填入 media_gallery.items[].imageUrl）：${listStr}`,
              {
                kind: "images",
                provider: imgRes.provider,
                providerLabel: imgRes.providerLabel,
                query: imgQuery,
                latencyMs,
                summary: `命中 ${imgRes.images.length} 张实景图（如 ${imgRes.images[0].title.slice(0, 14)}）`,
                ok: true,
              },
            );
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
