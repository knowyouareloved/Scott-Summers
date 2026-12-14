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

// ---- from the pre-release consultant review ----
// Each test below reproduces one finding and failed before its fix.
import { mapColumns, createFileParser } from '../src/engine/ingest.js';

const centsOf = r => [...r.cents];
const descriptionsOf = r => [...r.desc].map(code => r.dict[code]);
const p2 = v => String(v).padStart(2, '0');

test('"Amount in EUR" is an amount column: "in" and "out" are money words only at the end of a header', () => {
  const eur = parseFile('eur.csv', 'Date,Description,Amount in EUR\n2026-01-15,RENT,-900.00\n2026-01-16,SALARY,2000.00');
  eq([eur.format.layout, centsOf(eur), reasons(eur), eur.format.notes], ['amount', [-90000, 200000], [], []]);
  const usd = parseFile('usd.csv', 'Date,Description,Amount (in USD),Balance (in USD)\n2026-01-15,COFFEE,-4.50,1000.00');
  eq([usd.format.layout, centsOf(usd)], ['amount', [-450]]);
  const roles = h => { const m = mapColumns(h.split(',')); return [m.amount, m.debit, m.credit]; };
  eq(roles('Date,Description,Amount in EUR'), [[2], [], []]);
  eq(roles('Date,Description,Value in GBP,Fee in GBP'), [[2], [], []]);
  eq(roles('Date,Description,Money In,Money Out'), [[], [3], [2]]);
  eq(roles('Date,Description,Paid out,Paid in'), [[], [2], [3]]);
  eq(roles('Date,Description,Out,In'), [[], [2], [3]]);
  eq(roles('Date,Description,In/Out'), [[2], [], []], 'one column for both directions;');
  eq(roles('In Dispute,Date,Description,Out of Pocket,Debit,Credit'), [[], [4], [5]]);
  // with both an amount word and a closing "in"/"out", the pair is still a debit and a credit column
  eq(roles('Date,Description,Amount Out,Amount In'), [[], [2], [3]]);
});

test('a credit column keeps a minus sign that is written in it; a debit column is always money out', () => {
  // a lone "Paid In" column with signed values is a signed amount column under another name
  const paidIn = parseFile('p.csv', 'Date,Description,Paid In\n2026-01-15,RENT,-900.00\n2026-01-16,SALARY,2000.00');
  eq([paidIn.format.layout, centsOf(paidIn), paidIn.format.notes], ['amount', [-90000, 200000], []]);
  eq(parseFile('c.csv', 'Date,Description,Credit\n2026-01-16,SALARY,2000.00').format.layout, 'debit-credit');
  // next to a debit column, a negative credit is money out, and the receipt says how it was read
  const both = parseFile('b.csv', 'Date,Description,Debit,Credit\n2026-01-15,FEE,2.00,\n2026-01-16,PAY,,100.00\n2026-01-17,PAY REVERSED,,-100.00');
  eq([both.format.layout, centsOf(both)], ['debit-credit', [-200, 10000, -10000]]);
  eq(both.format.notes, ['"Credit" holds amounts with a minus sign; they were read as money out']);
  // debit columns: unsigned and signed spellings are both money out (as in v1) ...
  eq(centsOf(parseFile('w.csv', 'Date,Payee,Withdrawal\n2026-01-01,A,12.00\n2026-01-02,B,7.00')), [-1200, -700]);
  const monzo = parseFile('m.csv', 'Date,Payee,Money Out,Money In\n2026-01-01,A,-12.00,\n2026-01-02,B,,7.00');
  eq([centsOf(monzo), monzo.format.notes], [[-1200, 700], []]);
  // ... and a debit column that mixes them is read the same way, with a note
  const mixed = parseFile('x.csv', 'Date,Payee,Withdrawal\n2026-01-01,A,12.00\n2026-01-02,B,-3.00');
  eq(centsOf(mixed), [-1200, -300]);
  eq(mixed.format.notes, ['"Withdrawal" holds amounts with and without a minus sign; all were read as money out']);
  // both columns filled on one row still net out
  eq(centsOf(parseFile('n.csv', 'Date,Details,Debit,Credit\n2026-01-01,Fee and refund,10.00,2.50')), [-750]);
});

