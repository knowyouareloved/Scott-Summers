// The demo is three overlapping, dirty exports of one account. These tests pin what it is
// made of (using only the v1 parser), then check that the engine turns it into exactly
// the receipt src/demo.js predicts and the same dashboard as the clean sample.
import { test, eq, ok } from './harness.js';
import { generateDemoFiles, demoLedgerRows, describeDemo, DEMO_EXPECTED, DEMO_SEED } from '../src/demo.js';
import { loadTransactions } from '../src/csv.js';
import { categorizeAll } from '../src/categorize.js';
import { summarize, monthlyByCategory, detectRecurring, detectAnomalies, buildInsights } from '../src/analyze.js';
import { generateSampleCSV } from '../src/sample.js';
import { createEngine } from '../src/engine/engine.js';

const SEEDS = [DEMO_SEED, 1, 2, 3, 7, 99, 12345];
const rowKey = t => `${t.date}|${t.description}|${Math.round(t.amount * 100)}`;
const multiset = rows => rows.map(rowKey).sort();
const lines = text => text.split(/\r?\n/);

// ---- What the demo is (v1 only) ----
test('three files with bank-like names, identical for the same seed', () => {
  const a = generateDemoFiles(), b = generateDemoFiles({ seed: DEMO_SEED });
  eq(a.length, 3);
  eq(a, b);
  for (const f of a) ok(/^[\w-]+\.csv$/.test(f.name) && typeof f.text === 'string' && f.text.length > 1000, f.name);
  eq(new Set(a.map(f => f.name)).size, 3);
  ok(generateDemoFiles({ seed: 1 })[0].text !== a[0].text, 'a different seed should move the malformed rows');
});

test('three different formats: ISO comma, Spanish semicolon, debit/credit columns', () => {
  const [iso, es, us] = generateDemoFiles().map(f => lines(f.text));
  eq(iso[0], 'Date,Description,Amount');
  ok(/^\d{4}-\d\d-\d\d,"[^"]+",-?\d+\.\d\d$/.test(iso[1]), iso[1]);
  eq(es[0], 'Fecha;Concepto;Importe');
  ok(/^\d\d\/\d\d\/\d{4};[^;]+;-?[\d.]+,\d\d$/.test(es[1]), es[1]);
  ok(generateDemoFiles()[1].text.includes('\r\n'), 'the Spanish file uses CRLF');
  ok(es.some(l => /;2\.650,00$/.test(l)), 'thousands dot and decimal comma together');
  eq(us[0], 'Transaction Date,Payee,Debit,Credit');
  ok(/^\d\d\/\d\d\/\d{4},[^,]+,(\d+\.\d\d,|,\d+\.\d\d)$/.test(us[1]), us[1]);
});

test('date windows overlap pairwise and together cover the whole sample', () => {
  const { files } = describeDemo();
  ok(files[0].from < files[1].from && files[1].from <= files[0].to, 'file 2 starts inside file 1');
  ok(files[1].from < files[2].from && files[2].from <= files[1].to, 'file 3 starts inside file 2');
  const sample = loadTransactions(generateSampleCSV());
  eq([files[0].from, files[2].to], [sample[0].date, sample.at(-1).date]);
  ok(sample.every(t => files.some(f => t.date >= f.from && t.date <= f.to)), 'every sample row is in some window');
});

test('one account: without the malformed rows, each file is v1-parseable and equals its window of the ledger', () => {
  for (const seed of SEEDS) {
    const clean = generateDemoFiles({ seed, dirty: false });
    const truth = demoLedgerRows({ seed });
    describeDemo({ seed }).files.forEach((f, i) => {
      const window = truth.filter(t => t.date >= f.from && t.date <= f.to);
      eq(multiset(loadTransactions(clean[i].text)), multiset(window), `seed ${seed} ${f.name}`);
      eq(f.good, window.length);
    });
  }
});

test('the ledger to load is the clean sample plus three genuine same-day duplicates', () => {
  const sample = loadTransactions(generateSampleCSV());
  for (const seed of SEEDS) {
    const truth = demoLedgerRows({ seed });
    const dups = describeDemo({ seed }).genuineDuplicates;
    eq(dups.length, 3);
    eq(truth.length, sample.length + 3);
    // Remove one copy of each documented duplicate and the sample must be left, exactly.
    const rest = [...truth];
    for (const d of dups) {
      eq(truth.filter(t => rowKey(t) === rowKey(d)).length, 2, `two copies of ${rowKey(d)}`);
      rest.splice(rest.findIndex(t => rowKey(t) === rowKey(d)), 1);
    }
    eq(multiset(rest), multiset(sample), `seed ${seed}`);
  }
  eq(new Set(multiset(sample)).size, sample.length, 'the sample itself has no identical rows');
});

