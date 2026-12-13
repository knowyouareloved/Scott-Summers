// Ingest: CSV text (whole or in chunks) → typed-array columns + a quarantine.
//
// The rule this file exists for: every data row is accounted for. A row is either accepted
// into the columns or quarantined with its line number, its raw text and a reason, so
// rowsRead === n + quarantined.length for any input. v1 (src/csv.js) drops rows it cannot
// read without counting them, and a few inputs make it load wrong numbers; those cases are
// handled strictly here and pinned in tests/ingest.test.js.
//
// Some decisions need the whole file, so they are made after the last row, not per row:
//   1. date order      (dd/mm vs mm/dd vs yyyy-mm-dd): majority vote over the date column
//   2. number format   (is ',' a decimal mark or a thousands separator?): vote over the amount column(s)
//   3. unterminated quotes at end of file
//   4. whether a "Type" column (DEBIT / CREDIT) carries the sign of an unsigned amount column
// Until then each row is stored as a compact "shape" (date parts, digit string as a number,
// separator facts), never as a row object.
//
// 1 and 2 can be impossible to decide from one file: an export that happens to hold only
// days 1 to 12 reads equally well as day/month and month/day. So reading is two steps:
//   scan    text → ParsedFile: the shapes plus `evidence`, what this file's own rows prove
//   resolve ParsedFile.resolve(hints) → FileResult under a date order and a decimal mark
// A hint ({ dateOrder, decimal }, e.g. from another export of the same account) is used ONLY
// where the file's own evidence does not decide; evidence in the file always wins. With no
// evidence and no hint the old defaults apply (day/month/year; "1,234" is a thousand) and
// format.notes says so in words. resolve() can be called again with other hints without
// re-reading the text; src/engine/engine.js does that when a later file settles the question.
//
// Only the delimiter sniffing is still shared with v1. Header mapping is this file's own
// (mapColumns): v1's detectColumns takes the first header that contains a keyword, which
// picks "Credit Card" as the credit column and "Value Date" as the amount.
import { detectDelimiter } from '../csv.js';

/** Quarantine reason codes → the sentence shown to the user. */
export const REASONS = {
  column_count: 'The row has a different number of columns than the header.',
  unterminated_quote: 'A quote opens on this line and is never closed properly, so the row cannot be split into columns.',
  missing_date: 'The date cell is empty.',
  bad_date: 'The date cell is not a date this file\'s format can read.',
  impossible_date: 'The date does not exist in the calendar.',
  missing_amount: 'The amount cell is empty.',
  bad_amount: 'The amount cell is not a number this file\'s format can read.',
  zero_amount: 'The amount is zero, so there is nothing to count.',
};

const QUOTE = 34, DOT = 46, COMMA = 44, MINUS = 45, PLUS = 43, SPACE = 32, TAB = 9;
const LF = 10, CR = 13, BOM = 0xfeff, NBSP = 0xa0, NNBSP = 0x202f, APOS = 39;
const MIN_YEAR = 1900, MAX_YEAR = 2199;
// Largest amount accepted, in cents: 100,000,000,000.00. A Float64 holds integers exactly up
// to 2^53 (about 9.007e15), so one row could be far larger and still be exact, but the totals
// are sums: with this limit about 900 rows of the maximum size still add up exactly, and no
// personal account comes near it. Anything above is quarantined as bad_amount.
export const MAX_CENTS = 1e13;
// How many data rows are looked at before the money columns are chosen (see decideColumns).
const PROBE_ROWS = 32;

// Scanner results for one physical line.
const CLOSED = 0, OPEN = 1, FAIL = 2;
// Cell parse results.
const OK = 0, MISSING = 1, BAD = 2;
// Amount shape bits (Uint16 per cell): which separator came last, whether the cell is valid
// with that separator read as a decimal mark / as a thousands separator, digits after it.
const K_DOT = 1, K_COMMA = 2, K_MASK = 3, DEC_OK = 4, THOU_OK = 8, NEG = 16, PRESENT = 32, DECIMALS_SHIFT = 6;

const isBlank = s => s.length === 0 || s.trim() === '';
const isDigit = c => c >= 48 && c <= 57;
const isDateSep = c => c === 47 || c === MINUS || c === DOT || c === SPACE;
const isSpace = c => c === SPACE || c === TAB || c === NBSP || c === NNBSP;
// ASCII hyphen-minus, U+2212 minus, the dashes U+2010 to U+2015 (hyphen, figure dash, en dash,
// em dash, horizontal bar) and the small and full-width hyphen-minus: all mean "negative".
const isMinus = c => c === MINUS || (c > 0x200f && (c === 0x2212 || c <= 0x2015 || c === 0xfe63 || c === 0xff0d));
// Text allowed next to a number: one currency symbol, a 2 to 3 letter code, or both ("US$").
// A single letter is refused: "5 D" or "5 C" is more likely a debit/credit marker than money.
const CURRENCY = /^(?:\p{Sc}|\p{L}{2,3}|\p{L}{1,3}\p{Sc}|\p{Sc}\p{L}{1,3})$/u;
const NOT_TOKEN = /[\s\u00a0\u202f+\-\u2010-\u2015\u2212\ufe63\uff0d]/g;
const pad2 = v => String(v).padStart(2, '0');
const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInMonth = (y, m) => (m === 2 ? (isLeap(y) ? 29 : 28) : m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31);

/** Days since 1970-01-01 for a valid civil date (integer arithmetic; equals toDay() in analyze.js). */
export function daysFromCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400), yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

const grow = arr => { const next = new arr.constructor(arr.length * 2); next.set(arr); return next; };

