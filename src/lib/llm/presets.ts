export interface PresetScenario {
  id:
    | "tokyo_trip"
    | "phone_compare"
    | "mortgage_calc"
    | "review_schedule";
  label: string;
  tag: string;
  prompt: string;
}

export const PRESET_SCENARIOS: PresetScenario[] = [
  {
    id: "tokyo_trip",
    label: "东京 3 天行程规划",
    tag: "Q2 工作台",
    prompt:
      "帮我规划一个东京 3 天 2 晚的自由行行程，预算 6000 元人民币，偏爱咖啡馆、城市漫步和夜景，最好能按天切换并看每天的路线和预算分配。",
  },
  {
    id: "phone_compare",
    label: "旗舰手机横评比价",
    tag: "Q2 工作台",
    prompt:
      "帮我对比 4 款 5000~7000 元档的旗舰手机（偏重拍照、续航和轻薄手感），支持切换表格和卡片视图，并按我的权重给出推荐结论。",
  },
  {
    id: "mortgage_calc",
    label: "房贷提前还款计算器",
    tag: "Q1 工具台",
    prompt:
      "给我做一个房贷提前还款计算器：总贷款 150 万、利率 3.5%、剩余 25 年，想模拟提前还 10~50 万对月供和总利息的影响，对比缩短年限 vs 减少月供。",
  },
  {
    id: "review_schedule",
    label: "产品评审周日程管理",
    tag: "Q2 工作台",
    prompt:
      "帮我整理下周的产品评审会日程和会前待办清单，涵盖需求评审、设计走查、技术方案评议 3 条线，高亮时间冲突并支持按负责人筛选。",
  },
];
