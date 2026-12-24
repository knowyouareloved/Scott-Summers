// This year so far: the answer first, then its record, a picture and a list per figure, and what is only
// the calendar. src/nowcast.js decides what may be shown at all. Loaded when a reader gets here (src/view/ahead.js).
import { isNum, niceTicks } from "../valuation.js";
import { TARGETS, SLACK, ENOUGH, LEVEL, STUDY_H1, nowView, narrowing, timesInTen } from "../nowcast.js";
import { forecastFor } from "../forward.js";
import { FLAG_TEXT } from "../flags.js";
import { MORE, raw, breakable } from "./tracepanel.js";
import { h, s } from "./dom.js";
import "../words-nowcast.js";

const PAPER = "https://github.com/knowyouareloved/Scott-Summer/blob/main/tokyo-comps/docs/NOWCAST.md";
/** Yen to three figures: a range that narrows from ¥4.3tn–¥4.6tn to ¥4.41tn–¥4.47tn must not print as one number twice. */
export function yen(v, lang) {
  if (!isNum(v)) return "—";
  const a = Math.abs(v), sign = v < 0 ? "−" : "", [unit, en, ja] = a >= 999.5e9 ? [1e12, "tn", "兆円"] : lang === "ja" ? [1e8, "", "億円"] : a >= 999.5e6 ? [1e9, "bn", ""] : [1e6, "m", ""];
  const n = a / unit, text = n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(n >= 10 ? 1 : 2);
  return lang === "ja" ? `${sign}${text}${ja}` : `${sign}¥${text}${en}`;
}
const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
const held = ({ inside, n }) => pct(inside / n, 1);
/** Between two sentences: a space in English, nothing in Japanese. */
const gap = (ctx) => (ctx.lang === "ja" ? "" : " ");
const join = (ctx, ...parts) => parts.filter(Boolean).join(gap(ctx));
const Y = (ctx, v) => yen(v, ctx.lang);
/** Two ends of a range, each kept whole; the line may only break between them. */
const span = (ctx, a, b) => h("span", { class: "fw-span" }, h("span", null, Y(ctx, a), ctx.lang === "ja" ? "〜" : " –"), ctx.lang === "ja" ? "" : " ", h("span", null, Y(ctx, b)));
/** A number that opens where it comes from. */
const opens = (ctx, spec, text, k) => h("button", { type: "button", class: "n", "data-k": k, "aria-haspopup": "dialog", on: { click: () => ctx.actions.trace(spec) } }, text);
/** Today in UTC; the tests pin it. */
const today = (ctx) => ctx.state.today ?? new Date().toISOString().slice(0, 10);
function viewOf(ctx) {
  const c = ctx.target, v = nowView(ctx.state.nowcast, ctx.code, ctx.state.sector, c?.fiscal_year_end, today(ctx)), y = v.lastYear;
  // the annual report the page itself reads: the file can name a later correction beside the first one's day
  if (c?.doc_id && y?.fy_end === c.fiscal_year_end) Object.assign(y, { doc_id: c.doc_id, filed: c.filing_date });
  return v;
}
/** A rule's name and note: the file's own in English, this page's in Japanese; a rule the page has no word for keeps the file's. */
function methodOf(ctx, id) {
  const m = ctx.state.nowcast?.methods?.[id], key = `nc_m_${id}`, ja = ctx.lang === "ja" && ctx.L(key) !== key;
  return { name: (ja ? ctx.L(key) : typeof m?.name_en === "string" && m.name_en) || id || "—", note: ja ? ctx.L(`nc_n_${id}`) : typeof m?.note_en === "string" ? m.note_en : null };
}

/** Said where a profit is one line of the report less another (the pipeline names both elements). */
const derived = (ctx, v) => (typeof v?.element === "string" && v.element.includes(" - ") ? FLAG_TEXT[ctx.lang].operating_income_derived : null);

