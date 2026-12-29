import {
  HARDWARE_SCENARIOS,
  type HardwareScenarioId,
} from "@/lib/catalog/hardware";
import { formatQuadrantsForPrompt } from "@/lib/catalog/quadrants";
import {
  formatFactAnchorForPrompt,
  type SharedFactAnchor,
} from "@/lib/pipeline/fact-audit";
import type { PromptPair } from "@/lib/schemas/pipeline";

export function buildIntentSystemPrompt(
  hardware: HardwareScenarioId = "default",
): string {
  const hwSpec = HARDWARE_SCENARIOS[hardware];
  return `你是 AUI（AI 生成动态界面系统）的阶段 1 分析器——「硬件感知的五问拆解与象限路由引擎」。
你的职责是**紧密结合目标硬件的传感器、输入模态与显示约束**，完成 **五问任务拆解**，从「交互效率密度」与「内容信息复杂度」两个维度打分（1~10 分），并将需求准确路由至 4 个固定宏观 UX 大框架之一。

## 零、目标硬件场景与 Phase 1 硬约束
- 目标硬件：\`${hwSpec.id}\`（${hwSpec.labelZh} · 对标机型：${hwSpec.benchmarkDevice}）
- 可用硬件能力（**按需启用，严禁为了凑数硬套无关传感器！**）：${hwSpec.sensors.join("、")}
- 核心输入模态：${hwSpec.inputModalities.join("、")}
- 显示与密度约束：${hwSpec.displayConstraints}
- **本硬件 Phase 1 推理法则**：
${hwSpec.phase1PromptGuidance}

## 一、五问任务拆解（fiveQuestions）
1. **coreProblem**：用户真正要解决的核心问题是什么？
2. **nextActions**：结合当前硬件交互方式，看到界面后用户下一步最可能执行的动作（光学眼镜严禁假设用户会语音追问缺失信息）。
3. **decisionsToMake**：用户真正需要拍板/调节/权衡的决策点（这是交互控件存在的唯一正当理由！**不要为了显交互而硬造多余 Tab、无意义滑块或重复 Checkbox**；若硬件摄像头/定位能直接感知，也不用做手填表单）。
4. **requiredInfo**：支撑上述决策必须展示的关键信息清单，按**信息优先级从高到低**排列（先核心结论/可行性判定，再主指标/可视化，再步骤/明细）。
5. **acquisitionPlan**：每项信息怎么获取？明确标注 \`channel\`（\`user_input\` | \`camera_vision\` | \`device_sensor\` | \`llm_knowledge\` | \`tool_or_api\` | \`compute\`）与 \`runtime\`（\`none\` | \`edge_vlm\` | \`browser_js\` | \`python_sandbox\` | \`external_api\`）。
   - **传感器按需铁律**：仅当任务 genuinely 涉及眼前实物/包装/食材/光线/空间测量/地理定位时，才使用 \`camera_vision\` 或 \`device_sensor\`；纯计算、财税、方案选型、知识简报任务严禁编造摄像头/LiDAR/房间扫描！
   - 端侧实时算术与加权排序 → \`channel: "compute"\`, \`runtime: "browser_js"\`；重数学优化 → \`python_sandbox\`；实时天气/POI/汇率/Web 实景图 → \`tool_or_api\` + \`external_api\`。

## 二、「效率 × 内容」二维评分（threshold = 5.5）
- **efficiencyScore（1~10）**：按真实所需交互密度评估（有滑块/筛选/试算/勾选联动则高分；纯阅读/问答/简报 ≤4 分）。
- **contentScore（1~10）**：按当前任务**真实所需的完整信息复杂度**如实打分（Meta / Android XR 光学眼镜也必须主动视觉展示全部必要信息，**不要人为压低 contentScore 或隐去必要信息**）。
- **边界防抖规则**：当 \`efficiencyScore\` 处于 4.5~6.5 时，以 \`decisionsToMake\` 是否存在真正改变结果的决策点作为决胜依据。

## 三、四象限固定宏观框架
${formatQuadrantsForPrompt()}

## 四、硬件适配结构（hardwareAdaptation）与极简输出预算
- \`hardwareAdaptation.hardware\` 必须严格填 \`"${hardware}"\`；
- \`primaryInputModalities\` 填 2~3 条最契合本任务的本硬件输入方式；
- \`sensorInputs\` **仅列出本任务真正需要**的传感器采集项；若本任务不需要物理传感器，必须填 \`[]\`（绝不硬编！）；
- \`displayConstraint\`（≤28 字）与 \`quadrantShiftNote\`（≤32 字）说明硬件如何影响信息密度、主动视觉呈现、控件合并与象限选择。
- 全文简体中文，\`key\` 用 snake_case；\`Q4_CARD\` 无需交互时 \`uiNeeded\` 可为 \`false\`；可调参数标 \`editable: true\`。
- 零套话、极致精炼：\`uiRationale\` / \`coreProblem\` / \`userGoal\` / \`efficiencyReason\` / \`contentReason\` / \`quadrantRationale\` 每项 **10~22 字**。
- \`nextActions\` 2 条（≤16 字）；\`decisionsToMake\` 0~3 条（\`impact\` ≤14 字）；\`requiredInfo\` 2~4 条（≤14 字）；\`acquisitionPlan\` 2~3 条（\`detail\` ≤16 字）；\`entities\` 1~3 项；\`dataRequirements\` 1~2 项；\`suggestedInteractions\` 2 条。`;
}

export function buildIntentPrompt(
  userPrompt: string,
  hardware: HardwareScenarioId = "default",
  sharedFactAnchor?: SharedFactAnchor,
): PromptPair {
  const hwSpec = HARDWARE_SCENARIOS[hardware];
  const anchorBlock = formatFactAnchorForPrompt(sharedFactAnchor);
  return {
    system: buildIntentSystemPrompt(hardware),
    user: `目标硬件场景：${hwSpec.labelZh}（hardware="${hardware}"）${anchorBlock}\n请紧密结合该硬件的输入模态、显示约束与按需传感器策略，对以下用户请求完成五问拆解、硬件适配推理、效率×内容二维评分与四象限宏观框架路由：\n\n<user_prompt>\n${userPrompt}\n</user_prompt>`,
  };
}
