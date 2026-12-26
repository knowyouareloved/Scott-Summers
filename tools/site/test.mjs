// The whole site in real browsers, at the address it will have: `node tools/site/test.mjs`.
//
// The two apps' own browser tests serve one folder at a time. This one serves the repository as GitHub Pages
// will (serve.mjs: everything under /Scott-Summers/), and asks what only that can answer:
//
//   1. does every page load there, with nothing missing, nothing from elsewhere and no error;
//   2. do canonical links and share pictures name addresses that exist on this site;
//   3. a ledger kept at the OLD address of Spendscape, hiroyukisen.com/spendscape/, is on the same origin and
//      therefore in the same browser storage as the new one. Is it seen, can it be opened, is anything lost or
//      overwritten, in both directions and with both open at once?
//
// The old page is taken from this repository's history (commit OLD, whose spendscape/src is what the old
// address serves). In a shallow clone: git fetch --depth=1 origin <OLD>. OLD_SPENDSCAPE=dir uses a folder.
//
//   PLAYWRIGHT=/path/to/node_modules/playwright   use one that is somewhere else
//   BROWSERS=chromium,firefox,webkit              which engines (default: all three)
//   CHROMIUM=/path/to/chrome-headless-shell       another Chrome for "chromium"
//   ONLY=text                                     only the parts whose name contains the text
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { serve, ROOT, PREFIX, HOME } from './serve.mjs';

const OLD = '93f20e814260c70ca0a5b7b7581fe9e8fea92943';
const OLD_PREFIX = '/spendscape/';
const ENGINES = (process.env.BROWSERS || 'chromium,firefox,webkit').split(',').map(s => s.trim()).filter(Boolean);
const ONLY = process.env.ONLY ?? '';
const PASS = 'correct horse battery staple';

let pw;
try { pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright'); } catch {
  console.error('site test: Playwright is not installed. npm install --no-save playwright && npx playwright install, or set PLAYWRIGHT.');
  process.exit(1);
}

const results = [];
let engine = 'files';
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  if (!ok || process.env.VERBOSE) console.log(`${ok ? '✓' : '✗'} ${engine} · ${name}${!ok && detail !== '' ? `\n    ${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1500)}` : ''}`);
}

// ---------- the old page, beside the new one ----------

const scratch = await mkdtemp(path.join(tmpdir(), 'site-test-'));
let old = process.env.OLD_SPENDSCAPE;
if (!old) {
  try {
    const tar = execFileSync('git', ['archive', OLD, 'spendscape'], { cwd: ROOT, maxBuffer: 1 << 28 });
    execFileSync('tar', ['x', '-C', scratch], { input: tar });
    old = path.join(scratch, 'spendscape');
  } catch {
    console.error(`site test: commit ${OLD.slice(0, 7)} is not in this clone. Run: git fetch --depth=1 origin ${OLD}`);
    process.exit(1);
  }
}
const server = await serve({ also: { [OLD_PREFIX]: old } });
const origin = `http://127.0.0.1:${server.address().port}`;
const at = { home: origin + PREFIX, now: `${origin}${PREFIX}spendscape/`, old: origin + OLD_PREFIX, tokyo: `${origin}${PREFIX}tokyo-comps/` };

// ---------- 1 and 2: files, without a browser ----------

const PAGES = ['index.html', 'home/ja.html', 'home/play.html', 'home/play.ja.html', 'home/shape.html', 'home/shape.ja.html', 'spendscape/index.html', 'tokyo-comps/index.html', 'tokyo-comps/data/static.html']
  .filter(f => existsSync(path.join(ROOT, f)));
const NOT_FOR_SEARCH = ['spendscape/tests/index.html', 'spendscape/tests/proto/month.html', 'tokyo-comps/tools/share.html'];
const attribute = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'))?.slice(2).find(v => v !== undefined);
const answers = async url => (await fetch(url)).status;

