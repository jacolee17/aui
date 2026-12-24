import type { CustomSlotPayload } from "@/lib/schemas/runtime";

const FORBIDDEN_HTML_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /<\s*script\b/i, reason: "HTML 中禁止内联 <script> 标签，请将脚本写在 js 字段" },
  { re: /<\s*style\b/i, reason: "HTML 中禁止内联 <style> 标签，请将样式写在 css 字段" },
  { re: /<\s*iframe\b/i, reason: "HTML 中禁止嵌套 <iframe>" },
  { re: /<\s*(object|embed|applet|meta|base|link)\b/i, reason: "HTML 中禁止高危外部标签" },
  { re: /<[^>]*\s+on[a-z]{2,}\s*=/i, reason: "HTML 中禁止内联事件属性（如 onclick=），请在 js 中使用 addEventListener" },
  { re: /\bsrcdoc\s*=/i, reason: "HTML 中禁止 srcdoc 属性" },
  { re: /javascript\s*:/i, reason: "禁止 javascript: 伪协议" },
  { re: /data\s*:\s*text\/html/i, reason: "禁止 data:text/html 嵌入" },
  {
    re: /https?:\/\/[^\s"'<>]+/i,
    reason: "沙箱禁用外部网络资源链接，请使用纯 CSS/SVG 实现视觉",
  },
  {
    re: /(?:src|href|action|poster|data|xlink:href|srcset)\s*=\s*["']?\s*\/\//i,
    reason: "沙箱禁用协议相对外部链接（//...），请使用纯 CSS/SVG 实现视觉",
  },
];

const FORBIDDEN_JS_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\bfetch\s*\(/, reason: "沙箱脚本禁止网络请求 fetch()" },
  { re: /\bXMLHttpRequest\b/, reason: "沙箱脚本禁止 XMLHttpRequest" },
  { re: /\bWebSocket\b|\bEventSource\b/, reason: "沙箱脚本禁止实时网络套接字" },
  { re: /\bnavigator\s*\.\s*sendBeacon\b/, reason: "沙箱脚本禁止 sendBeacon" },
  { re: /\bdocument\s*\.\s*cookie\b/, reason: "沙箱脚本禁止访问 cookie" },
  { re: /\b(localStorage|sessionStorage|indexedDB)\b/, reason: "沙箱脚本禁止访问持久化存储" },
  { re: /\b(window\s*\.\s*top|top\s*\.\s*location|parent\s*\.\s*document|parent\s*\.\s*location|window\s*\.\s*open)\b/, reason: "沙箱脚本禁止越权访问宿主窗口" },
  { re: /\beval\s*\(|\b(?:new\s+)?Function\s*\(/, reason: "沙箱脚本禁止动态 eval / Function" },
  { re: /\bimport\s*\(/, reason: "沙箱脚本禁止动态模块导入" },
  { re: /\bwhile\s*\(\s*(?:true|1)\s*\)|\bfor\s*\(\s*;\s*;\s*\)/, reason: "禁止死循环" },
];

export interface CustomSlotGuardResult {
  valid: boolean;
  error?: string;
}

/**
 * Lexical single-pass comment stripper that respects string and template literals,
 * preventing `const s = "//"; fetch(...)` from hiding forbidden calls behind `//`.
 */
function stripJsCommentsSafely(code: string): string {
  let out = "";
  let i = 0;
  const n = code.length;
  let quote: "'" | '"' | "`" | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out += "\n";
      }
      i += 1;
      continue;
    }

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        out += " ";
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      out += " ";
      i += 2;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      out += " ";
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

const SAFE_CSS_COLOR_RE =
  /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\(\s*[0-9.,%\s/]+\)|[a-zA-Z]{3,24})$/;

function sanitizeCssColor(raw: string | undefined, fallback: string): string {
  const trimmed = (raw ?? "").trim();
  return SAFE_CSS_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

const SAFE_XMLNS_DECL_RE =
  /\bxmlns(?::xlink)?\s*=\s*["']http:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink|1999\/xhtml)["']/gi;

function stripCodeFenceIfWrapped(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:html|css|js|javascript)?\s*([\s\S]*?)\s*```$/i);
  return match && match[1] !== undefined ? match[1].trim() : trimmed;
}

/**
 * Normalizes benign LLM formatting quirks before running strict security validation:
 * - Unwraps stray markdown code fences inside JSON string fields
 * - Strips accidental full-document wrappers (<!doctype>, <html>, <head>, <body>)
 * - Hoists safe inline <style> blocks out of html into css
 */
export function sanitizeLlmCustomSlotPayload(
  slot: CustomSlotPayload,
): CustomSlotPayload {
  let html = stripCodeFenceIfWrapped(slot.html ?? "");
  let css = stripCodeFenceIfWrapped(slot.css ?? "");
  const js = stripCodeFenceIfWrapped(slot.js ?? "");

  // Extract body contents if the LLM mistakenly emitted a full HTML document
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch && bodyMatch[1]) {
    html = bodyMatch[1].trim();
  } else {
    html = html
      .replace(/<!doctype[^>]*>/gi, "")
      .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "")
      .trim();
  }

  // Hoist benign <style> blocks from html into css so security guard stays clean
  const hoistedStyles: string[] = [];
  html = html
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_full, inner: string) => {
      if (inner && inner.trim()) {
        hoistedStyles.push(inner.trim());
      }
      return "";
    })
    .trim();

  if (hoistedStyles.length > 0) {
    css = [css, ...hoistedStyles].filter(Boolean).join("\n");
  }

  return {
    ...slot,
    html,
    css,
    js,
  };
}

export function validateCustomSlotCode(
  slot: Pick<CustomSlotPayload, "html" | "css" | "js">,
  options?: { skipSyntaxCompile?: boolean },
): CustomSlotGuardResult {
  const html = slot.html ?? "";
  const css = slot.css ?? "";
  const js = slot.js ?? "";

  if (!html.trim()) {
    return { valid: false, error: "html 不能为空" };
  }

  // Strip exact W3C SVG/XML namespace URIs and HTML comments for URL scanning
  // while still blocking any real external URL (`https://...`, `http://...`, protocol-relative `src=//...`).
  const htmlForSecurityCheck = html
    .replace(SAFE_XMLNS_DECL_RE, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  for (const rule of FORBIDDEN_HTML_PATTERNS) {
    if (rule.re.test(htmlForSecurityCheck)) {
      return { valid: false, error: rule.reason };
    }
  }

  if (/<\/\s*(?:style|script)\b/i.test(css)) {
    return { valid: false, error: "CSS 中禁止包含 </style> 或 </script> 闭合标签" };
  }

  if (
    /url\(\s*['"]?(?:https?:|\/\/|data\s*:\s*text\/html)/i.test(css) ||
    /@import\b/i.test(css)
  ) {
    return { valid: false, error: "CSS 中禁止 @import 或外部 http(s) 资源" };
  }

  if (/<\/\s*script\b/i.test(js)) {
    return { valid: false, error: "JS 中禁止包含 </script> 闭合标签" };
  }

  const cleanJs = stripJsCommentsSafely(js);
  for (const rule of FORBIDDEN_JS_PATTERNS) {
    if (rule.re.test(cleanJs)) {
      return { valid: false, error: rule.reason };
    }
  }

  // Dry-compile JS on server to catch syntax errors before shipping to browser
  if (js.trim() && !options?.skipSyntaxCompile) {
    try {
      new Function(js);
    } catch (err) {
      if (err instanceof EvalError) {
        return { valid: true };
      }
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
  // Meta Ray-Ban Display additive-light guidelines:
  // #000000 unlit window canvas (= transparent), dark gray bounded surface, soft high-contrast text, zero drop shadows.
  const bg = isDark ? "#000000" : "#ffffff";
  const surface = isDark ? "#15181e" : "#f7f6f2";
  const ink = isDark ? "#edf2f7" : "#18181b";
  const inkSecondary = isDark ? "#a4b0c0" : "#52525b";
  const inkMuted = isDark ? "#7c8899" : "#71717a";
  const border = isDark ? "rgba(255, 255, 255, 0.16)" : "#e4e2da";
  const safeAccent = sanitizeCssColor(theme.accent, isDark ? "#52a9ff" : "#1d4ed8");
  const safeAccentSoft = sanitizeCssColor(
    theme.accentSoft,
    isDark ? "rgba(82, 169, 255, 0.22)" : "#eef3ff",
  );
  const safeSlotId = JSON.stringify(slotId);
  const safeJs = (slot.js ?? "").replace(/<\/\s*script\b/gi, "<\\/script");
  const safeCss = (slot.css ?? "").replace(/<\/\s*style\b/gi, "<\\/style");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:;" />
<style>
  :root {
    --aui-accent: ${safeAccent};
    --aui-accent-soft: ${safeAccentSoft};
    --aui-bg: ${bg};
    --aui-surface: ${surface};
    --aui-ink: ${ink};
    --aui-ink-secondary: ${inkSecondary};
    --aui-ink-muted: ${inkMuted};
    --aui-border: ${border};
    --aui-radius: ${isDark ? "14px" : "12px"};
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--aui-bg);
    color: var(--aui-ink);
    font-family: ${
      isDark
        ? '"Noto Sans", "Noto Sans SC", "PingFang SC", -apple-system, BlinkMacSystemFont, sans-serif'
        : '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", Arial, sans-serif'
    };
    font-size: ${isDark ? "15px" : "13px"};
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
  ${
    isDark
      ? `button:focus-visible {
    outline: 2px solid var(--aui-accent);
    outline-offset: 2px;
    box-shadow: 0 0 0 4px var(--aui-accent-soft);
  }`
      : ""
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
  function buildHelpers(liveData) {
    var ld = liveData && typeof liveData === "object" ? liveData : {};
    var values = Object.values(ld);
    return {
      num: function(v, def) {
        var n = Number(v);
        return Number.isFinite(n) ? n : (def || 0);
      },
      allMetrics: function() {
        var out = [];
        for (var i = 0; i < values.length; i++) {
          var p = values[i];
          if (p && Array.isArray(p.metrics)) {
            for (var j = 0; j < p.metrics.length; j++) out.push(p.metrics[j]);
          }
        }
        return out;
      },
      allRings: function() {
        var out = [];
        for (var i = 0; i < values.length; i++) {
          var p = values[i];
          if (p && Array.isArray(p.rings)) {
            for (var j = 0; j < p.rings.length; j++) out.push(p.rings[j]);
          }
        }
        return out;
      },
      allBullets: function() {
        var out = [];
        for (var i = 0; i < values.length; i++) {
          var p = values[i];
          if (p && Array.isArray(p.bullets)) {
            for (var j = 0; j < p.bullets.length; j++) out.push(String(p.bullets[j]));
          }
          if (p && typeof p.message === "string" && p.message) out.push(p.message);
          if (p && typeof p.conclusion === "string" && p.conclusion) out.push(p.conclusion);
        }
        return out;
      },
      optionsFor: function(stateKey) {
        for (var i = 0; i < values.length; i++) {
          var p = values[i];
          if (!p) continue;
          if (p.stateKey === stateKey && Array.isArray(p.options)) return p.options;
          if (p.stateKey === stateKey && Array.isArray(p.tabs)) {
            return p.tabs.map(function(t) { return { value: t.id, label: t.label }; });
          }
          if (p.stateKey === stateKey && Array.isArray(p.quickPresets)) return p.quickPresets;
        }
        return [];
      }
    };
  }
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
          helpers: buildHelpers(msg.liveData),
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
