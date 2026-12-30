import type { IntentResult } from "@/lib/schemas/intent";

/**
 * High-frequency Traditional -> Simplified Chinese character table covering dining,
 * landmarks, commercial districts, and local search cues (e.g. 鐵板燒 -> 铁板烧, 中關村 -> 中关村).
 */
const TRAD_TO_SIMP_MAP: Record<string, string> = {
  燒: "烧",
  鐵: "铁",
  麵: "面",
  館: "馆",
  點: "点",
  評: "评",
  價: "价",
  飯: "饭",
  廳: "厅",
  鍋: "锅",
  魚: "鱼",
  蝦: "虾",
  雞: "鸡",
  鴨: "鸭",
  鵝: "鹅",
  豬: "猪",
  壽: "寿",
  飲: "饮",
  湯: "汤",
  餅: "饼",
  區: "区",
  關: "关",
  灣: "湾",
  臺: "台",
  廣: "广",
  東: "东",
  華: "华",
  門: "门",
  國: "国",
  貿: "贸",
  開: "开",
  園: "园",
  場: "场",
  樓: "楼",
  買: "买",
  賣: "卖",
  網: "网",
  紅: "红",
  萬: "万",
  樂: "乐",
  營: "营",
  業: "业",
  醫: "医",
  藥: "药",
  車: "车",
  機: "机",
  體: "体",
  動: "动",
  書: "书",
  畫: "画",
  藝: "艺",
  術: "术",
  遊: "游",
  戲: "戏",
  劇: "剧",
  殺: "杀",
  貓: "猫",
  髮: "发",
  腳: "脚",
  邊: "边",
  週: "周",
  裡: "里",
  裏: "里",
  個: "个",
  這: "这",
  時: "时",
  間: "间",
  數: "数",
  論: "论",
  條: "条",
  選: "选",
  擇: "择",
  計: "计",
  劃: "划",
  線: "线",
  圖: "图",
  實: "实",
  還: "还",
  無: "无",
  與: "与",
  為: "为",
  對: "对",
  專: "专",
  從: "从",
  來: "来",
  後: "后",
  麼: "么",
  溫: "温",
  氣: "气",
  陰: "阴",
  雲: "云",
  風: "风",
  傘: "伞",
  鹽: "盐",
  醬: "酱",
  烤: "烤",
  鰻: "鳗",
  麩: "麸",
  蠔: "蚝",
  滷: "卤",
  燉: "炖",
  燜: "焖",
  鮮: "鲜",
  漢: "汉",
  薩: "萨",
  啡: "啡",
  創: "创",
  韓: "韩",
  義: "义",
  蘇: "苏",
  廈: "厦",
  嶼: "屿",
  麗: "丽",
  陽: "阳",
  漢口: "汉口",
};

export function normalizeCommonTradToSimp(text: string): string {
  if (!text) return "";
  let out = "";
  for (const ch of text) {
    out += TRAD_TO_SIMP_MAP[ch] ?? ch;
  }
  return out;
}

const KNOWN_CITY_ALIASES: Array<{ token: string; canonical: string }> = [
  { token: "台北", canonical: "台北" },
  { token: "臺北", canonical: "台北" },
  { token: "大理", canonical: "大理" },
  { token: "东京", canonical: "东京" },
  { token: "北京", canonical: "北京" },
  { token: "上海", canonical: "上海" },
  { token: "深圳", canonical: "深圳" },
  { token: "广州", canonical: "广州" },
  { token: "杭州", canonical: "杭州" },
  { token: "成都", canonical: "成都" },
  { token: "重庆", canonical: "重庆" },
  { token: "西安", canonical: "西安" },
  { token: "香港", canonical: "香港" },
  { token: "澳门", canonical: "澳门" },
  { token: "京都", canonical: "京都" },
  { token: "大阪", canonical: "大阪" },
  { token: "首尔", canonical: "首尔" },
  { token: "新加坡", canonical: "新加坡" },
  { token: "丽江", canonical: "丽江" },
  { token: "三亚", canonical: "三亚" },
  { token: "厦门", canonical: "厦门" },
  { token: "福州", canonical: "福州" },
  { token: "青岛", canonical: "青岛" },
  { token: "苏州", canonical: "苏州" },
  { token: "南京", canonical: "南京" },
  { token: "武汉", canonical: "武汉" },
  { token: "长沙", canonical: "长沙" },
  { token: "天津", canonical: "天津" },
  { token: "昆明", canonical: "昆明" },
  { token: "拉萨", canonical: "拉萨" },
  { token: "桂林", canonical: "桂林" },
  { token: "海口", canonical: "海口" },
  { token: "珠海", canonical: "珠海" },
  { token: "宁波", canonical: "宁波" },
  { token: "无锡", canonical: "无锡" },
  { token: "济南", canonical: "济南" },
  { token: "郑州", canonical: "郑州" },
  { token: "沈阳", canonical: "沈阳" },
  { token: "大连", canonical: "大连" },
  { token: "哈尔滨", canonical: "哈尔滨" },
  { token: "合肥", canonical: "合肥" },
  { token: "南昌", canonical: "南昌" },
  { token: "Taipei", canonical: "台北" },
  { token: "Tokyo", canonical: "东京" },
  { token: "Dali", canonical: "大理" },
  { token: "Shanghai", canonical: "上海" },
  { token: "Beijing", canonical: "北京" },
  { token: "Xiamen", canonical: "厦门" },
  { token: "Kunming", canonical: "昆明" },
  { token: "Hangzhou", canonical: "杭州" },
  { token: "Chengdu", canonical: "成都" },
  { token: "Shenzhen", canonical: "深圳" },
  { token: "Guangzhou", canonical: "广州" },
  { token: "Sanya", canonical: "三亚" },
  { token: "Lijiang", canonical: "丽江" },
  { token: "Lhasa", canonical: "拉萨" },
];

