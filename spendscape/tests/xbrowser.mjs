// Optional cross-browser test: `npm run test:xbrowser` (Firefox and WebKit, through Playwright).
//
// tests/browser.mjs stays the install-free test (Chrome over the DevTools protocol) and needs
// nothing but a browser. This one needs Playwright, which the project does not depend on, so it is
// not in package.json; CI installs it for the one job that uses it. To run it:
//
//   npm install --no-save playwright        # leaves package.json alone
//   npx playwright install firefox webkit
//   npm run test:xbrowser
//
//   XBROWSER_ENGINES=firefox,webkit,chromium   which engines (default: firefox,webkit)
//   XBROWSER_PLAYWRIGHT=/path/to/node_modules/playwright   use a Playwright installed elsewhere
//   XBROWSER_OPTIONAL=1                        exit 0 with a message when Playwright is missing
//
// WebKit under Playwright on Linux is Safari's engine, not Safari: it does not have macOS
// Safari's focus behaviour, form controls or download UI.

import { FITS } from './upstream-page.mjs';
import { PLAN_FITS } from './plan-page.mjs';
import http from 'node:http';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREFIX = '/spendscape/';
const TIMEOUT = 20_000;
const ENGINES = (process.env.XBROWSER_ENGINES || 'firefox,webkit').split(',').map(s => s.trim()).filter(Boolean);

// ---------- Playwright, if it is there ----------

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const id of [process.env.XBROWSER_PLAYWRIGHT, 'playwright'].filter(Boolean)) {
    try { return { pw: require(id), version: require(`${id}/package.json`).version }; } catch { /* try the next one */ }
  }
  return null;
}

const loaded = loadPlaywright();
if (!loaded) {
  const msg = [
    'cross-browser test: Playwright is not installed, so nothing was tested.',
    '  It is optional and not a dependency of this project. To run it:',
    '    npm install --no-save playwright && npx playwright install firefox webkit',
    '  or point XBROWSER_PLAYWRIGHT at an existing node_modules/playwright.',
    '  The install-free Chrome test is `npm run test:browser`.',
  ].join('\n');
  if (process.env.XBROWSER_OPTIONAL === '1') { console.log(`${msg}\n  skipped because XBROWSER_OPTIONAL=1`); process.exit(0); }
  console.error(msg);
  process.exit(1);
}
const { pw, version: pwVersion } = loaded;

// ---------- static server (repo root under /spendscape/, like GitHub Pages) ----------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.csv': 'text/csv; charset=utf-8',
};

function startServer() {
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    const send = (code, body, type = 'text/plain') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    if (pathname === '/favicon.ico') return send(204, '');
    if (!pathname.startsWith(PREFIX)) return send(404, 'not found');
    let rel = decodeURIComponent(pathname.slice(PREFIX.length));
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || rel.split('/').some(part => part.startsWith('.'))) return send(404, 'not found');
    try { send(200, await readFile(file), MIME[path.extname(file)] ?? 'application/octet-stream'); } catch { send(404, 'not found'); }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---------- checks ----------

const results = [];
let engineName = '';
function check(name, cond, detail = '') {
  results.push({ engine: engineName, name, ok: !!cond });
  console.log(`${cond ? '✓' : '✗'} ${engineName} · ${name}${!cond && detail ? `\n    ${String(detail).slice(0, 1200)}` : ''}`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const money = (n, code = 'EUR') => new Intl.NumberFormat('en-US', { style: 'currency', currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

// What the engine says in Node about the demo files: every browser must show the same.
async function nodeTruth() {
  const { createEngine } = await import('../src/engine/engine.js');
  const { generateDemoFiles, DEMO_EXPECTED } = await import('../src/demo.js');
  const { run, results: r } = createEngine().ingest(generateDemoFiles());
  return { expected: DEMO_EXPECTED, totals: run.totals, expenses: r.summary.expenses, footers: r.footers.length };
}

async function openPage(browser, origin, url, { route404 } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US', acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const rec = { errors: [], requests: [], offOrigin: [], workers: [] };
  page.on('console', m => { if (m.type() === 'error') rec.errors.push(`console.error: ${m.text()}`); });
  page.on('pageerror', e => rec.errors.push(`pageerror: ${e.message}`));
  page.on('worker', w => rec.workers.push(w.url()));
  context.on('request', r => {
    const u = r.url();
    rec.requests.push(u);
    if (!u.startsWith(origin + '/') && !/^(data|blob|about):/.test(u)) rec.offOrigin.push(u);
  });
  if (route404) await context.route(route404, r => r.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' }));
  await page.goto(url);
  return { page, rec, close: () => context.close() };
}

function checkClean(label, rec, allow = []) {
  const errors = rec.errors.filter(e => !allow.some(re => re.test(e)));
  check(`${label}: no console errors or page errors`, errors.length === 0, errors.join('\n    '));
  check(`${label}: no requests leave the local server (${rec.requests.length} requests)`, rec.offOrigin.length === 0, rec.offOrigin.join('\n    '));
}

const dashboardReady = page => page.waitForFunction(() => !document.querySelector('#dashboard').hidden
  && document.querySelectorAll('#kpis .kpi-value').length >= 4 && document.querySelectorAll('#txTable tr').length > 1, null, { timeout: TIMEOUT });
const receipt = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#period .run-identity [data-k]')]
  .map(b => [b.dataset.k, Number(b.textContent.replace(/[^\d-]/g, ''))])));
const kpis = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#kpis .kpi')]
  .map(k => [k.querySelector('.kpi-label').textContent, k.querySelector('.kpi-value').textContent.trim()])));
const engineShown = page => page.evaluate(() => ({ mode: document.documentElement.dataset.engine, strip: document.querySelector('#period .run-where')?.textContent ?? '' }));
const traceOpen = page => page.waitForFunction(() => {
  const d = document.querySelector('dialog.trace-sheet');
  return !!d && d.open && d.querySelectorAll('.trace-rows li').length > 0 && d.querySelector('.trace-check').textContent.length > 0;
}, null, { timeout: TIMEOUT });
const traceRead = page => page.evaluate(() => {
  const d = document.querySelector('dialog.trace-sheet');
  return { title: d.querySelector('.trace-title').textContent, value: d.querySelector('.trace-value').textContent,
    code: d.querySelector('.trace-code').textContent, check: d.querySelector('.trace-check').textContent, modal: d.matches(':modal') };
});
const traceClosed = async page => {
  await page.waitForFunction(() => !document.querySelector('dialog.trace-sheet')?.open, null, { timeout: 5000 });
  await sleep(120);   // the dialog's close event, which hands the focus back, arrives a task later
};
async function download(page, action) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), action()]);
  return { name: dl.suggestedFilename(), text: await readFile(await dl.path(), 'utf8') };
}

