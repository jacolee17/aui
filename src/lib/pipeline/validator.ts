import {
  HARDWARE_SCENARIOS,
  isOpticalHudHardware,
} from "@/lib/catalog/hardware";
import {
  QUADRANT_SHELLS,
  resolveQuadrantFromScores,
} from "@/lib/catalog/quadrants";
import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { LayoutPlanResult } from "@/lib/schemas/layout";
import type { IntegrityIssue, IntegrityReport } from "@/lib/schemas/pipeline";

const INTERACTIVE_SOURCE_WIDGETS = new Set([
  "tab_switcher",
  "segmented_toggle",
  "filter_bar",
  "parameter_slider",
  "stepper_toggle_group",
  "date_time_picker",
  "form_group",
]);

/**
 * Validate cross-stage referential integrity, grid sanity, state bindings,
 * 2x2 quadrant score consistency, allowed macro-shell archetypes, hardware ergonomics,
 * dead interactive controls, redundant widget overlap, and data contract refs.
 */
export function validatePipelineIntegrity(
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
  layoutPlan: LayoutPlanResult,
  options?: { prunedP3Count?: number },
): IntegrityReport {
  const errors: IntegrityIssue[] = [];
  const warnings: IntegrityIssue[] = [];

  const hardware = intent.hardwareAdaptation?.hardware ?? "default";
  const hwSpec = HARDWARE_SCENARIOS[hardware];
  const isOpticalHud = isOpticalHudHardware(hardware);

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
  const hudSingleColAllowed =
    isOpticalHud && layoutPlan.archetype === "single_column_flow";
  if (
    !hudSingleColAllowed &&
    !shell.allowedArchetypes.includes(layoutPlan.archetype)
  ) {
    warnings.push({
      code: "QUADRANT_ARCHETYPE_MISMATCH",
      severity: "warning",
      message: `象限 ${shell.id} 推荐使用 [${shell.allowedArchetypes.join(", ")}]，当前排布使用了 ${layoutPlan.archetype}。`,
    });
  }

  const [minW, maxW] = shell.recommendedWidgetRange;
  const prunedP3Count = Math.max(0, options?.prunedP3Count ?? 0);
  const effectiveMinW = isOpticalHud
    ? 1
    : Math.max(1, minW - prunedP3Count);
  const effectiveMaxW = isOpticalHud
    ? 12
    : Math.min(maxW, hwSpec.maxRecommendedWidgets);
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

  // Detect dead / unconsumed interactive controls (useless tabs, filters, sliders)
  for (const w of widgetPlan.widgets) {
    if (!INTERACTIVE_SOURCE_WIDGETS.has(w.componentType)) continue;
    if (w.writesState.length === 0) {
      warnings.push({
        code: "DEAD_INTERACTIVE_CONTROL",
        severity: "warning",
        widgetId: w.id,
        message: `交互控件 ${w.id}（${w.componentType} · ${w.title}）未写入任何 stateModel 键，可能导致点击无响应或多余冗余。`,
      });
      continue;
    }
    const consumedByOther = widgetPlan.widgets.some(
      (other) =>
        other.id !== w.id &&
        other.readsState.some((rk) => w.writesState.includes(rk)),
    );
    if (!consumedByOther) {
      warnings.push({
        code: "DEAD_INTERACTIVE_CONTROL",
        severity: "warning",
        widgetId: w.id,
        message: `交互控件 ${w.id}（${w.title}）写入状态 [${w.writesState.join(", ")}]，但无任何下游展示控件读取，建议绑定联动或移除。`,
      });
    }
  }

  // Detect redundant widget duplication that hurts information density
  const typeCounts = new Map<string, number>();
  for (const w of widgetPlan.widgets) {
    typeCounts.set(w.componentType, (typeCounts.get(w.componentType) ?? 0) + 1);
  }
  if ((typeCounts.get("header_summary") ?? 0) > 1) {
    warnings.push({
      code: "REDUNDANT_WIDGET_OVERLAP",
      severity: "warning",
      message: "检测到多个 header_summary 顶部摘要，建议合并为 1 个高信噪比标题卡片。",
    });
  }
  if ((typeCounts.get("kpi_metric_row") ?? 0) > 1) {
    warnings.push({
      code: "REDUNDANT_WIDGET_OVERLAP",
      severity: "warning",
      message: "检测到多个 kpi_metric_row 指标行，建议合并进 1 个指标卡提升信息密度。",
    });
  }

  let totalPlaced = 0;
  for (const section of layoutPlan.sections) {
    // 12-column dense CSS Grid occupancy simulation (matches `gridAutoFlow: "row dense"`)
    const occupiedRows: boolean[][] = [];
    const ensureRow = (r: number) => {
      while (occupiedRows.length <= r) {
        occupiedRows.push(new Array<boolean>(12).fill(false));
      }
    };
    const placeInGrid = (colSpan: number, rowSpan: number) => {
      const w = Math.min(12, Math.max(1, colSpan));
      const h = Math.min(4, Math.max(1, rowSpan));
      for (let r = 0; ; r += 1) {
        ensureRow(r + h - 1);
        for (let c = 0; c <= 12 - w; c += 1) {
          let fits = true;
          for (let dr = 0; dr < h && fits; dr += 1) {
            for (let dc = 0; dc < w; dc += 1) {
              if (occupiedRows[r + dr][c + dc]) {
                fits = false;
                break;
              }
            }
          }
          if (fits) {
            for (let dr = 0; dr < h; dr += 1) {
              for (let dc = 0; dc < w; dc += 1) {
                occupiedRows[r + dr][c + dc] = true;
              }
            }
            return;
          }
        }
      }
    };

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

      if (section.layoutType === "grid" && slot.colSpan >= 1 && slot.colSpan <= 12) {
        placeInGrid(slot.colSpan, slot.rowSpan);
      }
    }

    if (section.layoutType === "grid" && occupiedRows.length > 0) {
      occupiedRows.forEach((row, rIdx) => {
        const filled = row.filter(Boolean).length;
        if (filled > 0 && filled < 12) {
          const isLast = rIdx === occupiedRows.length - 1;
          warnings.push({
            code: "ROW_OVERFLOW_GAP",
            severity: "warning",
            sectionId: section.id,
            message: isLast
              ? `区块「${section.title}」末行仅占 ${filled}/12 列，可能出现右侧空白。`
              : `区块「${section.title}」第 ${rIdx + 1} 行存在栅格留白（仅占 ${filled}/12 列）。`,
          });
        }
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
