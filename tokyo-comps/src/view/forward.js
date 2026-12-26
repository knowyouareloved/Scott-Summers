// The year ahead: what the company is likely to sell and earn next year, how sure that is, and
// what today's price is a multiple of then. The answer comes first, its record right after it,
// then three small plots, then the multiples. src/forward.js decides what may be shown at all.
import { isNum, niceTicks } from "../valuation.js";
import { FORWARD, TARGETS, MEASURES, SLACK, forwardView, pastOf, forwardMultiple, peerForward, forwardPrices, timesInTen } from "../forward.js";
import { valueOf } from "../trace.js";
import { h, s } from "./dom.js";
import "../words-forward.js";
import "./forwardtrace.js";

const RESEARCH = "https://github.com/knowyouareloved/Scott-Summers/blob/main/tokyo-comps/docs/RESEARCH.md";
export const show = (ctx, target, v) => (target === "operating_margin" ? ctx.pct(v) : ctx.yen(v));
export const methodName = (ctx, id) => { const m = ctx.state.forward?.methods?.[id]; return m ? (ctx.lang === "ja" ? m.name_ja : m.name_en) : id; };
/** A number that opens where it comes from (src/view/forwardtrace.js). */
const opens = (ctx, spec, text, k) => h("button", { type: "button", class: "n", "data-k": k, "aria-haspopup": "dialog", on: { click: () => ctx.actions.trace(spec) } }, text);
/** Why there is no forecast. A reason this page has no words for gets the general one. */
const why = (ctx, reason, target, record) => {
  const key = `fw_no_${reason}`, level = ctx.state.forward?.level ?? 0.8;
  const text = ctx.L(key, { name: ctx.short(ctx.code), n: record?.n, inside: record?.inside, mid: record && show(ctx, target, record.mid), share: record && held(record), aim: timesInTen(level), floor: `${Math.round((level - SLACK) * 100)}%` });
  return text === key ? ctx.L("fw_no_not_covered", { name: ctx.short(ctx.code) }) : text;
};
/** A count as a share, to one decimal as the paper prints it: 563 of 799 is 70.5%. */
const held = ({ inside, n }) => `${((inside / n) * 100).toFixed(1)}%`;
/** Between two sentences: a space in English, nothing in Japanese. */
const gap = (ctx) => (ctx.lang === "ja" ? "" : " ");
/** Two ends of a range, each kept whole; the line may only break between them. */
const span = (ctx, a, b) => h("span", { class: "fw-span" }, h("span", null, a, ctx.lang === "ja" ? "〜" : " –"), ctx.lang === "ja" ? "" : " ", h("span", null, b));

/** Today in UTC; the tests pin it. */
export const now = (ctx) => ctx.state.today ?? new Date().toISOString().slice(0, 10);

export function forward(ctx) {
  const { L, state, code } = ctx;
  const view = forwardView(state.forward, code, state.sector, ctx.target.fiscal_year_end, now(ctx));
  const head = (...rest) => h("div", { class: "split-text" }, h("h2", { id: "fw-h" }, L("fw_title")), rest);
  const more = h("p", null, h("a", { href: RESEARCH }, L("fw_link")));
  const section = (...kids) => h("section", { class: "wrap forward", "aria-labelledby": "fw-h" }, kids);
  if (!view.ok) return section(h("div", { class: "split" }, head(h("p", null, L("fw_sub"))), h("div", { class: "split-main fw-none" }, h("p", { class: "fw-say" }, L(view.targets?.revenue.record ? "fw_none_range" : "fw_none")), h("p", null, why(ctx, view.reason, "revenue", view.targets?.revenue.record)), more)));
  return section(
    (view.synthetic || view.stale) && h("p", { class: "fw-flag", role: "note" }, L(view.synthetic ? "fw_synthetic" : "fw_stale", { date: ctx.date(view.base) })),
    h("div", { class: "split" }, head(h("p", null, L("fw_sub"))), h("div", { class: "split-main" }, answer(ctx, view), record(ctx, view))),
    h("div", { class: "fw-plots" }, TARGETS.map((t) => plotBox(ctx, view, t))),
    TARGETS.some((t) => pastOf(view, t).some((p) => p.breaks)) && h("p", { class: "note fw-after" }, L("fw_break")),
    h("ul", { class: "legend" }, [["k-past", "fw_lg_past"], ["k-f50", "fw_lg_half"], ["k-f80", "fw_lg_likely"], ["k-same", "fw_lg_same"]].map(([k, text]) => h("li", null, h("i", { class: `key ${k}`, "aria-hidden": "true" }), L(text, { odds: timesInTen(view.level) })))),
    twin(ctx, view),
    multiples(ctx, view),
    more);
}

