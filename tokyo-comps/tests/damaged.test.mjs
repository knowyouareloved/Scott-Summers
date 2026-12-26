// A forecast file that parses but is damaged. The page once threw on it: the section stayed on
// "Loading" for ever and, worse, every later drawing of the page failed, so a change of company or
// language did nothing. Now a damaged entry is refused with a reason, no number is taken from it,
// and if the section still cannot be drawn, the rest of the page is.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { forecastFor, forwardView, forwardMultiple, forwardPrices, peerForward, pastOf } from "../src/forward.js";
import { STRINGS } from "../src/i18n.js";
import "../src/words-forward.js";

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
// the forecasts and the comparison file of one day: a refresh renews both, and with them what is refused
const real = json("../tests/fixtures/forecasts-2026-12.json"), comps = json("../tests/fixtures/comps-2026-12.json"), universe = json("universe.json");
const sectorOf = (code) => Object.keys(universe.sectors).find((s) => code in universe.sectors[s].companies);
const TODAY = "2026-12-23", CODE = "7203", PEERS = ["7267", "7201"];
const small = () => ({ ...real, companies: Object.fromEntries([CODE, ...PEERS].map((c) => [c, structuredClone(real.companies[c])])), record: structuredClone(real.record) });
const everything = (file) => {
  const view = forwardView(file, CODE, sectorOf(CODE), comps.companies[CODE].fiscal_year_end, TODAY);
  if (view.history) for (const t of ["revenue", "operating_margin", "operating_income"]) pastOf(view, t);
  for (const m of ["fw_ev_sales", "fw_ev_oi"]) { forwardMultiple(file, comps, CODE, sectorOf(CODE), m, TODAY); peerForward(file, comps, PEERS, sectorOf, m, TODAY); forwardPrices(file, comps, CODE, PEERS, sectorOf, m, 1e9, TODAY); }
  return view;
};

test("the real file reads as before", () => {
  const view = everything(small());
  assert.deepEqual([view.ok, view.targets.operating_income.ok, view.targets.operating_margin.ok, view.targets.revenue.reason], [true, true, true, "range_failed"]);
  assert.ok(view.history.length >= 10);
});

test("a damaged year is refused with a reason, and no number of that figure is shown", () => {
  const hurt = { "no date": (h) => { delete h[0].fy_end; }, "a date that is none": (h) => { h[0].fy_end = "next year"; }, "an impossible date": (h) => { h[0].fy_end = "2027-13-45"; },
    "a number for a date": (h) => { h[0].fy_end = 20270331; }, "an empty year": (h) => { h[0] = null; }, "a year that is a word": (h) => { h[1] = "x"; }, "no horizon number": (h) => { h[0].h = "1"; } };
  for (const [name, damage] of Object.entries(hurt)) {
    const file = small();
    damage(file.companies[CODE].forecasts.operating_income.horizons);
    const got = forecastFor(file, CODE, sectorOf(CODE), "operating_income", TODAY);
    assert.deepEqual([got.ok, got.reason, got.steps, got.record], [false, "damaged", undefined, undefined], name);
    assert.equal(forwardMultiple(file, comps, CODE, sectorOf(CODE), "fw_ev_oi", TODAY).ok, false, name);
    assert.equal(everything(file).targets.operating_margin.ok, true, `${name}: the other figures stay`);
  }
  for (const horizons of [null, "x", -1, {}, true]) {
    const file = small();
    file.companies[CODE].forecasts.operating_margin.horizons = horizons;
    assert.equal(forecastFor(file, CODE, sectorOf(CODE), "operating_margin", TODAY).reason, "damaged", String(horizons));
  }
  for (const lang of ["en", "ja"]) assert.match(STRINGS[lang].fw_no_damaged, /\{name\}/);
});

test("reported years that cannot be read are left out, the others stay", () => {
  for (const history of ["none", -1, {}, true, null]) { const file = small(); file.companies[CODE].history = history; assert.deepEqual(everything(file).history, [], String(history)); }
  const file = small(), n = file.companies[CODE].history.length;
  file.companies[CODE].history[3] = null; file.companies[CODE].history[4] = { revenue: 1 }; file.companies[CODE].history[5] = "x";
  assert.equal(everything(file).history.length, n - 3);
});

test("nothing put in the place of any value of the file makes the section's rules throw", () => {
  const BAD = [null, undefined, "x", -1, 0, NaN, [], {}, true, "2027-13-45", Infinity];
  const paths = (o, p = [], out = []) => { if (o && typeof o === "object") for (const k of Object.keys(o)) { out.push([...p, k]); paths(o[k], [...p, k], out); } return out; };
  const base = small();
  base.companies[CODE].history = base.companies[CODE].history.slice(-2);
  for (const c of PEERS) base.companies[c].history = [];
  base.record = { all: base.record.all, autos: base.record.autos };
  let tried = 0;
  for (const p of paths(base)) for (const bad of BAD) {
    const file = structuredClone(base);
    let o = file;
    for (const k of p.slice(0, -1)) o = o[k];
    if (bad === undefined) delete o[p.at(-1)]; else o[p.at(-1)] = bad;
    tried++;
    assert.doesNotThrow(() => everything(file), `${p.join(".")} := ${String(bad)}`);
  }
  assert.ok(tried > 2000, String(tried));
});

test("a section that throws is replaced by a sentence, and the page around it is still drawn", async () => {
  class El { constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.dataset = {}; } append(...k) { this.kids.push(...k); } setAttribute(k, v) { this.attrs[k] = String(v); } addEventListener() {}
    get textContent() { return this.kids.map((k) => (k instanceof El ? k.textContent : String(k))).join(" "); } }
  globalThis.document ??= { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t) };
  const { drawn } = await import("../src/view/ahead.js");
  const warned = [], warn = console.warn;
  console.warn = (e) => warned.push(e);
  try {
    for (const lang of ["en", "ja"]) {
      const ctx = { lang, L: (k) => STRINGS[lang][k] ?? k, state: {} };
      const section = drawn(() => { throw new TypeError("boom"); }, ctx);
      assert.match(section.textContent, lang === "en" ? /can't be shown/ : /表示できません/);
      assert.doesNotMatch(section.textContent, /\d/, "no number in it");
      assert.equal(drawn(() => "the section", ctx), "the section");
    }
  } finally { console.warn = warn; }
  assert.equal(warned.length, 2, "and the error is not swallowed without a trace");
});
