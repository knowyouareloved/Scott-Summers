// "On the record" in real browsers: `node tests/browser-record.mjs`. The same switches as tests/browser.mjs
// (PLAYWRIGHT, BROWSERS, CHROMIUM, AXE, SHOTS). The record is SYNTHETIC (tests/fixtures/record.mjs), at three
// moments: the day of the lock, while outcomes arrive, after the year has closed. REAL=1 draws the committed one instead.
import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { syntheticRecord, STAGES, NOT_LOCKED } from "./fixtures/record.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), PAGE = "arena/record/live/page.json", require = createRequire(import.meta.url);
let playwright;
try { playwright = require(process.env.PLAYWRIGHT || "playwright"); } catch { console.error("Playwright is not installed (see the top of tests/browser.mjs)"); process.exit(1); }
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".woff2": "font/woff2" };
const json = async (f) => JSON.parse(await readFile(path.join(ROOT, "data", f), "utf8")), made = [await json("universe.json"), await json("comps.json")];
const stages = Object.fromEntries(Object.keys(STAGES).map((stage) => [stage, JSON.stringify(syntheticRecord(...made, { stage }))]));
let served = stages.today, undelivered = null, asked = [];
const server = http.createServer(async (req, res) => {
  const rel = new URL(req.url, "http://x").pathname.slice(1) || "index.html", type = { "content-type": TYPES[path.extname(rel)] ?? "text/plain" };
  asked.push(rel);
  try {
    if (undelivered && rel.endsWith(undelivered)) { res.writeHead(503).end(); return; }
    if (rel === PAGE && !process.env.REAL && served === null) throw new Error("missing");
    res.writeHead(200, type).end(rel === PAGE && !process.env.REAL ? served : await readFile(path.join(ROOT, path.normalize(`/${rel}`))));
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`, shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const axe = await readFile(process.env.AXE || path.join(ROOT, "../spendscape/node_modules/axe-core/axe.min.js"), "utf8").catch(() => null);

let good = 0, failed = 0;
const check = async (name, run) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await run(); good += 1; } catch (e) { failed += 1; console.error(`✗ ${name}\n  ${String(e.message).split("\n").slice(0, 8).join("\n  ")}`); } };
/** In the page: what sticks out of the section, or is torn. */
const fits = () => {
  const bad = [], W = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > W) bad.push(`the page is ${document.documentElement.scrollWidth} wide on ${W}`);
  for (const el of document.querySelectorAll(".onrecord *")) { const r = el.getBoundingClientRect(); if (r.width && !el.closest("svg") && (r.left < -0.5 || r.right > W + 0.5)) bad.push(`${el.tagName}.${el.className} ${el.textContent.slice(0, 30)}`); }
  for (const el of document.querySelectorAll(".rc-v span")) if (new Set([...el.getClientRects()].map((r) => Math.round(r.top))).size > 1) bad.push(`torn: ${el.textContent}`);
  return bad;
};

for (const engine of (process.env.BROWSERS || "chromium,firefox,webkit").split(",")) {
  const browser = await playwright[engine].launch(engine === "chromium" && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const open = async ({ code = "7203", lang = "en", width = 1280, dark = false, wide = false, day = STAGES.today, stay = false } = {}) => {
    const p = await browser.newPage({ viewport: { width, height: 800 }, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce", locale: lang === "ja" ? "ja-JP" : "en-GB" });
    p.errors = []; p.on("pageerror", (e) => p.errors.push(e.message));
    if (wide) await p.route("**/styles.css", async (r) => r.fulfill({ contentType: "text/css", body: (await readFile(path.join(ROOT, "styles.css"), "utf8")).replace(/--latin:[^;]+;/, '--latin: "DejaVu Sans", Verdana;') }));
    await p.clock.setFixedTime(new Date(`${day}T09:00:00Z`)); await p.goto(`${base}#${code}`, { waitUntil: "load" }); await p.waitForSelector(".onrecord");
    if (!stay) await p.waitForFunction(() => { if (!document.querySelector(".onrecord .rc-end")) document.querySelector(".onrecord").scrollIntoView(); return !!document.querySelector(".onrecord .rc-end"); });
    await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const shot = (p, name) => shots && p.locator(".onrecord").screenshot({ path: path.join(shots, `${engine}-${name}.png`) });
  for (const [stage, day] of Object.entries(STAGES)) for (const lang of ["en", "ja"]) for (const width of [320, 390, 1280]) {
    if (engine !== "chromium" && (stage === "june" || (width === 390) === (lang === "en"))) continue;
    await check(`${engine} ${stage} ${lang} ${width}: everything fits, all methods can be opened, the rules of accessibility hold`, async () => {
      served = stages[stage];
      const p = await open({ lang, width, day, dark: width === 390 });
      await shot(p, `${stage}-${lang}-${width}`);
      assert.deepEqual(await p.evaluate(fits), []);
      for (const el of await p.locator(".onrecord summary").all()) { await el.focus(); await p.keyboard.press("Enter"); }
      if (!process.env.REAL) assert.equal(await p.locator(".rc-rows li:visible").count(), 14);
      assert.deepEqual(await p.evaluate(fits), []);
      if (axe) { await p.evaluate(axe); assert.deepEqual(await p.evaluate(async () => (await globalThis.axe.run(document.querySelector(".onrecord"), { resultTypes: ["violations"] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3)}`)), []); }
      assert.deepEqual(p.errors, []); await p.close();
    });
  }
  await check(`${engine}: other companies, a loss, one figure only, not locked, not counted, in a font a quarter wider`, async () => {
    served = stages.june;
    for (const code of ["7201", "8001", "9983", "6758", "7269", NOT_LOCKED]) for (const wide of [false, true]) { const p = await open({ code, width: 320, wide, day: STAGES.june }); await shot(p, `${code}${wide ? "-wide" : ""}`); assert.deepEqual(await p.evaluate(fits), [], code); await p.close(); }
  });
  await check(`${engine}: fetched on demand; a failure is said, can be tried again, and the focus stays`, async () => {
    served = stages.today;
    for (const lost of [PAGE, "record.css", "src/record.js", "view/record.js", "words-record.js", "src/yen.js", "src/nowcast.js"]) {
      asked = []; const p = await open({ stay: true }); await p.waitForTimeout(200);
      assert.deepEqual(asked.filter((f) => /record|yen/.test(f)), [], "nothing of it on a first visit");
      undelivered = lost; await p.evaluate(() => { globalThis.IntersectionObserver = undefined; document.querySelector(".onrecord .plain").focus({ preventScroll: true }); }); await p.keyboard.press("Enter");
      await p.waitForFunction(() => /didn't load/.test(document.querySelector(".onrecord").textContent), null, { timeout: 8000 });
      undelivered = null; await p.locator(".onrecord .plain").focus(); await p.keyboard.press("Enter");
      await p.waitForSelector(".onrecord .rc-boxes", { timeout: 8000 }); assert.ok(await p.evaluate(() => !!document.activeElement.closest(".onrecord")), lost); await p.close();
    }
  });
  await check(`${engine}: every control of the page has a name that a screen reader can say`, async () => {
    served = stages.today; const p = await open();
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("button, input, select, a[href], summary")].filter((e) => e.checkVisibility() && !(e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || e.labels?.length || e.textContent.trim())).map((e) => e.dataset.k ?? e.outerHTML.slice(0, 80))), []);
    for (const name of [/Return shareholders require/, /Growth of net assets/, /Share of the gap/]) assert.equal(await p.getByRole("slider", { name }).count(), 1, `${name}`); await p.close();
  });
  await check(`${engine}: an address with a company that is not here is said, on arrival and later, and nothing else is claimed to be it`, async () => {
    served = stages.today; const says = (p, code) => p.waitForFunction((c) => { const t = document.querySelector("#say:not(.vh)")?.textContent; return t?.includes(c) && t; }, code).then((h) => h.jsonValue());
    for (const [hash, want] of [["7974", /7974.*Mitsubishi Electric/], ["9999&lang=ja", /9999.*三菱電機/]]) { const p = await open({ stay: true, code: hash }); assert.match(await says(p, hash.slice(0, 4)), want); await p.evaluate(() => { location.hash = "#7267"; }); await p.waitForFunction(() => /7267/.test(document.title)); assert.equal(await p.textContent("#say"), "", "the sentence about the company before goes with it"); await p.evaluate(() => { location.hash = "#7974"; }); assert.match(await says(p, "7974"), /7974.*(Honda|本田)/); assert.match(await p.title(), /7267/); await p.close(); }
    const p = await open({ stay: true }); assert.equal(await p.textContent("#say"), ""); await p.close();
  });
  await check(`${engine}: a link with at=record opens the page there, in its language, and it stays there`, async () => {
    served = stages.today;
    for (const [hash, width, title] of [["#at=record&lang=ja", 390, "予測の記録"], ["#7203&at=record", 1280, "On the record"]]) {
      const p = await browser.newPage({ viewport: { width, height: 800 }, locale: "en-GB" });
      await p.goto(base + hash, { waitUntil: "load" });
      const there = () => { const h = document.querySelector("#rc-h"), top = h?.getBoundingClientRect().top; return document.querySelector(".onrecord .rc-boxes") && document.querySelectorAll("section.ahead").length === 0 && top >= 0 && top < 120; };
      await p.waitForFunction(there, null, { timeout: 15000 }); await p.waitForTimeout(600);
      assert.ok(await p.evaluate(there), "nothing pushes it away"); assert.equal(await p.textContent("#rc-h"), title); await p.close();
    }
  });
  if (!process.env.REAL) await check(`${engine}: no file yet, a damaged one, an old one: said in words, and the rest of the page stands`, async () => {
    for (const [file, says] of [[null, /Nothing is locked yet/], ["{ no", /damaged/], [JSON.stringify({ schema: "tokyo-comps/arena-page@9" }), /damaged/]]) {
      served = file; const p = await open(); assert.match(await p.textContent(".onrecord"), says); assert.ok(await p.locator(".comps").count()); assert.deepEqual(p.errors, []); await shot(p, `none-${says.source.slice(0, 7)}`); await p.close();
    }
    served = stages.today; const p = await open({ day: "2027-03-20" }); assert.match(await p.textContent(".rc-end"), /last looked for on 28 Dec 2026/); await p.close();
  });
  await browser.close();
}
server.close();
console.log(`${good} checks passed, ${failed} failed${axe ? "" : "; the accessibility rules were NOT run (no axe-core)"}`);
process.exit(failed ? 1 : 0);
