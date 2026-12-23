// The enterprise-value bridge, step by step. Pure functions, no DOM, no I/O.
//
// Matching principle: a multiple only means something if the top and the bottom
// describe the same assets. Operating income leaves out the profit of
// associates (companies held at 20-50%), but the market cap includes what those
// stakes are worth. So EV/EBITDA must take them out of EV; P/E must not, because
// net income already includes their profit.
//
//   simple      market cap + debt + minorities + preferred - cash  (the headline)
//   adjusted    simple - associates + pension deficit - short-term investments
//   industrial  adjusted, with the finance arm taken out of BOTH sides
//
// Why the third view: a carmaker's finance arm borrows to lend to car buyers.
// Its debt is raw material, like a bank's deposits, so counting it as the
// carmaker's own debt roughly doubles Toyota's EV.

import { currentShares, isNum } from "./valuation.js";

export const VIEWS = ["simple", "adjusted", "industrial"];

/**
 * An EBITDA below 1% of sales is a rounding error between two big numbers. A
 * multiple of it can be 500x or -500x and says nothing, so it is n/m.
 */
export const MIN_EBITDA_MARGIN = 0.01;

const num = (...vs) => vs.find(isNum) ?? null;

/**
 * Collect the bridge items for a company. The pipeline's tagged values in
 * comps.json (`company.bridge`) come first; `extra` is the company's entry in
 * data/research/bridge.json and fills the gaps. An `extra` read from a different
 * filing is ignored.
 */
export function bridgeInputs(company, extra) {
  const b = company?.bridge || {};
  const e = extra && (!extra.doc_id || extra.doc_id === company?.doc_id) ? extra : {};
  const pick = (k) => num(b[k], e[k]);
  return {
    associates: pick("equity_method_investments"),
    associatesIncome: pick("equity_method_income"),
    preferred: pick("preferred_equity"),
    pension: pick("pension_liability"),
    pensionAsset: pick("pension_asset"),
    shortTermInvestments: pick("short_term_investments"),
    goodwillAmortization: pick("goodwill_amortization"),
    nciIncome: pick("nci_income"),
    netIncomeContinuing: num(b.net_income_continuing, e.net_income_continuing),
    finance: e.finance || null,
  };
}

/**
 * Walk from market cap to enterprise value.
 *
 * Returns { view, ev, steps, metrics, multiples, reasons, missing, incomplete }:
 *   steps       [{ id, amount }] that add up exactly to `ev`
 *   metrics     { ev_sales: revenue, ev_ebitda: EBITDA } matching this view
 *   reasons     why a multiple is null
 *   missing     adjustments this filing gives no number for
 *   incomplete  parts of the finance split that are unknown (industrial view)
 *   applies     false when the industrial view equals the adjusted one
 */
