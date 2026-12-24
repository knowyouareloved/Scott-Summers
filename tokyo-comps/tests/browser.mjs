// The page in real browsers: `node tests/browser.mjs` (not part of `node --test`).
//
// Needs Playwright, which is not a dependency of this project:
//   npm install --no-save playwright && npx playwright install chromium firefox webkit
//   PLAYWRIGHT=/path/to/node_modules/playwright   use one that is somewhere else
//   BROWSERS=chromium                             fewer engines
//   SHOTS=dir                                     also save every state as a picture
//
// The forecasts here are SYNTHETIC (tests/fixtures/forecasts.mjs), handed to the page in place of
// data/forecasts.json. Checked, in English and Japanese, light and dark, at 320, 390 and 1280 px, and
// once more in a font a quarter wider than the page's own: nothing runs off the page or over its
// box, no number is torn from its unit, everything can be reached and opened from the keyboard, and
// the page asks no other site for anything.
import http from "node:http";
import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { syntheticForecasts } from "./fixtures/forecasts.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), BASE = "/tokyo-comps/";
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require(process.env.PLAYWRIGHT || "playwright"); } catch { console.error("browser test: Playwright is not installed (see the top of this file)"); process.exit(1); }

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png" };
const json = async (f) => JSON.parse(await readFile(path.join(ROOT, "data", f), "utf8"));
const made = [await json("universe.json"), await json("comps.json")], forecasts = syntheticForecasts(...made), failing = syntheticForecasts(...made, { failing: true });
// a file that parses but is damaged: one year of Toyota's profit has lost its date
const damaged = structuredClone(forecasts);
delete damaged.companies["7203"].forecasts.operating_income.horizons[0].fy_end;
let served = forecasts; // null: the file does not exist
const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://x"), send = (code, body, type = "text/plain") => { res.writeHead(code, { "content-type": type }); res.end(body); };
  if (!pathname.startsWith(BASE)) return send(404, "");
  const rel = pathname.slice(BASE.length) || "index.html", file = path.resolve(ROOT, rel);
  if (rel === "data/forecasts.json") return served ? send(200, JSON.stringify(served), TYPES[".json"]) : send(404, "");
  if (!file.startsWith(ROOT)) return send(404, "");
  try { send(200, await readFile(file), TYPES[path.extname(file)] ?? "application/octet-stream"); } catch { send(404, ""); }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`, shots = process.env.SHOTS && path.resolve(process.env.SHOTS);
if (shots) await mkdir(shots, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => { results.push(!!ok); if (!ok || process.env.VERBOSE) console.log(`${ok ? "✓" : "✗"} ${name}${!ok && detail ? `\n    ${detail}` : ""}`); };

/** Runs in the page: everything in the section that is wider than it may be, or broken where it may not. */
const fits = () => {
  const bad = [], root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) bad.push(`the page is ${root.scrollWidth} wide on a ${root.clientWidth} screen`);
  const section = document.querySelector(".forward");
  for (const el of section.querySelectorAll("*")) {
    if (el.closest(".scroll, details:not([open])")) continue; // a table may scroll in its own box
    const b = el.getBoundingClientRect();
    if (b.width && (b.right > root.clientWidth + 1 || b.left < -1)) bad.push(`${el.tagName}.${el.getAttribute("class")} "${el.textContent.slice(0, 40)}" runs from ${b.left | 0} to ${b.right | 0}`);
  }
  // each end of a range is one word: "¥3.6" on one line and "tn" on the next would be two numbers
  for (const el of section.querySelectorAll(".fw-span > span")) if (new Set([...el.getClientRects()].map((b) => Math.round(b.top))).size > 1) bad.push(`"${el.textContent}" is torn over two lines`);
  // words in the plots: inside the picture (Firefox counts the 2 px halo round the letters) and not on top of each other
  for (const svg of section.querySelectorAll(".fw-plot svg")) {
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
  await page.goto(`${origin}${BASE}#${code}`);
  await page.waitForSelector(".forward");
  if (stay) return { page, errors, away, asked };
  // it is fetched when a reader gets near it; asked again while the page is still drawing itself
  await page.waitForFunction((has) => { document.querySelector(".forward").scrollIntoView(); return !!document.querySelector(has ? ".forward .fw-big, .forward .fw-none a" : ".fw-none a"); }, !!served);
  await page.evaluate(() => { dispatchEvent(new Event("resize")); return document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))); });
  return { page, errors, away };
}
const shoot = async (page, name, selector = ".forward") => shots && page.locator(selector).screenshot({ path: path.join(shots, `${name}.png`) });

for (const engine of (process.env.BROWSERS || "chromium,firefox,webkit").split(",")) {
  const browser = await playwright[engine].launch();
  for (const width of [320, 390, 1280]) for (const lang of ["en", "ja"]) for (const dark of [false, true]) for (const wide of [false, true]) {
    if (dark && (wide || engine !== "chromium")) continue; // colours don't move boxes
    const name = [engine, width, lang, dark && "dark", wide && "wide"].filter(Boolean).join("-");
    const { page, errors, away } = await open(browser, { width, lang, dark, wide });
    const bad = await page.evaluate(fits);
    check(`${name}: everything fits, no number is torn`, bad.length === 0, bad.slice(0, 6).join("\n    "));
    check(`${name}: no errors, no request to another site`, !errors.length && !away.length, [...errors, ...away].join("\n    "));
    await shoot(page, name);
    await page.close();
  }

  // the first visit fetches nothing of the section; its button does, and says so when that fails
  {
    const { page: p, asked } = await open(browser, { stay: true });
    await p.waitForTimeout(400);
    const early = asked.filter((f) => /forward|forecasts\.json/.test(f));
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
  await browser.close();
}
server.close();
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed}/${results.length} browser checks passed`);
process.exit(failed ? 1 : 0);
