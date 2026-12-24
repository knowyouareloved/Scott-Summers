// The part of the page patrol that needs a browser; run by tests/browser.mjs. Answers that
// arrive late are the subject of most of it: a slow phone is simulated by holding every message
// from the worker back for window.__delay ms, which makes a race happen every time.
import { PREFIX, openPage } from './chrome.mjs';

const HELD_BACK = `(() => {
  const listen = Worker.prototype.addEventListener;
  Worker.prototype.addEventListener = function (type, handler, options) {
    if (type !== 'message') return listen.call(this, type, handler, options);
    return listen.call(this, type, event => setTimeout(() => handler(event), window.__delay || 0), options);
  };
  window.__csv = [];
  URL.createObjectURL = blob => {
    blob.arrayBuffer().then(bytes => { window.__mark = [...new Uint8Array(bytes.slice(0, 3))].join(); });
    blob.text().then(text => window.__csv.push(text));
    return 'blob:captured';
  };
  URL.revokeObjectURL = () => {};
  HTMLAnchorElement.prototype.click = function () {};
})()`;
const choose = files => `(() => {
  const dt = new DataTransfer();
  for (const [name, text] of ${JSON.stringify(files)}) dt.items.add(new File([text], name, { type: 'text/csv' }));
  const input = document.querySelector('#fileInput');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`;
const set = (selector, value, type = 'change') => `(() => {
  const control = document.querySelector('${selector}');
  control.value = ${JSON.stringify(value)};
  control.dispatchEvent(new Event('${type}', { bubbles: true }));
})()`;
const csv = rows => `Date,Description,Amount\n${rows.join('\n')}\n`;
const LOADED = `Number(document.querySelector('#period .run-identity [data-k="loaded"]')?.textContent.replace(/\\D/g, ''))`;
const DESCRIPTIONS = `[...document.querySelectorAll('#txTable td.desc')].map(td => td.textContent)`;
const pad = n => String(n).padStart(2, '0');
/** n rows of 2026, every description its own, LIDL and ZARA in turn. */
const manyRows = n => Array.from({ length: n }, (_, i) => `2026-${pad(1 + (i % 9))}-${pad(1 + (i % 28))},${i % 2 ? 'LIDL' : 'ZARA'} ${i},-${(i % 90) + 1}.50`);

