// The benchmark: v1 (row objects) and the engine (columns) on the same bytes.
//
//   npm run bench                 1k, 10k and 100k rows; rewrites BENCH.md
//   npm run bench -- --full       the same plus 1M rows and a memory-capped 1M pass
//   node bench/run.mjs --sizes=1000,10000 --no-write     quick look, BENCH.md untouched
//
// Rules this script keeps:
//   1. No time is printed until the two implementations have given the same answers,
//      to the cent, on that input. A parity failure exits 1 and writes nothing.
//   2. Each implementation runs in its own child process, so heaps do not mix and an
//      out-of-memory crash is caught and reported as a result.
//   3. BENCH.md is written by this script only. Nobody types numbers into it. What this
//      script cannot measure (a browser, an older version of the project) is kept in
//      bench/measured.md with its date and method, and copied to the end of BENCH.md unchanged.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateDetailed } from './gen.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHILD = path.join(HERE, 'child.mjs');

// ---- Shared with bench/check.mjs ----

/** Write a generated statement to a temp file; returns { file, ...what the generator made }. */
export function writeInput(opts) {
  const { text, ...info } = generateDetailed(opts);
  const file = path.join(os.tmpdir(), `spendscape-bench-${process.pid}-${info.params.rows}-${info.params.refShare}-${info.params.dirtyShare}.csv`);
  fs.writeFileSync(file, text);
  return { file, chars: text.length, ...info };
}

/**
 * Run one implementation in a child process.
 * → { ok: true, timing, answers } | { ok: false, reason, timing? } (timing survives if only
 *   the parity pass died).
 */
export function runChild(impl, file, reps, { heapCapMB } = {}) {
  const flags = ['--expose-gc'];
  if (heapCapMB) flags.push(`--max-old-space-size=${heapCapMB}`);
  const child = spawnSync(process.execPath, [...flags, CHILD, impl, file, String(reps)], { encoding: 'utf8', maxBuffer: 1 << 30 });
  const [timingLine, answersLine] = (child.stdout ?? '').split('\n');
  let timing = null;
  try { timing = JSON.parse(timingLine); } catch { /* the child died before finishing its runs */ }
  if (child.status === 0 && timing && answersLine) return { ok: true, timing, answers: answersLine };
  const stderr = child.stderr ?? '';
  const reason = /heap out of memory|Allocation failed|invalid (string|array) length/i.test(stderr) ? 'ran out of memory'
    : child.signal ? `killed by ${child.signal}`
    : child.error ? child.error.message
    : `exited with status ${child.status}: ${stderr.trim().split('\n').slice(-1)[0] ?? ''}`;
  return { ok: false, reason, timing };
}

/** Compare two answer lines; returns null when equal, else a short description of the first difference. */
export function parityDiff(a, b) {
  if (a === b) return null;
  const x = JSON.parse(a), y = JSON.parse(b);
  for (const key of Object.keys(x)) {
    const p = JSON.stringify(x[key]), q = JSON.stringify(y[key]);
    if (p === q) continue;
    let i = 0;
    while (i < p.length && p[i] === q[i]) i++;
    return `"${key}" differs at character ${i}: v1 …${p.slice(Math.max(0, i - 60), i + 60)}… engine …${q.slice(Math.max(0, i - 60), i + 60)}…`;
  }
  return 'answers differ in their keys';
}

/** What the parity check covered, for the report. */
export function parityFacts(answersLine) {
  const a = JSON.parse(answersLine);
  return { rows: a.rows, distinctDescriptions: a.distinctDescriptions, months: a.monthly[0].length, days: a.daily.length, recurring: a.recurring.length, anomalies: a.anomalies.length };
}

/**
 * v1 and the engine on one generated input. Throws on a parity failure.
 * → { input, v1, engine, parity, speedup } where v1/engine are child results.
 */