for (const page of PAGES) {
  const html = (await readFile(path.join(ROOT, page), 'utf8')).replace(/<!--[\s\S]*?-->/g, '');
  const base = new URL(page, at.home), broken = [];
  for (const [tag] of html.matchAll(/<(?:a|link|script|img|source|iframe)\b[^>]*>/gi)) {
    const to = attribute(tag, 'href') ?? attribute(tag, 'src');
    if (!to || /^(data:|mailto:|#)/.test(to)) continue;
    const url = new URL(to, base);
    if (url.origin === new URL(HOME).origin && url.pathname.startsWith(PREFIX)) url.host = base.host, url.protocol = 'http:';
    if (url.origin !== origin) { if (!/^https:$/.test(url.protocol)) broken.push(to); continue; }
    if (!url.pathname.startsWith(PREFIX)) broken.push(`${to} leaves ${PREFIX}`);
    else if (await answers(url) !== 200) broken.push(to);
  }
  check(`${page}: every link inside the site leads to a file that is there`, !broken.length, broken);

  const metas = [...html.matchAll(/<(?:meta|link)\b[^>]*>/gi)].map(m => m[0]);
  const meta = name => metas.map(t => [attribute(t, 'property') ?? attribute(t, 'name') ?? attribute(t, 'rel'), attribute(t, 'content') ?? attribute(t, 'href')]).find(([k]) => k === name)?.[1];
  const own = HOME + page.replace(/index\.html$/, '');
  for (const key of ['canonical', 'og:url']) if (meta(key)) check(`${page}: ${key} is its own new address`, meta(key) === own, meta(key));
  if (/index\.html$/.test(page)) check(`${page}: says which address it wants to be known by`, meta('canonical'));
  const picture = meta('og:image');
  if (picture) check(`${page}: the share picture is on this site`, picture.startsWith(HOME) && await answers(picture.replace(HOME, at.home)) === 200, picture);
  if (!page.includes('/data/')) check(`${page}: search engines may list it`, !/noindex/.test(meta('robots') ?? ''));
}
for (const page of NOT_FOR_SEARCH) check(`${page}: is kept out of search engines`, /<meta name="robots" content="noindex">/.test(await readFile(path.join(ROOT, page), 'utf8')));
check('.nojekyll is there, so every file is served as it is', existsSync(path.join(ROOT, '.nojekyll')));
if (existsSync(path.join(ROOT, '404.html'))) {
  const html = await readFile(path.join(ROOT, '404.html'), 'utf8');
  const links = [...html.matchAll(/(?:href|src)\s*=\s*["']([^"'#]+)["']/g)].map(m => m[1]).filter(to => !/^(data:|https:)/.test(to));
  const wrong = [];
  for (const to of links) if (!to.startsWith(PREFIX) || await answers(origin + to) !== 200) wrong.push(to);
  check('404.html: every link is absolute and leads somewhere (it is shown at any depth)', links.length > 0 && !wrong.length, wrong);
  for (const missing of ['nothing', 'a/b/c.html', 'spendscape/nothing/']) check(`a missing address (${missing}) answers 404 with that page`, await fetch(at.home + missing).then(async r => r.status === 404 && await r.text() === html));
}

// ---------- the browsers ----------

/** A context whose every request and complaint is written down. */
async function visitor(browser, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
  context.setDefaultTimeout(20_000);
  const trouble = [];
  context.on('request', r => { if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) trouble.push(`asked another site: ${r.url()}`); });
  context.on('response', r => { if (r.status() >= 400) trouble.push(`${r.status()} ${r.url().slice(origin.length)}`); });
  const open = async () => {
    const page = await context.newPage();
    page.on('pageerror', e => trouble.push(`error: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') trouble.push(`console: ${m.text()}`); });
    return page;
  };
  return { context, open, trouble };
}
const ledger = page => page.waitForFunction(() => !document.querySelector('#dashboard').hidden && document.querySelectorAll('#txTable tr').length > 1);

async function pagesLoad(browser) {
  if (existsSync(path.join(ROOT, 'index.html'))) {
    const v = await visitor(browser), page = await v.open();
    await page.goto(at.home, { waitUntil: 'networkidle' });
    const to = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.href));
    check('front page: loads clean and leads to both apps', !v.trouble.length && to.some(h => h.startsWith(at.now)) && to.some(h => h.startsWith(at.tokyo)), { trouble: v.trouble, to });
    await v.context.close();
  }
  for (const [name, query] of [['sample', '?demo'], ['Tokyo sample', '?demo=tokyo'], ['sample, without a worker', '?demo&engine=sync']]) {
    const v = await visitor(browser), page = await v.open();
    const workers = [];
    page.on('worker', w => workers.push(w.url()));
    await page.goto(at.now + query);
    await ledger(page);
    await page.waitForLoadState('networkidle');
    const worked = query.includes('sync') || workers.some(u => u.startsWith(at.now));
    check(`Spendscape, ${name}: opens at the new address with its worker and no trouble`, !v.trouble.length && worked, { trouble: v.trouble, workers });
    if (query === '?demo=tokyo') check('Spendscape, Tokyo sample: the company card has its figures', await page.waitForFunction(() => /Seven|セブン|Aeon|Fast Retailing|JR East|East Japan/i.test(document.querySelector('#dashboard').textContent), null, { timeout: 8000 }).then(() => true, () => false));
    await page.emulateMedia({ media: 'print' });
    check(`Spendscape, ${name}: on paper the ledger is still there`, await page.evaluate(() => document.querySelector('#dashboard').getBoundingClientRect().height > 200));
    await v.context.close();
  }
  const v = await visitor(browser), page = await v.open();
  for (const lang of ['en', 'ja']) {
    await page.goto(at.tokyo, { waitUntil: 'networkidle' });
    await page.click(`#lang [data-lang=${lang}]`);
    await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 40)); } });
    await page.waitForLoadState('networkidle');
    check(`Tokyo Comps (${lang}): loads clean, to the last section`, !v.trouble.length && await page.evaluate(() => document.querySelectorAll('#app section').length > 2), v.trouble);
  }
  await page.emulateMedia({ media: 'print' });
  check('Tokyo Comps: on paper the page is still there', await page.evaluate(() => document.querySelector('#app').getBoundingClientRect().height > 500));
  await v.context.close();
}

