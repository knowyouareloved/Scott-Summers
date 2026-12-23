// Decode suite: a file's bytes → its text (src/engine/decode.js), and what that means for the
// files banks really write: Windows-1252 with "é" and "€" as single bytes, UTF-16 from a
// spreadsheet, UTF-8 with and without a byte order mark. Runs under Node and in a browser.
import { test, eq, ok } from './harness.js';
import { decodeBytes, encodingNote, readInput, utf8Census } from '../src/engine/decode.js';
import { createEngine } from '../src/engine/engine.js';
import { createClient } from '../src/client.js';

const utf8 = text => new TextEncoder().encode(text);
const CP1252 = new Map([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'].map((ch, k) => [ch, [0x80, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a,
  0x8b, 0x8c, 0x8e, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0x9b, 0x9c, 0x9e, 0x9f][k]]));
/** Text → Windows-1252 bytes; throws for a character the encoding does not have. */
const cp1252 = text => Uint8Array.from(text, ch => {
  const code = CP1252.get(ch) ?? ch.charCodeAt(0);
  if (code > 0xff) throw new Error(`not in Windows-1252: ${ch}`);
  return code;
});
const utf16 = (text, littleEndian, mark = true) => {
  const units = mark ? `\ufeff${text}` : text, bytes = new Uint8Array(units.length * 2);
  new DataView(bytes.buffer).setUint16(0, 0);
  for (let i = 0; i < units.length; i++) new DataView(bytes.buffer).setUint16(2 * i, units.charCodeAt(i), littleEndian);
  return bytes;
};
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Import one file given as bytes, the way the page does. */
async function importBytes(bytes, name = 'bank.csv') {
  const engine = createEngine({ currentYear: 2026 });
  const state = engine.ingest([await readInput(new Blob([bytes]))].map(input => ({ ...input, name })));
  return { state, rows: engine.rows({}, { order: 'asc', limit: 100 }).rows.map(row => [row.date, row.description, row.amount]) };
}

const SPANISH = 'Fecha;Descripción;Importe\r\n05/01/2026;CAFÉ MADRID;-4,50 €\r\n16/01/2026;NÓMINA ACME;1.234,56 €\r\n';
const SPANISH_ROWS = [['2026-01-05', 'CAFÉ MADRID', -4.5], ['2026-01-16', 'NÓMINA ACME', 1234.56]];

test('decode: ASCII and UTF-8 are read as they are; a byte order mark is not part of the text', () => {
  eq(decodeBytes(utf8('Date,Amount\n1,2\n')), { text: 'Date,Amount\n1,2\n', encoding: 'utf-8', marked: false, malformed: 0 });
  eq(decodeBytes(utf8(SPANISH)), { text: SPANISH, encoding: 'utf-8', marked: false, malformed: 0 });
  eq(decodeBytes(join(Uint8Array.of(0xef, 0xbb, 0xbf), utf8(SPANISH))), { text: SPANISH, encoding: 'utf-8', marked: true, malformed: 0 });
  eq(decodeBytes(utf8('日本語 🍣 שלום')).text, '日本語 🍣 שלום');
  eq(decodeBytes(new Uint8Array(0)), { text: '', encoding: 'utf-8', marked: false, malformed: 0 });
});

test('decode: a mark is its exact bytes at the very start, and nothing that only begins like one', () => {
  const text = bytes => { const read = decodeBytes(Uint8Array.from(bytes)); return [read.text, read.encoding, read.marked]; };
  eq(text([0xef, 0xbb, 0x41]), ['ï»A', 'windows-1252', false]);
  eq(text([0xef, 0xbb]), ['ï»', 'windows-1252', false]);
  eq(text([0x41, 0xfe, 0x42, 0x43]), ['AþBC', 'windows-1252', false]);
  eq(text([0xff]), ['ÿ', 'windows-1252', false]);
  eq(text([0xfe]), ['þ', 'windows-1252', false]);
  eq(text([0xff, 0x41, 0x42, 0x43]), ['ÿABC', 'windows-1252', false]);
  eq(text([0xfe, 0xff]), ['', 'utf-16be', true]);
  eq(text([0xff, 0xfe]), ['', 'utf-16le', true]);
  eq(text([0xef, 0xbb, 0xbf]), ['', 'utf-8', true]);
  // a mark in the middle of a UTF-8 file is a character of the text
  eq(decodeBytes(utf8('a\ufeffb')).text, 'a\ufeffb');
});