test('genuine duplicates sit in file 1 only, in the 1∩2 overlap and in the 2∩3 overlap', () => {
  const { files, genuineDuplicates: d } = describeDemo();
  const inFile = (t, f) => t.date >= f.from && t.date <= f.to;
  eq(d.map(t => files.map(f => inFile(t, f))), [[true, false, false], [true, true, false], [false, true, true]]);
  // Every file whose window covers a duplicate holds both copies.
  const texts = generateDemoFiles({ dirty: false });
  files.forEach((f, i) => {
    const rows = loadTransactions(texts[i].text);
    for (const t of d) eq(rows.filter(r => rowKey(r) === rowKey(t)).length, inFile(t, f) ? 2 : 0);
  });
});

test('thirteen malformed rows of seven kinds, each on the line describeDemo says', () => {
  for (const seed of SEEDS) {
    const files = generateDemoFiles({ seed }), clean = generateDemoFiles({ seed, dirty: false });
    const info = describeDemo({ seed });
    info.files.forEach((f, i) => {
      const ls = lines(files[i].text);
      for (const m of f.malformed) eq(ls[m.line - 1], m.raw, `seed ${seed} ${f.name}:${m.line}`);
      // Dropping exactly those lines leaves the clean file: nothing else was disturbed.
      const bad = new Set(f.malformed.map(m => m.line));
      eq(ls.filter((_, k) => !bad.has(k + 1)).filter(l => l !== ''), lines(clean[i].text).filter(l => l !== ''));
      eq(f.rowsRead, f.good + f.malformed.length);
    });
    eq(info.expected, DEMO_EXPECTED, `seed ${seed}: the receipt does not depend on the seed`);
  }
  eq(DEMO_EXPECTED.quarantinedByKind, { bad_amount: 2, bad_date: 1, column_count: 3, impossible_date: 3, missing_date: 1, unterminated_quote: 1, zero_amount: 2 });
});

test('DEMO_EXPECTED balances and is pinned: 460 read = 379 loaded + 68 duplicates + 13 quarantined', () => {
  const e = DEMO_EXPECTED;
  eq([e.rowsRead, e.loaded, e.duplicates, e.quarantined], [460, 379, 68, 13]);
  eq(e.files.map(f => [f.rowsRead, f.loaded, f.duplicates, f.quarantined]), [[154, 150, 0, 4], [167, 124, 38, 5], [139, 105, 30, 4]]);
  for (const f of [...e.files, e]) eq(f.rowsRead, f.loaded + f.duplicates + f.quarantined);
  eq(e.loaded, e.sampleRows + e.genuineDuplicates);
  eq([e.sampleRows, e.genuineDuplicates, e.from, e.to], [376, 3, '2025-10-01', '2026-09-30']);
});

// What "the demo still shows everything the clean sample showed" means, on v1-shaped rows.
function sampleClaims(txs, label) {
  ok(txs.length > 300, `${label}: only ${txs.length} transactions`);
  const recurring = detectRecurring(txs);
  const names = recurring.map(r => r.merchant);
  for (const expected of ['netflix', 'spotify stockholm', 'basic fit spain']) ok(names.includes(expected), `${label}: missing ${expected} in ${names}`);
  const disney = recurring.find(r => r.merchant.startsWith('disney'));
  ok(disney && !disney.active, `${label}: Disney+ should be detected as stopped`);
  ok(detectAnomalies(txs).some(a => a.description.includes('APPLE STORE')), `${label}: Apple Store purchase should be flagged`);
  const other = txs.filter(t => t.category === 'Other').length;
  ok(other / txs.length < 0.05, `${label}: ${other} uncategorised`);
}
const v1Story = txs => {
  const recurring = detectRecurring(txs), anomalies = detectAnomalies(txs), monthly = monthlyByCategory(txs);
  return {
    insights: buildInsights(txs, { recurring, anomalies, monthly }).map(i => i.text),
    recurring: recurring.map(r => [r.merchant, r.cadence, r.amount, r.active, r.priceChange]),
    anomalies: anomalies.map(a => [a.date, a.description, a.amount]),
  };
};

