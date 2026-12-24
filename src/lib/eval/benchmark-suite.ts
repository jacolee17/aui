import { QUADRANT_SHELLS, type QuadrantId } from "@/lib/catalog/quadrants";
import { EVAL_WAVE_DEFS } from "@/lib/eval/simulated-waves";
import type { UiBlueprint } from "@/lib/schemas/pipeline";

export interface BenchmarkCase {
  id: string;
  label: string;
  prompt: string;
  expectedQuadrant: QuadrantId;
  category: "core_wave" | "boundary_stress";
  note: string;
}

export const BENCHMARK_CASES: BenchmarkCase[] = [
  ...EVAL_WAVE_DEFS.map((w) => ({
    id: w.id,
    label: `${w.shortTag} · ${w.label}`,
    prompt: w.prompt,
    expectedQuadrant: w.quadrant,
    category: "core_wave" as const,
    note: `象限期望 ${w.quadrant}（效率 ${w.intent.quadrantAssessment.efficiencyScore} / 内容 ${w.intent.quadrantAssessment.contentScore}）`,
  })),
  {
    id: "edge_boundary_coffee",
    label: "边界 · 咖啡机选购指南",
    prompt:
      "帮我整理一份家用半自动咖啡机选购对比指南，涵盖研磨、萃取温度和奶泡系统 3 个维度，先不用太复杂。",
    expectedQuadrant: "Q2_WORKBENCH",
    category: "boundary_stress",
    note: "测试 Q2/Q3 边界带防抖（含「对比/筛选」倾向或纯指南倾向）",
  },
  {
    id: "edge_simple_fact",
    label: "边界 · REST API 概念问答",
    prompt: "什么是 REST API？",
    expectedQuadrant: "Q4_CARD",
    category: "boundary_stress",
    note: "测试极简问答是否克制落入 Q4_CARD（控件数 ≤ 3）",
  },
];

export interface CaseEvalScore {
  caseId: string;
  label: string;
  quadrantExpected: QuadrantId;
  quadrantActual: QuadrantId;
  quadrantMatched: boolean;
  integrityScore: number;
  widgetCount: number;
  inWidgetBudget: boolean;
  totalLatencyMs: number;
  llmHops: number;
  totalTokens: number;
  passed: boolean;
  notes: string[];
}

export function evaluateBlueprintAgainstCase(
  blueprint: UiBlueprint,
  testCase: BenchmarkCase,
): CaseEvalScore {
  const actualQ = blueprint.intent.quadrantAssessment.quadrant;
  const shell = QUADRANT_SHELLS[actualQ];
  const [minW, maxW] = shell.recommendedWidgetRange;
  const widgetCount = blueprint.widgetPlan.widgets.length;
  const inWidgetBudget = widgetCount >= minW && widgetCount <= maxW;
  const quadrantMatched = actualQ === testCase.expectedQuadrant;

  const totalTokens =
    blueprint.telemetry.intent.totalTokens +
    blueprint.telemetry.widgets.totalTokens +
    blueprint.telemetry.layout.totalTokens;

  const notes: string[] = [];
  if (!quadrantMatched) {
    notes.push(`象限偏差：期望 ${testCase.expectedQuadrant}，实际 ${actualQ}`);
  }
  if (!inWidgetBudget) {
    notes.push(`控件数 ${widgetCount} 超出 ${actualQ} 建议范围 ${minW}~${maxW}`);
  }
  if (!blueprint.integrity.valid) {
    notes.push(`存在 ${blueprint.integrity.errors.length} 个阻断性完整性错误`);
  }

  const passed =
    blueprint.integrity.valid &&
    blueprint.integrity.score >= 85 &&
    inWidgetBudget &&
    (testCase.category === "boundary_stress" || quadrantMatched);

  return {
    caseId: testCase.id,
    label: testCase.label,
    quadrantExpected: testCase.expectedQuadrant,
    quadrantActual: actualQ,
    quadrantMatched,
    integrityScore: blueprint.integrity.score,
    widgetCount,
    inWidgetBudget,
    totalLatencyMs: blueprint.totalLatencyMs,
    llmHops: blueprint.llmHops,
    totalTokens,
    passed,
    notes,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

export function formatEvalScorecardMarkdown(
  scores: CaseEvalScore[],
  title: string,
): string {
  const passCount = scores.filter((s) => s.passed).length;
  const avgIntegrity =
    scores.reduce((s, x) => s + x.integrityScore, 0) / Math.max(1, scores.length);
  const latencies = scores.map((x) => x.totalLatencyMs).sort((a, b) => a - b);
  const avgLatency =
    latencies.reduce((s, x) => s + x, 0) / Math.max(1, latencies.length);
  const p95Latency = percentile(latencies, 95);
  const totalTokens = scores.reduce((s, x) => s + x.totalTokens, 0);

  const rows = scores
    .map(
      (s) =>
        `| \`${s.caseId}\` | ${s.quadrantExpected} → ${s.quadrantActual} ${s.quadrantMatched ? "✓" : "≠"} | ${s.integrityScore} | ${s.widgetCount} ${s.inWidgetBudget ? "✓" : "!"} | ${s.llmHops} | ${s.totalLatencyMs}ms | ${s.totalTokens} | ${s.passed ? "PASS" : "WARN"} |`,
    )
    .join("\n");

  return [
    `## ${title}`,
    "",
    `- 通过率：**${passCount}/${scores.length}** · 平均完整性：**${avgIntegrity.toFixed(1)}/100**`,
    `- 平均耗时：**${Math.round(avgLatency)}ms** · P95 耗时：**${p95Latency}ms** · 总 Tokens：**${totalTokens}**`,
    "",
    "| Case | 象限 (期望→实际) | 完整性 | 控件数 | LLM跳数 | 耗时 | Tokens | 结果 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    rows,
  ].join("\n");
}
