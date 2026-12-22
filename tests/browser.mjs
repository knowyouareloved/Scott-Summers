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
async function openPage(cdp, url, origin, { init, shareWith, before } = {}) {
  // A private context per page: no localStorage (saved overrides, currency) leaks between checks.
  // `shareWith` opens a second tab in another page's context instead: same storage, as two tabs have.
  const { browserContextId } = shareWith ? { browserContextId: shareWith.contextId } : await cdp.send('Target.createBrowserContext');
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
  // `before` runs with the tab open and nothing loaded: for what must be set before the page touches storage.
  if (before) await before((method, params = {}) => cdp.send(method, params, sessionId));
  await cdp.send('Page.navigate', { url }, sessionId);

  const evaluate = async expression => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (exceptionDetails) throw new Error(`evaluate failed: ${exceptionDetails.exception?.description ?? exceptionDetails.text}\n  ${expression}`);
    return result.value;
  };
  return {
    errors, requests, workers, evaluate, contextId: browserContextId,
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
    async close() {
      off();
      if (shareWith) await cdp.send('Target.closeTarget', { targetId });
      else await cdp.send('Target.disposeBrowserContext', { browserContextId });
    },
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
    expenses: results.summary.expenses, footers: results.footers.length, forecast: results.forecast,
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
    // The worker is started ahead of the page's modules (src/prestart.js) and then taken by the
    // client: exactly one, and none at all when the engine was asked to run on the main thread.
    const enginesStarted = page.workers.filter(u => u.endsWith('/src/worker.js')).length;
    const order = page.requests.map(url => new URL(url).pathname);
    const early = order.findIndex(p => p.endsWith('/src/prestart.js')), app = order.findIndex(p => p.endsWith('/src/app.js'));
    check(`${label}: engine ran ${mode === 'worker' ? 'in a worker' : 'in-process'} (page says "${shown.mode}", strip says "${shown.strip}", workers started: ${page.workers.length})`,
      shown.mode === mode && enginesStarted === (mode === 'worker' ? 1 : 0) && page.workers.length === enginesStarted && early !== -1 && early < app
        && shown.strip.includes(mode === 'worker' ? 'in a worker' : 'in-process'), JSON.stringify({ workers: page.workers, early, app }));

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

    // The forecast: the page prints the engine's numbers, and each one opens what it is made of.
    const fc = truth.forecast;
    const card = await page.evaluate(FORECAST_STATE);
    const wantTiles = [];
    for (const m of fc.months) wantTiles.push(await page.evaluate(money(m.point, m.point >= 1000 ? 0 : 2)));
    const replayed = fc.backtest.folds.filter(fold => fold.lead === 1);
    check(`${label}: the forecast card shows the engine's three months (${card.tiles.map(t => t.join(' ')).join(' · ')}) after ${replayed.length} replayed ones`,
      JSON.stringify(card.tiles.map(t => t[1])) === JSON.stringify(wantTiles) && card.tiles[0][0].startsWith('October 2026')
        && card.columns.join() === [...replayed.map(() => 'replay'), 'ahead', 'ahead', 'ahead'].join() && card.misses === replayed.filter(fold => !fold.inside).length
        && card.evidence >= 1 && card.headline.includes(fc.asOf) && card.stops === 1,
      `${JSON.stringify(card)} · expected ${wantTiles.join(', ')}`);
    // What each number is made of is on the card: bills + everything else, and a quarterly bill by name.
    const wantParts = [];
    for (const m of fc.months) wantParts.push(`${await page.evaluate(money(m.bills, m.bills >= 1000 ? 0 : 2))} bills|${await page.evaluate(money(m.everyday, m.everyday >= 1000 ? 0 : 2))} everything else`);
    const quarterly = fc.basis.bills.filter(bill => bill.cadence === 'quarterly' && bill.due.includes(fc.months[0].month));
    check(`${label}: each forecast says what it is made of ("${card.parts[0]}"), and no warning is shown while the bands hold`,
      card.parts.length === 3 && card.parts.every((text, k) => wantParts[k].split('|').every(part => text.includes(part)))
        && quarterly.length === 1 && card.parts[0].includes('Movistar Plus Quarterly, quarterly') && !card.parts[1].includes('quarterly')
        && fc.backtest.verdict.holds === true && card.warning === null && fc.months[0].bills > fc.months[1].bills,
      `${JSON.stringify(card.parts)} · expected ${wantParts.join(', ')}`);
    await page.evaluate(`document.querySelector('#forecast .fc-tile .trace-btn').click()`);
    await page.waitFor(TRACE_OPEN, `${label}: the trace of a forecast`);
    const fcTrace = await page.evaluate(TRACE_READ);
    const fcHeadline = await page.evaluate(`document.querySelector('.trace-value').textContent`);
    check(`${label}: a forecast opens what it is made of and the rows of the ${fc.basis.months.length} months it was computed from (${fcTrace.scan})`,
      fcTrace.title === 'Forecast for October 2026' && fcHeadline === await page.evaluate(money(fc.months[0].point, 2))
        && fcTrace.code.includes('bills due in October 2026, each at its latest amount') && fcTrace.code.includes('Movistar Plus Quarterly') && fcTrace.code.includes(await page.evaluate(money(fc.basis.everyday, 2)))
        && fcTrace.check.startsWith('A forecast is not a sum of rows.') && fcTrace.rows > 0,
      `${fcHeadline} · ${fcTrace.code} · ${fcTrace.check}`);
    await page.evaluate(TRACE_CLOSE);
    await sleep(60);
    await page.evaluate(`document.querySelector('#forecast .fc-col.is-replay').click()`);
    await page.waitFor(TRACE_OPEN, `${label}: the trace of a replayed month`);
    const replayTrace = await page.evaluate(TRACE_READ);
    check(`${label}: a replayed month opens the rows that were really spent, and they reproduce it (${replayTrace.title})`,
      replayTrace.check.startsWith('✓') && replayTrace.code.includes(`the forecast made after ${replayed[0].madeAfter}`), `${replayTrace.code} · ${replayTrace.check}`);
    await page.evaluate(TRACE_CLOSE);
    await sleep(60);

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
// What the forecast card shows, and whether it fits its card and the screen.
const FORECAST_STATE = `(() => {
  const box = document.querySelector('#forecast'), cols = [...box.querySelectorAll('.fc-col')];
  return {
    tiles: [...box.querySelectorAll('.fc-tile')].map(t => [t.querySelector('.fc-tile-label').textContent, t.querySelector('.fc-tile-value').textContent]),
    note: box.querySelector('.fc-tile-note')?.textContent ?? '',
    parts: [...box.querySelectorAll('.fc-tile-parts')].map(n => n.textContent),
    warning: box.querySelector('.fc-warning') && { text: box.querySelector('.fc-warning').textContent, role: box.querySelector('.fc-warning').getAttribute('role'), first: box.querySelector('.fc').firstElementChild.className },
    columns: cols.map(c => c.className.match(/is-(replay|now|ahead)/)[1]),
    shown: cols.filter(c => getComputedStyle(c).display !== 'none').length, columnWidth: Math.floor(cols[0].getBoundingClientRect().width),
    letters: getComputedStyle(box.querySelector('.fc-x-letter')).display !== 'none',
    misses: box.querySelectorAll('.fc-col.is-miss').length, soFar: box.querySelectorAll('.fc-sofar').length,
    evidence: box.querySelectorAll('.fc-evidence li').length, headline: document.querySelector('#forecastAsOf').textContent,
    stops: box.querySelectorAll('.fc-chart [tabindex="0"]').length,
    pageOverflow: document.documentElement.scrollWidth - innerWidth,
    cardOverflow: Math.max(...[...box.querySelectorAll('*')].map(n => n.getBoundingClientRect().right)) - box.getBoundingClientRect().right,
  };
})()`;
// The forecast card's tiles as text (month, forecast, band, parts), and whether anything of a forecast is in the page.
const FORECAST_SHOWN = `[...document.querySelectorAll('#forecast .fc-tile')].map(t => t.textContent).join(' | ')`;
const FORECAST_NODES = `document.querySelector('#forecast').childElementCount + document.querySelector('#forecastAsOf').textContent.length`;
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

/** Bytes that are not UTF-8: the file a Spanish bank writes in Windows-1252, read by the worker or by the page. */
async function checkEncodings(cdp, origin, mode) {
  const label = `encodings (${mode})`;
  const page = await openPage(cdp, `${origin}${PREFIX}${mode === 'in-process' ? '?engine=sync' : ''}`, origin);
  // "Descripción", "CAFÉ" and "€" as single bytes (F3, C9, 80), which is not valid UTF-8.
  const text = 'Fecha;Descripción;Importe\r\n05/01/2026;CAFÉ MADRID;-4,50 €\r\n16/01/2026;NÓMINA ACME;1.234,56 €\r\n';
  const bytes = Uint8Array.from(text, ch => (ch === '€' ? 0x80 : ch.charCodeAt(0)));
  try {
    await page.waitFor(APP_READY, `${label}: the page's script`);
    await page.evaluate(chooseSnapshot('banco.csv', bytes, '#fileInput'));
    await page.waitFor(`!document.querySelector('#dashboard').hidden && document.querySelectorAll('#txTable tr').length > 1`, `${label}: the dashboard`);
    const state = await page.evaluate(PAGE_STATE);
    const seen = await page.evaluate(`({
      table: document.querySelector('#txTable').textContent, receipt: document.querySelector('#period').textContent,
      quarantined: document.querySelector('#period .run-identity [data-k="quarantined"]')?.textContent ?? '',
    })`);
    check(`${label}: a Windows-1252 export loads both rows with its accents and its euro amounts (${state.loaded} loaded, ${seen.quarantined} set aside)`,
      int(state.loaded) === 2 && int(seen.quarantined) === 0 && seen.table.includes('CAFÉ MADRID') && seen.table.includes('NÓMINA ACME') && !seen.table.includes('\ufffd'),
      JSON.stringify({ state, seen: seen.table.slice(0, 300) }));
    check(`${label}: the receipt says the file was read as Windows-1252`, /read as Windows-1252/.test(seen.receipt), seen.receipt.slice(0, 600));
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

/** The forecast on a phone: a month in progress, the keyboard, bands that have not held, and a ledger too short to forecast. */
async function checkForecast(cdp, origin) {
  const label = 'forecast';
  const { createEngine } = await import('../src/engine/engine.js');
  const { generateSampleCSV } = await import('../src/sample.js');
  const midMonth = generateSampleCSV({ seed: 7, months: 12, endDate: '2026-09-17' });
  const tooShort = generateSampleCSV({ seed: 7, months: 3, endDate: '2026-09-17' });
  const fc = createEngine().ingest([{ name: 'mid.csv', text: midMonth }]).results.forecast;
  const page = await openPage(cdp, `${origin}${PREFIX}`, origin);
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await page.waitFor(APP_READY, `${label}: the page's script`);
    await page.evaluate(chooseFiles([['mid.csv', midMonth]]));
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#forecast .fc-tile').length === 4`, `${label}: four tiles`);
    const card = await page.evaluate(FORECAST_STATE);
    const spent = await page.evaluate(money(fc.currentMonth.spentSoFar, 2));
    // Beside a month in progress the chart replays months in progress: earlier months as they stood on the same day.
    const replayed = Math.min(12, fc.backtest.currentMonth.folds.length);
    check(`${label}: a ledger that stops on ${fc.asOf} shows the month in progress first (${card.tiles[0].join(' ')}, ${card.note}, ${card.parts[0]})`,
      fc.currentMonth.month === '2026-09' && card.tiles[0][0] === 'September 2026 in progress' && card.tiles[0][1] === await page.evaluate(money(fc.currentMonth.point, 0))
        && card.note.startsWith(spent) && card.parts[0].startsWith('+ ') && card.parts[0].endsWith(`${await page.evaluate(money(fc.currentMonth.everydayRest, fc.currentMonth.everydayRest >= 1000 ? 0 : 2))} everything else`)
        && replayed >= 5 && card.columns.join() === [...new Array(replayed).fill('replay'), 'now', 'ahead', 'ahead', 'ahead'].join() && card.soFar === 1,
      JSON.stringify(card));
    check(`${label}: at 390px nothing runs off the screen, and all ${card.columns.length} columns are drawn at ${card.columnWidth}px each, one letter per month`,
      card.pageOverflow <= 0 && card.cardOverflow <= 0 && card.shown === card.columns.length && card.columnWidth >= 14 && card.letters, JSON.stringify(card));

    // The rows behind the month in progress are what is spent so far; the rest is said to be an estimate.
    await page.evaluate(`document.querySelector('#forecast .fc-tile .trace-btn').click()`);
    await page.waitFor(TRACE_OPEN, `${label}: the trace of the month in progress`);
    const now = await page.evaluate(TRACE_READ);
    check(`${label}: the month in progress opens its parts, and its rows sum to what is spent so far (${spent})`,
      now.title === 'September 2026, forecast for the whole month' && now.code.startsWith(`spent so far, up to ${fc.asOf} (the rows below): ${spent}`)
        && now.check.startsWith('Only the first line is a sum of rows') && now.check.endsWith(`sum to ${await page.evaluate(money(-fc.currentMonth.spentSoFar, 2))}.`),
      `${now.code} · ${now.check}`);
    await page.evaluate(TRACE_CLOSE);
    // The sheet hands the focus back a task after it closes; only then may the test move it.
    await page.waitFor(`!!document.activeElement?.closest('#forecast .fc-tile')`, `${label}: focus back on the tile that opened the trace`);

    // Keyboard: the chart is one tab stop; End goes to the last forecast month and Enter opens it.
    await page.evaluate(`document.querySelector('#forecast .fc-chart [tabindex="0"]').focus()`);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    const focused = await page.evaluate(`({ label: document.activeElement.getAttribute('aria-label') ?? '', role: document.activeElement.getAttribute('role') })`);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await page.waitFor(TRACE_OPEN, `${label}: the trace sheet from the keyboard`);
    const keyTrace = await page.evaluate(TRACE_READ);
    check(`${label}: the chart is keyboard reachable (End moved to "${focused.label.slice(0, 40)}…", Enter opened "${keyTrace.title}")`,
      focused.role === 'button' && focused.label.startsWith('December 2026 · forecast') && keyTrace.title === 'Forecast for December 2026', JSON.stringify(focused));
    await page.evaluate(TRACE_CLOSE);

    // A ledger whose past does not explain it: ten quiet months, then every month far from the
    // one before. The replay shows the bands failing, and the card says so before anything else.
    const wild = ['Date,Description,Amount'];
    [400, 410, 395, 405, 400, 402, 398, 404, 401, 399, 1500, 60, 1700, 40, 1900, 50, 1600, 70].forEach((amount, k) => {
      const month = `${2025 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`;
      wild.push(`${month}-01,RENT LANDLORD,-1000`, `${month}-10,MERCADONA,-${amount / 2}`, `${month}-28,MERCADONA,-${amount / 2}`);
    });
    const wildForecast = createEngine().ingest([{ name: 'wild.csv', text: wild.join('\n') }]).results.forecast;
    await page.evaluate(`document.querySelector('#resetBtn').click()`);
    await page.waitFor(`!document.querySelector('#landing').hidden`, `${label}: the landing page`);
    await page.evaluate(chooseFiles([['wild.csv', wild.join('\n')]]));
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#forecast .fc-tile').length === 3`, `${label}: the ledger whose bands fail`);
    const failing = await page.evaluate(FORECAST_STATE);
    const { verdict } = wildForecast.backtest;
    check(`${label}: when the replay shows the bands failing (${verdict.inside} of ${verdict.n} inside) the card warns first, in words: "${failing.warning?.text.slice(0, 60)}…"`,
      verdict.holds === false && failing.warning?.role === 'note' && failing.warning.first === 'fc-warning'
        && failing.warning.text.startsWith('⚠ Not holding. The likely bands have not held on this ledger')
        && failing.warning.text.includes(`of ${verdict.n} replayed forecasts, ${verdict.inside} landed inside`)
        && failing.pageOverflow <= 0 && failing.cardOverflow <= 0, JSON.stringify(failing.warning));

    // Three months of history: no forecast is drawn, and the card says why.
    await page.evaluate(`document.querySelector('#resetBtn').click()`);
    await page.waitFor(`!document.querySelector('#landing').hidden`, `${label}: the landing page again`);
    await page.evaluate(chooseFiles([['short.csv', tooShort]]));
    await page.waitFor(`${DASHBOARD_READY} && !!document.querySelector('#forecast .fc-none')`, `${label}: the short ledger`);
    const none = await page.evaluate(`({ text: document.querySelector('#forecast').textContent, tiles: document.querySelectorAll('#forecast .fc-tile, #forecast .fc-col').length, headline: document.querySelector('#forecastAsOf').textContent })`);
    check(`${label}: a ledger with too little history draws no forecast and says why ("${none.text}")`,
      none.tiles === 0 && none.headline === '' && /^No forecast yet\. A forecast needs 4 complete months of history.*This ledger has 2\.$/.test(none.text), JSON.stringify(none));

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

// ---------- the vault and the snapshot file ----------

const PASSPHRASE = 'correct horse battery staple';
const NEW_PASSPHRASE = 'nine quiet lamps under a bridge';

const clickButton = (scope, text) => `(() => {
  const b = [...document.querySelectorAll(${JSON.stringify(scope)})].flatMap(n => [...n.querySelectorAll('button')]).find(b => b.textContent.trim() === ${JSON.stringify(text)});
  if (!b) throw new Error('no button "${text}" in ${scope}');
  b.click();
})()`;
/** Fill the passphrase fields of the form in `scope` by name and submit it. `tick` ticks the "I understand" box. */
const submitForm = (scope, values = {}, { tick = false } = {}) => `(() => {
  const form = document.querySelector(${JSON.stringify(scope)} + ' form');
  for (const [name, value] of Object.entries(${JSON.stringify(values)})) form.querySelector('[name="' + name + '"]').value = value;
  const box = form.querySelector('.vault-check input[required]');
  if (box) box.checked = ${tick};
  form.requestSubmit();
})()`;
const DIALOG = 'dialog.vault-sheet';
const DIALOG_OPEN = `!!document.querySelector('${DIALOG}[open] .vault-panel')`;
const DIALOG_CLOSED = `!document.querySelector('${DIALOG}').open`;
const DIALOG_MESSAGE = `(() => { const m = document.querySelector('${DIALOG}[open] .vault-msg'); return m && !m.hidden ? m.textContent : ''; })()`;
const KEEP = `(() => { const k = document.querySelector('#dashboard:not([hidden]) #keep .keep') ?? document.querySelector('#landing:not([hidden]) #vaultLanding .keep'); return k ? k.className.replace('keep ', '') + ': ' + k.querySelector('.keep-text').textContent : ''; })()`;
const keepIs = tone => `(${KEEP}).startsWith('is-${tone}:')`;
const NOTICE = `(() => { const n = document.querySelector('#notice'); return n.hidden ? { text: '', tone: '' } : { text: n.querySelector('.msg-text').textContent, tone: n.classList.contains('is-info') ? 'info' : 'error' }; })()`;
const IDENTITY = `Object.fromEntries([...document.querySelectorAll('#period .run-identity [data-k]')].map(b => [b.dataset.k, Number(b.textContent.replace(/\\D/g, ''))]))`;

// Everything the origin has stored, as the browser hands it back: every database, object store,
// key and value in IndexedDB (binary values as base64), localStorage, sessionStorage and cookies.
const STORAGE = `(async () => {
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096)); return btoa(s); };
  const done = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  const databases = [];
  for (const { name, version } of await indexedDB.databases()) {
    const db = await done(indexedDB.open(name));
    const stores = [];
    for (const storeName of db.objectStoreNames) {
      const store = db.transaction(storeName).objectStore(storeName);
      const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
      stores.push({ name: storeName, indexes: [...store.indexNames], entries: keys.map((key, k) => {
        const value = values[k];
        if (value instanceof Uint8Array) return { key, bytes: b64(value) };
        if (value instanceof ArrayBuffer) return { key, bytes: b64(new Uint8Array(value)) };
        return { key, other: typeof value === 'string' ? value : JSON.stringify(value) };
      }) });
    }
    db.close();
    databases.push({ name, version, stores });
  }
  const { usage } = await navigator.storage.estimate();
  return { databases, usage, local: Object.fromEntries(Object.entries(localStorage)), session: Object.fromEntries(Object.entries(sessionStorage)), cookie: document.cookie };
})()`;

/** One byte string of everything in a storage dump, names and keys included. */
function storedBytes(dump) {
  const parts = [Buffer.from(JSON.stringify({ local: dump.local, session: dump.session, cookie: dump.cookie }))];
  for (const db of dump.databases) {
    parts.push(Buffer.from(`${db.name}\n`));
    for (const store of db.stores) {
      parts.push(Buffer.from(`${store.name}\n${store.indexes.join('\n')}\n`));
      for (const entry of store.entries) parts.push(Buffer.from(`${entry.key}\n${entry.other ?? ''}\n`), Buffer.from(entry.bytes ?? '', 'base64'));
    }
  }
  return Buffer.concat(parts);
}

/** The needles of `needles` that can be read in `bytes`, as UTF-8 or as UTF-16. */
function readableIn(bytes, needles) {
  const haystack = bytes.toString('latin1');
  return needles.filter(text => haystack.includes(Buffer.from(text, 'utf8').toString('latin1')) || haystack.includes(Buffer.from(text, 'utf16le').toString('latin1')));
}

/** Everything of the demo that must never be readable: every cell of its files, their names, and what the test adds. */
async function demoNeedles(extra) {
  const { generateDemoFiles } = await import('../src/demo.js');
  const files = generateDemoFiles();
  const cells = new Set(files.flatMap(f => f.text.split(/[\r\n,;|\t"]+/)).map(cell => cell.trim()).filter(cell => cell.length >= 5));
  return [...cells, ...files.map(f => f.name), ...extra];
}

const tagOf = dump => dump.databases[0]?.stores[0]?.entries.find(e => e.key === 'tag')?.other ?? '';
/** Wait until the vault has committed a save after `before` (a dump) and the line says it is kept. */
async function waitForSave(page, before, what) {
  const tag = tagOf(before);
  const deadline = Date.now() + TIMEOUT;
  for (;;) {
    const dump = await page.evaluate(STORAGE);
    if (tagOf(dump) !== tag && await page.evaluate(keepIs('good'))) return dump;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await sleep(40);
  }
}

/** Capture what the page hands to the browser as a download instead of saving it. */
const CAPTURE_DOWNLOAD = `(() => {
  window.__download = null;
  let name = '';
  URL.createObjectURL = blob => {
    blob.arrayBuffer().then(buffer => {
      const bytes = new Uint8Array(buffer);
      let s = '';
      for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096));
      window.__download = { name, type: blob.type, base64: btoa(s) };
    });
    return 'blob:captured';
  };
  URL.revokeObjectURL = () => {};
  HTMLAnchorElement.prototype.click = function () { name = this.download; };
})()`;
/** Choose a snapshot file the way its file input does. */
const chooseSnapshot = (name, bytes, input = '#snapshotInput') => `(() => {
  const bytes = Uint8Array.from(atob(${JSON.stringify(Buffer.from(bytes).toString('base64'))}), c => c.charCodeAt(0));
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], ${JSON.stringify(name)}));
  const input = document.querySelector(${JSON.stringify(input)});
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`;
const changeFirstCategory = to => `(() => {
  const select = document.querySelector('#txTable select');
  select.value = ${JSON.stringify(to)};
  select.dispatchEvent(new Event('change', { bubbles: true }));
})()`;
const setCurrency = code => `(() => { const s = document.querySelector('#currency'); s.value = ${JSON.stringify(code)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`;

/**
 * The vault, start to finish, in one tab: off, on, saved, locked, a wrong passphrase, restored
 * and verified, a changed passphrase, a snapshot exported, erased. Returns the exported
 * snapshot's bytes for checkSnapshot.
 */
async function checkVault(cdp, origin, truth) {
  const label = 'vault';
  const page = await openPage(cdp, `${origin}${PREFIX}?demo`, origin);
  const o = truth.override;
  let snapshot = null;
  try {
    await page.waitFor(`${DASHBOARD_READY} && ${APP_READY}`, `${label}: the dashboard`);
    await page.evaluate(changeFirstCategory(o.to));
    await page.waitFor(`document.querySelector('#txTable select').value === ${JSON.stringify(o.to)} && [...document.querySelector('#txTable select').options].some(opt => opt.value === '')`, `${label}: the corrected category`);
    await page.evaluate(setCurrency('USD'));
    await page.waitFor(`/\\$/.test(document.querySelector('#kpis .kpi-value').textContent)`, `${label}: the dollar sign`);
    // The learning switch is a setting like the other two: off is the one position that is stored.
    await page.evaluate(`document.querySelector('#learning').click()`);
    await page.waitFor(`localStorage.getItem('spendscape.learning') === '"off"' && /^Off:/.test(document.querySelector('#learnStatus').textContent)`, `${label}: learning switched off`);
    // The forecast is worked out from the ledger and never saved: its words and its numbers, as the
    // page prints them, are looked for in storage with everything else.
    const forecastShown = await page.evaluate(FORECAST_SHOWN);
    const forecastFigures = forecastShown.match(/\$[\d,.]+\d/g) ?? [];
    const needles = await demoNeedles([o.merchant, 'spendscape.overrides', 'overrides', 'spendscape.learning', 'learning', 'checksum', 'savedAt', PASSPHRASE, NEW_PASSPHRASE,
      'forecast', 'backtest', 'everyday', ...new Set(forecastFigures)]);

    // Off: what is stored is what was stored before there was a vault, and the search below can see it.
    const off = await page.evaluate(STORAGE);
    check(`${label}: off by default. Storage holds the corrections, the currency and the learning switch (because it is off) in localStorage and nothing else ("${await page.evaluate(KEEP)}")`,
      off.databases.length === 0 && off.usage === 0 && Object.keys(off.local).sort().join() === 'spendscape.currency,spendscape.learning,spendscape.overrides' && JSON.parse(off.local['spendscape.overrides'])[o.merchant] === o.to
        && off.local['spendscape.currency'] === '"USD"' && off.local['spendscape.learning'] === '"off"' && Object.keys(off.session).length === 0 && off.cookie === '' && await page.evaluate(keepIs('off')), JSON.stringify(off));
    check(`${label}: the search for readable data finds the corrected merchant while it is in localStorage (so it can fail)`,
      readableIn(storedBytes(off), needles).includes(o.merchant));

    // Turning it on: the page says there is no recovery before anything is stored, and wants that confirmed.
    await page.evaluate(clickButton('#keep', 'Keep on this device'));
    await page.waitFor(DIALOG_OPEN, `${label}: the dialog`);
    const dialogText = await page.evaluate(`document.querySelector('${DIALOG}').textContent`);
    await page.evaluate(submitForm(DIALOG, { passphrase: 'short', repeat: 'short' }, { tick: true }));
    const tooShort = await page.evaluate(DIALOG_MESSAGE);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: `${PASSPHRASE}!` }, { tick: true }));
    const notSame = await page.evaluate(DIALOG_MESSAGE);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: PASSPHRASE }));
    const unticked = await page.evaluate(DIALOG_MESSAGE);
    await sleep(200);
    const nothingYet = await page.evaluate(STORAGE);
    check(`${label}: before the user commits the page says "There is no recovery", and it refuses a short passphrase, a mistyped repeat and an unticked box`,
      /There is no recovery\./.test(dialogText) && /nobody can reset it/.test(dialogText) && /at least 10 characters/.test(tooShort) && /not the same/.test(notSame) && /Tick the box/.test(unticked)
        && nothingYet.databases.length === 0, JSON.stringify({ tooShort, notSame, unticked, databases: nothingYet.databases.length }));

    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: PASSPHRASE }, { tick: true }));
    await page.waitFor(`${DIALOG_CLOSED} && ${keepIs('good')}`, `${label}: the vault to be on`);
    const on = await page.evaluate(STORAGE);
    const onNotice = await page.evaluate(NOTICE);
    const records = on.databases[0]?.stores[0]?.entries ?? [];
    const header = Buffer.from(records.find(e => e.key === 'header')?.bytes ?? '', 'base64');
    const data = records.filter(e => typeof e.key === 'number');
    check(`${label}: on. localStorage is emptied, and IndexedDB holds a 124-byte header (format ${header.readUInt16BE?.(8)}, ${header.readUInt32BE?.(12).toLocaleString()} rounds), a tag and ${data.length} encrypted records`,
      Object.keys(on.local).length === 0 && on.databases.length === 1 && on.databases[0].name === 'spendscape-vault' && on.databases[0].stores.length === 1
        && on.databases[0].stores[0].indexes.length === 0 && records.length === 2 + data.length && header.length === 124 && header.readUInt16BE(8) === 1 && header.readUInt32BE(12) === 600000
        && /^[0-9a-f]{16}$/.test(tagOf(on)) && data.length === 4 && data.every(e => Buffer.from(e.bytes, 'base64').length >= 28) && data.some(e => e.key === 0),
      JSON.stringify({ local: on.local, databases: on.databases.map(d => [d.name, d.stores.map(st => [st.name, st.entries.map(e => [e.key, e.bytes?.length ?? e.other])])]) }));
    const readable = readableIn(storedBytes(on), needles);
    check(`${label}: on. Nothing of the demo is readable in storage (${needles.length} cells, file names and the corrected merchant looked for in ${storedBytes(on).length.toLocaleString()} stored bytes)`,
      readable.length === 0 && needles.length > 300, readable.slice(0, 10).join(' | '));
    check(`${label}: turning it on says the saved copy was opened again and gave the same checksum ("${onNotice.text.slice(0, 60)}…")`,
      onNotice.tone === 'info' && onNotice.text.includes(`379 rows, checksum ${truth.checksum}, as on this page`), onNotice.text);

    // A change while it is on is saved into the vault, not next to it.
    const second = await page.evaluate(`(() => {
      const selects = [...document.querySelectorAll('#txTable select')];
      const other = selects.find(s => s.getAttribute('aria-label') !== selects[0].getAttribute('aria-label'));
      other.value = other.value === 'Health' ? 'Education' : 'Health';
      other.dispatchEvent(new Event('change', { bubbles: true }));
      return { label: other.getAttribute('aria-label'), category: other.value };
    })()`);
    const saved = await waitForSave(page, on, `${label}: the correction to be saved`);
    check(`${label}: a correction made while it is on is saved inside it: localStorage stays empty and storage stays unreadable`,
      Object.keys(saved.local).length === 0 && readableIn(storedBytes(saved), needles).length === 0 && saved.databases[0].stores[0].entries.length === records.length, JSON.stringify(saved.local));

    // The next visit: locked, nothing shown, a wrong passphrase is an ordinary thing.
    await page.send('Page.navigate', { url: `${origin}${PREFIX}` });
    await page.waitFor(`!!document.querySelector('#vaultLanding .vault-card') && !document.querySelector('#landing').hidden`, `${label}: the unlock card`);
    const locked = await page.evaluate(`({ dashboard: !document.querySelector('#dashboard').hidden, currency: document.querySelector('#currency').value, learning: document.querySelector('#learning').checked, card: document.querySelector('#vaultLanding .vault-card').textContent, local: Object.keys(localStorage).length, forecast: ${FORECAST_NODES} })`);
    await page.evaluate(submitForm('#vaultLanding', { passphrase: 'not the passphrase' }));
    await page.waitFor(`(() => { const m = document.querySelector('#vaultLanding .vault-msg'); return m && !m.hidden; })()`, `${label}: the answer to a wrong passphrase`);
    const wrong = await page.evaluate(`({ message: document.querySelector('#vaultLanding .vault-msg').textContent, dashboard: !document.querySelector('#dashboard').hidden, card: !!document.querySelector('#vaultLanding .vault-card'),
      enabled: !document.querySelector('#vaultLanding input[name=passphrase]').disabled })`);
    check(`${label}: on the next visit the page shows nothing and asks for the passphrase; a wrong one is answered kindly ("${wrong.message}")`,
      !locked.dashboard && locked.currency === 'EUR' && locked.learning && locked.local === 0 && locked.forecast === 0 && /A ledger is kept on this device/.test(locked.card)
        && /^That passphrase does not open the ledger kept on this device\. Nothing was changed\./.test(wrong.message) && !/Error|undefined|\bat\b .*\(/.test(wrong.message)
        && !wrong.dashboard && wrong.card && wrong.enabled && page.errors.length === 0, JSON.stringify({ locked, wrong, errors: page.errors }));

    // The right passphrase: files replayed, settings back, checksum compared and shown.
    await page.evaluate(submitForm('#vaultLanding', { passphrase: PASSPHRASE }));
    await page.waitFor(`${DASHBOARD_READY} && ${keepIs('good')}`, `${label}: the restored dashboard`);
    const restored = await page.evaluate(`({ identity: ${IDENTITY}, notice: ${NOTICE}, currency: document.querySelector('#currency').value, learning: document.querySelector('#learning').checked, learnStatus: document.querySelector('#learnStatus').textContent, first: document.querySelector('#txTable select').value,
      other: [...document.querySelectorAll('#txTable select')].find(s => s.getAttribute('aria-label') === ${JSON.stringify(second.label)})?.value, spending: document.querySelector('#kpis .kpi-value').textContent, files: [...document.querySelectorAll('#period .run-file-name')].map(n => n.textContent), local: Object.keys(localStorage).length })`);
    const want = truth.expected;
    check(`${label}: unlocking restores the ledger (${restored.identity.rowsRead} read = ${restored.identity.loaded} loaded + ${restored.identity.duplicates} duplicates + ${restored.identity.quarantined} quarantined), the currency, both corrections and the learning switch as it was left (off)`,
      ['rowsRead', 'loaded', 'duplicates', 'quarantined'].every(k => restored.identity[k] === want[k]) && restored.currency === 'USD' && !restored.learning && /^Off:/.test(restored.learnStatus) && restored.first === o.to && restored.other === second.category
        && /\$/.test(restored.spending) && restored.files.length === 3 && restored.local === 0, JSON.stringify(restored));
    check(`${label}: the page says the restored ledger is the saved one, with the checksum the engine gives in Node (${truth.checksum})`,
      restored.notice.tone === 'info' && restored.notice.text.startsWith(`Restored 3 files. ✓ 379 rows, checksum ${truth.checksum}: identical to what was saved`), restored.notice.text);
    const forecastRestored = await page.evaluate(FORECAST_SHOWN);
    check(`${label}: the forecast is not kept, it is made again from the restored ledger and is the same (${forecastFigures.length} figures, e.g. ${forecastFigures[0]})`,
      forecastFigures.length >= 12 && forecastRestored === forecastShown && forecastShown.includes('October 2026') && forecastShown.includes('everything else'), `${forecastShown} · ${forecastRestored}`);

    // Lock: the page is loaded afresh, so the tab holds neither the ledger nor the key.
    await page.evaluate(`window.__sameDocument = true`);
    await page.evaluate(clickButton('#keep', 'Lock'));
    await page.waitFor(`!window.__sameDocument && !!document.querySelector('#vaultLanding .vault-card') && document.querySelector('#dashboard').hidden`, `${label}: the page after "Lock"`);
    const afterLock = await page.evaluate(STORAGE);
    const lockedPage = await page.evaluate(`({ kpis: document.querySelector('#kpis').childElementCount, rows: document.querySelectorAll('#txTable tr').length, url: location.search, forecast: ${FORECAST_NODES} })`);
    check(`${label}: "Lock" reloads the page: nothing of the ledger or its forecast is left in it, the unlock card is back, storage is as it was and unreadable`,
      lockedPage.kpis === 0 && lockedPage.rows === 0 && lockedPage.forecast === 0 && lockedPage.url === '' && tagOf(afterLock) === tagOf(saved)
        && readableIn(storedBytes(afterLock), needles).length === 0 && Object.keys(afterLock.local).length === 0, JSON.stringify({ lockedPage, local: afterLock.local }));

    // Change the passphrase: the old one stops working, the new one opens the same ledger.
    await page.evaluate(submitForm('#vaultLanding', { passphrase: PASSPHRASE }));
    await page.waitFor(`${DASHBOARD_READY} && ${keepIs('good')}`, `${label}: the dashboard again`);
    await page.evaluate(clickButton('#keep', 'Vault'));
    await page.waitFor(DIALOG_OPEN, `${label}: the vault menu`);
    const menu = await page.evaluate(`[...document.querySelectorAll('${DIALOG} .vault-choices button')].map(b => b.textContent)`);
    await page.evaluate(clickButton(DIALOG, 'Change passphrase'));
    await page.waitFor(`!!document.querySelector('${DIALOG}[open] [name=current]')`, `${label}: the change form`);
    await page.evaluate(submitForm(DIALOG, { current: 'not the current one', passphrase: NEW_PASSPHRASE, repeat: NEW_PASSPHRASE }));
    await page.waitFor(`(${DIALOG_MESSAGE}) !== ''`, `${label}: the refusal of a wrong current passphrase`);
    const refused = await page.evaluate(DIALOG_MESSAGE);
    await page.evaluate(submitForm(DIALOG, { current: PASSPHRASE, passphrase: NEW_PASSPHRASE, repeat: NEW_PASSPHRASE }));
    await page.waitFor(DIALOG_CLOSED, `${label}: the passphrase to be changed`);
    const changed = await page.evaluate(STORAGE);
    const entries = dump => Object.fromEntries(dump.databases[0].stores[0].entries.map(e => [e.key, e.bytes ?? e.other]));
    const [was, is] = [entries(afterLock), entries(changed)];
    check(`${label}: changing the passphrase needs the current one and rewrites the header only (${menu.join(', ')})`,
      /does not open/.test(refused) && was.header !== is.header && Object.keys(was).every(key => key === 'header' || key === 'tag' || was[key] === is[key])
        && menu.join() === 'Lock now,Change passphrase,Export snapshot,Open snapshot,Turn off and erase', JSON.stringify({ refused, menu }));
    await page.send('Page.navigate', { url: `${origin}${PREFIX}` });
    await page.waitFor(`!!document.querySelector('#vaultLanding .vault-card')`, `${label}: the unlock card after the change`);
    await page.evaluate(submitForm('#vaultLanding', { passphrase: PASSPHRASE }));
    await page.waitFor(`(() => { const m = document.querySelector('#vaultLanding .vault-msg'); return m && !m.hidden; })()`, `${label}: the old passphrase to be refused`);
    await page.evaluate(submitForm('#vaultLanding', { passphrase: NEW_PASSPHRASE }));
    await page.waitFor(`${DASHBOARD_READY} && ${keepIs('good')}`, `${label}: the dashboard under the new passphrase`);
    const reopened = await page.evaluate(NOTICE);
    check(`${label}: after the change the old passphrase is refused and the new one restores the same checksum`,
      reopened.text.includes(`checksum ${truth.checksum}: identical to what was saved`), reopened.text);

    // Export a snapshot: it is a file of the documented format, unreadable, and Node can open it.
    await page.evaluate(CAPTURE_DOWNLOAD);
    await page.evaluate(clickButton('#keep', 'Vault'));
    await page.waitFor(DIALOG_OPEN, `${label}: the vault menu`);
    await page.evaluate(clickButton(DIALOG, 'Export snapshot'));
    await page.waitFor(`!!document.querySelector('${DIALOG}[open] [name=repeat]')`, `${label}: the export form`);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: PASSPHRASE }));
    const file = await page.waitFor(`window.__download`, `${label}: the exported snapshot`);
    snapshot = Buffer.from(file.base64, 'base64');
    const exportNotice = await page.evaluate(NOTICE);
    const { openSnapshot, compareLedger } = await import('../src/vault/vault.js');
    const { createEngine } = await import('../src/engine/engine.js');
    const opened = await openSnapshot(new Blob([snapshot]), PASSPHRASE);
    const texts = [];
    for (const import_ of opened.imports) texts.push({ name: import_.name, text: await (await import_.file()).text() });
    const verdict = compareLedger(opened.ledger, createEngine().ingest(texts).run);
    check(`${label}: "Export snapshot" downloads ${file.name} (${snapshot.length.toLocaleString()} bytes), which Node opens and replays to the same checksum`,
      /^spendscape-\d{4}-\d\d-\d\d\.spendscape$/.test(file.name) && snapshot.subarray(0, 8).equals(Buffer.from([0x89, 0x53, 0x50, 0x4e, 0x44, 0x0d, 0x0a, 0x1a]))
        && verdict.matches && verdict.now.checksum === truth.checksum && opened.settings.currency === 'USD' && opened.settings.overrides[o.merchant] === o.to && opened.settings.learning === false
        && /Snapshot written .* and checked: opened again, it gives 379 rows/.test(exportNotice.text), JSON.stringify({ name: file.name, verdict, notice: exportNotice.text }));
    const inFile = readableIn(snapshot, needles);
    check(`${label}: nothing of the demo is readable in the snapshot file`, inFile.length === 0, inFile.slice(0, 10).join(' | '));

    // Erase: nothing remains, anywhere, and the open ledger stays in the tab.
    await page.evaluate(clickButton('#keep', 'Vault'));
    await page.waitFor(DIALOG_OPEN, `${label}: the vault menu`);
    await page.evaluate(clickButton(DIALOG, 'Turn off and erase'));
    await page.waitFor(`!!document.querySelector('${DIALOG}[open] form .btn.danger')`, `${label}: the erase question`);
    const question = await page.evaluate(`document.querySelector('${DIALOG}').textContent`);
    await page.evaluate(submitForm(DIALOG));
    await page.waitFor(`${DIALOG_CLOSED} && ${keepIs('off')}`, `${label}: the vault to be erased`);
    const erased = await page.evaluate(STORAGE);
    const stillOpen = await page.evaluate(`({ identity: ${IDENTITY}, dashboard: !document.querySelector('#dashboard').hidden })`);
    check(`${label}: "Turn off and erase" says it cannot be undone and leaves nothing: no database, no localStorage (the learning switch went with the rest), no cookie (the ledger stays open in the tab)`,
      /cannot be undone/.test(question) && erased.databases.length === 0 && Object.keys(erased.local).length === 0 && Object.keys(erased.session).length === 0 && erased.cookie === ''
        && stillOpen.dashboard && stillOpen.identity.loaded === want.loaded, JSON.stringify({ erased, stillOpen }));

    // Off again: the next correction goes where corrections went before.
    await page.evaluate(changeFirstCategory(o.from));
    await page.waitFor(`localStorage.getItem('spendscape.overrides') !== null`, `${label}: the correction in localStorage`);
    const offAgain = await page.evaluate(STORAGE);
    check(`${label}: with the vault off again, a correction is stored in localStorage as before, and no database comes back`,
      offAgain.databases.length === 0 && Object.keys(offAgain.local).join() === 'spendscape.overrides', JSON.stringify(offAgain));

    // On the next visit there is no card and nothing to unlock.
    await page.send('Page.navigate', { url: `${origin}${PREFIX}` });
    await page.waitFor(APP_READY, `${label}: the landing page`);
    await sleep(150);
    check(`${label}: after erase the next visit is an ordinary first visit`,
      await page.evaluate(`document.querySelector('#vaultLanding').hidden && !document.querySelector('#landing').hidden && !document.querySelector('#vaultLinks').hidden`));
    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
  return snapshot;
}

