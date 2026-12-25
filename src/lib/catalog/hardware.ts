import type { QuadrantId } from "./quadrants";
import type { WidgetType } from "./components";

export const HARDWARE_SCENARIO_IDS = [
  "default",
  "ai_glasses_rgb",
  "smartphone",
] as const;

export type HardwareScenarioId = (typeof HARDWARE_SCENARIO_IDS)[number];

export type PreviewDeviceMode = "desktop" | "glasses" | "mobile";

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

export const HARDWARE_SCENARIOS: Record<
  HardwareScenarioId,
  HardwareScenarioSpec
> = {
  default: {
    id: "default",
    shortLabel: "默认",
    benchmarkDevice: "桌面宽屏 / 通用 Web",
    labelZh: "默认（桌面 / 通用 Web）",
    tagline: "桌面宽屏 12 栅格 · 键鼠精确调参 · 全象限自由发挥",
    defaultPreviewDevice: "desktop",
    sensors: ["键鼠精准输入", "桌面浏览器算力"],
    inputModalities: ["键盘输入", "鼠标精准拖拽", "多标签切换"],
    displayConstraints: "宽屏多栏画布（12 栅格），适合左参右果、对比矩阵与多图表并排。",
    maxRecommendedWidgets: 10,
    preferredQuadrants: ["Q1_TOOL", "Q2_WORKBENCH", "Q3_BRIEF", "Q4_CARD"],
    avoidWidgets: [],
    preferredWidgets: [],
    phase1PromptGuidance:
      "目标硬件为【默认桌面 Web】：支持宽屏多栏布局、滑块精细调参、多维对照表与长结构阅读，按标准 2×2 象限打分即可，无需假设前置视觉摄像头或移动传感器。",
    planningPromptGuidance:
      "目标硬件为【默认桌面 Web】：按桌面 12 栅格正常排布，支持左参右果、对比表与复合工作台。",
  },
  ai_glasses_rgb: {
    id: "ai_glasses_rgb",
    shortLabel: "AI 眼镜 · Meta",
    benchmarkDevice: "Meta Ray-Ban Display + Neural Band",
    labelZh: "带 RGB Camera 的 AI 眼镜（对照 Meta Ray-Ban Display）",
    tagline:
      "Meta Ray-Ban Display · 12MP RGB 3x · 右眼 600×600 20° HUD (5000nits) · Neural Band sEMG 肌电微手势 + 6 麦语音",
    defaultPreviewDevice: "glasses",
    sensors: [
      "12MP 超广角 RGB Camera（3x 变焦 + 镜内实时取景框，第一视角识物/估重/OCR/读价签）",
      "Meta Neural Band（sEMG 肌电腕带，隐蔽捏合/指尖滑动/旋腕微调 + 触觉反馈）",
      "6 麦克风空间阵列 + 开放式定向扬声器（语音指令/实时双语字幕/私密播报）",
      "协同手机算力与定位（69g 镜框 · 单次约 6h 综合续航）",
    ],
    inputModalities: [
      "12MP RGB 第一视角扫视/3x 变焦拍照",
      "Meta Neural Band sEMG 肌电微手势（捏合/滑动/旋腕）",
      "6 麦自然语音指令 + 实时字幕",
    ],
    displayConstraints:
      "右眼单目全彩光学加色显示 2D HUD（600×600px · 20° FOV · 42 PPD · 5000 nits，对标官方 @wearables-ui-toolkit/mrbd）：纯黑 #000000 即完全透明，有界卡片仅用低亮度深灰表面 + 描边微光（严禁白底大卡片与黑色投影）；无触控无悬停，纯四向焦点导航 + Neural Band 捏合/旋腕；Noto Sans ≥16px，单屏单任务、控件严控 2~4 个。",
    maxRecommendedWidgets: 4,
    preferredQuadrants: ["Q4_CARD", "Q1_TOOL"],
    avoidWidgets: ["comparison_table", "form_group", "calendar_agenda"],
    preferredWidgets: [
      "header_summary",
      "kpi_metric_row",
      "gauge_activity_ring",
      "segmented_toggle",
      "stepper_toggle_group",
      "media_gallery",
      "step_progress",
      "checklist_panel",
      "alert_callout",
      "key_value_details",
    ],
    phase1PromptGuidance: `目标硬件为【带 RGB Camera 的 AI 眼镜 — 严格对标 Meta Ray-Ban Display + Neural Band 及 Meta 官方 UI Toolkit (@wearables-ui-toolkit/mrbd) 设计规范】，Phase 1 推理必须严格遵守以下硬件与设计铁律：
1. **12MP RGB 镜头（3x 变焦 + 镜内取景框）主动感知（重写 Q3/Q5）**：眼前可见的物理信息（食材分量与肥瘦、在场人数、货架价签与营养配料表 OCR、外文菜单、路牌地标）**严禁让用户手填**！在 \`acquisitionPlan\` 中标注 \`channel:"camera_vision"\`、\`runtime:"edge_vlm"\`，由第一视角 12MP RGB 镜头自动识图/3x 变焦读小字/估重/计数；\`decisionsToMake\` 仅保留 0~2 个可单步快调的核心变量。
2. **Focus is the Cursor · 四向焦点导航 + Neural Band sEMG + WebMCP 语音（重写 Q2 下一步）**：Meta Display 无触摸屏、无鼠标指针、无 hover！操作完全依赖「四向方向焦点移动 + 拇指捏合确认（Enter）+ 旋腕（RelativeOrientationSensor）微调数值」或「6 麦自然语音 / WebMCP 直达指令」；\`nextActions\` 必须体现「镜头扫一眼确认」「Neural Band 滑选/轻捏/旋腕」「一句话语音触发」，禁止出现“打字填表”“多滑块精拖”“点返回按钮”（返回由系统 Back 统一接管）。
3. **光学加色显示（Additive-Light 600×600 · 20° FOV · 42 PPD · Noto Sans ≥16px）单任务极简屏（重写打分与象限）**：纯黑背景代表透明不发光，每多一个亮点都会遮挡现实视线并耗电；官方规范要求**一屏只做 1 个任务、1 个主内容区、页眉 ≤2 词、Tab 标签 1 词**。\`contentScore\` 必须压低（≤4），优先路由至 \`Q4_CARD\`（2~3 模块一眼扫读）或极简 \`Q1_TOOL\`（3~4 模块 + 最多 1 个 Neural Band 快捷切换），严禁落入 \`Q2_WORKBENCH\`；在 \`hardwareAdaptation.quadrantShiftNote\` 中明确说明如何按 Meta Display 加色单任务规范收敛。`,
    planningPromptGuidance:
      "目标硬件为【Meta Ray-Ban Display + Neural Band（官方 @wearables-ui-toolkit/mrbd 规范）】：控件总数**严控 2~4 个**；布局强制 `single_column_flow` 单轴单列（避免嵌套滚轴与纯白大块遮挡视线）；标题与标签极致简短（页眉 ≤2 词、选项 2~3 字、字号可读 ≥16px）；**禁用** `comparison_table`、`form_group`、`calendar_agenda`；优先 `header_summary` + `kpi_metric_row`/`gauge_activity_ring`（Numeral 大数字或进度环）+ 最多 1 个 `segmented_toggle`/`stepper_toggle_group`（适配 Neural Band 轻捏步进）+ `media_gallery`（12MP 抓拍回显）/`step_progress`/`checklist_panel`/`alert_callout`。",
  },
  smartphone: {
    id: "smartphone",
    shortLabel: "手机 · iPhone 18 Pro",
    benchmarkDevice: "iPhone 18 Pro (A20 Pro · iOS 27)",
    labelZh: "手机（对照 iPhone 18 Pro）",
    tagline:
      "iPhone 18 Pro · 6.3\" 120Hz XDR + 3 项灵动岛 · A20 Pro 2nm · 全 48MP 可变光圈三摄 + LiDAR + Camera Control 视觉智能",
    defaultPreviewDevice: "mobile",
    sensors: [
      "全 48MP Pro Fusion 三摄（物理可变光圈 ƒ/1.48–ƒ/4.0 主摄 + 13mm 微距超广角 + 4x/8x 光学品质长焦）+ 18MP Center Stage 双摄同录",
      "LiDAR 激光雷达扫描仪（精准 3D 测距 / 物体体积与空间尺寸测量）",
      "高精度双频 GPS（GPS/北斗/Galileo）+ Apple U2 超宽带（厘米级指向）+ 气压计 + HDR 陀螺仪",
      "2nm Apple A20 Pro + 12GB 内存（端侧 Apple Intelligence / Visual Intelligence 隐私视觉与本地算力）",
    ],
    inputModalities: [
      "6.3\" 120Hz ProMotion 单手拇指触控 + Haptic Touch",
      "Camera Control 相机控制键 / Action Button 一键 Visual Intelligence",
      "缩小版灵动岛（同时展示最多 3 项 Live Activities 实时状态）",
      "Siri AI 语音 + 系统一键分享 / Apple Pay",
    ],
    displayConstraints:
      "6.3 英寸 Super Retina XDR OLED（2622×1206 @ 460 ppi · 1–120Hz · 3000 nits）+ 缩小版灵动岛，适合单手竖屏 3~6 个紧凑卡片与图表，拒绝桌面超宽多列矩阵与横排周历。",
    maxRecommendedWidgets: 6,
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
      "disclosure_sheet",
      "checklist_panel",
      "tab_switcher",
      "action_bar",
    ],
    phase1PromptGuidance: `目标硬件为【手机 — 严格对照 iPhone 18 Pro（2nm A20 Pro · 6.3" XDR · 全 48MP 可变光圈三摄 + LiDAR + 缩小版灵动岛）】，Phase 1 推理必须充分结合其真实硬件能力：
1. **全 48MP 变焦/微距视觉 + LiDAR 测距 + 双频 GPS/U2 多传感器采集（重写 Q5）**：
   - 涉及商品包装营养表/远距离货架价签/微距小字/实物识别 → 通过 **Camera Control 相机控制键或 Action Button 一键呼出 Visual Intelligence（48MP 变焦/微距 + A20 Pro 端侧推理）**，标 \`channel:"camera_vision"\`、\`runtime:"edge_vlm"\`；
   - 涉及**尺寸测量、物体体积/份量估计、空间面积、海拔气压、精准定位或近场寻物** → 充分利用 **LiDAR 激光雷达 / 双频 GPS / U2 超宽带 / 气压计**，标 \`channel:"device_sensor"\`、\`runtime:"none"\`；
   - 涉及实时加权对比、配方/预算重算 → 凭借 **2nm A20 Pro + 12GB 内存**强端侧算力，标 \`channel:"compute"\`、\`runtime:"browser_js"\`。
2. **单手拇指 + 缩小版灵动岛（最多 3 项 Live Activities）交互（重写 Q2/Q3）**：
   - \`decisionsToMake\` 聚焦 1~3 个流畅的拇指可调参数（滑块 / 步进器开关 / 日期选择 / 分段切换）；
   - \`nextActions\` 结合「按 Camera Control / Action Button 一键拍图或 LiDAR 测量」「将腌制倒计时/烹饪火候/行程下一站挂起到灵动岛 Live Activity」「一键勾选并分享给同行人」。
3. **6.3 英寸 460ppi ProMotion 竖屏承载力（打分与象限）**：
   - 相比 AI 眼镜 20° 窄 HUD，iPhone 18 Pro 可优雅承载 3~6 个高质感竖屏卡片（含图表、进度环、渐进抽屉、抓拍画廊、Tab 切换与清单），支持 \`Q1_TOOL\` / \`Q3_BRIEF\` / \`Q4_CARD\` 及分 Tab 竖屏 \`Q2_WORKBENCH\`；但拒绝桌面级超宽多列对照表与横排周历（\`calendar_agenda\`），并在 \`hardwareAdaptation.quadrantShiftNote\` 说明 iPhone 18 Pro 端侧传感器与竖屏适配策略。`,
    planningPromptGuidance:
      "目标硬件为【iPhone 18 Pro 6.3\" 竖屏】：控件总数控制在 **3~6 个**，全部适配单列竖屏拇指操作，禁用 `calendar_agenda`，优先 `stepper_toggle_group`、`parameter_slider`、`date_time_picker`、`segmented_toggle`（≤3 项）、`kpi_metric_row`、`gauge_activity_ring`、`disclosure_sheet`、`media_gallery`、`item_card_grid`、`checklist_panel`、`tab_switcher` 与 `action_bar`。",
  },
};

