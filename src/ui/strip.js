// The run strip: one line that says what the pipeline did to the files, and expands into
// the import receipt (per-file counts that must balance, quarantined rows, ledger facts).
// It renders the engine's `run` object and nothing else.
//
// stripModel() turns `run` into the exact labels, counts and flags the strip shows, so
// the wording and the balance check are testable without a DOM; renderStrip() lays it out.

import { guardFormula } from './helpers.js';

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

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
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

/** { delimiter, dateOrder, decimal, layout } → "semicolon · day/month/year · decimal comma · debit and credit columns" */
export function describeFormat(format) {
  if (!format) return '';
  const delimiter = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' }[format.delimiter] ?? (format.delimiter ? `"${format.delimiter}"` : '');
  const order = String(format.dateOrder ?? '').toLowerCase().replace(/[^dmy]/g, '');
  const date = { ymd: 'year-month-day', dmy: 'day/month/year', mdy: 'month/day/year' }[order] ?? (format.dateOrder ? String(format.dateOrder) : '');
  const decimal = format.decimal === ',' ? 'decimal comma' : format.decimal === '.' ? 'decimal point' : '';
  const layout = { 'debit-credit': 'debit and credit columns', amount: 'one amount column', 'amount-type': 'amount column signed by a type column' }[format.layout] ?? '';
  return [delimiter, date, decimal, layout].filter(Boolean).join(' · ');
}

/** The reconciliation identity, as numbers and as the sentence printed on the receipt. */
function balanceOf(c, fmtCount) {
  const accounted = c.loaded + c.duplicates + c.quarantined;
  return {
    ok: c.rowsRead === accounted,
    diff: c.rowsRead - accounted,         // > 0: rows read but not accounted for
    text: `${fmtCount(c.rowsRead)} rows read = ${fmtCount(c.loaded)} loaded + ${fmtCount(c.duplicates)} duplicates + ${fmtCount(c.quarantined)} quarantined`,
  };
}

/** What the engine assumed or borrowed while reading a file (format.notes), plus any
 *  receipt-level warnings, as display strings. Empty for a file that decided everything itself. */
const fileNotes = f => [...(Array.isArray(f?.format?.notes) ? f.format.notes : []), ...(Array.isArray(f?.warnings) ? f.warnings : [])]
  .filter(t => typeof t === 'string' && t.trim() !== '');

const counts = o => ({ rowsRead: num(o?.rowsRead), loaded: num(o?.loaded), duplicates: num(o?.duplicates), quarantined: num(o?.quarantined) });

/**
 * run → everything the strip prints.
 * Counts are the standing totals of the ledger (run.totals / run.ledger), so the strip
 * always agrees with the receipt under it; the stages contribute their timings, the number
 * of distinct descriptions categorised and the number of footers built.
 */
export function stripModel(run, { fmtCount = n => Number(n).toLocaleString(), mode, reasons = {} } = {}) {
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

  const stages = [
    { id: 'parse', count: totals.rowsRead, unit: 'rows read',
      notes: [{ text: `${fmtCount(files.length)} ${plural(files.length, 'file')}` }, { text: `${fmtCount(totals.quarantined)} quarantined`, warn: totals.quarantined > 0 },
        // only when a file's format had to be assumed or borrowed: the receipt says which and why
        ...(noted ? [{ text: `${fmtCount(noted)} format ${plural(noted, 'note')}`, warn: true }] : [])] },
    { id: 'dedupe', count: totals.loaded, unit: 'loaded',
      notes: [{ text: `${fmtCount(totals.duplicates)} ${plural(totals.duplicates, 'duplicate')}`, warn: totals.duplicates > 0 }] },
    { id: 'categorise', count: rows, unit: 'rows',
      notes: [{ text: `${fmtCount(descriptions)} distinct ${plural(descriptions, 'description')}` }] },
    { id: 'aggregate', count: footers, unit: plural(footers, 'monthly footer'),
      notes: [{ text: plural(footers, 'monthly footer') }] },
  ].map(s => ({ ...s, label: s.id, countText: fmtCount(s.count), ms: num(stageOf[s.id]?.ms), ran: s.id in stageOf }));

  // Ribbon: each stage's share of the measured stage time. Largest-remainder rounding to
  // one decimal so the printed shares add up to exactly 100.
  const stageMs = stages.reduce((a, s) => a + s.ms, 0);
  let ribbon = [];
  if (stageMs > 0) {
    const raw = stages.map(s => (s.ms / stageMs) * 1000);
    const floor = raw.map(Math.floor);
    let left = 1000 - floor.reduce((a, b) => a + b, 0);
    const order = raw.map((v, i) => [v - floor[i], i]).sort((a, b) => b[0] - a[0]);
    for (const [, i] of order) { if (left-- <= 0) break; floor[i]++; }
    ribbon = stages.map((s, i) => ({ id: s.id, ms: s.ms, msText: fmtMs(s.ms), pct: floor[i] / 10 }));
  }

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
  const engine = mode === 'worker' ? 'in a worker' : mode === 'in-process' ? 'in-process' : '';

  return {
    stages,
    totals,
    balance,
    files,
    fileCount: files.length,
    loadedFiles,
    flags: { quarantined: totals.quarantined > 0, duplicates: totals.duplicates > 0, unbalanced: !balance.ok, fileErrors: files.some(f => f.error) },
    totalMs,
    msText: fmtMs(totalMs),
    mode: mode ?? '',
    where: ['on this device', engine].filter(Boolean).join(' · '),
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
      total: qTotal,
      shown: sample.length,
      reasons: Object.entries(q.byReason ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
        .map(([code, n]) => ({ code, count: n, label: humanise(code).toLowerCase() })),
      rows: sample,
    },
    summary: `Import pipeline: ${balance.text}. ${fmtMs(totalMs)}, ${['on this device', engine].filter(Boolean).join(', ')}.`
      + (balance.ok ? '' : ' The counts do not balance.'),
  };
}

