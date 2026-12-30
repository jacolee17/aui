import { haversineKm } from "@/lib/runtime/map-projection";
import {
  downsamplePolyline,
  gcj02ToWgs84,
  wgs84ToGcj02,
} from "./geo-coords";
import type {
  ConnectorCredentials,
  LiveFxResponse,
  LivePlaceResult,
  LivePlacesResponse,
  LiveRouteResponse,
  LiveWeatherDay,
  LiveWeatherResponse,
  RouteTravelMode,
} from "./types";

import { TtlDedupeCache } from "./ttl-cache";
import {
  DISTRICT_GEO_COORDS,
  normalizeCommonTradToSimp,
} from "./city-detect";
import { callArkResponsesWebSearch } from "@/lib/llm/ark-client";

const USER_AGENT = "AUI-Studio/0.3 (+https://github.com/jacolee17/aui)";
const weatherCache = new TtlDedupeCache<LiveWeatherResponse>(5 * 60 * 1000, 128);
const placesCache = new TtlDedupeCache<LivePlacesResponse>(10 * 60 * 1000, 256);
const geocodeCache = new TtlDedupeCache<{ lat: number; lng: number }>(
  24 * 60 * 60 * 1000,
  256,
);
const fxCache = new TtlDedupeCache<LiveFxResponse>(15 * 60 * 1000, 32);

interface CityPreset {
  name: string;
  lat: number;
  lng: number;
  amapCity?: string;
}

const CITY_GEO_ALIASES: Record<string, CityPreset> = {
  台北: { name: "台北", lat: 25.033, lng: 121.565 },
  臺北: { name: "台北", lat: 25.033, lng: 121.565 },
  taipei: { name: "台北", lat: 25.033, lng: 121.565 },
  大理: { name: "大理", lat: 25.691, lng: 100.163, amapCity: "532901" },
  dali: { name: "大理", lat: 25.691, lng: 100.163, amapCity: "532901" },
  东京: { name: "东京", lat: 35.676, lng: 139.65 },
  tokyo: { name: "东京", lat: 35.676, lng: 139.65 },
  北京: { name: "北京", lat: 39.904, lng: 116.407, amapCity: "110000" },
  beijing: { name: "北京", lat: 39.904, lng: 116.407, amapCity: "110000" },
  上海: { name: "上海", lat: 31.23, lng: 121.474, amapCity: "310000" },
  shanghai: { name: "上海", lat: 31.23, lng: 121.474, amapCity: "310000" },
  深圳: { name: "深圳", lat: 22.543, lng: 114.058, amapCity: "440300" },
  广州: { name: "广州", lat: 23.129, lng: 113.264, amapCity: "440100" },
  杭州: { name: "杭州", lat: 30.274, lng: 120.155, amapCity: "330100" },
  成都: { name: "成都", lat: 30.573, lng: 104.067, amapCity: "510100" },
  重庆: { name: "重庆", lat: 29.563, lng: 106.552, amapCity: "500000" },
  chongqing: { name: "重庆", lat: 29.563, lng: 106.552, amapCity: "500000" },
  西安: { name: "西安", lat: 34.342, lng: 108.94, amapCity: "610100" },
  xian: { name: "西安", lat: 34.342, lng: 108.94, amapCity: "610100" },
  香港: { name: "香港", lat: 22.319, lng: 114.169 },
  京都: { name: "京都", lat: 35.012, lng: 135.768 },
  大阪: { name: "大阪", lat: 34.694, lng: 135.502 },
  首尔: { name: "首尔", lat: 37.566, lng: 126.978 },
  新加坡: { name: "新加坡", lat: 1.352, lng: 103.82 },
  丽江: { name: "丽江", lat: 26.872, lng: 100.233, amapCity: "530700" },
  lijiang: { name: "丽江", lat: 26.872, lng: 100.233, amapCity: "530700" },
  三亚: { name: "三亚", lat: 18.253, lng: 109.512, amapCity: "460200" },
  sanya: { name: "三亚", lat: 18.253, lng: 109.512, amapCity: "460200" },
  厦门: { name: "厦门", lat: 24.479, lng: 118.089, amapCity: "350200" },
  xiamen: { name: "厦门", lat: 24.479, lng: 118.089, amapCity: "350200" },
  福州: { name: "福州", lat: 26.074, lng: 119.296, amapCity: "350100" },
  青岛: { name: "青岛", lat: 36.067, lng: 120.383, amapCity: "370200" },
  苏州: { name: "苏州", lat: 31.299, lng: 120.585, amapCity: "320500" },
  南京: { name: "南京", lat: 32.06, lng: 118.797, amapCity: "320100" },
  武汉: { name: "武汉", lat: 30.593, lng: 114.305, amapCity: "420100" },
  长沙: { name: "长沙", lat: 28.228, lng: 112.939, amapCity: "430100" },
  天津: { name: "天津", lat: 39.084, lng: 117.201, amapCity: "120000" },
  昆明: { name: "昆明", lat: 25.039, lng: 102.718, amapCity: "530100" },
  kunming: { name: "昆明", lat: 25.039, lng: 102.718, amapCity: "530100" },
  拉萨: { name: "拉萨", lat: 29.652, lng: 91.172, amapCity: "540100" },
  lhasa: { name: "拉萨", lat: 29.652, lng: 91.172, amapCity: "540100" },
  桂林: { name: "桂林", lat: 25.274, lng: 110.299, amapCity: "450300" },
  海口: { name: "海口", lat: 20.044, lng: 110.199, amapCity: "460100" },
  珠海: { name: "珠海", lat: 22.271, lng: 113.577, amapCity: "440400" },
  宁波: { name: "宁波", lat: 29.868, lng: 121.544, amapCity: "330200" },
  无锡: { name: "无锡", lat: 31.491, lng: 120.312, amapCity: "320200" },
  济南: { name: "济南", lat: 36.651, lng: 117.12, amapCity: "370100" },
  郑州: { name: "郑州", lat: 34.747, lng: 113.625, amapCity: "410100" },
  沈阳: { name: "沈阳", lat: 41.806, lng: 123.431, amapCity: "210100" },
  大连: { name: "大连", lat: 38.914, lng: 121.615, amapCity: "210200" },
  哈尔滨: { name: "哈尔滨", lat: 45.803, lng: 126.535, amapCity: "230100" },
  合肥: { name: "合肥", lat: 31.821, lng: 117.227, amapCity: "340100" },
  南昌: { name: "南昌", lat: 28.682, lng: 115.858, amapCity: "360100" },
  澳门: { name: "澳门", lat: 22.199, lng: 113.544 },
  hangzhou: { name: "杭州", lat: 30.274, lng: 120.155, amapCity: "330100" },
  chengdu: { name: "成都", lat: 30.573, lng: 104.067, amapCity: "510100" },
  shenzhen: { name: "深圳", lat: 22.543, lng: 114.058, amapCity: "440300" },
  guangzhou: { name: "广州", lat: 23.129, lng: 113.264, amapCity: "440100" },
};

