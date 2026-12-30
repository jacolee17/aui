import type { WidgetType } from "@/lib/catalog/components";
import type { PriorityTier, WidgetPriorityMeta } from "@/lib/pipeline/priority-engine";
import type { LayoutPlanResult, LayoutSlot } from "@/lib/schemas/layout";
import type { WidgetSpec } from "@/lib/schemas/widgets";

export type LayoutSection = LayoutPlanResult["sections"][number];

export interface StandaloneSectionBlock {
  kind: "section";
  id: string;
  title: string;
  role: LayoutSection["role"];
  slots: LayoutSlot[];
}

export interface LinkedGroupBlock {
  kind: "linked_group";
  id: string;
  controls: WidgetSpec[];
  slots: LayoutSlot[];
  highestTier: PriorityTier;
}

export type ColocatedRenderBlock = StandaloneSectionBlock | LinkedGroupBlock;

export interface ColocatedLayoutResult {
  blocks: ColocatedRenderBlock[];
  dockedControlsByTarget: Map<string, WidgetSpec[]>;
  /** Full resolved visible target display widget IDs per control (including computeScript & payload fallback) */
  resolvedTargetsByControl: Map<string, string[]>;
}

const SINGLE_CARD_DOCKABLE_CONTROL_TYPES = new Set<WidgetType>([
  "segmented_toggle",
  "tab_switcher",
  "filter_bar",
  "date_time_picker",
]);

const GROUPABLE_CONTROL_TYPES = new Set<WidgetType>([
  "segmented_toggle",
  "tab_switcher",
  "filter_bar",
  "date_time_picker",
  "parameter_slider",
  "stepper_toggle_group",
]);

const NON_DOCKABLE_DISPLAY_TARGETS = new Set<WidgetType>([
  "header_summary",
  "alert_callout",
  "action_bar",
]);

const TIER_ORDER: Record<PriorityTier, number> = {
  P1: 0,
  P2: 1,
  P3: 2,
};

function asRecordArray(val: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(val)) return [];
  return val.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item),
  );
}

/**
 * Extracts all state keys written by a control widget (combining `writesState`,
 * payload `stateKey`, `facets[].key`, `sliders[].key`, `steppers[].key`, `toggles[].key`).
 */
export function extractControlWriteKeys(
  widget: WidgetSpec,
  payload?: Record<string, unknown>,
): string[] {
  const keys = new Set<string>();
  for (const wk of widget.writesState) {
    if (wk.trim()) keys.add(wk.trim());
  }
  if (payload) {
    if (typeof payload.stateKey === "string" && payload.stateKey.trim()) {
      keys.add(payload.stateKey.trim());
    }
    if (Array.isArray(payload.facets)) {
      for (const f of asRecordArray(payload.facets)) {
        if (typeof f.key === "string" && f.key.trim()) keys.add(f.key.trim());
      }
    }
    if (Array.isArray(payload.sliders)) {
      for (const s of asRecordArray(payload.sliders)) {
        if (typeof s.key === "string" && s.key.trim()) keys.add(s.key.trim());
      }
    }
    if (Array.isArray(payload.steppers)) {
      for (const s of asRecordArray(payload.steppers)) {
        if (typeof s.key === "string" && s.key.trim()) keys.add(s.key.trim());
      }
    }
    if (Array.isArray(payload.toggles)) {
      for (const t of asRecordArray(payload.toggles)) {
        if (typeof t.key === "string" && t.key.trim()) keys.add(t.key.trim());
      }
    }
  }
  return Array.from(keys);
}

/**
 * Reflows a list of 12-column slots so removing or migrating sibling widgets
 * never leaves a stranded narrow card (e.g., lone 6-col card) with an awkward gap.
 */
export function reflowSlotsToFullRows(
  slots: LayoutSlot[],
  isSingleColumn: boolean,
): LayoutSlot[] {
  if (slots.length === 0) return [];
  if (isSingleColumn) {
    return slots.map((s) => ({ ...s, colSpan: 12 }));
  }

  const rows: LayoutSlot[][] = [];
  let cur: LayoutSlot[] = [];
  let used = 0;

  for (const slot of slots) {
    const span = Math.min(12, Math.max(1, slot.colSpan));
    if (cur.length > 0 && used + span > 12) {
      rows.push(cur);
      cur = [];
      used = 0;
    }
    cur.push({ ...slot, colSpan: span });
    used += span;
    if (used >= 12) {
      rows.push(cur);
      cur = [];
      used = 0;
    }
  }
  if (cur.length > 0) rows.push(cur);

  return rows.flatMap((row) => {
    if (row.length === 1) {
      return [{ ...row[0], colSpan: 12 }];
    }
    const sum = row.reduce((acc, s) => acc + s.colSpan, 0);
    if (sum >= 12) return row;
    const extra = 12 - sum;
    return row.map((s, idx) =>
      idx === row.length - 1 ? { ...s, colSpan: s.colSpan + extra } : s,
    );
  });
}

