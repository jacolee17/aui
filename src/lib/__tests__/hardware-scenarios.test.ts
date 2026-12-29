import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  GLASSES_BG_SCENES,
  GLASSES_BLEND_MODES,
  HARDWARE_SCENARIO_IDS,
  HARDWARE_SCENARIOS,
  detectGlassesBgScene,
} from "@/lib/catalog/hardware";
import { zodToStrictJsonSchema } from "@/lib/schemas/json-schema";
import { runPipeline } from "@/lib/pipeline/orchestrator";
import { validatePipelineIntegrity } from "@/lib/pipeline/validator";
import { buildIntentPrompt } from "@/lib/prompts/intent-prompt";
import {
  TurboWireSchema,
  buildTurboPlanPrompt,
  hydrateTurboWire,
} from "@/lib/prompts/turbo-plan-prompt";
import { IntentResultSchema } from "@/lib/schemas/intent";
import { PipelineRunRequestSchema } from "@/lib/schemas/pipeline";

function assertStrictObjectCompliance(schema: unknown, path = "root") {
  if (!schema || typeof schema !== "object") return;
  const obj = schema as Record<string, unknown>;
  if (obj.type === "object" && obj.properties && typeof obj.properties === "object") {
    const propKeys = Object.keys(obj.properties as Record<string, unknown>);
    expect(obj.additionalProperties, `${path}.additionalProperties`).toBe(false);
    expect(Array.isArray(obj.required), `${path}.required`).toBe(true);
    for (const key of propKeys) {
      expect(
        (obj.required as string[]).includes(key),
        `${path}.required must include "${key}"`,
      ).toBe(true);
      assertStrictObjectCompliance(
        (obj.properties as Record<string, unknown>)[key],
        `${path}.${key}`,
      );
    }
  }
  if (obj.items) {
    assertStrictObjectCompliance(obj.items, `${path}[]`);
  }
}