// ---------- 3: one origin, two addresses, one ledger ----------

const SHEET = 'dialog.vault-sheet';
const press = (page, scope, name) => page.locator(scope).getByRole('button', { name, exact: true }).click();
const status = page => page.evaluate(() => document.querySelector('#dashboard:not([hidden]) #keep .keep-text, #landing:not([hidden]) #vaultLanding .keep-text')?.textContent ?? '');
const tone = (page, name) => page.waitForSelector(`#dashboard:not([hidden]) #keep .keep.is-${name}, #landing:not([hidden]) #vaultLanding .keep.is-${name}`);
const card = page => page.waitForSelector('#landing:not([hidden]) #vaultLanding .vault-card');
async function keep(page) {
  await press(page, '#keep', 'Keep on this device');
  for (const name of ['passphrase', 'repeat']) await page.locator(`${SHEET} [name=${name}]`).fill(PASS);
  await page.locator(`${SHEET} input[required][type=checkbox]`).check();
  await page.locator(`${SHEET} button[type=submit]`).click();
  await tone(page, 'good');
}
async function unlock(page) {
  await card(page);
  await page.locator('#vaultLanding [name=passphrase]').fill(PASS);
  await page.locator('#vaultLanding button[type=submit]').click();
  await ledger(page);
  await tone(page, 'good');
}
const seen = page => page.evaluate(() => ({
  loaded: Number(document.querySelector('#period .run-identity [data-k=loaded]')?.textContent.replace(/\D/g, '') ?? 0),
  currency: document.querySelector('#currency').value,
  notice: document.querySelector('#notice .msg-text')?.textContent ?? '',
  local: Object.keys(localStorage).filter(k => k.startsWith('spendscape.')).sort(),
}));
const currency = async (page, code) => { await page.locator('#currency').selectOption(code); };

/** Everything the vault holds, as one text: two equal texts mean that nothing was written in between. */
const bytes = page => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('spendscape-vault');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const store = open.result.transaction('records').objectStore('records'), keys = store.getAllKeys(), values = store.getAll();
    values.onsuccess = () => { open.result.close(); resolve(JSON.stringify(values.result.map((v, i) => [keys.result[i], typeof v === 'string' ? v : [...new Uint8Array(v.buffer ?? v)].reduce((h, b) => Math.imul(h ^ b, 16777619) >>> 0, 2166136261)]))); };
  };
}));

