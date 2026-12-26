// Forecast: where this month's spending will end and what the next months will cost, each as
// a range, with a replay of the same method over the ledger's own past as the evidence.
//
// The method, in two sentences. Spending is split into bills (a merchant that charged three
// times in a row a month or a quarter apart, or twice a year apart, for about the same
// amount) and everything else; a bill is added in the months its schedule says, at its latest
// amount, and everything else at its median over the last six complete months. The range is
// how far that same recipe missed when it was replayed on this ledger's earlier months.
//
// One question is asked of every month: how much is still to come after day d?
//
//   still to come   = bills due after day d + median(what each of the last 6 months spent
//                     after its day d, bills left out)
//   a later month   is the question with d = 0
//   this month      = spent so far + still to come after today
//   range           = spent so far + (√still to come ∓ t × s × √typical month)²
//
// The range is built on square roots because money still to be spent cannot go below zero
// and overshoots (a laptop, a holiday) further than it undershoots; on that scale a miss
// early in a month and a miss late in it are of one size, and a month with nothing in it is
// a number like any other. s is the size of the replay's misses, measured below and above
// the forecast separately. A short history has few misses to measure, so s starts from a
// prior, PRIOR_SCALE, that counts as PRIOR_WEIGHT imaginary misses and is outvoted as real
// ones arrive; the Student-t multiplier widens the range for the same reason. What is spent
// already is known exactly and is no part of the range.
//
// The replay (backtest) does not have a method of its own. forecastAt() makes the forecast
// of "the ledger as it ended there", and it is called once for today and once for every
// replayed month: with the months before it, the bills known then, the misses measured by
// then, and "today" on the day of the last row there was. A replayed forecast is therefore
// what the page would have shown at the time, and the tests hold it to that.
//
// "Today" is the day the statement was made, when the caller knows it (`through`: src/engine/
// statement-day.js finds it), and otherwise the ledger's last day. A replayed month stands on the
// same terms: on the same day of its own month when the day is known, on the day of its last row
// by then when it is not. Nothing here reads a clock or a random number, and nothing touches the DOM. Money comes in as integer cents and goes out in currency units.
// Why this and not something cleverer: docs/DESIGN.md, section 11.
import { civilFromDay, daysInMonth, isoDay } from './calendar.js';

/** The numbers the method is made of. Changing one changes the forecast; tests pin them. */
export const FORECAST = Object.freeze({
  WINDOW: 6,              // complete months the medians are taken over
  BILL_CHARGES: 3,        // charges in a row, each a month or each a quarter after the one before, make a bill…
  BILL_SPREAD: 1.25,      // …if the largest is at most this multiple of the smallest
  YEARLY_SPREAD: 1.1,     // a yearly bill is believed after two charges, so the two must agree more closely
  BILL_LOOKBACK: 24,      // months back in which a bill's charges are looked for
  GRACE_DAYS: 3,          // a bill this many days late is no longer expected this month
  MIN_MONTHS: 4,          // complete months needed: three to learn from, one to check against
  MAX_LAG: 2,             // missing months tolerated between the last complete month and today
  REPLAY_MONTHS: 24,      // how far back the replay goes: older misses say little about now
  PRIOR_SCALE: 0.1,       // the miss expected before any is measured, on the square-root scale: about ±20% of a month
  PRIOR_WEIGHT: 3,        // how many measured misses the prior counts for
  MAX_HORIZON: 24,        // months ahead that can be asked for: the replay reaches no further back
  MIN_CHECKS: 5,          // replayed forecasts needed before the ranges are judged at all
  UNLIKELY: 0.05,         // the ranges "do not hold" when so few hits would happen less often than this by chance
});

const {
  WINDOW, BILL_CHARGES, BILL_SPREAD, YEARLY_SPREAD, BILL_LOOKBACK, GRACE_DAYS, MIN_MONTHS, MAX_LAG, REPLAY_MONTHS,
  PRIOR_SCALE, PRIOR_WEIGHT, MAX_HORIZON, MIN_CHECKS, UNLIKELY,
} = FORECAST;
const MIN_ORIGIN = MIN_MONTHS - 2;   // index of the first month a replayed forecast is made after: three months behind it
const CADENCE = { 1: 'monthly', 3: 'quarterly', 12: 'yearly' };

// ---------- small numerics ----------

