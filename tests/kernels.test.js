// Oracle tests for the batch and the kernels: the v1 row-object functions in
// src/categorize.js and src/analyze.js are the specification, and every kernel must give
// the same answer over the same rows, to the cent and in the same order.
import { test, eq, ok, close, throws } from './harness.js';
import { categorizeAll, merchantKey, CATEGORY_NAMES } from '../src/categorize.js';
import { summarize, monthlyByCategory, byCategory, topMerchants, dailySpend } from '../src/analyze.js';
import { buildBatch, toRows, applyOverride, applyOverrides, cleanOverrides, columnBytes } from '../src/engine/batch.js';
import { isoDay, dayOfIso } from '../src/engine/calendar.js';
import {
  kSummarize, kMonthlyByCategory, kByCategory, kTopMerchants, kDailySpend, kUsedCategories,
  buildFooters, queryRows, lowerBound, v1ObjectOrder,
} from '../src/engine/kernels.js';
import { ledgerFromRows, sampleLedger, scaledLedger, OVERRIDE_SETS } from './fixtures.js';

const SEEDS = Array.from({ length: 32 }, (_, i) => i + 1);

/** Deep copy with every number turned into integer cents, so floats compare exactly. */
const inCents = v =>
  typeof v === 'number' ? Math.round(v * 100)
    : Array.isArray(v) ? v.map(inCents)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inCents(x)]))
        : v;
/** Equal to the cent, including key order and array order (JSON keeps both). */
const sameToTheCent = (actual, expected, msg) => eq(inCents(actual), inCents(expected), msg);

/** summarize(): money equal to the cent; the two ratios (not money) equal to float noise. */
function sameSummary(got, want, label) {
  const money = s => ({ ...s, savingsRate: 0, avgMonthlySpend: 0 });
  sameToTheCent(money(got), money(want), label);
  close(got.savingsRate, want.savingsRate, 1e-9);
  close(got.avgMonthlySpend, want.avgMonthlySpend, 1e-6);
}

/** The v1 view of a batch: bare rows, categorised by v1 code with the same overrides. */
const bare = batch => toRows(batch).map(({ date, description, amount }) => ({ date, description, amount }));
const v1Rows = (batch, overrides) => categorizeAll(bare(batch), overrides);

/** Run fn(batch, v1 rows, label) for every seed × override set. */
function forEveryCase(fn) {
  for (const seed of SEEDS) {
    const ledger = sampleLedger({ seed });
    OVERRIDE_SETS.forEach((overrides, k) => {
      const batch = buildBatch(ledger, overrides);
      fn(batch, v1Rows(batch, overrides), `seed ${seed}, overrides #${k}:`);
    });
  }
}

// ---- batch ----

test('fixture ledger is in canonical order and round-trips through toRows', () => {
  const ledger = sampleLedger({ seed: 7 });
  const rows = toRows(buildBatch(ledger));
  eq(rows.length, ledger.n);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    ok(a.date < b.date || (a.date === b.date && (a.description < b.description || (a.description === b.description && a.amount <= b.amount))), `row ${i} out of order`);
  }
  eq(Object.keys(rows[0]), ['date', 'description', 'amount', 'merchant', 'category', 'id', 'file', 'line']);
  eq([rows[0].id, rows[0].file, rows.at(-1).id], [0, 'sample-7.csv', ledger.n - 1]);
  eq(toRows(buildBatch(ledger), [5, 2]).map(r => r.id), [5, 2]);
});

test('isoDay and dayOfIso invert each other across leap years and centuries', () => {
  for (const date of ['1970-01-01', '1999-12-31', '2000-02-29', '2024-02-29', '2026-03-01', '2100-03-01', '1900-02-28']) {
    eq(isoDay(dayOfIso(date)), date);
  }
  eq(dayOfIso('1970-01-02'), 1);
  ok(Number.isNaN(dayOfIso('2026-3-1')) && Number.isNaN(dayOfIso(undefined)));
});

