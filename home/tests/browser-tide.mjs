// "When is the total known?" in real browsers: `node home/tests/browser-tide.mjs` (see browser.mjs for PLAYWRIGHT, BROWSERS, CHROMIUM, AXE, SHOTS).
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serve, browsers } from "./serve.mjs";
import { layout, rulesWith } from "./look.mjs";

const pw = await browsers(), AXE = process.env.AXE || fileURLToPath(new URL("../../spendscape/node_modules/axe-core/axe.min.js", import.meta.url)), axe = existsSync(AXE), rules = rulesWith(axe && await readFile(AXE, "utf8"));
if (process.env.AXE_REQUIRED && !axe) { console.error("the accessibility rules are missing"); process.exit(1); }
const site = await serve({}), lost = await serve({ "home/tide/tide.json": 404 });
if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });
let checks = 0, failed = 0;
const check = async (name, run) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await run(); checks += 1; } catch (e) { failed += 1; console.error(`✗ ${name}\n  ${String(e.message).split("\n").slice(0, 8).join("\n  ")}`); } };
/** The words in the picture must not lie over each other, on any day. */
const drawn = () => { const at = [...document.querySelectorAll("#picture text")].map((el) => ({ el, r: el.getBoundingClientRect() })), bad = []; at.forEach((a, i) => at.slice(i + 1).forEach((b) => { if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top + 4 < b.r.bottom - 4 && b.r.top + 4 < a.r.bottom - 4) bad.push(`"${a.el.textContent}" over "${b.el.textContent}"`); })); return bad; };

