// The Plan ahead card: the months to come as a fan of simulated futures (src/engine/plan.js), and the
// two questions people have about them. "How likely is it that I spend at most X?" is answered in
// words first, with the likely range under it; "what if this bill stops, or costs more?" by a second
// fan from the same futures and by the difference. Under both stands the record: how such plans would have
// done on this ledger's own earlier months. The method, every month's figures and what was tested are
// one tap away, and every figure opens the rows it was drawn from.
//
// The functions down to planView() are pure and tested in Node (tests/plan-ui.test.js). planCard() draws, once per
// plan: a typed amount or another period changes texts and shapes in place, so that nobody loses the
// field they are typing in. Nothing here is advice, and no colour says that spending is good or bad.
import { h, chevron } from './dom.js';
import { plural, merchantName, countText } from './helpers.js';
import { monthYear } from './traces.js';
import { dayName } from './statement-day.js';
import { axisTop, monthsList, sumOf } from './forecast.js';

const LISTED_BILLS = 12;     // bills a trace names before "and N more"
const FEW_CHECKS = 6;        // fewer earlier plans than this, and the card says so
const CAUTION = Object.freeze({ plans: 5, held: 0.6 });   // from so many earlier plans on, a smaller share held is said beside the chance
/** What the confirmation run found (docs/PLAN-AHEAD.md, Part 2): shares of simulated households whose truth lay in the likely range:
 *  the lowest and the highest of the groups the bar was about, up to six months ahead; and where a life changed unforeseeably. */
export const TESTED = Object.freeze({ households: 3600, lowest: 0.794, highest: 0.881, broken: 406 / 770, shifted: 39 / 175, failed: 11 });

/** @typedef {(amount: number, style?: string) => string} Money */
/** @typedef {{ id: string, label: string, upTo: string, lead: number, end: number, before: number }} Period
 *    label "in June 2026"; upTo "the end of June 2026"; lead: months after the one in progress; end: index in plan.ends;
 *    before: what is counted beside the plan (the year's earlier months) */

// ---------- the question in words ----------

/** 0.7 → "about 7 in 10". Never "certain" and never "impossible": a thousand futures cannot say either. */
export function chanceText(share) {
  if (share < 0.05) return 'less than 1 in 20';
  if (share > 0.95) return 'more than 19 in 20';
  return `about ${Math.min(9, Math.max(1, Math.round(share * 10)))} in 10`;
}

/** How many of the ascending totals are at most `limit`. */
export function countAtMost(totals, limit) {
  let lo = 0, hi = totals.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (totals[mid] <= limit + 0.005) lo = mid + 1; else hi = mid; }
  return lo;
}

/**
 * An amount as somebody types it: "1900", "1,900", "1.900,50", "€ 1 900". One mark followed by exactly three digits
 * groups thousands unless only a nought stands before it, any other single mark is a decimal one. NaN for anything else.
 */
export function readAmount(text) {
  let digits = String(text).normalize('NFKC').replace(/[\s'’\p{Sc}]|[A-Z]{3}/gu, '');
  if (!/^\d[\d.,]*$/.test(digits)) return NaN;
  const last = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','));
  if (last !== -1) {
    const mark = digits[last], other = mark === '.' ? ',' : '.', single = digits.indexOf(mark) === last;
    const groups = single && !digits.includes(other) ? digits.length - last === 4 && last <= 3 && !/^0/.test(digits) : !single;
    if (!single && digits.includes(other)) return NaN;     // 1,2.3,4
    digits = groups ? digits.replaceAll(mark, '') : `${digits.slice(0, last).replaceAll(other, '')}.${digits.slice(last + 1)}`;
  }
  const amount = Number(digits);
  return Number.isFinite(amount) && amount <= 1e11 ? amount : NaN;
}
/** The new price of a bill: an amount the engine takes (engine.js, plan). */
export const readPrice = text => { const amount = readAmount(text); return amount <= 1e9 ? amount : NaN; };

/** The periods that can be asked about: each month end the plan reaches, counted from its first day, and the year where the ledger has all of it. */
export function periodsOf(plan) {
  const first = plan.from.slice(0, 7);
  /** @type {Period[]} */
  const periods = plan.ends.map((end, k) => ({
    id: end.month, end: k, before: 0, lead: k + (plan.inProgress ? 0 : 1), upTo: `the end of ${monthYear(end.month)}`,
    label: k ? `from ${monthYear(first)} to ${monthYear(end.month)}` : `in ${monthYear(end.month)}`,
  }));
  const december = plan.yearSoFar ? periods.find(period => period.id === `${plan.yearSoFar.year}-12`) : undefined;
  if (december) periods.push({ ...december, id: 'year', label: `in all of ${plan.yearSoFar.year}`, before: plan.yearSoFar.spent });
  return periods;
}

