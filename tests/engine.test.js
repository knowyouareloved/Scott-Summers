// End-to-end tests for the engine: real CSV text in, state = { run, results } out, with
// the v1 row functions as the oracle for every result.
import { test, eq, ok, throws } from './harness.js';
import { loadTransactions } from '../src/csv.js';
import { categorizeAll, CATEGORY_NAMES } from '../src/categorize.js';
import {
  summarize, monthlyByCategory, byCategory, topMerchants, dailySpend,
  detectRecurring, detectAnomalies, buildInsights, setCurrency,
} from '../src/analyze.js';
import { generateSampleCSV } from '../src/sample.js';
import { generateDemoFiles, DEMO_EXPECTED } from '../src/demo.js';
import { createEngine } from '../src/engine/engine.js';

// ---- inputs ----

const HEADER = 'Date,Description,Amount';
const sample = (seed = 42) => generateSampleCSV({ seed });
/** Lines [from, to) of a CSV's data rows, under the same header: an overlapping "export". */
const slice = (csv, from, to) => [HEADER, ...csv.split('\n').slice(1).slice(from, to)].join('\n');
/** Three overlapping exports of one statement; together they cover every row. */
const threeFiles = (seed = 42) => {
  const csv = sample(seed);
  return [
    { name: 'jan.csv', text: slice(csv, 0, 200) },
    { name: 'feb.csv', text: slice(csv, 120, 300) },
    { name: 'mar.csv', text: slice(csv, 250, Infinity) },
  ];
};
const UNMAPPABLE = { name: 'notes.csv', text: 'foo,bar\n1,2' };
const DIRTY = {
  name: 'dirty.csv',
  text: [
    HEADER,
    '2026-01-05,"CAFE COMERCIAL",-4.50',
    'not a date,"SUSHI YA",-12.00',
    '2026-01-07,"GLOVO APP ORDER",pending',
    '2026-01-08,"DIA SUPERMERCADO",0.00',
    '2026-01-09,"MERCADONA MADRID",-31.20',
  ].join('\n'),
};

// ---- oracle ----

const inCents = v =>
  typeof v === 'number' ? Math.round(v * 100)
    : Array.isArray(v) ? v.map(inCents)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inCents(x)]))
        : v;
const pickKeys = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]));
const RECURRING_KEYS = ['merchant', 'category', 'cadence', 'amount', 'annualCost', 'occurrences', 'lastDate', 'nextDate', 'active', 'confidence', 'priceChange'];
const ANOMALY_KEYS = ['date', 'description', 'amount', 'merchant', 'category', 'score', 'typical', 'multiple'];

/** Every row the engine holds, in ledger order. */
const allRows = engine => engine.rows({}, { limit: 1e9, order: 'asc' }).rows;

/** results must equal the v1 functions run over the engine's own rows, re-categorised by v1. */
function checkAgainstV1(engine, results, overrides = {}, label = '') {
  const rows = allRows(engine);
  const txs = categorizeAll(rows.map(({ date, description, amount }) => ({ date, description, amount })), overrides);
  eq(rows.map(r => [r.merchant, r.category]), txs.map(t => [t.merchant, t.category]), `${label} categories`);

  const s = summarize(txs);
  const money = x => ({ ...x, savingsRate: 0, avgMonthlySpend: 0 });
  eq(Object.keys(results.summary), Object.keys(s), `${label} summary keys`);
  eq(inCents(money(results.summary)), inCents(money(s)), `${label} summary`);
  ok(Math.abs(results.summary.savingsRate - s.savingsRate) < 1e-9 && Math.abs(results.summary.avgMonthlySpend - s.avgMonthlySpend) < 1e-6, `${label} summary ratios`);

  const monthly = monthlyByCategory(txs), recurring = detectRecurring(txs), anomalies = detectAnomalies(txs);
  eq(inCents(results.monthly), inCents(monthly), `${label} monthly`);
  eq(inCents(results.byCategory), inCents(byCategory(txs)), `${label} byCategory`);
  eq(inCents(results.topMerchants), inCents(topMerchants(txs)), `${label} topMerchants`);
  eq(inCents(results.daily), inCents(dailySpend(txs)), `${label} daily`);
  eq(results.recurring.map(r => pickKeys(r, RECURRING_KEYS)), recurring, `${label} recurring`);
  eq(results.anomalies.map(a => pickKeys(a, ANOMALY_KEYS)), anomalies, `${label} anomalies`);
  eq(results.insights, buildInsights(txs, { recurring, anomalies, monthly }), `${label} insights`);
  eq(results.usedCategories, CATEGORY_NAMES.filter(c => txs.some(t => t.category === c)), `${label} usedCategories`);
  eq(results.footers.map(f => f.month), monthly.months, `${label} footer months`);
  eq(results.footers.reduce((a, f) => a + Math.round(f.spend * 100), 0), Math.round(s.expenses * 100), `${label} footer spend`);
  // Lineage on the detection results points back at real rows.
  for (const a of results.anomalies) eq(pickKeys(rows[a.id], ['date', 'description', 'amount']), pickKeys(a, ['date', 'description', 'amount']), `${label} anomaly id`);
  for (const r of results.recurring) {
    ok(Array.isArray(r.ids) && r.ids.length === r.occurrences, `${label} recurring ids of ${r.merchant}`);
    ok(r.ids.every(i => rows[i].merchant === r.merchant && rows[i].amount < 0), `${label} recurring ids of ${r.merchant} point at its charges`);
  }
}

