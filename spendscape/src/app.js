// The page. It owns the DOM and nothing else: every number it shows comes from the engine
// (src/engine/, reached through src/client.js, normally in a worker), and every number that
// is a sum of rows can open the rows behind it.
//
// Sections, in order: constants · state · messages · engine calls · landing page ·
// dashboard · tables · transactions · trace triggers · keyboard · events and start-up.
// Wording and arithmetic live in pure modules under src/ui/ (helpers.js, traces.js), where
// they are unit-tested; this file wires them to elements.
import { CATEGORIES, CATEGORY_NAMES, merchantKey } from './categorize.js';
import { stackedBars, donut, calendarHeatmap, barList, barsWidth } from './charts.js';
import { generateDemoFiles } from './demo.js';
import { generateTokyoFiles, tokyoOverrides } from './demo-tokyo.js';
import { createClient } from './client.js';
import { renderStrip, resetStrip } from './ui/strip.js';
import { openTrace, closeTrace } from './ui/trace.js';
import { explanation, learningText } from './ui/learned.js';
import { rangeChart } from './ui/range.js';
import { forecastView, forecastCard } from './ui/forecast.js';
import { dayLine, dayName, fileDays } from './ui/statement-day.js';
import { planCard } from './ui/plan.js';
import { upstreamView, upstreamCard } from './ui/upstream.js';
import { installTooltip } from './ui/tooltip.js';
import { fitDonutTotal, fitFigures } from './ui/fit.js';
import { installVault } from './ui/vault.js';
import { h, button, closeButton, downloadCSV, unseen } from './ui/dom.js';
import { formatMoney as fmtMoney, setCurrency, setWholeYen, validCurrency } from './ui/money.js';
import {
  ledgerCSV, failedNotice, rereadNotice, addedNothingNotice, readingText, emptyImportMessage, hasRows,
  withQuarantine, storedOverrides, storedLearning, storedCompanies, storedDay, localDay, withOverride, descriptionText, merchantName, merchantTitle,
  shortMonth, longMonth, monthLabels, insightText, insightMerchants, futureNotice, countText,
} from './ui/helpers.js';
import {
  kpiCards, monthTrace, segmentTrace, categoryTrace, merchantTrace, dayTrace, recurringTrace, anomalyTrace,
  regularityText, nextText, learnedTrace, triggerLabel, linearMove, calendarMove, stackMove,
} from './ui/traces.js';

// ---------- Constants ----------

const $ = sel => document.querySelector(sel);
const html = document.documentElement;
const params = new URLSearchParams(location.search);
const COLORS = Object.fromEntries(Object.entries(CATEGORIES).map(([name, c]) => [name, c.color]));

const PAGE = 50;                 // rows per page of the transactions table
const ANOMALIES = 10;            // unusual charges listed
const CALENDAR_YEARS = 20;       // years of days the calendar draws, newest last
const EXPORT_PAGE = 5000;        // rows per request while exporting
const EXPORT_COLUMNS = ['date', 'description', 'merchant', 'category', 'amount'];
// An import that takes longer than this says "Reading 3 files…". Shorter ones would only flash it.
const READING_DELAY_MS = 300;
// The value of the option that takes a category correction back.
const AUTOMATIC = '';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const dz = $('#dropzone');
const dzTitle = dz.querySelector('strong');
const addBtn = $('#addBtn');
// The button's words, and the shorter ones (data-short) the stylesheet shows on a narrow phone.
const addLabel = addBtn.querySelector('.btn-text');
// What the two import controls say when no import is running.
const IDLE_TEXT = { dropzone: dzTitle.textContent, add: addLabel.textContent, addShort: addBtn.dataset.short };

// Browser storage is a convenience only; the app works without it.
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    // While a ledger is kept on this device, settings go into it, encrypted, and not here.
    if (vault.keeps(key) || state.tokyo) return;   // what is tried in the Tokyo demo is not remembered
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
  },
  remove(key) {
    if (vault.keeps(key) || state.tokyo) return;   // it was never written here, and the vault saves the change
    try { localStorage.removeItem(key); } catch { /* private mode */ }
  },
};
// Learning is on unless this item says otherwise: while it is on there is no item at all. Like
// the corrections and the currency it goes into the vault instead while one is kept.
const LEARNING = 'spendscape.learning';
// The corrections of the Upstream card; without one there is no item.
const COMPANIES = 'spendscape.companies';

// ---------- State ----------

/** Nothing asked yet: the card then starts with this month and a round amount near its middle. */
function newQuestion() {
  return { amount: /** @type {string | null} */ (null), period: '', change: /** @type {import('./engine/types.js').PlanChange | null} */ (null), open: false };
}

// ?engine=sync runs the same engine on the main thread (also what happens if the worker fails).
const forceSync = params.get('engine') === 'sync';
const client = createClient({ forceSync });

const state = {
  run: null,        // what the last engine call did: files, stages, quarantine
  results: null,    // every aggregate the dashboard draws
  overrides: storedOverrides(store.get('spendscape.overrides', {}), CATEGORY_NAMES),
  table: { rows: [], total: 0 },   // the pages of the transactions table fetched so far
  tableBusy: false, // an answer for that table is on its way
  busy: false,      // an import is running: a second one may not start
  exporting: false, // "Export CSV" is collecting rows: a second click does not start another download
  emptyRun: null,   // the run of an import that loaded no rows; its receipt is on the landing page
  companies: storedCompanies(store.get(COMPANIES, {})),   // corrections of the Upstream card, { answer key: { code | null, name } }
  /** @type {{ day: string, lastRow: string } | null} */
  day: null,        // the day the person says the statement was made; about this ledger only, so never in localStorage
  /** The question of the Plan ahead card: what was typed and chosen, for as long as this ledger is open. */
  question: newQuestion(),
  snapshot: null,   // data/companies.json as it was read (loadSnapshot)
  /** @type {{ currency: string, overrides: any, companies: any } | null} your own settings, while the Tokyo demo is open with its own */
  tokyo: null,
  quarantineAll: null,   // { total, rows } once "Show all" was asked for; see withQuarantine
};

// Replies are async, so each request is numbered and a reply is used only if nothing newer
// has replaced the question it answers.
const seq = {
  epoch: 0,     // bumped by "New file": every reply from before belongs to a discarded ledger
  issued: 0,    // state-changing engine calls sent
  drawn: 0,     // the newest of those that is on screen (see apply)
  table: 0,     // transactions-table requests
  load: 0,      // imports
  quarantine: 0,   // "Show all" requests for the quarantined rows
  plan: 0,      // requests for the plan ahead
};

/**
 * Number a request of one kind. The function it returns says, when the reply is in, whether
 * that request is still the newest of its kind and the ledger it asked about still exists.
 */
function latest(kind) {
  const mine = ++seq[kind], era = seq.epoch;
  return () => mine === seq[kind] && era === seq.epoch;
}

