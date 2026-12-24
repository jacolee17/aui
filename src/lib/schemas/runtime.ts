import { z } from "zod";

export const COMPUTE_PROFILES = [
  "none",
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
    .describe("前端可实时复算的函数配置（static_json 填 none）"),
  initialState: z.array(StateEntrySchema).describe("初始共享状态表"),
  widgetData: z.array(WidgetDataEntrySchema).describe("按控件 ID 组织的基准数据"),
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
 * while remaining backward-compatible with legacy `{ widgetId, payloadJson }` arrays.
 */
export const NativeDataTrackPayloadSchema = z.object({
  engine: z.enum(DATA_TRACK_ENGINES).default("static_json"),
  computeProfile: z.enum(COMPUTE_PROFILES).default("none"),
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

  return {
    engine: raw.engine,
    computeProfile: raw.computeProfile,
    initialState,
    widgetData,
    pythonScript: raw.pythonScript ?? "",
    pythonOutputNote: raw.pythonOutputNote ?? "",
  };
}

export type ComputeProfile = (typeof COMPUTE_PROFILES)[number];
export type DataTrackEngine = (typeof DATA_TRACK_ENGINES)[number];
export type ThemeAccent = (typeof THEME_ACCENTS)[number];
export type ThemeDensity = (typeof THEME_DENSITIES)[number];
export type ThemeSurfaceTone = (typeof THEME_SURFACE_TONES)[number];
export type StateEntry = z.infer<typeof StateEntrySchema>;
export type WidgetDataEntry = z.infer<typeof WidgetDataEntrySchema>;
export type DataTrackPayload = z.infer<typeof DataTrackPayloadSchema>;
export type ThemePolish = z.infer<typeof ThemePolishSchema>;
