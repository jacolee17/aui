"use client";

import { useMemo, useState } from "react";
import { ArrowUpDown, Check, ChevronDown, ChevronUp, RotateCcw } from "lucide-react";
import {
  analyzeCardComparison,
  analyzeComparisonTable,
  computeRangeBarGeometry,
  computeScalarBarPct,
  getTempRangeGradient,
  sortComparisonTableRows,
  type ComparableDomain,
  type MatrixVsRowAnalysis,
  type ParsedRangeValue,
  type ParsedScalarValue,
} from "@/lib/runtime/comparison-visuals";
import {
  matchesFocusedEntityInCollection,
  type ReactiveWidgetMeta,
} from "@/lib/runtime/reactive-bridge";

function shortEntityLabel(name: string, maxChars = 7): string {
  const clean = name.replace(/[（(][^）)]+[）)]/g, "").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars)}…`;
}

function getBarColorForDomain(
  domain: ComparableDomain,
  isBest: boolean,
  accent: string,
  isDarkSurface: boolean,
): string {
  if (domain === "rain") {
    return isBest ? "#10b981" : "#38bdf8";
  }
  if (domain === "humidity") {
    return "#38bdf8";
  }
  if (domain === "rating") {
    return isBest ? "#f59e0b" : isDarkSurface ? "rgba(251,191,36,0.55)" : "#fbbf24";
  }
  if (domain === "price") {
    return isBest ? "#10b981" : accent;
  }
  if (isBest) return "#10b981";
  return accent;
}

function getTrackBg(isDarkSurface: boolean): string {
  return isDarkSurface ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.08)";
}

function formatRangeEndpoint(
  value: number,
  unit: string,
  domain: ComparableDomain,
): string {
  if (domain === "price") return `${unit}${value}`;
  if (domain === "temperature") return `${value}°`;
  return `${value}${unit}`;
}

interface AppleComparisonTableProps {
  widgetId: string;
  columns: string[];
  rows: Array<{ dimension: string; values: string[] }>;
  highlightCol: number;
  accent: string;
  accentSoft: string;
  isDarkSurface: boolean;
  isCompactViewport: boolean;
  focusedEntityName?: string | null;
  onToggleFocus: (entityName: string, widgetId: string) => void;
  reactiveMeta: ReactiveWidgetMeta | null;
  renderReactiveMetaStrip: (meta: ReactiveWidgetMeta | null) => React.ReactNode;
  clearFilterKeys: (keys: string[]) => void;
}

export function AppleComparisonTable({
  widgetId,
  columns,
  rows,
  highlightCol,
  accent,
  accentSoft,
  isDarkSurface,
  isCompactViewport,
  focusedEntityName,
  onToggleFocus,
  reactiveMeta,
  renderReactiveMetaStrip,
  clearFilterKeys,
}: AppleComparisonTableProps) {
  const [sortState, setSortState] = useState<{
    colIdx: number;
    direction: "asc" | "desc";
  } | null>(null);

  const activeSort =
    sortState && sortState.colIdx < columns.length ? sortState : null;

  const sortedRows = useMemo(() => {
    if (!activeSort) return rows;
    return sortComparisonTableRows(
      rows,
      columns,
      activeSort.colIdx,
      activeSort.direction,
    );
  }, [rows, columns, activeSort]);

  const analysis = useMemo(
    () => analyzeComparisonTable(columns, sortedRows),
    [columns, sortedRows],
  );

  const cycleColumnSort = (colIdx: number) => {
    const colMeta = colIdx > 0 ? analysis.columns[colIdx - 1] : null;
    const defaultDir: "asc" | "desc" =
      colMeta && colMeta.higherIsBetter === true
        ? "desc"
        : colMeta &&
            (colMeta.kind === "scalar" || colMeta.kind === "range") &&
            colMeta.higherIsBetter === null
          ? "desc"
          : "asc";
    const reverseDir: "asc" | "desc" = defaultDir === "desc" ? "asc" : "desc";

    setSortState((prev) => {
      if (!prev || prev.colIdx !== colIdx) {
        return { colIdx, direction: defaultDir };
      }
      if (prev.direction === defaultDir) {
        return { colIdx, direction: reverseDir };
      }
      return null;
    });
  };

  if (rows.length === 0 && reactiveMeta?.emptyByFilter) {
    return (
      <div className="flex flex-col">
        {renderReactiveMetaStrip(reactiveMeta)}
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-canvas)] px-3 py-4 text-[12px] text-[var(--ink-secondary)]"
        >
          <span>当前筛选条件下暂无匹配项</span>
          <button
            type="button"
            onClick={() => clearFilterKeys(reactiveMeta.filterStateKeys)}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-white"
            style={{ backgroundColor: accent }}
          >
            <RotateCcw className="h-3 w-3" />
            清除筛选 · 显示全部
          </button>
        </div>
      </div>
    );
  }

  // ── Mode 1: A vs B Side-by-Side Split Matrix (for 3-col Dimension×EntityA×EntityB OR 2-row table on compact viewports)
  const shouldRenderSideBySideMatrix =
    (analysis.layoutMode === "matrix_vs" &&
      Boolean(analysis.entityNames) &&
      Boolean(analysis.matrixRows)) ||
    (isCompactViewport && analysis.canTransposeTwoRowVs && sortedRows.length === 2);

  if (shouldRenderSideBySideMatrix) {
    let entityPair: [string, string];
    let matrixRows: MatrixVsRowAnalysis[];

    if (analysis.layoutMode === "matrix_vs" && analysis.entityNames && analysis.matrixRows) {
      entityPair = analysis.entityNames;
      matrixRows = analysis.matrixRows;
    } else {
      // Transpose 2-row entity table into Side-by-Side A vs B matrix for compact screens
      const rowA = sortedRows[0];
      const rowB = sortedRows[1];
      const transposedCols = ["维度", rowA.dimension, rowB.dimension];
      const transposedRows = columns.slice(1).map((colHeader, cIdx) => ({
        dimension: colHeader,
        values: [rowA.values[cIdx] ?? "", rowB.values[cIdx] ?? ""],
      }));
      const transposed = analyzeComparisonTable(transposedCols, transposedRows);
      entityPair = [rowA.dimension, rowB.dimension];
      matrixRows = transposed.matrixRows ?? [];
    }

    const peerNames = entityPair;
    return (
      <div className="flex flex-col gap-2" data-comparison-mode="side_by_side_matrix">
        {renderReactiveMetaStrip(reactiveMeta)}
        {/* Sticky A vs B Split Header */}
        <div className="grid grid-cols-2 gap-2">
          {entityPair.map((name, eIdx) => {
            const isFocused = matchesFocusedEntityInCollection(
              focusedEntityName,
              name,
              [name],
              peerNames,
            );
            const isRecommended =
              analysis.layoutMode === "matrix_vs" && highlightCol === eIdx + 1;
            return (
              <button
                key={`${name}-${eIdx}`}
                type="button"
                id={`live-table-vs-col-${widgetId}-${eIdx}`}
                aria-pressed={isFocused}
                data-focused-entity={isFocused ? "true" : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFocus(name, widgetId);
                }}
                className="flex items-center justify-between gap-1.5 rounded-xl border px-3 py-2 text-left transition-all"
                style={{
                  borderColor: isFocused
                    ? accent
                    : isRecommended
                      ? `${accent}66`
                      : "var(--border-hairline)",
                  backgroundColor: isFocused
                    ? isDarkSurface
                      ? accentSoft
                      : `${accentSoft}99`
                    : isDarkSurface
                      ? "rgba(255,255,255,0.04)"
                      : "var(--surface-canvas)",
                  boxShadow: isFocused ? `0 0 0 1.5px ${accent}` : undefined,
                }}
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                  {isFocused ? (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: accent }}
                    />
                  ) : null}
                  <span className="truncate">{name}</span>
                </span>
                {isRecommended ? (
                  <span
                    className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
                    style={{ backgroundColor: accentSoft, color: accent }}
                  >
                    优选
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Dimension-Aligned Rows */}
        <div
          className={`divide-y divide-[var(--border-hairline)] overflow-hidden rounded-xl border border-[var(--border-hairline)] ${
            isDarkSurface ? "bg-white/[0.03]" : "bg-white"
          }`}
        >
          {matrixRows.map((mRow) => {
            const [cellA, cellB] = mRow.cells;
            return (
              <div
                key={`${mRow.dimension}-${mRow.rowIndex}`}
                className="px-3 py-2.5"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                    {mRow.dimension}
                  </span>
                  {mRow.deltaSummary ? (
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums"
                      style={{
                        backgroundColor: isDarkSurface
                          ? "rgba(255,255,255,0.08)"
                          : accentSoft,
                        color: isDarkSurface ? "#e2e8f0" : accent,
                      }}
                    >
                      {mRow.deltaSummary}
                    </span>
                  ) : null}
                </div>

                {mRow.kind === "range" ? (
                  <div className="flex flex-col gap-1.5">
                    {([cellA, cellB] as ParsedRangeValue[]).map((rc, eIdx) => {
                      const { startPct, widthPct } = computeRangeBarGeometry(
                        rc.min,
                        rc.max,
                        mRow.globalMin,
                        mRow.globalMax,
                      );
                      const barBg =
                        mRow.domain === "temperature"
                          ? getTempRangeGradient(rc.min, rc.max)
                          : accent;
                      return (
                        <div
                          key={`${mRow.rowIndex}-r-${eIdx}`}
                          className="grid grid-cols-[56px_34px_1fr_40px] items-center gap-1.5 text-[11px]"
                        >
                          <span className="truncate font-medium text-[var(--ink-secondary)]">
                            {shortEntityLabel(entityPair[eIdx], 5)}
                          </span>
                          <span className="text-right font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {formatRangeEndpoint(rc.min, rc.unit, rc.domain)}
                          </span>
                          <div
                            className="relative h-2 w-full overflow-hidden rounded-full"
                            style={{ backgroundColor: getTrackBg(isDarkSurface) }}
                          >
                            <div
                              className="absolute top-0 bottom-0 rounded-full"
                              style={{
                                left: `${startPct}%`,
                                width: `${widthPct}%`,
                                background: barBg,
                              }}
                            />
                          </div>
                          <span className="text-right font-mono text-[11px] font-semibold text-[var(--ink-primary)] tabular-nums">
                            {formatRangeEndpoint(rc.max, rc.unit, rc.domain)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : mRow.kind === "scalar" ? (
                  <div className="flex flex-col gap-1.5">
                    {([cellA, cellB] as ParsedScalarValue[]).map((sc, eIdx) => {
                      const pct = computeScalarBarPct(
                        sc.value,
                        mRow.globalMin,
                        mRow.globalMax,
                        mRow.domain,
                      );
                      const isWinner = mRow.winnerIdx === eIdx;
                      const barColor = getBarColorForDomain(
                        mRow.domain,
                        isWinner,
                        accent,
                        isDarkSurface,
                      );
                      return (
                        <div
                          key={`${mRow.rowIndex}-s-${eIdx}`}
                          className="grid grid-cols-[56px_1fr_auto] items-center gap-2 text-[11px]"
                        >
                          <span className="truncate font-medium text-[var(--ink-secondary)]">
                            {shortEntityLabel(entityPair[eIdx], 5)}
                          </span>
                          <div
                            className="h-1.5 w-full overflow-hidden rounded-full"
                            style={{ backgroundColor: getTrackBg(isDarkSurface) }}
                          >
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: barColor,
                              }}
                            />
                          </div>
                          <span
                            className={`inline-flex min-w-[54px] items-center justify-end gap-0.5 font-mono text-[11.5px] tabular-nums ${
                              isWinner
                                ? "font-semibold text-emerald-500"
                                : "font-medium text-[var(--ink-primary)]"
                            }`}
                          >
                            <span>{sc.raw}</span>
                            {isWinner ? <Check className="h-3 w-3 shrink-0" /> : null}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 text-[12px] leading-snug text-[var(--ink-primary)]">
                    <div className="min-w-0 break-words">{cellA.raw || "—"}</div>
                    <div className="min-w-0 border-l border-[var(--border-hairline)] pl-3 break-words">
                      {cellB.raw || "—"}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── Mode 2: Compact Viewport (Smartphone / Optical HUD) with ≥3 Entity Rows -> Apple Aligned Metric Rows
  if (isCompactViewport && sortedRows.length >= 3) {
    const peerTitles = sortedRows.map((r) => r.dimension);
    const numericCols = analysis.columns.filter(
      (c) => c.kind === "scalar" || c.kind === "range",
    );
    const primaryMetricCol = numericCols[0] ?? null;
    const secondaryMetricCol = numericCols[1] ?? null;
    const textCols = analysis.columns.filter((c) => c.kind === "text");

    return (
      <div className="flex flex-col gap-2" data-comparison-mode="compact_aligned_rows">
        {renderReactiveMetaStrip(reactiveMeta)}
        {numericCols.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-[var(--ink-muted)]">排序:</span>
            {numericCols.slice(0, 3).map((col) => {
              const isSorted = activeSort?.colIdx === col.colIndex;
              return (
                <button
                  key={`compact-sort-${col.colIndex}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    cycleColumnSort(col.colIndex);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors"
                  style={{
                    borderColor: isSorted ? accent : "var(--border-hairline)",
                    backgroundColor: isSorted
                      ? accentSoft
                      : isDarkSurface
                        ? "rgba(255,255,255,0.05)"
                        : "var(--surface-canvas)",
                    color: isSorted ? accent : "var(--ink-secondary)",
                  }}
                >
                  <span>{col.header}</span>
                  {isSorted ? (
                    activeSort.direction === "asc" ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )
                  ) : (
                    <ArrowUpDown className="h-2.5 w-2.5 opacity-60" />
                  )}
                </button>
              );
            })}
          </div>
        ) : null}

        <div
          className={`divide-y divide-[var(--border-hairline)] overflow-hidden rounded-xl border border-[var(--border-hairline)] ${
            isDarkSurface ? "bg-white/[0.03]" : "bg-white"
          }`}
        >
          {sortedRows.map((row, rIdx) => {
            const isRowFocused = matchesFocusedEntityInCollection(
              focusedEntityName,
              row.dimension,
              [row.dimension, ...row.values],
              peerTitles,
            );
            const pCell = primaryMetricCol
              ? primaryMetricCol.cells[rIdx]
              : undefined;
            const sCell = secondaryMetricCol
              ? secondaryMetricCol.cells[rIdx]
              : undefined;
            const pIsBest =
              primaryMetricCol &&
              primaryMetricCol.bestValue !== null &&
              pCell &&
              (pCell.kind === "scalar" || pCell.kind === "range") &&
              Math.abs(pCell.sortValue - primaryMetricCol.bestValue) < 1e-6;
            const secondaryLine = textCols
              .map((tc) => row.values[tc.colIndex - 1]?.trim())
              .filter(Boolean)
              .slice(0, 2)
              .join(" · ");

            return (
              <div
                key={`${row.dimension}-${rIdx}`}
                id={`live-table-row-${widgetId}-${rIdx}`}
                role="button"
                tabIndex={0}
                aria-pressed={isRowFocused}
                data-focused-entity={isRowFocused ? "true" : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFocus(row.dimension, widgetId);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleFocus(row.dimension, widgetId);
                  }
                }}
                className="cursor-pointer px-3 py-2.5 transition-colors"
                style={
                  isRowFocused
                    ? {
                        backgroundColor: isDarkSurface
                          ? accentSoft
                          : `${accentSoft}99`,
                        boxShadow: `inset 3px 0 0 0 ${accent}`,
                      }
                    : undefined
                }
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {isRowFocused ? (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: accent }}
                        />
                      ) : null}
                      <span className="truncate">{row.dimension}</span>
                    </div>
                    {secondaryLine ? (
                      <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--ink-muted)]">
                        {secondaryLine}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end text-right font-mono tabular-nums">
                    {pCell ? (
                      <span
                        className={`inline-flex items-center gap-1 text-[13px] font-semibold ${
                          pIsBest
                            ? "text-emerald-500"
                            : "text-[var(--ink-primary)]"
                        }`}
                      >
                        {pCell.raw}
                        {pIsBest ? <Check className="h-3 w-3 shrink-0" /> : null}
                      </span>
                    ) : null}
                    {sCell && sCell.raw ? (
                      <span className="mt-0.5 text-[10.5px] text-[var(--ink-muted)]">
                        {secondaryMetricCol?.header}: {sCell.raw}
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Unified-scale visual bar for primary metric */}
                {primaryMetricCol && pCell && pCell.kind === "range" ? (
                  (() => {
                    const { startPct, widthPct } = computeRangeBarGeometry(
                      pCell.min,
                      pCell.max,
                      primaryMetricCol.globalMin,
                      primaryMetricCol.globalMax,
                    );
                    return (
                      <div
                        className="relative mt-2 h-1.5 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: getTrackBg(isDarkSurface) }}
                      >
                        <div
                          className="absolute top-0 bottom-0 rounded-full"
                          style={{
                            left: `${startPct}%`,
                            width: `${widthPct}%`,
                            background:
                              primaryMetricCol.domain === "temperature"
                                ? getTempRangeGradient(pCell.min, pCell.max)
                                : accent,
                          }}
                        />
                      </div>
                    );
                  })()
                ) : primaryMetricCol && pCell && pCell.kind === "scalar" ? (
                  <div
                    className="mt-2 h-1 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: getTrackBg(isDarkSurface) }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${computeScalarBarPct(
                          pCell.value,
                          primaryMetricCol.globalMin,
                          primaryMetricCol.globalMax,
                          primaryMetricCol.domain,
                        )}%`,
                        backgroundColor: getBarColorForDomain(
                          primaryMetricCol.domain,
                          Boolean(pIsBest),
                          accent,
                          isDarkSurface,
                        ),
                      }}
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── Mode 3: Apple HIG Desktop / Spatial MR Multicolumn Table
  // Features: Click-to-sort column headers, right-aligned tabular-nums, subtle zebra rows,
  // unified-scale range bars, inline proportional bars, best-in-class indicator, exact-first single focus.
  const peerTitles = sortedRows.map((r) => r.dimension);

  return (
    <div className="flex flex-col" data-comparison-mode="hig_table">
      {renderReactiveMetaStrip(reactiveMeta)}
      <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)]">
        <table className="w-full border-collapse text-left text-[11.5px]">
          <thead>
            <tr
              className={
                isDarkSurface ? "bg-white/[0.06]" : "bg-[var(--surface-muted)]/85"
              }
            >
              {columns.map((col, idx) => {
                const colMeta = idx > 0 ? analysis.columns[idx - 1] : null;
                const isRight = colMeta?.align === "right";
                const isSorted = activeSort?.colIdx === idx;
                const ariaSort = isSorted
                  ? activeSort.direction === "asc"
                    ? "ascending"
                    : "descending"
                  : "none";
                return (
                  <th
                    key={`${col}-${idx}`}
                    aria-sort={ariaSort}
                    className={`whitespace-nowrap border-b border-[var(--border-hairline)] px-2.5 py-2 font-semibold text-[var(--ink-secondary)] ${
                      isRight ? "text-right" : "text-left"
                    }`}
                    style={
                      idx === highlightCol
                        ? { backgroundColor: accentSoft, color: accent }
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      id={`live-table-sort-${widgetId}-${idx}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        cycleColumnSort(idx);
                      }}
                      title={`点击按「${col}」排序`}
                      className={`group inline-flex items-center gap-1 transition-colors hover:text-[var(--ink-primary)] ${
                        isRight ? "flex-row-reverse" : ""
                      }`}
                      style={isSorted ? { color: accent } : undefined}
                    >
                      <span>{col}</span>
                      {isSorted ? (
                        activeSort.direction === "asc" ? (
                          <ChevronUp className="h-3 w-3 shrink-0" />
                        ) : (
                          <ChevronDown className="h-3 w-3 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown className="h-2.5 w-2.5 shrink-0 opacity-35 transition-opacity group-hover:opacity-80" />
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {sortedRows.map((row, rIdx) => {
              const isRowFocused = matchesFocusedEntityInCollection(
                focusedEntityName,
                row.dimension,
                [row.dimension, ...row.values],
                peerTitles,
              );
              const isZebra = rIdx % 2 === 1;
              return (
                <tr
                  key={`${row.dimension}-${rIdx}`}
                  id={`live-table-row-${widgetId}-${rIdx}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isRowFocused}
                  data-focused-entity={isRowFocused ? "true" : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFocus(row.dimension, widgetId);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      onToggleFocus(row.dimension, widgetId);
                    }
                  }}
                  className={`cursor-pointer transition-colors ${
                    isRowFocused
                      ? ""
                      : isDarkSurface
                        ? isZebra
                          ? "bg-white/[0.025] hover:bg-white/[0.06]"
                          : "bg-transparent hover:bg-white/[0.05]"
                        : isZebra
                          ? "bg-[var(--surface-canvas)]/55 hover:bg-[var(--surface-canvas)]"
                          : "bg-white hover:bg-[var(--surface-canvas)]"
                  }`}
                  style={
                    isRowFocused
                      ? {
                          backgroundColor: isDarkSurface
                            ? accentSoft
                            : `${accentSoft}b3`,
                          boxShadow: `inset 3px 0 0 0 ${accent}`,
                        }
                      : undefined
                  }
                >
                  <td className="min-w-[112px] max-w-[184px] px-2.5 py-2.5 leading-snug font-semibold text-[var(--ink-primary)]">
                    <span className="inline-flex items-start gap-1.5">
                      {isRowFocused ? (
                        <span
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: accent }}
                        />
                      ) : null}
                      <span>{row.dimension}</span>
                    </span>
                  </td>
                  {row.values.map((val, vIdx) => {
                    const colMeta = analysis.columns[vIdx];
                    const parsed = colMeta?.cells[rIdx];
                    const isRight = colMeta?.align === "right";
                    const isBest =
                      colMeta &&
                      colMeta.bestValue !== null &&
                      parsed &&
                      (parsed.kind === "scalar" || parsed.kind === "range") &&
                      Math.abs(parsed.sortValue - colMeta.bestValue) < 1e-6;

                    return (
                      <td
                        key={`${rIdx}-${vIdx}`}
                        className={`min-w-[74px] px-2.5 py-2.5 leading-snug ${
                          isRight
                            ? "text-right font-mono tabular-nums"
                            : "text-left"
                        } text-[var(--ink-primary)]`}
                        style={
                          !isRowFocused && vIdx + 1 === highlightCol
                            ? { backgroundColor: `${accentSoft}66`, fontWeight: 500 }
                            : undefined
                        }
                      >
                        {colMeta?.kind === "range" && parsed?.kind === "range" ? (
                          <div className="flex flex-col items-end gap-1">
                            <span className="whitespace-nowrap text-[12px] font-semibold">
                              {val}
                            </span>
                            {(() => {
                              const { startPct, widthPct } =
                                computeRangeBarGeometry(
                                  parsed.min,
                                  parsed.max,
                                  colMeta.globalMin,
                                  colMeta.globalMax,
                                );
                              return (
                                <div
                                  className="relative h-1.5 w-20 overflow-hidden rounded-full"
                                  style={{
                                    backgroundColor: getTrackBg(isDarkSurface),
                                  }}
                                >
                                  <div
                                    className="absolute top-0 bottom-0 rounded-full"
                                    style={{
                                      left: `${startPct}%`,
                                      width: `${widthPct}%`,
                                      background:
                                        colMeta.domain === "temperature"
                                          ? getTempRangeGradient(
                                              parsed.min,
                                              parsed.max,
                                            )
                                          : accent,
                                    }}
                                  />
                                </div>
                              );
                            })()}
                          </div>
                        ) : colMeta?.kind === "scalar" &&
                          parsed?.kind === "scalar" ? (
                          <div className="flex flex-col items-end gap-1">
                            <span
                              className={`inline-flex items-center gap-1 whitespace-nowrap text-[12px] ${
                                isBest
                                  ? "font-semibold text-emerald-600 dark:text-emerald-400"
                                  : "font-medium"
                              }`}
                            >
                              {isBest ? (
                                <Check className="h-3 w-3 shrink-0" />
                              ) : null}
                              <span>{val}</span>
                            </span>
                            {sortedRows.length >= 2 &&
                            colMeta.globalMax > colMeta.globalMin ? (
                              <div
                                className="h-1 w-16 overflow-hidden rounded-full"
                                style={{
                                  backgroundColor: getTrackBg(isDarkSurface),
                                }}
                              >
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${computeScalarBarPct(
                                      parsed.value,
                                      colMeta.globalMin,
                                      colMeta.globalMax,
                                      colMeta.domain,
                                    )}%`,
                                    backgroundColor: getBarColorForDomain(
                                      colMeta.domain,
                                      Boolean(isBest),
                                      accent,
                                      isDarkSurface,
                                    ),
                                  }}
                                />
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span>{val}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface AppleComparisonCardGridProps {
  widgetId: string;
  items: Array<{
    title: string;
    subtitle: string;
    badge?: string;
    tags: string[];
  }>;
  accent: string;
  accentSoft: string;
  isDarkSurface: boolean;
  isCompactViewport: boolean;
  focusedEntityName?: string | null;
  onToggleFocus: (entityName: string, widgetId: string) => void;
  reactiveMeta: ReactiveWidgetMeta | null;
  renderReactiveMetaStrip: (meta: ReactiveWidgetMeta | null) => React.ReactNode;
  clearFilterKeys: (keys: string[]) => void;
}

export function AppleComparisonCardGrid({
  widgetId,
  items,
  accent,
  accentSoft,
  isDarkSurface,
  isCompactViewport,
  focusedEntityName,
  onToggleFocus,
  reactiveMeta,
  renderReactiveMetaStrip,
  clearFilterKeys,
}: AppleComparisonCardGridProps) {
  const analysis = useMemo(() => analyzeCardComparison(items), [items]);
  const peerTitles = useMemo(() => items.map((it) => it.title), [items]);

  if (items.length === 0 && reactiveMeta?.emptyByFilter) {
    return (
      <div className="flex flex-col">
        {renderReactiveMetaStrip(reactiveMeta)}
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-canvas)] px-3 py-4 text-[12px] text-[var(--ink-secondary)]"
        >
          <span>当前筛选条件下暂无匹配卡片</span>
          <button
            type="button"
            onClick={() => clearFilterKeys(reactiveMeta.filterStateKeys)}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-white"
            style={{ backgroundColor: accent }}
          >
            <RotateCcw className="h-3 w-3" />
            清除筛选 · 显示全部
          </button>
        </div>
      </div>
    );
  }

  // ── Mode 1: Apple Side-by-Side A vs B Comparison (2 entities with shared metrics)
  // Stays 2-column side-by-side EVEN on iPhone & 600×600 optical glasses HUD for instant horizontal comparison!
  if (analysis.viewMode === "side_by_side_vs" && analysis.items.length === 2) {
    const [itemA, itemB] = analysis.items;
    const hasTags = itemA.cleanTags.length > 0 || itemB.cleanTags.length > 0;

    return (
      <div className="flex flex-col gap-2" data-comparison-mode="side_by_side_vs">
        {renderReactiveMetaStrip(reactiveMeta)}

        {/* Side-by-Side A vs B Hero Cards */}
        <div className="grid grid-cols-2 gap-2">
          {analysis.items.map((item, idx) => {
            const isCardFocused = matchesFocusedEntityInCollection(
              focusedEntityName,
              item.title,
              [item.title, item.rawSubtitle],
              peerTitles,
            );
            return (
              <div
                key={`${item.title}-${idx}`}
                id={`live-card-${widgetId}-${idx}`}
                role="button"
                tabIndex={0}
                aria-pressed={isCardFocused}
                data-focused-entity={isCardFocused ? "true" : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFocus(item.title, widgetId);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleFocus(item.title, widgetId);
                  }
                }}
                className="cursor-pointer rounded-xl border p-2.5 text-left transition-all hover:border-[var(--border-strong)]"
                style={{
                  borderColor: isCardFocused ? accent : "var(--border-hairline)",
                  boxShadow: isCardFocused ? `0 0 0 1.5px ${accent}` : undefined,
                  backgroundColor: isCardFocused
                    ? isDarkSurface
                      ? accentSoft
                      : `${accentSoft}77`
                    : isDarkSurface
                      ? "rgba(255,255,255,0.04)"
                      : "var(--surface-canvas)",
                }}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                    {isCardFocused ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: accent }}
                      />
                    ) : null}
                    <span className="truncate">{item.title}</span>
                  </div>
                  {item.badge ? (
                    <span
                      className="shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-medium"
                      style={{
                        backgroundColor: isDarkSurface
                          ? "rgba(255,255,255,0.10)"
                          : accentSoft,
                        color: isDarkSurface ? "#e2e8f0" : accent,
                      }}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </div>

                {item.heroValue ? (
                  <div className="mt-1.5 font-mono text-[17px] leading-tight font-semibold tracking-tight text-[var(--ink-primary)] tabular-nums">
                    {item.heroValue}
                  </div>
                ) : null}

                {item.conditionText ? (
                  <div className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                    {item.conditionText}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Unified-Scale Quantitative Comparison Rows (Apple Weather Range Bar / Health Proportional Bars) */}
        <div
          className={`divide-y divide-[var(--border-hairline)] overflow-hidden rounded-xl border border-[var(--border-hairline)] ${
            isDarkSurface ? "bg-white/[0.03]" : "bg-white"
          }`}
        >
          {analysis.metrics.map((metric) => (
            <div key={metric.key} className="px-3 py-2">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[10.5px] font-medium text-[var(--ink-muted)]">
                  {metric.label}
                  {metric.kind === "range"
                    ? `（刻度 ${metric.domain === "price" ? `${metric.unit}${metric.globalMin}–${metric.globalMax}` : `${metric.globalMin}–${metric.globalMax}${metric.unit}`}）`
                    : ""}
                </span>
                {metric.deltaSummary ? (
                  <span
                    className="rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-medium tabular-nums"
                    style={{
                      backgroundColor: isDarkSurface
                        ? "rgba(255,255,255,0.08)"
                        : accentSoft,
                      color: isDarkSurface ? "#cbd5e1" : accent,
                    }}
                  >
                    {metric.deltaSummary}
                  </span>
                ) : null}
              </div>

              {metric.kind === "range" ? (
                <div className="flex flex-col gap-1.5">
                  {metric.entries.map((entry, eIdx) => {
                    const label = shortEntityLabel(
                      analysis.items[eIdx]?.title ?? `对象${eIdx + 1}`,
                      5,
                    );
                    const barBg =
                      metric.domain === "temperature" &&
                      entry.min !== undefined &&
                      entry.max !== undefined
                        ? getTempRangeGradient(entry.min, entry.max)
                        : accent;
                    return (
                      <div
                        key={`${metric.key}-${eIdx}`}
                        className="grid grid-cols-[54px_34px_1fr_38px] items-center gap-1.5 text-[11px]"
                      >
                        <span className="truncate font-medium text-[var(--ink-secondary)]">
                          {label}
                        </span>
                        <span className="text-right font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                          {entry.min !== undefined
                            ? formatRangeEndpoint(entry.min, metric.unit, metric.domain)
                            : "—"}
                        </span>
                        <div
                          className="relative h-2 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: getTrackBg(isDarkSurface) }}
                        >
                          {entry.startPct !== undefined &&
                          entry.widthPct !== undefined ? (
                            <div
                              className="absolute top-0 bottom-0 rounded-full"
                              style={{
                                left: `${entry.startPct}%`,
                                width: `${entry.widthPct}%`,
                                background: barBg,
                              }}
                            />
                          ) : null}
                        </div>
                        <span className="text-right font-mono text-[11px] font-semibold text-[var(--ink-primary)] tabular-nums">
                          {entry.max !== undefined
                            ? formatRangeEndpoint(entry.max, metric.unit, metric.domain)
                            : "—"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {metric.entries.map((entry, eIdx) => {
                    const label = shortEntityLabel(
                      analysis.items[eIdx]?.title ?? `对象${eIdx + 1}`,
                      5,
                    );
                    const barColor = getBarColorForDomain(
                      metric.domain,
                      entry.isBest,
                      accent,
                      isDarkSurface,
                    );
                    return (
                      <div
                        key={`${metric.key}-${eIdx}`}
                        className="grid grid-cols-[54px_1fr_auto] items-center gap-2 text-[11px]"
                      >
                        <span className="truncate font-medium text-[var(--ink-secondary)]">
                          {label}
                        </span>
                        <div
                          className="h-1.5 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: getTrackBg(isDarkSurface) }}
                        >
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${entry.widthPct ?? 0}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>
                        <span
                          className={`inline-flex min-w-[48px] items-center justify-end gap-0.5 font-mono text-[11.5px] tabular-nums ${
                            entry.isBest
                              ? "font-semibold text-emerald-500"
                              : "font-medium text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>{entry.displayValue}</span>
                          {entry.isBest ? (
                            <Check className="h-3 w-3 shrink-0" />
                          ) : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}

          {/* Bottom Aligned Qualitative Advice / Tags Row */}
          {hasTags ? (
            <div className="grid grid-cols-2 divide-x divide-[var(--border-hairline)] px-3 py-2 text-[11px]">
              {analysis.items.map((item, idx) => (
                <div
                  key={`tags-${idx}`}
                  className={`flex flex-wrap items-center gap-1 ${
                    idx === 1 ? "pl-2.5" : "pr-2.5"
                  }`}
                >
                  {item.cleanTags.length > 0 ? (
                    item.cleanTags.slice(0, 3).map((tag, tIdx) => (
                      <span
                        key={`${tag}-${tIdx}`}
                        className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                          isDarkSurface
                            ? "bg-white/[0.08] text-slate-200"
                            : "bg-[var(--surface-muted)] text-[var(--ink-secondary)]"
                        }`}
                      >
                        {tag}
                      </span>
                    ))
                  ) : (
                    <span className="text-[10px] text-[var(--ink-muted)]">—</span>
                  )}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  // ── Mode 2: Apple HIG Aligned Metric Comparison List (3+ items with shared quantitative metrics)
  if (analysis.viewMode === "aligned_metric_list") {
    const primaryMetric = analysis.metrics[0];
    const secondaryMetric = analysis.metrics[1];

    return (
      <div className="flex flex-col gap-1.5" data-comparison-mode="aligned_metric_list">
        {renderReactiveMetaStrip(reactiveMeta)}
        <div
          className={`divide-y divide-[var(--border-hairline)] overflow-hidden rounded-xl border border-[var(--border-hairline)] ${
            isDarkSurface ? "bg-white/[0.03]" : "bg-white"
          }`}
        >
          {analysis.items.map((item, idx) => {
            const isCardFocused = matchesFocusedEntityInCollection(
              focusedEntityName,
              item.title,
              [item.title, item.rawSubtitle],
              peerTitles,
            );
            const pEntry = primaryMetric?.entries[idx];
            const sEntry = secondaryMetric?.entries[idx];

            return (
              <div
                key={`${item.title}-${idx}`}
                id={`live-card-${widgetId}-${idx}`}
                role="button"
                tabIndex={0}
                aria-pressed={isCardFocused}
                data-focused-entity={isCardFocused ? "true" : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFocus(item.title, widgetId);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleFocus(item.title, widgetId);
                  }
                }}
                className="cursor-pointer px-3 py-2.5 text-left transition-colors"
                style={
                  isCardFocused
                    ? {
                        backgroundColor: isDarkSurface
                          ? accentSoft
                          : `${accentSoft}88`,
                        boxShadow: `inset 3px 0 0 0 ${accent}`,
                      }
                    : undefined
                }
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {isCardFocused ? (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: accent }}
                        />
                      ) : null}
                      <span className="truncate">{item.title}</span>
                      {item.badge ? (
                        <span
                          className="shrink-0 rounded px-1.5 py-0.2 text-[9.5px] font-medium"
                          style={{
                            backgroundColor: isDarkSurface
                              ? "rgba(255,255,255,0.09)"
                              : accentSoft,
                            color: isDarkSurface ? "#cbd5e1" : accent,
                          }}
                        >
                          {item.badge}
                        </span>
                      ) : null}
                    </div>
                    {item.conditionText ? (
                      <div className="mt-0.5 line-clamp-1 text-[11px] text-[var(--ink-muted)]">
                        {item.conditionText}
                      </div>
                    ) : null}
                    {item.cleanTags.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {item.cleanTags.slice(0, 2).map((t, tIdx) => (
                          <span
                            key={`${t}-${tIdx}`}
                            className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                              isDarkSurface
                                ? "bg-white/[0.08] text-slate-300"
                                : "bg-[var(--surface-muted)] text-[var(--ink-secondary)]"
                            }`}
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {/* Right-aligned tabular metrics */}
                  <div className="flex shrink-0 flex-col items-end text-right font-mono tabular-nums">
                    {pEntry && pEntry.displayValue !== "—" ? (
                      <span
                        className={`inline-flex items-center gap-0.5 text-[14px] font-semibold ${
                          pEntry.isBest
                            ? "text-emerald-500"
                            : "text-[var(--ink-primary)]"
                        }`}
                      >
                        {pEntry.displayValue}
                        {pEntry.isBest ? (
                          <Check className="h-3 w-3 shrink-0" />
                        ) : null}
                      </span>
                    ) : null}
                    {sEntry && sEntry.displayValue !== "—" ? (
                      <span className="mt-0.5 text-[10.5px] text-[var(--ink-muted)]">
                        {secondaryMetric.label} {sEntry.displayValue}
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Unified-scale comparison bar */}
                {primaryMetric && pEntry && pEntry.widthPct !== undefined ? (
                  <div
                    className="relative mt-2 h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: getTrackBg(isDarkSurface) }}
                  >
                    <div
                      className="absolute top-0 bottom-0 rounded-full"
                      style={{
                        left: `${pEntry.startPct ?? 0}%`,
                        width: `${pEntry.widthPct}%`,
                        background:
                          primaryMetric.kind === "range" &&
                          primaryMetric.domain === "temperature" &&
                          pEntry.min !== undefined &&
                          pEntry.max !== undefined
                            ? getTempRangeGradient(pEntry.min, pEntry.max)
                            : getBarColorForDomain(
                                primaryMetric.domain,
                                pEntry.isBest,
                                accent,
                                isDarkSurface,
                              ),
                      }}
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── Mode 3: Standard Qualitative Cards (cleaned up HIG hierarchy + exact-first single focus)
  return (
    <div className="flex flex-col" data-comparison-mode="standard_cards">
      {renderReactiveMetaStrip(reactiveMeta)}
      <div
        className={`grid gap-2.5 ${isCompactViewport ? "grid-cols-1" : "grid-cols-2"}`}
      >
        {items.map((it, idx) => {
          const isCardFocused = matchesFocusedEntityInCollection(
            focusedEntityName,
            it.title,
            [it.title, it.subtitle],
            peerTitles,
          );
          return (
            <div
              key={`${it.title}-${idx}`}
              id={`live-card-${widgetId}-${idx}`}
              role="button"
              tabIndex={0}
              aria-pressed={isCardFocused}
              data-focused-entity={isCardFocused ? "true" : undefined}
              onClick={(e) => {
                e.stopPropagation();
                onToggleFocus(it.title, widgetId);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleFocus(it.title, widgetId);
                }
              }}
              className="cursor-pointer rounded-xl border bg-[var(--surface-canvas)] p-3 text-left transition-all hover:border-[var(--border-strong)]"
              style={{
                borderColor: isCardFocused ? accent : "var(--border-hairline)",
                boxShadow: isCardFocused ? `0 0 0 1.5px ${accent}` : undefined,
                backgroundColor: isCardFocused
                  ? isDarkSurface
                    ? accentSoft
                    : `${accentSoft}66`
                  : undefined,
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                    {isCardFocused ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: accent }}
                      />
                    ) : null}
                    <span className="truncate">{it.title}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                    {it.subtitle}
                  </div>
                </div>
                {it.badge ? (
                  <span
                    className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: isDarkSurface
                        ? "rgba(255,255,255,0.10)"
                        : accentSoft,
                      color: isDarkSurface ? "#e2e8f0" : accent,
                    }}
                  >
                    {it.badge}
                  </span>
                ) : null}
              </div>
              {it.tags.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {it.tags.slice(0, 3).map((t, tIdx) => (
                    <span
                      key={`${t}-${tIdx}`}
                      className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                        isDarkSurface
                          ? "bg-white/[0.08] text-slate-200"
                          : "bg-white text-[var(--ink-secondary)]"
                      }`}
                    >
                      {t}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
