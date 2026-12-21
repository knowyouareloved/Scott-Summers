// Install-free browser smoke test: `node tests/browser.mjs` (Node 22+, no npm packages).
//
// It serves the repo under /spendscape/ exactly like GitHub Pages does, launches a headless
// Chrome it finds on the machine, and drives it over the DevTools protocol with Node's built-in
// WebSocket. It is the only test that reaches src/worker.js, src/client.js and src/app.js.
//
//   CHROME_BIN=/path/to/chrome   use this browser
//   SMOKE_OPTIONAL=1             exit 0 with a message when no browser is found (default: fail)

import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { readFile, mkdtemp, rm, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREFIX = '/spendscape/';
const TIMEOUT = 20_000;

// ---------- static server (repo root under /spendscape/, nothing else) ----------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.csv': 'text/csv; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function startServer() {
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    const send = (code, body, type = 'text/plain') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    // Browsers ask the site root for /favicon.ico on pages without an icon link (tests/index.html).
    // That root belongs to the host, not to this repo, so answer "no icon" instead of logging a 404.
    if (pathname === '/favicon.ico') return send(204, '');
    if (!pathname.startsWith(PREFIX)) return send(404, 'not found');
    let rel = decodeURIComponent(pathname.slice(PREFIX.length));
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(ROOT, rel);
    // Never serve outside the repo or from .git.
    if (!file.startsWith(ROOT + path.sep) || rel.split('/').some(part => part.startsWith('.'))) return send(404, 'not found');
    try {
      send(200, await readFile(file), MIME[path.extname(file)] ?? 'application/octet-stream');
    } catch {
      send(404, 'not found');
    }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---------- find and launch a browser ----------

async function findChrome() {
  const candidates = [];
  if (process.env.CHROME_BIN) candidates.push(process.env.CHROME_BIN);
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const found = spawnSync('which', [name], { encoding: 'utf8' });
    if (found.status === 0 && found.stdout.trim()) candidates.push(found.stdout.trim());
  }
  // Playwright's downloaded builds, newest first.
  for (const dir of ['/opt/pw-browsers', path.join(homedir(), '.cache', 'ms-playwright')]) {
    let entries = [];
    try { entries = await readdir(dir); } catch { continue; }
    for (const entry of entries.filter(e => /^chromium(_headless_shell)?-\d+$/.test(e)).sort().reverse()) {
      for (const bin of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']) {
        candidates.push(path.join(dir, entry, bin));
      }
    }
  }
  return candidates.find(c => existsSync(c)) ?? null;
}

async function launch(bin, profileDir) {
  const chrome = spawn(bin, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`browser did not print a DevTools address within ${TIMEOUT} ms:\n${stderr}`)), TIMEOUT);
    chrome.stderr.on('data', chunk => {
      stderr += chunk;
      const m = stderr.match(/ws:\/\/\S+/);
      if (m) { clearTimeout(timer); resolve(m[0]); }
    });
    chrome.on('exit', code => { clearTimeout(timer); reject(new Error(`browser exited early (code ${code}):\n${stderr}`)); });
  });
  return { chrome, wsUrl };
}

// ---------- minimal DevTools protocol client ----------

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', () => reject(new Error('could not connect to the browser')), { once: true }); });
  let nextId = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener('message', e => {
    const msg = JSON.parse(e.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (!p) return;
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`)); else p.resolve(msg.result);
    } else {
      for (const fn of listeners) fn(msg);
    }
  });
  return {
    send(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        pending.set(id, { resolve, reject, method });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    close() { ws.close(); },
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Open a fresh tab on `url` and record everything the page (and any worker it starts) does:
 * console errors, uncaught exceptions, every network request, every worker started.
 */
async function openPage(cdp, url, origin, { init } = {}) {
  // A private context per page: no localStorage (saved overrides, currency) leaks between checks.
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const errors = [], requests = [], workers = [];
  const sessions = new Set([sessionId]);

  const off = cdp.on(msg => {
    if (!sessions.has(msg.sessionId)) return;
    const p = msg.params;
    switch (msg.method) {
      case 'Runtime.exceptionThrown':
        errors.push(`uncaught: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
        break;
      case 'Runtime.consoleAPICalled':
        if (p.type === 'error' || p.type === 'assert') errors.push(`console.${p.type}: ${p.args.map(a => a.value ?? a.description ?? a.type).join(' ')}`);
        break;
      case 'Log.entryAdded':
        if (p.entry.level === 'error') errors.push(`log: ${p.entry.text}${p.entry.url ? ` (${p.entry.url})` : ''}`);
        break;
      case 'Network.requestWillBeSent':
        requests.push(p.request.url);
        break;
      case 'Target.attachedToTarget': {
        // A worker started: watch it too, then let it run.
        const child = p.sessionId;
        sessions.add(child);
        workers.push(p.targetInfo.url);
        Promise.all([
          cdp.send('Runtime.enable', {}, child),
          cdp.send('Network.enable', {}, child).catch(() => {}),
        ]).then(() => cdp.send('Runtime.runIfWaitingForDebugger', {}, child)).catch(() => {});
        break;
      }
    }
  });

  for (const domain of ['Runtime', 'Page', 'Network', 'Log']) await cdp.send(`${domain}.enable`, {}, sessionId);
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId);
  // `init` runs in the page before any of its scripts: the way to plant stored settings.
  if (init) await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: init }, sessionId);
  await cdp.send('Page.navigate', { url }, sessionId);

  const evaluate = async expression => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (exceptionDetails) throw new Error(`evaluate failed: ${exceptionDetails.exception?.description ?? exceptionDetails.text}\n  ${expression}`);
    return result.value;
  };
  return {
    errors, requests, workers, evaluate,
    send: (method, params = {}) => cdp.send(method, params, sessionId),
    /** Poll until the expression is truthy; returns its value. */
    async waitFor(expression, what = expression, timeout = TIMEOUT) {
      const deadline = Date.now() + timeout;
      for (;;) {
        const value = await evaluate(expression).catch(() => undefined);
        if (value) return value;
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}${errors.length ? `\n  page errors: ${errors.join('\n  ')}` : ''}`);
        await sleep(40);
      }
    },
    offOrigin: () => requests.filter(u => !u.startsWith(origin + '/') && !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('about:')),
    async close() { off(); await cdp.send('Target.disposeBrowserContext', { browserContextId }); },
  };
}

// ---------- checks ----------

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? '✓' : '✗'} ${name}${!cond && detail ? `\n    ${detail}` : ''}`);
}