// ---- header mapping --------------------------------------------------------------------
// Every header is folded (accents off, lower case, punctuation to spaces) and scored per role;
// the best score wins and ties go to the leftmost column, so one clean header per role maps
// exactly as in v1. What the scores encode:
//   - an exact name ("Credit") beats a header that merely contains the word ("In Dispute");
//   - money words count as whole words only: "Checkout Ref" and "Routing" hold no "out";
//   - a header that also says card, number, account, balance, type, date ... is never a money
//     column ("Credit Card", "Card Number", "Value Date", "Outstanding Balance");
//   - "Account Name" is a description only when nothing better exists.
const words = list => new Set(list.split('|'));
const fold = h => h.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const DATE_NAMES = words('date|transaction date|trans date|fecha|fecha operacion|fecha de operacion|fecha de la operacion|datum|buchungstag|buchungsdatum|booking date|posting date|posted date|date posted|posted|booking');
const DATE_START = /^(transaction\s*)?(date|fecha|datum|posted|booking)/;      // v1's pattern
const DATE_WORDS = words('date|fecha|datum');
const DESC_NAMES = new Map([
  ...'description|descripcion|desc|transaction description|concepto|concept|merchant|merchant name|payee|payee name|narrative'.split('|').map(k => [k, 6]),
  ...'details|transaction details|detalle|detalles|memo'.split('|').map(k => [k, 5]),
  ['name', 4],
]);
const DESC_STEM = /^(desc|merchant|payee|concept|detail|narrat|memo)/;
const DESC_ANY = /(desc|merchant|payee|concept|details|narrative|name|memo)/;   // v1's pattern: the last resort
const DESC_NOT = words('account|acct|card|bank|holder|customer|client|user|branch|file|category|type|code|currency|id|number');
const AMOUNT_WORDS = words('amount|amounts|amt|importe|value|valor|betrag|sum|summe|monto');
const DEBIT_WORDS = words('debit|debits|debito|debitos|withdrawal|withdrawals|withdrawn|out|outflow|cargo|cargos|debe|soll');
const CREDIT_WORDS = words('credit|credits|credito|creditos|deposit|deposits|in|inflow|abono|abonos|haber|haben');
const MONEY_NOT = words('card|number|no|nr|num|id|ref|reference|account|acct|type|tipo|code|limit|score|balance|saldo|name|currency|category|rate|status|time');
const MONEY_NOT_INSIDE = /card|balance|saldo|number|limit|date/;
const TYPE_NAMES = words('type|tipo|transaction type|trans type|tipo de movimiento|tipo movimiento|dr cr|cr dr|debit credit|credit debit|d c|c d|dc|indicator|debit credit indicator|credit debit indicator');
// What a cell of the type column may say (folded). Anything else is "does not say".
const TYPE_OUT = words('debit|dr|db|d|withdrawal|cargo|debito|out');
const TYPE_IN = words('credit|cr|c|deposit|abono|credito|in');

/**
 * Header cells → the columns a statement needs:
 *   { date, description, amount: number[], debit: number[], credit: number[], type }
 * date and description are column indices; amount, debit and credit are candidate lists, best
 * first, because the rows get a say before one is chosen (FileParser.decideColumns); type is
 * the index of a "Type"/"Tipo" column or -1. Throws v1's messages when a role has no column.
 */
export function mapColumns(headers) {
  const H = headers.length, folded = headers.map(h => fold(String(h)));
  const best = (score, taken = []) => {
    let at = -1, top = 0;
    for (let i = 0; i < H; i++) { if (taken.includes(i)) continue; const v = score(i); if (v > top) { top = v; at = i; } }
    return at;
  };
  const ranked = (score, taken) => {
    const out = [];
    for (let i = 0; i < H; i++) { if (taken.includes(i)) continue; const v = score(i); if (v > 0) out.push([v, i]); }
    return out.sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(x => x[1]);
  };
  const dateScore = i => {
    const f = folded[i];
    if (DATE_NAMES.has(f)) return 4;
    if (DATE_START.test(f) || DATE_START.test(headers[i].trim().toLowerCase())) return 3;
    return f.split(' ').some(w => DATE_WORDS.has(w)) ? 2 : 0;
  };
  const descScore = i => {
    const f = folded[i];
    if (DESC_NAMES.has(f)) return DESC_NAMES.get(f);
    const ws = f.split(' ');
    if (!ws.some(w => DESC_NOT.has(w))) {
      if (ws.some(w => DESC_STEM.test(w))) return 3;
      if (ws.includes('name')) return 2;
    }
    return DESC_ANY.test(headers[i].toLowerCase()) ? 1 : 0;
  };
  /** [role, score] of a header as a money column, or null. A date-like header is never money. */
  const money = i => {
    const f = folded[i];
    if (!f || dateScore(i) > 0) return null;
    const ws = f.split(' ');
    if (ws.some(w => MONEY_NOT.has(w))) return null;
    const d = ws.some(w => DEBIT_WORDS.has(w)), c = ws.some(w => CREDIT_WORDS.has(w)), a = ws.some(w => AMOUNT_WORDS.has(w));
    const score = ws.length === 1 ? 4 : 3;
    if (d && c) return ['amount', 2];            // "Debit/Credit": one column for both directions
    if (d) return ['debit', score];              // "Debit Amount" is a debit column
    if (c) return ['credit', score];
    if (a) return ['amount', score];
    if (MONEY_NOT_INSIDE.test(f)) return null;
    if (/debit|withdraw|cargo/.test(f)) return ['debit', 1];       // "Withdrawals2026", "Debitos"
    if (/credit|deposit|abono/.test(f)) return ['credit', 1];
    if (/^(amount|importe|betrag)/.test(f)) return ['amount', 1];
    return null;
  };
  const moneyScore = role => i => { const m = money(i); return m && m[0] === role ? m[1] : 0; };

  const date = best(dateScore);
  if (date === -1) throw new Error('Could not find a date column. Expected a header like "Date".');
  const description = best(descScore, [date]);
  if (description === -1) throw new Error('Could not find a description column (e.g. "Description", "Merchant").');
  const taken = [date, description];
  const amount = ranked(moneyScore('amount'), taken), debit = ranked(moneyScore('debit'), taken), credit = ranked(moneyScore('credit'), taken);
  if (!amount.length && !debit.length && !credit.length)
    throw new Error('Could not find an amount column (e.g. "Amount", or "Debit"/"Credit").');
  const type = best(i => (TYPE_NAMES.has(folded[i]) ? 1 : 0), taken);
  return { date, description, amount, debit, credit, type };
}