function parseFiniteNumber(raw: unknown, fallback: number): number {
  if (raw === null || raw === undefined || raw === "") return fallback;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isBlockedHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (isPrivateOrReservedIpv4(host)) return true;

  // IPv6 loopback, unspecified, ULA (fc00::/7), link-local (fe80::/10), IPv4-mapped (::ffff:*)
  if (host.includes(":")) {
    if (host === "::" || host === "::1" || host === "0:0:0:0:0:0:0:1" || host === "0:0:0:0:0:0:0:0") {
      return true;
    }
    if (/^(fc|fd|fe[89ab])[0-9a-f]{0,2}:/i.test(host)) {
      return true;
    }
    const v4MappedDotted = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (v4MappedDotted && isPrivateOrReservedIpv4(v4MappedDotted[1])) {
      return true;
    }
    const v4MappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (v4MappedHex) {
      const hi = parseInt(v4MappedHex[1], 16);
      const lo = parseInt(v4MappedHex[2], 16);
      const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      if (isPrivateOrReservedIpv4(dotted)) return true;
    }
  }
  return false;
}

/**
 * Validates that a user/env supplied enterprise proxy URL is a public HTTPS endpoint
 * (blocks non-HTTPS schemes, loopback, RFC1918/CGNAT IPv4, link-local/ULA/mapped IPv6, and local domains).
 */
export function sanitizeProxyUrl(
  raw: string | null | undefined,
): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return undefined;
    if (parsed.username || parsed.password) return undefined;
    if (isBlockedHostname(parsed.hostname)) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function resolveConnectorCredentials(
  overrides?: ConnectorCredentials,
): ConnectorCredentials {
  return {
    amapKey: overrides?.amapKey?.trim() || process.env.AMAP_WEB_KEY?.trim() || undefined,
    dianpingProxyUrl: sanitizeProxyUrl(
      overrides?.dianpingProxyUrl?.trim() ||
        process.env.DIANPING_PROXY_URL?.trim() ||
        undefined,
    ),
    dianpingApiKey:
      overrides?.dianpingApiKey?.trim() ||
      process.env.DIANPING_API_KEY?.trim() ||
      undefined,
  };
}

export function wmoCodeToZh(code: number): { label: string; isRainy: boolean } {
  if (code === 0) return { label: "晴朗", isRainy: false };
  if (code === 1) return { label: "大部晴朗", isRainy: false };
  if (code === 2) return { label: "局部多云", isRainy: false };
  if (code === 3) return { label: "阴天", isRainy: false };
  if (code === 45 || code === 48) return { label: "有雾", isRainy: false };
  if (code >= 51 && code <= 57) return { label: "毛毛雨", isRainy: true };
  if (code >= 61 && code <= 63) return { label: "小到中雨", isRainy: true };
  if (code >= 65 && code <= 67) return { label: "大雨/冻雨", isRainy: true };
  if (code >= 71 && code <= 77) return { label: "降雪", isRainy: true };
  if (code >= 80 && code <= 82) return { label: "阵雨", isRainy: true };
  if (code >= 95) return { label: "雷阵雨", isRainy: true };
  return { label: "多云", isRainy: false };
}

