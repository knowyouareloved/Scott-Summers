// Detection kernels: recurring charges, anomalies and the insight sentences, computed
// straight off a batch's columns (day, cents, and merchant / category / description codes).
//
// Each kernel returns what the v1 function of the same name in src/analyze.js returns for
// toRows(batch): same entries, same order, same rounded numbers, same strings. v1 is the
// oracle, so where its answer depends on float arithmetic (mean, stdev, the CV and score
// thresholds) the kernels compute on the same values (cents / 100) in the same order;
// only the grouping changes. Rows are grouped by merchant or category *code* with a
// counting sort into typed arrays, and objects are built only for the few entries returned.
import { CATEGORY_NAMES } from '../categorize.js';
import { fmtMoney, titleCase, mean } from '../analyze.js';
import { isoDay, civilFromDay, daysInMonth } from './calendar.js';
import { v1ObjectOrder } from './kernels.js';

// Same table as v1.
const CADENCES = [
  { name: 'weekly', days: 7, tolerance: 2, perYear: 52 },
  { name: 'monthly', days: 30.4, tolerance: 5, perYear: 12 },
  { name: 'quarterly', days: 91, tolerance: 10, perYear: 4 },
  { name: 'yearly', days: 365, tolerance: 15, perYear: 1 },
];

/**
 * Group the expense rows (cents < 0) by a code column, CSR style: the rows of key k are
 * rows[off[k] .. off[k + 1]), in ascending row order because the counting sort is stable.
 * `order` lists the keys that have expenses, in order of first appearance.
 */
function groupExpenses(key, cents, n, nKeys) {
  const off = new Uint32Array(nKeys + 1);
  const order = [];
  for (let i = 0; i < n; i++) {
    if (cents[i] < 0 && off[key[i] + 1]++ === 0) order.push(key[i]);
  }
  let longest = 0;
  for (let k = 0; k < nKeys; k++) {
    if (off[k + 1] > longest) longest = off[k + 1];
    off[k + 1] += off[k];
  }
  const rows = new Uint32Array(off[nKeys]);
  const cursor = off.slice(0, nKeys);
  for (let i = 0; i < n; i++) if (cents[i] < 0) rows[cursor[key[i]]++] = i;
  return { off, rows, order, longest };
}

