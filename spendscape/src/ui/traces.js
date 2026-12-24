// What each number on the dashboard says when it is opened: one trace spec per kind of
// trigger, plus where the arrow keys go inside a chart. A spec is
//   { label, value, computedAs, query, note? }
// `query` is what the engine's row query takes; `computedAs` is the same question written
// out for the reader; `value` is the figure on screen, which the trace sheet checks against
// the rows the query returns. Pure (no DOM), so every wording is tested in tests/ui.test.js.

import { merchantName, descriptionText, longMonth } from './helpers.js';

/** A value as a quoted literal inside "computed as" text: O'Hare → 'O''Hare'. */
export const sqlText = value => `'${String(value).replaceAll("'", "''")}'`;

/** '2026-03' → "March 2026". */
export const monthYear = (ym, locale) => `${longMonth(ym, locale)} ${ym.slice(0, 4)}`;

/** The accessible name of a number that opens a trace. */
export const triggerLabel = (label, text) => `${label}: ${text}. Show the rows behind this number.`;

// ---------- KPI cards ----------

const NET_NOTE = 'Net saved is a formula, income − spending, which comes to the signed sum of every row. '
  + 'The savings rate is net ÷ income: a ratio of two sums, with no rows of its own.';

/**
 * The four cards at the top. Income, Spending and Net saved are sums of rows, so each
 * carries a trace. The recurring total is a formula over detected subscriptions (charge ×
 * times per year) with no rows of its own, so it has none.
 * The figures are printed with their cents (fmtMoney(n)), so income − spending = net saved
 * holds for the three numbers as displayed; the per-month averages under them are rounded.
 */
export function kpiCards(summary, recurring, fmtMoney) {
  const s = summary;
  const active = recurring.filter(r => r.active);
  const recurringPerYear = active.reduce((sum, r) => sum + r.annualCost, 0);
  return [
    {
      label: 'Income',
      value: fmtMoney(s.income),
      sub: `${fmtMoney(s.income / s.months, 'rounded')} / month`,
      trace: { label: 'Income', value: s.income, computedAs: 'sum(amount) where amount > 0', query: { sign: 'in' } },
    },
    {
      label: 'Spending',
      value: fmtMoney(s.expenses),
      sub: `${fmtMoney(s.avgMonthlySpend, 'rounded')} / month`,
      trace: {
        label: 'Spending', value: s.expenses, computedAs: 'sum(-amount) where amount < 0', query: { sign: 'out' },
      },
    },
    {
      label: 'Net saved',
      value: fmtMoney(s.net),
      tone: s.net >= 0 ? 'good' : 'bad',
      // Of no income there is no share: 0% would say that all of it was spent.
      sub: s.income > 0 ? `${(s.savingsRate * 100).toFixed(1)}% savings rate` : 'no income to save from',
      trace: { label: 'Net saved', value: s.net, computedAs: 'sum(amount)', query: {}, note: NET_NOTE },
    },
    { label: 'Recurring', value: fmtMoney(recurringPerYear), sub: `${active.length} active · per year` },
  ];
}

// ---------- one spec per kind of trigger ----------

/** A month of the ridge chart. The value is the footer's own; the sheet re-reads the rows and compares. */
export function monthTrace(month, footer) {
  return {
    label: `Spending in ${monthYear(month)}`,
    value: footer.spend,
    computedAs: `sum(-amount) where amount < 0 and month = ${month}`,
    query: { month, sign: 'out' },
  };
}

/** One segment of the stacked bars: one category in one month. */
export function segmentTrace(category, month, monthly) {
  return {
    label: `${category} in ${monthYear(month)}`,
    value: monthly.series[category][monthly.months.indexOf(month)],
    computedAs: `sum(-amount) where amount < 0 and category = ${sqlText(category)} and month = ${month}`,
    query: { category, month, sign: 'out' },
  };
}

/** One slice of the donut: one category over the whole period. */
export function categoryTrace(category, total) {
  return {
    label: `${category} · all months`,
    value: total,
    computedAs: `sum(-amount) where amount < 0 and category = ${sqlText(category)}`,
    query: { category, sign: 'out' },
  };
}

/** One line of the top merchants list. */
export function merchantTrace(merchant) {
  return {
    label: merchantName(merchant.merchant),
    value: merchant.total,
    computedAs: `sum(-amount) where amount < 0 and merchant = ${sqlText(merchant.merchant)}`,
    query: { merchant: merchant.merchant, sign: 'out' },
  };
}

