// How old the figures are, what the automatic checks said, and every note about
// how a number was read. Said out loud, not tucked away.
import { isNum } from "../valuation.js";
import { describeFlags } from "../flags.js";
import { monthsBetween } from "../i18n.js";
import { h } from "./dom.js";

export function trust(ctx) {
  const { L, state, code } = ctx;
  const codes = [code, ...state.peers].filter((c) => ctx.company(c));
  const age = (c) => monthsBetween(ctx.company(c).fiscal_year_end, ctx.target.market?.price_date);
  const ages = codes.map(age).filter(isNum), max = Math.max(12, ...ages);
  const lo = Math.min(...ages), hi = Math.max(...ages);
  const gaaps = Object.entries(codes.reduce((n, c) => { const g = ctx.company(c).accounting || "?"; n[g] = (n[g] || 0) + 1; return n; }, {}));
  const quality = state.quality?.companies;
  const tally = quality ? codes.flatMap((c) => quality[c]?.checks || []).filter((k) => k.status !== "skip") : [];

  return h("section", { class: "wrap", "aria-labelledby": "tr-h" },
    h("h2", { id: "tr-h" }, L("tr_title")),
    ages.length > 0 && h("p", null, L(lo === hi ? "tr_age_one" : "tr_age", { date: ctx.date(ctx.target.market?.price_date), min: lo, max: hi }), " ",
      gaaps.length > 1 && L("tr_gaap", { list: gaaps.map(([g, n]) => `${gaapName(g, ctx.lang)} ${n}`).join(ctx.lang === "ja" ? "、" : ", ") }), " ",
      tally.length > 0 && L("q_summary", { passed: tally.filter((k) => k.status === "pass").length, checked: tally.length })),
    h("div", { class: "ages" }, codes.map((c) => person(ctx, c, age(c), max, quality?.[c]))));
}

export const gaapName = (g, lang) => ({ JGAAP: lang === "ja" ? "日本基準" : "Japanese GAAP", USGAAP: lang === "ja" ? "米国基準" : "US GAAP" }[g] || g);

function person(ctx, code, months, max, quality) {
  const { L } = ctx, c = ctx.company(code);
  const { notes, tech } = describeFlags(c.flags, ctx.lang);
  const failed = (quality?.checks || []).filter((k) => k.status === "warn" || k.status === "error").map((k) => [k[ctx.lang] || k.en, k.note?.[ctx.lang] || k.note?.en].filter(Boolean).join(" ")).filter(Boolean);
  const all = [...failed, ...notes], n = all.length + tech.length;
  return h("details", { class: `age${code === ctx.code ? " this" : ""}`, "data-k": `age-${code}`, open: code === ctx.code && all.length > 0 },
    h("summary", null,
      h("span", { class: "co" }, ctx.name(code)),
      h("span", { class: "age-bar" }, isNum(months) && h("i", { "aria-hidden": "true", css: { width: `${(months / max) * 100}%` } }), h("span", null, isNum(months) ? L("tr_months", { n: months }) : "—")),
      h("span", { class: "age-n" }, quality?.verdict ? `${L(`q_${quality.verdict}`)}${ctx.lang === "ja" ? "、" : ", "}` : "", n === 0 ? `${L("th_notes")}: ${L("no_notes")}` : n === 1 ? L("notes_1") : L("notes_n", { n }))),
    h("div", { class: "age-more" },
      h("p", null, `${L("col_fy")}: ${ctx.date(c.fiscal_year_end)}`, h("br"), `${L("th_filed")}: ${ctx.date(c.filing_date)}`, h("br"), `${L("col_acct")}: ${gaapName(c.accounting || "—", ctx.lang)}`),
      all.length > 0 && h("ul", null, all.map((x) => h("li", null, x))),
      tech.length > 0 && h("div", null, h("p", { class: "muted" }, `${L("tech_notes")}:`), h("ul", { class: "muted" }, tech.map((x) => h("li", null, x))))));
}
