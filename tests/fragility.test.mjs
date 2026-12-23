// SYNTHETIC inputs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fragility, fragilityText, intervalText } from "../src/fragility.js";

// Net income 100, 10 shares, price 100 -> own P/E is 10x.
const target = { code: "T", financials: { net_income: 100, shares_outstanding: 10 }, market: { price: 100, market_cap: 1000 } };
const peers = (...pes) => pes.map((pe, i) => ({ code: `P${i + 1}`, multiples: { pe } }));

test("unanimous when every peer is on the same side", () => {
  const r = fragility(target, peers(12, 14, 20, 30), "pe");
  assert.equal(r.level, "unanimous");
  assert.equal(r.side, "below");
  assert.deepEqual(r.subsets, { total: 11, same: 11, share: 1 });
});

test("flips when one peer decides the answer", () => {
  // Median of 8, 9, 11, 12, 13 is 11, so the share (10x) is below. Without 12 or
  // 13 the median is 10: a price equal to the implied price counts as above.
  const r = fragility(target, peers(8, 9, 11, 12, 13), "pe");
  assert.equal(r.level, "flips");
  assert.deepEqual(r.leaveOneOut.flippers, ["P4", "P5"]);
});

test("fragile and steady are separated by the 90% rule", () => {
  // Counted by hand: only subsets whose median is <= 10 disagree.
  const steady = fragility(target, peers(9, 15, 16, 17, 18, 19), "pe");
  assert.equal(steady.level, "steady");
  const fragile = fragility(target, peers(4, 5, 12, 13, 14, 15), "pe");
  assert.equal(fragile.level, "fragile");
  assert.equal(fragile.leaveOneOut.flippers.length, 0);
  assert.ok(fragile.subsets.share < 0.9);
});

test("small or unusable inputs say so", () => {
  assert.equal(fragility(target, peers(9, 12), "pe").level, "too_few");
  assert.equal(fragility(target, peers(9, null, 12), "pe").level, "too_few");
  const loss = { ...target, financials: { ...target.financials, net_income: null } };
  assert.equal(fragility(loss, peers(9, 11, 12), "pe").level, "not_usable");
});

test("a custom multiple and bridge can be supplied", () => {
  const r = fragility(target, [{ code: "A", x: 1 }, { code: "B", x: 2 }, { code: "C", x: 3 }], "ev_ebitda",
    { multiple: (c) => c.x, implied: (m) => m * 60 });
  assert.equal(r.base.implied, 120);
  assert.equal(r.side, "below");
});

test("words exist in both languages for every level, without advice", () => {
  const cases = [peers(12, 14, 20, 30), peers(8, 9, 11, 12, 13), peers(9, 15, 16, 17, 18, 19),
    peers(4, 5, 12, 13, 14, 15), peers(9, 12)];
  for (const p of cases) {
    const r = fragility(target, p, "pe");
    for (const lang of ["en", "ja"]) {
      const s = fragilityText(r, lang, (c) => `Co ${c}`);
      assert.ok(s.length > 20 && !/undefined|null|NaN/.test(s), s);
      assert.ok(!/undervalued|overvalued|cheap|buy|sell|割安|割高/i.test(s), s);
    }
  }
  assert.match(intervalText(fragility(target, peers(8, 9, 11, 12, 13), "pe")), /94% interval/);
  assert.match(fragilityText(fragility(target, peers(9, 12), "pe")), /Only 2 peers have/);
});
