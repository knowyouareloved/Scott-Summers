// Reading data/nowcast.json: where a fiscal year that is still running is likely to end, worked out
// (nowcast/) at each "information point": the day last year's annual report was filed ("start"),
// and the days the first-quarter, half-year and third-quarter reports of the year were filed.
// Pure functions, no DOM: src/view/nowcast.js only draws what comes out of here.
//
// The file, as far as this page reads it (nowcast/artefact.py writes it; docs/NOWCAST.md says how it is made):
//   { schema: "tokyo-comps/nowcast@1", synthetic, as_of,
//     methods:   { id: { name_en, note_en } },
//     rules:     { target: { point: { rule, kept } } },   // kept: it beat every plain rule in the registered test
//     companies: { "7203": { fy_end, regime: "quarterly" | "half_year" | "",
//       last_year: { fy_end, doc_id, filed, revenue: { value, element, context }, operating_income: { … } },
//       reports:   [{ period: "Q1" | "H1" | "Q3", kind: "quarterly" | "half_year", period_end, months,
//                     first:  { doc_id, filed, ytd: { revenue: { value, element, context }, … } },   // as first filed
//                     latest: { doc_id, filed, ytd } }],                                             // only if filed again
//       missing:   [{ period, reason }],   // not_filed_regime: this kind of year has no such report; not_due: not yet
//       nowcast:   { revenue: { status: "ok", points: [{ point: "start" | "Q1" | "H1" | "Q3", made, doc_id, rule, fell_back, has_range,
//                                 q10, q25, q50, q75, q90, baseline: { rule, q10, q50, q90 } }] }
//                           | { status: "none", reason } } } },
//     record:    { sector | "all": { target: { point: { rule, n, inside, companies, years,
//                    by_regime: { quarterly: { n, inside }, half_year: { n, inside } }, baseline: { rule, n, inside } } } } } }
//
// Two rules run through all of it. A range is only handed out together with its record AT THE SAME
// POINT OF THE YEAR: a range made after the half-year report is judged by ranges made after earlier
// half-year reports, never by all ranges together. And the part of a narrow range that is only
// "most of the year has been reported" is worked out here, by subtraction, so the page can say it.
import { isNum } from "./valuation.js";

export const SCHEMA = "tokyo-comps/nowcast@1";
/** What is nowcast, in the order the page shows it. The margin is not: nobody tested one. */
export const TARGETS = ["revenue", "operating_income"];
/** The information points of a year, in the order they happen. */
export const POINTS = ["start", "Q1", "H1", "Q3"];
/** In-year reports a company files under each regime (docs/NOWCAST.md). */
export const REPORTS = { quarterly: ["Q1", "H1", "Q3"], half_year: ["H1"] };
/** What the two ends shown, q10 and q90, are built to hold. Fixed by those names, so it is not read from the file. */
export const LEVEL = 0.8;
/** An 80% range is shown where, over all companies at that point, 70 to 90% held … */
export const SLACK = 0.1;
/** … counted on at least this many past ranges from at least this many fiscal years (docs/NOWCAST.md). */
export const ENOUGH = { n: 100, years: 4 };
/** A sector's own count is printed beside it from here on. It never decides. */
export const OWN_RECORD = { n: 20, years: 4 };
/** Below the aim by more than this the page says the range is too narrow. */
export const LOW = 0.05;
/** What the study measured over all company-years with a forecast at both points, for sales and the plain sum
 *  (docs/NOWCAST.md, Part II, section 6): the error after the half-year report as a share of the error of "no change"
 *  at the start of the year, and the share of the year still unreported. A test holds them to the study's files. */
export const STUDY_H1 = { errorLeft: 0.5, unreported: 0.52, n: 825 };
/** The annual report is due three months after the year's end; from then on a nowcast is out of date. */
const DUE_MONTHS = 3;
export const due = (fy) => { const [y, m] = fy.split("-").map(Number); return new Date(Date.UTC(y, m + DUE_MONTHS, 1)).toISOString().slice(0, 10); };

const isDay = (v) => { try { return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v; } catch { return false; } };
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const QUANTILES = ["q10", "q25", "q50", "q75", "q90"];
const ascending = (f) => QUANTILES.every((q, i) => isNum(f[q]) && (i === 0 || f[q] >= f[QUANTILES[i - 1]]));
const count = (r) => (isObj(r) && Number.isInteger(r.n) && r.n > 0 && Number.isInteger(r.inside) && r.inside >= 0 && r.inside <= r.n ? { n: r.n, inside: r.inside } : null);

