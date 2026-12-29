import { z } from "zod";
import type { HardwareScenarioId } from "@/lib/catalog/hardware";
import type { UiBlueprint } from "@/lib/schemas/pipeline";

const WEEKDAY_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

export function formatTodayDateInfo(now = new Date()): {
  isoDate: string;
  year: number;
  displayZh: string;
} {
  // Use Asia/Shanghai (+08:00) calendar day for Chinese users
  const shanghaiMs = now.getTime() + 8 * 60 * 60 * 1000;
  const d = new Date(shanghaiMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const weekday = WEEKDAY_ZH[d.getUTCDay()];
  const isoDate = `${year}-${month}-${day}`;
  return {
    isoDate,
    year,
    displayZh: `${isoDate}（${weekday}）`,
  };
}

export const CanonicalFactSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  value: z.string().min(1),
  unit: z.string().optional(),
  source: z.enum(["live_api", "model_anchor", "web_image"]).default("model_anchor"),
});

export type CanonicalFact = z.infer<typeof CanonicalFactSchema>;

export const SharedFactAnchorSchema = z.object({
  asOfDate: z.string().min(1),
  isoDate: z.string().min(1),
  prompt: z.string().min(1),
  coreVerdict: z.string().min(1),
  canonicalFacts: z.array(CanonicalFactSchema).default([]),
  liveGroundingSnippet: z.string().default(""),
  liveDataSources: z
    .array(
      z.object({
        kind: z.enum(["weather", "places", "route", "fx", "images"]),
        provider: z.string(),
        providerLabel: z.string(),
        query: z.string(),
        latencyMs: z.number(),
        summary: z.string(),
        ok: z.boolean(),
      }),
    )
    .default([]),
  webImages: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        imageUrl: z.string(),
        sourceUrl: z.string().optional(),
        sourceLabel: z.string(),
        width: z.number().optional(),
        height: z.number().optional(),
        caption: z.string().optional(),
      }),
    )
    .default([]),
  generatedAt: z.string().min(1),
  latencyMs: z.number().default(0),
  provider: z.enum(["ark", "mock"]).default("mock"),
});

export type SharedFactAnchor = z.infer<typeof SharedFactAnchorSchema>;

export interface FactCheckItem {
  status: "verified" | "warning";
  category: "date" | "live_api" | "anchor_sync" | "data_quality";
  message: string;
}

export interface FactVerificationReport {
  asOfDate: string;
  score: number;
  verifiedCount: number;
  warningCount: number;
  checks: FactCheckItem[];
}

export interface CrossHardwareConsistencyReport {
  asOfDate: string;
  consistencyScore: number;
  comparedHardware: HardwareScenarioId[];
  matchedFacts: string[];
  discrepancies: string[];
  perHardwareAccuracy: Partial<Record<HardwareScenarioId, number>>;
}

export const WebFactCitationSchema = z.object({
  title: z.string().min(1),
  url: z.string().url(),
  sourceLabel: z.string().min(1),
  snippet: z.string().optional(),
});

export type WebFactCitation = z.infer<typeof WebFactCitationSchema>;

export const WebFactWidgetStatusSchema = z.object({
  widgetId: z.string().min(1),
  widgetTitle: z.string().min(1),
  status: z.enum(["verified", "patched", "uncertain"]),
  note: z.string().min(1),
  sourceLabel: z.string().optional(),
  sourceUrl: z.string().optional(),
});

export type WebFactWidgetStatus = z.infer<typeof WebFactWidgetStatusSchema>;

export const WebFactPatchSchema = z.object({
  widgetId: z.string().min(1),
  widgetTitle: z.string().min(1),
  fieldSummary: z.string().min(1),
  beforeValue: z.string().min(1),
  afterValue: z.string().min(1),
  reason: z.string().min(1),
  patchedPayloadJson: z.string().min(2),
  sourceLabel: z.string().min(1),
  sourceUrl: z.string().optional(),
});

export type WebFactPatch = z.infer<typeof WebFactPatchSchema>;

export const WebFactCheckReportSchema = z.object({
  status: z.enum(["verified", "patched", "skipped", "error"]),
  providerLabel: z.string().min(1),
  asOfDate: z.string().min(1),
  latencyMs: z.number().default(0),
  queries: z.array(z.string()).default([]),
  summary: z.string().min(1),
  sources: z.array(WebFactCitationSchema).default([]),
  widgetStatuses: z.array(WebFactWidgetStatusSchema).default([]),
  patches: z.array(WebFactPatchSchema).default([]),
});