export function evBridge(company, view = "simple", extra = null) {
  const f = company?.financials || {};
  const mcap = company?.market?.market_cap;
  const x = bridgeInputs(company, extra);
  const out = { view, ev: null, steps: [], metrics: { ev_sales: f.revenue ?? null, ev_ebitda: f.ebitda ?? null },
    multiples: { ev_sales: null, ev_ebitda: null }, reasons: {}, missing: [], incomplete: [], applies: true };
  if (!isNum(mcap) || !isNum(f.total_debt) || !isNum(f.cash)) {
    out.reasons.ev_sales = out.reasons.ev_ebitda = "ev_inputs_missing";
    return out;
  }
  const add = (id, amount) => { if (amount) out.steps.push({ id, amount }); };
  add("market_cap", mcap);
  const nci = isNum(f.non_controlling_interests) ? f.non_controlling_interests : 0;
  // Class shares that pay a fixed dividend and are bought back at par: a claim
  // ahead of ordinary shareholders, so it sits in EV next to the debt.
  const preferred = x.preferred ?? 0;
  const fin = x.finance;
  const industrial = view === "industrial" && !!fin && (isNum(fin.industrial_debt) || isNum(fin.debt));
  if (view === "industrial" && !industrial) out.applies = false;

  if (industrial) {
    // Prefer the company's own industrial figure: group debt minus finance debt
    // would also drop the loans the two sides make to each other.
    add("industrial_debt", num(fin.industrial_debt, f.total_debt - (fin.debt || 0)));
    add("nci", nci);
    add("preferred", preferred);
    if (!isNum(fin.industrial_cash)) out.incomplete.push("finance_cash");
    add("industrial_cash", -num(fin.industrial_cash, f.cash));
    // Shareholders own the finance arm too, so its equity comes out, at book.
    if (isNum(fin.equity)) add("finance_equity", -fin.equity);
    else out.incomplete.push("finance_equity");
    if (fin.equity_basis === "proxy") out.incomplete.push("finance_equity_estimated");
  } else {
    add("debt", f.total_debt);
    add("nci", nci);
    add("preferred", preferred);
    add("cash", -f.cash);
  }

  if (view !== "simple") {
    // The finance arm's own associates left with its equity: don't take them twice.
    const gone = industrial && isNum(fin.equity) ? fin.equity_method_investments ?? 0 : 0;
    if (isNum(x.associates)) add("associates", -(x.associates - gone));
    else out.missing.push("associates");
    const pension = industrial ? num(fin.industrial_pension, x.pension) : x.pension;
    if (isNum(pension)) add("pension", pension - (x.pensionAsset || 0));
    else out.missing.push("pension");
    if (isNum(x.shortTermInvestments)) add("short_term_investments", -x.shortTermInvestments);
    else out.missing.push("short_term_investments");
  }
  out.ev = out.steps.reduce((a, s) => a + s.amount, 0);

  if (industrial) {
    const { ev_sales: revenue, ev_ebitda: ebitda } = out.metrics;
    out.metrics.ev_sales = isNum(revenue) && isNum(fin.revenue) ? revenue - fin.revenue : null;
    out.metrics.ev_ebitda = isNum(ebitda) && isNum(fin.operating_income) && isNum(fin.d_and_a)
      ? ebitda - fin.operating_income - fin.d_and_a - (fin.goodwill_amortization || 0) : null;
  }
  for (const m of ["ev_sales", "ev_ebitda"]) {
    const d = out.metrics[m];
    if (!isNum(d)) out.reasons[m] = "metric_missing";
    else if (d <= 0) out.reasons[m] = "metric_nonpositive";
    else if (m === "ev_ebitda" && d < MIN_EBITDA_MARGIN * (out.metrics.ev_sales || 0)) out.reasons[m] = "metric_near_zero";
    else if (out.ev <= 0) out.reasons[m] = "ev_nonpositive";
    else out.multiples[m] = out.ev / d;
  }
  return out;
}

/**
 * Share price if `company` traded at `multiple` of its metric in this view:
 * undo every bridge step except the market cap. Same view on both sides, or the
 * comparison is meaningless, so pass the view the peer multiple came from.
 */
export function impliedPriceInView(method, multiple, company, view = "simple", extra = null) {
  const b = evBridge(company, view, extra);
  const shares = currentShares(company);
  const metric = b.metrics[method];
  if (!isNum(multiple) || !isNum(metric) || b.ev === null || !isNum(shares) || shares <= 0) return null;
  const bridge = b.steps.filter((s) => s.id !== "market_cap").reduce((a, s) => a + s.amount, 0);
  return (multiple * metric - bridge) / shares;
}

/**
 * What each adjustment does ON ITS OWN to EV/Sales and EV/EBITDA, starting from
 * the simple bridge: [{ id, amount, ev_sales, ev_ebitda, ev_change }].
 * `nci_at_market` values minorities at the parent's own P/E on their share of
 * profit instead of at book. It is an illustration: the minorities' subsidiary
 * may deserve a quite different multiple.
 */
