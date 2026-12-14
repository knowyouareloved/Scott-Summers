// UI helpers suite: the pure functions behind the run strip, the trace sheet and the Range
// (src/ui/). They decide every word and number those surfaces print, so they are tested
// without a DOM; the browser test covers the rendered result.
import { test, eq, ok, close } from './harness.js';
import { stripModel, fmtMs, fmtBytes, describeFormat, quarantineCSV } from '../src/ui/strip.js';
import { traceSummary, moreLabel, rowSource } from '../src/ui/trace.js';
import { ridgePaths, smoothDaily, daysInMonth, ridgeFacts, rangeCaption, labelStep, rangeLabel, rangeMove } from '../src/ui/range.js';
import { barLabels } from '../src/charts.js';
import {
  guardFormula, csvCell, ledgerCSV, receiptsOfCall, failedNotice, emptyImportMessage, hasRows, withQuarantine,
  rereadNotice, readingText,
} from '../src/ui/helpers.js';
import {
  sqlText, monthYear, triggerLabel, kpiCards, monthTrace, segmentTrace, categoryTrace, merchantTrace, dayTrace,
  recurringTrace, anomalyTrace, linearMove, calendarMove, stackMove,
} from '../src/ui/traces.js';
import { clampTipX } from '../src/ui/tooltip.js';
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
  eq(m.quarantine, { total: 0, counted: 0, heading: '0 quarantined rows', shown: 0, reasons: [], rows: [] });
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

test('trace: a day with no rows and a value of zero gets no tick and no sum sentence', () => {
  const empty = traceSummary({ total: 0, sum: 0, rowsScanned: 1 }, 0, { fmtMoney: money, fmtCount, totalRows: 221 });
  eq([empty.check.kind, empty.check.text, empty.line], ['info', '', '0 rows · scanned 1 of 221']);
  // No rows but a value that is not zero is still a mismatch, and a note is still shown.
  eq(traceSummary({ total: 0, sum: 0, rowsScanned: 1 }, 12.5, { fmtMoney: money }).check.kind, 'mismatch');
  eq(traceSummary({ total: 0, sum: 0, rowsScanned: 1 }, 0, { fmtMoney: money, note: 'A formula.' }).check.kind, 'note');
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

test('range: labels carry the year once more than 12 months are shown', () => {
  const labelFor = m => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(m.slice(5)) - 1];
  eq([rangeLabel('2025-12', { labelFor, count: 12 }), rangeLabel('2025-12', { labelFor, count: 13 }), rangeLabel('2017-01', { labelFor, count: 120 })], ['Dec', 'Dec ’25', 'Jan ’17']);
  // 120 months: whichever ridges are visible, no two labels read the same.
  const months = Array.from({ length: 120 }, (_, i) => `${2016 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
  const labels = months.map(m => rangeLabel(m, { labelFor, count: months.length }));
  eq(new Set(labels).size, 120);
});

test('range: arrow keys move the one tab stop, and stop at both ends', () => {
  eq([rangeMove(5, 'ArrowUp', 12), rangeMove(5, 'ArrowLeft', 12), rangeMove(5, 'ArrowDown', 12), rangeMove(5, 'ArrowRight', 12)], [4, 4, 6, 6]);
  eq([rangeMove(5, 'Home', 12), rangeMove(5, 'End', 12)], [0, 11]);
  eq([rangeMove(0, 'ArrowUp', 12), rangeMove(11, 'ArrowDown', 12), rangeMove(5, 'Enter', 12), rangeMove(5, ' ', 12)], [null, null, null, null]);
});

// ---- monthly bars ----
const monthsFrom = (year, month, n) => Array.from({ length: n }, (_, i) => {
  const k = year * 12 + month - 1 + i;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`;
});
const shortMonth = m => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5)) - 1];