/** Is there a file this page can read? */
export const hasNowcast = (file) => isObj(file) && file.schema === SCHEMA && isObj(file.companies) && Object.keys(file.companies).length > 0;

/**
 * How earlier ranges for one figure did AT ONE POINT of the year, or null where nothing was counted.
 * → { n, inside, years, rule, shown, why, low, byRegime, sector, far, baseline }
 *   shown     the count over all companies at this point allows a range: enough of them, and 70 to 90% held
 *   why       when not shown: "too_few" | "range_failed" | "range_too_wide"
 *   low       shown, but clearly fewer held than aimed at
 *   byRegime  { quarterly, half_year }: the same count split by the kind of year it comes from, where the file says
 *   sector    this sector's own count, when it is large enough to print; `far` when it is under the floor
 *   baseline  the count of the plain sum (reported so far + last year's remaining months) at this point
 */
export function recordAt(file, sector, target, point) {
  const read = (group) => { const r = file?.record?.[group]?.[target]?.[point]; return count(r) && r; };
  const all = read("all");
  if (!all) return null;
  const level = LEVEL, share = all.inside / all.n, years = Number.isInteger(all.years) ? all.years : 0;
  const few = all.n < ENOUGH.n || years < ENOUGH.years;
  const why = few ? "too_few" : share < level - SLACK - 1e-9 ? "range_failed" : share > level + SLACK + 1e-9 ? "range_too_wide" : null;
  const own = sector !== "all" && read(sector), printed = own && own.n >= OWN_RECORD.n && own.years >= OWN_RECORD.years && own.n < all.n;
  return {
    n: all.n, inside: all.inside, years, rule: typeof all.rule === "string" ? all.rule : null, shown: !why, why, low: !why && level - share > LOW + 1e-9,
    byRegime: isObj(all.by_regime) && count(all.by_regime.quarterly) && count(all.by_regime.half_year) ? { quarterly: count(all.by_regime.quarterly), half_year: count(all.by_regime.half_year) } : null,
    sector: printed ? { n: own.n, inside: own.inside } : null, far: !!printed && own.inside / own.n < level - SLACK - 1e-9,
    baseline: count(all.baseline) && { ...count(all.baseline), rule: typeof all.baseline.rule === "string" ? all.baseline.rule : null },
  };
}

/** One in-year report as the page can read it. The months are the report's own where the file gives them.
 *  `first` is the report as first filed: the figures every range on its row was made from, with THEIR document and
 *  day. `latest` is there only when the report was filed again (an amendment): its figures, its document, its day.
 *  Figure, document and day always come from one version. */
const MONTHS = { Q1: 3, H1: 6, Q3: 9 };
const version = (v) => (isObj(v) && isDay(v.filed) ? { doc: typeof v.doc_id === "string" && v.doc_id ? v.doc_id : null, filed: v.filed, ytd: isObj(v.ytd) ? v.ytd : {} } : null);
function report(r) {
  if (!isObj(r) || !(r.period in MONTHS) || (r.months !== undefined && !(Number.isInteger(r.months) && r.months > 0 && r.months < 12))) return null;
  const first = version(r.first) ?? version(r), latest = r.first === undefined ? null : version(r.latest);
  return first && { period: r.period, kind: r.kind === "quarterly" || r.kind === "half_year" ? r.kind : null, filed: first.filed, period_end: isDay(r.period_end) ? r.period_end : null, months: r.months ?? MONTHS[r.period],
    doc_id: first.doc, first, latest, restated: !!latest || r.amended === true || r.restated === true, ytd: first.ytd };
}
/** A reported year-to-date figure of a report, or null. */
const ytdOf = (r, target) => { const v = r?.ytd?.[target]; return isObj(v) && isNum(v.value) ? v : null; };

/**
 * One figure of one company through its year: every information point that has happened, each with
 * its range (or the reason there is none) and its record at that point.
 * → { ok, reason, points: [{ point, made, doc, rule, range: { q10…q90 } | null, why, middle, record, ytd, baseline, sum }], now }
 *   now   the newest point that has a range; ok is false when none has
 */
