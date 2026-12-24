// Reading data/forecasts.json: the forecasts the lab (lab/) made of each company's sales,
// operating margin and operating profit, and how ranges made the same way did in the past.
// Pure functions, no DOM: src/view/forward.js only draws what comes out of here.
//
// The file, as far as this page reads it (docs/RESEARCH.md says how it is made):
//   { schema: "tokyo-comps/forecasts@1", synthetic, level: 0.8,
//     methods:   { id: { name_en, name_ja, note_en, note_ja, kept } },   // kept: it beat every simple rule
//     companies: { "7203": { base_fy, as_of, doc_id,
//       history:   [{ fy_end, revenue, operating_income, operating_margin, standard, doc_id, element: { revenue, … } }],
//       forecasts: { revenue: { status: "ok", method, horizons: [{ h, fy_end, method, q05, q10, q25, q50, q75, q90, q95 }] }
//                             | { status: "none", reason } } } },
//     record:    { sector | "all": { target: { "1": { method, n, companies, years, inside, miss, baseline_miss } } } } }
//
// One rule runs through all of it: a range is only handed out together with its record. Where
// there is no record there is no range, and the caller gets the reason instead.
import { isNum, stats } from "./valuation.js";

export const SCHEMA = "tokyo-comps/forecasts@1";
/** What is forecast, in the order the page shows it. */
export const TARGETS = ["revenue", "operating_margin", "operating_income"];
/** The two measures whose bottom line is forecast. Nobody forecasts depreciation or net profit
 *  here, so there is no forward EV/EBITDA and no forward P/E. */
export const FORWARD = { fw_ev_sales: "revenue", fw_ev_oi: "operating_income" };
export const MEASURES = Object.keys(FORWARD);
/** A sector's own record is used from this many past forecasts over this many years on; below it,
 *  all companies'. */
export const OWN_RECORD = { n: 20, years: 4 };
/** An 80% range that held less than 70% or more than 90% of the time, over all companies, is not shown
 *  (docs/RESEARCH.md). A sector's own count is printed but doesn't decide: with 24 forecasts even a
 *  perfect range leaves that band by luck one time in five. */
export const SLACK = 0.1;
/** Below this share over all companies the range is shown, with a warning that it is too narrow. */
export const LOW = 0.05;
/** A forecast is shown until the report on its year is due: three months after the year's end. */
const DUE_MONTHS = 3;
const due = (fy) => { const [y, m] = fy.split("-").map(Number); return new Date(Date.UTC(y, m + DUE_MONTHS, 1)).toISOString().slice(0, 10); };

/** A day that exists, written as the file writes it. */
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString?.().slice(0, 10) === v;
const day = (v) => { try { return isDay(v); } catch { return false; } };
/** One forecast year as the page can read it: which year ahead, and the day that year ends. */
const readable = (step) => !!step && typeof step === "object" && Number.isInteger(step.h) && step.h >= 1 && day(step.fy_end);
const QUANTILES = ["q10", "q25", "q50", "q75", "q90"];
const ascending = (f) => QUANTILES.every((q, i) => isNum(f[q]) && (i === 0 || f[q] >= f[QUANTILES[i - 1]]));

/** Is there a file this page can read? */
export const hasForward = (file) => file?.schema === SCHEMA && Object.keys(file.companies || {}).length > 0;

/**
 * How earlier forecasts of one kind did, or null.
 * → { n, inside, companies, years, miss, baselineMiss, own, holds, beats }
 *   own     true: this sector's record; false: that of all companies, because the sector has too few
 *   overall { n, inside } of all companies, which decides whether a range is shown: `holds`
 *   low     it is shown, but clearly fewer held than aimed at: the page says so
 *   far     the sector's own count, which is printed, is under the floor that all companies' passed:
 *           the page says that in plain words instead of "somewhat too narrow"
 */
