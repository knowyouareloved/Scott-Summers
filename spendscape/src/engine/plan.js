// Plan ahead: the months to come as a thousand simulated futures, made from the person's own rows.
//
// forecast.js answers "what will a month cost?" with one number and a range. It cannot say how likely
// it is to stay under an amount over several months, nor what one bill less would change, because
// ranges of single months do not add up. Paths do. A path is one possible future, day by day:
//
//   bills        each on a day it has come on before, at its latest price, which changes about as often as
//                prices in this ledger have changed; a price that has moved the same way nearly every time
//                goes on moving; a bill with another amount every month (electricity) draws from its last six
//   everyday     two weeks at a time, drawn from the last year and laid on the same weekdays, so that busy and quiet
//                stretches stay together; brought to today's level first, and the level itself goes on drifting
//   irregular    amounts far above the usual: at the rate they came at, in sizes like those that came
//
// The level of everyday spending is estimated on 28-day periods counted back from today (four of each
// weekday in every one, and no month half over): a level that wanders, with a slope that has to earn
// its place, both inferred with their uncertainty, which every path draws from. A calendar month has a
// factor of its own only when it was seen in two years and lay on the same side in both; until then it
// only makes the path less certain.
//
// Everything random comes from one seed, and each part of a path from a stream of its own (mix() below):
// the same ledger gives the same futures, and a plan with one bill changed differs from the plan without that change by that bill
// and by nothing else. So a difference is a difference, not noise.
//
// The record beside every fan (planRecord) is this same function, run where the ledger stood in earlier months.
// What was tested before it was shown, and what failed: docs/PLAN-AHEAD.md. Money comes in as integer
// cents and goes out in currency units. No clock, no Math.random, no DOM.
import { civilFromDay, daysInMonth, daysFromCivil, isoDay } from './calendar.js';

/** The numbers the method is made of. They were settled on the development seeds of the study and are pinned by tests. */
export const PLAN = Object.freeze({
  PATHS: 1000,
  MONTHS: 6,               // whole months after the one in progress: the longest that passed the study
  RECORD_PATHS: 400,       // for a replayed plan: its ends are read, not its tails
  RECORD_MONTHS: 24,       // how far back the record goes
  MIN_MONTHS: 4,           // complete months without a hole before the first plan
  HOLE: 31,                // days without any row that end the history: what came before is another export
  PERIOD: 28,              // days in a period of the level
  PERIODS: 39,             // periods read at most: three years
  POOL_WEEKS: 52,          // weeks that everyday spending is drawn from
  BLOCK_WEEKS: 2,          // drawn together
  BILL_LOOKBACK: 24,       // months in which a bill's last charges must lie, as in forecast.js
  BILL_SPREAD: 1.25,       // and how far three charges of one price may be apart
  YEARLY_SPREAD: 1.1,
  GRACE_DAYS: 3,
  BIG_SHARE: 0.08,         // an irregular amount is above this share of a typical month…
  BIG_ROWS: 4,             // …and above this many usual rows
  BIG_PRIOR: 0.1,          // irregular amounts assumed before any was seen…
  BIG_PRIOR_MONTHS: 2,     // …in this many months
  PRICE_PRIOR: 0.2,        // price changes assumed…
  PRICE_PRIOR_MONTHS: 30,  // …in this many monthly charges
  PRICE_MOVES: Object.freeze([1.03, 1.05, 1.08, 1.12, 1.2]),   // sizes of a change where this ledger has shown none
  TREND_RUN: 4,            // price changes, 8 in 10 of them the same way, that make a trend
  TREND_MOST: 0.06,        // a price that moves faster than this from charge to charge swings, it does not creep
  TREND_FADE: 0.85,        // a trend keeps between this share of its pace and all of it from month to month
  LEVEL_WANDER: Object.freeze([0, 0.02, 0.08, 0.3, 1]),        // how much a level may wander per period, as a share of the noise…
  LEVEL_PRIOR: Object.freeze([0.1, 0.2, 0.3, 0.2, 0.2]),       // …and how likely each is before the rows speak
  SLOPE: 0.12,             // the slope expected of a level, as a share of the noise per period
  SLOPE_FADE: 0.9,         // what is left of a slope after each period to come
  NOISE: 0.18, NOISE_WEIGHT: 4,   // the noise of a period expected before any is measured, and how many periods that counts for
  SEASON: 0.2,             // how much a calendar month may differ before it has been seen twice
});
const {
  MIN_MONTHS, HOLE, PERIOD, PERIODS, POOL_WEEKS, BLOCK_WEEKS, BILL_LOOKBACK, BILL_SPREAD, YEARLY_SPREAD, GRACE_DAYS, BIG_SHARE, BIG_ROWS, BIG_PRIOR,
  BIG_PRIOR_MONTHS, PRICE_PRIOR, PRICE_PRIOR_MONTHS, PRICE_MOVES, TREND_RUN, TREND_MOST, TREND_FADE, LEVEL_WANDER, LEVEL_PRIOR, SLOPE, SLOPE_FADE,
  NOISE, NOISE_WEIGHT, SEASON,
} = PLAN;
const MONTH_DAYS = 365.25 / 12;
const MOVED = 0.005;       // a price that differs by less is the same price
/** @type {Record<number, import('./types.js').BillCadence>} */
const CADENCE = { 1: 'monthly', 3: 'quarterly', 12: 'yearly' };