export function compare(opts, reps, { heapCapMB, keepFile = false } = {}) {
  const input = writeInput(opts);
  try {
    const v1 = runChild('v1', input.file, reps, { heapCapMB });
    const engine = runChild('engine', input.file, reps, { heapCapMB });
    if (!engine.ok && !engine.timing) throw new Error(`engine did not finish at ${opts.rows} rows: ${engine.reason}`);
    let parity = null;
    if (v1.ok && engine.ok) {
      const diff = parityDiff(v1.answers, engine.answers);
      if (diff) throw new Error(`PARITY FAILURE at ${opts.rows} rows (refShare ${input.params.refShare}): ${diff}`);
      parity = parityFacts(engine.answers);
    }
    const speedup = v1.timing && engine.timing ? v1.timing.totalMs / engine.timing.totalMs : null;
    const { file, ...rest } = input;
    return { input: rest, v1, engine, parity, speedup };
  } finally {
    if (!keepFile) fs.rmSync(input.file, { force: true });
  }
}

/**
 * What an open ledger is asked for after its first import (bench/child.mjs, afterFirstImport):
 * one child process per size. The child checks every answer against an engine that starts
 * from nothing before it prints a time; a failed check throws here.
 */
export function afterImport(opts, reps) {
  const input = writeInput(opts);
  try {
    const child = runChild('after', input.file, reps);
    if (!child.ok || child.answers.trim() !== 'checked') throw new Error(`AFTER-IMPORT FAILURE at ${opts.rows} rows: ${child.reason ?? 'the answers were not checked'}`);
    return { params: input.params, ...child.timing };
  } finally {
    fs.rmSync(input.file, { force: true });
  }
}

export function machine() {
  const cpus = os.cpus();
  return {
    cpu: cpus[0]?.model?.trim() || 'unknown CPU', cores: cpus.length,
    memoryGB: Math.round(os.totalmem() / 2 ** 30), platform: `${os.platform()} ${os.arch()}`, node: process.version,
  };
}

// ---- Report ----
const n0 = x => Math.round(x).toLocaleString('en-US');
const ms = x => (x == null ? 'n/a' : x >= 100 ? n0(x) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
const times = x => (x == null ? 'n/a' : `${x >= 10 ? x.toFixed(0) : x.toFixed(1)}×`);
const mb = x => (x == null ? 'n/a' : x < 1 ? `${Math.round(x * 1024)} KB` : `${x.toFixed(1)} MB`);
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? '---:' : '---')).join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');

function sizeSection(r) {
  const p = r.input.params, v = r.v1.timing, e = r.engine.timing;
  const out = [`### ${n0(r.engine.timing?.rows ?? p.rows)} rows`, ''];
  out.push(`Input: ${n0(r.input.chars)} characters of CSV, ${p.years} years, ${p.households} household${p.households === 1 ? '' : 's'}, ` +
    `\`refShare\` ${p.refShare}, seed ${p.seed}; **${n0(e.counters.distinctDescriptions)} distinct descriptions**, ${n0(e.counters.distinctMerchants)} merchants, ${e.counters.months} months.`, '');
  if (r.parity) {
    out.push(`Parity checked before timing was reported: ${n0(r.parity.rows)} rows, ${r.parity.months} months × categories, ${n0(r.parity.days)} daily totals, ` +
      `${r.parity.recurring} recurring charges and ${n0(r.parity.anomalies)} anomalies, all equal to the cent.`, '');
  } else {
    out.push(`**v1 did not produce answers at this size (${r.v1.reason}), so there is nothing to compare the engine with here.** ` +
      'The engine row below is checked only by its own counters.', '');
  }
  const vAnalyse = v ? v.ms.aggregate + v.ms.detect : null;
  out.push(table(['stage (median ms)', 'v1 rows', 'engine columns', 'ratio'], [
    ['parse', ms(v?.ms.parse), ms(e.ms.parse), times(v ? v.ms.parse / e.ms.parse : null)],
    ['de-dup merge into the ledger', 'not done', ms(e.ms.dedupe), ''],
    ['categorise', ms(v?.ms.categorise), ms(e.ms.categorise), times(v ? v.ms.categorise / e.ms.categorise : null)],
    ['aggregates + recurring + anomalies', ms(vAnalyse), ms(e.ms.aggregate), times(v ? vAnalyse / e.ms.aggregate : null)],
    ['**total, wall clock**', `**${ms(v?.totalMs)}**`, `**${ms(e.totalMs)}**`, `**${times(r.speedup)}**`],
    ['rows per second', v ? n0(v.rowsPerSec) : 'n/a', n0(e.rowsPerSec), ''],
    ['retained after the run', mb(v?.retainedMB), mb(e.retainedMB), v?.retainedMB && e.retainedMB ? times(v.retainedMB / e.retainedMB) : ''],
    ['peak RSS of the process', v ? `${n0(v.maxRssMB)} MB` : 'n/a', `${n0(e.maxRssMB)} MB`, ''],
  ]), '');
  out.push(`Medians of ${e.reps} runs, all in one process per implementation (so later runs are warm). "Retained" is heap plus typed arrays still alive after the last run, input text not counted. ` +
    `The engine's last stage also builds the ${e.counters.footers} monthly footers; its typed-array columns take ${mb(e.counters.columnBytes / 1048576)}.`, '');
  return out.join('\n');
}

