// Tests that exist because a mutation run found the gap (tools/mutate.mjs, docs/DESIGN.md
// "How correctness is checked"). Each one pins a behaviour that some small edit to the engine
// used to change without any test failing; each was seen to fail with that edit planted and
// to pass again without it. They are grouped by the module the edit was in.
import { test, eq, ok, throws } from './harness.js';
import { parseFile, scanFile, createFileParser } from '../src/engine/ingest.js';
import { mapColumns } from '../src/engine/columns.js';
import { createEngine } from '../src/engine/engine.js';
import { textHash } from '../src/engine/ledger.js';
import { generateDemoFiles } from '../src/demo.js';

const iso = day => new Date(day * 86_400_000).toISOString().slice(0, 10);
const HEAD = 'Date,Description,Amount\n';
const read = (text, hints = { currentYear: 2026 }) => parseFile('t.csv', text, hints);
/** Accepted rows as [date, description, cents]. */
const rows = r => Array.from({ length: r.n }, (_, i) => [iso(r.day[i]), r.dict[r.desc[i]], r.cents[i]]);
/** Quarantined rows as "line:reason". */
const refused = r => r.quarantined.map(q => `${q.line}:${q.reason}`);
/** One amount cell → its cents, or the reason it was refused. */
const quote = cell => `"${cell.replace(/"/g, '""')}"`;
const amount = cell => {
  const r = read(`${HEAD}2026-01-05,A,${quote(cell)}\n2026-01-06,ANCHOR,-1`);
  return r.n === 2 ? r.cents[0] : r.quarantined[0].reason;
};
/** One date cell → its ISO date, or the reason it was refused. */
const date = (cell, hints) => {
  const r = read(`${HEAD}${quote(cell)},A,-5`, hints);
  return r.n === 1 ? iso(r.day[0]) : r.quarantined[0].reason;
};
const engineWith = (...files) => {
  const engine = createEngine({ currentYear: 2026 });
  const state = engine.ingest(files.map(([name, text]) => ({ name, text })));
  return { engine, state };
};

// ---------- descriptions ----------

test('a description is trimmed at both ends, so "LIDL " and "LIDL" are one description and one payment', () => {
  const spaced = ['LIDL ', ' LIDL', 'LIDL\t', '\tLIDL', 'LIDL\u00a0', '\u00a0LIDL', ' LIDL ', 'LIDL'];
  const r = read(HEAD + spaced.map(d => `2026-01-05,${d},-5`).join('\n'));
  eq(r.dict, ['LIDL'], 'one dictionary entry;');
  eq(r.n, spaced.length);
  // The reason it matters: the same payment exported twice, once with a padded description,
  // must de-duplicate. Two descriptions would load it twice.
  const { state } = engineWith(['a.csv', `${HEAD}2026-01-05,LIDL ,-5\n2026-01-06,ALDI,-7`], ['b.csv', `${HEAD}2026-01-05,LIDL,-5`]);
  eq([state.run.ledger.rows, state.run.ledger.distinctDescriptions, state.results.summary.expenses], [2, 2, 12]);
  eq(state.run.files.map(f => [f.loaded, f.duplicates]), [[2, 0], [0, 1]]);
  // inner spaces are content and stay
  eq(read(`${HEAD}2026-01-05,  LIDL  MADRID  ,-5`).dict, ['LIDL  MADRID']);
});

test('on a row whose best description cell is empty, the next description column is used, trimmed', () => {
  const r = read('Date,Description,Memo,Amount\n2026-01-05,, LIDL ,-5\n2026-01-06,   , ALDI,-6\n2026-01-07,SHOP,ignored,-7');
  eq(r.dict, ['LIDL', 'ALDI', 'SHOP']);
});

// ---------- amounts ----------

test('parentheses mean negative only as a pair: "15.00)" and "(15.00" are refused, not loaded', () => {
  eq(amount('(15.00)'), -1500);
  eq(amount('15.00)'), 'bad_amount');
  eq(amount('(15.00'), 'bad_amount');
  eq(amount(')15.00('), 'bad_amount');
  eq(amount('(15.00))'), 'bad_amount');
  eq(amount('((15.00)'), 'bad_amount');
  eq(amount('15.00 ()'), 'bad_amount');
  eq(amount('()'), 'bad_amount');
  // with a currency inside and outside the pair
  eq([amount('(€15.00)'), amount('€(15.00)')], [-1500, 'bad_amount']);
});

test('an amount cell of white space is missing, not unreadable; white space round a number is ignored', () => {
  const r = read(`${HEAD}2026-01-05,A,   \n2026-01-06,B,\t\n2026-01-07,C, 5.00 \n2026-01-08,D,\t-6.00\t\n2026-01-09,E,\u00a07.00\u00a0`);
  eq(refused(r), ['2:missing_amount', '3:missing_amount']);
  eq(rows(r).map(row => row[2]), [500, -600, 700]);
  // a control character left by a broken export counts as white space at either end
  eq([amount('\u00005.00'), amount('5.00\u0000'), amount('\u0001-5.00\u0001')], [500, 500, -500]);
});

