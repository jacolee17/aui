export const WIDGET_TYPES = [
  // structure (3)
  "header_summary",
  "tab_switcher",
  "step_progress",
  // control (5)
  "filter_bar",
  "parameter_slider",
  "segmented_toggle",
  "form_group",
  "action_bar",
  // display (7)
  "kpi_metric_row",
  "comparison_table",
  "item_card_grid",
  "timeline_schedule",
  "key_value_details",
  "markdown_brief",
  "checklist_panel",
  // visualization (5)
  "bar_line_chart",
  "donut_breakdown_chart",
  "map_route_placeholder",
  "calendar_agenda",
  "alert_callout",
] as const;

export type WidgetType = (typeof WIDGET_TYPES)[number];

export type WidgetCategory =
  | "structure"
  | "control"
  | "display"
  | "visualization";

export type SizeHint = "compact" | "medium" | "wide" | "full";

export interface WidgetCatalogEntry {
  type: WidgetType;
  labelZh: string;
  labelEn: string;
  category: WidgetCategory;
  description: string;
  bestFor: string[];
  defaultSizeHint: SizeHint;
  shadcnPrimitives: string[];
  samplePropsHint: string;
}

export const WIDGET_CATEGORY_META: Record<
  WidgetCategory,
  { labelZh: string; description: string }
> = {
  structure: {
    labelZh: "结构导航",
    description: "标题摘要、视图切换、分步引导等页面骨架原语",
  },
  control: {
    labelZh: "交互控件",
    description: "筛选、滑块参数、选项切换、表单录入与操作栏",
  },
  display: {
    labelZh: "信息展示",
    description: "指标卡、对比表、卡片网格、时间轴、详情列表与清单",
  },
  visualization: {
    labelZh: "可视化与空间",
    description: "柱折线图、环形占比图、路线地图占位、日历议程与提示框",
  },
};

