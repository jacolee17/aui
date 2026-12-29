import { z } from "zod";
import type {
  ConnectorCredentials,
  LiveDataSourceTrace,
  WebImageResult,
} from "@/lib/connectors/types";
import {
  fetchLiveFx,
  fetchLivePlaces,
  fetchLiveWeather,
} from "@/lib/connectors/live-apis";
import {
  extractImageSearchQuery,
  searchWebImages,
} from "@/lib/connectors/image-search";
import {
  callArkResponsesWebSearch,
  callArkStructured,
} from "@/lib/llm/ark-client";
import {
  formatTodayDateInfo,
  type CanonicalFact,
  type SharedFactAnchor,
} from "@/lib/pipeline/fact-audit";

export {
  CanonicalFactSchema,
  SharedFactAnchorSchema,
  auditBlueprintFacts,
  auditCrossHardwareConsistency,
  formatFactAnchorForPrompt,
  formatTodayDateInfo,
  type CanonicalFact,
  type CrossHardwareConsistencyReport,
  type FactCheckItem,
  type FactVerificationReport,
  type SharedFactAnchor,
} from "@/lib/pipeline/fact-audit";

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
  "拉萨",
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

function detectCityFromPrompt(prompt: string): string | null {
  const lower = prompt.toLowerCase();
  for (const c of KNOWN_CITIES) {
    if (lower.includes(c.toLowerCase())) {
      return c === "臺北" ? "台北" : c;
    }
  }
  return null;
}

export function promptWantsWebImages(prompt: string): boolean {
  return /景点|打卡|旅游|旅行|行程|实拍|图片|图集|照片|画廊|咖啡|餐厅|美食|烤羊肉|菜谱|食材|穿搭|装修|酒店|民宿|风景|洱海|鼓浪屿|东京|京都|台北|大理|厦门|北京|上海|博物馆|商品|手机|耳机|汽车|露营|拍照|摄影/i.test(
    prompt,
  );
}

const AnchorLlmSchema = z.object({
  coreVerdict: z.string().min(1),
  canonicalFacts: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        value: z.string().min(1),
        unit: z.string().optional(),
      }),
    )
    .min(2)
    .max(8),
});

/**
 * Generates a single authoritative fact baseline ONCE per prompt before fanning out
 * across multiple hardware platforms, guaranteeing identical dates, live API readings,
 * core numbers, and verified web images across Desktop / Meta / Android XR / PICO / Mobile.
 */
