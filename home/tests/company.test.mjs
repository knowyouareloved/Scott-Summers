// "Who is closer?": the numbers are the locked ones, the ruler is cut where it should be, and the page claims nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, cpSync, symlinkSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { readContest, voices, closest, distance, score, grounds, reach, ticks, apart, pointOf } from "../company/contest.js";
import { WORDS, when, yen } from "../company/words.js";
import { TEXT } from "../company/text.mjs";
import { contest, ORDER, facts, span } from "../company/page.mjs";

const at = (p) => new URL(`../../${p}`, import.meta.url), text = (p) => readFileSync(at(p), "utf8"), json = (p) => JSON.parse(text(p));
const PAGES = ["home/company/index.html", "home/company/ja.html"], body = (p) => text(p).split("<main")[1].split("</main>")[0], words = (p) => body(p).replace(/<[^>]+>/g, " ");

test("every forecast on the page is the locked one", () => {
  const [head, ...rows] = text("tokyo-comps/arena/record/2026/forecasts.csv").trim().split("\n").map((l) => l.split(",")), col = Object.fromEntries(head.map((k, i) => [k, i]));
  const model = { R: "hier", O: "pool" }, lock = json("tokyo-comps/arena/record/2026/lock.json"); let seen = 0;
  assert.equal(contest.forecasts_sha256, lock.forecasts_sha256); assert.equal(contest.locked_on, lock.locked_on); assert.equal(contest.companies.length, lock.companies.length);
  assert.deepEqual(lock.claims.filter((c) => c.id !== "P1").map((c) => [c.target, c.entrant]), [["R", model.R], ["O", model.O]]);
  for (const r of rows) {
    const t = r[col.target], k = r[col.entrant] === model[t] ? "model" : r[col.entrant];
    if (!["rest", "share", "model"].includes(k)) continue;
    const mine = contest.companies.find((c) => c.code === r[col.code])[t][k]; seen += 1;
    for (let i = 0; i < 19; i += 1) { const q = Number(r[col.q05 + i]), million = (t === "R" ? Math.exp(q) : q * Number(r[col.scale])) / 1e6; assert.ok(Math.abs(mine[i] - million) <= 0.500001, `${r[col.code]} ${t} ${k} ${i}`); }
  }
  assert.equal(seen, 3 * contest.companies.reduce((n, c) => n + 1 + (c.O ? 1 : 0), 0));
  for (const c of contest.companies) if (c.set === "evidence") { const m = json(`home/machine/company/${c.code}.json`); assert.ok(Math.abs(m.locked[1] / 1e6 - c.R.model[9]) <= 1, c.code); }
});