/**
 * Quarantined rows as CSV text (file, line, reason, detail, raw row), for the download button.
 * Every cell is text somebody else wrote, so one that a spreadsheet would run as a formula
 * (it starts with = + - or @) gets a leading apostrophe.
 */
export function quarantineCSV(sample) {
  const esc = v => `"${guardFormula(v).replace(/"/g, '""')}"`;
  const lines = (sample ?? []).map(r => [r.fileName ?? r.file, r.line, r.reason, r.detail, r.raw].map(esc).join(','));
  return ['file,line,reason,detail,raw', ...lines].join('\n');
}

// ---------- DOM ----------

function h(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}

// Re-rendering (currency change, category override) should not slam the receipt shut.
let keepOpen = false;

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
  const verdict = m.balance.ok
    ? h('span', 'run-verdict', '✓ every row accounted for')
    : h('span', 'run-verdict is-bad', `✗ does not balance: ${fmtCount(Math.abs(m.balance.diff))} ${plural(Math.abs(m.balance.diff), 'row')} ${m.balance.diff > 0 ? 'unaccounted for' : 'counted twice'}`);
  const p = h('p', `run-identity${m.balance.ok ? '' : ' is-unbalanced'}`,
    term('rowsRead', 'rows read'), h('span', 'run-op', '='),
    term('loaded', 'loaded'), h('span', 'run-op', '+'),
    term('duplicates', plural(t.duplicates, 'duplicate'), t.duplicates > 0), h('span', 'run-op', '+'),
    term('quarantined', 'quarantined', t.quarantined > 0),
    verdict);
  return p;
}

function filesTable(m, fmtCount) {
  const table = h('table', 'run-files');
  const th = (long, short, cls) => {
    const cell = h('th', cls, h('span', 'run-long', long));
    cell.scope = 'col';
    if (short) { const s = h('span', 'run-short', short); s.setAttribute('aria-hidden', 'true'); cell.append(s); }
    return cell;
  };
  const numCell = (v, warn) => h('td', `run-num${warn && v > 0 ? ' run-warn' : v === 0 ? ' run-zero' : ''}`, fmtCount(v));
  table.append(h('thead', '', h('tr', '',
    th('File'), th('Rows read', 'Read', 'run-num'), th('Loaded', '', 'run-num'),
    th('Duplicates', 'Dupes', 'run-num'), th('Quarantined', 'Quar.', 'run-num'), th('Detected format', '', 'run-fmt'))));
  const body = h('tbody');
  for (const f of m.files) {
    const name = h('th', 'run-file', h('span', 'run-file-name', f.name));
    name.scope = 'row';
    if (f.error) {
      const msg = h('td', 'run-file-error', `Not loaded: ${f.error}`);
      msg.colSpan = 5;
      body.append(h('tr', 'is-error', name, msg));
      continue;
    }
    // An assumed or borrowed format is said on the file's own line, in the warning colour.
    for (const note of f.notes) name.append(h('div', 'run-file-note run-warn', h('small', '', note)));
    // Narrow screens hide the format column and show this full-width row under the file instead
    // (inside the narrow name column the format wrapped to one word per line).
    const under = h('td', 'run-fmt-under', f.format);
    under.colSpan = 6;
    body.append(h('tr', `has-under${f.balanced ? '' : ' is-unbalanced'}`, name,
      numCell(f.rowsRead), numCell(f.loaded), numCell(f.duplicates, true), numCell(f.quarantined, true),
      h('td', 'run-fmt', f.format)), h('tr', 'run-under', under));
  }
  table.append(body);
  if (m.files.length > 1) {
    const t = m.totals;
    const label = h('th', 'run-file', 'Total');
    label.scope = 'row';
    table.append(h('tfoot', '', h('tr', '', label,
      numCell(t.rowsRead), numCell(t.loaded), numCell(t.duplicates, true), numCell(t.quarantined, true), h('td', 'run-fmt'))));
  }
  return h('div', 'run-scroll', table);
}