// ---------- the answer and its record ----------
function answer(ctx, view) {
  const { L } = ctx, t = view.lead, step = view.targets[t].steps[0], past = pastOf(view, t).at(-1);
  const spec = { kind: "forecast", target: t, h: step.h };
  return h("div", null,
    h("p", { class: "fw-say" }, L(`fw_t_${t}`), h("small", null, L("fw_year", { date: ctx.date(step.fy_end) }))),
    h("p", { class: "fw-big" }, opens(ctx, spec, span(ctx, show(ctx, t, step.q10), show(ctx, t, step.q90)), "fw-lead")),
    h("p", null, L("fw_odds", { odds: timesInTen(view.level), mid: show(ctx, t, step.q50) }), gap(ctx), past && L("fw_last", { v: show(ctx, t, past.value), date: ctx.date(past.fy_end) }), gap(ctx),
      t !== "operating_income" && why(ctx, view.targets.operating_income.reason, "operating_income", view.targets.operating_income.record)));
}

/** How earlier ranges did. It is never folded away: a range without it is decoration. */
function record(ctx, view) {
  const { L } = ctx, t = view.lead, r = view.targets[t].steps[0].record;
  return h("div", { class: "fw-record" }, h("h3", null, L("fw_rec_title")), recordText(ctx, t, r, view).map((text) => h("p", null, text)));
}

export function recordText(ctx, target, r, view) {
  const { L } = ctx, off = (v) => (target === "operating_margin" ? L("fw_points", { v: (v * 100).toFixed(1) }) : L("fw_of_sales", { v: ctx.pct(v) }));
  const who = L(r.own ? "fw_who_sector" : "fw_who_all");
  return [
    // the same sentence as the Spendscape card's for the same case; the rule itself is unchanged
    r.far ? L("fw_rec_far", { inside: r.inside, n: r.n, pct: held(r), aim: timesInTen(view.level), all_inside: r.overall.inside, all_n: r.overall.n, share: held(r.overall) })
    : L("fw_rec_held", { inside: r.inside, n: r.n, who, aim: timesInTen(view.level) }) + (r.own && r.overall.n > r.n ? gap(ctx) + L("fw_rec_all", { inside: r.overall.inside, n: r.overall.n, share: held(r.overall) }) : "")
      // a sector's own count may look fine, or far worse: the reader is told which count decides, and why
      + (r.low ? gap(ctx) + L(r.own && r.overall.n > r.n ? "fw_rec_rule" : "fw_rec_low") : ""),
    isNum(r.miss) && isNum(r.baselineMiss) && `${L("fw_rec_miss", { miss: off(r.miss), base: off(r.baselineMiss) })}${gap(ctx)}${L(view.targets[target].kept ? "fw_rec_better" : "fw_rec_worse")}`,
    isNum(r.years) && L("fw_rec_years", { years: r.years }),
  ].filter(Boolean);
}

