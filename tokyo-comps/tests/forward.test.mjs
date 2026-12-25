// The year ahead: what src/forward.js hands out, and above all what it refuses to.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SCHEMA, forecastFor, forwardMultiple, forwardPrices, forwardView, hasForward, pastOf, peerForward, recordFor } from "../src/forward.js";
import { valueOf } from "../src/trace.js";
import { syntheticForecasts } from "./fixtures/forecasts.mjs";

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
// the comparison file of the day these fixtures were written for: a refresh renews data/comps.json, and the years named below would move on
const universe = json("universe.json"), comps = json("../tests/fixtures/comps-2026-12.json");
const made = () => structuredClone(syntheticForecasts(universe, comps));
const sectorOf = (code) => Object.keys(universe.sectors).find((s) => code in universe.sectors[s].companies);

test("a committed forecast file holds no made-up numbers", () => {
  const file = new URL("../data/forecasts.json", import.meta.url);
  if (!existsSync(file)) return;
  const real = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(real.schema, SCHEMA);
  assert.equal(real.synthetic, false, "synthetic forecasts must not be published beside real companies");
});

test("no range without its record", () => {
  const file = made();
  assert.equal(forecastFor(file, "7203", "autos", "revenue").steps.length, 2);
  delete file.record.all.revenue["2"]; delete file.record.autos.revenue["2"];
  assert.deepEqual(forecastFor(file, "7203", "autos", "revenue").steps.map((s) => s.h), [1], "the untested second year goes");
  file.record = {};
  assert.deepEqual(forecastFor(file, "7203", "autos", "revenue"), { ok: false, reason: "no_record" });
});

test("a sector's own record needs enough forecasts, else all companies' is used and named so", () => {
  const file = made();
  assert.equal(recordFor(file, "autos", "revenue").own, true);
  const retail = recordFor(file, "retail", "revenue");
  assert.deepEqual([retail.own, retail.n], [false, 160]);
  assert.equal(recordFor(file, "nowhere", "revenue").n, 160);
});

test("ranges that held too rarely, or suspiciously often, are not shown, and the reason has the count", () => {
  const file = made();
  const at = (inside) => { Object.assign(file.record.all.revenue["1"], { n: 40, inside }); return forecastFor(file, "7203", "autos", "revenue"); };
  assert.deepEqual([27, 28, 36, 37].map((k) => at(k).ok), [false, true, true, false]);
  assert.deepEqual([at(27).reason, at(27).record.inside], ["range_failed", 27]);
  assert.deepEqual([28, 29, 30, 31].map((k) => at(k).steps[0].record.low), [true, true, false, false], "well under the aim is shown and said");
  // a sector's own bad luck is printed, and doesn't decide
  Object.assign(file.record.autos.revenue["1"], { n: 24, inside: 14 });
  const kept = at(32).steps[0].record;
  assert.deepEqual([kept.own, kept.inside, kept.overall], [true, 14, { n: 40, inside: 32 }]);
});

test("a method counts as better only when the study kept it", () => {
  const file = made();
  assert.equal(forecastFor(file, "7203", "autos", "revenue").kept, false);
  file.methods.pooled.kept = true;
  assert.equal(forecastFor(file, "7203", "autos", "revenue").kept, true);
});

test("a forecast ends when the report on its year is due", () => {
  const f = (today) => forecastFor(made(), "7203", "autos", "revenue", today);
  assert.deepEqual(f("2027-06-30").steps.map((x) => x.h), [1, 2]);
  assert.deepEqual(f("2027-07-01").steps.map((x) => x.h), [2]);
  assert.equal(f("2028-07-01").reason, "stale");
});

test("quantiles out of order are not drawn", () => {
  const file = made();
  file.companies["7203"].forecasts.revenue.horizons[0].q25 = 1;
  assert.equal(forecastFor(file, "7203", "autos", "revenue").ok, false);
});

test("no file, another schema, a company that isn't in it, a reason from the lab", () => {
  for (const file of [null, {}, { schema: 1, companies: { 7203: {} } }]) { assert.equal(hasForward(file), false); assert.equal(forwardView(file, "7203", "autos").reason, "no_file"); }
  const file = made();
  assert.equal(forwardView(file, "0000", "autos").reason, "not_covered");
  for (const t of Object.keys(file.companies["7203"].forecasts)) file.companies["7203"].forecasts[t] = { status: "none", reason: "short_history" };
  assert.deepEqual([forwardView(file, "7203", "autos").ok, forwardView(file, "7203", "autos").reason], [false, "short_history"]);
});

test("a forecast made before the newest report is out of date", () => {
  const file = made(), filed = comps.companies["7203"].fiscal_year_end;
  assert.equal(forwardView(file, "7203", "autos", filed).stale, false);
  file.companies["7203"].base_fy = "2025-03-31";
  assert.equal(forwardView(file, "7203", "autos", filed).stale, true);
});

