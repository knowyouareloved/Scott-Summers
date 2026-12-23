// A SYNTHETIC data/forecasts.json for tests and screenshots: made-up history, ranges and records
// in the shape src/forward.js reads. The only real numbers in it are the last reported year, taken
// from comps.json so that the page's own figures and the made-up years before them join up.
// It is built, never committed as data, and marked synthetic, which the page prints on itself.
const NONE = new Set(["9433"]), SWITCHED = new Set(["7203", "6503", "9432"]); // one company without a forecast, three that changed standard
const wave = (i, k) => Math.sin(i * 2.3 + k * 1.7); // fixed, so every run gives the same file

export function syntheticForecasts(universe, comps, { synthetic = true, failing = false } = {}) {
  const companies = {}, sectorOf = {};
  for (const [id, s] of Object.entries(universe.sectors)) for (const c of Object.keys(s.companies)) sectorOf[c] = id;
  Object.values(comps.companies).filter((c) => c.financials?.revenue).forEach((c, k) => {
    const { revenue, operating_income: oi } = c.financials, year = +c.fiscal_year_end.slice(0, 4), day = c.fiscal_year_end.slice(4);
    const history = Array.from({ length: 7 }, (_, i) => {
      const back = 6 - i, sales = Math.round(revenue * (1 - 0.05 * back + (back ? 0.03 * wave(i, k) : 0)));
      const margin = oi === null || oi === undefined ? null : oi / revenue + (back ? 0.012 * wave(i + 3, k) : 0);
      return { fy_end: `${year - back}${day}`, revenue: sales, operating_margin: margin, operating_income: margin === null ? null : back ? Math.round(sales * margin) : oi,
        standard: back > 3 && SWITCHED.has(c.code) ? "JGAAP" : c.accounting, doc_id: `SYNTH${k}${i}`, restated: i === 4, element: { revenue: "jpcrp_cor:SYNTHETICSummaryOfBusinessResults", operating_income: "jpigp_cor:SYNTHETIC" } };
    });
    const q = (mid, w) => ({ q05: mid - 1.65 * w, q10: mid - 1.28 * w, q25: mid - 0.67 * w, q50: mid, q75: mid + 0.67 * w, q90: mid + 1.4 * w, q95: mid + 1.8 * w });
    const steps = (mid, w) => [1, 2].map((h) => ({ h, fy_end: `${year + h}${day}`, ...q(mid, w * Math.sqrt(h)) }));
    const none = (reason) => ({ status: "none", reason });
    const ok = (mid, w) => ({ status: "ok", method: "pooled", horizons: steps(mid, w) });
    companies[c.code] = { base_fy: c.fiscal_year_end, as_of: c.filing_date, doc_id: c.doc_id, history,
      forecasts: NONE.has(c.code) ? { revenue: none("standard_change"), operating_margin: none("standard_change"), operating_income: none("standard_change") }
        : { revenue: ok(revenue * 1.03, revenue * 0.06), operating_margin: oi ? ok(oi / revenue, 0.012) : none("no_operating_income"), operating_income: oi ? ok(oi * 1.02, revenue * 0.0125) : none("no_operating_income") } };
  });
  const record = (n, inside, miss, base) => ({ 1: { method: "pooled", n, companies: Math.ceil(n / 4), years: 4, inside, miss, baseline: "last_year", baseline_miss: base }, 2: { method: "pooled", n: n - 10, companies: Math.ceil(n / 4), years: 3, inside: Math.round((n - 10) * 0.76), miss: miss * 1.5, baseline: "last_year", baseline_miss: base * 1.5 } });
  const all = { revenue: record(160, 131, 0.052, 0.061), operating_margin: record(150, 117, 0.0121, 0.0119), operating_income: record(150, 118, 0.0128, 0.0131) };
  if (failing) all.revenue = record(160, 96, 0.052, 0.061);
  return { schema: "tokyo-comps/forecasts@1", synthetic, generated_at: "2026-12-23T00:00:00Z", level: 0.8,
    methods: { pooled: { name_en: "Pooled growth and margin", name_ja: "業種でまとめた推定", note_en: "Made-up method note for tests.", note_ja: "テスト用の説明文です。", kept: false } },
    companies, record: { all, autos: { revenue: record(24, 19, 0.07, 0.066), operating_margin: record(24, 20, 0.011, 0.013), operating_income: record(24, 20, 0.012, 0.014) }, retail: { revenue: record(12, 10, 0.03, 0.04) } } };
}
