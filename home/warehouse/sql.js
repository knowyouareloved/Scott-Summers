// A small part of SQL over tables held as columns. One SELECT, joins on equalities, and for every row of the answer the rows it was made of.
// No DOM and no eval: a question becomes a tree, the tree becomes functions. What is supported and why it is not SQLite: home/README.md.
//
//   const q = parse(text); q.tables                          the tables it names, so that only those are loaded
//   const a = run(q, { years: { n, columns: { sales: { type: "number", data: [...] } } } });
//   a.columns, a.rows, a.from(i)                             names and types, values, [[table, [row, ...], [column, ...]], ...]
//
// NULL is null. x/0 is NULL. NULL sorts last. LIKE does not tell capitals or full-width letters apart. Everything else is as in DuckDB.

export const LIMITS = { text: 4000, depth: 60, operators: 500, rows: 500_000 };
/** code names the message in words.js, args fill it, at is the place in the text. */
export class SqlError extends Error {
  constructor(code, args = {}, at = null) { super(`${code} ${JSON.stringify(args)}`); this.code = code; this.args = args; this.at = at; }
}
const fail = (code, args, at) => { throw new SqlError(code, args, at); };

// ---------- the text becomes a tree ----------
const KEYWORDS = new Set("select distinct from join left outer inner on where group by having order asc desc limit offset as and or not in between like is null case when then else end true false".split(" "));
const TOKEN = /\s+|--[^\n]*|(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([\p{L}_][\p{L}\p{N}_]*)|"((?:[^"]|"")*)"|'((?:[^']|'')*)'|“([^”]*)”|[‘’]([^‘’]*)[‘’]|(<>|!=|<=|>=|\|\||[-+*/=<>(),.;])/iuy;