export interface DistrictEntry {
  token: string;
  canonical: string;
  /** Optional WGS-84 anchor coordinates so AMap `place/around` needs 0 extra geocode calls */
  lat?: number;
  lng?: number;
}

const DISTRICT_TO_CITY_ALIASES: DistrictEntry[] = [
  // 北京商圈与地标
  { token: "中关村", canonical: "北京", lat: 39.9838, lng: 116.3168 },
  { token: "五道口", canonical: "北京", lat: 39.9929, lng: 116.3378 },
  { token: "三里屯", canonical: "北京", lat: 39.9355, lng: 116.4542 },
  { token: "国贸", canonical: "北京", lat: 39.9087, lng: 116.4619 },
  { token: "望京", canonical: "北京", lat: 39.9968, lng: 116.4706 },
  { token: "海淀黄庄", canonical: "北京", lat: 39.976, lng: 116.3175 },
  { token: "苏州街", canonical: "北京", lat: 39.9756, lng: 116.3065 },
  { token: "西单", canonical: "北京", lat: 39.9132, lng: 116.374 },
  { token: "王府井", canonical: "北京", lat: 39.9139, lng: 116.4109 },
  { token: "南锣鼓巷", canonical: "北京", lat: 39.9371, lng: 116.4031 },
  { token: "后海", canonical: "北京", lat: 39.9403, lng: 116.3863 },
  { token: "什刹海", canonical: "北京", lat: 39.9395, lng: 116.391 },
  { token: "颐和园", canonical: "北京", lat: 39.9999, lng: 116.2755 },
  { token: "故宫", canonical: "北京", lat: 39.9163, lng: 116.3972 },
  { token: "天安门", canonical: "北京", lat: 39.9087, lng: 116.3975 },
  { token: "海淀", canonical: "北京", lat: 39.9593, lng: 116.2981 },
  { token: "朝阳区", canonical: "北京", lat: 39.9219, lng: 116.4436 },
  // 上海商圈与地标
  { token: "陆家嘴", canonical: "上海", lat: 31.2397, lng: 121.4998 },
  { token: "静安寺", canonical: "上海", lat: 31.2236, lng: 121.4455 },
  { token: "新天地", canonical: "上海", lat: 31.2194, lng: 121.4748 },
  { token: "外滩", canonical: "上海", lat: 31.2396, lng: 121.4906 },
  { token: "徐家汇", canonical: "上海", lat: 31.1947, lng: 121.4368 },
  { token: "淮海路", canonical: "上海", lat: 31.2199, lng: 121.4648 },
  { token: "武康路", canonical: "上海", lat: 31.2072, lng: 121.438 },
  { token: "安福路", canonical: "上海", lat: 31.2143, lng: 121.4446 },
  { token: "南京西路", canonical: "上海", lat: 31.2295, lng: 121.4601 },
  // 深圳 / 广州 / 杭州 / 成都 / 重庆 / 厦门 / 大理 / 昆明 / 台北 / 东京
  { token: "南山科技园", canonical: "深圳", lat: 22.5405, lng: 113.9488 },
  { token: "科技园", canonical: "深圳", lat: 22.5405, lng: 113.9488 },
  { token: "海岸城", canonical: "深圳", lat: 22.5174, lng: 113.9374 },
  { token: "蛇口", canonical: "深圳", lat: 22.4871, lng: 113.9225 },
  { token: "福田", canonical: "深圳", lat: 22.5229, lng: 114.0545 },
  { token: "华强北", canonical: "深圳", lat: 22.5467, lng: 114.0858 },
  { token: "珠江新城", canonical: "广州", lat: 23.1192, lng: 113.3212 },
  { token: "天河", canonical: "广州", lat: 23.1322, lng: 113.3282 },
  { token: "北京路", canonical: "广州", lat: 23.1257, lng: 113.2688 },
  { token: "太古汇", canonical: "广州", lat: 23.1342, lng: 113.3324 },
  { token: "西湖", canonical: "杭州", lat: 30.2431, lng: 120.1455 },
  { token: "武林广场", canonical: "杭州", lat: 30.2719, lng: 120.1636 },
  { token: "湖滨", canonical: "杭州", lat: 30.2562, lng: 120.1635 },
  { token: "钱江新城", canonical: "杭州", lat: 30.2484, lng: 120.2108 },
  { token: "太古里", canonical: "成都", lat: 30.6515, lng: 104.0825 },
  { token: "春熙路", canonical: "成都", lat: 30.6552, lng: 104.0785 },
  { token: "宽窄巷子", canonical: "成都", lat: 30.6639, lng: 104.0531 },
  { token: "锦里", canonical: "成都", lat: 30.646, lng: 104.0496 },
  { token: "解放碑", canonical: "重庆", lat: 29.5572, lng: 106.577 },
  { token: "洪崖洞", canonical: "重庆", lat: 29.5624, lng: 106.579 },
  { token: "观音桥", canonical: "重庆", lat: 29.5754, lng: 106.5318 },
  { token: "鼓浪屿", canonical: "厦门", lat: 24.4475, lng: 118.067 },
  { token: "曾厝垵", canonical: "厦门", lat: 24.4265, lng: 118.1258 },
  { token: "沙坡尾", canonical: "厦门", lat: 24.4393, lng: 118.0867 },
  { token: "洱海", canonical: "大理", lat: 25.785, lng: 100.19 },
  { token: "喜洲", canonical: "大理", lat: 25.853, lng: 100.132 },
  { token: "双廊", canonical: "大理", lat: 25.908, lng: 100.191 },
  { token: "滇池", canonical: "昆明", lat: 24.956, lng: 102.662 },
  { token: "翠湖", canonical: "昆明", lat: 25.0485, lng: 102.7037 },
  { token: "信义区", canonical: "台北", lat: 25.0339, lng: 121.5645 },
  { token: "西门町", canonical: "台北", lat: 25.0422, lng: 121.5081 },
  { token: "大安区", canonical: "台北", lat: 25.0264, lng: 121.5435 },
  { token: "永康街", canonical: "台北", lat: 25.0326, lng: 121.5299 },
  { token: "新宿", canonical: "东京", lat: 35.6938, lng: 139.7034 },
  { token: "涩谷", canonical: "东京", lat: 35.658, lng: 139.7016 },
  { token: "银座", canonical: "东京", lat: 35.6717, lng: 139.7649 },
  { token: "表参道", canonical: "东京", lat: 35.6652, lng: 139.7123 },
  { token: "秋叶原", canonical: "东京", lat: 35.6984, lng: 139.7731 },
  { token: "浅草", canonical: "东京", lat: 35.7148, lng: 139.7967 },
  { token: "新街口", canonical: "南京", lat: 32.0419, lng: 118.7841 },
  { token: "夫子庙", canonical: "南京", lat: 32.0209, lng: 118.7891 },
  { token: "光谷", canonical: "武汉", lat: 30.5061, lng: 114.4001 },
  { token: "楚河汉街", canonical: "武汉", lat: 30.5568, lng: 114.3375 },
  { token: "大唐不夜城", canonical: "西安", lat: 34.2121, lng: 108.964 },
  { token: "回民街", canonical: "西安", lat: 34.2649, lng: 108.9389 },
  { token: "五一广场", canonical: "长沙", lat: 28.1955, lng: 112.9763 },
  { token: "平江路", canonical: "苏州", lat: 31.3175, lng: 120.6345 },
];