/** Checks every page must pass, whatever it shows. */
function checkClean(label, page) {
  check(`${label}: no uncaught exceptions or console errors`, page.errors.length === 0, page.errors.join('\n    '));
  const off = page.offOrigin();
  check(`${label}: no requests leave the local server (${page.requests.length} requests)`, off.length === 0, off.join('\n    '));
}

// What the engine says about the demo files when it runs here in Node: the page must agree.
async function nodeTruth() {
  const { createEngine } = await import('../src/engine/engine.js');
  const { generateDemoFiles, DEMO_EXPECTED } = await import('../src/demo.js');
  const engine = createEngine();
  const { run, results } = engine.ingest(generateDemoFiles());
  // The newest row is the first one in the transactions table; the test re-categorises it.
  const first = engine.rows({}, { offset: 0, limit: 1, order: 'desc' }).rows[0];
  const newCategory = first.category === 'Travel' ? 'Education' : 'Travel';
  const after = engine.setOverride(first.merchant, newCategory).results;
  return {
    expected: DEMO_EXPECTED, totals: run.totals, checksum: run.ledger.checksum,
    expenses: results.summary.expenses, footers: results.footers.length,
    override: { merchant: first.merchant, description: first.description, from: first.category, to: newCategory, donut: after.byCategory.map(([name]) => name) },
  };
}

const int = text => Number(String(text).replace(/[^\d-]/g, ''));
const TRACE_OPEN = `(() => { const d = document.querySelector('dialog.trace-sheet'); return !!d && d.open && d.querySelectorAll('.trace-rows li').length > 0 && d.querySelector('.trace-check').textContent.length > 0; })()`;
const TRACE_READ = `(() => { const d = document.querySelector('dialog.trace-sheet'); return {
  title: d.querySelector('.trace-title').textContent, code: d.querySelector('.trace-code').textContent, scan: d.querySelector('.trace-scan').textContent,
  check: d.querySelector('.trace-check').textContent, rows: d.querySelectorAll('.trace-rows li').length, source: d.querySelector('.trace-rows li .trace-src')?.textContent ?? '' }; })()`;
const TRACE_CLOSE = `document.querySelector('dialog.trace-sheet').close()`;
// Money as the page prints it (same Intl, same locale, default currency EUR).
const money = (n, digits) => `new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR', maximumFractionDigits: ${digits} }).format(${n})`;

