// The Upstream card and the Tokyo demo in the browser, part of `npm run test:browser`. The company
// figures are the made-up ones of tests/snapshot-fixture.js, which the test server hands out in place
// of data/companies.json.
import { PREFIX, openPage } from './chrome.mjs';

const READY = `!document.querySelector('#dashboard').hidden && document.querySelectorAll('#upstream .up-company').length > 0 && document.querySelectorAll('#txTable select').length > 0`;
const SHEET = `(() => { const d = document.querySelector('dialog.trace-sheet'); return d?.open && d.querySelector('.trace-check').textContent && { check: d.querySelector('.trace-check').textContent, kind: d.querySelector('.trace-check').className, title: d.querySelector('.trace-title').textContent, value: d.querySelector('.trace-value').textContent }; })()`;
const LEAD = `document.querySelector('#upstream .up-lead')?.textContent ?? ''`;
const yen = text => Number(String(text).replace(/[^\d]/g, ''));
const K = key => `[...document.querySelectorAll('#upstream [data-k]')].find(n => n.dataset.k === ${JSON.stringify(key)})`;

/** Everything in the card that is wider than its card, or a figure broken over two lines. */
export const FITS = `(() => {
  const bad = [], root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) bad.push('the page is ' + root.scrollWidth + ' wide');
  const card = document.querySelector('#upstreamCard').getBoundingClientRect();
  for (const e of document.querySelectorAll('#upstreamCard *')) { const b = e.getBoundingClientRect(); if (b.width > 1 && (b.right > card.right - 1 || b.left < card.left + 1)) bad.push(e.tagName + '.' + e.className + ' ' + e.textContent.slice(0, 30)); }
  for (const e of document.querySelectorAll('#upstream .up-whole, #upstream .up-money .trace-btn')) if (e.getClientRects().length > 1) bad.push('torn: ' + e.textContent);
  return bad;
})()`;
const WIDE = `addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = 'body, body button, body select { font-family: "DejaVu Sans", Verdana, monospace !important; }'; document.head.append(s); }, { once: true });`;

