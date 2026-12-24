import { z } from "zod";
import { HARDWARE_SCENARIO_IDS } from "@/lib/catalog/hardware";
import { QUADRANT_IDS } from "@/lib/catalog/quadrants";

export const PRIMARY_INTENTS = [
  "plan_itinerary",
  "compare_options",
  "calculate_simulate",
  "schedule_organize",
  "explore_information",
  "collect_input",
  "track_monitor",
  "general_answer",
] as const;

export const INTERACTION_MODES = [
  "interactive_tool",
  "comparison_decision",
  "exploratory_view",
  "step_by_step_flow",
  "summary_card",
] as const;

export const COMPLEXITY_LEVELS = ["simple", "medium", "complex"] as const;

export const DATA_SOURCES = [
  "user_input",
  "llm_knowledge",
  "mock_or_api",
] as const;

export const ACQUISITION_CHANNELS = [
  "user_input",
  "camera_vision",
  "device_sensor",
  "llm_knowledge",
  "tool_or_api",
  "compute",
] as const;

export const COMPUTE_RUNTIMES = [
  "none",
  "edge_vlm",
  "browser_js",
  "python_sandbox",
  "external_api",
] as const;

export const IntentEntitySchema = z.object({
  key: z.string().min(1).describe("英文字段标识，snake_case"),
  label: z.string().min(1).describe("中文展示名称"),
  value: z.string().min(1).describe("从用户输入提取或合理推断的默认值"),
  editable: z.boolean().describe("用户是否可能在生成的 UI 中动态修改该参数"),
});

export const DataRequirementSchema = z.object({
  name: z.string().min(1).describe("所需数据项名称"),
  source: z.enum(DATA_SOURCES).describe("数据来源类型"),
  description: z.string().min(1).describe("数据用途与字段说明"),
});

export const DecisionToMakeSchema = z.object({
  key: z.string().min(1).describe("决策变量英文标识"),
  question: z.string().min(1).describe("用户需要拍板的关键问题"),
  optionsOrRange: z.string().min(1).describe("可选方案或参数取值范围"),
  impact: z.string().min(1).describe("该决策会影响哪些结果或组件"),
});

export const AcquisitionPlanItemSchema = z.object({
  infoName: z.string().min(1).describe("需要获取的信息项名称"),
  channel: z.enum(ACQUISITION_CHANNELS).describe("信息获取渠道"),
  runtime: z.enum(COMPUTE_RUNTIMES).describe("执行运行时"),
  detail: z.string().min(1).describe("获取方法或计算说明"),
});

export const FiveQuestionsSchema = z.object({
  coreProblem: z.string().min(1).describe("Q1: 用户真正要解决的核心问题"),
  nextActions: z
    .array(z.string().min(1))
    .min(1)
    .describe("Q2: 看到界面后用户下一步要做什么"),
  decisionsToMake: z
    .array(DecisionToMakeSchema)
    .describe("Q3: 用户需要确定或权衡的决策点（驱动交互控件）"),
  requiredInfo: z
    .array(z.string().min(1))
    .min(1)
    .describe("Q4: 支撑决策需要呈现的关键信息"),
  acquisitionPlan: z
    .array(AcquisitionPlanItemSchema)
    .min(1)
    .describe("Q5: 每类信息怎么获取以及由谁计算"),
});

export const QuadrantAssessmentSchema = z.object({
  efficiencyScore: z
    .number()
    .min(1)
    .max(10)
    .describe("交互效率密度评分（1~10），越高越需要调参/筛选/试算/操作"),
  efficiencyReason: z.string().min(1).describe("交互效率打分依据"),
  contentScore: z
    .number()
    .min(1)
    .max(10)
    .describe("内容信息复杂度评分（1~10），越高越需要多维对比/长结构阅读"),
  contentReason: z.string().min(1).describe("内容复杂度打分依据"),
  quadrant: z.enum(QUADRANT_IDS).describe("路由落点象限 ID"),
  quadrantRationale: z.string().min(1).describe("锁定该象限大框架的理由"),
});

export const HardwareAdaptationSchema = z.object({
  hardware: z
    .enum(HARDWARE_SCENARIO_IDS)
    .describe("目标硬件场景 ID（default / ai_glasses_rgb / smartphone）"),
  primaryInputModalities: z
    .array(z.string().min(1))
    .min(1)
    .describe("该硬件最适配的核心输入/交互模态"),
  sensorInputs: z
    .array(z.string().min(1))
    .describe("由硬件传感器自动采集、替代用户手填的信息项（默认桌面可为空数组）"),
  displayConstraint: z
    .string()
    .min(1)
    .describe("该硬件的显示与信息密度硬约束摘要"),
  quadrantShiftNote: z
    .string()
    .min(1)
    .describe("硬件特性如何影响本次效率×内容打分或象限/交互形态收敛"),
});

export const IntentResultSchema = z.object({
  uiNeeded: z
    .boolean()
    .describe("该请求是否适合生成动态交互 UI，而非纯文本回答"),
  uiRationale: z.string().min(1).describe("为什么需要或不需要动态 UI 的判断依据"),
  primaryIntent: z.enum(PRIMARY_INTENTS).describe("核心任务意图分类"),
  taskDomain: z.string().min(1).describe("业务领域，例如：旅行规划、消费决策、金融试算、团队协作"),
  taskTitle: z.string().min(1).describe("简洁的动态界面标题"),
  userGoal: z.string().min(1).describe("一句话总结用户最终要达成的目标"),
  interactionMode: z.enum(INTERACTION_MODES).describe("主交互范式"),
  complexity: z.enum(COMPLEXITY_LEVELS).describe("任务与界面复杂度"),
  fiveQuestions: FiveQuestionsSchema.describe("五问任务拆解结果"),
  quadrantAssessment: QuadrantAssessmentSchema.describe("效率×内容二维评分与象限路由"),
  hardwareAdaptation: HardwareAdaptationSchema.describe("目标硬件特性与 Phase 1 交互/感知/象限适配推理"),
  entities: z.array(IntentEntitySchema).describe("从 prompt 提取的关键实体与约束参数"),
  dataRequirements: z.array(DataRequirementSchema).describe("界面运行所需的数据清单"),
  suggestedInteractions: z
    .array(z.string().min(1))
    .min(1)
    .describe("建议提供给用户的核心交互动作"),
});

export type PrimaryIntent = (typeof PRIMARY_INTENTS)[number];
export type InteractionMode = (typeof INTERACTION_MODES)[number];
export type ComplexityLevel = (typeof COMPLEXITY_LEVELS)[number];
export type AcquisitionChannel = (typeof ACQUISITION_CHANNELS)[number];
export type ComputeRuntime = (typeof COMPUTE_RUNTIMES)[number];
export type DecisionToMake = z.infer<typeof DecisionToMakeSchema>;
export type AcquisitionPlanItem = z.infer<typeof AcquisitionPlanItemSchema>;
export type FiveQuestions = z.infer<typeof FiveQuestionsSchema>;
export type QuadrantAssessment = z.infer<typeof QuadrantAssessmentSchema>;
export type HardwareAdaptation = z.infer<typeof HardwareAdaptationSchema>;
export type IntentEntity = z.infer<typeof IntentEntitySchema>;
export type DataRequirement = z.infer<typeof DataRequirementSchema>;
export type IntentResult = z.infer<typeof IntentResultSchema>;