test('bars: up to a year of months keeps every three-letter label when there is room', () => {
  eq(barLabels(monthsFrom(2025, 10, 12), { slot: 54, labelFor: shortMonth }).join(' '), 'Oct Nov Dec Jan Feb Mar Apr May Jun Jul Aug Sep');
  eq(barLabels(['2026-03'], { slot: 652, labelFor: () => 'March' }), ['Mar']);
  eq(barLabels([], { slot: 10 }), []);
  // Too narrow for all twelve: every other calendar month, never overlapping.
  eq(barLabels(monthsFrom(2025, 10, 12), { slot: 24, labelFor: shortMonth }).filter(Boolean).join(' '), 'Nov Jan Mar May Jul Sep');
});

test('bars: long histories are thinned to what fits and say which year', () => {
  for (const [n, slot] of [[13, 50], [30, 21], [120, 5.4], [120, 2.4], [300, 2.2]]) {
    const months = monthsFrom(2016, 3, n);
    const labels = barLabels(months, { slot, labelFor: shortMonth });
    eq(labels.length, n);
    const shown = labels.flatMap((l, i) => (l ? [i] : []));
    for (let k = 1; k < shown.length; k++) ok((shown[k] - shown[k - 1]) * slot >= 32, `${n} months, slot ${slot}: labels ${shown[k - 1]} and ${shown[k]} overlap`);
    ok(shown.length >= 2, `${n} months: at least two labels`);
    ok(labels.some(l => /^\d{4}$/.test(l)), `${n} months: a year is printed`);
    for (const i of shown) if (months[i].endsWith('-01')) eq(labels[i], months[i].slice(0, 4), 'January carries the year;');
  }
  const ten = barLabels(monthsFrom(2016, 1, 120), { slot: 5.4, labelFor: shortMonth }).filter(Boolean);
  eq(ten.slice(0, 4), ['2016', 'Jul', '2017', 'Jul']);
  eq(barLabels(monthsFrom(2024, 3, 14), { slot: 46, labelFor: shortMonth }).slice(0, 2), ['2024', 'Apr'], 'the first bar says the year;');
});

// ---- page helpers: CSV downloads ----
test('csv: text that a spreadsheet would run as a formula is neutralised, amounts are not', () => {
  eq(['=1+1', '+SHOP', '-DASH', '@handle', 'LIDL', '', null, ' =x', 42].map(guardFormula), ["'=1+1", "'+SHOP", "'-DASH", "'@handle", 'LIDL', '', '', ' =x', '42']);
  eq([csvCell('a,b'), csvCell('say "hi"'), csvCell('two\nlines'), csvCell('plain')], ['"a,b"', '"say ""hi"""', '"two\nlines"', 'plain']);
  const csv = ledgerCSV([
    { date: '2026-03-01', description: '=HYPERLINK("http://x")', merchant: '@m', category: 'Other', amount: -12.5 },
    { date: '2026-03-05', description: 'SALARY, ACME', merchant: 'Acme', category: 'Income', amount: 2650 },
    { date: '2026-03-06', description: '-REFUND', merchant: 'x', category: 'Other', amount: -0.1 - 0.2 },
  ], ['date', 'description', 'merchant', 'category', 'amount']);
  eq(csv.split('\n'), [
    'date,description,merchant,category,amount',
    `2026-03-01,"'=HYPERLINK(""http://x"")",'@m,Other,-12.50`,
    '2026-03-05,"SALARY, ACME",Acme,Income,2650.00',
    "2026-03-06,'-REFUND,x,Other,-0.30",
  ]);
  eq(ledgerCSV([], ['a', 'amount']), 'a,amount');
  eq(ledgerCSV([{ a: 'x', amount: null }, { a: 'y', amount: 'abc' }], ['a', 'amount']), 'a,amount\nx,\ny,');
});