const balanced = t => t.rowsRead === t.loaded + t.duplicates + t.quarantined;

// ---- ingest ----

test('one file: totals balance, run describes the ledger, results equal v1', () => {
  const engine = createEngine();
  const csv = sample();
  const v1 = loadTransactions(csv);
  const { run, results } = engine.ingest([{ name: 'statement.csv', text: csv }]);

  eq(run.totals, { rowsRead: v1.length, loaded: v1.length, duplicates: 0, quarantined: 0 });
  eq(run.files.length, 1);
  eq(pickKeys(run.files[0], ['file', 'name', 'size', 'rowsRead', 'loaded', 'duplicates', 'quarantined']),
    { file: 0, name: 'statement.csv', size: csv.length, rowsRead: v1.length, loaded: v1.length, duplicates: 0, quarantined: 0 });
  eq(pickKeys(run.ledger, ['rows', 'from', 'to', 'months']), { rows: v1.length, from: '2025-10-01', to: '2026-09-30', months: 12 });
  ok(/^[0-9a-f]+$/.test(run.ledger.checksum), `checksum "${run.ledger.checksum}"`);
  eq(run.ledger.distinctDescriptions, new Set(v1.map(t => t.description)).size);
  eq(run.ledger.distinctMerchants, new Set(categorizeAll(v1).map(t => t.merchant)).size);
  ok(run.ledger.columnBytes >= v1.length * 27, 'columnBytes covers the row columns');
  eq(run.quarantine, { total: 0, byReason: {}, sample: [] });
  checkAgainstV1(engine, results);

  // The ledger holds exactly v1's rows (as a multiset), so the headline numbers match the v1 page.
  const key = t => `${t.date}|${t.description}|${Math.round(t.amount * 100)}`;
  eq(allRows(engine).map(key).sort(), v1.map(key).sort());
  eq(Math.round(results.summary.expenses * 100), Math.round(summarize(categorizeAll(v1)).expenses * 100));
});

test('stages: four in order, row counts chain, timings are real numbers', () => {
  const engine = createEngine();
  const { run, results } = engine.ingest(threeFiles());
  eq(run.op, 'ingest');
  eq(run.stages.map(s => s.id), ['parse', 'dedupe', 'categorise', 'aggregate']);
  const [parse, dedupe, categorise, aggregate] = run.stages;
  eq(parse.rowsIn, run.totals.rowsRead);
  eq(parse.rowsOut, run.totals.rowsRead - run.totals.quarantined);
  eq(dedupe.rowsIn, parse.rowsOut);
  eq(dedupe.rowsOut, run.totals.loaded);
  eq([categorise.rowsIn, categorise.rowsOut, categorise.distinct], [run.ledger.rows, run.ledger.rows, run.ledger.distinctDescriptions]);
  eq([aggregate.rowsIn, aggregate.rowsOut], [run.ledger.rows, results.footers.length]);
  for (const s of run.stages) ok(Number.isFinite(s.ms) && s.ms >= 0 && !s.skipped, `${s.id} ms`);
  ok(run.totalMs >= Math.max(...run.stages.map(s => s.ms)), 'totalMs covers the slowest stage');

  // A second call describes only that call: 50 rows read, all of them already in the ledger.
  const again = engine.ingest([{ name: 'again.csv', text: slice(sample(), 100, 150) }]).run;
  eq([again.stages[0].rowsIn, again.stages[1].rowsIn, again.stages[1].rowsOut], [50, 50, 0]);
  eq(again.stages[2].rowsIn, again.ledger.rows);
});