/** Why there is no range. */
function why(ctx, reason, view, record) {
  const key = `nc_no_${reason}`, level = LEVEL;
  const text = ctx.L(key, { name: ctx.short(ctx.code), date: view?.fyEnd ? ctx.date(view.fyEnd) : "", n: record?.n, inside: record?.inside, years: record?.years, share: record && held(record), aim: timesInTen(level),
    floor: pct(level - SLACK), roof: pct(level + SLACK), min_n: ENOUGH.n, min_years: ENOUGH.years });
  return text === key ? ctx.L("nc_no_not_covered", { name: ctx.short(ctx.code) }) : text;
}

export function nowcast(ctx) {
  const { L } = ctx, view = viewOf(ctx);
  const head = h("div", { class: "split-text" }, h("h2", { id: "nc-h" }, L("nc_title")), h("p", null, L("nc_sub")));
  const more = h("p", { class: "nc-end" }, view.upTo && [L("nc_asof", { date: ctx.date(view.upTo) }), " "], L("nc_advice"), " ", h("a", { href: PAPER }, L("nc_link")));
  const section = (...kids) => h("section", { class: "wrap nowcast", "aria-labelledby": "nc-h" }, kids);
  const flag = [view.synthetic && h("p", { class: "nc-flag", role: "note" }, L("nc_synthetic")), view.old && h("p", { class: "nc-flag", role: "note" }, L("nc_old", { date: ctx.date(view.upTo) }))];
  if (!view.ok) {
      const t = view.targets?.revenue, last = t?.points.at(-1), middle = isNum(last?.middle) ? last : null, some = view.reports?.length > 0 || !!middle;
    return section(flag, h("div", { class: "split" }, head, h("div", { class: "split-main fw-none" },
      h("p", { class: "fw-say" }, L(some ? "nc_none_range" : "nc_none"), some && h("small", null, L("nc_year", { date: ctx.date(view.fyEnd) }))),
      h("p", null, middle && [L("nc_mid_say", { what: L("nc_say_revenue"), v: Y(ctx, middle.middle) }), gap(ctx)], why(ctx, view.reason, view, t?.record)),
      middle && h("p", { class: "nc-guide" }, L("nc_guidance_mid")),
      view.reports?.length > 0 && h("p", null, L("nc_none_but")), twin(ctx, view) && h("p", null, twin(ctx, view)))),
      some && [h("div", { class: "nc-boxes" }, TARGETS.map((target) => box(ctx, view, target))), legend(ctx, view)], more);
  }
  return section(flag,
    h("div", { class: "split" }, head, h("div", { class: "split-main" }, answer(ctx, view), record(ctx, view))),
    h("div", { class: "nc-boxes" }, TARGETS.map((target) => box(ctx, view, target))),
    legend(ctx, view), mechanical(ctx, view), more);
}

/** What the marks mean: only the marks that are in one of the two pictures. */
function legend(ctx, view) {
  const points = TARGETS.flatMap((t) => view.targets[t].points), ranges = points.some((p) => p.range);
  const keys = [TARGETS.some((t) => view.reports.some((r) => view.ytd(r.period, t))) && ["k-in", "nc_lg_in"], (ranges || points.some((p) => isNum(p.middle))) && ["k-mid", "nc_lg_mid"],
    ranges && ["k-f50", "nc_lg_half"], ranges && ["k-f80", "nc_lg_likely"], TARGETS.some((t) => isNum(view.lastYear?.[t]?.value)) && ["k-same", "nc_lg_last"]].filter(Boolean);
  return h("ul", { class: "legend" }, keys.map(([k, text]) => h("li", null, h("i", { class: `key ${k}`, "aria-hidden": "true" }), ctx.L(text, { odds: timesInTen(view.level) }))));
}

