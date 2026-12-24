// Pure valuation math for tokyo comps. No DOM, no I/O — imported by the
// browser app and by node tests alike.

export const METHODS = ["ev_sales", "ev_ebitda", "pe", "pb"];

// Which financial line each multiple divides by.
export const METRIC_FOR = {
  ev_sales: "revenue",
  ev_ebitda: "ebitda",
  pe: "net_income",
  pb: "total_equity",
};

export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** Linear-interpolation percentile (same as numpy's default). p in [0, 1]. */
export function percentile(values, p) {
  const xs = values.filter(isNum).sort((a, b) => a - b);
  if (!xs.length) return null;
  if (xs.length === 1) return xs[0];
  const pos = (xs.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo);
}

/** Summary stats of the finite values in `values`. */
export function stats(values) {
  const xs = values.filter(isNum);
  if (!xs.length) return { n: 0, min: null, p25: null, median: null, p75: null, max: null };
  return {
    n: xs.length,
    min: Math.min(...xs),
    p25: percentile(xs, 0.25),
    median: percentile(xs, 0.5),
    p75: percentile(xs, 0.75),
    max: Math.max(...xs),
  };
}

/**
 * Shares outstanding on the same basis as the share price. The annual report
 * counts shares at the fiscal year end; if the stock split since, today's price
 * is per NEW share, so dividing by the old count would overstate every implied
 * price by the split ratio. Market cap and price are already consistent with
 * each other, so their ratio is the count to use.
 */
export function currentShares(company) {
  const m = company?.market || {};
  if (isNum(m.market_cap) && isNum(m.price) && m.market_cap > 0 && m.price > 0) return m.market_cap / m.price;
  const s = company?.financials?.shares_outstanding;
  if (!isNum(s)) return null;
  return s * (isNum(m.split_adjustment) && m.split_adjustment > 0 ? m.split_adjustment : 1);
}

/**
 * Implied share price for `company` if it traded at `multiple` for `method`.
 * EV multiples bridge from enterprise value to equity:
 *   equity = multiple * metric − debt − NCI − preferred + cash
 * Preferred equity (bond-like class shares, today only SoftBank Corp.) is in EV
 * but does not belong to ordinary shareholders. Older data files lack it: zero.
 * Returns null when inputs are missing or shares are not positive.
 */
export function impliedPrice(method, multiple, company) {
  const f = company?.financials || {};
  const shares = currentShares(company);
  const metric = f[METRIC_FOR[method]];
  if (!isNum(multiple) || !isNum(metric) || !isNum(shares) || shares <= 0) return null;
  if (method === "ev_sales" || method === "ev_ebitda") {
    const debt = f.total_debt, cash = f.cash, nci = f.non_controlling_interests ?? 0;
    const preferred = company.bridge?.preferred_equity ?? 0;
    if (!isNum(debt) || !isNum(cash) || !isNum(nci)) return null;
    return (multiple * metric - debt - nci - preferred + cash) / shares;
  }
  return (multiple * metric) / shares;
}

/**
 * Football-field rows for a target against a list of peer companies.
 * Each row: { method, ok, reason?, stats, low, mid, high, lowAll, highAll }
 * `low/mid/high` are implied prices at the peer 25th / median / 75th multiple.
 */
export function footballField(target, peers) {
  return METHODS.map((method) => {
    const peerVals = peers.map((p) => p?.multiples?.[method]).filter(isNum);
    const s = stats(peerVals);
    const metric = target?.financials?.[METRIC_FOR[method]];
    const row = { method, stats: s, ok: false };
    if (s.n < 2) return { ...row, reason: "too_few_peers" };
    if (!isNum(metric)) return { ...row, reason: "target_metric_missing" };
    if (metric <= 0) return { ...row, reason: "target_metric_nonpositive" };
    const low = impliedPrice(method, s.p25, target);
    const mid = impliedPrice(method, s.median, target);
    const high = impliedPrice(method, s.p75, target);
    if (![low, mid, high].every(isNum)) return { ...row, reason: "target_inputs_missing" };
    // If net debt wipes out the equity at the peer median, the method can't
    // value this company (typical for captive-finance balance sheets).
    if (mid <= 0 || high <= 0) return { ...row, reason: "implied_equity_negative" };
    const lowAll = impliedPrice(method, s.min, target);
    const highAll = impliedPrice(method, s.max, target);
    // A share price can't go below zero: clip the low ends of the bars.
    return {
      ...row, ok: true, low: Math.max(0, low), mid, high,
      lowAll: isNum(lowAll) ? Math.max(0, lowAll) : lowAll, highAll,
      clipped: low < 0 || (isNum(lowAll) && lowAll < 0),
    };
  });
}

/**
 * The method the headline verdict should use. EV/EBITDA first (EV/Sales as
 * backup), but P/E first for sectors whose balance sheets distort EV
 * (captive finance, trading). Methods whose premium is beyond ±maxAbs
 * (default 300%) are skipped as not meaningful.
 */
export function headlineMethod(ff, price, sector, maxAbs = 3) {
  const evDistorted = sector === "autos" || sector === "trading";
  const order = evDistorted ? ["pe", "pb", "ev_ebitda", "ev_sales"] : ["ev_ebitda", "ev_sales", "pe", "pb"];
  for (const m of order) {
    const r = ff.find((x) => x.method === m && x.ok);
    if (!r) continue;
    const p = premium(price, r.mid);
    if (isNum(p) && Math.abs(p) <= maxAbs) return r;
  }
  return null;
}

/** Price vs an implied value: +0.12 means 12% premium, −0.12 a 12% discount. */
export function premium(price, implied) {
  if (!isNum(price) || !isNum(implied) || implied <= 0) return null;
  return price / implied - 1;
}

// ---------- formatting ----------

/** Large yen amounts: EN ¥1.2tn / ¥345bn / ¥12m, JA 1.2兆円 / 3,450億円. The
 * decimal stays when it is zero, so a column that adds up on the page looks it. */
export function formatYenBig(v, lang = "en") {
  if (!isNum(v)) return "—";
  const sign = v < 0 ? "−" : "";
  const a = Math.abs(v);
  if (lang === "ja") {
    if (a >= 1e12) return `${sign}${(a / 1e12).toFixed(a >= 1e14 ? 0 : 1)}兆円`;
    if (a >= 1e8) return `${sign}${Math.round(a / 1e8).toLocaleString("ja-JP")}億円`;
    if (a >= 1e4) return `${sign}${Math.round(a / 1e4).toLocaleString("ja-JP")}万円`;
    return `${sign}${Math.round(a).toLocaleString("ja-JP")}円`;
  }
  if (a >= 1e12) return `${sign}¥${(a / 1e12).toFixed(a >= 1e14 ? 0 : 1)}tn`;
  if (a >= 1e9) return `${sign}¥${Math.round(a / 1e9).toLocaleString("en-US")}bn`;
  if (a >= 1e6) return `${sign}¥${Math.round(a / 1e6).toLocaleString("en-US")}m`;
  return `${sign}¥${Math.round(a).toLocaleString("en-US")}`;
}

/** Share prices: ¥3,718 (EN) / 3,718円 (JA). */
export function formatPrice(v, lang = "en") {
  if (!isNum(v)) return "—";
  const sign = v < 0 ? "−" : "";
  const n = Math.round(Math.abs(v)).toLocaleString(lang === "ja" ? "ja-JP" : "en-US");
  return lang === "ja" ? `${sign}${n}円` : `${sign}¥${n}`;
}

export function formatMultiple(v) {
  if (!isNum(v)) return "n/m";
  return `${v.toFixed(1)}x`;
}

export function formatPct(v) {
  if (!isNum(v)) return "—";
  const s = (Math.abs(v) * 100).toFixed(1);
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${s}%`;
}

/** "Nice" axis ticks covering [lo, hi]. */
export function niceTicks(lo, hi, target = 5) {
  if (!isNum(lo) || !isNum(hi) || hi <= lo) return [];
  const raw = (hi - lo) / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const start = Math.ceil(lo / step) * step;
  const out = [];
  for (let v = start; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}