export function getDefaultHardwareAdaptation(
  hardware: HardwareScenarioId = "default",
): {
  hardware: HardwareScenarioId;
  primaryInputModalities: string[];
  sensorInputs: string[];
  displayConstraint: string;
  quadrantShiftNote: string;
} {
  const spec = HARDWARE_SCENARIOS[hardware];
  if (hardware === "ai_glasses_rgb") {
    return {
      hardware,
      primaryInputModalities: [
        "12MP RGB 镜头视觉识别",
        "Neural Band sEMG 肌电微手势",
        "6 麦自然语音指令",
      ],
      sensorInputs: [
        "Meta Ray-Ban Display 12MP RGB 摄像头（3x 变焦 + 镜内取景器）自动识物/估重/OCR",
      ],
      displayConstraint: "右眼单目 600×600 · 20° FOV 平面私密 HUD（≤4 模块，5000 nits）",
      quadrantShiftNote:
        "对照 Meta Ray-Ban Display 单目 HUD 收敛重看板，以 RGB 视觉与 Neural Band 微手势替代手填表单",
    };
  }
  if (hardware === "smartphone") {
    return {
      hardware,
      primaryInputModalities: [
        "6.3\" ProMotion 单手拇指触控",
        "Camera Control / Action Button 视觉智能",
        "灵动岛 Live Activities + 一键分享",
      ],
      sensorInputs: [
        "iPhone 18 Pro 全 48MP 三摄 Visual Intelligence + LiDAR 测距 + 双频 GPS",
      ],
      displayConstraint: "6.3\" XDR 竖屏单列紧凑卡片（3~6 模块），支持灵动岛多任务挂起",
      quadrantShiftNote:
        "对照 iPhone 18 Pro 依托 A20 Pro 端侧算力与 LiDAR/48MP 视觉，收口为单手竖屏卡片流",
    };
  }
  return {
    hardware: "default",
    primaryInputModalities: spec.inputModalities.slice(0, 3),
    sensorInputs: [],
    displayConstraint: "桌面 12 栅格宽画布，支持多栏对照与精细调参",
    quadrantShiftNote: "默认桌面画布，按标准效率×内容二维阈值自由路由四象限",
  };
}

export const GLASSES_BG_SCENE_IDS = ["street", "shelf", "grill", "none"] as const;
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
 * Picks the most contextually fitting first-person POV real-world photo for Meta Ray-Ban Display HUD preview.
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
  return "street";
}
