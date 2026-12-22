// Forecast: where this month's spending will end and what the next months will cost, each as
// a range, with a replay of the same method over the ledger's own past as the evidence.
//
// The method, in two sentences. A month's spending is split into regular charges (a merchant
// that charged once in each of the last three complete months, for about the same amount)
// and everything else; regular charges are carried forward at their latest amount and
// everything else at its median over the last six complete months. The range is how far that
// same recipe missed when it was replayed on this ledger's earlier months.
//
//   next months     point = regular charges + median(rest of each of the last 6 months)
//   current month   point = spent so far + regular charges still due
//                         + median(rest of each month after the same day, without them)
//   range           point × exp(∓ t × s), with s measured separately below and above the
//                   point from the replay's errors log(actual / predicted), because a month
//                   overshoots (a laptop, a holiday) further than it undershoots
//
// A short history has few errors to measure, so s starts from a prior, PRIOR_SCALE, that
// counts as PRIOR_WEIGHT imaginary errors and is outvoted as real ones arrive; the Student-t
// multiplier widens the range for the same reason. For the month in progress the prior is
// scaled by the square root of the share of the month still open: the part that is already
// spent is known exactly.
//
// The replay (backtest) is honest in the plain sense: the forecast for a past month is
// computed only from the months before it, its range only from the errors made before it,
// and what is reported is what the page would have shown at the time.
//
// "Today" is the ledger's last day; nothing here reads a clock or a random number, and
// nothing touches the DOM. Money comes in as integer cents and goes out in currency units.
// Why this and not something cleverer: docs/DESIGN.md, section 11.
import { civilFromDay, daysInMonth, isoDay } from './calendar.js';

/** The numbers the method is made of. Changing one changes the forecast; tests pin them. */
export const FORECAST = Object.freeze({
  WINDOW: 6,              // complete months the medians are taken over
  REGULAR_MONTHS: 3,      // a regular charge arrived exactly once in each of this many months…
  REGULAR_SPREAD: 1.25,   // …and its largest amount is at most this multiple of its smallest
  GRACE_DAYS: 3,          // a regular charge this many days late is no longer expected this month
  MIN_MONTHS: 4,          // complete months needed: three to learn from, one to check against
  MAX_LAG: 2,             // missing months tolerated between the last complete month and today
  REPLAY_MONTHS: 24,      // how far back the replay goes: older errors say little about now
  PRIOR_SCALE: 0.2,       // the error expected before any is measured: about ±20% a month
  PRIOR_WEIGHT: 3,        // how many measured errors the prior counts for
  MAX_HORIZON: 24,        // months ahead that can be asked for: the replay reaches no further back
});

const { WINDOW, REGULAR_MONTHS, REGULAR_SPREAD, GRACE_DAYS, MIN_MONTHS, MAX_LAG, REPLAY_MONTHS, PRIOR_SCALE, PRIOR_WEIGHT, MAX_HORIZON } = FORECAST;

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

// An error is log(actual / predicted). A month of no spending, or a prediction of nothing,
// would make it infinite; it is held to a factor of e³ ≈ 20 either way.
const MAX_ERROR = 3;
function logError(actual, predicted) {
  if (actual <= 0 && predicted <= 0) return 0;
  if (predicted <= 0) return MAX_ERROR;
  if (actual <= 0) return -MAX_ERROR;
  return Math.max(-MAX_ERROR, Math.min(MAX_ERROR, Math.log(actual / predicted)));
}

/**
 * The central `level` range around `point`, from the first `count` errors of `errors`.
 * The spread is measured on each side on its own: each side sees about half of the errors,
 * so its sum of squares is doubled. Returns [lo, hi] in the units of `point`.
 */
function rangeAround(point, errors, count, level, priorScale) {
  let below = PRIOR_WEIGHT * priorScale * priorScale, above = below;
  for (let k = 0; k < count; k++) {
    const e = errors[k];
    if (e < 0) below += 2 * e * e; else above += 2 * e * e;
  }
  const dof = PRIOR_WEIGHT + count;
  const t = tQuantile((1 + level) / 2, dof);
  return [point * Math.exp(-t * Math.sqrt(below / dof)), point * Math.exp(t * Math.sqrt(above / dof))];
}

// ---------- reading the batch ----------

const monthKey = ordinal => {
  const year = Math.floor(ordinal / 12), month = ordinal - year * 12 + 1;
  return `${String(year).padStart(4, '0')}-${month < 10 ? '0' : ''}${month}`;
};

