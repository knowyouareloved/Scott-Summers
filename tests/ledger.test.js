// Ledger suite: emptyLedger / mergeFile / ledgerFromTransactions (src/engine/ledger.js).
// The claims under test are the ones the README leads with: importing a file twice adds
// nothing, import order does not matter, overlapping exports reconcile to the same ledger,
// genuinely identical rows survive, and every row of every file is accounted for.
import { test, eq, ok } from './harness.js';
import { parseFile } from '../src/engine/ingest.js';
import { emptyLedger, mergeFile, repeatFile, ledgerFromTransactions } from '../src/engine/ledger.js';
import { loadTransactions } from '../src/csv.js';
import { generateSampleCSV } from '../src/sample.js';

// ---- helpers ----
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mergeAll = files => files.reduce(
  (acc, f) => { const { ledger, receipt } = mergeFile(acc.ledger, f); return { ledger, receipts: [...acc.receipts, receipt] }; },
  { ledger: emptyLedger(), receipts: [] });
/** What "the same ledger" means: content columns, dictionary and checksum. Lineage is excluded. */
const content = l => ({ n: l.n, day: [...l.day], cents: [...l.cents], desc: [...l.desc], dict: l.dict, checksum: l.checksum });
const HEADER = 'Date,Description,Amount';
/** Lines [from, to) of a CSV body as their own file. */
const slice = (body, from, to, name) => parseFile(name, [HEADER, ...body.slice(from, to)].join('\n'));
const bodyOf = text => text.split('\n').slice(1);
const balances = r => r.rowsRead === r.loaded + r.duplicates + r.quarantined;

// ---- shape ----
test('emptyLedger is a valid ledger with no rows and an empty checksum', () => {
  const l = emptyLedger();
  eq([l.n, l.day.length, l.cents.length, l.desc.length, l.src.length, l.line.length], [0, 0, 0, 0, 0, 0]);
  eq([l.dict, l.files, l.quarantine, l.checksum], [[], [], [], '']);
});

test('one file: every accepted row is loaded, in canonical order, and the receipt balances', () => {
  const file = parseFile('a.csv', generateSampleCSV());
  const { ledger, receipt } = mergeFile(emptyLedger(), file);
  eq([receipt.rowsRead, receipt.loaded, receipt.duplicates, receipt.quarantined], [file.rowsRead, file.n, 0, 0]);
  ok(balances(receipt), 'receipt identity');
  eq(ledger.n, file.n);
  for (let i = 1; i < ledger.n; i++) {
    const order = ledger.day[i] - ledger.day[i - 1] || ledger.desc[i] - ledger.desc[i - 1] || ledger.cents[i] - ledger.cents[i - 1];
    ok(order >= 0, `row ${i} is out of canonical order`);
  }
  eq(ledger.dict, [...ledger.dict].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), 'dictionary is sorted;');
  ok(/^[0-9a-f]{16}$/.test(ledger.checksum), `checksum "${ledger.checksum}"`);
});

test('mergeFile does not mutate the ledger it is given', () => {
  const body = bodyOf(generateSampleCSV());
  const first = mergeFile(emptyLedger(), slice(body, 0, 200, 'a.csv')).ledger;
  const before = JSON.stringify(content(first)), filesBefore = first.files.length;
  mergeFile(first, slice(body, 150, 376, 'b.csv'));
  eq(JSON.stringify(content(first)), before);
  eq(first.files.length, filesBefore);
  // the quarantine and its key set too: a failed import must leave the engine's ledger as it was
  const dirty = parseFile('dirty.csv', 'Date,Description,Amount\n2026-01-05,COFFEE,-4.50\n2026-01-06,TEA,abc\n2026-02-31,X,-1');
  const base = mergeFile(emptyLedger(), parseFile('one.csv', 'Date,Description,Amount\n2026-01-07,BAD,abc')).ledger;
  const keysBefore = [...base.quarantineKeys], listBefore = base.quarantine.length;
  const merged = mergeFile(base, dirty).ledger;
  eq([[...base.quarantineKeys], base.quarantine.length], [keysBefore, listBefore]);
  eq([merged.quarantineKeys.size, merged.quarantine.length], [3, 3]);
});

