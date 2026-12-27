// The front page and the game in real browsers: `node home/tests/browser.mjs` (not part of `node --test`).
//
//   PLAYWRIGHT=/path/to/node_modules/playwright   a copy that is somewhere else
//   BROWSERS=chromium                             fewer engines (chromium, firefox, webkit)
//   CHROMIUM=/path/to/chrome                      another Chrome
//   AXE=/path/to/axe.min.js                       the accessibility rules; by default Spendscape's copy (cd spendscape && npm ci)
//   SHOTS=dir                                     save the states as pictures
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serve, browsers } from "./serve.mjs";
import { layout, rulesWith } from "./look.mjs";
import { readCases, daily, score, total, signed, ROUNDS } from "../game.js";

const pw = await browsers(), site = await serve(), day = "2026-12-25";
const AXE = process.env.AXE || fileURLToPath(new URL("../../spendscape/node_modules/axe-core/axe.min.js", import.meta.url)), axe = existsSync(AXE);
if (process.env.AXE_REQUIRED && !axe) { console.error("the accessibility rules are missing"); process.exit(1); }
const { rounds, gone } = readCases(JSON.parse(await readFile(new URL("../cases.json", import.meta.url), "utf8"))), set = daily(rounds, day, gone);
if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });
let checks = 0, failed = 0;
const check = async (name, run) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await run(); checks += 1; } catch (e) { failed += 1; console.error(`✗ ${name}\n  ${String(e.message).split("\n").slice(0, 6).join("\n  ")}`); } };

const rules = rulesWith(axe && await readFile(AXE, "utf8"));

