// The stations a figure passes, as a tree of [tag, attributes, ...children]. page.js makes elements of it, page.mjs
// writes the first walk into the HTML, so a reader without JavaScript sees the same records. Every value shown is read
// from the company's file (records.js); the sentences around it are in words.js.
import { figure, origin, speaking, asOf, checks, findings, panelRow, uses, locked, address } from "./records.js";
import { WORDS, money, millions } from "./words.js";

const RECORD = "tokyo-comps/arena/record/2026/forecasts.csv";
/** The kept extract of a report in the repository. */
export const keptFile = (doc) => `tokyo-comps/data/${doc.annual ? "history" : "inyear"}/filings/${doc.id}.tsv.gz`;
export { RECORD };
const whole = (v) => v.toLocaleString("en-US");
const dl = (rows, cls = "facts") => ["dl", { class: cls }, ...rows.filter(Boolean).map(([k, ...v]) => ["div", null, ["dt", null, k], ["dd", null, ...v]])];
const raw = (text) => ["code", null, text];
/** A long name may break after its prefix and before a capital, nowhere else. */
const name = (text) => ["code", null, ...text.split(/(?<=[:_])|(?<=[a-z0-9])(?=[A-Z])/).flatMap((part, i) => (i ? [["wbr"], part] : [part]))];

export function subject(co, s, lang) { const w = WORDS[lang], f = figure(co, s); return { who: co.name[lang], what: f ? `${w.metric[s.metric]}${lang === "ja" ? "、" : ", "}${w.span(f.start, f.end)}` : `${w.metric[s.metric]}${lang === "ja" ? "、" : ", "}${w.periods[s.period]}${lang === "ja" ? "、" : ", "}${w.year(s.fye)}` }; }

/** A list inside a node (the parts of a sentence) is spread. A node starts with a tag's name and then an object or null. */
export const flat = (node) => (Array.isArray(node) && typeof node[0] === "string" && (node.length === 1 || node[1] === null || (typeof node[1] === "object" && !Array.isArray(node[1])))
  ? [[node[0], node[1] ?? null, ...node.slice(2).flatMap(flat)]] : Array.isArray(node) ? node.flatMap(flat) : [node]);

/** What a chosen walk is about, and where its fault was mended. */
export const tale = (story, { lang, code }) => { const w = WORDS[lang]; return ["div", { class: "tale" }, ["h2", null, w.walks[story.id].name], ["p", null, w.walks[story.id].tale],
  ["p", { class: "by" }, `${w.fixedIn} `, ["a", { href: `${code}/commit/${story.commit}` }, ["code", null, story.commit]], lang === "ja" ? "。" : ". ", `${w.testedBy} `, ["a", { href: `${code}/blob/main/${story.test[0]}` }, ...story.test[1].split(/(?<=_)/).flatMap((x, i) => (i ? [["wbr"], x] : [x]))]]]; };

/** What stands in the yellow at each station: the number as it is there, and a few words. */
/** The number at every station, one under the other: the whole way in one look. */
export const forms = (way, w) => way.map((x) => ["li", null, ["a", { href: `#s-${x.id}` }, ["span", null, w.names[x.id] ?? ""], " ", ["b", null, x.held.big]]]);
/** How wide a figure stands, in three steps, so that it fits the yellow in any typeface. */
export const long = (big) => { const n = [...big].reduce((k, c) => k + (c > "\u3000" ? 1.8 : 1), 0); return n > 13 ? 2 : n > 9 ? 1 : 0; };
const held = (big, small) => ({ big, small });

