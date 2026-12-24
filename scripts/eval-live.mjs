import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const baseUrl = (flag("base-url", process.env.EVAL_BASE_URL || "http://localhost:3000")).replace(/\/+$/, "");
const provider = flag("provider", "ark");
const mode = flag("mode", "turbo_2hop");
const profileFlag = flag("profile", "deepseek-v4.1-flash");
const hardwareFlag = flag("hardware", "default");
const fusionRouteFlag = flag("fusion-route", "route_a");
const llmPolishFlag = flag("polish", "true") !== "false";
const compare = args.includes("--compare");
const compareModels = args.includes("--compare-models");
const compareModes = args.includes("--compare-modes");
const compareHardware = args.includes("--compare-hardware");
const includeGa = args.includes("--include-ga");
const novelOnly = args.includes("--novel");
const save = args.includes("--save");
const casesFilter = flag("cases", "");
const dumpDir = flag("dump-dir", "");

const MODEL_PROFILES = {
  "deepseek-v4.1-flash": {
    label: "DeepSeek V4.1 Flash (主力)",
    dataModel: "deepseek-v4-1-flash-261214",
    stageConfigs: {
      intent: { model: "deepseek-v4-1-flash-261214", thinkingMode: "disabled", temperature: 0.15 },
      widgets: { model: "deepseek-v4-1-flash-261214", thinkingMode: "disabled", reasoningEffort: "minimal", temperature: 0.25 },
      layout: { model: "deepseek-v4-1-flash-261214", thinkingMode: "disabled", reasoningEffort: "minimal", temperature: 0.2 },
    },
  },
  "doubao-seed-turbo": {
    label: "Doubao Seed 2.2 Turbo (对照)",
    dataModel: "doubao-seed-2-2-turbo-261215",
    stageConfigs: {
      intent: { model: "doubao-seed-2-2-turbo-261215", thinkingMode: "disabled", temperature: 0.15 },
      widgets: { model: "doubao-seed-2-2-turbo-261215", thinkingMode: "disabled", reasoningEffort: "minimal", temperature: 0.25 },
      layout: { model: "doubao-seed-2-2-turbo-261215", thinkingMode: "disabled", reasoningEffort: "minimal", temperature: 0.2 },
    },
  },
  "deepseek-v4-flash-ga": {
    label: "DeepSeek V4 Flash GA (260731)",
    dataModel: "deepseek-v4-flash-ga-260731",
    stageConfigs: {
      intent: { model: "deepseek-v4-flash-ga-260731", thinkingMode: "disabled", temperature: 0.15 },
      widgets: { model: "deepseek-v4-flash-ga-260731", thinkingMode: "disabled", reasoningEffort: "minimal", temperature: 0.25 },
      layout: { model: "deepseek-v4-flash-ga-260731", thinkingMode: "disabled", reasoningEffort: "minimal", temperature: 0.2 },
    },
  },
};
MODEL_PROFILES["doubao-seed"] = MODEL_PROFILES["doubao-seed-turbo"];

const envLocalPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envLocalPath)) {
  const raw = fs.readFileSync(envLocalPath, "utf8");
  if (provider === "ark" && !/^ARK_API_KEY=.+/m.test(raw)) {
    console.error("提示：.env.local 中 ARK_API_KEY 似乎为空，请先填入真实 Key 并重启服务。");
  }
} else if (provider === "ark") {
  console.error("提示：未找到 .env.local，请先执行: cp .env.example .env.local 并填入 ARK_API_KEY。");
}