/** Median of an array of numbers (0 for an empty one). The array is sorted in place. */
function median(values) {
  const n = values.length, mid = n >> 1;
  if (!n) return 0;
  values.sort((a, b) => a - b);
  return n % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

/** Simpson's rule for ∫ cos(θ)^power dθ from 0 to `upTo`. The curve is smooth and at most 1 high. */
function cosPowerIntegral(power, upTo) {
  const steps = 64, width = upTo / steps;
  let sum = 1 + Math.cos(upTo) ** power;
  for (let k = 1; k < steps; k++) sum += (k % 2 ? 4 : 2) * Math.cos(k * width) ** power;
  return (sum * width) / 3;
}

const quantiles = new Map();

/**
 * The p-quantile (p ≥ 0.5) of Student's t with `dof` degrees of freedom. With t = √dof·tan θ
 * the density becomes cos(θ)^(dof − 1), so the distribution function is a ratio of two
 * integrals of a smooth bounded curve and needs no gamma function: the quantile is the θ
 * where the integral from 0 reaches (2p − 1) of the integral to π/2. Newton's method finds it
 * from θ = 0: the integral rises and flattens, so every step lands short of the answer and
 * the steps never overshoot.
 */
export function tQuantile(p, dof) {
  const key = `${p}/${dof}`;
  let t = quantiles.get(key);
  if (t !== undefined) return t;
  const power = dof - 1;
  const target = (2 * p - 1) * cosPowerIntegral(power, Math.PI / 2);
  let theta = 0;
  for (let k = 0; k < 100; k++) {
    const step = (target - cosPowerIntegral(power, theta)) / Math.cos(theta) ** power;
    theta += step;
    if (!(step > 1e-13)) break;
  }
  // A level a hair below 1 asks for θ a hair below a right angle, where the tangent has no end.
  t = Math.sqrt(dof) * Math.tan(Math.min(theta, Math.PI / 2 - 1e-6));
  if (quantiles.size < 4096) quantiles.set(key, t);
  return t;
}

/** P(at most `hits` of `n` land inside) if each lands inside with probability `level`. */
function chanceOfAtMost(hits, n, level) {
  let term = (1 - level) ** n, total = 0;
  for (let k = 0; k <= hits; k++) {
    total += term;
    term *= ((n - k) / (k + 1)) * (level / (1 - level));
  }
  return total;
}

// A miss is measured on square roots and in units of a typical month, so it means the same
// for a household that spends 800 a month and one that spends 8,000:
//   (√actual − √expected) / √typical
// It is held to ±3: a month sixteen times the usual one says "far above", not how far.
const MAX_MISS = 3;
const missOf = (actual, expected, typical) =>
  Math.max(-MAX_MISS, Math.min(MAX_MISS, (Math.sqrt(actual) - Math.sqrt(expected)) / Math.sqrt(typical)));

/**
 * The central `level` range of an amount still to come, around `expected`, from the misses
 * the same forecast made before. The spread is measured on each side on its own: each side
 * sees about half of the misses, so its sum of squares is doubled. → [lo, hi], lo ≥ 0.
 */
function rangeAround(expected, typical, misses, level) {
  let below = PRIOR_WEIGHT * PRIOR_SCALE * PRIOR_SCALE, above = below;
  for (const miss of misses) {
    if (miss < 0) below += 2 * miss * miss; else above += 2 * miss * miss;
  }
  const dof = PRIOR_WEIGHT + misses.length;
  const reach = tQuantile((1 + level) / 2, dof) * Math.sqrt(typical / dof);
  const root = Math.sqrt(expected);
  return [Math.max(0, root - reach * Math.sqrt(below)) ** 2, (root + reach * Math.sqrt(above)) ** 2];
}

// ---------- reading the batch ----------

const monthKey = ordinal => {
  const year = Math.floor(ordinal / 12), month = ordinal - year * 12 + 1;
  return `${String(year).padStart(4, '0')}-${month < 10 ? '0' : ''}${month}`;
};

/**
 * The ledger's months without reading their rows: where each starts and ends in the calendar
 * and in the columns. A month's spending is filled in later, by readMonths(), if it is needed.
 * `through` is the day the ledger reaches (the last row's, or the later day its statement was
 * made): the months are those of a ledger with one more row, of amount zero, on that day.
 */
function outlineMonths(batch, through) {
  const { day, monthStart } = batch;
  const months = batch.months.map((key, m) => {
    const start = monthStart[m], end = monthStart[m + 1];
    const [year, month, firstDay] = civilFromDay(day[start]);
    const dayZero = day[start] - firstDay;             // day number of the day before the 1st
    return {
      ordinal: year * 12 + month - 1, key, start, end, dayZero,
      firstDay, lastDay: day[end - 1] - dayZero, length: daysInMonth(year, month),
      spend: 0, upTo: null,
    };
  });
  const [year, month, dayOfMonth] = civilFromDay(through);
  const ordinal = year * 12 + month - 1, newest = months[months.length - 1];
  if (newest.ordinal === ordinal) newest.lastDay = dayOfMonth;
  else {
    months.push({
      ordinal, key: monthKey(ordinal), start: batch.n, end: batch.n, dayZero: through - dayOfMonth,
      firstDay: dayOfMonth, lastDay: dayOfMonth, length: daysInMonth(year, month), spend: 0, upTo: null,
    });
  }
  return months;
}

/**
 * The months the ledger covers from start to end. A month in the middle of the ledger is
 * complete; the first month, and a month that follows a hole, only if its rows start in its
 * first three days; the last month, and a month before a hole, only if its rows reach its
 * last three days (the rule completeMonths in detect.js applies to the ledger's last month).
 */
function completeMonths(months) {
  return months.filter((month, m) => {
    const follows = m > 0 && months[m - 1].ordinal === month.ordinal - 1;
    const followed = m < months.length - 1 && months[m + 1].ordinal === month.ordinal + 1;
    return (follows || month.firstDay <= 3) && (followed || month.lastDay >= month.length - 2);
  });
}

const steady = (a, b, spread) => a <= spread * b && b <= spread * a;
const steadyRun = (a, b, c, spread) => Math.max(a, b, c) <= spread * Math.min(a, b, c);

/**
 * Two passes over the rows of `months`. The first fills each month's `upTo` (upTo[d] is what
 * was spent on days 1 to d, in cents; upTo[31] is the month) and marks the merchants that
 * could be a bill at some point: somewhere their charges come a month, a quarter or a year
 * apart at a steady price the way billFrom() below asks, which very few merchants' do. The
 * second collects the charges of those merchants only:
 * code → { month: [ordinal], day: [day of month], cents: [] }, oldest first.
 */
function readMonths(batch, months) {
  const { day, cents, merchant } = batch;
  const merchantCount = batch.merchants.length;
  // Per merchant: the month and amount of its latest charge, and the gap and amount before that.
  const lastMonth = new Int32Array(merchantCount).fill(-1), lastCents = new Float64Array(merchantCount);
  const lastGap = new Int32Array(merchantCount), earlierCents = new Float64Array(merchantCount);
  const candidate = new Uint8Array(merchantCount);
  let candidates = 0;
  for (const month of months) {
    const upTo = month.upTo = new Float64Array(32), { ordinal, dayZero } = month;
    for (let i = month.start; i < month.end; i++) {
      const out = -cents[i];
      if (!(out > 0)) continue;
      upTo[day[i] - dayZero] += out;
      const code = merchant[i], before = lastMonth[code], gap = before < 0 ? 0 : ordinal - before;
      if (gap && !candidate[code]) {
        const pair = lastCents[code];
        // Never stricter than billFrom(), which decides: this only spares the other merchants a list.
        const isBill = gap === 12 ? steady(out, pair, BILL_SPREAD)
          : (gap === 1 || gap === 3) && gap === lastGap[code] && steadyRun(out, pair, earlierCents[code], BILL_SPREAD);
        if (isBill) { candidate[code] = 1; candidates++; }
      }
      lastGap[code] = gap;
      earlierCents[code] = lastCents[code];
      lastMonth[code] = ordinal;
      lastCents[code] = out;
    }
    for (let d = 1; d < 32; d++) upTo[d] += upTo[d - 1];
    month.spend = upTo[31];
  }
  const charges = new Map();
  if (!candidates) return charges;
  for (const month of months) {
    for (let i = month.start; i < month.end; i++) {
      const code = merchant[i];
      if (!candidate[code] || !(cents[i] < 0)) continue;
      let list = charges.get(code);
      if (!list) charges.set(code, list = { month: [], day: [], cents: [] });
      list.month.push(month.ordinal);
      list.day.push(day[i] - month.dayZero);
      list.cents.push(-cents[i]);
    }
  }
  return charges;
}

/** How many of the ascending `values` are at most `limit`. */
function countUpTo(values, limit) {
  let lo = 0, hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] <= limit) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** The day of the month of the last row of `month` on or before its day `cut` (0: there is none). */
