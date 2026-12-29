import type { IntentResult } from "@/lib/schemas/intent";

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

const DISTRICT_TO_CITY_ALIASES: Array<{ token: string; canonical: string }> = [
  // 北京商圈与地标
  { token: "中关村", canonical: "北京" },
  { token: "五道口", canonical: "北京" },
  { token: "三里屯", canonical: "北京" },
  { token: "国贸", canonical: "北京" },
  { token: "望京", canonical: "北京" },
  { token: "海淀黄庄", canonical: "北京" },
  { token: "苏州街", canonical: "北京" },
  { token: "西单", canonical: "北京" },
  { token: "王府井", canonical: "北京" },
  { token: "南锣鼓巷", canonical: "北京" },
  { token: "后海", canonical: "北京" },
  { token: "什刹海", canonical: "北京" },
  { token: "颐和园", canonical: "北京" },
  { token: "故宫", canonical: "北京" },
  { token: "天安门", canonical: "北京" },
  { token: "海淀", canonical: "北京" },
  { token: "朝阳区", canonical: "北京" },
  // 上海商圈与地标
  { token: "陆家嘴", canonical: "上海" },
  { token: "静安寺", canonical: "上海" },
  { token: "新天地", canonical: "上海" },
  { token: "外滩", canonical: "上海" },
  { token: "徐家汇", canonical: "上海" },
  { token: "淮海路", canonical: "上海" },
  { token: "武康路", canonical: "上海" },
  { token: "安福路", canonical: "上海" },
  { token: "南京西路", canonical: "上海" },
  // 深圳 / 广州 / 杭州 / 成都 / 重庆 / 厦门 / 大理 / 昆明 / 台北 / 东京
  { token: "南山科技园", canonical: "深圳" },
  { token: "科技园", canonical: "深圳" },
  { token: "海岸城", canonical: "深圳" },
  { token: "蛇口", canonical: "深圳" },
  { token: "福田", canonical: "深圳" },
  { token: "华强北", canonical: "深圳" },
  { token: "珠江新城", canonical: "广州" },
  { token: "天河", canonical: "广州" },
  { token: "北京路", canonical: "广州" },
  { token: "太古汇", canonical: "广州" },
  { token: "西湖", canonical: "杭州" },
  { token: "武林广场", canonical: "杭州" },
  { token: "湖滨", canonical: "杭州" },
  { token: "钱江新城", canonical: "杭州" },
  { token: "太古里", canonical: "成都" },
  { token: "春熙路", canonical: "成都" },
  { token: "宽窄巷子", canonical: "成都" },
  { token: "锦里", canonical: "成都" },
  { token: "解放碑", canonical: "重庆" },
  { token: "洪崖洞", canonical: "重庆" },
  { token: "观音桥", canonical: "重庆" },
  { token: "鼓浪屿", canonical: "厦门" },
  { token: "曾厝垵", canonical: "厦门" },
  { token: "沙坡尾", canonical: "厦门" },
  { token: "洱海", canonical: "大理" },
  { token: "喜洲", canonical: "大理" },
  { token: "双廊", canonical: "大理" },
  { token: "滇池", canonical: "昆明" },
  { token: "翠湖", canonical: "昆明" },
  { token: "信义区", canonical: "台北" },
  { token: "西门町", canonical: "台北" },
  { token: "大安区", canonical: "台北" },
  { token: "永康街", canonical: "台北" },
  { token: "新宿", canonical: "东京" },
  { token: "涩谷", canonical: "东京" },
  { token: "银座", canonical: "东京" },
  { token: "表参道", canonical: "东京" },
  { token: "秋叶原", canonical: "东京" },
  { token: "浅草", canonical: "东京" },
  { token: "新街口", canonical: "南京" },
  { token: "夫子庙", canonical: "南京" },
  { token: "光谷", canonical: "武汉" },
  { token: "楚河汉街", canonical: "武汉" },
  { token: "大唐不夜城", canonical: "西安" },
  { token: "回民街", canonical: "西安" },
  { token: "五一广场", canonical: "长沙" },
  { token: "平江路", canonical: "苏州" },
];

const LOCAL_PLACE_CATEGORY_RE =
  /(日料店|日本料理|日料|寿司|刺身|居酒屋|烧鸟|拉面|寿喜烧|omakase|咖啡馆|咖啡店|咖啡|餐厅|饭店|餐馆|美食|小吃|火锅|烤肉|烧烤|烤鸭|粤菜|早茶|茶餐厅|川菜|湘菜|本帮菜|江浙菜|东北菜|西北菜|云南菜|潮汕牛肉|西餐|法餐|意餐|牛排|汉堡|披萨|面馆|米粉|甜品|奶茶|面包店|烘焙|酒吧|清吧|酒馆|bistro|茶馆|夜市|民宿|酒店|景点|博物馆|美术馆|书店|商场|温泉|洗浴)/i;

const LOCAL_RANKING_SIGNAL_RE =
  /附近|周边|评分|最好|高分|必吃|必去|推荐|探店|榜单|排行|口碑|大众点评|好吃|好玩|打卡|哪家|top\s*\d*/i;

/**
 * Extracts a specific commercial district / landmark mentioned in `text` (e.g. "中关村").
 */
export function extractDistrictOrLandmark(text: string): string | null {
  const lower = text.toLowerCase();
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
 * Extracts local dining / venue category keyword and detects whether the prompt
 * is asking for a local venue ranking / recommendation (e.g. "中关村附近评分最好的日料店").
 */
export function extractLocalPlaceCue(text: string): {
  keyword: string | null;
  district: string | null;
  isLocalRanking: boolean;
} {
  const m = text.match(LOCAL_PLACE_CATEGORY_RE);
  const keyword = m?.[1] ?? null;
  const district = extractDistrictOrLandmark(text);
  const hasRankingSignal = LOCAL_RANKING_SIGNAL_RE.test(text);
  const hasLocationCue =
    Boolean(district) || extractKnownCities(text, 1).length > 0;
  const isLocalRanking = Boolean(
    hasLocationCue &&
      (keyword ? hasRankingSignal || Boolean(district) : false),
  );
  return { keyword, district, isLocalRanking };
}

/**
 * Extracts all known cities mentioned in `text` (including hot commercial districts
 * mapped to their parent city, e.g. "中关村" -> "北京"), ordered by first appearance
 * position (so "昆明还是厦门" yields ["昆明", "厦门"]).
 */
export function extractKnownCities(text: string, maxCities = 4): string[] {
  const lower = text.toLowerCase();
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
