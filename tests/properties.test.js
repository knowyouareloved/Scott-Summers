// Property tests for ingest + ledger over seeded messy inputs.
// One statement is cut into overlapping windows, each window is written the way a
// different bank would export it (ISO / Spanish / US debit-credit, LF or CRLF), malformed
// rows are slipped in, and the files are imported in a shuffled order. Whatever the cut,
// the formats and the order, the ledger must be exactly the statement, and every row of
// every file must be accounted for.
import { test, eq, ok } from './harness.js';
import { parseFile, createFileParser } from '../src/engine/ingest.js';
import { emptyLedger, mergeFile } from '../src/engine/ledger.js';
import { mulberry32, generateRows, formatRows } from '../bench/gen.mjs';

const SEEDS = 60;
const BAD = {
  iso: ['2026-13-45,"NOT A DATE",-1.00', '2026-02-31,"IMPOSSIBLE",-1.00', '2026-01-05,"NO AMOUNT",abc', '2026-01-05,"ZERO",0.00', 'just one field'],
  es: ['31/02/2026;IMPOSIBLE;-1,00', '05/01/2026;SIN IMPORTE;n/d', '05/01/2026;CERO;0,00', '05/01/2026;DEMASIADAS;COLUMNAS;-1,00', ';SIN FECHA;-1,00'],
  us: ['02/31/2026,IMPOSSIBLE,1.00,', '01/05/2026,NO AMOUNT,abc,', '01/05/2026,ZERO,0.00,', 'just one field', ',NO DATE,1.00,'],
};
const content = l => ({ n: l.n, day: [...l.day], cents: [...l.cents], desc: [...l.desc], dict: l.dict, checksum: l.checksum });
const merge = files => files.reduce((acc, f) => {
  const { ledger, receipt } = mergeFile(acc.ledger, f);
  return { ledger, receipts: [...acc.receipts, receipt] };
}, { ledger: emptyLedger(), receipts: [] });
const shuffled = (xs, rand) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

/** One seeded scenario: the statement's rows and the messy files cut from it. */
function scenario(seed) {
  const rand = mulberry32(seed * 104729 + 7);
  const rows = generateRows({ rows: 500, years: 1, seed, refShare: 0.3 });
  const k = 2 + Math.floor(rand() * 3), step = Math.ceil(rows.length / k);
  const files = [];
  let injected = 0;
  for (let i = 0; i < k; i++) {
    // windows cover every row and overlap their neighbours by up to half a step
    const from = Math.max(0, i * step - Math.floor(rand() * step * 0.5));
    const to = Math.min(rows.length, (i + 1) * step + Math.floor(rand() * step * 0.5));
    const part = rows.slice(from, to);
    const format = ['iso', 'es', 'us'][Math.floor(rand() * 3)];
    const extraLines = [];
    const dirt = Math.floor(rand() * 5);
    for (let d = 0; d < dirt; d++) {
      extraLines.push({ before: 1 + Math.floor(rand() * (part.length - 1)), raw: BAD[format][Math.floor(rand() * BAD[format].length)] });
    }
    injected += dirt;
    const text = formatRows(rand() < 0.5 ? part : [...part].reverse(), {   // some banks export newest first
      format, eol: rand() < 0.5 ? '\n' : '\r\n', quoteAll: rand() < 0.3, trailingNewline: rand() < 0.5, extraLines,
    });
    files.push({ name: `export-${seed}-${i}-${format}.csv`, text, good: part.length, dirt });
  }
  return { rows, files, injected, rand };
}
/** The ledger the statement itself gives, written cleanly as one file. */
const truth = rows => merge([parseFile('truth.csv', formatRows(rows))]).ledger;

test(`overlapping exports in mixed formats and any order rebuild the statement exactly (${SEEDS} seeds)`, () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { rows, files, rand } = scenario(seed);
    const expected = content(truth(rows));
    eq(expected.n, rows.length, `seed ${seed}: the clean statement loads completely;`);
    const parsed = files.map(f => parseFile(f.name, f.text));
    const a = merge(shuffled(parsed, rand)).ledger, b = merge(shuffled(parsed, rand)).ledger;
    eq(content(a), expected, `seed ${seed}: ledger differs from the statement;`);
    eq(content(b), expected, `seed ${seed}: a second import order gave a different ledger;`);
  }
});

test(`every row of every file is accounted for, and exactly the seeded bad rows are quarantined (${SEEDS} seeds)`, () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { rows, files, injected, rand } = scenario(seed);
    const parsed = files.map(f => parseFile(f.name, f.text));
    parsed.forEach((p, i) => {
      eq(p.rowsRead, files[i].good + files[i].dirt, `seed ${seed} file ${i}: rows read;`);
      eq(p.quarantined.length, files[i].dirt, `seed ${seed} file ${i}: quarantined ${JSON.stringify(p.quarantined.map(q => q.reason))};`);
    });
    const { ledger, receipts } = merge(shuffled(parsed, rand));
    for (const r of receipts) eq(r.rowsRead, r.loaded + r.duplicates + r.quarantined, `seed ${seed} ${r.name}: receipt identity;`);
    const sum = key => receipts.reduce((acc, r) => acc + r[key], 0);
    eq(sum('loaded'), rows.length, `seed ${seed}: rows loaded across files;`);
    eq(sum('quarantined'), injected, `seed ${seed}: quarantined across files;`);
    eq(ledger.quarantine.length, injected, `seed ${seed}: quarantine list;`);
  }
});

test('importing everything a second time loads nothing and leaves the checksum alone', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { files } = scenario(seed);
    const parsed = files.map(f => parseFile(f.name, f.text));
    const once = merge(parsed), twice = merge([...parsed, ...parsed]);
    eq(twice.ledger.checksum, once.ledger.checksum, `seed ${seed};`);
    eq(twice.receipts.slice(parsed.length).map(r => r.loaded), parsed.map(() => 0), `seed ${seed}: second pass loaded rows;`);
  }
});

test('feeding a messy file to the parser in arbitrary chunks gives the identical result', () => {
  const plain = r => ({ ...r, day: [...r.day], cents: [...r.cents], desc: [...r.desc], line: [...r.line] });
  for (let seed = 1; seed <= 20; seed++) {
    const { files, rand } = scenario(seed);
    for (const f of files) {
      const whole = plain(parseFile(f.name, f.text));
      const p = createFileParser(f.name);
      for (let at = 0; at < f.text.length;) {
        const size = 1 + Math.floor(rand() * 400);
        p.push(f.text.slice(at, at + size));
        at += size;
      }
      ok(JSON.stringify(plain(p.finish())) === JSON.stringify(whole), `seed ${seed} ${f.name}: chunked result differs`);
    }
  }
});
