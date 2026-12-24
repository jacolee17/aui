import type { IntentResult } from "@/lib/schemas/intent";
import type { WidgetPlanResult } from "@/lib/schemas/widgets";
import type { CustomSlotPayload } from "@/lib/schemas/runtime";

const LAMB_BBQ_SLOT: CustomSlotPayload = {
  title: "烤盘备料与炭火节奏可视化（路线 B 定制槽位）",
  subtitle: "随左侧人数、烤法与食量实时重绘肉串/羊排配比，点击右侧场景胶囊可反向驱动宿主控件",
  placement: "hero_top",
  heightPx: 215,
  boundStateKeys: ["guestCount", "cookingStyle", "appetiteLevel", "sideDishRatio"],
  designConcept: "以烧烤炉温环 + 肥瘦配比条 + 一键聚餐预设胶囊补足纯表格的直观体感",
  html: `<div class="grill-card">
  <div class="grill-left">
    <svg class="ring-svg" viewBox="0 0 110 110" aria-hidden="true">
      <circle class="ring-bg" cx="55" cy="55" r="44"></circle>
      <circle id="meat-ring" class="ring-fg" cx="55" cy="55" r="44" stroke-dasharray="276.46" stroke-dashoffset="110"></circle>
      <text id="ring-main" x="55" y="52" text-anchor="middle" class="ring-val">1.9 kg</text>
      <text id="ring-sub" x="55" y="69" text-anchor="middle" class="ring-lbl">6 人炭烤串</text>
    </svg>
    <div class="meta-col">
      <div class="badge-row">
        <span id="style-pill" class="pill accent">炭火羊肉串 · 4:1 肥瘦</span>
        <span id="heat-pill" class="pill">推荐炉温 220°C</span>
      </div>
      <div class="bar-wrap">
        <div class="bar-head"><span>净羊肉 vs 解腻配菜</span><strong id="ratio-txt">70% / 30%</strong></div>
        <div class="bar-track"><div id="meat-bar" class="bar-meat" style="width:70%"></div><div id="side-bar" class="bar-side" style="width:30%"></div></div>
      </div>
      <div id="skewer-dots" class="dots-row"></div>
    </div>
  </div>
  <div class="preset-col">
    <div class="preset-title">反向联动快捷场景</div>
    <button type="button" class="preset-btn" data-g="4" data-s="airfryer" data-a="light">4人居家炸锅</button>
    <button type="button" class="preset-btn" data-g="8" data-s="skewer" data-a="regular">8人露营烤串</button>
    <button type="button" class="preset-btn" data-g="12" data-s="rack" data-a="feast">12人羊排派对</button>
  </div>
</div>`,
  css: `.grill-card { display:flex; gap:14px; align-items:stretch; justify-content:space-between; background:var(--aui-surface); border:1px solid var(--aui-border); border-radius:12px; padding:14px; flex-wrap:wrap; }
.grill-left { display:flex; align-items:center; gap:14px; flex:1; min-width:240px; }
.ring-svg { width:98px; height:98px; flex-shrink:0; }
.ring-bg { fill:none; stroke:var(--aui-border); stroke-width:9; }
.ring-fg { fill:none; stroke:var(--aui-accent); stroke-width:9; stroke-linecap:round; transform:rotate(-90deg); transform-origin:55px 55px; transition:stroke-dashoffset 0.25s ease; }
.ring-val { font-size:16px; font-weight:700; fill:var(--aui-ink); font-variant-numeric:tabular-nums; }
.ring-lbl { font-size:10px; fill:var(--aui-ink-muted); }
.meta-col { flex:1; display:flex; flex-direction:column; gap:8px; min-width:150px; }
.badge-row { display:flex; flex-wrap:wrap; gap:6px; }
.pill { font-size:10.5px; padding:2px 8px; border-radius:999px; background:var(--aui-bg); border:1px solid var(--aui-border); color:var(--aui-ink-secondary); font-weight:600; }
.pill.accent { background:var(--aui-accent-soft); color:var(--aui-accent); border-color:transparent; }
.bar-wrap { display:flex; flex-direction:column; gap:4px; }
.bar-head { display:flex; justify-content:space-between; font-size:11px; color:var(--aui-ink-secondary); font-variant-numeric:tabular-nums; }
.bar-track { height:8px; border-radius:999px; overflow:hidden; display:flex; background:var(--aui-border); }
.bar-meat { background:var(--aui-accent); transition:width 0.2s ease; }
.bar-side { background:#10b981; transition:width 0.2s ease; }
.dots-row { font-size:11px; color:var(--aui-ink-muted); font-variant-numeric:tabular-nums; }
.preset-col { display:flex; flex-direction:column; gap:6px; min-width:128px; justify-content:center; border-left:1px dashed var(--aui-border); padding-left:12px; }
.preset-title { font-size:10.5px; font-weight:600; color:var(--aui-ink-muted); }
.preset-btn { font-size:11px; font-weight:600; padding:6px 10px; border-radius:8px; border:1px solid var(--aui-border); background:var(--aui-bg); color:var(--aui-ink); text-align:left; transition:all 0.15s; }
.preset-btn:hover { border-color:var(--aui-accent); color:var(--aui-accent); background:var(--aui-accent-soft); }`,
  js: `window.__AUI_RENDER__ = function(ctx) {
  var st = ctx.state || {};
  var g = Math.max(2, Math.min(16, Math.round(Number(st.guestCount || 6))));
  var style = String(st.cookingStyle || "skewer");
  var app = String(st.appetiteLevel || "regular");
  var sidePct = Math.max(20, Math.min(50, Math.round(Number(st.sideDishRatio || 30))));
  var basePerPerson = app === "light" ? 220 : app === "feast" ? 450 : 320;
  var mult = style === "rack" ? 1.25 : style === "airfryer" ? 1.05 : 1.0;
  var totalLambG = Math.round(g * basePerPerson * mult);
  var totalKgNum = totalLambG / 1000;
  var totalKg = totalKgNum.toFixed(2);
  var fillRatio = Math.min(1, totalKgNum / 7.5);
  var ring = document.getElementById("meat-ring");
  if (ring) ring.setAttribute("stroke-dashoffset", String((276.46 * (1 - fillRatio)).toFixed(1)));
  var styleName = style === "rack" ? "烤羊排" : style === "airfryer" ? "空气炸锅" : "炭烤串";
  var styleDetail = style === "rack" ? "带骨羊肋排 · 200°C 28分钟" : style === "airfryer" ? "去骨腿肉块 · 200°C 11分钟" : "炭火羊肉串 · 4:1 肥瘦";
  var heat = style === "rack" ? "烤箱 190→210°C" : style === "airfryer" ? "炸锅 200°C" : "炭火 220°C";
  var mainEl = document.getElementById("ring-main");
  var subEl = document.getElementById("ring-sub");
  if (mainEl) mainEl.textContent = totalKg + " kg";
  if (subEl) subEl.textContent = g + " 人" + styleName;
  var sp = document.getElementById("style-pill");
  var hp = document.getElementById("heat-pill");
  if (sp) sp.textContent = styleDetail;
  if (hp) hp.textContent = heat;
  var meatPct = 100 - sidePct;
  var rt = document.getElementById("ratio-txt");
  if (rt) rt.textContent = meatPct + "% / " + sidePct + "%";
  var mb = document.getElementById("meat-bar");
  var sb = document.getElementById("side-bar");
  if (mb) mb.style.width = meatPct + "%";
  if (sb) sb.style.width = sidePct + "%";
  var yieldTxt = style === "rack"
    ? (Math.max(4, Math.round(totalLambG / 160)) + " 根肋排")
    : style === "airfryer"
      ? (g + " 份肉块")
      : (Math.round(totalLambG / 35) + " 串肉");
  var dr = document.getElementById("skewer-dots");
  if (dr) dr.textContent = "预计产出约 " + yieldTxt + " · 盐 " + Math.round(totalKgNum * 12) + "g · 孜然 " + Math.round(totalKgNum * 18) + "g";

  if (!window.__auiLambBound) {
    window.__auiLambBound = true;
    var btns = document.querySelectorAll(".preset-btn");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function(ev) {
        var el = ev.currentTarget;
        ctx.patchState({
          guestCount: Number(el.getAttribute("data-g")),
          cookingStyle: el.getAttribute("data-s"),
          appetiteLevel: el.getAttribute("data-a")
        });
      });
    }
  }
};`,
};

