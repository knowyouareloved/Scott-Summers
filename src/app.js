// The page. It owns the DOM and nothing else: every number it shows comes from the engine
// (src/engine/, reached through src/client.js, normally in a worker), and every number that
// is a sum of rows can open the rows behind it.
import { CATEGORIES, CATEGORY_NAMES, merchantLabel } from './categorize.js';
import { fmtMoney, setCurrency, monthName } from './analyze.js';
import { stackedBars, donut, calendarHeatmap, barList } from './charts.js';
import { generateDemoFiles } from './demo.js';
import { createClient } from './client.js';
import { renderStrip, resetStrip } from './ui/strip.js';
import { openTrace } from './ui/trace.js';
import { rangeChart } from './ui/range.js';
import { ledgerCSV, failedNotice, emptyImportMessage, hasRows, withQuarantine } from './ui/helpers.js';

const $ = sel => document.querySelector(sel);
const COLORS = Object.fromEntries(Object.entries(CATEGORIES).map(([k, v]) => [k, v.color]));
const PAGE = 50;
const params = new URLSearchParams(location.search);
const fmtCount = n => Number(n).toLocaleString();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
// Under 600px the monthly chart is drawn in a narrower box, so its text is not scaled down to 5px.
const narrow = matchMedia('(max-width: 600px)');
const html = document.documentElement;

// Browser storage is a convenience only; the app works without it.
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};

// ?engine=sync runs the same engine on the main thread (also what happens if the worker fails).
const client = createClient({ forceSync: params.get('engine') === 'sync' });

const state = {
  run: null,        // what the last engine call did: files, stages, quarantine (see CONTRACT)
  results: null,    // every aggregate the dashboard draws
  overrides: store.get('spendscape.overrides', {}),
  table: { rows: [], total: 0 },   // the pages of the transactions table fetched so far
  busy: false,      // an import is running: a second one may not start
  emptyRun: null,   // the run of an import that loaded no rows; its receipt is on the landing page
  quarantineAll: null,   // { total, rows } once "Show all" was asked for; see withQuarantine
};

// Replies are async, so each one is numbered. A state reply older than the one on screen is
// dropped; a table reply is dropped unless it answers the latest question.
let issued = 0, applied = 0, tableSeq = 0, epoch = 0, loadSeq = 0;

// ---------- Loading ----------

$('#currency').value = store.get('spendscape.currency', 'EUR');
setCurrency($('#currency').value);
// The engine formats insight sentences itself, and remembers corrections across files.
client.setCurrency($('#currency').value).catch(() => {});
client.setOverrides(state.overrides).catch(() => {});

/**
 * Wait for an engine call that returns { run, results } and draw it unless something newer is
 * on screen. A reply with an empty ledger is handed back undrawn: there is no dashboard of nothing.
 */
async function apply(promise) {
  const seq = ++issued, era = epoch;
  const next = await promise;
  if (era !== epoch || seq < applied) return null;
  applied = seq;
  if (!hasRows(next.run)) return next;
  state.run = next.run;
  state.results = next.results;
  html.dataset.engine = client.mode;
  showNotice('');   // a notice describes the action before this one; this one worked
  render();
  return next;
}

