import { describe, expect, it } from "vitest";
import { resolveQuadrantFromScores } from "@/lib/catalog/quadrants";
import {
  EVAL_WAVES,
  ROI_PYTHON_TEST_INPUT,
  buildWaveBlueprint,
} from "@/lib/eval/simulated-waves";
import { IntentResultSchema } from "@/lib/schemas/intent";
import { WidgetPlanResultSchema } from "@/lib/schemas/widgets";
import { LayoutPlanResultSchema } from "@/lib/schemas/layout";
import {
  DataTrackPayloadSchema,
  ThemePolishSchema,
} from "@/lib/schemas/runtime";
import {
  computeAnnualComprehensiveTax,
  computeLiveWidgetData,
  computeSeparateBonusTax,
  parseStateMap,
  parseWidgetDataMap,
} from "@/lib/runtime/compute-engine";
import { runPythonComputeScript } from "@/lib/runtime/python-sandbox";

describe("2x2 Quadrant Router & Tie-breaker", () => {
  it("routes all 4 clear quadrants correctly", () => {
    expect(resolveQuadrantFromScores(9, 3, true)).toBe("Q1_TOOL");
    expect(resolveQuadrantFromScores(8, 9, true)).toBe("Q2_WORKBENCH");
    expect(resolveQuadrantFromScores(3, 9, false)).toBe("Q3_BRIEF");
    expect(resolveQuadrantFromScores(2, 2, false)).toBe("Q4_CARD");
  });

  it("uses decisionsToMake tie-breaker inside [4.5, 6.5] efficiency band", () => {
    expect(resolveQuadrantFromScores(5.0, 7, true)).toBe("Q2_WORKBENCH");
    expect(resolveQuadrantFromScores(5.0, 7, false)).toBe("Q3_BRIEF");
    expect(resolveQuadrantFromScores(5.5, 3, true)).toBe("Q1_TOOL");
    expect(resolveQuadrantFromScores(5.5, 3, false)).toBe("Q4_CARD");
  });
});

