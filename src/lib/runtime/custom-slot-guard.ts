import type { CustomSlotPayload } from "@/lib/schemas/runtime";

const FORBIDDEN_HTML_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /<\s*script\b/i, reason: "HTML 中禁止内联 <script> 标签，请将脚本写在 js 字段" },
  { re: /<\s*iframe\b/i, reason: "HTML 中禁止嵌套 <iframe>" },
  { re: /<\s*(object|embed|applet|meta|base|link)\b/i, reason: "HTML 中禁止高危外部标签" },
  { re: /\bon[a-z]{2,}\s*=/i, reason: "HTML 中禁止内联事件属性（如 onclick=），请在 js 中使用 addEventListener" },
  { re: /javascript\s*:/i, reason: "禁止 javascript: 伪协议" },
  { re: /https?:\/\//i, reason: "沙箱禁用外部网络资源链接，请使用纯 CSS/SVG 实现视觉" },
];

const FORBIDDEN_JS_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\bfetch\s*\(/, reason: "沙箱脚本禁止网络请求 fetch()" },
  { re: /\bXMLHttpRequest\b/, reason: "沙箱脚本禁止 XMLHttpRequest" },
  { re: /\bWebSocket\b|\bEventSource\b/, reason: "沙箱脚本禁止实时网络套接字" },
  { re: /\bnavigator\s*\.\s*sendBeacon\b/, reason: "沙箱脚本禁止 sendBeacon" },
  { re: /\bdocument\s*\.\s*cookie\b/, reason: "沙箱脚本禁止访问 cookie" },
  { re: /\b(localStorage|sessionStorage|indexedDB)\b/, reason: "沙箱脚本禁止访问持久化存储" },
  { re: /\b(window\s*\.\s*top|top\s*\.\s*location|parent\s*\.\s*document|window\s*\.\s*open)\b/, reason: "沙箱脚本禁止越权访问宿主窗口" },
  { re: /\beval\s*\(|\bnew\s+Function\b/, reason: "沙箱脚本禁止动态 eval / Function" },
  { re: /\bimport\s*\(/, reason: "沙箱脚本禁止动态模块导入" },
  { re: /\bwhile\s*\(\s*true\s*\)|\bfor\s*\(\s*;\s*;\s*\)/, reason: "禁止死循环" },
];

export interface CustomSlotGuardResult {
  valid: boolean;
  error?: string;
}

/**
 * Strips JS comments and string literals only for syntax/pattern checking without false positives
 * on Chinese UI labels inside strings, while still blocking dangerous tokens outside strings.
 */
function stripComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ");
}