test('categorisation equals categorize() and merchantKey() row for row (32 seeds × 4 override sets)', () => {
  let checked = 0;
  forEveryCase((batch, expected, label) => {
    const rows = toRows(batch);
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].category !== expected[i].category || rows[i].merchant !== expected[i].merchant) {
        throw new Error(`${label} row ${i} "${rows[i].description}" got ${rows[i].merchant}/${rows[i].category}, v1 says ${expected[i].merchant}/${expected[i].category}`);
      }
      checked++;
    }
  });
  ok(checked > 40_000, `only ${checked} rows checked`);
});

test('categorisation runs once per distinct description and codes agree with the row columns', () => {
  const ledger = scaledLedger({ rows: 5000, seed: 3 });
  const batch = buildBatch(ledger);
  eq([batch.merchantOfDesc.length, batch.catPosOfDesc.length, batch.catNegOfDesc.length], [ledger.dict.length, ledger.dict.length, ledger.dict.length]);
  ok(batch.merchants.length < ledger.dict.length / 10, 'branch suffixes should collapse into few merchants');
  eq(batch.merchants.length, new Set(ledger.dict.map(merchantKey)).size);
  for (let i = 0; i < batch.n; i++) {
    const d = batch.desc[i];
    ok(batch.merchant[i] === batch.merchantOfDesc[d], `merchant code of row ${i}`);
    ok(batch.cat[i] === (batch.cents[i] < 0 ? batch.catNegOfDesc[d] : batch.catPosOfDesc[d]), `category code of row ${i}`);
  }
});

test('the sign rule: one description, two categories', () => {
  const rows = [
    { date: '2026-01-05', description: 'REFUND AMAZON EU SARL', amount: 45.99 },   // "refund" → Income when money comes in
    { date: '2026-01-06', description: 'REFUND AMAZON EU SARL', amount: -10 },     // Income is skipped for money out → Shopping
    { date: '2026-01-07', description: 'Unknown sender', amount: 50 },
    { date: '2026-01-07', description: 'Unknown sender', amount: -50 },
    { date: '2026-01-08', description: 'ZARA ESPANA', amount: 12 },                // a keyword still wins for money in
  ];
  const batch = buildBatch(ledgerFromRows(rows));
  eq(toRows(batch).map(r => r.category), ['Income', 'Shopping', 'Other', 'Income', 'Shopping']);
  eq(toRows(batch).map(r => r.category), categorizeAll(bare(batch)).map(r => r.category));
  eq(batch.dict.length, 3);
});

test('months and monthStart partition the day-sorted rows', () => {
  const batch = buildBatch(sampleLedger({ seed: 11 }));
  eq(batch.months, [...new Set(toRows(batch).map(r => r.date.slice(0, 7)))].sort());
  eq(batch.monthStart.length, batch.months.length + 1);
  eq([batch.monthStart[0], batch.monthStart.at(-1)], [0, batch.n]);
  const rows = toRows(batch);
  batch.months.forEach((month, m) => {
    for (let i = batch.monthStart[m]; i < batch.monthStart[m + 1]; i++) ok(rows[i].date.startsWith(month), `row ${i} is not in ${month}`);
  });
  // A gap in the data: months without rows are not listed.
  const gappy = buildBatch(ledgerFromRows([
    { date: '2025-12-31', description: 'A', amount: -1 },
    { date: '2026-03-01', description: 'B', amount: -2 },
  ]));
  eq([gappy.months, [...gappy.monthStart]], [['2025-12', '2026-03'], [0, 1, 2]]);
});

test('buildBatch refuses a ledger that is not sorted by day', () => {
  const ledger = sampleLedger({ seed: 2 });
  const day = ledger.day.slice();
  [day[0], day[ledger.n - 1]] = [day[ledger.n - 1], day[0]];
  throws(() => buildBatch({ ...ledger, day }), /sorted by day/);
});

test('an empty ledger gives an empty batch and v1-shaped empty results', () => {
  const batch = buildBatch(ledgerFromRows([]));
  eq([batch.n, batch.months, [...batch.monthStart], toRows(batch)], [0, [], [0], []]);
  eq(kSummarize(batch), summarize([]));
  eq(kMonthlyByCategory(batch), monthlyByCategory([]));
  eq([kByCategory(batch), kTopMerchants(batch), kDailySpend(batch), buildFooters(batch), kUsedCategories(batch)], [[], [], {}, [], []]);
  eq(queryRows(batch, {}), { total: 0, sum: 0, rowsScanned: 0, rows: [] });
});

