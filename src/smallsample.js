// Statistics for very small peer sets. Pure functions, no DOM, no I/O.
//
// A comps table has 4 to 6 peers. At that size the usual tools (standard
// errors, bootstrap intervals, "95% confidence") mostly do not work, but
// everything can be ENUMERATED: every subset of peers, and even every possible
// bootstrap resample. So nothing here is random and every number reproduces.

import { isNum, percentile } from "./valuation.js";

const clean = (xs) => (xs || []).filter(isNum);

export const median = (xs) => percentile(clean(xs), 0.5);

export function mean(xs) {
  const v = clean(xs);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/**
 * Harmonic mean = 1 / average(1/x). For P/E it averages the earnings YIELDS and
 * turns the result back into a multiple, so one peer at 45x (almost no
 * earnings) cannot drag it up the way it drags the plain mean.
 * [10, 20, 45] -> mean 25.0, median 20, harmonic mean 17.4.
 * Defined for positive values only.
 */
export function harmonicMean(xs) {
  const v = clean(xs);
  if (!v.length || v.some((x) => x <= 0)) return null;
  return v.length / v.reduce((a, x) => a + 1 / x, 0);
}

export const ESTIMATORS = { median, harmonic: harmonicMean, mean };

/** The estimate each time one peer is left out: [{ index, estimate }]. */
export function leaveOneOut(xs, estimator = median) {
  const v = clean(xs);
  if (v.length < 2) return [];
  return v.map((_, i) => ({ index: i, estimate: estimator(v.filter((__, j) => j !== i)) }));
}

/** Largest peer set whose subsets we list one by one (2^14 = 16,384). */
export const MAX_ENUMERATED = 14;

/**
 * The estimate for every subset of at least `minSize` values.
 * Returns null above MAX_ENUMERATED: use leave-one-out there instead.
 */
export function subsetEstimates(xs, { minSize = 2, estimator = median } = {}) {
  const v = clean(xs);
  if (v.length > MAX_ENUMERATED) return null;
  const out = [];
  for (let mask = 1; mask < 1 << v.length; mask++) {
    const pick = v.filter((_, i) => mask & (1 << i));
    if (pick.length >= minSize) out.push(estimator(pick));
  }
  return out;
}

/** n choose k, exact for the small n used here. */
export function choose(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/**
 * Chance that the interval from the k-th smallest to the k-th largest of n
 * independent draws contains the true median, whatever the distribution:
 *   1 - 2 * P(Binomial(n, 1/2) <= k - 1)
 * k = 1 is the full min-max range, the widest interval the data can give.
 */
export function medianIntervalCoverage(n, k = 1) {
  if (!(n >= 2) || k < 1 || 2 * k > n) return null;
  let tail = 0;
  for (let i = 0; i < k; i++) tail += choose(n, i);
  return 1 - (2 * tail) / 2 ** n;
}

/**
 * The narrowest [k-th smallest, k-th largest] interval that reaches `level`.
 * With n <= 5 even min-max stays below 95% (93.75% at n = 5), so
 * `reached` is false and the full range is returned with its real coverage.
 */
export function medianInterval(xs, level = 0.95) {
  const v = clean(xs).sort((a, b) => a - b);
  if (v.length < 2) return null;
  let k = 1;
  while (2 * (k + 1) <= v.length && medianIntervalCoverage(v.length, k + 1) >= level) k++;
  const coverage = medianIntervalCoverage(v.length, k);
  return { lo: v[k - 1], hi: v[v.length - k], k, n: v.length, coverage, reached: coverage >= level };
}

/** Largest n for the exact bootstrap: C(19, 10) = 92,378 resamples. */
export const MAX_EXACT_BOOTSTRAP = 10;

/**
 * The exact bootstrap distribution of an estimator: every way of drawing n
 * values with replacement, with its probability, as [{ value, p }] sorted by
 * value. This is what thousands of random resamples only approximate.
 */
export function exactBootstrap(xs, estimator = median) {
  const v = clean(xs).sort((a, b) => a - b);
  const n = v.length;
  if (n < 2 || n > MAX_EXACT_BOOTSTRAP) return null;
  const fact = [1];
  for (let i = 1; i <= n; i++) fact.push(fact[i - 1] * i);
  const acc = new Map();
  const counts = new Array(n).fill(0);
  const visit = (i, left) => {
    if (i === n - 1) {
      counts[i] = left;
      const sample = [];
      let ways = fact[n];
      counts.forEach((c, j) => { ways /= fact[c]; for (let r = 0; r < c; r++) sample.push(v[j]); });
      const e = estimator(sample);
      acc.set(e, (acc.get(e) || 0) + ways / n ** n);
      return;
    }
    for (let c = 0; c <= left; c++) { counts[i] = c; visit(i + 1, left - c); }
  };
  visit(0, n);
  return [...acc].map(([value, p]) => ({ value, p })).sort((a, b) => a.value - b.value);
}

/** Smallest value whose cumulative probability reaches p. */
export function weightedQuantile(dist, p) {
  let c = 0;
  for (const d of dist) {
    c += d.p;
    if (c >= p - 1e-12) return d.value;
  }
  return dist.length ? dist[dist.length - 1].value : null;
}

/**
 * Percentile bootstrap interval, with the reason not to trust it: `distinct` is
 * how many different values the bootstrap could produce at all, and `atRange`
 * says the interval is simply the smallest and largest observation.
 */
export function bootstrapInterval(xs, level = 0.95, estimator = median) {
  const dist = exactBootstrap(xs, estimator);
  if (!dist) return null;
  const a = (1 - level) / 2;
  const v = clean(xs);
  const lo = weightedQuantile(dist, a), hi = weightedQuantile(dist, 1 - a);
  return { lo, hi, level, n: v.length, distinct: dist.length,
    atRange: lo === Math.min(...v) && hi === Math.max(...v) };
}
