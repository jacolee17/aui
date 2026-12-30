"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Layers,
} from "lucide-react";
import { WIDGET_CATALOG_MAP } from "@/lib/catalog/components";
import type { PreviewDeviceMode } from "@/lib/catalog/hardware";
import type {
  IntegrityReport,
  UiBlueprint,
} from "@/lib/schemas/pipeline";
import type { SectionRole } from "@/lib/schemas/layout";
import type { WidgetSpec } from "@/lib/schemas/widgets";
import {
  computeWidgetPriorityMap,
  type PriorityTier,
} from "@/lib/pipeline/priority-engine";
import { WidgetSkeleton } from "./WidgetSkeleton";

const ROLE_LABELS: Record<SectionRole, string> = {
  header: "头部概览 HEADER",
  controls: "控制导航 CONTROLS",
  primary_workspace: "主工作区 PRIMARY",
  secondary_insights: "辅助洞察 INSIGHTS",
  footer_actions: "底部操作 FOOTER",
};

const ARCHETYPE_LABELS: Record<string, string> = {
  single_column_flow: "单栏流式",
  sidebar_controls_main_canvas: "边栏控制 + 主画布",
  split_master_detail: "主从分栏",
  bento_summary_grid: "Bento 概览网格",
  tabbed_workspace: "标签页工作台",
  comparison_matrix: "横评对比矩阵",
};

const PRIORITY_STYLES: Record<WidgetSpec["priority"], string> = {
  primary: "bg-[#eef3ff] text-[#1d4ed8] border-[#c7d9fd]",
  secondary: "bg-[#f3f1eb] text-[#4e4c46] border-[#dfdcd3]",
  supporting: "bg-[#faf9f6] text-[#78746c] border-[#e5e3dc]",
};

interface WireframeCanvasProps {
  blueprint: UiBlueprint | null;
  device?: PreviewDeviceMode;
  isRunning: boolean;
  selectedWidgetId: string | null;
  onSelectWidget: (widgetId: string) => void;
  integrity: IntegrityReport | null;
}

