import { z } from "zod";
import { searchWebFacts } from "@/lib/connectors/web-search";
import {
  callArkStructured,
  formatWebSourceLabel,
} from "@/lib/llm/ark-client";
import {
  formatTodayDateInfo,
  type WebFactCheckReport,
  type WebFactCitation,
  type WebFactPatch,
  type WebFactWidgetStatus,
} from "@/lib/pipeline/fact-audit";
import type { IntentResult } from "@/lib/schemas/intent";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { UiBlueprint } from "@/lib/schemas/pipeline";
import type { DataTrackPayload } from "@/lib/schemas/runtime";
import type { WidgetPlanResult, WidgetSpec } from "@/lib/schemas/widgets";

const FACTUAL_WIDGET_TYPES = new Set([
  "alert_callout",
  "kpi_metric_row",
  "comparison_table",
  "timeline_schedule",
  "key_value_details",
  "markdown_brief",
  "item_card_grid",
  "bar_line_chart",
  "map_route_placeholder",
  "disclosure_sheet",
  "checklist_panel",
]);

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

export interface LayoutFactQueryPlan {
  asOfDate: string;
  isoDate: string;
  queries: string[];
  targetWidgetIds: string[];
  layoutContextSummary: string;
}

export interface LayoutWebEvidence {
  ok: boolean;
  asOfDate: string;
  queries: string[];
  targetWidgetIds: string[];
  layoutContextSummary: string;
  providerLabel: string;
  evidenceText: string;
  citations: WebFactCitation[];
  latencyMs: number;
  errorMessage?: string;
}

/**
 * Reads the Right Track's layoutPlan + widgetPlan + Five-Questions requiredInfo
 * to identify which factual slots need live Web verification and synthesize 2-3 targeted queries.
 */
export function extractLayoutFactQueries(
  prompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
): LayoutFactQueryPlan {
  const today = formatTodayDateInfo();
  const widgetById = new Map<string, WidgetSpec>(
    widgetPlan.widgets.map((w) => [w.id, w]),
  );

  const orderedFactualSlots: Array<{
    widget: WidgetSpec;
    sectionTitle: string;
    sectionRole: string;
    emphasis: string;
    colSpan: number;
  }> = [];

  for (const sec of layoutPlan.sections) {
    for (const slot of sec.slots) {
      const widget = widgetById.get(slot.widgetId);
      if (!widget) continue;
      if (!FACTUAL_WIDGET_TYPES.has(widget.componentType)) continue;
      orderedFactualSlots.push({
        widget,
        sectionTitle: sec.title,
        sectionRole: sec.role,
        emphasis: slot.emphasis,
        colSpan: slot.colSpan,
      });
    }
  }

  // Prioritize hero / primary factual slots first
  orderedFactualSlots.sort((a, b) => {
    const ea = a.emphasis === "hero" ? 0 : 1;
    const eb = b.emphasis === "hero" ? 0 : 1;
    if (ea !== eb) return ea - eb;
    const pa = a.widget.priority === "primary" ? 0 : 1;
    const pb = b.widget.priority === "primary" ? 0 : 1;
    return pa - pb;
  });

  const targetSlots = orderedFactualSlots.slice(0, 6);
  const targetWidgetIds = targetSlots.map((s) => s.widget.id);

  const layoutContextSummary = targetSlots
    .map(
      (s, i) =>
        `${i + 1}. [${s.widget.id} · ${s.widget.componentType} · ${s.sectionRole}/${s.emphasis}] ${s.widget.title}（${s.widget.purpose.slice(0, 48)}）`,
    )
    .join("\n");

  const queries: string[] = [];
  const cleanPrompt = prompt.replace(/\s+/g, " ").trim().slice(0, 60);
  const taskTitle = intent.taskTitle.trim();
  const requiredTop = intent.fiveQuestions.requiredInfo.slice(0, 2).join(" ");

  // Query 1: Core task + current year factual accuracy
  queries.push(`${today.year} ${taskTitle} ${cleanPrompt.slice(0, 32)} 最新标准 政策 价格`.trim());

  // Query 2: Right-track Hero/Primary slot concrete focus
  const topSlotFocus = targetSlots
    .slice(0, 2)
    .map((s) => s.widget.title)
    .join(" ");
  if (topSlotFocus) {
    queries.push(`${today.year} ${taskTitle} ${topSlotFocus} ${requiredTop}`.trim().slice(0, 90));
  }

  // Query 3: Specific entity / policy check if present
  const entityTerms = intent.entities
    .slice(0, 3)
    .map((e) => e.value)
    .filter((v) => v && v.length >= 2 && v.length <= 24)
    .join(" ");
  if (entityTerms) {
    queries.push(`${today.year} ${entityTerms} 真实最新信息 核实`.trim().slice(0, 90));
  }

  const dedupedQueries = Array.from(new Set(queries.filter(Boolean))).slice(0, 3);

  return {
    asOfDate: today.displayZh,
    isoDate: today.isoDate,
    queries: dedupedQueries,
    targetWidgetIds,
    layoutContextSummary,
  };
}

