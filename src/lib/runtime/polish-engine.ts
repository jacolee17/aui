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
      "Meta Ray-Ban Display 单目 600×600 · 20° HUD：启用高对比平视轻卡（5000 nits 可读），适配 Neural Band 轻捏/滑动与语音播报。",
    );
  } else if (hwId === "smartphone") {
    adjustments.push(
      "iPhone 18 Pro 6.3\" ProMotion 竖屏：优化单手拇指热区与卡片节奏，关键进度可挂起至缩小版灵动岛（Live Activities）。",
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
