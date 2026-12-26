// The page in real browsers: `node tests/browser.mjs` (not part of `node --test`).
//
// Needs Playwright, which is not a dependency of this project:
//   npm install --no-save playwright && npx playwright install chromium firefox webkit
//   PLAYWRIGHT=/path/to/node_modules/playwright   use one that is somewhere else
//   BROWSERS=chromium                             fewer engines
//   SHOTS=dir                                     also save every state as a picture
//   AXE=/path/to/axe-core/axe.min.js              the accessibility rules; by default the copy Spendscape's own
//                                                 accessibility test installs (../spendscape: npm ci). Without it
//                                                 that part is skipped, and the run says so.
//
// The forecasts here are SYNTHETIC (tests/fixtures/forecasts.mjs), handed to the page in place of
// data/forecasts.json; so is the year in progress (tests/fixtures/nowcast.mjs, in place of data/nowcast.json),
// with the browser's clock set to the day that fixture was written for. Checked, in English and Japanese, light and dark, at 320, 390 and 1280 px, and
// once more in a font a quarter wider than the page's own: nothing runs off the page or over its
// box, no number is torn from its unit, everything can be reached and opened from the keyboard, and
// the page asks no other site for anything.
import http from "node:http";
import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { syntheticForecasts } from "./fixtures/forecasts.mjs";
import { syntheticNowcast, compsThen, TODAY, PAST } from "./fixtures/nowcast.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), BASE = "/tokyo-comps/";
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require(process.env.PLAYWRIGHT || "playwright"); } catch { console.error("browser test: Playwright is not installed (see the top of this file)"); process.exit(1); }

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png" };
const json = async (f) => JSON.parse(await readFile(path.join(ROOT, "data", f), "utf8"));
// the comparison file of the day data/nowcast.json was frozen: a refresh renews data/comps.json, and the years named below would move on
const compsThatDay = await readFile(path.join(ROOT, "tests/fixtures/comps-2026-12.json"), "utf8"), made = [await json("universe.json"), JSON.parse(compsThatDay)], published = await json("nowcast.json"), forecasts = syntheticForecasts(...made), failing = syntheticForecasts(...made, { failing: true });
// a file that parses but is damaged: one year of Toyota's profit has lost its date
const damaged = structuredClone(forecasts);
delete damaged.companies["7203"].forecasts.operating_income.horizons[0].fy_end;
let served = forecasts; // null: the file does not exist
const year = syntheticNowcast(...made);
let undelivered = null; // the end of a script's path that the server fails to deliver
let breakOff = false; // the answer stops half-way, as on a train going into a tunnel
let servedYear = year; // null: no such file; a string: sent as it is
// the same companies three years earlier, when a year had three quarterly reports: its own file, comps.json and clock
const yearThen = syntheticNowcast(...made, { era: "past" }), compsWere = JSON.stringify(compsThen(made[1]));
let pastWorld = false;
const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://x"), send = (code, body, type = "text/plain") => { res.writeHead(code, { "content-type": type }); res.end(body); };
  if (!pathname.startsWith(BASE)) return send(404, "");
  const rel = pathname.slice(BASE.length) || "index.html", file = path.resolve(ROOT, rel);
  if (rel === "data/forecasts.json") return served ? send(200, JSON.stringify(served), TYPES[".json"]) : send(404, "");
  if (rel === "data/comps.json") return send(200, pastWorld ? compsWere : compsThatDay, TYPES[".json"]);
  if (rel === "data/nowcast.json" && breakOff) { const body = JSON.stringify(year); res.writeHead(200, { "content-type": TYPES[".json"], "content-length": Buffer.byteLength(body) }); res.write(body.slice(0, 9000)); return setTimeout(() => res.destroy(), 100); }
  if (rel === "data/nowcast.json") return servedYear ? send(200, typeof servedYear === "string" ? servedYear : JSON.stringify(servedYear), TYPES[".json"]) : send(404, "");
  if (undelivered && rel.endsWith(undelivered)) return send(503, "");
  if (!file.startsWith(ROOT)) return send(404, "");
  try { send(200, await readFile(file), TYPES[path.extname(file)] ?? "application/octet-stream"); } catch { send(404, ""); }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`, shots = process.env.SHOTS && path.resolve(process.env.SHOTS);
if (shots) await mkdir(shots, { recursive: true });

const axe = await readFile(process.env.AXE || path.join(ROOT, "../spendscape/node_modules/axe-core/axe.min.js"), "utf8").catch(() => null);
if (!axe && process.env.AXE) { console.error(`browser test: AXE names a file that can't be read: ${process.env.AXE}`); process.exit(1); }
if (!axe) console.log("browser test: axe-core not found, the accessibility rules are NOT checked in this run");
/** Runs in the page: what axe finds wrong in one section. What it cannot decide (contrast over a picture) is not counted. */
const audit = async (part) => (await globalThis.axe.run(document.querySelector(part), { resultTypes: ["violations"] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`);

const results = [];
const check = (name, ok, detail = "") => { results.push(!!ok); if (!ok || process.env.VERBOSE) console.log(`${ok ? "✓" : "✗"} ${name}${!ok && detail ? `\n    ${detail}` : ""}`); };

/** Runs in the page: everything in the section that is wider than it may be, or broken where it may not. */
const fits = (part = ".forward") => {
  const bad = [], root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) bad.push(`the page is ${root.scrollWidth} wide on a ${root.clientWidth} screen`);
  const section = document.querySelector(part);
  for (const el of section.querySelectorAll("*")) {
    if (el.closest(".scroll, details:not([open])")) continue; // a table may scroll in its own box
    const b = el.getBoundingClientRect();
    if (b.width && (b.right > root.clientWidth + 1 || b.left < -1)) bad.push(`${el.tagName}.${el.getAttribute("class")} "${el.textContent.slice(0, 40)}" runs from ${b.left | 0} to ${b.right | 0}`);
  }
  // each end of a range is one word: "¥3.6" on one line and "tn" on the next would be two numbers
  for (const el of section.querySelectorAll(".fw-span > span")) if (new Set([...el.getClientRects()].map((b) => Math.round(b.top))).size > 1) bad.push(`"${el.textContent}" is torn over two lines`);
  // words in the plots: inside the picture (Firefox counts the 2 px halo round the letters) and not on top of each other
  for (const svg of section.querySelectorAll(".fw-plot svg, .nc-plot svg")) {
    const box = svg.getBoundingClientRect(), words = [...svg.querySelectorAll("text")].map((t) => [t.textContent, t.getBoundingClientRect()]);
    for (const [text, b] of words) if (b.left < box.left - 2 || b.right > box.right + 2 || b.top < box.top - 2 || b.bottom > box.bottom + 2) bad.push(`"${text}" leaves its plot`);
    words.forEach(([a, x], i) => words.slice(i + 1).forEach(([b, y]) => { if (x.left < y.right - 1 && y.left < x.right - 1 && x.top + 3 < y.bottom - 3 && y.top + 3 < x.bottom - 3) bad.push(`"${a}" lies on "${b}"`); }));
  }
  return bad;
};

async function open(browser, { width = 1280, lang = "en", dark = false, wide = false, code = "7203", stay = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce", locale: lang === "ja" ? "ja-JP" : "en-GB" });
  const errors = [], away = [], asked = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  // the optional forecast file may be missing on purpose
  page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errors.push(m.text()); });
  page.on("request", (r) => { asked.push(new URL(r.url()).pathname.replace(BASE, "")); if (!r.url().startsWith(origin) && !r.url().startsWith("data:")) away.push(r.url()); });
  // a system font a quarter wider than Archivo, as when the page's own does not load (the policy allows no style of ours)
  if (wide) await page.route("**/styles.css", async (r) => r.fulfill({ contentType: "text/css", body: (await readFile(path.join(ROOT, "styles.css"), "utf8")).replace(/--latin:[^;]+;/, '--latin: "DejaVu Sans", Verdana;') }));
  await page.clock.setFixedTime(new Date(`${pastWorld ? PAST.today : TODAY}T09:00:00Z`));
  await page.goto(`${origin}${BASE}#${code}`);
  await page.waitForSelector(".forward");
  if (stay) return { page, errors, away, asked };
  // it is fetched when a reader gets near it; asked again while the page is still drawing itself
  await page.waitForFunction((has) => { document.querySelector(".forward").scrollIntoView(); return !!document.querySelector(has ? ".forward .fw-big, .forward .fw-none a" : ".fw-none a"); }, !!served);
  // the same for the year so far: there once its last line or its reason stands
  await page.waitForFunction(() => { if (!document.querySelector(".nowcast .nc-end")) document.querySelector(".nowcast").scrollIntoView(); return !!document.querySelector(".nowcast .nc-end"); });
  await page.evaluate(() => { dispatchEvent(new Event("resize")); return document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))); });
  return { page, errors, away };
}
const shoot = async (page, name, selector = ".forward") => shots && page.locator(selector).screenshot({ path: path.join(shots, `${name}.png`) });