test("the v1 'sample data loads' claims and every sample insight hold for the demo ledger", () => {
  const clean = v1Story(categorizeAll(loadTransactions(generateSampleCSV())));
  ok(clean.insights.length >= 5, 'the clean sample should have insights to preserve');
  for (const seed of SEEDS) {
    const txs = categorizeAll(demoLedgerRows({ seed }));
    sampleClaims(txs, `seed ${seed}`);
    eq(v1Story(txs), clean, `seed ${seed}`);
  }
});

test('why the demo needs de-dup: v1 would count the overlaps twice', () => {
  const perFile = generateDemoFiles({ dirty: false }).map(f => loadTransactions(f.text));
  const naive = perFile.flat();
  eq(naive.length, DEMO_EXPECTED.loaded + DEMO_EXPECTED.duplicates);   // 447 rows for a 379-row ledger
  const spent = rows => -rows.filter(t => t.amount < 0).reduce((a, t) => a + Math.round(t.amount * 100), 0);
  // In cents: €29,082.86 if the three exports are simply concatenated, €25,365.50 in truth.
  eq([spent(naive), spent(demoLedgerRows())], [2908286, 2536550]);
  // On the dirty files v1 says nothing and is wrong three ways: files 1 and 3 gain a row
  // (31 November and 31 June are accepted), and in file 2 the stray quote swallows every
  // row after it: 100 rows come back where 162 are good.
  eq(perFile.map(rows => rows.length), [150, 162, 135]);
  eq(generateDemoFiles().map(f => loadTransactions(f.text).length), [151, 100, 136]);
});

// ---- The demo through the engine ----
const cents = x => Math.round(x * 100);
const allRows = engine => engine.rows({}, { offset: 0, limit: 100000, order: 'asc' }).rows;
const permutations = xs => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map(p => [x, ...p])));

test('importing the three files in order gives exactly DEMO_EXPECTED', () => {
  for (const seed of SEEDS) {
    const { run } = createEngine().ingest(generateDemoFiles({ seed }));
    const E = DEMO_EXPECTED;
    eq(run.totals, { rowsRead: E.rowsRead, loaded: E.loaded, duplicates: E.duplicates, quarantined: E.quarantined }, `seed ${seed}`);
    eq(run.files.map(f => [f.name, f.rowsRead, f.loaded, f.duplicates, f.quarantined]), E.files.map(f => [f.name, f.rowsRead, f.loaded, f.duplicates, f.quarantined]));
    eq([run.ledger.rows, run.ledger.from, run.ledger.to, run.ledger.months], [E.loaded, E.from, E.to, 12]);
    // The run strip's numbers: 460 read → 447 accepted → 379 in the ledger → 12 monthly footers.
    eq(run.stages.map(s => [s.id, s.rowsIn, s.rowsOut]), [['parse', 460, 447], ['dedupe', 447, 379], ['categorise', 379, 379], ['aggregate', 379, 12]]);
  }
});

test('every malformed row is quarantined on its own line with the reason it was seeded for', () => {
  for (const seed of SEEDS) {
    const engine = createEngine();
    const { run } = engine.ingest(generateDemoFiles({ seed }));
    eq(Object.fromEntries(Object.entries(run.quarantine.byReason).sort()), DEMO_EXPECTED.quarantinedByKind, `seed ${seed}`);
    const got = engine.quarantine(0, 100);
    eq(got.total, 13);
    const want = describeDemo({ seed }).files.flatMap(f => f.malformed.map(m => [f.name, m.line, m.kind, m.raw]));
    eq(got.rows.map(q => [q.fileName, q.line, q.reason, q.raw]), want);
  }
});

test('the loaded ledger is the clean sample plus the genuine duplicates, nothing else', () => {
  for (const seed of SEEDS) {
    const engine = createEngine();
    engine.ingest(generateDemoFiles({ seed }));
    const rows = allRows(engine);
    eq(multiset(rows), multiset(demoLedgerRows({ seed })), `seed ${seed}`);
    for (const d of describeDemo({ seed }).genuineDuplicates) eq(rows.filter(r => rowKey(r) === rowKey(d)).length, 2, `both ${rowKey(d)} survive`);
    // Lineage: every row points at a real line of one of the three files.
    const texts = Object.fromEntries(generateDemoFiles({ seed }).map(f => [f.name, lines(f.text)]));
    for (const r of rows) ok(texts[r.file][r.line - 1].includes(r.description), `${r.file}:${r.line} should hold ${r.description}`);
  }
});