/** A snapshot file opened with the vault off: restored and verified, and every way it can be unusable. */
async function checkSnapshot(cdp, origin, truth, snapshot) {
  const label = 'snapshot';
  const page = await openPage(cdp, `${origin}${PREFIX}`, origin);
  const o = truth.override;
  try {
    if (!snapshot) throw new Error('no snapshot was exported by the vault check');
    await page.waitFor(APP_READY, `${label}: the page's script`);
    await page.evaluate(clickButton('#vaultLinks', 'Open a snapshot file'));   // opens the file dialog; the test chooses for it
    await page.evaluate(chooseSnapshot('ledger.spendscape', snapshot));
    await page.waitFor(DIALOG_OPEN, `${label}: the passphrase question`);
    await page.evaluate(submitForm(DIALOG, { passphrase: 'not the passphrase' }));
    await page.waitFor(`(${DIALOG_MESSAGE}) !== ''`, `${label}: the answer to a wrong passphrase`);
    const wrong = await page.evaluate(DIALOG_MESSAGE);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE }));
    await page.waitFor(`${DASHBOARD_READY} && ${DIALOG_CLOSED} && (${NOTICE}).text !== ''`, `${label}: the restored dashboard`);
    const opened = await page.evaluate(`({ identity: ${IDENTITY}, notice: ${NOTICE}, currency: document.querySelector('#currency').value, learning: document.querySelector('#learning').checked, first: document.querySelector('#txTable select').value, keep: ${KEEP},
      forecast: [...document.querySelectorAll('#forecast .fc-tile-value')].map(n => n.textContent) })`);
    const wantForecast = [];
    for (const m of truth.forecast.months) wantForecast.push(await page.evaluate(money(m.point, m.point >= 1000 ? 0 : 2)));
    const stored = await page.evaluate(STORAGE);
    check(`${label}: a snapshot opens on a device without a vault after a wrong passphrase was refused ("${wrong.slice(0, 48)}…"): same receipt, currency, correction and learning switch (off)`,
      /^That passphrase does not open this snapshot\./.test(wrong) && opened.identity.loaded === truth.expected.loaded && opened.identity.rowsRead === truth.expected.rowsRead
        && opened.currency === 'USD' && !opened.learning && opened.first === o.to && opened.keep.startsWith('is-off:'), JSON.stringify(opened));
    check(`${label}: the page says the opened ledger is the saved one ("${opened.notice.text.slice(0, 70)}…")`,
      opened.notice.tone === 'info' && opened.notice.text.startsWith(`Opened the snapshot: 3 files. ✓ 379 rows, checksum ${truth.checksum}: identical to what was saved`), opened.notice.text);
    check(`${label}: the snapshot holds no forecast; the page makes the engine's own from the opened files (${opened.forecast.join(', ')})`,
      opened.forecast.length === 3 && opened.forecast.every((text, k) => text === wantForecast[k].replace('€', '$')) && /^\$\d/.test(opened.forecast[0]), `${opened.forecast} · expected ${wantForecast} in dollars`);
    check(`${label}: with the vault off, opening a snapshot stores what a session stores (corrections, currency and the switched-off learning in localStorage) and no database`,
      stored.databases.length === 0 && Object.keys(stored.local).sort().join() === 'spendscape.currency,spendscape.learning,spendscape.overrides' && stored.local['spendscape.learning'] === '"off"' && JSON.parse(stored.local['spendscape.overrides'])[o.merchant] === o.to, JSON.stringify(stored));

    // Files that cannot be opened: each has its own sentence, and the open ledger is not touched.
    const damaged = Buffer.from(snapshot);
    damaged[Math.floor(damaged.length / 2)] ^= 0x10;
    const newer = Buffer.from(snapshot);
    newer.writeUInt16BE(7, 8);
    const cases = [
      ['damaged', damaged, /^This snapshot file is damaged or incomplete, so it was not opened\./],
      ['cut short', snapshot.subarray(0, Math.floor(snapshot.length * 0.6)), /^This snapshot file is damaged or incomplete/],
      ['from a newer version', newer, /written by a newer version of Spendscape \(format 7;/],
      ['not a snapshot', Buffer.from('Date,Description,Amount\n2026-03-01,CAFE,-4.50\n'), /^That file is not a Spendscape snapshot\./],
    ];
    const messages = [];
    for (const [, bytes] of cases) {
      await page.evaluate(`document.querySelector('${DIALOG}').close()`);
      await sleep(30);
      await page.evaluate(chooseSnapshot('ledger.spendscape', bytes));
      await page.waitFor(DIALOG_OPEN, `${label}: the passphrase question`);
      await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE }));
      messages.push(await page.waitFor(DIALOG_MESSAGE, `${label}: the message for an unusable file`));
    }
    await page.evaluate(`document.querySelector('${DIALOG}').close()`);
    const untouched = await page.evaluate(`({ identity: ${IDENTITY}, dashboard: !document.querySelector('#dashboard').hidden })`);
    check(`${label}: a damaged file, a file cut short, a newer format and a foreign file each get their own message, and the open ledger stays`,
      cases.every(([, , pattern], k) => pattern.test(messages[k])) && new Set(messages).size === 3 && untouched.dashboard && untouched.identity.loaded === truth.expected.loaded && page.errors.length === 0,
      JSON.stringify({ messages, untouched, errors: page.errors }));

    // A snapshot whose saved checksum is not what its files give: the page must say so, loudly.
    const { writeSnapshot, ledgerFacts } = await import('../src/vault/vault.js');
    const { createEngine } = await import('../src/engine/engine.js');
    const { generateDemoFiles } = await import('../src/demo.js');
    const files = generateDemoFiles();
    const facts = ledgerFacts(createEngine().ingest(files).run);
    const lying = await writeSnapshot(PASSPHRASE, {
      ledger: { ...facts, rows: facts.rows + 1, checksum: 'feedfacefeedface' }, settings: { currency: 'EUR', overrides: {} },
      imports: files.map(f => ({ name: f.name, blob: new Blob([f.text]) })),
    }, { iterations: 1000 });
    await page.evaluate(chooseSnapshot('other.spendscape', Buffer.from(await lying.arrayBuffer())));
    await page.waitFor(DIALOG_OPEN, `${label}: the passphrase question`);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE }));
    await page.waitFor(`${DIALOG_CLOSED} && (${NOTICE}).text.startsWith('⚠')`, `${label}: the warning`);
    const mismatch = await page.evaluate(NOTICE);
    check(`${label}: a restored ledger that is not the saved one is announced as an error with both checksums ("${mismatch.text.slice(0, 44)}…")`,
      mismatch.tone === 'error' && mismatch.text.startsWith('⚠ This is not the ledger that was saved.') && mismatch.text.includes('380 rows, checksum feedfacefeedface')
        && mismatch.text.includes(`379 rows, checksum ${truth.checksum}`) && await page.evaluate(`document.querySelector('#notice').getAttribute('role')`) === 'alert', mismatch.text);

    // A snapshot dropped where bank files go is opened as a snapshot, not read as a CSV.
    await page.evaluate(chooseSnapshot('ledger.spendscape', snapshot, '#fileInput'));
    await page.waitFor(DIALOG_OPEN, `${label}: the passphrase question for a dropped snapshot`);
    const dropped = await page.evaluate(`document.querySelector('${DIALOG} .vault-title').textContent`);
    await page.evaluate(`document.querySelector('${DIALOG}').close()`);
    check(`${label}: a .spendscape file chosen where bank files go is opened as a snapshot ("${dropped}")`, dropped === 'Open a snapshot' && page.errors.length === 0, page.errors.join('\n'));
    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

