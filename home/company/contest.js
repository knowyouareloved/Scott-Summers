// "Who is closer?" without a page around it: what was said about one company's year, and which of it a given end is closest to.
// Amounts are in million yen, as in contest.json.

/** The order in which they are listed when two say the same. */
export const WHO = ["said", "model", "share", "rest"];
const MIDDLE = 9; // of the 19 levels 5%, 10% ... 95%

export function readContest(file) {
  if (file?.schema !== "scott-summers/contest@1" || !Array.isArray(file.companies) || file.levels?.length !== 19) throw new Error("contest.json: not a contest file");
  for (const c of file.companies) for (const t of ["R", "O"]) for (const k of c[t] ? ["rest", "share", "model"] : []) {
    const q = c[t][k];
    if (!(q?.length === 19) || q.some((v, i) => !Number.isFinite(v) || (i && v < q[i - 1]))) throw new Error(`contest.json: ${c.code} ${t} ${k}`);
  }
  return file;
}
/** The company's own number as one point. A company may give two ends instead of one number; then the point is halfway. It may also
 *  give no number for the year: then "kind" says what was found instead (the words of tokyo-comps/guidance). */
export const pointOf = (said) => (!said ? null : Number.isFinite(said.value) ? said.value : Number.isFinite(said.low) && Number.isFinite(said.high) ? (said.low + said.high) / 2 : null);
/** Everybody who said something about this figure, the highest first. */
export function voices(figure) {
  const own = pointOf(figure.said), all = [["said", own === null ? null : [own]], ["model", figure.model], ["share", figure.share], ["rest", figure.rest]];
  return all.filter(([, q]) => q).map(([id, q]) => ({ id, q, at: q.length === 1 ? q[0] : q[MIDDLE] })).sort((a, b) => b.at - a.at || WHO.indexOf(a.id) - WHO.indexOf(b.id));
}
/** How far the middle was off. */
export const distance = (v, end) => Math.abs(v.at - end);
/** The score of a whole range (CRPS): twice the mean pinball loss over the 19 levels, as in the registered test but in yen.
 *  For a single number it is the distance itself. */
export function score(v, end, levels) {
  if (v.q.length === 1) return distance(v, end);
  return (2 * v.q.reduce((sum, q, i) => sum + (end >= q ? levels[i] * (end - q) : (1 - levels[i]) * (q - end)), 0)) / v.q.length;
}
/** Who is closest to this end: usually one, all of them when they are level. miss is distance or score. */
export function closest(list, end, miss) {
  const by = list.map((v) => miss(v, end)), best = Math.min(...by), level = Math.max(1, Math.abs(end)) * 1e-9;
  return { ids: list.filter((_, i) => by[i] - best <= level).map((v) => v.id), miss: best };
}
/** The ruler cut into stretches, each with the one who is closest there. */
export function grounds(list, [from, to], miss, steps = 480) {
  const who = (x) => closest(list, x, miss).ids.join("+"), out = [];
  let start = from, now = who(from + (to - from) * 1e-6);
  for (let i = 1; i <= steps; i += 1) {
    let lo = from + ((to - from) * (i - 1)) / steps, hi = from + ((to - from) * i) / steps;
    const next = who(hi);
    if (next === now) continue;
    // a level point exactly on the grid is a border, not a stretch of its own
    if (next.includes("+") && !now.includes("+") && i < steps && who(hi + (to - from) * 1e-6) !== next) continue;
    for (let k = 0; k < 40; k += 1) { const mid = (lo + hi) / 2; if (who(mid) === now) lo = mid; else hi = mid; }
    out.push({ id: now, from: start, to: hi }); start = hi; now = next;
  }
  out.push({ id: now, from: start, to });
  return out;
}
/** The stretch of yen the ruler shows: all middles, the model's nineteen, and a little air. */
export function reach(list, end = null) {
  const all = list.flatMap((v) => (v.id === "model" ? [v.q[0], v.q.at(-1)] : [v.at])), lo = Math.min(...all, end ?? Infinity), hi = Math.max(...all, end ?? -Infinity);
  const air = (hi - lo || Math.abs(hi) * 0.1 || 1) * 0.12;
  return [lo - air, hi + air];
}
/** Round numbers to print beside the ruler. */
export function ticks([from, to], about = 5) {
  const raw = (to - from) / about, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((k) => k * ten).find((s) => s >= raw), out = [];
  for (let k = Math.ceil(from / step); k * step <= to; k += 1) out.push(k * step);
  return out;
}
/** How far apart the lowest and the highest middle are, as a part of the point halfway between them. */
export function apart(list) {
  const at = list.map((v) => v.at), lo = Math.min(...at), hi = Math.max(...at);
  return { lo, hi, mid: (lo + hi) / 2, share: (hi - lo) / Math.abs((lo + hi) / 2) };
}