// A live region for the import's progress text: a touch screen has no cursor to turn into
// a spinner, and a screen reader cannot see one either.
const importStatus = document.createElement('p');
importStatus.id = 'importStatus';
importStatus.className = 'sr-only';
importStatus.setAttribute('role', 'status');
importStatus.setAttribute('aria-live', 'polite');
document.body.append(importStatus);
let readingTimer = 0;

// ---------- Messages ----------

/** A message with a small button to put it away. `after` runs when it is dismissed. */
function setMessage(node, msg, after) {
  node.hidden = !msg;
  if (!msg) return node.replaceChildren();
  const close = closeButton('Dismiss this message', () => { setMessage(node, ''); after?.(); });
  close.title = 'Dismiss';
  node.replaceChildren(h('span', 'msg-text', msg), close);
}

/**
 * The line above the dashboard's cards; the stylesheet keeps it in view under the top bar,
 * because "Add files" is reachable from anywhere on the page and the message would otherwise
 * appear thousands of pixels above what the user is looking at. tone 'error' is something that
 * went wrong; 'info' is something the user should know that is nobody's fault (an earlier file
 * was read again), so it is not red and is announced politely instead of as an alert.
 */
function showNotice(msg, tone = 'error') {
  const node = $('#notice');
  node.classList.toggle('is-info', tone === 'info');
  node.setAttribute('role', tone === 'info' ? 'status' : 'alert');
  setMessage(node, msg, () => addBtn.focus());
}

function showLandingError(msg) {
  const onDismiss = () => {
    state.quarantineAll = null;
    $('#landingRun').hidden = true;
    dz.focus();
  };
  setMessage($('#error'), msg, onDismiss);
  // With a locked vault's card above it the message can be below the fold of a phone.
  if (msg) $('#error').scrollIntoView({ block: 'nearest' });
  // The receipt under the message belongs to it: no message, or no failed import, no receipt.
  if (!msg || !state.emptyRun) {
    $('#landingRun').hidden = true;
    $('#landingRun').replaceChildren();
  }
}

/** The landing page has its own error line; on the dashboard the notice above the cards is used. */
function showError(msg) {
  if (!$('#dashboard').hidden) return showNotice(msg);
  showLandingError(msg);
}

/**
 * While an import runs nothing on the page starts a second one: a double click would import
 * the files twice. If it runs long, both import controls say what is being read.
 */
function setBusy(on, fileCount = 0) {
  state.busy = on;
  html.classList.toggle('busy', on);
  dz.setAttribute('aria-busy', String(on));
  for (const node of [dz, $('#sampleBtn')]) {
    if (on) node.setAttribute('aria-disabled', 'true'); else node.removeAttribute('aria-disabled');
  }
  $('#fileInput').disabled = on;
  clearTimeout(readingTimer);
  if (on) readingTimer = setTimeout(() => showReading(readingText(fileCount)), READING_DELAY_MS);
  else showReading('');
}

/** "Reading 3 files…" on the dropzone and on "Add files"; '' puts their own words back. */
function showReading(text) {
  dzTitle.textContent = text || IDLE_TEXT.dropzone;
  addLabel.textContent = text || IDLE_TEXT.add;
  addBtn.dataset.short = text ? 'Reading…' : IDLE_TEXT.addShort;
  importStatus.textContent = text;
}

/** Which of the two pages is on screen. The top bar's actions belong to the dashboard. */
function showPage(name) {
  const dashboard = name === 'dashboard';
  $('#landing').hidden = dashboard;
  $('#dashboard').hidden = !dashboard;
  $('#dashActions').hidden = !dashboard;
}

// ---------- Engine calls ----------

/**
 * Wait for an engine call that returns { run, results } and draw it unless something newer is
 * on screen. A reply with an empty ledger is handed back undrawn: there is no dashboard of nothing.
 * Unlike latest(), a reply that a newer request has overtaken is still drawn if it is newer than
 * what is on screen: every reply carries the whole state, and an import's reply is what load()
 * builds its notice from, also when the currency was changed while the import ran.
 */
async function apply(promise) {
  const mine = ++seq.issued, era = seq.epoch;
  const next = await promise;
  if (era !== seq.epoch || mine < seq.drawn) return null;
  seq.drawn = mine;
  if (!hasRows(next.run)) return next;
  state.run = next.run;
  state.results = next.results;
  setWholeYen(next.results.footers.every(f => Number.isInteger(f.spend) && Number.isInteger(f.income)));
  html.dataset.engine = client.mode;
  showNotice('');   // a notice describes the action before this one; this one worked
  // A sheet opened while this was on its way holds a figure of the old ledger and asked for its
  // rows from the new one: they do not match, and nothing is wrong.
  closeTrace();
  render();
  return next;
}

// Settles when the newest import has ended and the vault has been told of it.
let importing = Promise.resolve();

/**
 * Import one or more files. On an open dashboard this adds to the ledger. `about` is the date of each
 * and the day it was first opened (fileDays); a restore brings them, for anything else they are read now.
 */
async function load(files, about = null) {
  const list = [...(files ?? [])];
  if (!list.length || state.busy) return;
  if (vault.takes(list)) return;   // a .spendscape snapshot is opened, not imported
  const now = new Date();
  await (importing = importFiles(list, about ?? list.map(file => fileDays(file, now))));
}

async function importFiles(list, about) {
  const wasOnDashboard = !$('#dashboard').hidden;
  const focusWasOnLanding = $('#landing').contains(document.activeElement);
  const before = state.run;
  const current = latest('load');   // false once "New file" has thrown this import's ledger away
  // A trace sheet left open would go on showing a sum the import is about to change.
  closeTrace();
  setBusy(true, list.length);
  // An import that loaded nothing left its files in the engine; the next try starts clean.
  if (state.emptyRun) {
    state.emptyRun = null;
    client.reset().catch(() => {});
  }
  let next;
  try {
    next = await apply(client.ingest(list, about));
  } catch (err) {
    if (current()) showError(err?.message || 'Could not read that file.');
    return;
  } finally {
    if (current()) setBusy(false);   // "New file" in the meantime already cleared it
  }
  if (!next) return;
  if (!hasRows(next.run)) return showNothingLoaded(next.run, list.length);
  showLandingError('');
  showPage('dashboard');
  showImportNotice(before, next.run, list.length);
  // An answer about the day was about the rows there were then.
  if (state.day && state.day.lastRow !== next.run.ledger.to) state.day = null;
  vault.imported(list, next.run, about);
  loadSnapshot();
  if (!wasOnDashboard) {
    window.scrollTo({ top: 0 });
    showNewestDays();   // the calendar was drawn while the dashboard was hidden and had no size
  }
  // The control that had focus is now hidden; the run strip is where the import is described.
  if (focusWasOnLanding) $('#period summary')?.focus({ preventScroll: true });
}

