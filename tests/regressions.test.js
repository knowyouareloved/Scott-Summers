// Regression suite from the mutation review: each test here kills a small, plausible bug
// that the other suites let through when it was planted in src/engine/ by hand.
import { test, eq, ok } from './harness.js';
import { parseFile } from '../src/engine/ingest.js';
import { emptyLedger, mergeFile } from '../src/engine/ledger.js';
import { createEngine } from '../src/engine/engine.js';
import { loadTransactions } from '../src/csv.js';

const H = 'Date,Description,Amount';
const iso = d => new Date(d * 864e5).toISOString().slice(0, 10);
const reasons = r => r.quarantined.map(q => `${q.line}:${q.reason}`);
const file = (name, ...rows) => parseFile(name, [H, ...rows].join('\n'));

test('same day and description, amounts in either file order, give one ledger', () => {
  const a = file('a', '2026-01-01,AAA,-1.00', '2026-01-02,CAFE,-3.00', '2026-01-02,CAFE,-5.00');
  const b = file('b', '2026-01-01,AAA,-1.00', '2026-01-02,CAFE,-5.00', '2026-01-02,CAFE,-3.00');
  const la = mergeFile(emptyLedger(), a).ledger, lb = mergeFile(emptyLedger(), b).ledger;
  eq(la.checksum, lb.checksum);
  eq([...la.cents], [...lb.cents]);
  const ab = mergeFile(la, b);
  eq([ab.ledger.n, ab.receipt.duplicates], [3, 3]);
});

test('calendar: every month length, day 0 and month 0', () => {
  const bad = ['2026-01-32', '2026-03-32', '2026-04-31', '2026-05-32', '2026-06-31', '2026-07-32', '2026-08-32', '2026-09-31', '2026-10-32', '2026-11-31', '2026-12-32', '2026-00-10', '2026-05-00'];
  const good = ['2026-01-31', '2026-04-30', '2026-09-30', '2026-12-31'];
  const r = file('c', ...bad.map(d => `${d},x,-1`), ...good.map(d => `${d},x,-1`));
  eq(r.quarantined.map(q => q.reason), bad.map(() => 'impossible_date'));
  eq([...r.day].map(iso), good);
});

test('leap years: 2000 and 2024 are, 1900 and 2100 are not', () => {
  const r = file('l', '2000-02-29,a,-1', '1900-02-29,b,-1', '2100-02-29,c,-1', '2024-02-29,d,-1');
  eq(reasons(r), ['3:impossible_date', '4:impossible_date']);
  eq([...r.day].map(iso), ['2000-02-29', '2024-02-29']);
});

test('divergence: years outside 1900-2199 are bad_date; v1 loads them', () => {
  const rows = ['1899-12-31,a,-1', '2200-01-01,b,-1', '0203-01-01,c,-1', '1900-01-01,d,-1', '2199-12-31,e,-1'];
  eq(loadTransactions([H, ...rows].join('\n')).length, 5, 'v1 accepts all five;');
  const r = file('y', ...rows);
  eq(reasons(r), ['2:bad_date', '3:bad_date', '4:bad_date']);
  eq(r.n, 2);
});

test('descriptions are trimmed, so padded exports de-duplicate', () => {
  const a = file('a', '2026-01-02,CAFE,-3.00'), b = file('b', '2026-01-02,  CAFE  ,-3.00', '2026-01-02," CAFE",-3.00');
  const m = mergeFile(mergeFile(emptyLedger(), a).ledger, b);
  eq(b.dict, ['CAFE']);
  eq([m.ledger.n, m.receipt.duplicates], [2, 1]);
});

test('a lifted override stays lifted after the next import', () => {
  const e = createEngine();
  e.ingest([{ name: 'a', text: [H, '2026-01-02,MERCADONA MADRID,-3.00'].join('\n') }]);
  e.setOverride('mercadona madrid', 'Travel');
  e.setOverride('mercadona madrid', null);
  e.ingest([{ name: 'b', text: [H, '2026-01-03,MERCADONA MADRID,-4.00'].join('\n') }]);
  eq(e.rows({}, {}).rows.map(r => r.category), ['Groceries', 'Groceries']);
});

test('quarantine counts by reason cover every rejected row, not only the 100-row sample', () => {
  const lines = [H];
  for (let i = 0; i < 150; i++) lines.push(`2026-01-02,ZERO ${i},0.00`);
  for (let i = 0; i < 30; i++) lines.push(`2026-01-02,WORDS ${i},abc`);
  lines.push('2026-01-02,OK,-1');
  const { run } = createEngine().ingest([{ name: 'q', text: lines.join('\n') }]);
  eq(run.quarantine.byReason, { zero_amount: 150, bad_amount: 30 });
  eq([run.quarantine.total, run.quarantine.sample.length], [180, 100]);
});

test('a top merchant shows the category of its first expense row', () => {
  const e = createEngine();
  const s = e.ingest([{ name: 'k', text: [H, '2026-01-01,ACME SHOP MADRID,-50.00', '2026-01-02,ACME SHOP MADRID UBER,-60.00'].join('\n') }]);
  const rows = e.rows({}, { order: 'asc' }).rows;
  eq(rows[0].merchant, rows[1].merchant);
  ok(rows[0].category !== rows[1].category, 'the fixture needs one merchant key in two categories');
  eq(s.results.topMerchants[0].category, rows[0].category);
});

test('format votes: date-order ties go day-first, equal year-first shapes go year-first, equal decimal votes go to the point', () => {
  eq(file('t', '13/02/2026,a,-1', '02/13/2026,b,-1', '03/04/2026,c,-1').format.dateOrder, 'dmy');
  eq(parseFile('f', 'Date;Description;Amount\n2026-01-01;a;1.234,56\n2026-01-02;b;1,234.56').format.decimal, '.');
  eq(file('s', '2026-01-05,a,-1', '05/01/2026,b,-1').format.dateOrder, 'ymd');
});

test('amount and date shapes at their boundaries', () => {
  eq(reasons(file('d', '123/03/2026,a,-1', '01/03/2026,b,-1')), ['2:bad_date'], 'a three-digit first date part is not a calendar error;');
  const z = parseFile('z', 'Date;Description;Amount\n2026-01-01;a;0,500\n2026-01-02;b;0,250');
  eq([[...z.cents], z.format.decimal], [[50, 25], ','], '"0,500" cannot be a thousands group;');
});
