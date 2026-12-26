// Draw every section for every company, in both languages and every EV view, on a
// tiny stand-in for the browser's document. It can't see the layout, but it does
// catch a section that throws and a "NaN", "undefined" or empty {slot} in the text.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.dataset = {}; this.props = {}; this.style = { setProperty: (k, v) => { this.props[k] = v; } }; this.isConnected = false; }
  append(...kids) { this.kids.push(...kids); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener() {}
  replaceChildren(...kids) { this.kids = kids; }
  get textContent() { return this.kids.map((k) => (k instanceof El ? k.textContent : String(k))).join(" "); }
  *all() { yield this; for (const k of this.kids) if (k instanceof El) yield* k.all(); }
}
globalThis.fetch = async () => ({ ok: false });
globalThis.document = { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), getElementById: () => dialog };
const dialog = Object.assign(new El("dialog"), { showModal() { this.open = true; } });
globalThis.requestAnimationFrame = () => 0;
globalThis.innerWidth = 1200;

const { makeContext } = await import("../src/view/context.js");
const { fieldRows } = await import("../src/fieldmodel.js");
const { hasNumbers } = await import("../src/trace.js");
const { VIEWS } = await import("../src/evview.js");
const views = await Promise.all(["opening", "field", "bridge", "scatter", "table", "outlook", "evidence", "trust", "method", "forward"].map((f) => import(`../src/view/${f}.js`)));
const [{ opening }, { field }, { bridge }, { scatter }, { table }, { outlook }, { evidence }, { trust }, { method, footer }, { forward }] = views;
const { syntheticForecasts } = await import("./fixtures/forecasts.mjs");

