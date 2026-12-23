// SYNTHETIC company only.
import test from "node:test";
import assert from "node:assert/strict";
import { csvField, toDelimited, compsRows } from "../src/csv.js";

test("fields are quoted only when they must be", () => {
  assert.equal(csvField("Mitsui & Co."), "Mitsui & Co.");
  assert.equal(csvField('a "b", c'), '"a ""b"", c"');
  assert.equal(csvField("a,b", "\t"), "a,b");
  assert.equal(csvField(null), "");
  assert.equal(csvField(NaN), "");
  assert.equal(csvField(-12.5), "-12.5"); // a negative number stays a number
});

test("text that a spreadsheet would run as a formula is defused", () => {
  assert.equal(csvField("=1+1"), "'=1+1");
  assert.equal(csvField("@x"), "'@x");
});

test("the export has raw yen, a filing on every line and no invented blanks", () => {
  const companies = { "0001": { name_en: "SYNTHETIC One", name_ja: "合成一号", doc_id: "S0", financials: { revenue: 5e12 }, market: { price: 100 }, multiples: { pe: null, pb: 1.5 } } };
  const rows = compsRows(["0001", "9999"], companies, "0001");
  assert.equal(rows.length, 2); // 9999 has no data, so no line
  const get = (k) => rows[1][rows[0].indexOf(k)];
  assert.equal(get("revenue"), 5e12);
  assert.equal(get("doc_id"), "S0");
  assert.equal(get("role"), "selected");
  assert.equal(get("pe"), null);
  assert.match(toDelimited(rows), /^code,name_en/);
});
