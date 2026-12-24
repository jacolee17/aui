import { HARDWARE_SCENARIOS } from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { IntegrityReport } from "@/lib/schemas/pipeline";
import type { ThemePolish } from "@/lib/schemas/runtime";

/**
 * Deterministic lightweight Critic / Polish pass that applies quadrant-aligned
 * and hardware-adapted theme tokens without rewriting UI code.
 */
export function runDeterministicPolish(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
  integrity: IntegrityReport,
): ThemePolish {
  const shell = QUADRANT_SHELLS[intent.quadrantAssessment.quadrant];
  const hwId = intent.hardwareAdaptation?.hardware ?? "default";
  const hwSpec = HARDWARE_SCENARIOS[hwId];
  const adjustments: string[] = [
    `锁定 ${shell.id} 壳子（${shell.shellName}）× ${hwSpec.shortLabel}，应用紧凑清晰层次。`,
  ];

  if (hwId === "ai_glasses_rgb") {
    adjustments.push(
      "AI 眼镜 RGB HUD：启用高对比单栏平视卡片，减少文字遮挡并优先突出视觉识别结论。",
    );
  } else if (hwId === "smartphone") {
    adjustments.push(
      "手机移动端：按 390px 单手竖屏优化交互间距，滑块与勾选按钮适配拇指热区。",
    );
  }

  const hasHero = layoutPlan.sections.some((sec) =>
    sec.slots.some((slot) => slot.emphasis === "hero"),
  );
  if (hasHero) {
    adjustments.push("已对核心结果/主视图槽位启用 Hero 视觉权重强化。");
  }

  if (widgetPlan.dataContract.computeEngine === "python_sandbox") {
    adjustments.push("检测到 Python 算力轨：界面顶部展示算力来源徽章，滑块支持浏览器端近似实时重算。");
  } else if (widgetPlan.dataContract.computeEngine === "browser_js") {
    adjustments.push("检测到 Browser JS 实时计算轨：控件状态与 KPI/图表毫秒级双向绑定。");
  }

  if (layoutPlan.viewport === "inline_card") {
    adjustments.push("收窄容器至轻卡片宽度，保持扫读轻盈感。");
  } else {
    adjustments.push(`响应式规则已就绪（共 ${layoutPlan.responsiveRules.length} 条），移动端自动折叠单列。`);
  }

  const penalty = integrity.errors.length * 15 + integrity.warnings.length * 4;
  return {
    accent: hwId === "ai_glasses_rgb" ? "emerald" : shell.defaultTheme.accent,
    density: hwId === "ai_glasses_rgb" ? "compact" : shell.defaultTheme.density,
    surfaceTone:
      hwId === "ai_glasses_rgb" ? "crisp" : shell.defaultTheme.surfaceTone,
    polishScore: Math.max(0, 100 - penalty),
    polishAdjustments: adjustments,
  };
}
