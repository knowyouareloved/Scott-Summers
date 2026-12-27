// On the record: the locked forecasts of the chosen company, one line per method on one scale, the day they
// were locked, the day the outcome is due, and what the test asks. src/record.js decides what may be shown.
import { TARGETS, recordView } from "../record.js";
import { due } from "../nowcast.js";
import { yen } from "../yen.js";
import { h, s } from "./dom.js";
import "../words-record.js";

const CODE = "https://github.com/knowyouareloved/Scott-Summers/blob/main/tokyo-comps/";
const today = (ctx) => ctx.state.today ?? new Date().toISOString().slice(0, 10);
const gap = (ctx) => (ctx.lang === "ja" ? "" : " ");
const nameOf = (ctx, e) => (ctx.lang === "ja" && typeof e.name_ja === "string" && e.name_ja ? e.name_ja : e.name_en);
const whatOf = (ctx, e) => { const w = ctx.lang === "ja" ? e.what_ja : e.what_en; return typeof w === "string" && w ? w : null; };
const why = (ctx, code) => { const key = `rc_why_${code}`, text = ctx.L(key); return text === key ? ctx.L("rc_why_other") : text; };

export function onrecord(ctx) {
  const { L } = ctx, v = recordView(ctx.state.record, ctx.code, today(ctx));
  const head = h("div", { class: "split-text" }, h("h2", { id: "rc-h" }, L("rc_title")), h("p", null, L("rc_sub")));
  const end = h("p", { class: "rc-end" }, v.stale && [L("rc_stale", { date: ctx.date(v.readUntil) }), gap(ctx)], L("rc_end"), " ", h("a", { href: `${CODE}docs/ARENA.md` }, L("rc_link")), v.lock && [" · ", h("a", { href: `${CODE}${v.lock}` }, L("rc_lock")), v.fingerprint && [gap(ctx), h("span", { class: "rc-print" }, `(SHA-256 ${v.fingerprint}…)`)]]);
  const section = (...kids) => h("section", { class: "wrap onrecord", "aria-labelledby": "rc-h" }, v.trial && h("p", { class: "rc-flag", role: "note" }, L("rc_trial")), kids);
  if (!v.ok) return section(h("div", { class: "split" }, head, h("div", { class: "split-main" }, h("p", null, L(`rc_none_${v.reason}`, { name: ctx.short(ctx.code) })))), v.claims?.length > 0 && test(ctx, v), end);
  return section(h("div", { class: "split" }, head, h("div", { class: "split-main" }, answer(ctx, v))),
    h("div", { class: "rc-boxes" }, v.figures.map((f) => box(ctx, v, f))), legend(ctx, v), test(ctx, v), end);
}

function answer(ctx, v) {
  const { L } = ctx, left = v.figures.find((f) => f.status === "left_out"), rest = v.claims.some((c) => ["shown", "other_way"].includes(c.state)) ? null : v.figures[0].rows.find((r) => r.id === "rest");
  // "This year so far" shows its range until the annual report is due or on file (src/nowcast.js, nowView)
  const above = v.figures[0].status === "waiting" && !v.outcome && due(v.fyEnd) > today(ctx) && !(ctx.target?.fiscal_year_end >= v.fyEnd);
  return [
    h("p", { class: "fw-say" }, L("rc_lead", { date: ctx.date(v.lockedOn) }), " ", h("small", null, L("rc_year", { date: ctx.date(v.fyEnd) }))),
    h("p", { class: "rc-state" }, v.outcome ? L("rc_out", { date: ctx.date(v.outcome.filed) }) : left ? L("rc_left_out", { why: why(ctx, left.why) }) : v.overdue ? L("rc_overdue", { due: ctx.date(v.due), date: ctx.date(v.readUntil) }) : L("rc_wait", { due: ctx.date(v.due) })),
    !v.inside && h("p", null, L("rc_outside", { why: why(ctx, v.why) })),
    h("p", null, L("rc_made", { date: ctx.date(v.made) })),
    rest && h("p", null, above && [L("rc_beside", { rest: nameOf(ctx, rest.entrant) }), gap(ctx)], L("rc_tested")),
    v.figures.some((f) => f.status === "waiting") && h("p", null, h("a", { href: `../home/company/${ctx.lang === "ja" ? "ja.html" : ""}#${ctx.code}` }, L("rc_pull"))),
  ];
}

