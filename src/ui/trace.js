// The trace sheet: click a number, see how it was computed and the rows behind it.
// One <dialog> is created on first use and reused; showModal() gives the focus trap and
// Esc for free. The rows arrive page by page through the fetchRows callback, so this
// module never holds more rows than it shows.

const PAGE = 50;
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
const cents = v => Math.round(Number(v) * 100);

/** `card-2026.csv:212`, the line a row was first read from. */
export const rowSource = row => (row?.file != null && row?.line != null ? `${row.file}:${row.line}` : '');

/**
 * The text lines under "Computed as", from one queryRows result.
 *   count    "5 rows"
 *   scanned  "scanned 94 of 1,198" (or "scanned 94 rows" when the table size is unknown)
 *   check    { kind: 'match' | 'mismatch' | 'note' | 'info', text }
 * A number is checked against the signed sum of every matching row, to the cent, ignoring
 * sign (spending is shown positive, its rows are negative). When the caller passes a
 * `note` the value is not a plain sum, and the note is shown instead of a tick.
 */
export function traceSummary(result, value, { fmtMoney = String, fmtCount = n => Number(n).toLocaleString(), note, totalRows } = {}) {
  const total = Number(result?.total) || 0;
  const sum = Number(result?.sum) || 0;
  const scanned = Number(result?.rowsScanned);
  const table = Number(totalRows ?? result?.tableRows);
  const count = `${fmtCount(total)} ${plural(total, 'row')}`;
  const scannedText = !Number.isFinite(scanned) ? ''
    : Number.isFinite(table) && table > 0 ? `scanned ${fmtCount(scanned)} of ${fmtCount(table)}`
      : `scanned ${fmtCount(scanned)} ${plural(scanned, 'row')}`;
  const sumText = fmtMoney(sum, { maximumFractionDigits: 2 });

  let check;
  if (!total && !note && typeof value === 'number' && cents(value) === 0) {
    // Nothing matched and the value is zero: there is no sum to tick off. The sheet's own
    // "No rows match" line says the rest.
    check = { kind: 'info', text: '' };
  } else if (note) {
    check = { kind: 'note', text: `${note} The ${plural(total, 'row')} below ${plural(total, 'sums', 'sum')} to ${sumText}.` };
  } else if (typeof value !== 'number' || !Number.isFinite(value)) {
    check = { kind: 'info', text: `The ${plural(total, 'row')} below ${plural(total, 'sums', 'sum')} to ${sumText}.` };
  } else if (Math.abs(cents(sum)) === Math.abs(cents(value))) {
    const flipped = cents(sum) !== cents(value) ? ' (money out, shown as a positive number)' : '';
    check = { kind: 'match', text: `✓ ${total === 1 ? 'This row is' : `These ${fmtCount(total)} rows sum to`} ${sumText}${flipped}, which reproduces the value above.` };
  } else {
    check = { kind: 'mismatch', text: `These ${fmtCount(total)} rows sum to ${sumText}, which does not reproduce ${fmtMoney(value, { maximumFractionDigits: 2 })}.` };
  }
  return { count, scanned: scannedText, line: [count, scannedText].filter(Boolean).join(' · '), sum, sumText, check };
}

/** "Show 50 more · 50 of 240 shown", or '' when everything is on screen. */
export function moreLabel(shown, total, page = PAGE, fmtCount = n => Number(n).toLocaleString()) {
  if (shown >= total) return '';
  return `Show ${fmtCount(Math.min(page, total - shown))} more · ${fmtCount(shown)} of ${fmtCount(total)} shown`;
}

// ---------- DOM ----------

function h(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}

let sheet = null;      // the one dialog and its parts
let token = 0;         // bumps on every open, so a slow page from an earlier trace is dropped
let trigger = null;    // element to hand focus back to

