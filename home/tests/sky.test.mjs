// "The sky at half-year": every star stands where its reports put it, and every star can be reached.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { readSky, summary, quantile, change, view, hold, place, nearest, toward, along, marks, find, radius, FROM, TO, MOST } from "../sky/sky.js";
import { WORDS } from "../sky/words.js";
import { TEXT } from "../sky/text.mjs";
import { sky, YEARS, FIRST, OPEN, facts } from "../sky/page.mjs";

const text = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8"), json = (p) => JSON.parse(text(p)), PAGES = ["home/sky/index.html", "home/sky/ja.html"];
const pad = { left: 36, right: 84, top: 44, bottom: 60 }, whole = view(1280, 650, pad, hold({ x: 0.07, y: 0.07, zoom: 1 }));

test("each finished star is a case of the second study, and each open one a locked forecast", () => {
  const cases = json("home/cases.json"), year = (end) => +end.slice(0, 4) - (+end.slice(5, 7) < 4 ? 1 : 0); let n = 0;
  for (const [code, end, lastHalf, lastFull, half, full] of cases.cases) {
    const s = sky.years[year(end)].find((x) => sky.companies[x.i].code === code); n += 1;
    assert.ok(Math.abs(change(s.x) - (half / lastHalf - 1)) < 0.0006 * (half / lastHalf), `${code} ${end}`); assert.ok(Math.abs(change(s.y) - (full / lastFull - 1)) < 0.0006 * (full / lastFull), `${code} ${end}`);
  }
  assert.equal(n, facts.cases); assert.equal(YEARS.filter((y) => y !== OPEN).reduce((k, y) => k + sky.years[y].length, 0), n);
  const contest = json("home/company/contest.json");
  for (const s of sky.years[OPEN]) { const c = contest.companies.find((x) => x.code === sky.companies[s.i].code); assert.ok(Math.abs(s.y - Math.log(c.R.model[9] / c.R.last)) < 0.0011, c.code); assert.equal(c.set, "evidence"); }
  // three companies restated their last first half by more than 1%: no star, by the same rule as in finished years
  const drawn = new Set(sky.years[OPEN].map((s) => sky.companies[s.i].code)); assert.deepEqual(contest.companies.filter((c) => c.set === "evidence" && !drawn.has(c.code)).map((c) => c.code), ["2914", "7550", "9433"]); assert.equal(sky.test, false); assert.match(text("home/sky/page.mjs"), /if \(sky\.test\) throw/);
});

test("what the pages say about the year is what its stars say", () => {
  const s = summary(sky.years[FIRST]), all = sky.years[FIRST].map((x) => x.y - x.x), inside = all.filter((d) => d >= s.low - 1e-9 && d <= s.high + 1e-9).length / all.length;
  assert.ok(inside > 0.78 && inside < 0.83); assert.equal(quantile([3, 1, 2], 0.5), 2); assert.equal(quantile([1, 2], 0.5), 1.5);
  for (const [p, lang] of [[PAGES[0], "en"], [PAGES[1], "ja"]]) { assert.ok(text(p).includes(WORDS[lang].sky(s))); assert.ok(text(p).includes(WORDS[lang].band(s))); }
  // the sentence about the drift: from fiscal 2020 to 2021 the middle moves up on both sides
  const [a, b] = [2020, 2021].map((y) => summary(sky.years[y])); assert.ok(b.x - a.x > 0.1 && b.y - a.y > 0.1);
  assert.equal(facts.few, 2021); assert.match(text(PAGES[0]), /Fiscal 2021 has the fewest/);
});

test("the open year's stars scatter less than any finished year's, as the page warns", () => {
  const wide = (y) => { const s = summary(sky.years[y]); return s.high - s.low; };
  for (const y of YEARS) if (y !== OPEN) assert.ok(wide(OPEN) < wide(y), String(y));
});

