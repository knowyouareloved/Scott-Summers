// This year so far: what src/nowcast.js hands out, above all what it refuses to, and that the section
// (src/view/nowcast.js) says every state in words, in both languages, whatever the file looks like.
// The file used here is SYNTHETIC (tests/fixtures/nowcast.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.dataset = {}; this.style = { setProperty() {} }; }
  append(...kids) { this.kids.push(...kids); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(type, fn) { (this.on ??= {})[type] = fn; }
  replaceChildren(...kids) { this.kids = kids; }
  get textContent() { return this.kids.map((k) => (k instanceof El ? k.textContent : String(k))).join(" "); }
  *all() { yield this; for (const k of this.kids) if (k instanceof El) yield* k.all(); }
}
const dialog = Object.assign(new El("dialog"), { showModal() { this.open = true; } });
globalThis.document ??= { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), getElementById: () => dialog };
globalThis.requestAnimationFrame ??= () => 0;

const { SCHEMA, ENOUGH, recordAt, nowcastFor, nowView, narrowing, hasNowcast, due } = await import("../src/nowcast.js");
const { nowcast, yen } = await import("../src/view/nowcast.js");
const { openTrace } = await import("../src/view/tracepanel.js");
const { makeContext } = await import("../src/view/context.js");
const { STRINGS } = await import("../src/i18n.js");
const { syntheticNowcast, TODAY } = await import("./fixtures/nowcast.mjs");

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const universe = json("universe.json"), comps = json("comps.json");
const index = Object.fromEntries(Object.entries(universe.sectors).flatMap(([id, s]) => Object.entries(s.companies).map(([c, e]) => [c, { ...e, sector: id }])));
const file = syntheticNowcast(universe, comps), filed = (code) => comps.companies[code].fiscal_year_end;
const view = (code, f = file, today = TODAY) => nowView(f, code, index[code].sector, filed(code), today);
const contextFor = (code, lang, f = file) => makeContext({ lang, code, sector: index[code].sector, peers: [], defaults: [], ev: "simple", universe, comps, index, nowcast: f, today: TODAY }, { onResize() {}, trace() {} });
/** The section's words, and every source panel a number of it opens. Throws if anything in them is not a word. */
function draw(code, lang, f = file) {
  const ctx = contextFor(code, lang, f), part = nowcast(ctx), specs = [];
  ctx.actions.trace = (spec) => specs.push(spec);
  for (const el of part.all()) if (el.tag === "button" || el.tag === "g" || el.tag === "rect") el.on?.click?.();
  const said = [part.textContent];
  for (const spec of specs) { openTrace(ctx, spec); said.push(dialog.textContent); }
  for (const text of said) { const odd = /.{0,50}(NaN|undefined|null|Invalid|\{\w+\}|\bnc_\w+|Infinity).{0,30}/.exec(text); assert.equal(odd, null, `${code} ${lang}: ${odd?.[0]}`); }
  return { text: said[0], traces: said.slice(1), specs, part };
}

test("a range is judged by ranges made at the same point of the year, over all companies", () => {
  const r = recordAt(file, "electronics", "revenue", "H1");
  assert.deepEqual([r.n, r.inside, r.years, r.shown, r.low], [156, 124, 6, true, false]);
  assert.deepEqual(r.byRegime, { quarterly: { n: 108, inside: 87 }, half_year: { n: 48, inside: 37 } });
  assert.deepEqual([recordAt(file, "electronics", "revenue", "Q1").n, recordAt(file, "electronics", "revenue", "start").n], [120, 160], "each point has its own count");
  assert.equal(recordAt(file, "electronics", "revenue", "start").low, true, "118 of 160 is under the aim by more than five points");
  assert.equal(recordAt(file, "electronics", "revenue", "FY"), null);
  assert.equal(recordAt({}, "electronics", "revenue", "H1"), null);
});

