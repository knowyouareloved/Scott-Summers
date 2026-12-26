// The forecast (src/engine/forecast.js) and its card (src/ui/forecast.js). Tests of the engine:
//   1. ledgers small enough to forecast by hand, so a wrong number fails, not just a crash;
//   2. the contract: which months, when there is a current month, when it refuses;
//   3. the replay is honest: every replayed forecast equals a real forecast made on the
//      ledger cut off at that point, also on a ledger without a row every day and on one
//      longer than the replay reaches;
//   4. out of sample: ledgers are cut, forecast, and scored against the months that were
//      held back, for accuracy against a naive baseline and for how often the range holds.
// Then the row query behind the forecast's trace, and what the card prints.
import { test, eq, ok, close } from './harness.js';
import { ledgerFromRows, scaledLedger } from './fixtures.js';
import { loadTransactions } from '../src/csv.js';
import { generateSampleCSV } from '../src/sample.js';
import { generateDemoFiles } from '../src/demo.js';
import { buildBatch } from '../src/engine/batch.js';
import { dayOfIso } from '../src/engine/calendar.js';
import { emptyLedger } from '../src/engine/ledger.js';
import { createEngine } from '../src/engine/engine.js';
import { forecastSpend, tQuantile, FORECAST } from '../src/engine/forecast.js';
import { queryRows } from '../src/engine/kernels.js';
import { forecastView, evidenceText, warningText, methodText, likelyOdds, percentText, axisTop } from '../src/ui/forecast.js';
import { traceSummary } from '../src/ui/trace.js';
import { monthYear } from '../src/ui/traces.js';

// ---------- building ledgers ----------

