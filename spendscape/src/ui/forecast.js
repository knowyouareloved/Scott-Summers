// The Forecast card: the engine's forecast (src/engine/forecast.js), answer first. One tile
// per month, each with its likely range and what its number is made of (bills + everything
// else), and under them the verdict: how the same method did on this ledger's earlier months.
// When it did badly, the card says so above everything else. The chart, the rest of the
// evidence and the method are behind one disclosure, open on a wide screen and closed on a
// phone. The chart puts the evidence next to the claim: left of the dashed line, what the page
// would have said about each past month (the range, drawn as a band) and what was spent (a
// dot); right of it, what it says now.
//
// forecastView() is pure: it turns the engine's result into everything the card prints,
// including the trace spec behind each number, so the wording is tested in Node
// (tests/forecast.test.js). forecastCard() is the only function that touches `document`.
import { h, chevron } from './dom.js';
import { plural, ordinal, merchantName } from './helpers.js';
import { monthYear } from './traces.js';
import { shortDayName } from './statement-day.js';

const REPLAY_COLUMNS = 12;   // replayed months drawn, newest last: sixteen columns still fit a 360px phone
const LISTED_CHARGES = 10;   // bills a trace names before "and N more"
const FEW_CHECKS = 6;        // fewer replayed months than this, and the card says the range is mostly assumption

/** 0.0614 → "6.1%", 0.234 → "23%". */
export const percentText = share => `${(share * 100).toFixed(share < 0.0995 ? 1 : 0)}%`;

/** The smallest "round" number that is at least `value`, so the axis ends on a figure worth printing. */
export function axisTop(value) {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map(step => step * magnitude).find(top => top >= value);
}

// ---------- trace specs: where each forecast number comes from ----------

const monthNumber = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

