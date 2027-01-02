// "Look up a company" in real browsers: `node home/tests/browser-warehouse.mjs` (see browser.mjs for PLAYWRIGHT, BROWSERS, CHROMIUM, AXE, SHOTS).
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serve, browsers, SILENT } from "./serve.mjs";
import { layout, rulesWith } from "./look.mjs";
import { QUESTIONS } from "../warehouse/text.mjs";
import { here } from "../warehouse/page.mjs";

const pw = await browsers(), AXE = process.env.AXE || fileURLToPath(new URL("../../spendscape/node_modules/axe-core/axe.min.js", import.meta.url)), axe = existsSync(AXE), rules = rulesWith(axe && await readFile(AXE, "utf8"));
if (process.env.AXE_REQUIRED && !axe) { console.error("the accessibility rules are missing"); process.exit(1); }
const site = await serve({}), lost = await serve({ "home/warehouse/data/companies-00.json": 404 });
if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });
let checks = 0, failed = 0;
const check = async (name, run) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await run(); checks += 1; } catch (e) { failed += 1; console.error(`✗ ${name}\n  ${String(e.message).split("\n").slice(0, 8).join("\n  ")}`); } };
const sql = (q) => `#${encodeURIComponent(`sql=${q}`)}`;
/** A question that is allowed and takes minutes: a million pairs of reports, a hundred patterns tried on each. */
// every pair of reports of one kind, tens of millions: with pairs of one company only, a fast machine had the answer before the page's ten seconds were over
const SLOW = `SELECT count(*) FROM reports a JOIN reports b ON a.kind = b.kind AND (${Array.from({ length: 100 }, () => "a.name LIKE '%q%z%q%'").join(" OR ")})`;