const pad = value => String(value).padStart(2, '0');
const daysIn = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();   // month 1-12
const iso = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`;
const batchOf = rows => buildBatch(ledgerFromRows(rows));
const forecastOf = (rows, opts) => forecastSpend(batchOf(rows), opts);
const until = (rows, date) => rows.filter(row => row.date <= date);

/** [year, month] of the month `offset` months after year-month. */
function monthAfter(year, month, offset) {
  const ordinal = year * 12 + month - 1 + offset;
  return [Math.floor(ordinal / 12), (ordinal % 12) + 1];
}

/**
 * A ledger to forecast by hand. Each month: RENT on the 1st (a bill) and two
 * MERCADONA charges, one on the 10th and one on the last day, each half of that month's
 * `everyday` amount (two charges a month, so it is not a bill).
 */
function handLedger(everyday, { start = [2026, 1], rent = () => 1000 } = {}) {
  const rows = [];
  everyday.forEach((amount, k) => {
    const [year, month] = monthAfter(start[0], start[1], k);
    rows.push({ date: iso(year, month, 1), description: 'RENT LANDLORD', amount: -rent(k) });
    rows.push({ date: iso(year, month, 10), description: 'MERCADONA', amount: -amount / 2 });
    rows.push({ date: iso(year, month, daysIn(year, month)), description: 'MERCADONA', amount: -amount / 2 });
  });
  return rows;
}
const SIX = [300, 500, 400, 600, 200, 450];   // median 425; halves after the 10th: median 212.50
// A rent that is never "about the same amount": with SIX the months total
// 1300, 1800, 1400, 2300, 1200, 1750, median 1575.
const UNSTEADY = k => [1000, 1300, 1000, 1700, 1000, 1300][k];

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A seeded household with a row on every day (so a ledger cut at any date ends on that
 * date): rent that drifts a day or two, three subscriptions, weekly groceries, daily small
 * spending, and now and then a large one-off. `shape` bends it: 'steady', 'growing'
 * (everyday spending rises 2% a month) or 'lumpy' (a large one-off most months).
 */
function household(seed, months, { start = [2024, 3], shape = 'steady' } = {}) {
  const rand = mulberry32(seed);
  const between = (lo, hi) => lo + rand() * (hi - lo);
  const cents = value => Math.round(value * 100) / 100;
  const rent = Math.round(between(600, 1400));
  const subscriptions = [['NETFLIX.COM', 15.99, 7], ['SPOTIFY STOCKHOLM', 10.99, 12], ['BASIC-FIT GYM', 29.99, 2]];
  const groceries = between(40, 90), small = between(4, 14), oneOffChance = shape === 'lumpy' ? 0.6 : 0.12;
  const rows = [];
  for (let k = 0; k < months; k++) {
    const [year, month] = monthAfter(start[0], start[1], k);
    const growth = shape === 'growing' ? 1.02 ** k : 1;
    rows.push({ date: iso(year, month, 1 + Math.floor(rand() * 3)), description: 'RENT LANDLORD', amount: -rent });
    rows.push({ date: iso(year, month, 28), description: 'PAYROLL ACME', amount: 2400 });
    for (const [name, price, day] of subscriptions) rows.push({ date: iso(year, month, day), description: name, amount: -price });
    for (let day = 1; day <= daysIn(year, month); day++) {
      rows.push({ date: iso(year, month, day), description: 'CAFE COMERCIAL', amount: -cents(small * growth * between(0.3, 1.7)) });
      if (day % 7 === 3) rows.push({ date: iso(year, month, day), description: 'MERCADONA', amount: -cents(groceries * growth * between(0.6, 1.4)) });
      if (rand() < 0.08) rows.push({ date: iso(year, month, day), description: 'ZARA ESPANA', amount: -cents(between(20, 120) * growth) });
    }
    if (rand() < oneOffChance) {
      const day = 1 + Math.floor(rand() * 28);
      rows.push({ date: iso(year, month, day), description: 'APPLE STORE', amount: -cents(between(300, 1500)) });
    }
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const spendOf = (rows, year, month) => {
  const key = `${year}-${pad(month)}`;
  let cents = 0;
  for (const row of rows) if (row.amount < 0 && row.date.startsWith(key)) cents += Math.round(-row.amount * 100);
  return cents / 100;
};
const medianOf = values => {
  const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// ---------- 1. forecasts that can be worked out by hand ----------

test('forecast: next months = bills at their latest amount + median of everything else', () => {
  const f = forecastOf(handLedger(SIX));
  eq([f.status, f.asOf, f.currentMonth], ['ok', '2026-06-30', null]);
  eq(f.months.map(m => [m.month, m.point, m.bills, m.everyday]), [['2026-07', 1425, 1000, 425], ['2026-08', 1425, 1000, 425], ['2026-09', 1425, 1000, 425]],
    'rent 1000 + median(300, 500, 400, 600, 200, 450) = 425;');
  eq(f.basis.months, ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']);
  eq(f.basis.bills, [{
    merchant: 'rent landlord', cadence: 'monthly', amount: 1000, usualDay: 1, lastCharged: '2026-06',
    due: ['2026-07', '2026-08', '2026-09'], state: null,
  }]);
  eq([f.basis.everyday, f.basis.stopped, f.basis.currentMonth], [425, [], null]);
  eq([f.level, f.horizon], [0.8, 3]);
});

test('forecast: the median is taken over the last six complete months only', () => {
  const f = forecastOf(handLedger([5000, 5000, 5000, ...SIX], { start: [2025, 10] }));
  eq(f.months[0].point, 1425, 'three expensive months that are older than the window change nothing;');
  eq(f.basis.months.length, FORECAST.WINDOW);
});

test('forecast: a price change in a bill is used at once, and three charges in a row make a new bill', () => {
  const raised = forecastOf(handLedger(SIX, { rent: k => (k === 5 ? 1100 : 1000) }));
  eq([raised.months[0].bills, raised.months[0].point], [1100, 1525], 'the latest rent, not the median rent;');

  const rows = handLedger(SIX);
  for (const month of [4, 5, 6]) rows.push({ date: iso(2026, month, 15), description: 'NEW GYM MEMBERSHIP', amount: -20 });
  const added = forecastOf(rows);
  eq(added.basis.bills.map(r => [r.merchant, r.amount]), [['rent landlord', 1000], ['new gym membership', 20]]);
  eq([added.basis.everyday, added.months[0].point], [425, 1445], 'three months of a new charge are enough to carry it forward;');
});

test('forecast: two similar purchases a month apart are not a bill', () => {
  // Two trips to IKEA, 560 on 10 May and 570 on 10 June. Had they been taken for a bill, every
  // month ahead would be 1000 + 570 + 425 = 1995 with a narrow range around it.
  const rows = handLedger(SIX);
  rows.push({ date: '2026-05-10', description: 'IKEA MADRID', amount: -560 }, { date: '2026-06-10', description: 'IKEA MADRID', amount: -570 });
  const f = forecastOf(rows);
  eq(f.basis.bills.map(r => r.merchant), ['rent landlord']);
  eq(f.months.map(m => [m.bills, m.everyday, m.point]), new Array(3).fill([1000, 550, 1550]), 'median(300, 500, 400, 600, 760, 1020) = 550;');
  // A third one in July does make it look like a bill: that is the rule, and its price.
  rows.push(...handLedger([400], { start: [2026, 7] }), { date: '2026-07-10', description: 'IKEA MADRID', amount: -565 });
  eq(forecastOf(rows).basis.bills.map(r => r.merchant), ['rent landlord', 'ikea madrid']);
});

test('forecast: a charge that is not steady is not a bill, it joins everything else', () => {
  // 1300 is more than 1.25 × 1000: no longer "about the same amount".
  const f = forecastOf(handLedger(SIX, { rent: k => (k === 5 ? 1300 : 1000) }));
  eq(f.basis.bills, []);
  eq([f.months[0].point, f.months[0].bills], [1450, 0], 'median(1300, 1500, 1400, 1600, 1200, 1750);');
  // Twice in one month is not "once a month" either.
  const twice = handLedger(SIX);
  twice.push({ date: iso(2026, 6, 20), description: 'RENT LANDLORD', amount: -1000 });
  eq(forecastOf(twice).basis.bills, []);
});

test('forecast: the current month = spent so far + bills still due + median rest of the month', () => {
  const history = handLedger(SIX);
  // Rent has arrived, and the ledger stops on the 10th: after the 10th each earlier month
  // spent half of its everyday amount, median 212.50.
  const arrived = forecastOf([...history,
    { date: '2026-07-01', description: 'RENT LANDLORD', amount: -1000 },
    { date: '2026-07-10', description: 'MERCADONA', amount: -150 }]);
  eq(arrived.asOf, '2026-07-10');
  const { lo, hi, ...parts } = arrived.currentMonth;
  eq(parts, { month: '2026-07', spentSoFar: 1150, point: 1362.5, billsDue: 0, everydayRest: 212.5 });
  ok(lo >= 1150 && lo < 1362.5 && hi > 1362.5, `${lo} to ${hi}`);
  eq(arrived.basis.currentMonth, { day: 10 });
  eq(arrived.basis.bills[0].state, 'arrived');
  eq(arrived.months.map(m => [m.month, m.point]), [['2026-08', 1425], ['2026-09', 1425], ['2026-10', 1425]],
    'the months after are forecast from complete months only;');

  // The ledger stops on the 3rd and rent (usually the 1st) is not there yet: still due.
  const due = forecastOf([...history, { date: '2026-07-03', description: 'MERCADONA', amount: -150 }]);
  eq([due.currentMonth.spentSoFar, due.currentMonth.billsDue, due.currentMonth.everydayRest, due.currentMonth.point], [150, 1000, 425, 1575], '150 + rent 1000 + median 425;');
  eq([due.basis.currentMonth, due.basis.bills[0].state], [{ day: 3 }, 'due']);

  // The 10th and still no rent: more than three days late, so it is not expected this month.
  const missed = forecastOf([...history, { date: '2026-07-10', description: 'MERCADONA', amount: -150 }]);
  eq([missed.currentMonth.point, missed.basis.bills[0].state], [362.5, 'missed']);
  eq(missed.months[0].point, 1425, 'one late month does not take it out of the months ahead;');
});

test('forecast: the range of a month in progress is built only on what is still to come', () => {
  // The same ledger twice, cut on the 10th; the second has bought a laptop for 50,000 that day.
  // What is still to come is the same, so the range around it must be: a large amount already
  // spent is known to the cent and may not widen anything.
  const rows = until(household(42, 13, { start: [2025, 1] }), '2026-01-10');
  const plain = forecastOf(rows).currentMonth;
  const laptop = forecastOf([...rows, { date: '2026-01-10', description: 'LAPTOP SHOP', amount: -50000 }]).currentMonth;
  close(laptop.spentSoFar, plain.spentSoFar + 50000, 0.001);
  close(laptop.point - laptop.spentSoFar, plain.point - plain.spentSoFar, 0.011);
  close(laptop.hi - laptop.spentSoFar, plain.hi - plain.spentSoFar, 0.011, 'the same reach above what is spent;');
  close(laptop.lo - laptop.spentSoFar, plain.lo - plain.spentSoFar, 0.011, 'and the same below;');
  ok(plain.lo > plain.spentSoFar && plain.hi - plain.lo < plain.point, `a real range: ${plain.lo} to ${plain.hi} around ${plain.point}`);

  // Late in the month, with nothing varying in what is left, the range still has a width.
  const flat = [...handLedger(new Array(8).fill(400)), { date: '2026-09-01', description: 'RENT LANDLORD', amount: -1000 },
    { date: '2026-09-27', description: 'MERCADONA', amount: -200 }];
  const late = forecastOf(flat).currentMonth;
  eq([late.point, late.spentSoFar], [1400, 1200]);
  ok(late.lo < late.point && late.hi > late.point && late.hi < 1700, `${late.lo} to ${late.hi}`);
});

test('forecast: months without spending widen the range downwards, not to twenty times the forecast', () => {
  // A year of statements in which March to July hold a salary and nothing else.
  const rows = household(42, 12, { start: [2025, 1] }).filter(row => row.amount > 0 || row.date < '2025-03' || row.date >= '2025-08');
  const f = forecastOf(rows);
  eq([f.status, f.backtest.completeMonths], ['ok', 12]);
  const { point, lo, hi } = f.months[0];
  ok(hi < 2 * point, `the range above ${point} ends at ${hi}`);
  ok(lo < 0.25 * point, `a month of nothing has happened five times: the range reaches down to ${lo}`);
  // The replay scores the empty months as what they were, and makes no forecast from a window
  // that is mostly empty: the page would have shown none.
  const made = f.backtest.folds.filter(fold => fold.lead === 1);
  ok(made.some(fold => fold.actual === 0 && !fold.inside), 'an empty month is a miss of the forecast made before it');
  ok(!made.some(fold => fold.point === 0), 'no forecast of nothing');
  eq(made.filter(fold => fold.madeAfter >= '2025-05' && fold.madeAfter <= '2025-07').length, 0, 'none made while most of the window was empty');
});

test('forecast: a one-off does not move the point, it widens the range above it', () => {
  const calm = [400, 420, 380, 410, 390, 405, 415, 395, 400, 410];
  const quiet = forecastOf(handLedger(calm, { start: [2025, 9] }));
  const rows = handLedger(calm, { start: [2025, 9] });
  rows.push({ date: '2026-03-14', description: 'APPLE STORE', amount: -1299 });
  const shocked = forecastOf(rows);
  eq(shocked.months[0].point, quiet.months[0].point);
  ok(shocked.months[0].hi > quiet.months[0].hi + 100, `hi should rise: ${quiet.months[0].hi} → ${shocked.months[0].hi}`);
  close(shocked.months[0].lo, quiet.months[0].lo, 25);   // the months below the point were not touched
});

test('forecast: a miss older than the replay reaches no longer shapes the range', () => {
  // Forty calm months. A 3,000 one-off 30 months before the last one is behind the 24 forecasts
  // the range is built from and behind the six months each of them looked back on; the same
  // one-off 10 months back is among them.
  const everyday = Array.from({ length: 40 }, (_, k) => 400 + (k * 7) % 30);   // January 2023 to April 2026
  const withOneOff = (monthsBack, later = []) => {
    const [year, month] = monthAfter(2023, 1, 39 - monthsBack);
    return forecastOf([...handLedger(everyday, { start: [2023, 1] }), { date: iso(year, month, 14), description: 'APPLE STORE', amount: -3000 }, ...later]);
  };
  const quiet = forecastOf(handLedger(everyday, { start: [2023, 1] }));
  eq(FORECAST.REPLAY_MONTHS, 24);
  eq(withOneOff(30).months, quiet.months, 'forgotten;');
  const recent = withOneOff(10).months[0];
  ok(recent.point === quiet.months[0].point && recent.hi > quiet.months[0].hi + 200, `remembered: ${quiet.months[0].hi} → ${recent.hi}`);
  // The same for a month in progress: May 2026, cut on the 10th, the one-off on a 14th.
  const may = [{ date: '2026-05-01', description: 'RENT LANDLORD', amount: -1000 }, { date: '2026-05-10', description: 'MERCADONA', amount: -200 }];
  const quietMay = forecastOf([...handLedger(everyday, { start: [2023, 1] }), ...may]).currentMonth;
  eq(withOneOff(30, may).currentMonth, quietMay, 'forgotten;');
  ok(withOneOff(10, may).currentMonth.hi > quietMay.hi + 200, `remembered: ${quietMay.hi} → ${withOneOff(10, may).currentMonth.hi}`);
});

test('forecast: a lasting change is followed once most of the window has seen it', () => {
  const before = [400, 420, 380, 410, 390, 405], after = [800, 820, 790, 810];
  const point = everyday => forecastOf(handLedger(everyday, { start: [2025, 1] })).months[0].point - 1000;
  close(point([...before, ...after.slice(0, 2)]), 407.5, 0.01);   // 2 of 6 months: still the old level
  close(point([...before, ...after]), 795, 0.01);                 // 4 of 6: median(390, 405, 790, 800, 810, 820)
});

test('forecast: a ledger that never varies is forecast exactly, and its range narrows with history', () => {
  const flat = months => forecastOf(handLedger(new Array(months).fill(500), { start: [2024, 1] }));
  const short = flat(4), long = flat(24);
  eq([short.months[0].point, long.months[0].point], [1500, 1500]);
  const width = f => f.months[0].hi / f.months[0].lo;
  ok(width(short) > width(long) && width(long) > 1, `the prior fades: ${width(short).toFixed(3)} → ${width(long).toFixed(3)}`);
  eq(long.backtest.monthsAhead[0].medianError, 0);
  // With no measured miss at all the range is the prior alone: √1500 × (1 ± t(0.9, 3 dof) × 0.1), squared.
  const reach = tQuantile(0.9, 3) * FORECAST.PRIOR_SCALE;
  close(short.months[2].hi, Math.round(1500 * (1 + reach) ** 2 * 100) / 100, 0.011);
  close(short.months[2].lo, Math.round(1500 * (1 - reach) ** 2 * 100) / 100, 0.011);
});

// ---------- 2. the contract ----------

test('forecast: no current month when the ledger ends in the last three days of its month', () => {
  const rows = household(7, 14, { start: [2025, 1] });   // January 2025 to February 2026
  const cases = [
    ['2025-11-27', '2025-11', '2025-12'],   // 30-day month: the 27th is in progress
    ['2025-11-28', null, '2025-12'],        // the 28th is within the final three days
    ['2025-12-28', '2025-12', '2026-01'],   // 31-day month: the 28th is not
    ['2025-12-29', null, '2026-01'],
    ['2026-02-25', '2026-02', '2026-03'],   // February 2026 has 28 days
    ['2026-02-26', null, '2026-03'],
  ];
  for (const [asOf, current, first] of cases) {
    const f = forecastOf(until(rows, asOf));
    eq([f.status, f.asOf, f.currentMonth?.month ?? null, f.months[0].month], ['ok', asOf, current, first], asOf);
    eq(f.backtest.firstLead, current ? 2 : 1, `${asOf} lead`);
  }
});

test('forecast: months run over the year end, and horizon and level are honoured', () => {
  const rows = household(3, 16, { start: [2025, 9] });
  const f = forecastOf(until(rows, '2026-11-12'), { horizon: 5, level: 0.5 });
  eq(f.currentMonth.month, '2026-11');
  eq(f.months.map(m => m.month), ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04']);
  eq([f.horizon, f.level], [5, 0.5]);
  const wide = forecastOf(until(rows, '2026-11-12'), { horizon: 5, level: 0.95 });
  for (let k = 0; k < 5; k++) {
    eq(wide.months[k].point, f.months[k].point);
    ok(wide.months[k].lo < f.months[k].lo && wide.months[k].hi > f.months[k].hi, 'a higher level is a wider range');
  }
  ok(wide.currentMonth.hi > f.currentMonth.hi && wide.currentMonth.lo <= f.currentMonth.lo);
});

test('forecast: any horizon up to the maximum and any level between 0 and 1 are honoured, the rest refused in words', () => {
  const batch = batchOf(until(household(3, 16, { start: [2025, 9] }), '2026-11-12'));
  const usual = forecastSpend(batch);
  eq([usual.horizon, usual.level, usual.months.length], [3, 0.8, 3], 'the defaults');
  for (const opts of [undefined, null, {}, { horizon: undefined, level: undefined }, 7, 'x']) eq(forecastSpend(batch, opts), usual, `no options: ${JSON.stringify(opts)}`);

  for (const horizon of [1, 12, 13, FORECAST.MAX_HORIZON]) {
    const f = forecastSpend(batch, { horizon });
    eq([f.status, f.horizon, f.months.length], ['ok', horizon, horizon], `horizon ${horizon}`);
    eq(f.months.slice(0, 3), usual.months.slice(0, Math.min(3, horizon)), 'the nearer months do not depend on how far one asks');
    ok(f.months.every(m => m.lo <= m.point && m.point <= m.hi && Number.isFinite(m.hi)));
  }
  eq(forecastSpend(batch, { horizon: 13 }).months.at(-1).month, '2027-12');

  // A narrower level is a narrower range around the same point, down to almost nothing and up to almost everything.
  const levels = [1e-9, 0.01, 0.3, 0.5, 0.8, 0.99, 0.999999];
  const byLevel = levels.map(level => forecastSpend(batch, { level }));
  byLevel.forEach((f, k) => {
    eq([f.status, f.level, f.months[0].point, f.currentMonth.point], ['ok', levels[k], usual.months[0].point, usual.currentMonth.point], `level ${levels[k]}`);
    for (const m of [...f.months, f.currentMonth]) ok(m.lo >= 0 && m.lo <= m.point && m.point <= m.hi && Number.isFinite(m.hi), `level ${levels[k]}: ordered and finite`);
    if (!k) return;
    const narrower = byLevel[k - 1];
    ok(f.months[0].lo < narrower.months[0].lo && f.months[0].hi > narrower.months[0].hi, `${levels[k]} is wider than ${levels[k - 1]}`);
    ok(f.currentMonth.lo <= narrower.currentMonth.lo && f.currentMonth.hi > narrower.currentMonth.hi);
  });
  ok(byLevel[0].months[0].hi - byLevel[0].months[0].lo < 0.02, 'a level of almost nothing is the point');
  eq(forecastSpend(batch, { level: 0.3 }).months[0].lo > usual.months[0].lo, true, 'a 30% range is not the 80% one');

  // What cannot be honoured is refused like a ledger that is too short: no numbers, and the reason names the option.
  const refusals = [
    [{ horizon: 0 }, /horizon/], [{ horizon: -1 }, /horizon/], [{ horizon: 2.5 }, /horizon/], [{ horizon: FORECAST.MAX_HORIZON + 1 }, /horizon.*1 to 24.*25/],
    [{ horizon: '3' }, /horizon/], [{ horizon: NaN }, /horizon/], [{ horizon: Infinity }, /horizon/],
    [{ level: 0 }, /level/], [{ level: 1 }, /level.*between 0 and 1.*1/], [{ level: -0.2 }, /level/], [{ level: 80 }, /level/], [{ level: NaN }, /level/], [{ level: '0.9' }, /level/],
    [{ horizon: 99, level: 7 }, /horizon/],
  ];
  for (const [opts, pattern] of refusals) {
    const f = forecastSpend(batch, opts);
    eq([f.status, f.asOf, f.currentMonth, f.months], ['insufficient', '2026-11-12', null, []], JSON.stringify(opts));
    ok(pattern.test(f.reason), `${JSON.stringify(opts)}: "${f.reason}"`);
  }
  eq(forecastSpend(buildBatch(emptyLedger()), { horizon: 99 }).status, 'insufficient', 'an empty ledger with a bad option: still no throw');
});

test('forecast: every range is ordered, never negative, and never below what is already spent', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const months = 5 + (seed % 20);
    const rows = household(seed, months, { shape: ['steady', 'growing', 'lumpy'][seed % 3] });
    const [year, month] = monthAfter(2024, 3, months - 1);
    const f = forecastOf(until(rows, iso(year, month, 1 + (seed * 7) % 28)));
    eq(f.status, 'ok', `seed ${seed}`);
    for (const m of [...f.months, ...(f.currentMonth ? [f.currentMonth] : [])]) {
      ok(m.lo >= 0 && m.lo <= m.point && m.point <= m.hi, `seed ${seed} ${m.month}: ${m.lo} ≤ ${m.point} ≤ ${m.hi}`);
      ok([m.lo, m.point, m.hi].every(v => Number.isFinite(v) && Math.round(v * 100) === +(v * 100).toFixed(6)), 'whole cents');
    }
    if (f.currentMonth) {
      const c = f.currentMonth;
      ok(c.lo >= c.spentSoFar && c.point >= c.spentSoFar, `seed ${seed}: the month cannot end below what is spent`);
      eq(Math.round((c.spentSoFar + c.billsDue + c.everydayRest) * 100), Math.round(c.point * 100), `seed ${seed} parts`);
    }
    for (const m of f.months) eq(Math.round((m.bills + m.everyday) * 100), Math.round(m.point * 100), `seed ${seed} parts`);
  }
});

test('forecast: too little history is refused in plain words, with nothing drawn', () => {
  const refused = (f, pattern, label) => {
    eq([f.status, f.currentMonth, f.months], ['insufficient', null, []], label);
    ok(pattern.test(f.reason), `${label}: "${f.reason}"`);
    eq(f.backtest.requiredMonths, FORECAST.MIN_MONTHS);
  };
  const empty = forecastSpend(buildBatch(emptyLedger()));
  refused(empty, /no transactions/, 'empty');
  eq(empty.asOf, null);
  refused(forecastOf([{ date: '2026-03-14', description: 'CAFE', amount: -3.2 }]), /needs 4 complete months.*has 0/, 'one row');
  refused(forecastOf(handLedger(SIX.slice(0, 3))), /has 3\./, 'three complete months');
  eq(forecastOf(handLedger(SIX.slice(0, 4))).status, 'ok', 'four are enough');

  // An export that starts mid-month: that month is not complete and does not count.
  const rows = household(5, 5, { start: [2026, 1] });   // January to May
  const midStart = rows.filter(row => row.date >= '2026-01-12');
  eq([forecastOf(rows).backtest.completeMonths, forecastOf(midStart).backtest.completeMonths], [5, 4]);
  // …and one that also stops mid-month has February, March and April only.
  refused(forecastOf(until(midStart, '2026-05-12')), /has 3\./, 'partial first month and a month in progress');
  eq(forecastOf(until(rows, '2026-05-12')).status, 'ok', 'the same cut with January whole');

  // Income only: months exist, spending does not.
  const income = [];
  for (let month = 1; month <= 8; month++) {
    income.push({ date: iso(2026, month, 1), description: 'PAYROLL', amount: 2000 }, { date: iso(2026, month, 28), description: 'PAYROLL', amount: 150 });
  }
  refused(forecastOf(income), /no spending/, 'income only');
  // Spending in fewer than half of the recent months: there is no typical month.
  const sparse = income.concat([{ date: '2026-07-15', description: 'IKEA', amount: -300 }, { date: '2026-08-15', description: 'IKEA', amount: -10 }]);
  refused(forecastOf(sparse), /no typical month/, 'mostly empty months');
});

test('forecast: months with no rows are missing, not zero, and old history is not stretched', () => {
  const rows = household(11, 30, { start: [2024, 1] });   // January 2024 to June 2026
  const whole = forecastOf(rows);
  // A hole long ago: March to May 2024 never exported.
  const holed = forecastOf(rows.filter(row => row.date < '2024-03-01' || row.date >= '2024-06-01'));
  eq(holed.status, 'ok');
  eq(holed.months, whole.months.map((m, k) => ({ ...m, lo: holed.months[k].lo, hi: holed.months[k].hi })), 'same points;');
  ok(holed.backtest.completeMonths === whole.backtest.completeMonths - 3);
  ok(!holed.backtest.folds.some(fold => fold.month >= '2024-03' && fold.month <= '2024-05'), 'no fold scores a missing month');

  // A hole right before today: January to March 2026 missing, April in progress.
  const recent = rows.filter(row => row.date < '2026-02-01' || (row.date >= '2026-04-01' && row.date <= '2026-04-14'));
  const lagged = forecastOf(recent);
  eq([lagged.status, lagged.currentMonth.month, lagged.months[0].month, lagged.backtest.firstLead], ['ok', '2026-04', '2026-05', 4]);
  // Six months missing: refuse.
  const stale = forecastOf(rows.filter(row => row.date < '2025-10-01' || (row.date >= '2026-04-01' && row.date <= '2026-04-14')));
  eq(stale.status, 'insufficient');
  ok(/last complete month is 2025-09/.test(stale.reason), stale.reason);
});

test('forecast: deterministic, does not touch the batch, and takes any batch the engine can build', () => {
  const batch = batchOf(until(household(21, 18), '2025-07-19'));
  const before = JSON.stringify([Array.from(batch.day), Array.from(batch.cents), Array.from(batch.merchant), batch.months]);
  const first = forecastSpend(batch);
  eq(forecastSpend(batch), first);
  eq(forecastSpend(batch, { level: 0.9 }).months.map(m => m.point), first.months.map(m => m.point));
  eq(forecastSpend(batch), first, 'a call with other options in between changes nothing');
  eq(JSON.stringify([Array.from(batch.day), Array.from(batch.cents), Array.from(batch.merchant), batch.months]), before);
  eq(JSON.parse(JSON.stringify(first)), first, 'plain data: it crosses the worker boundary');

  // Ten years, one row a day and nothing else.
  const decade = [];
  for (let k = 0; k < 120; k++) {
    const [year, month] = monthAfter(2016, 1, k);
    for (let day = 1; day <= daysIn(year, month); day++) decade.push({ date: iso(year, month, day), description: 'CAFE', amount: -(3 + ((k * 31 + day * 7) % 11)) });
  }
  const long = forecastOf(decade);
  eq([long.status, long.months[0].month, long.backtest.folds.filter(fold => fold.lead === 1).length], ['ok', '2026-01', FORECAST.REPLAY_MONTHS]);
  // A hundred thousand rows from the scale fixture, and odd rows: zero amounts cannot be loaded
  // by the engine, but a description of '' and a refund-only month can.
  eq(forecastSpend(buildBatch(scaledLedger({ rows: 100_000 }))).status, 'ok');
  const odd = handLedger(SIX).concat([{ date: '2026-07-31', description: '', amount: 12 }, { date: '2026-08-31', description: '', amount: -1 }]);
  eq(forecastOf(odd).status, 'ok');
});

test('forecast: 400 random ledgers (any century, any size of amount, holes, income only) never throw', () => {
  let forecasts = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const rand = mulberry32(seed);
    const count = Math.floor(rand() * rand() * 500) + (rand() < 0.1 ? 0 : 1);
    const start = Date.UTC(1900 + Math.floor(rand() * 290), Math.floor(rand() * 12), 1 + Math.floor(rand() * 28));
    const span = 1 + Math.floor(rand() * rand() * 3000);                  // days
    const scale = [0.01, 1, 100, 1e6, 1e9][Math.floor(rand() * 5)];
    const merchants = 1 + Math.floor(rand() * 30);
    const incomeShare = rand() < 0.1 ? 1 : rand() * 0.3;
    const holeFrom = rand() < 0.3 ? rand() : 2, holeLength = rand() * 0.5;   // a stretch of the span with no rows
    const rows = [];
    for (let k = 0; k < count; k++) {
      const where = rand();
      if (where > holeFrom && where < holeFrom + holeLength) continue;
      const amount = Math.max(0.01, Math.round(rand() * rand() * scale * 100) / 100) * (rand() < incomeShare ? 1 : -1);
      const date = new Date(start + Math.floor(where * span) * 86_400_000).toISOString().slice(0, 10);
      rows.push({ date, description: rand() < 0.05 ? '' : `SHOP ${Math.floor(rand() * merchants)}`, amount });
    }
    const opts = [undefined, { horizon: 1 + Math.floor(rand() * FORECAST.MAX_HORIZON), level: 0.001 + rand() * 0.998 }, { horizon: 1 + Math.floor(rand() * 3) }, { horizon: -1, level: 5 }][seed % 4];
    const f = forecastOf(rows, opts);
    if (f.status !== 'ok') {
      ok(f.reason.length > 20 && f.months.length === 0 && f.currentMonth === null, `seed ${seed}`);
      continue;
    }
    forecasts++;
    eq(f.months.length, f.horizon, `seed ${seed}`);
    for (const m of [...f.months, ...(f.currentMonth ? [f.currentMonth] : [])]) {
      ok(m.lo >= 0 && m.lo <= m.point && m.point <= m.hi && Number.isFinite(m.hi), `seed ${seed} ${m.month}: ${m.lo} ≤ ${m.point} ≤ ${m.hi}`);
    }
    ok(!f.currentMonth || f.currentMonth.lo >= f.currentMonth.spentSoFar, `seed ${seed}`);
    ok(forecastView(f, { fmt: String }).chart.columns.every(c => c.lo >= 0 && c.hi <= 100), `seed ${seed}: the chart stays inside its plot`);
  }
  ok(forecasts > 130, `${forecasts} of the 400 were long enough to forecast`);
});

test('forecast: Student-t quantiles match the printed tables', () => {
  for (const [p, dof, expected] of [[0.9, 1, 3.0777], [0.9, 3, 1.6377], [0.9, 10, 1.3722], [0.975, 4, 2.7764], [0.975, 10, 2.2281],
    [0.95, 30, 1.6973], [0.995, 5, 4.0321], [0.75, 2, 0.8165], [0.9, 200, 1.2858]]) {
    close(tQuantile(p, dof), expected, 2e-4);
  }
  close(tQuantile(0.5, 7), 0, 1e-9);
});

// ---------- 3. the replay is what the page would have shown ----------

const shown = ({ month, point, lo, hi }) => ({ month, point, lo, hi });
const current = ({ month, spentSoFar, point, lo, hi }) => ({ month, spentSoFar, point, lo, hi });
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

test('backtest: every replayed month equals a forecast made on the ledger cut off there', () => {
  const rows = household(42, 13, { start: [2025, 4] });   // April 2025 to April 2026
  const f = forecastOf(rows);
  eq(f.backtest.completeMonths, 13);
  eq(f.backtest.folds.filter(fold => fold.lead === 1).length, 10, 'origins: months 3 to 12');
  for (const fold of f.backtest.folds) {
    const [year, month] = fold.madeAfter.split('-').map(Number);
    const then = forecastOf(until(rows, iso(year, month, daysIn(year, month))));
    // With three months behind it the method has a number, and the replay scores it, but the
    // page would not have shown it yet: nothing had been checked.
    if (fold.madeAfter === '2025-06') eq(then.status, 'insufficient', 'three months');
    else eq(shown(then.months[fold.lead - 1]), shown(fold), `made after ${fold.madeAfter}, lead ${fold.lead}`);
    const actual = spendOf(rows, ...fold.month.split('-').map(Number));
    eq([fold.actual, fold.inside], [actual, actual >= fold.lo && actual <= fold.hi], `${fold.month} actual`);
    eq(fold.baseline, spendOf(rows, year, month), 'the baseline is the last complete month');
  }
  // The earliest replayed forecast had three months behind it and no error measured yet.
  const earliest = f.backtest.folds[0];
  eq([earliest.madeAfter, earliest.month], ['2025-06', '2025-07']);
});

test('backtest: every replayed current month equals a forecast made on that day of that month', () => {
  const rows = household(42, 13, { start: [2025, 4] });
  const f = forecastOf(until(rows, '2026-04-17'));
  const replay = f.backtest.currentMonth;
  eq([replay.day, replay.n, replay.folds.length], [17, 9, 9], 'months 4 to 12, each cut at the 17th');
  for (const fold of replay.folds) {
    const then = forecastOf(until(rows, `${fold.month}-17`));
    if (fold.month === '2025-07') eq(then.status, 'insufficient', 'three complete months before it: scored, not shown');
    else eq(current(then.currentMonth), current(fold), fold.month);
    eq([fold.day, fold.actual], [17, spendOf(rows, ...fold.month.split('-').map(Number))]);
  }
  eq(replay.inside, replay.folds.filter(fold => fold.inside).length);
});

/**
 * A ledger with four rows a month and none on most days: rent, two shops and one more, on days
 * that move from month to month.
 */
function sparseLedger(months, { start = [2024, 1] } = {}) {
  const rows = [];
  for (let k = 0; k < months; k++) {
    const [year, month] = monthAfter(start[0], start[1], k);
    const days = [1 + (k * 2) % 3, 6 + (k * 5) % 7, 14 + (k * 3) % 8, 22 + (k * 4) % 5];
    rows.push({ date: iso(year, month, days[0]), description: 'RENT LANDLORD', amount: -800 });
    rows.push({ date: iso(year, month, days[1]), description: 'MERCADONA', amount: -(120 + (k * 37) % 90) });
    rows.push({ date: iso(year, month, days[2]), description: 'MERCADONA', amount: -(80 + (k * 53) % 140) });
    rows.push({ date: iso(year, month, days[3]), description: 'ZARA ESPANA', amount: -(30 + (k * 71) % 260) });
  }
  return rows;
}
/** Bills that come and go, for the replay to keep up with: a quarterly one, a yearly one, a gym that is cancelled. */
function comingAndGoing(months, { start = [2024, 1] } = {}) {
  const rows = [];
  for (let k = 0; k < months; k++) {
    const [year, month] = monthAfter(start[0], start[1], k);
    if (k % 3 === 1) rows.push({ date: iso(year, month, 19), description: 'COMUNIDAD PROPIETARIOS', amount: -(150 + (k % 2)) });
    if (k % 12 === 4) rows.push({ date: iso(year, month, 9), description: 'SEGUROS MAPFRE', amount: -(480 + k) });
    if (k >= 5 && k < months - 9) rows.push({ date: iso(year, month, 11), description: 'BASIC-FIT GYM', amount: -29.99 });
  }
  return rows;
}
/** The date of the last row of `rows` in `month` ('YYYY-MM') on or before its day `day`. */
const lastRowBy = (rows, month, day) => rows.filter(row => row.date.startsWith(month) && row.date <= `${month}-${pad(day)}`).at(-1)?.date;

test('backtest: on a ledger without a row every day, "today" in a replayed month is the day of its last row', () => {
  for (const extras of [false, true]) {
    const all = [...sparseLedger(16), ...(extras ? comingAndGoing(16) : [])].sort(byDate);
    const rows = until(all, '2025-04-12');                  // 15 complete months, and April in progress
    const f = forecastOf(rows);
    eq([f.status, f.currentMonth.month, f.backtest.currentMonth.folds.length], ['ok', '2025-04', 12], f.asOf);
    const today = +f.asOf.slice(8);
    eq(f.backtest.currentMonth.day, today);
    let moved = 0;
    for (const fold of f.backtest.currentMonth.folds) {
      // The page on that day: the ledger cut at the last row it had by that day of that month.
      const cut = lastRowBy(rows, fold.month, today);
      const then = forecastOf(until(rows, cut));
      if (+cut.slice(8) !== today) moved++;
      if (then.status === 'ok') eq(current(then.currentMonth), current(fold), `${fold.month}, as the ledger stood on ${cut}`);
      else eq(fold.month, '2024-04', 'only the first, with three months behind it');
    }
    ok(moved >= 5, `${moved} of the 12 months have no row on day ${today}`);
    // Months ahead, two months after the newest complete one: what the page showed all through
    // the month in between, here on its last row by the 20th.
    for (const fold of f.backtest.folds.filter(x => x.lead === 2)) {
      const [year, month] = monthAfter(...fold.madeAfter.split('-').map(Number), 1);
      const then = forecastOf(until(rows, lastRowBy(rows, `${year}-${pad(month)}`, 20)));
      if (then.status === 'ok') eq(shown(then.months[0]), shown(fold), `${fold.month}, made after ${fold.madeAfter}`);
      else eq(fold.madeAfter, '2024-03');
    }
  }
});

test('backtest: on a ledger longer than the replay reaches, a replayed range still rests on the misses known then', () => {
  // Five years. The replay shows the last 24 months; the range of the oldest of them was
  // built, at the time, from the 24 forecasts before it, so those are made again as well.
  const rows = [...household(77, 60, { start: [2021, 1] }), ...comingAndGoing(60, { start: [2021, 1] })].sort(byDate);
  const f = forecastOf(rows);
  const lead1 = f.backtest.folds.filter(fold => fold.lead === 1);
  eq([f.backtest.completeMonths, lead1.length, lead1[0].madeAfter], [60, FORECAST.REPLAY_MONTHS, '2023-12']);
  for (const fold of [...lead1.slice(0, 3), lead1[11], lead1.at(-1), ...f.backtest.folds.filter(x => x.lead === 3).slice(0, 2)]) {
    const [year, month] = fold.madeAfter.split('-').map(Number);
    const then = forecastOf(until(rows, iso(year, month, daysIn(year, month))));
    eq(shown(then.months[fold.lead - 1]), shown(fold), `made after ${fold.madeAfter}, lead ${fold.lead}`);
  }
  const cut = forecastOf(until(rows, '2025-12-14'));
  eq(cut.backtest.currentMonth.folds.length, FORECAST.REPLAY_MONTHS);
  for (const fold of [cut.backtest.currentMonth.folds[0], cut.backtest.currentMonth.folds[13], cut.backtest.currentMonth.folds.at(-1)]) {
    eq(current(forecastOf(until(rows, `${fold.month}-14`)).currentMonth), current(fold), `${fold.month}, on the 14th`);
  }
});

test('backtest: the summary is computed from the folds it comes with', () => {
  const f = forecastOf(until(household(9, 20), '2025-09-11'));
  eq(f.backtest.monthsAhead.map(s => s.lead), [1, 2, 3, 4], 'leads up to firstLead + horizon − 1');
  for (const summary of f.backtest.monthsAhead) {
    const folds = f.backtest.folds.filter(fold => fold.lead === summary.lead);
    eq([summary.n, summary.inside], [folds.length, folds.filter(fold => fold.inside).length]);
    close(summary.medianError, medianOf(folds.map(fold => Math.abs(fold.point - fold.actual) / fold.actual)), 1e-4);
    close(summary.baselineMedianError, medianOf(folds.map(fold => Math.abs(fold.baseline - fold.actual) / fold.actual)), 1e-4);
    const average = values => values.reduce((a, b) => a + b, 0) / values.length;
    close(summary.meanMiss, average(folds.map(fold => Math.abs(fold.point - fold.actual))), 0.006, 'the average miss, in money');
    close(summary.baselineMeanMiss, average(folds.map(fold => Math.abs(fold.baseline - fold.actual))), 0.006);
  }
  // The verdict is about the first forecast the page shows: here the month in progress.
  const { verdict, currentMonth } = f.backtest;
  eq(verdict, { about: 'currentMonth', n: currentMonth.n, inside: currentMonth.inside, meanMiss: currentMonth.meanMiss, holds: true });
  const whole = forecastOf(household(9, 20)).backtest;
  eq([whole.verdict.about, whole.verdict.n, whole.verdict.inside], ['months', whole.monthsAhead[0].n, whole.monthsAhead[0].inside]);
});

test('backtest: the verdict says when the ranges have not held, and nothing while there is too little to say', () => {
  // Ten quiet months teach narrow ranges; then every month is far from the one before.
  const wild = handLedger([400, 410, 395, 405, 400, 402, 398, 404, 401, 399, 1500, 60, 1700, 40, 1900, 50, 1600, 70], { start: [2025, 1] });
  const { verdict, monthsAhead } = forecastOf(wild).backtest;
  eq([verdict.about, verdict.n, verdict.inside], ['months', 15, monthsAhead[0].inside]);
  eq(verdict.holds, false, `${verdict.inside} of 15 inside an 80% range happens by chance less than one time in twenty`);
  // Where the line is: with 15 forecasts at 80%, 8 inside is too few (a 1.8% chance) and 9 is not (6.1%).
  const chance = (hits, n, level) => {
    let total = 0, ways = 1;
    for (let k = 0; k <= hits; k++) { total += ways * level ** k * (1 - level) ** (n - k); ways = (ways * (n - k)) / (k + 1); }
    return total;
  };
  ok(chance(8, 15, 0.8) < FORECAST.UNLIKELY && chance(9, 15, 0.8) > FORECAST.UNLIKELY, `${chance(8, 15, 0.8)} and ${chance(9, 15, 0.8)}`);
  ok(verdict.inside <= 8, `${verdict.inside} of 15 inside`);
  for (const seed of [3, 9, 21, 42]) {
    const { verdict: v } = forecastOf(household(seed, 20, { shape: 'lumpy' })).backtest;
    eq(v.holds, chance(v.inside, v.n, 0.8) >= FORECAST.UNLIKELY, `seed ${seed}: ${v.inside} of ${v.n}`);
  }
  // Fewer than five replayed forecasts: no verdict either way.
  const short = forecastOf(handLedger(SIX)).backtest.verdict;
  eq([short.n, short.holds], [3, null]);
  eq(forecastOf(handLedger(SIX.slice(0, 2))).backtest.verdict, { about: null, n: 0, inside: 0, meanMiss: null, holds: null });
  // A steady household holds.
  eq(forecastOf(household(42, 20)).backtest.verdict.holds, true);
});

// ---------- bills on a schedule ----------

test('bills: a quarterly bill is added in the months it falls due, and left out of the others and of the medians', () => {
  const rows = handLedger([...SIX, 300, 500, 400]);                    // January to September 2026
  for (const month of [1, 4, 7]) rows.push({ date: iso(2026, month, 14), description: 'COMUNIDAD PROPIETARIOS', amount: -(88 + month) });
  const f = forecastOf(rows);
  eq(f.basis.bills.map(b => [b.merchant, b.cadence, b.amount, b.lastCharged, b.due]), [
    ['rent landlord', 'monthly', 1000, '2026-09', ['2026-10', '2026-11', '2026-12']],
    ['comunidad propietarios', 'quarterly', 95, '2026-07', ['2026-10']],
  ]);
  eq(f.months.map(m => [m.month, m.bills, m.everyday, m.point]), [['2026-10', 1095, 425, 1520], ['2026-11', 1000, 425, 1425], ['2026-12', 1000, 425, 1425]],
    'the quarter is due in October at its latest amount; April to September hold 600, 200, 450, 300, 500, 400 besides the bills;');
  // Two quarterly charges are not enough, and neither are three that are not a quarter apart.
  eq(forecastOf(rows.filter(row => row.date !== '2026-01-14')).basis.bills.length, 1);
  const uneven = rows.map(row => (row.date === '2026-04-14' ? { ...row, date: '2026-05-14' } : row));
  eq(forecastOf(uneven).basis.bills.length, 1);

  // In the month it is due, before and after it has come.
  const october = [...rows, { date: '2026-10-01', description: 'RENT LANDLORD', amount: -1000 }, { date: '2026-10-10', description: 'MERCADONA', amount: -100 }];
  const before = forecastOf(october);
  eq([before.currentMonth.billsDue, before.basis.bills[1].state], [95, 'due'], 'usually by the 14th, and today is the 10th');
  const after = forecastOf([...october, { date: '2026-10-12', description: 'COMUNIDAD PROPIETARIOS', amount: -95 }]);
  eq([after.currentMonth.billsDue, after.basis.bills[1].state, after.currentMonth.spentSoFar], [0, 'arrived', 1195]);
});

test('bills: a yearly bill is believed after two charges a year apart that agree closely', () => {
  const yearly = (first, second, extra = []) => {
    const rows = handLedger(new Array(25).fill(400), { start: [2024, 1] });   // January 2024 to January 2026
    rows.push({ date: '2024-02-09', description: 'SEGUROS MAPFRE ANUAL', amount: -first }, { date: '2025-02-11', description: 'SEGUROS MAPFRE ANUAL', amount: -second }, ...extra);
    return forecastOf(rows);
  };
  const f = yearly(600, 640);
  eq(f.basis.bills.map(b => [b.merchant, b.cadence, b.amount, b.usualDay, b.due]), [
    ['rent landlord', 'monthly', 1000, 1, ['2026-02', '2026-03', '2026-04']], ['seguros mapfre anual', 'yearly', 640, 11, ['2026-02']]]);
  eq(f.months.map(m => m.point), [2040, 1400, 1400], 'February 2026: rent 1000 + insurance 640 + 400');
  // 700 after 600 is more than 10% apart: with only two charges to go by, not believed.
  eq(yearly(600, 700).months.map(m => m.point), [1400, 1400, 1400]);
  // The same merchant also charged in between: not a yearly bill.
  eq(yearly(600, 640, [{ date: '2024-08-20', description: 'SEGUROS MAPFRE ANUAL', amount: -75 }]).months[0].point, 1400);
});

test('bills: a bill that has stopped is in no forecast and no longer in the medians', () => {
  // A gym at 20 a month from January to June, cancelled; the ledger runs to September.
  const rows = handLedger(new Array(9).fill(400));
  for (let month = 1; month <= 6; month++) rows.push({ date: iso(2026, month, 15), description: 'BASIC-FIT GYM', amount: -20 });
  const f = forecastOf(rows);
  eq(f.basis.bills.map(b => b.merchant), ['rent landlord']);
  eq(f.basis.stopped, [{ merchant: 'basic fit gym', cadence: 'monthly', amount: 20, lastCharged: '2026-06' }]);
  eq(f.months.map(m => [m.bills, m.everyday]), new Array(3).fill([1000, 400]),
    'April to June held 420 with the gym: counted as everything else the median would be 410;');
  // In July it was late (not counted that month, still expected in August); by the end of July it had stopped.
  const july = forecastOf([...until(rows, '2026-07-20'), { date: '2026-07-20', description: 'PAYROLL ACME', amount: 2000 }]);
  eq([july.asOf, july.basis.bills.find(b => b.merchant === 'basic fit gym').state, july.basis.stopped, july.months[0].bills], ['2026-07-20', 'missed', [], 1020]);
  eq(july.currentMonth.billsDue, 0);
  eq(forecastOf(until(rows, '2026-07-31')).basis.stopped.length, 1);
});


// ---------- 4. out of sample ----------

/**
 * Cut each ledger at a date, forecast, and score against the months that were held back.
 * → { months: { n, inside, medianError, naiveMedianError, absoluteError, naiveAbsoluteError },
 *     current: { n, inside, medianError } }
 * The naive forecast is "every month ahead costs what the last complete month cost".
 */
function holdOut(cases) {
  const months = { inside: 0, errors: [], naive: [], absolute: 0, naiveAbsolute: 0 }, current = { inside: 0, errors: [] };
  for (const { rows, asOf } of cases) {
    const f = forecastOf(until(rows, asOf));
    if (f.status !== 'ok') throw new Error(`no forecast as of ${asOf}: ${f.reason}`);
    const lastComplete = f.basis.months.at(-1).split('-').map(Number);
    const naive = spendOf(rows, ...lastComplete);
    for (const m of f.months) {
      const actual = spendOf(rows, ...m.month.split('-').map(Number));
      if (actual >= m.lo && actual <= m.hi) months.inside++;
      months.errors.push(Math.abs(m.point - actual) / actual);
      months.naive.push(Math.abs(naive - actual) / actual);
      months.absolute += Math.abs(m.point - actual);
      months.naiveAbsolute += Math.abs(naive - actual);
    }
    if (f.currentMonth) {
      const c = f.currentMonth, actual = spendOf(rows, ...c.month.split('-').map(Number));
      if (actual >= c.lo && actual <= c.hi) current.inside++;
      current.errors.push(Math.abs(c.point - actual) / actual);
    }
  }
  return {
    months: {
      n: months.errors.length, inside: months.inside, medianError: medianOf(months.errors), naiveMedianError: medianOf(months.naive),
      absoluteError: months.absolute, naiveAbsoluteError: months.naiveAbsolute,
    },
    current: { n: current.errors.length, inside: current.inside, medianError: medianOf(current.errors) },
  };
}

test('out of sample: 150 simulated households, the 80% range holds about 8 times in 10 and beats last-month', () => {
  const cases = [];
  for (let seed = 1; seed <= 150; seed++) {
    const history = 5 + (seed * 5) % 26;                       // 5 to 30 months before the cut
    const rows = household(1000 + seed, history + 5, { shape: ['steady', 'growing', 'lumpy'][seed % 3] });
    const [year, month] = monthAfter(2024, 3, history);
    cases.push({ rows, asOf: iso(year, month, 1 + (seed * 11) % daysIn(year, month)) });
  }
  const { months, current } = holdOut(cases);
  eq(months.n, 450);
  const coverage = months.inside / months.n, currentCoverage = current.inside / current.n;
  ok(coverage > 0.74 && coverage < 0.9, `months ahead: ${months.inside} of ${months.n} inside (${(coverage * 100).toFixed(1)}%)`);
  ok(currentCoverage > 0.74 && currentCoverage < 0.9, `current month: ${current.inside} of ${current.n} inside (${(currentCoverage * 100).toFixed(1)}%)`);
  ok(months.medianError < 0.8 * months.naiveMedianError,
    `median error ${(months.medianError * 100).toFixed(1)}% should beat last-month's ${(months.naiveMedianError * 100).toFixed(1)}%`);
  ok(current.medianError < months.medianError, 'a month that is partly known is easier than one that has not begun');
});