function lastRowDay(batch, month, cut) {
  let lo = month.start, hi = month.end;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (batch.day[mid] <= month.dayZero + cut) lo = mid + 1; else hi = mid;
  }
  return lo > month.start ? batch.day[lo - 1] - month.dayZero : 0;
}

// ---------- bills ----------

/**
 * The bill a merchant's charges make as of the end of month `asOf`, or null. Only its latest
 * charges count, and only those of the last BILL_LOOKBACK months:
 *   monthly, quarterly   the last three are each one month (each three months) after the one
 *                        before, and the largest is at most BILL_SPREAD times the smallest
 *   yearly               the last two are twelve months apart and within YEARLY_SPREAD, and
 *                        the merchant did not charge in between or in the year before
 * Two charges a month apart are not a bill: two trips to the same shop look exactly like that.
 * → { period (months), amount (the latest, cents), lastMonth, usualDay (the latest day of the
 *     month it came on), stopped: a month in which it was due has passed without it }
 */
function billFrom(list, asOf) {
  const n = countUpTo(list.month, asOf);
  if (n < 2) return null;
  const lastMonth = list.month[n - 1], period = lastMonth - list.month[n - 2], oldest = asOf - BILL_LOOKBACK;
  let first;
  if (period === 12) {
    first = n - 2;
    if (first > 0 && list.month[first - 1] >= oldest && list.month[first] - list.month[first - 1] !== 12) return null;
  } else if (period === 1 || period === 3) {
    first = n - BILL_CHARGES;
    for (let k = first; k < n - 2; k++) if (k < 0 || list.month[k + 1] - list.month[k] !== period) return null;
  } else {
    return null;
  }
  if (first < 0 || list.month[first] < oldest) return null;
  let least = Infinity, most = 0, usualDay = 0;
  for (let k = first; k < n; k++) {
    least = Math.min(least, list.cents[k]);
    most = Math.max(most, list.cents[k]);
    usualDay = Math.max(usualDay, list.day[k]);
  }
  if (most > (period === 12 ? YEARLY_SPREAD : BILL_SPREAD) * least) return null;
  return { period, amount: list.cents[n - 1], lastMonth, usualDay, stopped: asOf >= lastMonth + period };
}