// ---- page helpers: import messages ----
const receipt = (name, rowsRead, loaded, quarantined, error) => ({ name, rowsRead, loaded, duplicates: 0, quarantined, ...(error ? { error } : {}) });
test('import: "was not imported" looks only at the receipts this call added', () => {
  const run = { files: [receipt('a.csv', 5, 5, 0), receipt('unmappable.csv', 0, 0, 0, 'Could not find a date column.'), receipt('c.csv', 3, 3, 0), receipt('unmappable.csv', 1, 1, 0)] };
  eq(receiptsOfCall(run, 1).map(f => f.name), ['unmappable.csv']);
  eq(failedNotice(run, 1), '', 'a good file is not blamed for an earlier file of the same name;');
  eq(failedNotice(run, 3), 'unmappable.csv was not imported: Could not find a date column.');
  eq([failedNotice(run, 0), failedNotice(undefined, 2), receiptsOfCall({}, 2)], ['', '', []]);
});

test('import: an empty ledger is recognised, and the message says why without inventing numbers', () => {
  eq([hasRows({ ledger: { rows: 0 } }), hasRows({ ledger: { rows: 3 } }), hasRows({}), hasRows(null)], [false, true, false, false]);
  const headerOnly = { files: [receipt('header_only.csv', 0, 0, 0)], ledger: { rows: 0 } };
  eq(emptyImportMessage(headerOnly, 1, fmtCount), 'No rows could be loaded from header_only.csv: the file has a header row but no transactions under it.');
  const allBad = { files: [receipt('all_bad.csv', 2, 0, 2)], ledger: { rows: 0 } };
  eq(emptyImportMessage(allBad, 1, fmtCount), 'No rows could be loaded from all_bad.csv: all 2 rows that were read were set aside. They are listed below with the reason.');
  const one = { files: [receipt('one.csv', 1, 0, 1)] };
  ok(emptyImportMessage(one, 1, fmtCount).includes('the 1 row that was read was set aside. It is listed below'), emptyImportMessage(one, 1, fmtCount));
  const mixed = { files: [receipt('h.csv', 0, 0, 0), receipt('bad.txt', 0, 0, 0, 'no date column')] };
  eq(emptyImportMessage(mixed, 2, fmtCount), 'No rows could be loaded from h.csv: the file has a header row but no transactions under it. bad.txt was not imported: no date column');
  ok(!/\d/.test(emptyImportMessage({ files: [] }, 0)), 'no numbers when there is nothing to count');
});

test('import: "show all" quarantined rows are kept while the quarantine total is unchanged', () => {
  const run = { quarantine: { total: 154, byReason: { bad_date: 154 }, sample: Array(100).fill({ line: 1 }) } };
  const all = { total: 154, rows: Array(154).fill({ line: 1 }) };
  const merged = withQuarantine(run, all);
  eq([merged.quarantine.sample.length, merged.quarantine.total, run.quarantine.sample.length], [154, 154, 100]);
  eq(merged.quarantine.byReason, run.quarantine.byReason);
  eq(withQuarantine({ quarantine: { total: 156, sample: [] } }, all).quarantine.sample.length, 0, 'two more rows were quarantined, so the old list is dropped;');
  eq([withQuarantine(run, null), withQuarantine(null, all), withQuarantine({}, all)], [run, null, {}]);
});

test('csv: the rejected-rows download guards formula-looking cells too', () => {
  const csv = quarantineCSV([{ fileName: 'a.csv', line: 7, reason: 'bad_amount', detail: '"=1+1" is not a number', raw: '=HYPERLINK("http://x"),-5,@x' }, { fileName: '+b.csv', line: 2, reason: 'bad_date', detail: '-', raw: '2026-01-01,x' }]);
  eq(csv.split('\n'), [
    'file,line,reason,detail,raw',
    `"a.csv","7","bad_amount","""=1+1"" is not a number","'=HYPERLINK(""http://x""),-5,@x"`,
    `"'+b.csv","2","bad_date","'-","2026-01-01,x"`,
  ]);
});

