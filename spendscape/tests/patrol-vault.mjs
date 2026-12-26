// The kept ledger under attack, through the real page in real browsers: `npm run test:vault`.
//
// tests/browser.mjs and tests/xbrowser.mjs walk through the vault the way it is meant to be
// used. This one does what they do not: it locks at the wrong moment, drops files on an open
// question, works in two tabs at once, closes a tab half-way, and reads the browser's profile
// on disk for what must not be there. Every check here failed once. Like tests/xbrowser.mjs it
// needs Playwright, which the project does not depend on, and takes the same variables
// (XBROWSER_ENGINES, default all three; XBROWSER_PLAYWRIGHT; XBROWSER_OPTIONAL).
// PATROL_ONLY=text runs only the scenarios whose name contains the text.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startServer, PREFIX, TIMEOUT, sleep } from './chrome.mjs';

const ENGINES = (process.env.XBROWSER_ENGINES || 'chromium,firefox,webkit').split(',').map(s => s.trim()).filter(Boolean);
const ONLY = process.env.PATROL_ONLY ?? '';
const PASS = 'correct horse battery staple';
const OTHER_PASS = 'nine quiet lamps under a bridge';

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const id of [process.env.XBROWSER_PLAYWRIGHT, 'playwright'].filter(Boolean)) {
    try { return require(id); } catch { /* try the next one */ }
  }
  return null;
}
const pw = loadPlaywright();
if (!pw) {
  console.log('vault patrol: Playwright is not installed, so nothing was tested (tests/xbrowser.mjs says how to install it).');
  process.exit(process.env.XBROWSER_OPTIONAL === '1' ? 0 : 1);
}

const server = await startServer();
const home = `http://127.0.0.1:${server.address().port}${PREFIX}`;
const results = [];
let engine = '';
function check(name, cond, detail = '') {
  results.push(Boolean(cond));
  console.log(`${cond ? '✓' : '✗'} ${engine} · ${name}${!cond && detail ? `\n    ${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1200)}` : ''}`);
}

// ---------- the page, as a person uses it ----------

const SHEET = 'dialog.vault-sheet';
const ready = page => page.waitForFunction(() => !document.querySelector('#dashboard').hidden && document.querySelectorAll('#txTable tr').length > 1);
/** Wait for the status line to have this tone: off, good, busy, warn or bad. */
const tone = (page, name) => page.waitForSelector(`#dashboard:not([hidden]) #keep .keep.is-${name}, #landing:not([hidden]) #vaultLanding .keep.is-${name}`);
const card = page => page.waitForSelector('#landing:not([hidden]) #vaultLanding .vault-card');
const press = (page, scope, name) => page.locator(scope).getByRole('button', { name, exact: true }).click();
const submit = page => page.locator(`${SHEET} button[type=submit]`).click();

async function openDemo(page, at = '?demo') {
  await page.goto(home + at);
  await ready(page);
}
async function fill(page, values, scope = SHEET) {
  for (const [name, value] of Object.entries(values)) await page.locator(`${scope} [name=${name}]`).fill(value);
}
async function startKeeping(page, passphrase = PASS) {
  await press(page, '#keep', 'Keep on this device');
  await fill(page, { passphrase, repeat: passphrase });
  await page.locator(`${SHEET} input[required][type=checkbox]`).check();
  await submit(page);
}
async function keep(page, passphrase = PASS) {
  await startKeeping(page, passphrase);
  await tone(page, 'good');
}
async function unlock(page, passphrase = PASS) {
  await card(page);
  await fill(page, { passphrase }, '#vaultLanding');
  await page.locator('#vaultLanding button[type=submit]').click();
  await ready(page);
}
/** Drop files on the page: [[name, text or bytes], …]. */
const drop = (page, files) => page.evaluate(list => {
  const data = new DataTransfer();
  for (const [name, content] of list) data.items.add(new File([typeof content === 'string' ? content : new Uint8Array(content)], name));
  document.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
}, files);
const setCurrency = (page, code) => page.locator('#currency').selectOption(code);

const shown = page => page.evaluate(() => {
  const text = node => (node && !node.closest('[hidden]') ? node.textContent : '');
  const sheet = document.querySelector('dialog.vault-sheet');
  return {
    status: text(document.querySelector('#dashboard:not([hidden]) #keep .keep-text') ?? document.querySelector('#landing:not([hidden]) #vaultLanding .keep-text')),
    notice: text(document.querySelector('#notice .msg-text')) || text(document.querySelector('#vaultLanding > .message')),
    card: Boolean(document.querySelector('#landing:not([hidden]) #vaultLanding .vault-card')),
    dashboard: !document.querySelector('#dashboard').hidden,
    loaded: Number(document.querySelector('#period .run-identity [data-k=loaded]')?.textContent.replace(/\D/g, '') ?? 0),
    currency: document.querySelector('#currency').value,
    question: sheet?.open ? sheet.querySelector('.vault-title').textContent : '',
    message: text(sheet?.querySelector('.vault-msg')),
    local: Object.keys(localStorage).sort(),
  };
});