export type WebFactCheckReport = z.infer<typeof WebFactCheckReportSchema>;

export function formatFactAnchorForPrompt(
  anchor?: SharedFactAnchor,
  options?: { includeWebImages?: boolean },
): string {
  if (!anchor) {
    const today = formatTodayDateInfo();
    return `\n【当前真实日期基线】今天是 **${today.displayZh}**（ISO: ${today.isoDate}）。涉及日程/天气/政策/价格日期时必须基于 ${today.isoDate}，严禁编造 2024 或 2025 年的过期日期！`;
  }
  const factLines = anchor.canonicalFacts
    .map(
      (f) =>
        `- ${f.label}: ${f.value}${f.unit && !f.value.includes(f.unit) ? f.unit : ""} (${
          f.source === "live_api" ? "实时API锁定" : "跨端统一基线"
        })`,
    )
    .join("\n");
  const imgLines =
    options?.includeWebImages && anchor.webImages.length > 0
      ? `\n已验证 Web 实景图（media_gallery 请直接引用以下真实 HTTPS URL）：\n${anchor.webImages
          .map((im, i) => `  ${i + 1}. ${im.title} -> ${im.imageUrl}`)
          .join("\n")}`
      : "";
  return `\n\n【权威跨硬件事实基线 · 必须严格对齐（当前日期 ${anchor.asOfDate}）】
- 统一核心结论：${anchor.coreVerdict}
${factLines}${imgLines}
- **一致性铁律**：所有数值、日期、气温、价格、地点与结论必须与上述事实基线保持一致，不得自行编造冲突数字或使用过时年份！`;
}

/**
 * Audits a single UiBlueprint for factual accuracy, date freshness, NaN/placeholder leaks,
 * live API agreement, and alignment with the shared canonical fact anchor.
 */
