// A SYNTHETIC data/nowcast.json for tests and screenshots: made-up in-year reports, ranges and records in
// the shape src/nowcast.js reads. The only real numbers in it are last year's sales and operating profit,
// taken from comps.json so the made-up year joins the page's own figures. It is built, never committed
// as data, and marked synthetic, which the page prints on itself. TODAY is the day the tests pin.
export const TODAY = "2026-12-24";

// One company for every state the section has to say something about.
const CASES = {
  "7203": { regime: "quarterly", restated: "Q1" },                    // after the half-year report, Q3 still to come; its Q1 was restated
  "6503": { regime: "half_year" },                                     // a year with only a half-year report
  "6758": { regime: "quarterly", fy_end: "2026-12-31" },               // after the third-quarter report
  "9432": { regime: "quarterly", fy_end: "2026-12-31", missing: "Q3" }, // its third-quarter report was not found
  "7267": { regime: "quarterly", reports: 0 },                         // nothing filed yet this year: the start alone
  "7201": { regime: "quarterly", dip: true },                          // a loss-making second quarter: profit so far went down
  "9433": { none: "changed_year_end" },
  "9434": { none: "no_last_year" },
  "7270": { regime: "quarterly", fy_end: "2026-08-31" },               // the annual report is due and not here
  "7269": { regime: "quarterly", fy_end: "same" },                     // the year is already in comps.json
};
const add = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const endOfMonth = (iso, months) => { const [y, m] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 12 + months, 0)).toISOString().slice(0, 10); };

/**
 *   failing   after the half-year report the ranges for sales held too rarely: no range there
 *   thin      every count comes from three fiscal years: too few to show any range
 *   weak      railways' and autos' own count after the half-year report is under the floor
 */
