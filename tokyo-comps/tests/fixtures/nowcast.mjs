// A SYNTHETIC data/nowcast.json for tests and screenshots: made-up in-year reports, ranges and records in
// the shape nowcast/artefact.py writes and src/nowcast.js reads (tests/nowcast.test.mjs also reads the
// study's own smoke file, so the two cannot drift apart unseen). The only real numbers in it are last year's sales and operating profit,
// taken from comps.json so the made-up year joins the page's own figures. It is built, never committed
// as data, and marked synthetic, which the page prints on itself. TODAY is the day the tests pin.
export const TODAY = "2026-12-24";
/** The day the made-up panel was read: reports filed by then are in. */
export const AS_OF = "2026-12-01";

// One company for every state the section has to say something about.
const CASES = {
  "7203": { regime: "quarterly", restated: "Q1" },                    // after the half-year report, Q3 still to come; its Q1 was restated
  "6503": { regime: "half_year" },                                     // a year with only a half-year report
  "6758": { regime: "quarterly", fy_end: "2026-12-31" },               // after the third-quarter report; its start is "no change" (fell_back)
  "9432": { regime: "quarterly", fy_end: "2026-12-31", missing: "Q3" }, // its third-quarter report was not found
  "7267": { regime: "", reports: 0 },                                  // nothing filed yet this year: the start alone, in a year with one in-year report
  "7201": { regime: "quarterly", dip: true },                          // a loss-making second quarter: profit so far went down
  "9433": { none: "irregular_period" },
  "9434": { none: "no_base_year" },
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
    const fig = (value, name) => ({ value, element: `jppfs_cor:SYNTHETIC${name}`, context: "CurrentYearDuration", source: "statement" });
    const last_year = { fy_end: c.fiscal_year_end, doc_id: c.doc_id, filed: c.filing_date, revenue: fig(revenue, "NetSales"), ...(oi !== null && oi !== undefined && { operating_income: fig(oi, "OperatingIncome") }) };
    if (cs.none) { companies[c.code] = { sector: sectorOf[c.code], fy_end, regime: "quarterly", last_year, reports: [], missing: [], nowcast: { revenue: { status: "none", reason: cs.none }, operating_income: { status: "none", reason: cs.none } } }; return; }
    const retail = sectorOf[c.code] === "retail", share = retail ? { Q1: 0.2, H1: 0.43, Q3: 0.66 } : { Q1: 0.24, H1: 0.49, Q3: 0.74 }, months = { Q1: 3, H1: 6, Q3: 9 };
    const full = revenue * 1.03, profit = oi ? oi * 1.02 : null;
    // a report exists when its filing day (45 days after the period) is not after TODAY
    const due = (p) => add(endOfMonth(fy_end, months[p]), 44);
    const half = cs.regime !== "quarterly", wanted = half ? ["H1"] : ["Q1", "H1", "Q3"];
    const filedBy = wanted.filter((p) => due(p) <= TODAY && p !== cs.missing).slice(0, cs.reports ?? 3);
    // the day and the months of a report are fields the study may not give: one company goes without them
    const reports = filedBy.map((p, i) => ({ period: p, ...(c.code !== "6503" && { period_end: endOfMonth(fy_end, months[p]), months: months[p] }), filed: due(p), doc_id: `SYNTH${k}${p}`, amended: cs.restated === p,
      ytd: { revenue: { value: Math.round(full * share[p] * (1 + 0.004 * i)), element: "jppfs_cor:SYNTHETICNetSales", context: p === "H1" && half ? "InterimDuration" : "CurrentYTDDuration", source: "statement" },
        ...(profit && { operating_income: { value: Math.round(profit * share[p] * (cs.dip && p === "H1" ? 0.3 : 1)), element: "jppfs_cor:SYNTHETICOperatingIncome", context: "CurrentYTDDuration", source: "statement" } }) } }));
    const missing = [...(half ? [{ period: "Q1", reason: "not_filed_regime" }, { period: "Q3", reason: "not_filed_regime" }] : []), ...wanted.filter((p) => !filedBy.includes(p)).map((p) => ({ period: p, reason: p === cs.missing ? "not_found" : "not_due" }))];
    const wide = { start: 0.06, Q1: 0.045, H1: 0.03, Q3: 0.014 }, made = { start: add(start, 85), ...Object.fromEntries(reports.map((r) => [r.period, r.filed])) };
    const q = (mid, w, floor) => Object.fromEntries(Object.entries({ q05: -1.65, q10: -1.28, q25: -0.67, q50: 0, q75: 0.67, q90: 1.4, q95: 1.8 }).map(([key, z]) => [key, Math.max(floor ?? -Infinity, Math.round(mid + z * w))]));
    // sales ship as the plain sum (nothing beat it), profit after a report as "carry"; at the start both are the earlier study's figure
    const points = (mid, scale, target) => ["start", ...reports.map((r) => r.period)].map((p) => {
      const floor = target === "revenue" && p !== "start" ? reports.find((r) => r.period === p).ytd.revenue.value : undefined, range = q(mid, scale * wide[p], floor);
      const rule = p === "start" ? "start" : target === "revenue" ? "rest" : "carry", beside = p === "start" ? "rw" : "rest", same = rule === beside;
      return { point: p, made: made[p], doc_id: p === "start" ? "" : `SYNTH${k}${p}`, rule, n_errors: 300, ytd: p === "start" ? null : reports.find((r) => r.period === p).ytd[target].value, has_range: true, ...(p === "start" && { fell_back: c.code === "6758" }), ...range,
        baseline: { rule: beside, q10: same ? range.q10 : Math.round(range.q10 - 0.2 * scale * wide[p]), q50: same ? range.q50 : Math.round(range.q50 * 0.996), q90: same ? range.q90 : Math.round(range.q90 + 0.25 * scale * wide[p]) } };
    });
    companies[c.code] = { sector: sectorOf[c.code], fy_end, regime: reports.length ? (half ? "half_year" : "quarterly") : "", last_year, reports, missing,
      nowcast: { revenue: { status: "ok", points: points(full, revenue, "revenue") }, operating_income: profit ? { status: "ok", points: points(profit, revenue * 0.25, "operating_income") } : { status: "none", reason: "no_operating_income" } } };
  });
  const years = thin ? 3 : 6;
  const cell = (n, inside, rule = "rest", extra = {}) => ({ rule, n, inside, companies: Math.ceil(n / years), years, miss: 0.012, width: 0.05, by_regime: { quarterly: { n, inside } }, baseline: { rule: rule === "start" ? "rw" : "rest", n, inside: rule === "rest" ? inside : Math.max(0, inside - 3) }, ...extra });
  const h1 = (n, inside, rule) => cell(n, inside, rule, { by_regime: { quarterly: { n: n - 48, inside: inside - 37 }, half_year: { n: 48, inside: 37 } } });
  const all = {
    revenue: { start: cell(160, 118, "start"), Q1: cell(120, 97), H1: failing ? h1(156, 96, "rest") : h1(156, 124, "rest"), Q3: cell(110, 91) },
    // profit: the start runs low (72%), and after the third-quarter report there are too few past ranges
    operating_income: { start: cell(150, 108, "start"), Q1: cell(118, 93, "carry"), H1: h1(150, 119, "carry"), Q3: { ...cell(60, 49, "carry"), years: 3 } },
  };
  const own = (n, inside) => ({ revenue: { H1: { ...cell(n, inside), years: 4 } }, operating_income: { H1: { ...cell(n, inside + 4, "carry"), years: 4 } } });
  const rules = Object.fromEntries(Object.entries(all).map(([target, points]) => [target, Object.fromEntries(Object.entries(points).map(([point, r]) => [point, { rule: r.rule, kept: r.rule === "carry" && point === "H1", show_range: true, n: r.n, inside: r.inside, years: r.years }]))]));
  return { schema: "tokyo-comps/nowcast@1", synthetic, as_of: AS_OF, level: 0.8, display_rule: { band: [0.7, 0.9], min_cells: 100, min_years: 4 }, rules,
    methods: { rw: { name_en: "No change", note_en: "This year like last year." }, start: { name_en: "Start-of-year forecast, held", note_en: "Made-up note for tests." },
      rest: { name_en: "Reported so far + the rest of last year", note_en: "Addition; no model." }, carry: { name_en: "Part of the change so far carried into the rest", note_en: "Made-up note for tests." } },
    companies, record: { all, ...(weak && { autos: own(24, 14), electronics: own(24, 21) }), retail: own(12, 10) } };
}