// ---- overrides ----

test('applyOverride equals rebuilding the batch with that override, and lifting it restores the rules', () => {
  for (const seed of [1, 9, 23]) {
    const ledger = sampleLedger({ seed });
    const batch = buildBatch(ledger);
    const before = toRows(batch);
    const overrides = {};
    for (const [merchant, category] of [['mercadona madrid', 'Dining'], ['nomina acme consulting', 'Other'], ['netflix', 'Education'], ['mercadona madrid', 'Travel']]) {
      overrides[merchant] = category;
      ok(applyOverride(batch, merchant, category) === batch, 'returns the same batch');
      eq(toRows(batch), toRows(buildBatch(ledger, overrides)), `seed ${seed} after ${merchant} → ${category}`);
      eq(toRows(batch).map(r => r.category), v1Rows(batch, overrides).map(r => r.category));
    }
    for (const merchant of Object.keys(overrides)) applyOverride(batch, merchant, null);
    eq(toRows(batch), before, 'lifting every override restores the rule-based categories');
  }
});

test('applyOverride and applyOverrides never read a description string', () => {
  const ledger = sampleLedger({ seed: 5 });
  const batch = buildBatch(ledger);
  const realDict = batch.dict;
  // Any access to a description (and so any merchantKey() call) would throw here.
  batch.dict = new Proxy([], { get() { throw new Error('override touched the dictionary'); } });
  applyOverride(batch, 'glovo app order', 'Groceries');
  applyOverrides(batch, { 'glovo app order': 'Groceries', 'sushi ya': 'Health' });
  batch.dict = realDict;
  eq(toRows(batch), toRows(buildBatch(ledger, { 'glovo app order': 'Groceries', 'sushi ya': 'Health' })));
});

test('applyOverrides replaces the whole map; unknown merchants are a no-op; unknown categories throw', () => {
  const ledger = sampleLedger({ seed: 4 });
  const batch = buildBatch(ledger, OVERRIDE_SETS[1]);
  applyOverrides(batch, OVERRIDE_SETS[3]);
  eq(toRows(batch), toRows(buildBatch(ledger, OVERRIDE_SETS[3])));
  applyOverrides(batch, {});
  eq(toRows(batch), toRows(buildBatch(ledger)));
  applyOverride(batch, 'nobody by that name', 'Health');
  eq(toRows(batch), toRows(buildBatch(ledger)));
  throws(() => applyOverride(batch, 'netflix', 'Yachts'), /Unknown category "Yachts"/);
});

test('deliberate divergence from v1: only own override entries naming a real category count', () => {
  const rows = [{ date: '2026-02-01', description: 'Constructor', amount: -30 }, { date: '2026-02-02', description: 'NETFLIX.COM', amount: -9 }];
  const batch = buildBatch(ledgerFromRows(rows), { netflix: 'Yachts' });
  // v1: overrides['constructor'] is Object.prototype.constructor, so the "category" is a function,
  // and any string at all is accepted as a category name.
  eq(typeof categorizeAll(rows, {})[0].category, 'function');
  eq(categorizeAll(rows, { netflix: 'Yachts' })[1].category, 'Yachts');
  // engine: the keyword rules apply to both.
  eq(toRows(batch).map(r => r.category), ['Other', 'Subscriptions']);
  eq(cleanOverrides({ netflix: 'Yachts', glovo: 'Dining', sushi: 7 }), { glovo: 'Dining' });
});

// ---- kernels vs v1 ----

test('kSummarize equals summarize() (32 seeds × 4 override sets)', () => {
  forEveryCase((batch, rows, label) => {
    const got = kSummarize(batch), want = summarize(rows);
    eq(Object.keys(got), Object.keys(want), label);
    sameSummary(got, want, label);
  });
});

test('kMonthlyByCategory equals monthlyByCategory(), series order included', () => {
  forEveryCase((batch, rows, label) => sameToTheCent(kMonthlyByCategory(batch), monthlyByCategory(rows), label));
});

