// "When is the whole known?" as HTML, in two languages, for home/build.mjs. The still picture and the tables are written here, so they stand without JavaScript.
import { readFileSync } from "node:fs";
import { readTide, summary, ledger, known, holds, on, num, record, LIMIT } from "./tide.js";
import { picture } from "./draw.js";
import { WORDS, change, points, spoken } from "./words.js";
import { TEXT } from "./text.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
export const tide = readTide(json("tide.json"));
if (tide.test) throw new Error("tide.json is marked as made up: it may not become a page");
const results = json("../../tokyo-comps/tide/out/real/results.json"), standin = json("../../tokyo-comps/tide/out/standin/standin.json");
/** The page opens with operating profit, where more is open, and with the newest finished year, whatever that year looks like. */
export const FIGURE = "O";
/** The year the page opens with: the newest finished one. The still picture shows its 31 December. */
export const FIRST = Math.max(...Object.values(tide.targets.R.years).filter((s) => !s.open).map((s) => s.year)), STILL = num(`${FIRST}-12-31`);
const R = summary("R", tide.targets.R), O = summary("O", tide.targets.O), mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const miss = (t, day, who) => (100 * mean(Object.values(results.targets[t].years).map((y) => (y.named[day].ways[who] ?? y.named[day].rules[who]).miss))).toFixed(1);
/** How the days on which the total was as good as known fell: in June, with the last report, or before June, and how many of those early ones mostly missed. */
const when = (s, way) => {
  const all = s.known.map((d, k) => { const { season } = s.rows[k], after = record({ ...season, days: season.days.filter((x) => x.at >= d.at) }, way); return { last: d.at >= season.last, june: d.date.slice(5, 7) === "06", wrong: after.held < after.days / 2 }; }), early = all.filter((x) => !x.last && !x.june);
  return { inJune: all.filter((x) => x.june && !x.last).length, atEnd: all.filter((x) => x.last).length, early: early.length, wrong: early.filter((x) => x.wrong).length };
};
/** The days of some years on which the sales range held what came. */
const heldIn = (years) => years.map((y) => record(tide.targets.R.years[y], tide.targets.R.way)).reduce((a, b) => ({ days: a.days + b.days, held: a.held + b.held }));
const sizes = Object.values(tide.targets.R.years).map((s) => s.companies);
export const facts = {
  fine: standin.held["R sampled"][tide.targets.R.way][1], n: R.n, companies: Math.round(Math.max(...sizes) / 10) * 10, worth: Math.round(mean(Object.values(tide.targets.R.years).map((s) => s.worth)) / 5) * 5, winter: Math.round(R.part("may", "yearPart") - R.part("november", "yearPart")),
  sums: miss("O", "30 Nov", "sums"), model: miss("O", "30 Nov", tide.targets.O.way), carried: miss("R", "20 Jun", "carried"), modelJune: miss("R", "20 Jun", tide.targets.R.way),
  ...Object.fromEntries([["R", R], ["O", O]].map(([t, s]) => [t, { opening: points(s.opening, t), november: points(s.november.width, t), may: points(s.may.width, t), held: s.november.held, limit: LIMIT[t] / 100, ...when(s, tide.targets[t].way) }])),
  bad: heldIn([2020, 2021, 2022]), good: heldIn([2023, 2024, 2025]), rush: Math.round(R.part("november", "halfPart") - R.part("october", "halfPart")),
};
export { R as sales, O as profit };