/** Import one or more files. On an open dashboard this adds to the ledger. */
async function load(files) {
  const list = [...(files ?? [])];
  if (!list.length || state.busy) return;
  const onDashboard = !$('#dashboard').hidden;
  const focusWasOnLanding = $('#landing').contains(document.activeElement);
  const mine = ++loadSeq;
  setBusy(true);
  // An import that loaded nothing left its files in the engine; the next try starts clean.
  if (state.emptyRun) { state.emptyRun = null; client.reset().catch(() => {}); }
  let next;
  try {
    next = await apply(client.ingest(list));
  } catch (err) {
    if (mine === loadSeq) showError(err?.message || 'Could not read that file.');
    return;
  } finally {
    if (mine === loadSeq) setBusy(false);   // "New file" in the meantime already cleared it
  }
  if (!next) return;
  if (!hasRows(next.run)) return showNothingLoaded(next.run, list.length);
  showLandingError('');
  $('#landing').hidden = true;
  $('#dashboard').hidden = false;
  $('#dashActions').hidden = false;
  // Some files loaded and some did not: the dashboard shows what loaded, and says what did not.
  // Only the receipts this call added are looked at, not earlier files of the same name.
  showNotice(failedNotice(next.run, list.length));
  if (!onDashboard) window.scrollTo({ top: 0 });
  // The control that had focus is now hidden; the run strip is where the import is described.
  if (focusWasOnLanding) $('#period summary')?.focus({ preventScroll: true });
}

/** Nothing could be loaded: say so on the landing page, with the quarantined rows if there are any. */
function showNothingLoaded(run, fileCount) {
  state.run = state.results = null;
  state.table = { rows: [], total: 0 };
  state.quarantineAll = null;
  state.emptyRun = run;
  showNotice('');
  $('#dashboard').hidden = true;
  $('#dashActions').hidden = true;
  $('#landing').hidden = false;
  delete html.dataset.engine;
  showLandingError(emptyImportMessage(run, fileCount, fmtCount));
  renderLandingRun();
  if (!$('#landing').contains(document.activeElement)) dz.focus({ preventScroll: true });
}

/** The receipt of an import that loaded nothing: the same receipt the dashboard has, without the ledger facts. */
function renderLandingRun() {
  const box = $('#landingRun');
  const run = state.emptyRun;
  if (!run?.quarantine?.total) { box.hidden = true; box.replaceChildren(); return; }
  const strip = renderStrip(withQuarantine(run, state.quarantineAll), { fmtCount, mode: client.mode, onShowQuarantine: showAllQuarantined });
  const receipt = strip.querySelector('.run-receipt');
  receipt?.querySelector('.run-ledger')?.remove();
  box.replaceChildren(receipt ?? strip);
  box.hidden = false;
}

/** A message with a small button to put it away. `after` runs when it is dismissed. */
function setMessage(node, msg, after) {
  node.hidden = !msg;
  if (!msg) return node.replaceChildren();
  const text = document.createElement('span');
  text.className = 'msg-text';
  text.textContent = msg;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'msg-close';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Dismiss this message');
  close.title = 'Dismiss';
  close.addEventListener('click', () => { setMessage(node, ''); after?.(); });
  node.replaceChildren(text, ' ', close);
}

function showError(msg) {
  // The landing page has its own error line; on the dashboard the notice above the cards is used.
  if (!$('#dashboard').hidden) return showNotice(msg);
  showLandingError(msg);
}
function showLandingError(msg) {
  setMessage($('#error'), msg, () => { state.quarantineAll = null; $('#landingRun').hidden = true; dz.focus(); });
  if (!msg || !state.emptyRun) { $('#landingRun').hidden = true; $('#landingRun').replaceChildren(); }
}
function showNotice(msg) {
  setMessage($('#notice'), msg, () => $('#addBtn').focus());
}
/** While an import runs, nothing on the page starts a second one (a double click imported twice). */
function setBusy(on) {
  state.busy = on;
  html.classList.toggle('busy', on);
  dz.setAttribute('aria-busy', String(on));
  for (const node of [dz, $('#sampleBtn')]) on ? node.setAttribute('aria-disabled', 'true') : node.removeAttribute('aria-disabled');
  $('#fileInput').disabled = on;
}

