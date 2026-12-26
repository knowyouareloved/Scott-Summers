// Accessibility test: `npm run test:a11y` (needs `npm ci` for axe-core, and a Chrome on the machine).
//
// The real page in headless Chrome, at a phone's size (390×844) and a laptop's (1280×800), in
// the light and in the dark theme. In each of the four, every state a person can be in is
// audited with axe-core's default rules:
//
//   the landing page · the dashboard with the demo (run strip, status line, forecast card,
//   range, charts, tables, the learning switch) · a trace sheet · the vault's dialog with its
//   passphrase form · the dashboard with a kept ledger · the locked landing page with its
//   unlock form · a ledger with learned categories and their marks · the sheet that says why
//   a category was learned · the Upstream card of the Tokyo demo, a line open and a correction made
//
// Two things must hold in every one of them:
//   1. axe reports no violation.
//   2. Every text element axe could not decide the contrast of is measured here. axe gives up
//      where a background is a gradient or lies under another element, which on this page is
//      most of the dashboard. The measurement does not reason about styles: the element is
//      scrolled into view and photographed twice, as it is and with its text made transparent.
//      Every pixel under the text is then a background the text is really seen against; the
//      text's computed colour (with its opacity) is laid over each, and the lowest ratio must
//      reach WCAG AA: 4.5 to 1, or 3 to 1 for large text (24 px, or 18.66 px bold). The two
//      pictures must differ, or the element is reported as not measured.
// Anything else axe leaves undecided is printed and fails the run, so that "needs review"
// cannot become a place where findings are parked.
//
//   CHROME_BIN=/path/to/chrome   use this browser
//   A11Y_SHOTS=dir               also save a screenshot of every state there
import { readFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { syntheticSnapshot } from './snapshot-fixture.js';
import { PREFIX, startServer, findChrome, launch, connect, openPage, sleep } from './chrome.mjs';

const VIEWPORTS = [{ width: 390, height: 844, mobile: true }, { width: 1280, height: 800, mobile: false }];
const SCHEMES = ['light', 'dark'];
const PASSPHRASE = 'correct horse battery staple';

let axeSource;
try {
  axeSource = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
} catch {
  console.error('accessibility test: axe-core is not installed. Run `npm ci` first.');
  process.exit(1);
}

// ---------- what runs in the page ----------

// axe's findings, slimmed to what is printed; and for every element whose contrast it could
// not decide, the colours needed to decide it here.
const AUDIT = `(async () => {
  // numbers left by an earlier audit of this page would end up in axe's selectors
  for (const earlier of document.querySelectorAll('[data-contrast-probe]')) delete earlier.dataset.contrastProbe;
  const result = await axe.run(document, { resultTypes: ['violations', 'incomplete'] });
  const slim = list => list.map(rule => ({ id: rule.id, impact: rule.impact, help: rule.help,
    nodes: rule.nodes.map(node => ({ target: node.target.join(' '), html: node.html.slice(0, 160), why: (node.failureSummary ?? '').split('\\n').slice(1).join(' ').trim() })) }));

  // every element whose contrast axe left open gets a number, to be measured one by one
  const probes = [];
  for (const rule of result.incomplete.filter(rule => rule.id === 'color-contrast')) {
    for (const node of rule.nodes) {
      const element = document.querySelector(node.target.at(-1));
      if (element) element.dataset.contrastProbe = probes.length;
      probes.push({ target: node.target.join(' '), found: Boolean(element) });
    }
  }
  return { violations: slim(result.violations), undecided: slim(result.incomplete.filter(rule => rule.id !== 'color-contrast')), probes, passes: result.passes.length, version: axe.version };
})()`;

// Probe k, brought on screen: where its text is, and what colour it is.
const PROBE = k => `(async () => {
  const element = document.querySelector('[data-contrast-probe="${k}"]');
  element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const style = getComputedStyle(element);
  // The boxes of the element's own text; for a form control, which has no text nodes, the box inside its padding.
  const boxes = [];
  for (const node of element.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    boxes.push(...range.getClientRects());
  }
  if (!boxes.length) {
    const box = element.getBoundingClientRect(), px = name => parseFloat(style[name]) || 0;
    boxes.push({ left: box.left + px('borderLeftWidth') + px('paddingLeft'), right: box.right - px('borderRightWidth') - px('paddingRight'),
      top: box.top + px('borderTopWidth') + px('paddingTop'), bottom: box.bottom - px('borderBottomWidth') - px('paddingBottom') });
  }
  const left = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.left)))), top = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.top))));
  const right = Math.min(innerWidth, Math.ceil(Math.max(...boxes.map(b => b.right)))), bottom = Math.min(innerHeight, Math.ceil(Math.max(...boxes.map(b => b.bottom))));
  const [r, g, b, a = '1'] = /rgba?\\(([^)]+)\\)/.exec(element instanceof SVGElement ? style.fill : style.color)[1].split(/[\\s,/]+/).filter(Boolean).map(Number);
  let opacity = Number(a);
  for (let up = element; up; up = up.parentElement) opacity *= Number(getComputedStyle(up).opacity);
  const size = parseFloat(style.fontSize), bold = Number(style.fontWeight) >= 700;
  // a screenshot's clip is in page coordinates, the boxes are in the viewport's
  return { clip: { x: left + visualViewport.pageLeft, y: top + visualViewport.pageTop, width: right - left, height: bottom - top }, colour: [r, g, b, opacity], size, bold,
    needed: size >= 24 || (bold && size >= 18.66) ? 3 : 4.5, text: (element.textContent ?? '').trim().replace(/\\s+/g, ' ').slice(0, 40) };
})()`;
const HIDE_STYLE = `(() => {
  const style = document.createElement('style');
  style.id = 'contrast-probe-style';
  style.textContent = '[data-contrast-hidden], [data-contrast-hidden] * { color: transparent !important; -webkit-text-fill-color: transparent !important; fill-opacity: 0 !important; '
    + 'text-shadow: none !important; transition: none !important; animation: none !important; caret-color: transparent !important; } '
    + '[data-contrast-hidden]::placeholder { color: transparent !important; }';
  document.head.append(style);
})()`;
const HIDE = (k, on) => `(async () => {
  document.querySelector('[data-contrast-probe="${k}"]').toggleAttribute('data-contrast-hidden', ${on});
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
})()`;

/** A PNG as Chrome writes it (8 bits a channel, RGB or RGBA, not interlaced) → { width, height, at(x, y) → [r, g, b] }. */
function decodePng(buffer) {
  let at = 8, width = 0, height = 0, channels = 0;
  const data = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at), type = buffer.toString('latin1', at + 4, at + 8), body = buffer.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      if (body[8] !== 8 || (body[9] !== 2 && body[9] !== 6) || body[12] !== 0) throw new Error(`a PNG this test does not read: depth ${body[8]}, colour type ${body[9]}, interlace ${body[12]}`);
      channels = body[9] === 6 ? 4 : 3;
    } else if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels, pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0, b = y ? pixels[(y - 1) * stride + x] : 0, c = x >= channels && y ? pixels[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predicted = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      pixels[y * stride + x] = (line[x] + predicted) & 255;
    }
  }
  return { width, height, pixels, at: (x, y) => [pixels[y * stride + x * channels], pixels[y * stride + x * channels + 1], pixels[y * stride + x * channels + 2]] };
}