test('decode: bytes that are not UTF-8 are Windows-1252, where "é" is E9 and "€" is 80', () => {
  const read = decodeBytes(cp1252(SPANISH));
  eq([read.text, read.encoding, read.marked], [SPANISH, 'windows-1252', false]);
  eq(decodeBytes(Uint8Array.of(0x80, 0x99, 0xe9, 0xff, 0x41)).text, '€™éÿA');
  // every byte, against the browser's own table where the platform has one
  const all = Uint8Array.from({ length: 256 }, (_, k) => k);
  let platform = null;
  try { platform = new TextDecoder('windows-1252').decode(all); } catch { /* a build without the legacy encodings */ }
  if (platform !== null) eq(decodeBytes(join(Uint8Array.of(0xe9, 0x20), all)).text, `é ${platform}`);
});

test('decode: UTF-16 by its byte order mark, either way round, and without one when every second byte is zero', () => {
  eq(decodeBytes(utf16(SPANISH, true)), { text: SPANISH, encoding: 'utf-16le', marked: true, malformed: 0 });
  eq(decodeBytes(utf16(SPANISH, false)), { text: SPANISH, encoding: 'utf-16be', marked: true, malformed: 0 });
  eq(decodeBytes(utf16(SPANISH, true, false)), { text: SPANISH, encoding: 'utf-16le', marked: false, malformed: 0 });
  eq(decodeBytes(utf16(SPANISH, false, false)), { text: SPANISH, encoding: 'utf-16be', marked: false, malformed: 0 });
  // an odd last byte is dropped, a lone surrogate stays what it is, and nothing throws
  eq(decodeBytes(Uint8Array.of(0xff, 0xfe, 0x41, 0x00, 0x42)).text, 'A');
  eq(decodeBytes(Uint8Array.of(0xff, 0xfe, 0x00, 0xd8, 0x41, 0x00)).text, '\ud800A');
  // a few NUL bytes do not make a file UTF-16
  eq(decodeBytes(utf8('Date,Amount\n1\u0000,2\n\u0000\u0000')).encoding, 'utf-8');
  eq(decodeBytes(new Uint8Array(64)).encoding, 'utf-8');
});

test('decode: UTF-8 with a few damaged bytes stays UTF-8, and each damaged byte is counted', () => {
  const good = utf8('Fecha;Descripción;Importe\n05/01/2026;CAFÉ;-4,50\n');
  const damaged = join(good, Uint8Array.of(0xe9), utf8('\n'));           // one Latin-1 "é" in a UTF-8 file
  const read = decodeBytes(damaged);
  eq([read.encoding, read.malformed, read.text.endsWith('\ufffd\n')], ['utf-8', 1, true]);
  ok(read.text.includes('Descripción'), 'the valid part is not re-read as Windows-1252');
  // a file cut in the middle of a character
  eq(decodeBytes(utf8('CAFÉ É É É').subarray(0, -1)).malformed, 1);
});