test('the description column is probed like the money columns: a constant or mostly empty one yields', () => {
  // a "Memo" that says the same on every row loses to "Name"
  const usBank = 'Date,Transaction,Name,Memo,Amount\n2026-01-15,DEBIT,STARBUCKS STORE 123,Download from usbank.com.,-4.50\n'
    + '2026-01-16,DEBIT,SHELL OIL,Download from usbank.com.,-40.00';
  eq(descriptionsOf(parseFile('usbank.csv', usBank)), ['STARBUCKS STORE 123', 'SHELL OIL']);
  eq(loadTransactions(usBank).map(t => t.description), ['STARBUCKS STORE 123', 'SHELL OIL'], 'v1 agrees;');
  // an empty "Merchant Name" loses to "Transaction Details", also in a one-row file
  const head = 'Date,Amount,Account Number,,Transaction Type,Transaction Details,Balance,Category,Merchant Name';
  eq(descriptionsOf(parseFile('nab1.csv', `${head}\n15/01/2026,-4.50,123456,,EFTPOS DEBIT,STARBUCKS SYDNEY,1000.00,Dining,`)), ['STARBUCKS SYDNEY']);
  // filled on a few rows only is still "mostly empty"
  const nab = [head, ...Array.from({ length: 40 }, (_, i) => `${p2(1 + (i % 28))}/01/2026,-${i + 1}.50,123456,,EFTPOS DEBIT,SHOP ${i} SYDNEY,1000.00,Dining,${i % 5 ? '' : `Shop ${i}`}`)].join('\n');
  const whole = parseFile('nab.csv', nab);
  eq(descriptionsOf(whole).slice(0, 3), ['SHOP 0 SYDNEY', 'SHOP 1 SYDNEY', 'SHOP 2 SYDNEY']);
  // the choice is made on the first 32 records, so chunking cannot change it
  for (const cut of [1, 150, 700, nab.length - 1]) {
    const p = createFileParser('nab.csv'); p.push(nab.slice(0, cut)); p.push(nab.slice(cut));
    eq(descriptionsOf(p.finish()), descriptionsOf(whole), `cut at ${cut};`);
  }
  // nothing to compare against: the best-named column is kept, constant or not
  eq(descriptionsOf(parseFile('one.csv', 'Date,Description,Memo,Amount\n2026-01-15,COFFEE,ref 1,-4.50\n2026-01-16,COFFEE,ref 2,-4.50')), ['ref 1', 'ref 2'],
    'known limit: two rows of one merchant next to a varying memo read the memo;');
  eq(descriptionsOf(parseFile('k.csv', 'Date,Description,Amount\n2026-01-15,COFFEE,-4.50\n2026-01-16,COFFEE,-4.50')), ['COFFEE', 'COFFEE']);
  eq(descriptionsOf(parseFile('e.csv', 'Date,Description,Amount\n2026-01-15,,-4.50')), ['']);
  // a column that only resembles a description name is never promoted over a real one
  eq(descriptionsOf(parseFile('mcc.csv', 'Date,Description,Merchant Category Code,Amount\n2026-01-15,CARD,5411,-4.50\n2026-01-16,CARD,5812,-4.50')), ['CARD', 'CARD']);
  eq(mapColumns('Date,Memo,Name,Merchant Category Code,Amount'.split(',')).descriptions, [1, 2]);
});

test('Spanish in/out column names, and the plain German export', () => {
  const mx = parseFile('mx.csv', 'Fecha,Concepto,Retiros,Depósitos,Saldo\n15/01/2026,OXXO,42.10,,1000.00\n16/01/2026,NOMINA,,2000.00,3000.00');
  eq([centsOf(mx), reasons(mx)], [[-4210, 200000], []]);
  eq(centsOf(parseFile('es.csv', 'Fecha;Concepto;Entradas;Salidas;Saldo\n15/01/2026;MERCADONA;;42,10;1.000,00')), [-4210]);
  eq(centsOf(parseFile('es2.csv', 'Fecha;Concepto;Ingresos;Gastos\n15/01/2026;MERCADONA;;42,10\n16/01/2026;NOMINA;2.000,00;')), [-4210, 200000]);
  const de = parseFile('de.csv', 'Buchungstag;Verwendungszweck;Betrag\n15.01.2026;REWE SAGT DANKE;-42,10\n28.01.2026;MIETE JANUAR;-1.234,56\n30.01.2026;GEHALT;2.650,00');
  eq([de.format.dateOrder, de.format.decimal, de.format.layout, reasons(de), de.format.notes], ['dmy', ',', 'amount', [], []]);
  eq([centsOf(de), descriptionsOf(de), [...de.day].map(iso)],
    [[-4210, -123456, 265000], ['REWE SAGT DANKE', 'MIETE JANUAR', 'GEHALT'], ['2026-01-15', '2026-01-28', '2026-01-30']]);
});