// ---------- three small plots ----------
function plotBox(ctx, view, target) {
  const { L } = ctx, f = view.targets[target], past = pastOf(view, target), last = past.at(-1), next = f.ok ? f.steps[0] : null;
  const figure = h("div", { class: "fade fw-plot" });
  if (past.length || f.ok) {
    const draw = () => figure.replaceChildren(plot(ctx, view, target, past, f.ok ? f.steps : [], Math.max(240, figure.clientWidth || 380)));
    draw();
    requestAnimationFrame(draw);
    ctx.actions.onResize(draw);
  }
  return h("figure", { class: "fw-box" },
    h("figcaption", null, h("b", null, L(`fw_t_${target}`)), h("span", null, last && show(ctx, target, last.value), next && [" → ", span(ctx, show(ctx, target, next.q10), show(ctx, target, next.q90))])),
    figure,
    !f.ok && h("p", { class: "note" }, f.record ? null : [L("fw_none"), gap(ctx)], why(ctx, f.reason, target, f.record)));
}

let pen = null;
/** How wide a word is in the page's own font, whichever one the visitor has. */
function widthOf(text, size = 14) {
  pen ??= document.createElement("canvas").getContext?.("2d") ?? { measureText: (x) => ({ width: x.length * 9 }) };
  if (globalThis.getComputedStyle && document.body) pen.font = `${size}px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}

function plot(ctx, view, target, past, steps, W) {
  const { L } = ctx, H = 220, name = `${L(`fw_t_${target}`)}${view.synthetic ? ` (${L("fw_made_up")})` : ""}`;
  const values = [0, ...past.map((p) => p.value), ...steps.flatMap((f) => [f.q10, f.q90])];
  const min = Math.min(...values), max = Math.max(...values), room = (max - min) * 0.08 || 1, lo = min < 0 ? min - room : 0, hi = max + room;
  const ticks = niceTicks(lo, hi, 4), words = ticks.map((v) => (v === 0 ? "0" : target === "operating_margin" ? `${v < 0 ? "−" : ""}${+Math.abs(v * 100).toFixed(1)}%` : ctx.yen(v).replace(/\.0(?=\D)/, "")));
  const m = { l: Math.ceil(Math.max(...words.map((w) => widthOf(w)))) + 10, r: 6, t: 12, b: 34 };
  const Y = (v) => H - m.b - ((v - lo) / (hi - lo)) * (H - m.b - m.t);
  const count = past.length + steps.length, slot = (W - m.l - m.r) / count, X = (i) => m.l + slot * (i + 0.5);
  const svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${name}. ${L("fw_plot_label")}` });
  ticks.forEach((v, i) => svg.append(s("line", { class: v === 0 ? "axis" : "g", x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }), s("text", { x: m.l - 8, y: Y(v) + 5, "text-anchor": "end" }, words[i])));

  // years under the axis: all of them, or every second or third one, counted back from the last
  const every = Math.ceil((widthOf("2026") + 10) / slot);
  [...past, ...steps].forEach((p, i) => (count - 1 - i) % every === 0 && svg.append(s("text", { x: i === count - 1 && slot < 56 ? W - 3 : X(i), y: H - 7, "text-anchor": i === count - 1 && slot < 56 ? "end" : "middle" }, p.fy_end.slice(0, 4))));

  const last = past.at(-1), n = past.length, wide = Math.min(slot * 0.62, 34);
  if (last && steps.length) svg.append(s("line", { class: "same", x1: X(n - 1), x2: W - m.r, y1: Y(last.value), y2: Y(last.value) }));
  // a change of accounting standard cuts the line in two
  past.forEach((p, i) => { if (i && !p.breaks) svg.append(s("line", { class: "path", x1: X(i - 1), y1: Y(past[i - 1].value), x2: X(i), y2: Y(p.value) })); });
  past.forEach((p, i) => { if (p.breaks) svg.append(s("line", { class: "cut", x1: (X(i - 1) + X(i)) / 2, x2: (X(i - 1) + X(i)) / 2, y1: m.t, y2: H - m.b })); });
  steps.forEach((f, i) => {
    const x = X(n + i), box = (cls, a, b, w) => s("rect", { class: cls, x: x - w / 2, y: Y(b), width: w, height: Math.max(2, Y(a) - Y(b)) });
    svg.append(s("g", { class: "fw-step", on: { click: () => ctx.actions.trace({ kind: "forecast", target, h: f.h }) } }, s("title", null, `${ctx.date(f.fy_end)}: ${show(ctx, target, f.q10)} – ${show(ctx, target, f.q90)}`),
      box("band80", f.q10, f.q90, wide), box("band50", f.q25, f.q75, wide), s("line", { class: "path", x1: x - wide / 2, x2: x + wide / 2, y1: Y(f.q50), y2: Y(f.q50) })));
  });
  past.forEach((p, i) => svg.append(s("circle", { class: i === n - 1 ? "start" : "end", cx: X(i), cy: Y(p.value), r: i === n - 1 ? 6 : 4, on: { click: () => ctx.actions.trace({ kind: "past", target, fy: p.fy_end }) } }, s("title", null, `${ctx.date(p.fy_end)}: ${show(ctx, target, p.value)}`))));
  if (view.synthetic) svg.append(s("text", { class: "strong", x: m.l + 6, y: m.t + 14 }, L("fw_made_up")));
  return svg;
}

