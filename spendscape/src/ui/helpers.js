// Pure helpers behind the page (src/app.js): the text of the two CSV downloads and of the
// import messages, what stored settings are worth, and small reshapings of the engine's `run`.
// No DOM, so they run in Node and are tested in tests/ui.test.js.
import { titleCase } from '../analyze.js';
import { dayOfIso } from '../engine/calendar.js';

export const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);

/** 1234 → "1,234", in the reader's locale. The default of every `fmtCount` option on the page. */
export const countText = n => Number(n).toLocaleString();

/** 1 → "1st", 12 → "12th", 23 → "23rd". */
export function ordinal(n) {
  const suffixes = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
}

/** How a date order and a decimal mark are named wherever the page prints them. */
export const DATE_ORDER_TEXT = { ymd: 'year-month-day', dmy: 'day/month/year', mdy: 'month/day/year' };
export const DECIMAL_TEXT = { ',': 'decimal comma', '.': 'decimal point' };

/** "2026-03-01" of a Date, on the reader's own calendar day. */
export const localDay = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');

// ---------- names for things that have none ----------

const DIRECTION_CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
// Hebrew, Arabic and their neighbours: such a name is isolated (U+2068 … U+2069), so that it
// reads right to left and the sentence or the sum it stands in does not.
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/**
 * A bank row may have an empty description, and a description of digits only has an empty
 * merchant key. Both are loaded (the amount is real), so both need something to be called by.
 */
export const descriptionText = description => (String(description ?? '').trim() ? description : '(no description)');
export const merchantName = key => {
  const name = merchantTitle(key);
  if (!name) return '(no merchant name)';
  return RIGHT_TO_LEFT.test(name) ? `\u2068${name}\u2069` : name;
};

/**
 * A merchant key with its words capitalised: "perfumería ana" → "Perfumería Ana". The first
 * version's titleCase() takes an accented letter for the end of a word ("PerfumeríA Ana").
 * Characters that only steer the direction of text are dropped: a bank row may hold one that
 * would turn round everything after the name, amounts included.
 */
export const merchantTitle = key => key.replace(DIRECTION_CONTROLS, '')
  .replace(/(^|[^\p{L}\p{M}\p{N}_])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());

// One formatter per style and locale. toLocaleString() builds a new one on every call, and the
// charts ask for a month's name a few hundred times per drawing: in a profile of the demo's
// first drawing that was half of the time spent in the charts.
// The calendar is named because a locale can bring its own: in Persian, "2026-03" would be
// printed as Esfand, a month that ends in the middle of March.
const monthFormats = new Map();
function monthText(month, style, locale) {
  const key = `${style} ${locale ?? ''}`;
  let format = monthFormats.get(key);
  if (!format) monthFormats.set(key, format = new Intl.DateTimeFormat(locale, { month: style, timeZone: 'UTC', calendar: 'gregory' }));
  return format.format(new Date(`${month}-01T00:00:00Z`));
}

/** The month as the axis prints it. Intl's own abbreviation: three letters of "juin" and "juillet" are both "jui". */
export const shortMonth = (month, locale) => monthText(month, 'short', locale);

/**
 * How a chart of these months prints them: the short name, and with its year where two of them
 * share a name ("Mar ’26" and "Mar ’27" of a ledger with a hole in it).
 */
export function monthLabels(months, locale) {
  const seen = new Set(), twice = new Set();
  for (const month of months) (seen.has(month.slice(5)) ? twice : seen).add(month.slice(5));
  return month => (twice.has(month.slice(5)) ? `${shortMonth(month, locale)} ’${month.slice(2, 4)}` : shortMonth(month, locale));
}

/** The month's full name: what the first version's monthName() gives, without a new formatter per call. */
export const longMonth = (month, locale) => monthText(month, 'long', locale);

/**
 * The engine words its insights like the first version does, to the letter. The page corrects
 * what that gets wrong: "1 active recurring charges", "You kept -0%", and the merchants' names,
 * which are said here as everywhere else on the page. `merchants` are the keys a sentence may
 * name (see insightMerchants).
 */
