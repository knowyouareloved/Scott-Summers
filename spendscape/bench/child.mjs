// One implementation, one input, one process. bench/run.mjs and bench/check.mjs spawn this
// so that v1 and the engine each get a fresh heap (and so that v1 running out of memory
// on a large input kills this process, not the benchmark).
//
//   node --expose-gc bench/child.mjs <v1|engine|after> <csv file> <reps>
//
// Prints two JSON lines: first the timings, then the answers used for the parity check.
// They are separate so that timings survive if the (untimed) parity pass runs out of memory.
// "after" times what the engine is asked for once a ledger is open (see afterFirstImport);
// its second line is the word "checked", printed only if every answer there held.
import fs from 'node:fs';
import v8 from 'node:v8';
import { loadTransactions } from '../src/csv.js';
import { categorizeAll } from '../src/categorize.js';
import { summarize, monthlyByCategory, byCategory, topMerchants, dailySpend, detectRecurring, detectAnomalies } from '../src/analyze.js';

const [impl, file, repsArg] = process.argv.slice(2);
const reps = Math.max(1, +repsArg || 1);
const text = fs.readFileSync(file, 'utf8');

const MB = 1048576;
const round1 = x => Math.round(x * 10) / 10;
const median = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Retained memory needs a forced collection; without --expose-gc it is simply not reported.
const heap = () => {
  if (typeof globalThis.gc !== 'function') return null;
  globalThis.gc(); globalThis.gc();
  const m = process.memoryUsage();
  return m.heapUsed + m.arrayBuffers;
};

// ---- Answers, in one shape for both implementations ----
// Every number becomes integer hundredths, so "equal" means equal to the cent (and to two
// decimals for the ratios v1 already rounds). Field lists are explicit so the engine's
// extra lineage fields (id, ids, file, line) do not take part.
const c = x => (typeof x === 'number' ? Math.round(x * 100) : x);
const pick = (o, keys) => keys.map(k => c(o[k]));
const SUMMARY = ['income', 'expenses', 'net', 'savingsRate', 'months', 'avgMonthlySpend', 'count', 'from', 'to'];
const RECURRING = ['merchant', 'category', 'cadence', 'amount', 'annualCost', 'occurrences', 'lastDate', 'nextDate', 'active', 'confidence', 'priceChange'];
const ANOMALY = ['date', 'description', 'amount', 'merchant', 'category', 'score', 'typical', 'multiple'];
const answers = r => ({
  summary: pick(r.summary, SUMMARY),
  monthly: [r.monthly.months, Object.entries(r.monthly.series).map(([k, v]) => [k, v.map(c)])],
  byCategory: r.byCategory.map(([k, v]) => [k, c(v)]),
  topMerchants: r.topMerchants.map(m => pick(m, ['merchant', 'category', 'total', 'count'])),
  daily: Object.entries(r.daily).map(([k, v]) => [k, c(v)]),
  recurring: r.recurring.map(x => pick(x, RECURRING)),
  anomalies: r.anomalies.map(x => pick(x, ANOMALY)),
});

const v1Results = txs => ({
  summary: summarize(txs), monthly: monthlyByCategory(txs), byCategory: byCategory(txs),
  topMerchants: topMerchants(txs), daily: dailySpend(txs),
  recurring: detectRecurring(txs), anomalies: detectAnomalies(txs),
});

if (impl === 'after') { await afterFirstImport(); process.exit(0); }

const out = { impl, reps, node: process.version, heapLimitMB: Math.round(v8.getHeapStatistics().heap_size_limit / MB), chars: text.length };
const stages = {};
const timed = (id, fn) => { const t = performance.now(); const r = fn(); (stages[id] ??= []).push(performance.now() - t); return r; };
const totals = [];
const h0 = heap();
let keep, parity;

if (impl === 'v1') {
  // Exactly what the v1 page did on load: parse, categorise, the five dashboard
  // aggregates, then recurring and anomaly detection, all over row objects.
  for (let r = 0; r < reps; r++) {
    keep = null;
    const t0 = performance.now();
    const raw = timed('parse', () => loadTransactions(text));
    const txs = timed('categorise', () => categorizeAll(raw));
    const agg = timed('aggregate', () => ({ summary: summarize(txs), monthly: monthlyByCategory(txs), byCategory: byCategory(txs), topMerchants: topMerchants(txs), daily: dailySpend(txs) }));
    const det = timed('detect', () => ({ recurring: detectRecurring(txs), anomalies: detectAnomalies(txs) }));
    totals.push(performance.now() - t0);
    keep = { raw, txs, agg, det };   // v1's page keeps both row arrays (state.raw and state.txs)
  }
  out.rows = keep.txs.length;
  parity = () => {
    // v1 keeps rows in file order within a day; the engine keeps them in its canonical
    // order (day, description, amount). Two of v1's outputs read "first" and "last"
    // charge, so for a like-for-like comparison v1 analyses the same rows in that order.
    const txs = keep.txs;
    txs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.description < b.description ? -1 : a.description > b.description ? 1 : a.amount - b.amount));
    return { rows: txs.length, distinctDescriptions: new Set(txs.map(t => t.description)).size, ...answers(v1Results(txs)) };
  };
} else {
  const { createEngine } = await import('../src/engine/engine.js');
  let state;
  for (let r = 0; r < reps; r++) {
    keep = null; state = null;
    const engine = createEngine();
    const t0 = performance.now();
    state = engine.ingest([{ name: 'bench.csv', text }]);
    totals.push(performance.now() - t0);
    for (const s of state.run.stages) (stages[s.id] ??= []).push(s.ms);
    keep = { engine, state };
  }
  const { run } = state;
  out.rows = run.ledger.rows;
  out.counters = { ...run.totals, footers: state.results.footers.length, months: run.ledger.months, distinctDescriptions: run.ledger.distinctDescriptions, distinctMerchants: run.ledger.distinctMerchants, columnBytes: run.ledger.columnBytes, checksum: run.ledger.checksum };
  parity = () => ({ rows: run.ledger.rows, distinctDescriptions: run.ledger.distinctDescriptions, ...answers(state.results) });
}