test('kByCategory equals byCategory(), ranking included', () => {
  forEveryCase((batch, rows, label) => sameToTheCent(kByCategory(batch), byCategory(rows), label));
});

test('kTopMerchants equals topMerchants() for the default n and for other n', () => {
  forEveryCase((batch, rows, label) => {
    sameToTheCent(kTopMerchants(batch), topMerchants(rows), label);
    for (const n of [1, 3, 20, 1000]) sameToTheCent(kTopMerchants(batch, n), topMerchants(rows, n), `${label} n=${n}`);
  });
});

test('kDailySpend equals dailySpend(), key order included', () => {
  forEveryCase((batch, rows, label) => sameToTheCent(kDailySpend(batch), dailySpend(rows), label));
});

test('kUsedCategories equals the v1 filter list', () => {
  forEveryCase((batch, rows, label) => {
    eq(kUsedCategories(batch), CATEGORY_NAMES.filter(c => rows.some(t => t.category === c)), label);
  });
});

test('kernels agree with v1 on a 20,000-row, high-cardinality ledger', () => {
  const batch = buildBatch(scaledLedger({ rows: 20_000, seed: 77 }), OVERRIDE_SETS[1]);
  const rows = v1Rows(batch, OVERRIDE_SETS[1]);
  sameSummary(kSummarize(batch), summarize(rows), '20k:');
  sameToTheCent(kMonthlyByCategory(batch), monthlyByCategory(rows));
  sameToTheCent(kByCategory(batch), byCategory(rows));
  sameToTheCent(kTopMerchants(batch, 15), topMerchants(rows, 15));
  sameToTheCent(kDailySpend(batch), dailySpend(rows));
});

test('merchant keys that look like array indices keep v1 object order on ties', () => {
  // merchantKey('2024') is '2024': v1's totals object lists such keys first, in numeric
  // order, and the stable sort keeps that order between equal totals.
  const rows = [
    { date: '2026-01-01', description: 'Zeta shop', amount: -5 },
    { date: '2026-01-02', description: '2024', amount: -5 },
    { date: '2026-01-03', description: 'Alpha shop', amount: -5 },
    { date: '2026-01-04', description: '77', amount: -5 },
    { date: '2026-01-05', description: '007', amount: -5 },      // leading zero: not an index, stays in insertion order
  ];
  const batch = buildBatch(ledgerFromRows(rows));
  eq(topMerchants(v1Rows(batch)).map(m => m.merchant), ['77', '2024', 'zeta shop', 'alpha shop', '007']);
  eq(kTopMerchants(batch), topMerchants(v1Rows(batch)));
  eq(v1ObjectOrder(['b', '10', 'a', '9', '4294967295', '01']), ['9', '10', 'b', 'a', '4294967295', '01']);
});

test('deliberate divergence from v1: a merchant called "constructor" is an ordinary merchant', () => {
  const rows = [
    { date: '2026-01-01', description: 'Constructor', amount: -40 },
    { date: '2026-01-02', description: 'CONSTRUCTOR', amount: -2.5 },
    { date: '2026-01-03', description: 'Kiosk', amount: -3 },
  ];
  const batch = buildBatch(ledgerFromRows(rows));
  // v1 keeps totals in a plain object, so totals.constructor is the Object function: the
  // merchant never gets an entry of its own and its total is lost.
  const v1 = topMerchants(v1Rows(batch));
  ok(typeof v1[0] === 'function' || !v1.some(m => m.merchant === 'constructor' && m.total === 42.5), 'v1 is expected to mishandle this key');
  eq(kTopMerchants(batch), [
    { merchant: 'constructor', category: 'Other', total: 42.5, count: 2 },
    { merchant: 'kiosk', category: 'Other', total: 3, count: 1 },
  ]);
  eq(queryRows(batch, { merchant: 'constructor' }).total, 2);
  eq(toRows(applyOverride(batch, 'constructor', 'Housing')).map(r => r.category), ['Housing', 'Housing', 'Other']);
});