test('all six import orders, one call or three, give the same ledger checksum and the same results', () => {
  const files = generateDemoFiles();
  const reference = createEngine().ingest(files);
  const expected = JSON.stringify(reference.results);
  ok(/^[0-9a-f]{8,}$/.test(reference.run.ledger.checksum), `checksum ${reference.run.ledger.checksum}`);
  for (const order of permutations([0, 1, 2])) {
    const together = createEngine().ingest(order.map(i => files[i]));
    const oneByOne = createEngine();
    let state;
    for (const i of order) state = oneByOne.ingest([files[i]]);
    for (const s of [together, state]) {
      eq(s.run.ledger.checksum, reference.run.ledger.checksum, `order ${order}`);
      eq(s.run.totals, reference.run.totals, `order ${order}`);
      ok(JSON.stringify(s.results) === expected, `order ${order}: results differ`);
      for (const f of s.run.files) eq(f.rowsRead, f.loaded + f.duplicates + f.quarantined);
    }
  }
});

test('importing the whole demo a second time changes nothing but the duplicate count', () => {
  const engine = createEngine(), files = generateDemoFiles();
  const first = engine.ingest(files), second = engine.ingest(files);
  eq(second.run.ledger.checksum, first.run.ledger.checksum);
  ok(JSON.stringify(second.results) === JSON.stringify(first.results), 'results changed on re-import');
  eq(second.run.files.slice(3).map(f => [f.loaded, f.duplicates, f.quarantined]), [[0, 150, 4], [0, 162, 5], [0, 135, 4]]);
  eq(second.run.totals, { rowsRead: 920, loaded: 379, duplicates: 515, quarantined: 26 });
});

test("the v1 'sample data loads' claims hold on the engine's results for the demo", () => {
  const clean = categorizeAll(loadTransactions(generateSampleCSV()));
  const cleanStory = v1Story(clean);
  const cleanInsights = buildInsights(clean, { recurring: detectRecurring(clean), anomalies: detectAnomalies(clean), monthly: monthlyByCategory(clean) });
  for (const seed of SEEDS) {
    const engine = createEngine();
    const { results } = engine.ingest(generateDemoFiles({ seed }));
    const rows = allRows(engine);
    ok(rows.length > 300, `only ${rows.length} transactions`);
    const names = results.recurring.map(r => r.merchant);
    for (const expected of ['netflix', 'spotify stockholm', 'basic fit spain']) ok(names.includes(expected), `missing ${expected} in ${names}`);
    const disney = results.recurring.find(r => r.merchant.startsWith('disney'));
    ok(disney && !disney.active, 'Disney+ should be detected as stopped');
    ok(results.anomalies.some(a => a.description.includes('APPLE STORE')), 'Apple Store purchase should be flagged');
    const other = rows.filter(t => t.category === 'Other').length;
    ok(other / rows.length < 0.05, `${other} uncategorised`);
    // And the dashboard tells the same story as the clean sample did under v1.
    eq(results.insights, cleanInsights, `seed ${seed}`);
    eq(results.recurring.map(r => [r.merchant, r.cadence, r.amount, r.active, r.priceChange]), cleanStory.recurring);
    eq(results.anomalies.map(a => [a.date, a.description, a.amount]), cleanStory.anomalies);
  }
});

test('the engine and v1 agree to the cent on the demo ledger', () => {
  const engine = createEngine();
  const { results } = engine.ingest(generateDemoFiles());
  const txs = allRows(engine).map(({ date, description, amount, merchant, category }) => ({ date, description, amount, merchant, category }));
  eq(txs, categorizeAll(txs.map(({ date, description, amount }) => ({ date, description, amount }))), 'categories and merchants match categorizeAll');
  const s = summarize(txs);
  eq(['income', 'expenses', 'net', 'avgMonthlySpend'].map(k => cents(results.summary[k])), ['income', 'expenses', 'net', 'avgMonthlySpend'].map(k => cents(s[k])));
  eq(cents(results.summary.expenses), 2536550);   // the clean sample's €25,340.27 plus three coffees (4.60 + 4.41 + 16.22)
  eq([results.summary.count, results.summary.months, results.summary.from, results.summary.to], [s.count, s.months, s.from, s.to]);
  const m = monthlyByCategory(txs);
  eq(results.monthly.months, m.months);
  eq(Object.entries(results.monthly.series).map(([k, v]) => [k, v.map(cents)]), Object.entries(m.series).map(([k, v]) => [k, v.map(cents)]));
  eq(results.footers.length, 12);
  eq(cents(results.footers.reduce((a, f) => a + f.spend, 0)), cents(s.expenses));
});
