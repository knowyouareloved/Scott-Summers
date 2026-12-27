// "When is the whole known?": what stands in tide.json, and what can be said on a day. No page in here, so that tests can use it.
export const DAY = 864e5, num = (iso) => Date.parse(iso) / DAY, iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
/** "As good as known": the 80% range is never again wider than this, in hundredths of a percent of last year (docs/TIDE.md, section 1). */
export const LIMIT = { R: 200, O: 1000 };
/** Days the tables look at, as calendar years after the fiscal year's first and a date. */
export const LOOKS = { october: (y) => `${y}-10-31`, november: (y) => `${y}-11-30`, may: (y) => `${y + 1}-05-31`, june: (y) => `${y + 1}-06-25` };

export function readTide(raw) {
  if (raw.schema !== "scott-summers/tide@1") throw new Error(`tide.json: ${raw.schema}`);
  const companies = raw.companies.map(([code, en, ja]) => ({ code, en, ja }));
  const targets = Object.fromEntries(Object.entries(raw.targets).map(([t, { way, years }]) => [t, { way, years: Object.fromEntries(Object.entries(years).map(([y, v]) => {
    const days = v.days.map(([date, halves, filed, halfPart, yearPart, big, annual, ...ranges]) => ({ date, at: num(date), halves, filed, halfPart, yearPart, big: big < 0 ? null : { ...companies[big], annual: !!annual }, ...Object.fromEntries(raw.ways.map((w, k) => [w, ranges[k]])) }));
    const open = v.truth === null, from = num(`${y}-07-01`), last = open ? num(raw.panel_day) : days.at(-1).at;
    return [y, { ...v, year: Number(y), days, open, from, to: Math.max(num(`${Number(y) + 1}-06-30`), last), first: days[0].at, last }];
  })) }]));
  return { test: raw.test, panel_day: raw.panel_day, ways: raw.ways, targets };
}
/** What was known at the end of a day: the last step on or before it. */
export function on(season, day) {
  let k = 0;
  while (k + 1 < season.days.length && season.days[k + 1].at <= day) k += 1;
  return season.days[k];
}
export const over = (season, day) => !season.open && day >= season.last;
export const width = ([low, , high]) => high - low;
export const holds = ([low, , high], truth) => low <= truth && truth <= high;
/** Of the days from the opening to the day before the last report: how many, and on how many the range held what came. */
export function record(season, way) {
  let days = 0, held = 0;
  season.days.slice(0, -1).forEach((d, k) => { const n = season.days[k + 1].at - d.at; days += n; if (holds(d[way], season.truth)) held += n; });
  return { days, held };
}
/** The first day from which the range is never again wider than the limit. */
export function known(season, way, limit) {
  let k = season.days.length;
  while (k > 0 && width(season.days[k - 1][way]) <= limit) k -= 1;
  return k < season.days.length ? season.days[k] : null;
}
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
/** The seven finished years on the days of LOOKS, with one way of adding up. */
export function ledger(target, way) {
  return Object.values(target.years).filter((s) => !s.open).map((s) => ({ year: s.year, season: s, opening: s.days[0][way], ...Object.fromEntries(Object.entries(LOOKS).map(([k, date]) => [k, on(s, num(date(s.year)))[way]])), truth: s.truth }));
}
export function summary(id, target, way = target.way) {
  const rows = ledger(target, way), look = (k) => ({ width: mean(rows.map((r) => width(r[k]))), held: rows.filter((r) => holds(r[k], r.truth)).length }), summer = rows.filter((r) => r.season.first === r.season.from);
  return { rows, n: rows.length, opening: mean(summer.map((r) => width(r.opening))), november: look("november"), may: look("may"), june: look("june"), known: rows.map((r) => known(r.season, way, LIMIT[id])),
    part: (k, what) => mean(rows.map((r) => on(r.season, num(LOOKS[k](r.year)))[what])) / 10, summer: summer.length };
}