describe("Hardware scenarios — Phase 1 reasoning & constraints", () => {
  it("keeps IntentResultSchema (with hardwareAdaptation & sensor enums) 100% strict JSON Schema compliant", () => {
    const strict = zodToStrictJsonSchema(IntentResultSchema, "intent_hw");
    assertStrictObjectCompliance(strict.schema, "IntentResultSchema");

    const parsedReq = PipelineRunRequestSchema.parse({ prompt: "测试烤羊肉" });
    expect(parsedReq.hardwareScenario).toBe("default");
    expect(HARDWARE_SCENARIO_IDS).toEqual([
      "default",
      "ai_glasses_rgb",
      "android_xr_glasses",
      "pico_os_6",
      "smartphone",
    ]);
  });

  it("injects distinct Meta Ray-Ban Display & iPhone 18 Pro Phase 1 reasoning guidance into Intent & Turbo prompts", () => {
    const glassesIntentPrompt = buildIntentPrompt("我要准备烤羊肉", "ai_glasses_rgb");
    expect(glassesIntentPrompt.system).toContain("Meta Ray-Ban Display");
    expect(glassesIntentPrompt.system).toContain("Neural Band");
    expect(glassesIntentPrompt.system).toContain("600×600");
    expect(glassesIntentPrompt.system).toContain("camera_vision");
    expect(glassesIntentPrompt.system).toContain("edge_vlm");
    expect(glassesIntentPrompt.user).toContain("ai_glasses_rgb");

    const phoneTurboPrompt = buildTurboPlanPrompt("我想给客厅换新沙发测尺寸", "smartphone");
    expect(phoneTurboPrompt.system).toContain("iPhone 18 Pro");
    expect(phoneTurboPrompt.system).toContain("LiDAR");
    expect(phoneTurboPrompt.system).toContain("Visual Intelligence");
    expect(phoneTurboPrompt.system).toContain("device_sensor");
    expect(phoneTurboPrompt.system).toContain("3~6");
    expect(phoneTurboPrompt.user).toContain("smartphone");
  });

  it("hydrates TurboWire with camera_vision/edge_vlm and forces HUD single-column for ai_glasses_rgb", () => {
    const wire = TurboWireSchema.parse({
      intent: {
        uiNeeded: true,
        primaryIntent: "calculate_simulate",
        taskDomain: "烹饪备料",
        taskTitle: "烤羊肉 HUD 备料",
        coreProblem: "第一视角估重并算腌料配比",
        nextActions: ["镜头扫视羊肉确认份量", "语音切换辣度"],
        decisions: [{ k: "flavor", q: "口味偏辣还是原味？", range: "原味/微辣/重辣" }],
        requiredInfo: ["肉重估测", "核心腌料克数"],
        acq: [
          { n: "桌上羊肉份量与肥瘦", ch: "camera_vision", rt: "edge_vlm", d: "RGB镜头实时估重" },
          { n: "调料克数配比", ch: "compute", rt: "browser_js", d: "按克重实时换算" },
        ],
        hw: {
          inputs: ["RGB 镜头估重", "自然语音微调", "镜腿滑动切换"],
          sensors: ["RGB 镜头识别羊肉重量与肥瘦"],
          constraint: "窄视场 HUD 单栏轻卡（≤4 模块）",
          shift: "以视觉估重替代滑块手填，收敛为极简 Q1 HUD",
        },
        runtime: "browser_js",
        eff: 6,
        cnt: 3,
        quadrant: "Q1_TOOL",
        rationale: "语音快调+视觉估重，极简 HUD",
      },
      state: [{ k: "flavor", label: "口味", t: "string", def: "微辣" }],
      widgets: [
        { id: "w_head", type: "header_summary", title: "烤羊肉 HUD 备料", reads: [], writes: [], hint: "视觉估重约 1.5kg" },
        { id: "w_flavor", type: "segmented_toggle", title: "口味", reads: ["flavor"], writes: ["flavor"], hint: "原味/微辣/重辣" },
        { id: "w_kpi", type: "kpi_metric_row", title: "核心调料", reads: ["flavor"], writes: [], hint: "盐/孜然/辣椒面" },
      ],
      layout: {
        archetype: "sidebar_controls_main_canvas",
        sections: [
          {
            role: "primary_workspace",
            title: "主区",
            type: "split",
            slots: [
              { w: "w_head", span: 12, emp: "normal" },
              { w: "w_flavor", span: 4, emp: "normal" },
              { w: "w_kpi", span: 8, emp: "hero" },
            ],
          },
        ],
      },
    });

    const hydrated = hydrateTurboWire(wire, "ai_glasses_rgb");
    expect(hydrated.intent.hardwareAdaptation.hardware).toBe("ai_glasses_rgb");
    expect(hydrated.intent.hardwareAdaptation.sensorInputs).toContain("RGB 镜头识别羊肉重量与肥瘦");
    expect(hydrated.intent.fiveQuestions.acquisitionPlan[0]?.channel).toBe("camera_vision");
    expect(hydrated.intent.fiveQuestions.acquisitionPlan[0]?.runtime).toBe("edge_vlm");
    expect(hydrated.layoutPlan.archetype).toBe("single_column_flow");
    expect(hydrated.layoutPlan.viewport).toBe("inline_card");
    for (const sec of hydrated.layoutPlan.sections) {
      expect(sec.layoutType).toBe("stack");
      for (const slot of sec.slots) {
        expect(slot.colSpan).toBe(12);
      }
    }
    const integrity = validatePipelineIntegrity(
      hydrated.intent,
      hydrated.widgetPlan,
      hydrated.layoutPlan,
    );
    expect(integrity.valid).toBe(true);
    expect(integrity.score).toBe(100);
  });

  it("differentiates Phase 1 reasoning and UI layout across default, ai_glasses_rgb, and smartphone in Mock pipeline", async () => {
    const prompt = "我要准备烤羊肉，但不确定准备多少料";
    const [desktopBp, glassesBp, phoneBp] = await Promise.all([
      runPipeline({ prompt, provider: "mock", hardwareScenario: "default" }, { mockDelayMs: 0 }),
      runPipeline({ prompt, provider: "mock", hardwareScenario: "ai_glasses_rgb" }, { mockDelayMs: 0 }),
      runPipeline({ prompt, provider: "mock", hardwareScenario: "smartphone" }, { mockDelayMs: 0 }),
    ]);

    expect(desktopBp.hardwareScenario).toBe("default");
    expect(glassesBp.hardwareScenario).toBe("ai_glasses_rgb");
    expect(phoneBp.hardwareScenario).toBe("smartphone");

    // AI Glasses: RGB camera vision + edge_vlm, unrestricted widget count (no <=4 truncation), avoidWidgets converted, single_column_flow, priority-sorted, 100/100
    expect(glassesBp.intent.hardwareAdaptation.hardware).toBe("ai_glasses_rgb");
    expect(glassesBp.intent.hardwareAdaptation.sensorInputs.length).toBeGreaterThan(0);
    expect(glassesBp.intent.fiveQuestions.nextActions.join(" ")).toContain("无需语音追问");
    expect(
      glassesBp.intent.fiveQuestions.acquisitionPlan.some(
        (a) => a.channel === "camera_vision" && a.runtime === "edge_vlm",
      ),
    ).toBe(true);
    expect(glassesBp.widgetPlan.widgets.length).toBe(desktopBp.widgetPlan.widgets.length);
    for (const w of glassesBp.widgetPlan.widgets) {
      expect(HARDWARE_SCENARIOS.ai_glasses_rgb.avoidWidgets).not.toContain(w.componentType);
    }
    const glassesSlotTypes = glassesBp.layoutPlan.sections[0].slots.map((s) => {
      return glassesBp.widgetPlan.widgets.find((w) => w.id === s.widgetId)!.componentType;
    });
    expect(glassesSlotTypes[0]).toBe("header_summary");
    expect(glassesSlotTypes.indexOf("kpi_metric_row")).toBeLessThan(
      glassesSlotTypes.indexOf("key_value_details"),
    );
    expect(glassesBp.layoutPlan.archetype).toBe("single_column_flow");
    expect(glassesBp.layoutPlan.viewport).toBe("inline_card");
    expect(glassesBp.integrity.valid).toBe(true);
    expect(glassesBp.integrity.score).toBe(100);
    expect(glassesBp.markdownSpec).toContain("Meta AI 眼镜");

    // Smartphone: task-driven camera_vision (Visual Intelligence without fabricating GPS/LiDAR), <=6 widgets, 100/100
    expect(phoneBp.intent.hardwareAdaptation.hardware).toBe("smartphone");
    expect(
      phoneBp.intent.fiveQuestions.acquisitionPlan.some(
        (a) => a.channel === "camera_vision" || a.channel === "device_sensor",
      ),
    ).toBe(true);
    expect(phoneBp.widgetPlan.widgets.length).toBeLessThanOrEqual(
      HARDWARE_SCENARIOS.smartphone.maxRecommendedWidgets,
    );
    expect(phoneBp.integrity.valid).toBe(true);
    expect(phoneBp.integrity.score).toBe(100);

    // Also test a heavy desktop Q2 prompt (Schedule with calendar_agenda) on glasses & smartphone
    const schedulePrompt = "帮我整理下周产品评审周日程与待办，检查冲突";
    const [schedGlasses, schedPhone] = await Promise.all([
      runPipeline({ prompt: schedulePrompt, provider: "mock", hardwareScenario: "ai_glasses_rgb" }, { mockDelayMs: 0 }),
      runPipeline({ prompt: schedulePrompt, provider: "mock", hardwareScenario: "smartphone" }, { mockDelayMs: 0 }),
    ]);
    expect(
      schedGlasses.widgetPlan.widgets.some((w) => w.componentType === "calendar_agenda"),
    ).toBe(false);
    expect(schedGlasses.widgetPlan.widgets.length).toBeGreaterThanOrEqual(4);
    expect(schedGlasses.integrity.score).toBe(100);
    expect(
      schedPhone.widgetPlan.widgets.some((w) => w.componentType === "calendar_agenda"),
    ).toBe(false);
    expect(schedPhone.integrity.score).toBe(100);
  });

  it("emits HARDWARE_WIDGET_UNSUITABLE warning (without widget-count penalty) when desktop-heavy widgets are placed on AI Glasses", async () => {
    const desktopBp = await runPipeline(
      { prompt: "我要准备烤羊肉，但不确定准备多少料", provider: "mock", hardwareScenario: "default" },
      { mockDelayMs: 0 },
    );
    const mismatchedIntent = structuredClone(desktopBp.intent);
    mismatchedIntent.hardwareAdaptation.hardware = "ai_glasses_rgb";

    // Desktop lamb wave has 7 widgets including comparison_table
    const report = validatePipelineIntegrity(
      mismatchedIntent,
      desktopBp.widgetPlan,
      desktopBp.layoutPlan,
    );
    expect(
      report.warnings.some((w) => w.code === "HARDWARE_WIDGET_UNSUITABLE"),
    ).toBe(true);
    expect(
      report.warnings.some((w) => w.code === "QUADRANT_WIDGET_BUDGET"),
    ).toBe(false);
  });

  it("sorts AI glasses TurboWire widgets by canonical information priority and includes proactive visual rules in prompts", () => {
    const glassesIntentPrompt = buildIntentPrompt("现在能拍吗", "ai_glasses_rgb");
    expect(glassesIntentPrompt.system).toContain("主动视觉全显");
    expect(glassesIntentPrompt.system).toContain("严禁默认用户会语音追问");

    const wire = TurboWireSchema.parse({
      intent: {
        uiNeeded: true,
        primaryIntent: "monitor_check",
        taskDomain: "摄影决策",
        taskTitle: "拍摄条件 HUD",
        coreProblem: "判断当前光线与构图是否可直接拍摄",
        nextActions: ["抬眼查看判定与参数", "必要时轻捏切换模式"],
        decisions: [{ k: "mode", q: "拍摄模式", range: "人像/风景" }],
        requiredInfo: ["能否拍摄判定", "光线与风险", "推荐参数"],
        acq: [
          { n: "环境光线与构图", ch: "camera_vision", rt: "edge_vlm", d: "12MP镜头实时检测" },
        ],
        hw: {
          inputs: ["RGB 镜头实时检测", "Neural Band 切换"],
          sensors: ["12MP RGB 自动测光与逆光识别"],
          constraint: "主动视觉全显单列 HUD",
          shift: "先不限控件再合并同类按优先级排序",
        },
        runtime: "none",
        eff: 6,
        cnt: 5,
        quadrant: "Q1_TOOL",
        rationale: "主动视觉直出拍摄判定",
      },
      state: [{ k: "mode", label: "模式", t: "string", def: "人像" }],
      widgets: [
        { id: "w_kv", type: "key_value_details", title: "完整条件明细", reads: [], writes: [], hint: "光线/逆光/风速" },
        { id: "w_toggle", type: "segmented_toggle", title: "拍摄模式", reads: ["mode"], writes: ["mode"], hint: "人像/风景" },
        { id: "w_alert", type: "alert_callout", title: "现在能拍吗", reads: [], writes: [], hint: "可直接拍" },
        { id: "w_head", type: "header_summary", title: "拍摄状态", reads: [], writes: [], hint: "实时检测" },
      ],
      layout: {
        archetype: "single_column_flow",
        sections: [
          {
            role: "primary_workspace",
            title: "主区",
            type: "stack",
            slots: [
              { w: "w_kv", span: 12, emp: "normal" },
              { w: "w_toggle", span: 12, emp: "normal" },
              { w: "w_alert", span: 12, emp: "hero" },
              { w: "w_head", span: 12, emp: "normal" },
            ],
          },
        ],
      },
    });
    const hydrated = hydrateTurboWire(wire, "ai_glasses_rgb");
    const orderedIds = hydrated.layoutPlan.sections[0].slots.map((s) => s.widgetId);
    expect(orderedIds).toEqual(["w_head", "w_alert", "w_toggle", "w_kv"]);
  });

  it("auto-selects contextual POV photos for Meta Display optical blend HUD and ships all backdrop assets", () => {
    expect(detectGlassesBgScene("戴着眼镜拍超市货架上的燕麦饮品配料表")).toBe("shelf");
    expect(detectGlassesBgScene("我要准备烤羊肉，不确定准备多少料")).toBe("grill");
    expect(detectGlassesBgScene("北京元旦天气")).toBe("street");

    expect(GLASSES_BLEND_MODES).toContain("screen");
    expect(GLASSES_BLEND_MODES).toContain("plus-lighter");

    for (const id of ["street", "shelf", "grill"] as const) {
      const url = GLASSES_BG_SCENES[id].imageUrl;
      expect(url).toBeTruthy();
      const absPath = path.join(process.cwd(), "public", url!.replace(/^\//, ""));
      expect(existsSync(absPath), `missing backdrop image: ${absPath}`).toBe(true);
    }
  });
});
