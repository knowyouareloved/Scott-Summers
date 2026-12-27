// "Follow one number": every field of home/trace/data against the file it came from, the rules the page repeats against
// the pipeline's own results, and every sentence that names a figure against that figure.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { openCompany, figure, speaking, asOf, checks, firstReported, panelRow, locked, uses, readAddress, address, PERIODS, METRICS, PANEL_DAY } from "../trace/records.js";
import { stations, subject, tale, flat, keptFile } from "../trace/walk.js";
import { WORDS, money } from "../trace/words.js";
import { PAGE } from "../trace/text.mjs";
import { facts, picture } from "../trace/page.mjs";
import { CODE } from "../build.mjs";

const at = (p) => new URL(`../../${p}`, import.meta.url), text = (p) => readFileSync(at(p), "utf8"), json = (p) => JSON.parse(text(p));
/** A CSV of ours: quotes only around a cell with a comma in it. */
const csv = (t) => { const cut = (l) => (l.includes('"') ? [...l.matchAll(/("([^"]*)"|[^,]*)(,|$)/g)].map((m) => m[2] ?? m[1]).slice(0, head?.length) : l.split(",")); let head; const lines = t.trimEnd().split("\n"); head = cut(lines[0]); return lines.slice(1).map((l) => { const c = cut(l); return Object.fromEntries(head.map((k, i) => [k, c[i]])); }); };
const D = "tokyo-comps/data/", names = readdirSync(at("home/trace/data")).sort(), files = names.map((n) => json(`home/trace/data/${n}`)), companies = files.map(openCompany), by = new Map(companies.map((c) => [c.code, c]));
const all = companies.flatMap((co) => [...co.figures.values()].map((f) => ({ co, f }))), walks = json("home/trace/walks.json"), num = (v) => (v === "" ? "" : String(+v));

test("every row is a row of facts.csv and every such row is there, cell for cell", () => {
  const key = (r) => [r.code, r.fiscal_year_end, r.period, r.period_start, r.period_end, r.months, r.metric, num(r.value), r.unit, r.scope, r.standard, r.doc_id, r.doc_type, r.amendment, r.filed_on, r.doc_period, r.doc_period_end, r.doc_fiscal_year_end, r.rel_year, r.source, r.primary, r.element, r.context, r.flags].join("|");
  const theirs = csv(text(`${D}inyear/facts.csv`)).filter((r) => (r.metric === "revenue" || r.metric === "operating_income") && r.basis === "ytd").map(key).sort();
  const ours = all.flatMap(({ co, f }) => f.rows.map((r) => key({ code: co.code, fiscal_year_end: f.fye, period: f.period, period_start: f.start, period_end: f.end, months: f.months, metric: METRICS[f.metric], value: String(r.value), unit: "JPY", scope: r.group ? "consolidated" : "nonconsolidated", standard: r.standard, doc_id: r.doc.id, doc_type: r.doc.type, amendment: +r.doc.amends, filed_on: r.doc.filed, doc_period: r.doc.period, doc_period_end: r.doc.last, doc_fiscal_year_end: r.doc.fye, rel_year: r.back, source: r.source, primary: +r.speaks, element: r.element, context: r.context, flags: r.flags.join(";") }))).sort();
  assert.equal(ours.length, 34167); assert.deepEqual(ours, theirs);
});

test("every report is EDINET's entry for it, and every line stands in the kept file as it is shown", () => {
  const index = { ...json(`${D}history/filings.json`).filings, ...json(`${D}inyear/filings.json`).filings }; let n = 0;
  assert.equal(new Set(companies.flatMap((c) => c.docs.map((d) => d.id))).size, Object.values(index).filter((r) => r.status === "held").length, "all 5,071 are there");
  for (const co of companies) for (const d of co.docs) {
    const e = index[d.id]; assert.deepEqual([d.type, d.filed, d.title, d.kept, d.byFiler, d.parent, co.code], [e.doc_type, e.filing_date, e.description, e.rows, "matched_by" in e, e.parent_doc_id, e.code], d.id);
    assert.ok(e.sha256.startsWith(d.sha) && d.sha.length === 16);
    const lines = gunzipSync(readFileSync(at(keptFile(d)))).toString("utf8").split("\n"), have = new Set(lines), dei = Object.fromEntries(lines.filter((l) => l.startsWith("jpdei_cor:")).map((l) => l.split("\t")).map((c) => [c[0].slice(10), c[4]]));
    assert.deepEqual(Object.values(d.stated), ["CurrentFiscalYearStartDateDEI", "CurrentFiscalYearEndDateDEI", "CurrentPeriodEndDateDEI", "TypeOfCurrentPeriodDEI", "AccountingStandardsDEI"].map((k) => dei[k]), d.id);
    for (const l of co.lines) if (l.doc === d) { n += 1; assert.ok(have.has([l.element, l.label, l.context, "円", l.raw].join("\t")), `${d.id} ${l.element}`); }
  }
  assert.equal(n, companies.reduce((k, c) => k + c.lines.length, 0));
});

test("the row shown is the row of panel.csv, in all its columns; what is known on the last day is the panel's figure", () => {
  const theirs = new Map(csv(text(`${D}inyear/panel.csv`)).map((r) => [[r.code, r.fiscal_year_end, r.period, r.metric].join("/"), r])); let n = 0;
  for (const { co, f } of all) {
    const row = panelRow(co, f), t = theirs.get([co.code, f.fye, f.period, METRICS[f.metric]].join("/"));
    if (!t) { assert.equal(row, null); continue; }
    n += 1; assert.deepEqual({ ...row }, { ...t, ytd: num(t.ytd), single: num(t.single), first_ytd: num(t.first_ytd) });
    assert.equal(asOf(f, PANEL_DAY).doc.id, t.doc_id);
  }
  assert.equal(n, [...theirs.values()].filter((r) => r.metric === "revenue" || r.metric === "operating_income").length);
});

test("on no day does a figure come from a report of a later day", () => {
  for (const { f } of all) for (const r of speaking(f)) for (const shift of [-1, 0]) {
    const day = new Date(Date.parse(r.doc.filed) + shift * 864e5).toISOString().slice(0, 10), known = asOf(f, day);
    if (known) assert.ok(known.doc.filed <= day); else assert.ok(speaking(f).every((x) => x.doc.filed > day));
  }
});

test("the checks on the page are the pipeline's: as many compared, the same ones that do not hold", () => {
  const theirs = json(`${D}inyear/checks.json`); let order = 0, share = 0; const bad = new Set();
  for (const { co, f } of all) for (const c of checks(co, f)) {
    if (c.what === "order") { order += 1; if (!c.ok && c.b.period === f.period) bad.add(`ytd_order ${co.code} ${f.fye} ${f.period}`); }
    if (c.what === "share") { share += 1; if (!c.ok) bad.add(`share ${co.code} ${f.fye} ${f.period}`); }
    if (c.what === "twice" && !c.ok) bad.add(`sources_differ ${co.code} ${f.fye} ${f.period}`);
  }
  assert.equal(order / 2, theirs.counts.compared.ytd_order, "each comparison is seen from both its ends"); assert.equal(share, theirs.counts.compared.share);
  assert.deepEqual([...bad].sort(), theirs.findings.filter((x) => ["ytd_order", "share", "sources_differ"].includes(x.check) && ["revenue", "operating_income"].includes(x.metric)).map((x) => `${x.check} ${x.code} ${x.fiscal_year_end} ${x.period}`).sort());
  const read = json(`${D}inyear/reviewed.json`), ours = companies.flatMap((c) => c.findings.map((x) => [c.code, ...x]));
  assert.equal(ours.length, theirs.findings.length);
  for (const [code, check, fye, period, metric, detail, rule, says] of ours) { const t = theirs.findings.find((x) => x.check === check && x.code === code && x.fiscal_year_end === fye && x.period === period && x.metric === metric); assert.deepEqual([detail, rule, says], [t.detail, t.explained_by, read[`${check} ${code} ${fye} ${period} ${metric}`] ?? null]); }
  const states = json(`${D}inyear/run_report.json`).companies; for (const c of companies) assert.deepEqual(c.states, states[c.code].years);
});

test("each sum is the second study's, with its terms, its range and what came", () => {
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= Math.max(1e6, 1e-6 * Math.abs(b)), `${what}: ${a} for ${b}`); let n = 0;
  const ours = new Map(companies.flatMap((c) => c.forecasts.map((x) => [[c.code, x.fye, x.period, x.metric].join("/"), x])));
  for (const r of csv(gunzipSync(readFileSync(at("tokyo-comps/nowcast/out/real/folds.csv.gz"))).toString("utf8"))) {
    if (r.entry !== "rest" || r.point === "start" || r.status !== "ok" || !r.value) continue;
    n += 1; const k = [r.code, r.fy_end, r.point, r.target].join("/"), x = ours.get(k), yen = (v) => (r.target === "R" ? Math.exp(+v) : v * r.rev0);
    assert.ok(x, k); assert.equal(x.doc.id, r.doc_id); assert.equal(x.doc.filed, r.origin); assert.equal(x.scored, r.scored === "True"); near(x.sum, yen(r.value), k); near(x.now, +r.ytd, k); near(x.full - x.then, +r.rest_prev, k);
    for (const [a, b] of [[x.low, r.q10], [x.high, r.q90], [x.truth, r.truth]]) if (b === "") assert.equal(a, null, k); else near(a, yen(b), k);
    assert.ok(x.annual.filed <= x.doc.filed, "last year's report was on file");
  }
  assert.equal(n, ours.size); assert.ok(n > 5000);
  for (const { co, f } of all) for (const u of uses(co, f)) { assert.ok(speaking(f).concat(f.rows).some((r) => r.value === u.value && r.doc.filed <= u.doc.filed), `${co.code} ${f.fye} ${f.period} ${f.metric} ${u.doc.id}: a value the figure had by then`); }
});

test("each locked line stands in the locked file at its number, and its middle is the plain sum", () => {
  const lines = text("tokyo-comps/arena/record/2026/forecasts.csv").split(/\r?\n/), lock = json("tokyo-comps/arena/record/2026/lock.json"); let n = 0;
  assert.equal(companies.filter((c) => c.lock).length, lock.companies.length);
  for (const c of companies) if (c.lock) {
    const e = lock.companies.find((x) => x.code === c.code); assert.deepEqual([c.lock.fye, c.lock.due, c.lock.set, c.lock.why ?? null, c.lock.day], [e.fy_end, e.due, e.set, e.why ?? null, lock.locked_on]);
    for (const [k, line] of c.lock.lines) { n += 1; assert.equal(lines[k - 1], line); }
    for (const metric of ["R", "O"]) { const rest = locked(c, metric).rows.find((x) => x.entrant === "rest"), sum = c.forecasts.find((x) => x.fye === c.lock.fye && x.period === "H1" && x.metric === metric); if (rest) assert.ok(Math.abs(rest.mid - sum.sum) < 1e-5 * c.forecasts.find((x) => x.fye === c.lock.fye && x.metric === "R").full, `${c.code} ${metric}`); }
  }
  assert.equal(n, lines.filter((l) => /^(rest|share|hier),/.test(l)).length);
});

test("the chosen walks: every figure in their stories is in the data, and commit and test exist", () => {
  const story = (id) => { const w = walks.find((x) => x.id === id), co = by.get(w.code); return { w, co, f: figure(co, w), say: [WORDS.en, WORDS.ja].map((l) => Object.values(l.walks[id]).join(" ")) }; }, says = (say, ...parts) => { for (const p of parts) for (const t of say) assert.ok(t.includes(p), `${p}: ${t.slice(0, 60)}`); };
  const k = story("kddi"), [first, mended, again] = speaking(k.f), [lock, before] = uses(k.co, k.f);
  assert.deepEqual([first.value, mended.value, again.value, first.doc.filed, mended.doc.filed], [577156e6, 555004e6, 555004e6, "2025-11-14", "2026-03-31"]); assert.equal(asOf(k.f, "2026-03-30").value, 577156e6); assert.equal(asOf(k.f, "2026-03-31").value, 555004e6);
  assert.deepEqual([lock.as, lock.value, before.as, before.value], ["then", 555004e6, "now", 577156e6]); says(k.say, "577,156", "555,004"); assert.ok(k.say[0].includes("¥22.2bn lower") && k.say[1].includes("222億円") && Math.round((first.value - mended.value) / 1e8) === 222);
  assert.equal(money(locked(k.co, "O").rows[0].mid, "en"), money(lock.sum, "en")); assert.equal(k.co.lock.set, "evidence");
  const s = story("sony"), profit = (x) => firstReported(figure(x.co, { ...x.w, metric: "O" })).value, line = (x, name) => x.co.lines.find((l) => l.doc === firstReported(x.f).doc && l.element.endsWith(`:${name}`) && l.context === "CurrentYearDuration").value, pc = (v) => (100 * v).toFixed(1);
  says(s.say, "NetSalesIFRS", "8,396,702", "14.3", "12.1"); assert.equal(line(s, "NetSalesIFRS"), 8396702e6); assert.equal(pc(profit(s) / line(s, "NetSalesIFRS")), "14.3"); assert.equal(pc(profit(s) / firstReported(s.f).value), "12.1");
  const l = story("lawson"); says(l.say, "NetSales", "254,169", "631,288", "29", "12", "WholeChainStoreSales"); assert.deepEqual([line(l, "NetSales"), line(l, "GrossOperatingRevenue"), firstReported(l.f).value], [254169e6, 631288e6, 631288e6]); assert.equal(Math.round(100 * profit(l) / 254169e6), 29); assert.equal(Math.round(100 * profit(l) / 631288e6), 12);
  const n = story("nitori"), year = n.co.docs.filter((d) => d.fye === n.w.fye); assert.deepEqual(year.map((d) => [d.period, d.stated.start, d.stated.end]), [["Q1", "2022-02-21", "2023-02-20"], ["H1", "2022-02-21", "2023-03-31"], ["Q3", "2022-02-21", "2023-03-31"], ["FY", "2022-02-21", "2023-03-31"]]); assert.deepEqual(uses(n.co, n.f), []);
  for (const w of walks) { assert.match(text(w.test[0]), new RegExp(`^def ${w.test[1]}\\(`, "m")); if (w.replay) assert.equal(w.replay.commit, w.commit); }
  // the commits, where the history is there (a CI checkout may hold one commit only)
  const git = (...a) => execFileSync("git", ["-C", new URL("../..", import.meta.url).pathname, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  let whole = false; try { whole = git("rev-parse", "--is-shallow-repository") === "false"; } catch { /* no git here */ }
  if (whole) for (const c of new Set([...walks.map((w) => w.commit), ...PAGE.en(facts(json)).fault.map((x) => x[2])])) git("merge-base", "--is-ancestor", c, "HEAD");
});

test("both languages say the same things, and every flag, rule and state has its words", () => {
  const shape = (v) => (typeof v === "function" ? "f" : Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v), F = facts(json);
  assert.deepEqual(shape(WORDS.en), shape(WORDS.ja)); assert.deepEqual(shape(PAGE.en(F)), shape(PAGE.ja(F)));
  const flags = new Set(all.flatMap(({ f }) => f.rows.flatMap((r) => r.flags))), rules = new Set(companies.flatMap((c) => c.findings.map((x) => x[5]).filter(Boolean)));
  for (const x of flags) assert.ok(WORDS.en.checks.flag[x], x); for (const x of rules) assert.ok(WORDS.en.checks.rule[x], x);
  for (const x of Object.keys(F.states)) { assert.ok(WORDS.en.empty.why[x], x); assert.ok(PAGE.en(F).states.some(([k]) => k === x), x); }
  assert.equal(money(1103412e6, "en"), "¥1,103.4bn"); assert.equal(money(1103412e6, "ja"), "1兆1,034億円"); assert.equal(money(-999999e6, "ja"), "−1兆円"); assert.equal(money(577156e6, "ja"), "5,772億円"); assert.equal(money(1256e6, "en"), "¥1.26bn"); assert.equal(money(1256e6, "ja"), "12.6億円");
});

test("every figure of every company can be followed, and nothing on its way is empty or broken", () => {
  const one = (n) => (Array.isArray(n) ? n.slice(2).map(one).join(" ") : n === null || n === false ? "" : String(n)), words = (nodes) => nodes.flatMap(flat).map(one).join(" ");
  let k = 0, lockedWays = 0;
  for (const { co, f } of all) for (const lang of (k++ % 5 ? ["en"] : ["en", "ja"])) {
    const s = { code: co.code, ...f }, way = stations(co, s, { lang, code: CODE }), said = `${words(way.flatMap((x) => x.body))} ${way.map((x) => `${x.held.big} ${x.held.small}`).join(" ")} ${Object.values(subject(co, s, lang)).join(" ")}`;
    assert.equal(way.length, 8); assert.doesNotMatch(said, /undefined|NaN|\[object|null|Infinity/, `${address(s)} ${lang}`); assert.deepEqual(readAddress(`#${address(s)}`), { code: co.code, fye: f.fye, period: f.period, metric: f.metric });
    if (lang === "en" && way[7].held.small === WORDS.en.lock.small) lockedWays += 1;
  }
  // where no report about the period itself is the first, the reason given is the coverage table's
  for (const { co, f } of all) if (!firstReported(f)) { const why = co.states[f.fye]?.[f.period], said = words(stations(co, { code: co.code, ...f }, { lang: "en", code: CODE })[0].body); assert.ok(said.includes(why === "held" ? WORDS.en.filing.unnamed : why === "outside_window" || (!why && f.end < "2016-12-25") ? WORDS.en.filing.before : WORDS.en.empty.why[why ?? "before_listing"]), address({ code: co.code, ...f })); if (!why && f.end >= "2016-12-25") assert.ok(co.docs[0].filed > f.end, `${co.code} ${f.end}: before its first document`); }
  assert.ok(lockedWays > 119 * 3, `${lockedWays}: this half year, last half year and last year, for sales and mostly for profit`);
  for (const co of companies) for (const [fye, periods] of Object.entries(co.states)) for (const period of PERIODS) for (const metric of ["R", "O"]) if (!figure(co, { fye, period, metric })) { const [only, more] = stations(co, { code: co.code, fye, period, metric }, { lang: "en", code: CODE }); assert.equal(more, undefined); assert.ok(words(only.body).length > 100); if (periods[period] && periods[period] !== "held") assert.ok(words(only.body).includes(WORDS.en.empty.why[periods[period]]) || metric === "O"); }
  for (const w of walks) assert.match(words([tale(w, { lang: "ja", code: CODE })]), new RegExp(w.commit));
});

test("where the panel's first day is not the report's own, the page says so", () => {
  const odd = [];
  for (const { co, f } of all) {
    const own = firstReported(f); if (!own || !own.doc.stated.start) continue;
    const apart = own.doc.stated.start !== f.start; if (apart) odd.push(`${co.code} ${f.fye} ${f.period} ${f.metric}`);
    for (const lang of ["en", "ja"]) assert.equal(JSON.stringify(stations(co, { code: co.code, fye: f.fye, period: f.period, metric: f.metric }, { lang, code: "" }).find((x) => x.id === "dates").body).includes(WORDS[lang].dates.wholeMonths(f.start, own.doc.stated.start)), apart, `${co.code} ${f.fye} ${f.period}`);
  }
  assert.deepEqual(odd.filter((x) => x.endsWith("R")), ["3391 2025-02-28 FY R", "9143 2018-03-31 FY R", "9843 2023-03-31 FY R"]);
});
test("the health of the whole is counted, not typed", () => {
  const F = facts(json), html = text("home/trace/index.html"), pic = picture(F, "x"); assert.equal(pic.n, F.total);
  assert.equal(F.states.held, [...pic.svg.matchAll(/class="have" d="([^"]*)"/g)][0][1].split("M").length - 1, "one mark for each report held");
  for (const v of [F.annual + F.inyear, F.rowsAnnual, F.rowsInyear, F.states.held, F.states.not_filed_regime, F.checks.compared.share, F.checks.compared.comparative]) assert.ok(html.includes(v.toLocaleString("en-US")), `${v}`);
  assert.deepEqual([F.annual, F.inyear, F.byFiler, F.states.not_found], [1612, 3459, 38, 9]);
  const route = text("docs/DATA-ROUTE.md"); assert.match(route, /3,653 daily filing lists/); assert.match(route, /\*\*38 more documents\*\*/); assert.match(route, /Twelve annual\s+reports and one amendment of two companies/);
  for (const [, , , to] of PAGE.en(F).fault) assert.ok(figure(by.get(to[0].slice(0, 4)), readAddress(to[0])), to[0]);
  // the two faults without a walk of their own are in the data as told
  const doc = (code, id) => by.get(code).docs.find((d) => d.id === id); assert.equal(doc("9508", "S100ZF8X").byFiler, true);
  assert.ok(figure(by.get("4507"), { fye: "2024-03-31", period: "Q1", metric: "R" }).rows[0].flags.includes("statement_sales_in_parts"));
});

test("small: under 5 MB in the repository, under 170 KB for a first visit, and nothing from elsewhere", () => {
  const size = (p) => readFileSync(at(p)).length, gz = (p) => gzipSync(readFileSync(at(p)), { level: 9 }).length, own = readdirSync(at("home/trace")).filter((f) => f !== "data").map((f) => `home/trace/${f}`);
  const sum = names.reduce((n, f) => n + size(`home/trace/data/${f}`), 0) + own.reduce((n, f) => n + size(f), 0); assert.ok(sum < 5e6, `${sum}`);
  const visit = ["home/trace/index.html", "home/trace/trace.css", "home/home.css", "home/js.js", "home/words.js", "home/trace/page.js", "home/trace/walk.js", "home/trace/words.js", "home/trace/records.js", "home/trace/walks.json", "home/trace/data/9433.json"].reduce((n, f) => n + gz(f), size("tokyo-comps/fonts/archivo.woff2")); assert.ok(visit < 170_000, `${visit}`);
  assert.ok(Math.max(...names.map((f) => gz(`home/trace/data/${f}`))) < 25_000);
  for (const f of own.filter((x) => x.endsWith(".js"))) assert.doesNotMatch(text(f), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|https?:\/\/(?!www\.w3\.org)|setAttribute\("style"/, f);
  assert.doesNotMatch(text("home/trace/trace.css"), /@import|url\(/);
});

test("the locked file is not said to hold only years that were not over: three of them had ended", () => {
  const lock = JSON.parse(readFileSync(new URL("../../tokyo-comps/arena/record/2026/lock.json", import.meta.url), "utf8")); assert.equal(lock.companies.filter((c) => c.fy_end < lock.locked_on).length, 3);
  assert.doesNotMatch(readFileSync(new URL("../trace/words.js", import.meta.url), "utf8"), /Only years that were not over|まだ終わっていなかった年度だけ/);
});
