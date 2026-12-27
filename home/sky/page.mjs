// "The sky at half-year" as HTML, in two languages, for home/build.mjs. The table is written here, so it stands without JavaScript.
import { readFileSync } from "node:fs";
import { readSky, summary } from "./sky.js";
import { WORDS } from "./words.js";
import { TEXT } from "./text.mjs";

export const sky = readSky(JSON.parse(readFileSync(new URL("sky.json", import.meta.url), "utf8")));
if (sky.test) throw new Error("sky.json is marked as made up: it may not become a page");
export const YEARS = Object.keys(sky.years).map(Number), OPEN = sky.open, FIRST = Math.max(...YEARS.filter((y) => y !== OPEN));
export const facts = { n: sky.companies.length, stars: YEARS.length, cases: YEARS.filter((y) => y !== OPEN).reduce((n, y) => n + sky.years[y].length, 0), few: YEARS.reduce((a, b) => (sky.years[b].length < sky.years[a].length ? b : a)) };

function page(lang, { shell, esc, more, CODE }) {
  // the sentence about fiscal 2021 stands only as long as it is the year with the fewest stars
  const all = TEXT[lang]({ ...facts, missing: "" }), t = TEXT[lang]({ ...facts, missing: facts.few === 2021 ? all.missing : "" }), w = WORDS[lang], base = "../../", ja = lang === "ja", now = summary(sky.years[FIRST]);
  const rows = sky.sectors.map(([, en, jp], k) => [ja ? jp : en, summary(sky.years[FIRST].filter((s) => sky.companies[s.i].sector === k)), k]).filter(([, s]) => s.n).sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1));
  const main = `<section class="sky" id="sky" data-year="${FIRST}">
  <div class="title"><h1>${t.h1}</h1><p>${t.lead}</p><p class="size">${t.size}</p></div>
  <form class="seek" id="seek" role="search" hidden><label for="q">${t.search}</label><input type="search" id="q" placeholder="${t.search}" autocomplete="off" aria-describedby="found"><ul id="hits"></ul><p id="found" role="status"></p></form>
  <div class="map" id="map" hidden><canvas id="canvas"></canvas></div>
  <noscript><p class="quiet">${t.noscript}</p></noscript>
  <div class="card" id="card" role="status">
    <h2 id="name">${w.year(FIRST)}</h2>
    <p id="says">${w.sky(now)}</p><p id="more">${[w.band(now), w.unread(sky.unread)].filter(Boolean).join(" ")}</p>
    <p class="more" id="links" hidden></p>
  </div>
  <form class="years" id="years" hidden>
    <fieldset><legend class="vh">${t.year}</legend>${YEARS.map((y) => `<label><input type="radio" name="year" value="${y}"${y === FIRST ? " checked" : ""}><span>${y}</span></label>`).join("")}</fieldset>
    <button type="button" class="plain" id="play">${w.play}</button>
    <p class="zoom"><button type="button" class="step" id="in" aria-label="${t.zoomIn}">+</button><button type="button" class="step" id="out" aria-label="${t.zoomOut}">−</button> <button type="button" class="plain" id="whole">${t.whole}</button></p>
  </form>
</section>
<form class="wrap tools" id="tools" hidden>
  <p><label for="industry">${t.industry}</label><select id="industry"><option value="">${w.all}</option>${sky.sectors.map(([, en, jp], k) => [k, ja ? jp : en]).sort((a, b) => (a[1] < b[1] ? -1 : 1)).map(([k, name]) => `<option value="${k}">${esc(name)}</option>`).join("")}</select></p>
</form>
<section class="wrap reading" aria-labelledby="reading">
  <h2 id="reading">${t.read}</h2>
  <div class="three">${t.reads.map(([a, b]) => `<div><h3>${a}</h3><p>${b}</p></div>`).join("")}</div>
</section>
<section class="wrap ledger" aria-labelledby="ledger">
  <h2 id="ledger">${t.table}</h2>
  <table id="table"><caption id="caption">${t.caption(FIRST)}</caption>
    <thead><tr>${t.heads.map((x) => `<th scope="col">${x}</th>`).join("")}</tr></thead>
    ${rows.map(([name, s, k]) => `<tbody data-k="${k}"><tr><th scope="row">${esc(name)}</th>${[s.n, w.pct(s.x), w.pct(s.y), `${w.pct(s.low)} ${t.to} ${w.pct(s.high)}`].map((v, i) => `<td data-head="${esc(t.short[i])}">${v}</td>`).join("")}</tr></tbody>`).join("\n    ")}
  </table>
  <p class="source">${t.source}</p>
  ${more([[`../company/${ja ? "ja.html" : ""}`, t.links.contest], [`../shape${ja ? ".ja" : ""}.html`, t.links.shape], [`${CODE}/blob/main/home/README.md`, t.links.cases]])}
</section>`;
  return shell({ lang, base, path: `home/sky/${ja ? "ja.html" : ""}`, other: `home/sky/${ja ? "" : "ja.html"}`, title: t.title, about: t.about, main: main.replace("<table id=", `<table data-to="${t.to}" id=`), script: "sky/page.js", cls: "skies", css: ["sky/sky.css"] });
}
export const pages = (kit) => ({ "home/sky/index.html": () => page("en", kit), "home/sky/ja.html": () => page("ja", kit) });
