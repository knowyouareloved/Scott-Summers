// "Look up a company" in the browser: the search, the question box and the one table. The work is done in worker.js, which can be ended.
import { WORDS } from "./words.js";

const NO_REPORT = ["companies", "emissions"]; // as in tables.js, which is not loaded before somebody asks

const lang = document.documentElement.lang === "ja" ? "ja" : "en", w = WORDS[lang], $ = (id) => document.getElementById(id), LONGEST = 10_000;
const h = (tag, props = {}, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k === "click") el.addEventListener("click", v); else if (v !== null) el.setAttribute(k, v); el.append(...kids); return el; };
const q = $("q"), sql = $("sql"), table = $("table"), first = { title: document.title, name: $("name").textContent, table: [...table.children], after: [...$("after").children] };

// ---------- the worker ----------
let worker = null, last = 0; const waiting = new Map();
function start() {
  worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
  worker.addEventListener("message", ({ data }) => { const x = waiting.get(data.id); if (!x) return; if (data.loading !== undefined) { x.loading?.(data.loading); return; } waiting.delete(data.id); if (data.error) x.no(data.error); else x.yes(data.value); });
  worker.addEventListener("error", () => end("lost"));
}
/** Ends whatever is being done. The next request starts a fresh worker. */
function end(code) { worker?.terminate(); worker = null; if (make) nothing(); const all = [...waiting.values()]; waiting.clear(); for (const x of all) x.no({ code, args: {}, at: null }); }
const ask = (what, data = {}, loading = null) => new Promise((yes, no) => { if (!worker) start(); last += 1; waiting.set(last, { yes, no, loading }); worker.postMessage({ ...data, what, id: last }); });

// ---------- the one table ----------
/** The page as it came: what is here. Also where an answer goes whose worker was ended, for its sources went with it. */
function nothing() { make = null; document.title = first.title; $("name").textContent = first.name; $("name").lang = lang; $("ids").textContent = $("says").textContent = ""; table.replaceChildren(...first.table); $("after").replaceChildren(...first.after); $("csv").hidden = $("more").hidden = true; }
let turn = 0, shown = 0, total = 0; // turn: what was asked last wins, however late an earlier answer comes
function show({ name, ids = [], says = "", caption, head, body, after = [], csv = false, more = false }) {
  $("name").textContent = name; $("name").lang = tongue(name); $("ids").replaceChildren(...ids.flatMap((x, i) => [i ? " · " : "", h("span", { lang: tongue(x) }, x)])); $("says").textContent = says; $("after").replaceChildren(...after);
  table.replaceChildren(h("caption", { id: "caption" }, h("span", {}, caption)), h("thead", {}, h("tr", {}, ...head)), h("tbody", {}, ...body)); $("scrolls").scrollLeft = 0; $("csv").hidden = !csv; $("more").hidden = !more;
}
/** Names are in Japanese on the English page too, and are read out as such. */
const tongue = (s) => (/[\u3040-\u30ff\u4e00-\u9fff]/.test(s) ? "ja" : lang);
/** Something underlined that opens a line below its row, and closes it again. fill() gives what the line says, now or later. */
function source(text, label, fill, cls = "src", edinet = true) {
  const b = h("button", { type: "button", class: cls, "aria-expanded": "false", "aria-label": label }, text);
  b.addEventListener("click", async () => {
    const row = b.closest("tr"), open = b.getAttribute("aria-expanded") === "true";
    if (row.nextElementSibling?.className === "from") { row.nextElementSibling.remove(); row.querySelector('[aria-expanded="true"]')?.setAttribute("aria-expanded", "false"); }
    if (open) return;
    b.setAttribute("aria-expanded", "true"); const cell = h("td", { colspan: row.children.length }), line = h("div", { role: "status" }); cell.append(line); row.after(h("tr", { class: "from" }, cell));
    try { line.append(...(await fill()), ...(edinet ? [h("p", {}, h("a", { href: "https://disclosure2.edinet-fsa.go.jp/", rel: "noopener" }, w.edinet))] : [])); } catch { line.append(h("p", {}, w.errors.lost())); }
  });
  return b;
}
const p = (text) => h("p", {}, text), col = (text, number = false) => h("th", { scope: "col", class: number ? "n" : null }, text), quiet = (text) => h("span", { class: "quiet" }, text);