function tokens(text) {
  if (text.length > LIMITS.text) fail("long", { n: LIMITS.text });
  const out = [];
  for (let at = 0; at < text.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(text);
    if (!m) fail(/["'“‘’]/.test(text[at]) ? "open_quote" : "character", { found: String.fromCodePoint(text.codePointAt(at)) }, at);
    const [whole, number, word] = m, quoted = m[3] ?? m[5], string = m[4] ?? m[6], sign = m[7], low = word?.toLowerCase(); // a phone types curved quotation marks
    if (number && !(Math.abs(Number(number)) <= Number.MAX_SAFE_INTEGER)) fail("big", { found: whole }, at);
    if (number) out.push({ kind: "number", value: Number(number), text: whole, at });
    else if (word) out.push(KEYWORDS.has(low) ? { kind: "key", value: low, text: whole, at } : { kind: "name", value: low, text: word, at });
    else if (quoted !== undefined) out.push({ kind: "name", value: quoted.replaceAll('""', '"').toLowerCase(), text: quoted.replaceAll('""', '"'), at });
    else if (string !== undefined) out.push({ kind: "string", value: string.replaceAll("''", "'"), text: whole, at });
    else if (sign) out.push({ kind: "sign", value: sign === "!=" ? "<>" : sign, text: whole, at });
  }
  out.push({ kind: "end", value: "", text: "", at: text.length });
  return out;
}

export function parse(text) {
  const all = tokens(text); let k = 0, depth = 0;
  const now = () => all[k], is = (...values) => ["key", "sign"].includes(now().kind) && values.includes(now().value);
  const take = (...values) => (is(...values) ? all[k++] : null);
  const need = (value) => take(value) ?? fail("expected", { wanted: value.toUpperCase(), found: now().text }, now().at);
  const name = () => (now().kind === "name" ? all[k++] : fail("expected_name", { found: now().text }, now().at));
  const list = (one) => { const out = [one()]; while (take(",")) out.push(one()); return out; };
  let operators = 0; const counted = (t) => { if (t && (operators += 1) > LIMITS.operators) fail("deep", {}, t.at); return t; }; // a long chain is a deep tree too
  const deeper = (f) => { if ((depth += 1) > LIMITS.depth) fail("deep", {}, now().at); const out = f(); depth -= 1; return out; };

  const expression = () => deeper(or);
  const chain = (next, ...ops) => () => { let a = next(); for (let t; (t = counted(take(...ops)));) a = { op: t.value, args: [a, next()], at: t.at }; return a; };
  const or = () => chain(and, "or")(), and = () => chain(not, "and")();
  const not = () => { const t = take("not"); return t ? { op: "not", args: [deeper(not)], at: t.at } : compare(); };
  function compare() {
    let a = sum();
    for (;;) {
      const t = counted(take("=", "<>", "<", "<=", ">", ">="));
      if (t) { a = { op: t.value, args: [a, sum()], at: t.at }; continue; }
      if (counted(take("is"))) { const no = take("not"); need("null"); a = { op: "null", args: [a], at: now().at }; if (no) a = { op: "not", args: [a], at: a.at }; continue; }
      const no = all[k + 1] && is("not") && ["in", "between", "like"].includes(all[k + 1].value) ? all[k++] : null, u = counted(take("in", "between", "like"));
      if (!u) return a;
      if (u.value === "in") { need("("); a = { op: "in", args: [a, ...list(expression)], at: u.at }; need(")"); }
      if (u.value === "between") { const low = sum(); need("and"); a = { op: "between", args: [a, low, sum()], at: u.at }; }
      if (u.value === "like") a = { op: "like", args: [a, sum()], at: u.at };
      if (no) a = { op: "not", args: [a], at: no.at };
    }
  }
  const sum = () => chain(product, "+", "-", "||")(), product = () => chain(sign, "*", "/")();
  const sign = () => { const t = take("-", "+"); if (!t) return atom(); const a = deeper(sign); return t.value === "+" ? a : { op: "negative", args: [a], at: t.at }; };
  function atom() {
    const t = now();
    if (t.kind === "number" || t.kind === "string") { k += 1; return { value: t.value, at: t.at }; }
    if (take("true")) return { value: true, at: t.at };
    if (take("false")) return { value: false, at: t.at };
    if (take("null")) return { value: null, at: t.at };
    if (take("(")) { if (is("select")) fail("one_select", {}, now().at); const a = expression(); need(")"); return a; }
    if (take("case")) {
      const args = [], base = is("when") ? null : expression();
      while (take("when")) { const c = expression(); need("then"); args.push(base ? { op: "=", args: [base, c], at: c.at } : c, expression()); }
      if (!args.length) need("when");
      args.push(take("else") ? expression() : { value: null, at: now().at }); need("end");
      return { op: "case", args, at: t.at };
    }
    const n = name();
    if (take("(")) {
      const distinct = Boolean(take("distinct")), star = !distinct && take("*"), args = star || is(")") ? [] : list(expression); need(")");
      if (is(".")) fail("expected", { wanted: ")", found: "." }, now().at);
      if (now().value === "over" && now().kind === "name") fail("no_window", {}, now().at);
      return { call: n.value, args, star: Boolean(star), distinct, at: n.at };
    }
    if (take(".")) { const c = name(); return { table: n.value, column: c.value, text: c.text, at: n.at }; }
    return { column: n.value, text: n.text, at: n.at };
  }

  if (!is("select")) fail(now().kind === "end" ? "empty" : "only_select", { found: now().text }, now().at);
  need("select");
  const q = { distinct: Boolean(take("distinct")), from: [], joins: [], where: null, group: [], having: null, order: [], limit: Infinity, offset: 0 };
  q.select = list(() => {
    const at = now().at;
    if (take("*")) return { star: true, at };
    if (now().kind === "name" && all[k + 1].value === "." && all[k + 2].value === "*" && all[k + 2].kind === "sign") { const t = name(); k += 2; return { star: true, table: t.value, at }; }
    const e = expression(), as = take("as") || now().kind === "name" ? name() : null;
    return { e, name: as?.text ?? (e.text || text.slice(at, all[k - 1].at + all[k - 1].text.length).replace(/\s+/g, " ")), alias: as?.value };
  });
  const table = () => { if (is("(")) fail("one_select", {}, now().at); const t = name(), as = take("as") || now().kind === "name" ? name() : t; return { table: t.value, as: as.value, at: t.at }; };
  need("from"); q.from = [table()];
  if (is(",")) fail("comma_join", {}, now().at);
  for (;;) {
    const left = take("left"); if (left) take("outer"); else take("inner");
    if (!take("join")) { if (left) need("join"); break; }
    const t = table(); need("on"); q.from.push(t); q.joins.push({ left: Boolean(left), on: expression() });
  }
  if (take("where")) q.where = expression();
  if (take("group")) { need("by"); q.group = list(expression); }
  if (take("having")) q.having = expression();
  if (take("order")) { need("by"); q.order = list(() => ({ e: expression(), down: take("asc", "desc")?.value === "desc" })); }
  const whole = () => { const t = now(); if (t.kind !== "number" || !Number.isInteger(t.value)) fail("whole", { found: t.text }, t.at); k += 1; return t.value; };
  if (take("limit")) q.limit = whole();
  if (take("offset")) q.offset = whole();
  take(";");
  if (now().kind !== "end") fail(is("select") || all[k - 1].value === ";" ? "one_question" : "left_over", { found: now().text }, now().at);
  q.tables = [...new Set(q.from.map((t) => t.table))];
  return q;
}

// ---------- the functions ----------
const fold = (s) => s.normalize("NFKC").toLowerCase();
/** % is any run of characters, _ is one. Two pointers, so a pattern full of % costs its length times the text's and no more. */
export function like(text, pattern) {
  let t = 0, p = 0, star = -1, from = 0;
  while (t < text.length) {
    if (p < pattern.length && pattern[p] === "%") { star = p; p += 1; from = t; } else if (p < pattern.length && (pattern[p] === "_" || pattern[p] === text[t])) { t += 1; p += 1; } else if (star >= 0) { p = star + 1; from += 1; t = from; } else return false;
  }
  while (pattern[p] === "%") p += 1;
  return p === pattern.length;
}
const finite = (v) => (Number.isFinite(v) ? v : null);
export function round(v, digits = 0) { const by = 10 ** Math.max(-15, Math.min(15, Math.trunc(digits))), n = Math.round(Math.abs(v) * by) / by; return Number.isFinite(n) ? Math.sign(v) * n || 0 : v; }
const N = "number", T = "text", B = "boolean";
/** name: [types of the arguments ("..." repeats the last), type of the result, the function]. A NULL argument gives NULL, but for the two that ask for it. */
const FUNCTIONS = {
  abs: [[N], N, Math.abs], round: [[N, N], N, round, 1], power: [[N, N], N, (a, b) => finite(a ** b)], lower: [[T], T, (s) => s.toLowerCase()], upper: [[T], T, (s) => s.toUpperCase()], length: [[T], N, (s) => [...s].length],
  substr: [[T, N, N], T, (s, from, n = Infinity) => { const c = [...s], a = from < 0 ? c.length + from : from - 1; return c.slice(Math.max(0, Math.min(a, a + n)), Math.max(0, a, a + n)).join(""); }, 2],
};
const COMPARE = { "=": (a, b) => a === b, "<>": (a, b) => a !== b, "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b };
const ARITHMETIC = { "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => (b === 0 ? null : a / b) };
const total = (v) => { let s = 0, c = 0; for (const x of v) { const y = x - c, t = s + y; c = t - s - y; s = t; } return s; }; // compensated, so the order of the rows does not show
const least = (v, better) => { let m = v[0]; for (const x of v) if (better(x, m)) m = x; return m; };
const AGGREGATES = {
  count: [null, N, (v) => v.length], sum: [N, N, total], avg: [N, N, (v) => total(v) / v.length], min: [null, null, (v) => least(v, (a, b) => a < b)], max: [null, null, (v) => least(v, (a, b) => a > b)],
  median: [N, N, (v) => { const s = Float64Array.from(v).sort(), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }],
};
export const NAMES = [...Object.keys(FUNCTIONS), "coalesce", "nullif", ...Object.keys(AGGREGATES)].sort();

/** Other words for a column: those of the reports and of the warehouse. */
const MEANT = { revenue: "sales", turnover: "sales", profit: "net_income", operating_profit: "operating_income", fiscal_year: "year", fiscal_year_end: "year_end", edinet_code: "edinet", sec_code: "code", ticker: "code", name_ja: "name", op_cash_flow: "operating_cash_flow", filed_on: "filed", listed_on: "filed", doc_id: "doc", company: "name" };
/** The nearest name that exists, if one is near: at most two letters off, by the usual edit distance. */
export function near(name, names) {
  const off = (a, b) => { let row = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i += 1) { const next = [i]; for (let j = 1; j <= b.length; j += 1) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]))); row = next; } return row[b.length]; };
  if (names.includes(MEANT[name])) return MEANT[name];
  const best = names.map((n) => [n.startsWith(name) || (n.length > 3 && name.startsWith(n)) ? 1 : off(name.slice(0, 40), n), n]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= Math.min(2, name.length - 1) ? best[1] : null;
}
const same = (a, b) => a === b || (a.op === b.op && a.call === b.call && a.value === b.value && a.slot === b.slot && a.column === b.column && a.distinct === b.distinct && a.star === b.star && (a.args?.length ?? 0) === (b.args?.length ?? 0) && (a.args ?? []).every((x, i) => same(x, b.args[i])));
const some = (e, f) => f(e) || (e.args ?? []).some((x) => some(x, f));
const isAggregate = (e) => e.call !== undefined && Object.hasOwn(AGGREGATES, e.call);