const TAX_CLIFF_SLOT: CustomSlotPayload = {
  title: "年终奖税率跳档临界标尺（路线 B 定制槽位）",
  subtitle: "直观标注 3.6万 / 14.4万 / 30万 单独计税跳档悬崖，点选临界值即可实时试算税差",
  placement: "hero_top",
  heightPx: 205,
  boundStateKeys: ["bonusAmount", "annualSalary"],
  designConcept: "以税率阶梯刻度标尺凸显“多发 1 元多缴数千税”的断崖效应",
  html: `<div class="tax-box">
  <div class="tax-head">
    <div><span class="tag">单独计税税率刻度</span><strong id="tax-status" class="status">当前年终奖 12.0 万（10% 档）</strong></div>
    <div class="chips">
      <button type="button" class="chip" data-b="36000">3.6万临界</button>
      <button type="button" class="chip" data-b="144000">14.4万临界</button>
      <button type="button" class="chip" data-b="150000">15万跳档!</button>
    </div>
  </div>
  <div class="ruler">
    <div class="seg s1">3%</div><div class="seg s2">10%</div><div class="seg s3">20%</div><div class="seg s4">25%+</div>
    <div id="cursor" class="cursor" style="left:36%"><span id="cursor-lbl">12万</span></div>
  </div>
  <div class="ticks"><span>0</span><span>3.6万</span><span>14.4万 (临界)</span><span>30万 (临界)</span><span>50万</span></div>
</div>`,
  css: `.tax-box { background:var(--aui-surface); border:1px solid var(--aui-border); border-radius:12px; padding:14px; display:flex; flex-direction:column; gap:12px; }
.tax-head { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; }
.tag { font-size:10.5px; padding:2px 8px; border-radius:999px; background:var(--aui-accent-soft); color:var(--aui-accent); font-weight:600; margin-right:8px; }
.status { font-size:13px; color:var(--aui-ink); font-variant-numeric:tabular-nums; }
.chips { display:flex; gap:6px; }
.chip { font-size:11px; font-weight:600; padding:4px 9px; border-radius:8px; border:1px solid var(--aui-border); background:var(--aui-bg); color:var(--aui-ink); }
.chip:hover { border-color:var(--aui-accent); color:var(--aui-accent); }
.ruler { position:relative; display:flex; height:28px; border-radius:8px; overflow:visible; margin-top:16px; }
.seg { display:flex; align-items:center; justify-content:center; font-size:10.5px; font-weight:700; color:#fff; }
.s1 { width:10%; background:#10b981; border-radius:8px 0 0 8px; }
.s2 { width:22%; background:#3b82f6; }
.s3 { width:30%; background:#f59e0b; }
.s4 { width:38%; background:#ef4444; border-radius:0 8px 8px 0; }
.cursor { position:absolute; top:-20px; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; transition:left 0.2s ease; }
.cursor span { font-size:10px; font-weight:700; background:var(--aui-ink); color:#fff; padding:1px 6px; border-radius:6px; white-space:nowrap; }
.cursor::after { content:""; width:2px; height:32px; background:var(--aui-ink); }
.ticks { display:flex; justify-content:space-between; font-size:10px; color:var(--aui-ink-muted); font-variant-numeric:tabular-nums; }`,
  js: `window.__AUI_RENDER__ = function(ctx) {
  var st = ctx.state || {};
  var bonus = Number(st.bonusAmount || 120000);
  var wan = (bonus / 10000).toFixed(1);
  var rate = bonus <= 36000 ? "3%" : bonus <= 144000 ? "10%" : bonus <= 300000 ? "20%" : "25%+";
  var warn = (bonus > 36000 && bonus <= 39000) || (bonus > 144000 && bonus <= 160000) || (bonus > 300000 && bonus <= 330000);
  var status = document.getElementById("tax-status");
  if (status) status.textContent = "年终奖 " + wan + " 万 · 单独计税 " + rate + " 档" + (warn ? " ⚠️ 处于跳档陷阱区" : "");
  var pct = Math.max(2, Math.min(98, (bonus / 500000) * 100));
  var cur = document.getElementById("cursor");
  var lbl = document.getElementById("cursor-lbl");
  if (cur) cur.style.left = pct.toFixed(1) + "%";
  if (lbl) lbl.textContent = wan + "万";
  if (!window.__auiTaxBound) {
    window.__auiTaxBound = true;
    var btns = document.querySelectorAll(".chip");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function(ev) {
        ctx.patchState({ bonusAmount: Number(ev.currentTarget.getAttribute("data-b")) });
      });
    }
  }
};`,
};

