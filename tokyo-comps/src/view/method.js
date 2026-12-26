// Definitions and limits, and the foot of the page.
import { h } from "./dom.js";

const REPO = "https://github.com/knowyouareloved/Scott-Summers/tree/main/tokyo-comps";

export function method(ctx) {
  const { L } = ctx;
  return h("section", { class: "wrap two", "aria-labelledby": "me-h" },
    h("div", null, h("h2", { id: "me-h" }, L("me_title")),
      h("dl", { class: "defs" }, L("me_items").map(([term, text]) => h("div", null, h("dt", null, term), h("dd", null, text)))),
      h("p", null, h("a", { href: `${REPO}/docs/METHODS.md` }, L("methods_link")))),
    h("div", null, h("h2", null, L("lim_title")), h("ul", { class: "limits" }, L("limits").map((x) => h("li", null, x)))));
}

export function footer(ctx) {
  const { L, state } = ctx, d = state.comps;
  const provider = (String(d?.source_note || "").split(/Prices?:\s*/i)[1] || "").trim() || "—";
  return [
    h("p", null, h("a", { href: "https://hiroyukisen.com" }, L("foot_built")), h("a", { href: ctx.lang === "ja" ? "../home/ja.html" : "../" }, L("foot_home")), h("a", { href: REPO }, L("foot_code")), h("a", { href: "data/static.html" }, L("foot_plain"))),
    d && h("p", null, L("foot_source", { provider, date: ctx.date(d.generated_at) })),
    h("p", null, L("foot_disclaimer")),
  ];
}
