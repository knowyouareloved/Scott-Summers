// Random questions for the engine of home/warehouse/sql.js, all inside the part of SQL it knows, over small tables full of NULLs and ties.
// text is what a visitor could type; same: the expressions whose values say which rows belong to one row of the answer. SQLite divides whole numbers without a remainder, so every number is written with a point.
export function random(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function tables(r) {
  const pick = (v) => v[Math.floor(r() * v.length)], column = (type, n, one) => ({ type, data: Array.from({ length: n }, () => (r() < 0.15 ? null : one())) });
  const make = (n) => ({ n, columns: { id: { type: "number", data: Array.from({ length: n }, (_, i) => i) }, a: column("number", n, () => Math.floor(r() * 7) - 3), b: column("number", n, () => Math.round(r() * 4000 - 1000) / 8), k: column("number", n, () => Math.floor(r() * 5)), s: column("text", n, () => pick(["", "a", "ab", "AB", "b_c", "100%", "カカオ", "it's", "2024-03-31", "2023-12-31"])), t: column("text", n, () => pick(["x", "y", "z"])) } });
  return { one: make(Math.floor(r() * 24)), two: make(Math.floor(r() * 16)) };
}

export function question(r, { median = false } = {}) {
  const pick = (v) => v[Math.floor(r() * v.length)], chance = (p) => r() < p, two = chance(0.35), names = two ? ["p", "q"] : [""], number = () => pick(["0.0", "1.0", "2.0", "3.5", "10.0", "0.25"]), string = () => pick(["'a'", "'ab'", "'x'", "'y'", "''", "'it''s'", "'2024-01-01'"]);
  const col = (...c) => { const t = pick(names); return (t ? `${t}.` : "") + pick(c); };
  const num = (d) => (d <= 0 || chance(0.35) ? (chance(0.75) ? col("a", "b", "k") : number()) : pick([() => `(${num(d - 1)} ${pick(["+", "-", "*", "/"])} ${num(d - 1)})`, () => `-${col("a", "b")}`, () => `abs(${num(d - 1)})`, () => `coalesce(${num(d - 1)}, ${num(d - 1)})`, () => `nullif(${num(d - 1)}, ${number()})`, () => `length(${str(d - 1)})`, () => `CASE WHEN ${bool(d - 1)} THEN ${num(d - 1)} ELSE ${num(d - 1)} END`, () => `CASE WHEN ${bool(d - 1)} THEN ${num(d - 1)} END`])());
  const str = (d) => (d <= 0 || chance(0.5) ? (chance(0.8) ? col("s", "t") : string()) : pick([() => `(${str(d - 1)} || ${str(d - 1)})`, () => `substr(${str(d - 1)}, ${pick(["1.0", "2.0", "-2.0"])}, ${pick(["1.0", "3.0"])})`, () => `coalesce(${str(d - 1)}, ${string()})`])());
  const bool = (d) => (d <= 0 || chance(0.5) ? pick([() => `${num(d - 1)} ${pick(["=", "<>", "<", "<=", ">", ">="])} ${num(d - 1)}`, () => `${str(0)} ${pick(["=", "<>", "<", ">="])} ${str(0)}`, () => `${col("a", "b", "s")} IS ${chance(0.5) ? "NOT " : ""}NULL`, () => `${num(0)} ${chance(0.4) ? "NOT " : ""}BETWEEN ${num(0)} AND ${num(0)}`, () => `${col("a", "k")} ${chance(0.4) ? "NOT " : ""}IN (${number()}, ${chance(0.2) ? "NULL" : number()}, 1.0)`, () => `${str(0)} ${chance(0.3) ? "NOT " : ""}LIKE ${pick(["'%a%'", "'a_'", "'%'", "'%b'", "'カ%'", "'2024%'", "'_'"])}`])() : pick([() => `(${bool(d - 1)} AND ${bool(d - 1)})`, () => `(${bool(d - 1)} OR ${bool(d - 1)})`, () => `NOT (${bool(d - 1)})`])());
  const from = two ? `one p ${chance(0.5) ? "LEFT JOIN" : "JOIN"} two q ON p.k = q.${pick(["k", "a"])}${chance(0.3) ? ` AND ${pick(["p.t = q.t", "q.b > 0.0", "p.b < q.b"])}` : ""}` : pick(["one", "two"]);
  const where = chance(0.6) ? ` WHERE ${bool(2)}` : "", sorted = () => `${pick(["", " ASC", " DESC"])}`;
  if (chance(0.5)) {
    const keys = pick([[], [pick([col("k", "t"), str(1), `(${num(1)} + 0.0)`])], [col("k"), col("t")]]), calls = ["count(*)", `count(${col("a", "s")})`, `count(DISTINCT ${col("a", "s", "k")})`, `sum(${num(1)})`, `avg(${num(1)})`, `min(${chance(0.5) ? num(1) : str(1)})`, `max(${chance(0.5) ? num(1) : str(1)})`, `sum(a) / count(*)`.replaceAll("a)", `${col("a")})`), ...(median ? [`median(${num(1)})`] : [])];
    const shown = [...keys, pick(calls), pick(calls)];
    return { text: `SELECT ${shown.map((e, i) => `${e} AS c${i + 1}`).join(", ")} FROM ${from}${where}${keys.length ? ` GROUP BY ${keys.join(", ")}` : ""}${chance(0.3) ? ` HAVING ${pick([`count(*) > ${number()}`, `max(${col("b")}) IS NOT NULL`, `min(${col("a")}) < avg(${col("b")})`])}` : ""}`, order: keys.map((_, i) => `c${i + 1}${sorted()} NULLS LAST`), from, where, names, same: keys };
  }
  const shown = Array.from({ length: 1 + Math.floor(r() * 3) }, () => (chance(0.5) ? num(2) : chance(0.6) ? str(1) : bool(1)));
  const distinct = chance(0.3);
  return { text: `SELECT ${distinct ? "DISTINCT " : ""}${shown.map((e, i) => `${e} AS c${i + 1}`).join(", ")} FROM ${from}${where}`, order: shown.map((_, i) => `c${i + 1}${sorted()} NULLS LAST`), from, where, names, same: distinct ? shown : null };
}

/** `node home/tests/warehouse-random.mjs 1 500` prints one question a line with its tables and this engine's answer, for tokyo-comps/tests/test_warehouse_page.py. */
if (process.argv[1]?.endsWith("warehouse-random.mjs")) {
  const { parse, run } = await import("../warehouse/sql.js"), [from, to] = process.argv.slice(2).map(Number);
  for (let seed = from; seed < to; seed += 1) { const r = random(seed), t = tables(r), q = question(r, { median: true }), text = `${q.text}${q.order.length ? ` ORDER BY ${q.order.join(", ")}` : ""}`; process.stdout.write(`${JSON.stringify({ seed, tables: t, text, rows: run(parse(text.replaceAll(" NULLS LAST", "")), t).rows })}\n`); }
}
