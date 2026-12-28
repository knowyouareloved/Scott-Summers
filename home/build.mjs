// Writes the pages that need no JavaScript: index.html (English), home/ja.html, home/play.html, home/play.ja.html and
// 404.html, home/shape.html and home/shape.ja.html, and the pages of trace/, machine/, company/, sky/, tide/ and warehouse/. One template, two languages, and every figure that can be counted is counted from a committed file.
//
//   node home/build.mjs            write them
//   node home/build.mjs --check    fail if a committed page is not what this script writes
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { readCases, minus } from "./game.js";
import { frame, roof, shapes } from "./plot.js";
import { WORDS, yearName, yen } from "./words.js";
import { TEXT, TOUR, LOCKED } from "./text.mjs";
import { pages as trace } from "./trace/page.mjs";
import { pages as machine } from "./machine/page.mjs";
import { pages as company, contest } from "./company/page.mjs";
import { voices, reach, grounds, distance } from "./company/contest.js";
import { ruler, MARK } from "./company/draw.js";
import { pages as sky, sky as stars, FIRST as LAST_YEAR, facts as SKY } from "./sky/page.mjs";
import { view, place, radius } from "./sky/sky.js";
import { pages as tide, tide as seasons, FIRST as SEASON, FIGURE, STILL } from "./tide/page.mjs";
import { picture } from "./tide/draw.js";
import { WORDS as WORDS_OF_TIDE } from "./tide/words.js";
import { pages as warehouse, here } from "./warehouse/page.mjs";

const at = (p) => new URL(`../${p}`, import.meta.url), json = (p) => JSON.parse(readFileSync(at(p), "utf8"));
/** Where GitHub Pages serves the repository. Only the 404 page and the absolute links a share needs know it. */
export const PREFIX = "/Scott-Summers/", SITE = "https://hiroyukisen.com" + PREFIX;
export const CODE = "https://github.com/knowyouareloved/Scott-Summers";
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'";

const game = readCases(json("home/cases.json")), annual = json("tokyo-comps/data/history/manifest.json").counts, inyear = json("tokyo-comps/data/inyear/manifest.json").counts;
export const FACTS = {
  companies: annual.companies, annual: annual.filings, inyear: inyear.documents.quarterly + inyear.documents.half_year,
  cases: game.rounds.length, scored: game.scored, standard: game.leftOut.filter((x) => x[2] === "standard").length, restated: game.leftOut.filter((x) => x[2] === "restated").length, rebased: game.leftOut.filter((x) => x[2] === "rebased").length,
  need: Math.round(game.need / 10) * 10, locked: contest.companies.length, stars: SKY.cases, figures: here.held[0], market: Object.values(here).reduce((n, [companies]) => n + companies, 0),
};
/** The still picture: the case in the middle of the list when it is ordered by how far the plain sum was off. */
export const TYPICAL = [...game.rounds].sort((a, b) => Math.abs(minus(a.sum, a.full)) - Math.abs(minus(b.sum, b.full)) || (a.id < b.id ? -1 : 1))[Math.floor(game.rounds.length / 2)];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const attrs = (o) => Object.entries(o).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
const still = (lang) => {
  const r = TYPICAL, w = WORDS[lang], f = frame(1000, 330, { x: 90, t: 14, b: 28 }, roof(r, r.full, r.high));
  return `<svg viewBox="0 0 1000 330" role="img"${attrs({ "aria-label": `${w.plot(r)} ${w.plotShown(r)}` })}>${shapes(f, r, { shown: true, w }).map(([tag, a, text]) => `<${tag}${attrs(a)}${text ? `>${esc(text)}</${tag}>` : "/>"}`).join("")}</svg>`;
};
/** Tokyo Comps takes its view from the address (tokyo-comps/src/url.js): a Japanese page opens it in Japanese. */
const comps = (lang, view = "") => { const parts = [view, lang === "ja" && "lang=ja"].filter(Boolean); return parts.length ? `#${parts.join("&")}` : ""; };
const ICON = "home/icon.svg";

