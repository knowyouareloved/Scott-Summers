// How a company borrows from its sector. borrow.json holds 200 draws of the model fitted WITHOUT one company; here its years are
// put back, and the model's belief about its usual shape follows by Bayes' rule: how likely are these years, if the usual shape
// were this? No sampler is needed for one company, so it can be done while a dot is being dragged. The company's own weight on
// what all companies share comes in through the sum over the draws. Tested against whole new fits in home/tests/machine.test.mjs.
import { columns, unpack } from "./model.js";

export const shareOf = (w) => 1 / (1 + Math.exp(w)), wOf = (share) => Math.log((1 - share) / share);
/** Five points and weights that stand for a normal distribution (Gauss and Hermite), for the company's own scale. */
const NODES = [[-2.8569700138728, 0.0112574113277207], [-1.3556261799742, 0.222075922005613], [0, 0.533333333333333], [1.3556261799742, 0.222075922005613], [2.8569700138728, 0.0112574113277207]];

export function readBorrow(file) {
  if (file?.schema !== "scott-summers/machine-borrow@1") throw new Error("borrow.json is not what this page reads");
  return { ...file, columns: columns(file.columns), effects: Object.fromEntries(Object.entries(file.effects).map(([y, [u, h]]) => [y, { u: unpack(u), h: unpack(h) }])) };
}

/** The company's years with some of them moved: a moved year is also "last year" for the year after it. */
export function moved(years, shares) {
  const w = years.map((y, i) => (shares[i] === null || shares[i] === undefined ? y.w : wOf(shares[i])));
  return years.map((y, i) => ({ ...y, w: w[i], before: y.before !== null && i && shares[i - 1] !== null && shares[i - 1] !== undefined ? w[i - 1] : y.before }));
}

/** Three beliefs about the usual share, as heights over `grid` (shares, rising): the sector's, the company's own years' alone, and both together. */
export function beliefs({ columns: v, effects, unit }, years, grid) {
  const n = v.rho.length, G = grid.length, as = grid.map((s) => wOf(s) / unit), sector = new Float64Array(G), alone = new Float64Array(G), both = new Float64Array(G);
  const slope = new Float64Array(years.length), rest = new Float64Array(years.length), like = new Float64Array(G);
  for (let d = 0; d < n; d += 1) {
    const rho = v.rho[d], nu = v.nu[d], ta = v.tau_a[d], prior = as.map((a) => Math.exp(-0.5 * ((a - v.m[d]) / ta) ** 2) / ta);
    for (let g = 0; g < G; g += 1) sector[g] += prior[g];
    if (!years.length) continue;
    for (const [z, weight] of NODES) {
      let scales = 0; // each year as (rest - slope a), a number of its own spreads away from what was expected
      years.forEach((y, i) => {
        const e = y.y === null ? null : effects[y.cohort];
        const log = v.lam[d] + v.tau_omega[d] * z + (e ? e.h[d] + (y.half ? v.kappa[d] : 0) : -0.5 * Math.log(1 - rho * rho)), sd = Math.exp(log);
        slope[i] = (e ? 1 - rho : 1) / sd;
        rest[i] = (y.w / unit - (e ? (rho * y.before) / unit - (v.c[d] * y.y) / unit + e.u[d] : 0)) / sd;
        scales += log;
      });
      const level = weight * Math.exp(years.length * constant(nu) - scales);
      for (let g = 0; g < G; g += 1) {
        let all = 1;
        for (let i = 0; i < years.length; i += 1) { const e = rest[i] - slope[i] * as[g]; all *= 1 + (e * e) / nu; }
        like[g] = level * all ** (-0.5 * (nu + 1));
        alone[g] += like[g]; both[g] += like[g] * prior[g];
      }
    }
  }
  // heights over a are heights over the share once they are multiplied by |da / dshare|
  const toShare = (h) => normal(Float64Array.from(h, (x, g) => x / (unit * grid[g] * (1 - grid[g]))), grid);
  return { sector: toShare(sector), alone: years.length ? toShare(alone) : null, both: years.length ? toShare(both) : toShare(sector) };
}
/** log of the t density's constant; it differs between draws, so it cannot be left out. */
const kept = new Map();
function constant(nu) {
  if (!kept.has(nu)) { const g = (x) => { let s = 0; while (x < 10) { s += Math.log(x); x += 1; } const i = 1 / x; return (x - 0.5) * Math.log(x) - x + i * (1 / 12 - i * i * (1 / 360 - (i * i) / 1260)) - s; }; kept.set(nu, g((nu + 1) / 2) - g(nu / 2) - 0.5 * Math.log(nu)); }
  return kept.get(nu);
}
function normal(h, grid) { let sum = 0; for (let g = 1; g < h.length; g += 1) sum += ((h[g] + h[g - 1]) / 2) * (grid[g] - grid[g - 1]); return h.map((x) => x / sum); }
/** Where a belief has the share q of its weight below it. */
export function quantile(h, grid, q) {
  let sum = 0;
  for (let g = 1; g < h.length; g += 1) { const part = ((h[g] + h[g - 1]) / 2) * (grid[g] - grid[g - 1]); if (sum + part >= q) return grid[g - 1] + ((q - sum) / part) * (grid[g] - grid[g - 1]); sum += part; }
  return grid[grid.length - 1];
}