function buildClothingAdvice(tempC: number, windKmh: number, rainWarning: boolean): string {
  const windNote = windKmh >= 22 ? "风力较大建议防风外层" : "";
  const rainNote = rainWarning ? "外搭防泼水外套并备折伞" : "无需厚重雨具";
  if (tempC <= 8) {
    return `气温偏冷（${Math.round(tempC)}°C），建议羽绒服/厚大衣 + 保暖内搭，${windNote || rainNote}。`;
  }
  if (tempC <= 16) {
    return `体感微凉（${Math.round(tempC)}°C），建议长袖卫衣/针织衫 + 轻薄风衣洋葱式穿搭，${windNote || rainNote}。`;
  }
  if (tempC <= 24) {
    return `温度舒适（${Math.round(tempC)}°C），建议透气长袖或短袖叠穿薄开衫，${rainNote}。`;
  }
  return `气温偏热（${Math.round(tempC)}°C），建议轻薄速干短袖与防晒装备，${rainNote}。`;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 6000,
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
      throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveCityGeo(
  city: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CityPreset> {
  const cleaned = city.trim().replace(/[市省区县]$/, "").trim();
  if (!cleaned) {
    throw new Error(`未找到城市「${city}」的地理坐标`);
  }
  const alias =
    CITY_GEO_ALIASES[cleaned] ?? CITY_GEO_ALIASES[cleaned.toLowerCase()];
  if (alias) return alias;

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    cleaned,
  )}&count=1&language=zh&format=json`;
  const data = await fetchJsonWithTimeout<{
    results?: Array<{ name: string; latitude: number; longitude: number }>;
  }>(url, {}, 5000, fetchImpl);
  const first = data.results?.[0];
  if (!first) {
    throw new Error(`未找到城市「${city}」的地理坐标`);
  }
  return {
    name: first.name,
    lat: first.latitude,
    lng: first.longitude,
  };
}

function translateWttrDescToZh(desc: string): { label: string; isRainy: boolean } {
  const lower = desc.toLowerCase();
  if (/thunder|storm/.test(lower)) return { label: "雷阵雨", isRainy: true };
  if (/heavy rain|torrential/.test(lower)) return { label: "大雨", isRainy: true };
  if (/rain|drizzle|shower/.test(lower)) return { label: "小雨/阵雨", isRainy: true };
  if (/snow|sleet|blizzard/.test(lower)) return { label: "降雪", isRainy: true };
  if (/fog|mist|haze/.test(lower)) return { label: "有雾", isRainy: false };
  if (/overcast/.test(lower)) return { label: "阴天", isRainy: false };
  if (/partly cloudy|cloudy/.test(lower)) return { label: "多云", isRainy: false };
  if (/sunny|clear/.test(lower)) return { label: "晴朗", isRainy: false };
  return { label: desc.trim() || "多云", isRainy: false };
}

function parseArkWeatherResponse(args: {
  text: string;
  cityText: string;
  resolvedName: string;
  lat: number;
  lng: number;
}): LiveWeatherResponse | null {
  const raw = args.text.trim();
  if (!raw) return null;

  // Attempt strict JSON parse first
  const jsonStart = raw.indexOf("{");
  const jsonEnd = raw.lastIndexOf("}");
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const obj = JSON.parse(raw.slice(jsonStart, jsonEnd + 1)) as Record<string, unknown>;
      const tempC = parseFiniteNumber(obj.tempC, Number.NaN);
      if (Number.isFinite(tempC)) {
        const feelsLikeC = parseFiniteNumber(obj.feelsLikeC, tempC);
        const humidityPct = Math.max(0, Math.min(100, Math.round(parseFiniteNumber(obj.humidityPct, 60))));
        const windKmh = Math.max(0, parseFiniteNumber(obj.windKmh, 10));
        const condition =
          typeof obj.condition === "string" && obj.condition.trim()
            ? obj.condition.trim()
            : "多云";
        const isRainyCond = /雨|雪|雷/.test(condition);
        const precipProbPct = Math.max(
          0,
          Math.min(
            100,
            Math.round(parseFiniteNumber(obj.precipProbPct, isRainyCond ? 70 : 15)),
          ),
        );
        const rawDaily = Array.isArray(obj.daily)
          ? (obj.daily as Array<Record<string, unknown>>)
          : [];
        const daily: LiveWeatherDay[] = rawDaily
          .slice(0, 3)
          .map((d, idx) => {
            const dCond =
              typeof d.condition === "string" && d.condition.trim()
                ? d.condition.trim()
                : condition;
            const dRain = /雨|雪|雷/.test(dCond);
            const fallbackDate = new Date(Date.now() + idx * 86_400_000)
              .toISOString()
              .slice(0, 10);
            return {
              date: typeof d.date === "string" && d.date.trim() ? d.date.trim() : fallbackDate,
              minC: Math.round(parseFiniteNumber(d.minC, tempC - 4)),
              maxC: Math.round(parseFiniteNumber(d.maxC, tempC + 4)),
              condition: dCond,
              precipProbPct: Math.max(
                0,
                Math.min(100, Math.round(parseFiniteNumber(d.precipProbPct, dRain ? 70 : 15))),
              ),
            };
          });
        const todayPrecip = daily[0]?.precipProbPct ?? precipProbPct;
        const rainWarning = isRainyCond || todayPrecip >= 40;
        return {
          city: args.cityText,
          resolvedName: args.resolvedName,
          lat: args.lat,
          lng: args.lng,
          provider: "ark_web_search",
          providerLabel: "火山方舟联网气象（中央气象台）",
          tempC: Number(tempC.toFixed(1)),
          feelsLikeC: Number(feelsLikeC.toFixed(1)),
          humidityPct,
          windKmh: Number(windKmh.toFixed(1)),
          precipProbPct: todayPrecip,
          condition,
          rainWarning,
          umbrellaAdvice: rainWarning
            ? `实时预报「${condition}」（降水概率约 ${todayPrecip}%），外出建议带折叠伞或防风防雨外层。`
            : `实时预报「${condition}」（降水概率约 ${todayPrecip}%），一般无需带伞。`,
          clothingAdvice: buildClothingAdvice(feelsLikeC, windKmh, rainWarning),
          daily,
          observedAt: new Date().toISOString().slice(0, 16),
        };
      }
    } catch {
      // fall through to prose numeric extraction
    }
  }

  // Fallback prose numeric extraction (e.g. "7~20°C", "当前 16.9℃", "小雨")
  const rangeMatch = raw.match(/(-?\d{1,2}(?:\.\d)?)\s*[~～\-—至]\s*(-?\d{1,2}(?:\.\d)?)\s*[°℃]/);
  const singleTempMatch = raw.match(/(?:当前|实况|气温)[^\d-]{0,6}(-?\d{1,2}(?:\.\d)?)\s*[°℃]/);
  const minC = rangeMatch ? Number(rangeMatch[1]) : Number.NaN;
  const maxC = rangeMatch ? Number(rangeMatch[2]) : Number.NaN;
  const tempC = singleTempMatch
    ? Number(singleTempMatch[1])
    : Number.isFinite(minC) && Number.isFinite(maxC)
      ? Number(((minC + maxC) / 2).toFixed(1))
      : Number.NaN;
  if (!Number.isFinite(tempC)) return null;

  const condMatch = raw.match(/(雷阵雨|暴雨|大雨|中雨|小雨转多云|小雨|阵雨|毛毛雨|雨夹雪|降雪|多云转晴|晴转多云|局部多云|多云|阴天|阴|有雾|雾|晴朗|晴)/);
  const condition = condMatch?.[1] ?? "多云";
  const rainMatch = raw.match(/降水概率[^\d]{0,6}(\d{1,3})\s*%/);
  const isRainy = /雨|雪|雷/.test(condition);
  const precipProbPct = rainMatch
    ? Math.max(0, Math.min(100, Number(rainMatch[1])))
    : isRainy
      ? 70
      : 10;
  const rainWarning = isRainy || precipProbPct >= 40;
  const todayStr = new Date().toISOString().slice(0, 10);

  return {
    city: args.cityText,
    resolvedName: args.resolvedName,
    lat: args.lat,
    lng: args.lng,
    provider: "ark_web_search",
    providerLabel: "火山方舟联网气象（中央气象台）",
    tempC,
    feelsLikeC: tempC,
    humidityPct: 60,
    windKmh: 10,
    precipProbPct,
    condition,
    rainWarning,
    umbrellaAdvice: rainWarning
      ? `联网实况「${condition}」（降水约 ${precipProbPct}%），建议随身携带晴雨伞。`
      : `联网实况「${condition}」，降水风险低，一般无需带伞。`,
    clothingAdvice: buildClothingAdvice(tempC, 10, rainWarning),
    daily: [
      {
        date: todayStr,
        minC: Number.isFinite(minC) ? Math.round(minC) : Math.round(tempC - 4),
        maxC: Number.isFinite(maxC) ? Math.round(maxC) : Math.round(tempC + 4),
        condition,
        precipProbPct,
      },
    ],
    observedAt: new Date().toISOString().slice(0, 16),
  };
}

/**
 * Fetches live real-time weather & 3-day forecast.
 * Priority: AMap Weather (if amapKey set and mainland city) -> Open-Meteo (zero-key global)
 * -> wttr.in (zero-key backup) -> Volcano Ark Beijing web_search (China-guaranteed fallback when allowArkFallback is true).
 */
export async function fetchLiveWeather(
  params: {
    city: string;
    lat?: number;
    lng?: number;
    credentials?: ConnectorCredentials;
    arkApiKey?: string;
    arkBaseUrl?: string;
    allowArkFallback?: boolean;
    fetchImpl?: typeof fetch;
  },
): Promise<LiveWeatherResponse> {
  const creds = resolveConnectorCredentials(params.credentials);
  const cityText = params.city.trim() || "台北";
  const cacheKey = `${cityText.toLowerCase()}|${params.lat ?? ""}|${params.lng ?? ""}|${creds.amapKey ? "amap" : "om"}`;
  return weatherCache.getOrCompute(
    cacheKey,
    () => fetchLiveWeatherUncached(params, creds, cityText),
    { bypass: Boolean(params.fetchImpl) },
  );
}

async function fetchLiveWeatherUncached(
  params: {
    city: string;
    lat?: number;
    lng?: number;
    credentials?: ConnectorCredentials;
    arkApiKey?: string;
    arkBaseUrl?: string;
    allowArkFallback?: boolean;
    fetchImpl?: typeof fetch;
  },
  creds: ConnectorCredentials,
  cityText: string,
): Promise<LiveWeatherResponse> {
  const fetchImpl = params.fetchImpl ?? fetch;

  let lat = params.lat;
  let lng = params.lng;
  let resolvedName = cityText;
  let amapCity: string | undefined;

  if (lat === undefined || lng === undefined) {
    const preset = await resolveCityGeo(cityText, fetchImpl);
    lat = preset.lat;
    lng = preset.lng;
    resolvedName = preset.name;
    amapCity = preset.amapCity;
  }

  // Optional Tier 1: AMap Weather when key is explicitly configured for a mainland China city
  if (creds.amapKey && amapCity) {
    try {
      const amapLiveUrl = `https://restapi.amap.com/v3/weather/weatherInfo?key=${encodeURIComponent(
        creds.amapKey,
      )}&city=${encodeURIComponent(amapCity)}&extensions=base`;
      const amapForecastUrl = `https://restapi.amap.com/v3/weather/weatherInfo?key=${encodeURIComponent(
        creds.amapKey,
      )}&city=${encodeURIComponent(amapCity)}&extensions=all`;

      const [liveData, forecastData] = await Promise.all([
        fetchJsonWithTimeout<{
          status: string;
          lives?: Array<{
            city: string;
            weather: string;
            temperature: string;
            humidity: string;
            windpower: string;
            reporttime: string;
          }>;
        }>(amapLiveUrl, {}, 4000, fetchImpl),
        fetchJsonWithTimeout<{
          status: string;
          forecasts?: Array<{
            casts?: Array<{
              date: string;
              dayweather: string;
              daytemp: string;
              nighttemp: string;
            }>;
          }>;
        }>(amapForecastUrl, {}, 4000, fetchImpl),
      ]);

      const live = liveData.status === "1" ? liveData.lives?.[0] : undefined;
      if (live) {
        const tempC = parseFiniteNumber(live.temperature, 20);
        const humidityPct = parseFiniteNumber(live.humidity, 60);
        const rainWarning = /雨|雪|雷/.test(live.weather);
        const precipProbPct = rainWarning ? 75 : /阴|多云/.test(live.weather) ? 25 : 10;
        const casts = forecastData.forecasts?.[0]?.casts ?? [];
        const daily: LiveWeatherDay[] = casts.slice(0, 3).map((c) => ({
          date: c.date,
          minC: parseFiniteNumber(c.nighttemp, tempC - 4),
          maxC: parseFiniteNumber(c.daytemp, tempC + 4),
          condition: c.dayweather,
          precipProbPct: /雨|雪|雷/.test(c.dayweather) ? 70 : 15,
        }));
        return {
          city: cityText,
          resolvedName: live.city || resolvedName,
          lat,
          lng,
          provider: "amap",
          providerLabel: "高德实况天气 API",
          tempC,
          feelsLikeC: tempC,
          humidityPct,
          windKmh: 12,
          precipProbPct,
          condition: live.weather,
          rainWarning,
          umbrellaAdvice: rainWarning
            ? `高德实况「${live.weather}」，外出建议随身携带晴雨伞。`
            : `高德实况「${live.weather}」，降水风险低，可轻装出行。`,
          clothingAdvice: buildClothingAdvice(tempC, 12, rainWarning),
          daily,
          observedAt: live.reporttime || new Date().toISOString(),
        };
      }
    } catch {
      // Gracefully fall back to Open-Meteo
    }
  }

  // Tier 2: Zero-Key Global Standard (Open-Meteo)
  const meteoUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
    `&forecast_days=3&timezone=auto`;

  let lastError: unknown;
  try {
    const meteo = await fetchJsonWithTimeout<{
      current: {
        time: string;
        temperature_2m: number;
        apparent_temperature: number;
        relative_humidity_2m: number;
        wind_speed_10m: number;
        weather_code: number;
      };
      daily: {
        time: string[];
        weather_code: number[];
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        precipitation_probability_max: number[];
      };
    }>(meteoUrl, {}, 3800, fetchImpl);

    const cur = meteo.current;
    const wmo = wmoCodeToZh(cur.weather_code);
    const daily: LiveWeatherDay[] = (meteo.daily?.time ?? []).slice(0, 3).map((d, i) => ({
      date: d,
      minC: Math.round(meteo.daily.temperature_2m_min[i] ?? cur.temperature_2m - 3),
      maxC: Math.round(meteo.daily.temperature_2m_max[i] ?? cur.temperature_2m + 3),
      condition: wmoCodeToZh(meteo.daily.weather_code[i] ?? cur.weather_code).label,
      precipProbPct: Math.round(meteo.daily.precipitation_probability_max[i] ?? 0),
    }));

    const todayPrecip = daily[0]?.precipProbPct ?? (wmo.isRainy ? 70 : 10);
    const rainWarning = wmo.isRainy || todayPrecip >= 40;

    return {
      city: cityText,
      resolvedName,
      lat,
      lng,
      provider: "open_meteo",
      providerLabel: "Open-Meteo 实时气象 API",
      tempC: Number(cur.temperature_2m.toFixed(1)),
      feelsLikeC: Number(cur.apparent_temperature.toFixed(1)),
      humidityPct: Math.round(cur.relative_humidity_2m),
      windKmh: Number(cur.wind_speed_10m.toFixed(1)),
      precipProbPct: todayPrecip,
      condition: wmo.label,
      rainWarning,
      umbrellaAdvice: rainWarning
        ? `今日降水概率约 ${todayPrecip}%（${wmo.label}），强烈建议携带折伞或防风防水外层。`
        : `当前「${wmo.label}」，降水概率仅 ${todayPrecip}%，一般无需带伞。`,
      clothingAdvice: buildClothingAdvice(cur.apparent_temperature, cur.wind_speed_10m, rainWarning),
      daily,
      observedAt: cur.time || new Date().toISOString(),
    };
  } catch (err) {
    lastError = err;
  }

  // Tier 2.5: Zero-key wttr.in fallback when Open-Meteo is unreachable/timed out
  if (!params.fetchImpl) {
    try {
      const wttrUrl = `https://wttr.in/${lat.toFixed(3)},${lng.toFixed(3)}?format=j1`;
      const wttr = await fetchJsonWithTimeout<{
        current_condition?: Array<{
          temp_C?: string;
          FeelsLikeC?: string;
          humidity?: string;
          windspeedKmph?: string;
          localObsDateTime?: string;
          weatherDesc?: Array<{ value?: string }>;
        }>;
        weather?: Array<{
          date?: string;
          mintempC?: string;
          maxtempC?: string;
          hourly?: Array<{
            chanceofrain?: string;
            weatherDesc?: Array<{ value?: string }>;
          }>;
        }>;
      }>(wttrUrl, {}, 3200, fetchImpl);

      const cur = wttr.current_condition?.[0];
      if (cur) {
        const tempC = parseFiniteNumber(cur.temp_C, Number.NaN);
        if (Number.isFinite(tempC)) {
          const feelsLikeC = parseFiniteNumber(cur.FeelsLikeC, tempC);
          const humidityPct = Math.round(parseFiniteNumber(cur.humidity, 60));
          const windKmh = parseFiniteNumber(cur.windspeedKmph, 10);
          const descZh = translateWttrDescToZh(cur.weatherDesc?.[0]?.value ?? "");
          const daily: LiveWeatherDay[] = (wttr.weather ?? []).slice(0, 3).map((d) => {
            const hourly = d.hourly ?? [];
            const maxRain = hourly.reduce(
              (mx, h) => Math.max(mx, parseFiniteNumber(h.chanceofrain, 0)),
              0,
            );
            const middayDesc = translateWttrDescToZh(
              hourly[Math.floor(hourly.length / 2)]?.weatherDesc?.[0]?.value ?? "",
            );
            return {
              date: d.date || new Date().toISOString().slice(0, 10),
              minC: Math.round(parseFiniteNumber(d.mintempC, tempC - 4)),
              maxC: Math.round(parseFiniteNumber(d.maxtempC, tempC + 4)),
              condition: middayDesc.label,
              precipProbPct: Math.round(maxRain),
            };
          });
          const todayPrecip = daily[0]?.precipProbPct ?? (descZh.isRainy ? 70 : 10);
          const rainWarning = descZh.isRainy || todayPrecip >= 40;
          return {
            city: cityText,
            resolvedName,
            lat,
            lng,
            provider: "wttr",
            providerLabel: "wttr.in 实时气象备源",
            tempC: Number(tempC.toFixed(1)),
            feelsLikeC: Number(feelsLikeC.toFixed(1)),
            humidityPct,
            windKmh: Number(windKmh.toFixed(1)),
            precipProbPct: todayPrecip,
            condition: descZh.label,
            rainWarning,
            umbrellaAdvice: rainWarning
              ? `今日降水概率约 ${todayPrecip}%（${descZh.label}），建议携带折伞。`
              : `当前「${descZh.label}」，降水概率仅 ${todayPrecip}%，一般无需带伞。`,
            clothingAdvice: buildClothingAdvice(feelsLikeC, windKmh, rainWarning),
            daily,
            observedAt: cur.localObsDateTime || new Date().toISOString().slice(0, 16),
          };
        }
      }
    } catch (err) {
      lastError = err;
    }
  }

  // Tier 3: Mainland-China-guaranteed fallback via Volcano Ark Beijing native web_search
  const effectiveArkKey = params.arkApiKey?.trim() || process.env.ARK_API_KEY?.trim();
  if (params.allowArkFallback && effectiveArkKey) {
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const ws = await callArkResponsesWebSearch({
        input: `今天是 ${todayIso}。请联网查询「${resolvedName}」当前实时气温和未来3天天气预报，并仅返回一个合法 JSON（不要 Markdown 包裹）：{"tempC":数字,"feelsLikeC":数字,"humidityPct":数字,"windKmh":数字,"precipProbPct":数字,"condition":"简体中文天气","daily":[{"date":"YYYY-MM-DD","minC":数字,"maxC":数字,"condition":"简体中文天气","precipProbPct":数字}]}`,
        systemInstructions:
          "你是气象数据提取接口。必须先用 web_search 查询中央气象台或中国天气网最新预报，只返回紧凑合法的 JSON 对象。",
        apiKey: effectiveArkKey,
        baseUrl: params.arkBaseUrl,
        maxOutputTokens: 320,
        timeoutMs: 8500,
        fetchImpl: params.fetchImpl,
      });
      const parsed = parseArkWeatherResponse({
        text: ws.text,
        cityText,
        resolvedName,
        lat,
        lng,
      });
      if (parsed) return parsed;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`实时天气查询失败（${resolvedName}）`);
}