test('a quote, a parenthesis or a second number beside an amount is refused on either side of it', () => {
  for (const cell of ["'5.00", '5.00\'', '(5.00', '5.00(', ')5.00', '5.00)', '5.00 3', '5.00 .', '5.00 ,', '5.00 +', '. 5', ', 5'])
    eq(amount(cell), 'bad_amount', `${JSON.stringify(cell)};`);
  eq([amount('+5.00'), amount('.50'), amount(',50'), amount('5.00-'), amount('€ 5.00'), amount('5.00 €')], [500, 50, 50, -500, 500, 500]);
});

test('thousands separators: spaces and apostrophes group in threes before the decimal mark only', () => {
  eq([amount("1'234.50"), amount('1 234,50'), amount("12'345'678.90"), amount('1 234')], [123450, 123450, 1234567890, 123400]);
  for (const cell of ['12 34', "1'23", '1234 567', "1.5'234", '1,5 234', '1 234 56', "1'234'56.00", '1 234.5.6', '1 234,567.8'])
    eq(amount(cell), 'bad_amount', `${JSON.stringify(cell)};`);
});

test('"1,234.567" proves the decimal mark: one separator kind grouping in threes, then another', () => {
  // "1,234" alone could be a thousand or one and a quarter; a row that can only be read one
  // way decides it for the file, and the receipt then has nothing to assume.
  const decided = read(`${HEAD}2026-01-05,A,"1,234.567"\n2026-01-06,B,"1,234"`);
  eq([rows(decided).map(row => row[2]), decided.format.decimalDecided, decided.format.notes], [[123457, 123400], true, []]);
  const comma = read(`${HEAD}2026-01-05,A,"1.234,567"\n2026-01-06,B,"1.234"`);
  eq([rows(comma).map(row => row[2]), comma.format.decimal, comma.format.decimalDecided], [[123457, 123400], ',', true]);
  // mixed separators that group wrongly are not amounts at all
  for (const cell of ['1,23.45', '1.234,56.7', '1,234,56', '12,34,567.00', '1.2.3', '0,123,456'])
    eq(amount(cell), 'bad_amount', `${cell};`);
  // undecided: every amount reads both ways, and the receipt says which way was assumed
  const open = read(`${HEAD}2026-01-05,A,"1,234"\n2026-01-06,B,"5,678"`);
  eq([open.format.decimalDecided, open.format.notes.length], [false, 1]);
  ok(/decimal mark assumed "\."/.test(open.format.notes[0]), open.format.notes[0]);
});

test('in a card statement "5.00 DR" is money out and "5.00 CR" money in, whatever the other rows show', () => {
  // The payment written with a minus makes this a card statement: unsigned amounts are charges.
  const card = read(`${HEAD}2026-01-05,A,5.00 DR\n2026-01-06,PAYMENT RECEIVED - THANK YOU,-50\n2026-01-07,C,7\n2026-01-08,D,9.00 CR`);
  ok(/read as a card statement/.test(card.format.notes[0]), card.format.notes[0]);
  eq(rows(card).map(row => row[2]), [-500, 5000, -700, 900]);
  const { state } = engineWith(['card.csv', `${HEAD}2026-01-05,A,5.00 DR\n2026-01-06,PAYMENT RECEIVED - THANK YOU,-50\n2026-01-07,C,7`]);
  eq([state.results.summary.income, state.results.summary.expenses], [50, 12]);
});

// ---------- dates ----------

test('compact dates: 20261201 is the first of December, every month from 01 to 12 is read, and what follows must be a time', () => {
  for (let month = 1; month <= 12; month++) {
    const mm = String(month).padStart(2, '0');
    eq(date(`2026${mm}01`), `2026-${mm}-01`);
  }
  eq([date('20261231'), date('19000101'), date('21991231')], ['2026-12-31', '1900-01-01', '2199-12-31']);
  eq(date('20260105 10:00'), '2026-01-05');
  eq(date('20260105T10:00:00Z'), '2026-01-05');
  for (const cell of ['20260105 junk', '20260105x', '20260105-', '20260105 -', '20260105 10', '202601051', '2026010'])
    eq(date(cell), 'bad_date', `${JSON.stringify(cell)};`);
  // eight digits that are not year, month, day are day, month, year (or month, day, year)
  eq([date('05012026'), date('31122026')], ['2026-01-05', '2026-12-31']);
});

test('compact dates: month 00 or 13 and day 00 or 32 are never read as year-month-day', () => {
  // Such digits are not a year-first shape at all, so a file of year-month-day dates refuses
  // them as "not this file's format", which is different from a day the calendar does not have.
  const anchors = '20260105,ok,-1\n20260106,ok,-2\n20260107,ok,-3\n';
  for (const cell of ['20250022', '20251305', '20250100', '20250132', '18991231', '22000101']) {
    const r = read(`${HEAD}${anchors}${cell},odd,-1`);
    eq([r.n, r.quarantined.map(q => [q.reason, q.detail])], [3, [['bad_date', 'the rest of this file writes dates year-month-day']]], `${cell};`);
  }
  eq(read(`${HEAD}20260105,ok,-1\n20260230,30 February,-1`).quarantined.map(q => [q.reason, q.detail]),
    [['impossible_date', '2026-02 has 28 days, not 30']]);
});