// ---------- the answer and its record ----------
/** The study's own figures stand beside real companies only. */
const studied = (view, target, now) => !view.synthetic && now.point === "H1" && target === "revenue";
const pointName = (ctx, point) => ctx.L(`nc_p_${point}`);
function answer(ctx, view) {
  const { L } = ctx, t = view.lead, f = view.targets[t], now = f.now, other = TARGETS.find((x) => x !== t), o = view.targets[other];
  return h("div", null,
    // whose arithmetic this is comes first: a yen range alone reads like the company's own forecast
    h("p", { class: "fw-say" }, L("nc_from"), " ", h("span", { class: "nc-keep" }, L(`nc_say_${t}`)), h("small", null, L("nc_year", { date: ctx.date(view.fyEnd) }))),
    h("p", { class: "fw-big" }, opens(ctx, { kind: "ncrange", target: t, point: now.point }, span(ctx, now.range.q10, now.range.q90), "nc-lead")),
    h("p", { class: "nc-guide" }, L("nc_guidance")),
    h("p", null, join(ctx, now.rule === "rest" && L("nc_how"), L("nc_odds", { odds: timesInTen(view.level), mid: Y(ctx, now.range.q50), point: pointName(ctx, now.point), date: ctx.date(now.made) }),
      studied(view, t, now) && now.rule === "rest" && L("nc_low", { above: STUDY_H1.above, n: STUDY_H1.n, share: pct(STUDY_H1.above / STUDY_H1.n) }),
      !o.ok && L("nc_other_none", { what: L(`nc_t_${other}`) }) + gap(ctx) + why(ctx, o.reason, view, o.record))));
}

/** How earlier ranges did at this point of the year. It is never folded away: a range without it is decoration. */
function record(ctx, view) {
  const { L } = ctx, now = view.targets[view.lead].now;
  return h("div", { class: "fw-record" }, h("h3", null, L("nc_rec_title")), recordText(ctx, now.record, now.point, view).map((text) => h("p", null, text)));
}

function recordText(ctx, r, point, view) {
  const { L } = ctx, aim = timesInTen(view.level), g = r.byRegime;
  return [
    join(ctx, L("nc_rec_held", { point: L(`nc_c_${point}`), inside: r.inside, n: r.n, share: held(r), years: r.years, aim }), r.low && L("nc_rec_low")),
    g && L("nc_rec_regime", { qi: g.quarterly.inside, qn: g.quarterly.n, hi: g.half_year.inside, hn: g.half_year.n }),
    // a weak sector is told plainly, with both counts; a sector that merely looks fine gets its count and the rule
    r.sector && L(r.far ? "nc_rec_far" : "nc_rec_sector", { inside: r.sector.inside, n: r.sector.n, pct: held(r.sector), aim, all_inside: r.inside, all_n: r.n }),
    L("nc_rec_years", { years: r.years }),
  ].filter(Boolean);
}

// ---------- one figure through the year: a picture and the same as a list ----------
function box(ctx, view, target) {
  const { L } = ctx, f = view.targets[target], last = view.lastYear?.[target]?.value, figure = h("div", { class: "fade nc-plot" });
  // a figure the company does not report: a sentence, not an empty picture
  if (!f.points.length && !isNum(last) && !view.reports.some((r) => view.ytd(r.period, target))) return h("div", { class: "nc-box nc-bare" }, h("h3", null, L(`nc_t_${target}`)), h("p", { class: "note" }, why(ctx, f.reason, view, f.record)));
  const draw = () => figure.replaceChildren(plot(ctx, view, target, Math.max(240, figure.clientWidth || 380)));
  draw();
  requestAnimationFrame(draw);
  ctx.actions.onResize(draw);
  return h("figure", { class: "nc-box" },
    h("figcaption", null, h("b", null, L(`nc_t_${target}`)), isNum(last) && h("span", null, L("nc_last", { date: ctx.date(view.lastYear.fy_end) }), " ", opens(ctx, { kind: "nclast", target }, Y(ctx, last), `nc-last-${target}`))),
    figure,
    h("ol", { class: "nc-points" }, view.rows.map((row) => line(ctx, view, target, row))),
    !f.points.length && h("p", { class: "note" }, why(ctx, f.reason, view, f.record)),
    derived(ctx, view.lastYear?.[target]) && h("p", { class: "note" }, derived(ctx, view.lastYear[target])),
    target === "operating_income" && view.reports.length > 0 && f.points.length > 0 && h("p", { class: "note" }, L("nc_profit_floor")));
}

