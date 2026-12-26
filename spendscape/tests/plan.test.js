// Plan ahead (src/engine/plan.js): its parts against known answers, its futures against ledgers whose future is known, and
// the promises the page makes about them: the same ledger gives the same futures, a change moves the bill that changed and
// nothing else, and the record is the plan as it stood. Whether the fans hold is the study's question (docs/PLAN-AHEAD.md).
import { test, eq, ok, close } from './harness.js';
import { ledgerFromRows } from './fixtures.js';
import { buildBatch } from '../src/engine/batch.js';
import { loadTransactions } from '../src/csv.js';
import { generateSampleCSV } from '../src/sample.js';
import { dayOfIso, isoDay } from '../src/engine/calendar.js';
import { PLAN, planAhead, planRecord, planView, readSpending, simulate, levelOf, randomStream, mix, seedOf, quantile } from '../src/engine/plan.js';

const D = dayOfIso;
const batchOf = rows => buildBatch(ledgerFromRows(rows.map(([date, description, amount]) => ({ date, description, amount }))));
const near = (a, b, share, msg = '') => ok(Math.abs(a - b) <= share * Math.abs(b), `${msg} expected about ${b}, got ${a}`);

/** `spend` a day at a shop, rent on the 1st, a subscription on the 12th, from January 2025 to `to`. */
function tidy(to, { spend = () => 20, rent = () => 800, sub = () => 10, extra = [] } = {}) {
  const rows = [];
  for (let day = D('2025-01-01'), k = 0; day <= D(to); day++) {
    const date = isoDay(day);
    if (date.endsWith('-01')) rows.push([date, 'RENT LANDLORD', -rent(k)]);
    if (date.endsWith('-12')) rows.push([date, 'NETFLIX', -sub(k)]);
    if (spend(day)) rows.push([date, 'MERCADONA', -spend(day)]);
    if (date.endsWith('-01')) k++;
  }
  return [...rows, ...extra].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

test('plan: the random streams have the moments they should, and one seed gives one stream', () => {
  const r = randomStream(5), n = 40_000, draw = f => Array.from({ length: n }, f);
  const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length, variance = xs => { const m = mean(xs); return mean(xs.map(x => (x - m) ** 2)); };
  const normal = draw(r.normal), small = draw(() => r.gamma(0.4)), large = draw(() => r.gamma(6.5)), counts = draw(() => r.poisson(2.3)), whole = draw(() => r.whole(7));
  close(mean(normal), 0, 0.02); close(variance(normal), 1, 0.03);
  near(mean(small), 0.4, 0.03); near(variance(small), 0.4, 0.08);
  near(mean(large), 6.5, 0.02); near(variance(large), 6.5, 0.05);
  near(mean(counts), 2.3, 0.02); near(variance(counts), 2.3, 0.05);
  eq([Math.min(...whole), Math.max(...whole)], [0, 6]);
  eq([randomStream(9).uniform(), randomStream(9).normal()], [randomStream(9).uniform(), randomStream(9).normal()]);
  // Streams of neighbouring seeds share nothing that shows: the first numbers of 20,000 of them are uncorrelated.
  const firsts = Array.from({ length: 20_000 }, (_, p) => randomStream(mix(mix(3, p), 1)).uniform());
  let lag = 0; for (let i = 1; i < firsts.length; i++) lag += (firsts[i] - 0.5) * (firsts[i - 1] - 0.5);
  ok(Math.abs(lag / firsts.length / (1 / 12)) < 0.03 && Math.abs(mean(firsts) - 0.5) < 0.01, 'neighbouring paths look alike');
  ok(seedOf('e9f65cda973fc88d') !== seedOf('e9f65cda973fc88e'));
});

test('plan: quantiles are read between two values', () => {
  eq([0, 0.1, 0.5, 0.75, 1].map(q => quantile([10, 20, 30, 40, 50], q)), [10, 14, 30, 40, 50]);
  eq(quantile([7], 0.9), 7);
});

/** Solve a x = b by elimination with pivots: small and slow, for checking. */
function solve(a, b) {
  const n = b.length, m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let pivot = c; for (let i = c; i < n; i++) if (Math.abs(m[i][c]) > Math.abs(m[pivot][c])) pivot = i;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    for (let i = 0; i < n; i++) if (i !== c) { const f = m[i][c] / m[c][c]; for (let j = c; j <= n; j++) m[i][j] -= f * m[c][j]; }
  }
  return m.map((row, i) => row[n] / row[i]);
}

