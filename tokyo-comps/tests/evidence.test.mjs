// SYNTHETIC inputs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pricingErrors, errorSummary, signTest, holm, comparePairs, whichMultiple, whichMultipleText,
  returnOnEquity, impliedCostOfEquity, justifiedPB, fitLine, rankCorrelation, fitWithSensitivity,
} from "../src/evidence.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const co = (code, pe, extra = {}) => ({ code, sector: "s", financials: { net_income: 10 },
  market: { price: 10 * pe, market_cap: 10 * pe }, multiples: { pe }, ...extra });

test("each company is priced by its peers only", () => {
  const rows = pricingErrors([co("A", 10), co("B", 20), co("C", 40)], "pe");
  // A: median(20, 40) = 30x against its own 10x.
  close(rows[0].error, Math.log(3));
  close(rows[1].error, Math.log(25 / 20));
  close(rows[2].error, Math.log(15 / 40));
});

test("a method that leaves no equity value counts as the worst error", () => {
  const cs = [co("A", 10), co("B", 20), co("C", 40)];
  const rows = pricingErrors(cs, "pe", { implied: (x, c) => (c.code === "A" ? -5 : x) });
  assert.equal(rows[0].failed, true);
  const s = errorSummary(rows);
  assert.equal(s.failed, 1);
  assert.equal(s.hi, Infinity);
});

test("loss makers and lone companies are left out", () => {
  assert.equal(pricingErrors([co("A", 10), co("B", 20), co("C", null)], "pe").length, 0);
});

test("sign test is the exact binomial", () => {
  close(signTest(5, 0), 2 / 32);
  close(signTest(3, 3), 1);
  close(signTest(9, 1), (2 * 11) / 1024);
  assert.equal(signTest(0, 0), 1);
});

test("Holm steps down and never decreases", () => {
  const a = holm([0.01, 0.04, 0.03]);
  close(a[0], 0.03); close(a[2], 0.06); close(a[1], 0.06);
  assert.deepEqual(holm([0.9, 0.8]), [1, 1]);
});

test("five sectors can never reach 5%, so no method is declared best", () => {
  const cs = [];
  for (let s = 0; s < 5; s++) for (let i = 0; i < 4; i++) {
    cs.push({ ...co(`${s}${i}`, 10 + i / 100), sector: `s${s}`, multiples: { pe: 10 + i / 100, pb: 1 + i } ,
      financials: { net_income: 10, total_equity: (100 + i / 10) / (1 + i) } });
  }
  const r = whichMultiple(cs, ["pe", "pb"]);
  assert.equal(r.pairs[0].sectors.wins, 5);
  close(r.pairs[0].sectors.p, 0.0625);
  assert.equal(r.best, null);
  assert.match(whichMultipleText(r), /cannot tell/);
  assert.match(whichMultipleText(r, "ja"), /判断できません/);
});

test("pairs only use companies both methods can price", () => {
  const row = (code, abs) => ({ code, sector: "s", abs });
  const [p] = comparePairs({ a: [row("1", 0.1), row("2", 0.5)], b: [row("2", 0.2), row("3", 0.1)] });
  assert.deepEqual([p.n, p.wins, p.losses], [1, 0, 1]);
});

test("residual-income identity: implied r and justified P/B invert each other", () => {
  const c = { financials: { net_income: 12, total_equity: 100 }, multiples: { pb: 1.5 } };
  close(returnOnEquity(c), 0.12);
  close(impliedCostOfEquity(c, 0), 0.08);
  const r = impliedCostOfEquity(c, 0.02);
  close(justifiedPB(0.12, r, 0.02), 1.5);
  assert.equal(impliedCostOfEquity(c, 0.12), null);
  assert.equal(justifiedPB(0.1, 0.02, 0.02), null);
});

test("line fit, rank correlation and sensitivity", () => {
  const f = fitLine([{ x: 0, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 5 }]);
  close(f.slope, 2); close(f.intercept, 1); close(f.r2, 1);
  assert.equal(fitLine([{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 1, y: 3 }]), null);
  close(rankCorrelation([{ x: 1, y: 1 }, { x: 2, y: 100 }, { x: 3, y: 101 }]), 1);
  // One outlier carries the whole slope.
  const pts = [[1, 1], [2, 1], [3, 1], [10, 9]].map(([x, y], i) => ({ x, y, code: `${i}`, sector: i < 2 ? "a" : "b" }));
  const s = fitWithSensitivity(pts);
  close(s.withoutCompany.lo, 0);
  assert.equal(s.withoutCompany.loWithout, "3");
});
