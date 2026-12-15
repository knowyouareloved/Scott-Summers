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
//   2. year place      (is 26/01/05 the 26th of January or the 5th of January 2026?)
//   3. number format   (is ',' a decimal mark or a thousands separator?): vote over the amounts
//   4. unterminated quotes at end of file
//   5. whether a "Type" column (DEBIT / CREDIT) carries the sign of an unsigned amount column
// Until then each row is stored as a compact "shape" (date parts, digit string as a number,
// separator facts), never as a row object.
//
// 1, 2, 3 and 5 can be impossible to decide from one file: an export that happens to hold
// only days 1 to 12 reads equally well as day/month and month/day. So reading is two steps:
//   scan    text → ParsedFile: the shapes plus `evidence`, what this file's own rows prove
//   resolve ParsedFile.resolve(hints) → FileResult under one reading of those four questions
// A hint ({ dateOrder, yearPlace, decimal, signFromType }, e.g. from another export of the
// same account) is used ONLY where the file's own evidence does not decide; evidence in the
// file always wins. With no evidence and no hint the defaults apply (day/month/year, year
// last; "1,234" is a thousand; amounts as written) and format.notes says so in words.
// resolve() can be called again with other hints without re-reading the text;
// src/engine/engine.js does that when a later file settles the question.
//
// What is never decided from the rows is which column is which: that follows from the header
// alone (src/engine/columns.js), and where the header leaves a choice each row is read by a
// rule that looks at that row only. Evidence is a proof, never a likelihood, for the same
// reason: two overlapping slices of one export must not be able to read a shared row in two
// ways, or it would be counted twice.
//
// Only the delimiter sniffing is shared with v1.
import { detectDelimiter } from '../csv.js';
import { mapColumns, typeSign } from './columns.js';
import { daysInMonth, daysFromCivil } from './calendar.js';

/** Quarantine reason codes → the sentence shown to the user. */
export const REASONS = {
  column_count: 'The row has a different number of columns than the header.',
  unterminated_quote:
    'A quote opens on this line and is never closed properly, so the row cannot be split into columns.',
  missing_date: 'The date cell is empty.',
  bad_date: 'The date cell is not a date this file\'s format can read.',
  impossible_date: 'The date does not exist in the calendar.',
  missing_amount: 'The amount cell is empty.',
  bad_amount: 'The amount cell is not a number this file\'s format can read.',
  zero_amount: 'The amount is zero, so there is nothing to count.',
};

const QUOTE = 34, DOT = 46, COMMA = 44, MINUS = 45, PLUS = 43, SPACE = 32, TAB = 9;
const LF = 10, CR = 13, BOM = 0xfeff, NBSP = 0xa0, NNBSP = 0x202f, APOSTROPHE = 39;
const OPEN_PAREN = 40, CLOSE_PAREN = 41, SLASH = 47, LETTER_T = 84, DIGIT_0 = 48, DIGIT_9 = 57;
const MIN_YEAR = 1900, MAX_YEAR = 2199;
// A year written with two digits is read as the latest year with that ending that is not
// after next year, and refused if that lands before this year: in 2026, "28" would be 1928,
// and nobody has a bank export from 1928.
const FIRST_SHORT_YEAR = 1970;
// A file whose two-digit years cover more than this many years gets a note on its receipt.
const SHORT_YEAR_SPAN = 5;
// A file with at least this many rows and not one of them money out gets a note.
const ROWS_BEFORE_NO_SPEND_NOTE = 5;
// Largest amount accepted, in cents: 100,000,000,000.00. A Float64 holds integers exactly up
// to 2^53 (about 9.007e15), so one row could be far larger and still be exact, but the totals
// are sums: with this limit about 900 rows of the maximum size still add up exactly, and no
// personal account comes near it. Anything above is quarantined as bad_amount.
export const MAX_CENTS = 1e13;
const TOO_LARGE = 'the amount is larger than 100,000,000,000.00, the most that is kept exact to the cent';

// What scanning one physical line can end in.
const CLOSED = 0, OPEN = 1, FAIL = 2;
// What reading one cell can end in.
const OK = 0, MISSING = 1, BAD = 2;
// Row flags (Uint8 per row). Three describe the date as written: a four-digit first part; a
// two-digit last part; two digits first and last ("26/01/05"), which is the only shape that
// can also be year-month-day with a short year. The fourth says where the money was read:
// from the debit and credit cells instead of the amount cell.
const YEAR_FIRST = 1, TWO_DIGIT_YEAR = 2, SHORT_DATE = 4, FROM_DEBIT_CREDIT = 8;
// Amount shape bits (Uint16 per cell): which separator came last, whether the cell is valid
// with that separator read as a decimal mark / as a thousands separator, the sign, from
// DECIMALS_SHIFT up four bits for the number of digits after the last separator, and above
// them whether the cell itself says "CR".
const LAST_IS_DOT = 1, LAST_IS_COMMA = 2, LAST_MASK = 3;
const DECIMAL_OK = 4, THOUSANDS_OK = 8, NEGATIVE = 16, PRESENT = 32, DECIMALS_SHIFT = 6;
const DECIMALS_MASK = 15, SAYS_CREDIT = 1 << 10;
const NO_DAY = -1e9;

const isBlank = s => s.length === 0 || s.trim() === '';
const allBlank = cells => cells.every(isBlank);
const isDigit = c => c >= DIGIT_0 && c <= DIGIT_9;
const isDateSeparator = c => c === SLASH || c === MINUS || c === DOT || c === SPACE;
const isSpace = c => c === SPACE || c === TAB || c === NBSP || c === NNBSP;
// ASCII hyphen-minus, U+2212 minus, the dashes U+2010 to U+2015 (hyphen, figure dash, en dash,
// em dash, horizontal bar) and the small and full-width hyphen-minus: all mean "negative".
const isMinus = c => c === MINUS
  || (c > 0x200f && (c === 0x2212 || c <= 0x2015 || c === 0xfe63 || c === 0xff0d));
// Words allowed next to a number. Each is letters, a currency symbol, or letters on either
// side of one symbol ("US$", "£DR"). The letters must be DR or CR (the sign), a currency
// code, or, touching a symbol, a country prefix. Anything else is refused: "4.50 OUT" or
// "4.50 DEB" may well be a sign, and a sign must not be dropped as decoration.
const WORD_BY_NUMBER = /^(\p{L}*)(\p{Sc}?)(\p{L}*)$/u;
const CURRENCY_CODES = new Set(('AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND'
  + ' BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNH CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB'
  + ' EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY'
  + ' KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR'
  + ' MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RMB RON RSD RUB RWF SAR'
  + ' SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX'
  + ' USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW ZWL'
  // written abbreviations that are not ISO codes
  + ' KR DKR NKR SKR Z\u0141 ZL FR SFR RS RM RP K\u010c KC FT TL LEI DH').split(' '));
const SYMBOL_PREFIXES = new Set('US CA AU NZ HK SG MX NT TT BZ RD EC A C R S U J Z'.split(' '));
const IS_CURRENCY = 1, SAYS_DR = 2, SAYS_CR = 4;
const SIGNS_AND_SPACES = /[\s\u00a0\u202f+\-\u2010-\u2015\u2212\ufe63\uff0d]+/;
// What may follow the three numbers of a date: a time of day, with or without seconds,
// AM/PM and a zone ("T10:00:00.000Z", " 10:00", " 9:05 pm", " 10:00:00 +01:00").
const TIME_OF_DAY = new RegExp('^(?:T|[ \\t]+)\\d{1,2}:\\d{2}(?::\\d{2}(?:[.,]\\d{1,9})?)?'
  + '(?:[ \\t]*[AaPp]\\.?[Mm]\\.?)?(?:[ \\t]*(?:[A-Z]{1,5}|[+-]\\d{2}(?::?\\d{2})?))?$');
const pad2 = v => String(v).padStart(2, '0');
/** A copy of a string that shares no memory with it. A slice of a long string keeps the
 *  whole string alive in V8, so anything cut from a file's text and kept is copied first. */
