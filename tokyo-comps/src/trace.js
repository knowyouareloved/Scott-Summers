// Where a number comes from. Pure: a company and a key in, a small tree out.
//
//   trace(toyota, "pe")
//     pe = market_cap / net_income
//       market_cap = price x shares_outstanding
//         price               price feed, 2026-12-04
//         shares_now          EDINET S100Y8NY, issued - treasury, x any later split
//       net_income            EDINET S100Y8NY, jpigp_cor:ProfitLoss...
//
// Every branch says how it is worked out and every leaf says who published it,
// so a reader can redo the sum by hand. tests/trace.test.mjs redoes all of them.
import { METHODS, METRIC_FOR, isNum } from "./valuation.js";

// How each worked-out number is built: [operator, key] in order.
const FORMULA = {
  market_cap: [["", "price"], ["×", "shares_now"]],
  enterprise_value: [["", "market_cap"], ["+", "total_debt"], ["+", "non_controlling_interests"], ["−", "cash"]],
  roe: [["", "net_income"], ["÷", "total_equity"]],
  eps: [["", "net_income"], ["÷", "shares_now"]],
  bps: [["", "total_equity"], ["÷", "shares_now"]],
  ev_sales: [["", "enterprise_value"], ["÷", "revenue"]],
  ev_ebitda: [["", "enterprise_value"], ["÷", "ebitda"]],
  pe: [["", "market_cap"], ["÷", "net_income"]],
  pb: [["", "market_cap"], ["÷", "total_equity"]],
};

const UNIT = {
  price: "price", high_52w: "price", low_52w: "price", eps: "price", bps: "price",
  shares_outstanding: "shares", shares_now: "shares", split_adjustment: "times", shares_issued: "shares", treasury_shares: "shares", roe: "pct",
  ev_sales: "x", ev_ebitda: "x", pe: "x", pb: "x",
};
export const unitOf = (key) => UNIT[key] || "yen";

/** A company can be listed before its first filing is read: then every number is null. */
export const hasNumbers = (company) => company?.status !== "not_fetched" && (isNum(company?.market?.price) || isNum(company?.financials?.revenue));

/** The value of `key` for a company, wherever comps.json keeps it. */
export function valueOf(company, key) {
  const f = company?.financials || {}, m = company?.market || {};
  if (key === "roe") return isNum(f.net_income) && isNum(f.total_equity) && f.total_equity > 0 ? f.net_income / f.total_equity : null;
  // The report counts shares on the last day of the fiscal year; the price is per
  // share today. After a 4:1 split those differ by 4, so count in today's shares.
  const shares = isNum(f.shares_outstanding) ? f.shares_outstanding * (isNum(m.split_adjustment) ? m.split_adjustment : 1) : null;
  if (key === "shares_now") return shares;
  if (key === "eps") return isNum(f.net_income) && shares > 0 ? f.net_income / shares : null;
  if (key === "bps") return isNum(f.total_equity) && shares > 0 ? f.total_equity / shares : null;
  const v = METHODS.includes(key) ? company?.multiples?.[key] : key in m ? m[key] : key in f ? f[key] : company?.bridge?.[key];
  return isNum(v) ? v : null;
}

/** "a + b - c" as recorded by the pipeline -> [["", "a"], ["+", "b"], ["−", "c"]]. */
export function splitProvenance(text) {
  if (typeof text !== "string" || !text.trim()) return [];
  const parts = text.split(/\s+([+\-−])\s+/);
  const out = [["", parts[0].trim()]];
  for (let i = 1; i < parts.length; i += 2) out.push([parts[i] === "+" ? "+" : "−", parts[i + 1].trim()]);
  return out;
}

/** The formula behind `key`, or null if it is read straight from a source. */
export function formulaOf(company, key) {
  if (key === "enterprise_value" && company?.bridge?.preferred_equity) {
    return [...FORMULA.enterprise_value, ["+", "preferred_equity"]]; // class shares that work like bonds
  }
  if (FORMULA[key]) return FORMULA[key];
  if (key === "shares_now") return [["", "shares_outstanding"], ["×", "split_adjustment"]];
  // ebitda's recipe can differ by company, so believe what the pipeline wrote down
  if (key === "ebitda") {
    const parts = splitProvenance(company?.provenance?.ebitda);
    const known = parts.length > 1 && parts.every(([, k]) => isNum(company?.financials?.[k]));
    return known ? parts : [["", "operating_income"], ["+", "d_and_a"]];
  }
  return null;
}

/**
 * {key, value, unit, formula?, parts?, source?}
 * `facts` is data/provenance/<code>.json when it has been loaded (contract v2):
 * the raw facts behind each number, keyed "financials.total_debt" and so on.
 */
export function trace(company, key, facts = null, depth = 0) {
  // no split since the report: the year-end count is the count, so skip a line
  if (key === "shares_now" && !isNum(company?.market?.split_adjustment)) return trace(company, "shares_outstanding", facts, depth);
  const node = { key, value: valueOf(company, key), unit: unitOf(key) };
  // a company shown in another EV view (src/evview.js) brings the parts with it
  const recipe = company?.recipes?.[key];
  if (recipe) {
    node.formula = recipe.map((r, i) => [i === 0 && r.op !== "−" ? "" : r.op, r.key]);
    node.parts = recipe.map((r) => {
      if (r.key === "market_cap") return trace(company, "market_cap", facts, depth + 1);
      const own = r.as || (isNum(company.original.financials[r.key]) && !r.read ? r.key : null);
      if (own) return { ...trace(company.original, own, facts, depth + 1), key: r.key };
      return { key: r.key, value: r.value, unit: "yen", source: fromFiling(company.original, r.read ? [["", r.read]] : splitProvenance(company.original.provenance?.[r.key]), factsOf(facts, r.key)) };
    });
    return node;
  }
  const formula = depth < 6 ? formulaOf(company, key) : null;
  if (formula) {
    node.formula = formula;
    node.parts = formula.map(([, k]) => trace(company, k, facts, depth + 1));
    return node;
  }
  if (["price", "high_52w", "low_52w", "split_adjustment"].includes(key)) {
    node.source = { kind: "price", provider: company?.market?.provider || null, date: company?.market?.price_date || null };
    return node;
  }
  node.source = fromFiling(company, splitProvenance(company?.provenance?.[key]), factsOf(facts, key));
  return node;
}

function fromFiling(company, parts, facts) {
  return {
    kind: "filing",
    doc_id: company?.doc_id || null, filing_date: company?.filing_date || null,
    fiscal_year_end: company?.fiscal_year_end || null, accounting: company?.accounting || null,
    elements: parts.map(([op, element]) => ({ op, element: company?.provenance?.[element] || element })),
    facts,
  };
}

/** The raw facts recorded for a number: always a list, possibly empty. */
export function factsOf(facts, key) {
  if (!facts) return [];
  const list = facts[`financials.${key}`] || facts[`bridge.${key}`] || facts[key] || [];
  return (Array.isArray(list) ? list : [list]).filter((x) => x && typeof x.element === "string");
}

/** The metric a multiple divides by, as a key `trace` understands. */
export const metricOf = (method) => METRIC_FOR[method];