/**
 * The ledger's months without reading their rows: where each starts and ends in the calendar
 * and in the columns. A month's sums are filled in later, by sumMonths(), if it is needed.
 */
function outlineMonths(batch) {
  const { day, monthStart } = batch;
  return batch.months.map((key, m) => {
    const start = monthStart[m], end = monthStart[m + 1];
    const [year, month, firstDay] = civilFromDay(day[start]);
    const dayZero = day[start] - firstDay;             // day number of the day before the 1st
    return {
      ordinal: year * 12 + month - 1, key, start, end, dayZero,
      firstDay, lastDay: day[end - 1] - dayZero, length: daysInMonth(year, month),
      spend: 0, after: 0, from: 0, to: 0,
    };
  });
}

/**
 * One pass over the rows of `months`: per month its spending and the spending after day
 * `cutDay`, and per (month, merchant) the same two sums, the number of charges and the day
 * of the last one. A month's entries are entries[month.from .. month.to). Sums are integer cents.
 */
function sumMonths(batch, months, cutDay) {
  const { day, cents, merchant } = batch;
  const merchantCount = batch.merchants.length;
  const total = new Float64Array(merchantCount), after = new Float64Array(merchantCount);
  const charges = new Uint32Array(merchantCount), lastDay = new Uint8Array(merchantCount);
  const entries = { merchant: [], total: [], after: [], charges: [], lastDay: [] };
  for (const month of months) {
    const touched = [];
    let spend = 0, spendAfter = 0;
    for (let i = month.start; i < month.end; i++) {
      const out = -cents[i];
      if (!(out > 0)) continue;
      const dayOfMonth = day[i] - month.dayZero, code = merchant[i];
      if (!charges[code]) touched.push(code);
      charges[code]++;
      total[code] += out;
      spend += out;
      if (dayOfMonth > cutDay) { after[code] += out; spendAfter += out; }
      if (dayOfMonth > lastDay[code]) lastDay[code] = dayOfMonth;
    }
    month.from = entries.merchant.length;
    for (const code of touched) {
      entries.merchant.push(code);
      entries.total.push(total[code]);
      entries.after.push(after[code]);
      entries.charges.push(charges[code]);
      entries.lastDay.push(lastDay[code]);
      total[code] = after[code] = charges[code] = lastDay[code] = 0;
    }
    month.to = entries.merchant.length;
    month.spend = spend;
    month.after = spendAfter;
  }
  return entries;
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

// ---------- the model ----------

/**
 * The two predictions, over `history` (complete months, oldest first). Both take `i`, the
 * index of the newest month they may look at, so the replay can ask "what would this have
 * said then" with the same code that makes today's forecast.
 */
function createModel(history, entries, merchantCount, cutDay) {
  // Scratch per merchant, valid for the set regularsAt() returned last.
  const streak = new Int32Array(merchantCount).fill(-1);
  const least = new Float64Array(merchantCount), most = new Float64Array(merchantCount);
  const latest = new Float64Array(merchantCount), usualDay = new Uint8Array(merchantCount);
  const isRegular = new Uint8Array(merchantCount);
  let calls = 0;

  /** Merchant codes that are regular charges as of history[i]. Fills `latest` and `usualDay`. */
  function regularsAt(i) {
    const first = i - REGULAR_MONTHS + 1;
    if (first < 0) return [];
    const base = ++calls * REGULAR_MONTHS;               // streak values of earlier calls never match
    for (let step = 0; step < REGULAR_MONTHS; step++) {
      const { from, to } = history[first + step];
      for (let e = from; e < to; e++) {
        const code = entries.merchant[e], amount = entries.total[e];
        if (entries.charges[e] !== 1) continue;
        if (step === 0) {
          least[code] = most[code] = amount;
          usualDay[code] = 0;
        } else if (streak[code] !== base + step - 1) continue;
        streak[code] = base + step;
        if (amount < least[code]) least[code] = amount;
        if (amount > most[code]) most[code] = amount;
        if (entries.lastDay[e] > usualDay[code]) usualDay[code] = entries.lastDay[e];
        latest[code] = amount;
      }
    }
    const regular = [];
    const { from, to } = history[i];
    for (let e = from; e < to; e++) {
      const code = entries.merchant[e];
      if (streak[code] === base + REGULAR_MONTHS - 1 && most[code] <= REGULAR_SPREAD * least[code]) regular.push(code);
    }
    return regular;
  }

  /** Median, over the window that ends at history[i], of what a month holds besides `regular`. */
  function medianRest(i, regular, column, monthTotal) {
    for (const code of regular) isRegular[code] = 1;
    const rest = [];
    for (let j = Math.max(0, i - WINDOW + 1); j <= i; j++) {
      const month = history[j];
      let value = monthTotal(month);
      for (let e = month.from; e < month.to; e++) if (isRegular[entries.merchant[e]]) value -= column[e];
      rest.push(value);
    }
    for (const code of regular) isRegular[code] = 0;
    return Math.round(median(rest));                     // whole cents, so the parts add up to the point
  }

  /** A whole month after history[i]: { point, regular (codes), regularTotal, everyday }, in cents. */
  function wholeMonth(i) {
    const regular = regularsAt(i);
    let regularTotal = 0;
    for (const code of regular) regularTotal += latest[code];
    const everyday = medianRest(i, regular, entries.total, month => month.spend);
    return { point: regularTotal + everyday, regular, regularTotal, everyday };
  }

  /**
   * The full total of `target`, a month known up to `cutDay`, from the history up to
   * history[i]. A regular charge counts as still due when it has not arrived by `cutDay`
   * and is not more than GRACE_DAYS later than it has been in the last three months.
   */
  function monthInProgress(i, target) {
    const regular = regularsAt(i);
    const everydayRest = medianRest(i, regular, entries.after, month => month.after);
    for (const code of regular) isRegular[code] = 1;
    for (let e = target.from; e < target.to; e++) {          // 2 = already charged this month
      const code = entries.merchant[e];
      if (isRegular[code] && entries.total[e] - entries.after[e] > 0) isRegular[code] = 2;
    }
    const charges = [];
    let due = 0;
    for (const code of regular) {
      const state = isRegular[code] === 2 ? 'arrived' : cutDay <= usualDay[code] + GRACE_DAYS ? 'due' : 'missed';
      if (state === 'due') due += latest[code];
      charges.push({ code, amount: latest[code], usualDay: usualDay[code], state });
      isRegular[code] = 0;
    }
    const spentSoFar = target.spend - target.after;
    return { point: spentSoFar + due + everydayRest, spentSoFar, due, everydayRest, charges };
  }

  return { wholeMonth, monthInProgress, latestOf: code => latest[code], usualDayOf: code => usualDay[code] };
}

// ---------- the forecast ----------

const units = cents => Math.round(cents) / 100;
const round4 = value => Math.round(value * 1e4) / 1e4;

/** { n, inside, medianError, baselineMedianError } of a list of replayed forecasts. */
function score(folds) {
  const errors = [], baseline = [];
  let inside = 0;
  for (const fold of folds) {
    if (fold.inside) inside++;
    if (!(fold.actual > 0)) continue;
    errors.push(Math.abs(fold.point - fold.actual) / fold.actual);
    if (fold.baseline !== undefined) baseline.push(Math.abs(fold.baseline - fold.actual) / fold.actual);
  }
  const summary = { n: folds.length, inside, medianError: errors.length ? round4(median(errors)) : null };
  if (baseline.length) summary.baselineMedianError = round4(median(baseline));
  return summary;
}

const insufficient = (asOf, reason, completeMonths = 0) => ({
  status: 'insufficient',
  reason,
  asOf,
  currentMonth: null,
  months: [],
  backtest: { completeMonths, requiredMonths: MIN_MONTHS, firstLead: null, monthsAhead: [], folds: [], currentMonth: null },
});

/**
 * @param batch  the engine's batch (buildBatch in batch.js)
 * @param opts   { horizon = 3, level = 0.8 }. horizon: a whole number of months from 1 to
 *               FORECAST.MAX_HORIZON; level: a number above 0 and below 1. A value that is
 *               neither is not replaced by a default: the forecast is refused (status
 *               'insufficient') and `reason` names the option, so that nobody is handed an 80%
 *               range who asked for another. An option left out or undefined is its default.
 * @returns {
 *   status: 'ok' | 'insufficient',
 *   reason?: string,                    plain words, when insufficient
 *   asOf: 'YYYY-MM-DD' | null,          the ledger's last day (null for an empty ledger)
 *   level, horizon,                     as used (when ok)
 *   currentMonth: null | { month, spentSoFar, point, lo, hi },
 *   months: [{ month, point, lo, hi }], `horizon` of them when ok, the first right after the
 *                                       current month (or after the last month when that is complete)
 *   basis: {                            what the points are made of (when ok); the page's trace reads it
 *     months: ['YYYY-MM'],              the complete months the medians were taken over
 *     regular: [{ merchant, amount, usualDay, state }],   state in the current month: 'arrived',
 *                                       'due' or 'missed'; null when there is no current month
 *     regularTotal, everyday,           months[k].point = regularTotal + everyday
 *     currentMonth: null | { day, regularDue, everydayRest },
 *                                       currentMonth.point = spentSoFar + regularDue + everydayRest
 *   },
 *   backtest: {
 *     completeMonths, requiredMonths,
 *     firstLead,                        how many months after the newest complete month months[0] is:
 *                                       1, or 2 when a month is in progress (its rows are not used for
 *                                       the months after it); months[k] is judged by lead firstLead + k
 *     monthsAhead: [{ lead, n, inside, medianError, baselineMedianError }],
 *                                       per months-ahead: forecasts replayed, how many actual totals
 *                                       fell inside their range, the median of |point − actual| / actual,
 *                                       and the same for "next month equals the last complete month"
 *     folds: [{ month, madeAfter, lead, point, lo, hi, baseline, actual, inside }],
 *     currentMonth: null | { day, n, inside, medianError,
 *                            folds: [{ month, spentSoFar, point, lo, hi, actual, inside }] },
 *                                       earlier months cut at the same day of the month
 *   }
 * }
 * Money is spending as positive currency units. lo ≤ point ≤ hi, lo ≥ 0, and for the current
 * month lo ≥ spentSoFar.
 */
export function forecastSpend(batch, opts) {
  const horizon = opts?.horizon ?? 3, level = opts?.level ?? 0.8;
  const n = batch?.n ?? 0;
  if (!n) return insufficient(null, 'There are no transactions to forecast from.');

  const lastDayNumber = batch.day[n - 1];
  const asOf = isoDay(lastDayNumber);
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > MAX_HORIZON) {
    return insufficient(asOf, `No forecast: the horizon must be a whole number of months from 1 to ${MAX_HORIZON}, and ${String(horizon)} was asked for.`);
  }
  if (typeof level !== 'number' || !(level > 0 && level < 1)) {
    return insufficient(asOf, `No forecast: the level of the range must be a number between 0 and 1 (0.8 is 8 times in 10), and ${String(level)} was asked for.`);
  }
  const [year, month, dayOfMonth] = civilFromDay(lastDayNumber);
  const inProgress = dayOfMonth < daysInMonth(year, month) - 2;
  const cutDay = inProgress ? dayOfMonth : 31;
  const today = year * 12 + month - 1;                  // ordinal of the ledger's last month
  const firstAhead = today + 1;

  const months = outlineMonths(batch);
  const complete = completeMonths(months);               // never holds a month in progress: its rows stop early
  const count = complete.length;
  if (count < MIN_MONTHS) {
    return insufficient(asOf, `A forecast needs ${MIN_MONTHS} complete months of history, three to learn from and `
      + `one to check itself against. This ledger has ${count}.`, count);
  }
  // How many months after the newest complete month the first forecast month is: 1 when the
  // ledger ends with a complete month, 2 when a month is in progress, more when months are missing.
  const newest = complete[count - 1];
  const firstLead = firstAhead - newest.ordinal;
  const lag = firstLead - (inProgress ? 2 : 1);
  if (lag > MAX_LAG) {
    return insufficient(asOf, `The last complete month is ${newest.key}, and the ${lag} months after it are `
      + 'missing or partial. A forecast from history that old would be a guess.', count);
  }

  // Only the months the replay can reach are read: its oldest forecast is made REPLAY_MONTHS
  // before the newest month and looks WINDOW months back. Ten years of rows cost what three do.
  const history = complete.slice(-(REPLAY_MONTHS + WINDOW));
  const last = history.length - 1;
  const target = inProgress ? months[months.length - 1] : null;
  const entries = sumMonths(batch, target ? [...history, target] : history, cutDay);
  const model = createModel(history, entries, batch.merchants.length, cutDay);
  const now = model.wholeMonth(last);
  // Read before the replay runs: the model's per-merchant scratch belongs to the last call.
  const regularNow = now.regular.map(code => ({
    code, merchant: batch.merchants[code], amount: units(model.latestOf(code)), usualDay: model.usualDayOf(code), state: null,
  }));
  let recent = 0;
  for (const month of history.slice(-WINDOW)) recent += month.spend;
  if (!(recent > 0)) return insufficient(asOf, 'There is no spending in the recent months of this ledger.', count);
  if (!(now.point > 0)) {
    return insufficient(asOf, 'Most recent months of this ledger have no spending, so there is no typical month '
      + 'to project.', count);
  }

  // ---- replay: whole months ----
  const maxLead = firstLead + horizon - 1;
  const indexOf = new Map(history.map((entry, j) => [entry.ordinal, j]));
  // Per lead: the errors made so far and the index of the month each was measured on, both in
  // the order the months happened.
  const errors = Array.from({ length: maxLead + 1 }, () => []);
  const measuredOn = Array.from({ length: maxLead + 1 }, () => []);
  const folds = [];
  for (let origin = Math.max(REGULAR_MONTHS - 1, last - REPLAY_MONTHS); origin < last; origin++) {
    const point = model.wholeMonth(origin).point;
    for (let lead = 1; lead <= maxLead; lead++) {
      const j = indexOf.get(history[origin].ordinal + lead);
      if (j === undefined) continue;
      const actual = history[j].spend;
      // Only errors that were known when this forecast was made: a two-months-ahead error is
      // measured a month after the next forecast goes out, so it may not shape that one's range.
      let known = 0;
      while (known < errors[lead].length && measuredOn[lead][known] <= origin) known++;
      const [lo, hi] = rangeAround(point, errors[lead], known, level, PRIOR_SCALE);
      folds.push({
        month: history[j].key, madeAfter: history[origin].key, lead,
        point: units(point), lo: units(lo), hi: units(hi), baseline: units(history[origin].spend),
        actual: units(actual), inside: actual >= lo && actual <= hi,
      });
      errors[lead].push(logError(actual, point));
      measuredOn[lead].push(j);
    }
  }

  const ahead = [];
  for (let k = 0; k < horizon; k++) {
    const lead = firstLead + k;
    const [lo, hi] = rangeAround(now.point, errors[lead], errors[lead].length, level, PRIOR_SCALE);
    ahead.push({ month: monthKey(firstAhead + k), point: units(now.point), lo: units(lo), hi: units(hi) });
  }

  // ---- the month in progress, and its replay: earlier months cut at the same day ----
  let currentMonth = null, basisCurrent = null, replayCurrent = null;
  if (target) {
    const cutErrors = [], cutFolds = [];
    const openShare = guess => (guess.point > 0 ? (guess.point - guess.spentSoFar) / guess.point : 0);
    const rangeOf = guess => {
      const [lo, hi] = rangeAround(guess.point, cutErrors, cutErrors.length, level, PRIOR_SCALE * Math.sqrt(openShare(guess)));
      return [Math.max(lo, guess.spentSoFar), hi];
    };
    for (let t = Math.max(REGULAR_MONTHS, history.length - REPLAY_MONTHS); t <= last; t++) {
      const guess = model.monthInProgress(t - 1, history[t]);
      const [lo, hi] = rangeOf(guess);
      const actual = history[t].spend;
      cutFolds.push({
        month: history[t].key, spentSoFar: units(guess.spentSoFar),
        point: units(guess.point), lo: units(lo), hi: units(hi), actual: units(actual), inside: actual >= lo && actual <= hi,
      });
      cutErrors.push(logError(actual, guess.point));
    }
    const guess = model.monthInProgress(last, target);
    const [lo, hi] = rangeOf(guess);
    currentMonth = {
      month: target.key, spentSoFar: units(guess.spentSoFar), point: units(guess.point), lo: units(lo), hi: units(hi),
    };
    const stateOf = new Map(guess.charges.map(charge => [charge.code, charge.state]));
    for (const charge of regularNow) charge.state = stateOf.get(charge.code);
    basisCurrent = { day: cutDay, regularDue: units(guess.due), everydayRest: units(guess.everydayRest) };
    replayCurrent = { day: cutDay, ...score(cutFolds), folds: cutFolds };
  }

  const monthsAhead = [];
  for (let lead = 1; lead <= maxLead; lead++) monthsAhead.push({ lead, ...score(folds.filter(fold => fold.lead === lead)) });

  return {
    status: 'ok',
    asOf,
    level,
    horizon,
    currentMonth,
    months: ahead,
    basis: {
      months: history.slice(-WINDOW).map(entry => entry.key),
      regular: regularNow.map(({ merchant, amount, usualDay, state }) => ({ merchant, amount, usualDay, state }))
        .sort((a, b) => b.amount - a.amount || (a.merchant < b.merchant ? -1 : 1)),
      regularTotal: units(now.regularTotal),
      everyday: units(now.everyday),
      currentMonth: basisCurrent,
    },
    backtest: { completeMonths: count, requiredMonths: MIN_MONTHS, firstLead, monthsAhead, folds, currentMonth: replayCurrent },
  };
}