const luminance = ([r, g, b]) => {
  const linear = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};
/** The WCAG contrast ratio of two opaque colours. */
export const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

/** Measure probe k of the page: { target, text, ratio, needed } or { target, error }. */
async function measure(page, k, target) {
  const probe = await page.evaluate(PROBE(k));
  const { clip } = probe;
  if (!(clip.width > 0 && clip.height > 0)) return { target, text: probe.text, error: 'its text is not on screen' };
  const shot = async () => decodePng(Buffer.from((await page.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } })).data, 'base64'));
  const seen = await shot();
  await page.evaluate(HIDE(k, true));
  const behind = await shot();
  await page.evaluate(HIDE(k, false));
  if (seen.pixels.equals(behind.pixels)) return { target, text: probe.text, error: 'hiding its text changed no pixel, so nothing was measured' };
  const [r, g, b, alpha] = probe.colour;
  let lowest = Infinity;
  for (let y = 0; y < behind.height; y++) {
    for (let x = 0; x < behind.width; x++) {
      const background = behind.at(x, y);
      const text = [r, g, b].map((channel, c) => channel * alpha + background[c] * (1 - alpha));
      lowest = Math.min(lowest, contrast(text, background));
    }
  }
  return { target, text: probe.text, size: probe.size, bold: probe.bold, needed: probe.needed, ratio: Math.floor(lowest * 100) / 100 };
}

