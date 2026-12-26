// The Plan ahead card and the day the forecast starts from, in the browser, part of `npm run test:browser`: the question is
// answered as it is typed, one changed bill draws a second fan from the same futures, the numbers are the engine's, the
// keyboard reaches everything, nothing of the question is stored, and a day that cannot be right is asked about.
import { createEngine } from '../src/engine/engine.js';
import { generateSampleCSV } from '../src/sample.js';
import { shortDayName } from '../src/ui/statement-day.js';
import { PREFIX, openPage } from './chrome.mjs';

const READY = `!document.querySelector('#dashboard').hidden && !!document.querySelector('#plan .plan-chance') && /Its record|No plan this long/.test(document.querySelector('.plan-record').textContent) && document.querySelectorAll('#txTable select').length > 0`;
const SEEN = `({ words: document.querySelector('.plan-words').textContent, detail: document.querySelector('.plan-detail').textContent, likely: document.querySelector('.plan-likely').textContent, record: document.querySelector('.plan-record').textContent,
  difference: document.querySelector('.plan-difference').hidden ? '' : document.querySelector('.plan-difference').textContent, amount: document.querySelector('#planAmount').value, periods: [...document.querySelectorAll('#planPeriod option')].map(o => o.value),
  bands: document.querySelectorAll('.plan-band').length, other: document.querySelectorAll('.plan-other').length, marks: document.querySelectorAll('.plan-mark').length, asOf: document.querySelector('#planAsOf').textContent, stops: document.querySelectorAll('.plan-chart [tabindex="0"]').length })`;
const SHEET = `(() => { const d = document.querySelector('dialog.trace-sheet'); return d?.open && d.querySelector('.trace-check').textContent && { title: d.querySelector('.trace-title').textContent, value: d.querySelector('.trace-value').textContent, code: d.querySelector('.trace-code').textContent, check: d.querySelector('.trace-check').textContent, kind: d.querySelector('.trace-check').className, rows: d.querySelectorAll('.trace-row').length }; })()`;
const CLOSE = `new Promise(done => { const d = document.querySelector('dialog.trace-sheet'); d.addEventListener('close', () => done(true), { once: true }); d.close(); })`;
const type = (selector, value) => `(() => { const n = document.querySelector(${JSON.stringify(selector)}); n.focus(); n.value = ${JSON.stringify(value)}; n.dispatchEvent(new Event('input', { bubbles: true })); })()`;
const choose = (selector, value) => `(() => { const n = document.querySelector(${JSON.stringify(selector)}); n.focus(); n.value = ${JSON.stringify(value)}; n.dispatchEvent(new Event('change', { bubbles: true })); })()`;
/** Files chosen in the page, each with the time its date shows. */
const chooseDated = files => `(() => {
  const dt = new DataTransfer();
  for (const [name, text, time] of ${JSON.stringify(files)}) dt.items.add(new File([text], name, { type: 'text/csv', lastModified: time }));
  const input = document.querySelector('#fileInput');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`;
/** What sticks out of the card, or makes the page wider than the screen. */
export const PLAN_FITS = `(() => {
  const bad = [], root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) bad.push('the page is ' + root.scrollWidth + ' wide');
  const card = document.querySelector('#planCard').getBoundingClientRect();
  for (const n of document.querySelectorAll('#planCard *')) { if (n.closest('svg, .table-wrap, .sr-only')) continue; const b = n.getBoundingClientRect(); if (b.width > 1 && (b.right > card.right + 0.5 || b.left < card.left - 0.5)) bad.push(n.tagName + '.' + n.className + ' ' + n.textContent.slice(0, 30)); }
  const wrap = document.querySelector('#planCard .table-wrap');
  if (wrap.scrollWidth > wrap.clientWidth + 1) bad.push('the table is ' + wrap.scrollWidth + ' in ' + wrap.clientWidth);
  const controls = [...document.querySelectorAll('.plan-question input, .plan-question select')].filter(n => n.checkVisibility()).map(n => n.getBoundingClientRect());
  controls.forEach((a, i) => controls.slice(i + 1).forEach(b => { if (a.left < b.right && b.left < a.right && Math.max(b.top - a.bottom, a.top - b.bottom) < 6) bad.push('two controls ' + Math.max(b.top - a.bottom, a.top - b.bottom).toFixed(1) + ' px apart'); }));
  const names = [...document.querySelectorAll('.plan-x')].filter(n => n.checkVisibility()).map(n => n.getBoundingClientRect());
  if (names.some((b, i) => i && b.left < names[i - 1].right)) bad.push('two month names overlap');
  return bad;
})()`;