// ---------- small numerics ----------

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
function median(values) {
  const sorted = Float64Array.from(values).sort(), mid = sorted.length >> 1;
  return !sorted.length ? 0 : sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
/** The q-quantile of ascending values, between two of them where it falls between. */
export function quantile(sorted, q) {
  const at = q * (sorted.length - 1), k = Math.floor(at);
  return k + 1 < sorted.length ? sorted[k] + (at - k) * (sorted[k + 1] - sorted[k]) : sorted[k];
}
/** How many of the first n ascending values are at most `limit`. */
function countUpTo(values, n, limit) {
  let lo = 0, hi = n;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (values[mid] <= limit) lo = mid + 1; else hi = mid; }
  return lo;
}

// ---------- random numbers ----------

/** Two whole numbers → one that looks like neither: the seed of a stream of its own. */
export function mix(a, b) {
  let hash = Math.imul(a ^ (b + 0x9e3779b9 + (a << 6) + (a >>> 2)), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** A stream of random numbers from one seed (mulberry32, as in the demo's generator). */
export function randomStream(seed) {
  let state = seed | 0, spare = NaN;
  const uniform = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** Box and Muller make two at a time. */
  const normal = () => {
    if (!Number.isNaN(spare)) { const kept = spare; spare = NaN; return kept; }
    const radius = Math.sqrt(-2 * Math.log(1 - uniform())), angle = 2 * Math.PI * uniform();
    spare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  };
  /** Marsaglia and Tsang's rejection method, for a shape of any size above 0. */
  const gamma = shape => {
    if (shape < 1) return gamma(shape + 1) * (1 - uniform()) ** (1 / shape);
    const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
      const x = normal(), v = (1 + c * x) ** 3;
      if (v > 0 && Math.log(1 - uniform()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
    }
  };
  const poisson = rate => {
    const x = uniform();
    let n = 0, term = Math.exp(-rate), sum = term;
    while (x > sum && n < 100) { n++; term *= rate / n; sum += term; }
    return n;
  };
  return { uniform, normal, gamma, poisson, whole: n => Math.floor(uniform() * n) };
}

// ---------- reading the rows once ----------

/**
 * The money out of a batch as columns, each merchant's rows, and the days that have any row at all
 * (a salary shows that the ledger covers its day, too). One reading serves the plan and its record.
 * @param {import('./types.js').Batch} batch
 */
export function readSpending(batch) {
  const { n, merchants } = batch;
  let count = 0;
  for (let i = 0; i < n; i++) if (batch.cents[i] < 0) count++;
  const day = new Int32Array(count), amount = new Float64Array(count), merchant = new Uint32Array(count), row = new Uint32Array(count);
  const month = new Int32Array(count), dayOfMonth = new Uint8Array(count);
  const covered = [];
  let previous = NaN, ordinal = 0, dom = 0;
  for (let i = 0, k = 0; i < n; i++) {
    if (batch.day[i] !== previous) {
      covered.push(previous = batch.day[i]);
      const [year, monthNumber, d] = civilFromDay(previous);
      ordinal = year * 12 + monthNumber - 1; dom = d;
    }
    if (!(batch.cents[i] < 0)) continue;
    day[k] = previous; amount[k] = -batch.cents[i]; merchant[k] = batch.merchant[i]; row[k] = i; month[k] = ordinal; dayOfMonth[k] = dom;
    k++;
  }
  const firstOf = new Uint32Array(merchants.length + 1);
  for (let k = 0; k < count; k++) firstOf[merchant[k] + 1]++;
  for (let code = 0; code < merchants.length; code++) firstOf[code + 1] += firstOf[code];
  const fill = firstOf.slice(), byMerchant = new Uint32Array(count);
  for (let k = 0; k < count; k++) byMerchant[fill[merchant[k]]++] = k;
  return { count, day, amount, merchant, row, month, dayOfMonth, firstOf, byMerchant, merchants, covered };
}

// ---------- what is known at the end of a day ----------

/**
 * One bill as the plan uses it. `state` in the month in progress: 'arrived', 'due', 'missed' (more than GRACE_DAYS late:
 * not expected any more this month), or null when no month is in progress or it is not due in it.
 * @typedef {{ code: number, period: 1 | 3 | 12, latest: number, varies: boolean, trend: number, amounts: number[], days: number[],
 *   usualDay: number, lastMonth: number, state: 'arrived' | 'due' | 'missed' | null }} Bill
 */

/**
 * The bills in force at the end of `today`, and which rows belong to bills, also to ones that have stopped (they leave
 * "everyday", so that a bill that has gone does not linger in it). The rules are those of forecast.js, with
 * one addition: a merchant that charged once in each of the last four months, always about the same day, is a bill at any amount.
 */
function billsAt(spending, end, asOf, monthNow, today) {
  const { firstOf, byMerchant, month, amount, dayOfMonth, merchants } = spending;
  /** Four charges, a month apart and within a week of each other: a bill at any amount. A shop seen once a month by chance keeps no day. */
  const onItsDay = (back, count) => {
    if (count < 4 || month[back(3)] - month[back(4)] !== 1) return false;
    const days = [1, 2, 3, 4].map(k => dayOfMonth[back(k)]);
    return Math.max(...days) - Math.min(...days) <= 7;
  };
  /** @type {Bill[]} */
  const bills = [];
  const taken = new Uint8Array(end), oldest = asOf - BILL_LOOKBACK;
  const moves = { count: 0, charges: 0, sizes: /** @type {number[]} */ ([]) };
  for (let code = 0; code < merchants.length; code++) {
    const from = firstOf[code];
    let known = firstOf[code + 1];
    while (known > from && byMerchant[known - 1] >= end) known--;
    let complete = known;                                  // its charges in complete months
    while (complete > from && month[byMerchant[complete - 1]] > asOf) complete--;
    if (complete - from < 2) continue;
    const back = k => byMerchant[complete - k];            // the k-th charge from the end
    const last = month[back(1)], gap = last - month[back(2)];
    let first = -1, varies = false;
    if (gap === 12) {
      const pair = [amount[back(1)], amount[back(2)]];
      const alone = complete - from < 3 || month[back(3)] < oldest || month[back(2)] - month[back(3)] === 12;
      if (alone && month[back(2)] >= oldest && Math.max(...pair) <= YEARLY_SPREAD * Math.min(...pair)) first = complete - 2;
    } else if ((gap === 1 || gap === 3) && complete - from >= 3 && month[back(2)] - month[back(3)] === gap && month[back(3)] >= oldest) {
      const three = [amount[back(1)], amount[back(2)], amount[back(3)]];
      varies = Math.max(...three) > BILL_SPREAD * Math.min(...three);
      if (!varies || (gap === 1 && onItsDay(back, complete - from))) first = complete - 3;
    }
    if (first < 0) continue;
    if (asOf >= last + gap) {                              // it was due and did not come: stopped
      if (!varies) for (let k = from; k < known; k++) taken[byMerchant[k]] = 1;
      continue;
    }
    while (first > from && month[byMerchant[first]] - month[byMerchant[first - 1]] === gap) first--;
    const charges = Array.from(byMerchant.subarray(first, known));
    for (const k of charges) taken[k] = 1;
    const amounts = charges.map(k => amount[k]), days = charges.map(k => dayOfMonth[k]);
    let trend = 0;
    if (gap !== 12) {
      const steps = ratiosOf(amounts.slice(-7)).map(Math.log);
      const up = steps.filter(step => step > MOVED).length, down = steps.filter(step => step < -MOVED).length;
      if (steps.length >= TREND_RUN && Math.max(up, down) >= 0.8 * steps.length && Math.abs(mean(steps)) <= TREND_MOST) trend = mean(steps);
    }
    if (trend) varies = false;
    if (!varies) {
      const changes = ratiosOf(amounts.slice(-13)), moved = changes.filter(ratio => Math.abs(ratio - 1) > MOVED);
      if (!trend && changes.length > 1 && moved.length > changes.length / 2) varies = true;
      else if (gap === 1) { moves.count += moved.length; moves.charges += changes.length; moves.sizes.push(...moved); }
    }
    const here = today !== null && month[charges.at(-1)] === monthNow;
    const usualDay = Math.max(...(here ? days.slice(0, -1) : days).slice(-3));
    bills.push({
      code, period: /** @type {1 | 3 | 12} */ (gap), latest: amounts.at(-1) ?? 0, varies, trend, usualDay, lastMonth: last,
      amounts: varies && gap === 1 ? amounts.slice(-6) : amounts.slice(-1), days: days.slice(-6),
      state: today === null || (monthNow - last) % gap ? null : here ? 'arrived' : today > usualDay + GRACE_DAYS ? 'missed' : 'due',
    });
  }
  return { bills, taken, moves };
}
const ratiosOf = amounts => amounts.slice(1).map((amount, k) => amount / amounts[k]);

/**
 * Everything a plan made at the end of `day` rests on, or { ok: false, complete } when there are too few complete months
 * since the last hole. A ledger that ends in the last three days of a month is taken to have all of it, as in forecast.js:
 * its plan starts with the next month.
 * @param {ReturnType<typeof readSpending>} spending
 * @param {number} day
 */
export function planView(spending, day) {
  const { covered, amount } = spending;
  const [year, monthNumber, today] = civilFromDay(day), length = daysInMonth(year, monthNumber), monthNow = year * 12 + monthNumber - 1;
  const inProgress = today < length - 2, asOf = inProgress ? monthNow - 1 : monthNow;
  const start = inProgress ? day + 1 : day + 1 + (length - today);
  let k = countUpTo(covered, covered.length, day) - 1;
  if (k < 0) return { ok: /** @type {const} */ (false), complete: 0, idle: false };
  while (k > 0 && covered[k] - covered[k - 1] <= HOLE) k--;
  const [firstYear, firstMonth, firstDay] = civilFromDay(covered[k]);
  const complete = asOf - (firstYear * 12 + firstMonth - 1 + (firstDay <= 3 ? 0 : 1)) + 1;
  if (complete < MIN_MONTHS) return { ok: /** @type {const} */ (false), complete: Math.max(0, complete), idle: false };

  const end = countUpTo(spending.day, spending.count, day);
  const { bills, taken, moves } = billsAt(spending, end, asOf, monthNow, inProgress ? today : null);
  const periods = Math.min(PERIODS, Math.floor((day - covered[k] + 1) / PERIOD)), days = periods * PERIOD, zero = day - days + 1;
  const daily = new Float64Array(days), rest = [];
  for (let i = countUpTo(spending.day, end, zero - 1); i < end; i++) {
    if (taken[i]) continue;
    rest.push(i);
    daily[spending.day[i] - zero] += amount[i];
  }
  const totals = () => Array.from({ length: periods }, (_, p) => daily.subarray(p * PERIOD, (p + 1) * PERIOD).reduce((a, b) => a + b, 0));
  let monthly = 0;
  for (const bill of bills) if (bill.period === 1) monthly += median(bill.amounts);
  const typical = median(totals().slice(-6)) * (MONTH_DAYS / PERIOD) + monthly;
  if (!(typical > 0)) return { ok: /** @type {const} */ (false), complete, idle: true };
  const bigFrom = Math.max(BIG_SHARE * typical, BIG_ROWS * median(rest.map(i => amount[i])));
  const big = rest.filter(i => amount[i] > bigFrom);
  for (const i of big) daily[spending.day[i] - zero] -= amount[i];
  const everyday = totals();
  return {
    ok: /** @type {const} */ (true), day, start, inProgress, complete, monthNow, asOf, bills, moves, daily, zero, periods, everyday,
    big, bigAmounts: big.map(i => amount[i]), bigFrom, bigMonths: days / MONTH_DAYS, everydayRows: rest.length - big.length,
    level: levelOf(everyday, Math.max(median(everyday), 0.02 * typical)), typical,
  };
}
/** @typedef {Extract<ReturnType<typeof planView>, { ok: true }>} View */

// ---------- the level of everyday spending ----------

/**
 * A local level with a slope on the logarithms of the period totals, by the Kalman filter, once for each LEVEL_WANDER.
 * All variances are in units of the noise's, which has an inverse gamma prior (NOISE, NOISE_WEIGHT), so what is known of
 * the noise at the end is an inverse gamma too and each fit has a likelihood in closed form: that and LEVEL_PRIOR weigh
 * the fits. → the fits at the last period, and the smoothed level of every period, which old weeks are divided by.
 */
export function levelOf(totals, usual) {
  const n = totals.length, y = totals.map(total => Math.log(Math.max(total, 0.05 * usual)));
  const fits = LEVEL_WANDER.map((wander, which) => {
    let level = y[0], slope = 0, vLevel = 1, cov = 0, vSlope = SLOPE ** 2;
    let squares = NOISE_WEIGHT * NOISE ** 2, logs = 0;
    const kept = [{ level, slope, vLevel, cov, vSlope }], ahead = [{ level, a: 1, b: 0, c: 1 }];
    for (let k = 1; k < n; k++) {
      const guess = level + slope, a = vLevel + 2 * cov + vSlope + wander, b = cov + vSlope, c = vSlope;
      ahead.push({ level: guess, a, b, c });
      const miss = y[k] - guess, spread = a + 1;
      squares += miss ** 2 / spread;
      logs += Math.log(spread);
      level = guess + (a / spread) * miss;
      slope += (b / spread) * miss;
      vLevel = a - a * a / spread; cov = b - a * b / spread; vSlope = c - b * b / spread;
      kept.push({ level, slope, vLevel, cov, vSlope });
    }
    const weight = NOISE_WEIGHT + n - 1;
    return { wander, level, slope, vLevel, cov, vSlope, squares, weight, log: Math.log(LEVEL_PRIOR[which]) - logs / 2 - (weight / 2) * Math.log(squares), kept, ahead };
  });
  const top = Math.max(...fits.map(fit => fit.log)), shares = fits.map(fit => Math.exp(fit.log - top)), all = shares.reduce((a, b) => a + b, 0);
  const smooth = new Float64Array(n);
  fits.forEach((fit, which) => {
    const share = shares[which] / all;
    let { level, slope } = fit;
    smooth[n - 1] += share * level;
    for (let k = n - 2; k >= 0; k--) {                     // Rauch, Tung and Striebel, written out for two by two
      const at = fit.kept[k], next = fit.ahead[k + 1], det = next.a * next.c - next.b ** 2;
      const dLevel = level - next.level, dSlope = slope - at.slope;
      const u = (next.c * dLevel - next.b * dSlope) / det, v = (next.a * dSlope - next.b * dLevel) / det;
      level = at.level + (at.vLevel + at.cov) * u + at.cov * v;
      slope = at.slope + (at.cov + at.vSlope) * u + at.vSlope * v;
      smooth[k] += share * level;
    }
  });
  const noise = fits.reduce((sum, fit, which) => sum + (shares[which] / all) * (fit.squares / fit.weight), 0);
  return { y, smooth, noise: Math.sqrt(noise), fits: fits.map(({ kept: _, ahead: __, log: ___, ...fit }, which) => ({ ...fit, share: shares[which] / all })) };
}

/**
 * What each calendar month (0 to 11) adds to the level: { mean, spread } on the logarithmic scale. The mean is 0 until the
 * month was seen in two years and lay on the same side of the level in both (in all, when there are more).
 */
function seasonOf({ level, zero, periods }) {
  const seen = Array.from({ length: 12 }, () => new Map());
  for (let k = 0; k < periods; k++) {                      // a period belongs to the month its middle is in
    const [year, month] = civilFromDay(zero + k * PERIOD + PERIOD / 2), years = seen[month - 1];
    years.set(year, [...(years.get(year) ?? []), level.y[k] - level.smooth[k]]);
  }
  return seen.map(years => {
    const apart = [...years.values()].map(mean), precision = 1 / SEASON ** 2 + apart.length / level.noise ** 2;
    if (apart.length < 2) return { mean: 0, spread: SEASON, years: apart.length };
    if (!apart.every(x => x > 0) && !apart.every(x => x < 0)) return { mean: 0, spread: 0.7 * SEASON, years: 0 };
    return { mean: apart.reduce((a, b) => a + b, 0) / level.noise ** 2 / precision, spread: Math.sqrt(1 / precision), years: apart.length };
  });
}

// ---------- the paths ----------

/** Whether a bill's rhythm reaches month `ordinal`. `lastMonth` is its last charge in a complete month. */
const falls = (bill, ordinal) => (ordinal - bill.lastMonth) % bill.period === 0;

const EVERYDAY = 1, IRREGULAR = 2, BILLS = 1000;           // the streams of one path; a bill's is BILLS + its merchant

/** The calendar months a plan of `months` months touches: { ordinal, start (its first simulated day), end, first } in day numbers. */
export function calendarAhead(view, months) {
  let [year, month] = civilFromDay(view.start);
  return Array.from({ length: months }, (_, k) => {
    const first = daysFromCivil(year, month, 1), found = { ordinal: year * 12 + month - 1, first, start: k ? first : view.start, end: first + daysInMonth(year, month) - 1 };
    if (++month > 12) { month = 1; year++; }
    return found;
  });
}

/**
 * `paths` futures from the day after the ledger's to the end of the `months`-th month ahead (the month in progress, when there
 * is one, is the first of them). → { calendar, days, total }: total[d * paths + p] is what path p has spent by the end of simulated day d, in cents.
 *   change   { code, kind: 'cancel' } or { code, kind: 'price', amount (cents) }: one bill from its next charge on
 * @param {View} view
 * @param {{ months: number, paths: number, seed: number, change?: { code: number, kind: 'cancel' | 'price', amount?: number } | null }} options
 */
export function simulate(view, { months, paths, seed, change = null }) {
  const { daily, bills, moves, level, start, periods, zero, bigAmounts, bigFrom, bigMonths } = view;
  const calendar = calendarAhead(view, months), days = calendar[months - 1].end - start + 1;
  const monthOf = new Uint8Array(days);
  calendar.forEach((month, h) => monthOf.fill(h, month.start - start, month.end - start + 1));
  const season = seasonOf(view);

  // The weeks everyday spending is drawn from, each day as a share of the level it was spent at.
  const block = BLOCK_WEEKS * 7, weeks = Math.min(POOL_WEEKS, periods * 4), oldest = periods * PERIOD - weeks * 7, blocks = weeks - BLOCK_WEEKS + 1;
  const pool = new Float64Array(weeks * 7);
  for (let t = 0; t < pool.length; t++) pool[t] = daily[oldest + t] / Math.exp(level.smooth[Math.floor((oldest + t) / PERIOD)]);
  // How much two periods differ because their weeks do; what the level's noise has beyond that is drawn once per period.
  const sums = Array.from({ length: blocks }, (_, b) => pool.subarray(b * 7, b * 7 + block).reduce((a, x) => a + x, 0));
  const middle = mean(sums), variance = sums.reduce((a, sum) => a + (sum - middle) ** 2, 0) / Math.max(1, blocks - 1);
  const byWeeks = middle > 0 ? variance / middle ** 2 / (PERIOD / block) : 0;
  // The first simulated day may be later in its week than the first day of a block.
  const phase = (((start - (zero + periods * PERIOD)) % 7) + 7) % 7;

  const priceChance = (moves.count + PRICE_PRIOR) / (moves.charges + PRICE_PRIOR_MONTHS);
  const priceMoves = moves.sizes.length ? [...moves.sizes, ...moves.sizes, ...PRICE_MOVES] : PRICE_MOVES;
  const changed = change ? bills.find(bill => bill.code === change.code) : undefined;
  const factor = !change || !changed ? 1 : change.kind === 'cancel' ? 0 : (change.amount ?? 0) / changed.latest;

  const total = new Float64Array(days * paths), spent = new Float64Array(days), effect = new Float64Array(months);
  for (let p = 0; p < paths; p++) {
    const own = mix(seed, p);
    spent.fill(0);

    // everyday: a level drawn from what is known of it, and weeks laid on it
    {
      const random = randomStream(mix(own, EVERYDAY));
      let pick = random.uniform(), which = 0;
      while (which < level.fits.length - 1 && (pick -= level.fits[which].share) > 0) which++;
      const fit = level.fits[which], noise = Math.sqrt(fit.squares / (2 * random.gamma(fit.weight / 2)));
      const z = random.normal(), sdLevel = Math.sqrt(fit.vLevel), sdSlope = Math.sqrt(fit.vSlope), rho = fit.cov / (sdLevel * sdSlope);
      let now = fit.level + noise * sdLevel * z;
      let slope = fit.slope + noise * sdSlope * (rho * z + Math.sqrt(Math.max(0, 1 - rho * rho)) * random.normal());
      const beyondWeeks = Math.sqrt(Math.max(0, noise * noise - byWeeks)), wander = noise * Math.sqrt(fit.wander);
      for (let h = 0; h < months; h++) { const month = season[calendar[h].ordinal % 12]; effect[h] = month.mean + month.spread * random.normal(); }
      let shock = 0, left = 0;
      for (let d = 0; d < days;) {
        const from = random.whole(blocks) * 7;
        for (let j = d ? 0 : phase; j < block && d < days; j++, d++) {
          if (!left) { now += slope + wander * random.normal(); slope *= SLOPE_FADE; shock = beyondWeeks * random.normal(); left = PERIOD; }
          left--;
          spent[d] = pool[from + j] * Math.exp(now + shock + effect[monthOf[d]]);
        }
      }
    }
    // irregular amounts: their rate is uncertain too, most of all when few were seen
    {
      const random = randomStream(mix(own, IRREGULAR)), seen = bigAmounts.length;
      const rate = random.gamma(BIG_PRIOR + seen) / (BIG_PRIOR_MONTHS + bigMonths);
      for (let k = random.poisson((rate * days) / MONTH_DAYS); k > 0; k--) {
        const d = random.whole(days), like = random.whole(seen + 1), z = random.normal();
        spent[d] += like < seen ? bigAmounts[like] * Math.exp(0.15 * z) : 2 * bigFrom * Math.exp(0.6 * z);
      }
    }
    // bills
    for (const bill of bills) {
      const random = randomStream(mix(own, BILLS + bill.code));
      const fade = TREND_FADE + (1 - TREND_FADE) * random.uniform();
      let price = bill.latest;
      for (let h = 0; h < months; h++) {
        const month = calendar[h];
        if (!falls(bill, month.ordinal)) continue;
        const a = random.uniform(), b = random.uniform(), on = bill.days[random.whole(bill.days.length)];
        if (h === 0 && view.inProgress && bill.state !== 'due') continue;
        if (bill.varies) price = bill.amounts[Math.floor(a * bill.amounts.length)];
        else {
          if (a < Math.min(0.5, priceChance * bill.period)) price *= priceMoves[Math.floor(b * priceMoves.length)];
          if (bill.trend) price *= Math.exp(bill.trend * fade ** h);
        }
        spent[Math.min(month.end, Math.max(month.start, month.first + on - 1)) - start] += price * (bill === changed ? factor : 1);
      }
    }
    let sum = 0;
    for (let d = 0; d < days; d++) total[d * paths + p] = sum += spent[d];
  }
  return { calendar, days, total, season };
}

// ---------- the plan ----------

const units = cents => Math.round(cents) / 100;
const monthKey = ordinal => `${String(Math.floor(ordinal / 12)).padStart(4, '0')}-${String((ordinal % 12) + 1).padStart(2, '0')}`;
const SAMPLES = 7;
const QUANTILES = Object.freeze({ lo: 0.1, q25: 0.25, mid: 0.5, q75: 0.75, hi: 0.9 });

/** A ledger's checksum (hexadecimal text of any length) → the whole number its futures are drawn from. */
export const seedOf = text => { let seed = 0x5ee5; for (const c of String(text)) seed = mix(seed, c.charCodeAt(0)); return seed; };

/** @returns {import('./types.js').PlanResult} */
const noPlan = (asOf, reason, complete = 0) => ({ status: 'insufficient', reason, asOf, complete, required: MIN_MONTHS });

/** Why there is no plan, in plain words. */
function whyNot(view) {
  if (view.idle) return 'Most recent months of this ledger have no spending, so there is nothing to draw the months ahead from.';
  return `A plan needs ${MIN_MONTHS} complete months without a gap of more than ${HOLE} days between two rows. This ledger ends with ${view.complete}.`;
}

/** The paths of one simulation as the page draws them: every end of a month with all its totals, and every day in five lines. */
function drawn({ calendar, days, total }, { start, before, paths }) {
  const line = () => new Array(days);
  /** @type {import('./types.js').PlanDays} */
  const lines = { lo: line(), q25: line(), mid: line(), q75: line(), hi: line() };
  const names = /** @type {(keyof typeof QUANTILES)[]} */ (Object.keys(QUANTILES));
  const endOf = new Map(calendar.map((month, h) => [month.end - start, h]));
  /** @type {import('./types.js').PlanEnd[]} */
  const ends = [];
  for (let d = 0; d < days; d++) {
    const sorted = total.slice(d * paths, (d + 1) * paths).sort();
    for (const name of names) lines[name][d] = units(before + quantile(sorted, QUANTILES[name]));
    const h = endOf.get(d);
    if (h === undefined) continue;
    // Seven of the futures to look at, evenly spread by where they end: the first seven could all lie in one half of the fan.
    const byEnd = Array.from({ length: paths }, (_, p) => p).sort((a, b) => total[d * paths + a] - total[d * paths + b]);
    const samples = Array.from({ length: Math.min(SAMPLES, paths) }, (_, k) => byEnd[Math.floor(((2 * k + 1) / (2 * SAMPLES)) * paths)])
      .map(p => Array.from({ length: d + 1 }, (_, day) => units(before + total[day * paths + p])));
    ends.push({
      month: monthKey(calendar[h].ordinal), day: d, lo: lines.lo[d], q25: lines.q25[d], mid: lines.mid[d], q75: lines.q75[d], hi: lines.hi[d],
      totals: Array.from(sorted, cents => units(before + cents)), samples,
    });
  }
  return { lines, ends };
}

/**
 * The months ahead as simulated futures. What comes back counts from the first day of the month in progress (or of the next
 * month, when the ledger ends with a complete one), with what is spent already in every figure.
 * @param {import('./types.js').Batch} batch
 * @param {{ seed: number, months: number, through?: number, paths?: number, change?: import('./types.js').PlanChange | null, spending?: ReturnType<typeof readSpending> }} options
 *   seed      the same seed and the same rows give the same futures; the engine passes seedOf(checksum)
 *   months    how many whole months after the month in progress
 *   through   the day the statement was made, when it is known (statement-day.js); otherwise the last row's
 *   change    one bill: { merchant, kind: 'cancel' } or { merchant, kind: 'price', amount } from its next charge on. The answer then has
 *             `changed`, drawn from the same random numbers, and the difference path by path
 *   spending  readSpending(batch), when the caller has it already
 * @returns {import('./types.js').PlanResult}  see types.js
 */
export function planAhead(batch, { seed, months, through, paths = PLAN.PATHS, change = null, spending = readSpending(batch) }) {
  if (!batch.n) return noPlan(null, 'There are no transactions to plan from.');
  const day = through ?? batch.day[batch.n - 1], asOf = isoDay(day);
  const view = planView(spending, day);
  if (!view.ok) return noPlan(asOf, whyNot(view), view.complete);
  const { inProgress, start, bills } = view;
  const count = months + (inProgress ? 1 : 0), from = calendarAhead(view, 1)[0].first;
  const spentBetween = (first, last) => {
    let sum = 0;
    for (let i = countUpTo(spending.day, spending.count, first - 1); i < spending.count && spending.day[i] <= last; i++) sum += spending.amount[i];
    return sum;
  };
  const before = inProgress ? spentBetween(from, day) : 0;

  const first = simulate(view, { months: count, paths, seed });
  const { lines, ends } = drawn(first, { start, before, paths });
  const dueIn = bill => first.calendar.filter(({ ordinal }, h) => falls(bill, ordinal) && !(h === 0 && inProgress && bill.state !== 'due'))
    .map(({ ordinal }) => monthKey(ordinal));

  /** @type {import('./types.js').PlanChanged | null} */
  let changed = null;
  const bill = change ? bills.find(entry => spending.merchants[entry.code] === change.merchant) : undefined;
  if (change && bill) {
    const other = simulate(view, { months: count, paths, seed, change: { code: bill.code, kind: change.kind, amount: Math.round((change.amount ?? 0) * 100) } });
    const again = drawn(other, { start, before, paths });
    changed = {
      ...change, days: again.lines,
      ends: again.ends.map((end, h) => {
        const at = ends[h].day * paths, apart = new Float64Array(paths);
        for (let p = 0; p < paths; p++) apart[p] = other.total[at + p] - first.total[at + p];
        apart.sort();
        return { ...end, difference: { lo: units(quantile(apart, 0.1)), mid: units(quantile(apart, 0.5)), hi: units(quantile(apart, 0.9)) } };
      }),
    };
  }

  // The calendar year, for "in all of 2026": only if the ledger has it from its first day.
  const year = civilFromDay(from)[0], january = daysFromCivil(year, 1, 1);
  const hasYear = view.asOf - view.complete + 1 <= year * 12 && from > january;
  const byAmount = (a, b) => b.amount - a.amount || (a.merchant < b.merchant ? -1 : 1);
  return {
    status: 'ok', asOf, inProgress, paths, months, complete: view.complete,
    from: isoDay(from), start: isoDay(start), spentSoFar: units(before),
    yearSoFar: hasYear ? { year, spent: units(spentBetween(january, from - 1)) } : null,
    ends, days: lines, changed,
    basis: {
      bills: bills.map(entry => ({
        merchant: spending.merchants[entry.code], cadence: CADENCE[entry.period], amount: units(entry.varies ? median(entry.amounts) : entry.latest),
        varies: entry.varies, trend: Math.round(1000 * (Math.exp(entry.trend) - 1)) / 1000, usualDay: entry.usualDay, state: entry.state, due: dueIn(entry),
      })).sort(byAmount),
      priceChanges: { count: view.moves.count, charges: view.moves.charges },
      everyday: { month: units(Math.exp(view.level.smooth[view.periods - 1]) * (MONTH_DAYS / PERIOD)), rows: view.everydayRows, from: isoDay(view.zero), weeks: Math.min(POOL_WEEKS, view.periods * 4) },
      irregular: { rows: view.big.map(i => spending.row[i]), above: units(view.bigFrom), months: Math.round(10 * view.bigMonths) / 10, sum: units(view.bigAmounts.reduce((a, b) => a + b, 0)) },
      seasons: first.season.flatMap((entry, month) => (entry.mean ? [{ month: month + 1, factor: Math.round(100 * Math.exp(entry.mean)) / 100, years: entry.years }] : [])),
    },
  };
}

/**
 * The record of such plans on this ledger: the same function where the ledger stood in earlier months, on the same day of the
 * month (or at the end of one, when it ends with a complete month), against what was then spent.
 * → per lead (0 the month in progress, 1 to `months` whole months after it): how many plans, and how many of the totals
 * fell between the lower and the upper line. The months of one plan overlap those of the next, so n is not n separate tests.
 * @param {import('./types.js').Batch} batch
 * @param {{ seed: number, months: number, through?: number, spending?: ReturnType<typeof readSpending> }} options
 * @returns {import('./types.js').PlanRecord}
 */
export function planRecord(batch, { seed, months, through, spending = readSpending(batch) }) {
  /** @type {import('./types.js').PlanRecord} */
  const record = { status: 'ok', leads: Array.from({ length: months + 1 }, (_, lead) => ({ lead, n: 0, inside: 0, below: 0, above: 0, folds: [] })) };
  if (!batch.n) return record;
  const day = through ?? batch.day[batch.n - 1], now = planView(spending, day);
  if (!now.ok) return record;
  const paths = PLAN.RECORD_PATHS, dayOfMonth = civilFromDay(day)[2], sums = new Map();
  for (let i = 0; i < spending.count && spending.day[i] <= day; i++) sums.set(spending.month[i], (sums.get(spending.month[i]) ?? 0) + spending.amount[i]);
  for (let back = Math.min(PLAN.RECORD_MONTHS, now.complete); back > 0; back--) {
    // The month `back` months ago: on the same day of it, or at its end.
    const ordinal = now.monthNow - back, year = Math.floor(ordinal / 12), month = (ordinal % 12) + 1, length = daysInMonth(year, month);
    if (now.inProgress && dayOfMonth >= length - 2) continue;
    const then = daysFromCivil(year, month, now.inProgress ? dayOfMonth : length), view = planView(spending, then);
    if (!view.ok) continue;
    const leads = Math.min(months + (now.inProgress ? 1 : 0), now.asOf - (now.inProgress ? ordinal : ordinal + 1) + 1);
    if (leads < 1) continue;
    const { calendar, total } = simulate(view, { months: leads, paths, seed: mix(seed, then) });
    let before = 0, actual = 0;                            // counted from the first of the month, like the plan itself
    if (now.inProgress) for (let i = countUpTo(spending.day, spending.count, then - dayOfMonth); spending.day[i] <= then; i++) before += spending.amount[i];
    calendar.forEach((target, h) => {
      actual += sums.get(target.ordinal) ?? 0;
      const at = (target.end - view.start) * paths, sorted = total.slice(at, at + paths).sort();
      const [lo, mid, hi] = [QUANTILES.lo, QUANTILES.mid, QUANTILES.hi].map(q => units(before + quantile(sorted, q))), spent = units(actual);
      const lead = record.leads[h + (now.inProgress ? 0 : 1)], inside = spent >= lo && spent <= hi;
      lead.n++;
      if (inside) lead.inside++; else if (spent < lo) lead.below++; else lead.above++;
      lead.folds.push({ madeOn: isoDay(then), until: monthKey(target.ordinal), lo, mid, hi, spent, inside });
    });
  }
  return record;
}