function afterSection(after) {
  const line = (label, pick) => [label, ...after.map(a => ms(pick(a)))];
  const [a] = after;
  return [
    '## After the first import', '',
    'What an open ledger is asked for, engine only (v1 has no counterpart: it starts again from the file every time). ' +
    `One run of each per size except where a median is named; ${a.corrections - 20} merchants are corrected at once, then 20 more one at a time, with learning on and then off. ` +
    'Before a time is printed, the engine that took these calls is compared with a new engine given the same files and corrections from nothing: results equal, ledger checksum equal.', '',
    table(['(ms)', ...after.map(x => `${n0(x.rows)} rows`)], [
      line('first import, first call in the process (not warm)', x => x.firstMs),
      line('the same file again, median', x => x.sameFileAgainMs),
      line(`${a.corrections - 20} corrections at once, learning on (reads every distinct description once)`, x => x.teach50Ms),
      line('one more correction, learning on, median of 20', x => x.correctionMs),
      line('one more correction, learning off, median of 20', x => x.correctionLearningOffMs),
      line(`first import with the ${a.corrections} corrections known beforehand (what unlocking a vault replays)`, x => x.replayMs),
      line('of every import: the forecast, median', x => x.forecastMs),
    ]), '',
    'The same file again is recognised by its content and adds a receipt; nothing is merged or computed again, so its cost is hashing the text. ' +
    'A correction recomputes what a category can change (the per-category sums, the categories\' baselines for unusual charges, the insight sentences) and keeps the rest. ' +
    `With learning on, ${after.map(x => `${n0(x.learned.merchants)} merchants (${n0(x.learned.rows)} rows) at ${n0(x.rows)} rows`).join(' and ')} were filed from the corrections.`, '',
  ];
}

