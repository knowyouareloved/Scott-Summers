// "Look up a company" as HTML, in two languages, for home/build.mjs. What is here and what the tables hold stands without JavaScript.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { day, yearName, yen } from "../words.js";
import { NAMES } from "./sql.js";
import { COLUMNS, unpack } from "./tables.js";
import { WORDS } from "./words.js";
import { TEXT, QUESTIONS } from "./text.mjs";

const at = (file) => readFileSync(new URL(`data/${file}`, import.meta.url));
export const index = JSON.parse(at("index.json"));
const reader = (raw) => { const all = unpack(raw); return (c) => all[c]; };
const column = reader(JSON.parse(at("companies-00.json")));
const state = column("state"), KINDS = ["annual", "half_year", "quarter", "amendment", "held"], counts = Object.fromEntries(KINDS.map((k) => [k, column(k)]));
/** Of each state: companies, then the reports of each kind on the census's lists, then the ones held. */
export const here = Object.fromEntries(["held", "unchecked", "not held", "sealed"].filter((s) => s !== "unchecked" || state.includes(s)).map((s) => [s, [state.filter((x) => x === s).length, ...KINDS.map((k) => counts[k].reduce((n, v, i) => n + (state[i] === s ? v : 0), 0))]]));
/** Something to read before anybody asks: the last five years of one company, as the table years has them. */
const SHOWN = "E02144", five = (() => {
  const all = index.tables.years.parts, mine = all[Number(SHOWN.slice(1)) % all.length].file;    // the part a company is in: home/tools/warehouse_page.py
  const [edinet, end, sales, income, doc] = ["edinet", "year_end", "sales", "operating_income", "doc sales"].map(reader(JSON.parse(at(mine))));
  return edinet.flatMap((e, i) => (e === SHOWN && sales[i] !== null && income[i] !== null ? [{ end: end[i], sales: sales[i], income: income[i], doc: doc[i] }] : [])).sort((a, b) => (a.end < b.end ? 1 : -1)).slice(0, 5);
})();
const gas = index.tables.emissions.parts.map((p) => unpack(JSON.parse(at(p.file)))), gasYears = gas.flatMap((g) => g.year);
const packed = (table) => (index.tables[table].parts.reduce((n, p) => n + gzipSync(at(p.file)).length, 0) / 1e6).toFixed(1);

function page(lang, { shell, esc, more, CODE }) {
  const ja = lang === "ja", w = WORDS[lang], t = TEXT[lang]({ companies: state.length, held: here.held[0], sealed: here.sealed[0], listed: here["not held"][0], doc: five[0].doc, from: day(index.census.first_day, lang), to: day(index.census.last_day, lang), emitters: new Set(gas.flatMap((g) => g.edinet)).size, gasYears: [Math.min(...gasYears), Math.max(...gasYears)], functions: NAMES.join(ja ? "、" : ", ") });
  const main = `<section class="ask">
  <h1><span>${t.h1[0]}</span> <span>${t.h1[1]}</span></h1>
  <div class="who"><p>${t.lead}</p>
    <form id="look" role="search" hidden><label for="q">${t.search}</label><input type="search" id="q" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="80" aria-describedby="found"><ul id="hits"></ul><p id="found" role="status"></p></form>
    <noscript><p>${t.noscript}</p></noscript>
    <div class="shown"><table><caption>${t.shown}</caption><thead><tr>${t.shownHeads.map((x, i) => `<th scope="col"${i ? ' class="n"' : ""}>${x}</th>`).join("")}</tr></thead>
      <tbody>${five.map((y) => `<tr><th scope="row">${yearName(y.end, lang)}</th><td class="n">${yen(y.sales, lang)}</td><td class="n">${yen(y.income, lang)}</td></tr>`).join("")}</tbody></table>
      <p>${t.shownFrom} <a href="#${SHOWN}">${t.shownMore}</a></p></div></div>
  <div class="what"><p>${t.how}</p>
    <form id="ask" hidden><p class="label" id="start">${t.start}</p><ul class="starts" aria-labelledby="start">${QUESTIONS(lang).map(([, say, sql]) => `<li><button type="button" class="plain" data-sql="${esc(sql)}">${say}</button></li>`).join("")}</ul>
      <label for="sql">${t.ask}</label><textarea id="sql" rows="7" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="wrong">${esc(QUESTIONS(lang)[0][2])}</textarea>
      <p class="do"><button class="go" id="run">${t.run}</button> <button type="button" class="plain" id="stop" hidden>${w.stop}</button></p><p id="wrong" role="alert"></p></form></div>
</section>
<section class="wrap out" id="out" aria-labelledby="name">
  <h2 id="name" tabindex="-1">${t.here}</h2>
  <p id="ids"></p><p id="says" role="status"></p>
  <div class="scrolls" id="scrolls" tabindex="0" role="region" aria-labelledby="caption"><table id="table"><caption id="caption"><span>${t.hereCaption}</span></caption>
    <thead><tr>${t.heads.map((x) => (x ? `<th scope="col" class="n">${x}</th>` : "<td></td>")).join("")}</tr></thead>
    <tbody>${Object.entries(here).map(([s, v]) => `<tr><th scope="row">${t.states[s]}</th>${v.map((n) => `<td class="n">${n.toLocaleString("en-US")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
  <div id="after"><p>${t.sealed}</p><p>${t.notYet}</p>${here.unchecked ? `<p>${t.unchecked}</p>` : ""}</div>
  <p class="do"><button type="button" class="go" id="more" hidden>${w.more}</button> <button type="button" class="plain" id="csv" hidden>${w.csv}</button></p>
</section>
<section class="wrap hold" aria-labelledby="tables">
  <h2 id="tables">${t.tables}</h2>
  <p class="wide">${t.tableHow}</p>
  ${Object.keys(COLUMNS).map((k) => `<details><summary><code>${k}</code> <span>${t.say[k][0]}</span></summary><p>${t.say[k][1]}</p><p class="columns">${COLUMNS[k].map((c) => `<code>${c}</code>`).join(" ")}</p><p class="quiet">${t.size(index.tables[k].rows, packed(k))}</p></details>`).join("\n  ")}
  <details><summary>${t.sql}</summary>${[...t.sqlText, t.checks].map((p) => `<p>${p}</p>`).join("")}</details>
${gasYears.length ? `  <p class="wide">${t.ministry}</p>\n` : ""}  ${more([[`${CODE}/blob/main/home/README.md`, t.code]])}
</section>`;
  return shell({ lang, base: "../../", path: `home/warehouse/${ja ? "ja.html" : ""}`, other: `home/warehouse/${ja ? "" : "ja.html"}`, title: t.title, about: t.about, main, script: "warehouse/page.js", cls: "lookup", css: ["warehouse/warehouse.css"] });
}
export const pages = (kit) => ({ "home/warehouse/index.html": () => page("en", kit), "home/warehouse/ja.html": () => page("ja", kit) });
