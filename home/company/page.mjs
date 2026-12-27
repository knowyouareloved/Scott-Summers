// "Who is closer?" as HTML, in two languages, for home/build.mjs. The list is drawn here, so it stands without JavaScript.
import { readFileSync } from "node:fs";
import { readContest, voices, apart, pointOf } from "./contest.js";
import { strip, MARK } from "./draw.js";
import { WORDS, yen, when } from "./words.js";
import { TEXT } from "./text.mjs";
import { day } from "../words.js";

export const contest = readContest(JSON.parse(readFileSync(new URL("contest.json", import.meta.url), "utf8")));
if (contest.test) throw new Error("contest.json is marked as made up: it may not become a page");
/** The company the page opens with, one whose year is still open, and the order of the list. */
export const FIRST = ["7203", ...contest.companies.map((c) => c.code)].find((code) => !contest.companies.find((c) => c.code === code).R.outcome) ?? "7203";
const gap = (c) => apart(voices(c.R));
export const ORDER = [...contest.companies].sort((a, b) => gap(b).share - gap(a).share || (a.code < b.code ? -1 : 1));
export const facts = { n: contest.companies.length, read: contest.companies.filter((c) => pointOf(c.R.said) !== null).length, close: contest.companies.filter((c) => gap(c).share <= 0.02).length };
const DAY = 864e5, shift = (iso, days) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);
/** The first day of a twelve-month year, and the last day of its sixth month. */
export function span(end) {
  const [y, m] = shift(end, 1).split("-").map(Number), month = (k) => new Date(Date.UTC(y - 1, m - 1 + k, 1)).toISOString().slice(0, 10);
  return { start: month(0), half: shift(month(6), -1) };
}

