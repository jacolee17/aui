/**
 * Apple HIG Data Comparison Parser & Visual Scale Analyzer.
 *
 * Powers Apple-grade comparison rendering across `comparison_table` and `item_card_grid`
 * on all 5 hardware platforms (Desktop, PICO OS 6, Smartphone, Meta Display, Android XR)
 * with zero extra LLM schema overhead:
 * - Unified-scale range bars (Apple Weather style) for temperature & price ranges
 * - Right-aligned tabular numeric columns with proportional bars & best-in-class markers
 * - Click-to-sort column sorting (numeric-aware + Chinese locale)
 * - Automatic A vs B side-by-side comparison matrix & delta summaries for 2-entity tasks
 */

export type ComparableDomain =
  | "temperature"
  | "rain"
  | "humidity"
  | "rating"
  | "price"
  | "distance"
  | "duration"
  | "percent"
  | "number"
  | "text";

export interface ParsedRangeValue {
  kind: "range";
  min: number;
  max: number;
  sortValue: number;
  unit: string;
  domain: ComparableDomain;
  higherIsBetter: boolean | null;
  raw: string;
}

export interface ParsedScalarValue {
  kind: "scalar";
  value: number;
  sortValue: number;
  unit: string;
  domain: ComparableDomain;
  higherIsBetter: boolean | null;
  raw: string;
}

export interface ParsedTextValue {
  kind: "text";
  raw: string;
}

export type ParsedComparableCell =
  | ParsedRangeValue
  | ParsedScalarValue
  | ParsedTextValue;

export interface TableColumnAnalysis {
  colIndex: number;
  header: string;
  kind: "range" | "scalar" | "text";
  domain: ComparableDomain;
  unit: string;
  align: "left" | "right";
  higherIsBetter: boolean | null;
  globalMin: number;
  globalMax: number;
  bestValue: number | null;
  cells: ParsedComparableCell[];
}

export interface MatrixVsRowAnalysis {
  rowIndex: number;
  dimension: string;
  kind: "range" | "scalar" | "text";
  domain: ComparableDomain;
  unit: string;
  higherIsBetter: boolean | null;
  globalMin: number;
  globalMax: number;
  cells: [ParsedComparableCell, ParsedComparableCell];
  winnerIdx: 0 | 1 | null;
  deltaSummary: string | null;
}

export interface ComparisonTableAnalysis {
  layoutMode: "entity_rows" | "matrix_vs";
  entityNames?: [string, string];
  columns: TableColumnAnalysis[];
  matrixRows?: MatrixVsRowAnalysis[];
  canTransposeTwoRowVs: boolean;
}

export interface CardComparisonMetricEntry {
  itemIdx: number;
  displayValue: string;
  min?: number;
  max?: number;
  value?: number;
  /** 0..100 normalized position along shared track */
  startPct?: number;
  /** 0..100 normalized width along shared track */
  widthPct?: number;
  isBest: boolean;
}

export interface CardComparisonMetricRow {
  key: string;
  label: string;
  kind: "range" | "scalar";
  domain: ComparableDomain;
  unit: string;
  higherIsBetter: boolean | null;
  globalMin: number;
  globalMax: number;
  entries: CardComparisonMetricEntry[];
  winnerIdx: number | null;
  deltaSummary: string | null;
}

export interface ParsedCardItemSummary {
  itemIdx: number;
  title: string;
  heroValue: string | null;
  heroDomain: ComparableDomain;
  conditionText: string;
  badge?: string;
  cleanTags: string[];
  rawSubtitle: string;
}

export interface CardComparisonAnalysis {
  viewMode: "side_by_side_vs" | "aligned_metric_list" | "standard_cards";
  items: ParsedCardItemSummary[];
  metrics: CardComparisonMetricRow[];
}

const LOWER_IS_BETTER_HEADER_RE =
  /(人均|价格|价位|费用|成本|消费|总价|预算|税|降水|降雨|雨|风险|波动|距离|路程|步行|耗时|排队|等位|时长|重量|功耗|延迟|price|cost|rain|risk|dist|time|weight|latency)/i;

const HIGHER_IS_BETTER_HEADER_RE =
  /(评分|口碑|星级|得分|推荐|好评|胜率|收益|回报|到手|续航|容量|速度|亮度|清晰|舒适|rating|score|battery|speed|return)/i;

const DIMENSION_COL0_RE =
  /^(维度|指标|项目|对比项|对比维度|参数|特征|属性|方面|类别|metric|dimension|feature|item|spec)$/i;

const NON_METRIC_TEXT_RE =
  /(?:^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$|^\d{1,2}\/\d{1,2}$|\d{1,2}:\d{2}\s*[-~至]\s*\d{1,2}:\d{2}|\b\d{4}\s*\d{4}\b|\b1[3-9]\d{9}\b)/;

const ADDRESS_HINT_RE =
  /(?:大街|路\d+号|街道|号院|大厦|广场|购物中心|层|楼|座|室|电话|预约|截止|入场|包厢)/;

function inferDirection(
  domain: ComparableDomain,
  headerOrContext: string,
): boolean | null {
  if (LOWER_IS_BETTER_HEADER_RE.test(headerOrContext)) {
    // Income / net take-home overrides generic "税/成本" only when explicitly positive
    if (/(到手|净收益|净收入|回报|收益|余额)/i.test(headerOrContext)) return true;
    return false;
  }
  if (HIGHER_IS_BETTER_HEADER_RE.test(headerOrContext)) return true;
  if (domain === "rating") return true;
  if (domain === "price" || domain === "rain" || domain === "distance" || domain === "duration") {
    return false;
  }
  return null;
}

function parseCleanNumber(str: string): number | null {
  const n = Number(str.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function formatCompactNum(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(1)));
}

/**
 * Parses a table cell or standalone metric string into a structured range, scalar, or plain text.
 * Defensively ignores dates, opening hours, phone numbers, and street addresses.
 */
