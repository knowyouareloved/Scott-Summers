// SYNTHETIC flag lists only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describeFlags, nmFlagReason, FLAG_TEXT } from "../src/flags.js";

test("flag text has identical keys in EN and JA", () => {
  assert.deepEqual(Object.keys(FLAG_TEXT.en).sort(), Object.keys(FLAG_TEXT.ja).sort());
});

test("pattern flags collapse to one technical note per metric", () => {
  const d = describeFlags(["debt_short_term_borrowings_via_pattern", "debt_current_long_term_borrowings_via_pattern", "revenue_via_pattern"], "en");
  assert.equal(d.notes.length, 0);
  assert.equal(d.tech.length, 2);
  assert.match(d.tech.join(" "), /Debt mapped from a company-specific XBRL element/);
});

test("not-presented suppresses the generic missing note", () => {
  const d = describeFlags(["operating_income_missing", "operating_income_not_presented", "shares_split_adjusted"], "en");
  assert.equal(d.notes.length, 2);
  assert.ok(!d.notes.some((n) => /wasn't found/.test(n)));
});

test("n/m reason picks the most specific flag", () => {
  assert.match(nmFlagReason(["operating_income_missing", "operating_income_not_presented"], "ev_ebitda", "en"), /trading houses/);
  assert.equal(nmFlagReason([], "pe", "en"), null);
  assert.match(nmFlagReason(["debt_missing"], "ev_sales", "ja"), /有利子負債/);
});

test("families of flags become one sentence each", () => {
  const d = describeFlags(["goodwill_not_in_committed_facts", "impairment_not_in_committed_facts", "goodwill_not_tagged", "revenue_summed", "revenue_from_summary"], "en");
  assert.equal(d.notes.length, 0);
  assert.equal(d.tech.length, 3);
  assert.match(d.tech.join(" "), /Revenue is the sum/);
});

test("no flag in the committed data reaches a reader as a code name", () => {
  const { companies } = JSON.parse(readFileSync(new URL("../data/comps.json", import.meta.url), "utf8"));
  for (const c of Object.values(companies)) for (const lang of ["en", "ja"]) {
    const { notes, tech } = describeFlags(c.flags, lang);
    for (const line of [...notes, ...tech]) assert.doesNotMatch(line, /[a-z]_[a-z]|\{/, `${c.code}: ${line}`);
  }
});
