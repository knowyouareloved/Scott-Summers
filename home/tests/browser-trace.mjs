// "Follow one number" in real browsers: `node home/tests/browser-trace.mjs` (not part of `node --test`).
// PLAYWRIGHT, BROWSERS, CHROMIUM, AXE, AXE_REQUIRED and SHOTS as in browser.mjs, ONLY as in browser-machine.mjs.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve, browsers } from "./serve.mjs";
import { layout, rulesWith } from "./look.mjs";
import { WORDS } from "../trace/words.js";

const pw = await browsers(), site = await serve(), AXE = process.env.AXE || fileURLToPath(new URL("../../spendscape/node_modules/axe-core/axe.min.js", import.meta.url)), axe = existsSync(AXE), rules = rulesWith(axe && readFileSync(AXE, "utf8"));
if (process.env.AXE_REQUIRED && !axe) { console.error("the accessibility rules are missing"); process.exit(1); }
if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });
let done = 0, failed = 0;
const check = async (name, run) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await run(); done += 1; } catch (e) { failed += 1; console.error(`✗ ${name}\n  ${String(e.message).split("\n").slice(0, 7).join("\n  ")}`); } };
const LOCKED = "#9433/2027-03-31/H1/sales", WALKS = { kddi: "", sony: "#6758/2022-03-31/FY/sales", lawson: "#2651/2017-02-28/FY/sales", nitori: "#9843/2023-03-31/Q1/sales" };

