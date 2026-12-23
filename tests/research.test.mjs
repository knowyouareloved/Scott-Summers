// The site's modules and research/study.py (Python) must reach the same numbers.
// Inputs are frozen in research/out/, so a monthly data refresh can't break this.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { METHODS } from "../src/valuation.js";
import { VIEWS, evBridge, comparableEarnings, impliedPriceInView } from "../src/bridge.js";
import { fragility } from "../src/fragility.js";
import { bootstrapInterval } from "../src/smallsample.js";
import {
  comparePairs, errorSummary, fitWithSensitivity, impliedCostOfEquity, marginPoints, pbRoePoints, pricingErrors, whichMultiple,
} from "../src/evidence.js";

const read = (f) => JSON.parse(readFileSync(new URL(`../research/out/${f}`, import.meta.url)));
const inputs = read("inputs.json"), py = read("results.json");
const all = Object.values(inputs);
const extra = (c) => c.extra;
const peers = (c) => all.filter((p) => p !== c && p.sector === c.sector);

function same(js, python, what) {
  if (python === "inf") return assert.equal(js, Infinity, what);
  if (python === null || js === null || js === undefined) return assert.equal(js ?? null, python, what);
  assert.ok(Math.abs(js - python) <= 1e-9 * Math.max(1, Math.abs(python)), `${what}: js ${js}, python ${python}`);
}
const sameSummary = (s, p, what) => {
  for (const k of ["n", "failed", "median", "lo", "hi", "coverage"]) same(s[k], p[k], `${what} ${k}`);
};

test("EV in all three views", () => {
  for (const c of all) for (const v of VIEWS) {
    const b = evBridge(c, v, extra(c)), p = py.views[c.code][v];
    same(b.ev, p.ev, `${c.code} ${v} EV`);
    same(b.multiples.ev_sales, p.ev_sales, `${c.code} ${v} EV/Sales`);
    same(b.multiples.ev_ebitda, p.ev_ebitda, `${c.code} ${v} EV/EBITDA`);
    assert.equal(b.applies, p.applies);
  }
});

test("the simple view is the pipeline's enterprise value", () => {
  for (const c of all) same(evBridge(c, "simple").ev / c.market.enterprise_value, 1, `${c.code}`);
});

test("comparable P/E", () => {
  for (const c of all) same(comparableEarnings(c, extra(c)).peAdjusted, py.comparable_pe[c.code], c.code);
});

test("fragility of every company on every multiple", () => {
  for (const c of all) for (const m of METHODS) {
    const j = fragility(c, peers(c), m), p = py.fragility[c.code][m], what = `${c.code} ${m}`;
    assert.equal(j.level, p.level, what);
    if (!p.total) continue;
    assert.deepEqual([j.side, j.subsets.same, j.subsets.total, [...j.leaveOneOut.flippers].sort()],
      [p.side, p.same, p.total, [...p.flippers].sort()], what);
    same(j.base.premium, p.premium, what);
  }
});

test("exact bootstrap against brute force", () => {
  for (const [code, p] of Object.entries(py.bootstrap)) {
    const b = bootstrapInterval(peers(inputs[code]).map((c) => c.multiples.pb));
    same(b.lo, p.lo, code); same(b.hi, p.hi, code); assert.equal(b.distinct, p.distinct);
  }
});

test("pricing errors, pairs and Holm", () => {
  const r = whichMultiple(all);
  for (const m of METHODS) {
    sameSummary(r.summary[m], py.errors[m], m);
    sameSummary(errorSummary(pricingErrors(all, m, { estimator: "harmonic" })), py.errors_harmonic[m], `${m} harmonic`);
  }
  r.pairs.forEach((x, i) => {
    const p = py.pairs[i];
    assert.deepEqual([x.a, x.b, x.n, x.wins, x.losses, x.sectors.wins, x.sectors.losses],
      [p.a, p.b, p.n, p.wins, p.losses, p.sector_wins, p.sector_losses]);
    same(x.p, p.p, "p"); same(x.pHolm, p.p_holm, "Holm"); same(x.sectors.p, p.sector_p, "sector p");
  });
});

test("pricing errors with adjusted EV", () => {
  for (const m of ["ev_sales", "ev_ebitda"]) {
    const rows = {};
    for (const v of VIEWS) {
      rows[v] = pricingErrors(all, m, { multiple: (c) => evBridge(c, v, extra(c)).multiples[m],
        implied: (x, c) => impliedPriceInView(m, x, c, v, extra(c)) });
      sameSummary(errorSummary(rows[v]), py.errors_variants[`${m} ${v}`], `${m} ${v}`);
    }
    for (const v of ["adjusted", "industrial"]) {
      const [x] = comparePairs({ [v]: rows[v], simple: rows.simple }), p = py.variant_pairs[`${m} ${v} vs ${m} simple`];
      assert.deepEqual([x.n, x.wins, x.losses], [p.n, p.wins, p.losses]);
    }
  }
});

test("P/B-ROE and margin fits", () => {
  for (const [points, p] of [[pbRoePoints(all), py.pb_roe], [marginPoints(all), py.ev_ebitda_margin],
    [pbRoePoints(all.filter((c) => c.code !== "9983")), py.pb_roe_without_9983]]) {
    const f = fitWithSensitivity(points);
    for (const [a, b] of [[f.n, p.n], [f.slope, p.slope], [f.intercept, p.intercept], [f.r2, p.r2], [f.rank, p.rank],
      [f.withoutCompany.lo, p.slope_lo], [f.withoutCompany.hi, p.slope_hi],
      [f.withoutSector.lo, p.sector_lo], [f.withoutSector.hi, p.sector_hi]]) same(a, b, "fit");
    assert.deepEqual([f.withoutCompany.loWithout, f.withoutCompany.hiWithout], [p.without_lo, p.without_hi]);
  }
  for (const c of all) for (const g of [0, 0.01, 0.02]) {
    same(impliedCostOfEquity(c, g), py.implied_r[c.code]?.[g] ?? null, `${c.code} r`);
  }
});
