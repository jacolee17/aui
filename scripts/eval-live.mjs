import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const baseUrl = (flag("base-url", process.env.EVAL_BASE_URL || "http://localhost:3000")).replace(/\/+$/, "");
const provider = flag("provider", "ark");
const mode = flag("mode", "fast_merged");
const profileFlag = flag("profile", "deepseek-v4.1-flash");
const llmPolishFlag = flag("polish", "true") !== "false";
const compare = args.includes("--compare");
const compareModels = args.includes("--compare-models");
const compareModes = args.includes("--compare-modes");
const includeGa = args.includes("--include-ga");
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
// Backwards-compatible alias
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

const CASES = casesFilter
  ? ALL_CASES.filter((c) => casesFilter.split(",").map((s) => s.trim()).includes(c.id))
  : ALL_CASES;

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

async function runBatch(batchLabel, executionMode, profileKey, llmPolish) {
  const prof = MODEL_PROFILES[profileKey] ?? MODEL_PROFILES["deepseek-v4.1-flash"];
  console.log(`\n▶ 运行评测批次：[${batchLabel}] provider=${provider}, mode=${executionMode}, profile=${profileKey}, llmPolish=${llmPolish}`);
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
      const tokens =
        bp.telemetry.intent.totalTokens +
        bp.telemetry.widgets.totalTokens +
        bp.telemetry.layout.totalTokens +
        (bp.assemblyTelemetry?.totalTokens ?? 0) +
        (bp.polishTelemetry?.totalTokens ?? 0);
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
      const q = bp.intent.quadrantAssessment.quadrant;
      const row = {
        id: c.id,
        ok: true,
        expected: c.expected,
        actual: q,
        matched: q === c.expected,
        score: bp.integrity.score,
        errors: bp.integrity.errors.length,
        warnings: bp.integrity.warnings.length,
        widgets: bp.widgetPlan.widgets.length,
        dataCovered: `${cov.validJsonCount}/${cov.totalWidgets}`,
        dataCoverageRatio: cov.totalWidgets ? cov.validJsonCount / cov.totalWidgets : 1,
        dataFallback,
        hops: bp.llmHops,
        intentMs,
        planMs,
        dataMs,
        polishMs,
        polishIsLlm,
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
          path.join(dumpDir, `${profileKey}__${executionMode}__${c.id}.json`),
          JSON.stringify(bp, null, 2),
          "utf8",
        );
      }

      const stageStr =
        executionMode === "turbo_2hop"
          ? `t123:${intentMs}/d+p:${dataMs}(pol:${polishMs})`
          : `i:${intentMs}/p:${planMs}/d+p:${dataMs}(pol:${polishMs})`;
      console.log(
        `  ${row.matched && row.score >= 85 && !row.dataFallback ? "✓" : "!"} ${c.id}: ${q} (${row.matched ? "match" : `exp ${c.expected}`}) | score=${row.score} | w=${row.widgets} data=${row.dataCovered}${row.dataFallback ? " [FB]" : ""} | polish=${row.polishTheme}${polishIsLlm ? "(LLM)" : "(RULE)"} | ${row.latencyMs}ms (${stageStr}) | ${row.tokens}t${retries ? ` retry=${retries}` : ""}`,
      );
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
    rows,
  };
}