class FileParser {
  constructor(name, options) {
    this.name = name;
    // Two-digit years: the latest year a statement can plausibly hold is next year (a
    // post-dated row). Injected by tests; otherwise the clock of the machine.
    this.pivotYear = Number.isInteger(options?.currentYear) ? options.currentYear : new Date().getFullYear();
    this.size = 0;
    // line splitter
    this.started = false;      // first character seen (BOM check done)
    this.parts = [];           // pieces of the current, still unterminated line
    this.heldCR = false;       // previous chunk ended in \r: \r or \r\n is decided by the next character
    this.lineNo = 0;
    // record scanner
    this.delim = COMMA;
    this.F = [];               // fields of the record being scanned (reused)
    this.cur = '';             // text of the field being scanned
    this.inQ = false;
    this.qAtStart = false;     // the open quote began its field, so it may legally span lines
    this.pending = null;       // physical lines of a record whose quoted field spans lines
    // header: `map` holds the candidate columns, `cols` the chosen ones; until the choice is
    // made the data records wait in `probe`
    this.map = null; this.cols = null; this.probe = null; this.headers = null; this.H = 0; this.error = null;
    this.columnNote = '';
    // candidate rows (accepted unless resolve() finds a reason)
    this.cap = 1024; this.m = 0;
    this.p0 = new Uint16Array(this.cap); this.p1 = new Uint16Array(this.cap); this.p2 = new Uint16Array(this.cap);
    this.dm = new Uint8Array(this.cap);        // date meta: 1 = year-first shape, 2 = two-digit year
    this.aD = new Float64Array(this.cap); this.aM = new Uint16Array(this.cap);   // amount (or debit) shape
    this.bD = null; this.bM = null;                                             // credit shape (debit/credit layout)
    this.dc = new Uint32Array(this.cap); this.ln = new Uint32Array(this.cap);
    // "Type" column: per row an index into typeCells (the distinct cell texts, at most 255)
    this.ty = null; this.typeCells = []; this.typeIndex = new Map(); this.typeSign = [];
    // Raw line per candidate: resolve() may still have to quarantine it, and a quarantine
    // entry must show the original text. This keeps the file's text alive for as long as the
    // parser (or a ParsedFile made from it) is held.
    this.raws = [];
    this.dictMap = new Map(); this.dictList = [];
    this.quarantined = [];
    // votes
    this.ymdShape = 0; this.otherShape = 0; this.firstOver12 = 0; this.secondOver12 = 0;
    this.voteDot = 0; this.voteComma = 0; this.ambDot = 0; this.ambComma = 0;
    // scratch outputs of the cell parsers
    this.d0 = 0; this.d1 = 0; this.d2 = 0; this.dMeta = 0; this.sD = 0; this.sM = 0;
  }

  // ---- 1. physical lines -------------------------------------------------------------
  // Lines end at \n, \r\n or a lone \r. A \r at the very end of a chunk is held back so the
  // result cannot depend on where the text was split.
  push(chunk) {
    if (!chunk) return;
    this.size += chunk.length;
    let start = 0;
    const n = chunk.length;
    if (!this.started) { this.started = true; if (chunk.charCodeAt(0) === BOM) start = 1; }
    if (this.heldCR) {
      this.heldCR = false;
      if (chunk.charCodeAt(start) === LF) { this.endLine('', '\r\n'); start++; } else this.endLine('', '\r');
    }
    if (chunk.indexOf('\r', start) === -1) {
      for (let j = chunk.indexOf('\n', start); j !== -1; j = chunk.indexOf('\n', start)) {
        this.endLine(chunk.slice(start, j), '\n'); start = j + 1;
      }
    } else {
      for (let i = start; i < n; i++) {
        const c = chunk.charCodeAt(i);
        if (c === LF) { this.endLine(chunk.slice(start, i), '\n'); start = i + 1; }
        else if (c === CR) {
          if (i + 1 === n) { this.parts.push(chunk.slice(start, i)); this.heldCR = true; return; }
          if (chunk.charCodeAt(i + 1) === LF) { this.endLine(chunk.slice(start, i), '\r\n'); i++; } else this.endLine(chunk.slice(start, i), '\r');
          start = i + 1;
        }
      }
    }
    if (start < n) this.parts.push(chunk.slice(start));
  }

  endLine(tail, term) {
    let text = tail;
    if (this.parts.length) { this.parts.push(tail); text = this.parts.join(''); this.parts = []; }
    const replay = this.feed(text, term, ++this.lineNo);
    if (replay) this.drain(replay);
  }

  /** Re-read lines that a failed multi-line record had swallowed. A stack, not recursion, so
   *  a huge swallowed span cannot overflow the call stack. */
  drain(lines) {
    const stack = [{ lines, i: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top.i >= top.lines.length) { stack.pop(); continue; }
      const l = top.lines[top.i++];
      const replay = this.feed(l.text, l.term, l.no);
      if (replay) stack.push({ lines: replay, i: 0 });
    }
  }

  // ---- 2. records --------------------------------------------------------------------
  // Quotes toggle anywhere inside one line, exactly like v1. Across lines the rule is
  // stricter, because that is where v1 loses data: a quoted section may continue onto the
  // next line only if the quote began its field, and it must close right before a delimiter
  // or the end of a line, in a record with the header's column count. If any of that fails,
  // the line where the quote opened is quarantined and reading resumes at the very next line.
  // (A stray opening quote that is later answered by a stray closing quote in exactly the
  // right place is indistinguishable from a real multi-line field; no parser can tell.)
  feed(text, term, no) {
    if (this.error) return null;
    if (this.pending) {
      this.pending.push({ text, term, no });
      const r = this.scan(text, true);
      if (r === OPEN && this.qAtStart) { this.cur += term; return null; }
      if (r !== CLOSED || this.columnCount() !== this.H) return this.failPending('the quoted text does not end where a column ends');
      const lines = this.pending;
      this.pending = null;
      let raw = lines[0].text;
      for (let k = 1; k < lines.length; k++) raw += lines[k - 1].term + lines[k].text;
      this.record(lines[0].no, raw);
      return null;
    }
    if (text.length === 0) return null;                       // blank line: not a row
    if (!this.headers) {
      if (isBlank(text)) return null;
      this.delim = detectDelimiter(text).charCodeAt(0);
      if (this.scan(text, false) === OPEN) this.F.push(this.cur);   // a header is always one line
      this.inQ = false; this.cur = '';
      this.setHeader();
      return null;
    }
    const r = this.scan(text, false);
    if (r === CLOSED) { this.record(no, text); return null; }
    if (r === OPEN && this.qAtStart) { this.pending = [{ text, term, no }]; this.cur += term; return null; }
    this.resetScan();
    this.rowQuarantined(no, text, 'unterminated_quote', 'a quote in the middle of a cell is not closed on this line');
    return null;
  }