export function parseComparableCell(
  rawText: string,
  columnHeader = "",
): ParsedComparableCell {
  const raw = rawText.trim();
  if (!raw) return { kind: "text", raw: "" };

  const headerCtx = `${columnHeader} ${raw}`;

  // Reject pure dates, time windows, phone numbers, or multi-clause street addresses
  if (NON_METRIC_TEXT_RE.test(raw) && !/(°C|℃|%|分|元|¥|￥)/i.test(raw)) {
    return { kind: "text", raw };
  }
  if (ADDRESS_HINT_RE.test(raw) && raw.length > 14 && !/(评分|口碑|人均|¥|￥|°C|℃)/i.test(columnHeader)) {
    return { kind: "text", raw };
  }
  // Reject long prose cells (>28 chars) unless column header explicitly indicates a numeric metric
  if (
    raw.length > 28 &&
    !/(评分|口碑|人均|价格|气温|温度|降水|降雨|湿度|距离|耗时|预算|税|收益)/i.test(columnHeader)
  ) {
    return { kind: "text", raw };
  }

  // 1. Temperature range: 10~17°C, 6-19℃, -3~8°C, 10°C~17°C, 10至17°C
  const tempRangeMatch = raw.match(
    /(-?\d+(?:\.\d+)?)\s*(?:°C|℃|°)?\s*(?:~|～|[-–—]|至|到)\s*(-?\d+(?:\.\d+)?)\s*(?:°C|℃)/i,
  );
  if (tempRangeMatch) {
    const a = parseCleanNumber(tempRangeMatch[1]);
    const b = parseCleanNumber(tempRangeMatch[2]);
    if (a !== null && b !== null) {
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      return {
        kind: "range",
        min,
        max,
        sortValue: (min + max) / 2,
        unit: "°C",
        domain: "temperature",
        higherIsBetter: null,
        raw,
      };
    }
  }

  // 2. Price range: ¥198-230, 198~268元, 198-230元
  const priceRangeMatch = raw.match(
    /(?:[¥￥$]\s*)?(\d{1,6}(?:,\d{3})*(?:\.\d+)?)\s*(?:~|～|[-–—]|至)\s*(?:[¥￥$]\s*)?(\d{1,6}(?:,\d{3})*(?:\.\d+)?)\s*(元|块|万)?/,
  );
  if (
    priceRangeMatch &&
    (/[¥￥$元块万]/.test(raw) || /(人均|价格|预算|价位|费用|成本|消费)/i.test(columnHeader))
  ) {
    const a = parseCleanNumber(priceRangeMatch[1]);
    const b = parseCleanNumber(priceRangeMatch[2]);
    if (a !== null && b !== null && b >= a) {
      const unit = raw.includes("$") ? "$" : priceRangeMatch[3] === "万" ? "万" : "¥";
      return {
        kind: "range",
        min: a,
        max: b,
        sortValue: (a + b) / 2,
        unit,
        domain: "price",
        higherIsBetter: inferDirection("price", headerCtx),
        raw,
      };
    }
  }

  // 3. Generic percentage range: 10%~25%, 10-20%
  const pctRangeMatch = raw.match(
    /(\d+(?:\.\d+)?)\s*%?\s*(?:~|～|[-–—]|至)\s*(\d+(?:\.\d+)?)\s*%/,
  );
  if (pctRangeMatch) {
    const a = parseCleanNumber(pctRangeMatch[1]);
    const b = parseCleanNumber(pctRangeMatch[2]);
    if (a !== null && b !== null) {
      const domain: ComparableDomain = /(降水|降雨|雨)/i.test(headerCtx)
        ? "rain"
        : /湿度/i.test(headerCtx)
          ? "humidity"
          : "percent";
      return {
        kind: "range",
        min: Math.min(a, b),
        max: Math.max(a, b),
        sortValue: (a + b) / 2,
        unit: "%",
        domain,
        higherIsBetter: inferDirection(domain, headerCtx),
        raw,
      };
    }
  }

  // 4. Scalar temperature: 18°C, 17.8℃, 体感13.6°C
  const tempScalarMatch = raw.match(/(-?\d+(?:\.\d+)?)\s*(?:°C|℃)/i);
  if (tempScalarMatch) {
    const val = parseCleanNumber(tempScalarMatch[1]);
    if (val !== null) {
      return {
        kind: "scalar",
        value: val,
        sortValue: val,
        unit: "°C",
        domain: "temperature",
        higherIsBetter: null,
        raw,
      };
    }
  }

  // 5. Scalar percentage: 20%, 降水24%, 湿度73%, +8.5%
  const pctMatch = raw.match(/([+-]?\d+(?:\.\d+)?)\s*%/);
  if (pctMatch) {
    const val = parseCleanNumber(pctMatch[1]);
    if (val !== null) {
      const domain: ComparableDomain = /(降水|降雨|雨)/i.test(headerCtx)
        ? "rain"
        : /湿度/i.test(headerCtx)
          ? "humidity"
          : "percent";
      return {
        kind: "scalar",
        value: val,
        sortValue: val,
        unit: "%",
        domain,
        higherIsBetter: inferDirection(domain, headerCtx),
        raw,
      };
    }
  }

  // 6. Rating: 4.9分, ★4.8, or bare 4.5 under 评分/口碑 header
  const ratingHeader = /(评分|口碑|星级|得分|rating|score)/i.test(columnHeader);
  const ratingMatch =
    raw.match(/(\d(?:\.\d{1,2})?)\s*(?:分|星|\/\s*(?:5|10))/) ??
    raw.match(/[★⭐]\s*(\d(?:\.\d{1,2})?)/) ??
    (ratingHeader ? raw.match(/^\s*(?:约)?\s*(\d(?:\.\d{1,2})?)\s*$/) : null);
  if (ratingMatch) {
    const val = parseCleanNumber(ratingMatch[1]);
    if (val !== null && val > 0 && val <= 10) {
      return {
        kind: "scalar",
        value: val,
        sortValue: val,
        unit: "分",
        domain: "rating",
        higherIsBetter: true,
        raw,
      };
    }
  }

  // 7. Price: ¥250, 约250元, 人均¥198, ¥5,999, 约400元起
  const priceHeader = /(人均|价格|价位|费用|成本|消费|预算|总价|到手|税|收益|price|cost)/i.test(
    columnHeader,
  );
  const priceMatch =
    raw.match(/[¥￥$]\s*(\d{1,7}(?:,\d{3})*(?:\.\d+)?)/) ??
    raw.match(/(?:约|人均)?\s*(\d{1,7}(?:,\d{3})*(?:\.\d+)?)\s*(?:元|块)(?:\/人|起)?/) ??
    (priceHeader ? raw.match(/^\s*(?:约)?\s*(\d{1,7}(?:,\d{3})*(?:\.\d+)?)\s*$/) : null);
  if (priceMatch) {
    const val = parseCleanNumber(priceMatch[1]);
    if (val !== null) {
      return {
        kind: "scalar",
        value: val,
        sortValue: val,
        unit: raw.includes("$") ? "$" : "¥",
        domain: "price",
        higherIsBetter: inferDirection("price", headerCtx),
        raw,
      };
    }
  }

  // 7.5. Speed / Wind speed: 16.4km/h, 6.5 km/h, 3.2m/s (must precede distance so "km/h" never matches "km"!)
  const speedMatch = raw.match(/(\d+(?:\.\d+)?)\s*(km\/h|m\/s|mph)\b/i);
  if (speedMatch) {
    const val = parseCleanNumber(speedMatch[1]);
    if (val !== null) {
      const unitNorm = speedMatch[2].toLowerCase();
      return {
        kind: "scalar",
        value: val,
        sortValue: val,
        unit: unitNorm,
        domain: "number",
        higherIsBetter: /(风速|风力|wind)/i.test(headerCtx) ? false : inferDirection("number", headerCtx),
        raw,
      };
    }
  }

  // 8. Distance: 520m, 1.2km, 800米, 1.5公里 (guard against /h, /s speed units)
  const distMatch = raw.match(
    /(\d+(?:\.\d+)?)\s*(km|公里|千米|m|米)(?!\s*\/\s*[hs秒时])(?![a-zA-Z])/i,
  );
  if (distMatch) {
    const val = parseCleanNumber(distMatch[1]);
    if (val !== null) {
      const unitRaw = distMatch[2].toLowerCase();
      const meters =
        unitRaw === "km" || unitRaw === "公里" || unitRaw === "千米"
          ? Math.round(val * 1000)
          : Math.round(val);
      return {
        kind: "scalar",
        value: meters,
        sortValue: meters,
        unit: meters >= 1000 ? "km" : "m",
        domain: "distance",
        higherIsBetter: false,
        raw,
      };
    }
  }

  // 9. Duration: 25分钟, 1.5小时, 30min
  const durMatch = raw.match(/(\d+(?:\.\d+)?)\s*(小时|h|hr|分钟|min)\b/i);
  if (durMatch) {
    const val = parseCleanNumber(durMatch[1]);
    if (val !== null) {
      const u = durMatch[2].toLowerCase();
      const minutes = u === "小时" || u === "h" || u === "hr" ? val * 60 : val;
      return {
        kind: "scalar",
        value: minutes,
        sortValue: minutes,
        unit: "分钟",
        domain: "duration",
        higherIsBetter: inferDirection("duration", headerCtx),
        raw,
      };
    }
  }

  // 10. Bare number or unit number (e.g. 5500mAh, 187g, 120Hz, 42)
  const genericNumMatch = raw.match(
    /^\s*(?:约)?\s*([+-]?\d{1,7}(?:,\d{3})*(?:\.\d+)?)\s*(mAh|Wh|W|GB|TB|Hz|g|kg|ml|L|mm|cm|家|项|天|人|次)?\s*$/i,
  );
  if (genericNumMatch) {
    const val = parseCleanNumber(genericNumMatch[1]);
    if (val !== null) {
      return {
        kind: "scalar",
        value: val,
        sortValue: val,
        unit: genericNumMatch[2] ?? "",
        domain: "number",
        higherIsBetter: inferDirection("number", headerCtx),
        raw,
      };
    }
  }

  return { kind: "text", raw };
}