export function bridgeImpact(company, extra = null) {
  const base = evBridge(company, "simple", extra);
  if (base.ev === null) return [];
  const f = company.financials, x = bridgeInputs(company, extra);
  const rows = [];
  const add = (id, amount) => {
    if (!isNum(amount) || amount === 0) return;
    const ev = base.ev + amount;
    const over = (m) => (isNum(base.multiples[m]) && ev > 0 ? ev / base.metrics[m] : null);
    rows.push({ id, amount, ev_change: amount / base.ev, ev_sales: over("ev_sales"), ev_ebitda: over("ev_ebitda") });
  };
  add("associates", isNum(x.associates) ? -x.associates : null);
  add("pension", isNum(x.pension) ? x.pension - (x.pensionAsset || 0) : null);
  add("short_term_investments", isNum(x.shortTermInvestments) ? -x.shortTermInvestments : null);
  const pe = isNum(f.net_income) && f.net_income > 0 ? company.market.market_cap / f.net_income : null;
  if (pe !== null && isNum(x.nciIncome) && x.nciIncome > 0) {
    add("nci_at_market", x.nciIncome * pe - (f.non_controlling_interests || 0));
  }
  const ind = evBridge(company, "industrial", extra);
  if (ind.applies && ind.ev !== null) {
    // Finance arm alone: undo the adjusted-view items to isolate it.
    const only = ind.steps.filter((s) => !["associates", "pension", "short_term_investments"].includes(s.id))
      .reduce((a, s) => a + s.amount, 0);
    rows.push({ id: "finance_arm", amount: only - base.ev, ev_change: only / base.ev - 1,
      ev_sales: isNum(ind.metrics.ev_sales) && ind.metrics.ev_sales > 0 && only > 0 ? only / ind.metrics.ev_sales : null,
      ev_ebitda: ind.reasons.ev_ebitda && ind.reasons.ev_ebitda !== "ev_nonpositive" ? null
        : only > 0 ? only / ind.metrics.ev_ebitda : null,
      incomplete: ind.incomplete });
  }
  return rows;
}

/**
 * Earnings on a more comparable footing. Two adjustments, each only where the
 * filing gives the number:
 *   discontinued  leave out a business sold or spun off during the year: today's
 *                 market cap no longer contains it
 *   goodwill      add back J-GAAP goodwill amortisation, an expense IFRS filers
 *                 do not book. Taken at its full amount: mostly not deductible,
 *                 and the minorities' share is not disclosed
 */
export function comparableEarnings(company, extra = null) {
  const ni = company?.financials?.net_income;
  const x = bridgeInputs(company, extra);
  if (!isNum(ni)) return { reported: null, adjusted: null, steps: [], pe: null, peAdjusted: null };
  const steps = [];
  if (isNum(x.netIncomeContinuing)) steps.push({ id: "discontinued", amount: x.netIncomeContinuing - ni });
  if (company.accounting === "JGAAP" && isNum(x.goodwillAmortization) && x.goodwillAmortization > 0) {
    steps.push({ id: "goodwill", amount: x.goodwillAmortization });
  }
  const adjusted = steps.reduce((a, s) => a + s.amount, ni);
  const mcap = company.market?.market_cap;
  const pe = (d) => (isNum(mcap) && d > 0 ? mcap / d : null);
  return { reported: ni, adjusted, steps, pe: pe(ni), peAdjusted: pe(adjusted) };
}

/** Whole months between the fiscal year end and the price date: how old the accounts are. */
export function accountsAgeMonths(company) {
  const a = company?.fiscal_year_end, b = company?.market?.price_date;
  if (!a || !b) return null;
  const [ay, am, ad] = a.split("-").map(Number), [by, bm, bd] = b.split("-").map(Number);
  return (by - ay) * 12 + bm - am - (bd < ad ? 1 : 0);
}