/** What a later filing of the same report states. */
function later(ctx, view, period, target, first) {
  const v = view.later(period, target);
  return !v ? ctx.L("nc_restated") : v.value === first ? ctx.L("nc_later_same") : ctx.L("nc_later", { v: Y(ctx, v.value) });
}

/** Why a report is not here, in the words the pipeline's reason has; any other reason gets the general sentence. */
const missing = (ctx, reason) => { const key = `nc_miss_${reason}`, text = ctx.L(key); return text === key ? ctx.L("nc_miss") : text; };

/** One point of the year: when, the range and its record at that point, and what was reported by then. */
function line(ctx, view, target, row) {
  const { L } = ctx, f = view.targets[target], p = f.points.find((x) => x.point === row.point), y = row.report && view.ytd(row.point, target), now = f.ok && p === f.now;
  const when = row.state === "made" ? (row.report ? L("nc_filed", { date: ctx.date(row.report.filed) }) : p ? ctx.date(p.made) : "") : row.state === "missing" ? missing(ctx, row.reason) : L("nc_ahead");
  const name = h("p", { class: "nc-when" }, h("b", null, L(`nc_c_${row.point}`)), " ", h("span", null, when), now && [" ", h("span", { class: "nc-now" }, L("nc_now"))]);
  if (row.state !== "made") return h("li", { class: "nc-off" }, name);
  const k = `nc-${target}-${row.point}`;
  return h("li", { "aria-current": now ? "step" : null }, name,
    y && h("p", null, L("nc_reported", { months: row.report.months }), " ", opens(ctx, { kind: "ncytd", target, period: row.point }, Y(ctx, y.value), `${k}-ytd`), row.report.restated && h("span", { class: "partly" }, later(ctx, view, row.point, target, y.value))),
    p?.range ? h("p", null, L("nc_range"), " ", opens(ctx, { kind: "ncrange", target, point: p.point }, span(ctx, p.range.q10, p.range.q90), k), h("span", { class: "nc-held" }, L("nc_held", { inside: p.record.inside, n: p.record.n }), " · ", L("nc_by", { method: methodOf(ctx, p.fellBack ? "rw" : p.rule).name }), p.fellBack && [gap(ctx), L("nc_fell_back")]),
        // the opening warns of a weak sector for the lead figure only
        p.record.far && target !== view.lead && h("p", { class: "nc-why" }, L("nc_held_far", { ...p.record.sector, pct: held(p.record.sector), aim: timesInTen(view.level) })),
        // the section above shows a range for the same year, counted another way: the two are told apart here
        row.point === "start" && h("span", { class: "nc-held" }, L("nc_start_note")))
      : p ? [isNum(p.middle) && p.middle !== p.sum && middleLine(ctx, view, target, p, k), h("p", { class: "nc-why" }, L("nc_range_none"), gap(ctx), why(ctx, p.why, view, p.record), view.ok && target === "operating_income" && p.point === "start" && [gap(ctx), twin(ctx, view)]), isNum(p.sum) && h("p", { class: "nc-why" }, L("nc_sum", { v: Y(ctx, p.sum) }))] : null,
    row.point === "H1" && view.halfOnly && target === "revenue" && h("p", { class: "nc-why" }, L("nc_regime_half")));
}

/** The section above can show a profit range for this very year where this one may not: their records lie on
 *  either side of the limit (docs/METHODS.md, "The start of the year"). Said only where that is so. */
