import type { WidgetType } from "@/lib/catalog/components";
import { computeLiveWidgetDataWithMeta } from "@/lib/runtime/compute-engine";
import {
  extractControlWriteKeys,
  type LayoutSection,
} from "@/lib/runtime/control-colocation";
import { resolveReactiveWidgetData } from "@/lib/runtime/reactive-bridge";
import type { ComputeProfile } from "@/lib/schemas/runtime";
import type { WidgetSpec } from "@/lib/schemas/widgets";

export interface ControlEffectivenessInput {
  visibleSections: LayoutSection[];
  allWidgets: WidgetSpec[];
  widgetMap: ReadonlyMap<string, WidgetSpec>;
  initialState: Record<string, unknown>;
  baseWidgetData: Record<string, Record<string, unknown>>;
  computeProfile: ComputeProfile;
  computeScript?: string;
  computeHandledKeysByWidget?: Record<string, ReadonlySet<string>>;
  /** Optional Route B custom HTML/JS code; controls referenced inside it are kept alive */
  activeCustomSlotCode?: string;
}

export interface ControlEffectivenessResult {
  /** Control widget IDs proven to have zero visible effect on any visible panel -> hide from canvas */
  deadControlIds: Set<string>;
  /**
   * Pruned control payloads when dead facets, dead options, dead sliders, or dead switches
   * were removed from a partially-working control widget.
   */
  prunedControlPayloads: Record<string, Record<string, unknown>>;
  /**
   * Exact visible display widget IDs (excluding header_summary) whose rendered content ACTUALLY
   * changed when each live control was toggled — feeds directly into `buildColocatedLayoutBlocks`.
   */
  effectiveTargetsByControl: Map<string, string[]>;
  /** Diagnostic log of every pruned control / sub-control */
  prunedReasons: Array<{ widgetId: string; reason: string }>;
}

const AUDITABLE_CONTROL_TYPES = new Set<WidgetType>([
  "segmented_toggle",
  "tab_switcher",
  "filter_bar",
  "date_time_picker",
  "parameter_slider",
  "stepper_toggle_group",
]);

const OVERVIEW_OPTION_RE =
  /^(all|全部|全部类型|全部预算|全部城市|全部日期|全部项目|全部维度|不限|默认|default|综合|综合排序|对比|横评|双城|两地|两地对比|总览|全览|compare|both|overview|all_days|all_cities|any|\*)$/i;

const INTERNAL_MAP_KEYS = new Set([
  "views",
  "byState",
  "days",
  "routes",
  "stateKey",
  "selectStateKey",
]);

function asRecordArray(val: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(val)) return [];
  return val.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item),
  );
}