test('three overlapping files: every row is accounted for once, results equal v1 (6 seeds)', () => {
  for (const seed of [1, 2, 3, 42, 77, 1234]) {
    const engine = createEngine();
    const csv = sample(seed);
    const rowsInFile = csv.split('\n').length - 1;
    const { run, results } = engine.ingest(threeFiles(seed));

    eq(run.files.map(f => f.name), ['jan.csv', 'feb.csv', 'mar.csv']);
    for (const f of run.files) ok(balanced(f), `receipt of ${f.name} balances`);
    ok(balanced(run.totals), 'totals balance');
    eq(run.totals, { rowsRead: 200 + 180 + (rowsInFile - 250), loaded: rowsInFile, duplicates: 80 + 50, quarantined: 0 }, `seed ${seed}`);
    eq(run.ledger.rows, rowsInFile);
    checkAgainstV1(engine, results, {}, `seed ${seed}`);

    // Same answer as loading the whole statement as one file.
    const whole = createEngine().ingest([{ name: 'all.csv', text: csv }]);
    eq(run.ledger.checksum, whole.run.ledger.checksum, `seed ${seed} checksum`);
    eq(inCents(results.summary), inCents(whole.results.summary));
    eq(results.insights, whole.results.insights);
  }
});

test('the dirty three-format demo: counters match the generator and results equal v1', () => {
  // Three exports of one account in three layouts (ISO/comma, dd/mm/yyyy + decimal comma,
  // debit/credit columns), overlapping, with seeded malformed rows.
  const engine = createEngine();
  const { run, results } = engine.ingest(generateDemoFiles());
  eq(run.totals, pickKeys(DEMO_EXPECTED, ['rowsRead', 'loaded', 'duplicates', 'quarantined']));
  ok(balanced(run.totals) && run.files.every(balanced), 'every receipt balances');
  eq(run.quarantine.total, DEMO_EXPECTED.quarantined);
  eq(Object.values(run.quarantine.byReason).reduce((a, c) => a + c, 0), DEMO_EXPECTED.quarantined);
  eq([run.ledger.rows, run.ledger.from, run.ledger.to], [DEMO_EXPECTED.loaded, DEMO_EXPECTED.from, DEMO_EXPECTED.to]);
  eq(new Set(run.files.map(f => f.format.layout)), new Set(['amount', 'debit-credit']));
  checkAgainstV1(engine, results, {}, 'demo');
  checkAgainstV1(engine, engine.setOverride('glovo app order', 'Groceries').results, { 'glovo app order': 'Groceries' }, 'demo + override');
});

test('import is idempotent and independent of file order', () => {
  const files = threeFiles(7);
  const a = createEngine(), b = createEngine();
  const first = a.ingest(files);
  const reversed = b.ingest([...files].reverse());
  eq(first.run.ledger.checksum, reversed.run.ledger.checksum);
  eq(inCents(first.results.summary), inCents(reversed.results.summary));
  eq(first.results.recurring.map(r => pickKeys(r, RECURRING_KEYS)), reversed.results.recurring.map(r => pickKeys(r, RECURRING_KEYS)));
  eq(first.results.insights, reversed.results.insights);

  // One call or three calls, then everything again: nothing new is loaded.
  const c = createEngine();
  for (const f of files) c.ingest([f]);
  const again = c.ingest(files);
  eq(again.run.ledger.checksum, first.run.ledger.checksum);
  eq(again.run.files.length, 6);
  eq(again.run.files.slice(3).map(f => f.loaded), [0, 0, 0]);
  eq(again.run.totals.loaded, first.run.totals.loaded);
  ok(balanced(again.run.totals), 'totals still balance');
  eq(inCents(again.results), inCents(first.results));
});

