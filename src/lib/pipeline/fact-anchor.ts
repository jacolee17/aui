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
  extractKnownCities,
  extractLocalPlaceCue,
  isMainlandChinaCity,
  normalizeCommonTradToSimp,
} from "@/lib/connectors/city-detect";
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

export function promptWantsWebImages(prompt: string): boolean {
  const norm = normalizeCommonTradToSimp(prompt);
  const cue = extractLocalPlaceCue(norm);
  return (
    cue.isLocalRanking ||
    Boolean(cue.keyword) ||
    /景点|打卡|旅游|旅行|行程|实拍|图片|图集|照片|画廊|咖啡|餐厅|美食|日料|铁板烧|寿司|居酒屋|火锅|烤肉|烧烤|探店|烤羊肉|菜谱|食材|穿搭|装修|酒店|民宿|风景|洱海|鼓浪屿|东京|京都|台北|大理|厦门|昆明|北京|上海|博物馆|商品|手机|耳机|汽车|露营|拍照|摄影/i.test(
      norm,
    )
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
    .max(12),
});

/**
 * Generates a single authoritative fact baseline ONCE per prompt before fanning out
 * across multiple hardware platforms, guaranteeing identical dates, live API readings
 * (including multi-city comparisons like 昆明 vs 厦门 and local dining/venue rankings
 * via AMap POI 2.0 primary + Volcano Ark web_search enrichment/fallback), core numbers,
 * and verified web/merchant images.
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
  const normPrompt = normalizeCommonTradToSimp(prompt);
  const targetCities = extractKnownCities(normPrompt, 3);
  const city = targetCities[0] ?? null;
  const placeCue = extractLocalPlaceCue(normPrompt);

  const needsWeather =
    targetCities.length > 0 &&
    /天气|气温|下雨|带伞|穿衣|降雨|预报|旅行|行程|旅游|出行|出差|游玩|攻略|周末|安排|打卡|气候|暖和|冷|热|避寒|避暑|过冬|度假|还是|对比|weather|forecast/i.test(
      normPrompt,
    );
  const hasAmapKey = Boolean(
    params.credentials?.amapKey?.trim() || process.env.AMAP_WEB_KEY?.trim(),
  );
  const hasDianpingProxy = Boolean(
    params.credentials?.dianpingProxyUrl?.trim() ||
      process.env.DIANPING_PROXY_URL?.trim(),
  );
  const hasCommercialPlacesKey = hasAmapKey || hasDianpingProxy;
  const canUseAmapForCity = Boolean(
    city && (hasDianpingProxy || (hasAmapKey && isMainlandChinaCity(city))),
  );
  const hasArkKey = Boolean(params.apiKey || process.env.ARK_API_KEY);
  const runHybridLocalRankingLane = Boolean(
    placeCue.isLocalRanking &&
      (canUseAmapForCity || (params.provider === "ark" && hasArkKey)),
  );
  const needsPlaces =
    Boolean(city) &&
    !runHybridLocalRankingLane &&
    (Boolean(placeCue.keyword) ||
      (hasCommercialPlacesKey &&
        /旅行|行程|旅游|探店|打卡|路线|周边|附近|鼓浪屿/i.test(normPrompt)) ||
      /地图|导航|路线|探店|附近/i.test(normPrompt));
  const placesKeyword = placeCue.keyword ?? "景点";

  let fxCur: string | null = null;
  if (/东京|京都|大阪|日本|日元|JPY/i.test(normPrompt)) fxCur = "JPY";
  else if (/台北|台湾|台币|TWD/i.test(normPrompt)) fxCur = "TWD";
  else if (/香港|港币|HKD/i.test(normPrompt)) fxCur = "HKD";
  else if (/新加坡|新币|SGD/i.test(normPrompt)) fxCur = "SGD";
  else if (/首尔|韩国|韩元|KRW/i.test(normPrompt)) fxCur = "KRW";
  else if (/美国|美元|USD|汇率/i.test(normPrompt)) fxCur = "USD";
  const needsFx =
    Boolean(fxCur) &&
    /预算|汇率|费用|价格|花销|元|JPY|USD|TWD|budget/i.test(normPrompt);

  const wantsImages = promptWantsWebImages(normPrompt);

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
  const amapMerchantImages: WebImageResult[] = [];
  let imageTrace: LiveDataSourceTrace | null = null;
  const fetchedWeatherCities = new Set<string>();
  let imageLanePromise: Promise<void> | null = null;
  let localRankingLanePromise: Promise<void> | null = null;

  if (params.provider === "ark" || !params.fetchImpl || canUseAmapForCity) {
    const factApiTasks: Array<Promise<void>> = [];

    // Lane C: Hybrid Local POI & Dining Ranking Lane
    // Priority 1 (China Mainland + AMAP_WEB_KEY / Dianping): Fast ~250ms AMap POI 2.0 `place/around`
    //            for 100% real venues, exact meters, coords, opening hours & merchant photos,
    //            optionally enriched with signature-dish web_search anchored strictly to those real shops.
    // Priority 2 (No AMap key / Overseas / AMap empty): Volcano Ark Beijing native `web_search`.
    if (runHybridLocalRankingLane) {
      const locationStr = [city, placeCue.district]
        .filter((s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx)
        .join("");
      const targetTopic =
        `${locationStr}${placeCue.keyword ?? ""}` || normPrompt.slice(0, 28);

      localRankingLanePromise = (async () => {
        let lockedByCommercialPoi = false;

        if (canUseAmapForCity && city && placeCue.keyword) {
          const poiStart = Date.now();
          try {
            const res = await fetchLivePlaces({
              query: placeCue.keyword,
              city,
              district: placeCue.district ?? undefined,
              limit: 5,
              credentials: params.credentials,
              fetchImpl: params.fetchImpl,
            });
            if (res.provider !== "osm" && res.places.length > 0) {
              lockedByCommercialPoi = true;
              const topPlaces = res.places.slice(0, 4);
              const lines = topPlaces.map((p, idx) => {
                const dist =
                  p.distanceM !== undefined
                    ? p.distanceM >= 1000
                      ? `${(p.distanceM / 1000).toFixed(1)}km`
                      : `${p.distanceM}m`
                    : "";
                const meta = [
                  p.rating,
                  p.cost,
                  dist ? `距${placeCue.district ?? city}${dist}` : "",
                  p.openTime ? `营业${p.openTime}` : "",
                  p.address,
                  `lat:${p.lat.toFixed(4)},lng:${p.lng.toFixed(4)}`,
                ]
                  .filter(Boolean)
                  .join("｜");
                return `${idx + 1}. ${p.name}｜${meta}`;
              });

              sections.push(
                `- 【真实在营门店 · ${res.providerLabel}】检索「${targetTopic}」（基准 ${today.displayZh}）：${lines.join(" ； ")}`,
              );
              topPlaces.forEach((p, idx) => {
                const dist =
                  p.distanceM !== undefined
                    ? p.distanceM >= 1000
                      ? `${(p.distanceM / 1000).toFixed(1)}km`
                      : `${p.distanceM}m`
                    : "";
                const summary = [
                  p.name,
                  p.rating,
                  p.cost,
                  dist,
                  p.openTime ? `营业 ${p.openTime}` : "",
                  p.address,
                ]
                  .filter(Boolean)
                  .join("｜");
                apiFacts.push({
                  key: `live_local_top_${idx + 1}`,
                  label: `${targetTopic} Top${idx + 1}`,
                  value: summary.slice(0, 140),
                  source: "live_api",
                });
                if (p.photoUrl) {
                  amapMerchantImages.push({
                    id: `amap-photo-${p.id}`,
                    title: p.name,
                    imageUrl: p.photoUrl,
                    sourceLabel: res.providerLabel,
                    caption: [p.rating, p.cost, dist].filter(Boolean).join(" · "),
                  });
                }
              });

              traces.push({
                kind: "places",
                provider: res.provider,
                providerLabel: res.providerLabel,
                query: targetTopic,
                latencyMs: Date.now() - poiStart,
                summary: `命中 ${topPlaces.length} 家真实在营门店（如 ${topPlaces[0].name}）`,
                ok: true,
              });

              // Optional soft enrichment: ask web_search ONLY for signature dishes/highlights
              // of these exact AMap shops so we never invent non-existent venues
              if (params.provider === "ark" && hasArkKey) {
                const enrichStart = Date.now();
                const shopNames = topPlaces.map((p) => p.name).join("、");
                try {
                  const ws = await callArkResponsesWebSearch({
                    input: `针对${locationStr}这${topPlaces.length}家真实门店「${shopNames}」，每家仅用1句话补充招牌菜与真实点评口碑亮点（严禁替换或新增其他店名），160字内。`,
                    systemInstructions:
                      "你是美食点评补全员。仅针对用户给出的真实店名查询招牌菜与口碑亮点，禁止编造新店名。",
                    apiKey: params.apiKey,
                    baseUrl: params.baseUrl,
                    maxOutputTokens: 240,
                    timeoutMs: 6500,
                    fetchImpl: params.fetchImpl,
                  });
                  if (ws.text.trim()) {
                    const compact = ws.text.replace(/\s+/g, " ").trim().slice(0, 420);
                    sections.push(
                      `- 【招牌菜与口碑补全 · 火山方舟联网检索】针对高德锁定门店补充：${compact}`,
                    );
                    traces.push({
                      kind: "places",
                      provider: "ark_web_search",
                      providerLabel: "火山方舟点评招牌菜补全",
                      query: shopNames.slice(0, 32),
                      latencyMs: Date.now() - enrichStart,
                      summary: compact.slice(0, 64),
                      ok: true,
                    });
                  }
                } catch {
                  // Non-blocking: AMap already locked complete verified venues!
                }
              }
            }
          } catch (err) {
            console.warn(
              `[AUI][fact-anchor] AMap/commercial POI failed for "${targetTopic}", falling back to web_search: ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          }
        }

        // Fallback (or primary when no AMap key / overseas): Volcano Ark native web_search
        if (!lockedByCommercialPoi && params.provider === "ark" && hasArkKey) {
          const wsStart = Date.now();
          try {
            const ws = await callArkResponsesWebSearch({
              input: `${targetTopic}评分最高Top4，每行1家严格按「1. 店名｜评分｜人均｜招牌菜｜地址/营业提示」输出，220字内。`,
              systemInstructions:
                "你是本地生活与美食探店检索员。务必先用 web_search 查询点评/携程/高德真实口碑，直接按要求输出 4 行真实高分门店，严禁编造。",
              apiKey: params.apiKey,
              baseUrl: params.baseUrl,
              maxOutputTokens: 340,
              timeoutMs: 11_000,
              fetchImpl: params.fetchImpl,
            });
            if (ws.text.trim()) {
              const rawLines = ws.text
                .split(/\r?\n|(?=\s*\d+[.、]\s+)/)
                .map((l) => l.replace(/\*\*/g, "").trim())
                .filter((l) => /^\d+[.、]/.test(l))
                .slice(0, 4);
              const compact = ws.text.replace(/\s+/g, " ").trim().slice(0, 680);
              sections.push(
                `- 【真实探店榜单 · 火山方舟联网检索】检索「${targetTopic}」（基准 ${today.displayZh}）：${compact}`,
              );
              if (rawLines.length >= 2) {
                rawLines.forEach((line, idx) => {
                  const cleanLine = line.replace(/^\d+[.、]\s*/, "").trim();
                  apiFacts.push({
                    key: `live_local_top_${idx + 1}`,
                    label: `${targetTopic} Top${idx + 1}`,
                    value: cleanLine.slice(0, 120),
                    source: "live_api",
                  });
                });
              } else {
                apiFacts.push({
                  key: "live_local_ranking",
                  label: `${targetTopic}实测口碑榜`,
                  value: compact.slice(0, 180),
                  source: "live_api",
                });
              }
              traces.push({
                kind: "places",
                provider: "ark_web_search",
                providerLabel: "火山方舟联网探店榜单",
                query: targetTopic,
                latencyMs: Date.now() - wsStart,
                summary: (rawLines[0] || compact).slice(0, 64),
                ok: true,
              });
            }
          } catch (err) {
            console.warn(
              `[AUI][fact-anchor] Ark local ranking web_search failed for "${targetTopic}": ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          }
        }
      })();
    }

    if (needsWeather && targetCities.length > 0) {
      targetCities.forEach((targetCity, cityIdx) => {
        const suffix = cityIdx === 0 ? "" : `_${cityIdx}`;
        factApiTasks.push(
          (async () => {
            const s = Date.now();
            try {
              const w = await fetchLiveWeather({
                city: targetCity,
                credentials: params.credentials,
                fetchImpl: params.fetchImpl,
              });
              fetchedWeatherCities.add(targetCity);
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
                  key: `live_weather_temp${suffix}`,
                  label: `${w.resolvedName}实测气温`,
                  value: `${w.tempC}°C（体感 ${w.feelsLikeC}°C）`,
                  unit: "°C",
                  source: "live_api",
                },
                {
                  key: `live_weather_condition${suffix}`,
                  label: `${w.resolvedName}实况与降水`,
                  value: `${w.condition}，降水概率 ${w.precipProbPct}%`,
                  source: "live_api",
                },
                {
                  key: `live_umbrella_advice${suffix}`,
                  label:
                    targetCities.length > 1
                      ? `${w.resolvedName}带伞判定`
                      : "带伞判定",
                  value: w.rainWarning ? "建议带伞" : "无需带伞",
                  source: "live_api",
                },
              );
              traces.push({
                kind: "weather",
                provider: w.provider,
                providerLabel: w.providerLabel,
                query: targetCity,
                latencyMs: Date.now() - s,
                summary: `${w.resolvedName} ${w.tempC}°C ${w.condition}（降水 ${w.precipProbPct}%）`,
                ok: true,
              });
            } catch (err) {
              console.warn(
                `[AUI][fact-anchor] direct weather API failed for "${targetCity}" (${Date.now() - s}ms): ${
                  err instanceof Error ? err.message : String(err)
                }`,
              );
            }
          })(),
        );
      });
    }

    if (needsPlaces && city) {
      factApiTasks.push(
        (async () => {
          const s = Date.now();
          try {
            const res = await fetchLivePlaces({
              query: placesKeyword,
              city,
              district: placeCue.district ?? undefined,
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
                    }${p.cost ? `, ${p.cost}` : ""}${p.openTime ? `, 营业${p.openTime}` : ""})`,
                )
                .join("；");
              for (const p of res.places.slice(0, 4)) {
                if (p.photoUrl) {
                  amapMerchantImages.push({
                    id: `amap-photo-${p.id}`,
                    title: p.name,
                    imageUrl: p.photoUrl,
                    sourceLabel: res.providerLabel,
                    caption: [p.rating, p.cost].filter(Boolean).join(" · "),
                  });
                }
              }
              sections.push(
                `- 【真实地点/商户 · ${res.providerLabel}】关键词「${city} ${
                  placeCue.district ? `${placeCue.district} ` : ""
                }${placesKeyword}」返回 ${res.places.length} 条真实结果：${listStr}`,
              );
              apiFacts.push({
                key: "live_places_top",
                label: `${city}${placeCue.district ?? ""}${placesKeyword}实测点位`,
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
                query: `${city} ${placeCue.district ?? ""} ${placesKeyword}`.replace(/\s+/g, " ").trim(),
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

    // Mainland-China-reachable weather fallback: if direct Open-Meteo/AMap timed out or was blocked
    // for ANY detected city, use Volcano Ark's Beijing native web_search so no city's weather is ever missing!
    const missingWeatherCities = needsWeather
      ? targetCities.filter((c) => !fetchedWeatherCities.has(c))
      : [];
    if (
      missingWeatherCities.length > 0 &&
      params.provider === "ark" &&
      (params.apiKey || process.env.ARK_API_KEY)
    ) {
      const wsStart = Date.now();
      const cityLabel = missingWeatherCities.join("、");
      try {
        const ws = await callArkResponsesWebSearch({
          input: `今天是 ${today.displayZh}。请联网分别查询「${cityLabel}」今日和未来3天的真实天气预报（每座城市分别给出当前气温、最高/最低气温、天气现象、降水概率、是否需要带伞与穿衣建议），每城 100 字以内简洁条列给出具体数字。`,
          systemInstructions:
            "你是精准的气象事实查询助手。请务必先联网检索中央气象台或中国天气网最新天气预报，为每座目标城市分别输出明确气温区间、天气现象、降水概率与穿衣带伞建议。",
          apiKey: params.apiKey,
          baseUrl: params.baseUrl,
          maxOutputTokens: Math.min(520, 260 * missingWeatherCities.length),
          timeoutMs: 8500,
          fetchImpl: params.fetchImpl,
        });
        if (ws.text.trim()) {
          for (const mc of missingWeatherCities) fetchedWeatherCities.add(mc);
          const compact = ws.text
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, Math.min(520, 260 * missingWeatherCities.length));
          sections.push(
            `- 【实时气象 · 火山方舟联网气象兜底】城市=${cityLabel}（检索基准 ${today.displayZh}）：${compact}`,
          );
          apiFacts.push({
            key: "live_weather_web",
            label: `${cityLabel}实时天气预报`,
            value: compact.slice(0, 140),
            source: "live_api",
          });
          traces.push({
            kind: "weather",
            provider: "ark_web_search",
            providerLabel: "火山方舟联网气象兜底",
            query: cityLabel,
            latencyMs: Date.now() - wsStart,
            summary: compact.slice(0, 64),
            ok: true,
          });
        }
      } catch (err) {
        console.warn(
          `[AUI][fact-anchor] Ark web_search weather fallback failed for "${cityLabel}": ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    // Reap Lane C (local dining/venue ranking web search started at t=0) before Anchor LLM
    if (localRankingLanePromise) {
      let rankTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          localRankingLanePromise,
          new Promise<void>((resolve) => {
            rankTimer = setTimeout(resolve, 11_200);
          }),
        ]);
      } finally {
        if (rankTimer !== undefined) clearTimeout(rankTimer);
      }
    }
  }

  const liveGroundingSnippet =
    sections.length > 0
      ? `\n\n【真实外部 API 实时返回数据（所有硬件平台必须严格共用以下实测数值，严禁编造冲突数字）】\n${sections.join(
          "\n",
        )}`
      : "";

  const firstLocalTop = apiFacts.find((f) => f.key === "live_local_top_1");
  let coreVerdict = firstLocalTop
    ? `实测口碑首推：${firstLocalTop.value.slice(0, 36)}`
    : `基于 ${today.displayZh} 的共享事实基线，所有硬件端统一采用一致核心参数与结论。`;
  let modelFacts: CanonicalFact[] = [];

  if (params.provider === "ark" && params.baseUrl) {
    try {
      const anchorRes = await callArkStructured({
        schemaName: "aui_shared_fact_anchor",
        zodSchema: AnchorLlmSchema,
        preferJsonObject: true,
        compactSchemaHint: `{
  "coreVerdict": "28字内统一核心结论（跨5硬件严格保持一致）",
  "canonicalFacts": [
    {"key": "snake_key", "label": "指标名", "value": "精确数值或明确判定", "unit": "可选单位"}
  ]
}`,
        prompt: {
          system: `你是 AUI 跨硬件「权威事实锚点校验器」。极速锁定本任务的统一事实基线（日期、核心结论、4~8 条关键实测数据/地点/口径），确保 5 个硬件端数值与事实 100% 一致。
- 若提供实时 API 实测值（包括多城市天气对比或探店口碑榜 Top 3~4 门店），必须全部原样沿用，把每家上榜门店的店名、评分、人均、招牌菜与地址/营业提示逐条写入 \`canonicalFacts\`，严禁遗漏或编造冲突店名；
- 当前真实日期为 **${today.displayZh}**，严禁输出 2024/2025 过时年份。`,
          user: `当前日期：${today.displayZh}\n用户需求：${prompt}${liveGroundingSnippet}\n请直接输出紧凑合法的 JSON 权威事实基线。`,
        },
        config: {
          model: params.model || "deepseek-v4-1-flash-261214",
          thinkingMode: "disabled",
          temperature: 0.1,
        },
        maxTokens: 600,
        timeoutMs: 12_000,
        baseUrl: params.baseUrl,
        apiKey: params.apiKey,
        fetchImpl: params.fetchImpl,
      });
      coreVerdict = anchorRes.data.coreVerdict;
      modelFacts = anchorRes.data.canonicalFacts.map((f) => ({
        ...f,
        source: "model_anchor" as const,
      }));
    } catch (err) {
      console.warn(
        `[AUI][fact-anchor] Anchor LLM fallback to API facts: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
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

  // Prefer official AMap merchant photos ahead of generic Baidu fallback photos
  const mergedImages: WebImageResult[] = [];
  const seenImgUrls = new Set<string>();
  for (const img of [...amapMerchantImages, ...webImages]) {
    const key = img.imageUrl.trim().toLowerCase();
    if (!key || seenImgUrls.has(key)) continue;
    seenImgUrls.add(key);
    mergedImages.push(img);
    if (mergedImages.length >= 4) break;
  }

  return {
    asOfDate: today.displayZh,
    isoDate: today.isoDate,
    prompt,
    coreVerdict,
    canonicalFacts,
    liveGroundingSnippet,
    liveDataSources: traces,
    webImages: mergedImages,
    generatedAt: new Date().toISOString(),
    latencyMs: Math.max(1, Date.now() - startedAt),
    provider: params.provider,
  };
}
