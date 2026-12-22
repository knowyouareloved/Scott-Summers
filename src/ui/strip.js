// The run strip: one line that says what the pipeline did to the files, and expands into
// the import receipt (per-file counts that must balance, quarantined rows, ledger facts).
// It renders the engine's `run` object and nothing else.
//
// stripModel() turns `run` into the exact labels, counts and flags the strip shows, so
// the wording and the balance check are testable without a DOM; renderStrip() lays it out.

import { h, download, unseen } from './dom.js';
import { guardFormula, plural, DATE_ORDER_TEXT, DECIMAL_TEXT } from './helpers.js';
// The sentences for the quarantine reason codes are the engine's own, so the receipt cannot
// drift from what the parser means by a code.
import { REASONS } from '../engine/ingest.js';

const DELIMITER_TEXT = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' };
const LAYOUT_TEXT = {
  'debit-credit': 'debit and credit columns',
  amount: 'one amount column',
  'amount-type': 'amount column signed by a type column',
};
const ENGINE_PLACE = { worker: 'in a worker', 'in-process': 'in-process' };

const defaultCount = n => Number(n).toLocaleString();

/** 0.4 ms · 7.3 ms · 41 ms · 1.24 s */
export function fmtMs(ms) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  if (ms >= 10) return `${Math.round(ms)} ms`;
  if (ms > 0 && ms < 0.05) return '<0.1 ms';
  return `${ms.toFixed(1)} ms`;
}

export function fmtBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * { delimiter, dateOrder, decimal, layout } →
 * "semicolon · day/month/year · decimal comma · debit and credit columns".
 * A failed file has no format (null) and gets ''.
 */
export function describeFormat(format) {
  if (!format) return '';
  return [
    DELIMITER_TEXT[format.delimiter], DATE_ORDER_TEXT[format.dateOrder],
    DECIMAL_TEXT[format.decimal], LAYOUT_TEXT[format.layout],
  ].join(' · ');
}

/**
 * The reconciliation identity, as numbers and as the sentence printed on the receipt.
 * The engine computes rows read as loaded + duplicates + quarantined, so `ok` cannot be false
 * for a run it produced. The check stays as an assertion on screen: if a later change breaks
 * the identity, the receipt says so in red instead of printing a line that does not add up.
 */
function balanceOf(counts, fmtCount) {
  const accounted = counts.loaded + counts.duplicates + counts.quarantined;
  const sides = `${fmtCount(counts.loaded)} loaded + ${fmtCount(counts.duplicates)} duplicates`
    + ` + ${fmtCount(counts.quarantined)} quarantined`;
  return {
    ok: counts.rowsRead === accounted,
    diff: counts.rowsRead - accounted,         // > 0: rows read but not accounted for
    text: `${fmtCount(counts.rowsRead)} rows read = ${sides}`,
  };
}

/**
 * Each stage's share of the measured time, in percent with one decimal. Largest-remainder
 * rounding, so the printed shares add up to exactly 100. [] when nothing was timed.
 */
