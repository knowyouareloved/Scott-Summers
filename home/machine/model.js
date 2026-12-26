// The locked model's forecast for one company, worked out in the page. It is tokyo-comps/arena/hier.py (Fit.predictive and
// mixture_quantiles) and arena/cases.py (Case.year) in JavaScript, fed with the posterior draws that home/tools/machine.py
// wrote down. home/tests/machine.test.mjs holds it to the forecasts in arena/record/2026/forecasts.csv.

/** A stored column: [low, step, [k, k, ...]] is low + step k. */
export const unpack = ([low, step, ks]) => Float64Array.from(ks, (k) => low + step * k);
export const columns = (packed) => Object.fromEntries(Object.entries(packed).map(([k, v]) => [k, unpack(v)]));

// ---------- Student's t ----------
function lnGamma(x) { // Stirling's series after shifting x above 10
  let shift = 0;
  while (x < 10) { shift += Math.log(x); x += 1; }
  const i = 1 / x, z = i * i;
  return (x - 0.5) * Math.log(x) - x + 0.9189385332046728 + i * (1 / 12 - z * (1 / 360 - z * (1 / 1260 - z * (1 / 1680 - z / 1188)))) - shift;
}
/** The continued fraction of the incomplete beta function, which converges fast for x < (a + 1) / (a + b + 2). */
function fraction(a, b, x) {
  const TINY = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1), h;
  d = 1 / (Math.abs(d) < TINY ? TINY : d); h = d;
  for (let m = 1; m < 300; m += 1) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    for (const v of [even, odd]) { d = 1 + v * d; d = 1 / (Math.abs(d) < TINY ? TINY : d); c = 1 + v / c; if (Math.abs(c) < TINY) c = TINY; h *= d * c; }
    if (Math.abs(d * c - 1) < 1e-15) break;
  }
  return h;
}
/** The distribution function of Student's t with nu degrees of freedom, as a function of t. */
export function student(nu) {
  const a = nu / 2, b = 0.5, ln = lnGamma(a + b) - lnGamma(a) - lnGamma(b);
  return (t) => {
    const x = nu / (nu + t * t), y = (t * t) / (nu + t * t);
    if (t === 0) return 0.5;
    const front = Math.exp(ln + a * Math.log(x) + b * Math.log(y));
    const both = x < (a + 1) / (a + b + 2) ? (front * fraction(a, b, x)) / a : 1 - (front * fraction(b, a, y)) / b; // P(|T| > |t|)
    return t < 0 ? both / 2 : 1 - both / 2;
  };
}

// ---------- quantiles ----------
/** numpy.interp for rising xs. */
export function interp(at, xs, ys) {
  let k = 0;
  return at.map((x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
    if (x < xs[k]) k = 0;
    while (xs[k + 1] <= x) k += 1;
    return ys[k] + ((ys[k + 1] - ys[k]) * (x - xs[k])) / (xs[k + 1] - xs[k]);
  });
}
const median = (v) => { const s = Float64Array.from(v).sort(), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
/** The levels a distribution is carried on, 0.5% to 99.5% (arena/config.py, FINE). */
export const FINE = Array.from({ length: 199 }, (_, k) => (k + 1) / 200);

/** Quantiles of an equal mixture of Student-t's: its distribution function on a grid, read backwards, twice. */
export function mixtureQuantiles({ centre, scale, cdf }, levels = FINE, knots = 160) {
  const n = centre.length, height = (xs) => xs.map((x) => { let sum = 0; for (let d = 0; d < n; d += 1) sum += cdf[d]((x - centre[d]) / scale[d]); return sum / n; });
  const middle = median(centre);
  let far = 0, widest = 0;
  for (let d = 0; d < n; d += 1) { far = Math.max(far, Math.abs(centre[d] - middle)); widest = Math.max(widest, scale[d]); }
  const reach = far + 60 * widest, grid = Array.from({ length: knots }, (_, k) => middle + (reach * Math.sinh(-9 + (18 * k) / (knots - 1))) / Math.sinh(9));
  const around = [levels[0] / 2, ...levels.flatMap((q, k) => (k ? [(levels[k - 1] + q) / 2, q] : [q])), (1 + levels[levels.length - 1]) / 2];
  const near = interp(around, height(grid), grid);
  return interp(levels, height(near), near);
}

// ---------- one company ----------
/** What the three figures say: last year's rest against its first half (w'), and the change of the first half (y), both as logs. */
export const signals = ({ last, lastHalf, half }) => ({ before: Math.log((last - lastHalf) / lastHalf), change: Math.log(half / lastHalf) });

/** One Student-t for each posterior draw. `shared`: the columns of draws.json. `own`: a, omega, c of one company (and, for a
 *  company of another fit, its own copies of the shared columns). Then sales = half (1 + e^w). */
export function predictive(shared, own, unit, { before, change }, cdfs) {
  const v = { ...shared, ...own }, n = v.rho.length, centre = new Float64Array(n), scale = new Float64Array(n);
  for (let d = 0; d < n; d += 1) {
    centre[d] = unit * (v.a[d] + v.rho[d] * (before / unit - v.a[d]) - (v.c[d] * change) / unit + v.u[d]);
    scale[d] = unit * Math.exp(v.lam[d] + v.omega[d] + v.h[d] + v.kappa[d]); // kappa: today every such report is a half-year report
  }
  return { centre, scale, cdf: cdfs ?? Array.from(v.nu, student) };
}
/** A company the model has not met: its usual shape and its own uncertainty are drawn from its sector. */
export function stranger(shared, sector) {
  const n = shared.rho.length, a = new Float64Array(n), omega = new Float64Array(n);
  for (let d = 0; d < n; d += 1) { a[d] = sector.m[d] + shared.tau_a[d] * shared.z_a[d]; omega[d] = shared.tau_omega[d] * shared.z_omega[d]; }
  return { a, omega, c: sector.c };
}
/** The year's sales at the FINE levels, in the unit the figures came in. */
export function forecast(shared, own, unit, figures, cdfs) {
  return mixtureQuantiles(predictive(shared, own, unit, signals(figures), cdfs)).map((w) => figures.half * (1 + Math.exp(w)));
}
/** The value at a level that is on the FINE grid. */
export const at = (quantiles, level) => quantiles[Math.round(level * 200) - 1];
/** Twenty equally likely years: the middles of twenty equal slices of the distribution. */
export const twenty = (quantiles) => Array.from({ length: 20 }, (_, k) => at(quantiles, (k + 0.5) / 20));

/** The two rules of thumb the forecast stands beside. Without earlier years the usual share is last year's. */
export const plainSum = ({ last, lastHalf, half }) => half + last - lastHalf;
export const ownShare = ({ last, lastHalf, half }, usual = lastHalf / last) => half / usual;
