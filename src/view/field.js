// The football field: a green pitch where the yard lines are share prices.
// Plain positioned elements rather than SVG, so the text wraps, zooms and
// translates like any other text. The marks are hidden from screen readers;
// the table underneath says the same thing.
import { isNum } from "../valuation.js";
import { fieldScale } from "../fieldmodel.js";
import { fragilityText } from "../fragility.js";
import { evSelect, usefulViews } from "./evswitch.js";
import { h } from "./dom.js";

const at = (scale, v) => `${scale.at(v).toFixed(3)}%`;

export function field(ctx, rows) {
  const { L, code, target } = ctx;
  const market = target.market || {};
  const scale = fieldScale(rows, market, innerWidth < 700 ? 3 : 7);
  return h("section", { class: "pitch", "aria-labelledby": "ff-h" },
    h("div", { class: "wrap" },
      h("div", { class: "pitch-head" },
        h("h2", { id: "ff-h" }, L("ff_title")),
        h("p", null, L("ff_sub", { name: ctx.short(code) }))),
      roster(ctx),
      scale && chart(ctx, rows, scale, market),
      legend(ctx),
      fragility(ctx, rows),
      asTable(ctx, rows)));
}

// ---------- who is on the pitch ----------
function roster(ctx) {
  const { L, state } = ctx;
  const shown = [...new Set([...state.defaults, ...state.peers])].filter((c) => c !== ctx.code);
  const spot = (code) => ({ mouseenter: () => spotlight(code), mouseleave: () => spotlight(null), focusin: () => spotlight(code), focusout: () => spotlight(null) });
  const others = Object.entries(state.universe.sectors).map(([, sector]) => {
    const codes = Object.keys(sector.companies).filter((c) => ctx.company(c) && c !== ctx.code && !shown.includes(c));
    return codes.length ? h("optgroup", { label: ctx.lang === "ja" ? sector.name_ja : sector.name_en }, codes.map((c) => h("option", { value: c }, ctx.name(c)))) : null;
  });
  const changed = state.peers.length !== state.defaults.length || state.peers.some((c) => !state.defaults.includes(c));
  return h("fieldset", { class: "roster" },
    h("legend", null, L("peers")),
    shown.map((c) => {
      const has = !!ctx.company(c);
      return h("label", { class: "player", on: spot(c) },
        h("input", { type: "checkbox", checked: has && state.peers.includes(c), disabled: !has, "data-k": `peer-${c}`, on: { change: () => ctx.actions.toggle(c) } }),
        h("span", null, ctx.short(c), has ? null : ` (${L("not_fetched")})`));
    }),
    h("div", { class: "roster-more" }, h("label", { class: "adder" }, h("span", null, L("add_peer")),
      h("select", { "data-k": "adder", on: { change: (e) => e.target.value && ctx.actions.toggle(e.target.value) } }, h("option", { value: "" }, L("add_peer_none")), others)),
      evSelect(ctx),
      changed && h("button", { type: "button", class: "plain", "data-k": "reset", on: { click: () => ctx.actions.resetPeers() } }, L("reset_peers"))),
    h("p", { class: "hint" }, L("peers_hint")));
}

/** Pick one company out in every row at once. */
function spotlight(code) {
  const grid = document.querySelector(".grid");
  if (!grid) return;
  grid.classList.toggle("spot", !!code);
  grid.querySelectorAll(".mark").forEach((m) => m.classList.toggle("on", m.dataset.code === code));
}

// ---------- the chart ----------
export function chart(ctx, rows, scale, market) {
  const { L } = ctx;
  const lines = scale.ticks.map((v, i) => {
    const next = scale.ticks[i + 1] ?? scale.max;
    return [
      i % 2 === 0 && h("i", { class: "stripe", css: { left: at(scale, v), width: `${scale.at(next) - scale.at(v)}%` } }),
      h("i", { class: "yard", css: { left: at(scale, v) } }),
      h("span", { class: scale.at(v) < 4 ? "yard-n first" : scale.at(v) > 96 ? "yard-n last" : "yard-n", css: { left: at(scale, v) } }, ctx.price(v)),
    ];
  });
  const side = isNum(market.price) ? (scale.at(market.price) > 75 ? "left" : scale.at(market.price) < 12 ? "right" : "") : "";
  const today = isNum(market.price) && h("div", { class: "today-line", "data-flip": "today", css: { left: at(scale, market.price) } },
    h("span", { class: side }, L("today", { price: ctx.price(market.price) })));
  const grid = h("div", { class: "grid" },
    h("div", { class: "turf", "aria-hidden": "true" }, lines, today),
    rows.map((r) => (r.ok ? methodRow(ctx, r, scale, market.price) : skippedRow(ctx, r))),
    isNum(market.low_52w) && isNum(market.high_52w) && rangeRow(ctx, market, scale));
  requestAnimationFrame(() => placeLabels(grid));
  return grid;
}

