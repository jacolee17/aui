import type { QuadrantId } from "./quadrants";
import type { WidgetType } from "./components";

export const HARDWARE_SCENARIO_IDS = [
  "default",
  "ai_glasses_rgb",
  "android_xr_glasses",
  "pico_os_6",
  "smartphone",
] as const;

export type HardwareScenarioId = (typeof HARDWARE_SCENARIO_IDS)[number];

export type PreviewDeviceMode =
  | "desktop"
  | "glasses"
  | "android_xr"
  | "spatial_mr"
  | "mobile";

export interface HardwareScenarioSpec {
  id: HardwareScenarioId;
  shortLabel: string;
  benchmarkDevice: string;
  labelZh: string;
  tagline: string;
  defaultPreviewDevice: PreviewDeviceMode;
  sensors: string[];
  inputModalities: string[];
  displayConstraints: string;
  maxRecommendedWidgets: number;
  preferredQuadrants: QuadrantId[];
  avoidWidgets: WidgetType[];
  preferredWidgets: WidgetType[];
  phase1PromptGuidance: string;
  planningPromptGuidance: string;
}

export function isOpticalHudHardware(hw: HardwareScenarioId): boolean {
  return hw === "ai_glasses_rgb" || hw === "android_xr_glasses";
}

export function isOpticalHudDevice(device: PreviewDeviceMode): boolean {
  return device === "glasses" || device === "android_xr";
}

export function isSpatialMrDevice(device: PreviewDeviceMode): boolean {
  return device === "spatial_mr";
}

/**
 * Determines whether a prompt genuinely benefits from physical device sensors
 * (camera OCR/vision, LiDAR/spatial depth, or GPS location), preventing models
 * and mock adapters from fabricating irrelevant sensor usage on pure knowledge/math prompts.
 */
export function promptNeedsPhysicalSensor(prompt: string): {
  needsCamera: boolean;
  needsSpatialDepth: boolean;
  needsLocation: boolean;
} {
  const text = prompt.trim();
  const needsCamera =
    /拍照|拍摄|构图|逆光|光线|货架|价签|配料表|包装|扫码|OCR|路牌|菜单|食材|羊肉|做饭|菜谱|穿搭|实拍|看眼前|识别|成分表|超市|冷柜|摆盘|颜色|镜片/i.test(
      text,
    );
  const needsSpatialDepth =
    /测量|尺寸|面积|体积|摆放|装修|家具|空间|房间|布局|3D|模型|展台|高度|距离|货架|LiDAR|空间锚点/i.test(
      text,
    );
  const needsLocation =
    /附近|周边|怎么走|导航|路线|探店|打卡|行程|旅行|出行|出发|景点|餐厅|咖啡|天气|带伞|穿衣|户外|自驾|骑行|步行|城市/i.test(
      text,
    );
  return { needsCamera, needsSpatialDepth, needsLocation };
}

export const HARDWARE_SCENARIOS: Record<
  HardwareScenarioId,
  HardwareScenarioSpec