for (const engine of (process.env.BROWSERS || "chromium,firefox,webkit").split(",")) {
  const browser = await playwright[engine].launch(engine === "chromium" && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  for (const width of [320, 390, 1280]) for (const lang of ["en", "ja"]) for (const dark of [false, true]) for (const wide of [false, true]) {
    if (dark && (wide || engine !== "chromium")) continue; // colours don't move boxes
    const name = [engine, width, lang, dark && "dark", wide && "wide"].filter(Boolean).join("-");
    const { page, errors, away } = await open(browser, { width, lang, dark, wide });
    const bad = await page.evaluate(fits);
    check(`${name}: everything fits, no number is torn`, bad.length === 0, bad.slice(0, 6).join("\n    "));
    const badYear = await page.evaluate(fits, ".nowcast");
    check(`${name}: this year so far: everything fits, no number is torn, no word in a picture lies on another`, badYear.length === 0, badYear.slice(0, 6).join("\n    "));
    check(`${name}: no errors, no request to another site`, !errors.length && !away.length, [...errors, ...away].join("\n    "));
    await shoot(page, name);
    await shoot(page, `${name}-year`, ".nowcast");
    await page.close();
  }

  // the first visit fetches nothing of the section; its button does, and says so when that fails
  {
    const { page: p, asked } = await open(browser, { stay: true });
    await p.waitForTimeout(400);
    const early = asked.filter((f) => /forward|forecasts\.json|nowcast/.test(f));
    let broken = true;
    await p.route("**/data/forecasts.json", (r) => (broken ? r.fulfill({ status: 503, body: "" }) : r.continue()));
    await p.evaluate(() => { globalThis.IntersectionObserver = undefined; document.querySelector(".forward .plain").focus({ preventScroll: true }); });
    await p.keyboard.press("Enter");
    const lost = await p.waitForFunction(() => /didn't load/.test(document.querySelector(".forward").textContent)).then(() => true, () => false);
    broken = false;
    await p.locator(".forward .plain").focus();
    await p.keyboard.press("Enter");
    const got = await p.waitForSelector(".forward .fw-big").then(() => p.evaluate(() => !!document.activeElement.closest(".forward")), () => false);
    check(`${engine}: the forecasts are fetched on demand, a failure is said and can be tried again, and the focus stays`, !early.length && lost && got, JSON.stringify({ early, lost, got }));
    await p.close();
  }

  // the keyboard alone: every number of the section can be reached, opened, closed, and gets the focus back
  const { page } = await open(browser);
  await page.locator(".forward details summary").focus();
  await page.keyboard.press("Enter");
  const numbers = await page.locator(".forward .n").count();
  for (let i = 0; i < numbers; i++) {
    const n = page.locator(".forward .n").nth(i);
    await n.focus();
    await page.keyboard.press("Enter");
    const text = await page.locator("#trace[open]").innerText({ timeout: 2000 }).catch(() => "");
    const said = /S100|SYNTH/.test(text) && !/undefined|NaN/.test(text);
    await page.keyboard.press("Escape");
    const back = await page.evaluate((k) => document.activeElement?.dataset.k === k && !document.querySelector("#trace").open, await n.getAttribute("data-k"));
    if (!said || !back) check(`${engine}: number ${i} opens its source from the keyboard and gets the focus back`, false, text.slice(0, 200));
  }
  check(`${engine}: all ${numbers} numbers of the section open from the keyboard`, numbers > 25);
  await page.locator(".forward .n").first().click();
  if (shots) await page.screenshot({ path: path.join(shots, `${engine}-trace.png`) });
  await page.close();

  for (const [name, file, code, words] of [["no file", null, "7203", /No forecast yet/], ["a company without a forecast", forecasts, "9433", /changed its accounting standard/], ["no operating profit", forecasts, "8058", /doesn't report an operating profit/], ["ranges that failed", failing, "6503", /The middle estimate is ¥[\d.]+tn, without a range.*96 of 160 earlier ones \(60\.0%\).*Below 70% no range is shown/]]) {
    served = file;
    for (const width of [390, 1280]) {
      const { page: p, errors } = await open(browser, { code, width });
      const text = await p.locator(".forward").innerText(), bad = await p.evaluate(fits);
      check(`${engine} ${width}: ${name}: the section says why`, words.test(text) && !bad.length && !errors.length, [text.slice(0, 200), ...bad, ...errors].join("\n    "));
      await shoot(p, `${engine}-${width}-${name.replaceAll(" ", "-")}`);
      await p.close();
    }
    served = forecasts;
  }
  // a damaged file: the figure it spoils says so, nothing throws, and the page still follows the reader
  {
    served = damaged;
    const { page: p, errors } = await open(browser, { code: "7203" });
    const text = await p.locator(".forward").innerText();
    await p.evaluate(() => { location.hash = "#7267"; });
    await p.waitForFunction(() => /Honda/.test(document.querySelector("#h1")?.textContent ?? ""), null, { timeout: 3000 }).catch(() => {});
    await p.locator('#lang button[data-lang="ja"]').click();
    const follows = await p.waitForFunction(() => document.documentElement.lang === "ja" && /来期/.test(document.querySelector(".forward")?.textContent ?? ""), null, { timeout: 3000 }).then(() => true, () => false);
    check(`${engine}: a damaged forecast file: the spoiled figure says so, and the page still follows company and language`, /entry for .* is damaged/.test(text) && !/NaN|undefined|Invalid/.test(text) && follows && !errors.length, [text.slice(0, 300), `follows: ${follows}`, ...errors].join("\n    "));
    await p.close();
    served = forecasts;
  }
  // ---------- this year so far ----------
  const sofar = async (options = {}) => {
    const got = await open(browser, { ...options, stay: true });
    await got.page.waitForFunction(() => { document.querySelector(".nowcast").scrollIntoView(); return !!document.querySelector(".nowcast .nc-end, .nowcast .fw-none"); });
    await got.page.evaluate(() => { dispatchEvent(new Event("resize")); return document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); });
    return got;
  };
  // the first visit fetches nothing of it; its button does, says so when that fails, can be tried again, and the focus stays
  {
    const { page: p, asked } = await open(browser, { stay: true });
    await p.waitForTimeout(400);
    const early = asked.filter((f) => /nowcast/.test(f));
    let broken = true;
    await p.route("**/data/nowcast.json", (r) => (broken ? r.fulfill({ status: 503, body: "" }) : r.continue()));
    await p.evaluate(() => { globalThis.IntersectionObserver = undefined; document.querySelector(".nowcast .plain").focus({ preventScroll: true }); });
    await p.keyboard.press("Enter");
    const lost = await p.waitForFunction(() => /didn't load/.test(document.querySelector(".nowcast").textContent)).then(() => true, () => false);
    broken = false;
    await p.locator(".nowcast .plain").focus();
    await p.keyboard.press("Enter");
    const got = await p.waitForSelector(".nowcast .fw-big").then(() => p.evaluate(() => !!document.activeElement.closest(".nowcast")), () => false);
    const styled = await p.evaluate(() => getComputedStyle(document.querySelector(".nc-boxes")).display === "grid");
    const late = asked.filter((f) => /nowcast/.test(f)).sort().join(" ");
    check(`${engine}: this year so far is fetched on demand (code, words, data, stylesheet), a failure is said and can be tried again, and the focus stays`, !early.length && lost && got && styled && /data\/nowcast\.json.*nowcast\.css.*src\/nowcast\.js.*src\/view\/nowcast\.js.*src\/words-nowcast\.js/.test(late), JSON.stringify({ early, lost, got, styled, late }));
    await p.close();
  }
  // a script of a section that fails to load once is fetched again by the button (some browsers remember a failed import for good)
  for (const [part, script] of [[".forward", "words-forward.js"], [".forward", "src/forward.js"], [".forward", "view/forwardtrace.js"], [".forward", "view/forward.js"], [".nowcast", "view/nowcast.js"], [".nowcast", "words-nowcast.js"], [".nowcast", "src/nowcast.js"]]) {
    const { page: p } = await open(browser, { stay: true });
    undelivered = script;
    await p.waitForFunction((part) => { document.querySelector(part).scrollIntoView(); return /didn't load/.test(document.querySelector(part).textContent); }, part);
    undelivered = null;
    const again = await p.locator(`${part} button.plain`).click({ timeout: 2000 }).then(() => p.waitForSelector(`${part} .fw-big`, { timeout: 4000 })).then(() => true, () => false);
    check(`${engine}: ${part}: after ${script} failed to load once, the button fetches it again`, again);
    await p.close();
  }
  // a download that breaks off half-way is a lost connection, not a damaged file: it can be tried again
  {
    breakOff = true;
    const { page: p } = await open(browser, { stay: true });
    await p.waitForFunction(() => { document.querySelector(".nowcast").scrollIntoView(); return /didn't load|damaged/.test(document.querySelector(".nowcast").textContent); });
    const said = await p.locator(".nowcast .split-main").innerText();
    breakOff = false;
    const again = await p.locator(".nowcast button.plain").click({ timeout: 2000 }).then(() => p.waitForSelector(".nowcast .fw-big", { timeout: 4000 })).then(() => true, () => false);
    check(`${engine}: a download of this year's file that breaks off says so and can be tried again`, /didn't load/.test(said) && again, said);
    await p.close();
  }
  // the keyboard alone: every number of the section can be reached, opened, closed, and gets the focus back
  for (const code of ["7203", "6503"]) {
    const { page: p } = await sofar({ code });
    const numbers = await p.locator(".nowcast .n").count();
    for (let i = 0; i < numbers; i++) {
      const n = p.locator(".nowcast .n").nth(i);
      await n.focus();
      await p.keyboard.press("Enter");
      const text = await p.locator("#trace[open]").innerText({ timeout: 2000 }).catch(() => "");
      const said = /S100|SYNTH/.test(text) && !/undefined|NaN|null/.test(text);
      await p.keyboard.press("Escape");
      const back = await p.evaluate((k) => document.activeElement?.dataset.k === k && !document.querySelector("#trace").open, await n.getAttribute("data-k"));
      if (!said || !back) check(`${engine}: ${code}: this year's number ${i} opens its source from the keyboard and gets the focus back`, false, text.slice(0, 200));
    }
    check(`${engine}: ${code}: all ${numbers} numbers of this year so far open from the keyboard`, numbers >= 8);
    // a range's panel carries its record at that point and the plain sum beside it
    await p.locator('.nowcast .n[data-k="nc-lead"]').click();
    const panel = await p.locator("#trace[open]").innerText();
    check(`${engine}: ${code}: the range's source has its five steps, its record at that point, the plain sum and the report it stands on`, /10 in 100 fall below[\s\S]*held[\s\S]*plain sum[\s\S]*Document SYNTH[\s\S]*13 Nov 2026/.test(panel), panel.slice(0, 300));
    if (shots) await p.screenshot({ path: path.join(shots, `${engine}-year-trace-${code}.png`) });
    await p.close();
  }
  // the accessibility rules (axe), in both languages and themes, with a source panel open as well
  if (axe && engine === "chromium") for (const lang of ["en", "ja"]) for (const dark of [false, true]) for (const code of ["7203", "9433"]) {
    const { page: p } = await sofar({ code, lang, dark });
    await p.evaluate(axe);
    const found = await p.evaluate(audit, ".nowcast");
    if (code === "7203") { await p.locator('.nowcast .n[data-k="nc-lead"]').click(); found.push(...await p.evaluate(audit, "#trace")); }
    check(`${engine}: this year so far, ${code} ${lang}${dark ? " dark" : ""}: no accessibility rule is broken`, !found.length, found.join("\n    "));
    await p.close();
  }
  // every state says what it is, fits, and throws nothing
  const garbage = "{ this is not JSON", other = { ...year, schema: "tokyo-comps/nowcast@9" }, thin = syntheticNowcast(...made, { thin: true }), failingYear = syntheticNowcast(...made, { failing: true });
  const hurt = structuredClone(year);
  delete hurt.companies["7203"].nowcast.revenue.points[1].made;
  hurt.companies["7203"].reports[0].first.ytd = "lost";
  const noStart = syntheticNowcast(...made, { noStart: true }), waiting = Object.keys(year.companies).find((c) => year.companies[c].regime === "" && year.companies[c].missing.some((m) => m.reason === "not_due"));
  for (const [name, file, code, words] of [
    ["no file", null, "7203", /haven't been read and tested yet/], ["a file that is not JSON", garbage, "7203", /file can't be read/], ["a file of another version", other, "7203", /file can't be read/],
    ["a damaged entry", hurt, "7203", /From its filed reports:\s+full-year operating profit[\s\S]*Sales has no range here\.\s+The entry for Toyota in this section's file is damaged/],
    ["too few years", thin, "6503", /No range for the full year[\s\S]*only 156 earlier ranges from 3 fiscal years[\s\S]*This is addition, not a tested forecast/], ["ranges that failed", failingYear, "6503", /held too rarely: 96 of 156 earlier ones \(61\.5%\)/],
    ["no range at the start", noStart, "6503", /Start of the year[\s\S]*No range\.[\s\S]*The start of the year has no range here to compare it with/],
    ["a changed year end", year, "9433", /a moved year end/], ["the annual report is due", year, "7270", /its annual report is due/], ["the year is reported", year, "7269", /is out, so that year is no longer a guess/],
    ["a report that was not found", year, "9432", /After the half-year report\s+not found in EDINET's lists/], ["a company that stopped filing", year, "7267", /has filed nothing with EDINET for a long time/], ["nothing filed yet", year, waiting, /After the half-year report\s+not filed by 30 Nov 2026[\s\S]*No report of this year is in yet, so nothing has narrowed/],
    ["a report filed again", year, "7203", /a later filing states ¥[\d.]+tn/], ["a loss so far", year, "7201", /Reported for the first 6 months:\s+−¥[\d.]+bn[\s\S]*Profit reported so far is not a floor/], ["no operating profit", year, "8058", /reports have no line for operating profit/],
    ["nothing filed yet and no range at the start", noStart, waiting, /No range for the full year[\s\S]*The middle estimate for full-year sales is ¥[\d.]+[tb]n, without a range[\s\S]*this figure has not been compared/]]) {
    servedYear = file;
    for (const width of [320, 1280]) {
      const { page: p, errors, away } = await sofar({ code, width });
      const text = await p.locator(".nowcast").innerText(), bad = await p.evaluate(fits, ".nowcast");
      // the rest of the page does not depend on this file: the section above still has its answer
      const rest = await p.evaluate(() => !!document.querySelector(".pitch, .grid") && !!document.querySelector(".forward .fw-big, .forward .fw-none"));
      const loud = errors.filter((e) => !/nowcast\.json/.test(e)); // the browser itself reports the missing file
      check(`${engine} ${width}: this year so far, ${name}: says so, fits, and the page around it stands`, words.test(text) && !/NaN|undefined|null\b|Invalid/.test(text) && !bad.length && !loud.length && !away.length && rest, [text.slice(0, 300).replace(/\n+/g, " / "), ...bad, ...loud, `rest: ${rest}`].join("\n    "));
      await shoot(p, `${engine}-${width}-year-${name.replaceAll(" ", "-")}`, ".nowcast");
      await p.close();
    }
    servedYear = year;
  }
  // the file the page ships, on the real companies: the middle where no range may be shown, no empty picture, every number opens
  {
    servedYear = JSON.stringify(published);
    for (const [code, words] of [["7203", /Start of the year[\s\S]*middle estimate:\s+¥50\.7tn/], ["8058", /reports have no line for operating profit/], ["9983", /The middle estimate for full-year sales is ¥3\.96tn, without a range/], ["8267", /year to 28 Feb 2027/]]) for (const width of [320, 1280]) {
      const { page: p, errors, away } = await sofar({ code, width });
      const text = await p.locator(".nowcast").innerText(), bad = await p.evaluate(fits, ".nowcast"), numbers = await p.locator(".nowcast .n").count();
      if (width === 320) for (let i = 0; i < numbers; i++) {
        const n = p.locator(".nowcast .n").nth(i);
        await n.focus();
        await p.keyboard.press("Enter");
        const panel = await p.locator("#trace[open]").innerText({ timeout: 2000 }).catch(() => "");
        if (!/Document S100/.test(panel) || /undefined|NaN|null/.test(panel)) bad.push(`number ${i}: ${panel.slice(0, 120)}`);
        await p.keyboard.press("Escape");
        if (await p.evaluate((k) => document.activeElement?.dataset.k !== k, await n.getAttribute("data-k"))) bad.push(`number ${i} does not get the focus back`);
      }
      check(`${engine} ${width}: the published file, ${code}: fits, says no made-up word, and its ${numbers} numbers open`, words.test(text) && numbers >= 4 && !/¥0m|made up|NaN|undefined|null\b/.test(text) && !bad.length && !errors.length && !away.length, [text.slice(0, 300).replace(/\n+/g, " / "), ...bad, ...errors].join("\n    "));
      await shoot(p, `${engine}-${width}-year-published-${code}`, ".nowcast");
      await p.close();
    }
    servedYear = year;
  }
  // three years earlier a year had three quarterly reports and the section four rows: still drawn, still fits
  {
    pastWorld = true; servedYear = yearThen;
    for (const width of [320, 390, 1280]) for (const lang of ["en", "ja"]) for (const [code, words] of [["7203", /After the third-quarter report\s+not filed by 30 Nov 2023|第3四半期の報告後\s*2023年11月30日の時点で未提出/], ["6758", /After the third-quarter report\s+filed 13 Nov 2023\s+now|第3四半期の報告後\s*2023年11月13日提出\s*現在/], ["9432", /After the third-quarter report\s+not found in EDINET's lists|EDINETの一覧に見つからない/]]) {
      if (code !== "7203" && lang === "ja" && width !== 320) continue;
      const { page: p, errors, away } = await sofar({ code, width, lang });
      const text = await p.locator(".nowcast").innerText(), bad = await p.evaluate(fits, ".nowcast"), rows = await p.locator(".nowcast .nc-box").first().locator(".nc-points > li").count();
      check(`${engine} ${width} ${lang}: a year with quarterly reports (${code}): four rows, says where it stands, fits`, rows === 4 && words.test(text) && !/NaN|undefined|null\b/.test(text) && !bad.length && !errors.length && !away.length, [`rows: ${rows}`, text.slice(0, 200).replace(/\n+/g, " / "), ...bad, ...errors].join("\n    "));
      await shoot(p, `${engine}-${width}-${lang}-year-then-${code}`, ".nowcast");
      await p.close();
    }
    pastWorld = false; servedYear = year;
  }
  // a file that is not JSON: the page still follows the reader to another company and language, and says the same there
  {
    servedYear = garbage;
    const { page: p, errors } = await sofar({ code: "7203" });
    await p.evaluate(() => { location.hash = "#7267"; });
    await p.waitForFunction(() => /Honda/.test(document.querySelector("#h1")?.textContent ?? ""), null, { timeout: 3000 }).catch(() => {});
    await p.locator('#lang button[data-lang="ja"]').click();
    const follows = await p.waitForFunction(() => document.documentElement.lang === "ja" && /読み取れません/.test(document.querySelector(".nowcast")?.textContent ?? "") && /来期/.test(document.querySelector(".forward")?.textContent ?? ""), null, { timeout: 3000 }).then(() => true, () => false);
    check(`${engine}: a nowcast file that is not JSON: the page still follows company and language, and nothing throws`, follows && !errors.length, [`follows: ${follows}`, ...errors].join("\n    "));
    await p.close();
    servedYear = year;
  }
  await browser.close();
}
server.close();
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed}/${results.length} browser checks passed`);
process.exit(failed ? 1 : 0);
