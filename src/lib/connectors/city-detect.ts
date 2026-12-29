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

/**
 * Extracts all known cities mentioned in `text`, ordered by their first appearance
 * position (so "昆明还是厦门" yields ["昆明", "厦门"] instead of dropping 昆明).
 */
export function extractKnownCities(text: string, maxCities = 4): string[] {
  const lower = text.toLowerCase();
  const hits: Array<{ canonical: string; index: number }> = [];
  const seen = new Set<string>();

  for (const entry of KNOWN_CITY_ALIASES) {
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