test('integer-cent sums are exact where v1 float sums drift', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, description: 'Kiosk', amount: -0.1 }));
  const batch = buildBatch(ledgerFromRows(rows));
  ok(summarize(v1Rows(batch)).expenses !== 1, 'v1 is expected to drift here');
  eq(kSummarize(batch).expenses, 1);
  eq(kByCategory(batch), [['Other', 1]]);
});

// ---- footers ----

test('footer == scan(partition) for every month (32 seeds)', () => {
  for (const seed of SEEDS) {
    const batch = buildBatch(sampleLedger({ seed }));
    const rows = toRows(batch);
    const footers = buildFooters(batch);
    eq(footers.map(f => f.month), batch.months);
    for (const f of footers) {
      const part = rows.filter(r => r.date.slice(0, 7) === f.month);
      const charges = part.filter(r => r.amount < 0).map(r => Math.round(-r.amount * 100));
      const daily = Array(31).fill(0);
      for (const r of part) if (r.amount < 0) daily[+r.date.slice(8, 10) - 1] += Math.round(-r.amount * 100);
      eq(f.rows, part.length, `seed ${seed} ${f.month} rows`);
      const scan = {
        month: f.month,
        rows: 0,
        from: part[0].date,
        to: part.at(-1).date,
        spend: charges.reduce((a, c) => a + c, 0),
        income: part.filter(r => r.amount > 0).reduce((a, r) => a + Math.round(r.amount * 100), 0),
        daily,
        minCharge: charges.length ? Math.min(...charges) : 0,
        maxCharge: charges.length ? Math.max(...charges) : 0,
      };
      eq(inCents({ ...f, rows: 0 }), scan, `seed ${seed} ${f.month}:`);
    }
  }
});

test('footers add up to the summary and the daily profile adds up to the month', () => {
  const batch = buildBatch(sampleLedger({ seed: 42 }));
  const footers = buildFooters(batch), s = kSummarize(batch);
  const sum = xs => xs.reduce((a, x) => a + Math.round(x * 100), 0);
  eq(sum(footers.map(f => f.spend)), Math.round(s.expenses * 100));
  eq(sum(footers.map(f => f.income)), Math.round(s.income * 100));
  eq(footers.reduce((a, f) => a + f.rows, 0), s.count);
  for (const f of footers) { eq(f.daily.length, 31); eq(sum(f.daily), Math.round(f.spend * 100)); }
  // A month with income only has no charges: min and max are 0, not Infinity.
  const quiet = buildFooters(buildBatch(ledgerFromRows([{ date: '2026-05-28', description: 'Payroll', amount: 1000 }])));
  eq([quiet[0].minCharge, quiet[0].maxCharge, quiet[0].spend, quiet[0].income], [0, 0, 0, 1000]);
});

// ---- queryRows ----

/** The same query answered by filtering row objects. */
function filterRows(rows, q) {
  const needle = (q.search ?? '').trim().toLowerCase();
  return rows.filter(r =>
    (!q.category || r.category === q.category) &&
    (!q.merchant || r.merchant === q.merchant) &&
    (!q.month || r.date.slice(0, 7) === q.month) &&
    (!q.date || r.date === q.date) &&
    (!q.sign || (q.sign === 'out' ? r.amount < 0 : r.amount > 0)) &&
    (!needle || r.description.toLowerCase().includes(needle)) &&
    (!q.ids || q.ids.includes(r.id)));
}
function checkQuery(batch, rows, q, label = JSON.stringify(q)) {
  const want = filterRows(rows, q);
  const all = queryRows(batch, q, { limit: rows.length + 1, order: 'asc' });
  eq(all.total, want.length, `${label} total`);
  eq(Math.round(all.sum * 100), want.reduce((a, r) => a + Math.round(r.amount * 100), 0), `${label} sum`);
  eq(all.rows, want, `${label} rows`);
  ok(all.rowsScanned <= batch.n, `${label} rowsScanned`);
  return all;
}