function twin(ctx, view) {
  const p = view.targets?.operating_income.points[0], f = forecastFor(ctx.state.forward, ctx.code, ctx.state.sector, "operating_income", today(ctx)), up = f.ok && f.steps[0].fy_end === view.fyEnd && f.steps[0].record.overall;
  const near = (r) => Math.abs(r.inside / r.n - LEVEL + SLACK) < 0.03;
  return up && p?.point === "start" && p.why === "range_failed" && near(up) && near(p.record) ? ctx.L("nc_start_none", { ...up, share: held(up) }) : null;
}

/** A middle estimate without a range. At the start of a year it mostly IS last year's figure: then that is said. */
function middleLine(ctx, view, target, p, k) {
  const { L } = ctx, last = view.lastYear?.[target]?.value;
  return h("p", null, L("nc_mid"), " ", opens(ctx, { kind: "ncmid", target, point: p.point }, Y(ctx, p.middle), k),
    h("span", { class: "nc-held" }, isNum(last) && Y(ctx, last) === Y(ctx, p.middle) && [L("nc_mid_same"), " · "], L("nc_by", { method: methodOf(ctx, p.fellBack ? "rw" : p.rule).name })));
}

let pen = null;
/** How wide a word is in the page's own font, whichever one the visitor has. */
function widthOf(text, weight = 400) {
  pen ??= document.createElement("canvas").getContext?.("2d") ?? { measureText: (x) => ({ width: x.length * 9 }) };
  if (globalThis.getComputedStyle && document.body) pen.font = `${weight} 14px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}

/** Rows from the top are the year passing. In each: a bar from zero for what is reported, and the range for the full year. */
function plot(ctx, view, target, W) {
  const { L } = ctx, f = view.targets[target], rows = view.rows, last = view.lastYear?.[target]?.value, ROW = 34, m = { t: view.synthetic ? 30 : 8, b: 30, r: 10 };
  const names = rows.map((r) => L(`nc_s_${r.point}`)), H = m.t + rows.length * ROW + m.b;
  const at = (point) => f.points.find((p) => p.point === point), ytd = (r) => (r.report ? view.ytd(r.point, target)?.value : null);
  const values = [0, ...(isNum(last) ? [last] : []), ...rows.flatMap((r) => [ytd(r), at(r.point)?.range?.q10, at(r.point)?.range?.q90, at(r.point)?.middle]).filter(isNum)];
  const min = Math.min(...values), max = Math.max(...values), room = (max - min) * 0.06 || 1, lo = min < 0 ? min - room : 0, hi = max + room;
  m.l = Math.ceil(Math.max(...names.map((w) => widthOf(w, 650)))) + 14; // the rows that have happened are in bold
  const X = (v) => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r), mid = (i) => m.t + ROW * (i + 0.5);
  const name = `${L(`nc_t_${target}`)}${view.synthetic ? ` (${L("nc_made_up")})` : ""}`;
  const svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${name}. ${L("nc_plot_label")}` });
  // as many yen marks under the axis as fit side by side
  let ticks, words, xs; // the last one may be moved in from the edge
  for (const want of [4, 3, 2, 1]) {
    ticks = niceTicks(lo, hi, want);
    words = ticks.map((v) => (v === 0 ? "0" : Y(ctx, v).replace(/\.0+(?=\D|$)/, "")));
    xs = ticks.map((v, i) => Math.min(X(v), W - 2 - widthOf(words[i]) / 2));
    if (xs.every((x, i) => !i || x - xs[i - 1] > (widthOf(words[i]) + widthOf(words[i - 1])) / 2 + 10)) break;
  }
  ticks.forEach((v, i) => svg.append(s("line", { class: v === 0 ? "axis" : "g", x1: X(v), x2: X(v), y1: m.t, y2: H - m.b }),
    s("text", { x: xs[i], y: H - 9, "text-anchor": "middle" }, words[i])));
  if (isNum(last)) svg.append(s("line", { class: "same", x1: X(last), x2: X(last), y1: m.t, y2: H - m.b }));
  rows.forEach((r, i) => {
    const y = mid(i), p = at(r.point), v = ytd(r);
    svg.append(s("text", { class: r.state === "made" ? "strong nc-row" : "nc-row", x: m.l - 10, y: y + 5, "text-anchor": "end" }, names[i]));
    if (r.state !== "made") { svg.append(s("line", { class: "nc-wait", x1: m.l, x2: W - m.r, y1: y, y2: y })); return; }
    if (isNum(v)) svg.append(s("rect", { class: "nc-in", x: Math.min(X(0), X(v)), y: y - 5, width: Math.max(2, Math.abs(X(v) - X(0))), height: 10, on: { click: () => ctx.actions.trace({ kind: "ncytd", target, period: r.point }) } }, s("title", null, `${L("nc_reported", { months: r.report.months })} ${Y(ctx, v)}`)));
    const middle = (x) => s("line", { class: "path", x1: X(x), x2: X(x), y1: y - 11, y2: y + 11 });
    if (isNum(p?.middle)) svg.append(s("g", { class: "fw-step", on: { click: () => ctx.actions.trace({ kind: "ncmid", target, point: p.point }) } }, s("title", null, `${L(`nc_c_${p.point}`)}: ${L("nc_mid")} ${Y(ctx, p.middle)}`), middle(p.middle)));
    if (!p?.range) return;
    const q = p.range, box = (cls, a, b, hgt) => s("rect", { class: cls, x: X(a), y: y - hgt / 2, width: Math.max(3, X(b) - X(a)), height: hgt });
    svg.append(s("g", { class: "fw-step", on: { click: () => ctx.actions.trace({ kind: "ncrange", target, point: p.point }) } }, s("title", null, `${L(`nc_c_${p.point}`)}: ${Y(ctx, q.q10)} – ${Y(ctx, q.q90)}`),
      box("band80", q.q10, q.q90, 22), box("band50", q.q25, q.q75, 22), middle(q.q50)));
  });
  if (view.synthetic) svg.append(s("text", { class: "strong nc-fake", x: W - m.r, y: 19, "text-anchor": "end" }, L("nc_made_up")));
  return svg;
}