const ROW = 'Date,Description,Amount\n2026-03-01,CAFE NERO,-4.50\n';

// ---------- scenarios ----------

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

/** Every file under `dir`. */
async function filesUnder(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await filesUnder(file)); else if (entry.isFile()) found.push(file);
  }
  return found;
}

/** Which of `texts` can be read, as UTF-8 or UTF-16, in the files of a browser profile. */
async function readableOnDisk(dir, texts) {
  const found = new Set();
  for (const file of await filesUnder(dir)) {
    const bytes = await readFile(file).catch(() => Buffer.alloc(0));
    for (const text of texts) if (bytes.includes(text) || bytes.includes(Buffer.from(text, 'utf16le'))) found.add(text);
  }
  return [...found];
}

scenario('a shown passphrase and the disk', async () => {
  // Chrome's crash recovery writes the text fields of every page to the profile. Only the full
  // browser does that, not the headless shell, and a plain field on the same page proves it does.
  const dir = await mkdtemp(path.join(tmpdir(), 'spendscape-profile-'));
  const context = await pw[engine].launchPersistentContext(dir, {
    ...(engine === 'chromium' ? { channel: 'chromium' } : {}), headless: true, firefoxUserPrefs: { 'browser.sessionstore.interval': 500 },
  });
  try {
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(TIMEOUT);
    await openDemo(page);
    await press(page, '#keep', 'Keep on this device');
    await page.locator(`${SHEET} [name=passphrase]`).pressSequentially('hiddenquartz lamps');
    const show = page.locator(`${SHEET} .vault-check input`).first();
    await show.check();
    await page.locator(`${SHEET} [name=repeat]`).pressSequentially('shownquartz lamps');
    const type = await page.locator(`${SHEET} [name=repeat]`).getAttribute('type');
    await sleep(2500);
    await show.uncheck();
    await page.evaluate(() => { const plain = document.createElement('input'); plain.id = 'plain'; document.querySelector('dialog.vault-sheet').prepend(plain); });
    await page.locator('#plain').pressSequentially('plainneedle');
    let found = [];
    for (let tries = 0; tries < 20 && !found.includes('plainneedle'); tries++) {
      await sleep(500);
      found = await readableOnDisk(dir, ['hiddenquartz', 'shownquartz', 'plainneedle']);
    }
    check(`a passphrase typed with "Show passphrases" ticked is not in the browser's profile on disk (a plain text field ${found.includes('plainneedle') ? 'is' : 'is not either, in this build'})`,
      type === 'text' && !found.includes('hiddenquartz') && !found.includes('shownquartz'), { type, found });
  } finally {
    await context.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
});

/** Make every write to IndexedDB fail as on a full disk, until `window.__room = true`. */
const fillDisk = page => page.evaluate(() => {
  const { put } = IDBObjectStore.prototype;
  window.__room = false;
  IDBObjectStore.prototype.put = function (...args) {
    if (!window.__room) throw new DOMException('no room', 'QuotaExceededError');
    return put.apply(this, args);
  };
});

scenario('lock from an address with a #', async ({ open }) => {
  const page = await open();
  await page.goto(`${home}#somewhere`);
  await press(page, '#landing', 'Explore with sample data');
  await ready(page);
  await keep(page);
  await press(page, '#keep', 'Lock');
  await card(page).catch(() => {});
  const after = await shown(page);
  check('"Lock" closes the ledger also when the address ends in a #', after.card && !after.dashboard, after);
});

scenario('lock with a change that is not saved', async ({ open }) => {
  const page = await open();
  await openDemo(page);
  await keep(page);
  await fillDisk(page);
  await setCurrency(page, 'GBP');
  await tone(page, 'bad');
  await press(page, '#keep', 'Lock');
  await page.waitForSelector(`${SHEET}[open]`, { timeout: 3000 }).catch(() => {});
  const asked = await shown(page);
  check(`"Lock" with an unsaved change asks first ("${asked.question}")`, asked.question === 'Lock without saving?' && asked.dashboard, asked);
  await page.keyboard.press('Enter');   // the question starts on Cancel, so a second Enter loses nothing
  await page.waitForFunction(() => !document.querySelector('dialog.vault-sheet').open);
  const stayed = await shown(page);
  check('Enter on the question is "Cancel", which leaves the ledger open and says it is not saved', stayed.dashboard && stayed.currency === 'GBP' && /^Not saved\./.test(stayed.status), stayed);
  const question = page.waitForEvent('dialog', { timeout: 3000 }).then(async dialog => { const type = dialog.type(); await dialog.dismiss(); return type; }, () => 'none');
  await page.close({ runBeforeUnload: true });
  check('closing the tab on an unsaved change is asked about too', await question === 'beforeunload' && !page.isClosed());
  await page.evaluate(() => { window.__room = true; });
  await press(page, '#keep', 'Try again');
  await tone(page, 'good');
  await press(page, '#keep', 'Lock');
  await unlock(page);
  check('once it could be saved, "Lock" does not ask, and the change is there after unlocking', (await shown(page)).currency === 'GBP');
  await fillDisk(page);
  await setCurrency(page, 'JPY');
  await tone(page, 'bad');
  await press(page, '#keep', 'Lock');
  await submit(page);
  await unlock(page);
  check('"Lock and lose the change" locks, and the ledger kept before it opens', (await shown(page)).currency === 'GBP');
});

scenario('lock while the save it waits for finds the vault erased', async ({ open }) => {
  const page = await open();
  await openDemo(page);
  await keep(page);
  // Erased from outside, without a message to the tab; then a change and "Lock" at once.
  await page.evaluate(() => new Promise(resolve => { indexedDB.deleteDatabase('spendscape-vault').onsuccess = resolve; }));
  await page.evaluate(() => {
    const currency = document.querySelector('#currency');
    currency.value = 'GBP';
    currency.dispatchEvent(new Event('change', { bubbles: true }));
    [...document.querySelectorAll('#keep button')].find(b => b.textContent === 'Lock').click();
  });
  await tone(page, 'off').catch(() => {});
  await sleep(300);
  const after = await shown(page);
  check('"Lock" does not throw away the only copy of a ledger that was erased meanwhile', after.dashboard && /^No longer kept: it was erased in another tab/.test(after.status), after);
});

scenario('a page brought back from memory', async ({ open }) => {
  // Playwright switches the browsers' back/forward cache off, so the two events are given by hand.
  const page = await open();
  await openDemo(page);
  await keep(page);
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  const away = await page.evaluate(() => getComputedStyle(document.querySelector('#kpis')).visibility);
  await page.goto(home);   // without "?demo" a reload has no sample to show
  await unlock(page);
  await page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
  await card(page).catch(() => {});
  const back = await shown(page);
  check('an open ledger that the browser put away and brings back with "Back" comes back locked', away === 'hidden' && back.card && !back.dashboard, { away, back });
});

scenario('files dropped on an open question', async ({ open }) => {
  const page = await open();
  await openDemo(page);
  await press(page, '#keep', 'Keep on this device');
  await drop(page, [['late.csv', ROW]]);
  await sleep(600);
  const csv = await shown(page);
  await drop(page, [['old.spendscape', ROW]]);
  await sleep(200);
  const snapshot = await shown(page);
  check(`files dropped while a question is open are refused, in the question ("${csv.message}")`,
    csv.loaded === 379 && /^Nothing was opened or imported/.test(csv.message) && snapshot.question === 'Keep this ledger on this device', { csv, snapshot });
  await press(page, SHEET, 'Cancel');
  await drop(page, [['late.csv', ROW]]);
  await page.waitForFunction(() => document.querySelector('#period .run-identity [data-k=loaded]').textContent.includes('380'));
  check('after the question is closed the same file is imported', true);
});

scenario('a question that is being carried out', async ({ open }) => {
  const page = await open();
  await openDemo(page);
  // Hold the key derivation, so that the form is at work for as long as this takes.
  await page.evaluate(() => {
    const { deriveKey } = SubtleCrypto.prototype;
    SubtleCrypto.prototype.deriveKey = async function (...args) { await new Promise(resolve => { window.__go = resolve; }); SubtleCrypto.prototype.deriveKey = deriveKey; return deriveKey.apply(this, args); };
  });
  await startKeeping(page);
  await page.waitForFunction(() => window.__go);
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Escape'); await sleep(60); }
  await drop(page, [['snapshot.spendscape', ROW]]);
  await sleep(200);
  const during = await shown(page);
  await page.evaluate(() => window.__go());
  await tone(page, 'good').catch(() => {});
  const after = await shown(page);
  check('Escape, twice and more, and a dropped snapshot do not take the question away while it is carried out, and the page knows how it ended',
    during.question === 'Keep this ledger on this device' && /^Kept on this device/.test(after.status) && after.local.length === 0, { during, after });
});

/** Hold back the next answer of the page's engine to an import, until window.__answer() is called. */
const HOLD_IMPORT = () => {
  const { addEventListener: listen } = Worker.prototype;
  Worker.prototype.addEventListener = function (type, handler, ...rest) {
    if (type !== 'message') return listen.call(this, type, handler, ...rest);
    return listen.call(this, type, event => {
      if (window.__hold && event.data?.result?.run?.op === 'ingest') {   // more than one listener hears it: hold it from all
        const held = [];
        window.__hold = false;
        window.__held = { event, held };
        window.__answer = () => { window.__held = null; for (const go of held) go(); };
      }
      if (window.__held?.event === event) window.__held.held.push(() => handler(event)); else handler(event);
    }, ...rest);
  };
};

scenario('an import that ends while the vault is being created', async ({ context, open }) => {
  await context.addInitScript(HOLD_IMPORT);
  const page = await open();
  await openDemo(page);
  await page.evaluate(() => { window.__hold = true; });
  await drop(page, [['late.csv', ROW]]);
  await page.waitForFunction(() => window.__answer);
  // The files are encrypted by now and the copy is about to be checked; then the import arrives.
  await page.evaluate(() => {
    const { decrypt } = SubtleCrypto.prototype;
    SubtleCrypto.prototype.decrypt = function (...args) { SubtleCrypto.prototype.decrypt = decrypt; window.__answer(); return decrypt.apply(this, args); };
  });
  await startKeeping(page);
  await page.waitForFunction(() => document.querySelector('#period .run-identity [data-k=loaded]').textContent.includes('380'));
  const said = await page.waitForFunction(() => document.querySelector('dialog.vault-sheet[open] .vault-msg:not([hidden])')?.textContent
    || (!document.querySelector('dialog.vault-sheet').open && document.querySelector('#keep .keep.is-good') && 'kept')).then(handle => handle.jsonValue());
  check('an import that ends while the vault is being created does not make the check fail', said === 'kept', said);
  if (said !== 'kept') return;
  await press(page, '#keep', 'Lock');
  await unlock(page);
  const after = await shown(page);
  check('and it is kept too: the next visit has its row and verifies', after.loaded === 380 && /identical to what was saved/.test(after.notice), after);
});

scenario('a kept ledger opened weeks later', async ({ open }) => {
  // The file says 14 June. Its copy in the vault is a new object dated now, and now is August: neither may move the forecast.
  const rows = ['Date,Description,Amount'];
  for (let day = Date.UTC(2026, 0, 1); day <= Date.UTC(2026, 5, 12); day += 86_400_000) {
    const date = new Date(day).toISOString().slice(0, 10);
    if (date.endsWith('-01')) rows.push(`${date},RENT LANDLORD,-900.00`);
    rows.push(`${date},MERCADONA,-${10 + (day / 86_400_000) % 9}.00`);
  }
  const line = page => page.locator('#forecast .day-line').textContent();
  const at = async when => { const page = await open(); await page.clock.setFixedTime(new Date(when)); return page; };
  const june = await at('2026-06-15T10:00:00');
  await june.goto(home);
  await june.evaluate(([text, time]) => {
    const data = new DataTransfer();
    data.items.add(new File([text], 'mine.csv', { lastModified: time }));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, [rows.join('\n'), Date.UTC(2026, 5, 14, 12)]);
  await ready(june);
  const first = await line(june);
  await keep(june);
  await june.close();
  const august = await at('2026-08-01T10:00:00');
  await august.goto(home);
  await unlock(august);
  const later = await line(august);
  check(`a ledger kept in June and opened in August is counted from the day its file was made ("${later.slice(0, 70)}…")`, later === first && later.startsWith('The forecast starts from 14 June 2026, the date of the file mine.csv.'), { first, later });
  // What the person says is kept with it, and only there.
  await august.locator('#forecast [data-k="day"]').click();
  await august.locator('#statementDay').fill('2026-06-13');
  await august.locator('.day-form button[type=submit]').click();
  await august.waitForFunction(() => document.querySelector('.day-line').textContent.includes('13 June 2026, as you said'));
  await tone(august, 'good');
  const local = (await shown(august)).local;
  await august.close();
  const again = await at('2026-09-01T10:00:00');
  await again.goto(home);
  await unlock(again);
  check('the day that was said is kept with the ledger, encrypted, and not in localStorage', (await line(again)).includes('13 June 2026, as you said') && local.length === 0, { line: await line(again), local });
});

scenario('lock while an import is running', async ({ context, open }) => {
  await context.addInitScript(HOLD_IMPORT);
  const page = await open();
  await openDemo(page);
  await keep(page);
  await page.evaluate(() => { window.__hold = true; });
  await drop(page, [['late.csv', ROW]]);
  await page.waitForFunction(() => window.__answer);
  await press(page, '#keep', 'Lock');
  await sleep(300);
  const waiting = await shown(page);
  check(`"Lock" during an import waits for it and says so ("${waiting.status}")`, waiting.dashboard && /^Locking as soon as/.test(waiting.status), waiting);
  if (!waiting.dashboard) return;
  const question = page.waitForEvent('dialog', { timeout: 3000 }).then(async dialog => { const type = dialog.type(); await dialog.dismiss(); return type; }, () => 'none');
  await page.close({ runBeforeUnload: true });
  check('closing the tab during an import that will be kept is asked about', await question === 'beforeunload' && !page.isClosed());
  await page.evaluate(() => window.__answer());
  await unlock(page);   // waits for the card: the page locked itself
  const after = await shown(page);
  check('then it locks, and the imported file was kept', after.loaded === 380 && /identical to what was saved/.test(after.notice), after);

  // The same when what is running is a snapshot being opened over the kept ledger.
  const saved = page.waitForEvent('download');
  await press(page, '#keep', 'Manage');
  await press(page, SHEET, 'Export snapshot');
  await fill(page, { passphrase: OTHER_PASS, repeat: OTHER_PASS });
  await submit(page);
  const snapshot = await (await saved).path();
  await drop(page, [['later.csv', ROW.replace('CAFE NERO', 'CAFE NORO')]]);
  await page.waitForFunction(() => document.querySelector('#period .run-identity [data-k=loaded]').textContent.includes('381'));
  await tone(page, 'good');
  const bytes = [...await readFile(snapshot)];
  await page.evaluate(() => { window.__answer = null; window.__hold = true; });
  await drop(page, [['copy.spendscape', bytes]]);
  await fill(page, { passphrase: OTHER_PASS });
  await submit(page);
  await page.waitForFunction(() => window.__answer);
  await press(page, '#vaultLanding', 'Lock');
  await page.evaluate(() => { while (window.__held) window.__answer(); });
  await unlock(page);
  const opened = await shown(page);
  check('"Lock" while a snapshot is being opened locks when the snapshot is what is kept', opened.loaded === 380 && /identical to what was saved/.test(opened.notice), opened);
});

scenario('a vault that could not be created, seen by another tab', async ({ open }) => {
  const [first, second] = [await open(), await open()];
  await openDemo(first);
  await setCurrency(first, 'GBP');
  await first.evaluate(() => localStorage.setItem('spendscape.overrides', '{"netflix":"Travel"}'));
  await openDemo(second);
  // The first files are written and then the disk is full; the other tab looks in between.
  await first.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    let puts = 0;
    IDBObjectStore.prototype.put = function (...args) {
      if (++puts > 4) throw new DOMException('no room', 'QuotaExceededError');
      return put.apply(this, args);
    };
    const { encrypt } = SubtleCrypto.prototype;
    let calls = 0;
    SubtleCrypto.prototype.encrypt = async function (...args) {
      if (++calls === 2) await new Promise(resolve => { window.__go = resolve; });
      return encrypt.apply(this, args);
    };
  });
  await startKeeping(first);
  await first.waitForFunction(() => window.__go);
  await second.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await tone(second, 'warn');
  await first.evaluate(() => window.__go());
  await first.waitForSelector(`${SHEET} .vault-msg:not([hidden])`);
  await tone(second, 'off').catch(() => {});
  const [one, two] = [await shown(first), await shown(second)];
  const kept = await first.evaluate(async () => ({ overrides: localStorage.getItem('spendscape.overrides'), databases: (await indexedDB.databases()).length }));
  check('a vault that could not be created leaves nothing behind and costs no correction, also when another tab saw it for a moment',
    /no room left/.test(one.message) && kept.overrides === '{"netflix":"Travel"}' && kept.databases === 0 && /^Not kept/.test(two.status), { one, two, kept });
});