/**
 * Resolves a WGS-84 anchor coordinate for AMap `place/around`:
 * 1. Explicit caller lat/lng.
 * 2. Built-in 0ms DISTRICT_GEO_COORDS lookup (70+ popular commercial districts).
 * 3. Cached AMap v3/geocode/geo fallback for unlisted districts/landmarks.
 */
async function resolveAmapDistrictAnchor(params: {
  city?: string;
  district?: string;
  lat?: number;
  lng?: number;
  amapKey?: string;
  fetchImpl: typeof fetch;
}): Promise<{ lat: number; lng: number } | null> {
  if (params.lat !== undefined && params.lng !== undefined) {
    return { lat: params.lat, lng: params.lng };
  }
  const district = params.district
    ? normalizeCommonTradToSimp(params.district).trim()
    : "";
  if (!district) return null;

  const builtIn = DISTRICT_GEO_COORDS[district];
  if (builtIn) return builtIn;

  if (!params.amapKey) return null;
  const city = params.city ? normalizeCommonTradToSimp(params.city).trim() : "";
  const geoKey = `${city}|${district}`.toLowerCase();
  try {
    return await geocodeCache.getOrCompute(
      geoKey,
      async () => {
        const address = city && !district.includes(city) ? `${city}${district}` : district;
        const geoUrl =
          `https://restapi.amap.com/v3/geocode/geo?key=${encodeURIComponent(params.amapKey!)}` +
          `&address=${encodeURIComponent(address)}` +
          (city ? `&city=${encodeURIComponent(city)}` : "");
        const data = await fetchJsonWithTimeout<{
          status: string;
          geocodes?: Array<{ location?: string }>;
        }>(geoUrl, {}, 3500, params.fetchImpl);
        const loc = data.status === "1" ? data.geocodes?.[0]?.location : undefined;
        if (!loc) throw new Error("geocode empty");
        const [lngStr, latStr] = loc.split(",");
        const gcjLat = Number(latStr);
        const gcjLng = Number(lngStr);
        if (!Number.isFinite(gcjLat) || !Number.isFinite(gcjLng)) {
          throw new Error("geocode invalid coords");
        }
        return gcj02ToWgs84(gcjLat, gcjLng);
      },
      { bypass: Boolean(params.fetchImpl !== fetch) },
    );
  } catch {
    return null;
  }
}