// ---------- how much of the narrowing is only the calendar ----------
function mechanical(ctx, view) {
  const { L } = ctx, f = view.targets.revenue, n = narrowing(f, "revenue"), now = (f.ok ? f : view.targets[view.lead]).now, target = f.ok ? "revenue" : view.lead;
  const base = now.baseline, rec = now.record.baseline, method = methodOf(ctx, now.rule), same = base && base.rule === now.rule, known = studied(view, target, now), kept = view.kept(target, now.point, now.rule);
  const sums = n && n.start === null ? [
    join(ctx, L("nc_mech_reported", { reported: Y(ctx, n.reported), share: pct(n.share) }), L("nc_mech_now", { now: Y(ctx, n.now), a: pct(n.ofYearNow, 1), open: Y(ctx, n.open), b: pct(n.ofOpenNow, 1) })),
    // why there is none stands in the first row of the list above
    join(ctx, L("nc_mech_sub"), L("nc_mech_nostart")),
    known && L("nc_mech_study", { left: pct(STUDY_H1.errorLeft), open: pct(STUDY_H1.unreported), n: STUDY_H1.n }),
  ] : n && [
    L("nc_mech_sales"),
    L("nc_mech_width", { start: Y(ctx, n.start), now: Y(ctx, n.now), point: pointName(ctx, now.point) }),
    L("nc_mech_reported", { reported: Y(ctx, n.reported), share: pct(n.share) }),
    join(ctx, L("nc_mech_if", { mech: Y(ctx, n.mechanical), a: pct(n.ofYearStart, 1), b: pct(n.ofOpenNow, 1) }),
      n.rest > 0 ? L("nc_mech_split", { calendar: Y(ctx, n.calendar), rest: Y(ctx, n.rest), share: pct(n.calendar / (n.start - n.now)) }) : L("nc_mech_all", { over: Y(ctx, -n.rest) })),
  ];
  return h("div", { class: "nc-mech" }, h("h3", null, L(n?.start === null ? "nc_mech_title_now" : "nc_mech_title")),
    n?.start !== null && h("p", null, L("nc_mech_sub")),
    sums ? sums.filter(Boolean).map((text) => h("p", null, text)) : h("p", null, L(!view.reports.length ? "nc_mech_start" : f.ok ? "nc_mech_cant" : "nc_mech_na")),
    base && now.point !== "start" && h("p", null, same ? join(ctx, L("nc_mech_same"), known && L("nc_mech_share", { less: pct(STUDY_H1.shareAhead), n: STUDY_H1.n }))
      : join(ctx, L("nc_mech_plain", { what: L(`nc_say_${target}`), a: Y(ctx, base.q10), b: Y(ctx, base.q90) }), rec && L("nc_mech_plain_rec", { inside: rec.inside, n: rec.n }), L(kept ? "nc_mech_kept" : "nc_mech_unkept", { method: method.name }))));
}

