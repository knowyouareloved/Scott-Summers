// Draws the pictures a shared link shows: home/share.png for the site, share-sky.png, share-company.png and share-tide.png for
// three pages with pictures of their own. `node home/tools/share.mjs [name …]` (needs Playwright's Chromium).
import { writeFile } from "node:fs/promises";
import { serve, browsers } from "../tests/serve.mjs";
import { TYPICAL, FACTS, skyGlimpse, rulerGlimpse, tideGlimpse } from "../build.mjs";
import { frame, roof, shapes } from "../plot.js";
import { TEXT } from "../text.mjs";

const f = frame(1200, 400, { x: 110, t: 14, b: 40 }, roof(TYPICAL)), h1 = TEXT.en.front(FACTS).h1, tour = TEXT.en.tour(FACTS);
// the open half of a year: no name and no outcome, the end is the reader's to guess
const list = shapes(f, TYPICAL, { guess: TYPICAL.sum, w: { start: "Start", half: "Half year", full: "Full year", last: "last year" } }).filter(([, , text]) => text !== "100").map(([tag, a, text]) => `<${tag} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(" ")}>${text ?? ""}</${tag}>`).join("");
const site = `<main class="split"><h1><span>${h1[0]}</span> <span>${h1[1]}</span></h1><p class="name">Scott Summers</p><div class="field"><svg viewBox="0 0 1200 400">${list}<circle class="open" cx="${f.X(1)}" cy="${f.Y(TYPICAL.sum)}" r="24"/><text class="ask" x="${f.X(1)}" y="${f.Y(TYPICAL.sum) + 11}" text-anchor="middle">?</text></svg></div></main>`;
/** The front page's own small picture of a page, large, with the page's name under it. */
const own = (id, cls, picture) => `<main class="glimpses own"><article class="${cls}">${picture()}<h3>${tour.names[id]}</h3><p>${tour.says[id]}</p><p class="by">Scott Summers</p></article></main>`;
const PICTURES = { share: site, "share-sky": own("sky", "night", skyGlimpse), "share-company": own("company", "closer", rulerGlimpse), "share-tide": own("tide", "tide", tideGlimpse) };
const css = `body{width:1200px;height:630px;overflow:hidden} .split{height:630px;align-content:space-between} .split h1{font-size:72px;padding-top:44px} .split h1>:first-child{padding-left:48px} .name{position:absolute!important;left:48px;top:206px;font-size:30px;font-weight:700;color:var(--on-sun)} .field{height:400px;margin:0} .field text{font-size:22px} .field .num{font-size:28px} .field .year{stroke-width:8} .field .guess{stroke-width:5;stroke-dasharray:4 14} .field .last{stroke-width:3} .open{fill:var(--sun);stroke:var(--ink);stroke-width:6} .field .ask{font-size:32px;font-weight:700;fill:var(--on-sun)}
.own article{position:relative;display:block!important;grid-column:1/-1;height:630px;padding:0 48px!important} .own .glimpse{height:390px!important;width:1200px!important;margin:0 0 0 -48px!important} .own h3{font-size:76px;margin:32px 0 14px} .own article p{padding:0!important;font-size:27px;line-height:1.35;max-width:32em} .own article .by{position:absolute;right:48px;top:434px;font-weight:700;font-size:26px}`;
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(PICTURES);
const server = await serve({ "home/share.css": css, ...Object.fromEntries(names.map((n) => [`${n}-draft.html`, `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><link rel="stylesheet" href="home/home.css"><link rel="stylesheet" href="home/share.css"><body>${PICTURES[n]}</body></html>`])) });
const b = await (await browsers()).chromium.launch({ executablePath: process.env.CHROMIUM });
for (const n of names) {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "light" });
  await p.goto(`${server.base}${n}-draft.html`); await p.evaluate(() => document.fonts.ready);
  await writeFile(new URL(`../${n}.png`, import.meta.url), await p.screenshot());
  console.log(`wrote home/${n}.png`);
}
await b.close(); server.close();
