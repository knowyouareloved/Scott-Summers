// The files of data/ as tables for sql.js, the search over names, one company with its years, and the reports behind an answer. No DOM.
import { parse, run } from "./sql.js";

/** What each table offers a question, in this order. type, and unit for the reader; "own" columns are in the files, the others are put in from companies. */
const TYPE = { edinet: "text", code: "text", name: "text", name_en: "text", other_names: "text", industry: "text", industry_ja: "text", state: "text", first_filed: "text", last_filed: "text", doc: "text", kind: "text", filed: "text", period_end: "text", year_end: "text", period: "text", standard: "text", held: "number", group_figures: "boolean", file: "text" };
const COMPANY = ["code", "name", "name_en", "industry", "industry_ja"];
export const COLUMNS = {
  companies: ["edinet", "code", "name", "name_en", "other_names", "industry", "industry_ja", "state", "annual", "half_year", "quarter", "amendment", "held", "first_filed", "last_filed"],
  reports: ["edinet", ...COMPANY, "kind", "filed", "period_end", "year_end", "held", "doc"],
  years: ["edinet", ...COMPANY, "year", "year_end", "months", "standard", "group_figures", "sales", "operating_income", "ordinary_income", "pretax_income", "net_income", "total_assets", "net_assets", "equity", "operating_cash_flow", "operating_margin", "equity_ratio", "roe", "eps", "bps", "employees", "sales_first", "operating_income_first"],
  periods: ["edinet", ...COMPANY, "year", "year_end", "period", "months", "standard", "group_figures", "sales", "operating_income", "ordinary_income", "pretax_income", "net_income", "operating_margin", "sales_first", "operating_income_first"],
  emissions: ["edinet", ...COMPANY, "year", "tonnes", "file", "row"],
};
const typeOf = (table, column) => (table === "reports" && column === "held" ? "boolean" : TYPE[column] ?? "number");
/** The tables whose rows come from no report at EDINET. */
export const NO_REPORT = ["companies", "emissions"];
/** A file of data/ with every column as a list. How they are packed: home/tools/warehouse_page.py. */
export function unpack(raw) {
  const out = {}, but = (list, [rows, values]) => { rows.forEach((i, k) => { list[i] = values[k]; }); return list; };
  const list = (v) => (Array.isArray(v) ? v : v.at ? v.at.map((i) => (i === null ? null : v.of[i])) : null), column = (c) => list(raw[c]);
  for (const [c, v] of Object.entries(raw)) {
    if (v.by) { const below = column(v.by); out[c] = but(column(v.of).map((x, i) => (x === null || !below[i] ? null : x / below[i])), v.but); }
    else if (!v.where) out[c] = list(v);
  }
  for (const [c, v] of Object.entries(raw)) if (v.where) out[c] = but(out[v.where].map((x, i) => (x === null ? null : raw[v.of][i])), v.but);
  delete out.doc; delete out["doc own"]; return raw.doc && !raw["doc own"] ? { ...out, doc: list(raw.doc) } : out;
}
const number = (edinet) => Number(edinet.slice(1));

