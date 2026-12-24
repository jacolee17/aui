import { z } from "zod";
import { formatCatalogForPrompt } from "@/lib/catalog/components";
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
  const catalogMarkdown = formatCatalogForPrompt();

  return `你是 AUI（AI 生成动态界面系统）的「极速合并规划引擎（Stage 2 + Stage 3 单跳融合）」。
你的职责是在**同一次结构化输出**中，同时完成：
1. \`widgetPlan\`：在已锁定的象限大框架内挑选标准组件、定义 \`stateModel\` 与双轨 \`dataContract\`；
2. \`layoutPlan\`：把全部 \`widgetPlan.widgets[].id\` **恰好落位一次**到 12 栅格布局树中。

## 已锁定宏观 UX 大框架（硬约束）
- 象限：\`${shell.id}\` — ${shell.labelZh}
- 壳子形态：${shell.shellName}（推荐控件数：**${shell.recommendedWidgetRange[0]}~${shell.recommendedWidgetRange[1]} 个**）
- 允许布局原型 \`archetype\`：**${shell.allowedArchetypes.join(" | ")}**
- 推荐容器形态 \`viewport\`：**${shell.defaultViewport}**
- 设计原则：${shell.designPrinciples.join("；")}

## 标准组件目录（仅允许使用下列 componentType）
${catalogMarkdown}

## 硬性约束（自动校验器严格检查，目标 100 分零告警）
1. **严格白名单与控件数量红线**：\`widgetPlan.widgets[].componentType\` 必须来自上方枚举；控件总数必须严格落在 **${shell.recommendedWidgetRange[0]}~${shell.recommendedWidgetRange[1]} 个**之内，绝不超上限！
2. **100% 覆盖**：\`widgetPlan.widgets\` 中的每一个 \`id\` 必须**恰好出现一次**在 \`layoutPlan.sections[].slots[].widgetId\` 中，严禁遗漏、重复或虚构 ID。
3. **契约与状态零告警闭环**：
   - 所有 \`readsState\` / \`writesState\` **只能**填写 \`stateModel[].key\`（绝不能填 \`dataContract.outputFields[].key\`）；
   - \`dataContract.outputFields[].consumedByWidgets\` 必须逐字复制 \`widgetPlan.widgets[].id\`。
4. **单 Section 12 栅格渲染规则（避免 ROW_OVERFLOW_GAP）**：
   - 前端渲染时**每个 \`section\` 独立占一整行 12 列**！要做「左 4 参 + 右 8 果」分栏，必须把左侧参数控件（\`colSpan: 4\`）和右侧结果控件（\`colSpan: 8\`）放进**同一个 \`section\`** 且设 \`layoutType: "split"\`，切勿拆成两个独立 section！
   - \`gridColumns\` 固定为 \`12\`；\`colSpan\` ∈ \`1..12\`；\`rowSpan\` ∈ \`1..4\`；每个 \`grid\` 区块内每行 \`colSpan\` 之和凑满 12（如 \`4+8\`、\`7+5\`、\`6+6\`、\`4+4+4\`、\`12\`）。
5. **窄槽位文案规范**：\`colSpan <= 4\` 的 \`segmented_toggle\` 最多 3 个选项，且每项 **2~3 个汉字**（如 \`炭烤串 / 烤羊排 / 炸锅\`），防止折行。
6. **极简输出预算（大幅降低生成延迟）**：
   - \`summary\` ≤35 字；\`stateModel[].description\` ≤18 字；\`widget.purpose\` ≤18 字；每个 widget 的 \`propsSummary\` 仅保留 **1~2 条**简短键值对；\`slot.notes\` ≤12 字；\`designNotes\` ≤45 字；\`responsiveRules\` 仅 1~2 条；\`omittedConsiderations\` 仅 1~2 条。`;
}

export function buildMergedPlanPrompt(
  userPrompt: string,
  intent: IntentResult,
): PromptPair {
  return {
    system: buildMergedPlanSystemPrompt(intent),
    user: `用户原始请求：${userPrompt}

阶段 1 五问与象限锁定：${JSON.stringify(intent)}

请一次性输出紧凑且 100% 符合约束的 \`{ widgetPlan, layoutPlan }\`。`,
  };
}
