import { formatCatalogForPrompt } from "@/lib/catalog/components";
import {
  HARDWARE_SCENARIOS,
  isOpticalHudHardware,
} from "@/lib/catalog/hardware";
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
        const isOpticalHud = isOpticalHudHardware(hw.id);
        const maxW = isOpticalHud
          ? 10
          : Math.min(
              shell.recommendedWidgetRange[1],
              hw.maxRecommendedWidgets,
            );
        const minW = isOpticalHud ? 2 : shell.recommendedWidgetRange[0];
        return `## 已锁定宏观 UX 大框架 × 目标硬件约束
- 象限：\`${shell.id}\` — ${shell.labelZh}
- 目标硬件：**${hw.labelZh}**（\`${hw.id}\`）
- 壳子形态：${shell.shellName}（${
          isOpticalHud
            ? "先不限控件完整覆盖必要视觉信息 → 合并可合并控件提升密度 → 全部展示"
            : `推荐控件数：**${minW}~${maxW} 个**`
        }）${hw.avoidWidgets.length > 0 ? `\n- 本硬件禁用组件：**${hw.avoidWidgets.join("、")}**` : ""}
- 硬件排布准则：${hw.planningPromptGuidance}
- 象限设计原则：${shell.designPrinciples.join("；")}`;
      })()
    : "## 请遵循阶段 1 锁定的象限与目标硬件控件数量及设计原则";

  return `你是 AUI（AI 生成动态界面系统）的阶段 2 规划器——「控件清单与数据契约引擎」。
你的职责是在阶段 1 锁定的象限大框架与目标硬件约束内，从标准组件目录挑选高信息密度控件，定义共享状态模型（\`stateModel\`），并明确左右双轨对接的 \`dataContract\`。

${shellSection}

## 标准组件目录（仅允许使用下列 componentType）
${catalogMarkdown}

## 全平台高信息密度 · 仅规划 P1/P2 · 零冗余铁律
1. **严格白名单**：\`widgets[].componentType\` 必须严格来自上方枚举。
2. **源头省略 P3 & 非 P1 图片提速铁律（极重要！）**：
   - 终端画布**只展示 P1（标题/判定告警/核心 KPI/进度环/主视觉 Hero）与 P2（核心交互控参/主数据视图/地图/图表/对比表/核心日程）**，低优先级 P3 与**非 P1 的图片控件（\`media_gallery\`）都不会被展示**！
   - 为节省后续图搜、数据与渲染推理耗时，**严禁规划 \`action_bar\`、\`disclosure_sheet\`、\`priority:"supporting"\` 凑数说明，也不要为非视觉主任务附带 P2 级 \`media_gallery\`**；仅当看图/实景选型本身属于 P1 主视觉（\`priority:"primary"\`）时才规划 \`media_gallery\`。
3. **禁止无效/重复控件 & 精确 \`readsState\` 作用域（全硬件通用！）**：
   - **严禁摆放无下游联动的 \`tab_switcher\` / \`segmented_toggle\` / \`filter_bar\` / 滑块**：每个交互控件必须写入 \`stateModel\` 中至少 1 个状态键，且必须被 ≥1 个展示控件通过 \`readsState\` 消费！若任务没有真正多视图/多档位切换需求，绝不强行加 Tab！
   - **精确作用域绑定**：仅给真正随该控参变化内容的展示控件写 \`readsState\`（不随局部路线/视图开关变化的静态实测 KPI 切勿顺手挂上 \`readsState\`）。
   - **严禁添加无实际联动的装饰性 \`checklist_panel\`**：只有当任务确实需要用户逐项勾选核对（如行前/备料/执行清单）且写入 \`stateModel\` 键供 KPI/进度环实时联动勾选完成率时才放。
   - **合并同类信息提升密度**：多个指标合并进 1 个 \`kpi_metric_row\` 或 \`gauge_activity_ring\`（严禁拆成多个零散 KPI 行）；多个数量增减和布尔开关合并进 1 个 \`stepper_toggle_group\`；仅当任务以视觉看图为核心 P1 目标时使用 \`media_gallery\`（\`priority:"primary"\`，系统会自动接入 Web 实景图源）。
4. **按 P1 → P2 优先级排序输出 \`widgets\`**：\`header_summary\` → 即时判定/提醒(\`alert_callout\`) → 核心指标(\`kpi_metric_row\`/\`gauge_activity_ring\`) → 核心控制 → 主视图(图表/地图/对比表/日程/核心参数明细；仅 P1 主视觉时放 \`media_gallery\`)。
5. **双轨数据契约（dataContract）**：
   - \`computeEngine\` 根据阶段 1 的 \`acquisitionPlan\` 选择：\`none\`（静态）/ \`browser_js\`（前端实时试算）/ \`python_sandbox\`（重建模与优化）。
   - \`outputFields\` 声明左轨将向右侧 UI 注入的纯数据字段及消费它们的 \`widgetId\`（必须存在于 \`widgets[].id\`）。
6. **响应式状态闭环**：所有 \`readsState\` / \`writesState\` 引用必须存在于 \`stateModel[].key\` 中。
7. **窄槽位文案规范**：当 \`segmented_toggle\` 计划放入 \`colSpan <= 4\` 且含 ≥3 个选项时，每个选项文案控制在 **2~3 个汉字**。`;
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

请输出阶段 2 的高信息密度 P1/P2 控件清单、状态模型与左右双轨 dataContract（源头省略不展示的 P3 控件，杜绝冗余无联动 Tab/Checkbox）。`,
  };
}