export function syntheticNowcast(universe, comps, { synthetic = true, failing = false, thin = false, weak = true } = {}) {
  const companies = {}, sectorOf = {};
  for (const [id, s] of Object.entries(universe.sectors)) for (const c of Object.keys(s.companies)) sectorOf[c] = id;
  Object.values(comps.companies).filter((c) => c.financials?.revenue && c.fiscal_year_end).forEach((c, k) => {
    const cs = CASES[c.code] ?? { regime: k % 2 ? "half_year" : "quarterly" }, { revenue, operating_income: oi } = c.financials;
    const next = `${+c.fiscal_year_end.slice(0, 4) + 1}${c.fiscal_year_end.slice(4)}`, fy_end = cs.fy_end === "same" ? c.fiscal_year_end : cs.fy_end ?? next, start = add(endOfMonth(fy_end, 0), 1);
    const last_year = { fy_end: c.fiscal_year_end, doc_id: c.doc_id, filed: c.filing_date, revenue, operating_income: oi ?? null, element: { revenue: "jpcrp_cor:SYNTHETICRevenue", operating_income: "jpcrp_cor:SYNTHETICOperatingIncome" } };
    if (cs.none) { companies[c.code] = { fy_end, regime: "quarterly", last_year, reports: [], missing: [], nowcast: { revenue: { status: "none", reason: cs.none }, operating_income: { status: "none", reason: cs.none } } }; return; }
    const retail = sectorOf[c.code] === "retail", share = retail ? { Q1: 0.2, H1: 0.43, Q3: 0.66 } : { Q1: 0.24, H1: 0.49, Q3: 0.74 }, months = { Q1: 3, H1: 6, Q3: 9 };
    const full = revenue * 1.03, profit = oi ? oi * 1.02 : null;
    // a report exists when its filing day (45 days after the period) is not after TODAY
    const due = (p) => add(endOfMonth(fy_end, months[p]), 44);
    const filedBy = (cs.regime === "half_year" ? ["H1"] : ["Q1", "H1", "Q3"]).filter((p) => due(p) <= TODAY && p !== cs.missing).slice(0, cs.reports ?? 3);
    const reports = filedBy.map((p, i) => ({ period: p, period_end: endOfMonth(fy_end, months[p]), months: months[p], filed: due(p), doc_id: `SYNTH${k}${p}`, restated: cs.restated === p,
      ytd: { revenue: { value: Math.round(full * share[p] * (1 + 0.004 * i)), element: "jppfs_cor:SYNTHETICNetSales", context: p === "H1" && cs.regime === "half_year" ? "InterimDuration" : "CurrentYTDDuration" },
        ...(profit && { operating_income: { value: Math.round(profit * share[p] * (cs.dip && p === "H1" ? 0.3 : 1)), element: "jppfs_cor:SYNTHETICOperatingIncome", context: "CurrentYTDDuration" } }) } }));
    const wide = { start: 0.06, Q1: 0.045, H1: 0.03, Q3: 0.014 }, made = { start: add(start, 85), ...Object.fromEntries(reports.map((r) => [r.period, r.filed])) };
    const q = (mid, w, floor) => Object.fromEntries(Object.entries({ q05: -1.65, q10: -1.28, q25: -0.67, q50: 0, q75: 0.67, q90: 1.4, q95: 1.8 }).map(([key, z]) => [key, Math.max(floor ?? -Infinity, Math.round(mid + z * w))]));
    const points = (mid, scale, target) => ["start", ...reports.map((r) => r.period)].map((p) => {
      const floor = target === "revenue" && p !== "start" ? reports.find((r) => r.period === p).ytd.revenue.value : undefined, range = q(mid, scale * wide[p], floor);
      return { point: p, made: made[p], doc_id: p === "start" ? c.doc_id : `SYNTH${k}${p}`, rule: "carry", ...range, baseline: { rule: "ytd_rest", q10: Math.round(range.q10 - 0.2 * scale * wide[p]), q50: Math.round(range.q50 * 0.996), q90: Math.round(range.q90 + 0.25 * scale * wide[p]) } };
    });
    companies[c.code] = { fy_end, regime: cs.regime, last_year, reports, missing: cs.missing ? [{ period: cs.missing, reason: "not_found" }] : [],
      nowcast: { revenue: { status: "ok", points: points(full, revenue, "revenue") }, operating_income: profit ? { status: "ok", points: points(profit, revenue * 0.25, "operating_income") } : { status: "none", reason: "no_operating_income" } } };
  });
  const years = thin ? 3 : 6;
  const cell = (n, inside, extra = {}) => ({ rule: "carry", n, inside, companies: Math.ceil(n / years), years, baseline: { rule: "ytd_rest", n, inside: Math.max(0, inside - 3) }, ...extra });
  const h1 = (n, inside) => cell(n, inside, { by_regime: { quarterly: { n: n - 48, inside: inside - 37 }, half_year: { n: 48, inside: 37 } } });
  const all = {
    revenue: { start: cell(160, 118), Q1: cell(120, 97), H1: failing ? h1(156, 96) : h1(156, 124), Q3: cell(110, 91) },
    // profit: the start runs low (72%), and after the third-quarter report there are too few past ranges
    operating_income: { start: cell(150, 108), Q1: cell(118, 93), H1: h1(150, 119), Q3: { ...cell(60, 49), years: 3 } },
  };
  const own = (n, inside) => ({ revenue: { H1: { ...cell(n, inside), years: 4 } }, operating_income: { H1: { ...cell(n, inside + 4), years: 4 } } });
  return { schema: "tokyo-comps/nowcast@1", synthetic, as_of: TODAY, level: 0.8,
    methods: { carry: { name_en: "Carry (made-up note)", name_ja: "持ち越し（テスト用）", note_en: "Made-up method note for tests.", note_ja: "テスト用の説明文です。", kept: false },
      ytd_rest: { name_en: "Reported so far + last year's remaining months", name_ja: "これまでの実績＋前期の残りの月", note_en: "Addition.", note_ja: "足し算です。", kept: false } },
    companies, record: { all, ...(weak && { autos: own(24, 14), electronics: own(24, 21) }), retail: own(12, 10) } };
}