export async function buildSharedFactAnchor(params: {
  prompt: string;
  provider: "ark" | "mock";
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  credentials?: ConnectorCredentials;
  fetchImpl?: typeof fetch;
}): Promise<SharedFactAnchor> {
  const startedAt = Date.now();
  const today = formatTodayDateInfo();
  const prompt = params.prompt.trim();
  const city = detectCityFromPrompt(prompt);

  const needsWeather =
    Boolean(city) &&
    /天气|气温|下雨|带伞|穿衣|降雨|预报|旅行|行程|旅游|出行|出差|游玩|攻略|周末|安排|打卡|weather|forecast/i.test(
      prompt,
    );
  const placeMatch = prompt.match(
    /(咖啡馆|咖啡|餐厅|美食|小吃|火锅|烤肉|民宿|酒店|景点|酒吧|书店|茶馆|夜市|拉面|寿司|博物馆|美术馆)/,
  );
  const hasCommercialPlacesKey = Boolean(
    params.credentials?.amapKey?.trim() ||
      process.env.AMAP_WEB_KEY?.trim() ||
      params.credentials?.dianpingProxyUrl?.trim() ||
      process.env.DIANPING_PROXY_URL?.trim(),
  );
  const needsPlaces =
    Boolean(city) &&
    (Boolean(placeMatch) ||
      (hasCommercialPlacesKey &&
        /旅行|行程|旅游|探店|打卡|路线|周边|附近|鼓浪屿/i.test(prompt)) ||
      /地图|导航|路线|探店|附近/i.test(prompt));
  const placesKeyword = placeMatch?.[1] ?? "景点";

  let fxCur: string | null = null;
  if (/东京|京都|大阪|日本|日元|JPY/i.test(prompt)) fxCur = "JPY";
  else if (/台北|台湾|台币|TWD/i.test(prompt)) fxCur = "TWD";
  else if (/香港|港币|HKD/i.test(prompt)) fxCur = "HKD";
  else if (/新加坡|新币|SGD/i.test(prompt)) fxCur = "SGD";
  else if (/首尔|韩国|韩元|KRW/i.test(prompt)) fxCur = "KRW";
  else if (/美国|美元|USD|汇率/i.test(prompt)) fxCur = "USD";
  const needsFx =
    Boolean(fxCur) && /预算|汇率|费用|价格|花销|元|JPY|USD|TWD|budget/i.test(prompt);

  const wantsImages = promptWantsWebImages(prompt);

  const traces: LiveDataSourceTrace[] = [];
  const sections: string[] = [];
  const apiFacts: CanonicalFact[] = [
    {
      key: "current_date",
      label: "当前基准日期",
      value: today.displayZh,
      source: "live_api",
    },
  ];
  let webImages: WebImageResult[] = [];
  let imageTrace: LiveDataSourceTrace | null = null;
  let weatherFetched = false;
  let imageLanePromise: Promise<void> | null = null;

  if (params.provider === "ark" || !params.fetchImpl) {
    const factApiTasks: Array<Promise<void>> = [];

    if (needsWeather && city) {
      factApiTasks.push(
        (async () => {
          const s = Date.now();
          try {
            const w = await fetchLiveWeather({
              city,
              credentials: params.credentials,
              fetchImpl: params.fetchImpl,
            });
            weatherFetched = true;
            const forecastStr = w.daily
              .map(
                (d) =>
                  `${d.date}: ${d.condition} ${d.minC}~${d.maxC}°C(降水${d.precipProbPct}%)`,
              )
              .join(" | ");
            sections.push(
              `- 【实时气象 · ${w.providerLabel}】城市=${w.resolvedName}（观测 ${w.observedAt}）：当前 ${w.tempC}°C（体感 ${w.feelsLikeC}°C）、${w.condition}、湿度 ${w.humidityPct}%、风速 ${w.windKmh}km/h、今日降水概率 ${w.precipProbPct}%。带伞建议：${w.umbrellaAdvice} 穿衣建议：${w.clothingAdvice} 未来3日：${forecastStr}`,
            );
            apiFacts.push(
              {
                key: "live_weather_temp",
                label: `${w.resolvedName}实测气温`,
                value: `${w.tempC}°C（体感 ${w.feelsLikeC}°C）`,
                unit: "°C",
                source: "live_api",
              },
              {
                key: "live_weather_condition",
                label: `${w.resolvedName}实况与降水`,
                value: `${w.condition}，降水概率 ${w.precipProbPct}%`,
                source: "live_api",
              },
              {
                key: "live_umbrella_advice",
                label: "带伞判定",
                value: w.rainWarning ? "建议带伞" : "无需带伞",
                source: "live_api",
              },
            );
            traces.push({
              kind: "weather",
              provider: w.provider,
              providerLabel: w.providerLabel,
              query: city,
              latencyMs: Date.now() - s,
              summary: `${w.resolvedName} ${w.tempC}°C ${w.condition}（降水 ${w.precipProbPct}%）`,
              ok: true,
            });
          } catch (err) {
            console.warn(
              `[AUI][fact-anchor] direct weather API failed for "${city}" (${Date.now() - s}ms): ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          }
        })(),
      );
    }

    if (needsPlaces && city) {
      factApiTasks.push(
        (async () => {
          const s = Date.now();
          try {
            const res = await fetchLivePlaces({
              query: placesKeyword,
              city,
              limit: 5,
              credentials: params.credentials,
              fetchImpl: params.fetchImpl,
            });
            if (res.places.length > 0) {
              const listStr = res.places
                .map(
                  (p, i) =>
                    `${i + 1}.${p.name}(${p.category}, lat:${p.lat}, lng:${p.lng}${
                      p.rating ? `, ${p.rating}` : ""
                    }${p.cost ? `, ${p.cost}` : ""})`,
                )
                .join("；");
              sections.push(
                `- 【真实地点/商户 · ${res.providerLabel}】关键词「${city} ${placesKeyword}」返回 ${res.places.length} 条真实结果：${listStr}`,
              );
              apiFacts.push({
                key: "live_places_top",
                label: `${city}${placesKeyword}实测点位`,
                value: res.places
                  .slice(0, 4)
                  .map((p) => p.name)
                  .join(" / "),
                source: "live_api",
              });
              traces.push({
                kind: "places",
                provider: res.provider,
                providerLabel: res.providerLabel,
                query: `${city} ${placesKeyword}`,
                latencyMs: Date.now() - s,
                summary: `命中 ${res.places.length} 个真实点位（如 ${res.places[0].name}）`,
                ok: true,
              });
            }
          } catch {
            // ignore
          }
        })(),
      );
    }

    if (needsFx && fxCur) {
      factApiTasks.push(
        (async () => {
          const s = Date.now();
          try {
            const fx = await fetchLiveFx({
              base: "CNY",
              fetchImpl: params.fetchImpl,
            });
            const rate = fx.rates[fxCur];
            if (rate) {
              sections.push(
                `- 【实时汇率 · ${fx.providerLabel}】1 CNY ≈ ${rate} ${fxCur}（更新 ${fx.updatedAt}）`,
              );
              apiFacts.push({
                key: `fx_cny_${fxCur.toLowerCase()}`,
                label: `CNY→${fxCur} 实时汇率`,
                value: `1 CNY ≈ ${rate} ${fxCur}`,
                source: "live_api",
              });
              traces.push({
                kind: "fx",
                provider: fx.provider,
                providerLabel: fx.providerLabel,
                query: `CNY→${fxCur}`,
                latencyMs: Date.now() - s,
                summary: `1 CNY ≈ ${rate} ${fxCur}`,
                ok: true,
              });
            }
          } catch {
            // ignore
          }
        })(),
      );
    }

    // Lane B: Start web image search at t=0 in parallel with BOTH fact APIs AND Anchor LLM!
    // Image URLs are NOT needed for fact locking, so we never block Anchor LLM waiting on Baidu.
    if (wantsImages) {
      imageLanePromise = (async () => {
        const s = Date.now();
        const imgQuery = extractImageSearchQuery(prompt);
        try {
          const res = await searchWebImages({
            query: imgQuery,
            limit: 4,
            fetchImpl: params.fetchImpl,
          });
          if (res.images.length > 0) {
            webImages = res.images;
            imageTrace = {
              kind: "images",
              provider: res.provider,
              providerLabel: res.providerLabel,
              query: imgQuery,
              latencyMs: Date.now() - s,
              summary: `命中 ${res.images.length} 张实景图（${res.images[0].title.slice(0, 14)}）`,
              ok: true,
            };
          }
        } catch {
          // ignore
        }
      })();
    }

    // Lane A: Tight 2000ms budget for fast fact APIs (Open-Meteo ~100ms, FX cached) so slow POIs never stall Step 0
    if (factApiTasks.length > 0) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.allSettled(factApiTasks),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 2000);
          }),
        ]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }

    // Mainland-China-reachable weather fallback: if direct Open-Meteo/AMap timed out or was blocked,
    // use Volcano Ark's Beijing native web_search so city weather data is NEVER missing!
    if (
      needsWeather &&
      city &&
      !weatherFetched &&
      params.provider === "ark" &&
      (params.apiKey || process.env.ARK_API_KEY)
    ) {
      const wsStart = Date.now();
      try {
        const ws = await callArkResponsesWebSearch({
          input: `今天是 ${today.displayZh}。请联网查询「${city}」今日和未来3天的真实天气预报（当前气温、最高/最低气温、天气现象、降水概率、是否需要带伞与穿衣建议），用 140 字以内简洁条列给出具体数字。`,
          systemInstructions:
            "你是精准的气象事实查询助手。请务必先联网检索最新天气预报，只输出明确气温区间、天气现象、降水概率与穿衣带伞建议。",
          apiKey: params.apiKey,
          baseUrl: params.baseUrl,
          maxOutputTokens: 280,
          timeoutMs: 7500,
          fetchImpl: params.fetchImpl,
        });
        if (ws.text.trim()) {
          weatherFetched = true;
          const compact = ws.text.replace(/\s+/g, " ").trim().slice(0, 260);
          sections.push(
            `- 【实时气象 · 火山方舟联网气象兜底】城市=${city}（检索基准 ${today.displayZh}）：${compact}`,
          );
          apiFacts.push({
            key: "live_weather_web",
            label: `${city}实时天气预报`,
            value: compact.slice(0, 96),
            source: "live_api",
          });
          traces.push({
            kind: "weather",
            provider: "ark_web_search",
            providerLabel: "火山方舟联网气象兜底",
            query: city,
            latencyMs: Date.now() - wsStart,
            summary: compact.slice(0, 64),
            ok: true,
          });
        }
      } catch (err) {
        console.warn(
          `[AUI][fact-anchor] Ark web_search weather fallback failed for "${city}": ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
  }

  const liveGroundingSnippet =
    sections.length > 0
      ? `\n\n【真实外部 API 实时返回数据（所有硬件平台必须严格共用以下实测数值，严禁编造冲突数字）】\n${sections.join(
          "\n",
        )}`
      : "";

  let coreVerdict = `基于 ${today.displayZh} 的共享事实基线，所有硬件端统一采用一致核心参数与结论。`;
  let modelFacts: CanonicalFact[] = [];

  if (params.provider === "ark" && params.baseUrl) {
    try {
      const anchorRes = await callArkStructured({
        schemaName: "aui_shared_fact_anchor",
        zodSchema: AnchorLlmSchema,
        preferJsonObject: true,
        compactSchemaHint: `{
  "coreVerdict": "24字内统一核心结论（跨5硬件严格保持一致）",
  "canonicalFacts": [
    {"key": "snake_key", "label": "指标名", "value": "精确数值或明确判定", "unit": "可选单位"}
  ]
}`,
        prompt: {
          system: `你是 AUI 跨硬件「权威事实锚点校验器」。极速锁定本任务的统一事实基线（日期、核心结论、3~6 条易产生分歧的关键数值/地点/口径），确保 5 个硬件端数值与事实 100% 一致。
- 若提供实时 API 实测值，必须原样沿用，严禁冲突；
- 当前真实日期为 **${today.displayZh}**，严禁输出 2024/2025 过时年份。`,
          user: `当前日期：${today.displayZh}\n用户需求：${prompt}${liveGroundingSnippet}\n请直接输出紧凑合法的 JSON 权威事实基线。`,
        },
        config: {
          model: params.model || "deepseek-v4-1-flash-261214",
          thinkingMode: "disabled",
          temperature: 0.1,
        },
        maxTokens: 450,
        timeoutMs: 10_000,
        baseUrl: params.baseUrl,
        apiKey: params.apiKey,
        fetchImpl: params.fetchImpl,
      });
      coreVerdict = anchorRes.data.coreVerdict;
      modelFacts = anchorRes.data.canonicalFacts.map((f) => ({
        ...f,
        source: "model_anchor" as const,
      }));
    } catch {
      // Fall back to API facts only without blocking multi-hardware run
    }
  }

  // Reap Lane B (web images) with minimal remaining budget — usually ALREADY finished while Anchor LLM ran!
  if (imageLanePromise) {
    const remainingMs = Math.max(250, 3200 - (Date.now() - startedAt));
    let imgTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        imageLanePromise,
        new Promise<void>((resolve) => {
          imgTimer = setTimeout(resolve, remainingMs);
        }),
      ]);
    } finally {
      if (imgTimer !== undefined) clearTimeout(imgTimer);
    }
    if (imageTrace) {
      traces.push(imageTrace);
    }
  }

  // Merge API facts (highest authority) + model anchor facts without duplicate keys
  const seenKeys = new Set<string>();
  const canonicalFacts: CanonicalFact[] = [];
  for (const f of [...apiFacts, ...modelFacts]) {
    if (seenKeys.has(f.key)) continue;
    seenKeys.add(f.key);
    canonicalFacts.push(f);
  }

  return {
    asOfDate: today.displayZh,
    isoDate: today.isoDate,
    prompt,
    coreVerdict,
    canonicalFacts,
    liveGroundingSnippet,
    liveDataSources: traces,
    webImages,
    generatedAt: new Date().toISOString(),
    latencyMs: Math.max(1, Date.now() - startedAt),
    provider: params.provider,
  };
}
