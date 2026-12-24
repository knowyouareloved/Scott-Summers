// Kernels: every dashboard aggregate as a loop over typed-array columns.
// Each k* function returns exactly what the v1 function of the same name in
// src/analyze.js returns for toRows(batch): same keys, same key order, same array order.
// Money is summed as integer cents in Float64 accumulators and divided by 100 once at
// the edge, so totals do not depend on row order the way v1's float sums do. Rankings
// use the same stable sort over the same group order as v1; the one case that can differ
// is two totals equal to the cent, where v1's order may hang on float noise.
import { CATEGORY_NAMES } from '../categorize.js';
import { toRows, categoryCode } from './batch.js';
import { isoDay, dayOfIso, civilFromDay } from './calendar.js';

const NCAT = CATEGORY_NAMES.length;

/**
 * v1 keeps group totals in plain objects, and JS enumerates an object's keys that look
 * like array indices ("7", "2024") first, in numeric order, before the rest in insertion
 * order. Given keys in first-seen order, return them in that enumeration order so a
 * stable sort breaks ties the way v1's does. `keyOf` maps an entry to its string key.
 */
export function v1ObjectOrder(entries, keyOf = e => e) {
  const isIndex = key => /^(0|[1-9]\d{0,9})$/.test(key) && +key < 4294967295;
  const indexed = [], rest = [];
  for (const e of entries) (isIndex(keyOf(e)) ? indexed : rest).push(e);
  if (!indexed.length) return entries;
  indexed.sort((a, b) => keyOf(a) - keyOf(b));
  return [...indexed, ...rest];
}

/**
 * Headline numbers. Same shape as summarize().
 * @param {import('./types.js').Batch} batch
 * @returns {import('./types.js').Summary}
 */
export function kSummarize(batch) {
  const { n, cents, day } = batch;
  let income = 0, expenses = 0;                    // integer cents
  for (let i = 0; i < n; i++) {
    const c = cents[i];
    if (c > 0) income += c; else expenses -= c;
  }
  const months = batch.months.length || 1;
  return {
    income: income / 100,
    expenses: expenses / 100,
    net: (income - expenses) / 100,
    savingsRate: income > 0 ? (income - expenses) / income : 0,
    months,
    avgMonthlySpend: expenses / 100 / months,
    count: n,
    from: n ? isoDay(day[0]) : undefined,
    to: n ? isoDay(day[n - 1]) : undefined,
  };
}

/**
 * Spend per (month, category) in cents, plus the categories in the order their first
 * expense row appears (v1's object insertion order, which the charts' stacking follows).
 * Walks one month partition at a time, so no row ever needs its month computed.
 * @param {import('./types.js').Batch} batch
 */
function spendByMonthAndCategory(batch) {
  const { cents, cat, monthStart } = batch;
  const nm = batch.months.length;
  const cells = new Float64Array(nm * NCAT);
  const seen = new Uint8Array(NCAT), order = [];
  for (let m = 0; m < nm; m++) {
    const base = m * NCAT;
    for (let i = monthStart[m], end = monthStart[m + 1]; i < end; i++) {
      const c = cents[i];
      if (c >= 0) continue;
      const k = cat[i];
      cells[base + k] -= c;
      if (!seen[k]) { seen[k] = 1; order.push(k); }
    }
  }
  return { cells, order, nm };
}

/**
 * { months, series: { Category: [spend per month] } }, expenses only. Same shape as monthlyByCategory().
 * @param {import('./types.js').Batch} batch
 * @returns {import('./types.js').Monthly}
 */
export function kMonthlyByCategory(batch) {
  const { cells, order, nm } = spendByMonthAndCategory(batch);
  /** @type {Record<string, number[]>} */
  const series = {};
  for (const k of order) {
    const values = new Array(nm);
    for (let m = 0; m < nm; m++) values[m] = cells[m * NCAT + k] / 100;
    series[CATEGORY_NAMES[k]] = values;
  }
  return { months: [...batch.months], series };
}

/**
 * [[category, spend], …] largest first. Same shape as byCategory().
 * @param {import('./types.js').Batch} batch
 * @returns {[string, number][]}
 */
export function kByCategory(batch) {
  const { n, cents, cat } = batch;
  const totals = new Float64Array(NCAT);
  const seen = new Uint8Array(NCAT), order = [];
  for (let i = 0; i < n; i++) {
    const c = cents[i];
    if (c >= 0) continue;
    const k = cat[i];
    totals[k] -= c;
    if (!seen[k]) { seen[k] = 1; order.push(k); }
  }
  // Array.prototype.sort is stable, so ties keep first-seen order like v1's.
  return order.sort((a, b) => totals[b] - totals[a]).map(k => [CATEGORY_NAMES[k], totals[k] / 100]);
}

/**
 * Top n merchants by spend: [{ merchant, category, total, count }]. Same shape as topMerchants().
 * @param {import('./types.js').Batch} batch
 * @param {number} [n]
 * @returns {import('./types.js').TopMerchant[]}
 */
