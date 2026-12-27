// "Who is closer?" and "The sky at half-year" in real browsers: `node home/tests/browser-company.mjs` (see browser.mjs for PLAYWRIGHT, BROWSERS, CHROMIUM, AXE, SHOTS).
// Company forecasts and outcomes that appear here are made up in this file; the pages say so while they are shown.
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serve, browsers } from "./serve.mjs";
import { layout, rulesWith } from "./look.mjs";
import { dice } from "../game.js";

const pw = await browsers(), AXE = process.env.AXE || fileURLToPath(new URL("../../spendscape/node_modules/axe-core/axe.min.js", import.meta.url)), axe = existsSync(AXE), rules = rulesWith(axe && await readFile(AXE, "utf8"));
if (process.env.AXE_REQUIRED && !axe) { console.error("the accessibility rules are missing"); process.exit(1); }
const read = async (p) => JSON.parse(await readFile(new URL(`../${p}`, import.meta.url), "utf8")), contest = await read("company/contest.json"), sky = await read("sky/sky.json");

/** The contest with invented company numbers and outcomes: a figure, two ends, none, raised, unchanged. */
const rehearsal = structuredClone(contest); rehearsal.test = true;
rehearsal.companies.forEach((c, i) => { for (const t of ["R", "O"]) { const f = c[t]; if (!f) continue; const v = Math.round(f.model[9] * (1 + (((i * 7) % 11) - 5) / 100)); f.said = i % 13 === 5 ? { kind: "none", on: c.made } : i % 9 === 4 ? { low: Math.min(v, Math.round(v * 1.04)), high: Math.max(v, Math.round(v * 1.04)), on: c.made } : { value: v, on: c.made, ...(i % 3 ? { before: Math.round(v * 0.96) } : { since: c.made.replace(/-\d\d-/, "-05-") }) }; if (i % 10 === 0) f.outcome = { value: f.share[7], on: "2027-03-28", doc: "S100TEST" }; } });
/** 3,800 invented companies in ten years. */
const roll = dice(7), u = () => (roll() + 1) / 4294967297, bell = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(6.283185 * u()), MANY = 3800;
const crowd = { ...sky, test: true, unread: 1700, companies: Array.from({ length: MANY }, (_, i) => [`T${String(i).padStart(4, "0")}`, `Made-up ${i}`, `架空${i}`, i % sky.sectors.length]) };
crowd.years = Object.fromEntries(Array.from({ length: 10 }, (_, k) => { const who = [], x = [], y = [], z = []; for (let i = 0; i < MANY; i += 1) { const a = 0.04 + 0.1 * bell(); who.push(i); x.push(Math.round(1000 * a)); y.push(Math.round(1000 * (0.85 * a + 0.05 * bell()))); z.push(Math.round(100 * (4 + 0.8 * bell()))); } return [2017 + k, [who, x, y, z]]; }));

/** The real forecasts as on the day of the lock, so that these tests hold when outcomes have arrived. */
const early = structuredClone(contest); for (const c of early.companies) for (const t of ["R", "O"]) if (c[t]) c[t].outcome = null;
const site = await serve({ "home/company/contest.json": JSON.stringify(early) }), made = await serve({ "home/company/contest.json": JSON.stringify(rehearsal), "home/sky/sky.json": JSON.stringify(crowd) }), lost = await serve({ "home/company/contest.json": 404, "home/sky/sky.json": 404 });
if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });
let checks = 0, failed = 0;
const check = async (name, run) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await run(); checks += 1; } catch (e) { failed += 1; console.error(`✗ ${name}\n  ${String(e.message).split("\n").slice(0, 8).join("\n  ")}`); } };