const dz = $('#dropzone');
const hasFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files');
$('#fileInput').addEventListener('change', e => { load(e.target.files); e.target.value = ''; });
dz.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === dz) { e.preventDefault(); if (!state.busy) $('#fileInput').click(); } });
['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { if (hasFiles(e)) dz.classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, () => dz.classList.remove('drag')));
// Files dragged over the page are always taken by the page: left alone, the browser would
// leave Spendscape and open the CSV instead. A drop anywhere imports the files, on the landing
// page as on the dashboard (where they are added to the ledger).
['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  html.classList.add('dropping');
}));
document.addEventListener('dragleave', e => { if (!e.relatedTarget) html.classList.remove('dropping'); });
document.addEventListener('drop', e => {
  html.classList.remove('dropping');
  if (!hasFiles(e)) return;
  e.preventDefault();
  load(e.dataTransfer.files);
});
$('#addBtn').addEventListener('click', () => $('#fileInput').click());
$('#sampleBtn').addEventListener('click', () => load(generateDemoFiles()));
$('#resetBtn').addEventListener('click', () => {
  epoch++; // anything still in flight belongs to the ledger being thrown away
  tableSeq++;
  loadSeq++;
  setBusy(false);
  client.reset().catch(() => {});
  state.run = state.results = null;
  state.table = { rows: [], total: 0 };
  state.emptyRun = state.quarantineAll = null;
  resetStrip();   // the next ledger's receipt starts closed
  showLandingError('');
  $('#search').value = '';
  $('#catFilter').value = '';
  showNotice('');
  $('#dashboard').hidden = true;
  $('#dashActions').hidden = true;
  $('#landing').hidden = false;
  $('#fileInput').value = '';
  delete html.dataset.engine;
  window.scrollTo({ top: 0 });
  dz.focus({ preventScroll: true });   // the button that was pressed is hidden now
});
$('#currency').addEventListener('change', e => {
  setCurrency(e.target.value);
  store.set('spendscape.currency', e.target.value);
  if (!state.results) return;
  // Insight sentences contain amounts, so the engine rewrites them; everything else is redrawn here.
  apply(client.setCurrency(e.target.value)).catch(() => render());
});
$('#exportBtn').addEventListener('click', async () => {
  // Every categorised row, oldest first, fetched from the engine a few thousand at a time.
  const rows = [];
  try {
    for (let total = Infinity; rows.length < total;) {
      const page = await client.rows({}, { offset: rows.length, limit: 5000, order: 'asc' });
      total = page.total;
      if (!page.rows.length) break;
      rows.push(...page.rows);
    }
  } catch (err) {
    return showNotice(`Export failed: ${err.message}`);
  }
  // Text cells are guarded against being run as spreadsheet formulas; amounts get two decimals.
  const csv = ledgerCSV(rows.map(t => ({ ...t, merchant: merchantLabel(t.merchant) })), ['date', 'description', 'merchant', 'category', 'amount']);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'spendscape-categorised.csv';
  a.click();
  URL.revokeObjectURL(a.href);
});

// ---------- Rendering ----------

function render() {
  if (!state.results) return;
  const { summary, monthly, byCategory, topMerchants, daily, recurring, anomalies, insights, footers } = state.results;

  renderRun();
  renderKpis(summary, recurring);
  renderRange(footers);

  const labelFor = ym => monthName(ym);
  const bars = stackedBars({ ...monthly, colors: COLORS, fmt: fmtMoney, labelFor, width: narrow.matches ? 400 : 720 });
  $('#monthlyChart').replaceChildren(bars);
  renderLegend(Object.keys(monthly.series));
  const ring = donut({ entries: byCategory, colors: COLORS, fmt: fmtMoney, centerLabel: 'total spent' });
  $('#donutChart').replaceChildren(ring);
  const merchants = barList(topMerchants, { colors: COLORS, fmt: fmtMoney, label: m => merchantLabel(m.merchant) });
  $('#merchants').replaceChildren(merchants);
  const heat = calendarHeatmap({ daily, from: summary.from, to: summary.to, fmt: fmtMoney });
  $('#heatmap').replaceChildren(heat);
  wireChartTraces({ bars, ring, merchants, heat, monthly, byCategory, topMerchants, daily });

  $('#insights').replaceChildren(...insights.map(i => {
    const li = document.createElement('li');
    li.className = i.tone;
    li.textContent = i.text;
    return li;
  }));

  renderRecurring(recurring);
  renderAnomalies(anomalies);
  renderCategoryFilter();
  refreshTransactions();
}

