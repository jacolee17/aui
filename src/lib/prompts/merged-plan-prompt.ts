import { z } from "zod";
import { formatCompactCatalogForPrompt } from "@/lib/catalog/components";
import { HARDWARE_SCENARIOS } from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import { WidgetPlanResultSchema } from "@/lib/schemas/widgets";
import { LayoutPlanResultSchema } from "@/lib/schemas/layout";
import type { PromptPair } from "@/lib/schemas/pipeline";

export const MergedPlanResultSchema = z.object({
  widgetPlan: WidgetPlanResultSchema,
  layoutPlan: LayoutPlanResultSchema,
});

export type MergedPlanResult = z.infer<typeof MergedPlanResultSchema>;

export function buildMergedPlanSystemPrompt(intent: IntentResult): string {
  const shell = QUADRANT_SHELLS[intent.quadrantAssessment.quadrant];
  const hw = HARDWARE_SCENARIOS[intent.hardwareAdaptation?.hardware ?? "default"];
  const catalogCompact = formatCompactCatalogForPrompt();
  const minW = hw.id === "ai_glasses_rgb" ? 2 : shell.recommendedWidgetRange[0];
  const maxW = Math.min(shell.recommendedWidgetRange[1], hw.maxRecommendedWidgets);
  const allowedArchetypes =
    hw.id === "ai_glasses_rgb"
      ? ["single_column_flow"]
      : shell.allowedArchetypes;
  const viewport =
    hw.id === "ai_glasses_rgb" ? "inline_card" : shell.defaultViewport;

  return `你是 AUI 硬件感知的极速合并规划器（同跳输出 \`{ widgetPlan, layoutPlan }\`）。

## 已锁定象限壳子 × 硬件硬约束
- 象限：\`${shell.id}\`（${shell.shellName}）| 目标硬件：**${hw.labelZh}**（\`${hw.id}\`）
- 控件数硬限：**${minW}~${maxW} 个**（绝不超上限）${hw.avoidWidgets.length > 0 ? ` | 禁用组件：**${hw.avoidWidgets.join("、")}**` : ""}
- 允许 archetype：**${allowedArchetypes.join(" | ")}** | viewport：**${viewport}**
- 硬件排布约束：${hw.planningPromptGuidance}
- 象限原则：${shell.designPrinciples.join("；")}

## 25 个标准组件白名单
${catalogCompact}

## 100 分零告警硬约束
1. **白名单与上限**：仅用上方 componentType 且不使用本硬件禁用组件，总数 ∈ [${minW}, ${maxW}]。
2. **100% 落位**：每个 \`widgets[].id\` 必须在 \`sections[].slots[].widgetId\` 恰好出现 1 次。
3. **闭环**：\`readsState\`/\`writesState\` 仅填 \`stateModel[].key\`（绝不填 \`outputFields[].key\`）；\`consumedByWidgets\` 逐字复制 \`widgets[].id\`。
4. **单 Section 12 栅格**：每个 section 独占一整行 12 列！「左 4 参 + 右 8 果」必须把左 4 与右 8 放进**同一个** \`layoutType:"split"\` section；\`grid\` 区块每行 \`colSpan\` 凑满 12（AI 眼镜全部单列 \`colSpan:12\`）。
5. **窄槽防折行**：\`colSpan<=4\` 的 \`segmented_toggle\` 最多 3 项且每项 2~3 字。
6. **极致精简（压低耗时）**：\`summary\`≤25字；\`description\`/\`purpose\`≤14字；\`propsSummary\`仅1条；\`slot.notes\`≤10字；\`designNotes\`≤30字；\`responsiveRules\` 1条；\`omittedConsiderations\` 1条。`;
}

export function buildMergedPlanPrompt(
  userPrompt: string,
  intent: IntentResult,
): PromptPair {
  const compactIntent = {
    taskTitle: intent.taskTitle,
    hardware: intent.hardwareAdaptation?.hardware ?? "default",
    hardwareAdaptation: intent.hardwareAdaptation,
    quadrant: intent.quadrantAssessment.quadrant,
    scores: [
      intent.quadrantAssessment.efficiencyScore,
      intent.quadrantAssessment.contentScore,
    ],
    coreProblem: intent.fiveQuestions.coreProblem,
    decisions: intent.fiveQuestions.decisionsToMake.map((d) => ({
      key: d.key,
      q: d.question,
      range: d.optionsOrRange,
    })),
    info: intent.fiveQuestions.requiredInfo,
    acquisitions: intent.fiveQuestions.acquisitionPlan.map((a) => ({
      name: a.infoName,
      channel: a.channel,
      runtime: a.runtime,
    })),
  };
  return {
    system: buildMergedPlanSystemPrompt(intent),
    user: `需求：${userPrompt}\n阶段1摘要：${JSON.stringify(compactIntent)}\n请严格遵循硬件约束，输出紧凑合法的 { widgetPlan, layoutPlan }。`,
  };
}