function asFiniteNum(val: unknown, fallback: number): number {
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function setStateKeys(
  base: Record<string, unknown>,
  keys: string[],
  value: unknown,
): Record<string, unknown> {
  const next = { ...base };
  for (const k of keys) {
    if (k.trim()) next[k.trim()] = value;
  }
  return next;
}

function isOverviewOption(opt: { value: string; label: string }): boolean {
  return (
    OVERVIEW_OPTION_RE.test(opt.value.trim()) ||
    OVERVIEW_OPTION_RE.test(opt.label.trim())
  );
}

function resolveWidgetWriteKeys(
  ctrl: WidgetSpec,
  payload: Record<string, unknown>,
  fallbackKey: string,
): string[] {
  const rawPayloadKey =
    typeof payload.stateKey === "string" && payload.stateKey.trim()
      ? payload.stateKey.trim()
      : "";
  const declaredWrite = ctrl.writesState[0]?.trim() || "";
  const primaryKey =
    rawPayloadKey &&
    (ctrl.writesState.length === 0 || ctrl.writesState.includes(rawPayloadKey))
      ? rawPayloadKey
      : declaredWrite || rawPayloadKey || fallbackKey;
  return Array.from(
    new Set([primaryKey, rawPayloadKey, ...ctrl.writesState].filter(Boolean)),
  );
}

function isReferencedInCode(code: string | undefined, keys: string[]): boolean {
  if (!code || !code.trim()) return false;
  return keys.some((k) => {
    const clean = k.trim();
    if (clean.length < 2) return false;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\b${escaped}\\b`).test(code);
  });
}

function hasExplicitMapKeyForOption(
  displayWidgets: WidgetSpec[],
  baseWidgetData: Record<string, Record<string, unknown>>,
  opt: { value: string; label: string },
): boolean {
  const vLow = opt.value.trim().toLowerCase();
  const lLow = opt.label.trim().toLowerCase();
  for (const dw of displayWidgets) {
    const d = baseWidgetData[dw.id];
    if (!d) continue;
    for (const mapField of ["views", "byState", "days", "routes"] as const) {
      const m = d[mapField];
      if (!m || typeof m !== "object" || Array.isArray(m)) continue;
      for (const mk of Object.keys(m as Record<string, unknown>)) {
        const mkl = mk.toLowerCase();
        if (
          (vLow.length >= 2 && (mkl === vLow || mkl.includes(vLow))) ||
          (lLow.length >= 2 && (mkl === lLow || mkl.includes(lLow)))
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Extracts only the user-visible rendered representation of a display widget so
 * internal static maps (`views`, `days`, `routes`) never mask or fake visual diffs.
 */
function buildRenderedWidgetSnapshot(
  widget: WidgetSpec,
  resolvedData: Record<string, unknown>,
  meta: unknown,
  testState: Record<string, unknown>,
): string {
  const visible: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(resolvedData)) {
    if (INTERNAL_MAP_KEYS.has(k)) continue;
    visible[k] = v;
  }

  // Mirror LiveUiRenderer direct state reads on key_value_details
  if (widget.componentType === "key_value_details" && Array.isArray(resolvedData.pairs)) {
    visible.pairs = asRecordArray(resolvedData.pairs).map((p) => {
      const sk = typeof p.stateKey === "string" ? p.stateKey : "";
      if (sk && testState[sk] !== undefined) {
        return { ...p, value: String(testState[sk]) };
      }
      return p;
    });
  }

  // Mirror LiveUiRenderer timeline_schedule items fallback
  if (widget.componentType === "timeline_schedule") {
    const items = asRecordArray(resolvedData.items);
    if (items.length === 0 && resolvedData.days && typeof resolvedData.days === "object") {
      const stateKey =
        (typeof resolvedData.stateKey === "string" && resolvedData.stateKey.trim()) ||
        widget.readsState[0] ||
        "activeDay";
      const activeVal = String(testState[stateKey] ?? resolvedData.activeDay ?? "");
      const daysMap = resolvedData.days as Record<string, unknown>;
      const picked = (activeVal && daysMap[activeVal]) || Object.values(daysMap)[0];
      visible.items = Array.isArray(picked)
        ? picked
        : picked && typeof picked === "object"
          ? asRecordArray((picked as Record<string, unknown>).items)
          : [];
    }
  }

  // Mirror LiveUiRenderer map_route_placeholder stops fallback
  if (widget.componentType === "map_route_placeholder") {
    const stops = asRecordArray(resolvedData.stops);
    if (stops.length === 0 && resolvedData.routes && typeof resolvedData.routes === "object") {
      const stateKey =
        (typeof resolvedData.stateKey === "string" && resolvedData.stateKey.trim()) ||
        widget.readsState[0] ||
        "activeDay";
      const activeVal = String(testState[stateKey] ?? resolvedData.activeDay ?? "");
      const routesMap = resolvedData.routes as Record<string, unknown>;
      const picked = (activeVal && routesMap[activeVal]) || Object.values(routesMap)[0];
      visible.stops = Array.isArray(picked) ? picked : [];
    }
  }

  // Mirror LiveUiRenderer gauge_activity_ring checklist bridge
  if (widget.componentType === "gauge_activity_ring") {
    const boundCheckKey = widget.readsState.find(
      (rk) => typeof testState[`${rk}_pct`] === "number",
    );
    if (boundCheckKey) {
      visible._checkPct = testState[`${boundCheckKey}_pct`];
      visible._checkCount = testState[`${boundCheckKey}_count`];
    }
  }

  return JSON.stringify({ v: visible, m: meta ?? null });
}

/**
 * Simulates interacting with every visible toggle / tab / filter facet / date picker / slider /
 * stepper / switch against the live compute + reactive-bridge stack, pruning any dead no-op
 * controls (or dead individual facets/options/sliders/switches) so zero non-functional toggles
 * ever appear on the canvas.
 */
export function auditControlEffectiveness(
  input: ControlEffectivenessInput,
): ControlEffectivenessResult {
  const {
    visibleSections,
    allWidgets,
    widgetMap,
    initialState,
    baseWidgetData,
    computeProfile,
    computeScript,
    computeHandledKeysByWidget = {},
    activeCustomSlotCode,
  } = input;

  const deadControlIds = new Set<string>();
  const prunedControlPayloads: Record<string, Record<string, unknown>> = {};
  const effectiveTargetsByControl = new Map<string, string[]>();
  const prunedReasons: Array<{ widgetId: string; reason: string }> = [];

  const visibleOrderById = new Map<string, number>();
  const visibleDisplayWidgets: WidgetSpec[] = [];
  const visibleAuditableControls: WidgetSpec[] = [];

  let orderIdx = 0;
  for (const sec of visibleSections) {
    for (const slot of sec.slots) {
      const w = widgetMap.get(slot.widgetId);
      if (!w || visibleOrderById.has(w.id)) continue;
      visibleOrderById.set(w.id, orderIdx++);
      if (w.interactionRole === "display" && w.componentType !== "action_bar") {
        visibleDisplayWidgets.push(w);
      } else if (AUDITABLE_CONTROL_TYPES.has(w.componentType)) {
        visibleAuditableControls.push(w);
      }
    }
  }

  if (visibleAuditableControls.length === 0) {
    return {
      deadControlIds,
      prunedControlPayloads,
      effectiveTargetsByControl,
      prunedReasons,
    };
  }

  // Snapshot function across ALL visible display widgets for any candidate state
  const snapshotAllDisplay = (
    testState: Record<string, unknown>,
  ): Map<string, string> => {
    const liveData = computeLiveWidgetDataWithMeta(
      computeProfile,
      testState,
      baseWidgetData,
      computeScript,
    ).data;
    const snapMap = new Map<string, string>();
    for (const dw of visibleDisplayWidgets) {
      const raw = liveData[dw.id] ?? {};
      const { data, meta } = resolveReactiveWidgetData(
        dw,
        raw,
        testState,
        allWidgets,
        liveData,
        computeHandledKeysByWidget[dw.id],
      );
      snapMap.set(dw.id, buildRenderedWidgetSnapshot(dw, data, meta, testState));
    }
    return snapMap;
  };

  // Build 1 alternate ambient state (perturbing another control) to avoid false positives on
  // conditional secondary switches that only activate under a sibling toggle's non-default state
  const buildAlternateBaseState = (
    excludeCtrlId: string,
  ): Record<string, unknown> | null => {
    for (const other of visibleAuditableControls) {
      if (other.id === excludeCtrlId) continue;
      const p = baseWidgetData[other.id];
      if (!p) continue;
      if (other.componentType === "segmented_toggle" && Array.isArray(p.options)) {
        const wks = resolveWidgetWriteKeys(other, p, "strategy");
        const cur = String(initialState[wks[0]] ?? "");
        const alt = asRecordArray(p.options).find(
          (o) => String(o.value ?? o.id ?? "") !== cur,
        );
        if (alt) return setStateKeys(initialState, wks, String(alt.value ?? alt.id ?? ""));
      } else if (other.componentType === "tab_switcher" && Array.isArray(p.tabs)) {
        const wks = resolveWidgetWriteKeys(other, p, "activeDay");
        const cur = String(initialState[wks[0]] ?? "");
        const alt = asRecordArray(p.tabs).find(
          (t) => String(t.id ?? t.value ?? "") !== cur,
        );
        if (alt) return setStateKeys(initialState, wks, String(alt.id ?? alt.value ?? ""));
      } else if (other.componentType === "filter_bar" && Array.isArray(p.facets)) {
        const f0 = asRecordArray(p.facets)[0];
        if (f0 && Array.isArray(f0.options)) {
          const fk = String(f0.key ?? f0.stateKey ?? other.writesState[0] ?? "").trim();
          const cur = String(initialState[fk] ?? "");
          const alt = asRecordArray(f0.options).find(
            (o) => String(o.value ?? "") !== cur,
          );
          if (fk && alt) return setStateKeys(initialState, [fk], String(alt.value ?? ""));
        }
      }
    }
    return null;
  };

  /**
   * Probes an option list on a base state and returns:
   * - changedDisplayIds: display widgets whose visible output differs across options
   * - combinedSnaps: combined serialized snapshot per option index
   */
  const probeDiscreteOptions = (
    baseState: Record<string, unknown>,
    writeKeys: string[],
    values: string[],
  ): { changedDisplayIds: Set<string>; combinedSnaps: string[] } => {
    const snapsPerOption = values.map((v) =>
      snapshotAllDisplay(setStateKeys(baseState, writeKeys, v)),
    );
    const changedDisplayIds = new Set<string>();
    for (const dw of visibleDisplayWidgets) {
      const first = snapsPerOption[0]?.get(dw.id);
      if (snapsPerOption.some((m) => m.get(dw.id) !== first)) {
        changedDisplayIds.add(dw.id);
      }
    }
    const combinedSnaps = snapsPerOption.map((m) =>
      visibleDisplayWidgets.map((dw) => m.get(dw.id) ?? "").join("\u0000"),
    );
    return { changedDisplayIds, combinedSnaps };
  };

  const orderTargets = (ids: Set<string>): string[] =>
    Array.from(ids)
      .filter((id) => widgetMap.get(id)?.componentType !== "header_summary")
      .sort((a, b) => (visibleOrderById.get(a) ?? 999) - (visibleOrderById.get(b) ?? 999));

  for (const ctrl of visibleAuditableControls) {
    const payload = baseWidgetData[ctrl.id] ?? {};
    const allWriteKeys = extractControlWriteKeys(ctrl, payload);

    // Never prune controls that drive an active Route B custom HTML/JS slot
    if (isReferencedInCode(activeCustomSlotCode, allWriteKeys)) {
      continue;
    }

    // 1. segmented_toggle
    if (ctrl.componentType === "segmented_toggle") {
      const rawOptions = asRecordArray(payload.options);
      if (rawOptions.length < 2) {
        deadControlIds.add(ctrl.id);
        prunedReasons.push({ widgetId: ctrl.id, reason: "segmented_toggle 选项少于 2 个" });
        continue;
      }
      const writeKeys = resolveWidgetWriteKeys(ctrl, payload, "strategy");
      const parsedOpts = rawOptions.map((o, idx) => ({
        raw: o,
        value: String(o.value ?? o.id ?? `opt_${idx}`),
        label: String(o.label ?? o.value ?? `选项 ${idx + 1}`),
      }));

      let probe = probeDiscreteOptions(
        initialState,
        writeKeys,
        parsedOpts.map((o) => o.value),
      );
      if (probe.changedDisplayIds.size === 0) {
        const altBase = buildAlternateBaseState(ctrl.id);
        if (altBase) {
          probe = probeDiscreteOptions(
            altBase,
            writeKeys,
            parsedOpts.map((o) => o.value),
          );
        }
      }

      if (probe.changedDisplayIds.size === 0) {
        deadControlIds.add(ctrl.id);
        prunedReasons.push({
          widgetId: ctrl.id,
          reason: `切换全部 ${rawOptions.length} 个选项均未引起任何可见面板变化`,
        });
        continue;
      }

      // Prune individual dead options when >=3 options exist (e.g. "距离优先" with no distance data)
      if (parsedOpts.length >= 3) {
        const curInit = String(initialState[writeKeys[0]] ?? "");
        const overviewIdx = parsedOpts.findIndex((o) => isOverviewOption(o));
        const initIdx = parsedOpts.findIndex(
          (o) => o.value === curInit || o.label === curInit,
        );
        const baseIdx = overviewIdx >= 0 ? overviewIdx : initIdx >= 0 ? initIdx : 0;
        const baseSnap = probe.combinedSnaps[baseIdx];

        const keptRaw = parsedOpts
          .filter((o, idx) => {
            if (idx === baseIdx || isOverviewOption(o)) return true;
            if (probe.combinedSnaps[idx] !== baseSnap) return true;
            if (hasExplicitMapKeyForOption(visibleDisplayWidgets, baseWidgetData, o)) {
              return true;
            }
            return false;
          })
          .map((o) => o.raw);

        if (keptRaw.length < 2) {
          deadControlIds.add(ctrl.id);
          prunedReasons.push({ widgetId: ctrl.id, reason: "有效选项不足 2 个" });
          continue;
        }
        if (keptRaw.length < rawOptions.length) {
          prunedControlPayloads[ctrl.id] = { ...payload, options: keptRaw };
          prunedReasons.push({
            widgetId: ctrl.id,
            reason: `已剔除 ${rawOptions.length - keptRaw.length} 个无实际效果的选项`,
          });
        }
      }

      const targets = orderTargets(probe.changedDisplayIds);
      if (targets.length > 0) {
        effectiveTargetsByControl.set(ctrl.id, targets);
      }
      continue;
    }

    // 2. tab_switcher
    if (ctrl.componentType === "tab_switcher") {
      const rawTabs = asRecordArray(payload.tabs);
      if (rawTabs.length < 2) {
        deadControlIds.add(ctrl.id);
        prunedReasons.push({ widgetId: ctrl.id, reason: "tab_switcher 标签少于 2 个" });
        continue;
      }
      const writeKeys = resolveWidgetWriteKeys(ctrl, payload, "activeDay");
      const parsedTabs = rawTabs.map((t, idx) => ({
        raw: t,
        value: String(t.id ?? t.value ?? `tab_${idx}`),
        label: String(t.label ?? t.title ?? `标签 ${idx + 1}`),
      }));

      let probe = probeDiscreteOptions(
        initialState,
        writeKeys,
        parsedTabs.map((t) => t.value),
      );
      if (probe.changedDisplayIds.size === 0) {
        const altBase = buildAlternateBaseState(ctrl.id);
        if (altBase) {
          probe = probeDiscreteOptions(
            altBase,
            writeKeys,
            parsedTabs.map((t) => t.value),
          );
        }
      }

      if (probe.changedDisplayIds.size === 0) {
        deadControlIds.add(ctrl.id);
        prunedReasons.push({
          widgetId: ctrl.id,
          reason: `切换全部 ${rawTabs.length} 个标签均未引起任何可见面板变化`,
        });
        continue;
      }

      if (parsedTabs.length >= 3) {
        const curInit = String(initialState[writeKeys[0]] ?? "");
        const overviewIdx = parsedTabs.findIndex((t) => isOverviewOption(t));
        const initIdx = parsedTabs.findIndex(
          (t) => t.value === curInit || t.label === curInit,
        );
        const baseIdx = overviewIdx >= 0 ? overviewIdx : initIdx >= 0 ? initIdx : 0;
        const baseSnap = probe.combinedSnaps[baseIdx];

        const keptTabs = parsedTabs
          .filter((t, idx) => {
            if (idx === baseIdx || isOverviewOption(t)) return true;
            if (probe.combinedSnaps[idx] !== baseSnap) return true;
            if (hasExplicitMapKeyForOption(visibleDisplayWidgets, baseWidgetData, t)) {
              return true;
            }
            return false;
          })
          .map((t) => t.raw);

        if (keptTabs.length < 2) {
          deadControlIds.add(ctrl.id);
          prunedReasons.push({ widgetId: ctrl.id, reason: "有效标签不足 2 个" });
          continue;
        }
        if (keptTabs.length < rawTabs.length) {
          prunedControlPayloads[ctrl.id] = { ...payload, tabs: keptTabs };
          prunedReasons.push({
            widgetId: ctrl.id,
            reason: `已剔除 ${rawTabs.length - keptTabs.length} 个无实际效果的标签`,
          });
        }
      }

      const targets = orderTargets(probe.changedDisplayIds);
      if (targets.length > 0) {
        effectiveTargetsByControl.set(ctrl.id, targets);
      }
      continue;
    }

    // 3. filter_bar (audits EVERY facet independently + prunes dead options inside live facets)
    if (ctrl.componentType === "filter_bar") {
      const rawFacets = asRecordArray(payload.facets);
      if (rawFacets.length === 0) {
        deadControlIds.add(ctrl.id);
        prunedReasons.push({ widgetId: ctrl.id, reason: "filter_bar 无任何筛选维度" });
        continue;
      }
      const declaredFacetKeys = new Set(
        rawFacets.map((f, idx) =>
          String(f.key ?? f.stateKey ?? ctrl.writesState[idx] ?? `facet_${idx}`),
        ),
      );

      const keptFacets: Array<Record<string, unknown>> = [];
      const unionChangedDisplayIds = new Set<string>();
      let modified = false;

      rawFacets.forEach((f, idx) => {
        const key = String(
          f.key ?? f.stateKey ?? ctrl.writesState[idx] ?? `facet_${idx}`,
        );
        const declaredWrite = ctrl.writesState[idx]?.trim() || "";
        const writeKeys =
          declaredWrite &&
          (declaredWrite === key || !declaredFacetKeys.has(declaredWrite))
            ? Array.from(new Set([key, declaredWrite]))
            : [key];
        const rawOptions = asRecordArray(f.options);
        if (rawOptions.length < 2) {
          modified = true;
          return;
        }
        const parsedOpts = rawOptions.map((o, oIdx) => ({
          raw: o,
          value: String(o.value ?? `opt_${oIdx}`),
          label: String(o.label ?? o.value ?? `选项 ${oIdx + 1}`),
        }));

        let probe = probeDiscreteOptions(
          initialState,
          writeKeys,
          parsedOpts.map((o) => o.value),
        );
        if (probe.changedDisplayIds.size === 0) {
          const altBase = buildAlternateBaseState(ctrl.id);
          if (altBase) {
            probe = probeDiscreteOptions(
              altBase,
              writeKeys,
              parsedOpts.map((o) => o.value),
            );
          }
        }

        if (probe.changedDisplayIds.size === 0) {
          modified = true;
          prunedReasons.push({
            widgetId: ctrl.id,
            reason: `已剔除无效果筛选维度「${String(f.label ?? key)}」`,
          });
          return;
        }

        let finalOptions = rawOptions;
        if (parsedOpts.length >= 3) {
          const curInit = String(initialState[writeKeys[0]] ?? "");
          const overviewIdx = parsedOpts.findIndex((o) => isOverviewOption(o));
          const initIdx = parsedOpts.findIndex(
            (o) => o.value === curInit || o.label === curInit,
          );
          const baseIdx = overviewIdx >= 0 ? overviewIdx : initIdx >= 0 ? initIdx : 0;
          const baseSnap = probe.combinedSnaps[baseIdx];

          const keptRaw = parsedOpts
            .filter((o, oIdx) => {
              if (oIdx === baseIdx || isOverviewOption(o)) return true;
              if (probe.combinedSnaps[oIdx] !== baseSnap) return true;
              if (hasExplicitMapKeyForOption(visibleDisplayWidgets, baseWidgetData, o)) {
                return true;
              }
              return false;
            })
            .map((o) => o.raw);

          if (keptRaw.length < 2) {
            modified = true;
            return;
          }
          if (keptRaw.length < rawOptions.length) {
            finalOptions = keptRaw;
            modified = true;
          }
        }

        for (const id of probe.changedDisplayIds) unionChangedDisplayIds.add(id);
        keptFacets.push(
          finalOptions === rawOptions ? f : { ...f, options: finalOptions },
        );
      });

      if (keptFacets.length === 0) {
        deadControlIds.add(ctrl.id);
        prunedReasons.push({
          widgetId: ctrl.id,
          reason: "filter_bar 所有筛选维度均无实际联动效果",
        });
        continue;
      }

      if (modified) {
        prunedControlPayloads[ctrl.id] = { ...payload, facets: keptFacets };
      }

      const targets = orderTargets(unionChangedDisplayIds);
      if (targets.length > 0) {
        effectiveTargetsByControl.set(ctrl.id, targets);
      }
      continue;
    }

    // 4. date_time_picker
    if (ctrl.componentType === "date_time_picker") {
      const writeKeys = resolveWidgetWriteKeys(ctrl, payload, "selectedDate");
      const quickPresets = asRecordArray(payload.quickPresets).map((p) =>
        String(p.value ?? p.label ?? ""),
      );
      const timeStateKey =
        typeof payload.timeStateKey === "string" && payload.timeStateKey.trim()
          ? payload.timeStateKey.trim()
          : `${writeKeys[0]}Time`;
      const timeSlots = Array.isArray(payload.timeSlots)
        ? payload.timeSlots.map((s) => String(s ?? "").trim()).filter(Boolean)
        : [];

      const curDate = String(initialState[writeKeys[0]] ?? quickPresets[0] ?? "2027-01-01");
      const dateCandidates = Array.from(
        new Set([
          curDate,
          ...quickPresets,
          curDate === "2027-01-01" ? "2027-01-02" : "2027-01-01",
        ].filter(Boolean)),
      );
      const dateProbe = probeDiscreteOptions(initialState, writeKeys, dateCandidates);
      const changed = new Set(dateProbe.changedDisplayIds);

      if (timeSlots.length >= 2) {
        const slotProbe = probeDiscreteOptions(initialState, [timeStateKey], timeSlots);
        for (const id of slotProbe.changedDisplayIds) changed.add(id);
      }

      if (changed.size === 0) {
        deadControlIds.add(ctrl.id);
        prunedReasons.push({
          widgetId: ctrl.id,
          reason: "date_time_picker 切换日期/时段未引起任何可见面板变化",
        });
        continue;
      }

      const targets = orderTargets(changed);
      if (targets.length > 0) {
        effectiveTargetsByControl.set(ctrl.id, targets);
      }
      continue;
    }

    // 5. parameter_slider (audits each slider independently)
    if (ctrl.componentType === "parameter_slider") {
      const rawSliders = asRecordArray(payload.sliders);
      const isSingleFlat =
        rawSliders.length === 0 &&
        (typeof payload.key === "string" || typeof payload.stateKey === "string");
      const sliderList = isSingleFlat ? [payload] : rawSliders;

      if (sliderList.length === 0) {
        deadControlIds.add(ctrl.id);
        continue;
      }

      const keptSliders: Array<Record<string, unknown>> = [];
      const unionChanged = new Set<string>();

      for (let idx = 0; idx < sliderList.length; idx += 1) {
        const s = sliderList[idx];
        const sKey = String(s.key ?? s.stateKey ?? `slider_${idx}`);
        const min = asFiniteNum(s.min, 0);
        const max = asFiniteNum(s.max, min + 100);
        const cur = asFiniteNum(initialState[sKey], min);
        const mid = Math.round(((min + max) / 2) * 100) / 100;
        const testVals = Array.from(new Set([cur, min, mid, max]));
        const snaps = testVals.map((v) =>
          snapshotAllDisplay(setStateKeys(initialState, [sKey], v)),
        );
        const sliderChanged = new Set<string>();
        for (const dw of visibleDisplayWidgets) {
          const first = snaps[0]?.get(dw.id);
          if (snaps.some((m) => m.get(dw.id) !== first)) {
            sliderChanged.add(dw.id);
          }
        }
        if (sliderChanged.size > 0) {
          keptSliders.push(s);
          for (const id of sliderChanged) unionChanged.add(id);
        } else {
          prunedReasons.push({
            widgetId: ctrl.id,
            reason: `已剔除无联动滑块「${String(s.label ?? sKey)}」`,
          });
        }
      }

      if (keptSliders.length === 0) {
        deadControlIds.add(ctrl.id);
        continue;
      }
      if (!isSingleFlat && keptSliders.length < rawSliders.length) {
        prunedControlPayloads[ctrl.id] = { ...payload, sliders: keptSliders };
      }
      const targets = orderTargets(unionChanged);
      if (targets.length > 0) {
        effectiveTargetsByControl.set(ctrl.id, targets);
      }
      continue;
    }

    // 6. stepper_toggle_group (audits each stepper & boolean switch independently)
    if (ctrl.componentType === "stepper_toggle_group") {
      const rawSteppers = asRecordArray(payload.steppers);
      const isSingleFlatStepper =
        rawSteppers.length === 0 &&
        typeof payload.key === "string" &&
        (payload.min !== undefined || payload.max !== undefined);
      const stepperList = isSingleFlatStepper ? [payload] : rawSteppers;
      const rawToggles = asRecordArray(payload.toggles);

      const keptSteppers: Array<Record<string, unknown>> = [];
      const keptToggles: Array<Record<string, unknown>> = [];
      const unionChanged = new Set<string>();

      for (let idx = 0; idx < stepperList.length; idx += 1) {
        const s = stepperList[idx];
        const sKey = String(s.key ?? s.stateKey ?? `stepper_${idx}`);
        const min = asFiniteNum(s.min, 0);
        const max = asFiniteNum(s.max, min + 20);
        const step = Math.max(1, asFiniteNum(s.step, 1));
        const cur = asFiniteNum(initialState[sKey], min);
        const nextUp = Math.min(max, cur + step);
        const nextDown = Math.max(min, cur - step);
        const testVals = Array.from(new Set([cur, nextUp, nextDown, max]));
        const snaps = testVals.map((v) =>
          snapshotAllDisplay(setStateKeys(initialState, [sKey], v)),
        );
        const changed = new Set<string>();
        for (const dw of visibleDisplayWidgets) {
          const first = snaps[0]?.get(dw.id);
          if (snaps.some((m) => m.get(dw.id) !== first)) changed.add(dw.id);
        }
        if (changed.size > 0) {
          keptSteppers.push(s);
          for (const id of changed) unionChanged.add(id);
        } else {
          prunedReasons.push({
            widgetId: ctrl.id,
            reason: `已剔除无联动步进器「${String(s.label ?? sKey)}」`,
          });
        }
      }

      for (let idx = 0; idx < rawToggles.length; idx += 1) {
        const t = rawToggles[idx];
        const tKey = String(t.key ?? t.stateKey ?? `toggle_${idx}`);
        const snaps = [false, true].map((v) =>
          snapshotAllDisplay(setStateKeys(initialState, [tKey], v)),
        );
        const changed = new Set<string>();
        for (const dw of visibleDisplayWidgets) {
          if (snaps[0]?.get(dw.id) !== snaps[1]?.get(dw.id)) changed.add(dw.id);
        }
        if (changed.size > 0) {
          keptToggles.push(t);
          for (const id of changed) unionChanged.add(id);
        } else {
          prunedReasons.push({
            widgetId: ctrl.id,
            reason: `已剔除无联动开关「${String(t.label ?? tKey)}」`,
          });
        }
      }

      if (keptSteppers.length === 0 && keptToggles.length === 0) {
        deadControlIds.add(ctrl.id);
        continue;
      }
      if (
        !isSingleFlatStepper &&
        (keptSteppers.length < rawSteppers.length ||
          keptToggles.length < rawToggles.length)
      ) {
        prunedControlPayloads[ctrl.id] = {
          ...payload,
          steppers: keptSteppers,
          toggles: keptToggles,
        };
      }
      const targets = orderTargets(unionChanged);
      if (targets.length > 0) {
        effectiveTargetsByControl.set(ctrl.id, targets);
      }
    }
  }

  return {
    deadControlIds,
    prunedControlPayloads,
    effectiveTargetsByControl,
    prunedReasons,
  };
}