/** Whether a bill falls due in month `ordinal`: a whole number of its periods after its last charge. */
const dueIn = (bill, ordinal) => ordinal > bill.lastMonth && (ordinal - bill.lastMonth) % bill.period === 0;

// ---------- the forecast of a ledger as it ended at some point ----------

/**
 * Everything a forecast is made from, over `history` (every complete month, oldest first; the
 * months from `readFrom` on have been read). → forecastAt and what the replay needs beside it.
 */
function createForecaster(batch, history, charges, dayKnown) {
  const indexOf = new Map(history.map((month, i) => [month.ordinal, i]));
  const views = new Array(history.length);

  /**
   * What is known at the end of history[i]: the bills and the bills that have stopped, the
   * charges of both in each month of the window (they are left out of "everything else", so
   * a bill that has gone does not linger in the medians), the median of everything else, and
   * a typical month (everything else + the monthly bills), which is the unit misses are measured in.
   */
  function viewAt(i) {
    if (views[i]) return views[i];
    const asOf = history[i].ordinal, first = Math.max(0, i - WINDOW + 1);
    const bills = [], stopped = [];
    const taken = Array.from({ length: i - first + 1 }, () => ({ day: /** @type {number[]} */ ([]), cents: /** @type {number[]} */ ([]) }));
    for (const [code, list] of charges) {
      const bill = billFrom(list, asOf);
      if (!bill) continue;
      bill.code = code;
      if (bill.stopped && bill.lastMonth < history[first].ordinal) continue;   // gone from the window: nothing left to take out
      (bill.stopped ? stopped : bills).push(bill);
      for (let k = countUpTo(list.month, asOf) - 1; k >= 0 && list.month[k] >= history[first].ordinal; k--) {
        const slot = indexOf.get(list.month[k]);
        if (slot === undefined) continue;
        taken[slot - first].day.push(list.day[k]);
        taken[slot - first].cents.push(list.cents[k]);
      }
    }
    const view = views[i] = { i, asOf, first, bills, stopped, taken, everyday: 0, typical: 0 };
    view.everyday = everythingElseAfter(view, 0);
    view.typical = view.everyday;
    for (const bill of bills) if (bill.period === 1) view.typical += bill.amount;
    return view;
  }

  /** Median over the window of what a month spent after its day `cut`, bills left out; whole cents. */
  function everythingElseAfter(view, cut) {
    const rest = [];
    for (let j = view.first; j <= view.i; j++) {
      const { upTo } = history[j], { day, cents } = view.taken[j - view.first];
      let value = upTo[31] - upTo[cut];
      for (let k = 0; k < day.length; k++) if (day[k] > cut) value -= cents[k];
      rest.push(value);
    }
    return Math.round(median(rest));                     // whole cents, so the parts add up to the point
  }

  /** The bills of `view` that fall due in month `ordinal`, in cents. */
  function billsDue(view, ordinal) {
    let total = 0;
    for (const bill of view.bills) if (dueIn(bill, ordinal)) total += bill.amount;
    return total;
  }

  /**
   * What is still to come in `target` after its day `cut`. A bill due this month counts as
   * still to come when it has not been charged by `cut` and is not more than GRACE_DAYS
   * later than it has been. → { spentSoFar, billsDue, everydayRest, states: code → state }
   */
  function stillToCome(view, target, cut) {
    const states = new Map();
    let due = 0;
    for (const bill of view.bills) {
      if (!dueIn(bill, target.ordinal)) continue;
      const list = charges.get(bill.code);
      let arrived = false;
      for (let k = countUpTo(list.month, target.ordinal) - 1; k >= 0 && list.month[k] === target.ordinal; k--) {
        if (list.day[k] <= cut) arrived = true;
      }
      const state = arrived ? 'arrived' : cut <= bill.usualDay + GRACE_DAYS ? 'due' : 'missed';
      if (state === 'due') due += bill.amount;
      states.set(bill.code, state);
    }
    return { spentSoFar: target.upTo[cut], billsDue: due, everydayRest: everythingElseAfter(view, cut), states };
  }

  /**
   * Where a ledger that stopped on or before day `cut` of history[u] would have stood. When the
   * day of the statement is known (`dayKnown`), on that day; otherwise "today" is the day of the
   * last row there was, as it is for the ledger itself. null when it would have had no month in
   * progress there (no row yet, or a day within the month's final three), too old a history (see
   * MAX_LAG), or no typical month to project.
   */
  function cutStation(u, cut) {
    const target = history[u];
    const day = dayKnown ? cut : lastRowDay(batch, target, Math.min(cut, target.length));
    if (!day || day >= target.length - 2) return null;
    if (target.ordinal - history[u - 1].ordinal - 1 > MAX_LAG) return null;
    const view = viewAt(u - 1);
    return view.typical > 0 ? { view, target, day } : null;
  }

  // A miss is a fact about the past: once measured it is the same for every later forecast
  // that looks back at it, so each is worked out once.
  const missed = new Map();
  const remembered = (key, measure) => {
    let miss = missed.get(key);
    if (miss === undefined) missed.set(key, miss = measure());
    return miss;
  };

  /** The misses, known at the end of history[i], of the forecasts made `lead` months ahead. */
  function monthMisses(i, lead) {
    const misses = [];
    for (let origin = Math.max(MIN_ORIGIN, i - REPLAY_MONTHS); origin < i; origin++) {
      // Only what was known by then: a two-months-ahead miss is measured a month after the
      // next forecast goes out, so it may not shape that one's range.
      const j = indexOf.get(history[origin].ordinal + lead);
      if (j === undefined || j > i) continue;
      const miss = remembered(origin * 64 + lead, () => {
        const view = viewAt(origin);
        if (!(view.typical > 0)) return null;            // the page showed no forecast then
        return missOf(history[j].spend, view.everyday + billsDue(view, history[j].ordinal), view.typical);
      });
      if (miss !== null) misses.push(miss);
    }
    return misses;
  }

  /** The misses, known at the end of history[i], of the forecasts made on day `cut` of a month in progress. */
  function cutMisses(i, cut) {
    const misses = [];
    for (let u = Math.max(MIN_ORIGIN + 1, i + 1 - REPLAY_MONTHS); u <= i; u++) {
      const station = cutStation(u, cut);
      if (!station) continue;
      misses.push(remembered(-(u * 32 + station.day), () => {
        const guess = stillToCome(station.view, station.target, station.day);
        return missOf(station.target.spend - guess.spentSoFar, guess.billsDue + guess.everydayRest, station.view.typical);
      }));
    }
    return misses;
  }

  /**
   * The forecast of a ledger whose newest complete month is history[i] and that ends there
   * (`target` null) or on day `cut` of the month in progress `target`. Today's forecast and
   * every replayed one are made here and nowhere else. Cents.
   *   months[k]   `count` months from `firstOrdinal`: { ordinal, lead, point, lo, hi, bills, everyday }
   *   current     null | { spentSoFar, point, lo, hi, billsDue, everydayRest, states }
   */
  function forecastAt(i, target, cut, firstOrdinal, count, level) {
    const view = viewAt(i);
    const months = [];
    for (let k = 0; k < count; k++) {
      const ordinal = firstOrdinal + k, lead = ordinal - view.asOf;
      const bills = billsDue(view, ordinal), point = bills + view.everyday;
      const [lo, hi] = rangeAround(point, view.typical, monthMisses(i, lead), level);
      months.push({ ordinal, lead, point, lo, hi, bills, everyday: view.everyday });
    }
    /** @type {(ReturnType<typeof stillToCome> & { point: number, lo: number, hi: number }) | null} */
    let current = null;
    if (target) {
      const guess = stillToCome(view, target, cut);
      const expected = guess.billsDue + guess.everydayRest;
      const [lo, hi] = rangeAround(expected, view.typical, cutMisses(i, cut), level);
      current = { ...guess, point: guess.spentSoFar + expected, lo: guess.spentSoFar + lo, hi: guess.spentSoFar + hi };
    }
    return { view, months, current };
  }

  return { forecastAt, viewAt, cutStation, indexOf };
}

