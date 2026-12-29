"use client";

import { useState, useEffect } from "react";
import {
  Code2,
  Eye,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  ArrowRight,
  Copy,
  Check,
  Cpu,
  Loader2,
  Monitor,
  Glasses,
  Smartphone,
  Camera,
} from "lucide-react";
import { WIDGET_CATALOG_MAP } from "@/lib/catalog/components";
import { HARDWARE_SCENARIOS } from "@/lib/catalog/hardware";
import { QUADRANT_SHELLS } from "@/lib/catalog/quadrants";
import { computeWidgetPriorityMap } from "@/lib/pipeline/priority-engine";
import type { FusionRoute } from "@/lib/schemas/runtime";
import type {
  IntegrityReport,
  PromptPair,
  StageName,
  StageTelemetry,
  UiBlueprint,
} from "@/lib/schemas/pipeline";
import type { InspectorTab, StageStatus } from "./StageStepper";
import { QuadrantMatrix } from "./QuadrantMatrix";

interface StageInspectorProps {
  blueprint: UiBlueprint | null;
  fusionRoute?: FusionRoute;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  selectedWidgetId: string | null;
  onSelectWidget: (widgetId: string) => void;
  intentDraftJson: string;
  widgetDraftJson: string;
  onIntentDraftChange: (value: string) => void;
  onWidgetDraftChange: (value: string) => void;
  onRerunFrom: (stage: "widgets" | "layout") => void;
  isRunning: boolean;
  stageStatuses?: Record<StageName | "assembly", StageStatus>;
  integrity: IntegrityReport | null;
}

const TABS: Array<{ id: InspectorTab; label: string }> = [
  { id: "intent", label: "01 五问/象限" },
  { id: "widgets", label: "02 控件/契约" },
  { id: "layout", label: "03 排布" },
  { id: "assembly", label: "04 双轨/优化" },
  { id: "markdown", label: "Markdown" },
  { id: "integrity", label: "校验" },
  { id: "prompts", label: "Prompt" },
];

const TAB_STAGE_MAP: Partial<Record<InspectorTab, StageName | "assembly">> = {
  intent: "intent",
  widgets: "widgets",
  layout: "layout",
  integrity: "layout",
  assembly: "assembly",
  markdown: "assembly",
};

const STAGE_WAITING_COPY: Record<StageName | "assembly", { title: string; desc: string }> = {
  intent: {
    title: "阶段 01 运行中 · 五问拆解与 2×2 象限打分",
    desc: "正在分析核心问题、决策变量与效率×内容得分，完成后将立即绘制 2×2 象限坐标。",
  },
  widgets: {
    title: "阶段 02 规划中 · 标准控件清单与双轨契约",
    desc: "正在从 25 个标准组件中挑选控件并定义 stateModel 与 dataContract。",
  },
  layout: {
    title: "阶段 03 排布中 · 壳子内 12 栅格布局树",
    desc: "正在将全部控件落位到已锁定象限的 12 栅格中，完成后将立即展示线框与校验得分。",
  },
  assembly: {
    title: "阶段 04 组装中 · 左轨数据生成与主题融合",
    desc: "阶段 1–3 已完成，正在生成各控件的结构化数据并灌入右侧实景 UI。",
  },
};

function ReasoningDisclosure({ text }: { text?: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-muted)]/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
      >
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-[var(--accent-cobalt)]" />
          推理摘要 / 思维链 (reasoning_content)
        </span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </button>
      {open ? (
        <div className="border-t border-[var(--border-hairline)] px-3 py-2.5 text-[12px] leading-relaxed text-[var(--ink-secondary)] whitespace-pre-wrap">
          {text}
        </div>
      ) : null}
    </div>
  );
}

function TelemetryStrip({ telemetry }: { telemetry?: StageTelemetry }) {
  if (!telemetry) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 font-mono text-[10px] text-[var(--ink-muted)]">
      <span>model: {telemetry.model}</span>
      <span>thinking: {telemetry.thinkingMode}</span>
      {telemetry.reasoningEffort ? (
        <span>effort: {telemetry.reasoningEffort}</span>
      ) : null}
      <span>latency: {telemetry.latencyMs}ms</span>
      {telemetry.totalTokens > 0 ? (
        <span>
          tokens: {telemetry.promptTokens}→{telemetry.completionTokens}
          {telemetry.reasoningTokens ? ` (cot:${telemetry.reasoningTokens})` : ""}
        </span>
      ) : null}
    </div>
  );
}

function CopySnippetButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-white px-2 py-0.5 text-[11px] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-[var(--status-ok)]" />
          已复制
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" />
          复制
        </>
      )}
    </button>
  );
}

