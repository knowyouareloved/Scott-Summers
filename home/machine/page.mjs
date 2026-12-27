// "Inside the forecaster" as HTML, in two languages, for home/build.mjs. The three pictures are drawn here once with the same
// code the page uses (draw.js), so a reader without JavaScript sees them in their first state.
import { readFileSync } from "node:fs";
import { columns, forecast, twenty, plainSum, ownShare } from "./model.js";
import { readSlice, luck, move, rhoOf } from "./nuts.js";
import { readBorrow, beliefs, quantile, shareOf } from "./borrow.js";
import { fan, zoom, hill, map, pull, GRID } from "./draw.js";
import { WORDS } from "./words.js";
import { TEXT } from "./text.mjs";
import { yen, yearName } from "../words.js";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
/** The company the page opens with. */
export const FIRST = "7203";
export const CORNERS = { sum: [0.98, 1], carried: [0.98, 0], share: [0.02, 0] };

const draws = json("draws.json"), listed = json("companies.json").companies, slice = readSlice(json("slice.json")), borrow = readBorrow(json("borrow.json")), first = json(`company/${FIRST}.json`);
const checked = json("../tests/machine/answers.json").locked.length;
export const facts = { lockedOn: draws.locked_on, fit: draws.fit, listed: listed.length, checked, draws: draws.draws, rows: slice.settings.at(-1).n, numbers: slice.held + 2, peers: borrow.peers, example: { en: borrow.en, ja: borrow.ja, sector: borrow.sector } };

function pictures(lang) {
  const w = WORDS[lang], shared = columns(draws.columns), figures = { last: first.last, lastHalf: first.last_half, half: first.half }, y = (v) => yen(v, lang);
  const sold = forecast(shared, columns(first.columns), draws.unit, figures), ends = twenty(sold), [low, middle, high] = first.locked, sum = plainSum(figures), own = ownShare(figures, first.usual_share);
  const reach = zoom(ends[0] / middle - 1, ends[19] / middle - 1), marks = [{ at: high, text: y(high), cls: "r" }, { at: middle, text: y(middle), cls: "r num" }, { at: low, text: y(low), cls: "r" }, { at: sum, text: w.sum, cls: "r sum" }, { at: own, text: w.own, cls: "r own" }];
  // the map as it stands after sixty pushes from the plain sum
  const set = slice.settings[0], density = slice.density(set), roll = luck(1), stops = [];
  let ball = { q: [Math.log(0.98 / 0.02), 1], ...density([Math.log(0.98 / 0.02), 1]) };
  for (let k = 0; k < 60; k += 1) { ball = move(ball, density, { ...set, maxDepth: slice.max_depth, limit: slice.diverged }, roll).at; stops.push([rhoOf(ball.q[0]), ball.q[1]]); }
  const h = beliefs(borrow, borrow.years, GRID), at = (v) => quantile(v, GRID, 0.5), mid = { sector: at(h.sector), alone: at(h.alone), both: [0.1, 0.5, 0.9].map((q) => quantile(h.both, GRID, q)) };
  return {
    figures: { low: y(low), middle: y(middle), high: y(high), sum: y(sum), own: y(own) },
    fan: fan(1000, 400, { ends, middle, marks, reach, half: [y(first.half), w.lastHalf(first.half / first.last_half - 1)] }),
    map: map(560, { ...hill(density), stops: stops.slice(20), early: stops.slice(0, 20), ball: stops.at(-1), marks: Object.values(CORNERS) }), stops: stops.length,
    pull: pull(760, { h, words: w, years: borrow.years.map((r) => ({ label: w.label(+r.fy_end.slice(0, 4)), share: shareOf(r.w), on: true })) }), mid,
  };
}