const file = ([, en, ja], lang) => (lang === "ja" ? ja : en);
/** What a page of the tour offers at its end: the next one, and all of them with this one marked. */
function onward(lang, base, here) {
  const t = TEXT[lang].tour(FACTS), k = TOUR.findIndex(([id]) => id === here), next = TOUR[k + 1], [href, name, say] = next ? [base + file(next, lang), t.names[next[0]], t.says[next[0]]] : [`${base}tokyo-comps/${comps(lang, "at=record")}`, ...t.last];
  return `<nav class="onward wrap" id="pages" aria-labelledby="onward">
  <div class="next"><p>${t.next}</p><p class="name"><a href="${href}">${name}</a></p><p>${say}</p></div>
  <div><h2 id="onward">${t.title}</h2>
    <ol>${TOUR.map((x) => `<li><a href="${base}${file(x, lang)}"${x[0] === here ? ' aria-current="page"' : ""}>${t.names[x[0]]}</a></li>`).join("")}</ol></div>
</nav>
`;
}

/** base: the way back to the root of the site from this page. css: a page's own stylesheets, after home.css. A page of the tour carries its name at the top
 *  and the way on at its end; the front page has the sentence about the project and pictures instead. */
function shell({ lang, base, path, other, title, about, main, script, cls, css = [] }) {
  const t = TEXT[lang], url = SITE + path, here = TOUR.find((x) => file(x, lang) === path)?.[0], share = ["sky", "company", "tide"].includes(here) ? `share-${here}` : "share";
  return `<!DOCTYPE html>
<!-- Written by home/build.mjs from home/text.mjs: change those, not this file. -->
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- Everything comes from this site: no fonts, scripts, pictures or trackers from anyone else. -->
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<meta name="theme-color" content="#ffd23f">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Scott Summers">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(about)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}home/${share}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(share === "share" ? t.shareAlt : t.tour(FACTS).says[here])}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="${lang}" href="${url}">
<link rel="alternate" hreflang="${lang === "en" ? "ja" : "en"}" href="${SITE}${other}">
<link rel="icon" href="${base}${ICON}" type="image/svg+xml">
<script src="${base}home/js.js"></script>
<link rel="preload" href="${base}tokyo-comps/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}home/home.css">${css.map((f) => `\n<link rel="stylesheet" href="${base}home/${f}">`).join("")}
<script type="module" src="${base}home/${script}"></script>
</head>
<body class="${cls}">
<a class="skip" href="#main">${esc(t.skip)}</a>
<header class="top">
  <p class="maker"><a href="https://hiroyukisen.com/projects/" hreflang="en"><span aria-hidden="true">←</span> <svg width="12" height="12" viewBox="0 0 13 13" aria-hidden="true"><path fill="currentColor" d="M0 0h3v13H0zM10 0h3v13h-3z"/><path fill="#a35300" d="M4.5 4h4v4h-4z"/></svg> hiroyuki sen</a></p>
  <p class="brand"><a href="${lang === "ja" ? `${base}home/ja.html` : base || "./"}"${path === "" || path === "home/ja.html" ? ' aria-current="page"' : ""}>Scott Summers</a></p>
  <p class="tagline">${here ? t.tour(FACTS).names[here] : t.tagline}</p>
  <nav aria-label="${esc(t.nav)}">
    <a href="${base}spendscape/">Spendscape</a>
    <a href="${base}tokyo-comps/${comps(lang)}">Tokyo Comps</a>
    <a href="#pages">${esc(t.all)}</a>
  </nav>
  <p class="lang"><a href="${base}${other || (base ? "" : "./")}" lang="${lang === "en" ? "ja" : "en"}" hreflang="${lang === "en" ? "ja" : "en"}">${lang === "en" ? "日本語" : "English"}</a></p>
</header>
<main id="main" tabindex="-1">
${main}
</main>
${here ? onward(lang, base, here) : ""}<footer>
  ${t.foot.map((p) => `<p>${p}</p>`).join("\n  ")}
</footer>
</body>
</html>
`;
}