const FIGURES = ["sales", "operating_income", "net_income", "total_assets", "equity_ratio", "employees"], REPORTS = ["annual", "half-year", "quarter", "amendment"];
function company(c) {
  make = null;
  const H = w.heads, [name, second] = lang === "ja" || !c.name_en ? [c.name, c.name_en] : [c.name_en, c.name], ids = [second, c.code, c.edinet, lang === "ja" ? c.industry_ja : c.industry].filter(Boolean), others = c.other_names ? [p(w.others(c.other_names))] : [];
  document.title = `${name} (${c.code ?? c.edinet})`;
  if (c.state === "sealed") return show({ name, ids, says: w.company(c), caption: w.captionCounts, head: REPORTS.map((k) => col(H[k], true)), body: [h("tr", {}, ...["annual", "half_year", "quarter", "amendment"].map((k) => h("td", { class: "n" }, w.count(c[k]))))], after: [p(w.sealed), ...others] });
  const figures = c.state === "held", since = new Date(Date.parse(c.until) - 92 * 86_400_000).toISOString().slice(0, 10), title = (y) => (y.end ? w.year(y.end) : w.noYear);
  const report = (r, y) => h("li", {}, source(w.day(r.filed), `${w.kinds[r.kind]}, ${w.day(r.filed)}`, () => [p(w.report(r))], r.held ? "src here" : "src"));
  const figure = (k, y) => {
    const f = y.figures, v = f?.[k]; if (v === null || v === undefined) return quiet(y.end > since && !y.reports.some((r) => r.kind === "annual") ? w.notYet : w.missing); // an annual report has three months
    const text = w.figure(k, v), was = f[`${k}_first`]; // a figure that a later report states otherwise says what the first one said
    return source(text, `${H[k]}, ${title(y)}: ${text}`, () => { const doc = y.reports.concat(...c.years.map((x) => x.reports)).find((r) => r.doc === f[`doc ${k}`]); return [p(w.stated(H[k], w.exact(k, v), f[`element ${k}`])), p(doc ? w.report(doc) : w.only(f[`doc ${k}`])), ...(was !== null && was !== undefined && was !== v ? [p(w.before(w.exact(k, was), f[`doc ${k}_first`]))] : [])]; });
  };
  const gas = figures && c.emissions > 0, emitted = ({ emissions: g, end }) => (g ? source(w.tonnes(g.tonnes), `${H.emissions}, ${w.fiscal(g.year)}: ${w.tonnes(g.tonnes)}`, () => [p(w.emitted(g))], "src", false) : quiet(end && Number(end.slice(0, 4)) - (Number(end.slice(5, 7)) < 4) > c.emissions_to ? w.later : w.none));
  show({ name, ids, says: w.company(c), caption: w.caption(figures), head: [col(H.end), ...(figures ? FIGURES.map((k) => col(H[k], true)) : []), ...(gas ? [col(H.emissions, true)] : []), ...REPORTS.map((k) => col(H[k]))], after: [p(w.key), ...(gas ? [p(w.ministry)] : []), ...others],
    body: c.years.map((y) => h("tr", {}, h("th", { scope: "row" }, title(y)), ...(figures ? FIGURES.map((k) => h("td", { class: "n" }, figure(k, y))) : []), ...(gas ? [h("td", { class: "n" }, emitted(y))] : []), ...REPORTS.map((k) => { const list = y.reports.filter((r) => r.kind === k); return h("td", {}, list.length ? h("ul", {}, ...list.map((r) => report(r, y))) : quiet(w.none)); }))) });
}

