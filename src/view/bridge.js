// From the price of the shares to the price of the whole business, one line at a
// time: a waterfall lying on its side, so it reads the same on a phone.
import { isNum } from "../valuation.js";
import { stats } from "../valuation.js";
import { valueOf } from "../trace.js";
import { h } from "./dom.js";

const CARE = { autos: "care_autos", trading: "care_trading" };

/** The lines of the standard EV, in order. */
export function standardView(company) {
  const v = (k) => valueOf(company, k);
  return {
    id: "standard",
    items: [
      { key: "market_cap", sign: 1, value: v("market_cap") },
      { key: "total_debt", sign: 1, value: v("total_debt") },
      { key: "non_controlling_interests", sign: 1, value: v("non_controlling_interests") ?? 0 },
      { key: "cash", sign: -1, value: v("cash") },
    ],
    ev: v("enterprise_value"),
  };
}

export function bridge(ctx) {
  const { L, target, code } = ctx;
  const view = standardView(target);
  const care = CARE[ctx.state.sector];
  return h("section", { class: "wrap split", "aria-labelledby": "br-h" },
    h("div", { class: "split-text" },
      h("h2", { id: "br-h" }, L("br_title")),
      h("p", null, L("br_sub", { name: ctx.short(code) })),
      care && h("p", { class: "care" }, L(care))),
    h("div", { class: "split-main" }, isNum(view.ev) && view.items.every((i) => isNum(i.value)) ? [waterfall(ctx, view), meaning(ctx, view)] : h("p", null, L("br_missing"))));
}

function waterfall(ctx, view) {
  const { L, code } = ctx;
  let run = 0;
  const steps = view.items.map((it) => {
    const from = run;
    run += it.sign * it.value;
    return { ...it, a: Math.min(from, run), b: Math.max(from, run) };
  });
  const lo = Math.min(0, ...steps.map((x) => x.a)), hi = Math.max(...steps.map((x) => x.b), view.ev);
  const pc = (v) => `${((v - lo) / (hi - lo) * 100).toFixed(3)}%`;
  const line = (it, cls, a, b, sign) => h("div", { class: `fall ${cls}` },
    h("dt", null, L(`b_${it.key}`)),
    h("dd", null,
      h("span", { class: "fall-bar", "aria-hidden": "true" }, h("i", { "data-flip": `fall-${it.key}`, "data-stretch": "1", css: { left: pc(a), width: `max(2px, ${pc(lo + b - a)})` } })),
      h("span", { class: "fall-v" }, sign && `${sign} `, ctx.num(code, it.key, ctx.yen(it.value)))));
  return h("dl", { class: "falls" },
    steps.map((it, i) => line(it, i === 0 ? "start" : it.sign > 0 ? "plus" : "minus", it.a, it.b, i === 0 ? "" : it.sign > 0 ? "+" : "−")),
    line({ key: "enterprise_value", value: view.ev }, "total", Math.min(0, view.ev), Math.max(0, view.ev), ""));
}

/** The EV as a multiple, next to the peers' middle one. */
function meaning(ctx, view) {
  const { L, target, code } = ctx;
  const lines = ["ev_ebitda", "ev_sales"].map((m) => {
    const v = valueOf(target, m);
    if (v === null) return null;
    const mid = stats(ctx.peers.map((p) => p.multiples?.[m])).median;
    return h("li", null, ctx.num(code, m, L(`br_x_${m}`, { x: ctx.xWords(v) })), isNum(mid) && h("span", { class: "muted" }, ` (${L("br_peer_mid", { x: ctx.x(mid) })})`));
  }).filter(Boolean);
  return lines.length ? h("div", { class: "meaning" }, h("h3", null, L("br_result")), h("ul", null, lines)) : null;
}