// ---------- the shape of a year ----------
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
/** home/shape.json with what the page says about each company, the emptiest first half first. */
export const SHAPES = json("home/shape.json").companies.map((c) => {
  const half = c.half.map(([, v]) => v), last = c.half.at(-1)[0];
  return { ...c, years: half.length, mean: mean(half), low: Math.min(...half), high: Math.max(...half), spread: Math.max(...half) - Math.min(...half), ends: +last.slice(5, 7), from: c.half[0][0].slice(0, 4), to: last.slice(0, 4), index: 0 };
}).sort((a, b) => a.mean - b.mean || (a.code < b.code ? -1 : 1));
const middle = (v) => { const s = [...v].sort((a, b) => a - b), k = s.length / 2; return s.length % 2 ? s[Math.floor(k)] : (s[k - 1] + s[k]) / 2; };
const month = (m, lang) => (lang === "ja" ? `${m}月` : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]);
/** Four quarters as bars on the two grounds; the dashes are an even year, 25 each. Two halves where the quarters are not known. */
function bars(c, W, H, label) {
  const parts = c.quarters ?? [c.mean / 2, 50 - c.mean / 2], w = W / parts.length, y = (v) => H - (v / 44) * H, gap = w * 0.16;
  return `<svg class="bars" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}"><path class="ground" d="M0 0h${W / 2}v${H}H0z"/>${parts.map((v, i) => `<path class="${i < parts.length / 2 ? "l" : "r"}" d="M${(i * w + gap).toFixed(1)} ${H}V${y(v).toFixed(1)}h${(w - 2 * gap).toFixed(1)}V${H}z"/>`).join("")}<path class="even l" d="M0 ${y(25).toFixed(1)}h${W / 2}"/><path class="even r" d="M${W / 2} ${y(25).toFixed(1)}h${W / 2}"/></svg>`;
}
const dots = (c) => `<svg class="dots" viewBox="0 0 240 16" aria-hidden="true"><path class="axis" d="M0 8h240M${((50 - 25) / 57 * 240).toFixed(1)} 2v12"/>${c.half.map(([, v]) => `<circle cx="${(((v - 25) / 57) * 240).toFixed(1)}" cy="8" r="4"/>`).join("")}</svg>`;