/** The reports behind a row: each by itself where there are few companies, else the numbers after the name of the company. */
const behind = ({ n, few, companies }) => [...companies.flatMap((c) => (few ? c.docs.map(listed) : [h("p", {}, name(c), ` ${c.docs.map((d) => d.doc).join(", ")}`)])), ...((left) => (left > 0 ? [p(w.moreReports(left))] : []))(n - companies.reduce((s, c) => s + c.docs.length, 0))];
const listed = (d) => p([d.kind ? w.report(d) : w.only(d.doc), d.columns.map((c) => w.heads[c] ?? c).join(", ")].filter(Boolean).join(" "));
const rowOf = (columns, sourced) => ({ values, reports }, i) => h("tr", {}, ...values.map((v, k) => h("td", columns[k].type === "number" ? { class: "n" } : { lang: typeof v === "string" ? tongue(v) : null }, v === null ? quiet(w.empty) : w.value(v))),
  ...(sourced ? [h("td", {}, reports ? source(w.reports(reports), `${w.reports(reports)}: ${values.find((v) => typeof v === "string") ?? ""}`, async () => behind(await ask("sources", { i }))) : quiet(w.nothing))] : []));
let make = null; // how a row of the answer that is shown is written; null while something else is shown
function answered(a) {
  const sourced = a.tables.some((t) => !NO_REPORT.includes(t)); make = rowOf(a.columns, sourced); total = a.n; shown = a.rows.length; document.title = w.answer;
  const asked = [...document.querySelectorAll("[data-sql]")].find((b) => b.dataset.sql === sql.value);
  show({ name: w.answer, ids: asked ? [asked.textContent] : [], says: w.rows(total, shown), caption: w.from(a.tables, a.tables.some((t) => ["years", "periods"].includes(t))), head: [...a.columns.map((c) => col(c.name, c.type === "number")), ...(sourced ? [col(w.reportsHead)] : [])], body: a.rows.map(make), after: [...(a.tables.includes("companies") ? [p(w.census)] : []), ...(a.tables.includes("emissions") ? [p(w.ministry)] : [])], csv: total > 0, more: total > shown });
}

// ---------- what the visitor does ----------
const land = (focus) => { if (focus) { $("name").focus({ preventScroll: true }); $("out").scrollIntoView({ block: "start" }); } };
function wrong(e, focus) {
  const say = (w.errors[e.code] ?? w.errors.lost)(e.args); $("wrong").textContent = e.at === null || e.at === undefined ? say : w.line(sql.value.slice(0, e.at).split("\n").length, say);
  if (focus && e.at !== null && e.at !== undefined) { sql.focus(); const to = sql.value.slice(e.at).match(/^(\w+|.)?/)[0].length; sql.setSelectionRange(e.at, e.at + to); }
}
let before = null; // while a question is at work: what stood there, and what was said of it
const back = () => { $("says").textContent = table.firstElementChild === before.stood ? before.said : ""; $("stop").hidden = true; before = null; };
/** What is asked next ends a question still at work: the worker would answer nothing before it, and its answer would take the place of the one shown. */
const next = () => { if (before) { end("stopped"); back(); } if (!q.value) $("found").textContent = ""; return turn += 1; };
async function question(text, focus) {
  const mine = next(); before = { stood: table.firstElementChild, said: $("says").textContent }; sql.value = text; $("wrong").textContent = ""; let clock = 0;
  const tick = (on) => { clearTimeout(clock); if (on) clock = setTimeout(() => end("slow"), LONGEST); };
  $("stop").hidden = false; $("says").textContent = w.working; tick(true);
  try { const a = await ask("ask", { text }, (loading) => { tick(!loading); if (mine === turn) $("says").textContent = loading ? w.loading : w.working; }); if (mine === turn) { back(); answered(a); land(focus); } } catch (e) { if (mine === turn) { back(); wrong(e, focus); } } finally { clearTimeout(clock); }
}
async function choose(id, focus) {
  const mine = next();
  try { const c = await ask("company", { code: id }); if (mine !== turn) return; if (c) { company(c); land(focus); } else $("found").textContent = w.notFound(id); } catch { if (mine === turn) $("found").textContent = w.errors.lost(); }
}
const name = (c) => { const s = lang === "ja" ? c.name : c.name_en ?? c.name; return h("b", { lang: tongue(s) }, s); };
let typed = 0;
async function hits() {
  const mine = typed += 1, text = q.value; if (!text.trim()) { $("hits").replaceChildren(); $("found").textContent = ""; return; }
  try {
    const { hits: list, found } = await ask("find", { text }); if (mine !== typed) return; $("found").textContent = w.found(found, list.length);
    $("hits").replaceChildren(...list.map((c) => h("li", {}, h("button", { type: "button", click: () => { typed += 1; q.value = ""; $("hits").replaceChildren(); $("found").textContent = ""; go(c.edinet); } }, name(c), " ", h("span", {}, c.code ?? c.edinet), " ", h("small", {}, w.state[c.state])))));
  } catch (e) { if (mine === typed) { if (["stopped", "slow"].includes(e.code)) hits(); else $("found").textContent = w.errors.lost(); } } // ended with a question: once more
}
/** The address holds what is shown: #E02144 or #7203 is a company, #sql=… a question. */
function follow(focus) {
  let hash = ""; try { hash = decodeURIComponent(location.hash.slice(1)); } catch { /* a damaged address is as good as none */ }
  if (hash.startsWith("sql=")) question(hash.slice(4), focus); else if (/^(E\d{5}|[0-9A-Z]{4})$/i.test(hash)) choose(hash, focus); else if (!hash) { next(); nothing(); }
}
let moved = false;
function go(to) { moved = true; const hash = `#${encodeURIComponent(to)}`; if (location.hash === hash) { moved = false; follow(true); } else location.hash = hash; }

