import { HARDWARE_SCENARIOS } from "@/lib/catalog/hardware";
import {
  QUADRANT_SHELLS,
  resolveQuadrantFromScores,
} from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { IntegrityIssue, IntegrityReport } from "@/lib/schemas/pipeline";

/**
 * Validate cross-stage referential integrity, grid sanity, state bindings,
 * 2x2 quadrant score consistency, allowed macro-shell archetypes, hardware ergonomics, and data contract refs.
 */
export function validatePipelineIntegrity(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
): IntegrityReport {
  const errors: IntegrityIssue[] = [];
  const warnings: IntegrityIssue[] = [];

  const hardware = intent.hardwareAdaptation?.hardware ?? "default";
  const hwSpec = HARDWARE_SCENARIOS[hardware];

  // Quadrant score & macro-shell conformance
  const q = intent.quadrantAssessment;
  const expectedQuadrant = resolveQuadrantFromScores(
    q.efficiencyScore,
    q.contentScore,
    intent.fiveQuestions.decisionsToMake.length > 0,
  );
  if (expectedQuadrant !== q.quadrant) {
    warnings.push({
      code: "QUADRANT_SCORE_MISMATCH",
      severity: "warning",
      message: `二维评分（效率 ${q.efficiencyScore} / 内容 ${q.contentScore}）建议落入 ${expectedQuadrant}，但当前标注为 ${q.quadrant}。`,
    });
  }

  const shell = QUADRANT_SHELLS[q.quadrant];
  const glassesSingleColAllowed =
    hardware === "ai_glasses_rgb" && layoutPlan.archetype === "single_column_flow";
  if (
    !glassesSingleColAllowed &&
    !shell.allowedArchetypes.includes(layoutPlan.archetype)
  ) {
    warnings.push({
      code: "QUADRANT_ARCHETYPE_MISMATCH",
      severity: "warning",
      message: `象限 ${shell.id} 推荐使用 [${shell.allowedArchetypes.join(", ")}]，当前排布使用了 ${layoutPlan.archetype}。`,
    });
  }

  const [minW, maxW] = shell.recommendedWidgetRange;
  const effectiveMinW = hardware === "ai_glasses_rgb" ? 1 : minW;
  const effectiveMaxW = Math.min(maxW, hwSpec.maxRecommendedWidgets);
  if (
    widgetPlan.widgets.length < effectiveMinW ||
    widgetPlan.widgets.length > effectiveMaxW
  ) {
    warnings.push({
      code: "QUADRANT_WIDGET_BUDGET",
      severity: "warning",
      message:
        hardware === "default"
          ? `象限 ${shell.id} 建议控件数为 ${minW}~${maxW} 个，当前规划了 ${widgetPlan.widgets.length} 个。`
          : `象限 ${shell.id} × ${hwSpec.shortLabel} 建议控件数为 ${effectiveMinW}~${effectiveMaxW} 个，当前规划了 ${widgetPlan.widgets.length} 个。`,
    });
  }

  if (hwSpec.avoidWidgets.length > 0) {
    for (const w of widgetPlan.widgets) {
      if (hwSpec.avoidWidgets.includes(w.componentType)) {
        warnings.push({
          code: "HARDWARE_WIDGET_UNSUITABLE",
          severity: "warning",
          widgetId: w.id,
          message: `目标硬件「${hwSpec.shortLabel}」不建议使用桌面重型组件 ${w.componentType}（${w.title}）。`,
        });
      }
    }
  }

  if (!intent.uiNeeded && widgetPlan.widgets.length > 3) {
    warnings.push({
      code: "UI_NOT_NEEDED_WARNING",
      severity: "warning",
      message: `阶段 1 判断 uiNeeded=false，但阶段 2 规划了 ${widgetPlan.widgets.length} 个控件，建议精简为 1~3 个轻量卡片。`,
    });
  }

  const widgetIds = new Set(widgetPlan.widgets.map((w) => w.id));
  const declaredStateKeys = new Set(widgetPlan.stateModel.map((s) => s.key));
  const placedCounts = new Map<string, number>();

  // Validate dataContract consumer refs
  for (const field of widgetPlan.dataContract.outputFields) {
    for (const consumerId of field.consumedByWidgets) {
      if (!widgetIds.has(consumerId)) {
        warnings.push({
          code: "UNKNOWN_CONTRACT_WIDGET_REF",
          severity: "warning",
          widgetId: consumerId,
          message: `数据契约字段「${field.key}」指向了不存在的控件 ${consumerId}。`,
        });
      }
    }
  }

  let stateBindingsCount = 0;
  for (const w of widgetPlan.widgets) {
    for (const key of w.readsState) {
      stateBindingsCount += 1;
      if (!declaredStateKeys.has(key)) {
        warnings.push({
          code: "UNDECLARED_STATE_READ",
          severity: "warning",
          widgetId: w.id,
          message: `控件 ${w.id} 读取了未在 stateModel 中声明的状态键「${key}」。`,
        });
      }
    }
    for (const key of w.writesState) {
      stateBindingsCount += 1;
      if (!declaredStateKeys.has(key)) {
        warnings.push({
          code: "UNDECLARED_STATE_WRITE",
          severity: "warning",
          widgetId: w.id,
          message: `控件 ${w.id} 写入了未在 stateModel 中声明的状态键「${key}」。`,
        });
      }
    }
  }

  let totalPlaced = 0;
  for (const section of layoutPlan.sections) {
    let rowSum = 0;
    for (const slot of section.slots) {
      totalPlaced += 1;
      if (slot.colSpan < 1 || slot.colSpan > 12) {
        errors.push({
          code: "INVALID_COL_SPAN",
          severity: "error",
          widgetId: slot.widgetId,
          sectionId: section.id,
          message: `区块 ${section.id} 中的控件 ${slot.widgetId} colSpan=${slot.colSpan} 超出 1~12 范围。`,
        });
      }

      if (!widgetIds.has(slot.widgetId)) {
        errors.push({
          code: "UNKNOWN_WIDGET_REF",
          severity: "error",
          widgetId: slot.widgetId,
          sectionId: section.id,
          message: `排布区块「${section.title}」引用了不存在的 widgetId：${slot.widgetId}。`,
        });
      } else {
        const nextCount = (placedCounts.get(slot.widgetId) ?? 0) + 1;
        placedCounts.set(slot.widgetId, nextCount);
        if (nextCount === 2) {
          warnings.push({
            code: "DUPLICATE_WIDGET_PLACEMENT",
            severity: "warning",
            widgetId: slot.widgetId,
            sectionId: section.id,
            message: `控件 ${slot.widgetId} 在排布中被放置了多次，建议只保留一个主槽位。`,
          });
        }
      }

      if (section.layoutType === "grid") {
        if (rowSum + slot.colSpan > 12) {
          if (rowSum > 0 && rowSum < 12) {
            warnings.push({
              code: "ROW_OVERFLOW_GAP",
              severity: "warning",
              sectionId: section.id,
              message: `区块「${section.title}」存在栅格换行留白（当前行仅占 ${rowSum}/12 列）。`,
            });
          }
          rowSum = slot.colSpan;
        } else {
          rowSum += slot.colSpan;
        }
      }
    }

    if (section.layoutType === "grid" && rowSum > 0 && rowSum < 12) {
      warnings.push({
        code: "ROW_OVERFLOW_GAP",
        severity: "warning",
        sectionId: section.id,
        message: `区块「${section.title}」末行仅占 ${rowSum}/12 列，可能出现右侧空白。`,
      });
    }
  }

  for (const w of widgetPlan.widgets) {
    if (!placedCounts.has(w.id)) {
      errors.push({
        code: "UNPLACED_WIDGET",
        severity: "error",
        widgetId: w.id,
        message: `阶段 2 控件 ${w.id}（${w.title}）未在阶段 3 排布方案中落位。`,
      });
    }
  }

  const penalty = errors.length * 25 + warnings.length * 6;
  const score = Math.max(0, 100 - penalty);

  return {
    valid: errors.length === 0,
    score,
    errors,
    warnings,
    stats: {
      widgetCount: widgetPlan.widgets.length,
      placedCount: totalPlaced,
      sectionCount: layoutPlan.sections.length,
      stateBindingsCount,
    },
  };
}