function page(lang, { shell, esc, more, CODE }) {
  const t = TEXT[lang](facts), w = WORDS[lang], base = "../../", doc = (p) => `${CODE}/blob/main/${p}`, pic = pictures(lang), file = lang === "ja" ? "ja.html" : "index.html";
  const svg = (id, W, H, shapes, label, cls = "") => `<svg id="${id}" class="${cls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${shapes.map(([tag, a, text]) => `<${tag}${Object.entries(a).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}${text ? `>${esc(text)}</${tag}>` : "/>"}`).join("")}</svg>`;
  const fold = (paras, links = "") => `<details><summary>${t.fold}</summary>${paras.map((p) => (/^w = /.test(p) ? `<p class="formula">${esc(p)}</p>` : `<p>${p}</p>`)).join("")}${links}</details>`;
  const paras = (list) => list.map((p) => `<p>${p}</p>`).join("");
  const main = `<section class="split" id="fan" data-first="${FIRST}">
  <h1><span>${t.h1[0]}</span> <span>${t.h1[1]}</span></h1>
  <div class="about">
    <p class="lead">${t.lead}</p>
    <form id="given" class="js" hidden>
      <fieldset class="modes"><legend class="vh">${t.mode}</legend>${t.modes.map((m, i) => `<label><input type="radio" name="mode" value="${i ? "own" : "locked"}"${i ? "" : " checked"}> <span>${m}</span></label>`).join("")}</fieldset>
      <p data-for="locked"><label>${t.company} <select id="company">${listed.map(([code, en, ja]) => [code, lang === "ja" ? ja : en]).sort((a, b) => (lang === "ja" ? a[0] < b[0] : a[1].toLowerCase() < b[1].toLowerCase()) ? -1 : 1).map(([code, name]) => `<option value="${code}"${code === FIRST ? " selected" : ""}>${esc(name)}${lang === "ja" ? `（${code}）` : ""}</option>`).join("")}</select></label></p>
      <div data-for="own" hidden>
        <p><label>${t.sector} <select id="sector"></select></label></p>
        <div class="three">${["last", "last-half", "half"].map((k, i) => `<label>${t.three[i]} <input id="own-${k}" inputmode="decimal" autocomplete="off" value="${["100", "48", "52"][i]}"></label>`).join("")}</div>
        <p class="small" id="hint">${t.hint}</p>
      </div>
    </form>
    <dl class="facts" data-for="locked">${[first.last, first.last_half, first.half].map((v, i) => `<div><dt>${t.three[i]}</dt><dd>${yen(v, lang)}</dd></div>`).join("")}</dl>
    <p class="origin" data-for="locked"><a id="origin" href="../trace/${lang === "ja" ? "ja.html" : ""}#${first.code}/${first.fy_end}/H1/sales">${t.origin}</a></p>
    <p class="slide js" hidden><label for="what-if">${t.whatIf}</label> <input type="range" id="what-if" min="-50" max="80" step="0.5"></p>
  </div>
  <div class="clue">
    <p class="who"><span id="who">${esc(first[lang])}</span> <small id="when">${esc(w.year(yearName(first.fy_end, lang)))}</small></p>
    <dl class="answers">${[["range", "k-range", w.to(pic.figures.low, pic.figures.high), t.how.range], ["middle", "k-middle", pic.figures.middle, ""], ["sum", "k-sum", pic.figures.sum, t.how.sum], ["own", "k-own", pic.figures.own, t.how.own]].map(([k, cls, v, how]) => `<div><dt><i class="key ${cls}" aria-hidden="true"></i>${w[k]}</dt><dd id="a-${k}">${esc(v)}</dd>${how ? `<dd class="small how-${k}"${k === "range" ? ' id="how-range"' : ""}>${how}</dd>` : ""}</div>`).join("")}</dl>
  </div>
  <div class="field">${svg("fan-picture", 1000, 400, pic.fan, w.fan(pic.figures))}</div>
  <div class="foot">
    <div class="said"><p id="said">${w.lockedStill(yearLong(draws.locked_on, lang))}</p>
      <noscript><p>${t.noscript}</p></noscript>
      <p class="js forget" hidden><label><input type="checkbox" id="forget"> <span>${t.forget}</span></label> <button type="button" class="plain" id="reset" hidden>${t.reset}</button></p></div>
    <div><p>${t.key} ${t.scale}</p></div>
  </div>
  <p class="vh" role="status" id="fan-status"></p>
</section>
<section class="wrap after-fan"><p class="honest">${t.honest}</p>${fold(t.foldFan, more([[doc("tokyo-comps/arena/README.md"), t.links.readme], [doc("home/machine/model.js"), "model.js"], [doc("tokyo-comps/arena/hier.py"), "hier.py"], [doc("home/tools/machine.py"), "machine.py"]]))}</section>

<section class="wrap walk" aria-labelledby="walk">
  <h2 id="walk">${t.h2map}</h2>
  <div class="pair">
    <div class="chart">
      <p class="up">${t.y[0]}</p>
      <div class="ground" id="ground">
        ${svg("map-picture", 560, 560, pic.map, w.map(null, pic.stops))}
        <div class="corners" role="group" aria-label="${esc(t.corners)}">${Object.keys(CORNERS).map((k) => `<button type="button" class="corner at-${k}" data-corner="${k}" disabled>${w.rules[k]}</button>`).join("")}</div>
      </div>
      <p class="up">${t.y[1]}</p>
      <p class="across"><span>${t.x[0]}</span> <span>${t.x[1]}</span></p>
    </div>
    <div class="words">
      ${paras(t.map)}
      <div class="js" hidden>
        <p class="controls"><button type="button" class="go" id="push">${w.push}</button> <button type="button" class="go second" id="run">${w.run}</button></p>
        <fieldset class="reads"><legend>${t.reads}</legend>${slice.settings.map((s, i) => `<label><input type="radio" name="reads" value="${i}"${i ? "" : " checked"}> <span>${i === slice.settings.length - 1 ? t.all : s.n}</span></label>`).join("")}</fieldset>
        <p id="walk-said" class="says"></p>
      </div>
      <p class="vh" role="status" id="walk-status"></p>
    </div>
  </div>
  <div class="three-up">${t.mapAfter.map(([a, b]) => `<div><h3>${a}</h3><p>${b}</p></div>`).join("")}</div>
  ${fold(t.foldMap, more([[doc("home/machine/nuts.js"), "nuts.js"], [doc("tokyo-comps/arena/nuts.py"), "nuts.py"], [doc("tokyo-comps/arena/hier.c"), "hier.c"]]))}
</section>

<section class="wrap lean" aria-labelledby="lean">
  <h2 id="lean">${t.h2pull}</h2>
  <div class="pair">
    <div class="chart">
      <ul class="legend">${["both", "alone", "sector"].map((k, i) => `<li><i class="key k-${k}" aria-hidden="true"></i>${t.curves[i]}</li>`).join("")}</ul>
      <div class="rows" id="rows">${svg("pull-picture", 760, pic.pull.height, [...pic.pull.shapes, ...pic.pull.spots.map((s) => ["circle", { class: "spot", cx: s.x.toFixed(1), cy: s.y, r: 8 }])], w.pull({ ...pic.mid }))}</div>
      <p class="small">${t.axis}</p>
    </div>
    <div class="words">
      ${paras(t.pull)}
      <ul class="tries js" hidden>${t.tries.map((x) => `<li>${x}</li>`).join("")}</ul>
      <div class="js" hidden>
        <p class="controls"><span class="dial"><button type="button" class="step" id="fewer" aria-label="${esc(w.fewer)}">−</button><output id="years"></output><button type="button" class="step" id="more" aria-label="${esc(w.more)}">+</button></span> <span class="small">${t.years}</span></p>
        <p class="controls"><button type="button" class="go second" id="odd">${w.odd}</button> <button type="button" class="plain" id="back">${w.back}</button></p>
      </div>
      <p class="says"><b id="lean-said">${w.belief(pic.mid)}</b> <span id="lean-sides">${w.sides(pic.mid)}</span></p>
      <p class="vh" role="status" id="lean-status"></p>
      <p class="late">${t.pullAfter}</p>
    </div>
  </div>
  ${fold(t.foldPull, more([[doc("home/machine/borrow.js"), "borrow.js"], [`../shape${lang === "ja" ? ".ja" : ""}.html`, t.links.shape]]))}
</section>

<section class="wrap cannot" aria-labelledby="cannot">
  <h2 id="cannot">${t.h2not}</h2>
  <div class="shock"><h3>${t.shock[0]}</h3><p>${t.shock[1]}</p>
    <dl>${[SHOCK.usual, SHOCK.shock].map((n, i) => `<div><dt>${t.shocks[i]}</dt><dd><b>${n}</b> ${ticks(n)}</dd></div>`).join("")}</dl></div>
  <div class="three-up two">${t.nots.map(([a, b]) => `<div><h3>${a}</h3><p>${b}</p></div>`).join("")}</div>
  ${more([[`${base}tokyo-comps/#at=record${lang === "ja" ? "&amp;lang=ja" : ""}`, t.links.record], [doc("tokyo-comps/docs/ARENA.md"), t.links.rule], [doc("tokyo-comps/arena/out/known/known.md"), t.links.known]])}
</section>`;
  return shell({ lang, base, path: `home/machine/${lang === "ja" ? file : ""}`, other: `home/machine/${lang === "ja" ? "" : "ja.html"}`, title: t.title, about: t.about, main, script: "machine/page.js", cls: "machine", css: ["machine/machine.css"] });
}
const yearLong = (iso, lang) => (lang === "ja" ? yearNameDay(iso) : iso.split("-").reverse().map(Number).map((v, i) => (i === 1 ? ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][v - 1] : v)).join(" "));
const yearNameDay = (iso) => { const [y, m, d] = iso.split("-").map(Number); return `${y}年${m}月${d}日`; };

/** From tokyo-comps/arena/out/known/known.md: how many of a hundred 80% ranges held. A test reads the table again. */
export const SHOCK = { usual: 83, shock: 45 };
const ticks = (n) => `<svg class="ticks" viewBox="0 0 800 28" preserveAspectRatio="none" aria-hidden="true"><path class="held" d="${Array.from({ length: n }, (_, k) => `M${k * 8 + 1} 0h6v28h-6z`).join("")}"/><path class="missed" d="${Array.from({ length: 100 - n }, (_, k) => `M${(k + n) * 8 + 2} 1h4v26h-4z`).join("")}"/><path class="aim" d="M639.5 0v28"/></svg>`;

export const pages = (kit) => ({ "home/machine/index.html": () => page("en", kit), "home/machine/ja.html": () => page("ja", kit) });