export const DISTRICT_GEO_COORDS: Record<string, { lat: number; lng: number }> =
  Object.fromEntries(
    DISTRICT_TO_CITY_ALIASES.filter(
      (d): d is DistrictEntry & { lat: number; lng: number } =>
        d.lat !== undefined && d.lng !== undefined,
    ).map((d) => [d.token, { lat: d.lat, lng: d.lng }]),
  );

const MAINLAND_CHINA_CITIES = new Set([
  "北京",
  "上海",
  "深圳",
  "广州",
  "杭州",
  "成都",
  "重庆",
  "西安",
  "大理",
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
  "拉萨",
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
]);

export function isMainlandChinaCity(city: string | null | undefined): boolean {
  if (!city) return false;
  const norm = normalizeCommonTradToSimp(city)
    .trim()
    .replace(/[市省区县]$/, "");
  return MAINLAND_CHINA_CITIES.has(norm);
}

const LOCAL_PLACE_CATEGORY_RE =
  /(日料店|日本料理|日料|铁板烧|炉端烧|天妇罗|鳗鱼饭|寿喜烧|寿喜锅|寿司|刺身|居酒屋|烧鸟|拉面|omakase|咖啡馆|咖啡店|咖啡厅|咖啡|餐厅|饭店|餐馆|美食|小吃|火锅|烤肉店|烤肉|烧烤|烤串|烤鱼|烤鸭|小龙虾|海鲜|自助餐|私房菜|创意菜|融合菜|粤菜|早茶|茶餐厅|川菜|湘菜|本帮菜|江浙菜|东北菜|西北菜|云南菜|潮汕牛肉|韩料|韩国料理|泰餐|东南亚菜|越南粉|西餐|法餐|意餐|牛排|汉堡|披萨|brunch|早午餐|下午茶|面馆|米粉|螺蛳粉|麻辣烫|甜品|奶茶|面包店|烘焙|酒吧|清吧|酒馆|精酿|bistro|茶馆|茶楼|夜市|民宿|酒店|景点|博物馆|美术馆|书店|书吧|自习室|商场|温泉|洗浴|spa|足疗|按摩|健身房|攀岩|撸猫|猫咖|密室|剧本杀|桌游|ktv|电影院|影院|药店|诊所|医院|充电桩|停车场)/i;