test('plan: the level is the exact Gaussian answer, worked out the long way round', () => {
  // The same model as one big normal distribution: level[k] = first + k slope + wandering, y = level + noise, in units of
  // the noise. Its mean given y is cov(level, y) cov(y)^-1 (y - y0); the filter and the smoother have to say the same.
  const totals = [900, 1100, 1000, 1300, 1250, 1500, 1400, 1650], y = totals.map(Math.log), n = y.length;
  const found = levelOf(totals, 1000);
  const smoothed = new Array(n).fill(0);
  for (const fit of found.fits) {
    const covLevel = (i, j) => 1 + i * j * PLAN.SLOPE ** 2 + Math.min(i, j) * fit.wander;
    // The filter starts from y[0] as the mean of the first level, with a variance of 1: y[0] itself tells it nothing more.
    const known = y.slice(1), cov = known.map((_, i) => known.map((__, j) => covLevel(i + 1, j + 1) + (i === j ? 1 : 0)));
    const weights = solve(cov, known.map(v => v - y[0]));
    for (let k = 0; k < n; k++) smoothed[k] += fit.share * (y[0] + known.reduce((sum, _, j) => sum + covLevel(k, j + 1) * weights[j], 0));
    const level = y[0] + known.reduce((sum, _, j) => sum + covLevel(n - 1, j + 1) * weights[j], 0);
    const slope = known.reduce((sum, _, j) => sum + (j + 1) * PLAN.SLOPE ** 2 * weights[j], 0);
    ok(Math.abs(level - fit.level) < 1e-9 && Math.abs(slope - fit.slope) < 1e-9, `wander ${fit.wander}: ${level} ${fit.level}, ${slope} ${fit.slope}`);
    const squares = PLAN.NOISE_WEIGHT * PLAN.NOISE ** 2 + known.reduce((sum, v, j) => sum + (v - y[0]) * weights[j], 0);
    ok(Math.abs(squares - fit.squares) < 1e-9, 'the noise');
  }
  smoothed.forEach((value, k) => ok(Math.abs(value - found.smooth[k]) < 1e-9, `period ${k}: ${value} ${found.smooth[k]}`));
  close(found.fits.reduce((sum, fit) => sum + fit.share, 0), 1, 1e-12);
});

test('plan: a level that rises has a slope, one that only jitters has none to speak of', () => {
  const rising = levelOf(Array.from({ length: 24 }, (_, k) => 1000 * 1.03 ** k), 1400), flat = levelOf(Array.from({ length: 24 }, (_, k) => 1000 + 80 * (k % 2 ? 1 : -1)), 1000);
  const slope = model => model.fits.reduce((sum, fit) => sum + fit.share * fit.slope, 0);
  ok(slope(rising) > 0.02 && slope(rising) < 0.032, `${slope(rising)}`);
  ok(Math.abs(slope(flat)) < 0.004, `${slope(flat)}`);
});