/** co: records.js openCompany; s: { code, fye, period, metric }; story: an entry of walks.json or null; code: where the repository is. */
export function stations(co, s, { lang, code, story = null, day = null }) {
  const w = WORDS[lang], f = figure(co, s), note = (at) => (story && w.walks[story.id][at] ? ["p", { class: "tale" }, w.walks[story.id][at]] : null);
  const src = (path, fn) => ["p", { class: "by" }, `${w.doneBy} `, ["a", { href: `${code}/blob/main/${path}` }, path], fn ? [lang === "ja" ? "、" : ", ", ["code", null, fn]] : null];
  if (!f) {
    const state = co.states[s.fye]?.[s.period], other = figure(co, { ...s, metric: "R" });
    return [{ id: "none", held: held("—", w.empty.small), body: [["h2", null, w.empty.h], ["p", null, s.metric === "O" && other ? w.empty.profit : w.empty.why[state] ?? w.empty.other], src("tokyo-comps/pipeline/inyear.py", "coverage")] }];
  }
  const all = speaking(f), first = origin(f), doc = first.doc, now = all.at(-1), out = [], last = day ?? co.lastDay;
  const add = (id, big, small, ...body) => out.push({ id, held: held(big, small), body: [["h2", null, w[id].h], ...body.filter(Boolean)] }), and = lang === "ja" ? "、" : ", ";

  // 1 the report
  const form = (d) => w.form[d.type], missing = co.states[s.fye]?.[s.period];
  add("filing", doc.id, w.filing.small,
    ["p", null, first.back ? `${w.filing.later(form(doc))}${lang === "ja" ? "" : " "}${missing === "held" ? w.filing.unnamed : missing === "outside_window" || (!missing && f.end < "2016-12-25") ? w.filing.before : w.empty.why[missing ?? "before_listing"]}` : w.filing.first(all.length, form(doc))],
    dl([[w.filing.rows.id, raw(doc.id)], [w.filing.rows.form, `${doc.type}${and}${form(doc)}`], [w.filing.rows.title, ["span", { lang: "ja" }, doc.title]], [w.filing.rows.filed, w.day(doc.filed)],
      [w.filing.rows.by, doc.byFiler ? w.filing.byFiler : w.filing.byCode(co.code)], [w.filing.rows.kept, w.filing.kept(doc.kept)], [w.filing.rows.sum, raw(`${doc.sha}…`)]]),
    ["p", { class: "try", "data-check": "kept", "data-file": keptFile(doc), "data-sum": doc.sha }],
    ["p", null, doc.byFiler ? w.filing.hardFiler : w.filing.hard], src("tokyo-comps/pipeline/archive.py", "discover"));

  // 2 its lines
  const taken = new Set(first.lines), twins = new Set(f.rows.filter((r) => r.doc === doc && r !== first && r.back === first.back).flatMap((r) => r.lines));
  const like = s.metric === "R" ? /Revenue|Sales/ : /Operating(Profit|Income)/, base = first.context.replace("_NonConsolidatedMember", "");
  const lines = co.lines.filter((l) => l.doc === doc && (taken.has(l) || twins.has(l) || (l.context.replace("_NonConsolidatedMember", "") === base && like.test(l.element)))).sort((a, b) => a.parent - b.parent || a.i - b.i); // the group first, then the parent company, each in the report's own order
  const summed = first.lines.length > 1, role = (l) => (taken.has(l) ? (summed ? w.lines.part : w.lines.speaks) : twins.has(l) ? w.lines.twin : l.parent && f.group ? w.lines.parent : w.lines.no);
  add("lines", first.lines[0].raw, w.lines.small,
    ["p", null, w.lines.many[s.metric](lines.filter((l) => like.test(l.element)).length)],
    ["ul", { class: "lines" }, ...lines.map((l) => ["li", { class: taken.has(l) ? "taken" : twins.has(l) ? "twin" : null }, ["p", { class: "el" }, name(l.element)], ["p", { class: "raw" }, ["code", null, `${l.raw}`], " ", ["span", { lang: "ja" }, "円"]], ["p", { class: "ctx" }, name(l.context), l.label ? [" ", ["span", { lang: "ja" }, l.label]] : null], ["p", { class: "role" }, role(l)]])],
    note("lines"), ["p", null, summed ? w.lines.summed : w.lines.why[s.metric]], src("tokyo-comps/pipeline/panel.py", "_statement_rows, _summary_rows, _reconcile_revenue"));

  // 3 unit and dates
  const t = doc.stated, r = w.dates.rows, mates = co.docs.filter((d) => d.stated.start === t.start && d.fye === doc.fye), ends = new Set(mates.map((d) => d.stated.end));
  const read = first.back ? [w.dates.back(first.back)] : [w.dates.read(f.months, w.periods[s.period], w.year(s.fye))];
  add("dates", whole(first.value), `${w.yen}${and}${w.span(f.start, f.end)}`,
    ["p", null, ...split(w.dates.say("\u0000"), name(first.context))],
    dl([[r.raw, raw(first.lines.map((l) => l.raw).join(" − ")), " ", ["span", { lang: "ja" }, "円"]], [r.start, raw(t.start ?? w.dates.none)], [r.end, raw(t.end ?? w.dates.none)], [r.last, raw(t.last)], [r.label, raw(t.label ?? w.dates.none)], [r.standard, raw(t.standard ?? first.standard)], [r.read, ["b", null, ...read]]]),
    ends.size > 1 ? ["div", { class: "ends-differ" }, ["h3", null, w.dates.ends], ["ul", null, ...mates.map((d) => ["li", null, raw(d.stated.end), ` ${form(d)}${and}${w.day(d.filed)}`])], ["p", null, w.dates.kept(doc.fye)]] : null,
    !first.back && t.start && t.start !== f.start ? ["p", null, w.dates.wholeMonths(f.start, t.start)] : null,
    note("dates"), ["p", null, doc.type[1] === "6" || doc.type === "170" ? w.dates.half : w.dates.unit], src("tokyo-comps/pipeline/inyear.py", doc.annual ? "fy_rows" : "period_of, align_moved_year_ends"));

  // 4 who said it
  const known = asOf(f, last);
  add("said", known ? money(known.value, lang) : "?", w.said.small(last),
    ["p", null, w.said.say(all.length)],
    ["div", { class: "day", "data-day": `${all[0] ? [...all].map((x) => x.doc.filed).sort()[0] : ""}` }],
    ["table", { class: "said" }, ["thead", null, ["tr", null, ...[...w.said.heads, w.said.heads2].map((x, i) => ["th", { scope: "col", class: i === 2 ? "n" : null }, x])]],
      ["tbody", null, ...[...all].sort((a, b) => (a.doc.filed + a.doc.id < b.doc.filed + b.doc.id ? -1 : 1)).map((x, i, sorted) => { const before = sorted[i - 1], d = before ? x.value - before.value : 0;
        return ["tr", { "data-filed": x.doc.filed, "data-doc": x.doc.id, class: x === known ? "now" : x.doc.filed > last ? "waits" : null }, ["td", null, w.day(x.doc.filed)], ["td", null, raw(x.doc.id), ` ${form(x.doc)}${and}${x.back ? w.said.back(x.back) : w.said.own}`], ["td", { class: "n" }, millions(x.value), d ? ["small", null, w.said.differs(d)] : null], ["td", { class: "then" }, x === known ? w.said.now : x.doc.filed > last ? w.said.waits : w.said.over]]; })]],
    ["p", { class: "known", role: "status" }, known ? w.said.known(last, known.value) : w.said.unknown(last)],
    note("said"), ["p", null, w.said.rule], src("tokyo-comps/pipeline/inyear.py", "as_of"));

  // 5 the checks
  const done = checks(co, f), found = findings(co, f), judged = done.filter((c) => c.what !== "again"), bad = judged.filter((c) => !c.ok).length, flags = [...new Set(f.rows.flatMap((x) => x.flags))], c = w.checks;
  add("checks", money(now.value, lang), done.length ? c.small(done.length, bad) : c.none,
    ["ul", { class: "checks" }, ...done.map((x) => ["li", { class: x.what === "again" ? "news" : x.ok ? "ok" : "bad" }, ["b", null, x.what === "again" && !x.ok ? c.counted : x.ok ? c.holds : c.objects], " ", ["span", null, x.what === "order" ? c.order(x.a, x.b, w.periods) : c[x.what](x)]])],
    ...found.flatMap((x) => [["p", null, x.rule ? c.explained(c.rule[x.rule]) : c.read], x.read ? ["blockquote", { lang: "en" }, x.read] : null]),
    s.metric === "O" ? ["p", null, c.profit] : null,
    flags.length ? ["div", null, ["h3", null, c.flags], dl(flags.map((x) => [name(x), c.flag[x]]), "facts flags")] : ["p", null, c.noFlags],
    src("tokyo-comps/pipeline/inyear.py", "consistency"));

  // 6 the panel
  const row = panelRow(co, f);
  add("row", String(now.value), row ? (row.restated === "1" ? w.row.small(row.first_ytd) : w.row.smallSame) : w.row.smallSame,
    ["p", null, row ? w.row.say : w.row.none],
    row ? ["div", { class: "table" }, ["p", { class: "cap" }, `${w.row.in} `, ["a", { href: `${code}/blob/main/tokyo-comps/data/inyear/panel.csv` }, "tokyo-comps/data/inyear/panel.csv"]], ["dl", { class: "csv" }, ...Object.entries(row).map(([k, v]) => ["div", { class: ["ytd", "first_ytd"].includes(k) ? "main" : null }, ["dt", null, raw(k)], ["dd", null, v === "" ? raw("·") : k === "element" || k === "context" ? name(v) : raw(v)]])]] : null,
    src("tokyo-comps/pipeline/inyear.py", "build_panel"));

  // 7 the forecast
  const stands = uses(co, f), shown = stands.filter((u) => u.period === "H1" || f.period !== "FY").slice(0, 2), rest = stands.length - shown.length;
  const sumOf = (u) => { const mark = (as) => (u.as === as ? "ours" : null), line = (as, sign, v, text) => ["tr", { class: mark(as) }, ["td", { class: "n" }, `${sign}${sign === "−" && v < 0 ? "(" : ""}${millions(v)}${sign === "−" && v < 0 ? ")" : ""}`], ["td", null, text, u.as === as ? ["small", null, w.sum.ours] : null]];
    return ["table", { class: "sum" }, ["caption", null, w.sum.made(u.doc.filed, w.year(u.fye)), ` (${w.inMillions})`],
      ["tbody", null, line("now", "", u.now, w.sum.now(w.periods[u.period])), line("full", "+", u.full, w.sum.full), line("then", "−", u.then, w.sum.then(w.periods[u.period])), ["tr", { class: "total" }, ["td", { class: "n" }, millions(u.sum)], ["td", null, w.sum.total]]]]; };
  const told = (u) => ["p", null, u.low === null ? w.sum.noRange : w.sum.range(money(u.low, lang), money(u.high, lang)), lang === "ja" ? "" : " ", u.truth === null ? w.sum.open : w.sum.came(money(u.truth, lang), u.low === null ? null : u.truth >= u.low && u.truth <= u.high)];
  const lead = shown[0], irregular = f.rows.some((x) => x.flags.includes("irregular_period"));
  add("sum", lead ? `${lead.as === "then" ? "− " : "+ "}${money(lead.value, lang)}` : "—", lead ? w.sum.small[lead.as] : w.sum.none,
    ["p", null, stands.length ? w.sum.say(stands.length) : `${w.sum.none}${lang === "ja" ? "" : " "}${irregular ? w.sum.irregular : w.sum.noneWhy}`],
    ...shown.flatMap((u) => [sumOf(u), told(u)]), note("sum"),
    rest ? ["p", null, w.sum.more(rest)] : null, stands.length ? ["p", null, w.sum.rule] : null, src("tokyo-comps/nowcast/panel.py", "View.evidence"));

  // 8 the lock
  const L = locked(co, s.metric), part = L && stands.find((u) => u.fye === L.fye && u.period === "H1"), inLock = part && L.rows.length > 0;
  const near = L && Date.parse(L.fye) - Date.parse(s.fye) < 400 * 864e5, other = L && L.rows.length ? { code: co.code, fye: L.fye, period: "H1", metric: s.metric } : null;
  add("lock", inLock ? money(L.rows[0].mid, lang) : "—", inLock ? w.lock.small : w.lock.smallNo,
    ...(inLock ? [
      ["p", null, w.lock.say(L.day, w.year(L.fye))],
      ["table", { class: "locked" }, ["thead", null, ["tr", null, ...w.lock.heads.map((x, i) => ["th", { scope: "col", class: i ? "n" : null }, x])]], ["tbody", null, ...L.rows.map((x) => ["tr", { class: x.entrant === "rest" ? "ours" : null }, ["th", { scope: "row" }, w.lock.names[x.entrant]], ["td", { class: "n" }, money(x.mid, lang)], ["td", { class: "n" }, `${money(x.low, lang)}${lang === "ja" ? "〜" : " to "}${money(x.high, lang)}`]])]],
      ["div", { class: "table" }, ["p", { class: "cap" }, `${w.lock.line(L.rows[0].n)} `, ["a", { href: `${code}/blob/main/${RECORD}` }, RECORD]], ["p", { class: "long" }, ["code", null, ...L.rows[0].text.split(/(?<=,)/).flatMap((x, i) => (i ? [["wbr"], x] : [x]))]]],
      ["p", { class: "try", "data-check": "lock", "data-file": RECORD, "data-line": String(L.rows[0].n), "data-text": L.rows[0].text }],
      ["p", null, L.set === "evidence" ? w.lock.due(L.due) : L.why === "next_cohort" ? w.lock.outsideCohort : w.lock.outside],
    ] : [["p", null, `${w.lock.no}${lang === "ja" ? "" : " "}${!L ? w.lock.noCompany : near ? w.lock.noPart : w.lock.noLate}`], other ? ["p", null, ["a", { href: `#${address(other)}` }, w.lock.show]] : null]),
    src("tokyo-comps/arena/locking.py", inLock ? "create" : "company_years"));
  if (!stands.length) out.find((x) => x.id === "sum").body[0] = ["h2", null, w.sum.hNone];
  if (!inLock) out.find((x) => x.id === "lock").body[0] = ["h2", null, w.lock.hNone];
  return out;
}
/** Puts a node where a sentence has left a place for it. */
function split(text, node) { const [a, b] = text.split("\u0000"); return [a, node, b]; }