/**
 * What the user has to be told after an import that loaded rows: files of this import that
 * failed (an error), files that were read and added nothing, earlier files whose reading this
 * import changed, and a row dated in the future (none of these is an error, but the first would
 * otherwise pass unnoticed, and the others move numbers on screen).
 */
function showImportNotice(before, run, fileCount) {
  // Only the receipts this call added are looked at, not earlier files of the same name.
  const failed = failedNotice(run, fileCount);
  const addedNothing = addedNothingNotice(run, fileCount);
  const info = [addedNothing, rereadNotice(before, run, fileCount), futureNotice(run)].filter(Boolean).join(' ');
  if (failed) showNotice([failed, info].filter(Boolean).join(' '));
  else showNotice(info, 'info');
}

// The run carries the first 100 quarantined rows; the rest are fetched when asked for, and
// kept in state.quarantineAll so the next redraw (currency, category) does not fold them away.
async function showAllQuarantined() {
  const run = state.run ?? state.emptyRun;
  const current = latest('quarantine');
  try {
    const all = await client.quarantine(0, run.quarantine.total);
    if (!current() || run !== (state.run ?? state.emptyRun)) return;
    state.quarantineAll = { total: run.quarantine.total, rows: all.rows };
    if (state.run) renderRun(); else renderLandingRun();
  } catch (err) {
    showError(`Could not read the quarantined rows: ${err.message}`);
  }
}

/** "New file": throw the ledger away and go back to the landing page. */
function startOver() {
  seq.epoch++;   // anything still in flight belongs to the ledger being thrown away
  setBusy(false);
  client.reset().catch(() => {});
  state.run = state.results = null;
  state.table = { rows: [], total: 0 };
  state.emptyRun = state.quarantineAll = state.day = null;
  state.question = newQuestion();
  $('#plan').replaceChildren();
  if (state.tokyo) leaveTokyo();
  vault.cleared();
  resetStrip();   // the next ledger's receipt starts closed
  showLandingError('');
  $('#search').value = '';
  $('#catFilter').value = '';
  showNotice('');
  showPage('landing');
  $('#fileInput').value = '';
  delete html.dataset.engine;
  window.scrollTo({ top: 0 });
  dz.focus({ preventScroll: true });   // the button that was pressed is hidden now
}

/**
 * Replace the open ledger with a saved one (the vault or a snapshot file, src/ui/vault.js):
 * its corrections, its currency, its learning switch and what was said about its day first, then its files in one import,
 * in their saved order. Resolves with the run of that import, or null when nothing was loaded.
 */
async function restore({ files, about, overrides, currency, learning, companies, day, demo }) {
  startOver();
  state.overrides = storedOverrides(overrides, CATEGORY_NAMES);
  $('#currency').value = validCurrency(currency, offeredCurrencies);
  setCurrency($('#currency').value);
  // Remembered like any other change: in the vault while one is kept, otherwise in localStorage.
  store.set('spendscape.currency', $('#currency').value);
  store.set('spendscape.overrides', state.overrides);
  state.companies = storedCompanies(companies);
  if (Object.keys(state.companies).length) store.set(COMPANIES, state.companies); else store.remove(COMPANIES);
  client.setCompanies(companyCodes(state.companies)).catch(() => {});
  $('#learning').checked = storedLearning(learning);
  rememberLearning($('#learning').checked);
  client.setCurrency($('#currency').value).catch(() => {});
  client.setOverrides(state.overrides).catch(() => {});
  client.setLearning($('#learning').checked).catch(() => {});
  // What was kept is the Tokyo demo: it comes back in yen, with its categories and its "made-up person"
  // line, and the settings above, which are the visitor's own, wait behind it as they did.
  if (demo === 'tokyo') enterTokyo();
  state.day = storedDay(day);
  if (state.day) client.setDay(state.day).catch(() => {});
  await load(files, about);
  return state.run;
}

/** The Tokyo demo: a ledger in yen with its own corrections. Your own settings wait until it is left. */
async function openTokyo() {
  if (state.busy) return;
  enterTokyo();
  await load(generateTokyoFiles());
}

function enterTokyo() {
  state.tokyo = { currency: $('#currency').value, overrides: state.overrides, companies: state.companies };
  applySettings({ currency: 'JPY', overrides: tokyoOverrides(merchantKey), companies: {} });
}

function leaveTokyo() {
  applySettings(state.tokyo);
  state.tokyo = null;
}

/** Show amounts in this currency and use these corrections from now on, without remembering either. */
function applySettings({ currency, overrides, companies }) {
  $('#currency').value = currency;
  setCurrency(currency);
  state.overrides = overrides;
  state.companies = companies;
  client.setCurrency(currency).catch(() => {});
  client.setOverrides(overrides).catch(() => {});
  client.setCompanies(companyCodes(companies)).catch(() => {});
}

function changeCurrency(code) {
  setCurrency(code);
  store.set('spendscape.currency', code);
  if (!state.results) return;
  // Insight sentences contain amounts, so the engine rewrites them; everything else is redrawn here.
  apply(client.setCurrency(code)).catch(() => render());
}

/**
 * Remember a category for a merchant, here and on the next visit, and let the engine recompute.
 * `category` null takes the correction back: the merchant gets its automatic category again.
 */
function changeCategory(merchant, category) {
  state.overrides = withOverride(state.overrides, merchant, category);
  store.set('spendscape.overrides', state.overrides);
  apply(client.setOverride(merchant, category))
    .catch(err => showNotice(`Could not change the category: ${err.message}`));
}

/**
 * Hand the company figures (data/companies.json, a file of this site) to the engine, once, when there is
 * a ledger to match them with. Without them, or with a file it refuses, the card says so.
 */
let snapshotAsked = false;
async function loadSnapshot() {
  if (snapshotAsked) return;
  snapshotAsked = true;
  const snapshot = state.snapshot = await fetch('data/companies.json').then(reply => (reply.ok ? reply.json() : null)).catch(() => null);
  // Not through apply(): that takes away the notice of the import that has just ended, and an open sheet.
  const mine = ++seq.issued, era = seq.epoch;
  const next = await client.setSnapshot(snapshot).catch(() => null);
  if (!next || era !== seq.epoch || mine < seq.drawn || !hasRows(next.run)) return;
  seq.drawn = mine;
  state.run = next.run;
  state.results = next.results;
  renderUpstream(next.results.upstream);
}

/** What the engine is told of the company corrections: { merchant: code | null }. */
const companyCodes = companies => Object.fromEntries(Object.entries(companies).map(([answer, { code }]) => [answer, code]));

/**
 * The Upstream card: the lines of one answer key are the company with this code (null: none of them;
 * undefined: as the names say). The key is the engine's (merchant, company and name found), so the
 * answer is about what the card showed with the button and about nothing else.
 */