test('queryRows equals a filter over toRows for every field on its own', () => {
  for (const seed of [1, 2, 3, 30]) {
    const batch = buildBatch(sampleLedger({ seed }), OVERRIDE_SETS[seed % OVERRIDE_SETS.length]);
    const rows = toRows(batch);
    checkQuery(batch, rows, {});
    for (const category of CATEGORY_NAMES) checkQuery(batch, rows, { category });
    for (const merchant of batch.merchants) checkQuery(batch, rows, { merchant });
    for (const month of batch.months) checkQuery(batch, rows, { month });
    for (const date of [rows[0].date, rows[100].date, rows.at(-1).date, '2026-02-30', '1999-01-01']) checkQuery(batch, rows, { date });
    for (const sign of ['out', 'in']) checkQuery(batch, rows, { sign });
    for (const search of ['madrid', 'GLOVO', '  netflix ', 'a', '.com', 'no such text']) checkQuery(batch, rows, { search });
    checkQuery(batch, rows, { ids: [3, 1, 4, 1, 5, 9, 2, 6] });
    checkQuery(batch, rows, { ids: [] });
  }
});

test('queryRows equals a filter over toRows for combinations of fields', () => {
  const batch = buildBatch(sampleLedger({ seed: 42 }));
  const rows = toRows(batch);
  const pick = (xs, k) => xs[k % xs.length];
  let nonEmpty = 0;
  for (let k = 0; k < 400; k++) {
    const sample = rows[(k * 37) % rows.length];        // build queries around a real row so many of them match
    const q = {};
    if (k & 1) q.category = k % 5 ? sample.category : pick(CATEGORY_NAMES, k);
    if (k & 2) q.merchant = k % 7 ? sample.merchant : pick(batch.merchants, k);
    if (k & 4) q.month = k % 3 ? sample.date.slice(0, 7) : pick(batch.months, k);
    if (k & 8) q.date = sample.date;
    if (k & 16) q.sign = k % 4 ? 'out' : 'in';
    if (k & 32) q.search = sample.description.slice(1, 5);
    if (k & 64) q.ids = rows.filter((_, i) => i % 3 === k % 3).map(r => r.id);
    if (checkQuery(batch, rows, q).total) nonEmpty++;
  }
  ok(nonEmpty > 150, `only ${nonEmpty} of the combined queries matched anything`);
});

test('rowsScanned is honest: a month reads its partition, a date reads its run, a missing value reads nothing', () => {
  const batch = buildBatch(sampleLedger({ seed: 42 }));
  const rows = toRows(batch);
  eq(queryRows(batch, {}).rowsScanned, batch.n);
  batch.months.forEach((month, m) => {
    const inMonth = rows.filter(r => r.date.slice(0, 7) === month).length;
    eq(queryRows(batch, { month }).rowsScanned, inMonth, month);
    eq(queryRows(batch, { month, category: 'Dining', sign: 'out' }).rowsScanned, batch.monthStart[m + 1] - batch.monthStart[m], month);
  });
  const date = rows[200].date;
  eq(queryRows(batch, { date }).rowsScanned, rows.filter(r => r.date === date).length);
  eq(queryRows(batch, { date, month: date.slice(0, 7) }).rowsScanned, rows.filter(r => r.date === date).length);
  eq(queryRows(batch, { date, month: '2025-10' }).rowsScanned, 0);
  // Resolved in a dictionary before any row is read.
  for (const q of [{ month: '1999-01' }, { search: 'zzzz' }, { merchant: 'nobody' }, { category: 'Yachts' }, { date: 'yesterday' }]) {
    eq(queryRows(batch, q), { total: 0, sum: 0, rowsScanned: 0, rows: [] }, JSON.stringify(q));
  }
  eq(queryRows(batch, { ids: [7, 8, 9, 7, -1, 1e9, 2.5] }).rowsScanned, 3);
  eq(queryRows(batch, { search: 'netflix' }).rowsScanned, batch.n);   // dictionary narrows the codes, rows are still scanned
  throws(() => queryRows(batch, { sign: 'sideways' }), /sign must be/);
});