export function auditBlueprintFacts(
  blueprint: UiBlueprint,
  anchor?: SharedFactAnchor,
): FactVerificationReport {
  const today = formatTodayDateInfo();
  const checks: FactCheckItem[] = [];
  const rawBlob = JSON.stringify({
    intent: blueprint.intent,
    widgetData: blueprint.dataTrack.widgetData,
    initialState: blueprint.dataTrack.initialState,
  });

  // 1. Check stale date hallucinations (e.g., 2024-xx-xx or 2025-xx-xx when today is 2026+)
  const dateMatches = rawBlob.match(/202\d-\d{2}-\d{2}/g) ?? [];
  const staleDates = Array.from(
    new Set(
      dateMatches.filter((d) => {
        const yr = Number(d.slice(0, 4));
        return Number.isFinite(yr) && yr < today.year;
      }),
    ),
  );
  if (staleDates.length > 0) {
    checks.push({
      status: "warning",
      category: "date",
      message: `检测到过期日期 ${staleDates.slice(0, 3).join(", ")}（当前基准日期为 ${today.isoDate}）`,
    });
  } else {
    checks.push({
      status: "verified",
      category: "date",
      message: `时间口径校验通过（未出现早于 ${today.year} 年的过期日期）`,
    });
  }

  // 2. Check NaN / undefined / broken numeric values
  if (/(?:^|[^\w])(?:NaN|Infinity|undefined)(?:[^\w]|$)/.test(rawBlob)) {
    checks.push({
      status: "warning",
      category: "data_quality",
      message: "检测到 NaN / Infinity / undefined 异常计算文本，建议核对公式分母保护",
    });
  } else {
    checks.push({
      status: "verified",
      category: "data_quality",
      message: "数值完整性复核通过（零 NaN / Infinity / undefined 异常）",
    });
  }

  // 3. Verify live API weather consistency if present (accepting both current temp and verified 3-day forecast bounds)
  const weatherTrace = (blueprint.liveDataSources ?? []).find(
    (t) => t.kind === "weather" && t.ok,
  );
  if (weatherTrace) {
    const extractTemps = (text: string): number[] => {
      const vals: number[] = [];
      for (const m of text.matchAll(
        /(-?\d+(?:\.\d+)?)\s*(?:[~～\-–—]\s*(-?\d+(?:\.\d+)?)\s*)?°C/g,
      )) {
        const a = Number(m[1]);
        if (Number.isFinite(a) && a > -50 && a < 60) vals.push(a);
        if (m[2] !== undefined) {
          const b = Number(m[2]);
          if (Number.isFinite(b) && b > -50 && b < 60) vals.push(b);
        }
      }
      return vals;
    };

    const refSourceText = [
      weatherTrace.summary,
      anchor?.liveGroundingSnippet ?? "",
      anchor?.coreVerdict ?? "",
    ].join(" ");
    const apiTemps = extractTemps(refSourceText);
    const payloadTemps = extractTemps(rawBlob);

    if (apiTemps.length > 0 && payloadTemps.length > 0) {
      const apiMin = Math.min(...apiTemps);
      const apiMax = Math.max(...apiTemps);
      let minDiff = Infinity;
      for (const pt of payloadTemps) {
        for (const rt of apiTemps) {
          minDiff = Math.min(minDiff, Math.abs(pt - rt));
        }
        if (pt >= apiMin - 1 && pt <= apiMax + 1) {
          minDiff = Math.min(minDiff, 0);
        }
      }
      if (minDiff <= 3.5) {
        checks.push({
          status: "verified",
          category: "live_api",
          message: `实测气象一致（API 口径 ${apiMin === apiMax ? `${apiMin}°C` : `${apiMin}~${apiMax}°C`}，误差 ≤${minDiff.toFixed(1)}°C）`,
        });
      } else {
        checks.push({
          status: "warning",
          category: "live_api",
          message: `界面气温（${payloadTemps[0]}°C）偏离实时 API 口径（${apiMin === apiMax ? `${apiMin}°C` : `${apiMin}~${apiMax}°C`}）达 ${minDiff.toFixed(1)}°C`,
        });
      }
    }
  }

  // 4. Verify shared canonical fact anchor coverage if provided
  if (anchor && anchor.canonicalFacts.length > 0) {
    const numericFacts = anchor.canonicalFacts.filter(
      (f) => f.key !== "current_date" && /\d/.test(f.value),
    );
    if (numericFacts.length > 0) {
      let matched = 0;
      for (const f of numericFacts) {
        const nums = f.value.match(/-?\d+(?:\.\d+)?/g) ?? [];
        if (nums.some((n) => rawBlob.includes(n))) {
          matched += 1;
        }
      }
      if (matched > 0) {
        checks.push({
          status: "verified",
          category: "anchor_sync",
          message: `与跨硬件事实基线对齐（命中 ${matched}/${numericFacts.length} 项核心量化指标）`,
        });
      } else {
        checks.push({
          status: "warning",
          category: "anchor_sync",
          message: `当前端数据未显式引用跨硬件事实基线的量化数值（0/${numericFacts.length}）`,
        });
      }
    }
  }

  const verifiedCount = checks.filter((c) => c.status === "verified").length;
  const warningCount = checks.filter((c) => c.status === "warning").length;
  const score = Math.max(0, Math.min(100, 100 - warningCount * 18));

  return {
    asOfDate: anchor?.asOfDate ?? today.displayZh,
    score,
    verifiedCount,
    warningCount,
    checks,
  };
}

function extractBlueprintNumericSignals(bp: UiBlueprint): {
  temps: number[];
  years: number[];
  currencies: number[];
  weightsGrams: number[];
} {
  const text = JSON.stringify(bp.dataTrack.widgetData);
  const temps = Array.from(text.matchAll(/(-?\d+(?:\.\d+)?)\s*°C/g))
    .map((m) => Number(m[1]))
    .filter((n) => Number.isFinite(n) && n > -50 && n < 60);
  const years = Array.from(text.matchAll(/\b(202\d)-\d{2}-\d{2}\b/g))
    .map((m) => Number(m[1]))
    .filter(Number.isFinite);
  const currencies = Array.from(text.matchAll(/¥\s*(\d[\d,]*(?:\.\d+)?)/g))
    .map((m) => Number(m[1].replace(/,/g, "")))
    .filter((n) => Number.isFinite(n) && n > 0);
  const weightsGrams = Array.from(text.matchAll(/(\d+(?:\.\d+)?)\s*(?:g|克)/gi))
    .map((m) => Number(m[1]))
    .filter((n) => Number.isFinite(n) && n > 0);
  return { temps, years, currencies, weightsGrams };
}

/**
 * Compares all completed hardware blueprints from a parallel run to surface
 * cross-hardware factual agreement and flag any contradictions across platforms.
 */