function shape(lang) {
  const base = "../", doc = (p) => `${CODE}/blob/main/${p}`, first = SHAPES[0], t = TEXT[lang].shape({ ...FACTS, n: SHAPES.length, first: { name: first[lang], half: first.mean.toFixed(0), q: first.quarters }, middle: middle(SHAPES.map((c) => c.spread)).toFixed(1), under: SHAPES.filter((c) => c.mean < 50).length });
  const sectors = [...new Map(SHAPES.map((c) => [c.sector[0], c.sector[lang === "ja" ? 2 : 1]]))].sort((a, b) => (a[1] < b[1] ? -1 : 1));
  const begins = (c) => month((c.ends % 12) + 1, lang), card = (c) => `<li data-k="${esc(`${c.en} ${c.ja} ${c.code}`.toLowerCase())}" data-sector="${c.sector[0]}" data-spread="${c.spread.toFixed(1)}">
    <h3>${esc(c[lang])}</h3>
    ${bars(c, 240, 84, c.quarters ? t.label(c.quarters) : t.labelHalf(c.mean.toFixed(1)))}
    <p class="ends"><span>${begins(c)}</span><span>${month(c.ends, lang)}</span></p>
    <p><b>${t.done(c.mean.toFixed(1))}</b>${lang === "ja" ? "" : " "}${t.range(c.low.toFixed(1), c.high.toFixed(1), c.years)}</p>
    ${dots(c)}${c.quarters ? "" : `<p class="small">${t.noQuarters}</p>`}
  </li>`;
  const main = `<section class="split example">
  <h1><span>${t.h1}</span></h1>
  <div class="about"><p>${t.lead}</p></div>
  <div class="clue"><p class="who">${esc(first[lang])}</p><p>${t.example}</p></div>
  <div class="field">${bars(first, 1000, 330, t.label(first.quarters))}</div>
  <ol class="quarters">${first.quarters.map((v, i) => `<li><b>${v.toFixed(1)}%</b> ${month(((first.ends + 3 * i) % 12) + 1, lang)}${lang === "ja" ? "〜" : " to "}${month(((first.ends + 3 * i + 2) % 12) + 1, lang)}</li>`).join("")}</ol>
  <div class="foot"><p class="how">${t.read}</p><p class="how">${t.dots}</p></div>
</section>
<section class="why wrap">
  <h2>${t.why}</h2>
  <div class="cols"><div>${t.whyText.map((p) => `<p>${p}</p>`).join("")}</div><div>${t.limits.map((p) => `<p>${p}</p>`).join("")}
    ${more([[doc("tokyo-comps/docs/NOWCAST.md"), t.paper]])}</div></div>
</section>
<section class="every wrap">
  <h2>${t.all}</h2>
  <form id="find" hidden>
    <label>${t.search} <input type="search" id="q" autocomplete="off"></label>
    <label>${t.sector} <select id="sector"><option value="">${t.everySector}</option>${sectors.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></label>
    <label>${t.order} <select id="order"><option value="">${t.byHalf}</option><option value="steady">${t.bySteady}</option><option value="wild">${t.byWild}</option></select></label>
  </form>
  <p id="count" role="status" data-some="${esc(t.count)}" data-none="${esc(t.none)}"></p>
  <ul class="shapes" id="shapes">
  ${SHAPES.map(card).join("\n  ")}
  </ul>
  <p><button type="button" class="go" id="all" hidden>${t.showAll}</button></p>
</section>`;
  return shell({ lang, base, path: lang === "ja" ? "home/shape.ja.html" : "home/shape.html", other: lang === "ja" ? "home/shape.html" : "home/shape.ja.html", title: t.title, about: t.about, main, script: "shape-page.js", cls: "shape" });
}

const more = (links) => `<p class="more">${links.map(([href, text]) => `<a href="${href}">${text}</a>`).join("\n      ")}</p>`;