> = {
  default: {
    id: "default",
    shortLabel: "默认",
    benchmarkDevice: "桌面宽屏 / 通用 Web",
    labelZh: "默认（桌面 / 通用 Web）",
    tagline: "桌面宽屏 12 栅格 · 键鼠精确调参 · 高密度多栏看板",
    defaultPreviewDevice: "desktop",
    sensors: ["键鼠精准输入", "桌面浏览器算力"],
    inputModalities: ["键盘输入", "鼠标精准拖拽", "多标签切换"],
    displayConstraints:
      "宽屏多栏画布（12 栅格），适合左参右果、对比矩阵与多图表并排；强调高信息密度、按五问优先级自上而下排布，严禁堆砌无作用或重复控件。",
    maxRecommendedWidgets: 10,
    preferredQuadrants: ["Q1_TOOL", "Q2_WORKBENCH", "Q3_BRIEF", "Q4_CARD"],
    avoidWidgets: [],
    preferredWidgets: [],
    phase1PromptGuidance:
      "目标硬件为【默认桌面 Web】：支持宽屏多栏布局、滑块精细调参、多维对照表与长结构阅读，按标准 2×2 象限打分即可；无前置物理传感器，\`sensorInputs\` 保持 \`[]\`，严禁臆造摄像头或定位采集。",
    planningPromptGuidance:
      "目标硬件为【默认桌面 Web】：按桌面 12 栅格高密度排布，优先把同类指标/参数合并进复合控件（如 `kpi_metric_row` / `stepper_toggle_group` / `comparison_table`），仅规划展示的 P1/P2 控件（严禁输出 `action_bar`/`disclosure_sheet` 等不展示的 P3），严格按 P1→P2 优先级排序，绝不添加无下游联动的冗余 Tab 或 Checkbox。",
  },

  ai_glasses_rgb: {
    id: "ai_glasses_rgb",
    shortLabel: "Meta 眼镜",
    benchmarkDevice: "Meta Ray-Ban Display + Neural Band",
    labelZh: "Meta AI 眼镜（对照 Meta Ray-Ban Display）",
    tagline:
      "Meta Ray-Ban Display · 12MP RGB 3x · 右眼 600×600 20° HUD (5000nits) · Neural Band sEMG 微手势 + 6 麦语音",
    defaultPreviewDevice: "glasses",
    sensors: [
      "12MP 超广角 RGB Camera（3x 变焦，按需用于实景识物/估重/OCR/读价签）",
      "Meta Neural Band（sEMG 肌电腕带，捏合/滑动/旋腕微调 + 触觉反馈）",
      "6 麦克风空间阵列 + 开放式定向扬声器（语音指令/私密播报）",
      "协同手机算力与定位（69g 镜框 · 单次约 6h 综合续航）",
    ],
    inputModalities: [
      "Meta Neural Band sEMG 肌电微手势（捏合/滑动/旋腕）",
      "6 麦自然语音指令（辅助微调）",
      "12MP RGB 第一视角扫视（仅实景任务按需启用）",
    ],
    displayConstraints:
      "右眼单目全彩光学加色显示 2D HUD（600×600px · 20° FOV · 42 PPD · 5000 nits，对标 @wearables-ui-toolkit/mrbd）：纯黑 #000000 即完全透明，有界卡片仅用低亮度深灰表面 + 描边微光（严禁白底大卡片与黑色投影）；无触控无悬停，纯四向焦点导航 + Neural Band 捏合；Noto Sans ≥16px；**所有必要信息主动视觉直出**（不假设用户会语音追问），**先不限控件 → 合并同类高密度呈现 → 按信息优先级全量展示**。",
    maxRecommendedWidgets: 10,
    preferredQuadrants: ["Q4_CARD", "Q1_TOOL", "Q3_BRIEF"],
    avoidWidgets: ["comparison_table", "form_group", "calendar_agenda"],
    preferredWidgets: [
      "header_summary",
      "alert_callout",
      "kpi_metric_row",
      "gauge_activity_ring",
      "item_card_grid",
      "media_gallery",
      "segmented_toggle",
      "stepper_toggle_group",
      "date_time_picker",
      "step_progress",
      "timeline_schedule",
      "checklist_panel",
      "key_value_details",
      "markdown_brief",
    ],
    phase1PromptGuidance: `目标硬件为【Meta Ray-Ban Display + Neural Band 及 Meta 官方 UI Toolkit (@wearables-ui-toolkit/mrbd)】，Phase 1 推理必须严格遵守：
1. **传感器按需启用（严禁强行凑摄像头！）**：仅当任务涉及眼前实物/食材/价签/配料表/构图光线/实景地标时，才启用 12MP RGB 镜头（\`channel:"camera_vision"\`, \`runtime:"edge_vlm"\`）；若是纯算税、预算建模、天气查讯或知识规划，\`sensorInputs\` 仅列实际用到的定位或填 \`[]\`，不要编造“拍照识物”。
2. **主动视觉全显（Proactive Glanceable Visuals — 严禁默认用户会语音追问！）**：绝不能隐藏关键信息等待用户开口问（例如**严禁默认用户会语音问“现在能拍吗”“还要等多久”“能吃吗”**）！即时可执行性判定、核心数值、风险阈值、时间窗口与关键结论都必须在镜内视觉上主动、完整地呈现；语音与 Neural Band 仅作为进一步微调入口。
3. **Focus is the Cursor · 四向焦点导航 + Neural Band sEMG**：无触屏无悬停，交互仅靠四向焦点 + 捏合确认 + 旋腕微调；\`nextActions\` 体现「抬眼直接看清全部判定与关键数据」及「如需微调，用 Neural Band 轻捏/旋腕」。
4. **光学加色显示 + 不限数量但高密度合并**：纯黑=透明，深灰卡+微光描边；**先完整覆盖所有必要信息（不设 ≤4 硬上限）**，再按“可合并就合并”原则提升信息密度，\`contentScore\` 按真实信息复杂度如实打分。`,
    planningPromptGuidance:
      "目标硬件为【Meta Ray-Ban Display（主动视觉全显 · 仅规划 P1/P2 高密度版）】：① **完整覆盖所有必要决策信息**，**严禁默认用户会语音追问**；② **合并同类控件提升信息密度**（多数值→1个 `kpi_metric_row`/`gauge_activity_ring`；多候选店/榜单→`item_card_grid`；营业/预约/风险提示→`alert_callout`；多步进与开关→1个 `stepper_toggle_group`；**`media_gallery` 仅在看图本身为 P1 主视觉时规划，非 P1 勿规划**；**严禁输出不展示的 P3 控件如 `disclosure_sheet`/`action_bar`**，严禁冗余无联动 Tab/Checkbox）；③ **全部按 P1→P2 优先级单列排序**（`single_column_flow`，`colSpan: 12`）：`header_summary` → `alert_callout` → `kpi_metric_row`/`gauge_activity_ring` →（仅 P1 主视觉时 `media_gallery`）→ 合并快捷操控 → `item_card_grid`/`step_progress`/`timeline_schedule`/图表 → `key_value_details`。禁用 `comparison_table`、`form_group`、`calendar_agenda`。",
  },

  android_xr_glasses: {
    id: "android_xr_glasses",
    shortLabel: "Android XR 眼镜",
    benchmarkDevice: "Android XR AI Glasses (Jetpack Glimmer · Gemini Live)",
    labelZh: "Android XR AI 眼镜（对照 Jetpack Compose Glimmer 规范）",
    tagline:
      "Android XR OST 光学镜片 · Jetpack Compose Glimmer · 翡翠青描边焦点(无水波纹) · 镜腿触控板 + Gemini 语音",
    defaultPreviewDevice: "android_xr",
    sensors: [
      "Jetpack Projected RGB 镜头（按需用于实景 OCR / Gemini 实时识物 / 翻译）",
      "镜腿电容触控板（Tap 确认 / Swipe 切焦 / 长按呼出 Gemini）",
      "ARCore for Jetpack XR 空间定位与运动追踪（仅导航/实景标注按需启用）",
      "协同 Android 手机算力（Jetpack Projected 跨端投影渲染）",
    ],
    inputModalities: [
      "镜腿触控板轻点 / 滑动切焦（Outline Focus 轮廓高亮，无水波纹）",
      "Gemini Live 多模态语音指令（辅助微调）",
      "配套手机算力与通知协同（Jetpack Projected）",
    ],
    displayConstraints:
      "光学透视（OST）加色显示（对标 Google Jetpack Compose Glimmer）：纯黑 #000000 即完全透明；采用精简 3 强调色 + 6 中性深表面色板（翡翠青 #34d399 轮廓焦点代替水波纹，5 级微阴影分层，Google Sans Flex ≥14dp 宽字距，交互目标间距 ≥8dp）；**主动视觉全显（不假设用户语音追问）**，先不限控件 → 合并同类高密度卡片（TitleChip / Card / ListItem / ToggleButton）→ 按优先级单列排布。",
    maxRecommendedWidgets: 10,
    preferredQuadrants: ["Q4_CARD", "Q1_TOOL", "Q3_BRIEF"],
    avoidWidgets: ["comparison_table", "form_group", "calendar_agenda"],
    preferredWidgets: [
      "header_summary",
      "alert_callout",
      "kpi_metric_row",
      "gauge_activity_ring",
      "item_card_grid",
      "media_gallery",
      "segmented_toggle",
      "stepper_toggle_group",
      "date_time_picker",
      "step_progress",
      "timeline_schedule",
      "checklist_panel",
      "key_value_details",
      "markdown_brief",
    ],
    phase1PromptGuidance: `目标硬件为【Android XR AI Glasses — 严格对照 Google 官方 Jetpack Compose Glimmer 与 Jetpack Projected 规范】，Phase 1 推理必须严格遵守：
1. **传感器严格按需启用**：仅当任务确实需要眼前识物/OCR/实时翻译/地理导航时，才在 \`acquisitionPlan\` 中启用 \`camera_vision\`（Gemini 视觉）或 \`device_sensor\`（ARCore 空间定位）；纯计算、财务、知识规划类任务不要强行编造摄像头或 AR 锚点，\`sensorInputs\` 可为 \`[]\`。
2. **主动视觉全显（Proactive OST Glanceability）**：在光学透视镜片上一次把核心结论、可执行性判定、关键指标、风险提示与步骤**主动完整呈现在视觉卡片中**，严禁隐藏信息等待用户语音追问 Gemini！
3. **Jetpack Glimmer 焦点交互模型（Tap/Swipe + Outline Focus）**：眼镜无屏内触控、禁用点击水波纹，交互依托「镜腿触控板滑动切换翡翠青轮廓焦点 + 轻点确认」及「Gemini 语音直达」；\`nextActions\` 体现「抬眼扫读 Glimmer 卡片核心结论」及「镜腿滑选/轻点切换档位或勾选」。
4. **Glimmer 高对比合并与全量呈现**：纯黑=透明、深灰透明 Surface + 宽字距字体（≥14dp）+ 目标间距 ≥8dp；先完整覆盖所有必要信息再合并同类控件提升信息密度，禁用超宽 \`comparison_table\` / \`form_group\` / \`calendar_agenda\`。`,
    planningPromptGuidance:
      "目标硬件为【Android XR AI Glasses（Jetpack Compose Glimmer · 仅规划 P1/P2 规范）】：① 主动视觉全显、不假设用户语音追问；② 合并同类控件提升信息密度（多候选店/榜单→`item_card_grid`；营业/风险提醒→`alert_callout`；**`media_gallery` 仅在看图本身为 P1 主视觉时规划，非 P1 勿规划**），**省略不展示的 P3 控件（`disclosure_sheet`/`action_bar`）**，绝不堆砌无用或重复 Tab/Checkbox；③ 单列按 P1→P2 优先级排布（`single_column_flow`，`colSpan: 12`）：`header_summary` → `alert_callout` → `kpi_metric_row`/`gauge_activity_ring` →（仅 P1 主视觉时 `media_gallery`）→ 合并微操控件 → `item_card_grid`/`step_progress`/`timeline_schedule`/图表 → `key_value_details`。禁用 `comparison_table`、`form_group`、`calendar_agenda`。",
  },

  pico_os_6: {
    id: "pico_os_6",
    shortLabel: "PICO OS 6 · MR",
    benchmarkDevice: "PICO Space Pro / Project Swan (PICO OS 6 · Cloud Crystal)",
    labelZh: "PICO OS 6 空间 MR（对照 PICO Space Pro / Cloud Crystal 规范）",
    tagline:
      "PICO Space Pro · 4000PPI MicroOLED (40~45 PPD) · Cloud Crystal 毛玻璃空间窗 · PanoScreen 多窗 · 眼动注视+捏合 / 键鼠",
    defaultPreviewDevice: "spatial_mr",
    sensors: [
      "双芯低延迟彩色透视（~12ms MR Passthrough，保持物理房间与桌面感知）",
      "眼动追踪 + 裸手追踪（Look-to-target 注视定位 + 捏合确认）",
      "SensePack 空间网格与持久空间锚点（仅空间测量/3D 场景按需启用）",
      "支持 6DoF 手柄与蓝牙键鼠无缝切换（生产力办公工作流）",
    ],
    inputModalities: [
      "眼手协同（Eyes & Hands：注视目标 + 捏合选择）",
      "近距直接触控 / 6DoF 手柄精控",
      "外接蓝牙键盘鼠标（PanoScreen 360° 空间生产力多窗）",
    ],
    displayConstraints:
      "40~45 PPD 超高锐度 MicroOLED + Cloud Crystal 自适应环境光半透明玻璃窗口（Shared Space 支持 2D Window + 360dp 侧附窗 Subwindow + 底部 ToolBar + 3D Stage 共存）：**完整支持 12 栅格多栏高密度生产力看板**（含对比表、多图并排、地图与实拍画廊），需保持清晰视觉层级、适度留白与眼手捏合友好点击热区，避免无意义碎片控件与眩晕高频闪烁。",
    maxRecommendedWidgets: 10,
    preferredQuadrants: ["Q2_WORKBENCH", "Q1_TOOL", "Q3_BRIEF", "Q4_CARD"],
    avoidWidgets: [],
    preferredWidgets: [
      "header_summary",
      "kpi_metric_row",
      "gauge_activity_ring",
      "tab_switcher",
      "parameter_slider",
      "stepper_toggle_group",
      "segmented_toggle",
      "comparison_table",
      "bar_line_chart",
      "donut_breakdown_chart",
      "map_route_placeholder",
      "media_gallery",
      "checklist_panel",
    ],
    phase1PromptGuidance: `目标硬件为【PICO OS 6 空间计算 MR — 对标 PICO Space Pro ("Project Swan") + Cloud Crystal 设计语言与 PICO Spatial UI】，Phase 1 推理必须严格遵守：
1. **空间传感器严格按需启用**：PICO OS 6 支持 12ms 彩色透视与 SensePack 房间建图，但**仅当任务涉及真实物理空间/尺寸布局/3D 物体/现场环境叠加时**才启用 \`device_sensor\` / \`camera_vision\`；如果是数据分析、财税计算、行程规划或方案横评，重点发挥 **PanoScreen 360° 宽画布 + 45 PPD 文字锐度** 优势，\`sensorInputs\` 可为 \`[]\`，严禁强行编造“扫描房间”。
2. **眼手注视捏合 + 键鼠多模态无缝切换（重写 Q2）**：主操作适配「眼动注视高亮 + 指尖轻捏切换/勾选/拖拽」及「PanoScreen 桌面键鼠精控」；\`nextActions\` 体现宽空间多窗并行对照与眼手快选，避免无谓的繁琐弹窗。
3. **Cloud Crystal 高信息密度多栏承载（Window + Subwindow + Stage）**：凭借 40~45 PPD 对标桌面显示器的文字清晰度，**完整支持 12 栅格多栏工作台、横评对比表、双图并排与大画幅媒体画廊**；按五问核心优先级组织主窗与辅助面板，合并重复指标、杜绝冗余 Tab 与无效 Checkbox。`,
    planningPromptGuidance:
      "目标硬件为【PICO OS 6（Cloud Crystal 空间毛玻璃 12 栅格窗口）】：充分发挥 40~45 PPD 超清宽画布与 Shared Space 多区并行优势，支持完整 12 栅格分栏（主区 7~8 列 + 侧栏/附窗 4~5 列）；仅规划展示的 P1/P2 高密度模块（省略不展示的 `disclosure_sheet`/`action_bar` 等 P3 控件），禁止放置无下游联动的冗余 Tab、Checkbox 或重复 KPI。",
  },

  smartphone: {
    id: "smartphone",
    shortLabel: "手机 · iPhone 18 Pro",
    benchmarkDevice: "iPhone 18 Pro (A20 Pro · iOS 27)",
    labelZh: "手机（对照 iPhone 18 Pro）",
    tagline:
      "iPhone 18 Pro · 6.3\" 120Hz XDR + 3 项灵动岛 · A20 Pro 2nm · 全 48MP 三摄 + LiDAR（按需启用）",
    defaultPreviewDevice: "mobile",
    sensors: [
      "全 48MP Pro Fusion 三摄（仅实物/配料/价签/拍照任务按需启用 Visual Intelligence）",
      "LiDAR 激光雷达 + 双频 GPS + U2 超宽带（仅空间测量/定位导航按需启用）",
      "2nm Apple A20 Pro + 12GB 内存（端侧隐私计算与实时公式重算）",
    ],
    inputModalities: [
      "6.3\" 120Hz ProMotion 单手拇指触控 + Haptic Touch",
      "缩小版灵动岛（最多 3 项 Live Activities 实时状态挂起）",
      "Camera Control / Siri 语音 / 系统一键分享",
    ],
    displayConstraints:
      "6.3 英寸 Super Retina XDR OLED（2622×1206 @ 460 ppi · 1–120Hz · 3000 nits）+ 缩小版灵动岛，适合单手竖屏 3~7 个高信息密度紧凑卡片（按五问优先级自上而下排布），拒绝横排周历与冗余无联动控件。",
    maxRecommendedWidgets: 7,
    preferredQuadrants: ["Q1_TOOL", "Q4_CARD", "Q3_BRIEF", "Q2_WORKBENCH"],
    avoidWidgets: ["calendar_agenda"],
    preferredWidgets: [
      "header_summary",
      "parameter_slider",
      "stepper_toggle_group",
      "segmented_toggle",
      "date_time_picker",
      "kpi_metric_row",
      "gauge_activity_ring",
      "item_card_grid",
      "media_gallery",
      "checklist_panel",
      "tab_switcher",
    ],
    phase1PromptGuidance: `目标硬件为【手机 — 对照 iPhone 18 Pro（2nm A20 Pro · 6.3" XDR · 48MP 三摄 + LiDAR + 缩小版灵动岛）】，Phase 1 推理必须严格遵守：
1. **传感器严格按需启用（不要硬塞 LiDAR / 摄像头！）**：
   - 仅当任务涉及实物/价签/营养表/菜单/拍照构图时，启用 Camera Control 呼出 48MP Visual Intelligence（\`channel:"camera_vision"\`, \`runtime:"edge_vlm"\`）；
   - 仅当任务涉及尺寸测量、体积估算、精准定位或附近出行时，才启用 LiDAR / 双频 GPS（\`channel:"device_sensor"\`, \`runtime:"none"\`）；
   - 若是纯财务试算、预算分析或知识简报，无需编造任何物理传感器，\`sensorInputs\` 填 \`[]\`，聚焦 A20 Pro 端侧 \`compute\`（\`browser_js\`）与单手流畅交互！
2. **单手拇指高密度交互 + 灵动岛挂起（重写 Q2/Q3）**：
   - \`decisionsToMake\` 聚焦真正影响结论的 1~3 个拇指可调参数，合并同类开关与步进器；
   - \`nextActions\` 结合单手快调、勾选进度或将关键状态挂起到灵动岛 Live Activity / 一键分享。
3. **6.3 英寸竖屏高信噪比排布**：控制在 3~7 个高信息密度紧凑卡片（禁用 \`calendar_agenda\`），严格按五问优先级从上到下排序，绝不堆叠冗余无用 Tab 或重复信息块。`,
    planningPromptGuidance:
      "目标硬件为【iPhone 18 Pro 6.3\" 竖屏】：仅规划展示的 **3~6 个 P1/P2 高密度合并卡片**，单列拇指友好、严格按 P1→P2 优先级排序，禁用 `calendar_agenda` 并省略不展示的 `disclosure_sheet`/`action_bar`；同类参数合并进 `stepper_toggle_group` / `parameter_slider`，杜绝无下游联动的冗余 Tab 或 Checkbox。",
  },
};