test('out of sample: the sample statements (one-offs of 1,299 and 1,800), 60 seeds', () => {
  const cases = [];
  for (let seed = 1; seed <= 60; seed++) {
    const total = 14 + (seed % 20);                            // months generated, ending September 2026
    const rows = loadTransactions(generateSampleCSV({ seed: 300 + seed, months: total }))
      .map(({ date, description, amount }) => ({ date, description, amount }));
    // The generator's one-offs all fall in its first eleven months, so the cut moves through
    // the whole statement: sometimes they are still ahead, sometimes long past.
    const [year, month] = monthAfter(2026, 9, -(4 + (seed * 7) % (total - 9)));
    cases.push({ rows, asOf: iso(year, month, 2 + (seed * 3) % 26) });
  }
  const { months, current } = holdOut(cases);
  const coverage = months.inside / months.n, currentCoverage = current.inside / current.n;
  ok(coverage > 0.72 && coverage < 0.95, `months ahead: ${months.inside} of ${months.n} inside`);
  ok(currentCoverage > 0.72 && currentCoverage < 0.95, `current month: ${current.inside} of ${current.n} inside`);
  // These statements are steady apart from the one-offs, so "same as last month" is right about
  // as often as the median is; it loses on the total error, because it repeats a 1,800 month.
  ok(months.medianError < 1.15 * months.naiveMedianError, `${months.medianError} vs naive ${months.naiveMedianError}`);
  ok(months.absoluteError < 0.8 * months.naiveAbsoluteError,
    `total error ${Math.round(months.absoluteError)} should beat last-month's ${Math.round(months.naiveAbsoluteError)}`);
});