// ---------- where the numbers come from (the trace panel's part for data/nowcast.json) ----------
const figure = (name, value, total) => h("div", { class: `tr-line${total ? " tr-total" : ""}` }, h("span", { class: "op" }, total ? "=" : ""), h("span", { class: "tr-name" }, name), h("span", { class: "tr-raw" }, value));
const filing = (ctx, title, doc, ...lines) => h("div", { class: "tr-filing" }, h("h3", null, title), h("p", null, ctx.L("t_doc", { id: doc || "—" }), lines.filter(Boolean).flatMap((x) => [h("br"), x])),
  h("p", { class: "tr-links" }, h("a", { href: "https://disclosure2.edinet-fsa.go.jp/", rel: "noopener" }, ctx.L("t_edinet"))));
/** What kind of report it is, where the file says: a half-year figure is in a quarterly report in some years and in a half-year report in others. */
const docName = (ctx, r, period) => { const key = `nc_doc_${period}_${r?.kind}`, text = ctx.L(key); return text === key ? ctx.L(`nc_doc_${period}`) : text; };
const methodBlock = (ctx, method, p) => h("div", { class: "tr-sum" }, h("h3", null, `${ctx.L("nc_tr_method")}: ${method.name}`), method.note && h("p", null, method.note), p.fellBack && h("p", null, ctx.L(p.range ? "nc_fell_back" : "nc_fell_back_mid")));
const standsOn = (ctx, view, p) => filing(ctx, p.point === "start" ? ctx.L("t_report") : docName(ctx, view.reports.find((x) => x.period === p.point), p.point), p.doc ?? (p.point === "start" ? view.lastYear?.doc_id : null), ctx.L("nc_tr_made", { date: ctx.date(p.made) }));
const title = (ctx, what) => ctx.L("t_of", { what, name: ctx.name(ctx.code) });

