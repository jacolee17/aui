import { z } from "zod";
import { WIDGET_TYPES } from "@/lib/catalog/components";

export const WIDGET_PRIORITIES = ["primary", "secondary", "supporting"] as const;
export const INTERACTION_ROLES = [
  "input",
  "display",
  "action",
  "navigation",
  "container",
] as const;
export const SIZE_HINTS = ["compact", "medium", "wide", "full"] as const;
export const STATE_VALUE_TYPES = [
  "string",
  "number",
  "boolean",
  "string_array",
  "object",
] as const;
export const CONTRACT_COMPUTE_ENGINES = [
  "none",
  "browser_js",
  "python_sandbox",
] as const;

export const PropSummaryItemSchema = z.object({
  key: z.string().min(1).describe("属性名"),
  value: z.string().min(1).describe("属性取值摘要或结构描述"),
});

export const StateFieldSchema = z.object({
  key: z.string().min(1).describe("共享状态键名，camelCase"),
  label: z.string().min(1).describe("状态中文含义"),
  valueType: z.enum(STATE_VALUE_TYPES).describe("状态值类型"),
  defaultValue: z.string().describe("序列化后的默认值示例"),
  description: z.string().min(1).describe("该状态如何驱动组件联动"),
});

export const DataContractFieldSchema = z.object({
  key: z.string().min(1).describe("左轨输出字段名，camelCase"),
  label: z.string().min(1).describe("中文说明"),
  shape: z.string().min(1).describe("JSON 结构摘要，如 number | Array<{label,value}>"),
  consumedByWidgets: z
    .array(z.string().min(1))
    .describe("消费该字段的阶段 2 widgetId 列表"),
});

export const DataContractSchema = z.object({
  computeEngine: z
    .enum(CONTRACT_COMPUTE_ENGINES)
    .describe("左轨算力/数据引擎类型"),
  outputFields: z
    .array(DataContractFieldSchema)
    .describe("左轨向右侧 UI 注入的纯数据字段契约"),
});

export const WidgetSpecSchema = z.object({
  id: z
    .string()
    .min(2)
    .describe("唯一控件 ID，例如 w_budget_slider，供阶段 3 排布引用"),
  componentType: z
    .enum(WIDGET_TYPES)
    .describe("必须来自标准组件目录的组件类型"),
  title: z.string().min(1).describe("控件标题"),
  purpose: z.string().min(1).describe("该控件解决的用户任务子目标"),
  priority: z.enum(WIDGET_PRIORITIES).describe("视觉与任务优先级"),
  interactionRole: z.enum(INTERACTION_ROLES).describe("交互职责"),
  sizeHint: z.enum(SIZE_HINTS).describe("建议宽度尺寸档位"),
  readsState: z.array(z.string()).describe("依赖读取的 stateModel 键名列表"),
  writesState: z.array(z.string()).describe("修改写入的 stateModel 键名列表"),
  propsSummary: z
    .array(PropSummaryItemSchema)
    .describe("关键配置摘要键值对，严格模式下替代自由 Record"),
});

export const WidgetPlanResultSchema = z.object({
  summary: z.string().min(1).describe("控件选型与联动策略总结"),
  stateModel: z
    .array(StateFieldSchema)
    .describe("跨控件联动的共享状态模型"),
  dataContract: DataContractSchema.describe("左右双轨对接的数据契约"),
  widgets: z
    .array(WidgetSpecSchema)
    .min(1)
    .max(12)
    .describe("按重要性或用户流顺序排列的控件清单（建议 3~8 个）"),
  omittedConsiderations: z
    .array(z.string())
    .describe("为避免界面过载而有意省略的控件或能力说明"),
});

export type WidgetPriority = (typeof WIDGET_PRIORITIES)[number];
export type InteractionRole = (typeof INTERACTION_ROLES)[number];
export type ContractComputeEngine = (typeof CONTRACT_COMPUTE_ENGINES)[number];
export type PropSummaryItem = z.infer<typeof PropSummaryItemSchema>;
export type StateField = z.infer<typeof StateFieldSchema>;
export type DataContractField = z.infer<typeof DataContractFieldSchema>;
export type DataContract = z.infer<typeof DataContractSchema>;
export type WidgetSpec = z.infer<typeof WidgetSpecSchema>;
export type WidgetPlanResult = z.infer<typeof WidgetPlanResultSchema>;