test("Page Down goes through every star, and the arrow keys through nearly all, never the wrong way", () => {
  for (const y of [2020, 2025, OPEN]) {
    const stars = sky.years[y], ways = [[1, 0], [-1, 0], [0, 1], [0, -1]], next = new Map(stars.map((s) => [s.i, ways.map((d) => toward(stars, s, whole, d)?.i).filter((i) => i !== undefined)]));
    const seen = new Set([stars[0].i]), todo = [stars[0].i]; while (todo.length) for (const i of next.get(todo.pop())) if (!seen.has(i)) { seen.add(i); todo.push(i); }
    assert.ok(seen.size >= 0.97 * stars.length, `${y}: ${seen.size} of ${stars.length}`);
    for (const s of stars) for (const [dx, dy] of ways) { const t = toward(stars, s, whole, [dx, dy]); if (t) { const a = place(s, whole), b = place(t, whole); assert.ok((b.px - a.px) * dx + (b.py - a.py) * dy >= 0); } }
    let s = stars[0]; const all = new Set(); for (let k = 0; k < stars.length; k += 1) { all.add(s.i); s = along(stars, s, 1); }
    assert.equal(all.size, stars.length); assert.equal(s.i, stars[0].i); assert.equal(along(stars, along(stars, s, 1), -1).i, s.i);
  }
});

test("a finger finds the nearest star, and the picture never loses the sky", () => {
  for (const s of sky.years[FIRST].slice(0, 40)) { const p = place(s, whole), hit = nearest(sky.years[FIRST], whole, p.px, p.py), q = place(hit, whole); assert.ok(Math.hypot(q.px - p.px, q.py - p.py) < 1e-9); assert.ok(p.px >= pad.left - 8 && p.px <= 1280 - pad.right + 8); }
  assert.equal(nearest(sky.years[FIRST], whole, 200, 60), null);
  assert.deepEqual(hold({ x: 9, y: -9, zoom: 0.1 }), { x: (FROM + TO) / 2, y: (FROM + TO) / 2, zoom: 1 }); assert.equal(hold({ x: 0, y: 0, zoom: 99 }).zoom, MOST);
  for (const zoom of [1, 3, MOST]) { const v = view(800, 500, pad, { x: 0.05, y: 0.02, zoom }); assert.ok(Math.abs(v.x(v.X(0.03)) - 0.03) < 1e-9 && Math.abs(v.y(v.Y(-0.01)) + 0.01) < 1e-9); const seen = marks(v.x(pad.left), v.x(800 - pad.right)); assert.ok(seen.length >= 2 && seen.length <= 16, `${zoom}: ${seen}`); assert.ok(seen.every((p, i) => !i || p > seen[i - 1])); }
  assert.ok(radius(6, 100) > radius(4, 100) && radius(5, 3800) < radius(5, 120));
});

test("a company is found by its name in either language, by its code, and by full-width letters", () => {
  const names = (q) => find(sky.companies, q).map((c) => c.code);
  assert.deepEqual(names("McDonald’s"), ["2702"], "the apostrophe a phone types");
  assert.equal(names("toyota m")[0], "7203"); assert.equal(names("トヨタ自")[0], "7203"); assert.equal(names("7203")[0], "7203"); assert.equal(names("７２０３")[0], "7203"); assert.deepEqual(names("  "), []); assert.deepEqual(names("zzzz"), []);
});

test("both languages say the same; the files stay light", () => {
  const shape = (v) => (typeof v === "function" ? "f" : Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v), f = { ...facts, missing: "" };
  assert.deepEqual(shape(WORDS.en), shape(WORDS.ja)); assert.deepEqual(shape(TEXT.en(f)), shape(TEXT.ja(f)));
  assert.ok(gzipSync(text(PAGES[0])).length < 12_000); assert.ok(gzipSync(text("home/sky/sky.json")).length < 300_000);
  for (const file of ["sky.js", "page.js", "words.js"]) assert.doesNotMatch(text(`home/sky/${file}`), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|https?:\/\/(?!www\.w3\.org)|setAttribute\("style"/, file);
  assert.throws(() => readSky({ schema: "x" }));
});
