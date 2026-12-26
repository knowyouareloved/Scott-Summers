// This year so far: what src/nowcast.js hands out, above all what it refuses to, and that the section
// (src/view/nowcast.js) says every state in words, in both languages, whatever the file looks like.
// The file used here is SYNTHETIC (tests/fixtures/nowcast.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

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

const { SCHEMA, ENOUGH, STUDY_H1, recordAt, nowcastFor, nowView, narrowing, hasNowcast, due } = await import("../src/nowcast.js");
const { nowcast } = await import("../src/view/nowcast.js");
const { yen } = await import("../src/yen.js");
const { openTrace } = await import("../src/view/tracepanel.js");
const { makeContext } = await import("../src/view/context.js");
const { STRINGS, formatDate } = await import("../src/i18n.js");
const { syntheticNowcast, compsThen, TODAY, PAST } = await import("./fixtures/nowcast.mjs");

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
// the comparison file of the day data/nowcast.json was frozen: a refresh renews data/comps.json, and the years named below would move on
const universe = json("universe.json"), comps = json("../tests/fixtures/comps-2026-12.json"), then = compsThen(comps);
const index = Object.fromEntries(Object.entries(universe.sectors).flatMap(([id, s]) => Object.entries(s.companies).map(([c, e]) => [c, { ...e, sector: id }])));
// two made-up worlds: the year in progress as a reader meets it (one in-year report), and three years earlier (three)
const file = syntheticNowcast(universe, comps), old = syntheticNowcast(universe, comps, { era: "past" });
const world = (f) => (f.as_of === PAST.asOf ? { comps: then, today: PAST.today } : { comps, today: TODAY });
const view = (code, f = file, today = world(f).today) => nowView(f, code, index[code].sector, world(f).comps.companies[code].fiscal_year_end, today);
const contextFor = (code, lang, f = file) => makeContext({ lang, code, sector: index[code].sector, peers: [], defaults: [], ev: "simple", universe, comps: f && typeof f === "object" && f.as_of ? world(f).comps : comps, index, nowcast: f, today: f && f.as_of ? world(f).today : TODAY }, { onResize() {}, trace() {} });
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
    assert.match(text, lang === "en" ? /For this sector fewer held: 14 of 24 \(58\.3%\), against 124 of 156 for all.*do not read it as 8 in 10/ : /この業種では、入った件数がさらに少なく、24件中14件（58\.3%）でした。検証した全社では156件中124件/);
  }
  assert.match(draw("6503", "en").text, /For this sector alone it was 21 of 24\. That is too few to judge a sector by/);
});

test("a year as a reader meets it has two rows; three years earlier it had four", () => {
  assert.deepEqual(view("7203").rows.map((r) => [r.point, r.state]), [["start", "made"], ["H1", "made"]]);
  assert.equal(view("7203").halfOnly, true);
  assert.deepEqual(view("7203", old).rows.map((r) => [r.point, r.state]), [["start", "made"], ["Q1", "made"], ["H1", "made"], ["Q3", "ahead"]]);
  assert.deepEqual(view("9432", old).rows.map((r) => [r.point, r.state, r.reason]).at(-1), ["Q3", "missing", "not_found"]);
  // nothing filed yet: the regime is not in the file, the list of what is missing says which reports this kind of year has
  const none = Object.keys(file.companies).find((c) => file.companies[c].regime === "" && file.companies[c].missing.some((m) => m.reason === "not_due"));
  assert.deepEqual(view(none).rows.map((r) => [r.point, r.state]), [["start", "made"], ["H1", "ahead"]]);
  assert.match(draw(none, "en").text, /After the half-year report\s+not filed by 30 Nov 2026[\s\S]*No report of this year is in yet, so nothing has narrowed/);
  assert.match(draw("6503", "en").text, /has one in-year report in EDINET, the half-year report\. No quarterly report has been filed with EDINET for quarters starting on or after 1 April 2024/);
  assert.doesNotMatch(draw("7203", "en", old).text, /has one in-year report in EDINET/);
});

test("the points of a year come in order, each with its own record, and only the newest speaks for today", () => {
  const f = nowcastFor(old, "7203", "autos", "revenue");
  assert.deepEqual(f.points.map((p) => [p.point, p.record.n]), [["start", 160], ["Q1", 120], ["H1", 156]]);
  assert.equal(f.now.point, "H1");
  const shuffled = structuredClone(old);
  shuffled.companies["7203"].nowcast.revenue.points.reverse();
  assert.deepEqual(nowcastFor(shuffled, "7203", "autos", "revenue").points.map((p) => p.point), ["start", "Q1", "H1"]);
  // after the third-quarter report profit has 60 past ranges from 3 years: the range made after the half-year report is not handed out in its place
  const q3 = nowcastFor(old, "6758", "electronics", "operating_income");
  assert.deepEqual([q3.ok, q3.reason, q3.at, q3.points.find((p) => p.point === "H1").range !== null], [false, "too_few", "Q3", true]);
  assert.equal(nowcastFor(old, "6758", "electronics", "revenue").now.point, "Q3");
  assert.match(draw("6758", "en", old).text, /After the third-quarter report\s+filed 13 Nov 2023\s+now/);
});

