// "On the record": what the page says about locked forecasts, and what it refuses to say.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { recordView, hasRecord } from "../src/record.js";
import { syntheticRecord, STAGES, NOT_LOCKED } from "./fixtures/record.mjs";

class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.dataset = {}; this.style = { setProperty() {} }; }
  append(...kids) { this.kids.push(...kids); } setAttribute(k, v) { this.attrs[k] = String(v); } addEventListener() {}
  get textContent() { return this.kids.map((k) => (k instanceof El ? k.textContent : String(k))).join(""); }
  *all() { yield this; for (const k of this.kids) if (k instanceof El) yield* k.all(); }
}
globalThis.document = { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t) };
const { onrecord } = await import("../src/view/record.js");
const { makeContext } = await import("../src/view/context.js");
const json = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
const universe = json("data/universe.json"), comps = json("data/comps.json"), arena = new URL("../docs/ARENA.md", import.meta.url), real = new URL("../arena/record/live/page.json", import.meta.url);
const index = Object.fromEntries(Object.entries(universe.sectors).flatMap(([id, s]) => Object.entries(s.companies).map(([c, e]) => [c, { ...e, sector: id }])));
const draw = (record, code, today, lang = "en", data = comps) => onrecord(makeContext({ lang, code, sector: index[code].sector, peers: [], defaults: [], universe, comps: data, index, record, today }, { onResize() {}, trace() {} }));
const codes = Object.keys(comps.companies).filter((c) => index[c]);
const quiet = (run) => { const w = console.warn; console.warn = () => {}; try { return run(); } finally { console.warn = w; } };

