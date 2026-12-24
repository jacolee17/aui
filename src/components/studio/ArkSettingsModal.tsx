"use client";

import { useState } from "react";
import {
  X,
  SlidersHorizontal,
  KeyRound,
  CheckCircle2,
  Info,
  Copy,
  Check,
  Zap,
} from "lucide-react";
import type {
  ExecutionMode,
  ModelPreset,
  ReasoningEffort,
  StageModelConfig,
  StageName,
  ThinkingMode,
} from "@/lib/schemas/pipeline";

interface ArkSettingsModalProps {
  open: boolean;
  onClose: () => void;
  arkConfigured: boolean;
  baseUrl: string;
  presets: ModelPreset[];
  executionMode: ExecutionMode;
  adaptiveThinking: boolean;
  dataModel: string;
  onChangeExecutionMode: (mode: ExecutionMode) => void;
  onChangeAdaptiveThinking: (enabled: boolean) => void;
  onChangeDataModel: (model: string) => void;
  onApplyProfile: (profileId: "doubao_seed" | "deepseek_v4_1_flash" | "deepseek_v4_flash_ga") => void;
  stageConfigs: Record<StageName, StageModelConfig>;
  onChangeStageConfig: (stage: StageName, next: StageModelConfig) => void;
}

const STAGE_LABELS: Record<StageName, string> = {
  intent: "01 五问与象限路由",
  widgets: "02 控件与契约（合并模式兼排布）",
  layout: "03 12 栅格排布（仅分步模式）",
};

const ENV_LOCAL_TEMPLATE = `ARK_API_KEY=请填入你的火山方舟API_KEY
ARK_BASE_URL=https://ark.cn-beijing.volces.com/api/v3
ARK_EXECUTION_MODE=fast_merged
ARK_ADAPTIVE_THINKING=true
ARK_DEFAULT_MODEL=doubao-seed-2-2-turbo-261215
ARK_MODEL_INTENT=doubao-seed-2-1-lite-260915
ARK_MODEL_WIDGETS=doubao-seed-2-2-turbo-261215
ARK_MODEL_LAYOUT=doubao-seed-2-2-turbo-261215
ARK_MODEL_DATA=doubao-seed-2-1-lite-260915`;

