// The comps table as text, for a spreadsheet. Pure.

/** One field. Quoted when it has to be, and never something a spreadsheet would run as a formula. */
export function csvField(v, sep = ",") {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return s.includes(sep) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** rows: array of arrays. sep "," for a file, "\t" for the clipboard. */
export function toDelimited(rows, sep = ",") {
  return rows.map((r) => r.map((v) => csvField(v, sep)).join(sep)).join("\r\n");
}

/**
 * Raw numbers (yen, not billions), one company a line, with the filing each line
 * came from. EV and its multiples follow the view on screen, named in `ev_view`;
 * the figures from the report are always the reported ones.
 */
export function compsRows(codes, companies, target) {
  const F = ["revenue", "operating_income", "d_and_a", "ebitda", "net_income", "total_equity", "cash", "total_debt", "non_controlling_interests", "shares_outstanding"];
  const M = ["price", "price_date", "market_cap", "enterprise_value"];
  const X = ["ev_sales", "ev_ebitda", "pe", "pb"];
  const head = ["code", "name_en", "name_ja", "role", "accounting", "fiscal_year_end", "filing_date", "doc_id", "ev_view", ...M, ...F, "preferred_equity", ...X];
  return [head, ...codes.filter((c) => companies[c]).map((code) => {
    const c = companies[code], reported = (c.original || c).financials;
    return [
      code, c.name_en, c.name_ja, code === target ? "selected" : "peer", c.accounting, c.fiscal_year_end, c.filing_date, c.doc_id, c.view || "simple",
      ...M.map((k) => c.market?.[k]), ...F.map((k) => reported?.[k]), (c.original || c).bridge?.preferred_equity, ...X.map((k) => c.multiples?.[k]),
    ];
  })];
}