test("every company, every stage of the year, both languages: no hole in the text", () => {
  for (const [stage, today] of Object.entries(STAGES)) { const file = syntheticRecord(universe, comps, { stage });
    for (const code of codes) for (const lang of ["en", "ja"]) {
      const el = draw(file, code, today, lang), text = el.textContent;
      assert.doesNotMatch(text, /undefined|NaN|\[object|\{\w+\}|\bnull\b|rc_\w+/, `${stage} ${code} ${lang}`);
      for (const x of el.all()) for (const v of Object.values(x.attrs)) assert.doesNotMatch(v, /undefined|NaN/, `${stage} ${code} ${x.tag}`);
      assert.match(text, lang === "en" ? /A rehearsal/ : /予行演習/);
    } }
});

test("before an outcome: the lock day, the due day, every forecast, and no number that could pass for a result", () => {
  const file = syntheticRecord(universe, comps), text = draw(file, "7203", STAGES.today).textContent;
  assert.match(text, /Locked on 28 Dec 2026 for the year to 31 Mar 2027/); assert.match(text, /No outcome yet\. The annual report is due by 30 Jun 2027\./); assert.match(text, /0 of 119 annual reports are in/);
  assert.match(text, /The plain sum¥|The plain sum/); assert.match(text, /3 more forecasts|4 more forecasts/); assert.doesNotMatch(text, /Evidence after|range held|Reported:|closer for \d/);
  assert.match(text, /Decided only when a year closes, next on 31 Jul 2027/);
  const first = recordView(file, "7203", STAGES.today).figures[0].rows; assert.deepEqual(first.slice(0, 3).map((r) => r.id), ["rest", "share", "hier"]); assert.equal(first[2].champion, true);
});

test("while outcomes arrive: counts, and no verdict or evidence before the year closes", () => {
  const file = syntheticRecord(universe, comps, { stage: "june" });
  file.claims[0].evidence = 9; // a file that says more than the protocol allows
  const text = draw(file, "7203", STAGES.june).textContent;
  assert.match(text, /The annual report came on 18 Jun 2027/); assert.match(text, /117 of 119 annual reports are in\. “The own-share rule” was closer for 88 of them\. That is a count, not a verdict/); assert.doesNotMatch(text, /Evidence after/);
  assert.match(draw(file, "7269", "2027-06-28").textContent, /No outcome yet/); file.read_until = "2027-07-20"; assert.match(draw(file, "7269", "2027-07-21").textContent, /was due by 30 Jun 2027 and was not on file on 20 Jul 2027/);
  assert.match(draw(file, "6758", STAGES.june).textContent, /not scored: the annual report uses another accounting standard/);
});

test("after the close: the registered sentence, and 'shown' only when the file says so", () => {
  const file = syntheticRecord(universe, comps, { stage: "closed" }), text = draw(file, "7203", STAGES.closed).textContent;
  assert.match(text, /In fiscal 2026, a year used for nothing else, the average error of “The own-share rule”, counting the whole range and not only the middle, was 2\.0% of sales against 2\.6% of sales for “The plain sum”, on 118 companies, and it was closer for 88 of them\. One year cannot tell a better rule from a kinder year\./);
  assert.match(text, /Evidence after 1 closed year: 1\.7\. It has to reach 20/); assert.doesNotMatch(text, /Shown, by|beats|proven|winner/i);
  file.claims[0].state = "shown"; assert.match(draw(file, "7203", STAGES.closed).textContent, /Shown, by the rule written down beforehand/);
});

test("reasons are printed under a real company's name in words, never as a code", () => {
  const file = syntheticRecord(universe, comps);
  assert.match(draw(file, "9983", STAGES.today).textContent, /kept but do not count in the test: the year had ended before the lock, and its result may already have been announced/);
  assert.match(draw(file, NOT_LOCKED, STAGES.today).textContent, /No forecast was locked for/);
  if (existsSync(arena)) for (const [, code] of readFileSync(arena, "utf8").matchAll(/^\| `(\w+)` \|/gm)) { file.companies["9983"].why = code; if (/changed|moved|close|comparable/.test(code)) assert.doesNotMatch(draw(file, "9983", STAGES.today).textContent, /for a reason given/, code); }
});

test("missing, damaged, old: said in words, and a damaged company does not take the others with it", () => {
  assert.match(draw(null, "7203", STAGES.today).textContent, /Nothing is locked yet/);
  const good = () => syntheticRecord(universe, comps);
  for (const bad of [{ unreadable: true }, {}, [], { ...good(), schema: "tokyo-comps/arena-page@9" }, { ...good(), companies: null }, { ...good(), locked_on: "soon" }, { ...good(), level: 0.9 }]) assert.match(quiet(() => draw(bad, "7203", STAGES.today).textContent), /damaged/);
  const hurt = [(c) => { c.revenue.entrants.rest = [3, 2, 1]; }, (c) => { c.revenue.entrants.rest[1] = null; }, (c) => { c.due = null; }, (c) => { c.made = "2027-01-05"; }, (c) => { c.revenue.status = "scored"; }, (c) => { c.revenue.outcome = { value: "1" }; }];
  for (const f of hurt) { const file = good(); f(file.companies["7203"]); assert.match(quiet(() => draw(file, "7203", STAGES.today).textContent), /damaged/, String(f)); assert.match(draw(file, "7267", STAGES.today).textContent, /Locked on/); }
  assert.match(draw(good(), "7203", "2027-03-01").textContent, /Outcomes were last looked for on 28 Dec 2026/); assert.doesNotMatch(draw(good(), "7203", "2027-01-20").textContent, /last looked for/);
});

test("the sentence on what years can show is the protocol's", { skip: !existsSync(arena) }, () => {
  const doc = readFileSync(arena, "utf8"), row = doc.match(/as large as in the past years \| 0% \| [^|]+ \| \*\*(\d+)–(\d+)%\*\*/);
  assert.ok(row && +row[1] <= 30 && +row[2] >= 30, "three years show it about 3 times in 10");
});

test("the real record, once there is one, can be drawn for every company", { skip: !existsSync(real) }, () => {
  const file = JSON.parse(readFileSync(real, "utf8")); assert.ok(hasRecord(file));
  for (const code of codes) for (const lang of ["en", "ja"]) { const text = draw(file, code, file.read_until, lang).textContent; assert.doesNotMatch(text, /undefined|NaN|\{\w+\}|damaged|壊れています|rc_\w+/, code); }
});

test("the page says the plain sum is the range of 'This year so far': it is, for every locked figure", { skip: !existsSync(real) }, () => {
  const file = JSON.parse(readFileSync(real, "utf8")), shown = JSON.parse(readFileSync(new URL("../data/nowcast.json", import.meta.url), "utf8")).companies;
  let n = 0;
  for (const [code, c] of Object.entries(file.companies)) for (const key of ["revenue", "operating_income"]) {
    if (!c[key]) continue;
    const p = shown[code].nowcast[key].points.find((x) => x.point === "H1"), locked = c[key].entrants.rest;
    assert.equal(shown[code].fy_end, c.fy_end, code); assert.equal(p.rule, "rest", code);
    [p.q10, p.q50, p.q90].forEach((v, k) => assert.ok(Math.abs(v - locked[k]) <= Math.max(1.1e8, Math.abs(v) * 1e-4), `${code} ${key}: ${v} and ${locked[k]}`)); // the lock rounds
    n += 1;
  }
  assert.equal(n, 239);
  // "above" shows no range any more once the annual report is due or on file, so nothing may point there
  const above = /shown above|上の「今期ここまで」/;
  for (const lang of ["en", "ja"]) {
    assert.match(draw(file, "7203", "2027-06-29", lang).textContent, above); assert.doesNotMatch(draw(file, "7203", "2027-07-01", lang).textContent, above);
    const came = structuredClone(file); for (const key of ["revenue", "operating_income"]) Object.assign(came.companies["7203"][key], { status: "scored", outcome: { value: came.companies["7203"][key].last_year, filed: "2027-06-10", doc_id: "S100TEST" } });
    assert.doesNotMatch(draw(came, "7203", "2027-06-11", lang).textContent, above); assert.match(draw(came, "7203", "2027-06-11", lang).textContent, lang === "en" ? /not because they are known to be closer/ : /確かめるために/);
    const filed = structuredClone(comps); filed.companies["7203"].fiscal_year_end = "2027-03-31"; assert.doesNotMatch(draw(file, "7203", "2027-06-11", lang, filed).textContent, above);
  }
  assert.match(draw(file, "7203", file.read_until).textContent, /“Plain sum” is the range shown above, under “This year so far”/);
  file.claims[0].state = "shown"; assert.doesNotMatch(draw(file, "7203", file.read_until).textContent, /not because they are known to be closer/);
});