test('quarantine: refused rows are counted, explained and pageable', () => {
  const engine = createEngine();
  const { run, results } = engine.ingest([DIRTY, { name: 'clean.csv', text: slice(sample(), 0, 30) }]);
  eq(run.totals, { rowsRead: 35, loaded: 32, duplicates: 0, quarantined: 3 });
  eq(pickKeys(run.files[0], ['name', 'rowsRead', 'loaded', 'duplicates', 'quarantined']), { name: 'dirty.csv', rowsRead: 5, loaded: 2, duplicates: 0, quarantined: 3 });
  eq(run.stages[0].rowsIn - run.stages[0].rowsOut, 3);
  eq(run.quarantine.total, 3);
  eq(Object.values(run.quarantine.byReason).reduce((a, c) => a + c, 0), 3);
  eq(run.quarantine.sample.length, 3);
  for (const q of run.quarantine.sample) {
    eq(Object.keys(q).sort(), ['detail', 'file', 'fileName', 'line', 'raw', 'reason'], 'quarantine row shape');
    eq([q.file, q.fileName], [0, 'dirty.csv']);
    ok(typeof q.reason === 'string' && q.reason in run.quarantine.byReason, `reason "${q.reason}"`);
  }
  eq(run.quarantine.sample.map(q => q.line), [3, 4, 5]);
  ok(run.quarantine.sample[0].raw.includes('not a date'), 'raw text of the refused line is kept');

  eq(engine.quarantine(), { total: 3, rows: run.quarantine.sample });
  eq(engine.quarantine(1, 1), { total: 3, rows: [run.quarantine.sample[1]] });
  eq(engine.quarantine(3, 10).rows, []);
  // The two good rows of the dirty file are in the ledger, with their source line.
  eq(engine.rows({ search: 'mercadona madrid', date: '2026-01-09' }).rows.map(r => [r.file, r.line, r.amount]), [['dirty.csv', 6, -31.2]]);
  checkAgainstV1(engine, results);
});

test('the quarantine sample is capped at 100 rows; quarantine() pages through all of them', () => {
  const bad = Array.from({ length: 130 }, (_, i) => `never,"ROW ${i}",-1.00`);
  const engine = createEngine();
  const { run } = engine.ingest([{ name: 'bad.csv', text: [HEADER, '2026-01-05,"CAFE COMERCIAL",-4.50', ...bad].join('\n') }]);
  eq([run.totals.quarantined, run.quarantine.total, run.quarantine.sample.length], [130, 130, 100]);
  eq(engine.quarantine(100, 50).rows.length, 30);
  eq(engine.quarantine(0, 1000).rows.length, 130);
});

test('one unreadable file among good ones is reported on the receipt; the rest load', () => {
  const engine = createEngine();
  const [jan, feb, mar] = threeFiles();
  const { run, results } = engine.ingest([jan, UNMAPPABLE, feb, mar]);
  eq(run.files.map(f => f.name), ['jan.csv', 'notes.csv', 'feb.csv', 'mar.csv']);
  eq(run.files[1], { file: -1, name: 'notes.csv', size: UNMAPPABLE.text.length, rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0, format: null, error: run.files[1].error });
  ok(/date column/i.test(run.files[1].error), run.files[1].error);
  ok(run.files.filter(f => f !== run.files[1]).every(f => !('error' in f)), 'good files carry no error');
  ok(balanced(run.totals), 'totals balance');
  eq(run.ledger.checksum, createEngine().ingest(threeFiles()).run.ledger.checksum);
  eq(new Set(allRows(engine).map(r => r.file)), new Set(['jan.csv', 'feb.csv', 'mar.csv']));
  checkAgainstV1(engine, results);
});

test('when every file fails, ingest throws and the engine is unchanged', () => {
  const engine = createEngine();
  const before = engine.ingest(threeFiles());
  throws(() => engine.ingest([UNMAPPABLE]), /date column/i);
  throws(() => engine.ingest([UNMAPPABLE, { name: 'empty.csv', text: '' }]), /notes\.csv: .*date column[^]*empty\.csv: /i);
  throws(() => engine.ingest([{ name: 'binary.bin', text: 42 }]), /could not be read as text/);
  throws(() => engine.ingest([]), /Nothing to import/);
  throws(() => engine.ingest('statement.csv'), /Nothing to import/);
  const after = engine.state();
  eq(after.run, before.run);
  eq(after.results, before.results);
  eq(allRows(engine).length, before.run.ledger.rows);

  // Same on a fresh engine: still empty, still usable.
  const fresh = createEngine();
  throws(() => fresh.ingest([UNMAPPABLE]));
  eq(fresh.state().run.ledger.rows, 0);
  eq(fresh.ingest(threeFiles()).run.ledger.checksum, before.run.ledger.checksum);
});