/** The plots as one table: every year, every number a button to its source. */
function twin(ctx, view) {
  const { L } = ctx, pasts = Object.fromEntries(TARGETS.map((t) => [t, pastOf(view, t)]));
  const years = [...new Set(TARGETS.flatMap((t) => pasts[t].map((p) => p.fy_end)))].sort();
  const ahead = [...new Set(TARGETS.flatMap((t) => (view.targets[t].ok ? view.targets[t].steps.map((f) => f.fy_end) : [])))].sort();
  const past = (fy, t) => { const p = pasts[t].find((x) => x.fy_end === fy); return p ? opens(ctx, { kind: "past", target: t, fy }, show(ctx, t, p.value), `fw-${t}-${fy}`) : "—"; };
  const next = (fy, t) => { const f = view.targets[t].ok && view.targets[t].steps.find((x) => x.fy_end === fy); return f ? opens(ctx, { kind: "forecast", target: t, h: f.h }, [show(ctx, t, f.q10), " – ", show(ctx, t, f.q90)], `fw-${t}-${fy}`) : "—"; };
  const row = (fy, cell, word) => h("tr", null, h("th", { scope: "row" }, ctx.date(fy), word && h("span", { class: "partly" }, word)), TARGETS.map((t) => h("td", null, cell(fy, t))));
  return h("details", { class: "twin", "data-k": "twin-fw" }, h("summary", null, L("fw_table")),
    h("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": L("fw_table") }, h("table", null,
      h("thead", null, h("tr", null, h("th", { scope: "col" }, L("fc_year")), TARGETS.map((t) => h("th", { scope: "col" }, L(`fw_t_${t}`))))),
      h("tbody", null, years.map((fy) => row(fy, past)), ahead.map((fy) => row(fy, next, L("fw_forecast")))))));
}

// ---------- today's price in next year's terms ----------
function multiples(ctx, view) {
  const { L, state, code } = ctx, sectorOf = (c) => state.index[c]?.sector;
  const rows = MEASURES.map((method) => ({ method, own: forwardMultiple(state.forward, state.comps, code, state.sector, method, now(ctx)), peers: peerForward(state.forward, state.comps, ctx.peerCodes, sectorOf, method, now(ctx)) }));
  if (!rows.some((r) => r.own.ok)) return null;
  const mid = (st) => (st.n >= 2 ? ctx.x(st.median) : "—");
  const cells = ({ method, own, peers }) => (own.ok
    ? [own.now ? ctx.x(own.now) : L("nm"), opens(ctx, { kind: "forward", method }, own.hi ? span(ctx, ctx.x(own.lo), ctx.x(own.hi)) : L("fw_from", { x: ctx.x(own.lo) }), `fw-${method}`), mid(peers.now), h("span", null, mid(peers.next), peers.next.n >= 2 && h("small", null, L("fw_of_n", { n: peers.next.n })))].map((v) => h("td", null, v))
    : h("td", { colspan: "4", class: "why" }, h("span", null, own.record ? L("fw_no_part") : why(ctx, own.reason, FORWARD[method]))));
  return h("div", { class: "fw-mult" }, h("h3", null, L("fw_mult_title")), h("p", null, L("fw_mult_sub")),
    h("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": L("fw_mult_title") }, h("table", null,
      h("thead", null, h("tr", null, ["th_measure", "fw_th_now", "fw_th_next", "fw_th_peer_now", "fw_th_peer_next"].map((k) => h("th", { scope: "col" }, L(k))))),
      h("tbody", null, rows.map((r) => h("tr", null, h("th", { scope: "row" }, L(r.method)), cells(r)))))),
    h("p", { class: "note" }, L("fw_mult_note"), state.ev !== "simple" && [gap(ctx), L("fw_mult_view")]),
    prices(ctx, view, sectorOf));
}