/** A round amount near `value`, for the question the card starts with: 1,570 → 1,600. */
export function roundNear(value) {
  if (!(value > 0)) return 0;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1);
  return Math.round(value / step) * step;
}

const shifted = (end, before) => ({ lo: end.lo + before, q25: end.q25 + before, mid: end.mid + before, q75: end.q75 + before, hi: end.hi + before });

/**
 * The answer to "how likely is it that I spend at most `amount` in this period?".
 *   words    "About 7 in 10", or a sentence where there is no chance to state
 *   detail   how it was counted
 *   likely   the likely range and the middle, whatever was asked
 * @param {import('../engine/types.js').Plan} plan
 * @param {Period} period
 * @param {number} amount   NaN: nothing readable was typed
 * @param {Money} fmt
 */
export function answerText(plan, period, amount, fmt) {
  const end = plan.ends[period.end], { lo, q25, mid, q75, hi } = shifted(end, period.before), whole = value => fmt(value, 'whole');
  const spent = plan.spentSoFar + period.before;
  const likely = `Likely ${whole(lo)} to ${whole(hi)} ${period.label}; half of the futures end between ${whole(q25)} and ${whole(q75)}, the middle one at ${whole(mid)}.`;
  if (Number.isNaN(amount)) return { words: 'Type an amount', detail: 'Any amount, for example what you would like to stay under.', likely, count: null, share: null };
  if (spent > 0 && amount + 0.005 < spent) {
    return { words: 'Already passed', detail: `${fmt(spent)} was spent ${period.label} by ${dayName(plan.asOf)}, more than ${typedMoney(amount, fmt)}.`, likely, count: 0, share: 0 };
  }
  const count = countAtMost(end.totals, amount - period.before), share = count / plan.paths, words = chanceText(share);
  return {
    words: words[0].toUpperCase() + words.slice(1), share, count, likely,
    detail: `${countText(count)} of ${countText(plan.paths)} futures drawn from your own rows stay at ${typedMoney(amount, fmt)} or less ${period.label}`
      + `${spent > 0 ? `, with ${fmt(spent)} spent already` : ''}.`,
  };
}

/**
 * What one changed bill does by the end of a period, in words.
 * @param {import('../engine/types.js').Plan} plan   with `changed`
 * @param {Period} period
 * @param {number} amount
 * @param {Money} fmt
 */
export function changeText(plan, period, amount, fmt) {
  const { changed } = plan;
  if (!changed) return '';
  const end = changed.ends[period.end], { lo, mid, hi } = end.difference, name = merchantName(changed.merchant);
  const what = changed.kind === 'cancel' ? `Without ${name}` : `With ${name} at ${fmt(changed.amount ?? 0)}`;
  const price = plan.basis.bills.find(bill => bill.merchant === changed.merchant)?.amount;
  if (changed.kind === 'price' && price !== undefined && Math.abs((changed.amount ?? 0) - price) < 0.005) return `${fmt(price)} is what ${name} costs now. Type another price.`;
  if (lo === 0 && hi === 0) return `${what}, nothing changes by ${period.upTo}: no charge of it falls due before then.`;
  const less = mid < 0 || (mid === 0 && lo < 0), [small, large] = [Math.abs(lo), Math.abs(hi)].sort((a, b) => a - b);
  const sizes = Math.round(small) === Math.round(large) ? '' : ` (likely ${fmt(small, 'whole')} to ${fmt(large, 'whole')})`;
  let text = `${what}, ${fmt(Math.abs(mid), 'whole')} ${less ? 'less' : 'more'} is spent by ${period.upTo}${sizes}.`;
  const before = answerText(plan, period, amount, fmt), count = countAtMost(end.totals, amount - period.before);
  if (before.share !== null && before.words !== 'Already passed') {
    const was = chanceText(before.share), is = chanceText(count / plan.paths);
    text += was === is ? ` The chance of ${typedMoney(amount, fmt)} or less stays ${is}` : ` The chance of ${typedMoney(amount, fmt)} or less goes from ${was} to ${is}`;
    text += `, counted in the same ${countText(plan.paths)} futures (${countText(before.count ?? 0)} before, ${countText(count)} now).`;
  }
  return text;
}

/** The amount as it was typed: with its cents if it has any. */
const typedMoney = (amount, fmt) => (Number.isInteger(amount) ? fmt(amount, 'whole') : fmt(amount));