test('a date is three numbers split by / - . or a space: any other separator is refused', () => {
  eq([date('05/01/2026'), date('05-01-2026'), date('05.01.2026'), date('05 01 2026'), date('2026/01/05'), date('2026.01.05')],
    Array(4).fill('2026-01-05').concat(['2026-01-05', '2026-01-05']));
  for (const cell of ['05x01x2026', '05_01_2026', '05:01:2026', '05|01|2026', '05\\01\\2026', '05/01x2026', '05x01/2026', '05,01,2026'])
    eq(date(cell), 'bad_date', `${cell};`);
});

test('a date with a part missing or too long is refused as unreadable, and says nothing about the file', () => {
  for (const cell of ['05//2026', '/01/2026', '05/01/', '05/01', '05/123/2026', '12345/01/05', '05/01/20261', '2026/01/2026', '123/01/2026', '05/01/202'])
    eq(date(cell), 'bad_date', `${cell};`);
  const r = read(`${HEAD}05//2026,A,-5`);
  eq(r.quarantined[0].detail, '"05//2026" is not a day, a month and a year');
  // an unreadable date must not vote on the date order: the receipt has nothing to assume
  eq(r.format.notes, []);
});

test('every month name the reader knows, in four languages, with and without accents and dots', () => {
  const names = [
    'jan january ene enero januar janv janvier', 'feb february febrero februar fev fevr fevrier février',
    'mar march marzo marz märz maerz mrz mars', 'apr april abr abril avr avril', 'may mayo mai',
    'jun june junio juni juin', 'jul july julio juli juil juillet', 'aug august ago agosto aout août',
    'sep sept september septiembre set setiembre septembre', 'oct october octubre okt oktober octobre',
    'nov november noviembre novembre', 'dec december dic diciembre dez dezember decembre décembre',
  ];
  names.forEach((list, index) => {
    const mm = String(index + 1).padStart(2, '0');
    for (const name of list.split(' ')) {
      eq(date(`5 ${name} 2026`), `2026-${mm}-05`, `"5 ${name} 2026";`);
      eq(date(`${name.toUpperCase()} 5, 2026`), `2026-${mm}-05`, `"${name.toUpperCase()} 5, 2026";`);
    }
  });
  eq([date('5 sep. 2026'), date('5-sep-26'), date('5 de mayo de 2026'), date('05 May 2026 10:00')],
    ['2026-09-05', '2026-09-05', '2026-05-05', '2026-05-05']);
  for (const cell of ['5 foo 2026', '5 septembruary 2026', '5 ma 2026', '5 sep 2026 x', 'sep 5, 26'])
    eq(date(cell), 'bad_date', `${cell};`);
});

test('two-digit years: a file read with no hints at all still loads, and says what it assumed', () => {
  // parseFile without its third argument is the public default; it must not need one
  const r = parseFile('t.csv', `${HEAD}26/01/05,A,-5`);
  eq(r.n, 1);
  const noted = read(`${HEAD}26/01/05,A,-5`);
  eq(rows(noted), [['2005-01-26', 'A', -500]]);
  eq(noted.format.notes, ['two-digit dates assumed with the year last: every date in this file is a real date both ways']);
  // a plain day/month/two-digit-year file has nothing to assume about the year
  eq(read(`${HEAD}27/06/25,A,-5\n13/06/25,B,-6`).format.notes, []);
  // dates that point both ways say so
  const mixed = read(`${HEAD}25/10/31,A,-5\n31/10/25,B,-5\n05/10/11,C,-2`);
  ok(mixed.format.notes.some(note => /^two-digit dates assumed .*: the dates in this file point both ways$/.test(note)), JSON.stringify(mixed.format.notes));
});

test('a one- or two-digit day with a two-digit year proves the year stands last, and the file is then decided', () => {
  // "27/6/25": 27 cannot be a month and "6" is not a two-digit year, so the year is last
  const r = read(`${HEAD}27/6/25,A,5\n3/6/25,B,6\n21 mai 2026,C,7`);
  eq([rows(r).map(row => row[0]), r.format.dateOrderDecided, r.format.notes], [['2025-06-27', '2025-06-03', '2026-05-21'], true, []]);
});

test('one date with its year in four digits proves where the year stands for the short dates beside it', () => {
  // "26/01/05" alone reads both ways; "15/01/2026" in the same file can only have its year last
  const r = read(`${HEAD}26/01/05,A,-5\n15/01/2026,B,-6`);
  eq([rows(r).map(row => row[0]), r.format.dateOrderDecided, r.format.notes], [['2005-01-26', '2026-01-15'], true, []]);
});