function page(lang, { shell, esc, more, CODE }) {
  const t = TEXT[lang](facts), w = WORDS[lang], ja = lang === "ja", s = tide.targets[FIGURE].years[FIRST], way = tide.targets[FIGURE].way, now = spoken(w, s, FIGURE, way, STILL, tide.panel_day), d = on(s, STILL);
  const tag = ([name, a, text]) => `<${name}${Object.entries(a).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}${text ? `>${esc(text)}</${name}>` : "/>"}`;
  const still = picture({ W: 1280, H: 440, edge: 24, s, target: FIGURE, way, day: STILL, w });
  const radio = (name, value, label, on) => `<label><input type="radio" name="${name}" value="${value}"${on ? " checked" : ""}><span>${label}</span></label>`;
  const table = (id) => {
    const target = tide.targets[id], range = (r, v) => `${change(r[0], id)} ${t.to} ${change(r[2], id)}${holds(r, v) ? "" : ` <em>${t.missed}</em>`}`;
    const rows = ledger(target, target.way).map((r) => { const k = known(r.season, target.way, LIMIT[id]), cells = [range(r.opening, r.truth), range(r.november, r.truth), range(r.may, r.truth), range(r.june, r.truth), `<b>${change(r.truth, id)}</b>`, k.at >= r.season.last ? t.never : `${w.date(k.at)}${holds(k[target.way], r.truth) ? "" : ` <em>${t.wrongThen}</em>`}`];
      return `<tr><th scope="row">${r.year}</th>${cells.map((c, i) => `<td data-head="${esc(t.heads[i + 1])}${ja ? "：" : ": "}">${c}</td>`).join("")}</tr>`; });
    return `<table><caption>${t.captions[id]}</caption><thead><tr>${t.heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.join("\n    ")}</tbody></table>`;
  };
  const part = (k, v) => `<li data-k="${k}"><b>${w.part(v)}</b> ${w.parts[k]}</li>`;
  const main = `<section class="tide" id="tide" data-first="${FIRST}">
  <div class="heads">
    <div><h1>${t.h1}</h1><p class="lead">${t.lead}</p></div>
    <div class="now"><p class="who"><b id="who">${esc(now.who)}</b> <small id="small">${esc(now.small)}</small></p><p id="says">${esc(now.says)}</p><p id="more">${now.more.map(esc).join(ja ? "" : " ")}</p></div>
  </div>
  <form class="choose" id="choose" hidden>
    <fieldset class="pills"><legend>${t.year}</legend>${Object.values(tide.targets.R.years).map((y) => radio("year", y.year, y.year, y.year === FIRST)).join("")}</fieldset>
    <fieldset class="pills"><legend class="vh">${t.figure}</legend>${t.figures.map((f, i) => radio("figure", "OR"[i], f, !i)).join("")}</fieldset>
    <button type="button" class="go" id="play">${w.play}</button>
  </form>
  <div class="flow" id="flow"><svg id="picture" viewBox="0 0 1280 440" role="img" aria-label="${esc(w.picture(FIRST, FIGURE))}">${still.shapes.map(tag).join("")}</svg></div>
  <div class="under">
    <div class="whole"><p id="parts">${t.parts}</p><div class="bar" id="bar" aria-hidden="true"><i data-k="whole"></i><i data-k="half"></i><i data-k="none"></i></div>
      <ul aria-labelledby="parts" id="shares">${part("whole", d.yearPart)}${part("half", d.halfPart - d.yearPart)}${part("none", 1000 - d.halfPart)}</ul></div>
    <form id="ways" hidden><fieldset><legend>${t.ways}</legend>${["apart", "hearing"].map((x) => radio("way", x, t.way[x], x === way)).join("")}</fieldset><p id="kept">${w.kept[way]}</p></form>
    <noscript><p>${t.noscript}</p></noscript>
  </div>
  <p class="vh" role="status" id="status"></p>
</section>
<section class="wrap answer" aria-labelledby="answer">
  <h2 id="answer">${t.answer}</h2>
  <div class="three">${t.reads.map(([a, b]) => `<div><h3>${a}</h3><p>${b}</p></div>`).join("")}</div>
</section>
<section class="wrap narrow" aria-labelledby="narrow">
  <h2 id="narrow">${t.narrow}</h2>
  <div class="three">${t.narrowText.map((p) => `<p>${p}</p>`).join("")}</div>
</section>
<section class="wrap numbers" aria-labelledby="numbers">
  <h2 id="numbers">${t.table}</h2>
  ${table("R")}
  ${table("O")}
  <p class="source">${t.sources}</p>
</section>
<section class="wrap cannot" aria-labelledby="cannot">
  <h2 id="cannot">${t.not}</h2>
  <div class="three">${t.nots.map(([a, b]) => `<div><h3>${a}</h3><p>${b}</p></div>`).join("")}</div>
  <details><summary>${t.fold}</summary>${t.folded.map((p) => `<p>${p}</p>`).join("")}</details>
  ${more([[`${CODE}/blob/main/tokyo-comps/docs/TIDE.md`, t.links.method], [`../company/${ja ? "ja.html" : ""}`, t.links.closer], [`../sky/${ja ? "ja.html" : ""}`, t.links.sky], [`../shape${ja ? ".ja" : ""}.html`, t.links.shape]])}
</section>`;
  return shell({ lang, base: "../../", path: `home/tide/${ja ? "ja.html" : ""}`, other: `home/tide/${ja ? "" : "ja.html"}`, title: t.title, about: t.about, main, script: "tide/page.js", cls: "tides", css: ["tide/tide.css"] });
}
export const pages = (kit) => ({ "home/tide/index.html": () => page("en", kit), "home/tide/ja.html": () => page("ja", kit) });