// ---------- names find their columns, types are checked ----------
function binder(q, tables) {
  const from = q.from.map((t, i) => {
    if (!Object.hasOwn(tables, t.table)) fail("no_table", { name: t.table, near: near(t.table, Object.keys(tables)), have: Object.keys(tables) }, t.at);
    if (q.from.findIndex((u) => u.as === t.as) !== i) fail("same_table", { name: t.as }, t.at);
    return { ...tables[t.table], as: t.as };
  });
  const used = from.map(() => new Set());
  function column(e, upTo) {
    const hits = from.slice(0, upTo).flatMap((t, i) => ((!e.table || e.table === t.as) && Object.hasOwn(t.columns, e.column) ? [i] : []));
    if (e.table && !from.some((t) => t.as === e.table)) fail("no_table", { name: e.table, near: null, have: from.map((t) => t.as) }, e.at);
    if (hits.length > 1) fail("ambiguous", { name: e.column, one: `${from[hits[0]].as}.${e.column}`, two: `${from[hits[1]].as}.${e.column}` }, e.at);
    return hits.length ? hits[0] : null;
  }
  const want = (e, type, op) => { if (type && e.type && e.type !== type) fail("type", { op, wanted: type, found: e.type }, e.at); return e; };
  const alike = (args, op) => { const type = args.find((a) => a.type)?.type ?? null; for (const a of args) if (a.type && a.type !== type) fail("mixed", { op, one: type, two: a.type }, a.at); return type; };
  /** aliases: may a name stand for a column of the answer. inside: are we inside an aggregate. */
  function bind(e, { aliases = true, inside = false, upTo = from.length, aggregates = true } = {}) {
    const o = { aliases, inside, upTo, aggregates };
    if (e.column !== undefined) {
      const slot = column(e, upTo);
      if (slot === null) {
        const alias = aliases && !e.table && q.select.find((s) => s.alias === e.column);
        if (alias) return bind(alias.e, { ...o, aliases: false });
        const have = from.flatMap((t) => (e.table && e.table !== t.as ? [] : Object.keys(t.columns)));
        fail("no_column", { name: e.text, near: near(e.column, have) }, e.at);
      }
      used[slot].add(e.column);
      return { column: e.column, slot, type: from[slot].columns[e.column].type, at: e.at };
    }
    if (e.value !== undefined) return { value: e.value, type: e.value === null ? null : e.value === true || e.value === false ? B : typeof e.value === "number" ? N : T, at: e.at };
    if (isAggregate(e)) {
      if (!aggregates) fail("aggregate_here", { name: e.call }, e.at);
      if (inside) fail("aggregate_twice", { name: e.call }, e.at);
      const [takes, gives] = AGGREGATES[e.call], args = e.args.map((a) => bind(a, { ...o, inside: true }));
      if (e.star ? e.call !== "count" : args.length !== 1) fail("arguments", { name: e.call }, e.at);
      if (takes) want(args[0], takes, e.call);
      return { ...e, args, type: gives ?? args[0].type };
    }
    if (e.call && !["coalesce", "nullif"].includes(e.call) && !Object.hasOwn(FUNCTIONS, e.call)) fail("no_function", { name: e.call, near: near(e.call, NAMES), have: NAMES }, e.at);
    const args = (e.args ?? []).map((a) => bind(a, o)), out = { ...e, args };
    if (e.call) {
      if (e.star || e.distinct) fail("arguments", { name: e.call }, e.at);
      if (e.call === "coalesce" || e.call === "nullif") { if (e.call === "nullif" ? args.length !== 2 : !args.length) fail("arguments", { name: e.call }, e.at); return { ...out, type: alike(args, e.call) }; }
      const [takes, gives, , least = takes.length] = FUNCTIONS[e.call];
      if (args.length < least || args.length > takes.length) fail("arguments", { name: e.call }, e.at);
      args.forEach((a, i) => want(a, takes[i], e.call));
      return { ...out, type: gives };
    }
    if (e.op === "case") { args.forEach((a, i) => { if (i % 2 === 0 && i < args.length - 1) want(a, B, "when"); }); return { ...out, type: alike(args.filter((_, i) => i % 2 || i === args.length - 1), "case") }; }
    if (["and", "or", "not"].includes(e.op)) { args.forEach((a) => want(a, B, e.op)); return { ...out, type: B }; }
    if (e.op === "null") return { ...out, type: B };
    if (e.op === "like" || e.op === "||") { args.forEach((a) => want(a, T, e.op)); return { ...out, type: e.op === "like" ? B : T }; }
    if (e.op === "in" || e.op === "between" || Object.hasOwn(COMPARE, e.op)) { alike(args, e.op); return { ...out, type: B }; }
    args.forEach((a) => want(a, N, e.op === "negative" ? "-" : e.op)); return { ...out, type: N };
  }
  return { from, used, bind };
}

