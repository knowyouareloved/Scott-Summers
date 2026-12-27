// "The sky at half-year" without a page around it: where the stars stand, which one is near, and what a year's sky says.
// Heights and widths are natural logarithms of a change in sales, so a doubling and a halving are equally far from no change.

export function readSky(file) {
  if (file?.schema !== "scott-summers/sky@1" || !Array.isArray(file.companies)) throw new Error("sky.json: not a sky file");
  if (!(Number.isInteger(file.unread) && file.unread >= 0)) throw new Error("sky.json: how many companies are kept unread");
  const years = Object.fromEntries(Object.entries(file.years).map(([year, [who, half, full, size]]) => {
    if (![half, full, size].every((c) => c.length === who.length) || who.some((i) => !file.companies[i])) throw new Error(`sky.json: ${year}`);
    return [year, who.map((i, k) => ({ i, x: half[k] / 1000, y: full[k] / 1000, size: size[k] / 100 }))];
  }));
  return { ...file, years, companies: file.companies.map(([code, en, ja, sector], i) => ({ i, code, en, ja, sector })) };
}
export const change = (log) => Math.exp(log) - 1;
/** The value a part p of the list lies below, between neighbours by their distance. */
export function quantile(values, p) {
  const s = [...values].sort((a, b) => a - b), at = p * (s.length - 1), k = Math.floor(at);
  return s.length ? s[k] + (at - k) * ((s[k + 1] ?? s[k]) - s[k]) : NaN;
}
/** What a group of stars says: the middle of each direction, and the 8 in 10 of the distances above the diagonal. */
export const summary = (stars) => ({ n: stars.length, x: quantile(stars.map((s) => s.x), 0.5), y: quantile(stars.map((s) => s.y), 0.5), low: quantile(stars.map((s) => s.y - s.x), 0.1), high: quantile(stars.map((s) => s.y - s.x), 0.9) });

/** The whole sky, and what may be seen of it. centre in logs; zoom 1 shows everything from FROM to TO. */
export const FROM = -0.42, TO = 0.56, MOST = 24;
export function view(W, H, pad, { x = (FROM + TO) / 2, y = (FROM + TO) / 2, zoom = 1 } = {}) {
  const kx = ((W - pad.left - pad.right) * zoom) / (TO - FROM), ky = ((H - pad.top - pad.bottom) * zoom) / (TO - FROM), cx = pad.left + (W - pad.left - pad.right) / 2, cy = pad.top + (H - pad.top - pad.bottom) / 2;
  return { W, H, pad, zoom, X: (v) => cx + (v - x) * kx, Y: (v) => cy - (v - y) * ky, x: (px) => x + (px - cx) / kx, y: (py) => y - (py - cy) / ky };
}
/** The centre may not leave the sky, so the reader cannot get lost in the dark. */
export function hold({ x, y, zoom }) {
  const z = Math.max(1, Math.min(MOST, zoom)), room = ((TO - FROM) / 2) * (1 - 1 / z) + (z > 1 ? 0.25 : 0), mid = (FROM + TO) / 2, keep = (v) => Math.max(mid - room, Math.min(mid + room, v));
  return { x: keep(x), y: keep(y), zoom: z };
}
/** Where a star is drawn. One that is off the picture waits at its edge, marked as such. */
export function place(star, v) {
  const x = v.X(star.x), y = v.Y(star.y), l = v.pad.left - 8, r = v.W - v.pad.right + 8, t = v.pad.top - 8, b = v.H - v.pad.bottom + 8;
  const px = Math.max(l, Math.min(r, x)), py = Math.max(t, Math.min(b, y));
  return { px, py, out: px !== x || py !== y };
}
/** Bigger companies are bigger stars: the radius grows evenly with the logarithm of sales. Many stars are drawn smaller. */
export const radius = (size, n, zoom = 1) => Math.max(0.9, (1.1 + 1.25 * Math.max(0, size - 3)) * Math.min(1.25, (400 / Math.max(n, 100)) ** 0.28) * zoom ** 0.3);
/** The nearest star to a point of the picture, within reach. */
export function nearest(stars, v, px, py, within = 26) {
  let best = null, least = within * within;
  for (const s of stars) { const p = place(s, v), d = (p.px - px) ** 2 + (p.py - py) ** 2; if (d <= least) { least = d; best = s; } }
  return best;
}
/** The next star in a direction: near, and not far to the side. A star with nearer neighbours on all sides may never be the next one: along() reaches all. */
export function toward(stars, from, v, [dx, dy]) {
  const a = place(from, v); let best = null, least = Infinity;
  for (const s of stars) {
    if (s.i === from.i) continue;
    const p = place(s, v), ahead = (p.px - a.px) * dx + (p.py - a.py) * dy, aside = Math.abs((p.px - a.px) * dy) + Math.abs((p.py - a.py) * dx);
    if (ahead < 0 || (ahead === 0 && s.i < from.i)) continue;
    const cost = ahead + 2.2 * aside;
    if (cost < least) { least = cost; best = s; }
  }
  return best;
}
/** The neighbour from left to right through the whole year, one by one, and round again at the end. */
export function along(stars, from, by) {
  const all = [...stars].sort((a, b) => a.x - b.x || a.i - b.i);
  return all[(all.findIndex((s) => s.i === from.i) + by + all.length) % all.length];
}
/** Marks on both axes at whole percentages that fit the zoom. */
export function marks(lo, hi, most = 7) {
  for (const list of [[-90, -80, -70, -60, -50, -40, -30, -20, -10, 0, 10, 20, 30, 50, 75, 100, 150, 200, 300], [-75, -50, -30, -20, -10, 0, 10, 20, 30, 50, 100, 200], [-50, -30, -15, 0, 15, 30, 50, 100], [-50, -25, 0, 30, 100]]) {
    const wide = hi - lo > 0.25, step = [0.5, 1, 2, 5].find((s) => (100 * (hi - lo)) / s <= most * 1.6) ?? 5;
    const all = wide ? list : Array.from({ length: Math.ceil((200 * (hi - lo)) / step) + 4 }, (_, k) => +((Math.ceil((100 * (Math.exp(lo) - 1)) / step) + k) * step).toFixed(1)), seen = all.filter((p) => p > -100 && Math.log(1 + p / 100) >= lo && Math.log(1 + p / 100) <= hi);
    if (seen.length <= most * (wide ? 1 : 2)) return seen;
  }
  return [0];
}
const flat = (s) => s.normalize("NFKC").toLowerCase().replace(/[‘’]/g, "'"); // a phone types a curved apostrophe
/** Companies whose names or code hold every word; those that begin with it first. */
export function find(companies, text, most = 8) {
  const words = flat(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = companies.filter((c) => { const all = flat(`${c.code} ${c.en} ${c.ja}`); return words.every((x) => all.includes(x)); });
  const first = (c) => [c.code, c.en, c.ja].some((s) => flat(s).startsWith(words[0])) ? 0 : 1;
  return hits.map((c) => [first(c), c]).sort((a, b) => a[0] - b[0]).slice(0, most).map(([, c]) => c);
}