/** `check` and `checkClean` are those of tests/browser.mjs. */
export async function checkUpstream(cdp, origin, mode, { check, checkClean }) {
  const label = `upstream (${mode})`, url = `${origin}${PREFIX}?demo=tokyo${mode === 'worker' ? '' : '&engine=sync'}`;
  const page = await openPage(cdp, url, origin, { init: `localStorage.setItem('spendscape.currency', '"GBP"');` });
  const sheet = async button => {
    await page.evaluate(`${button}.click()`);
    const seen = await page.waitFor(SHEET, `${label}: a trace sheet`);
    // The page gives the focus back in the dialog's close event, which comes a moment after close(). A test
    // that moves on before that has its own focus taken away.
    await page.evaluate(`new Promise(done => { const d = document.querySelector('dialog.trace-sheet'); d.addEventListener('close', () => done(true), { once: true }); d.close(); })`);
    return seen;
  };
  try {
    await page.waitFor(READY, `${label}: the Tokyo demo`);
    const start = await page.evaluate(`({ lead: ${LEAD}, rest: document.querySelector('.up-rest').textContent, flag: document.querySelector('#upstream .up-flag')?.textContent ?? '', note: !document.querySelector('#tokyoNote').hidden,
      currency: document.querySelector('#currency').value, local: { ...localStorage }, advice: document.querySelector('.up-advice').textContent, spending: document.querySelectorAll('#kpis .kpi-value')[1].textContent,
      sectors: [...document.querySelectorAll('.up-sector h3 .muted')].map(n => n.textContent), companies: [...document.querySelectorAll('.up-company .up-money')].map(n => n.textContent) })`);
    const total = list => list.reduce((sum, text) => sum + yen(text), 0), lead = yen(start.lead.split(' of ')[0]);
    check(`${label}: the demo says that the person is made up and the test figures too, and its money is in whole yen (${start.lead})`,
      start.note && /made up/.test(start.flag) && /^¥[\d,]+ of ¥[\d,]+ went to \d+ listed companies/.test(start.lead) && /The other \d+(\.\d)?% went to/.test(start.rest), JSON.stringify(start));
    check(`${label}: the companies add up to their sectors and the sectors to the headline`, total(start.companies) === lead && total(start.sectors) === lead, JSON.stringify(start));
    check(`${label}: the demo's currency and corrections are not remembered: storage still holds only the visitor's own`,
      start.currency === 'JPY' && JSON.stringify(start.local) === JSON.stringify({ 'spendscape.currency': '"GBP"' }), JSON.stringify(start.local));
    check(`${label}: the card says it is not advice`, /not advice/.test(start.advice));

    const head = await sheet(`document.querySelector('.up-lead button')`);
    check(`${label}: the headline opens rows that add up to it (${head.check.slice(0, 60)}…)`, head.kind.includes('is-match') && yen(head.value) === lead, JSON.stringify(head));
    const broken = [];
    const sums = await page.evaluate(`document.querySelectorAll('.up-money button').length`);
    for (let i = 0; i < sums; i++) { const one = await sheet(`document.querySelectorAll('.up-money button')[${i}]`); if (!one.kind.includes('is-match')) broken.push(one); }
    check(`${label}: so does every one of the ${sums} companies`, sums > 5 && !broken.length, JSON.stringify(broken));

    // a line opened from the keyboard: its reasons, its own forecast, the company's figures and their source
    await page.evaluate(`${K('toggle-3382')}.focus()`);
    for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
    const opened = await page.evaluate(`(() => { const p = document.querySelector('#up-3382'); return { hidden: p.hidden, expanded: ${K('toggle-3382')}.getAttribute('aria-expanded'), text: p.textContent }; })()`);
    check(`${label}: Enter on "Details" shows why, your next month and the company with document, filing date and record`,
      !opened.hidden && opened.expanded === 'true' && /The name has “/.test(opened.text) && /Your next month there/.test(opened.text) && /Annual report S100TS\d\d, filed 2026-06-25/.test(opened.text) && /held before, for .* over 6 years/.test(opened.text), JSON.stringify(opened));

    // "None of these companies", then undo: the sum follows, the focus stays in the card, and it is remembered nowhere in the demo
    const select = `document.querySelector('#up-3382 .up-why select')`;
    await page.evaluate(`(() => { const s = ${select}; s.focus(); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await page.waitFor(`document.querySelectorAll('.up-yours li').length === 1`, `${label}: the correction`);
    const landed = await page.evaluate(`(() => { const n = document.activeElement, by = n.getAttribute('aria-labelledby'); return { control: /^(BUTTON|SELECT|A)$/.test(n.tagName), role: n.getAttribute('role'), name: by ? document.getElementById(by)?.textContent : n.getAttribute('aria-label') }; })()`);
    check(`${label}: when the control that was used is gone, the focus lands on something a screen reader can name (${landed.role} "${landed.name}")`, landed.control || (landed.role === 'group' && landed.name === 'Upstream'), JSON.stringify(landed));
    const less = await page.evaluate(`({ lead: ${LEAD}, focus: !!document.activeElement.closest('#upstream'), said: document.querySelector('.up-yours li').textContent, stored: localStorage.getItem('spendscape.companies') })`);
    await page.evaluate(`document.querySelector('.up-yours button').click()`);
    await page.waitFor(`!document.querySelector('.up-yours')`, `${label}: the undo`);
    check(`${label}: a wrong match is taken out of the sum and put back (${less.lead.split(' went')[0]})`,
      yen(less.lead.split(' of ')[0]) < lead && less.focus && /is none of these companies/.test(less.said) && less.stored === null && (await page.evaluate(LEAD)) === start.lead, JSON.stringify(less));

    // one merchant key, two railways: "None of these" under one leaves the other on the card
    const rail = await page.evaluate(`[...document.querySelectorAll('.up-company')].filter(li => /Railway/.test(li.querySelector('strong').textContent)).map(li => li.querySelector('.up-toggle').dataset.k)`);
    await page.evaluate(`${K(rail[0])}.click()`);
    await page.evaluate(`(() => { const s = document.querySelector('#' + ${JSON.stringify('PLACEHOLDER')}.replace('toggle-', 'up-') + ' .up-why select'); s.focus(); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); })()`.replace('"PLACEHOLDER"', JSON.stringify(rail[0])));
    await page.waitFor(`document.querySelectorAll('.up-yours li').length === 1`, `${label}: the railway correction`);
    const railAfter = await page.evaluate(`[...document.querySelectorAll('.up-company .up-toggle')].map(b => b.dataset.k)`);
    check(`${label}: "None of these" under one railway leaves the other railway with the same merchant key ("jr") on the card`, rail.length === 2 && !railAfter.includes(rail[0]) && railAfter.includes(rail[1]), JSON.stringify({ rail, railAfter }));
    await page.evaluate(`document.querySelector('.up-yours button').click()`);
    await page.waitFor(`!document.querySelector('.up-yours')`, `${label}: the railway undo`);

    // a question: not counted until it is answered
    const asked = await page.evaluate(`document.querySelectorAll('.up-ask li').length`);
    const amount = yen(await page.evaluate(`document.querySelector('.up-ask li .trace-btn').textContent`));
    await page.evaluate(`document.querySelector('.up-ask li .up-answers button').click()`);
    await page.waitFor(`document.querySelectorAll('.up-yours li').length === 1`, `${label}: the answer`);
    const more = await page.evaluate(`({ lead: ${LEAD}, left: document.querySelectorAll('.up-ask li').length })`);
    check(`${label}: a name that is not certain is asked about and counted after "Yes" (${asked} questions, ¥${amount})`, asked >= 2 && more.left === asked - 1 && yen(more.lead.split(' of ')[0]) === lead + amount, JSON.stringify(more));

    // leaving the demo gives back the visitor's own settings
    await page.evaluate(`document.querySelector('#resetBtn').click()`);
    await page.waitFor(`!document.querySelector('#landing').hidden`, `${label}: the landing page`);
    await page.evaluate(`document.querySelector('#sampleBtn').click()`);
    await page.waitFor(`!document.querySelector('#dashboard').hidden && !document.querySelector('#upstreamCard').hidden`, `${label}: the first demo`);
    const after = await page.evaluate(`({ currency: document.querySelector('#currency').value, note: document.querySelector('#tokyoNote').hidden, yours: !!document.querySelector('.up-yours'), card: document.querySelector('#upstream').textContent })`);
    check(`${label}: "New file" and the other demo: the visitor's currency is back, and nothing of the Tokyo demo is left`, after.currency === 'GBP' && after.note && !after.yours, JSON.stringify(after));
    checkClean(label, page);
  } catch (err) {
    check(`${label}: ${err.message}`, false);
  } finally {
    await page.close();
  }
}

/** The card with every line open: nothing cut, nothing wider than its card, no figure torn from its unit. */
export async function checkUpstreamFits(cdp, origin, { check, checkClean }) {
  for (const [font, init] of [['the system font', ''], ['a wide font', WIDE]]) {
    const label = `upstream in ${font}`, page = await openPage(cdp, `${origin}${PREFIX}?demo=tokyo`, origin, { init });
    try {
      await page.waitFor(READY, `${label}: the Tokyo demo`);
      await page.evaluate(`document.querySelectorAll('.up-toggle').forEach(b => b.click())`);
      const bad = [];
      for (const width of [320, 390, 768, 1280]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 500 });
        await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))`);
        bad.push(...(await page.evaluate(FITS)).map(what => `${width}: ${what}`));
      }
      check(`${label}: everything fits its card at 320, 390, 768 and 1280 px, and every figure is whole`, !bad.length, bad.slice(0, 8).join('\n    '));
      checkClean(label, page);
    } catch (err) {
      check(`${label}: ${err.message}`, false);
    } finally {
      await page.close();
    }
  }
}
