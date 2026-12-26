// Draws share.png, the picture a shared link shows: `node tools/share.mjs` (needs Playwright's Chromium; PLAYWRIGHT
// names a copy that is somewhere else). The ridges are the demo's own, drawn by the page and only coloured here.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serve, PREFIX } from '../../tools/site/serve.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const site = await serve(), browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
await page.goto(`http://127.0.0.1:${site.address().port}${PREFIX}spendscape/?demo`);
await page.waitForSelector('#range svg path');
await page.evaluate(() => {
  const svg = document.querySelector('#range svg').cloneNode(true), h = (tag, text, style) => { const node = document.createElement(tag); node.textContent = text; node.style.cssText = style; return node; };
  svg.style.cssText = 'position:absolute;left:0;bottom:0;width:1200px;height:330px;display:block';
  svg.setAttribute('preserveAspectRatio', 'none');
  for (const path of svg.querySelectorAll('path')) path.style.cssText = 'fill:#4453d6;fill-opacity:1;stroke:#c9d0fb;stroke-width:2.5;opacity:1;vector-effect:non-scaling-stroke';
  document.body.replaceChildren(svg, h('p', 'Spendscape', 'position:absolute;left:56px;top:48px;margin:0;font-size:32px;font-weight:700'),
    h('p', 'See where your money actually goes.', 'position:absolute;left:56px;top:104px;margin:0;font-size:66px;font-weight:750;line-height:1.1;letter-spacing:-.025em;max-width:800px'),
    h('p', 'Read in your browser. Never uploaded.', 'position:absolute;left:56px;top:266px;margin:0;font-size:28px'));
  document.body.style.cssText = 'position:relative;width:1200px;height:630px;margin:0;overflow:hidden;background:#4453d6;color:#fff';
});
await page.screenshot({ path: fileURLToPath(new URL('../share.png', import.meta.url)) });
await browser.close();
site.close();
console.log('wrote share.png');
