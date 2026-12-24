// The forecast against a second implementation. tests/fixtures/forecast-oracle.json holds
// seeded ledgers and, for each, the whole result of forecastSpend as a Python program computes
// it (tokyo-comps, lab/spendscape_ref/forecast.py, written from docs/DESIGN.md section 11 and
// the code). The engine here has to give the same result, field for field: money to the cent,
// every replayed fold, every bill and its state, every refusal and its words.
//
// The two were written apart and take different roads on purpose. The reference reads every
// month and examines every merchant; the engine reads only what its replay can reach and
// pre-filters the merchants that could be a bill. Agreement is the evidence that those
// shortcuts change nothing.
//
// What this test does not see: batchOf() below rebuilds the months and their row ranges itself,
// so a change to buildBatch's month partition is not caught here (tests/engine.test.js has
// that). The last three cases are what the Upstream card hands over: one company's rows, with
// every other row left in the calendar at amount zero.
//
// The fixture is generated, never edited: `python -m lab.spendscape_ref.oracle --write …` in
// tokyo-comps. Its SHA-256 is pinned here and there (tests/test_lab_spendscape_ref.py), so the
// two repositories cannot drift apart unnoticed.
import { test, eq, ok } from './harness.js';
import { civilFromDay, daysFromCivil, isoMonth } from '../src/engine/calendar.js';
import { forecastSpend } from '../src/engine/forecast.js';

export const ORACLE_SHA256 = '4a8594dd236c877f61e8c267d13d9720dc286752dbe5c99c32d2a85b8e87ff15';

const url = new URL('./fixtures/forecast-oracle.json', import.meta.url);

/** The fixture's bytes: from disk under Node, over HTTP from the same origin in a browser. */
async function readFixture() {
  if (url.protocol === 'file:') {
    const { readFile } = await import('node:fs/promises');
    return new Uint8Array(await readFile(url));
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`could not load ${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * The part of a batch the forecast reads (see buildBatch in batch.js), from a ledger of the
 * fixture: its rows up to day `upTo` (null: all), without the rows whose index is in `drop`.
 */
function batchOf(ledger, upTo, drop) {
  const gone = new Set(drop), keep = [];
  ledger.day.forEach((d, i) => { if ((upTo === null || d <= upTo) && !gone.has(i)) keep.push(i); });
  const day = keep.map(i => ledger.day[i]), cents = keep.map(i => ledger.cents[i]), merchant = keep.map(i => ledger.merchant[i]);
  const { merchants } = ledger;
  const months = [], starts = [];
  let nextMonthDay = -Infinity;
  day.forEach((d, i) => {
    if (d < nextMonthDay) return;
    const [year, month] = civilFromDay(d);
    months.push(isoMonth(d));
    starts.push(i);
    nextMonthDay = month === 12 ? daysFromCivil(year + 1, 1, 1) : daysFromCivil(year, month + 1, 1);
  });
  starts.push(day.length);
  return /** @type {import('../src/engine/types.js').Batch} */ (/** @type {unknown} */ ({
    n: day.length, day: Int32Array.from(day), cents: Float64Array.from(cents), merchant: Uint32Array.from(merchant),
    merchants, months, monthStart: Uint32Array.from(starts),
  }));
}

/** Where two JSON values first differ, as a path and the two values; '' when they are equal. */
function firstDifference(actual, expected, path = '') {
  if (actual === expected) return '';
  if (typeof actual !== 'object' || typeof expected !== 'object' || actual === null || expected === null) {
    return `${path || '(root)'}: the engine gives ${JSON.stringify(actual)}, the reference ${JSON.stringify(expected)}`;
  }
  const keys = new Set([...Object.keys(actual), ...Object.keys(expected)]);
  for (const key of keys) {
    const found = firstDifference(actual[key], expected[key], Array.isArray(actual) ? `${path}[${key}]` : `${path}.${key}`);
    if (found) return found;
  }
  return '';
}

const bytes = await readFixture();
const oracle = JSON.parse(new TextDecoder().decode(bytes));

test('forecast oracle: the fixture is the one the reference wrote', async () => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  eq([...digest].map(byte => byte.toString(16).padStart(2, '0')).join(''), ORACLE_SHA256,
    'tests/fixtures/forecast-oracle.json was changed, or regenerated without updating the pin:');
  eq(oracle.format, 'spendscape-forecast-oracle@1');
  ok(oracle.cases.length >= 30, 'the oracle lost cases');
});

for (const { name, why, ledger, upTo, drop, calls } of oracle.cases) {
  test(`forecast oracle: ${name} (${why})`, () => {
    const batch = batchOf(oracle.ledgers[ledger], upTo, drop);
    for (const { opts, expected } of calls) {
      const actual = JSON.parse(JSON.stringify(forecastSpend(batch, opts)));
      const difference = firstDifference(actual, expected);
      ok(!difference, `with ${JSON.stringify(opts)}, ${difference}`);
    }
  });
}

test('forecast oracle: the cases reach every kind of result', () => {
  const seen = new Set();
  for (const { calls } of oracle.cases) {
    for (const { expected } of calls) {
      seen.add(expected.status);
      if (expected.status !== 'ok') continue;
      seen.add(expected.currentMonth ? 'month in progress' : 'complete');
      for (const bill of expected.basis.bills) { seen.add(bill.cadence); seen.add(`state ${bill.state}`); if (bill.since) seen.add('since'); }
      if (expected.basis.stopped.length) seen.add('stopped');
      seen.add(`holds ${expected.backtest.verdict.holds}`);
      for (const fold of expected.backtest.folds) seen.add(fold.inside ? 'inside' : 'outside');
    }
  }
  for (const kind of ['ok', 'insufficient', 'month in progress', 'complete', 'monthly', 'quarterly', 'yearly',
    'state arrived', 'state due', 'state missed', 'state null', 'since', 'stopped', 'holds true', 'holds null', 'inside', 'outside']) {
    ok(seen.has(kind), `no case of the oracle shows "${kind}"`);
  }
});
