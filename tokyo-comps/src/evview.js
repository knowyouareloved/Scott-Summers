// One switch for how enterprise value is counted, applied to everything at once.
//
// src/bridge.js works out EV three ways (simple, adjusted, industrial). Comparing
// a company in one view with peers in another would be meaningless, so instead of
// passing a view around, `inView` returns a copy of the company with the view's
// numbers in place. The chart, the table and the statistics then read it like any
// other company and can't mix views.
import { evBridge, bridgeInputs, VIEWS } from "./bridge.js";
import { isNum } from "./valuation.js";

export { VIEWS };

// step id in bridge.js -> the key it has in comps.json, for labels and sources
const KEY = { debt: "total_debt", nci: "non_controlling_interests", associates: "equity_method_investments", pension: "pension_net", preferred: "preferred_equity" };
// ... and where data/research/bridge.json says it was read
const READ_AT = {
  equity_method_investments: "equity_method_investments", pension_net: "pension_liability", short_term_investments: "short_term_investments",
  industrial_debt: "finance.industrial_debt", industrial_cash: "finance.industrial_cash", finance_equity: "finance.equity",
  finance_revenue: "finance.revenue", finance_operating_income: "finance.operating_income", finance_d_and_a: "finance.d_and_a", finance_goodwill_amortization: "finance.goodwill_amortization",
};

/** The steps from market cap to EV as [{key, sign, value, read}]. */
export function evSteps(company, view, extra) {
  const b = evBridge(company, view, extra);
  return { ...b, items: b.steps.map((st) => {
    const key = KEY[st.id] || st.id;
    return { key, sign: st.amount < 0 ? -1 : 1, value: Math.abs(st.amount), read: extra?.provenance?.[READ_AT[key]] || null };
  }) };
}

/**
 * A copy of `company` whose EV, EV multiples and matching sales and EBITDA are
 * those of `view`. Everything between market cap and EV is folded into
 * total_debt, because that is what turning a multiple back into a share price has
 * to undo; `recipes` keeps the real parts for the source panel.
 */
export function inView(company, view, extra = null) {
  if (!company || view === "simple" || !VIEWS.includes(view)) return company;
  const b = evSteps(company, view, extra);
  if (b.ev === null) return company;
  const f = company.financials, fin = bridgeInputs(company, extra).finance;
  const recipes = { enterprise_value: b.items.map((i) => ({ op: i.sign < 0 ? "−" : "+", ...i })) };
  const less = (total, parts) => [{ op: "", key: `${total}_group`, value: f[total], as: total }, ...parts.filter((p) => isNum(p.value)).map((p) => ({ op: "−", read: extra?.provenance?.[READ_AT[p.key]] || null, ...p }))];
  if (view === "industrial" && b.applies) {
    recipes.revenue = less("revenue", [{ key: "finance_revenue", value: fin.revenue }]);
    recipes.ebitda = less("ebitda", [{ key: "finance_operating_income", value: fin.operating_income }, { key: "finance_d_and_a", value: fin.d_and_a }, { key: "finance_goodwill_amortization", value: fin.goodwill_amortization }]);
  }
  // Why a multiple is missing. Only the split itself and a negative EV are this
  // view's doing; anything else is already explained by the company's flags.
  const split = view === "industrial" && b.applies;
  const reasons = Object.fromEntries(Object.entries(b.reasons).filter(([, why]) => split || why === "ev_nonpositive"));
  return {
    ...company,
    financials: { ...f, revenue: b.metrics.ev_sales, ebitda: b.metrics.ev_ebitda, total_debt: b.ev - company.market.market_cap, non_controlling_interests: 0, cash: 0 },
    market: { ...company.market, enterprise_value: b.ev },
    multiples: { ...company.multiples, ev_sales: b.multiples.ev_sales, ev_ebitda: b.multiples.ev_ebitda },
    bridge: { ...company.bridge, preferred_equity: 0 }, // folded into total_debt with the rest
    recipes, original: company, view, reasons, incomplete: b.incomplete,
  };
}