export function ArkSettingsModal({
  open,
  onClose,
  arkConfigured,
  baseUrl,
  presets,
  executionMode,
  adaptiveThinking,
  dataModel,
  onChangeExecutionMode,
  onChangeAdaptiveThinking,
  onChangeDataModel,
  onApplyProfile,
  stageConfigs,
  onChangeStageConfig,
}: ArkSettingsModalProps) {
  const [copiedEnv, setCopiedEnv] = useState(false);

  if (!open) return null;

  const activeProfile =
    stageConfigs.widgets.model === "deepseek-v4-1-flash-261214"
      ? "deepseek_v4_1_flash"
      : stageConfigs.widgets.model === "deepseek-v4-flash-ga-260731"
        ? "deepseek_v4_flash_ga"
        : stageConfigs.widgets.model.startsWith("doubao-seed")
          ? "doubao_seed"
          : "custom";

  const handleCopyEnv = async () => {
    try {
      await navigator.clipboard.writeText(ENV_LOCAL_TEMPLATE);
      setCopiedEnv(true);
      setTimeout(() => setCopiedEnv(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="火山方舟模型配置"
    >
      <div className="flex max-h-[90vh] w-full max-w-[680px] flex-col overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--ink-primary)]">
                火山方舟模型调优配置（Doubao Seed / DeepSeek V4 Flash）
              </h2>
              <p className="font-mono text-[11px] text-[var(--ink-muted)]">
                {baseUrl}
              </p>
            </div>
          </div>
          <button
            id="close-settings-modal-btn"
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink-primary)]"
            aria-label="关闭设置"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* API Key Status Card + 1-click env template copy */}
          <div
            className={`rounded-lg border p-3.5 text-[12px] ${
              arkConfigured
                ? "border-[#a7f3d0] bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                : "border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] text-[var(--ink-secondary)]"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {arkConfigured ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-ok)]" />
                ) : (
                  <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-cobalt)]" />
                )}
                <div className="space-y-1">
                  <div className="font-semibold text-[var(--ink-primary)]">
                    {arkConfigured
                      ? "服务端已接入 ARK_API_KEY（支持 Doubao Seed 与 DeepSeek V4 Flash 同 Key 切换）"
                      : "填入 ARK_API_KEY 后，10 秒即可接入实测"}
                  </div>
                  {!arkConfigured ? (
                    <p className="leading-relaxed">
                      在项目根目录新建 <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">.env.local</code> 粘贴模板并填入 Key，重启服务后运行{" "}
                      <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">npm run eval:ark:models</code> 即可对比模型效果。
                    </p>
                  ) : (
                    <p className="text-[var(--ink-secondary)]">
                      API Key 仅在服务端读取，绝不下发浏览器；终端运行{" "}
                      <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">
                        npm run eval:ark:models
                      </code>{" "}
                      即可一键对比 Doubao Seed 与 DeepSeek V4.1 Flash。
                    </p>
                  )}
                </div>
              </div>
              <button
                id="copy-env-template-btn"
                type="button"
                onClick={handleCopyEnv}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-canvas)]"
              >
                {copiedEnv ? (
                  <>
                    <Check className="h-3 w-3 text-[var(--status-ok)]" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    复制 .env.local
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 1-Click Model Family Profile Switcher */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                一键切换模型方案（同 Ark Key 对比）
              </span>
              <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                左轨数据模型：{dataModel}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                id="profile-doubao-seed-btn"
                type="button"
                onClick={() => onApplyProfile("doubao_seed")}
                className={`rounded-lg border px-3 py-2 text-left transition ${
                  activeProfile === "doubao_seed"
                    ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                    : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="text-[12px] font-semibold">Doubao Seed 组合</div>
                <div className="mt-0.5 font-mono text-[10px] opacity-80">
                  2.1-lite + 2.2-turbo
                </div>
              </button>
              <button
                id="profile-deepseek-v4-1-btn"
                type="button"
                onClick={() => onApplyProfile("deepseek_v4_1_flash")}
                className={`rounded-lg border px-3 py-2 text-left transition ${
                  activeProfile === "deepseek_v4_1_flash"
                    ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                    : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="text-[12px] font-semibold">DeepSeek V4.1 Flash</div>
                <div className="mt-0.5 font-mono text-[10px] opacity-80">
                  deepseek-v4-1-flash-261214
                </div>
              </button>
              <button
                id="profile-deepseek-v4-ga-btn"
                type="button"
                onClick={() => onApplyProfile("deepseek_v4_flash_ga")}
                className={`rounded-lg border px-3 py-2 text-left transition ${
                  activeProfile === "deepseek_v4_flash_ga"
                    ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                    : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="text-[12px] font-semibold">DeepSeek V4 Flash GA</div>
                <div className="mt-0.5 font-mono text-[10px] opacity-80">
                  deepseek-v4-flash-ga-260731
                </div>
              </button>
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              <label
                htmlFor="ark-data-model-input"
                className="shrink-0 text-[11px] text-[var(--ink-muted)]"
              >
                04 左轨数据模型:
              </label>
              <input
                id="ark-data-model-input"
                type="text"
                list="doubao-seed-presets"
                value={dataModel}
                onChange={(e) => onChangeDataModel(e.target.value)}
                className="flex-1 rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1 font-mono text-[11px] text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none"
              />
            </div>
          </div>

          {/* Execution Strategy & Adaptive Thinking */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5">
            <div className="mb-2.5 flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
              <Zap className="h-4 w-4 text-[var(--accent-cobalt)]" />
              延迟与思考调优策略
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                  管线执行模式
                </div>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-muted)] p-1">
                  <button
                    id="mode-fast-merged-btn"
                    type="button"
                    onClick={() => onChangeExecutionMode("fast_merged")}
                    className={`rounded-md px-2 py-1.5 text-[11.5px] font-medium transition ${
                      executionMode === "fast_merged"
                        ? "bg-white text-[var(--accent-cobalt)] shadow-xs"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    极速合并 (3跳)
                  </button>
                  <button
                    id="mode-debug-staged-btn"
                    type="button"
                    onClick={() => onChangeExecutionMode("debug_staged")}
                    className={`rounded-md px-2 py-1.5 text-[11.5px] font-medium transition ${
                      executionMode === "debug_staged"
                        ? "bg-white text-[var(--accent-cobalt)] shadow-xs"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    分步并行 (调试)
                  </button>
                </div>
                <p className="mt-1 text-[10.5px] text-[var(--ink-muted)]">
                  {executionMode === "fast_merged"
                    ? "阶段 2+3 单跳合并输出，砍掉 1 次串行 LLM 调用（目标 3~5s）。"
                    : "阶段 2 独立，阶段 3 排布与左轨数据 Promise.all 并行执行。"}
                </p>
              </div>

              <div className="flex flex-col justify-between">
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                    象限自适应思考
                  </div>
                  <button
                    id="toggle-adaptive-thinking-btn"
                    type="button"
                    aria-pressed={adaptiveThinking}
                    onClick={() => onChangeAdaptiveThinking(!adaptiveThinking)}
                    className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-[12px] font-medium transition ${
                      adaptiveThinking
                        ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                        : "border-[var(--border-strong)] bg-white text-[var(--ink-secondary)]"
                    }`}
                  >
                    <span>
                      {adaptiveThinking ? "已开启 · 按象限自动降档" : "已关闭 · 按下方固定值"}
                    </span>
                    <span className="font-mono text-[10.5px]">
                      {adaptiveThinking ? "ON" : "OFF"}
                    </span>
                  </button>
                </div>
                <p className="mt-1 text-[10.5px] text-[var(--ink-muted)]">
                  Q1/Q3/Q4 自动关思考提速；仅 Q2 复杂工作台保留{" "}
                  <code className="rounded bg-[var(--surface-muted)] px-1 font-mono text-[10px]">
                    minimal
                  </code>{" "}
                  轻思考。
                </p>
              </div>
            </div>
          </div>

          {/* Per-stage config */}
          <div className="space-y-3">
            {(["intent", "widgets", "layout"] as StageName[]).map((stage) => {
              const cfg = stageConfigs[stage];
              return (
                <div
                  key={stage}
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5"
                >
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {STAGE_LABELS[stage]}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                      Model ID 或 ep-xxxx
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                        模型 ID
                      </label>
                      <input
                        type="text"
                        list="doubao-seed-presets"
                        value={cfg.model}
                        onChange={(e) =>
                          onChangeStageConfig(stage, {
                            ...cfg,
                            model: e.target.value,
                          })
                        }
                        className="w-full rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                        深度思考
                      </label>
                      <select
                        value={cfg.thinkingMode}
                        onChange={(e) =>
                          onChangeStageConfig(stage, {
                            ...cfg,
                            thinkingMode: e.target.value as ThinkingMode,
                          })
                        }
                        className="w-full rounded-md border border-[var(--border-strong)] bg-white px-2 py-1.5 text-[12px] text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none"
                      >
                        <option value="disabled">disabled (快)</option>
                        <option value="enabled">enabled (深)</option>
                        <option value="auto">auto</option>
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                        思考强度
                      </label>
                      <select
                        disabled={cfg.thinkingMode === "disabled"}
                        value={cfg.reasoningEffort ?? "low"}
                        onChange={(e) =>
                          onChangeStageConfig(stage, {
                            ...cfg,
                            reasoningEffort: e.target.value as ReasoningEffort,
                          })
                        }
                        className="w-full rounded-md border border-[var(--border-strong)] bg-white px-2 py-1.5 text-[12px] text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)]"
                      >
                        <option value="minimal">minimal</option>
                        <option value="low">low</option>
                        <option value="medium">medium</option>
                        <option value="high">high</option>
                      </select>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <datalist id="doubao-seed-presets">
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </datalist>

          <div className="rounded-lg border border-[var(--border-hairline)] p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--ink-secondary)]">
              <Info className="h-3.5 w-3.5 text-[var(--accent-cobalt)]" />
              常用 Doubao Seed 模型预设
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      {p.label}
                    </span>
                    <span className="text-[10px] text-[var(--accent-cobalt)]">
                      {p.tier}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                    {p.id}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-[var(--ink-primary)] px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#2a2a28]"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