// ---- run strip: re-imports and format notes ----
const H = 'Date,Description,Amount';
test('strip: after a re-import the heading gives the distinct rows and the per-import count', () => {
  const file = { name: 'a.csv', text: `${H}\n2026-01-05,A,-1\n2026-01-06,BAD,abc` };
  const engine = createEngine();
  const once = stripModel(engine.ingest([file]).run, { fmtCount });
  eq([once.quarantine.total, once.quarantine.counted, once.quarantine.heading], [1, 1, '1 quarantined row']);
  const twice = stripModel(engine.ingest([file]).run, { fmtCount });
  // The identity line counts the bad row once per import; the list holds it once.
  eq([twice.totals.quarantined, twice.quarantine.total, twice.quarantine.rows.length], [2, 1, 1]);
  eq(twice.quarantine.heading, '1 distinct quarantined row (2 counted across re-imports)');
  ok(twice.balance.ok, 'the identity still balances');
  const many = stripModel({ totals: { rowsRead: 26, quarantined: 26 }, quarantine: { total: 13, sample: [] } }, { fmtCount });
  eq(many.quarantine.heading, '13 distinct quarantined rows (26 counted across re-imports)');
  eq(stripModel(demoRun().run, { fmtCount }).quarantine.heading, '13 quarantined rows', 'no re-import, one number;');
});

test('strip: a file whose format was borrowed carries the note, and the strip counts it', () => {
  const p2 = n => String(n).padStart(2, '0');
  const jan = { name: 'jan.csv', text: [H, ...Array.from({ length: 28 }, (_, i) => `01/${p2(i + 1)}/2026,SHOP ${i},-${i + 1}.00`)].join('\n') };
  const feb = { name: 'feb.csv', text: [H, ...Array.from({ length: 12 }, (_, i) => `02/${p2(i + 1)}/2026,SHOP ${i},-${i + 1}.00`)].join('\n') };
  const m = stripModel(createEngine().ingest([jan, feb]).run, { fmtCount });
  eq(m.files.map(f => f.notes.length), [0, 1]);
  ok(m.files[1].notes[0].includes('month/day/year'), m.files[1].notes[0]);
  eq(m.stages[0].notes.at(-1), { text: '1 format note', warn: true });
});

// ---- page helpers: earlier files read again ----
const reading = (name, dateOrder, decimal = '.', error) => ({ name, format: error ? null : { dateOrder, decimal }, ...(error ? { error } : {}) });
test('re-read: an import that changes how an earlier file is read says which file and how', () => {
  const before = { files: [reading('us-jan.csv', 'mdy'), reading('us-feb.csv', 'mdy')] };
  const after = { files: [reading('us-jan.csv', 'mdy'), reading('us-feb.csv', 'dmy'), reading('eu.csv', 'dmy')] };
  eq(rereadNotice(before, after, 1), 'us-feb.csv was read again as day/month/year after this import; totals changed.');
  // Nothing changed, nothing to compare with, or the "changed" file is one this import added: no notice.
  eq([rereadNotice(before, { files: [...before.files, reading('c.csv', 'dmy')] }, 1), rereadNotice(null, after, 3), rereadNotice(before, after, 2), rereadNotice(undefined, undefined, 1)], ['', '', '', '']);
  const decimal = rereadNotice({ files: [reading('a.csv', 'dmy', '.')] }, { files: [reading('a.csv', 'dmy', ','), reading('b.csv', 'dmy', ',')] }, 1);
  eq(decimal, 'a.csv was read again with a decimal comma after this import; totals changed.');
  const both = rereadNotice({ files: [reading('a.csv', 'dmy', '.')] }, { files: [reading('a.csv', 'mdy', ','), reading('b.csv', 'mdy', ',')] }, 1);
  eq(both, 'a.csv was read again as month/day/year with a decimal comma after this import; totals changed.');
});

