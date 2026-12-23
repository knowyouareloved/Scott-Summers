// Generators for tools/fuzz.mjs. Case i of seed s is always the same input, whatever ran
// before it, so a failure is reproduced by its number alone (--only=i).
//
// Everything here makes inputs; what must hold for them is in checks.mjs.
import { rng } from '../lib.mjs';

// ---------- one statement as text ----------

const HEADERS = [
  ['Date', 'Description', 'Amount'], ['Fecha', 'Concepto', 'Importe'], ['Transaction Date', 'Payee', 'Debit', 'Credit'],
  ['Date', 'Description', 'Type', 'Amount'], ['Transaction Date', 'Post Date', 'Description', 'Category', 'Type', 'Amount'],
  ['Date', 'Details', 'Amount', 'Dr/Cr'], ['Buchungstag', 'Verwendungszweck', 'Betrag'], ['Date', 'Libellé', 'Débit', 'Crédit'],
  ['Date', 'Description', 'Amount', 'Status'],
  ['Started Date', 'Completed Date', 'Description', 'Amount', 'Fee', 'Currency', 'State', 'Balance'],
  ['Trans. Date', 'Post Date', 'Description', 'Amount', 'Category'],
  ['Date', 'Merchant Name', 'Transaction Details', 'Billing Amount', 'Original Amount'],
  ['F. Valor', 'Fecha', 'Concepto', 'Movimiento', 'Importe', 'Saldo'], ['Date', 'Description', 'Amount', 'Debit', 'Credit'],
  ['Date', 'Name', 'Money In', 'Money Out'],
];
const TITLES = ['Statement for account 1234', 'Movimientos', ';;;', '"Title, with comma"', 'Date', 'From 01/01/2026 to 31/01/2026'];
// Descriptions: ordinary ones, names of Object.prototype members, text that looks like a
// formula or like markup, every kind of white space, and encoding debris.
const WORDS = [
  'MERCADONA MADRID', 'NETFLIX.COM', 'STARBUCKS', 'PAYMENT RECEIVED - THANK YOU', 'Refund AMAZON EU', 'SALARY ACME',
  'constructor', '__proto__', 'toString', '=1+1', '', ' ', '\u00a0', 'ünïcödé é', 'e\u0301', '日本語 店', '🍣 sushi', 'שלום',
  '\ud800', '\ufffd\ufffd', 'Ã©Â£', '\u0000', '\u200b', '\u2028', 'a,b', 'a;b', 'a\tb', 'a|b', 'say "hi"', "O'Brien",
  '12345678901234567890', 'line\nbreak', 'cr\rhere', '<img src=x onerror=alert(1)>', 'LIDL ', ' LIDL',
];
// The same list without what Windows-1252 cannot write, for the files that are encoded.
const PLAIN_WORDS = ['MERCADONA MADRID', 'CAFÉ DE LA GARE', 'NÓMINA ACME', 'BÄCKEREI MÜLLER', 'NETFLIX.COM', 'Señor Peña €', 'LIDL', 'O\'Brien', 'a,b', 'say "hi"', 'PAYMENT RECEIVED - THANK YOU', ''];
const MONTHS = ['Jan', 'ene', 'FEB', 'March', 'März', 'avr', 'mai', 'Juni', 'agosto', 'août', 'Dez', 'Foo'];
const TYPES = ['Purchase', 'Payment', 'Debit', 'Credit', 'DR', 'CR', 'Sale', 'Return', 'POS', '', 'Refund', 'Fee', 'x', 'COMPLETED', 'DECLINED', 'PENDING', 'REVERTED'];
const pad = n => String(n).padStart(2, '0');

/** Number of date styles and of amount styles below; the style after the last is "junk". */
export const DATE_STYLES = 12, AMOUNT_STYLES = 13;

