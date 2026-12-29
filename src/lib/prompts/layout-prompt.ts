import {
  HARDWARE_SCENARIOS,
  isOpticalHudHardware,
} from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { PromptPair } from "@/lib/schemas/pipeline";

export function buildLayoutSystemPrompt(intent?: IntentResult): string {
  const shellConstraint = intent
    ? (() => {
        const shell = QUADRANT_SHELLS[intent.quadrantAssessment.quadrant];
        const hw =
          HARDWARE_SCENARIOS[intent.hardwareAdaptation?.hardware ?? "default"];
        const isOpticalHud = isOpticalHudHardware(hw.id);
        const archetypes = isOpticalHud
          ? ["single_column_flow"]
          : shell.allowedArchetypes;
        const viewport = isOpticalHud ? "inline_card" : shell.defaultViewport;
        return `## 象限大框架 × 硬件布局硬约束
- 当前象限：\`${shell.id}\`（${shell.shellName}）
- 目标硬件：**${hw.labelZh}**（\`${hw.id}\`）— ${hw.displayConstraints}
- \`archetype\` 必须选自：**${archetypes.join(" | ")}**
- 推荐 \`viewport\`：**${viewport}**${
          isOpticalHud
            ? "\n- 光学眼镜 HUD 强制所有槽位 `colSpan: 12` 单栏堆叠（不限数量，全部展示），禁止左右分栏或网格并排；**严格按信息优先级与交互规范自上而下排序**：标题结论 → 即时可行性/风险判定 → 核心指标/进度环 → 视觉帧/实拍图 → 合并微操控件 → 步骤/清单/图表 → 完整参数明细/折叠抽屉 → 低频操作。"
            : hw.id === "pico_os_6"
              ? "\n- PICO OS 6 Cloud Crystal 空间窗口拥有 40~45 PPD 超清 12 栅格宽画布：优先将核心控制与主数据/地图/画廊以 `7+5`、`8+4` 或 `6+6` 并行排布，并按五问信息优先级从上到下组织区块。"
              : "\n- 严格按五问优先级组织区块：`header`（标题/主结论）→ `controls`（高频联动控制）→ `primary_workspace`（核心数值/可视化/地图/画廊）→ `secondary_insights`（清单/明细/折叠抽屉）→ `footer_actions`。"
        }`;
      })()
    : "## 请遵守阶段 1 象限与目标硬件对应的允许布局原型";

  return `你是 AUI（AI 生成动态界面系统）的阶段 3 规划器——「12 栅格排布引擎」。
你的职责是在锁定的象限大框架与目标硬件约束内，将阶段 2 产出的所有控件精准落位到 12 栅格布局树中。

${shellConstraint}

## 硬性约束（将被自动校验器严格检查）
1. **100% 覆盖**：阶段 2 \`widgets\` 中的每个 \`widget.id\` 都必须**恰好出现一次**在 \`sections[].slots[].widgetId\` 中。
2. **栅格合法**：\`gridColumns\` 固定为 \`12\`；\`colSpan\` ∈ \`1..12\`；\`rowSpan\` ∈ \`1..4\`。
3. **行宽整洁**：同一 \`grid\` / \`split\` 区块中，尽量让相邻槽位 \`colSpan\` 之和凑满 12（如 \`4+8\`、\`7+5\`、\`6+6\`、\`4+4+4\`、\`12\`）；带 \`rowSpan > 1\` 侧栏的区块请标为 \`layoutType: "split"\`。
4. **阅读流层级**：\`header\` → \`controls\` → \`primary_workspace\` → \`secondary_insights\` → \`footer_actions\`。
5. **窄槽位控件防折行**：含 ≥3 个选项且文案超过 3 字的 \`segmented_toggle\` 优先分配 \`colSpan >= 6\`，否则提醒选项用 2~3 字简称。
6. **响应式规则**：写出 1~4 条简洁的跨设备折叠/空间适配规则。`;
}

export function buildLayoutPrompt(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
): PromptPair {
  const widgetDigest = widgetPlan.widgets.map((w) => ({
    id: w.id,
    componentType: w.componentType,
    title: w.title,
    priority: w.priority,
    interactionRole: w.interactionRole,
    sizeHint: w.sizeHint,
    readsState: w.readsState,
    writesState: w.writesState,
  }));

  return {
    system: buildLayoutSystemPrompt(intent),
    user: `用户原始请求：
${userPrompt}

阶段 1 象限锁定：
- 象限：${intent.quadrantAssessment.quadrant}（效率 ${intent.quadrantAssessment.efficiencyScore} / 内容 ${intent.quadrantAssessment.contentScore}）
- 任务标题：${intent.taskTitle}

阶段 2 控件清单（共 ${widgetDigest.length} 个，全部必须恰好排布一次）：
\`\`\`json
${JSON.stringify(widgetDigest, null, 2)}
\`\`\`

请输出严格符合当前象限大框架与硬件规范的阶段 3 12 栅格排布方案。`,
  };
}
