// Pure helpers behind the page (src/app.js): the text of the two CSV downloads and of the
// import messages, and two small reshapings of the engine's `run`. No DOM, so they run in
// Node and are tested in tests/ui.test.js.

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);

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
  return [columns.join(','), ...(rows ?? []).map(r => columns.map(c => cell(r, c)).join(','))].join('\n');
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
  return receiptsOfCall(run, n).filter(f => f.error).map(f => `${f.name} was not imported: ${f.error}`).join(' ');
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
  if (!read.length) parts.push('No rows could be loaded.');
  else if (!rowsRead) parts.push(`No rows could be loaded from ${names}: ${read.length === 1 ? 'the file has' : 'the files have'} a header row but no transactions under it.`);
  else if (quarantined >= rowsRead) {
    parts.push(`No rows could be loaded from ${names}: ${rowsRead === 1 ? 'the 1 row that was read was set aside' : `all ${fmtCount(rowsRead)} rows that were read were set aside`}. ${rowsRead === 1 ? 'It is' : 'They are'} listed below with the reason.`);
  } else {
    parts.push(`No rows could be loaded from ${names}: ${fmtCount(rowsRead)} ${plural(rowsRead, 'row')} read, ${fmtCount(quarantined)} set aside.`);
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
  if (!run?.quarantine || !all || all.total !== run.quarantine.total || !Array.isArray(all.rows)) return run;
  return { ...run, quarantine: { ...run.quarantine, sample: all.rows } };
}
