import type { WidgetSpec } from "@/lib/schemas/widgets";

export interface DynamicComputeHelpers {
  num: (value: unknown, fallback?: number) => number;
  str: (value: unknown, fallback?: string) => string;
  bool: (value: unknown, fallback?: boolean) => boolean;
  clamp: (value: number, min: number, max: number) => number;
  round: (value: number, decimals?: number) => number;
  fmt: (value: number, decimals?: number) => string;
  fmtYuan: (value: number) => string;
  fmtWan: (value: number) => string;
  pct: (part: number, total: number, decimals?: number) => number;
}

export interface DynamicComputeExecutionResult {
  ok: boolean;
  data: Record<string, Record<string, unknown>>;
  patchedWidgets: string[];
  error?: string;
}

export interface DynamicComputeVerificationResult {
  valid: boolean;
  reactiveVerified: boolean;
  patchedWidgets: string[];
  testedStateKeys: string[];
  error?: string;
}

const MAX_SCRIPT_LENGTH = 6000;

const SHADOWED_PARAMS = [
  "window",
  "document",
  "globalThis",
  "self",
  "global",
  "process",
  "require",
  "Function",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "localStorage",
  "sessionStorage",
  "navigator",
  "location",
  "alert",
  "prompt",
  "confirm",
  "setTimeout",
  "setInterval",
  "Proxy",
  "Reflect",
] as const;

export const COMPUTE_HELPERS: DynamicComputeHelpers = Object.freeze({
  num(value: unknown, fallback = 0): number {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : fallback;
  },
  str(value: unknown, fallback = ""): string {
    return typeof value === "string" && value.length > 0 ? value : fallback;
  },
  bool(value: unknown, fallback = false): boolean {
    if (typeof value === "boolean") return value;
    if (value === "true") return true;
    if (value === "false") return false;
    return fallback;
  },
  clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  },
  round(value: number, decimals = 0): number {
    if (!Number.isFinite(value)) return 0;
    const factor = 10 ** Math.max(0, Math.min(6, Math.trunc(decimals)));
    return Math.round(value * factor) / factor;
  },
  fmt(value: number, decimals = 0): string {
    if (!Number.isFinite(value)) return "0";
    const d = Math.max(0, Math.min(4, Math.trunc(decimals)));
    return COMPUTE_HELPERS.round(value, d).toLocaleString("zh-CN", {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    });
  },
  fmtYuan(value: number): string {
    if (!Number.isFinite(value)) return "¥0";
    return `¥${Math.round(value).toLocaleString("zh-CN")}`;
  },
  fmtWan(value: number): string {
    if (!Number.isFinite(value)) return "0.00 万";
    return `${(value / 10000).toFixed(2)} 万`;
  },
  pct(part: number, total: number, decimals = 1): number {
    if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
    return COMPUTE_HELPERS.round((part / total) * 100, decimals);
  },
});

/**
 * Lexical single-pass stripper that removes comments and static string contents while
 * PRESERVING executable `${...}` expressions inside template literals (and never letting
 * `"//"` inside a string swallow code later on the same line).
 */
function stripStringsAndComments(code: string): string {
  let out = "";
  let i = 0;
  const n = code.length;

  const scanCodeUntil = (stopAtClosingBrace: boolean): void => {
    let braceDepth = 0;
    while (i < n) {
      const ch = code[i];
      const next = code[i + 1];

      // Line comment
      if (ch === "/" && next === "/") {
        i += 2;
        while (i < n && code[i] !== "\n") i += 1;
        out += " ";
        continue;
      }

      // Block comment
      if (ch === "/" && next === "*") {
        i += 2;
        while (i < n && !(code[i] === "*" && code[i + 1] === "/")) i += 1;
        i += 2;
        out += " ";
        continue;
      }

      // Single or double quoted string
      if (ch === "'" || ch === '"') {
        const q = ch;
        i += 1;
        while (i < n) {
          if (code[i] === "\\" && i + 1 < n) {
            i += 2;
            continue;
          }
          if (code[i] === q) {
            i += 1;
            break;
          }
          i += 1;
        }
        out += q === "'" ? "''" : '""';
        continue;
      }

      // Template literal: strip static text, keep `${ ... }` executable expressions
      if (ch === "`") {
        i += 1;
        out += " ";
        while (i < n) {
          if (code[i] === "\\" && i + 1 < n) {
            i += 2;
            continue;
          }
          if (code[i] === "`") {
            i += 1;
            break;
          }
          if (code[i] === "$" && code[i + 1] === "{") {
            i += 2;
            out += " (";
            scanCodeUntil(true);
            out += ") ";
            continue;
          }
          i += 1;
        }
        out += " ";
        continue;
      }

      if (stopAtClosingBrace) {
        if (ch === "{") {
          braceDepth += 1;
        } else if (ch === "}") {
          if (braceDepth === 0) {
            i += 1;
            return;
          }
          braceDepth -= 1;
        }
      }

      out += ch;
      i += 1;
    }
  };

  scanCodeUntil(false);
  return out;
}