/**
 * The caution beside the chance when this ledger's own record is short, or ''. A fan that is right gets it by chance too, in some
 * 6 to 15 cases of 100 at five to seven plans, and more because they overlap: so it says "may", and it gives the count.
 */
export function cautionText(record, period) {
  const lead = record?.leads[period.lead];
  if (!lead || lead.n < CAUTION.plans || lead.inside >= CAUTION.held * lead.n) return '';
  const text = `On this ledger such ranges held ${lead.inside} of ${lead.n} times`;
  if (lead.above > lead.below) return `${text}, and mostly missed because more was spent. The chance may be too high.`;
  if (lead.below > lead.above) return `${text}, and mostly missed because less was spent. The chance may be too low.`;
  return `${text}, and missed on both sides. The range may be too narrow.`;
}

/**
 * The record for one period: what the same plan, made on earlier months, would have been worth.
 * @param {import('../engine/types.js').PlanRecord | null} record   null while it is being worked out
 * @param {import('../engine/types.js').Plan} plan
 * @param {Period} period
 */
export function recordText(record, plan, period) {
  if (!record) return 'Looking at how such plans would have done on your earlier months…';
  const lead = record.leads[period.lead];
  const upTo = period.lead === 0 ? 'the end of that month' : `the end of the ${period.lead === 1 ? '' : `${ordinalWord(period.lead)} `}month after`;
  if (!lead?.n) return `No plan this long can be checked on your earlier months yet: the ledger would have to go back further.`;
  const made = plan.inProgress ? 'on the same day of' : 'at the end of';
  const text = `Its record on your own past: made ${made} ${lead.n} earlier ${plural(lead.n, 'month')}, for ${upTo}, `
    + `the likely range held ${lead.inside} of ${lead.n} times (aim: 8 in 10)${missesText(lead)}.`;
  if (lead.n < FEW_CHECKS) return `${text} That is few to judge by.`;
  return `${text}${period.lead > 1 ? ' These plans overlap, so they are fewer tests than they look.' : ''}`;
}
const ordinalWord = n => ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh'][n] ?? `${n}th`;
const missesText = ({ above, below }) => (above + below === 0 ? '' : `; ${[above && `${above} ended above it`, below && `${below} ended below it`].filter(Boolean).join(', ')}`);

// ---------- traces: the rows a figure was drawn from ----------

const cadenceNote = bill => (bill.cadence === 'monthly' ? '' : `, ${bill.cadence}`);
const billsText = (bills, fmt) => {
  const lines = bills.slice(0, LISTED_BILLS).map(bill => `    ${merchantName(bill.merchant)}: ${bill.varies ? 'about ' : ''}${fmt(bill.amount)}${cadenceNote(bill)}`
    + `${bill.trend ? `, ${bill.trend > 0 ? 'rising' : 'falling'} by about ${Math.abs(bill.trend * 100).toFixed(1)}% each time` : ''} × ${bill.due.length}`);
  if (bills.length > LISTED_BILLS) lines.push(`    and ${bills.length - LISTED_BILLS} more`);
  return lines;
};
/** The months the everyday weeks were drawn from, as the row query takes them. */
function drawnFrom(plan) {
  const last = plan.asOf.slice(0, 7), months = [];
  let [year, month] = [Number(last.slice(0, 4)), Number(last.slice(5, 7))];
  for (let k = Math.ceil(plan.basis.everyday.weeks / 4.35); k >= 0; k--) {
    months.unshift(`${year}-${String(month).padStart(2, '0')}`);
    if (--month === 0) { month = 12; year--; }
  }
  return months.filter(key => key >= plan.basis.everyday.from.slice(0, 7));
}