/** read(file) gives a parsed file of data/. Nothing is read before it is needed, and nothing twice. */
export async function open(read) {
  const index = await read("index.json"), parts = new Map(), tables = {};
  const part = (name, i) => { const { file, sha256 } = index.tables[name].parts[i]; if (!parts.has(file)) parts.set(file, read(`${file}?${sha256.slice(0, 12)}`).then(unpack).catch((e) => { parts.delete(file); throw e; })); return parts.get(file); };
  const companies = await part("companies", 0), place = new Map(companies.edinet.map((e, i) => [e, i]));
  const who = (i) => Object.fromEntries(Object.keys(companies).map((c) => [c, companies[c][i]]));

  async function table(name) {
    if (tables[name]) return tables[name];
    const all = await Promise.all(index.tables[name].parts.map((_, i) => part(name, i))), raw = all.length === 1 ? all[0] : Object.fromEntries(Object.keys(all[0]).map((c) => [c, all.flatMap((p) => p[c])]));
    const at = raw.edinet.map((e) => place.get(e)), data = (c) => raw[c] ?? at.map((i) => companies[c][i]);
    tables[name] = { n: raw.edinet.length, raw, columns: Object.fromEntries(COLUMNS[name].map((c) => [c, { type: typeOf(name, c), data: data(c) }])) };
    return tables[name];
  }
  /** loading(true) before files are fetched for a question, loading(false) after: the page's clock stands still meanwhile. */
  async function ask(text, loading = () => {}) {
    const q = parse(text), known = Object.fromEntries(Object.keys(index.tables).map((n) => [n, { n: 0, columns: Object.fromEntries(COLUMNS[n].map((c) => [c, { type: typeOf(n, c), data: [] }])) }]));
    run(q, known); // a mistake in the question is told before anything is loaded for it
    loading(true); for (const n of q.tables) known[n] = await table(n); loading(false);
    const answer = run(q, known); return { ...answer, tables: q.tables };
  }
  /** The reports behind row i of an answer: [{ doc, edinet, columns }], in the order of their numbers. Rows of companies come from the census's lists and have none. */
  function sources(answer, i) {
    const docs = new Map(), add = (doc, edinet, column) => { if (!doc) return; const d = docs.get(doc) ?? { doc, edinet, columns: new Set() }; if (column) d.columns.add(column); docs.set(doc, d); };
    for (const [name, rows, used] of answer.from(i)) {
      if (NO_REPORT.includes(name)) continue;
      const { raw } = tables[name]; if (name === "reports") { for (const r of rows) add(raw.doc[r], raw.edinet[r]); continue; }
      const figures = used.filter((c) => raw[`doc ${c}`]), every = Object.keys(raw).filter((c) => c.startsWith("doc ")).map((c) => c.slice(4));
      for (const r of rows) for (const c of figures.length ? figures : [every.find((x) => raw[`doc ${x}`][r])]) if (c) add(raw[`doc ${c}`][r], raw.edinet[r], figures.length ? c : null);
    }
    return [...docs.values()].map((d) => ({ ...d, columns: [...d.columns] })).sort((a, b) => (a.doc < b.doc ? -1 : 1));
  }
  const about = async (name, edinet) => { const { parts: list } = index.tables[name], raw = await part(name, number(edinet) % list.length), rows = []; raw.edinet.forEach((e, i) => { if (e === edinet) rows.push(i); }); return rows.map((i) => Object.fromEntries(Object.keys(raw).map((c) => [c, raw[c][i]]))); };
  /** One company: what the census counts and, unless it is sealed, its fiscal years with the reports and figures of each, newest first. */
  async function company(edinet) {
    const c = who(place.get(edinet)); if (c.state === "sealed") return { ...c, years: [] };
    const [reports, figures, gases] = await Promise.all([about("reports", edinet), c.state === "held" ? about("years", edinet) : [], c.state === "held" ? about("emissions", edinet) : []]), years = new Map();
    const year = (end) => { if (!years.has(end)) years.set(end, { end, reports: [], figures: null }); return years.get(end); };
    for (const r of reports) year(r.year_end).reports.push(r); for (const f of figures) year(f.year_end).figures = f;
    for (const g of gases) { const last = figures.filter((f) => f.year === g.year).sort((a, b) => (a.year_end < b.year_end ? 1 : -1))[0]; if (last) year(last.year_end).emissions = g; } // one a fiscal year, also where two years end in it
    return { ...c, until: index.census.last_day, emissions: gases.length, emissions_to: index.emissions_to, years: [...years.values()].sort((a, b) => (a.end === b.end ? 0 : a.end === null ? 1 : b.end === null ? -1 : a.end < b.end ? 1 : -1)) };
  }
  const report = async (d) => (await about("reports", d.edinet)).find((r) => r.doc === d.doc);
  const search = finder(companies);
  return { index, ask, sources, company, report, who: (edinet) => who(place.get(edinet)), find: (text, most) => { const { found, first } = search(text, most); return { found, hits: first.map(who) }; }, /** A code of either kind. A stock number can be given again: then it is the company that filed last. */
    named: (id) => companies.edinet.map((edinet, i) => ({ edinet, i })).filter(({ edinet, i }) => id.toUpperCase() === edinet || id.toUpperCase() === companies.code[i]).sort((a, b) => (companies.last_filed[a.i] < companies.last_filed[b.i] ? 1 : -1))[0]?.edinet ?? null };
}

/** Capitals, full width, hiragana or katakana, spaces inside a name and the word for "company limited", also as ㈱, make no difference to the search. */
export const flat = (s) => s.normalize("NFKC").toLowerCase().replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96)).replace(/[‘’]/g, "'");
const tight = (s) => flat(s).replace(/株式会社|\(株\)|\s/g, "");
function finder(c) {
  let all = null;
  return (text, most = 8) => {
    const words = flat(text).replace(/株式会社|\(株\)/g, " ").split(/\s+/).filter(Boolean); if (!words.length) return { found: 0, first: [] };
    all ??= c.edinet.map((e, i) => ({ i, ids: [c.code[i], e].filter(Boolean).map((x) => x.toLowerCase()), names: [tight(c.name[i]), flat(c.name_en[i] ?? ""), ...(c.other_names[i] ?? "").split(" / ").map(tight)] }));
    const hits = all.filter((x) => words.every((w) => x.ids.some((id) => id.startsWith(w)) || x.names.some((n) => n.includes(w)))), joined = words.join("");
    const rank = (x) => (x.ids.includes(joined) ? 0 : x.names[0] === joined ? 1 : x.names[0].startsWith(words[0]) || x.names[1].startsWith(words[0]) ? 2 : 3);
    const out = hits.map((x) => [rank(x), c.state[x.i] === "held" ? 0 : 1, (x.names.find((n) => n.includes(words[0])) ?? "").length, x.i]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map((x) => x[3]);
    return { found: out.length, first: out.slice(0, most) };
  };
}

/** One answer as CSV: UTF-8 with a mark, so that a spreadsheet reads the Japanese. A text a spreadsheet would run as a formula gets an apostrophe. */
export function csv(columns, rows, sources) {
  const cell = (v) => { if (v === null) return ""; if (typeof v !== "string") return String(v); const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  const line = (v) => `${v.map(cell).join(",")}\r\n`, out = [`\ufeff${line([...columns.map((c) => c.name), ...(sources ? ["reports", "report_numbers"] : [])])}`];
  rows.forEach((r, i) => { const docs = sources?.(i); out.push(line([...r, ...(docs ? [docs.length, docs.slice(0, 200).map((d) => d.doc).join(" ") + (docs.length > 200 ? ` and ${docs.length - 200} more` : "")] : [])])); });
  return out.join("");
}
