// The pages as files: what build.mjs writes, what they may ask for, how much they weigh, and what they claim.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { PAGES, PREFIX, FACTS, TYPICAL, SHAPES } from "../build.mjs";
import { TEXT, TOUR, LOCKED } from "../text.mjs";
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
      if (/^#\d\w{3}\//.test(url)) { assert.match(p, /^home\/trace\//); continue; } // the address of a figure: trace.test.mjs follows it
      if (/^#(E\d{5}|sql%3D.+)$/.test(url)) { assert.match(p, /^home\/warehouse\//); continue; } // a company or a query: browser-warehouse.mjs follows both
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
  for (const f of ["share", "share-sky", "share-company", "share-tide"]) assert.ok(read(`home/${f}.png`).length < 200_000);
});

test("every page of the tour says where one is and what comes next, under the same names everywhere", () => {
  const file = (url) => (url.endsWith("/") ? `${url}index.html` : url);
  for (const [k, lang] of [[1, "en"], [2, "ja"]]) {
    const { names } = TEXT[lang].tour(FACTS); assert.deepEqual(Object.keys(names), TOUR.map(([id]) => id));
    assert.deepEqual(all.filter((p) => p !== "404.html" && !front.includes(p) && text(p).startsWith(`<html lang="${lang}"`, text(p).indexOf("<html"))).sort(), TOUR.map((x) => file(x[k])).sort());
    TOUR.forEach((x, i) => {
      const html = text(file(x[k])), way = html.split('id="pages"')[1].split("</nav>")[0], next = TOUR[i + 1];
      assert.ok(html.includes(`<p class="tagline">${names[x[0]]}</p>`), x[0]); assert.match(way, new RegExp(`aria-current="page">${names[x[0]].replace("?", "\\?")}<`));
      if (next) assert.match(way.split("</a>")[0], new RegExp(`${names[next[0]].replace("?", "\\?")}$`));
      const shown = html.match(/og:image" content="[^"]*\/(home\/[\w-]+\.png)"/)[1]; assert.ok(existsSync(at(shown)), shown);
    });
    const page = text(front[k - 1]); for (const name of Object.values(names)) assert.ok(page.includes(`>${name}</a></h3>`), `${name} is not on ${front[k - 1]}`);
  }
});

test("both languages say the same things", () => {
  const shape = (v) => (typeof v === "function" ? "f" : Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v);
  assert.deepEqual(shape(WORDS.en), shape(WORDS.ja));
  const given = { ...FACTS, n: 136, first: { name: "x", half: "39", q: [1, 2, 3, 4] }, middle: "5", under: 1 };
  for (const k of ["front", "game", "shape"]) assert.deepEqual(shape(TEXT.en[k](given)), shape(TEXT.ja[k](given)));
  const numbers = (s) => [...s.replace(/<[^>]+>/g, " ").matchAll(/\d[\d,.]*\d|\d/g)].map((m) => m[0]).filter((n) => n.length > 2).sort();
  for (const [e, j] of [front, ["home/play.html", "home/play.ja.html"]]) {
    const body = (p) => numbers(text(p).split("<main")[1].split("</main>")[0].replace(/<svg.*?<\/svg>/gs, "").replace(/¥[\d.,]+[a-z]*|[\d.,]+[兆億]円/g, "")).filter((n) => !/^[\d.]+$/.test(n) || +n > 100);
    const en = new Set(body(e)), ja = new Set(body(j));
    for (const n of en) if (!/^20\d\d$/.test(n)) assert.ok(ja.has(n), `${n} is on ${e} and not on ${j}`);
  }
});

test("what the front page claims is what the papers say", () => {
  const html = text("index.html"), first = text("tokyo-comps/docs/RESEARCH.md"), second = text("tokyo-comps/docs/NOWCAST.md"), readme = text("README.md");
  assert.match(html, />942</); assert.match(first, /\*\*942\*\*|942 scored forecasts/);
  assert.match(html, />825</); assert.match(second, /825 scored forecasts, 136 companies, 7 cohorts/);
  assert.match(first, /both registered verdicts are "no clear\s+difference"/); assert.match(second, /Both registered verdicts are \*\*"no clear difference"\*\*/);
  assert.match(html, /23% smaller/); assert.match(readme, /divided by its usual share of the year\. For sales its error was 23% smaller than the plain sum's/);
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

test("the shape of a year: shares that add up, and the ones the study's own-share rule used", () => {
  assert.equal(SHAPES.length, 136); assert.ok(SHAPES.every((c, i) => !i || c.mean >= SHAPES[i - 1].mean));
  for (const c of SHAPES) { if (c.quarters) assert.ok(Math.abs(c.quarters.reduce((a, b) => a + b, 0) - 100) <= 0.21, c.code); assert.ok(c.low > 0 && c.high < 100 && c.years <= 11, c.code); }
  // the game's cases carry the usual share known on the day: this year's first half over the own-share rule's figure
  const cases = JSON.parse(text("home/cases.json")).cases; let same = 0, all = 0;
  for (const [code, fy, , , half, , own] of cases) { const before = SHAPES.find((c) => c.code === code).half.filter(([y]) => y < fy).map((x) => x[1]); all += 1; if (Math.abs((100 * half) / own - before.reduce((a, b) => a + b, 0) / before.length) < 0.15) same += 1; }
  assert.ok(same / all > 0.9, `${same} of ${all}`); // the rest: a later amendment or a year reported anew
  assert.equal(Math.round(SHAPES[0].mean), 39); assert.match(text("home/shape.html"), /On average 39% of the year's sales were in by the half year, and 41% came in the third quarter alone, October to December/);
  assert.ok(gzipSync(read("home/shape.html"), { level: 9 }).length < 30_000);
});

test("the 404 page knows the address the site is served at", () => {
  assert.equal(PREFIX, "/Scott-Summers/");
  assert.match(text("index.html"), new RegExp(`rel="canonical" href="https://hiroyukisen.com${PREFIX}"`));
});