$("look").hidden = $("ask").hidden = false;
q.addEventListener("focus", () => ask("ready").catch(() => {}), { once: true }); // the list of names is loaded when somebody is about to type
q.addEventListener("input", hits);
$("look").addEventListener("submit", (e) => { e.preventDefault(); $("hits").querySelector("button")?.click(); });
$("look").addEventListener("keydown", (e) => { const all = [q, ...$("hits").querySelectorAll("button")], k = all.indexOf(document.activeElement), to = { ArrowDown: k + 1, ArrowUp: k - 1 }[e.key]; if (e.key === "Escape") { q.value = ""; hits(); q.focus(); } else if (k >= 0 && all[to]) { e.preventDefault(); all[to].focus(); } });
$("ask").addEventListener("submit", (e) => { e.preventDefault(); if (sql.value.trim()) go(`sql=${sql.value}`); else wrong({ code: "empty", args: {}, at: 0 }, true); });
sql.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("run").click(); } });
for (const b of document.querySelectorAll("[data-sql]")) b.addEventListener("click", () => go(`sql=${b.dataset.sql}`));
for (const a of document.querySelectorAll('.who a[href^="#"]')) a.addEventListener("click", (e) => { e.preventDefault(); go(decodeURIComponent(a.hash.slice(1))); });
$("stop").addEventListener("click", () => end("stopped"));
$("more").addEventListener("click", async () => { const mine = turn, from = shown; try { const rows = await ask("more", { from }); if (mine !== turn || from !== shown) return; const made = rows.map((r, k) => make(r, from + k)); table.tBodies[0].append(...made); shown += rows.length; $("says").textContent = w.rows(total, shown); $("more").hidden = shown >= total; } catch (e) { if (mine === turn) wrong(e); } });
$("csv").addEventListener("click", async () => { const mine = turn; try { const url = URL.createObjectURL(new Blob([await ask("csv")], { type: "text/csv" })); h("a", { href: url, download: w.file }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000); } catch (e) { if (mine === turn) wrong(e); } });
addEventListener("hashchange", () => { follow(moved); moved = false; });
$("out").dataset.ready = "";
if (location.hash.length > 1) follow(false);