const label = (ctx, method) => h("div", { class: "row-l" }, h("b", null, ctx.L(method)), h("span", null, ctx.L(`gloss_${method}`)));

function gapText(ctx, price, mid) {
  if (!isNum(price) || !(mid > 0)) return "";
  const gap = price / mid - 1;
  if (Math.abs(gap) < 0.005) return ctx.L("gap_same");
  if (gap >= 2) return ctx.L("gap_times", { x: (gap + 1).toFixed(gap < 9 ? 1 : 0) });
  return ctx.L(gap > 0 ? "gap_above" : "gap_below", { pct: ctx.pct(Math.abs(gap), 0) });
}

function methodRow(ctx, r, scale, price) {
  const span = (a, b) => ({ left: at(scale, a), width: `${Math.max(0.3, scale.at(b) - scale.at(a))}%` });
  const priced = r.marks.map((m) => m.price);
  return h("div", { class: "row" },
    label(ctx, r.method),
    h("div", { class: "row-p", "aria-hidden": "true" },
      h("i", { class: "span-all", css: span(Math.min(...priced), Math.max(...priced)) }),
      h("i", { class: "bar", "data-flip": `bar-${r.method}`, "data-stretch": "1", css: span(r.low, r.high) }),
      r.loo && h("i", { class: "loo", "data-flip": `loo-${r.method}`, "data-stretch": "1", css: span(r.loo.low, r.loo.high) }),
      h("i", { class: "mid", "data-flip": `mid-${r.method}`, css: { left: at(scale, r.mid) } }),
      r.marks.map((m) => mark(ctx, m, r.method, scale))),
    h("div", { class: "row-v" }, h("b", null, ctx.implied(r.method, ctx.price(r.mid))), h("span", null, gapText(ctx, price, r.mid))));
}

function mark(ctx, m, method, scale) {
  const cls = ["mark", m.negative && "neg", scale.beyond(m.price) && "off"].filter(Boolean).join(" ");
  const tip = `${ctx.name(m.code)}: ${ctx.x(m.multiple)}${m.negative ? "" : `, ${ctx.price(m.price)}`}`;
  return h("span", {
    class: cls, title: tip, "data-code": m.code, "data-flip": `${method}-${m.code}`, css: { left: at(scale, m.price) },
    on: { mouseenter: () => spotlight(m.code), mouseleave: () => spotlight(null), click: () => ctx.actions.trace({ kind: "company", code: m.code, key: method }) },
  }, h("em", null, ctx.short(m.code), scale.beyond(m.price) && ` ${ctx.price(m.price)}`)); // off the chart: say how far
}

/** Names over the dots, but only where they fit: ends first, then the rest. */
export function placeLabels(grid) {
  const line = grid.querySelector(".today-line")?.getBoundingClientRect();
  grid.querySelectorAll(".row-p").forEach((row) => {
    const marks = [...row.querySelectorAll(".mark")];
    const box = row.getBoundingClientRect();
    marks.forEach((m) => { m.classList.remove("named"); m.firstChild.style.removeProperty("--shift"); });
    const taken = [];
    const order = [marks[0], marks.at(-1), ...marks.slice(1, -1)].filter((m, i, all) => m && all.indexOf(m) === i);
    for (const m of order) {
      const c = m.getBoundingClientRect(), mid = c.left + c.width / 2, w = m.firstChild.scrollWidth;
      let left = Math.min(Math.max(mid - w / 2, box.left), box.right - w);
      // step aside rather than let the yellow line run through a name
      if (line && left < line.right + 4 && left + w > line.left - 4) left = mid <= line.left + 2 ? line.left - 5 - w : line.right + 5;
      if (left < box.left - 1 || left + w > box.right + 1) continue;
      if (taken.some(([a, b]) => left < b + 8 && left + w > a - 8)) continue;
      taken.push([left, left + w]);
      m.firstChild.style.setProperty("--shift", `${left - (mid - w / 2)}px`);
      m.classList.add("named");
    }
  });
}