/** The middle of a period: what every future is made of, and the rows of the months it was drawn from. */
export function planTrace(plan, period, fmt) {
  const { basis } = plan, end = plan.ends[period.end], until = end.month;
  const due = basis.bills.map(bill => ({ ...bill, due: bill.due.filter(month => month <= until) })).filter(bill => bill.due.length);
  const months = drawnFrom(plan);
  const lines = [];
  if (period.before) lines.push(`spent earlier in ${plan.yearSoFar?.year}: ${fmt(period.before)}`);
  if (plan.inProgress) lines.push(`${period.before ? '+ ' : ''}spent from ${plan.from} to ${plan.asOf}: ${fmt(plan.spentSoFar)}`);
  lines.push(`${lines.length ? '+ ' : ''}bills on their days, ${due.length} of them`, ...billsText(due, fmt));
  if (basis.bills.some(bill => bill.state === 'missed')) lines.push(`    not expected any more this month: ${basis.bills.filter(bill => bill.state === 'missed').map(bill => merchantName(bill.merchant)).join(', ')}`);
  lines.push(`+ everyday spending: two weeks at a time, drawn from the last ${basis.everyday.weeks} weeks,`, `    at today's level, about ${fmt(basis.everyday.month, 'whole')} a month`);
  lines.push(irregularLine(basis.irregular, fmt));
  lines.push(`= ${countText(plan.paths)} futures; the middle one ends at ${fmt(end.mid + period.before)}`);
  return {
    label: `The middle of the plan ${period.label}`, value: end.mid + period.before, computedAs: lines.join('\n'), query: { months, sign: 'out' },
    note: `A plan is not a sum of rows. Below is the money out of ${monthsList(months)}, which it was drawn from.`,
  };
}
const irregularLine = ({ rows, above, months }, fmt) => (rows.length
  ? `+ irregular amounts above ${fmt(above, 'whole')}: ${rows.length} in the last ${Math.round(months)} months, drawn at that rate`
  : `+ irregular amounts: none above ${fmt(above, 'whole')} in the last ${Math.round(months)} months, so few are drawn`);

/** The bills of the plan: their charges. */
export function planBillsTrace(plan, fmt) {
  const { bills } = plan.basis, monthly = bills.filter(bill => bill.cadence === 'monthly');
  return {
    label: 'Monthly bills in the plan', value: sumOf(monthly.map(bill => bill.amount)), query: { merchants: bills.map(bill => bill.merchant), sign: 'out' },
    computedAs: `the latest amount of each, or the usual one where every month differs\n${billsText(monthly, fmt).join('\n').replaceAll(/ × \d+$/gm, '')}`,
    note: 'The rows below are every charge of these merchants, and of those that charge by the quarter or the year.',
  };
}
/** The irregular amounts: a sum of rows like any other. */
export function planIrregularTrace(plan, fmt) {
  const { rows, sum, above, months } = plan.basis.irregular;
  return {
    label: 'Irregular amounts', value: sum, query: { ids: rows, sign: 'out' },
    computedAs: `sum(-amount) of the rows above ${fmt(above)} that are no bill, in the last ${Math.round(months)} months`,
  };
}
/** A replayed plan is judged by what was really spent. */
export function planFoldTrace(fold, first, fmt) {
  const months = [];
  for (let [y, m] = [Number(first.slice(0, 4)), Number(first.slice(5, 7))]; ;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    months.push(key);
    if (key >= fold.until) break;
    if (++m > 12) { m = 1; y++; }
  }
  return {
    label: `Spent ${months.length > 1 ? `from ${monthYear(months[0])} to` : 'in'} ${monthYear(fold.until)}`, value: fold.spent, query: { months, sign: 'out' },
    computedAs: `sum(-amount) where amount < 0 and month in ${monthsList(months)}\nthe plan made on ${fold.madeOn}: likely ${fmt(fold.lo)} to ${fmt(fold.hi)}\nwhat was spent is ${fold.inside ? 'inside' : 'outside'} that range`,
  };
}

// ---------- the view ----------

/** The method in the page's words, with this ledger's own numbers. */
export function planMethod(plan) {
  const { basis } = plan, changes = basis.priceChanges, lines = [
    `Each of the ${countText(plan.paths)} futures is one way the days ahead could go, made from what your rows show. The likely range leaves out the lowest and the highest tenth of them.`,
    `Bills come on days they have come on before, at their latest price. ${changes.count ? `In this ledger ${changes.count} of ${changes.charges} monthly charges came at a new price, and prices change about that often in the futures too.` : 'No monthly price has changed in this ledger, so few change in the futures.'}`,
    'Everyday spending is drawn two weeks at a time and kept on its weekdays, so that busy and quiet stretches stay together. Its level starts where yours is now, as well as that can be known, and drifts from there.',
  ];
  if (basis.seasons.length) {
    const names = basis.seasons.map(season => `${monthYear(`2000-${String(season.month).padStart(2, '0')}`).replace(' 2000', '')} (${season.factor > 1 ? '+' : '−'}${Math.abs(Math.round((season.factor - 1) * 100))}%)`);
    lines.push(`Months that lay on the same side in ${basis.seasons.every(season => season.years === 2) ? 'both years' : 'every year'} of this ledger have a season: ${names.join(', ')}.`);
  } else lines.push('No month has a season of its own here: that takes two years that agree.');
  lines.push('The same ledger always gives the same futures, and a changed bill is tried in the very same ones, so a difference is that bill and not chance.');
  return lines;
}