export function kTopMerchants(batch, n = 8) {
  const { cents, cat, merchant, merchants } = batch;
  const nm = merchants.length;
  const totals = new Float64Array(nm), counts = new Uint32Array(nm);
  const firstCat = new Uint8Array(nm);             // category of the merchant's first expense row, as in v1
  const order = [];
  for (let i = 0; i < batch.n; i++) {
    const c = cents[i];
    if (c >= 0) continue;
    const m = merchant[i];
    if (!counts[m]) { firstCat[m] = cat[i]; order.push(m); }
    totals[m] -= c;
    counts[m]++;
  }
  return v1ObjectOrder(order, m => merchants[m])
    .sort((a, b) => totals[b] - totals[a])
    .slice(0, n)
    .map(m => ({
      merchant: merchants[m], category: CATEGORY_NAMES[firstCat[m]], total: totals[m] / 100, count: counts[m],
    }));
}

/**
 * { 'YYYY-MM-DD': spend } for days with at least one expense, oldest first. Same shape as dailySpend().
 * @param {import('./types.js').Batch} batch
 * @returns {Record<string, number>}
 */
export function kDailySpend(batch) {
  const { n, cents, day } = batch;
  /** @type {Record<string, number>} */
  const out = {};
  let i = 0;
  while (i < n) {                                  // the day column is sorted: one run per day
    const d = day[i];
    let spend = 0, any = false;
    for (; i < n && day[i] === d; i++) {
      if (cents[i] < 0) { spend -= cents[i]; any = true; }
    }
    if (any) out[isoDay(d)] = spend / 100;
  }
  return out;
}

/**
 * Category names present in the batch, in CATEGORY_NAMES order (the table's filter list).
 * @param {import('./types.js').Batch} batch
 * @returns {string[]}
 */
export function kUsedCategories(batch) {
  const { n, cat } = batch;
  const seen = new Uint8Array(NCAT);
  for (let i = 0; i < n; i++) seen[cat[i]] = 1;
  return CATEGORY_NAMES.filter((_, k) => seen[k]);
}

/**
 * One rollup footer per month partition, built in a single pass over the columns.
 * A reader that only needs per-month or per-day-of-month spend (the Range) reads these
 * and touches zero rows. minCharge/maxCharge are 0 for a month with no spend.
 * @param {import('./types.js').Batch} batch
 * @returns {import('./types.js').Footer[]}
 */
export function buildFooters(batch) {
  const { cents, day, months, monthStart } = batch;
  const footers = new Array(months.length);
  for (let m = 0; m < months.length; m++) {
    const start = monthStart[m], end = monthStart[m + 1];
    const first = day[start] - (civilFromDay(day[start])[2] - 1);   // day number of the 1st of this month
    const daily = new Float64Array(31);
    let spend = 0, income = 0, min = Infinity, max = 0;
    for (let i = start; i < end; i++) {
      const c = cents[i];
      if (c > 0) { income += c; continue; }
      const out = -c;
      spend += out;
      daily[day[i] - first] += out;
      if (out < min) min = out;
      if (out > max) max = out;
    }
    footers[m] = {
      month: months[m],
      rows: end - start,
      from: isoDay(day[start]),
      to: isoDay(day[end - 1]),
      spend: spend / 100,
      income: income / 100,
      daily: Array.from(daily, v => v / 100),
      minCharge: min === Infinity ? 0 : min / 100,
      maxCharge: max / 100,
    };
  }
  return footers;
}