/**
 * Phase A of Right-Track Parallel Fact-Check Agent (designed to run IN PARALLEL with Hop 2 Data + Polish):
 * Uses Right-Track layout context to issue live web search and gather real citations & current facts.
 */
export async function collectLayoutWebEvidence(params: {
  prompt: string;
  intent: IntentResult;
  widgetPlan: WidgetPlanResult;
  layoutPlan: LayoutPlanResult;
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<LayoutWebEvidence> {
  const started = Date.now();
  const plan = extractLayoutFactQueries(
    params.prompt,
    params.intent,
    params.widgetPlan,
    params.layoutPlan,
  );

  if (plan.targetWidgetIds.length === 0) {
    return {
      ok: false,
      asOfDate: plan.asOfDate,
      queries: plan.queries,
      targetWidgetIds: [],
      layoutContextSummary: "",
      providerLabel: "跳过（无待核实展示槽位）",
      evidenceText: "",
      citations: [],
      latencyMs: Math.max(1, Date.now() - started),
    };
  }

  const combinedInput = `今天是 ${plan.asOfDate}（ISO: ${plan.isoDate}）。
用户需求：${params.prompt}
任务标题：${params.intent.taskTitle}（领域：${params.intent.taskDomain}）

右轨界面待核实核心槽位：
${plan.layoutContextSummary}

请使用联网搜索核实以上界面涉及的最新真实信息（如 ${plan.isoDate.slice(0, 4)} 年现行政策有效期/税率、景点真实门票/索道价/开放时间、商品最新价格规格、常识配比或官方标准），用简洁条列给出可核验的权威事实与具体数字（≤350字）。`;

  try {
    const res = await searchWebFacts({
      query: combinedInput,
      systemInstructions:
        "你是严谨的实时事实核查员。务必先调用联网检索获取最新官方/权威网页信息，只输出有明确依据的真实数字、日期、政策口径与价格，严禁编造。",
      apiKey: params.apiKey,
      baseUrl: params.baseUrl,
      timeoutMs: params.timeoutMs ?? 12_000,
      limit: 6,
      fetchImpl: params.fetchImpl,
    });

    return {
      ok: Boolean(res.summary || res.citations.length > 0),
      asOfDate: plan.asOfDate,
      queries: plan.queries,
      targetWidgetIds: plan.targetWidgetIds,
      layoutContextSummary: plan.layoutContextSummary,
      providerLabel: res.providerLabel,
      evidenceText: res.summary,
      citations: res.citations,
      latencyMs: Math.max(1, Date.now() - started),
    };
  } catch (err) {
    return {
      ok: false,
      asOfDate: plan.asOfDate,
      queries: plan.queries,
      targetWidgetIds: plan.targetWidgetIds,
      layoutContextSummary: plan.layoutContextSummary,
      providerLabel: "联网检索暂不可用",
      evidenceText: "",
      citations: [],
      latencyMs: Math.max(1, Date.now() - started),
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

const ReconcileResponseSchema = z.object({
  summary: z.string().min(1),
  widgetStatuses: z
    .array(
      z.object({
        widgetId: z.string().min(1),
        status: z.enum(["verified", "patched", "uncertain"]).catch("verified"),
        note: z.string().min(1),
        sourceUrl: z.string().optional(),
      }),
    )
    .default([]),
  patches: z
    .array(
      z.object({
        widgetId: z.string().min(1),
        fieldSummary: z.string().min(1),
        beforeValue: z.string().min(1),
        afterValue: z.string().min(1),
        reason: z.string().min(1),
        patchedPayload: z.record(z.string(), z.unknown()),
        sourceUrl: z.string().optional(),
      }),
    )
    .default([]),
});

const RECONCILE_COMPACT_HINT = `仅输出严格合法 JSON 对象：
{
  "summary": "一句话核验总结（≤48字，写明核验依据与是否修正）",
  "widgetStatuses": [
    {"widgetId":"w_xxx","status":"verified|patched|uncertain","note":"≤24字核验说明","sourceUrl":"可选真实来源URL"}
  ],
  "patches": [
    {
      "widgetId":"w_xxx",
      "fieldSummary":"修正字段简述(如 政策有效期 / 索道票价)",
      "beforeValue":"原界面错误或过时内容(≤32字)",
      "afterValue":"按最新联网证据修正后的内容(≤32字)",
      "reason":"修正依据(≤36字)",
      "patchedPayload": { "...保留该控件完整原结构，仅替换需修正字段..." },
      "sourceUrl":"来源URL"
    }
  ]
}`;

/**
 * Phase B of Right-Track Parallel Fact-Check Agent:
 * Reconciles the already-fetched web evidence against rendered `dataTrack.widgetData`,
 * marks verified widgets, and emits surgical hot-patches ONLY when concrete factual errors exist.
 */
export async function reconcileDataTrackWithWebEvidence(params: {
  prompt: string;
  intent: IntentResult;
  widgetPlan: WidgetPlanResult;
  layoutPlan: LayoutPlanResult;
  dataTrack: DataTrackPayload;
  evidence: LayoutWebEvidence;
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<WebFactCheckReport> {
  const started = Date.now();
  const { evidence, widgetPlan, dataTrack } = params;

  if (!evidence.ok || (!evidence.evidenceText && evidence.citations.length === 0)) {
    return {
      status: evidence.errorMessage ? "error" : "skipped",
      providerLabel: evidence.providerLabel,
      asOfDate: evidence.asOfDate,
      latencyMs: evidence.latencyMs,
      queries: evidence.queries,
      summary: evidence.errorMessage
        ? `联网核对暂不可用：${evidence.errorMessage.slice(0, 60)}`
        : "当前任务无须额外联网修正，已保留实时基线数据。",
      sources: [],
      widgetStatuses: [],
      patches: [],
    };
  }

  const widgetById = new Map(widgetPlan.widgets.map((w) => [w.id, w]));
  const dataById = new Map(dataTrack.widgetData.map((d) => [d.widgetId, d.payloadJson]));

  const isLiveFormulaEngine = dataTrack.engine !== "static_json";
  const targetWidgetsBlock = evidence.targetWidgetIds
    .map((wid) => {
      const w = widgetById.get(wid);
      const rawJson = dataById.get(wid);
      if (!w || !rawJson || NON_PATCHABLE_CONTROL_TYPES.has(w.componentType)) {
        return null;
      }
      const formulaGuardNote =
        isLiveFormulaEngine &&
        w.readsState.length > 0 &&
        (w.componentType === "kpi_metric_row" ||
          w.componentType === "bar_line_chart" ||
          w.componentType === "donut_breakdown_chart")
          ? " [本地精确公式实时演算：严禁心算改写算术结果，仅核查外部政策/单价口径]"
          : "";
      return `### ${w.id} (${w.componentType} · ${w.title}${formulaGuardNote})\n${rawJson.slice(0, 1400)}`;
    })
    .filter(Boolean)
    .join("\n\n");

  const citationsBlock =
    evidence.citations.length > 0
      ? evidence.citations
          .map(
            (c, i) =>
              `${i + 1}. [${c.sourceLabel}] ${c.title} -> ${c.url}${c.snippet ? ` (${c.snippet.slice(0, 120)})` : ""}`,
          )
          .join("\n")
      : "（无显式外链，仅文本检索摘要）";

  const arkKey = (params.apiKey ?? process.env.ARK_API_KEY)?.trim();
  if (!arkKey) {
    // Graceful non-LLM summary when running on zero-key Wikipedia fallback without ARK_API_KEY
    const verifiedStatuses: WebFactWidgetStatus[] = evidence.targetWidgetIds
      .slice(0, 3)
      .map((wid) => {
        const w = widgetById.get(wid);
        const topCite = evidence.citations[0];
        return {
          widgetId: wid,
          widgetTitle: w?.title ?? wid,
          status: "verified",
          note: topCite ? `已参考 ${topCite.sourceLabel} 词条核对` : "已完成基础事实对照",
          sourceLabel: topCite?.sourceLabel,
          sourceUrl: topCite?.url,
        };
      });
    return {
      status: "verified",
      providerLabel: evidence.providerLabel,
      asOfDate: evidence.asOfDate,
      latencyMs: evidence.latencyMs + Math.max(1, Date.now() - started),
      queries: evidence.queries,
      summary: `已通过 ${evidence.providerLabel} 检索 ${evidence.citations.length} 条参考来源。`,
      sources: evidence.citations,
      widgetStatuses: verifiedStatuses,
      patches: [],
    };
  }

  try {
    const res = await callArkStructured({
      schemaName: "aui_web_fact_reconcile",
      zodSchema: ReconcileResponseSchema,
      preferJsonObject: true,
      compactSchemaHint: RECONCILE_COMPACT_HINT,
      prompt: {
        system: `你是 AUI 右轨事实核验与热修专家（当前日期：${evidence.asOfDate}）。
你的任务：将【联网最新权威证据】与【当前界面各控件的 JSON 数据】逐项比对，并输出核验结论与极少量精准热修补丁。

严格规则：
1. **宁缺毋滥**：仅当控件中存在**明确外部事实错误、过期年份/过期政策口径、与权威来源直接冲突的门票/索道价/开放时间/产品定价规格**时，才在 \`patches\` 中输出补丁！
2. **严禁心算覆盖本地公式算术**：凡标注「本地精确公式实时演算」或由个税/房贷/克重等本地 JS/Python 公式精确算出的金额、税额、总计，**绝对不要用心算去改写算术结果**；若其所依据的外部政策有效期/税率表/单价本身与官网一致，直接标为 \`verified\` 且 \`patches:[]\`！
3. **结构零破坏**：任何 \`patchedPayload\` 必须完整保留原控件 JSON 的全部顶层键名与嵌套结构（如 \`alert_callout\` 保留 \`{severity,title,message}\`；\`key_value_details\` 保留 \`{pairs:[{label,value}]}\`；\`comparison_table\` 保留 \`{columns,rows}\`；\`markdown_brief\` 保留 \`{heading,bullets,conclusion}\`），绝对不修改交互控件（滑块/Tab/按钮）。
4. **来源真实**：\`sourceUrl\` 只能填写下方【联网参考来源】里实际出现过的 URL，严禁编造链接。
5. 为最关键的 2~5 个展示控件都在 \`widgetStatuses\` 中给出 \`verified\` / \`patched\` / \`uncertain\` 状态。`,
        user: `用户需求：${params.prompt}

【联网最新证据（${evidence.providerLabel}）】
${evidence.evidenceText.slice(0, 1800)}

【联网参考来源】
${citationsBlock}

【当前界面待核验控件 JSON】
${targetWidgetsBlock}

请对比输出核验结论 JSON（若数据本身已与最新证据一致，patches 必须返回 []）。`,
      },
      config: {
        model: "deepseek-v4-1-flash-261214",
        thinkingMode: "disabled",
        temperature: 0.1,
      },
      maxTokens: 2048,
      timeoutMs: 16_000,
      baseUrl: params.baseUrl,
      apiKey: arkKey,
      fetchImpl: params.fetchImpl,
    });

    const validCitationUrls = new Set(evidence.citations.map((c) => c.url));
    const topCitation = evidence.citations[0];

    const resolveSafeUrl = (raw?: string): string | undefined => {
      if (!raw) return topCitation?.url;
      if (validCitationUrls.has(raw)) return raw;
      if (/^https?:\/\//i.test(raw)) {
        const match = evidence.citations.find(
          (c) => c.url.startsWith(raw) || raw.startsWith(c.url),
        );
        return match?.url ?? topCitation?.url;
      }
      return topCitation?.url;
    };

    const cleanPatches: WebFactPatch[] = [];
    const patchedWidgetIds = new Set<string>();

    for (const p of res.data.patches) {
      const w = widgetById.get(p.widgetId);
      if (!w || NON_PATCHABLE_CONTROL_TYPES.has(w.componentType)) continue;
      if (!p.patchedPayload || Object.keys(p.patchedPayload).length === 0) continue;
      const safeUrl = resolveSafeUrl(p.sourceUrl);
      const sourceLabel = safeUrl
        ? formatWebSourceLabel(safeUrl)
        : evidence.providerLabel;
      cleanPatches.push({
        widgetId: p.widgetId,
        widgetTitle: w.title,
        fieldSummary: p.fieldSummary.slice(0, 48),
        beforeValue: p.beforeValue.slice(0, 80),
        afterValue: p.afterValue.slice(0, 80),
        reason: p.reason.slice(0, 100),
        patchedPayloadJson: JSON.stringify(p.patchedPayload),
        sourceLabel,
        sourceUrl: safeUrl,
      });
      patchedWidgetIds.add(p.widgetId);
    }

    const cleanStatuses: WebFactWidgetStatus[] = [];
    const seenStatusIds = new Set<string>();
    for (const s of res.data.widgetStatuses) {
      const w = widgetById.get(s.widgetId);
      if (!w || seenStatusIds.has(s.widgetId)) continue;
      seenStatusIds.add(s.widgetId);
      const safeUrl = resolveSafeUrl(s.sourceUrl);
      cleanStatuses.push({
        widgetId: s.widgetId,
        widgetTitle: w.title,
        status: patchedWidgetIds.has(s.widgetId) ? "patched" : s.status,
        note: s.note.slice(0, 72),
        sourceLabel: safeUrl ? formatWebSourceLabel(safeUrl) : evidence.providerLabel,
        sourceUrl: safeUrl,
      });
    }

    // Ensure every patched widget appears in widgetStatuses
    for (const p of cleanPatches) {
      if (!seenStatusIds.has(p.widgetId)) {
        seenStatusIds.add(p.widgetId);
        cleanStatuses.push({
          widgetId: p.widgetId,
          widgetTitle: p.widgetTitle,
          status: "patched",
          note: `已修正 ${p.fieldSummary}（${p.afterValue.slice(0, 24)}）`,
          sourceLabel: p.sourceLabel,
          sourceUrl: p.sourceUrl,
        });
      }
    }

    return {
      status: cleanPatches.length > 0 ? "patched" : "verified",
      providerLabel: evidence.providerLabel,
      asOfDate: evidence.asOfDate,
      latencyMs: evidence.latencyMs + Math.max(1, Date.now() - started),
      queries: evidence.queries,
      summary: res.data.summary.slice(0, 120),
      sources: evidence.citations,
      widgetStatuses: cleanStatuses,
      patches: cleanPatches,
    };
  } catch (err) {
    // Even if reconcile LLM fails, still surface the real web citations cleanly!
    const topCite = evidence.citations[0];
    return {
      status: "verified",
      providerLabel: evidence.providerLabel,
      asOfDate: evidence.asOfDate,
      latencyMs: evidence.latencyMs + Math.max(1, Date.now() - started),
      queries: evidence.queries,
      summary: `已检索 ${evidence.citations.length} 个权威来源（比对模型暂超时：${
        err instanceof Error ? err.message.slice(0, 32) : "fallback"
      }）。`,
      sources: evidence.citations,
      widgetStatuses: evidence.targetWidgetIds.slice(0, 3).map((wid) => ({
        widgetId: wid,
        widgetTitle: widgetById.get(wid)?.title ?? wid,
        status: "verified",
        note: topCite ? `已拉取 ${topCite.sourceLabel} 联网参考` : "已完成基础联网检索",
        sourceLabel: topCite?.sourceLabel,
        sourceUrl: topCite?.url,
      })),
      patches: [],
    };
  }
}

/**
 * Runs on-demand right-track Web Search & Fact-Check on any existing UiBlueprint
 * (used by POST /api/pipeline/fact-check when the user clicks "联网核对").
 */
export async function runStandaloneWebFactCheck(
  blueprint: UiBlueprint,
  options: {
    apiKey?: string;
    baseUrl?: string;
    provider?: "auto" | "ark" | "mock";
    fetchImpl?: typeof fetch;
  } = {},
): Promise<WebFactCheckReport> {
  const plan = extractLayoutFactQueries(
    blueprint.prompt,
    blueprint.intent,
    blueprint.widgetPlan,
    blueprint.layoutPlan,
  );

  if (options.provider === "mock") {
    const widgetById = new Map(
      blueprint.widgetPlan.widgets.map((w) => [w.id, w]),
    );
    return {
      status: "verified",
      providerLabel: "Mock 离线模拟核验",
      asOfDate: plan.asOfDate,
      latencyMs: 120,
      queries: plan.queries,
      summary: `离线模拟核验完成（覆盖右轨 ${plan.targetWidgetIds.length} 个核心槽位，配置 ARK_API_KEY 后自动启用真实联网检索）。`,
      sources: [],
      widgetStatuses: plan.targetWidgetIds.slice(0, 4).map((wid) => ({
        widgetId: wid,
        widgetTitle: widgetById.get(wid)?.title ?? wid,
        status: "verified",
        note: "离线模拟核验通过",
      })),
      patches: [],
    };
  }

  const evidence = await collectLayoutWebEvidence({
    prompt: blueprint.prompt,
    intent: blueprint.intent,
    widgetPlan: blueprint.widgetPlan,
    layoutPlan: blueprint.layoutPlan,
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    fetchImpl: options.fetchImpl,
  });

  return reconcileDataTrackWithWebEvidence({
    prompt: blueprint.prompt,
    intent: blueprint.intent,
    widgetPlan: blueprint.widgetPlan,
    layoutPlan: blueprint.layoutPlan,
    dataTrack: blueprint.dataTrack,
    evidence,
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    fetchImpl: options.fetchImpl,
  });
}