/** "New file" with the vault open, the vault on an empty ledger, and "?demo" over a locked vault. */
async function checkVaultSession(cdp, origin, truth) {
  const label = 'vault session';
  const page = await openPage(cdp, `${origin}${PREFIX}?demo`, origin);
  const entryCount = dump => dump.databases[0]?.stores[0]?.entries.length ?? 0;
  try {
    await page.waitFor(`${DASHBOARD_READY} && ${APP_READY}`, `${label}: the dashboard`);
    await page.evaluate(clickButton('#keep', 'Keep on this device'));
    await page.waitFor(DIALOG_OPEN, `${label}: the dialog`);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: PASSPHRASE }, { tick: true }));
    await page.waitFor(`${DIALOG_CLOSED} && ${keepIs('good')}`, `${label}: the vault to be on`);
    const on = await page.evaluate(STORAGE);

    // "New file" would delete the kept files: it asks, and "Cancel" changes nothing.
    await page.evaluate(`document.querySelector('#resetBtn').click()`);
    await page.waitFor(DIALOG_OPEN, `${label}: the question before "New file"`);
    const question = await page.evaluate(`document.querySelector('${DIALOG}').textContent`);
    await page.evaluate(clickButton(DIALOG, 'Cancel'));
    await page.waitFor(DIALOG_CLOSED, `${label}: the question to close`);
    const kept = await page.evaluate(`({ dashboard: !document.querySelector('#dashboard').hidden, loaded: (${IDENTITY}).loaded })`);
    check(`${label}: with the vault open, "New file" says it deletes the 3 kept files and "Cancel" leaves ledger and vault alone`,
      /also deletes the 3 kept files from this device/.test(question) && kept.dashboard && kept.loaded === 379 && tagOf(await page.evaluate(STORAGE)) === tagOf(on), question);

    // Confirmed: the landing page, a vault that holds no file, and the status line still there.
    await page.evaluate(`document.querySelector('#resetBtn').click()`);
    await page.waitFor(DIALOG_OPEN, `${label}: the question again`);
    await page.evaluate(submitForm(DIALOG));
    await page.waitFor(`!document.querySelector('#landing').hidden && ${keepIs('good')}`, `${label}: the landing page`);
    const emptied = await waitForSave(page, on, `${label}: the emptied vault to be saved`);
    const landing = await page.evaluate(`({ keep: ${KEEP}, buttons: [...document.querySelectorAll('#vaultLanding button')].map(b => b.textContent).join() })`);
    check(`${label}: confirmed, the kept files are deleted with the ledger (${entryCount(on) - 2} records before, ${entryCount(emptied) - 2} after) and the landing page says the vault is on ("${landing.keep}")`,
      entryCount(on) === 6 && entryCount(emptied) === 3 && /^is-good: Kept on this device, encrypted/.test(landing.keep) && landing.buttons === 'Lock,Vault', JSON.stringify({ landing, keys: emptied.databases[0].stores[0].entries.map(e => e.key) }));

    // What is imported now is saved; the next visit unlocks it.
    await page.evaluate(`document.querySelector('#sampleBtn').click()`);
    await page.waitFor(DASHBOARD_READY, `${label}: the sample`);
    await waitForSave(page, emptied, `${label}: the sample to be saved`);
    // "?demo" on a device with a locked vault opens the sample beside it and saves nothing.
    await page.send('Page.navigate', { url: `${origin}${PREFIX}?demo` });
    await page.waitFor(`${DASHBOARD_READY} && ${keepIs('warn')}`, `${label}: the sample over a locked vault`);
    const beside = await page.evaluate(STORAGE);
    await page.evaluate(changeFirstCategory(truth.override.to));
    await page.waitFor(`[...document.querySelector('#txTable select').options].some(opt => opt.value === '')`, `${label}: a correction beside the vault`);
    const after = await page.evaluate(STORAGE);
    check(`${label}: "?demo" over a locked vault opens the sample, says it is not being saved, and a correction is written nowhere`,
      /A kept ledger is locked\. This tab is not being saved\./.test(await page.evaluate(KEEP)) && tagOf(after) === tagOf(beside) && Object.keys(after.local).length === 0, JSON.stringify(after.local));
    await page.evaluate(clickButton('#keep', 'Unlock'));
    await page.waitFor(DIALOG_OPEN, `${label}: the unlock question`);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE }));
    await page.waitFor(`${DIALOG_CLOSED} && ${keepIs('good')} && (${NOTICE}).text.startsWith('Restored')`, `${label}: the kept ledger`);
    const unlocked = await page.evaluate(`({ notice: ${NOTICE}, first: document.querySelector('#txTable select').value, undo: [...document.querySelector('#txTable select').options].some(opt => opt.value === '') })`);
    check(`${label}: unlocking from there replaces the sample session with the kept ledger, without the correction made beside it`,
      unlocked.notice.text.includes(`379 rows, checksum ${truth.checksum}: identical`) && unlocked.first === truth.override.from && !unlocked.undo, JSON.stringify(unlocked));
    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

