"use client";

import type { QuadrantId } from "@/lib/catalog/quadrants";

interface QuadrantMatrixProps {
  efficiencyScore: number;
  contentScore: number;
  quadrant: QuadrantId;
}

export function QuadrantMatrix({
  efficiencyScore,
  contentScore,
  quadrant,
}: QuadrantMatrixProps) {
  const width = 320;
  const height = 210;
  const padL = 34;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toX = (score: number) => padL + ((score - 1) / 9) * plotW;
  const toY = (score: number) => padT + plotH - ((score - 1) / 9) * plotH;

  const midX = toX(5.5);
  const midY = toY(5.5);
  const px = toX(Math.min(10, Math.max(1, efficiencyScore)));
  const py = toY(Math.min(10, Math.max(1, contentScore)));

  const cells: Array<{
    id: QuadrantId;
    x: number;
    y: number;
    w: number;
    h: number;
    title: string;
    sub: string;
    cx: number;
    cy: number;
  }> = [
    {
      id: "Q3_BRIEF",
      x: padL,
      y: padT,
      w: midX - padL,
      h: midY - padT,
      title: "Q3 简报流",
      sub: "低交互 · 高内容",
      cx: padL + (midX - padL) / 2,
      cy: padT + 20,
    },
    {
      id: "Q2_WORKBENCH",
      x: midX,
      y: padT,
      w: padL + plotW - midX,
      h: midY - padT,
      title: "Q2 工作台",
      sub: "高交互 · 高内容",
      cx: midX + (padL + plotW - midX) / 2,
      cy: padT + 20,
    },
    {
      id: "Q4_CARD",
      x: padL,
      y: midY,
      w: midX - padL,
      h: padT + plotH - midY,
      title: "Q4 微卡片",
      sub: "低交互 · 低内容",
      cx: padL + (midX - padL) / 2,
      cy: padT + plotH - 18,
    },
    {
      id: "Q1_TOOL",
      x: midX,
      y: midY,
      w: padL + plotW - midX,
      h: padT + plotH - midY,
      title: "Q1 工具台",
      sub: "高交互 · 低内容",
      cx: midX + (padL + plotW - midX) / 2,
      cy: padT + plotH - 18,
    },
  ];

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3">
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <span className="font-semibold text-[var(--ink-primary)]">
          2×2 象限路由坐标
        </span>
        <span className="font-mono text-[10.5px] text-[var(--ink-muted)]">
          效率 {efficiencyScore}/10 × 内容 {contentScore}/10 →{" "}
          <strong className="text-[var(--accent-cobalt)]">{quadrant}</strong>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full max-w-[380px]"
        role="img"
        aria-label={`象限坐标：效率 ${efficiencyScore}，内容 ${contentScore}，落入 ${quadrant}`}
      >
        {cells.map((c) => {
          const active = c.id === quadrant;
          return (
            <g key={c.id}>
              <rect
                x={c.x}
                y={c.y}
                width={c.w}
                height={c.h}
                fill={active ? "#eef3ff" : "#ffffff"}
                stroke={active ? "#bfd4fe" : "#e5e3dc"}
                strokeWidth={active ? 1.5 : 1}
              />
              <text
                x={c.cx}
                y={c.cy}
                textAnchor="middle"
                fontSize="10"
                fontWeight={active ? 700 : 500}
                fill={active ? "#1d4ed8" : "#78746c"}
              >
                {c.title}
              </text>
              <text
                x={c.cx}
                y={c.cy + 12}
                textAnchor="middle"
                fontSize="8.5"
                fill={active ? "#3b82f6" : "#a39f96"}
              >
                {c.sub}
              </text>
            </g>
          );
        })}

        {/* Crosshair threshold 5.5 */}
        <line
          x1={midX}
          y1={padT}
          x2={midX}
          y2={padT + plotH}
          stroke="#c7c3b8"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <line
          x1={padL}
          y1={midY}
          x2={padL + plotW}
          y2={midY}
          stroke="#c7c3b8"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* Axis labels */}
        <text
          x={padL + plotW / 2}
          y={height - 6}
          textAnchor="middle"
          fontSize="10"
          fill="#52504b"
        >
          交互效率密度（1 → 10）
        </text>
        <text
          x={12}
          y={padT + plotH / 2}
          textAnchor="middle"
          fontSize="10"
          fill="#52504b"
          transform={`rotate(-90 12 ${padT + plotH / 2})`}
        >
          内容复杂度（1 → 10）
        </text>

        {/* Active data point */}
        <circle cx={px} cy={py} r="10" fill="#1d4ed8" fillOpacity="0.16" />
        <circle
          cx={px}
          cy={py}
          r="5"
          fill="#1d4ed8"
          stroke="#ffffff"
          strokeWidth="2"
        />
        <text
          x={px > width - 78 ? px - 10 : px + 10}
          y={py < 36 ? py + 14 : py - 8}
          textAnchor={px > width - 78 ? "end" : "start"}
          fontSize="9.5"
          fontWeight="600"
          fill="#1e3a8a"
        >
          ({efficiencyScore}, {contentScore})
        </text>
      </svg>
    </div>
  );
}