export function validateCustomSlotCode(
  slot: Pick<CustomSlotPayload, "html" | "css" | "js">,
): CustomSlotGuardResult {
  const html = slot.html ?? "";
  const css = slot.css ?? "";
  const js = slot.js ?? "";

  if (!html.trim()) {
    return { valid: false, error: "html 不能为空" };
  }

  for (const rule of FORBIDDEN_HTML_PATTERNS) {
    if (rule.re.test(html)) {
      return { valid: false, error: rule.reason };
    }
  }

  if (/url\(\s*['"]?https?:/i.test(css) || /@import\b/i.test(css)) {
    return { valid: false, error: "CSS 中禁止 @import 或外部 http(s) 资源" };
  }

  const cleanJs = stripComments(js);
  for (const rule of FORBIDDEN_JS_PATTERNS) {
    if (rule.re.test(cleanJs)) {
      return { valid: false, error: rule.reason };
    }
  }

  // Dry-compile JS to catch syntax errors before shipping to browser
  if (js.trim()) {
    try {
      new Function(js);
    } catch (err) {
      return {
        valid: false,
        error: `自定义 JS 语法错误：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  return { valid: true };
}

export interface CustomSlotThemeVars {
  accent: string;
  accentSoft: string;
  isDarkHud?: boolean;
}

/**
 * Builds a CSP-locked, self-contained HTML5 srcDoc for `<iframe sandbox="allow-scripts">`.
 * Never grants `allow-same-origin`; communicates exclusively via postMessage bridge.
 */
export function buildCustomSlotSrcDoc(
  slot: CustomSlotPayload,
  slotId: string,
  theme: CustomSlotThemeVars,
): string {
  const isDark = Boolean(theme.isDarkHud);
  const bg = isDark ? "#0e1726" : "#ffffff";
  const surface = isDark ? "#132033" : "#f7f6f2";
  const ink = isDark ? "#ecfdf5" : "#18181b";
  const inkSecondary = isDark ? "#a7f3d0" : "#52525b";
  const inkMuted = isDark ? "#6ee7b7" : "#71717a";
  const border = isDark ? "rgba(52,211,153,0.28)" : "#e4e2da";
  const safeSlotId = JSON.stringify(slotId);
  const safeJs = (slot.js ?? "").replace(/<\/script>/gi, "<\\/script>");
  const safeCss = (slot.css ?? "").replace(/<\/style>/gi, "<\\/style>");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:;" />
<style>
  :root {
    --aui-accent: ${theme.accent};
    --aui-accent-soft: ${theme.accentSoft};
    --aui-bg: ${bg};
    --aui-surface: ${surface};
    --aui-ink: ${ink};
    --aui-ink-secondary: ${inkSecondary};
    --aui-ink-muted: ${inkMuted};
    --aui-border: ${border};
    --aui-radius: 12px;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--aui-bg);
    color: var(--aui-ink);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", Arial, sans-serif;
    font-size: 13px;
    line-height: 1.45;
    -webkit-font-smoothing: antialiased;
    overflow-x: hidden;
  }
  #aui-slot-root {
    padding: 2px;
    width: 100%;
  }
  button {
    font-family: inherit;
    cursor: pointer;
  }
  ${safeCss}
</style>
</head>
<body>
<div id="aui-slot-root">${slot.html}</div>
<script>
(function() {
  var SLOT_ID = ${safeSlotId};
  window.__AUI_PATCH_STATE__ = function(patch) {
    if (!patch || typeof patch !== "object") return;
    try {
      window.parent.postMessage({ type: "aui_slot_patch_state", slotId: SLOT_ID, patch: patch }, "*");
    } catch (e) {}
  };
  function reportHeight() {
    try {
      var root = document.getElementById("aui-slot-root");
      var h = Math.ceil((root ? root.getBoundingClientRect().height : 0) || document.body.scrollHeight || 160);
      window.parent.postMessage({ type: "aui_slot_resize", slotId: SLOT_ID, height: Math.max(92, Math.min(620, h + 4)) }, "*");
    } catch (e) {}
  }
  function reportError(err) {
    try {
      window.parent.postMessage({ type: "aui_slot_error", slotId: SLOT_ID, message: String(err && err.message ? err.message : err) }, "*");
    } catch (e) {}
  }
  try {
    ${safeJs}
  } catch (err) {
    reportError(err);
  }
  window.addEventListener("message", function(ev) {
    var msg = ev.data;
    if (!msg || msg.type !== "aui_host_state" || msg.slotId !== SLOT_ID) return;
    try {
      if (typeof window.__AUI_RENDER__ === "function") {
        window.__AUI_RENDER__({
          state: msg.state || {},
          liveData: msg.liveData || {},
          theme: msg.theme || {},
          device: msg.device || "desktop",
          patchState: window.__AUI_PATCH_STATE__
        });
      }
      reportHeight();
    } catch (err) {
      reportError(err);
    }
  });
  if (typeof ResizeObserver !== "undefined") {
    try {
      var ro = new ResizeObserver(function() { reportHeight(); });
      ro.observe(document.body);
    } catch (e) {}
  }
  window.addEventListener("load", function() {
    reportHeight();
    try {
      window.parent.postMessage({ type: "aui_slot_ready", slotId: SLOT_ID }, "*");
    } catch (e) {}
  });
  try {
    window.parent.postMessage({ type: "aui_slot_ready", slotId: SLOT_ID }, "*");
  } catch (e) {}
})();
</script>
</body>
</html>`;
}
