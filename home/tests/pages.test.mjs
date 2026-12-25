// The pages as files: what build.mjs writes, what they may ask for, how much they weigh, and what they claim.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { PAGES, PREFIX, FACTS, TYPICAL } from "../build.mjs";
import { TEXT, LOCKED } from "../text.mjs";
import { WORDS } from "../words.js";

const at = (p) => new URL(`../../${p}`, import.meta.url), read = (p) => readFileSync(at(p)), text = (p) => read(p).toString("utf8");
const front = ["index.html", "home/ja.html"], all = Object.keys(PAGES), js = readdirSync(at("home/")).filter((f) => f.endsWith(".js")).map((f) => `home/${f}`);

test("the committed pages are what build.mjs writes", () => { for (const p of all) assert.equal(text(p), PAGES[p](), p); });

test("nothing is asked of another site, nothing is inline, and every link of ours leads to a file", () => {
  for (const p of all) {
    const html = text(p), policy = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
    assert.match(policy, /^default-src 'none'; script-src 'self'; style-src 'self';/); assert.doesNotMatch(policy, /unsafe|https?:|\*/);
    assert.doesNotMatch(html, /<style|\sstyle=|\son[a-z]+=|<script(?![^>]* src=)|javascript:/, p);
    for (const [whole, tag] of html.matchAll(/<(\w+)[^>]*>/g)) for (const [, attr, url] of whole.matchAll(/ (href|src)="([^"]*)"/g)) {
      if (/^https:/.test(url)) { assert.ok(tag === "a" || (tag === "link" && /rel="(canonical|alternate)"/.test(whole)), `${p}: ${tag} ${attr} ${url}`); continue; }
      if (url.startsWith("#")) { assert.ok(html.includes(`id="${url.slice(1)}"`), url); continue; }
      const clean = url.replace(/[?#].*$/, "");
      if (p === "404.html") assert.ok(clean.startsWith(PREFIX), `${url}: a missing page can be at any depth`); else assert.ok(!clean.startsWith("/"), `${p}: ${url} would break under another address`);
      const file = p === "404.html" ? clean.slice(PREFIX.length) : path.posix.join(path.posix.dirname(p), clean);
      assert.ok(existsSync(at(file === "" || file.endsWith("/") || file === "." || file === "./" ? path.posix.join(file, "index.html") : file)), `${p}: ${url}`);
    }
  }
  for (const f of js) assert.doesNotMatch(text(f), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|https?:\/\/(?!www\.w3\.org)|setAttribute\("style"/, f);
  assert.doesNotMatch(text("home/home.css"), /@import|url\("?(https?:|\/\/|data:)/);
});

test("a first visit to the front page is under 100 KB, the case file and the typeface with it", () => {
  const gz = (f) => gzipSync(read(f), { level: 9 }).length, seen = new Set(["home/js.js", "home/front-page.js"]);
  for (const f of seen) for (const [, m] of text(f).matchAll(/(?:from|import) "\.\/([^"]+)"/g)) seen.add(`home/${m}`);
  for (const page of front) {
    const parts = { html: gz(page), css: gz("home/home.css"), icon: gz("home/icon.svg"), js: [...seen].reduce((n, f) => n + gz(f), 0), cases: gz("home/cases.json"), font: read("tokyo-comps/fonts/archivo.woff2").length };
    const sum = Object.values(parts).reduce((a, b) => a + b, 0);
    assert.ok(sum < 100_000, `${page}: ${sum} ${JSON.stringify(parts)}`);
  }
  assert.ok(read("home/share.png").length < 200_000);
});

test("both languages say the same things", () => {
  const shape = (v) => (typeof v === "function" ? "f" : Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v);
  assert.deepEqual(shape(WORDS.en), shape(WORDS.ja));
  for (const k of ["front", "game"]) assert.deepEqual(shape(TEXT.en[k](FACTS)), shape(TEXT.ja[k](FACTS)));
  const numbers = (s) => [...s.replace(/<[^>]+>/g, " ").matchAll(/\d[\d,.]*\d|\d/g)].map((m) => m[0]).filter((n) => n.length > 2).sort();
  for (const [e, j] of [front, ["home/play.html", "home/play.ja.html"]]) {
    const body = (p) => numbers(text(p).split("<main")[1].split("</main>")[0].replace(/<svg.*?<\/svg>/gs, "")).filter((n) => !/^[\d.]+$/.test(n) || +n > 100);
    const en = new Set(body(e)), ja = new Set(body(j));
    for (const n of en) if (!/^20\d\d$/.test(n) && n !== "21.6" && n !== "19.6") assert.ok(ja.has(n), `${n} is on ${e} and not on ${j}`);
  }
});

test("what the front page claims is what the papers say", () => {
  const html = text("index.html"), first = text("tokyo-comps/docs/RESEARCH.md"), second = text("tokyo-comps/docs/NOWCAST.md"), readme = text("README.md");
  assert.match(html, />942</); assert.match(first, /\*\*942\*\*|942 scored forecasts/);
  assert.match(html, />825</); assert.match(second, /825 scored forecasts, 136 companies, 7 cohorts/);
  assert.match(first, /both registered verdicts are "no clear\s+difference"/); assert.match(second, /Both registered verdicts are \*\*"no clear difference"\*\*/);
  assert.match(html, /23% smaller/); assert.match(readme, /Dividing by the usual share of the year made the error 23% smaller at the half year/);
  assert.match(html, /about 7 times in 10, where 8 was the aim/); assert.match(readme, /about 7 times in 10, where 8 was the aim/);
  assert.equal(FACTS.companies, 136); assert.match(readme, new RegExp(FACTS.annual.toLocaleString("en-US"))); assert.match(readme, new RegExp(FACTS.inyear.toLocaleString("en-US")));
  for (const p of all.slice(0, 4)) {
    const words = text(p).replace(/<[^>]+>/g, " ");
    assert.match(words, /not affiliated with or endorsed by Marvel|Marvelとは提携も承認もありません/); assert.match(words, /investment advice|投資の助言ではありません/); assert.match(words, /Nobody outside the project has reviewed|外の人による査読を受けていません/);
    assert.doesNotMatch(words, /independent|undervalued|outperform|\bAI\b|cutting-edge|powerful/i);
  }
});

test("the front page says 'locked' only when something is, and with the right day", () => {
  if (LOCKED) assert.equal(JSON.parse(text("tokyo-comps/arena/record/2026/lock.json")).locked_on, LOCKED);
  else assert.doesNotMatch(text("index.html"), /They were written into this repository/);
  assert.match(text("index.html"), /One year cannot settle it/);
});

test("the still picture is the middle case, not a chosen one", () => {
  const miss = (r) => Math.abs(r.sum - r.full);
  assert.ok(miss(TYPICAL) > 3 && miss(TYPICAL) < 5, `${miss(TYPICAL)}`);
  assert.match(text("index.html"), new RegExp(TYPICAL.name.en));
});

test("the 404 page knows the address the site is served at", () => {
  assert.equal(PREFIX, "/Scott-Summers/");
  assert.match(text("index.html"), new RegExp(`rel="canonical" href="https://hiroyukisen.com${PREFIX}"`));
});