export function nowcastFor(file, code, sector, target) {
  const company = file?.companies?.[code], f = company?.nowcast?.[target];
  if (!isObj(f)) return { ok: false, reason: f === undefined || f === null ? "not_covered" : "damaged", points: [] };
  if (f.status !== "ok") return { ok: false, reason: typeof f.reason === "string" && f.reason ? f.reason : "not_covered", points: [] };
  const made = Array.isArray(f.points) ? [...f.points] : null; // spread: a hole in the list is a damaged entry too
  // a file that parses but is damaged: nothing of this figure is shown, whatever else the entry holds
  if (!made || !made.length || made.some((p) => !isObj(p) || !POINTS.includes(p.point) || !isDay(p.made)) || new Set(made.map((p) => p.point)).size !== made.length) return { ok: false, reason: "damaged", points: [] };
  const reports = (Array.isArray(company.reports) ? company.reports : []).map(report).filter(Boolean);
  const points = [...made].sort((a, b) => POINTS.indexOf(a.point) - POINTS.indexOf(b.point)).map((p) => {
    const record = recordAt(file, sector, target, p.point), sound = ascending(p);
    // has_range false: the study itself had too few earlier misses at this point to build a range from
    // a point the study could not make at all carries the study's own reason
    const why = p.status === "none" ? (typeof p.reason === "string" && p.reason ? p.reason : "not_covered") : p.has_range === false ? "no_range" : !sound ? "damaged" : !record ? "no_record" : record.why;
    const y = p.point === "start" ? null : ytdOf(reports.find((r) => r.period === p.point), target);
    const b = isObj(p.baseline) ? p.baseline : {}, plain = isNum(b.q10) && isNum(b.q90) && b.q90 >= b.q10 ? { q10: b.q10, q90: b.q90, rule: typeof b.rule === "string" ? b.rule : null } : null;
    return { point: p.point, made: p.made, doc: typeof p.doc_id === "string" && p.doc_id ? p.doc_id : null, rule: typeof p.rule === "string" ? p.rule : null,
      range: why ? null : Object.fromEntries(QUANTILES.map((q) => [q, p[q]])), why, record, ytd: y ? y.value : null, baseline: why ? null : plain,
      // the registered rule for a point whose ranges held too rarely (docs/NOWCAST.md): the middle and the counts, no range
      middle: why && why !== "damaged" && p.status !== "none" && record && isNum(p.q50) ? p.q50 : null,
      // the plain sum's middle may be said without a range, as addition (docs/NOWCAST.md); never at the start, where nothing is reported
      sum: p.point !== "start" && isNum(b.q50) ? b.q50 : null,
      // a start-of-year figure that is in fact "no change", because the earlier study had none for this company
      fellBack: p.fell_back === true };
  });
  const now = points.findLast((p) => p.range) ?? null, last = points.at(-1);
  // only the newest point speaks for today: an older range is history, not an answer
  if (!last.range) return { ok: false, reason: last.why, points, record: last.record, at: last.point };
  return { ok: true, points, now };
}

/**
 * How much of a range's narrowness is only that months have been reported. Sales only: profit
 * reported so far is no part of the answer that can be relied on, because a later quarter can lose money.
 * → null, or { start, now, reported, share, open, ofYearNow, ofOpenNow, mechanical, calendar, rest }
 *   start / now   width of the range (q90 − q10) at the start of the year and now; start is null where no range
 *                 may be shown at the start (then `why` and `record` say so, and the last three are absent)
 *   reported      the year-to-date figure; share: it over the middle of the range now
 *   open          the middle of the range less what is reported: the part still to come
 *   mechanical    the width the range would have now if it were as wide, for each yen still to come,
 *                 as it was at the start for each yen of the whole year
 *   calendar      start − mechanical: narrowing that only says "these months are reported"
 *   rest          mechanical − now: what is left, the range for the remaining months being tighter
 *                 (or, when negative, looser) than at the start
 */
export function narrowing(f, target) {
  if (!f?.ok || target !== "revenue") return null;
  const first = f.points[0], now = f.now;
  if (now.point === "start" || !isNum(now.ytd) || now.ytd <= 0) return null;
  const w1 = now.range.q90 - now.range.q10, open = now.range.q50 - now.ytd;
  if (!(now.range.q50 > 0) || !(open > 0)) return null;
  // without a range at the start of the year there is nothing to subtract from: only today's half of the sum
  const today = { now: w1, reported: now.ytd, share: now.ytd / now.range.q50, open, ofYearNow: w1 / now.range.q50, ofOpenNow: w1 / open };
  if (first.point !== "start" || !first.range) return { ...today, start: null, why: first.point === "start" ? first.why : "no_record", record: first.point === "start" ? first.record : null };
  const w0 = first.range.q90 - first.range.q10;
  if (!(w0 > 0) || !(first.range.q50 > 0)) return null;
  const mechanical = (w0 / first.range.q50) * open;
  return { ...today, start: w0, mechanical, calendar: w0 - mechanical, rest: mechanical - w1, ofYearStart: w0 / first.range.q50 };
}

