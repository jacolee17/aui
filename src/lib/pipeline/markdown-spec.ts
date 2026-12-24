import { HARDWARE_SCENARIOS } from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { DataTrackPayload, ThemePolish } from "@/lib/schemas/runtime";

/**
 * Deterministically render the structured blueprint into a human-readable Markdown spec
 * while keeping strict JSON as the machine contract between tracks.
 */
export function buildMarkdownSpec(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
  dataTrack?: DataTrackPayload,
  polish?: ThemePolish,
): string {
  const q = intent.quadrantAssessment;
  const shell = QUADRANT_SHELLS[q.quadrant];
  const hwAdapt = intent.hardwareAdaptation;
  const hwSpec = HARDWARE_SCENARIOS[hwAdapt?.hardware ?? "default"];

  const decisionsMd =
    intent.fiveQuestions.decisionsToMake.length > 0
      ? intent.fiveQuestions.decisionsToMake
          .map(
            (d) =>
              `- **${d.question}**（\`${d.key}\`）：范围/选项 \`${d.optionsOrRange}\` → 影响：${d.impact}`,
          )
          .join("\n")
      : "- 无可调决策点（以信息阅读与结论表达为主）";

  const acquisitionMd = intent.fiveQuestions.acquisitionPlan
    .map(
      (a) =>
        `| ${a.infoName} | \`${a.channel}\` | \`${a.runtime}\` | ${a.detail} |`,
    )
    .join("\n");

  const widgetsMd = widgetPlan.widgets
    .map((w) => {
      const reads = w.readsState.length > 0 ? w.readsState.join(", ") : "-";
      const writes = w.writesState.length > 0 ? w.writesState.join(", ") : "-";
      return `| \`${w.id}\` | \`${w.componentType}\` | ${w.title} | ${w.priority} | 读:${reads} / 写:${writes} |`;
    })
    .join("\n");

  const contractMd =
    widgetPlan.dataContract.outputFields.length > 0
      ? widgetPlan.dataContract.outputFields
          .map(
            (f) =>
              `- \`${f.key}\`（${f.label}）：\`${f.shape}\` → 供给 [${f.consumedByWidgets.map((id) => `\`${id}\``).join(", ")}]`,
          )
          .join("\n")
      : "- 纯静态/轻量提示数据";

  const sectionsMd = layoutPlan.sections
    .map((sec) => {
      const slots = sec.slots
        .map(
          (slot) =>
            `  - \`${slot.widgetId}\` — ${slot.colSpan}/12 · rowSpan ${slot.rowSpan} · ${slot.emphasis}`,
        )
        .join("\n");
      return `- **${sec.title}** (\`${sec.role}\` · \`${sec.layoutType}\`)\n${slots}`;
    })
    .join("\n");

  const polishSection = polish
    ? `\n## 6. 双轨融合与视觉优化（Theme Polish）\n\n- 左轨引擎：\`${dataTrack?.engine ?? widgetPlan.dataContract.computeEngine}\`（profile: \`${dataTrack?.computeProfile ?? "none"}\`）\n- 主题 Token：accent=\`${polish.accent}\` · density=\`${polish.density}\` · surfaceTone=\`${polish.surfaceTone}\` · score=\`${polish.polishScore}/100\`\n${polish.polishAdjustments.map((adj) => `- ${adj}`).join("\n")}\n`
    : "";

  const hardwareMd = hwAdapt
    ? `### 硬件场景与端侧适配（${hwSpec.labelZh}）
- **交互模态**：${hwAdapt.primaryInputModalities.join(" · ")}
- **传感器自动采集**：${hwAdapt.sensorInputs.length > 0 ? hwAdapt.sensorInputs.join("；") : "无额外硬件传感器（键鼠直接输入）"}
- **显示约束**：${hwAdapt.displayConstraint}
- **象限与交互收敛**：${hwAdapt.quadrantShiftNote}
`
    : "";

  return `# ${intent.taskTitle}

> 目标硬件：**${hwSpec.labelZh}**（\`${hwSpec.id}\`）
> 象限路由：**${shell.labelZh}** · 大框架：**${shell.shellName}**
> 二维评分：交互效率 **${q.efficiencyScore}/10** × 内容复杂度 **${q.contentScore}/10**

## 1. 五问任务拆解

${hardwareMd}
1. **要解决的问题**：${intent.fiveQuestions.coreProblem}
2. **下一步要干嘛**：${intent.fiveQuestions.nextActions.join("；")}
3. **要确定啥（驱动交互控件）**：
${decisionsMd}
4. **要啥信息**：${intent.fiveQuestions.requiredInfo.join("、")}
5. **怎么获取与算力分工**：

| 信息项 | 获取渠道 | 运行时 | 说明 |
| --- | --- | --- | --- |
${acquisitionMd}

## 2. 象限评分依据

- **效率分（${q.efficiencyScore}）**：${q.efficiencyReason}
- **内容分（${q.contentScore}）**：${q.contentReason}
- **大框架理由**：${q.quadrantRationale}

## 3. 左右双轨数据契约

- 计算引擎：\`${widgetPlan.dataContract.computeEngine}\`
${contractMd}

## 4. 标准控件清单（共 ${widgetPlan.widgets.length} 个）

| widgetId | 组件类型 | 标题 | 优先级 | 状态联动 |
| --- | --- | --- | --- | --- |
${widgetsMd}

## 5. 12 栅格排布结构

- 布局原型：\`${layoutPlan.archetype}\` · 容器形态：\`${layoutPlan.viewport}\`
${sectionsMd}
${polishSection}`.trim();
}