function date(r, style) {
  const y = r.chance(0.03) ? r.pick([0, 1, 99, 1899, 1900, 1969, 2199, 2200, 9999]) : 2024 + r.int(3);
  const m = r.chance(0.03) ? r.pick([0, 13, 99]) : 1 + r.int(12);
  const d = r.chance(0.05) ? r.pick([0, 29, 30, 31, 32, 99]) : 1 + r.int(28);
  const Y = String(y).padStart(4, '0'), yy = pad(y % 100);
  switch (style) {
    case 0: return `${Y}-${pad(m)}-${pad(d)}`;
    case 1: return `${pad(d)}/${pad(m)}/${Y}`;
    case 2: return `${pad(m)}/${pad(d)}/${Y}`;
    case 3: return `${pad(d)}.${pad(m)}.${yy}`;
    case 4: return `${yy}/${pad(m)}/${pad(d)}`;
    case 5: return `${Y}${pad(m)}${pad(d)}`;
    case 6: return `${pad(d)}${pad(m)}${Y}`;
    case 7: return `${d} ${r.pick(MONTHS)} ${Y}`;
    case 8: return `${r.pick(MONTHS)} ${d}, ${Y}`;
    case 9: return `${Y}-${pad(m)}-${pad(d)}T${pad(r.int(25))}:${pad(r.int(61))}:00.000Z`;
    case 10: return `${d}/${m}/${yy}`;
    case 11: return `${pad(m)}-${pad(d)}-${yy}`;
    default: return r.pick(['', ' ', 'PENDING', '05/01/2026 - 07/01/2026', '0', '45678', '1/2', '٠١/٠٢/٢٠٢٦', '2026-1-1-1', '٣',
      '1e3', 'NaN', '12/12/12/12', '00/00/0000', '1/1/1', '20260105 junk', '05x01x2026', '20261301']);
  }
}

function amount(r, style) {
  const cents = r.chance(0.05) ? r.pick([0, 1, 99999999999999, 1e13, 1e13 + 1, 9007199254740991]) : r.int(r.pick([1000, 100000, 10000000]));
  const neg = r.chance(0.6) ? '-' : '', whole = String(Math.floor(cents / 100)), frac = pad(cents % 100);
  const grouped = separator => whole.replace(/\B(?=(\d{3})+$)/g, separator);
  switch (style) {
    case 0: return `${neg}${whole}.${frac}`;
    case 1: return `${neg}${grouped('.')},${frac}`;
    case 2: return `${neg}${grouped(',')}.${frac}`;
    case 3: return `${neg}${whole},${frac}`;
    case 4: return `${whole}.${frac}`;
    case 5: return neg ? `(${whole}.${frac})` : `${whole}.${frac}`;
    case 6: return `${neg}${whole}`;
    case 7: return `${neg}${grouped(',')}`;
    case 8: return `${neg}${grouped('.')}`;
    case 9: return `€${neg}${grouped(' ')},${frac}`;
    case 10: return `${whole}.${frac} ${neg ? 'DR' : 'CR'}`;
    case 11: return `${neg}${whole}.${frac}${r.int(1000)}`;
    case 12: return `${whole}.${frac}${neg}`;
    default: return r.pick(['', ' ', '-', '+', '.', ',', '--5', '(-5.00)', '5%', '1e5', 'NaN', 'Infinity', '-0.00', '0', '0,00', '0.001',
      '0.004', '0.005', '1,234', '1.234', '1.2.3', '1,2,3', "1'234.50", '12 34', '\u22125.00', '−1.234,5', 'n/d', '$', 'US$5', '5 x',
      '0x10', '１２.００', '999999999999999999999', '.5', '5.', '1,,2', 'R$ 1.000,00', '- 5', '\u00a05\u00a0', '15.00)', '(15.00']);
  }
}

