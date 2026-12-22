// The forecast study: `npm run bench:forecast`. It prints the tables that docs/DESIGN.md
// section 11 quotes, so the reasons given there can be reproduced.
//
// It simulates households, cuts each ledger at a date, forecasts, and scores the forecast
// against the months that were held back. Nothing is scored on months the forecast saw.
//   1. point accuracy, months ahead: the shipped method against the simple rules it was
//      chosen over, all given the same complete months;
//   2. point accuracy, month in progress: with and without the bills still due;
//   3. how often the range holds, by level, by kind of household and by length of history.
//
// The simulator is deliberately not the one in tests/forecast.test.js: the method's two
// constants (FORECAST.PRIOR_SCALE and PRIOR_WEIGHT) were chosen on this one, and the tests
// hold them to account on another and on src/sample.js. Its yearly and quarterly bills come
// on a fixed day at a fixed price, which is the easy case for the rule that schedules them.
//
//   node bench/forecast.mjs --households=1800 --seed=11
import { buildBatch } from '../src/engine/batch.js';
import { forecastSpend } from '../src/engine/forecast.js';
import { ledgerFromRows } from '../tests/fixtures.js';
import { mulberry32 } from './gen.mjs';

const arg = (name, fallback) => { const a = process.argv.find(x => x.startsWith(`--${name}=`)); return a ? +a.slice(name.length + 3) : fallback; };
const HOUSEHOLDS = arg('households', 1800), SEED = arg('seed', 11);

// ---------- simulator ----------

const DAY_MS = 86_400_000;
const daysIn = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();   // month 0-11
const monthKey = ordinal => `${Math.floor(ordinal / 12)}-${String((ordinal % 12) + 1).padStart(2, '0')}`;

/** The kinds of household. The first six are everyday variety; the last three are meant to hurt. */
export const SHAPES = ['steady', 'trend', 'seasonal', 'shift', 'lumpy', 'mixed', 'big shift', 'strong trend', 'strong season'];
const HARD = new Set(['big shift', 'strong trend', 'strong season']);

/**
 * One household's rows [{ date, description, amount }] for `months` months: rent (with or
 * without a day or three of drift, sometimes a rise), utilities, two to eight subscriptions
 * that start and stop, weekly groceries, eating out, shopping with a long tail, transport,
 * rare large one-offs, sometimes a yearly and a quarterly bill.
 *   trend         everyday spending drifts by -1% to +2.5% a month ('strong': ±2% to ±6%, rent too)
 *   seasonal      December and August cost more ('strong': two to three times as much)
 *   shift         a rent rise and a lasting change of everyday spending ('big': it halves or doubles)
 *   lumpy         a large one-off in a quarter to a half of the months
 *   mixed         each of the above with probability 0.3
 */