// ---- overrides ----

test('setOverride: results equal v1 with the same override, and only two stages re-run', () => {
  const engine = createEngine();
  const base = engine.ingest(threeFiles());
  const overrides = {};
  for (const [merchant, category] of [['mercadona madrid', 'Dining'], ['nomina acme consulting', 'Other'], ['netflix', 'Education'], ['mercadona madrid', 'Travel']]) {
    overrides[merchant] = category;
    const { run, results } = engine.setOverride(merchant, category);
    checkAgainstV1(engine, results, overrides, `${merchant} → ${category}`);
    eq(run.op, 'setOverride');
    eq(run.stages.map(s => [s.id, !!s.skipped]), [['parse', true], ['dedupe', true], ['categorise', false], ['aggregate', false]]);
    eq(run.stages[2].distinct, new Set(allRows(engine).filter(r => r.merchant === merchant).map(r => r.description)).size);
    eq([run.totals, run.files, run.ledger], [base.run.totals, base.run.files, base.run.ledger], 'an override does not touch the ledger');
  }
  ok(engine.rows({ merchant: 'netflix' }).rows.every(r => r.category === 'Education'));

  // Lifting them one by one returns to the rule-based results.
  let last;
  for (const merchant of Object.keys(overrides)) last = engine.setOverride(merchant, null);
  eq(inCents(last.results), inCents(base.results));
  throws(() => engine.setOverride('netflix', 'Yachts'), /Unknown category "Yachts"/);
  throws(() => engine.setOverride(42, 'Dining'), /merchant must be a string/);
});

test('setOverrides replaces the map, survives later imports and reset, and ignores junk entries', () => {
  const engine = createEngine();
  const [jan, feb, mar] = threeFiles();
  const map = { 'glovo app order': 'Groceries', 'bizum from laura': 'Shopping', 'not in the data': 'Health' };
  engine.setOverrides(map);                                   // before any data: remembered
  let s = engine.ingest([jan]);
  checkAgainstV1(engine, s.results, map, 'before');
  s = engine.ingest([feb, mar]);
  checkAgainstV1(engine, s.results, map, 'after a second import');

  s = engine.setOverrides({ 'sushi ya': 'Health', netflix: 'Yachts', glovo: 7 });
  eq(s.run.op, 'setOverrides');
  checkAgainstV1(engine, s.results, { 'sushi ya': 'Health' }, 'replaced');
  ok(engine.rows({ merchant: 'glovo app order' }).rows.every(r => r.category === 'Dining'), 'the old map is gone');

  engine.reset();
  s = engine.ingest(threeFiles());
  checkAgainstV1(engine, s.results, { 'sushi ya': 'Health' }, 'after reset');
  s = engine.setOverrides({});
  checkAgainstV1(engine, s.results, {}, 'cleared');
});

test('setCurrency rebuilds the insight sentences and nothing else', () => {
  const engine = createEngine();
  const base = engine.ingest(threeFiles());
  try {
    const usd = engine.setCurrency('USD');
    ok(JSON.stringify(usd.results.insights) !== JSON.stringify(base.results.insights), 'sentences with money in them changed');
    checkAgainstV1(engine, usd.results, {}, 'USD');           // v1 buildInsights now formats in USD too (same module)
    eq(usd.run, base.run);
    eq(inCents({ ...usd.results, insights: 0 }), inCents({ ...base.results, insights: 0 }));
    throws(() => engine.setCurrency('dollars'), /3-letter currency code/);
    eq(engine.handle({ id: 1, op: 'setCurrency', args: ['eur'] }).result.results.insights, base.results.insights);
  } finally {
    setCurrency('EUR');                                       // module-level in analyze.js: leave it as other suites expect
  }
});

// ---- rows ----