const vaults = [
  ['a ledger kept at the old address', async v => {
    const before = await v.open();
    await before.goto(`${at.old}?demo`);
    await ledger(before);
    await currency(before, 'GBP');
    await keep(before);
    const kept = await seen(before);
    const after = await v.open();
    await after.goto(at.now);
    await unlock(after);
    const opened = await seen(after);
    check('kept at the old address, it is asked for and opens at the new one, the same rows and settings', opened.loaded === kept.loaded && opened.loaded > 100 && opened.currency === 'GBP' && /identical to what was saved/.test(opened.notice), { kept, opened });
    // the old tab is still open and unlocked: what does it do once the new page has saved?
    await currency(after, 'CHF');
    await tone(after, 'good');
    await tone(before, 'bad');
    await currency(before, 'JPY');
    await new Promise(r => setTimeout(r, 400));
    check('a tab left open at the old address stops saving instead of overwriting', /another tab|changed|stopped/i.test(await status(before)), await status(before));
    await after.goto(at.now);
    await unlock(after);
    check('and what the new page saved is what is there', (await seen(after)).currency === 'CHF', await seen(after));
    check('nothing readable is left beside the vault', !(await seen(after)).local.length, (await seen(after)).local);
  }],
  ['going back to the old address', async v => {
    // The old page reads manifests of format 1. A ledger saved here may hold what that page would drop at its next
    // save (the day of a statement), and then it is format 2: the old page must say so and touch nothing.
    const now = await v.open();
    await now.goto(`${at.now}?demo`);
    await ledger(now);
    await currency(now, 'USD');
    await keep(now);
    const kept = await seen(now), stored = await bytes(now);
    const back = await v.open();
    await back.goto(at.old);
    await card(back);
    await back.locator('#vaultLanding [name=passphrase]').fill(PASS);
    await back.locator('#vaultLanding button[type=submit]').click();
    const said = await back.waitForFunction(() => /newer version/.test(document.querySelector('#vaultLanding')?.textContent ?? '')
      || (!document.querySelector('#dashboard').hidden && 'opened')).then(h => h.jsonValue());
    if (said === 'opened') {
      check('kept at the new address, it also opens at the old one', (await seen(back)).loaded === kept.loaded && (await seen(back)).currency === 'USD', await seen(back));
    } else {
      check('kept at the new address, the old page says a newer version wrote it and leaves every byte alone', await bytes(back) === stored);
      check('and does not offer the ledger as lost or damaged', !/damaged|erase/i.test(await back.evaluate(() => document.querySelector('#vaultLanding .message, #vaultLanding .vault-msg')?.textContent ?? '')));
    }
    await now.goto(at.now);
    await unlock(now);
    check('and the new one opens it again unharmed', /identical to what was saved/.test((await seen(now)).notice) && (await seen(now)).currency === 'USD', await seen(now));
  }],
  ['erased at one address', async v => {
    const [one, two] = [await v.open(), await v.open()];
    await one.goto(`${at.old}?demo`);
    await ledger(one);
    await keep(one);
    await two.goto(at.now);
    await unlock(two);
    await one.goto(at.old);
    await one.evaluate(() => new Promise(resolve => { indexedDB.deleteDatabase('spendscape-vault').onsuccess = resolve; }));
    await currency(two, 'GBP');
    await tone(two, 'off').catch(() => {});
    check('erased at one address, the other says so and keeps what is on the screen', /erased|No longer kept/i.test(await status(two)) && (await seen(two)).loaded > 100, await status(two));
  }],
  ['settings without a vault', async v => {
    const before = await v.open();
    await before.goto(`${at.old}?demo`);
    await ledger(before);
    await currency(before, 'CHF');
    await before.evaluate(() => { localStorage.setItem('tc-theme', 'dark'); });
    const after = await v.open();
    await after.goto(`${at.now}?demo`);
    await ledger(after);
    check('without a vault the settings of the old address are found at the new one', (await seen(after)).currency === 'CHF', await seen(after));
    await after.goto(at.tokyo, { waitUntil: 'networkidle' });
    check('Tokyo Comps keeps its light or dark setting across the move and touches nothing of Spendscape', await after.evaluate(() => document.documentElement.dataset.theme === 'dark' && localStorage.getItem('spendscape.currency') === '"CHF"'), await after.evaluate(() => ({ ...localStorage })));
  }],
];

for (engine of ENGINES) {
  const browser = await pw[engine].launch(engine === 'chromium' && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  try {
    if ('pages load'.includes(ONLY) || !ONLY) await pagesLoad(browser).catch(e => check('pages load: the test ran to its end', false, e.message));
    for (const [name, run] of vaults) {
      if (!name.includes(ONLY)) continue;
      const v = await visitor(browser);
      await run(v).catch(e => check(`${name}: the test ran to its end`, false, e.message));
      check(`${name}: no error on the way`, !v.trouble.length, v.trouble);
      await v.context.close();
    }
  } finally { await browser.close(); }
}
server.close();
await rm(scratch, { recursive: true, force: true });
const failed = results.filter(ok => !ok).length;
console.log(`site test: ${results.length - failed} of ${results.length} checks passed (${ENGINES.join(', ')})`);
process.exit(failed ? 1 : 0);
