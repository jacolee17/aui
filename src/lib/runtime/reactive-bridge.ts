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
  "不限",
  "default",
  "默认",
  "综合",
  "综合排序",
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
  const rangeMatch = clean.match(
    /(?:¥|￥|人均|预算)?\s*(\d{2,5})\s*[-~～至到]\s*(?:¥|￥)?\s*(\d{2,5})\s*(?:元|块|\/人)?/,
  );
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) {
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

/**
 * Resolves declarative cross-widget reactivity on display widgets:
 * 1. `views` / `byState` slice switching driven by `stateKey` or `widget.readsState[0]`.
 * 2. Numeric price/budget range filtering (e.g. "300元以下", "100-300元").
 * 3. Category / tag / text filtering driven by active tabs, filter bars, or segmented controls.
 * 4. Deterministic live sorting (rating desc, price asc/desc, distance asc) on tables, card grids & galleries.
 */
export function resolveReactiveWidgetData(
  widget: WidgetSpec,
  rawData: Record<string, unknown>,
  state: Record<string, unknown>,
  allWidgets: WidgetSpec[],
): ReactiveResolveResult {
  let resolved: Record<string, unknown> = rawData;

  // 1. Declarative views / byState slice switching
  const viewsMap =
    rawData.views && typeof rawData.views === "object" && !Array.isArray(rawData.views)
      ? (rawData.views as Record<string, unknown>)
      : rawData.byState &&
          typeof rawData.byState === "object" &&
          !Array.isArray(rawData.byState)
        ? (rawData.byState as Record<string, unknown>)
        : null;

  if (viewsMap) {
    const stateKey =
      (typeof rawData.stateKey === "string" && rawData.stateKey.trim()) ||
      widget.readsState[0] ||
      "activeTab";
    const activeVal = String(state[stateKey] ?? "").trim();
    const activeLower = activeVal.toLowerCase();
    const activeSyns = expandFilterTokenSynonyms(activeLower);
    let slice = activeVal ? viewsMap[activeVal] : undefined;
    if (!slice && activeVal) {
      const matchedKey = Object.keys(viewsMap).find((k) => {
        const kl = k.toLowerCase();
        return (
          kl === activeLower ||
          kl.includes(activeLower) ||
          activeLower.includes(kl) ||
          activeSyns.some((syn) => kl === syn || kl.includes(syn) || (kl.length >= 2 && syn.includes(kl)))
        );
      });
      if (matchedKey) slice = viewsMap[matchedKey];
    }
    if (!slice) slice = Object.values(viewsMap)[0];
    if (slice && typeof slice === "object" && !Array.isArray(slice)) {
      resolved = {
        ...rawData,
        ...(slice as Record<string, unknown>),
      };
    }
  }

  // 2. Collect active state tokens from relevant control keys
  const relevantKeys = new Set<string>(widget.readsState);
  if (
    widget.componentType === "media_gallery" ||
    widget.componentType === "item_card_grid" ||
    widget.componentType === "comparison_table" ||
    widget.componentType === "calendar_agenda"
  ) {
    for (const w of allWidgets) {
      if (
        w.componentType === "tab_switcher" ||
        w.componentType === "filter_bar" ||
        w.componentType === "segmented_toggle"
      ) {
        for (const wk of w.writesState) {
          relevantKeys.add(wk);
        }
      }
    }
  }

  const SELECTION_ONLY_STATE_KEY_RE =
    /^(selected|active|focused|current)(shop|store|item|place|spot|restaurant|target|entity|media|card|row|stop)/i;

  const activeEntries: Array<{ key: string; value: string }> = [];
  for (const key of relevantKeys) {
    if (SELECTION_ONLY_STATE_KEY_RE.test(key)) continue;
    const val = state[key];
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed && !NON_FILTER_VALUES.has(trimmed.toLowerCase())) {
        activeEntries.push({ key, value: trimmed });
      }
    }
  }

  if (activeEntries.length === 0) {
    return { data: resolved, meta: null };
  }

  const listFieldByType: Partial<Record<WidgetSpec["componentType"], string>> = {
    item_card_grid: "items",
    media_gallery: "items",
    disclosure_sheet: "groups",
    key_value_details: "pairs",
    comparison_table: "rows",
    calendar_agenda: "events",
  };
  const field = listFieldByType[widget.componentType];
  if (!field || !Array.isArray(resolved[field])) {
    return { data: resolved, meta: null };
  }

  const orig = asRecordArray(resolved[field]);
  if (orig.length <= 1) {
    return { data: resolved, meta: null };
  }

  const tableColumnIndices =
    widget.componentType === "comparison_table"
      ? detectTableColumnIndices(resolved.columns)
      : undefined;

  let sortDirective: SortDirective | null = null;
  const priceRangeDirectives: Array<{ key: string; dir: PriceRangeDirective }> = [];
  const tagFilterEntries: Array<{ key: string; value: string }> = [];

  for (const entry of activeEntries) {
    const maybeSort = detectSortDirective(entry.value);
    if (maybeSort) {
      sortDirective = maybeSort;
      continue;
    }
    const maybeRange = detectPriceRangeDirective(entry.value);
    if (maybeRange) {
      priceRangeDirectives.push({ key: entry.key, dir: maybeRange });
      continue;
    }
    tagFilterEntries.push(entry);
  }

  let current = orig;
  const appliedFilterTokens: string[] = [];
  const appliedFilterKeys = new Set<string>();
  let emptyByFilter = false;

  // 3. Apply numeric price range filtering when items carry parseable prices
  for (const { key, dir } of priceRangeDirectives) {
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
    for (const { key, value } of tagFilterEntries) {
      const tokenLower = value.toLowerCase();
      let anyHasMeta = false;
      const metaMatched: Array<Record<string, unknown>> = [];
      const textMatched: Array<Record<string, unknown>> = [];
      for (const item of current) {
        const res = itemMatchesFilterToken(item, tokenLower);
        if (res.hasMeta) anyHasMeta = true;
        if (res.matched) metaMatched.push(item);
        if (res.textMatched) textMatched.push(item);
      }

      if (anyHasMeta) {
        if (metaMatched.length > 0 && metaMatched.length <= current.length) {
          if (metaMatched.length < current.length) {
            appliedFilterTokens.push(value);
            appliedFilterKeys.add(key);
          }
          current = metaMatched;
        } else if (textMatched.length > 0 && textMatched.length < current.length) {
          appliedFilterTokens.push(value);
          appliedFilterKeys.add(key);
          current = textMatched;
        }
      } else if (textMatched.length > 0 && textMatched.length < current.length) {
        appliedFilterTokens.push(value);
        appliedFilterKeys.add(key);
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