const detach = text => text.split('').join('');
const quoted = names => names.map(name => `"${name}"`);
const isCalendarDay = (y, m, d) => y >= MIN_YEAR && y <= MAX_YEAR && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
const ORDER_WORDS = { ymd: 'year-month-day', dmy: 'day/month/year', mdy: 'month/day/year' };

/** A typed array of twice the length with the same contents. */
const doubled = column => {
  const next = new column.constructor(column.length * 2);
  next.set(column);
  return next;
};

class FileParser {
  constructor(name, options) {
    this.name = name;
    // Two-digit years: the latest year a statement can plausibly hold is next year (a
    // post-dated row). Injected by tests; otherwise the clock of the machine.
    const injected = Number.isInteger(options?.currentYear);
    this.pivotYear = injected ? options.currentYear : new Date().getFullYear();
    this.size = 0;
    this.ended = false;

    // ---- line splitter
    this.started = false;        // first character seen (BOM check done)
    this.lineParts = [];         // pieces of the current, still unterminated line
    this.heldCR = false;         // the previous chunk ended in \r: the next character decides
    this.lineNo = 0;

    // ---- record scanner
    this.delimiter = COMMA;
    this.cells = [];             // cells of the record being scanned (reused between records)
    this.cell = '';              // text of the cell being scanned
    this.inQuote = false;
    this.quoteAtCellStart = false;   // the open quote began its cell, so it may span lines
    this.pending = null;         // physical lines of a record whose quoted cell spans lines

    // ---- header
    this.headers = null;
    this.width = 0;              // number of header cells
    this.map = null;             // which column is which (mapColumns)
    this.error = null;

    // ---- candidate rows: accepted unless resolve() finds a reason. One slot per row in each
    // column; all columns grow together (growColumns).
    this.capacity = 1024;
    this.count = 0;
    // the three numbers of the date as written; their meaning depends on the date order
    this.datePart1 = new Uint16Array(this.capacity);
    this.datePart2 = new Uint16Array(this.capacity);
    this.datePart3 = new Uint16Array(this.capacity);
    this.rowFlags = new Uint8Array(this.capacity);         // YEAR_FIRST ... FROM_DEBIT_CREDIT
    // the amount cell (or the debit cell of a row read from debit and credit): all its digits
    // as one integer, and the shape bits
    this.amountDigits = new Float64Array(this.capacity);
    this.amountMeta = new Uint16Array(this.capacity);
    // the credit cell; allocated only when the file has debit or credit columns
    this.creditDigits = null;
    this.creditMeta = null;
    this.descCode = new Uint32Array(this.capacity);        // index into descList
    this.rowLine = new Uint32Array(this.capacity);         // line number in the source text
    // "Type" / "Dr/Cr" column, allocated only when the file has one beside an amount column:
    // per row an index into typeTexts
    this.typeCode = null;
    this.typeTexts = [];         // the distinct cell texts, as written
    this.typeSigns = [];         // -1 money out, 1 money in, 0 does not say; parallel to typeTexts
    this.typeIndex = new Map();
    // Raw line per candidate: resolve() may still have to quarantine it, and a quarantine
    // entry must show the original text. These are slices of the file's text, so they keep
    // it alive for as long as the parser (or a ParsedFile made from it) is held. Everything
    // that outlives the scan (descriptions, headers, quarantined lines) is copied instead.
    this.rawLines = [];
    this.descIndex = new Map();
    this.descList = [];
    this.quarantined = [];

    // ---- votes on the file's format
    this.yearFirstDates = 0;     // dates whose first part has four digits
    this.otherDates = 0;
    this.firstPartOver12 = 0;    // among the other dates: the first part can only be a day
    this.secondPartOver12 = 0;
    // among the other dates: a real date only with the year last / only with the year first
    this.yearLastOnly = 0;
    this.yearFirstOnly = 0;
    // which two-digit values the first and the last part of a short date ("26/01/05") take
    this.shortFirstParts = new Uint8Array(100);
    this.shortLastParts = new Uint8Array(100);
    this.dotIsDecimal = 0;       // amounts that read only with "." as the decimal mark
    this.commaIsDecimal = 0;
    this.ambiguousDot = 0;       // "1.234": reads both ways
    this.ambiguousComma = 0;

    // ---- what the money cells looked like, for the notes
    this.cellsRead = { amount: 0, debit: 0, credit: 0 };   // cells that read as a number
    this.cellsRefused = { amount: 0, debit: 0, credit: 0 };
    this.otherAmountDiffers = 0; // rows where the second-best amount column says something else

    // ---- outputs of dateShape() and amountShape(), which return only OK / MISSING / BAD
    this.shapePart1 = 0; this.shapePart2 = 0; this.shapePart3 = 0; this.shapeFlags = 0;
    this.shapeDigits = 0; this.shapeMeta = 0;

    // ---- set by end()
    this.evidence = null; this.defaults = null; this.why = null; this.needs = null;
    this.creditIsSigned = false;
    this.columnNote = '';        // what the columns and signs of this file leave to say
    this.rowsFromAmount = 0; this.rowsFromDebitCredit = 0;
    this.rowsOutAsWritten = 0;   // candidate rows that are money out when read as written
    this.rowsOutByType = 0;      // ... and when the type column gives the sign
    this.yearPlaceIsPlain = false;
  }

  // ---- 1. physical lines -------------------------------------------------------------
  // Lines end at \n, \r\n or a lone \r. A \r at the very end of a chunk is held back so the
  // result cannot depend on where the text was split.
  push(chunk) {
    if (!chunk) return;
    this.size += chunk.length;
    let start = 0;
    const end = chunk.length;
    if (!this.started) {
      this.started = true;
      if (chunk.charCodeAt(0) === BOM) start = 1;
    }
    if (this.heldCR) {
      this.heldCR = false;
      if (chunk.charCodeAt(start) === LF) { this.endLine('', '\r\n'); start++; } else this.endLine('', '\r');
    }
    if (chunk.indexOf('\r', start) === -1) {
      // the common case, and the fast one: only \n ends a line
      for (let at = chunk.indexOf('\n', start); at !== -1; at = chunk.indexOf('\n', start)) {
        this.endLine(chunk.slice(start, at), '\n');
        start = at + 1;
      }
    } else {
      for (let i = start; i < end; i++) {
        const c = chunk.charCodeAt(i);
        if (c === LF) {
          this.endLine(chunk.slice(start, i), '\n');
          start = i + 1;
        } else if (c === CR) {
          if (i + 1 === end) {
            this.lineParts.push(chunk.slice(start, i));
            this.heldCR = true;
            return;
          }
          const crlf = chunk.charCodeAt(i + 1) === LF;
          this.endLine(chunk.slice(start, i), crlf ? '\r\n' : '\r');
          if (crlf) i++;
          start = i + 1;
        }
      }
    }
    if (start < end) this.lineParts.push(chunk.slice(start));
  }

  endLine(tail, terminator) {
    let text = tail;
    if (this.lineParts.length) {
      this.lineParts.push(tail);
      text = this.lineParts.join('');
      this.lineParts = [];
    }
    const replay = this.feed(text, terminator, ++this.lineNo);
    if (replay) this.drain(replay);
  }

  /** Re-read lines that a failed multi-line record had swallowed. A stack, not recursion, so
   *  a huge swallowed span cannot overflow the call stack. */
  drain(lines) {
    const stack = [{ lines, next: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top.next >= top.lines.length) { stack.pop(); continue; }
      const line = top.lines[top.next++];
      const replay = this.feed(line.text, line.terminator, line.no);
      if (replay) stack.push({ lines: replay, next: 0 });
    }
  }