function front(lang) {
  const base = lang === "ja" ? "../" : "", t = TEXT[lang].front({ ...FACTS, base }), doc = (p) => `${CODE}/blob/main/${p}`, r = TYPICAL, w = WORDS[lang], tour = TEXT[lang].tour(FACTS);
  const way = (id) => base + file(TOUR.find((x) => x[0] === id), lang), seen = (id, cls, picture) => `<article class="${cls}">
      ${picture()}
      <h3><a href="${way(id)}">${tour.names[id]}</a></h3>
      <p>${tour.says[id]}</p>
    </article>`;
  const main = `<section class="split hero" id="game" data-shown>
  <h1><span>${t.h1[0]}</span> <span>${t.h1[1]}</span></h1>
  <div class="about">
    <p>${t.lead}</p>
    ${more([[`${base}spendscape/`, t.openSpend], [`${base}tokyo-comps/${comps(lang)}`, t.openTokyo]])}
  </div>
  <div class="clue" data-g="clue">
    <p class="who">${esc(r.name[lang])} <small>${esc(w.ended(yearName(r.fyEnd, lang)))}</small></p>
    <p class="ask">${esc(w.at(r.full.toFixed(1)))}</p>
    <p>${esc(w.was(yen(r.yen.lastFull, lang), yen(r.yen.full, lang)))}${lang === "ja" ? "" : " "}${esc(t.still(r))}</p>
  </div>
  <div class="field" data-g="plot">${still(lang)}</div>
  <div class="foot" data-g="foot"><p class="how wide">${t.stillHow}</p></div>
</section>

<section class="doors" aria-label="${esc(t.doors)}">
  <article class="spend">
    ${ridges()}
    <h2>Spendscape</h2>
    <p>${t.spend}</p>
    ${more([[`${base}spendscape/`, t.openSpend], [`${base}spendscape/?demo=tokyo`, t.demo]])}
  </article>
  <article class="tokyo">
    ${pitch()}
    <h2>Tokyo Comps</h2>
    <p>${t.tokyo}</p>
    ${more([[`${base}tokyo-comps/${comps(lang)}`, t.openTokyo], [`${base}tokyo-comps/${comps(lang, "7203")}`, t.toyota]])}
  </article>
</section>

<section class="found wrap" aria-labelledby="found">
  <h2 id="found">${t.found}</h2>
  <div class="cols">
    <div><p>${t.foundHow}</p>
      <table><caption>${t.tests}</caption>
        <thead><tr>${t.heads.map((x) => `<th scope="col">${x}</th>`).join("")}</tr></thead>
        <tbody>${t.rows.map(([a, ...b]) => `<tr><th scope="row">${a}</th>${b.map((x, k) => `<td data-head="${t.heads[k + 1]}${lang === "ja" ? "：" : ": "}">${x}</td>`).join("")}</tr>`).join("")}</tbody>
      </table></div>
    <div>${t.foundSo.map((p) => `<p>${p}</p>`).join("")}
    ${more([[doc("tokyo-comps/docs/RESEARCH.md"), t.paper1], [doc("tokyo-comps/docs/NOWCAST.md"), t.paper2]])}</div>
  </div>
</section>

<section class="look" id="pages" aria-labelledby="look">
  <h2 class="wrap" id="look">${t.look}</h2>
  <div class="glimpses">
    ${seen("sky", "night", skyGlimpse)}
    ${seen("company", "closer", rulerGlimpse)}
    ${seen("tide", "tide", tideGlimpse)}
  </div>
  <ul class="wrap rest">${["warehouse", "play", "shape", "machine", "trace"].map((id) => `<li><h3><a href="${way(id)}">${tour.names[id]}</a></h3><p>${tour.says[id]}</p></li>`).join("")}</ul>
</section>

<section class="record wrap" aria-labelledby="record">
  <h2 id="record">${t.record}</h2>
  <div class="cols"><div>${t.recordWhy.map((p) => `<p>${p}</p>`).join("")}
    ${LOCKED ? more([[`${base}tokyo-comps/${comps(lang, "at=record")}`, t.recordSee], [doc("tokyo-comps/docs/ARENA.md"), t.recordRule]]) : ""}</div>
  <ol class="when">${t.when.map(([a, b], i) => `<li${LOCKED && !i ? ' class="done"' : ""}><b>${a}</b> ${b}</li>`).join("")}</ol></div>
</section>

<section class="built wrap" aria-labelledby="built">
  <h2 id="built">${t.built}</h2>
  <dl>${t.how.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>
  ${more([[CODE, t.code], [doc("README.md"), t.readme]])}
</section>`;
  return shell({ lang, base, path: lang === "ja" ? "home/ja.html" : "", other: lang === "ja" ? "" : "home/ja.html", title: t.title, about: t.about, main, script: "front-page.js", cls: "front" });
}

function play(lang) {
  const t = TEXT[lang].game(FACTS), base = "../", doc = (p) => `${CODE}/blob/main/${p}`;
  const main = `<section class="split" id="game">
  <h1><span>${t.h1}</span></h1>
  <div class="about">
    <p>${t.lead}</p>
    <div class="bar" data-g="bar"></div>
  </div>
  <div class="clue" data-g="clue"></div>
  <div class="field" data-g="plot"></div>
  <div class="foot" data-g="foot"><noscript><p>${t.noscript}</p></noscript></div>
</section>
<section class="rules wrap">
  <h2>${t.rules}</h2>
  <dl>${t.rule.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>
  ${more([[doc("tokyo-comps/docs/NOWCAST.md"), t.paper], [doc("home/README.md"), t.data]])}
</section>`;
  return shell({ lang, base, path: lang === "ja" ? "home/play.ja.html" : "home/play.html", other: lang === "ja" ? "home/play.html" : "home/play.ja.html", title: t.title, about: t.about, main, script: "game-page.js", cls: "play" });
}

