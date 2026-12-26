// Reading arena/record/live/page.json: the forecasts of years in progress that were locked before their results
// existed, and what has come of them (docs/ARENA.md; written by arena/score.py). Pure functions, no DOM.
// The page never works out a verdict: it prints the state the file gives, and refuses a file that does not add up.
import { isNum } from "./valuation.js";

export const SCHEMA = "tokyo-comps/arena-page@1";
export const TARGETS = [["revenue", "R"], ["operating_income", "O"]];
/** Shown at once; every other entrant is one press away. The claims are about these. */
const FIRST = ["rest", "share"];
/** The program reads EDINET about once a month. Older than this, the page says how old. */
const STALE_DAYS = 45;
const STATES = ["no_outcome", "open", "shown", "other_way"];

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const whole = (v) => Number.isInteger(v) && v >= 0;
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

export const hasRecord = (file) => isObj(file) && file.schema === SCHEMA && isDay(file.locked_on) && isDay(file.read_until) && isDay(file.closes) && file.level === 0.8
  && Array.isArray(file.entrants) && file.entrants.every((e) => isObj(e) && typeof e.id === "string" && typeof e.name_en === "string") && isObj(file.companies) && Array.isArray(file.claims);

/** One figure of one company: its forecasts in the order to show, or null where none was locked. Throws on a figure that cannot be right. */
function figure(file, entry, key, letter) {
  const f = entry[key];
  if (!f) return null;
  if (!isObj(f.entrants) || !["waiting", "scored", "left_out"].includes(f.status)) throw new Error(`${key}: status`);
  const champion = (e) => Array.isArray(e.champion_of) && e.champion_of.includes(letter);
  const rows = file.entrants.filter((e) => f.entrants[e.id]).map((e) => {
    const q = f.entrants[e.id];
    if (!Array.isArray(q) || q.length !== 3 || !q.every(isNum) || !(q[0] <= q[1] && q[1] <= q[2])) throw new Error(`${key}: ${e.id}`);
    return { id: e.id, entrant: e, low: q[0], mid: q[1], high: q[2], champion: champion(e), first: FIRST.includes(e.id) || champion(e) };
  });
  if (!rows.length) throw new Error(`${key}: no forecast`);
  const rank = (r) => (FIRST.includes(r.id) ? FIRST.indexOf(r.id) : r.champion ? 5 : 9);
  rows.sort((a, b) => rank(a) - rank(b));
  const o = f.outcome;
  if (o !== null && !(isObj(o) && isNum(o.value) && isDay(o.filed))) throw new Error(`${key}: outcome`);
  if (f.status === "scored" && !o) throw new Error(`${key}: scored without an outcome`);
  return { key, letter, rows, lastYear: isNum(f.last_year) ? f.last_year : null, ytd: isNum(f.ytd) ? f.ytd : null, status: f.status, why: f.why ?? null, outcome: o,
    held: o ? rows.map((r) => r.low <= o.value && o.value <= r.high) : null };
}

/**
 * What the page may say about one company.
 * → { ok: false, reason: "missing" | "damaged" | "not_locked", ... } or
 *   { ok: true, fyEnd, made, due, overdue, inside, why, figures: [..], claims: [..], stale, trial, ... }
 */
export function recordView(file, code, today) {
  if (file === null || file === undefined) return { ok: false, reason: "missing" };
  if (!hasRecord(file)) return { ok: false, reason: "damaged" };
  const all = { lockedOn: file.locked_on, readUntil: file.read_until, closes: file.closes, trial: !!(file.rehearsal || file.sample), stale: days(file.read_until, today) > STALE_DAYS, claims: claims(file), fingerprint: typeof file.forecasts_sha256 === "string" ? file.forecasts_sha256.slice(0, 12) : null, lock: typeof file.lock === "string" ? file.lock : null };
  const c = file.companies[code];
  if (!isObj(c)) return { ...all, ok: false, reason: "not_locked" };
  try {
    if (!isDay(c.fy_end) || !isDay(c.made) || !isDay(c.due) || c.made > file.locked_on) throw new Error("dates");
    const figures = TARGETS.map(([key, letter]) => figure(file, c, key, letter)).filter(Boolean);
    if (!figures.length) throw new Error("no figure");
    const outcome = figures.find((f) => f.outcome)?.outcome ?? null;
    return { ...all, ok: true, fyEnd: c.fy_end, made: c.made, doc: c.doc_id, due: c.due, overdue: !outcome && file.read_until > c.due, inside: c.set === "evidence", why: c.why ?? null, figures, outcome };
  } catch (e) { console.warn(code, e); return { ...all, ok: false, reason: "damaged" }; }
}

/** The comparisons the protocol makes, with counts; the evidence only once a year has closed. */
function claims(file) {
  const name = (id) => file.entrants.find((e) => e.id === id);
  return file.claims.filter((c) => STATES.includes(c.state) && name(c.entrant) && name(c.reference) && isNum(c.needed)).map((c) => {
    const y = Array.isArray(c.years) ? c.years.filter((x) => whole(x.n_locked) && whole(x.n_scored)) : [], now = y.at(-1), closed = y.filter((x) => x.closed && x.counts);
    return { id: c.id, letter: c.target, entrant: name(c.entrant), reference: name(c.reference), after: c.after ?? null, state: c.state, needed: c.needed,
      locked: now?.n_locked ?? 0, scored: now?.n_scored ?? 0, ahead: whole(now?.ahead) ? now.ahead : null, year: now?.fiscal_year, closed: closed.length, isClosed: !!now?.closed,
      errors: isNum(now?.crps_entrant) && isNum(now?.crps_reference) ? [now.crps_entrant, now.crps_reference] : null,
      evidence: closed.length && isNum(c.evidence) ? c.evidence : null };
  });
}