// ---- the three invariants ----
test('invariant: merge(A, A) is merge(A): a second import of the same file adds nothing', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const file = parseFile('a.csv', generateSampleCSV({ seed }));
    const once = mergeAll([file]), twice = mergeAll([file, file]);
    eq(content(twice.ledger), content(once.ledger), `seed ${seed};`);
    const again = twice.receipts[1];
    eq([again.loaded, again.duplicates], [0, file.n], `seed ${seed} second receipt;`);
    ok(balances(again), 'receipt identity');
  }
});

test('repeatFile is mergeFile for a file the ledger already holds: the same ledger and the same receipt, without the merge', () => {
  const whole = l => ({ ...content(l), src: [...l.src], line: [...l.line], files: l.files, quarantine: l.quarantine, keys: [...l.quarantineKeys] });
  for (let seed = 1; seed <= 12; seed++) {
    const body = bodyOf(generateSampleCSV({ seed }));
    const dirty = [...body.slice(0, 80), '2026-02-31,X,-1', 'nonsense,Y,-2', ...body.slice(40, 120), body[5], body[5]];
    const a = parseFile('a.csv', [HEADER, ...dirty].join('\n')), b = slice(body, 100, 300, 'b.csv');
    // a again right after itself, and again after another file was merged on top of it
    for (const before of [[a], [a, b], [b, a, b]]) {
      const { ledger } = mergeAll(before);
      const slow = mergeFile(ledger, a), fast = repeatFile(ledger, a);
      eq(fast.receipt, slow.receipt, `seed ${seed}, after ${before.length} files: receipt`);
      eq(whole(fast.ledger), whole(slow.ledger), `seed ${seed}, after ${before.length} files: ledger`);
      ok(fast.ledger.day === ledger.day && fast.ledger.dict === ledger.dict, 'the columns are shared');
      eq([fast.receipt.loaded, fast.receipt.duplicates, fast.receipt.quarantined], [0, a.n, 2]);
      eq(ledger.files.length, before.length, 'the ledger it was given is not changed');
    }
  }
});

test('invariant: merge(A, B) is merge(B, A): import order does not change the ledger', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const body = bodyOf(generateSampleCSV({ seed }));
    const cut = Math.floor(body.length * 0.45), overlap = Math.floor(body.length * 0.2);
    const a = slice(body, 0, cut + overlap, 'a.csv'), b = slice(body, cut, body.length, 'b.csv');
    const ab = mergeAll([a, b]), ba = mergeAll([b, a]);
    eq(content(ab.ledger), content(ba.ledger), `seed ${seed};`);
    // the overlap is skipped whichever file arrives second
    eq(ab.receipts[1].duplicates, overlap, `seed ${seed} a→b duplicates;`);
    eq(ba.receipts[1].duplicates, overlap, `seed ${seed} b→a duplicates;`);
  }
});

test('invariant: overlapping slices of A, in any order, give exactly the ledger of A', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const rand = mulberry32(seed * 7919);
    const text = generateSampleCSV({ seed }), body = bodyOf(text);
    const whole = mergeAll([parseFile('whole.csv', text)]).ledger;
    // 3–6 windows that together cover every line, each overlapping the next
    const k = 3 + Math.floor(rand() * 4), step = Math.ceil(body.length / k);
    const slices = [];
    for (let i = 0; i < k; i++) {
      const from = Math.max(0, i * step - Math.floor(rand() * step * 0.5));
      const to = Math.min(body.length, (i + 1) * step + Math.floor(rand() * step * 0.5));
      slices.push(slice(body, from, to, `part-${i}.csv`));
    }
    for (let i = slices.length - 1; i > 0; i--) {           // seeded shuffle
      const j = Math.floor(rand() * (i + 1));
      [slices[i], slices[j]] = [slices[j], slices[i]];
    }
    const { ledger, receipts } = mergeAll(slices);
    eq(content(ledger), content(whole), `seed ${seed};`);
    ok(receipts.every(balances), `seed ${seed}: a receipt does not balance`);
    const loaded = receipts.reduce((a, r) => a + r.loaded, 0);
    eq(loaded, whole.n, `seed ${seed}: rows loaded across the slices;`);
  }
});

