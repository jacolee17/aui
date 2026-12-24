import { HARDWARE_SCENARIOS } from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { IntegrityReport, PromptPair } from "@/lib/schemas/pipeline";

export const POLISH_SYSTEM_PROMPT = `你是 AUI 双轨汇合后的「融合优化 Agent（Merge & Theme Critic）」。
你的职责是**不重写代码**，结合目标硬件、业务领域、象限框架、组件组合与校验结果，在极低延迟内决策最终视觉融合 Token 与 2~3 条定向微调说明：
- \`accent\`：金融/效率工具优先 \`cobalt\`；美食/生活/预警优先 \`amber\`；科技简报/生态出行/AI 眼镜 HUD 优先 \`emerald\`；极简问答优先 \`slate\`。
- \`density\`：高频操控台或 AI 眼镜 HUD 优先 \`compact\`；工作台/手机 \`comfortable\`；深度阅读流 \`spacious\`。
- \`surfaceTone\`：精密工具/HUD \`crisp\`；生活温度 \`warm\`；杂志简报 \`editorial\`。
- \`polishScore\`：0~100 整数（参考完整性分与视觉层次）。
- \`polishAdjustments\`：2~3 条简短（每条 ≤26 字）贴合本硬件与场景的具体排版/视觉微调说明。`;

export const POLISH_COMPACT_SCHEMA_HINT = `{
  "accent": "cobalt|emerald|amber|slate",
  "density": "compact|comfortable|spacious",
  "surfaceTone": "crisp|warm|editorial",
  "polishScore": 0-100整数,
  "polishAdjustments": ["<=24字微调说明1", "<=24字微调说明2"]
}`;

export function buildPolishPrompt(
  intent: IntentResult,
  layoutPlan: LayoutPlanResult,
  integrity: IntegrityReport,
  widgetPlan?: WidgetPlanResult,
): PromptPair {
  const shell = QUADRANT_SHELLS[intent.quadrantAssessment.quadrant];
  const hw = HARDWARE_SCENARIOS[intent.hardwareAdaptation?.hardware ?? "default"];
  const widgetTypes = widgetPlan
    ? widgetPlan.widgets.map((w) => w.componentType).join(", ")
    : "";
  return {
    system: POLISH_SYSTEM_PROMPT,
    user: `场景：${intent.taskTitle}（领域：${intent.taskDomain}）| 目标硬件：${hw.labelZh}（${hw.id}）
象限：${shell.id}（${shell.shellName}，默认主题 ${JSON.stringify(shell.defaultTheme)}）
原型：${layoutPlan.archetype} / ${layoutPlan.viewport} | 区块数：${layoutPlan.sections.length}${widgetTypes ? ` | 控件：${widgetTypes}` : ""}
完整性：${integrity.score}/100（错 ${integrity.errors.length}，警 ${integrity.warnings.length}）
请直接输出紧凑合法的 JSON 对象。`,
  };
}
