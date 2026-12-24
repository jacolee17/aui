import type { LayoutArchetype, ViewportMode } from "@/lib/schemas/layout";

export const QUADRANT_IDS = [
  "Q1_TOOL",
  "Q2_WORKBENCH",
  "Q3_BRIEF",
  "Q4_CARD",
] as const;

export type QuadrantId = (typeof QUADRANT_IDS)[number];

export interface QuadrantShellSpec {
  id: QuadrantId;
  shortLabel: string;
  labelZh: string;
  axisSummary: string;
  shellName: string;
  description: string;
  allowedArchetypes: LayoutArchetype[];
  defaultViewport: ViewportMode;
  recommendedWidgetRange: [number, number];
  designPrinciples: string[];
  typicalScenes: string[];
  defaultTheme: {
    accent: "cobalt" | "emerald" | "amber" | "slate";
    density: "compact" | "comfortable" | "spacious";
    surfaceTone: "crisp" | "warm" | "editorial";
  };
}

export const QUADRANT_SHELLS: Record<QuadrantId, QuadrantShellSpec> = {
  Q1_TOOL: {
    id: "Q1_TOOL",
    shortLabel: "Q1 工具台",
    labelZh: "Q1 工具型（高效率 × 低内容）",
    axisSummary: "高交互控制 · 低阅读负担",
    shellName: "左参右果 / 紧凑操控台",
    description:
      "参数调节前置、结论 KPI 高对比突出、改动后毫秒级联动图表与对照结果，杜绝长文废话。",
    allowedArchetypes: ["sidebar_controls_main_canvas", "single_column_flow"],
    defaultViewport: "expanded_canvas",
    recommendedWidgetRange: [3, 8],
    designPrinciples: [
      "左侧或顶部集中放置滑块/表单/切换等输入控件（约 4 列）",
      "右侧主画布突出 KPI 核心指标与实时变化图表（约 8 列）",
      "保留简洁的方案对照表或 2~3 行结论提示",
    ],
    typicalScenes: ["年终奖个税试算", "房贷提前还款计算器", "汇率/收益模拟器"],
    defaultTheme: {
      accent: "cobalt",
      density: "compact",
      surfaceTone: "crisp",
    },
  },
  Q2_WORKBENCH: {
    id: "Q2_WORKBENCH",
    shortLabel: "Q2 工作台",
    labelZh: "Q2 决策工作台（高效率 × 高内容）",
    axisSummary: "高交互控制 · 高信息复杂度",
    shellName: "顶栏控制 + 主从分栏工作台",
    description:
      "统一控制栏（Tab/筛选/权重滑块）驱动多区块高密度信息视图（时间轴、表格、地图、图表与清单）协同联动。",
    allowedArchetypes: [
      "tabbed_workspace",
      "comparison_matrix",
      "split_master_detail",
      "bento_summary_grid",
    ],
    defaultViewport: "expanded_canvas",
    recommendedWidgetRange: [5, 10],
    designPrinciples: [
      "先交代摘要与核心 KPI，再用控制条统管下方主从视图",
      "主区采用 7:5 或 8:4 分栏让列表/表格与地图/图表并排对照",
      "把辅助清单、参数调优或导出操作收在底部或次栏",
    ],
    typicalScenes: ["多日团建/旅行规划", "渠道 ROI 预算重分配", "多款旗舰产品横评", "周评审排期管理"],
    defaultTheme: {
      accent: "cobalt",
      density: "comfortable",
      surfaceTone: "crisp",
    },
  },
  Q3_BRIEF: {
    id: "Q3_BRIEF",
    shortLabel: "Q3 简报流",
    labelZh: "Q3 深度简报型（低效率 × 高内容）",
    axisSummary: "重阅读吸收 · 轻交互操控",
    shellName: "目录导航 + 杂志式阅读流",
    description:
      "面向深度研判与架构对比，克制减少滑块与复杂表单，以 TL;DR 结论、对照表、图表和阶段路线图组织阅读节奏。",
    allowedArchetypes: ["single_column_flow", "bento_summary_grid"],
    defaultViewport: "expanded_canvas",
    recommendedWidgetRange: [3, 6],
    designPrinciples: [
      "避免强塞多余的滑块、筛选栏或重表单控件",
      "以结论摘要 → 横向对比表 → 量化柱图 → 行动路线图递进展开",
      "留白充裕，保证长信息块的扫读清晰度",
    ],
    typicalScenes: ["技术架构选型简报", "行业调研拆解", "系统学习路线图"],
    defaultTheme: {
      accent: "emerald",
      density: "spacious",
      surfaceTone: "editorial",
    },
  },
  Q4_CARD: {
    id: "Q4_CARD",
    shortLabel: "Q4 微卡片",
    labelZh: "Q4 轻量卡片型（低效率 × 低内容）",
    axisSummary: "低交互需求 · 简洁结论优先",
    shellName: "对话内联微卡片",
    description:
      "直接嵌入对话气泡的轻量结果卡片，最多 1~3 个模块，绝不杀鸡用牛刀。",
    allowedArchetypes: ["single_column_flow"],
    defaultViewport: "inline_card",
    recommendedWidgetRange: [1, 3],
    designPrinciples: [
      "控制总宽度在 520px 左右，单栏紧凑堆叠",
      "优先直接给提醒/数值 KPI 与一句话可执行建议",
      "禁止添加复杂筛选栏、大表格或多余可视化",
    ],
    typicalScenes: ["明日天气穿衣带伞建议", "概念一句话解释", "单笔汇率查询"],
    defaultTheme: {
      accent: "slate",
      density: "compact",
      surfaceTone: "warm",
    },
  },
};

/**
 * Deterministic 2x2 quadrant router with boundary tie-breaker in [4.5, 6.5] efficiency band.
 */
export function resolveQuadrantFromScores(
  efficiencyScore: number,
  contentScore: number,
  hasEditableDecisions: boolean,
): QuadrantId {
  let highEfficiency: boolean;
  if (efficiencyScore >= 4.5 && efficiencyScore <= 6.5) {
    highEfficiency = hasEditableDecisions
      ? efficiencyScore >= 5
      : efficiencyScore > 5.5;
  } else {
    highEfficiency = efficiencyScore >= 5.5;
  }

  const highContent = contentScore >= 5.5;

  if (highEfficiency && !highContent) return "Q1_TOOL";
  if (highEfficiency && highContent) return "Q2_WORKBENCH";
  if (!highEfficiency && highContent) return "Q3_BRIEF";
  return "Q4_CARD";
}

export function formatQuadrantsForPrompt(): string {
  return QUADRANT_IDS.map((id) => {
    const spec = QUADRANT_SHELLS[id];
    return [
      `- \`${spec.id}\` — ${spec.labelZh}`,
      `  - 大框架：${spec.shellName}（${spec.defaultViewport}）`,
      `  - 允许布局原型：${spec.allowedArchetypes.join(", ")}`,
      `  - 建议控件数：${spec.recommendedWidgetRange[0]}~${spec.recommendedWidgetRange[1]} 个`,
      `  - 典型场景：${spec.typicalScenes.join("、")}`,
    ].join("\n");
  }).join("\n");
}