test('utf8Census agrees with the platform about which bytes are valid UTF-8', () => {
  const fatal = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const valid = bytes => { try { fatal.decode(bytes); return true; } catch { return false; } };
  const cases = [
    [0xc3, 0xa9], [0xe2, 0x82, 0xac], [0xf0, 0x9f, 0x8d, 0xa3],                 // é € 🍣
    [0xc0, 0x80], [0xc1, 0xbf], [0xe0, 0x80, 0x80], [0xe0, 0x9f, 0xbf],         // overlong
    [0xed, 0xa0, 0x80], [0xed, 0xbf, 0xbf], [0xed, 0x9f, 0xbf],                 // surrogates, and the last before them
    [0xf4, 0x8f, 0xbf, 0xbf], [0xf4, 0x90, 0x80, 0x80], [0xf5, 0x80, 0x80, 0x80], // the last code point, and past it
    [0xf0, 0x8f, 0xbf, 0xbf], [0xf0, 0x90, 0x80, 0x80],
    [0x80], [0xbf], [0xc3], [0xe2, 0x82], [0xf0, 0x9f, 0x8d], [0xc3, 0x41], [0xe2, 0x82, 0x41], [0xff], [0xfe],
  ];
  for (const bytes of cases) eq(utf8Census(Uint8Array.from(bytes)).malformed === 0, valid(Uint8Array.from(bytes)), `[${bytes.map(b => b.toString(16)).join(' ')}];`);
  const rand = mulberry32(20261222);
  const pool = [0x41, 0x0a, 0x80, 0xbf, 0xc2, 0xc3, 0xe0, 0xe2, 0xed, 0xf0, 0xf4, 0x9f, 0xa0, 0x8f, 0x90, 0xff];
  for (let k = 0; k < 4000; k++) {
    const bytes = Uint8Array.from({ length: 1 + Math.floor(rand() * 8) }, () => (rand() < 0.8 ? pool[Math.floor(rand() * pool.length)] : Math.floor(rand() * 256)));
    const census = utf8Census(bytes);
    if ((census.malformed === 0) !== valid(bytes)) throw new Error(`[${[...bytes].map(b => b.toString(16)).join(' ')}]: census says ${JSON.stringify(census)}`);
    // each malformed byte becomes one U+FFFD or is skipped with the bytes of a broken sequence; never more
    ok(census.wellFormed + census.malformed <= bytes.length);
  }
});

test('a Windows-1252 export loads the rows its UTF-8 twin loads: Spanish, French and German', async () => {
  const fromUtf8 = await importBytes(utf8(SPANISH)), fromLegacy = await importBytes(cp1252(SPANISH));
  eq(fromLegacy.rows, SPANISH_ROWS);
  eq(fromLegacy.state.run.ledger.checksum, fromUtf8.state.run.ledger.checksum);
  eq(fromLegacy.state.run.quarantine.total, 0, 'read as UTF-8, "4,50 €" was not an amount and both rows were set aside;');
  // "Libellé", "Débit" and "Crédit" are found, which as U+FFFD they were not: the file was refused
  const french = await importBytes(cp1252('Date;Libellé;Débit;Crédit\n05/01/2026;CAFÉ DE LA GARE;4,50;\n06/01/2026;SALAIRE;;2500,00\n'));
  eq(french.rows, [['2026-01-05', 'CAFÉ DE LA GARE', -4.5], ['2026-01-06', 'SALAIRE', 2500]]);
  // "März" is a month again
  const german = await importBytes(cp1252('Buchungstag;Verwendungszweck;Betrag\n5. März 2026;BÄCKEREI MÜLLER;-4,50\n15. Mai 2026;MIETE;-900,00\n'));
  eq(german.rows, [['2026-03-05', 'BÄCKEREI MÜLLER', -4.5], ['2026-05-15', 'MIETE', -900]]);
  // and the receipt says what was assumed about the bytes
  const notes = fromLegacy.state.run.files[0].format.notes;
  ok(notes.some(note => /^the file is not UTF-8 and was read as Windows-1252/.test(note)), JSON.stringify(notes));
  eq(fromUtf8.state.run.files[0].format.notes.filter(note => /UTF|Windows/.test(note)), []);
});

test('one statement in five encodings is one ledger: the same checksum, and imported together it is one file five times', async () => {
  const encodings = [utf8(SPANISH), join(Uint8Array.of(0xef, 0xbb, 0xbf), utf8(SPANISH)), cp1252(SPANISH), utf16(SPANISH, true), utf16(SPANISH, false)];
  const sums = [];
  for (const bytes of encodings) sums.push((await importBytes(bytes)).state.run.ledger.checksum);
  eq(new Set(sums).size, 1, sums.join(' '));
  const engine = createEngine({ currentYear: 2026 });
  const inputs = await Promise.all(encodings.map(async (bytes, k) => ({ ...await readInput(new Blob([bytes])), name: `copy-${k}.csv` })));
  const { run } = engine.ingest(inputs);
  eq([run.ledger.rows, run.ledger.checksum, run.totals.duplicates], [2, sums[0], 8]);
});