  failPending(detail) {
    const lines = this.pending;
    this.pending = null;
    this.resetScan();
    this.rowQuarantined(lines[0].no, lines[0].text, 'unterminated_quote', detail);
    return lines.slice(1);
  }

  resetScan() { this.F.length = 0; this.cur = ''; this.inQ = false; }

  /** Scan one physical line into this.F, continuing an open quote when `continued`. */
  scan(s, continued) {
    const F = this.F, d = this.delim, n = s.length;
    let cur = this.cur, inQ = this.inQ, seg = 0, i = 0, spanning = continued;
    if (!continued) { F.length = 0; cur = ''; inQ = false; }
    while (i < n) {
      if (inQ) {
        const j = s.indexOf('"', i);
        if (j === -1) break;
        if (s.charCodeAt(j + 1) === QUOTE) { cur += s.slice(seg, j + 1); seg = i = j + 2; continue; }   // "" is a literal quote
        cur += s.slice(seg, j); seg = i = j + 1; inQ = false;
        // a quoted section that spans lines must close right before a delimiter or the line end
        if (spanning && j + 1 < n && s.charCodeAt(j + 1) !== d) return FAIL;
        spanning = false;
        continue;
      }
      const c = s.charCodeAt(i);
      if (c === d) { F.push(seg === i ? cur : cur + s.slice(seg, i)); cur = ''; seg = i + 1; }
      else if (c === QUOTE) { cur += s.slice(seg, i); seg = i + 1; inQ = true; this.qAtStart = isBlank(cur); }
      i++;
    }
    if (inQ) { this.cur = cur + s.slice(seg); this.inQ = true; return OPEN; }
    F.push(seg === n ? cur : cur + s.slice(seg));
    this.cur = ''; this.inQ = false;
    return CLOSED;
  }

  /** Number of cells, ignoring empty cells beyond the header's width (trailing delimiters). */
  columnCount() {
    const F = this.F;
    let L = F.length;
    while (L > this.H && isBlank(F[L - 1])) L--;
    return L;
  }

  setHeader() {
    const cells = this.F.map(h => h.trim());
    while (cells.length > 1 && cells[cells.length - 1] === '') cells.pop();
    this.headers = cells; this.H = cells.length;
    try { this.map = mapColumns(cells); }
    catch (e) { this.error = new Error(`${e.message} The headers in ${this.name} are: ${cells.map(h => `"${h}"`).join(', ')}.`); return; }
    this.probe = [];
  }

  /**
   * Choose the money columns once the first PROBE_ROWS records (or the whole file, if it is
   * shorter) can be looked at, then read the waiting records. The count is in records, not
   * characters, so the choice cannot depend on how the text was chunked.
   *
   * A candidate column is good if it holds amounts, unknown if it is empty so far, and bad if
   * most of its cells are not amounts. A good "Amount" column wins (as in v1); otherwise the
   * debit/credit columns are used if they look better than it. If nothing looks like amounts
   * the best-named column is kept, its rows are quarantined one by one, and a note says so.
   */
  decideColumns() {
    const rows = this.probe, map = this.map, H = this.H;
    this.probe = null;
    const keep = this.F;
    const usable = rows.filter(r => { this.F = r.F; return this.columnCount() === H; });
    const quality = c => {
      let good = 0, bad = 0;
      for (const r of usable) { const k = this.amountShape(r.F[c]); if (k === OK) good++; else if (k === BAD) bad++; }
      return bad > good ? 0 : good > 0 ? 2 : 1;
    };
    const pick = (cands, not = -1) => {
      let at = -1, top = -1;
      for (const c of cands) { if (c === not) continue; const q = quality(c); if (q > top) { top = q; at = c; } }
      return [at, top];
    };
    const [amount, qa] = pick(map.amount);
    const [debit, qd] = pick(map.debit);
    const [credit, qc] = pick(map.credit, debit);
    const single = amount !== -1 && (qa === 2 || Math.max(qd, qc) <= qa);
    this.cols = single
      ? { date: map.date, description: map.description, amount, debit: -1, credit: -1, type: map.type }
      : { date: map.date, description: map.description, amount: -1, debit, credit, type: -1 };
    const doubtful = single ? (qa === 0 ? [amount] : []) : [[debit, qd], [credit, qc]].filter(x => x[0] !== -1 && x[1] === 0).map(x => x[0]);
    if (doubtful.length) this.columnNote = `most cells under ${doubtful.map(c => `"${this.headers[c]}"`).join(' and ')} are not amounts: check that the right column was read (headers: ${this.headers.map(h => `"${h}"`).join(', ')})`;
    if (!single) { this.bD = new Float64Array(this.cap); this.bM = new Uint16Array(this.cap); }
    if (this.cols.type !== -1) this.ty = new Uint8Array(this.cap);
    for (const r of rows) { this.F = r.F; this.row(r.no, r.raw); }
    this.F = keep;
  }

  rowQuarantined(line, raw, reason, detail) { this.quarantined.push({ line, raw, reason, detail }); }

  /** One complete data record is in this.F. */
  record(no, raw) {
    if (this.probe) {
      this.probe.push({ no, raw, F: this.F.slice() });
      if (this.probe.length === PROBE_ROWS) this.decideColumns();
      return;
    }
    this.row(no, raw);
  }

  /** Index into typeCells for a cell of the "Type" column; 255 collects everything past 254 distinct texts. */
  typeOf(cell) {
    let k = this.typeIndex.get(cell);
    if (k === undefined) {
      k = Math.min(this.typeCells.length, 255);
      if (k < 255) {
        const f = fold(cell);
        this.typeCells.push(cell.trim()); this.typeSign.push(TYPE_OUT.has(f) ? -1 : TYPE_IN.has(f) ? 1 : 0);
      } else if (this.typeCells.length === 255) { this.typeCells.push('(other)'); this.typeSign.push(0); }
      this.typeIndex.set(cell, k);
    }
    return k;
  }

