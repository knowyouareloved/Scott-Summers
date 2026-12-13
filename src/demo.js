// The demo: three overlapping exports of ONE synthetic account, in three different bank
// formats, with a few genuine same-day duplicates and a handful of malformed rows.
//
// Everything is derived from generateSampleCSV() with its defaults, so the ledger the
// engine ends up with is the clean 12-month sample plus the documented genuine duplicates:
// nothing else may get in, and nothing may be lost. Because this file writes every row
// itself, it also knows the import receipt in advance (DEMO_EXPECTED): the tests and the
// browser smoke test compare the engine's counts with these, not with themselves.
import { loadTransactions } from './csv.js';
import { generateSampleCSV } from './sample.js';

export const DEMO_SEED = 2026;

// Same generator as sample.js (not exported there, and sample.js is frozen).
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- The three exports ------------------------------------------------------------------
// Date windows overlap (file 1 ∩ file 2 = 15 Jan – 14 Feb, file 2 ∩ file 3 = 25 May – 20 Jun)
// and cut through the middle of months, as real exports do. Every file holds EVERY ledger
// row inside its window; that is what makes the expected counts simple arithmetic.
//
// `malformed` rows are written verbatim. Each one is wrong under any reasonable reading
// (so its count does not depend on a parser's leniency), and dates stay in the file's own
// order so a bad row cannot flip the date-order inference for the good ones.
const EXPORTS = [
  {
    // ISO dates, comma, every description quoted, oldest first, LF.
    name: 'cuenta-corriente_2025-10-01_2026-02-14.csv',
    from: '2025-10-01', to: '2026-02-14',
    header: 'Date,Description,Amount',
    eol: '\n', newestFirst: false, trailingNewline: false,
    row: t => `${t.date},${quote(t.description, ',', true)},${signed(t.cents, '.')}`,
    malformed: [
      { kind: 'impossible_date', raw: '2025-11-31,"TABERNA LA CANTABRA",-18.40' },     // 31 November
      { kind: 'missing_date', raw: ',"COMISION MANTENIMIENTO CUENTA",-6.00' },
      { kind: 'bad_amount', raw: '2025-12-15,"CARD AUTHORISATION HOLD",pending' },
      { kind: 'column_count', raw: '2026-01-31,"BALANCE CARRIED FORWARD"' },           // 2 fields, 3 expected
    ],
  },
  {
    // Spanish export: semicolons, dd/mm/yyyy, 1.234,56, newest first, CRLF.
    name: 'movimientos_15-01-2026_20-06-2026.csv',
    from: '2026-01-15', to: '2026-06-20',
    header: 'Fecha;Concepto;Importe',
    eol: '\r\n', newestFirst: true, trailingNewline: false,
    row: t => `${dmy(t.date)};${quote(t.description, ';')};${signed(t.cents, ',')}`,
    malformed: [
      { kind: 'impossible_date', raw: '31/02/2026;SUSHI YA;-24,00' },                  // 31 February
      { kind: 'zero_amount', raw: '12/05/2026;AJUSTE DE REDONDEO;0,00' },
      { kind: 'bad_amount', raw: '03/04/2026;BIZUM PENDIENTE DE CONFIRMAR;n/d' },
      { kind: 'column_count', raw: '20/03/2026;CAFE; BAR LA ESQUINA;-3,20' },          // unquoted ; in the text: 4 fields
      // A quote that never closes, somewhere in the middle of the file. v1 reads everything
      // after it as one giant cell; the engine quarantines this line and carries on.
      { kind: 'unterminated_quote', raw: '18/02/2026;"GLOVO APP ORDER;-12,50' },
    ],
  },
  {
    // US-style statement: mm/dd/yyyy, separate Debit and Credit columns, oldest first.
    name: 'statement_05-25-2026_09-30-2026.csv',
    from: '2026-05-25', to: '2026-09-30',
    header: 'Transaction Date,Payee,Debit,Credit',
    eol: '\n', newestFirst: false, trailingNewline: true,
    row: t => `${mdy(t.date)},${quote(t.description, ',')},${t.cents < 0 ? plain(-t.cents) : ''},${t.cents > 0 ? plain(t.cents) : ''}`,
    malformed: [
      { kind: 'impossible_date', raw: '06/31/2026,PIZZA MARZANO,21.50,' },             // 31 June
      { kind: 'bad_date', raw: 'PENDING,CARD AUTHORISATION HOLD,15.00,' },
      { kind: 'zero_amount', raw: '08/02/2026,BALANCE ADJUSTMENT,0.00,' },
      { kind: 'column_count', raw: '09/14/2026,STATEMENT SUBTOTAL' },                  // 2 fields, 4 expected
    ],
  },
];

