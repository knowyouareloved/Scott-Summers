// The rules of the game and its data, against the study's own frozen files: `node --test home/tests/*.test.mjs`
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readCases, daily, random, sets, shuffled, score, total, clamp, minus, mark, signed, dayNumber, readKept, meet, add, record, roundsNeeded, ROUNDS } from "../game.js";

const at = (p) => new URL(`../../${p}`, import.meta.url), json = (p) => JSON.parse(readFileSync(at(p), "utf8"));
const file = json("home/cases.json"), sources = json("home/sources.json"), game = readCases(file), R = game.rounds, GONE = game.gone;
const table = (() => {
  const [head, ...rows] = gunzipSync(readFileSync(at("tokyo-comps/nowcast/out/real/folds.csv.gz"))).toString("utf8").trim().split("\n").map((l) => l.split(","));
  const c = Object.fromEntries(head.map((h, i) => [h, i])), found = new Map();
  for (const r of rows) if (r[c.target] === "R" && r[c.point] === "H1" && r[c.scored] === "True" && ["rest", "share"].includes(r[c.entry])) found.set(`${r[c.code]}/${r[c.fy_end]}/${r[c.entry]}`, Object.fromEntries(head.map((h, i) => [h, r[i]])));
  return found;
})();
const million = (v) => Math.round(v / 1e6), near = (a, b, why) => assert.ok(Math.abs(a - b) <= 1 + b * 1e-6, `${why}: ${a} and ${b}`); // the table keeps nine decimals of a logarithm

test("every number of every case equals the study's frozen fold table", () => {
  assert.equal(file.scored, [...table.keys()].filter((k) => k.endsWith("/rest")).length);
  assert.equal(file.cases.length + file.left_out.length, file.scored);
  for (const [i, [code, fy, lastHalf, lastFull, half, full, own, low, high]] of file.cases.entries()) {
    const rest = table.get(`${code}/${fy}/rest`), share = table.get(`${code}/${fy}/share`), k = `${code} ${fy}`;
    assert.equal(half, million(+rest.ytd), k);
    near(lastHalf, million(rest.ytd / Math.exp(rest.y)), k); // last year's first half, from the change the table holds
    near(lastFull - lastHalf, million(+rest.rest_prev), k);
    near(full, million(Math.exp(rest.truth)), k);
    near(half + lastFull - lastHalf, million(Math.exp(rest.value)), `${k}: the plain sum`);
    near(own, million(Math.exp(share.value)), k);
    near(low, million(Math.exp(rest.q10)), k); near(high, million(Math.exp(rest.q90)), k);
    const [report, filed, annual, annualFiled] = sources.filings[i];
    assert.equal(report, rest.doc_id); assert.equal(filed, rest.origin); assert.equal(annualFiled, rest.truth_filed_on);
    assert.match(annual, /^S100[0-9A-Z]{4}$/);
  }
  assert.equal(sources.filings.length, file.cases.length);
});

test("a case is left out only for a reason that never looks at anyone's error", () => {
  const why = Object.groupBy(file.left_out, (x) => x[2]);
  assert.deepEqual(Object.keys(why).sort(), ["rebased", "restated", "standard"]);
  assert.deepEqual([why.standard.length, why.restated.length, why.rebased.length], [6, 11, 7]); // the six the paper names in section 1
  for (const [code, fy, reason] of file.left_out) assert.equal(table.get(`${code}/${fy}/rest`).restated === "True" || reason !== "restated", true);
  assert.ok(why.rebased.some(([code, fy]) => code === "9434" && fy === "2020-03-31")); // SoftBank: +30% against last year as first reported, +4% by its own report
  for (const [code, fy] of file.cases) assert.equal(table.get(`${code}/${fy}/rest`).restated, "False");
});

test("the figures printed add up, and the sum is the sum of what is printed", () => {
  for (const r of R) {
    assert.equal(minus(r.sum, r.half), minus(100, r.last));
    assert.ok(r.last > 0 && r.last < 100 && r.half <= r.full && r.low < r.high, r.id);
    assert.ok(r.usual >= 20 && r.usual <= 85, `${r.id} ${r.usual}`);
    for (const g of [r.half, r.sum, 100, 123.4]) { const s = score(r, g); assert.equal(s.gain, minus(s.sum, s.you)); }
    assert.equal(score(r, r.sum).gain, 0); // whoever says the sum is level with it
    assert.ok(Math.abs(score(r, 200).gain) <= Math.abs(minus(200, r.sum)) + 1e-9); // nobody gains or loses more than they moved
  }
});

test("a trick does not pay: a hair above the sum wins most rounds and gains next to nothing", () => {
  const s = R.map((r) => score(r, minus(r.sum, -0.1)).gain), won = s.filter((g) => g > 0).length / R.length;
  assert.ok(won > 0.7, "the full year mostly ended above the sum");
  assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) / R.length) < 0.1);
});

test("the day's ten: the same for everybody, ten companies, nothing twice before the list is through", () => {
  const cycle = sets(R, 1, GONE).length;
  assert.ok(cycle >= 78 && cycle <= Math.floor(R.length / ROUNDS), `${cycle}`);
  const day = (n) => new Date(Date.UTC(2026, 11, 25 + n)).toISOString().slice(0, 10), met = new Set();
  for (let n = 0; n < cycle; n++) { const set = daily(R, day(n), GONE); assert.equal(new Set(set.map((r) => r.code)).size, ROUNDS); for (const r of set) { assert.ok(!met.has(r.id)); met.add(r.id); } }
  assert.notDeepEqual(daily(R, day(cycle), GONE).map((r) => r.id), daily(R, day(0), GONE).map((r) => r.id));
  assert.equal(daily(R, day(-3), GONE).length, ROUNDS, "a clock that is behind");
  assert.equal(dayNumber("2026-12-25"), 1);
  // pinned: if this changes, everybody's day changes
  assert.deepEqual(daily(R, "2026-12-25", GONE).map((r) => r.id).slice(0, 3), PINNED);
});
const PINNED = ["2267/2023-03-31", "8282/2020-03-31", "9506/2020-03-31"];