test('rows(): filters and paging over the imported ledger, with file and line lineage', () => {
  const engine = createEngine();
  const { run } = engine.ingest(threeFiles());
  const rows = allRows(engine);
  eq(rows.length, run.ledger.rows);
  eq(rows.map(r => r.id), rows.map((_, i) => i));
  eq(Object.keys(rows[0]), ['date', 'description', 'amount', 'merchant', 'category', 'id', 'file', 'line']);

  // Lineage: the line named by a row is that row in the file it came from.
  const texts = Object.fromEntries(threeFiles().map(f => [f.name, f.text.split('\n')]));
  for (const r of rows) {
    const [date, description, amount] = loadTransactions(`${HEADER}\n${texts[r.file][r.line - 1]}`).map(t => [t.date, t.description, t.amount])[0];
    eq([r.date, r.description, r.amount], [date, description, amount], `${r.file}:${r.line}`);
  }

  const first = engine.rows();                                  // default page: 50 newest
  eq([first.total, first.rows.length, first.rowsScanned], [rows.length, 50, rows.length]);
  eq(first.rows.map(r => r.id), rows.slice(-50).reverse().map(r => r.id));
  eq(engine.rows({}, { offset: 50, limit: 10 }).rows.map(r => r.id), rows.slice(-60, -50).reverse().map(r => r.id));

  const want = rows.filter(r => r.category === 'Groceries' && r.date.startsWith('2026-03') && r.amount < 0);
  const got = engine.rows({ category: 'Groceries', month: '2026-03', sign: 'out' }, { order: 'asc' });
  eq(got.rows, want);
  eq([got.total, Math.round(got.sum * 100)], [want.length, want.reduce((a, r) => a + Math.round(r.amount * 100), 0)]);
  eq(got.rowsScanned, rows.filter(r => r.date.startsWith('2026-03')).length);

  const search = engine.rows({ search: ' NETFLIX ' }, { limit: 100 });
  eq(search.total, rows.filter(r => r.description.toLowerCase().includes('netflix')).length);
  eq(engine.rows({ ids: [0, 5, 5, rows.length - 1] }, { order: 'asc' }).rows.map(r => r.id), [0, 5, rows.length - 1]);
  eq(engine.rows({ merchant: 'no such merchant' }), { total: 0, sum: 0, rowsScanned: 0, rows: [] });

  // The trace sheet's promise: the rows behind a headline number add up to it.
  const state = engine.state();
  eq(Math.round(-engine.rows({ sign: 'out' }).sum * 100), Math.round(state.results.summary.expenses * 100));
  eq(Math.round(engine.rows({ sign: 'in' }).sum * 100), Math.round(state.results.summary.income * 100));
  for (const [category, total] of state.results.byCategory) {
    eq(Math.round(-engine.rows({ category, sign: 'out' }).sum * 100), Math.round(total * 100), category);
  }
  for (const m of state.results.topMerchants) eq(engine.rows({ merchant: m.merchant, sign: 'out' }).total, m.count, m.merchant);
  for (const f of state.results.footers) eq(Math.round(-engine.rows({ month: f.month, sign: 'out' }).sum * 100), Math.round(f.spend * 100), f.month);
  for (const r of state.results.recurring) eq(engine.rows({ ids: r.ids }).total, r.occurrences, r.merchant);
});

// ---- lifecycle ----

test('a new engine and a reset engine hold an empty, well-formed state', () => {
  const engine = createEngine();
  const empty = engine.state();
  eq(empty.run.totals, { rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0 });
  eq(empty.run.ledger, { rows: 0, from: null, to: null, months: 0, checksum: '', distinctDescriptions: 0, distinctMerchants: 0, columnBytes: empty.run.ledger.columnBytes });
  eq(empty.run.stages.map(s => [s.id, s.rowsIn, s.rowsOut, s.ms, s.skipped]), ['parse', 'dedupe', 'categorise', 'aggregate'].map(id => [id, 0, 0, 0, true]));
  eq([empty.run.files, empty.run.quarantine, empty.run.totalMs], [[], { total: 0, byReason: {}, sample: [] }, 0]);
  eq(empty.results.summary.count, 0);
  eq([empty.results.byCategory, empty.results.topMerchants, empty.results.recurring, empty.results.anomalies, empty.results.insights, empty.results.footers, empty.results.usedCategories], [[], [], [], [], [], [], []]);
  eq(engine.rows(), { total: 0, sum: 0, rowsScanned: 0, rows: [] });
  eq(engine.quarantine(), { total: 0, rows: [] });

  engine.ingest([DIRTY, ...threeFiles()]);
  eq(engine.reset(), undefined);
  const after = engine.state();
  eq(after.run.op, 'reset');
  eq({ ...after.run, op: 0 }, { ...empty.run, op: 0 });
  eq(after.results, empty.results);
  eq(engine.quarantine().total, 0);
  // And it can be filled again from scratch.
  eq(engine.ingest(threeFiles()).run.files.map(f => f.file), [0, 1, 2]);
});