test('two-digit years spread over more than a statement can hold: the receipt names the first and the last', () => {
  const r = read(`${HEAD}11/01/24,a,-1\n24/06/24,b,-2\n24/09/13,c,-3`);
  eq(r.format.notes.at(-1), 'the two-digit years of this file run from 2013 to 2024: check the date order');
  eq(read(`${HEAD}11/01/24,a,-1\n24/06/24,b,-2\n24/09/23,c,-3`).format.notes.filter(note => /run from/.test(note)), [], 'two years apart is one statement;');
});

test('white space round a date or an amount is not part of it: no-break, figure and ideographic spaces included', () => {
  // Found by the fuzz: a statement and its twin with padded cells were two ledgers, because
  // "\u00a02026-01-05" was refused as a date while "\u00a0-5\u00a0" was read as an amount.
  for (const space of [' ', '\t', '\u00a0', '\u202f', '\u2007', '\u3000', '\ufeff', ' \u00a0 ']) {
    const name = JSON.stringify(space);
    eq([date(`${space}2026-01-05`), date(`2026-01-05${space}`), date(`${space}2026-01-05${space}`)], Array(3).fill('2026-01-05'), `${name} round a date;`);
    eq(date(`${space}5 Jan 2026${space}`), '2026-01-05', `${name} round a named month;`);
    eq([amount(`${space}-5.00`), amount(`-5.00${space}`), amount(`${space}(5.00)${space}`)], Array(3).fill(-500), `${name} round an amount;`);
  }
  // a cell of nothing but such spaces is empty, not unreadable
  const r = read(`${HEAD}\u00a0,A,-5\n2026-01-06,B,\u3000\n2026-01-07,C,-7`);
  eq(refused(r), ['2:missing_date', '3:missing_amount']);
  // white space is still not allowed inside a date, and other characters at its ends are not white space
  for (const cell of ['2026\u00a0-01-05', '2026-01-\u00a005', '\u200b2026-01-05', '٠2026-01-05', '2026-01-05é'])
    eq(date(cell), 'bad_date', `${JSON.stringify(cell)};`);
  eq(amount('\u200b5.00'), 'bad_amount');
});

// ---------- rows and columns ----------

test('a quoted cell that spans lines may be the last cell of its row', () => {
  const r = read('Date,Amount,Description\n2026-01-05,-5,"two\nlines"\n2026-01-06,-6,B\n2026-01-07,-7,"three\n\nlines"');
  eq(rows(r), [['2026-01-05', 'two\nlines', -500], ['2026-01-06', 'B', -600], ['2026-01-07', 'three\n\nlines', -700]]);
  eq([...r.line], [2, 4, 5], 'each row is reported at the line it starts on;');
  // ... but it must end where the cell ends
  const bad = read('Date,Amount,Description\n2026-01-05,-5,"two\nlines"x\n2026-01-06,-6,B');
  eq(refused(bad), ['2:unterminated_quote', '3:unterminated_quote']);
  eq(rows(bad), [['2026-01-06', 'B', -600]]);
  // the same in the middle of a row, and with CRLF line ends, and fed one character at a time
  const text = 'Date,Description,Amount\r\n2026-01-05,"two\r\nlines",-5\r\n2026-01-06,B,-6\r\n';
  const whole = read(text);
  eq(rows(whole), [['2026-01-05', 'two\r\nlines', -500], ['2026-01-06', 'B', -600]]);
  const parser = createFileParser('t.csv', { currentYear: 2026 });
  for (const character of text) parser.push(character);
  eq(rows(parser.finish()), rows(whole));
});

test('a header with commas is comma-separated even if a name has a pipe in it', () => {
  eq(read('Date,Description|Memo,Amount\n2026-01-05,A|B,-5').dict, ['A|B']);
  eq(read('Date|Description|Amount\n2026-01-05|A,B|-5').dict, ['A,B'], 'pipes alone are the delimiter;');
  throws(() => read('Date|Description|Debit,Credit\n2026-01-05|A|5'), /Could not find a description column/);
});

test('money columns named with a suffix ("Withdrawals2026", "Amount2026") are still found', () => {
  eq(rows(read('Date,Description,Withdrawals2026,Deposits2026\n2026-01-05,A,5,\n2026-01-06,B,,7')), [['2026-01-05', 'A', -500], ['2026-01-06', 'B', 700]]);
  eq(rows(read('Date,Description,Amount2026\n2026-01-05,A,-5')), [['2026-01-05', 'A', -500]]);
  eq(rows(read('Date,Description,Importe2026\n2026-01-05,A,-5')), [['2026-01-05', 'A', -500]]);
  eq(rows(read('Date,Description,Cargos2026,Abonos2026\n2026-01-05,A,5,\n2026-01-06,B,,7')), [['2026-01-05', 'A', -500], ['2026-01-06', 'B', 700]]);
  const map = mapColumns(['Date', 'Description', 'Withdrawals2026', 'Deposits2026']);
  eq([map.debit, map.credit, map.amount], [2, 3, -1]);
});

