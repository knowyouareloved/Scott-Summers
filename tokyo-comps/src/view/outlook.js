// What today's price takes for granted (src/forecast.js, the reverse reading), and
// below it the forecast with its uncertainty once there is history to test it on.
// The two are never joined: a forecast here doesn't become a price.
import { isNum, niceTicks, percentile } from "../valuation.js";
import { LIMITS, MEASURES, requiredReturn, requiredReturnText, fadePath, hasForecast, fanFor, accuracyText } from "../forecast.js";
import { valueOf } from "../trace.js";
import { h, s, segmented } from "./dom.js";

export function outlook(ctx) {
  const { L, state, code } = ctx;
  const read = (values) => requiredReturn(ctx.target, { ...(values || {}), forecast: state.forecast });
  const first = read(state.assume);
  if (!first.usable) return null; // no P/B or no profit figure: the sections around it already say so
  let chosen = state.assume; // null until a slider moves, so the text can say "assumed" and not "chosen"
  const words = h("p", { class: "says" }), figure = h("div", { class: "fade" }), inputs = {}, outputs = {};

  const refresh = () => {
    const result = read(chosen);
    words.replaceChildren(requiredReturnText(result, ctx.lang, ctx.short(code)));
    figure.replaceChildren(result.usable ? plot(ctx, result, Math.max(300, figure.clientWidth || 700)) : "");
    for (const k of Object.keys(LIMITS)) {
      const v = result.assumptions[k], text = ctx.pct(v, k === "phi" ? 0 : 1);
      outputs[k].replaceChildren(text);
      inputs[k].value = String(+(v * 100).toFixed(2));
      inputs[k].setAttribute("aria-valuetext", text);
    }
  };
  const sliders = Object.entries(LIMITS).map(([k, lim]) => {
    const whole = (v) => +(v * 100).toFixed(2);
    outputs[k] = h("b", { "aria-hidden": "true" }); // not an output: a label names the first control inside it, and an output counts as one
    inputs[k] = h("input", {
      type: "range", min: whole(lim.min), max: whole(lim.max), step: whole(lim.step), value: whole(first.assumptions[k]), "data-k": `assume-${k}`,
      on: {
        input: (e) => { const { r, g, phi } = read(chosen).assumptions; chosen = { r, g, phi, [k]: +(e.target.value / 100).toFixed(5) }; refresh(); },
        change: () => ctx.actions.assume(chosen),
      },
    });
    return h("label", { class: "slider" }, h("span", null, L(`ou_${k}`), outputs[k]), inputs[k]);
  });
  const reset = h("button", { type: "button", class: "plain", "data-k": "assume-reset", on: { click: () => { chosen = null; refresh(); ctx.actions.assume(null); } } }, L("ou_reset"));
  refresh();
  requestAnimationFrame(refresh); // again, now that the figure has a width
  ctx.actions.onResize(refresh);

  return h("section", { class: "wrap split outlook", "aria-labelledby": "ou-h" },
    h("div", { class: "split-text" }, h("h2", { id: "ou-h" }, L("ou_title")), h("p", null, L("ou_sub")), h("div", { class: "sliders" }, sliders), reset),
    h("div", { class: "split-main" }, figure, words, forecast(ctx)));
}

const between = (v, lo, hi, a, b) => a + ((v - lo) / (hi - lo)) * (b - a);

/** An SVG with a percentage axis that always includes zero. */
function frame(values, W, H, m, title) {
  const min = Math.min(0, ...values), max = Math.max(0, ...values), pad = (max - min) * 0.08 || 0.01;
  const lo = min < 0 ? min - pad : 0, hi = max + pad;
  const Y = (v) => between(v, lo, hi, H - m.b, m.t);
  const svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": title });
  for (const v of niceTicks(lo * 100, hi * 100, 5)) {
    svg.append(s("line", { class: Math.abs(v) < 1e-9 ? "axis" : "g", x1: m.l, x2: W - m.r, y1: Y(v / 100), y2: Y(v / 100) }),
      s("text", { x: m.l - 8, y: Y(v / 100) + 5, "text-anchor": "end" }, `${v < 0 ? "−" : ""}${Math.abs(v)}%`));
  }
  return { svg, Y };
}
const line = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

