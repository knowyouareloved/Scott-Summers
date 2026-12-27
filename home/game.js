// The rules of "Beat the sum", without a page around them.
//
// One round is one real company-year. Last year's sales are 100. You see last year's first half and full year,
// this year's first half, and the share of a year the first half usually brings. You say where the year ends.
// Every figure is rounded to a tenth of a point BEFORE anything is subtracted, so what is printed adds up.

export const ROUNDS = 10;
/** The first day that has a number. The set of a day depends on the date alone. */
const FIRST_DAY = Date.UTC(2026, 11, 25) / 864e5;

const round1 = (v) => Math.round(v * 10) / 10;
/** The difference of two figures with one decimal, with one decimal. */
export const minus = (a, b) => Math.round(a * 10 - b * 10) / 10;

/** cases.json, read into rounds. Throws on a file that is not what the script writes. */
export function readCases(file) {
  if (file?.schema !== "scott-summers/cases@1" || !Array.isArray(file.cases) || file.cases.length < ROUNDS) throw new Error("cases.json: not a case file");
  const at = Object.fromEntries(file.fields.map((f, i) => [f, i]));
  const rounds = file.cases.map((row, index) => {
    const v = (f) => row[at[f]], base = v("last_full"), points = (x) => round1((100 * x) / base);
    for (const f of ["last_half", "last_full", "half", "full", "own", "low", "high"]) if (!(v(f) > 0)) throw new Error(`cases.json: ${v("code")} ${v("fy_end")} ${f}`);
    const [name_en, name_ja, sector] = file.companies[v("code")];
    const last = points(v("last_half")), half = points(v("half"));
    return {
      index, id: `${v("code")}/${v("fy_end")}`, code: v("code"), fyEnd: v("fy_end"), name: { en: name_en, ja: name_ja }, sector: { en: file.sectors[sector][0], ja: file.sectors[sector][1] },
      last, half, usual: Math.round((100 * v("half")) / v("own")),
      full: points(v("full")), own: points(v("own")), low: points(v("low")), high: points(v("high")),
      held: v("full") >= v("low") && v("full") <= v("high"), // from the filings' own figures, not the rounded ones
      sum: round1(half + 100 - last), // from the printed figures: anyone can check it in their head
      yen: { lastFull: base * 1e6, half: v("half") * 1e6, full: v("full") * 1e6 },
    };
  });
  return { rounds, scored: file.scored, leftOut: file.left_out, gone: file.gone, need: roundsNeeded(file.own_gain) };
}

/** How many rounds a one-sided 5% test needs to see, 8 times in 10, a player who gains as much a round as the
 *  own-share rule does. The rounds are drawn at random from one list of past cases, so they are independent of
 *  each other given that list. It says nothing about years that are not in it. */
export function roundsNeeded({ mean, sd }) {
  const z = 1.6449 + 0.8416;
  return Math.ceil(((z * sd) / mean) ** 2);
}