/**
 * Formats a concise human-readable delta between Entity A (idx 0) and Entity B (idx 1).
 */
export function buildTwoEntityDeltaSummary(
  nameA: string,
  nameB: string,
  a: ParsedComparableCell,
  b: ParsedComparableCell,
): { winnerIdx: 0 | 1 | null; deltaSummary: string | null } {
  const shortA = nameA.replace(/[（(][^）)]+[）)]/g, "").slice(0, 6);
  const shortB = nameB.replace(/[（(][^）)]+[）)]/g, "").slice(0, 6);

  if (a.kind === "range" && b.kind === "range" && a.unit === b.unit) {
    if (a.domain === "temperature") {
      const lowDiff = a.min - b.min;
      const spreadA = a.max - a.min;
      const spreadB = b.max - b.min;
      const parts: string[] = [];
      if (Math.abs(lowDiff) >= 1) {
        parts.push(
          lowDiff > 0
            ? `${shortA}低温高 +${formatCompactNum(lowDiff)}°C`
            : `${shortB}低温高 +${formatCompactNum(Math.abs(lowDiff))}°C`,
        );
      }
      if (Math.abs(spreadA - spreadB) >= 2) {
        parts.push(
          spreadA < spreadB
            ? `${shortA}温差更稳(${formatCompactNum(spreadA)}° vs ${formatCompactNum(spreadB)}°)`
            : `${shortB}温差更稳(${formatCompactNum(spreadB)}° vs ${formatCompactNum(spreadA)}°)`,
        );
      }
      return {
        winnerIdx: null,
        deltaSummary: parts.length > 0 ? parts.join(" · ") : "温区接近",
      };
    }
    const midDiff = a.sortValue - b.sortValue;
    if (Math.abs(midDiff) < 0.01) {
      return { winnerIdx: null, deltaSummary: "区间相近" };
    }
    const winnerIdx: 0 | 1 | null =
      a.higherIsBetter === null
        ? null
        : a.higherIsBetter
          ? midDiff > 0
            ? 0
            : 1
          : midDiff < 0
            ? 0
            : 1;
    if (a.domain === "price") {
      const cheaper = midDiff < 0 ? shortA : shortB;
      return {
        winnerIdx,
        deltaSummary: `${cheaper}均价低 ${a.unit}${formatCompactNum(Math.abs(midDiff))}`,
      };
    }
    return {
      winnerIdx,
      deltaSummary: `差值 ${formatCompactNum(Math.abs(midDiff))}${a.unit}`,
    };
  }

  if (a.kind === "scalar" && b.kind === "scalar" && a.domain === b.domain) {
    const diff = a.value - b.value;
    if (Math.abs(diff) < 0.001) {
      return { winnerIdx: null, deltaSummary: "持平" };
    }
    const higherName = diff > 0 ? shortA : shortB;
    const lowerName = diff < 0 ? shortA : shortB;
    const absDiff = Math.abs(diff);

    const winnerIdx: 0 | 1 | null =
      a.higherIsBetter === null
        ? null
        : a.higherIsBetter
          ? diff > 0
            ? 0
            : 1
          : diff < 0
            ? 0
            : 1;

    if (a.domain === "rain") {
      return {
        winnerIdx,
        deltaSummary: `${lowerName}低 -${formatCompactNum(absDiff)}%`,
      };
    }
    if (a.domain === "humidity") {
      return {
        winnerIdx: null,
        deltaSummary: `${lowerName}更干 -${formatCompactNum(absDiff)}%`,
      };
    }
    if (a.domain === "temperature") {
      return {
        winnerIdx: null,
        deltaSummary: `${higherName}高 +${formatCompactNum(absDiff)}°C`,
      };
    }
    if (a.domain === "rating") {
      return {
        winnerIdx,
        deltaSummary: `${higherName}高 +${formatCompactNum(absDiff)}分`,
      };
    }
    if (a.domain === "price") {
      return {
        winnerIdx,
        deltaSummary:
          a.higherIsBetter === false
            ? `${lowerName}省 ${a.unit}${formatCompactNum(absDiff)}`
            : `${higherName}高 ${a.unit}${formatCompactNum(absDiff)}`,
      };
    }
    if (a.domain === "distance") {
      const distStr =
        absDiff >= 1000
          ? `${formatCompactNum(absDiff / 1000)}km`
          : `${Math.round(absDiff)}m`;
      return { winnerIdx, deltaSummary: `${lowerName}近 ${distStr}` };
    }
    if (a.domain === "duration") {
      return {
        winnerIdx,
        deltaSummary: `${lowerName}快 ${formatCompactNum(absDiff)}分钟`,
      };
    }
    return {
      winnerIdx,
      deltaSummary:
        winnerIdx !== null
          ? `${winnerIdx === 0 ? shortA : shortB}优 ${formatCompactNum(absDiff)}${a.unit}`
          : `差 ${formatCompactNum(absDiff)}${a.unit}`,
    };
  }

  return { winnerIdx: null, deltaSummary: null };
}