// ---- multiset semantics ----
test('genuinely identical rows survive: the ledger keeps max(k1, k2) copies of a key', () => {
  const coffee = '2026-03-02,CAFE COMERCIAL,-1.50';
  const two = parseFile('two.csv', [HEADER, coffee, coffee, '2026-03-03,METRO,-2.00'].join('\n'));
  const three = parseFile('three.csv', [HEADER, coffee, coffee, coffee].join('\n'));
  const one = parseFile('one.csv', [HEADER, coffee].join('\n'));

  const a = mergeAll([two]);
  eq(a.ledger.n, 3, 'two coffees and a metro ticket;');
  eq(mergeAll([two, two]).ledger.n, 3, 're-import adds nothing;');

  const b = mergeAll([two, three]);                       // a later export shows a third coffee
  eq([b.ledger.n, b.receipts[1].loaded, b.receipts[1].duplicates], [4, 1, 2]);
  const c = mergeAll([three, one, two]);                  // fewer copies never remove any
  eq(content(c.ledger), content(b.ledger));
  eq([c.receipts[1].loaded, c.receipts[1].duplicates], [0, 1]);
});

test('rows that differ in one field are different rows, not duplicates', () => {
  const rows = [
    '2026-03-02,CAFE COMERCIAL,-1.50',
    '2026-03-02,CAFE COMERCIAL,-1.51',      // one cent
    '2026-03-03,CAFE COMERCIAL,-1.50',      // one day
    '2026-03-02,CAFE COMERCIAl,-1.50',      // one character
    '2026-03-02,CAFE COMERCIAL,1.50',       // sign
  ];
  const { ledger, receipts } = mergeAll(rows.map((r, i) => parseFile(`f${i}.csv`, `${HEADER}\n${r}`)));
  eq(ledger.n, rows.length);
  eq(receipts.map(r => r.duplicates), [0, 0, 0, 0, 0]);
});

// ---- checksum ----
test('checksum: equal for equal content, different after changing one cent, day or character', () => {
  const base = [HEADER, '2026-01-05,RENT,-950.00', '2026-01-07,NETFLIX.COM,-13.99', '2026-01-09,SALARY,2650.00'];
  const sum = lines => mergeAll([parseFile('x.csv', lines.join('\n'))]).ledger.checksum;
  const original = sum(base);
  eq(sum([base[0], base[3], base[1], base[2]]), original, 'row order in the file must not matter;');
  const variants = [
    base.map(l => l.replace('-13.99', '-13.98')),
    base.map(l => l.replace('2026-01-07', '2026-01-08')),
    base.map(l => l.replace('NETFLIX.COM', 'NETFLIX.CON')),
    base.slice(0, 3),
    [...base, '2026-01-09,SALARY,2650.00'],
  ];
  const sums = variants.map(sum);
  ok(sums.every(s => s !== original), `a changed ledger kept the checksum: ${sums}`);
  eq(new Set(sums).size, sums.length, 'variants collide;');
});

test('checksum ignores lineage: the same rows from differently named and ordered files match', () => {
  const body = bodyOf(generateSampleCSV({ seed: 5 }));
  const a = mergeAll([slice(body, 0, 250, 'january.csv'), slice(body, 200, body.length, 'june.csv')]).ledger;
  const b = mergeAll([slice([...body].reverse(), 0, body.length, 'everything-newest-first.csv')]).ledger;
  eq(a.checksum, b.checksum);
  ok(JSON.stringify([...a.src]) !== JSON.stringify([...b.src]), 'the two ledgers should differ in lineage');
});