// ---------- the tree becomes functions of the current row ----------
/** at[i] is the current row of table i (-1: a LEFT JOIN found none). given: expressions whose value is already known, for groups. */
function compile(e, from, at, given = []) {
  const known = given.findIndex((g) => same(g.e, e)); if (known >= 0) { const g = given[known]; return () => g.value; }
  if (e.column !== undefined) { const { data } = from[e.slot].columns[e.column], s = e.slot; return () => (at[s] < 0 ? null : data[at[s]]); }
  if (e.value !== undefined) { const v = e.value; return () => v; }
  const f = e.args.map((a) => compile(a, from, at, given)), [a, b, c] = f, both = (x, y) => (x === false || y === false ? false : x === null || y === null ? null : true);
  if (e.call === "coalesce") return () => { for (const x of f) { const v = x(); if (v !== null) return v; } return null; };
  if (e.call === "nullif") return () => { const v = a(); return v === b() ? null : v; };
  if (e.call) { const g = FUNCTIONS[e.call][2]; return () => { const v = []; for (const x of f) { const y = x(); if (y === null) return null; v.push(y); } return g(...v); }; }
  switch (e.op) {
    case "and": return () => { const x = a(); return x === false ? false : both(x, b()); };
    case "or": return () => { const x = a(); if (x === true) return true; const y = b(); return y === true ? true : x === null || y === null ? null : false; };
    case "not": return () => { const x = a(); return x === null ? null : !x; };
    case "between": return () => { const x = a(), low = b(), high = c(); return x === null ? null : both(low === null ? null : x >= low, high === null ? null : x <= high); };
    case "null": return () => a() === null;
    case "negative": return () => { const x = a(); return x === null ? null : 0 - x; };
    case "||": return () => { const x = a(), y = b(); return x === null || y === null ? null : x + y; };
    case "like": { let last, folded; return () => { const x = a(), y = b(); if (x === null || y === null) return null; if (y !== last) { last = y; folded = fold(y); } return like(fold(x), folded); }; }
    case "in": return () => { const x = a(); if (x === null) return null; let open = false; for (let i = 1; i < f.length; i += 1) { const y = f[i](); if (y === x) return true; if (y === null) open = true; } return open ? null : false; };
    case "case": return () => { for (let i = 0; i + 1 < f.length; i += 2) if (f[i]() === true) return f[i + 1](); return f.at(-1)(); };
    default: { const sums = Object.hasOwn(ARITHMETIC, e.op), g = (sums ? ARITHMETIC : COMPARE)[e.op]; return () => { const x = a(), y = b(); if (x === null || y === null) return null; const v = g(x, y); return sums && v !== null ? finite(v) : v; }; }
  }
}
const keyOf = (values) => (values.length === 1 ? values[0] : JSON.stringify(values));
/** NULL last, whichever way it is sorted, as DuckDB does. Text goes by the numbers of its characters, not by a language. */
const order = (a, b, down) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : (a < b ? -1 : 1) * (down ? -1 : 1));

