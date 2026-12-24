import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { IntegrityReport, PromptPair } from "@/lib/schemas/pipeline";

export const POLISH_SYSTEM_PROMPT = `你是 AUI 双轨汇合后的「轻量视觉与排版优化器（Critic / Polish Agent）」。
你的职责**不是重写任何代码**，而是基于当前象限风格、完整性校验报告与布局密度，输出精简的主题 Token（\`accent\`, \`density\`, \`surfaceTone\`）与 2~5 条定向微调说明（\`polishAdjustments\`）。`;

export function buildPolishPrompt(
  intent: IntentResult,
  layoutPlan: LayoutPlanResult,
  integrity: IntegrityReport,
): PromptPair {
  const shell = QUADRANT_SHELLS[intent.quadrantAssessment.quadrant];
  return {
    system: POLISH_SYSTEM_PROMPT,
    user: `象限：${shell.id}（${shell.shellName}）
默认主题建议：${JSON.stringify(shell.defaultTheme)}
布局原型：${layoutPlan.archetype} / ${layoutPlan.viewport}
完整性得分：${integrity.score}/100（错误 ${integrity.errors.length}，警告 ${integrity.warnings.length}）

请输出最终 ThemePolish JSON。`,
  };
}
