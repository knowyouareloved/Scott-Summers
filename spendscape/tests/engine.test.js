// End-to-end tests for the engine: real CSV text in, state = { run, results } out, with
// the v1 row functions as the oracle for every result.
import { test, eq, ok, throws } from './harness.js';
import { loadTransactions } from '../src/csv.js';
import { categorizeAll, CATEGORY_NAMES } from '../src/categorize.js';
import {
  summarize, monthlyByCategory, byCategory, topMerchants, dailySpend,
  detectRecurring, detectAnomalies, buildInsights, setCurrency, fmtMoney,
} from '../src/analyze.js';
import { generateSampleCSV } from '../src/sample.js';
import { generateDemoFiles, DEMO_EXPECTED } from '../src/demo.js';
import { createEngine } from '../src/engine/engine.js';
import { stripModel } from '../src/ui/strip.js';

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
  // The one place the engine feeds v1's insight rules something different: a trailing partial
  // month is left out of the month-over-month comparison (completeMonths in detect.js).
  const lastDate = txs.at(-1)?.date, [y, m, d] = (lastDate ?? '2000-01-31').split('-').map(Number);
  const partial = lastDate && d < new Date(Date.UTC(y, m, 0)).getUTCDate() - 2;
  const compared = partial
    ? { months: monthly.months.slice(0, -1), series: Object.fromEntries(Object.entries(monthly.series).map(([c, v]) => [c, v.slice(0, -1)])) }
    : monthly;
  eq(results.insights, buildInsights(txs, { recurring, anomalies, monthly: compared }), `${label} insights`);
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

test('an import that adds nothing costs no merge and no recomputing, and leaves exactly what the long way leaves', () => {
  const [jan, feb, mar] = threeFiles(11);
  const inside = { name: 'inside.csv', text: slice(sample(11), 130, 190) };     // a different file, wholly inside the ledger
  const overrides = { mercadona: 'Dining', netflix: 'Travel' };
  // The stages describe one call, and the two ways make different calls: left out, with the time.
  const without = ({ run, results }) => ({ run: { ...run, stages: null, totalMs: 0 }, results });
  const everything = engine => ({
    rows: engine.rows({}, { limit: 1e6, order: 'asc' }), quarantine: engine.quarantine(0, 1e6),
    why: [0, 1, 2].map(id => engine.explain(id)),
  });
  // The long way: one call, where a file met for the second time is merged like any other.
  const sequence = [jan, DIRTY, feb, mar, jan, inside, DIRTY, UNMAPPABLE, mar];
  const long = createEngine();
  long.setOverrides(overrides);
  const expected = long.ingest(sequence);

  // The short way: the ledger first, then the same files again in later calls.
  const short = createEngine();
  short.setOverrides(overrides);
  const first = short.ingest([jan, DIRTY, feb, mar]);
  const repeated = short.ingest([jan]);
  ok(repeated.results === first.results, 'the same results object: nothing was computed again');
  eq(repeated.run.files.at(-1), { ...first.run.files[0], file: 4, loaded: 0, duplicates: first.run.files[0].rowsRead - first.run.files[0].quarantined });
  eq(repeated.run.stages.map(s => [s.id, s.rowsIn, s.rowsOut]), [
    ['parse', repeated.run.files.at(-1).rowsRead, repeated.run.files.at(-1).rowsRead], ['dedupe', repeated.run.files.at(-1).rowsRead, 0],
    ['categorise', first.run.ledger.rows, first.run.ledger.rows], ['aggregate', first.run.ledger.rows, first.results.footers.length],
  ]);
  const contained = short.ingest([inside]);
  ok(contained.results === first.results, 'an export that lies inside the ledger computes nothing either');
  const last = short.ingest([DIRTY, UNMAPPABLE, mar]);
  ok(last.results === first.results);
  eq(without(last), without(expected), 'run and results');
  eq(everything(short), everything(long), 'rows with their lineage, quarantine, explanations');

  // The engine goes on as if nothing had been skipped: a correction, the switch, a new file.
  for (const engine of [short, long]) {
    engine.setOverride('lidl', 'Shopping');
    engine.setLearning(false);
    engine.setLearning(true);
  }
  const more = { name: 'more.csv', text: `${HEADER}\n2031-01-05,"CAFE NUEVO",-4.50\n2031-01-06,"MERCADONA MADRID",-10.00` };
  eq(without(short.ingest([more, jan])), without(long.ingest([more, jan])), 'after a new file');
  eq(everything(short), everything(long));
  // A file that reads differently now is not "the same file again": it goes the long way.
  const undecided = { name: 'undecided.csv', text: `${HEADER}\n01/02/2026,"TALLER",-30.00` };
  const decider = { name: 'decider.csv', text: `${HEADER}\n01/25/2026,"TALLER",-31.00` };
  for (const engine of [short, long]) engine.ingest([undecided]);
  eq(without(short.ingest([decider, undecided])), without(long.ingest([decider, undecided])), 'a re-read file imported again');
  eq(everything(short), everything(long));
});