/** The run strip: what the pipeline did to the files; it expands into the import receipt. */
function renderRun() {
  $('#period').replaceChildren(renderStrip(withQuarantine(state.run, state.quarantineAll), { fmtCount, mode: client.mode, onShowQuarantine: showAllQuarantined }));
}

// The run carries the first 100 quarantined rows; the rest are fetched when asked for, and
// kept in state.quarantineAll so the next redraw (currency, category) does not fold them away.
async function showAllQuarantined() {
  const era = epoch, run = state.run ?? state.emptyRun;
  if (!run) return;
  try {
    const all = await client.quarantine(0, run.quarantine.total);
    if (era !== epoch || run !== (state.run ?? state.emptyRun)) return;
    state.quarantineAll = { total: run.quarantine.total, rows: all.rows };
    if (state.run) renderRun(); else renderLandingRun();
  } catch (err) {
    showError(`Could not read the quarantined rows: ${err.message}`);
  }
}

/** The Range is drawn from the monthly rollup footers only; a month opens the rows that footer summarises. */
function renderRange(footers) {
  const byMonth = new Map(footers.map(f => [f.month, f]));
  $('#range').replaceChildren(rangeChart({
    footers, fmt: fmtMoney, labelFor: monthName,
    onSelect: month => trace({
      // The value is the footer's; the sheet re-reads the rows and says whether they agree.
      label: `Spending in ${monthYear(month)}`,
      value: byMonth.get(month).spend,
      computedAs: `sum(-amount) where amount < 0 and month = ${month}`,
      query: { month, sign: 'out' },
    }),
  }));
}

function renderKpis(s, recurring) {
  const activeSubs = recurring.filter(r => r.active);
  // Income, Spending and Net saved are sums of rows, so they open those rows. The recurring
  // total is a formula over detected subscriptions (charge × times per year); it has no trigger.
  const kpis = [
    {
      label: 'Income', value: fmtMoney(s.income), sub: `${fmtMoney(s.income / s.months)} / month`,
      trace: { label: 'Income', value: s.income, computedAs: 'sum(amount) where amount > 0', query: { sign: 'in' } },
    },
    {
      label: 'Spending', value: fmtMoney(s.expenses), sub: `${fmtMoney(s.avgMonthlySpend)} / month`,
      trace: { label: 'Spending', value: s.expenses, computedAs: 'sum(-amount) where amount < 0', query: { sign: 'out' } },
    },
    {
      label: 'Net saved', value: fmtMoney(s.net), tone: s.net >= 0 ? 'good' : 'bad', sub: `${(s.savingsRate * 100).toFixed(1)}% savings rate`,
      trace: {
        label: 'Net saved', value: s.net, computedAs: 'sum(amount)', query: {},
        note: 'Net saved is a formula, income − spending, which comes to the signed sum of every row. The savings rate is net ÷ income: a ratio of two sums, with no rows of its own.',
      },
    },
    { label: 'Recurring', value: fmtMoney(activeSubs.reduce((a, r) => a + r.annualCost, 0)), sub: `${activeSubs.length} active · per year` },
  ];
  $('#kpis').replaceChildren(...kpis.map(k => {
    const div = document.createElement('div');
    div.className = 'kpi';
    div.innerHTML = `<div class="kpi-label"></div><div class="kpi-value ${k.tone ?? ''}"></div><div class="kpi-sub"></div>`;
    div.querySelector('.kpi-label').textContent = k.label;
    div.querySelector('.kpi-value').append(k.trace ? traceButton(k.value, k.label, () => k.trace) : k.value);
    div.querySelector('.kpi-sub').textContent = k.sub;
    return div;
  }));
}

