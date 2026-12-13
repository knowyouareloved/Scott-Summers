// UI helpers suite: the pure functions behind the run strip, the trace sheet and the Range
// (src/ui/). They decide every word and number those surfaces print, so they are tested
// without a DOM; the browser test covers the rendered result.
import { test, eq, ok, close } from './harness.js';
import { stripModel, fmtMs, fmtBytes, describeFormat, quarantineCSV } from '../src/ui/strip.js';
import { traceSummary, moreLabel, rowSource } from '../src/ui/trace.js';
import { ridgePaths, smoothDaily, daysInMonth, ridgeFacts, rangeCaption, labelStep } from '../src/ui/range.js';
import { createEngine } from '../src/engine/engine.js';
import { generateDemoFiles, DEMO_EXPECTED } from '../src/demo.js';

const demoRun = () => createEngine().ingest(generateDemoFiles());
const fmtCount = n => String(n);

// ---- run strip ----
test('strip: the demo run prints the receipt the demo predicts, and it balances', () => {
  const { run } = demoRun();
  const m = stripModel(run, { fmtCount, mode: 'worker' });
  eq(m.totals, { rowsRead: DEMO_EXPECTED.rowsRead, loaded: DEMO_EXPECTED.loaded, duplicates: DEMO_EXPECTED.duplicates, quarantined: DEMO_EXPECTED.quarantined });
  ok(m.balance.ok && m.balance.diff === 0, 'balance');
  eq(m.balance.text, '460 rows read = 379 loaded + 68 duplicates + 13 quarantined');
  eq(m.flags, { quarantined: true, duplicates: true, unbalanced: false, fileErrors: false });
  eq(m.stages.map(s => s.id), ['parse', 'dedupe', 'categorise', 'aggregate']);
  eq(m.stages.map(s => s.count), [460, 379, 379, 12]);
  eq(m.files.map(f => [f.rowsRead, f.loaded, f.duplicates, f.quarantined, f.balanced]),
    DEMO_EXPECTED.files.map(f => [f.rowsRead, f.loaded, f.duplicates, f.quarantined, true]));
  eq(m.where, 'on this device · in a worker');
  ok(/^[0-9a-f]{16}$/.test(m.checksum), 'checksum shown');
});

test('strip: a run whose counts do not add up is flagged, never shown as balanced', () => {
  const { run } = demoRun();
  const broken = { ...run, totals: { ...run.totals, loaded: run.totals.loaded - 2 } };
  const m = stripModel(broken, { fmtCount });
  eq([m.balance.ok, m.balance.diff, m.flags.unbalanced], [false, 2, true]);
  ok(m.summary.endsWith('The counts do not balance.'), m.summary);
  const file = { ...run.files[0], duplicates: run.files[0].duplicates + 1 };
  eq(stripModel({ ...run, files: [file] }, { fmtCount }).files[0].balanced, false);
});

test('strip: zero duplicates and zero quarantined are printed but not highlighted', () => {
  const clean = createEngine().ingest([{ name: 'a.csv', text: 'Date,Description,Amount\n2026-01-02,LIDL,-5.00' }]).run;
  const m = stripModel(clean, { fmtCount, mode: 'in-process' });
  eq(m.flags.quarantined || m.flags.duplicates, false);
  eq(m.stages[0].notes, [{ text: '1 file' }, { text: '0 quarantined', warn: false }]);
  eq(m.stages[1].notes, [{ text: '0 duplicates', warn: false }]);
  eq(m.where, 'on this device · in-process');
  eq(m.quarantine, { total: 0, shown: 0, reasons: [], rows: [] });
});

test('strip: ribbon shares are each stage\'s part of the time and sum to exactly 100', () => {
  for (const ms of [[5.9, 3.2, 1.3, 8.2], [1, 1, 1, 1], [0.01, 0, 33.33, 0.02], [7, 0, 0, 0]]) {
    const run = { stages: ['parse', 'dedupe', 'categorise', 'aggregate'].map((id, i) => ({ id, ms: ms[i] })) };
    const ribbon = stripModel(run).ribbon;
    close(ribbon.reduce((a, r) => a + r.pct, 0), 100, 1e-9);
    const total = ms.reduce((a, b) => a + b, 0);
    ribbon.forEach((r, i) => close(r.pct, (ms[i] / total) * 100, 0.11));
  }
  eq(stripModel({ stages: [] }).ribbon, [], 'no timings, no ribbon;');
});