export const WIDGET_CATALOG: WidgetCatalogEntry[] = [
  // structure
  {
    type: "header_summary",
    labelZh: "头部摘要卡",
    labelEn: "Header Summary",
    category: "structure",
    description: "承载任务标题、一句话结论、核心标签与上下文元信息。",
    bestFor: ["页面顶部锚点", "动态工具主标题", "快速交代约束与目标"],
    defaultSizeHint: "full",
    shadcnPrimitives: ["Card", "Badge", "Separator"],
    samplePropsHint: "title, subtitle, tags[], metaItems[]",
  },
  {
    type: "tab_switcher",
    labelZh: "标签页切换器",
    labelEn: "Tab Switcher",
    category: "structure",
    description: "按天数、维度或子任务切换主工作区内容。",
    bestFor: ["多日行程按天切换", "不同方案视图切换", "信息分组降噪"],
    defaultSizeHint: "full",
    shadcnPrimitives: ["Tabs", "TabsList", "TabsTrigger"],
    samplePropsHint: "tabs[{id,label,badge}], activeTabStateKey",
  },
  {
    type: "step_progress",
    labelZh: "步骤进度条",
    labelEn: "Step Progress",
    category: "structure",
    description: "展示多步向导、流程阶段或任务完成度。",
    bestFor: ["分步表单引导", "计划执行进度", "里程碑总览"],
    defaultSizeHint: "full",
    shadcnPrimitives: ["Progress", "Badge", "Button"],
    samplePropsHint: "steps[{id,title,status}], currentStep",
  },

  // control
  {
    type: "filter_bar",
    labelZh: "筛选条件栏",
    labelEn: "Filter Bar",
    category: "control",
    description: "多维度下拉、关键词检索与快捷过滤标签组合。",
    bestFor: ["商品横评筛选", "任务与日程过滤", "列表快速收窄"],
    defaultSizeHint: "full",
    shadcnPrimitives: ["Input", "Select", "ToggleGroup", "Button"],
    samplePropsHint: "searchPlaceholder, facets[{key,label,options[]}]",
  },
  {
    type: "parameter_slider",
    labelZh: "参数滑块组",
    labelEn: "Parameter Slider",
    category: "control",
    description: "实时调节预算、金额、时长、利率等连续数值参数。",
    bestFor: ["预算重分配", "房贷/理财试算", "灵敏度模拟"],
    defaultSizeHint: "compact",
    shadcnPrimitives: ["Slider", "Label", "Input", "Card"],
    samplePropsHint: "sliders[{key,label,min,max,step,unit,defaultValue}]",
  },
  {
    type: "segmented_toggle",
    labelZh: "分段切换控件",
    labelEn: "Segmented Toggle",
    category: "control",
    description: "在 2~4 个互斥模式或视图（如表格/卡片、等额本息/等额本金）间切换。",
    bestFor: ["对比视图切换", "计算模式切换", "排序/偏好开关"],
    defaultSizeHint: "medium",
    shadcnPrimitives: ["ToggleGroup", "ToggleGroupItem", "Label"],
    samplePropsHint: "options[{value,label}], stateKey",
  },
  {
    type: "form_group",
    labelZh: "结构化表单组",
    labelEn: "Form Group",
    category: "control",
    description: "组合输入文本、数字、日期或选择器收集用户关键配置。",
    bestFor: ["试算基础参数录入", "偏好补充", "快速新建条目"],
    defaultSizeHint: "compact",
    shadcnPrimitives: ["Form", "Input", "Select", "DatePicker", "Label"],
    samplePropsHint: "fields[{key,label,inputType,defaultValue,options?}]",
  },
  {
    type: "action_bar",
    labelZh: "底部操作栏",
    labelEn: "Action Bar",
    category: "control",
    description: "集中放置导出、重置、确认应用、追问微调等主次动作按钮。",
    bestFor: ["结果确认与导出", "参数重置", "触发下一步对话"],
    defaultSizeHint: "full",
    shadcnPrimitives: ["Button", "DropdownMenu", "Separator"],
    samplePropsHint: "primaryAction, secondaryActions[]",
  },

  // display
  {
    type: "kpi_metric_row",
    labelZh: "KPI 指标卡行",
    labelEn: "KPI Metric Row",
    category: "display",
    description: "横向排列 2~5 个核心量化指标，可带对比变化量与简短注解。",
    bestFor: ["总预算与结余", "节省利息与周期", "综合评分概览"],
    defaultSizeHint: "full",
    shadcnPrimitives: ["Card", "Badge"],
    samplePropsHint: "metrics[{label,value,delta?,hint?}]",
  },
  {
    type: "comparison_table",
    labelZh: "横评对比表",
    labelEn: "Comparison Table",
    category: "display",
    description: "按列展示候选项、按行对比关键属性并高亮最优项。",
    bestFor: ["产品参数比价", "方案利弊对照", "多维度打分"],
    defaultSizeHint: "wide",
    shadcnPrimitives: ["Table", "Badge", "Tooltip"],
    samplePropsHint: "columns[], rows[{dimension,values[],highlightIndex?}]",
  },
  {
    type: "item_card_grid",
    labelZh: "对象卡片网格",
    labelEn: "Item Card Grid",
    category: "display",
    description: "并列展示景点、机型、餐厅或备选方案卡片，支持选中与展开。",
    bestFor: ["候选商品浏览", "亮点推荐列表", "方案卡片视图"],
    defaultSizeHint: "wide",
    shadcnPrimitives: ["Card", "Badge", "Button", "AspectRatio"],
    samplePropsHint: "items[{id,title,subtitle,tags[],score?}]",
  },
  {
    type: "timeline_schedule",
    labelZh: "时间轴日程",
    labelEn: "Timeline Schedule",
    category: "display",
    description: "按时间顺序呈现节点、耗时、地点与备注。",
    bestFor: ["每日旅游行程", "会议流程安排", "阶段里程碑"],
    defaultSizeHint: "wide",
    shadcnPrimitives: ["Card", "Badge", "Separator", "Accordion"],
    samplePropsHint: "items[{time,title,location?,duration?,note?}]",
  },
  {
    type: "key_value_details",
    labelZh: "键值详情面板",
    labelEn: "Key-Value Details",
    category: "display",
    description: "紧凑展示选中项的参数摘要、规则说明或约束条件。",
    bestFor: ["右侧详情检视", "参数口径解释", "订单/配置摘要"],
    defaultSizeHint: "compact",
    shadcnPrimitives: ["Card", "Separator", "Badge"],
    samplePropsHint: "pairs[{label,value,hint?}]",
  },
  {
    type: "markdown_brief",
    labelZh: "结论简报卡",
    labelEn: "Markdown Brief",
    category: "display",
    description: "以结构化短段落呈现 AI 建议、权衡结论与注意事项。",
    bestFor: ["最终购买建议", "方案取舍说明", "风险补充解释"],
    defaultSizeHint: "medium",
    shadcnPrimitives: ["Card", "ScrollArea"],
    samplePropsHint: "heading, bullets[], conclusion",
  },
  {
    type: "checklist_panel",
    labelZh: "可勾选清单",
    labelEn: "Checklist Panel",
    category: "display",
    description: "可交互勾选的准备清单、待办事项或核对项列表。",
    bestFor: ["出行行前清单", "评审会待办", "执行检查项"],
    defaultSizeHint: "compact",
    shadcnPrimitives: ["Checkbox", "Label", "Badge", "Card"],
    samplePropsHint: "items[{id,label,checked,category?}]",
  },

  // visualization
  {
    type: "bar_line_chart",
    labelZh: "柱状/折线图",
    labelEn: "Bar / Line Chart",
    category: "visualization",
    description: "展示趋势变化、分期对比或维度评分分布。",
    bestFor: ["还款本息走势", "多指标得分对比", "时间序列变化"],
    defaultSizeHint: "wide",
    shadcnPrimitives: ["ChartContainer", "ChartTooltip", "Card"],
    samplePropsHint: "chartType, xAxis, series[{name,dataKey}]",
  },
  {
    type: "donut_breakdown_chart",
    labelZh: "环形占比图",
    labelEn: "Donut Breakdown Chart",
    category: "visualization",
    description: "展示预算构成、利息占比或时间分配比例。",
    bestFor: ["预算分项占比", "总成本结构", "任务类型分布"],
    defaultSizeHint: "compact",
    shadcnPrimitives: ["ChartContainer", "ChartLegend", "Card"],
    samplePropsHint: "segments[{label,value,colorToken}]",
  },
  {
    type: "map_route_placeholder",
    labelZh: "地图路线视图",
    labelEn: "Map Route View",
    category: "visualization",
    description: "展示地理点位顺序、区域片区与动线概览（Phase 2 可接真实地图）。",
    bestFor: ["城市旅行路线", "周边点位分布", "多站通勤动线"],
    defaultSizeHint: "medium",
    shadcnPrimitives: ["Card", "Badge", "Button"],
    samplePropsHint: "centerLabel, stops[{order,name,area}]",
  },
  {
    type: "calendar_agenda",
    labelZh: "日历议程视图",
    labelEn: "Calendar Agenda",
    category: "visualization",
    description: "按周/日网格展现时间块、负责人与冲突标注。",
    bestFor: ["周评审排期", "课程/值班表", "资源占用总览"],
    defaultSizeHint: "wide",
    shadcnPrimitives: ["Calendar", "Card", "Badge", "Popover"],
    samplePropsHint: "days[], events[{day,timeRange,title,conflict?}]",
  },
  {
    type: "alert_callout",
    labelZh: "风险/冲突提示框",
    labelEn: "Alert Callout",
    category: "visualization",
    description: "醒目提示日程冲突、预算超支、数据假设或注意事项。",
    bestFor: ["日程时间冲突提醒", "超预算预警", "Mock 数据说明"],
    defaultSizeHint: "full",
    shadcnPrimitives: ["Alert", "AlertTitle", "AlertDescription"],
    samplePropsHint: "severity(info|warning|danger), title, message",
  },
];