/** Two tabs on one vault: the tab that saves second is told and overwrites nothing. */
async function checkTwoTabs(cdp, origin, truth) {
  const label = 'two tabs';
  const first = await openPage(cdp, `${origin}${PREFIX}?demo`, origin);
  let second = null;
  try {
    await first.waitFor(`${DASHBOARD_READY} && ${APP_READY}`, `${label}: the first tab`);
    // A second tab that was open before the vault existed, with a ledger of its own.
    second = await openPage(cdp, `${origin}${PREFIX}?demo`, origin, { shareWith: first });
    await second.waitFor(`${DASHBOARD_READY} && ${APP_READY} && ${keepIs('off')}`, `${label}: the second tab`);
    await first.evaluate(clickButton('#keep', 'Keep on this device'));
    await first.waitFor(DIALOG_OPEN, `${label}: the dialog`);
    await first.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: PASSPHRASE }, { tick: true }));
    await first.waitFor(`${DIALOG_CLOSED} && ${keepIs('good')}`, `${label}: the vault to be on`);
    await second.waitFor(keepIs('warn'), `${label}: the second tab to notice the vault`);
    await second.evaluate(changeFirstCategory(truth.override.to));
    await second.waitFor(`[...document.querySelector('#txTable select').options].some(opt => opt.value === '')`, `${label}: the correction in the second tab`);
    const beside = await second.evaluate(`({ keep: ${KEEP}, local: Object.keys(localStorage) })`);
    check(`${label}: a tab that was open when the vault was turned on elsewhere stops writing to localStorage ("${beside.keep}")`,
      /A kept ledger is locked\. This tab is not being saved\./.test(beside.keep) && beside.local.length === 0, JSON.stringify(beside));

    // Both tabs unlocked. The first saves; the second, which read the vault earlier, must not overwrite that.
    await second.evaluate(clickButton('#keep', 'Unlock'));
    await second.waitFor(DIALOG_OPEN, `${label}: the unlock question`);
    const warns = await second.evaluate(`document.querySelector('${DIALOG}').textContent`);
    await second.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE }));
    await second.waitFor(`${DIALOG_CLOSED} && ${DASHBOARD_READY} && ${keepIs('good')}`, `${label}: the second tab unlocked`);
    const before = await first.evaluate(STORAGE);
    await first.evaluate(setCurrency('GBP'));
    await waitForSave(first, before, `${label}: the first tab's save`);
    await second.waitFor(keepIs('bad'), `${label}: the second tab to stop saving`);
    const stale = await second.evaluate(`({ keep: ${KEEP}, notice: ${NOTICE}, buttons: [...document.querySelectorAll('#keep button')].map(b => b.textContent) })`);
    const mid = await first.evaluate(STORAGE);
    await second.evaluate(setCurrency('JPY'));
    await sleep(400);
    const after = await first.evaluate(STORAGE);
    check(`${label}: unlocking over an open ledger says it replaces it; the tab that did not save is told ("${stale.keep}") and writes nothing afterwards`,
      /replaces the ledger open in this tab/.test(warns) && /Stopped saving: the kept ledger was changed in another tab/.test(stale.keep) && stale.notice.tone === 'error'
        && /changed in another tab/.test(stale.notice.text) && stale.buttons.join() === 'Reload' && tagOf(after) === tagOf(mid) && Object.keys(after.local).length === 0,
      JSON.stringify({ stale, tags: [tagOf(mid), tagOf(after)], local: after.local }));
    await second.send('Page.navigate', { url: `${origin}${PREFIX}` });
    await second.waitFor(`!!document.querySelector('#vaultLanding .vault-card')`, `${label}: the unlock card after a reload`);
    await second.evaluate(submitForm('#vaultLanding', { passphrase: PASSPHRASE }));
    await second.waitFor(`${DASHBOARD_READY} && ${keepIs('good')}`, `${label}: the reloaded tab`);
    check(`${label}: after a reload the second tab opens what the first one saved (currency GBP)`, await second.evaluate(`document.querySelector('#currency').value`) === 'GBP');

    // Erased in one tab: the other finds out and stops, without an error on the page.
    await first.evaluate(clickButton('#keep', 'Vault'));
    await first.waitFor(DIALOG_OPEN, `${label}: the vault menu`);
    await first.evaluate(clickButton(DIALOG, 'Turn off and erase'));
    await first.waitFor(`!!document.querySelector('${DIALOG}[open] form .btn.danger')`, `${label}: the erase question`);
    await first.evaluate(submitForm(DIALOG));
    await first.waitFor(`${DIALOG_CLOSED} && ${keepIs('off')}`, `${label}: the vault to be erased`);
    await second.waitFor(keepIs('off'), `${label}: the second tab to notice the erase`);
    const gone = await second.evaluate(`(async () => ({ notice: ${NOTICE}, databases: (await indexedDB.databases()).length, dashboard: !document.querySelector('#dashboard').hidden }))()`);
    check(`${label}: a vault erased in one tab is reported in the other, which keeps its open ledger and no key ("${gone.notice.text.slice(0, 50)}…")`,
      /no longer on this device/.test(gone.notice.text) && gone.databases === 0 && gone.dashboard, JSON.stringify(gone));
    checkClean(`${label} (first)`, first);
    checkClean(`${label} (second)`, second);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await second?.close().catch(() => {});
    await first.close();
  }
}