// ---------- which cases ----------
/** mulberry32: whole-number arithmetic only, so every browser draws the same. */
export function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}
/** Fisher and Yates. The remainder favours some places by less than one part in five million. */
export function shuffled(n, seed) {
  const list = Array.from({ length: n }, (_, i) => i), roll = dice(seed);
  for (let i = n - 1; i > 0; i--) { const j = roll() % (i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}
/** Take the shuffled list in tens, ten different companies in each; a second case of one waits for the next ten.
 *  gone: [place, code] of cases that were taken out of the list later. The lots are drawn as if they were still there, and then a case
 *  that was left over stands in, so that everybody's days stay as they were but for those few places. */
export function sets(rounds, seed, gone = []) {
  const slots = [...rounds]; for (const [at, code] of gone) slots.splice(at, 0, { code, gone: true });
  const queue = shuffled(slots.length, seed), days = []; let rest = [];
  while (queue.length >= ROUNDS) {
    const set = [], codes = new Set();
    for (let i = 0; i < queue.length && set.length < ROUNDS;) {
      const r = slots[queue[i]];
      if (codes.has(r.code)) { i += 1; continue; }
      codes.add(r.code); set.push(r); queue.splice(i, 1);
    }
    if (set.length < ROUNDS) { rest = set; break; }
    days.push(set);
  }
  if (!gone.length) return days;
  const spare = [...rest, ...queue.map((i) => slots[i])].filter((r) => !r.gone);
  for (const set of days) for (const [k, r] of set.entries()) {
    if (!r.gone) continue;
    const fits = (x) => !set.some((y) => y.code === x.code), at = spare.findIndex(fits);
    set[k] = at < 0 ? rounds.find(fits) : spare.splice(at, 1)[0];
  }
  return days;
}
/** "2026-12-25" -> 1. Days before the first count backwards, so a wrong clock still gets a set. */
export const dayNumber = (date) => { const [y, m, d] = date.split("-").map(Number); return Date.UTC(y, m - 1, d) / 864e5 - FIRST_DAY + 1; };
/** The ten of a day: the same for everybody, and none of them again until the whole list has been through. */
export function daily(rounds, date, gone = []) {
  const cycle = sets(rounds, 1, gone).length, n = dayNumber(date) - 1, turn = Math.floor(n / cycle);
  return sets(rounds, turn + 1, gone)[n - turn * cycle];
}
/** Ten at random, first from the cases this player has not seen. */
export function random(rounds, seed, seen = () => false) {
  const fresh = rounds.filter((r) => !seen(r.id));
  return sets(fresh, seed)[0] ?? sets(rounds, seed)[0];
}

// ---------- the score ----------
/** What may be guessed: at least what is already reported, and nothing beyond the largest year in the list by much. */
export const LIMIT = 300;
export const clamp = (r, v) => Math.min(LIMIT, Math.max(r.half, round1(v)));
/** One rule for every round: the sum's miss less yours, in points of last year's sales. */
export function score(r, guess) {
  const miss = (v) => Math.abs(minus(v, r.full));
  const you = miss(guess), sum = miss(r.sum), own = miss(r.own);
  return { you, sum, own, gain: minus(sum, you), ownGain: minus(sum, own), held: r.held };
}
export function total(rounds, guesses) {
  const all = guesses.map((g, i) => score(rounds[i], g)), add = (k) => round1(all.reduce((n, s) => n + s[k], 0));
  return { n: all.length, rounds: all, you: add("you"), sum: add("sum"), own: add("own"), gain: add("gain"), ownGain: add("ownGain"), held: all.filter((s) => s.held).length };
}
/** ○ closer than the sum, × further off, △ level: how a Japanese exam is marked. */
export const mark = (gain) => (gain > 0 ? "○" : gain < 0 ? "×" : "△");
export const signed = (v) => (v > 0 ? `+${v.toFixed(1)}` : v < 0 ? `−${Math.abs(v).toFixed(1)}` : "0.0");

// ---------- what is kept on the device ----------
export const KEY = "scott-summers.sum";
/** { day, guesses } for today's set and { id: gain } for every case met once. Anything unreadable starts afresh.
 *  set: today's cases. A case may have left the list since the guess was made; the guesses then end before the one that took its place. */
export function readKept(textKept, today, set = []) {
  let kept = null;
  try { kept = JSON.parse(textKept); } catch { /* damaged */ }
  const good = kept && typeof kept === "object" && kept.v === 1;
  const met = {};
  if (good && kept.met && typeof kept.met === "object") for (const [k, v] of Object.entries(kept.met)) if (Number.isFinite(v)) met[k] = v;
  let guesses = good && kept.day === today && Array.isArray(kept.guesses) ? kept.guesses.slice(0, ROUNDS) : [];
  const other = set.findIndex((r) => !(r.id in met)); if (other >= 0) guesses = guesses.slice(0, other);
  return { v: 1, day: today, guesses: guesses.every((g) => Number.isFinite(g)) ? guesses : [], met };
}
/** The first answer to a case counts; meeting it again teaches nothing about the player. */
export const meet = (kept, r, gain) => { if (!(r.id in kept.met)) kept.met[r.id] = gain; };
/** What is in the store at this moment, with one more answer. Another tab may have written since we read it: its rounds stay,
 *  and so does the longer run of today's guesses. Past midnight the next day's guesses are not touched. */
export function add(textKept, { day, free, guesses, set }, r, gain) {
  let theirs = day;
  try { const other = JSON.parse(textKept)?.day; if (/^\d{4}-\d\d-\d\d$/.test(other) && dayNumber(other) - dayNumber(day) === 1) theirs = other; } catch { /* damaged */ }
  const kept = readKept(textKept, theirs, !free && theirs === day ? set : undefined);
  meet(kept, r, gain);
  if (!free && theirs === day && guesses.length > kept.guesses.length) kept.guesses = [...guesses];
  return kept;
}
export function record(kept) {
  const all = Object.values(kept.met);
  return { n: all.length, mean: all.length ? round1(all.reduce((a, b) => a + b, 0) / all.length) : null };
}
