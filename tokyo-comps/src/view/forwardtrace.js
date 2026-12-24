// Where the numbers of the year ahead come from: the trace panel's part for data/forecasts.json.
// Loaded with that section (src/view/ahead.js).
import { FORWARD, forwardView, forwardMultiple, pastOf } from "../forward.js";
import { MORE, raw, breakable } from "./tracepanel.js";
import { now, show as amount, methodName, recordText } from "./forward.js";
import { h } from "./dom.js";

const viewOf = (ctx) => forwardView(ctx.state.forward, ctx.code, ctx.state.sector, ctx.target?.fiscal_year_end, now(ctx));
const report = (ctx, doc, end) => h("div", { class: "tr-filing" }, h("h3", null, ctx.L("t_report")),
  h("p", null, ctx.L("t_doc", { id: doc || "—" }), end && [h("br"), end]), h("p", { class: "tr-links" }, h("a", { href: "https://disclosure2.edinet-fsa.go.jp/", rel: "noopener" }, ctx.L("t_edinet"))));
const figure = (name, value, total) => h("div", { class: `tr-line${total ? " tr-total" : ""}` }, h("span", { class: "op" }, total ? "=" : ""), h("span", { class: "tr-name" }, name), h("span", { class: "tr-raw" }, value));

Object.assign(MORE, {
  /** A forecast range: its quantiles, the method, its record, and the report it starts from. */
  forecast(ctx, { target, h: ahead }) {
    const { L } = ctx, view = viewOf(ctx), f = view.targets[target], step = f.steps.find((x) => x.h === ahead), m = ctx.state.forward.methods?.[step.method];
    const note = m && (ctx.lang === "ja" ? m.note_ja : m.note_en);
    return { title: L("t_of", { what: `${L(`fw_t_${target}`)} (${L("fw_forecast")}, ${ctx.date(step.fy_end)})`, name: ctx.name(ctx.code) }), value: `${amount(ctx, target, step.q10)} – ${amount(ctx, target, step.q90)}`,
      body: h("div", null,
        h("div", { class: "tr-sum" }, h("h3", null, L("fw_tr_spread")), [["q10", 10], ["q25", 25], ["q50", 50], ["q75", 75], ["q90", 90]].map(([q, below]) => figure(L("fw_tr_below", { n: below }), amount(ctx, target, step[q])))),
        h("div", { class: "tr-sum" }, h("h3", null, L("fw_rec_title")), recordText(ctx, target, step.record, view).map((text) => h("p", null, text))),
        h("div", { class: "tr-sum" }, h("h3", null, `${L("fw_tr_method")}: ${methodName(ctx, step.method)}`), note && h("p", null, note)),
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
});