const HARD_FORBIDDEN_IDENTIFIERS = [
  "window",
  "document",
  "globalThis",
  "self",
  "global",
  "process",
  "require",
  "import",
  "eval",
  "Function",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "navigator",
  "setTimeout",
  "setInterval",
  "Proxy",
  "Reflect",
  "__proto__",
  "constructor",
  "prototype",
  "this",
] as const;

/**
 * Browser globals whose names commonly appear as benign JSON schema keys
 * (e.g. `timeline_schedule` item `{ location: "厦鼓码头" }` or `item.location`).
 * Blocked when referenced as bare globals/calls, allowed ONLY as object literal keys (`{ location: ... }`) or dot-properties (`item.location`).
 */
const DATA_COLLISION_GLOBALS = [
  "location",
  "alert",
  "prompt",
  "confirm",
] as const;

function hasBareGlobalReference(strippedCode: string, token: string): boolean {
  const regex = new RegExp(`\\b${token}\\b`, "g");
  let match: RegExpExecArray | null;
  while ((match = regex.exec(strippedCode)) !== null) {
    const start = match.index;
    const end = start + token.length;

    // Look backward for the previous non-whitespace char
    let prevIdx = start - 1;
    while (prevIdx >= 0 && /\s/.test(strippedCode[prevIdx])) prevIdx -= 1;
    const prevChar = prevIdx >= 0 ? strippedCode[prevIdx] : "";

    // Look forward for the next non-whitespace char
    let nextIdx = end;
    while (nextIdx < strippedCode.length && /\s/.test(strippedCode[nextIdx])) {
      nextIdx += 1;
    }
    const nextChar = nextIdx < strippedCode.length ? strippedCode[nextIdx] : "";

    // Safe case 1: property read/write on a non-global object (`stop.location`), since window/globalThis/self/this are hard-banned above
    if (prevChar === ".") {
      continue;
    }
    // Safe case 2: object literal key (`{ location: "..." }` or `, location: "..."`) — excludes ternary `? location : ...`
    if ((prevChar === "{" || prevChar === ",") && nextChar === ":") {
      continue;
    }
    // Otherwise it's a bare identifier / global call (e.g. `location = ...`, `alert(1)`, `const x = location`) -> BLOCK!
    return true;
  }
  return false;
}

export function validateComputeScriptSafety(
  script: string,
): { safe: boolean; reason?: string } {
  const trimmed = script.trim();
  if (!trimmed) {
    return { safe: false, reason: "computeScript 不能为空" };
  }
  if (trimmed.length > MAX_SCRIPT_LENGTH) {
    return {
      safe: false,
      reason: `computeScript 超过长度上限 (${MAX_SCRIPT_LENGTH} 字符)`,
    };
  }

  const stripped = stripStringsAndComments(trimmed);

  for (const token of HARD_FORBIDDEN_IDENTIFIERS) {
    const regex = new RegExp(`\\b${token}\\b`);
    if (regex.test(stripped)) {
      return {
        safe: false,
        reason: `computeScript 禁止引用受限标识符 "${token}"（仅允许纯数学与 JSON 计算）`,
      };
    }
  }

  for (const token of DATA_COLLISION_GLOBALS) {
    if (hasBareGlobalReference(stripped, token)) {
      return {
        safe: false,
        reason: `computeScript 禁止引用受限标识符 "${token}"（仅允许纯数学与 JSON 计算）`,
      };
    }
  }

  if (/\bwhile\s*\(\s*(?:true|1)\s*\)/.test(stripped) || /\bfor\s*\(\s*;\s*;\s*\)/.test(stripped)) {
    return {
      safe: false,
      reason: "computeScript 禁止无界循环（while(true) / for(;;)）",
    };
  }

  return { safe: true };
}

type CompiledComputeFn = (
  state: Record<string, unknown>,
  base: Record<string, Record<string, unknown>>,
  helpers: DynamicComputeHelpers,
  ...shadowed: undefined[]
) => unknown;