/** @param {{ check: (name: string, ok: any, detail?: string) => void, checkClean: (label: string, page: any) => void }} report */
export async function checkPage(cdp, origin, { check, checkClean }) {
  const label = 'page patrol';
  const step = async (what, files, body, options = {}) => {
    const page = await openPage(cdp, `${origin}${PREFIX}`, origin, { init: HELD_BACK, ...options });
    try {
      await page.waitFor(`!!document.querySelector('#keep .keep')`, `${label}: the page's script`);
      await page.evaluate(choose(files));
      await page.waitFor(`!document.querySelector('#dashboard').hidden && document.querySelectorAll('#txTable td.desc').length > 0`, `${label}: the dashboard`);
      await body(page);
      checkClean(`${label}, ${what}`, page);
    } catch (err) {
      check(`${label}, ${what}: ${err.message}`, false);
    } finally {
      await page.close();
    }
  };

  await step('late answers', [['a.csv', csv(manyRows(11_000))]], async page => {
    // "Show more" pressed while the answer to a new search is on its way.
    await page.evaluate(`window.__delay = 150; ${set('#search', 'lidl', 'input')}; document.querySelector('#moreBtn').click();`);
    await page.waitFor(`${DESCRIPTIONS}[0]?.startsWith('LIDL')`, `${label}: the search`);
    await page.evaluate(`new Promise(done => setTimeout(done, 400))`);
    const shown = await page.evaluate(DESCRIPTIONS);
    check(`${label}: "Show more" during a new search does not mix two searches in one table (${shown.length} rows)`,
      shown.length === 50 && shown.every(text => text.startsWith('LIDL')), shown.filter(text => !text.startsWith('LIDL')).slice(0, 3).join());

    // An import between two pages of an export (5,000 rows each).
    await page.evaluate(`document.querySelector('#exportBtn').click()`);
    await page.evaluate(`new Promise(done => setTimeout(done, 200))`);
    await page.evaluate(choose([['b.csv', csv(manyRows(3000).map(row => row.replace('2026-', '2025-').replace(/,\w+ /, ',EARLIER ')))]]));
    const text = await page.waitFor(`window.__csv[0]`, `${label}: the export`);
    const lines = text.split('\n').slice(1);
    check(`${label}: the exported file says that it is UTF-8, for Excel`, await page.evaluate(`window.__mark`) === '239,187,191');
    const loaded = await page.evaluate(LOADED);
    check(`${label}: an export that an import overtakes holds each of the ${loaded} rows once`,
      loaded === 14_000 && lines.length === loaded && new Set(lines).size === loaded, `${lines.length} rows, ${new Set(lines).size} different`);

    // A figure opened while an import is on its way: its rows would be those of the new ledger.
    await page.evaluate(choose([['c.csv', csv(manyRows(2000).map(row => row.replace('2026-', '2024-')))]]));
    await page.evaluate(`document.querySelector('#kpis .kpi:nth-child(2) .trace-btn').click()`);
    await page.waitFor(`(${LOADED}) === 16000`, `${label}: the third file`);
    await page.evaluate(`new Promise(done => setTimeout(done, 400))`);
    const sheet = await page.evaluate(`document.querySelector('dialog.trace-sheet[open] .trace-check')?.textContent ?? 'closed'`);
    check(`${label}: a trace opened during an import does not set the old figure against the new rows`, sheet === 'closed', sheet);

    // "New file" in the middle of an export: no file, rather than the first pages of one.
    await page.evaluate(`document.querySelector('#exportBtn').click()`);
    await page.evaluate(`new Promise(done => setTimeout(done, 200))`);
    await page.evaluate(`document.querySelector('#resetBtn').click()`);
    await page.evaluate(`new Promise(done => setTimeout(done, 700))`);
    check(`${label}: "New file" during an export leaves no half of a file behind`, await page.evaluate(`window.__csv.length`) === 1);
  });

  const shops = ['AMAZON', 'ZARA'].flatMap(shop => Array.from({ length: 8 }, (_, i) => `2026-03-${pad(i + 1)},${shop} ${i},-10.00`));
  await step('corrections', [['shops.csv', csv(shops)]], async page => {
    // A correction that takes its row out of the category filtered for.
    await page.evaluate(set('#catFilter', 'Shopping'));
    await page.waitFor(`document.querySelectorAll('#txTable select').length === 16`, `${label}: the filter`);
    await page.evaluate(`document.querySelector('#txTable select').focus()`);
    await page.evaluate(set('#txTable select', 'Travel'));
    await page.waitFor(`document.querySelectorAll('#txTable select').length === 8`, `${label}: the rows that are left`);
    const focus = await page.evaluate(`({ tag: document.activeElement.tagName, inTable: !!document.activeElement.closest('#txTable') })`);
    check(`${label}: a corrected row that leaves the filter hands the focus to the row in its place, not to that row's category`,
      focus.tag === 'TR' && focus.inTable, JSON.stringify(focus));
    // Browsers write the content of form controls to the profile, to restore a tab that was closed.
    const kept = await page.evaluate(`[...document.querySelectorAll('#dashActions select, #dashboard input[type=search], #dashboard select')].filter(c => c.autocomplete !== 'off').length`);
    check(`${label}: no search text and no category is left for the browser to write to its session file`, kept === 0, `${kept} controls`);
  });

  await step('paper', [['a.csv', csv(manyRows(60))]], async page => {
    await page.send('Emulation.setEmulatedMedia', { media: 'print', features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    const paper = await page.evaluate(`({ text: getComputedStyle(document.body).color, exact: getComputedStyle(document.querySelector('.fc-band')).printColorAdjust,
      buttons: [...document.querySelectorAll('#dashActions, #keep, .filters')].filter(n => n.getClientRects().length > 0).length })`);
    check(`${label}: printed from a dark screen, the page has dark text, the forecast's ranges and no buttons`,
      paper.text === 'rgb(23, 26, 33)' && paper.exact === 'exact' && paper.buttons === 0, JSON.stringify(paper));
  });

  // A mistyped year: said in a line above the totals, and not a mark for each of 63,000 days.
  const typo = [...manyRows(60), '2199-03-04,LIDL,-10.00'];
  await step('a mistyped year', [['typo.csv', csv(typo)]], async page => {
    const seen = await page.evaluate(`({ notice: document.querySelector('#notice').textContent, info: document.querySelector('#notice').classList.contains('is-info'),
      days: document.querySelectorAll('#heatmap rect.heat').length, note: document.querySelector('#rhythmNote').textContent })`);
    check(`${label}: a row dated 2199 is named in a notice, and the calendar draws the last 20 years (${seen.days} days)`,
      seen.info && seen.notice.includes('The newest row is dated 2199-03-04') && seen.days === 7306 && seen.note === 'Only the last 20 years · ', JSON.stringify(seen));
  });
}