/** The two bars in a sentence. Ends cut off at zero make a bar look shorter, so then no factor is given. */
function bigger(ctx, r) {
  const [a, b] = ["peers", "forecast"].map((k) => r[k].high - r[k].low), many = Math.max(a, b) / Math.min(a, b);
  if (!(many >= 1.25)) return ctx.L("fw_doubt_same");
  const cut = r.peers.low === 0 || r.forecast.low === 0;
  return ctx.L(cut ? (a > b ? "fw_doubt_peers_cut" : "fw_doubt_year_cut") : a > b ? "fw_doubt_peers" : "fw_doubt_year", { x: many.toFixed(many < 9.5 ? 1 : 0) });
}

/** A football field with its two doubts apart: which peer, and which next year. */
function prices(ctx, view, sectorOf) {
  const { L, state, code } = ctx, today = ctx.target.market?.price, shares = valueOf(state.comps.companies[code], "shares_now");
  const rows = MEASURES.map((method) => ({ method, ...forwardPrices(state.forward, state.comps, code, ctx.peerCodes, sectorOf, method, shares, now(ctx)) }));
  const good = rows.filter((r) => r.ok);
  if (!good.length) return null;
  const max = Math.max(...good.flatMap((r) => [r.peers.high, r.forecast.high]), today || 0) * 1.05, at = (v) => (Math.max(0, v) / max) * 100;
  // the bars are SVG stretched to the width; the words around them are ordinary text, so they wrap
  const bar = (r, kind) => h("div", { class: "fw-row" }, h("span", { class: "fw-row-l" }, L(`fw_by_${kind}`)),
    s("svg", { class: "fw-bar", viewBox: "0 0 100 10", preserveAspectRatio: "none", "aria-hidden": "true" },
      s("line", { class: "g", x1: 0, x2: 100, y1: 5, y2: 5 }), s("rect", { class: kind === "peers" ? "by-peers" : "by-forecast", x: at(r[kind].low), y: 1, width: Math.max(0.6, at(r[kind].high) - at(r[kind].low)), height: 8 }), isNum(today) && ["now-edge", "now"].map((c) => s("line", { class: c, x1: at(today), x2: at(today), y1: 0, y2: 10 }))),
    h("span", { class: "fw-row-v" }, span(ctx, ctx.price(r[kind].low), ctx.price(r[kind].high))));
  return h("div", { class: "fw-prices" }, h("h3", null, L("fw_price_title")), h("p", null, L("fw_price_sub", { name: ctx.short(code) })),
    rows.map((r) => h("div", { class: "fw-measure" }, h("p", null, h("b", null, L(r.method)), r.ok ? ` ${L("fw_price_n", { n: r.n })}` : ` ${r.record ? L("fw_no_part") : why(ctx, r.reason, FORWARD[r.method])}`), r.ok && [bar(r, "peers"), bar(r, "forecast"), h("p", { class: "fw-row-says" }, bigger(ctx, r))])),
    h("p", { class: "note" }, isNum(today) && [L("fw_price_today", { v: ctx.price(today) }), gap(ctx)], L("fw_price_note")));
}