async function checkDemo(cdp, origin, query, mode, truth) {
  const label = `?${query}`;
  const page = await openPage(cdp, `${origin}${PREFIX}?${query}`, origin);
  try {
    await page.waitFor(`!document.querySelector('#dashboard').hidden && document.querySelectorAll('#kpis .kpi-value').length >= 4 && document.querySelectorAll('#txTable tr').length > 1`, `${label}: the dashboard`);
    check(`${label}: dashboard is visible, landing is hidden`, await page.evaluate(`!document.querySelector('#dashboard').hidden && document.querySelector('#landing').hidden && !document.querySelector('#dashActions').hidden`));

    const kpis = await page.evaluate(`[...document.querySelectorAll('#kpis .kpi')].map(k => [k.querySelector('.kpi-label').textContent, k.querySelector('.kpi-value').textContent.trim()])`);
    check(`${label}: four KPIs with values (${kpis.map(k => k.join(' ')).join(' · ')})`, kpis.length === 4 && kpis.every(([, v]) => /\d/.test(v)));

    const filled = await page.evaluate(`({
      bars: document.querySelectorAll('#monthlyChart rect[data-cat]').length,
      slices: document.querySelectorAll('#donutChart path[data-cat]').length,
      merchants: document.querySelectorAll('#merchants li').length,
      insights: document.querySelectorAll('#insights li').length,
      recurring: document.querySelectorAll('#recurring tr').length,
      heat: document.querySelectorAll('#heatmap rect.heat').length,
      anomalies: document.querySelectorAll('#anomalies tr').length,
      tx: document.querySelectorAll('#txTable tr').length,
      legend: document.querySelectorAll('#legend button').length,
    })`);
    check(`${label}: every card has content (${Object.entries(filled).map(([k, v]) => `${k} ${v}`).join(', ')})`, Object.values(filled).every(v => v > 1));

    // Which engine path ran: the page says so, and the browser saw (or did not see) a worker start.
    const shown = await page.evaluate(`({ mode: document.documentElement.dataset.engine, strip: document.querySelector('#period .run-where')?.textContent ?? '' })`);
    const workerSeen = page.workers.some(u => u.endsWith('/src/worker.js'));
    check(`${label}: engine ran ${mode === 'worker' ? 'in a worker' : 'in-process'} (page says "${shown.mode}", strip says "${shown.strip}", workers started: ${page.workers.length})`,
      shown.mode === mode && workerSeen === (mode === 'worker') && shown.strip.includes(mode === 'worker' ? 'in a worker' : 'in-process'));

    // The run strip: the demo's receipt is known by construction (src/demo.js), and it must balance.
    const strip = await page.evaluate(`Object.fromEntries([...document.querySelectorAll('#period .run-identity [data-k]')].map(b => [b.dataset.k, b.textContent]))`);
    const counts = Object.fromEntries(Object.entries(strip).map(([k, v]) => [k, int(v)]));
    const want = truth.expected;
    check(`${label}: strip shows the demo's exact receipt (${counts.rowsRead} read = ${counts.loaded} loaded + ${counts.duplicates} duplicates + ${counts.quarantined} quarantined)`,
      ['rowsRead', 'loaded', 'duplicates', 'quarantined'].every(k => counts[k] === want[k]),
      `expected ${want.rowsRead} = ${want.loaded} + ${want.duplicates} + ${want.quarantined}`);
    const verdict = await page.evaluate(`document.querySelector('#period .run-verdict')?.className ?? ''`);
    check(`${label}: rows read = loaded + duplicates + quarantined on the page`,
      counts.rowsRead === counts.loaded + counts.duplicates + counts.quarantined && verdict.includes('run-verdict') && !verdict.includes('is-bad'));

    // The Spending KPI is the number the engine computes in Node for the same files.
    const spendingText = kpis.find(([name]) => name === 'Spending')?.[1];
    const expectedText = await page.evaluate(money(truth.expenses, 2));
    check(`${label}: Spending KPI ${spendingText} equals the engine's value in Node (${truth.expenses.toFixed(2)})`, spendingText === expectedText, `page ${spendingText}, expected ${expectedText}`);

    // Click the Spending KPI: the trace sheet opens with rows, and their sum reproduces it to the cent.
    await page.evaluate(`[...document.querySelectorAll('#kpis .kpi')].find(k => k.querySelector('.kpi-label').textContent === 'Spending').querySelector('button').click()`);
    await page.waitFor(TRACE_OPEN, `${label}: the trace sheet`);
    const trace = await page.evaluate(TRACE_READ);
    const exactSum = await page.evaluate(money(-truth.expenses, 2));
    check(`${label}: clicking the Spending KPI opens the trace with rows (${trace.rows} shown · ${trace.scan} · first from ${trace.source})`,
      trace.title === 'Spending' && trace.rows > 0 && /sum\(-amount\)/.test(trace.code) && /:\d+$/.test(trace.source));
    check(`${label}: the trace's rows sum to ${exactSum}, reproducing the KPI to the cent`, trace.check.startsWith('✓') && trace.check.includes(exactSum), trace.check);
    const headline = await page.evaluate(`document.querySelector('.trace-value').textContent`);
    check(`${label}: the trace's headline ${headline} is printed to the cent, like the check under it`, headline === await page.evaluate(money(truth.expenses, 2)), headline);

    // Close the sheet and reopen it in the same instant, before the dialog's (late) close event.
    // That event must not cancel the new trace: its rows load, and so does the next page.
    // (A real click focuses the button first; .click() alone does not.)
    await page.evaluate(`(() => {
      ${TRACE_CLOSE};
      const b = [...document.querySelectorAll('#kpis .kpi')].find(k => k.querySelector('.kpi-label').textContent === 'Spending').querySelector('button');
      b.focus();
      b.click();
    })()`);
    await page.waitFor(TRACE_OPEN, `${label}: the reopened trace`);
    await sleep(80); // longer than the close event takes to arrive
    await page.evaluate(`document.querySelector('.trace-more').click()`);
    const paged = await page.waitFor(`document.querySelectorAll('dialog.trace-sheet .trace-rows li').length === 100`, `${label}: the second page of the reopened trace`, 3000).catch(() => false);
    const reopened = await page.evaluate(`({ rows: document.querySelectorAll('dialog.trace-sheet .trace-rows li').length, status: document.querySelector('.trace-status').textContent, open: document.querySelector('dialog.trace-sheet').open })`);
    check(`${label}: a trace reopened in the same instant as it was closed keeps loading (${reopened.rows} rows after "Show more")`, paged && reopened.open, JSON.stringify(reopened));
    await page.evaluate(TRACE_CLOSE);
    await sleep(60);
    check(`${label}: closing the reopened trace hands focus back to the number that opened it`,
      await page.evaluate(`document.activeElement?.closest('.kpi')?.querySelector('.kpi-label').textContent === 'Spending'`));

    // The Range is drawn from the footers; a month's trace re-reads its rows and must agree.
    const ridges = await page.evaluate(`document.querySelectorAll('#range .range-ridge').length`);
    await page.evaluate(`document.querySelector('#range button.range-label').click()`);
    await page.waitFor(TRACE_OPEN, `${label}: the trace sheet for a month`);
    const monthTrace = await page.evaluate(TRACE_READ);
    check(`${label}: the Range draws ${ridges} ridges from ${truth.footers} footers, and a month's footer equals its rows (${monthTrace.title})`,
      ridges === truth.footers && monthTrace.check.startsWith('✓'), monthTrace.check);
    await page.evaluate(TRACE_CLOSE);
    await sleep(60); // the dialog's close event (which hands focus back) arrives a task later

    // Keyboard: each chart is one tab stop, and Enter on a focused mark opens its trace.
    const marks = await page.evaluate(`['#monthlyChart', '#donutChart', '#heatmap'].map(sel => ({
      marks: document.querySelectorAll(sel + ' [role="button"]').length, stops: document.querySelectorAll(sel + ' [tabindex="0"]').length }))`);
    await page.evaluate(`document.querySelector('#monthlyChart [tabindex="0"]').focus()`);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    const moved = await page.evaluate(`document.activeElement.dataset.tip ?? ''`);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await page.waitFor(TRACE_OPEN, `${label}: the trace sheet from the keyboard`);
    const keyTrace = await page.evaluate(TRACE_READ);
    check(`${label}: chart marks are keyboard reachable (one tab stop per chart, arrow keys move, Enter opened "${keyTrace.title}")`,
      marks.every(m => m.marks > 1 && m.stops === 1) && moved.length > 0 && keyTrace.check.startsWith('✓') && /category = '.+' and month = \d{4}-\d\d/.test(keyTrace.code),
      `${JSON.stringify(marks)} · focus after ArrowRight: "${moved}" · ${keyTrace.code} · ${keyTrace.check}`);
    await page.evaluate(TRACE_CLOSE);

    // Change one category: the dashboard is recomputed by the engine and matches Node.
    const o = truth.override;
    await page.evaluate(`(() => {
      const select = document.querySelector('#txTable select');
      select.value = ${JSON.stringify(o.to)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    // Wait on something only the engine's reply changes: the donut's slice order.
    await page.waitFor(`JSON.stringify([...document.querySelectorAll('#donutChart path[data-cat]')].map(p => p.dataset.cat)) === ${JSON.stringify(JSON.stringify(o.donut))}`, `${label}: the dashboard after a category change`, 5000).catch(() => {});
    const afterChange = await page.evaluate(`({
      donut: [...document.querySelectorAll('#donutChart path[data-cat]')].map(p => p.dataset.cat),
      saved: JSON.parse(localStorage.getItem('spendscape.overrides') ?? '{}'),
      notice: document.querySelector('#notice').hidden ? '' : document.querySelector('#notice').textContent,
      strip: Object.fromEntries([...document.querySelectorAll('#period .run-identity [data-k]')].map(b => [b.dataset.k, b.textContent])),
    })`);
    // The privacy note says what is stored; hold the page to it.
    const stored = await page.evaluate(`(async () => ({
      local: Object.keys(localStorage).sort(), session: Object.keys(sessionStorage),
      idb: indexedDB.databases ? (await indexedDB.databases()).length : 0, cookie: document.cookie,
    }))()`);
    check(`${label}: nothing is stored but category corrections and currency (${stored.local.join(', ')})`,
      stored.local.every(key => ['spendscape.overrides', 'spendscape.currency'].includes(key)) && stored.session.length === 0 && stored.idb === 0 && stored.cookie === '',
      JSON.stringify(stored));
    check(`${label}: changing "${o.description}" from ${o.from} to ${o.to} updates the dashboard like the engine in Node, and is remembered`,
      JSON.stringify(afterChange.donut) === JSON.stringify(o.donut) && afterChange.saved[o.merchant] === o.to && afterChange.notice === '' && int(afterChange.strip.loaded) === want.loaded,
      `donut ${afterChange.donut.join(',')} vs ${o.donut.join(',')} · saved ${JSON.stringify(afterChange.saved)} · notice "${afterChange.notice}"`);

    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

// The page's module script has run to its end, where it wires the file input: the status line
// under the run strip is drawn by the last thing it installs. (A fixed pause here lost the race
// on a busy machine, and a file chosen before the listener exists is never imported.)
const APP_READY = `!!document.querySelector('#keep .keep')`;

// Choose files the way the file input does, without touching the disk.
const chooseFiles = files => `(() => {
  const dt = new DataTransfer();
  for (const [name, text] of ${JSON.stringify(files)}) dt.items.add(new File([text], name, { type: 'text/csv' }));
  const input = document.querySelector('#fileInput');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`;
const PAGE_STATE = `({
  landing: !document.querySelector('#landing').hidden, dashboard: !document.querySelector('#dashboard').hidden,
  error: document.querySelector('#error').hidden ? '' : document.querySelector('#error .msg-text').textContent,
  notice: document.querySelector('#notice').hidden ? '' : document.querySelector('#notice .msg-text').textContent,
  receipt: document.querySelector('#landingRun').hidden ? '' : document.querySelector('#landingRun').textContent,
  quarantined: document.querySelectorAll('#landingRun .run-qtable tbody tr').length,
  loaded: document.querySelector('#period .run-identity [data-k="loaded"]')?.textContent ?? '',
  donut: document.querySelector('#donutChart .donut-total')?.textContent ?? '',
})`;

/** Files that load nothing, a failed file's name reused by a good one, a fast trace reopen, the export. */
async function checkEdgeCases(cdp, origin) {
  const label = 'edge cases';
  const page = await openPage(cdp, `${origin}${PREFIX}`, origin);
  const HEADER = 'Date,Description,Amount\n';
  try {
    await page.waitFor(`document.querySelector('#dropzone') && !document.querySelector('#landing').hidden && typeof document.querySelector('#fileInput').onchange !== 'undefined'`, `${label}: the landing page`);
    await page.waitFor(APP_READY, `${label}: the page's script`);

    // A header and nothing else: no dashboard of invented numbers, a message on the landing page.
    await page.evaluate(chooseFiles([['header_only.csv', HEADER]]));
    await page.waitFor(`!document.querySelector('#error').hidden`, `${label}: a message for the header-only file`);
    const headerOnly = await page.evaluate(PAGE_STATE);
    check(`${label}: a header-only file stays on the landing page and says so ("${headerOnly.error}")`,
      headerOnly.landing && !headerOnly.dashboard && /No rows could be loaded from header_only\.csv/.test(headerOnly.error) && headerOnly.receipt === '' && headerOnly.donut === '', JSON.stringify(headerOnly));

    // Every row quarantined: still no dashboard, and the rows are shown with their reasons.
    await page.evaluate(chooseFiles([['all_bad.csv', `${HEADER}2026-02-31,X,-5\n2026-13-01,Y,-6\n`]]));
    await page.waitFor(`!document.querySelector('#landingRun').hidden`, `${label}: the receipt for the all-quarantined file`);
    const allBad = await page.evaluate(PAGE_STATE);
    check(`${label}: a file whose rows were all quarantined shows them on the landing page (${allBad.quarantined} rows listed)`,
      allBad.landing && !allBad.dashboard && /all 2 rows/.test(allBad.error) && allBad.quarantined === 2 && /2026-02-31,X,-5/.test(allBad.receipt), JSON.stringify(allBad));

    // A good file and a bad one: the dashboard opens and names the file that failed. The earlier
    // files that loaded nothing are not part of this ledger.
    const good = `${HEADER}2026-03-01,"=HYPERLINK(""http://x"")",-12.5\n2026-03-02,+PLUS SHOP,-3\n2026-03-05,SALARY ACME,2650\n2026-03-06,LIDL,-20.1\n`;
    await page.evaluate(chooseFiles([['good.csv', good], ['unmappable.csv', 'foo,bar,baz\n1,2,3\n']]));
    await page.waitFor(`!document.querySelector('#dashboard').hidden && document.querySelectorAll('#txTable tr').length > 1`, `${label}: the dashboard`);
    const mixed = await page.evaluate(PAGE_STATE);
    const files = await page.evaluate(`[...document.querySelectorAll('#period .run-file-name')].map(n => n.textContent)`);
    check(`${label}: a failed file is named in the notice, the rest loads (${mixed.loaded} rows from ${files.join(', ')})`,
      mixed.dashboard && !mixed.landing && mixed.error === '' && /^unmappable\.csv was not imported/.test(mixed.notice) && int(mixed.loaded) === 4 && files.join() === 'good.csv,unmappable.csv', JSON.stringify({ mixed, files }));

    // A valid file that happens to share the failed file's name is not reported as failed.
    await page.evaluate(chooseFiles([['unmappable.csv', `${HEADER}2026-03-07,MERCADONA,-42.10\n`]]));
    await page.waitFor(`document.querySelector('#period .run-identity [data-k="loaded"]')?.textContent === '5'`, `${label}: the fifth row`);
    const reused = await page.evaluate(PAGE_STATE);
    check(`${label}: a good file named like an earlier failed one loads without a "was not imported" notice`, reused.notice === '' && int(reused.loaded) === 5, JSON.stringify(reused));

    // Export: every row, formula-looking text neutralised, amounts with two decimals.
    await page.evaluate(`(() => {
      window.__csv = null;
      URL.createObjectURL = blob => { blob.text().then(t => { window.__csv = t; }); return 'blob:captured'; };
      URL.revokeObjectURL = () => {};
      HTMLAnchorElement.prototype.click = function () {};   // no real download in the test browser
      document.querySelector('#exportBtn').click();
    })()`);
    const csv = await page.waitFor(`window.__csv`, `${label}: the exported CSV`);
    const lines = csv.split('\n');
    check(`${label}: the export has every row, guards formulas and writes two decimals`,
      lines.length === 6 && lines[1] === `2026-03-01,"'=HYPERLINK(""http://x"")",Hyperlink Http,Other,-12.50` && lines[2].startsWith(`2026-03-02,'+PLUS SHOP,`)
        && lines.slice(1).every(l => /,-?\d+\.\d\d$/.test(l)), csv);

    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

/** An import that changes how an earlier file is read, and the same file imported twice. */
async function checkReimports(cdp, origin) {
  const label = 're-imports';
  const page = await openPage(cdp, `${origin}${PREFIX}`, origin);
  const HEADER = 'Date,Description,Amount';
  const p2 = n => String(n).padStart(2, '0');
  // Dates that never pass the 12th: read day-first until another file shows the bank writes month-first.
  const early = [HEADER, ...[3, 5, 9].map(d => `02/${p2(d)}/2026,CAFE ${d},-${d}.00`), '02/11/2026,BROKEN,abc'].join('\n');
  const january = [HEADER, ...Array.from({ length: 28 }, (_, i) => `01/${p2(i + 1)}/2026,SHOP ${i},-${i + 1}.00`)].join('\n');
  const state = `({
    ...${PAGE_STATE},
    tone: document.querySelector('#notice').classList.contains('is-info') ? 'info' : 'error',
    heading: document.querySelector('#period .run-quarantine .run-warn')?.textContent ?? '',
    identity: document.querySelector('#period .run-identity [data-k="quarantined"]')?.textContent ?? '',
    listed: document.querySelectorAll('#period .run-qtable tbody tr').length,
  })`;
  const loadedIs = n => `document.querySelector('#period .run-identity [data-k="loaded"]')?.textContent === '${n}'`;
  try {
    await page.waitFor(`document.querySelector('#dropzone') && !document.querySelector('#landing').hidden`, `${label}: the landing page`);
    await page.waitFor(APP_READY, `${label}: the page's script`);

    await page.evaluate(chooseFiles([['early-feb.csv', early]]));
    await page.waitFor(`!document.querySelector('#dashboard').hidden && ${loadedIs(3)}`, `${label}: the first file`);
    const alone = await page.evaluate(state);
    await page.evaluate(chooseFiles([['january.csv', january]]));
    await page.waitFor(loadedIs(31), `${label}: the second file`);
    const settled = await page.evaluate(state);
    check(`${label}: an import that changes how an earlier file is read says so, and not as an error ("${settled.notice}")`,
      alone.notice === '' && settled.tone === 'info'
        && settled.notice === 'early-feb.csv was read again as month/day/year after this import; totals changed.',
      JSON.stringify({ alone: alone.notice, settled }));

    // The same file again: its bad row is counted a second time on the identity line and listed once.
    await page.evaluate(`document.querySelector('#period summary')?.click()`);
    const once = await page.evaluate(state);
    await page.evaluate(chooseFiles([['early-feb.csv', early]]));
    await page.waitFor(`document.querySelector('#period .run-identity [data-k="quarantined"]')?.textContent === '2'`,
      `${label}: the re-import`);
    const twice = await page.evaluate(state);
    check(`${label}: after a re-import the heading gives both quarantine counts ("${twice.heading}")`,
      once.heading === '1 quarantined row' && twice.listed === 1 && int(twice.loaded) === 31
        && twice.heading === '1 distinct quarantined row (2 counted across re-imports)',
      JSON.stringify({ once: once.heading, twice }));

    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

const digits = text => String(text).replace(/\D/g, '');
const DASHBOARD_READY = `!document.querySelector('#dashboard').hidden && document.querySelectorAll('#txTable tr').length > 1`;
// The calendar's cells and box, in CSS pixels as laid out.
const HEAT_STATE = `(() => {
  const box = document.querySelector('#heatmap'), svg = box.querySelector('svg');
  const cells = [...svg.querySelectorAll('rect.heat')].map(r => r.getBoundingClientRect());
  const round = v => Math.round(v * 10) / 10;
  return {
    cells: cells.length, sizes: [...new Set(cells.flatMap(c => [round(c.width), round(c.height)]))],
    width: round(svg.getBoundingClientRect().width), height: round(svg.getBoundingClientRect().height),
    boxWidth: box.clientWidth, scrollWidth: box.scrollWidth, scrollLeft: Math.round(box.scrollLeft),
    pageOverflow: document.documentElement.scrollWidth - innerWidth,
  };
})()`;

/** The "Daily rhythm" calendar keeps one cell size for a month, a year and ten years of data. */
async function checkHeatmap(cdp, origin) {
  const label = 'calendar';
  const page = await openPage(cdp, `${origin}${PREFIX}`, origin);
  const HEADER = 'Date,Description,Amount';
  const p2 = n => String(n).padStart(2, '0');
  const month = [HEADER, ...Array.from({ length: 28 }, (_, i) => `2026-02-${p2(i + 1)},SHOP ${i % 5},-${i + 1}.25`)].join('\n');
  const decade = [HEADER];
  for (let y = 2016; y <= 2025; y++) {
    for (let m = 1; m <= 12; m++) for (const d of [3, 14, 27]) decade.push(`${y}-${p2(m)}-${p2(d)},SHOP ${m},-${d}.50`);
  }
  try {
    await page.waitFor(`document.querySelector('#dropzone') && !document.querySelector('#landing').hidden`, `${label}: the landing page`);
    await page.waitFor(APP_READY, `${label}: the page's script`);

    await page.evaluate(chooseFiles([['february.csv', month]]));
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#heatmap rect.heat').length === 28`, `${label}: one month`);
    const one = await page.evaluate(HEAT_STATE);
    check(`${label}: one month of data is drawn with 14px cells, ${one.width}×${one.height}px, not stretched to the card (${one.boxWidth}px)`,
      one.sizes.join() === '14' && one.height === 142 && one.width < 200 && one.scrollWidth <= one.boxWidth, JSON.stringify(one));

    await page.evaluate(`document.querySelector('#resetBtn').click()`);
    await page.waitFor(`!document.querySelector('#landing').hidden`, `${label}: the landing page again`);
    await page.evaluate(chooseFiles([['ten-years.csv', decade.join('\n')]]));
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#heatmap rect.heat').length > 3600`, `${label}: ten years`);
    const ten = await page.evaluate(HEAT_STATE);
    check(`${label}: ten years keep the same 14px cells (${ten.cells} days, ${ten.width}px wide) and scroll inside the card, newest days first`,
      ten.sizes.join() === '14' && ten.height === 142 && ten.width > 8000 && ten.scrollWidth > ten.boxWidth
        && ten.scrollLeft >= ten.scrollWidth - ten.boxWidth - 1 && ten.pageOverflow <= 0, JSON.stringify(ten));

    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

/** Amounts keep their cents, the KPI figures add up as displayed, a correction can be undone. */
async function checkCents(cdp, origin) {
  const label = 'cents';
  const page = await openPage(cdp, `${origin}${PREFIX}`, origin);
  const file = 'Date,Description,Amount\n2026-03-02,SALARY ACME,"1234.56"\n2026-03-03,LAPTOP SHOP,-1234.56\n2026-03-04,KIOSK,-3.50\n';
  const state = `({
    kpis: Object.fromEntries([...document.querySelectorAll('#kpis .kpi')].map(k => [k.querySelector('.kpi-label').textContent, k.querySelector('.kpi-value').textContent.trim()])),
    amounts: [...document.querySelectorAll('#txTable td.num')].map(td => td.textContent),
    merchants: [...document.querySelectorAll('#merchants .barlist-value')].map(n => n.textContent),
    donut: document.querySelector('#donutChart .donut-total')?.textContent ?? '',
    categories: [...document.querySelectorAll('#txTable select')].map(s => s.value),
    undo: [...document.querySelectorAll('#txTable select')].map(s => [...s.options].some(o => o.value === '')),
    saved: localStorage.getItem('spendscape.overrides'),
  })`;
  try {
    await page.waitFor(`document.querySelector('#dropzone') && !document.querySelector('#landing').hidden`, `${label}: the landing page`);
    await page.waitFor(APP_READY, `${label}: the page's script`);
    await page.evaluate(chooseFiles([['three-days.csv', file]]));
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#txTable td.num').length === 3`, `${label}: the dashboard`);
    const shown = await page.evaluate(state);
    check(`${label}: rows of 1,234.56 and 3.50 are shown to the cent in the table and the merchant list (${shown.amounts.join(' ')})`,
      shown.amounts.map(digits).join() === '350,123456,123456' && shown.merchants.map(digits).join() === '123456,350', JSON.stringify(shown));
    const { Income: income, Spending: spending, 'Net saved': net } = shown.kpis;
    check(`${label}: the KPI figures add up as displayed (${income} − ${spending} = ${net}), and the donut's total is the Spending figure`,
      digits(income) === '123456' && digits(spending) === '123806' && Number(digits(income)) - Number(digits(spending)) === -Number(digits(net))
        && shown.donut === spending, JSON.stringify(shown));

    // Correct a category, then take the correction back with the option that appears for it.
    const change = value => `(() => {
      const select = document.querySelector('#txTable select');
      select.value = ${JSON.stringify(value)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`;
    await page.evaluate(change('Travel'));
    await page.waitFor(`document.querySelector('#txTable select').value === 'Travel' && [...document.querySelector('#txTable select').options].some(o => o.value === '')`, `${label}: the corrected category`);
    const corrected = await page.evaluate(state);
    await page.evaluate(change(''));
    await page.waitFor(`document.querySelector('#txTable select').value === ${JSON.stringify(shown.categories[0])}`, `${label}: the automatic category again`);
    const undone = await page.evaluate(state);
    check(`${label}: a category correction can be taken back ("${shown.categories[0]}" → "Travel" → "${undone.categories[0]}"), and is forgotten in storage`,
      shown.undo.every(has => !has) && corrected.undo[0] && JSON.parse(corrected.saved).kiosk === 'Travel'
        && undone.categories.join() === shown.categories.join() && undone.undo.every(has => !has) && undone.saved === '{}',
      JSON.stringify({ shown: shown.categories, corrected, undone }));

    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

/** Stored settings that are damaged or foreign are ignored: the demo opens and corrections still work. */
async function checkStoredSettings(cdp, origin) {
  const label = 'stored settings';
  const init = `localStorage.setItem('spendscape.currency', '"usd"'); localStorage.setItem('spendscape.overrides', '"oops"');`;
  const page = await openPage(cdp, `${origin}${PREFIX}?demo`, origin, { init: `if (!sessionStorage.planted) { sessionStorage.planted = '1'; ${init} }` });
  try {
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#kpis .kpi-value').length >= 4`, `${label}: the dashboard`);
    const opened = await page.evaluate(`({
      currency: document.querySelector('#currency').value,
      spending: [...document.querySelectorAll('#kpis .kpi')].find(k => k.querySelector('.kpi-label').textContent === 'Spending').querySelector('.kpi-value').textContent.trim(),
      error: document.querySelector('#error').hidden ? '' : document.querySelector('#error').textContent,
    })`);
    const expected = await page.evaluate(money(25365.5, 2));
    check(`${label}: a stored currency the selector does not offer ("usd") falls back to EUR and the demo opens (Spending ${opened.spending})`,
      opened.currency === 'EUR' && opened.spending === expected && opened.error === '', JSON.stringify(opened));

    await page.evaluate(`(() => {
      const select = document.querySelector('#txTable select');
      select.value = select.value === 'Travel' ? 'Other' : 'Travel';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await page.waitFor(`[...document.querySelector('#txTable select').options].some(o => o.value === '')`, `${label}: the corrected category`);
    const saved = await page.evaluate(`localStorage.getItem('spendscape.overrides')`);
    const map = JSON.parse(saved);
    check(`${label}: stored overrides that are not a map ("oops") are replaced by the first correction (${saved})`,
      map !== null && typeof map === 'object' && Object.keys(map).length === 1, saved);
    // The session marker only kept the planted values from being planted twice; it is not the app's.
    await page.evaluate(`sessionStorage.removeItem('planted')`);
    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

async function checkUnitTests(cdp, origin) {
  const label = 'tests/index.html';
  const page = await openPage(cdp, `${origin}${PREFIX}tests/index.html`, origin);
  try {
    // The page sets a ✓ or ✗ title when it is done, and a ✗ one as soon as a suite cannot be
    // imported or no test ran, so a broken run is reported at once instead of after the timeout.
    const title = await page.waitFor(`/^[✓✗]/.test(document.title) && document.title`, 'the in-browser test run to finish', 60_000);
    const report = await page.evaluate(`document.getElementById('out').textContent`);
    const lines = report.trim().split('\n');
    const tail = lines.at(-1);
    const ran = Number(/^(\d+)\/(\d+) passed$/.exec(tail)?.[2] ?? 0);
    // Each failure with the message printed under it.
    const failed = lines.flatMap((l, i) => (l.startsWith('✗') ? [`${l} ${(lines[i + 1] ?? '').trim()}`] : [])).join('\n    ');
    check(`${label}: all tests pass in the browser (${tail})`, title === '✓ all passed' && ran > 0, failed || title);
    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

// ---------- main ----------

const bin = await findChrome();
if (!bin) {
  const msg = 'browser smoke test: no Chrome or Chromium found (set CHROME_BIN to a browser binary)';
  if (process.env.SMOKE_OPTIONAL === '1') { console.log(`${msg}; skipped because SMOKE_OPTIONAL=1`); process.exit(0); }
  console.error(msg);
  process.exit(1);
}

const server = await startServer();
const origin = `http://127.0.0.1:${server.address().port}`;
const profileDir = await mkdtemp(path.join(tmpdir(), 'spendscape-smoke-'));
let chrome, cdp, crashed = null;
try {
  const launched = await launch(bin, profileDir);
  chrome = launched.chrome;
  cdp = await connect(launched.wsUrl);
  const { product } = await cdp.send('Browser.getVersion');
  console.log(`browser smoke test · ${product} · ${origin}${PREFIX}\n`);

  const truth = await nodeTruth();
  check(`node: the engine's receipt for the demo files is the one src/demo.js predicts (${truth.totals.rowsRead} = ${truth.totals.loaded} + ${truth.totals.duplicates} + ${truth.totals.quarantined})`,
    ['rowsRead', 'loaded', 'duplicates', 'quarantined'].every(k => truth.totals[k] === truth.expected[k]));
  await checkDemo(cdp, origin, 'demo', 'worker', truth);
  await checkDemo(cdp, origin, 'demo&engine=sync', 'in-process', truth);
  await checkEdgeCases(cdp, origin);
  await checkReimports(cdp, origin);
  await checkHeatmap(cdp, origin);
  await checkCents(cdp, origin);
  await checkStoredSettings(cdp, origin);
  await checkUnitTests(cdp, origin);
} catch (err) {
  crashed = err;
} finally {
  cdp?.close();
  chrome?.kill();
  server.close();
  server.closeAllConnections?.();
  await sleep(100);
  await rm(profileDir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
}

if (crashed) { console.error(`\nsmoke test could not run: ${crashed.stack ?? crashed}`); process.exit(1); }
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