for (const engine of (process.env.BROWSERS || "chromium,firefox,webkit").split(",")) {
  const b = await pw[engine].launch(engine === "chromium" && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const open = async (path, { on = site, wait = "#out[data-ready]", ...o } = {}) => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", ...o }), p = await c.newPage(); p.errors = []; p.asked = [];
    p.on("pageerror", (e) => p.errors.push(e.message)); p.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/preload/i.test(m.text())) p.errors.push(m.text()); }); c.on("request", (r) => p.asked.push(r.url()));
    await p.goto(on.base + path, { waitUntil: "load" }); if (wait) await p.waitForSelector(wait, { state: "attached" }); if (o.javaScriptEnabled !== false) await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const done = async (p) => { assert.deepEqual(p.errors, []); assert.ok(p.asked.every((url) => url.startsWith(site.base) || url.startsWith("blob:")), "asked another site"); await p.context().close(); };
  const heading = (p, name) => p.waitForFunction((x) => document.getElementById("name").textContent === x, name), find = async (p, text, n = 1) => { await p.fill("#q", text); await p.waitForFunction((k) => document.querySelectorAll("#hits button").length >= k, n); };
  const looks = async (p, width) => { assert.deepEqual(await p.evaluate(layout), []); if (width !== 768) assert.deepEqual(await rules(p), []); };

  for (const lang of ["en", "ja"]) for (const colorScheme of ["light", "dark"]) for (const width of [320, 390, 768, 1280]) {
    if (engine !== "chromium" && ((lang === "en") !== (colorScheme === "light") || width === 768 || (width === 390 && lang === "en"))) continue;
    await check(`${engine} ${lang} ${colorScheme} ${width}: the page, the hits, three kinds of company, an answer and a mistake all fit`, async () => {
      const file = `home/warehouse/${lang === "ja" ? "ja.html" : ""}`, p = await open(file, { viewport: { width, height: width < 700 ? 844 : 800 }, colorScheme }), shot = async (name) => { if (process.env.SHOTS && engine !== "webkit") await p.screenshot({ path: `${process.env.SHOTS}/${engine}-warehouse-${name}-${lang}-${colorScheme}-${width}.png`, fullPage: true }); };
      await looks(p, width); await shot("still"); await find(p, "三菱", 8); await looks(p, width); await shot("hits");
      for (const [code, name] of [["7203", /トヨタ自動車|TOYOTA MOTOR/], ["1377", /サカタのタネ|SAKATA SEED/], ["3116", /トヨタ紡織|TOYOTA BOSHOKU/]]) {
        await p.evaluate((x) => { location.hash = x; }, code); await p.waitForFunction((x) => new RegExp(x).test(document.getElementById("name").textContent), name.source);
        if (code !== "3116") await p.locator("#table .src").first().click(); await looks(p, width); await shot(code);
      }
      // the first question stands in the box from the start, so the heading has to have changed too
      for (const [, , q] of QUESTIONS(lang)) { await p.evaluate((x) => { location.hash = x; }, encodeURIComponent(`sql=${q}`)); await p.waitForFunction((x) => document.getElementById("sql").value === x && document.getElementById("stop").hidden && /^(Answer|結果)$/.test(document.getElementById("name").textContent), q); assert.ok(await p.locator("#table tbody tr").count() > 5, q); await looks(p, 768); }
      const own = p.locator("#table .src").first(); await own.click(); await p.waitForSelector("tr.from a"); await looks(p, width); await shot("answer");
      await p.evaluate(() => { location.hash = encodeURIComponent("sql=SELECT nme FROM years"); }); await p.waitForFunction(() => document.getElementById("wrong").textContent); await looks(p, width); await shot("mistake"); await done(p);
    });
  }

  await check(`${engine}: nothing heavy is loaded before somebody asks, and only what the question needs`, async () => {
    const p = await open("home/warehouse/"), files = () => p.asked.filter((u) => u.includes("/data/")).map((u) => u.split("/data/")[1].split("?")[0]).sort(); await p.waitForTimeout(300); assert.deepEqual(files(), []); assert.ok(!p.asked.some((u) => /worker|sql\.js|tables\.js/.test(u)));
    await find(p, "7203"); assert.deepEqual(files(), ["companies-00.json", "index.json"]); await p.keyboard.press("Enter"); await heading(p, "TOYOTA MOTOR CORPORATION");
    assert.equal(files().length, 4, `${files()}`); assert.equal(files().filter((f) => f.startsWith("reports")).length, 1, "one part of the reports"); await done(p);
  });
  await check(`${engine}: a company by keyboard alone, its reports, a figure and where it comes from`, async () => {
    const p = await open("home/warehouse/"); await p.focus("#q"); await p.keyboard.type("toyota"); await p.waitForSelector("#hits button"); await p.keyboard.press("ArrowDown"); assert.match(await p.evaluate(() => document.activeElement.textContent), /^TOYOTA MOTOR CORPORATION 7203/); await p.keyboard.press("Enter"); await heading(p, "TOYOTA MOTOR CORPORATION");
    assert.equal(await p.evaluate(() => document.activeElement.id), "name"); assert.equal(await p.inputValue("#q"), ""); assert.match(p.url(), /#E02144$/); assert.match(await p.textContent("#says"), /^41 reports filed on EDINET.*41 have been read here\.$/);
    const figure = p.getByRole("button", { name: /^Operating income, 31 Mar 2024/ }); await figure.focus(); await p.keyboard.press("Enter"); assert.equal(await figure.getAttribute("aria-expanded"), "true");
    const said = await p.textContent("tr.from"); assert.match(said, /¥5,352,934,000,000/); assert.match(said, /Annual report S100\w{4}, filed on/); await p.keyboard.press("Enter"); assert.equal(await p.locator("tr.from").count(), 0); assert.equal(await figure.getAttribute("aria-expanded"), "false");
    await p.getByRole("button", { name: /^Half-year report, 12 Nov 2026/ }).click(); assert.match(await p.textContent("tr.from"), /read here\./); await p.getByRole("button", { name: /^Sales, 31 Mar 2025/ }).click(); assert.equal(await p.locator("tr.from").count(), 2); await p.goBack(); await heading(p, "How much is here"); assert.equal(await p.locator("#table tbody tr").count(), Object.keys(here).length); await done(p);
  });
  await check(`${engine}: the example stands before anything is loaded, gives way to the hits, and its two links lead on`, async () => {
    const p = await open("home/warehouse/"); assert.equal(await p.locator(".shown tbody tr").count(), 5); await find(p, "sony"); assert.equal(await p.isVisible(".shown"), false); await p.fill("#q", ""); await p.waitForFunction(() => !document.querySelector("#hits li")); assert.equal(await p.isVisible(".shown"), true);
    await p.click(".shown a"); await heading(p, "TOYOTA MOTOR CORPORATION"); assert.equal(await p.evaluate(() => document.activeElement.id), "name"); await p.click(".who > p a"); await heading(p, "Answer"); assert.equal(await p.textContent("#says"), `${here.held[0].toLocaleString("en-US")} rows, the first 100 shown.`); await done(p);
  });
  await check(`${engine}: a sealed company shows how many reports there are, why no more, and no figure`, async () => {
    const p = await open("home/warehouse/#3116"); await heading(p, "TOYOTA BOSHOKU CORPORATION"); assert.match(await p.textContent("#after"), /unread on purpose, for a test/); assert.equal(await p.locator("#table .src").count(), 0); assert.doesNotMatch(await p.textContent("#out"), /¥|%|S100/); assert.deepEqual(await p.$$eval("#table tbody td.n", (all) => all.map((x) => /^\d+$/.test(x.textContent))), [true, true, true, true]);
    assert.ok(!p.asked.some((u) => /data\/(reports|years|periods)/.test(u)), "nothing but the list of companies is asked for"); await done(p);
  });
  await check(`${engine}: a question from the list: rows, the reports of each, more rows, the CSV`, async () => {
    const p = await open("home/warehouse/"); await p.getByRole("button", { name: "How much of the year's sales came in the first half" }).click(); await heading(p, "Answer"); assert.match(await p.textContent("#says"), /^[\d,]+ rows, the first 100 shown\.$/); assert.equal(await p.evaluate(() => document.activeElement.id), "name");
    const [head, row] = await Promise.all([p.$$eval("#table thead th", (a) => a.map((x) => x.textContent)), p.$$eval("#table tbody tr:first-child td", (a) => a.map((x) => x.textContent))]); assert.deepEqual(head, ["company", "first_half", "whole_year", "share", "Reports"]); assert.equal(row[4], "2 reports");
    await p.locator("#table .src").first().click(); await p.waitForSelector("tr.from a"); assert.equal((await p.textContent("tr.from")).match(/S100\w{4}/g).length, 2); while (await p.isVisible("#more")) { const n = await p.locator("#table tbody tr:not(.from)").count(); await p.click("#more"); await p.waitForFunction((n) => document.querySelectorAll("#table tbody tr:not(.from)").length > n, n); } const n = await p.locator("#table tbody tr:not(.from)").count(); assert.ok(n > 100); assert.match(await p.textContent("#says"), new RegExp(`^${n.toLocaleString("en-US")} rows\\.$`));
    const last = p.locator("#table .src").last(); await last.click(); await p.waitForSelector("#table tbody tr:last-child.from a"); assert.match(await p.textContent("#table tbody tr:last-child.from"), /S100\w{4}/);
    const [file] = await Promise.all([p.waitForEvent("download"), p.click("#csv")]), out = await readFile(await file.path(), "utf8"); assert.equal(file.suggestedFilename(), "answer.csv"); assert.ok(out.startsWith("\ufeffcompany,first_half,whole_year,share,reports,report_numbers\r\n")); assert.equal(out.trimEnd().split("\r\n").length, n + 1); await done(p);
  });
  await check(`${engine}: a mistake is told with its line, the place is selected, and the answer before it stays`, async () => {
    const p = await open(`home/warehouse/${sql("SELECT sales FROM years WHERE sales > 0 LIMIT 2")}`); await heading(p, "Answer"); await p.fill("#sql", "SELECT name,\n  slaes\nFROM years"); await p.focus("#sql"); await p.keyboard.press("Control+Enter"); await p.waitForFunction(() => document.getElementById("wrong").textContent);
    assert.equal(await p.textContent("#wrong"), "Line 2: There is no column “slaes”. Did you mean sales?"); assert.equal(await p.evaluate(() => { const t = document.getElementById("sql"); return `${document.activeElement.id} ${t.value.slice(t.selectionStart, t.selectionEnd)}`; }), "sql slaes"); assert.equal(await p.locator("#table tbody tr").count(), 2);
    await p.locator("#table .src").first().click(); await p.waitForSelector("tr.from a"); await p.fill("#sql", "  "); await p.click("#run"); assert.match(await p.textContent("#wrong"), /Write a query first/); await done(p);
  });
  await check(`${engine}: a question that takes too long is stopped by the visitor or by the clock, and the page goes on`, async () => {
    const p = await open(`home/warehouse/${sql(SLOW)}`); await p.waitForFunction(() => document.getElementById("says").textContent === "Working…"); const t = Date.now(); await p.click("#stop"); await p.waitForFunction(() => document.getElementById("wrong").textContent === "Stopped."); assert.ok(Date.now() - t < 2000); assert.equal(await p.isVisible("#stop"), false);
    await p.click("#run"); await p.waitForFunction(() => /Stopped after 10 seconds/.test(document.getElementById("wrong").textContent), null, { timeout: 40_000 });
    await p.evaluate(() => { location.hash = encodeURIComponent("sql=SELECT count(*) FROM companies"); }); await heading(p, "Answer"); assert.equal(await p.textContent("#table tbody td"), Object.values(here).reduce((n, [c]) => n + c, 0).toLocaleString("en-US")); await done(p);
  });
  await check(`${engine}: text from a link or an answer is text, a damaged address is none, and a cramped question is refused`, async () => {
    const p = await open(`home/warehouse/${sql("SELECT '<img src=x onerror=alert(1)>' AS \"<b>x</b>\" FROM companies LIMIT 1")}`); await heading(p, "Answer"); assert.equal(await p.locator("#table img, #table b").count(), 0); assert.equal(await p.textContent("#table tbody td"), "<img src=x onerror=alert(1)>"); await done(p);
    for (const bad of ["#%E3%8", "#<script>", "#sq=1", "#E9999"]) { const o = await open(`home/warehouse/${bad}`); assert.equal(await o.textContent("#name"), "How much is here", bad); await done(o); }
    const none = await open("home/warehouse/#9ZZZ"); await none.waitForFunction(() => /No company has the code 9ZZZ/.test(document.getElementById("found").textContent)); await done(none);
    const q = await open(`home/warehouse/${sql(`SELECT ${"(".repeat(1500)}1`)}`); await q.waitForFunction(() => /too many brackets/.test(document.getElementById("wrong").textContent)); await done(q);
  });
  await check(`${engine}: what was asked last is what is shown, however fast the visitor is`, async () => {
    const p = await open("home/warehouse/"); await p.evaluate(() => { for (const x of ["7203", "sql=SELECT count(*) FROM reports", "6758", "sql=SELECT 7 AS seven FROM companies LIMIT 1"]) location.hash = encodeURIComponent(x); }); await p.waitForFunction(() => document.querySelector("#table tbody td")?.textContent === "7"); await p.waitForTimeout(700); assert.equal(await p.textContent("#name"), "Answer"); assert.equal(await p.textContent("#table thead th"), "seven"); assert.equal(await p.isVisible("#stop"), false); await done(p);
  });
  await check(`${engine}: a company or the way back ends a question at work, and nothing of it stays`, async () => {
    const p = await open(`home/warehouse/${sql("SELECT name, sales FROM years WHERE code = '7203'")}`), working = () => p.waitForFunction(() => document.getElementById("says").textContent === "Working…"), go = (x) => p.evaluate((v) => { location.hash = encodeURIComponent(v); }, x); await heading(p, "Answer");
    await go(`sql=${SLOW}`); await working(); const t = Date.now(); await go("7203"); await heading(p, "TOYOTA MOTOR CORPORATION"); assert.ok(Date.now() - t < 5000); assert.equal(await p.isVisible("#stop"), false);
    await go(`sql=${SLOW}`); await working(); await go("9ZZZ"); await p.waitForFunction(() => /9ZZZ/.test(document.getElementById("found").textContent)); assert.equal(await p.isVisible("#stop"), false); assert.match(await p.textContent("#says"), /^41 reports/, "what is still shown is still described");
    await go(`sql=${SLOW}`); await working(); assert.equal(await p.textContent("#found"), ""); await p.goBack(); await p.goBack(); await p.goBack(); await heading(p, "TOYOTA MOTOR CORPORATION"); await go(""); await heading(p, "How much is here"); assert.equal(await p.title(), "Look up a company, or query the tables"); assert.equal(await p.textContent("#says"), ""); await done(p);
  });
  await check(`${engine}: an answer nobody waits for does not lend its reports to the one that is shown`, async () => {
    const p = await open(`home/warehouse/${sql("SELECT name, sales FROM years WHERE code = '7203' LIMIT 1")}`); await heading(p, "Answer"); await p.evaluate(async () => { location.hash = encodeURIComponent("sql=SELECT doc FROM reports WHERE code = '6758' AND kind = 'quarter' LIMIT 1"); await new Promise((r) => addEventListener("hashchange", r, { once: true })); location.hash = "9ZZZ"; }); await p.waitForFunction(() => /9ZZZ/.test(document.getElementById("found").textContent)); await p.waitForTimeout(700);
    if (await p.locator("#table .src").count()) { await p.locator("#table .src").first().click(); await p.waitForSelector("tr.from a"); assert.match(await p.textContent("tr.from"), /Annual report/); } else assert.equal(await p.textContent("#name"), "How much is here"); await done(p);
  });
  await check(`${engine}: a request nobody answers is made once more`, async () => {
    const mute = await serve({ "home/warehouse/data/companies-00.json": SILENT }), p = await open("home/warehouse/#7203", { on: mute });
    await p.waitForFunction(() => document.getElementById("name").textContent === "TOYOTA MOTOR CORPORATION", null, { timeout: 25_000 }); assert.equal(mute.log.filter((x) => x.endsWith("companies-00.json")).length, 2); await p.context().close(); mute.close();
  });
  await check(`${engine}: a file that is not the one the index names is not shown, and asking again helps once it is`, async () => {
    const file = "home/warehouse/data/years-00.json", good = await readFile(new URL("../warehouse/data/years-00.json", import.meta.url), "utf8"), bad = await serve({ [file]: good.replace("45095325000000", "15095325000000") }), p = await open("home/warehouse/#7203", { on: bad });
    await p.waitForFunction(() => /did not load/.test(document.getElementById("found").textContent)); assert.doesNotMatch(await p.textContent("#table"), /¥/);
    delete bad.rules[file]; await p.evaluate(() => { location.hash = "E02144"; }); await heading(p, "TOYOTA MOTOR CORPORATION"); assert.match(await p.textContent("#table"), /¥45\.1/); await p.context().close(); bad.close();
  });
  await check(`${engine}: a year whose annual report is not due yet is not called unread`, async () => {
    const p = await open("home/warehouse/#3038"); await heading(p, "KOBE BUSSAN CO., LTD."); const { until, year } = await p.evaluate(async () => ({ until: (await (await fetch("data/index.json")).json()).census.last_day, year: document.querySelector("#table tbody tr").innerText }));
    if (until < "2027-01-01") { assert.match(year, /31 Oct 2026/); assert.match(year, /not yet/); assert.doesNotMatch(year, /not found/); } await done(p);
  });
  await check(`${engine}: without the files the page says so, without JavaScript what is here and the tables stand`, async () => {
    const p = await open("home/warehouse/#7203", { on: lost }); await p.waitForFunction(() => /did not load/.test(document.getElementById("found").textContent)); lost.rules["home/warehouse/data/companies-00.json"] = undefined; await p.fill("#q", "7203"); await p.waitForSelector("#hits button"); lost.rules["home/warehouse/data/companies-00.json"] = 404; await p.context().close();
    const q = await open("home/warehouse/", { javaScriptEnabled: false, wait: null }); assert.match(await q.locator("main").innerText(), new RegExp(`need JavaScript[\\s\\S]*Reports and figures\\s+${here.held[0].toLocaleString("en-US")}[\\s\\S]*companies`)); assert.equal(await q.locator("form:visible").count(), 0); await q.context().close();
  });
  await b.close();
}
for (const s of [site, lost]) s.close();
console.log(`${checks} checks passed, ${failed} failed${axe ? "" : " (without the accessibility rules: axe-core was not found)"}`);
process.exit(failed ? 1 : 0);