/** First row index whose day is >= target (binary search on the sorted day column). */
export function lowerBound(day, n, target) {
  let lo = 0, hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (day[mid] < target) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** A count from a caller: the whole number at or under it and at least 0, or the fallback
 *  for anything that is not a finite number.
 *  @param {unknown} value  @param {number} fallback */
export const wholeOr = (value, fallback) => (
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback);

// A fresh object each time: a caller may push into `rows`, and the in-process engine hands
// results straight to the page.
/** @returns {import('./types.js').RowsResult} */
const empty = () => ({ total: 0, sum: 0, rowsScanned: 0, rows: [] });

/**
 * Rows matching a query, one page at a time: { total, sum, rowsScanned, rows }.
 * query fields are AND-ed: { category, merchant, month, months, date, sign, search, ids }.
 *
 * rowsScanned is the number of rows whose columns were actually read:
 *  - month narrows the scan to that partition (monthStart), date to a binary-searched
 *    run of the sorted day column; months (a list of 'YYYY-MM') to those partitions, which
 *    need not be neighbours (the forecast's trace asks for the months it was computed from);
 *  - category / merchant / search are resolved against their dictionaries first, so a
 *    value that does not exist answers with zero rows read;
 *  - ids reads only those rows.
 * order 'desc' is newest first (the transaction table's order), 'asc' is ledger order.
 * @param {import('./types.js').Batch} batch
 * @param {import('./types.js').RowQuery | null} [query]
 * @param {import('./types.js').RowPage | null} [page]
 * @returns {import('./types.js').RowsResult}
 */
export function queryRows(batch, query = {}, page = {}, only = {}) {
  const { n, cents, cat, merchant, desc, day } = batch;
  // A missing or junk page falls back to the defaults instead of silently returning no rows.
  const offset = wholeOr(page?.offset, 0), limit = wholeOr(page?.limit, 50);
  const order = page?.order === 'asc' ? 'asc' : 'desc';
  const q = query ?? {};
  /** @template T @param {T} v @returns {v is Exclude<T, undefined | null | ''>} */
  const has = v => v !== undefined && v !== null && v !== '';
  // Checked before anything can answer early, so a wrong sign fails on an empty ledger too.
  let sign = 0;
  if (has(q.sign)) {
    if (q.sign !== 'out' && q.sign !== 'in') throw new Error(`queryRows: sign must be 'out' or 'in', got "${q.sign}".`);
    sign = q.sign === 'out' ? -1 : 1;
  }

  // 1. Row range from the partition offsets and the sorted day column.
  let lo = 0, hi = n;
  if (has(q.month)) {
    const m = batch.months.indexOf(q.month);
    if (m === -1) return empty();
    lo = batch.monthStart[m]; hi = batch.monthStart[m + 1];
  }
  if (has(q.date)) {
    const d = dayOfIso(q.date);
    if (Number.isNaN(d)) return empty();
    lo = Math.max(lo, lowerBound(day, n, d));
    hi = Math.min(hi, lowerBound(day, n, d + 1));
  }
  if (lo >= hi) return empty();
  // The row ranges to read, oldest first: all of [lo, hi), or the listed months inside it.
  let spans = [[lo, hi]];
  if (Array.isArray(q.months)) {
    const listed = [...new Set(q.months)].map(month => batch.months.indexOf(month)).filter(m => m !== -1).sort((a, b) => a - b);
    spans = listed.map(m => [Math.max(lo, batch.monthStart[m]), Math.min(hi, batch.monthStart[m + 1])]).filter(([from, to]) => from < to);
    if (!spans.length) return empty();
  }
  const inSpans = i => spans.some(([from, to]) => i >= from && i < to);

  // 2. Predicates on codes. Anything that names a value is looked up in its dictionary first.
  let catCode = -1, merchantCode = -1;
  /** @type {Uint8Array | null} */
  let descMatch = null;
  if (has(q.category)) {
    catCode = categoryCode(q.category);
    if (catCode === -1) return empty();
  }
  // '' is a real merchant key (rows with an empty description), so only undefined/null mean "no filter".
  if (q.merchant !== undefined && q.merchant !== null) {
    merchantCode = batch.merchantIndex.get(q.merchant) ?? -1;
    if (merchantCode === -1) return empty();
  }
  const needle = has(q.search) ? String(q.search).trim().toLowerCase() : '';
  if (needle) {
    const { dict } = batch;
    const match = descMatch = new Uint8Array(dict.length);
    let hits = 0;
    for (let d = 0; d < dict.length; d++) {
      if (dict[d].toLowerCase().includes(needle)) { match[d] = 1; hits++; }
    }
    if (!hits) return empty();              // the dictionary alone answers "no such text"
  }
  const matches = i =>
    (catCode === -1 || cat[i] === catCode) &&
    (merchantCode === -1 || merchant[i] === merchantCode) &&
    (sign === 0 || (sign < 0 ? cents[i] < 0 : cents[i] > 0)) &&
    (descMatch === null || descMatch[desc[i]] === 1) &&
    (!only.descMask || only.descMask[desc[i]] === 1) &&
    (!only.merchantMask || only.merchantMask[merchant[i]] === 1);

  // 3. Candidates: an explicit id list, or every row of the ranges.
  const to = offset + limit;
  const asc = order === 'asc';
  const pageIds = [];
  let total = 0, sum = 0, scanned = 0;
  const visit = i => {
    scanned++;
    if (!matches(i)) return;
    if (total >= offset && total < to) pageIds.push(i);
    total++;
    sum += cents[i];
  };
  if (Array.isArray(q.ids) || ArrayBuffer.isView(q.ids)) {
    const ids = [...new Set(q.ids)].filter(i => Number.isInteger(i) && inSpans(i)).sort((a, b) => a - b);
    for (let k = 0; k < ids.length; k++) visit(ids[asc ? k : ids.length - 1 - k]);
  } else {
    for (let s = 0; s < spans.length; s++) {
      const [from, end] = spans[asc ? s : spans.length - 1 - s];
      if (asc) for (let i = from; i < end; i++) visit(i);
      else for (let i = end - 1; i >= from; i--) visit(i);
    }
  }
  return { total, sum: sum / 100, rowsScanned: scanned, rows: toRows(batch, pageIds) };
}
