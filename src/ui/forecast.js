// The Forecast card: the engine's forecast (src/engine/forecast.js) as tiles, one chart and
// three sentences. The chart puts the evidence next to the claim: left of the dashed line,
// what the method would have said about each past month (band) and what was spent (dot);
// right of it, what it says now.
//
// forecastView() is pure: it turns the engine's result into everything the card prints,
// including the trace spec behind each number, so the wording is tested in Node
// (tests/forecast.test.js). forecastCard() is the only function that touches `document`.
import { h } from './dom.js';
import { plural, merchantName } from './helpers.js';
import { monthYear } from './traces.js';

const REPLAY_COLUMNS = 12;   // replayed months drawn, newest last: sixteen columns still fit a 360px phone
const LISTED_CHARGES = 10;   // regular charges a trace names before "and N more"

const ordinal = n => {
  const suffixes = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
};

/** 0.0614 → "6.1%", 0.234 → "23%". */
export const percentText = share => `${(share * 100).toFixed(share < 0.0995 ? 1 : 0)}%`;

/** The smallest "round" number that is at least `value`, so the axis ends on a figure worth printing. */
export function axisTop(value) {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map(step => step * magnitude).find(top => top >= value);
}

// ---------- trace specs: where each forecast number comes from ----------

const monthsList = months => (months.length > 2 ? `${months[0]} to ${months.at(-1)}` : months.join(' and '));

/** The regular charges, one per line, for a trace's "computed as". */
function chargeLines(charges, fmt, detail = () => '') {
  const lines = charges.slice(0, LISTED_CHARGES).map(c => `    ${merchantName(c.merchant)}: ${fmt(c.amount)}${detail(c)}`);
  if (charges.length > LISTED_CHARGES) lines.push(`    and ${charges.length - LISTED_CHARGES} more`);
  return lines;
}

const bandText = (m, fmt) => `${fmt(m.lo, 'rounded')} to ${fmt(m.hi, 'rounded')}`;

/** How often the band held in the replay, as the end of a trace's note. `cut` says where the months were cut, if they were. */
function heldText(summary, level, cut = '') {
  const share = `${Math.round(level * 100)}%`;
  if (!summary?.n) return `The band is the ${share} one; no earlier month could be replayed for it yet, so it rests on the starting assumption.`;
  return `The band is the ${share} one: replayed on ${summary.n} earlier ${plural(summary.n, 'month')}${cut}, the total landed inside it ${summary.inside} ${plural(summary.inside, 'time')}.`;
}

/** A month that has not started: regular charges + the median of the rest. */
export function aheadTrace(forecast, k, fmt) {
  const month = forecast.months[k], { basis, backtest } = forecast;
  const lines = [];
  if (basis.bills.length) {
    lines.push('regular charges, each at its latest amount', ...chargeLines(basis.bills.filter(c => c.due.includes(month.month)), fmt), `  = ${fmt(month.bills)}`);
    lines.push(`+ median of everything else in each of ${monthsList(basis.months)}`, `  = ${fmt(basis.everyday)}`);
  } else {
    lines.push(`median spending of ${monthsList(basis.months)}`, `  = ${fmt(basis.everyday)}`);
  }
  const summary = backtest.monthsAhead.find(s => s.lead === backtest.firstLead + k);
  return {
    label: `Forecast for ${monthYear(month.month)}`,
    value: month.point,
    computedAs: lines.join('\n'),
    query: { months: basis.months, sign: 'out' },
    note: `A forecast is not a sum of rows. Likely between ${bandText(month, fmt)}. ${heldText(summary, forecast.level)} `
      + `Below is the money out of the ${basis.months.length} months it was computed from.`,
  };
}

/** The month in progress: spent so far + regular charges still due + the median rest of a month. */
export function currentTrace(forecast, fmt) {
  const { currentMonth: month, basis, backtest } = forecast;
  const { day } = basis.currentMonth, { billsDue: regularDue, everydayRest } = month;
  const due = basis.bills.filter(c => c.state === 'due'), missed = basis.bills.filter(c => c.state === 'missed');
  const lines = [`spent so far, up to ${forecast.asOf} (the rows below): ${fmt(month.spentSoFar)}`];
  lines.push(`+ regular charges still due this month: ${fmt(regularDue)}`,
    ...chargeLines(due, fmt, c => `, usually by the ${ordinal(c.usualDay)}`));
  if (missed.length) {
    lines.push(`  not counted, more than three days late: ${missed.map(c => merchantName(c.merchant)).join(', ')}`);
  }
  const without = basis.bills.length ? ', regular charges left out' : '';
  lines.push(`+ median spent after the ${ordinal(day)} in each of ${monthsList(basis.months)}${without}: ${fmt(everydayRest)}`);
  return {
    label: `${monthYear(month.month)}, forecast for the whole month`,
    value: month.point,
    computedAs: lines.join('\n'),
    query: { month: month.month, sign: 'out' },
    note: `Only the first line is a sum of rows; the rest is an estimate. Likely between ${bandText(month, fmt)}. `
      + heldText(backtest.currentMonth, forecast.level, ` cut at the ${ordinal(day)}`),
  };
}