// ---------- the result ----------

const units = cents => Math.round(cents) / 100;
const round4 = value => Math.round(value * 1e4) / 1e4;
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * A list of replayed forecasts in a few numbers: how many, how many inside their range, the
 * median of |point − actual| / actual, the average of |point − actual| in money, and the last
 * two for the baseline ("the same as the last complete month") where the folds carry one.
 */
function score(folds) {
  const errors = [], baseline = [], misses = [], baselineMisses = [];
  let inside = 0;
  for (const fold of folds) {
    if (fold.inside) inside++;
    misses.push(Math.abs(fold.point - fold.actual));
    if (fold.baseline !== undefined) baselineMisses.push(Math.abs(fold.baseline - fold.actual));
    if (!(fold.actual > 0)) continue;
    errors.push(Math.abs(fold.point - fold.actual) / fold.actual);
    if (fold.baseline !== undefined) baseline.push(Math.abs(fold.baseline - fold.actual) / fold.actual);
  }
  const summary = {
    n: folds.length, inside,
    medianError: errors.length ? round4(median(errors)) : null,
    meanMiss: misses.length ? units(100 * mean(misses)) : null,
  };
  if (baseline.length) summary.baselineMedianError = round4(median(baseline));
  if (baselineMisses.length) summary.baselineMeanMiss = units(100 * mean(baselineMisses));
  return summary;
}