export function getDefaultHardwareAdaptation(
  hardware: HardwareScenarioId = "default",
  prompt = "",
): {
  hardware: HardwareScenarioId;
  primaryInputModalities: string[];
  sensorInputs: string[];
  displayConstraint: string;
  quadrantShiftNote: string;
} {
  const spec = HARDWARE_SCENARIOS[hardware];
  const sensorNeed = prompt
    ? promptNeedsPhysicalSensor(prompt)
    : { needsCamera: false, needsSpatialDepth: false, needsLocation: false };

  if (hardware === "ai_glasses_rgb") {
    const sensorInputs: string[] = [];
    if (sensorNeed.needsCamera) {
      sensorInputs.push("Meta Ray-Ban Display 12MP RGB 摄像头（3x 变焦）第一视角识物/OCR");
    }
    if (sensorNeed.needsLocation) {
      sensorInputs.push("协同手机实时定位与空间朝向感知");
    }
    return {
      hardware,
      primaryInputModalities: [
        "Meta Neural Band sEMG 肌电微手势",
        "6 麦自然语音指令（辅助微调）",
        ...(sensorNeed.needsCamera ? ["12MP RGB 第一视角扫视"] : []),
      ],
      sensorInputs,
      displayConstraint:
        "右眼单目 600×600 · 主动视觉全显 · 合并高密度单列 HUD（不限控件数）",
      quadrantShiftNote:
        "对照 Meta Ray-Ban Display 主动视觉直出全部必要判定与数据（不依赖语音追问），按优先级高密度单列排布",
    };
  }

  if (hardware === "android_xr_glasses") {
    const sensorInputs: string[] = [];
    if (sensorNeed.needsCamera) {
      sensorInputs.push("Jetpack Projected RGB 镜头 + Gemini Live 实景识别/OCR");
    }
    if (sensorNeed.needsLocation || sensorNeed.needsSpatialDepth) {
      sensorInputs.push("ARCore for Jetpack XR 空间定位与运动追踪");
    }
    return {
      hardware,
      primaryInputModalities: [
        "镜腿触控板轻点/滑动（Glimmer 轮廓焦点）",
        "Gemini Live 语音指令（辅助微调）",
        ...(sensorNeed.needsCamera ? ["Jetpack Projected 实景视觉"] : []),
      ],
      sensorInputs,
      displayConstraint:
        "Android XR 光学透视 Glimmer · 黑底全透明 · 翡翠青轮廓焦点高密度单列 HUD",
      quadrantShiftNote:
        "对照 Jetpack Compose Glimmer 主动视觉直出全部关键信息，按需启用传感器并合并高密度卡片",
    };
  }

  if (hardware === "pico_os_6") {
    const sensorInputs: string[] = [];
    if (sensorNeed.needsSpatialDepth || sensorNeed.needsCamera) {
      sensorInputs.push("PICO 12ms 彩色透视 + SensePack 空间深度/锚点感知");
    }
    return {
      hardware,
      primaryInputModalities: [
        "眼手协同（注视目标 + 捏合确认）",
        "PanoScreen 360° 空间多窗 / 键鼠精控",
        "Cloud Crystal 自适应毛玻璃窗口",
      ],
      sensorInputs,
      displayConstraint:
        "PICO OS 6 Cloud Crystal · 40~45 PPD 超清 12 栅格空间毛玻璃多栏工作台",
      quadrantShiftNote:
        "对照 PICO Space Pro (40+ PPD) 完整保留 12 栅格高密度多栏布局，仅在空间任务时按需启用 MR 感知",
    };
  }

  if (hardware === "smartphone") {
    const sensorInputs: string[] = [];
    if (sensorNeed.needsCamera) {
      sensorInputs.push("iPhone 18 Pro 48MP 三摄 Visual Intelligence 实景识图/OCR");
    }
    if (sensorNeed.needsSpatialDepth) {
      sensorInputs.push("LiDAR 激光雷达精准测距与体积估算");
    }
    if (sensorNeed.needsLocation) {
      sensorInputs.push("双频 GPS + U2 超宽带精准定位");
    }
    return {
      hardware,
      primaryInputModalities: [
        "6.3\" ProMotion 单手拇指触控",
        "缩小版灵动岛 Live Activities 挂起",
        ...(sensorNeed.needsCamera ? ["Camera Control 视觉智能"] : ["系统一键分享"]),
      ],
      sensorInputs,
      displayConstraint:
        "6.3\" XDR 竖屏单列高密度卡片（3~7 模块），按优先级排序",
      quadrantShiftNote:
        "对照 iPhone 18 Pro 依托 A20 Pro 端侧算力按需调用传感器，收口为高信噪比单手竖屏卡片流",
    };
  }

  return {
    hardware: "default",
    primaryInputModalities: spec.inputModalities.slice(0, 3),
    sensorInputs: [],
    displayConstraint: "桌面 12 栅格宽画布，支持高密度多栏对照与精细调参",
    quadrantShiftNote: "默认桌面画布，按五问优先级与效率×内容二维阈值自由路由四象限",
  };
}