const LOCAL_RANKING_SIGNAL_RE =
  /附近|周边|旁边|一带|评分|最好|高分|必吃|必去|推荐|探店|榜单|排行|口碑|大众点评|好吃|好玩|打卡|哪家|哪里有|有什么|top\s*\d*/i;

const NON_POI_INTENT_RE =
  /^(?:天气|气温|下雨|带伞|穿衣|预报|汇率|机票|高铁|车票|行程|攻略|几天|天\d*晚|旅游|旅行|对比|还是)$/i;

/**
 * Fallback open-vocabulary extractor for `<Location> + 附近/周边/推荐/... + <Any Venue/Cuisine>`
 * so unlisted dishes or venues (e.g. 铁板烧, 螺蛳粉, 24小时药店, 攀岩馆) never fall through to "景点".
 */
function extractOpenVocabLocalTarget(
  normalizedText: string,
  city: string | null,
  district: string | null,
): string | null {
  // Don't hijack pure weather / itinerary / currency prompts
  if (
    /(天气|气温|降雨|带伞|穿衣|汇率|行程|攻略|日游|\d+\s*天\s*\d*\s*晚|还是.*旅游)/.test(
      normalizedText,
    )
  ) {
    return null;
  }

  let candidate = normalizedText;
  if (district) candidate = candidate.replaceAll(district, " ");
  if (city) candidate = candidate.replaceAll(city, " ");

  candidate = candidate
    .replace(
      /(?:帮我|请帮我|请问|我想|我要|想吃|想找|想去|找一下|查一下|看看|有没有|有哪些|有什么|哪家|哪里有|推荐几家|推荐一下|推荐|评分最高|评分最好|评分高|口碑最好|口碑好|最好吃|最好玩|最好|最高|最火|性价比最高|性价比高|附近|周边|旁边|一带|打卡|探店|榜单|排行榜|排行|大众点评|高德|top\s*\d+|前\s*\d+\s*名?|的|吧|吗|呢|啊|呀)/gi,
      " ",
    )
    .replace(/[？?！!。，,、；;:：""''（）()【】\[\]《》·\s]+/g, " ")
    .trim();

  const parts = candidate
    .split(" ")
    .map((p) => p.trim())
    .filter((p) => p.length >= 2 && p.length <= 16 && !NON_POI_INTENT_RE.test(p));

  return parts[0] ?? null;
}

