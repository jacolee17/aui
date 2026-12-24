"use client";

import { useEffect, useState } from "react";
import {
  X,
  SlidersHorizontal,
  KeyRound,
  CheckCircle2,
  Info,
  Copy,
  Check,
  Zap,
  Sparkles,
  Eye,
  EyeOff,
  Trash2,
  Globe,
  MapPinned,
  Loader2,
} from "lucide-react";
import { fetchClientWeather } from "@/lib/connectors/client-tools";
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
  browserApiKey: string;
  onSaveBrowserApiKey: (key: string) => void;
  amapConfigured?: boolean;
  dianpingConfigured?: boolean;
  browserAmapKey: string;
  browserDianpingUrl: string;
  onSaveBrowserAmapKey: (key: string) => void;
  onSaveBrowserDianpingUrl: (url: string) => void;
  baseUrl: string;
  presets: ModelPreset[];
  executionMode: ExecutionMode;
  adaptiveThinking: boolean;
  llmPolish: boolean;
  dataModel: string;
  onChangeExecutionMode: (mode: ExecutionMode) => void;
  onChangeAdaptiveThinking: (enabled: boolean) => void;
  onChangeLlmPolish: (enabled: boolean) => void;
  onChangeDataModel: (model: string) => void;
  onApplyProfile: (
    profileId: "deepseek_v4_1_flash" | "doubao_seed_turbo" | "deepseek_v4_flash_ga",
  ) => void;
  stageConfigs: Record<StageName, StageModelConfig>;
  onChangeStageConfig: (stage: StageName, next: StageModelConfig) => void;
}

const STAGE_LABELS: Record<StageName, string> = {
  intent: "01 五问与象限路由（2跳模式合并）",
  widgets: "02 控件与契约（合并/2跳主力模型）",
  layout: "03 12 栅格排布（仅分步模式）",
};

const ENV_LOCAL_TEMPLATE = `ARK_API_KEY=请填入你的火山方舟API_KEY
ARK_BASE_URL=https://ark.cn-beijing.volces.com/api/v3
ARK_EXECUTION_MODE=turbo_2hop
ARK_ADAPTIVE_THINKING=true
ARK_LLM_POLISH=true
ARK_DEFAULT_MODEL=deepseek-v4-1-flash-261214
ARK_MODEL_INTENT=deepseek-v4-1-flash-261214
ARK_MODEL_WIDGETS=deepseek-v4-1-flash-261214
ARK_MODEL_LAYOUT=deepseek-v4-1-flash-261214
ARK_MODEL_DATA=deepseek-v4-1-flash-261214
# 可选：高德地图 Web服务 Key（解锁国内商户评分/人均消费与高德实况路网）
AMAP_WEB_KEY=`;

function isValidPublicHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "::1" ||
      host === "::" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      host.startsWith("0.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function ArkSettingsModal({
  open,
  onClose,
  arkConfigured,
  browserApiKey,
  onSaveBrowserApiKey,
  amapConfigured = false,
  dianpingConfigured = false,
  browserAmapKey,
  browserDianpingUrl,
  onSaveBrowserAmapKey,
  onSaveBrowserDianpingUrl,
  baseUrl,
  presets,
  executionMode,
  adaptiveThinking,
  llmPolish,
  dataModel,
  onChangeExecutionMode,
  onChangeAdaptiveThinking,
  onChangeLlmPolish,
  onChangeDataModel,
  onApplyProfile,
  stageConfigs,
  onChangeStageConfig,
}: ArkSettingsModalProps) {
  const [copiedEnv, setCopiedEnv] = useState(false);
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const [draftAmapKey, setDraftAmapKey] = useState<string | null>(null);
  const [draftDianpingUrl, setDraftDianpingUrl] = useState<string | null>(null);
  const [connectorSaved, setConnectorSaved] = useState(false);
  const [connectorError, setConnectorError] = useState<string | null>(null);
  const [probeState, setProbeState] = useState<{
    loading: boolean;
    message: string | null;
    ok: boolean;
  }>({ loading: false, message: null, ok: false });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const amapInputVal = draftAmapKey ?? browserAmapKey;
  const dianpingInputVal = draftDianpingUrl ?? browserDianpingUrl;
  const effectiveAmapReady = amapConfigured || browserAmapKey.trim().length > 0;
  const effectiveDianpingReady =
    dianpingConfigured || browserDianpingUrl.trim().length > 0;

  const handleSaveConnectors = () => {
    const cleanDianping = dianpingInputVal.trim();
    if (cleanDianping && !isValidPublicHttpsUrl(cleanDianping)) {
      setConnectorError("大众点评代理 URL 必须是公网 HTTPS 地址（禁止 HTTP、localhost 或内网 IP）");
      return;
    }
    setConnectorError(null);
    onSaveBrowserAmapKey(amapInputVal.trim());
    onSaveBrowserDianpingUrl(cleanDianping);
    setDraftAmapKey(null);
    setDraftDianpingUrl(null);
    setConnectorSaved(true);
    setTimeout(() => setConnectorSaved(false), 1800);
  };

  const handleTestLiveApi = async () => {
    setProbeState({ loading: true, message: null, ok: false });
    try {
      const trimmedAmap = amapInputVal.trim();
      // Pass explicit empty string when cleared so stale localStorage key is not sent
      const overrideHeaders: Record<string, string> = {
        "x-amap-key": trimmedAmap,
      };
      // Probe a mainland city ("北京") when AMap key is configured so AMap tier is actually exercised
      const probeCity = trimmedAmap || amapConfigured ? "北京" : "台北";
      const { data, latencyMs } = await fetchClientWeather(probeCity, {
        overrideHeaders,
      });
      setProbeState({
        loading: false,
        ok: true,
        message: `连通正常 · ${data.providerLabel} · ${data.resolvedName} ${data.tempC}°C ${data.condition} (${latencyMs}ms)`,
      });
    } catch (err) {
      setProbeState({
        loading: false,
        ok: false,
        message: err instanceof Error ? err.message : "连接测试失败",
      });
    }
  };

  const inputVal = draftKey ?? browserApiKey;
  const hasBrowserKey = browserApiKey.trim().length > 0;
  const effectiveConfigured = arkConfigured || hasBrowserKey;

  const activeProfile =
    stageConfigs.widgets.model === "deepseek-v4-1-flash-261214"
      ? "deepseek_v4_1_flash"
      : stageConfigs.widgets.model === "doubao-seed-2-2-turbo-261215"
        ? "doubao_seed_turbo"
        : stageConfigs.widgets.model === "deepseek-v4-flash-ga-260731"
          ? "deepseek_v4_flash_ga"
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

  const handleSaveKey = () => {
    const trimmed = inputVal.trim();
    onSaveBrowserApiKey(trimmed);
    setDraftKey(null);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleClearKey = () => {
    onSaveBrowserApiKey("");
    setDraftKey(null);
    setShowKey(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="火山方舟模型配置"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-[690px] flex-col overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--ink-primary)]">
                火山方舟模型调优配置（DeepSeek V4.1 主力 / Seed 2.2 Turbo 对照）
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
          {/* API Key Status Card + In-Browser Key Input (localStorage) + .env.local copy */}
          <div
            className={`rounded-lg border p-3.5 text-[12px] ${
              effectiveConfigured
                ? "border-[#a7f3d0] bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                : "border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)] text-[var(--ink-secondary)]"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {effectiveConfigured ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-ok)]" />
                ) : (
                  <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-cobalt)]" />
                )}
                <div className="space-y-1">
                  <div className="font-semibold text-[var(--ink-primary)]">
                    {hasBrowserKey
                      ? "已启用浏览器本地 ARK_API_KEY（免改 .env.local）"
                      : arkConfigured
                        ? "服务端 .env.local 已接入 ARK_API_KEY"
                        : "在下方粘贴 ARK_API_KEY，免配 .env.local 立即实测"}
                  </div>
                  <p className="leading-relaxed text-[var(--ink-secondary)]">
                    Key 仅保存在当前浏览器 <code className="rounded bg-white px-1 py-0.5 font-mono text-[10.5px]">localStorage</code>，通过请求头{" "}
                    <code className="rounded bg-white px-1 py-0.5 font-mono text-[10.5px]">x-ark-api-key</code>{" "}
                    传给本机后端转发火山方舟，绝不写入 Git 代码库。
                  </p>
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

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[240px] flex-1">
                <input
                  id="ark-api-key-input"
                  type={showKey ? "text" : "password"}
                  value={inputVal}
                  onChange={(e) => setDraftKey(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleSaveKey();
                    }
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    arkConfigured
                      ? "可选：填入其他 ARK_API_KEY 覆盖服务端 .env.local"
                      : "粘贴你的火山方舟 ARK_API_KEY（例如 ark-xxxx...）"
                  }
                  className="w-full rounded-md border border-[var(--border-strong)] bg-white py-1.5 pl-2.5 pr-8 font-mono text-[11.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-cobalt)] focus:outline-none"
                />
                <button
                  id="toggle-key-visibility-btn"
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                >
                  {showKey ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <button
                id="save-browser-key-btn"
                type="button"
                onClick={handleSaveKey}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-cobalt)] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[var(--accent-cobalt-hover)]"
              >
                {savedNotice ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    已保存
                  </>
                ) : (
                  "保存至浏览器"
                )}
              </button>
              {hasBrowserKey ? (
                <button
                  id="clear-browser-key-btn"
                  type="button"
                  onClick={handleClearKey}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--status-err)]"
                >
                  <Trash2 className="h-3 w-3" />
                  清除
                </button>
              ) : null}
            </div>
          </div>

          {/* 1-Click Model Family Profile Switcher */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                一键切换模型方案（同 Ark Key 对照）
              </span>
              <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                左轨 / 融合模型：{dataModel}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
                <div className="text-[12px] font-semibold">DeepSeek V4.1 · 主力</div>
                <div className="mt-0.5 font-mono text-[10px] opacity-80">
                  deepseek-v4-1-flash-261214
                </div>
              </button>
              <button
                id="profile-doubao-turbo-btn"
                type="button"
                onClick={() => onApplyProfile("doubao_seed_turbo")}
                className={`rounded-lg border px-3 py-2 text-left transition ${
                  activeProfile === "doubao_seed_turbo"
                    ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                    : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="text-[12px] font-semibold">Seed 2.2 Turbo · 对照</div>
                <div className="mt-0.5 font-mono text-[10px] opacity-80">
                  doubao-seed-2-2-turbo-261215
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
                <div className="text-[12px] font-semibold">DeepSeek V4 GA</div>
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
                04 左轨与融合模型:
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

          {/* Execution Strategy, Adaptive Thinking & Parallel LLM Polish */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5 space-y-3">
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
              <Zap className="h-4 w-4 text-[var(--accent-cobalt)]" />
              延迟与双轨融合调优策略
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                管线执行模式
              </div>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--surface-muted)] p-1">
                <button
                  id="mode-fast-merged-btn"
                  type="button"
                  onClick={() => onChangeExecutionMode("fast_merged")}
                  className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition ${
                    executionMode === "fast_merged"
                      ? "bg-white text-[var(--accent-cobalt)] shadow-xs"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  极速合并 (3跳)
                </button>
                <button
                  id="mode-turbo-2hop-btn"
                  type="button"
                  onClick={() => onChangeExecutionMode("turbo_2hop")}
                  className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition ${
                    executionMode === "turbo_2hop"
                      ? "bg-white text-[var(--accent-cobalt)] shadow-xs"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  极限直出 (2跳)
                </button>
                <button
                  id="mode-debug-staged-btn"
                  type="button"
                  onClick={() => onChangeExecutionMode("debug_staged")}
                  className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition ${
                    executionMode === "debug_staged"
                      ? "bg-white text-[var(--accent-cobalt)] shadow-xs"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  分步并行 (调试)
                </button>
              </div>
              <p className="mt-1 text-[10.5px] text-[var(--ink-muted)]">
                {executionMode === "turbo_2hop"
                  ? "阶段 1+2+3 单跳合并直出 → 左轨原生 JSON 与融合优化并行，总延迟压到最低（目标 ~6~10s）。"
                  : executionMode === "fast_merged"
                    ? "阶段 1 先锁定象限壳子（~2.5s 首屏）→ 阶段 2+3 合并 → 左轨原生 JSON 与融合优化并行。"
                    : "阶段 2 独立，阶段 3 排布与左轨数据并行，方便逐阶段编辑 JSON 重跑。"}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col justify-between">
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                    自适应思考（失败自愈）
                  </div>
                  <button
                    id="toggle-adaptive-thinking-btn"
                    type="button"
                    aria-pressed={adaptiveThinking}
                    onClick={() => onChangeAdaptiveThinking(!adaptiveThinking)}
                    className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-[11.5px] font-medium transition ${
                      adaptiveThinking
                        ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] text-[var(--accent-cobalt)]"
                        : "border-[var(--border-strong)] bg-white text-[var(--ink-secondary)]"
                    }`}
                  >
                    <span>
                      {adaptiveThinking ? "默认关思考 · 出错自动升级" : "已关闭 · 按下方固定值"}
                    </span>
                    <span className="font-mono text-[10px]">
                      {adaptiveThinking ? "ON" : "OFF"}
                    </span>
                  </button>
                </div>
                <p className="mt-1 text-[10.5px] text-[var(--ink-muted)]">
                  全象限首遍关闭思考提速；仅校验出现硬错误时自动以{" "}
                  <code className="rounded bg-[var(--surface-muted)] px-1 font-mono text-[10px]">
                    minimal
                  </code>{" "}
                  重跑自愈。
                </p>
              </div>

              <div className="flex flex-col justify-between">
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                    合二为一 Polish Agent（LLM 融合）
                  </div>
                  <button
                    id="toggle-llm-polish-btn"
                    type="button"
                    aria-pressed={llmPolish}
                    onClick={() => onChangeLlmPolish(!llmPolish)}
                    className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-[11.5px] font-medium transition ${
                      llmPolish
                        ? "border-[#10b981] bg-[#ecfdf5] text-[#047857]"
                        : "border-[var(--border-strong)] bg-white text-[var(--ink-secondary)]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="h-3.5 w-3.5" />
                      {llmPolish ? "真实 LLM 并行融合" : "确定性规则 (0ms)"}
                    </span>
                    <span className="font-mono text-[10px]">
                      {llmPolish ? "LLM" : "RULE"}
                    </span>
                  </button>
                </div>
                <p className="mt-1 text-[10.5px] text-[var(--ink-muted)]">
                  与左轨数据通过{" "}
                  <code className="rounded bg-[var(--surface-muted)] px-1 font-mono text-[10px]">
                    Promise.all
                  </code>{" "}
                  并发执行，不增加墙钟跳数，按领域动态决策色系/材质/排版建议。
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
                        value={cfg.reasoningEffort ?? "minimal"}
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

          {/* External Real Data API Connectors (AMap / Dianping adapter / Zero-Key Open APIs) */}
          <div
            id="external-connectors-section"
            className="rounded-lg border border-emerald-200/90 bg-emerald-50/40 p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                <Globe className="h-4 w-4 text-emerald-600" />
                外部真实数据源 API（高德地图 / 大众点评适配器 / 免 Key 开放源）
              </div>
              <button
                id="test-live-api-btn"
                type="button"
                disabled={probeState.loading}
                onClick={handleTestLiveApi}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
              >
                {probeState.loading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <MapPinned className="h-3 w-3" />
                )}
                测试真实 API 连通性
              </button>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px]">
              {[
                "Open-Meteo 实时天气 ✓",
                "OSM Nominatim 真实 POI ✓",
                "OSRM 真实道路导航 ✓",
                "实时汇率 ✓",
              ].map((api) => (
                <span
                  key={api}
                  className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 font-medium text-emerald-700"
                >
                  {api}
                </span>
              ))}
              <span
                className={`rounded-full border px-2 py-0.5 font-medium ${
                  effectiveAmapReady
                    ? "border-sky-300 bg-sky-50 text-sky-800"
                    : "border-[var(--border-hairline)] bg-white text-[var(--ink-muted)]"
                }`}
              >
                高德地图 API {effectiveAmapReady ? "已接入 ✓" : "可选增强"}
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 font-medium ${
                  effectiveDianpingReady
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-[var(--border-hairline)] bg-white text-[var(--ink-muted)]"
                }`}
              >
                大众点评代理 {effectiveDianpingReady ? "已接入 ✓" : "企业适配位"}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]">
                  高德地图 Web服务 Key（<code className="font-mono text-[10.5px]">AMAP_WEB_KEY</code>，个人免费）
                </label>
                <input
                  id="browser-amap-key-input"
                  type="password"
                  value={amapInputVal}
                  onChange={(e) => setDraftAmapKey(e.target.value)}
                  placeholder="填入高德 Web服务 Key 解锁商户评分/人均与高德路网"
                  className="w-full rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]">
                  大众点评/美团企业代理 URL（<code className="font-mono text-[10.5px]">DIANPING_PROXY_URL</code>）
                </label>
                <input
                  id="browser-dianping-url-input"
                  type="url"
                  value={dianpingInputVal}
                  onChange={(e) => {
                    setDraftDianpingUrl(e.target.value);
                    if (connectorError) setConnectorError(null);
                  }}
                  placeholder="https://...（可选，大众点评个人免费接口已关停）"
                  className="w-full rounded-md border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink-primary)] focus:border-[var(--accent-cobalt)] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10.5px] text-[var(--ink-muted)]">
                仅存本机浏览器 <code className="font-mono text-[10px]">localStorage</code>，不落库；不填也可直接用免 Key 开放 API 实测天气、路网与周边 POI。
              </p>
              <button
                id="save-connectors-btn"
                type="button"
                onClick={handleSaveConnectors}
                className="rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800"
              >
                {connectorSaved ? "已保存 ✓" : "保存数据源配置"}
              </button>
            </div>

            {connectorError ? (
              <div
                role="alert"
                className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800"
              >
                {connectorError}
              </div>
            ) : null}

            {probeState.message ? (
              <div
                id="live-api-probe-result"
                className={`mt-2 rounded-md px-2.5 py-1.5 font-mono text-[10.5px] ${
                  probeState.ok
                    ? "border border-emerald-200 bg-white text-emerald-800"
                    : "border border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                {probeState.ok ? "✓ " : "! "}
                {probeState.message}
              </div>
            ) : null}
          </div>

          <div className="rounded-lg border border-[var(--border-hairline)] p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--ink-secondary)]">
              <Info className="h-3.5 w-3.5 text-[var(--accent-cobalt)]" />
              火山方舟可用模型预设（已移除 2.1 Lite）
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