function correctCompany(answer, code, name) {
  const { [answer]: _, ...others } = state.companies;
  state.companies = code === undefined ? others : { ...others, [answer]: { code, name } };
  if (Object.keys(state.companies).length) store.set(COMPANIES, state.companies); else store.remove(COMPANIES);
  apply(client.setCompany(answer, code))
    .catch(err => showNotice(`Could not change the company: ${err.message}`));
}

/** On is the default and leaves no item behind; off is one word. */
function rememberLearning(on) {
  if (on) store.remove(LEARNING); else store.set(LEARNING, 'off');
}

/**
 * The day the statement was made, as the person says it ('YYYY-MM-DD'), or null: decide it from the
 * files again. It is kept with the ledger where that is kept, and nowhere else.
 */
async function changeDay(day) {
  const said = day === null ? null : { day, lastRow: state.results.statement.lastRow };
  try { if (!await apply(client.setDay(said))) return; } catch (err) { return showNotice(`Could not change the day: ${err.message}`); }
  state.day = said;
  vault.changed();
  /** @type {HTMLElement | null} */ (document.querySelector('#forecast [data-k="day"]'))?.focus({ preventScroll: true });
}

/** Let similar merchants follow the corrections, or not; remembered on this device. */
function changeLearning(on) {
  rememberLearning(on);
  apply(client.setLearning(on))
    .catch(err => showNotice(`Could not change that setting: ${err.message}`));
}

/**
 * Every row of the ledger, oldest first, or null when "New file" threw the ledger away meanwhile.
 * The rows come in pages, and an import or a correction between two of them changes what the
 * next page holds: the pages of two ledgers are not one file, so the reading starts again.
 */
async function allRows() {
  for (;;) {
    const era = seq.epoch, change = seq.issued, rows = [];
    for (let total = Infinity; rows.length < total && change === seq.issued;) {
      const page = await client.rows({}, { offset: rows.length, limit: EXPORT_PAGE, order: 'asc' });
      if (era !== seq.epoch) return null;
      total = page.total;
      rows.push(...page.rows);
    }
    if (change === seq.issued) return rows;
  }
}

/** Download every categorised row, oldest first. The search and filter do not apply. */
async function exportAll() {
  if (state.exporting) return;   // three quick clicks are one download
  state.exporting = true;
  let rows;
  try {
    rows = await allRows();
  } catch (err) {
    return showNotice(`Export failed: ${err.message}`);
  } finally {
    state.exporting = false;
  }
  if (!rows) return;
  // Text cells are guarded against being run as spreadsheet formulas; amounts get two decimals.
  // The file keeps an empty merchant empty: "(no merchant name)" is the page's wording, not data.
  const labelled = rows.map(t => ({ ...t, merchant: merchantTitle(t.merchant) }));
  downloadCSV('spendscape-categorised.csv', ledgerCSV(labelled, EXPORT_COLUMNS));
}

// ---------- Landing page ----------

/** Nothing could be loaded: say so on the landing page, with the quarantined rows if there are any. */
function showNothingLoaded(run, fileCount) {
  state.run = state.results = null;
  state.table = { rows: [], total: 0 };
  state.quarantineAll = null;
  state.emptyRun = run;
  showNotice('');
  showPage('landing');
  delete html.dataset.engine;
  showLandingError(emptyImportMessage(run, fileCount));
  renderLandingRun();
  if (!$('#landing').contains(document.activeElement)) dz.focus({ preventScroll: true });
}

/** The run strip for a run, with every quarantined row once the user has asked for them. */
function stripFor(run) {
  return renderStrip(withQuarantine(run, state.quarantineAll), { mode: client.mode, onShowQuarantine: showAllQuarantined });
}

/** The receipt of an import that loaded nothing: the dashboard's receipt without the ledger facts. */
function renderLandingRun() {
  const box = $('#landingRun');
  const run = state.emptyRun;
  if (!run?.quarantine?.total) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  const strip = stripFor(run);
  const receipt = strip.querySelector('.run-receipt');
  receipt?.querySelector('.run-ledger')?.remove();
  box.replaceChildren(receipt ?? strip);
  box.hidden = false;
}

// ---------- Dashboard ----------

function render() {
  if (!state.results) return;
  const { summary, monthly, byCategory, topMerchants, daily, recurring, anomalies, insights, footers } = state.results;

  renderRun();
  renderKpis(summary, recurring);
  renderRange(footers);
  renderForecast(state.results.forecast);
  renderPlan();
  renderBars();

  const ring = donut({ entries: byCategory, colors: COLORS, fmt: fmtMoney, centerLabel: 'total spent' });
  fitDonutTotal(ring, fmtMoney(byCategory.reduce((sum, [, amount]) => sum + amount, 0), 'compact'));
  const merchants = barList(topMerchants, { colors: COLORS, fmt: fmtMoney, label: m => merchantName(m.merchant) });
  $('#donutChart').replaceChildren(ring);
  $('#merchants').replaceChildren(merchants);
  wireDonutTraces(ring, byCategory);
  wireMerchantTraces(merchants, topMerchants);
  renderUpstream(state.results.upstream);
  renderCalendar(daily, summary);

  renderInsights(insights, insightMerchants(state.results));
  renderRecurring(recurring, summary.to);
  renderAnomalies(anomalies);
  renderCategoryFilter();
  $('#learnStatus').textContent = learningText(state.run.learning);
  refreshTransactions();
}

// The width, in px, the monthly bars were last drawn for (see barsWidth in charts.js).
let barsDrawnFor = 0;

/**
 * The monthly bars, drawn for the width of their card. They are redrawn on their own when
 * that width changes (a rotated phone, a resized window, the two-column layout appearing).
 */
function renderBars() {
  const { monthly } = state.results;
  barsDrawnFor = barsWidth($('#monthlyChart').clientWidth);
  const bars = stackedBars({
    ...monthly, colors: COLORS, width: barsDrawnFor,
    fmt: fmtMoney, fmtTick: amount => fmtMoney(amount, 'tick'), labelFor: longMonth,
    // Past twelve months barLabels() prints the years itself.
    shortLabelFor: monthly.months.length > 12 ? shortMonth : monthLabels(monthly.months),
  });
  $('#monthlyChart').replaceChildren(bars);
  renderLegend(Object.keys(monthly.series));
  if (monthly.months.length) wireBarTraces(bars, monthly);
}

/**
 * The calendar has a fixed cell size, so a long history is wider than its card and scrolls
 * sideways. A redraw of the same period (a currency or category change) keeps the scroll
 * position; a new period starts at its newest days.
 */
function renderCalendar(daily, summary) {
  const box = $('#heatmap');
  const before = { width: box.scrollWidth, left: box.scrollLeft, drawn: box.childElementCount > 0 };
  const from = calendarFrom(summary);
  $('#rhythmNote').textContent = from === summary.from ? '' : `Only the last ${CALENDAR_YEARS} years · `;
  const heat = calendarHeatmap({ daily, from, to: summary.to, fmt: fmtMoney });
  box.replaceChildren(heat);
  wireCalendarTraces(heat, daily);
  if (before.drawn && box.scrollWidth === before.width) box.scrollLeft = before.left;
  else showNewestDays();
}