const APP_READY = `!!document.querySelector('#keep .keep')`;
const DASHBOARD_READY = `!document.querySelector('#dashboard').hidden && document.querySelectorAll('#txTable tr').length > 1 && [...document.querySelectorAll('#kpis .kpi-value')].length >= 4`;
const DIALOG = 'dialog.vault-sheet';
const clickButton = (scope, text) => `(() => {
  const b = [...document.querySelectorAll(${JSON.stringify(scope)})].flatMap(n => [...n.querySelectorAll('button')]).find(b => b.textContent.trim() === ${JSON.stringify(text)});
  if (!b) throw new Error('no button "${text}" in ${scope}');
  b.click();
})()`;
const submitForm = (scope, values) => `(() => {
  const form = document.querySelector(${JSON.stringify(scope)} + ' form');
  for (const [name, value] of Object.entries(${JSON.stringify(values)})) form.querySelector('[name="' + name + '"]').value = value;
  const box = form.querySelector('.vault-check input[required]');
  if (box) box.checked = true;
  form.requestSubmit();
})()`;
const chooseFiles = files => `(() => {
  const dt = new DataTransfer();
  for (const [name, text] of ${JSON.stringify(files)}) dt.items.add(new File([text], name, { type: 'text/csv' }));
  const input = document.querySelector('#fileInput');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`;
// Three branches of one shop: correcting the first files the other two, which are then marked.
const BRANCHES = ['Date,Description,Amount', '2026-03-09,CONSUM 4521 VALENCIA,-21.50', '2026-03-08,SQ *CONSUM MADRID,-8.25', '2026-03-07,CONSUM 7702 LEON,-12.00',
  '2026-03-06,CONSUM 7702 LEON,4.00', '2026-03-05,TALLER RUIZ,-90.00', '2026-03-04,MERCADONA MADRID,-30.10', '2026-03-01,SALARY ACME,2000.00'].join('\n');
const chooseCategory = (description, category) => `(() => {
  const row = [...document.querySelectorAll('#txTable tr')].find(tr => tr.querySelector('.desc')?.textContent === ${JSON.stringify(description)});
  const select = row.querySelector('select');
  select.value = ${JSON.stringify(category)};
  select.dispatchEvent(new Event('change', { bubbles: true }));
})()`;

// ---------- the run ----------

const results = [];
const totals = { audits: 0, violations: 0, measured: 0, lowest: Infinity, lowestAt: '', undecided: 0, passes: 0 };
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? '✓' : '✗'} ${name}${!ok && detail ? `\n    ${detail}` : ''}`);
}

const bin = await findChrome();
if (!bin) { console.error('accessibility test: no Chrome or Chromium found (set CHROME_BIN to a browser binary)'); process.exit(1); }
const server = await startServer({ 'data/companies.json': JSON.stringify(syntheticSnapshot()) });
const origin = `http://127.0.0.1:${server.address().port}`;
const profileDir = await mkdtemp(path.join(tmpdir(), 'spendscape-a11y-'));
const shots = process.env.A11Y_SHOTS ? path.resolve(process.env.A11Y_SHOTS) : null;
if (shots) await mkdir(shots, { recursive: true });
let chrome, cdp, crashed = null;

