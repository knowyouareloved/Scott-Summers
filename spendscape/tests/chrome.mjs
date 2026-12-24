// What the browser tests share: a static server that serves the repo the way GitHub Pages
// does, a headless Chrome found on the machine, and a minimal DevTools protocol client over
// Node's built-in WebSocket. No npm packages.
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PREFIX = '/spendscape/';
export const TIMEOUT = 20_000;

// ---------- static server (repo root under /spendscape/, nothing else) ----------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.csv': 'text/csv; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/** `files`: contents to serve in place of a file of the repo, by its path in it. */
export function startServer(files = {}) {
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    const send = (code, body, type = 'text/plain') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    // Browsers ask the site root for /favicon.ico on pages without an icon link (tests/index.html).
    // That root belongs to the host, not to this repo, so answer "no icon" instead of logging a 404.
    if (pathname === '/favicon.ico') return send(204, '');
    if (!pathname.startsWith(PREFIX)) return send(404, 'not found');
    let rel = decodeURIComponent(pathname.slice(PREFIX.length));
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    if (Object.hasOwn(files, rel)) return send(200, files[rel], MIME[path.extname(rel)] ?? 'application/octet-stream');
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

export async function findChrome() {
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

export async function launch(bin, profileDir) {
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

export async function connect(wsUrl) {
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

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Open a fresh tab on `url` and record everything the page (and any worker it starts) does:
 * console errors, uncaught exceptions, every network request, every worker started.
 */
export async function openPage(cdp, url, origin, { init, shareWith, before } = {}) {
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