/**
 * The first day the calendar draws. Every day is a mark of its own, and the engine accepts dates
 * from 1900 to 2199: one mistyped year would be 60,000 marks and freeze the page at every redraw.
 */
function calendarFrom({ from, to }) {
  const oldest = `${Number(to.slice(0, 4)) - CALENDAR_YEARS}${to.slice(4)}`;
  if (from >= oldest) return from;
  return oldest.replace(/-02-29$/, '-03-01');   // that year may have no 29 February
}

function showNewestDays() {
  const box = $('#heatmap');
  box.scrollLeft = box.scrollWidth;
}

/** The run strip: what the pipeline did to the files; it expands into the import receipt. */
function renderRun() {
  $('#period').replaceChildren(stripFor(state.run));
}

/** The ridge chart is drawn from the monthly rollup footers only; a month opens the rows its footer summarises. */
function renderRange(footers) {
  const byMonth = new Map(footers.map(f => [f.month, f]));
  $('#range').replaceChildren(rangeChart({
    footers, fmt: fmtMoney, labelFor: longMonth,
    shortLabelFor: footers.length > 12 ? shortMonth : monthLabels(footers.map(f => f.month)),   // the years: rangeLabel()
    onSelect: (month, label) => trace(monthTrace(month, byMonth.get(month)), label),
  }));
}

/**
 * The forecast card: tiles, the replay chart and its sentences (src/ui/forecast.js). Every
 * forecast opens what it is made of, and every replayed month the rows that were really spent.
 */
function renderForecast(forecast) {
  const view = forecastView(forecast, { fmt: fmtMoney, shortLabel: shortMonth });
  const { statement } = state.results;
  const day = statement && (view.ok || statement.source === 'you') ? dayLine(statement, { today: localDay(new Date()), onDay: changeDay }) : null;
  const { node, marks } = forecastCard(view, { traceButton, day });
  $('#forecastAsOf').textContent = view.ok ? view.headline : '';
  $('#forecast').replaceChildren(node);
  traceMarks(node.querySelector('.fc-chart'), marks, mark => view.chart.columns[mark.dataset.index].trace, linearMove);
}

/**
 * The Plan ahead card (src/ui/plan.js). Its futures are asked for when the dashboard is on screen, so that no import waits
 * for them, and its record after that. A card that is already there stands until the new one has its figures; the
 * engine keeps a plan while the rows and the day stand, so a redraw for a currency or a category asks for nothing new.
 */
async function renderPlan() {
  const current = latest('plan');
  try {
    // The change that was being tried may be about a bill this ledger no longer has: then the plan has no \`changed\`.
    const plan = await client.plan(state.question.change);
    if (!current()) return;
    if (plan.status === 'ok' && !plan.changed) state.question.change = null;
    const card = planCard(plan, { fmt: fmtMoney, daily: state.results.daily, traceButton, traceMarks: planMarks, onChange: tryChange, state: state.question, shortLabel: shortMonth });
    $('#planAsOf').textContent = plan.status === 'ok' ? `${plan.paths.toLocaleString()} simulated futures from ${dayName(plan.asOf)} · “likely” means 8 times in 10` : '';
    $('#plan').replaceChildren(card.node);
    if (plan.status !== 'ok') return;
    plannedOn = card;
    const record = await client.planRecord();
    if (current() || plannedOn === card) card.setRecord(record);
  } catch (err) {
    if (current()) $('#plan').replaceChildren(h('p', 'fc-none', `The plan could not be made: ${err.message}`));
  }
}
/** @type {ReturnType<typeof planCard> | null} the card on screen */
let plannedOn = null;

/** One bill changed in the card: the same futures again, drawn into the card that asked. */
async function tryChange(change) {
  const current = latest('plan'), card = plannedOn;
  try {
    const plan = await client.plan(change);
    if (current() && card === plannedOn && plan.status === 'ok') card?.setPlan(plan);
  } catch (err) {
    if (current()) showNotice(`Could not try that change: ${err.message}`);
  }
}

/** The month ends of the fan as one tab stop with arrow keys, like every chart. */
const planMarks = (root, marks, spec) => traceMarks(root, marks, spec, linearMove);

/** The Upstream card (src/ui/upstream.js). A redraw gives the focus back to the control that was used. */
function renderUpstream(upstream) {
  const box = $('#upstream');
  const focused = /** @type {HTMLElement | null} */ (box.contains(document.activeElement) ? document.activeElement : null)?.dataset.k;
  const view = upstreamView(upstream, { fmt: fmtMoney, corrections: state.companies, companies: state.snapshot?.companies, demo: state.tokyo !== null, today: new Date().toISOString().slice(0, 10) });
  $('#upstreamCard').hidden = !upstream;
  $('#upstreamAsOf').textContent = view.asOf ? `annual reports filed up to ${view.asOf}` : '';
  $('#tokyoNote').hidden = !state.tokyo;
  box.replaceChildren(upstreamCard(view, { traceButton, onCorrect: correctCompany }));
  if (focused === undefined) return;
  const again = [...box.querySelectorAll('[data-k]')].find(node => /** @type {HTMLElement} */ (node).dataset.k === focused && node.checkVisibility());
  // The question that was answered is gone: the card takes the focus instead of the top of the page.
  /** @type {HTMLElement} */ (again ?? box).focus({ preventScroll: true });
}

function renderKpis(summary, recurring) {
  $('#kpis').replaceChildren(...kpiCards(summary, recurring, fmtMoney).map(k => {
    // A value that is a sum of rows is a button that opens them; a formula is plain text.
    const value = k.trace ? traceButton(k.value, k.label, () => k.trace) : k.value;
    return h('div', 'kpi',
      h('div', 'kpi-label', k.label),
      h('div', `kpi-value ${k.tone ?? ''}`, value),
      h('div', 'kpi-sub', k.sub));
  }));
  fitFigures([...document.querySelectorAll('#kpis .kpi-value')]);
}

/** The dot in a category's colour, beside its name in the legend and in the tables. */
function swatch(category) {
  const dot = h('i');
  dot.style.background = COLORS[category];
  return dot;
}

function renderLegend(categories) {
  $('#legend').replaceChildren(...categories.map(category => {
    const b = h('button', '', swatch(category), category);
    b.type = 'button';
    b.addEventListener('mouseenter', () => highlight(category));
    b.addEventListener('focus', () => highlight(category));
    b.addEventListener('mouseleave', () => highlight(null));
    b.addEventListener('blur', () => highlight(null));
    b.addEventListener('click', () => {
      $('#catFilter').value = category;
      loadTransactions();
      // The whole card, so its title and the filter that was just set are in view; the card's
      // scroll-margin-top keeps it clear of the sticky top bar.
      const behavior = reducedMotion.matches ? 'auto' : 'smooth';
      $('#txTable').closest('.card').scrollIntoView({ behavior, block: 'start' });
    });
    return b;
  }));
}

