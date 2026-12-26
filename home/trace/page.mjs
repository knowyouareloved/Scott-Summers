// Writes home/trace/index.html and ja.html: the first walk, the choice, and the health of the whole. Called by
// home/build.mjs, which gives it the site's frame (kit); so nothing here is imported from there.
import { openCompany, PERIODS, PANEL_DAY, address } from "./records.js";
import { stations, subject, tale, forms, flat, long } from "./walk.js";
import { WORDS } from "./words.js";
import { PAGE } from "./text.mjs";

const N = (v) => v.toLocaleString("en-US");
/** Reads what the page counts and shows; every number of the last part is counted here from a committed file. */
export function facts(json) {
  const T = "tokyo-comps/data/", annual = json(`${T}history/manifest.json`).counts, inyear = json(`${T}inyear/manifest.json`).counts, run = json(`${T}inyear/run_report.json`), checks = json(`${T}inyear/checks.json`), read = json(`${T}inyear/reviewed.json`);
  const index = json("home/shape.json").companies.map((c) => ({ code: c.code, en: c.en, ja: c.ja, sector: c.sector }));
  const listed = Object.values(json(`${T}inyear/filings.json`).filings), profit = checks.operating_income.by_cohort;
  return { annual: annual.filings, inyear: inyear.documents.quarterly + inyear.documents.half_year, companies: annual.companies, rowsAnnual: annual.facts, rowsInyear: inyear.facts, states: run.periods, years: run.companies, checks: checks.counts, findings: checks.findings,
    read: Object.keys(read).length - 1, byFiler: listed.filter((r) => r.matched_by).length, corrections: listed.filter((r) => r.doc_type === "150" || r.doc_type === "170").length, profit: [profit["2017"].H1, profit["2025"].H1], index, total: Object.values(run.periods).reduce((a, b) => a + b, 0) };
}

/** Every report that could exist, one mark each: a line for a company, time from left to right. */
export function picture(f, label) {
  const from = Date.UTC(2016, 3, 1), to = Date.UTC(2027, 3, 1), W = 1100 /* eleven years, a hundred each */, step = 3, order = Object.keys(f.years).sort((a, b) => (end(a) - end(b)) || (a < b ? -1 : 1));
  function end(code) { return +Object.keys(f.years[code].years).at(-1).slice(5, 7); }
  const marks = { have: "", miss: "" };
  let n = 0;
  order.forEach((code, i) => { for (const [fye, states] of Object.entries(f.years[code].years)) for (const [period, state] of Object.entries(states)) {
    n += 1;
    const months = { Q1: 9, H1: 6, Q3: 3 }[period] ?? 0, [y, m] = fye.split("-").map(Number), x = ((Date.UTC(y, m - months, 0) - from) / (to - from)) * W, kind = { held: "have", not_found: "miss" }[state];
    if (kind && x > -8) marks[kind] += `M${x.toFixed(1)} ${i * step + 1}h8`;
  } });
  const H = order.length * step, years = Array.from({ length: 11 }, (_, k) => 2017 + k).filter((y) => y < 2027).map((y) => { const x = ((Date.UTC(y, 0, 1) - from) / (to - from)) * W; return `<path class="tick" d="M${x.toFixed(1)} 0V${H}"/>`; }).join("");
  return { n, svg: `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${label}">${years}<path class="have" d="${marks.have}"/><path class="miss" d="${marks.miss}"/></svg><ol class="years" aria-hidden="true">${Array.from({ length: 10 }, (_, k) => `<li>${2017 + k}</li>`).join("")}</ol>` };
}