test('state survives structured clone and JSON, as it must to cross the worker boundary', () => {
  const engine = createEngine();
  const state = engine.ingest([DIRTY, UNMAPPABLE, ...threeFiles()]);
  eq(structuredClone(state), state);
  eq(JSON.parse(JSON.stringify(state)), state);
  eq(structuredClone(engine.rows({ month: '2026-02' })), engine.rows({ month: '2026-02' }));
  eq(Object.keys(state), ['run', 'results']);
  eq(Object.keys(state.run), ['op', 'files', 'totals', 'ledger', 'stages', 'quarantine', 'totalMs']);
  eq(Object.keys(state.results), ['summary', 'monthly', 'byCategory', 'topMerchants', 'daily', 'recurring', 'anomalies', 'insights', 'footers', 'usedCategories']);
  // Returned state is a snapshot: a later call does not rewrite it.
  const files = state.run.files.length;
  engine.ingest([{ name: 'more.csv', text: sample(5) }]);
  eq(state.run.files.length, files);
});

test('handle(): success and error envelopes for every op', () => {
  const engine = createEngine();
  const files = threeFiles();
  const ingest = engine.handle({ id: 1, op: 'ingest', args: [files] });
  eq([ingest.id, ingest.ok, Object.keys(ingest)], [1, true, ['id', 'ok', 'result']]);
  eq(ingest.result.run.totals.loaded, sample().split('\n').length - 1);

  eq(engine.handle({ id: 'a', op: 'setOverride', args: ['netflix', 'Education'] }).result.run.op, 'setOverride');
  eq(engine.handle({ id: 2, op: 'setOverrides', args: [{ 'sushi ya': 'Health' }] }).result.run.op, 'setOverrides');
  eq(engine.handle({ id: 3, op: 'rows', args: [{ merchant: 'sushi ya' }, { limit: 3 }] }).result.rows.map(r => r.category), ['Health', 'Health', 'Health']);
  eq(engine.handle({ id: 4, op: 'quarantine', args: [0, 10] }), { id: 4, ok: true, result: { total: 0, rows: [] } });
  eq(engine.handle({ id: 5, op: 'state' }).result, engine.state());
  eq(engine.handle({ id: 6, op: 'rows' }).result.total, ingest.result.run.ledger.rows);

  const failed = engine.handle({ id: 7, op: 'ingest', args: [[UNMAPPABLE]] });
  eq([failed.id, failed.ok, Object.keys(failed)], [7, false, ['id', 'ok', 'error']]);
  ok(/date column/i.test(failed.error), failed.error);
  eq(engine.handle({ id: 8, op: 'setOverride', args: ['netflix', 'Yachts'] }), { id: 8, ok: false, error: 'Unknown category "Yachts".' });
  eq(engine.handle({ id: 9, op: 'explode', args: [] }), { id: 9, ok: false, error: 'Unknown engine op "explode".' });
  eq(engine.handle({ id: 10, op: 'handle', args: [] }).ok, false);
  eq(engine.handle({ id: 11, op: 'toString' }).ok, false);
  eq(engine.handle(undefined), { ok: false, error: 'Unknown engine op "undefined".' });
  eq(engine.handle({ id: 12, op: 'rows', args: [{ sign: 'sideways' }] }).ok, false);
  // Errors leave the engine as it was.
  eq(engine.state().run.ledger.rows, ingest.result.run.ledger.rows);

  eq(engine.handle({ id: 13, op: 'reset', args: [] }), { id: 13, ok: true });
  eq(engine.state().run.ledger.rows, 0);
});