const DALI_TRIP_SLOT: CustomSlotPayload = {
  title: "洱海 4 日行程情绪与预算水位仪（路线 B 定制槽位）",
  subtitle: "实时感知 5 人预算结余水位，点击每日节点可与宿主时间轴和 2D 洱海地图同步切换",
  placement: "hero_top",
  heightPx: 200,
  boundStateKeys: ["activeDay", "hotelTier", "budgetPerPerson"],
  designConcept: "以预算水位胶囊 + 4 日环湖视觉卡片实现双向跨组件联动",
  html: `<div class="dali-bar">
  <div class="dali-gauge">
    <div class="dali-kicker">5 人预算健康度</div>
    <div id="dali-val" class="dali-big">结余充足</div>
    <div class="meter"><div id="dali-fill" class="meter-fill" style="width:76%"></div></div>
    <div id="dali-sub" class="dali-sub">海景精品 · 人均 ¥3,500</div>
  </div>
  <div class="day-grid">
    <button type="button" class="day-card" data-d="day1"><strong>D1</strong><span>古城破冰</span></button>
    <button type="button" class="day-card" data-d="day2"><strong>D2</strong><span>环海西线</span></button>
    <button type="button" class="day-card" data-d="day3"><strong>D3</strong><span>苍山喜洲</span></button>
    <button type="button" class="day-card" data-d="day4"><strong>D4</strong><span>双廊返程</span></button>
  </div>
</div>`,
  css: `.dali-bar { display:flex; gap:14px; align-items:center; justify-content:space-between; flex-wrap:wrap; background:var(--aui-surface); border:1px solid var(--aui-border); border-radius:12px; padding:14px; }
.dali-gauge { min-width:190px; flex:1; display:flex; flex-direction:column; gap:6px; }
.dali-kicker { font-size:10.5px; color:var(--aui-ink-muted); font-weight:600; }
.dali-big { font-size:16px; font-weight:700; color:var(--aui-ink); font-variant-numeric:tabular-nums; }
.meter { height:8px; background:var(--aui-border); border-radius:999px; overflow:hidden; }
.meter-fill { height:100%; background:var(--aui-accent); transition:width 0.25s ease, background 0.25s ease; }
.dali-sub { font-size:11px; color:var(--aui-ink-secondary); }
.day-grid { display:grid; grid-template-columns:repeat(4, minmax(68px, 1fr)); gap:8px; }
.day-card { display:flex; flex-direction:column; align-items:flex-start; gap:2px; padding:9px 10px; border-radius:10px; border:1px solid var(--aui-border); background:var(--aui-bg); color:var(--aui-ink); transition:all 0.15s; }
.day-card strong { font-size:12px; }
.day-card span { font-size:10.5px; color:var(--aui-ink-muted); }
.day-card.active { background:var(--aui-accent); border-color:var(--aui-accent); color:#fff; }
.day-card.active span { color:rgba(255,255,255,0.85); }`,
  js: `window.__AUI_RENDER__ = function(ctx) {
  var st = ctx.state || {};
  var day = String(st.activeDay || "day1");
  var tier = String(st.hotelTier || "seaview");
  var budget = Number(st.budgetPerPerson || 3500);
  var tierFactor = tier === "luxury" ? 1.32 : tier === "cozy" ? 0.8 : 1.0;
  var hotelTotal = Math.round(6200 * tierFactor);
  var diningTotal = Math.round(4500 * (tier === "luxury" ? 1.18 : 1));
  var estimatedTotal = hotelTotal + diningTotal + 3600 + 2200;
  var totalBudget = budget * 5;
  var totalDiff = totalBudget - estimatedTotal;
  var ratio = Math.max(8, Math.min(100, Math.round((estimatedTotal / Math.max(1, totalBudget)) * 100)));
  var valEl = document.getElementById("dali-val");
  var fillEl = document.getElementById("dali-fill");
  var subEl = document.getElementById("dali-sub");
  var tierZh = tier === "luxury" ? "奢享设计民宿" : tier === "cozy" ? "舒享古城客栈" : "洱海海景精品";
  if (valEl) valEl.textContent = totalDiff >= 0 ? "5人结余 ¥" + totalDiff.toLocaleString("zh-CN") : "超出预算 ¥" + Math.abs(totalDiff).toLocaleString("zh-CN");
  if (fillEl) {
    fillEl.style.width = ratio + "%";
    fillEl.style.background = totalDiff >= 0 ? "#10b981" : "#ef4444";
  }
  if (subEl) subEl.textContent = tierZh + " · 方案预估 ¥" + estimatedTotal.toLocaleString("zh-CN") + "（占预算 " + ratio + "%）";
  var cards = document.querySelectorAll(".day-card");
  for (var i = 0; i < cards.length; i++) {
    var d = cards[i].getAttribute("data-d");
    cards[i].classList.toggle("active", d === day);
  }
  if (!window.__auiDaliBound) {
    window.__auiDaliBound = true;
    for (var j = 0; j < cards.length; j++) {
      cards[j].addEventListener("click", function(ev) {
        ctx.patchState({ activeDay: ev.currentTarget.getAttribute("data-d") });
      });
    }
  }
};`,
};