export function run(q, tables) {
  const { from, used, bind } = binder(q, tables), width = from.length, at = new Int32Array(width).fill(-1);
  const plain = { aggregates: false };

  // names and types first, so that a mistake is told before any row is read
  const select = q.select.flatMap((s) => {
    if (!s.star) return [{ name: s.name, alias: s.alias, e: bind(s.e, { aliases: false }) }];
    const hit = from.filter((t) => !s.table || t.as === s.table); if (!hit.length) fail("no_table", { name: s.table, near: null, have: from.map((t) => t.as) }, s.at);
    return hit.flatMap((t) => Object.keys(t.columns).map((c) => ({ name: c, e: bind({ column: c, table: t.as, text: c, at: s.at }, { aliases: false }) })));
  });
  const truth = (e, what) => { if (e.type && e.type !== B) fail("type", { op: what, wanted: B, found: e.type }, e.at); return e; };
  const joins = q.joins.map((j, i) => {
    const parts = [], split = (e) => (e.op === "and" ? e.args.forEach(split) : parts.push(truth(bind(e, { ...plain, aliases: false, upTo: i + 2 }), "ON"))); split(j.on);
    const side = (e) => { let old = false, own = false; some(e, (x) => { if (x.slot !== undefined) { if (x.slot === i + 1) own = true; else old = true; } return false; }); return own && !old ? "own" : old && !own ? "old" : null; };
    const keys = [], rest = [];
    for (const p of parts) { const [a, b] = p.op === "=" ? p.args.map(side) : []; if (a === "old" && b === "own") keys.push(p.args); else if (a === "own" && b === "old") keys.push([p.args[1], p.args[0]]); else rest.push(p); }
    if (!keys.length) fail("join_equal", { one: from[0].as, two: from[i + 1].as }, j.on.at);
    return { left: j.left, slot: i + 1, keys, rest };
  });
  const where = q.where && truth(bind(q.where, plain), "WHERE"), numbered = (e) => (typeof e.value === "number" && Number.isInteger(e.value) ? (select[e.value - 1]?.e ?? fail("no_place", { n: e.value }, e.at)) : null);
  const group = q.group.map((e) => { const g = numbered(e) ?? bind(e, plain); if (some(g, isAggregate)) fail("aggregate_here", { name: "GROUP BY" }, e.at); return g; }), having = q.having && truth(bind(q.having), "HAVING");
  const sort = q.order.map(({ e, down }) => { const own = e.column !== undefined && !e.table && select.find((s) => s.alias === e.column); return { e: numbered(e) ?? (own ? own.e : bind(e)), down, at: e.at }; });
  if (q.distinct) for (const s of sort) if (!select.some((x) => same(x.e, s.e))) fail("distinct_order", {}, s.at);
  const finals = [...select.map((s) => s.e), ...(having ? [having] : []), ...sort.map((s) => s.e)], grouped = group.length > 0 || finals.some((e) => some(e, isAggregate));

  // rows: `width` numbers each, one per table
  let rows = new Int32Array(from[0].n * width), n = 0;
  const push = () => { if (width > 1 && n >= LIMITS.rows) fail("too_many", { n: LIMITS.rows }); if ((n + 1) * width > rows.length) { const more = new Int32Array(Math.max(1024 * width, rows.length * 2)); more.set(rows); rows = more; } for (let i = 0; i < width; i += 1) rows[n * width + i] = at[i]; n += 1; };
  const load = (from_, i) => { for (let j = 0; j < width; j += 1) at[j] = from_[i * width + j]; };
  const keep = joins.length || !where ? null : compile(where, from, at);
  for (at[0] = 0; at[0] < from[0].n; at[0] += 1) if (!keep || keep() === true) push();
  for (const j of joins) {
    const own = j.keys.map(([, e]) => compile(e, from, at)), old = j.keys.map(([e]) => compile(e, from, at)), rest = j.rest.map((e) => compile(e, from, at)), index = new Map(), before = rows, count = n, t = from[j.slot];
    const key = (f) => { const v = f.map((x) => x()); return v.includes(null) ? null : keyOf(v); }; // NULL equals nothing
    for (at[j.slot] = 0; at[j.slot] < t.n; at[j.slot] += 1) { const k = key(own); if (k === null) continue; const has = index.get(k); if (has) has.push(at[j.slot]); else index.set(k, [at[j.slot]]); }
    rows = new Int32Array(Math.max(count, 16) * width); n = 0;
    for (let i = 0; i < count; i += 1) {
      load(before, i); const k = key(old); let met = false;
      for (const r of (k !== null && index.get(k)) || []) { at[j.slot] = r; if (rest.every((f) => f() === true)) { met = true; push(); } }
      if (j.left && !met) { at[j.slot] = -1; push(); }
    }
  }
  if (where && joins.length) { const f = compile(where, from, at), all = rows, count = n; n = 0; for (let i = 0; i < count; i += 1) { load(all, i); if (f() === true) { for (let j = 0; j < width; j += 1) rows[n * width + j] = at[j]; n += 1; } } }

  let out; // [the values shown, the values sorted by, the rows behind them]
  if (!grouped) {
    const shown = select.map((s) => compile(s.e, from, at)), by = sort.map((s) => compile(s.e, from, at)); out = new Array(n);
    for (let i = 0; i < n; i += 1) { load(rows, i); out[i] = [shown.map((f) => f()), by.map((f) => f()), [i]]; }
  } else {
    // every aggregate once, and the parts of the group's key, are the only things a row of the answer may be made of
    const calls = [], collect = (e) => { if (!isAggregate(e)) (e.args ?? []).forEach(collect); else if (!calls.some((c) => same(c.e, e))) calls.push({ e, value: null }); }; finals.forEach(collect);
    const keys = group.map((e) => ({ e, value: null })), given = [...keys, ...calls];
    const check = (e) => { if (given.some((g) => same(g.e, e))) return; if (e.column !== undefined) fail("not_grouped", { name: e.column }, e.at); (e.args ?? []).forEach(check); }; finals.forEach(check);
    const groups = new Map(), of = group.map((e) => compile(e, from, at));
    if (!group.length) groups.set("", { key: [], rows: [] });
    for (let i = 0; i < n; i += 1) { load(rows, i); const v = of.map((f) => f()), k = group.length ? keyOf(v) : "", g = groups.get(k); if (g) g.rows.push(i); else groups.set(k, { key: v, rows: [i] }); }
    const feeds = calls.map((c) => (c.e.star ? null : compile(c.e.args[0], from, at)));
    const kept = having && compile(having, from, at, given), shown = select.map((s) => compile(s.e, from, at, given)), by = sort.map((s) => compile(s.e, from, at, given)); out = [];
    for (const g of groups.values()) {
      g.key.forEach((v, i) => { keys[i].value = v; });
      const fed = calls.map(() => []);
      for (const i of g.rows) { load(rows, i); feeds.forEach((f, c) => { const v = f ? f() : true; if (v !== null) fed[c].push(v); }); }
      calls.forEach((c, i) => { let v = fed[i]; if (c.e.distinct) v = [...new Set(v)]; c.value = v.length || c.e.call === "count" ? AGGREGATES[c.e.call][2](v) : null; });
      if (!kept || kept() === true) out.push([shown.map((f) => f()), by.map((f) => f()), g.rows]);
    }
  }
  if (q.distinct) { const seen = new Map(); for (const o of out) { const k = keyOf(o[0]), had = seen.get(k); if (had) { for (const i of o[2]) had[2].push(i); } else seen.set(k, [o[0], o[1], [...o[2]]]); } out = [...seen.values()]; }
  if (sort.length) out.sort((a, b) => { for (let i = 0; i < sort.length; i += 1) { const c = order(a[1][i], b[1][i], sort[i].down); if (c) return c; } return 0; });
  const found = out.length; out = out.slice(q.offset, q.offset + q.limit);
  return {
    columns: select.map((s) => ({ name: s.name, type: s.e.type ?? T })), rows: out.map((o) => o[0]), found,
    /** The rows of the tables that made row i of the answer, and the columns the question read. */
    from: (i) => q.from.map((t, j) => [t.table, [...new Set(out[i][2].map((r) => rows[r * width + j]))].filter((r) => r >= 0), [...used[j]]]),
  };
}
