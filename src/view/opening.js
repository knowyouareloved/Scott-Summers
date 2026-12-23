// The first screen: the question, a company to ask it about, and the whole idea
// worked through once with that company's own numbers.
import { isNum } from "../valuation.js";
import { storyMethod } from "../fieldmodel.js";
import { valueOf } from "../trace.js";
import { h } from "./dom.js";

export function opening(ctx, rows) {
  const { L, code } = ctx;
  return h("section", { class: "open wrap", "aria-labelledby": "h1" },
    h("div", { class: "open-text" },
      h("h1", { id: "h1" }, L("h1", { name: ctx.short(code) })),
      picker(ctx),
      h("p", { class: "lead" }, L("intro"))),
    example(ctx, rows));
}

function picker(ctx) {
  const { L, state, code } = ctx;
  const groups = Object.entries(state.universe.sectors).map(([id, sector]) =>
    h("optgroup", { label: ctx.lang === "ja" ? sector.name_ja : sector.name_en },
      Object.keys(sector.companies).map((c) => {
        const has = !!ctx.company(c);
        return h("option", { value: c, selected: c === code, disabled: !has }, `${ctx.name(c)} (${c})${has ? "" : `, ${L("not_fetched")}`}`);
      })));
  return h("div", { class: "picker" },
    h("label", { for: "company" }, L("pick")),
    h("select", { id: "company", "data-k": "company", on: { change: (e) => ctx.actions.open(e.target.value) } }, groups));
}

function example(ctx, rows) {
  const { L, code, target } = ctx;
  const row = storyMethod(rows);
  const line = (label, value, cls) => h("div", { class: cls }, h("dt", null, label), h("dd", null, value));
  if (!row) return h("div", { class: "ledger-box" }, h("h2", { class: "small" }, L("ex_title")), h("p", null, L("ex_none")));

  const m = row.method, price = target.market?.price;
  const lines = [];
  if (m === "pe" || m === "pb") lines.push(line(L(m === "pe" ? "ex_eps" : "ex_bps"), ctx.num(code, m === "pe" ? "eps" : "bps")));
  else lines.push(line(L(`ex_metric_${m}`), ctx.num(code, m === "ev_ebitda" ? "ebitda" : "revenue")));
  lines.push(line(L(`ex_times_${m}`), ["× ", ctx.stat(m, row.stats.median.toFixed(row.stats.median < 1 ? 2 : 1))]));
  if (m === "ev_ebitda" || m === "ev_sales") {
    const net = (valueOf(target, "total_debt") ?? 0) + (valueOf(target, "non_controlling_interests") ?? 0) - (valueOf(target, "cash") ?? 0);
    lines.push(line(L("ex_bridge"), `${net < 0 ? "+" : "−"} ${ctx.yen(Math.abs(net))}`));
    lines.push(line(L("ex_shares"), ["÷ ", ctx.num(code, "shares_now")]));
  }
  lines.push(line(L("ex_total"), ctx.implied(m, ctx.price(row.mid)), "total"));
  if (isNum(price)) lines.push(line(L("ex_today"), ctx.num(code, "price"), "today"));

  const ratio = isNum(price) && row.mid > 0 ? price / row.mid : null;
  const verdict = ratio === null ? null
    : ratio > 1.05 ? L("ex_more", { ratio: ratio.toFixed(ratio < 10 ? 1 : 0) })
    : ratio < 0.95 ? L("ex_less", { pct: `${Math.round(ratio * 100)}%` }) : L("ex_same");
  const loss = m !== "pe" && (valueOf(target, "net_income") ?? 1) <= 0;
  return h("div", { class: "ledger-box" },
    h("h2", { class: "small" }, L("ex_title")),
    loss && h("p", { class: "note" }, L("ex_loss", { name: ctx.short(code) })),
    h("dl", { class: "ledger" }, lines),
    h("p", { class: "verdict" }, verdict && h("strong", null, verdict), " ", L("ex_note", { n: row.stats.n })),
    h("p", { class: "note" }, L("click_hint")));
}
