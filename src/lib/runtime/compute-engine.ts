import type {
  ComputeProfile,
  StateEntry,
  WidgetDataEntry,
} from "@/lib/schemas/runtime";
import type { WidgetSpec } from "@/lib/schemas/widgets";
import { buildStatePerturbations, executeDynamicCompute } from "./dynamic-compute";

export function parseStateMap(entries: StateEntry[]): Record<string, unknown> {
  const map: Record<string, unknown> = {};
  for (const entry of entries) {
    try {
      map[entry.key] = JSON.parse(entry.valueJson);
    } catch {
      map[entry.key] = entry.valueJson;
    }
  }
  return map;
}

export function parseWidgetDataMap(
  entries: WidgetDataEntry[],
): Record<string, Record<string, unknown>> {
  const map: Record<string, Record<string, unknown>> = {};
  for (const entry of entries) {
    try {
      const parsed: unknown = JSON.parse(entry.payloadJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        map[entry.widgetId] = parsed as Record<string, unknown>;
      }
    } catch {
      // skip invalid JSON entries safely
    }
  }
  return map;
}

function num(val: unknown, fallback: number): number {
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function str(val: unknown, fallback: string): string {
  return typeof val === "string" && val.length > 0 ? val : fallback;
}

function fmtWan(val: number): string {
  return `${(val / 10000).toFixed(2)} 万`;
}

function fmtYuan(val: number): string {
  return `¥${Math.round(val).toLocaleString("zh-CN")}`;
}

/**
 * China annual comprehensive IIT 7-bracket progressive table (taxable income in CNY).
 */
export function computeAnnualComprehensiveTax(taxable: number): number {
  const t = Math.max(0, taxable);
  const brackets: Array<[number, number, number]> = [
    [36000, 0.03, 0],
    [144000, 0.1, 2520],
    [300000, 0.2, 16920],
    [420000, 0.25, 31920],
    [660000, 0.3, 52920],
    [960000, 0.35, 85920],
    [Infinity, 0.45, 181920],
  ];
  for (const [limit, rate, quick] of brackets) {
    if (t <= limit) return Math.max(0, t * rate - quick);
  }
  return 0;
}

/**
 * China year-end bonus separate taxation (monthly-average quick-deduction table, CNY).
 */
export function computeSeparateBonusTax(bonus: number): number {
  const b = Math.max(0, bonus);
  if (b === 0) return 0;
  const avg = b / 12;
  const brackets: Array<[number, number, number]> = [
    [3000, 0.03, 0],
    [12000, 0.1, 210],
    [25000, 0.2, 1410],
    [35000, 0.25, 2660],
    [55000, 0.3, 4410],
    [80000, 0.35, 7160],
    [Infinity, 0.45, 15160],
  ];
  for (const [limit, rate, quick] of brackets) {
    if (avg <= limit) return Math.max(0, b * rate - quick);
  }
  return 0;
}

function computeBonusTaxData(
  state: Record<string, unknown>,
  base: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const annualSalary = num(state.annualSalary, 300000);
  const bonusAmount = num(state.bonusAmount, 120000);
  const deduction = num(state.deduction, 36000);
  const standardBase = 60000;

  const salaryTaxable = Math.max(0, annualSalary - standardBase - deduction);
  const separateSalaryTax = computeAnnualComprehensiveTax(salaryTaxable);
  const separateBonusTax = computeSeparateBonusTax(bonusAmount);
  const totalSeparate = separateSalaryTax + separateBonusTax;

  const combinedTaxable = Math.max(
    0,
    annualSalary + bonusAmount - standardBase - deduction,
  );
  const totalCombined = computeAnnualComprehensiveTax(combinedTaxable);

  const recommendSeparate = totalSeparate <= totalCombined;
  const saved = Math.abs(totalCombined - totalSeparate);
  const bestTax = Math.min(totalSeparate, totalCombined);
  const netBonusEstimate =
    bonusAmount - (recommendSeparate ? separateBonusTax : totalCombined - separateSalaryTax);

  return {
    ...base,
    w_kpis: {
      metrics: [
        {
          label: "推荐方式",
          value: recommendSeparate ? "单独计税" : "并入综合",
          delta: recommendSeparate ? "税负更优" : "免跳档更省",
          tone: "accent",
        },
        {
          label: "预估可省个税",
          value: fmtYuan(saved),
          delta: saved > 0 ? "较另一方案" : "两者持平",
          tone: "positive",
        },
        {
          label: "最优全年总税额",
          value: fmtYuan(bestTax),
          delta: `综合有效税率 ${((bestTax / Math.max(1, annualSalary + bonusAmount)) * 100).toFixed(1)}%`,
          tone: "neutral",
        },
        {
          label: "年终奖税后到手",
          value: fmtYuan(netBonusEstimate),
          delta: `税前 ${fmtWan(bonusAmount)}`,
          tone: "neutral",
        },
      ],
    },
    w_chart: {
      chartType: "bar",
      unit: "元",
      subtitle: "单独计税 vs 并入综合所得（含全年工资部分）",
      series: [
        { label: "单独计税-工资税", value: Math.round(separateSalaryTax), secondary: 0 },
        { label: "单独计税-总税额", value: Math.round(totalSeparate), secondary: Math.round(separateBonusTax) },
        { label: "并入综合-总税额", value: Math.round(totalCombined), secondary: Math.round(Math.max(0, totalCombined - separateSalaryTax)) },
      ],
      legend: ["总个税(元)", "年终奖增量税(元)"],
    },
    w_compare: {
      columns: ["对比维度", "单独计税", "并入综合所得"],
      highlightCol: recommendSeparate ? 1 : 2,
      rows: [
        {
          dimension: "工资部分税额",
          values: [fmtYuan(separateSalaryTax), "合并计算"],
        },
        {
          dimension: "年终奖对应税额",
          values: [fmtYuan(separateBonusTax), fmtYuan(totalCombined - separateSalaryTax)],
        },
        {
          dimension: "全年个税合计",
          values: [fmtYuan(totalSeparate), fmtYuan(totalCombined)],
        },
        {
          dimension: "年终奖税后净额",
          values: [
            fmtYuan(bonusAmount - separateBonusTax),
            fmtYuan(bonusAmount - (totalCombined - separateSalaryTax)),
          ],
        },
      ],
    },
    w_brief: {
      heading: recommendSeparate
        ? `当前参数建议选择「单独计税」，立省 ${fmtYuan(saved)}`
        : `当前参数建议选择「并入综合所得」，立省 ${fmtYuan(saved)}`,
      bullets: [
        `工资税前 ${fmtWan(annualSalary)}、年终奖 ${fmtWan(bonusAmount)}、专项及社保扣除 ${fmtWan(deduction)}（已含 6 万基本减除费用）。`,
        `注意年终奖盲区：3.6 万、14.4 万、30 万、42 万、66 万、96 万为跳档临界点，多发 1 元可能导致多缴数千元税。`,
      ],
      conclusion: recommendSeparate
        ? "若后续专项扣除增加或工资收入降低，请重新拖动滑块核对临界切换。"
        : "工资未用完低税率额度时，并入综合所得往往更划算。",
    },
  };
}

function computeDaliTripData(
  state: Record<string, unknown>,
  base: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const activeDay = str(state.activeDay, "day1");
  const hotelTier = str(state.hotelTier, "seaview");
  const budgetPerPerson = num(state.budgetPerPerson, 3500);
  const headcount = 5;

  const tierFactor =
    hotelTier === "luxury" ? 1.32 : hotelTier === "cozy" ? 0.8 : 1.0;
  const totalBudget = budgetPerPerson * headcount;
  const hotelTotal = Math.round(6200 * tierFactor);
  const diningTotal = Math.round(4500 * (hotelTier === "luxury" ? 1.18 : 1));
  const transportTotal = 3600;
  const activityTotal = 2200;
  const estimatedTotal = hotelTotal + diningTotal + transportTotal + activityTotal;
  const balance = totalBudget - estimatedTotal;

  const days = (base.w_timeline?.days as Record<string, unknown[]> | undefined) ?? {};
  const routes = (base.w_route_map?.routes as Record<string, unknown[]> | undefined) ?? {};
  const currentItems = days[activeDay] ?? days.day1 ?? [];
  const currentStops = routes[activeDay] ?? routes.day1 ?? [];

  const tierLabel =
    hotelTier === "luxury"
      ? "奢享设计民宿"
      : hotelTier === "cozy"
        ? "舒享古城客栈"
        : "洱海海景精品";

  return {
    ...base,
    w_kpis: {
      metrics: [
        {
          label: "5人总预算上限",
          value: fmtYuan(totalBudget),
          delta: `人均 ${fmtYuan(budgetPerPerson)}`,
          tone: "neutral",
        },
        {
          label: "当前方案预估",
          value: fmtYuan(estimatedTotal),
          delta: tierLabel,
          tone: "accent",
        },
        {
          label: balance >= 0 ? "预算结余" : "超出预算",
          value: fmtYuan(Math.abs(balance)),
          delta: balance >= 0 ? "可加一场旅拍或私厨" : "建议切换客栈档位",
          tone: balance >= 0 ? "positive" : "warning",
        },
        {
          label: "每日车程强度",
          value: "约 1.4h",
          delta: "适合团队轻松社交",
          tone: "neutral",
        },
      ],
    },
    w_timeline: {
      ...base.w_timeline,
      activeDay,
      items: currentItems,
    },
    w_route_map: {
      ...base.w_route_map,
      activeDay,
      centerLabel: activeDay === "day3" ? "苍山索道 · 喜洲片区" : "洱海环湖动线",
      stops: currentStops,
    },
    w_budget_donut: {
      segments: [
        { label: "住宿民宿", value: hotelTotal, color: "#1d4ed8" },
        { label: "团队餐饮", value: diningTotal, color: "#3b82f6" },
        { label: "包车接送", value: transportTotal, color: "#10b981" },
        { label: "体验团建", value: activityTotal, color: "#f59e0b" },
      ],
      centerValue: `${Math.round(estimatedTotal / headcount)}元`,
      centerLabel: "预估人均",
    },
  };
}

function computeRoiOptimizerData(
  state: Record<string, unknown>,
  base: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const totalBudgetWan = num(state.totalBudgetWan, 50);
  const douyinShare = num(state.douyinShare, 32);
  const xhsShare = num(state.xhsShare, 28);
  const semShare = num(state.semShare, 18);
  const privateShare = Math.max(4, 100 - douyinShare - xhsShare - semShare);

  const shareSum = douyinShare + xhsShare + semShare + privateShare;
  const channels = [
    {
      name: "抖音短视频/直播",
      budget: (totalBudgetWan * douyinShare) / shareSum,
      baseline: 12,
      scale: 28,
      alpha: 0.72,
      color: "#1d4ed8",
    },
    {
      name: "小红书种草",
      budget: (totalBudgetWan * xhsShare) / shareSum,
      baseline: 10,
      scale: 24,
      alpha: 0.76,
      color: "#3b82f6",
    },
    {
      name: "搜索竞价 SEM",
      budget: (totalBudgetWan * semShare) / shareSum,
      baseline: 18,
      scale: 20,
      alpha: 0.62,
      color: "#f59e0b",
    },
    {
      name: "私域复购触达",
      budget: (totalBudgetWan * privateShare) / shareSum,
      baseline: 10,
      scale: 26,
      alpha: 0.81,
      color: "#10b981",
    },
  ];

  const rows = channels.map((ch) => {
    const gmv = ch.scale * Math.pow(Math.max(0.1, ch.budget), ch.alpha);
    const baseGmv = ch.scale * Math.pow(ch.baseline, ch.alpha);
    const marginalRoi = (ch.scale * ch.alpha) / Math.pow(Math.max(0.1, ch.budget), 1 - ch.alpha);
    return {
      ...ch,
      gmv,
      baseGmv,
      roi: gmv / Math.max(0.1, ch.budget),
      marginalRoi,
    };
  });

  const totalGmv = rows.reduce((s, r) => s + r.gmv, 0);
  const totalBaseGmv = rows.reduce((s, r) => s + r.baseGmv, 0);
  const liftPct = ((totalGmv - totalBaseGmv) / Math.max(1, totalBaseGmv)) * 100;
  const blendedRoi = totalGmv / Math.max(1, totalBudgetWan);
  const bestMarginal = [...rows].sort((a, b) => b.marginalRoi - a.marginalRoi)[0];

  return {
    ...base,
    w_kpis: {
      metrics: [
        {
          label: "预测总 GMV",
          value: `${totalGmv.toFixed(1)} 万`,
          delta: `vs 基准 ${liftPct >= 0 ? "+" : ""}${liftPct.toFixed(1)}%`,
          tone: liftPct >= 0 ? "positive" : "warning",
        },
        {
          label: "综合投产比 ROI",
          value: blendedRoi.toFixed(2),
          delta: `总预算 ${totalBudgetWan.toFixed(0)} 万`,
          tone: "accent",
        },
        {
          label: "边际最优渠道",
          value: bestMarginal.name.slice(0, 4),
          delta: `mROI ${bestMarginal.marginalRoi.toFixed(2)}`,
          tone: "positive",
        },
        {
          label: "私域剩余分配",
          value: `${((privateShare / shareSum) * 100).toFixed(0)}%`,
          delta: `${rows[3].budget.toFixed(1)} 万`,
          tone: "neutral",
        },
      ],
    },
    w_roi_chart: {
      chartType: "bar",
      unit: "万",
      subtitle: "各渠道当前分配预测 GMV vs 原均摊基准 GMV",
      series: rows.map((r) => ({
        label: r.name.replace(/短视频\/直播|种草|竞价 |复购触达/, ""),
        value: Number(r.gmv.toFixed(1)),
        secondary: Number(r.baseGmv.toFixed(1)),
      })),
      legend: ["优化预测 GMV", "基准 GMV"],
    },
    w_alloc_donut: {
      segments: rows.map((r) => ({
        label: r.name,
        value: Number(r.budget.toFixed(1)),
        color: r.color,
      })),
      centerValue: `${totalBudgetWan.toFixed(0)}万`,
      centerLabel: "重分配总额",
    },
    w_channel_table: {
      columns: ["渠道", "新预算(万)", "预测 GMV(万)", "平均 ROI", "边际 ROI"],
      highlightCol: 4,
      rows: rows.map((r) => ({
        dimension: r.name,
        values: [
          r.budget.toFixed(1),
          r.gmv.toFixed(1),
          r.roi.toFixed(2),
          r.marginalRoi.toFixed(2),
        ],
      })),
    },
  };
}

function computeMortgageData(
  state: Record<string, unknown>,
  base: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const principal = Math.max(0, num(state.principalWan, 150)) * 10000;
  const annualRate = Math.max(0, num(state.annualRate, 3.5)) / 100;
  const prepay = Math.max(0, num(state.prepayWan, 30)) * 10000;
  const strategy = str(state.strategy, "shorten_term");
  const months = 25 * 12;
  const r = annualRate / 12;

  const pmt = (p: number, n: number) =>
    r <= 0 ? p / Math.max(1, n) : (p * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);

  const oldMonthly = pmt(principal, months);
  const oldTotalInterest = Math.max(0, oldMonthly * months - principal);
  const newPrincipal = Math.max(0, principal - prepay);

  let newMonthly = oldMonthly;
  let newMonths = months;
  if (strategy === "shorten_term" && newPrincipal > 0) {
    if (r <= 0) {
      newMonths = Math.min(months, Math.ceil(newPrincipal / Math.max(1, oldMonthly)));
    } else if (oldMonthly > newPrincipal * r) {
      const calc = Math.ceil(
        Math.log(oldMonthly / (oldMonthly - newPrincipal * r)) / Math.log(1 + r),
      );
      newMonths = Number.isFinite(calc) ? Math.min(months, Math.max(1, calc)) : months;
    } else {
      newMonths = months;
    }
    newMonthly = oldMonthly;
  } else if (newPrincipal > 0) {
    newMonthly = pmt(newPrincipal, months);
    newMonths = months;
  } else {
    newMonthly = 0;
    newMonths = 0;
  }

  const newTotalInterest = Math.max(0, newMonthly * newMonths - newPrincipal);
  const savedInterest = Math.max(0, oldTotalInterest - newTotalInterest);

  return {
    ...base,
    w_kpis: {
      metrics: [
        {
          label: "节省总利息",
          value: fmtWan(savedInterest),
          delta: strategy === "shorten_term" ? "缩短年限更省息" : "月供压力更轻",
          tone: "positive",
        },
        {
          label: "调整后月供",
          value: fmtYuan(newMonthly),
          delta: `原 ${fmtYuan(oldMonthly)}`,
          tone: "accent",
        },
        {
          label: "剩余期数",
          value: `${(newMonths / 12).toFixed(1)} 年`,
          delta: `缩短 ${Math.max(0, months - newMonths)} 个月`,
          tone: "neutral",
        },
        {
          label: "提前还款额",
          value: `${num(state.prepayWan, 30)} 万`,
          delta: `年化 ${num(state.annualRate, 3.5).toFixed(2)}%`,
          tone: "neutral",
        },
      ],
    },
    w_amort_chart: {
      chartType: "bar",
      unit: "万",
      subtitle: "原方案 vs 提前还款方案剩余总支出构成",
      series: [
        {
          label: "原方案",
          value: Number((oldTotalInterest / 10000).toFixed(1)),
          secondary: Number((principal / 10000).toFixed(1)),
        },
        {
          label: "提前还款后",
          value: Number((newTotalInterest / 10000).toFixed(1)),
          secondary: Number((newPrincipal / 10000).toFixed(1)),
        },
      ],
      legend: ["累计利息(万)", "剩余本金(万)"],
    },
    w_ratio_donut: {
      segments: [
        { label: "剩余本金", value: Math.round(newPrincipal / 10000), color: "#1d4ed8" },
        { label: "剩余利息", value: Math.round(newTotalInterest / 10000), color: "#f59e0b" },
        { label: "已省利息", value: Math.round(savedInterest / 10000), color: "#10b981" },
      ],
      centerValue: `${Math.round(savedInterest / 10000)}万`,
      centerLabel: "节省利息",
    },
  };
}

function computePhoneRankData(
  state: Record<string, unknown>,
  base: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const maxPrice = num(state.maxPrice, 7000);
  const viewMode = str(state.viewMode, "table");
  const wCam = num(state.cameraWeight, 40);
  const wBat = num(state.batteryWeight, 35);
  const wErg = num(state.ergonomicsWeight, 25);
  const wSum = Math.max(1, wCam + wBat + wErg);

  const phones = [
    { name: "Find X8 Pro", price: 5999, weight: "215g", battery: "5910mAh", camera: 95, batteryS: 92, ergo: 82 },
    { name: "Xiaomi 15", price: 4999, weight: "191g", battery: "5400mAh", camera: 88, batteryS: 87, ergo: 96 },
    { name: "vivo X200 Pro", price: 5699, weight: "223g", battery: "6000mAh", camera: 96, batteryS: 95, ergo: 78 },
    { name: "Pixel 9 Pro", price: 6699, weight: "199g", battery: "4700mAh", camera: 92, batteryS: 75, ergo: 93 },
  ]
    .filter((p) => p.price <= maxPrice)
    .map((p) => ({
      ...p,
      score: Number(
        ((p.camera * wCam + p.batteryS * wBat + p.ergo * wErg) / wSum).toFixed(1),
      ),
    }))
    .sort((a, b) => b.score - a.score);

  const top = phones[0];
  return {
    ...base,
    w_compare_table: {
      columns:
        viewMode === "cards"
          ? ["快捷维度", ...phones.slice(0, 2).map((p) => p.name)]
          : ["维度", ...phones.map((p) => p.name)],
      highlightCol: 1,
      rows:
        viewMode === "cards"
          ? [
              { dimension: "售价", values: phones.slice(0, 2).map((p) => `¥${p.price}`) },
              { dimension: "加权综合分", values: phones.slice(0, 2).map((p) => `${p.score} 分`) },
            ]
          : [
              { dimension: "售价", values: phones.map((p) => `¥${p.price}`) },
              { dimension: "重量 / 手感", values: phones.map((p) => p.weight) },
              { dimension: "电池容量", values: phones.map((p) => p.battery) },
              { dimension: "加权综合分", values: phones.map((p) => `${p.score} 分`) },
            ],
    },
    w_card_grid: {
      items: phones.map((p, idx) => ({
        title: p.name,
        subtitle:
          viewMode === "cards"
            ? `¥${p.price} · ${p.weight} · ${p.battery} · 综合 ${p.score} 分`
            : `¥${p.price} · ${p.weight} · ${p.battery}`,
        badge: idx === 0 ? "首选推荐" : `#${idx + 1}`,
        score: `${p.score}分`,
        tags: [`影像 ${p.camera}`, `续航 ${p.batteryS}`, `手感 ${p.ergo}`],
      })),
    },
    w_score_chart: {
      chartType: "bar",
      unit: "分",
      subtitle:
        viewMode === "cards"
          ? "卡片速览模式 · 按当前权重实时计算的综合评分"
          : "全量参数表格模式 · 按当前权重实时计算的综合评分",
      series: phones.map((p) => ({
        label: p.name.split(" ")[0],
        value: p.score,
        secondary: p.camera,
      })),
      legend: ["加权总分", "影像单分"],
    },
    w_brief: {
      heading: top
        ? `当前权重首选：${top.name}（${top.score} 分 · ${viewMode === "cards" ? "卡片速览" : "全量参数"}）`
        : "当前预算下无符合机型，请调高最高预算",
      bullets: top
        ? [
            `影像权重 ${wCam} / 续航权重 ${wBat} / 轻薄权重 ${wErg}。`,
            `预算上限 ¥${maxPrice}，当前共纳入 ${phones.length} 款旗舰机型参与排序。`,
          ]
        : [],
      conclusion: "切换视图模式或拖动左侧滑块可实时重排榜单与推荐结论。",
    },
  };
}

function computeTokyoTripData(
  state: Record<string, unknown>,
  base: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const activeDay = str(state.activeDay, "day1");
  const budgetCny = num(state.budgetCny, 6000);
  const hotel = Math.round(budgetCny * 0.45);
  const dining = Math.round(budgetCny * 0.3);
  const transport = Math.round(budgetCny * 0.13);
  const tickets = Math.max(0, budgetCny - hotel - dining - transport);

  const days = (base.w_timeline?.days as Record<string, unknown[]> | undefined) ?? {};
  const routes = (base.w_route_map?.routes as Record<string, unknown[]> | undefined) ?? {};

  return {
    ...base,
    w_kpis: {
      metrics: [
        { label: "预算上限", value: fmtYuan(budgetCny), delta: "3 天 2 晚", tone: "accent" },
        { label: "住宿参考", value: fmtYuan(hotel), delta: "占 45%", tone: "neutral" },
        { label: "餐饮与咖啡", value: fmtYuan(dining), delta: "占 30%", tone: "positive" },
        { label: "日均步数", value: "15,200 步", delta: "节奏悠闲", tone: "neutral" },
      ],
    },
    w_timeline: {
      ...base.w_timeline,
      activeDay,
      items: days[activeDay] ?? days.day1 ?? [],
    },
    w_route_map: {
      ...base.w_route_map,
      activeDay,
      stops: routes[activeDay] ?? routes.day1 ?? [],
    },
    w_budget_donut: {
      segments: [
        { label: "住宿", value: hotel, color: "#1d4ed8" },
        { label: "餐饮咖啡", value: dining, color: "#3b82f6" },
        { label: "交通", value: transport, color: "#10b981" },
        { label: "门票体验", value: tickets, color: "#f59e0b" },
      ],
      centerValue: fmtYuan(budgetCny),
      centerLabel: "总预算",
    },
  };
}

function computeScheduleData(
  state: Record<string, unknown>,
  base: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const track = str(state.selectedTrack, "all");
  const owner = str(state.selectedOwner, "all");
  const allEvents =
    (base.w_calendar?.events as Array<Record<string, unknown>> | undefined) ?? [];
  const filtered = allEvents.filter((ev) => {
    const matchTrack = track === "all" || ev.track === track;
    const matchOwner = owner === "all" || ev.owner === owner;
    return matchTrack && matchOwner;
  });
  return {
    ...base,
    w_calendar: {
      ...base.w_calendar,
      events: filtered,
    },
  };
}

function computeLambBbqData(
  state: Record<string, unknown>,
  base: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const guestCount = Math.min(16, Math.max(2, Math.round(num(state.guestCount, 6))));
  const appetiteLevel = str(state.appetiteLevel, "regular");
  const cookingStyle = str(state.cookingStyle, "skewer");
  const sideDishRatio = Math.min(50, Math.max(20, Math.round(num(state.sideDishRatio, 30))));

  const perPersonG =
    appetiteLevel === "light" ? 220 : appetiteLevel === "feast" ? 450 : 320;
  const appetiteLabel =
    appetiteLevel === "light" ? "轻食少肉" : appetiteLevel === "feast" ? "肉食狂欢" : "常规聚餐";

  const cutFactor =
    cookingStyle === "rack" ? 1.25 : cookingStyle === "airfryer" ? 1.05 : 1.0;
  const styleLabel =
    cookingStyle === "rack"
      ? "烤箱羊排"
      : cookingStyle === "airfryer"
        ? "空气炸锅肉块"
        : "炭火羊肉串";

  const totalLambG = Math.round(guestCount * perPersonG * cutFactor);
  const totalLambJin = (totalLambG / 500).toFixed(1);
  const kg = totalLambG / 1000;

  const saltG = Math.round(kg * 12);
  const onionG = Math.round(kg * 120);
  const cuminG = Math.round(kg * 18);
  const chiliG = Math.round(kg * 10);
  const sesameG = Math.round(kg * 8);
  const sideG = Math.round(totalLambG * (sideDishRatio / 100));
  const sideJin = (sideG / 500).toFixed(1);

  const meatUnitPricePerJin = cookingStyle === "rack" ? 45 : 42;
  const meatCost = Math.round((totalLambG / 500) * meatUnitPricePerJin);

  let extraCost = 0;
  let yieldText = "";
  let yieldDelta = "";
  let marinateText = "";
  let marinateDelta = "";
  let mainMeatRow: { dimension: string; values: string[] };
  let fatOrOilRow: { dimension: string; values: string[] };
  let fuelOrToolRow: { dimension: string; values: string[] };
  let checklistItems: Array<{ id: string; label: string; checked: boolean }>;
  let tipsHeading = "";
  let tipsBullets: string[];
  let tipsConclusion = "";

  if (cookingStyle === "rack") {
    const ribCount = Math.max(4, Math.round(totalLambG / 160));
    const oliveOilMl = Math.round(kg * 20);
    const garlicCloves = Math.max(4, Math.round(kg * 6));
    const rosemarySprigs = Math.max(3, Math.round(kg * 3));
    extraCost = 42 + Math.round(sideG / 100) * 3;
    yieldText = `约 ${ribCount} 根肋排`;
    yieldDelta = `带骨折算 ×1.25`;
    marinateText = "冷藏 4–8 小时";
    marinateDelta = "迷迭香蒜香入味";
    mainMeatRow = {
      dimension: "主料 · 带骨羊肋排",
      values: [`${totalLambJin} 斤`, `约 ${totalLambG}g / ${ribCount} 根`, "选法式修边、肥油约 0.5cm 厚度"],
    };
    fatOrOilRow = {
      dimension: "油脂 · 橄榄油 + 蒜香",
      values: [`${oliveOilMl} ml`, `大蒜 ${garlicCloves} 瓣 · 迷迭香 ${rosemarySprigs} 枝`, "锁住肉汁并去膻提香"],
    };
    fuelOrToolRow = {
      dimension: "耗材 · 锡纸与烘焙纸",
      values: ["1 卷", "加厚双层包裹", "先焖烤嫩熟再揭开上色"],
    };
    checklistItems = [
      { id: "lamb_meat", label: `带骨羊肋排 ${totalLambJin} 斤（约 ${ribCount} 根，已修边）`, checked: false },
      { id: "lamb_oil", label: `特级初榨橄榄油 ${oliveOilMl}ml + 迷迭香 ${rosemarySprigs} 枝`, checked: false },
      { id: "lamb_onion", label: `洋葱 ${onionG}g + 大蒜 ${garlicCloves} 瓣 + 细盐 ${saltG}g`, checked: false },
      { id: "lamb_spice", label: `孜然粒/粉 ${cuminG}g + 辣椒面 ${chiliG}g + 白芝麻 ${sesameG}g`, checked: false },
      { id: "lamb_side", label: `烤蔬菜配菜与主食 ${sideJin} 斤（土豆/小番茄/法棍）`, checked: false },
      { id: "lamb_tool", label: "加厚锡纸 1 卷 + 油刷", checked: false },
    ];
    tipsHeading = "烤箱羊排防柴锁汁要点";
    tipsBullets = [
      "羊排提前擦干血水，划菱形花刀后按盐 1.2% + 橄榄油 + 洋葱迷迭香抓匀冷藏 4–8 小时。",
      "双层锡纸包严 190°C 烤 30 分钟焖熟，揭开锡纸刷薄油撒孜然辣椒，210°C 再烤 8–10 分钟上色。",
      "出炉静置 5 分钟再切分，肉汁不会流失在案板上。",
    ];
    tipsConclusion = "小贴士：带骨损耗约 20%–25%，公式已自动按 ×1.25 倍备足肉量。";
  } else if (cookingStyle === "airfryer") {
    const portions = guestCount;
    const oilMl = Math.round(kg * 15);
    const parchmentSheets = Math.ceil(guestCount / 2);
    const toothpickPacks = 1;
    extraCost = 28 + Math.round(sideG / 100) * 3;
    yieldText = `约 ${portions} 份肉块`;
    yieldDelta = `每份约 ${Math.round(totalLambG / guestCount)}g`;
    marinateText = "冷藏 30–60 分钟";
    marinateDelta = "切 2cm 小块快入味";
    mainMeatRow = {
      dimension: "主料 · 无骨羊腿肉块",
      values: [`${totalLambJin} 斤`, `约 ${totalLambG}g / 2cm 方块`, "带少量筋膜肥边更嫩不柴"],
    };
    fatOrOilRow = {
      dimension: "油脂 · 食用油/羊油拌匀",
      values: [`${oilMl} ml`, "腌制收尾封油", "避免空气炸锅热风抽干表面"],
    };
    fuelOrToolRow = {
      dimension: "耗材 · 空气炸锅垫纸",
      values: [`${parchmentSheets} 张`, `附牙签/竹签 ${toothpickPacks} 盒`, "每批铺单层勿叠压"],
    };
    checklistItems = [
      { id: "lamb_meat", label: `无骨羊后腿肉 ${totalLambJin} 斤（切 2cm 方块）`, checked: false },
      { id: "lamb_oil", label: `食用油 ${oilMl}ml（腌好拌匀锁水）`, checked: false },
      { id: "lamb_onion", label: `洋葱 ${onionG}g + 细盐 ${saltG}g`, checked: false },
      { id: "lamb_spice", label: `孜然粒/粉 ${cuminG}g + 辣椒面 ${chiliG}g + 白芝麻 ${sesameG}g`, checked: false },
      { id: "lamb_side", label: `解腻配菜与主食 ${sideJin} 斤（黄瓜/彩椒/烤馕）`, checked: false },
      { id: "lamb_tool", label: `空气炸锅垫纸 ${parchmentSheets} 张 + 厨房纸巾`, checked: false },
    ];
    tipsHeading = "空气炸锅羊肉块外焦里嫩技巧";
    tipsBullets = [
      "肉块切 2cm 见方并提前抓洋葱水 + 1.2% 细盐 + 少量食用油，冷藏腌 30–60 分钟即可。",
      "炸篮预热 200°C，平铺单层烤 6 分钟 → 翻面喷薄油撒一半孜然 → 200°C 再烤 4–5 分钟。",
      "出锅立刻撒剩余辣椒面与白芝麻拌匀，口感最接近街边炭烤。",
    ];
    tipsConclusion = "小贴士：人数超过 6 人建议分 2–3 批现烤现吃，避免久放变干。";
  } else {
    const leanG = Math.round(totalLambG * 0.8);
    const fatG = totalLambG - leanG;
    const skewerCount = Math.round(totalLambG / 35);
    const rawSkewers = Math.ceil(skewerCount * 1.15);
    const charcoalJin = Math.max(2, Math.ceil(kg * 1.2));
    extraCost = charcoalJin * 8 + 26 + Math.round(sideG / 100) * 3;
    yieldText = `约 ${skewerCount} 串`;
    yieldDelta = `每串约 35g（肥瘦 1:4）`;
    marinateText = "冷藏 2–4 小时";
    marinateDelta = "原味仅放盐+洋葱";
    mainMeatRow = {
      dimension: "主料 · 羊后腿瘦肉",
      values: [`${(leanG / 500).toFixed(1)} 斤`, `约 ${leanG}g（80%）`, "逆纹切 2cm 块，现穿现烤"],
    };
    fatOrOilRow = {
      dimension: "增香 · 羊尾油/羊油",
      values: [`${(fatG / 500).toFixed(1)} 斤`, `约 ${fatG}g（20%）`, "两瘦一肥穿制，炭香灵魂"],
    };
    fuelOrToolRow = {
      dimension: "燃料与竹签",
      values: [`果木炭 ${charcoalJin} 斤`, `竹签 ${rawSkewers} 根（含损耗）`, "竹签提前泡水 30 分钟防焦"],
    };
    checklistItems = [
      { id: "lamb_meat", label: `羊后腿瘦肉 ${(leanG / 500).toFixed(1)} 斤 + 羊尾油 ${(fatG / 500).toFixed(1)} 斤（4:1 肥瘦比）`, checked: false },
      { id: "lamb_onion", label: `洋葱 ${onionG}g + 细盐 ${saltG}g`, checked: false },
      { id: "lamb_spice", label: `孜然粒/粉 ${cuminG}g + 辣椒面 ${chiliG}g + 白芝麻 ${sesameG}g`, checked: false },
      { id: "lamb_side", label: `解腻配菜与主食 ${sideJin} 斤（烤馒头/蒜蓉茄子/拍黄瓜）`, checked: false },
      { id: "lamb_charcoal", label: `机制果木炭 ${charcoalJin} 斤 + 引火块`, checked: false },
      { id: "lamb_tool", label: `泡水竹签 ${rawSkewers} 根 + 刷子 + 喷水壶`, checked: false },
    ];
    tipsHeading = "炭火羊肉串出香关键";
    tipsBullets = [
      "两瘦一肥穿签，先别放孜然辣椒（高温易苦）；仅用洋葱丝 + 1.2% 细盐抓匀冷藏 2–4 小时。",
      "等木炭表面铺满一层白灰再上串；勤翻面逼出羊尾油，九分熟时刷薄油、撒孜然辣椒白芝麻快炙 10 秒。",
      "旁边备喷水壶，滴油起明火立即轻压熄灭，避免熏黑发苦。",
    ];
    tipsConclusion = `当前 ${guestCount} 人 ${appetiteLabel}约合 ${skewerCount} 串（人均约 ${Math.round(skewerCount / guestCount)} 串），解腻配菜同步备 ${sideJin} 斤。`;
  }

  const totalCost = meatCost + extraCost;
  const perPersonCost = Math.round(totalCost / guestCount);
  const hasCheckUpdate = typeof state.checklist_w_checklist_count === "number";
  const checkedCount = num(state.checklist_w_checklist_count, 0);
  const checkedTotal = checklistItems.length;
  const checkedPct = Math.round((checkedCount / Math.max(1, checkedTotal)) * 100);
  const remainingCount = Math.max(0, checkedTotal - checkedCount);

  return {
    ...base,
    w_kpis: {
      metrics: [
        {
          label: "总需采购羊肉",
          value: `${totalLambJin} 斤`,
          delta: `约 ${totalLambG}g · ${guestCount}人 ${appetiteLabel}`,
          tone: "accent",
        },
        {
          label: "预计出品份量",
          value: yieldText,
          delta: yieldDelta,
          tone: "positive",
        },
        {
          label: "预估食材总费",
          value: fmtYuan(totalCost),
          delta: `人均 ${fmtYuan(perPersonCost)} · ${styleLabel}`,
          tone: "neutral",
        },
        hasCheckUpdate
          ? {
              label: "采购备料进度",
              value: `${checkedCount}/${checkedTotal} 项`,
              delta:
                remainingCount === 0
                  ? "全部备齐，可开烤！"
                  : `剩余 ${remainingCount} 项 · ${checkedPct}%`,
              tone: remainingCount === 0 ? "positive" : "warning",
            }
          : {
              label: "建议腌制时长",
              value: marinateText,
              delta: marinateDelta,
              tone: "neutral",
            },
      ],
    },
    w_ingredient_table: {
      columns: ["类别与食材", "建议用量", "换算 / 规格", "选购与配比要点"],
      highlightCol: 1,
      rows: [
        mainMeatRow,
        fatOrOilRow,
        {
          dimension: "底味腌料 · 细盐",
          values: [`${saltG} g`, `约 ${(saltG / 5).toFixed(1)} 茶匙`, "按肉重 1.2% 精准控咸"],
        },
        {
          dimension: "去膻增香 · 洋葱丝",
          values: [`${onionG} g`, `约 ${Math.max(0.5, onionG / 200).toFixed(1)} 个`, "揉出洋葱汁抓匀最嫩肉"],
        },
        {
          dimension: "干撒料 · 孜然粒+粉",
          values: [`${cuminG} g`, "粒粉 1:1 混合", "八九分熟再撒防高温发苦"],
        },
        {
          dimension: "干撒料 · 辣椒面+白芝麻",
          values: [`${chiliG}g / ${sesameG}g`, "依辣度自由增减", "可分装出锅后各自蘸取"],
        },
        {
          dimension: "解腻配菜与主食",
          values: [`${sideJin} 斤`, `肉重 ${sideDishRatio}%（${sideG}g）`, "拍黄瓜 / 烤馒头 / 烤茄子"],
        },
        fuelOrToolRow,
      ],
    },
    w_checklist: {
      stateKey: "checklist_w_checklist",
      items: checklistItems,
    },
    w_tips: {
      heading: tipsHeading,
      bullets: tipsBullets,
      conclusion: hasCheckUpdate
        ? `${tipsConclusion} 当前采购备料已完成 ${checkedCount}/${checkedTotal} 项（${checkedPct}%）。`
        : tipsConclusion,
    },
  };
}

export interface LiveComputeOutcome {
  data: Record<string, Record<string, unknown>>;
  mode: "dynamic_js" | "builtin_profile" | "static";
  patchedWidgets: string[];
  error?: string;
}

export function computeLiveWidgetDataWithMeta(
  profile: ComputeProfile,
  state: Record<string, unknown>,
  baseData: Record<string, Record<string, unknown>>,
  computeScript?: string,
): LiveComputeOutcome {
  if (computeScript && computeScript.trim().length > 0) {
    const res = executeDynamicCompute(computeScript, state, baseData);
    if (res.ok) {
      return {
        data: res.data,
        mode: "dynamic_js",
        patchedWidgets: res.patchedWidgets,
      };
    }
    return {
      data: baseData,
      mode: "dynamic_js",
      patchedWidgets: [],
      error: res.error,
    };
  }

  switch (profile) {
    case "bonus_tax_calc":
      return { data: computeBonusTaxData(state, baseData), mode: "builtin_profile", patchedWidgets: [] };
    case "dali_budget_trip":
      return { data: computeDaliTripData(state, baseData), mode: "builtin_profile", patchedWidgets: [] };
    case "roi_budget_optimizer":
      return { data: computeRoiOptimizerData(state, baseData), mode: "builtin_profile", patchedWidgets: [] };
    case "mortgage_calc":
      return { data: computeMortgageData(state, baseData), mode: "builtin_profile", patchedWidgets: [] };
    case "phone_weight_rank":
      return { data: computePhoneRankData(state, baseData), mode: "builtin_profile", patchedWidgets: [] };
    case "tokyo_budget_trip":
      return { data: computeTokyoTripData(state, baseData), mode: "builtin_profile", patchedWidgets: [] };
    case "schedule_conflict_check":
      return { data: computeScheduleData(state, baseData), mode: "builtin_profile", patchedWidgets: [] };
    case "lamb_bbq_calc":
      return { data: computeLambBbqData(state, baseData), mode: "builtin_profile", patchedWidgets: [] };
    case "dynamic_js":
    case "none":
    default:
      return { data: baseData, mode: "static", patchedWidgets: [] };
  }
}

export function computeLiveWidgetData(
  profile: ComputeProfile,
  state: Record<string, unknown>,
  baseData: Record<string, Record<string, unknown>>,
  computeScript?: string,
): Record<string, Record<string, unknown>> {
  return computeLiveWidgetDataWithMeta(profile, state, baseData, computeScript).data;
}

/**
 * Probes `computeLiveWidgetDataWithMeta` once per control key perturbation (covering both
 * `dynamic_js` computeScripts and built-in profiles) to discover, per widget, which state keys
 * are already handled dynamically. Downstream declarative `reactive-bridge` skips those keys
 * for that widget so it never double-filters a dynamically computed multi-entity panel, while
 * still rescuing any toggle that the compute script omitted for a panel.
 */
export function detectComputeHandledKeysByWidget(
  profile: ComputeProfile,
  initialState: Record<string, unknown>,
  baseData: Record<string, Record<string, unknown>>,
  computeScript?: string,
  widgets?: WidgetSpec[],
): Record<string, ReadonlySet<string>> {
  const result: Record<string, Set<string>> = {};
  const hasScript = Boolean(computeScript && computeScript.trim().length > 0);
  if (!hasScript && (profile === "none" || profile === "dynamic_js")) {
    return result;
  }

  const baseOutcome = computeLiveWidgetDataWithMeta(
    profile,
    initialState,
    baseData,
    computeScript,
  );
  if (baseOutcome.mode === "static" || baseOutcome.error) {
    return result;
  }

  const candidateIds =
    baseOutcome.patchedWidgets.length > 0
      ? baseOutcome.patchedWidgets
      : Object.keys(baseOutcome.data);
  const baseJsonByWidget = new Map<string, string>();
  for (const wid of candidateIds) {
    baseJsonByWidget.set(wid, JSON.stringify(baseOutcome.data[wid]));
  }

  const probes = buildStatePerturbations(initialState, baseData, widgets);
  for (const probe of probes) {
    const nextOutcome = computeLiveWidgetDataWithMeta(
      profile,
      probe.nextState,
      baseData,
      computeScript,
    );
    if (nextOutcome.error) continue;
    for (const wid of candidateIds) {
      const nextJson = JSON.stringify(nextOutcome.data[wid]);
      if (nextJson !== baseJsonByWidget.get(wid)) {
        let set = result[wid];
        if (!set) {
          set = new Set<string>();
          result[wid] = set;
        }
        set.add(probe.key);
      }
    }
  }

  return result;
}
