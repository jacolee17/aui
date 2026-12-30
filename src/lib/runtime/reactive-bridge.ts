import type { WidgetSpec } from "@/lib/schemas/widgets";

export interface ReactiveWidgetMeta {
  totalCount: number;
  visibleCount: number;
  activeSortLabel?: string;
  activeFilterTokens: string[];
  emptyByFilter: boolean;
  filterStateKeys: string[];
}

export interface ReactiveResolveResult {
  data: Record<string, unknown>;
  meta: ReactiveWidgetMeta | null;
}

export interface SortDirective {
  metric: "rating" | "price" | "distance";
  direction: "asc" | "desc";
  label: string;
}

export interface PriceRangeDirective {
  min?: number;
  max?: number;
  label: string;
}

const NON_FILTER_VALUES = new Set([
  "",
  "all",
  "全部",
  "全部类型",
  "全部预算",
  "全部城市",
  "全部日期",
  "全部项目",
  "全部维度",
  "不限",
  "default",
  "默认",
  "综合",
  "综合排序",
  "对比",
  "横评",
  "双城",
  "两地",
  "两地对比",
  "总览",
  "全览",
  "both",
  "compare",
  "overview",
  "all_days",
  "all_cities",
  "any",
  "*",
]);

const FILTER_META_KEYS = [
  "category",
  "tab",
  "day",
  "track",
  "group",
  "stage",
  "mode",
  "tag",
  "type",
  "cuisine",
  "district",
  "area",
] as const;

function asRecordArray(val: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(val)) return [];
  return val.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item),
  );
}

/**
 * Detects a deterministic sort command from an active toggle/filter token
 * (e.g. "评分优先", "人均从低到高", "人均从高到低", "距离最近").
 */
export function detectSortDirective(token: string): SortDirective | null {
  const clean = token.trim();
  if (!clean) return null;

  // Rating / reputation sorting
  if (/(评分|口碑|好评|星级|推荐度|高分|rating|score)/i.test(clean)) {
    const isAsc = /(从低到高|升序|由低到高|低分|asc)/i.test(clean);
    return {
      metric: "rating",
      direction: isAsc ? "asc" : "desc",
      label: clean,
    };
  }

  // Price descending
  if (
    /(人均从高到低|价格从高到低|高价优先|高端优先|由高到低|高到低|降序|price[_-]?desc)/i.test(
      clean,
    ) ||
    (/(人均|价格|预算|消费)/i.test(clean) && /(高到低|从高|高端|奢华|贵)/i.test(clean))
  ) {
    return {
      metric: "price",
      direction: "desc",
      label: clean,
    };
  }

  // Price ascending (including concise "人均优先" / "人均最低" / "性价比")
  if (
    /(人均从低到高|价格从低到高|人均最低|价格最低|低价优先|性价比|实惠|由低到高|低到高|升序|price[_-]?asc|cheap)/i.test(
      clean,
    ) ||
    /^(人均|价格|消费|预算)(优先|排序|最低)?$/i.test(clean) ||
    (/(人均|价格|消费)/i.test(clean) && /(低到高|从低|最低|便宜|省钱)/i.test(clean))
  ) {
    return {
      metric: "price",
      direction: "asc",
      label: clean,
    };
  }

  // Distance ascending
  if (/(距离最近|距离优先|离我最近|步行最近|就近|distance|nearest)/i.test(clean)) {
    return {
      metric: "distance",
      direction: "asc",
      label: clean,
    };
  }

  return null;
}

/**
 * Detects a numeric price/budget range filter from a token
 * (e.g. "300元以下", "100-300元", "500元以上", "200以内").
 */
export function detectPriceRangeDirective(
  token: string,
): PriceRangeDirective | null {
  const clean = token.trim();
  if (!clean) return null;

  if (/^(免费|0元|免费入场)$/.test(clean)) {
    return { min: 0, max: 0, label: clean };
  }

  // Explicit range: "100-300元", "¥150~300", "200至500"
  // Guard against calendar dates like "01-01", "12-30", "元旦 (01-01)", "今日 (12-30)", "2026-12-30"
  const hasCurrencyCue = /(?:¥|￥|人均|预算|消费|价格|价位|\d\s*元(?!旦|年|宵)|元\/人|块|\/人)/i.test(clean);
  const looksLikeDateText =
    /(?:今日|今天|明日|明天|后日|后天|元旦|日期|周[一二三四五六日天]|星期|\d{4}[-/.]\d{1,2})/.test(
      clean,
    );
  const rangeMatch = clean.match(
    /(?:¥|￥|人均|预算)?\s*(\d{2,5})\s*[-~～至到]\s*(?:¥|￥)?\s*(\d{2,5})\s*(?:元|块|\/人)?/,
  );
  if (rangeMatch && (hasCurrencyCue || !looksLikeDateText)) {
    const rawA = rangeMatch[1];
    const rawB = rangeMatch[2];
    const a = Number(rawA);
    const b = Number(rawB);
    const zeroPaddedDate = /^0\d$/.test(rawA) || /^0\d$/.test(rawB);
    const looksLikeMonthDay = !hasCurrencyCue && (zeroPaddedDate || a < 20 || b <= a);
    if (!looksLikeMonthDay && Number.isFinite(a) && Number.isFinite(b)) {
      return { min: Math.min(a, b), max: Math.max(a, b), label: clean };
    }
  }

  // Upper bound: "300元以下", "200以内", "≤300", "<300", "低于300", "不超过250"
  const maxMatch =
    clean.match(
      /(?:¥|￥|人均|预算)?\s*(\d{2,5})\s*(?:元|块|\/人)?\s*(?:以下|以内|及以下)/,
    ) ??
    clean.match(
      /(?:≤|<=|<|低于|不超过|小于)\s*(?:¥|￥)?\s*(\d{2,5})\s*(?:元|块|\/人)?/,
    );
  if (maxMatch) {
    const max = Number(maxMatch[1]);
    if (Number.isFinite(max)) return { max, label: clean };
  }

  // Lower bound: "500元以上", "300+", "≥400", ">300", "高于300"
  const minMatch =
    clean.match(
      /(?:¥|￥|人均|预算)?\s*(\d{2,5})\s*(?:元|块|\/人)?\s*(?:以上|及以上|\+|起)/,
    ) ??
    clean.match(
      /(?:≥|>=|>|高于|超过|大于)\s*(?:¥|￥)?\s*(\d{2,5})\s*(?:元|块|\/人)?/,
    );
  if (minMatch) {
    const min = Number(minMatch[1]);
    if (Number.isFinite(min)) return { min, label: clean };
  }

  return null;
}