/** What was tested, on whom, and what failed. */
export function testedText(tested = TESTED) {
  const pct = share => `${Math.round(share * 100)}%`;
  return `Tested on ${countText(tested.households)} made-up households, with the bar written down first: the likely range held ${pct(tested.lowest)} to ${pct(tested.highest)} of the time, from this month to six months ahead. `
    + `${tested.failed} months ahead did not pass, so nothing beyond six is shown. No plan sees a change of life coming: where a job was lost, somebody moved or a child arrived in the months ahead, `
    + `it held ${pct(tested.broken)} of the time, and where all spending halved or doubled there, or in the last two months, ${pct(tested.shifted)}. No real bank statement was tested.`;
}

// ---------- the drawing ----------

const SVG = 'http://www.w3.org/2000/svg';
function shape(tag, className, attributes = {}) {
  const node = document.createElementNS(SVG, tag);
  if (className) node.setAttribute('class', className);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}
const round = value => Math.round(value * 100) / 100;
/** A band between two lines, as an SVG path in a box of 100 by 100 (y grows downwards). */
export function bandPath(x, low, high, y) {
  const up = high.map((value, d) => `${d ? 'L' : 'M'}${round(x(d))} ${round(y(value))}`), down = low.map((value, d) => `L${round(x(d))} ${round(y(value))}`).reverse();
  return `${up.join('')}${down.join('')}Z`;
}
export const linePath = (x, values, y) => values.map((value, d) => `${d ? 'L' : 'M'}${round(x(d))} ${round(y(value))}`).join('');