/** Served at whatever address failed, at any depth, so nothing in it can be relative. */
function lost() {
  const P = PREFIX, e = TEXT.en.lost, j = TEXT.ja.lost;
  return `<!DOCTYPE html>
<!-- Written by home/build.mjs. GitHub Pages answers any missing address with it, so its links start at ${P} -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<title>${esc(e.title)}</title>
<link rel="icon" href="${P}${ICON}" type="image/svg+xml">
<link rel="stylesheet" href="${P}home/home.css">
</head>
<body class="lost">
<main class="split">
  <h1><span>${e.h1[0]}</span> <span>${e.h1[1]}</span></h1>
  <div class="about"><p>${e.say}</p></div>
  <div class="clue"><p lang="ja">${j.say}</p></div>
  <nav class="foot" aria-label="${esc(e.nav)}"><a href="${P}">Scott Summers</a> <a href="${P}spendscape/">Spendscape</a> <a href="${P}tokyo-comps/">Tokyo Comps</a> <a href="${P}home/play.html">${esc(TEXT.en.play)}</a> <a href="${P}#pages">${esc(TEXT.en.all)}</a> <a href="${P}home/ja.html" lang="ja">日本語</a></nav>
</main>
</body>
</html>
`;
}

// ---------- two ornaments, in the manner of the two apps; they show no data ----------
/** Spendscape draws a year as ridges, one a month. */
function ridges() {
  const rows = Array.from({ length: 7 }, (_, k) => {
    const y = 40 + k * 24, pts = Array.from({ length: 49 }, (_, i) => { const x = i / 48, peak = (c, s, a) => a * Math.exp(-(((x - c) / s) ** 2)); return [x * 640, y + 40 - peak(0.07 + 0.012 * k, 0.05, 56 - 3 * k) - peak(0.3 + 0.05 * (k % 3), 0.09, 14 + 5 * ((k * 5) % 4)) - peak(0.62 + 0.03 * ((k * 2) % 5), 0.07, 12 + 6 * ((k * 3) % 4)) - peak(0.9, 0.05, 8 + 4 * (k % 4))]; });
    return `<path d="M0 ${y + 40}${pts.map(([x, v]) => `L${x.toFixed(0)} ${v.toFixed(1)}`).join("")}L640 ${y + 40}z"/>`;
  });
  return `<svg class="ornament" viewBox="0 0 640 230" preserveAspectRatio="none" aria-hidden="true">${rows.join("")}</svg>`;
}
/** Tokyo Comps draws a football field: what peers pay as marks and bars, the price today as the yellow line. */
function pitch() {
  const rows = [[120, 210, 330, 400, 470], [200, 260, 360, 430, 560], [90, 180, 300, 390, 420], [230, 310, 380, 500, 590]];
  return `<svg class="ornament" viewBox="0 0 640 230" preserveAspectRatio="none" aria-hidden="true">${rows.map((xs, k) => { const y = 38 + k * 52; return `<path class="all" d="M${xs[0]} ${y}H${xs[4]}"/><path class="mid50" d="M${xs[1]} ${y}H${xs[3]}"/><path class="mid" d="M${xs[2]} ${y - 17}V${y + 17}"/>`; }).join("")}<path class="now" d="M345 0V230"/></svg>`;
}