test('re-read: several files, a failed file, a renamed slot and the engine\'s own list', () => {
  const before = { files: [reading('a.csv', 'mdy'), reading('b.csv', 'mdy'), reading('c.csv', 'mdy', '.'), reading('bad.csv', '', '', 'no date column'), reading('d.csv', 'mdy')] };
  const after = { files: [reading('a.csv', 'dmy'), reading('b.csv', 'dmy'), reading('c.csv', 'dmy', ','), reading('bad.csv', '', '', 'no date column'), reading('d.csv', 'dmy'), reading('new.csv', 'dmy')] };
  eq(rereadNotice({ files: before.files.slice(0, 2) }, { files: [...after.files.slice(0, 2), reading('new.csv', 'dmy')] }, 1),
    'a.csv (day/month/year) and b.csv (day/month/year) were read again after this import; totals changed.');
  eq(rereadNotice(before, after, 1),
    'a.csv (day/month/year), b.csv (day/month/year) and 2 other earlier files were read again after this import; totals changed.');
  // A receipt is only compared with the same file's earlier receipt.
  eq(rereadNotice({ files: [reading('x.csv', 'mdy')] }, { files: [reading('y.csv', 'dmy'), reading('z.csv', 'dmy')] }, 1), '');
  // When the engine names the files whose reading changed, that list decides.
  const same = { files: [reading('a.csv', 'mdy'), reading('b.csv', 'mdy')] };
  const engineSays = changed => ({ files: [...same.files, reading('n.csv', 'dmy')], reread: { count: 1, changed } });
  eq(rereadNotice(same, engineSays(['b.csv']), 1), 'b.csv was read again after this import; totals changed.');
  eq(rereadNotice(same, engineSays([{ name: 'a.csv' }]), 1), 'a.csv was read again after this import; totals changed.');
  eq(rereadNotice(before, { ...after, reread: { count: 3, changed: [] } }, 1), '', 'read again with the same result: nothing to say;');
  // One file imported twice has two receipts; it is named once, with how its reading changed.
  const twice = { files: [reading('a.csv', 'dmy'), reading('a.csv', 'dmy')] };
  const settled = { files: [reading('a.csv', 'mdy'), reading('a.csv', 'mdy'), reading('b.csv', 'mdy')], reread: { count: 2, changed: ['a.csv'] } };
  eq(rereadNotice(twice, settled, 1), 'a.csv was read again as month/day/year after this import; totals changed.');
});

test('re-read: the engine and the notice agree on the two-bank case', () => {
  const p2 = n => String(n).padStart(2, '0');
  const us = (name, month, days) => ({ name, text: [H, ...Array.from({ length: days }, (_, i) => `${month}/${p2(i + 1)}/2026,US SHOP ${i},-${i + 1}.00`)].join('\n') });
  const eu = { name: 'eu-bank.csv', text: [H, '25/01/2026,EU SHOP,-5.00', '26/01/2026,EU SHOP,-6.00'].join('\n') };
  const engine = createEngine();
  const first = engine.ingest([us('us-bank-jan.csv', '01', 28), us('us-bank-feb-1-12.csv', '02', 12)]).run;
  eq(rereadNotice(null, first, 2), '');
  const second = engine.ingest([eu]).run;
  const notice = rereadNotice(first, second, 1);
  // Whichever way the engine settles the February file, the page reports it exactly when its reading moved.
  const moved = first.files[1].format.dateOrder !== second.files[1].format.dateOrder;
  eq(notice !== '', moved);
  if (moved) ok(notice.startsWith('us-bank-feb-1-12.csv was read again as ') && notice.endsWith('after this import; totals changed.'), notice);
});

test('import: the working text counts the files', () => {
  eq([readingText(1), readingText(3)], ['Reading 1 file…', 'Reading 3 files…']);
});

// ---- trace specs: what each number says when it is opened ----
test('traces: small wording helpers', () => {
  eq([sqlText('Groceries'), sqlText("O'HARE"), sqlText(7)], ["'Groceries'", "'O''HARE'", "'7'"]);
  ok(/^\S+ 2026$/.test(monthYear('2026-03')), monthYear('2026-03'));
  eq(triggerLabel('Income', '€5'), 'Income: €5. Show the rows behind this number.');
});