/** ?demo in a worker: receipt, traces by mouse and keyboard, persistence, downloads, storage. */
async function checkDemo(browser, origin, truth) {
  const label = '?demo';
  const s = await openPage(browser, origin, `${origin}${PREFIX}?demo`);
  const { page, rec } = s;
  try {
    await dashboardReady(page);
    const counts = await receipt(page);
    const want = truth.expected;
    check(`${label}: the receipt balances (${counts.rowsRead} = ${counts.loaded} + ${counts.duplicates} + ${counts.quarantined})`,
      ['rowsRead', 'loaded', 'duplicates', 'quarantined'].every(k => counts[k] === want[k]) && counts.rowsRead === counts.loaded + counts.duplicates + counts.quarantined, JSON.stringify(counts));
    const shown = await engineShown(page);
    check(`${label}: the engine ran in a module worker (page "${shown.mode}", strip "${shown.strip}")`,
      shown.mode === 'worker' && shown.strip.includes('in a worker') && rec.workers.some(u => u.endsWith('/src/worker.js')), JSON.stringify({ shown, workers: rec.workers }));
    const k = await kpis(page);
    check(`${label}: Spending ${k.Spending} equals the engine's value in Node`, k.Spending === money(truth.expenses), `expected ${money(truth.expenses)}`);
    const filled = await page.evaluate(() => ({
      ridges: document.querySelectorAll('#range .range-ridge').length, bars: document.querySelectorAll('#monthlyChart rect[data-cat]').length,
      slices: document.querySelectorAll('#donutChart path[data-cat]').length, merchants: document.querySelectorAll('#merchants li').length,
      insights: document.querySelectorAll('#insights li').length, recurring: document.querySelectorAll('#recurring tr').length,
      heat: document.querySelectorAll('#heatmap rect.heat').length, anomalies: document.querySelectorAll('#anomalies tr').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    check(`${label}: every card has content and the page does not scroll sideways`,
      Object.entries(filled).every(([key, v]) => (key === 'overflow' ? v <= 0 : v > 1)) && filled.ridges === truth.footers, JSON.stringify(filled));

    // A trace by a real click; Esc closes it and the focus goes back to the figure.
    await page.locator('#kpis .kpi', { hasText: 'Spending' }).locator('button').click();
    await traceOpen(page);
    const trace = await traceRead(page);
    check(`${label}: the Spending trace is a modal sheet whose rows reproduce ${money(truth.expenses)} to the cent`,
      trace.modal && trace.check.startsWith('✓') && trace.check.includes(money(-truth.expenses)) && trace.value === money(truth.expenses), JSON.stringify(trace));
    await page.keyboard.press('Escape');
    await traceClosed(page);
    check(`${label}: Esc closes the sheet and the focus returns to the Spending figure`,
      await page.evaluate(() => document.activeElement?.closest('.kpi')?.querySelector('.kpi-label').textContent === 'Spending'));

    // Keyboard: Tab into the chart, an arrow moves, the tooltip stays, Enter opens the trace.
    await page.locator('#legend button').last().focus();
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => ({ inChart: !!document.activeElement?.closest('#monthlyChart'), tip: document.activeElement?.dataset?.tip ?? '' }));
    await page.keyboard.press('ArrowRight');
    await sleep(250);   // a scroll caused by the focus may fire pointer events under a resting mouse
    const moved = await page.evaluate(() => ({ tip: document.activeElement?.dataset?.tip ?? '', hidden: document.querySelector('#tooltip').hidden, text: document.querySelector('#tooltip').textContent }));
    await page.keyboard.press('Enter');
    await traceOpen(page);
    const keyTrace = await traceRead(page);
    check(`${label}: a chart mark is reachable by keyboard and keeps its tooltip ("${moved.tip}"), Enter opens "${keyTrace.title}"`,
      first.inChart && moved.tip && moved.tip !== first.tip && !moved.hidden && moved.text === moved.tip && keyTrace.check.startsWith('✓'), JSON.stringify({ first, moved, keyTrace }));
    await page.keyboard.press('Escape');
    await traceClosed(page);
    check(`${label}: after Esc the focus is back on the chart mark`, await page.evaluate(() => !!document.activeElement?.closest('#monthlyChart')));

    // A printed month label of the Range opens that month, not the hidden label beside it.
    const monthLabel = page.locator('#range .range-month.is-printed button.range-label').first();
    const month = await monthLabel.getAttribute('data-month');
    await monthLabel.click();
    await traceOpen(page);
    const monthTrace = await traceRead(page);
    check(`${label}: clicking the Range label of ${month} opens that month, and its footer equals its rows`,
      monthTrace.check.startsWith('✓') && monthTrace.code.includes(month), JSON.stringify(monthTrace));
    await page.locator('.trace-sheet .close').click();
    await traceClosed(page);
    check(`${label}: closing with ✕ returns the focus to the month's label`, await page.evaluate(m => document.activeElement?.dataset?.month === m, month));

    // The forecast chart is laid out in percentages of its plot: every band, line and dot must
    // land inside it in this engine too, and a real click on a forecast month opens its parts.
    const forecast = await page.evaluate(() => {
      const plot = document.querySelector('#forecast .fc-plot').getBoundingClientRect();
      const marks = [...document.querySelectorAll('#forecast .fc-band, #forecast .fc-point, #forecast .fc-actual')].map(n => n.getBoundingClientRect());
      return {
        tiles: document.querySelectorAll('#forecast .fc-tile').length, columns: document.querySelectorAll('#forecast .fc-col').length,
        bands: [...document.querySelectorAll('#forecast .fc-band')].every(n => n.getBoundingClientRect().height >= 2 && n.getBoundingClientRect().width >= 6),
        inside: marks.every(r => r.top >= plot.top - 5 && r.bottom <= plot.bottom + 5 && r.left >= plot.left && r.right <= plot.right),
      };
    });
    const ahead = page.locator('#forecast .fc-col.is-ahead').first();
    await ahead.click();
    await traceOpen(page);
    const forecastTrace = await traceRead(page);
    check(`${label}: the forecast card draws ${forecast.tiles} months after ${forecast.columns - forecast.tiles} replayed ones inside its plot, and a click opens "${forecastTrace.title}"`,
      forecast.tiles === 3 && forecast.columns > 3 && forecast.bands && forecast.inside && forecastTrace.title === 'Forecast for October 2026'
        && forecastTrace.check.startsWith('A forecast is not a sum of rows.'), JSON.stringify({ forecast, forecastTrace }));
    await page.keyboard.press('Escape');
    await traceClosed(page);
    check(`${label}: after Esc the focus is back on the forecast month`, await page.evaluate(() => document.activeElement?.classList.contains('is-ahead') === true));

    // A category correction and the currency survive a reload.
    const from = await page.locator('#txTable select').first().inputValue();
    const to = from === 'Travel' ? 'Education' : 'Travel';
    await page.locator('#txTable select').first().selectOption(to);
    await page.waitForFunction(v => { const sel = document.querySelector('#txTable select'); return sel.value === v && [...sel.options].some(o => o.value === ''); }, to);
    await page.locator('#currency').selectOption('USD');
    await page.waitForFunction(() => /\$/.test(document.querySelector('#kpis .kpi-value').textContent));
    await page.reload();
    await dashboardReady(page);
    const after = await page.evaluate(() => ({ category: document.querySelector('#txTable select').value, currency: document.querySelector('#currency').value, spending: document.querySelector('#kpis .kpi:nth-child(2) .kpi-value').textContent.trim() }));
    check(`${label}: a category correction (${from} → ${to}) and the currency survive a reload (Spending ${after.spending})`,
      after.category === to && after.currency === 'USD' && after.spending === money(truth.expenses, 'USD'), JSON.stringify(after));
    await page.locator('#txTable select').first().selectOption('');
    await page.waitForFunction(v => document.querySelector('#txTable select').value === v, from);

    // Both downloads are real files in this engine.
    await page.locator('#period summary').click();
    const rejected = await download(page, () => page.getByRole('button', { name: /Download quarantined rows/ }).click()).catch(e => ({ error: e.message }));
    check(`${label}: "Download quarantined rows" saves ${want.quarantined} rows (${rejected.name ?? rejected.error})`,
      rejected.name === 'spendscape-quarantined-rows.csv' && rejected.text.trim().split('\n').length === want.quarantined + 1, JSON.stringify(rejected).slice(0, 300));
    const exported = await download(page, () => page.locator('#exportBtn').click()).catch(e => ({ error: e.message }));
    const lines = exported.text?.trim().split('\n') ?? [];
    check(`${label}: "Export CSV" saves ${want.loaded} rows with two decimals (${exported.name ?? exported.error})`,
      exported.name === 'spendscape-categorised.csv' && lines.length === want.loaded + 1 && lines.slice(1).every(l => /,-?\d+\.\d\d$/.test(l)), JSON.stringify(exported).slice(0, 300));

    const stored = await page.evaluate(async () => ({ local: Object.keys(localStorage).sort(), session: Object.keys(sessionStorage),
      idb: indexedDB.databases ? (await indexedDB.databases()).length : 0, cookie: document.cookie }));
    check(`${label}: nothing is stored but category corrections and currency (${stored.local.join(', ')})`,
      stored.local.every(key => ['spendscape.overrides', 'spendscape.currency'].includes(key)) && stored.session.length === 0 && stored.idb === 0 && stored.cookie === '', JSON.stringify(stored));
    checkClean(label, rec);
  } catch (err) {
    check(`${label}: ${err.message.split('\n')[0]}`, false, err.stack);
  } finally {
    await s.close();
  }
}

/** ?demo&engine=sync, and ?demo with src/worker.js answering 404: the same engine in-process. */
async function checkInProcess(browser, origin, truth, { label, query, route404, allow = [] }) {
  const s = await openPage(browser, origin, `${origin}${PREFIX}?${query}`, { route404 });
  const { page, rec } = s;
  try {
    const started = Date.now();
    await dashboardReady(page);
    const ms = Date.now() - started;
    const [counts, shown, k] = [await receipt(page), await engineShown(page), await kpis(page)];
    check(`${label}: the dashboard opens in-process with the same receipt and Spending ${k.Spending} (${ms} ms)`,
      shown.mode === 'in-process' && shown.strip.includes('in-process') && counts.rowsRead === truth.expected.rowsRead && counts.loaded === truth.expected.loaded
        && k.Spending === money(truth.expenses) && ms < 6000, JSON.stringify({ shown, counts, k, ms }));
    checkClean(label, rec, allow);
  } catch (err) {
    check(`${label}: ${err.message.split('\n')[0]}`, false, `${err.stack}\n    ${rec.errors.join('\n    ')}`);
  } finally {
    await s.close();
  }
}

/** Synthetic files through the real file input: several at once, then one that cannot be read. */
async function checkUpload(browser, origin, dir) {
  const label = 'upload';
  const s = await openPage(browser, origin, `${origin}${PREFIX}`);
  const { page, rec } = s;
  const HEADER = 'Date,Description,Amount';
  const rows = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `2026-03-${String(from + i).padStart(2, '0')},SHOP ${(from + i) % 4},-${from + i}.25`);
  const files = {
    'first.csv': [HEADER, ...rows(1, 20), '2026-02-31,IMPOSSIBLE,-5'].join('\n'),
    'second.csv': [HEADER, ...rows(11, 28)].join('\n'),
    'not-a-statement.csv': 'foo,bar,baz\n1,2,3\n',
  };
  const paths = {};
  for (const [name, text] of Object.entries(files)) { paths[name] = path.join(dir, name); await writeFile(paths[name], text); }
  try {
    await page.waitForFunction(() => !document.querySelector('#landing').hidden);
    await page.waitForSelector('#keep .keep', { state: 'attached' });   // the module script has run to its end, where it wires the file input
    await page.locator('#fileInput').setInputFiles([paths['first.csv'], paths['second.csv']]);
    await dashboardReady(page);
    const counts = await receipt(page);
    check(`${label}: two overlapping files become one ledger (${counts.rowsRead} = ${counts.loaded} + ${counts.duplicates} + ${counts.quarantined})`,
      counts.rowsRead === 39 && counts.loaded === 28 && counts.duplicates === 10 && counts.quarantined === 1, JSON.stringify(counts));
    await page.locator('#fileInput').setInputFiles(paths['not-a-statement.csv']);
    await page.waitForFunction(() => !document.querySelector('#notice').hidden, null, { timeout: TIMEOUT });
    const notice = await page.evaluate(() => document.querySelector('#notice .msg-text').textContent);
    check(`${label}: a file that is not a statement is named in a notice and the ledger is kept`, /not-a-statement\.csv/.test(notice) && /date column/.test(notice) && (await receipt(page)).loaded === 28, notice);
    // "New file" and an import with no frame between them: the monthly chart is drawn hidden and
    // again when it gets its width, and WebKit reported that redraw as a ResizeObserver page error.
    for (let i = 0; i < 3; i++) {
      await page.locator('#resetBtn').click();
      await page.locator('#fileInput').setInputFiles(paths['first.csv']);
    }
    await dashboardReady(page);
    // The redraw waits for a frame, which a busy machine can take more than a second to give WebKit.
    const bars = await page.waitForFunction(() => {
      const box = document.querySelector('#monthlyChart');
      return Math.abs(box.querySelector('svg').viewBox.baseVal.width - Math.min(760, box.clientWidth)) <= 1;
    }, null, { timeout: TIMEOUT }).then(() => true, () => false);
    const again = await receipt(page);
    check(`${label}: "New file" then an import at once gives one ledger, bars as wide as their card and no page error`,
      again.rowsRead === 21 && again.loaded === 20 && bars && !rec.errors.some(e => /ResizeObserver/.test(e)),
      JSON.stringify({ again, bars, errors: rec.errors }));
    await page.locator('#resetBtn').click();
    await page.waitForFunction(() => !document.querySelector('#landing').hidden && document.querySelector('#dashboard').hidden);
    check(`${label}: "New file" goes back to the landing page with the focus on the dropzone`, await page.evaluate(() => document.activeElement?.id === 'dropzone'));
    checkClean(label, rec);
  } catch (err) {
    check(`${label}: ${err.message.split('\n')[0]}`, false, err.stack);
  } finally {
    await s.close();
  }
}

/** The vault and the snapshot file with real typing, a real download and a real file chooser. */
async function checkVault(browser, origin, truth, dir) {
  const label = 'vault';
  const s = await openPage(browser, origin, `${origin}${PREFIX}?demo`);
  const { page, rec } = s;
  const PASS = 'correct horse battery staple';
  const { generateDemoFiles } = await import('../src/demo.js');
  const needles = [...new Set(generateDemoFiles().flatMap(f => [f.name, ...f.text.split(/[\r\n,;|\t"]+/)]).map(cell => cell.trim()).filter(cell => cell.length >= 5))];
  // Everything in IndexedDB and localStorage, searched in the page for each needle as UTF-8 and UTF-16.
  const stored = () => page.evaluate(async needles => {
    const done = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const latin = bytes => { let text = ''; for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096)); return text; };
    let haystack = JSON.stringify(Object.entries(localStorage)), records = 0;
    const names = (await indexedDB.databases()).map(db => db.name);
    for (const name of names) {
      const db = await done(indexedDB.open(name));
      for (const storeName of db.objectStoreNames) {
        const store = db.transaction(storeName).objectStore(storeName);
        const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
        records += keys.length;
        haystack += `\n${name}\n${storeName}\n${keys.join('\n')}`;
        for (const value of values) haystack += value instanceof Uint8Array ? latin(value) : JSON.stringify(value);
      }
      db.close();
    }
    const utf8 = new TextEncoder();
    const wide = text => latin(new Uint8Array(new Uint16Array(Array.from(text, c => c.charCodeAt(0))).buffer));
    return { databases: names, records, local: Object.keys(localStorage), bytes: haystack.length,
      readable: needles.filter(text => haystack.includes(latin(utf8.encode(text))) || haystack.includes(wide(text))) };
  }, needles);
  const keep = () => page.evaluate(() => document.querySelector('#dashboard:not([hidden]) #keep .keep')?.className ?? '');
  const notice = () => page.evaluate(() => document.querySelector('#notice .msg-text')?.textContent ?? '');
  const vaultIs = tone => page.waitForSelector(`#dashboard:not([hidden]) #keep .keep.is-${tone}`, { timeout: TIMEOUT });
  try {
    await dashboardReady(page);
    await page.locator('#txTable select').first().selectOption(await page.evaluate(() => (document.querySelector('#txTable select').value === 'Travel' ? 'Education' : 'Travel')));
    await page.waitForFunction(() => localStorage.getItem('spendscape.overrides') !== null);
    const corrected = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('spendscape.overrides')))[0]);
    const before = await stored();
    check(`${label}: off, the search finds the corrected merchant in localStorage and no database exists`,
      before.databases.length === 0 && before.readable.length === 0 && (await page.evaluate(m => localStorage.getItem('spendscape.overrides').includes(m), corrected)), JSON.stringify(before));

    // On, with typed passphrases. The line must turn green without waiting for a permission prompt.
    await page.getByRole('button', { name: 'Keep on this device' }).click();
    await page.getByLabel(/^Passphrase \(/).fill(PASS);
    await page.getByLabel('The same passphrase again').fill(PASS);
    await page.getByLabel(/I understand/).check();
    await page.getByRole('button', { name: 'Keep on this device' }).last().click();
    await vaultIs('good');
    await sleep(150);   // the dialog's close event hands the focus back a task later
    const on = await stored();
    const focus = await page.evaluate(() => document.activeElement?.closest('#keep') !== null && document.activeElement.tagName);
    check(`${label}: on, localStorage is empty and nothing of the demo is readable in ${on.records} stored records (${on.bytes.toLocaleString()} bytes searched for ${needles.length} cells)`,
      on.local.length === 0 && on.databases.join() === 'spendscape-vault' && on.records === 6 && on.readable.length === 0 && !on.readable.includes(corrected), JSON.stringify({ ...on, readable: on.readable.slice(0, 8) }));
    check(`${label}: when the dialog closes, the keyboard focus is on the status line's first button`, focus === 'BUTTON', String(focus));

    // The next visit: the unlock card, a wrong passphrase, then the right one with the Enter key.
    await page.goto(`${origin}${PREFIX}`);
    const field = page.locator('#vaultLanding input[name=passphrase]');
    await field.fill('not the passphrase');
    await field.press('Enter');
    await page.waitForSelector('#vaultLanding .vault-msg:not([hidden])');
    const wrong = await page.locator('#vaultLanding .vault-msg').textContent();
    const stillLocked = await page.evaluate(() => document.querySelector('#dashboard').hidden && document.activeElement?.name === 'passphrase');
    await field.fill(PASS);
    await field.press('Enter');
    await vaultIs('good');
    await dashboardReady(page);
    const counts = await receipt(page);
    const restored = await notice();
    check(`${label}: the next visit asks for the passphrase, answers a wrong one kindly and keeps the focus in the field`,
      /^That passphrase does not open the ledger kept on this device\./.test(wrong) && stillLocked, JSON.stringify({ wrong, stillLocked }));
    check(`${label}: the right passphrase restores the ledger and the page says it is the saved one ("${restored.slice(0, 58)}…")`,
      counts.rowsRead === truth.expected.rowsRead && counts.loaded === truth.expected.loaded && counts.quarantined === truth.expected.quarantined
        && /^Restored 3 files\. ✓ 379 rows, checksum [0-9a-f]{16}: identical to what was saved/.test(restored)
        && (await page.evaluate(m => [...document.querySelectorAll('#txTable select')].some(sel => [...sel.options].some(o => o.value === '')), corrected)), JSON.stringify({ counts, restored }));

    // A snapshot through a real download, read back here in Node.
    await page.getByRole('button', { name: 'Manage', exact: true }).click();
    await page.getByRole('button', { name: 'Export snapshot' }).click();
    await page.getByLabel(/^Passphrase for the file/).fill(PASS);
    await page.getByLabel('The same passphrase again').fill(PASS);
    const [saved] = await Promise.all([page.waitForEvent('download', { timeout: TIMEOUT }), page.getByRole('button', { name: 'Export snapshot' }).last().click()]);
    const file = path.join(dir, `${engineName}-${saved.suggestedFilename()}`);
    await saved.saveAs(file);
    const bytes = await readFile(file);
    const { openSnapshot, compareLedger } = await import('../src/vault/vault.js');
    const { createEngine } = await import('../src/engine/engine.js');
    const opened = await openSnapshot(new Blob([bytes]), PASS);
    const texts = [];
    for (const import_ of opened.imports) texts.push({ name: import_.name, text: await (await import_.file()).text() });
    const verdict = compareLedger(opened.ledger, createEngine().ingest(texts).run);
    const haystack = bytes.toString('latin1');
    const inFile = needles.filter(text => haystack.includes(Buffer.from(text).toString('latin1')) || haystack.includes(Buffer.from(text, 'utf16le').toString('latin1')));
    check(`${label}: "Export snapshot" downloads ${saved.suggestedFilename()} (${bytes.length.toLocaleString()} bytes): unreadable, and Node replays it to the saved checksum`,
      /^spendscape-\d{4}-\d\d-\d\d\.spendscape$/.test(saved.suggestedFilename()) && bytes[0] === 0x89 && bytes.subarray(1, 5).toString() === 'SPND' && inFile.length === 0 && verdict.matches
        && opened.settings.overrides[corrected] !== undefined, JSON.stringify({ verdict, inFile: inFile.slice(0, 8) }));

    // Erase, then open the snapshot on what is now a device without a vault.
    await page.getByRole('button', { name: 'Manage', exact: true }).click();
    await page.getByRole('button', { name: 'Turn off and erase' }).click();
    await page.locator('.vault-sheet button[type=submit]').click();
    await vaultIs('off');
    const erased = await stored();
    check(`${label}: "Turn off and erase" leaves no database and nothing in localStorage`, erased.databases.length === 0 && erased.local.length === 0 && erased.records === 0, JSON.stringify(erased));
    await page.goto(`${origin}${PREFIX}`);
    await page.waitForSelector('#vaultLinks button');
    const cardAfterErase = await page.locator('#vaultLanding .vault-card').count();
    await page.locator('#snapshotInput').setInputFiles(file);
    await page.getByLabel('Passphrase of this file').fill(PASS);
    await page.getByLabel('Passphrase of this file').press('Enter');
    await dashboardReady(page);
    await page.waitForFunction(() => /^Opened the snapshot/.test(document.querySelector('#notice .msg-text')?.textContent ?? ''), null, { timeout: TIMEOUT });
    const reopened = await notice();
    check(`${label}: after erase there is nothing to unlock, and the snapshot file opens to the same ledger ("${reopened.slice(0, 50)}…")`,
      cardAfterErase === 0 && /^Opened the snapshot: 3 files\. ✓ 379 rows, checksum [0-9a-f]{16}: identical/.test(reopened) && (await receipt(page)).loaded === truth.expected.loaded
        && (await stored()).databases.length === 0, reopened);
    checkClean(label, rec);
  } catch (err) {
    check(`${label}: ${err.message.split('\n')[0]}`, false, `${err.stack}\n    ${rec.errors.join('\n    ')}`);
  } finally {
    await s.close();
  }
}

/** One correction on the page: the other branches follow, the sheet says why, the switch undoes it. */
async function checkLearning(browser, origin) {
  const label = 'learning';
  const s = await openPage(browser, origin, `${origin}${PREFIX}`);
  const { page, rec } = s;
  const text = 'Date,Description,Amount\n2026-03-09,CONSUM 4521 VALENCIA,-21.50\n2026-03-08,SQ *CONSUM MADRID,-8.25\n2026-03-05,TALLER RUIZ,-90.00\n';
  const row = description => page.locator('#txTable tr', { hasText: description });
  try {
    await page.locator('#fileInput').setInputFiles({ name: 'march.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
    await dashboardReady(page);
    await row('CONSUM 4521').locator('select').selectOption('Groceries');
    await row('SQ *CONSUM').locator('.learned-btn').click();
    await traceOpen(page);
    const reason = await page.locator('.trace-sheet .why-shared').first().textContent();
    const marked = await page.locator('.trace-sheet .why mark').allTextContents();
    await page.keyboard.press('Escape');
    await traceClosed(page);
    const followed = await row('SQ *CONSUM').locator('select').inputValue(), others = await page.locator('#txTable .learned-btn').count();
    await page.locator('#learning').uncheck();
    await page.waitForFunction(() => !document.querySelector('#txTable .learned-btn'));
    const off = await row('SQ *CONSUM').locator('select').inputValue();
    check(`${label}: the other branch follows a correction (${followed}: ${reason}), and with the switch off it does not (${off})`,
      followed === 'Groceries' && others === 1 && off === 'Other' && marked.join() === 'CONSUM' && /^shares the word “consum”/.test(reason), JSON.stringify({ followed, others, off, marked, reason }));
    checkClean(label, rec);
  } catch (err) {
    check(`${label}: ${err.message.split('\n')[0]}`, false, err.stack);
  } finally {
    await s.close();
  }
}

/** The Tokyo demo with the committed company file: the card adds up, opens, and fits a narrow phone. */
async function checkUpstream(browser, origin) {
  const label = 'upstream';
  const s = await openPage(browser, origin, `${origin}${PREFIX}?demo=tokyo`);
  const { page, rec } = s;
  const yen = text => Number(text.replace(/[^\d]/g, ''));
  try {
    await page.locator('#upstream .up-company').first().waitFor();
    const lead = await page.locator('.up-lead button').textContent();
    const sums = (await page.locator('.up-money').allTextContents()).map(yen);
    await page.locator('.up-lead button').click();
    await traceOpen(page);
    const verdict = await page.locator('.trace-check').textContent();
    await page.keyboard.press('Escape');
    await traceClosed(page);
    check(`${label}: ${lead} is the sum of its ${sums.length} companies and of the rows it opens`,
      sums.length > 3 && sums.reduce((a, b) => a + b, 0) === yen(lead) && verdict.startsWith('✓'), JSON.stringify({ lead, sums, verdict }));
    for (const toggle of await page.locator('.up-toggle').all()) await toggle.click();
    const wide = [];
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(150);
      wide.push(...(await page.evaluate(FITS)).map(what => `${width}: ${what}`));
    }
    const sources = await page.locator('.up-more', { hasText: /Annual report S[0-9A-Z]{7}, filed \d{4}-\d\d-\d\d/ }).count();
    check(`${label}: with every line open the card fits 320 and 390 px, and every company names its report`, !wide.length && sources === sums.length, JSON.stringify({ wide: wide.slice(0, 6), sources }));
    checkClean(label, rec);
  } catch (err) {
    check(`${label}: ${err.message.split('\n')[0]}`, false, err.stack);
  } finally {
    await s.close();
  }
}

/** The plan ahead and the day it starts from: typed, changed and folded open in this engine, at three widths. */
async function checkPlan(browser, origin) {
  const label = 'plan';
  const s = await openPage(browser, origin, `${origin}${PREFIX}?demo`);
  const { page, rec } = s;
  try {
    await page.waitForFunction(() => /Its record|No plan this long/.test(document.querySelector('.plan-record')?.textContent ?? ''));
    await page.locator('#planAmount').fill('100000');
    const sure = await page.locator('.plan-words').textContent();
    await page.locator('#planPeriod').selectOption('year');
    await page.locator('#planBill').selectOption({ index: 2 });
    await page.waitForFunction(() => document.querySelectorAll('.plan-other').length === 3);
    const difference = await page.locator('.plan-difference').textContent();
    await page.locator('.plan-details summary').click();
    await page.locator('#forecast [data-k="day"]').click();
    await page.locator('#statementDay').fill('2026-10-02');
    await page.locator('.day-form button[type=submit]').click();
    await page.waitForFunction(() => /2 October 2026/.test(document.querySelector('#planAsOf').textContent) && document.querySelectorAll('.plan-other').length === 3);
    const said = await page.locator('.day-line').textContent();
    check(`${label}: an amount is typed and answered ("${sure}"), a bill cancelled ("${difference.slice(0, 60)}…") and the day changed with the date field`,
      sure === 'More than 19 in 20' && /less is spent by the end of December 2026/.test(difference) && said.startsWith('The forecast starts from 2 October 2026, as you said.'), JSON.stringify({ sure, difference, said }));
    const wide = [];
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(150);
      wide.push(...(await page.evaluate(PLAN_FITS)).map(what => `${width}: ${what}`));
    }
    check(`${label}: the card fits 320, 390 and 1,280 px with everything open`, !wide.length, JSON.stringify(wide.slice(0, 6)));
    checkClean(label, rec);
  } catch (err) {
    check(`${label}: ${err.message.split('\n')[0]}`, false, err.stack);
  } finally {
    await s.close();
  }
}

async function checkUnitTests(browser, origin) {
  const label = 'tests/index.html';
  const s = await openPage(browser, origin, `${origin}${PREFIX}tests/index.html`);
  const { page, rec } = s;
  try {
    await page.waitForFunction(() => /^[✓✗]/.test(document.title), null, { timeout: 120_000 });
    const title = await page.title();
    const lines = (await page.evaluate(() => document.getElementById('out').textContent)).trim().split('\n');
    const failed = lines.flatMap((l, i) => (l.startsWith('✗') ? [`${l} ${(lines[i + 1] ?? '').trim()}`] : [])).join('\n    ');
    check(`${label}: all tests pass in this engine (${lines.at(-1)})`, title === '✓ all passed', failed || title);
    checkClean(label, rec);
  } catch (err) {
    check(`${label}: ${err.message.split('\n')[0]}`, false, err.stack);
  } finally {
    await s.close();
  }
}

// ---------- main ----------

const server = await startServer();
const origin = `http://127.0.0.1:${server.address().port}`;
const dir = await mkdtemp(path.join(tmpdir(), 'spendscape-xbrowser-'));
const versions = {};
let crashed = null;
try {
  const truth = await nodeTruth();
  console.log(`cross-browser test · Playwright ${pwVersion} · ${origin}${PREFIX}\n`);
  for (const name of ENGINES) {
    engineName = name;
    if (!pw[name]) { check(`"${name}" is not an engine Playwright knows (chromium, firefox, webkit)`, false); continue; }
    let browser;
    try {
      browser = await pw[name].launch();
    } catch (err) {
      check(`the browser starts (if it is not downloaded: npx playwright install ${name})`, false, err.message.split('\n')[0]);
      continue;
    }
    versions[name] = browser.version();
    console.log(`--- ${name} ${versions[name]} ---`);
    try {
      await checkDemo(browser, origin, truth);
      await checkInProcess(browser, origin, truth, { label: '?demo&engine=sync', query: 'demo&engine=sync' });
      // The 404 itself is the one error a browser may log here.
      await checkInProcess(browser, origin, truth, { label: 'worker 404', query: 'demo', route404: '**/src/worker.js', allow: [/worker\.js/i, /404/, /MIME type/i] });
      await checkUpload(browser, origin, dir);
      await checkVault(browser, origin, truth, dir);
      await checkLearning(browser, origin);
      await checkUpstream(browser, origin);
      await checkPlan(browser, origin);
      await checkUnitTests(browser, origin);
    } finally {
      await browser.close();
    }
  }
} catch (err) {
  crashed = err;
} finally {
  server.close();
  server.closeAllConnections?.();
  await rm(dir, { recursive: true, force: true }).catch(() => {});
}

if (crashed) { console.error(`\ncross-browser test could not run: ${crashed.stack ?? crashed}`); process.exit(1); }
console.log('');
for (const name of ENGINES) {
  const mine = results.filter(r => r.engine === name);
  console.log(`${name}${versions[name] ? ` ${versions[name]}` : ''}: ${mine.filter(r => r.ok).length}/${mine.length} checks passed`);
}
process.exit(results.some(r => !r.ok) || !results.length ? 1 : 0);
