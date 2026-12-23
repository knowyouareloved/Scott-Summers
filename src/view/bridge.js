// From the price of the shares to the price of the whole business, one line at a
// time: a waterfall lying on its side, so it reads the same on a phone.
import { isNum, stats } from "../valuation.js";
import { valueOf } from "../trace.js";
import { evSteps } from "../evview.js";
import { evRadios } from "./evswitch.js";
import { h } from "./dom.js";

export function bridge(ctx) {
  const { L, code, state } = ctx;
  const reported = state.comps.companies[code];
  const view = evSteps(reported, state.ev, ctx.extra(code));
  return h("section", { class: "wrap split", "aria-labelledby": "br-h" },
    h("div", { class: "split-text" },
      h("h2", { id: "br-h" }, L("br_title")),
      h("p", null, L("br_sub", { name: ctx.short(code) })),
      evRadios(ctx), gaps(ctx, view)),
    h("div", { class: "split-main" }, view.ev !== null ? [waterfall(ctx, view), meaning(ctx)] : h("p", null, L("br_missing"))));
}

/** What this view can't do for this company, said next to it. */
function gaps(ctx, view) {
  const { L, state, code } = ctx, name = ctx.short(code), notes = [];
  if (state.ev === "simple") return null;
  if (state.ev === "industrial" && !view.applies) notes.push(L("gap_no_arm", { name }));
  for (const k of view.incomplete) notes.push(L(`gap_${k}`, { name }));
  if (view.missing.length) notes.push(L("gap_missing", { name, list: view.missing.map((k) => L(`gap_word_${k}`)).join(ctx.lang === "ja" ? "、" : ", ") }));
  return notes.length ? h("ul", { class: "gaps" }, notes.map((n) => h("li", null, n))) : null;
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
      h("span", { class: "fall-bar", "aria-hidden": "true" }, lo < 0 && h("i", { class: "zero", css: { left: pc(0) } }), h("i", { "data-flip": `fall-${it.key}`, "data-stretch": "1", css: { left: pc(a), width: `max(2px, ${pc(lo + b - a)})` } })),
      h("span", { class: "fall-v" }, sign && `${sign} `, ctx.step(code, it, ctx.yen(it.value)))));
  return h("dl", { class: "falls" },
    steps.map((it, i) => line(it, i === 0 ? "start" : it.sign > 0 ? "plus" : "minus", it.a, it.b, i === 0 ? "" : it.sign > 0 ? "+" : "−")),
    line({ key: "enterprise_value", value: view.ev }, "total", Math.min(0, view.ev), Math.max(0, view.ev), ""));
}

/** The EV as a multiple, next to the peers' middle one. */
function meaning(ctx) {
  const { L, target, code } = ctx;
  const lines = ["ev_ebitda", "ev_sales"].map((m) => {
    const v = valueOf(target, m);
    if (v === null) return target.reasons?.[m] ? h("li", null, `${L(m)}: ${L(`why_${target.reasons[m]}`)}`) : null;
    const mid = stats(ctx.peers.map((p) => p.multiples?.[m])).median;
    return h("li", null, ctx.num(code, m, L(`br_x_${m}`, { x: ctx.xWords(v) })), isNum(mid) && h("span", { class: "muted" }, ` (${L("br_peer_mid", { x: ctx.x(mid) })})`));
  }).filter(Boolean);
  return lines.length ? h("div", { class: "meaning" }, h("h3", null, L("br_result")), h("ul", null, lines)) : null;
}