for (const engine of (process.env.BROWSERS || "chromium,firefox,webkit").split(",")) {
  const b = await pw[engine].launch(engine === "chromium" && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const open = async (path, { on = site, wait = "[data-ready]", ...o } = {}) => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", ...o }), p = await c.newPage(); p.errors = []; p.asked = [];
    p.on("pageerror", (e) => p.errors.push(e.message)); p.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/preload/i.test(m.text())) p.errors.push(m.text()); }); p.on("request", (r) => p.asked.push(r.url()));
    await p.goto(on.base + path, { waitUntil: "load" }); if (wait) await p.waitForSelector(wait, { state: "attached" }); if (o.javaScriptEnabled !== false) await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const shot = (p, name) => (process.env.SHOTS && engine !== "webkit" ? p.screenshot({ path: `${process.env.SHOTS}/${engine}-${name}.png`, fullPage: true }) : null);
  const done = async (p, on = site) => { assert.deepEqual(p.errors, []); assert.ok(p.asked.every((url) => url.startsWith(on.base)), "asked another site"); await p.context().close(); };
  const texts = (p, sel) => p.$$eval(sel, (all) => all.map((el) => el.textContent.trim()));

  for (const lang of ["en", "ja"]) for (const colorScheme of ["light", "dark"]) for (const width of [320, 390, 768, 1280]) {
    if (engine !== "chromium" && ((lang === "en") !== (colorScheme === "light") || width === 768 || (width === 390 && lang === "en"))) continue;
    const file = lang === "ja" ? "ja.html" : "", o = { viewport: { width, height: width < 700 ? 780 : 800 }, colorScheme }, tag = `${engine} ${lang} ${colorScheme} ${width}`;
    await check(`${tag}: who is closer`, async () => {
      for (const on of [site, made]) {
        const p = await open(`home/company/${file}`, { ...o, on });
        assert.deepEqual(await p.evaluate(layout), []); await p.focus(".handle");
        for (const key of ["ArrowUp", "End", "Home"]) { await p.keyboard.press(key); assert.deepEqual(await p.evaluate(layout), [], key); }
        await p.click("#ways label:nth-of-type(2)"); assert.deepEqual(await p.evaluate(layout), []);
        if (width !== 768) assert.deepEqual(await rules(p), []);
        await shot(p, `company-${lang}-${colorScheme}-${width}${on === made ? "-made-up" : ""}`); await done(p, on);
      }
    });
    await check(`${tag}: the sky`, async () => {
      const p = await open(`home/sky/${file}`, o); assert.deepEqual(await p.evaluate(layout), []);
      await p.focus("#map"); await p.keyboard.press("ArrowRight"); assert.deepEqual(await p.evaluate(layout), []);
      await p.fill("#q", lang === "ja" ? "ホールディングス" : "holdings"); assert.deepEqual(await p.evaluate(layout), []);
      if (width !== 768) assert.deepEqual(await rules(p), []);
      await shot(p, `sky-${lang}-${colorScheme}-${width}`); await done(p);
    });
  }

  await check(`${engine}: pulling the end lights the nearest forecast and says how far off it is`, async () => {
    const p = await open("home/company/#7203"), box = await p.locator("#stage").boundingBox();
    assert.match(await p.textContent("#ends"), /Nobody is closest yet/); assert.equal(await p.locator("li.lit").count(), 0);
    const knob = await p.locator(".knob").boundingBox(), x = knob.x + knob.width / 2; await p.mouse.move(x, knob.y + knob.height / 2); await p.mouse.down(); await p.mouse.move(x, box.y + 40, { steps: 6 }); await p.mouse.up();
    assert.equal(await p.getAttribute("li.lit", "data-who"), "share"); assert.match(await p.textContent("#best"), /^Usual share is closest, ¥[\d.]+[a-z]+ off \([\d.]+% of last year's figure\)\.$/); assert.match(await p.textContent("#chose"), /Nobody has won/);
    await p.mouse.click(x + 160, box.y + box.height - 30); assert.equal(await p.getAttribute("li.lit", "data-who"), "rest");
    await p.focus(".handle"); await p.keyboard.press("PageUp"); assert.match(await p.getAttribute(".handle", "aria-valuetext"), /closest$/);
    await p.click("#ways label:nth-of-type(2)"); assert.match(await p.textContent("#best"), /scores best, ¥/);
    await p.click("text=Operating profit"); assert.match(await p.textContent("#ends"), /Nobody is closest yet/); await done(p);
  });
  await check(`${engine}: on a phone the handle is on the first screen, and the ruler stays where it is while it is pulled`, async () => {
    for (const lang of ["", "ja.html"]) {
      const p = await open(`home/company/${lang}#7203`, { viewport: { width: 390, height: 844 } }), at = () => p.evaluate(() => { const g = document.querySelector("#ruler .ground").getBoundingClientRect(), r = document.querySelector(".pull").getBoundingClientRect(); return { top: g.top + scrollY, bottom: r.bottom }; }), before = await at();
      assert.ok(before.bottom < 844, `${before.bottom}`); await p.evaluate(() => scrollTo(0, 0)); await p.focus(".handle"); for (const key of ["Home", "End", "PageDown"]) { await p.keyboard.press(key); const now = await at(); assert.ok(Math.abs(now.top - before.top) < 1, `${key}: ${now.top} and ${before.top}`);
        assert.ok(await p.evaluate(() => document.getElementById("chose").getBoundingClientRect().bottom <= document.querySelector("#ruler .ground").getBoundingClientRect().top), "the sentence stays above the ruler"); }
      await done(p);
    }
  });
  await check(`${engine}: on the smallest phone the widest figures stand beside the hand, not under it`, async () => {
    for (const width of [320, 350]) { const p = await open("home/company/ja.html", { viewport: { width, height: 780 } });
      for (const [code, t] of [["7201", "O"], ["4502", "O"], ["9501", "O"], ["2229", "R"], ["2587", "O"], ["3774", "R"], ["7267", "O"]]) { await p.selectOption("#company", code); await p.check(`[name="figure"][value="${t}"]`, { force: true }); await p.focus(".handle"); for (const key of ["ArrowUp", "End", "Home", "PageUp"]) { await p.keyboard.press(key); assert.deepEqual((await p.evaluate(layout)).filter((x) => !/SELECT/.test(x)), [], `${width} ${code} ${t} ${key}`); /* a list box cuts a long name itself */ } }
      await done(p); }
  });
  await check(`${engine}: a company from the list, a company without operating profit, an address with a code`, async () => {
    const p = await open("home/company/#8001"); assert.equal(await p.textContent("#who"), "ITOCHU"); assert.ok(await p.isDisabled('[name="figure"][value="O"]')); assert.match(await p.textContent("#alone"), /no operating profit/); await p.selectOption("#company", "2695"); assert.match(await p.textContent("#alone"), /ended before the lock/); await p.selectOption("#company", "7974"); assert.equal(await p.textContent("#alone"), "");
    await p.click("#all"); assert.equal(await p.locator("#lines li:visible").count(), 123); await p.click('[data-code="7974"]'); assert.equal(await p.textContent("#who"), "Nintendo"); assert.ok(await p.isEnabled('[name="figure"][value="O"]'));
    assert.equal(await p.evaluate(() => document.activeElement.className.includes("handle")), true); await done(p);
  });
  await check(`${engine}: a damaged address opens the page as if it had none, and another address on the same page is followed`, async () => {
    const shown = /data-first="(\w+)"/.exec(await readFile(new URL("../company/index.html", import.meta.url), "utf8"))[1], opens = early.companies.find((c) => c.code === shown).en; // when Toyota has reported, the page opens with another
    for (const [path, sel, first] of [["home/company/", "#who", opens], ["home/sky/", "#name", "Fiscal 2025"]]) for (const bad of ["%E3%8", "%", "9999", "7203x", "<b>", "undefined/%zz", "__proto__"]) { const p = await open(`${path}#${bad}`); assert.equal(await p.textContent(sel), first, `${path}#${bad}`); await done(p); }
    const p = await open("home/company/#7974"); await p.evaluate(() => { location.hash = "8001"; }); await p.waitForFunction(() => document.getElementById("who").textContent === "ITOCHU"); await p.goBack(); await p.waitForFunction(() => document.getElementById("who").textContent === "Nintendo"); await done(p);
    const q = await open("home/sky/#2020%2F7203"); assert.equal(await q.textContent("#name"), "Toyota Motor"); assert.match(await q.textContent("#says"), /fiscal 2020/i); await q.evaluate(() => { location.hash = "2021"; }); await q.waitForFunction(() => /^Fiscal 2021/.test(document.getElementById("says").textContent)); await done(q);
  });
  await check(`${engine}: with made-up company numbers the page says they are made up, and a finished year cannot be pulled`, async () => {
    const p = await open("home/company/", { on: made }), done10 = rehearsal.companies[0]; assert.match(await p.textContent(".trial"), /made up/); assert.equal(await p.locator("#voices li").count(), 4);
    await p.selectOption("#company", done10.code); assert.match(await p.textContent("#ends"), /^It ended at/); assert.match(await p.textContent("h1"), /So is the report\./); assert.equal(await p.getAttribute(".handle", "aria-disabled"), "true");
    const was = await p.textContent(".handle-v"); await p.focus(".handle"); await p.keyboard.press("Home"); assert.equal(await p.textContent(".handle-v"), was);
    await p.selectOption("#company", rehearsal.companies[5].code); assert.match(await p.textContent('[data-who="said"]'), /gives no forecast/); assert.equal(await p.isVisible('[data-k="said"]'), false, "and no day on which it published one"); await p.selectOption("#company", rehearsal.companies[4].code); assert.match(await p.textContent('[data-who="said"] .v'), / to /); assert.equal(await p.isVisible('[data-k="said"]'), true); await done(p, made);
  });
  await check(`${engine}: the sky: a star by finger, by key, by name; the years; the zoom; the table`, async () => {
    const p = await open("home/sky/"); assert.equal(await p.textContent("#name"), "Fiscal 2025"); assert.doesNotMatch(await p.textContent("#more"), /counted, not drawn/);
    await p.fill("#q", "holdings"); assert.match(await p.textContent("#found"), /^8 of \d\d shown$/); await p.fill("#q", "toyota m"); await p.keyboard.press("Enter"); assert.equal(await p.textContent("#name"), "Toyota Motor"); assert.match(await p.getAttribute("#links a", "href"), /#7203$/);
    const at = await p.evaluate(async () => { const { readSky, view, place, hold } = await import("./sky.js"), s = readSky(await (await fetch("sky.json")).json()), m = document.getElementById("map"), v = view(m.clientWidth, m.clientHeight, { left: 36, right: 84, top: 44, bottom: 60 }, hold({ x: 0.07, y: 0.07, zoom: 1 })), star = s.years[2025].reduce((a, b) => (b.x - b.y > a.x - a.y ? b : a)); return { ...place(star, v), name: s.companies[star.i].en }; });
    await p.keyboard.press("Escape"); await p.evaluate(() => scrollTo(0, 0)); await p.locator("#map").click({ position: { x: at.px, y: at.py } }); assert.equal(await p.textContent("#name"), at.name);
    await p.check('[name="year"][value="2020"]', { force: true }); assert.match(await p.textContent("#says"), /^Fiscal 2020/); await p.keyboard.press("Tab"); await p.focus("#map"); await p.keyboard.press("Escape"); assert.equal(await p.textContent("#name"), "Fiscal 2020"); assert.match(await p.textContent("#more"), /1[0-9] stars lie beyond the edge/);
    await p.click("#in"); assert.ok(await p.evaluate(() => document.getElementById("sky").classList.contains("near"))); await p.click("#whole"); assert.ok(!(await p.evaluate(() => document.getElementById("sky").classList.contains("near"))));
    await p.check('[name="year"][value="2026"]', { force: true }); assert.match(await p.textContent("#more"), /locked on 25 Dec 2026/); assert.match(await p.textContent("#caption"), /2026/);
    await p.click('tbody [aria-expanded="false"]'); const one = (await texts(p, ".one button"))[0]; await p.click(".one button"); assert.equal(await p.textContent("#name"), one); await done(p);
  });
  await check(`${engine}: an industry without a star in a year is not met with silence`, async () => {
    for (const [file, says] of [["", /^No company of this industry has a star in fiscal 2021/], ["ja.html", /^2021年度には、この業種の星がありません/]]) { const p = await open(`home/sky/${file}#2021`); await p.selectOption("#industry", { index: 1 + await p.evaluate(() => [...document.querySelectorAll("#industry option")].slice(1).findIndex((o) => /Railways|鉄道/.test(o.textContent))) }); assert.match(await p.textContent("#says"), says); await done(p); }
  });
  await check(`${engine}: a found company keeps its name and its star while the years play`, async () => {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      const p = await open("home/sky/", { viewport }), q = await p.locator("#q").boundingBox(); assert.ok(q.y + q.height < viewport.height, "the search is on the first screen");
      await p.fill("#q", "toyota m"); const hit = await p.locator("#hits button").first().boundingBox(); assert.ok(hit.y >= 0 && hit.y + hit.height <= viewport.height, "and so is what it finds"); await p.keyboard.press("Enter");
      await p.click("#play"); const seen = new Set(); for (let k = 0; k < 40 && !seen.has("2026"); k += 1) { seen.add(await p.getAttribute("#sky", "data-year")); assert.equal(await p.textContent("#name"), "Toyota Motor"); await p.waitForTimeout(500); }
      assert.ok(seen.size >= 7, [...seen].join()); assert.match(await p.textContent("#says"), /^Fiscal 2026\. First half: \+9\.4%/); assert.match(await p.textContent(".size"), /^136 companies so far/); await done(p);
    }
  });
  await check(`${engine}: 3,800 made-up companies: every picture drawn in good time`, async () => {
    const p = await open("home/sky/#2020", { on: made }); assert.match(await p.textContent(".trial"), /made up/); assert.match(await p.textContent("#says"), /^3,800 companies/); assert.match(await p.textContent("#more"), /1,700 more companies are counted, not drawn/);
    const took = await p.evaluate(() => { const map = document.getElementById("map"), t = performance.now(); for (let i = 0; i < 10; i += 1) map.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })); return (performance.now() - t) / 10; });
    assert.ok(took < 250, `${took.toFixed(0)} ms for a step`); await shot(p, "sky-made-up"); await done(p, made);
  });
  await check(`${engine}: without the files the pages say so; without JavaScript the figures stand`, async () => {
    for (const [path, sel, says] of [["home/company/", "#ends", /did not load/], ["home/sky/", "#more", /did not load/]]) { const p = await open(path, { on: lost, wait: null }); await p.waitForFunction(([s, t]) => new RegExp(t).test(document.querySelector(s).textContent), [sel, says.source]); await p.context().close(); }
    for (const [path, says] of [["home/company/", /¥[\d.]+[a-z]+[\s\S]*Advantest/], ["home/sky/", /Fiscal 2025[\s\S]*Railways/]]) { const p = await open(path, { javaScriptEnabled: false, wait: null }); assert.match(await p.locator("main").innerText(), says); assert.equal(await p.locator("form:visible").count(), 0); await p.context().close(); }
  });
  if (engine === "chromium") await check("a finger scrolls the page over the whole sky", async () => { const p = await open("home/sky/", { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }); assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("map")).touchAction), "pan-y"); await p.locator("#in").tap(); assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("map")).touchAction), "none"); await done(p); });
  await b.close();
}
for (const s of [site, made, lost]) s.close();
console.log(`${checks} checks passed, ${failed} failed${axe ? "" : " (without the accessibility rules: axe-core was not found)"}`);
process.exit(failed ? 1 : 0);