test("the narrowing is split by subtraction into reported months and the rest, and the two parts add up", () => {
  for (const f0 of [file, old]) {
    const f = nowcastFor(f0, "7203", "autos", "revenue"), n = narrowing(f, "revenue"), [first, now] = [f.points[0].range, f.now.range];
    assert.equal(n.start, first.q90 - first.q10);
    assert.equal(n.now, now.q90 - now.q10);
    assert.ok(Math.abs(n.calendar + n.rest - (n.start - n.now)) < 1, "calendar + rest = all of the narrowing");
    assert.ok(Math.abs(n.mechanical - (n.start / first.q50) * (now.q50 - f.now.ytd)) < 1);
    assert.equal(n.share, f.now.ytd / now.q50, "the share reported is what was reported over the middle, not months over twelve");
  }
  // a hand-made case: ¥100 wide on a middle of 1,000 at the start; 600 reported, middle 1,000, now ¥50 wide
  const hand = { ok: true, points: [{ point: "start", range: { q10: 950, q50: 1000, q90: 1050 } }, { point: "H1", ytd: 600, range: { q10: 975, q50: 1000, q90: 1025 } }] };
  hand.now = hand.points[1];
  const h = narrowing(hand, "revenue");
  assert.deepEqual([h.mechanical, h.calendar, h.rest, h.ofYearStart, h.ofOpenNow, h.ofYearNow], [40, 60, -10, 0.1, 0.125, 0.05], "of 50 narrower, 60 is the calendar and the rest is 10 WIDER");
  assert.equal(narrowing(nowcastFor(file, "7203", "autos", "operating_income"), "operating_income"), null, "never for profit: what is reported is not a floor");
  assert.match(draw("7203", "en").text, /Profit reported so far is not a floor for the year/);
  assert.match(draw("7203", "en").text, /months that have simply been reported/);
});

test("where no range may be shown for the start of the year, the sum is done for today alone and says why it stops there", () => {
  const f0 = syntheticNowcast(universe, comps, { noStart: true }), f = nowcastFor(f0, "6503", "electronics", "revenue"), n = narrowing(f, "revenue");
  assert.deepEqual([f.ok, f.points[0].range, f.points[0].why, f.now.point], [true, null, "range_failed", "H1"]);
  assert.deepEqual([n.start, n.why, n.mechanical], [null, "range_failed", undefined]);
  assert.equal(n.ofOpenNow, (f.now.range.q90 - f.now.range.q10) / (f.now.range.q50 - f.now.ytd));
  const { text, specs } = draw("6503", "en", f0);
  assert.match(text, /Start of the year[\s\S]*No range\.\s+Ranges made at this point of the year held too rarely: 110 of 160 earlier ones \(68\.8%\)/);
  assert.match(text, /The range is ¥[\d.]+bn wide: [\d.]+% of its middle, and [\d.]+% of the ¥[\d.]+tn not reported yet\.[\s\S]*The start of the year has no range here to compare it with\.\s+The range above is plain addition/);
  assert.doesNotMatch(text, /For sales it can be taken out by subtraction/);
  assert.ok(!specs.some((s) => s.kind === "ncrange" && s.point === "start"), "and no start range opens");
  assert.match(draw("6503", "ja", f0).text, /期初には、比べられる幅がありません/);
});

test("a point whose ranges held too rarely shows the middle, the counts and no range, and the middle opens its source", () => {
  const f0 = syntheticNowcast(universe, comps, { noStart: true }), f = nowcastFor(f0, "6503", "electronics", "revenue"), [start, half] = f.points;
  assert.equal(start.middle, f0.companies["6503"].nowcast.revenue.points[0].q50);
  assert.deepEqual([start.range, start.sum, half.middle], [null, null, null], "a point with a range has no second middle, and a start is never called a sum");
  for (const [lang, words, panel] of [["en", /Full year, middle estimate:\s+¥[\d.]+tn[\s\S]*rule: Start-of-year forecast, held[\s\S]*No range\.\s+Ranges made at this point/, /Why there is no range\s+Ranges made at this point of the year held too rarely: 110 of 160[\s\S]*Method: Start-of-year forecast, held[\s\S]*Document S100/], ["ja", /通期の真ん中の見込み：/, /幅を示さない理由/]]) {
    const { text, specs, traces } = draw("6503", lang, f0), at = specs.findIndex((x) => x.kind === "ncmid" && x.point === "start");
    assert.match(text, words);
    assert.match(traces[at], panel);
  }
  // no word of it where a range stands, or where the entry is damaged, or where nobody counted
  assert.doesNotMatch(draw("6503", "en").text, /middle estimate:/);
  for (const hurt of [(p) => { p.q10 = p.q90 + 1; }, (p) => { p.q50 = null; }]) { const d = structuredClone(f0); hurt(d.companies["6503"].nowcast.revenue.points[0]); assert.equal(nowcastFor(d, "6503", "electronics", "revenue").points[0].middle, null); }
  const uncounted = structuredClone(f0);
  delete uncounted.record.all.revenue.start;
  assert.equal(nowcastFor(uncounted, "6503", "electronics", "revenue").points[0].middle, null);
});