test('out of sample: the level means what it says at 50% and at 95% too', () => {
  for (const [level, lowest, highest] of [[0.5, 0.42, 0.66], [0.95, 0.88, 0.985]]) {
    let inside = 0, n = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const history = 6 + (seed * 7) % 24;
      const rows = household(5000 + seed, history + 4, { shape: ['steady', 'growing', 'lumpy'][seed % 3] });
      const [year, month] = monthAfter(2024, 3, history - 1);
      const f = forecastOf(until(rows, iso(year, month, daysIn(year, month))), { level });
      for (const m of f.months) {
        const actual = spendOf(rows, ...m.month.split('-').map(Number));
        n++;
        if (actual >= m.lo && actual <= m.hi) inside++;
      }
    }
    ok(inside / n > lowest && inside / n < highest, `level ${level}: ${inside} of ${n} inside (${(100 * inside / n).toFixed(1)}%)`);
  }
});

// ---------- the engine carries it ----------

test('engine: results.forecast is the forecast of the ledger, on every path that changes the data', () => {
  const engine = createEngine({ currentYear: 2026 });
  eq(engine.state().results.forecast.status, 'insufficient', 'an empty engine');
  const { results } = engine.ingest(generateDemoFiles());
  const rows = engine.rows({}, { limit: 1e9, order: 'asc' }).rows.map(({ date, description, amount }) => ({ date, description, amount }));
  // the demo's last file is named after its period, so the day is known, and it is the last row's
  const expected = forecastOf(rows, { through: dayOfIso('2026-09-30') });
  eq(results.forecast, expected);
  eq(results.forecast.months, forecastOf(rows).months, 'told or not, the same months:');
  eq([expected.status, expected.asOf, expected.currentMonth, expected.months.map(m => m.month)],
    ['ok', '2026-09-30', null, ['2026-10', '2026-11', '2026-12']]);
  ok(Object.isFrozen(results.forecast) && Object.isFrozen(results.forecast.backtest.folds[0]), 'handed out frozen like every result');
  // A category correction does not change it; the message form carries it; reset empties it.
  eq(engine.setOverride('mercadona madrid', 'Dining').results.forecast, expected);
  eq(engine.handle({ id: 1, op: 'setCurrency', args: ['USD'] }).result.results.forecast, expected);
  eq(engine.reset().results.forecast.status, 'insufficient');
});