/** Dim every chart mark that is not of this category (null: dim nothing). */
function highlight(category) {
  document.querySelectorAll('.chart').forEach(svg => {
    svg.classList.toggle('dim', !!category);
    svg.querySelectorAll('[data-cat]').forEach(n => n.classList.toggle('hl', /** @type {HTMLElement | SVGElement} */ (n).dataset.cat === category));
  });
}

function renderInsights(insights, merchants) {
  const items = insights.map(insight => h('li', insight.tone, insightText(insight.text, merchants)));
  const none = h('li', 'empty',
    'Nothing to point out yet. Insights need income, recurring charges or a few months of spending.');
  $('#insights').replaceChildren(...(items.length ? items : [none]));
}

function renderCategoryFilter() {
  const select = $('#catFilter');
  const current = select.value;
  const used = state.results.usedCategories;
  select.replaceChildren(new Option('All categories', ''), ...used.map(c => new Option(c, c)));
  select.value = used.includes(current) ? current : '';
}

// ---------- Tables ----------

/**
 * A table cell. `label` names the cell on a phone, where the stylesheet stacks each row and the
 * column headings are not on screen (it is printed before the value from data-label).
 */
function cell(content, cls, label) {
  const td = h('td', cls, content);
  if (label) td.dataset.label = label;
  return td;
}