const h1 = heap();
out.ms = Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, round1(median(v))]));
out.totalMs = round1(median(totals));
out.totalMsRuns = totals.map(round1);
out.rowsPerSec = Math.round(out.rows / (median(totals) / 1000));
out.retainedMB = h0 == null ? null : round1((h1 - h0) / MB);   // what stays alive after a run; the input text is not counted
out.maxRssMB = Math.round(process.resourceUsage().maxRSS / 1024);
console.log(JSON.stringify(out));
console.log(JSON.stringify(parity()));

/**
 * What a ledger that is already open is asked for: the same file again, category corrections
 * with learning on and off, and the first import as an unlocked vault replays it (with the
 * corrections known beforehand). Every timed call is checked against an engine that takes no
 * shortcut (a new one, given the same files and corrections from nothing) before a time is printed.
 */
async function afterFirstImport() {
  const { createEngine } = await import('../src/engine/engine.js');
  const { CATEGORY_NAMES } = await import('../src/categorize.js');
  const { parseFile } = await import('../src/engine/ingest.js');
  const { emptyLedger, mergeFile } = await import('../src/engine/ledger.js');
  const { buildBatch } = await import('../src/engine/batch.js');
  const { forecastSpend } = await import('../src/engine/forecast.js');
  const med = xs => Math.round(median(xs) * 10) / 10;
  const time = fn => { const t = performance.now(); const value = fn(); return [value, performance.now() - t]; };
  const input = [{ name: 'bench.csv', text }];
  const fail = what => { console.error(`AFTER-IMPORT CHECK FAILED: ${what}`); process.exit(1); };
  const same = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) fail(what); };

  const engine = createEngine();
  const [first, firstMs] = time(() => engine.ingest(input));
  // 50 merchants to correct at once and 20 more to correct one at a time, each to a category
  // it does not have: the most recent rows' merchants, so the choice follows from the file.
  const merchants = [...new Set(engine.rows({}, { limit: 5000 }).rows.filter(r => r.amount < 0 && r.merchant).map(r => r.merchant))].slice(0, 70);
  const targets = CATEGORY_NAMES.filter(name => name !== 'Income');
  const overrides = Object.fromEntries(merchants.slice(0, 50).map((m, k) => [m, targets[k % targets.length]]));
  const singles = merchants.slice(50);

  const again = [];
  for (let r = 0; r < Math.max(reps, 3); r++) {
    const [state, ms] = time(() => engine.ingest(input));
    again.push(ms);
    if (state.run.ledger.checksum !== first.run.ledger.checksum || state.run.ledger.rows !== first.run.ledger.rows) fail('the same file again changed the ledger');
    same(state.results, first.results, 'the same file again changed a result');
  }

  const [taught, teachMs] = time(() => engine.setOverrides(overrides));
  const on = [], off = [];
  let state = taught;
  singles.forEach((merchant, k) => {
    const [next, ms] = time(() => engine.setOverride(merchant, targets[(k + 3) % targets.length]));
    on.push(ms); state = next;
  });
  const all = { ...overrides, ...Object.fromEntries(singles.map((m, k) => [m, targets[(k + 3) % targets.length]])) };

  // The replay: a new engine told the corrections first, then given the file. It is also the
  // long way to the state the corrected engine must be in now.
  const replayed = createEngine();
  replayed.setOverrides(all);
  const [replay, replayMs] = time(() => replayed.ingest(input));
  same(state.results, replay.results, 'results after the corrections differ from a replay with the same corrections');
  same(state.run.learning, replay.run.learning, 'what was learned differs from the replay');

  engine.setLearning(false);
  singles.forEach((merchant, k) => {
    const [, ms] = time(() => engine.setOverride(merchant, targets[(k + 5) % targets.length]));
    off.push(ms);
  });
  const plain = createEngine();
  plain.setLearning(false);
  plain.setOverrides({ ...overrides, ...Object.fromEntries(singles.map((m, k) => [m, targets[(k + 5) % targets.length]])) });
  same(engine.state().results, plain.ingest(input).results, 'results with learning off differ from a replay');

  // The forecast alone, on the same rows (it is part of the aggregate stage of every import).
  const batch = buildBatch(mergeFile(emptyLedger(), parseFile('bench.csv', text)).ledger);
  const forecast = [];
  for (let r = 0; r < Math.max(reps, 5); r++) forecast.push(time(() => forecastSpend(batch))[1]);

  console.log(JSON.stringify({
    impl, rows: first.run.ledger.rows, corrections: Object.keys(all).length, learned: replay.run.learning,
    firstMs: med([firstMs]), sameFileAgainMs: med(again), teach50Ms: med([teachMs]), correctionMs: med(on),
    correctionLearningOffMs: med(off), replayMs: med([replayMs]), replayStages: Object.fromEntries(replay.run.stages.map(s => [s.id, s.ms])),
    forecastMs: med(forecast), forecastStatus: forecastSpend(batch).status,
  }));
  console.log('checked');
}