  // ---- 2. records --------------------------------------------------------------------
  // Quotes toggle anywhere inside one line, exactly like v1. Across lines the rule is
  // stricter, because that is where v1 loses data: a quoted section may continue onto the
  // next line only if the quote began its cell, and it must close right before a delimiter
  // or the end of a line, in a record with the header's column count. If any of that fails,
  // the line where the quote opened is quarantined and reading resumes at the very next line.
  // (A stray opening quote that is later answered by a stray closing quote in exactly the
  // right place is indistinguishable from a real multi-line cell; no parser can tell.)
  //
  // feed() takes one physical line. It returns null, or the lines to read again when a
  // multi-line record has just failed.
  feed(text, terminator, no) {
    if (this.error) return null;
    if (this.pending) return this.feedContinuation(text, terminator, no);
    if (text.length === 0) return null;                       // blank line: not a row
    if (!this.headers) {
      if (isBlank(text)) return null;
      this.delimiter = detectDelimiter(text).charCodeAt(0);
      // a header is always one line, so an open quote simply ends with it
      if (this.scanLine(text, false) === OPEN) this.cells.push(this.cell);
      this.inQuote = false; this.cell = '';
      this.setHeader();
      return null;
    }
    const scanned = this.scanLine(text, false);
    if (scanned === CLOSED) {
      this.record(no, text);
    } else if (scanned === OPEN && this.quoteAtCellStart) {
      this.pending = [{ text, terminator, no }];
      this.cell += terminator;
    } else {
      this.resetScan();
      const detail = 'a quote in the middle of a cell is not closed on this line';
      this.quarantine(no, text, 'unterminated_quote', detail);
    }
    return null;
  }

  /** The next physical line of a record whose quoted cell is still open. */
  feedContinuation(text, terminator, no) {
    this.pending.push({ text, terminator, no });
    const scanned = this.scanLine(text, true);
    if (scanned === OPEN && this.quoteAtCellStart) { this.cell += terminator; return null; }
    if (scanned !== CLOSED || this.columnCount() !== this.width) {
      return this.failPending('the quoted text does not end where a column ends');
    }
    const lines = this.pending;
    this.pending = null;
    let raw = lines[0].text;
    for (let k = 1; k < lines.length; k++) raw += lines[k - 1].terminator + lines[k].text;
    this.record(lines[0].no, raw);
    return null;
  }

  /** Give up on the open multi-line record: its first line is quarantined, the rest is
   *  returned to be read again as lines of their own. */
  failPending(detail) {
    const lines = this.pending;
    this.pending = null;
    this.resetScan();
    this.quarantine(lines[0].no, lines[0].text, 'unterminated_quote', detail);
    return lines.slice(1);
  }

  resetScan() { this.cells.length = 0; this.cell = ''; this.inQuote = false; }

  /** Scan one physical line into this.cells, continuing an open quote when `continued`. */
  scanLine(line, continued) {
    const cells = this.cells, delimiter = this.delimiter, end = line.length;
    let cell = this.cell, inQuote = this.inQuote, spanning = continued;
    let from = 0;                // start of the text not yet copied into `cell`
    let i = 0;
    if (!continued) { cells.length = 0; cell = ''; inQuote = false; }
    while (i < end) {
      if (inQuote) {
        const close = line.indexOf('"', i);
        if (close === -1) break;
        if (line.charCodeAt(close + 1) === QUOTE) {            // "" is a literal quote
          cell += line.slice(from, close + 1);
          from = i = close + 2;
          continue;
        }
        cell += line.slice(from, close);
        from = i = close + 1;
        inQuote = false;
        // a quoted section that spans lines must close right before a delimiter or the line end
        if (spanning && close + 1 < end && line.charCodeAt(close + 1) !== delimiter) return FAIL;
        spanning = false;
        continue;
      }
      const c = line.charCodeAt(i);
      if (c === delimiter) {
        cells.push(from === i ? cell : cell + line.slice(from, i));
        cell = '';
        from = i + 1;
      } else if (c === QUOTE) {
        cell += line.slice(from, i);
        from = i + 1;
        inQuote = true;
        this.quoteAtCellStart = isBlank(cell);
      }
      i++;
    }
    if (inQuote) {
      this.cell = cell + line.slice(from);
      this.inQuote = true;
      return OPEN;
    }
    cells.push(from === end ? cell : cell + line.slice(from));
    this.cell = '';
    this.inQuote = false;
    return CLOSED;
  }

  /** Number of cells, ignoring empty cells beyond the header's width (trailing delimiters). */
  columnCount() {
    const cells = this.cells;
    let count = cells.length;
    while (count > this.width && isBlank(cells[count - 1])) count--;
    return count;
  }

  setHeader() {
    const headers = this.cells.map(header => detach(header.trim()));
    while (headers.length > 1 && headers[headers.length - 1] === '') headers.pop();
    this.headers = headers;
    this.width = headers.length;
    try {
      this.map = mapColumns(headers);
    } catch (e) {
      this.error = new Error(`${e.message} The headers in ${this.name} are: ${quoted(headers).join(', ')}.`);
      return;
    }
    if (this.map.debit !== -1 || this.map.credit !== -1) {
      this.creditDigits = new Float64Array(this.capacity);
      this.creditMeta = new Uint16Array(this.capacity);
    }
    if (this.map.types.length && this.map.amount !== -1) this.typeCode = new Uint32Array(this.capacity);
  }

  quarantine(line, raw, reason, detail) {
    this.quarantined.push({ line, raw: detach(raw), reason, detail: detach(detail) });
  }

  /** The code of a cell of a type column: an index into typeTexts and typeSigns. */
  typeCodeOf(cell) {
    let code = this.typeIndex.get(cell);
    if (code === undefined) {
      code = this.typeTexts.length;
      this.typeTexts.push(detach(cell.trim()));
      this.typeSigns.push(typeSign(cell));
      this.typeIndex.set(cell, code);
    }
    return code;
  }

  /** The type code of the record in `cells`: of the first type column that says debit or
   *  credit on this row, or of the best-named one if none does. */
  typeCodeOfRow(cells) {
    const types = this.map.types;
    const first = this.typeCodeOf(cells[types[0]]);
    if (types.length === 1 || this.typeSigns[first] !== 0) return first;
    for (let k = 1; k < types.length; k++) {
      const code = this.typeCodeOf(cells[types[k]]);
      if (this.typeSigns[code] !== 0) return code;
    }
    return first;
  }

  /** Read one money cell and count what it looked like. */
  moneyCell(cells, role) {
    const read = this.amountShape(cells[this.map[role]]);
    if (read === OK) this.cellsRead[role]++;
    return read;
  }

  /** One complete data record is in this.cells: read it into the candidate columns, or
   *  quarantine it. */
  record(no, raw) {
    const cells = this.cells, map = this.map;
    const found = this.columnCount();
    if (found !== this.width) {
      if (allBlank(cells)) return;                            // ",,," or spaces only: a blank line
      return this.quarantine(no, raw, 'column_count', `expected ${this.width} columns, found ${found}`);
    }
    const dateCell = cells[map.date];
    const dateRead = this.dateShape(dateCell);
    const part1 = this.shapePart1, part2 = this.shapePart2, part3 = this.shapePart3;
    let flags = this.shapeFlags;

    // The money. The amount cell where the file has one and it is a number on this row;
    // otherwise the debit and credit cells. Which of the two comes first follows from the
    // header (map.primary), so the same row is read the same way in any slice of the file.
    let amountDigits = 0, amountMeta = 0, creditDigits = 0, creditMeta = 0;
    let amountRead = MISSING, refused = null;
    if (map.amount !== -1 && map.primary === 'amount') {
      amountRead = this.moneyCell(cells, 'amount');
      amountDigits = this.shapeDigits; amountMeta = this.shapeMeta;
      if (amountRead === BAD) refused = 'amount';
    }
    if (amountRead !== OK && this.creditDigits) {
      const debitRead = map.debit !== -1 ? this.moneyCell(cells, 'debit') : MISSING;
      const debitDigits = this.shapeDigits, debitMeta = this.shapeMeta;
      const creditRead = map.credit !== -1 ? this.moneyCell(cells, 'credit') : MISSING;
      if (debitRead === BAD || creditRead === BAD) {
        if (!refused) refused = debitRead === BAD ? 'debit' : 'credit';
        amountRead = BAD;
      } else if (debitRead === OK || creditRead === OK) {
        amountRead = OK; refused = null;
        flags |= FROM_DEBIT_CREDIT;
        amountDigits = debitRead === OK ? debitDigits : 0; amountMeta = debitRead === OK ? debitMeta : 0;
        if (creditRead === OK) { creditDigits = this.shapeDigits; creditMeta = this.shapeMeta; }
      }
    }
    if (refused) this.cellsRefused[refused]++;
    if (dateRead === MISSING && amountRead === MISSING && allBlank(cells)) return;

