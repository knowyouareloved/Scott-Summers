// "How EV is counted", shown beside the chart and beside the bridge. Both set the
// same thing, for the chosen company and every peer at once.
import { evSteps, VIEWS } from "../evview.js";
import { h, segmented } from "./dom.js";

/** The views that change anything for the companies on the page. */
export function usefulViews(ctx) {
  const all = [ctx.code, ...ctx.peerCodes].filter(ctx.company).map((c) => [ctx.state.comps.companies[c], ctx.extra(c)]);
  return VIEWS.filter((v) => v === "simple" || v === ctx.state.ev || all.some(([c, x]) => {
    const b = evSteps(c, v, x);
    return v === "industrial" ? b.applies : b.missing.length < 3;
  }));
}

export function evRadios(ctx) {
  const { L, state } = ctx, views = usefulViews(ctx);
  if (views.length < 2) return null;
  return h("div", { class: "ev-switch" },
    segmented({ name: "ev", legend: L("ev_switch"), hidden: false, options: views.map((v) => ({ id: v, label: L(`view_${v}`) })), value: state.ev, onChange: ctx.actions.ev }),
    h("p", { class: "note" }, L(`view_${state.ev}_note`)));
}

export function evSelect(ctx) {
  const { L, state } = ctx, views = usefulViews(ctx);
  if (views.length < 2) return null;
  return h("label", { class: "adder" }, h("span", null, L("ev_switch")),
    h("select", { "data-k": "ev-select", on: { change: (e) => ctx.actions.ev(e.target.value) } }, views.map((v) => h("option", { value: v, selected: v === state.ev }, L(`view_${v}`)))));
}