test("too few past ranges, too few years, too few held or too many held: no range, and the reason", () => {
  const cell = (over) => { const f = structuredClone(file); Object.assign(f.record.all.revenue.H1, over); return recordAt(f, "autos", "revenue", "H1"); };
  assert.deepEqual([cell({ n: 99, inside: 80 }).why, cell({ years: 3 }).why, cell({ inside: 109 }).why, cell({ inside: 141 }).why], ["too_few", "too_few", "range_failed", "range_too_wide"]);
  for (const [inside, shown] of [[109, false], [110, true], [140, true], [141, false]]) assert.equal(cell({ inside }).shown, shown, `${inside} of 156`); // 70% and 90% of 156 are 109.2 and 140.4
  assert.equal(cell({ n: ENOUGH.n, inside: 80, years: ENOUGH.years }).shown, true, "the limits themselves pass");
  assert.equal(cell({ inside: 157 }), null, "a count that cannot be is no count");
});

test("a sector's own count is printed from 20 ranges over 4 years on, never decides, and a weak one is said plainly", () => {
  const autos = recordAt(file, "autos", "revenue", "H1"), retail = recordAt(file, "retail", "revenue", "H1");
  assert.deepEqual([autos.sector, autos.far, autos.shown], [{ n: 24, inside: 14 }, true, true]);
  assert.equal(retail.sector, null, "12 ranges are not printed");
  assert.deepEqual([recordAt(file, "electronics", "revenue", "H1").sector, recordAt(file, "electronics", "revenue", "H1").far], [{ n: 24, inside: 21 }, false]);
  for (const lang of ["en", "ja"]) {
    const { text } = draw("7203", lang);
    assert.match(text, lang === "en" ? /For this sector the ranges held far less often than intended: 14 of 24 \(58\.3%\).*it was 124 of 156.*do not read it as 8 in 10/ : /この業種では、幅に入った割合が目標を大きく下回りました。24件中14件（58\.3%）/);
  }
  assert.match(draw("6503", "en").text, /For this sector alone it was 21 of 24\. That is too few to judge a sector by/);
});

test("the points of a year come in order, each with its own record, and only the newest speaks for today", () => {
  const f = nowcastFor(file, "7203", "autos", "revenue");
  assert.deepEqual(f.points.map((p) => [p.point, p.record.n]), [["start", 160], ["Q1", 120], ["H1", 156]]);
  assert.equal(f.now.point, "H1");
  const shuffled = structuredClone(file);
  shuffled.companies["7203"].nowcast.revenue.points.reverse();
  assert.deepEqual(nowcastFor(shuffled, "7203", "autos", "revenue").points.map((p) => p.point), ["start", "Q1", "H1"]);
  // after the third-quarter report profit has 60 past ranges from 3 years: the range made after the half-year report is not handed out in its place
  const q3 = nowcastFor(file, "6758", "electronics", "operating_income");
  assert.deepEqual([q3.ok, q3.reason, q3.at, q3.points.find((p) => p.point === "H1").range !== null], [false, "too_few", "Q3", true]);
  assert.equal(nowcastFor(file, "6758", "electronics", "revenue").now.point, "Q3");
});

test("the narrowing is split by subtraction into reported months and the rest, and the two parts add up", () => {
  const f = nowcastFor(file, "7203", "autos", "revenue"), n = narrowing(f, "revenue"), [first, now] = [f.points[0].range, f.now.range];
  assert.equal(n.start, first.q90 - first.q10);
  assert.equal(n.now, now.q90 - now.q10);
  assert.ok(Math.abs(n.calendar + n.rest - (n.start - n.now)) < 1, "calendar + rest = all of the narrowing");
  assert.ok(Math.abs(n.mechanical - (n.start / first.q50) * (now.q50 - f.now.ytd)) < 1);
  assert.equal(n.share, f.now.ytd / now.q50, "the share reported is what was reported over the middle, not months over twelve");
  // a hand-made case: ¥100 wide on a middle of 1,000 at the start; 600 reported, middle 1,000, now ¥50 wide
  const hand = { ok: true, points: [{ point: "start", range: { q10: 950, q50: 1000, q90: 1050 } }, { point: "H1", ytd: 600, range: { q10: 975, q50: 1000, q90: 1025 } }] };
  hand.now = hand.points[1];
  const h = narrowing(hand, "revenue");
  assert.deepEqual([h.mechanical, h.calendar, h.rest, h.ofYearStart, h.ofOpenNow], [40, 60, -10, 0.1, 0.125], "of 50 narrower, 60 is the calendar and the rest is 10 WIDER");
  assert.equal(narrowing(nowcastFor(file, "7203", "autos", "operating_income"), "operating_income"), null, "never for profit: what is reported is not a floor");
  assert.equal(narrowing(nowcastFor(file, "7267", "autos", "revenue"), "revenue"), null, "nothing reported yet, nothing narrowed");
  assert.match(draw("7203", "en").text, /Profit reported so far is not a floor for the year/);
  assert.match(draw("7203", "en").text, /months that have simply been reported/);
});

