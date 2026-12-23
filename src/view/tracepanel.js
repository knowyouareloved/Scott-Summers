// Click a number: its formula, the parts, and for each part the line of the
// annual report it was read from, with the raw value. A real <dialog>, so Escape
// closes it, focus stays inside, and comes back to the number afterwards.
import { METRIC_FOR, isNum, impliedPrice, stats } from "../valuation.js";
import { trace, valueOf, unitOf } from "../trace.js";
import { evSteps } from "../evview.js";
import { FORWARD, forwardView, forwardMultiple, pastOf } from "../forward.js";
import { now, show as amount, methodName, recordText } from "./forward.js";
import { h } from "./dom.js";

const cache = new Map();
async function loadFacts(code) {
  if (!cache.has(code)) {
    cache.set(code, fetch(`data/provenance/${code}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => d?.sources || null).catch(() => null));
  }
  return cache.get(code);
}

export function openTrace(ctx, spec) {
  const dialog = document.getElementById("trace");
  dialog.dataset.spec = JSON.stringify(spec);
  const show = (facts) => {
    const { title, value, body } = spec.kind === "company" ? companyTrace(ctx, spec, facts) : spec.kind === "stat" ? statTrace(ctx, spec) : spec.kind === "implied" ? impliedTrace(ctx, spec) : spec.kind === "step" ? stepTrace(ctx, spec, facts) : FROM_FORECASTS[spec.kind] ? FROM_FORECASTS[spec.kind](ctx, spec) : missingTrace(ctx, spec);
    dialog.replaceChildren(
      h("div", { class: "tr-top" }, h("h2", { id: "trace-h" }, title), h("button", { type: "button", class: "plain", autofocus: true, on: { click: () => dialog.close() } }, ctx.L("t_close"))),
      h("p", { class: "tr-value" }, value), body);
  };
  show(null);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  // the raw facts are a separate small file per company, fetched only when asked for
  if (["company", "step"].includes(spec.kind) && ctx.state.comps.schema_version >= 2) loadFacts(spec.code).then((facts) => facts && dialog.open && dialog.dataset.spec === JSON.stringify(spec) && show(facts));
}

const heading = (ctx, key, code) => ctx.L("t_of", { what: ctx.L(`k_${key}`), name: ctx.name(code) });
const raw = (ctx, v, unit) => {
  if (!isNum(v)) return ctx.L("t_missing");
  if (unit === "price") return ctx.lang === "ja" ? `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}円` : `¥${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (unit === "x") return `${v.toFixed(2)}${ctx.lang === "ja" ? "倍" : "x"}`;
  if (unit === "pct") return ctx.pct(v, 2);
  const word = ctx.L(unit === "shares" ? "t_unit_shares" : unit === "times" ? "t_unit_times" : "t_unit_yen");
  return `${v.toLocaleString("en-US", { maximumFractionDigits: 2 }).replace("-", "−")}${ctx.lang === "ja" ? "" : " "}${word}`;
};

// ---------- a company's own number ----------
function companyTrace(ctx, { code, key }, facts) {
  const c = ctx.company(code), node = trace(c, key, facts);
  return { title: heading(ctx, key, code), value: ctx.format(node.value, node.unit), body: h("div", null, node.parts ? sum(ctx, node) : source(ctx, node), node.parts && filing(ctx, c)) };
}

/** One line of an adjusted bridge: find it inside the EV it is part of. */
function stepTrace(ctx, { code, method: key }, facts) {
  const c = ctx.company(code), node = trace(c, "enterprise_value", facts).parts.find((p) => p.key === key);
  return { title: heading(ctx, key, code), value: ctx.format(node.value, "yen"), body: h("div", null, h("p", { class: "tr-raw-one" }, raw(ctx, node.value, "yen")), source(ctx, node), filing(ctx, c)) };
}

/** The formula as a column of figures with the total ruled off underneath. */
function sum(ctx, node) {
  return h("div", { class: "tr-sum" },
    node.formula.map(([op], i) => {
      const part = node.parts[i];
      return h("div", { class: "tr-part" },
        h("div", { class: "tr-line" }, h("span", { class: "op" }, op), h("span", { class: "tr-name" }, ctx.L(`k_${part.key}`)), h("span", { class: "tr-raw" }, raw(ctx, part.value, part.unit))),
        h("div", { class: "tr-under" }, part.parts ? sum(ctx, part) : source(ctx, part)));
    }),
    h("div", { class: "tr-line tr-total" }, h("span", { class: "op" }, "="), h("span", { class: "tr-name" }, ctx.L(`k_${node.key}`)), h("span", { class: "tr-raw" }, raw(ctx, node.value, node.unit))));
}

/** Where a number that isn't worked out was read. */
function source(ctx, node) {
  const { L } = ctx, src = node.source;
  if (!src) return null;
  if (src.kind === "price") return h("p", { class: "tr-src" }, L("t_price_src", { provider: src.provider || "—", date: ctx.date(src.date) }));
  if (src.facts.length) {
    return h("ul", { class: "tr-src" }, src.facts.map((f) => h("li", null,
      h("code", null, breakable(f.element), f.row && `: ${f.row}`), h("span", { class: "tr-raw" }, `${f.sign < 0 ? "− " : src.facts.length > 1 ? "+ " : ""}${raw(ctx, f.value, node.unit)}`), f.context && h("span", { class: "tr-ctx" }, breakable(f.context)))));
  }
  if (!src.elements.length) return h("p", { class: "tr-src" }, L("t_missing"));
  return h("ul", { class: "tr-src" }, src.elements.map((e) => h("li", null, h("code", null, e.op && `${e.op} `, breakable(e.element)), /^jpcrp\d{6}/.test(e.element) && h("span", { class: "tr-ctx" }, L("t_custom")))));
}

/** Long element names may break after ":" and before a capital, not off the panel. */
const breakable = (text) => String(text).split(/(?<=[:_])|(?<=[a-z])(?=[A-Z])/).flatMap((p, i) => (i ? [h("wbr"), p] : [p]));

function filing(ctx, c) {
  const { L } = ctx;
  if (!c?.doc_id) return null;
  return h("div", { class: "tr-filing" }, h("h3", null, L("t_report")),
    h("p", null, L("t_doc", { id: c.doc_id }), h("br"), L("t_filed", { date: ctx.date(c.filing_date), fy: ctx.date(c.fiscal_year_end) })),
    h("p", { class: "tr-links" },
      h("button", { type: "button", class: "plain", on: { click: () => navigator.clipboard?.writeText(c.doc_id).then(() => ctx.actions.say(L("t_id_copied"))) } }, L("t_copy_id")),
      h("a", { href: "https://disclosure2.edinet-fsa.go.jp/", rel: "noopener" }, L("t_edinet"))));
}

// ---------- a number that comes from the peers ----------
function peerList(ctx, method) {
  const { L } = ctx;
  const peers = ctx.peers.filter((p) => isNum(p.multiples?.[method])).sort((a, b) => a.multiples[method] - b.multiples[method]);
  const st = stats(peers.map((p) => p.multiples[method]));
  return { st, node: h("div", { class: "tr-sum" }, h("h3", null, L("t_peers")),
    peers.map((p) => h("div", { class: "tr-line" }, h("span", { class: "op" }), h("span", { class: "tr-name" }, ctx.name(p.code)), h("span", { class: "tr-raw" }, ctx.num(p.code, method, raw(ctx, p.multiples[method], "x"))))),
    h("div", { class: "tr-line tr-total" }, h("span", { class: "op" }, "="), h("span", { class: "tr-name" }, L("t_middle", { n: st.n })), h("span", { class: "tr-raw" }, raw(ctx, st.median, "x")))) };
}

function statTrace(ctx, { method }) {
  const { st, node } = peerList(ctx, method);
  return { title: ctx.L("k_stat", { method: ctx.L(method) }), value: ctx.x(st.median), body: node };
}

function impliedTrace(ctx, { method }) {
  const { L, target, code } = ctx, { st, node } = peerList(ctx, method);
  const metric = METRIC_FOR[method], ev = method.startsWith("ev_"), price = impliedPrice(method, st.median, target);
  const line = (op, key, shown) => h("div", { class: "tr-line" }, h("span", { class: "op" }, op), h("span", { class: "tr-name" }, typeof key === "string" ? L(key) : key), h("span", { class: "tr-raw" }, shown));
  const own = (op, key) => line(op, `k_${key}`, ctx.num(code, key, raw(ctx, valueOf(target, key) ?? 0, unitOf(key))));
  return { title: `${L("k_implied", { method: L(method) })} (${ctx.name(code)})`, value: ctx.price(price), body: h("div", null,
    h("div", { class: "tr-sum" },
      own("", metric), line("×", L("k_stat", { method: L(method) }), raw(ctx, st.median, "x")),
      // undo the bridge, whichever EV view is on
      ev && evSteps(ctx.state.comps.companies[code], ctx.state.ev, ctx.extra(code)).items.filter((i) => i.key !== "market_cap")
        .map((i) => line(i.sign > 0 ? "−" : "+", `k_${i.key}`, ctx.step(code, i, raw(ctx, i.value, "yen")))),
      own("÷", "shares_now"),
      h("div", { class: "tr-line tr-total" }, h("span", { class: "op" }, "="), h("span", { class: "tr-name" }, L("ex_total")), h("span", { class: "tr-raw" }, raw(ctx, price, "price")))),
    node) };
}

function missingTrace(ctx, { code, key, why }) {
  return { title: heading(ctx, key, code), value: ctx.L("nm"), body: h("div", null, h("p", null, why), sum(ctx, trace(ctx.company(code), key)), filing(ctx, ctx.company(code))) };
}

// ---------- the year ahead: data/forecasts.json ----------
const viewOf = (ctx) => forwardView(ctx.state.forward, ctx.code, ctx.state.sector, ctx.target?.fiscal_year_end, now(ctx));
const report = (ctx, doc, end) => h("div", { class: "tr-filing" }, h("h3", null, ctx.L("t_report")),
  h("p", null, ctx.L("t_doc", { id: doc || "—" }), end && [h("br"), end]), h("p", { class: "tr-links" }, h("a", { href: "https://disclosure2.edinet-fsa.go.jp/", rel: "noopener" }, ctx.L("t_edinet"))));
const figure = (name, value, total) => h("div", { class: `tr-line${total ? " tr-total" : ""}` }, h("span", { class: "op" }, total ? "=" : ""), h("span", { class: "tr-name" }, name), h("span", { class: "tr-raw" }, value));

const FROM_FORECASTS = {
  /** A forecast range: its quantiles, the method, its record, and the report it starts from. */
  forecast(ctx, { target, h: ahead }) {
    const { L } = ctx, view = viewOf(ctx), f = view.targets[target], step = f.steps.find((x) => x.h === ahead), m = ctx.state.forward.methods?.[f.method];
    const note = m && (ctx.lang === "ja" ? m.note_ja : m.note_en);
    return { title: L("t_of", { what: `${L(`fw_t_${target}`)} (${L("fw_forecast")}, ${ctx.date(step.fy_end)})`, name: ctx.name(ctx.code) }), value: `${amount(ctx, target, step.q10)} – ${amount(ctx, target, step.q90)}`,
      body: h("div", null,
        h("div", { class: "tr-sum" }, h("h3", null, L("fw_tr_spread")), [["q10", 10], ["q25", 25], ["q50", 50], ["q75", 75], ["q90", 90]].map(([q, below]) => figure(L("fw_tr_below", { n: below }), amount(ctx, target, step[q])))),
        h("div", { class: "tr-sum" }, h("h3", null, L("fw_rec_title")), recordText(ctx, target, step.record, view).map((text) => h("p", null, text))),
        h("div", { class: "tr-sum" }, h("h3", null, `${L("fw_tr_method")}: ${methodName(ctx, f.method)}`), note && h("p", null, note)),
        report(ctx, view.doc, L("fw_tr_made", { date: ctx.date(view.asOf), fy: ctx.date(view.base) }))) };
  },
  /** A year that has been reported. */
  past(ctx, { target, fy }) {
    const { L } = ctx, p = pastOf(viewOf(ctx), target).find((x) => x.fy_end === fy);
    return { title: L("t_of", { what: `${L(`fw_t_${target}`)} (${ctx.date(fy)})`, name: ctx.name(ctx.code) }), value: amount(ctx, target, p.value),
      body: h("div", null, h("p", { class: "tr-raw-one" }, raw(ctx, p.value, target === "operating_margin" ? "pct" : "yen")),
        h("p", { class: "tr-src" }, p.element ? h("code", null, breakable(p.element)) : L(target === "operating_margin" ? "fw_tr_margin" : "t_missing")),
        p.restated && h("p", null, L("fw_tr_restated")), report(ctx, p.doc_id, `${L("col_acct")}: ${p.standard}`)) };
  },
  /** EV over next year's figure, at both ends and the middle of the forecast. */
  forward(ctx, { method }) {
    const { L, code } = ctx, own = forwardMultiple(ctx.state.forward, ctx.state.comps, code, ctx.state.sector, method, now(ctx)), t = FORWARD[method];
    const line = (q, x) => h("div", { class: "tr-sum" }, figure(L("fw_tr_below", { n: +q.slice(1) }), amount(ctx, t, own.next[q])), figure(L(method), x ? raw(ctx, x, "x") : L("nm"), true));
    return { title: L("t_of", { what: `${L(method)} (${L("fw_forecast")}, ${ctx.date(own.next.fy_end)})`, name: ctx.name(code) }), value: own.hi ? `${ctx.x(own.lo)} – ${ctx.x(own.hi)}` : L("fw_from", { x: ctx.x(own.lo) }),
      body: h("div", null, h("p", null, L("fw_tr_ev", { ev: ctx.yen(own.ev), what: L(`fw_t_${t}`) })), line("q10", own.hi), line("q50", own.mid), line("q90", own.lo), report(ctx, viewOf(ctx).doc)) };
  },
};