test('after any run of corrections the results are those of an engine that was told the same corrections before its first file', () => {
  const files = [...generateDemoFiles(), ...threeFiles(5)];
  const engine = createEngine();
  const base = engine.ingest(files);
  const steps = [
    e => e.setOverride('netflix', 'Travel'),                 // a recurring charge changes its label
    e => e.setOverride('glovo app order', 'Groceries'),      // an unusual charge moves to another category's baseline
    e => e.setOverride('mercadona madrid', 'Dining'),
    e => e.setLearning(false),
    e => e.setOverride('netflix', null),
    e => e.setCurrency('USD'),
    e => e.setLearning(true),
    e => e.setOverrides({ 'lidl supermercado': 'Shopping', 'rent alquiler calle': 'Other' }),
    e => e.setOverrides({}),
  ];
  let last;
  steps.forEach((step, k) => {
    last = step(engine);
    // the same switches and corrections, set before the files arrive: nothing kept from an earlier answer
    const expected = createEngine();
    for (const earlier of steps.slice(0, k + 1)) earlier(expected);
    eq(last.results, expected.ingest(files).results, `step ${k + 1}`);
    ok(Object.isFrozen(last.results.recurring) && Object.isFrozen(last.results.recurring[0].ids) && Object.isFrozen(last.results.forecast));
  });
  eq({ ...last.results, insights: null }, { ...base.results, insights: null }, 'and with every correction lifted, the first answer again');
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
  const other = createEngine();
  other.ingest(threeFiles());
  try {
    const usd = engine.setCurrency('USD');
    ok(JSON.stringify(usd.results.insights) !== JSON.stringify(base.results.insights), 'sentences with money in them changed');
    // the currency is this engine's own: a second engine and v1's formatter still say EUR
    eq(other.state().results.insights, base.results.insights);
    ok(fmtMoney(5).includes('€'), 'v1 formatter left alone');
    setCurrency('USD');                                       // v1 formats in the module's currency
    checkAgainstV1(engine, usd.results, {}, 'USD');
    eq(usd.run, { ...base.run, op: 'setCurrency' }, 'the receipt stands, and says which call came last;');
    eq(inCents({ ...usd.results, insights: 0 }), inCents({ ...base.results, insights: 0 }));
    throws(() => engine.setCurrency('dollars'), /3-letter currency code/);
    eq(engine.handle({ id: 1, op: 'setCurrency', args: ['eur'] }).result.results.insights, base.results.insights);
    // it is a setting, not part of the ledger: later imports and a reset keep it
    engine.setCurrency('USD');
    eq(engine.ingest(threeFiles()).results.insights, usd.results.insights);
    engine.reset();
    eq(engine.ingest(threeFiles()).results.insights, usd.results.insights);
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
  // like every call that changes the data, reset answers with the new state
  const cleared = engine.reset();
  const after = engine.state();
  eq(cleared, after);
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
  eq(Object.keys(state.run), ['op', 'files', 'totals', 'ledger', 'stages', 'learning', 'upstream', 'reread', 'quarantine', 'totalMs']);
  eq(Object.keys(state.results), ['summary', 'monthly', 'byCategory', 'topMerchants', 'daily', 'recurring', 'anomalies', 'insights', 'footers', 'usedCategories', 'forecast', 'statement', 'upstream']);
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

  const reset = engine.handle({ id: 13, op: 'reset', args: [] });
  eq([reset.id, reset.ok, reset.result.run.op, reset.result.run.ledger.rows], [13, true, 'reset', 0]);
  eq(engine.state().run.ledger.rows, 0);
});

// ---- files of one ledger are read consistently ----

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** What the ledger holds, and nothing about how it got there. */
const content = s => ({ checksum: s.run.ledger.checksum, rows: s.run.ledger.rows, from: s.run.ledger.from, to: s.run.ledger.to, summary: inCents(s.results.summary) });
/** Import the files in one call per group; returns the final state. */
const importIn = (...groups) => { const e = createEngine(); let s; for (const g of groups) s = e.ingest(g); return s; };
const receiptOf = (s, name) => s.run.files.find(f => f.name === name);
const DATE_NOTE = 'date order assumed day/month/year: no date in this file has a day above 12';

// The reviewer's export: 1 to 28 January 2026 in US format, cut into 1–12 Jan and 9–28 Jan.
const US_ROWS = Array.from({ length: 28 }, (_, i) => `01/${String(i + 1).padStart(2, '0')}/2026,COFFEE ${i + 1},-${i + 1}.00`);
const usFile = (name, from, to) => ({ name, text: [HEADER, ...US_ROWS.slice(from, to)].join('\n') + '\n' });
const US_WHOLE = usFile('whole.csv', 0, 28), US_A = usFile('A.csv', 0, 12), US_B = usFile('B.csv', 8, 28);

test('a US-format export cut into 1–12 Jan and 9–28 Jan rebuilds the whole: either order, one call or two', () => {
  const whole = importIn([US_WHOLE]);
  eq(content(whole), { ...content(whole), rows: 28, from: '2026-01-01', to: '2026-01-28' });
  eq(Math.round(whole.results.summary.expenses * 100), 40600);
  const runs = { 'A,B': importIn([US_A, US_B]), 'B,A': importIn([US_B, US_A]), 'A then B': importIn([US_A], [US_B]), 'B then A': importIn([US_B], [US_A]) };
  for (const [label, s] of Object.entries(runs)) {
    eq(content(s), content(whole), `${label}:`);
    eq(s.run.files.map(f => f.format.dateOrder), ['mdy', 'mdy'], `${label}: both slices read month/day/year;`);
    eq(s.run.totals, { rowsRead: 32, loaded: 28, duplicates: 4, quarantined: 0 }, `${label}:`);
    ok(s.run.files.every(balanced), `${label}: receipts balance`);
    // the slice that could not decide says where its date order came from; the other says nothing
    eq(receiptOf(s, 'A.csv').format.notes, ['date order month/day/year taken from B.csv: no date in this file has a day above 12'], `${label}:`);
    eq([receiptOf(s, 'A.csv').format.dateOrderDecided, receiptOf(s, 'B.csv').format.dateOrderDecided, receiptOf(s, 'B.csv').format.notes], [false, true, []]);
  }
  eq(runs['A then B'].run.files.map(f => [f.name, f.loaded, f.duplicates]), [['A.csv', 12, 0], ['B.csv', 16, 4]]);
  eq(runs['B then A'].run.files.map(f => [f.name, f.loaded, f.duplicates]), [['B.csv', 20, 0], ['A.csv', 8, 4]]);
});

test('an ambiguous first file is shown under the default with a note, and re-read when a later import settles it', () => {
  const engine = createEngine();
  const alone = engine.ingest([US_A]);
  // nothing has decided yet: day/month/year, so 01/05 is 1 May, and the receipt says it is an assumption
  eq([alone.run.ledger.from, alone.run.ledger.to, alone.run.files[0].format.dateOrder], ['2026-01-01', '2026-12-01', 'dmy']);
  eq(alone.run.files[0].format.notes, [DATE_NOTE]);
  eq(alone.run.stages[0].reread, undefined);

  const settled = engine.ingest([US_B]);
  eq(content(settled), content(importIn([US_WHOLE])));
  eq(settled.run.stages[0].reread, 1, 'the run says one earlier file was read again;');
  // the receipts are those of a fresh import of A then B under the settled format
  eq(settled.run.files.map(f => [f.file, f.name, f.format.dateOrder, f.rowsRead, f.loaded, f.duplicates]), [[0, 'A.csv', 'mdy', 12, 12, 0], [1, 'B.csv', 'mdy', 20, 16, 4]]);
  eq(settled.run.stages.slice(0, 2).map(s => [s.rowsIn, s.rowsOut]), [[20, 20], [20, 16]], 'the stages still describe this call only;');
  eq(alone.run.files[0].format.dateOrder, 'dmy', 'the state returned earlier is a snapshot;');
  eq(new Set(allRows(engine).map(r => r.file)), new Set(['A.csv', 'B.csv']));
  checkAgainstV1(engine, settled.results);
  // importing either again changes nothing, and nothing is re-read
  const again = engine.ingest([US_A, US_B]);
  eq([content(again), again.run.stages[0].reread, again.run.totals.loaded], [content(settled), undefined, 28]);

  // reset forgets the deciding file too: A alone is ambiguous again
  engine.reset();
  eq(content(engine.ingest([US_A])), content(alone));
});

test('the decimal mark is settled the same way: "-1,200" and "-1,499" follow the export that shows "-3,50"', () => {
  const rows = ['2026-01-01,RENT,"-1,200"', '2026-01-02,TV,"-1,499"', '2026-01-03,COFFEE,"-3,50"', '2026-01-04,LUNCH,"-12,90"'];
  const file = (name, from, to) => ({ name, text: [HEADER, ...rows.slice(from, to)].join('\n') });
  const whole = importIn([file('whole.csv', 0, 4)]);
  eq([whole.run.ledger.rows, Math.round(whole.results.summary.expenses * 100)], [4, 1910]);
  const A = file('A.csv', 0, 2), B = file('B.csv', 1, 4);
  for (const s of [importIn([A, B]), importIn([B, A]), importIn([A], [B]), importIn([B], [A])]) {
    eq(content(s), content(whole));
    eq(receiptOf(s, 'A.csv').format.notes, ['decimal mark "," taken from B.csv ("1.234" read as 1234): no amount in this file shows which mark is the decimal']);
    eq([receiptOf(s, 'A.csv').format.decimalDecided, receiptOf(s, 'B.csv').format.decimalDecided], [false, true]);
  }
  // alone, the two rows are read as 1200.00 and 1499.00, and the receipt says that was a choice
  const alone = importIn([A]);
  eq(Math.round(alone.results.summary.expenses * 100), 269900);
  eq(alone.run.files[0].format.notes, ['decimal mark assumed "." ("1,234" read as 1234): no amount in this file shows which mark is the decimal']);
});

test('property: one export cut at the text level into two overlapping files gives the whole file\'s ledger (2 formats, 60 cuts each)', () => {
  const rand = mulberry32(20261213), int = n => Math.floor(rand() * n), p2 = v => String(v).padStart(2, '0');
  // month/day/year with a decimal point, days spread so that most short cuts have no day above 12
  const us = Array.from({ length: 90 }, (_, i) => {
    const month = 1 + Math.floor(i / 30), day = i % 30 < 20 ? 1 + int(12) : 13 + int(15);
    return `${p2(month)}/${p2(day)}/2026,"SHOP ${i}",${rand() < 0.2 ? '' : '-'}${1 + int(900)}.${p2(int(100))}`;
  });
  // day/month/year with a decimal comma; most amounts are of the kind that reads both ways
  // ("1,200" = 1.20 or 1200; "-1.234" = 1234 or 1.23) or have no separator at all
  const es = Array.from({ length: 90 }, (_, i) => {
    const euros = 1 + int(900), kind = int(4);
    const amount = i % 30 >= 20 ? (kind < 2 ? `-${euros},${p2(int(100))}` : `1.${100 + int(900)},${p2(int(100))}`)       // only the comma can be the decimal
      : kind === 0 ? `-${euros}` : kind === 1 ? `-${1 + int(9)},${100 + int(900)}` : kind === 2 ? `-${1 + int(9)}.${100 + int(900)}` : `-${euros},${String(int(1000)).padStart(3, '0')}`;
    return `${p2(1 + int(28))}/${p2(1 + Math.floor(i / 30))}/2026;TIENDA ${i};${amount}`;
  });
  let borrowed = 0, assumed = 0;
  for (const [label, header, rows] of [['us', HEADER, us], ['es', 'Fecha;Concepto;Importe', es]]) {
    const file = (name, from, to) => ({ name, text: [header, ...rows.slice(from, to)].join(rand() < 0.5 ? '\n' : '\r\n') });
    const whole = importIn([file('whole.csv', 0, rows.length)]);
    eq([whole.run.ledger.rows, whole.run.totals.quarantined, whole.run.files[0].format.notes], [rows.length, 0, []], `${label}: the whole file decides for itself;`);
    for (let k = 0; k < 60; k++) {
      // A = rows [0, to), B = rows [from, end), from <= to: together they hold every row
      const to = k < 20 ? 1 + int(24) : 1 + int(rows.length), from = int(to + 1);
      const A = file('A.csv', 0, to), B = file('B.csv', from, rows.length);
      const order = rand() < 0.5 ? [A, B] : [B, A];
      const s = rand() < 0.5 ? importIn(order) : importIn([order[0]], [order[1]]);
      eq(content(s), content(whole), `${label} cut ${from}..${to} (${order.map(f => f.name)}):`);
      eq([s.run.totals.loaded, s.run.totals.duplicates, s.run.totals.quarantined], [rows.length, to - from, 0], `${label} cut ${from}..${to}:`);
      for (const f of s.run.files) { if (f.format.notes.some(n => n.includes('taken from'))) borrowed++; if (f.format.notes.some(n => n.includes('assumed'))) assumed++; }
    }
  }
  ok(borrowed >= 30, `the cuts must produce undecided slices, or this tests nothing (${borrowed} borrowed)`);
  eq(assumed, 0, 'a slice next to the rest of its export never has to assume;');
});

test('a file that stays ambiguous loads under the default and carries a note that the strip shows in amber', () => {
  const engine = createEngine();
  const iso = { name: 'iso.csv', text: slice(sample(), 0, 40) };          // year-first: says nothing about day/month
  const s = engine.ingest([US_A, iso]);
  const a = receiptOf(s, 'A.csv');
  eq([a.format.dateOrder, a.format.dateOrderDecided, a.format.notes], ['dmy', false, [DATE_NOTE]]);
  eq(receiptOf(s, 'iso.csv').format.notes, []);
  eq(s.run.totals.quarantined, 0);

  const m = stripModel(s.run);
  eq(m.files.map(f => [f.name, f.notes]), [['A.csv', [DATE_NOTE]], ['iso.csv', []]]);
  eq(m.stages[0].notes, [{ text: '2 files' }, { text: '0 quarantined', warn: false }, { text: '1 format note', warn: true }]);
  eq(stripModel(engine.ingest([iso]).run).stages[0].notes.at(-1), { text: '1 format note', warn: true }, 'the note stays as long as the file is in the ledger;');
  // a clean run has no such note
  eq(stripModel(importIn([iso]).run).stages[0].notes.length, 2);
  eq(JSON.parse(JSON.stringify(s)), s, 'notes cross the worker boundary;');
});

test('which files may settle another: same header row first, then any day/month file for dates only, and never a disagreement', () => {
  const es = (name, ...rows) => ({ name, text: ['Fecha;Concepto;Importe', ...rows].join('\n') });
  const usDecided = usFile('us-late.csv', 20, 28);
  const order = (s, name) => [receiptOf(s, name).format.dateOrder, receiptOf(s, name).format.notes];
  // 1. different header row: the date order is still borrowed (and the note names the lender) ...
  const esShort = es('es-short.csv', '01/02/2026;CAFE;-3,50', '05/02/2026;PAN;-1,20');
  eq(order(importIn([esShort, usDecided]), 'es-short.csv'), ['mdy', ['date order month/day/year taken from us-late.csv: no date in this file has a day above 12']]);
  // ... unless a file with the same header row decides: that one is asked first
  const esDecided = es('es-late.csv', '25/02/2026;LUZ;-60,00');
  const three = importIn([usDecided], [esShort], [esDecided]);
  eq(order(three, 'es-short.csv'), ['dmy', ['date order day/month/year taken from es-late.csv: no date in this file has a day above 12']]);
  eq(three.run.stages[0].reread, 1);
  eq(content(three), content(importIn([esDecided, esShort, usDecided])), 'any order;');
  eq(order(importIn([US_A, usDecided, esDecided]), 'A.csv')[0], 'mdy', 'the US slice follows the US file, not the Spanish one;');
  // 2. files that disagree settle nothing: the default, and the note says why
  const clash = importIn([esShort], [usDecided, { name: 'dmy.csv', text: `${HEADER}\n25/01/2026,X,-1.00` }]);
  eq(order(clash, 'es-short.csv'), ['dmy', ['date order assumed day/month/year: no date in this file has a day above 12, and the other imported files disagree with each other']]);
  // and a file that had borrowed goes back to the default when a later import contradicts the lender
  const e = createEngine();
  e.ingest([US_A, US_B]);
  const unsettled = e.ingest([{ name: 'dmy.csv', text: `${HEADER}\n25/01/2026,X,-1.00` }]);
  eq([order(unsettled, 'A.csv')[0], unsettled.run.stages[0].reread], ['dmy', 1]);
  eq(content(unsettled), content(importIn([{ name: 'dmy.csv', text: `${HEADER}\n25/01/2026,X,-1.00` }, US_B, US_A])));
  // 3. the decimal mark is not borrowed across different layouts: a yen statement keeps its thousands
  const yen = { name: 'yen.csv', text: 'Date,Payee,Amount\n2026-04-26,KONBINI,"-1,234"\n2026-04-27,RENT,"-82,500"' };
  const mixed = importIn([es('es.csv', '25/02/2026;LUZ;-60,00'), yen]);
  eq(Math.round(-mixed.run.files.length && mixed.results.summary.expenses * 100), 1234 * 100 + 82500 * 100 + 6000);
  eq(receiptOf(mixed, 'yen.csv').format.notes, ['decimal mark assumed "." ("1,234" read as 1234): no amount in this file shows which mark is the decimal']);
  // 4. importing the same ambiguous file twice does not make it evidence for itself
  eq(order(importIn([US_A], [US_A]), 'A.csv')[0], 'dmy');
});

test('a failed import leaves undecided files as they were; a file that cannot be read settles nothing', () => {
  const engine = createEngine();
  const before = engine.ingest([US_A]);
  throws(() => engine.ingest([UNMAPPABLE]), /date column/i);
  eq(engine.state().run, before.run);
  const s = engine.ingest([UNMAPPABLE, US_B]);
  eq(s.run.files.map(f => [f.file, f.name, f.format?.dateOrder ?? null]), [[0, 'A.csv', 'mdy'], [-1, 'notes.csv', null], [1, 'B.csv', 'mdy']]);
  // the failed file keeps its place on the receipt when a later import rebuilds the ledger
  const again = engine.ingest([{ name: 'dmy.csv', text: `${HEADER}\n25/01/2026,X,-1.00` }]);
  eq(again.run.files.map(f => [f.file, f.name]), [[0, 'A.csv'], [-1, 'notes.csv'], [1, 'B.csv'], [2, 'dmy.csv']]);
  ok(balanced(again.run.totals) && again.run.files.every(balanced), 'receipts balance after a rebuild');
});

// ---- the boundary ----

test('state handed out cannot be used to change the engine\'s answers', () => {
  const engine = createEngine();
  const s = engine.ingest([DIRTY, ...threeFiles()]);
  const before = JSON.stringify(engine.state());
  const attempts = [
    () => { s.results.summary.expenses = 12345; },
    () => { s.results.topMerchants.length = 0; },
    () => { s.results.topMerchants[0].total = 1; },
    () => { s.results.byCategory.push(['Yachts', 1]); },
    () => { s.results.recurring[0].ids.push(0); },
    () => { s.results.footers.reverse(); },
    () => { delete s.results.insights; },
    () => { s.run.files[0].loaded = 0; },
    () => { s.run.files[0].format.dateOrder = 'mdy'; },
    () => { s.run.files[0].format.notes.push('x'); },
    () => { s.run.stages[0].ms = -1; },
    () => { s.run.quarantine.sample[0].reason = 'x'; },
    () => { engine.quarantine(0, 1).rows[0].raw = 'x'; },
    () => { engine.state().results.daily['2026-01-01'] = 1; },
    // the containers built per call are the caller's own: writing to them is allowed and changes nothing
    () => { s.run.files.length = 0; s.run.totals.loaded = 0; s.run.ledger.rows = 0; s.run.quarantine.sample.length = 0; },
  ];
  for (const attempt of attempts) { try { attempt(); } catch (e) { ok(e instanceof TypeError, `unexpected ${e}`); } }
  eq(JSON.stringify(engine.state()), before);
  // the same after the calls that replace `results`
  for (const next of [engine.setOverride('netflix', 'Education'), engine.setOverrides({}), engine.reset()]) {
    ok(Object.isFrozen(next.results) && Object.isFrozen(next.results.summary) && Object.isFrozen(next.run.stages[0]), `${next.run.op}: results are frozen`);
  }
  // no copy per call: the same results object is handed out until the data changes
  ok(engine.state().results === engine.state().results, 'state() does not clone the results');
});

test('rows() and quarantine() take a missing, null or junk page as the default page', () => {
  const engine = createEngine();
  engine.ingest([DIRTY, ...threeFiles()]);
  const first = engine.rows();
  eq(first.rows.length, 50);
  for (const [query, page] of [[{}, null], [null, null], [undefined, undefined], [null, undefined], [{}, 'page 2'], [{}, 7], ['all', {}],
    [{}, { offset: NaN, limit: null }], [{}, { offset: 'x', limit: Infinity, order: 'sideways' }], [{}, { offset: -5 }]]) {
    eq(engine.rows(query, page), first, `rows(${JSON.stringify(query)}, ${JSON.stringify(page)})`);
  }
  eq(engine.rows({}, { offset: 1.9, limit: 2.5 }).rows.map(r => r.id), first.rows.slice(1, 3).map(r => r.id), 'fractions are floored;');
  eq(engine.handle({ id: 1, op: 'rows', args: [{}, null] }).result, first);
  eq(engine.handle({ id: 2, op: 'rows', args: [null, undefined] }).ok, true);
  eq(engine.rows({ sign: 'in' }, null).total, engine.rows({ sign: 'in' }).total, 'the query still applies;');
  eq(engine.quarantine(null, null), engine.quarantine());
  eq(engine.quarantine('a', 'b'), engine.quarantine());
  eq(engine.quarantine(-5, 1.5).rows, engine.quarantine(0, 1).rows);
});