function quarantineBlock(m, run, fmtCount, onShowQuarantine) {
  const q = m.quarantine;
  const box = h('section', 'run-quarantine');
  if (!q.total) {
    box.append(h('p', 'run-none', '0 rows quarantined. Every row that was read could be parsed.'));
    return box;
  }
  box.append(h('h3', 'run-h',
    h('span', 'run-warn', `${fmtCount(q.total)} quarantined ${plural(q.total, 'row')}`),
    h('span', 'run-h-sub', ' kept out of every total, with the reason')));
  if (q.reasons.length) {
    box.append(h('p', 'run-reasons', ...q.reasons.map(r => h('span', 'run-reason', `${r.label} `, h('b', '', fmtCount(r.count))))));
  }
  if (q.rows.length) {
    // Explicit roles: the stylesheet stacks the cells on narrow screens, which would
    // otherwise strip the table semantics in some browsers.
    const table = h('table', 'run-qtable');
    table.setAttribute('role', 'table');
    const row = (tag, cells, role) => {
      const tr = h('tr');
      tr.setAttribute('role', 'row');
      for (const [cls, text] of cells) { const c = h(tag, cls, text); c.setAttribute('role', role); tr.append(c); }
      return tr;
    };
    const head = h('thead', '', row('th', [['', 'File : line'], ['', 'Row as read'], ['', 'Why it was set aside']], 'columnheader'));
    head.setAttribute('role', 'rowgroup');
    const body = h('tbody');
    body.setAttribute('role', 'rowgroup');
    for (const r of q.rows) body.append(row('td', [['run-q-where', r.where], ['run-q-raw', r.raw || '(empty line)'], ['run-q-why', r.reason]], 'cell'));
    table.append(head, body);
    box.append(h('div', 'run-scroll run-qscroll', table));
  }
  const actions = h('p', 'run-actions');
  if (q.shown < q.total) actions.append(h('span', 'run-h-sub', `Showing the first ${fmtCount(q.shown)} of ${fmtCount(q.total)}.`));
  if (q.shown < q.total && typeof onShowQuarantine === 'function') {
    const all = h('button', 'btn ghost run-btn', `Show all ${fmtCount(q.total)}`);
    all.type = 'button';
    all.addEventListener('click', () => onShowQuarantine());
    actions.append(all);
  }
  if (q.rows.length) {
    const dl = h('button', 'btn ghost run-btn', q.shown < q.total ? `Download these ${fmtCount(q.shown)} rows (CSV)` : 'Download rejected rows (CSV)');
    dl.type = 'button';
    dl.addEventListener('click', () => {
      // Built in the tab from data already in memory: nothing is requested from anywhere.
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([quarantineCSV(run.quarantine.sample)], { type: 'text/csv' }));
      a.download = 'spendscape-quarantined-rows.csv';
      a.click();
      URL.revokeObjectURL(a.href);
    });
    actions.append(dl);
  }
  if (actions.childNodes.length) box.append(actions);
  return box;
}

function ledgerBlock(m) {
  const box = h('section', 'run-ledger');
  const dl = h('dl', 'run-facts');
  const fact = (label, value, cls) => dl.append(h('div', `run-fact${cls ? ` ${cls}` : ''}`, h('dt', '', label), h('dd', '', value)));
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
    const legend = h('p', 'run-legend', h('span', 'run-legend-title', 'Where the time went'),
      ...m.ribbon.map((seg, i) => h('span', 'run-key', h('i', `run-seg run-seg-${i}`), `${seg.id} ${seg.msText}`)));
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
export function renderStrip(run, { fmtCount = n => Number(n).toLocaleString(), mode, onShowQuarantine, reasons } = {}) {
  const m = stripModel(run, { fmtCount, mode, reasons });
  const root = h('section', 'run');
  root.setAttribute('aria-label', 'Import pipeline');

  // <summary> may only hold phrasing content, so the stages are spans, not a list.
  const stages = h('span', 'run-stages');
  for (const s of m.stages) {
    const count = h('b', 'run-count', s.countText);
    const notes = h('span', 'run-note');
    s.notes.forEach((n, i) => { if (i) notes.append(' · '); notes.append(noteSpan(n)); });
    const stage = h('span', 'run-stage', h('span', 'run-name', s.label), count, notes);
    stage.dataset.stage = s.id;
    stages.append(stage);
  }
  // Narrow screens swap the stages for one sentence with the same counts.
  const t = m.totals;
  const compact = h('span', 'run-compact',
    h('b', '', fmtCount(t.loaded)), ` rows from ${fmtCount(m.fileCount)} ${plural(m.fileCount, 'file')} · `,
    h('span', t.duplicates > 0 ? 'run-warn' : '', `${fmtCount(t.duplicates)} ${plural(t.duplicates, 'duplicate')}`), ' · ',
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
