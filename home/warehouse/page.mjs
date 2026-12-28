// "Look up a company" as HTML, in two languages, for home/build.mjs. What is here and what the tables hold stands without JavaScript.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { day } from "../words.js";
import { NAMES } from "./sql.js";
import { COLUMNS } from "./tables.js";
import { WORDS } from "./words.js";
import { TEXT, QUESTIONS } from "./text.mjs";

const at = (file) => readFileSync(new URL(`data/${file}`, import.meta.url));
export const index = JSON.parse(at("index.json"));
const raw = JSON.parse(at("companies-00.json")), column = (c) => (Array.isArray(raw[c]) ? raw[c] : raw[c].at.map((i) => (i === null ? null : raw[c].of[i])));
const state = column("state"), KINDS = ["annual", "half_year", "quarter", "amendment", "held"], counts = Object.fromEntries(KINDS.map((k) => [k, column(k)]));
/** Of each state: companies, then the reports of each kind on the census's lists, then the ones held. */
export const here = Object.fromEntries(["held", "not held", "sealed"].map((s) => [s, [state.filter((x) => x === s).length, ...KINDS.map((k) => counts[k].reduce((n, v, i) => n + (state[i] === s ? v : 0), 0))]]));
const packed = (table) => (index.tables[table].parts.reduce((n, p) => n + gzipSync(at(p.file)).length, 0) / 1e6).toFixed(1);

function page(lang, { shell, esc, more, CODE }) {
  const ja = lang === "ja", w = WORDS[lang], t = TEXT[lang]({ companies: state.length, held: here.held[0], sealed: here.sealed[0], from: day(index.census.first_day, lang), to: day(index.census.last_day, lang), functions: NAMES.join(ja ? "、" : ", ") });
  const main = `<section class="ask">
  <h1><span>${t.h1[0]}</span> <span>${t.h1[1]}</span></h1>
  <div class="who"><p>${t.lead}</p>
    <form id="look" role="search" hidden><label for="q">${t.search}</label><input type="search" id="q" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="80" aria-describedby="found"><ul id="hits"></ul><p id="found" role="status"></p></form>
    <noscript><p>${t.noscript}</p></noscript></div>
  <div class="what"><p>${t.how}</p>
    <form id="ask" hidden><label for="sql">${t.ask}</label><textarea id="sql" rows="8" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="wrong">${esc(QUESTIONS(lang)[0][2])}</textarea>
      <p id="wrong" role="alert"></p><p class="do"><button class="go" id="run">${t.run}</button> <button type="button" class="plain" id="stop" hidden>${w.stop}</button></p>
      <p class="label" id="start">${t.start}</p><ul class="starts" aria-labelledby="start">${QUESTIONS(lang).map(([, say, sql]) => `<li><button type="button" class="plain" data-sql="${esc(sql)}">${say}</button></li>`).join("")}</ul></form></div>
</section>
<section class="wrap out" id="out" aria-labelledby="name">
  <h2 id="name" tabindex="-1">${t.here}</h2>
  <p id="ids"></p><p id="says" role="status"></p>
  <div class="scrolls" id="scrolls" tabindex="0" role="region" aria-labelledby="caption"><table id="table"><caption id="caption"><span>${t.hereCaption}</span></caption>
    <thead><tr>${t.heads.map((x) => (x ? `<th scope="col" class="n">${x}</th>` : "<td></td>")).join("")}</tr></thead>
    <tbody>${Object.entries(here).map(([s, v]) => `<tr><th scope="row">${t.states[s]}</th>${v.map((n) => `<td class="n">${n.toLocaleString("en-US")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
  <div id="after"><p>${t.sealed}</p><p>${t.notYet}</p></div>
  <p class="do"><button type="button" class="go" id="more" hidden>${w.more}</button> <button type="button" class="plain" id="csv" hidden>${w.csv}</button></p>
</section>
<section class="wrap hold" aria-labelledby="tables">
  <h2 id="tables">${t.tables}</h2>
  <p class="wide">${t.tableHow}</p>
  <dl>${Object.keys(COLUMNS).map((k) => `<div><dt><code>${k}</code> <span>${t.size(index.tables[k].rows, packed(k))}</span></dt><dd><p>${ja ? `${t.say[k][0]}。` : `${t.say[k][0][0].toUpperCase()}${t.say[k][0].slice(1)}.`} ${t.say[k][1]}</p><p class="columns">${COLUMNS[k].map((c) => `<code>${c}</code>`).join(" ")}</p></dd></div>`).join("")}</dl>
  <h3>${t.sql}</h3>
  ${t.sqlText.map((p) => `<p class="wide">${p}</p>`).join("")}
  <p class="wide">${t.checks}</p>
  ${more([[`${CODE}/blob/main/home/README.md`, t.code]])}
</section>`;
  return shell({ lang, base: "../../", path: `home/warehouse/${ja ? "ja.html" : ""}`, other: `home/warehouse/${ja ? "" : "ja.html"}`, title: t.title, about: t.about, main, script: "warehouse/page.js", cls: "lookup", css: ["warehouse/warehouse.css"] });
}
export const pages = (kit) => ({ "home/warehouse/index.html": () => page("en", kit), "home/warehouse/ja.html": () => page("ja", kit) });