export function insightText(text, merchants = []) {
  text = text.replaceAll('JP¥', '¥');   // as formatMoney() writes it
  for (const key of merchants) {
    const before = titleCase(key), name = merchantName(key);
    if (text.startsWith(`${before} has gone up by `)) return name + text.slice(before.length);
    const at = ` at ${before} on `;
    if (text.startsWith('Unusual: ') && text.includes(at)) return text.replace(at, () => ` at ${name} on `);
  }
  return text.replace(/^1 active recurring charges add up to /, '1 active recurring charge adds up to ')
    .replace(/^You kept -0% /, 'You kept 0% ');
}

/** The merchants the engine's insights can name: the recurring charges, and the most unusual charge. */
export const insightMerchants = ({ recurring, anomalies }) => [...recurring, ...anomalies.slice(0, 1)].map(entry => entry.merchant);

// ---------- stored settings ----------

/**
 * The category corrections read from storage: { merchant: category }. Storage is outside the
 * page's control (an older version, another tab, a user in DevTools), so anything that is not
 * a plain object of known category names is dropped instead of being written to later.
 */
export function storedOverrides(value, categories) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, category]) => categories.includes(category)));
}

/**
 * The learning switch as it was stored: on unless what was stored says off. localStorage holds
 * the word "off", the vault's manifest `learning: false`; a vault saved before the switch went
 * into it says nothing, and anything else that storage may hold means the default, on.
 */
export const storedLearning = value => value !== false && value !== 'off';

/**
 * The company corrections of the Upstream card as they were stored: { answer key: { code, name } },
 * where the code null is "none of these companies". Anything of another shape is dropped, and so is
 * an answer kept under a merchant alone, as the first days of the card stored it: it would now reach
 * lines its question never showed. The question is then simply asked again.
 */
/** An answer key as src/engine/upstream.js answerKey() writes it: merchant, code and name found, with U+001F between. */
const ANSWER_KEY = /^[^\u001f]*\u001f[0-9][0-9A-Z]{3}\u001f[^\u001f]+$/;
export function storedCompanies(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key, entry]) => (
    ANSWER_KEY.test(key) && entry !== null && typeof entry === 'object' && typeof entry.name === 'string' && (entry.code === null || /^[0-9][0-9A-Z]{3}$/.test(entry.code)))));
}

/**
 * What the person said about the day their statement was made, as it was stored: { day, lastRow },
 * two dates, the day not before the last row. Anything else is no answer.
 */
export function storedDay(value) {
  const { day, lastRow } = value !== null && typeof value === 'object' ? value : /** @type {any} */ ({});
  const isDay = iso => typeof iso === 'string' && !Number.isNaN(dayOfIso(iso));
  return isDay(day) && isDay(lastRow) && day >= lastRow ? { day, lastRow } : null;
}

/** The corrections with one merchant set to `category`, or back to automatic when it is null. */
export function withOverride(overrides, merchant, category) {
  const next = { ...overrides };
  if (category) next[merchant] = category; else delete next[merchant];
  return next;
}

// ---------- CSV downloads ----------