export function StageInspector({
  blueprint,
  fusionRoute,
  activeTab,
  onChangeTab,
  selectedWidgetId,
  onSelectWidget,
  intentDraftJson,
  widgetDraftJson,
  onIntentDraftChange,
  onWidgetDraftChange,
  onRerunFrom,
  isRunning,
  stageStatuses,
  integrity,
}: StageInspectorProps) {
  const [viewMode, setViewMode] = useState<"structured" | "json">("structured");
  const [promptStage, setPromptStage] = useState<StageName>("intent");

  useEffect(() => {
    if (selectedWidgetId && activeTab === "widgets") {
      const el = document.getElementById(`inspector-widget-${selectedWidgetId}`);
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [selectedWidgetId, activeTab]);

  const canToggleJson =
    activeTab === "intent" || activeTab === "widgets" || activeTab === "layout";

  const getPromptPair = (stage: StageName): PromptPair | null => {
    if (!blueprint) return null;
    return blueprint.prompts[stage] ?? null;
  };

  const tabStage = TAB_STAGE_MAP[activeTab];
  const pendingStageStatus =
    isRunning && tabStage && stageStatuses ? stageStatuses[tabStage] : undefined;
  const isCurrentTabPending =
    pendingStageStatus === "idle" || pendingStageStatus === "running";

  const renderEmpty = () => (
    <div className="flex min-h-[340px] flex-col items-center justify-center p-6 text-center text-[13px] text-[var(--ink-muted)]">
      选择上方实测波次或运行管线后，可在这里检视五问拆解、2×2 象限坐标、控件契约、双轨算力与 Markdown 规格。
    </div>
  );

  const renderPendingStage = (stageKey: StageName | "assembly", status: StageStatus) => {
    const info = STAGE_WAITING_COPY[stageKey];
    return (
      <div className="flex min-h-[340px] flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]">
          <Loader2
            className={`h-5 w-5 ${status === "running" ? "animate-spin" : "opacity-60"}`}
          />
        </div>
        <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
          {status === "running" ? info.title : `等待上游阶段完成后进入：${info.title}`}
        </div>
        <p className="max-w-sm text-[12px] leading-relaxed text-[var(--ink-muted)]">
          {info.desc}
        </p>
      </div>
    );
  };

  return (
    <section
      aria-label="阶段检视器"
      className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-[0_1px_2px_rgba(23,23,23,0.03)]"
    >
      {/* Tabs header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-2.5 pt-2">
        <div className="flex flex-wrap items-center gap-0.5" role="tablist">
          {TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            const showDot =
              tab.id === "integrity" &&
              integrity &&
              (integrity.errors.length > 0 || integrity.warnings.length > 0);
            const tStage = TAB_STAGE_MAP[tab.id];
            const tRunning =
              isRunning && tStage && stageStatuses?.[tStage] === "running";
            return (
              <button
                key={tab.id}
                id={`inspector-tab-${tab.id}`}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => onChangeTab(tab.id)}
                className={`relative px-2 py-2 text-[11px] font-medium transition ${
                  isActive
                    ? "text-[var(--accent-cobalt)]"
                    : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  {tRunning ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin text-[var(--accent-cobalt)]" />
                  ) : null}
                  {tab.label}
                  {showDot ? (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        integrity.errors.length > 0
                          ? "bg-[var(--status-err)]"
                          : "bg-[var(--status-warn)]"
                      }`}
                    />
                  ) : null}
                </span>
                {isActive ? (
                  <span className="absolute bottom-0 left-1.5 right-1.5 h-[2px] rounded-t bg-[var(--accent-cobalt)]" />
                ) : null}
              </button>
            );
          })}
        </div>

        {canToggleJson && blueprint && !isCurrentTabPending ? (
          <div className="mb-1.5 flex items-center rounded-md border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("structured")}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                viewMode === "structured"
                  ? "bg-white text-[var(--ink-primary)] shadow-xs"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Eye className="h-3 w-3" />
              视图
            </button>
            <button
              type="button"
              onClick={() => setViewMode("json")}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                viewMode === "json"
                  ? "bg-white text-[var(--ink-primary)] shadow-xs"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Code2 className="h-3 w-3" />
              JSON
            </button>
          </div>
        ) : null}
      </div>

      {/* Body */}
      <div className="max-h-[720px] overflow-y-auto p-4">
        {!blueprint ? (
          renderEmpty()
        ) : isCurrentTabPending && tabStage && pendingStageStatus ? (
          renderPendingStage(tabStage, pendingStageStatus)
        ) : activeTab === "intent" ? (
          (() => {
            const hwAdapt = blueprint.intent.hardwareAdaptation;
            const hwId =
              hwAdapt?.hardware ?? blueprint.hardwareScenario ?? "default";
            const hwSpec = HARDWARE_SCENARIOS[hwId];
            return (
              <div className="flex flex-col gap-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-[var(--accent-cobalt-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-cobalt)]">
                      {QUADRANT_SHELLS[blueprint.intent.quadrantAssessment.quadrant].shortLabel}
                    </span>
                    <span
                      id="inspector-hardware-pill"
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                        hwId === "ai_glasses_rgb" || hwId === "android_xr_glasses"
                          ? "border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]"
                          : hwId === "pico_os_6"
                            ? "border-sky-300 bg-sky-50 text-sky-700"
                            : hwId === "smartphone"
                              ? "border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                              : "border-[var(--border-hairline)] bg-[var(--surface-muted)] text-[var(--ink-secondary)]"
                      }`}
                    >
                      {hwId === "ai_glasses_rgb" || hwId === "android_xr_glasses" ? (
                        <Glasses className="h-3 w-3" />
                      ) : hwId === "smartphone" ? (
                        <Smartphone className="h-3 w-3" />
                      ) : (
                        <Monitor className="h-3 w-3" />
                      )}
                      {hwSpec.shortLabel}
                    </span>
                    <span className="rounded border border-[var(--border-hairline)] bg-[var(--surface-muted)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--ink-secondary)]">
                      {blueprint.intent.primaryIntent}
                    </span>
                  </div>
                  <button
                    id="rerun-from-widgets-btn"
                    type="button"
                    disabled={isRunning}
                    onClick={() => onRerunFrom("widgets")}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-cobalt)] hover:bg-[#e1ebff] disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    重跑 2→3
                  </button>
                </div>

                <TelemetryStrip telemetry={blueprint.telemetry.intent} />
                <ReasoningDisclosure text={blueprint.reasoning.intent} />

                {viewMode === "json" ? (
                  <textarea
                    id="intent-json-editor"
                    value={intentDraftJson}
                    onChange={(e) => onIntentDraftChange(e.target.value)}
                    spellCheck={false}
                    rows={18}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[#faf9f6] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none"
                  />
                ) : (
                  <>
                    <QuadrantMatrix
                      efficiencyScore={blueprint.intent.quadrantAssessment.efficiencyScore}
                      contentScore={blueprint.intent.quadrantAssessment.contentScore}
                      quadrant={blueprint.intent.quadrantAssessment.quadrant}
                    />

                    {/* Hardware Adaptation Reasoning Card */}
                    {hwAdapt ? (
                      <div
                        id="hardware-adaptation-card"
                        className={`rounded-lg border p-3 text-[12px] ${
                          hwId === "ai_glasses_rgb" || hwId === "android_xr_glasses"
                            ? "border-[#a7f3d0] bg-[#f0fdf7]"
                            : hwId === "pico_os_6"
                              ? "border-sky-200 bg-sky-50/70"
                              : hwId === "smartphone"
                                ? "border-[var(--accent-cobalt-border)] bg-[#f5f8ff]"
                                : "border-[var(--border-hairline)] bg-[var(--surface-canvas)]"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                            {hwId === "ai_glasses_rgb" || hwId === "android_xr_glasses" ? (
                              <Glasses className="h-3.5 w-3.5 text-[#047857]" />
                            ) : hwId === "pico_os_6" ? (
                              <Monitor className="h-3.5 w-3.5 text-sky-600" />
                            ) : hwId === "smartphone" ? (
                              <Smartphone className="h-3.5 w-3.5 text-[var(--accent-cobalt)]" />
                            ) : (
                              <Monitor className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
                            )}
                            硬件特性与 Phase 1 推理适配 · {hwSpec.benchmarkDevice}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                            {hwAdapt.hardware}
                          </span>
                        </div>

                        <div className="mt-2 space-y-1.5 text-[11.5px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                              输入模态：
                            </span>
                            {hwAdapt.primaryInputModalities.map((mod) => (
                              <span
                                key={mod}
                                className="rounded bg-white px-2 py-0.5 text-[10.5px] font-medium text-[var(--ink-primary)] border border-[var(--border-hairline)]"
                              >
                                {mod}
                              </span>
                            ))}
                          </div>

                          <div className="flex flex-wrap items-start gap-1.5">
                            <span className="mt-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                              传感器感知：
                            </span>
                            {hwAdapt.sensorInputs.length > 0 ? (
                              <div className="flex flex-1 flex-wrap gap-1.5">
                                {hwAdapt.sensorInputs.map((sensor) => (
                                  <span
                                    key={sensor}
                                    className="inline-flex items-center gap-1 rounded border border-[#a7f3d0] bg-white px-2 py-0.5 text-[10.5px] text-[#047857]"
                                  >
                                    <Camera className="h-3 w-3 shrink-0" />
                                    {sensor}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                无额外硬件传感器（键鼠精准录入）
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] text-[var(--ink-secondary)]">
                            <span className="font-medium text-[var(--ink-muted)]">
                              显示约束：
                            </span>
                            {hwAdapt.displayConstraint}
                          </div>
                          <div className="text-[11px] text-[var(--ink-secondary)]">
                            <span className="font-medium text-[var(--ink-muted)]">
                              象限收敛：
                            </span>
                            {hwAdapt.quadrantShiftNote}
                          </div>
                        </div>
                      </div>
                    ) : null}

                    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 text-[12px]">
                      <div className="font-semibold text-[var(--ink-primary)]">
                        固定大框架：{QUADRANT_SHELLS[blueprint.intent.quadrantAssessment.quadrant].shellName}
                      </div>
                      <p className="mt-1 leading-relaxed text-[var(--ink-secondary)]">
                        {blueprint.intent.quadrantAssessment.quadrantRationale}
                      </p>
                      <div className="mt-1.5 space-y-0.5 text-[11px] text-[var(--ink-muted)]">
                        <div>• 效率打分：{blueprint.intent.quadrantAssessment.efficiencyReason}</div>
                        <div>• 内容打分：{blueprint.intent.quadrantAssessment.contentReason}</div>
                      </div>
                    </div>

                    {/* 5 Questions Breakdown */}
                    <div className="space-y-2">
                      <h3 className="text-[12px] font-semibold text-[var(--ink-primary)]">
                        五问任务拆解
                      </h3>

                      <div className="rounded-lg border border-[var(--border-hairline)] p-2.5 text-[12px]">
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">Q1 · 要解决的问题</div>
                        <div className="mt-0.5 text-[var(--ink-primary)]">
                          {blueprint.intent.fiveQuestions.coreProblem}
                        </div>
                      </div>

                      <div className="rounded-lg border border-[var(--border-hairline)] p-2.5 text-[12px]">
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">Q2 · 下一步要干嘛</div>
                        <ul className="mt-1 space-y-0.5 text-[var(--ink-secondary)]">
                          {blueprint.intent.fiveQuestions.nextActions
                            .map((act) =>
                              act
                                .trim()
                                .replace(/^\s*(?:[•·\-–—*]|\d+\s*[.、)）:：])\s*/, "")
                                .trim(),
                            )
                            .filter(
                              (act) =>
                                act.length >= 2 &&
                                !/^[\d\s.,、:：;；\-–—•·*_/\\()（）【】[\]]+$/.test(act),
                            )
                            .map((act, i) => (
                              <li key={i}>• {act}</li>
                            ))}
                        </ul>
                      </div>

                      <div className="rounded-lg border border-[var(--border-hairline)] p-2.5 text-[12px]">
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                          Q3 · 要确定啥（决定交互控件，共 {blueprint.intent.fiveQuestions.decisionsToMake.length} 项）
                        </div>
                        {blueprint.intent.fiveQuestions.decisionsToMake.length === 0 ? (
                          <div className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                            无可调决策变量，保持克制展示。
                          </div>
                        ) : (
                          <div className="mt-1.5 space-y-1.5">
                            {blueprint.intent.fiveQuestions.decisionsToMake.map((d) => (
                              <div
                                key={d.key}
                                className="rounded border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-[11.5px]"
                              >
                                <div className="font-medium text-[var(--ink-primary)]">
                                  {d.question}{" "}
                                  <span className="font-mono text-[10px] text-[var(--accent-cobalt)]">
                                    ({d.key})
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                                  范围：{d.optionsOrRange} → {d.impact}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="rounded-lg border border-[var(--border-hairline)] p-2.5 text-[12px]">
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">Q4 · 要啥信息</div>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {blueprint.intent.fiveQuestions.requiredInfo.map((info) => (
                            <span
                              key={info}
                              className="rounded bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)]"
                            >
                              {info}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-lg border border-[var(--border-hairline)] p-2.5 text-[12px]">
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">Q5 · 怎么获取 & 算力分工</div>
                        <div className="mt-1.5 space-y-1.5">
                          {blueprint.intent.fiveQuestions.acquisitionPlan.map((acq) => (
                            <div
                              key={acq.infoName}
                              className="rounded border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-[11.5px]"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1">
                                <span className="font-medium text-[var(--ink-primary)]">
                                  {acq.infoName}
                                </span>
                                <div className="flex gap-1 font-mono text-[10px]">
                                  <span
                                    className={`rounded px-1.5 py-0.2 border ${
                                      acq.channel === "camera_vision"
                                        ? "border-[#a7f3d0] bg-[#ecfdf5] text-[#047857] font-semibold"
                                        : acq.channel === "device_sensor"
                                          ? "border-[#fde68a] bg-[#fffbeb] text-[#b45309] font-semibold"
                                          : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)]"
                                    }`}
                                  >
                                    {acq.channel}
                                  </span>
                                  <span
                                    className={`rounded px-1.5 py-0.2 ${
                                      acq.runtime === "edge_vlm"
                                        ? "bg-[#ecfdf5] text-[#047857] font-semibold"
                                        : "bg-[#eef3ff] text-[var(--accent-cobalt)]"
                                    }`}
                                  >
                                    {acq.runtime}
                                  </span>
                                </div>
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                                {acq.detail}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })()
        ) : activeTab === "widgets" ? (
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12px] text-[var(--ink-secondary)]">
                标准控件{" "}
                <strong className="text-[var(--ink-primary)]">
                  {blueprint.widgetPlan.widgets.length}
                </strong>{" "}
                个 · 计算引擎{" "}
                <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--accent-cobalt)]">
                  {blueprint.widgetPlan.dataContract.computeEngine}
                </code>
              </div>
              <button
                id="rerun-from-layout-btn"
                type="button"
                disabled={isRunning}
                onClick={() => onRerunFrom("layout")}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-cobalt)] hover:bg-[#e1ebff] disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                仅重跑阶段 3
              </button>
            </div>

            <TelemetryStrip telemetry={blueprint.telemetry.widgets} />
            <ReasoningDisclosure text={blueprint.reasoning.widgets} />

            {viewMode === "json" ? (
              <textarea
                id="widgets-json-editor"
                value={widgetDraftJson}
                onChange={(e) => onWidgetDraftChange(e.target.value)}
                spellCheck={false}
                rows={20}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[#faf9f6] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none"
              />
            ) : (
              <>
                <p className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                  {blueprint.widgetPlan.summary}
                </p>

                {blueprint.widgetPlan.dataContract.outputFields.length > 0 ? (
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2.5">
                    <div className="mb-1.5 font-mono text-[10px] font-semibold uppercase text-[var(--ink-muted)]">
                      Data Contract · 左轨输出契约
                    </div>
                    <div className="space-y-1">
                      {blueprint.widgetPlan.dataContract.outputFields.map((f) => (
                        <div key={f.key} className="text-[11.5px]">
                          <span className="font-mono font-semibold text-[var(--accent-cobalt)]">
                            {f.key}
                          </span>
                          <span className="ml-1.5 text-[var(--ink-secondary)]">
                            {f.label}
                          </span>
                          <span className="ml-1.5 font-mono text-[10px] text-[var(--ink-muted)]">
                            → [{f.consumedByWidgets.join(", ")}]
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="space-y-2">
                  {(() => {
                    const prioMap = computeWidgetPriorityMap(
                      blueprint.intent,
                      blueprint.widgetPlan,
                      blueprint.layoutPlan,
                    );
                    return blueprint.widgetPlan.widgets.map((widget) => {
                      const catalog = WIDGET_CATALOG_MAP[widget.componentType];
                      const isSelected = selectedWidgetId === widget.id;
                      const prio = prioMap[widget.id];
                      return (
                        <button
                          key={widget.id}
                          id={`inspector-widget-${widget.id}`}
                          type="button"
                          onClick={() => onSelectWidget(widget.id)}
                          className={`flex w-full flex-col gap-1.5 rounded-lg border p-3 text-left transition ${
                            isSelected
                              ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)]/50"
                              : "border-[var(--border-hairline)] bg-white hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {prio ? (
                                  <span
                                    title={`排序 #${prio.rank} · ${prio.reason}`}
                                    className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                                      prio.tier === "P1"
                                        ? "border-[#93c5fd] bg-[#eff6ff] text-[#1d4ed8]"
                                        : prio.tier === "P2"
                                          ? "border-[#cbd5e1] bg-[#f8fafc] text-[#334155]"
                                          : "border-[#e2e8f0] bg-[#fafafa] text-[#64748b]"
                                    }`}
                                  >
                                    {prio.isP1ControlDriver ? "P1 · 控参" : prio.tier} #{prio.rank}
                                  </span>
                                ) : null}
                                <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                                  {widget.title}
                                </span>
                                <span className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                                  {widget.componentType}
                                </span>
                              </div>
                              <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                                id: {widget.id} · {catalog?.labelZh} · {widget.sizeHint}
                              </div>
                            </div>
                            <span className="shrink-0 rounded border border-[var(--border-hairline)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
                              {widget.priority}
                            </span>
                          </div>

                        <p className="text-[12px] text-[var(--ink-secondary)]">
                          {widget.purpose}
                        </p>

                        {(widget.writesState.length > 0 ||
                          widget.readsState.length > 0) && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            {widget.writesState.map((s) => (
                              <span
                                key={`iw-${s}`}
                                className="inline-flex items-center gap-0.5 rounded bg-[#eef3ff] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent-cobalt)]"
                              >
                                写 {s}
                                <ArrowRight className="h-2.5 w-2.5" />
                              </span>
                            ))}
                            {widget.readsState.map((s) => (
                              <span
                                key={`ir-${s}`}
                                className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]"
                              >
                                读 {s}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                      );
                    });
                  })()}
                </div>
              </>
            )}
          </div>
        ) : activeTab === "layout" ? (
          <div className="flex flex-col gap-3.5">
            <TelemetryStrip telemetry={blueprint.telemetry.layout} />
            <ReasoningDisclosure text={blueprint.reasoning.layout} />

            {viewMode === "json" ? (
              <pre className="overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[#faf9f6] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink-primary)]">
                {JSON.stringify(blueprint.layoutPlan, null, 2)}
              </pre>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2.5">
                    <div className="text-[10px] text-[var(--ink-muted)]">原型</div>
                    <div className="mt-0.5 truncate font-mono text-[11px] font-medium text-[var(--ink-primary)]">
                      {blueprint.layoutPlan.archetype}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2.5">
                    <div className="text-[10px] text-[var(--ink-muted)]">容器</div>
                    <div className="mt-0.5 truncate font-mono text-[11px] font-medium text-[var(--ink-primary)]">
                      {blueprint.layoutPlan.viewport}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2.5">
                    <div className="text-[10px] text-[var(--ink-muted)]">区块数</div>
                    <div className="mt-0.5 font-mono text-[11px] font-medium text-[var(--ink-primary)]">
                      {blueprint.layoutPlan.sections.length} · 12列
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {blueprint.layoutPlan.sections.map((section) => (
                    <div
                      key={section.id}
                      className="rounded-lg border border-[var(--border-hairline)] p-3"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                          {section.title}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                          {section.role} · {section.layoutType}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {section.slots.map((slot) => (
                          <button
                            key={slot.widgetId}
                            type="button"
                            onClick={() => onSelectWidget(slot.widgetId)}
                            className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-[11.5px] transition ${
                              selectedWidgetId === slot.widgetId
                                ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)]"
                                : "border-[var(--border-hairline)] bg-[var(--surface-canvas)] hover:border-[var(--border-strong)]"
                            }`}
                          >
                            <span className="truncate font-mono font-medium text-[var(--ink-primary)]">
                              {slot.widgetId}
                            </span>
                            <span className="ml-2 shrink-0 font-mono text-[10px] text-[var(--ink-secondary)]">
                              {slot.colSpan}/12 · r{slot.rowSpan} · {slot.emphasis}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : activeTab === "assembly" ? (
          <div className="flex flex-col gap-3.5">
            <TelemetryStrip telemetry={blueprint.assemblyTelemetry} />

            {/* Left Track */}
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                  <Cpu className="h-4 w-4 text-[var(--accent-cobalt)]" />
                  左轨 · 数据与算力 (Data / Compute)
                </span>
                <span className="rounded bg-[#eef3ff] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-cobalt)]">
                  {blueprint.dataTrack.engine}
                </span>
              </div>
              <div className="mt-2 font-mono text-[11px] text-[var(--ink-secondary)]">
                computeProfile: {blueprint.dataTrack.computeProfile}
              </div>

              {blueprint.dataTrack.initialState.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {blueprint.dataTrack.initialState.map((st) => (
                    <span
                      key={st.key}
                      className="rounded border border-[var(--border-hairline)] bg-white px-2 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]"
                    >
                      {st.key} = {st.valueJson}
                    </span>
                  ))}
                </div>
              ) : null}

              {blueprint.dataTrack.computeScript ? (
                <div className="mt-2.5">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-[var(--status-ok)]">
                      <span>LLM 动态 JS 实时重算函数体（沙箱验算通过 · 零 DOM 访问）</span>
                    </span>
                    <CopySnippetButton text={blueprint.dataTrack.computeScript} />
                  </div>
                  <pre
                    id="dynamic-compute-script-preview"
                    className="max-h-[260px] overflow-auto rounded-lg border border-[#a7f3d0] bg-white p-3 font-mono text-[10.5px] leading-relaxed text-[var(--ink-primary)]"
                  >
                    {blueprint.dataTrack.computeScript}
                  </pre>
                </div>
              ) : null}

              {blueprint.dataTrack.pythonOutputNote ? (
                <p className="mt-2 rounded bg-white p-2 text-[11.5px] leading-relaxed text-[var(--ink-secondary)] border border-[var(--border-hairline)]">
                  {blueprint.dataTrack.pythonOutputNote}
                </p>
              ) : null}

              {blueprint.dataTrack.pythonScript ? (
                <div className="mt-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold text-[var(--ink-muted)]">
                      Python 3 沙箱求解脚本（纯 JSON 输入输出，不碰 DOM）
                    </span>
                    <CopySnippetButton text={blueprint.dataTrack.pythonScript} />
                  </div>
                  <pre className="max-h-[260px] overflow-auto rounded-lg border border-[var(--border-hairline)] bg-white p-3 font-mono text-[10.5px] leading-relaxed text-[var(--ink-primary)]">
                    {blueprint.dataTrack.pythonScript}
                  </pre>
                </div>
              ) : null}
            </div>

            {/* Route B Right-Track Custom UI Code Agent Inspector */}
            {(() => {
              const activeRoute = fusionRoute ?? blueprint.fusionRoute ?? "route_a";
              if (activeRoute !== "route_b") return null;
              const effectiveCustomSlot = blueprint.customSlot ?? null;
              if (!effectiveCustomSlot) {
                return (
                  <div
                    id="inspector-route-b-pending"
                    className="rounded-lg border border-amber-200 bg-amber-50/75 p-3 text-[12px] text-amber-950"
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Sparkles className="h-4 w-4 text-amber-600" />
                      右轨定制槽位代码 Agent（路线 B · 待运行）
                    </div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-amber-900">
                      当前蓝图是在「路线 A · 25 标准组件」下生成的，尚未调用路线 B 定制视觉 Agent。请点击顶部「运行」或右侧画布中的「立即用路线 B 生成」触发并发定制代码生成。
                    </p>
                  </div>
                );
              }
              const isSlotFallback = Boolean(
                blueprint.customSlotTelemetry?.model &&
                  /fallback/i.test(blueprint.customSlotTelemetry.model),
              );
              const isSlotLive =
                blueprint.customSlotTelemetry?.provider === "ark" && !isSlotFallback;
              return (
                <div
                  id="inspector-route-b-card"
                  className={`rounded-lg border p-3 ${
                    isSlotFallback
                      ? "border-amber-200 bg-amber-50/55"
                      : "border-violet-200 bg-violet-50/45"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-violet-950">
                      <Sparkles className="h-4 w-4 text-violet-600" />
                      右轨定制槽位代码 Agent（路线 B · 隔离 iframe 沙箱）
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          isSlotLive
                            ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                            : isSlotFallback
                              ? "border-amber-300 bg-amber-100 text-amber-800"
                              : "border-slate-200 bg-white text-slate-600"
                        }`}
                      >
                        {isSlotLive
                          ? "LLM 实时定制 ✓"
                          : isSlotFallback
                            ? "⚠️ 降级兜底"
                            : "Mock 预设"}
                      </span>
                      <span className="rounded-full border border-violet-300 bg-white px-2 py-0.5 font-mono text-[10px] text-violet-700">
                        placement: {effectiveCustomSlot.placement}
                      </span>
                    </div>
                  </div>
                  {blueprint.customSlotTelemetry ? (
                    <div className="mt-2">
                      <TelemetryStrip telemetry={blueprint.customSlotTelemetry} />
                    </div>
                  ) : null}
                  <div className="mt-2 text-[12px] font-medium text-[var(--ink-primary)]">
                    {effectiveCustomSlot.title}
                  </div>
                  {effectiveCustomSlot.designConcept ? (
                    <p className="mt-0.5 text-[11.5px] text-[var(--ink-secondary)]">
                      设计隐喻：{effectiveCustomSlot.designConcept}
                    </p>
                  ) : null}
                  {effectiveCustomSlot.boundStateKeys.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {effectiveCustomSlot.boundStateKeys.map((k, kIdx) => (
                        <span
                          key={`${k}-${kIdx}`}
                          className="rounded border border-violet-200 bg-white px-2 py-0.5 font-mono text-[10px] text-violet-800"
                        >
                          state.{k}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <div className="mt-2.5">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-semibold text-violet-800">
                        HTML + CSS + JS 沙箱源码（静态守卫通过 · CSP 零外联）
                      </span>
                      <CopySnippetButton
                        text={`<!-- HTML -->\n${effectiveCustomSlot.html}\n\n/* CSS */\n${effectiveCustomSlot.css}\n\n// JS\n${effectiveCustomSlot.js}`}
                      />
                    </div>
                    <pre className="max-h-[240px] overflow-auto rounded-lg border border-violet-200 bg-white p-3 font-mono text-[10.5px] leading-relaxed text-[var(--ink-primary)]">
                      {`<!-- HTML -->\n${effectiveCustomSlot.html}\n\n/* CSS */\n${effectiveCustomSlot.css}\n\n// JS\n${effectiveCustomSlot.js}`}
                    </pre>
                  </div>
                </div>
              );
            })()}

            {/* Right Track + Merge/Polish Agent */}
            <div className="rounded-lg border border-[var(--border-hairline)] bg-white p-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                  <Sparkles className="h-4 w-4 text-[var(--status-ok)]" />
                  右轨标准组件 + 融合优化 Agent (Merge Polish)
                </span>
                <span className="font-mono text-[12px] font-semibold text-[var(--status-ok)]">
                  {blueprint.polish.polishScore}/100
                </span>
              </div>
              {blueprint.polishTelemetry ? (
                <div className="mt-2">
                  <TelemetryStrip telemetry={blueprint.polishTelemetry} />
                </div>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                <span className="rounded bg-[var(--surface-muted)] px-2 py-0.5">
                  accent: {blueprint.polish.accent}
                </span>
                <span className="rounded bg-[var(--surface-muted)] px-2 py-0.5">
                  density: {blueprint.polish.density}
                </span>
                <span className="rounded bg-[var(--surface-muted)] px-2 py-0.5">
                  surface: {blueprint.polish.surfaceTone}
                </span>
              </div>
              <ul className="mt-2 space-y-1 text-[12px] text-[var(--ink-secondary)]">
                {blueprint.polish.polishAdjustments.map((adj, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-ok)]" />
                    <span>{adj}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : activeTab === "markdown" ? (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-[var(--ink-muted)]">
                人类可读 Markdown 规格文档（由底层严格 JSON 确定性生成）
              </span>
              <CopySnippetButton text={blueprint.markdownSpec} />
            </div>
            <pre
              id="markdown-spec-preview"
              className="max-h-[600px] overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5 font-mono text-[11px] leading-relaxed text-[var(--ink-primary)]"
            >
              {blueprint.markdownSpec}
            </pre>
          </div>
        ) : activeTab === "integrity" ? (
          integrity ? (
            <div className="flex flex-col gap-3.5">
              <div
                className={`flex items-center justify-between rounded-lg border p-3.5 ${
                  integrity.valid && integrity.warnings.length === 0
                    ? "border-[#a7f3d0] bg-[var(--status-ok-soft)]"
                    : integrity.valid
                      ? "border-[#fde68a] bg-[var(--status-warn-soft)]"
                      : "border-[#fecdd3] bg-[var(--status-err-soft)]"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {integrity.valid ? (
                    <CheckCircle2 className="h-5 w-5 text-[var(--status-ok)]" />
                  ) : (
                    <AlertTriangle className="h-5 w-5 text-[var(--status-err)]" />
                  )}
                  <div>
                    <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                      {integrity.valid
                        ? "跨阶段契约与象限一致性校验通过"
                        : "存在阻断渲染的引用错误"}
                    </div>
                    <div className="text-[11.5px] text-[var(--ink-secondary)]">
                      错误 {integrity.errors.length} · 警告 {integrity.warnings.length}
                    </div>
                  </div>
                </div>
                <div className="font-mono text-[20px] font-semibold text-[var(--ink-primary)]">
                  {integrity.score}
                  <span className="text-[11px] font-normal text-[var(--ink-muted)]">
                    /100
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: "阶段 2 控件", value: integrity.stats.widgetCount },
                  { label: "阶段 3 落位", value: integrity.stats.placedCount },
                  { label: "布局区块", value: integrity.stats.sectionCount },
                  { label: "状态绑定", value: integrity.stats.stateBindingsCount },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2.5"
                  >
                    <div className="text-[10.5px] text-[var(--ink-muted)]">
                      {item.label}
                    </div>
                    <div className="mt-0.5 font-mono text-[16px] font-semibold text-[var(--ink-primary)]">
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>

              {integrity.errors.length === 0 && integrity.warnings.length === 0 ? (
                <p className="rounded-lg border border-[var(--border-hairline)] bg-white p-3 text-[12px] text-[var(--ink-secondary)]">
                  二维评分象限一致、布局原型符合象限壳子白名单、控件数合规、所有 widgetId 恰好落位一次，dataContract 与 stateModel 全部闭环。
                </p>
              ) : (
                <div className="space-y-2">
                  {[...integrity.errors, ...integrity.warnings].map((issue, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg border p-2.5 text-[12px] ${
                        issue.severity === "error"
                          ? "border-[#fecdd3] bg-[var(--status-err-soft)] text-[var(--status-err)]"
                          : "border-[#fde68a] bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
                      }`}
                    >
                      <span className="mr-1.5 font-mono text-[10px] font-semibold">
                        [{issue.code}]
                      </span>
                      {issue.message}
                    </div>
                  ))}
                </div>
              )}

              {blueprint.factVerification ? (
                <div
                  id="inspector-fact-verification"
                  className="rounded-lg border border-[var(--border-hairline)] bg-white p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[var(--ink-primary)]">
                      信息准确性 & 日期口径复核（基准 {blueprint.factVerification.asOfDate}）
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        blueprint.factVerification.warningCount === 0
                          ? "bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                          : "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
                      }`}
                    >
                      准确度 {blueprint.factVerification.score}/100
                    </span>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {blueprint.factVerification.checks.map((chk, cIdx) => (
                      <div
                        key={cIdx}
                        className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-[11.5px] ${
                          chk.status === "verified"
                            ? "border-[#a7f3d0] bg-[var(--status-ok-soft)]/50 text-[#065f46]"
                            : "border-[#fde68a] bg-[var(--status-warn-soft)] text-[#92400e]"
                        }`}
                      >
                        <span className="font-mono text-[10.5px] font-semibold">
                          {chk.status === "verified" ? "✓" : "⚠"}
                        </span>
                        <span>{chk.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {blueprint.webFactCheck ? (
                <div
                  id="inspector-web-fact-check"
                  className="rounded-lg border border-emerald-200/80 bg-emerald-50/30 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-emerald-950">
                      右轨联网核对与热修（{blueprint.webFactCheck.providerLabel}）
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                        blueprint.webFactCheck.patches.length > 0
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {blueprint.webFactCheck.patches.length > 0
                        ? `已热修 ${blueprint.webFactCheck.patches.length} 处`
                        : "联网核验 ✓"}{" "}
                      · {(blueprint.webFactCheck.latencyMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                    {blueprint.webFactCheck.summary}
                  </p>
                  {blueprint.webFactCheck.sources.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {blueprint.webFactCheck.sources.map((src, sIdx) => (
                        <a
                          key={`${src.url}-${sIdx}`}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10.5px] text-emerald-800 hover:border-emerald-400 hover:underline"
                        >
                          <span className="font-semibold">{src.sourceLabel}</span>
                          <span className="max-w-[160px] truncate text-[var(--ink-muted)]">
                            {src.title}
                          </span>
                        </a>
                      ))}
                    </div>
                  ) : null}
                  {blueprint.webFactCheck.patches.length > 0 ? (
                    <div className="mt-2.5 space-y-1.5">
                      {blueprint.webFactCheck.patches.map((p, pIdx) => (
                        <div
                          key={`${p.widgetId}-${pIdx}`}
                          className="rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="font-semibold text-amber-950">
                            {p.widgetTitle} · {p.fieldSummary}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
                            <span className="text-rose-700 line-through">
                              {p.beforeValue}
                            </span>
                            <span>→</span>
                            <span className="font-semibold text-emerald-800">
                              {p.afterValue}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10.5px] text-amber-900/90">
                            依据：{p.reason}（{p.sourceLabel}）
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            renderEmpty()
          )
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-0.5">
                {(["intent", "widgets", "layout"] as StageName[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPromptStage(s)}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                      promptStage === s
                        ? "bg-white text-[var(--ink-primary)] shadow-xs"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {s === "intent" ? "01 五问" : s === "widgets" ? "02 控件" : "03 排布"}
                  </button>
                ))}
              </div>
              {getPromptPair(promptStage) ? (
                <CopySnippetButton
                  text={`# SYSTEM\n${getPromptPair(promptStage)!.system}\n\n# USER\n${getPromptPair(promptStage)!.user}`}
                />
              ) : null}
            </div>

            {getPromptPair(promptStage) ? (
              <>
                <div>
                  <div className="mb-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                    System Prompt
                  </div>
                  <pre className="max-h-[260px] overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                    {getPromptPair(promptStage)!.system}
                  </pre>
                </div>
                <div>
                  <div className="mb-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                    User Prompt
                  </div>
                  <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                    {getPromptPair(promptStage)!.user}
                  </pre>
                </div>
              </>
            ) : (
              <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-6 text-center text-[12px] text-[var(--ink-muted)]">
                当前阶段尚未生成 Prompt 文本，等待管线运行完成后即可查看。
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
