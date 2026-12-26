// The No-U-Turn sampler of tokyo-comps/arena/nuts.py, line for line, for the page's map of rules, and the density it walks on:
// the locked model's own, with every number held at its average except two. home/tests/machine.test.mjs gives both languages
// the same random numbers and asks for the same moves.
import { unpack } from "./model.js";

/** Points are [x, y] with x = log(rho / (1 - rho)) and y = c, the two numbers the sampler itself moves in. */
export const rhoOf = (x) => 1 / (1 + Math.exp(-x));

/** slice.json -> { settings, density(n) }: the density of the first n company-years of the (shuffled) list. */
export function readSlice(file) {
  if (file?.schema !== "scott-summers/machine-slice@1") throw new Error("slice.json is not what this page reads");
  const { p, q, y, loose } = Object.fromEntries(Object.entries(file.columns).map(([k, v]) => [k, unpack(v)])), nu = file.nu, [sdX, meanC, sdC] = file.prior;
  /** [x, y] -> { lp, grad }: log density up to a constant, and its slope. */
  const density = ({ n, linked }) => ([x, c]) => {
    const rho = rhoOf(x), inner = 1 - rho * rho, stretch = Math.sqrt(inner), rest = n - linked;
    let logs = 0, byRho = 0, byC = 0, byLoose = 0;
    for (let k = 0; k < linked; k += 1) { // a year known together with the year before it
      const e = p[k] - rho * q[k] + c * y[k], v = nu + e * e, d = (-(nu + 1) * e) / v;
      logs += Math.log(v / nu); byRho -= d * q[k]; byC += d * y[k];
    }
    for (let k = 0; k < rest; k += 1) { // a year known alone
      const f = loose[k] * stretch, v = nu + f * f;
      logs += Math.log(v / nu); byLoose -= ((nu + 1) * f * loose[k]) / v;
    }
    byRho += (byLoose * -rho) / stretch - (rest * rho) / inner;
    return {
      lp: -0.5 * (x / sdX) ** 2 - 0.5 * ((c - meanC) / sdC) ** 2 - 0.5 * (nu + 1) * logs + 0.5 * rest * Math.log(inner),
      grad: [byRho * rho * (1 - rho) - x / sdX ** 2, byC - (c - meanC) / sdC ** 2],
    };
  };
  return { ...file, density };
}

const addLogs = (a, b) => { const hi = Math.max(a, b), lo = Math.min(a, b); return lo === -Infinity ? hi : hi + Math.log1p(Math.exp(lo - hi)); };

/** One push. at: { q, lp, grad }. luck: { normal(), coin() }. Returns the new place and everything passed on the way. */
export function move(at, density, { step, inverse, maxDepth, limit }, luck) {
  const passed = []; // in the order the path was walked: { q, side }
  const leap = (s, dir) => {
    const e = dir * step, half = s.p.map((p, k) => p + 0.5 * e * s.grad[k]), q = s.q.map((v, k) => v + e * inverse[k] * half[k]), { lp, grad } = density(q);
    return { q, p: half.map((p, k) => p + 0.5 * e * grad[k]), lp, grad };
  };
  const energy = (s) => { const v = 0.5 * s.p.reduce((sum, p, k) => sum + p * p * inverse[k], 0) - s.lp; return Number.isFinite(v) ? v : Infinity; };
  const onward = (first, last, momentum) => { const flow = momentum.map((m, k) => inverse[k] * m), dot = (a) => a.reduce((sum, v, k) => sum + v * flow[k], 0); return dot(first) > 0 && dot(last) > 0; };
  const sum = (a, b) => a.map((v, k) => v + b[k]);
  const join = (a, b, dir, biased) => {
    const total = addLogs(a.weight, b.weight), take = b.weight - (biased ? a.weight : total), coin = luck.coin();
    const chosen = b.going && Math.log(Math.max(coin, 1e-300)) < take ? b.chosen : a.chosen, [l, r] = dir > 0 ? [a, b] : [b, a], momentum = sum(a.momentum, b.momentum);
    const going = a.going && b.going && onward(l.left.p, r.right.p, momentum) && onward(l.left.p, r.left.p, sum(l.momentum, r.left.p)) && onward(l.right.p, r.right.p, sum(r.momentum, l.right.p));
    return { left: l.left, right: r.right, momentum, chosen, weight: total, going, accept: a.accept + b.accept, steps: a.steps + b.steps, diverged: a.diverged || b.diverged };
  };
  const grow = (from, dir, depth) => {
    if (depth === 0) {
      const s = leap(from, dir), error = energy(s) - energy0, diverged = !(error < limit);
      passed.push({ q: s.q, side: dir });
      return { left: s, right: s, momentum: s.p, chosen: s, weight: -error, going: !diverged, accept: diverged ? 0 : Math.exp(Math.min(0, -error)), steps: 1, diverged };
    }
    const first = grow(from, dir, depth - 1);
    if (!first.going) return first;
    return join(first, grow(dir > 0 ? first.right : first.left, dir, depth - 1), dir, false);
  };
  const start = { ...at, p: inverse.map((v) => luck.normal() / Math.sqrt(v)) }, energy0 = energy(start);
  let path = { left: start, right: start, momentum: start.p, chosen: start, weight: 0, going: true, accept: 0, steps: 0, diverged: false }, depth = 0;
  while (path.going && depth < maxDepth) {
    const dir = luck.coin() < 0.5 ? 1 : -1;
    path = join(path, grow(dir > 0 ? path.right : path.left, dir, depth), dir, true);
    depth += 1;
  }
  const { q, lp, grad } = path.chosen;
  return { at: { q, lp, grad }, passed, stayed: path.chosen === start, depth, accept: path.accept / Math.max(path.steps, 1), diverged: path.diverged };
}

/** Luck that can be repeated: the same seed gives the same walk (mulberry32, and Box and Muller for the normals). */
export function luck(seed) {
  let s = seed >>> 0, spare = null;
  const coin = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const normal = () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    const r = Math.sqrt(-2 * Math.log(1 - coin())), a = 2 * Math.PI * coin();
    spare = r * Math.sin(a);
    return r * Math.cos(a);
  };
  return { coin, normal };
}
