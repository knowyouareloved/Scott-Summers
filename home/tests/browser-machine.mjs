// "Inside the forecaster" in real browsers: `node home/tests/browser-machine.mjs`. PLAYWRIGHT, BROWSERS, CHROMIUM, AXE and
// SHOTS as in browser.mjs. ONLY="part of a name" runs those checks alone.
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serve, browsers } from "./serve.mjs";

const pw = await browsers(), site = await serve(), page = { en: "home/machine/", ja: "home/machine/ja.html" };
const AXE = process.env.AXE || fileURLToPath(new URL("../../spendscape/node_modules/axe-core/axe.min.js", import.meta.url)), axe = existsSync(AXE);
if (process.env.AXE_REQUIRED && !axe) { console.error("the accessibility rules are missing"); process.exit(1); }
if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });
let checks = 0, failed = 0;
const check = async (name, run) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await run(); checks += 1; } catch (e) { failed += 1; console.error(`✗ ${name}\n  ${String(e.stack).split("\n").slice(0, 9).join("\n  ")}`); } };

/** Nothing wider than the page, nothing cut off, no words over other words, no small targets. */
const layout = () => {
  const bad = [], W = document.documentElement.clientWidth, seen = (el) => el.checkVisibility?.({ visibilityProperty: true }) !== false && el.getClientRects().length > 0;
  if (document.documentElement.scrollWidth > W) bad.push(`page is ${document.documentElement.scrollWidth} wide in ${W}`);
  for (const el of document.querySelectorAll("a, button, input, select, h3, p:not(.formula), h1 span, h2, dt, dd, li, label, legend, svg text")) {
    if (!seen(el) || el.closest(".vh, .skip, .formula")) continue;
    const r = el.getBoundingClientRect();
    if (r.width && (r.left < -0.5 || r.right > W + 0.5)) bad.push(`off the page: ${el.tagName} ${el.textContent.slice(0, 30)} ${r.left.toFixed(0)} to ${r.right.toFixed(0)}`);
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth && !["INPUT", "SELECT"].includes(el.tagName) && getComputedStyle(el).display !== "inline") bad.push(`runs over its box: ${el.tagName} ${el.textContent.slice(0, 30)}`);
  }
  for (const el of document.querySelectorAll("button, select, summary, .pull-dot, label")) if (seen(el) && el.getBoundingClientRect().height < 24) bad.push(`too small to hit: ${el.textContent.slice(0, 20)}`);
  for (const group of ["#fan :is(p, dt, dd, label, svg text)", "#ground :is(button)", "#rows svg text", ".chart > p"]) {
    const boxes = [...document.querySelectorAll(group)].filter((el) => seen(el) && !el.closest(".vh") && ![...el.children].some((c) => c.matches("p, label, dt"))).map((el) => { const range = document.createRange(); range.selectNodeContents(el); const r = range.getBoundingClientRect(); return { el, l: r.left + 1, r: r.right - 1, t: r.top + r.height * 0.2, b: r.bottom - r.height * 0.2 }; }).filter((b) => b.r > b.l);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], b = boxes[j]; if (!a.el.contains(b.el) && !b.el.contains(a.el) && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) bad.push(`"${a.el.textContent.slice(0, 25)}" lies over "${b.el.textContent.slice(0, 25)}"`); }
  }
  return bad;
};
const rules = async (p) => { if (!axe) return []; await p.evaluate(await readFile(AXE, "utf8")); return p.evaluate(async () => (await globalThis.axe.run(document, { resultTypes: ["violations"] })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? ""}`).join(", ")}`)); };
const frame = (p) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

