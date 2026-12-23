import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inView, evSteps, VIEWS } from "../src/evview.js";
import { impliedPriceInView } from "../src/bridge.js";
import { impliedPrice, isNum } from "../src/valuation.js";
import { trace } from "../src/trace.js";

const read = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const { companies } = read("comps.json"), extras = read("research/bridge.json").companies;

test("the simple view is the company itself", () => {
  const c = companies["7203"];
  assert.equal(inView(c, "simple", extras["7203"]), c);
  assert.equal(inView(c, "nonsense"), c);
  assert.equal(inView(null, "adjusted"), null);
});

test("in every view a multiple turns back into the share price it came from", () => {
  let checked = 0;
  for (const view of VIEWS) for (const [code, c] of Object.entries(companies)) {
    const v = inView(c, view, extras[code]);
    for (const m of ["ev_sales", "ev_ebitda"]) {
      const x = v.multiples[m];
      if (!isNum(x)) continue;
      const price = impliedPrice(m, x, v);
      assert.ok(Math.abs(price / c.market.price - 1) < 2e-3, `${code} ${view} ${m}: ${price} is not ${c.market.price}`);
      // and agrees with the research module at some other multiple
      if (view !== "simple") assert.ok(Math.abs(impliedPrice(m, 7, v) - impliedPriceInView(m, 7, c, view, extras[code])) < 1e-3 * c.market.price, `${code} ${view} ${m}`);
      checked++;
    }
  }
  assert.ok(checked > 80, String(checked));
});

test("the steps add up to the EV, and the source panel shows the same sum", () => {
  for (const [code, c] of Object.entries(companies)) for (const view of VIEWS) {
    const b = evSteps(c, view, extras[code]);
    if (b.ev === null) continue;
    assert.ok(Math.abs(b.items.reduce((a, i) => a + i.sign * i.value, 0) - b.ev) < 1);
    const v = inView(c, view, extras[code]);
    for (const key of ["enterprise_value", "ebitda", "revenue"]) {
      const node = trace(v, key);
      if (node.value === null || !node.parts) continue;
      const sum = node.formula.reduce((a, [op], i) => a + (op === "−" ? -1 : 1) * node.parts[i].value, 0);
      assert.ok(Math.abs(sum / node.value - 1) < 1e-3, `${code} ${view} ${key}`);
    }
  }
});
