// Writes data/static.html: the comps as one plain page that needs no JavaScript.
// It uses the same maths as the site (src/), so the two can't disagree.
//
//   node tools/static.mjs            after every rebuild of data/comps.json
//
// No dependencies. The same data always gives the same file.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { METHODS, isNum, stats, footballField, formatYenBig, formatPrice } from "../src/valuation.js";
import { valueOf, hasNumbers } from "../src/trace.js";
import { STRINGS, formatDate } from "../src/i18n.js";

const ROOT = new URL("../", import.meta.url);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const x = (v) => (isNum(v) ? `${v.toFixed(Math.abs(v) < 0.995 ? 2 : 1)}x` : "n/m");
const { en: E, ja: J } = STRINGS;
/** A heading in both languages. */
const both = (key) => esc(E[key]) + (J[key] === E[key] ? "" : ` <span lang="ja">${esc(J[key])}</span>`);

export function staticPage(universe, comps) {
  const sectors = Object.values(universe.sectors).map((sector) => {
    const list = Object.keys(sector.companies).map((c) => comps.companies[c]).filter(hasNumbers);
    if (!list.length) return "";
    const rows = list.map((c) => {
      const field = Object.fromEntries(footballField(c, list.filter((p) => p !== c)).map((r) => [r.method, r]));
      return `<tr><th scope="row"><a href="../#${esc(c.code)}">${esc(c.name_en)}</a> <span lang="ja">${esc(c.name_ja)}</span> ${esc(c.code)}</th>
<td>${esc(formatPrice(c.market?.price))}</td><td>${esc(formatYenBig(c.market?.market_cap))}</td><td>${esc(formatYenBig(c.market?.enterprise_value))}</td>${METHODS.map((m) => `<td>${x(c.multiples?.[m])}</td>`).join("")}<td>${isNum(valueOf(c, "roe")) ? `${(valueOf(c, "roe") * 100).toFixed(1)}%` : "n/m"}</td>${METHODS.map((m) => `<td>${field[m].ok ? esc(formatPrice(field[m].mid)) : "n/m"}</td>`).join("")}
<td>${esc(c.fiscal_year_end)}</td><td>${esc(c.doc_id)}</td></tr>`;
    });
    const middle = METHODS.map((m) => `<td>${x(stats(list.map((c) => c.multiples?.[m])).median)}</td>`).join("");
    return `<section class="wrap"><h2>${esc(sector.name_en)} <span lang="ja">${esc(sector.name_ja)}</span></h2>
<div class="scroll"><table><thead>
<tr><td></td><td colspan="3"></td><th colspan="4" scope="colgroup">${both("grp_multiples")}</th><td></td><th colspan="4" scope="colgroup">One share at the middle peer's multiple <span lang="ja">真ん中の比較会社の倍率で見た1株</span></th><td colspan="2"></td></tr>
<tr>${["col_company", "k_price", "col_mcap", "col_ev"].map((k) => `<th scope="col">${both(k)}</th>`).join("")}${METHODS.map((m) => `<th scope="col">${both(m)}</th>`).join("")}<th scope="col">ROE</th>${METHODS.map((m) => `<th scope="col">${both(m)}</th>`).join("")}<th scope="col">${both("col_fy")}</th><th scope="col">EDINET</th></tr>
</thead><tbody>
${rows.join("\n")}
<tr class="med"><th scope="row">${both("stat_median")}</th><td colspan="3"></td>${middle}<td colspan="7"></td></tr>
</tbody></table></div></section>`;
  });
  const dates = [...new Set(Object.values(comps.companies).map((c) => c.market?.price_date).filter(Boolean))].sort();
  const when = dates.at(-1);
  const list = (items) => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
  const defs = (items) => `<dl class="defs">${items.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>tokyo comps: the numbers as a plain page</title>
<meta name="robots" content="noindex">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="../styles.css">
</head>
<body class="plain-page">
<main>
<section class="wrap"><p><a href="../">tokyo comps</a> <a href="../" lang="ja">東京コンプス</a></p>
<h1>The comps as a plain page</h1>
<p>${esc(E.intro)} The ${esc(E.prices_of.replace("{date}", formatDate(when, "en")).replace("prices of", "prices are of"))}.</p>
<p lang="ja">${esc(J.intro)}${esc(J.prices_of.replace("{date}", formatDate(when, "ja")))}です。</p></section>
${sectors.filter(Boolean).join("\n")}
<section class="wrap two"><div><h2>${esc(E.me_title)}</h2>${defs(E.me_items)}</div><div><h2>${esc(E.lim_title)}</h2>${list(E.limits)}</div></section>
<section class="wrap two" lang="ja"><div><h2>${esc(J.me_title)}</h2>${defs(J.me_items)}</div><div><h2>${esc(J.lim_title)}</h2>${list(J.limits)}</div></section>
</main>
<footer class="foot wrap"><p>${esc(comps.source_note)}</p><p>${esc(E.foot_disclaimer)} <span lang="ja">${esc(J.foot_disclaimer)}</span></p></footer>
</body>
</html>
`;
}

const read = (f) => JSON.parse(readFileSync(new URL(f, ROOT), "utf8"));
export const build = () => staticPage(read("data/universe.json"), read("data/comps.json"));

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const html = build();
  writeFileSync(new URL("data/static.html", ROOT), html);
  console.log(`data/static.html: ${html.length} characters`);
}
