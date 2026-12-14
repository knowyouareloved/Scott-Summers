// The run strip: one line that says what the pipeline did to the files, and expands into
// the import receipt (per-file counts that must balance, quarantined rows, ledger facts).
// It renders the engine's `run` object and nothing else.
//
// stripModel() turns `run` into the exact labels, counts and flags the strip shows, so
// the wording and the balance check are testable without a DOM; renderStrip() lays it out.

import { h } from './dom.js';
import { guardFormula, plural, DATE_ORDER_TEXT, DECIMAL_TEXT } from './helpers.js';

const STAGE_IDS = ['parse', 'dedupe', 'categorise', 'aggregate'];

// Plain-English reasons for the quarantine codes named in the contract. The engine's own
// `detail` (it names the offending value) wins when present; `opts.reasons` can replace these.
const REASON_TEXT = {
  bad_date: 'The date could not be read',
  impossible_date: 'The date is not a real calendar date',
  bad_amount: 'The amount is not a number',
  zero_amount: 'The amount is zero, so there is nothing to count',
  missing_description: 'The description is empty',
  column_count: 'The row has a different number of columns from the header',
  unterminated_quote: 'A quote was opened and never closed',
};

const DELIMITER_TEXT = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' };
const LAYOUT_TEXT = {
  'debit-credit': 'debit and credit columns',
  amount: 'one amount column',
  'amount-type': 'amount column signed by a type column',
};

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const defaultCount = n => Number(n).toLocaleString();
/** A reason code the table above does not know, made readable: 'odd_thing' → 'Odd thing'. */
const humanise = code => String(code ?? 'rejected').replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());

/** 0.4 ms · 7.3 ms · 41 ms · 1.24 s */
export function fmtMs(ms) {
  const v = num(ms);
  if (v >= 1000) return `${(v / 1000).toFixed(2)} s`;
  if (v >= 10) return `${Math.round(v)} ms`;
  if (v > 0 && v < 0.05) return '<0.1 ms';
  return `${v.toFixed(1)} ms`;
}