test('plan: a household that never changes is planned as it is, with what is spent already inside', () => {
  const plan = planAhead(batchOf(tidy('2026-06-14')), { seed: 1, months: 6 });
  ok(plan.status === 'ok');
  if (plan.status !== 'ok') return;
  eq([plan.asOf, plan.from, plan.start, plan.inProgress, plan.complete], ['2026-06-14', '2026-06-01', '2026-06-15', true, 17]);
  eq(plan.spentSoFar, 14 * 20 + 800 + 10);
  eq(plan.ends.map(end => end.month), ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  // June will be 30 x 20 + 810 = 1410; June to December 214 x 20 + 7 x 810 = 9950.
  near(plan.ends[0].mid, 1410, 0.02); near(plan.ends[6].mid, 9950, 0.04);
  for (const end of plan.ends) ok(end.lo <= end.q25 && end.q25 <= end.mid && end.mid <= end.q75 && end.q75 <= end.hi && end.lo >= plan.spentSoFar);
  eq(plan.basis.bills.map(bill => [bill.merchant, bill.cadence, bill.amount, bill.varies, bill.state, bill.due.length]),
    [['rent landlord', 'monthly', 800, false, 'arrived', 6], ['netflix', 'monthly', 10, false, 'arrived', 6]]);
  eq([plan.basis.irregular.rows.length, plan.basis.seasons.length], [0, 0]);
  eq([plan.days.mid.length, plan.ends[0].totals.length], [plan.ends[6].day + 1, PLAN.PATHS]);
  for (const end of plan.ends) {
    eq([end.samples.length, ...new Set(end.samples.map(path => path.length))], [7, end.day + 1]);
    for (const path of end.samples) ok(path.every((value, d) => !d || value >= path[d - 1]), 'money spent does not come back');
    // The futures that are drawn end evenly over the fan: the fourth is the middle one, three on each side.
    eq(end.samples.map(path => path[end.day]), [71, 214, 357, 500, 642, 785, 928].map(rank => end.totals[rank]));
  }
  eq(plan.yearSoFar, { year: 2026, spent: 5 * 810 + 151 * 20 });
});

test('plan: a ledger that ends with a complete month starts with the next one', () => {
  const plan = planAhead(batchOf(tidy('2026-06-29')), { seed: 1, months: 3 });
  ok(plan.status === 'ok');
  if (plan.status !== 'ok') return;
  eq([plan.inProgress, plan.from, plan.start, plan.spentSoFar, plan.ends.map(end => end.month)], [false, '2026-07-01', '2026-07-01', 0, ['2026-07', '2026-08', '2026-09']]);
  near(plan.ends[0].mid, 31 * 20 + 810, 0.02);
});

test('plan: the day the statement was made counts, also when it is after the last row', () => {
  const batch = batchOf(tidy('2026-06-10')), at = through => planAhead(batch, { seed: 1, months: 0, through: D(through) });
  const early = at('2026-06-10'), late = at('2026-06-20');
  ok(early.status === 'ok' && late.status === 'ok');
  if (early.status !== 'ok' || late.status !== 'ok') return;
  eq([early.start, late.start, early.spentSoFar === late.spentSoFar], ['2026-06-11', '2026-06-21', true]);
  // Netflix comes on the 12th: on the 20th it is more than three days late and is not expected any more this month.
  eq([early.basis.bills[1].state, late.basis.bills[1].state], ['due', 'missed']);
  // Ten days without a purchase are ten days of 20 not spent and one bill less, and a sign that less is spent now.
  const apart = early.ends[0].mid - late.ends[0].mid;
  ok(apart > 210 && apart < 290, `${apart}`);
});

test('plan: the same rows and seed give the same futures; another seed gives others that say about the same', () => {
  const batch = batchOf(tidy('2026-06-14', { spend: day => 10 + (day * 7919) % 40 }));
  const plan = seed => /** @type {any} */ (planAhead(batch, { seed, months: 3 }));
  eq(plan(5), plan(5));
  ok(plan(5).ends[3].mid !== plan(6).ends[3].mid);
  near(plan(5).ends[3].mid, plan(6).ends[3].mid, 0.03);
});

test('plan: cancelling a bill takes that bill out of every path, and nothing else moves', () => {
  const rows = tidy('2026-06-14', { spend: day => 10 + (day * 7919) % 40 }), batch = batchOf(rows);
  const plan = /** @type {any} */ (planAhead(batch, { seed: 5, months: 3, change: { merchant: 'netflix', kind: 'cancel' } }));
  const without = /** @type {any} */ (planAhead(batch, { seed: 5, months: 3 }));
  eq(plan.ends, without.ends, 'the plan itself is what it was;');
  // Its price has never moved, so nearly every path loses exactly 10 a month from July on. June's is paid.
  eq(plan.changed.ends.map(end => end.difference.mid), [0, -10, -20, -30]);
  ok(plan.changed.ends[3].difference.hi === -30 && plan.changed.ends[3].difference.lo >= -36, JSON.stringify(plan.changed.ends[3].difference));
  // Path by path, day by day: the futures differ only on days that bill falls on.
  const view = planView(readSpending(batch), batch.day[batch.n - 1]);
  ok(view.ok);
  if (!view.ok) return;
  const options = { months: 4, paths: 50, seed: 5 }, code = batch.merchants.indexOf('netflix');
  const a = simulate(view, options), b = simulate(view, { ...options, change: { code, kind: 'cancel' } }), c = simulate(view, { ...options, change: { code, kind: 'price', amount: 1500 } });
  for (let p = 0; p < 50; p++) {
    let before = 0;
    for (let d = 0; d < a.days; d++) {
      const apart = a.total[d * 50 + p] - b.total[d * 50 + p], step = Math.round(apart - before);
      before = apart;
      if (step) ok(isoDay(view.start + d).endsWith('-12') && step >= 1000, `${isoDay(view.start + d)}: ${step}`);
      close(c.total[d * 50 + p] - b.total[d * 50 + p], apart * 1.5, 0.01);
    }
  }
});

test('plan: a price that rises to an amount costs the difference, and a merchant that is no bill changes nothing', () => {
  const batch = batchOf(tidy('2026-06-14')), change = (merchant, amount) => /** @type {any} */ (planAhead(batch, { seed: 5, months: 2, change: { merchant, kind: 'price', amount } })).changed;
  eq(change('netflix', 12.5).ends.map(end => end.difference.mid), [0, 2.5, 5]);
  eq(change('netflix', 10).ends.map(end => end.difference.mid), [0, 0, 0]);
  eq(change('mercadona', 5), null);
});

test('plan: large amounts come back at the rate they came, and are no part of everyday', () => {
  const extra = [['2025-03-09', 'DENTIST', -900], ['2025-08-20', 'IKEA', -700], ['2026-01-15', 'CAR REPAIR', -1100], ['2026-04-03', 'FLIGHT', -600]];
  const plan = /** @type {any} */ (planAhead(batchOf(tidy('2026-06-14', { extra })), { seed: 3, months: 6 })), calm = /** @type {any} */ (planAhead(batchOf(tidy('2026-06-14')), { seed: 3, months: 6 }));
  eq([plan.basis.irregular.rows.length, plan.basis.irregular.sum], [4, 3300]);
  near(plan.basis.everyday.month, 20 * 365.25 / 12, 0.02);
  const mean = end => end.totals.reduce((a, b) => a + b, 0) / end.totals.length;
  // Four in about 17 months, 825 on average: some 6.5 months to come should cost about 1,250 more.
  near(mean(plan.ends[6]) - mean(calm.ends[6]), 1250, 0.25);
  ok(plan.ends[6].hi - plan.ends[6].mid > 1.3 * (plan.ends[6].mid - plan.ends[6].lo) || plan.ends[6].hi - plan.ends[6].lo > 3 * (calm.ends[6].hi - calm.ends[6].lo), 'and the fan is wider for it');
});

test('plan: a bill with another amount every month draws from its last six; one that creeps goes on creeping', () => {
  const amounts = [60, 95, 70, 110, 64, 90, 75, 120, 66, 84, 101, 58, 77, 99, 62, 105, 80], power = amounts.map((amount, k) => [isoDay(D(`${2025 + Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}-07`)), 'IBERDROLA', -amount]);
  const varied = /** @type {any} */ (planAhead(batchOf(tidy('2026-05-31', { extra: power })), { seed: 3, months: 1 })).basis.bills.find(bill => bill.merchant === 'iberdrola');
  eq([varied.varies, varied.trend, varied.amount], [true, 0, 78.5], 'the median of the last six is what the page calls its amount;');
  const crept = /** @type {any} */ (planAhead(batchOf(tidy('2026-05-31', { rent: k => 800 * 1.02 ** k })), { seed: 3, months: 6 }));
  close(crept.basis.bills[0].trend, 0.02, 0.001);
  ok(crept.ends[5].mid > 6 * (crept.basis.bills[0].amount + 10) + 184 * 20 + 6 * 0.04 * crept.basis.bills[0].amount, 'later rents are higher ones');
});

test('plan: a calendar month has a season only when two years say the same', () => {
  const december = day => (isoDay(day).slice(5, 7) === '12' ? 50 : 20);
  const seasons = to => /** @type {any} */ (planAhead(batchOf(tidy(to, { spend: december })), { seed: 3, months: 6 })).basis.seasons.filter(s => s.factor > 1.15);
  eq(seasons('2026-06-14'), [], 'one December;');
  const two = seasons('2027-06-14');
  eq(two.map(s => [s.month, s.years]), [[12, 2]]);
  ok(two[0].factor > 1.3, JSON.stringify(two));
});

test('plan: no plan, and the reason, where there is too little, a hole or nothing to plan', () => {
  const why = (rows, options = {}) => { const plan = planAhead(batchOf(rows), { seed: 1, months: 3, ...options }); return plan.status === 'insufficient' ? plan.reason : 'a plan'; };
  eq(why(tidy('2025-04-20')), 'A plan needs 4 complete months without a gap of more than 31 days between two rows. This ledger ends with 3.');
  eq(why(tidy('2025-05-20')), 'a plan');
  eq(why(tidy('2026-06-14').filter(([date]) => date < '2026-02-01' || date > '2026-03-10')), 'A plan needs 4 complete months without a gap of more than 31 days between two rows. This ledger ends with 2.');
  eq(planAhead(batchOf([]), { seed: 1, months: 3 }).status, 'insufficient');
  const salary = Array.from({ length: 12 }, (_, k) => [`2025-${String(k + 1).padStart(2, '0')}-28`, 'PAYROLL', 2000]);
  ok(why(salary).startsWith('Most recent months of this ledger have no spending'));
});

test('plan: the record is the plan as it stood, against what was spent', () => {
  const rows = tidy('2026-06-14', { spend: day => 10 + (day * 7919) % 40 }), batch = batchOf(rows), record = planRecord(batch, { seed: 5, months: 6 });
  eq(record.leads.map(lead => lead.n), [13, 12, 11, 10, 9, 8, 7]);
  for (const lead of record.leads) eq([lead.folds.length, lead.inside + lead.below + lead.above, lead.folds.filter(fold => fold.inside).length], [lead.n, lead.n, lead.inside]);
  const fold = record.leads[2].folds.at(-1);
  eq([fold.madeOn, fold.until], ['2026-03-14', '2026-05']);
  const spent = -rows.filter(([date]) => date >= '2026-03-01' && date <= '2026-05-31').reduce((sum, row) => sum + row[2], 0);
  close(fold.spent, spent, 0.01);
  // The same plan, made from a ledger that really ends there.
  const then = batchOf(rows.filter(([date]) => date <= '2026-03-14')), day = D('2026-03-14');
  const again = /** @type {any} */ (planAhead(then, { seed: mix(5, day), months: 2, paths: PLAN.RECORD_PATHS }));
  eq([again.ends[2].lo, again.ends[2].mid, again.ends[2].hi], [fold.lo, fold.mid, fold.hi]);
});

test('plan: the futures are those of the code the study confirmed', () => {
  // Made with the code of commit a34ae8e, whose hash was the seed of the confirmation run. A change that moves these is a method nobody has tested:
  // it needs a study of its own (docs/PLAN-AHEAD.md), not a new number here. In cents; engines may round a logarithm differently.
  const batch = buildBatch(ledgerFromRows(loadTransactions(generateSampleCSV({ seed: 7, months: 30, endDate: '2026-09-17' })))), view = planView(readSpending(batch), batch.day[batch.n - 1]);
  ok(view.ok);
  if (!view.ok) return;
  const { calendar, total } = simulate(view, { months: 7, paths: 200, seed: 171224718 });
  const found = [0, 3, 6].map(h => { const at = (calendar[h].end - view.start) * 200, ends = total.slice(at, at + 200).sort(); return [0.1, 0.5, 0.9].map(q => Math.round(quantile(ends, q))); });
  const confirmed = [[22132,33770,48038],[557247,609216,749619],[1113146,1216874,1395746]];
  found.forEach((row, i) => row.forEach((value, j) => ok(Math.abs(value - confirmed[i][j]) <= 1, `${JSON.stringify(found)}`)));
});

test('plan: the constants are the ones the study tested', () => {
  eq(PLAN, {
    PATHS: 1000, MONTHS: 6, RECORD_PATHS: 400, RECORD_MONTHS: 24, MIN_MONTHS: 4, HOLE: 31, PERIOD: 28, PERIODS: 39, POOL_WEEKS: 52, BLOCK_WEEKS: 2, BILL_LOOKBACK: 24, BILL_SPREAD: 1.25,
    YEARLY_SPREAD: 1.1, GRACE_DAYS: 3, BIG_SHARE: 0.08, BIG_ROWS: 4, BIG_PRIOR: 0.1, BIG_PRIOR_MONTHS: 2, PRICE_PRIOR: 0.2, PRICE_PRIOR_MONTHS: 30, PRICE_MOVES: [1.03, 1.05, 1.08, 1.12, 1.2],
    TREND_RUN: 4, TREND_MOST: 0.06, TREND_FADE: 0.85, LEVEL_WANDER: [0, 0.02, 0.08, 0.3, 1], LEVEL_PRIOR: [0.1, 0.2, 0.3, 0.2, 0.2], SLOPE: 0.12, SLOPE_FADE: 0.9, NOISE: 0.18, NOISE_WEIGHT: 4, SEASON: 0.2,
  });
});