/** A replayed month: the value is what was really spent, and the rows reproduce it. */
export function replayTrace(fold, fmt) {
  return {
    label: `${monthYear(fold.month)}, spent`,
    value: fold.actual,
    computedAs: `sum(-amount) where amount < 0 and month = ${fold.month}\n`
      + `the forecast made after ${fold.madeAfter}, from the months up to then: ${fmt(fold.point)}, likely ${fmt(fold.lo)} to ${fmt(fold.hi)}\n`
      + `what was spent is ${fold.inside ? 'inside' : 'outside'} that band`,
    query: { month: fold.month, sign: 'out' },
  };
}

// ---------- the sentences under the chart ----------

/** What the replay found, as sentences. Says so when it is too short to judge by. */
export function evidenceText(forecast) {
  const { backtest, horizon } = forecast;
  const next = backtest.monthsAhead.find(s => s.lead === 1);
  const far = backtest.monthsAhead.find(s => s.lead === backtest.firstLead + horizon - 1);
  const out = [];
  const within = s => (s.medianError == null ? '' : `, and half the forecasts were off by less than ${percentText(s.medianError)}`);
  const now = backtest.currentMonth;
  if (now?.n) {
    out.push(`This month's total, replayed from the ${ordinal(now.day)} of ${now.n} earlier ${plural(now.n, 'month')}: `
      + `${now.inside} of ${now.n} landed inside the likely band${within(now)}.`);
  }
  if (next?.n) {
    const naive = next.baselineMedianError == null ? '' : ` (repeating the month before: ${percentText(next.baselineMedianError)})`;
    out.push(`One month ahead, replayed on ${next.n} earlier ${plural(next.n, 'month')}: ${next.inside} of ${next.n} `
      + `${plural(next.n, 'total')} landed inside the likely band${within(next)}${naive}.`);
  }
  if (far?.n && far.lead > 1) {
    out.push(`The furthest month, ${monthYear(forecast.months.at(-1).month)}, is ${far.lead} months past the last complete one: `
      + `replayed at that distance, ${far.inside} of ${far.n} inside.`);
  }
  if ((next?.n ?? 0) < 6) {
    out.push('That is few months to judge by: until there are more, the band leans on a starting assumption of about ±20% a month.');
  }
  return out;
}

/** The method in the page's words, with this ledger's own numbers in it. */
export function methodText(forecast, fmt) {
  const { bills: regular, everyday, months } = forecast.basis, regularTotal = forecast.months[0].bills;
  const window = `the last ${months.length} complete months`;
  const tail = 'The band is how far the same recipe missed when it was replayed on this ledger’s own past.';
  if (!regular.length) {
    return `No charge repeats steadily enough to be carried forward on its own, so a month is forecast as the median of ${window} (${fmt(everyday, 'rounded')}). ${tail}`;
  }
  const one = regular.length === 1;
  return `${regular.length} regular ${one ? 'charge' : 'charges'} (${fmt(regularTotal, 'rounded')} a month) `
    + `${one ? 'is' : 'are'} carried forward at ${one ? 'its' : 'their'} latest amount, and everything else at its median over ${window} `
    + `(${fmt(everyday, 'rounded')}). ${tail}`;
}

/** 0.8 → "8 times in 10"; 0.95 → "19 times in 20"; anything else as a percentage. */
export function likelyOdds(level) {
  for (const of of [10, 20]) {
    const times = level * of;
    if (Math.abs(times - Math.round(times)) < 1e-9) return `${Math.round(times)} times in ${of}`;
  }
  return `${Math.round(level * 100)}% of the time`;
}

// ---------- the view ----------

/**
 * Everything the card prints, from the engine's forecast.
 *   fmt(amount, style)   money as the page prints it ('exact' by default, 'rounded', 'whole')
 *   shortLabel(month)    "Oct" for the chart's axis
 * → { ok: false, reason } or
 *   { ok: true, headline, tiles: [{ label, tag, value, band, note, trace }],
 *     chart: { ticks: [{ at, text }], columns: [{ kind, month, short, letter, lo, hi, point,
 *              actual, soFar, miss, firstForecast, tip, trace }], label },
 *     evidence: [sentence], method }
 * Positions (at, lo, hi, point, actual, soFar) are percentages of the plot's height.
 */
