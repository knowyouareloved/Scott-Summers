// The three pictures as lists of shapes: the page draws them again and again, and home/machine/page.mjs draws each once into
// the HTML, so they are there without JavaScript. A shape is [tag, attributes, text].
import { quantile, shareOf } from "./borrow.js";

const f1 = (v) => (Math.round(v * 10) / 10).toString();
const line = (cls, x1, y1, x2, y2) => ["line", { class: cls, x1: f1(x1), y1: f1(y1), x2: f1(x2), y2: f1(y2) }];
const word = (cls, x, y, text, anchor = "start") => ["text", { class: cls, x: f1(x), y: f1(y), "text-anchor": anchor }, text];
const poly = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${f1(x)} ${f1(y)}`).join("");

// ---------- 1. twenty possible years ----------
/** Half the height of the picture, as a part of the middle forecast: the same few steps for every company, so widths can be compared. */
export const zoom = (...far) => [0.1, 0.14, 0.2, 0.28, 0.4, 0.56, 0.8, 1.6, 4, 9].find((z) => far.every((v) => Math.abs(v) <= z * 0.94)) ?? 9;
/** ends: twenty endings, rising. marks: [{ at, text, cls }], figures on the same scale. reach: from zoom(). half: what stands on the line. */
export function fan(W, H, { ends, middle, marks, reach, half, narrow, label = 90 }) {
  // the labels need `label` pixels at the right; the dots stand left of them, and the threads take what is left
  const mid = W / 2, tie = narrow ? 11 : 30, wide = narrow ? 8 : 10.8, end = W - label - 6 - tie - 4, x = Math.max(mid + 32, Math.min(mid + (narrow ? 62 : Math.min(W * 0.26, 360)), end - 4 * wide)), most = Math.max(1, Math.floor((end - x) / wide)), Y = (v) => H / 2 - ((v / middle - 1) / reach) * (H / 2 - 14), r = narrow ? 3.6 : 5, out = [];
  // dots that would lie on each other step aside, away from the threads
  const placed = [];
  const spots = ends.map((v) => { const y = Y(v); let c = 0; while (placed.some((p) => p.c === c && Math.abs(p.y - y) < 2 * r + 0.6)) c += 1; c %= most; placed.push({ y, c }); return { y, x: x + c * wide }; });
  for (const [k, s] of spots.entries()) out.push(["path", { class: `thread${k < 2 || k > 17 ? " rare" : ""}`, d: `M${f1(mid)} ${f1(H / 2)}C${f1(mid + (x - mid) * 0.55)} ${f1(H / 2)} ${f1(mid + (x - mid) * 0.45)} ${f1(s.y)} ${f1(x)} ${f1(s.y)}` }]);
  for (const [k, s] of spots.entries()) out.push(["circle", { class: `end${k < 2 || k > 17 ? " rare" : ""}`, cx: f1(s.x), cy: f1(s.y), r }]);
  // what has been reported: one thick line up to the half year
  out.push(line("known l", 0, H / 2, mid, H / 2), ["circle", { class: "now l", cx: f1(mid), cy: f1(H / 2), r: narrow ? 7 : 9 }]);
  out.push(word("l num", mid - 18, H / 2 - 16, half[0], "end"), word("l", mid - 18, H / 2 + 28, half[1], "end"));
  // the figures at the right, at least a line apart, each tied to its height
  const edge = x + (Math.max(...placed.map((p) => p.c)) + 1) * wide + 4, gap = narrow ? 17 : 21, rows = marks.map((m) => ({ ...m, y: Math.min(H - 8, Math.max(12, Y(m.at))) })).sort((a, b) => a.y - b.y);
  let shown = rows.map((m) => m.y);
  for (let n = 0; n < 60; n += 1) for (let i = 1; i < shown.length; i += 1) { const lack = gap - (shown[i] - shown[i - 1]); if (lack > 0) { shown[i] += lack / 2; shown[i - 1] -= lack / 2; } }
  const low = 14 - Math.min(14, shown[0] ?? 14), high = Math.max(0, (shown[shown.length - 1] ?? 0) - (H - 6)); shown = shown.map((v) => v + low - high);
  const text = edge + tie;
  rows.forEach((m, i) => out.push(["path", { class: `tie ${m.cls}`, d: `M${f1(edge)} ${f1(m.y)}L${f1(text - 5)} ${f1(shown[i])}` }], word(m.cls, text, shown[i] + 5, m.text)));
  return out;
}

// ---------- 2. the map of rules ----------
/** The square of the map: rho from 0 to 1 across, c from -0.2 to 1.15 upwards. */
export const MAP = { low: -0.2, high: 1.15 };
export const beyond = (c) => c < MAP.low || c > MAP.high;
export const place = (S) => ({ X: (rho) => rho * S, Y: (c) => S - ((c - MAP.low) / (MAP.high - MAP.low)) * S });
/** Heights of the terraces, as log density below the top: 0.5, 2 and 4.5 are one, two and three spreads of a round hill. */
const TERRACES = [320, 80, 20, 4.5, 2, 0.5];
/** The hill as closed curves in (rho, c), the widest first. `density` is of [log(rho / (1 - rho)), c]; seen over rho it is steeper by 1 / (rho (1 - rho)). */
export function hill(density) {
  const inside = (rho) => Math.min(0.9995, Math.max(0.0005, rho)), over = (rho, c) => { const r = inside(rho); return density([Math.log(r / (1 - r)), c]).lp - Math.log(r * (1 - r)); };
  let best = [0.5, 0.3], top = over(...best);
  for (let step = 0.16; step > 0.0008;) { // a plain climb: try the eight neighbours, halve the step when none is higher
    let better = false;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const p = [inside(best[0] + a * step), best[1] + b * step], v = over(...p); if (v > top) { best = p; top = v; better = true; } }
    if (!better) step /= 2;
  }
  const rays = 64, curves = TERRACES.map(() => []);
  for (let k = 0; k < rays; k += 1) {
    const a = (2 * Math.PI * k) / rays, dir = [Math.cos(a), Math.sin(a)];
    const wall = Math.min(dir[0] > 0 ? (0.9995 - best[0]) / dir[0] : dir[0] < 0 ? (0.0005 - best[0]) / dir[0] : 9, dir[1] > 0 ? (MAP.high - best[1]) / dir[1] : dir[1] < 0 ? (MAP.low - best[1]) / dir[1] : 9);
    let from = 0;
    for (let t = TERRACES.length - 1; t >= 0; t -= 1) { // from the top outwards
      const want = top - TERRACES[t];
      let lo = from, hi = wall;
      if (over(best[0] + wall * dir[0], best[1] + wall * dir[1]) < want) for (let n = 0; n < 11; n += 1) { const m = (lo + hi) / 2; if (over(best[0] + m * dir[0], best[1] + m * dir[1]) < want) hi = m; else lo = m; } else lo = wall;
      from = lo; curves[t].push([best[0] + lo * dir[0], best[1] + lo * dir[1]]);
    }
  }
  return { top: best, curves };
}
export function map(S, { curves, stops, early = [], path = null, ball, bars = null, marks }) {
  const { X, Y } = place(S), P = ([rho, c]) => [X(rho), Y(c)], out = [];
  curves.forEach((c, k) => out.push(["path", { class: `terrace t${k}`, d: `${poly(c.map(P))}Z` }]));
  out.push(line("axis", 0, Y(0), S, Y(0)), line("axis", 0, Y(1), S, Y(1)));
  for (const m of marks) out.push(["rect", { class: "rule", x: f1(X(m[0]) - 5), y: f1(Y(m[1]) - 5), width: 10, height: 10 }]);
  const cloud = (cls, list) => list.length && out.push(["path", { class: cls, d: list.map((p) => { const [x, y] = P(p); return `M${f1(x)} ${f1(y)}h0`; }).join("") }]);
  cloud("early", early); cloud("stops", stops);
  if (bars) out.push(line("bar", X(bars.rho[0]), S - 5, X(bars.rho[1]), S - 5), line("bar", 5, Y(bars.c[0]), 5, Y(bars.c[1])));
  if (path) { out.push(["path", { class: "way", d: poly(path.line.map(P)) }]); for (const p of path.passed) { const [x, y] = P(p); out.push(["circle", { class: "passed", cx: f1(x), cy: f1(y), r: 4 }]); } }
  const [bx, wayOff] = P(ball), by = Math.min(S, Math.max(0, wayOff)); // from the plain sum a push can carry it over the upper edge
  out.push(["circle", { class: "ball", cx: f1(bx), cy: f1(by), r: 9 }]);
  return out;
}

// ---------- 3. borrowing ----------
export const SHARES = { low: 0.37, high: 0.59 };
export const GRID = Array.from({ length: 121 }, (_, k) => SHARES.low + ((SHARES.high - SHARES.low) * k) / 120);
/** years: [{ label, share, on, moved }], oldest first; h: the three beliefs of borrow.js over GRID. */
export function pull(W, { h, years, words, narrow }) {
  const left = narrow ? 48 : 60, right = 54, hillH = narrow ? 120 : 150, row = 30, top = 26, X = (s) => left + ((s - SHARES.low) / (SHARES.high - SHARES.low)) * (W - left - right), base = top + hillH, out = [];
  const roof = Math.max(...h.both, ...(h.alone ?? [0]), ...h.sector), Y = (v) => base - (v / roof) * hillH, curve = (v) => poly(GRID.map((s, g) => [X(s), Y(v[g])]));
  for (const s of [0.4, 0.45, 0.5, 0.55]) out.push(line("tick", X(s), base, X(s), base + 26 + row * years.length), word("scale", X(s), base + 17, `${Math.round(100 * s)}%`, "middle"));
  out.push(["path", { class: "both", d: `${curve(h.both)}L${f1(X(SHARES.high))} ${base}L${f1(X(SHARES.low))} ${base}Z` }], ["path", { class: "sector", d: curve(h.sector) }]);
  if (h.alone) out.push(["path", { class: "alone", d: curve(h.alone) }]);
  const mid = quantile(h.both, GRID, 0.5);
  out.push(line("middle", X(mid), base - hillH - 4, X(mid), base + 3), line("middle", X(mid), base + 23, X(mid), base + 26 + row * years.length), word("num", X(mid), top - 10, words.pct(mid), "middle"));
  const spots = years.map((y, i) => { const cy = base + 26 + row * i + row / 2; out.push(word(`year${y.on ? "" : " off"}`, 0, cy + 5, y.label), word(`val${y.on ? "" : " off"}`, W, cy + 5, words.pct(y.share), "end")); return { x: X(y.share), y: cy }; });
  return { shapes: out, spots, X, height: base + 30 + row * years.length, share: (x) => SHARES.low + ((x - left) / (W - left - right)) * (SHARES.high - SHARES.low) };
}
export { shareOf };