    // A readable cell votes on the file's format even if the rest of its row is unusable.
    if (dateRead === OK) this.voteOnDate(part1, part2, part3, flags);
    if (amountRead === OK) {
      this.voteOnDecimal(amountMeta);
      if (creditMeta) this.voteOnDecimal(creditMeta);
    }

    if (dateRead === MISSING) return this.quarantine(no, raw, 'missing_date', '');
    if (dateRead === BAD) {
      const detail = `"${dateCell.trim()}" is not day, month and year as numbers`;
      return this.quarantine(no, raw, 'bad_date', detail);
    }
    if (amountRead === MISSING) return this.quarantine(no, raw, 'missing_amount', '');
    if (amountRead === BAD) {
      const shown = [map.amount, map.debit, map.credit]
        .filter(column => column !== -1).map(column => cells[column].trim()).filter(Boolean);
      return this.quarantine(no, raw, 'bad_amount', `"${shown.join('" / "')}" is not a number`);
    }
    if (amountDigits === 0 && creditDigits === 0) return this.quarantine(no, raw, 'zero_amount', '');

    if (this.count === this.capacity) this.growColumns();
    const at = this.count++;
    this.datePart1[at] = part1; this.datePart2[at] = part2; this.datePart3[at] = part3;
    this.rowFlags[at] = flags;
    this.amountDigits[at] = amountDigits; this.amountMeta[at] = amountMeta;
    if (this.creditDigits) { this.creditDigits[at] = creditDigits; this.creditMeta[at] = creditMeta; }
    if (this.typeCode) this.typeCode[at] = this.typeCodeOfRow(cells);
    this.rowLine[at] = no;
    this.rawLines.push(raw);
    if (map.amounts.length > 1 && !(flags & FROM_DEBIT_CREDIT) && this.amountShape(cells[map.amounts[1]]) === OK
      && (this.shapeDigits !== amountDigits || this.shapeMeta !== amountMeta)) this.otherAmountDiffers++;

    // The description: the best-named column, or on a row where that cell is empty the next
    // best one that is not.
    const descriptions = map.descriptions;
    let description = cells[descriptions[0]];
    // trim() only when an end of the cell can be white space: most cells have none
    const first = description.charCodeAt(0), last = description.charCodeAt(description.length - 1);
    if (first <= SPACE || last <= SPACE || first >= NBSP || last >= NBSP) description = description.trim();
    for (let k = 1; description === '' && k < descriptions.length; k++) description = cells[descriptions[k]].trim();
    let code = this.descIndex.get(description);
    if (code === undefined) {
      code = this.descList.length;
      // a copy, so that the dictionary does not keep the whole file's text alive
      description = detach(description);
      this.descIndex.set(description, code);
      this.descList.push(description);
    }
    this.descCode[at] = code;
  }

  /** Double the capacity of every candidate column. */
  growColumns() {
    this.capacity *= 2;
    const always = ['datePart1', 'datePart2', 'datePart3', 'rowFlags',
      'amountDigits', 'amountMeta', 'descCode', 'rowLine'];
    for (const column of always) this[column] = doubled(this[column]);
    if (this.creditDigits) {
      this.creditDigits = doubled(this.creditDigits);
      this.creditMeta = doubled(this.creditMeta);
    }
    if (this.typeCode) this.typeCode = doubled(this.typeCode);
  }

  /** A two-digit year in full: the latest year with that ending that is not after next year
   *  (in 2026, 27 is 2027 and 99 is 1999), or 0 if that is before FIRST_SHORT_YEAR. */
  fullYear(twoDigits) {
    const latest = this.pivotYear + 1;
    let year = twoDigits + Math.floor(this.pivotYear / 100) * 100;
    if (year > latest) year -= 100; else if (year + 100 <= latest) year += 100;
    return year < FIRST_SHORT_YEAR ? 0 : year;
  }

  /** Count what one date says about the file's date order and about where its year stands. */
  voteOnDate(part1, part2, part3, flags) {
    if (flags & YEAR_FIRST) { this.yearFirstDates++; return; }
    this.otherDates++;
    if (part1 > 12) this.firstPartOver12++;
    if (part2 > 12) this.secondPartOver12++;
    const yearIfLast = flags & TWO_DIGIT_YEAR ? this.fullYear(part3) : part3;
    const readsYearLast = isCalendarDay(yearIfLast, part2, part1) || isCalendarDay(yearIfLast, part1, part2);
    let readsYearFirst = false;
    if (flags & SHORT_DATE) {
      this.shortFirstParts[part1] = 1; this.shortLastParts[part3] = 1;
      readsYearFirst = isCalendarDay(this.fullYear(part1), part2, part3);
    }
    if (readsYearLast && !readsYearFirst) this.yearLastOnly++;
    else if (readsYearFirst && !readsYearLast) this.yearFirstOnly++;
  }

  /** Count what one amount cell says about the file's decimal mark. */
  voteOnDecimal(meta) {
    const last = meta & LAST_MASK;
    if (!last) return;                                        // no separator: no opinion
    const asDecimal = (meta & DECIMAL_OK) !== 0, asThousands = (meta & THOUSANDS_OK) !== 0;
    if (asDecimal && asThousands) {
      if (last === LAST_IS_DOT) this.ambiguousDot++; else this.ambiguousComma++;
      return;
    }
    // "12.50" (dot as decimal) and "1,234,567" (comma as thousands) both say the mark is "."
    const dotIsDecimal = asDecimal === (last === LAST_IS_DOT);
    if (dotIsDecimal) this.dotIsDecimal++; else this.commaIsDecimal++;
  }

  // ---- 3. cells ----------------------------------------------------------------------
  /** Three numbers split by / - . or a space, with an optional time of day after them. The
   *  order is not known yet, so only the parts are kept, in shapePart1..3 and shapeFlags. */
  dateShape(cell) {
    let i = 0, end = cell.length;
    while (i < end && cell.charCodeAt(i) <= SPACE) i++;
    while (end > i && cell.charCodeAt(end - 1) <= SPACE) end--;
    if (i === end) return MISSING;
    let part1 = 0, part2 = 0, part3 = 0, digits1 = 0, digits2 = 0, digits3 = 0, c;
    while (i < end && isDigit(c = cell.charCodeAt(i))) { part1 = part1 * 10 + c - DIGIT_0; i++; digits1++; }
    if (digits1 === 0 || digits1 > 4 || !isDateSeparator(cell.charCodeAt(i))) return BAD;
    i++;
    while (i < end && isDigit(c = cell.charCodeAt(i))) { part2 = part2 * 10 + c - DIGIT_0; i++; digits2++; }
    if (digits2 === 0 || digits2 > 2 || !isDateSeparator(cell.charCodeAt(i))) return BAD;
    i++;
    while (i < end && isDigit(c = cell.charCodeAt(i))) { part3 = part3 * 10 + c - DIGIT_0; i++; digits3++; }
    if (digits3 === 0 || digits3 > 4) return BAD;
    // Only a time may follow. "05/01/2026 - 07/01/2026" is a period and "05/01/2026 x" is
    // anyone's guess; neither is this row's date.
    if (i < end && !TIME_OF_DAY.test(cell.slice(i, end))) return BAD;
    let flags = 0;
    if (digits1 === 4) {
      if (digits3 > 2) return BAD;
      flags = YEAR_FIRST;
    } else if (digits1 > 2 || (digits3 !== 4 && digits3 !== 2)) {
      return BAD;
    } else if (digits3 === 2) {
      flags = digits1 === 2 ? TWO_DIGIT_YEAR | SHORT_DATE : TWO_DIGIT_YEAR;
    }
    this.shapePart1 = part1; this.shapePart2 = part2; this.shapePart3 = part3;
    this.shapeFlags = flags;
    return OK;
  }