/**
 * Canonical top-to-bottom priority order across ALL platforms (and optical HUDs).
 * Ensures glanceable verdict & primary KPIs sit above controls, visualizations, schedules, and deep details.
 */
const CANONICAL_WIDGET_PRIORITY: Partial<Record<WidgetType, number>> = {
  header_summary: 0,
  alert_callout: 1,
  kpi_metric_row: 2,
  gauge_activity_ring: 3,
  tab_switcher: 4,
  segmented_toggle: 5,
  filter_bar: 6,
  parameter_slider: 7,
  stepper_toggle_group: 8,
  date_time_picker: 9,
  form_group: 10,
  media_gallery: 11,
  map_route_placeholder: 12,
  bar_line_chart: 13,
  donut_breakdown_chart: 14,
  comparison_table: 15,
  item_card_grid: 16,
  step_progress: 17,
  timeline_schedule: 18,
  calendar_agenda: 19,
  checklist_panel: 20,
  key_value_details: 21,
  disclosure_sheet: 22,
  markdown_brief: 23,
  action_bar: 24,
};

const GLASSES_WIDGET_PRIORITY: Partial<Record<WidgetType, number>> = {
  header_summary: 0,
  alert_callout: 1,
  kpi_metric_row: 2,
  gauge_activity_ring: 3,
  media_gallery: 4,
  segmented_toggle: 5,
  stepper_toggle_group: 6,
  date_time_picker: 7,
  tab_switcher: 8,
  filter_bar: 9,
  parameter_slider: 10,
  step_progress: 11,
  timeline_schedule: 12,
  checklist_panel: 13,
  map_route_placeholder: 14,
  bar_line_chart: 15,
  donut_breakdown_chart: 16,
  item_card_grid: 17,
  key_value_details: 18,
  disclosure_sheet: 19,
  markdown_brief: 20,
  action_bar: 21,
};