test("the line breaks where the accounting standard changes, and nowhere else", () => {
  const past = pastOf(forwardView(made(), "7203", "autos"), "revenue");
  assert.equal(past.filter((p) => p.breaks).length, 1);
  const at = past.findIndex((p) => p.breaks);
  assert.notEqual(past[at].standard, past[at - 1].standard);
});

test("a forward multiple is EV over the forecast: more profit, lower multiple; a possible loss has no upper end", () => {
  const file = made(), m = forwardMultiple(file, comps, "7203", "autos", "fw_ev_oi"), c = comps.companies["7203"];
  assert.ok(m.lo < m.mid && m.mid < m.hi);
  assert.equal(m.mid, c.market.enterprise_value / file.companies["7203"].forecasts.operating_income.horizons[0].q50);
  assert.equal(m.now, c.market.enterprise_value / c.financials.operating_income);
  const step = file.companies["7203"].forecasts.operating_income.horizons[0];
  step.q05 = -2; step.q10 = -1;
  assert.equal(forwardMultiple(file, comps, "7203", "autos", "fw_ev_oi").hi, null);
  Object.assign(step, { q25: -1, q50: -0.5 });
  assert.equal(forwardMultiple(file, comps, "7203", "autos", "fw_ev_oi").reason, "loss_likely");
});

test("a peer priced at its own multiple gives back its own price", () => {
  // forecast = last year's figure and all peers at the target's multiple: the implied price must be today's
  const file = made(), code = "6503", me = comps.companies[code], peers = ["6501", "6752"], alike = structuredClone(comps), own = me.market.enterprise_value / me.financials.revenue;
  for (const c of [code, ...peers]) {
    const last = comps.companies[c].financials.revenue;
    alike.companies[c].market.enterprise_value = c === code ? me.market.enterprise_value : own * last;
    for (const h of file.companies[c].forecasts.revenue.horizons ?? []) for (const q of Object.keys(h)) if (q[0] === "q") h[q] = last;
  }
  const r = forwardPrices(file, alike, code, peers, sectorOf, "fw_ev_sales", valueOf(me, "shares_now"));
  assert.equal(r.ok, true);
  for (const v of [r.peers.low, r.peers.high, r.forecast.low, r.forecast.high]) assert.ok(Math.abs(v / me.market.price - 1) < 1e-9, `${v} and ${me.market.price}`);
  assert.equal(peerForward(file, alike, peers, sectorOf, "fw_ev_sales").next.n, 2);
});

test("each year of a forecast names the rule that made it, not the rule of another year", () => {
  const file = made(), f = file.companies["7203"].forecasts.revenue;
  file.methods.rw = { name_en: "No change", name_ja: "前年並み", note_en: "n", note_ja: "n", kept: false };
  f.method = "rw"; f.horizons[0].method = "rw"; f.horizons[1].method = "pooled";
  const got = forecastFor(file, "7203", "autos", "revenue");
  assert.deepEqual(got.steps.map((s) => s.method), ["rw", "pooled"]);
  assert.equal(got.method, "rw");
  // a file written before steps carried a method: the target's stands for each
  delete f.horizons[0].method; delete f.horizons[1].method;
  assert.deepEqual(forecastFor(file, "7203", "autos", "revenue").steps.map((s) => s.method), ["rw", "rw"]);
});

test("a year whose range failed is not followed by a later year's range once its own report is due", () => {
  // Sales one year ahead has no range (648 of 942); two years ahead passed narrowly and is not shown "because it would
  // make no sense without the first year" (README). When the first year's report came due, the page skipped that
  // year and showed the two-year range after all, and an EV/Sales "on next year's forecast" built on it.
  const file = new URL("../data/forecasts.json", import.meta.url);
  if (!existsSync(file)) return;
  const real = JSON.parse(readFileSync(file, "utf8"));
  const before = forecastFor(real, "7203", "autos", "revenue", "2027-06-30"), after = forecastFor(real, "7203", "autos", "revenue", "2027-07-01");
  assert.deepEqual([before.ok, before.reason, before.record.inside], [false, "range_failed", 648]);
  assert.deepEqual([after.ok, after.reason, after.record], [false, "stale", undefined], "no range, and no middle estimate for a year that is over");
  assert.equal(forwardMultiple(real, comps, "7203", "autos", "fw_ev_sales", "2027-07-01").ok, false);
  // margin: the first year is shown until it is due, and the failed second year never is
  assert.deepEqual(forecastFor(real, "7203", "autos", "operating_margin", "2027-06-30").steps.map((s) => s.h), [1]);
  assert.equal(forecastFor(real, "7203", "autos", "operating_margin", "2027-07-01").reason, "range_failed");
});