export function forecastView(forecast, { fmt = String, shortLabel = month => month } = {}) {
  if (forecast?.status !== 'ok') {
    return { ok: false, reason: forecast?.reason ?? 'There is no forecast for this ledger.' };
  }
  const { currentMonth, months, backtest, level } = forecast;
  const estimate = amount => fmt(amount, 'rounded');
  const likely = m => `likely ${estimate(m.lo)} to ${estimate(m.hi)}`;

  const tiles = [];
  if (currentMonth) {
    tiles.push({
      label: monthYear(currentMonth.month), tag: 'in progress', value: estimate(currentMonth.point), band: likely(currentMonth),
      note: `${fmt(currentMonth.spentSoFar)} spent by the ${ordinal(forecast.basis.currentMonth.day)}`,
      trace: currentTrace(forecast, fmt),
    });
  }
  months.forEach((m, k) => {
    tiles.push({ label: monthYear(m.month), tag: '', value: estimate(m.point), band: likely(m), note: '', trace: aheadTrace(forecast, k, fmt) });
  });

  // The chart: one-month-ahead replays, then the forecast, on one scale that starts at zero.
  const replayed = backtest.folds.filter(fold => fold.lead === 1).slice(-REPLAY_COLUMNS);
  const ahead = [...(currentMonth ? [currentMonth] : []), ...months];
  const top = axisTop(Math.max(...replayed.map(f => Math.max(f.hi, f.actual)), ...ahead.map(m => m.hi)));
  const at = amount => Math.round((Math.min(amount, top) / top) * 1000) / 10;
  const column = (kind, m) => ({
    kind, month: m.month, short: shortLabel(m.month), letter: shortLabel(m.month).slice(0, 1),
    lo: at(m.lo), hi: at(m.hi), point: at(m.point), actual: null, soFar: null, miss: false, firstForecast: false,
  });
  const columns = replayed.map(fold => ({
    ...column('replay', fold), actual: at(fold.actual), miss: !fold.inside,
    tip: `${monthYear(fold.month)} · forecast ${estimate(fold.point)}, ${likely(fold)} · spent ${fmt(fold.actual)}, ${fold.inside ? 'inside' : 'outside'} the band`,
    trace: replayTrace(fold, fmt),
  }));
  tiles.forEach((tile, k) => {
    const m = ahead[k], now = m === currentMonth;
    columns.push({
      ...column(now ? 'now' : 'ahead', m), soFar: now ? at(m.spentSoFar) : null, firstForecast: k === 0,
      tip: `${tile.label} · ${now ? `${tile.note} · ` : ''}forecast ${tile.value}, ${tile.band}`,
      trace: tile.trace,
    });
  });
  const ticks = [0, top / 2, top].map(amount => ({ at: at(amount), text: fmt(amount, 'whole') }));

  return {
    ok: true,
    headline: `as of ${forecast.asOf} · “likely” means ${likelyOdds(level)}`,
    tiles,
    chart: {
      ticks, columns,
      label: `Forecast chart: ${replayed.length} replayed ${plural(replayed.length, 'month')}, then ${ahead.length} forecast ${plural(ahead.length, 'month')}`,
    },
    evidence: evidenceText(forecast),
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
  li.append(h('span', 'fc-x', h('span', 'fc-x-short', col.short), h('span', 'fc-x-letter', col.letter)));
  return li;
}

const legendItem = (cls, text) => h('span', 'fc-key', h('i', `fc-swatch ${cls}`), text);

/**
 * forecastCard(view, { traceButton }) → { node, marks }
 *   traceButton(text, label, spec)   the page's number-that-opens-a-trace (src/app.js)
 * `marks` are the chart's columns, in order: the page makes them one tab stop with arrow
 * keys, like every other chart, and opens view.chart.columns[i].trace for marks[i].
 */
export function forecastCard(view, { traceButton }) {
  if (!view.ok) {
    return { node: h('div', 'fc', h('p', 'fc-none', h('strong', '', 'No forecast yet. '), view.reason)), marks: [] };
  }
  const tiles = h('ul', 'fc-tiles', ...view.tiles.map(tile => h('li', 'fc-tile',
    h('div', 'fc-tile-label', tile.label, tile.tag && ' ', tile.tag && h('span', 'badge', tile.tag)),
    h('div', 'fc-tile-value', traceButton(tile.value, `Forecast for ${tile.label}`, () => tile.trace)),
    h('div', 'fc-tile-band', tile.band),
    tile.note && h('div', 'fc-tile-note', tile.note))));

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
    legendItem('is-band', 'the likely band'),
    legendItem('is-point', 'the forecast'),
    legendItem('is-actual', 'what was spent'),
    view.chart.columns.some(col => col.miss) && legendItem('is-miss', 'spent outside the band'),
    view.chart.columns.some(col => col.soFar != null) && legendItem('is-sofar', 'spent so far'),
    h('span', 'fc-key', 'left of the dashed line: the method replayed on past months'));

  const evidence = h('ul', 'fc-evidence', ...view.evidence.map(sentence => h('li', '', sentence)));
  const node = h('div', 'fc', tiles, chart, legend, evidence, h('p', 'fc-method', view.method));
  return { node, marks };
}