// ---- lineage ----
test('lineage: src and line point at the file and line where each row was first seen', () => {
  const texts = [
    [HEADER, '2026-02-01,RENT,-950.00', '2026-02-03,LIDL,-23.10'].join('\n'),
    [HEADER, '2026-02-03,LIDL,-23.10', '2026-02-04,METRO,-2.00'].join('\n'),
  ];
  const { ledger } = mergeAll(texts.map((t, i) => parseFile(`f${i}.csv`, t)));
  eq(ledger.n, 3);
  eq(ledger.files.map(f => f.name), ['f0.csv', 'f1.csv']);
  for (let i = 0; i < ledger.n; i++) {
    const sourceLine = texts[ledger.src[i]].split('\n')[ledger.line[i] - 1];
    ok(sourceLine.includes(ledger.dict[ledger.desc[i]]), `row ${i} points at "${sourceLine}"`);
  }
  const lidl = ledger.dict.indexOf('LIDL');
  const row = [...ledger.desc].indexOf(lidl);
  eq([ledger.src[row], ledger.line[row]], [0, 3], 'the duplicate keeps its first source;');
});

test('quarantined rows travel with the ledger, tagged with their file', () => {
  const good = parseFile('good.csv', [HEADER, '2026-02-01,RENT,-950.00'].join('\n'));
  const dirty = parseFile('dirty.csv', [HEADER, '2026-02-31,GHOST,-1.00', '2026-02-02,LIDL,-5.00', '2026-02-03,FREE,0.00'].join('\n'));
  const { ledger, receipts } = mergeAll([good, dirty]);
  eq(ledger.quarantine.map(q => [q.file, q.fileName, q.line, q.reason]), [[1, 'dirty.csv', 2, 'impossible_date'], [1, 'dirty.csv', 4, 'zero_amount']]);
  eq([receipts[1].rowsRead, receipts[1].loaded, receipts[1].duplicates, receipts[1].quarantined], [3, 1, 0, 2]);
  ok(receipts.every(balances), 'receipt identity');
});

// ---- ledgerFromTransactions ----
test('ledgerFromTransactions gives the same ledger as parsing the same CSV', () => {
  for (const seed of [1, 2, 3, 42]) {
    const text = generateSampleCSV({ seed });
    const fromRows = ledgerFromTransactions(loadTransactions(text));
    const fromText = mergeAll([parseFile('a.csv', text)]).ledger;
    eq(content(fromRows), content(fromText), `seed ${seed};`);
  }
});

// ---- added by stream B: cases the suite above does not reach ----
test('invariant: three files with different descriptions give one ledger in all six import orders', () => {
  for (let seed = 1; seed <= 8; seed++) {
    // b and c bring descriptions a never had, so every order renumbers the sorted dictionary differently on the way
    const body = bodyOf(generateSampleCSV({ seed })), other = bodyOf(generateSampleCSV({ seed: seed + 100, months: 5 }));
    const tag = (lines, word) => lines.map(l => l.replace('",', ` ${word}",`));
    const a = slice(body, 0, 220, 'a.csv'), b = slice([...body.slice(180), ...tag(other.slice(0, 40), 'ZZ')], 0, Infinity, 'b.csv'), c = slice(tag(other, 'AA'), 20, Infinity, 'c.csv');
    const orders = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]].map(o => mergeAll(o));
    for (const o of orders.slice(1)) eq(content(o.ledger), content(orders[0].ledger), `seed ${seed};`);
    ok(orders.every(o => o.receipts.every(balances)), 'receipts balance');
    eq(orders[0].ledger.dict, [...new Set(orders[0].ledger.dict)].sort(), 'the dictionary stays sorted and duplicate-free;');
  }
});

