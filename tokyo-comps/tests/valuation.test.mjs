// SYNTHETIC inputs only — no real company data in tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  percentile, stats, impliedPrice, footballField, premium,
  formatYenBig, formatPrice, formatMultiple, formatPct, niceTicks,
} from "../src/valuation.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("percentile interpolates linearly like numpy", () => {
  const xs = [4, 1, 3, 2];
  close(percentile(xs, 0), 1);
  close(percentile(xs, 0.25), 1.75);
  close(percentile(xs, 0.5), 2.5);
  close(percentile(xs, 0.75), 3.25);
  close(percentile(xs, 1), 4);
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([7], 0.9), 7);
  close(percentile([1, null, 3, NaN], 0.5), 2);
});

test("stats ignores nulls", () => {
  const s = stats([10, null, 20, 30]);
  assert.equal(s.n, 3);
  assert.equal(s.min, 10);
  assert.equal(s.median, 20);
  assert.equal(s.max, 30);
  assert.equal(stats([null]).n, 0);
});

const T = {
  financials: {
    revenue: 1000, ebitda: 200, net_income: 50, total_equity: 400,
    total_debt: 300, cash: 100, non_controlling_interests: 20,
    shares_outstanding: 10,
  },
};

test("implied price bridges EV to equity", () => {
  // EV/EBITDA 8x: EV 1600 − debt 300 − NCI 20 + cash 100 = 1380 → /10
  close(impliedPrice("ev_ebitda", 8, T), 138);
  close(impliedPrice("ev_sales", 1.5, T), (1500 - 300 - 20 + 100) / 10);
  close(impliedPrice("pe", 12, T), 60);
  close(impliedPrice("pb", 1.1, T), 44);
  assert.equal(impliedPrice("pe", null, T), null);
  assert.equal(impliedPrice("pe", 10, { financials: { ...T.financials, shares_outstanding: 0 } }), null);
});

test("NCI defaults to zero when absent", () => {
  const t = { financials: { ...T.financials } };
  delete t.financials.non_controlling_interests;
  close(impliedPrice("ev_ebitda", 8, t), 140);
});

test("football field uses peer 25th / median / 75th", () => {
  const peers = [6, 8, 10, 12].map((m) => ({ multiples: { ev_ebitda: m, ev_sales: null, pe: m, pb: null } }));
  const rows = footballField(T, peers);
  const ev = rows.find((r) => r.method === "ev_ebitda");
  assert.equal(ev.ok, true);
  close(ev.stats.p25, 7.5);
  close(ev.low, impliedPrice("ev_ebitda", 7.5, T));
  close(ev.mid, impliedPrice("ev_ebitda", 9, T));
  close(ev.high, impliedPrice("ev_ebitda", 10.5, T));
  assert.ok(ev.low < ev.mid && ev.mid < ev.high);
  assert.equal(rows.find((r) => r.method === "ev_sales").reason, "too_few_peers");
});

test("football field skips when the target metric is not positive", () => {
  const peers = [5, 6, 7].map((m) => ({ multiples: { pe: m } }));
  const loss = { financials: { ...T.financials, net_income: -5 } };
  const pe = footballField(loss, peers).find((r) => r.method === "pe");
  assert.equal(pe.ok, false);
  assert.equal(pe.reason, "target_metric_nonpositive");
});

test("football field flags negative implied equity", () => {
  const peers = [1, 1.2, 1.4].map((m) => ({ multiples: { ev_ebitda: m } }));
  const levered = { financials: { ...T.financials, total_debt: 5000 } };
  const ev = footballField(levered, peers).find((r) => r.method === "ev_ebitda");
  assert.equal(ev.reason, "implied_equity_negative");
});

test("premium / discount", () => {
  close(premium(110, 100), 0.1);
  close(premium(90, 100), -0.1);
  assert.equal(premium(100, 0), null);
  assert.equal(premium(null, 100), null);
});

test("formatting", () => {
  assert.equal(formatYenBig(1.23e12, "en"), "¥1.2tn");
  assert.equal(formatYenBig(1.23e12, "ja"), "1.2兆円");
  assert.equal(formatYenBig(3.456e11, "en"), "¥346bn");
  assert.equal(formatYenBig(3.456e11, "ja"), "3,456億円");
  assert.equal(formatYenBig(-2e12, "en"), "−¥2.0tn");
  assert.equal(formatYenBig(null, "en"), "—");
  assert.equal(formatPrice(3718.4, "en"), "¥3,718");
  assert.equal(formatPrice(3718.4, "ja"), "3,718円");
  assert.equal(formatMultiple(12.345), "12.3x");
  assert.equal(formatMultiple(null), "n/m");
  assert.equal(formatPct(0.123), "+12.3%");
  assert.equal(formatPct(-0.05), "−5.0%");
});

test("nice ticks", () => {
  assert.deepEqual(niceTicks(0, 100, 5), [0, 20, 40, 60, 80, 100]);
  const t = niceTicks(2830, 4170, 5);
  assert.ok(t.length >= 3 && t[0] >= 2830 && t.at(-1) <= 4170);
  assert.deepEqual(niceTicks(5, 5), []);
});

// --- real-data edge cases (SYNTHETIC numbers) ---
import { headlineMethod as hm, footballField as ffx } from "../src/valuation.js";

test("captive-finance style net debt: method skipped when median implied equity <= 0", () => {
  const tgt = { financials: { revenue: 100, ebitda: 10, net_income: 5, total_equity: 50,
    total_debt: 400, cash: 10, non_controlling_interests: 0, shares_outstanding: 10 } };
  const peers = [1, 2, 3].map((k) => ({ multiples: { ev_sales: 0.5 * k, ev_ebitda: 5 * k, pe: 10 * k, pb: 1 * k } }));
  const rows = ffx(tgt, peers);
  const evs = rows.find((r) => r.method === "ev_sales");
  assert.equal(evs.ok, false);
  assert.equal(evs.reason, "implied_equity_negative");
  for (const r of rows.filter((r) => r.ok)) assert.ok(r.low >= 0 && (r.lowAll ?? 0) >= 0);
});

test("headline prefers P/E for autos and skips absurd premiums", () => {
  const ff = [
    { method: "ev_ebitda", ok: true, mid: 1 },
    { method: "pe", ok: true, mid: 100 },
  ];
  assert.equal(hm(ff, 110, "autos").method, "pe");
  assert.equal(hm(ff, 110, "telecom").method, "pe"); // ev_ebitda premium is 10900%: skipped
  assert.equal(hm([{ method: "ev_ebitda", ok: true, mid: 100 }], 120, "telecom").method, "ev_ebitda");
  assert.equal(hm([], 100, "retail"), null);
});

// --- shares on the same basis as the price (SYNTHETIC numbers) ---
import { currentShares, impliedPrice as ip } from "../src/valuation.js";

test("implied price uses post-split shares", () => {
  // 10 shares at year end, then a 4:1 split: 40 shares at 5 yen = market cap 200.
  const split = {
    financials: { ...T.financials },
    market: { price: 5, market_cap: 200, split_adjustment: 4 },
  };
  close(currentShares(split), 40);
  // At its own P/E (200 / 50 = 4x) the implied price must be the actual price.
  close(ip("pe", 4, split), 5);
  // Without a market cap the split factor alone is enough.
  close(currentShares({ financials: { shares_outstanding: 10 }, market: { split_adjustment: 4 } }), 40);
  close(currentShares({ financials: { shares_outstanding: 10 } }), 10);
  assert.equal(currentShares({}), null);
});
