// The method, tested on companies whose price is known (src/evidence.js).
import { isNum } from "../valuation.js";
import { whichMultiple, whichMultipleText } from "../evidence.js";
import { h } from "./dom.js";

export function evidence(ctx) {
  const { L } = ctx;
  const result = whichMultiple(Object.keys(ctx.state.comps.companies).filter((c) => ctx.state.index[c]).map(ctx.company).filter(Boolean));
  // best first; a sample under six says too little to put a number on
  const rows = Object.entries(result.summary).filter(([, r]) => r.n >= 6 && isNum(r.median) && Number.isFinite(r.median)).sort((a, b) => a[1].median - b[1].median);
  if (!rows.length) return null;
  return h("section", { class: "wrap split", "aria-labelledby": "ev-h" },
    h("div", { class: "split-text" }, h("h2", { id: "ev-h" }, L("ev_title")), h("p", null, L("ev_sub")), h("p", null, whichMultipleText(result, ctx.lang, L))),
    h("div", { class: "split-main misses" }, h("table", null,
      h("thead", null, h("tr", null, h("th", { scope: "col" }, L("th_measure")), h("th", { scope: "col" }, L("ev_miss")), h("th", { scope: "col" }, L("ev_near")))),
      h("tbody", null, rows.map(([m, r]) => h("tr", null, h("th", { scope: "row" }, L(m)),
        h("td", null, L("ev_times", { x: Math.exp(r.median).toFixed(1) })), h("td", null, L("ev_count", { a: Math.round(r.within25 * r.n), n: r.n })))))),
      h("p", { class: "note" }, L("ev_note"))));
}
