"use client";

import { X, Blocks } from "lucide-react";
import {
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

export function CatalogDrawer({ open, onClose }: CatalogDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="标准组件目录"
    >
      <div
        className="flex-1"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="flex h-full w-full max-w-[540px] flex-col border-l border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]">
              <Blocks className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--ink-primary)]">
                标准组件目录（{WIDGET_CATALOG.length}）
              </h2>
              <p className="text-[11.5px] text-[var(--ink-muted)]">
                阶段 2 白名单控件库 · 已映射 Phase 2 shadcn/ui 原语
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

        <div className="flex-1 overflow-y-auto p-5">
          <div className="space-y-6">
            {CATEGORY_ORDER.map((category) => {
              const meta = WIDGET_CATEGORY_META[category];
              const items = WIDGET_CATALOG.filter((w) => w.category === category);
              return (
                <section key={category}>
                  <div className="mb-2.5 flex items-baseline justify-between border-b border-[var(--border-hairline)] pb-1.5">
                    <h3 className="text-[13px] font-semibold text-[var(--ink-primary)]">
                      {meta.labelZh}（{items.length}）
                    </h3>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {meta.description}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {items.map((item) => (
                      <div
                        key={item.type}
                        className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                                {item.labelZh}
                              </span>
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent-cobalt)] border border-[var(--border-hairline)]">
                                {item.type}
                              </span>
                            </div>
                          </div>
                          <span className="shrink-0 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                            {item.defaultSizeHint}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                          {item.description}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="text-[10.5px] text-[var(--ink-muted)]">
                            Phase 2 原语:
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
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