/** Storage that is full, and browsers that cannot store or cannot encrypt. */
async function checkVaultLimits(cdp, origin) {
  let label = 'storage full';
  // Room for the demo's vault and not for a 3 MB file. Chrome reads an origin's quota when it
  // first opens the origin's storage, so the limit is set before the page loads.
  let page = await openPage(cdp, `${origin}${PREFIX}?demo`, origin, { before: send => send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 600_000 }) });
  try {
    await page.waitFor(`${DASHBOARD_READY} && ${APP_READY}`, `${label}: the dashboard`);
    await page.evaluate(clickButton('#keep', 'Keep on this device'));
    await page.waitFor(DIALOG_OPEN, `${label}: the dialog`);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: PASSPHRASE }, { tick: true }));
    await page.waitFor(`${DIALOG_CLOSED} && ${keepIs('good')}`, `${label}: the vault to be on`);
    const before = await page.evaluate(STORAGE);
    const rows = Array.from({ length: 60_000 }, (_, i) => `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')},SHOP NUMBER ${i} WITH A LONG NAME,-${(i % 900) + 1}.25`);
    await page.evaluate(chooseFiles([['big.csv', `Date,Description,Amount\n${rows.join('\n')}\n`]]));
    await page.waitFor(keepIs('bad'), `${label}: the failed save`, 60_000);
    const full = await page.evaluate(`({ keep: ${KEEP}, notice: ${NOTICE}, loaded: (${IDENTITY}).loaded, buttons: [...document.querySelectorAll('#keep button')].map(b => b.textContent) })`);
    const during = await page.evaluate(STORAGE);
    check(`${label}: an import that does not fit is in the tab (${full.loaded?.toLocaleString()} rows) and the page says it was not saved ("${full.keep.slice(0, 70)}…")`,
      /^is-bad: Not saved\. This device has no room left to keep the ledger\./.test(full.keep) && full.notice.tone === 'error' && /no room left/.test(full.notice.text) && full.loaded > 60_000
        && full.buttons.join() === 'Try again,Lock,Vault' && page.errors.length === 0, JSON.stringify({ full, errors: page.errors }));
    check(`${label}: the failed save left the vault as it was: same tag, same records, nothing half-written`,
      tagOf(during) === tagOf(before) && during.databases[0].stores[0].entries.length === before.databases[0].stores[0].entries.length,
      JSON.stringify([before, during].map(d => d.databases[0].stores[0].entries.map(e => e.key))));
    // The next visit opens the last save that fitted: the demo, verified.
    await page.send('Page.navigate', { url: `${origin}${PREFIX}` });
    await page.waitFor(`!!document.querySelector('#vaultLanding .vault-card')`, `${label}: the unlock card`);
    await page.evaluate(submitForm('#vaultLanding', { passphrase: PASSPHRASE }));
    await page.waitFor(`${DASHBOARD_READY} && ${keepIs('good')}`, `${label}: the restored dashboard`);
    const reopened = await page.evaluate(`({ notice: ${NOTICE}, loaded: (${IDENTITY}).loaded })`);
    check(`${label}: the next visit opens the last save that fitted, and it verifies (${reopened.loaded} rows)`,
      reopened.loaded === 379 && /^Restored 3 files\. ✓ 379 rows/.test(reopened.notice.text), JSON.stringify(reopened));
    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }

  // A browser that will not store (IndexedDB missing or refused) and one that cannot encrypt.
  const blocked = [
    ['no IndexedDB', `Object.defineProperty(window, 'indexedDB', { get() { return undefined; } });`, /^is-off: Not kept\. This browser will not store data for this page here; a snapshot file still works\./, 'Snapshot file'],
    ['IndexedDB refuses', `IDBFactory.prototype.open = IDBFactory.prototype.databases = function () { throw new DOMException('The operation is insecure.', 'SecurityError'); };`, /^is-off: Not kept\. This browser will not store data/, 'Snapshot file'],
    ['no WebCrypto', `Object.defineProperty(Crypto.prototype, 'subtle', { get() { return undefined; } });`, /^is-off: Not kept\. This page cannot encrypt here/, ''],
  ];
  for (const [name, init, pattern, buttons] of blocked) {
    label = name;
    page = await openPage(cdp, `${origin}${PREFIX}?demo`, origin, { init });
    try {
      await page.waitFor(`${DASHBOARD_READY} && ${APP_READY}`, `${label}: the dashboard`);
      await page.waitFor(`(${KEEP}).includes('Not kept. ')`, `${label}: the status line`, 5000).catch(() => {});
      const shown = await page.evaluate(`({ keep: ${KEEP}, buttons: [...document.querySelectorAll('#keep button')].map(b => b.textContent).join(), loaded: (${IDENTITY}).loaded, links: !document.querySelector('#vaultLinks').hidden })`);
      check(`${label}: the dashboard works, and the page says why it cannot keep the ledger ("${shown.keep}")`,
        pattern.test(shown.keep) && shown.buttons === buttons && shown.loaded === 379 && page.errors.length === 0, JSON.stringify({ shown, errors: page.errors }));
      checkClean(label, page);
    } catch (err) {
      check(`${label}: ${err.message}`, false);
    } finally {
      await page.close();
    }
  }

  // A browser that lists its databases and refuses to open one: found out at the first write.
  label = 'IndexedDB refuses to open';
  page = await openPage(cdp, `${origin}${PREFIX}?demo`, origin, { init: `IDBFactory.prototype.open = function () { throw new DOMException('The operation is insecure.', 'SecurityError'); };` });
  try {
    await page.waitFor(`${DASHBOARD_READY} && ${APP_READY}`, `${label}: the dashboard`);
    await page.evaluate(clickButton('#keep', 'Keep on this device'));
    await page.waitFor(DIALOG_OPEN, `${label}: the dialog`);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: PASSPHRASE }, { tick: true }));
    const refusal = await page.waitFor(DIALOG_MESSAGE, `${label}: the refusal`);
    await page.evaluate(`document.querySelector('${DIALOG}').close()`);
    const after = await page.evaluate(`({ keep: ${KEEP}, buttons: [...document.querySelectorAll('#keep button')].map(b => b.textContent).join(), local: Object.keys(localStorage).length })`);
    check(`${label}: turning the vault on fails with a plain sentence ("${refusal.slice(0, 60)}…"), stores nothing, and the offer is withdrawn`,
      /^This browser will not let the page encrypt or keep data here\./.test(refusal) && /This browser will not store data/.test(after.keep) && after.buttons === 'Snapshot file' && page.errors.length === 0,
      JSON.stringify({ refusal, after, errors: page.errors }));
    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