test("when a case leaves the list, only its own place in the days changes", () => {
  const cut = [R[10]], left = R.filter((r) => !cut.includes(r)), gone = [[10, R[10].code]], before = sets(R, 1), after = sets(left, 1, gone); let moved = 0;
  assert.equal(after.length, before.length);
  before.forEach((set, d) => { assert.equal(new Set(after[d].map((r) => r.code)).size, ROUNDS); set.forEach((r, k) => { if (r === after[d][k]) return; moved += 1; assert.ok(cut.includes(r), r.id); }); });
  assert.equal(moved, before.flat().filter((r) => cut.includes(r)).length); assert.equal(new Set(after.flat().map((r) => r.id)).size, after.length * ROUNDS);
});

test("the draw is even: every place of the shuffle gets every case about as often", () => {
  const hits = Array(20).fill(0);
  for (let s = 0; s < 20000; s++) hits[shuffled(20, s)[0]] += 1;
  const chi = hits.reduce((n, h) => n + (h - 1000) ** 2 / 1000, 0);
  assert.ok(chi < 43.8, `chi-square ${chi} on 19 degrees`); // 0.1%
});

test("free play asks for what this player has not met", () => {
  const seen = new Set(R.filter((_, i) => i % 20).map((r) => r.id));
  assert.ok(random(R, 5, (id) => seen.has(id)).every((r) => !seen.has(r.id)));
  assert.equal(random(R, 5, () => true).length, ROUNDS, "all met: from the whole list again");
});

test("how many rounds: about 50 for a player as good as the own-share rule, recomputed from the cases", () => {
  const gains = file.cases.map(([, , a, b, h, f, o]) => ((Math.abs(h + b - a - f) - Math.abs(o - f)) / b) * 100);
  const mean = gains.reduce((x, y) => x + y, 0) / gains.length, sd = Math.sqrt(gains.reduce((n, g) => n + (g - mean) ** 2, 0) / (gains.length - 1));
  assert.ok(Math.abs(mean - file.own_gain.mean) < 1e-3 && Math.abs(sd - file.own_gain.sd) < 1e-3);
  assert.equal(game.need, roundsNeeded({ mean, sd }));
  assert.equal(Math.round(game.need / 10) * 10, 50);
});

test("guesses, marks and totals", () => {
  const r = R[0];
  assert.equal(clamp(r, 1), r.half); assert.equal(clamp(r, 1e9), 300); assert.equal(clamp(r, 101.26), 101.3);
  assert.deepEqual([0.1, 0, -0.1].map(mark), ["○", "△", "×"]);
  assert.deepEqual([1.25, 0, -3].map(signed), ["+1.3", "0.0", "−3.0"]);
  const set = daily(R, "2026-12-25", GONE), t = total(set, set.map((x) => x.own));
  assert.equal(t.gain, t.ownGain); assert.equal(t.n, 10); assert.equal(minus(t.sum, t.you), t.gain);
});

test("what is kept: only the first answer counts, a new day starts anew, damage starts afresh", () => {
  const kept = readKept(null, "2026-12-25");
  meet(kept, R[0], 2); meet(kept, R[0], 9); meet(kept, R[1], -1); kept.guesses.push(100);
  assert.deepEqual(record(kept), { n: 2, mean: 0.5 });
  assert.deepEqual(readKept(JSON.stringify(kept), "2026-12-25"), kept);
  assert.deepEqual(readKept(JSON.stringify(kept), "2026-12-26"), { ...kept, day: "2026-12-26", guesses: [] });
  for (const bad of ["{", "null", "[]", '{"v":2}', '{"v":1,"day":"2026-12-25","guesses":["x"],"met":{"a":"b"}}']) assert.deepEqual(readKept(bad, "2026-12-25"), { v: 1, day: "2026-12-25", guesses: [], met: {} });
});

test("a guess is never given to another company: 29 December for somebody who began the day before the list changed", () => {
  const set = daily(R, "2026-12-29", GONE), old = set.map((r) => r.id); assert.equal(old[1], "6920/2020-06-30"); old[1] = "9433/2026-03-31"; // KDDI stood there until its two years were found to be on two bases
  const store = JSON.stringify({ v: 1, day: "2026-12-29", guesses: [101, 102, 103, 104], met: Object.fromEntries(old.slice(0, 4).map((id) => [id, 1])) });
  let kept = readKept(store, "2026-12-29", set); assert.deepEqual(kept.guesses, [101], "the day goes on at the new company"); assert.equal(Object.keys(kept.met).length, 4, "the record keeps every round played");
  kept = add(store, { day: "2026-12-29", free: false, guesses: [101, 150], set }, set[1], 3); assert.deepEqual(kept.guesses, [101, 150]); assert.deepEqual(readKept(JSON.stringify(kept), "2026-12-29", set).guesses, [101, 150]);
  for (const day of ["2026-12-28", "2026-12-30"]) { const same = daily(R, day, GONE); assert.deepEqual(readKept(JSON.stringify({ v: 1, day, guesses: [101, 102], met: { [same[0].id]: 1, [same[1].id]: 1 } }), day, same).guesses, [101, 102]); }
});