// One file per month in US format; `maxDay` 12 makes a file unable to show its own date order.
const monthFile = (name, month, maxDay, rows = 30) => ({
  name,
  text: [H, ...Array.from({ length: rows }, (_, i) => `${p2(month)}/${p2(1 + (i % maxDay))}/2026,SHOP ${month}-${i},-${i + 1}.25`)].join('\n'),
});
const ledgerOf = s => [s.run.ledger.checksum, s.run.ledger.rows, s.run.ledger.from, s.run.ledger.to];

test('importing the same content again reuses the first import\'s parsed rows; every import is still on the receipt', () => {
  for (const maxDay of [28, 12]) {                              // a decided file and an undecided one
    const e = createEngine(), f = monthFile('jan.csv', 1, maxDay);
    const first = e.ingest([f]);
    let s;
    for (let k = 0; k < 4; k++) s = e.ingest([{ name: f.name, text: f.text.slice() }]);
    eq(ledgerOf(s), ledgerOf(first));
    eq(s.run.files.map(r => [r.file, r.name, r.rowsRead, r.loaded, r.duplicates]), [[0, 'jan.csv', 30, 30, 0], ...[1, 2, 3, 4].map(k => [k, 'jan.csv', 30, 0, 30])]);
    eq(s.run.totals, { rowsRead: 150, loaded: 30, duplicates: 120, quarantined: 0 });
    // one parsed file behind all five receipts: they show the very same format object
    ok(s.run.files.every(r => r.format === s.run.files[0].format), `maxDay ${maxDay}: a re-import kept its own copy of the parsed file`);
    eq(s.run.stages[0], { ...s.run.stages[0], rowsIn: 30, rowsOut: 30 }, 'the parse stage still counts the rows of this call;');
    // same name, other content: its own rows. Same content, other name: its own receipt name.
    const other = e.ingest([{ name: 'jan.csv', text: f.text.replace('SHOP 1-0', 'SHOP 1-X') }, { name: 'copy.csv', text: f.text }]);
    eq(other.run.files.slice(-2).map(r => [r.name, r.loaded, r.duplicates]), [['jan.csv', 1, 29], ['copy.csv', 0, 30]]);
    ok(other.run.files.at(-2).format !== s.run.files[0].format);
    // twice in one call
    const twice = createEngine().ingest([f, f]);
    eq(twice.run.files.map(r => [r.loaded, r.duplicates]), [[30, 0], [0, 30]]);
    ok(twice.run.files[0].format === twice.run.files[1].format);
  }
  // a shared undecided file is re-read once, for all of its receipts, when a later file settles it
  const e = createEngine(), a = monthFile('a.csv', 1, 12);
  e.ingest([a]); e.ingest([a]);
  const settled = e.ingest([monthFile('b.csv', 1, 28)]);
  eq(settled.run.files.map(r => [r.name, r.format.dateOrder, r.loaded, r.duplicates]), [['a.csv', 'mdy', 30, 0], ['a.csv', 'mdy', 0, 30], ['b.csv', 'mdy', 18, 12]]);
  eq(ledgerOf(settled), ledgerOf(createEngine().ingest([monthFile('b.csv', 1, 28), a, a])));
  // reset forgets the shared files as well
  e.reset();
  eq(e.ingest([a]).run.files.map(r => [r.file, r.format.dateOrder, r.loaded]), [[0, 'dmy', 30]]);
});

