// The CI gate: `npm run bench:check`.
//
// At 100k generated rows it asserts, in this order:
//   1. parity: v1 and the engine give the same answers to the cent on the same bytes;
//   2. counters: receipts balance, a dirty file quarantines exactly the rows the generator
//      spoiled, importing it again loads nothing, a month query scans only that month;
//   3. shortcuts: after the same file again, 70 category corrections and a turn of the learning
//      switch, the engine's results equal those of a new engine given everything from nothing;
//   4. ratio: the engine's total is at least 2× faster than v1's (between 3× and 4× measured), each a median of 5 runs.
// There is no absolute millisecond threshold anywhere: shared CI runners are too noisy
// for one, and a ratio measured on the same machine in the same minute is not.
import { compare, countersRun, afterImport } from './run.mjs';

const arg = (name, fallback) => { const a = process.argv.find(x => x.startsWith(`--${name}=`)); return a ? +a.slice(name.length + 3) : fallback; };
const rows = arg('rows', 100_000), reps = arg('reps', 5), minRatio = arg('min-ratio', 2);
const n0 = x => Math.round(x).toLocaleString('en-US');
let failed = false;
const check = (ok, label) => { console.log(`${ok ? '✓' : '✗'} ${label}`); if (!ok) failed = true; };

try {
  const r = compare({ rows }, reps);   // throws on a parity failure
  check(r.v1.ok && r.engine.ok && r.parity !== null, `both implementations finished at ${n0(rows)} rows`);
  if (r.parity) {
    check(true, `parity to the cent: ${n0(r.parity.rows)} rows, ${n0(r.parity.distinctDescriptions)} distinct descriptions, ${r.parity.months} months, ${n0(r.parity.days)} days, ${r.parity.recurring} recurring, ${n0(r.parity.anomalies)} anomalies`);
    const c = r.engine.timing.counters;
    check(c.rowsRead === r.input.rowsRead && c.loaded === r.input.good && c.duplicates === 0 && c.quarantined === 0,
      `clean file: ${n0(c.rowsRead)} read = ${n0(c.loaded)} loaded + ${c.duplicates} duplicates + ${c.quarantined} quarantined`);
    check(c.footers === c.months, `${c.footers} monthly footers for ${c.months} months`);
  }

  const k = await countersRun({ rows, dirtyShare: 0.01 });   // throws on a counter failure
  const [first, again] = k.imports;
  check(true, `dirty file: ${n0(first.rowsRead)} read = ${n0(first.loaded)} loaded + ${first.duplicates} duplicates + ${n0(first.quarantined)} quarantined (generator spoiled ${n0(k.dirty)})`);
  check(true, `same file again: ${again.loaded} loaded, ${n0(again.duplicates)} duplicates, checksum unchanged`);
  check(true, `month query ${k.monthQuery.month}: scanned ${n0(k.monthQuery.rowsScanned)} of ${n0(k.monthQuery.ledgerRows)} rows`);

  const a = afterImport({ rows }, 3);   // throws if a shortcut gave another answer than the long way
  check(true, `after the first import: the same file again (${a.sameFileAgainMs} ms), ${a.corrections} corrections (${a.correctionMs} ms each, learning on) and learning off all leave what a new engine computes from nothing`);

  if (r.speedup != null) {
    check(r.speedup >= minRatio, `engine total is ${r.speedup.toFixed(1)}× faster than v1 (median of ${reps}; required ≥ ${minRatio}×)`);
  }
} catch (e) {
  check(false, e.message);
}
process.exit(failed ? 1 : 0);
