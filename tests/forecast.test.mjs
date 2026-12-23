import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as F from "../src/forecast.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
// SYNTHETIC company: P/B 1.5, profit 9 on equity 100
const co = (over = {}) => ({ financials: { net_income: 9, total_equity: 100 }, multiples: { pb: 1.5 }, flags: [], ...over });

test("the formula agrees with Python", () => {
  for (const v of read("./fixtures/SYNTHETIC_forecast_vectors.json").rows) {
    near(F.requiredLevel(v.pb, v.roe, v), v.required_level);
    near(F.pbOfFade(v.roe, 0.09, v), v.pb_at_level_9_percent);
    const c = co({ financials: { net_income: v.roe, total_equity: 1 }, multiples: { pb: v.pb } });
    near(F.requiredReturn(c, v).roeRequired, v.reading);
  }
});

test("P/B 1 means earning exactly the required return", () => {
  near(F.pbOfFade(0.08, 0.08, { r: 0.08, g: 0.02, phi: 0.5 }), 1);
  near(F.requiredLevel(1, 0.08, { r: 0.08, g: 0.02, phi: 0.5 }), 0.08);
});

test("a higher price or a higher required return asks for a higher long-run return", () => {
  const at = (pb, r) => F.requiredReturn(co({ multiples: { pb } }), { r }).roeRequired;
  assert.ok(at(2, 0.08) > at(1.5, 0.08) && at(1.5, 0.09) > at(1.5, 0.08));
});

test("the range contains the answer and unusable input gives a reason, not a number", () => {
  const r = F.requiredReturn(co());
  assert.ok(r.usable && r.range.low < r.roeRequired && r.roeRequired < r.range.high);
  assert.equal(r.assumptions.phiSource, "assumed");
  assert.equal(F.requiredReturn(co({ multiples: { pb: null } })).reason, "no_pb");
  assert.equal(F.requiredReturn(co({ financials: { net_income: null, total_equity: 100 } })).reason, "no_roe");
  assert.equal(F.requiredReturn(co({ financials: { net_income: 1, total_equity: -5 } })).reason, "no_roe");
  assert.equal(F.requiredReturn(co(), { r: 0.02, g: 0.02 }).reason, "rates");
  assert.equal(F.requiredReturn(undefined).usable, false);
  for (const reason of ["no_pb", "no_roe", "rates"]) for (const lang of ["en", "ja"]) assert.ok(F.requiredReturnText({ usable: false, reason }, lang, "X"));
});

test("persistence comes from the history once there is one, and the reader can overrule it", () => {
  const forecast = { variables: { roe: { parameters: { phi: { p50: 0.7 } } } } };
  assert.deepEqual([F.requiredReturn(co(), { forecast }).assumptions.phi, F.requiredReturn(co(), { forecast }).assumptions.phiSource], [0.7, "estimated"]);
  assert.equal(F.requiredReturn(co(), { forecast, phi: 0.2 }).assumptions.phiSource, "chosen");
});

const LOADED = /undervalu|overvalu|\bcheap|\bexpensive|\bbuy\b|\bsell\b|target price|price target|mispric|upside|割安|割高|買い|売り(?!上)|目標株価/i;
test("texts exist in both languages and never judge", () => {
  const r = F.requiredReturn(co({ financials: { net_income: -3, total_equity: 100 }, flags: ["discontinued_operations_present"] }));
  assert.deepEqual(r.caveats, ["discontinued", "loss_year"]);
  const en = F.requiredReturnText(r, "en", "SYNTHETIC Co."), ja = F.requiredReturnText(r, "ja", "SYNTHETIC社");
  assert.match(en, /1\.50 times book value/);
  assert.match(ja, /PBRは1\.50倍/);
  for (const t of [en, ja]) assert.doesNotMatch(t, LOADED);
  assert.doesNotMatch(en, /[ぁ-ん]/);
});

test("the reading works on every company of the committed comps.json", () => {
  const companies = Object.values(read("../data/comps.json").companies).filter((c) => c.multiples?.pb > 0);
  assert.ok(companies.length >= 20);
  for (const c of companies) {
    const r = F.requiredReturn(c);
    assert.ok(r.usable, c.code);
    // put the answer back in: it must give the traded P/B
    const { g } = r.assumptions;
    near(F.pbOfFade(r.roeNow * (1 + g), r.roeRequired * (1 + g), r.assumptions), c.multiples.pb, 1e-6);
  }
});

test("half-life and fade path", () => {
  near(F.halfLife(0.5), 1);
  assert.equal(F.halfLife(1), Infinity);
  assert.deepEqual(F.fadePath(0.2, 0.1, 0.5, 2).map((p) => +p.value.toFixed(6)), [0.2, 0.15, 0.125]);
});

test("without forecast.json there is no fan and the text says why", () => {
  for (const none of [null, undefined, {}, { schema: 1, companies: {} }]) {
    assert.equal(F.hasForecast(none), false);
    assert.equal(F.fanFor(none, "7203", "roe"), null);
    assert.match(F.accuracyText(none, "roe", "en"), /aren't enough past years/);
    assert.match(F.accuracyText(none, "roe", "ja"), /検証できていません/);
  }
});

test("backtest wording follows the verdict and always names how few years there are", () => {
  const with_ = (verdict, skill) => ({ schema: 1, companies: { X: {} }, variables: { roe: { evaluation: { forecasts: 110, companies: 56, forecast_years: 2,
    methods: { fade: { skill, verdict, coverage: { 80: 0.77 } } } } } } });
  assert.match(F.accuracyText(with_("better", 0.06), "roe", "en"), /6% smaller.*77% of the time.*only 2 years/);
  assert.match(F.accuracyText(with_("worse", -0.06), "roe", "en"), /6% larger/);
  assert.match(F.accuracyText(with_("no_clear_difference", 0.01), "roe", "en"), /did not clearly/);
  for (const v of ["better", "worse", "no_clear_difference"]) assert.match(F.accuracyText(with_(v, 0.1), "roe", "ja"), /2年分だけ/);
});