function build() {
  const dialog = h('dialog', 'trace-sheet');
  dialog.setAttribute('aria-labelledby', 'trace-title');
  const close = h('button', 'trace-close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close trace');
  const title = h('h2', 'trace-title');
  title.id = 'trace-title';
  const parts = {
    dialog, close, title,
    value: h('p', 'trace-value'),
    code: h('pre', 'trace-code'),
    scan: h('p', 'trace-scan'),
    check: h('p', 'trace-check'),
    status: h('p', 'trace-status'),
    rows: h('ol', 'trace-rows'),
    more: h('button', 'btn ghost trace-more'),
    retry: h('button', 'btn ghost trace-retry', 'Try again'),
  };
  parts.status.setAttribute('role', 'status');
  parts.more.type = 'button';
  parts.retry.type = 'button';
  parts.rows.setAttribute('aria-label', 'Rows behind this number');
  // The panel fills the dialog, so a click that lands on the dialog itself is on the backdrop.
  const panel = h('div', 'trace-panel',
    h('header', 'trace-head', h('span', 'trace-eyebrow', 'Trace'), close),
    title, parts.value,
    h('h3', 'trace-h', 'Computed as'), parts.code,
    parts.scan, parts.check,
    h('h3', 'trace-h', 'Rows'), parts.rows, parts.status,
    h('div', 'trace-foot', parts.more, parts.retry));
  dialog.append(panel);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    // The event arrives a few ms after close() returns. If the sheet was opened again in
    // that gap, this event belongs to the previous trace: leave the new one alone.
    if (dialog.open) return;
    token++;                                          // abandon anything still loading
    const back = trigger;
    trigger = null;
    if (back && back.isConnected && typeof back.focus === 'function') back.focus();
  });
  document.body.append(dialog);
  return parts;
}

function rowItem(row, fmtMoney) {
  const amount = h('span', `trace-amount${row.amount > 0 ? ' is-in' : ''}`, fmtMoney(row.amount, { maximumFractionDigits: 2 }));
  const meta = h('span', 'trace-meta', h('span', 'trace-date', row.date ?? ''), row.category ? ` · ${row.category}` : '');
  const src = h('span', 'trace-src', rowSource(row));
  return h('li', 'trace-row', h('span', 'trace-desc', row.description ?? ''), amount, meta, src);
}

/**
 * openTrace({ label, value, computedAs, query, note }, { fetchRows, fmtMoney, fmtCount, totalRows, pageSize })
 *   value       number (checked against the rows' sum, printed with fmtMoney) or a ready string
 *   note        optional sentence for values that are not a plain sum of the rows
 *   fetchRows   (query, { offset, limit }) → Promise<{ total, sum, rowsScanned, rows }>
 *   totalRows   optional size of the whole table, for "scanned X of T"
 */
export function openTrace(spec = {}, { fetchRows, fmtMoney = String, fmtCount = n => Number(n).toLocaleString(), totalRows, pageSize = PAGE } = {}) {
  sheet ??= build();
  const { dialog, title, value, code, scan, check, status, rows, more, retry } = sheet;
  const my = ++token;
  if (!dialog.open) trigger = document.activeElement;

  title.textContent = spec.label ?? '';
  // With cents, so the headline is the same figure the check under it reproduces.
  value.textContent = typeof spec.value === 'number' ? fmtMoney(spec.value, { maximumFractionDigits: 2 }) : String(spec.value ?? '');
  value.hidden = spec.value == null || spec.value === '';
  code.textContent = spec.computedAs ?? '';
  scan.textContent = '';
  check.textContent = '';
  check.className = 'trace-check';
  rows.replaceChildren();
  more.hidden = true;
  retry.hidden = true;
  let shown = 0;

  const load = () => {
    status.textContent = shown ? 'Loading more rows…' : 'Loading rows…';
    status.className = 'trace-status';
    status.hidden = false;
    more.disabled = true;
    retry.hidden = true;
    // Promise.resolve().then also turns a synchronous throw from fetchRows into a rejection.
    Promise.resolve().then(() => fetchRows(spec.query ?? {}, { offset: shown, limit: pageSize })).then(result => {
      if (my !== token) return;
      const s = traceSummary(result, spec.value, { fmtMoney, fmtCount, note: spec.note, totalRows });
      scan.textContent = s.line;
      check.textContent = s.check.text;
      check.className = `trace-check is-${s.check.kind}`;
      const page = result?.rows ?? [];
      rows.append(...page.map(r => rowItem(r, fmtMoney)));
      shown += page.length;
      const total = Number(result?.total) || 0;
      const label = page.length ? moreLabel(shown, total, pageSize, fmtCount) : '';
      more.textContent = label;
      more.hidden = !label;
      more.disabled = false;
      status.hidden = total > 0;
      status.textContent = total > 0 ? '' : 'No rows match. Nothing in the ledger is behind this number.';
      status.className = 'trace-status is-empty';
    }).catch(err => {
      if (my !== token) return;
      status.textContent = `Could not load the rows: ${err?.message ?? err}`;
      status.className = 'trace-status is-error';
      status.hidden = false;
      more.hidden = true;
      retry.hidden = false;
    });
  };
  more.onclick = load;
  retry.onclick = load;

  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  sheet.close.focus({ preventScroll: true });
  load();
}

/** Close the sheet if it is open (focus goes back to whatever opened it). */
export function closeTrace() {
  if (sheet?.dialog.open) sheet.dialog.close();
}