  row(no, raw) {
    const F = this.F, cols = this.cols;
    const L = this.columnCount();
    if (L !== this.H) {
      let blank = true;
      for (let k = 0; k < F.length && blank; k++) blank = isBlank(F[k]);
      if (blank) return;                                      // ",,," or spaces only: a blank line, like v1
      return this.rowQuarantined(no, raw, 'column_count', `expected ${this.H} columns, found ${L}`);
    }
    const dateCell = F[cols.date];
    const dr = this.dateShape(dateCell);
    const d0 = this.d0, d1 = this.d1, d2 = this.d2, dMeta = this.dMeta;
    let aD = 0, aM = 0, bD = 0, bM = 0, ar;
    if (cols.amount !== -1) {
      ar = this.amountShape(F[cols.amount]); aD = this.sD; aM = this.sM;
    } else {
      const r1 = cols.debit !== -1 ? this.amountShape(F[cols.debit]) : MISSING; aD = this.sD; aM = this.sM;
      const r2 = cols.credit !== -1 ? this.amountShape(F[cols.credit]) : MISSING; bD = this.sD; bM = this.sM;
      ar = r1 === BAD || r2 === BAD ? BAD : r1 === MISSING && r2 === MISSING ? MISSING : OK;
      if (r1 !== OK) { aD = 0; aM = 0; }
      if (r2 !== OK) { bD = 0; bM = 0; }
    }
    if (dr === MISSING && ar === MISSING) {
      let blank = true;
      for (let k = 0; k < F.length && blank; k++) blank = isBlank(F[k]);
      if (blank) return;
    }
    // The date column votes on the file's date order even if the amount is unusable (as in v1).
    if (dr === OK) {
      if (dMeta & 1) this.ymdShape++;
      else { this.otherShape++; if (d0 > 12) this.firstOver12++; if (d1 > 12) this.secondOver12++; }
    }
    if (ar === OK) { this.vote(aM); if (bM) this.vote(bM); }
    if (dr === MISSING) return this.rowQuarantined(no, raw, 'missing_date', '');
    if (dr === BAD) return this.rowQuarantined(no, raw, 'bad_date', `"${dateCell.trim()}" is not day, month and year as numbers`);
    if (ar === MISSING) return this.rowQuarantined(no, raw, 'missing_amount', '');
    if (ar === BAD) {
      const shown = cols.amount !== -1 ? F[cols.amount] : [cols.debit, cols.credit].filter(c => c !== -1).map(c => F[c].trim()).filter(Boolean).join('" / "');
      return this.rowQuarantined(no, raw, 'bad_amount', `"${shown.trim()}" is not a number`);
    }
    if (aD === 0 && bD === 0) return this.rowQuarantined(no, raw, 'zero_amount', '');
    if (this.m === this.cap) this.growColumns();
    const m = this.m++;
    this.p0[m] = d0; this.p1[m] = d1; this.p2[m] = d2; this.dm[m] = dMeta;
    this.aD[m] = aD; this.aM[m] = aM;
    if (this.bD) { this.bD[m] = bD; this.bM[m] = bM; }
    if (this.ty) this.ty[m] = this.typeOf(F[cols.type]);
    this.ln[m] = no; this.raws.push(raw);
    let desc = F[cols.description];
    const first = desc.charCodeAt(0), last = desc.charCodeAt(desc.length - 1);
    if (first <= SPACE || last <= SPACE || first >= NBSP || last >= NBSP) desc = desc.trim();
    let code = this.dictMap.get(desc);
    if (code === undefined) { code = this.dictList.length; this.dictMap.set(desc, code); this.dictList.push(desc); }
    this.dc[m] = code;
  }

  growColumns() {
    this.cap *= 2;
    for (const k of ['p0', 'p1', 'p2', 'dm', 'aD', 'aM', 'dc', 'ln']) this[k] = grow(this[k]);
    if (this.bD) { this.bD = grow(this.bD); this.bM = grow(this.bM); }
    if (this.ty) this.ty = grow(this.ty);
  }

  vote(meta) {
    const kind = meta & K_MASK;
    if (!kind) return;
    const dec = meta & DEC_OK, thou = meta & THOU_OK;
    if (dec && thou) { if (kind === K_DOT) this.ambDot++; else this.ambComma++; }
    else if (dec === (kind === K_DOT ? DEC_OK : 0)) this.voteDot++;   // dot is decimal, or comma is thousands
    else this.voteComma++;
  }

  // ---- 3. cells ----------------------------------------------------------------------
  /** Three numbers split by / - . or a space, with an optional time after them. The order is
   *  not known yet, so only the parts are kept. Sets d0, d1, d2, dMeta. */
  dateShape(s) {
    let i = 0, n = s.length;
    while (i < n && s.charCodeAt(i) <= SPACE) i++;
    while (n > i && s.charCodeAt(n - 1) <= SPACE) n--;
    if (i === n) return MISSING;
    let a = 0, b = 0, c = 0, la = 0, lb = 0, lc = 0, ch;
    while (i < n && isDigit(ch = s.charCodeAt(i))) { a = a * 10 + ch - 48; i++; la++; }
    if (la === 0 || la > 4 || !isDateSep(s.charCodeAt(i))) return BAD;
    i++;
    while (i < n && isDigit(ch = s.charCodeAt(i))) { b = b * 10 + ch - 48; i++; lb++; }
    if (lb === 0 || lb > 2 || !isDateSep(s.charCodeAt(i))) return BAD;
    i++;
    while (i < n && isDigit(ch = s.charCodeAt(i))) { c = c * 10 + ch - 48; i++; lc++; }
    if (lc === 0 || lc > 4) return BAD;
    if (i < n && (ch = s.charCodeAt(i)) !== 84 && ch !== SPACE) return BAD;   // "T10:00" or " 10:00" may follow
    let meta = 0;
    if (la === 4) { if (lc > 2) return BAD; meta = 1; }
    else if (la > 2 || (lc !== 4 && lc !== 2)) return BAD;
    else if (lc === 2) meta = 2;
    this.d0 = a; this.d1 = b; this.d2 = c; this.dMeta = meta;
    return OK;
  }