function report({ results, sweep, counters, capped, after, measured, full, started }) {
  const m = machine();
  const sizes = results.map(r => n0(r.engine.timing?.rows ?? r.input.params.rows)).join(', ');   // rows actually generated
  const out = [
    '# Benchmark',
    '',
    `> Generated by \`bench/run.mjs\` on ${started.toISOString().slice(0, 10)}. Do not edit by hand: run \`npm run bench${full ? ' -- --full' : ''}\` to regenerate.`,
    '>',
    `> **Sizes in this file: ${sizes} rows.** The 9,999-row run is the one the commands below call "10k": the generator returns one row short at that size.${full ? '' : ' The 1M-row pass is not in this file; it needs `npm run bench -- --full`.'}`,
    '>',
    `> Machine: ${m.cpu}, ${m.cores} cores, ${m.memoryGB} GB, ${m.platform}, Node ${m.node}. Numbers from another machine will differ; the ratios are the point.`,
    '',
    '## What is compared',
    '',
    '- **v1**: the row-object code the project started with, still in `src/` and still the reference: `loadTransactions` → `categorizeAll` → `summarize`, `monthlyByCategory`, `byCategory`, `topMerchants`, `dailySpend` → `detectRecurring` → `detectAnomalies`.',
    '- **engine**: `createEngine().ingest([file])` from `src/engine/`: parse into typed-array columns with a description dictionary, de-dup merge into the ledger, categorise once per distinct description, then every dashboard number, recurring charges, anomalies and the monthly footers from the columns.',
    '',
    'Both get the same generated CSV text (`bench/gen.mjs`, seeded). Before any time is reported the answers are compared: every headline number, every month × category cell, every daily total, the top merchants, and every recurring charge and anomaly with all their fields, rounded to the cent. v1 analyses its rows in the engine\'s canonical order for that comparison, because two of its outputs depend on the order of same-day rows. A mismatch stops the run.',
    '',
    'One person makes somewhere between a few hundred and two thousand bank rows a year (my estimate). At that size both implementations are instant, and the 1,000-row table below is the honest picture of personal use. The larger sizes are a stress test of the design, not a use case.',
    '',
    '## Results',
    '',
    ...results.map(sizeSection),
  ];
  if (sweep?.length) {
    out.push('## Cost follows distinct descriptions, not rows', '',
      `${n0(sweep[0].input.params.rows)} rows each time; only the share of rows carrying a unique reference number changes. ` +
      'v1 runs its regular expressions once per row. The engine runs them once per dictionary entry.', '',
      table(['`refShare`', 'distinct descriptions', 'v1 categorise (ms)', 'engine categorise (ms)', 'v1 total (ms)', 'engine total (ms)', 'total ratio'],
        sweep.map(r => [String(r.input.params.refShare), n0(r.engine.timing.counters.distinctDescriptions), ms(r.v1.timing.ms.categorise), ms(r.engine.timing.ms.categorise), ms(r.v1.timing.totalMs), ms(r.engine.timing.totalMs), times(r.speedup)])), '');
  }
  if (counters) {
    out.push('## Counters', '',
      `One dirty file (${n0(counters.params.rows)} rows asked for, \`dirtyShare\` ${counters.params.dirtyShare}), imported twice into the same engine. These are exact and are asserted, not timed.`, '',
      table(['import', 'rows read', 'loaded', 'duplicates', 'quarantined', 'balances'],
        counters.imports.map((f, i) => [i ? 'same file again' : 'first', n0(f.rowsRead), n0(f.loaded), n0(f.duplicates), n0(f.quarantined), f.rowsRead === f.loaded + f.duplicates + f.quarantined ? 'yes' : '**NO**'])), '',
      `The generator wrote ${n0(counters.good)} good rows and ${n0(counters.dirty)} malformed ones (${Object.entries(counters.dirtyByKind).map(([k, v]) => `${k} ${v}`).join(', ')}); ` +
      `the engine quarantined ${n0(counters.imports[0].quarantined)} (${Object.entries(counters.byReason).map(([k, v]) => `${k} ${v}`).join(', ')}). ` +
      `The ledger checksum was \`${counters.checksum}\` after both imports. ` +
      `A query for one month (${counters.monthQuery.month}) scanned ${n0(counters.monthQuery.rowsScanned)} of ${n0(counters.monthQuery.ledgerRows)} rows, and the ${counters.monthQuery.footers} monthly footers add up to the ledger.`, '');
  }
  if (capped) {
    out.push(`## With the heap capped at ${capped.heapCapMB} MB`, '',
      `The same ${n0(capped.rows)}-row input, one run each, Node started with \`--max-old-space-size=${capped.heapCapMB}\`.`, '',
      table(['', 'result'], [
        ['v1', capped.v1.ok ? `finished in ${ms(capped.v1.timing.totalMs)} ms, peak RSS ${n0(capped.v1.timing.maxRssMB)} MB` : `**${capped.v1.reason}**`],
        ['engine', capped.engine.ok ? `finished in ${ms(capped.engine.timing.totalMs)} ms, peak RSS ${n0(capped.engine.timing.maxRssMB)} MB` : `**${capped.engine.reason}**`],
      ]), '');
  }
  if (after?.length) out.push(...afterSection(after));
  if (measured) out.push(measured.trim(), '');
  out.push('## Reproduce', '', '```bash', 'npm run bench              # 1k, 10k, 100k', 'npm run bench -- --full    # adds 1M rows and the memory-capped pass', 'npm run bench:check        # the CI gate: parity, counters and a ≥2× ratio at 100k', '```', '');
  return out.join('\n');
}