test('the same rows exported in another bank format are duplicates, not new rows', () => {
  const body = bodyOf(generateSampleCSV({ seed: 3 }));
  const iso = slice(body, 0, body.length, 'iso.csv');
  const spanish = ['Fecha;Concepto;Importe', ...body.map(l => {
    const [date, description, amount] = l.split(/,"|",/);
    return `${date.slice(8)}/${date.slice(5, 7)}/${date.slice(0, 4)};${description};${amount.replace('.', ',')}`;
  })].join('\r\n');
  const es = parseFile('es.csv', spanish);
  eq([es.format.delimiter, es.format.dateOrder, es.format.decimal], [';', 'dmy', ',']);
  const both = mergeAll([iso, es]);
  eq(content(both.ledger), content(mergeAll([iso]).ledger));
  eq([both.receipts[1].loaded, both.receipts[1].duplicates], [0, iso.n]);
});

test('checksum: one cent added to each row in turn gives as many checksums as distinct contents; amounts beyond 32 bits count', () => {
  const file = parseFile('a.csv', generateSampleCSV({ seed: 8, months: 6 }));
  const original = mergeFile(emptyLedger(), file).ledger.checksum;
  const sums = new Set(), contents = new Set();
  for (let i = 0; i < file.n; i++) {
    const cents = file.cents.slice(); cents[i] += 1;
    const l = mergeFile(emptyLedger(), { ...file, cents }).ledger;
    sums.add(l.checksum);
    contents.add(Array.from({ length: l.n }, (_, r) => `${l.day[r]}|${l.dict[l.desc[r]]}|${l.cents[r]}`).join('\n'));
  }
  eq(sums.size, contents.size);
  ok(contents.size > file.n - 5 && !sums.has(original), 'every edit changed the checksum');
  // a 21.5M yen row is 2,150,000,000 cents: more than an Int32 holds, exact in a Float64
  const yen = parseFile('yen.csv', [HEADER, '2026-04-25,"HOUSE DEPOSIT","-21,500,000"', '2026-04-26,"SALARY","320,000"'].join('\n'));
  const l = mergeFile(emptyLedger(), yen).ledger;
  eq([...l.cents], [-2_150_000_000, 32_000_000]);
  const highBitsOnly = { ...yen, cents: Float64Array.from(yen.cents, (c, i) => (i === 0 ? c - 2 ** 32 : c)) };
  ok(mergeFile(emptyLedger(), highBitsOnly).ledger.checksum !== l.checksum, 'a change in the high bits alone must change the checksum');
});

test('receipt identity holds for dirty, overlapping and re-imported files; copies inside one file are not duplicates', () => {
  const dirty = seed => {
    const body = bodyOf(generateSampleCSV({ seed, months: 4 }));
    return parseFile(`dirty-${seed}.csv`, [HEADER, ...body.slice(0, 60), '2026-02-31,"NO SUCH DAY",-1.00', '2026-01-08,"WORDS",abc', '2026-01-09,TOO, MANY,-3.00',
      '2026-01-07,"ZERO",0.00', ',"NO DATE",-3.00', '2026-01-02,BAR "EL RINCON,-10.00', ...body.slice(40, 90)].join('\n'));
  };
  const files = [dirty(1), dirty(2), dirty(1), parseFile('clean.csv', generateSampleCSV({ seed: 1, months: 4 }))];
  const { ledger, receipts } = mergeAll(files);
  for (const [i, r] of receipts.entries()) {
    ok(balances(r), `receipt ${i} does not balance: ${JSON.stringify(r)}`);
    eq([r.file, r.name, r.size, r.rowsRead, r.quarantined, r.loaded + r.duplicates], [i, files[i].name, files[i].bytes, files[i].rowsRead, files[i].quarantined.length, files[i].n]);
    eq(r.format, files[i].format);
  }
  eq(receipts.map(r => r.quarantined), [6, 6, 6, 0]);
  eq([receipts[0].loaded, receipts[0].duplicates], [110, 0], 'lines 40-59 appear twice in the first file and both copies load;');
  eq([receipts[2].loaded, receipts[2].duplicates], [0, 110], 'the re-import loads nothing;');
  eq(mergeAll([files[0], files[3]]).receipts[1].duplicates, 90, 'the clean export repeats the 90 distinct lines the dirty one had;');
  eq(ledger.n, receipts.reduce((sum, r) => sum + r.loaded, 0));
  eq(ledger.files, receipts);
  // the third file is the first one again: its rejected rows are already listed, once
  eq(ledger.quarantine.map(q => q.file), [...Array(6).fill(0), ...Array(6).fill(1)]);
  eq(Object.keys(ledger.quarantine[0]), ['file', 'fileName', 'line', 'raw', 'reason', 'detail']);
  eq(ledger.quarantine.slice(0, 6).map(q => q.reason), ['impossible_date', 'bad_amount', 'column_count', 'zero_amount', 'missing_date', 'unterminated_quote']);
  eq(ledger.quarantine[0].raw, '2026-02-31,"NO SUCH DAY",-1.00');
});

