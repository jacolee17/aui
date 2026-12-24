import { z } from "zod";

export const COMPUTE_PROFILES = [
  "none",
  "dynamic_js",
  "bonus_tax_calc",
  "dali_budget_trip",
  "roi_budget_optimizer",
  "mortgage_calc",
  "phone_weight_rank",
  "tokyo_budget_trip",
  "schedule_conflict_check",
  "lamb_bbq_calc",
] as const;

export const DATA_TRACK_ENGINES = [
  "static_json",
  "browser_js",
  "python_sandbox",
] as const;

export const THEME_ACCENTS = ["cobalt", "emerald", "amber", "slate"] as const;
export const THEME_DENSITIES = ["compact", "comfortable", "spacious"] as const;
export const THEME_SURFACE_TONES = ["crisp", "warm", "editorial"] as const;

export const StateEntrySchema = z.object({
  key: z.string().min(1).describe("stateModel 中的状态键名"),
  valueJson: z.string().describe("JSON 序列化后的初始值"),
});

export const WidgetDataEntrySchema = z.object({
  widgetId: z.string().min(1).describe("对应的 widget.id"),
  payloadJson: z.string().describe("JSON 序列化后的控件渲染数据"),
});

export const DataTrackPayloadSchema = z.object({
  engine: z.enum(DATA_TRACK_ENGINES).describe("左轨数据/算力执行方式"),
  computeProfile: z
    .enum(COMPUTE_PROFILES)
    .describe("前端可实时复算的函数配置（动态 JS 填 dynamic_js，纯静态填 none）"),
  initialState: z.array(StateEntrySchema).describe("初始共享状态表"),
  widgetData: z.array(WidgetDataEntrySchema).describe("按控件 ID 组织的基准数据"),
  computeScript: z
    .string()
    .describe("LLM 生成的受限沙箱纯 JS 实时重算函数体（接收 state, base, helpers，返回按 widgetId 组织的更新补丁；纯静态场景留空）"),
  pythonScript: z.string().describe("重计算场景下的 Python 沙箱脚本（非 Python 留空字符串）"),
  pythonOutputNote: z.string().describe("Python 计算摘要说明（非 Python 留空字符串）"),
});

export const ThemePolishSchema = z.object({
  accent: z.enum(THEME_ACCENTS).describe("主强调色 Token"),
  density: z.enum(THEME_DENSITIES).describe("信息密度档位"),
  surfaceTone: z.enum(THEME_SURFACE_TONES).describe("页面材质氛围"),
  polishScore: z.number().int().min(0).max(100).describe("视觉与结构融合评分"),
  polishAdjustments: z
    .array(z.string())
    .describe("轻量优化 Pass 执行的定向微调记录"),
});

export const NativeWidgetDataEntrySchema = z.object({
  widgetId: z.string().min(1),
  payload: z.record(z.string(), z.unknown()).optional(),
  payloadJson: z.string().optional(),
});

export const NativeStateEntrySchema = z.object({
  key: z.string().min(1),
  value: z.unknown().optional(),
  valueJson: z.string().optional(),
});

/**
 * Flexible native JSON schema for Left-Track LLM output (`response_format: json_object`).
 * Accepts native objects (`payload: { ... }`, `initialState: { k: v }`) without escaped JSON strings,
 * plus optional `computeScript` pure JS reactive compute function body.
 */
export const NativeDataTrackPayloadSchema = z.object({
  engine: z.enum(DATA_TRACK_ENGINES).catch("static_json"),
  computeProfile: z.enum(COMPUTE_PROFILES).catch("none"),
  initialState: z
    .union([
      z.record(z.string(), z.unknown()),
      z.array(NativeStateEntrySchema),
    ])
    .default({}),
  widgetData: z.union([
    z.array(NativeWidgetDataEntrySchema),
    z.record(z.string(), z.record(z.string(), z.unknown())),
  ]),
  computeScript: z.string().optional().default(""),
  pythonScript: z.string().optional().default(""),
  pythonOutputNote: z.string().optional().default(""),
});

export type NativeDataTrackPayload = z.infer<typeof NativeDataTrackPayloadSchema>;