/** A tab at one size and in one theme. Motion is reduced so that nothing is audited mid-fade. */
async function openAt(url, viewport, scheme, shareWith) {
  return openPage(cdp, url, origin, {
    shareWith,
    before: async send => {
      await send('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.mobile });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
    },
  });
}

async function audit(page, where, state) {
  const label = `${where}, ${state}`;
  await sleep(250);                                   // let the last frame of the state be painted
  await page.evaluate(axeSource);
  const found = await page.evaluate(AUDIT);
  totals.audits++; totals.passes += found.passes; totals.version = found.version;
  if (shots) {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(shots, `${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`), Buffer.from(data, 'base64'));
  }
  const broken = found.violations.flatMap(rule => rule.nodes.map(node => `${rule.impact} ${rule.id}: ${node.target}\n      ${node.html}\n      ${node.why}`));
  totals.violations += broken.length;
  check(`${label}: no violation (${found.passes} rules passed)`, broken.length === 0, broken.join('\n    '));
  await page.evaluate(HIDE_STYLE);
  const measured = [];
  for (const [k, probe] of found.probes.entries()) {
    measured.push(probe.found ? await measure(page, k, probe.target) : { target: probe.target, error: 'the element is gone' });
  }
  const low = measured.filter(m => m.error || !(m.ratio >= m.needed));
  totals.measured += measured.length;
  for (const m of measured) if (m.ratio < totals.lowest) { totals.lowest = m.ratio; totals.lowestAt = `${label}: ${m.target} ("${m.text}")`; }
  check(`${label}: contrast measured for the ${measured.length} elements axe could not decide${measured.length ? `, lowest ${Math.min(...measured.map(m => m.ratio ?? 0)).toFixed(2)} to 1` : ''}`,
    low.length === 0, low.map(m => `${m.target} "${m.text}": ${m.error ?? `${m.ratio} to 1, needs ${m.needed} (${m.size}px${m.bold ? ' bold' : ''})`}`).join('\n    '));
  const open = found.undecided.flatMap(rule => rule.nodes.map(node => `${rule.id}: ${node.target} ${node.why}`));
  totals.undecided += open.length;
  check(`${label}: nothing else left undecided`, open.length === 0, open.join('\n    '));
}