export function getGlassesWidgetPriority(type: WidgetType): number {
  return GLASSES_WIDGET_PRIORITY[type] ?? 19;
}

export function getCanonicalWidgetPriority(
  type: WidgetType,
  hardware: HardwareScenarioId = "default",
): number {
  if (isOpticalHudHardware(hardware)) {
    return getGlassesWidgetPriority(type);
  }
  return CANONICAL_WIDGET_PRIORITY[type] ?? 22;
}

export const GLASSES_BG_SCENE_IDS = [
  "street",
  "shelf",
  "grill",
  "spatial_room",
  "none",
] as const;
export type GlassesBgSceneId = (typeof GLASSES_BG_SCENE_IDS)[number];

export interface GlassesBgSceneSpec {
  id: GlassesBgSceneId;
  labelZh: string;
  imageUrl: string | null;
  caption: string;
}

export const GLASSES_BG_SCENES: Record<GlassesBgSceneId, GlassesBgSceneSpec> = {
  street: {
    id: "street",
    labelZh: "城市街景",
    imageUrl: "/glasses-bg/street.jpg",
    caption: "傍晚冬日步行街实景（适配天气 / 导航 / 探店）",
  },
  shelf: {
    id: "shelf",
    labelZh: "超市货架",
    imageUrl: "/glasses-bg/shelf.jpg",
    caption: "冷柜饮品货架第一视角（适配 RGB 识物 / 配料对比）",
  },
  grill: {
    id: "grill",
    labelZh: "户外料理",
    imageUrl: "/glasses-bg/grill.jpg",
    caption: "暮色炭烤备料台第一视角（适配烹饪 / 烤羊肉 / 饮食）",
  },
  spatial_room: {
    id: "spatial_room",
    labelZh: "书房透视",
    imageUrl: "/glasses-bg/spatial_room.jpg",
    caption: "明亮书房与桌面彩色透视（适配 PICO OS 6 / 办公空间 MR）",
  },
  none: {
    id: "none",
    labelZh: "纯黑光机",
    imageUrl: null,
    caption: "纯黑 #000000 原始光机直出（关闭实景底图）",
  },
};