const json = (f) => { try { return JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8")); } catch { return null; } };
const universe = json("universe.json"), full = json("comps.json");
const index = Object.fromEntries(Object.entries(universe.sectors).flatMap(([id, s]) => Object.entries(s.companies).map(([c, e]) => [c, { ...e, sector: id }])));
const known = (comps) => (c) => hasNumbers(comps.companies[c]) && index[c];

function contextFor(comps, code, over = {}) {
  const defaults = Object.keys(universe.sectors[index[code].sector].companies).filter((c) => c !== code && known(comps)(c));
  const state = { lang: "en", code, sector: index[code].sector, peers: defaults, defaults, sort: { key: "market_cap", dir: -1 }, ev: "simple", group: "multiples", universe, comps, index, quality: json("quality.json"), likeness: json("peers.json"), extra: json("research/bridge.json"), ...over };
  return makeContext(state, { onResize() {}, trace() {} });
}

function draw(comps, code, over) {
  const ctx = contextFor(comps, code, over);
  const rows = fieldRows(ctx.target, ctx.peers);
  return [opening(ctx, rows), field(ctx, rows), bridge(ctx), scatter(ctx), table(ctx), forward(ctx), outlook(ctx), evidence(ctx), trust(ctx), method(ctx), ...footer(ctx)].filter(Boolean);
}

function check(parts, what) {
  for (const part of parts) for (const el of part.all()) {
    const own = [...el.kids.filter((k) => !(k instanceof El)), ...Object.values(el.attrs), ...Object.values(el.props)].join(" ");
    assert.doesNotMatch(own, /undefined|NaN|\[object|\{\w+\}|\bnull\b/, `${what}: <${el.tag} class="${el.attrs.class}"> ${own}`);
    // a visible string that is really a key of i18n.js
    if (!/^(code|option)$/.test(el.tag)) for (const k of el.kids) if (typeof k === "string") assert.doesNotMatch(k, /^[a-z]+(_[a-z0-9]+)+$/, `${what}: ${k}`);
  }
}

test("every company draws, in both languages and every EV view", () => {
  const codes = Object.keys(full.companies).filter(known(full));
  assert.ok(codes.length >= 24);
  for (const code of codes) for (const lang of ["en", "ja"]) for (const ev of VIEWS) check(draw(full, code, { lang, ev }), `${code} ${lang} ${ev}`);
});

test("every number's source panel opens", async () => {
  const { openTrace } = await import("../src/view/tracepanel.js");
  const keys = ["ev_sales", "ev_ebitda", "pe", "pb", "roe", "eps", "bps", "market_cap", "enterprise_value", "revenue", "ebitda", "net_income", "price", "low_52w", "shares_now"];
  for (const code of Object.keys(full.companies).filter(known(full))) for (const lang of ["en", "ja"]) for (const ev of VIEWS) {
    const ctx = contextFor(full, code, { lang, ev });
    const specs = [...keys.map((key) => ({ kind: "company", code, key })), ...["pe", "ev_ebitda"].flatMap((method) => [{ kind: "stat", method }, { kind: "implied", method }]),
      { kind: "missing", code, key: "pe", why: "because" }, ...(ctx.target.recipes?.enterprise_value || []).filter((r) => r.key !== "market_cap").map((r) => ({ kind: "step", code, method: r.key }))];
    for (const spec of specs) { openTrace(ctx, spec); check([dialog], `${JSON.stringify(spec)} ${lang} ${ev}`); }
  }
});

test("a forecast file, when there is one, draws with its test result beside it", () => {
  const year = (y, v, w = 0) => ({ year: `${y}-03-31`, ...(w ? { p5: v - 2 * w, p10: v - 1.5 * w, p25: v - w, p50: v, p75: v + w, p90: v + 1.5 * w, p95: v + 2 * w } : { value: v }) });
  const roe = { history: [2022, 2023, 2024, 2025, 2026].map((y) => year(y, 0.1)), fan: [2027, 2028, 2029].map((y, i) => year(y, 0.09, 0.02 * (i + 1))) };
  const SYNTHETIC = { schema: 1, companies: { 7203: { roe } }, variables: { roe: { evaluation: { companies: 24, forecasts: 48, forecast_years: 2, methods: { fade: { skill: 0.1, verdict: "better", coverage: { 80: 0.79 } } } } } } };
  for (const lang of ["en", "ja"]) {
    const parts = draw(full, "7203", { lang, forecast: SYNTHETIC, measure: "roe" });
    check(parts, `forecast ${lang}`);
    assert.match(parts.map((p) => p.textContent).join(" "), /79%/);
  }
});

test("no peers, one peer and a peer from another sector all draw", () => {
  for (const peers of [[], ["7267"], ["7267", "9983"]]) for (const lang of ["en", "ja"]) check(draw(full, "7203", { peers, lang }), `peers ${peers}`);
});

test("a comps.json from before v2, without any of the new fields, still draws", () => {
  const old = { generated_at: full.generated_at, source_note: full.source_note, companies: {} };
  for (const [code, c] of Object.entries(full.companies).filter(([k]) => known(full)(k))) {
    const { status, bridge: b, captive_finance, one_offs, per_share, prior_year, ...rest } = c;
    old.companies[code] = { ...rest, flags: [] };
  }
  for (const lang of ["en", "ja"]) check(draw(old, "9983", { lang, quality: null, likeness: null, extra: null }), `old ${lang}`);
});

test("a company with almost nothing filled in draws, and says what is missing", () => {
  const bare = structuredClone(full);
  const c = bare.companies["7203"];
  for (const k of Object.keys(c.financials)) c.financials[k] = null;
  for (const k of Object.keys(c.multiples)) c.multiples[k] = null;
  c.market.market_cap = c.market.enterprise_value = null;
  const parts = draw(bare, "7203");
  check(parts, "bare");
  assert.match(parts.map((p) => p.textContent).join(" "), /can't be worked out/);
});

test("one company far from the rest doesn't squash the P/B chart", async () => {
  const { reach } = await import("../src/view/scatter.js");
  const usual = [0.2, 0.7, 1.1, 1.4, 1.5, 1.8, 2.1, 2.3, 2.5, 3.1, 3.4, 3.9, 4.4, 8.5];
  assert.deepEqual(reach(usual), [0.2, 8.5]);
  assert.deepEqual(reach([...usual, 40]), [0.2, 8.5]);
});

test("the year ahead draws for every company in both languages and says that made-up data is made up", async () => {
  const { openTrace } = await import("../src/view/tracepanel.js"), { forwardView, forwardMultiple, pastOf } = await import("../src/forward.js");
  const file = syntheticForecasts(universe, full), today = Object.values(full.companies).map((c) => c.market?.price_date ?? "").sort().at(-1); // the data's day: by the clock, every range would be over in July 2027 if nobody refreshed
  let drawn = 0, refused = 0;
  for (const code of Object.keys(full.companies).filter(known(full))) for (const lang of ["en", "ja"]) {
    const ctx = contextFor(full, code, { lang, forward: file, today }), part = forward(ctx), words = part.textContent, view = forwardView(file, code, ctx.state.sector, null, today);
    check([part], `forward ${code} ${lang}`);
    if (!view.ok) { refused++; assert.match(words, lang === "ja" ? /予測はまだありません/ : /No forecast yet/); continue; }
    drawn++;
    assert.match(words, lang === "ja" ? /架空/ : /made up/);
    const { n, inside } = view.targets[view.lead].steps[0].record;
    assert.ok(words.includes(String(n)) && words.includes(String(inside)), "the record stands beside the range");
    const specs = Object.keys(view.targets).flatMap((target) => [...(view.targets[target].steps ?? []).map((f) => ({ kind: "forecast", target, h: f.h })), ...pastOf(view, target).map((p) => ({ kind: "past", target, fy: p.fy_end }))]);
    for (const method of ["fw_ev_sales", "fw_ev_oi"]) if (forwardMultiple(file, full, code, ctx.state.sector, method, today).ok) specs.push({ kind: "forward", method });
    for (const spec of specs) { openTrace(ctx, spec); check([dialog], `${JSON.stringify(spec)} ${lang}`); }
  }
  assert.ok(drawn > 30 && refused > 0, `${drawn} drawn, ${refused} refused`);
});

test("every reason the lab gives for no forecast has words of its own", async () => {
  const { STRINGS } = await import("../src/i18n.js");
  for (const reason of ["short_history", "standard_change", "irregular_period", "no_operating_income", "stale", "no_base_year", "no_range", "no_file", "not_covered", "no_record", "range_failed", "no_ev", "loss_likely", "too_few_peers", "debt_larger"]) for (const lang of ["en", "ja"]) assert.ok(STRINGS[lang][`fw_no_${reason}`], `${lang} ${reason}`);
});

test("a sector whose own printed count is under 7 in 10 is told plainly, in both languages, on a real file", async () => {
  // The rule is unchanged: all companies' count decides whether a range is shown. But "somewhat too narrow"
  // beside "40 of 84" understated it; the sentence is the one the Spendscape card prints for the same case.
  // (on the file of December 2026, whose counts these are; a refresh adds a year to them)
  const real = json("../tests/fixtures/forecasts-2026-12.json"), { forwardView, recordFor } = await import("../src/forward.js"), { recordText } = await import("../src/view/forward.js");
  if (!real) return;
  const railways = recordFor(real, "railways", "operating_income", 1);
  assert.deepEqual([railways.own, railways.inside, railways.n, railways.far, railways.holds, railways.overall], [true, 40, 84, true, true, { n: 799, inside: 563 }]);
  const said = (code, lang, target) => { const ctx = contextFor(full, code, { lang, forward: real, today: "2026-12-23" }), view = forwardView(real, code, ctx.state.sector, null, "2026-12-23"); return recordText(ctx, target, view.targets[target].steps[0].record, view)[0]; };
  assert.equal(said("9020", "en", "operating_income"), "For this sector the ranges held far less often than intended: 40 of 84 (47.6%), where the aim is 8 in 10. Over all the companies tested it was 563 of 799 (70.5%). By a rule set before the test that count decides whether a range is shown, because one sector is too few to tell a sound range from a lucky run: so the range is shown, but for this sector do not read it as 8 in 10.");
  assert.equal(said("9020", "ja", "operating_income"), "この業種では、幅に入った割合が目標を大きく下回りました。84件中40件（47.6%）で、目標は10件中8件です。検証した全社では799件中563件（70.5%）でした。幅を示すかどうかは、検証の前に決めたルールにより全社の件数で判断します。1つの業種だけでは、方法が良いのか偶然なのかを見分けられないためです。そのため幅は示しますが、この業種については10件中8件が入る幅とは読まないでください。");
  // a sector whose own count is fine keeps the old sentence; no printed count under 70% stands beside "somewhat"
  assert.match(said("7203", "en", "operating_income"), /somewhat too narrow/);
  let far = 0;
  for (const code of Object.keys(full.companies).filter(known(full))) for (const lang of ["en", "ja"]) for (const target of ["operating_margin", "operating_income"]) {
    const ctx = contextFor(full, code, { lang, forward: real, today: "2026-12-23" }), view = forwardView(real, code, ctx.state.sector, null, "2026-12-23");
    if (!view.targets?.[target]?.ok) continue;
    const r = view.targets[target].steps[0].record, text = recordText(ctx, target, r, view)[0];
    assert.ok(text.includes(String(r.inside)) && text.includes(String(r.n)) && !/\{\w+\}|NaN|undefined/.test(text), `${code} ${lang} ${target}`);
    if (r.own && r.inside / r.n < 0.7) { far++; assert.doesNotMatch(text, /somewhat too narrow|もう少し広い/, `${code} ${lang} ${target}`); assert.match(text, lang === "en" ? /far less often than intended/ : /目標を大きく下回りました/); }
    else assert.doesNotMatch(text, /far less often|大きく下回り/);
  }
  assert.ok(far >= 8, String(far));
});