async function auditUpstream(viewport, scheme) {
  const where = `${viewport.width}×${viewport.height} ${scheme}`;
  const page = await openAt(`${origin}${PREFIX}?demo=tokyo`, viewport, scheme);
  try {
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#upstream .up-company').length > 5`, `${where}: the Upstream card`);
    await page.evaluate(`document.querySelector('[data-k="toggle-3382"]').click()`);
    await page.evaluate(`(() => { const s = document.querySelector('#up-3382 .up-why select'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await page.waitFor(`document.querySelectorAll('.up-yours li').length === 1`, `${where}: a correction`);
    await page.evaluate(`document.querySelectorAll('.up-toggle').forEach((b, i) => i < 3 && b.click())`);
    await audit(page, where, 'the Upstream card, lines open, a question and a correction');
  } finally {
    await page.close();
  }
}

async function auditAll(viewport, scheme) {
  const where = `${viewport.width}×${viewport.height} ${scheme}`;
  // ---- landing, dashboard, trace sheet, the vault from off to locked
  let page = await openAt(`${origin}${PREFIX}`, viewport, scheme);
  try {
    await page.waitFor(`!document.querySelector('#landing').hidden && ${APP_READY}`, `${where}: the landing page`);
    await audit(page, where, 'landing page');
    await page.close();

    page = await openAt(`${origin}${PREFIX}?demo`, viewport, scheme);
    await page.waitFor(`${DASHBOARD_READY} && ${APP_READY} && !!document.querySelector('#forecast .fc-tile')`, `${where}: the demo`);
    // On a phone the forecast's chart and sentences start folded: the page is audited with them open.
    await page.evaluate(`(() => { const d = document.querySelector('#forecast details'); if (!d.open) d.querySelector('summary').click(); })()`);
    await audit(page, where, 'dashboard with the demo');
    // The Plan ahead card with everything open: a changed bill at a new price, the table and the method, and the form of the day.
    await page.waitFor(`/Its record|No plan this long/.test(document.querySelector('.plan-record')?.textContent ?? '')`, `${where}: the plan`);
    await page.evaluate(`(() => {
      const set = (selector, value) => { const n = document.querySelector(selector); n.value = value; n.dispatchEvent(new Event('change', { bubbles: true })); };
      set('#planBill', document.querySelectorAll('#planBill option')[2].value);
      set('#planKind', 'price');
      document.querySelector('.plan-details summary').click();
      document.querySelector('#forecast [data-k="day"]').click();
    })()`);
    await page.waitFor(`document.querySelectorAll('.plan-other').length === 3`, `${where}: the plan with a change`);
    await audit(page, where, 'the plan with a change and its details, and the form of the day');

    await page.evaluate(`document.querySelector('#kpis .kpi button').click()`);
    await page.waitFor(`(() => { const d = document.querySelector('dialog.trace-sheet'); return d?.open && d.querySelectorAll('.trace-rows li').length > 0 && d.querySelector('.trace-check').textContent; })()`, `${where}: the trace sheet`);
    await audit(page, where, 'trace sheet');
    await page.evaluate(`document.querySelector('dialog.trace-sheet').close()`);

    await page.evaluate(clickButton('#keep', 'Keep on this device'));
    await page.waitFor(`!!document.querySelector('${DIALOG}[open] .vault-panel')`, `${where}: the vault's dialog`);
    await audit(page, where, 'vault dialog');
    // a refused form shows its message; that state is audited too
    await page.evaluate(submitForm(DIALOG, { passphrase: 'short', repeat: 'short' }));
    await page.waitFor(`(() => { const m = document.querySelector('${DIALOG}[open] .vault-msg'); return m && !m.hidden; })()`, `${where}: the form's message`);
    await audit(page, where, 'vault dialog with its message');
    await page.evaluate(submitForm(DIALOG, { passphrase: PASSPHRASE, repeat: PASSPHRASE }));
    await page.waitFor(`!document.querySelector('${DIALOG}').open && document.querySelector('#keep .keep').classList.contains('is-good')`, `${where}: the vault to be on`, 60_000);
    await audit(page, where, 'dashboard with a kept ledger');

    await page.evaluate(clickButton('#keep', 'Manage'));
    await page.waitFor(`!!document.querySelector('${DIALOG}[open] .vault-choices')`, `${where}: the vault's choices`);
    await audit(page, where, 'vault dialog with its choices');

    // the same storage in a new tab: the landing page asks for the passphrase
    const locked = await openAt(`${origin}${PREFIX}`, viewport, scheme, page);
    try {
      await locked.waitFor(`!document.querySelector('#vaultLanding').hidden && !!document.querySelector('#vaultLanding form')`, `${where}: the locked landing page`);
      await audit(locked, where, 'locked landing page');
    } finally {
      await locked.close();
    }
  } finally {
    await page.close().catch(() => {});
  }

  // ---- learned categories and the sheet that explains one
  page = await openAt(`${origin}${PREFIX}`, viewport, scheme);
  try {
    await page.waitFor(APP_READY, `${where}: the page's script`);
    await page.evaluate(chooseFiles([['march.csv', BRANCHES]]));
    await page.waitFor(`${DASHBOARD_READY} && document.querySelectorAll('#txTable select').length === 7`, `${where}: the small ledger`);
    await page.evaluate(chooseCategory('CONSUM 4521 VALENCIA', 'Groceries'));
    await page.waitFor(`document.querySelectorAll('#txTable .learned-btn').length === 2`, `${where}: the learned rows`);
    await audit(page, where, 'learned categories');
    await page.evaluate(`document.querySelector('#txTable .learned-btn').click()`);
    await page.waitFor(`!!document.querySelector('dialog.trace-sheet[open] .why-item')`, `${where}: the reasons`);
    await audit(page, where, 'why a category was learned');
  } finally {
    await page.close();
  }
}

try {
  const launched = await launch(bin, profileDir);
  chrome = launched.chrome;
  cdp = await connect(launched.wsUrl);
  const { product } = await cdp.send('Browser.getVersion');
  console.log(`accessibility test · ${product} · ${origin}${PREFIX}\n`);
  for (const viewport of VIEWPORTS) for (const scheme of SCHEMES) {
    if (!process.env.A11Y_ONLY_UPSTREAM) await auditAll(viewport, scheme);
    await auditUpstream(viewport, scheme);
  }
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

if (crashed) { console.error(`\naccessibility test could not run: ${crashed.stack ?? crashed}`); process.exit(1); }
const failed = results.filter(result => !result.ok);
console.log(`\naxe-core ${totals.version}: ${totals.audits} audits, ${totals.violations} violations, ${totals.undecided} left undecided;`
  + ` contrast measured for ${totals.measured} elements, lowest ${Number.isFinite(totals.lowest) ? `${totals.lowest.toFixed(2)} to 1` : 'n/a'}`
  + `${Number.isFinite(totals.lowest) ? ` (${totals.lowestAt})` : ''}`);
console.log(`${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