test('queryRows pages newest-first by default and oldest-first on request', () => {
  const batch = buildBatch(sampleLedger({ seed: 42 }));
  const rows = toRows(batch);
  const dining = rows.filter(r => r.category === 'Dining');
  const first = queryRows(batch, { category: 'Dining' });
  eq([first.total, first.rows.length], [dining.length, 50]);
  eq(first.rows, dining.slice().reverse().slice(0, 50));
  eq(queryRows(batch, { category: 'Dining' }, { offset: 50, limit: 7 }).rows, dining.slice().reverse().slice(50, 57));
  eq(queryRows(batch, { category: 'Dining' }, { offset: 10, limit: 5, order: 'asc' }).rows, dining.slice(10, 15));
  eq(queryRows(batch, { category: 'Dining' }, { offset: dining.length, limit: 5 }).rows, []);
  // Paging through everything returns every row exactly once, and the total never changes.
  const seen = [];
  for (let offset = 0; offset < batch.n; offset += 64) seen.push(...queryRows(batch, {}, { offset, limit: 64, order: 'asc' }).rows.map(r => r.id));
  eq(seen, rows.map(r => r.id));
  eq(queryRows(batch, {}, { limit: 5000, order: 'asc' }).rows.length, batch.n);
});

test('lowerBound finds the first row of a day and columnBytes counts the typed arrays', () => {
  const batch = buildBatch(sampleLedger({ seed: 8 }));
  for (const target of [batch.day[0] - 1, batch.day[0], batch.day[50], batch.day[batch.n - 1], batch.day[batch.n - 1] + 1]) {
    const i = lowerBound(batch.day, batch.n, target);
    ok((i === batch.n || batch.day[i] >= target) && (i === 0 || batch.day[i - 1] < target), `lowerBound(${target}) = ${i}`);
  }
  const n = batch.n, nd = batch.dict.length;
  // day 4 + cents 8 + desc 4 + src 2 + line 4 + cat 1 + merchant 4 per row; 4 + 6×1 per description; 4 per month offset
  eq(columnBytes(batch), n * 29 + nd * 10 + (batch.months.length + 1) * 4);
});

// ---- found by review ----
test('queryRows: the empty-description merchant is a real merchant, not "no filter"', () => {
  const batch = buildBatch(ledgerFromRows([
    { date: '2026-01-01', description: '', amount: -50 }, { date: '2026-01-02', description: '', amount: -60 },
    { date: '2026-01-03', description: 'MERCADONA', amount: -10 }, { date: '2026-01-04', description: 'SALARY', amount: 1000 },
  ]));
  const top = kTopMerchants(batch)[0];
  eq([top.merchant, top.total, top.count], ['', 110, 2]);
  const r = queryRows(batch, { merchant: '', sign: 'out' });
  eq([r.total, r.sum], [2, -110], 'the trace of that merchant must reproduce its total;');
  eq(queryRows(batch, { merchant: null }).total, 4);
  eq(queryRows(batch, {}).total, 4);
});

test('queryRows: a missing or junk page uses the defaults, and empty results are never shared', () => {
  const batch = buildBatch(sampleLedger({ seed: 3 }));
  const all = queryRows(batch, {});
  for (const page of [null, undefined, {}, { offset: NaN, limit: null }, { order: 'sideways' }]) {
    const r = queryRows(batch, {}, page);
    eq([r.total, r.rows.length, r.rows[0].id], [all.total, 50, all.rows[0].id], `page ${JSON.stringify(page)};`);
  }
  const a = queryRows(batch, { month: '1999-01' });
  a.rows.push('x');
  eq(queryRows(batch, { month: '1999-01' }).rows, [], 'one empty result leaked into the next;');
});

test('divergence: a description with a huge run of digits is categorised in linear time (v1\'s merchantKey is quadratic there)', () => {
  const hostile = `REF ${'7'.repeat(200_000)} NETFLIX`;
  const t0 = Date.now();
  const batch = buildBatch(ledgerFromRows([{ date: '2026-01-01', description: hostile, amount: -5 }, { date: '2026-01-02', description: 'LIDL MADRID', amount: -9 }]));
  ok(Date.now() - t0 < 1500, `buildBatch took ${Date.now() - t0} ms`);
  eq(batch.merchants.length, 2);
  // ordinary long descriptions are unaffected: only the first three words ever make the key
  const long = `MERCADONA MADRID CENTRO ${'x '.repeat(400)}`;
  eq(buildBatch(ledgerFromRows([{ date: '2026-01-01', description: long, amount: -5 }])).merchants[0], merchantKey(long));
});