test('strip: quarantine rows say where, what and why; a failed file keeps its error', () => {
  const { run } = demoRun();
  const m = stripModel(run, { fmtCount });
  eq(m.quarantine.total, 13);
  eq(m.quarantine.reasons.reduce((a, r) => a + r.count, 0), 13, 'reason chips add up;');
  for (const r of m.quarantine.rows) {
    ok(/\.csv:\d+$/.test(r.where), `where: ${r.where}`);
    ok(r.raw.length > 0 && r.reason.length > 0, 'raw text and a reason');
  }
  const failed = stripModel({ files: [{ name: 'notes.txt', error: 'Could not find a date column.', rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0 }] });
  eq([failed.files[0].error, failed.flags.fileErrors, failed.loadedFiles], ['Could not find a date column.', true, 0]);
});

test('strip: an empty or missing run renders as zeros instead of throwing', () => {
  for (const run of [undefined, null, {}]) {
    const m = stripModel(run);
    eq([m.totals.rowsRead, m.balance.ok, m.fileCount, m.checksum], [0, true, 0, '']);
  }
});

test('strip: small formatters', () => {
  eq([fmtMs(0.01), fmtMs(0.4), fmtMs(7.31), fmtMs(41.4), fmtMs(1240)], ['<0.1 ms', '0.4 ms', '7.3 ms', '41 ms', '1.24 s']);
  eq([fmtBytes(512), fmtBytes(10650), fmtBytes(3 * 1024 * 1024)], ['512 B', '10.4 KB', '3.0 MB']);
  eq(describeFormat({ delimiter: ';', dateOrder: 'dmy', decimal: ',', layout: 'debit-credit' }), 'semicolon · day/month/year · decimal comma · debit and credit columns');
  eq(describeFormat(null), '');
  eq(quarantineCSV([{ fileName: 'a.csv', line: 3, reason: 'bad_amount', detail: '"n/d" is not a number', raw: '1;x;n/d' }]),
    'file,line,reason,detail,raw\n"a.csv","3","bad_amount","""n/d"" is not a number","1;x;n/d"');
});

// ---- trace sheet ----
const money = n => `€${n.toFixed(2)}`;
test('trace: a value that its rows reproduce gets a tick, sign-insensitive and to the cent', () => {
  const spend = traceSummary({ total: 361, sum: -25365.5, rowsScanned: 379 }, 25365.5, { fmtMoney: money, fmtCount, totalRows: 379 });
  eq(spend.line, '361 rows · scanned 379 of 379');
  eq(spend.check.kind, 'match');
  ok(spend.check.text.includes('shown as a positive number'), spend.check.text);
  const income = traceSummary({ total: 1, sum: 2650, rowsScanned: 1 }, 2650, { fmtMoney: money, fmtCount });
  eq([income.check.kind, income.line], ['match', '1 row · scanned 1 row']);
  ok(income.check.text.startsWith('✓ This row is'), income.check.text);
});

test('trace: a value its rows do not reproduce is called out; one cent is enough', () => {
  const off = traceSummary({ total: 2, sum: -10.01, rowsScanned: 2 }, 10, { fmtMoney: money, fmtCount });
  eq(off.check.kind, 'mismatch');
  ok(off.check.text.includes('does not reproduce'), off.check.text);
  eq(traceSummary({ total: 2, sum: -10.004, rowsScanned: 2 }, 10, { fmtMoney: money }).check.kind, 'match', 'sub-cent float noise is not a mismatch;');
});

test('trace: formulas and non-numeric values get a note or plain info, never a tick', () => {
  const noted = traceSummary({ total: 379, sum: 6580.9, rowsScanned: 379 }, 6580.9, { fmtMoney: money, note: 'Net saved is income minus spending.' });
  eq(noted.check.kind, 'note');
  ok(noted.check.text.startsWith('Net saved is income minus spending.'), noted.check.text);
  eq(traceSummary({ total: 3, sum: -9, rowsScanned: 3 }, '20.7%', { fmtMoney: money }).check.kind, 'info');
  eq(traceSummary(undefined, undefined).line, '0 rows');
});