/** What was spent from `from` to `asOf`, day by day, running: from the page's daily totals. */
export function runningTotal(daily, from, asOf, before = 0) {
  const out = [];
  let sum = before;
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${asOf}T00:00:00Z`); t <= end; t += 86_400_000) {
    sum += daily[new Date(t).toISOString().slice(0, 10)] ?? 0;
    out.push(round(sum));
  }
  return out;
}

/** "14 Jun", on the chart's line between what was spent and what is to come. */
const shortDay = iso => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC', calendar: 'gregory' }).format(new Date(`${iso}T00:00:00Z`));

/**
 * The card. → { node, setRecord(record), setPlan(plan) }
 *   plan      the engine's plan, or why there is none
 *   options   { fmt, daily (day → money out), traceButton, traceMarks, onChange(change | null), state }
 *             state is the page's memory of the question: { amount, period, change }; the card writes to it, so that a card
 *             drawn again (another currency, a corrected category) asks what was asked before
 * @param {import('../engine/types.js').PlanResult} plan
 */
export function planCard(plan, { fmt, daily, traceButton, traceMarks, onChange, state, shortLabel }) {
  if (plan.status !== 'ok') return { node: h('div', 'plan', h('p', 'fc-none', h('strong', '', 'No plan yet. '), plan.reason)), setRecord() {}, setPlan() {} };
  let now = plan, record = null;
  const periods = periodsOf(plan), whole = value => fmt(value, 'whole');
  const chosen = () => periods.find(period => period.id === state.period) ?? periods[0];
  if (!periods.some(period => period.id === state.period)) state.period = periods[0].id;
  if (state.amount === null) state.amount = String(roundNear(plan.ends[chosen().end].mid + chosen().before));

  // ---- the question
  const amount = h('input', 'plan-input');
  amount.type = 'text';
  amount.inputMode = 'decimal';
  amount.id = 'planAmount';
  amount.autocomplete = 'off';   // see index.html: no amount goes into the browser's session file
  amount.value = state.amount;
  const select = (id, options, value) => {
    const node = h('select', 'plan-select');
    node.id = id;
    node.autocomplete = 'off';
    node.append(...options.map(([key, text]) => new Option(text, key)));
    node.value = value;
    return node;
  };
  const period = select('planPeriod', periods.map(p => [p.id, p.label]), chosen().id);
  period.setAttribute('aria-label', 'Period');
  const question = h('p', 'plan-question', labelled(amount, 'How likely is it that I spend at most'), ' ', amount, ' ', h('span', 'plan-last', period, ' ?'));

  const words = h('span', 'plan-words'), caution = h('p', 'plan-caution'), detail = h('p', 'plan-detail'), likely = h('p', 'plan-likely');
  const answer = h('div', 'plan-answer', h('p', 'plan-chance', words), caution, detail, likely);
  answer.setAttribute('role', 'status');

  // ---- what if
  const steady = plan.basis.bills.filter(bill => !bill.varies);
  const bill = select('planBill', [['', 'nothing changes'], ...steady.map(b => [b.merchant, `${merchantName(b.merchant)} (${fmt(b.amount)}${cadenceNote(b)})`])], state.change?.merchant ?? '');
  const kind = select('planKind', [['cancel', 'is cancelled'], ['price', 'costs']], state.change?.kind ?? 'cancel');
  kind.setAttribute('aria-label', 'What happens to it');
  const price = h('input', 'plan-input is-price');
  price.type = 'text';
  price.inputMode = 'decimal';
  price.autocomplete = 'off';
  price.setAttribute('aria-label', 'Its new price');
  price.value = state.change?.amount === undefined ? '' : String(state.change.amount);
  const mark = h('span', '', ' ?'), tail = h('span', '', ' from its next charge on ?');
  const whatIf = h('p', 'plan-question is-whatif', labelled(bill, 'What if'), ' ', bill, mark, ' ', h('span', 'plan-last', kind, ' ', price, tail));
  const difference = h('p', 'plan-difference');
  difference.setAttribute('role', 'status');

  // ---- the picture
  const drawing = shape('svg', 'plan-svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const axis = h('div', 'plan-axis'), marksBox = h('div', 'plan-marks'), limit = h('span', 'plan-limit'), today = h('span', 'plan-today', shortDay(plan.asOf));
  axis.setAttribute('aria-hidden', 'true');
  limit.setAttribute('aria-hidden', 'true');
  today.setAttribute('aria-hidden', 'true');
  const plot = h('div', 'plan-plot', drawing, limit, today, marksBox), chart = h('div', 'plan-chart', axis, plot);
  const legend = h('p', 'fc-legend');

  // ---- the evidence
  const verdict = h('p', 'plan-record');
  // Two cards, two methods, two slightly different figures for the same month: said where a reader meets the second.
  const beside = h('p', 'plan-beside', 'The Forecast card above works month by month, with ranges from its own past misses. This one plays the days through, so the two do not give the same figures.');
  const table = h('table', 'table plan-table');
  const { basis } = plan;
  const made = h('ul', 'plan-made',
    basis.bills.length ? h('li', '', traceButton(fmt(planBillsTrace(plan, fmt).value), 'Monthly bills in the plan', () => planBillsTrace(plan, fmt)), ` a month in ${basis.bills.filter(b => b.cadence === 'monthly').length} monthly bills`
      + `${basis.bills.some(b => b.cadence !== 'monthly') ? `, and ${basis.bills.filter(b => b.cadence !== 'monthly').length} by the quarter or the year` : ''}`) : h('li', '', 'No charge repeats steadily enough to count as a bill.'),
    h('li', '', `about ${whole(basis.everyday.month)} a month of everyday spending at today's level, from ${countText(basis.everyday.rows)} rows since ${dayName(basis.everyday.from)}`),
    basis.irregular.rows.length ? h('li', '', traceButton(fmt(basis.irregular.sum), 'Irregular amounts', () => planIrregularTrace(plan, fmt)), ` in ${basis.irregular.rows.length} irregular ${plural(basis.irregular.rows.length, 'amount')} above ${whole(basis.irregular.above)}, in ${Math.round(basis.irregular.months)} months`)
      : h('li', '', `no irregular amount above ${whole(basis.irregular.above)} in ${Math.round(basis.irregular.months)} months`));
  const summary = h('summary', 'fc-summary', 'Every month in figures, how it is made, and what was tested', chevron());
  const details = h('details', 'fc-details plan-details', summary, h('div', 'table-wrap', table), h('h3', 'plan-h', 'Made of'), made, h('h3', 'plan-h', 'How'), ...planMethod(plan).map(text => h('p', 'fc-method', text)),
    h('h3', 'plan-h', 'Tested'), h('p', 'fc-method', testedText()));
  details.open = state.open ?? false;
  summary.addEventListener('click', () => { state.open = !details.open; });

  const node = h('div', 'plan', question, answer, chart, legend, verdict, beside, whatIf, difference, details);

  // ---- what depends on the question

  function drawChart() {
    const at = chosen(), end = now.ends[at.end], days = end.day + 1, cut = values => values.slice(0, days).map(value => value + at.before);
    const from = at.before ? `${now.yearSoFar?.year}-01-01` : now.from;
    const spent = now.inProgress || at.before ? runningTotal(daily, from, now.asOf) : [], past = spent.length;
    const wanted = readAmount(state.amount), fan = Object.fromEntries(Object.entries(now.days).map(([name, values]) => [name, cut(values)]));
    const other = now.changed ? Object.fromEntries(Object.entries(now.changed.days).map(([name, values]) => [name, cut(values)])) : null;
    const reach = Math.max(end.hi + at.before, other ? other.hi[days - 1] : 0), shown = wanted <= 1.6 * reach ? wanted : NaN, top = axisTop(Math.max(reach, shown || 0) * 1.02);
    const span = past + days, x = d => (100 * (d + 1)) / span, y = value => 100 - (100 * Math.min(value, top)) / top;
    const last = spent.length ? spent[spent.length - 1] : at.before;
    // Every line of the fan starts where the spending stands today.
    const fromToday = values => [last, ...values], ahead = d => x(past - 1 + d);
    const layers = [];
    const fanOf = (lines, extra) => [
      shape('path', `plan-band is-wide${extra}`, { d: bandPath(ahead, fromToday(lines.lo), fromToday(lines.hi), y) }),
      shape('path', `plan-band is-half${extra}`, { d: bandPath(ahead, fromToday(lines.q25), fromToday(lines.q75), y) }),
    ];
    layers.push(...fanOf(fan, ''));
    if (!other) for (const path of end.samples) layers.push(shape('path', 'plan-path', { d: linePath(ahead, fromToday(cut(path)), y) }));
    layers.push(shape('path', 'plan-middle', { d: linePath(ahead, fromToday(fan.mid), y) }));
    if (other) {
      for (const name of ['lo', 'hi']) layers.push(shape('path', 'plan-other is-edge', { d: linePath(ahead, fromToday(other[name]), y) }));
      layers.push(shape('path', 'plan-other', { d: linePath(ahead, fromToday(other.mid), y) }));
    }
    if (past) layers.push(shape('path', 'plan-spent', { d: linePath(x, spent, y) }));
    if (shown) layers.push(shape('line', 'plan-line', { x1: 0, x2: 100, y1: y(shown), y2: y(shown) }));
    if (past) layers.push(shape('line', 'plan-now', { x1: x(past - 1), x2: x(past - 1), y1: 0, y2: 100 }));
    const grid = [0, top / 2, top].map(value => shape('line', 'plan-grid', { x1: 0, x2: 100, y1: y(value), y2: y(value) }));
    drawing.replaceChildren(...grid, ...layers);
    today.hidden = !past;
    today.style.left = `${x(past - 1)}%`;
    today.classList.toggle('is-late', x(past - 1) > 80);
    limit.hidden = !shown;
    if (shown) { limit.textContent = typedMoney(shown, fmt); limit.style.bottom = `${100 - y(shown)}%`; }

    axis.replaceChildren(...[0, top / 2, top].map(value => { const tick = h('span', 'fc-tick', fmt(value, 'tick')); tick.style.bottom = `${100 - y(value)}%`; return tick; }),
      h('span', 'fc-tick-sizer', [0, top / 2, top].map(value => fmt(value, 'tick')).reduce((a, b) => (b.length > a.length ? b : a), '')));

    // One mark per month end: a button with the figures of that end.
    const ends = now.ends.slice(0, at.end + 1), narrowest = Math.min(...ends.map((stop, k) => stop.day - (k ? ends[k - 1].day : -1))) / span;
    // On a phone a month's name needs about an eighth of the width (the stylesheet hides the skipped ones there only).
    const every = Math.max(1, Math.ceil(0.12 / narrowest));
    const marks = ends.map((stop, k) => {
      const mark = h('div', 'plan-mark'), figures = shifted(stop, at.before), right = x(past + stop.day), left = k ? x(past + ends[k - 1].day) : past ? x(past - 1) : 0;
      mark.style.left = `${left}%`;
      mark.style.width = `${right - left}%`;
      const label = h('span', 'plan-x', shortLabel(stop.month));
      if ((ends.length - 1 - k) % every) label.classList.add('is-skipped');
      const dot = h('span', 'plan-dot');
      dot.style.bottom = `${100 - y(figures.mid)}%`;
      mark.append(dot, label);
      mark.dataset.index = String(k);
      mark.dataset.tip = `By the end of ${monthYear(stop.month)} · likely ${whole(figures.lo)} to ${whole(figures.hi)}, middle ${whole(figures.mid)}`;
      return mark;
    });
    marksBox.replaceChildren(...marks);
    traceMarks(chart, marks, mark => {
      const k = Number(mark.dataset.index);
      const stop = k === at.end ? at : at.before ? { ...periods[k], before: at.before, label: `in ${now.yearSoFar?.year} up to ${monthYear(ends[k].month)}` } : periods[k];
      return planTrace(now, stop, fmt);
    });
    chart.setAttribute('aria-label', `Spending ${at.label}, running total: ${past ? 'what was spent, then ' : ''}the likely range of ${countText(now.paths)} futures`);

    const key = (cls, text) => h('span', 'fc-key', h('i', `fc-swatch ${cls}`), text);
    legend.replaceChildren(...[past ? key('is-plan-spent', 'spent') : null, key('is-plan-wide', 'the likely range: 8 futures in 10'), key('is-plan-half', 'half of them'), key('is-plan-middle', 'the middle'),
      other ? key('is-plan-other', 'with the change: range and middle') : key('is-plan-path', 'seven of the futures, evenly spread')].filter(node_ => node_ !== null));
  }

  function writeAnswer() {
    const at = chosen(), wanted = readAmount(state.amount), found = answerText(now, at, wanted, fmt);
    words.replaceChildren(found.share !== null && found.words !== 'Already passed'
      ? traceButton(found.words, `Spending at most ${typedMoney(wanted, fmt)} ${at.label}`, () => ({ ...planTrace(now, at, fmt), label: `At most ${typedMoney(wanted, fmt)} ${at.label}: ${countText(found.count ?? 0)} of ${countText(now.paths)} futures` })) : found.words);
    detail.textContent = found.detail;
    likely.textContent = found.likely;
    caution.textContent = found.share === null || found.words === 'Already passed' ? '' : cautionText(record, at);
    caution.hidden = !caution.textContent;
    amount.setAttribute('aria-invalid', String(Number.isNaN(wanted)));
    difference.textContent = now.changed ? changeText(now, at, wanted, fmt) : '';
    difference.hidden = !now.changed;
    verdict.textContent = recordText(record, now, at);
  }

  function drawTable() {
    const row = (tag, ...cells) => h('tr', '', ...cells.map((content, k) => h(tag, k ? 'num' : '', content)));
    const rows = now.ends.map((end, k) => {
      const lead = record?.leads[periods[k].lead], held = lead?.n ? `${lead.inside} of ${lead.n}` : record ? '–' : '…';
      const middle = traceButton(whole(end.mid), `The middle of the plan ${periods[k].label}`, () => planTrace(now, periods[k], fmt));
      return row('td', `${shortLabel(end.month)} ${end.month.slice(0, 4)}`, `${whole(end.lo)} to ${whole(end.hi)}`, middle, held);
    });
    table.replaceChildren(h('caption', 'plan-caption', `Spent by the end of each month, counted from ${dayName(now.from)}`), row('th', 'By the end of', 'Likely', 'Middle', 'Held before'), ...rows);
  }

  function fitWhatIf() {
    const picked = bill.value !== '';
    mark.hidden = picked;
    kind.hidden = tail.hidden = !picked;
    price.hidden = !picked || kind.value !== 'price';
  }
  function askChange() {
    fitWhatIf();
    let change = null;
    if (bill.value) {
      if (kind.value === 'cancel') change = { merchant: bill.value, kind: /** @type {const} */ ('cancel') };
      else {
        const wanted = readPrice(price.value);
        price.setAttribute('aria-invalid', String(Number.isNaN(wanted)));
        if (Number.isNaN(wanted)) return;                  // the last fan stands until there is a price
        change = { merchant: bill.value, kind: /** @type {const} */ ('price'), amount: wanted };
      }
    }
    state.change = change;
    onChange(change);
  }
  amount.addEventListener('input', () => { state.amount = amount.value; writeAnswer(); drawChart(); });
  period.addEventListener('change', () => {
    // An amount nobody typed follows the period; one somebody typed stays.
    const old = chosen(), untouched = state.amount === String(roundNear(now.ends[old.end].mid + old.before));
    state.period = period.value;
    if (untouched) { const at = chosen(); amount.value = state.amount = String(roundNear(now.ends[at.end].mid + at.before)); }
    writeAnswer();
    drawChart();
  });
  bill.addEventListener('change', () => {
    const picked = steady.find(b => b.merchant === bill.value);
    if (picked) price.value = String(picked.amount);
    askChange();
  });
  kind.addEventListener('change', askChange);
  price.addEventListener('input', askChange);

  whatIf.hidden = !steady.length;
  fitWhatIf();
  writeAnswer();
  drawChart();
  drawTable();
  return {
    node,
    /** The record arrives after the plan: it takes longer. */
    setRecord(found) { record = found; writeAnswer(); drawTable(); },
    /** The same plan with another change, or with none. */
    setPlan(next) { now = next; writeAnswer(); drawChart(); },
  };
}

/** The words of the question as the label of its first control. */
function labelled(control, text) {
  const label = h('label', '', text);
  label.setAttribute('for', control.id);
  return label;
}
