import { z } from "zod";
import { formatCompactCatalogForPrompt } from "@/lib/catalog/components";
import {
  HARDWARE_SCENARIOS,
  isOpticalHudHardware,
} from "@/lib/catalog/hardware";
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
  const isOpticalHud = isOpticalHudHardware(hw.id);
  const minW = isOpticalHud ? 2 : shell.recommendedWidgetRange[0];
  const maxW = isOpticalHud
    ? 10
    : Math.min(shell.recommendedWidgetRange[1], hw.maxRecommendedWidgets);
  const allowedArchetypes = isOpticalHud
    ? ["single_column_flow"]
    : shell.allowedArchetypes;
  const viewport = isOpticalHud ? "inline_card" : shell.defaultViewport;

  return `你是 AUI 硬件感知的极速合并规划器（同跳输出 \`{ widgetPlan, layoutPlan }\`）。

## 已锁定象限壳子 × 硬件硬约束
- 象限：\`${shell.id}\`（${shell.shellName}）| 目标硬件：**${hw.labelZh}**（\`${hw.id}\`）
- ${
    isOpticalHud
      ? `控件策略：**先不限数量覆盖全部必要视觉信息 → 再合并同类控件提升密度 → 全部展示出来（合理合并后通常 ${minW}~${maxW} 个）**`
      : `控件数硬限：**${minW}~${maxW} 个**（绝不超上限）`
  }${hw.avoidWidgets.length > 0 ? ` | 禁用组件：**${hw.avoidWidgets.join("、")}**` : ""}
- 允许 archetype：**${allowedArchetypes.join(" | ")}** | viewport：**${viewport}**
- 硬件排布约束：${hw.planningPromptGuidance}
- 象限原则：${shell.designPrinciples.join("；")}

## 25 个标准组件白名单
${catalogCompact}

## 100 分零告警 + 仅规划 P1/P2 + 高密度零冗余硬约束
1. **白名单与信息密度**：仅用上方 componentType 且避开本硬件禁用组件${isOpticalHud ? "；光学眼镜严禁因数量压缩隐去关键判定/风险/指标，必须合并同类后全量展示 P1/P2 并按优先级自上而下排布" : `，总数 ∈ [${minW}, ${maxW}]`}。合并同类 KPI（最多 1 个 \`kpi_metric_row\`）与合并步进/开关（\`stepper_toggle_group\`）；\`media_gallery\` 仅当「看图/视觉选型」是任务 P1 主视图（\`priority:"primary"\` 且 \`emphasis:"hero"\`）时规划，否则不要作为 P2 配图占用槽位。
2. **源头省略 P3 & 非 P1 图片提速铁律**：终端只展示 **P1（标题/判定告警/KPI/进度环/主视觉 Hero）与 P2（核心控参/主数据视图/地图/图表/对比表/日程）**；**严禁生成不展示的 P3 控件（\`action_bar\`、\`disclosure_sheet\`、\`footer_actions\` 或无联动的 \`supporting\` 备查卡）与非 P1 图片控件（\`media_gallery\`）**，省去下游图搜、数据与渲染推理耗时！
3. **零死控件 & 精确作用域**：所有交互控件（\`tab_switcher\` / \`segmented_toggle\` / \`filter_bar\` / 滑块 / 步进开关）必须写 \`writesState\` 且被至少 1 个下游展示控件 \`readsState\` 消费；仅给真正随该控参变化的控件写 \`readsState\`（静态实测 KPI 勿强绑局部路线开关）；没有真实切换/筛选需求绝不放多余 Tab 或无用 Checkbox。
4. **100% 落位**：每个 \`widgets[].id\` 必须在 \`sections[].slots[].widgetId\` 恰好出现 1 次；按 P1 → P2 优先级从上到下排序。
5. **闭环**：\`readsState\`/\`writesState\` 仅填 \`stateModel[].key\`；\`consumedByWidgets\` 逐字复制 \`widgets[].id\`。
6. **单 Section 12 栅格**：每个 section 独占一整行 12 列！「左 4 参 + 右 8 果」放进**同一个** \`layoutType:"split"\` section；\`grid\` 区块每行 \`colSpan\` 凑满 12（光学眼镜全部单列 \`colSpan:12\`）。
7. **窄槽防折行**：\`colSpan<=4\` 的 \`segmented_toggle\` 最多 3 项且每项 2~3 字。
8. **极致精简**：\`summary\`≤25字；\`description\`/\`purpose\`≤14字；\`propsSummary\`仅1条；\`slot.notes\`≤10字；\`designNotes\`≤30字；\`responsiveRules\` 1条；\`omittedConsiderations\` 1条。`;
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
    user: `需求：${userPrompt}\n阶段1摘要：${JSON.stringify(compactIntent)}\n请严格遵循硬件约束与仅规划 P1/P2 高密度零冗余原则（省略不展示的 P3 控件），输出紧凑合法的 { widgetPlan, layoutPlan }。`,
  };
}