// One genuine duplicate goes in each of these date ranges: only in file 1, in the overlap
// of files 1 and 2, and in the overlap of files 2 and 3. A genuine duplicate is the same
// café, same day, same amount, twice: two real purchases that de-dup must not merge.
const DUPLICATE_RANGES = [
  ['2025-10-01', '2026-01-14'],
  ['2026-01-15', '2026-02-14'],
  ['2026-05-25', '2026-06-20'],
];
const isCoffee = t => /^(STARBUCKS|CAFE COMERCIAL)/.test(t.description);

// ---- Formatting -------------------------------------------------------------------------
const dmy = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const mdy = iso => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;

/** Quote a text field when it contains the delimiter, a quote or a line break (or always). */
function quote(text, delimiter, always = false) {
  if (!always && !text.includes(delimiter) && !/["\r\n]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

/** 129900 → "1299.00". Built from integer cents so no float formatting is involved. */
const plain = cents => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

/** Signed amount with the given decimal mark; the comma style also groups thousands with dots. */
function signed(cents, decimal) {
  const abs = Math.abs(cents);
  let units = String(Math.floor(abs / 100));
  if (decimal === ',') units = units.replace(/\B(?=(\d{3})+$)/g, '.');
  return `${cents < 0 ? '-' : ''}${units}${decimal}${String(abs % 100).padStart(2, '0')}`;
}

// ---- Construction -----------------------------------------------------------------------
const inRange = (t, from, to) => t.date >= from && t.date <= to;

/** The clean sample as rows with integer cents, in date order. */
function sampleRows() {
  return loadTransactions(generateSampleCSV())
    .map(t => ({ date: t.date, description: t.description, cents: Math.round(t.amount * 100) }));
}

/**
 * The ledger the demo must load: the sample plus one genuine duplicate per range.
 * The seed chooses which small coffee is bought twice (the cheapest one if none is small),
 * so the extra spend never moves the dashboard's headline numbers.
 */
function demoLedger(rand) {
  const rows = sampleRows();
  const duplicates = DUPLICATE_RANGES.map(([from, to]) => {
    const coffees = rows.filter(t => isCoffee(t) && inRange(t, from, to));
    if (!coffees.length) throw new Error(`demo: no coffee between ${from} and ${to} to duplicate`);
    const small = coffees.filter(t => -t.cents < 1000);
    const pool = small.length ? small : [coffees.reduce((a, b) => (-b.cents < -a.cents ? b : a))];
    return pool[Math.floor(rand() * pool.length)];
  });
  const ledger = [];
  for (const t of rows) {
    ledger.push(t);
    if (duplicates.includes(t)) ledger.push({ ...t });   // second copy, right after the first
  }
  return { ledger, duplicates, sampleCount: rows.length };
}

function buildDemo(seed = DEMO_SEED, dirty = true) {
  const rand = mulberry32(seed);
  const { ledger, duplicates, sampleCount } = demoLedger(rand);

  const files = EXPORTS.map(spec => {
    const good = ledger.filter(t => inRange(t, spec.from, spec.to));
    if (spec.newestFirst) good.reverse();
    // Slot k means "before good row k"; slot good.length is the end of the file.
    const bad = (dirty ? spec.malformed : []).map(m => ({ ...m, slot: Math.floor(rand() * (good.length + 1)) }));
    const lines = [spec.header];
    const malformed = [];
    const flush = slot => {
      for (const m of bad) if (m.slot === slot) { lines.push(m.raw); malformed.push({ line: lines.length, kind: m.kind, raw: m.raw }); }
    };
    good.forEach((t, k) => { flush(k); lines.push(spec.row(t)); });
    flush(good.length);
    return {
      name: spec.name, from: spec.from, to: spec.to,
      text: lines.join(spec.eol) + (spec.trailingNewline ? spec.eol : ''),
      good: good.length, malformed, rowsRead: good.length + malformed.length,
    };
  });
  return { seed, files, ledger, duplicates, sampleCount };
}

/** What importing the three files in order must report, from the date windows alone. */
function expectedReceipt({ files, ledger, duplicates, sampleCount }) {
  const perFile = files.map((f, i) => {
    // A row is a duplicate of an earlier import exactly when an earlier window covers its date.
    const seenBefore = ledger.filter(t => inRange(t, f.from, f.to) && files.slice(0, i).some(e => inRange(t, e.from, e.to))).length;
    const byKind = {};   // keys in alphabetical order, so the object does not depend on the seed
    for (const kind of f.malformed.map(m => m.kind).sort()) byKind[kind] = (byKind[kind] ?? 0) + 1;
    return { name: f.name, rowsRead: f.rowsRead, loaded: f.good - seenBefore, duplicates: seenBefore, quarantined: f.malformed.length, quarantinedByKind: byKind };
  });
  const sum = key => perFile.reduce((a, f) => a + f[key], 0);
  const quarantinedByKind = {};
  for (const kind of files.flatMap(f => f.malformed.map(m => m.kind)).sort()) quarantinedByKind[kind] = (quarantinedByKind[kind] ?? 0) + 1;
  return {
    // Totals over the whole demo. These hold in ANY import order; the per-file split below
    // is for importing the files in the order generateDemoFiles() returns them.
    rowsRead: sum('rowsRead'), loaded: sum('loaded'), duplicates: sum('duplicates'), quarantined: sum('quarantined'),
    files: perFile,
    quarantinedByKind,
    sampleRows: sampleCount,                 // rows in the clean sample
    genuineDuplicates: duplicates.length,    // identical same-day rows added on top, which must survive
    from: ledger[0].date, to: ledger[ledger.length - 1].date,
  };
}

/**
 * The demo's three files, ready for engine.ingest(). `seed` moves the malformed rows around
 * and picks which coffees are bought twice; the counts in DEMO_EXPECTED hold for every seed.
 * `dirty: false` leaves the malformed rows out (used by tests to compare with the v1 parser).
 */
export function generateDemoFiles({ seed = DEMO_SEED, dirty = true } = {}) {
  return buildDemo(seed, dirty).files.map(({ name, text }) => ({ name, text }));
}

/** The rows the demo must end up with: [{ date, description, amount }], date order. */
export function demoLedgerRows({ seed = DEMO_SEED } = {}) {
  return buildDemo(seed).ledger.map(t => ({ date: t.date, description: t.description, amount: t.cents / 100 }));
}

/**
 * Where everything is, for one seed: per file its date window, good-row count and each
 * malformed row with its 1-based line number; plus the genuine duplicates.
 */
export function describeDemo({ seed = DEMO_SEED } = {}) {
  const demo = buildDemo(seed);
  return {
    seed,
    files: demo.files.map(({ name, from, to, good, rowsRead, malformed }) => ({ name, from, to, good, rowsRead, malformed })),
    genuineDuplicates: demo.duplicates.map(t => ({ date: t.date, description: t.description, amount: t.cents / 100 })),
    expected: expectedReceipt(demo),
  };
}

/** The receipt for importing the demo files in order. Computed by construction, not by the engine. */
export const DEMO_EXPECTED = expectedReceipt(buildDemo());