/**
 * Co-locates interactive toggles/controls with the exact information panels they drive:
 *
 * - **Stage 1 (1-to-1 Card Docking)**: Any toggle/tab/filter/date control that exclusively
 *   drives ONE visible dockable display card (regardless of P1/P2 or prior multi-column row)
 *   is docked directly inside that target card's header or top control strip.
 * - **Stage 2 (Multi-Panel Linked Module Grouping)**: Remaining controls that drive ≥2 visible
 *   display panels (or 1-target sliders/steppers/alerts) are clustered with their driven panels
 *   via bipartite connected components into cohesive Linked Module Containers, placing the
 *   control bar directly above the exact panels it updates inside one unified frame.
 */
export function buildColocatedLayoutBlocks(params: {
  visibleSections: LayoutSection[];
  widgetMap: ReadonlyMap<string, WidgetSpec>;
  priorityMap: Record<string, WidgetPriorityMeta>;
  baseWidgetData: Record<string, Record<string, unknown>>;
  computeHandledKeysByWidget?: Record<string, ReadonlySet<string>>;
  /** Optional control IDs proven to have zero visible runtime effect -> excluded cleanly */
  deadControlIds?: ReadonlySet<string>;
  /** Optional runtime-verified target display widget IDs per live control */
  effectiveTargetsByControl?: ReadonlyMap<string, string[]>;
  isSingleColumn: boolean;
}): ColocatedLayoutResult {
  const {
    visibleSections,
    widgetMap,
    priorityMap,
    baseWidgetData,
    computeHandledKeysByWidget = {},
    deadControlIds,
    effectiveTargetsByControl,
    isSingleColumn,
  } = params;

  // Flatten visible slots with stable reading-order index (skipping proven dead controls)
  const visibleOrderById = new Map<string, number>();
  const slotById = new Map<string, LayoutSlot>();
  const visibleDisplayIds: string[] = [];
  const visibleControlIds: string[] = [];

  let orderCounter = 0;
  for (const sec of visibleSections) {
    for (const slot of sec.slots) {
      if (deadControlIds?.has(slot.widgetId)) continue;
      const w = widgetMap.get(slot.widgetId);
      if (!w || visibleOrderById.has(w.id)) continue;
      visibleOrderById.set(w.id, orderCounter++);
      slotById.set(w.id, slot);
      if (
        w.interactionRole === "display" &&
        w.componentType !== "header_summary" &&
        w.componentType !== "action_bar"
      ) {
        visibleDisplayIds.push(w.id);
      } else if (GROUPABLE_CONTROL_TYPES.has(w.componentType)) {
        visibleControlIds.push(w.id);
      }
    }
  }

  const visibleIdSet = new Set(visibleOrderById.keys());
  const visibleDisplaySet = new Set(visibleDisplayIds);

  // Resolve full driven target display widget IDs for every visible control
  // Prefer runtime-verified `effectiveTargetsByControl` when provided so toggles only co-locate
  // with the panels they ACTUALLY update (falling back to static metadata when omitted).
  const resolvedTargetsByControl = new Map<string, string[]>();
  for (const ctrlId of visibleControlIds) {
    const ctrl = widgetMap.get(ctrlId);
    if (!ctrl) continue;

    const verifiedTargets = effectiveTargetsByControl?.get(ctrlId);
    if (verifiedTargets && verifiedTargets.length > 0) {
      const filtered = verifiedTargets
        .filter((tid) => visibleDisplaySet.has(tid))
        .sort(
          (a, b) =>
            (visibleOrderById.get(a) ?? 999) - (visibleOrderById.get(b) ?? 999),
        );
      if (filtered.length > 0) {
        resolvedTargetsByControl.set(ctrlId, filtered);
        continue;
      }
    }

    const writeKeys = extractControlWriteKeys(ctrl, baseWidgetData[ctrlId]);
    const writeKeySet = new Set(writeKeys);
    const targetSet = new Set<string>();

    // 1. Declared priorityMap drivesWidgetIds
    for (const tid of priorityMap[ctrlId]?.drivesWidgetIds ?? []) {
      if (visibleDisplaySet.has(tid)) targetSet.add(tid);
    }

    // 2. Direct stateKey / readsState / computeScript dependency scan
    if (writeKeySet.size > 0) {
      for (const dispId of visibleDisplayIds) {
        const disp = widgetMap.get(dispId);
        if (!disp) continue;
        const dispPayload = baseWidgetData[dispId];
        const dispStateKey =
          typeof dispPayload?.stateKey === "string"
            ? dispPayload.stateKey.trim()
            : "";
        const readsOverlap =
          disp.readsState.some((rk) => writeKeySet.has(rk)) ||
          (dispStateKey.length > 0 && writeKeySet.has(dispStateKey));
        const computeHandled = computeHandledKeysByWidget[dispId];
        const computeOverlap = Boolean(
          computeHandled && writeKeys.some((wk) => computeHandled.has(wk)),
        );
        if (readsOverlap || computeOverlap) {
          targetSet.add(dispId);
        }
      }
    }

    const orderedTargets = Array.from(targetSet).sort(
      (a, b) => (visibleOrderById.get(a) ?? 999) - (visibleOrderById.get(b) ?? 999),
    );
    if (orderedTargets.length > 0) {
      resolvedTargetsByControl.set(ctrlId, orderedTargets);
    }
  }

  // Stage 1: Exact 1-to-1 Card Docking (toggle/tab/filter/date driving EXACTLY ONE dockable display card)
  const dockedControlsByTarget = new Map<string, WidgetSpec[]>();
  const dockedControlIds = new Set<string>();

  for (const ctrlId of visibleControlIds) {
    const ctrl = widgetMap.get(ctrlId);
    if (!ctrl || !SINGLE_CARD_DOCKABLE_CONTROL_TYPES.has(ctrl.componentType)) {
      continue;
    }
    const targets = resolvedTargetsByControl.get(ctrlId) ?? [];
    if (targets.length !== 1) continue;
    const targetId = targets[0];
    const targetWidget = widgetMap.get(targetId);
    if (
      !targetWidget ||
      !visibleIdSet.has(targetId) ||
      NON_DOCKABLE_DISPLAY_TARGETS.has(targetWidget.componentType)
    ) {
      continue;
    }
    const list = dockedControlsByTarget.get(targetId) ?? [];
    list.push(ctrl);
    dockedControlsByTarget.set(targetId, list);
    dockedControlIds.add(ctrlId);
  }

  // Stage 2: Multi-Panel Linked Module Grouping via bipartite connected components
  const remainingGroupControls = visibleControlIds.filter(
    (id) =>
      !dockedControlIds.has(id) &&
      (resolvedTargetsByControl.get(id)?.length ?? 0) > 0,
  );

  // Build adjacency between remaining group controls and their target display panels
  const adj = new Map<string, Set<string>>();
  const linkEdge = (a: string, b: string) => {
    let sa = adj.get(a);
    if (!sa) {
      sa = new Set();
      adj.set(a, sa);
    }
    sa.add(b);
    let sb = adj.get(b);
    if (!sb) {
      sb = new Set();
      adj.set(b, sb);
    }
    sb.add(a);
  };

  const groupControlSet = new Set(remainingGroupControls);
  for (const ctrlId of remainingGroupControls) {
    for (const targetId of resolvedTargetsByControl.get(ctrlId) ?? []) {
      if (visibleDisplaySet.has(targetId)) {
        linkEdge(ctrlId, targetId);
      }
    }
  }

  const visited = new Set<string>();
  const rawGroups: Array<{
    id: string;
    controls: WidgetSpec[];
    targetIds: string[];
    highestTier: PriorityTier;
    earliestOrder: number;
  }> = [];

  for (const startCtrlId of remainingGroupControls) {
    if (visited.has(startCtrlId)) continue;
    const queue = [startCtrlId];
    visited.add(startCtrlId);
    const compCtrlIds: string[] = [];
    const compTargetIds: string[] = [];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (groupControlSet.has(cur)) {
        compCtrlIds.push(cur);
      } else if (visibleDisplaySet.has(cur)) {
        compTargetIds.push(cur);
      }
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }

    if (compCtrlIds.length === 0 || compTargetIds.length === 0) continue;

    compCtrlIds.sort(
      (a, b) => (visibleOrderById.get(a) ?? 999) - (visibleOrderById.get(b) ?? 999),
    );
    compTargetIds.sort(
      (a, b) => (visibleOrderById.get(a) ?? 999) - (visibleOrderById.get(b) ?? 999),
    );

    const allMemberIds = [...compCtrlIds, ...compTargetIds];
    let bestTierOrder = 2;
    let earliestOrder = Number.MAX_SAFE_INTEGER;
    for (const mid of allMemberIds) {
      const t = priorityMap[mid]?.tier ?? "P2";
      if (TIER_ORDER[t] < bestTierOrder) bestTierOrder = TIER_ORDER[t];
      const ord = visibleOrderById.get(mid) ?? 999;
      if (ord < earliestOrder) earliestOrder = ord;
    }

    const controls = compCtrlIds
      .map((id) => widgetMap.get(id))
      .filter((w): w is WidgetSpec => Boolean(w));

    rawGroups.push({
      id: `grp_${compCtrlIds[0]}`,
      controls,
      targetIds: compTargetIds,
      highestTier:
        bestTierOrder === 0 ? "P1" : bestTierOrder === 1 ? "P2" : "P3",
      earliestOrder,
    });
  }

  // Sort linked groups strictly by priority tier (P1 groups before P2 groups), then earliest reading order
  rawGroups.sort(
    (a, b) =>
      TIER_ORDER[a.highestTier] - TIER_ORDER[b.highestTier] ||
      a.earliestOrder - b.earliestOrder,
  );

  const memberToGroup = new Map<string, (typeof rawGroups)[number]>();
  for (const grp of rawGroups) {
    for (const ctrl of grp.controls) memberToGroup.set(ctrl.id, grp);
    for (const tid of grp.targetIds) memberToGroup.set(tid, grp);
  }

  // Stage 3: Emit ordered blocks preserving header first, then linked modules & remaining standalone cards
  const blocks: ColocatedRenderBlock[] = [];
  const emittedGroupIds = new Set<string>();

  const emitGroupBlock = (grp: (typeof rawGroups)[number]) => {
    if (emittedGroupIds.has(grp.id)) return;
    emittedGroupIds.add(grp.id);
    const rawTargetSlots = grp.targetIds
      .map((tid) => slotById.get(tid))
      .filter((s): s is LayoutSlot => Boolean(s));
    blocks.push({
      kind: "linked_group",
      id: grp.id,
      controls: grp.controls,
      slots: reflowSlotsToFullRows(rawTargetSlots, isSingleColumn),
      highestTier: grp.highestTier,
    });
  };

  for (const sec of visibleSections) {
    let bufferedSlots: LayoutSlot[] = [];
    const flushStandalone = (suffix: string) => {
      if (bufferedSlots.length === 0) return;
      blocks.push({
        kind: "section",
        id: `${sec.id}${suffix}`,
        title: sec.title,
        role: sec.role,
        slots: reflowSlotsToFullRows(bufferedSlots, isSingleColumn),
      });
      bufferedSlots = [];
    };

    let flushIdx = 0;
    for (const slot of sec.slots) {
      if (deadControlIds?.has(slot.widgetId) || dockedControlIds.has(slot.widgetId)) {
        continue;
      }
      const grp = memberToGroup.get(slot.widgetId);
      if (grp) {
        if (!emittedGroupIds.has(grp.id)) {
          flushStandalone(flushIdx > 0 ? `_${flushIdx}` : "");
          flushIdx += 1;
          // Emit any higher-priority group that hasn't been emitted yet before emitting a lower-priority group
          for (const candidate of rawGroups) {
            if (
              !emittedGroupIds.has(candidate.id) &&
              TIER_ORDER[candidate.highestTier] < TIER_ORDER[grp.highestTier]
            ) {
              emitGroupBlock(candidate);
            }
          }
          emitGroupBlock(grp);
        }
        continue;
      }
      bufferedSlots.push(slot);
    }
    flushStandalone(flushIdx > 0 ? `_${flushIdx}` : "");
  }

  // Defensive fallback: emit any unemitted group
  for (const grp of rawGroups) {
    emitGroupBlock(grp);
  }

  return {
    blocks,
    dockedControlsByTarget,
    resolvedTargetsByControl,
  };
}