/**
 * Computes an Apple Weather-inspired thermal gradient CSS string for Celsius range bars.
 */
export function getTempRangeGradient(minC: number, maxC: number): string {
  const colorForTemp = (c: number): string => {
    if (c <= 0) return "#38bdf8"; // icy blue
    if (c <= 8) return "#22d3ee"; // cool cyan
    if (c <= 14) return "#34d399"; // crisp emerald
    if (c <= 20) return "#a3e635"; // mild spring lime
    if (c <= 26) return "#fbbf24"; // warm amber
    if (c <= 32) return "#f97316"; // hot orange
    return "#ef4444"; // heat coral
  };
  const start = colorForTemp(minC);
  const mid = colorForTemp((minC + maxC) / 2);
  const end = colorForTemp(maxC);
  return `linear-gradient(90deg, ${start} 0%, ${mid} 52%, ${end} 100%)`;
}

/**
 * Computes normalized 0..100 start & width percentages for a range on a shared [globalMin, globalMax] scale.
 */
export function computeRangeBarGeometry(
  min: number,
  max: number,
  globalMin: number,
  globalMax: number,
): { startPct: number; widthPct: number } {
  const span = Math.max(1e-6, globalMax - globalMin);
  if (globalMax <= globalMin) {
    return { startPct: 0, widthPct: 100 };
  }
  const rawStart = ((min - globalMin) / span) * 100;
  const rawEnd = ((max - globalMin) / span) * 100;
  const startPct = Math.max(0, Math.min(92, rawStart));
  const widthPct = Math.max(10, Math.min(100 - startPct, rawEnd - rawStart));
  return { startPct, widthPct };
}

/**
 * Computes normalized 0..100 bar width for a scalar metric on a shared scale.
 */
export function computeScalarBarPct(
  value: number,
  globalMin: number,
  globalMax: number,
  domain: ComparableDomain,
): number {
  if (domain === "rating") {
    const ceiling = globalMax > 5 ? 10 : 5;
    return Math.max(8, Math.min(100, (value / ceiling) * 100));
  }
  if (domain === "rain" || domain === "humidity" || domain === "percent") {
    const ceiling = Math.max(globalMax, 100);
    if (value <= 0) return 3;
    return Math.max(6, Math.min(100, (value / ceiling) * 100));
  }
  if (globalMax <= 0) return 0;
  const base = globalMin < 0 ? globalMin : 0;
  const span = Math.max(1e-6, globalMax - base);
  return Math.max(8, Math.min(100, ((value - base) / span) * 100));
}

/**
 * Analyzes a `comparison_table` to determine orientation, column types, shared scales,
 * right-alignment, and Apple HIG Side-by-Side A vs B suitability.
 */