// ---------- the trace's row query: the months a forecast was computed from ----------

test('rows: a list of months reads exactly those partitions, in either order, page by page', () => {
  const engine = createEngine({ currentYear: 2026 });
  engine.ingest(generateDemoFiles());
  const one = month => engine.rows({ month, sign: 'out' }, { limit: 1e9, order: 'asc' });
  const picked = ['2026-06', '2025-12', '2026-03'];   // not neighbours, not in order
  const parts = ['2025-12', '2026-03', '2026-06'].map(one);
  const all = engine.rows({ months: picked, sign: 'out' }, { limit: 1e9, order: 'asc' });
  eq(all.rows.map(r => r.id), parts.flatMap(p => p.rows.map(r => r.id)), 'oldest first, month after month;');
  eq([all.total, Math.round(all.sum * 100)], [parts.reduce((a, p) => a + p.total, 0), parts.reduce((a, p) => a + Math.round(p.sum * 100), 0)]);
  eq(all.rowsScanned, parts.reduce((a, p) => a + p.rowsScanned, 0), 'only those months are read');
  const newestFirst = engine.rows({ months: picked, sign: 'out' }, { limit: 1e9 });
  eq(newestFirst.rows.map(r => r.id), all.rows.map(r => r.id).reverse());
  // Pages run across the months' edges.
  const paged = [];
  for (let offset = 0; offset < all.total; offset += 7) paged.push(...engine.rows({ months: picked, sign: 'out' }, { offset, limit: 7, order: 'asc' }).rows);
  eq(paged.map(r => r.id), all.rows.map(r => r.id));
  // With other filters; months the ledger does not have; a value that is not a list.
  eq(engine.rows({ months: picked, month: '2026-03', sign: 'out' }, { limit: 1e9, order: 'asc' }).rows.map(r => r.id), parts[1].rows.map(r => r.id));
  eq(engine.rows({ months: picked, ids: [all.rows[0].id, parts[2].rows[0].id, 0] }).total, 2, 'row 0 is in October 2025');
  eq(engine.rows({ months: ['1999-01', 'junk', null] }).total, 0);
  eq(engine.rows({ months: [] }).total, 0);
  eq(engine.rows({ months: '2026-03' }).total, engine.rows({}).total, 'not a list: no filter, like any other junk');
});