function renderLegend(cats) {
  const legend = $('#legend');
  legend.replaceChildren(...cats.map(c => {
    const b = document.createElement('button');
    b.innerHTML = `<i style="background:${COLORS[c]}"></i>`;
    b.append(c);
    b.addEventListener('mouseenter', () => highlight(c));
    b.addEventListener('focus', () => highlight(c));
    b.addEventListener('mouseleave', () => highlight(null));
    b.addEventListener('blur', () => highlight(null));
    b.addEventListener('click', () => {
      $('#catFilter').value = c;
      loadTransactions();
      // The whole card, so its title and the filter that was just set are in view; the card's
      // scroll-margin-top keeps it clear of the sticky top bar.
      $('#txTable').closest('.card').scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
    });
    return b;
  }));
}

function highlight(cat) {
  document.querySelectorAll('.chart').forEach(svg => {
    svg.classList.toggle('dim', !!cat);
    svg.querySelectorAll('[data-cat]').forEach(n => n.classList.toggle('hl', n.dataset.cat === cat));
  });
}

function cell(content, cls) {
  const td = document.createElement('td');
  if (cls) td.className = cls;
  if (content instanceof Node) td.append(content); else td.textContent = content;
  return td;
}
function header(...cols) {
  const tr = document.createElement('tr');
  for (const c of cols) {
    const th = document.createElement('th');
    th.textContent = c.replace(/^#/, '');
    if (c.startsWith('#')) th.className = 'num';
    tr.append(th);
  }
  return tr;
}
function pill(category) {
  const span = document.createElement('span');
  span.className = 'pill';
  span.innerHTML = `<i style="background:${COLORS[category]}"></i>`;
  span.append(category);
  return span;
}
function badge(text, cls = '') {
  const span = document.createElement('span');
  span.className = `badge ${cls}`;
  span.textContent = text;
  return span;
}
function emptyRow(table, msg, cols) {
  const tr = document.createElement('tr');
  const td = cell(msg, 'empty');
  td.colSpan = cols;
  tr.append(td);
  table.append(tr);
}

function renderRecurring(list) {
  const table = $('#recurring');
  table.replaceChildren(header('Merchant', 'Category', 'Cadence', '#Charge', '#Per year', 'Next expected', 'Status'));
  $('#recurringTotal').textContent = '';
  if (!list.length) return emptyRow(table, 'No recurring charges detected.', 7);
  for (const r of list) {
    const tr = document.createElement('tr');
    const status = document.createElement('span');
    if (!r.active) status.append(badge('stopped', 'off'));
    else if (r.priceChange > 0) status.append(badge(`▲ ${fmtMoney(r.priceChange)}`, 'up'));
    else status.append(badge(`${Math.round(r.confidence * 100)}% sure`));
    tr.append(
      cell(merchantLabel(r.merchant)),
      cell(pill(r.category)),
      cell(r.cadence),
      cell(traceButton(fmtMoney(r.amount), `${merchantLabel(r.merchant)}, ${r.cadence}`, () => recurringTrace(r)), 'num'),
      cell(fmtMoney(r.annualCost), 'num'),
      cell(r.active ? r.nextDate : '—', 'nowrap'),
      cell(status),
    );
    table.append(tr);
  }
  const active = list.filter(r => r.active);
  $('#recurringTotal').textContent = `${fmtMoney(active.reduce((a, r) => a + r.annualCost / 12, 0))} / month across ${active.length} active`;
}

function renderAnomalies(list) {
  const table = $('#anomalies');
  table.replaceChildren(header('Date', 'Description', 'Category', '#Amount', '#Typical', '#Multiple'));
  if (!list.length) return emptyRow(table, 'Nothing unusual. Every charge looks typical for its category.', 6);
  for (const a of list.slice(0, 10)) {
    const tr = document.createElement('tr');
    tr.append(cell(a.date, 'nowrap'), cell(a.description, 'desc'), cell(pill(a.category)), cell(traceButton(fmtMoney(-a.amount), `${a.description}, ${a.date}`, () => anomalyTrace(a)), 'num'), cell(fmtMoney(a.typical), 'num'), cell(`${a.multiple}×`, 'num'));
    table.append(tr);
  }
}

function renderCategoryFilter() {
  const sel = $('#catFilter');
  const current = sel.value;
  const used = state.results.usedCategories;
  sel.replaceChildren(new Option('All categories', ''), ...used.map(c => new Option(c, c)));
  sel.value = used.includes(current) ? current : '';
}

// ---------- Transactions table: pages of rows fetched from the engine ----------

function tableQuery() {
  const query = {};
  const search = $('#search').value.trim();
  if ($('#catFilter').value) query.category = $('#catFilter').value;
  if (search) query.search = search;
  return query;
}

/** Fetch rows [offset, offset + limit) of the current filter, newest first. */
async function fetchTable(offset, limit) {
  const seq = ++tableSeq, era = epoch;
  let page;
  try {
    page = await client.rows(tableQuery(), { offset, limit, order: 'desc' });
  } catch (err) {
    if (seq === tableSeq && era === epoch) showNotice(`Could not read the transactions: ${err.message}`);
    return;
  }
  if (seq !== tableSeq || era !== epoch) return; // a newer search, filter or reset overtook this one
  state.table = { rows: offset ? [...state.table.rows, ...page.rows] : page.rows, total: page.total };
  drawTransactions();
}
/** New search or filter: back to the first page. */
const loadTransactions = () => fetchTable(0, PAGE);
/** Same filter, new data (a category changed, a file was added): keep as many rows as were showing. */
const refreshTransactions = () => fetchTable(0, Math.max(PAGE, state.table.rows.length));

function drawTransactions() {
  const { rows, total } = state.table;
  const table = $('#txTable');
  // Redrawing replaces the select the user just changed; put the keyboard focus back on its row.
  const focusedId = document.activeElement?.closest?.('#txTable select')?.dataset.id;
  table.replaceChildren(header('Date', 'Description', 'Category', '#Amount'));
  if (!rows.length) emptyRow(table, 'No matching transactions.', 4);
  for (const t of rows) {
    const tr = document.createElement('tr');
    const select = document.createElement('select');
    select.setAttribute('aria-label', `Category for ${t.description}`);
    select.dataset.id = t.id;
    select.append(...CATEGORY_NAMES.map(c => new Option(c, c)));
    select.value = t.category;
    select.addEventListener('change', () => {
      // Remembered for this merchant, here and on the next visit.
      state.overrides[t.merchant] = select.value;
      store.set('spendscape.overrides', state.overrides);
      apply(client.setOverride(t.merchant, select.value)).catch(err => showNotice(`Could not change the category: ${err.message}`));
    });
    tr.append(cell(t.date, 'nowrap'), cell(t.description, 'desc'), cell(select), cell(fmtMoney(t.amount), `num ${t.amount > 0 ? 'pos' : ''}`));
    tr.querySelector('.desc').title = t.description;
    table.append(tr);
  }
  // On a phone the stylesheet stacks each row, which drops the implicit table semantics.
  table.setAttribute('role', 'table');
  for (const tr of table.rows) {
    tr.setAttribute('role', 'row');
    for (const c of tr.cells) c.setAttribute('role', c.tagName === 'TH' ? 'columnheader' : 'cell');
  }
  if (focusedId != null) table.querySelector(`select[data-id="${focusedId}"]`)?.focus();
  $('#moreBtn').hidden = total <= rows.length;
}

$('#search').addEventListener('input', loadTransactions);
$('#catFilter').addEventListener('change', loadTransactions);
$('#moreBtn').addEventListener('click', () => fetchTable(state.table.rows.length, PAGE));

// ---------- Trace: every sum on the page can show the rows behind it ----------

const sql = s => `'${String(s).replaceAll("'", "''")}'`;
const monthYear = ym => `${monthName(ym)} ${ym.slice(0, 4)}`;

function trace(spec) {
  openTrace(spec, { fetchRows: (query, page) => client.rows(query, page), fmtMoney, fmtCount, totalRows: state.results.summary.count });
}

/** A number as a real button: the dotted underline says "there are rows behind this". */
function traceButton(text, label, spec) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'trace-btn';
  b.textContent = text;
  b.setAttribute('aria-label', `${label}: ${text}. Show the rows behind this number.`);
  b.addEventListener('click', () => trace(spec()));
  return b;
}