export function recordFor(file, sector, target, h = 1) {
  const read = (group) => { const r = file?.record?.[group]?.[target]?.[String(h)]; return r && isNum(r.n) && r.n > 0 && isNum(r.inside) ? r : null; };
  const mine = read(sector), all = read("all"), own = !!mine && ((mine.n >= OWN_RECORD.n && mine.years >= OWN_RECORD.years) || !all);
  const r = own ? mine : all, judge = all ?? mine;
  if (!r) return null;
  return {
    n: r.n, inside: r.inside, companies: r.companies ?? null, years: r.years ?? null, miss: r.miss ?? null, baselineMiss: r.baseline_miss ?? null, own,
    // the sector's own printed count is under the floor, though all companies' (which decides) is not
    far: own && !!all && all.n > mine.n && mine.inside / mine.n < (file.level ?? 0.8) - SLACK - 1e-9,
    overall: { n: judge.n, inside: judge.inside }, low: (file.level ?? 0.8) - judge.inside / judge.n > LOW + 1e-9, holds: Math.abs(judge.inside / judge.n - (file.level ?? 0.8)) <= SLACK + 1e-9,
  };
}

/**
 * The forecasts of one target for one company.
 * → { ok: true, steps: [{ h, fy_end, method, q10…q90, record }], method (of the first step) } or { ok: false, reason }
 * The first year without a record, or whose record is bad, ends the list; if that is the first one,
 * the answer is no, with that record and the middle estimate, which may be said without a range.
 *   today   ISO date: a year whose report should be out by now is no longer forecast
 */
export function forecastFor(file, code, sector, target, today = "") {
  const f = file?.companies?.[code]?.forecasts?.[target];
  if (!f) return { ok: false, reason: "not_covered" };
  if (typeof f !== "object") return { ok: false, reason: "damaged" };
  if (f.status !== "ok") return { ok: false, reason: typeof f.reason === "string" && f.reason ? f.reason : "not_covered" };
  // a file that parses but is damaged: nothing of this figure is shown, whatever else the entry holds
  if (!Array.isArray(f.horizons) || f.horizons.filter(readable).length !== f.horizons.length) return { ok: false, reason: "damaged" };
  const steps = [];
  let why = "no_record", failed = null;
  for (const step of [...f.horizons].sort((a, b) => a.h - b.h)) {
    const record = recordFor(file, sector, target, step.h);
    // A year without a sound record ends the list even when its own report is already due: the years after it
    // are never shown without it. Such a year is over, so it gets no middle estimate either.
    const over = due(step.fy_end) <= today;
    if (!record || !ascending(step)) { why = over ? "stale" : "no_record"; break; }
    if (!record.holds) { why = over ? "stale" : "range_failed"; failed = over ? null : { ...record.overall, mid: step.q50 }; break; }
    if (over) { why = "stale"; continue; }
    // the simple rule is chosen for each year apart, so each year names its own
    steps.push({ ...step, method: step.method ?? f.method, record });
  }
  const method = steps[0]?.method;
  return steps.length ? { ok: true, steps, method, kept: file.methods?.[method]?.kept === true } : { ok: false, reason: why, ...(failed && { record: failed }) };
}

/**
 * Everything the section shows about one company.
 *   filed   the fiscal year end of the newest report on this page (comps.json): a forecast made from
 *           an older one is out of date, and says so
 *   today   see forecastFor
 */
export function forwardView(file, code, sector, filed, today) {
  if (!hasForward(file)) return { ok: false, reason: "no_file" };
  const company = file.companies[code];
  if (!company || typeof company !== "object") return { ok: false, reason: "not_covered" };
  const targets = Object.fromEntries(TARGETS.map((t) => [t, forecastFor(file, code, sector, t, today)]));
  const ok = TARGETS.some((t) => targets[t].ok);
  const reason = ok ? null : targets.revenue.reason;
  return {
    ok, reason, targets, synthetic: file.synthetic === true, stale: !!(filed && company.base_fy && company.base_fy < filed),
    // reported years that cannot be read are left out, not drawn as something else
    base: company.base_fy, asOf: company.as_of, doc: company.doc_id, history: (Array.isArray(company.history) ? company.history : []).filter((y) => y && typeof y === "object" && day(y.fy_end)), level: isNum(file.level) ? file.level : 0.8,
    // what the opening sentence is about: profit when it can be had, otherwise sales
    lead: ["operating_income", "revenue", "operating_margin"].find((t) => targets[t].ok) ?? null,
  };
}