/**
 * Extracts a numeric rating (typically 0–5 scale, or 0–10) from free text.
 */
export function extractNumericRating(text: string): number | null {
  if (!text) return null;
  const labeled =
    text.match(/(?:评分|口碑|星级|★|⭐)\s*[:：]?\s*(\d(?:\.\d{1,2})?)/i) ??
    text.match(/(\d(?:\.\d{1,2})?)\s*(?:分|★|⭐|\/5|星)/);
  if (labeled) {
    const n = Number(labeled[1]);
    if (Number.isFinite(n) && n > 0 && n <= 10) return n;
  }
  const bare = text.trim().match(/^([345](?:\.\d{1,2})?)$/);
  if (bare) {
    const n = Number(bare[1]);
    if (Number.isFinite(n) && n <= 5) return n;
  }
  return null;
}

/**
 * Extracts a numeric price (in currency units, averaging explicit ranges) from free text.
 */
export function extractNumericPrice(text: string): number | null {
  if (!text) return null;
  // Range with currency cue: "¥150-220", "人均180~260", "150-200元"
  const rangeCurrency =
    text.match(/(?:¥|￥|人均|约|价格|消费)\s*(\d{2,5})\s*[-~～]\s*(\d{2,5})/) ??
    text.match(/(\d{2,5})\s*[-~～]\s*(\d{2,5})\s*(?:元|块|\/人)/);
  if (rangeCurrency) {
    const a = Number(rangeCurrency[1]);
    const b = Number(rangeCurrency[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) return (a + b) / 2;
  }

  // Single value with explicit currency / per-capita cue
  const singleCurrency =
    text.match(/(?:¥|￥|RMB|CNY)\s*(\d{1,6}(?:\.\d+)?)/i) ??
    text.match(/(?:人均|约|均价|消费|价格|客单)\s*[:：约]?\s*(?:¥|￥)?\s*(\d{2,6})/) ??
    text.match(/(\d{2,6})\s*(?:元\/人|元|块|\/人)/);
  if (singleCurrency) {
    const n = Number(singleCurrency[1]);
    if (Number.isFinite(n)) return n;
  }

  // Free entry
  if (/免费/.test(text)) return 0;

  return null;
}

/**
 * Extracts a numeric distance in meters from free text (e.g. "350m", "1.2km", "步行5分钟").
 */
export function extractNumericDistanceMeters(text: string): number | null {
  if (!text) return null;
  const kmMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:km|公里|千米)/i);
  if (kmMatch) {
    const n = Number(kmMatch[1]);
    if (Number.isFinite(n)) return n * 1000;
  }
  const mMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:m|米)(?![a-zA-Z])/i);
  if (mMatch) {
    const n = Number(mMatch[1]);
    if (Number.isFinite(n)) return n;
  }
  const walkMatch = text.match(/步行\s*(?:约)?\s*(\d+)\s*分钟/);
  if (walkMatch) {
    const mins = Number(walkMatch[1]);
    if (Number.isFinite(mins)) return mins * 80;
  }
  return null;
}

function collectItemText(item: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of [
    "dimension",
    "label",
    "title",
    "subtitle",
    "badge",
    "meta",
    "category",
    "note",
    "location",
    "value",
  ]) {
    const v = item[key];
    if (typeof v === "string" || typeof v === "number") {
      parts.push(String(v));
    }
  }
  if (Array.isArray(item.values)) {
    for (const v of item.values) {
      if (v !== null && v !== undefined) parts.push(String(v));
    }
  }
  if (Array.isArray(item.tags)) {
    for (const t of item.tags) {
      if (t !== null && t !== undefined) parts.push(String(t));
    }
  }
  return parts.join(" ");
}

function extractMetricForItem(
  item: Record<string, unknown>,
  metric: SortDirective["metric"],
  tableColumnIndices?: { ratingCol: number; priceCol: number; distCol: number },
): number | null {
  // Prefer explicit numeric fields if present
  if (metric === "rating" && typeof item.rating === "number") return item.rating;
  if (metric === "price" && typeof item.price === "number") return item.price;
  if (metric === "distance" && typeof item.distance === "number") return item.distance;

  // Prefer column-aligned cell in comparison_table rows
  if (tableColumnIndices && Array.isArray(item.values)) {
    const values = item.values.map((v) => String(v ?? ""));
    const colIdx =
      metric === "rating"
        ? tableColumnIndices.ratingCol
        : metric === "price"
          ? tableColumnIndices.priceCol
          : tableColumnIndices.distCol;
    if (colIdx >= 0 && colIdx < values.length) {
      const cell = values[colIdx];
      const parsed =
        metric === "rating"
          ? extractNumericRating(cell)
          : metric === "price"
            ? extractNumericPrice(cell) ??
              (() => {
                const bare = cell.trim().match(/^(\d{2,5})$/);
                return bare ? Number(bare[1]) : null;
              })()
            : extractNumericDistanceMeters(cell);
      if (parsed !== null) return parsed;
    }
  }

  const combined = collectItemText(item);
  if (metric === "rating") return extractNumericRating(combined);
  if (metric === "price") return extractNumericPrice(combined);
  return extractNumericDistanceMeters(combined);
}

function detectTableColumnIndices(columns: unknown): {
  ratingCol: number;
  priceCol: number;
  distCol: number;
} {
  if (!Array.isArray(columns)) {
    return { ratingCol: -1, priceCol: -1, distCol: -1 };
  }
  // Note: row.values starts at column index 1 (column 0 is row.dimension)
  let ratingCol = -1;
  let priceCol = -1;
  let distCol = -1;
  columns.slice(1).forEach((col, vIdx) => {
    const text = String(col ?? "");
    if (ratingCol < 0 && /(评分|口碑|星级|推荐|rating|score)/i.test(text)) {
      ratingCol = vIdx;
    }
    if (priceCol < 0 && /(人均|价格|消费|预算|价位|price|cost)/i.test(text)) {
      priceCol = vIdx;
    }
    if (distCol < 0 && /(距离|位置|步行|路程|distance)/i.test(text)) {
      distCol = vIdx;
    }
  });
  return { ratingCol, priceCol, distCol };
}