for (const engine of (process.env.BROWSERS || "chromium,firefox,webkit").split(",")) {
  const b = await pw[engine].launch(engine === "chromium" && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const open = async (path, { on = site, wait = ".tide[data-ready]", ...o } = {}) => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", ...o }), p = await c.newPage(); p.errors = []; p.asked = [];
    p.on("pageerror", (e) => p.errors.push(e.message)); p.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/preload/i.test(m.text())) p.errors.push(m.text()); }); p.on("request", (r) => p.asked.push(r.url()));
    await p.goto(on.base + path, { waitUntil: "load" }); if (wait) await p.waitForSelector(wait, { state: "attached" }); if (o.javaScriptEnabled !== false) await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const done = async (p) => { assert.deepEqual(p.errors, []); assert.ok(p.asked.every((url) => url.startsWith(site.base)), "asked another site"); await p.context().close(); };
  const now = (p) => p.getAttribute(".handle", "aria-valuetext"), pick = (p, name, value) => p.check(`[name="${name}"][value="${value}"]`, { force: true });

  for (const lang of ["en", "ja"]) for (const colorScheme of ["light", "dark"]) for (const width of [320, 390, 768, 1280]) {
    if (engine !== "chromium" && ((lang === "en") !== (colorScheme === "light") || width === 768 || (width === 390 && lang === "en"))) continue;
    await check(`${engine} ${lang} ${colorScheme} ${width}: every year, figure and end of the season fits`, async () => {
      const p = await open(`home/tide/${lang === "ja" ? "ja.html" : ""}`, { viewport: { width, height: width < 700 ? 844 : 800 }, colorScheme });
      assert.deepEqual(await p.evaluate(layout), []); if (width !== 768) assert.deepEqual(await rules(p), []);
      if (process.env.SHOTS && engine !== "webkit") await p.screenshot({ path: `${process.env.SHOTS}/${engine}-tide-${lang}-${colorScheme}-${width}.png`, fullPage: true });
      for (const year of width === 320 ? [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026] : [2019, 2026]) for (const figure of ["R", "O"]) {
        await pick(p, "year", year); await pick(p, "figure", figure); await p.focus(".handle");
        for (const key of ["Home", "PageUp", "PageUp", "PageUp", "PageUp", "PageUp", "End", "PageDown"]) { await p.keyboard.press(key); assert.deepEqual([...await p.evaluate(drawn), ...await p.evaluate(layout)], [], `${year} ${figure} ${key} ${await now(p)}`); }
      }
      await p.focus(".handle"); await p.keyboard.press("End"); if (width !== 768) assert.deepEqual(await rules(p), []); await done(p);
    });
  }

  await check(`${engine}: pulling the day moves the ground, the sentence and the numbers together`, async () => {
    const p = await open("home/tide/#2023"), box = await p.locator("#flow").boundingBox(), knob = await p.locator(".knob").boundingBox(), sun = async () => Number(await p.getAttribute("#picture .sun", "width"));
    assert.equal(await p.textContent("#who"), "31 Dec 2023"); assert.equal(await p.isVisible(".pull"), true); const before = await sun(), was = await p.textContent("#says");
    await p.mouse.move(knob.x + 17, knob.y + 17); await p.mouse.down(); await p.mouse.move(box.x + 110, knob.y + 17, { steps: 8 }); await p.mouse.up();
    const after = await sun(); assert.ok(after < before - 200); assert.notEqual(await p.textContent("#says"), was); assert.equal(await p.isVisible(".pull"), false);
    const at = await p.locator(".knob").boundingBox(); assert.ok(Math.abs(at.x + at.width / 2 - box.x - after) < 1.5, "the hand stands on the edge of the ground");
    const months = await p.$$eval("#picture text", (all) => all.map((el) => el.textContent)); assert.ok(months.includes("Jan") && months.filter((m) => m === "Jul").length === 1, "the month under the hand steps aside, the others stand");
    await p.mouse.click(box.x + 900, box.y + 60); assert.ok(Math.abs(await sun() - 900) < 3); assert.match(await p.textContent("#who"), /Mar 2024/); await done(p);
  });
  await check(`${engine}: where movement is wanted the words nudge, and the hand stays on the day's edge`, async () => {
    const p = await open("home/tide/", { reducedMotion: "no-preference" });
    for (let k = 0; k < 12; k += 1) { const off = await p.evaluate(() => { const r = document.querySelector(".knob").getBoundingClientRect(), g = document.querySelector("#picture .sun").getBoundingClientRect(); return r.left + r.width / 2 - g.right; }); assert.ok(Math.abs(off) < 1, `${off}`); await p.waitForTimeout(250); }
    assert.ok(!(await p.$$eval("#picture text", (all) => all.map((el) => el.textContent))).includes("Jan")); await done(p);
  });
  await check(`${engine}: by keyboard: from report to report, by the month, to the end, where the truth stands`, async () => {
    const p = await open("home/tide/#2023"); await p.focus(".handle"); await p.keyboard.press("Home"); assert.match(await now(p), /^1 Jul 2023: between/); const first = await now(p);
    await p.keyboard.press("ArrowLeft"); assert.equal(await now(p), first); await p.keyboard.press("ArrowRight"); assert.match(await p.textContent("#more"), /The largest to file that day/); assert.equal(await p.locator("#picture .came").count(), 0);
    await p.keyboard.press("PageUp"); assert.match(await now(p), /Aug 2023|Sep 2023/); await p.keyboard.press("End"); assert.match(await now(p), /28 Jun 2024: the last report is in, \+32%/); assert.equal(await p.locator("#picture .came").count(), 1); assert.match(await p.textContent("#more"), /^The range held it on 361 of the 363 days before\.$/);
    await pick(p, "year", "2022"); assert.match(await p.textContent("#says"), /came in at/); assert.match(await p.textContent("#status"), /fiscal 2022/); await pick(p, "figure", "R"); assert.match(await p.textContent("#kept"), /stand on their own/);
    assert.equal(await p.isChecked('[name="way"][value="apart"]'), true); await pick(p, "way", "hearing"); await p.focus(".handle"); await p.keyboard.press("PageDown"); const heard = await now(p); await pick(p, "way", "apart"); assert.notEqual(await now(p), heard); await done(p);
  });
  await check(`${engine}: a damaged address opens the page as if it had none, and another year in the address is followed`, async () => {
    for (const bad of ["%E3%8", "1999", "2020x", "20200", "%"]) { const p = await open(`home/tide/#${bad}`); assert.equal(await p.textContent("#small"), "fiscal 2025", bad); await done(p); }
    const p = await open("home/tide/#2020"); assert.equal(await p.textContent("#small"), "fiscal 2020"); await p.evaluate(() => { location.hash = "2023"; }); await p.waitForFunction(() => document.getElementById("small").textContent === "fiscal 2023"); await p.goBack(); await p.waitForFunction(() => document.getElementById("small").textContent === "fiscal 2020"); await done(p);
  });
  await check(`${engine}: the year in progress stops today and says what it is`, async () => {
    const p = await open("home/tide/#2026"); await p.focus(".handle"); await p.keyboard.press("End"); assert.match(await now(p), /^24 Dec 2026: between/); assert.match(await p.textContent("#more"), /Exploratory, not locked, no investment advice/); assert.equal(await p.locator("#picture .came").count(), 0);
    const g = await p.locator("#flow").boundingBox(); await p.mouse.click(g.x + g.width - 40, g.y + 50); assert.match(await now(p), /^24 Dec 2026/); await done(p);
  });
  await check(`${engine}: the year runs by itself and can be stopped, with and without movement`, async () => {
    for (const reducedMotion of ["no-preference", "reduce"]) { const p = await open("home/tide/", { reducedMotion }), a = await p.textContent("#who"); await p.click("#play"); assert.equal(await p.textContent("#play"), "Stop"); await p.waitForFunction((x) => document.getElementById("who").textContent !== x, a); await p.click("#play"); const at = await p.textContent("#who"); await p.waitForTimeout(1100); assert.equal(await p.textContent("#who"), at); await done(p); }
  });
  await check(`${engine}: a year that runs waits while nobody looks`, async () => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "no-preference" }), p = await c.newPage();
    await p.addInitScript(() => { const real = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => real(function again(t) { if (window.away) real(again); else f(t); }); }); // a hidden tab gets no frames
    await p.goto(`${site.base}home/tide/#2023`); await p.waitForSelector(".tide[data-ready]"); const day = async () => Number(await p.getAttribute(".handle", "aria-valuenow")), from = await day();
    await p.evaluate(() => { window.away = true; }); await p.click("#play"); await p.waitForTimeout(4000); assert.equal(await day(), from); await p.evaluate(() => { window.away = false; }); await p.waitForFunction((x) => Number(document.querySelector(".handle").getAttribute("aria-valuenow")) > x, from);
    const first = await day(); assert.ok(first - from < 60, `${first - from} days gone at once`); await c.close();
  });
  await check(`${engine}: on a phone the hand is on the first screen, and the picture stays where it is while it is pulled`, async () => {
    for (const file of ["", "ja.html"]) { const p = await open(`home/tide/${file}`, { viewport: { width: 390, height: 844 } }), top = () => p.evaluate(() => document.getElementById("flow").getBoundingClientRect().top + scrollY), knob = await p.locator(".knob").boundingBox(); assert.ok(knob.y + 17 < 844, `${knob.y}`); const was = await top();
      await p.focus(".handle"); for (const key of ["Home", "ArrowRight", "PageUp", "End"]) { await p.keyboard.press(key); assert.ok(Math.abs(await top() - was) < 1, `${key}: ${await top()} and ${was}`); } await done(p); }
  });
  await check(`${engine}: without the file the page says so; without JavaScript the picture and the numbers stand`, async () => {
    const p = await open("home/tide/", { on: lost, wait: null }); await p.waitForFunction(() => /did not load/.test(document.getElementById("says").textContent)); await p.context().close();
    const q = await open("home/tide/", { javaScriptEnabled: false, wait: null }); assert.match(await q.locator("main").innerText(), /31 Dec 2025[\s\S]*Narrow from/); assert.equal(await q.locator("form:visible").count(), 0); assert.ok((await q.locator("#picture").boundingBox()).height > 300); await q.context().close();
  });
  await b.close();
}
for (const s of [site, lost]) s.close();
console.log(`${checks} checks passed, ${failed} failed${axe ? "" : " (without the accessibility rules: axe-core was not found)"}`);
process.exit(failed ? 1 : 0);