/** The reported years of one target, oldest first, with `breaks` where the accounting standard
 *  changed: figures on two sides of it aren't the same thing, so no line may join them. */
export function pastOf(view, target) {
  const years = view.history.filter((y) => isNum(y[target])).sort((a, b) => (a.fy_end < b.fy_end ? -1 : 1));
  return years.map((y, i) => ({ fy_end: y.fy_end, value: y[target], standard: y.standard, doc_id: y.doc_id, element: y.element?.[target] ?? null, restated: !!y.restated,
    breaks: i > 0 && y.standard !== years[i - 1].standard }));
}

/**
 * EV over next year's sales or operating profit, for the target and the middle of its peers.
 * EV is the simple one of comps.json: the forecasts are of the whole group, finance arm included,
 * and a group's sales under an EV without its finance arm would mix two things.
 *   lo / hi   the multiple if the year turns out well / badly (more profit, lower multiple).
 *             hi is null when a loss is within the range: there is no multiple of a loss.
 */
export function forwardMultiple(file, comps, code, sector, method, today) {
  const target = FORWARD[method], c = comps?.companies?.[code], ev = c?.market?.enterprise_value, last = c?.financials?.[target];
  const f = forecastFor(file, code, sector, target, today), next = f.ok ? f.steps[0] : null;
  if (!isNum(ev) || ev <= 0) return { ok: false, reason: "no_ev" };
  if (!next) return { ok: false, reason: f.reason ?? "no_record", record: f.record };
  if (next.q50 <= 0) return { ok: false, reason: "loss_likely" };
  return { ok: true, now: isNum(last) && last > 0 ? ev / last : null, lo: ev / next.q90, mid: ev / next.q50, hi: next.q10 > 0 ? ev / next.q10 : null, next, ev, target };
}

/** The peers' multiples on the same footing: { now, next }, each { n, median, p25, p75 }. */
export function peerForward(file, comps, peerCodes, sectorOf, method, today) {
  const each = peerCodes.map((c) => forwardMultiple(file, comps, c, sectorOf(c), method, today)).filter((m) => m.ok);
  return { now: stats(each.map((m) => m.now)), next: stats(each.map((m) => m.mid)) };
}

/**
 * One share at the peers' forward multiples, with the two doubts kept apart:
 *   peers      the middle forecast, at the lower-quarter and the upper-quarter peer
 *   forecast   the middle peer, on the low and the high end of the forecast
 * → { ok, peers: { low, high }, forecast: { low, high }, n } or { ok: false, reason }
 * This is what a multiple would give, not where a price is going: nothing here forecasts prices.
 */
export function forwardPrices(file, comps, code, peerCodes, sectorOf, method, shares, today) {
  const own = forwardMultiple(file, comps, code, sectorOf(code), method, today), c = comps?.companies?.[code];
  if (!own.ok) return own;
  const { next: st } = peerForward(file, comps, peerCodes, sectorOf, method, today);
  if (st.n < 2) return { ok: false, reason: "too_few_peers" };
  // what stands between the whole business and the shares, as in the simple EV
  const bridge = own.ev - c.market.market_cap;
  const at = (multiple, figure) => (multiple * figure - bridge) / shares, floor = (v) => Math.max(0, v);
  if (!isNum(shares) || shares <= 0 || !isNum(bridge)) return { ok: false, reason: "no_ev" };
  const mid = at(st.median, own.next.q50);
  if (mid <= 0) return { ok: false, reason: "debt_larger" };
  return { ok: true, n: st.n, peers: { low: floor(at(st.p25, own.next.q50)), high: at(st.p75, own.next.q50) }, forecast: { low: floor(at(st.median, own.next.q10)), high: at(st.median, own.next.q90) } };
}

/** 0.8 → 8, for "8 times in 10". */
export const timesInTen = (level) => +(level * 10).toFixed(1);