const ALL_CASES = [
  { id: "wave_q1_lamb", expected: "Q1_TOOL", prompt: "我要准备烤羊肉，但不确定准备多少料" },
  { id: "wave_q1_tax", expected: "Q1_TOOL", prompt: "帮我算下年终奖 12 万、平时月薪 2.5 万（年薪 30 万）、专项及社保扣除每年 3.6 万，单独计税和并入综合所得哪种更省税？我想能拖动年终奖和工资看跳档变化。" },
  { id: "wave_q2_dali", expected: "Q2_WORKBENCH", prompt: "帮我们 5 人小团队规划云南大理 4 天团建行程，人均预算 3500 元，想按天切换看时间轴和环洱海路线，还能切换住宿档位和预算看总价结余，并附上团队行前清单。" },
  { id: "wave_q3_rag", expected: "Q3_BRIEF", prompt: "帮我做一份面向技术负责人的企业 AI 知识库选型简报，深度对比 RAG、Fine-tuning 与 Long Context 三条路线的成本、时效性、幻觉风险与演进路线图。" },
  { id: "wave_q4_weather", expected: "Q4_CARD", prompt: "明天台北天气怎么样？需不需要带伞、怎么穿衣服？" },
  { id: "wave_q2_roi_py", expected: "Q2_WORKBENCH", prompt: "基于过去 12 个月抖音、小红书、SEM 和私域 4 个渠道的边际递减模型，用 Python 算出 50 万月度预算的最优分配方案，并让我在界面上实时拖动总预算和渠道占比看预测 GMV 与 ROI。" },
  { id: "edge_boundary_coffee", expected: "Q2_WORKBENCH", prompt: "帮我整理一份家用半自动咖啡机选购对比指南，涵盖研磨、萃取温度和奶泡系统 3 个维度，先不用太复杂。" },
  { id: "edge_simple_fact", expected: "Q4_CARD", prompt: "什么是 REST API？" },
];

// Brand-new unseen interactive prompts with ZERO built-in compute profiles in codebase
const NOVEL_CASES = [
  {
    id: "novel_q1_fitness",
    expected: "Q1_TOOL",
    prompt: "帮我做一个减脂/增肌每日热量与蛋白质、碳水、脂肪配比计算器，能拖动体重和身高、切换活动强度和减脂/增肌目标，实时看到三大营养素克数与热量占比。",
  },
  {
    id: "novel_q1_sip",
    expected: "Q1_TOOL",
    prompt: "帮我算每月定投指数基金的复利收益，想能拖动每月定投金额、预期年化收益率和定投年限，实时对比累计投入本金、复利总收益与期末资产总额。",
  },
  {
    id: "novel_q1_pourover",
    expected: "Q1_TOOL",
    prompt: "帮我做一个手冲咖啡粉水比计算器，能调咖啡粉重（12~30g）、粉水比（1:14~1:18）和热冲/冰手冲模式，实时算出总注水量、闷蒸水量、冰块克数与分段注水节奏。",
  },
];

const HARDWARE_CASES = [
  {
    id: "hw_supermarket_milk",
    expected: "Q1_TOOL",
    prompt: "我在超市买鲜牛奶，想快速挑出蛋白质含量最高、配料最干净、性价比最好的那一款。",
  },
  {
    id: "hw_living_room_sofa",
    expected: "Q1_TOOL",
    prompt: "我想给客厅换一张新沙发，不确定放多长合适、怎么选布艺还是科技布，并帮我按预算控好尺寸与材质。",
  },
];

const SOURCE_CASES = novelOnly ? NOVEL_CASES : ALL_CASES;
const CASES = casesFilter
  ? [...ALL_CASES, ...NOVEL_CASES, ...HARDWARE_CASES].filter((c) =>
      casesFilter.split(",").map((s) => s.trim()).includes(c.id),
    )
  : SOURCE_CASES;

function computeDataCoverage(bp) {
  const widgetIds = new Set(bp.widgetPlan.widgets.map((w) => w.id));
  const coveredIds = new Set();
  for (const entry of bp.dataTrack.widgetData ?? []) {
    if (!widgetIds.has(entry.widgetId)) continue;
    try {
      const parsed = JSON.parse(entry.payloadJson);
      if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) {
        coveredIds.add(entry.widgetId);
      }
    } catch {
      // invalid JSON payload
    }
  }
  return { validJsonCount: coveredIds.size, totalWidgets: widgetIds.size };
}