test('a file is read again only when its reading changes; a note that names its lenders is refreshed without a rebuild', () => {
  // a two-row file from another bank cannot show its date order and borrows it from every decided file
  const tiny = { name: 'tiny.csv', text: 'Posting Date,Payee,Amount\n03/04/2026,COFFEE,-3.50\n05/06/2026,COFFEE,-3.50' };
  const months = [1, 2, 3, 4, 5].map(m => monthFile(`m${m}.csv`, m, 28));
  const e = createEngine();
  const alone = e.ingest([tiny]);
  eq([alone.run.reread, alone.run.files[0].format.dateOrder], [{ count: 0, changed: [] }, 'dmy']);
  const first = e.ingest([months[0]]);
  eq([first.run.reread, first.run.stages[0].reread], [{ count: 1, changed: ['tiny.csv'] }, 1], 'the first decided file settles it;');
  eq(first.run.files[0].format.notes, ['date order month/day/year taken from m1.csv: no date in this file has a day above 12']);
  let s = first;
  for (const f of months.slice(1)) {
    const before = s;
    s = e.ingest([f]);
    eq([s.run.reread, s.run.stages[0].reread], [{ count: 0, changed: [] }, undefined], `${f.name}: nothing about tiny.csv's reading changed;`);
    eq(s.run.stages[1].rowsIn, 30, 'the dedupe stage merged this call\'s rows only;');
    ok(Object.isFrozen(before.run.files[0]) && before.run.files[0].format.notes[0] !== s.run.files[0].format.notes[0], 'the earlier state keeps its own note');
  }
  eq(s.run.files[0].format.notes, ['date order month/day/year taken from m1.csv and 4 other files: no date in this file has a day above 12']);
  ok(Object.isFrozen(s.run.files[0].format.notes));
  // the result is the one a single call gives: ledger, receipts and notes
  const fresh = createEngine().ingest([tiny, ...months]);
  eq(ledgerOf(s), ledgerOf(fresh));
  eq(s.run.files, fresh.run.files);
  eq(s.run.totals, fresh.run.totals);
  // a file whose reading does change is still re-read: a day-first file makes the lenders disagree
  const clash = e.ingest([{ name: 'dmy.csv', text: 'Fecha,Concepto,Importe\n25/01/2026,X,-1.00' }]);
  eq([clash.run.reread, clash.run.files[0].format.dateOrder], [{ count: 1, changed: ['tiny.csv'] }, 'dmy']);
  eq(ledgerOf(clash), ledgerOf(createEngine().ingest([{ name: 'dmy.csv', text: 'Fecha,Concepto,Importe\n25/01/2026,X,-1.00' }, ...months, tiny])));
});

test('run.reread says how many earlier imports were read again and which files changed their reading', () => {
  const e = createEngine(), a = monthFile('a.csv', 1, 12), b = monthFile('b.csv', 1, 28);
  eq(e.state().run.reread, { count: 0, changed: [] });
  e.ingest([a]); e.ingest([a]);
  const settled = e.ingest([b]);
  eq(settled.run.reread, { count: 2, changed: ['a.csv'] }, 'two receipts of one file;');
  eq(settled.run.stages[0].reread, 2);
  eq(e.ingest([b]).run.reread, { count: 0, changed: [] });
  eq(e.setOverride('shop 1-0', 'Travel').run.reread, { count: 0, changed: [] }, 'it describes the last call;');
  eq(e.reset().run.reread, { count: 0, changed: [] });
  ok(Object.isFrozen(settled.run.reread) && Object.isFrozen(settled.run.reread.changed));
  // one call that brings both: the undecided file is read once, under its final reading
  eq(createEngine().ingest([a, b]).run.reread, { count: 0, changed: [] });
});

test('a slice of a typed export without a DEBIT row is read like the whole export once both are imported', () => {
  const head = 'Date,Description,Amount,Type';
  const rows = ['2026-01-05,COFFEE,4.50,DEBIT', '2026-01-06,BANK FEE,2.00,FEE', '2026-01-07,SALARY,2000.00,CREDIT'];
  const whole = { name: 'whole.csv', text: [head, ...rows].join('\n') };
  const slice = { name: 'slice.csv', text: [head, rows[1], rows[2]].join('\n') };
  const view = s => [ledgerOf(s), s.run.quarantine.total, Math.round(s.results.summary.income * 100), Math.round(s.results.summary.expenses * 100)];
  const alone = createEngine().ingest([whole]);
  eq(view(alone), [ledgerOf(alone), 1, 200000, 450]);
  for (const groups of [[[slice, whole]], [[whole, slice]], [[slice], [whole]], [[whole], [slice]]]) {
    const e = createEngine();
    let s;
    for (const g of groups) s = e.ingest(g);
    const label = groups.map(g => g.map(f => f.name).join('+')).join(', then ');
    eq(ledgerOf(s), ledgerOf(alone), `${label}:`);
    const receipt = s.run.files.find(f => f.name === 'slice.csv');
    eq([receipt.format.layout, receipt.rowsRead, receipt.quarantined], ['amount-type', 2, 1], `${label}:`);
    eq(receipt.format.notes, ['amounts take their sign from "Type" as in whole.csv: no row of this file says debit'], `${label}:`);
    eq([s.results.summary.income, s.results.summary.expenses], [2000, 4.5], `${label}:`);
  }
  eq(createEngine().ingest([slice]).run.reread, { count: 0, changed: [] });
  const e = createEngine(); e.ingest([slice]);
  eq(e.ingest([whole]).run.reread, { count: 1, changed: ['slice.csv'] });
  // alone, the slice has nothing to go by and is read as written (a known limit)
  const lone = createEngine().ingest([slice]);
  eq([lone.run.files[0].format.layout, lone.run.files[0].format.notes, lone.results.summary.income], ['amount', [], 2002]);
  // an export whose debits carry their own minus lends "as written": nothing changes, nothing is noted
  const signed = { name: 'signed.csv', text: [head, '2026-02-05,COFFEE,-4.50,DEBIT', '2026-02-07,SALARY,2000.00,CREDIT'].join('\n') };
  const asWritten = createEngine().ingest([slice, signed]);
  eq([asWritten.run.files[0].format.layout, asWritten.run.files[0].format.notes, asWritten.run.reread.count], ['amount', [], 0]);
  // a file with other headers never lends its sign rule
  const otherBank = { name: 'other.csv', text: 'Date,Payee,Amount,Type\n2026-03-05,COFFEE,4.50,DEBIT' };
  eq(createEngine().ingest([slice, otherBank]).run.files[0].format.layout, 'amount');
  // two exports with the same headers that disagree settle nothing, and the receipt says so
  const clash = createEngine().ingest([slice, whole, signed]);
  eq([clash.run.files[0].format.layout, clash.run.files[0].format.notes],
    ['amount', ['amounts read as written: the other files with these headers disagree on whether "Type" gives the sign']]);
});