test('the client reads a file\'s bytes through the same decoder when the engine runs in the page', async () => {
  const client = createClient({ forceSync: true });
  const blob = new Blob([cp1252(SPANISH)]);
  blob.name = 'legacy.csv';
  const state = await client.ingest([blob]);
  eq([state.run.ledger.rows, state.run.quarantine.total, state.run.files[0].name], [2, 0, 'legacy.csv']);
  // text that was never bytes is taken as it is
  const again = await client.ingest([{ name: 'text.csv', text: SPANISH }]);
  eq([again.run.ledger.rows, again.run.files[1].duplicates], [2, 2]);
  client.close();
});

test('encodingNote: nothing to say about UTF-8 or a marked file; a sentence about every guess', () => {
  eq(encodingNote(undefined), '');
  eq(encodingNote({ encoding: 'utf-8', marked: false, malformed: 0 }), '');
  eq(encodingNote({ encoding: 'utf-8', marked: true, malformed: 0 }), '');
  eq(encodingNote({ encoding: 'utf-16le', marked: true, malformed: 0 }), '');
  eq(encodingNote({ encoding: 'utf-16be', marked: true, malformed: 0 }), '');
  eq(encodingNote({ encoding: 'utf-16le', marked: false, malformed: 0 }), 'read as UTF-16: every second byte of the file is zero');
  eq(encodingNote({ encoding: 'utf-16be', marked: false, malformed: 0 }), 'read as UTF-16 (big-endian): every second byte of the file is zero');
  eq(encodingNote({ encoding: 'utf-8', marked: false, malformed: 1 }), '1 byte of the file is not valid UTF-8 and is shown as \ufffd');
  eq(encodingNote({ encoding: 'utf-8', marked: true, malformed: 3 }), '3 bytes of the file are not valid UTF-8 and are shown as \ufffd');
  ok(/Windows-1252 \(Western European\)/.test(encodingNote({ encoding: 'windows-1252', marked: false, malformed: 0 })));
});

test('readInput: a File or Blob is decoded, { name, text } is handed back untouched, and a large file is not a problem', async () => {
  const given = { name: 'a.csv', text: 'x' };
  ok(await readInput(given) === given);
  const file = new Blob([cp1252('é')]);
  file.name = 'e.csv';
  eq(await readInput(file), { name: 'e.csv', text: 'é', decoded: { encoding: 'windows-1252', marked: false, malformed: 0 } });
  // longer than one step of either hand-written decoder
  const long = `${'é€ '.repeat(20000)}\n`;
  eq(decodeBytes(cp1252(long)).text === long, true);
  eq(decodeBytes(utf16(long, false)).text === long, true);
});

test('an Excel file or a PDF is named for what it is, and the CSV beside it still loads', async () => {
  const file = (name, start) => new File([Uint8Array.from([...start, 0x14, 0x00, 0xff, 0x0a])], name);
  const refused = [
    [file('march.xlsx', [0x50, 0x4b, 0x03, 0x04]), /spreadsheet or a ZIP archive.*save it as CSV/],
    [file('march.xls', [0xd0, 0xcf, 0x11, 0xe0]), /old Excel or Office file.*save it as CSV/],
    [file('march.pdf', [0x25, 0x50, 0x44, 0x46]), /This is a PDF/],
  ];
  const csv = await readInput(new File(['Date,Description,Amount\n2026-03-01,LIDL,-3.20\n'], 'march.csv'));
  for (const [input, reason] of refused) {
    const read = await readInput(input);
    ok(read.text === undefined && reason.test(read.unreadable), `${input.name}: ${read.unreadable}`);
    const { run } = createEngine().ingest([read, csv]);
    eq([run.ledger.rows, reason.test(run.files[0].error)], [1, true], `${input.name} beside a CSV;`);
  }
  // A file that only calls itself .xls, as many banks' exports do, is read for what is in it.
  eq((await readInput(new File(['Date\tDescription\tAmount\n2026-03-01\tLIDL\t-3.20\n'], 'bank.xls'))).unreadable, undefined);
});