/**
 * The replay of the first forecast the page shows, as a verdict: `holds` is null while fewer
 * than MIN_CHECKS forecasts could be replayed, and false when so few of them landed inside
 * that a range which really held `level` of the time would do that badly less than one time
 * in twenty.
 */
function verdictOf(about, summary, level) {
  const { n = 0, inside = 0, meanMiss = null } = summary ?? {};
  return { about, n, inside, meanMiss, holds: n >= MIN_CHECKS ? chanceOfAtMost(inside, n, level) >= UNLIKELY : null };
}

/**
 * @param {string | null} asOf
 * @param {string} reason
 * @param {number} [completeMonths]
 * @returns {import('./types.js').ForecastResult}
 */
const insufficient = (asOf, reason, completeMonths = 0) => ({
  status: 'insufficient',
  reason,
  asOf,
  currentMonth: null,
  months: [],
  backtest: {
    completeMonths, requiredMonths: MIN_MONTHS, firstLead: null, monthsAhead: [], folds: [], currentMonth: null,
    verdict: verdictOf(null, null, 0.8),
  },
});

/** @typedef {NonNullable<ReturnType<ReturnType<typeof createForecaster>['forecastAt']>['current']>} CurrentGuess */

/**
 * @param {import('./types.js').Batch} batch  the engine's batch (buildBatch in batch.js)
 * @param {{ horizon?: number, level?: number, through?: number }} [opts]
 *               horizon = 3, level = 0.8. horizon: a whole number of months from 1 to
 *               FORECAST.MAX_HORIZON; level: a number above 0 and below 1. A value that is
 *               neither is not replaced by a default: the forecast is refused (status
 *               'insufficient') and `reason` names the option, so that nobody is handed an 80%
 *               range who asked for another. An option left out or undefined is its default.
 *               through: the day number of the day the statement was made, when it is known; not
 *               before the last row. The month in progress is then counted from that day, and so
 *               is every replayed one. Left out, the last row is the last thing known.
 * @returns {import('./types.js').ForecastResult}  in full:
 *   status: 'ok' | 'insufficient',
 *   reason?: string,                    plain words, when insufficient
 *   asOf: 'YYYY-MM-DD' | null,          the day the forecast is made on: `through`, or the ledger's last
 *                                       day (null for an empty ledger)
 *   dayKnown: true,                     only when `through` was given
 *   level, horizon,                     as used (when ok)
 *   currentMonth: null | { month, spentSoFar, point, lo, hi, billsDue, everydayRest },
 *                                       point = spentSoFar + billsDue + everydayRest
 *   months: [{ month, point, lo, hi, bills, everyday }],
 *                                       `horizon` of them when ok, the first right after the current
 *                                       month (or after the last month when that is complete);
 *                                       point = bills + everyday
 *   basis: {                            what the points are made of (when ok); the page's trace reads it
 *     months: ['YYYY-MM'],              the complete months the medians were taken over
 *     everyday,                         the median of everything else in those months
 *     bills: [{ merchant, cadence, amount, usualDay, lastCharged: 'YYYY-MM', due: ['YYYY-MM'], state }],
 *                                       cadence 'monthly' | 'quarterly' | 'yearly'; due: the forecast
 *                                       months it is added to; state in the current month: 'arrived',
 *                                       'due', 'missed', or null when it is not due in it (or there is none)
 *     stopped: [{ merchant, cadence, amount, lastCharged }],
 *                                       bills that did not come when they were due: in no forecast,
 *                                       and left out of the medians
 *                                       a bill or a stopped one that was charged after the newest complete
 *                                       month also has since: { month, amount }, its latest charge;
 *                                       amount and lastCharged are what the forecast was made from
 *     currentMonth: null | { day },     the day of the month the forecast is made on
 *   },
 *   backtest: {
 *     completeMonths, requiredMonths,
 *     firstLead,                        how many months after the newest complete month months[0] is:
 *                                       1, or 2 when a month is in progress (its rows are not used for
 *                                       the months after it); months[k] is judged by lead firstLead + k
 *     monthsAhead: [{ lead, n, inside, medianError, meanMiss, baselineMedianError, baselineMeanMiss }],
 *                                       per months-ahead: forecasts replayed, how many actual totals
 *                                       fell inside their range, the median of |point − actual| / actual,
 *                                       the average of |point − actual|, and the last two for "next
 *                                       month equals the last complete month"
 *     folds: [{ month, madeAfter, lead, point, lo, hi, baseline, actual, inside }],
 *     currentMonth: null | { day, n, inside, medianError, meanMiss,
 *                            folds: [{ month, day, spentSoFar, point, lo, hi, actual, inside }] },
 *                                       earlier months, each cut on the same day of the month, or at
 *                                       its last row by then when the day of the statement is not known
 *     verdict: { about: 'currentMonth' | 'months', n, inside, meanMiss, holds },
 *                                       the replay of the first forecast shown; see verdictOf
 *   }
 * Money is spending as positive currency units. lo ≤ point ≤ hi, lo ≥ 0, and for the current
 * month lo ≥ spentSoFar.
 */
