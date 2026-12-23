// Draws share.png with the site's own chart. See tools/share.html.
import { makeContext } from "../src/view/context.js";
import { chart } from "../src/view/field.js";
import { fieldRows, fieldScale } from "../src/fieldmodel.js";
import { hasNumbers } from "../src/trace.js";
import { h } from "../src/view/dom.js";

const [universe, comps] = await Promise.all(["universe", "comps"].map((f) => fetch(`../data/${f}.json`).then((r) => r.json())));
const code = "9983", sector = Object.keys(universe.sectors).find((s) => code in universe.sectors[s].companies);
const index = Object.fromEntries(Object.values(universe.sectors).flatMap((s) => Object.entries(s.companies)));
const peers = Object.keys(universe.sectors[sector].companies).filter((c) => c !== code && hasNumbers(comps.companies[c]));
const ctx = makeContext({ lang: "en", code, sector, peers, defaults: peers, ev: "simple", universe, comps, index }, {});
const rows = fieldRows(ctx.target, ctx.peers).filter((r) => r.ok);
const { low_52w, high_52w, ...market } = ctx.target.market; // four rows are enough for a small picture
document.body.append(
  h("div", { class: "card-top" }, h("h1", null, ctx.L("h1", { name: ctx.short(code) })),
    h("p", null, h("b", null, "tokyo comps"), " ", h("span", { lang: "ja" }, "東京コンプス"), h("br"), ctx.L("prices_of", { date: ctx.date(market.price_date) }))),
  h("div", { class: "pitch" }, chart(ctx, rows, fieldScale(rows, market, 6), market)));