function recurringTrace(r) {
  const perYear = Math.round(r.annualCost / r.amount);
  return {
    label: `${merchantLabel(r.merchant)} · ${r.cadence}`,
    value: r.amount,
    computedAs: `latest of the ${r.ids.length} charges where merchant = ${sql(r.merchant)} and amount < 0`,
    query: { ids: r.ids },
    note: `These ${r.ids.length} charges are the evidence for "${r.cadence}". The charge shown is the most recent one, not their sum; per year is that charge × ${perYear}.`,
  };
}

function anomalyTrace(a) {
  return {
    label: `Unusual charge · ${merchantLabel(a.merchant)}`,
    value: -a.amount,
    computedAs: `-amount where id = ${a.id}`,
    query: { ids: [a.id] },
    note: `Baseline: the median charge at this merchant when it has five or more (otherwise the median for ${a.category}) is ${fmtMoney(a.typical)}. This one is ${a.multiple}× that, with a robust z-score (median / MAD) of ${a.score}.`,
  };
}

/**
 * Chart marks become triggers: role="button", Enter/Space or a click opens the trace.
 * Each chart is ONE tab stop (a year of heatmap days would otherwise be 365 of them before
 * the next card); `move(i, key)` says where an arrow key goes from mark i.
 */
function traceMarks(root, marks, spec, move) {
  if (!marks.length) return;
  root.setAttribute('role', 'group'); // role="img" would hide the marks from assistive tech
  const go = (from, to) => {
    if (to == null || to === from || !marks[to]) return;
    marks[from].setAttribute('tabindex', '-1');
    marks[to].setAttribute('tabindex', '0');
    marks[to].focus();
  };
  marks.forEach((mark, i) => {
    mark.classList.add('trace-mark');
    mark.setAttribute('role', 'button');
    mark.setAttribute('tabindex', i ? '-1' : '0');
    mark.setAttribute('aria-label', `${mark.dataset.tip}. Show the rows behind this number.`);
    mark.addEventListener('click', () => trace(spec(mark)));
    mark.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); trace(spec(mark)); }
      else if (e.key === 'Home') { e.preventDefault(); go(i, 0); }
      else if (e.key === 'End') { e.preventDefault(); go(i, marks.length - 1); }
      else if (e.key.startsWith('Arrow')) { e.preventDefault(); go(i, move(i, e.key)); }
    });
  });
}
const linear = (i, key) => i + (key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1);