/**
 * Learning from corrections on the page: the other branches of a corrected merchant follow and
 * are marked, the sheet says why, one action corrects a guess, the switch turns it all off and
 * is remembered, and the vault gives back what was learned without having stored it.
 */
async function checkLearning(cdp, origin, mode) {
  const label = `learning (${mode})`;
  const url = `${origin}${PREFIX}${mode === 'in-process' ? '?engine=sync' : ''}`;
  const page = await openPage(cdp, url, origin);
  const file = ['Date,Description,Amount', '2026-03-09,CONSUM 4521 VALENCIA,-21.50', '2026-03-08,SQ *CONSUM MADRID,-8.25', '2026-03-07,CONSUM 7702 LEON,-12.00',
    '2026-03-06,CONSUM 7702 LEON,4.00', '2026-03-05,TALLER RUIZ,-90.00', '2026-03-04,MERCADONA MADRID,-30.10', '2026-03-01,SALARY ACME,2000.00'].join('\n');
  const state = `({
    rows: [...document.querySelectorAll('#txTable tr')].slice(1).map(tr => [tr.querySelector('.desc').textContent, tr.querySelector('select').value, !!tr.querySelector('.learned-btn')]),
    status: document.querySelector('#learnStatus').textContent, on: document.querySelector('#learning').checked,
    local: Object.fromEntries(Object.entries(localStorage)),
    checksum: document.querySelector('#period .run-fact-sum dd')?.textContent ?? '', engine: document.documentElement.dataset.engine,
  })`;
  const choose = (description, category) => `(() => {
    const row = [...document.querySelectorAll('#txTable tr')].find(tr => tr.querySelector('.desc')?.textContent === ${JSON.stringify(description)});
    const select = row.querySelector('select');
    select.value = ${JSON.stringify(category)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`;
  const learned = shown => shown.rows.filter(([, , mark]) => mark).map(([description, category]) => `${description}: ${category}`).join(', ');
  const marks = n => `document.querySelectorAll('#txTable .learned-btn').length === ${n}`;
  const SHEET = 'dialog.trace-sheet[open]';
  const both = 'SQ *CONSUM MADRID: Groceries, CONSUM 7702 LEON: Groceries';
  try {
    await page.waitFor(`document.querySelector('#dropzone') && !document.querySelector('#landing').hidden`, `${label}: the landing page`);
    await page.waitFor(APP_READY, `${label}: the page's script`);
    await page.evaluate(chooseFiles([['march.csv', file]]));
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#txTable select').length === 7`, `${label}: the dashboard`);
    const before = await page.evaluate(state);
    check(`${label}: with no correction nothing is learned and nothing is stored about it ("${before.status}")`,
      before.engine === mode && before.on && learned(before) === '' && /Nothing to learn from yet/.test(before.status) && !('spendscape.learning' in before.local), JSON.stringify(before));

    await page.evaluate(choose('CONSUM 4521 VALENCIA', 'Groceries'));
    await page.waitFor(marks(2), `${label}: the learned rows`);
    const after = await page.evaluate(state);
    check(`${label}: one correction files the other branches, marked as learned; money in and unlike names stay (${learned(after)})`,
      learned(after) === both && after.status === '2 merchants (2 rows) filed from your 1 correction, marked “learned”.'
        && after.rows.filter(([, , mark]) => !mark).map(([, category]) => category).join() === 'Groceries,Income,Other,Groceries,Income'
        && after.checksum === before.checksum && after.checksum !== '', JSON.stringify(after));
    check(`${label}: only the correction itself is stored`,
      after.local['spendscape.overrides'] === '{"consum valencia":"Groceries"}' && Object.keys(after.local).every(key => ['spendscape.overrides', 'spendscape.currency'].includes(key)), JSON.stringify(after.local));

    // Why: the sheet names the correction and the word, and shows the row.
    await page.evaluate(`(() => { const b = document.querySelector('#txTable .learned-btn'); b.focus(); b.click(); })()`);
    await page.waitFor(`!!document.querySelector('${SHEET} .trace-row')`, `${label}: the sheet`);
    const why = await page.evaluate(`({ heading: document.querySelector('${SHEET} .why h3').textContent, marked: [...document.querySelectorAll('${SHEET} .why mark')].map(m => m.textContent).join(),
      text: document.querySelector('${SHEET} .why-text').textContent, reasons: [...document.querySelectorAll('${SHEET} .why-item')].map(li => [...li.children].map(n => n.textContent).join(' | ')),
      leads: [...document.querySelectorAll('${SHEET} .why-lead')].map(n => n.textContent).join(' '), check: document.querySelector('${SHEET} .trace-check').className, meta: document.querySelector('${SHEET} .trace-meta').textContent })`);
    check(`${label}: the sheet says why ("${why.heading}": ${why.reasons.join('; ')})`,
      why.heading === 'Why Groceries' && why.marked === 'CONSUM' && why.text === 'SQ *CONSUM MADRID' && why.reasons.length === 1
        && why.reasons[0] === 'Consum Valencia | Groceries | shares the word “consum” · 99% alike' && /Without learning it would be Other\./.test(why.leads)
        && /is-match/.test(why.check) && /Groceries \(learned\)$/.test(why.meta), JSON.stringify(why));
    await page.evaluate(`document.querySelector('${SHEET}').close()`);
    await page.waitFor(`document.activeElement?.classList.contains('learned-btn')`, `${label}: the focus back on the mark`);

    // One action corrects it, and the focus stays on the row.
    await page.evaluate(`document.querySelector('#txTable .learned-btn').click()`);
    await page.waitFor(`!!document.querySelector('${SHEET} .why-actions select')`, `${label}: the sheet again`);
    await page.evaluate(`(() => { const s = document.querySelector('${SHEET} .why-actions select'); s.value = 'Dining'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await page.waitFor(`!document.querySelector('${SHEET}') && JSON.parse(localStorage.getItem('spendscape.overrides'))['sq madrid'] === 'Dining' && ${marks(0)}`, `${label}: the corrected guess`);
    await sleep(50);
    const corrected = await page.evaluate(state), focus = await page.evaluate(`document.activeElement?.closest('tr')?.querySelector('.desc')?.textContent ?? document.activeElement?.tagName`);
    check(`${label}: a guess is corrected in one action, and the two corrections that now disagree teach nothing to the third branch ("${corrected.status}")`,
      corrected.rows.find(([d]) => d === 'SQ *CONSUM MADRID')[1] === 'Dining' && corrected.rows.find(([d]) => d === 'CONSUM 7702 LEON')[1] === 'Other'
        && focus === 'SQ *CONSUM MADRID' && /No name is close enough to your 2 corrections yet/.test(corrected.status), JSON.stringify({ corrected, focus }));
    await page.evaluate(choose('SQ *CONSUM MADRID', ''));
    await page.waitFor(marks(2), `${label}: the learned rows again`);

    // The switch: off is the word list plus the corrections, it survives a reload, on leaves no trace.
    await page.evaluate(`document.querySelector('#learning').click()`);
    await page.waitFor(marks(0), `${label}: learning off`);
    const off = await page.evaluate(state);
    await page.send('Page.navigate', { url });
    await page.waitFor(`document.querySelector('#dropzone') && !document.querySelector('#landing').hidden && ${APP_READY}`, `${label}: the page again`);
    await page.evaluate(chooseFiles([['march.csv', file]]));
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#txTable select').length === 7`, `${label}: the dashboard again`);
    const still = await page.evaluate(state);
    check(`${label}: the switch turns it off, also after a reload ("${still.status}"); the correction itself stays`,
      [off, still].every(shown => learned(shown) === '' && !shown.on && shown.rows.find(([d]) => d === 'SQ *CONSUM MADRID')[1] === 'Other' && shown.rows[0][1] === 'Groceries')
        && still.local['spendscape.learning'] === '"off"', JSON.stringify({ off, still }));
    await page.evaluate(`document.querySelector('#learning').click()`);
    await page.waitFor(marks(2), `${label}: learning on again`);
    const again = await page.evaluate(state);
    check(`${label}: on again gives the same categories and leaves no setting behind`, learned(again) === both && !('spendscape.learning' in again.local), JSON.stringify(again));

    // The vault keeps the correction; what was learned from it is worked out again and matches.
    await page.evaluate(clickButton('#keep', 'Keep on this device'));
    await page.waitFor(DIALOG_OPEN, `${label}: the vault's dialog`);
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: PASSPHRASE }, { tick: true }));
    await page.waitFor(`${DIALOG_CLOSED} && ${keepIs('good')}`, `${label}: the vault to be on`);
    await page.send('Page.navigate', { url });
    await page.waitFor(`!!document.querySelector('#vaultLanding .vault-card') && !document.querySelector('#landing').hidden`, `${label}: the unlock card`);
    await page.evaluate(submitForm('#vaultLanding', { passphrase: PASSPHRASE }));
    await page.waitFor(`${DASHBOARD_READY} && ${keepIs('good')} && ${marks(2)}`, `${label}: the restored dashboard`);
    const restored = await page.evaluate(state), notice = await page.evaluate(NOTICE);
    check(`${label}: a restore from the vault verifies and learns the same again`,
      learned(restored) === both && restored.on && JSON.stringify(restored.rows) === JSON.stringify(again.rows) && /identical to what was saved/.test(notice.text) && Object.keys(restored.local).length === 0,
      JSON.stringify({ restored, notice }));

    // With a vault the switch is saved inside it: nothing about it is written beside the vault,
    // and the next unlock puts it back as it was left, with the ledger still verified.
    const kept = await page.evaluate(STORAGE);
    await page.evaluate(`document.querySelector('#learning').click()`);
    await page.waitFor(marks(0), `${label}: learning off with the vault on`);
    const savedOff = await waitForSave(page, kept, `${label}: the switch to be saved`);
    await page.send('Page.navigate', { url });
    await page.waitFor(`!!document.querySelector('#vaultLanding .vault-card') && !document.querySelector('#landing').hidden`, `${label}: the unlock card again`);
    const lockedSwitch = await page.evaluate(`document.querySelector('#learning').checked`);
    await page.evaluate(submitForm('#vaultLanding', { passphrase: PASSPHRASE }));
    await page.waitFor(`${DASHBOARD_READY} && ${keepIs('good')} && document.querySelectorAll('#txTable select').length === 7`, `${label}: the dashboard restored with learning off`);
    const restoredOff = await page.evaluate(state), noticeOff = await page.evaluate(NOTICE);
    check(`${label}: switched off with the vault on, the switch is saved in the vault and nowhere else, and the unlock restores it: same rows, same checksum, "identical", categories as with learning off`,
      Object.keys(savedOff.local).length === 0 && lockedSwitch === true && !restoredOff.on && learned(restoredOff) === '' && JSON.stringify(restoredOff.rows) === JSON.stringify(off.rows)
        && restoredOff.checksum === again.checksum && /identical to what was saved/.test(noticeOff.text) && Object.keys(restoredOff.local).length === 0,
      JSON.stringify({ local: savedOff.local, lockedSwitch, restoredOff, noticeOff }));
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
  await checkEncodings(cdp, origin, 'worker');
  await checkEncodings(cdp, origin, 'in-process');
  await checkReimports(cdp, origin);
  await checkHeatmap(cdp, origin);
  await checkForecast(cdp, origin);
  await checkCents(cdp, origin);
  await checkStoredSettings(cdp, origin);
  const snapshot = await checkVault(cdp, origin, truth);
  await checkSnapshot(cdp, origin, truth, snapshot);
  await checkVaultSession(cdp, origin, truth);
  await checkTwoTabs(cdp, origin, truth);
  await checkVaultLimits(cdp, origin);
  await checkLearning(cdp, origin, 'worker');
  await checkLearning(cdp, origin, 'in-process');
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