export function pages({ shell, esc, more, json, CODE }) {
  const open = (code) => openCompany(json(`home/trace/data/${code}.json`)), walks = json("home/trace/walks.json"), F = facts(json);
  const text = (node) => {
    if (node === null || node === undefined || node === false) return "";
    if (typeof node === "string" || typeof node === "number") return esc(node);
    const [tag, attrs, ...kids] = node, at = Object.entries(attrs ?? {}).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
    return tag === "wbr" ? "<wbr>" : `<${tag}${at}>${kids.map(text).join("")}</${tag}>`;
  };
  const html = (node) => flat(node).map(text).join("");

  function page(lang) {
    const w = WORDS[lang], t = PAGE[lang](F), first = walks[0], s = { code: first.code, fye: first.fye, period: first.period, metric: first.metric }, co = open(s.code), me = subject(co, s, lang), ja = lang === "ja";
    const way = stations(co, s, { lang, code: CODE, story: first }), sectors = [...new Map(F.index.map((c) => [c.sector[0], c.sector[ja ? 2 : 1]]))].sort((a, b) => (a[1] < b[1] ? -1 : 1));
    const years = [...new Set([...co.figures.values()].map((f) => f.fye))].sort().reverse(), pic = picture(F, esc(t.pictureLabel));
    if (pic.n !== F.total) throw new Error("the picture leaves reports out");
    const walk = (x) => `<li><a href="#${address(x)}" data-walk="${x.id}"${x === first ? ' aria-current="true"' : ""}><b>${esc(w.walks[x.id].name)}</b> <span>${esc(open(x.code).name[lang])}</span></a></li>`;
    const main = `<section class="split start">
  <h1><span>${t.h1}</span></h1>
  <div class="about"><p>${t.lead}</p>
    <ol class="forms" id="forms" aria-label="${esc(w.formsLabel)}">${forms(way, w).map(html).join("")}</ol></div>
  <div class="clue" id="choice">
    <h2 class="small-h">${t.examples}</h2>
    <ul class="walks">${walks.map(walk).join("")}</ul>
    <noscript><p>${t.noscript}</p></noscript>
    <form id="pick" hidden>
      <h2 class="small-h">${t.any}</h2>
      <label>${t.company} <select id="p-code">${sectors.map(([k, v]) => `<optgroup label="${esc(v)}">${F.index.filter((c) => c.sector[0] === k).map((c) => `<option value="${c.code}"${c.code === s.code ? " selected" : ""}>${esc(c[lang])} (${c.code})</option>`).join("")}</optgroup>`).join("")}</select></label>
      <label>${t.year} <select id="p-fye">${years.map((y) => `<option value="${y}"${y === s.fye ? " selected" : ""}>${esc(w.day(y))}</option>`).join("")}</select></label>
      <label>${t.period} <select id="p-period">${PERIODS.map((p) => `<option value="${p}"${p === s.period ? " selected" : ""}>${esc(w.periods[p])}</option>`).join("")}</select></label>
      <label>${t.figure} <select id="p-metric">${["R", "O"].map((m) => `<option value="${m}"${m === s.metric ? " selected" : ""}>${esc(w.metric[m])}</option>`).join("")}</select></label>
    </form>
  </div>
</section>
<p id="going" class="vh" role="status"></p>
<section class="way" id="way" aria-label="${esc(w.stationsLabel)}" data-code="${CODE}" data-root="../../">
  <div class="held" id="held">
    <p class="whose"><b data-h="who">${esc(me.who)}</b> <span data-h="what">${esc(me.what)}</span></p>
    <p class="big" data-h="big" data-long="${long(way[0].held.big)}">${esc(way[0].held.big)}</p>
    <p class="small-n" data-h="small">${esc(way[0].held.small)}</p>
    <ol class="stops" id="stops">${way.map((x, i) => `<li><a href="#s-${x.id}"${i ? "" : ' aria-current="step"'}>${esc(w.names[x.id])}</a></li>`).join("")}</ol>
    <p class="onward"><button type="button" class="go" id="next" hidden>${esc(w.next)}${esc(w.names[way[1].id])}</button></p>
  </div>
  <div class="stations" id="stations">
    ${html(tale(first, { lang, code: CODE }))}
    ${way.map((x) => `<section class="station" id="s-${x.id}" tabindex="-1"><p class="hand">${esc(w.hand)}: <b>${esc(x.held.big)}</b> ${esc(x.held.small)}</p>${x.body.map(html).join("")}</section>`).join("\n    ")}
  </div>
</section>
<section class="health wrap" aria-labelledby="health">
  <h2 id="health">${t.health}</h2>
  <p class="intro">${t.healthLead}</p>
  <figure class="all"><div class="ground">${pic.svg}</div><figcaption>${t.pictureSays}</figcaption></figure>
  <div class="cols"><div><h3>${t.missing}</h3><table><thead><tr><th scope="col">${t.stateHeads[0]}</th><th scope="col" class="n">${t.stateHeads[1]}</th></tr></thead><tbody>${t.states.map(([k, say]) => `<tr><th scope="row">${say}</th><td class="n">${N(F.states[k])}</td></tr>`).join("")}</tbody></table></div>
  <div><h3>${t.self}</h3><table class="self"><thead><tr>${t.checkHeads.map((x, i) => `<th scope="col"${i ? ' class="n"' : ""}>${x}</th>`).join("")}</tr></thead><tbody>${t.checks.map(([say, ...v]) => `<tr><th scope="row">${say}</th>${v.map((x, i) => `<td class="n" data-h="${t.checkHeads[i + 1]}">${N(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>${t.checksSay.map((p) => `<p>${p}</p>`).join("")}</div></div>
</section>
<section class="faults wrap" aria-labelledby="faults">
  <h2 id="faults">${t.faults}</h2>
  <p class="intro">${t.faultsLead}</p>
  <dl>${t.fault.map(([what, how, commit, to]) => `<div><dt>${what}</dt><dd>${how} <a href="${CODE}/commit/${commit}"><code>${commit}</code></a>${to ? `, <a href="#${to[0]}">${to[1]}</a>` : ""}</dd></div>`).join("")}</dl>
  <h3>${t.still}</h3>
  ${t.stillText.map((p) => `<p>${p}</p>`).join("")}
  ${more([[`${CODE}/blob/main/tokyo-comps/data/INYEAR.md`, t.panelDoc], [`${CODE}/blob/main/docs/DATA-ROUTE.md`, t.routeDoc], [`${CODE}/blob/main/home/tools/trace.py`, t.madeBy]])}
</section>`;
    return shell({ lang, base: "../../", path: ja ? "home/trace/ja.html" : "home/trace/", other: ja ? "home/trace/" : "home/trace/ja.html", title: t.title, about: t.about, main, script: "trace/page.js", cls: "trace", css: ["trace/trace.css"] });
  }
  return { "home/trace/index.html": () => page("en"), "home/trace/ja.html": () => page("ja") };
}
export { PANEL_DAY };
