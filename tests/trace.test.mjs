// Redo every sum the page can show, for every company in the committed data.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trace, valueOf, splitProvenance, formulaOf } from "../src/trace.js";

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const companies = json("comps.json").companies;
const factsFor = (code) => { try { return json(`provenance/${code}.json`).sources; } catch { return null; } };

function redo(node) {
  return node.formula.reduce((acc, [op], i) => {
    const v = node.parts[i].value;
    if (v === null) return NaN;
    return op === "" ? v : op === "+" ? acc + v : op === "−" ? acc - v : op === "×" ? acc * v : acc / v;
  }, 0);
}

test("every formula shown gives the number shown", () => {
  let checked = 0;
  for (const [code, c] of Object.entries(companies)) {
    for (const key of ["market_cap", "enterprise_value", "ebitda", "ev_sales", "ev_ebitda", "pe", "pb", "roe", "eps", "bps"]) {
      const node = trace(c, key);
      if (node.value === null) continue;
      const got = redo(node);
      assert.ok(Math.abs(got / node.value - 1) < 1e-3, `${code} ${key}: ${got} is not ${node.value}`);
      checked++;
    }
  }
  assert.ok(checked > 200, `only ${checked} sums checked`);
});

test("every leaf names its source", () => {
  const leaves = (n) => (n.parts ? n.parts.flatMap(leaves) : [n]);
  for (const [code, c] of Object.entries(companies)) {
    const facts = factsFor(code);
    for (const key of ["enterprise_value", "revenue", "ebitda", "net_income", "total_equity"]) {
      for (const leaf of leaves(trace(c, key, facts))) {
        if (leaf.value === null) continue;
        if (leaf.source.kind === "price") assert.ok(leaf.source.provider && leaf.source.date, `${code} ${leaf.key}`);
        // NCI is written as 0 without an element when a filing reports none
        else if (leaf.value !== 0) assert.ok((leaf.source.elements.length || leaf.source.facts.length) && leaf.source.doc_id, `${code} ${leaf.key}`);
        // and the raw facts listed under a number add up to it
        const raw = leaf.source.facts || [];
        if (raw.length) assert.ok(Math.abs(raw.reduce((a, f) => a + (f.sign ?? 1) * f.value, 0) - leaf.value) < 1, `${code} ${leaf.key} raw facts`);
      }
    }
  }
});

test("recorded recipes are split, and used only if every part is there", () => {
  assert.deepEqual(splitProvenance("a:X + b:Y - c:Z"), [["", "a:X"], ["+", "b:Y"], ["−", "c:Z"]]);
  assert.deepEqual(splitProvenance(undefined), []);
  const c = { financials: { operating_income: 1, d_and_a: 2, goodwill_amortisation: 3 }, provenance: { ebitda: "operating_income + d_and_a + goodwill_amortisation" } };
  assert.equal(formulaOf(c, "ebitda").length, 3);
  delete c.financials.goodwill_amortisation;
  assert.equal(formulaOf(c, "ebitda").length, 2);
});

test("ratios need a denominator", () => {
  assert.equal(valueOf({ financials: { net_income: 5, total_equity: 0 } }, "roe"), null);
  assert.equal(valueOf({}, "pe"), null);
});
