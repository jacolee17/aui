import { z } from "zod";

export const LAYOUT_ARCHETYPES = [
  "single_column_flow",
  "sidebar_controls_main_canvas",
  "split_master_detail",
  "bento_summary_grid",
  "tabbed_workspace",
  "comparison_matrix",
] as const;

export const VIEWPORT_MODES = [
  "inline_card",
  "expanded_canvas",
  "split_panel",
] as const;

export const SECTION_ROLES = [
  "header",
  "controls",
  "primary_workspace",
  "secondary_insights",
  "footer_actions",
] as const;

export const SECTION_LAYOUT_TYPES = ["stack", "grid", "split", "tabs"] as const;
export const SLOT_MIN_HEIGHTS = ["sm", "md", "lg"] as const;
export const SLOT_EMPHASIS_LEVELS = ["hero", "normal", "subtle"] as const;

export const LayoutSlotSchema = z.object({
  widgetId: z.string().min(1).describe("必须引用阶段 2 控件清单中存在的 widget.id"),
  colSpan: z.number().int().min(1).max(12).describe("12 栅格下占据的列数"),
  rowSpan: z.number().int().min(1).max(4).describe("垂直跨越的行数"),
  minHeight: z.enum(SLOT_MIN_HEIGHTS).describe("最小高度档位"),
  emphasis: z.enum(SLOT_EMPHASIS_LEVELS).describe("视觉强调层级"),
  notes: z.string().describe("排布说明与联动预期"),
});

export const LayoutSectionSchema = z.object({
  id: z.string().min(1).describe("区块唯一标识"),
  title: z.string().min(1).describe("区块标题"),
  role: z.enum(SECTION_ROLES).describe("区块职责角色"),
  layoutType: z.enum(SECTION_LAYOUT_TYPES).describe("区块内部排列方式"),
  slots: z.array(LayoutSlotSchema).min(1).describe("该区块内的控件槽位"),
});

export const LayoutPlanResultSchema = z.object({
  archetype: z.enum(LAYOUT_ARCHETYPES).describe("整体布局原型"),
  viewport: z.enum(VIEWPORT_MODES).describe("建议承载容器形态"),
  gridColumns: z.literal(12).describe("桌面端栅格列数，固定为 12"),
  sections: z
    .array(LayoutSectionSchema)
    .min(1)
    .describe("按自上而下阅读流排列的布局区块"),
  designNotes: z.string().min(1).describe("信息层级与视觉节奏说明"),
  responsiveRules: z
    .array(z.string().min(1))
    .min(1)
    .describe("移动端及窄屏折叠适配规则"),
});

export type LayoutArchetype = (typeof LAYOUT_ARCHETYPES)[number];
export type ViewportMode = (typeof VIEWPORT_MODES)[number];
export type SectionRole = (typeof SECTION_ROLES)[number];
export type SectionLayoutType = (typeof SECTION_LAYOUT_TYPES)[number];
export type LayoutSlot = z.infer<typeof LayoutSlotSchema>;
export type LayoutSection = z.infer<typeof LayoutSectionSchema>;
export type LayoutPlanResult = z.infer<typeof LayoutPlanResultSchema>;