const HELPERS = Object.freeze({
  num: (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; },
  str: (v, d = "") => (typeof v === "string" && v.length > 0 ? v : d),
  bool: (v, d = false) => (typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : d),
  clamp: (v, min, max) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min),
  round: (v, d = 0) => {
    if (!Number.isFinite(v)) return 0;
    const f = 10 ** Math.max(0, Math.min(6, Math.trunc(d)));
    return Math.round(v * f) / f;
  },
  fmt: (v, d = 0) => (Number.isFinite(v) ? HELPERS.round(v, d).toLocaleString("zh-CN", { minimumFractionDigits: d, maximumFractionDigits: d }) : "0"),
  fmtYuan: (v) => (Number.isFinite(v) ? `¥${Math.round(v).toLocaleString("zh-CN")}` : "¥0"),
  fmtWan: (v) => (Number.isFinite(v) ? `${(v / 10000).toFixed(2)} 万` : "0.00 万"),
  pct: (a, b, d = 1) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? HELPERS.round((a / b) * 100, d) : 0),
});

function verifyDynamicJsInBlueprint(bp) {
  const script = (bp.dataTrack?.computeScript ?? "").trim();
  const hasInteractive = (bp.widgetPlan?.stateModel?.length ?? 0) > 0 &&
    bp.widgetPlan.widgets.some((w) =>
      [
        "parameter_slider",
        "segmented_toggle",
        "stepper_toggle_group",
        "date_time_picker",
        "form_group",
        "filter_bar",
        "tab_switcher",
      ].includes(w.componentType),
    );
  if (!script) {
    return {
      expectedDynamic: hasInteractive,
      hasScript: false,
      reactive: false,
      patchedCount: 0,
      label: hasInteractive ? "NONE" : "static",
    };
  }
  try {
    const initialState = {};
    for (const st of bp.dataTrack.initialState ?? []) {
      try { initialState[st.key] = JSON.parse(st.valueJson); } catch { initialState[st.key] = st.valueJson; }
    }
    const baseData = {};
    for (const wd of bp.dataTrack.widgetData ?? []) {
      try { baseData[wd.widgetId] = JSON.parse(wd.payloadJson); } catch { /* ignore */ }
    }
    const fn = new Function("state", "base", "helpers", `"use strict";\n${script}`);
    const out0 = fn(structuredClone(initialState), structuredClone(baseData), HELPERS);
    const patchedKeys = Object.keys(out0 || {}).filter((k) => k in baseData);
    const snap0 = JSON.stringify(out0);

    // Perturb first slider / stepper / toggle / date preset / form / numeric state
    let reactive = false;
    let mutatedKey = "";
    const probes = [];
    for (const payload of Object.values(baseData)) {
      if (Array.isArray(payload.sliders)) {
        for (const s of payload.sliders) {
          const cur = HELPERS.num(initialState[s.key], s.min);
          const next = Math.abs(s.max - cur) > Math.abs(cur - s.min) ? s.max : s.min;
          probes.push([s.key, next]);
        }
      }
      if (Array.isArray(payload.steppers)) {
        for (const s of payload.steppers) {
          const min = HELPERS.num(s.min, 0);
          const max = HELPERS.num(s.max, min + 10);
          const step = HELPERS.num(s.step, 1) || 1;
          const cur = HELPERS.num(initialState[s.key], min);
          const next = cur + step <= max ? cur + step : cur - step >= min ? cur - step : max;
          if (next !== cur) probes.push([s.key, next]);
        }
      }
      if (Array.isArray(payload.toggles)) {
        for (const t of payload.toggles) {
          if (typeof t.key === "string") {
            probes.push([t.key, !Boolean(initialState[t.key])]);
          }
        }
      }
      if (typeof payload.stateKey === "string" && Array.isArray(payload.options)) {
        const cur = String(initialState[payload.stateKey] ?? "");
        const alt = payload.options.find((o) => o.value !== cur);
        if (alt) probes.push([payload.stateKey, alt.value]);
      }
      if (typeof payload.stateKey === "string" && Array.isArray(payload.quickPresets)) {
        const cur = String(initialState[payload.stateKey] ?? "");
        const alt = payload.quickPresets.find((p) => String(p.value) !== cur);
        if (alt) probes.push([payload.stateKey, alt.value]);
      }
      if (Array.isArray(payload.timeSlots) && payload.timeSlots.length > 1) {
        const tKey =
          typeof payload.timeStateKey === "string" && payload.timeStateKey
            ? payload.timeStateKey
            : typeof payload.stateKey === "string" && payload.stateKey
              ? `${payload.stateKey}Time`
              : null;
        if (tKey) {
          const cur = String(initialState[tKey] ?? "");
          const alt = payload.timeSlots.find((slot) => String(slot) !== cur);
          if (alt !== undefined) probes.push([tKey, String(alt)]);
        }
      }
      if (Array.isArray(payload.fields)) {
        for (const f of payload.fields) {
          if (f.inputType === "number") {
            const cur = HELPERS.num(initialState[f.key], 10);
            probes.push([f.key, cur === 0 ? 10 : Math.round(cur * 1.5)]);
          }
        }
      }
    }
    for (const [k, nextVal] of probes.slice(0, 3)) {
      const out1 = fn(structuredClone({ ...initialState, [k]: nextVal }), structuredClone(baseData), HELPERS);
      if (JSON.stringify(out1) !== snap0) {
        reactive = true;
        mutatedKey = `${k}→${nextVal}`;
        break;
      }
    }
    return {
      expectedDynamic: hasInteractive,
      hasScript: true,
      reactive,
      patchedCount: patchedKeys.length,
      mutatedKey,
      label: reactive ? `JS✓(${patchedKeys.length}w)` : `JS-static(${patchedKeys.length}w)`,
    };
  } catch (err) {
    return {
      expectedDynamic: hasInteractive,
      hasScript: true,
      reactive: false,
      patchedCount: 0,
      label: `JS-ERR:${String(err).slice(0, 20)}`,
    };
  }
}