export function analyzeComparisonTable(
  columns: string[],
  rows: Array<{ dimension: string; values: string[] }>,
): ComparisonTableAnalysis {
  const valueColCount = Math.max(0, columns.length - 1);

  // Check if this is an Entity-Columns A vs B matrix:
  // columns = ["维度", "厦门", "昆明"], rows = [{ dimension: "气温", values: ["10~17°C", "6~19°C"] }, ...]
  const isDimensionCol0 = DIMENSION_COL0_RE.test((columns[0] ?? "").trim());
  let matrixRows: MatrixVsRowAnalysis[] | undefined;

  if (columns.length === 3 && rows.length >= 2) {
    const candidateRows: MatrixVsRowAnalysis[] = rows.map((row, rowIndex) => {
      const a = parseComparableCell(row.values[0] ?? "", row.dimension);
      const b = parseComparableCell(row.values[1] ?? "", row.dimension);
      const { winnerIdx, deltaSummary } = buildTwoEntityDeltaSummary(
        columns[1] ?? "方案A",
        columns[2] ?? "方案B",
        a,
        b,
      );
      if (a.kind === "range" && b.kind === "range" && a.unit === b.unit) {
        return {
          rowIndex,
          dimension: row.dimension,
          kind: "range",
          domain: a.domain,
          unit: a.unit,
          higherIsBetter: a.higherIsBetter,
          globalMin: Math.min(a.min, b.min),
          globalMax: Math.max(a.max, b.max),
          cells: [a, b],
          winnerIdx,
          deltaSummary,
        };
      }
      if (a.kind === "scalar" && b.kind === "scalar" && a.domain === b.domain) {
        return {
          rowIndex,
          dimension: row.dimension,
          kind: "scalar",
          domain: a.domain,
          unit: a.unit,
          higherIsBetter: a.higherIsBetter,
          globalMin: Math.min(a.value, b.value),
          globalMax: Math.max(a.value, b.value),
          cells: [a, b],
          winnerIdx,
          deltaSummary,
        };
      }
      return {
        rowIndex,
        dimension: row.dimension,
        kind: "text",
        domain: "text",
        unit: "",
        higherIsBetter: null,
        globalMin: 0,
        globalMax: 0,
        cells: [a, b],
        winnerIdx: null,
        deltaSummary: null,
      };
    });

    // Trigger matrix_vs if col0 explicitly names "维度/指标/参数" OR ≥2 rows have distinct numeric domains
    const numericDomains = new Set(
      candidateRows.filter((r) => r.kind !== "text").map((r) => r.domain),
    );
    if (isDimensionCol0 || numericDomains.size >= 2) {
      matrixRows = candidateRows;
    }
  }

  // Standard Entity-Rows column analysis (columns[1..N])
  const analyzedCols: TableColumnAnalysis[] = [];
  for (let vIdx = 0; vIdx < valueColCount; vIdx += 1) {
    const header = columns[vIdx + 1] ?? "";
    const parsedCells = rows.map((r) =>
      parseComparableCell(r.values[vIdx] ?? "", header),
    );
    const nonEmptyCount = parsedCells.filter((c) => c.raw.length > 0).length;
    const rangeCells = parsedCells.filter(
      (c): c is ParsedRangeValue => c.kind === "range",
    );
    const scalarCells = parsedCells.filter(
      (c): c is ParsedScalarValue => c.kind === "scalar",
    );

    if (
      nonEmptyCount > 0 &&
      rangeCells.length >= Math.max(1, Math.ceil(nonEmptyCount * 0.5))
    ) {
      const globalMin = Math.min(...rangeCells.map((c) => c.min));
      const globalMax = Math.max(...rangeCells.map((c) => c.max));
      const first = rangeCells[0];
      const bestValue =
        first.higherIsBetter === null
          ? null
          : first.higherIsBetter
            ? Math.max(...rangeCells.map((c) => c.sortValue))
            : Math.min(...rangeCells.map((c) => c.sortValue));
      analyzedCols.push({
        colIndex: vIdx + 1,
        header,
        kind: "range",
        domain: first.domain,
        unit: first.unit,
        align: "right",
        higherIsBetter: first.higherIsBetter,
        globalMin,
        globalMax,
        bestValue,
        cells: parsedCells,
      });
    } else if (
      nonEmptyCount > 0 &&
      scalarCells.length >= Math.max(1, Math.ceil(nonEmptyCount * 0.5))
    ) {
      const globalMin = Math.min(...scalarCells.map((c) => c.value));
      const globalMax = Math.max(...scalarCells.map((c) => c.value));
      const first = scalarCells[0];
      const bestValue =
        first.higherIsBetter === null || scalarCells.length < 2
          ? null
          : first.higherIsBetter
            ? globalMax
            : globalMin;
      analyzedCols.push({
        colIndex: vIdx + 1,
        header,
        kind: "scalar",
        domain: first.domain,
        unit: first.unit,
        align: "right",
        higherIsBetter: first.higherIsBetter,
        globalMin,
        globalMax,
        bestValue,
        cells: parsedCells,
      });
    } else {
      analyzedCols.push({
        colIndex: vIdx + 1,
        header,
        kind: "text",
        domain: "text",
        unit: "",
        align: "left",
        higherIsBetter: null,
        globalMin: 0,
        globalMax: 0,
        bestValue: null,
        cells: parsedCells,
      });
    }
  }

  if (matrixRows) {
    return {
      layoutMode: "matrix_vs",
      entityNames: [columns[1] ?? "对象 A", columns[2] ?? "对象 B"],
      columns: analyzedCols,
      matrixRows,
      canTransposeTwoRowVs: false,
    };
  }

  return {
    layoutMode: "entity_rows",
    columns: analyzedCols,
    canTransposeTwoRowVs: rows.length === 2 && valueColCount >= 2,
  };
}

/**
 * Sorts `comparison_table` rows by column index (0 = dimension, >=1 = value column)
 * using numeric-aware parsing with Chinese locale fallback.
 */
export function sortComparisonTableRows<
  T extends { dimension: string; values: string[] },
>(
  rows: T[],
  columns: string[],
  colIdx: number,
  direction: "asc" | "desc",
): T[] {
  if (colIdx < 0 || colIdx >= columns.length || rows.length < 2) return rows;
  const header = columns[colIdx] ?? "";

  const indexed = rows.map((row, origIdx) => {
    const cellText =
      colIdx === 0 ? row.dimension : (row.values[colIdx - 1] ?? "");
    const parsed =
      colIdx === 0
        ? ({ kind: "text", raw: cellText } as const)
        : parseComparableCell(cellText, header);
    const numVal =
      parsed.kind === "range" || parsed.kind === "scalar"
        ? parsed.sortValue
        : null;
    return { row, origIdx, cellText, numVal };
  });

  const numericCount = indexed.filter((x) => x.numVal !== null).length;
  const useNumeric = colIdx > 0 && numericCount >= 2;

  indexed.sort((a, b) => {
    if (useNumeric) {
      if (a.numVal === null && b.numVal === null) return a.origIdx - b.origIdx;
      if (a.numVal === null) return 1;
      if (b.numVal === null) return -1;
      const diff =
        direction === "asc" ? a.numVal - b.numVal : b.numVal - a.numVal;
      return diff !== 0 ? diff : a.origIdx - b.origIdx;
    }
    const cmp = a.cellText.localeCompare(b.cellText, "zh-CN", {
      numeric: true,
    });
    return (direction === "asc" ? cmp : -cmp) || a.origIdx - b.origIdx;
  });

  return indexed.map((x) => x.row);
}