/** A snapshot file of one small bank export; `bend` changes what it says its ledger was. */
async function snapshotBytes(bend = ledger => ledger) {
  const { writeSnapshot, ledgerFacts } = await import('../src/vault/vault.js');
  const { createEngine } = await import('../src/engine/engine.js');
  const { run } = createEngine().ingest([{ name: 'march.csv', text: ROW }]);
  const blob = await writeSnapshot(OTHER_PASS, {
    ledger: bend(ledgerFacts(run)), settings: { currency: 'CHF', overrides: { 'cafe nero': 'Travel' }, learning: true }, imports: [{ name: 'march.csv', blob: new Blob([ROW]) }],
  });
  return [...new Uint8Array(await blob.arrayBuffer())];
}
async function openSnapshotFile(page, bytes) {
  await drop(page, [['old.spendscape', bytes]]);
  await page.waitForSelector(`${SHEET} form`);
  const lead = await page.locator(`${SHEET} form`).textContent();
  await fill(page, { passphrase: OTHER_PASS });
  await submit(page);
  await page.waitForFunction(() => /snapshot|not the ledger/i.test(document.querySelector('#notice .msg-text')?.textContent ?? ''));
  return lead;
}

scenario('a snapshot that does not check out, opened over a vault', async ({ open }) => {
  const page = await open();
  await openDemo(page);
  await keep(page);
  await openSnapshotFile(page, await snapshotBytes(ledger => ({ ...ledger, checksum: '0123456789abcdef' })));
  await sleep(500);
  const opened = await shown(page);
  check(`a snapshot that does not give its own ledger is shown, said to be wrong, and not kept ("${opened.status}")`,
    opened.loaded === 1 && /not the ledger that was saved/.test(opened.notice) && /was not replaced/.test(opened.notice) && /is locked\. This tab is not saved/.test(opened.status), opened);
  await setCurrency(page, 'JPY');
  await sleep(300);
  await page.goto(home);
  await unlock(page);
  const after = await shown(page);
  check('what was kept before is untouched, also by what is done in that tab afterwards', after.loaded === 379 && after.currency === 'EUR' && /identical to what was saved/.test(after.notice), after);
  await openSnapshotFile(page, await snapshotBytes());
  await tone(page, 'good');
  await press(page, '#keep', 'Lock');
  await unlock(page);
  const sound = await shown(page);
  check('a snapshot that does check out replaces what is kept, as the question says', sound.loaded === 1 && sound.currency === 'CHF', sound);
});