// ---- Counters: one dirty file, imported twice (in this process; nothing is timed) ----
export async function countersRun(opts) {
  const { createEngine } = await import('../src/engine/engine.js');
  const g = generateDetailed(opts);
  const engine = createEngine();
  const checksumAfterFirst = engine.ingest([{ name: 'dirty.csv', text: g.text }]).run.ledger.checksum;
  const state = engine.ingest([{ name: 'dirty.csv', text: g.text }]);
  const [first, second] = state.run.files;
  const fail = msg => { throw new Error(`COUNTER FAILURE: ${msg}`); };
  for (const f of [first, second]) if (f.rowsRead !== f.loaded + f.duplicates + f.quarantined) fail(`receipt does not balance: ${JSON.stringify(f)}`);
  if (first.rowsRead !== g.rowsRead) fail(`rows read ${first.rowsRead}, generator wrote ${g.rowsRead}`);
  if (first.quarantined !== g.dirty) fail(`quarantined ${first.quarantined}, generator wrote ${g.dirty} malformed rows`);
  if (first.loaded !== g.good || first.duplicates !== 0) fail(`first import loaded ${first.loaded} of ${g.good} good rows`);
  if (second.loaded !== 0 || second.duplicates !== g.good) fail(`re-import loaded ${second.loaded} rows`);
  if (state.run.ledger.rows !== g.good) fail(`ledger has ${state.run.ledger.rows} rows`);
  if (!checksumAfterFirst || state.run.ledger.checksum !== checksumAfterFirst) fail('re-import changed the ledger checksum');
  // The quarantine lists each rejected row once however often its file is imported, and its
  // reasons must be exactly the kinds of dirt the generator wrote.
  const byReason = { ...state.run.quarantine.byReason };
  const sameCounts = (x, y) => Object.keys({ ...x, ...y }).every(k => x[k] === y[k]);
  if (state.run.quarantine.total !== g.dirty) fail(`quarantine lists ${state.run.quarantine.total} rows, generator wrote ${g.dirty} malformed rows`);
  if (!sameCounts(byReason, g.dirtyByKind)) fail(`reasons ${JSON.stringify(byReason)} differ from the generator's ${JSON.stringify(g.dirtyByKind)}`);
  // A month filter must read that month's rows and no others: the counter the trace sheet shows.
  const footers = state.results.footers;
  const footer = footers[footers.length >> 1];
  const month = engine.rows({ month: footer.month }, { limit: 1 });
  if (month.total !== footer.rows || month.rowsScanned !== footer.rows) fail(`month ${footer.month}: footer says ${footer.rows} rows, query matched ${month.total} and scanned ${month.rowsScanned}`);
  if (footers.reduce((a, f) => a + f.rows, 0) !== g.good) fail('footer row counts do not add up to the ledger');
  return {
    monthQuery: { month: footer.month, rowsScanned: month.rowsScanned, ledgerRows: g.good, footers: footers.length }, params: g.params, good: g.good, dirty: g.dirty, dirtyByKind: g.dirtyByKind, imports: [first, second], byReason, checksum: state.run.ledger.checksum };
}