export function normalizeNativeDataTrack(
  raw: NativeDataTrackPayload,
): DataTrackPayload {
  const initialState: StateEntry[] = Array.isArray(raw.initialState)
    ? raw.initialState.map((entry) => ({
        key: entry.key,
        valueJson:
          typeof entry.valueJson === "string"
            ? entry.valueJson
            : JSON.stringify(entry.value ?? null),
      }))
    : Object.entries(raw.initialState).map(([key, value]) => ({
        key,
        valueJson: JSON.stringify(value ?? null),
      }));

  const widgetData: WidgetDataEntry[] = Array.isArray(raw.widgetData)
    ? raw.widgetData.map((entry) => ({
        widgetId: entry.widgetId,
        payloadJson:
          entry.payload && typeof entry.payload === "object"
            ? JSON.stringify(entry.payload)
            : (entry.payloadJson ?? "{}"),
      }))
    : Object.entries(raw.widgetData).map(([widgetId, payload]) => ({
        widgetId,
        payloadJson: JSON.stringify(payload ?? {}),
      }));

  const computeScript = (raw.computeScript ?? "").trim();
  const computeProfile: ComputeProfile =
    computeScript.length > 0 && raw.computeProfile === "none"
      ? "dynamic_js"
      : raw.computeProfile;
  const engine: DataTrackEngine =
    computeScript.length > 0 && raw.engine === "static_json"
      ? "browser_js"
      : raw.engine;

  return {
    engine,
    computeProfile,
    initialState,
    widgetData,
    computeScript,
    pythonScript: raw.pythonScript ?? "",
    pythonOutputNote: raw.pythonOutputNote ?? "",
  };
}

export const FUSION_ROUTES = ["route_a", "route_b"] as const;
export const CUSTOM_SLOT_PLACEMENTS = [
  "hero_top",
  "after_primary",
  "bottom_panel",
] as const;

export const CustomSlotPayloadSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.slice(0, 80))
    .describe("定制槽位卡片标题"),
  subtitle: z
    .unknown()
    .transform((v) => (typeof v === "string" ? v.trim().slice(0, 200) : ""))
    .default("")
    .describe("一句话说明该定制交互组件的亮点"),
  placement: z.enum(CUSTOM_SLOT_PLACEMENTS).catch("hero_top"),
  heightPx: z
    .unknown()
    .transform((v) => {
      const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
      return Number.isFinite(n) ? Math.min(540, Math.max(150, Math.round(n))) : 235;
    })
    .default(235),
  boundStateKeys: z
    .unknown()
    .transform((v) =>
      Array.isArray(v)
        ? v
            .map((k) => (typeof k === "string" ? k.trim() : ""))
            .filter(Boolean)
        : [],
    )
    .default([]),
  designConcept: z
    .unknown()
    .transform((v) => (typeof v === "string" ? v.trim().slice(0, 320) : ""))
    .default(""),
  html: z.string().min(1).max(20000).describe("自包含语义 HTML 片段（不含 html/head/body/script 标签）"),
  css: z
    .unknown()
    .transform((v) => (typeof v === "string" ? v.slice(0, 14000) : ""))
    .default("")
    .describe("局部 CSS 样式"),
  js: z
    .unknown()
    .transform((v) => (typeof v === "string" ? v.slice(0, 18000) : ""))
    .default("")
    .describe("实现 window.__AUI_RENDER__({ state, liveData, patchState }) 的纯前端脚本"),
});

export type FusionRoute = (typeof FUSION_ROUTES)[number];
export type CustomSlotPlacement = (typeof CUSTOM_SLOT_PLACEMENTS)[number];
export type CustomSlotPayload = z.infer<typeof CustomSlotPayloadSchema>;
export type ComputeProfile = (typeof COMPUTE_PROFILES)[number];
export type DataTrackEngine = (typeof DATA_TRACK_ENGINES)[number];
export type ThemeAccent = (typeof THEME_ACCENTS)[number];
export type ThemeDensity = (typeof THEME_DENSITIES)[number];
export type ThemeSurfaceTone = (typeof THEME_SURFACE_TONES)[number];
export type StateEntry = z.infer<typeof StateEntrySchema>;
export type WidgetDataEntry = z.infer<typeof WidgetDataEntrySchema>;
export type DataTrackPayload = z.infer<typeof DataTrackPayloadSchema>;
export type ThemePolish = z.infer<typeof ThemePolishSchema>;
