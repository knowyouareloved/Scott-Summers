// SYNTHETIC companies only.
import test from "node:test";
import assert from "node:assert/strict";
import { fieldRows, fieldScale, leaveOneOut, storyMethod, mostFragile } from "../src/fieldmodel.js";
import { shortName } from "../src/names.js";

const target = {
  financials: { revenue: 1000, ebitda: 200, net_income: 100, total_equity: 500, total_debt: 0, cash: 0, non_controlling_interests: 0, shares_outstanding: 10 },
  market: { price: 150, high_52w: 180, low_52w: 90 },
};
const peer = (code, pe, pb = 1) => ({ code, multiples: { pe, pb, ev_sales: 1, ev_ebitda: 5 } });

test("a mark sits where the peer's multiple puts the share, lowest first", () => {
  const pe = fieldRows(target, [peer("A", 20), peer("B", 10), peer("C", 15)]).find((r) => r.method === "pe");
  assert.deepEqual(pe.marks.map((m) => [m.code, m.price]), [["B", 100], ["C", 150], ["A", 200]]);
  assert.equal(pe.mid, 150);
});

test("leaving one peer out: the middle of 10, 15, 20, 60 can land on 15 or 20", () => {
  const peers = [peer("A", 10), peer("B", 15), peer("C", 20), peer("D", 60)];
  assert.deepEqual(leaveOneOut("pe", target, peers), { low: 150, high: 200 });
  assert.equal(leaveOneOut("pe", target, peers.slice(0, 2)), null); // one company is not a middle
});

test("one extreme peer is pinned to the edge instead of squeezing the chart", () => {
  const rows = fieldRows(target, [peer("A", 10), peer("B", 12), peer("C", 14), peer("D", 15), peer("E", 500)]);
  const scale = fieldScale(rows, target.market);
  assert.ok(scale.max < 300, `axis runs to ${scale.max}`);
  assert.ok(scale.beyond(5000));
  assert.equal(scale.at(5000), 100);
  assert.equal(scale.at(-50), 0);
  assert.ok(scale.ticks.length >= 3 && scale.ticks[0] === 0);
});

test("the story starts with profit, and moves on when there is none", () => {
  const peers = [peer("A", 10), peer("B", 12), peer("C", 14)];
  assert.equal(storyMethod(fieldRows(target, peers)).method, "pe");
  const loss = { ...target, financials: { ...target.financials, net_income: -5 } };
  assert.equal(storyMethod(fieldRows(loss, peers)).method, "pb");
  assert.equal(storyMethod(fieldRows(target, [])), null);
});

test("the most fragile measure is the one a single peer moves most", () => {
  const peers = [peer("A", 5, 1), peer("B", 10, 1.01), peer("C", 40, 1.02), peer("D", 50, 1.03)];
  assert.equal(mostFragile(fieldRows(target, peers)).row.method, "pe");
});

test("nothing to draw gives no scale, not an error", () => {
  assert.equal(fieldScale(fieldRows({}, []), {}), null);
});

test("short names stay distinct", () => {
  const all = ["Mitsubishi Corporation", "Mitsubishi Electric", "Suzuki Motor"];
  assert.equal(shortName({ name_en: "Suzuki Motor" }, "7269", "en", all), "Suzuki");
  assert.equal(shortName({ name_en: "Mitsubishi Corporation" }, "8058", "en", all), "Mitsubishi Corporation");
  assert.equal(shortName({ name_ja: "トヨタ自動車" }, "7203", "ja", []), "トヨタ");
  assert.equal(shortName({ name_ja: "NTT" }, "9432", "ja", []), "NTT");
  assert.equal(shortName({}, "9999", "ja", []), "9999");
});