// Where a spreadsheet may see the start of a cell, before a sign that makes it a formula (the
// full-width signs count in Japanese editions of Excel):
//   - the start of the text, also behind control characters, which spreadsheets drop;
//   - after a semicolon, a tab or a line end inside the text. A Spanish or German Excel splits
//     the lines of any .csv at semicolons, not at commas, and then the quotes round our cell do
//     not stand where a cell begins and protect nothing.
// The pattern takes every run of white space, semicolons and quotes whole, with the sign after
// it if there is one, so that a long run is read once.
const BEFORE_SIGN = /([\s\0-\x1f;"]+|^)([=+\-@\uff1d\uff0b\uff0d\uff20])?/g;

/**
 * A spreadsheet runs a cell that starts with = + - or @ as a formula, and bank descriptions
 * are text somebody else wrote. An apostrophe in front makes the cell plain text again.
 * Only for text cells: a negative amount must stay a number.
 */
export function guardFormula(value) {
  return String(value ?? '').replace(BEFORE_SIGN, (found, run, sign, at) => {
    const startsCell = /[;\t\r\n]/.test(run) || (at === 0 && /^(?:[\0-\x1f]|$)/.test(run));
    return sign && startsCell ? `${run}'${sign}` : found;
  });
}

/** One CSV cell, quoted only when it has to be: also round a semicolon or a tab, at which a
 *  spreadsheet that is told to use every usual separator would split it. */
export function csvCell(value) {
  const s = String(value ?? '');
  return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Rows → CSV text. Columns named in `amounts` are written as plain numbers with two
 * decimals (2650.00, -4.50); every other cell is text and goes through guardFormula.
 */
export function ledgerCSV(rows, columns, { amounts = ['amount'] } = {}) {
  const cell = (row, c) => {
    if (!amounts.includes(c)) return csvCell(guardFormula(row[c]));
    const n = Number(row[c]);
    return row[c] == null || row[c] === '' || !Number.isFinite(n) ? '' : n.toFixed(2);
  };
  const lines = (rows ?? []).map(row => columns.map(c => cell(row, c)).join(','));
  return [columns.join(','), ...lines].join('\n');
}

// ---------- import messages ----------

/**
 * The receipts of the files in the import that just finished. `run.files` is the log of the
 * whole session, and one import of n files adds its n receipts at the end; an earlier file
 * with the same name is somebody else's receipt.
 */
export function receiptsOfCall(run, n) {
  return n > 0 ? run.files.slice(-n) : [];
}

/** "x.csv was not imported: reason", for the files of this import that failed; '' when none did. */
export function failedNotice(run, n) {
  const failed = receiptsOfCall(run, n).filter(f => f.error);
  return failed.map(f => `${f.name} was not imported: ${f.error}`).join(' ');
}

/** "Reading 3 files…": what the import controls say while a slow import runs. */
export const readingText = n => `Reading ${n} ${plural(n, 'file')}…`;

// ---------- earlier files read again ----------

/**
 * How a file's reading differs from the same file's receipt before the import:
 * { date: 'day/month/year', decimal: 'decimal comma' }, each '' when that part did not change.
 */
function readingChange(before, after) {
  if (!before || before.error) return { date: '', decimal: '' };
  const was = before.format, is = after.format;
  return {
    date: was.dateOrder === is.dateOrder ? '' : DATE_ORDER_TEXT[is.dateOrder],
    decimal: was.decimal === is.decimal ? '' : DECIMAL_TEXT[is.decimal],
  };
}

/**
 * An import can settle (or unsettle) the date order or decimal mark of a file imported
 * earlier; the engine then reads that file again and numbers already on screen move. This is
 * the sentence that says so, or '' when no earlier file's reading changed.
 *   before  the run on screen before the import (null on the landing page)
 *   after   the run the import returned; after.reread.changed names the files concerned
 *   n       how many files the import added: the last n receipts are its own, not "earlier"
 * The receipts before and after are compared only for the wording (which part of the reading
 * changed). A file imported twice has two receipts and is named once.
 */
export function rereadNotice(before, after, n) {
  const named = new Set(after.reread.changed);
  const earlier = after.files.slice(0, Math.max(0, after.files.length - n));
  const changed = new Map();   // name → how its reading changed
  earlier.forEach((file, i) => {
    if (file.error || changed.has(file.name) || !named.has(file.name)) return;
    changed.set(file.name, readingChange(before?.files[i], file));
  });
  if (!changed.size) return '';
  const tail = 'after this import; totals changed.';
  if (changed.size === 1) {
    const [[name, how]] = changed;
    const as = `${how.date ? ` as ${how.date}` : ''}${how.decimal ? ` with a ${how.decimal}` : ''}`;
    return `${name} was read again${as} ${tail}`;
  }
  const labels = [...changed].map(([name, how]) => {
    const reading = [how.date, how.decimal].filter(Boolean).join(', ');
    return reading ? `${name} (${reading})` : name;
  });
  // Up to three files are all named; beyond that two are, and the rest are counted.
  const shown = labels.length <= 3 ? labels : labels.slice(0, 2);
  const rest = labels.length - shown.length;
  const names = rest
    ? `${shown.join(', ')} and ${rest} other earlier ${plural(rest, 'file')}`
    : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
  return `${names} were read again ${tail}`;
}

/**
 * Files of this import that were read without an error and still added nothing to the ledger:
 * a header with no rows, rows that were all set aside, or rows that were all loaded already.
 * On the landing page the same import gets a full message (emptyImportMessage); on an open
 * dashboard nothing visible changes, so this sentence is the only sign the file arrived.
 */
export function addedNothingNotice(run, n, fmtCount = countText) {
  const why = file => {
    const rows = `${fmtCount(file.rowsRead)} ${plural(file.rowsRead, 'row')}`;
    if (!file.rowsRead) return 'it has a header row but no transactions under it';
    if (file.duplicates === file.rowsRead) {
      return file.rowsRead === 1 ? 'its 1 row was already loaded' : `all ${rows} were already loaded`;
    }
    if (file.quarantined === file.rowsRead) {
      return file.rowsRead === 1 ? 'its 1 row was set aside (see the import receipt)'
        : `all ${rows} were set aside (see the import receipt)`;
    }
    return `of its ${rows}, ${fmtCount(file.duplicates)} were already loaded and `
      + `${fmtCount(file.quarantined)} set aside`;
  };
  return receiptsOfCall(run, n)
    .filter(file => !file.error && file.loaded === 0)
    .map(file => `${file.name} added nothing: ${why(file)}.`)
    .join(' ');
}

/**
 * The ledger's "today" is its newest row: what has stopped, what is expected next and the forecast
 * count from there, and one mistyped year moves them all. The engine reads no clock, so it is the
 * page that says it. A day's grace, because the bank may be in a time zone where it is tomorrow.
 */
export function futureNotice(run, now = new Date()) {
  const { to } = run.ledger;
  const tomorrow = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  if (!to || to <= tomorrow) return '';
  return `The newest row is dated ${to}, which is still to come. Recurring charges and the forecast count from that day; if the date is a mistake, correct the file and import it again.`;
}

/** True when the ledger holds at least one row, i.e. there is something a dashboard could show. */
export const hasRows = run => run.ledger.rows > 0;

/**
 * What the landing page says when an import ends with an empty ledger. It names the files,
 * says how many rows were read and why none of them could be loaded, and never invents a number.
 */
export function emptyImportMessage(run, n, fmtCount = countText) {
  const receipts = receiptsOfCall(run, n);
  const read = receipts.filter(f => !f.error);
  const names = read.map(f => f.name).join(', ');
  const rowsRead = read.reduce((sum, f) => sum + f.rowsRead, 0);
  const quarantined = read.reduce((sum, f) => sum + f.quarantined, 0);
  const parts = [];
  const from = `No rows could be loaded from ${names}:`;
  if (!read.length) {
    parts.push('No rows could be loaded.');
  } else if (!rowsRead) {
    const have = read.length === 1 ? 'the file has' : 'the files have';
    parts.push(`${from} ${have} a header row but no transactions under it.`);
  } else if (quarantined >= rowsRead) {
    const setAside = rowsRead === 1
      ? 'the 1 row that was read was set aside'
      : `all ${fmtCount(rowsRead)} rows that were read were set aside`;
    parts.push(`${from} ${setAside}. ${rowsRead === 1 ? 'It is' : 'They are'} listed below with the reason.`);
  } else {
    parts.push(`${from} ${fmtCount(rowsRead)} ${plural(rowsRead, 'row')} read, ${fmtCount(quarantined)} set aside.`);
  }
  const failed = failedNotice(run, n);
  if (failed) parts.push(failed);
  return parts.join(' ');
}

// ---------- quarantine ----------

/**
 * The run carries only the first 100 quarantined rows. Once the user has asked for all of
 * them, `all` = { total, rows } is kept by the page and put back into every later run, for
 * as long as the number of quarantined rows has not changed.
 */
export function withQuarantine(run, all) {
  if (!all || all.total !== run.quarantine.total) return run;
  return { ...run, quarantine: { ...run.quarantine, sample: all.rows } };
}