export const WIDGET_CATALOG_MAP: Record<WidgetType, WidgetCatalogEntry> =
  WIDGET_CATALOG.reduce(
    (acc, entry) => {
      acc[entry.type] = entry;
      return acc;
    },
    {} as Record<WidgetType, WidgetCatalogEntry>,
  );

export function formatCatalogForPrompt(): string {
  const byCategory: Record<WidgetCategory, WidgetCatalogEntry[]> = {
    structure: [],
    control: [],
    display: [],
    visualization: [],
  };

  for (const item of WIDGET_CATALOG) {
    byCategory[item.category].push(item);
  }

  return (Object.keys(byCategory) as WidgetCategory[])
    .map((category) => {
      const meta = WIDGET_CATEGORY_META[category];
      const rows = byCategory[category]
        .map(
          (w) =>
            `- \`${w.type}\`（${w.labelZh} / ${w.labelEn}）| 默认尺寸: ${w.defaultSizeHint} | 用途: ${w.description} | 适用: ${w.bestFor.join("、")} | Phase2组件: ${w.shadcnPrimitives.join(", ")}`,
        )
        .join("\n");
      return `### ${meta.labelZh}（${category}）\n${rows}`;
    })
    .join("\n\n");
}

/**
 * Ultra-compact single-line-per-widget catalog (~350 tokens vs ~1,400 tokens)
 * to minimize TTFT in fast_merged and turbo_2hop planning calls.
 */
export function formatCompactCatalogForPrompt(): string {
  return WIDGET_CATALOG.map(
    (w) => `- \`${w.type}\`(${w.defaultSizeHint}): ${w.labelZh}—${w.description.replace(/。$/, "")}`,
  ).join("\n");
}