export function timeShares(stages) {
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

/** One receipt: its counts, whether they balance, and what the engine assumed or borrowed (format.notes). */
function fileModel(file, fmtCount) {
  const { name, rowsRead, loaded, duplicates, quarantined } = file;
  return {
    name, rowsRead, loaded, duplicates, quarantined,
    format: describeFormat(file.format),
    notes: file.format?.notes ?? [],
    error: file.error ?? '',
    balanced: balanceOf(file, fmtCount).ok,
  };
}

/**
 * The four stages of the strip. Counts are the standing totals of the ledger (run.totals,
 * run.ledger), so the strip always agrees with the receipt under it, also after a call that
 * skipped parse and merge (a category correction).
 */
function stageModel(run, files, fmtCount) {
  const { totals, ledger } = run;
  const footers = ledger.months;
  const noted = files.filter(f => f.notes.length).length;
  // Only when a file's format had to be assumed or borrowed: the receipt says which and why.
  const formatNotes = noted ? [{ text: `${fmtCount(noted)} format ${plural(noted, 'note')}`, warn: true }] : [];
  const descriptions = ledger.distinctDescriptions;
  return [
    {
      id: 'parse', count: totals.rowsRead,
      notes: [
        { text: `${fmtCount(files.length)} ${plural(files.length, 'file')}` },
        { text: `${fmtCount(totals.quarantined)} quarantined`, warn: totals.quarantined > 0 },
        ...formatNotes,
      ],
    },
    {
      id: 'dedupe', count: totals.loaded,
      notes: [{
        text: `${fmtCount(totals.duplicates)} ${plural(totals.duplicates, 'duplicate')}`,
        warn: totals.duplicates > 0,
      }],
    },
    {
      id: 'categorise', count: ledger.rows,
      notes: [{ text: `${fmtCount(descriptions)} distinct ${plural(descriptions, 'description')}` }],
    },
    { id: 'aggregate', count: footers, notes: [{ text: plural(footers, 'monthly footer') }] },
  ].map(stage => ({ ...stage, countText: fmtCount(stage.count) }));
}

/**
 * The quarantined rows and their heading. The receipts count a bad row once per import, the
 * list holds each distinct row once; after a file is imported again the two differ, and the
 * heading gives both numbers so neither looks wrong.
 */
function quarantineModel(run, fmtCount) {
  const { total, byReason, sample } = run.quarantine;
  const counted = run.totals.quarantined;
  const rows = `${fmtCount(total)}${counted > total ? ' distinct' : ''} quarantined ${plural(total, 'row')}`;
  return {
    total,                             // distinct rows: what the list under the heading holds
    counted,                           // once per import: what the identity line adds up
    heading: counted > total ? `${rows} (${fmtCount(counted)} counted across re-imports)` : rows,
    shown: sample.length,
    reasons: Object.entries(byReason)
      .sort((a, b) => b[1] - a[1])
      .map(([code, count]) => ({ code, count, label: code.replaceAll('_', ' ') })),
    // The engine's detail names the offending value; without one, its sentence for the code is shown.
    rows: sample.map(row => ({
      where: `${row.fileName}:${row.line}`,
      raw: row.raw,
      code: row.reason,
      reason: row.detail || REASONS[row.reason],
    })),
  };
}

function ledgerFacts(ledger, fmtCount) {
  return [
    { label: 'Rows', value: fmtCount(ledger.rows) },
    { label: 'Months', value: fmtCount(ledger.months) },
    // An empty ledger covers no dates.
    ...(ledger.rows ? [{ label: 'Covers', value: `${ledger.from} → ${ledger.to}` }] : []),
    { label: 'Distinct descriptions', value: fmtCount(ledger.distinctDescriptions) },
    { label: 'Distinct merchants', value: fmtCount(ledger.distinctMerchants) },
    { label: 'Column bytes', value: fmtBytes(ledger.columnBytes) },
  ];
}

/**
 * run → everything the strip prints: the labels, counts and flags, so the wording and the
 * balance check are testable without a DOM. `mode` is 'worker' or 'in-process'.
 * @param {import('../engine/types.js').Run} run
 * @param {{ fmtCount?: (n: number) => string, mode?: string }} [options]
 */
export function stripModel(run, { fmtCount = defaultCount, mode } = {}) {
  const files = run.files.map(file => fileModel(file, fmtCount));
  const balance = balanceOf(run.totals, fmtCount);
  const place = ['on this device', ENGINE_PLACE[mode]].filter(Boolean);
  const msText = fmtMs(run.totalMs);
  return {
    stages: stageModel(run, files, fmtCount),
    totals: run.totals,
    balance,
    files,
    msText,
    where: place.join(' · '),
    ribbon: timeShares(run.stages),
    checksum: run.ledger.checksum,
    facts: ledgerFacts(run.ledger, fmtCount),
    quarantine: quarantineModel(run, fmtCount),
    summary: `Import pipeline: ${balance.text}. ${msText}, ${place.join(', ')}.`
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
  const lines = sample.map(r => [r.fileName, r.line, r.reason, r.detail, r.raw].map(quoted).join(','));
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
  const fileName = h('span', 'run-file-name', f.name);
  fileName.title = f.name;   // the stylesheet cuts a very long name after two lines
  const name = h('th', 'run-file', fileName);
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
  if (partial) actions.append(button('btn ghost run-btn', `Show all ${fmtCount(q.total)}`, onShowQuarantine));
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
 * renderStrip(run, { fmtCount, mode, onShowQuarantine }) → <section class="run">
 *   fmtCount          integer → display string (default: toLocaleString)
 *   mode              'worker' | 'in-process', printed after "on this device"
 *   onShowQuarantine  called when the user asks for the quarantined rows beyond the sample
 * @param {import('../engine/types.js').Run} run
 * @param {{ fmtCount?: (n: number) => string, mode?: string, onShowQuarantine?: () => void }} [options]
 */
export function renderStrip(run, { fmtCount = defaultCount, mode, onShowQuarantine } = {}) {
  const m = stripModel(run, { fmtCount, mode });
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
    const stage = h('span', 'run-stage', h('span', 'run-name', s.id), count, notes);
    stage.dataset.stage = s.id;
    stages.append(stage);
  }
  // Narrow screens swap the stages for one sentence with the same counts.
  const t = m.totals;
  const duplicates = `${fmtCount(t.duplicates)} ${plural(t.duplicates, 'duplicate')}`;
  const fileCount = m.files.length;
  const compact = h('span', 'run-compact',
    h('b', '', fmtCount(t.loaded)), ` rows from ${fmtCount(fileCount)} ${plural(fileCount, 'file')} · `,
    h('span', t.duplicates > 0 ? 'run-warn' : '', duplicates), ' · ',
    h('span', t.quarantined > 0 ? 'run-warn' : '', `${fmtCount(t.quarantined)} quarantined`));
  const tail = h('span', 'run-tail', h('b', 'run-ms', m.msText), h('span', 'run-where', m.where));
  const chevron = h('span', 'run-chevron');
  chevron.setAttribute('aria-hidden', 'true');
  // The summary's name is what it shows (the stages, or on a phone the one sentence), then
  // what it opens. The sentence with the balance is read before it, once, and is not a name.
  const summary = h('summary', 'run-summary', stages, compact, tail, chevron, unseen(' Import receipt'));
  if (!m.balance.ok) summary.append(h('span', 'run-alarm', 'counts do not balance'));

  const receipt = h('div', 'run-receipt',
    identityLine(m, fmtCount),
    filesTable(m, fmtCount),
    quarantineBlock(m, run, fmtCount, onShowQuarantine),
    ledgerBlock(m));

  const details = h('details', 'run-details', summary, receipt);
  details.open = keepOpen || !m.balance.ok;      // a receipt that does not balance is not hidden
  details.addEventListener('toggle', () => { keepOpen = details.open; });
  root.append(unseen(m.summary), details);
  return root;
}
