// "Look up a company": the engine against SQLite, its limits, where an answer comes from, and the committed tables.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { parse, run, like, round, near, SqlError, LIMITS } from "../warehouse/sql.js";
import { open, csv, unpack, COLUMNS, NO_REPORT } from "../warehouse/tables.js";
import { WORDS } from "../warehouse/words.js";
import { TEXT, QUESTIONS } from "../warehouse/text.mjs";
import { here, index } from "../warehouse/page.mjs";
import { random, tables, question } from "./warehouse-random.mjs";

const { DatabaseSync } = await import("node:sqlite").catch(() => ({}));
const plain = (v) => (v === true ? 1 : v === false ? 0 : v), close = (a, b) => a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));
const row = (v) => JSON.stringify(v.map((x) => (typeof x === "number" ? Number(x.toPrecision(9)) : x)));
const alike = (a, b, text) => { assert.equal(a.length, b.length, `${text}\n${a.length} rows and ${b.length}`); a.forEach((x, i) => x.forEach((v, j) => assert.ok(close(v, b[i][j]), `${text}\nrow ${i}: ${row(x)} and ${row(b[i])}`))); };

const at = (p) => new URL(`../../${p}`, import.meta.url), text = (p) => readFileSync(at(p), "utf8"), data = (f) => at(`home/warehouse/data/${f.split("?")[0]}`), sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const store = await open(async (f) => JSON.parse(readFileSync(data(f), "utf8")));
function lite(t) {
  const db = new DatabaseSync(":memory:");
  for (const [name, { n, columns }] of Object.entries(t)) {
    db.exec(`CREATE TABLE ${name} (${Object.entries(columns).map(([c, x]) => `${c} ${x.type === "number" ? "REAL" : "TEXT"}`).join(", ")})`); const put = db.prepare(`INSERT INTO ${name} VALUES (${Object.keys(columns).map(() => "?").join(", ")})`);
    for (let i = 0; i < n; i += 1) put.run(...Object.values(columns).map((c) => c.data[i]));
  }
  return db;
}
const code = (q, t = toy) => { try { run(parse(q), t); } catch (e) { if (e instanceof SqlError) return e.code; throw e; } return null; };
const toy = { t: { n: 3, columns: { a: { type: "number", data: [1, 2, null] }, s: { type: "text", data: ["x", "ＡＢＣ", null] }, b: { type: "boolean", data: [true, false, null] } } }, u: { n: 2, columns: { a: { type: "number", data: [2, 2] }, c: { type: "number", data: [5, 7] } } } };
const rows = (q, t = toy) => run(parse(q), t).rows;

test("2,000 random questions: the answer of SQLite, in the same order, and exactly the rows SQLite says each row was made of", { skip: !DatabaseSync && "this Node has no SQLite" }, () => {
  let filled = 0, traced = 0;
  for (let seed = 1; seed <= 2000; seed += 1) {
    const r = random(seed), t = tables(r), q = question(r), db = lite(t), by = q.order.length ? ` ORDER BY ${q.order.join(", ")}` : "";
    const a = run(parse(q.text + by.replaceAll(" NULLS LAST", "")), t), name = `seed ${seed}: ${q.text}${by}`;
    alike(a.rows.map((x) => x.map(plain)), db.prepare(q.text + by).all().map((x) => Object.values(x)), name); filled += a.rows.length > 0;
    // which rows belong to an answer row: SQLite is asked for the row numbers behind the same values. A row too many counts as much as one too few
    const ids = q.names.map((n) => `${n ? `${n}.` : ""}id`), had = q.where ? `(${q.where.slice(7)})` : "1", list = (v) => v.map((x) => JSON.stringify(x)).sort(), mine = (i) => a.from(i).map(([, from]) => from);
    if (!q.same) { assert.deepEqual(list(a.rows.map((_, i) => mine(i).map((x) => x[0] ?? null))), list(db.prepare(`SELECT ${ids.map((x, i) => `${x} AS i${i}`).join(", ")} FROM ${q.from} WHERE ${had}`).all().map((x) => Object.values(x))), name); traced += a.rows.length; } else {
      const back = db.prepare(`SELECT ${ids.map((x, i) => `${x} AS i${i}`).join(", ")} FROM ${q.from} WHERE ${[had, ...q.same.map((e) => `(${e}) IS ?`)].join(" AND ")}`);
      a.rows.forEach((x, i) => { const behind = back.all(...x.slice(0, q.same.length).map(plain)); mine(i).forEach((from, k) => assert.deepEqual([...from].sort((c, d) => c - d), [...new Set(behind.map((o) => o[`i${k}`]).filter((v) => v !== null))].sort((c, d) => c - d), `${name}\nrow ${i}`)); traced += 1; });
    }
    db.close();
  }
  assert.ok(filled > 1200 && traced > 4000, `${filled} answers with rows, ${traced} rows traced`);
});