scenario('a snapshot over remembered corrections', async ({ open }) => {
  const page = await open();
  // To the end, the engine's worker included: WebKit reports what a page was still loading when it is left as
  // "access control" errors of that page, and the reload below leaves it at once.
  await page.goto(home, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('spendscape.overrides', '{"netflix":"Travel"}'));
  await page.reload();
  const lead = await openSnapshotFile(page, await snapshotBytes());
  const overrides = await page.evaluate(() => localStorage.getItem('spendscape.overrides'));
  check('opening a snapshot says that it replaces the corrections remembered in this browser', /corrections remembered in this browser are replaced/.test(lead) && overrides === '{"cafe nero":"Travel"}', { lead, overrides });
});

scenario('a vault erased in one tab while the other is unlocking it', async ({ open }) => {
  const [first, second] = [await open(), await open()];
  await openDemo(first);
  await keep(first);
  await second.goto(home);
  await card(second);
  // The second tab has decrypted every file, and has not said so yet, when the first erases.
  await second.evaluate(() => {
    const { decrypt } = SubtleCrypto.prototype;
    let calls = 0;
    SubtleCrypto.prototype.decrypt = async function (...args) {
      const plain = await decrypt.apply(this, args);
      if (++calls === 4) await new Promise(resolve => { window.__go = resolve; });   // the manifest and three files
      return plain;
    };
  });
  await fill(second, { passphrase: PASS }, '#vaultLanding');
  await second.locator('#vaultLanding button[type=submit]').click();
  await second.waitForFunction(() => window.__go);
  await press(first, '#keep', 'Manage');
  await press(first, SHEET, 'Turn off and erase');
  await submit(first);
  await tone(first, 'off');
  await sleep(200);
  await second.evaluate(() => window.__go());
  await ready(second);
  await tone(second, 'off').catch(() => {});
  const after = await shown(second);
  check('a tab that was unlocking while another erased the vault does not go on saying that the ledger is kept',
    after.loaded === 379 && /^No longer kept/.test(after.status) && /no longer on this device/.test(after.notice), after);
});