  /** Read an amount cell into (all its digits as one integer, facts about its separators).
   *  Accepts a sign in front or behind (ASCII or any Unicode dash), (parentheses), DR / CR as
   *  the sign (DR = money out), a currency symbol or 2 to 3 letter code on either side, and
   *  spaces or apostrophes between digit groups. Anything else is BAD, in particular text the
   *  parser cannot explain ("5%", "5 x", "12abc34"): a character that might be a sign must
   *  never be dropped as decoration. v1 strips every non-numeric character. Sets sD, sM. */
  amountShape(s) {
    this.sD = 0; this.sM = 0;
    let i = 0, n = s.length;
    while (i < n && (s.charCodeAt(i) <= SPACE || isSpace(s.charCodeAt(i)))) i++;
    while (n > i && (s.charCodeAt(n - 1) <= SPACE || isSpace(s.charCodeAt(n - 1)))) n--;
    if (i === n) return MISSING;
    let neg = false, signs = 0, noise = 0, paren = false;
    if (s.charCodeAt(i) === 40 && s.charCodeAt(n - 1) === 41) { neg = true; paren = true; i++; n--; }
    const head = i;
    for (; i < n; i++) {                                       // before the number: sign, currency
      const c = s.charCodeAt(i);
      if (isDigit(c)) break;
      if ((c === DOT || c === COMMA) && isDigit(s.charCodeAt(i + 1)) && noise === 0) break;   // ".50", but not "Rs.500"
      if (isMinus(c)) { neg = !neg; signs++; }
      else if (c === PLUS) signs++;
      else if (isSpace(c)) continue;
      else if (c === DOT || c === COMMA || c === QUOTE || c === 40 || c === 41) return BAD;
      else noise++;
    }
    if (i === n) return BAD;
    const numberStart = i;
    let digits = 0, nd = 0, kind = 0, nLast = 0, nOther = 0, switches = 0, after = 0, firstLen = 0, groupsOk = true, lead = -1;
    for (; i < n; i++) {
      const c = s.charCodeAt(i);
      if (isDigit(c)) { if (lead === -1) lead = c - 48; digits = digits * 10 + (c - 48); nd++; after++; }
      else if (c === DOT || c === COMMA) {
        const k = c === DOT ? K_DOT : K_COMMA;
        if (kind === 0) firstLen = after; else if (after !== 3) groupsOk = false;
        if (k === kind) nLast++;
        else { if (kind !== 0) { nOther += nLast; switches++; } nLast = 1; kind = k; }
        after = 0;
      } else if ((isSpace(c) || c === APOS) && isDigit(s.charCodeAt(i + 1))) continue;   // 1 234 or 1'234
      else break;
    }
    const numberEnd = i;
    for (; i < n; i++) {                                       // after the number: sign, currency
      const c = s.charCodeAt(i);
      if (isMinus(c)) { neg = !neg; signs++; }
      else if (isSpace(c)) continue;
      else if (isDigit(c) || c === DOT || c === COMMA || c === PLUS || c === QUOTE || c === 40 || c === 41) return BAD;
      else noise++;
    }
    if (noise > 0) {
      // Whatever stands next to the number, signs and spaces aside, must be explained.
      for (const token of [s.slice(head, numberStart).replace(NOT_TOKEN, ''), s.slice(numberEnd, n).replace(NOT_TOKEN, '')]) {
        if (token === '') continue;
        const t = token.toUpperCase();
        if (t === 'DB') return BAD;                            // "debit" on some statements, but not one we can be sure of
        if (t === 'DR' || t === 'CR') {
          if (signs > 0 || paren) return BAD;                  // two statements about the sign
          neg = t === 'DR'; signs++;
        } else if (!CURRENCY.test(token)) return BAD;
      }
    }
    if (signs > 1 || nd === 0 || nd > 15) return BAD;
    let meta = PRESENT | (neg ? NEG : 0);
    if (kind !== 0) {
      const grouped = firstLen >= 1 && firstLen <= 3 && groupsOk;
      // valid if the last separator is the decimal mark: it appears once, after well-formed groups
      const decOk = nLast === 1 && switches <= 1 && (nOther === 0 || grouped);
      // valid if it is a thousands separator: one kind only, groups of three, no leading zero
      const thouOk = nOther === 0 && grouped && after === 3 && lead !== 0;
      if (!decOk && !thouOk) return BAD;
      meta |= kind | (decOk ? DEC_OK : 0) | (thouOk ? THOU_OK : 0) | (Math.min(after, 15) << DECIMALS_SHIFT);
    }
    this.sD = digits; this.sM = meta;
    return OK;
  }