test('trace: paging label and row source', () => {
  eq(moreLabel(50, 361, 50, fmtCount), 'Show 50 more · 50 of 361 shown');
  eq(moreLabel(350, 361, 50, fmtCount), 'Show 11 more · 350 of 361 shown');
  eq(moreLabel(361, 361), '');
  eq([rowSource({ file: 'card.csv', line: 212 }), rowSource({ file: 'card.csv' }), rowSource(null)], ['card.csv:212', '', '']);
});

// ---- the Range ----
const footersOf = () => demoRun().results.footers;
test('range: smoothing spreads a day over its neighbours and never creates or loses spend', () => {
  for (const f of footersOf()) {
    const days = daysInMonth(f.month), s = smoothDaily(f.daily, days);
    close(s.reduce((a, b) => a + b, 0), f.daily.reduce((a, b) => a + b, 0), 1e-6);
    for (let d = days; d < 31; d++) eq(s[d], 0, `${f.month}: spend drawn on day ${d + 1}, which does not exist;`);
  }
  eq(smoothDaily([100, 0, 0], 3).slice(0, 3), [75, 25, 0], 'the first day keeps the quarter that would fall outside the month;');
  eq([daysInMonth('2026-02'), daysInMonth('2024-02'), daysInMonth('2026-04'), daysInMonth('2026-12')], [28, 29, 30, 31]);
});

test('range: one ridge per footer, oldest first, every point inside the plot', () => {
  const footers = footersOf(), W = 720, H = 150;
  const geo = ridgePaths([...footers].reverse(), { width: W, height: H });
  eq(geo.ridges.map(r => r.month), footers.map(f => f.month).sort(), 'paint order is back to front;');
  eq([geo.ridges[0].depth, geo.ridges.at(-1).depth], [0, 1]);
  for (const r of geo.ridges) {
    const nums = r.line.match(/-?\d+(\.\d+)?/g).map(Number);
    for (let i = 0; i < nums.length; i += 2) {
      ok(nums[i] >= 0 && nums[i] <= W, `${r.month}: x ${nums[i]} outside the plot`);
      ok(nums[i + 1] >= 0 && nums[i + 1] <= H, `${r.month}: y ${nums[i + 1]} outside the plot`);
    }
    ok(r.mask.endsWith(`L0,${H}Z`), 'the mask runs to the bottom of the plot');
  }
  const baselines = geo.ridges.map(r => r.baseline);
  eq(baselines, [...baselines].sort((a, b) => a - b), 'nearer ridges sit lower;');
});

test('range: no footers, one footer, and a month with no spending all draw', () => {
  eq(ridgePaths([]).ridges, []);
  eq(ridgePaths(undefined).ridges, []);
  const one = ridgePaths([{ month: '2026-03', daily: Array(31).fill(0).map((_, i) => (i === 4 ? 80 : 0)) }], { height: 100 });
  eq([one.ridges.length, one.ridges[0].depth, one.pitch], [1, 1, 0]);
  const flat = ridgePaths([{ month: '2026-03', daily: Array(31).fill(0) }]);
  ok(!flat.ridges[0].line.includes('NaN'), flat.ridges[0].line);
});

test('range: tooltip facts and the caption come straight from the footer', () => {
  const f = { month: '2026-03', rows: 31, spend: 3128.4, daily: Array(31).fill(0).map((_, i) => (i === 21 ? 1299 : i === 0 ? 970 : 0)) };
  const facts = ridgeFacts(f, { fmt: money, labelFor: () => 'March', fmtCount });
  eq(facts.text, 'March 2026 · 31 rows · €3128.40 spent · biggest day the 22nd, €1299.00');
  eq([facts.peakDay, facts.peakValue], [22, 1299]);
  ok(ridgeFacts({ month: '2026-04', rows: 0, spend: 0, daily: [] }, { fmt: money }).text.endsWith('no spending'), 'empty month');
  eq([rangeCaption(12), rangeCaption(1)], ['drawn from 12 monthly footers · 0 rows read', 'drawn from 1 monthly footer · 0 rows read']);
  eq([labelStep(6), labelStep(14), labelStep(0)], [3, 1, 1]);
});