/**
 * Extracts a specific commercial district / landmark mentioned in `text` (e.g. "中关村").
 */
export function extractDistrictOrLandmark(text: string): string | null {
  const lower = normalizeCommonTradToSimp(text).toLowerCase();
  let best: { token: string; index: number } | null = null;
  for (const entry of DISTRICT_TO_CITY_ALIASES) {
    const idx = lower.indexOf(entry.token.toLowerCase());
    if (idx === -1) continue;
    if (!best || idx < best.index) {
      best = { token: entry.token, index: idx };
    }
  }
  return best?.token ?? null;
}

/**
 * Extracts local dining / venue category keyword (with Traditional->Simplified normalization
 * AND open-vocabulary fallback for unlisted cuisines/venues like 铁板燒/螺蛳粉/24小时药店)
 * and detects whether the prompt is asking for a local venue ranking / recommendation.
 */
export function extractLocalPlaceCue(text: string): {
  keyword: string | null;
  district: string | null;
  isLocalRanking: boolean;
} {
  const norm = normalizeCommonTradToSimp(text);
  const district = extractDistrictOrLandmark(norm);
  const city = extractKnownCities(norm, 1)[0] ?? null;
  const hasLocationCue = Boolean(district) || Boolean(city);
  const hasRankingSignal = LOCAL_RANKING_SIGNAL_RE.test(norm);

  const m = norm.match(LOCAL_PLACE_CATEGORY_RE);
  let keyword: string | null = m?.[1] ?? null;

  if (hasLocationCue && hasRankingSignal) {
    const openPhrase = extractOpenVocabLocalTarget(norm, city, district);
    if (!keyword && openPhrase) {
      keyword = openPhrase;
    } else if (
      keyword &&
      openPhrase &&
      openPhrase.length > keyword.length &&
      openPhrase.length <= 10 &&
      openPhrase.includes(keyword)
    ) {
      keyword = openPhrase;
    }
  }

  const isLocalRanking = Boolean(
    hasLocationCue &&
      keyword &&
      (hasRankingSignal || Boolean(district)),
  );
  return { keyword, district, isLocalRanking };
}

/**
 * Extracts all known cities mentioned in `text` (including hot commercial districts
 * mapped to their parent city, e.g. "中关村" -> "北京"), ordered by first appearance
 * position (so "昆明还是厦门" yields ["昆明", "厦门"]).
 */
export function extractKnownCities(text: string, maxCities = 4): string[] {
  const lower = normalizeCommonTradToSimp(text).toLowerCase();
  const hits: Array<{ canonical: string; index: number }> = [];
  const seen = new Set<string>();

  for (const entry of [...KNOWN_CITY_ALIASES, ...DISTRICT_TO_CITY_ALIASES]) {
    const idx = lower.indexOf(entry.token.toLowerCase());
    if (idx === -1) continue;
    const existing = hits.find((h) => h.canonical === entry.canonical);
    if (existing) {
      if (idx < existing.index) existing.index = idx;
    } else if (!seen.has(entry.canonical)) {
      seen.add(entry.canonical);
      hits.push({ canonical: entry.canonical, index: idx });
    }
  }

  hits.sort((a, b) => a.index - b.index);
  return hits.slice(0, maxCities).map((h) => h.canonical);
}

export function detectTargetCities(
  userPrompt: string,
  intent: IntentResult,
  maxCities = 4,
): string[] {
  const combined = [
    userPrompt,
    intent.taskTitle,
    intent.userGoal,
    ...intent.entities.map((e) => `${e.label} ${e.value}`),
  ].join(" ");

  const known = extractKnownCities(combined, maxCities);
  if (known.length > 0) return known;

  // Fallback: check destination/city/location entity (also supports "昆明/厦门" style values)
  const locEntities = intent.entities.filter((e) =>
    /city|location|destination|城市|地点|目的地|区域/i.test(`${e.key} ${e.label}`),
  );
  const extras: string[] = [];
  for (const locEntity of locEntities) {
    const parts = locEntity.value
      .split(/[\/、,，和与vsVS还是]+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2 && p.length <= 12);
    for (const part of parts) {
      if (!extras.includes(part)) extras.push(part);
    }
  }
  return extras.slice(0, maxCities);
}

export function detectTargetCity(
  userPrompt: string,
  intent: IntentResult,
): string | null {
  return detectTargetCities(userPrompt, intent, 1)[0] ?? null;
}
