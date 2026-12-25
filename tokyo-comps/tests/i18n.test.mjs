import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { STRINGS, t, formatDate, monthsBetween } from "../src/i18n.js";
import "../src/words-forward.js"; // loaded later on the page, checked here with the rest
import "../src/words-nowcast.js";
import "../src/words-record.js";

const slots = (v) => [...new Set(JSON.stringify(v).match(/\{\w+\}/g) || [])].sort();

test("English and Japanese have the same strings, slots and list lengths", () => {
  // the names of the nowcast's rules come in English with the data file; only their Japanese is kept on the page
  const pageOnly = (k) => /^nc_[mn]_/.test(k);
  assert.deepEqual(Object.keys(STRINGS.ja).filter((k) => !pageOnly(k)).sort(), Object.keys(STRINGS.en).sort());
  for (const k of Object.keys(STRINGS.en)) {
    assert.deepEqual(slots(STRINGS.ja[k]), slots(STRINGS.en[k]), k);
    if (Array.isArray(STRINGS.en[k])) assert.equal(STRINGS.ja[k].length, STRINGS.en[k].length, k);
  }
});

test("every string the page asks for exists, and none is left over", () => {
  const dir = new URL("../src/view/", import.meta.url);
  const code = [new URL("../app.js", import.meta.url), new URL("../index.html", import.meta.url), ...readdirSync(dir).map((f) => new URL(f, dir))].map((f) => readFileSync(f, "utf8")).join("\n");
  // keys put together at run time, by the prefix in the code
  const built = [...code.matchAll(/`(\w+_)\$\{/g)].map((m) => m[1]);
  const used = (k) => code.includes(`"${k}"`) || built.some((p) => k.startsWith(p)) || ["empty_title", "empty_body", "error_title", "error_body", "52w", "ev_sales", "ev_ebitda", "pe", "pb", "fw_ev_sales", "fw_ev_oi"].includes(k)
    // the doors (src/view/ahead.js) build their six keys from the section's id
    || /^(fw|nc|rc)_(title|sub|open|wait|lost|broken)$/.test(k);
  assert.deepEqual(Object.keys(STRINGS.en).filter((k) => !used(k)), []);
  for (const m of code.matchAll(/\bL\("(\w+)"/g)) assert.ok(m[1] in STRINGS.en, m[1]);
});

test("no advice in either language", () => {
  const all = JSON.stringify(STRINGS);
  for (const word of [/undervalued/i, /overvalued/i, /\bbuy\b(?! )/i, /\bsell\b/i, /cheap/i, /fair value/i, /price target/i, /割安/, /割高/, /目標株価/, /適正株価/, /買い時/, /売り時/]) assert.doesNotMatch(all, word);
});

test("dates never pass through a time zone", () => {
  assert.equal(formatDate("2026-12-04T23:59:00Z", "en"), "4 Dec 2026");
  assert.equal(formatDate("2026-12-04", "ja"), "2026年12月4日");
  assert.equal(formatDate(null, "en"), "—");
  assert.equal(monthsBetween("2026-03-31", "2026-12-04"), 8);
  assert.equal(monthsBetween("2026-02-28", "2026-12-04"), 9);
  assert.equal(monthsBetween(null, "2026-12-04"), null);
});

test("an unknown key falls back to itself, a missing slot stays visible", () => {
  assert.equal(t("ja", "nope"), "nope");
  assert.match(t("en", "h1"), /\{name\}/);
});
