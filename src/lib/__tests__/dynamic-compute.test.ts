import { describe, expect, it } from "vitest";
import {
  executeDynamicCompute,
  validateComputeScriptSafety,
  verifyDynamicComputeScript,
} from "@/lib/runtime/dynamic-compute";
import { computeLiveWidgetDataWithMeta } from "@/lib/runtime/compute-engine";

describe("Dynamic JS Compute Sandbox (Route A)", () => {
  it("blocks dangerous globals, prototype escape hatches, and infinite loops", () => {
    const unsafeSamples = [
      "window.location = 'https://evil.example'; return {};",
      "document.cookie; return {};",
      "fetch('https://evil.example'); return {};",
      "eval('1+1'); return {};",
      "const f = Function('return 1'); return {};",
      "process.exit(1); return {};",
      "state.__proto__.polluted = true; return {};",
      "const c = ({}).constructor; return {};",
      "while (true) {} return {};",
      "for (;;) {} return {};",
    ];

    for (const sample of unsafeSamples) {
      const check = validateComputeScriptSafety(sample);
      expect(check.safe, `Expected unsafe: ${sample}`).toBe(false);
    }
  });

  it("allows safe domain strings mentioning words like window or document inside quotes", () => {
    const safeScript = `
      const n = helpers.num(state.cups, 2);
      return { w_kpi: { metrics: [{ label: "window 窗口期", value: n + " 杯", tone: "accent" }] } };
    `;
    expect(validateComputeScriptSafety(safeScript).safe).toBe(true);
  });

  it("executes a novel fitness macro calculator script and verifies live reactivity on state perturbations", () => {
    const initialState = { weightKg: 70, goal: "cut" };
    const baseWidgetData: Record<string, Record<string, unknown>> = {
      w_sliders: {
        sliders: [
          { key: "weightKg", label: "体重", min: 45, max: 120, step: 1, unit: "kg" },
        ],
      },
      w_goal: {
        stateKey: "goal",
        options: [
          { value: "cut", label: "减脂" },
          { value: "bulk", label: "增肌" },
        ],
      },
      w_kpi: {
        metrics: [
          { label: "每日热量", value: "1850 kcal", tone: "accent" },
          { label: "蛋白质", value: "140 g", tone: "positive" },
        ],
      },
      w_table: {
        columns: ["营养素", "克数", "热量"],
        rows: [{ dimension: "蛋白质", values: ["140 g", "560 kcal"] }],
      },
    };

    const script = `
      const w = helpers.clamp(helpers.num(state.weightKg, 70), 40, 150);
      const goal = helpers.str(state.goal, "cut");
      const factor = goal === "bulk" ? 36 : 26;
      const kcal = helpers.round(w * factor);
      const proteinG = helpers.round(w * (goal === "bulk" ? 2.0 : 2.2));
      const fatG = helpers.round((kcal * 0.25) / 9);
      const carbG = Math.max(0, helpers.round((kcal - proteinG * 4 - fatG * 9) / 4));
      return {
        w_kpi: {
          metrics: [
            { label: "每日热量", value: kcal + " kcal", delta: goal === "bulk" ? "增肌盈余" : "减脂缺口", tone: "accent" },
            { label: "蛋白质", value: proteinG + " g", delta: (proteinG * 4) + " kcal", tone: "positive" },
            { label: "碳水化合物", value: carbG + " g", delta: (carbG * 4) + " kcal", tone: "neutral" },
          ],
        },
        w_table: {
          rows: [
            { dimension: "蛋白质", values: [proteinG + " g", (proteinG * 4) + " kcal"] },
            { dimension: "碳水", values: [carbG + " g", (carbG * 4) + " kcal"] },
            { dimension: "脂肪", values: [fatG + " g", (fatG * 9) + " kcal"] },
          ],
        },
      };
    `;

    // Server-side verification (initial + perturbed state)
    const verify = verifyDynamicComputeScript(script, initialState, baseWidgetData);
    expect(verify.valid).toBe(true);
    expect(verify.reactiveVerified).toBe(true);
    expect(verify.patchedWidgets).toEqual(["w_kpi", "w_table"]);
    expect(verify.testedStateKeys).toContain("weightKg");

    // Verify shallow merge preserved columns on w_table while recalculating for 90kg bulk
    const outcome = computeLiveWidgetDataWithMeta(
      "dynamic_js",
      { weightKg: 90, goal: "bulk" },
      baseWidgetData,
      script,
    );
    expect(outcome.mode).toBe("dynamic_js");
    expect(outcome.error).toBeUndefined();
    expect(outcome.data.w_table.columns).toEqual(["营养素", "克数", "热量"]);
    const kpis = outcome.data.w_kpi.metrics as Array<{ label: string; value: string }>;
    expect(kpis[0].value).toBe("3240 kcal");
    expect(kpis[1].value).toBe("180 g");
  });

  it("rejects scripts producing NaN/undefined outputs or ignoring state keys", () => {
    const initialState = { amount: 100 };
    const baseData: Record<string, Record<string, unknown>> = {
      w_slider: { sliders: [{ key: "amount", label: "金额", min: 10, max: 500, step: 10 }] },
      w_kpi: { metrics: [{ label: "结果", value: "100" }] },
    };

    const nanScript = `
      const x = state.missingField / 0;
      return { w_kpi: { metrics: [{ label: "结果", value: x + " 元" }] } };
    `;
    const nanVerify = verifyDynamicComputeScript(nanScript, initialState, baseData);
    expect(nanVerify.valid).toBe(false);
    expect(nanVerify.error).toContain("非法数值");

    const nonReactiveScript = `
      const x = helpers.num(state.wrongKey, 100);
      return { w_kpi: { metrics: [{ label: "结果", value: x + " 元" }] } };
    `;
    const nrVerify = verifyDynamicComputeScript(nonReactiveScript, initialState, baseData);
    expect(nrVerify.valid).toBe(true);
    expect(nrVerify.reactiveVerified).toBe(false);

    // Fallback gracefully on syntax error without throwing
    const broken = executeDynamicCompute("return {{{;", initialState, baseData);
    expect(broken.ok).toBe(false);
    expect(broken.data).toBe(baseData);
  });
});