  // ---- 4. whole-file decisions --------------------------------------------------------
  /** No more text: flush the last line, settle open quotes and the columns, and work out
   *  what this file's own rows prove about its format. Throws if there is nothing to read. */
  end() {
    if (this.ended) { if (this.error) throw this.error; return; }
    this.ended = true;
    if (this.heldCR) { this.heldCR = false; this.endLine('', '\r'); }
    if (this.parts.length) this.endLine('', '');
    while (this.pending) this.drain(this.failPending('the quote is still open at the end of the file'));
    if (!this.error && !this.headers) this.error = new Error(`${this.name} is empty: there is no header row to read.`);
    if (this.error) throw this.error;
    if (this.probe) this.decideColumns();
    this.dictMap = null; this.typeIndex = null; this.F = null;
    const q = this.quarantined;
    for (let k = 1; k < q.length; k++) if (q[k].line < q[k - 1].line) { q.sort((a, b) => a.line - b.line); break; }

    // Date order. A four-digit first part means year-first. Otherwise a first part above 12
    // must be a day and a second part above 12 must be a day, and the majority wins. If no
    // part is above 12, or both sides tie, the rows of this file do not decide.
    const m = this.m;
    let dayMonthRows = 0;
    for (let i = 0; i < m; i++) if (!(this.dm[i] & 1)) dayMonthRows++;
    const yearFirst = this.ymdShape > 0 && this.ymdShape >= this.otherShape;
    const dateOrder = yearFirst ? 'ymd' : this.secondOver12 > this.firstOver12 ? 'mdy' : this.firstOver12 > this.secondOver12 ? 'dmy' : null;
    // Number format. Cells that can only be read one way vote ("12,50", "1.234,56", "1,234.5").
    // Without a majority the rows do not decide; the default is then "." unless the only
    // separator-bearing cells are dots followed by three digits ("1.234"): a lone separator
    // before exactly three digits is read as a thousands separator, because an amount column
    // where every value has three decimals is not money.
    const decimal = this.voteComma > this.voteDot ? ',' : this.voteDot > this.voteComma ? '.' : null;
    const voted = this.voteDot + this.voteComma > 0;
    this.evidence = { dateOrder, decimal };
    this.defaults = { dateOrder: yearFirst ? 'ymd' : 'dmy', decimal: !voted && this.ambDot > this.ambComma ? ',' : '.' };
    this.why = {
      dateOrder: this.firstOver12 + this.secondOver12 > 0 ? 'the dates in this file point both ways' : 'no date in this file has a day above 12',
      decimal: voted ? 'the amounts in this file point both ways' : 'no amount in this file shows which mark is the decimal',
    };
    // A hint is only wanted where a row of this file would be read differently under it.
    this.needs = { dateOrder: dateOrder === null && dayMonthRows > 0, decimal: decimal === null && (voted || this.ambDot + this.ambComma > 0) };

    // Sign from a "Type" column: only when the file itself shows that debits are written
    // without a minus sign (a DEBIT row with an unsigned amount, and no DEBIT row with a
    // minus). Then DEBIT rows are money out, CREDIT rows money in, and a row whose type
    // cell says neither, or whose amount carries a sign of its own, is quarantined.
    this.signFromType = false;
    if (this.ty) {
      let unsignedOut = 0, signedOut = 0;
      for (let i = 0; i < m; i++) if (this.typeSign[this.ty[i]] === -1) { if (this.aM[i] & NEG) signedOut++; else unsignedOut++; }
      this.signFromType = unsignedOut > 0 && signedOut === 0;
      if (unsignedOut > 0 && signedOut > 0) this.columnNote = [this.columnNote, `"${this.headers[this.cols.type]}" says debit on rows with and without a minus sign, so amounts were read as written`].filter(Boolean).join('; ');
    }
  }

  /**
   * The FileResult under this file's own evidence, falling back to `hints` and then to the
   * defaults. Reads only the stored shapes, so it can be called again with other hints.
   * hints: { dateOrder: 'dmy'|'mdy', decimal: '.'|',', dateOrderFrom, decimalFrom (who the
   * hint came from, for the note), dateOrderConflict, decimalConflict (other files disagree) }.
   */
  resolve(hints) {
    this.end();
    const ev = this.evidence, notes = [];
    let order = ev.dateOrder ?? this.defaults.dateOrder;
    if (this.needs.dateOrder) {
      const hinted = hints?.dateOrder === 'dmy' || hints?.dateOrder === 'mdy';
      if (hinted) order = hints.dateOrder;
      notes.push(hinted
        ? `date order ${ORDER_WORDS[order]} taken from ${hints.dateOrderFrom || 'another file'}: ${this.why.dateOrder}`
        : `date order assumed ${ORDER_WORDS[order]}: ${this.why.dateOrder}${hints?.dateOrderConflict ? ', and the other imported files disagree with each other' : ''}`);
    }
    let decimal = ev.decimal ?? this.defaults.decimal;
    if (this.needs.decimal) {
      const hinted = hints?.decimal === '.' || hints?.decimal === ',';
      if (hinted) decimal = hints.decimal;
      const reading = decimal === '.' ? '"1,234" read as 1234' : '"1.234" read as 1234';
      notes.push(hinted
        ? `decimal mark "${decimal}" taken from ${hints.decimalFrom || 'another file'} (${reading}): ${this.why.decimal}`
        : `decimal mark assumed "${decimal}" (${reading}): ${this.why.decimal}${hints?.decimalConflict ? ', and the other imported files disagree with each other' : ''}`);
    }
    if (this.columnNote) notes.push(this.columnNote);
    const decKind = decimal === '.' ? K_DOT : K_COMMA;
    const century = Math.floor(this.pivotYear / 100) * 100, typed = this.signFromType;

    const m = this.m;
    const day = new Int32Array(m), cents = new Float64Array(m), desc = new Uint32Array(m), line = new Uint32Array(m);
    const recode = new Int32Array(this.dictList.length).fill(-1), dict = [];
    const late = [];
    let n = 0;
    for (let i = 0; i < m; i++) {
      const reject = (reason, detail) => late.push({ line: this.ln[i], raw: this.raws[i], reason, detail });
      // date
      const yearFirst = (this.dm[i] & 1) === 1;
      if (yearFirst !== (order === 'ymd')) { reject('bad_date', `the rest of this file writes dates ${ORDER_WORDS[order]}`); continue; }
      let y, mo, d;
      if (order === 'ymd') { y = this.p0[i]; mo = this.p1[i]; d = this.p2[i]; }
      else if (order === 'mdy') { mo = this.p0[i]; d = this.p1[i]; y = this.p2[i]; }
      else { d = this.p0[i]; mo = this.p1[i]; y = this.p2[i]; }
      // a two-digit year is the latest such year that is not after next year: 27 → 2027, 99 → 1999
      if (this.dm[i] & 2) { y += century; if (y > this.pivotYear + 1) y -= 100; else if (y + 100 <= this.pivotYear + 1) y += 100; }
      if (y < MIN_YEAR || y > MAX_YEAR) { reject('bad_date', `year ${y} is outside ${MIN_YEAR}–${MAX_YEAR}`); continue; }
      if (mo < 1 || mo > 12) { reject('impossible_date', `there is no month ${mo} (dates in this file are ${ORDER_WORDS[order]})`); continue; }
      if (d < 1 || d > daysInMonth(y, mo)) { reject('impossible_date', `${y}-${pad2(mo)} has ${daysInMonth(y, mo)} days, not ${d}`); continue; }
      // amount
      let c = centsOf(this.aD[i], this.aM[i], decKind);
      if (this.bD && c === c) { const credit = centsOf(this.bD[i], this.bM[i], decKind); c = credit === credit ? (Math.abs(credit) > MAX_CENTS ? Infinity : Math.abs(credit) - Math.abs(c)) : NaN; }
      if (c !== c) { reject('bad_amount', `the separators do not fit this file's number format (decimal mark "${decimal}")`); continue; }
      if (c > MAX_CENTS || c < -MAX_CENTS) { reject('bad_amount', 'the amount is larger than 100,000,000,000.00, the most that is kept exact to the cent'); continue; }
      if (typed) {
        const sign = this.typeSign[this.ty[i]], header = this.headers[this.cols.type];
        if (sign === 0) { reject('bad_amount', `the amounts in this file take their sign from "${header}", and "${this.typeCells[this.ty[i]]}" does not say money in or money out`); continue; }
        if (this.aM[i] & NEG) { reject('bad_amount', `the amount has a minus sign although "${header}" already says which way the money went`); continue; }
        c = sign * Math.abs(c);
      }
      if (c === 0) { reject('zero_amount', ''); continue; }
      let code = recode[this.dc[i]];
      if (code === -1) { code = recode[this.dc[i]] = dict.length; dict.push(this.dictList[this.dc[i]]); }
      day[n] = daysFromCivil(y, mo, d); cents[n] = c; desc[n] = code; line[n] = this.ln[i];
      n++;
    }
    let quarantined = this.quarantined;
    if (late.length) quarantined = quarantined.concat(late).sort((a, b) => a.line - b.line);
    return {
      name: this.name,
      bytes: this.size,
      rowsRead: n + quarantined.length,
      format: {
        delimiter: String.fromCharCode(this.delim), dateOrder: order, decimal,
        layout: this.cols.amount === -1 ? 'debit-credit' : typed ? 'amount-type' : 'amount', headers: this.headers,
        dateOrderDecided: ev.dateOrder !== null, decimalDecided: ev.decimal !== null, notes,
      },
      n,
      day: n === m ? day : day.slice(0, n),
      cents: n === m ? cents : cents.slice(0, n),
      desc: n === m ? desc : desc.slice(0, n),
      dict,
      line: n === m ? line : line.slice(0, n),
      quarantined,
    };
  }