Object.assign(MORE, {
  ncrange(ctx, { target, point }) {
    const { L } = ctx, view = viewOf(ctx), p = view.targets[target].points.find((x) => x.point === point), q = p.range, method = methodOf(ctx, p.rule);
    return { title: title(ctx, `${L(`nc_t_${target}`)} (${L("nc_year", { date: ctx.date(view.fyEnd) })}, ${pointName(ctx, point)})`), value: `${Y(ctx, q.q10)} – ${Y(ctx, q.q90)}`,
      body: h("div", null,
        h("div", { class: "tr-sum" }, h("h3", null, L("nc_tr_spread")), [10, 25, 50, 75, 90].map((n) => figure(L(n === 50 ? "nc_lg_mid" : "nc_tr_below", { n }), Y(ctx, q[`q${n}`])))), // an estimate is not known to the yen: three figures, as on the page
        h("div", { class: "tr-sum" }, h("h3", null, L("nc_rec_title")), recordText(ctx, p.record, point, view).map((text) => h("p", null, text))),
        p.baseline && h("div", { class: "tr-sum" }, h("h3", null, L("nc_tr_plain")), figure(L("nc_tr_below", { n: 10 }), Y(ctx, p.baseline.q10)), figure(L("nc_tr_below", { n: 90 }), Y(ctx, p.baseline.q90)),
          p.record.baseline && h("p", null, L("nc_mech_plain_rec", { inside: p.record.baseline.inside, n: p.record.baseline.n }))),
        methodBlock(ctx, method, p), standsOn(ctx, view, p)) };
  },
  /** A middle estimate without a range. */
  ncmid(ctx, { target, point }) {
    const { L } = ctx, view = viewOf(ctx), p = view.targets[target].points.find((x) => x.point === point), method = methodOf(ctx, p.rule);
    return { title: title(ctx, `${L(`nc_t_${target}`)} (${L("nc_year", { date: ctx.date(view.fyEnd) })}, ${pointName(ctx, point)})`), value: Y(ctx, p.middle),
      body: h("div", null,
        h("div", { class: "tr-sum" }, h("h3", null, L("nc_tr_noband")), h("p", null, why(ctx, p.why, view, p.record))),
        methodBlock(ctx, method, p), standsOn(ctx, view, p)) };
  },
  /** A figure reported so far this year: the line of the in-year report it was read from. */
  ncytd(ctx, { target, period }) {
    const { L } = ctx, view = viewOf(ctx), r = view.reports.find((x) => x.period === period), v = view.ytd(period, target), late = view.later(period, target);
    return { title: title(ctx, `${L(`nc_t_${target}`)} (${r.period_end ? L("nc_tr_ytd", { months: r.months, date: ctx.date(r.period_end) }) : L("nc_tr_ytd_short", { months: r.months })})`), value: Y(ctx, v.value),
      body: h("div", null, h("p", { class: "tr-raw-one" }, raw(ctx, v.value, "yen")),
        h("ul", { class: "tr-src" }, h("li", null, h("code", null, typeof v.element === "string" ? breakable(v.element) : L("t_missing")), typeof v.context === "string" && h("span", { class: "tr-ctx" }, breakable(v.context)))),
        derived(ctx, v) && h("p", null, derived(ctx, v)),
        filing(ctx, docName(ctx, r, period), r.doc_id, L("nc_filed", { date: ctx.date(r.filed) })),
        // a later filing of the same report: its figure, its document, its day, kept apart from the first
        r.restated && h("div", { class: "tr-filing" }, h("h3", null, L("nc_tr_later_title")), h("p", null, late ? [L(late.value === v.value ? "nc_tr_later_same" : "nc_tr_later", { v: raw(ctx, late.value, "yen"), date: ctx.date(late.filed) }), h("br"), L("t_doc", { id: late.doc || "—" })] : L("nc_tr_restated")))) };
  },
  /** Last year's full-year figure, from the annual report. */
  nclast(ctx, { target }) {
    const { L } = ctx, y = viewOf(ctx).lastYear, v = y[target];
    return { title: title(ctx, `${L(`nc_t_${target}`)} (${L("nc_year", { date: ctx.date(y.fy_end) })})`), value: Y(ctx, v.value),
      body: h("div", null, h("p", { class: "tr-raw-one" }, raw(ctx, v.value, "yen")),
        h("ul", { class: "tr-src" }, h("li", null, h("code", null, v.element ? breakable(v.element) : L("t_missing")), v.context && h("span", { class: "tr-ctx" }, breakable(v.context)))),
        derived(ctx, v) && h("p", null, derived(ctx, v)),
        filing(ctx, L("t_report"), y.doc_id, y.filed && L("nc_filed", { date: ctx.date(y.filed) }))) };
  },
});