for (const engine of (process.env.BROWSERS || "chromium,firefox,webkit").split(",")) {
  const b = await pw[engine].launch(engine === "chromium" && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}), byShot = engine === "webkit" && process.env.SHOTS;
  const open = async (path, { broken, ...o } = {}) => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 }, ...o }), p = await c.newPage(); p.errors = []; p.asked = [];
    p.on("pageerror", (e) => p.errors.push(e.message)); p.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/preload/i.test(m.text()) && !(byShot && /Refused to apply a stylesheet/.test(m.text()))) p.errors.push(m.text()); }); p.on("request", (r) => p.asked.push(r.url()));
    await p.goto(site.base + path, { waitUntil: "load" });
    if (o.javaScriptEnabled !== false) { await p.evaluate(() => document.fonts.ready); if (!broken) { await p.waitForSelector(".slide:not([hidden])"); await p.waitForSelector(".walk .js:not([hidden])"); await p.waitForSelector(".pull-dot"); await frame(p); } }
    return p;
  };
  const shot = (p, name) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/machine-${engine}-${name}.png`, fullPage: true }) : null);
  const range = (p) => p.textContent("#a-range"), slide = (p, v) => p.evaluate((x) => { const s = document.getElementById("what-if"); s.value = x; s.dispatchEvent(new Event("input", { bubbles: true })); }, v);

  for (const lang of ["en", "ja"]) for (const colorScheme of ["light", "dark"]) for (const width of [320, 390, 768, 1280]) {
    if (engine !== "chromium" && ((lang === "en") !== (colorScheme === "light") || width === 768 || (width === 390 && lang === "en"))) continue;
    await check(`${engine} ${lang} ${colorScheme} ${width}: every state fits and passes the accessibility rules`, async () => {
      const p = await open(page[lang], { viewport: { width, height: width < 700 ? 780 : 800 }, colorScheme, reducedMotion: "reduce" }), fits = async (what) => { await frame(p); assert.deepEqual(await p.evaluate(layout), [], what); };
      await fits("at first"); if (width !== 768) assert.deepEqual(await rules(p), []);
      for (const code of ["7974", "3391", "9433", "4568"]) { const wait = p.waitForResponse(new RegExp(`company/${code}`)); await p.selectOption("#company", code); await wait; await p.waitForFunction((c) => document.querySelector("#company").value === c, code); await fits(code); }
      await slide(p, -30); await fits("what if"); await slide(p, -50); await fits("far out"); await p.check("#forget"); await p.waitForFunction(() => document.querySelector("#sector") && !/2026/.test(document.querySelector("#said").textContent)); await fits("forgotten");
      await p.check('[value="own"]'); await p.waitForSelector("#own-last", { state: "visible" }); await fits("own"); await p.fill("#own-half", "x"); await fits("own, wrong"); await p.fill("#own-half", "1234567"); await p.fill("#own-last", "2,345,678"); await p.fill("#own-last-half", "1200000"); await fits("own, large");
      await p.click("#push"); await fits("pushed"); await p.click("#run"); await fits("200 pushes"); await p.check('[name="reads"][value="2"]'); await p.click("#run"); await fits("all years");
      await p.click("#odd"); await fits("odd year"); for (let k = 0; k < 10; k += 1) await p.click("#fewer"); await fits("no years"); await p.click("#back"); await p.click("#fewer");
      for (const s of await p.locator("summary").all()) await s.click(); await fits("folds open"); if (width !== 768) assert.deepEqual(await rules(p), []);
      await shot(p, `${lang}-${colorScheme}-${width}`);
      assert.deepEqual(p.errors, []); assert.ok(p.asked.every((u) => u.startsWith(site.base) || u.startsWith("data:")), p.asked.join(" ")); await p.context().close();
    });
  }

  await check(`${engine}: the locked figures are printed as locked, a change is called one, and the report comes back`, async () => {
    const p = await open(page.en); assert.equal(await range(p), "¥53.3tn to ¥57.3tn"); assert.match(await p.textContent("#said"), /These are the locked figures.*25 Dec 2026/); assert.ok(!(await p.isVisible("#reset")));
    await slide(p, 0); await p.waitForFunction(() => /no longer the locked/.test(document.querySelector("#said").textContent)); assert.notEqual(await range(p), "¥53.3tn to ¥57.3tn"); assert.match(await p.getAttribute("#what-if", "aria-valuetext"), /¥24\.6tn, \+0\.0% on last year's/);
    await slide(p, 75); await p.waitForFunction(() => /Careful: outside what it knows.*−41\.7% to \+66\.0%/.test(document.querySelector("#how-range").textContent));
    await p.click("#reset"); assert.equal(await range(p), "¥53.3tn to ¥57.3tn"); assert.ok(await p.evaluate(() => document.activeElement.id === "what-if"));
    await p.check("#forget"); await p.waitForFunction(() => /never met Toyota Motor: the range is 1\.\d times as wide/.test(document.querySelector("#said").textContent)); await p.uncheck("#forget"); await p.waitForFunction(() => /These are the locked/.test(document.querySelector("#said").textContent));
    await p.selectOption("#company", "7974"); await p.waitForFunction(() => document.querySelector("#who").textContent === "Nintendo"); assert.match(await p.textContent("#said"), /These are the locked/); assert.equal(await p.textContent("#how-range"), "sixteen of the twenty years"); assert.match(await p.getAttribute("#origin", "href"), /^\.\.\/trace\/#7974\/2027-03-31\/H1\/sales$/); await p.check("#forget"); await p.waitForFunction(() => /narrower.*hard to predict/.test(document.querySelector("#said").textContent));
    assert.deepEqual(p.errors, []); await p.context().close();
  });
  await check(`${engine}: my own numbers: read as people write them, wrong ones named, the unit does not matter`, async () => {
    const p = await open(page.en); await p.check('[value="own"]'); await p.waitForSelector("#own-last", { state: "visible" }); await p.selectOption("#sector", "restaurants");
    const put = async (...v) => { for (const [i, k] of ["last", "last-half", "half"].entries()) await p.fill(`#own-${k}`, v[i]); await frame(p); };
    await put("100", "48", "52.8"); assert.equal(await range(p), "104.3 to 113.4"); assert.equal(await p.textContent("#a-sum"), "104.8"); assert.equal(await p.textContent("#a-own"), "110.0"); assert.match(await p.textContent("#said"), /stranger in the sector/);
    await put("１００", "48,0", "52,8"); assert.equal(await range(p), "104.3 to 113.4"); await put("¥100,000", "48,000", "52,800"); assert.match(await range(p), /^104,\d{3} to 113,\d{3}$/);
    for (const [v, says, wrong] of [[["100", "100", "50"], /less than the whole year/, "own-last-half"], [["100", "48", ""], /above zero/, "own-half"], [["100", "-4", "5"], /above zero/, "own-last-half"], [["0", "1", "5"], /above zero/, "own-last"]]) { await put(...v); assert.match(await p.textContent("#hint"), says); assert.equal(await p.getAttribute(`#${wrong}`, "aria-invalid"), "true"); }
    await p.check('[value="locked"]'); await p.waitForFunction(() => /These are the locked/.test(document.querySelector("#said").textContent)); assert.equal(await range(p), "¥53.3tn to ¥57.3tn"); await p.context().close();
  });
  await check(`${engine}: my own numbers: a decimal comma, a bare point, and figures no company has`, async () => {
    const p = await open(page.en); await p.check('[value="own"]'); await p.waitForSelector("#own-last", { state: "visible" }); await p.selectOption("#sector", "restaurants");
    const put = async (...v) => { for (const [i, k] of ["last", "last-half", "half"].entries()) await p.fill(`#own-${k}`, v[i]); await frame(p); }, bad = () => p.evaluate(() => document.querySelector("#fan").hasAttribute("data-bad"));
    await put("100", "48", "52.8"); const usual = await range(p), tenth = usual.replace(/[\d.]+/g, (v) => (v / 100).toPrecision(3));
    await put("1", "0,480", "0,528"); assert.equal(await range(p), tenth, "0,480 is not 480"); await put("1", ".480", ".528"); assert.equal(await range(p), tenth);
    await put("9".repeat(320), "48", "52"); assert.ok(await bad()); assert.match(await p.textContent("#hint"), /15 digits/); assert.doesNotMatch(await p.textContent("#fan"), /NaN|∞/); assert.equal(await p.getAttribute("#own-last", "aria-invalid"), "true"); assert.equal(await p.getAttribute("#own-half", "aria-invalid"), null);
    await put("100", "2", "2.1"); assert.ok(!(await bad())); assert.match(await p.textContent("#how-range"), /Careful: outside what it knows.*first half brought 3\d% to [56]\d% of the year/); await put("100", "48", "52.8"); assert.equal(await p.textContent("#how-range"), "sixteen of the twenty years"); assert.equal(await range(p), usual); await p.context().close();
  });
  await check(`${engine}: a slow or missing file never leaves the choice and the picture apart`, async () => {
    const p = await open(page.en); let send; const asked = new Promise((r) => { p.route("**/sectors.json", async (route) => { r(); await new Promise((go) => { send = go; }); await route.continue(); }); });
    await p.click('[value="own"]'); await asked; await p.click('[value="locked"]'); const here = p.waitForResponse(/sectors\.json/); send(); await (await here).finished(); await frame(p); await frame(p);
    assert.ok(await p.isChecked('[value="locked"]')); assert.equal(await p.textContent("#who"), "Toyota Motor"); assert.equal(await p.isVisible("#own-last"), false);
    site.rules["home/machine/company/7974.json"] = 404; await p.selectOption("#company", "7974"); await p.waitForFunction(() => /did not load/.test(document.querySelector("#said").textContent)); delete site.rules["home/machine/company/7974.json"];
    assert.equal(await p.inputValue("#company"), "7203", "the list names the company that is shown"); await p.selectOption("#company", "7974"); await p.waitForFunction(() => document.querySelector("#who").textContent === "Nintendo"); await p.context().close();
  });
  await check(`${engine}: the right mouse button does not carry a year away`, async () => {
    const p = await open(page.en, { reducedMotion: "reduce" }), dot = p.locator(".pull-dot").nth(7); await dot.scrollIntoViewIfNeeded(); const at = await dot.boundingBox(), y = at.y + at.height / 2;
    await p.mouse.move(at.x + 22, y); await p.mouse.down({ button: "right" }); await p.mouse.move(at.x + 90, y, { steps: 4 }); await frame(p); assert.ok(Math.abs((await dot.boundingBox()).x - at.x) < 1); await p.mouse.up({ button: "right" }); await p.context().close();
  });
  await check(`${engine}: the ball: one push, a run that can be stopped and stops by itself, another corner, and none while out of sight`, async () => {
    const p = await open(page.en), said = () => p.textContent("#walk-said"), stops = async () => +((await said()).match(/([\d,]+) stops? so far/)?.[1].replace(",", "") ?? 0);
    assert.match(await said(), /starts at “Plain sum”/); await p.click("#push"); await p.waitForFunction(() => /rolled past \d+ points?/.test(document.querySelector("#walk-said").textContent)); await p.waitForFunction(() => document.querySelectorAll(".passed").length > 0);
    await p.click("#run"); assert.equal(await p.textContent("#run"), "Stop"); await p.waitForFunction(() => /[4-9]\d stops so far/.test(document.querySelector("#walk-said").textContent)); await p.click("#run"); const n = await stops(); await p.waitForTimeout(200); assert.equal(await stops(), n); assert.equal(await p.textContent("#run"), "Let it run");
    await p.click("#run"); await p.evaluate(() => scrollTo(0, 0)); await p.waitForFunction(() => document.querySelector("#run").textContent === "Let it run"); // out of sight
    await p.click("#run"); await p.waitForFunction(() => /1,00\d stops/.test(document.querySelector("#walk-said").textContent) && document.querySelector("#run").textContent === "Let it run", null, { timeout: 60000 });
    const [, a, z] = (await said()).match(/weight of (\d+)% to (\d+)%/); assert.ok(+a > 15 && +a < 35 && +z > 55 && +z < 75, `${a} ${z}`);
    await p.click('[data-corner="share"]'); assert.match(await said(), /starts at “Usual share”/); assert.equal(await p.locator(".stops").count(), 0); assert.deepEqual(p.errors, []); await p.context().close();
  });
  await check(`${engine}: with reduced motion nothing moves by itself, and everything can still be done`, async () => {
    const p = await open(page.en, { reducedMotion: "reduce" }); await p.click("#push"); const first = await p.innerHTML("#map-picture"); await p.waitForTimeout(300); assert.equal(await p.innerHTML("#map-picture"), first);
    assert.equal(await p.textContent("#run"), "Push 200 times"); await p.click("#run"); assert.match(await p.textContent("#walk-said"), /201 stops/); const then = await p.innerHTML("#map-picture"); await p.waitForTimeout(300); assert.equal(await p.innerHTML("#map-picture"), then);
    await p.click("#odd"); assert.match(await p.textContent("#lean-said"), /45\.8%/); await p.context().close();
  });
  await check(`${engine}: a year is dragged with a finger or a mouse, and the page still scrolls`, async () => {
    const p = await open(page.en, { viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" }), dot = p.locator(".pull-dot").nth(7); await dot.scrollIntoViewIfNeeded(); assert.equal(await dot.evaluate((e) => getComputedStyle(e).touchAction), "pan-y");
    const at = await dot.boundingBox(), x = at.x + at.width / 2, y = at.y + at.height / 2, before = await p.textContent("#lean-said");
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 80, y, { steps: 5 }); await p.mouse.up(); await frame(p); const now = await dot.boundingBox(); assert.ok(Math.abs(now.x - at.x - 80) < 2); assert.notEqual(await p.textContent("#lean-said"), before); assert.equal(await p.locator(".ghost").count(), 1);
    await p.mouse.move(x, y); await frame(p); assert.ok(Math.abs((await dot.boundingBox()).x - now.x) < 1, "let go is let go");
    await p.click("#back"); await frame(p); assert.equal(await p.textContent("#lean-said"), before); await p.context().close();
  });
  await check(`${engine}: from the keyboard alone`, async () => {
    const p = await open(page.en, { reducedMotion: "reduce" }), to = async (what) => { for (let i = 0; i < 60; i++) { if (await p.evaluate((s) => document.activeElement.matches(s), what)) return; await p.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab"); } assert.fail(`${what} cannot be reached`); };
    await to("#what-if"); await p.keyboard.press("ArrowRight"); await frame(p); assert.match(await p.textContent("#said"), /no longer the locked/); await to("#reset"); await p.keyboard.press("Enter"); assert.match(await p.textContent("#said"), /These are the locked/);
    await to('[data-corner="carried"]'); assert.notEqual(await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "none"); await p.keyboard.press("Enter"); assert.match(await p.textContent("#walk-said"), /Change carried on/); await to("#push"); await p.keyboard.press("Space"); assert.match(await p.textContent("#walk-said"), /rolled past/);
    await to(".pull-dot"); const v = +(await p.evaluate(() => document.activeElement.getAttribute("aria-valuenow"))); await p.keyboard.press("PageUp"); await frame(p); await p.keyboard.press("ArrowRight"); await frame(p); assert.ok(Math.abs(+(await p.evaluate(() => document.activeElement.getAttribute("aria-valuenow"))) - v - 2.5) < 0.11);
    await to("#fewer"); await p.keyboard.press("Enter"); assert.equal(await p.textContent("#years"), "9"); assert.equal(await p.locator(".pull-dot:visible").count(), 9); await to(".lean summary"); await p.keyboard.press("Enter"); assert.ok(await p.locator(".lean details[open]").count()); await p.context().close();
  });
  await check(`${engine}: without JavaScript the three pictures and all words are there, and no dead control`, async () => {
    for (const path of Object.values(page)) for (const width of [320, 1280]) {
      const p = await open(path, { javaScriptEnabled: false, viewport: { width, height: 800 } });
      for (const id of ["#fan-picture", "#map-picture", "#pull-picture"]) assert.ok(await p.locator(id).isVisible()); for (const id of ["#given", "#what-if", "#push", "#odd"]) assert.equal(await p.locator(id).isVisible(), false, id); assert.ok(await p.locator('[data-corner="sum"]').isDisabled());
      if (width === 1280) await shot(p, `nojs-${path.includes("ja") ? "ja" : "en"}`); await p.context().close();
    }
  });
  await check(`${engine}: a file that does not arrive is said where it is missed, and the rest goes on`, async () => {
    for (const [file, where, fine] of [["home/machine/draws.json", "#said", ".pull-dot"], ["home/machine/slice.json", ".walk [role=alert]", ".pull-dot"], ["home/machine/borrow.json", ".lean [role=alert]", ".slide:not([hidden])"]]) {
      site.rules[file] = file.includes("slice") ? '{"schema":"other"}' : 404; const p = await open(page.en, { broken: true }); await p.waitForFunction((s) => /did not load/.test(document.querySelector(s)?.textContent ?? ""), where); await p.waitForSelector(fine); assert.ok(await p.locator("#map-picture").isVisible()); await p.context().close(); delete site.rules[file];
    }
    site.rules["home/machine/sectors.json"] = 404; const p = await open(page.en); await p.click('[value="own"]'); await p.waitForFunction(() => /did not load/.test(document.querySelector("#said").textContent)); assert.ok(await p.isChecked('[value="locked"]')); await p.context().close(); delete site.rules["home/machine/sectors.json"];
  });
  await check(`${engine}: a font a quarter wider than ours`, async () => {
    for (const path of Object.values(page)) for (const width of [320, 390, 1280]) {
      const p = await open(path, { viewport: { width, height: 800 }, reducedMotion: "reduce" });
      await p.evaluate(() => { for (const s of document.styleSheets) for (const r of s.cssRules) if (r.selectorText === ":root") r.style.setProperty("--font", "Verdana, 'DejaVu Sans', sans-serif"); }); await frame(p); assert.deepEqual(await p.evaluate(layout), [], `${path} ${width}`);
      await p.check('[value="own"]'); await p.waitForSelector("#own-last", { state: "visible" }); await p.click("#run"); await p.click("#odd"); await frame(p); assert.deepEqual(await p.evaluate(layout), [], `${path} ${width} used`); await shot(p, `wide-${path.includes("ja") ? "ja" : "en"}-${width}`); await p.context().close();
    }
  });
  await b.close();
}
site.close();
console.log(`${checks} checks passed, ${failed} failed${axe ? "" : "; the accessibility rules were NOT run (no axe-core)"}`);
process.exit(failed ? 1 : 0);