/** A header row. A column name that starts with # is a number column (right-aligned). */
function header(...columns) {
  return h('tr', '', ...columns.map(name => h('th', name.startsWith('#') ? 'num' : '', name.replace(/^#/, ''))));
}

const row = (...cells) => h('tr', '', ...cells);
const pill = category => h('span', 'pill', swatch(category), category);
const badge = (text, cls = '') => h('span', `badge ${cls}`, text);

function emptyRow(table, msg, columnCount) {
  const td = cell(msg, 'empty');
  td.colSpan = columnCount;
  table.append(row(td));
}

/** A description cell: cut off with an ellipsis when it is long, so the title keeps all of it. */
function descriptionCell(description) {
  const td = cell(descriptionText(description), 'desc');
  td.title = description;
  td.dir = 'auto';   // Arabic and Hebrew descriptions align and read right to left
  return td;
}

/**
 * The stylesheet stacks the rows of these tables on narrow screens, which drops the implicit
 * table semantics in some browsers; the explicit roles keep them.
 */
function setTableRoles(table) {
  table.setAttribute('role', 'table');
  for (const tr of table.rows) {
    tr.setAttribute('role', 'row');
    for (const c of tr.cells) c.setAttribute('role', c.tagName === 'TH' ? 'columnheader' : 'cell');
  }
}

/** Stopped, a price rise, or how regular the charge has been, in that order of importance. */
function recurringStatus(r) {
  if (!r.active) return badge('stopped', 'off');
  if (r.priceChange > 0) return badge(`▲ ${fmtMoney(r.priceChange)}`, 'up');
  return badge(regularityText(r));
}

function renderRecurring(list, today) {
  const table = $('#recurring');
  table.replaceChildren(header('Merchant', 'Category', 'Cadence', '#Charge', '#Per year', 'Next expected', 'Status'));
  $('#recurringTotal').textContent = '';
  if (!list.length) emptyRow(table, 'No recurring charges detected.', 7);
  for (const r of list) {
    const name = merchantName(r.merchant);
    const charge = traceButton(fmtMoney(r.amount), `${name}, ${r.cadence}`, () => recurringTrace(r));
    table.append(row(
      cell(name, 'stack-title'),
      cell(pill(r.category), 'stack-meta'),
      cell(r.cadence, 'stack-meta'),
      cell(charge, 'num stack-figure'),
      cell(fmtMoney(r.annualCost), 'num stack-meta', 'Per year'),
      cell(nextText(r, today), 'nowrap stack-meta', 'Next expected'),
      cell(recurringStatus(r), 'stack-meta'),
    ));
  }
  setTableRoles(table);
  const active = list.filter(r => r.active);
  if (!active.length) return;
  const perMonth = active.reduce((sum, r) => sum + r.annualCost / 12, 0);
  $('#recurringTotal').textContent = `${fmtMoney(perMonth, 'rounded')} / month across ${active.length} active`;
}

function renderAnomalies(list) {
  const table = $('#anomalies');
  table.replaceChildren(header('Date', 'Description', 'Category', '#Amount', '#Typical', '#Multiple'));
  $('#anomaliesNote').textContent = list.length > ANOMALIES ? `The ${ANOMALIES} most unusual of ${countText(list.length)} · ` : '';
  if (!list.length) emptyRow(table, 'Nothing unusual. A charge is judged once its merchant, or its category, has five charges to compare it with.', 6);
  for (const a of list.slice(0, ANOMALIES)) {
    const label = `${descriptionText(a.description)}, ${a.date}`;
    const amount = traceButton(fmtMoney(-a.amount), label, () => anomalyTrace(a, fmtMoney));
    const description = descriptionCell(a.description);
    description.classList.add('stack-title');
    table.append(row(
      cell(a.date, 'nowrap stack-meta'),
      description,
      cell(pill(a.category), 'stack-meta'),
      cell(amount, 'num stack-figure'),
      cell(fmtMoney(a.typical), 'num stack-meta', 'Typical'),
      cell(`${a.multiple}×`, 'num stack-meta', 'Multiple'),
    ));
  }
  setTableRoles(table);
}

// ---------- Transactions: pages of rows fetched from the engine ----------

function tableQuery() {
  const query = {};
  const search = $('#search').value.trim();
  if ($('#catFilter').value) query.category = $('#catFilter').value;
  if (search) query.search = search;
  return query;
}

/** Fetch rows [offset, offset + limit) of the current filter, newest first. */
async function fetchTable(offset, limit) {
  const current = latest('table');
  state.tableBusy = true;
  let page;
  try {
    page = await client.rows(tableQuery(), { offset, limit, order: 'desc' });
  } catch (err) {
    if (current()) showNotice(`Could not read the transactions: ${err.message}`);
    return;
  } finally {
    if (current()) state.tableBusy = false;
  }
  if (!current()) return;   // a newer search, filter or reset overtook this one
  state.table = { rows: offset ? [...state.table.rows, ...page.rows] : page.rows, total: page.total };
  drawTransactions();
}

/** New search or filter: back to the first page. */
const loadTransactions = () => fetchTable(0, PAGE);
/** Same filter, new data (a category changed, a file was added): keep as many rows as were showing. */
const refreshTransactions = () => fetchTable(0, Math.max(PAGE, state.table.rows.length));
/** The next page of what is showing. While another answer is on its way, the rows showing are about
 *  to be replaced, and a page added to them would belong to another search or another ledger. */
const moreTransactions = () => { if (!state.tableBusy) fetchTable(state.table.rows.length, PAGE); };

function categorySelect(t) {
  const select = h('select');
  select.autocomplete = 'off';   // see index.html: nothing of a row goes into the browser's session file
  select.setAttribute('aria-label', `Category for ${descriptionText(t.description)}`);
  select.dataset.id = t.id;
  select.append(...CATEGORY_NAMES.map(c => new Option(c, c)));
  // A merchant that carries a correction can be handed back to the keyword rules.
  if (Object.hasOwn(state.overrides, t.merchant)) select.append(new Option('Automatic (undo)', AUTOMATIC));
  select.value = t.category;
  select.addEventListener('change', () => {
    changeCategory(t.merchant, select.value === AUTOMATIC ? null : select.value);
  });
  return select;
}

/** Beside a category the engine learned: opens the reasons. */
function learnedButton(t) {
  const b = button('learned', 'learned-btn', () => showLearned(t.id, b));
  b.dataset.id = t.id;
  b.title = 'This category follows your corrections of similar merchants. Show why.';
  b.setAttribute('aria-label', `${t.category} was learned from your corrections, for ${descriptionText(t.description)}. Show why.`);
  return b;
}

async function showLearned(id, opener) {
  const drawn = seq.drawn, era = seq.epoch;
  let why;
  try { why = await client.explain(id); } catch (err) { return showNotice(`Could not explain that category: ${err.message}`); }
  // An import in the meantime has given the id to another row, a correction another category.
  if (drawn !== seq.drawn || era !== seq.epoch || why?.by !== 'learned') return;
  const extra = explanation(why, {
    categories: CATEGORY_NAMES, swatch,
    onChoose(category) {
      closeTrace();
      // The button that opened the sheet goes when the row is drawn again; its select stays.
      /** @type {HTMLSelectElement | null} */ (document.querySelector(`#txTable select[data-id="${id}"]`))?.focus();
      changeCategory(why.row.merchant, category);
    },
  });
  trace({ ...learnedTrace(why), extra }, opener);
}

function transactionRow(t) {
  return row(
    cell(t.date, 'nowrap'),
    descriptionCell(t.description),
    cell(t.learned ? h('span', 'learned-cell', categorySelect(t), learnedButton(t)) : categorySelect(t)),
    cell(fmtMoney(t.amount), `num ${t.amount > 0 ? 'pos' : ''}`),
  );
}

/**
 * After a redraw: the focus goes back to the select of row `id`. A corrected row may have left the
 * category that is filtered for; then the row now in its place takes the focus, and not that row's
 * select, where the next arrow key would correct a merchant nobody meant.
 */
function focusRow(table, id, index) {
  const select = table.querySelector(`select[data-id="${id}"]`);
  if (select) return select.focus();
  const neighbour = table.rows[Math.min(index, table.rows.length - 1)];
  neighbour.tabIndex = -1;
  neighbour.focus();
}

function drawTransactions() {
  const { rows, total } = state.table;
  const table = $('#txTable');
  const more = $('#moreBtn');
  // Redrawing replaces the select the user just changed; put the keyboard focus back on its row.
  const focused = /** @type {HTMLElement | null} */ (document.activeElement?.closest?.('#txTable [data-id]'));
  const focusedId = focused?.dataset.id, focusedRow = focused?.closest('tr').rowIndex;
  const moreHadFocus = document.activeElement === more;
  const rowsBefore = table.querySelectorAll('select').length;
  table.replaceChildren(header('Date', 'Description', 'Category', '#Amount'));
  if (!rows.length) emptyRow(table, 'No matching transactions.', 4);
  for (const t of rows) table.append(transactionRow(t));
  setTableRoles(table);
  more.hidden = total <= rows.length;
  const selects = table.querySelectorAll('select');
  if (focusedId != null) focusRow(table, focusedId, focusedRow);
  // "Show more" has just loaded the last page and gone: the focus moves to the first row it
  // added, instead of dropping to the top of the page.
  else if (moreHadFocus && more.hidden) (selects[rowsBefore] ?? selects[selects.length - 1])?.focus();
}

// ---------- Trace triggers: every sum on the page can show the rows behind it ----------

/** `opener` is the control that was used: it gets the focus back when the sheet closes. */
function trace(spec, opener) {
  openTrace(spec, {
    fetchRows: (query, page) => client.rows(query, page),
    fmtMoney, opener,
    totalRows: state.results.summary.count,
  });
}

/**
 * A number as a real button: the dotted underline says "there are rows behind this".
 * `spec` is a function, so the trace is built from the data on screen at the time of the click.
 */
function traceButton(text, label, spec) {
  const b = button(text, 'trace-btn', () => trace(spec(), b));
  b.setAttribute('aria-label', triggerLabel(label, b.textContent));
  return b;
}

/** Stacked bars: one segment = one category in one month. */
function wireBarTraces(bars, monthly) {
  const segments = [...bars.querySelectorAll('rect[data-cat][data-month]')];
  const positions = segments.map(r => ({ cat: r.dataset.cat, month: r.dataset.month }));
  traceMarks(bars, segments,
    r => segmentTrace(r.dataset.cat, r.dataset.month, monthly),
    (i, key) => stackMove(positions, monthly.months, i, key));
}

/** Donut: one slice = one category over the whole period. */
function wireDonutTraces(ring, byCategory) {
  const totals = new Map(byCategory);
  const slices = [...ring.querySelectorAll('path[data-cat]')];
  traceMarks(ring, slices, p => categoryTrace(p.dataset.cat, totals.get(p.dataset.cat)), linearMove);
}

/** Top merchants: the amount is the button; clicking anywhere on the line works too. */
function wireMerchantTraces(list, topMerchants) {
  const byKey = new Map(topMerchants.map(m => [m.merchant, m]));
  for (const li of list.querySelectorAll('li')) {
    const merchant = byKey.get(li.dataset.merchant);
    const spec = () => merchantTrace(merchant);
    const value = li.querySelector('.barlist-value');
    const figure = traceButton(value.textContent, merchantName(merchant.merchant), spec);
    // The click would also reach the line's own listener below and open the sheet twice.
    figure.addEventListener('click', e => e.stopPropagation());
    value.replaceChildren(figure);
    li.classList.add('trace-mark');
    li.addEventListener('click', () => trace(spec(), figure));
  }
}

/** Calendar: one cell = one day. */
function wireCalendarTraces(heat, daily) {
  const days = [...heat.querySelectorAll('rect[data-date]')];
  traceMarks(heat, days, r => dayTrace(r.dataset.date, daily), calendarMove);
}

// ---------- Keyboard: each chart is one tab stop ----------

/**
 * Chart marks become triggers: role="button", Enter/Space or a click opens the trace.
 * Each chart is ONE tab stop (a year of heatmap days would otherwise be 365 of them before
 * the next card); `move(i, key)` says where an arrow key goes from mark i.
 */
function traceMarks(root, marks, spec, move) {
  if (!marks.length) return;
  root.setAttribute('role', 'group');   // role="img" would hide the marks from assistive tech
  const go = (from, to) => {
    if (to == null || to === from || !marks[to]) return;
    marks[from].setAttribute('tabindex', '-1');
    marks[to].setAttribute('tabindex', '0');
    marks[to].focus();
  };
  // What a key does on mark i; undefined for keys that are left to the browser (Tab, Esc…).
  const actionFor = (i, mark, key) => {
    if (key === 'Enter' || key === ' ') return () => trace(spec(mark), mark);
    if (key === 'Home') return () => go(i, 0);
    if (key === 'End') return () => go(i, marks.length - 1);
    if (key.startsWith('Arrow')) return () => go(i, move(i, key));
    return undefined;
  };
  marks.forEach((mark, i) => {
    mark.classList.add('trace-mark');
    mark.setAttribute('role', 'button');
    mark.setAttribute('tabindex', i ? '-1' : '0');
    // A mark that shows text (a month under a forecast column) keeps it as the start of its
    // name and adds the rest unseen; a mark that is only a shape is named outright.
    const name = `${mark.dataset.tip}. Show the rows behind this number.`;
    if (mark instanceof HTMLElement && mark.textContent.trim() !== '') mark.append(unseen(name));
    else mark.setAttribute('aria-label', name);
    mark.addEventListener('click', () => trace(spec(mark), mark));
    mark.addEventListener('keydown', e => {
      const action = actionFor(i, mark, e.key);
      if (!action) return;
      e.preventDefault();   // arrows and Space would scroll the page
      action();
    });
  });
}

/** The dropzone is a label, not a button: Enter and Space have to open the file dialog by hand. */
function onDropzoneKey(e) {
  if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== dz) return;
  e.preventDefault();
  if (!state.busy) $('#fileInput').click();
}

// ---------- Events and start-up ----------

const hasFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files');

$('#fileInput').addEventListener('change', e => {
  load(e.target.files);
  e.target.value = '';   // choosing the same file again must fire "change" again
});
dz.addEventListener('keydown', onDropzoneKey);
for (const type of ['dragenter', 'dragover']) {
  dz.addEventListener(type, e => { if (hasFiles(e)) dz.classList.add('drag'); });
}
for (const type of ['dragleave', 'drop']) {
  dz.addEventListener(type, () => dz.classList.remove('drag'));
}

// Files dragged over the page are always taken by the page: left alone, the browser would
// leave Spendscape and open the CSV instead. A drop anywhere imports the files, on the landing
// page as on the dashboard (where they are added to the ledger). The dropzone has no drop
// handler of its own for that reason: the event reaches this one, and two would import twice.
for (const type of ['dragenter', 'dragover']) {
  document.addEventListener(type, e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    html.classList.add('dropping');
  });
}
document.addEventListener('dragleave', e => {
  if (!e.relatedTarget) html.classList.remove('dropping');   // the drag left the window
});
document.addEventListener('drop', e => {
  html.classList.remove('dropping');
  if (!hasFiles(e)) return;
  e.preventDefault();
  load(e.dataTransfer.files);
});

addBtn.addEventListener('click', () => $('#fileInput').click());
$('#sampleBtn').addEventListener('click', () => load(generateDemoFiles()));
$('#tokyoBtn').addEventListener('click', openTokyo);
// With the vault open, "New file" deletes the kept files too, so it asks first.
$('#resetBtn').addEventListener('click', async e => { if (await vault.mayStartOver(e.currentTarget)) startOver(); });
$('#exportBtn').addEventListener('click', exportAll);
$('#currency').addEventListener('change', e => changeCurrency(e.target.value));
$('#learning').addEventListener('change', e => changeLearning(e.target.checked));
$('#search').addEventListener('input', loadTransactions);
$('#catFilter').addEventListener('change', loadTransactions);
$('#moreBtn').addEventListener('click', moreTransactions);

installTooltip($('#tooltip'));

// The monthly bars are drawn for the width of their card; when that changes they are drawn again.
// Not inside the observer's own callback: the new chart has another height, which the observer
// would have to report in the same frame, and WebKit raises "ResizeObserver loop completed with
// undelivered notifications" as a page error when "New file" is followed at once by an import.
new ResizeObserver(() => {
  requestAnimationFrame(() => {
    if (state.results && barsWidth($('#monthlyChart').clientWidth) !== barsDrawnFor) renderBars();
  });
}).observe($('#monthlyChart'));

// The notice sticks under the top bar, whose height depends on the screen and on wrapping.
const topbar = $('.topbar');
new ResizeObserver(() => {
  html.style.setProperty('--topbar-height', `${topbar.offsetHeight}px`);
}).observe(topbar);

// A stored currency is used only if the selector offers it: storage can hold anything.
const offeredCurrencies = [...$('#currency').options].map(option => option.value);
$('#currency').value = validCurrency(store.get('spendscape.currency'), offeredCurrencies);
setCurrency($('#currency').value);
// The engine formats insight sentences itself, and applies saved corrections to every import,
// so it is told both before the first file arrives.
client.setCurrency($('#currency').value).catch(() => {});
client.setOverrides(state.overrides).catch(() => {});
if (Object.keys(state.companies).length) client.setCompanies(companyCodes(state.companies)).catch(() => {});
$('#learning').checked = storedLearning(store.get(LEARNING));
if (!$('#learning').checked) client.setLearning(false).catch(() => {});

// Keeping the ledger between visits is opt-in and encrypted; the module owns its own controls.
const vault = installVault({
  line: $('#keep'), landing: $('#vaultLanding'), links: $('#vaultLinks'),
  host: {
    // While the Tokyo demo is open these are your own, not the demo's, with a mark that the files are the demo:
    // without it a kept demo came back in your currency, uncategorised, and no longer said to be made up.
    // `companies` and `day` are left out while there is nothing to keep.
    settings() {
      const { currency, overrides, companies } = state.tokyo ?? { currency: $('#currency').value, overrides: state.overrides, companies: state.companies };
      return { currency, overrides, learning: $('#learning').checked, ...(Object.keys(companies).length && { companies }), ...(state.day && { day: state.day }), ...(state.tokyo && { demo: 'tokyo' }) };
    },
    restore,
    hasLedger: () => state.run !== null,
    importing: () => (state.busy ? importing : null),
    notify: showNotice,
    scratchEngine: () => createClient({ forceSync }),
  },
});

// Deep link: ?demo opens straight into the sample dashboard, ?demo=tokyo into the one in yen.
if (params.get('demo') === 'tokyo') openTokyo();
else if (params.has('demo')) load(generateDemoFiles());