test('the date and the description column are never also read as money', () => {
  // "Debit Details" describes the row; with the description column not set aside it would
  // outrank "Debit" as the debit column
  const map = mapColumns(['Date', 'Debit Details', 'Debit', 'Credit']);
  eq([map.date, map.descriptions, map.debit, map.credit], [0, [1], 2, 3]);
  eq(rows(read('Date,Debit Details,Debit,Credit\n2026-01-05,SHOP,5.00,')), [['2026-01-05', 'SHOP', -500]]);
  // "Debit Memo" is the description: read as the debit column it would turn the amount round
  eq(rows(read('Posting Date,Debit Memo,Amount\n2026-01-05,x,5')), [['2026-01-05', 'x', 500]]);
  throws(() => mapColumns(['Date', 'Description', 'Amount of Date']), /Could not find an amount column/);
});

test('cells that are not amounts: the receipt names every column that is mostly unreadable, and the detail shows the cell trimmed', () => {
  const both = read('Date,Description,Debit,Credit\n2026-01-05,A,x,\n2026-01-06,B,,y');
  eq(both.format.notes.length, 1);
  ok(both.format.notes[0].startsWith('most cells under "Debit" and "Credit" are not amounts'), both.format.notes[0]);
  const one = read('Date,Description,Debit,Credit\n2026-01-05,A,x,\n2026-01-06,B,,7\n2026-01-07,C,,8');
  ok(one.format.notes[0].startsWith('most cells under "Debit" are not amounts'), one.format.notes[0]);
  const padded = read(`${HEAD}2026-01-05,A, 12abc \n2026-01-06,B,-5`);
  eq(padded.quarantined[0].detail, '"12abc" is not a number');
  const sides = read('Date,Description,Debit,Credit\n2026-01-05,A, x , y ');
  eq(sides.quarantined[0].detail, '"x" / "y" is not a number');
});

test('a card export whose amount column holds no amounts is not called a card statement', () => {
  const r = read('Trans. Date,Post Date,Description,Amount,Category\n01/05/2026,01/06/2026,SHOP,x,Shopping');
  eq(r.format.notes.length, 1);
  ok(r.format.notes[0].startsWith('most cells under "Amount" are not amounts'), r.format.notes[0]);
});

test('the receipt warns when no row, or hardly any, is money out, and counts rows that a word makes money out', () => {
  const day = k => `2026-01-${String(k + 1).padStart(2, '0')}`;
  const file = (head, cells) => read(`${head}\n${cells.map((cell, k) => `${day(k)},shop ${k},${cell}`).join('\n')}`);
  // five unsigned rows that a "Dr/Cr" column calls debits: money out, so nothing to warn about
  const typed = file('Date,Details,Amount,Dr/Cr', ['5,DR', '6,DR', '7,DR', '8,DR', '9,DR', '10,CR']);
  eq([rows(typed).map(row => row[2]), typed.format.notes], [[-500, -600, -700, -800, -900, 1000], []]);
  // five rows, none out: the note; four rows: too few to say
  const none = file('Date,Description,Amount', ['5', '6', '7', '8', '9']);
  eq(none.format.notes, ['no row of this file was read as money out: if it is a card statement that writes charges '
    + 'without a minus sign, they are counted as income here']);
  eq(file('Date,Description,Amount', ['5', '6', '7', '8']).format.notes, []);
  // one row in ten out: the other note, with the count; two in ten: none
  const few = file('Date,Description,Amount', ['-5', '6', '7', '8', '9', '10', '11', '12', '13', '14']);
  eq(few.format.notes.length, 1);
  ok(few.format.notes[0].startsWith('only 1 of the 10 rows of this file was read as money out'), few.format.notes[0]);
  eq(file('Date,Description,Amount', ['-5', '-6', '7', '8', '9', '10', '11', '12', '13', '14']).format.notes, []);
  const two = file('Date,Description,Amount', ['-5', '-6', ...Array.from({ length: 18 }, (_, k) => String(k + 7))]);
  ok(two.format.notes[0].startsWith('only 2 of the 20 rows of this file were read as money out'), two.format.notes[0]);
});

// ---------- the engine ----------

test('one file that cannot be read fails with its own message; several fail with one line each, by name', () => {
  const engine = createEngine({ currentYear: 2026 });
  throws(() => engine.ingest([{ name: 'p.csv', text: 'A,B\n1,2' }]), /^Could not find a date column/);
  let message = '';
  try { engine.ingest([{ name: 'p.csv', text: 'A,B\n1,2' }, { name: 'q.csv', text: '' }]); } catch (error) { message = error.message; }
  eq(message.split('\n').map(line => line.slice(0, 26)), ['p.csv: Could not find a da', 'q.csv: q.csv is empty: the']);
});