test("every state has its own words, in both languages", () => {
  const states = { "9433": [/moved the end of its fiscal year/, /決算期を変更/], "9434": [/no full year before this one/, /前期の通期の数字がありません/], "7270": [/its annual report is due/, /提出期限を迎えています/], "7269": [/The annual report for the year to 31 Mar 2026 is out/, /有価証券報告書がすでに出ている/],
    "9432": [/After the third-quarter report\s+not found in EDINET's lists/, /EDINETの一覧に見つからない/], "7267": [/No report of this year has been filed yet/, /まだ提出されていない/], "8058": [/doesn't report an operating profit/, /営業利益を開示していない/], "6503": [/has one in-year report in EDINET/, /半期報告書の1回だけ/], "7203": [/restated/, /訂正あり/] };
  for (const [code, [en, ja]] of Object.entries(states)) { assert.match(draw(code, "en").text, en, code); assert.match(draw(code, "ja").text, ja, code); }
  assert.deepEqual(["9433", "7270", "7269"].map((c) => view(c).reason), ["changed_year_end", "annual_report_due", "year_reported"]);
  assert.equal(due("2026-08-31"), "2026-12-01");
  assert.equal(view("7270", file, "2026-11-30").ok, true, "the day before the annual report is due it is still shown");
  for (const [f, words] of [[null, /haven't been read and tested yet/], [{ unreadable: true }, /file can't be read/], [{ ...file, schema: "tokyo-comps/nowcast@2" }, /file can't be read/], [{ ...file, companies: { 1: {} } }, /isn't among the companies/]]) assert.match(draw("7203", "en", f).text, words);
  // a reason this page has never heard of gets the general sentence, not a key
  const odd = structuredClone(file);
  odd.companies["7203"].nowcast.revenue = odd.companies["7203"].nowcast.operating_income = { status: "none", reason: "something_new" };
  assert.match(draw("7203", "en", odd).text, /isn't among the companies/);
});

test("a range that may not be shown leaves the reported figures, the counts and the plain sum as addition", () => {
  for (const [options, words] of [[{ thin: true }, /only 156 earlier ranges from 3 fiscal years could be checked \(124 held\)\. A range is shown from 100 ranges over 4 years on/], [{ failing: true }, /held too rarely: 96 of 156 earlier ones \(61\.5%\).*Below 70% no range is shown/]]) {
    const f = syntheticNowcast(universe, comps, options), { text, specs } = draw("6503", "en", f);
    assert.match(text, options.thin ? /No range for the full year/ : /Sales has no range here.*Sales has no range to do this sum with/);
    assert.match(text, words);
    assert.match(text, /Reported for the first 6 months:\s+¥2\.98tn/);
    assert.match(text, /Reported so far plus what the remaining months brought last year: ¥[\d.]+tn\. This is addition, not a tested forecast/);
    assert.ok(!specs.some((s) => s.kind === "ncrange" && s.target === "revenue" && s.point === "H1"), "and no range opens");
    assert.match(draw("6503", "ja", f).text, options.thin ? /通期の幅は示せません/ : /売上高には、ここで示せる幅がありません/);
  }
});

test("the answer names whose arithmetic it is, the sentence about the company's own forecast stands under it, and made-up data says so", () => {
  let drawn = 0;
  for (const code of Object.keys(file.companies)) for (const lang of ["en", "ja"]) {
    const v = view(code), { text, traces, specs, part } = draw(code, lang);
    if (!v.ok) continue;
    drawn++;
    const kids = [...part.all()], lead = kids.findIndex((el) => el.attrs.class === "fw-big"), guide = kids.findIndex((el) => el.attrs.class === "nc-guide"), from = kids.findIndex((el) => el.attrs.class === "fw-say");
    assert.ok(from < lead && lead < guide, "whose arithmetic, the range, then what it was not compared with");
    assert.match(text, lang === "en" ? /From its filed reports:/ : /提出済みの報告書から計算/);
    assert.match(text, lang === "en" ? /it is not in our data, this range has not been compared with it and does not stand for it/ : /会社の予想と比べたものではなく、その代わりになるものでもありません/);
    assert.match(text, lang === "en" ? /made up/ : /作り物/);
    assert.match(text, lang === "en" ? /not investment advice/ : /投資助言ではなく/);
    const now = v.targets[v.lead].now.record;
    assert.ok(text.includes(String(now.n)) && text.includes(String(now.inside)), "the record stands beside the range");
    // every range in the list has its own count next to it, and every number opens a source that names a document
    for (const t of Object.values(v.targets)) for (const p of t.points.filter((x) => x.range)) assert.match(text, new RegExp(lang === "en" ? `${p.record.inside} of ${p.record.n} held at this point` : `${p.record.n}件中${p.record.inside}件が的中`));
    assert.ok(specs.length >= 3 && traces.every((x) => /S100|SYNTH/.test(x)), `${code}: ${specs.length} numbers, each with its document`);
  }
  assert.ok(drawn >= 20, String(drawn));
});

test("yen to three figures, so a range that narrowed does not print as one number twice", () => {
  assert.deepEqual([4.31e12, 45.25e12, 210.4e9, 9.48e9, 123e6, -841e9, 1.2e15].map((v) => yen(v, "en")), ["¥4.31tn", "¥45.3tn", "¥210bn", "¥9.48bn", "¥123m", "−¥841bn", "¥1,200tn"]);
  assert.deepEqual([4.31e12, 210.4e9, 9.48e9, -841e9].map((v) => yen(v, "ja")), ["4.31兆円", "2,104億円", "94.8億円", "−8,410億円"]);
  assert.equal(yen(NaN, "en"), "—");
});

// ---------- a file that parses but is damaged (round 1 shipped a crash here) ----------
const BAD = [undefined, null, "", "x", 0, -1, 1e308, NaN, true, [], {}, [null], "2026-02-31"];
function* paths(o, at = []) { if (o && typeof o === "object") for (const k of Object.keys(o)) { yield [...at, k]; yield* paths(o[k], [...at, k]); } }

test("no damage to the file can throw, print a non-number or hand out a range without a sound record", () => {
  const CODE = "7203", base = { ...structuredClone(file), companies: { [CODE]: structuredClone(file.companies[CODE]) }, record: { all: structuredClone(file.record.all), autos: structuredClone(file.record.autos) } };
  let tried = 0;
  for (const p of paths(base)) for (const bad of BAD) {
    const f = structuredClone(base);
    let o = f;
    for (const k of p.slice(0, -1)) o = o[k];
    if (bad === undefined) delete o[p.at(-1)]; else o[p.at(-1)] = bad;
    tried++;
    const what = `${p.join(".")} := ${bad === undefined ? "deleted" : Number.isNaN(bad) ? "NaN" : JSON.stringify(bad)}`;
    for (const lang of tried % 2 ? ["en"] : ["ja"]) assert.doesNotThrow(() => draw(CODE, lang, f), what);
    const v = view(CODE, f);
    for (const t of Object.values(v.targets ?? {})) for (const point of t.points) if (point.range) {
      assert.ok(point.record?.shown && point.record.n >= ENOUGH.n && point.record.inside <= point.record.n, what);
      assert.ok(point.range.q10 <= point.range.q50 && point.range.q50 <= point.range.q90, what);
    }
  }
  assert.ok(tried > 3000, String(tried));
  assert.equal(hasNowcast({ schema: SCHEMA, companies: [] }), false);
  assert.equal(STRINGS.en.nc_broken.includes("damaged"), true);
});

test("if the section still throws, one sentence stands in its place and names this section, not another", async () => {
  const { drawn } = await import("../src/view/ahead.js"), warn = console.warn;
  console.warn = () => {};
  try {
    for (const [lang, words] of [["en", /This year so far can't be shown: the file it comes in is damaged/], ["ja", /今期ここまでを表示できません/]]) {
      const part = drawn(() => { throw new TypeError("boom"); }, contextFor("7203", lang), "nc");
      assert.match(part.textContent, words);
      assert.match(part.attrs.class, /\bnowcast\b/);
      assert.doesNotMatch(part.textContent.replace(/[0-9]+(?=年)/, ""), /\d/, "no number in it");
    }
  } finally { console.warn = warn; }
});