function wireChartTraces({ bars, ring, merchants, heat, monthly, byCategory, topMerchants, daily }) {
  // Stacked bars: one segment = one category in one month.
  const segments = [...bars.querySelectorAll('rect[data-cat][data-month]')];
  traceMarks(bars, segments, r => {
    const { cat, month } = r.dataset;
    return {
      label: `${cat} in ${monthYear(month)}`,
      value: monthly.series[cat][monthly.months.indexOf(month)],
      computedAs: `sum(-amount) where amount < 0 and category = ${sql(cat)} and month = ${month}`,
      query: { category: cat, month, sign: 'out' },
    };
  }, (i, key) => {
    // Up/down walk the stack; left/right go to the same category in the neighbouring month.
    if (key === 'ArrowUp') return i + 1;
    if (key === 'ArrowDown') return i - 1;
    const { cat, month } = segments[i].dataset;
    const target = monthly.months[monthly.months.indexOf(month) + (key === 'ArrowRight' ? 1 : -1)];
    if (!target) return null;
    const same = segments.findIndex(r => r.dataset.month === target && r.dataset.cat === cat);
    return same >= 0 ? same : segments.findIndex(r => r.dataset.month === target);
  });

  // Donut: one slice = one category over the whole period.
  const totals = new Map(byCategory);
  traceMarks(ring, [...ring.querySelectorAll('path[data-cat]')], p => ({
    label: `${p.dataset.cat} · all months`,
    value: totals.get(p.dataset.cat),
    computedAs: `sum(-amount) where amount < 0 and category = ${sql(p.dataset.cat)}`,
    query: { category: p.dataset.cat, sign: 'out' },
  }), linear);

  // Top merchants: the amount is the button; clicking anywhere on the bar works too.
  const byKey = new Map(topMerchants.map(m => [m.merchant, m]));
  for (const li of merchants.querySelectorAll('li[data-merchant]')) {
    const m = byKey.get(li.dataset.merchant);
    const spec = () => ({
      label: merchantLabel(m.merchant),
      value: m.total,
      computedAs: `sum(-amount) where amount < 0 and merchant = ${sql(m.merchant)}`,
      query: { merchant: m.merchant, sign: 'out' },
    });
    const value = li.querySelector('.barlist-value');
    const button = traceButton(value.textContent, merchantLabel(m.merchant), spec);
    button.addEventListener('click', e => e.stopPropagation()); // the row listener below would open it twice
    value.replaceChildren(button);
    li.classList.add('trace-mark');
    li.addEventListener('click', () => trace(spec()));
  }

  // Calendar: one cell = one day. Left/right move a week, up/down a day.
  const days = [...heat.querySelectorAll('rect[data-date]')];
  traceMarks(heat, days, r => ({
    label: `Spending on ${r.dataset.date}`,
    value: daily[r.dataset.date] ?? 0,
    computedAs: `sum(-amount) where amount < 0 and date = ${r.dataset.date}`,
    query: { date: r.dataset.date, sign: 'out' },
  }), (i, key) => i + { ArrowRight: 7, ArrowLeft: -7, ArrowDown: 1, ArrowUp: -1 }[key]);
}