// ---- Main ----
async function main() {
  const args = process.argv.slice(2);
  const flag = name => args.includes(`--${name}`);
  const value = (name, fallback) => { const a = args.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : fallback; };
  const full = flag('full');
  const sizes = value('sizes', full ? '1000,10000,100000,1000000' : '1000,10000,100000').split(',').map(Number);
  const refShare = +value('ref-share', 0.2), years = +value('years', 10), seed = +value('seed', 42);
  const heapCapMB = +value('heap-cap', 768);
  const repsFor = rows => +value('reps', rows <= 1000 ? 15 : rows <= 10_000 ? 9 : rows <= 100_000 ? 5 : 3);
  const started = new Date();
  const log = s => process.stdout.write(`${s}\n`);

  const results = [];
  for (const rows of sizes) {
    log(`… ${n0(rows)} rows: running v1 and the engine`);
    const r = compare({ rows, years, seed, refShare }, repsFor(rows));
    if (!r.engine.ok) throw new Error(`engine did not finish at ${rows} rows: ${r.engine.reason}`);
    results.push(r);
    // Only now, with parity established (or v1 dead and reported), is any time shown.
    log(r.parity
      ? `  parity ok (${n0(r.parity.rows)} rows, ${n0(r.parity.anomalies)} anomalies, ${r.parity.recurring} recurring) · v1 ${ms(r.v1.timing.totalMs)} ms · engine ${ms(r.engine.timing.totalMs)} ms · ${times(r.speedup)}`
      : `  v1 ${r.v1.reason}; engine ${ms(r.engine.timing.totalMs)} ms`);
  }

  let sweep = null, counters = null, capped = null, after = null;
  if (!flag('quick')) {
    after = [];
    for (const rows of sizes.filter(size => size >= 100_000)) {
      log(`… after the first import: ${n0(rows)} rows`);
      after.push(afterImport({ rows, years, seed, refShare }, repsFor(rows)));
      const a = after.at(-1);
      log(`  checked · same file again ${ms(a.sameFileAgainMs)} ms · one correction ${ms(a.correctionMs)} ms (learning off ${ms(a.correctionLearningOffMs)}) · replay with corrections ${ms(a.replayMs)} ms`);
    }
    const sweepRows = Math.min(100_000, Math.max(...sizes));
    sweep = [];
    for (const share of [0, 0.2, 0.8]) {
      log(`… cardinality sweep: ${n0(sweepRows)} rows, refShare ${share}`);
      const known = results.find(r => r.input.params.rows === sweepRows && r.input.params.refShare === share && r.parity);
      sweep.push(known ?? compare({ rows: sweepRows, years, seed, refShare: share }, 3));
      const r = sweep.at(-1);
      log(`  parity ok · ${n0(r.engine.timing.counters.distinctDescriptions)} distinct · categorise v1 ${ms(r.v1.timing.ms.categorise)} ms, engine ${ms(r.engine.timing.ms.categorise)} ms`);
    }
    log('… counters: a dirty file imported twice');
    counters = await countersRun({ rows: sweepRows, years, seed, refShare, dirtyShare: 0.01 });
    log(`  ${n0(counters.imports[0].rowsRead)} read = ${n0(counters.imports[0].loaded)} loaded + ${counters.imports[0].duplicates} duplicates + ${n0(counters.imports[0].quarantined)} quarantined; again: ${n0(counters.imports[1].duplicates)} duplicates`);
  }
  if (full) {
    const rows = Math.max(...sizes);
    log(`… ${n0(rows)} rows with the heap capped at ${heapCapMB} MB`);
    const input = writeInput({ rows, years, seed, refShare });
    try {
      capped = { heapCapMB, rows, v1: runChild('v1', input.file, 1, { heapCapMB }), engine: runChild('engine', input.file, 1, { heapCapMB }) };
    } finally { fs.rmSync(input.file, { force: true }); }
    log(`  v1: ${capped.v1.ok ? 'finished' : capped.v1.reason} · engine: ${capped.engine.ok ? 'finished' : capped.engine.reason}`);
  }

  const measuredFile = path.join(HERE, 'measured.md');
  const measured = fs.existsSync(measuredFile) ? fs.readFileSync(measuredFile, 'utf8') : '';
  const text = report({ results, sweep, counters, capped, after, measured, full, started });
  if (flag('no-write')) { log(''); log(text); return; }
  const target = path.resolve(HERE, '..', value('out', 'BENCH.md'));
  fs.writeFileSync(target, text);
  log(`wrote ${path.relative(process.cwd(), target)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
