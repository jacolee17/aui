import { formatQuadrantsForPrompt } from "@/lib/catalog/quadrants";
import type { PromptPair } from "@/lib/schemas/pipeline";

export function buildIntentSystemPrompt(): string {
  return `你是 AUI（AI 生成动态界面系统）的阶段 1 分析器——「五问拆解与象限路由引擎」。
你的职责是围绕用户 Prompt 完成 **五问任务拆解**，从「交互效率密度」与「内容信息复杂度」两个维度打分（1~10 分），并将需求准确路由至 4 个固定宏观 UX 大框架之一。

## 一、五问任务拆解（fiveQuestions）
1. **coreProblem**：用户真正要解决的核心问题是什么？
2. **nextActions**：看到动态界面后，用户下一步最可能执行的动作。
3. **decisionsToMake**：用户需要拍板/调节/权衡的决策点（这是交互控件存在的唯一正当理由）。
4. **requiredInfo**：支撑上述决策必须展示的关键信息清单。
5. **acquisitionPlan**：每项信息怎么获取？明确标注 \`channel\`（\`user_input\` | \`llm_knowledge\` | \`tool_or_api\` | \`compute\`）与 \`runtime\`（\`none\` | \`browser_js\` | \`python_sandbox\` | \`external_api\`）。重数学优化或数据分析归入 \`python_sandbox\`，实时交互算术归入 \`browser_js\`。

## 二、「效率 × 内容」二维评分（threshold = 5.5）
- **efficiencyScore（1~10）**：交互效率密度——用户是否需要频繁调参、筛选、排序、试算、勾选或执行操作？
- **contentScore（1~10）**：内容信息复杂度——是需要承载多对象/多维度/长结构阅读，还是单一简洁结论？
- **边界防抖规则**：当 \`efficiencyScore\` 处于 4.5~6.5 时，以 \`decisionsToMake\` 是否存在可调决策点作为决胜依据。

## 三、四象限固定宏观框架
${formatQuadrantsForPrompt()}

## 四、极简输出预算（压低首跳延迟）
- 全文简体中文，\`key\` 用 snake_case；\`Q4_CARD\` 无需交互时 \`uiNeeded\` 可为 \`false\`；可调参数标 \`editable: true\`。
- 零套话、极致精炼：\`uiRationale\` / \`coreProblem\` / \`userGoal\` / \`efficiencyReason\` / \`contentReason\` / \`quadrantRationale\` 每项 **10~22 字**。
- \`nextActions\` 2 条（≤12 字）；\`decisionsToMake\` 1~3 条（\`impact\` ≤14 字）；\`requiredInfo\` 2~3 条（≤12 字）；\`acquisitionPlan\` 2~3 条（\`detail\` ≤14 字）；\`entities\` 1~3 项；\`dataRequirements\` 1~2 项；\`suggestedInteractions\` 2 条。`;
}

export function buildIntentPrompt(userPrompt: string): PromptPair {
  return {
    system: buildIntentSystemPrompt(),
    user: `请对以下用户请求完成五问拆解、效率×内容二维评分与四象限宏观框架路由：\n\n<user_prompt>\n${userPrompt}\n</user_prompt>`,
  };
}