test('rows(): an empty category or search is no filter, an empty merchant is the merchant of empty descriptions', () => {
  const { engine } = engineWith(['a.csv', `${HEAD}2026-01-05,,-5\n2026-01-06,LIDL,-6`]);
  eq(engine.rows({ category: '', search: '' }).total, 2);
  eq(engine.rows({ sign: '' }).total, 2);
  eq(engine.rows({ search: '   ' }).total, 2, 'a search of spaces is no search;');
  eq(engine.rows({ merchant: '' }).total, 1);
  eq(engine.rows({ merchant: null }).total, 2);
  eq(engine.rows({ search: 'lidl' }).total, 1);
  eq(engine.rows({ search: 'no such text' }).total, 0);
});

test('text pushed after the end of a file is refused in words, and the result that was given stands', () => {
  const parser = createFileParser('t.csv', { currentYear: 2026 });
  parser.push(`${HEAD}2026-01-05,A,-5\n`);
  const result = parser.finish();
  throws(() => parser.push('2026-01-06,B,-6\n'), /^t\.csv: push\(\) after the end of the file\.$/);
  parser.push('');                                           // nothing is nothing, before or after
  eq([result.n, parser.finish().n, parser.finish().bytes], [1, 1, result.bytes]);
});

test('rows a status column marks as cancelled are set aside in Spanish and German too', () => {
  const r = read('Date,Description,Amount,Status\n2026-01-05,A,-5,anulada\n2026-01-06,B,-6,storniert\n2026-01-07,C,-7,abgelehnt\n2026-01-08,D,-8,ok');
  eq(rows(r), [['2026-01-08', 'D', -800]]);
  eq(r.quarantined.map(q => [q.reason, q.detail]), ['anulada', 'storniert', 'abgelehnt'].map(word => ['not_completed', `the row is marked "${word}" under "Status"`]));
});

test('the delimiter of a header: a pipe wherever it stands when there is no comma, and never because a name holds one', () => {
  eq(rows(read('X|Date|Description|Amount\n1|2026-01-05|A|-5')), [['2026-01-05', 'A', -500]], 'the first pipe is the second character;');
  eq(read('Date;Description|Memo;Amount\n2026-01-05;A|B;-5').dict, ['A|B'], 'semicolons, with a pipe in a name;');
  eq(read('Date\tDescription|Memo\tAmount\n2026-01-05\tA|B\t-5').dict, ['A|B']);
});

test('header names are trimmed, on the receipt and for finding the columns', () => {
  const r = read(' Date , Description ,\tAmount \n2026-01-05,A,-5');
  eq([r.format.headers, rows(r)], [['Date', 'Description', 'Amount'], [['2026-01-05', 'A', -500]]]);
  throws(() => read(' Date , Foo \n1,2'), /The headers in t\.csv are: "Date", "Foo"\.$/);
});

test('a header whose quote never closes is still one row of names, and the refusal lists them', () => {
  throws(() => read('Date,"Descr,Amount\n2026-01-05,A,-5'), /Could not find an amount column.*The headers in t\.csv are: "Date", "Descr,Amount"\.$/);
});

test('a money word counts at the start of a header name, not anywhere inside one', () => {
  eq(mapColumns(['Date', 'Description', 'Amount2026']).amount, 2);
  throws(() => mapColumns(['Date', 'Description', 'Preamount']), /Could not find an amount column/);
  throws(() => mapColumns(['Date', 'Description', 'Subimporte']), /Could not find an amount column/);
});

test('debit and credit cells that are both zero are a zero amount; a day or a month of zero is an impossible date', () => {
  const zero = read('Date,Description,Debit,Credit\n2026-01-05,A,0,0\n2026-01-06,B,5,');
  eq([rows(zero), refused(zero)], [[['2026-01-06', 'B', -500]], ['2:zero_amount']]);
  const dates = read(`${HEAD}00/01/26,A,-5\n05/00/26,B,-5\n25/01/26,C,-1`);
  eq(dates.quarantined.map(q => [q.reason, q.detail]),
    [['impossible_date', '2026-01 has 31 days, not 0'], ['impossible_date', 'there is no month 0 (dates in this file are day/month/year)']]);
});

test('the checksum is a fixed function of the content: the demo ledger\'s and three text hashes are written down', () => {
  // A weaker mix would still be consistent with itself; only a known answer shows that it changed.
  const { state } = engineWith(...generateDemoFiles().map(file => [file.name, file.text]));
  eq(state.run.ledger.checksum, 'e9f65cda973fc88d');
  eq([textHash(''), textHash('a'), textHash('LIDL MADRID')], [[2166136261, -1756908916], [-468965076, 1161782563], [343367475, 313131696]]);
  const { state: small } = engineWith(['a.csv', `${HEAD}2026-01-05,A,-5\n2026-01-06,B,7`]);
  const { state: other } = engineWith(['a.csv', `${HEAD}2026-01-06,A,-5\n2026-01-05,B,7`]);
  ok(small.run.ledger.checksum !== other.run.ledger.checksum && /^[0-9a-f]{16}$/.test(small.run.ledger.checksum));
});