  /** Read an amount cell into shapeDigits (all its digits as one integer) and shapeMeta
   *  (facts about its sign and separators). Accepts a sign in front or behind (ASCII or any
   *  Unicode dash), (parentheses), DR / CR as the sign (DR = money out), a currency symbol
   *  or code on either side, and spaces or apostrophes between groups of three digits.
   *  Anything else is BAD, in particular text the parser cannot explain ("5%", "5 x",
   *  "12abc34", "4.50 OUT"): a character that might be a sign must never be dropped as
   *  decoration, which is what v1 does when it strips every non-numeric character. Two
   *  statements about the sign are BAD too, "(-5.00)" included: some exports mean minus five
   *  by it and some plus five. */
  amountShape(cell) {
    this.shapeDigits = 0; this.shapeMeta = 0;
    let i = 0, end = cell.length;
    while (i < end && (cell.charCodeAt(i) <= SPACE || isSpace(cell.charCodeAt(i)))) i++;
    while (end > i && (cell.charCodeAt(end - 1) <= SPACE || isSpace(cell.charCodeAt(end - 1)))) end--;
    if (i === end) return MISSING;
    let negative = false;
    let signs = 0;               // statements about the sign; more than one is a contradiction
    let unexplained = 0;         // characters that are neither digits, signs, spaces nor separators
    if (cell.charCodeAt(i) === OPEN_PAREN && cell.charCodeAt(end - 1) === CLOSE_PAREN) {
      negative = true; signs = 1;
      i++; end--;
    }

    // before the number: sign, currency
    const prefixStart = i;
    for (; i < end; i++) {
      const c = cell.charCodeAt(i);
      if (isDigit(c)) break;
      // ".50" starts the number, but the dot of "Rs.500" does not
      if ((c === DOT || c === COMMA) && isDigit(cell.charCodeAt(i + 1)) && unexplained === 0) break;
      if (isMinus(c)) { negative = !negative; signs++; }
      else if (c === PLUS) signs++;
      else if (isSpace(c)) continue;
      else if (c === DOT || c === COMMA || c === QUOTE || c === OPEN_PAREN || c === CLOSE_PAREN) return BAD;
      else unexplained++;
    }
    if (i === end) return BAD;

    // the number: digits, with dots and commas between them
    const numberStart = i;
    let digits = 0, digitCount = 0, leadingDigit = -1;
    let last = 0;                // LAST_IS_DOT or LAST_IS_COMMA: the kind of the latest separator
    let lastCount = 0;           // how many times that kind has appeared in a row
    let earlierCount = 0;        // separators of the other kind before it
    let kindChanges = 0;
    let digitsSinceSeparator = 0, digitsBeforeFirst = 0;
    let groupsOfThree = true;    // every group between two separators has three digits
    let spaced = false;          // a space or apostrophe stands between digit groups
    let digitsSinceSpace = 0;
    for (; i < end; i++) {
      const c = cell.charCodeAt(i);
      if (isDigit(c)) {
        if (leadingDigit === -1) leadingDigit = c - DIGIT_0;
        digits = digits * 10 + (c - DIGIT_0);
        digitCount++; digitsSinceSeparator++; digitsSinceSpace++;
      } else if (c === DOT || c === COMMA) {
        const kind = c === DOT ? LAST_IS_DOT : LAST_IS_COMMA;
        if (last === 0) digitsBeforeFirst = digitsSinceSeparator;
        else if (digitsSinceSeparator !== 3) groupsOfThree = false;
        if (kind === last) lastCount++;
        else {
          if (last !== 0) { earlierCount += lastCount; kindChanges++; }
          lastCount = 1; last = kind;
        }
        digitsSinceSeparator = 0;
      } else if ((isSpace(c) || c === APOSTROPHE) && isDigit(cell.charCodeAt(i + 1))) {
        // 1 234 or 1'234: one to three digits, then groups of three, all before any decimal
        // mark. "12 34" is two numbers, not 1234.
        if (last !== 0 || digitsSinceSpace < 1 || digitsSinceSpace > 3 || (spaced && digitsSinceSpace !== 3)) return BAD;
        spaced = true; digitsSinceSpace = 0;
      } else break;
    }
    const numberEnd = i;
    if (spaced) {
      // the spaces were the thousands separators, so a dot or comma can only be the decimal mark
      const wholeDigits = last === 0 ? digitsSinceSpace : digitsSinceSpace - digitsSinceSeparator;
      if (wholeDigits !== 3 || lastCount > 1 || earlierCount > 0) return BAD;
    }

    // after the number: sign, currency
    for (; i < end; i++) {
      const c = cell.charCodeAt(i);
      if (isMinus(c)) { negative = !negative; signs++; }
      else if (isSpace(c)) continue;
      else if (isDigit(c) || c === DOT || c === COMMA || c === PLUS) return BAD;
      else if (c === QUOTE || c === OPEN_PAREN || c === CLOSE_PAREN) return BAD;
      else unexplained++;
    }

    let saysCredit = false;
    if (unexplained > 0) {
      // Whatever stands next to the number, signs and spaces aside, must be explained: at
      // most one currency on each side, and DR or CR as the only statement about the sign.
      for (const side of [cell.slice(prefixStart, numberStart), cell.slice(numberEnd, end)]) {
        let currencies = 0;
        for (const word of side.split(SIGNS_AND_SPACES)) {
          if (word === '') continue;
          const said = wordByNumber(word);
          if (said === 0) return BAD;
          if (said & IS_CURRENCY && ++currencies > 1) return BAD;
          if (said & (SAYS_DR | SAYS_CR)) {
            if (signs > 0) return BAD;
            negative = (said & SAYS_DR) !== 0; saysCredit = !negative;
            signs++;
          }
        }
      }
    }
    if (signs > 1 || digitCount === 0 || digitCount > 15) return BAD;

    let meta = PRESENT | (negative ? NEGATIVE : 0) | (saysCredit ? SAYS_CREDIT : 0);
    if (last !== 0) {
      const wellGrouped = digitsBeforeFirst >= 1 && digitsBeforeFirst <= 3 && groupsOfThree;
      // valid if the last separator is the decimal mark: it appears once, after well-formed groups
      const asDecimal = lastCount === 1 && kindChanges <= 1 && (earlierCount === 0 || wellGrouped);
      // valid if it is a thousands separator: one kind only, groups of three, no leading zero
      const asThousands = !spaced && earlierCount === 0 && wellGrouped && digitsSinceSeparator === 3
        && leadingDigit !== 0;
      if (!asDecimal && !asThousands) return BAD;
      meta |= last | (asDecimal ? DECIMAL_OK : 0) | (asThousands ? THOUSANDS_OK : 0)
        | (Math.min(digitsSinceSeparator, DECIMALS_MASK) << DECIMALS_SHIFT);
    }
    this.shapeDigits = digits; this.shapeMeta = meta;
    return OK;
  }

  // ---- 4. whole-file decisions --------------------------------------------------------
  /** No more text: flush the last line, settle open quotes, and work out what this file's
   *  own rows prove about its format. Throws if there is nothing to read. */
  end() {
    if (this.ended) { if (this.error) throw this.error; return; }
    this.ended = true;
    if (this.heldCR) { this.heldCR = false; this.endLine('', '\r'); }
    if (this.lineParts.length) this.endLine('', '');
    while (this.pending) this.drain(this.failPending('the quote is still open at the end of the file'));
    if (!this.error && !this.headers) {
      this.error = new Error(`${this.name} is empty: there is no header row to read.`);
    }
    if (this.error) throw this.error;
    this.descIndex = null; this.typeIndex = null; this.cells = null;
    // Replayed lines are quarantined after later ones, so the list may be out of line order.
    const byLine = (a, b) => a.line - b.line;
    if (this.quarantined.some((q, k, list) => k > 0 && q.line < list[k - 1].line)) this.quarantined.sort(byLine);
    this.collectEvidence();
  }