export function resolveMockCustomSlot(
  userPrompt: string,
  intent: IntentResult,
  widgetPlan: WidgetPlanResult,
): CustomSlotPayload {
  const combined = `${userPrompt} ${intent.taskTitle} ${intent.taskDomain}`;
  if (/烤羊肉|羊肉串|羊排/.test(combined)) {
    return LAMB_BBQ_SLOT;
  }
  if (/年终奖|个税|单独计税/.test(combined)) {
    return TAX_CLIFF_SLOT;
  }
  if (/大理|洱海/.test(combined)) {
    return DALI_TRIP_SLOT;
  }

  const stateKeys = widgetPlan.stateModel.map((s) => s.key);
  const title = `${intent.taskTitle} · 交互仪表槽位（路线 B）`;
  return {
    title: title.slice(0, 48),
    subtitle: "右轨独立定制代码沙箱组件，与宿主状态及左轨动态算力实时双向同步",
    placement: "hero_top",
    heightPx: 195,
    boundStateKeys: stateKeys,
    designConcept: "以实时状态读数卡片 + 环形活跃度指示增强领域直观感知",
    html: `<div class="gen-slot">
  <div class="gen-head">
    <span class="gen-badge">路线 B · 隔离沙箱定制槽位</span>
    <span id="gen-count" class="gen-meta">实时状态同步中</span>
  </div>
  <div id="gen-grid" class="gen-grid"></div>
</div>`,
    css: `.gen-slot { background:var(--aui-surface); border:1px solid var(--aui-border); border-radius:12px; padding:14px; display:flex; flex-direction:column; gap:10px; }
.gen-head { display:flex; justify-content:space-between; align-items:center; gap:8px; }
.gen-badge { font-size:10.5px; font-weight:700; padding:2px 8px; border-radius:999px; background:var(--aui-accent-soft); color:var(--aui-accent); }
.gen-meta { font-size:11px; color:var(--aui-ink-muted); font-variant-numeric:tabular-nums; }
.gen-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(110px, 1fr)); gap:8px; }
.gen-item { background:var(--aui-bg); border:1px solid var(--aui-border); border-radius:9px; padding:8px 10px; }
.gen-k { font-size:10px; color:var(--aui-ink-muted); }
.gen-v { font-size:14px; font-weight:700; color:var(--aui-ink); margin-top:2px; font-variant-numeric:tabular-nums; }`,
    js: `window.__AUI_RENDER__ = function(ctx) {
  var st = ctx.state || {};
  var keys = Object.keys(st);
  var cnt = document.getElementById("gen-count");
  var grid = document.getElementById("gen-grid");
  if (!grid) return;
  if (cnt) cnt.textContent = keys.length > 0 ? ("已绑定 " + keys.length + " 个实时状态键") : "纯展示定制视觉卡片";
  grid.innerHTML = "";
  var list = keys.length > 0 ? keys.slice(0, 4) : ["mode"];
  for (var i = 0; i < list.length; i++) {
    var k = list[i];
    var card = document.createElement("div");
    card.className = "gen-item";
    var kEl = document.createElement("div");
    kEl.className = "gen-k";
    kEl.textContent = k === "mode" ? "渲染通道" : k;
    var vEl = document.createElement("div");
    vEl.className = "gen-v";
    vEl.textContent = k === "mode" ? "Sandboxed HTML5" : String(st[k]);
    card.appendChild(kEl);
    card.appendChild(vEl);
    grid.appendChild(card);
  }
};`,
  };
}