scenario('a change in one tab while the other is unlocking', async ({ open }) => {
  const [first, second] = [await open(), await open()];
  await openDemo(first);
  await keep(first);
  await drop(first, [['late.csv', ROW]]);
  await first.waitForFunction(() => document.querySelector('#period .run-identity [data-k=loaded]').textContent.includes('380'));
  await tone(first, 'good');
  await second.goto(home);
  await card(second);
  await second.evaluate(() => {
    const { decrypt } = SubtleCrypto.prototype;
    let calls = 0;
    SubtleCrypto.prototype.decrypt = async function (...args) {
      if (++calls === 3) await new Promise(resolve => { window.__go = resolve; });
      return decrypt.apply(this, args);
    };
  });
  await fill(second, { passphrase: PASS }, '#vaultLanding');
  await second.locator('#vaultLanding button[type=submit]').click();
  await second.waitForFunction(() => window.__go);
  // "New file" in the first tab deletes the records the second is about to read; then a new import.
  await press(first, '#dashActions', 'New file');
  await submit(first);
  await tone(first, 'good');
  await drop(first, [['march.csv', ROW]]);
  await ready(first);
  await tone(first, 'good');
  await sleep(300);
  await second.evaluate(() => window.__go());
  await second.waitForFunction(() => document.querySelector('#vaultLanding .vault-msg:not([hidden])') || !document.querySelector('#dashboard').hidden);
  const after = await shown(second);
  check('a tab that was unlocking while another saved opens what the other saved, and does not call it damaged', after.dashboard && after.loaded === 1, after);
});

