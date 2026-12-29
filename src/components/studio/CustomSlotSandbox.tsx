"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, Code2, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import type { PreviewDeviceMode } from "@/lib/catalog/hardware";
import {
  buildCustomSlotSrcDoc,
  validateCustomSlotCode,
} from "@/lib/runtime/custom-slot-guard";
import type { StageTelemetry } from "@/lib/schemas/pipeline";
import type { CustomSlotPayload } from "@/lib/schemas/runtime";

interface CustomSlotSandboxProps {
  slot: CustomSlotPayload;
  telemetry?: StageTelemetry;
  state: Record<string, unknown>;
  liveData: Record<string, Record<string, unknown>>;
  accent: string;
  accentSoft: string;
  device: PreviewDeviceMode;
  onPatchState: (patch: Record<string, unknown>) => void;
  onRetryRouteB?: () => void;
  isRunning?: boolean;
}

export function CustomSlotSandbox({
  slot,
  telemetry,
  state,
  liveData,
  accent,
  accentSoft,
  device,
  onPatchState,
  onRetryRouteB,
  isRunning,
}: CustomSlotSandboxProps) {
  const slotId = useId();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const isGlasses =
    device === "glasses" || device === "android_xr" || device === "spatial_mr";
  const isAndroidXr = device === "android_xr";
  const isSpatialMr = device === "spatial_mr";

  const isFallback = Boolean(telemetry?.model && /fallback/i.test(telemetry.model));
  const isLiveLlm = telemetry?.provider === "ark" && !isFallback;
  const fallbackReason = isFallback
    ? telemetry?.model.match(/fallback:\s*(.+?)\)?$/i)?.[1]?.trim() || "生成超时或校验未通过"
    : null;
  const sourceKind = isLiveLlm ? "llm" : isFallback ? "fallback" : "mock";

  const effectiveAccent = isAndroidXr
    ? "#34d399"
    : isSpatialMr
      ? "#38bdf8"
      : device === "glasses"
        ? "#52a9ff"
        : accent;
  const effectiveAccentSoft = isAndroidXr
    ? "rgba(52, 211, 153, 0.22)"
    : isSpatialMr
      ? "rgba(56, 189, 248, 0.22)"
      : device === "glasses"
        ? "rgba(82, 169, 255, 0.22)"
        : accentSoft;

  const guard = useMemo(
    () => validateCustomSlotCode(slot, { skipSyntaxCompile: true }),
    [slot],
  );

  const srcDoc = useMemo(() => {
    if (!guard.valid) return "";
    return buildCustomSlotSrcDoc(slot, slotId, {
      accent: effectiveAccent,
      accentSoft: effectiveAccentSoft,
      isDarkHud: isGlasses,
    });
  }, [guard.valid, slot, slotId, effectiveAccent, effectiveAccentSoft, isGlasses]);

  const [sandboxState, setSandboxState] = useState<{
    doc: string;
    height: number;
    ready: boolean;
    runtimeError: string | null;
  }>({
    doc: srcDoc,
    height: slot.heightPx || 220,
    ready: false,
    runtimeError: null,
  });
  const [showSource, setShowSource] = useState(false);

  const height =
    sandboxState.doc === srcDoc ? sandboxState.height : (slot.heightPx || 220);
  const ready = sandboxState.doc === srcDoc && sandboxState.ready;
  const runtimeError =
    sandboxState.doc === srcDoc ? sandboxState.runtimeError : null;

  // Keep latest state/liveData/allowedKeys in refs so `aui_slot_ready` pushes fresh data immediately
  const latestPayloadRef = useRef({
    state,
    liveData,
    accent: effectiveAccent,
    accentSoft: effectiveAccentSoft,
    device,
    boundStateKeys: slot.boundStateKeys,
  });
  useEffect(() => {
    latestPayloadRef.current = {
      state,
      liveData,
      accent: effectiveAccent,
      accentSoft: effectiveAccentSoft,
      device,
      boundStateKeys: slot.boundStateKeys,
    };
  }, [state, liveData, effectiveAccent, effectiveAccentSoft, device, slot.boundStateKeys]);

  const onPatchStateRef = useRef(onPatchState);
  useEffect(() => {
    onPatchStateRef.current = onPatchState;
  }, [onPatchState]);

  const postStateToSandbox = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const cur = latestPayloadRef.current;
    try {
      win.postMessage(
        {
          type: "aui_host_state",
          slotId,
          state: cur.state,
          liveData: cur.liveData,
          theme: { accent: cur.accent, accentSoft: cur.accentSoft },
          device: cur.device,
        },
        "*",
      );
    } catch {
      // iframe not mounted
    }
  };

  useEffect(() => {
    const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
    const handleMessage = (ev: MessageEvent) => {
      // Sandboxed iframe without allow-same-origin always sends opaque origin "null"
      if (ev.origin !== "null") return;
      const msg = ev.data as {
        type?: string;
        slotId?: string;
        height?: number;
        patch?: Record<string, unknown>;
        message?: string;
      } | null;
      if (!msg || msg.slotId !== slotId) return;
      if (ev.source !== iframeRef.current?.contentWindow) return;

      if (msg.type === "aui_slot_ready") {
        setSandboxState((prev) => ({
          doc: srcDoc,
          height: prev.doc === srcDoc ? prev.height : (slot.heightPx || 220),
          ready: true,
          runtimeError: null,
        }));
        postStateToSandbox();
      } else if (
        msg.type === "aui_slot_resize" &&
        typeof msg.height === "number" &&
        Number.isFinite(msg.height)
      ) {
        const clampedH = Math.max(92, Math.min(560, Math.ceil(msg.height)));
        setSandboxState((prev) => ({
          doc: srcDoc,
          height: clampedH,
          ready: prev.doc === srcDoc ? prev.ready : true,
          runtimeError: prev.doc === srcDoc ? prev.runtimeError : null,
        }));
      } else if (
        msg.type === "aui_slot_patch_state" &&
        msg.patch &&
        typeof msg.patch === "object" &&
        !Array.isArray(msg.patch)
      ) {
        const cur = latestPayloadRef.current;
        const allowedKeys = new Set<string>([
          ...(Array.isArray(cur.boundStateKeys) ? cur.boundStateKeys : []),
          ...Object.keys(cur.state),
        ]);
        const safePatch: Record<string, string | number | boolean> = {};
        let hasValidPatch = false;
        for (const [k, v] of Object.entries(msg.patch)) {
          if (FORBIDDEN_KEYS.has(k)) continue;
          if (allowedKeys.size > 0 && !allowedKeys.has(k)) continue;
          if (
            (typeof v === "number" && Number.isFinite(v)) ||
            typeof v === "string" ||
            typeof v === "boolean"
          ) {
            safePatch[k] = v;
            hasValidPatch = true;
          }
        }
        if (hasValidPatch) {
          onPatchStateRef.current(safePatch);
        }
      } else if (msg.type === "aui_slot_error" && msg.message) {
        setSandboxState((prev) => ({
          doc: srcDoc,
          height: prev.doc === srcDoc ? prev.height : (slot.heightPx || 220),
          ready: prev.doc === srcDoc ? prev.ready : false,
          runtimeError: String(msg.message),
        }));
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotId, srcDoc, slot.heightPx]);

  // Push reactive state updates at 60fps whenever host sliders/toggles/liveData change
  useEffect(() => {
    if (!ready) return;
    postStateToSandbox();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, state, liveData, effectiveAccent, effectiveAccentSoft, device]);

  if (!guard.valid) {
    return (
      <div
        data-route-b-slot="blocked"
        className="rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-3 text-[12px] text-amber-900"
      >
        <div className="flex items-center gap-1.5 font-semibold">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          路线 B 定制槽位已被安全守卫拦截（已自动保留其余标准组件正常运行）
        </div>
        <p className="mt-1 text-[11.5px] text-amber-800">{guard.error}</p>
      </div>
    );
  }

  return (
    <div
      id="route-b-custom-slot-card"
      data-route-b-slot="active"
      data-route-b-source={sourceKind}
      data-route-b-ready={ready ? "true" : "false"}
      onClick={(e) => e.stopPropagation()}
      className={`overflow-hidden border transition-all ${
        isGlasses
          ? "rounded-2xl border-white/15 bg-[#000000]"
          : isFallback
            ? "rounded-xl border-amber-300 bg-white shadow-xs"
            : "rounded-xl border-[var(--accent-cobalt-border)] bg-white shadow-xs"
      }`}
    >
      {/* Header strip */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 ${
          isGlasses
            ? "border-white/15 bg-[#14171d] text-[#edf2f7]"
            : isFallback
              ? "border-amber-200 bg-amber-50/70 text-[var(--ink-primary)]"
              : "border-[var(--border-hairline)] bg-[var(--accent-cobalt-soft)]/55 text-[var(--ink-primary)]"
        }`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                isFallback
                  ? isGlasses
                    ? "bg-amber-400/20 text-amber-300"
                    : "bg-amber-500 text-white"
                  : isGlasses
                    ? "bg-[#52a9ff]/20 text-[#93c5fd]"
                    : "bg-[var(--accent-cobalt)] text-white"
              }`}
            >
              <Sparkles className="h-2.5 w-2.5" />
              {isLiveLlm
                ? `路线 B · LLM 定制 ✓${telemetry?.latencyMs ? ` (${(telemetry.latencyMs / 1000).toFixed(1)}s)` : ""}`
                : isFallback
                  ? "路线 B · 降级兜底"
                  : "路线 B · 本地 Mock 槽位"}
            </span>
            <span className="truncate text-[12.5px] font-semibold">
              {slot.title}
            </span>
          </div>
          {slot.subtitle ? (
            <p
              className={`mt-0.5 text-[11px] ${
                isGlasses ? "text-[#a7b3c2]" : "text-[var(--ink-muted)]"
              }`}
            >
              {slot.subtitle}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] ${
              isGlasses
                ? "border-white/15 bg-black text-[#a7b3c2]"
                : "border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
          >
            <ShieldCheck className="h-2.5 w-2.5" />
            iframe 隔离 · 双向联动
          </span>
          <button
            type="button"
            data-route-b-toggle-source="true"
            onClick={(e) => {
              e.stopPropagation();
              setShowSource((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition ${
              isGlasses
                ? "border-emerald-400/30 bg-black/40 text-emerald-200 hover:bg-emerald-400/15"
                : "border-[var(--border-hairline)] bg-white text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <Code2 className="h-3 w-3" />
            {showSource ? "收起源码" : "看代码"}
          </button>
        </div>
      </div>

      {isFallback ? (
        <div
          id="route-b-fallback-banner"
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 text-[11px] ${
            isGlasses
              ? "border-white/10 bg-[#1a1710] text-amber-300"
              : "border-amber-200 bg-amber-50/90 text-amber-900"
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            本次 LLM 定制代码生成未通过（{fallbackReason}），已自动回退为本地数据驱动仪表
          </span>
          {onRetryRouteB ? (
            <button
              id="retry-route-b-btn"
              type="button"
              disabled={isRunning}
              onClick={(e) => {
                e.stopPropagation();
                onRetryRouteB();
              }}
              className="inline-flex items-center gap-1 rounded-md border border-amber-400/70 bg-amber-500/15 px-2.5 py-1 text-[10.5px] font-semibold transition hover:bg-amber-500/25 disabled:opacity-50"
            >
              <RefreshCw className="h-3 w-3" />
              重试路线 B
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Sandboxed iframe (strictly allow-scripts ONLY; no allow-same-origin) */}
      <div className="p-2.5">
        <iframe
          key={srcDoc}
          ref={iframeRef}
          title={slot.title}
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          style={{ height: `${height}px` }}
          className="block w-full rounded-lg border-0 bg-transparent transition-[height] duration-150"
        />
        {runtimeError ? (
          <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 font-mono text-[10.5px] text-amber-800">
            沙箱运行提示：{runtimeError}
          </div>
        ) : null}
      </div>

      {showSource ? (
        <div
          data-route-b-source-panel="true"
          className="border-t border-[var(--border-hairline)] bg-[#0f172a] p-3 font-mono text-[10.5px] text-slate-200"
        >
          <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-400">
            <span>
              右轨定制代码（HTML {slot.html.length}c · CSS {slot.css.length}c · JS{" "}
              {slot.js.length}c）
            </span>
            {slot.boundStateKeys.length > 0 ? (
              <span>绑定状态：{slot.boundStateKeys.join(", ")}</span>
            ) : null}
          </div>
          <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap break-all leading-relaxed text-emerald-300">
            {`<!-- HTML -->\n${slot.html}\n\n/* CSS */\n${slot.css}\n\n// JS\n${slot.js}`}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