  /** What the rows of this file prove about its dates, decimal mark and signs; what is
   *  assumed where they prove nothing; and where a hint would change how a row is read. */
  collectEvidence() {
    // Date order. A four-digit first part means year-first. Otherwise a first part above 12
    // must be a day and a second part above 12 must be a day, and the majority wins. If no
    // part is above 12, or both sides tie, the rows of this file do not decide.
    const yearFirst = this.yearFirstDates > 0 && this.yearFirstDates >= this.otherDates;
    let dateOrder = null;
    if (yearFirst) dateOrder = 'ymd';
    else if (this.secondPartOver12 > this.firstPartOver12) dateOrder = 'mdy';
    else if (this.firstPartOver12 > this.secondPartOver12) dateOrder = 'dmy';
    let dayMonthRows = 0, shortRows = 0;
    for (let i = 0; i < this.count; i++) {
      if (!(this.rowFlags[i] & YEAR_FIRST)) dayMonthRows++;
      if (this.rowFlags[i] & SHORT_DATE) shortRows++;
    }

    // Year place. "26/01/05" is 26 January 2005 or 5 January 2026. A date settles it when it
    // is a real date one way only ("26/03/31": there is no month 26, and "31" is no year a
    // two-digit year can stand for), and the majority of such dates wins. Likelihood is not
    // proof: a first part that takes fewer values than the last one looks like a year in
    // front, and the file is then read that way, but it stays undecided and says so.
    let yearPlace = null;
    if (!yearFirst && shortRows > 0) {
      if (this.yearFirstOnly > this.yearLastOnly) yearPlace = 'first';
      else if (this.yearLastOnly > this.yearFirstOnly) yearPlace = 'last';
    }
    const distinct = seen => seen.reduce((sum, flag) => sum + flag, 0);
    const firstParts = distinct(this.shortFirstParts), lastParts = distinct(this.shortLastParts);
    const looksYearFirst = !yearFirst && firstParts < lastParts;
    // the usual picture of a day/month/year file: not worth a note
    this.yearPlaceIsPlain = lastParts < firstParts;
    const yearPlaceOpen = !yearFirst && shortRows > 0 && yearPlace === null;

    // Number format. Cells that can only be read one way vote ("12,50", "1.234,56", "1,234.5").
    // Without a majority the rows do not decide; the default is then "." unless the only
    // separator-bearing cells are dots followed by three digits ("1.234"): a lone separator
    // before exactly three digits is read as a thousands separator, because an amount column
    // where every value has three decimals is not money.
    let decimal = null;
    if (this.commaIsDecimal > this.dotIsDecimal) decimal = ',';
    else if (this.dotIsDecimal > this.commaIsDecimal) decimal = '.';
    const voted = this.dotIsDecimal + this.commaIsDecimal > 0;
    const ambiguous = this.ambiguousDot + this.ambiguousComma > 0;
    const onlyDotsBeforeThreeDigits = !voted && this.ambiguousDot > this.ambiguousComma;

    this.noteColumns();
    const signFromType = this.signEvidence();

    // A file that has not settled where its year stands proves nothing about day and month
    // to anybody else, and "year first" answers the day/month question for itself.
    const provenOrder = yearPlace === 'first' ? 'ymd' : yearPlaceOpen ? null : dateOrder;
    this.evidence = { dateOrder: provenOrder, yearPlace, decimal, signFromType };
    this.ownDateOrder = dateOrder;
    this.defaults = {
      dateOrder: yearFirst ? 'ymd' : 'dmy',
      yearPlace: looksYearFirst ? 'first' : 'last',
      decimal: onlyDotsBeforeThreeDigits ? ',' : '.',
    };
    this.why = {
      dateOrder: this.firstPartOver12 + this.secondPartOver12 > 0
        ? 'the dates in this file point both ways'
        : 'no date in this file has a day above 12',
      yearPlace: this.yearFirstOnly + this.yearLastOnly > 0
        ? 'the dates in this file point both ways'
        : 'every date in this file is a real date both ways',
      decimal: voted
        ? 'the amounts in this file point both ways'
        : 'no amount in this file shows which mark is the decimal',
    };
    // A hint is only wanted where a row of this file would be read differently under it.
    // Wherever one is wanted the evidence above is null: no file both asks and answers.
    this.needs = {
      dateOrder: dateOrder === null && dayMonthRows > 0,
      yearPlace: yearPlaceOpen,
      decimal: decimal === null && (voted || ambiguous),
      signFromType: this.typeCode !== null && signFromType === null && this.rowsFromAmount > 0,
    };
  }

  /** What there is to say about the money columns that were read, in columnNote. */
  noteColumns() {
    const { map, headers } = this;
    const name = column => `"${headers[column]}"`;
    const doubtful = ['amount', 'debit', 'credit']
      .filter(role => this.cellsRefused[role] > this.cellsRead[role]).map(role => name(map[role]));
    if (doubtful.length) {
      this.addNote(`most cells under ${doubtful.join(' and ')} are not amounts: check that the right column `
        + `was read (headers: ${quoted(headers).join(', ')})`);
    }
    for (let i = 0; i < this.count; i++) {
      if (this.rowFlags[i] & FROM_DEBIT_CREDIT) this.rowsFromDebitCredit++; else this.rowsFromAmount++;
    }
    if (this.rowsFromAmount > 0 && this.rowsFromDebitCredit > 0) {
      const sides = [map.debit, map.credit].filter(column => column !== -1).map(name).join(' and ');
      this.addNote(`${this.rowsFromDebitCredit} rows have no number under ${name(map.amount)} and were read from ${sides}`);
    }
    if (this.otherAmountDiffers > 0) {
      this.addNote(`amounts were read from ${name(map.amount)}; ${name(map.amounts[1])} holds other numbers `
        + `on ${this.otherAmountDiffers} rows`);
    }
  }

  addNote(text) { this.columnNote = this.columnNote ? `${this.columnNote}; ${text}` : text; }

  /**
   * What the signs written in this file say about how to read them. Returns the evidence on
   * the "Type" column: true (it gives the sign), false (amounts are signed as written), or
   * null when no row says debit, or there is no such column. Also notes the readings that
   * are a choice, in columnNote, and counts the rows that are money out either way.
   *
   * Type column. It carries the sign only when the file itself shows that debits are written
   * without a minus: a DEBIT row with an unsigned amount, and no DEBIT row with a minus. Then
   * DEBIT rows are money out, CREDIT rows money in, and a row whose type cell says neither,
   * or whose amount has a sign of its own, is quarantined (resolve). Rows read from debit and
   * credit cells have their direction already and are left alone.
   *
   * Debit and credit columns. A debit cell is money out however it is signed ("4.50" and
   * "-4.50" are both seen in real exports); only a debit cell that says CR is refused. A
   * credit cell is read as written: positive is money in, and a minus in it is money out,
   * whether it is a reversed credit or a signed amount column under a header like "Paid In".
   * Neither rule depends on the other rows, so a slice of an export reads like the whole.
   */
  signEvidence() {
    const count = this.count, map = this.map, headers = this.headers;
    let debitsUnsigned = 0, debitsSigned = 0, creditsSigned = 0;
    let typedDebitsUnsigned = 0, typedDebitsSigned = 0;
    for (let i = 0; i < count; i++) {
      const meta = this.amountMeta[i];
      if (this.rowFlags[i] & FROM_DEBIT_CREDIT) {
        const creditIsMinus = (this.creditMeta[i] & NEGATIVE) !== 0;
        if (meta & PRESENT) { if (meta & NEGATIVE) debitsSigned++; else debitsUnsigned++; }
        if (creditIsMinus) creditsSigned++;
        if (meta & PRESENT || creditIsMinus) { this.rowsOutAsWritten++; this.rowsOutByType++; }
        continue;
      }
      if (meta & NEGATIVE) this.rowsOutAsWritten++;
      if (!this.typeCode || this.typeSigns[this.typeCode[i]] !== -1) continue;
      this.rowsOutByType++;
      if (meta & NEGATIVE) typedDebitsSigned++; else typedDebitsUnsigned++;
    }
    if (debitsSigned > 0 && debitsUnsigned > 0) {
      this.addNote(`"${headers[map.debit]}" holds amounts with and without a minus sign; `
        + 'all were read as money out');
    }
    if (creditsSigned > 0) {
      // A credit column on its own that holds minus signs is a signed amount column.
      if (map.debit === -1 && map.amount === -1) this.creditIsSigned = true;
      else this.addNote(`"${headers[map.credit]}" holds amounts with a minus sign; they were read as money out`);
    }

    if (!this.typeCode) return null;
    if (typedDebitsUnsigned > 0 && typedDebitsSigned > 0) {
      this.addNote(`"${headers[map.types[0]]}" says debit on rows with and without a minus sign, `
        + 'so amounts were read as written');
    }
    if (typedDebitsUnsigned + typedDebitsSigned === 0) return null;
    return typedDebitsSigned === 0;
  }