export function forecastSpend(batch, opts) {
  const horizon = opts?.horizon ?? 3, level = opts?.level ?? 0.8;
  const n = batch?.n ?? 0;
  if (!n) return insufficient(null, 'There are no transactions to forecast from.');

  const dayKnown = opts?.through !== undefined;
  const lastDayNumber = opts?.through ?? batch.day[n - 1];
  if (!Number.isInteger(lastDayNumber) || lastDayNumber < batch.day[n - 1]) {
    return insufficient(isoDay(batch.day[n - 1]), 'No forecast: the day the statement was made must be a day, and not before its last row.');
  }
  const asOf = isoDay(lastDayNumber);
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > MAX_HORIZON) {
    return insufficient(asOf, `No forecast: the horizon must be a whole number of months from 1 to ${MAX_HORIZON}, and ${String(horizon)} was asked for.`);
  }
  if (typeof level !== 'number' || !(level > 0 && level < 1)) {
    return insufficient(asOf, `No forecast: the level of the range must be a number between 0 and 1 (0.8 is 8 times in 10), and ${String(level)} was asked for.`);
  }
  const [year, month, dayOfMonth] = civilFromDay(lastDayNumber);
  const inProgress = dayOfMonth < daysInMonth(year, month) - 2;
  const today = year * 12 + month - 1;                  // ordinal of the ledger's last month
  const firstAhead = today + 1;

  const months = outlineMonths(batch, lastDayNumber);
  const history = completeMonths(months);                // never holds a month in progress: its rows stop early
  const count = history.length, last = count - 1;
  if (count < MIN_MONTHS) {
    return insufficient(asOf, `A forecast needs ${MIN_MONTHS} complete months of history, three to learn from and `
      + `one to check itself against. This ledger has ${count}.`, count);
  }
  // How many months after the newest complete month the first forecast month is: 1 when the
  // ledger ends with a complete month, 2 when a month is in progress, more when months are missing.
  const newest = history[last];
  const firstLead = firstAhead - newest.ordinal;
  const lag = firstLead - (inProgress ? 2 : 1);
  if (lag > MAX_LAG) {
    return insufficient(asOf, `The last complete month is ${newest.key}, and the ${lag} months after it are `
      + 'missing or partial. A forecast from history that old would be a guess.', count);
  }

  // Only the months the replay can reach are read. A replayed forecast is made up to
  // REPLAY_MONTHS before the newest month; its range rests on the forecasts of the
  // REPLAY_MONTHS before that, each of which looks WINDOW months back for its medians and
  // BILL_LOOKBACK months back for its bills. Ten years of rows cost what six do.
  const oldestOrigin = history[Math.max(0, last - 2 * REPLAY_MONTHS)].ordinal;
  const readFrom = Math.min(oldestOrigin - BILL_LOOKBACK, history[Math.max(0, last - 2 * REPLAY_MONTHS - WINDOW + 1)].ordinal);
  const target = inProgress ? months[months.length - 1] : null;
  const charges = readMonths(batch, months.filter(entry => entry.ordinal >= readFrom));
  const { forecastAt, viewAt, cutStation, indexOf } = createForecaster(batch, history, charges, dayKnown);

  let recent = 0;
  for (const entry of history.slice(-WINDOW)) recent += entry.spend;
  if (!(recent > 0)) return insufficient(asOf, 'There is no spending in the recent months of this ledger.', count);
  if (!(viewAt(last).typical > 0)) {
    return insufficient(asOf, 'Most recent months of this ledger have no spending, so there is no typical month '
      + 'to project.', count);
  }

  const now = forecastAt(last, target, dayOfMonth, firstAhead, horizon, level);
  const published = entry => ({ point: units(entry.point), lo: units(entry.lo), hi: units(entry.hi) });
  const within = (actual, range) => actual >= range.lo && actual <= range.hi;

  // ---- replay: the forecast as it stood at the end of each earlier month ----
  const maxLead = firstLead + horizon - 1;
  const folds = [];
  for (let origin = Math.max(MIN_ORIGIN, last - REPLAY_MONTHS); origin < last; origin++) {
    if (!(viewAt(origin).typical > 0)) continue;         // the page showed no forecast then
    const then = forecastAt(origin, null, 0, history[origin].ordinal + 1, maxLead, level);
    for (const entry of then.months) {
      const j = indexOf.get(entry.ordinal);
      if (j === undefined) continue;
      const range = published(entry), actual = units(history[j].spend);
      folds.push({
        month: history[j].key, madeAfter: history[origin].key, lead: entry.lead, ...range,
        baseline: units(history[origin].spend), actual, inside: within(actual, range),
      });
    }
  }
  const monthsAhead = [];
  for (let lead = 1; lead <= maxLead; lead++) monthsAhead.push({ lead, ...score(folds.filter(fold => fold.lead === lead)) });

  // ---- the month in progress, and its replay: earlier months as they stood on the same day ----
  /** @type {import('./types.js').ForecastCurrentMonth | null} */
  let currentMonth = null;
  /** @type {import('./types.js').Backtest['currentMonth']} */
  let replayCurrent = null;
  if (target) {
    const cutFolds = [];
    for (let u = Math.max(MIN_ORIGIN + 1, count - REPLAY_MONTHS); u <= last; u++) {
      const station = cutStation(u, dayOfMonth);
      if (!station) continue;
      // a forecast made for a month in progress always has its `current`
      const then = /** @type {CurrentGuess} */ (forecastAt(u - 1, station.target, station.day, 0, 0, level).current);
      const range = published(then), actual = units(station.target.spend);
      cutFolds.push({
        month: station.target.key, day: station.day, spentSoFar: units(then.spentSoFar), ...range,
        actual, inside: within(actual, range),
      });
    }
    const current = /** @type {CurrentGuess} */ (now.current);
    currentMonth = {
      month: target.key, spentSoFar: units(current.spentSoFar), ...published(current),
      billsDue: units(current.billsDue), everydayRest: units(current.everydayRest),
    };
    replayCurrent = { day: dayOfMonth, ...score(cutFolds), folds: cutFolds };
  }

  const { view } = now;
  const named = bill => ({ merchant: batch.merchants[bill.code], cadence: CADENCE[bill.period], amount: units(bill.amount) });
  /** The latest charge of a bill, if it came after the newest complete month: known, and in no forecast yet. */
  const since = bill => {
    const list = charges.get(bill.code), k = list.month.length - 1;
    return list.month[k] > view.asOf ? { since: { month: monthKey(list.month[k]), amount: units(list.cents[k]) } } : {};
  };
  const byAmount = (a, b) => b.amount - a.amount || (a.merchant < b.merchant ? -1 : 1);
  return {
    status: 'ok',
    asOf,
    ...(dayKnown && { dayKnown: true }),
    level,
    horizon,
    currentMonth,
    months: now.months.map(entry => ({
      month: monthKey(entry.ordinal), ...published(entry), bills: units(entry.bills), everyday: units(entry.everyday),
    })),
    basis: {
      months: history.slice(view.first, last + 1).map(entry => entry.key),
      everyday: units(view.everyday),
      bills: view.bills.map(bill => ({
        ...named(bill), usualDay: bill.usualDay, lastCharged: monthKey(bill.lastMonth),
        due: now.months.filter(entry => dueIn(bill, entry.ordinal)).map(entry => monthKey(entry.ordinal)),
        state: now.current?.states.get(bill.code) ?? null, ...since(bill),
      })).sort(byAmount),
      stopped: view.stopped.map(bill => ({ ...named(bill), lastCharged: monthKey(bill.lastMonth), ...since(bill) })).sort(byAmount),
      currentMonth: target ? { day: dayOfMonth } : null,
    },
    backtest: {
      completeMonths: count, requiredMonths: MIN_MONTHS, firstLead, monthsAhead, folds, currentMonth: replayCurrent,
      verdict: target ? verdictOf('currentMonth', replayCurrent, level) : verdictOf('months', monthsAhead[firstLead - 1], level),
    },
  };
}
