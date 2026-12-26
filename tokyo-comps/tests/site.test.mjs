// The page has no build step, so nothing else would notice a broken link, a
// request to someone else's server or a page that has grown too heavy.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build } from "../tools/static.mjs";

const ROOT = new URL("../", import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT));
const text = (f) => read(f).toString("utf8");
const html = text("index.html"), css = text("styles.css");

/** app.js and everything it imports, however deep; with `later`, also what is fetched on demand. */
function modules(later, file = "app.js", seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const m of text(file).matchAll(later ? /(?:from|import)[\s(]+"(\.[^"]+)"/g : /(?:from|import)\s+"(\.[^"]+)"/g)) modules(later, new URL(m[1], new URL(file, "file:///")).pathname.slice(1), seen);
  return seen;
}
const first = [...modules(false)], js = [...modules(true)];

test("every local file the page names exists, and nothing is loaded from elsewhere", () => {
  const loaded = [...html.matchAll(/<(?:link|script|img)[^>]*?(?:href|src)="([^"]+)"[^>]*>/g)].filter((m) => !/rel="canonical"/.test(m[0])).map((m) => m[1]);
  for (const ref of loaded.filter((r) => !r.startsWith("data:"))) {
    assert.ok(!/^(https?:)?\/\//.test(ref) && !ref.startsWith("/"), `${ref} is not in this folder`); // the site lives under /tokyo-comps/
    assert.ok(existsSync(new URL(ref, ROOT)), ref);
  }
  for (const m of css.matchAll(/url\("?([^")]+)"?\)/g)) assert.ok(existsSync(new URL(m[1], ROOT)), m[1]);
  assert.ok(existsSync(new URL("fonts/OFL.txt", ROOT)), "the font's licence travels with it");
  for (const f of js) assert.doesNotMatch(text(f), /fetch\(\s*["'`]https?:/, f);
});

test("the security policy allows only this site, and no inline script slips past it", () => {
  const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(policy, /default-src 'self'/);
  assert.doesNotMatch(policy, /unsafe|https:|\*/);
  for (const m of html.matchAll(/<script([^>]*)>([^<]*)<\/script>/g)) assert.ok(/src=/.test(m[1]) && !m[2].trim(), m[0]);
  assert.doesNotMatch(html, /\sstyle="|\son[a-z]+="/);
});

test("data can't become markup: nothing writes HTML from a string", () => {
  for (const f of js) assert.doesNotMatch(text(f), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|\beval\(|new Function/, f);
});

test("a section fetched on demand waits for every script it brings, so a lost one can be asked for again", () => {
  const lists = [...text("src/view/ahead.js").matchAll(/code\(\[([^\]]+)\], \(\) => import\("\.\/([^"]+)"\)/g)];
  assert.equal(lists.length, 3);
  for (const [, names, entry] of lists) {
    const named = [...names.matchAll(/"([^"]+)"/g)].map((n) => `src/${n[1]}.js`);
    assert.deepEqual(named.sort(), [...modules(false, `src/view/${entry}`)].filter((f) => !first.includes(f)).sort(), entry);
  }
});

test("a first visit stays light: page under 130 KB compressed, data under 60 KB", () => {
  const gz = (f) => gzipSync(read(f), { level: 9 }).length;
  const parts = { html: gz("index.html"), css: gz("styles.css"), js: first.concat("theme.js").reduce((n, f) => n + gz(f), 0), font: read("fonts/archivo.woff2").length };
  const page = Object.values(parts).reduce((x, y) => x + y, 0);
  assert.ok(page < 130_000, `${page} bytes: ${JSON.stringify(parts)}`);
  // what a reader who scrolls to the forecasts adds, once; and it must really come later
  const later = js.filter((f) => !first.includes(f));
  const year = ["src/nowcast.js", "src/view/nowcast.js", "src/words-nowcast.js", "src/yen.js"], locked = ["src/record.js", "src/view/record.js", "src/words-record.js"], next = later.filter((f) => !year.includes(f) && !locked.includes(f));
  assert.deepEqual(next.sort(), ["src/forward.js", "src/view/forward.js", "src/view/forwardtrace.js", "src/words-forward.js"]);
  assert.ok(next.reduce((n, f) => n + gz(f), 0) < 18_000);
  // and what "This year so far" adds, once, for a reader who gets to it: its code, words and stylesheet
  assert.deepEqual(later.filter((f) => year.includes(f)).sort(), year);
  assert.ok(year.concat("nowcast.css").reduce((n, f) => n + gz(f), 0) < 25_500);
  // and "On the record", for a reader who gets to that
  assert.deepEqual(later.filter((f) => locked.includes(f)).sort(), locked);
  assert.ok(locked.concat("record.css").reduce((n, f) => n + gz(f), 0) < 10_500);
  assert.doesNotMatch(html, /nowcast|record\.(js|css)/, "nothing of them is asked for by the page itself");
  for (const f of ["nowcast.css", "record.css"]) {
    assert.ok(text("src/view/ahead.js").includes(`sheet("${f}")`), f);
    for (const m of text(f).matchAll(/var\(--([\w-]+)\)/g)) assert.match(css, new RegExp(`--${m[1]}:`), `${f} uses a colour the page defines: ${m[1]}`);
    assert.doesNotMatch(text(f), /#[0-9a-f]{3,6}\b|url\(/i, "no colour of its own, nothing fetched");
  }
  // counted apart, because the monthly refresh changes it and more companies are coming
  assert.ok(gz("data/universe.json") + gz("data/comps.json") < 60_000);
});

test("the page without JavaScript is up to date with the data", () => {
  assert.equal(text("data/static.html"), build(), "run: node tools/static.mjs");
  assert.doesNotMatch(build(), /<script|NaN|undefined|null/);
});

test("phones, screen readers, link previews", () => {
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1"/);
  assert.equal([...html.matchAll(/<h1/g)].length, 1);
  assert.match(html, /<main id="app"/);
  assert.match(html, /<noscript>[\s\S]*data\/static\.html[\s\S]*<\/noscript>/);
  assert.match(html, /property="og:image" content="https:\/\/hiroyukisen\.com\/Scott-Summers\/tokyo-comps\/share\.png"/);
  const png = read("share.png"); // drawn by tools/share.html
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  assert.ok(png.length < 200_000);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /:focus-visible/);
});

// ---------- contrast (WCAG 2.2), for both themes ----------
const vars = (selector) => Object.fromEntries([...css.slice(css.indexOf(selector)).split("}")[0].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("text has 4.5:1 and marks have 3:1 in both themes", () => {
  const light = vars(":root {"), dark = { ...light, ...vars(':root[data-theme="dark"]') };
  for (const [name, c] of [["light", light], ["dark", dark]]) {
    const need = (a, b, min) => assert.ok(contrast(c[a], c[b]) >= min, `${name}: ${a} on ${b} is ${contrast(c[a], c[b]).toFixed(2)}`);
    for (const [a, b] of [["ink", "paper"], ["muted", "paper"], ["link", "paper"], ["ink", "panel"], ["muted", "panel"], ["on-today", "today"], ["chalk", "pitch"], ["chalk", "pitch-2"], ["chalk-2", "pitch"], ["chalk-2", "pitch-2"]]) need(a, b, 4.5);
    for (const [a, b] of [["green", "paper"], ["red", "paper"], ["today", "pitch"], ["today", "pitch-2"]]) need(a, b, 3);
  }
});

test("the browser test refuses to run without the accessibility rules it was told to use (AXE, as CI sets it)", () => {
  const nothing = fileURLToPath(new URL("package.json", ROOT)); // stands in for Playwright: it is never reached
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("tests/browser.mjs", ROOT))], { env: { ...process.env, PLAYWRIGHT: nothing, AXE: "/no/such/axe.min.js" }, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /AXE names a file that can't be read/);
});