test('a forecast that is refused is empty all the way down', () => {
  const { state } = engineWith(['a.csv', `${HEAD}2026-01-05,A,-5`]);
  const { forecast } = state.results;
  eq([forecast.status, forecast.months, forecast.currentMonth, forecast.backtest.monthsAhead, forecast.backtest.folds, forecast.backtest.currentMonth],
    ['insufficient', [], null, [], [], null]);
  eq(forecast.backtest.verdict, { about: null, n: 0, inside: 0, meanMiss: null, holds: null });
});

test('the replay of a forecast counts a month with no spending as a miss in money, and leaves it out of the error in percent', () => {
  const lines = [];
  for (let m = 1; m <= 10; m++) {
    const mm = String(m).padStart(2, '0');
    lines.push(`2025-${mm}-01,SALARY ACME,2000`);
    if (m !== 4) lines.push(`2025-${mm}-03,RENT FLAT,-700`, `2025-${mm}-10,LIDL,-${100 + m * 7}.50`, `2025-${mm}-20,CAFE,-${20 + m}.00`);
  }
  const { state } = engineWith(['year.csv', HEAD + lines.join('\n')]);
  const { backtest } = state.results.forecast;
  const first = backtest.folds.filter(fold => fold.lead === 1), score = backtest.monthsAhead[0];
  eq(first.filter(fold => fold.actual === 0).map(fold => fold.month), ['2025-04'], 'April is replayed, and nothing was spent in it;');
  eq(score.n, first.length);
  const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
  const median = values => { const v = [...values].sort((a, b) => a - b), mid = v.length >> 1; return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2; };
  eq(score.meanMiss, Math.round(mean(first.map(fold => Math.abs(fold.point - fold.actual))) * 100) / 100, 'every month, April included;');
  const percent = first.filter(fold => fold.actual > 0).map(fold => Math.abs(fold.point - fold.actual) / fold.actual);
  eq(score.medianError, Math.round(median(percent) * 1e4) / 1e4, 'a share of nothing is not a number: April is left out;');
});

test('short dates: one that can only be year first decides the file, and a zero year is the year 2000', () => {
  // "13/12/31" has no thirteenth month and no day 31 in a year-last reading that is a month: year first
  const r = read(`${HEAD}13/12/31,A,-1\n05/00/11,B,-2`);
  eq([rows(r), refused(r)], [[['2013-12-31', 'A', -100]], ['3:impossible_date']]);
  const zero = read(`${HEAD}00/06/12,A,-1`);
  eq([rows(zero), zero.format.dateOrder, zero.format.dateOrderDecided, zero.format.notes], [[['2000-06-12', 'A', -100]], 'ymd', true, []]);
  const last = read(`${HEAD}01/01/31,A,-1`);
  eq([rows(last), last.format.dateOrderDecided], [[['2001-01-31', 'A', -100]], true]);
});

test('an amount whose separators make no number is refused where it is read, with the cell in the message', () => {
  const r = read(`${HEAD}2026-01-05,A,"1,,2"\n2026-01-06,B,"1.2.3,4.5"\n2026-01-07,C,-5.00`);
  eq(r.quarantined.map(q => [q.reason, q.detail]), [['bad_amount', '"1,,2" is not a number'], ['bad_amount', '"1.2.3,4.5" is not a number']]);
  // it does not vote on the file's decimal mark either
  eq([r.format.decimal, r.format.decimalDecided], ['.', true]);
});

test('rows marked pending are loaded and counted on the receipt, in four languages', () => {
  const one = read('Date,Description,Amount,Status\n2026-01-05,A,-5,pending\n2026-01-06,B,-6,ok');
  eq([one.n, one.format.notes], [2, ['1 row is marked pending under "Status" and loaded like the others; a later export may show them again with another date or amount']]);
  const four = read('Date,Description,Amount,Status\n2026-01-05,A,-5,pendiente\n2026-01-06,B,-6,vorgemerkt\n2026-01-07,C,-6,on hold\n2026-01-08,D,-7,authorised\n2026-01-09,E,-8,booked');
  eq(four.n, 5);
  ok(four.format.notes[0].startsWith('4 rows are marked pending under "Status"'), four.format.notes[0]);
});

test('empty cells after the last header name are not columns, and an amount that rounds to nothing is a zero amount', () => {
  const r = read('Date,Description,Amount,,\n2026-01-05,A,-5,,');
  eq([r.format.headers, r.n], [['Date', 'Description', 'Amount'], 1]);
  throws(() => read('Date,Foo,,\n1,2,,'), /The headers in t\.csv are: "Date", "Foo"\.$/);
  // "0.004" has a digit that is not zero and is still no money: it must not load as a row of 0.00
  const tiny = read(`${HEAD}2026-01-05,A,0.004\n2026-01-06,B,-0.0049\n2026-01-07,C,0.005\n2026-01-08,D,5`);
  eq([rows(tiny).map(row => row[2]), refused(tiny)], [[1, 500], ['2:zero_amount', '3:zero_amount']]);
});

