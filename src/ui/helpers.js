// Pure helpers behind the page (src/app.js): the text of the two CSV downloads and of the
// import messages, and two small reshapings of the engine's `run`. No DOM, so they run in
// Node and are tested in tests/ui.test.js.

export const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);

/** How a date order and a decimal mark are named wherever the page prints them. */
export const DATE_ORDER_TEXT = { ymd: 'year-month-day', dmy: 'day/month/year', mdy: 'month/day/year' };
export const DECIMAL_TEXT = { ',': 'decimal comma', '.': 'decimal point' };

// ---------- CSV downloads ----------

/**
 * A spreadsheet runs a cell that starts with = + - or @ as a formula, and bank descriptions
 * are text somebody else wrote. A leading apostrophe makes the cell plain text again.
 * Only for text cells: a negative amount must stay a number.
 */
export function guardFormula(value) {
  const s = String(value ?? '');
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

/** One CSV cell, quoted only when it has to be. */
export function csvCell(value) {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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
  const files = run?.files ?? [];
  return n > 0 ? files.slice(-n) : [];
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
  const same = { date: '', decimal: '' };
  if (!before || before.error || before.name !== after.name) return same;
  const was = before.format ?? {}, is = after.format ?? {};
  return {
    date: was.dateOrder === is.dateOrder ? '' : DATE_ORDER_TEXT[is.dateOrder] ?? String(is.dateOrder ?? ''),
    decimal: was.decimal === is.decimal ? '' : DECIMAL_TEXT[is.decimal] ?? 'another decimal mark',
  };
}

/** The names the engine itself lists as re-read with a changed reading, or null if it does not say. */
function engineChanged(run) {
  const list = run?.reread?.changed;
  if (!Array.isArray(list)) return null;
  return new Set(list.map(entry => (typeof entry === 'string' ? entry : entry?.name)).filter(Boolean));
}

/**
 * An import can settle (or unsettle) the date order or decimal mark of a file imported
 * earlier; the engine then reads that file again and numbers already on screen move. This is
 * the sentence that says so, or '' when no earlier file's reading changed.
 *   before  the run on screen before the import (null on the landing page)
 *   after   the run the import returned
 *   n       how many files the import added: the last n receipts are its own, not "earlier"
 * The engine's own list (run.reread.changed, file names) decides which files are named when
 * it is there. Without it the receipts are compared, which also tells a real change of
 * reading apart from a re-read that came out the same. A file imported twice has two
 * receipts and is named once.
 */
export function rereadNotice(before, after, n) {
  const files = after?.files ?? [];
  const earlier = files.slice(0, Math.max(0, files.length - Math.max(0, n)));
  const named = engineChanged(after);
  const changed = new Map();   // name → how its reading changed
  earlier.forEach((file, i) => {
    if (file.error || changed.has(file.name)) return;
    const how = readingChange(before?.files?.[i], file);
    if (named ? named.has(file.name) : how.date || how.decimal) changed.set(file.name, how);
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

/** True when the ledger holds at least one row, i.e. there is something a dashboard could show. */
export const hasRows = run => Number(run?.ledger?.rows) > 0;

/**
 * What the landing page says when an import ends with an empty ledger. It names the files,
 * says how many rows were read and why none of them could be loaded, and never invents a number.
 */
export function emptyImportMessage(run, n, fmtCount = v => Number(v).toLocaleString()) {
  const receipts = receiptsOfCall(run, n);
  const read = receipts.filter(f => !f.error);
  const names = read.map(f => f.name).join(', ');
  const rowsRead = read.reduce((a, f) => a + (Number(f.rowsRead) || 0), 0);
  const quarantined = read.reduce((a, f) => a + (Number(f.quarantined) || 0), 0);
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
  if (!run?.quarantine || !all || !Array.isArray(all.rows)) return run;
  if (all.total !== run.quarantine.total) return run;
  return { ...run, quarantine: { ...run.quarantine, sample: all.rows } };
}