function page(lang, { shell, esc, more, CODE }) {
  const t = TEXT[lang]({ ...facts, locked: day(contest.locked_on, lang) }), w = WORDS[lang], base = "../../", doc = (p) => `${CODE}/blob/main/${p}`, first = contest.companies.find((c) => c.code === FIRST);
  const tag = ([name, a]) => `<${name}${Object.entries(a).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}/>`, mark = (id) => `<svg class="mark" viewBox="0 0 16 18" aria-hidden="true">${tag(MARK[id](8, 9, 5))}</svg>`;
  const row = (id, value, note) => `<li data-who="${id}">${mark(id)}<b>${w.who[id]}</b> <span class="v">${value}</span> <small>${note}</small></li>`;
  const spoken = voices(first.R), said = spoken.map((v) => row(v.id, yen(v.at, lang), v.id === "said" ? when(first.R.said, w, lang) : v.id === "model" ? w.how.model.R : w.how[v.id]));
  if (!spoken.some((v) => v.id === "said")) said.push(row("said", "", when(first.R.said, w, lang)));
  const { start, half } = span(first.fy_end), days = [[start, "start"], ...(first.R.said?.on ? [[first.R.said.on, "said"]] : []), [half, "half"], [first.made, "made"], [contest.locked_on, "locked"], [first.fy_end, "end"], [first.due, "due"]].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const line = (c) => {
    const list = voices(c.R), g = gap(c), s = strip(list, g, c.R.outcome?.value ?? null);
    return `<li><button type="button" data-code="${c.code}" aria-label="${esc(w.open(c[lang]))}" disabled>${esc(c[lang])}</button>
      <svg viewBox="0 0 ${s.W} ${s.H}" role="img" aria-label="${esc(w.strip([...list].reverse().map((v) => w.who[v.id])))}">${s.shapes.map(tag).join("")}</svg>
      <span class="gap">${w.apart(g.share)}</span> <span class="due">${c.R.outcome ? w.outcome(yen(c.R.outcome.value, lang)) : w.due(c.due)}</span></li>`;
  };
  const names = [...contest.companies].map((c) => [c.code, c[lang]]).sort((a, b) => (lang === "ja" ? a[0] < b[0] : a[1].toLowerCase() < b[1].toLowerCase()) ? -1 : 1);
  const main = `<section class="split" id="contest" data-first="${FIRST}">
  <h1><span>${t.h1}</span> <span>${w.heads[0]}</span></h1>
  <div class="about">
    <p class="lead">${t.lead}</p>
    <form id="given" hidden>
      <p><label>${t.company} <select id="company">${names.map(([code, name]) => `<option value="${code}"${code === FIRST ? " selected" : ""}>${esc(name)}</option>`).join("")}</select></label></p>
      <fieldset><legend class="vh">${t.figure}</legend>${t.figures.map((f, i) => `<label><input type="radio" name="figure" value="${"RO"[i]}"${i ? "" : " checked"}> <span>${f}</span></label>`).join("")}</fieldset>
    </form>
  </div>
  <div class="clue">
    <p class="who"><span id="who">${esc(first[lang])}</span> <small id="year">${esc(w.year(first.fy_end))}</small></p>
    <p id="verdict"><b id="ends">${w.before}</b> <span id="best"></span></p>
    <p id="chose"></p>
  </div>
  <div class="stage" id="stage">
    <ol class="voices" id="voices">${said.join("")}</ol>
    <svg id="ruler" role="img" aria-label=""></svg>
    <div class="open" id="open"></div>
  </div>
  <div class="foot">
    <div class="said"><noscript><p>${t.noscript}</p></noscript><p id="alone"></p><p class="fair">${t.fair}</p></div>
    <div><form id="ways" hidden><fieldset><legend>${t.compare}</legend>${t.ways.map((v, i) => `<label><input type="radio" name="way" value="${i ? "range" : "middle"}"${i ? "" : " checked"}> <span>${v}</span></label>`).join("")}</fieldset></form><p>${t.nineteen}</p></div>
  </div>
  <p class="vh" role="status" id="status"></p>
</section>
<section class="wrap known" aria-labelledby="known">
  <h2 id="known">${t.days}</h2>
  <ol class="when" id="days">${days.map(([d, k]) => `<li data-k="${k}"${d <= contest.locked_on ? ' class="done"' : ""}><b>${day(d, lang)}</b> ${t.dayWords[k]}</li>`).join("")}</ol>
</section>
<section class="wrap every" aria-labelledby="every">
  <h2 id="every">${t.all}</h2>
  <p>${t.allWhy(facts.close)}</p>
  <ul class="legend">${["said", "model", "share", "rest"].filter((id) => id !== "said" || facts.read).map((id) => `<li>${mark(id)}${w.who[id]}</li>`).join("")}</ul>
  <ol class="lines" id="lines">
  ${ORDER.map(line).join("\n  ")}
  </ol>
  <p><button type="button" class="go" id="all" hidden>${t.showAll}</button></p>
</section>
<section class="wrap cannot" aria-labelledby="cannot">
  <h2 id="cannot">${t.not}</h2>
  <div class="two">${t.nots.map(([a, b]) => `<div><h3>${a}</h3><p>${b}</p></div>`).join("")}</div>
  <details><summary>${t.fold}</summary>${t.folded.map((p) => `<p>${p}</p>`).join("")}</details>
  ${more([[`../machine/${lang === "ja" ? "ja.html" : ""}`, t.links.inside], [`../sky/${lang === "ja" ? "ja.html" : ""}`, t.links.sky], [`${base}tokyo-comps/#at=record${lang === "ja" ? "&amp;lang=ja" : ""}`, t.links.record], [doc("tokyo-comps/docs/ARENA.md"), t.links.rule]])}
</section>`;
  return shell({ lang, base, path: `home/company/${lang === "ja" ? "ja.html" : ""}`, other: `home/company/${lang === "ja" ? "" : "ja.html"}`, title: t.title, about: t.about, main, script: "company/page.js", cls: "contest", css: ["company/company.css"] });
}
export const pages = (kit) => ({ "home/company/index.html": () => page("en", kit), "home/company/ja.html": () => page("ja", kit) });