describe("5 Real Evaluation Waves (End-to-End)", () => {
  it("every wave passes strict Zod schemas, 100-score integrity, and Markdown spec generation", () => {
    for (const wave of EVAL_WAVES) {
      const bp = buildWaveBlueprint(wave.id);

      expect(IntentResultSchema.safeParse(bp.intent).success, `${wave.id} intent`).toBe(true);
      expect(WidgetPlanResultSchema.safeParse(bp.widgetPlan).success, `${wave.id} widgets`).toBe(true);
      expect(LayoutPlanResultSchema.safeParse(bp.layoutPlan).success, `${wave.id} layout`).toBe(true);
      expect(DataTrackPayloadSchema.safeParse(bp.dataTrack).success, `${wave.id} dataTrack`).toBe(true);
      expect(ThemePolishSchema.safeParse(bp.polish).success, `${wave.id} polish`).toBe(true);

      expect(bp.integrity.valid, `${wave.id} valid`).toBe(true);
      expect(bp.integrity.errors, `${wave.id} errors`).toEqual([]);
      expect(bp.integrity.warnings, `${wave.id} warnings`).toEqual([]);
      expect(bp.integrity.score, `${wave.id} score`).toBe(100);

      expect(bp.markdownSpec).toContain("## 1. 五问任务拆解");
      expect(bp.markdownSpec).toContain("## 3. 左右双轨数据契约");
      for (const w of bp.widgetPlan.widgets) {
        expect(bp.markdownSpec).toContain(w.id);
      }
    }
  });

  it("Wave 1 (Q1 bonus_tax_calc) computes real China IIT brackets accurately and reacts to sliders", () => {
    expect(computeSeparateBonusTax(120000)).toBe(11790); // 10% - 210
    expect(computeSeparateBonusTax(144000)).toBe(14190); // 10% - 210
    expect(computeSeparateBonusTax(145000)).toBe(27590); // cliff jump to 20% - 1410
    expect(computeAnnualComprehensiveTax(204000)).toBe(23880); // 20% - 16920

    const bp = buildWaveBlueprint("wave_q1_tax");
    const base = parseWidgetDataMap(bp.dataTrack.widgetData);
    const state120k = parseStateMap(bp.dataTrack.initialState);
    const out120k = computeLiveWidgetData("bonus_tax_calc", state120k, base);

    const out145k = computeLiveWidgetData(
      "bonus_tax_calc",
      { ...state120k, bonusAmount: 145000 },
      base,
    );

    expect(JSON.stringify(out145k.w_kpis)).not.toBe(
      JSON.stringify(out120k.w_kpis),
    );
    expect(JSON.stringify(out145k.w_brief)).toContain("14.50 万");
  });

  it("Wave 2 (Q2 dali_budget_trip) updates timeline stops by activeDay and total cost by hotelTier", () => {
    const bp = buildWaveBlueprint("wave_q2_dali");
    const base = parseWidgetDataMap(bp.dataTrack.widgetData);
    const initial = parseStateMap(bp.dataTrack.initialState);

    const day1 = computeLiveWidgetData("dali_budget_trip", initial, base);
    const day2Luxury = computeLiveWidgetData(
      "dali_budget_trip",
      { ...initial, activeDay: "day2", hotelTier: "luxury" },
      base,
    );

    expect(JSON.stringify(day1.w_timeline)).toContain("大理古城人民路");
    expect(JSON.stringify(day2Luxury.w_timeline)).toContain("龙龛码头");
    expect(JSON.stringify(day2Luxury.w_kpis)).toContain("奢享设计民宿");
    expect(JSON.stringify(day2Luxury.w_kpis)).not.toBe(
      JSON.stringify(day1.w_kpis),
    );
  });

  it("Wave 5 (Q2 roi_budget_optimizer) executes real Python 3 optimization script cleanly", () => {
    const bp = buildWaveBlueprint("wave_q2_roi_py");
    expect(bp.dataTrack.engine).toBe("python_sandbox");
    expect(bp.dataTrack.pythonScript.length).toBeGreaterThan(100);

    const pyResult = runPythonComputeScript(
      bp.dataTrack.pythonScript,
      ROI_PYTHON_TEST_INPUT,
    );

    expect(pyResult.ok).toBe(true);
    if (pyResult.ok) {
      const output = pyResult.output as {
        totalBudgetWan: number;
        totalGmvWan: number;
        baselineGmvWan: number;
        liftPct: number;
        channels: Array<{ id: string; budgetWan: number }>;
      };
      expect(output.totalBudgetWan).toBe(50);
      expect(output.totalGmvWan).toBeGreaterThan(output.baselineGmvWan);
      expect(output.liftPct).toBeGreaterThan(0);
      const sumAlloc = output.channels.reduce((s, c) => s + c.budgetWan, 0);
      expect(sumAlloc).toBeCloseTo(50, 1);

      const sem = output.channels.find((c) => c.id === "sem");
      const priv = output.channels.find((c) => c.id === "privateDomain");
      expect(sem && priv && priv.budgetWan > sem.budgetWan).toBe(true);
    }
  });

  it("Wave 0 (Q1 lamb_bbq_calc) scales portions by guestCount and switches cut/tools by cookingStyle", () => {
    const bp = buildWaveBlueprint("wave_q1_lamb");
    expect(bp.intent.quadrantAssessment.quadrant).toBe("Q1_TOOL");
    expect(bp.intent.quadrantAssessment.efficiencyScore).toBe(8);
    expect(bp.intent.quadrantAssessment.contentScore).toBe(5);
    expect(bp.integrity.score).toBe(100);
    expect(bp.integrity.errors).toEqual([]);
    expect(bp.integrity.warnings).toEqual([]);

    const base = parseWidgetDataMap(bp.dataTrack.widgetData);
    const initial = parseStateMap(bp.dataTrack.initialState);

    const out6 = computeLiveWidgetData("lamb_bbq_calc", initial, base);
    expect(JSON.stringify(out6.w_kpis)).toContain("3.8 斤"); // 6 * 320g = 1920g = 3.84 jin
    expect(JSON.stringify(out6.w_kpis)).toContain("约 55 串");
    expect(JSON.stringify(out6.w_ingredient_table)).toContain("23 g"); // 1.92 * 12 = 23g salt
    expect(JSON.stringify(out6.w_checklist)).toContain("果木炭");

    const out10 = computeLiveWidgetData(
      "lamb_bbq_calc",
      { ...initial, guestCount: 10 },
      base,
    );
    expect(JSON.stringify(out10.w_kpis)).toContain("6.4 斤"); // 10 * 320g = 3200g = 6.4 jin
    expect(JSON.stringify(out10.w_kpis)).toContain("约 91 串");
    expect(JSON.stringify(out10.w_ingredient_table)).toContain("38 g"); // 3.2 * 12 = 38.4g salt

    const outRack = computeLiveWidgetData(
      "lamb_bbq_calc",
      { ...initial, guestCount: 6, cookingStyle: "rack" },
      base,
    );
    expect(JSON.stringify(outRack.w_kpis)).toContain("4.8 斤"); // 6 * 320 * 1.25 = 2400g = 4.8 jin
    expect(JSON.stringify(outRack.w_ingredient_table)).toContain("带骨羊肋排");
    expect(JSON.stringify(outRack.w_checklist)).toContain("加厚锡纸");
    expect(JSON.stringify(outRack.w_checklist)).not.toContain("果木炭");
    expect(JSON.stringify(outRack.w_tips)).toContain("烤箱羊排防柴锁汁要点");
  });
});