function firstNonEmptyString(val: unknown): string | undefined {
  const raw = Array.isArray(val) ? val[0] : val;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "[]") return undefined;
  return trimmed;
}

function normalizeHttpsPhotoUrl(raw: unknown): string | undefined {
  const s = firstNonEmptyString(raw);
  if (!s) return undefined;
  const upgraded = s.replace(/^http:\/\//i, "https://");
  return /^https:\/\//i.test(upgraded) ? upgraded : undefined;
}

/**
 * Searches real nearby or city POIs / shops / cafes / restaurants / landmarks.
 * Tier 1: Dianping/Meituan enterprise proxy (if DIANPING_PROXY_URL set)
 * Tier 2A: AMap POI 2.0 v5 (`place/around` with district anchor or `place/text`, `show_fields=business,photos`)
 * Tier 2B: AMap POI v3 graceful fallback (`extensions=all`)
 * Tier 3: Zero-key OpenStreetMap Nominatim real POI search
 */
export async function fetchLivePlaces(params: {
  query: string;
  city?: string;
  district?: string;
  lat?: number;
  lng?: number;
  radiusM?: number;
  limit?: number;
  credentials?: ConnectorCredentials;
  fetchImpl?: typeof fetch;
}): Promise<LivePlacesResponse> {
  const creds = resolveConnectorCredentials(params.credentials);
  const query = normalizeCommonTradToSimp(params.query.trim());
  const district = params.district
    ? normalizeCommonTradToSimp(params.district.trim())
    : undefined;
  const limit = Math.min(8, Math.max(1, params.limit ?? 5));
  if (!query) {
    return {
      query: "",
      city: params.city,
      provider: "osm",
      providerLabel: "OpenStreetMap POI",
      places: [],
      fetchedAt: new Date().toISOString(),
    };
  }
  const providerTag = creds.dianpingProxyUrl
    ? "dp"
    : creds.amapKey
      ? "amap"
      : "osm";
  const cacheKey = `${query.toLowerCase()}|${(params.city ?? "").toLowerCase()}|${(
    district ?? ""
  ).toLowerCase()}|${params.lat ?? ""}|${params.lng ?? ""}|${params.radiusM ?? ""}|${limit}|${providerTag}`;
  return placesCache.getOrCompute(
    cacheKey,
    () =>
      fetchLivePlacesUncached(
        { ...params, district },
        creds,
        query,
        limit,
      ),
    {
      bypass: Boolean(params.fetchImpl),
      shouldCache: (res) => res.places.length > 0,
    },
  );
}

async function fetchLivePlacesUncached(
  params: {
    query: string;
    city?: string;
    district?: string;
    lat?: number;
    lng?: number;
    radiusM?: number;
    limit?: number;
    credentials?: ConnectorCredentials;
    fetchImpl?: typeof fetch;
  },
  creds: ConnectorCredentials,
  query: string,
  limit: number,
): Promise<LivePlacesResponse> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const fetchedAt = new Date().toISOString();
  const district = params.district?.trim() || undefined;
  const scopedQuery =
    district && !query.includes(district) ? `${district} ${query}` : query;

  // Tier 1: Enterprise Dianping / Meituan proxy adapter
  if (creds.dianpingProxyUrl) {
    try {
      const target = new URL(creds.dianpingProxyUrl);
      target.searchParams.set("q", scopedQuery);
      if (params.city) target.searchParams.set("city", params.city);
      if (params.lat !== undefined && params.lng !== undefined) {
        target.searchParams.set("lat", String(params.lat));
        target.searchParams.set("lng", String(params.lng));
      }
      target.searchParams.set("limit", String(limit));

      const data = await fetchJsonWithTimeout<{
        places?: Array<{
          id?: string;
          name: string;
          address?: string;
          category?: string;
          lat: number;
          lng: number;
          rating?: string | number;
          cost?: string | number;
          tel?: string;
        }>;
      }>(
        target.toString(),
        {
          headers: creds.dianpingApiKey
            ? { Authorization: `Bearer ${creds.dianpingApiKey}` }
            : undefined,
        },
        5000,
        fetchImpl,
      );

      if (Array.isArray(data.places) && data.places.length > 0) {
        const dpPlaces: LivePlaceResult[] = [];
        for (const p of data.places.slice(0, limit)) {
          const pLat = Number(p.lat);
          const pLng = Number(p.lng);
          if (!p.name || !Number.isFinite(pLat) || !Number.isFinite(pLng)) continue;
          const costNum = p.cost !== undefined && p.cost !== "" ? Number(p.cost) : NaN;
          dpPlaces.push({
            id: p.id || `dp-${dpPlaces.length}`,
            name: String(p.name),
            address: p.address || "",
            category: p.category || "商户",
            lat: pLat,
            lng: pLng,
            rating: p.rating !== undefined && String(p.rating).trim() ? String(p.rating) : undefined,
            cost: Number.isFinite(costNum) && costNum > 0 ? `¥${Math.round(costNum)}/人` : undefined,
            tel: p.tel,
            distanceM:
              params.lat !== undefined && params.lng !== undefined
                ? Math.round(haversineKm(params.lat, params.lng, pLat, pLng) * 1000)
                : undefined,
            source: "dianping_proxy",
            sourceLabel: "大众点评",
          });
        }
        if (dpPlaces.length > 0) {
          return {
            query: scopedQuery,
            city: params.city,
            provider: "dianping_proxy",
            providerLabel: "大众点评/美团企业代理 API",
            places: dpPlaces,
            fetchedAt,
          };
        }
      }
    } catch {
      // Fall through to AMap or OSM
    }
  }

  // Tier 2: AMap POI 2.0 (v5) with district coordinate anchor -> seamless v3 fallback
  if (creds.amapKey) {
    const anchor = await resolveAmapDistrictAnchor({
      city: params.city,
      district,
      lat: params.lat,
      lng: params.lng,
      amapKey: creds.amapKey,
      fetchImpl,
    });
    const radiusM = Math.min(25000, Math.max(500, params.radiusM ?? (district ? 3500 : 8000)));

    // Tier 2A: AMap POI 2.0 (`v5/place/around` or `v5/place/text`) with `show_fields=business,photos`
    try {
      let v5Url: string;
      if (anchor) {
        const gcj = wgs84ToGcj02(anchor.lat, anchor.lng);
        v5Url =
          `https://restapi.amap.com/v5/place/around?key=${encodeURIComponent(creds.amapKey)}` +
          `&location=${gcj.lng.toFixed(6)},${gcj.lat.toFixed(6)}` +
          `&keywords=${encodeURIComponent(query)}` +
          `&radius=${radiusM}&sortrule=weight&page_size=${limit}&show_fields=business,photos`;
      } else {
        v5Url =
          `https://restapi.amap.com/v5/place/text?key=${encodeURIComponent(creds.amapKey)}` +
          `&keywords=${encodeURIComponent(scopedQuery)}` +
          (params.city ? `&region=${encodeURIComponent(params.city)}&city_limit=true` : "") +
          `&page_size=${limit}&show_fields=business,photos`;
      }

      const v5Data = await fetchJsonWithTimeout<{
        status: string;
        pois?: Array<{
          id: string;
          name: string;
          type?: string;
          address?: string | string[];
          location?: string;
          distance?: string | string[];
          tel?: string | string[];
          business?: {
            rating?: string | string[];
            cost?: string | string[];
            tel?: string | string[];
            opentime_today?: string | string[];
            opentime_week?: string | string[];
          };
          biz_ext?: {
            rating?: string | string[];
            cost?: string | string[];
          };
          photos?: Array<{ url?: string; title?: string }>;
        }>;
      }>(v5Url, {}, 4800, fetchImpl);

      if (v5Data.status === "1" && Array.isArray(v5Data.pois) && v5Data.pois.length > 0) {
        const places: LivePlaceResult[] = [];
        for (const poi of v5Data.pois.slice(0, limit)) {
          const [lngStr, latStr] = (poi.location || "").split(",");
          const gcjLat = Number(latStr);
          const gcjLng = Number(lngStr);
          if (!Number.isFinite(gcjLat) || !Number.isFinite(gcjLng)) continue;
          const wgs = gcj02ToWgs84(gcjLat, gcjLng);
          const ratingRaw =
            firstNonEmptyString(poi.business?.rating) ??
            firstNonEmptyString(poi.biz_ext?.rating);
          const costRaw =
            firstNonEmptyString(poi.business?.cost) ??
            firstNonEmptyString(poi.biz_ext?.cost);
          const costNum = costRaw ? Number(costRaw) : NaN;
          const addrRaw = firstNonEmptyString(poi.address);
          const telRaw =
            firstNonEmptyString(poi.business?.tel) ??
            firstNonEmptyString(poi.tel);
          const openRaw =
            firstNonEmptyString(poi.business?.opentime_today) ??
            firstNonEmptyString(poi.business?.opentime_week);
          const distRaw = firstNonEmptyString(poi.distance);
          const photoUrl = normalizeHttpsPhotoUrl(poi.photos?.[0]?.url);

          places.push({
            id: poi.id || `amap5-${places.length}`,
            name: poi.name,
            address: addrRaw || params.city || "",
            category: (poi.type || "POI").split(";").slice(-1)[0] || "POI",
            lat: wgs.lat,
            lng: wgs.lng,
            rating: ratingRaw ? `${ratingRaw}分` : undefined,
            cost:
              Number.isFinite(costNum) && costNum > 0
                ? `人均 ¥${Math.round(costNum)}`
                : undefined,
            openTime: openRaw,
            photoUrl,
            tel: telRaw,
            distanceM:
              distRaw && Number.isFinite(Number(distRaw))
                ? Math.round(Number(distRaw))
                : anchor
                  ? Math.round(haversineKm(anchor.lat, anchor.lng, wgs.lat, wgs.lng) * 1000)
                  : undefined,
            source: "amap",
            sourceLabel: "高德 POI 2.0",
          });
        }

        if (places.length > 0) {
          return {
            query: scopedQuery,
            city: params.city,
            provider: "amap",
            providerLabel: "高德地图 POI 2.0 API",
            places,
            fetchedAt,
          };
        }
      }
    } catch {
      // Fall through cleanly to AMap POI v3
    }

    // Tier 2B: AMap POI v3 fallback (`extensions=all`)
    try {
      let amapUrl: string;
      if (anchor) {
        const gcj = wgs84ToGcj02(anchor.lat, anchor.lng);
        amapUrl =
          `https://restapi.amap.com/v3/place/around?key=${encodeURIComponent(creds.amapKey)}` +
          `&location=${gcj.lng.toFixed(6)},${gcj.lat.toFixed(6)}&keywords=${encodeURIComponent(query)}` +
          `&radius=${radiusM}&sortrule=weight&offset=${limit}&extensions=all`;
      } else {
        amapUrl =
          `https://restapi.amap.com/v3/place/text?key=${encodeURIComponent(creds.amapKey)}` +
          `&keywords=${encodeURIComponent(scopedQuery)}` +
          (params.city ? `&city=${encodeURIComponent(params.city)}` : "") +
          `&offset=${limit}&extensions=all`;
      }

      const data = await fetchJsonWithTimeout<{
        status: string;
        pois?: Array<{
          id: string;
          name: string;
          type?: string;
          address?: string | string[];
          location?: string;
          tel?: string | string[];
          distance?: string | string[];
          biz_ext?: {
            rating?: string | string[];
            cost?: string | string[];
          };
          photos?: Array<{ url?: string; title?: string }>;
        }>;
      }>(amapUrl, {}, 5200, fetchImpl);

      if (data.status === "1" && Array.isArray(data.pois) && data.pois.length > 0) {
        const places: LivePlaceResult[] = [];
        for (const poi of data.pois.slice(0, limit)) {
          const [lngStr, latStr] = (poi.location || "").split(",");
          const gcjLat = Number(latStr);
          const gcjLng = Number(lngStr);
          if (!Number.isFinite(gcjLat) || !Number.isFinite(gcjLng)) continue;
          const wgs = gcj02ToWgs84(gcjLat, gcjLng);
          const ratingRaw = firstNonEmptyString(poi.biz_ext?.rating);
          const costRaw = firstNonEmptyString(poi.biz_ext?.cost);
          const costNum = costRaw ? Number(costRaw) : NaN;
          const addrRaw = firstNonEmptyString(poi.address);
          const telRaw = firstNonEmptyString(poi.tel);
          const distRaw = firstNonEmptyString(poi.distance);
          const photoUrl = normalizeHttpsPhotoUrl(poi.photos?.[0]?.url);

          places.push({
            id: poi.id || `amap-${places.length}`,
            name: poi.name,
            address: addrRaw || params.city || "",
            category: (poi.type || "POI").split(";").slice(-1)[0] || "POI",
            lat: wgs.lat,
            lng: wgs.lng,
            rating: ratingRaw ? `${ratingRaw}分` : undefined,
            cost: Number.isFinite(costNum) && costNum > 0 ? `人均 ¥${Math.round(costNum)}` : undefined,
            photoUrl,
            tel: telRaw,
            distanceM:
              distRaw && Number.isFinite(Number(distRaw))
                ? Math.round(Number(distRaw))
                : anchor
                  ? Math.round(haversineKm(anchor.lat, anchor.lng, wgs.lat, wgs.lng) * 1000)
                  : undefined,
            source: "amap",
            sourceLabel: "高德 POI",
          });
        }

        if (places.length > 0) {
          return {
            query: scopedQuery,
            city: params.city,
            provider: "amap",
            providerLabel: "高德地图 POI API",
            places,
            fetchedAt,
          };
        }
      }
    } catch {
      // Fall back to OSM Nominatim
    }
  }

  // Tier 3: Zero-Key OpenStreetMap Nominatim search
  type NominatimItem = {
    place_id: number;
    name?: string;
    display_name: string;
    lat: string;
    lon: string;
    category?: string;
    type?: string;
    address?: Record<string, string>;
  };

  const runNominatim = async (bounded: boolean): Promise<NominatimItem[]> => {
    const searchText =
      params.city && !scopedQuery.includes(params.city)
        ? `${params.city} ${scopedQuery}`
        : scopedQuery;
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", bounded && params.lat !== undefined ? query : searchText);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("accept-language", "zh-CN,zh,en");
    if (params.lat !== undefined && params.lng !== undefined) {
      const dLng = 0.14;
      const dLat = 0.12;
      url.searchParams.set(
        "viewbox",
        `${(params.lng - dLng).toFixed(4)},${(params.lat + dLat).toFixed(4)},${(
          params.lng + dLng
        ).toFixed(4)},${(params.lat - dLat).toFixed(4)}`,
      );
      if (bounded) {
        url.searchParams.set("bounded", "1");
      }
    }
    const raw = await fetchJsonWithTimeout<unknown>(url.toString(), {}, 6000, fetchImpl);
    return Array.isArray(raw) ? (raw as NominatimItem[]) : [];
  };

  let items =
    params.lat !== undefined && params.lng !== undefined
      ? await runNominatim(true)
      : await runNominatim(false);

  if (items.length === 0 && params.lat !== undefined && params.lng !== undefined) {
    items = await runNominatim(false);
  }

  const places: LivePlaceResult[] = [];
  for (const item of items.slice(0, limit)) {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const displayName = String(item.display_name ?? "");
    const shortName = item.name?.trim() || displayName.split(",")[0].trim() || "地标";
    const shortAddr = displayName
      .split(",")
      .slice(1, 4)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" · ");

    places.push({
      id: `osm-${item.place_id}`,
      name: shortName,
      address: shortAddr || displayName,
      category: item.type || item.category || "地标",
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      distanceM:
        params.lat !== undefined && params.lng !== undefined
          ? Math.round(haversineKm(params.lat, params.lng, lat, lng) * 1000)
          : undefined,
      source: "osm",
      sourceLabel: "OSM 真实地标",
    });
  }

  return {
    query,
    city: params.city,
    provider: "osm",
    providerLabel: "OpenStreetMap Nominatim (免 Key)",
    places,
    fetchedAt,
    note: creds.amapKey
      ? undefined
      : "当前使用免 Key 开放地理数据；在「模型与数据源配置」填入高德 Web Key 即可解锁国内商户评分与人均消费。",
  };
}