for (const engine of (process.env.BROWSERS || "chromium,firefox,webkit").split(",")) {
  const b = await pw[engine].launch(engine === "chromium" && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}), byShot = engine === "webkit" && process.env.SHOTS;
  const open = async (path, { js = true, ready = true, ...o } = {}) => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 }, javaScriptEnabled: js, reducedMotion: "reduce", ...o }), p = await c.newPage(); p.errors = []; p.asked = [];
    p.on("pageerror", (e) => p.errors.push(e.message)); p.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/preload/i.test(m.text()) && !(byShot && /Refused to apply a stylesheet/.test(m.text()))) p.errors.push(m.text()); }); p.on("request", (r) => p.asked.push(r.url()));
    await p.goto(site.base + path, { waitUntil: "load" }); if (js && ready) { await p.waitForSelector("[data-ready]"); await p.evaluate(() => document.fonts.ready); }
    return p;
  };
  const big = (p) => p.textContent('[data-h="big"]'), at = (p) => p.evaluate(() => [...document.querySelectorAll("#stops a")].findIndex((a) => a.getAttribute("aria-current") === "step")), shot = (p, name) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${engine}-trace-${name}.png`, fullPage: true }) : null);
  const until = (p, text) => p.waitForFunction((t) => document.querySelector('[data-h="big"]').textContent === t, text);

  for (const lang of ["en", "ja"]) for (const colorScheme of ["light", "dark"]) for (const width of [320, 390, 768, 1280]) {
    if (engine !== "chromium" && ((lang === "en") !== (colorScheme === "light") || width === 768 || (width === 390 && lang === "en"))) continue;
    await check(`${engine} ${lang} ${colorScheme} ${width}: the four walks and a locked figure fit, and keep the accessibility rules`, async () => {
      for (const [name, hash] of Object.entries({ ...WALKS, locked: LOCKED })) {
        const p = await open(`home/trace/${lang === "ja" ? "ja.html" : ""}${hash}`, { viewport: { width, height: width < 700 ? 780 : 800 }, colorScheme }); assert.deepEqual(await p.evaluate(layout), [], name);
        if (width !== 768 && (name === "kddi" || name === "nitori")) assert.deepEqual(await rules(p), [], name);
        assert.equal(await p.locator(".station").count(), 8); if (name === "kddi" || width === 390) await shot(p, `${name}-${lang}-${colorScheme}-${width}`);
        assert.deepEqual(p.errors, []); assert.ok(p.asked.every((u) => u.startsWith(site.base) || u.startsWith("data:")), p.asked.join(" ")); assert.ok(p.asked.filter((u) => /data\/\w+\.json/.test(u)).length === 1, "one company's file and no other"); await p.context().close();
      }
    });
  }
  await check(`${engine}: with JavaScript the first walk is what the HTML already said`, async () => {
    for (const path of ["home/trace/", "home/trace/ja.html"]) {
      const says = (p) => p.evaluate(() => [...document.querySelectorAll("#stations .station, #stations .tale, #forms, .whose")].map((x) => { const y = x.cloneNode(true); y.querySelectorAll(".day, .try").forEach((z) => z.remove()); return y.textContent.replace(/\s+/g, " ").trim(); }));
      const q = await open(path, { js: false }), without = await says(q); assert.ok(await q.locator(".station").nth(7).isVisible()); assert.equal(await q.locator("#pick").isVisible(), false); assert.ok(await q.locator(".hand").first().isVisible(), "the number stands at each station"); assert.deepEqual(await q.evaluate(layout), []); await q.context().close();
      const p = await open(path); assert.deepEqual(await says(p), without); await p.context().close();
    }
  });
  await check(`${engine}: the number in the yellow follows the station that is read`, async () => {
    for (const width of [390, 1280]) {
      const p = await open("home/trace/", { viewport: { width, height: 800 } }), seen = [await big(p)];
      for (let i = 1; i < 8; i++) { await p.click("#next"); await p.waitForFunction((k) => document.querySelectorAll("#stops a")[k].getAttribute("aria-current") === "step", i); seen.push(await big(p)); assert.equal(await p.evaluate(() => document.activeElement.id), "next", "the button keeps the focus"); assert.ok((await p.textContent("#going")).includes(seen[i])); assert.ok(await p.evaluate((k) => { const h = document.querySelectorAll(".station")[k].querySelector("h2").getBoundingClientRect(), s = document.getElementById("held").getBoundingClientRect(); return h.top >= 0 && (s.width < innerWidth * 0.7 || h.top >= s.bottom - 1) && h.top < innerHeight * 0.6; }, i), `the heading of ${i} is in view at ${width}`); }
      assert.deepEqual(seen, ["S100X3XH", "577156000000", "577,156,000,000", "¥555.0bn", "¥555.0bn", "555004000000", "− ¥555.0bn", "¥1,103.4bn"]);
      assert.equal(await p.textContent("#next"), WORDS.en.restart); await p.click("#next"); await until(p, "S100X3XH"); assert.equal(await at(p), 0); await p.context().close();
    }
  });
  await check(`${engine}: the day can be moved, and the figure is the one known that day`, async () => {
    const p = await open("home/trace/", { viewport: { width: 390, height: 800 } }), set = (iso) => p.evaluate((d) => { const s = document.getElementById("day"); s.value = Date.parse(d) / 864e5; s.dispatchEvent(new Event("input", { bubbles: true })); }, iso), known = () => p.textContent(".known");
    await p.evaluate(() => document.getElementById("s-said").scrollIntoView()); await until(p, "¥555.0bn");
    await set("2026-03-30"); assert.match(await known(), /30 Mar 2026 the answer is 577,156/); await until(p, "¥577.2bn"); assert.equal(await p.locator(".said .waits").count(), 2); assert.equal(await p.getAttribute(".said .now", "data-doc"), "S100X3XH");
    await set("2026-03-31"); assert.match(await known(), /555,004/); assert.equal(await p.getAttribute(".said .now", "data-doc"), "S100XVWI"); await set("2025-11-13"); assert.match(await known(), /nobody could know/); await until(p, "?"); assert.deepEqual(await p.evaluate(layout), []);
    await p.focus("#day"); await p.keyboard.press("ArrowRight"); assert.match(await known(), /14 Nov 2025 the answer is 577,156/); assert.match(await p.getAttribute("#day", "aria-valuetext"), /14 Nov 2025: ¥577\.2bn/); await p.context().close();
  });
  await check(`${engine}: another company, year, period or figure; the address says which; back goes back`, async () => {
    const p = await open("home/trace/"); await p.selectOption("#p-code", "9508"); await p.waitForFunction(() => /Kyushu/.test(document.querySelector('[data-h="who"]').textContent)); assert.match(p.url(), /#9508\/2026-03-31\/H1\/profit$/);
    await p.selectOption("#p-fye", "2027-03-31"); await until(p, "S100ZF8X"); assert.match(await p.textContent("#s-filing"), /no securities code/); assert.match(await p.textContent("#going"), /Kyushu/);
    await p.selectOption("#p-period", "FY"); await p.waitForFunction(() => document.querySelectorAll(".station").length === 1); assert.match(await p.textContent(".station"), /not over/); assert.equal(await p.locator("#next").isVisible(), false); assert.deepEqual(await p.evaluate(layout), []);
    await p.goBack(); await until(p, "S100ZF8X"); assert.equal(await p.inputValue("#p-period"), "H1"); await p.goBack(); await p.goBack(); await p.waitForFunction(() => /KDDI/.test(document.querySelector('[data-h="who"]').textContent));
    await p.click('[data-walk="lawson"]'); await until(p, "S100ABZC"); assert.equal(await p.getAttribute('[data-walk="lawson"]', "aria-current"), "true"); assert.equal(await p.getAttribute('[data-walk="kddi"]', "aria-current"), null); assert.match(await p.textContent(".lines .taken"), /GrossOperatingRevenue/); assert.ok(await p.evaluate(() => document.activeElement.id === "way"), "the way has the focus, its stations come next");
    await p.click('.faults a[href^="#4507"]'); await p.waitForFunction(() => /Shionogi/.test(document.querySelector('[data-h="who"]').textContent)); assert.deepEqual(p.errors, []); await p.context().close();
  });
  await check(`${engine}: from the keyboard alone`, async () => {
    const p = await open("home/trace/"), tab = async (sel) => { for (let i = 0; i < 60; i++) { if (await p.evaluate((s) => document.activeElement.matches(s), sel)) return; await p.keyboard.press(engine === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab"); } throw new Error(`${sel} is not reached`); };
    await tab('[data-walk="sony"]'); await p.keyboard.press("Enter"); await until(p, "S100OJ0K"); await tab("#stops li:nth-child(2) a"); await p.keyboard.press("Enter"); await until(p, "9921513000000"); assert.ok(await p.evaluate(() => document.activeElement.id === "s-lines"));
    const q = await open("home/trace/"); await q.focus("#next"); for (const x of ["577156000000", "577,156,000,000", "¥555.0bn"]) { await q.keyboard.press("Enter"); await until(q, x); } await q.context().close(); await p.context().close();
  });
  await check(`${engine}: the kept file and the lock are checked in the browser, and a changed file is found out`, async () => {
    const p = await open("home/trace/"); await p.click('[data-check="kept"] button'); await p.waitForFunction(() => /The same\. [\d.]+ KB/.test(document.querySelector('[data-check="kept"]').textContent)); await p.click('[data-check="lock"] button'); await p.waitForFunction(() => /same as in lock\.json/.test(document.querySelector('[data-check="lock"]').textContent)); assert.match(await p.textContent('[data-check="lock"]'), /643c2e303fa01f23/);
    const file = "tokyo-comps/arena/record/2026/forecasts.csv"; site.rules[file] = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replace("0.181724", "0.181725"); const q = await open("home/trace/"); await q.click('[data-check="lock"] button'); await q.waitForFunction(() => /Not the same/.test(document.querySelector('[data-check="lock"]').textContent)); site.rules[file] = 404;
    const r = await open("home/trace/"); await r.click('[data-check="lock"] button'); await r.waitForFunction(() => /could not be checked/.test(document.querySelector('[data-check="lock"]').textContent)); assert.ok(await r.locator('[data-check="lock"] button').isEnabled()); delete site.rules[file];
    for (const x of [p, q, r]) await x.context().close();
  });
  await check(`${engine}: a file that does not come leaves the last figure, says so and can be asked for again`, async () => {
    const p = await open("home/trace/"); site.rules["home/trace/data/7203.json"] = 404; await p.selectOption("#p-code", "7203"); await p.waitForSelector("#lost"); assert.match(await p.textContent('[data-h="who"]'), /KDDI/); assert.deepEqual(await p.evaluate(layout), []); delete site.rules["home/trace/data/7203.json"]; await p.click("#lost button"); await p.waitForFunction(() => /Toyota/.test(document.querySelector('[data-h="who"]').textContent)); assert.equal(await p.locator("#lost").count(), 0); await p.context().close();
  });
  await check(`${engine}: an address that names nothing we have is said, on arrival and later`, async () => {
    const says = (p) => p.waitForFunction(() => { const b = document.querySelector("#lost"), r = b?.getBoundingClientRect(); return b && r.top >= -1 && r.bottom <= innerHeight + 1; }).then(() => p.textContent("#lost"));
    for (const path of ["home/trace/", "home/trace/ja.html"]) for (const hash of ["#9999/2027-03-31/H1/sales", "#7203/2027-03-31/H2/sales", "#7203/2027-02-30/H1/sales", "#7203", "#nonsense"]) {
      const p = await open(path + hash), text = await says(p); assert.ok(text.includes(hash.slice(1)), text); assert.doesNotMatch(text, /did not load|Try again|もう一度/); assert.match(await p.textContent('[data-h="who"]'), /KDDI/);
      assert.equal(await p.locator("#day").count(), 1, "what is shown instead works"); assert.equal(await p.locator('[data-check="kept"] button').count(), 1); assert.deepEqual(await p.evaluate(layout), []); await p.context().close();
    }
    const p = await open("home/trace/#7203/2027-03-31/H1/sales"); await p.evaluate(() => { scrollTo(0, 3000); location.hash = "#9999/2027-03-31/H1/sales"; }); assert.match(await says(p), /9999/); assert.match(await p.textContent('[data-h="who"]'), /Toyota/); await p.evaluate(() => { location.hash = "#7974/2027-03-31/H1/sales"; }); await p.waitForFunction(() => /Nintendo/.test(document.querySelector('[data-h="who"]').textContent) && !document.querySelector("#lost"));
    const q = await open("home/trace/#health"); assert.equal(await q.locator("#lost").count(), 0, "a place on this page is no wrong address"); await q.context().close();
    site.rules["home/trace/data/7203.json"] = 404; const r = await open("home/trace/#7203/2027-03-31/H1/sales"); assert.match(await says(r), /did not load/); assert.equal(await r.locator("#day").count(), 1); delete site.rules["home/trace/data/7203.json"]; await r.click("#lost button"); await r.waitForFunction(() => /Toyota/.test(document.querySelector('[data-h="who"]').textContent)); await r.context().close(); await p.context().close();
  });
  await check(`${engine}: a font a quarter wider than ours`, async () => {
    for (const path of ["home/trace/", `home/trace/ja.html${WALKS.lawson}`]) for (const width of [320, 768, 1280]) {
      const p = await open(path, { viewport: { width, height: 800 } }); await p.evaluate(() => { for (const s of document.styleSheets) for (const r of s.cssRules) if (r.selectorText === ":root") r.style.setProperty("--font", "Verdana, 'DejaVu Sans', sans-serif"); });
      const n = await p.locator(".station").count(); for (let i = 0; i < n; i++) { assert.deepEqual(await p.evaluate(layout), [], `${path} ${width} ${i}`); await p.click("#next"); await p.waitForTimeout(40); } await shot(p, `wide-${path.includes("ja") ? "ja" : "en"}-${width}`); await p.context().close();
    }
  });
  await b.close();
}
site.close();
console.log(`${done} checks passed, ${failed} failed${axe ? "" : "; the accessibility rules were NOT run (no axe-core)"}`);
process.exit(failed ? 1 : 0);