test('traces: the KPI cards carry a trace for every sum and none for the recurring formula', () => {
  const summary = { income: 3000, expenses: 1200.5, net: 1799.5, months: 2, avgMonthlySpend: 600.25, savingsRate: 0.59983 };
  const recurring = [{ active: true, annualCost: 120 }, { active: false, annualCost: 999 }, { active: true, annualCost: 60 }];
  const cards = kpiCards(summary, recurring, money);
  eq(cards.map(c => [c.label, c.value, c.sub]), [
    ['Income', '€3000.00', '€1500.00 / month'],
    ['Spending', '€1200.50', '€600.25 / month'],
    ['Net saved', '€1799.50', '60.0% savings rate'],
    ['Recurring', '€180.00', '2 active · per year'],
  ]);
  eq(cards.map(c => c.trace?.query), [{ sign: 'in' }, { sign: 'out' }, {}, undefined]);
  eq(cards.map(c => c.trace?.computedAs), ['sum(amount) where amount > 0', 'sum(-amount) where amount < 0', 'sum(amount)', undefined]);
  eq(cards.map(c => c.trace?.value), [3000, 1200.5, 1799.5, undefined]);
  eq([cards[2].tone, kpiCards({ ...summary, net: -1 }, [], money)[2].tone], ['good', 'bad']);
  ok(cards[2].trace.note.startsWith('Net saved is a formula') && !cards[0].trace.note, 'only the formula has a note');
});

test('traces: label, computed-as text and query for each kind of trigger', () => {
  const my = monthYear('2026-03');
  eq(monthTrace('2026-03', { spend: 812.4 }), {
    label: `Spending in ${my}`, value: 812.4,
    computedAs: 'sum(-amount) where amount < 0 and month = 2026-03', query: { month: '2026-03', sign: 'out' },
  });
  const monthly = { months: ['2026-02', '2026-03'], series: { Groceries: [10, 20], "Kids' stuff": [0, 5] } };
  eq(segmentTrace('Groceries', '2026-03', monthly), {
    label: `Groceries in ${my}`, value: 20,
    computedAs: "sum(-amount) where amount < 0 and category = 'Groceries' and month = 2026-03",
    query: { category: 'Groceries', month: '2026-03', sign: 'out' },
  });
  ok(segmentTrace("Kids' stuff", '2026-03', monthly).computedAs.includes("category = 'Kids'' stuff'"), 'quotes are doubled');
  eq(categoryTrace('Travel', 99.5), {
    label: 'Travel · all months', value: 99.5,
    computedAs: "sum(-amount) where amount < 0 and category = 'Travel'", query: { category: 'Travel', sign: 'out' },
  });
  const merchant = merchantTrace({ merchant: 'mercadona', total: 412.3 });
  eq([merchant.label, merchant.value, merchant.computedAs, merchant.query],
    ['Mercadona', 412.3, "sum(-amount) where amount < 0 and merchant = 'mercadona'", { merchant: 'mercadona', sign: 'out' }]);
  eq(dayTrace('2026-03-07', { '2026-03-07': 42.1 }), {
    label: 'Spending on 2026-03-07', value: 42.1,
    computedAs: 'sum(-amount) where amount < 0 and date = 2026-03-07', query: { date: '2026-03-07', sign: 'out' },
  });
  eq(dayTrace('2026-03-08', {}).value, 0, 'a day without spending is zero, not undefined;');
});