// ---------- the card: what the page prints, and the trace behind each number ----------

const money = (amount, style) => `€${Number(amount).toFixed(style === 'whole' || (style === 'tick' && Number.isInteger(amount)) ? 0 : 2)}`;
const viewOf = (forecast, shortLabel = month => month.slice(5)) => forecastView(forecast, { fmt: money, shortLabel });
/** The engine's answer to a trace's query, as the trace sheet would fetch it. */
const traceRows = (rows, spec) => queryRows(batchOf(rows), spec.query, { limit: 1e9 });

test('card: a ledger too short to forecast shows the reason and draws nothing', () => {
  const view = viewOf(forecastOf(handLedger(SIX.slice(0, 2))));
  eq(view, { ok: false, reason: 'A forecast needs 4 complete months of history, three to learn from and one to check itself against. This ledger has 2.' });
  eq(viewOf(undefined).ok, false, 'results from an older engine without a forecast');
});

test('card: one tile per forecast month, and the trace of each adds up to it', () => {
  const rows = [...handLedger(SIX),
    { date: '2026-07-02', description: 'MERCADONA', amount: -40 },
    { date: '2026-07-03', description: 'MERCADONA', amount: -110 }];
  const forecast = forecastOf(rows), view = viewOf(forecast);
  eq(view.headline, 'as of 3 July 2026 · “likely” means 8 times in 10');
  eq(view.tiles.map(t => [t.label, t.tag, t.value]), [
    ['July 2026', 'in progress', '€1575'], ['August 2026', '', '€1425'], ['September 2026', '', '€1425'], ['October 2026', '', '€1425']], 'an estimate has no cents;');
  eq([view.tiles[0].note, view.tiles[0].parts], ['€150.00 spent by the 3rd', '+ €1000 bills still due + €425 everything else']);
  eq(view.tiles.slice(1).map(t => t.parts), new Array(3).fill('€1000 bills + €425 everything else'), 'what each number is made of, on the card');
  eq(view.warning, '');
  ok(/^likely €\d+ to €\d+$/.test(view.tiles[1].band), view.tiles[1].band);

  // The month in progress: the rows behind it are what is spent so far, and the three lines add up.
  const now = view.tiles[0].trace;
  eq([now.label, now.value, now.query], ['July 2026, forecast for the whole month', 1575, { month: '2026-07', sign: 'out' }]);
  eq(now.computedAs.split('\n'), [
    'spent so far, up to 2026-07-03 (the rows below): €150.00',
    '+ bills still due this month: €1000.00',
    '    Rent Landlord: €1000.00, usually by the 1st',
    '+ median spent after the 3rd in each of 2026-01 to 2026-06, bills left out: €425.00',
  ]);
  eq(Math.round(-traceRows(rows, now).sum * 100), 15000, 'the rows are the first line');
  ok(/^Only the first line is a sum of rows/.test(now.note) && /Likely between €\d+ and €\d+:/.test(now.note), now.note);
  ok(now.note.includes(`replayed on ${forecast.backtest.currentMonth.n} earlier months as they stood on the same day`), now.note);

  // A month ahead: its rows are the money out of the months it was computed from.
  const ahead = view.tiles[1].trace;
  eq([ahead.label, ahead.value], ['Forecast for August 2026', 1425]);
  eq(ahead.query, { months: ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'], sign: 'out' });
  eq(ahead.computedAs.split('\n'), [
    'bills due in August 2026, each at its latest amount in a complete month',
    '    Rent Landlord: €1000.00',
    '  = €1000.00',
    '+ median of everything else in each of 2026-01 to 2026-06',
    '  = €425.00',
  ]);
  eq(Math.round(-traceRows(rows, ahead).sum * 100), (6 * 1000 + SIX.reduce((a, b) => a + b, 0)) * 100);
  ok(ahead.note.startsWith('A forecast is not a sum of rows.'), ahead.note);

  // A bill that is late is named as left out.
  const late = viewOf(forecastOf([...handLedger(SIX), { date: '2026-07-10', description: 'MERCADONA', amount: -150 }])).tiles[0].trace;
  ok(late.computedAs.includes('not counted, more than three days late: Rent Landlord'), late.computedAs);
  // No bill at all (the rent is never the same): one line, the median of whole months, and no parts to print.
  const plain = viewOf(forecastOf(handLedger(SIX, { rent: UNSTEADY })));
  eq(plain.tiles[0].trace.computedAs.split('\n'), ['median spending of 2026-01 to 2026-06', '  = €1575.00']);
  eq(plain.tiles[0].parts, '');
});

test('card: a quarterly bill is named in the month it is due, and a stopped one where it was left out', () => {
  const rows = handLedger(new Array(9).fill(400));
  for (const month of [1, 4, 7]) rows.push({ date: iso(2026, month, 14), description: 'COMUNIDAD PROPIETARIOS', amount: -90 });
  for (let month = 1; month <= 6; month++) rows.push({ date: iso(2026, month, 15), description: 'BASIC-FIT GYM', amount: -20 });
  const view = viewOf(forecastOf(rows));
  eq(view.tiles.map(t => t.parts), [
    '€1090 bills (with Comunidad Propietarios, quarterly) + €400 everything else',
    '€1000 bills + €400 everything else', '€1000 bills + €400 everything else']);
  eq(view.tiles[0].trace.computedAs.split('\n'), [
    'bills due in October 2026, each at its latest amount in a complete month',
    '    Rent Landlord: €1000.00',
    '    Comunidad Propietarios: €90.00, quarterly',
    '  = €1090.00',
    '  not counted, because they did not come when they were due: Basic Fit Gym (last in 2026-06)',
    '+ median of everything else in each of 2026-04 to 2026-09',
    '  = €400.00',
  ]);
  ok(!view.tiles[1].trace.computedAs.includes('Comunidad'), 'not in November');
  eq(view.method, '1 monthly bill (€1000 a month) and 1 quarterly bill are added in the months they fall due, at their latest amount in a complete month, '
    + 'and everything else at its median over the last 6 complete months (€400). The ranges come from how far the same method missed when it was replayed on this ledger’s own past.');
});

test('card: the chart replays up to twelve months, then draws the forecast, on one scale from zero', () => {
  const rows = until(household(42, 22, { start: [2024, 9] }), '2026-06-12');
  const forecast = forecastOf(rows), view = viewOf(forecast);
  const { columns, ticks } = view.chart;
  // A month in progress is the headline, so the replay beside it is of months in progress: each
  // earlier month as the page would have shown it on the same day.
  const replayed = forecast.backtest.currentMonth.folds;
  eq(columns.map(c => c.kind), [...new Array(12).fill('replay'), 'now', 'ahead', 'ahead', 'ahead']);
  eq(columns.slice(0, 12).map(c => [c.month, c.miss]), replayed.slice(-12).map(fold => [fold.month, !fold.inside]), 'the newest twelve, oldest first;');
  eq(view.chart.label, 'Forecast chart: 12 past months replayed as they stood on the same day, then 4 forecast months');
  eq(columns.filter(c => c.firstForecast).map(c => c.kind), ['now'], 'the dashed line stands before the first forecast');
  eq([ticks[0].at, ticks[2].at, ticks[0].text], [0, 100, '€0']);
  for (const c of columns) {
    ok(c.lo >= 0 && c.lo <= c.point && c.point <= c.hi && c.hi <= 100, `${c.month}: ${c.lo} ≤ ${c.point} ≤ ${c.hi}`);
    ok(c.kind === 'replay' ? c.actual >= 0 && c.actual <= 100 : c.actual === null, `${c.month} actual`);
    ok(c.tip.startsWith(monthYear(c.month)), c.tip);
  }
  ok(columns[12].soFar > 0 && columns[12].soFar <= columns[12].lo, 'what is spent so far is under the range');
  eq(columns[12].short, '06', 'the axis label comes from the caller');
  // A replayed column opens the rows that were really spent, and they reproduce its value.
  const replay = columns[11].trace, fold = replayed.at(-1);
  eq([replay.value, replay.query], [fold.actual, { month: fold.month, sign: 'out' }]);
  eq(Math.round(-traceRows(rows, replay).sum * 100), Math.round(fold.actual * 100));
  eq(traceSummary(traceRows(rows, replay), replay.value, { fmtMoney: money }).check.kind, 'match');
  ok(replay.computedAs.includes(`the forecast made on the 12th, the day of the last row by then, with ${money(fold.spentSoFar)} spent`) && /is (inside|outside) that range$/.test(replay.computedAs), replay.computedAs);
  ok(columns[11].tip.includes('on the 12th: forecast'), columns[11].tip);

  // A ledger that ends with a complete month: the replay is one month ahead.
  const whole = forecastOf(household(42, 22, { start: [2024, 9] })), wholeView = viewOf(whole);
  const lead1 = whole.backtest.folds.filter(x => x.lead === 1);
  eq(wholeView.chart.columns.map(c => c.kind), [...new Array(12).fill('replay'), 'ahead', 'ahead', 'ahead']);
  eq(wholeView.chart.columns.slice(0, 12).map(c => [c.month, c.miss]), lead1.slice(-12).map(x => [x.month, !x.inside]));
  ok(wholeView.chart.columns[11].trace.computedAs.includes(`the forecast made after ${lead1.at(-1).madeAfter}`));
  eq(wholeView.chart.label, 'Forecast chart: 12 past months replayed one month ahead, then 3 forecast months');
});

test('card: the sentences state the replay as it is, in money, and say when it is too short to judge by', () => {
  // Five months: forecasts of 1400 and 1450 for months that came to 1600 and 1200 (off by 200
  // and 250); repeating the month before was off by 200 and 400.
  const short = forecastOf(handLedger(SIX.slice(0, 5)));
  eq(evidenceText(short, money), {
    verdict: [
      'One month ahead, replayed on 2 earlier months: 2 of 2 landed inside the likely range (aim: 8 in 10), and the forecast missed by €225 on average; repeating the month before would have missed by €300.',
      'That is few months to judge by: until there are more, the range leans on a starting assumption of about ±20% of a month.',
    ],
    more: [],
  });
  const long = forecastOf(until(household(42, 22, { start: [2024, 9] }), '2026-06-12'));
  const { verdict, more } = evidenceText(long, money), { backtest } = long;
  const lead1 = backtest.monthsAhead[0], far = backtest.monthsAhead.at(-1), now = backtest.currentMonth;
  eq([verdict.length, more.length], [1, 2], 'the verdict is about the first forecast shown, the month in progress');
  eq(verdict[0], `This month's total, replayed from the same day of ${now.n} earlier months: ${now.inside} of ${now.n} landed inside the likely range (aim: 8 in 10), and the forecast missed by ${money(now.meanMiss, 'whole')} on average.`);
  eq(more[0], `One month ahead, replayed on ${lead1.n} earlier months: ${lead1.inside} of ${lead1.n} landed inside the likely range (aim: 8 in 10), and the forecast missed by ${money(lead1.meanMiss, 'whole')} on average; repeating the month before would have missed by ${money(lead1.baselineMeanMiss, 'whole')}.`);
  eq(more[1], `The furthest month, September 2026, is 4 months past the last complete one: replayed at that distance, ${far.inside} of ${far.n} landed inside.`);
  eq([viewOf(long).verdict, viewOf(long).evidence], [verdict, more]);
  ok(evidenceText(forecastOf(until(household(42, 22, { start: [2024, 9] }), '2026-06-12'), { level: 0.95 }), money).verdict[0].includes('(aim: 19 in 20)'));
});

test('card: when the replay shows the ranges failing, the card says so first, in words', () => {
  const wild = forecastOf(handLedger([400, 410, 395, 405, 400, 402, 398, 404, 401, 399, 1500, 60, 1700, 40, 1900, 50, 1600, 70], { start: [2025, 1] }));
  const { verdict } = wild.backtest;
  eq(verdict.holds, false);
  eq(warningText(wild), `The likely ranges have not held on this ledger: of 15 replayed forecasts, ${verdict.inside} landed inside, where about 12 should have. `
    + 'Spending here changes more than its past explains, so read the ranges below as too narrow.');
  eq(viewOf(wild).warning, warningText(wild));
  // Holding, or too short to say: no warning.
  eq([warningText(forecastOf(household(42, 20))), warningText(forecastOf(handLedger(SIX)))], ['', '']);
});

test('card: the method is said in two sentences with this ledger’s numbers, and small helpers', () => {
  eq(methodText(forecastOf(handLedger(SIX)), money),
    '1 monthly bill (€1000 a month) is added in the months it falls due, at its latest amount in a complete month, and everything else at its median over the last 6 complete months (€425). '
    + 'The ranges come from how far the same method missed when it was replayed on this ledger’s own past.');
  const none = methodText(forecastOf(handLedger(SIX, { rent: UNSTEADY })), money);
  ok(none.startsWith('No charge repeats steadily enough to count as a bill, so a month is forecast as the median of the last 6 complete months (€1575).'), none);
  const several = forecastOf(until(household(42, 22), '2025-12-31'));
  eq(several.basis.bills.map(r => r.merchant), ['rent landlord', 'basic fit gym', 'netflix', 'spotify stockholm'], 'largest first');
  ok(methodText(several, money).startsWith('4 monthly bills (') && methodText(several, money).includes(') are added in the months they fall due, at their latest amount'));
  eq([likelyOdds(0.8), likelyOdds(0.5), likelyOdds(0.95), likelyOdds(0.77), likelyOdds(0.999999), likelyOdds(0.01)],
    ['8 times in 10', '5 times in 10', '19 times in 20', '77% of the time', '99.9999% of the time', '1% of the time']);
  eq([percentText(0.0614), percentText(0.0996), percentText(0.234), percentText(0)], ['6.1%', '10%', '23%', '0.0%']);
  eq([axisTop(4100), axisTop(5000), axisTop(0.4), axisTop(12_345_678), axisTop(0), axisTop(NaN)], [5000, 5000, 0.4, 15_000_000, 1, 1]);
});