  /**
   * How this file is read under `hints`: { dateOrder, shortYearFirst, decimal, signFromType,
   * notes }. dateOrder is 'ymd', 'dmy' or 'mdy'; shortYearFirst says that 'ymd' also covers
   * dates with a two-digit year ("26/01/05"). The file's own evidence comes first, then the
   * hint, then the default; `notes` says in words what was borrowed or assumed. Cheap (no
   * row is touched), so a caller can ask whether new hints would change anything before
   * paying for resolve().
   */
  reading(hints) {
    this.end();
    const { evidence, defaults, needs, why } = this;
    const notes = [];
    const disagree = ', and the other imported files disagree with each other';

    let yearPlace = evidence.yearPlace ?? defaults.yearPlace;
    if (needs.yearPlace) {
      const hinted = hints?.yearPlace === 'first' || hints?.yearPlace === 'last';
      if (hinted) yearPlace = hints.yearPlace;
      const words = yearPlace === 'first' ? 'year-month-day' : 'with the year last';
      if (hinted) {
        notes.push(`two-digit dates read ${words} as in ${hints.yearPlaceFrom || 'another file'}: ${why.yearPlace}`);
      } else if (yearPlace === 'first' || !this.yearPlaceIsPlain || hints?.yearPlaceConflict) {
        notes.push(`two-digit dates assumed ${words}: ${why.yearPlace}`
          + `${hints?.yearPlaceConflict ? ', and the other files with these headers disagree with each other' : ''}`);
      }
    }
    const shortYearFirst = yearPlace === 'first';

    let dateOrder = shortYearFirst ? 'ymd' : this.ownDateOrder ?? defaults.dateOrder;
    if (needs.dateOrder && !shortYearFirst) {
      const hinted = hints?.dateOrder === 'dmy' || hints?.dateOrder === 'mdy';
      if (hinted) dateOrder = hints.dateOrder;
      const words = ORDER_WORDS[dateOrder];
      notes.push(hinted
        ? `date order ${words} taken from ${hints.dateOrderFrom || 'another file'}: ${why.dateOrder}`
        : `date order assumed ${words}: ${why.dateOrder}${hints?.dateOrderConflict ? disagree : ''}`);
    }
    const span = this.shortYearSpan(shortYearFirst);
    if (span) notes.push(`the two-digit years of this file run from ${span[0]} to ${span[1]}: check the date order`);

    let decimal = evidence.decimal ?? defaults.decimal;
    if (needs.decimal) {
      const hinted = hints?.decimal === '.' || hints?.decimal === ',';
      if (hinted) decimal = hints.decimal;
      const example = decimal === '.' ? '"1,234" read as 1234' : '"1.234" read as 1234';
      notes.push(hinted
        ? `decimal mark "${decimal}" taken from ${hints.decimalFrom || 'another file'} (${example}): ${why.decimal}`
        : `decimal mark assumed "${decimal}" (${example}): ${why.decimal}${hints?.decimalConflict ? disagree : ''}`);
    }

    let signFromType = evidence.signFromType === true;
    if (needs.signFromType) {
      const header = this.headers[this.map.types[0]];
      if (hints?.signFromType === true) {
        signFromType = true;
        const lender = hints.signFromTypeFrom || 'another file';
        notes.push(`amounts take their sign from "${header}" as in ${lender}: no row of this file says debit`);
      } else if (hints?.signFromTypeConflict) {
        notes.push('amounts read as written: the other files with these headers disagree on '
          + `whether "${header}" gives the sign`);
      }
    }

    if (this.columnNote) notes.push(this.columnNote);
    const rowsOut = signFromType ? this.rowsOutByType : this.rowsOutAsWritten;
    if (rowsOut === 0 && this.count >= ROWS_BEFORE_NO_SPEND_NOTE) {
      notes.push('no row of this file was read as money out: if it is a card statement that writes '
        + 'charges without a minus sign, they are counted as income here');
    }
    return { dateOrder, shortYearFirst, decimal, signFromType, notes };
  }

  /** [first, last] year of the file's two-digit years under a reading, if they cover more
   *  than SHORT_YEAR_SPAN years, which no single statement does; otherwise null. */
  shortYearSpan(shortYearFirst) {
    const seen = shortYearFirst ? this.shortFirstParts : this.shortLastParts;
    let first = Infinity, last = -Infinity;
    for (let twoDigits = 0; twoDigits < 100; twoDigits++) {
      const year = seen[twoDigits] ? this.fullYear(twoDigits) : 0;
      if (year === 0) continue;
      if (year < first) first = year;
      if (year > last) last = year;
    }
    return last - first > SHORT_YEAR_SPAN ? [first, last] : null;
  }

  /**
   * The FileResult under this file's own evidence, falling back to `hints` and then to the
   * defaults (see reading). Reads only the stored shapes, so it can be called again with
   * other hints. hints: { dateOrder: 'dmy'|'mdy', yearPlace: 'first'|'last',
   * decimal: '.'|',', signFromType: boolean, and for the notes dateOrderFrom / yearPlaceFrom /
   * decimalFrom / signFromTypeFrom (who the hint came from) and dateOrderConflict /
   * yearPlaceConflict / decimalConflict / signFromTypeConflict (other files disagree) }.
   */
  resolve(hints) {
    const { dateOrder, shortYearFirst, decimal, signFromType, notes } = this.reading(hints);
    const decimalKind = decimal === '.' ? LAST_IS_DOT : LAST_IS_COMMA;
    const count = this.count;
    const day = new Int32Array(count), cents = new Float64Array(count);
    const desc = new Uint32Array(count), line = new Uint32Array(count);
    // the file's dictionary holds only descriptions of accepted rows, in first-seen order
    const newCode = new Int32Array(this.descList.length).fill(-1), dict = [];
    const rejected = [];
    let i = 0, n = 0;
    const reject = (reason, detail) => {
      rejected.push({ line: this.rowLine[i], raw: detach(this.rawLines[i]), reason, detail });
    };
    for (; i < count; i++) {
      const dayNumber = this.dayOf(i, dateOrder, shortYearFirst, reject);
      if (dayNumber === NO_DAY) continue;
      const amount = this.centsOf(i, decimalKind, decimal, signFromType, reject);
      if (Number.isNaN(amount)) continue;                     // rejected
      let code = newCode[this.descCode[i]];
      if (code === -1) {
        code = newCode[this.descCode[i]] = dict.length;
        dict.push(this.descList[this.descCode[i]]);
      }
      day[n] = dayNumber; cents[n] = amount; desc[n] = code; line[n] = this.rowLine[i];
      n++;
    }
    let quarantined = this.quarantined;
    if (rejected.length) quarantined = quarantined.concat(rejected).sort((a, b) => a.line - b.line);

    let layout = 'amount';
    if (signFromType) layout = 'amount-type';
    else if (this.map.amount === -1 ? !this.creditIsSigned : this.rowsFromDebitCredit > this.rowsFromAmount) {
      layout = 'debit-credit';
    }
    const fit = column => (n === count ? column : column.slice(0, n));
    return {
      name: this.name,
      bytes: this.size,
      rowsRead: n + quarantined.length,
      format: {
        delimiter: String.fromCharCode(this.delimiter), dateOrder, decimal, layout,
        headers: this.headers,
        dateOrderDecided: this.evidence.dateOrder !== null,
        decimalDecided: this.evidence.decimal !== null,
        notes,
      },
      n,
      day: fit(day),
      cents: fit(cents),
      desc: fit(desc),
      dict,
      line: fit(line),
      quarantined,
    };
  }

