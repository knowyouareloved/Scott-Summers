// SYNTHETIC inputs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  median, mean, harmonicMean, leaveOneOut, subsetEstimates, choose, MAX_ENUMERATED,
  medianIntervalCoverage, medianInterval, exactBootstrap, bootstrapInterval, weightedQuantile,
} from "../src/smallsample.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("averages: the harmonic mean resists one huge multiple and needs positive values", () => {
  close(harmonicMean([10, 20, 45]), 3 / (1 / 10 + 1 / 20 + 1 / 45));
  close(mean([10, 20, 45]), 25);
  close(median([10, 20, 45]), 20);
  assert.equal(harmonicMean([10, -5]), null);
  assert.equal(harmonicMean([]), null);
  // The harmonic mean of P/Es is the P/E of the average earnings yield.
  close(1 / harmonicMean([10, 20]), (1 / 10 + 1 / 20) / 2);
});

test("leave one out drops each value once and ignores nulls", () => {
  assert.deepEqual(leaveOneOut([1, null, 2, 9]).map((r) => r.estimate), [5.5, 5, 1.5]);
  assert.deepEqual(leaveOneOut([1]), []);
});

test("every subset of two or more is listed", () => {
  for (const n of [2, 3, 5, 6]) {
    const xs = Array.from({ length: n }, (_, i) => i + 1);
    assert.equal(subsetEstimates(xs).length, 2 ** n - n - 1);
  }
  assert.equal(subsetEstimates(new Array(MAX_ENUMERATED + 1).fill(1)), null);
});

test("order-statistic coverage is the binomial result", () => {
  close(medianIntervalCoverage(2), 0.5);
  close(medianIntervalCoverage(5), 0.9375);
  close(medianIntervalCoverage(6), 0.96875);
  close(medianIntervalCoverage(9, 2), 1 - 2 * (1 + 9) / 512);
  assert.equal(medianIntervalCoverage(5, 3), null);
  assert.equal(choose(10, 3), 120);
});

test("no 95% interval for the median exists with five peers", () => {
  const five = medianInterval([5, 1, 3, 2, 4]);
  assert.deepEqual([five.lo, five.hi, five.reached], [1, 5, false]);
  const nine = medianInterval([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual([nine.lo, nine.hi, nine.k, nine.reached], [2, 8, 2, true]);
});

test("exact bootstrap matches brute force over all n^n resamples", () => {
  const xs = [3, 7, 8, 20];
  const brute = new Map();
  for (let i = 0; i < 256; i++) {
    const s = [i & 3, (i >> 2) & 3, (i >> 4) & 3, (i >> 6) & 3].map((j) => xs[j]);
    const m = median(s);
    brute.set(m, (brute.get(m) || 0) + 1 / 256);
  }
  const dist = exactBootstrap(xs);
  assert.equal(dist.length, brute.size);
  dist.forEach((d) => close(d.p, brute.get(d.value)));
  close(dist.reduce((a, d) => a + d.p, 0), 1);
});

test("with three peers the bootstrap interval is just the range", () => {
  const b = bootstrapInterval([10, 20, 45]);
  assert.deepEqual([b.lo, b.hi, b.distinct, b.atRange], [10, 45, 3, true]);
  assert.equal(bootstrapInterval([1]), null);
  assert.equal(weightedQuantile([{ value: 1, p: 0.5 }, { value: 2, p: 0.5 }], 0.5), 1);
});