const cell = (r, text, delimiter, always) => (
  (always || /["\r\n]/.test(text) || text.includes(delimiter)) && !r.chance(0.04) ? `"${text.replace(/"/g, '""')}"` : text);

/**
 * One statement. `style` fixes what would otherwise be drawn: { dates, amounts, delimiter,
 * eol, dirt, words }, so that several files of one account can agree or disagree on purpose.
 */
export function table(r, header, rows, style = {}) {
  const delimiter = style.delimiter ?? r.pick([',', ',', ';', '\t', '|']);
  const eol = style.eol ?? r.pick(['\n', '\n', '\r\n', '\r']);
  const always = r.chance(0.2), dates = style.dates ?? r.int(DATE_STYLES), amounts = style.amounts ?? r.int(AMOUNT_STYLES);
  const dirt = style.dirt ?? r.pick([0, 0, 0.05, 0.3]), words = style.words ?? WORDS;
  const line = cells => cells.map(text => cell(r, text, delimiter, always)).join(delimiter);
  const lines = [];
  if (!style.plain && r.chance(0.1)) for (let k = r.int(4); k >= 0; k--) lines.push(r.pick(TITLES));
  lines.push(line(header));
  const vocabulary = Array.from({ length: 1 + r.int(8) }, () => r.pick(words));
  for (let i = 0; i < rows; i++) {
    if (lines.length > 2 && r.chance(0.08)) { lines.push(lines.at(-1)); continue; }      // a genuine repeat
    if (dirt && r.chance(dirt)) {
      lines.push(r.pick(['', ' ', delimiter.repeat(header.length - 1), delimiter.repeat(header.length + 3), 'TOTAL', '"',
        `"open${delimiter}1`, `a${delimiter}"b"c${delimiter}"`, '""""', `${date(r, dates)}${delimiter}"x`, `x"${delimiter}y`]));
      continue;
    }
    const oneSide = r.chance(0.5);
    let next = 0;
    const cells = header.map(name => {
      const folded = name.toLowerCase();
      const money = () => amount(r, r.chance(dirt / 2) ? AMOUNT_STYLES : amounts);
      if (/date|fecha|valor|buchung/.test(folded)) return date(r, r.chance(dirt / 2) ? DATE_STYLES : r.chance(0.02) ? r.int(DATE_STYLES) : dates);
      if (/debit|débit|out$/.test(folded)) return oneSide || r.chance(0.02) ? money() : '';
      if (/credit|crédit|in$/.test(folded)) return !oneSide || r.chance(0.02) ? money() : '';
      if (/amount|importe|betrag|saldo|balance|fee/.test(folded)) return money();
      if (/type|cr$|status|state|category/.test(folded)) return r.pick(TYPES);
      if (folded === 'currency') return 'EUR';
      return r.chance(0.6) ? vocabulary[next++ % vocabulary.length] : r.pick(words);
    });
    if (dirt && r.chance(dirt / 3)) cells.splice(r.int(cells.length), r.int(2), r.pick(words));
    lines.push(line(cells));
  }
  const mark = !style.plain && r.chance(0.15) ? '\ufeff' : '';
  return mark + lines.join(eol) + (r.chance(0.5) ? eol : '');
}

const JUNK = ['"', '""', ',', ';', '\t', '|', '\n', '\r', '\r\n', '\u0000', '\ufeff', '\ufffd', '\ud83d', '-', '.', '0', '9', ' ',
  '\u00a0', '\u2028', '/', '(', ')', 'é'];

/** A few random edits of a text: insert, delete, repeat, cut, replace, move. */
export function mutateText(r, text) {
  for (let k = 1 + r.int(r.pick([2, 6, 30])); k > 0; k--) {
    const at = r.int(text.length + 1), length = r.int(r.pick([2, 10, 200]));
    switch (r.int(6)) {
      case 0: text = text.slice(0, at) + r.pick(JUNK) + text.slice(at); break;
      case 1: text = text.slice(0, at) + text.slice(at + length); break;
      case 2: text = text.slice(0, at) + text.slice(at, at + length) + text.slice(at); break;
      case 3: text = text.slice(0, at); break;
      case 4: {
        const from = r.pick([',', ';', '.', '/', '-', '\n']), to = r.pick(JUNK);
        text = r.chance(0.3) ? text.replaceAll(from, to) : text.slice(0, at) + text.slice(at).replace(from, to);
        break;
      }
      default: {
        const to = r.int(text.length + 1);
        text = text.slice(0, to) + text.slice(at, at + length) + text.slice(to);
      }
    }
    if (text.length > 400_000) break;
  }
  return text;
}

/** One cell, line or file of an absurd size: the shapes a scanner can be slow or deep on. */
function huge(r, long) {
  const head = 'Date,Description,Amount\n', n = 10 ** (3 + r.int(long ? 4 : 2));
  const body = r.pick([
    () => `2026-01-02,${'9'.repeat(n)},-5\n`, () => `2026-01-02,"${'a"" '.repeat(n / 4)}",-5\n`, () => `2026-01-02,x,${'1'.repeat(n)}\n`,
    () => `${'1/'.repeat(n / 2)},x,1\n`, () => `"${'\n'.repeat(n / 10)}`, () => '"\n'.repeat(n / 10), () => `${','.repeat(n)}\n`,
    () => `2026-01-02,x,${' '.repeat(n)}5\n`, () => `5${' '.repeat(n)}Jan 2026,x,1\n`, () => `2026-01-02,x,${'1,'.repeat(n / 2)}\n`,
    () => `2026-01-02,x,1${'A'.repeat(n)}\n`, () => '2026-01-02,"a\n'.repeat(n / 20), () => `2026-01-02${' '.repeat(n)}x,x,1\n`,
    () => 'x'.repeat(n),
  ])();
  return `${head}${body}2026-01-03,LIDL,-7.50\n`;
}

const KINDS = ['table', 'table', 'table', 'demo', 'demo', 'mutated table', 'mutated table', 'noise', 'huge', 'slice'];

/** One text file: a generated statement, a damaged demo file, noise, or something huge. */
export function textFile(seed, i, demos, long = false) {
  const r = rng(Math.imul(seed, 1000003) + i * 7919), kind = r.pick(KINDS);
  const statement = () => table(r, r.pick(HEADERS), r.pick([0, 1, 3, 12, 40, 150]));
  let text;
  if (kind === 'table') text = statement();
  else if (kind === 'demo') text = mutateText(r, r.pick(demos).text);
  else if (kind === 'mutated table') text = mutateText(r, statement());
  else if (kind === 'huge') text = huge(r, long);
  else if (kind === 'noise') text = Array.from({ length: r.int(300) }, () => r.pick([...JUNK, ...WORDS, 'Date', 'Amount', 'Description'])).join('');
  else {
    const lines = r.pick(demos).text.split(/\r?\n/), from = 1 + r.int(lines.length - 1);
    text = [lines[0], ...lines.slice(from, from + 1 + r.int(40))].join(r.pick(['\n', '\r\n', '\r']));
  }
  return { name: r.chance(0.05) ? 'same-name.csv' : `case-${i}.csv`, kind, text };
}

/**
 * Two files for one case. Every third case cuts one statement into two overlapping slices
 * (which must rebuild the whole); the others pair the case's file with the one before it.
 */
export function textPair(seed, i, demos, long) {
  const a = textFile(seed, i, demos, long);
  if (i % 3 || !a.text.includes('\n')) return [a, i ? textFile(seed, i - 1, demos, long) : null];
  const r = rng(Math.imul(seed, 31) + i);
  const lines = a.text.split('\n'), head = lines.shift(), cut = r.int(lines.length + 1), overlap = r.int(5);
  const slice = (name, part) => ({ name, kind: 'two slices', text: [head, ...part].join('\n') });
  return [slice(`first-${i}.csv`, lines.slice(0, cut + overlap)), slice(`second-${i}.csv`, lines.slice(Math.max(0, cut - r.int(5))))];
}

// ---------- three files of one ledger ----------

// What a file can say about its own date order: nothing (every day is 12 or less), day first,
// month first, year first, and two-digit years either way round.
const ORDER_STYLES = [
  { dates: 1, low: true }, { dates: 2, low: true }, { dates: 1 }, { dates: 2 }, { dates: 0 }, { dates: 3 }, { dates: 4 }, { dates: 10 }, { dates: 11 },
];
// ... and about its decimal mark: nothing ("1,234" alone), a dot, a comma.
const MARK_STYLES = [{ amounts: 7 }, { amounts: 8 }, { amounts: 0 }, { amounts: 3 }, { amounts: 1 }, { amounts: 2 }, { amounts: 6 }];

/** A small statement whose days never pass the 12th when `low`, so that it cannot say its date order. */
function smallStatement(r, header, style, rows) {
  const delimiter = style.delimiter, lines = [header.join(delimiter)];
  for (let i = 0; i < rows; i++) {
    const day = style.low ? 1 + r.int(12) : 13 + r.int(15), month = 1 + r.int(12), year = 2025 + r.int(2);
    const Y = String(year), yy = pad(year % 100);
    const written = { 0: `${Y}-${pad(month)}-${pad(day)}`, 1: `${pad(day)}/${pad(month)}/${Y}`, 2: `${pad(month)}/${pad(day)}/${Y}`,
      3: `${pad(day)}.${pad(month)}.${yy}`, 4: `${yy}/${pad(month)}/${pad(day)}`, 10: `${day}/${month}/${yy}`, 11: `${pad(month)}-${pad(day)}-${yy}` }[style.dates];
    const cells = header.map(name => {
      const folded = name.toLowerCase();
      if (/date|fecha/.test(folded)) return written;
      if (/amount|importe/.test(folded)) return cell(r, amount(r, style.amounts), delimiter, false);
      if (/type|cr$/.test(folded)) return r.pick(['DR', 'CR', 'Debit', 'Credit', 'Purchase', 'Payment', '']);
      return cell(r, r.pick(['LIDL', 'ALDI', 'NETFLIX.COM', 'SALARY ACME', 'PAYMENT RECEIVED - THANK YOU', 'CAFE', 'RENT']), delimiter, false);
    });
    lines.push(cells.join(delimiter));
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Three files that are imported into one ledger in all six orders. Built so that files lend
 * each other a reading: the same header row or not, each file decided or undecided about its
 * date order and its decimal mark, and the lenders agreeing or not. One case in four is
 * three overlapping slices of one demo file instead.
 */
export function threeFiles(seed, i, demos) {
  const r = rng(Math.imul(seed, 2654435761) + i * 104729);
  if (r.chance(0.25)) {
    const lines = r.pick(demos).text.split(/\r?\n/).filter(Boolean), head = lines.shift();
    const a = r.int(lines.length), b = r.int(lines.length), [lo, hi] = a < b ? [a, b] : [b, a];
    const part = (from, to) => `${[head, ...lines.slice(Math.max(0, from), to)].join('\n')}\n`;
    return [part(0, lo + r.int(8)), part(lo - r.int(8), hi + r.int(8)), part(hi - r.int(8), lines.length)]
      .map((text, k) => ({ name: `slice-${i}-${k}.csv`, kind: 'three slices', text }));
  }
  const sameHeader = r.chance(0.6);
  const headers = [['Date', 'Description', 'Amount'], ['Fecha', 'Concepto', 'Importe'], ['Date', 'Details', 'Amount', 'Dr/Cr'], ['Date', 'Description', 'Type', 'Amount']];
  const shared = r.pick(headers), delimiter = r.pick([',', ';', '\t']);
  return [0, 1, 2].map(k => {
    const header = sameHeader || r.chance(0.3) ? shared : r.pick(headers);
    const style = { ...r.pick(ORDER_STYLES), ...r.pick(MARK_STYLES), delimiter: sameHeader ? delimiter : r.pick([',', ';', '\t']) };
    return { name: `ledger-${i}-${k}.csv`, kind: 'three files', text: smallStatement(r, header, style, r.pick([1, 2, 4, 9])) };
  });
}

/**
 * The same statement with white space round every cell (inside the quotes of a quoted cell):
 * spaces, tabs, and the no-break, figure and ideographic spaces a web page leaves behind. A
 * reader that trims its cells sees the statement it was. The header row is left alone.
 */
export function padCells(text, delimiter, seed) {
  const r = rng(seed);
  const space = () => r.pick(['', ' ', '  ', delimiter === '\t' ? ' ' : '\t', '\u00a0', '\u202f', '\u2007', '\u3000']);
  return text.split('\n').map((line, k) => (k === 0 || line === '' ? line : line.split(delimiter).map(cellText => (
    cellText.startsWith('"') && cellText.endsWith('"') && cellText.length > 1
      ? `"${space()}${cellText.slice(1, -1)}${space()}"` : `${space()}${cellText}${space()}`)).join(delimiter))).join('\n');
}

/** A clean statement for padCells: one line per row, no quoted delimiter. */
export function plainStatement(seed, i) {
  const r = rng(Math.imul(seed, 48271) + i * 2147483);
  const header = r.pick([['Date', 'Description', 'Amount'], ['Fecha', 'Concepto', 'Importe'], ['Date', 'Details', 'Amount', 'Dr/Cr']]);
  const style = { ...r.pick(ORDER_STYLES.slice(2)), amounts: r.pick([0, 3, 5, 6, 12]), delimiter: r.pick([';', '\t', '|']) };
  return { name: `plain-${i}.csv`, kind: 'twins', text: smallStatement(r, header, style, r.pick([1, 3, 8, 20])) };
}

// ---------- bytes ----------

const CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
/** Text → Windows-1252 bytes, or null if a character has no byte there. */
export function toWindows1252(text) {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i), high = code > 0xff ? CP1252_HIGH.indexOf(text[i]) : -1;
    if (code > 0xff && high === -1) return null;
    if (code >= 0x80 && code <= 0x9f) return null;                       // C1 controls: not what a file would hold
    bytes[i] = code > 0xff ? 0x80 + high : code;
  }
  return bytes;
}
export function toUtf16(text, littleEndian, mark) {
  const units = mark ? `\ufeff${text}` : text, bytes = new Uint8Array(units.length * 2), view = new DataView(bytes.buffer);
  for (let i = 0; i < units.length; i++) view.setUint16(2 * i, units.charCodeAt(i), littleEndian);
  return bytes;
}
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
};
const UTF8_MARK = Uint8Array.of(0xef, 0xbb, 0xbf);
export const ENCODINGS = ['utf-8', 'utf-8 with a mark', 'utf-16le', 'utf-16be', 'utf-16le without a mark', 'windows-1252'];
export function encode(text, encoding) {
  switch (encoding) {
    case 'utf-8': return new TextEncoder().encode(text);
    case 'utf-8 with a mark': return concat(UTF8_MARK, new TextEncoder().encode(text));
    case 'utf-16le': return toUtf16(text, true, true);
    case 'utf-16be': return toUtf16(text, false, true);
    case 'utf-16le without a mark': return toUtf16(text, true, false);
    default: return toWindows1252(text);
  }
}

// Bytes that break decoders: lone continuation bytes, truncated and overlong sequences,
// surrogates and code points past the end written as UTF-8, marks in the wrong place, NULs.
const BAD_BYTES = [[0x80], [0xbf], [0xc3], [0xe2, 0x82], [0xf0, 0x9f, 0x8d], [0xc0, 0x80], [0xe0, 0x80, 0x80], [0xed, 0xa0, 0x80],
  [0xf4, 0x90, 0x80, 0x80], [0xff], [0xfe], [0xff, 0xfe], [0xfe, 0xff], [0xef, 0xbb, 0xbf], [0x00], [0x00, 0x00], [0x0d], [0x0a], [0x0d, 0x0a],
  [0xe9], [0x80, 0x20], [0x1a], [0xc3, 0xa9]];

/**
 * A file as bytes. `text` is what a correct reader recovers from it, or null when the bytes
 * were damaged on purpose and all that is asked is that nothing breaks.
 */
export function byteFile(seed, i) {
  const r = rng(Math.imul(seed, 40503) + i * 15485863);
  const header = r.pick([['Date', 'Description', 'Amount'], ['Fecha', 'Descripción', 'Importe'], ['Date', 'Libellé', 'Débit', 'Crédit'], ['Buchungstag', 'Verwendungszweck', 'Betrag']]);
  // mixed line ends inside one file: each line draws its own
  let text = table(r, header, r.pick([1, 3, 12, 40]), { words: PLAIN_WORDS, plain: true, eol: '\n', dirt: r.pick([0, 0, 0.05]) });
  if (r.chance(0.5)) text = text.split('\n').map((line, k, all) => (k === all.length - 1 ? line : line + r.pick(['\n', '\r\n', '\r']))).join('');
  const encoding = r.pick(ENCODINGS);
  let bytes = encode(text, encoding);
  if (!bytes) return { name: `bytes-${i}.csv`, kind: 'bytes: utf-8', encoding: 'utf-8', bytes: encode(text, 'utf-8'), text };
  if (!r.chance(0.5)) return { name: `bytes-${i}.csv`, kind: `bytes: ${encoding}`, encoding, bytes, text };
  for (let k = 1 + r.int(r.pick([1, 4, 20])); k > 0; k--) {
    const at = r.int(bytes.length + 1);
    switch (r.int(5)) {
      case 0: bytes = concat(bytes.subarray(0, at), Uint8Array.from(r.pick(BAD_BYTES)), bytes.subarray(at)); break;
      case 1: bytes = bytes.subarray(0, at); break;
      case 2: bytes = concat(bytes.subarray(0, at), bytes.subarray(at + 1 + r.int(3))); break;
      case 3: { const copy = bytes.slice(); if (at < copy.length) copy[at] = r.int(256); bytes = copy; break; }
      default: bytes = concat(bytes.subarray(0, at), Uint8Array.from({ length: 1 + r.int(8) }, () => r.int(256)), bytes.subarray(at));
    }
  }
  return { name: `bytes-${i}.csv`, kind: `bytes: damaged ${encoding}`, encoding, bytes, text: null };
}

// ---------- a ledger with a history, and what a person does to it ----------

/**
 * Files that add up to months of history (the forecast needs four complete months before it
 * says anything), and a list of the things a person then does: corrections, the learning
 * switch, the currency, a file again. `statement` is src/sample.js's generator.
 */
export function history(seed, i, demos, statement) {
  const r = rng(Math.imul(seed, 69069) + i * 32452843);
  const files = [];
  const months = r.pick([1, 2, 4, 5, 7, 13, 26]), year = 2024 + r.int(3), month = 1 + r.int(12);
  const end = `${year}-${pad(month)}-${pad(r.pick([1, 3, 14, 27, 28]))}`;
  let text = statement({ seed: r.int(1e6), months, endDate: end });
  if (r.chance(0.3)) text = mutateText(r, text);
  if (r.chance(0.3)) {
    // a ledger of extremes: a few rows a year apart, the largest amounts that are kept, one merchant only
    const rows = Array.from({ length: 1 + r.int(40) }, () => `${2000 + r.int(30)}-${pad(1 + r.int(12))}-${pad(1 + r.int(28))},${r.pick(['A', 'B', 'RENT', ''])},${r.pick(['-0.01', '-99999999999.99', '100000000000.00', '-5', '-5.00', '7'])}`);
    text = `Date,Description,Amount\n${rows.join('\n')}\n`;
  }
  // Shops with branches that the word list knows nothing about: correcting one branch is what
  // learning exists for, so some corrections aim at them (`search`).
  const shops = ['ZAPFEL MARKT', 'QUORRA BISTRO', 'VELDHUIS FIETSEN'];
  if (r.chance(0.7) && text.startsWith('Date,Description,Amount')) {
    const towns = ['MADRID', 'VALENCIA', 'SEVILLA', 'BILBAO', 'LONDON', 'LEEDS'];   // towns the learner sets aside
    const extra = Array.from({ length: 6 + r.int(30) }, () => `${year - 1}-${pad(1 + r.int(12))}-${pad(1 + r.int(28))},${r.pick(shops)} ${r.pick(towns)} ${100 + r.int(4)},-${1 + r.int(80)}.${pad(r.int(100))}`);
    text = `${text.replace(/\n*$/, '\n')}${extra.join('\n')}\n`;
  }
  files.push({ name: `history-${i}.csv`, kind: 'history', text });
  if (r.chance(0.3)) files.push({ ...r.pick(demos), kind: 'history' });
  if (r.chance(0.2)) files.push({ name: `more-${i}.csv`, kind: 'history', text: statement({ seed: r.int(1e6), months: 1 + r.int(6), endDate: `${year + 1}-0${1 + r.int(9)}-15` }) });
  const steps = Array.from({ length: r.int(10) }, () => r.pick([
    () => ({ op: 'override', pick: r.int(1000), category: r.pick(['Groceries', 'Dining', 'Other', 'Income', 'Housing', 'Subscriptions', null, '']) }),
    () => ({ op: 'override', pick: r.int(1000), category: r.pick(['Not A Category', 'constructor', '__proto__']) }),
    () => ({ op: 'override', search: r.pick(shops), pick: r.int(1000), category: r.pick(['Groceries', 'Dining', 'Transport', 'Shopping']) }),
    () => ({ op: 'override', search: r.pick(shops), pick: r.int(1000), category: r.pick(['Groceries', 'Dining', null]) }),
    () => ({ op: 'learning', on: r.chance(0.5) }),
    () => ({ op: 'currency', code: r.pick(['USD', 'JPY', 'eur', 'GBP']) }),
    () => ({ op: 'again', file: r.int(3) }),
    () => ({ op: 'explain', pick: r.int(1000) }),
  ])());
  return { files, steps };
}

// ---------- the case with number i ----------

/**
 * Case i of a seed, as checks.mjs takes it. Of every ten cases four are one or two text
 * files, one is a statement and its twin with padded cells, one is three files in six orders, two are files as bytes, one goes through the vault
 * and one is a ledger with a history and the things a person does to it.
 * `env` is { demos, statement, long }.
 */
export function caseOf(seed, i, env) {
  const slot = i % 10;
  if (slot === 5) return { kind: 'three', files: threeFiles(seed, i, env.demos) };
  if (slot === 6 || slot === 7) return { kind: 'bytes', files: [byteFile(seed, i)] };
  if (slot === 8) {
    const r = rng(Math.imul(seed, 7) + i);
    const files = Array.from({ length: 1 + r.int(3) }, (_, k) => (r.chance(0.5) ? byteFile(seed, i * 4 + k) : textFile(seed, i * 4 + k, env.demos, false)));
    // one content under two names, and one name for two contents: the vault keeps a content once
    if (r.chance(0.3)) files.push({ ...files[0], name: `copy-of-${files[0].name}` });
    return { kind: 'vault', files, tamperAt: r.int(2 ** 31) };
  }
  if (slot === 9) return { kind: 'history', ...history(seed, i, env.demos, env.statement) };
  if (slot === 4) return { kind: 'twins', files: [plainStatement(seed, i)], padSeed: Math.imul(seed, 31) + i };
  return { kind: 'import', files: textPair(seed, i, env.demos, env.long).filter(Boolean) };
}
