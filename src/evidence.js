// What can this small sample say about multiples? Pure functions, no DOM, no I/O.
//
// 1. Pricing errors: value each company from its peers only, compare with the
//    market, and ask which multiple comes closest.
// 2. Fundamentals: P/B against return on equity, and other two-variable pictures.
//
// Everything is descriptive. A large error means "the peers' multiple does not
// describe this company", not that the market price is wrong.

import { METHODS, impliedPrice, isNum } from "./valuation.js";
import { ESTIMATORS, choose, medianIntervalCoverage } from "./smallsample.js";

// ---------- leave-one-out pricing errors ----------

/**
 * Price each company with the multiple of the OTHER companies in its sector.
 *
 * error = ln(implied price / market price). Logs make "twice" and "half"
 * equally wrong: +0.69 and -0.69. When the bridge leaves no equity value the
 * method has failed for that company: `failed: true`, counted as the worst
 * possible error, not dropped. Dropping failures would flatter EV multiples.
 *
 * options.multiple(company) and options.implied(x, company) select an adjusted view.
 */
export function pricingErrors(companies, method, options = {}) {
  const multiple = options.multiple || ((c) => c?.multiples?.[method]);
  const implied = options.implied || ((x, c) => impliedPrice(method, x, c));
  const estimator = ESTIMATORS[options.estimator || "median"];
  const rows = [];
  for (const c of companies) {
    const price = c?.market?.price;
    const own = multiple(c);
    const peers = companies.filter((p) => p !== c && p.sector === c.sector).map(multiple).filter(isNum);
    // No own multiple (a loss, no EBITDA) means the method does not apply here.
    if (!isNum(price) || !isNum(own) || peers.length < 2) continue;
    const value = implied(estimator(peers), c);
    if (!isNum(value)) continue;
    const failed = value <= 0;
    rows.push({ code: c.code, sector: c.sector, n: peers.length, implied: value, failed,
      error: failed ? null : Math.log(value / price), abs: failed ? Infinity : Math.abs(Math.log(value / price)) });
  }
  return rows;
}