function toMarkdown(summaries) {
  const lines = [`# AUI 实测对比报告 (${new Date().toISOString()})`, ""];

  if (summaries.length > 1) {
    lines.push("## 汇总对比（Head-to-Head）", "");
    lines.push("| 方案 | 成功 | 象限命中 | 完整性 | 左轨覆盖 | LLM融合 | 平均耗时 (P50 / P95) | 总 Tokens | 重试/回退 |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const s of summaries) {
      lines.push(
        `| **${s.name}** | ${s.okCount}/${s.total} | ${s.matchCount}/${s.total} | ${s.avgScore}/100 | ${s.avgCov}% | ${s.llmPolishCount}/${s.total} | **${s.avgMs}ms** (${s.p50Ms}/${s.p95Ms}ms) | ${s.tokens} | ${s.retries}/${s.fallbacks} |`,
      );
    }
    lines.push("");
  }

  for (const s of summaries) {
    lines.push(`## 明细：${s.name}（provider=\`${provider}\`, mode=\`${s.executionMode}\`）`);
    lines.push(
      `- 成功：**${s.okCount}/${s.total}** · 象限命中：**${s.matchCount}/${s.total}** · 完整性：**${s.avgScore}/100** · 左轨覆盖：**${s.avgCov}%** · LLM Polish：**${s.llmPolishCount}/${s.total}** (均耗 ${s.avgPolishMs}ms 并行)`,
    );
    lines.push(
      `- 平均耗时：**${s.avgMs}ms**（P50: ${s.p50Ms}ms / P95: ${s.p95Ms}ms）· 总 Tokens：**${s.tokens}** · 重试：${s.retries} · 回退：${s.fallbacks}`,
      "",
    );
    lines.push("| Case | 象限 | 完整性 | 控件/数据 | Polish 主题 | 总耗时 | Tokens | 备注 |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const r of s.rows) {
      if (!r.ok) {
        lines.push(`| \`${r.id}\` | ERROR | - | - | - | - | - | ${r.error} |`);
      } else {
        const notes = [];
        if (r.errorCodes.length) notes.push(`err:${r.errorCodes.join(",")}`);
        if (r.warningCodes.length) notes.push(`warn:${r.warningCodes.join(",")}`);
        if (r.retries) notes.push(`retry:${r.retries}`);
        if (r.dataFallback) notes.push("DATA_FALLBACK");
        lines.push(
          `| \`${r.id}\` | ${r.expected}→${r.actual} ${r.matched ? "✓" : "≠"} | ${r.score} | ${r.widgets} (${r.dataCovered}) | ${r.polishTheme} | **${r.latencyMs}ms** | ${r.tokens} | ${notes.join(" · ") || "-"} |`,
        );
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

const runs = [];
if (compareModels) {
  runs.push({ name: `${MODEL_PROFILES["deepseek-v4.1-flash"].label} · ${mode}`, profileKey: "deepseek-v4.1-flash", executionMode: mode, llmPolish: llmPolishFlag });
  runs.push({ name: `${MODEL_PROFILES["doubao-seed-turbo"].label} · ${mode}`, profileKey: "doubao-seed-turbo", executionMode: mode, llmPolish: llmPolishFlag });
  if (includeGa) {
    runs.push({ name: `${MODEL_PROFILES["deepseek-v4-flash-ga"].label} · ${mode}`, profileKey: "deepseek-v4-flash-ga", executionMode: mode, llmPolish: llmPolishFlag });
  }
} else if (compareModes || compare) {
  const prof = MODEL_PROFILES[profileFlag] ?? MODEL_PROFILES["deepseek-v4.1-flash"];
  runs.push({ name: `${prof.label} · fast_merged (3跳)`, profileKey: profileFlag, executionMode: "fast_merged", llmPolish: llmPolishFlag });
  runs.push({ name: `${prof.label} · turbo_2hop (2跳)`, profileKey: profileFlag, executionMode: "turbo_2hop", llmPolish: llmPolishFlag });
} else {
  const prof = MODEL_PROFILES[profileFlag] ?? MODEL_PROFILES["deepseek-v4.1-flash"];
  runs.push({ name: `${prof.label} · ${mode}`, profileKey: profileFlag, executionMode: mode, llmPolish: llmPolishFlag });
}

const summaries = [];
for (const r of runs) {
  summaries.push(summarize(r.name, r.profileKey, r.executionMode, await runBatch(r.name, r.executionMode, r.profileKey, r.llmPolish)));
}

const md = toMarkdown(summaries);
console.log("\n" + md);

if (save) {
  const dir = path.resolve(process.cwd(), "docs/eval-reports");
  fs.mkdirSync(dir, { recursive: true });
  const suffix = compareModels ? "models" : compare || compareModes ? "modes" : profileFlag;
  const filename = `eval-${provider}-${suffix}-${new Date().toISOString().replace(/[:.]/g, "-")}.md`;
  fs.writeFileSync(path.join(dir, filename), md, "utf8");
  console.log(`已保存报告至 docs/eval-reports/${filename}`);
}