export function WireframeCanvas({
  blueprint,
  device = "desktop",
  isRunning,
  selectedWidgetId,
  onSelectWidget,
  integrity,
}: WireframeCanvasProps) {
  const isSingleColumn =
    device === "mobile" || device === "glasses" || device === "android_xr";

  if (!blueprint) {
    return (
      <section className="flex h-full min-h-[520px] flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-card)]/60 p-8 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-muted)] text-[var(--ink-muted)]">
          <Layers className="h-5 w-5" />
        </div>
        <h2 className="text-[15px] font-semibold text-[var(--ink-primary)]">
          {isRunning ? "正在生成 12 栅格排布线框…" : "等待生成动态界面线框"}
        </h2>
        <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-[var(--ink-muted)]">
          在上方输入需求或选择预设场景后运行管线，这里将实时呈现阶段 3
          输出的响应式 12 栅格区块、控件占位骨架及状态联动流。
        </p>
      </section>
    );
  }

  const widgetMap = new Map(blueprint.widgetPlan.widgets.map((w) => [w.id, w]));
  const priorityMap = computeWidgetPriorityMap(
    blueprint.intent,
    blueprint.widgetPlan,
    blueprint.layoutPlan,
  );
  const TIER_PILL_STYLES: Record<PriorityTier, string> = {
    P1: "border-[#93c5fd] bg-[#eff6ff] text-[#1d4ed8]",
    P2: "border-[#cbd5e1] bg-[#f8fafc] text-[#334155]",
    P3: "border-[#e2e8f0] bg-[#fafafa] text-[#64748b]",
  };

  return (
    <section
      aria-label="排布线框画布"
      className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-[0_1px_2px_rgba(23,23,23,0.03)]"
    >
      {/* Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
              {blueprint.intent.taskTitle}
            </h2>
            <span className="rounded border border-[var(--border-hairline)] bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
              {ARCHETYPE_LABELS[blueprint.layoutPlan.archetype] ??
                blueprint.layoutPlan.archetype}
            </span>
            <span className="rounded border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
              {blueprint.layoutPlan.viewport}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[12px] text-[var(--ink-muted)]">
            {blueprint.layoutPlan.designNotes}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {integrity ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                integrity.valid && integrity.warnings.length === 0
                  ? "bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                  : integrity.valid
                    ? "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
                    : "bg-[var(--status-err-soft)] text-[var(--status-err)]"
              }`}
            >
              {integrity.valid ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {integrity.valid
                ? `校验通过 ${integrity.score}分`
                : `存在 ${integrity.errors.length} 个错误`}
            </span>
          ) : null}

          <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-muted)] px-2 py-1 font-mono text-[10.5px] text-[var(--ink-secondary)]">
            {device === "glasses"
              ? "Meta HUD 单栏"
              : device === "android_xr"
                ? "Android XR 单栏"
                : device === "spatial_mr"
                  ? "PICO MR 12 列"
                  : device === "mobile"
                    ? "移动单栏"
                    : "桌面 12 列"}
          </span>
        </div>
      </div>

      {/* Integrity Banner if issues exist */}
      {integrity && (integrity.errors.length > 0 || integrity.warnings.length > 0) ? (
        <div
          className={`border-b px-4 py-2 text-[12px] ${
            integrity.errors.length > 0
              ? "border-[#fecdd3] bg-[var(--status-err-soft)] text-[var(--status-err)]"
              : "border-[#fde68a] bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
          }`}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="space-y-0.5">
              {integrity.errors.map((err, i) => (
                <div key={`e-${i}`}>{err.message}</div>
              ))}
              {integrity.warnings.map((warn, i) => (
                <div key={`w-${i}`}>{warn.message}</div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Wireframe Artboard */}
      <div className="bg-[var(--surface-canvas)] p-4">
        <div
          className={`mx-auto flex flex-col gap-4 transition-all duration-200 ${
            isSingleColumn
              ? "max-w-[396px] rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-3.5 shadow-sm"
              : "w-full"
          }`}
        >
          {blueprint.layoutPlan.sections.map((section, secIdx) => (
            <div key={`${section.id}-${secIdx}`} className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] font-medium tracking-wider text-[var(--ink-muted)]">
                    {ROLE_LABELS[section.role]}
                  </span>
                  <span className="text-[11px] text-[var(--ink-secondary)]">
                    {section.title}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                  {section.layoutType}
                </span>
              </div>

              <div
                className={
                  isSingleColumn
                    ? "flex flex-col gap-2.5"
                    : "grid grid-cols-12 gap-2.5"
                }
                style={
                  !isSingleColumn
                    ? { gridAutoFlow: "row dense" }
                    : undefined
                }
              >
                {section.slots.map((slot, slotIdx) => {
                  const widget = widgetMap.get(slot.widgetId);
                  const prio = priorityMap[slot.widgetId];
                  const catalog = widget
                    ? WIDGET_CATALOG_MAP[widget.componentType]
                    : undefined;
                  const isSelected = selectedWidgetId === slot.widgetId;
                  const minHeightClass =
                    slot.minHeight === "lg"
                      ? "min-h-[140px]"
                      : slot.minHeight === "md"
                        ? "min-h-[108px]"
                        : "min-h-[76px]";

                  return (
                    <button
                      key={`${section.id}-${slot.widgetId}-${slotIdx}`}
                      id={`wireframe-slot-${slot.widgetId}`}
                      type="button"
                      onClick={() => onSelectWidget(slot.widgetId)}
                      style={
                        !isSingleColumn
                          ? {
                              gridColumn: `span ${Math.min(12, Math.max(1, slot.colSpan))} / span ${Math.min(12, Math.max(1, slot.colSpan))}`,
                              gridRow: `span ${Math.min(4, Math.max(1, slot.rowSpan))} / span ${Math.min(4, Math.max(1, slot.rowSpan))}`,
                            }
                          : undefined
                      }
                      className={`group flex flex-col justify-between rounded-lg border p-3 text-left transition-all ${minHeightClass} ${
                        isSelected
                          ? "border-[var(--accent-cobalt)] bg-white ring-2 ring-[var(--accent-cobalt)]/15"
                          : slot.emphasis === "hero"
                            ? "border-[#c8d4eb] bg-white hover:border-[var(--accent-cobalt)]/60"
                            : slot.emphasis === "subtle"
                              ? "border-[var(--border-hairline)] bg-[var(--surface-muted)]/40 hover:border-[var(--border-strong)] hover:bg-white"
                              : "border-[var(--border-hairline)] bg-white hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <div className="mb-2 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {prio ? (
                              <span
                                title={`排序 #${prio.rank} · ${prio.reason}${prio.hiddenByPolicy || prio.tier === "P3" ? `（${prio.hiddenReason ?? "主画布已隐藏"}）` : ""}`}
                                className={`rounded border px-1 py-0.2 font-mono text-[9px] font-semibold ${TIER_PILL_STYLES[prio.tier]}`}
                              >
                                {prio.isP1ControlDriver ? "P1 · 控参" : prio.tier} #{prio.rank}
                                {prio.hiddenByPolicy || prio.tier === "P3" ? " · 隐藏" : ""}
                              </span>
                            ) : null}
                            <span className="truncate text-[12px] font-semibold text-[var(--ink-primary)]">
                              {widget?.title ?? slot.widgetId}
                            </span>
                            {widget ? (
                              <span
                                className={`rounded border px-1 py-0.2 text-[9px] font-medium ${PRIORITY_STYLES[widget.priority]}`}
                              >
                                {widget.priority}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                            <span className="break-all">{widget?.componentType ?? "unknown"}</span>
                            {catalog ? (
                              <span className="whitespace-nowrap font-sans text-[10px] text-[var(--ink-muted)]">
                                · {catalog.labelZh}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <span className="shrink-0 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                          {slot.colSpan}/12
                          {slot.rowSpan > 1 ? ` ×${slot.rowSpan}` : ""}
                        </span>
                      </div>

                      {widget ? (
                        <div className="my-auto w-full">
                          <WidgetSkeleton type={widget.componentType} />
                        </div>
                      ) : (
                        <div className="rounded border border-dashed border-[#fca5a5] bg-[#fef2f2] p-2 text-[11px] text-[#b91c1c]">
                          未在阶段 2 控件清单中找到：{slot.widgetId}
                        </div>
                      )}

                      {widget &&
                      (widget.readsState.length > 0 ||
                        widget.writesState.length > 0) ? (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-[var(--border-hairline)]/80 pt-2">
                          {widget.writesState.map((s) => (
                            <span
                              key={`w-${s}`}
                              className="inline-flex items-center gap-0.5 rounded bg-[#eef3ff] px-1.5 py-0.5 font-mono text-[9px] text-[var(--accent-cobalt)]"
                            >
                              写 {s}
                              <ArrowRight className="h-2.5 w-2.5" />
                            </span>
                          ))}
                          {widget.readsState.map((s) => (
                            <span
                              key={`r-${s}`}
                              className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--ink-secondary)]"
                            >
                              读 {s}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Responsive Rules Footer */}
          {blueprint.layoutPlan.responsiveRules.length > 0 ? (
            <div className="mt-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3.5 py-2.5">
              <div className="mb-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                Responsive Rules · 窄屏适配规则
              </div>
              <ul className="space-y-1 text-[12px] text-[var(--ink-secondary)]">
                {blueprint.layoutPlan.responsiveRules.map((rule, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent-cobalt)]" />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