const COMPILED_CACHE = new Map<string, CompiledComputeFn>();
const MAX_CACHE_SIZE = 64;

function clonePlain<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}

function getCompiledComputeFn(script: string): CompiledComputeFn {
  const cached = COMPILED_CACHE.get(script);
  if (cached) return cached;

  const body = `"use strict";\n${script}`;
  const fn = new Function(
    "state",
    "base",
    "helpers",
    ...SHADOWED_PARAMS,
    body,
  ) as CompiledComputeFn;

  if (COMPILED_CACHE.size >= MAX_CACHE_SIZE) {
    const firstKey = COMPILED_CACHE.keys().next().value;
    if (firstKey !== undefined) {
      COMPILED_CACHE.delete(firstKey);
    }
  }
  COMPILED_CACHE.set(script, fn);
  return fn;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

/**
 * Executes an LLM-generated pure JS computeScript inside a shadowed sandbox and
 * shallow-merges returned widget patches onto baseData safely.
 */
export function executeDynamicCompute(
  script: string,
  state: Record<string, unknown>,
  baseData: Record<string, Record<string, unknown>>,
): DynamicComputeExecutionResult {
  const safety = validateComputeScriptSafety(script);
  if (!safety.safe) {
    return {
      ok: false,
      data: baseData,
      patchedWidgets: [],
      error: safety.reason,
    };
  }

  try {
    const fn = getCompiledComputeFn(script);
    const clonedState = clonePlain(state);
    const clonedBase = clonePlain(baseData);
    const shadowedUndefined = new Array<undefined>(SHADOWED_PARAMS.length).fill(
      undefined,
    );
    const result = fn(
      clonedState,
      clonedBase,
      COMPUTE_HELPERS,
      ...shadowedUndefined,
    );

    if (!isPlainRecord(result)) {
      return {
        ok: false,
        data: baseData,
        patchedWidgets: [],
        error: "computeScript 必须 return 一个以 widgetId 为键的纯对象",
      };
    }

    const DYNAMIC_CONTENT_KEYS = [
      "metrics",
      "rows",
      "items",
      "series",
      "segments",
      "pairs",
      "heading",
      "bullets",
      "message",
      "stops",
      "groups",
      "events",
      "rings",
    ] as const;

    const merged: Record<string, Record<string, unknown>> = { ...baseData };
    const patchedWidgets: string[] = [];

    for (const [widgetId, patch] of Object.entries(result)) {
      if (!Object.prototype.hasOwnProperty.call(baseData, widgetId)) continue;
      if (!isPlainRecord(patch)) continue;
      const nextPayload: Record<string, unknown> = {
        ...baseData[widgetId],
        ...patch,
      };
      // If computeScript explicitly produced fresh content fields without providing new static maps,
      // strip stale `views` / `byState` (and `days`/`routes` when `items`/`stops` are patched)
      // so reactive-bridge never overwrites dynamic multi-toggle results with stale single-key views.
      const patchSuppliesContent = DYNAMIC_CONTENT_KEYS.some((k) =>
        Object.prototype.hasOwnProperty.call(patch, k),
      );
      if (patchSuppliesContent) {
        if (!Object.prototype.hasOwnProperty.call(patch, "views")) {
          delete nextPayload.views;
        }
        if (!Object.prototype.hasOwnProperty.call(patch, "byState")) {
          delete nextPayload.byState;
        }
        if (
          Object.prototype.hasOwnProperty.call(patch, "items") &&
          !Object.prototype.hasOwnProperty.call(patch, "days")
        ) {
          delete nextPayload.days;
        }
        if (
          Object.prototype.hasOwnProperty.call(patch, "stops") &&
          !Object.prototype.hasOwnProperty.call(patch, "routes")
        ) {
          delete nextPayload.routes;
        }
      }
      merged[widgetId] = nextPayload;
      patchedWidgets.push(widgetId);
    }

    return {
      ok: true,
      data: merged,
      patchedWidgets,
    };
  } catch (err) {
    return {
      ok: false,
      data: baseData,
      patchedWidgets: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function findInvalidComputedToken(value: unknown, path = "$"): string | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return `${path}=${String(value)}`;
    return null;
  }
  if (typeof value === "string") {
    if (/(?:^|\W)(?:NaN|Infinity|undefined)(?:\W|$)/.test(value)) {
      return `${path}="${value.slice(0, 40)}"`;
    }
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findInvalidComputedToken(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (isPlainRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      const hit = findInvalidComputedToken(v, `${path}.${k}`);
      if (hit) return hit;
    }
  }
  return null;
}

export function buildStatePerturbations(
  initialState: Record<string, unknown>,
  baseWidgetData: Record<string, Record<string, unknown>>,
  widgets?: WidgetSpec[],
): Array<{ key: string; nextState: Record<string, unknown> }> {
  const probes: Array<{ key: string; nextState: Record<string, unknown> }> = [];
  const seenKeys = new Set<string>();
  const widgetById = new Map((widgets ?? []).map((w) => [w.id, w]));

  for (const [widgetId, payload] of Object.entries(baseWidgetData)) {
    const declaredWrite = widgetById.get(widgetId)?.writesState[0]?.trim() || "";
    const resolvedStateKey =
      typeof payload.stateKey === "string" && payload.stateKey.trim()
        ? payload.stateKey.trim()
        : declaredWrite;

    // parameter_slider
    const sliders = payload.sliders;
    if (Array.isArray(sliders)) {
      for (const s of sliders) {
        if (!isPlainRecord(s) || typeof s.key !== "string" || seenKeys.has(s.key)) continue;
        const min = COMPUTE_HELPERS.num(s.min, 0);
        const max = COMPUTE_HELPERS.num(s.max, 100);
        const cur = COMPUTE_HELPERS.num(initialState[s.key], min);
        const target = Math.abs(max - cur) > Math.abs(cur - min) ? max : min;
        if (target !== cur) {
          seenKeys.add(s.key);
          probes.push({ key: s.key, nextState: { ...initialState, [s.key]: target } });
        }
      }
    }

    // segmented_toggle
    if (resolvedStateKey && Array.isArray(payload.options)) {
      const k = resolvedStateKey;
      if (!seenKeys.has(k)) {
        const cur = String(initialState[k] ?? "");
        const alt = payload.options.find(
          (o) => isPlainRecord(o) && typeof o.value === "string" && o.value !== cur,
        );
        if (alt && isPlainRecord(alt)) {
          seenKeys.add(k);
          probes.push({ key: k, nextState: { ...initialState, [k]: alt.value } });
        }
      }
    }

    // tab_switcher
    if (resolvedStateKey && Array.isArray(payload.tabs)) {
      const k = resolvedStateKey;
      if (!seenKeys.has(k)) {
        const cur = String(initialState[k] ?? "");
        const alt = payload.tabs.find(
          (t) => isPlainRecord(t) && typeof t.id === "string" && t.id !== cur,
        );
        if (alt && isPlainRecord(alt)) {
          seenKeys.add(k);
          probes.push({ key: k, nextState: { ...initialState, [k]: alt.id } });
        }
      }
    }

    // stepper_toggle_group (steppers + toggles)
    const steppers = payload.steppers;
    if (Array.isArray(steppers)) {
      for (const s of steppers) {
        if (!isPlainRecord(s) || typeof s.key !== "string" || seenKeys.has(s.key)) continue;
        const min = COMPUTE_HELPERS.num(s.min, 0);
        const max = COMPUTE_HELPERS.num(s.max, 20);
        const step = Math.max(1, COMPUTE_HELPERS.num(s.step, 1));
        const cur = COMPUTE_HELPERS.num(initialState[s.key], min);
        const target = cur + step <= max ? cur + step : cur - step >= min ? cur - step : max;
        if (target !== cur) {
          seenKeys.add(s.key);
          probes.push({ key: s.key, nextState: { ...initialState, [s.key]: target } });
        }
      }
    }
    const toggles = payload.toggles;
    if (Array.isArray(toggles)) {
      for (const t of toggles) {
        if (!isPlainRecord(t) || typeof t.key !== "string" || seenKeys.has(t.key)) continue;
        const cur = COMPUTE_HELPERS.bool(initialState[t.key], false);
        seenKeys.add(t.key);
        probes.push({ key: t.key, nextState: { ...initialState, [t.key]: !cur } });
      }
    }

    // date_time_picker (quickPresets + timeSlots)
    if (resolvedStateKey && Array.isArray(payload.quickPresets)) {
      const k = resolvedStateKey;
      if (!seenKeys.has(k)) {
        const cur = String(initialState[k] ?? "");
        const alt = payload.quickPresets.find(
          (p) => isPlainRecord(p) && typeof p.value === "string" && p.value !== cur,
        );
        if (alt && isPlainRecord(alt)) {
          seenKeys.add(k);
          probes.push({ key: k, nextState: { ...initialState, [k]: alt.value } });
        }
      }
    }
    if (typeof payload.timeStateKey === "string" && Array.isArray(payload.timeSlots)) {
      const tk = payload.timeStateKey;
      if (!seenKeys.has(tk)) {
        const cur = String(initialState[tk] ?? "");
        const alt = payload.timeSlots.find((s) => typeof s === "string" && s !== cur);
        if (typeof alt === "string") {
          seenKeys.add(tk);
          probes.push({ key: tk, nextState: { ...initialState, [tk]: alt } });
        }
      }
    }

    // filter_bar (facets)
    if (Array.isArray(payload.facets)) {
      const widgetWrites = widgetById.get(widgetId)?.writesState ?? [];
      payload.facets.forEach((f, fIdx) => {
        if (!isPlainRecord(f)) return;
        const facetKey =
          typeof f.key === "string" && f.key.trim()
            ? f.key.trim()
            : widgetWrites[fIdx]?.trim() || "";
        if (!facetKey || seenKeys.has(facetKey)) return;
        if (Array.isArray(f.options)) {
          const cur = String(initialState[facetKey] ?? "");
          const alt = f.options.find(
            (o) => isPlainRecord(o) && typeof o.value === "string" && o.value !== cur,
          );
          if (alt && isPlainRecord(alt)) {
            seenKeys.add(facetKey);
            probes.push({
              key: facetKey,
              nextState: { ...initialState, [facetKey]: alt.value },
            });
          }
        }
      });
    }

    // checklist_panel (items -> checked array + *_count + *_pct)
    if (Array.isArray(payload.items) && payload.items.some((it) => isPlainRecord(it) && "checked" in it)) {
      const ckKey =
        typeof payload.stateKey === "string" && payload.stateKey.trim()
          ? payload.stateKey.trim()
          : declaredWrite || null;
      if (ckKey && !seenKeys.has(ckKey)) {
        const allIds = payload.items
          .map((it, idx) =>
            isPlainRecord(it) && typeof it.id === "string" && it.id.trim()
              ? it.id.trim()
              : `chk-${idx}`,
          );
        const curArr = Array.isArray(initialState[ckKey])
          ? (initialState[ckKey] as string[])
          : [];
        const toggled = curArr.length < allIds.length ? allIds : [];
        const total = Math.max(1, allIds.length);
        seenKeys.add(ckKey);
        probes.push({
          key: ckKey,
          nextState: {
            ...initialState,
            [ckKey]: toggled,
            [`${ckKey}_count`]: toggled.length,
            [`${ckKey}_total`]: allIds.length,
            [`${ckKey}_pct`]: Math.round((toggled.length / total) * 100),
          },
        });
      }
    }

    // form_group
    if (Array.isArray(payload.fields)) {
      for (const f of payload.fields) {
        if (!isPlainRecord(f) || typeof f.key !== "string" || seenKeys.has(f.key)) continue;
        if (f.inputType === "number") {
          const cur = COMPUTE_HELPERS.num(initialState[f.key], 10);
          const nextVal = cur === 0 ? 10 : Math.round(cur * 1.5);
          seenKeys.add(f.key);
          probes.push({ key: f.key, nextState: { ...initialState, [f.key]: nextVal } });
        } else if (f.inputType === "select" && Array.isArray(f.options)) {
          const cur = String(initialState[f.key] ?? "");
          const alt = f.options.find(
            (o) => isPlainRecord(o) && typeof o.value === "string" && o.value !== cur,
          );
          if (alt && isPlainRecord(alt)) {
            seenKeys.add(f.key);
            probes.push({ key: f.key, nextState: { ...initialState, [f.key]: alt.value } });
          }
        }
      }
    }
  }

  // Fallback: perturb any numeric key in initialState
  if (probes.length === 0) {
    for (const [k, v] of Object.entries(initialState)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        probes.push({
          key: k,
          nextState: { ...initialState, [k]: v === 0 ? 5 : Math.round(v * 1.5) },
        });
        break;
      }
    }
  }

  return probes.slice(0, 8);
}

/**
 * Probes a blueprint's `computeScript` across all interactive controls once (cached at render setup)
 * to determine, per widget, which state keys the script ACTUALLY handles dynamically.
 * This prevents declarative `reactive-bridge` from double-filtering a panel (e.g., slicing away
 * the 2nd city column or sibling KPIs) on toggles already owned by `computeScript`, while still
 * allowing `reactive-bridge` to rescue any toggle that `computeScript` forgot for a specific panel!
 */
export function computeWidgetHandledStateKeys(
  script: string | undefined,
  initialState: Record<string, unknown>,
  baseWidgetData: Record<string, Record<string, unknown>>,
  widgets?: WidgetSpec[],
): Record<string, ReadonlySet<string>> {
  const result: Record<string, Set<string>> = {};
  if (!script || !script.trim()) return result;

  const baseRun = executeDynamicCompute(script, initialState, baseWidgetData);
  if (!baseRun.ok || baseRun.patchedWidgets.length === 0) return result;

  const baseJsonByWidget = new Map<string, string>();
  for (const wid of baseRun.patchedWidgets) {
    baseJsonByWidget.set(wid, JSON.stringify(baseRun.data[wid]));
  }

  const probes = buildStatePerturbations(initialState, baseWidgetData, widgets);
  for (const probe of probes) {
    const nextRun = executeDynamicCompute(script, probe.nextState, baseWidgetData);
    if (!nextRun.ok) continue;
    for (const wid of baseRun.patchedWidgets) {
      const nextJson = JSON.stringify(nextRun.data[wid]);
      if (nextJson !== baseJsonByWidget.get(wid)) {
        let set = result[wid];
        if (!set) {
          set = new Set<string>();
          result[wid] = set;
        }
        set.add(probe.key);
      }
    }
  }

  return result;
}

/**
 * Server-side dry-run & reactivity verification for LLM-generated computeScript.
 * Catches syntax errors, forbidden globals, wrong widgetIds, NaN/Infinity outputs,
 * and confirms whether changing interactive controls actually updates display widgets.
 */
export function verifyDynamicComputeScript(
  script: string,
  initialState: Record<string, unknown>,
  baseWidgetData: Record<string, Record<string, unknown>>,
  widgets?: WidgetSpec[],
): DynamicComputeVerificationResult {
  const baseRun = executeDynamicCompute(script, initialState, baseWidgetData);
  if (!baseRun.ok) {
    return {
      valid: false,
      reactiveVerified: false,
      patchedWidgets: [],
      testedStateKeys: [],
      error: baseRun.error,
    };
  }

  if (baseRun.patchedWidgets.length === 0) {
    const candidateIds = widgets
      ? widgets
          .filter((w) => w.interactionRole === "display")
          .map((w) => w.id)
          .join(", ")
      : Object.keys(baseWidgetData).join(", ");
    return {
      valid: false,
      reactiveVerified: false,
      patchedWidgets: [],
      testedStateKeys: [],
      error: `computeScript 返回的对象未命中任何已知 widgetId（请返回如 ${candidateIds}）`,
    };
  }

  for (const wid of baseRun.patchedWidgets) {
    const bad = findInvalidComputedToken(baseRun.data[wid], wid);
    if (bad) {
      return {
        valid: false,
        reactiveVerified: false,
        patchedWidgets: baseRun.patchedWidgets,
        testedStateKeys: [],
        error: `computeScript 初始计算结果含非法数值/文本：${bad}`,
      };
    }
  }

  const baseSnapshot = JSON.stringify(
    baseRun.patchedWidgets.map((wid) => baseRun.data[wid]),
  );

  const probes = buildStatePerturbations(initialState, baseWidgetData, widgets);
  const testedStateKeys: string[] = [];
  let reactiveVerified = false;

  for (const probe of probes) {
    testedStateKeys.push(probe.key);
    const nextRun = executeDynamicCompute(script, probe.nextState, baseWidgetData);
    if (!nextRun.ok) {
      return {
        valid: false,
        reactiveVerified: false,
        patchedWidgets: baseRun.patchedWidgets,
        testedStateKeys,
        error: `状态 ${probe.key} 变更时 computeScript 执行报错：${nextRun.error}`,
      };
    }
    for (const wid of nextRun.patchedWidgets) {
      const bad = findInvalidComputedToken(nextRun.data[wid], wid);
      if (bad) {
        return {
          valid: false,
          reactiveVerified: false,
          patchedWidgets: nextRun.patchedWidgets,
          testedStateKeys,
          error: `状态 ${probe.key} 变更后计算结果含非法数值/文本：${bad}`,
        };
      }
    }
    const nextSnapshot = JSON.stringify(
      baseRun.patchedWidgets.map((wid) => nextRun.data[wid]),
    );
    if (nextSnapshot !== baseSnapshot) {
      reactiveVerified = true;
    }
  }

  return {
    valid: true,
    reactiveVerified,
    patchedWidgets: baseRun.patchedWidgets,
    testedStateKeys,
  };
}