test('traces: a recurring charge and an unusual charge explain themselves in a note', () => {
  const r = recurringTrace({ merchant: 'netflix', cadence: 'monthly', amount: 12.99, annualCost: 155.88, ids: [4, 9, 15] });
  eq([r.label, r.value, r.query], ['Netflix · monthly', 12.99, { ids: [4, 9, 15] }]);
  eq(r.computedAs, "latest of the 3 charges where merchant = 'netflix' and amount < 0");
  eq(r.note, 'These 3 charges are the evidence for "monthly". The charge shown is the most recent one, not their sum; per year is that charge × 12.');
  const a = anomalyTrace({ merchant: 'apple store', amount: -1299, id: 77, category: 'Shopping', typical: 45, multiple: 28.9, score: 31.2 }, money);
  eq([a.label, a.value, a.computedAs, a.query], ['Unusual charge · Apple Store', 1299, '-amount where id = 77', { ids: [77] }]);
  eq(a.note, 'Baseline: the median charge at this merchant when it has five or more (otherwise the median for Shopping) is €45.00. This one is 28.9× that, with a robust z-score (median / MAD) of 31.2.');
});

test('traces: on the demo ledger every spec\'s query returns rows that reproduce its value', () => {
  const engine = createEngine();
  const { results } = engine.ingest(generateDemoFiles());
  const reproduces = spec => {
    const found = engine.rows(spec.query, { offset: 0, limit: 1 });
    return Math.abs(Math.round(Math.abs(found.sum) * 100) - Math.round(Math.abs(spec.value) * 100)) === 0;
  };
  const month = results.monthly.months[3];
  const category = results.byCategory[0][0];
  const day = Object.keys(results.daily)[5];
  const specs = [
    ...kpiCards(results.summary, results.recurring, money).flatMap(c => (c.trace ? [c.trace] : [])),
    monthTrace(month, results.footers.find(f => f.month === month)),
    segmentTrace(category, month, results.monthly),
    categoryTrace(category, results.byCategory[0][1]),
    merchantTrace(results.topMerchants[0]),
    dayTrace(day, results.daily),
  ];
  for (const spec of specs) ok(reproduces(spec), `${spec.label}: ${spec.computedAs}`);
  const recurring = recurringTrace(results.recurring[0]);
  eq(engine.rows(recurring.query, { offset: 0, limit: 1 }).total, results.recurring[0].ids.length, 'the evidence rows;');
  const anomaly = anomalyTrace(results.anomalies[0], money);
  ok(reproduces(anomaly), anomaly.label);
});

test('traces: arrow keys inside the charts', () => {
  eq([linearMove(3, 'ArrowRight'), linearMove(3, 'ArrowDown'), linearMove(3, 'ArrowLeft'), linearMove(3, 'ArrowUp')], [4, 4, 2, 2]);
  eq([calendarMove(10, 'ArrowRight'), calendarMove(10, 'ArrowLeft'), calendarMove(10, 'ArrowDown'), calendarMove(10, 'ArrowUp')], [17, 3, 11, 9]);
  // Three months; March has no Travel segment.
  const months = ['2026-01', '2026-02', '2026-03'];
  const marks = [
    { cat: 'Groceries', month: '2026-01' }, { cat: 'Travel', month: '2026-01' },
    { cat: 'Groceries', month: '2026-02' }, { cat: 'Travel', month: '2026-02' },
    { cat: 'Rent', month: '2026-03' }, { cat: 'Groceries', month: '2026-03' },
  ];
  eq([stackMove(marks, months, 2, 'ArrowUp'), stackMove(marks, months, 3, 'ArrowDown')], [3, 2], 'up and down walk the stack;');
  eq([stackMove(marks, months, 0, 'ArrowRight'), stackMove(marks, months, 3, 'ArrowLeft')], [2, 1], 'same category, next month;');
  eq(stackMove(marks, months, 3, 'ArrowRight'), 4, 'no Travel in March: the month\'s first segment;');
  eq([stackMove(marks, months, 0, 'ArrowLeft'), stackMove(marks, months, 5, 'ArrowRight')], [null, null], 'the ends stay put;');
});

test('tooltip: stays inside the window', () => {
  eq([clampTipX(200, 100, 400), clampTipX(10, 100, 400), clampTipX(395, 100, 400)], [200, 58, 342]);
});