function skippedRow(ctx, r) {
  return h("div", { class: "row skipped" }, label(ctx, r.method),
    h("p", { class: "row-why" }, ctx.L(`skip_${r.reason}`, { name: ctx.short(ctx.code) })));
}

function rangeRow(ctx, market, scale) {
  return h("div", { class: "row" }, label(ctx, "52w"),
    h("div", { class: "row-p", "aria-hidden": "true" },
      h("i", { class: "year", css: { left: at(scale, market.low_52w), width: `${Math.max(0.3, scale.at(market.high_52w) - scale.at(market.low_52w))}%` } })),
    h("div", { class: "row-v range" }, h("b", null, ctx.num(ctx.code, "low_52w"), " – ", ctx.num(ctx.code, "high_52w"))));
}

function legend(ctx) {
  const item = (cls, key) => h("li", null, h("i", { class: `key ${cls}` }), ctx.L(key));
  return h("ul", { class: "legend", "aria-hidden": "true" },
    item("k-dot", "lg_dot"), item("k-bar", "lg_bar"), item("k-mid", "lg_mid"), item("k-loo", "lg_loo"), item("k-today", "lg_today"), item("k-neg", "lg_neg"));
}

// How much rests on the choice of peers, one measure at a time. The answer comes
// from trying every possible peer set (src/fragility.js), not from a feeling.
const CARE = { autos: "care_autos", trading: "care_trading" };
function fragility(ctx, rows) {
  const { L } = ctx, care = CARE[ctx.state.sector];
  // measures with the same answer share a line
  const said = new Map();
  for (const r of rows.filter((x) => x.fragile)) {
    const text = fragilityText(r.fragile, ctx.lang, ctx.short);
    said.set(text, [...(said.get(text) || []), L(r.method)]);
  }
  return h("div", { class: "fragile" },
    h("h3", null, L("fr_title")),
    said.size > 0 && h("dl", null, [...said].map(([text, methods]) => h("div", null, h("dt", null, methods.join(ctx.lang === "ja" ? "、" : ", ")), h("dd", null, text)))),
    alike(ctx),
    care && ctx.state.ev !== "industrial" && h("p", { class: "care" }, L(care), " ",
      usefulViews(ctx).includes("industrial") && h("button", { type: "button", class: "n", "data-k": "care-ev", on: { click: () => ctx.actions.ev("industrial") } }, L("care_do"))));
}

/** How different the default peers are in size, margins and debt (data/peers.json). */
function alike(ctx) {
  const { state, L } = ctx;
  if (state.peers.some((c) => !state.defaults.includes(c))) return null; // the notes are about the default group
  const notes = (state.likeness?.sectors?.[state.sector]?.notes || []).map((n) => n[ctx.lang] || n.en).filter(Boolean);
  return notes.length ? h("div", { class: "alike" }, h("h3", null, L("alike_title")), h("ul", null, notes.map((n) => h("li", null, n)))) : null;
}

function asTable(ctx, rows) {
  const { L } = ctx;
  const head = ["th_measure", "th_n", "th_mid_multiple", "th_low", "th_mid", "th_high", "th_loo"];
  const why = (r) => h("td", { colspan: "6", class: "why" }, L(`skip_${r.reason}`, { name: ctx.short(ctx.code) }));
  const cells = (r) => [
    r.stats.n, ctx.stat(r.method, ctx.x(r.stats.median)), ctx.price(r.low), ctx.implied(r.method, ctx.price(r.mid)), ctx.price(r.high),
    r.loo ? `${ctx.price(r.loo.low)} – ${ctx.price(r.loo.high)}` : "—",
  ].map((v) => h("td", null, v));
  const table = h("table", null,
    h("thead", null, h("tr", null, head.map((k) => h("th", { scope: "col" }, L(k))))),
    h("tbody", null, rows.map((r) => h("tr", null, h("th", { scope: "row" }, L(r.method)), r.ok ? cells(r) : why(r)))));
  return h("details", { class: "twin", "data-k": "twin" }, h("summary", null, L("as_table")),
    h("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": L("as_table") }, table));
}