/**
 * Computes real road-network routing geometry, distance (km), and ETA (min).
 * Tier 1: AMap Direction v3 (driving/walking) when amapKey is configured.
 * Tier 2: Zero-key OSRM Public Router (driving/foot/bike) with real road polyline.
 */
export async function fetchLiveRoute(params: {
  points: Array<{ lat: number; lng: number }>;
  mode?: RouteTravelMode;
  credentials?: ConnectorCredentials;
  fetchImpl?: typeof fetch;
}): Promise<LiveRouteResponse> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const creds = resolveConnectorCredentials(params.credentials);
  const mode: RouteTravelMode = params.mode ?? "driving";
  const points = params.points.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng),
  );
  if (points.length < 2) {
    throw new Error("路径规划至少需要 2 个有效经纬度点位");
  }
  const fetchedAt = new Date().toISOString();

  // Tier 1: AMap Direction v3 when key is set (driving or walking)
  if (creds.amapKey && mode !== "cycling") {
    try {
      const gcjPts = points.map((p) => wgs84ToGcj02(p.lat, p.lng));
      const origin = `${gcjPts[0].lng.toFixed(6)},${gcjPts[0].lat.toFixed(6)}`;
      const destination = `${gcjPts[gcjPts.length - 1].lng.toFixed(6)},${gcjPts[
        gcjPts.length - 1
      ].lat.toFixed(6)}`;
      const waypoints =
        gcjPts.length > 2
          ? gcjPts
              .slice(1, -1)
              .map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`)
              .join(";")
          : "";

      const endpoint = mode === "walking" ? "walking" : "driving";
      const amapUrl =
        `https://restapi.amap.com/v3/direction/${endpoint}?key=${encodeURIComponent(
          creds.amapKey,
        )}&origin=${origin}&destination=${destination}` +
        (waypoints && mode === "driving" ? `&waypoints=${waypoints}` : "");

      const data = await fetchJsonWithTimeout<{
        status: string;
        route?: {
          paths?: Array<{
            distance: string;
            duration: string;
            steps?: Array<{ polyline?: string }>;
          }>;
        };
      }>(amapUrl, {}, 6000, fetchImpl);

      const path = data.status === "1" ? data.route?.paths?.[0] : undefined;
      const distMeters = path ? Number(path.distance) : NaN;
      const durSeconds = path ? Number(path.duration) : NaN;
      if (path && Number.isFinite(distMeters) && Number.isFinite(durSeconds)) {
        const rawPolyline: Array<{ lat: number; lng: number }> = [];
        for (const step of path.steps ?? []) {
          for (const pair of (step.polyline || "").split(";")) {
            const [lngStr, latStr] = pair.split(",");
            const lat = Number(latStr);
            const lng = Number(lngStr);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              rawPolyline.push(gcj02ToWgs84(lat, lng));
            }
          }
        }
        const distanceKm = Number((distMeters / 1000).toFixed(1));
        const durationMin = Math.max(1, Math.round(durSeconds / 60));
        return {
          mode,
          provider: "amap",
          providerLabel: "高德地图实时路网 API",
          distanceKm,
          durationMin,
          legs: [{ distanceKm, durationMin }],
          polyline:
            rawPolyline.length >= 2 ? downsamplePolyline(rawPolyline, 90) : points,
          fetchedAt,
        };
      }
    } catch {
      // Fall back to OSRM
    }
  }

  // Tier 2: Zero-key OSRM public router
  const profile =
    mode === "walking" ? "foot" : mode === "cycling" ? "bike" : "driving";
  const coordPath = points
    .map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`)
    .join(";");
  const osrmUrl = `https://router.project-osrm.org/route/v1/${profile}/${coordPath}?overview=full&geometries=geojson`;

  const data = await fetchJsonWithTimeout<{
    code: string;
    routes?: Array<{
      distance: number;
      duration: number;
      legs?: Array<{ distance: number; duration: number }>;
      geometry?: { coordinates?: Array<[number, number]> };
    }>;
  }>(osrmUrl, {}, 6500, fetchImpl);

  const route = data.code === "Ok" ? data.routes?.[0] : undefined;
  if (!route) {
    throw new Error("真实路网服务暂未返回可行路径");
  }

  const rawCoords = (route.geometry?.coordinates ?? []).map(([lng, lat]) => ({
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  }));

  const distanceKm = Number((route.distance / 1000).toFixed(1));
  // OSRM public server defaults all profiles to car speed on router.project-osrm.org;
  // normalize realistic walking (~4.8 km/h) and cycling (~15 km/h) ETAs when needed.
  const durationMin =
    mode === "walking"
      ? Math.max(1, Math.round((distanceKm / 4.8) * 60))
      : mode === "cycling"
        ? Math.max(1, Math.round((distanceKm / 15) * 60))
        : Math.max(1, Math.round(route.duration / 60));

  const legs = (route.legs ?? []).map((l) => {
    const legKm = Number((l.distance / 1000).toFixed(1));
    const legMin =
      mode === "walking"
        ? Math.max(1, Math.round((legKm / 4.8) * 60))
        : mode === "cycling"
          ? Math.max(1, Math.round((legKm / 15) * 60))
          : Math.max(1, Math.round(l.duration / 60));
    return { distanceKm: legKm, durationMin: legMin };
  });

  return {
    mode,
    provider: "osrm",
    providerLabel: "OSRM 真实道路导航 (免 Key)",
    distanceKm,
    durationMin,
    legs,
    polyline:
      rawCoords.length >= 2 ? downsamplePolyline(rawCoords, 90) : points,
    fetchedAt,
  };
}