interface ExtractedCardMetrics {
  tempRange?: { min: number; max: number; display: string };
  tempScalar?: { value: number; display: string };
  feelsLike?: { value: number; display: string };
  rainPct?: { value: number; display: string };
  humidityPct?: { value: number; display: string };
  rating?: { value: number; display: string };
  priceRange?: { min: number; max: number; unit: string; display: string };
  priceScalar?: { value: number; unit: string; display: string };
  distanceM?: { value: number; display: string };
  conditionText: string;
  cleanTags: string[];
}

function extractMetricsFromCard(item: {
  title: string;
  subtitle: string;
  badge?: string;
  tags: string[];
}): ExtractedCardMetrics {
  const combined = [item.subtitle, ...item.tags].filter(Boolean).join(" ");
  let residualSubtitle = item.subtitle;

  const out: ExtractedCardMetrics = {
    conditionText: "",
    cleanTags: [],
  };

  // 1. Temperature range (e.g. 10~17°C, 6-19℃)
  const tempRangeRe =
    /(-?\d+(?:\.\d+)?)\s*(?:°C|℃|°)?\s*(?:~|～|[-–—]|至)\s*(-?\d+(?:\.\d+)?)\s*(?:°C|℃)/i;
  const tr = combined.match(tempRangeRe);
  if (tr) {
    const a = parseCleanNumber(tr[1]);
    const b = parseCleanNumber(tr[2]);
    if (a !== null && b !== null) {
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      out.tempRange = {
        min,
        max,
        display: `${formatCompactNum(min)}~${formatCompactNum(max)}°C`,
      };
      residualSubtitle = residualSubtitle.replace(tempRangeRe, " ");
    }
  }

  // 2. Feels-like temperature (体感18°C, 体感13.6°C)
  const feelsRe = /体感\s*(?:温度)?\s*(-?\d+(?:\.\d+)?)\s*(?:°C|℃)/i;
  const fl = combined.match(feelsRe);
  if (fl) {
    const val = parseCleanNumber(fl[1]);
    if (val !== null) {
      out.feelsLike = { value: val, display: `${formatCompactNum(val)}°C` };
      residualSubtitle = residualSubtitle.replace(feelsRe, " ");
    }
  }

  // 3. Current / scalar temperature (18°C, 17.8°C) if not already consumed
  if (!out.tempRange) {
    const tempSingleRe = /(?<!体感\s*)(-?\d+(?:\.\d+)?)\s*(?:°C|℃)/i;
    const ts = residualSubtitle.match(tempSingleRe) ?? combined.match(tempSingleRe);
    if (ts) {
      const val = parseCleanNumber(ts[1]);
      if (val !== null) {
        out.tempScalar = { value: val, display: `${formatCompactNum(val)}°C` };
        residualSubtitle = residualSubtitle.replace(tempSingleRe, " ");
      }
    }
  }

  // 4. Humidity (湿度73%, 湿度 34%)
  const humRe = /(?:相对)?湿度\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/i;
  const hm = combined.match(humRe);
  if (hm) {
    const val = parseCleanNumber(hm[1]);
    if (val !== null) {
      out.humidityPct = { value: val, display: `${formatCompactNum(val)}%` };
      residualSubtitle = residualSubtitle.replace(humRe, " ");
    }
  }

  // 5. Precipitation / Rain % (降水24%, 降雨概率20%, 小雨/阵雨 20%, 毛毛雨 6%)
  const rainExplicitRe = /(?:降水|降雨|下雨)(?:概率|率)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/i;
  const rmExplicit = combined.match(rainExplicitRe);
  if (rmExplicit) {
    const val = parseCleanNumber(rmExplicit[1]);
    if (val !== null) {
      out.rainPct = { value: val, display: `${formatCompactNum(val)}%` };
      residualSubtitle = residualSubtitle.replace(rainExplicitRe, " ");
    }
  } else if (/(雨|晴|阴|云|雾|雪|气温|°C|℃)/i.test(combined)) {
    const strippedHum = combined.replace(humRe, " ");
    const trailingPct = strippedHum.match(/(\d+(?:\.\d+)?)\s*%/);
    if (trailingPct) {
      const val = parseCleanNumber(trailingPct[1]);
      if (val !== null) {
        out.rainPct = { value: val, display: `${formatCompactNum(val)}%` };
        residualSubtitle = residualSubtitle.replace(
          new RegExp(`${trailingPct[1]}\\s*%`),
          " ",
        );
      }
    }
  }

  // 6. Rating (4.9分, 评分4.5, 口碑4.6, ★4.8)
  const ratingRe =
    /(?:(?:评分|口碑|点评|大众点评)\s*[:：约]?\s*(\d(?:\.\d{1,2})?)\s*分?|(\d(?:\.\d{1,2})?)\s*分|[★⭐]\s*(\d(?:\.\d{1,2})?))/i;
  const rat = combined.match(ratingRe);
  if (rat) {
    const rawNum = rat[1] ?? rat[2] ?? rat[3];
    const val = rawNum ? parseCleanNumber(rawNum) : null;
    if (val !== null && val > 0 && val <= 10) {
      out.rating = { value: val, display: `${formatCompactNum(val)}分` };
      residualSubtitle = residualSubtitle.replace(ratingRe, " ");
    }
  }

  // 7. Price range (¥198-230, 198-230元) or Price scalar (¥250, 人均268元, 约400元起)
  const pRangeRe =
    /(?:人均|约)?\s*[¥￥$]?\s*(\d{1,6}(?:\.\d+)?)\s*(?:~|～|[-–—]|至)\s*[¥￥$]?\s*(\d{1,6}(?:\.\d+)?)\s*(?:元|块)?/;
  const pr =
    /[¥￥$元块]|人均/i.test(combined) ? combined.match(pRangeRe) : null;
  if (pr && (combined.includes("¥") || combined.includes("￥") || combined.includes("元") || combined.includes("人均"))) {
    const a = parseCleanNumber(pr[1]);
    const b = parseCleanNumber(pr[2]);
    if (a !== null && b !== null && b > a) {
      out.priceRange = {
        min: a,
        max: b,
        unit: "¥",
        display: `¥${formatCompactNum(a)}-${formatCompactNum(b)}`,
      };
      residualSubtitle = residualSubtitle.replace(pRangeRe, " ");
    }
  }
  if (!out.priceRange) {
    const pScalarRe =
      /(?:人均\s*[:：约]?\s*[¥￥$]?\s*(\d{1,7}(?:,\d{3})*(?:\.\d+)?)\s*(?:元|块)?|[¥￥$]\s*(\d{1,7}(?:,\d{3})*(?:\.\d+)?)|(?:约)?\s*(\d{1,7}(?:,\d{3})*(?:\.\d+)?)\s*(?:元|块)(?:\/人|起)?)/;
    const ps = combined.match(pScalarRe);
    if (ps) {
      const rawNum = ps[1] ?? ps[2] ?? ps[3];
      const val = rawNum ? parseCleanNumber(rawNum) : null;
      if (val !== null) {
        out.priceScalar = {
          value: val,
          unit: "¥",
          display: `¥${formatCompactNum(val)}`,
        };
        residualSubtitle = residualSubtitle.replace(pScalarRe, " ");
      }
    }
  }

  // 8. Distance (520m, 1.2km, 800米 — never match wind speed like 6.5km/h)
  const distRe =
    /(?:距|约)?\s*(\d+(?:\.\d+)?)\s*(km|公里|千米|m|米)(?!\s*\/\s*[hs秒时])(?![a-zA-Z])/i;
  const dm = combined.match(distRe);
  if (dm) {
    const val = parseCleanNumber(dm[1]);
    if (val !== null) {
      const u = dm[2].toLowerCase();
      const meters =
        u === "km" || u === "公里" || u === "千米"
          ? Math.round(val * 1000)
          : Math.round(val);
      out.distanceM = {
        value: meters,
        display:
          meters >= 1000
            ? `${formatCompactNum(meters / 1000)}km`
            : `${meters}m`,
      };
      residualSubtitle = residualSubtitle.replace(distRe, " ");
    }
  }

  // Clean residual condition text (trim redundant temporal prefixes like "元旦 " when already clear)
  out.conditionText = residualSubtitle
    .replace(/(?:元旦|今日|今天|明日|明天|1\/1)\s*/g, "")
    .replace(/[·•|｜,，、;；]+/g, " · ")
    .replace(/\s+/g, " ")
    .replace(/^[·\s]+|[·\s]+$/g, "")
    .trim();

  // Deduplicate tags against already-extracted numeric metrics & badge
  const badgeLower = (item.badge ?? "").trim().toLowerCase();
  const seenTags = new Set<string>();
  for (const tag of item.tags) {
    const t = tag.trim();
    if (!t) continue;
    const tl = t.toLowerCase();
    if (badgeLower && tl === badgeLower) continue;
    if (out.rainPct && rainExplicitRe.test(t)) continue;
    if (out.humidityPct && humRe.test(t)) continue;
    if (out.rating && /^\s*(?:评分|口碑)?\s*\d(?:\.\d)?\s*分?\s*$/.test(t)) continue;
    if (out.priceScalar && /^\s*(?:人均|约)?\s*[¥￥$]?\d+(?:元|块)?起?\s*$/.test(t)) continue;
    if (out.distanceM && /^\s*(?:距|约)?\s*\d+(?:\.\d+)?\s*(?:km|m|米|公里)\s*$/i.test(t)) continue;
    if (seenTags.has(tl)) continue;
    seenTags.add(tl);
    out.cleanTags.push(t);
  }

  return out;
}