/** One scale for every line of a figure. */
const scaleOf = (f) => {
  const all = [...f.rows.flatMap((r) => [r.low, r.high]), f.lastYear, f.outcome?.value].filter((x) => x !== null && x !== undefined), lo = Math.min(...all), hi = Math.max(...all), room = (hi - lo) * 0.04 || 1;
  return (x) => ((x - lo + room) / (hi - lo + 2 * room)) * 100;
};
function box(ctx, v, f) {
  const { L } = ctx, X = scaleOf(f), first = f.rows.filter((r) => r.first), rest = f.rows.filter((r) => !r.first), Y = (x) => yen(x, ctx.lang);
  const list = (rows) => h("ul", { class: "rc-rows" }, rows.map((r) => line(ctx, f, r, X)));
  return h("figure", { class: "rc-box" },
    h("figcaption", null, h("b", null, L(`rc_t_${f.key}`)), f.lastYear !== null && h("span", null, L("rc_last"), gap(ctx), Y(f.lastYear)), f.outcome && h("span", { class: "rc-result" }, L("rc_result"), gap(ctx), h("b", null, Y(f.outcome.value)))),
    f.status === "left_out" && h("p", { class: "note" }, L("rc_left_out", { why: why(ctx, f.why) })),
    list(first), rest.length > 0 && h("details", null, h("summary", { "data-k": `rc-more-${f.key}` }, L("rc_more", { n: rest.length })), list(rest)));
}

function line(ctx, f, r, X) {
  const { L } = ctx, Y = (x) => yen(x, ctx.lang), i = f.rows.indexOf(r), mark = (cls, x, a, b) => s("line", { class: cls, x1: X(x), x2: X(x), y1: a, y2: b });
  const says = whatOf(ctx, r.entrant);
  return h("li", null,
    h("p", { class: "rc-name" }, h("b", null, nameOf(ctx, r.entrant)), r.champion && h("span", null, " ", L("rc_champion"))),
    s("svg", { class: "rc-bar", viewBox: "0 0 100 26", preserveAspectRatio: "none", "aria-hidden": "true" }, f.lastYear !== null && mark("last", f.lastYear, 0, 26),
      s("rect", { class: "range", x: X(r.low), y: 6, width: Math.max(0.6, X(r.high) - X(r.low)), height: 14 }), mark("mid", r.mid, 3, 23),
      f.outcome && [mark("out", f.outcome.value, 0, 26), mark("out-gap", f.outcome.value, 0, 26)]),
    h("p", { class: "rc-v" }, h("span", null, Y(r.low), ctx.lang === "ja" ? "〜" : " – ", Y(r.high)), " ", h("small", null, L("rc_mid", { v: Y(r.mid) }), f.held && [ctx.lang === "ja" ? "、" : ", ", L(f.held[i] ? "rc_held" : "rc_missed")])),
    says && h("p", { class: "rc-what" }, says));
}

function legend(ctx, v) {
  const keys = [["rk-range", "rc_lg_range"], ["rk-mid", "rc_lg_mid"], v.figures.some((f) => f.lastYear !== null) && ["rk-last", "rc_lg_last"], v.outcome && ["rk-out", "rc_lg_out"]].filter(Boolean);
  return h("ul", { class: "legend" }, keys.map(([k, text]) => h("li", null, h("i", { class: `key ${k}`, "aria-hidden": "true" }), ctx.L(text))));
}

/** The registered questions. A count is a count; a verdict is only what the file calls one. */
function test(ctx, v) {
  const { L } = ctx, some = v.claims.some((c) => c.scored > 0);
  const say = (c) => {
    const w = { a: nameOf(ctx, c.entrant), b: nameOf(ctx, c.reference), n: c.locked, k: c.scored, ahead: c.ahead, year: c.year }, share = (x) => L(c.letter === "R" ? "rc_error" : "rc_error_o", { v: (x * 100).toFixed(1) });
    return [
      c.state === "shown" && L("rc_s_shown"), c.state === "other_way" && L("rc_s_other_way", w),
      c.scored === 0 ? L("rc_s_no_outcome", w) : c.isClosed && c.errors && c.ahead !== null ? L("rc_s_closed", { ...w, x: share(c.errors[0]), y: share(c.errors[1]) }) : c.ahead !== null && L("rc_s_so_far", w),
      c.closed === 1 && L("rc_s_one"),
      c.evidence !== null && L(c.closed === 1 ? "rc_s_evidence_1" : "rc_s_evidence", { years: c.closed, e: c.evidence.toFixed(1), need: c.needed }),
      c.after && !["shown", "other_way"].includes(c.state) && L("rc_s_after"),
    ].filter(Boolean).join(gap(ctx));
  };
  return h("div", { class: "rc-test" }, h("h3", null, L("rc_test")),
    h("ol", null, v.claims.map((c) => h("li", null, h("b", null, L(`rc_c_${c.letter}`, { a: nameOf(ctx, c.entrant), b: nameOf(ctx, c.reference) })), h("p", null, say(c))))),
    h("p", null, L(v.readUntil > v.closes ? "rc_s_closed_on" : "rc_s_closes", { date: ctx.date(v.closes) }), gap(ctx), !some && L("rc_horizon")));
}