/**
 * Fetches live real-time foreign exchange rates (zero API key, 15-minute in-memory TTL + in-flight dedupe cache).
 */
export async function fetchLiveFx(params?: {
  base?: string;
  fetchImpl?: typeof fetch;
}): Promise<LiveFxResponse> {
  const base = (params?.base ?? "CNY").toUpperCase().replace(/[^A-Z]/g, "") || "CNY";
  return fxCache.getOrCompute(
    base,
    async () => {
      const fetchImpl = params?.fetchImpl ?? fetch;
      const url = `https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`;
      const raw = await fetchJsonWithTimeout<{
        result: string;
        time_last_update_utc?: string;
        rates?: Record<string, number>;
      }>(url, {}, 5000, fetchImpl);

      if (raw.result !== "success" || !raw.rates) {
        throw new Error("实时汇率服务返回异常");
      }

      const pickedKeys = ["CNY", "USD", "JPY", "TWD", "HKD", "EUR", "GBP", "KRW", "SGD"];
      const rates: Record<string, number> = {};
      for (const k of pickedKeys) {
        if (typeof raw.rates[k] === "number") {
          rates[k] = Number(raw.rates[k].toFixed(4));
        }
      }

      return {
        base,
        provider: "open_er_api",
        providerLabel: "Open Exchange Rates 实时汇率 (免 Key)",
        rates,
        updatedAt: raw.time_last_update_utc || new Date().toISOString(),
      };
    },
    { bypass: Boolean(params?.fetchImpl) },
  );
}