export function fmtBytes(bytes) {
  const v = num(bytes);
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * { delimiter, dateOrder, decimal, layout } →
 * "semicolon · day/month/year · decimal comma · debit and credit columns".
 * A value this table does not know is printed as it came, never dropped.
 */
export function describeFormat(format) {
  if (!format) return '';
  const delimiter = DELIMITER_TEXT[format.delimiter] ?? (format.delimiter ? `"${format.delimiter}"` : '');
  const order = String(format.dateOrder ?? '').toLowerCase().replace(/[^dmy]/g, '');
  const date = DATE_ORDER_TEXT[order] ?? (format.dateOrder ? String(format.dateOrder) : '');
  const decimal = DECIMAL_TEXT[format.decimal] ?? '';
  const layout = LAYOUT_TEXT[format.layout] ?? '';
  return [delimiter, date, decimal, layout].filter(Boolean).join(' · ');
}

/** The reconciliation identity, as numbers and as the sentence printed on the receipt. */
function balanceOf(c, fmtCount) {
  const accounted = c.loaded + c.duplicates + c.quarantined;
  const sides = `${fmtCount(c.loaded)} loaded + ${fmtCount(c.duplicates)} duplicates`
    + ` + ${fmtCount(c.quarantined)} quarantined`;
  return {
    ok: c.rowsRead === accounted,
    diff: c.rowsRead - accounted,         // > 0: rows read but not accounted for
    text: `${fmtCount(c.rowsRead)} rows read = ${sides}`,
  };
}

/**
 * What the engine assumed or borrowed while reading a file (format.notes), plus any
 * receipt-level warnings, as display strings. Empty for a file that decided everything itself.
 */
function fileNotes(file) {
  const list = v => (Array.isArray(v) ? v : []);
  return [...list(file?.format?.notes), ...list(file?.warnings)]
    .filter(text => typeof text === 'string' && text.trim() !== '');
}

const counts = o => ({
  rowsRead: num(o?.rowsRead),
  loaded: num(o?.loaded),
  duplicates: num(o?.duplicates),
  quarantined: num(o?.quarantined),
});

/**
 * Each stage's share of the measured time, in percent with one decimal. Largest-remainder
 * rounding, so the printed shares add up to exactly 100. [] when nothing was timed.
 */
function ribbonOf(stages) {
  const stageMs = stages.reduce((sum, s) => sum + s.ms, 0);
  if (!(stageMs > 0)) return [];
  const raw = stages.map(s => (s.ms / stageMs) * 1000);    // in tenths of a percent
  const tenths = raw.map(Math.floor);
  let left = 1000 - tenths.reduce((a, b) => a + b, 0);
  const byRemainder = raw.map((v, i) => [v - tenths[i], i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of byRemainder) {
    if (left-- <= 0) break;
    tenths[i]++;
  }
  return stages.map((s, i) => ({ id: s.id, ms: s.ms, msText: fmtMs(s.ms), pct: tenths[i] / 10 }));
}

/**
 * The heading over the quarantined rows. The receipts count a bad row once per import, the
 * list under the heading holds each distinct row once; after a file is imported again the
 * two differ, and the heading gives both numbers so neither looks wrong.
 */
function quarantineHeading(listed, counted, fmtCount) {
  if (counted > listed) {
    return `${fmtCount(listed)} distinct quarantined ${plural(listed, 'row')}`
      + ` (${fmtCount(counted)} counted across re-imports)`;
  }
  return `${fmtCount(listed)} quarantined ${plural(listed, 'row')}`;
}

/**
 * run → everything the strip prints.
 * Counts are the standing totals of the ledger (run.totals / run.ledger), so the strip
 * always agrees with the receipt under it; the stages contribute their timings, the number
 * of distinct descriptions categorised and the number of footers built.
 */
export function stripModel(run, { fmtCount = defaultCount, mode, reasons = {} } = {}) {
  const totals = counts(run?.totals);
  const ledger = run?.ledger ?? {};
  const stageOf = Object.fromEntries((run?.stages ?? []).map(s => [s.id, s]));
  const files = (run?.files ?? []).map(f => {
    const c = counts(f);
    return {
      name: String(f.name ?? ''), ...c,
      size: f.size == null ? '' : fmtBytes(f.size),
      format: describeFormat(f.format),
      notes: fileNotes(f),
      error: f.error ? String(f.error) : '',
      balanced: balanceOf(c, fmtCount).ok,
    };
  });
  const loadedFiles = files.filter(f => !f.error).length;
  const noted = files.filter(f => f.notes.length).length;
  const months = Array.isArray(ledger.months) ? ledger.months.length : num(ledger.months);
  const descriptions = num(ledger.distinctDescriptions ?? stageOf.categorise?.distinct);
  const footers = num(stageOf.aggregate?.rowsOut ?? months);
  const rows = num(ledger.rows ?? totals.loaded);

  // Only when a file's format had to be assumed or borrowed: the receipt says which and why.
  const formatNotes = noted ? [{ text: `${fmtCount(noted)} format ${plural(noted, 'note')}`, warn: true }] : [];
  const stages = [
    {
      id: 'parse', count: totals.rowsRead, unit: 'rows read',
      notes: [
        { text: `${fmtCount(files.length)} ${plural(files.length, 'file')}` },
        { text: `${fmtCount(totals.quarantined)} quarantined`, warn: totals.quarantined > 0 },
        ...formatNotes,
      ],
    },
    {
      id: 'dedupe', count: totals.loaded, unit: 'loaded',
      notes: [{
        text: `${fmtCount(totals.duplicates)} ${plural(totals.duplicates, 'duplicate')}`,
        warn: totals.duplicates > 0,
      }],
    },
    {
      id: 'categorise', count: rows, unit: 'rows',
      notes: [{ text: `${fmtCount(descriptions)} distinct ${plural(descriptions, 'description')}` }],
    },
    {
      id: 'aggregate', count: footers, unit: plural(footers, 'monthly footer'),
      notes: [{ text: plural(footers, 'monthly footer') }],
    },
  ].map(s => ({
    ...s, label: s.id, countText: fmtCount(s.count), ms: num(stageOf[s.id]?.ms), ran: s.id in stageOf,
  }));

  const ribbon = ribbonOf(stages);
  const stageMs = stages.reduce((sum, s) => sum + s.ms, 0);
  const totalMs = num(run?.totalMs ?? stageMs);
  const q = run?.quarantine ?? {};
  const sample = (q.sample ?? []).map(r => ({
    where: `${r.fileName ?? files[r.file]?.name ?? 'file'}:${r.line}`,
    raw: String(r.raw ?? ''),
    code: r.reason,
    reason: r.detail || reasons[r.reason] || REASON_TEXT[r.reason] || humanise(r.reason),
  }));
  const qTotal = num(q.total ?? totals.quarantined);
  const balance = balanceOf(totals, fmtCount);
  const engine = { worker: 'in a worker', 'in-process': 'in-process' }[mode] ?? '';
  const place = ['on this device', engine].filter(Boolean);
  const reasonChips = Object.entries(q.byReason ?? {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([code, n]) => ({ code, count: n, label: humanise(code).toLowerCase() }));

  return {
    stages,
    totals,
    balance,
    files,
    fileCount: files.length,
    loadedFiles,
    flags: {
      quarantined: totals.quarantined > 0,
      duplicates: totals.duplicates > 0,
      unbalanced: !balance.ok,
      fileErrors: files.some(f => f.error),
    },
    totalMs,
    msText: fmtMs(totalMs),
    mode: mode ?? '',
    where: place.join(' · '),
    ribbon,
    checksum: ledger.checksum ? String(ledger.checksum) : '',
    facts: [
      { label: 'Rows', value: fmtCount(rows) },
      { label: 'Months', value: fmtCount(months) },
      ...(ledger.from && ledger.to ? [{ label: 'Covers', value: `${ledger.from} → ${ledger.to}` }] : []),
      { label: 'Distinct descriptions', value: fmtCount(descriptions) },
      { label: 'Distinct merchants', value: fmtCount(num(ledger.distinctMerchants)) },
      { label: 'Column bytes', value: fmtBytes(ledger.columnBytes) },
    ],
    quarantine: {
      total: qTotal,                   // distinct rows: what the list under the heading holds
      counted: totals.quarantined,     // once per import: what the identity line adds up
      heading: quarantineHeading(qTotal, totals.quarantined, fmtCount),
      shown: sample.length,
      reasons: reasonChips,
      rows: sample,
    },
    summary: `Import pipeline: ${balance.text}. ${fmtMs(totalMs)}, ${place.join(', ')}.`
      + (balance.ok ? '' : ' The counts do not balance.'),
  };
}

/**
 * Quarantined rows as CSV text (file, line, reason, detail, raw row), for the download button.
 * Every cell is text somebody else wrote, so one that a spreadsheet would run as a formula
 * (it starts with = + - or @) gets a leading apostrophe.
 */
export function quarantineCSV(sample) {
  const quoted = v => `"${guardFormula(v).replace(/"/g, '""')}"`;
  const lines = (sample ?? []).map(r => {
    const cells = [r.fileName ?? r.file, r.line, r.reason, r.detail, r.raw];
    return cells.map(quoted).join(',');
  });
  return ['file,line,reason,detail,raw', ...lines].join('\n');
}

// ---------- DOM ----------

// The receipt stays as the user left it, open or closed, when the strip is drawn again
// (a currency change, a category correction).
let keepOpen = false;

/** A button that does not submit anything. */
function button(className, text, onClick) {
  const node = h('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** Hand `text` to the browser as a file download. Built in the tab: nothing is requested. */
function download(fileName, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** "New file" starts over: the next ledger's receipt starts closed again. */
export function resetStrip() {
  keepOpen = false;
}

function noteSpan(n) {
  return h('span', n.warn ? 'run-warn' : '', n.text);
}

function identityLine(m, fmtCount) {
  const t = m.totals;
  const term = (key, label, warn) => {
    const b = h('b', '', fmtCount(t[key]));
    b.dataset.k = key;
    return h('span', `run-term${warn ? ' run-warn' : ''}`, b, ` ${label}`);
  };
  const op = sign => h('span', 'run-op', sign);
  let verdict;
  if (m.balance.ok) {
    verdict = h('span', 'run-verdict', '✓ every row accounted for');
  } else {
    const off = Math.abs(m.balance.diff);
    const how = m.balance.diff > 0 ? 'unaccounted for' : 'counted twice';
    verdict = h('span', 'run-verdict is-bad', `✗ does not balance: ${fmtCount(off)} ${plural(off, 'row')} ${how}`);
  }
  return h('p', `run-identity${m.balance.ok ? '' : ' is-unbalanced'}`,
    term('rowsRead', 'rows read'), op('='),
    term('loaded', 'loaded'), op('+'),
    term('duplicates', plural(t.duplicates, 'duplicate'), t.duplicates > 0), op('+'),
    term('quarantined', 'quarantined', t.quarantined > 0),
    verdict);
}

/** A count cell: zero is greyed, and a count that deserves a look (warn) is amber when not zero. */
function numCell(value, fmtCount, warn) {
  const tone = warn && value > 0 ? ' run-warn' : value === 0 ? ' run-zero' : '';
  return h('td', `run-num${tone}`, fmtCount(value));
}

/** A column heading; `short` replaces it on narrow screens (and is hidden from screen readers). */
function columnHead(long, short, cls) {
  const th = h('th', cls, h('span', 'run-long', long));
  th.scope = 'col';
  if (short) {
    const abbreviation = h('span', 'run-short', short);
    abbreviation.setAttribute('aria-hidden', 'true');
    th.append(abbreviation);
  }
  return th;
}

/** An assumed or borrowed format, in the warning colour. */
const fileNote = text => h('div', 'run-file-note run-warn', h('small', '', text));

/**
 * The rows of one file: its counts, then a full-width row that only narrow screens show.
 * There the format column is hidden and the name column is about 130px wide, so the format
 * and any format notes are printed under the file across the whole table instead of
 * wrapping to a word a line. The notes are therefore in the DOM twice (beside the name for
 * wide screens, in the row below for narrow ones) and the stylesheet shows one of the two.
 */
function fileRows(f, fmtCount) {
  const name = h('th', 'run-file', h('span', 'run-file-name', f.name));
  name.scope = 'row';
  if (f.error) {
    const msg = h('td', 'run-file-error', `Not loaded: ${f.error}`);
    msg.colSpan = 5;
    return [h('tr', 'is-error', name, msg)];
  }
  name.append(...f.notes.map(fileNote));
  const under = h('td', 'run-fmt-under', f.format, ...f.notes.map(fileNote));
  under.colSpan = 6;
  const main = h('tr', `has-under${f.balanced ? '' : ' is-unbalanced'}`, name,
    numCell(f.rowsRead, fmtCount), numCell(f.loaded, fmtCount),
    numCell(f.duplicates, fmtCount, true), numCell(f.quarantined, fmtCount, true),
    h('td', 'run-fmt', f.format));
  return [main, h('tr', 'run-under', under)];
}

function filesTable(m, fmtCount) {
  const table = h('table', 'run-files');
  table.append(h('thead', '', h('tr', '',
    columnHead('File'), columnHead('Rows read', 'Read', 'run-num'), columnHead('Loaded', '', 'run-num'),
    columnHead('Duplicates', 'Dupes', 'run-num'), columnHead('Quarantined', 'Quar.', 'run-num'),
    columnHead('Detected format', '', 'run-fmt'))));
  const body = h('tbody');
  for (const f of m.files) body.append(...fileRows(f, fmtCount));
  table.append(body);
  if (m.files.length > 1) {
    const t = m.totals;
    const label = h('th', 'run-file', 'Total');
    label.scope = 'row';
    table.append(h('tfoot', '', h('tr', '', label,
      numCell(t.rowsRead, fmtCount), numCell(t.loaded, fmtCount),
      numCell(t.duplicates, fmtCount, true), numCell(t.quarantined, fmtCount, true),
      h('td', 'run-fmt'))));
  }
  return h('div', 'run-scroll', table);
}

/**
 * The quarantined rows as a table. The roles are explicit because the stylesheet stacks the
 * cells on narrow screens, which strips the implicit table semantics in some browsers.
 */
function quarantineTable(rows) {
  const line = (tag, role, cells) => {
    const tr = h('tr');
    tr.setAttribute('role', 'row');
    for (const [cls, text] of cells) {
      const c = h(tag, cls, text);
      c.setAttribute('role', role);
      tr.append(c);
    }
    return tr;
  };
  const headings = [['', 'File : line'], ['', 'Row as read'], ['', 'Why it was set aside']];
  const head = h('thead', '', line('th', 'columnheader', headings));
  head.setAttribute('role', 'rowgroup');
  const body = h('tbody');
  body.setAttribute('role', 'rowgroup');
  for (const r of rows) {
    const cells = [['run-q-where', r.where], ['run-q-raw', r.raw || '(empty line)'], ['run-q-why', r.reason]];
    body.append(line('td', 'cell', cells));
  }
  const table = h('table', 'run-qtable', head, body);
  table.setAttribute('role', 'table');
  return h('div', 'run-scroll run-qscroll', table);
}

function quarantineBlock(m, run, fmtCount, onShowQuarantine) {
  const q = m.quarantine;
  const box = h('section', 'run-quarantine');
  if (!q.total) {
    box.append(h('p', 'run-none', '0 rows quarantined. Every row that was read could be parsed.'));
    return box;
  }
  box.append(h('h3', 'run-h',
    h('span', 'run-warn', q.heading),
    h('span', 'run-h-sub', ' kept out of every total, with the reason')));
  if (q.reasons.length) {
    const chip = r => h('span', 'run-reason', `${r.label} `, h('b', '', fmtCount(r.count)));
    box.append(h('p', 'run-reasons', ...q.reasons.map(chip)));
  }
  if (q.rows.length) box.append(quarantineTable(q.rows));

  const partial = q.shown < q.total;
  const actions = h('p', 'run-actions');
  if (partial) {
    actions.append(h('span', 'run-h-sub', `Showing the first ${fmtCount(q.shown)} of ${fmtCount(q.total)}.`));
  }
  if (partial && typeof onShowQuarantine === 'function') {
    actions.append(button('btn ghost run-btn', `Show all ${fmtCount(q.total)}`, () => onShowQuarantine()));
  }
  if (q.rows.length) {
    const label = partial ? `Download these ${fmtCount(q.shown)} rows (CSV)` : 'Download rejected rows (CSV)';
    const save = () => download('spendscape-quarantined-rows.csv', quarantineCSV(run.quarantine.sample));
    actions.append(button('btn ghost run-btn', label, save));
  }
  if (actions.childNodes.length) box.append(actions);
  return box;
}

function ledgerBlock(m) {
  const box = h('section', 'run-ledger');
  const dl = h('dl', 'run-facts');
  const fact = (label, value, cls) => {
    dl.append(h('div', `run-fact${cls ? ` ${cls}` : ''}`, h('dt', '', label), h('dd', '', value)));
  };
  fact('Ledger checksum', m.checksum || 'empty ledger', 'run-fact-sum');
  for (const f of m.facts) fact(f.label, f.value);
  box.append(dl);
  if (m.ribbon.length) {
    const ribbon = h('div', 'run-ribbon');
    ribbon.setAttribute('aria-hidden', 'true');           // the legend under it says the same in text
    m.ribbon.forEach((seg, i) => {
      const part = h('i', `run-seg run-seg-${i}`);
      part.style.flexGrow = String(seg.pct);
      part.dataset.tip = `${seg.id}: ${seg.msText} (${seg.pct}%)`;
      ribbon.append(part);
    });
    const key = (seg, i) => h('span', 'run-key', h('i', `run-seg run-seg-${i}`), `${seg.id} ${seg.msText}`);
    const legend = h('p', 'run-legend', h('span', 'run-legend-title', 'Where the time went'), ...m.ribbon.map(key));
    box.append(ribbon, legend);
  }
  return box;
}

/**
 * renderStrip(run, { fmtCount, mode, onShowQuarantine, reasons }) → <section class="run">
 *   fmtCount          integer → display string (default: toLocaleString)
 *   mode              'worker' | 'in-process', printed after "on this device"
 *   onShowQuarantine  called when the user asks for the quarantined rows beyond the sample
 *   reasons           optional { code: sentence } to word the quarantine reasons
 */
export function renderStrip(run, { fmtCount = defaultCount, mode, onShowQuarantine, reasons } = {}) {
  const m = stripModel(run, { fmtCount, mode, reasons });
  const root = h('section', 'run');
  root.setAttribute('aria-label', 'Import pipeline');

  // <summary> may only hold phrasing content, so the stages are spans, not a list.
  const stages = h('span', 'run-stages');
  for (const s of m.stages) {
    const count = h('b', 'run-count', s.countText);
    const notes = h('span', 'run-note');
    s.notes.forEach((note, i) => {
      if (i) notes.append(' · ');
      notes.append(noteSpan(note));
    });
    const stage = h('span', 'run-stage', h('span', 'run-name', s.label), count, notes);
    stage.dataset.stage = s.id;
    stages.append(stage);
  }
  // Narrow screens swap the stages for one sentence with the same counts.
  const t = m.totals;
  const duplicates = `${fmtCount(t.duplicates)} ${plural(t.duplicates, 'duplicate')}`;
  const compact = h('span', 'run-compact',
    h('b', '', fmtCount(t.loaded)), ` rows from ${fmtCount(m.fileCount)} ${plural(m.fileCount, 'file')} · `,
    h('span', t.duplicates > 0 ? 'run-warn' : '', duplicates), ' · ',
    h('span', t.quarantined > 0 ? 'run-warn' : '', `${fmtCount(t.quarantined)} quarantined`));
  const tail = h('span', 'run-tail', h('b', 'run-ms', m.msText), h('span', 'run-where', m.where));
  const chevron = h('span', 'run-chevron');
  chevron.setAttribute('aria-hidden', 'true');
  const summary = h('summary', 'run-summary', stages, compact, tail, chevron);
  summary.setAttribute('aria-label', `${m.summary} Import receipt`);
  if (m.flags.unbalanced) summary.append(h('span', 'run-alarm', 'counts do not balance'));

  const receipt = h('div', 'run-receipt',
    identityLine(m, fmtCount),
    filesTable(m, fmtCount),
    quarantineBlock(m, run, fmtCount, onShowQuarantine),
    ledgerBlock(m));

  const details = h('details', 'run-details', summary, receipt);
  details.open = keepOpen || m.flags.unbalanced;      // a receipt that does not balance is not hidden
  details.addEventListener('toggle', () => { keepOpen = details.open; });
  root.append(details);
  return root;
}