test('ingest: an input that is not a file gets a receipt that says so, beside the files that load', () => {
  const engine = createEngine({ currentYear: 2026 });
  const { run } = engine.ingest([null, { name: 'a.csv', text: `${HEAD}2026-01-05,A,-5` }, { text: `${HEAD}2026-01-06,B,-5` }, { name: 'n.csv' }]);
  eq(run.files.map(file => [file.name, file.loaded, file.error ?? null]),
    [['untitled', 0, 'The file could not be read as text.'], ['a.csv', 1, null], ['untitled', 1, null], ['n.csv', 0, 'The file could not be read as text.']]);
  // the time on the receipt is a duration, not a clock reading
  ok(run.totalMs >= 0 && run.totalMs < 60_000, `totalMs ${run.totalMs}`);
  eq(engine.rows({ sign: null }).total, 2, 'a null sign is no filter;');
  eq(engine.rows({ category: null, search: null, month: null, date: null }).total, 2);
});

test('the first insight at the line between saving and overspending', () => {
  const first = text => engineWith(['a.csv', HEAD + text]).state.results.insights[0];
  eq(first('2026-01-05,SALARY,100\n2026-01-06,LIDL,-100'), { tone: 'neutral', text: 'You kept 0% of your income.' });
  eq(first('2026-01-05,SALARY,100\n2026-01-06,LIDL,-101'), { tone: 'bad', text: 'You kept -1% of your income (spending exceeded income).' });
  eq(first('2026-01-05,SALARY,100\n2026-01-06,LIDL,-80').tone, 'good');
});

test('ticks under "Debit" and "Credit" beside an amount give the direction, whichever kind comes first', () => {
  const cents = text => rows(read(text)).map(row => row[2]);
  // a tick under Credit first, then under Debit: the second must not be read as the first
  eq(cents('Date,Description,Amount,Debit,Credit\n2026-01-05,A,5.00,,x\n2026-01-06,B,6.00,x,\n2026-01-07,C,7.00,x,\n2026-01-08,D,8.00,,x'), [500, -600, -700, 800]);
  eq(cents('Date,Description,Amount,Debit,Credit\n2026-01-05,A,5.00,x,\n2026-01-06,B,6.00,,x\n2026-01-07,C,7.00,x,'), [-500, 600, -700]);
});

test('three kinds of separator in a row, a year-first date with no day, and half of a card\'s headers are not what they resemble', () => {
  eq([amount('1.234,567.89'), amount('1,234.567,89')], ['bad_amount', 'bad_amount']);
  eq(read(`${HEAD}2026/01/,A,-5\n2026/01/05,B,-5`).quarantined.map(q => [q.reason, q.detail]), [['bad_date', '"2026/01/" is not a day, a month and a year']]);
  eq([['Clearing Date', 'Amount'], ['Purchased By', 'Amount'], ['Clearing Date', 'Amount', 'Purchased By']]
    .map(rest => mapColumns(['Transaction Date', 'Description', ...rest]).card), [null, null, 'Apple Card']);
});

test('the time of a correction on the receipt is a duration too', () => {
  const { engine } = engineWith(['a.csv', `${HEAD}2026-01-05,LIDL,-5`]);
  const began = performance.now();
  const { run } = engine.setOverride('lidl', 'Dining');
  ok(run.totalMs >= 0 && run.totalMs <= performance.now() - began + 1, `totalMs ${run.totalMs}`);
});

test('learning counts only what it changed: a merchant the word list files the same way is not "learned"', () => {
  const engine = createEngine({ currentYear: 2026 });
  engine.ingest([{ name: 'a.csv', text: `${HEAD}2026-01-05,MERCADONA MADRID,-5\n2026-01-06,MERCADONA VALENCIA,-6\n2026-01-07,ZAPFEL MADRID,-7\n2026-01-08,ZAPFEL LEEDS,-7` }]);
  // the other branch is Groceries by the word list already: nothing was learned
  eq(engine.setOverride('mercadona madrid', 'Groceries').run.learning, { on: true, corrections: 1, merchants: 0, rows: 0 });
  eq(engine.setOverride('zapfel madrid', 'Other').run.learning, { on: true, corrections: 2, merchants: 0, rows: 0 });
  eq(engine.setOverride('zapfel madrid', 'Dining').run.learning, { on: true, corrections: 2, merchants: 1, rows: 1 });
  eq(engine.rows({ search: 'ZAPFEL LEEDS' }).rows.map(row => [row.category, row.learned]), [['Dining', true]]);
  eq(engine.rows({ search: 'MERCADONA VALENCIA' }).rows.map(row => [row.category, row.learned]), [['Groceries', undefined]]);
});

test('scanFile: what a file proves and what it leaves open can be read without resolving it', () => {
  const open = scanFile('t.csv', `${HEAD}05/01/2026,A,-5`, { currentYear: 2026 });
  eq([open.evidence.dateOrder, open.needs.dateOrder], [null, true]);
  eq(open.reading().dateOrder, 'dmy');
  eq(open.reading({ dateOrder: 'mdy' }).dateOrder, 'mdy');
});