/** Three small pictures that do show data: a finished year's sky, one company's locked forecasts on the ruler, a season of reports. No words in them: the text beside says it. */
export function skyGlimpse() {
  const W = 640, H = 260, all = stars.years[LAST_YEAR], v = view(W, H, { left: 24, right: 24, top: 20, bottom: 20 }, { x: 0.04, y: 0.045, zoom: 1.7 });
  const seen = all.map((s) => ({ s, p: place(s, v) })).filter(({ p }) => !p.out);
  return `<svg class="glimpse" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path class="as-begun" d="M${v.X(-1).toFixed(0)} ${v.Y(-1).toFixed(0)}L${v.X(1).toFixed(0)} ${v.Y(1).toFixed(0)}"/>${seen.map(({ s, p }) => `<circle cx="${p.px.toFixed(0)}" cy="${p.py.toFixed(0)}" r="${radius(s.size, all.length).toFixed(1)}"/>`).join("")}</svg>`;
}
/** Always the same company: a refresh that brings outcomes may write the pages of the contest, and no other page may change with them. */
const ASKED = "7203";
export function rulerGlimpse() {
  const W = 640, H = 260, x = W / 2, list = voices(contest.companies.find((c) => c.code === ASKED).R), range = reach(list), ys = Object.fromEntries(list.map((v, i) => [v.id, (H * (i + 0.5)) / list.length])), lit = [list[0].id], end = list[0].at + (range[1] - range[0]) * 0.12;
  const d = ruler({ W, H, x, narrow: false, range, list, ys, cut: grounds(list, range, distance), lit, end, labels: [], hide: false }), step = H / list.length;
  const tag = ([name, a]) => `<${name}${attrs(a)}/>`, rows = list.map((v, i) => `<path class="row${i ? "" : " lit"}" d="M0 ${(i * step).toFixed(1)}h${x}v${step.toFixed(1)}H0z"/><g class="mark${i ? "" : " lit"}">${tag(MARK[v.id](x - 40, +ys[v.id].toFixed(1), 9))}</g>`).join("");
  return `<svg class="glimpse" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${rows}${d.shapes.map(tag).join("")}<circle class="held-end" cx="${d.at.toFixed(1)}" cy="${d.Y(end).toFixed(1)}" r="15"/></svg>`;
}
/** The page's own picture of its first season on 31 December, without its words. */
export function tideGlimpse() {
  const W = 1280, H = 270, target = seasons.targets[FIGURE], p = picture({ W, H, edge: 24, s: target.years[SEASON], target: FIGURE, way: target.way, day: STILL, w: WORDS_OF_TIDE.en });
  return `<svg class="glimpse" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${p.shapes.filter(([name]) => name !== "text").map(([name, a]) => `<${name}${attrs(a)}/>`).join("")}<circle class="held-end" cx="${p.x.toFixed(1)}" cy="${p.y}" r="15"/></svg>`;
}

/** What a page in a folder of its own is given (home/trace/page.mjs): it imports nothing from here, so there is no circle. */
export const KIT = { shell, esc, more, json, CODE, FACTS };
export const PAGES = { "index.html": () => front("en"), "home/ja.html": () => front("ja"), "home/play.html": () => play("en"), "home/play.ja.html": () => play("ja"), "home/shape.html": () => shape("en"), "home/shape.ja.html": () => shape("ja"), "404.html": lost, ...trace(KIT), ...machine(KIT), ...company(KIT), ...sky(KIT), ...tide(KIT), ...warehouse(KIT) };

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").at(-1))) {
  const check = process.argv.includes("--check"), stale = [];
  for (const [path, make] of Object.entries(PAGES)) {
    const made = make();
    if (!check) writeFileSync(at(path), made);
    else if (!existsSync(at(path)) || readFileSync(at(path), "utf8") !== made) stale.push(path);
  }
  if (stale.length) { console.error(`not what home/build.mjs writes: ${stale.join(", ")}`); process.exit(1); }
  console.log(check ? "the pages are what home/build.mjs writes" : `wrote ${Object.keys(PAGES).join(", ")}`);
}