/** One cell of the calendar: one day. A day nobody spent on is a sum of no rows, 0. */
export function dayTrace(date, daily) {
  return {
    label: `Spending on ${date}`,
    value: daily[date] ?? 0,
    computedAs: `sum(-amount) where amount < 0 and date = ${date}`,
    query: { date, sign: 'out' },
  };
}

/**
 * How well the charges fit their cadence, as a score. The detector's `confidence` is the share of
 * gaps on schedule × (1 − how much the amount varies) × (charges ÷ 6, at most 1): it reaches 1 for
 * a rent paid on time for half a year, and it is not a probability, so it is not said as one.
 */
export const regularityText = r => `regularity ${Math.round(r.confidence * 100)}/100`;

/** When a recurring charge is expected next. `today` is the ledger's last day: a date before it has passed without a charge. */
export const nextText = (r, today) => (!r.active ? '—' : r.nextDate < today ? `${r.nextDate}, late` : r.nextDate);

/**
 * A recurring charge. The figure on screen is the latest charge, not a sum, so the trace
 * carries a note; the rows are the charges the cadence was detected from.
 */
export function recurringTrace(r) {
  const perYear = Math.round(r.annualCost / r.amount);
  const charges = r.ids.length;
  return {
    label: `${merchantName(r.merchant)} · ${r.cadence}`,
    value: r.amount,
    computedAs: `latest of the ${charges} charges where merchant = ${sqlText(r.merchant)} and amount < 0`,
    query: { ids: r.ids },
    note: `These ${charges} charges are the evidence for "${r.cadence}". `
      + `The charge shown is the most recent one, not their sum; per year is that charge × ${perYear}. `
      + `Its ${regularityText(r)} is a score, not a probability: the share of the gaps that fit "${r.cadence}", `
      + 'lowered when the amount varies and while there are fewer than six charges.',
  };
}

/** An unusual charge: a single row, with the baseline it was measured against as the note. */
export function anomalyTrace(a, fmtMoney) {
  return {
    label: `Unusual charge · ${a.merchant ? merchantName(a.merchant) : descriptionText(a.description)}`,
    value: -a.amount,
    computedAs: `-amount where id = ${a.id}`,
    query: { ids: [a.id] },
    note: 'Baseline: the median charge at this merchant when it has five or more '
      + `(otherwise the median for ${a.category}) is ${fmtMoney(a.typical)}. `
      + `This one is ${a.multiple}× that, with a robust z-score (median / MAD) of ${a.score}.`,
  };
}

/** One row whose category was learned. `why` is what the engine's explain() says about it. */
export function learnedTrace({ row, withoutLearning, score, threshold }) {
  return {
    label: descriptionText(row.description),
    value: row.amount,
    computedAs: `amount where id = ${row.id}\n`
      + `category = ${sqlText(row.category)}, learned (score ${score.toFixed(2)}, used from ${threshold.toFixed(2)})\n`
      + `without learning = ${sqlText(withoutLearning)}`,
    query: { ids: [row.id] },
  };
}

// ---------- arrow keys inside a chart ----------
// Each takes the index of the focused mark and the key, and returns the index to move to
// (null, or an index that does not exist, means "stay").

/** A row of marks: right/down is the next one, left/up the previous. */
export const linearMove = (i, key) => i + (key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1);

/** The calendar is drawn in columns of weeks: left/right move a week, up/down a day. */
export const calendarMove = (i, key) => i + { ArrowRight: 7, ArrowLeft: -7, ArrowDown: 1, ArrowUp: -1 }[key];

/**
 * The stacked bars. `marks` are the segments in drawing order ({ cat, month }, month by
 * month, each stack bottom to top), so up/down walk the stack. Left/right go to the same
 * category in the neighbouring month, or to that month's first segment when the category
 * has nothing there.
 */
export function stackMove(marks, months, i, key) {
  if (key === 'ArrowUp') return i + 1;
  if (key === 'ArrowDown') return i - 1;
  const { cat, month } = marks[i];
  const target = months[months.indexOf(month) + (key === 'ArrowRight' ? 1 : -1)];
  if (!target) return null;
  const same = marks.findIndex(m => m.month === target && m.cat === cat);
  return same >= 0 ? same : marks.findIndex(m => m.month === target);
}