test("with no report yet and no range for the start, the middle estimate is the answer, with what it was not compared with", () => {
  const f0 = syntheticNowcast(universe, comps, { noStart: true }), none = Object.keys(f0.companies).find((c) => f0.companies[c].regime === "" && f0.companies[c].missing.some((m) => m.reason === "not_due"));
  const v = view(none, f0), en = draw(none, "en", f0), ja = draw(none, "ja", f0);
  assert.deepEqual([v.ok, v.reason], [false, "range_failed"]);
  assert.match(en.text, /No range for the full year\.\s+year to [\s\S]*The middle estimate for full-year sales is ¥[\d.]+[tb]n, without a range\.\s+Ranges made at this point of the year held too rarely/);
  assert.match(en.text, /so this figure has not been compared with the company's own and does not stand for it/);
  assert.match(en.text, /After the half-year report\s+not filed by 30 Nov 2026/);
  assert.doesNotMatch(en.text, /Nothing to show|reported so far, from zero|built to hold/, "and the legend names only marks that are drawn");
  assert.match(ja.text, /真ん中の見込みは[\d.,]+[兆億]円で、幅は付けていません[\s\S]*この数字は会社の予想と比べたものではなく/);
  assert.ok(en.traces.length >= 4 && en.traces.every((x) => /S100/.test(x)));
});

test("a figure the company does not report is a sentence, not an empty picture", () => {
  const { part, text } = draw("8058", "en"), bare = [...part.all()].find((el) => el.attrs.class === "nc-box nc-bare");
  assert.match(bare.textContent, /^Operating profit\s+.*reports have no line for operating profit/);
  assert.equal([...bare.all()].filter((el) => el.tag === "svg" || el.tag === "ol").length, 0);
  assert.doesNotMatch(text, /¥0m/);
});

test("'which beat the plain sum' is said only where the study kept that very rule at that very point", () => {
  const says = /which beat the plain sum in a test/, sagt = /この足し算を上回りました/;
  // the only shape that may say it: sales on "carry" after the half-year report, and kept there
  const world = (kept, rule = "carry", made = "carry") => { const f = structuredClone(file); f.rules.revenue.H1 = { ...f.rules.revenue.H1, rule, kept }; Object.assign(f.companies["6503"].nowcast.revenue.points[1], { rule: made }); return f; };
  assert.match(draw("6503", "en", world(true)).text, says);
  assert.match(draw("6503", "ja", world(true)).text, sagt);
  for (const f of [...[false, undefined, null, 0, 1, "true", {}].map((kept) => world(kept)), world(true, "share"), world(true, "carry", "rest"), { ...world(true), rules: {} }]) {
    const t = draw("6503", "en", f).text;
    assert.doesNotMatch(t, says);
    assert.match(t, /not shown to beat the plain sum|could be shown to beat all five simple rules/);
  }
  // kept somewhere else is not kept here
  const other = world(false);
  other.rules.revenue.start.kept = other.rules.operating_income.H1.kept = true;
  assert.doesNotMatch(draw("6503", "en", other).text, says);
});

// ---------- the file the page ships ----------
const real = json("nowcast.json");
test("the published file: every company on the page draws in both languages, says nothing was kept, and hides no middle", () => {
  assert.equal(real.synthetic, false);
  assert.ok(Object.values(real.rules).every((points) => Object.values(points).every((r) => r.kept === false)), "nothing was kept in the registered run");
  let ranges = 0, middles = 0;
  for (const code of Object.keys(index)) for (const lang of ["en", "ja"]) {
    const v = nowView(real, code, index[code].sector, comps.companies[code]?.fiscal_year_end, TODAY), ctx = contextFor(code, lang, real);
    const text = nowcast(ctx).textContent, odd = /.{0,50}(NaN|undefined|null|Invalid|\{\w+\}|\bnc_\w+|Infinity|¥0m).{0,30}/.exec(text);
    assert.equal(odd, null, `${code} ${lang}: ${odd?.[0]}`);
    assert.doesNotMatch(text, /which beat the plain sum|上回りました|made up|作り物|Nothing to show/, code);
    assert.match(text, lang === "en" ? /not been compared with the company's own and does not stand for it/ : /その代わりになるものでもありません/, code);
    for (const f of Object.values(v.targets)) for (const p of f.points) { assert.ok(p.range || isFinite(p.middle ?? NaN), `${code} ${p.point}: a range or a middle`); p.range ? ranges++ : middles++; }
  }
  assert.ok(ranges > 150 && middles > 150, `${ranges} ranges, ${middles} middles`);
});

test("a profit worked out from two other lines of the report says so, beside the figure and in its source", () => {
  for (const [lang, words] of [["en", /worked out from other lines of the income statement, because the filing has no line for it/], ["ja", /書類に営業利益の行がないため、損益計算書の他の行から計算しました/]]) {
    const { text, traces, specs } = draw("6501", lang, real);
    assert.match(text, words);
    for (const kind of ["nclast", "ncytd"]) assert.match(traces[specs.findIndex((s) => s.kind === kind && s.target === "operating_income")], words);
    assert.doesNotMatch(traces[specs.findIndex((s) => s.kind === "nclast" && s.target === "revenue")], words);
    assert.doesNotMatch(draw("6503", lang, real).text, words);
  }
});

test("where the section above shows a profit range for the same year, the two records stand side by side, once", () => {
  const forward = json("../tests/fixtures/forecasts-2026-12.json"), all = forward.record.all.operating_income["1"], text = (code, lang, f = forward) => { const ctx = contextFor(code, lang, real); ctx.state.forward = f; return nowcast(ctx).textContent; };
  for (const [lang, words] of [["en", /The section above does show a profit range for this same year/g], ["ja", /同じ年度の営業利益に幅を示しています/g]]) for (const code of ["7203", "9983"]) {
    assert.equal(text(code, lang).match(words)?.length, 1, `${code} ${lang}`);
    assert.ok(text(code, lang).includes(`(${((all.inside / all.n) * 100).toFixed(1)}%)`) || lang === "ja");
    // not where that section has no such range: no forecast file, no operating profit, or a record on the same side of the limit
    const below = structuredClone(forward);
    below.record.all.operating_income["1"].inside = Math.floor(all.n * 0.69);
    for (const [c, f] of [[code, null], ["8058", forward], [code, below]]) assert.equal(text(c, lang, f).match(words), null);
  }
});

test("a weak sector is named beside the figure the opening does not speak of", () => {
  const { inside, n } = real.record.chip_equipment.operating_income.H1;
  assert.ok(inside / n < 0.7);
  assert.match(draw("8035", "en", real).text, new RegExp(`In this sector only ${inside} of ${n} held \\([\\d.]+%\\): do not read this range as 8 in 10`));
  assert.match(draw("8035", "ja", real).text, new RegExp(`この業種では${n}件中${inside}件`));
  assert.doesNotMatch(draw("6503", "en", real).text, /In this sector only/);
});

test("the published file: last year's figures are the page's own, to the yen", () => {
  let same = 0;
  for (const [code, c] of Object.entries(comps.companies)) for (const t of ["revenue", "operating_income"]) if (typeof c.financials?.[t] === "number") { assert.equal(real.companies[code].last_year[t].value, c.financials[t], `${code} ${t}`); same++; }
  assert.ok(same > 35, String(same));
});

test("what the page says the study measured is what the study's files hold", () => {
  const { points, company_years } = JSON.parse(readFileSync(new URL("../nowcast/out/real/results.json", import.meta.url), "utf8")).narrowing.R.start_and_H1;
  assert.equal(company_years, STUDY_H1.n);
  assert.equal(points.H1.rest.crps_share_of_start.toFixed(2), STUDY_H1.errorLeft.toFixed(2));
  const row = readFileSync(new URL("../docs/NOWCAST.md", import.meta.url), "utf8").match(/\| Revenue \| H1 \| 825 \| 50\.0% \| (\d+\.\d)% \|/);
  assert.equal((row[1] / 100).toFixed(2), STUDY_H1.unreported.toFixed(2));
  const ctx = contextFor("7203", "en", real);
  const text = nowcast(ctx).textContent;
  assert.match(text, /How much of the year is already reported\?/);
  assert.match(text, /for sales over 825 company-years: after the half-year report the plain sum's error was 50% of the error of assuming no change at the start of the year, and 52% of the year was still unreported/);
  // the page never calls its own rule the closest one: the study found another of the simple rules ahead for sales
  const { share } = JSON.parse(readFileSync(new URL("../nowcast/out/real/results.json", import.meta.url), "utf8")).targets.R.H1.entries;
  assert.deepEqual([share.n, share.skill.toFixed(2)], [STUDY_H1.n, STUDY_H1.shareAhead.toFixed(2)]);
  assert.match(text, /For sales it is not the closest of the five: .* made the error 23% smaller at this point \(825 company-years\)/);
  assert.doesNotMatch(draw("6503", "en", syntheticNowcast(universe, comps, { noStart: true })).text, /What the study measured|not the closest of the five/, "never beside made-up figures");
});

test("a report that was filed again: the figure, its document and its day come from one version, and the other is named apart", () => {
  for (const [f0, period, when] of [[file, "H1", "13 Nov 2026"], [old, "Q1", "13 Aug 2023"]]) {
    const v = view("7203", f0), r = v.reports.find((x) => x.period === period), first = v.ytd(period, "revenue"), late = v.later(period, "revenue");
    assert.equal(first.value, f0.companies["7203"].reports.find((x) => x.period === period).first.ytd.revenue.value);
    assert.equal(nowcastFor(f0, "7203", "autos", "revenue").points.find((p) => p.point === period).ytd, first.value, "the range's row shows the figure the range was made from");
    assert.ok(late.value > first.value && late.doc.endsWith("A") && late.filed > r.filed);
    const { text, traces, specs } = draw("7203", "en", f0), panel = traces[specs.findIndex((s) => s.kind === "ncytd" && s.period === period && s.target === "revenue")];
    assert.match(text, /a later filing states ¥[\d.]+tn/);
    assert.match(panel, new RegExp(`Document SYNTH\\d+${period}\\s+filed ${when}[\\s\\S]*Filed again later\\s+A later filing of this report, filed \\d+ \\w+ 20\\d\\d, states this figure as [\\d,]+ yen\\. The range beside it was made before that, from the figure above\\.\\s+Document SYNTH\\d+${period}A`));
    assert.equal(v.later(period, "operating_income").value, v.ytd(period, "operating_income").value);
    assert.match(traces[specs.findIndex((s) => s.kind === "ncytd" && s.period === period && s.target === "operating_income")], /This report was filed again on .* This figure is the same there/);
  }
  assert.equal(view("6503").later("H1", "revenue"), null);
  // the kind of report is said as the file gives it
  assert.match(draw("7203", "en").traces.join("\n"), /Half-year report \(半期報告書\)\s/);
  assert.match(draw("7203", "en", old).traces.join("\n"), /Quarterly report \(四半期報告書\), second quarter/);
  assert.match(draw("7203", "ja").traces.join("\n"), /半期報告書\s+書類管理番号/);
  assert.match(draw("7203", "ja", old).traces.join("\n"), /四半期報告書（第2四半期）/);
  // a file without it names neither: the page never prints "one or the other" as if that were an answer
  const unsaid = structuredClone(file);
  for (const r of unsaid.companies["7203"].reports) delete r.kind;
  assert.match(draw("7203", "en", unsaid).traces.join("\n"), /Report on the first half of the year\s/);
});

test("every state has its own words, in both languages", () => {
  const states = { "9433": [/isn't of the usual length \(a moved year end\)/, /決算期の変更/], "9434": [/no full year to start from/, /出発点になる通期の数字がありません/], "7270": [/its annual report is due/, /提出期限を迎えています/], "7269": [/The annual report for the year to 31 Mar 2026 is out/, /有価証券報告書がすでに出ている/],
    "9432": [/After the half-year report\s+not found in EDINET's lists/, /EDINETの一覧に見つからない/], "7267": [/After the half-year report\s+not filed: the company has filed nothing with EDINET for a long time/, /長いあいだEDINETに何も提出していません/],
    "8058": [/reports have no line for operating profit, so there is none to estimate/, /営業利益を開示していない/], "7201": [/Reported for the first 6 months:\s+−¥[\d.]+bn/, /最初の6か月の実績：\s+−[\d,.]+億円/] };
  for (const [code, [en, ja]] of Object.entries(states)) { assert.match(draw(code, "en").text, en, code); assert.match(draw(code, "ja").text, ja, code); }
  assert.match(draw("9432", "en", old).text, /After the third-quarter report\s+not found in EDINET's lists/);
  assert.deepEqual(["9433", "7270", "7269"].map((c) => view(c).reason), ["irregular_period", "annual_report_due", "year_reported"]);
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
  for (const f0 of [file, old]) for (const code of Object.keys(f0.companies)) for (const lang of ["en", "ja"]) {
    const v = view(code, f0), { text, traces, specs, part } = draw(code, lang, f0);
    if (!v.ok) continue;
    drawn++;
    const kids = [...part.all()], lead = kids.findIndex((el) => el.attrs.class === "fw-big"), guide = kids.findIndex((el) => el.attrs.class === "nc-guide"), from = kids.findIndex((el) => el.attrs.class === "fw-say");
    assert.ok(from < lead && lead < guide, "whose arithmetic, the range, then what it was not compared with");
    assert.match(text, lang === "en" ? /From its filed reports:/ : /提出済みの報告書から計算/);
    assert.match(text, lang === "en" ? /Most listed companies publish their own full-year forecast; none of those are in our data, so this range has not been compared with the company's own and does not stand for it/ : /上場会社の多くは通期の業績予想を自ら公表していますが.*会社の予想と比べたものではなく、その代わりになるものでもありません/);
    assert.match(text, lang === "en" ? /made up/ : /作り物/);
    assert.match(text, lang === "en" ? /not investment advice/ : /投資助言ではなく/);
    const now = v.targets[v.lead].now.record;
    assert.ok(text.includes(String(now.n)) && text.includes(String(now.inside)), "the record stands beside the range");
    // every range in the list has its own count next to it, and every number opens a source that names a document
    for (const t of Object.values(v.targets)) for (const p of t.points.filter((x) => x.range)) assert.match(text, new RegExp(lang === "en" ? `${p.record.inside} of ${p.record.n} held at this point` : `${p.record.n}件中${p.record.inside}件が的中`));
    assert.ok(specs.length >= 3 && traces.every((x) => /S100|SYNTH/.test(x)), `${code}: ${specs.length} numbers, each with its document`);
  }
  assert.ok(drawn >= 60, String(drawn));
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
  const CODE = "7203", base = { ...structuredClone(old), companies: { [CODE]: structuredClone(old.companies[CODE]) }, record: { all: structuredClone(old.record.all), autos: structuredClone(old.record.autos) } };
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

// ---------- the study's own file (nowcast/out/smoke/nowcast.json: made-up companies, the real writer) ----------
test("the file the study writes is the file this page reads: every company draws, and both agree on which ranges may be shown", async (t) => {
  const { existsSync } = await import("node:fs"), at = process.env.NOWCAST_FILE ? new URL(`file://${process.env.NOWCAST_FILE}`) : new URL("../nowcast/out/smoke/nowcast.json", import.meta.url);
  if (!existsSync(at)) return t.skip("no smoke run of the study in this checkout");
  const smoke = JSON.parse(readFileSync(at, "utf8"));
  assert.equal(smoke.schema, SCHEMA);
  assert.equal(smoke.synthetic, true, "the smoke run is made up and says so");
  assert.deepEqual(smoke.display_rule, { band: [0.7, 0.9], min_cells: ENOUGH.n, min_years: ENOUGH.years }, "the study and the page hold the same limits");
  let ranges = 0, companies = 0;
  for (const [code, company] of Object.entries(smoke.companies)) {
    const state = (lang) => makeContext({ lang, code, sector: company.sector, peers: [], defaults: [], ev: "simple", universe, comps: { companies: {} }, index: { [code]: { name_en: `Made-up ${code}`, name_ja: `架空${code}`, sector: company.sector } }, nowcast: smoke, today: smoke.as_of }, { onResize() {}, trace() {} });
    const v = nowView(smoke, code, company.sector, undefined, smoke.as_of);
    for (const lang of ["en", "ja"]) {
      const ctx = state(lang), part = nowcast(ctx), text = part.textContent, odd = /.{0,50}(NaN|undefined|null|Invalid|\{\w+\}|\bnc_\w+|Infinity).{0,30}/.exec(text);
      assert.equal(odd, null, `${code} ${lang}: ${odd?.[0]}`);
      assert.match(text, lang === "en" ? /made up/ : /作り物/);
      if (lang === "ja") for (const id of Object.keys(smoke.methods)) assert.notEqual(STRINGS.ja[`nc_m_${id}`], undefined, `the rule ${id} has a Japanese name`);
    }
    companies++;
    for (const [target, f] of Object.entries(v.targets ?? {})) for (const p of f.points) {
      // the study's own verdict on whether a range may be shown at a point, and the page's, from the same counts
      const said = smoke.rules[target][p.point];
      if (!p.rule) continue; // no figure at this point, with the study's reason
      assert.equal(p.record?.shown ?? false, said.show_range, `${code} ${target} ${p.point}`);
      assert.deepEqual([p.record.n, p.record.inside, p.rule], [said.n, said.inside, said.rule], `${code} ${target} ${p.point}: the record printed is the record of the rule that made the range`);
      if (p.range) { ranges++; assert.ok(p.range.q10 <= p.range.q90); if (target === "revenue" && p.ytd !== null) assert.ok(p.range.q10 >= p.ytd - 1, `${code}: the range for sales does not start below what is reported`); }
    }
  }
  assert.ok(companies >= 40 && ranges >= 100, `${companies} companies, ${ranges} ranges`);
  // a point the study could not make says the study's reason, not "damaged"
  const none = Object.entries(smoke.companies).find(([, c]) => c.nowcast?.operating_income?.points?.some((p) => p.status === "none" && p.reason === "no_operating_income"));
  if (none) assert.equal(nowView(smoke, none[0], none[1].sector, undefined, smoke.as_of).targets.operating_income.reason, "no_operating_income");
});

test("the section says which day its reports go up to, and says loudly when that is more than two months ago", () => {
  assert.match(draw("7203", "en").text, /Reports filed by 30 Nov 2026 are in\./);
  assert.equal(view("7203").old, false);
  assert.equal(view("7203", file, "2027-02-01").old, false, "62 days");
  assert.equal(view("7203", file, "2027-02-02").old, true);
  const late = makeContext({ lang: "en", code: "7203", sector: "autos", peers: [], defaults: [], ev: "simple", universe, comps, index, nowcast: file, today: "2027-02-20" }, { onResize() {}, trace() {} });
  assert.match(nowcast(late).textContent, /last brought up to date with reports filed by 30 Nov 2026\. Anything filed since is missing here/);
});

test("a start-of-year range names its rule and is told apart from the range in the section above", () => {
  const { text } = draw("7203", "en");
  assert.match(text, /118 of 160 held at this point\s+·\s+rule: Start-of-year forecast, held\s+Counted against the figure in the financial statements, so it is close to, but not the same as, the range in the section above/);
  assert.match(text, /rule: Reported so far \+ the rest of last year/);
  assert.match(text, /The range above is plain addition\. It is used because no method tested could be shown to beat all five simple rules/, "sales ship as the plain sum, and the page says why");
  assert.match(draw("7203", "ja").text, /ルール：これまでの実績＋前期の残りの月/);
  // a start that is really "no change" is called that, in the list and in the panel the range opens
  const sony = draw("6758", "en");
  assert.match(sony.text, /rule: No change\s+The earlier study had no figure for this company/);
  assert.ok(sony.traces.some((x) => /Method: Start-of-year forecast, held[\s\S]*The earlier study had no figure for this company/.test(x)));
  assert.doesNotMatch(text, /earlier study had no figure/);
});

// ---------- found by use of the page on real companies ----------
test("the published file: every document a panel names was filed on the day the panel says", () => {
  // the frozen reports, and those a refresh has brought since (pipeline/extend.py)
  const archive = Object.assign({}, ...["history", "inyear", "live/history", "live/inyear"].map((part) => (existsSync(new URL(`../data/${part}/filings.json`, import.meta.url)) ? json(`${part}/filings.json`).filings : {})));
  let pairs = 0;
  for (const code of Object.keys(real.companies).filter((c) => comps.companies[c]?.financials?.revenue)) for (const panel of draw(code, "en", real).traces) {
    const [, doc, day] = /Document (S100\w+)[\s\S]*?filed (?:by )?(\d+ \w+ \d{4})/.exec(panel);
    assert.equal(day, formatDate(archive[doc].filing_date, "en"), `${code}: ${doc}`);
    pairs++;
  }
  assert.ok(pairs > 150, String(pairs));
});

test("the published file: the page claims no filing day that was not over in Japan when the panel was built", () => {
  const { as_of, generated_at } = json("inyear/manifest.json");
  assert.equal(real.as_of, as_of);
  const { upTo } = nowView(real, "7203", "autos", "2026-03-31", TODAY), over = Date.parse(`${upTo}T00:00:00+09:00`) + 864e5;
  assert.ok(over <= Date.parse(generated_at), `${upTo} was not over at ${generated_at}`);
  assert.ok(Date.parse(generated_at) - over < 864e5, "and it is the last such day");
  assert.ok(draw("7203", "en", real).text.includes(`Reports filed by ${formatDate(upTo, "en")} are in.`));
  assert.ok(draw("7203", "ja", real).text.includes(`${formatDate(upTo, "ja")}までに提出された報告書を反映しています。`));
});

test("the middle for sales is said to be on the low side, with the count of the study's own fold table", () => {
  // every scored forecast of the shipped rule at the half year, read from the table itself (nowcast/out/real/folds.csv.gz)
  const [head, ...rows] = gunzipSync(readFileSync(new URL("../nowcast/out/real/folds.csv.gz", import.meta.url))).toString("utf8").trimEnd().split("\n").map((x) => x.split(","));
  const at = Object.fromEntries(head.map((name, i) => [name, i])), cells = rows.filter((r) => r[at.target] === "R" && r[at.point] === "H1" && r[at.entry] === "rest" && r[at.scored] === "True");
  assert.ok(rows.every((r) => r.length === head.length), "no quoted commas in it");
  assert.deepEqual([cells.filter((r) => +r[at.truth] > +r[at.value]).length, cells.length], [STUDY_H1.above, STUDY_H1.n]);
  assert.equal(real.rules.revenue.H1.rule, "rest");
  for (const [code, there] of [["7203", true], ["8267", true], ["9983", false]]) {
    assert.equal(/The middle is on the low side: .* ended above it in 610 of 825 past cases \(74%\)\./.test(draw(code, "en", real).text), there, code);
    assert.equal(/この真ん中は低めです。.*過去の825件のうち610件（74%）/.test(draw(code, "ja", real).text), there, code);
  }
  for (const f of [file, old]) assert.doesNotMatch(draw("7203", "en", f).text, /on the low side/, "never beside made-up figures");
});

test("the yen marks under a picture never lie on each other, the last one, which is moved in from the edge, included", () => {
  const wide = (el) => el.textContent.length * 9; // what the stand-in for the canvas measures
  let marks = 0;
  try {
    for (const width of [240, 270, 300, 350, 390, 480, 600]) {
      Object.defineProperty(El.prototype, "clientWidth", { value: width, configurable: true });
      for (const code of Object.keys(comps.companies)) for (const lang of ["en", "ja"]) {
        if (!comps.companies[code].financials?.revenue) continue;
        for (const svg of [...nowcast(contextFor(code, lang, real)).all()].filter((el) => el.tag === "svg")) {
          const words = svg.kids.filter((el) => el.tag === "text" && !el.attrs.class);
          words.forEach((el, i) => { if (i) { marks++; const [a, b] = [words[i - 1], el]; assert.ok(b.attrs.x - a.attrs.x >= (wide(a) + wide(b)) / 2 + 2, `${code} ${lang} ${width}: "${a.textContent}" and "${b.textContent}"`); } });
        }
      }
    }
  } finally { delete El.prototype.clientWidth; }
  assert.ok(marks > 500, String(marks));
});

test("a download that breaks off is a lost connection that can be tried again; only a whole file that is not JSON is damaged", async () => {
  const { ahead } = await import("../src/view/ahead.js"), fetched = globalThis.fetch, warn = console.warn, ctx = { state: {} };
  const answer = (text) => { globalThis.fetch = async () => ({ ok: true, status: 200, text, json: async () => JSON.parse(await text()) }); };
  console.warn = () => {};
  try {
    answer(async () => { throw new TypeError("network error"); });
    await ahead.load(ctx);
    assert.deepEqual([ctx.state.forwardLost, ctx.state.forward], [true, undefined], "lost: the section keeps its button");
    answer(async () => '{"schema": ');
    await ahead.load(ctx);
    assert.deepEqual(ctx.state.forward, { unreadable: true });
  } finally { globalThis.fetch = fetched; console.warn = warn; }
});

test("months later, before the file is refreshed, no sentence says what the page cannot know", () => {
  // 20 May 2027: the year to March 2027 is over but not reported, and Fast Retailing's half-year report was due in April
  const later = (code, lang) => { const ctx = contextFor(code, lang, real); ctx.state.today = "2027-05-20"; return nowcast(ctx).textContent; };
  assert.match(later("7203", "en"), /last brought up to date with reports filed by 24 Dec 2026/);
  assert.doesNotMatch(later("7203", "en") + STRINGS.en.nc_sub, /still to come|already running/, "the year is over: what is missing is a report");
  assert.match(later("7203", "en"), /of the ¥[\d.]+tn not reported yet\./);
  assert.match(later("9983", "en"), /After the half-year report\s+not filed by 24 Dec 2026/);
  assert.match(later("9983", "ja"), /半期の報告後\s+2026年12月24日の時点で未提出/);
  assert.doesNotMatch(later("9983", "en") + later("9983", "ja"), /not filed yet|まだ提出されていません/);
});

test("an entry that has lost its list of reports doesn't deny a report its own range was made from", () => {
  const f = structuredClone(real);
  delete f.companies["7203"].reports;
  assert.equal(view("7203", f).rows.find((r) => r.point === "H1").state, "made");
  assert.match(draw("7203", "en", f).text, /After the half-year report\s+12 Nov 2026\s+now/);
});

test("the figure's name and its year are two words for a screen reader and in copied text", () => {
  for (const code of ["7203", "9983"]) for (const lang of ["en", "ja"]) {
    const say = [...draw(code, lang, real).part.all()].find((el) => el.attrs.class === "fw-say");
    assert.equal(say.kids.at(-1).tag, "small");
    assert.equal(say.kids.at(-2), " ", `${code} ${lang}`);
  }
});