scenario('a refusal while the passphrase field has the focus', async ({ open }) => {
  const page = await open();
  await openDemo(page);
  await keep(page);
  await press(page, '#keep', 'Lock');
  await card(page);
  await page.locator('#vaultLanding [name=passphrase]').fill('half typed');
  await drop(page, [['a.csv', ROW], ['old.spendscape', ROW]]);
  await sleep(200);
  const after = await shown(page);
  const typed = await page.locator('#vaultLanding [name=passphrase]').inputValue();
  check('a message on the unlock page appears also while a passphrase is being typed, and leaves it alone', /opened on its own/.test(after.notice) && typed === 'half typed', { after, typed });
});

scenario('a tab closed in the middle of a save', async ({ open }) => {
  // Eight visits: unlock, import a file of several records, change a setting, and close the tab
  // after a time that sweeps over the save. Every next visit must open a ledger that verifies.
  const big = month => `Date,Description,Amount\n${Array.from({ length: 60_000 }, (_, i) => `2025-${String(month).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')},SHOP ${i} WITH A NAME OF SOME LENGTH,-${1 + (i % 400)}.${10 + (i % 89)}`).join('\n')}\n`;
  let page = await open();
  await openDemo(page);
  await keep(page);
  await page.close();
  let least = 379, broken = '';
  const seen = [];
  for (let visit = 0; visit < 8 && !broken; visit++) {
    page = await open();
    await page.goto(home);
    await unlock(page);
    const now = await shown(page);
    if (!/identical to what was saved/.test(now.notice) || now.loaded < least) broken = JSON.stringify(now);
    least = now.loaded;
    seen.push(now.loaded);
    await page.evaluate(() => { window.__writes = 0; const { put } = IDBObjectStore.prototype; IDBObjectStore.prototype.put = function (...args) { window.__writes++; return put.apply(this, args); }; });
    await drop(page, [[`month-${visit}.csv`, big(visit + 1)]]);
    await page.waitForFunction(() => window.__writes > 0);
    await sleep(visit * 12);
    await page.close();
  }
  check(`eight tabs closed in the middle of a save: every next visit verifies, and no row that was kept is lost (rows seen: ${seen.join(', ')})`, !broken && seen.length === 8, broken);
});

// ---------- the Upstream card's answers and the Tokyo demo ----------

const UPSTREAM_READY = page => page.waitForFunction(() => document.querySelectorAll('#upstream .up-company, #upstream .up-ask li').length > 0);
const upstreamSeen = page => page.evaluate(() => ({
  lead: document.querySelector('#upstream .up-lead')?.textContent ?? '',
  asked: [...document.querySelectorAll('.up-ask li strong')].map(n => n.textContent),
  yours: [...document.querySelectorAll('.up-yours li > span')].map(n => n.textContent),
  companies: [...document.querySelectorAll('.up-company strong')].map(n => n.textContent),
  local: { ...localStorage }, currency: document.querySelector('#currency').value, note: !document.querySelector('#tokyoNote').hidden,
  spending: document.querySelectorAll('#kpis .kpi-value')[1]?.textContent ?? '',
  categories: new Set([...document.querySelectorAll('#txTable select')].map(n => n.value)).size,
}));
// One merchant key ("atm") with a bank fee that is asked about and two withdrawals that name nobody; one key ("jr") with two railways.
const JAPAN = ['Date,Description,Amount', '2026-03-01,イオン銀行 ATM手数料 ZQXNEEDLE,-220', '2026-03-02,みずほ銀行 ATM 出金,-50000', '2026-03-03,ATM 引出し,-30000',
  '2026-03-04,JR東日本 えきねっと,-14020', '2026-03-05,JR東海 新幹線,-27700', '2026-03-06,セブン-イレブン 高円寺南口,-640', ''].join('\n');
const leadYen = seen => Number(seen.lead.split(' of ')[0].replace(/[^\d.]/g, ''));
const plainText = local => JSON.stringify(local);

scenario('company answers: kept in the vault and nowhere else, back after a reload, undone for good', async ({ open }) => {
  const page = await open();
  await page.goto(home);
  await drop(page, [['japan.csv', JAPAN]]);
  await ready(page);
  await UPSTREAM_READY(page);
  const before = await upstreamSeen(page);
  // without a vault an answer is remembered in the browser's storage, like a category correction
  await page.locator('.up-ask li').filter({ hasText: 'イオン銀行' }).getByRole('button', { name: /^Yes/ }).click();
  await page.waitForSelector('.up-yours li');
  const yes = await upstreamSeen(page);
  check('"Yes" to the bank fee counts 220 and not the 80,000 of the other lines with "ATM" in them', leadYen(yes) === leadYen(before) + 220 && yes.yours.length === 1, { before: before.lead, yes: yes.lead });
  check('without a vault the answer is in the browser\'s storage', 'spendscape.companies' in yes.local, yes.local);

  await keep(page);
  const kept = await upstreamSeen(page);
  check('once a vault is kept, no answer and no merchant name is left in the browser\'s storage', !('spendscape.companies' in kept.local) && !/ZQXNEEDLE|ATM|イオン|8267/.test(plainText(kept.local)), kept.local);
  // an answer given while the vault is open: "None of these companies" under East Japan Railway
  await page.locator('[data-k="toggle-9020"]').click();
  await page.locator('#up-9020 .up-why select').selectOption('');
  await page.waitForFunction(() => document.querySelectorAll('.up-yours li').length === 2);
  await tone(page, 'good');
  const two = await upstreamSeen(page);
  check('"None of these" under JR East leaves JR Central on the card, and storage stays empty of it',
    two.companies.includes('Central Japan Railway') && !two.companies.includes('East Japan Railway') && leadYen(two) === leadYen(yes) - 14020 && !/companies|JR|ATM|ZQX/.test(plainText(two.local)), two);

  await page.reload();
  await unlock(page);
  await UPSTREAM_READY(page);
  const back = await upstreamSeen(page);
  check('after a reload and the passphrase both answers are back, and the card is the same', back.lead === two.lead && back.yours.length === 2 && JSON.stringify(back.companies) === JSON.stringify(two.companies) && !/companies|ZQX/.test(plainText(back.local)), { back, two: two.lead });

  await page.locator('.up-yours li').filter({ hasText: 'イオン銀行' }).getByRole('button', { name: /^Undo/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('.up-yours li').length === 1);
  await tone(page, 'good');
  await page.reload();
  await unlock(page);
  await UPSTREAM_READY(page);
  const undone = await upstreamSeen(page);
  check('an answer that was undone stays undone after the next reload, the other one stands', undone.yours.length === 1 && undone.asked.some(text => text.includes('イオン銀行')) && leadYen(undone) === leadYen(two) - 220, undone);
});

scenario('company answers and the disk', async () => {
  // The answer's key holds the merchant and the name found. With a vault it may be on disk only encrypted, like the statement itself.
  const dir = await mkdtemp(path.join(tmpdir(), 'spendscape-profile-'));
  const context = await pw[engine].launchPersistentContext(dir, { ...(engine === 'chromium' ? { channel: 'chromium' } : {}), headless: true, firefoxUserPrefs: { 'browser.sessionstore.interval': 500 } });
  try {
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(TIMEOUT);
    await page.goto(home);
    await drop(page, [['japan.csv', JAPAN]]);
    await ready(page);
    await UPSTREAM_READY(page);
    await keep(page);
    await page.locator('.up-ask li').filter({ hasText: 'イオン銀行' }).getByRole('button', { name: /^Yes/ }).click();
    await page.waitForSelector('.up-yours li');
    await tone(page, 'good');
    await page.evaluate(() => { localStorage.setItem('plainneedle-probe', 'plainneedle'); });
    let found = [];
    for (let tries = 0; tries < 20 && !found.includes('plainneedle'); tries++) {
      await sleep(500);
      found = await readableOnDisk(dir, ['ZQXNEEDLE', 'zqxneedle', 'plainneedle']);
    }
    check(`with a vault, an answered merchant's name is not readable in the browser's profile on disk (a plain storage item ${found.includes('plainneedle') ? 'is' : 'is not either, in this build'})`,
      !found.includes('ZQXNEEDLE') && !found.includes('zqxneedle'), { found });
  } finally {
    await context.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
});

scenario('the Tokyo demo kept in a vault', async ({ open }) => {
  const page = await open();
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('spendscape.currency', '"GBP"'); } });
  await openDemo(page, '?demo=tokyo');
  await UPSTREAM_READY(page);
  const demo = await upstreamSeen(page);
  await keep(page);
  await page.locator('.up-ask li .up-answers button').first().click();
  await page.waitForSelector('.up-yours li');
  await tone(page, 'good');
  await page.goto(home);
  await unlock(page);
  await UPSTREAM_READY(page);
  const back = await upstreamSeen(page);
  check(`the Tokyo demo comes back from the vault as it was kept: in yen, with its categories, and marked as a made-up person (${back.spending})`,
    back.currency === 'JPY' && back.spending === demo.spending && back.note && back.categories === demo.categories && back.lead === demo.lead, { demo, back });
  check('what was answered in the demo is not remembered, in the vault or in storage', back.yours.length === 0 && !('spendscape.companies' in back.local), back);
  // the visitor's own currency was kept beside it, and is back when the demo is left
  await press(page, '.topbar', 'New file');
  await submit(page);
  await page.waitForSelector('#landing:not([hidden])');
  await page.locator('#sampleBtn').click();
  await ready(page);
  const own = await upstreamSeen(page);
  check('leaving it gives the visitor\'s own currency back', own.currency === 'GBP' && !own.note, own);
});

// ---------- main ----------

for (engine of ENGINES) {
  const browser = await pw[engine].launch();
  for (const { name, run } of scenarios.filter(s => s.name.includes(ONLY))) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
    const errors = [], elsewhere = [];
    context.on('request', request => { if (!request.url().startsWith(home) && !/^(data|blob|about):/.test(request.url())) elsewhere.push(request.url()); });
    const open = async () => {
      const page = await context.newPage();
      page.setDefaultTimeout(TIMEOUT);
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      return page;
    };
    try {
      await run({ context, open });
      if (errors.length || elsewhere.length) check(`${name}: no page errors and no request to another origin`, false, { errors, elsewhere });
    } catch (error) {
      check(`${name}: ${error.message}`, false);
    }
    await context.close();
  }
  await browser.close();
}
server.close();
server.closeAllConnections?.();
const failed = results.filter(passed => !passed).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