for (const engine of (process.env.BROWSERS || "chromium,firefox,webkit").split(",")) {
  const b = await pw[engine].launch(engine === "chromium" && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const byShot = engine === "webkit" && process.env.SHOTS; // taking a picture there adds a style of Playwright's own, which our policy refuses
  const open = async (path, o = {}) => {
    const { keep, ...options } = o;
    const c = keep ?? await b.newContext({ viewport: { width: 1280, height: 800 }, ...options }), p = await c.newPage(), errors = [];
    p.errors = errors; p.asked = [];
    p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/preload/i.test(m.text()) && !(byShot && /Refused to apply a stylesheet/.test(m.text()))) errors.push(m.text()); });
    p.on("request", (r) => p.asked.push(r.url()));
    if (options.javaScriptEnabled !== false) await p.clock.setFixedTime(new Date(`${day}T12:00:00`));
    await p.goto(site.base + path, { waitUntil: "load" });
    if (options.javaScriptEnabled !== false && !o.broken) await p.waitForSelector("[data-playing]");
    if (options.javaScriptEnabled !== false) await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const say = async (p, v) => { await p.fill("#g-exact", String(v)); await p.click(".controls .go"); await p.waitForSelector(".verdict"); };
  const shot = (p, name) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${engine}-${name}.png`, fullPage: true }) : null);

  // every language, colour scheme and width in Chromium; the corners of that table in the other two
  for (const lang of ["en", "ja"]) for (const colorScheme of ["light", "dark"]) for (const width of [320, 390, 768, 1280]) {
    if (engine !== "chromium" && ((lang === "en") !== (colorScheme === "light") || width === 768 || (width === 390 && lang === "en"))) continue;
    const o = { viewport: { width, height: width < 700 ? 780 : 800 }, colorScheme, reducedMotion: "reduce" }, tag = `${engine} ${lang} ${colorScheme} ${width}`, ja = lang === "ja";
    await check(`${tag}: the front page before and after a guess`, async () => {
      const p = await open(ja ? "home/ja.html" : "", o), r = set[0];
      assert.deepEqual(await p.evaluate(layout), []);
      for (const v of [r.half, 100, 118, 160]) { await p.fill("#g-exact", String(v)); if (v < 119) assert.deepEqual(await p.evaluate(layout), [], `at ${v}`); }
      if (width !== 768) assert.deepEqual(await rules(p), []);
      await p.fill("#g-exact", "1000"); assert.ok((await p.textContent(".why-not")).includes("300")); assert.deepEqual(await p.evaluate(layout), []);
      if (width < 700) assert.ok((await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector(".why-not")); return r.getBoundingClientRect().left; })) > width / 2, "said on the open ground, in its ink");
      await say(p, 104); assert.match(await p.textContent(".who"), new RegExp(ja ? r.name.ja : r.name.en));
      assert.deepEqual(await p.evaluate(layout), []);
      if (width !== 768) assert.deepEqual(await rules(p), []);
      await shot(p, `front-${lang}-${colorScheme}-${width}`);
      assert.deepEqual(p.errors, []); assert.ok(p.asked.every((u) => u.startsWith(site.base) || u.startsWith("data:")), p.asked.join(" "));
      await p.context().close();
    });
    await check(`${tag}: ten rounds, every state fits, the result adds up`, async () => {
      const p = await open(ja ? "home/play.ja.html" : "home/play.html", o), said = [];
      for (const [i, r] of set.entries()) {
        if (i === 1) { assert.deepEqual(await p.evaluate(layout), []); if (width === 390) assert.deepEqual(await rules(p), []); }
        const v = i % 3 === 0 ? r.sum : Math.max(r.half, 99.5 + i); said.push(v);
        await say(p, v);
        const s = score(r, v), shown = await p.textContent(".verdict");
        if (s.gain) assert.ok(shown.includes(Math.abs(s.gain).toFixed(1)), `${shown} for ${s.gain}`);
        assert.deepEqual(await p.evaluate(layout), [], r.id);
        assert.ok((await p.textContent(".range-says")).includes(r.low.toFixed(1)));
        await p.click(".after .go");
      }
      const t = total(set, said), text = await p.inputValue(".share textarea");
      assert.ok(text.includes(signed(t.gain)), `${text} for ${t.gain}`); assert.match(text, /https:\/\/hiroyukisen\.com\/Scott-Summers\/home\/play(\.ja)?\.html$/); assert.match(text, /^[○×△]{10}$/m);
      assert.deepEqual(await p.evaluate(layout), []); if (width === 390) assert.deepEqual(await rules(p), []);
      await shot(p, `done-${lang}-${colorScheme}-${width}`);
      assert.deepEqual(p.errors, []); await p.context().close();
    });
  }

  await check(`${engine}: the shape of a year: fits, can be searched, filtered and ordered, and stands without JavaScript`, async () => {
    for (const lang of ["en", "ja"]) for (const width of [320, 390, 1280]) for (const js of [true, false]) {
      if (!js && width === 390) continue;
      const p = await open(`home/shape${lang === "ja" ? ".ja" : ""}.html`, { viewport: { width, height: 800 }, colorScheme: width === 390 ? "dark" : "light", javaScriptEnabled: js, broken: true }), shown = () => p.locator("#shapes > li:visible").count();
      if (!js) { assert.equal(await shown(), 136); assert.equal(await p.locator("#find").isVisible(), false); await p.context().close(); continue; }
      await p.waitForSelector("#find:not([hidden])"); assert.equal(await shown(), 24); assert.deepEqual(await p.evaluate(layout), []); if (width === 390) assert.deepEqual(await rules(p), []);
      await shot(p, `shape-${lang}-${width}`);
      await p.fill("#q", "ＦＡＳＴ"); assert.equal(await shown(), 1); await p.fill("#q", "ファースト"); assert.equal(await shown(), 1); await p.fill("#q", "7974"); assert.equal(await shown(), 1); await p.fill("#q", "zzz"); assert.equal(await shown(), 0); assert.ok((await p.textContent("#count")).length > 10);
      await p.fill("#q", ""); await p.selectOption("#sector", "railways"); const n = await shown(); assert.ok(n > 5 && n < 30, `${n}`); await p.selectOption("#sector", ""); await p.selectOption("#order", "wild");
      const spread = await p.evaluate(() => [...document.querySelectorAll("#shapes > li")].map((x) => +x.dataset.spread)); assert.ok(spread.every((v, i) => !i || v <= spread[i - 1]));
      await p.click("#all"); assert.equal(await shown(), 136); assert.equal(await p.locator("#all").isVisible(), false); assert.deepEqual(await p.evaluate(layout), []); assert.deepEqual(p.errors, []); await p.context().close();
    }
  });
  await check(`${engine}: from the keyboard alone`, async () => {
    const p = await open("home/play.html", { viewport: { width: 1280, height: 800 } });
    for (let i = 0; i < 40 && !(await p.evaluate(() => document.activeElement.matches(".handle"))); i++) await p.keyboard.press("Tab");
    await p.keyboard.press("ArrowUp"); assert.equal(await p.inputValue("#g-exact"), "100.0", "the first press starts from last year");
    for (const k of ["PageUp", "ArrowDown", "Shift+ArrowUp"]) await p.keyboard.press(k);
    assert.equal(await p.inputValue("#g-exact"), "109.1"); assert.equal(await p.getAttribute(".handle", "aria-valuetext"), "109.1, 9.1% above last year");
    await p.keyboard.press("Enter"); await p.waitForSelector(".verdict");
    assert.ok(await p.evaluate(() => document.activeElement.matches(".after .go")), "the next step has the focus"); assert.match(await p.textContent('[role="status"].vh'), /Yakult/);
    await p.keyboard.press("Enter"); assert.ok(await p.evaluate(() => document.activeElement.matches(".handle")));
    assert.equal(await p.getAttribute(".marks li:nth-child(2)", "aria-current"), "step");
    await p.context().close();
  });
  await check(`${engine}: with a finger or a mouse, and only on the handle`, async () => {
    const p = await open("home/play.html", { viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" }), box = async (s) => p.locator(s).boundingBox();
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".handle")).touchAction), "none"); assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".field")).touchAction), "auto", "a swipe beside it scrolls the page");
    let k = await box(".knob"); const x = k.x + k.width / 2, y = k.y + k.height / 2;
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x, y - 60, { steps: 6 }); await p.mouse.up();
    k = await box(".knob"); assert.ok(Math.abs(k.y + k.height / 2 - (y - 60)) < 2, "the end follows the hand");
    const v = +(await p.inputValue("#g-exact")); assert.ok(v > set[0].half + 10, `${v}`);
    const f = await box(".field"); await p.touchscreen.tap(f.x + f.width * 0.7, f.y + 60); assert.notEqual(+(await p.inputValue("#g-exact")), v, "a tap puts it there");
    const w = await p.inputValue("#g-exact"); await p.touchscreen.tap(f.x + f.width * 0.2, f.y + 60); assert.equal(await p.inputValue("#g-exact"), w, "the reported half does not react");
    k = await box(".knob"); await p.mouse.move(k.x + 5, k.y + 5); await p.mouse.down(); await p.mouse.move(k.x + 5, 0, { steps: 9 }); await p.mouse.up(); // to the ceiling
    assert.ok(+(await p.inputValue("#g-exact")) <= 300);
    await p.context().close();
  });
  await check(`${engine}: exact entry, odd entry, and what cannot be`, async () => {
    const p = await open("home/play.html"), lock = p.locator(".controls .go");
    assert.ok(await lock.isDisabled());
    for (const [typed, says] of [["", /^$/], ["abc", /Type a number/], ["12", /less than the 56\.1 already reported/], ["１０４．５", null], ["1000", /up to 300/], ["104,5", null], ["-5", /Type a number/], ["1e2", /Type a number/]]) { await p.fill("#g-exact", typed); assert.equal(await lock.isEnabled(), !says, typed); assert.match(await p.textContent(".why-not"), says ?? /^$/, typed); assert.equal(await p.getAttribute("#g-exact", "aria-invalid") ?? "false", String(!!says && typed !== ""), typed); }
    await p.fill("#g-exact", "104,5"); await p.press("#g-exact", "Enter"); await p.waitForSelector(".verdict"); assert.match(await p.textContent(".misses"), /You: 104\.5/);
    await p.context().close();
  });
  await check(`${engine}: the front page's round counts, a reload goes on, another day starts anew`, async () => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    let p = await open("", { keep: c }); await say(p, 110);
    await Promise.all([p.waitForURL(/play\.html/), p.click(".after .go")]); await p.waitForSelector("[data-asking]");
    assert.match(await p.textContent(".count"), /Round 2 of 10/); await say(p, 101); await p.reload({ waitUntil: "load" }); await p.waitForSelector("[data-asking]"); assert.match(await p.textContent(".count"), /Round 3 of 10/);
    p = await open("", { keep: c }); assert.match(await p.textContent(".who"), /Yakult/); assert.match(await p.textContent(".after .go"), /other 8/);
    await p.clock.setFixedTime(new Date("2026-12-26T12:00:00")); await p.reload({ waitUntil: "load" }); await p.waitForSelector("[data-asking]");
    assert.deepEqual(Object.keys(await p.evaluate(() => ({ ...localStorage }))), ["scott-summers.sum"]);
    await c.close();
  });
  await check(`${engine}: on paper, white words keep the colour behind them, and marks that are only a colour are there`, async () => {
    for (const path of ["", "home/ja.html", "home/play.html", "home/shape.html", "home/machine/", "home/trace/", "home/company/", "home/sky/", "home/tide/"]) {
      const p = await open(path, { broken: true }); await p.waitForTimeout(300); await p.emulateMedia({ media: "print" });
      assert.deepEqual(await p.evaluate(() => {
        const light = (c) => { const [r, g, b, a = 1] = c.match(/[\d.]+/g).map(Number); return a > 0.5 ? (0.3 * r + 0.6 * g + 0.1 * b) / 255 : null; }, lost = [];
        for (const el of document.querySelectorAll("body *")) for (const part of [null, "::before"]) {
          const s = getComputedStyle(el, part), ground = light(s.backgroundColor); if (!el.checkVisibility() || ground === null || ground > 0.55 || (part && s.content === "none") || (s.printColorAdjust ?? s.webkitPrintColorAdjust) === "exact") continue; // a browser leaves out what is only a background
          if (part ? s.content === '""' : light(s.color) > 0.6 || !el.textContent.trim()) lost.push(`${el.tagName}.${el.getAttribute("class")}${part ?? ""}`);
        }
        return [...new Set(lost)];
      }), [], path); await p.context().close();
    }
  });
  await check(`${engine}: a second tab loses nothing, neither today's rounds nor the ones at random`, async () => {
    const c = await b.newContext({ reducedMotion: "reduce" }), front = await open("", { keep: c }), late = await open("home/play.html", { keep: c }), a = await open("home/play.html", { keep: c }), kept = () => a.evaluate(() => JSON.parse(localStorage.getItem("scott-summers.sum")));
    for (let k = 0; k < 4; k++) { await say(a, 100 + k); await a.click(".after .go"); await a.waitForSelector("[data-asking]"); }
    await say(front, 111); assert.match(await front.textContent(".after .go"), /other 6/); let k = await kept(); assert.deepEqual(k.guesses, [100, 101, 102, 103], "the front page does not take three rounds away"); assert.equal(Object.keys(k.met).length, 4);
    await say(late, 112); k = await kept(); assert.equal(k.guesses.length, 4); await a.reload({ waitUntil: "load" }); await a.waitForSelector("[data-asking]"); assert.match(await a.textContent(".count"), /Round 5 of 10/);
    await a.evaluate(() => localStorage.removeItem("scott-summers.sum")); await say(a, 120); assert.equal(Object.keys((await kept()).met).length, 1, "what another tab forgot stays forgotten"); await c.close();
  });
  await check(`${engine}: a page left open overnight does not offer yesterday's ten as today's`, async () => {
    for (const path of ["", "home/play.html"]) {
      const p = await open(path, { reducedMotion: "reduce" }), next = daily(rounds, "2026-12-26", gone), wake = async (iso) => { await p.clock.setFixedTime(new Date(`${iso}T08:00:00`)); await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); }, sees = () => p.evaluate(() => document.querySelector("svg[role=img]").getAttribute("aria-label")), half = (r) => `This year: ${r.half.toFixed(1)}`;
      assert.ok((await sees()).includes(half(set[0]))); await wake("2026-12-26"); assert.ok((await sees()).includes(half(next[0])), "not begun: the new day's");
      if (path) { assert.match(await p.textContent(".which"), /no\. 2/); await say(p, 120); await p.click(".after .go"); await wake("2026-12-27"); assert.ok((await sees()).includes(half(next[1])), "begun: it can be finished"); for (let k = 1; k < 10; k++) { await say(p, 120); await p.click(".after .go"); } await p.waitForSelector("[data-done]"); }
      else { await say(p, 120); }
      await wake("2026-12-28"); await p.waitForSelector("[data-asking]"); assert.ok((await sees()).includes(half(daily(rounds, "2026-12-28", gone)[0]))); assert.deepEqual(p.errors, []); await p.context().close();
    }
  });
  await check(`${engine}: free play, forgetting, the filings, copying`, async () => {
    const p = await open("home/play.html", { reducedMotion: "reduce" });
    await say(p, 100); await p.click(".source .plain"); await p.waitForFunction(() => /S100/.test(document.querySelector(".source p").textContent));
    await p.click(".after .go");
    for (let i = 1; i < ROUNDS; i++) { await say(p, 100); await p.click(".after .go"); }
    await p.click(".share .plain"); await p.waitForFunction(() => document.querySelector(".share [role=status]").textContent);
    await p.click(".after .go"); await p.waitForSelector("[data-asking]"); assert.match(await p.textContent(".which"), /random/);
    for (let i = 0; i < ROUNDS; i++) { await p.waitForSelector("#g-exact"); await say(p, 150); await p.click(".after .go"); }
    assert.match(await p.textContent(".luck"), /met (1\d|20) company-years/);
    await p.click(".after .plain"); assert.match(await p.textContent(".luck"), /Forgotten/); assert.equal(await p.evaluate(() => localStorage.length), 0);
    await p.click(".after .second"); await p.waitForSelector("[data-asking]"); assert.match(await p.textContent(".count"), /Round 1 of 10/);
    assert.deepEqual(p.errors, []); await p.context().close();
  });
  await check(`${engine}: without JavaScript everything but the game is there`, async () => {
    for (const path of ["", "home/ja.html"]) for (const width of [320, 1280]) {
      const p = await open(path, { javaScriptEnabled: false, viewport: { width, height: 800 } });
      assert.ok(await p.locator(".field svg").isVisible()); assert.ok(await p.locator(".clue .who").isVisible()); assert.ok(await p.locator(".doors a").first().isVisible()); await p.context().close();
    }
    const p = await open("home/play.html", { javaScriptEnabled: false }); assert.ok(await p.locator("noscript p").isVisible()); await p.context().close();
  });
  await check(`${engine}: without its case file the front page keeps the still picture, and the game says so`, async () => {
    for (const body of [404, "{", '{"schema":"scott-summers/cases@1","cases":[]}']) {
      site.rules["home/cases.json"] = body;
      const p = await open("", { broken: true }); await p.waitForSelector("[data-still]"); assert.ok(await p.locator(".field svg").isVisible()); assert.ok(await p.locator(".clue .who").isVisible()); await p.context().close();
      const q = await open("home/play.html", { broken: true }); await q.waitForSelector("[role=alert]"); assert.match(await q.textContent(".foot"), /Try again/); await q.context().close();
    }
    delete site.rules["home/cases.json"];
  });
  await check(`${engine}: a font a quarter wider than ours`, async () => {
    for (const path of ["", "home/play.html"]) for (const width of [320, 1280]) {
      const p = await open(path, { viewport: { width, height: 800 }, reducedMotion: "reduce" });
      const wide = async () => p.evaluate(() => { for (const s of document.styleSheets) for (const r of s.cssRules) if (r.selectorText === ":root") r.style.setProperty("--font", "Verdana, 'DejaVu Sans', sans-serif"); dispatchEvent(new Event("resize")); });
      await wide(); assert.deepEqual(await p.evaluate(layout), [], `${path} ${width}`); await say(p, 104); assert.deepEqual(await p.evaluate(layout), [], `${path} ${width} after`); await shot(p, `wide-${path ? "play" : "front"}-${width}`); await p.context().close();
    }
  });
  await check(`${engine}: a missing address, at any depth`, async () => {
    for (const path of ["nothing", "a/b/c.html"]) {
      const p = await open(path, { broken: true, viewport: { width: 390, height: 700 } }); assert.match(await p.textContent("h1"), /not on file/); assert.deepEqual(await p.evaluate(layout), []);
      assert.ok(await p.evaluate(() => getComputedStyle(document.querySelector("h1")).fontFamily.startsWith("Archivo")), "its stylesheet arrived"); assert.deepEqual(await rules(p), []);
      await Promise.all([p.waitForURL(site.base), p.click("nav a")]); await p.waitForSelector("[data-playing]"); await p.context().close();
    }
  });
  await b.close();
}
site.close();
console.log(`${checks} checks passed, ${failed} failed${axe ? "" : "; the accessibility rules were NOT run (no axe-core)"}`);
process.exit(failed ? 1 : 0);