/**
 * Analyzes `item_card_grid` items to elevate numerical comparisons into Apple HIG views:
 * - 2 items with shared metrics -> `side_by_side_vs` (Side-by-Side Split Matrix + Range/Proportional Bars + Deltas)
 * - 3+ items with shared metrics -> `aligned_metric_list` (Aligned Comparison Rows + Right-Aligned Tabular Values + Bars)
 * - Pure qualitative items -> `standard_cards`
 */
export function analyzeCardComparison(
  items: Array<{
    title: string;
    subtitle: string;
    badge?: string;
    tags: string[];
  }>,
): CardComparisonAnalysis {
  if (items.length < 2) {
    return {
      viewMode: "standard_cards",
      items: items.map((it, idx) => ({
        itemIdx: idx,
        title: it.title,
        heroValue: null,
        heroDomain: "text",
        conditionText: it.subtitle,
        badge: it.badge,
        cleanTags: it.tags,
        rawSubtitle: it.subtitle,
      })),
      metrics: [],
    };
  }

  const extracted = items.map((it) => extractMetricsFromCard(it));
  const metrics: CardComparisonMetricRow[] = [];

  // Helper to assemble a range metric row
  const pushRangeRow = (
    key: string,
    label: string,
    domain: ComparableDomain,
    unit: string,
    higherIsBetter: boolean | null,
    getter: (e: ExtractedCardMetrics) => { min: number; max: number; display: string } | undefined,
  ) => {
    const present = extracted
      .map((e, idx) => ({ idx, val: getter(e) }))
      .filter((x): x is { idx: number; val: { min: number; max: number; display: string } } => Boolean(x.val));
    if (present.length < 2) return;
    const globalMin = Math.min(...present.map((p) => p.val.min));
    const globalMax = Math.max(...present.map((p) => p.val.max));
    const bestMid =
      higherIsBetter === null
        ? null
        : higherIsBetter
          ? Math.max(...present.map((p) => (p.val.min + p.val.max) / 2))
          : Math.min(...present.map((p) => (p.val.min + p.val.max) / 2));

    let winnerIdx: number | null = null;
    let deltaSummary: string | null = null;
    if (items.length === 2 && present.length === 2) {
      const a = present[0].val;
      const b = present[1].val;
      const delta = buildTwoEntityDeltaSummary(
        items[0].title,
        items[1].title,
        {
          kind: "range",
          min: a.min,
          max: a.max,
          sortValue: (a.min + a.max) / 2,
          unit,
          domain,
          higherIsBetter,
          raw: a.display,
        },
        {
          kind: "range",
          min: b.min,
          max: b.max,
          sortValue: (b.min + b.max) / 2,
          unit,
          domain,
          higherIsBetter,
          raw: b.display,
        },
      );
      winnerIdx = delta.winnerIdx;
      deltaSummary = delta.deltaSummary;
    }

    const entries: CardComparisonMetricEntry[] = extracted.map((e, idx) => {
      const v = getter(e);
      if (!v) {
        return { itemIdx: idx, displayValue: "—", isBest: false };
      }
      const { startPct, widthPct } = computeRangeBarGeometry(
        v.min,
        v.max,
        globalMin,
        globalMax,
      );
      const mid = (v.min + v.max) / 2;
      const isBest =
        winnerIdx !== null
          ? winnerIdx === idx
          : bestMid !== null && Math.abs(mid - bestMid) < 1e-6;
      return {
        itemIdx: idx,
        displayValue: v.display,
        min: v.min,
        max: v.max,
        startPct,
        widthPct,
        isBest,
      };
    });

    metrics.push({
      key,
      label,
      kind: "range",
      domain,
      unit,
      higherIsBetter,
      globalMin,
      globalMax,
      entries,
      winnerIdx,
      deltaSummary,
    });
  };

  // Helper to assemble a scalar metric row
  const pushScalarRow = (
    key: string,
    label: string,
    domain: ComparableDomain,
    unit: string,
    higherIsBetter: boolean | null,
    getter: (e: ExtractedCardMetrics) => { value: number; display: string } | undefined,
  ) => {
    const present = extracted
      .map((e, idx) => ({ idx, val: getter(e) }))
      .filter((x): x is { idx: number; val: { value: number; display: string } } => Boolean(x.val));
    if (present.length < 2) return;
    const globalMin = Math.min(...present.map((p) => p.val.value));
    const globalMax = Math.max(...present.map((p) => p.val.value));
    const allEqual = Math.abs(globalMax - globalMin) < 1e-6;
    const bestVal =
      higherIsBetter === null || allEqual
        ? null
        : higherIsBetter
          ? globalMax
          : globalMin;

    let winnerIdx: number | null = null;
    let deltaSummary: string | null = null;
    if (items.length === 2 && present.length === 2) {
      const a = present[0].val;
      const b = present[1].val;
      const delta = buildTwoEntityDeltaSummary(
        items[0].title,
        items[1].title,
        {
          kind: "scalar",
          value: a.value,
          sortValue: a.value,
          unit,
          domain,
          higherIsBetter,
          raw: a.display,
        },
        {
          kind: "scalar",
          value: b.value,
          sortValue: b.value,
          unit,
          domain,
          higherIsBetter,
          raw: b.display,
        },
      );
      winnerIdx = delta.winnerIdx;
      deltaSummary = delta.deltaSummary;
    }

    const entries: CardComparisonMetricEntry[] = extracted.map((e, idx) => {
      const v = getter(e);
      if (!v) {
        return { itemIdx: idx, displayValue: "—", isBest: false };
      }
      const widthPct = computeScalarBarPct(v.value, globalMin, globalMax, domain);
      const isBest =
        winnerIdx !== null
          ? winnerIdx === idx
          : bestVal !== null && Math.abs(v.value - bestVal) < 1e-6;
      return {
        itemIdx: idx,
        displayValue: v.display,
        value: v.value,
        startPct: 0,
        widthPct,
        isBest,
      };
    });

    metrics.push({
      key,
      label,
      kind: "scalar",
      domain,
      unit,
      higherIsBetter,
      globalMin,
      globalMax,
      entries,
      winnerIdx,
      deltaSummary,
    });
  };

  pushRangeRow("tempRange", "气温区间", "temperature", "°C", null, (e) => e.tempRange);
  pushScalarRow("tempScalar", "当前气温", "temperature", "°C", null, (e) => e.tempScalar);
  pushScalarRow("feelsLike", "体感温度", "temperature", "°C", null, (e) => e.feelsLike);
  pushScalarRow("rainPct", "降水概率", "rain", "%", false, (e) => e.rainPct);
  pushScalarRow("humidityPct", "相对湿度", "humidity", "%", null, (e) => e.humidityPct);
  pushScalarRow("rating", "评分", "rating", "分", true, (e) => e.rating);
  pushRangeRow("priceRange", "人均区间", "price", "¥", false, (e) => e.priceRange);
  pushScalarRow("priceScalar", "人均价格", "price", "¥", false, (e) => e.priceScalar);
  pushScalarRow("distanceM", "距离", "distance", "m", false, (e) => e.distanceM);

  const summaries: ParsedCardItemSummary[] = items.map((it, idx) => {
    const e = extracted[idx];
    const heroValue =
      e.tempRange?.display ??
      e.tempScalar?.display ??
      e.rating?.display ??
      e.priceScalar?.display ??
      e.priceRange?.display ??
      e.rainPct?.display ??
      null;
    const heroDomain: ComparableDomain = e.tempRange || e.tempScalar
      ? "temperature"
      : e.rating
        ? "rating"
        : e.priceScalar || e.priceRange
          ? "price"
          : e.rainPct
            ? "rain"
            : "text";
    return {
      itemIdx: idx,
      title: it.title,
      heroValue,
      heroDomain,
      conditionText: e.conditionText,
      badge: it.badge,
      cleanTags: e.cleanTags,
      rawSubtitle: it.subtitle,
    };
  });

  if (items.length === 2 && metrics.length >= 1) {
    return {
      viewMode: "side_by_side_vs",
      items: summaries,
      metrics,
    };
  }

  if (items.length >= 3 && metrics.length >= 1) {
    return {
      viewMode: "aligned_metric_list",
      items: summaries,
      metrics,
    };
  }

  return {
    viewMode: "standard_cards",
    items: summaries,
    metrics,
  };
}