export function household(seed, { months, shape }) {
  const rand = mulberry32(seed);
  const between = (lo, hi) => lo + rand() * (hi - lo);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const lognormal = (median, sigma) => median * Math.exp(sigma * normal());
  const chance = p => rand() < p;
  const has = kind => shape === kind || (shape === 'mixed' && chance(0.3));
  const wealth = lognormal(1, 0.4);
  const firstMonth = Math.floor(between(0, 12));
  const p = {
    rent: Math.round(between(550, 1500) * wealth), rentDay: 1 + Math.floor(between(0, 4)), rentDrifts: chance(0.4),
    rentRiseAt: has('shift') ? Math.floor(between(3, months)) : -1, rentRise: between(1.05, 1.3),
    growth: shape === 'strong trend' ? (chance(0.5) ? between(0.03, 0.06) : between(-0.04, -0.02)) : has('trend') ? between(-0.01, 0.025) : 0,
    december: shape === 'strong season' ? between(2, 3) : has('seasonal') ? between(1.2, 1.8) : 1,
    august: shape === 'strong season' ? between(1.5, 2.5) : has('seasonal') ? between(1.1, 1.6) : 1,
    changeAt: shape === 'big shift' ? Math.floor(between(months * 0.4, months)) : has('shift') ? Math.floor(between(3, months)) : -1,
    change: shape === 'big shift' ? (chance(0.5) ? between(1.8, 2.5) : between(0.35, 0.55)) : between(0.65, 1.5),
    oneOffChance: has('lumpy') ? between(0.25, 0.5) : between(0.03, 0.15), oneOff: between(250, 900) * wealth,
    groceries: between(35, 90) * wealth, dineChance: between(0.1, 0.4), dine: between(10, 30) * wealth,
    shopChance: between(0.03, 0.12), shop: between(25, 70) * wealth,
    yearly: chance(0.5) ? { month: Math.floor(between(0, 12)), amount: Math.round(between(200, 900)) } : null,
    quarterly: chance(0.4) ? { phase: Math.floor(between(0, 3)), amount: Math.round(between(40, 250)) } : null,
  };
  const subscriptions = [];
  for (let k = 0, n = 2 + Math.floor(between(0, 7)); k < n; k++) {
    subscriptions.push({
      name: `SUBSCRIPTION SERVICE ${'ABCDEFGHIJ'[k]}${'KLMNOPQRST'[k]}`, day: 1 + Math.floor(between(0, 28)), amount: Math.round(between(3, 60) * 100) / 100,
      from: chance(0.25) ? Math.floor(between(0, months)) : 0, to: chance(0.25) ? Math.floor(between(0, months)) : Infinity,
    });
  }
  const rows = [];
  const add = (time, description, amount) => rows.push({ date: new Date(time).toISOString().slice(0, 10), description, amount: Math.round(amount * 100) / 100 });
  const pick = names => names[Math.floor(between(0, names.length))];
  for (let k = 0; k < months; k++) {
    const year = 2023 + Math.floor((firstMonth + k) / 12), month = (firstMonth + k) % 12;
    const length = daysIn(year, month), first = Date.UTC(year, month, 1);
    let factor = (1 + p.growth) ** k;
    if (month === 11) factor *= p.december;
    if (month === 7) factor *= p.august;
    const changed = p.changeAt >= 0 && k >= p.changeAt;
    if (changed) factor *= p.change;
    let rent = p.rent * (p.rentRiseAt >= 0 && k >= p.rentRiseAt ? p.rentRise : 1);
    if (shape === 'big shift' && changed) rent *= p.change > 1 ? 1.5 : 0.6;   // a move to another flat
    if (shape === 'strong trend') rent *= (1 + p.growth) ** k;
    add(first + (p.rentDay - 1 + (p.rentDrifts ? Math.floor(between(0, 3)) : 0)) * DAY_MS, 'TRANSFER RENT ALQUILER PISO', -Math.round(rent));
    add(first + 27 * DAY_MS, 'NOMINA ACME PAYROLL', 2000 * wealth);
    add(first + (4 + Math.floor(between(0, 3))) * DAY_MS, 'IBERDROLA ELECTRIC BILL', -lognormal(70 * wealth * (month <= 1 || month === 11 ? 1.5 : 1), 0.2));
    add(first + 5 * DAY_MS, 'DIGI TELECOM FIBRA', -30);
    for (const s of subscriptions) if (k >= s.from && k < s.to && s.day <= length) add(first + (s.day - 1) * DAY_MS, s.name, -s.amount);
    if (p.yearly && month === p.yearly.month) add(first + 9 * DAY_MS, 'SEGUROS MAPFRE ANUAL', -p.yearly.amount);
    if (p.quarterly && k % 3 === p.quarterly.phase) add(first + 14 * DAY_MS, 'COMUNIDAD PROPIETARIOS TRIMESTRE', -p.quarterly.amount);
    for (let d = 0; d < length; d++) {
      const time = first + d * DAY_MS, weekday = new Date(time).getUTCDay();
      if (weekday === 6) add(time, pick(['MERCADONA', 'CARREFOUR', 'LIDL']), -lognormal(p.groceries * factor, 0.3));
      if (chance(p.dineChance * (weekday >= 5 ? 2 : 1))) add(time, pick(['STARBUCKS', 'GLOVO', 'TABERNA', 'SUSHI YA', 'PIZZA', 'CAFE']), -lognormal(p.dine * factor, 0.6));
      if (chance(p.shopChance)) add(time, pick(['AMAZON', 'ZARA', 'DECATHLON', 'FNAC']), -lognormal(p.shop * factor, 0.7));
      if (chance(0.1)) add(time, pick(['UBER', 'CABIFY', 'RENFE']), -between(5, 25));
      if (chance(p.oneOffChance / length)) add(time, pick(['APPLE STORE', 'RYANAIR', 'HOTEL BOOKING', 'TALLER COCHE', 'IKEA', 'DENTISTA']), -lognormal(p.oneOff, 0.7));
    }
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// ---------- cases: a ledger cut at a date, and what really came after ----------

/** `count` cases: { shape, history (rows up to the cut), asOf, day, complete: [totals], truth: { current, ahead: [3] } }. */
export function studyCases(count, seed) {
  const cases = [];
  for (let k = 0; k < count; k++) {
    const rand = mulberry32(seed * 7919 + k);
    const shape = SHAPES[k % SHAPES.length];
    const before = 4 + Math.floor(rand() * 37);                 // 4 to 40 whole months before the cut month
    const rows = household(seed * 100_003 + k, { months: before + 5, shape });
    const start = +rows[0].date.slice(0, 4) * 12 + +rows[0].date.slice(5, 7) - 1;
    const cutMonth = start + before, year = Math.floor(cutMonth / 12), month = cutMonth % 12;
    const length = daysIn(year, month);
    const day = rand() < 0.2 ? length : 1 + Math.floor(rand() * length);
    const asOf = `${monthKey(cutMonth)}-${String(day).padStart(2, '0')}`;
    const totals = new Map();
    for (const row of rows) if (row.amount < 0) totals.set(row.date.slice(0, 7), (totals.get(row.date.slice(0, 7)) ?? 0) - row.amount);
    const total = ordinal => totals.get(monthKey(ordinal)) ?? 0;
    const history = rows.filter(row => row.date <= asOf);
    const monthDone = history.at(-1).date.slice(0, 7) === monthKey(cutMonth) && +history.at(-1).date.slice(8) >= length - 2;
    const complete = [];
    for (let m = start; m < cutMonth + (monthDone ? 1 : 0); m++) complete.push(total(m));
    cases.push({ shape, history, asOf, day, complete, truth: { current: total(cutMonth), ahead: [1, 2, 3].map(h => total(cutMonth + h)) } });
  }
  return cases;
}

// ---------- the rules the shipped method was chosen over ----------

const median = values => { const s = [...values].sort((a, b) => a - b), mid = s.length >> 1; return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2; };
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const RULES = [
  ['the last complete month again', totals => totals.at(-1)],
  ['mean of the last 6 months', totals => mean(totals.slice(-6))],
  ['median of the last 3 months', totals => median(totals.slice(-3))],
  ['median of the last 12 months', totals => median(totals.slice(-12))],
  ['median of the last 6 months', totals => median(totals.slice(-6))],
];

/** "Spent so far + the median of what the last six months spent after the same day": no bills taken out. */
function plainMonthInProgress(history, asOf) {
  const cut = asOf.slice(8), current = asOf.slice(0, 7);
  const rest = new Map();
  let soFar = 0;
  for (const row of history) {
    if (row.amount >= 0) continue;
    const month = row.date.slice(0, 7);
    if (month === current) soFar -= row.amount;
    else rest.set(month, (rest.get(month) ?? 0) - (row.date.slice(8) > cut ? row.amount : 0));
  }
  return soFar + median([...rest.values()].slice(-6));
}

// ---------- scoring ----------

class Score {
  constructor() { this.absolute = 0; this.actual = 0; this.relative = []; this.inside = 0; this.below = 0; this.above = 0; this.n = 0; }
  add(point, actual, lo, hi) {
    this.n++;
    this.absolute += Math.abs(point - actual);
    this.actual += actual;
    if (actual > 0) this.relative.push(Math.abs(point - actual) / actual);
    if (lo !== undefined) { if (actual < lo) this.below++; else if (actual > hi) this.above++; else this.inside++; }
  }
  get total() { return `${(100 * this.absolute / this.actual).toFixed(1)}%`; }      // total error ÷ total spending
  get typical() { return `${(100 * median(this.relative)).toFixed(1)}%`; }          // median of |error| ÷ actual
  get held() { return `${(100 * this.inside / this.n).toFixed(1)}%`; }
  get sides() { return `${(100 * this.below / this.n).toFixed(1)}% / ${(100 * this.above / this.n).toFixed(1)}%`; }
}
const table = (header, rows) => [`| ${header.join(' | ')} |`, `|${header.map((_, k) => (k ? '---:' : '---')).join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');

// ---------- the study ----------

const cases = studyCases(HOUSEHOLDS, SEED);
const batches = cases.map(c => buildBatch(ledgerFromRows(c.history)));
const forecasts = batches.map(batch => forecastSpend(batch));
const refused = forecasts.filter(f => f.status !== 'ok').length;

console.log(`## Forecast study\n`);
console.log(`${HOUSEHOLDS} simulated households (seed ${SEED}), ${SHAPES.length} kinds in equal numbers, 4 to 40 complete months before the cut, `
  + `the cut on a random day (a month end one time in five). ${refused} refused for too little history. `
  + 'Every number is measured on months the forecast did not see.\n');

// 1. months ahead: every rule scored over all households, and over the everyday and the hard kinds apart
const three = () => ({ all: new Score(), everyday: new Score(), hard: new Score() });
const shipped = three(), rules = RULES.map(three);
cases.forEach((c, k) => {
  if (forecasts[k].status !== 'ok') return;
  const group = HARD.has(c.shape) ? 'hard' : 'everyday';
  c.truth.ahead.forEach((actual, h) => {
    for (const key of ['all', group]) {
      shipped[key].add(forecasts[k].months[h].point, actual);
      RULES.forEach(([, rule], r) => rules[r][key].add(rule(c.complete), actual));
    }
  });
});
console.log(`### 1. The next three months (${shipped.all.n} forecasts): total error ÷ total spending\n`);
const line = (name, score, mark = '') => [`${mark}${name}${mark}`, ...[score.all.total, score.all.typical, score.everyday.total, score.hard.total].map(v => `${mark}${v}${mark}`)];
console.log(`${table(['rule', 'all households', '(median error)', 'the six everyday kinds', 'big shift, strong trend, strong season'], [
  ...RULES.map(([name], r) => line(name, rules[r])),
  line('shipped: bills on their schedule + median of everything else, 6 months', shipped, '**'),
])}\n`);

// 2. the month in progress, by how far into the month the ledger stops
const BUCKETS = [['day 1 to 3', 3], ['day 4 to 7', 7], ['day 8 to 15', 15], ['day 16 on', 31]];
const withSplit = BUCKETS.map(() => new Score()), plain = BUCKETS.map(() => new Score());
cases.forEach((c, k) => {
  const current = forecasts[k].currentMonth;
  if (!current) return;
  const b = BUCKETS.findIndex(([, last]) => c.day <= last);
  withSplit[b].add(current.point, c.truth.current);
  plain[b].add(plainMonthInProgress(c.history, c.asOf), c.truth.current);
});
console.log('### 2. The month in progress: total error ÷ total spending\n');
console.log(`${table(['the ledger stops on', 'forecasts', 'spent so far + median rest of the month', '**shipped: + bills still due**'],
  BUCKETS.map(([name], b) => [name, withSplit[b].n, plain[b].total, `**${withSplit[b].total}**`]))}\n`);

// 3. how often the range holds
console.log('### 3. How often the actual total lands inside the range\n');
const rows = [];
for (const level of [0.5, 0.8, 0.95]) {
  const groups = { everyday: [new Score(), new Score()], hard: [new Score(), new Score()] };
  cases.forEach((c, k) => {
    const f = level === 0.8 ? forecasts[k] : forecastSpend(batches[k], { level });
    if (f.status !== 'ok') return;
    const [ahead, current] = groups[HARD.has(c.shape) ? 'hard' : 'everyday'];
    f.months.forEach((m, h) => ahead.add(m.point, c.truth.ahead[h], m.lo, m.hi));
    if (f.currentMonth) current.add(f.currentMonth.point, c.truth.current, f.currentMonth.lo, f.currentMonth.hi);
  });
  for (const [name, [ahead, current]] of Object.entries(groups)) {
    rows.push([`${level * 100}%`, name === 'hard' ? 'big shift, strong trend, strong season' : 'the six everyday kinds', ahead.held, ahead.sides, current.held, current.sides]);
  }
}
console.log(`${table(['level asked for', 'households', 'next months: inside', 'below / above', 'month in progress: inside', 'below / above'], rows)}\n`);

const LENGTHS = [['4 or 5', 5], ['6 to 11', 11], ['12 or more', Infinity]];
const byLength = LENGTHS.map(() => [new Score(), new Score()]);
cases.forEach((c, k) => {
  const f = forecasts[k];
  if (f.status !== 'ok') return;
  const [ahead, current] = byLength[LENGTHS.findIndex(([, most]) => f.backtest.completeMonths <= most)];
  f.months.forEach((m, h) => ahead.add(m.point, c.truth.ahead[h], m.lo, m.hi));
  if (f.currentMonth) current.add(f.currentMonth.point, c.truth.current, f.currentMonth.lo, f.currentMonth.hi);
});
console.log('At the 80% level, by how much history the ledger has (all kinds of household):\n');
console.log(table(['complete months', 'next months: forecasts', 'inside', 'month in progress: forecasts', 'inside'],
  LENGTHS.map(([name], b) => [name, byLength[b][0].n, byLength[b][0].held, byLength[b][1].n, byLength[b][1].held])));