const FILTER_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["1/1", "01/01", "1-1", "01-01", "1月1日", "1月1号", "元旦", "新年"],
  ["今日", "今天", "当日", "实况", "当前", "实时", "today", "now"],
  ["明日", "明天", "次日", "tomorrow"],
  ["后日", "后天"],
  ["周末", "周六", "周日", "双休", "weekend"],
  ["工作日", "平日", "weekday"],
  ["室内", "馆内", "indoor"],
  ["户外", "室外", "outdoor"],
];

/**
 * Expands a filter/toggle token into equivalent date/temporal/mode synonyms
 * (e.g. `"1/1"` <-> `"元旦"` / `"1月1日"`, `"今日"` <-> `"实况"` / `"今天"`),
 * plus dynamic M/D <-> M月D日 normalization.
 */
export function expandFilterTokenSynonyms(tokenLower: string): string[] {
  const clean = tokenLower.trim().toLowerCase();
  if (!clean) return [];
  const out = new Set<string>([clean]);

  for (const group of FILTER_SYNONYM_GROUPS) {
    if (group.some((alias) => clean === alias || (clean.length >= 2 && clean.includes(alias)))) {
      for (const alias of group) out.add(alias);
    }
  }

  // Dynamic M/D or M-D or M月D日/号 equivalence (e.g. 12/30 <-> 12月30日)
  const mdMatch =
    clean.match(/^0?(\d{1,2})[/-]0?(\d{1,2})$/) ??
    clean.match(/^0?(\d{1,2})月0?(\d{1,2})[日号]?$/);
  if (mdMatch) {
    const m = Number(mdMatch[1]);
    const d = Number(mdMatch[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const mm = String(m).padStart(2, "0");
      const dd = String(d).padStart(2, "0");
      out.add(`${m}/${d}`);
      out.add(`${mm}/${dd}`);
      out.add(`${m}-${d}`);
      out.add(`${mm}-${dd}`);
      out.add(`${m}月${d}日`);
      out.add(`${m}月${d}号`);
    }
  }

  return Array.from(out);
}

function tokenMatchesText(haystackLower: string, synonyms: readonly string[]): boolean {
  return synonyms.some(
    (syn) => syn.length >= 2 && haystackLower.includes(syn),
  );
}

function itemMatchesFilterToken(
  item: Record<string, unknown>,
  tokenLower: string,
): { hasMeta: boolean; matched: boolean; textMatched: boolean } {
  const synonyms = expandFilterTokenSynonyms(tokenLower);
  let hasMeta = false;
  for (const key of FILTER_META_KEYS) {
    const v = item[key];
    if (typeof v === "string" && v.trim()) {
      hasMeta = true;
      const vl = v.trim().toLowerCase();
      if (
        synonyms.some(
          (syn) => vl === syn || vl.includes(syn) || (vl.length >= 2 && syn.includes(vl)),
        )
      ) {
        return { hasMeta: true, matched: true, textMatched: true };
      }
    }
  }
  if (Array.isArray(item.tags) && item.tags.length > 0) {
    const tagStrings = item.tags
      .map((t) => String(t ?? "").trim().toLowerCase())
      .filter(Boolean);
    if (tagStrings.length > 0) {
      hasMeta = true;
      if (
        tagStrings.some((ts) =>
          synonyms.some(
            (syn) => ts === syn || ts.includes(syn) || (ts.length >= 2 && syn.includes(ts)),
          ),
        )
      ) {
        return { hasMeta: true, matched: true, textMatched: true };
      }
    }
  }

  // Fallback full-item text match (e.g. "1/1" -> "元旦", "今日" -> "实况", "居酒屋", "Omakase")
  const combinedLower = collectItemText(item).toLowerCase();
  const textMatched = tokenMatchesText(combinedLower, synonyms);
  return { hasMeta, matched: false, textMatched };
}

/**
 * Normalizes an item/shop/spot title into a clean comparison token so clicking a row
 * in `comparison_table`, a card in `item_card_grid`, a frame in `media_gallery`, or
 * a pin in `map_route_placeholder` highlights the matching entity across sibling widgets.
 */
export function normalizeEntityToken(text: string): string {
  return text
    .trim()
    .replace(/^(?:top\s*\d+|no\.?\s*\d+|#\d+|\d+\s*[.、)\]]|[①②③④⑤⑥⑦⑧⑨⑩])\s*/i, "")
    .replace(/[（(][^）)]{1,18}[）)]/g, "")
    .replace(/[·•・\s\-—_'"“”‘’【】[\]《》]/g, "")
    .toLowerCase();
}

/**
 * Returns true if `focusedEntity` refers to the same item/place/entity as any candidate string.
 */
export function matchesFocusedEntity(
  focusedEntity: string | null | undefined,
  candidates: Array<string | undefined | null>,
): boolean {
  if (!focusedEntity) return false;
  const targetNorm = normalizeEntityToken(focusedEntity);
  if (targetNorm.length < 2) return false;

  for (const cand of candidates) {
    if (!cand) continue;
    const candNorm = normalizeEntityToken(cand);
    if (candNorm.length < 2) continue;
    if (candNorm === targetNorm) return true;
    const shorter = Math.min(candNorm.length, targetNorm.length);
    const hasCjk = /[\u4e00-\u9fff]/.test(targetNorm) || /[\u4e00-\u9fff]/.test(candNorm);
    const minOverlap = hasCjk ? 2 : 3;
    if (shorter >= minOverlap && (candNorm.includes(targetNorm) || targetNorm.includes(candNorm))) {
      return true;
    }
  }
  return false;
}

/**
 * Apple HIG Single-Selection Focus Matcher for collections/tables:
 * If ANY peer item in the same widget has an exact normalized title match for `focusedEntity`
 * (e.g. "厦门" vs "厦门实况"), ONLY exact-matching items highlight — preventing false double-selection
 * while keeping fuzzy substring matching intact for cross-widget highlighting (e.g. table -> map pin).
 */
export function matchesFocusedEntityInCollection(
  focusedEntity: string | null | undefined,
  itemPrimaryTitle: string,
  candidates: Array<string | undefined | null>,
  peerPrimaryTitles: readonly string[],
): boolean {
  if (!focusedEntity) return false;
  const targetNorm = normalizeEntityToken(focusedEntity);
  if (targetNorm.length < 2) return false;

  const hasExactPeer = peerPrimaryTitles.some(
    (peer) => normalizeEntityToken(peer) === targetNorm,
  );
  if (hasExactPeer) {
    return normalizeEntityToken(itemPrimaryTitle) === targetNorm;
  }
  return matchesFocusedEntity(focusedEntity, candidates);
}

const WIDGET_PAYLOAD_FIELD_MARKERS = new Set([
  "metrics",
  "rows",
  "columns",
  "items",
  "series",
  "legend",
  "segments",
  "pairs",
  "heading",
  "bullets",
  "conclusion",
  "message",
  "severity",
  "stops",
  "groups",
  "events",
  "rings",
  "title",
  "subtitle",
]);

function isPlainObjectRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function looksLikeWidgetPayload(obj: Record<string, unknown>): boolean {
  return Object.keys(obj).some((k) => WIDGET_PAYLOAD_FIELD_MARKERS.has(k));
}

interface ResolvedControlToken {
  key: string;
  rawValue: string;
  displayLabel: string;
  synonyms: string[];
  isNonFilter: boolean;
}

/**
 * Maps `(stateKey, optionValue)` -> `optionLabel` across all interactive controls in `allWidgetData`
 * so English slug state values (e.g. `city="kunming"`, `date="jan1"`, `sort="price_asc"`)
 * seamlessly resolve against Chinese views keys, table columns, chart legends, and list items.
 */
function buildControlOptionLabelMap(
  allWidgets: WidgetSpec[],
  allWidgetData?: Record<string, Record<string, unknown>>,
): Map<string, Map<string, string>> {
  const result = new Map<string, Map<string, string>>();
  if (!allWidgetData) return result;

  const recordOption = (key: string, value: string, label: string) => {
    const cleanKey = key.trim();
    const cleanVal = value.trim();
    const cleanLabel = label.trim();
    if (!cleanKey || !cleanVal || !cleanLabel) return;
    let map = result.get(cleanKey);
    if (!map) {
      map = new Map<string, string>();
      result.set(cleanKey, map);
    }
    map.set(cleanVal.toLowerCase(), cleanLabel);
  };

  for (const w of allWidgets) {
    const payload = allWidgetData[w.id];
    if (!isPlainObjectRecord(payload)) continue;
    const candidateKeys = new Set<string>(w.writesState);
    if (typeof payload.stateKey === "string" && payload.stateKey.trim()) {
      candidateKeys.add(payload.stateKey.trim());
    }

    if (w.componentType === "segmented_toggle" && Array.isArray(payload.options)) {
      for (const k of candidateKeys) {
        for (const opt of asRecordArray(payload.options)) {
          const v = String(opt.value ?? opt.id ?? "").trim();
          const l = String(opt.label ?? opt.title ?? v).trim();
          recordOption(k, v, l);
        }
      }
    } else if (w.componentType === "tab_switcher" && Array.isArray(payload.tabs)) {
      for (const k of candidateKeys) {
        for (const tab of asRecordArray(payload.tabs)) {
          const v = String(tab.id ?? tab.value ?? "").trim();
          const l = String(tab.label ?? tab.title ?? v).trim();
          recordOption(k, v, l);
        }
      }
    } else if (w.componentType === "filter_bar" && Array.isArray(payload.facets)) {
      asRecordArray(payload.facets).forEach((facet, idx) => {
        const keys = new Set<string>();
        if (typeof facet.key === "string" && facet.key.trim()) {
          keys.add(facet.key.trim());
        }
        if (w.writesState[idx]) keys.add(w.writesState[idx]);
        for (const k of keys) {
          for (const opt of asRecordArray(facet.options)) {
            const v = String(opt.value ?? opt.id ?? "").trim();
            const l = String(opt.label ?? opt.title ?? v).trim();
            recordOption(k, v, l);
          }
        }
      });
    } else if (w.componentType === "date_time_picker" && Array.isArray(payload.quickPresets)) {
      for (const k of candidateKeys) {
        for (const preset of asRecordArray(payload.quickPresets)) {
          const v = String(preset.value ?? "").trim();
          const l = String(preset.label ?? v).trim();
          recordOption(k, v, l);
        }
      }
    } else if (w.componentType === "form_group" && Array.isArray(payload.fields)) {
      for (const field of asRecordArray(payload.fields)) {
        const fk = typeof field.key === "string" ? field.key.trim() : "";
        if (!fk || !Array.isArray(field.options)) continue;
        for (const opt of asRecordArray(field.options)) {
          const v = String(opt.value ?? "").trim();
          const l = String(opt.label ?? v).trim();
          recordOption(fk, v, l);
        }
      }
    }
  }

  return result;
}

function buildResolvedToken(
  key: string,
  rawValue: string,
  labelMap: Map<string, Map<string, string>>,
): ResolvedControlToken {
  const cleanVal = rawValue.trim();
  const label =
    labelMap.get(key)?.get(cleanVal.toLowerCase()) ?? cleanVal;
  const synSet = new Set<string>();
  for (const s of expandFilterTokenSynonyms(cleanVal.toLowerCase())) {
    synSet.add(s);
  }
  if (label.toLowerCase() !== cleanVal.toLowerCase()) {
    for (const s of expandFilterTokenSynonyms(label.toLowerCase())) {
      synSet.add(s);
    }
  }
  const isNonFilter =
    NON_FILTER_VALUES.has(cleanVal.toLowerCase()) ||
    NON_FILTER_VALUES.has(label.toLowerCase());
  return {
    key,
    rawValue: cleanVal,
    displayLabel: label,
    synonyms: Array.from(synSet),
    isNonFilter,
  };
}

function scoreKeyMatchAgainstToken(
  mapKeyLower: string,
  token: ResolvedControlToken,
): number {
  const rawLower = token.rawValue.toLowerCase();
  const labelLower = token.displayLabel.toLowerCase();
  if (mapKeyLower === rawLower || mapKeyLower === labelLower) return 100;
  if (token.synonyms.some((syn) => mapKeyLower === syn)) return 90;
  if (
    (rawLower.length >= 2 && mapKeyLower.includes(rawLower)) ||
    (labelLower.length >= 2 && mapKeyLower.includes(labelLower))
  ) {
    return 70;
  }
  if (
    token.synonyms.some(
      (syn) =>
        syn.length >= 2 &&
        (mapKeyLower.includes(syn) || (mapKeyLower.length >= 2 && syn.includes(mapKeyLower))),
    )
  ) {
    return 55;
  }
  if (
    mapKeyLower.length >= 2 &&
    (rawLower.includes(mapKeyLower) || labelLower.includes(mapKeyLower))
  ) {
    return 45;
  }
  return 0;
}

/**
 * Multi-key, composite-key, and 2-level nested resolver for `views` / `byState` / `days` / `routes`.
 * Fixes the classic 2-toggle bug where a panel reading `[k1, k2]` had its `views` keyed by `k2`,
 * composite `"v1_v2"`, or nested `views[v1][v2]`.
 */
function resolveMappedSlice(
  mapObj: Record<string, unknown>,
  candidateTokens: ResolvedControlToken[],
): { matchedValue: unknown; consumedKeys: string[]; matched: boolean } {
  const keys = Object.keys(mapObj);
  if (keys.length === 0) {
    return { matchedValue: undefined, consumedKeys: [], matched: false };
  }

  const nonEmptyTokens = candidateTokens.filter((t) => t.rawValue.length > 0);

  // 1. Composite-key match: check if any map key matches ≥2 candidate toggles simultaneously
  // (e.g. "kunming_jan1", "昆明_元旦", "厦门|今日", "元旦-昆明")
  if (nonEmptyTokens.length >= 2) {
    let bestCompositeKey: string | null = null;
    let bestMatchedTokens: ResolvedControlToken[] = [];
    let bestCompositeScore = 0;

    for (const k of keys) {
      const kl = k.toLowerCase();
      const hits: ResolvedControlToken[] = [];
      let totalScore = 0;
      for (const tok of nonEmptyTokens) {
        const sc = scoreKeyMatchAgainstToken(kl, tok);
        if (sc >= 55) {
          hits.push(tok);
          totalScore += sc;
        }
      }
      if (
        hits.length >= 2 &&
        (hits.length > bestMatchedTokens.length ||
          (hits.length === bestMatchedTokens.length && totalScore > bestCompositeScore))
      ) {
        bestCompositeKey = k;
        bestMatchedTokens = hits;
        bestCompositeScore = totalScore;
      }
    }

    if (bestCompositeKey !== null) {
      return {
        matchedValue: mapObj[bestCompositeKey],
        consumedKeys: bestMatchedTokens.map((t) => t.key),
        matched: true,
      };
    }
  }

  // 2. Single-key match across ALL candidate keys (not only readsState[0]!)
  let bestKey: string | null = null;
  let bestToken: ResolvedControlToken | null = null;
  let bestScore = 0;

  for (let tIdx = 0; tIdx < nonEmptyTokens.length; tIdx += 1) {
    const tok = nonEmptyTokens[tIdx];
    for (const k of keys) {
      const sc = scoreKeyMatchAgainstToken(k.toLowerCase(), tok);
      // Slight tie-breaker favoring earlier declared candidate keys
      const weighted = sc > 0 ? sc * 10 - tIdx : 0;
      if (weighted > bestScore) {
        bestScore = weighted;
        bestKey = k;
        bestToken = tok;
      }
    }
  }

  if (bestKey !== null && bestToken !== null) {
    const firstSlice = mapObj[bestKey];
    const consumedKeys = [bestToken.key];

    // 3. Nested 2-level views support: e.g. views["昆明"]["元旦"] -> payload
    if (
      isPlainObjectRecord(firstSlice) &&
      !looksLikeWidgetPayload(firstSlice) &&
      nonEmptyTokens.length >= 2
    ) {
      const remainingTokens = nonEmptyTokens.filter((t) => t.key !== bestToken!.key);
      const nested = resolveMappedSlice(firstSlice, remainingTokens);
      if (nested.matched && nested.matchedValue !== undefined) {
        return {
          matchedValue: nested.matchedValue,
          consumedKeys: [...consumedKeys, ...nested.consumedKeys],
          matched: true,
        };
      }
      // Even if remaining token didn't match, descend into first leaf if it's a payload
      const firstNested = Object.values(firstSlice)[0];
      if (isPlainObjectRecord(firstNested) && looksLikeWidgetPayload(firstNested)) {
        return { matchedValue: firstNested, consumedKeys, matched: true };
      }
    }

    return { matchedValue: firstSlice, consumedKeys, matched: true };
  }

  return { matchedValue: Object.values(mapObj)[0], consumedKeys: [], matched: false };
}

function itemMatchesResolvedToken(
  item: Record<string, unknown>,
  token: ResolvedControlToken,
): { hasMeta: boolean; matched: boolean; textMatched: boolean } {
  const resVal = itemMatchesFilterToken(item, token.rawValue.toLowerCase());
  if (resVal.matched) return resVal;
  if (token.displayLabel.toLowerCase() !== token.rawValue.toLowerCase()) {
    const resLabel = itemMatchesFilterToken(item, token.displayLabel.toLowerCase());
    if (resLabel.matched) return resLabel;
    return {
      hasMeta: resVal.hasMeta || resLabel.hasMeta,
      matched: false,
      textMatched: resVal.textMatched || resLabel.textMatched,
    };
  }
  return resVal;
}

/**
 * Resolves declarative cross-widget reactivity on display widgets (including multi-toggle × multi-panel):
 * 1. Multi-key / composite / nested `views` / `byState` / `days` / `routes` slice switching.
 * 2. Entity-column slicing on `comparison_table` (`columns: ["维度", "昆明", "厦门"]`).
 * 3. Dual-series legend slicing & x-axis filtering on `bar_line_chart`.
 * 4. Numeric price/budget range filtering (e.g. "300元以下", "100-300元").
 * 5. Category / tag / text filtering across tables, card grids, KPIs, galleries, timelines, maps, briefs & details.
 * 6. Deterministic live sorting (rating desc, price asc/desc, distance asc).
 */
export function resolveReactiveWidgetData(
  widget: WidgetSpec,
  rawData: Record<string, unknown>,
  state: Record<string, unknown>,
  allWidgets: WidgetSpec[],
  allWidgetData?: Record<string, Record<string, unknown>>,
  handledByComputeKeys?: ReadonlySet<string>,
): ReactiveResolveResult {
  let resolved: Record<string, unknown> = rawData;
  const labelMap = buildControlOptionLabelMap(allWidgets, allWidgetData);

  const explicitControlWriteKeys = new Set<string>();
  for (const w of allWidgets) {
    if (
      w.componentType === "tab_switcher" ||
      w.componentType === "filter_bar" ||
      w.componentType === "segmented_toggle" ||
      w.componentType === "date_time_picker"
    ) {
      for (const wk of w.writesState) explicitControlWriteKeys.add(wk);
      const p = allWidgetData?.[w.id];
      if (isPlainObjectRecord(p) && typeof p.stateKey === "string" && p.stateKey.trim()) {
        explicitControlWriteKeys.add(p.stateKey.trim());
      }
      if (isPlainObjectRecord(p) && Array.isArray(p.facets)) {
        for (const f of asRecordArray(p.facets)) {
          if (typeof f.key === "string" && f.key.trim()) {
            explicitControlWriteKeys.add(f.key.trim());
          }
        }
      }
    }
  }

  // Build ordered candidate keys for mapped views (explicit stateKey -> all readsState -> fallback control keys)
  const viewCandidateKeys: string[] = [];
  const pushViewKey = (k: unknown) => {
    if (
      typeof k === "string" &&
      k.trim() &&
      !viewCandidateKeys.includes(k.trim()) &&
      !handledByComputeKeys?.has(k.trim())
    ) {
      viewCandidateKeys.push(k.trim());
    }
  };
  pushViewKey(rawData.stateKey);
  for (const rk of widget.readsState) pushViewKey(rk);
  for (const ck of explicitControlWriteKeys) pushViewKey(ck);

  const viewCandidateTokens: ResolvedControlToken[] = viewCandidateKeys
    .map((k) => {
      const v = state[k];
      if (typeof v === "string" || typeof v === "number") {
        return buildResolvedToken(k, String(v), labelMap);
      }
      return null;
    })
    .filter((t): t is ResolvedControlToken => t !== null);

  const consumedByViews = new Set<string>();

  // 1A. Declarative views / byState slice switching (supports multi-toggle, composite & nested keys)
  const viewsMap =
    isPlainObjectRecord(rawData.views)
      ? rawData.views
      : isPlainObjectRecord(rawData.byState)
        ? rawData.byState
        : null;

  if (viewsMap) {
    const { matchedValue, consumedKeys, matched } = resolveMappedSlice(
      viewsMap,
      viewCandidateTokens,
    );
    for (const ck of consumedKeys) consumedByViews.add(ck);
    const hasOwnContent = looksLikeWidgetPayload(rawData);
    if (isPlainObjectRecord(matchedValue) && (matched || !hasOwnContent)) {
      resolved = {
        ...rawData,
        ...matchedValue,
      };
    }
  }

  // 1B. Timeline `days` map resolution (so a 2nd toggle can also filter `items` after day selection)
  if (
    widget.componentType === "timeline_schedule" &&
    isPlainObjectRecord(resolved.days)
  ) {
    const remainingForDays = viewCandidateTokens.filter(
      (t) => !consumedByViews.has(t.key),
    );
    const { matchedValue, consumedKeys, matched } = resolveMappedSlice(
      resolved.days,
      remainingForDays.length > 0 ? remainingForDays : viewCandidateTokens,
    );
    for (const ck of consumedKeys) consumedByViews.add(ck);
    const dayItems = Array.isArray(matchedValue)
      ? matchedValue
      : isPlainObjectRecord(matchedValue) && Array.isArray(matchedValue.items)
        ? matchedValue.items
        : null;
    const hasExistingItems =
      Array.isArray(resolved.items) && resolved.items.length > 0;
    if (dayItems && dayItems.length > 0 && (matched || !hasExistingItems)) {
      resolved = { ...resolved, items: dayItems };
    }
  }

  // 1C. Map `routes` map resolution (so a 2nd toggle can also filter `stops` after route/day selection)
  if (
    widget.componentType === "map_route_placeholder" &&
    isPlainObjectRecord(resolved.routes)
  ) {
    const remainingForRoutes = viewCandidateTokens.filter(
      (t) => !consumedByViews.has(t.key),
    );
    const { matchedValue, consumedKeys, matched } = resolveMappedSlice(
      resolved.routes,
      remainingForRoutes.length > 0 ? remainingForRoutes : viewCandidateTokens,
    );
    for (const ck of consumedKeys) consumedByViews.add(ck);
    const routeStops = Array.isArray(matchedValue)
      ? matchedValue
      : isPlainObjectRecord(matchedValue) && Array.isArray(matchedValue.stops)
        ? matchedValue.stops
        : null;
    const hasExistingStops =
      Array.isArray(resolved.stops) && resolved.stops.length > 0;
    if (routeStops && routeStops.length > 0 && (matched || !hasExistingStops)) {
      resolved = { ...resolved, stops: routeStops };
    }
  }

  // 2. Collect active state tokens from declared `readsState` keys PLUS safe fallback scan
  // across `explicitControlWriteKeys` for display widgets (covers cases where Phase 2 forgot
  // to declare Toggle 2 in Panel 2's `readsState`, while preventing undeclared keys from
  // ever emptying an unrelated panel).
  const declaredKeySet = new Set<string>(widget.readsState);
  if (typeof rawData.stateKey === "string" && rawData.stateKey.trim()) {
    declaredKeySet.add(rawData.stateKey.trim());
  }
  const relevantKeys = new Set<string>(declaredKeySet);
  if (widget.interactionRole === "display") {
    for (const wk of explicitControlWriteKeys) {
      relevantKeys.add(wk);
    }
  }

  const SELECTION_ONLY_STATE_KEY_RE =
    /^(selected|active|focused|current)(shop|store|item|place|spot|restaurant|target|entity|media|card|row|stop)/i;

  const activeTokens: Array<ResolvedControlToken & { isDeclared: boolean }> = [];
  for (const key of relevantKeys) {
    if (consumedByViews.has(key)) continue;
    // Never double-filter a widget on a state key that dynamic `computeScript` already handles for this widget
    if (handledByComputeKeys?.has(key)) continue;
    // Skip row/pin selection state keys UNLESS an explicit toggle/tab/filter control writes that key
    if (SELECTION_ONLY_STATE_KEY_RE.test(key) && !explicitControlWriteKeys.has(key)) {
      continue;
    }
    const val = state[key];
    if (typeof val === "string") {
      const tok = buildResolvedToken(key, val, labelMap);
      if (tok.rawValue && !tok.isNonFilter) {
        activeTokens.push({
          ...tok,
          isDeclared: declaredKeySet.size === 0 || declaredKeySet.has(key),
        });
      }
    }
  }

  if (activeTokens.length === 0) {
    return { data: resolved, meta: null };
  }

  // Separate sort directives, price-range directives, and tag/entity filter tokens
  let sortDirective: SortDirective | null = null;
  const priceRangeDirectives: Array<{
    key: string;
    dir: PriceRangeDirective;
    isDeclared: boolean;
  }> = [];
  const tagFilterTokens: Array<ResolvedControlToken & { isDeclared: boolean }> = [];

  for (const tok of activeTokens) {
    const maybeSort =
      detectSortDirective(tok.rawValue) ??
      (tok.displayLabel !== tok.rawValue
        ? detectSortDirective(tok.displayLabel)
        : null);
    if (maybeSort) {
      if (!sortDirective || tok.isDeclared) {
        sortDirective = { ...maybeSort, label: tok.displayLabel };
      }
      continue;
    }
    const maybeRange =
      detectPriceRangeDirective(tok.rawValue) ??
      (tok.displayLabel !== tok.rawValue
        ? detectPriceRangeDirective(tok.displayLabel)
        : null);
    if (maybeRange) {
      priceRangeDirectives.push({
        key: tok.key,
        dir: { ...maybeRange, label: tok.displayLabel },
        isDeclared: tok.isDeclared,
      });
      continue;
    }
    tagFilterTokens.push(tok);
  }

  const appliedFilterTokens: string[] = [];
  const appliedFilterKeys = new Set<string>();
  const consumedTagKeys = new Set<string>();
  let structuralMutated = false;

  // 2B. Entity-Column Slicing on `comparison_table`
  // Supports both single-dimension columns (["维度", "昆明", "厦门"]) and multi-dimension columns
  // (["维度", "昆明今日", "昆明元旦", "厦门今日", "厦门元旦"]) across 2+ toggles.
  if (
    widget.componentType === "comparison_table" &&
    Array.isArray(resolved.columns) &&
    resolved.columns.length >= 3 &&
    Array.isArray(resolved.rows)
  ) {
    for (const tok of tagFilterTokens) {
      const cols = Array.isArray(resolved.columns)
        ? resolved.columns.map((c) => String(c ?? ""))
        : [];
      if (cols.length < 3) break;
      const entityCols = cols.slice(1);
      const matchedIndices: number[] = [];
      entityCols.forEach((colLabel, idx) => {
        if (scoreKeyMatchAgainstToken(colLabel.toLowerCase(), tok) >= 55) {
          matchedIndices.push(idx);
        }
      });
      if (matchedIndices.length >= 1 && matchedIndices.length < entityCols.length) {
        const nextCols = [cols[0], ...matchedIndices.map((i) => entityCols[i])];
        const origRows = asRecordArray(resolved.rows);
        const nextRows = origRows.map((row) => {
          const vals = Array.isArray(row.values) ? row.values : [];
          return {
            ...row,
            values: matchedIndices.map((i) => vals[i] ?? ""),
          };
        });
        resolved = {
          ...resolved,
          columns: nextCols,
          rows: nextRows,
          highlightCol: matchedIndices.length === 1 ? 1 : -1,
        };
        appliedFilterTokens.push(tok.displayLabel);
        appliedFilterKeys.add(tok.key);
        consumedTagKeys.add(tok.key);
        structuralMutated = true;
      }
    }
  }

  // 2C. Dual-Series Legend Slicing & X-Axis Filtering on `bar_line_chart`
  if (
    widget.componentType === "bar_line_chart" &&
    Array.isArray(resolved.series)
  ) {
    let series = asRecordArray(resolved.series);
    const origLen = series.length;
    const legend = Array.isArray(resolved.legend)
      ? resolved.legend.map((l) => String(l ?? ""))
      : [];
    const hasSecondary = series.some(
      (pt) => typeof pt.secondary === "number" && Number.isFinite(pt.secondary),
    );
    let nextLegend = legend;
    let chartChanged = false;

    for (const tok of tagFilterTokens) {
      if (hasSecondary && nextLegend.length >= 2) {
        const m0 = scoreKeyMatchAgainstToken(nextLegend[0].toLowerCase(), tok) >= 55;
        const m1 = scoreKeyMatchAgainstToken(nextLegend[1].toLowerCase(), tok) >= 55;
        if (m0 && !m1) {
          series = series.map((pt) => {
            const copy = { ...pt };
            delete copy.secondary;
            return copy;
          });
          nextLegend = [nextLegend[0]];
          appliedFilterTokens.push(tok.displayLabel);
          appliedFilterKeys.add(tok.key);
          consumedTagKeys.add(tok.key);
          chartChanged = true;
          continue;
        }
        if (m1 && !m0) {
          series = series.map((pt) => {
            const copy: Record<string, unknown> = {
              ...pt,
              value: pt.secondary ?? pt.value,
            };
            delete copy.secondary;
            return copy;
          });
          nextLegend = [nextLegend[1]];
          appliedFilterTokens.push(tok.displayLabel);
          appliedFilterKeys.add(tok.key);
          consumedTagKeys.add(tok.key);
          chartChanged = true;
          continue;
        }
      }

      // X-axis label filtering (e.g. selecting "1/1" / "元旦" narrows 3-day bars to matching date point)
      if (series.length >= 2) {
        const matchedPts = series.filter((pt) =>
          tokenMatchesText(String(pt.label ?? "").toLowerCase(), tok.synonyms),
        );
        if (matchedPts.length >= 1 && matchedPts.length < series.length) {
          series = matchedPts;
          appliedFilterTokens.push(tok.displayLabel);
          appliedFilterKeys.add(tok.key);
          consumedTagKeys.add(tok.key);
          chartChanged = true;
        }
      }
    }

    if (chartChanged) {
      return {
        data: { ...resolved, series, legend: nextLegend },
        meta: {
          totalCount: origLen,
          visibleCount: series.length,
          activeFilterTokens: appliedFilterTokens,
          emptyByFilter: false,
          filterStateKeys: Array.from(appliedFilterKeys),
        },
      };
    }
    return { data: resolved, meta: null };
  }

  // 2D. Bullet filtering on `markdown_brief` (when toggle selects one entity/facet mentioned in a strict subset of bullets)
  if (
    widget.componentType === "markdown_brief" &&
    Array.isArray(resolved.bullets)
  ) {
    const origBullets = resolved.bullets.map((b) => String(b ?? "")).filter(Boolean);
    if (origBullets.length >= 2) {
      let curBullets = origBullets;
      for (const tok of tagFilterTokens) {
        const matched = curBullets.filter((b) =>
          tokenMatchesText(b.toLowerCase(), tok.synonyms),
        );
        if (matched.length >= 1 && matched.length < curBullets.length) {
          curBullets = matched;
          appliedFilterTokens.push(tok.displayLabel);
          appliedFilterKeys.add(tok.key);
        }
      }
      if (curBullets.length < origBullets.length) {
        return {
          data: { ...resolved, bullets: curBullets },
          meta: {
            totalCount: origBullets.length,
            visibleCount: curBullets.length,
            activeFilterTokens: appliedFilterTokens,
            emptyByFilter: false,
            filterStateKeys: Array.from(appliedFilterKeys),
          },
        };
      }
    }
    return { data: resolved, meta: null };
  }

  const listFieldByType: Partial<Record<WidgetSpec["componentType"], string>> = {
    item_card_grid: "items",
    media_gallery: "items",
    disclosure_sheet: "groups",
    key_value_details: "pairs",
    comparison_table: "rows",
    calendar_agenda: "events",
    kpi_metric_row: "metrics",
    donut_breakdown_chart: "segments",
    timeline_schedule: "items",
    map_route_placeholder: "stops",
  };
  let field = listFieldByType[widget.componentType];
  if (
    field &&
    !Array.isArray(resolved[field]) &&
    (widget.componentType === "kpi_metric_row" ||
      widget.componentType === "disclosure_sheet") &&
    Array.isArray(resolved.items)
  ) {
    field = "items";
  }
  if (!field || !Array.isArray(resolved[field])) {
    return {
      data: resolved,
      meta: structuralMutated
        ? {
            totalCount: 1,
            visibleCount: 1,
            activeFilterTokens: appliedFilterTokens,
            emptyByFilter: false,
            filterStateKeys: Array.from(appliedFilterKeys),
          }
        : null,
    };
  }

  const orig = asRecordArray(resolved[field]);
  if (orig.length <= 1) {
    return {
      data: resolved,
      meta: structuralMutated
        ? {
            totalCount: orig.length,
            visibleCount: orig.length,
            activeFilterTokens: appliedFilterTokens,
            emptyByFilter: false,
            filterStateKeys: Array.from(appliedFilterKeys),
          }
        : null,
    };
  }

  const tableColumnIndices =
    widget.componentType === "comparison_table"
      ? detectTableColumnIndices(resolved.columns)
      : undefined;

  let current = orig;
  let emptyByFilter = false;

  // 3. Apply numeric price range filtering when items carry parseable prices
  for (const { key, dir, isDeclared } of priceRangeDirectives) {
    const withPrice = current.map((item) => ({
      item,
      price: extractMetricForItem(item, "price", tableColumnIndices),
    }));
    const parseableCount = withPrice.filter((x) => x.price !== null).length;
    if (parseableCount > 0) {
      const matched = withPrice
        .filter(({ price }) => {
          if (price === null) return false;
          if (dir.min !== undefined && price < dir.min) return false;
          if (dir.max !== undefined && price > dir.max) return false;
          return true;
        })
        .map((x) => x.item);
      // Undeclared fallback keys must NEVER wipe a sibling panel to empty
      if (!isDeclared && matched.length === 0) continue;
      if (!isDeclared && matched.length === current.length) continue;
      appliedFilterTokens.push(dir.label);
      appliedFilterKeys.add(key);
      current = matched;
      if (matched.length === 0) {
        emptyByFilter = true;
        break;
      }
    }
  }

  // 4. Apply category/tag/text filtering (safe: only narrows if metadata OR text actually differentiates items)
  if (!emptyByFilter) {
    for (const tok of tagFilterTokens) {
      if (consumedTagKeys.has(tok.key)) continue;
      let anyHasMeta = false;
      const metaMatched: Array<Record<string, unknown>> = [];
      const textMatched: Array<Record<string, unknown>> = [];
      for (const item of current) {
        const res = itemMatchesResolvedToken(item, tok);
        if (res.hasMeta) anyHasMeta = true;
        if (res.matched) metaMatched.push(item);
        if (res.textMatched) textMatched.push(item);
      }

      if (anyHasMeta) {
        if (metaMatched.length > 0 && metaMatched.length < current.length) {
          appliedFilterTokens.push(tok.displayLabel);
          appliedFilterKeys.add(tok.key);
          current = metaMatched;
        } else if (textMatched.length > 0 && textMatched.length < current.length) {
          appliedFilterTokens.push(tok.displayLabel);
          appliedFilterKeys.add(tok.key);
          current = textMatched;
        }
      } else if (textMatched.length > 0 && textMatched.length < current.length) {
        appliedFilterTokens.push(tok.displayLabel);
        appliedFilterKeys.add(tok.key);
        current = textMatched;
      }
    }
  }

  // 5. Apply deterministic sorting on sortable list widgets
  let appliedSortLabel: string | undefined;
  if (
    sortDirective &&
    current.length >= 2 &&
    (widget.componentType === "comparison_table" ||
      widget.componentType === "item_card_grid" ||
      widget.componentType === "media_gallery")
  ) {
    const scored = current.map((item, idx) => ({
      item,
      idx,
      metricVal: extractMetricForItem(
        item,
        sortDirective!.metric,
        tableColumnIndices,
      ),
    }));
    const validCount = scored.filter((s) => s.metricVal !== null).length;
    if (validCount >= 2) {
      scored.sort((a, b) => {
        if (a.metricVal === null && b.metricVal === null) return a.idx - b.idx;
        if (a.metricVal === null) return 1;
        if (b.metricVal === null) return -1;
        const diff =
          sortDirective!.direction === "asc"
            ? a.metricVal - b.metricVal
            : b.metricVal - a.metricVal;
        return diff !== 0 ? diff : a.idx - b.idx;
      });
      current = scored.map((s) => s.item);
      appliedSortLabel = sortDirective.label;
    }
  }

  const changed =
    structuralMutated ||
    current !== orig ||
    Boolean(appliedSortLabel) ||
    appliedFilterTokens.length > 0 ||
    emptyByFilter;

  if (!changed) {
    return { data: resolved, meta: null };
  }

  return {
    data: { ...resolved, [field]: current },
    meta: {
      totalCount: orig.length,
      visibleCount: current.length,
      activeSortLabel: appliedSortLabel,
      activeFilterTokens: appliedFilterTokens,
      emptyByFilter,
      filterStateKeys: Array.from(appliedFilterKeys),
    },
  };
}
