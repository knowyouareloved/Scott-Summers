// Draws home/share.png, the picture a shared link shows: `node home/tools/share.mjs` (needs Playwright's Chromium).
import { writeFile } from "node:fs/promises";
import { serve, browsers } from "../tests/serve.mjs";
import { TYPICAL } from "../build.mjs";
import { frame, roof, shapes } from "../plot.js";
import { TEXT } from "../text.mjs";

const f = frame(1200, 400, { x: 110, t: 14, b: 40 }, roof(TYPICAL)), h1 = TEXT.en.front({ companies: 0, annual: 0, inyear: 0 }).h1;
// the open half of a year: no name and no outcome, the end is the reader's to guess
const list = shapes(f, TYPICAL, { guess: TYPICAL.sum, w: { start: "Start", half: "Half year", full: "Full year", last: "last year" } }).filter(([, , text]) => text !== "100").map(([tag, a, text]) => `<${tag} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(" ")}>${text ?? ""}</${tag}>`).join("");
const page = `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><link rel="stylesheet" href="home/home.css"><link rel="stylesheet" href="home/share.css"><body><main class="split"><h1><span>${h1[0]}</span> <span>${h1[1]}</span></h1><p class="name">Scott Summers</p><div class="field"><svg viewBox="0 0 1200 400">${list}<circle class="open" cx="${f.X(1)}" cy="${f.Y(TYPICAL.sum)}" r="24"/><text class="ask" x="${f.X(1)}" y="${f.Y(TYPICAL.sum) + 11}" text-anchor="middle">?</text></svg></div></main></body></html>`;
const css = `body{width:1200px;height:630px;overflow:hidden} .split{height:630px;align-content:space-between} .split h1{font-size:72px;padding-top:44px} .split h1>:first-child{padding-left:48px} .name{position:absolute!important;left:48px;top:206px;font-size:30px;font-weight:700;color:var(--on-sun)} .field{height:400px;margin:0} .field text{font-size:22px} .field .num{font-size:28px} .field .year{stroke-width:8} .field .guess{stroke-width:5;stroke-dasharray:4 14} .field .last{stroke-width:3} .open{fill:var(--sun);stroke:var(--ink);stroke-width:6} .field .ask{font-size:32px;font-weight:700;fill:var(--on-sun)}`;
const site = await serve({ "share-draft.html": page, "home/share.css": css }), b = await (await browsers()).chromium.launch({ executablePath: process.env.CHROMIUM });
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "light" });
await p.goto(`${site.base}share-draft.html`); await p.evaluate(() => document.fonts.ready);
await writeFile(new URL("../share.png", import.meta.url), await p.screenshot());
await b.close(); site.close();
console.log("wrote home/share.png");