export const GLASSES_BLEND_MODES = [
  "screen",
  "plus-lighter",
  "lighten",
  "normal",
] as const;
export type GlassesBlendMode = (typeof GLASSES_BLEND_MODES)[number];

export const GLASSES_BLEND_MODE_LABELS: Record<GlassesBlendMode, string> = {
  screen: "screen（波导默认）",
  "plus-lighter": "plus-lighter（强光加色）",
  lighten: "lighten（取亮）",
  normal: "normal（对比关闭）",
};

/**
 * Picks the most contextually fitting first-person POV real-world photo for optical HUD preview.
 */
export function detectGlassesBgScene(
  prompt: string,
  taskTitle = "",
): Exclude<GlassesBgSceneId, "none"> {
  const text = `${prompt} ${taskTitle}`;
  if (/货架|超市|配料|饮品|饮料|商品|燕麦|奶茶|购物|价签|包装|扫码|店里|便利店/.test(text)) {
    return "shelf";
  }
  if (/烤|羊肉|厨房|做饭|菜谱|食材|减脂餐|料理|煎|煮|露营|火锅|烧烤|备料/.test(text)) {
    return "grill";
  }
  if (/年终奖|个税|预算|ROI|投流|架构|选型|报告|周报|日程|办公|会议|工作/.test(text)) {
    return "spatial_room";
  }
  return "street";
}
