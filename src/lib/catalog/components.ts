export const WIDGET_TYPES = [
  // structure (3)
  "header_summary",
  "tab_switcher",
  "step_progress",
  // control (7)
  "filter_bar",
  "parameter_slider",
  "segmented_toggle",
  "stepper_toggle_group",
  "date_time_picker",
  "form_group",
  "action_bar",
  // display (9)
  "kpi_metric_row",
  "comparison_table",
  "item_card_grid",
  "timeline_schedule",
  "key_value_details",
  "markdown_brief",
  "checklist_panel",
  "disclosure_sheet",
  "media_gallery",
  // visualization (6)
  "bar_line_chart",
  "donut_breakdown_chart",
  "gauge_activity_ring",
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

export type AppleHigCategory =
  | "Content"
  | "Layout and Organization"
  | "Menus and Actions"
  | "Navigation and Search"
  | "Presentation"
  | "Selection and Input"
  | "Status";

export type LiquidGlassLayer = "navigation_control" | "content_surface";

export interface WidgetCatalogEntry {
  type: WidgetType;
  labelZh: string;
  labelEn: string;
  category: WidgetCategory;
  description: string;
  bestFor: string[];
  defaultSizeHint: SizeHint;
  shadcnPrimitives: string[];
  appleHigCategory: AppleHigCategory;
  appleHigComponents: string[];
  liquidGlassLayer: LiquidGlassLayer;
  higDesignNote: string;
  samplePropsHint: string;
}

export interface AppleHigGapCandidate {
  proposedType: WidgetType;
  labelZh: string;
  appleHigCategory: AppleHigCategory;
  appleHigComponents: string[];
  liquidGlassLayer: LiquidGlassLayer;
  priority: "P0" | "P1";
  status: "implemented" | "planned";
  rationale: string;
}

export const APPLE_HIG_CATEGORY_LABELS: Record<AppleHigCategory, string> = {
  Content: "内容与可视化",
  "Layout and Organization": "布局与组织",
  "Menus and Actions": "菜单与动作",
  "Navigation and Search": "导航与搜索",
  Presentation: "呈现与提示",
  "Selection and Input": "选择与输入",
  Status: "状态与进度",
};

export const APPLE_HIG_GAP_CANDIDATES: AppleHigGapCandidate[] = [
  {
    proposedType: "stepper_toggle_group",
    labelZh: "步进器与开关组",
    appleHigCategory: "Selection and Input",
    appleHigComponents: ["Stepper", "Toggle"],
    liquidGlassLayer: "navigation_control",
    priority: "P0",
    status: "implemented",
    rationale: "离散整数（人数/份数）和布尔开关在 iPhone 竖屏与 AI 眼镜微手势下比连续滑块更精准。",
  },
  {
    proposedType: "gauge_activity_ring",
    labelZh: "仪表盘与进度环",
    appleHigCategory: "Status",
    appleHigComponents: ["Gauge", "Activity Rings"],
    liquidGlassLayer: "content_surface",
    priority: "P0",
    status: "implemented",
    rationale: "适合热量达标、预算消耗率与单目 HUD 一眼扫读目标进度。",
  },
  {
    proposedType: "disclosure_sheet",
    labelZh: "渐进展开与详情抽屉",
    appleHigCategory: "Presentation",
    appleHigComponents: ["Disclosure Group", "Sheet", "Popover"],
    liquidGlassLayer: "navigation_control",
    priority: "P1",
    status: "implemented",
    rationale: "点击卡片或地图点位后通过 Liquid Glass 抽屉渐进披露次级参数，避免主画布拥挤。",
  },
  {
    proposedType: "media_gallery",
    labelZh: "图片与视觉抓拍画廊",
    appleHigCategory: "Content",
    appleHigComponents: ["Image View", "Collection View"],
    liquidGlassLayer: "content_surface",
    priority: "P1",
    status: "implemented",
    rationale: "承接 Meta Display 12MP RGB / iPhone 18 Pro 48MP 实时拍图回显与商品/景点视觉参考。",
  },
  {
    proposedType: "date_time_picker",
    labelZh: "日期与时段选择器",
    appleHigCategory: "Selection and Input",
    appleHigComponents: ["Date Picker"],
    liquidGlassLayer: "navigation_control",
    priority: "P1",
    status: "implemented",
    rationale: "替代通用文本输入，覆盖出行日期、会议改期与提醒设定等时间高频场景。",
  },
];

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
    description: "柱折线图、环形占比图、2D 交互地图、日历议程与提示框",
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
    appleHigCategory: "Navigation and Search",
    appleHigComponents: ["Navigation Bar (Large Title)", "Group Header"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "主标题层级清晰，标签≤3枚，适配大字号动态字体与一目扫读。",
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
    appleHigCategory: "Navigation and Search",
    appleHigComponents: ["Tab Bar", "Tab View"],
    liquidGlassLayer: "navigation_control",
    higDesignNote: "悬浮 Liquid Glass 胶囊导航层，控制 2~5 项平行层级。",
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
    appleHigCategory: "Status",
    appleHigComponents: ["Progress Indicators", "Page Controls"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "清晰区分已完成/进行中/待办，窄屏与单目 HUD 保持低认知负担。",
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
    appleHigCategory: "Navigation and Search",
    appleHigComponents: ["Search Field", "Pull-Down Button", "Token Field"],
    liquidGlassLayer: "navigation_control",
    higDesignNote: "归属顶部悬浮控制层，用胶囊/下拉菜单收窄列表不遮挡正文。",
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
    appleHigCategory: "Selection and Input",
    appleHigComponents: ["Slider", "Stepper (companion)"],
    liquidGlassLayer: "navigation_control",
    higDesignNote: "连续数值使用 Slider 实时反馈读数；小步长整数可进一步演进为 Stepper。",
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
    appleHigCategory: "Selection and Input",
    appleHigComponents: ["Segmented Control"],
    liquidGlassLayer: "navigation_control",
    higDesignNote: "2~4 个互斥模式等宽短标签（2~4字），适配 Liquid Glass 滑块指示。",
    samplePropsHint: "options[{value,label}], stateKey",
  },
  {
    type: "stepper_toggle_group",
    labelZh: "步进器与开关组",
    labelEn: "Stepper & Toggle Group",
    category: "control",
    description: "用 -/+ 步进按钮精准微调离散整数（人数/份数/天）并配合布尔 Switch 开关控制偏好。",
    bestFor: ["用餐人数/份数步进", "布尔选项开关（是否带娃/含早/免辣）", "手机单手与 AI 眼镜微手势快调"],
    defaultSizeHint: "compact",
    shadcnPrimitives: ["Button", "Switch", "Label", "Card"],
    appleHigCategory: "Selection and Input",
    appleHigComponents: ["Stepper", "Toggle"],
    liquidGlassLayer: "navigation_control",
    higDesignNote: "离散整数使用 -/+ Stepper 与 tabular-nums 读数，二元开关采用标准 Switch；触控热区 ≥36px，适配 Neural Band 轻捏步进。",
    samplePropsHint: "steppers[{key,label,min,max,step?,unit?}], toggles[{key,label,desc?}]",
  },
  {
    type: "date_time_picker",
    labelZh: "日期与时段选择器",
    labelEn: "Date & Time Picker",
    category: "control",
    description: "提供快捷日期胶囊、日历日期/时间选择与时段点选，直接绑定状态驱动行程或排期重算。",
    bestFor: ["出发/返程日期选择", "会议与预约时段切换", "提醒时间与倒计时基准"],
    defaultSizeHint: "compact",
    shadcnPrimitives: ["Calendar", "Input", "Badge", "Button"],
    appleHigCategory: "Selection and Input",
    appleHigComponents: ["Date Picker"],
    liquidGlassLayer: "navigation_control",
    higDesignNote: "高频日期采用快捷胶囊（今天/明天/周末）前置，精确日期走原生选择器，避免手打 YYYY-MM-DD。",
    samplePropsHint: "stateKey, mode(date|time|datetime), label?, quickPresets[{label,value}], timeSlots[]?, timeStateKey?",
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
    appleHigCategory: "Selection and Input",
    appleHigComponents: ["Form", "Text Field", "Picker"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "内嵌于 Inset Grouped 分组容器并提供合理默认值；AI 眼镜场景禁用。",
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
    appleHigCategory: "Menus and Actions",
    appleHigComponents: ["Toolbar", "Buttons (Prominent / Bordered)"],
    liquidGlassLayer: "navigation_control",
    higDesignNote: "底部 Liquid Glass 工具栏聚焦 1 个主动作 + 1~2 个次动作，触控热区 ≥44pt。",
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
    appleHigCategory: "Status",
    appleHigComponents: ["Metric Tile", "Gauge / Activity Summary"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "核心数值采用 tabular-nums 等宽排版，正负/预警变化量用语义色区分。",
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
    appleHigCategory: "Layout and Organization",
    appleHigComponents: ["Table (Multi-Column)", "List"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "桌面端用多列 Table 高亮最优列；手机端横滑或切卡片视图，AI 眼镜禁用。",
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
    appleHigCategory: "Layout and Organization",
    appleHigComponents: ["Collection View", "Lockup Cards"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "遵循同心圆角（Concentric Corner Radius）规范，每卡聚焦主标题/副标题/关键标签。",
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
    appleHigCategory: "Layout and Organization",
    appleHigComponents: ["List (Inset Grouped)", "Disclosure Row"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "时间锚点左对齐排列，主内容与地点/耗时分层降噪，可与 2D 地图联动。",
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
    appleHigCategory: "Layout and Organization",
    appleHigComponents: ["Labeled Content", "Inspector"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "标签弱化、数值加粗对齐，适合辅助检视栏与单目 HUD 速览。",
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
    appleHigCategory: "Content",
    appleHigComponents: ["Text View", "Editorial Content Card"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "结论前置 + 精简要点，严格保持高对比度不透明内容底面。",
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
    appleHigCategory: "Selection and Input",
    appleHigComponents: ["Checkbox", "Selectable List"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "整行点击热区 + 完成态即时反馈，兼顾手机拇指与 Neural Band 轻捏确认。",
    samplePropsHint: "items[{id,label,checked,category?}]",
  },
  {
    type: "disclosure_sheet",
    labelZh: "渐进展开与详情抽屉",
    labelEn: "Disclosure & Detail Sheet",
    category: "display",
    description: "通过可折叠分组渐进披露次级参数与规则，并支持弹出详情抽屉查看完整明细，保持主画布清爽。",
    bestFor: ["税率/计费规则与公式口径展开", "食材/行程细节渐进披露", "手机与桌面详情抽屉查看"],
    defaultSizeHint: "medium",
    shadcnPrimitives: ["Collapsible", "Accordion", "Sheet", "Button"],
    appleHigCategory: "Presentation",
    appleHigComponents: ["Disclosure Group", "Sheet", "Popover"],
    liquidGlassLayer: "navigation_control",
    higDesignNote: "默认仅展开最关键 1 项，次级细节折叠收纳；详情抽屉采用轻盈浮层并支持 Escape / 点击遮罩一键收起。",
    samplePropsHint: "summary?, triggerLabel?, groups[{id?,title,subtitle?,badge?,content?,details[{label,value}]?,defaultOpen?}]",
  },
  {
    type: "media_gallery",
    labelZh: "图片与视觉抓拍画廊",
    labelEn: "Media & Visual Capture Gallery",
    category: "display",
    description: "网格展示商品/景点视觉参考或第一视角镜头抓拍回显，支持 OCR/传感器识别标签叠加与点击聚焦查看。",
    bestFor: ["Meta Display 12MP RGB 镜头抓拍与配料 OCR 标注", "iPhone 48MP 视觉智能实物识别回显", "景点/菜品/户型视觉参考画廊"],
    defaultSizeHint: "medium",
    shadcnPrimitives: ["AspectRatio", "Card", "Badge", "Dialog"],
    appleHigCategory: "Content",
    appleHigComponents: ["Image View", "Collection View"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "遵循同心圆角与 4:3/16:9 规整画幅，无外部图源时自动呈现高质感取景框视觉卡片与识别标签。",
    samplePropsHint: "aspectRatio(4:3|16:9|1:1)?, caption?, items[{id?,title,subtitle?,badge?,meta?,imageUrl?,visualTag?,annotations[{label,value}]?}]",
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
    appleHigCategory: "Content",
    appleHigComponents: ["Charts (Swift Charts: BarMark / LineMark)"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "遵循 Swift Charts 极简原则：弱化辅助线、突出数值对比与清晰图例。",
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
    appleHigCategory: "Content",
    appleHigComponents: ["Charts (Swift Charts: SectorMark)", "Gauge"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "环心展示总值锚点，分项控制在 3~5 项保证清晰易读。",
    samplePropsHint: "segments[{label,value,colorToken}]",
  },
  {
    type: "gauge_activity_ring",
    labelZh: "仪表盘与进度环",
    labelEn: "Gauge & Activity Ring",
    category: "visualization",
    description: "以同心多环进度圈或分段仪表条实时展示目标达成率、预算消耗水位与健康指标，极适合一眼扫读。",
    bestFor: ["预算消耗水位与安全阈值", "每日热量/蛋白质/运动达标环", "Meta Display 单目 HUD 极简进度速览"],
    defaultSizeHint: "compact",
    shadcnPrimitives: ["Progress", "Card", "Badge", "SVG Activity Rings"],
    appleHigCategory: "Status",
    appleHigComponents: ["Gauge", "Activity Rings"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "圆头圆弧进度环配合环心主数值与语义色（健康/预警/超限），1~3 环最清晰，在暗色光学 HUD 下高对比直观可读。",
    samplePropsHint: "style(ring|linear)?, centerLabel?, centerValue?, rings[{label,value,max,displayValue?,unit?,tone?}]",
  },
  {
    type: "map_route_placeholder",
    labelZh: "2D 交互地图视图",
    labelEn: "Interactive 2D Map View",
    category: "visualization",
    description: "交互式 2D 矢量地图：支持经纬度投影、缩放/拖拽漫游、路线折线与里程估算、可点击站点详情浮卡。",
    bestFor: ["城市旅行路线", "周边点位分布", "多站通勤动线"],
    defaultSizeHint: "medium",
    shadcnPrimitives: ["Card", "Badge", "Button", "InteractiveMap2D (SVG)"],
    appleHigCategory: "Content",
    appleHigComponents: ["Map View (MapKit)", "Map Annotations", "Polyline Overlay"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "2D 空间画布承载坐标点与路线折线；缩放/复位按钮与选中站点浮卡采用悬浮 Liquid Glass 覆盖层。",
    samplePropsHint: "centerLabel, stops[{order,name,area,lat?,lng?,note?}], stateKey?, routes?",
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
    appleHigCategory: "Layout and Organization",
    appleHigComponents: ["Multi-Day Calendar Grid", "Popover"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "适合桌面/iPad 多列时间块与冲突高亮；手机与 AI 眼镜端自动规避改用列表流。",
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
    appleHigCategory: "Presentation",
    appleHigComponents: ["Inline Banner", "Alert / Status Callout"],
    liquidGlassLayer: "content_surface",
    higDesignNote: "采用非阻塞内联提示卡替代打断式 Modal Alert，清晰区分 info / warning 语义。",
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
            `- \`${w.type}\`（${w.labelZh} / ${w.labelEn}）| 默认尺寸: ${w.defaultSizeHint} | 用途: ${w.description} | 适用: ${w.bestFor.join("、")} | Apple HIG: ${w.appleHigComponents.join(", ")} | Phase2组件: ${w.shadcnPrimitives.join(", ")}`,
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

const UPSTREAM_OMITTED_P3_WIDGETS = new Set<WidgetType>([
  "action_bar",
  "disclosure_sheet",
]);

/**
 * Hardware- & P1/P2-scoped ultra-compact catalog for Hop 1 planning calls:
 * omits hardware-avoided widgets and undisplayed P3 filler widgets to slash prefill tokens.
 */
export function formatCompactCatalogForHardware(
  avoidWidgets: readonly WidgetType[] = [],
): string {
  const excluded = new Set<WidgetType>([
    ...avoidWidgets,
    ...UPSTREAM_OMITTED_P3_WIDGETS,
  ]);
  return WIDGET_CATALOG.filter((w) => !excluded.has(w.type))
    .map(
      (w) =>
        `- \`${w.type}\`(${w.defaultSizeHint}): ${w.labelZh}—${w.description
          .replace(/。$/, "")
          .slice(0, 26)}`,
    )
    .join("\n");
}
