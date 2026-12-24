"use client";

import { useEffect, useState } from "react";
import { X, Blocks, Layers, Sparkles, Compass } from "lucide-react";
import {
  APPLE_HIG_CATEGORY_LABELS,
  APPLE_HIG_GAP_CANDIDATES,
  WIDGET_CATALOG,
  WIDGET_CATEGORY_META,
  type WidgetCategory,
} from "@/lib/catalog/components";

interface CatalogDrawerProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORY_ORDER: WidgetCategory[] = [
  "structure",
  "control",
  "display",
  "visualization",
];

type DrawerView = "catalog" | "hig_gaps";

export function CatalogDrawer({ open, onClose }: CatalogDrawerProps) {
  const [view, setView] = useState<DrawerView>("catalog");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const glassControlCount = WIDGET_CATALOG.filter(
    (w) => w.liquidGlassLayer === "navigation_control",
  ).length;
  const contentSurfaceCount = WIDGET_CATALOG.length - glassControlCount;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="标准组件目录与 Apple HIG 对标"
    >
      <div
        className="flex-1"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="flex h-full w-full max-w-[580px] flex-col border-l border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]">
              <Blocks className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--ink-primary)]">
                标准组件目录（{WIDGET_CATALOG.length}）· Apple HIG 对标
              </h2>
              <p className="text-[11.5px] text-[var(--ink-muted)]">
                对齐 Apple HIG (iOS 26/27 Liquid Glass) 与 shadcn/ui 双轨原语
              </p>
            </div>
          </div>
          <button
            id="close-catalog-drawer-btn"
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink-primary)]"
            aria-label="关闭组件目录"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Apple HIG summary strip + view switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-5 py-2.5">
          <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-white p-0.5 text-[11.5px]">
            <button
              id="catalog-tab-all"
              type="button"
              onClick={() => setView("catalog")}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                view === "catalog"
                  ? "bg-[var(--ink-primary)] text-white"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              已落位组件（{WIDGET_CATALOG.length}）
            </button>
            <button
              id="catalog-tab-hig-gaps"
              type="button"
              onClick={() => setView("hig_gaps")}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                view === "hig_gaps"
                  ? "bg-[var(--ink-primary)] text-white"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              HIG 补齐清单（{APPLE_HIG_GAP_CANDIDATES.filter((g) => g.status === "implemented").length}/{APPLE_HIG_GAP_CANDIDATES.length} ✓）
            </button>
          </div>

          <div className="flex items-center gap-2 text-[10.5px] text-[var(--ink-muted)]">
            <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 font-medium text-sky-700">
              <Sparkles className="h-3 w-3" />
              Glass 控制层 {glassControlCount}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-white px-2 py-0.5 text-[var(--ink-secondary)]">
              <Layers className="h-3 w-3" />
              内容层 {contentSurfaceCount}
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {view === "catalog" ? (
            <div className="space-y-6">
              <div className="rounded-lg border border-sky-200/80 bg-sky-50/55 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                <div className="flex items-center gap-1.5 font-semibold text-sky-900">
                  <Compass className="h-3.5 w-3.5 text-sky-600" />
                  Apple HIG (iOS 26/27 Liquid Glass) 分层准则
                </div>
                <p className="mt-1">
                  <strong>悬浮控制/导航层</strong>（Tab Bar、Toolbar、Segmented Control、Stepper/Toggle、Date Picker、Sheet/Disclosure、地图悬浮控件）适用半透明 Liquid Glass；
                  <strong>内容层</strong>（表格、卡片、图表、进度环、媒体画廊、2D 地图画布、简报）严格保持清晰不透明底面，避免视觉噪点。
                </p>
              </div>

              {CATEGORY_ORDER.map((category) => {
                const meta = WIDGET_CATEGORY_META[category];
                const items = WIDGET_CATALOG.filter((w) => w.category === category);
                return (
                  <section key={category}>
                    <div className="mb-2.5 flex items-baseline justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5">
                      <h3 className="text-[13px] font-semibold text-[var(--ink-primary)]">
                        {meta.labelZh}（{items.length}）
                      </h3>
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        {meta.description}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {items.map((item) => {
                        const isGlass = item.liquidGlassLayer === "navigation_control";
                        return (
                          <div
                            key={item.type}
                            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                                  {item.labelZh}
                                </span>
                                <span className="rounded border border-[var(--border-hairline)] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent-cobalt)]">
                                  {item.type}
                                </span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                    isGlass
                                      ? "border border-sky-200 bg-sky-50 text-sky-700"
                                      : "border border-[var(--border-hairline)] bg-white text-[var(--ink-muted)]"
                                  }`}
                                >
                                  {isGlass ? "Liquid Glass 控制层" : "内容层"}
                                </span>
                              </div>
                              <span className="shrink-0 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                                {item.defaultSizeHint}
                              </span>
                            </div>

                            <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                              {item.description}
                            </p>

                            {/* Apple HIG alignment row */}
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <span className="text-[10.5px] font-medium text-[#111827]">
                                Apple HIG ({APPLE_HIG_CATEGORY_LABELS[item.appleHigCategory]}):
                              </span>
                              {item.appleHigComponents.map((hig) => (
                                <span
                                  key={hig}
                                  className="rounded border border-[#cbd5e1] bg-[#f8fafc] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#0f172a]"
                                >
                                  {hig}
                                </span>
                              ))}
                            </div>

                            <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                              HIG 约束：{item.higDesignNote}
                            </p>

                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <span className="text-[10.5px] text-[var(--ink-muted)]">
                                Web 原语:
                              </span>
                              {item.shadcnPrimitives.map((prim) => (
                                <span
                                  key={prim}
                                  className="rounded border border-[var(--border-hairline)] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]"
                                >
                                  {prim}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-lg border border-emerald-200/90 bg-emerald-50/75 px-3.5 py-2.5 text-[12px] leading-relaxed text-emerald-950">
                全部 5 类 Apple HIG 缺口候选组件均已完整落位至 AUI 标准 25 控件库（覆盖桌面 / iPhone 18 Pro / Meta Ray-Ban Display 渲染、线框骨架、左轨动态 JS 联动及硬件偏好路由）。
              </div>
              {APPLE_HIG_GAP_CANDIDATES.map((gap) => (
                <div
                  key={gap.proposedType}
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          gap.priority === "P0"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {gap.priority}
                      </span>
                      <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                        {gap.labelZh}
                      </span>
                      <span className="rounded border border-[var(--border-hairline)] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent-cobalt)]">
                        {gap.proposedType}
                      </span>
                      {gap.status === "implemented" ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          已落位 ✓
                        </span>
                      ) : (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                          规划中
                        </span>
                      )}
                    </div>
                    <span className="text-[10.5px] text-[var(--ink-muted)]">
                      {APPLE_HIG_CATEGORY_LABELS[gap.appleHigCategory]}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10.5px] font-medium text-[#111827]">
                      Apple HIG:
                    </span>
                    {gap.appleHigComponents.map((c) => (
                      <span
                        key={c}
                        className="rounded border border-[#cbd5e1] bg-[#f8fafc] px-1.5 py-0.5 font-mono text-[10px] text-[#0f172a]"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                  <p className="mt-2 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                    {gap.rationale}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