test("where engines differ, this one does what the README says", () => {
  assert.deepEqual(rows("SELECT 5/2, 1/0, 0/0, -7/2, round(2.5), round(-2.5), round(1.25, 1), 1 = NULL, NULL IS NULL FROM u LIMIT 1"), [[2.5, null, null, -3.5, 3, -3, 1.3, null, true]]);
  assert.deepEqual(rows("SELECT a FROM t ORDER BY a"), [[1], [2], [null]]); assert.deepEqual(rows("SELECT a FROM t ORDER BY a DESC"), [[2], [1], [null]]);
  assert.deepEqual(rows("SELECT s FROM t WHERE s LIKE 'abc'"), [["ＡＢＣ"]]); assert.deepEqual(rows("SELECT count(*), count(a), sum(a), min(s), median(a) FROM t WHERE a > 9"), [[0, 0, null, null, null]]);
  assert.deepEqual(rows("SELECT t.a, c FROM t LEFT JOIN u ON t.a = u.a ORDER BY t.a, c"), [[1, null], [2, 5], [2, 7], [null, null]]);
  assert.deepEqual(rows("select A as “Größe” from T where S = ‘x’ -- a note\n;"), [[1]], "capitals, curved marks from a phone, a note, a semicolon");
  assert.deepEqual(rows("SELECT a * 2 AS twice FROM t WHERE twice > 2 AND a IS NOT NULL ORDER BY twice DESC, 1 LIMIT 1 OFFSET 0"), [[4]]);
  assert.equal(run(parse("SELECT a+ a,  a FROM t"), toy).columns.map((c) => c.name).join("|"), "a+ a|a");
  for (const [s, p, yes] of [["", "%", true], ["", "_", false], ["abc", "a%c", true], ["abc", "%b", false], ["aab", "%ab", true], ["a%", "a%", true]]) assert.equal(like(s, p), yes, `${s} ${p}`);
  assert.deepEqual(rows("SELECT substr('abcdef', -2), substr('abcdef', -2, 1), substr('abcdef', 0, 2), substr('abcdef', -9, 5), substr('abcdef', 2, -1), substr('abcdef', 7, -3) FROM u LIMIT 1"), [["ef", "e", "a", "ab", "a", "def"]], "as DuckDB and SQLite count from the end");
  assert.equal(round(1234.5, -2), 1200); assert.equal(near("slaes", ["sales", "roe"]), "sales"); assert.equal(near("x", ["sales"]), null); assert.equal(near("revenue", ["sales", "year"]), "sales"); assert.equal(near("revenue", ["code"]), null); assert.equal(code("SELECT stddev(nothing) FROM t"), "no_function");
});