async function runBatch(batchLabel, executionMode, profileKey, llmPolish, hardwareScenario = "default") {
  const prof = MODEL_PROFILES[profileKey] ?? MODEL_PROFILES["deepseek-v4.1-flash"];
  console.log(`\n▶ 运行评测批次：[${batchLabel}] provider=${provider}, mode=${executionMode}, hardware=${hardwareScenario}, profile=${profileKey}, llmPolish=${llmPolish}`);
  const results = [];
  for (const c of CASES) {
    const t0 = Date.now();
    try {
      const res = await fetch(`${baseUrl}/api/pipeline/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: c.prompt,
          provider,
          hardwareScenario,
          fusionRoute: fusionRouteFlag,
          executionMode,
          adaptiveThinking: true,
          llmPolish,
          startFrom: "intent",
          dataModel: prof.dataModel,
          stageConfigs: prof.stageConfigs,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        console.log(`  ✗ ${c.id}: HTTP ${res.status} — ${json.message || "failed"}`);
        results.push({ id: c.id, ok: false, error: json.message || `HTTP ${res.status}` });
        continue;
      }
      const bp = json.blueprint;
      const wallMs = Date.now() - t0;
      const intentMs = bp.telemetry.intent.latencyMs ?? 0;
      const planMs =
        executionMode === "turbo_2hop"
          ? 0
          : executionMode === "fast_merged"
            ? bp.telemetry.widgets.latencyMs ?? 0
            : (bp.telemetry.widgets.latencyMs ?? 0) + (bp.telemetry.layout.latencyMs ?? 0);
      const dataMs = bp.assemblyTelemetry?.latencyMs ?? 0;
      const polishMs = bp.polishTelemetry?.latencyMs ?? 0;
      const polishIsLlm = bp.polishTelemetry?.provider === "ark";
      const customSlotMs = bp.customSlotTelemetry?.latencyMs ?? 0;
      const customSlotModel = bp.customSlotTelemetry?.model ?? "";
      const customSlotFallback = customSlotModel.includes("fallback");
      const tokens =
        bp.telemetry.intent.totalTokens +
        bp.telemetry.widgets.totalTokens +
        bp.telemetry.layout.totalTokens +
        (bp.assemblyTelemetry?.totalTokens ?? 0) +
        (bp.polishTelemetry?.totalTokens ?? 0) +
        (bp.customSlotTelemetry?.totalTokens ?? 0);
      const reasoningTokens =
        (bp.telemetry.intent.reasoningTokens ?? 0) +
        (bp.telemetry.widgets.reasoningTokens ?? 0) +
        (bp.telemetry.layout.reasoningTokens ?? 0) +
        (bp.assemblyTelemetry?.reasoningTokens ?? 0);
      const retries =
        (bp.telemetry.intent.repairedByRetry ? 1 : 0) +
        (bp.telemetry.widgets.repairedByRetry ? 1 : 0) +
        (bp.telemetry.layout.repairedByRetry ? 1 : 0) +
        (bp.assemblyTelemetry?.repairedByRetry ? 1 : 0) +
        (bp.polishTelemetry?.repairedByRetry ? 1 : 0);
      const dataFallback = Boolean(
        bp.assemblyTelemetry?.model?.includes("mock fallback"),
      );
      const cov = computeDataCoverage(bp);
      const dyn = verifyDynamicJsInBlueprint(bp);
      const q = bp.intent.quadrantAssessment.quadrant;
      const channels = Array.from(
        new Set((bp.intent.fiveQuestions?.acquisitionPlan ?? []).map((a) => `${a.channel}/${a.runtime}`)),
      );
      const sensors = bp.intent.hardwareAdaptation?.sensorInputs ?? [];
      const row = {
        id: c.id,
        ok: true,
        hardware: bp.hardwareScenario ?? hardwareScenario,
        expected: c.expected,
        actual: q,
        eff: bp.intent.quadrantAssessment.efficiencyScore,
        cnt: bp.intent.quadrantAssessment.contentScore,
        matched: q === c.expected,
        score: bp.integrity.score,
        errors: bp.integrity.errors.length,
        warnings: bp.integrity.warnings.length,
        widgets: bp.widgetPlan.widgets.length,
        widgetTypes: bp.widgetPlan.widgets.map((w) => w.componentType),
        archetype: bp.layoutPlan.archetype,
        channels,
        sensors,
        quadrantShiftNote: bp.intent.hardwareAdaptation?.quadrantShiftNote ?? "",
        dataCovered: `${cov.validJsonCount}/${cov.totalWidgets}`,
        dataCoverageRatio: cov.totalWidgets ? cov.validJsonCount / cov.totalWidgets : 1,
        dataFallback,
        dynExpected: dyn.expectedDynamic,
        dynReactive: dyn.reactive,
        dynLabel: dyn.label,
        dynMutated: dyn.mutatedKey ?? "",
        hops: bp.llmHops,
        intentMs,
        planMs,
        dataMs,
        polishMs,
        polishIsLlm,
        customSlotMs,
        customSlotModel,
        customSlotFallback,
        customSlotTitle: bp.customSlot?.title ?? "",
        polishTheme: `${bp.polish.accent}/${bp.polish.density}/${bp.polish.surfaceTone}`,
        latencyMs: bp.totalLatencyMs ?? wallMs,
        tokens,
        reasoningTokens,
        retries,
        warningCodes: bp.integrity.warnings.map((w) => w.code),
        errorCodes: bp.integrity.errors.map((e) => e.code),
      };
      results.push(row);

      if (dumpDir) {
        fs.mkdirSync(dumpDir, { recursive: true });
        fs.writeFileSync(
          path.join(dumpDir, `${profileKey}__${executionMode}__${hardwareScenario}__${c.id}.json`),
          JSON.stringify(bp, null, 2),
          "utf8",
        );
      }

      const routeBStr =
        fusionRouteFlag === "route_b"
          ? ` | routeB=${customSlotFallback ? "FALLBACK" : "LIVE ✓"}(${customSlotMs}ms, "${row.customSlotTitle}")`
          : "";
      const stageStr =
        executionMode === "turbo_2hop"
          ? `t123:${intentMs}/d+p:${dataMs}(pol:${polishMs})`
          : `i:${intentMs}/p:${planMs}/d+p:${dataMs}(pol:${polishMs})`;
      console.log(
        `  ${row.score >= 85 && !row.dataFallback ? "✓" : "!"} [${hardwareScenario}] ${c.id}: ${q} (eff=${row.eff},cnt=${row.cnt}) | score=${row.score} | w=${row.widgets} (${row.archetype}) data=${row.dataCovered} ${row.dynLabel} | ch=[${channels.join(",")}] | ${row.latencyMs}ms (${stageStr})${routeBStr} | ${row.tokens}t${retries ? ` retry=${retries}` : ""}`,
      );
      if (sensors.length > 0 || row.quadrantShiftNote) {
        console.log(`      ↳ sensors=${JSON.stringify(sensors)} | shift="${row.quadrantShiftNote}"`);
      }
    } catch (err) {
      console.log(`  ✗ ${c.id}: ${err instanceof Error ? err.message : String(err)}`);
      results.push({ id: c.id, ok: false, error: String(err) });
    }
  }
  return results;
}

function summarize(name, profileKey, executionMode, rows) {
  const okRows = rows.filter((r) => r.ok);
  const latencies = okRows.map((r) => r.latencyMs).sort((a, b) => a - b);
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);
  const p50Ms = latencies.length ? latencies[Math.floor((latencies.length - 1) * 0.5)] : 0;
  const p95Ms = latencies.length ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)] : 0;
  const avgScore = okRows.length ? (okRows.reduce((a, b) => a + b.score, 0) / okRows.length).toFixed(1) : "0";
  const avgCov = okRows.length
    ? ((okRows.reduce((a, b) => a + b.dataCoverageRatio, 0) / okRows.length) * 100).toFixed(1)
    : "0";
  const matchCount = okRows.filter((r) => r.matched).length;
  const tokens = okRows.reduce((a, b) => a + b.tokens, 0);
  const retries = okRows.reduce((a, b) => a + b.retries, 0);
  const fallbacks = okRows.filter((r) => r.dataFallback).length;
  const llmPolishCount = okRows.filter((r) => r.polishIsLlm).length;
  const dynExpectedCount = okRows.filter((r) => r.dynExpected).length;
  const dynReactiveCount = okRows.filter((r) => r.dynReactive).length;
  return {
    name,
    profileKey,
    executionMode,
    okCount: okRows.length,
    total: rows.length,
    matchCount,
    avgScore,
    avgCov,
    avgMs: avg(latencies),
    p50Ms,
    p95Ms,
    avgIntentMs: avg(okRows.map((r) => r.intentMs)),
    avgPlanMs: avg(okRows.map((r) => r.planMs)),
    avgDataMs: avg(okRows.map((r) => r.dataMs)),
    avgPolishMs: avg(okRows.map((r) => r.polishMs)),
    tokens,
    retries,
    fallbacks,
    llmPolishCount,
    dynExpectedCount,
    dynReactiveCount,
    rows,
  };
}

function toMarkdown(summaries, parallelWallMs = null) {
  const lines = [`# AUI 实测对比报告 (${new Date().toISOString()})`, ""];

  if (parallelWallMs !== null && summaries.length > 1) {
    const serialSumMs = summaries.reduce((acc, s) => acc + s.avgMs, 0);
    const speedup = parallelWallMs > 0 ? (serialSumMs / parallelWallMs).toFixed(2) : "1.00";
    lines.push(
      `> **三端硬件并行实测**：总墙钟耗时 **${parallelWallMs}ms**（各端单独耗时之和 ${serialSumMs}ms，并行提速 **${speedup}×**）`,
      "",
    );
  }

  if (summaries.length > 1) {
    lines.push("## 汇总对比（Head-to-Head）", "");
    lines.push("| 方案 | 成功 | 象限命中 | 完整性 | 左轨覆盖 | 动态JS联动 | LLM融合 | 平均耗时 (P50 / P95) | 总 Tokens | 重试/回退 |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const s of summaries) {
      lines.push(
        `| **${s.name}** | ${s.okCount}/${s.total} | ${s.matchCount}/${s.total} | ${s.avgScore}/100 | ${s.avgCov}% | ${s.dynReactiveCount}/${s.dynExpectedCount} | ${s.llmPolishCount}/${s.total} | **${s.avgMs}ms** (${s.p50Ms}/${s.p95Ms}ms) | ${s.tokens} | ${s.retries}/${s.fallbacks} |`,
      );
    }
    lines.push("");
  }

  for (const s of summaries) {
    lines.push(`## 明细：${s.name}（provider=\`${provider}\`, mode=\`${s.executionMode}\`, route=\`${fusionRouteFlag}\`）`);
    lines.push(
      `- 成功：**${s.okCount}/${s.total}** · 象限命中：**${s.matchCount}/${s.total}** · 完整性：**${s.avgScore}/100** · 左轨覆盖：**${s.avgCov}%** · 动态JS联动：**${s.dynReactiveCount}/${s.dynExpectedCount}** · LLM Polish：**${s.llmPolishCount}/${s.total}** (均耗 ${s.avgPolishMs}ms 并行)`,
    );
    lines.push(
      `- 平均耗时：**${s.avgMs}ms**（P50: ${s.p50Ms}ms / P95: ${s.p95Ms}ms）· 总 Tokens：**${s.tokens}** · 重试：${s.retries} · 回退：${s.fallbacks}`,
      "",
    );
    lines.push("| Case | 象限 (效/内) | 完整性 | 控件/数据 | 采集渠道 | 动态 JS 算力 | 总耗时 | Tokens | 备注 |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const r of s.rows) {
      if (!r.ok) {
        lines.push(`| \`${r.id}\` | ERROR | - | - | - | - | - | - | ${r.error} |`);
      } else {
        const notes = [];
        if (r.quadrantShiftNote) notes.push(r.quadrantShiftNote);
        if (r.dynMutated) notes.push(`探针:${r.dynMutated}`);
        if (fusionRouteFlag === "route_b") {
          notes.push(`RouteB:${r.customSlotFallback ? "fallback" : "live"}(${r.customSlotMs}ms)`);
        }
        if (r.errorCodes.length) notes.push(`err:${r.errorCodes.join(",")}`);
        if (r.warningCodes.length) notes.push(`warn:${r.warningCodes.join(",")}`);
        if (r.retries) notes.push(`retry:${r.retries}`);
        if (r.dataFallback) notes.push("DATA_FALLBACK");
        lines.push(
          `| \`${r.id}\` | ${r.actual} (${r.eff}/${r.cnt}) | ${r.score} | ${r.widgets} (${r.dataCovered}) | ${(r.channels ?? []).join(", ")} | ${r.dynLabel} | **${r.latencyMs}ms** | ${r.tokens} | ${notes.join(" · ") || "-"} |`,
        );
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

const runs = [];
if (compareHardware) {
  const prof = MODEL_PROFILES[profileFlag] ?? MODEL_PROFILES["deepseek-v4.1-flash"];
  runs.push({ name: `${prof.label} · default (默认桌面)`, profileKey: profileFlag, executionMode: mode, llmPolish: llmPolishFlag, hardwareScenario: "default" });
  runs.push({ name: `${prof.label} · ai_glasses_rgb (AI 眼镜 Meta Display)`, profileKey: profileFlag, executionMode: mode, llmPolish: llmPolishFlag, hardwareScenario: "ai_glasses_rgb" });
  runs.push({ name: `${prof.label} · smartphone (iPhone 18 Pro)`, profileKey: profileFlag, executionMode: mode, llmPolish: llmPolishFlag, hardwareScenario: "smartphone" });
} else if (compareModels) {
  runs.push({ name: `${MODEL_PROFILES["deepseek-v4.1-flash"].label} · ${mode}`, profileKey: "deepseek-v4.1-flash", executionMode: mode, llmPolish: llmPolishFlag, hardwareScenario: hardwareFlag });
  runs.push({ name: `${MODEL_PROFILES["doubao-seed-turbo"].label} · ${mode}`, profileKey: "doubao-seed-turbo", executionMode: mode, llmPolish: llmPolishFlag, hardwareScenario: hardwareFlag });
  if (includeGa) {
    runs.push({ name: `${MODEL_PROFILES["deepseek-v4-flash-ga"].label} · ${mode}`, profileKey: "deepseek-v4-flash-ga", executionMode: mode, llmPolish: llmPolishFlag, hardwareScenario: hardwareFlag });
  }
} else if (compareModes || compare) {
  const prof = MODEL_PROFILES[profileFlag] ?? MODEL_PROFILES["deepseek-v4.1-flash"];
  runs.push({ name: `${prof.label} · fast_merged (3跳)`, profileKey: profileFlag, executionMode: "fast_merged", llmPolish: llmPolishFlag, hardwareScenario: hardwareFlag });
  runs.push({ name: `${prof.label} · turbo_2hop (2跳)`, profileKey: profileFlag, executionMode: "turbo_2hop", llmPolish: llmPolishFlag, hardwareScenario: hardwareFlag });
} else {
  const prof = MODEL_PROFILES[profileFlag] ?? MODEL_PROFILES["deepseek-v4.1-flash"];
  runs.push({ name: `${prof.label} · ${mode} · ${hardwareFlag}`, profileKey: profileFlag, executionMode: mode, llmPolish: llmPolishFlag, hardwareScenario: hardwareFlag });
}

let summaries = [];
let parallelWallMs = null;
if (compareHardware) {
  const wallStart = Date.now();
  console.log(`\n⚡ 并行启动 3 种硬件平台评测 (${runs.map((r) => r.hardwareScenario).join(" || ")})...`);
  summaries = await Promise.all(
    runs.map(async (r) =>
      summarize(
        r.name,
        r.profileKey,
        r.executionMode,
        await runBatch(r.name, r.executionMode, r.profileKey, r.llmPolish, r.hardwareScenario),
      ),
    ),
  );
  parallelWallMs = Math.max(1, Date.now() - wallStart);
} else {
  for (const r of runs) {
    summaries.push(
      summarize(
        r.name,
        r.profileKey,
        r.executionMode,
        await runBatch(r.name, r.executionMode, r.profileKey, r.llmPolish, r.hardwareScenario),
      ),
    );
  }
}

const md = toMarkdown(summaries, parallelWallMs);
console.log("\n" + md);

if (save) {
  const dir = path.resolve(process.cwd(), "docs/eval-reports");
  fs.mkdirSync(dir, { recursive: true });
  const suffix = compareHardware ? "hardware" : novelOnly ? "novel" : compareModels ? "models" : compare || compareModes ? "modes" : profileFlag;
  const filename = `eval-${provider}-${suffix}-${new Date().toISOString().replace(/[:.]/g, "-")}.md`;
  fs.writeFileSync(path.join(dir, filename), md, "utf8");
  console.log(`已保存报告至 docs/eval-reports/${filename}`);
}
