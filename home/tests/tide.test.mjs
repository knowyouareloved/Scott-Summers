// "When is the total known?": the numbers are the committed ones, the sentences follow from them, and the page claims no more than the method allows.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { readTide, on, over, holds, record, known, width, summary, num, iso, LIMIT } from "../tide/tide.js";
import { picture } from "../tide/draw.js";
import { WORDS, change, spoken } from "../tide/words.js";
import { TEXT } from "../tide/text.mjs";
import { tide, facts, FIRST, FIGURE } from "../tide/page.mjs";

const at = (p) => new URL(`../../${p}`, import.meta.url), text = (p) => readFileSync(at(p), "utf8");
const PAGES = ["home/tide/index.html", "home/tide/ja.html"], words = (p) => text(p).split("<main")[1].split("</main>")[0].replace(/<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ");
const [head, ...rows] = text("tokyo-comps/tide/out/real/path.csv").trim().split("\n").map((l) => l.split(",")), col = Object.fromEntries(head.map((k, i) => [k, i]));

test("every range on the page is the committed one, and nothing is left out", () => {
  let seen = 0;
  for (const r of rows) {
    const s = tide.targets[r[col.target]].years[r[col.year]], way = r[col.way]; if (!tide.ways.includes(way)) continue;
    const d = s.days.find((x) => x.date === r[col.day]); seen += 1;
    ["low", "middle", "high"].forEach((k, i) => assert.ok(Math.abs(d[way][i] - 1e4 * (r[col[k]] - 1)) <= 0.5001, `${r[0]} ${r[1]} ${way} ${r[col.day]} ${k}`));
    assert.equal(d.halves, +r[col.halves]); assert.equal(d.filed, +r[col.years]); assert.equal(d.big?.code ?? "", r[col.largest]);
  }
  // and it is printed as it is there, not rounded twice
  const said = (v, t) => { const x = (100 * Math.abs(v - 1)).toFixed(t === "R" ? 1 : 0); return `${Number(x) === 0 ? "±" : v > 1 ? "+" : "−"}${x}%`; }, other = rows.filter((r) => tide.ways.includes(r[col.way]) && ["low", "middle", "high"].some((k, i) => said(+r[col[k]], r[0]) !== change(tide.targets[r[0]].years[r[1]].days.find((d) => d.date === r[col.day])[r[col.way]][i], r[0])));
  assert.ok(other.length <= 2, `${other.length} days on which the page prints another range than path.csv`);
  assert.equal(seen, 2 * Object.values(tide.targets).reduce((n, t) => n + Object.values(t.years).reduce((m, s) => m + s.days.length, 0), 0));
  const results = JSON.parse(text("tokyo-comps/tide/out/real/results.json"));
  for (const t of ["R", "O"]) { assert.equal(tide.targets[t].way, results.targets[t].chosen.way); for (const [y, v] of Object.entries(results.targets[t].years)) {
    assert.ok(Math.abs(tide.targets[t].years[y].truth - 1e4 * (v.truth - 1)) <= 0.5001); assert.equal(change(tide.targets[t].years[y].truth, t), said(v.truth, t), `${t} ${y}: what came`);
    for (const way of tide.ways) assert.equal(known(tide.targets[t].years[y], way, LIMIT[t]).date, v.narrow_from[way].day, `${t} ${y} ${way}: narrow from`);
  } }
});

test("a finished season ends on its truth; the open one has none and stops on the panel's day", () => {
  for (const target of Object.values(tide.targets)) for (const s of Object.values(target.years)) {
    assert.ok(s.days.every((d, k) => !k || d.at > s.days[k - 1].at)); assert.ok(s.days.every((d) => d.yearPart <= d.halfPart && d.halfPart <= 1000 && d.filed <= d.halves));
    if (s.open) { assert.equal(s.year, 2026); assert.equal(iso(s.last), tide.panel_day); assert.equal(s.truth, null); assert.equal(over(s, s.last), false); continue; }
    for (const w of tide.ways) assert.deepEqual(s.days.at(-1)[w], [s.truth, s.truth, s.truth]); assert.ok(over(s, s.last) && !over(s, s.last - 1)); assert.equal(s.days.at(-1).filed, s.companies);
  }
});

test("what is known on a day, how long it held, and from when it is as good as known: by hand", () => {
  const day = (date, low, high) => ({ date, at: num(date), w: [low, (low + high) / 2, high] }), s = { truth: 5, last: num("2024-01-11"), days: [day("2024-01-01", 0, 900), day("2024-01-03", 6, 100), day("2024-01-07", 0, 300), day("2024-01-09", 1, 90), day("2024-01-11", 5, 5)] };
  assert.equal(on(s, num("2024-01-02")).date, "2024-01-01"); assert.equal(on(s, num("2024-01-03")).date, "2024-01-03"); assert.equal(on(s, num("2023-01-03")).date, "2024-01-01");
  assert.deepEqual(record(s, "w"), { days: 10, held: 6 }); assert.equal(known(s, "w", 200).date, "2024-01-09"); assert.equal(known(s, "w", 1).date, "2024-01-11"); assert.equal(known(s, "w", 900).date, "2024-01-01");
  assert.ok(holds([1, 2, 3], 3) && !holds([1, 2, 3], 4)); assert.equal(width([1, 2, 5]), 4);
});

test("the answer on the page is what the numbers say", () => {
  // "Not until June": on average the band hardly moves from December to May and closes in June
  for (const [t, s] of [["R", summary("R", tide.targets.R)], ["O", summary("O", tide.targets.O)]]) {
    assert.ok(s.november.width < 0.4 * s.opening, "November tells most"); assert.ok(s.may.width > 0.8 * s.november.width, "winter tells almost nothing"); assert.ok(s.june.width < 0.5 * s.may.width, "June tells the rest");
    assert.equal(facts[t].inJune + facts[t].atEnd + facts[t].early, facts.n); assert.equal(s.known.length, facts.n); assert.ok(s.rows.every((r, k) => width(s.known[k][tide.targets[t].way]) <= LIMIT[t]));
  }
  assert.ok(facts.O.inJune + facts.O.atEnd >= 6 && facts.R.wrong >= facts.R.early / 2); assert.ok(facts.bad.held < 0.1 * facts.bad.days && facts.good.held > 0.9 * facts.good.days, "right or wrong for a whole year at a time");
  // the sentences about losing to addition and about the close choice stand only as long as they are true
  assert.ok(+facts.sums < +facts.model && +facts.carried < +facts.modelJune);
  const step = JSON.parse(text("tokyo-comps/tide/out/real/results.json")).targets.R.chosen.steps.find((x) => x.way === "hearing"); assert.ok(!step.taken && step.interval > 1 && step.of_means.interval < 1); assert.deepEqual([tide.targets.R.way, tide.targets.O.way], ["apart", "hearing"]);
  for (const p of PAGES) for (const v of [facts.O.opening, facts.O.november, facts.sums, facts.bad.days.toLocaleString("en")]) assert.ok(words(p).includes(v), `${p}: ${v}`);
});

test("the page keeps to what the method allows", () => {
  for (const p of PAGES) { const w = words(p); assert.doesNotMatch(w, /\b(beats?|proven|best model|buy|sell)\b|undefined|NaN/i); assert.equal((text(p).match(/<tr><th scope="row">/g) ?? []).length, 14); }
  // left out by hindsight: four that moved their year end, three taken over, those that changed their standard. Not by hindsight: a new way of counting sales, which came on a date
  for (const [p, moved, known, all] of [[PAGES[0], /moved their year end/, /by a date known beforehand/, /counted sales in a new way are left out of that year, which nobody could have known/], [PAGES[1], /決算期を変えた/, /前もって決まっていた日付/, /数え方を変えた会社は、その年度から除いています。7月の時点では誰にもわからなかった/]]) { assert.match(words(p), moved); assert.match(words(p), known); assert.doesNotMatch(words(p), all); }
  assert.match(words(PAGES[0]), /years are \d totals/); assert.match(words(PAGES[0]), /workshop/); assert.match(words(PAGES[1]), /証明するものではありません/);
  const s = tide.targets.O.years[2026]; for (const [lang, says] of [["en", /not locked, no investment advice/], ["ja", /投資助言でもありません/]]) assert.match(spoken(WORDS[lang], s, "O", "hearing", s.last, tide.panel_day).more.join(" "), says);
  assert.deepEqual(Object.keys(TEXT.en(facts)), Object.keys(TEXT.ja(facts))); assert.deepEqual(Object.keys(WORDS.en), Object.keys(WORDS.ja)); assert.deepEqual([FIRST, FIGURE], [2025, "O"]);
});

test("changes in words", () => { assert.deepEqual([change(486, "R"), change(-12, "R"), change(3, "R"), change(-1540, "O"), change(40, "O")], ["+4.9%", "−0.1%", "±0.0%", "−15%", "±0%"]); });

test("the picture: inside its frame on every day, the three numbers never on one line, the truth only at the end", () => {
  for (const W of [320, 1280]) for (const [t, target] of Object.entries(tide.targets)) for (const s of Object.values(target.years)) for (const way of tide.ways) for (let day = s.first; day <= s.last; day += 13) {
    const H = W < 760 ? 320 : 440, p = picture({ W, H, edge: 24, s, target: t, way, day: Math.min(day, s.last), w: WORDS.en }), texts = p.shapes.filter(([k]) => k === "text"), numbers = texts.filter(([, a]) => /big|num/.test(a.class)).map(([, a]) => +a.y);
    assert.ok(p.shapes.every(([, a]) => !/NaN|undefined/.test(JSON.stringify(a)))); assert.ok(texts.every(([, a]) => +a.x >= 0 && +a.x <= W && +a.y > 0 && +a.y < H));
    if (day < s.last || s.open) { assert.equal(numbers.length, 3); numbers.sort((a, b) => a - b); assert.ok(numbers[1] - numbers[0] >= 20 && numbers[2] - numbers[1] >= 20); assert.ok(!p.shapes.some(([, a]) => a.class === "l came")); }
    assert.ok(Math.abs(p.day(p.x) - Math.min(day, s.last)) <= 1);
  }
  const s = tide.targets.R.years[2023]; assert.ok(picture({ W: 1280, H: 440, edge: 24, s, target: "R", way: "apart", day: s.last, w: WORDS.en }).shapes.some(([, a]) => a.class === "l came"));
});

test("small enough to load at once, and an unknown file is refused", () => { assert.ok(gzipSync(text("home/tide/tide.json")).length < 40_000); assert.throws(() => readTide({ schema: "x" })); });