export function auditCrossHardwareConsistency(
  runsByHardware: Partial<Record<HardwareScenarioId, UiBlueprint>>,
  anchor?: SharedFactAnchor,
): CrossHardwareConsistencyReport {
  const today = formatTodayDateInfo();
  const entries = Object.entries(runsByHardware).filter(
    (entry): entry is [HardwareScenarioId, UiBlueprint] => Boolean(entry[1]),
  );
  const comparedHardware = entries.map(([hw]) => hw);
  const matchedFacts: string[] = [];
  const discrepancies: string[] = [];
  const perHardwareAccuracy: Partial<Record<HardwareScenarioId, number>> = {};

  if (anchor) {
    matchedFacts.push(`共享权威基线日期：${anchor.asOfDate}`);
  }

  for (const [hw, bp] of entries) {
    const report = bp.factVerification ?? auditBlueprintFacts(bp, anchor);
    perHardwareAccuracy[hw] = report.score;
    for (const c of report.checks) {
      if (c.status === "warning") {
        discrepancies.push(`[${hw}] ${c.message}`);
      }
    }
  }

  if (entries.length >= 2) {
    const signals = entries.map(([hw, bp]) => ({
      hw,
      sig: extractBlueprintNumericSignals(bp),
    }));

    // Temperature agreement check
    const tempNodes = signals
      .filter((s) => s.sig.temps.length > 0)
      .map((s) => ({ hw: s.hw, primaryTemp: s.sig.temps[0] }));
    if (tempNodes.length >= 2) {
      const vals = tempNodes.map((n) => n.primaryTemp);
      const spread = Math.max(...vals) - Math.min(...vals);
      if (spread <= 3) {
        matchedFacts.push(
          `跨 ${tempNodes.length} 端气温一致（${Math.min(...vals)}~${Math.max(...vals)}°C，误差 ≤${spread.toFixed(1)}°C）`,
        );
      } else {
        discrepancies.push(
          `多端气温存在偏差（${tempNodes
            .map((n) => `${n.hw}:${n.primaryTemp}°C`)
            .join(" vs ")}，差值 ${spread.toFixed(1)}°C）`,
        );
      }
    }

    // Calendar year agreement check
    const allYears = Array.from(new Set(signals.flatMap((s) => s.sig.years)));
    if (allYears.length === 1) {
      matchedFacts.push(`跨端年份统一（${allYears[0]} 年）`);
    } else if (allYears.length > 1) {
      discrepancies.push(`多端年份不一致：同时出现 ${allYears.join(" / ")} 年`);
    }

    // Anchor fact cross-platform check
    if (anchor && anchor.canonicalFacts.length > 0) {
      const keyAnchorFacts = anchor.canonicalFacts.filter(
        (f) => f.key !== "current_date",
      );
      let alignedFactCount = 0;
      for (const fact of keyAnchorFacts) {
        const nums = fact.value.match(/-?\d+(?:\.\d+)?/g) ?? [];
        if (nums.length === 0) continue;
        const hits = entries.filter(([, bp]) => {
          const blob = JSON.stringify(bp.dataTrack.widgetData);
          return nums.some((n) => blob.includes(n));
        }).length;
        if (hits >= Math.ceil(entries.length * 0.6)) {
          alignedFactCount += 1;
        }
      }
      if (alignedFactCount > 0) {
        matchedFacts.push(
          `${alignedFactCount} 项核心量化锚点在多硬件端一致复现（共 ${entries.length} 端）`,
        );
      }
    }
  }

  const avgAccuracy =
    comparedHardware.length > 0
      ? Math.round(
          comparedHardware.reduce(
            (acc, hw) => acc + (perHardwareAccuracy[hw] ?? 100),
            0,
          ) / comparedHardware.length,
        )
      : 100;
  const consistencyScore = Math.max(
    0,
    Math.min(100, Math.round(avgAccuracy - discrepancies.length * 8)),
  );

  return {
    asOfDate: anchor?.asOfDate ?? today.displayZh,
    consistencyScore,
    comparedHardware,
    matchedFacts,
    discrepancies,
    perHardwareAccuracy,
  };
}

const NON_PATCHABLE_CONTROL_TYPES = new Set([
  "parameter_slider",
  "segmented_toggle",
  "stepper_toggle_group",
  "tab_switcher",
  "filter_bar",
  "date_time_picker",
  "form_group",
  "action_bar",
]);

/**
 * Safely applies verified web fact-check patches onto a UiBlueprint's dataTrack.widgetData:
 * - Never touches interactive control widgets (sliders/tabs/toggles/filters/actions).
 * - Drops patches targeting unknown widgetIds or invalid/non-object JSON payloads.
 * - Preserves already-hydrated HTTPS imageUrls inside media_gallery items if omitted by patch.
 * - Re-computes blueprint.factVerification after patching.
 */