const medianSorted = (s, len) => {
  const mid = len >> 1;
  return len % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/**
 * Put the value that sorting v[lo .. hi] would leave at index k there, with nothing larger
 * before it and nothing smaller after it (quickselect, median-of-three pivot). Linear on
 * average where a sort is n log n, and it is the same number a sort would give: an order
 * statistic does not depend on how it was found.
 */
export function selectInPlace(v, lo, hi, k, rounds = 2 * Math.ceil(Math.log2(hi - lo + 2)) + 8) {
  // Amounts arranged to defeat the pivot would make this quadratic, and a file can hold
  // anything. A range that has not shrunk to nothing after `rounds` rounds is sorted instead.
  while (hi > lo) {
    if (rounds-- === 0) { v.subarray(lo, hi + 1).sort(); return; }
    const mid = (lo + hi) >>> 1;
    // order v[lo] <= v[mid] <= v[hi]; the middle one is the pivot
    if (v[mid] < v[lo]) { const t = v[mid]; v[mid] = v[lo]; v[lo] = t; }
    if (v[hi] < v[lo]) { const t = v[hi]; v[hi] = v[lo]; v[lo] = t; }
    if (v[hi] < v[mid]) { const t = v[hi]; v[hi] = v[mid]; v[mid] = t; }
    const pivot = v[mid];
    let i = lo, j = hi;
    while (i <= j) {
      while (v[i] < pivot) i++;
      while (v[j] > pivot) j--;
      if (i <= j) { const t = v[i]; v[i] = v[j]; v[j] = t; i++; j--; }
    }
    // now v[lo..j] <= pivot <= v[i..hi], and everything between j and i equals the pivot
    if (k <= j) hi = j; else if (k >= i) lo = i; else return;
  }
}

/**
 * The median of v[0 .. len), as medianSorted gives it for the sorted values: the middle one,
 * or the mean of the two middle ones. Reorders v. The values must not include NaN.
 */
export function medianOf(v, len) {
  const mid = len >> 1;
  selectInPlace(v, 0, len - 1, mid);
  if (len % 2) return v[mid];
  let below = v[0];                                  // the largest of the lower half
  for (let j = 1; j < mid; j++) if (v[j] > below) below = v[j];
  return (below + v[mid]) / 2;
}

/**
 * Recurring charges: same merchant, regular interval, stable amount. Same output as v1's
 * detectRecurring(toRows(batch), opts); each entry also carries `ids`, the row indices of
 * the charges behind it (ascending).
 *
 * Which charges recur is decided by merchants, days and amounts; a category only labels the
 * result. `memo`, if given, is an object the caller keeps for as long as the batch's rows
 * stand and the options are the same: the search is then done once, and a category change
 * only reads the labels again.
 * @param {import('./types.js').Batch} batch
 * @param {{ minOccurrences?: number, maxAmountCv?: number }} [options]
 * @param {DetectMemo} [memo]
 * @returns {import('./types.js').Recurring[]}
 */
export function kDetectRecurring(batch, options, memo = {}) {
  const { cat } = batch;
  memo.recurring ??= findRecurring(batch, options);
  // New objects and new `ids` every time: what is handed out never leads back into the memo.
  return memo.recurring.map(({ last, merchant, ids, ...rest }) => (
    { merchant, category: CATEGORY_NAMES[cat[last]], ...rest, ids: ids.slice() }
  ));
}

/**
 * What a caller may keep between calls for as long as the batch's rows stand.
 * @typedef {{ recurring?: ReturnType<typeof findRecurring>, merchantBaselines?: ReturnType<typeof baselines> }} DetectMemo
 */

/** The recurring charges without their category: kDetectRecurring's entries, each with `last`
 * @param {import('./types.js').Batch} batch
 * @param {{ minOccurrences?: number, maxAmountCv?: number }} [options]
 *  (the row of its latest charge) where the category will be read from. Sorted by annual cost. */
function findRecurring(batch, { minOccurrences = 3, maxAmountCv = 0.2 } = {}) {
  const { n, day, cents, merchant, merchants } = batch;
  const g = groupExpenses(merchant, cents, n, merchants.length);
  const scratch = new Int32Array(g.longest);   // one merchant's days, then its gaps
  const results = [];

  for (const m of v1ObjectOrder(g.order, code => merchants[code])) {
    const lo = g.off[m], hi = g.off[m + 1], len = hi - lo;
    if (len < minOccurrences) continue;

    // The ledger is day-sorted, so a merchant's days normally arrive in order already.
    let sorted = true;
    for (let j = 0; j < len; j++) {
      scratch[j] = day[g.rows[lo + j]];
      if (j && scratch[j] < scratch[j - 1]) sorted = false;
    }
    if (!sorted) scratch.subarray(0, len).sort();

    // Gaps between consecutive charges; same-day repeats (gap 0) do not count.
    let nGaps = 0;
    for (let j = 1, prev = scratch[0]; j < len; j++) {
      const d = scratch[j];
      if (d - prev > 0) scratch[nGaps++] = d - prev;
      prev = d;
    }
    if (nGaps < minOccurrences - 1) continue;
    const gaps = scratch.subarray(0, nGaps).sort();

    const typicalGap = nGaps ? medianSorted(gaps, nGaps) : 0;
    const cadence = CADENCES.find(c => Math.abs(typicalGap - c.days) <= c.tolerance);
    if (!cadence) continue;

    // Mean and sample stdev of the amounts in currency units, summed in row order like v1,
    // so the coefficient of variation lands on the same side of maxAmountCv.
    let sum = 0;
    for (let j = lo; j < hi; j++) sum += -cents[g.rows[j]] / 100;
    const avg = sum / len;
    let squares = 0;
    for (let j = lo; j < hi; j++) squares += (-cents[g.rows[j]] / 100 - avg) ** 2;
    const sd = len < 2 ? 0 : Math.sqrt(squares / (len - 1));
    const cv = avg ? sd / avg : 1;
    if (cv > maxAmountCv) continue;

    let onTime = 0;
    for (let j = 0; j < nGaps; j++) if (Math.abs(gaps[j] - cadence.days) <= cadence.tolerance) onTime++;
    const onSchedule = onTime / nGaps;
    if (onSchedule < 0.6) continue;

    const first = g.rows[lo], last = g.rows[hi - 1];
    const lastDay = day[last];
    const current = -cents[last] / 100, initial = -cents[first] / 100;
    results.push({
      last,
      merchant: merchants[m],
      cadence: cadence.name,
      amount: current,
      annualCost: Math.round(current * cadence.perYear * 100) / 100,
      occurrences: len,
      lastDate: isoDay(lastDay),
      nextDate: isoDay(lastDay + Math.round(cadence.days)),
      // A charge that stopped appearing is probably cancelled already.
      active: day[n - 1] - lastDay <= cadence.days + cadence.tolerance * 2,
      confidence: Math.round(Math.min(1, onSchedule * (1 - cv) * Math.min(1, len / 6)) * 100) / 100,
      // Price now vs. when we first saw it (catches quiet subscription price rises).
      priceChange: Math.abs(current - initial) > 0.01 ? Math.round((current - initial) * 100) / 100 : 0,
      ids: Array.from(g.rows.subarray(lo, hi)),
    });
  }
  return results.sort((a, b) => b.annualCost - a.annualCost);
}

/**
 * Median and MAD of each group's amounts (currency units), for groups with at least
 * minSamples expenses. med[k] is NaN where a group has no baseline.
 */
function baselines(g, cents, minSamples) {
  const nKeys = g.off.length - 1;
  const med = new Float64Array(nKeys).fill(NaN), mad = new Float64Array(nKeys);
  const amounts = new Float64Array(g.longest), deviations = new Float64Array(g.longest);
  for (let k = 0; k < nKeys; k++) {
    const lo = g.off[k], len = g.off[k + 1] - lo;
    if (!len || !(len >= minSamples)) continue;
    let sum = 0;   // in row order: v1's mean() adds the amounts as they come
    for (let j = 0; j < len; j++) {
      amounts[j] = -cents[g.rows[lo + j]] / 100;
      sum += amounts[j];
    }
    // Two medians per group. They are selected, not sorted for: sorting the amounts of every
    // merchant and category was most of the time a category correction took.
    const m = medianOf(amounts, len);
    for (let j = 0; j < len; j++) deviations[j] = Math.abs(amounts[j] - m);
    med[k] = m;
    // MAD is 0 when most charges are identical (rent); fall back like v1 does.
    mad[k] = medianOf(deviations, len) || (sum / len) * 0.1 || 1;
  }
  return { med, mad };
}

/**
 * Unusually large expenses by robust z-score (median / MAD), against the merchant's own
 * history when it has enough of it, otherwise the category's. Same output as v1's
 * detectAnomalies(toRows(batch), opts); each entry also carries the lineage rows() gives:
 * `id` (its row index) and the `file` and `line` the row was loaded from.
 *
 * A merchant's own baseline does not read a category. `memo` is as in kDetectRecurring: with
 * it the merchants' baselines are worked out once and only the categories' again.
 * @param {import('./types.js').Batch} batch
 * @param {{ threshold?: number, minSamples?: number, minAmount?: number, minMultiple?: number }} [options]
 * @param {DetectMemo} [memo]
 * @returns {import('./types.js').Anomaly[]}
 */
export function kDetectAnomalies(batch, { threshold = 3.5, minSamples = 5, minAmount = 20, minMultiple = 2.5 } = {}, memo = {}) {
  const { n, day, cents, desc, dict, merchant, cat, merchants, src, line, fileNames } = batch;
  const byMerchant = memo.merchantBaselines ??= baselines(groupExpenses(merchant, cents, n, merchants.length), cents, minSamples);
  const byCat = baselines(groupExpenses(cat, cents, n, 256), cents, minSamples);

  const out = [];
  for (let i = 0; i < n; i++) {
    if (!(cents[i] < 0)) continue;
    let med = byMerchant.med[merchant[i]], mad = byMerchant.mad[merchant[i]];
    if (Number.isNaN(med)) {   // this merchant has no baseline of its own
      med = byCat.med[cat[i]];
      mad = byCat.mad[cat[i]];
      if (Number.isNaN(med)) continue;
    }
    const amt = -cents[i] / 100;
    const score = (0.6745 * (amt - med)) / mad;
    const multiple = amt / med;
    if (score > threshold && amt >= minAmount && multiple >= minMultiple) {
      out.push({
        date: isoDay(day[i]),
        description: dict[desc[i]],
        amount: cents[i] / 100,
        merchant: merchants[merchant[i]],
        category: CATEGORY_NAMES[cat[i]],
        id: i,
        file: fileNames[src[i]] ?? '',
        line: line[i],
        score: Math.round(score * 10) / 10,
        typical: Math.round(med * 100) / 100,
        multiple: Math.round(multiple * 10) / 10,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * The three totals v1's buildInsights takes from its rows, in one pass over the columns.
 * They are float sums of cents / 100 in row order on purpose: the insights compare a
 * savings rate with 0 and 0.2 and round percentages with toFixed(0), and an exact-cents
 * total can sit on the other side of those lines from v1's sum by one ulp.
 */
function insightTotals({ n, day, cents }) {
  let income = 0, spent = 0, weekend = 0;   // spent and weekend stay negative, as in v1's reduce
  for (let i = 0; i < n; i++) {
    const amount = cents[i] / 100;
    if (amount > 0) income += amount;
    else if (amount < 0) {
      spent += amount;
      const dow = (((day[i] + 4) % 7) + 7) % 7;   // 1970-01-01 was a Thursday
      if (dow === 0 || dow === 6) weekend += amount;
    }
  }
  return { income, expenses: -spent, weekend };
}

/** '2026-03' → "March" in the reader's language, as v1's monthName() says it, but always the month
 *  of this calendar: a Persian locale brings its own, and would call March's spending Esfand's.
 *  @param {string} ym  @param {string} [locale] */
export const gregorianMonth = (ym, locale) => new Date(`${ym}-01T00:00:00Z`)
  .toLocaleString(locale, { month: 'long', timeZone: 'UTC', calendar: 'gregory' });

/**
 * Plain-language observations for the insights panel. Same strings and tones as v1's
 * buildInsights(toRows(batch), { recurring, anomalies, monthly }) for the same inputs.
 * `summary` is part of the contract's signature but is not read: kSummarize is exact to
 * the cent rather than bit-equal to v1's float sums (see insightTotals).
 * Money is formatted in options.currency; without it, in the currency last given to
 * setCurrency() of src/analyze.js, which is one setting for the whole realm.
 * @param {import('./types.js').Batch} batch
 * @param {{ summary?: import('./types.js').Summary, recurring: import('./types.js').Recurring[], anomalies: import('./types.js').Anomaly[], monthly: import('./types.js').Monthly }} given
 * @param {{ currency?: string }} [options]
 * @returns {import('./types.js').Insight[]}
 */
export function kBuildInsights(batch, { recurring, anomalies, monthly }, { currency } = {}) {
  /** @type {import('./types.js').Insight[]} */
  const insights = [];
  const money = currency ? amount => fmtMoney(amount, { currency }) : fmtMoney;
  const { income, expenses, weekend } = insightTotals(batch);
  const savingsRate = income > 0 ? (income - expenses) / income : 0;

  if (income > 0) {
    insights.push({
      tone: savingsRate >= 0.2 ? 'good' : savingsRate >= 0 ? 'neutral' : 'bad',
      text: `You kept ${(savingsRate * 100).toFixed(0)}% of your income${
        savingsRate >= 0.2 ? ' (above the common 20% guideline)'
          : savingsRate < 0 ? ' (spending exceeded income)' : ''}.`,
    });
  }

  const active = recurring.filter(r => r.active);
  if (active.length) {
    const yearly = active.reduce((a, r) => a + r.annualCost, 0);
    const text = `${active.length} active recurring charges add up to ${money(yearly)} per year.`;
    insights.push({ tone: 'neutral', text });
  }
  const raised = active.filter(r => r.priceChange > 0);
  for (const r of raised.slice(0, 2)) {
    const text = `${titleCase(r.merchant)} has gone up by ${money(r.priceChange)} since your first charge.`;
    insights.push({ tone: 'bad', text });
  }

  // Month-over-month category movers (last full month vs. average of earlier months).
  const { months, series } = monthly;
  if (months.length >= 3) {
    const lastIdx = months.length - 1;
    /** @type {{ category: string, delta: number, prior: number } | null} */
    let biggest = null;
    for (const [category, values] of Object.entries(series)) {
      // Only compare categories you spend on most months, not one-off payments.
      if (values.filter(v => v > 0).length < months.length * 0.6) continue;
      const prior = mean(values.slice(0, lastIdx));
      const delta = values[lastIdx] - prior;
      if (prior > 30 && (!biggest || Math.abs(delta) > Math.abs(biggest.delta))) {
        biggest = { category, delta, prior };
      }
    }
    if (biggest && Math.abs(biggest.delta) / biggest.prior > 0.25) {
      const up = biggest.delta > 0;
      const percent = Math.abs((biggest.delta / biggest.prior) * 100).toFixed(0);
      insights.push({
        tone: up ? 'bad' : 'good',
        text: `${biggest.category} ${up ? 'rose' : 'fell'} ${percent}% in ${gregorianMonth(months[lastIdx])} `
          + 'versus your average.',
      });
    }
  }

  if (anomalies.length) {
    const a = anomalies[0];
    const text = `Unusual: ${money(-a.amount)} at ${titleCase(a.merchant)} on ${a.date}, `
      + `about ${a.multiple}× the usual amount.`;
    insights.push({ tone: 'bad', text });
  }

  const weekendShare = -weekend / (expenses || 1);
  if (weekendShare > 0.4) {
    const weekendPercent = (weekendShare * 100).toFixed(0);
    insights.push({ tone: 'neutral', text: `${weekendPercent}% of your spending happens on weekends.` });
  }

  return insights;
}

/**
 * `monthly` without a trailing partial month, for the month-over-month insight.
 * An export that stops on the 7th would otherwise be compared with full months and report
 * "Housing fell 100%" because rent has not been charged yet. The last month counts as
 * complete when the ledger's last row falls in that month's final three days.
 * (v1 has no such guard; kBuildInsights still equals v1 for whatever `monthly` it is given.)
 * @param {import('./types.js').Batch} batch
 * @param {import('./types.js').Monthly} monthly
 * @returns {import('./types.js').Monthly}
 */
export function completeMonths(batch, monthly) {
  const { months, series } = monthly;
  if (!batch.n || !months.length) return monthly;
  const [year, month, day] = civilFromDay(batch.day[batch.n - 1]);
  if (day >= daysInMonth(year, month) - 2) return monthly;
  return {
    months: months.slice(0, -1),
    series: Object.fromEntries(Object.entries(series).map(([category, values]) => [category, values.slice(0, -1)])),
  };
}
