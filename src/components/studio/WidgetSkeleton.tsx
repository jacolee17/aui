"use client";

import {
  MapPin,
  AlertTriangle,
  CheckSquare,
  Calendar,
  ChevronDown,
  Image as ImageIcon,
} from "lucide-react";
import type { WidgetType } from "@/lib/catalog/components";

interface WidgetSkeletonProps {
  type: WidgetType;
}

/**
 * Schematic miniature blueprint renderings for all 25 standard GenUI widgets.
 */
export function WidgetSkeleton({ type }: WidgetSkeletonProps) {
  switch (type) {
    case "header_summary":
      return (
        <div className="flex flex-col gap-2 py-1">
          <div className="h-3.5 w-2/5 rounded bg-[#d9d6cc]" />
          <div className="h-2.5 w-3/4 rounded bg-[#e9e6dd]" />
          <div className="flex gap-1.5 pt-0.5">
            <span className="h-4 w-14 rounded-full bg-[#e6edfb]" />
            <span className="h-4 w-16 rounded-full bg-[#efede6]" />
            <span className="h-4 w-12 rounded-full bg-[#efede6]" />
          </div>
        </div>
      );

    case "tab_switcher":
      return (
        <div className="flex items-center gap-1.5 rounded-md bg-[#f2f0ea] p-1">
          <div className="h-6 w-20 rounded bg-white shadow-xs ring-1 ring-[#dedbd2]" />
          <div className="h-6 w-20 rounded bg-transparent ring-1 ring-transparent" />
          <div className="h-6 w-20 rounded bg-transparent" />
          <div className="ml-auto hidden h-2 w-12 rounded bg-[#e0ddd4] sm:block" />
        </div>
      );

    case "step_progress":
      return (
        <div className="flex items-center gap-2 py-1.5">
          {[1, 2, 3].map((step, i) => (
            <div key={step} className="flex flex-1 items-center gap-2">
              <div
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-medium ${
                  i === 0
                    ? "bg-[var(--accent-cobalt)] text-white"
                    : i === 1
                      ? "bg-[#e6edfb] text-[var(--accent-cobalt)] ring-1 ring-[var(--accent-cobalt)]"
                      : "bg-[#ebe8e0] text-[var(--ink-muted)]"
                }`}
              >
                {step}
              </div>
              <div className="h-2 flex-1 rounded bg-[#e6e3da]" />
            </div>
          ))}
        </div>
      );

    case "filter_bar":
      return (
        <div className="flex flex-wrap items-center gap-2 py-0.5">
          <div className="h-7 min-w-[120px] flex-1 rounded-md border border-[#e0ddd4] bg-[#faf9f6]" />
          <div className="h-7 w-20 rounded-md border border-[#e0ddd4] bg-white" />
          <div className="h-7 w-20 rounded-md border border-[#e0ddd4] bg-white" />
          <div className="h-7 w-14 rounded-md bg-[#e6edfb]" />
        </div>
      );

    case "parameter_slider":
      return (
        <div className="flex flex-col gap-3 py-1">
          {[68, 42].map((pct) => (
            <div key={pct} className="flex flex-col gap-1.5">
              <div className="flex justify-between">
                <span className="h-2 w-16 rounded bg-[#dedbd2]" />
                <span className="h-2 w-10 rounded bg-[#c9d7f5]" />
              </div>
              <div className="relative h-1.5 w-full rounded-full bg-[#e6e3da]">
                <div
                  className="h-full rounded-full bg-[var(--accent-cobalt)]/75"
                  style={{ width: `${pct}%` }}
                />
                <div
                  className="absolute -top-1 h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-[var(--accent-cobalt)] bg-white"
                  style={{ left: `${pct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      );

    case "segmented_toggle":
      return (
        <div className="flex items-center gap-2 py-1">
          <div className="grid w-full grid-cols-2 gap-1 rounded-md bg-[#f2f0ea] p-1">
            <div className="h-6 rounded bg-white shadow-xs ring-1 ring-[#dedbd2]" />
            <div className="h-6 rounded" />
          </div>
        </div>
      );

    case "form_group":
      return (
        <div className="grid grid-cols-2 gap-2.5 py-0.5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="flex flex-col gap-1">
              <div className="h-1.5 w-10 rounded bg-[#dedbd2]" />
              <div className="h-6 w-full rounded border border-[#e2dfd6] bg-[#faf9f6]" />
            </div>
          ))}
        </div>
      );

    case "action_bar":
      return (
        <div className="flex items-center justify-between gap-2 py-1">
          <div className="h-2 w-24 rounded bg-[#e5e2d9]" />
          <div className="flex gap-2">
            <div className="h-7 w-16 rounded-md border border-[#dedbd2] bg-white" />
            <div className="h-7 w-20 rounded-md bg-[var(--accent-cobalt)]/85" />
          </div>
        </div>
      );

    case "kpi_metric_row":
      return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {["1", "2", "3", "4"].map((k, idx) => (
            <div
              key={k}
              className="rounded-md border border-[#e8e5dc] bg-[#faf9f6] p-2"
            >
              <div className="h-1.5 w-10 rounded bg-[#dfdcd3]" />
              <div
                className={`mt-2 h-4 w-14 rounded ${
                  idx === 0 ? "bg-[#bfd4fe]" : "bg-[#d5d2c8]"
                }`}
              />
              <div className="mt-1.5 h-1.5 w-8 rounded bg-[#ccebd9]" />
            </div>
          ))}
        </div>
      );

    case "comparison_table":
      return (
        <div className="overflow-hidden rounded border border-[#e5e2d9]">
          <div className="grid grid-cols-4 gap-px bg-[#e5e2d9] text-[10px]">
            {[0, 1, 2, 3].map((c) => (
              <div
                key={`h-${c}`}
                className={`h-5 ${c === 2 ? "bg-[#eef3ff]" : "bg-[#f4f2ec]"}`}
              />
            ))}
            {[0, 1, 2].map((r) =>
              [0, 1, 2, 3].map((c) => (
                <div
                  key={`c-${r}-${c}`}
                  className={`flex h-6 items-center px-2 ${
                    c === 2 ? "bg-[#f7faff]" : "bg-white"
                  }`}
                >
                  <div
                    className={`h-1.5 rounded ${
                      c === 0
                        ? "w-10 bg-[#dad6cc]"
                        : c === 2
                          ? "w-8 bg-[#93b4fa]"
                          : "w-9 bg-[#e9e6dd]"
                    }`}
                  />
                </div>
              )),
            )}
          </div>
        </div>
      );

    case "item_card_grid":
      return (
        <div className="grid grid-cols-2 gap-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="flex flex-col gap-1.5 rounded border border-[#e5e2d9] bg-[#faf9f6] p-2"
            >
              <div className="h-6 rounded bg-[#e8e5dc]" />
              <div className="h-2 w-3/4 rounded bg-[#d7d4ca]" />
              <div className="h-1.5 w-1/2 rounded bg-[#e7e4db]" />
            </div>
          ))}
        </div>
      );

    case "timeline_schedule":
      return (
        <div className="flex flex-col gap-2.5 py-0.5 pl-1">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-start gap-2.5">
              <div className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--accent-cobalt)]/75 ring-4 ring-[#eef3ff]" />
              <div className="flex-1 rounded border border-[#e8e5dc] bg-[#faf9f6] px-2.5 py-1.5">
                <div className="flex justify-between">
                  <div className="h-2 w-2/5 rounded bg-[#d6d3c9]" />
                  <div className="h-2 w-10 rounded bg-[#e6e3da]" />
                </div>
                <div className="mt-1.5 h-1.5 w-3/5 rounded bg-[#e8e5dc]" />
              </div>
            </div>
          ))}
        </div>
      );

    case "key_value_details":
      return (
        <div className="flex flex-col divide-y divide-[#edeae2]">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between py-1.5">
              <div className="h-2 w-14 rounded bg-[#e3e0d7]" />
              <div className="h-2 w-20 rounded bg-[#cfccc2]" />
            </div>
          ))}
        </div>
      );

    case "markdown_brief":
      return (
        <div className="flex flex-col gap-2 py-1">
          <div className="h-2.5 w-1/3 rounded bg-[#d4d1c7]" />
          <div className="h-2 w-full rounded bg-[#ebe8e0]" />
          <div className="h-2 w-11/12 rounded bg-[#ebe8e0]" />
          <div className="h-2 w-4/5 rounded bg-[#ebe8e0]" />
        </div>
      );

    case "checklist_panel":
      return (
        <div className="flex flex-col gap-2 py-0.5">
          {[true, false, false].map((checked, i) => (
            <div key={i} className="flex items-center gap-2">
              <CheckSquare
                className={`h-3.5 w-3.5 shrink-0 ${
                  checked ? "text-[var(--status-ok)]" : "text-[#c8c4b8]"
                }`}
              />
              <div
                className={`h-2 flex-1 rounded ${
                  checked ? "bg-[#e3ece7]" : "bg-[#e8e5dc]"
                }`}
              />
            </div>
          ))}
        </div>
      );

    case "bar_line_chart":
      return (
        <svg
          viewBox="0 0 220 74"
          className="h-[74px] w-full"
          aria-hidden="true"
        >
          <line x1="12" y1="62" x2="210" y2="62" stroke="#dfdcd3" strokeWidth="1" />
          {[
            { x: 24, h: 28, fill: "#dbeafe" },
            { x: 54, h: 42, fill: "#93c5fd" },
            { x: 84, h: 35, fill: "#dbeafe" },
            { x: 114, h: 50, fill: "#1d4ed8" },
            { x: 144, h: 44, fill: "#93c5fd" },
            { x: 174, h: 32, fill: "#dbeafe" },
          ].map((bar) => (
            <rect
              key={bar.x}
              x={bar.x}
              y={62 - bar.h}
              width="18"
              height={bar.h}
              rx="2"
              fill={bar.fill}
            />
          ))}
          <polyline
            fill="none"
            stroke="#1e40af"
            strokeWidth="1.5"
            strokeDasharray="3 2"
            points="33,38 63,24 93,30 123,14 153,20 183,31"
          />
        </svg>
      );

    case "donut_breakdown_chart":
      return (
        <div className="flex items-center justify-center gap-4 py-1">
          <svg viewBox="0 0 72 72" className="h-[68px] w-[68px]" aria-hidden="true">
            <circle
              cx="36"
              cy="36"
              r="24"
              fill="none"
              stroke="#e8e5dc"
              strokeWidth="10"
            />
            <circle
              cx="36"
              cy="36"
              r="24"
              fill="none"
              stroke="#1d4ed8"
              strokeWidth="10"
              strokeDasharray="68 151"
              transform="rotate(-90 36 36)"
            />
            <circle
              cx="36"
              cy="36"
              r="24"
              fill="none"
              stroke="#93c5fd"
              strokeWidth="10"
              strokeDasharray="42 151"
              strokeDashoffset="-68"
              transform="rotate(-90 36 36)"
            />
            <circle
              cx="36"
              cy="36"
              r="24"
              fill="none"
              stroke="#34d399"
              strokeWidth="10"
              strokeDasharray="24 151"
              strokeDashoffset="-110"
              transform="rotate(-90 36 36)"
            />
          </svg>
          <div className="flex flex-col gap-1.5">
            {["#1d4ed8", "#93c5fd", "#34d399", "#e5e2d9"].map((color) => (
              <div key={color} className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-sm"
                  style={{ backgroundColor: color }}
                />
                <span className="h-1.5 w-12 rounded bg-[#e5e2d9]" />
              </div>
            ))}
          </div>
        </div>
      );

    case "map_route_placeholder":
      return (
        <div className="relative flex h-[92px] items-center justify-center overflow-hidden rounded-md border border-[#e0ddd4] bg-[#f4f6f2]">
          <svg
            viewBox="0 0 220 92"
            className="absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <path
              d="M15,72 C55,20 90,78 130,36 C160,12 185,48 205,28"
              fill="none"
              stroke="#1d4ed8"
              strokeWidth="2"
              strokeDasharray="5 4"
            />
            <circle cx="38" cy="54" r="4" fill="#1d4ed8" />
            <circle cx="112" cy="52" r="4" fill="#1d4ed8" />
            <circle cx="182" cy="36" r="5" fill="#047857" />
          </svg>
          <span className="relative inline-flex items-center gap-1 rounded-full border border-[#d6d9d2] bg-white/90 px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
            <MapPin className="h-3 w-3 text-[var(--accent-cobalt)]" />
            2D 交互地图
          </span>
        </div>
      );

    case "calendar_agenda":
      return (
        <div className="grid grid-cols-5 gap-1.5 py-0.5">
          {[0, 1, 2, 3, 4].map((d) => (
            <div key={d} className="flex flex-col gap-1">
              <div className="h-2 w-full rounded bg-[#e6e3da]" />
              <div
                className={`h-6 rounded ${
                  d === 1 ? "bg-[#fee2e2] ring-1 ring-[#f87171]/60" : "bg-[#eef3ff]"
                }`}
              />
              <div
                className={`h-5 rounded ${
                  d === 3 ? "bg-[#fef3c7] ring-1 ring-[#f59e0b]/50" : "bg-[#f2f0ea]"
                }`}
              />
              <div className="h-4 rounded bg-[#f7f5f0]" />
            </div>
          ))}
        </div>
      );

    case "alert_callout":
      return (
        <div className="flex items-center gap-2 rounded-md border border-[#fcd34d] bg-[#fffbeb] px-2.5 py-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--status-warn)]" />
          <div className="flex flex-1 flex-col gap-1">
            <div className="h-2 w-2/5 rounded bg-[#e6b35a]/70" />
            <div className="h-1.5 w-4/5 rounded bg-[#f1d39a]" />
          </div>
        </div>
      );

    case "stepper_toggle_group":
      return (
        <div className="flex flex-col gap-2 py-0.5">
          <div className="flex items-center justify-between rounded border border-[#e5e2d9] bg-[#faf9f6] px-2 py-1.5">
            <div className="h-2 w-14 rounded bg-[#d7d4ca]" />
            <div className="flex items-center gap-1 rounded-md border border-[#dcd9cf] bg-white px-1 py-0.5">
              <span className="h-3.5 w-4 rounded bg-[#efede6]" />
              <span className="h-2 w-5 rounded bg-[#93b4fa]" />
              <span className="h-3.5 w-4 rounded bg-[#efede6]" />
            </div>
          </div>
          <div className="flex items-center justify-between rounded border border-[#e5e2d9] bg-[#faf9f6] px-2 py-1.5">
            <div className="h-2 w-20 rounded bg-[#dedbd2]" />
            <div className="flex h-4 w-7 items-center justify-end rounded-full bg-[var(--accent-cobalt)]/80 p-0.5">
              <span className="h-3 w-3 rounded-full bg-white" />
            </div>
          </div>
        </div>
      );

    case "date_time_picker":
      return (
        <div className="flex flex-col gap-2 py-0.5">
          <div className="flex gap-1.5">
            <span className="h-5 w-12 rounded-full bg-[#e6edfb]" />
            <span className="h-5 w-12 rounded-full bg-[#efede6]" />
            <span className="h-5 w-14 rounded-full bg-[#efede6]" />
          </div>
          <div className="flex items-center justify-between rounded border border-[#e0ddd4] bg-[#faf9f6] px-2 py-1.5">
            <div className="flex items-center gap-1.5">
              <Calendar className="h-3 w-3 text-[var(--accent-cobalt)]" />
              <span className="h-2 w-20 rounded bg-[#d6d3c9]" />
            </div>
            <span className="h-2 w-10 rounded bg-[#bfd4fe]" />
          </div>
          <div className="flex gap-1.5">
            {[0, 1, 2, 3].map((idx) => (
              <span
                key={idx}
                className={`h-4 flex-1 rounded ${
                  idx === 1 ? "bg-[#dbeafe] ring-1 ring-[#93c5fd]" : "bg-[#f2f0ea]"
                }`}
              />
            ))}
          </div>
        </div>
      );

    case "disclosure_sheet":
      return (
        <div className="flex flex-col gap-1.5 py-0.5">
          {[true, false].map((open, idx) => (
            <div
              key={idx}
              className="rounded border border-[#e5e2d9] bg-[#faf9f6] px-2 py-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="h-2 w-2/5 rounded bg-[#d5d2c8]" />
                <ChevronDown
                  className={`h-3 w-3 text-[#9a968b] ${open ? "rotate-180" : ""}`}
                />
              </div>
              {open ? (
                <div className="mt-1.5 space-y-1 border-t border-[#ece9e0] pt-1.5">
                  <div className="h-1.5 w-4/5 rounded bg-[#e5e2d9]" />
                  <div className="h-1.5 w-3/5 rounded bg-[#ece9e0]" />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      );

    case "media_gallery":
      return (
        <div className="grid grid-cols-2 gap-2 py-0.5">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="flex flex-col gap-1.5 rounded-md border border-[#e5e2d9] bg-[#faf9f6] p-1.5"
            >
              <div className="flex h-12 items-center justify-center rounded bg-[#eceae2]">
                <ImageIcon className="h-4 w-4 text-[#a8a498]" />
              </div>
              <div className="h-2 w-3/4 rounded bg-[#d7d4ca]" />
              <div className="h-1.5 w-1/2 rounded bg-[#e7e4db]" />
            </div>
          ))}
        </div>
      );

    case "gauge_activity_ring":
      return (
        <div className="flex items-center justify-center gap-4 py-1">
          <svg viewBox="0 0 76 76" className="h-[68px] w-[68px]" aria-hidden="true">
            <circle cx="38" cy="38" r="28" fill="none" stroke="#ebe8e0" strokeWidth="6" />
            <circle
              cx="38"
              cy="38"
              r="28"
              fill="none"
              stroke="#1d4ed8"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray="132 176"
              transform="rotate(-90 38 38)"
            />
            <circle cx="38" cy="38" r="20" fill="none" stroke="#ebe8e0" strokeWidth="6" />
            <circle
              cx="38"
              cy="38"
              r="20"
              fill="none"
              stroke="#10b981"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray="88 126"
              transform="rotate(-90 38 38)"
            />
            <circle cx="38" cy="38" r="12" fill="none" stroke="#ebe8e0" strokeWidth="5.5" />
            <circle
              cx="38"
              cy="38"
              r="12"
              fill="none"
              stroke="#f59e0b"
              strokeWidth="5.5"
              strokeLinecap="round"
              strokeDasharray="46 75"
              transform="rotate(-90 38 38)"
            />
          </svg>
          <div className="flex flex-col gap-1.5">
            {["#1d4ed8", "#10b981", "#f59e0b"].map((color) => (
              <div key={color} className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className="h-1.5 w-14 rounded bg-[#e5e2d9]" />
              </div>
            ))}
          </div>
        </div>
      );
  }
}