test("every company that Tokyo Comps sends here has its forecasts here", () => {
  const page = json("tokyo-comps/arena/record/live/page.json"), codes = Object.keys(page.companies);
  assert.ok(codes.length >= 119); for (const code of codes) assert.ok(contest.companies.some((c) => c.code === code), code);
  assert.match(text("tokyo-comps/src/view/record.js"), /\.\.\/home\/company\/\$\{ctx\.lang === "ja" \? "ja\.html" : ""\}#\$\{ctx\.code\}/);
});

test("made-up numbers cannot become a page, and a company's own number is there only when it was read", () => {
  assert.equal(contest.test, false); assert.match(text("home/company/page.mjs"), /if \(contest\.test\) throw/);
  const read = contest.companies.filter((c) => c.R.said).length;
  if (!read) for (const [p, says] of [[PAGES[0], /We have not read it yet/], [PAGES[1], /まだ読み取っていません/]]) assert.match(words(p), says);
  assert.equal(facts.read, contest.companies.filter((c) => pointOf(c.R.said) !== null).length);
});

test("one number pays its distance, a range also its width", () => {
  const levels = contest.levels, point = { q: [100], at: 100 }, same = { q: Array(19).fill(100), at: 100 }, narrow = { q: levels.map((l) => 100 + 10 * (l - 0.5)), at: 100 }, wide = { q: levels.map((l) => 100 + 80 * (l - 0.5)), at: 100 };
  for (const end of [70, 100, 131]) { assert.equal(score(point, end, levels), Math.abs(end - 100)); assert.ok(Math.abs(score(same, end, levels) - Math.abs(end - 100)) < 1e-9); }
  assert.ok(score(narrow, 100, levels) < score(wide, 100, levels)); assert.ok(score(narrow, 150, levels) > score(wide, 150, levels));
  // the same score the other way round: the mean distance to the points, less half their mean distance from each other, for many even points
  const n = 1999, fine = Array.from({ length: n }, (_, i) => (i + 1) / (n + 1)), q = fine.map((l) => 100 + 80 * (l - 0.5)), y = 117, mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const energy = mean(q.map((x) => Math.abs(x - y))) - 80 / 6; // two uniform draws on a width of 80 lie 80/3 apart on average
  assert.ok(Math.abs(score({ q, at: 100 }, y, fine) - energy) < 0.05);
});

test("the ruler is cut halfway between neighbours, without a gap", () => {
  for (const c of contest.companies) for (const t of ["R", "O"]) {
    if (!c[t]) continue;
    const list = voices(c[t]), range = reach(list), cut = grounds(list, range, distance), all = [...new Set(list.map((v) => v.at))].sort((a, b) => a - b), size = range[1] - range[0];
    assert.equal(cut[0].from, range[0]); assert.equal(cut.at(-1).to, range[1]); cut.forEach((g, i) => { if (i) assert.equal(g.from, cut[i - 1].to); });
    const borders = all.slice(1).map((v, i) => (v + all[i]) / 2), far = all.every((v, i) => !i || v - all[i - 1] > size / 100);
    if (far) { assert.equal(cut.length, all.length, c.code); borders.forEach((b, i) => assert.ok(Math.abs(cut[i].to - b) < size * 1e-6, `${c.code} ${t}`)); }
    for (const v of list) assert.ok(closest(list, v.at, distance).ids.includes(v.id));
  }
  assert.deepEqual(closest([{ id: "a", at: 1 }, { id: "b", at: 3 }], 2, distance).ids, ["a", "b"]);
  assert.deepEqual(ticks([0.4, 10.2]), [2, 4, 6, 8, 10]); assert.ok(ticks([-3e5, 2e5]).includes(0));
});

test("the list begins with the widest gap and counts the narrow ones", () => {
  const gap = (c) => apart(voices(c.R)).share;
  assert.ok(ORDER.every((c, i) => !i || gap(c) <= gap(ORDER[i - 1]))); assert.equal(facts.close, ORDER.filter((c) => gap(c) <= 0.02).length);
  for (const p of PAGES) { assert.equal((text(p).match(/data-code="/g) ?? []).length, contest.companies.length); assert.ok(words(p).includes(String(facts.close))); }
});

test("a company's own number: one figure, two ends, unchanged, raised, lowered, none", () => {
  const w = WORDS.en, on = "2026-11-06", since = "2026-05-09";
  assert.equal(pointOf({ low: 10, high: 20 }), 15); assert.equal(pointOf({ kind: "words" }), null); assert.equal(pointOf(null), null);
  assert.equal(when({ value: 5e6, on }, w, "en"), "said on 6 Nov 2026");
  assert.equal(when({ value: 5e6, on, since }, w, "en"), "said on 9 May 2026, unchanged on 6 Nov 2026");
  assert.equal(when({ value: 5e6, on, before: 4e6 }, w, "en"), "raised from ¥4.00tn on 6 Nov 2026"); assert.equal(when({ low: 4e6, high: 5e6, on, since, before: 6e6 }, w, "en"), "lowered from ¥6.00tn on 9 May 2026, unchanged on 6 Nov 2026");
  assert.match(when({ kind: "not_used", on }, w, "en"), /not used/);
  assert.equal(when({ kind: "none" }, w, "en"), "gives no forecast"); assert.match(when(null, WORDS.ja, "ja"), /まだ/);
  assert.equal(yen(-12000, "en"), "−¥12.0bn"); assert.equal(yen(0, "en"), "¥0");
  const own = voices({ ...contest.companies[0].R, said: { value: 1, on } }); assert.equal(own.at(-1).id, "said"); assert.equal(own.length, 4);
});

/** The whole site written again in a copy of its own, from a contest.json that was changed: { page: HTML }. */
const rebuilt = (change) => {
  const dir = mkdtempSync(`${tmpdir()}/contest-`), file = structuredClone(json("home/company/contest.json"));
  try {
    cpSync(at("home"), `${dir}/home`, { recursive: true }); symlinkSync(fileURLToPath(at("tokyo-comps")), `${dir}/tokyo-comps`);
    change(file); writeFileSync(`${dir}/home/company/contest.json`, JSON.stringify(file)); execFileSync(process.execPath, [`${dir}/home/build.mjs`], { stdio: "pipe" });
    return Object.fromEntries(["index.html", "home/ja.html", "home/sky/index.html", "home/sky/ja.html", "home/tide/index.html", "home/machine/index.html", "home/play.html", ...PAGES].map((p) => [p, readFileSync(`${dir}/${p}`, "utf8")]));
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

test("when outcomes arrive the refresh may write the pages of this contest and no other: no other page changes with them", () => {
  assert.match(text("tools/refresh.py"), /\("home\/company\/contest\.json", "home\/company\/index\.html", "home\/company\/ja\.html"\)/);
  const now = rebuilt((file) => { for (const c of file.companies.filter((x) => x.fy_end <= "2027-03-31")) for (const t of ["R", "O"]) if (c[t]) c[t].outcome = { value: c[t].rest[9], on: "2027-06-20", doc: "S100TEST" }; });
  for (const [page, html] of Object.entries(now)) if (PAGES.includes(page)) assert.notEqual(html, text(page), page); else assert.ok(html === text(page), `${page} changes when an outcome arrives`);
});

test("a company that gave a range, or no figure, is not given a figure or a day of publishing by the page as it is written", () => {
  const with7203 = (said) => { const p = rebuilt((file) => { for (const c of file.companies) c.R.outcome = null; file.companies.find((c) => c.code === "7203").R.said = said; }); return PAGES.map((k) => p[k].split("<main")[1].split("</main>")[0]); };
  const [en, ja] = with7203({ low: 50e6, high: 54e6, on: "2026-11-05" });
  assert.match(en, /The company<\/b> <span class="v">¥50\.0tn to ¥54\.0tn</); assert.match(ja, /会社予想<\/b> <span class="v">50兆円〜54兆円|50\.0兆円〜54\.0兆円/); assert.match(en, /<li data-k="said" class="done"><b>5 Nov 2026<\/b> The company publishes its forecast/);
  for (const kind of ["none", "words", "other_period", "withdrawn", "not_used"]) for (const html of with7203({ kind, on: "2026-11-05" })) { assert.match(html, /<li data-k="said"[^>]* hidden><b><\/b>/, kind); assert.match(html, /data-who="said"[^]*?<span class="v"><\/span>/); }
});

test("no page says that a year is not over: seventeen of these years end on 31 December, three had ended before the lock", () => {
  assert.equal(contest.companies.filter((c) => c.fy_end === "2026-12-31").length, 17); assert.equal(contest.companies.filter((c) => c.fy_end < contest.locked_on).length, 3);
  for (const f of ["home/company/words.js", "home/company/text.mjs", "home/sky/words.js"]) assert.doesNotMatch(text(f), /\bis not over|are not over|まだ終わって|まだ終わらない|年度の途中/, f);
  for (const lang of ["en", "ja"]) for (const c of contest.companies) assert.equal(!!WORDS[lang].outside(c), c.set !== "evidence", c.code);
  assert.match(WORDS.en.outside(contest.companies.find((c) => c.code === "2695")), /ended before the lock/); assert.match(WORDS.en.outside(contest.companies.find((c) => c.code === "2593")), /next/);
});

test("a year of twelve months begins and halves where the calendar says", () => {
  assert.deepEqual(span("2027-03-31"), { start: "2026-04-01", half: "2026-09-30" }); assert.deepEqual(span("2026-12-31"), { start: "2026-01-01", half: "2026-06-30" }); assert.deepEqual(span("2027-02-28"), { start: "2026-03-01", half: "2026-08-31" });
});

test("both languages say the same, and neither accuses or crowns anybody", () => {
  const shape = (v) => (typeof v === "function" ? "f" : Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v);
  assert.deepEqual(shape(WORDS.en), shape(WORDS.ja));
  for (const read of [0, 58]) assert.deepEqual(shape(TEXT.en({ ...facts, read, locked: "x" })), shape(TEXT.ja({ ...facts, read, locked: "x" })));
  const said = [words(PAGES[0]), text("home/company/words.js"), text("home/company/text.mjs")].join(" ").replaceAll("Nobody has won", "");
  assert.doesNotMatch(said, /\b(beat|beats|won|wins|winner|wrong|fail(ed|s|ure)?|missed|misled|over-?promis\w+|lied|better than|outperform\w*|undervalued|share price)\b/i);
  assert.doesNotMatch(text("home/company/text.mjs") + text("home/company/words.js"), /外した|嘘|失敗|達成できな|勝った|負けた/);
});

test("the page and its numbers stay light, and nothing is written as raw HTML", () => {
  assert.ok(gzipSync(text(PAGES[0])).length < 25_000); assert.ok(gzipSync(text("home/company/contest.json")).length < 80_000);
  for (const f of ["contest.js", "draw.js", "page.js", "words.js"]) assert.doesNotMatch(text(`home/company/${f}`), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|https?:\/\/(?!www\.w3\.org)|setAttribute\("style"/, f);
  assert.throws(() => readContest({ schema: "x" }));
});