test('mergeFile returns new typed columns trimmed to n, leaves the file result untouched, and logs an empty file', () => {
  const body = bodyOf(generateSampleCSV({ seed: 4 }));
  const a = slice(body, 0, 80, 'a.csv'), b = slice(body, 50, 200, 'b.csv');
  const first = mergeFile(emptyLedger(), a).ledger;
  const lineage = JSON.stringify([[...first.src], [...first.line], first.files, first.quarantine]), fileBefore = JSON.stringify([[...b.day], [...b.cents], [...b.desc], b.dict, [...b.line]]);
  const second = mergeFile(first, b).ledger;
  eq(JSON.stringify([[...first.src], [...first.line], first.files, first.quarantine]), lineage, 'input ledger lineage changed;');
  eq(JSON.stringify([[...b.day], [...b.cents], [...b.desc], b.dict, [...b.line]]), fileBefore, 'input file changed;');
  ok(second.day !== first.day && second.files !== first.files && second.dict !== first.dict, 'new arrays');
  ok(second.day instanceof Int32Array && second.cents instanceof Float64Array && second.desc instanceof Uint32Array && second.src instanceof Uint32Array && second.line instanceof Uint32Array, 'column types');
  eq([second.n, second.day.length, second.cents.length, second.desc.length, second.src.length, second.line.length], Array(6).fill(200));
  const empty = mergeFile(second, parseFile('empty.csv', HEADER));
  eq(content(empty.ledger), content(second));
  eq([empty.receipt.file, empty.receipt.rowsRead, empty.receipt.loaded, empty.ledger.files.length], [2, 0, 0, 3]);
});

test('ledgerFromTransactions: integer cents from float amounts, synthetic file name and line numbers', () => {
  const l = ledgerFromTransactions([{ date: '2026-01-02', description: 'b', amount: -0.1 }, { date: '2026-01-01', description: 'a', amount: 0.29 }], 'mine');
  eq([[...l.cents], l.dict, [...l.line], l.files[0].name, l.files[0].loaded], [[29, -10], ['a', 'b'], [3, 2], 'mine', 2]);
  eq(ledgerFromTransactions(loadTransactions(generateSampleCSV())).files[0].name, 'transactions');
  eq(content(ledgerFromTransactions([])), content(emptyLedger()));
});

test('re-importing a file does not list its quarantined rows twice, but the receipt still counts them', () => {
  const dirty = parseFile('dirty.csv', [HEADER, '2026-02-31,GHOST,-1.00', '2026-02-02,LIDL,-5.00'].join('\n'));
  const { ledger, receipts } = mergeAll([dirty, dirty]);
  eq(ledger.quarantine.length, 1);
  eq(receipts.map(r => [r.rowsRead, r.loaded, r.duplicates, r.quarantined]), [[2, 1, 0, 1], [2, 0, 1, 1]]);
  // the same line number in a different file is a different row
  const other = parseFile('other.csv', [HEADER, '2026-02-31,GHOST,-1.00'].join('\n'));
  eq(mergeAll([dirty, other]).ledger.quarantine.length, 2);
});