  /** Days since 1970 of candidate row i under a date order, or NO_DAY after rejecting it. */
  dayOf(i, dateOrder, shortYearFirst, reject) {
    const words = ORDER_WORDS[dateOrder];
    const flags = this.rowFlags[i];
    // a two-digit year stands first only in a short date, and only if the file is read so
    const yearFirst = (flags & YEAR_FIRST) !== 0 || (shortYearFirst && (flags & SHORT_DATE) !== 0);
    if (yearFirst !== (dateOrder === 'ymd')) {
      reject('bad_date', `the rest of this file writes dates ${words}`);
      return NO_DAY;
    }
    let year, month, dayOfMonth;
    if (dateOrder === 'ymd') {
      year = this.datePart1[i]; month = this.datePart2[i]; dayOfMonth = this.datePart3[i];
    } else if (dateOrder === 'mdy') {
      month = this.datePart1[i]; dayOfMonth = this.datePart2[i]; year = this.datePart3[i];
    } else {
      dayOfMonth = this.datePart1[i]; month = this.datePart2[i]; year = this.datePart3[i];
    }
    if (!(flags & YEAR_FIRST) && flags & TWO_DIGIT_YEAR) {
      const written = year;
      year = this.fullYear(written);
      if (year === 0) {
        reject('bad_date', `the two-digit year "${pad2(written)}" is more than a year ahead, and `
          + `19${pad2(written)} is too long ago for a two-digit year: write the year in full`);
        return NO_DAY;
      }
    }
    if (year < MIN_YEAR || year > MAX_YEAR) {
      reject('bad_date', `year ${year} is outside ${MIN_YEAR}–${MAX_YEAR}`);
      return NO_DAY;
    }
    if (month < 1 || month > 12) {
      reject('impossible_date', `there is no month ${month} (dates in this file are ${words})`);
      return NO_DAY;
    }
    const days = daysInMonth(year, month);
    if (dayOfMonth < 1 || dayOfMonth > days) {
      reject('impossible_date', `${year}-${pad2(month)} has ${days} days, not ${dayOfMonth}`);
      return NO_DAY;
    }
    return daysFromCivil(year, month, dayOfMonth);
  }

  /** Integer cents of candidate row i (negative = money out), or NaN after rejecting it. */
  centsOf(i, decimalKind, decimal, signFromType, reject) {
    const fromDebitCredit = (this.rowFlags[i] & FROM_DEBIT_CREDIT) !== 0;
    const meta = this.amountMeta[i];
    let amount = shapeCents(this.amountDigits[i], meta, decimalKind);
    const credit = fromDebitCredit ? shapeCents(this.creditDigits[i], this.creditMeta[i], decimalKind) : 0;
    if (Number.isNaN(amount) || Number.isNaN(credit)) {
      reject('bad_amount', `the separators do not fit this file's number format (decimal mark "${decimal}")`);
      return NaN;
    }
    if (Math.abs(amount) > MAX_CENTS || Math.abs(credit) > MAX_CENTS) {
      reject('bad_amount', TOO_LARGE);
      return NaN;
    }
    if (fromDebitCredit) {
      // the debit cell is money out however it is signed, the credit cell is read as written
      // (see signEvidence)
      if (meta & SAYS_CREDIT) {
        reject('bad_amount', `the cell under "${this.headers[this.map.debit]}" says CR, against its own column`);
        return NaN;
      }
      amount = credit - Math.abs(amount);
    } else if (signFromType) {
      const type = this.typeCode[i], sign = this.typeSigns[type];
      const header = this.headers[this.map.types[0]];
      if (sign === 0) {
        reject('bad_amount', `the amounts in this file take their sign from "${header}", `
          + `and "${this.typeTexts[type]}" does not say money in or money out`);
        return NaN;
      }
      if (meta & NEGATIVE) {
        reject('bad_amount', `the amount has a minus sign although "${header}" already says `
          + 'which way the money went');
        return NaN;
      }
      amount = sign * Math.abs(amount);
    }
    if (amount === 0) {                                       // a debit and a credit that cancel
      reject('zero_amount', '');
      return NaN;
    }
    return amount;
  }

  /** What the engine keeps of a scanned file. The row shapes and raw lines stay alive behind
   *  resolve(), so holding a ParsedFile costs two to three times the file's text in memory. */
  parsed() {
    this.end();
    return {
      name: this.name, bytes: this.size, headers: this.headers,
      evidence: this.evidence, needs: this.needs,
      reading: hints => this.reading(hints),
      resolve: hints => this.resolve(hints),
    };
  }
}

/** What one word beside a number says: IS_CURRENCY, SAYS_DR, SAYS_CR, two of them ("\u00a3DR"),
 *  or 0 for a word that is neither. */
function wordByNumber(word) {
  const parts = WORD_BY_NUMBER.exec(word);
  if (!parts) return 0;
  const symbol = parts[2];
  let said = symbol ? IS_CURRENCY : 0;
  for (const letters of [parts[1], parts[3]]) {
    if (letters === '') continue;
    const upper = letters.toUpperCase();
    if (upper === 'DR' || upper === 'CR') {
      if (said & (SAYS_DR | SAYS_CR)) return 0;
      said |= upper === 'DR' ? SAYS_DR : SAYS_CR;
    } else if (CURRENCY_CODES.has(upper) || (symbol && SYMBOL_PREFIXES.has(upper))) {
      if (said & IS_CURRENCY && !symbol) return 0;
      said |= IS_CURRENCY;
    } else return 0;
  }
  return said;
}

/** Integer cents of one amount shape under the file's decimal mark; NaN if it does not fit.
 *  A cell that was empty (no PRESENT bit) is 0. */
function shapeCents(digits, meta, decimalKind) {
  if (!(meta & PRESENT)) return 0;
  const last = meta & LAST_MASK;
  let cents;
  if (last === 0) {
    cents = digits * 100;
  } else if (last === decimalKind) {
    if (!(meta & DECIMAL_OK)) return NaN;
    const decimals = (meta >> DECIMALS_SHIFT) & DECIMALS_MASK;
    if (decimals <= 2) {
      cents = digits * (decimals === 0 ? 100 : decimals === 1 ? 10 : 1);
    } else {
      // more than two decimals: round half away from zero on the exact digits (v1 rounds a
      // binary float, so "1.005" becomes 1.00 there and 1.01 here)
      const unit = 10 ** (decimals - 2), whole = Math.floor(digits / unit);
      cents = whole + ((digits - whole * unit) * 2 >= unit ? 1 : 0);
    }
  } else {
    if (!(meta & THOUSANDS_OK)) return NaN;
    cents = digits * 100;
  }
  return meta & NEGATIVE ? -cents : cents;
}

/**
 * Streaming form: push the text in pieces of any size, then finish() → FileResult, or
 * end() → ParsedFile if the format may have to be settled later (see scanFile).
 * push never throws; a header that cannot be mapped (or an empty file) throws in finish()/end().
 * `hints` are described at parseFile.
 */
export function createFileParser(name, hints) {
  const parser = new FileParser(name, hints);
  return {
    push: chunk => parser.push(chunk),
    end: () => parser.parsed(),
    finish: () => parser.resolve(hints),
  };
}

/**
 * Read one CSV file without committing to a format → ParsedFile:
 *   { name, bytes, headers,
 *     evidence: { dateOrder: 'ymd'|'dmy'|'mdy'|null, decimal: '.'|','|null,
 *                 signFromType: true|false|null }      what this file's rows prove,
 *     needs:    { dateOrder, decimal, signFromType }   true where a hint would change how a
 *                                                      row of this file is read,
 *     reading(hints?) → { dateOrder, decimal, signFromType, notes }   how it would be read,
 *     resolve(hints?) → FileResult }
 * reading and resolve may be called any number of times. options: { currentYear } for
 * two-digit years.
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
 * hints: { dateOrder: 'dmy'|'mdy', decimal: '.'|',', signFromType: boolean } say how to read
 * what the file leaves open, and are ignored wherever its own rows decide; { currentYear }
 * sets the pivot for two-digit years (yy is read as the latest year ending in yy that is not
 * after next year). Without hints an undecided file is read day/month/year with "1,234" as a
 * thousand and its amounts as written, and format.notes names the assumptions about dates
 * and decimals.
 */
export function parseFile(name, text, hints) {
  const parser = new FileParser(name, hints);
  parser.push(text);
  return parser.resolve(hints);
}