const sorted = (xs) => [...xs].sort((a, b) => a - b);
function middle(xs) {
  const v = sorted(xs), n = v.length;
  if (!n) return null;
  return n % 2 ? v[(n - 1) / 2] : v[n / 2 - 1] === v[n / 2] ? v[n / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
}

/**
 * Summary of pricing errors: the typical size, how often the method lands
 * within 25% of the market price, and an order-statistic interval for the
 * median (at least 95% when n >= 6; `coverage` is the exact figure).
 * An error of 0.41 means the implied price is typically off by a factor of 1.5.
 */
export function errorSummary(rows) {
  const abs = sorted(rows.map((r) => r.abs)), n = abs.length;
  if (!n) return { n: 0, failed: 0, median: null, within25: null, lo: null, hi: null, coverage: null };
  let k = 1;
  while (2 * (k + 1) <= n && medianIntervalCoverage(n, k + 1) >= 0.95) k++;
  const near = rows.filter((r) => !r.failed && Math.abs(Math.exp(r.error) - 1) <= 0.25).length;
  return { n, failed: rows.filter((r) => r.failed).length, median: middle(abs), within25: near / n,
    lo: abs[k - 1], hi: abs[n - k], coverage: n >= 2 ? medianIntervalCoverage(n, k) : null };
}

/** Exact two-sided sign test: are `wins` out of wins + losses compatible with a coin? */
export function signTest(wins, losses) {
  const n = wins + losses, k = Math.min(wins, losses);
  if (!n) return 1;
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += choose(n, i);
  return Math.min(1, (2 * tail) / 2 ** n);
}

/**
 * Holm's correction. Trying six comparisons gives six chances of a fluke, so the
 * smallest p-value is multiplied by 6, the next by 5, and so on.
 */
export function holm(ps) {
  const order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(ps.length);
  let running = 0;
  order.forEach(([p, i], rank) => {
    running = Math.max(running, Math.min(1, p * (ps.length - rank)));
    out[i] = running;
  });
  return out;
}

/**
 * Compare every pair of methods on the companies both can price.
 * `rowsByMethod` maps a name to pricingErrors() rows. A win is a smaller absolute
 * error. `sectors` counts, sector by sector, which method has the smaller median
 * error: errors inside a sector share peers and are not independent, so the
 * company-level p-value is too optimistic and the sector count is the honest one.
 */
export function comparePairs(rowsByMethod) {
  const names = Object.keys(rowsByMethod), pairs = [];
  names.forEach((a, i) => names.slice(i + 1).forEach((b) => {
    const other = new Map(rowsByMethod[b].map((r) => [r.code, r]));
    const both = rowsByMethod[a].filter((r) => other.has(r.code)).map((r) => [r, other.get(r.code)]);
    const wins = both.filter(([x, y]) => x.abs < y.abs).length;
    const losses = both.filter(([x, y]) => x.abs > y.abs).length;
    let sectorWins = 0, sectorLosses = 0;
    for (const s of new Set(both.map(([x]) => x.sector))) {
      const mine = both.filter(([x]) => x.sector === s);
      const ma = middle(mine.map(([x]) => x.abs)), mb = middle(mine.map(([, y]) => y.abs));
      if (ma < mb) sectorWins++;
      else if (ma > mb) sectorLosses++;
    }
    pairs.push({ a, b, n: both.length, wins, losses, p: signTest(wins, losses),
      sectors: { wins: sectorWins, losses: sectorLosses, p: signTest(sectorWins, sectorLosses) } });
  }));
  const adj = holm(pairs.map((p) => p.p)), adjS = holm(pairs.map((p) => p.sectors.p));
  pairs.forEach((p, i) => { p.pHolm = adj[i]; p.sectors.pHolm = adjS[i]; });
  return pairs;
}

/**
 * The whole comparison for the site. `best` is a method only if it beats every
 * other one after Holm's correction at BOTH the company and the sector level;
 * otherwise null: the sample cannot tell.
 */
export function whichMultiple(companies, methods = METHODS, optionsFor = () => ({})) {
  const rows = {}, summary = {};
  for (const m of methods) {
    rows[m] = pricingErrors(companies, m, optionsFor(m));
    summary[m] = errorSummary(rows[m]);
  }
  const pairs = comparePairs(rows);
  const beats = (m, p) => p.pHolm < 0.05 && p.sectors.pHolm < 0.05
    && (p.a === m ? p.wins > p.losses : p.losses > p.wins);
  const best = methods.find((m) => pairs.filter((p) => p.a === m || p.b === m).every((p) => beats(m, p))) || null;
  return { rows, summary, pairs, best };
}

/** The result in plain words. `label(method)` gives the display name. */
export function whichMultipleText(result, lang = "en", label = (m) => m) {
  const companies = new Set(Object.values(result.rows).flat().map((r) => r.code)).size;
  const sectors = new Set(Object.values(result.rows).flat().map((r) => r.sector)).size;
  if (result.best) {
    return lang === "ja" ? `この標本では、${label(result.best)}による株価の誤差が他の倍率より小さくなりました。`
      : `In this sample ${label(result.best)} prices companies with smaller errors than the other multiples.`;
  }
  return lang === "ja"
    ? `${companies}社・${sectors}業種だけでは、どの倍率が最も株価をよく説明するかは判断できません。誤差の差は偶然の範囲内です。`
    : `With ${companies} companies in ${sectors} sectors we cannot tell which multiple prices them best: the differences are within what chance would produce.`;
}

// ---------- fundamentals ----------

/** Return on equity on closing equity, the same equity P/B divides by. */
export function returnOnEquity(company) {
  const f = company?.financials || {};
  return isNum(f.net_income) && isNum(f.total_equity) && f.total_equity > 0 ? f.net_income / f.total_equity : null;
}

/**
 * The cost of equity r at which today's P/B is exactly fair, if this year's ROE
 * lasted forever and profits grew at g:
 *   P/B = (ROE - g) / (r - g)   =>   r = g + (ROE - g) / (P/B)
 * With g = 0 it collapses to net income / market cap, the inverse of P/E, so it
 * carries no more information than the P/E. A reading aid for the P/B-ROE chart,
 * not an estimate of anyone's required return. null when ROE <= g, where the
 * formula has no meaning.
 */
export function impliedCostOfEquity(company, g = 0) {
  const roe = returnOnEquity(company), pb = company?.multiples?.pb;
  if (!isNum(roe) || !isNum(pb) || pb <= 0 || roe <= g) return null;
  return g + (roe - g) / pb;
}

/** P/B the identity gives for a return on equity: draws the constant-r lines. */
export function justifiedPB(roe, r, g = 0) {
  return isNum(roe) && r > g ? (roe - g) / (r - g) : null;
}

/** Least-squares line with R². null below 3 points or with no spread in x. */
export function fitLine(points) {
  const p = points.filter((q) => isNum(q.x) && isNum(q.y)), n = p.length;
  if (n < 3) return null;
  const mx = p.reduce((a, q) => a + q.x, 0) / n, my = p.reduce((a, q) => a + q.y, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (const q of p) { sxx += (q.x - mx) ** 2; sxy += (q.x - mx) * (q.y - my); syy += (q.y - my) ** 2; }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return { n, slope, intercept: my - slope * mx, r2: syy === 0 ? null : (sxy * sxy) / (sxx * syy) };
}

/** Spearman rank correlation (ties share the average rank): ignores outliers' size. */
export function rankCorrelation(points) {
  const p = points.filter((q) => isNum(q.x) && isNum(q.y));
  const ranks = (vs) => vs.map((v) => vs.filter((w) => w < v).length + (vs.filter((w) => w === v).length + 1) / 2);
  const rx = ranks(p.map((q) => q.x)), ry = ranks(p.map((q) => q.y));
  const fit = fitLine(rx.map((x, i) => ({ x, y: ry[i] })));
  return fit && fit.r2 !== null ? Math.sign(fit.slope) * Math.sqrt(fit.r2) : null;
}

/**
 * A line plus how much it owes to single points: refit without each company and
 * without each sector. Points are { x, y, code, sector }.
 */
export function fitWithSensitivity(points) {
  const p = points.filter((q) => isNum(q.x) && isNum(q.y));
  const fit = fitLine(p);
  if (!fit) return null;
  const range = (fits) => {
    const ok = fits.filter((f) => f.fit);
    if (!ok.length) return null;
    const by = ok.sort((a, b) => a.fit.slope - b.fit.slope);
    return { lo: by[0].fit.slope, loWithout: by[0].id, hi: by[by.length - 1].fit.slope, hiWithout: by[by.length - 1].id,
      r2lo: Math.min(...ok.map((f) => f.fit.r2)), r2hi: Math.max(...ok.map((f) => f.fit.r2)) };
  };
  return { ...fit, rank: rankCorrelation(p),
    withoutCompany: range(p.map((q) => ({ id: q.code, fit: fitLine(p.filter((o) => o !== q)) }))),
    withoutSector: range([...new Set(p.map((q) => q.sector))].map((s) => ({ id: s, fit: fitLine(p.filter((o) => o.sector !== s)) }))) };
}

/** Points for the P/B-ROE chart. */
export const pbRoePoints = (companies) => companies
  .map((c) => ({ code: c.code, sector: c.sector, x: returnOnEquity(c), y: c.multiples?.pb }))
  .filter((p) => isNum(p.x) && isNum(p.y));

/** Points for EV/EBITDA against EBITDA margin. */
export const marginPoints = (companies) => companies
  .map((c) => ({ code: c.code, sector: c.sector, y: c.multiples?.ev_ebitda,
    x: isNum(c.financials?.ebitda) && c.financials?.revenue > 0 ? c.financials.ebitda / c.financials.revenue : null }))
  .filter((p) => isNum(p.x) && isNum(p.y));
