import { formatCatalogForPrompt } from "@/lib/catalog/components";
import { HARDWARE_SCENARIOS } from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import type { PromptPair } from "@/lib/schemas/pipeline";

export function buildWidgetsSystemPrompt(intent?: IntentResult): string {
  const catalogMarkdown = formatCatalogForPrompt();
  const shellSection = intent
    ? (() => {
        const shell = QUADRANT_SHELLS[intent.quadrantAssessment.quadrant];
        const hw =
          HARDWARE_SCENARIOS[intent.hardwareAdaptation?.hardware ?? "default"];
        const maxW = Math.min(
          shell.recommendedWidgetRange[1],
          hw.maxRecommendedWidgets,
        );
        const minW =
          hw.id === "ai_glasses_rgb" ? 2 : shell.recommendedWidgetRange[0];
        return `## 已锁定宏观 UX 大框架 × 目标硬件约束
- 象限：\`${shell.id}\` — ${shell.labelZh}
- 目标硬件：**${hw.labelZh}**（\`${hw.id}\`）
- 壳子形态：${shell.shellName}（推荐控件数：**${minW}~${maxW} 个**）${hw.avoidWidgets.length > 0 ? `\n- 本硬件禁用组件：**${hw.avoidWidgets.join("、")}**` : ""}
- 硬件排布准则：${hw.planningPromptGuidance}
- 象限设计原则：${shell.designPrinciples.join("；")}`;
      })()
    : "## 请遵循阶段 1 锁定的象限与目标硬件控件数量及设计原则";

  return `你是 AUI（AI 生成动态界面系统）的阶段 2 规划器——「控件清单与数据契约引擎」。
你的职责是在阶段 1 锁定的象限大框架与目标硬件约束内，从标准组件目录挑选控件，定义共享状态模型（\`stateModel\`），并明确左右双轨对接的 \`dataContract\`。

${shellSection}

## 标准组件目录（仅允许使用下列 componentType）
${catalogMarkdown}

## 设计约束
1. **严格白名单**：\`widgets[].componentType\` 必须严格来自上方枚举。
2. **契合象限密度**：
   - \`Q1_TOOL\`：参数前置，聚焦 KPI/图表/对照表，不加无关长文。
   - \`Q2_WORKBENCH\`：控制条统管主从多区块联动。
   - \`Q3_BRIEF\`：以简报、对照表、图表、步骤路线为主，克制减少滑块与重表单。
   - \`Q4_CARD\`：最多 1~3 个轻量控件，禁止堆砌大表格或复杂筛选栏。
3. **双轨数据契约（dataContract）**：
   - \`computeEngine\` 根据阶段 1 的 \`acquisitionPlan\` 选择：\`none\`（静态）/ \`browser_js\`（前端实时试算）/ \`python_sandbox\`（重建模与优化）。
   - \`outputFields\` 声明左轨将向右侧 UI 注入的纯数据字段及消费它们的 \`widgetId\`（必须存在于 \`widgets[].id\`）。
4. **响应式状态联动**：所有 \`readsState\` / \`writesState\` 引用必须存在于 \`stateModel[].key\` 中。
5. **严格模式兼容**：\`propsSummary\` 使用简洁键值对数组描述关键属性。
6. **窄槽位文案规范**：当 \`segmented_toggle\` 计划放入 \`colSpan <= 4\` 且含 ≥3 个选项时，每个选项文案控制在 **2~3 个汉字**（如 \`炭烤串 / 烤羊排 / 炸锅\`），避免桌面端两行折行。`;
}

export function buildWidgetsPrompt(
  userPrompt: string,
  intent: IntentResult,
): PromptPair {
  return {
    system: buildWidgetsSystemPrompt(intent),
    user: `用户原始请求：
${userPrompt}

阶段 1 五问拆解与象限评分结果（JSON）：
\`\`\`json
${JSON.stringify(intent, null, 2)}
\`\`\`

请输出阶段 2 的控件清单、状态模型与左右双轨 dataContract。`,
  };
}