/**
 * Everything the section shows about one company.
 *   filed   the fiscal year end of the newest ANNUAL report on this page (comps.json): once that is the
 *           nowcast's own year, the year is reported and there is nothing left to nowcast
 *   today   ISO date: after the annual report is due the nowcast is out of date
 * → { ok, reason, synthetic, old, level, asOf, fyEnd, regime, halfOnly, lastYear, reports, rows, targets, lead, kept(target, point, rule), ytd(period, target) }
 *   rows   the year as a list: start, then every in-year report of the regime, each
 *          { point, state: "made" | "missing" | "ahead", report, reason }
 */
export function nowView(file, code, sector, filed, today = "") {
  if (!hasNowcast(file)) return { ok: false, reason: file === null || file === undefined ? "no_file" : "unreadable" };
  const company = file.companies[code];
  if (company === undefined) return { ok: false, reason: "not_covered" };
  if (!isObj(company) || !isDay(company.fy_end) || !isObj(company.nowcast)) return { ok: false, reason: "damaged" };
  const base = { synthetic: file.synthetic === true, level: LEVEL, asOf: isDay(file.as_of) ? file.as_of : null, fyEnd: company.fy_end };
  if (isDay(filed) && filed >= company.fy_end) return { ...base, ok: false, reason: "year_reported" };
  if (today && due(company.fy_end) <= today) return { ...base, ok: false, reason: "annual_report_due" };
  const reports = (Array.isArray(company.reports) ? company.reports : []).map(report).filter(Boolean).sort((a, b) => POINTS.indexOf(a.period) - POINTS.indexOf(b.period));
  const missing = (Array.isArray(company.missing) ? company.missing : []).filter((m) => isObj(m) && typeof m.period === "string" && typeof m.reason === "string");
  // which in-year reports this kind of year has: from the file's list of what is missing and why, else from the regime
  const never = (period) => missing.some((m) => m.period === period && m.reason === "not_filed_regime");
  const regime = company.regime in REPORTS ? company.regime : never("Q1") || never("Q3") ? "half_year" : "quarterly";
  const targets = Object.fromEntries(TARGETS.map((t) => [t, nowcastFor(file, code, sector, t)]));
  const lead = TARGETS.find((t) => targets[t].ok) ?? null, y = company.last_year;
  const figure = (v) => (isObj(v) && isNum(v.value) ? { value: v.value, element: typeof v.element === "string" ? v.element : null, context: typeof v.context === "string" ? v.context : null } : null);
  const last = isObj(y) && isDay(y.fy_end) ? { fy_end: y.fy_end, doc_id: typeof y.doc_id === "string" && y.doc_id ? y.doc_id : null, filed: isDay(y.filed) ? y.filed : null, revenue: figure(y.revenue), operating_income: figure(y.operating_income) } : null;
  const rows = ["start", ...POINTS.slice(1).filter((p) => reports.some((r) => r.period === p) || (!never(p) && (REPORTS[regime].includes(p) || missing.some((m) => m.period === p))))].map((point) => {
    const r = reports.find((x) => x.period === point), gone = missing.find((m) => m.period === point && m.reason !== "not_due");
    return { point, state: point === "start" || r ? "made" : gone ? "missing" : "ahead", report: r ?? null, reason: gone ? gone.reason : null };
  });
  // only the rule that was kept in the registered test, at the point it was kept for
  const kept = (target, point, rule) => { const r = file.rules?.[target]?.[point]; return isObj(r) && r.kept === true && r.rule === rule; };
  // the file is as old as its panel: reports filed later are not in it, and after two months the page says so loudly
  const old = !!base.asOf && !!today && Date.parse(today) - Date.parse(base.asOf) > 62 * 864e5;
  return { ...base, ok: !!lead, reason: lead ? null : targets.revenue.reason, old, regime, halfOnly: regime === "half_year", lastYear: last, reports, rows, targets, lead, kept,
    ytd: (period, target) => ytdOf(reports.find((r) => r.period === period), target),
    // the same figure as a later filing of the same report states it, where there is one
    later: (period, target) => { const r = reports.find((x) => x.period === period), v = r?.latest?.ytd?.[target]; return r?.latest && isObj(v) && isNum(v.value) ? { value: v.value, doc: r.latest.doc, filed: r.latest.filed } : null; } };
}

/** 0.8 → 8, for "8 times in 10". */
export const timesInTen = (level) => +(level * 10).toFixed(1);