const BROKEN = {
  empty: "", only_select: "DROP TABLE t", one_select: "SELECT a FROM (SELECT a FROM t)", one_question: "SELECT a FROM t; SELECT a FROM u", long: `SELECT a FROM t -- ${"x".repeat(LIMITS.text)}`, deep: `SELECT ${"(".repeat(200)}1${")".repeat(200)} FROM t`, open_quote: "SELECT 'a FROM t", character: "SELECT a FROM t WHERE a ＝ 1", big: "SELECT 9007199254740993 FROM t",
  expected: "SELECT a WHERE a = 1", expected_name: "SELECT FROM t", left_over: "SELECT a FROM t 5", whole: "SELECT a FROM t LIMIT 1.5", comma_join: "SELECT 1 FROM t, u", join_equal: "SELECT 1 FROM t JOIN u ON t.a > u.a", no_window: "SELECT sum(a) OVER (ORDER BY a) FROM t", no_table: "SELECT a FROM constructor", same_table: "SELECT 1 FROM t JOIN t ON a = a",
  no_column: "SELECT __proto__ FROM t", ambiguous: "SELECT a FROM t JOIN u ON t.a = u.a", no_function: "SELECT toString(a) FROM t", type: "SELECT a + s FROM t", mixed: "SELECT a FROM t WHERE a = 'x'", arguments: "SELECT abs(a, a) FROM t", aggregate_here: "SELECT a FROM t WHERE sum(a) > 1", aggregate_twice: "SELECT sum(count(a)) FROM t",
  not_grouped: "SELECT s, count(*) FROM t", no_place: "SELECT a FROM t ORDER BY 4", distinct_order: "SELECT DISTINCT a FROM t ORDER BY s",
};
test("every mistake is named, in both languages, and none gets through", () => {
  for (const [want, q] of Object.entries(BROKEN)) {
    let e = null; try { run(parse(q), toy); } catch (x) { e = x; } assert.ok(e instanceof SqlError, `${q}: ${e}`); assert.equal(e.code, want, q);
    for (const lang of ["en", "ja"]) assert.doesNotMatch(WORDS[lang].errors[want](e.args), /undefined|\bnull\b|NaN|\[object/, want);
  }
  const known = Object.keys(WORDS.en.errors), source = text("home/warehouse/sql.js"), page = ["slow", "stopped", "lost"];
  for (const [, x] of source.matchAll(/fail\("(\w+)"/g)) assert.ok(known.includes(x), x); for (const x of known) if (!page.includes(x)) assert.ok(source.includes(`"${x}"`), x);
  assert.deepEqual(known.filter((x) => !BROKEN[x] && x !== "empty"), ["too_many", ...page]);
  for (const q of ["SELECT a FROM t WHERE", "SELECT a FROM t ORDER", "SELECT CASE END FROM t", "SELECT a b c FROM t", "SELECT * FROM t WHERE a IN ()", "SELECT t. FROM t", "SELECT u.* FROM t", "SELECT 1e999 FROM t", "SELECT a FROM t LEFT u", "SELECT a FROM t WHERE a = 1 = 1", "\u0000", "SELECT a FROM t WHERE s = 'it''", "SELECT hasownproperty() FROM t", "SELECT t.valueof FROM t"]) assert.ok(code(q), q);
});

test("questions made to hang or to fill the memory end by themselves", () => {
  const n = 74_000, big = { r: { n, columns: { k: { type: "number", data: Array(n).fill(1) }, s: { type: "text", data: Array(n).fill("a".repeat(40)) } } } };
  assert.equal(code("SELECT 1 FROM r a JOIN r b ON a.k = b.k", { r: { n: 750, columns: { k: { type: "number", data: Array(750).fill(1) } } } }), "too_many", "562,500 rows are more than 500,000");
  const heavy = [["SELECT 1 FROM r a JOIN r b ON a.k = b.k", "too_many"], [`SELECT count(*) FROM r WHERE s LIKE '${"%a".repeat(35)}%b'`, null], [`SELECT ${"k+".repeat(1900)}k FROM r LIMIT 1`, "deep"], [`SELECT ${"k+".repeat(400)}k FROM r LIMIT 1`, null], [`SELECT k FROM r WHERE ${"k BETWEEN 1 AND 1 OR ".repeat(150)}k = 1 LIMIT 1`, null], [`SELECT ${"NOT ".repeat(900)}k = 1 FROM r`, "deep"], [`SELECT ${"- ".repeat(900)}k FROM r`, "deep"], [`SELECT true ${"between true and true ".repeat(150)} FROM r LIMIT 1`, null]];
  for (const [q, want] of heavy) { const t = performance.now(); assert.equal(code(q, big), want, q.slice(0, 60)); assert.ok(performance.now() - t < 8000, `${q.slice(0, 60)}: ${performance.now() - t} ms`); }
});

// ---------- the committed tables ----------
const lines = (p) => { const [head, ...all] = text(p).trimEnd().split("\n").map((l) => (l.includes('"') ? [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, "").replaceAll('""', '"')) : l.split(","))); return all.map((v) => Object.fromEntries(head.map((c, i) => [c, v[i]]))); };
const parts = (name) => index.tables[name].parts.map(({ file }) => unpack(JSON.parse(readFileSync(data(file), "utf8"))));

test("the figures are the frozen panels, all of them, each with the report and the label it stands under", () => {
  const own = { revenue: "sales", op_cash_flow: "operating_cash_flow" }, short = Object.fromEntries(lines("tokyo-comps/data/history/companies.csv").map((c) => [c.code, c.edinet_code]));
  for (const [name, file, value, first] of [["years", "history", "value", "first_value"], ["periods", "inyear", "ytd", "first_ytd"]]) {
    const ours = new Set(Object.values(short)), all = parts(name), t = Object.fromEntries(Object.keys(all[0]).map((c) => [c, all.flatMap((p) => p[c].filter((_, i) => ours.has(p.edinet[i])))])), place = new Map(t.edinet.map((e, i) => [`${e} ${t.year_end[i]} ${t.period?.[i] ?? ""}`, i])), panel = lines(`tokyo-comps/data/${file}/panel.csv`); let stated = 0;
    for (const p of panel) {
      const c = own[p.metric] ?? p.metric, i = place.get(`${short[p.code]} ${p.fiscal_year_end} ${p.period ?? ""}`), where = `${p.code} ${p.fiscal_year_end} ${c}`; assert.ok(i !== undefined, where);
      assert.equal(t[c][i], Number(p[value]), where); assert.equal(t[`doc ${c}`][i], p.doc_id, where); assert.equal(t[`element ${c}`][i], p.element, where); if (t[`${c}_first`]) assert.equal(t[`${c}_first`][i], Number(p[first]), where);
    }
    for (const c of Object.keys(t).filter((k) => t[`doc ${k}`] && !k.endsWith("_first"))) t[c].forEach((v, i) => { stated += v !== null; assert.equal(v === null, t[`doc ${c}`][i] === null, `${name} ${c} ${i}`); });
    assert.equal(stated, panel.length);
  }
});

test("money is shown to three figures in both languages, also that of a small company", () => {
  const unit = { tn: 1e12, bn: 1e9, m: 1e6, "": 1, 兆円: 1e12, 億円: 1e8, 万円: 1e4, 円: 1 }, amounts = parts("years").flatMap((p) => ["sales", "operating_income", "net_income", "total_assets"].flatMap((c) => p[c])).filter((v) => v !== null);
  for (const lang of ["en", "ja"]) for (const v of [...amounts, 3_140_000, -3_140_000, 99_960_000, 999_600_000, 812_345, 9_876, 50]) { const said = WORDS[lang].figure("sales", v), [, minus, n, u] = said.match(/^(−?)¥?([\d,.]+)(\D*)$/); assert.ok(Math.abs((minus ? -1 : 1) * Number(n.replaceAll(",", "")) * unit[u] - v) <= 0.0051 * Math.abs(v), `${v}: ${said}`); }
});

test("a sealed company has its numbers of reports in one file and nothing anywhere else", () => {
  const filers = lines("tokyo-comps/data/market/census/filers.csv"), sealed = new Set(filers.filter((f) => f.group === "sealed").map((f) => f.edinet_code)); assert.equal(sealed.size, here.sealed[0]);
  const [c] = parts("companies"); c.edinet.forEach((e, i) => { assert.equal(c.state[i] === "sealed", sealed.has(e), e); if (sealed.has(e)) assert.equal(c.held[i], 0); });
  assert.deepEqual(Object.keys(c).sort(), [...COLUMNS.companies].sort(), "a new column of companies has to be looked at: may a sealed company have it?");
  for (const f of readdirSync(data(""))) if (!/^(companies|index)/.test(f)) for (const [e] of readFileSync(data(f), "utf8").matchAll(/E\d{5}(?=")/g)) assert.ok(!sealed.has(e), `${e} is sealed and stands in ${f}`);
});

test("no figure of a group whose gates are not in the repository or do not hold, whichever way the page was made", () => {
  const group = new Map(lines("tokyo-comps/data/market/census/filers.csv").map((f) => [f.edinet_code, f.group])), holds = (g) => { const p = at(`tokyo-comps/data/market/${g}/quality.json`); return g === "known" || (g !== "sealed" && existsSync(p) && JSON.parse(readFileSync(p, "utf8")).holds === true); };
  for (const name of ["years", "periods"]) for (const p of parts(name)) for (const e of new Set(p.edinet)) assert.ok(holds(group.get(e)), `${name} shows ${e} of the group ${group.get(e)}`);
});

test("the counts are the census's own, the files are the ones the index names, and every figure's report is listed and held", async () => {
  assert.deepEqual(readdirSync(data("")).sort(), ["index.json", ...Object.values(index.tables).flatMap((t) => t.parts.map((p) => p.file))].sort());
  for (const { parts: list } of Object.values(index.tables)) for (const p of list) assert.equal(sha(data(p.file)), p.sha256, p.file);
  const all = parts("reports"), held = new Map(all.flatMap((p) => p.doc.map((d, i) => [d, p.held[i]]))); assert.equal(held.size, index.tables.reports.rows);
  for (const name of ["years", "periods"]) for (const p of parts(name)) for (const c of Object.keys(p).filter((k) => k.startsWith("doc "))) for (const d of p[c]) if (d !== null) assert.equal(held.get(d), true, d);
  if (sha(at("tokyo-comps/data/market/census/filers.csv")) !== index.inputs["market/census/filers.csv"]) return; // the page is older than the census, and says of which day it is
  const [c] = parts("companies"), filers = lines("tokyo-comps/data/market/census/filers.csv"); assert.equal(filers.length, c.edinet.length);
  filers.forEach((f, i) => assert.deepEqual([c.edinet[i], c.name[i], c.code[i], c.annual[i], c.half_year[i], c.quarter[i], c.amendment[i], c.first_filed[i], c.last_filed[i]], [f.edinet_code, f.filer_name, f.sec_codes === "00000" ? null : f.sec_codes.slice(0, 4), +f.annual, +f.half, +f.other_quarters + +f.quarter_unknown, +f.amendments, f.first_filed, f.last_filed]));
});

test("the search finds a company by any of its names and codes", () => {
  const first = (s) => store.find(s).hits[0]?.code;
  for (const s of ["トヨタ自動車", "とよた", "７２０３", "7203", "e02144", "toyota motor", "ﾄﾖﾀ", "株式会社 トヨタ", "㈱トヨタ", "(株)トヨタ自動車", "トヨタ自動車（株）"]) assert.equal(first(s), "7203", s);
  assert.equal(first("国際石油開発"), "1605", "a name it had before"); assert.deepEqual(store.find("zzzz"), { found: 0, hits: [] }); assert.deepEqual(store.find("  "), { found: 0, hits: [] }); assert.ok(store.find("a").found > 100);
  assert.equal(store.named("7203"), "E02144"); assert.equal(store.named("e02144"), "E02144"); assert.equal(store.named("9ZZZ"), null); assert.equal(store.named("0000"), null, "EDINET's way to say that there is no stock number yet");
});

test("one company: every report once, in its year; nothing but numbers of reports for a sealed one", async () => {
  const c = await store.company("E02144"); assert.equal(c.years.reduce((n, y) => n + y.reports.length, 0), c.annual + c.half_year + c.quarter + c.amendment); assert.equal(c.years[0].figures, null);
  const y = c.years.find((x) => x.end === "2024-03-31"); assert.deepEqual(y.reports.map((r) => r.kind), ["quarter", "half-year", "quarter", "annual"]); assert.equal(y.figures.sales, 45_095_325_000_000);
  const sealed = store.find("トヨタ紡織").hits[0]; assert.equal(sealed.state, "sealed"); assert.deepEqual((await store.company(sealed.edinet)).years, []);
  assert.equal((await store.ask(`SELECT count(*) FROM reports WHERE edinet = '${sealed.edinet}'`)).rows[0][0], 0);
});

test("the questions to start from run in both languages, give rows, and mean what their words say", async () => {
  const seen = {};
  for (const lang of ["en", "ja"]) for (const [id, , q] of QUESTIONS(lang)) { const a = await store.ask(q); assert.ok(a.rows.length > 5, id); assert.ok(a.rows.every((r) => r.every((v) => v !== null)) || id === "industry", `${id}: something is empty`); if (!a.tables.every((t) => NO_REPORT.includes(t))) assert.ok(store.sources(a, 0).length > 0, id); if (lang === "en") seen[id] = a; else assert.deepEqual(a.rows.length, seen[id].rows.length); }
  assert.ok(!seen.growth.rows.some(([name]) => /tsuruha|ツルハ/i.test(name)), "a company that moved its closing day in between is not compared"); for (const [, low, high] of seen.margin.rows) assert.ok(low > 0.2 && low <= high);
  for (const [, , a, b] of seen.again.rows) assert.ok(Math.abs(b / a - 1) > 0.05); assert.ok(seen.again.rows.every((_, i) => store.sources(seen.again, i).length === 2), "what was said first and what is said now stand in two reports");
  for (const r of seen.half.rows) assert.ok(r[3] > 0 && r[3] <= 1); assert.equal(seen.month.rows.length, 12); assert.equal(seen.industry.rows.reduce((n, r) => n + r[1], 0), index.tables.companies.rows);
});

test("emissions are the warehouse's, one a company and year, and lead to the ministry's row", async () => {
  const all = parts("emissions").flatMap((p) => p.edinet.map((e, i) => `${e} ${p.year[i]}`)); assert.equal(new Set(all).size, all.length); assert.equal(all.length, index.tables.emissions.rows);
  const c = await store.company("E02144"), y = c.years.find((x) => x.end === "2021-03-31"); assert.equal(y.emissions.tonnes, 1_189_749); assert.match(y.emissions.file, /^FY2020_/); assert.ok(y.emissions.row > 0);
  const a = await store.ask("SELECT tonnes FROM emissions WHERE code = '7203' AND year = 2020"); assert.deepEqual(a.rows, [[1_189_749]]); assert.deepEqual(store.sources(a, 0), []);
});

test("the short form of a file gives back what went in", () => {
  const raw = { doc: ["A", "B", "B"], "doc own": ["A", "X", "Y"], sales: [4, null, 5], operating_income: [1, 2, null], "doc sales": { of: "doc", where: "sales", but: [[2], ["C"]] }, "doc operating_income": { of: "doc own", where: "operating_income", but: [[], []] }, operating_margin: { of: "operating_income", by: "sales", but: [[2], [0.3]] }, standard: { of: ["IFRS"], at: [0, null, 0] } };
  assert.deepEqual(unpack(raw), { sales: [4, null, 5], operating_income: [1, 2, null], "doc sales": ["A", null, "C"], "doc operating_income": ["A", "X", null], operating_margin: [0.25, null, 0.3], standard: ["IFRS", null, "IFRS"] });
  assert.deepEqual(unpack({ doc: ["A"], held: [true] }), { doc: ["A"], held: [true] }, "the numbers of the reports themselves");
});

test("two companies of one name are two companies", () => {
  const n = 6, col = (type, data) => ({ type, data }), years = { n, columns: { edinet: col("text", ["E1", "E1", "E1", "E2", "E2", "E2"]), name: col("text", Array(n).fill("同名")), name_en: col("text", Array(n).fill("SAME")), year: col("number", [2023, 2024, 2025, 2023, 2024, 2025]), operating_margin: col("number", [0.3, 0.3, 0.3, 0.5, 0.5, 0.1]) } };
  for (const lang of ["en", "ja"]) assert.equal(run(parse(QUESTIONS(lang)[0][2]), { years }).rows.length, 1);
});

test("a CSV holds the answer and the numbers of its reports, and nothing a spreadsheet would run", async () => {
  const a = await store.ask("SELECT name, year, sales FROM years WHERE code = '7203' AND year >= 2024 ORDER BY year"), out = csv(a.columns, a.rows, (i) => store.sources(a, i));
  assert.equal(out, "\ufeffname,year,sales,reports,report_numbers\r\nトヨタ自動車株式会社,2024,48036704000000,1,S100VWVY\r\nトヨタ自動車株式会社,2025,50684952000000,1,S100Y8NY\r\n".replace(/S100VWVY/, store.sources(a, 0)[0].doc));
  assert.equal(csv([{ name: '=a"b' }, { name: "n" }], [["=HYPERLINK(1)", -1], ["+1", null], ["@x", 2], ["a,b", 1.5], ["-1", true]]), '\ufeff"\'=a""b",n\r\n\'=HYPERLINK(1),-1\r\n\'+1,\r\n\'@x,2\r\n"a,b",1.5\r\n\'-1,true\r\n');
});

test("the page: both languages alike, nothing made from text as HTML, and what a visit weighs", () => {
  const shape = (v) => (typeof v === "function" ? "f" : Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v), f = { companies: 1, held: 1, sealed: 1, listed: 2, doc: "", from: "", to: "", functions: "", emitters: 1, gasYears: [1, 2] };
  assert.deepEqual(shape(WORDS.en), shape(WORDS.ja)); assert.deepEqual(shape(TEXT.en(f)), shape(TEXT.ja(f))); assert.deepEqual(shape(QUESTIONS("en")), shape(QUESTIONS("ja")));
  const js = ["page.js", "words.js", "worker.js", "tables.js", "sql.js"]; for (const x of js) assert.doesNotMatch(text(`home/warehouse/${x}`), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|importScripts|https?:\/\/(?!disclosure2\.edinet-fsa\.go\.jp\/")/, x);
  const gz = (p) => gzipSync(readFileSync(at(p)), { level: 9 }).length, sum = (list) => list.reduce((n, p) => n + gz(p), 0);
  const first = sum(["home/warehouse/index.html", "home/home.css", "home/warehouse/warehouse.css", "home/js.js", "home/words.js", "home/warehouse/page.js", "home/warehouse/words.js"]) + readFileSync(at("tokyo-comps/fonts/archivo.woff2")).length;
  const search = sum(["home/warehouse/worker.js", "home/warehouse/tables.js", "home/warehouse/sql.js", "home/warehouse/data/index.json", "home/warehouse/data/companies-00.json"]); assert.ok(first < 90_000, `first visit ${first}`); assert.ok(search < 160_000, `first search ${search}`);
});