  /** What the engine keeps of a scanned file. The row shapes and raw lines stay alive behind
   *  resolve(), so holding a ParsedFile costs about as much memory as the file's text. */
  parsed() {
    this.end();
    return {
      name: this.name, bytes: this.size, headers: this.headers,
      evidence: this.evidence, needs: this.needs,
      resolve: hints => this.resolve(hints),
    };
  }
}

const ORDER_WORDS = { ymd: 'year-month-day', dmy: 'day/month/year', mdy: 'month/day/year' };

/** Integer cents of one amount shape under the file's decimal mark; NaN if it does not fit. */
function centsOf(digits, meta, decKind) {
  if (!(meta & PRESENT)) return 0;
  const kind = meta & K_MASK;
  let c;
  if (kind === 0) c = digits * 100;
  else if (kind === decKind) {
    if (!(meta & DEC_OK)) return NaN;
    const decimals = meta >> DECIMALS_SHIFT;
    if (decimals <= 2) c = digits * (decimals === 0 ? 100 : decimals === 1 ? 10 : 1);
    else {
      // more than two decimals: round half away from zero on the exact digits (v1 rounds a
      // binary float, so "1.005" becomes 1.00 there and 1.01 here)
      const p = 10 ** (decimals - 2), q = Math.floor(digits / p);
      c = q + ((digits - q * p) * 2 >= p ? 1 : 0);
    }
  } else {
    if (!(meta & THOU_OK)) return NaN;
    c = digits * 100;
  }
  return meta & NEG ? -c : c;
}

/**
 * Streaming form: push the text in pieces of any size, then finish() → FileResult, or
 * end() → ParsedFile if the format may have to be settled later (see scanFile).
 * push never throws; a header that cannot be mapped (or an empty file) throws in finish()/end().
 * `hints` are described at parseFile.
 */
export function createFileParser(name, hints) {
  const parser = new FileParser(name, hints);
  return { push: chunk => parser.push(chunk), end: () => parser.parsed(), finish: () => parser.resolve(hints) };
}

/**
 * Read one CSV file without committing to a format → ParsedFile:
 *   { name, bytes, headers,
 *     evidence: { dateOrder: 'ymd'|'dmy'|'mdy'|null, decimal: '.'|','|null }   what this file's rows prove,
 *     needs:    { dateOrder: boolean, decimal: boolean }   true where a hint would change how a row is read,
 *     resolve(hints?) → FileResult }
 * resolve may be called any number of times. options: { currentYear } for two-digit years.
 */
export function scanFile(name, text, options) {
  const parser = new FileParser(name, options);
  parser.push(text);
  return parser.parsed();
}

/**
 * Parse one CSV file held in memory → FileResult:
 *   { name, bytes, rowsRead, n,
 *     format: { delimiter, dateOrder: 'ymd'|'dmy'|'mdy', decimal: '.'|',',
 *               layout: 'amount'|'debit-credit'|'amount-type', headers,
 *               dateOrderDecided, decimalDecided,   true = proven by this file's own rows
 *               notes: string[] },                  what was assumed or borrowed, in words
 *     day: Int32Array(n)     days since 1970-01-01 UTC,
 *     cents: Float64Array(n) integer cents, negative = money out, |cents| <= MAX_CENTS,
 *     desc: Uint32Array(n)   code into dict,   dict: string[] (trimmed, first-seen order),
 *     line: Uint32Array(n)   1-based line of the source text where the row starts,
 *     quarantined: [{ line, raw, reason, detail }]   reason is a key of REASONS }
 * Accepted rows are in source order. rowsRead counts data rows (not the header, not blank
 * lines) and always equals n + quarantined.length. An empty description is accepted as ''
 * (it is still money that moved; v1 keeps such rows too).
 *
 * hints: { dateOrder: 'dmy'|'mdy', decimal: '.'|',' } say how to read what the file leaves
 * open, and are ignored wherever its own rows decide; { currentYear } sets the pivot for
 * two-digit years (yy is read as the latest year ending in yy that is not after next year).
 * Without hints an undecided file is read day/month/year with "1,234" as a thousand, and
 * format.notes names the assumption.
 */
export function parseFile(name, text, hints) {
  const parser = new FileParser(name, hints);
  parser.push(text);
  return parser.resolve(hints);
}
