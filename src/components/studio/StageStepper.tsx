"use client";

import {
  CheckCircle2,
  CircleDashed,
  Loader2,
  AlertCircle,
} from "lucide-react";
import type { StageName, StageTelemetry } from "@/lib/schemas/pipeline";

export type StageStatus = "idle" | "running" | "done" | "error" | "reused";

export type InspectorTab =
  | "intent"
  | "widgets"
  | "layout"
  | "assembly"
  | "markdown"
  | "integrity"
  | "prompts";

interface StageStepperProps {
  statuses: Record<StageName, StageStatus>;
  assemblyStatus?: StageStatus;
  telemetries: Partial<Record<StageName, StageTelemetry>>;
  assemblyTelemetry?: StageTelemetry;
  activeTab: InspectorTab;
  onSelectTab: (tab: InspectorTab) => void;
}

const STAGE_META: Array<{
  id: StageName;
  index: string;
  title: string;
  subtitle: string;
}> = [
  {
    id: "intent",
    index: "01",
    title: "五问与象限路由",
    subtitle: "5Q & 2×2 Quadrant",
  },
  {
    id: "widgets",
    index: "02",
    title: "控件与数据契约",
    subtitle: "Catalog & Contract",
  },
  {
    id: "layout",
    index: "03",
    title: "壳子内 12 栅格排布",
    subtitle: "Shell & Wireframe",
  },
];

function StatusIcon({ status }: { status: StageStatus }) {
  if (status === "running") {
    return <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-cobalt)]" />;
  }
  if (status === "done") {
    return <CheckCircle2 className="h-4 w-4 text-[var(--status-ok)]" />;
  }
  if (status === "reused") {
    return <CheckCircle2 className="h-4 w-4 text-[var(--accent-cobalt)]" />;
  }
  if (status === "error") {
    return <AlertCircle className="h-4 w-4 text-[var(--status-err)]" />;
  }
  return <CircleDashed className="h-4 w-4 text-[var(--ink-muted)]" />;
}

export function StageStepper({
  statuses,
  assemblyStatus,
  telemetries,
  assemblyTelemetry,
  activeTab,
  onSelectTab,
}: StageStepperProps) {
  const resolvedAssemblyStatus: StageStatus =
    assemblyStatus ??
    (statuses.layout === "done" || Boolean(assemblyTelemetry) ? "done" : "idle");

  return (
    <nav
      aria-label="管线阶段进度"
      className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
    >
      {STAGE_META.map((stage) => {
        const status = statuses[stage.id];
        const telemetry = telemetries[stage.id];
        const isSelected = activeTab === stage.id;
        return (
          <button
            key={stage.id}
            id={`stage-step-${stage.id}`}
            type="button"
            onClick={() => onSelectTab(stage.id)}
            className={`group flex items-start justify-between rounded-lg border px-3.5 py-2.5 text-left transition-all ${
              isSelected
                ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] shadow-[0_1px_2px_rgba(29,78,216,0.08)]"
                : status === "running"
                  ? "border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)]/50"
                  : "border-[var(--border-hairline)] bg-[var(--surface-card)] hover:border-[var(--border-strong)]"
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-medium text-[var(--ink-muted)]">
                  {stage.index}
                </span>
                <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                  {stage.title}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                <span className="truncate">{stage.subtitle}</span>
                {status === "running" ? (
                  <span className="shrink-0 font-mono text-[10px] font-medium text-[var(--accent-cobalt)]">
                    运行中…
                  </span>
                ) : telemetry ? (
                  <span className="shrink-0 font-mono text-[10px] text-[var(--ink-secondary)]">
                    {status === "reused"
                      ? "已复用"
                      : `${telemetry.latencyMs}ms · ${telemetry.totalTokens}t`}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="ml-2 mt-0.5 shrink-0">
              <StatusIcon status={status} />
            </div>
          </button>
        );
      })}

      {/* Stage 04: Dual-track Assembly & Polish */}
      <button
        id="stage-step-assembly"
        type="button"
        onClick={() => onSelectTab("assembly")}
        className={`flex items-start justify-between rounded-lg border px-3.5 py-2.5 text-left transition-all ${
          activeTab === "assembly"
            ? "border-[var(--accent-cobalt)] bg-[var(--accent-cobalt-soft)] shadow-[0_1px_2px_rgba(29,78,216,0.08)]"
            : resolvedAssemblyStatus === "running"
              ? "border-[var(--accent-cobalt-border)] bg-[var(--accent-cobalt-soft)]/50"
              : "border-[var(--border-hairline)] bg-[var(--surface-card)] hover:border-[var(--border-strong)]"
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] font-medium text-[var(--ink-muted)]">
              04
            </span>
            <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
              双轨组装与优化
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
            <span className="truncate">Data/Compute + UI + Polish</span>
            {resolvedAssemblyStatus === "running" ? (
              <span className="shrink-0 font-mono text-[10px] font-medium text-[var(--accent-cobalt)]">
                左轨生成中…
              </span>
            ) : assemblyTelemetry ? (
              <span className="shrink-0 font-mono text-[10px] text-[var(--ink-secondary)]">
                {assemblyTelemetry.totalTokens > 0
                  ? `${assemblyTelemetry.latencyMs}ms · ${assemblyTelemetry.totalTokens}t`
                  : `${assemblyTelemetry.latencyMs}ms`}
              </span>
            ) : null}
          </div>
        </div>
        <div className="ml-2 mt-0.5 shrink-0">
          <StatusIcon status={resolvedAssemblyStatus} />
        </div>
      </button>
    </nav>
  );
}