/** "2026-01 to 2026-06"; with a month missing in between, "2026-01 to 2026-03 and 2026-05 to 2026-07". */
export function monthsList(months) {
  /** @type {string[][]} */
  const runs = [];
  for (const month of months) {
    const run = runs.at(-1);
    if (run && monthNumber(month) === monthNumber(/** @type {string} */ (run.at(-1))) + 1) run.push(month); else runs.push([month]);
  }
  const parts = runs.flatMap(run => (run.length > 2 ? `${run[0]} to ${run.at(-1)}` : run));
  return parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** The sum of amounts, to the cent. */
export const sumOf = amounts => amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;

/**
 * Bills, one per line, for a trace's "computed as".
 * @template {{ merchant: string, amount: number }} Charge
 * @param {Charge[]} charges
 * @param {(amount: number, style?: string) => string} fmt
 * @param {(charge: Charge) => string} [detail]
 */
function chargeLines(charges, fmt, detail = () => '') {
  const lines = charges.slice(0, LISTED_CHARGES).map(c => `    ${merchantName(c.merchant)}: ${fmt(c.amount)}${detail(c)}`);
  const rest = charges.slice(LISTED_CHARGES);
  if (rest.length) lines.push(`    and ${rest.length} more: ${fmt(sumOf(rest.map(c => c.amount)))}`);
  return lines;
}

const rangeText = (m, fmt) => `${fmt(m.lo, 'whole')} and ${fmt(m.hi, 'whole')}`;
/** ", quarterly": nothing for a monthly bill, nor for one whose own name says it ("Movistar Plus Quarterly"). */
const cadenceNote = c => (c.cadence === 'monthly' || new RegExp(`\\b${c.cadence}\\b`).test(c.merchant) ? '' : `, ${c.cadence}`);
/** A bill whose price has changed since the last complete month: the forecast does not use the new one yet. */
const priceNote = (c, fmt) => (c.since && c.since.amount !== c.amount
  ? `; since then ${fmt(c.since.amount)}, in ${c.since.month}` : '');
/** The bills that did not come when they were due, as the line that says they are not counted. */
const stoppedLine = stopped => `  not counted, because they did not come when they were due: ${stopped.map(c => (
  `${merchantName(c.merchant)} (last in ${c.lastCharged}${c.since ? `, then again in ${c.since.month}` : ''})`)).join(', ')}`;

/** How often the range held in the replay, as the end of a trace's note. `cut` says where the months were cut, if they were. */
function heldText(summary, level, cut = '') {
  const meant = `The range is meant to hold ${Math.round(level * 100)}% of the time`;
  if (!summary?.n) return `${meant}; no earlier month could be replayed for it yet, so it rests on the starting assumption.`;
  return `${meant}: replayed on ${summary.n} earlier ${plural(summary.n, 'month')}${cut}, it held ${summary.inside} ${plural(summary.inside, 'time')}.`;
}

/**
 * A month that has not started: the bills due in it + the median of everything else.
 * @param {import('../engine/types.js').ForecastResult} forecast
 * @param {number} k
 * @param {(amount: number, style?: string) => string} fmt
 */
export function aheadTrace(forecast, k, fmt) {
  const month = forecast.months[k], { basis, backtest } = forecast;
  const due = basis.bills.filter(c => c.due.includes(month.month));
  const lines = [];
  if (basis.bills.length || basis.stopped.length) {
    lines.push(`bills due in ${monthYear(month.month)}, each at its latest amount in a complete month`, ...chargeLines(due, fmt, c => cadenceNote(c) + priceNote(c, fmt)), `  = ${fmt(month.bills)}`);
    if (basis.stopped.length) lines.push(stoppedLine(basis.stopped));
    lines.push(`+ median of everything else in each of ${monthsList(basis.months)}`, `  = ${fmt(month.everyday)}`);
  } else {
    lines.push(`median spending of ${monthsList(basis.months)}`, `  = ${fmt(month.everyday)}`);
  }
  const summary = backtest.monthsAhead.find(s => s.lead === backtest.firstLead + k);
  return {
    label: `Forecast for ${monthYear(month.month)}`,
    value: month.point,
    computedAs: lines.join('\n'),
    query: { months: basis.months, sign: 'out' },
    note: `A forecast is not a sum of rows. Likely between ${rangeText(month, fmt)}. ${heldText(summary, forecast.level)} `
      + `Below is the money out of the ${basis.months.length} months it was computed from.`,
  };
}

/**
 * The month in progress: spent so far + bills still due + the median rest of a month.
 * @param {import('../engine/types.js').ForecastResult} forecast
 * @param {(amount: number, style?: string) => string} fmt
 */
function currentTrace(forecast, fmt) {
  const { currentMonth: month, basis, backtest } = forecast;
  const { day } = basis.currentMonth;
  const due = basis.bills.filter(c => c.state === 'due'), missed = basis.bills.filter(c => c.state === 'missed');
  const lines = [`spent so far, up to ${forecast.asOf} (the rows below): ${fmt(month.spentSoFar)}`];
  lines.push(`+ bills still due this month: ${fmt(month.billsDue)}`,
    ...chargeLines(due, fmt, c => `, usually by the ${ordinal(c.usualDay)}${cadenceNote(c)}`));
  if (missed.length) {
    lines.push(`  not counted, more than three days late: ${missed.map(c => merchantName(c.merchant)).join(', ')}`);
  }
  if (basis.stopped.length) lines.push(stoppedLine(basis.stopped));
  const without = basis.bills.length || basis.stopped.length ? ', bills left out' : '';
  lines.push(`+ median spent after the ${ordinal(day)} in each of ${monthsList(basis.months)}${without}: ${fmt(month.everydayRest)}`);
  return {
    label: `${monthYear(month.month)}, forecast for the whole month`,
    value: month.point,
    computedAs: lines.join('\n'),
    query: { month: month.month, sign: 'out' },
    note: `Only the first line is a sum of rows; the rest is an estimate. Likely between ${rangeText(month, fmt)}: what is spent already is `
      + `certain, so the range is only about what is still to come. ${heldText(backtest.currentMonth, forecast.level, ' as they stood on the same day')}`,
  };
}

/**
 * A replayed month: the value is what was really spent, and the rows reproduce it. The fold
 * is a month forecast from the end of an earlier one (`madeAfter`) or, for the replay of a
 * month in progress, from its own `day` with what was spent by then: the day of the month the
 * statement was made on (`dayKnown`), or that of the last row by then.
 */
export function replayTrace(fold, fmt, dayKnown = false) {
  const made = fold.madeAfter
    ? `the forecast made after ${fold.madeAfter}, from the months up to then`
    : `the forecast made on the ${ordinal(fold.day)}${dayKnown ? '' : ', the day of the last row by then'}, with ${fmt(fold.spentSoFar)} spent`;
  return {
    label: `${monthYear(fold.month)}, spent`,
    value: fold.actual,
    computedAs: `sum(-amount) where amount < 0 and month = ${fold.month}\n`
      + `${made}: ${fmt(fold.point)}, likely ${fmt(fold.lo)} to ${fmt(fold.hi)}\n`
      + `what was spent is ${fold.inside ? 'inside' : 'outside'} that range`,
    query: { month: fold.month, sign: 'out' },
  };
}

// ---------- the sentences ----------

/** 0.8 → "8 times in 10"; 0.95 → "19 times in 20"; anything else as a percentage. */
export function likelyOdds(level) {
  for (const of of [10, 20]) {
    const times = level * of;
    if (Math.abs(times - Math.round(times)) < 1e-9 && times >= 1 && times < of) return `${Math.round(times)} times in ${of}`;
  }
  // A level that rounds to 0% or 100% is printed with the digits that tell it from them.
  const share = level < 0.0995 || level > 0.9995 ? `${+(level * 100).toPrecision(6)}%` : percentText(level);
  return `${share} of the time`;
}
/** The same as a target for a count: "8 in 10". */
const aimText = level => likelyOdds(level).replace(' times in ', ' in ').replace(' of the time', '');

/** "9 of 11 landed inside the likely range (aim: 8 in 10), and the forecast missed by €142 on average". */
function verdictText(summary, level, fmt, baseline = '') {
  const miss = summary.meanMiss == null ? '' : `, and the forecast missed by ${fmt(summary.meanMiss, 'whole')} on average${baseline}`;
  return `${summary.inside} of ${summary.n} landed inside the likely range (aim: ${aimText(level)})${miss}`;
}

/**
 * What the replay found, as sentences in money.
 *   verdict   about the first forecast shown, and whether there were enough months to judge by
 *   more      about the forecasts after it
 * @param {import('../engine/types.js').ForecastResult} forecast
 * @param {(amount: number, style?: string) => string} [fmt]
 * @returns {{ verdict: string[], more: string[] }}
 */
export function evidenceText(forecast, fmt = String) {
  const { backtest, horizon, level } = forecast;
  const now = backtest.currentMonth;
  const next = backtest.monthsAhead.find(s => s.lead === 1);
  const far = backtest.monthsAhead.find(s => s.lead === backtest.firstLead + horizon - 1);
  const sentences = [];
  if (now?.n) {
    sentences.push(`This month's total, replayed from the same day of ${now.n} earlier ${plural(now.n, 'month')}: ${verdictText(now, level, fmt)}.`);
  }
  if (next?.n) {
    const naive = next.baselineMeanMiss == null ? '' : `; repeating the month before would have missed by ${fmt(next.baselineMeanMiss, 'whole')}`;
    sentences.push(`One month ahead, replayed on ${next.n} earlier ${plural(next.n, 'month')}: ${verdictText(next, level, fmt, naive)}.`);
  }
  if (far?.n && far.lead > 1) {
    sentences.push(`The furthest month, ${monthYear(forecast.months.at(-1).month)}, is ${far.lead} months past the last complete one: `
      + `replayed at that distance, ${far.inside} of ${far.n} landed inside.`);
  }
  const few = backtest.verdict.n < FEW_CHECKS
    && 'That is few months to judge by: until there are more, the range leans on a starting assumption of about ±20% of a month.';
  const [first, ...more] = sentences;
  return { verdict: [first, few].filter(Boolean), more };
}

/**
 * The sentence the card puts above everything else when the replay shows the ranges failing
 * (backtest.verdict.holds === false), or '' when they hold or cannot be judged yet.
 * @param {import('../engine/types.js').ForecastResult} forecast
 */
export function warningText(forecast) {
  const { verdict } = forecast.backtest, { level } = forecast;
  if (verdict.holds !== false) return '';
  const expected = Math.round(verdict.n * level);
  const what = verdict.about === 'currentMonth' ? 'forecasts of a month in progress' : 'forecasts';
  return `The likely ranges have not held on this ledger: of ${verdict.n} replayed ${what}, ${verdict.inside} landed inside, `
    + `where about ${expected} should have. Spending here changes more than its past explains, so read the ranges below as too narrow.`;
}

/**
 * The method in the page's words, with this ledger's own numbers in it.
 * @param {import('../engine/types.js').ForecastResult} forecast
 * @param {(amount: number, style?: string) => string} fmt
 */
export function methodText(forecast, fmt) {
  const { bills, everyday, months } = forecast.basis;
  const window = `the last ${months.length} complete months`;
  const tail = 'The ranges come from how far the same method missed when it was replayed on this ledger’s own past.';
  if (!bills.length) {
    return `No charge repeats steadily enough to count as a bill, so a month is forecast as the median of ${window} (${fmt(everyday, 'whole')}). ${tail}`;
  }
  const monthly = bills.filter(c => c.cadence === 'monthly');
  const others = bills.filter(c => c.cadence !== 'monthly');
  const cadences = [...new Set(others.map(c => c.cadence))].join(' or ');
  const total = sumOf(monthly.map(c => c.amount));
  const counted = [
    monthly.length && `${monthly.length} monthly ${plural(monthly.length, 'bill')} (${fmt(total, 'whole')} a month)`,
    others.length > 0 && `${others.length} ${cadences} ${plural(others.length, 'bill')}`,
  ].filter(Boolean).join(' and ');
  const one = bills.length === 1;
  return `${counted} ${one ? 'is' : 'are'} added in the months ${one ? 'it falls' : 'they fall'} due, at ${one ? 'its' : 'their'} latest amount in a complete month, `
    + `and everything else at its median over ${window} (${fmt(everyday, 'whole')}). ${tail}`;
}

// ---------- the view ----------

/**
 * " · without Rent Landlord, which is late": a bill that is overdue is left out of the month in
 * progress, and a month forecast without its rent has to say so where the figure stands.
 */
function lateText(bills) {
  const late = bills.filter(bill => bill.state === 'missed').map(bill => merchantName(bill.merchant));   // largest first
  if (!late.length) return '';
  const names = late.length < 3 ? late.join(' and ') : `${late[0]} and ${late.length - 1} other bills`;
  return ` · without ${names}, ${late.length === 1 ? 'which is' : 'which are'} late`;
}

/**
 * The two parts of a forecast, [bills, everything else], as whole numbers that add up to the
 * whole total with what is spent already: 1,090.40 + 425.40 is 1,515.80, and "1,090 + 425" under
 * "1,516" would not. The estimate takes the difference, about one unit; the trace has the cents.
 */
function wholeParts(total, bills, spent = 0) {
  const toCome = Math.max(0, Math.round(Math.round(total) - spent));
  const due = Math.min(Math.round(bills), toCome);
  return [due, toCome - due];
}

/** "€1,090 bills (with Movistar, quarterly) + €425 everything else": what a later month's forecast is made of. */
function partsText(month, basis, parts) {
  if (!basis.bills.length) return '';
  const [bills, everyday] = parts;
  const extra = basis.bills.filter(c => c.cadence !== 'monthly' && c.due.includes(month.month))
    .map(c => merchantName(c.merchant) + cadenceNote(c));
  return `${bills} bills${extra.length ? ` (with ${extra.join('; ')})` : ''} + ${everyday} everything else`;
}

/**
 * Everything the card prints, from the engine's forecast.
 *   fmt(amount, style)   money as the page prints it ('exact' by default, 'whole' for an estimate)
 *   shortLabel(month)    "Oct" for the chart's axis
 * → { ok: false, reason } or
 *   { ok: true, headline, warning, tiles: [{ label, tag, value, band, note, parts, trace }],
 *     chart: { ticks: [{ at, text }], columns: [{ kind, month, short, letter, lo, hi, point,
 *              actual, soFar, miss, firstForecast, tip, trace }], label },
 *     verdict: [sentence], evidence: [sentence], method }
 * Positions (at, lo, hi, point, actual, soFar) are percentages of the plot's height.
 * @param {import('../engine/types.js').ForecastResult} forecast
 * @param {{ fmt?: (amount: number, style?: string) => string, shortLabel?: (month: string) => string }} [options]
 */
export function forecastView(forecast, { fmt: money = String, shortLabel = month => month } = {}) {
  if (forecast?.status !== 'ok') {
    return { ok: false, reason: forecast?.reason ?? 'There is no forecast for this ledger.' };
  }
  const { currentMonth, months, backtest, basis, level } = forecast;
  const ahead = [...(currentMonth ? [currentMonth] : []), ...months];
  // Cents would claim a precision an estimate does not have; but where a month comes to less than
  // ten, "€0, likely €0 to €1" would say nothing.
  const small = Math.max(...ahead.map(m => m.point)) < 10;
  const fmt = (amount, style) => money(amount, small && style === 'whole' ? 'exact' : style);
  const estimate = amount => fmt(amount, 'whole');
  /** The parts of one month, as printed. */
  const partsOf = (point, bills, everyday, spent = 0) => (small ? [bills, everyday] : wholeParts(point, bills, spent)).map(estimate);
  const likely = m => `likely ${estimate(m.lo)} to ${estimate(m.hi)}`;

  const tiles = [];
  if (currentMonth) {
    const [bills, everyday] = partsOf(currentMonth.point, currentMonth.billsDue, currentMonth.everydayRest, currentMonth.spentSoFar);
    const due = currentMonth.billsDue ? `${bills} bills still due + ` : '';
    tiles.push({
      label: monthYear(currentMonth.month), tag: 'in progress', value: estimate(currentMonth.point), band: likely(currentMonth),
      note: `${fmt(currentMonth.spentSoFar)} spent by the ${ordinal(basis.currentMonth.day)}${lateText(basis.bills)}`,
      parts: `+ ${due}${everyday} everything else`,
      trace: currentTrace(forecast, fmt),
    });
  }
  months.forEach((m, k) => {
    tiles.push({
      label: monthYear(m.month), tag: '', value: estimate(m.point), band: likely(m), note: '', parts: partsText(m, basis, partsOf(m.point, m.bills, m.everyday)),
      trace: aheadTrace(forecast, k, fmt),
    });
  });

  // The chart: the replay of the first forecast shown (a month in progress as it stood on the
  // same day of earlier months, otherwise one month ahead), then the forecast, on one scale
  // that starts at zero.
  const replayed = (currentMonth ? backtest.currentMonth.folds : backtest.folds.filter(fold => fold.lead === 1)).slice(-REPLAY_COLUMNS);
  const top = axisTop(Math.max(...replayed.map(f => Math.max(f.hi, f.actual)), ...ahead.map(m => m.hi)));
  const at = amount => Math.round((Math.min(amount, top) / top) * 1000) / 10;
  const column = (kind, m) => ({
    kind, month: m.month, short: shortLabel(m.month), letter: shortLabel(m.month).slice(0, 1),
    lo: at(m.lo), hi: at(m.hi), point: at(m.point), actual: null, soFar: null, miss: false, firstForecast: false,
  });
  const columns = replayed.map(fold => ({
    ...column('replay', fold), actual: at(fold.actual), miss: !fold.inside,
    tip: `${monthYear(fold.month)} · ${fold.madeAfter ? '' : `on the ${ordinal(fold.day)}: `}forecast ${estimate(fold.point)}, ${likely(fold)} · `
      + `spent ${fmt(fold.actual)}, ${fold.inside ? 'inside' : 'outside'} the range`,
    trace: replayTrace(fold, fmt, forecast.dayKnown),
  }));
  tiles.forEach((tile, k) => {
    const m = ahead[k], now = m === currentMonth;
    columns.push({
      ...column(now ? 'now' : 'ahead', m), soFar: now ? at(m.spentSoFar) : null, firstForecast: k === 0,
      tip: `${tile.label} · ${now ? `${tile.note} · ` : ''}forecast ${tile.value}, ${tile.band}`,
      trace: tile.trace,
    });
  });
  const ticks = [0, top / 2, top].map(amount => ({ at: at(amount), text: fmt(amount, 'tick') }));
  const replayOf = currentMonth ? 'as they stood on the same day' : 'one month ahead';

  const { verdict, more } = evidenceText(forecast, fmt);

  return {
    ok: true,
    headline: `as of ${shortDayName(forecast.asOf)} · “likely” means ${likelyOdds(level)}`,
    warning: warningText(forecast),
    tiles,
    chart: {
      ticks, columns,
      label: `Forecast chart: ${replayed.length} past ${plural(replayed.length, 'month')} replayed ${replayOf}, then ${ahead.length} forecast ${plural(ahead.length, 'month')}`,
      legend: currentMonth ? 'left of the dashed line: earlier months as the page would have shown them on the same day'
        : 'left of the dashed line: the method replayed on past months',
    },
    verdict, evidence: more,
    method: methodText(forecast, fmt),
  };
}

// ---------- DOM ----------

const percent = value => `${value}%`;

function chartColumn(col, index) {
  // A plain element, not a list item: the page gives each column the button role, and a list
  // may only hold list items.
  const li = h('div', `fc-col is-${col.kind}${col.miss ? ' is-miss' : ''}${col.firstForecast ? ' is-first' : ''}`);
  li.dataset.index = index;
  li.dataset.tip = col.tip;
  const band = h('span', 'fc-band');
  band.style.bottom = percent(col.lo);
  band.style.height = percent(Math.max(0, col.hi - col.lo));
  li.append(band);
  if (col.soFar != null) {
    const soFar = h('span', 'fc-sofar');
    soFar.style.height = percent(col.soFar);
    li.append(soFar);
  }
  const point = h('span', 'fc-point');
  point.style.bottom = percent(col.point);
  li.append(point);
  if (col.actual != null) {
    const actual = h('span', 'fc-actual');
    actual.style.bottom = percent(col.actual);
    li.append(actual);
  }
  // One of the two is shown: the month's short name, or on a phone its first letter. The
  // letter is a tick, not a label (three months begin with J), and is kept out of the name.
  const letter = h('span', 'fc-x-letter', col.letter);
  letter.setAttribute('aria-hidden', 'true');
  li.append(h('span', 'fc-x', h('span', 'fc-x-short', col.short), letter));
  return li;
}

// Whether the evidence is unfolded. Until the user says, the screen decides: on a phone the
// chart and its sentences are two screens long and would push the rest of the page away.
let evidenceOpen = null;
const PHONE = '(max-width: 720px)';

const legendItem = (cls, text) => h('span', 'fc-key', h('i', `fc-swatch ${cls}`), text);

/**
 * forecastCard(view, { traceButton, day }) → { node, marks }
 *   traceButton(text, label, spec)   the page's number-that-opens-a-trace (src/app.js)
 *   day                              the line that says which day it is counted from (statement-day.js), or null
 * `marks` are the chart's columns, in order: the page makes them one tab stop with arrow
 * keys, like every other chart, and opens view.chart.columns[i].trace for marks[i].
 */
export function forecastCard(view, { traceButton, day = null }) {
  if (!view.ok) {
    return { node: h('div', 'fc', h('p', 'fc-none', h('strong', '', 'No forecast yet. '), view.reason), day), marks: [] };
  }
  const tiles = h('ul', 'fc-tiles', ...view.tiles.map(tile => h('li', 'fc-tile',
    h('div', 'fc-tile-label', tile.label, tile.tag && ' ', tile.tag && h('span', 'badge', tile.tag)),
    h('div', 'fc-tile-value', traceButton(tile.value, `Forecast for ${tile.label}`, () => tile.trace)),
    h('div', 'fc-tile-band', tile.band),
    tile.note && h('div', 'fc-tile-note', tile.note),
    tile.parts && h('div', 'fc-tile-parts', tile.parts))));

  const axis = h('div', 'fc-axis');
  axis.setAttribute('aria-hidden', 'true');
  const plot = h('div', 'fc-plot');
  for (const tick of view.chart.ticks) {
    const label = h('span', 'fc-tick', tick.text);
    label.style.bottom = percent(tick.at);
    axis.append(label);
    const line = h('span', 'fc-gridline');
    line.style.bottom = percent(tick.at);
    plot.append(line);
  }
  // The tick labels are positioned, so they give the axis no width: an invisible copy of the
  // longest one does, whatever the currency and the size of the amounts.
  const longest = view.chart.ticks.reduce((text, tick) => (tick.text.length > text.length ? tick.text : text), '');
  axis.append(h('span', 'fc-tick-sizer', longest));
  const marks = view.chart.columns.map(chartColumn);
  const columns = h('div', 'fc-cols', ...marks);
  plot.append(columns);
  const chart = h('div', 'fc-chart', axis, plot);
  chart.setAttribute('aria-label', view.chart.label);

  const legend = h('p', 'fc-legend',
    legendItem('is-band', 'the likely range'),
    legendItem('is-point', 'the forecast'),
    legendItem('is-actual', 'what was spent'),
    view.chart.columns.some(col => col.miss) && legendItem('is-miss', 'spent outside the range'),
    view.chart.columns.some(col => col.soFar != null) && legendItem('is-sofar', 'spent so far'),
    h('span', 'fc-key', view.chart.legend));

  const summary = h('summary', 'fc-summary', 'Its record on earlier months, and the method', chevron());
  const details = h('details', 'fc-details', summary, chart, legend,
    view.evidence.length > 0 && h('ul', 'fc-evidence', ...view.evidence.map(sentence => h('li', '', sentence))),
    h('p', 'fc-method', view.method));
  details.open = evidenceOpen ?? !matchMedia(PHONE).matches;
  // The click comes before the change, from the keyboard too; "toggle" would also fire for the line above.
  summary.addEventListener('click', () => { evidenceOpen = !details.open; });

  // Not colour alone: the warning starts with a word and a sign, and is a note for a screen reader.
  const warning = view.warning && h('p', 'fc-warning', h('strong', '', '⚠ Not holding. '), view.warning);
  if (warning) warning.setAttribute('role', 'note');
  const verdict = h('div', 'fc-verdict', ...view.verdict.map(sentence => h('p', '', sentence)));
  const node = h('div', 'fc', warning || null, tiles, day, verdict, details);
  return { node, marks };
}