/** Year 0 is last year's ROE; the line fades to the level the price needs. */
function plot(ctx, result, W) {
  const { L } = ctx, H = 320, m = { l: 46, r: 14, t: 34, b: 42 }, years = 10;
  const path = fadePath(result.roeNow, result.roeRequired, result.assumptions.phi, years);
  const peers = percentile(ctx.peers.map((p) => valueOf(p, "roe")), 0.5);
  const { svg, Y } = frame([...path.map((p) => p.value), result.range.low, result.range.high, peers].filter(isNum), W, H, m, L("ou_chart"));
  const X = (v) => between(v, 0, years, m.l + 12, W - m.r - 16);
  svg.append(s("text", { x: 0, y: 14 }, L("roe")), s("text", { x: W - m.r, y: H - 4, "text-anchor": "end" }, L("ou_x")));
  for (const t of [0, 2, 4, 6, 8, 10]) svg.append(s("text", { x: X(t), y: H - m.b + 20, "text-anchor": "middle" }, String(t)));

  const end = path.at(-1).value, drop = result.roeNow > result.roeRequired;
  if (isNum(peers)) svg.append(s("line", { class: "peer-line", x1: m.l, x2: W - m.r, y1: Y(peers), y2: Y(peers) }));
  svg.append(s("line", { class: "span", x1: X(years), x2: X(years), y1: Y(result.range.low), y2: Y(result.range.high) }),
    s("path", { class: "path", d: line(path.map((p) => [X(p.year), Y(p.value)])) }),
    s("circle", { class: "start", cx: X(0), cy: Y(result.roeNow), r: 8 }), s("circle", { class: "end", cx: X(years), cy: Y(end), r: 5 }));

  // each label takes the free height nearest to its mark, on its own side
  const used = { start: [], end: [] };
  const label = (text, x, y, side, cls) => {
    const free = [0, 20, -20, 40, -40, 60, -60, 80, -80].map((d) => y + d).find((v) => v > m.t - 12 && v < H - m.b - 4 && !used[side].some((u) => Math.abs(u - v) < 19)) ?? y;
    used[side].push(free);
    svg.append(s("text", { class: cls, x, y: free, "text-anchor": side }, text));
  };
  label(L("ou_now", { v: ctx.pct(result.roeNow) }), X(0) + 15, Y(result.roeNow) + (drop ? -4 : 20), "start", "strong");
  label(L("ou_long", { v: ctx.pct(result.roeRequired) }), X(years) - 13, Y(end) - 11, "end", "strong");
  label(L("ou_range", { lo: ctx.pct(result.range.low), hi: ctx.pct(result.range.high) }), X(years) - 13, Y(end) + 21, "end", null);
  if (isNum(peers)) label(L("ou_peer", { v: ctx.pct(peers) }), X(years) - 13, Y(peers) - 7, "end", null);
  return svg;
}

// ---------- the forecast ----------
function forecast(ctx) {
  const { L, state, code } = ctx;
  if (!hasForecast(state.forecast)) return null; // the section before this one says which forecasts there are
  const has = Object.keys(MEASURES).filter((k) => fanFor(state.forecast, code, k));
  if (!has.length) return null;
  const measure = has.includes(state.measure) ? state.measure : has[0], name = MEASURES[measure][ctx.lang];
  const fan = fanFor(state.forecast, code, measure), figure = h("div", { class: "fade" });
  const draw = () => figure.replaceChildren(fanPlot(ctx, fan, name, Math.max(300, figure.clientWidth || 700)));
  draw();
  requestAnimationFrame(draw);
  ctx.actions.onResize(draw);
  return h("div", { class: "forecast" }, h("h3", null, L("fc_title")),
    segmented({ name: "measure", legend: L("fc_measure"), options: has.map((k) => ({ id: k, label: MEASURES[k][ctx.lang] })), value: measure, onChange: ctx.actions.measure }),
    figure, h("p", null, accuracyText(state.forecast, measure, ctx.lang)), h("p", { class: "note" }, L("fc_bands")), fanTable(ctx, fan));
}

function fanPlot(ctx, { history, fan }, name, W) {
  const H = 300, m = { l: 46, r: 62, t: 14, b: 30 }, last = history.at(-1).value;
  const steps = [{ p10: last, p25: last, p50: last, p75: last, p90: last }, ...fan], n = history.length - 1;
  const { svg, Y } = frame([...history.map((p) => p.value), ...fan.flatMap((p) => [p.p10, p.p90])].filter(isNum), W, H, m, name);
  const X = (i) => between(i, 0, n + fan.length, m.l + 12, W - m.r);
  [...history, ...fan].forEach((p, i) => svg.append(s("text", { x: X(i), y: H - 8, "text-anchor": "middle" }, String(p.year).slice(0, 4))));
  // one piece per year ahead, because only the first has been tested
  for (let i = 0; i < fan.length; i++) {
    const [a, b] = [steps[i], steps[i + 1]], x0 = X(n + i), x1 = X(n + i + 1);
    const piece = (lo, hi) => `${line([[x0, Y(a[lo])], [x1, Y(b[lo])], [x1, Y(b[hi])], [x0, Y(a[hi])]])}Z`;
    svg.append(s("g", { class: i === 0 ? null : "untested" }, s("path", { class: "band80", d: piece("p10", "p90") }), s("path", { class: "band50", d: piece("p25", "p75") })));
  }
  svg.append(s("path", { class: "path", d: line(history.map((p, i) => [X(i), Y(p.value)])) }), s("path", { class: "path dots", d: line(steps.map((p, i) => [X(n + i), Y(p.p50)])) }),
    s("circle", { class: "start", cx: X(n), cy: Y(last), r: 8 }), s("text", { class: "strong", x: X(n + fan.length) + 8, y: Y(fan.at(-1).p50) + 5 }, ctx.pct(fan.at(-1).p50)));
  return svg;
}

function fanTable(ctx, { history, fan }) {
  const { L } = ctx, row = (year, cells) => h("tr", null, h("th", { scope: "row" }, ctx.date(year)), cells.map((v) => h("td", null, v)));
  return h("details", { class: "twin", "data-k": "twin-fc" }, h("summary", null, L("as_table")),
    h("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": L("fc_title") }, h("table", null,
      h("thead", null, h("tr", null, h("th", { scope: "col" }, L("fc_year")), ["10%", "50%", "90%"].map((x) => h("th", { scope: "col" }, x)))),
      h("tbody", null, history.map((p) => row(p.year, ["", ctx.pct(p.value), ""])), fan.map((p) => row(p.year, [ctx.pct(p.p10), ctx.pct(p.p50), ctx.pct(p.p90)]))))));
}