test('anomalies carry the file and line of their row, like rows() does', () => {
  const lines = [H];
  for (let m = 1; m <= 8; m++) for (let d = 1; d <= 6; d++) lines.push(`2026-${p2(m)}-${p2(d * 4)},CAFE CENTRAL,-${3 + (d % 3)}.50`);
  lines.push('2026-08-27,CAFE CENTRAL,-480.00');
  const e = createEngine();
  e.ingest([{ name: 'first.csv', text: lines.slice(0, 20).join('\n') }]);
  const { results } = e.ingest([{ name: 'second.csv', text: [H, ...lines.slice(20)].join('\n') }]);
  eq(results.anomalies.map(a => [a.description, a.amount, a.file, a.line]), [['CAFE CENTRAL', -480, 'second.csv', 31]]);
  const rows = e.rows({}, { limit: 1e9, order: 'asc' }).rows;
  for (const a of results.anomalies) eq([a.file, a.line], [rows[a.id].file, rows[a.id].line]);
});

test('after a re-import the run gives both quarantine counts: distinct rows, and rows counted once per import', () => {
  const text = [H, '2026-01-02,COFFEE,-3.00', '2026-01-03,WORDS,abc', '2026-02-31,NO SUCH DAY,-1.00'].join('\n');
  const counts = s => [s.run.totals.quarantined, s.run.quarantine.total, s.run.quarantine.sample.length, s.run.quarantine.byReason];
  const e = createEngine();
  const once = e.ingest([{ name: 'bank.csv', text }]);
  eq(counts(once), [2, 2, 2, { bad_amount: 1, impossible_date: 1 }]);
  // the same content again: read and counted again on its receipt, listed once
  const twice = e.ingest([{ name: 'bank.csv', text }]);
  eq(counts(twice), [4, 2, 2, { bad_amount: 1, impossible_date: 1 }]);
  eq(twice.run.files.map(f => [f.rowsRead, f.loaded, f.duplicates, f.quarantined]), [[3, 1, 0, 2], [3, 0, 1, 2]]);
  eq(e.quarantine(0, 10).total, 2);
  // another export under the same name is another file: its rejected rows are its own, even
  // one that sits on the same line with the same text
  const other = [H, '2026-03-02,TEA,-2.00', '2026-01-03,WORDS,abc'].join('\n');
  const third = e.ingest([{ name: 'bank.csv', text: other }]);
  eq(counts(third), [5, 3, 3, { bad_amount: 2, impossible_date: 1 }]);
  eq(third.run.quarantine.sample.map(q => [q.file, q.fileName, q.line, q.reason]),
    [[0, 'bank.csv', 3, 'bad_amount'], [0, 'bank.csv', 4, 'impossible_date'], [2, 'bank.csv', 3, 'bad_amount']]);
  // any order and grouping of the same imports gives the same two counts
  const files = [{ name: 'bank.csv', text }, { name: 'bank.csv', text: other }, { name: 'bank.csv', text }];
  eq(counts(createEngine().ingest(files)).slice(0, 2), [5, 3]);
  eq(counts(createEngine().ingest([...files].reverse())).slice(0, 2), [5, 3]);
});