export function applyWebFactPatchesToBlueprint(
  blueprint: UiBlueprint,
  report: WebFactCheckReport,
): UiBlueprint {
  const widgetById = new Map(
    blueprint.widgetPlan.widgets.map((w) => [w.id, w]),
  );
  const existingPayloadById = new Map<string, Record<string, unknown>>();
  for (const entry of blueprint.dataTrack.widgetData) {
    try {
      const parsed = JSON.parse(entry.payloadJson) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existingPayloadById.set(
          entry.widgetId,
          parsed as Record<string, unknown>,
        );
      }
    } catch {
      // ignore malformed original entry
    }
  }

  const appliedPatches: WebFactPatch[] = [];
  const nextPayloadJsonById = new Map<string, string>();

  for (const patch of report.patches) {
    const widget = widgetById.get(patch.widgetId);
    if (!widget) continue;
    if (NON_PATCHABLE_CONTROL_TYPES.has(widget.componentType)) continue;

    let parsedPatch: unknown;
    try {
      parsedPatch = JSON.parse(patch.patchedPayloadJson);
    } catch {
      continue;
    }
    if (
      !parsedPatch ||
      typeof parsedPatch !== "object" ||
      Array.isArray(parsedPatch) ||
      Object.keys(parsedPatch as Record<string, unknown>).length === 0
    ) {
      continue;
    }

    const patchObj = { ...(parsedPatch as Record<string, unknown>) };

    // Preserve verified HTTPS imageUrls on media_gallery items if patch omitted them
    if (widget.componentType === "media_gallery" && Array.isArray(patchObj.items)) {
      const prevItems = Array.isArray(existingPayloadById.get(widget.id)?.items)
        ? (existingPayloadById.get(widget.id)!.items as Array<Record<string, unknown>>)
        : [];
      const prevUrlById = new Map<string, string>();
      const prevUrlByTitle = new Map<string, string>();
      for (const it of prevItems) {
        if (typeof it?.imageUrl === "string" && /^https:\/\//i.test(it.imageUrl)) {
          if (typeof it.id === "string") prevUrlById.set(it.id, it.imageUrl);
          if (typeof it.title === "string") prevUrlByTitle.set(it.title, it.imageUrl);
        }
      }
      patchObj.items = (patchObj.items as Array<Record<string, unknown>>).map(
        (it, idx) => {
          if (typeof it?.imageUrl === "string" && /^https:\/\//i.test(it.imageUrl)) {
            return it;
          }
          const restored =
            (typeof it?.id === "string" ? prevUrlById.get(it.id) : undefined) ??
            (typeof it?.title === "string" ? prevUrlByTitle.get(it.title) : undefined) ??
            (typeof prevItems[idx]?.imageUrl === "string"
              ? (prevItems[idx].imageUrl as string)
              : undefined);
          return restored ? { ...it, imageUrl: restored } : it;
        },
      );
    }

    const serialized = JSON.stringify(patchObj);
    nextPayloadJsonById.set(patch.widgetId, serialized);
    appliedPatches.push({
      ...patch,
      patchedPayloadJson: serialized,
    });
  }

  const existingIds = new Set(blueprint.dataTrack.widgetData.map((d) => d.widgetId));
  const updatedWidgetData = blueprint.dataTrack.widgetData.map((entry) => {
    const replacement = nextPayloadJsonById.get(entry.widgetId);
    return replacement ? { ...entry, payloadJson: replacement } : entry;
  });

  // Append patched entries if a factual widget was missing from base widgetData
  for (const [wid, payloadJson] of nextPayloadJsonById.entries()) {
    if (!existingIds.has(wid)) {
      updatedWidgetData.push({ widgetId: wid, payloadJson });
    }
  }

  const normalizedReport: WebFactCheckReport = {
    ...report,
    status:
      appliedPatches.length > 0
        ? "patched"
        : report.status === "patched"
          ? "verified"
          : report.status,
    patches: appliedPatches,
  };

  const patchedBlueprint: UiBlueprint = {
    ...blueprint,
    dataTrack: {
      ...blueprint.dataTrack,
      widgetData: updatedWidgetData,
    },
    webFactCheck: normalizedReport,
  };

  return {
    ...patchedBlueprint,
    factVerification: auditBlueprintFacts(
      patchedBlueprint,
      patchedBlueprint.sharedFactAnchor,
    ),
  };
}

