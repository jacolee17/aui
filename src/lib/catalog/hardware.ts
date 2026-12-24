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
    labelZh: "默认（桌面 / 通用 Web）",
    tagline: "桌面宽屏 12 栅格 · 键鼠精确调参 · 全象限自由发挥",
    defaultPreviewDevice: "desktop",
    sensors: ["键鼠输入", "本地浏览器算力"],
    inputModalities: ["键盘输入", "鼠标精准拖拽", "多标签切换"],
    displayConstraints: "宽屏多栏画布（12 栅格），适合左参右果、对比矩阵与多图表并排。",
    maxRecommendedWidgets: 10,
    preferredQuadrants: ["Q1_TOOL", "Q2_WORKBENCH", "Q3_BRIEF", "Q4_CARD"],
    avoidWidgets: [],
    preferredWidgets: [],
    phase1PromptGuidance:
      "目标硬件为【默认桌面 Web】：支持宽屏多栏布局、滑块精细调参、多维对照表与长结构阅读，按标准 2×2 象限打分即可，无需假设前置视觉摄像头。",
    planningPromptGuidance:
      "目标硬件为【默认桌面 Web】：按桌面 12 栅格正常排布，支持左参右果、对比表与复合工作台。",
  },
  ai_glasses_rgb: {
    id: "ai_glasses_rgb",
    shortLabel: "AI 眼镜 · RGB",
    labelZh: "带 RGB Camera 的 AI 眼镜",
    tagline: "第一视角 RGB 视觉感知 · 语音+镜腿免手操作 · 窄视场 HUD 轻卡（≤4 模块）",
    defaultPreviewDevice: "glasses",
    sensors: [
      "第一视角 RGB Camera（物体识别/估重/OCR/人数计数）",
      "语音麦克风 + 定向播报",
      "镜腿轻点/前后滑动",
      "IMU 姿态 + GPS",
    ],
    inputModalities: ["第一视角 RGB 拍照/扫视", "自然语音指令", "镜腿轻点/滑动切换"],
    displayConstraints:
      "窄视场光学平视 HUD，不能遮挡真实视野、禁止键鼠式表单与宽表格滚动；必须一眼扫读（Glanceable），控件严控在 2~4 个以内。",
    maxRecommendedWidgets: 4,
    preferredQuadrants: ["Q4_CARD", "Q1_TOOL"],
    avoidWidgets: ["comparison_table", "form_group", "calendar_agenda"],
    preferredWidgets: [
      "header_summary",
      "kpi_metric_row",
      "segmented_toggle",
      "step_progress",
      "checklist_panel",
      "alert_callout",
      "key_value_details",
    ],
    phase1PromptGuidance: `目标硬件为【带 RGB Camera 的 AI 眼镜（第一视角 HUD 穿戴端）】，Phase 1 推理必须严格结合以下硬件特性：
1. **RGB Camera 主动感知（大幅重写 Q3 决策点与 Q5 获取方式）**：凡是眼前可见的物理信息（如人数、食材/羊肉分量与肥瘦、商品配料表/价签、外文菜单、环境天气、设备状态、路线地标），**禁止让用户手填表单**！在 \`acquisitionPlan\` 中标注 \`channel:"camera_vision"\`、\`runtime:"edge_vlm"\`，明确由第一视角 RGB 摄像头自动识图/估重/OCR/计数；\`decisionsToMake\` 只保留 0~2 个可用「语音一句或镜腿左右滑」快调的关键变量。
2. **解放双手与语音优先（重写 Q2 下一步）**：用户双手常被占用（烹饪/逛街/出行/检修），\`nextActions\` 必须是「镜头扫一眼确认」「语音微调」「按步骤语音播报/镜腿勾选」，绝不能写“填写表单”“拖动多个复杂滑块”。
3. **窄视场安全与象限收敛（重写效率×内容打分）**：HUD 严禁高信息密度大工作台！\`contentScore\` 应克制压低（尽量 ≤5），优先路由至 \`Q4_CARD\`（抬头微卡片）或极简 \`Q1_TOOL\`（最多 1~2 个镜腿/语音快调控件 + 核心 KPI/步骤/预警），杜绝 \`Q2_WORKBENCH\` 重后台感；在 \`hardwareAdaptation.quadrantShiftNote\` 中明确说明为何按眼镜端收敛。`,
    planningPromptGuidance:
      "目标硬件为【带 RGB Camera 的 AI 眼镜 HUD】：控件总数**严控 2~4 个**；布局仅用 `single_column_flow` 单栏堆叠；**禁用** `comparison_table`、`form_group`、`calendar_agenda`；优先 `header_summary` + `kpi_metric_row` + 最多 1 个 2~3 项短标签 `segmented_toggle`（镜腿切换）+ `step_progress`/`checklist_panel`/`alert_callout`。",
  },
  smartphone: {
    id: "smartphone",
    shortLabel: "手机",
    labelZh: "手机（单手竖屏移动端）",
    tagline: "单手拇指竖屏 · 后置拍照/OCR + GPS 定位 · 轻量卡片与一键勾选分享",
    defaultPreviewDevice: "mobile",
    sensors: [
      "后置 RGB 相机（拍照识图/扫码/OCR）",
      "GPS 实时定位 + LBS",
      "语音输入 + 触屏手势",
      "剪贴板/系统分享",
    ],
    inputModalities: ["单手拇指触控", "拍照识图/扫码", "语音快捷录入", "底部滑块与胶囊切换"],
    displayConstraints:
      "390px 竖屏单列为主，适合碎片化移动场景与拇指操作；拒绝宽屏多列复杂矩阵，控件控制在 3~6 个紧凑卡片。",
    maxRecommendedWidgets: 6,
    preferredQuadrants: ["Q1_TOOL", "Q4_CARD", "Q3_BRIEF", "Q2_WORKBENCH"],
    avoidWidgets: ["calendar_agenda"],
    preferredWidgets: [
      "header_summary",
      "parameter_slider",
      "segmented_toggle",
      "kpi_metric_row",
      "item_card_grid",
      "checklist_panel",
      "tab_switcher",
      "action_bar",
    ],
    phase1PromptGuidance: `目标硬件为【手机（单手竖屏移动终端）】，Phase 1 推理必须结合以下硬件特性：
1. **移动传感器提效（Q5 获取方式）**：涉及位置/天气/路线/周边时优先用 \`channel:"device_sensor"\`（GPS 定位自动获取，免手输城市）；涉及实物估重/商品比价/票据识别时，可结合 \`channel:"camera_vision"\`、\`runtime:"edge_vlm"\`（随手拍一张识别）降低手机打字成本。
2. **单手拇指与碎片化场景（Q2/Q3）**：用户常在采购、通勤或旅行途中单手操作，\`decisionsToMake\` 聚焦 1~3 个高频拇指可调参数（滑块/短选项胶囊），\`nextActions\` 强调「一键勾选采购清单」「切换标签速览」「复制/分享给同行人」。
3. **竖屏信息克制（打分与象限）**：避免桌面端超宽多列对照表或 8~10 控件重型看板，中等以上复杂任务收口为分 Tab 竖屏工作台或紧凑 Q1 工具卡，并在 \`hardwareAdaptation.quadrantShiftNote\` 中说明移动端单列适配策略。`,
    planningPromptGuidance:
      "目标硬件为【手机竖屏】：控件总数建议控制在 **3~6 个**，所有控件适配 390px 单列竖屏阅读，避免超宽多列复杂表格，优先 `parameter_slider`、`segmented_toggle`（≤3 项）、`kpi_metric_row`、`item_card_grid`、`checklist_panel` 与 `action_bar`。",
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
      primaryInputModalities: ["RGB 镜头视觉识别", "自然语音指令", "镜腿滑动确认"],
      sensorInputs: ["第一视角 RGB 摄像头自动识别眼前物体/份量/文字"],
      displayConstraint: "窄视场 HUD 一眼扫读，严控 2~4 个轻量高对比模块",
      quadrantShiftNote: "眼镜端收敛重型工作台为 HUD 微卡/单步快调，以视觉采集替代手填表单",
    };
  }
  if (hardware === "smartphone") {
    return {
      hardware,
      primaryInputModalities: ["单手拇指触控", "拍照识图/GPS", "快捷勾选分享"],
      sensorInputs: ["后置相机拍照识别与 GPS 定位辅助"],
      displayConstraint: "390px 竖屏单列堆叠，紧凑 3~6 模块便于拇指操作",
      quadrantShiftNote: "手机端避免宽屏多列矩阵，强调单手调参与一键勾选/复制分享",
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