/** `check` and `checkClean` are those of tests/browser.mjs. */
export async function checkPlan(cdp, origin, mode, { check, checkClean }) {
  const label = `plan (${mode})`, text = generateSampleCSV({ seed: 7, months: 18, endDate: '2026-09-17' });
  const engine = createEngine({ currentYear: 2026 });
  const { run } = engine.ingest([{ name: 'mid.csv', text }]), lastRow = run.ledger.to ?? '';
  const page = await openPage(cdp, `${origin}${PREFIX}${mode === 'worker' ? '' : '?engine=sync'}`, origin);
  const key = async (name, code, char) => { for (const kind of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type: kind, key: name, code: name, windowsVirtualKeyCode: code, text: kind === 'keyDown' ? char : undefined }); };
  const money = amount => page.evaluate(`import('./src/ui/money.js').then(m => m.formatMoney(${amount}, 'whole'))`);
  try {
    await page.waitFor(`!!document.querySelector('#keep .keep')`, `${label}: the page's script`);
    // An export copied months later: its date claims a silence this ledger never had.
    await page.evaluate(chooseDated([['mid.csv', text, Date.UTC(2026, 11, 20, 12)]]));
    await page.waitFor(READY, `${label}: the card`);
    const plan = engine.plan();
    if (plan.status !== 'ok') throw new Error('the test ledger has no plan');

    // ---- the day
    const day = `document.querySelector('#forecast .day-line').textContent`;
    const asked = await page.evaluate(day);
    check(`${label}: a file date months after the last row is asked about and not used ("${asked.slice(0, 90)}…")`,
      asked.startsWith('The forecast starts from the last row') && /mid\.csv is dated 20 December 2026, \d+ days after its last row/.test(asked) && (await page.evaluate(`document.querySelector('#forecastAsOf').textContent`)).includes(shortDayName(lastRow)), asked);
    await page.evaluate(`document.querySelector('#forecast [data-k="day"]').click()`);
    await page.evaluate(`(() => { const i = document.querySelector('#statementDay'); i.value = '2027-01-31'; i.form.requestSubmit(); })()`);
    const refused = await page.evaluate(`document.querySelector('.day-problem').hidden ? '' : document.querySelector('.day-problem').textContent`);
    await page.evaluate(`(() => { const i = document.querySelector('#statementDay'); i.value = '2026-09-20'; i.form.requestSubmit(); })()`);
    await page.waitFor(`${day}.includes('as you said') && document.querySelector('#planAsOf').textContent.includes('20 September 2026')`, `${label}: the day that was said`);
    const told = createEngine({ currentYear: 2026 });
    told.ingest([{ name: 'mid.csv', text }]);
    const said = told.setDay({ day: '2026-09-20', lastRow }), point = await money(said.results.forecast.currentMonth?.point ?? 0);
    const after = await page.evaluate(`({ tile: document.querySelector('#forecast .fc-tile-value').textContent, focus: document.activeElement?.dataset.k, stored: { ...localStorage } })`);
    check(`${label}: a day in the future is refused in words, a day that is said moves the forecast to ${point}, keeps the focus and is stored nowhere`,
      /^Choose a day from/.test(refused) && after.tile === point && after.focus === 'day' && !JSON.stringify(after.stored).includes('2026-09'), JSON.stringify({ refused, after }));
    await page.evaluate(`document.querySelector('#forecast [data-k="day"]').click()`);
    await page.evaluate(`[...document.querySelectorAll('.day-form button')].find(b => b.textContent === 'Take my answer back').click()`);
    await page.waitFor(`${READY} && !${day}.includes('as you said') && !document.querySelector('#planAsOf').textContent.includes('20 September')`, `${label}: the answer taken back`);

    // ---- the question
    const start = await page.evaluate(SEEN), first = plan.ends[0];
    check(`${label}: the card answers before anything is typed (${start.words}; ${start.asOf})`, /^About \d in 10$/.test(start.words) && start.bands === 2 && start.other === 0 && start.stops === 1
      && start.likely.startsWith(`Likely ${await money(first.lo)} to ${await money(first.hi)}`) && start.periods.length === 8 && start.periods.at(-1) === 'year', JSON.stringify(start));
    await page.evaluate(type('#planAmount', String(first.totals[799])));
    const typed = await page.evaluate(SEEN);
    check(`${label}: a typed amount is answered at once and counts the engine's futures ("${typed.words}", ${typed.detail.slice(0, 40)}…), and the field keeps the focus`,
      typed.words === 'About 8 in 10' && typed.detail.startsWith('800 of 1,000 futures') && await page.evaluate(`document.activeElement.id === 'planAmount'`), JSON.stringify(typed));
    await page.evaluate(type('#planAmount', 'a lot'));
    const unread = await page.evaluate(`({ ...${SEEN}, invalid: document.querySelector('#planAmount').getAttribute('aria-invalid') })`);
    await page.evaluate(type('#planAmount', '1'));
    const passed = await page.evaluate(SEEN);
    check(`${label}: something that is no amount, and an amount that is spent already, are said and not answered ("${unread.words}", "${passed.words}")`, unread.words === 'Type an amount' && unread.invalid === 'true' && passed.words === 'Already passed', JSON.stringify({ unread, passed }));

    // ---- the longest period, and one changed bill
    await page.evaluate(choose('#planPeriod', 'year'));
    const amount = Math.round(plan.ends[3].mid + (plan.yearSoFar?.spent ?? 0));
    await page.evaluate(type('#planAmount', String(amount)));
    const bill = plan.basis.bills.find(b => !b.varies && b.cadence === 'monthly' && b.amount > 5 && b.amount < 60);
    await page.evaluate(choose('#planBill', bill?.merchant));
    await page.waitFor(`document.querySelectorAll('.plan-other').length === 3`, `${label}: the second fan`);
    const cancelled = await page.evaluate(SEEN), changed = engine.plan({ merchant: bill?.merchant ?? '', kind: 'cancel' });
    const difference = changed.status === 'ok' ? changed.changed?.ends[3].difference : undefined;
    check(`${label}: cancelling one bill draws a second fan and says the difference ("${cancelled.difference}")`,
      !!difference && cancelled.difference.includes(`${await money(Math.abs(difference.mid))} less is spent by the end of December 2026`) && cancelled.marks === 4 && /futures \(\d+ before, \d+ now\)/.test(cancelled.difference), JSON.stringify(cancelled));
    await page.evaluate(choose('#planKind', 'price'));
    await page.waitFor(`document.querySelector('.plan-difference').textContent.includes('costs now')`, `${label}: the price it has`);
    await page.evaluate(type('.plan-input.is-price', String((bill?.amount ?? 0) + 10)));
    await page.waitFor(`document.querySelector('.plan-difference').textContent.includes(' more is spent')`, `${label}: a dearer bill`);
    check(`${label}: a price that rises is tried as it is typed, and the field keeps the focus`, await page.evaluate(`document.activeElement.classList.contains('is-price')`));

    // ---- a redraw keeps the question; another currency relabels it
    await page.evaluate(choose('#currency', 'USD'));
    await page.waitFor(`${READY} && document.querySelector('.plan-detail').textContent.includes('$')`, `${label}: dollars`);
    const redrawn = await page.evaluate(`({ amount: document.querySelector('#planAmount').value, period: document.querySelector('#planPeriod').value, bill: document.querySelector('#planBill').value, other: document.querySelectorAll('.plan-other').length })`);
    check(`${label}: another currency keeps the amount, the period and the change that were asked about`, redrawn.amount === String(amount) && redrawn.period === 'year' && redrawn.bill === bill?.merchant && redrawn.other === 3, JSON.stringify(redrawn));
    await page.evaluate(choose('#currency', 'EUR'));
    await page.waitFor(`${READY} && document.querySelector('.plan-detail').textContent.includes('€')`, `${label}: euros`);
    await page.evaluate(choose('#planBill', ''));
    await page.waitFor(`document.querySelectorAll('.plan-other').length === 0 && document.querySelector('.plan-difference').hidden`, `${label}: no change again`);

    // ---- evidence: every figure opens rows, by mouse and by keyboard
    await page.evaluate(`document.querySelector('.plan-words button').click()`);
    const opened = await page.waitFor(SHEET, `${label}: the answer's trace`);
    check(`${label}: the answer opens what the futures are made of and the rows they were drawn from (${opened.title})`, /^At most .* in all of 2026: \d+ of 1,000 futures$/.test(opened.title) && opened.code.includes('+ everyday spending: two weeks at a time') && opened.check.startsWith('A plan is not a sum of rows.') && opened.rows > 0, JSON.stringify(opened));
    await page.evaluate(CLOSE);
    await page.waitFor(`document.activeElement?.closest('.plan-words') !== null`, `${label}: the focus back on the answer`);
    await page.evaluate(`document.querySelector('.plan-chart [tabindex="0"]').focus()`);
    await key('End', 35);
    const mark = await page.evaluate(`({ role: document.activeElement.getAttribute('role'), name: document.activeElement.querySelector('.sr-only')?.textContent ?? '' })`);
    await key('Enter', 13, '\r');
    const byKey = await page.waitFor(SHEET, `${label}: a month end from the keyboard`);
    check(`${label}: the fan is one tab stop with arrow keys ("${mark.name.slice(0, 60)}…" opened "${byKey.title}")`, mark.role === 'button' && /^By the end of December 2026 · likely /.test(mark.name) && byKey.title === 'The middle of the plan in all of 2026', JSON.stringify({ mark, byKey }));
    await page.evaluate(CLOSE);
    await page.evaluate(`document.querySelector('.plan-details summary').click()`);
    const sums = await page.evaluate(`document.querySelectorAll('.plan-made button').length`);
    const irregular = sums ? await page.evaluate(`document.querySelectorAll('.plan-made button')[${sums - 1}].click()`).then(() => page.waitFor(SHEET, `${label}: the irregular amounts`)) : null;
    check(`${label}: the irregular amounts are a sum of rows and are reproduced (${irregular?.check})`, irregular?.kind.includes('is-match'), JSON.stringify(irregular));
    await page.evaluate(CLOSE);
    const table = await page.evaluate(`[...document.querySelectorAll('.plan-table tr')].map(tr => [...tr.cells].map(c => c.textContent))`), record = engine.planRecord();
    check(`${label}: the table has every month end with the engine's record (${table[1].join(' | ')})`, table.length === 8 && table.slice(1).every((row, k) => row[3] === (record.leads[k].n ? `${record.leads[k].inside} of ${record.leads[k].n}` : '–')), JSON.stringify(table));
    const stored = await page.evaluate(`JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })`);
    check(`${label}: nothing that was asked is stored`, !stored.includes(String(amount)) && !stored.includes(bill?.merchant ?? '\u0000'), stored);

    // ---- it fits, also with the longest names and the widest period
    for (const [width, height] of [[320, 700], [390, 844], [1280, 900]]) {
      await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
      await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))`);
      const bad = [];
      await page.evaluate(choose('#planBill', bill?.merchant));
      for (const period of ['2026-09', '2027-03', 'year']) { await page.evaluate(choose('#planPeriod', period)); bad.push(...(await page.evaluate(PLAN_FITS)).map(b => `${period}: ${b}`)); }
      check(`${label}: at ${width}px nothing sticks out of the card, with its table open`, !bad.length, JSON.stringify(bad.slice(0, 6)));
    }

    // Yen have the longest figures, and the Tokyo demo brings them.
    await page.evaluate(`document.querySelector('#resetBtn').click()`);
    await page.waitFor(`!document.querySelector('#landing').hidden`, `${label}: the landing page before Tokyo`);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: true });
    await page.evaluate(`document.querySelector('#tokyoBtn').click()`);
    await page.waitFor(`${READY} && document.querySelector('.plan-detail').textContent.includes('¥')`, `${label}: the Tokyo demo`);
    await page.evaluate(`document.querySelector('.plan-details').open = true`);
    const yen = await page.evaluate(PLAN_FITS);
    check(`${label}: at 320px the Tokyo demo's plan fits, in yen`, !yen.length, JSON.stringify(yen));

    // ---- too little to plan from
    await page.evaluate(`document.querySelector('#resetBtn').click()`);
    await page.waitFor(`!document.querySelector('#landing').hidden`, `${label}: the landing page`);
    await page.evaluate(chooseDated([['short.csv', generateSampleCSV({ seed: 7, months: 3, endDate: '2026-09-17' }), Date.UTC(2026, 8, 17)]]));
    await page.waitFor(`!document.querySelector('#dashboard').hidden && !!document.querySelector('#plan .fc-none')`, `${label}: the short ledger`);
    const none = await page.evaluate(`document.querySelector('#plan').textContent + document.querySelector('#planAsOf').textContent`);
    check(`${label}: a short ledger gets a reason and no fan ("${none}")`, /^No plan yet\. A plan needs 4 complete months .* This ledger ends with 2\.$/.test(none), none);
    checkClean(label, page);
  } catch (err) {
    check(`${label}: the scenario ran to the end`, false, err.message);
  } finally {
    await page.close();
  }
}