// ---------- Tooltip ----------

const tip = $('#tooltip');
document.addEventListener('pointerover', e => {
  const target = e.target.closest('[data-tip]');
  if (!target) { tip.hidden = true; return; }
  tip.textContent = target.dataset.tip;
  tip.hidden = false;
});
document.addEventListener('pointermove', e => {
  if (tip.hidden) return;
  const x = Math.min(Math.max(e.clientX, tip.offsetWidth / 2 + 8), innerWidth - tip.offsetWidth / 2 - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${e.clientY}px`;
});
document.addEventListener('pointerleave', () => { tip.hidden = true; });
// Keyboard users get the same tooltip, anchored to the mark that has focus.
document.addEventListener('focusin', e => {
  const target = e.target.closest?.('[data-tip]');
  if (!target || !e.target.matches(':focus-visible')) return;
  tip.textContent = target.dataset.tip;
  tip.hidden = false;
  const box = target.getBoundingClientRect();
  const x = Math.min(Math.max(box.left + box.width / 2, tip.offsetWidth / 2 + 8), innerWidth - tip.offsetWidth / 2 - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${Math.max(box.top, tip.offsetHeight + 14)}px`;
});
document.addEventListener('focusout', e => { if (e.target.closest?.('[data-tip]')) tip.hidden = true; });

// Crossing the phone breakpoint (a rotated phone, a resized window) redraws the charts at the new size.
narrow.addEventListener('change', () => render());

// Deep link: ?demo opens straight into the sample dashboard (handy for portfolio links).
if (params.has('demo')) load(generateDemoFiles());
