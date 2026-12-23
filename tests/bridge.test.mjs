// SYNTHETIC inputs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  VIEWS, bridgeInputs, evBridge, impliedPriceInView, bridgeImpact, comparableEarnings, accountsAgeMonths,
} from "../src/bridge.js";
import { impliedPrice } from "../src/valuation.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const maker = {
  code: "T", doc_id: "D1", accounting: "IFRS", fiscal_year_end: "2026-03-31",
  financials: { revenue: 1000, operating_income: 90, d_and_a: 60, ebitda: 150, net_income: 80, total_equity: 700,
    cash: 100, total_debt: 900, non_controlling_interests: 20, shares_outstanding: 10 },
  market: { price: 100, market_cap: 1000, price_date: "2026-12-04" },
};
const extra = {
  doc_id: "D1", equity_method_investments: 150, pension_liability: 30, nci_income: 5,
  finance: { revenue: 100, operating_income: 20, d_and_a: 30, equity_method_investments: 10,
    industrial_debt: 60, industrial_cash: 80, industrial_pension: 25, debt: 850, cash: 20,
    equity: 130, equity_basis: "reported" },
};

test("simple view is market cap + debt + minorities - cash", () => {
  const b = evBridge(maker, "simple", extra);
  assert.equal(b.ev, 1820);
  close(b.multiples.ev_ebitda, 1820 / 150);
});

test("adjusted view takes associates out and puts the pension deficit in", () => {
  const b = evBridge(maker, "adjusted", extra);
  assert.equal(b.ev, 1820 - 150 + 30);
  assert.deepEqual(b.missing, ["short_term_investments"]);
});

test("industrial view removes the finance arm from both sides", () => {
  const b = evBridge(maker, "industrial", extra);
  assert.equal(b.ev, 1000 + 60 + 20 - 80 - 130 - (150 - 10) + 25);
  assert.equal(b.metrics.ev_sales, 900);
  assert.equal(b.metrics.ev_ebitda, 150 - 20 - 30);
  assert.deepEqual(b.incomplete, []);
  assert.equal(b.applies, true);
});

test("steps always add up to EV", () => {
  for (const v of VIEWS) {
    const b = evBridge(maker, v, extra);
    close(b.steps.reduce((a, s) => a + s.amount, 0), b.ev);
  }
});

test("without extra data every view still works and says what is missing", () => {
  assert.equal(evBridge(maker, "adjusted").ev, 1820);
  assert.deepEqual(evBridge(maker, "adjusted").missing, ["associates", "pension", "short_term_investments"]);
  assert.equal(evBridge(maker, "industrial").applies, false);
  assert.equal(evBridge({}, "simple").ev, null);
});

test("items from another year's filing are ignored; comps.json values win", () => {
  assert.equal(bridgeInputs(maker, { ...extra, doc_id: "OLD" }).associates, null);
  assert.equal(bridgeInputs({ ...maker, bridge: { equity_method_investments: 7 } }, extra).associates, 7);
});

test("unknown parts of a finance split are listed", () => {
  const partial = { ...extra, finance: { ...extra.finance, industrial_cash: null, equity: null } };
  assert.deepEqual(evBridge(maker, "industrial", partial).incomplete, ["finance_cash", "finance_equity"]);
  // The arm's equity is still inside EV, so all associates have to come out here.
  const step = evBridge(maker, "industrial", partial).steps.find((s) => s.id === "associates");
  assert.equal(step.amount, -150);
  const proxy = { ...extra, finance: { ...extra.finance, equity_basis: "proxy" } };
  assert.deepEqual(evBridge(maker, "industrial", proxy).incomplete, ["finance_equity_estimated"]);
});

test("an EBITDA under 1% of sales gives n/m, not a huge multiple", () => {
  const thin = { ...maker, financials: { ...maker.financials, ebitda: 9 } };
  const b = evBridge(thin, "simple");
  assert.equal(b.multiples.ev_ebitda, null);
  assert.equal(b.reasons.ev_ebitda, "metric_near_zero");
});

test("at its own multiple a company is worth its own price, in every view", () => {
  for (const v of VIEWS) for (const m of ["ev_sales", "ev_ebitda"]) {
    const b = evBridge(maker, v, extra);
    close(impliedPriceInView(m, b.multiples[m], maker, v, extra), 100);
  }
  close(impliedPriceInView("ev_ebitda", 9, maker), impliedPrice("ev_ebitda", 9, maker));
});

test("impact lists each adjustment on its own", () => {
  const rows = bridgeImpact(maker, extra);
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  close(by.associates.ev_ebitda, 1670 / 150);
  close(by.nci_at_market.amount, 5 * (1000 / 80) - 20);
  // 1000 + 60 + 20 - 80 - 130 = 870
  close(by.finance_arm.amount, 870 - 1820);
  close(by.finance_arm.ev_ebitda, 870 / 100);
});

test("comparable earnings: goodwill for J-GAAP only, discontinued for anyone", () => {
  const jg = { ...maker, accounting: "JGAAP" };
  const x = { goodwill_amortization: 20 };
  close(comparableEarnings(jg, x).peAdjusted, 10);
  assert.deepEqual(comparableEarnings(maker, x).steps, []);
  const loss = { ...maker, financials: { ...maker.financials, net_income: -30 } };
  const r = comparableEarnings(loss, { net_income_continuing: 50 });
  assert.equal(r.pe, null);
  close(r.peAdjusted, 20);
});

test("age of the accounts", () => {
  assert.equal(accountsAgeMonths(maker), 8); // 31 March to 4 December
  assert.equal(accountsAgeMonths({}), null);
});

test("preferred equity is in EV in every view and out of the implied price", () => {
  const pref = { ...maker, bridge: { preferred_equity: 40 } };
  for (const v of VIEWS) {
    const b = evBridge(pref, v, extra);
    close(b.ev, evBridge(maker, v, extra).ev + 40);
    assert.equal(b.steps.find((s) => s.id === "preferred").amount, 40);
    close(impliedPriceInView("ev_ebitda", b.multiples.ev_ebitda, pref, v, extra), 100);
  }
  close(impliedPrice("ev_ebitda", 9, pref), impliedPrice("ev_ebitda", 9, maker) - 4);
});
