// P/B against ROE for every company on the site. P/B = P/E x ROE, so companies
// with the same P/E sit on one straight line through the origin.
import { isNum, niceTicks, percentile } from "../valuation.js";
import { valueOf } from "../trace.js";
import { fitWithSensitivity } from "../evidence.js";
import { h, s } from "./dom.js";

export function scatterPoints(ctx) {
  return Object.keys(ctx.state.comps.companies).map((code) => ({ code, roe: valueOf(ctx.company(code), "roe"), pb: valueOf(ctx.company(code), "pb") }))
    .filter((p) => isNum(p.roe) && isNum(p.pb))
    .map((p) => ({ ...p, role: p.code === ctx.code ? "this" : ctx.peerCodes.includes(p.code) ? "peer" : "other" }));
}

export function scatter(ctx) {
  const { L, code } = ctx, points = scatterPoints(ctx);
  const mine = points.find((p) => p.code === code);
  const peers = points.filter((p) => p.role === "peer");
  const mid = (k) => percentile(peers.map((p) => p[k]), 0.5);
  const fit = fitWithSensitivity(points.map((p) => ({ x: p.roe, y: p.pb, code: p.code, sector: ctx.state.index[p.code]?.sector })));
  const host = h("div", { class: "scatter" });
  const draw = () => host.isConnected && host.replaceChildren(plot(ctx, points, Math.max(300, host.clientWidth)));
  requestAnimationFrame(draw);
  ctx.actions.onResize(draw);
  return h("section", { class: "wrap split flip", "aria-labelledby": "sc-h" },
    h("div", { class: "split-text" },
      h("h2", { id: "sc-h" }, L("sc_title")),
      h("p", null, L("sc_sub")),
      mine && h("p", { class: "read" }, L("sc_read", { name: ctx.short(code), roe: ctx.pct(mine.roe), pb: ctx.x(mine.pb) }), " ", peers.length > 1 && L("sc_read_peers", { roe: ctx.pct(mid("roe")), pb: ctx.x(mid("pb")) })),
      fit?.withoutCompany && h("p", null, L("sc_fit", { n: fit.n, r2: ctx.pct(fit.r2, 0), lo: ctx.pct(fit.withoutCompany.r2lo, 0), hi: ctx.pct(fit.withoutCompany.r2hi, 0) })),
      h("ul", { class: "legend" },
        h("li", null, h("i", { class: "key s-this" }), L("lg_this", { name: ctx.short(code) })),
        h("li", null, h("i", { class: "key s-peer" }), L("lg_peers")),
        h("li", null, h("i", { class: "key s-other" }), L("lg_others")))),
    h("div", { class: "split-main" }, host, twin(ctx, points)));
}

/**
 * The stretch of an axis worth drawing: everything within 1.5 times the middle
 * 80% of it. One company at 40 times its net assets would otherwise squash all
 * the others into a line at the bottom. It is pinned to the edge instead, with
 * its number written out.
 */
export function reach(values) {
  const lo = percentile(values, 0.1), hi = percentile(values, 0.9), slack = 1.5 * (hi - lo);
  const inside = values.filter((v) => v >= lo - slack && v <= hi + slack);
  return [Math.min(...inside), Math.max(...inside)];
}

function plot(ctx, points, W) {
  const { L } = ctx;
  const narrow = W < 520, H = narrow ? 380 : 470, m = { l: 40, r: 14, t: 26, b: 44 };
  const [xLow, xHigh] = reach(points.map((p) => p.roe * 100)), yHigh = reach(points.map((p) => p.pb))[1];
  const x0 = Math.min(0, Math.floor((xLow - 1) / 5) * 5), x1 = Math.max(xHigh, 1) * 1.08, y1 = yHigh * 1.08;
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r), Y = (v) => H - m.b - (v / y1) * (H - m.t - m.b);
  const svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": L("sc_title") });
  for (const v of niceTicks(0, y1, 5)) svg.append(s("line", { class: "g", x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }), s("text", { class: "tick", x: m.l - 8, y: Y(v) + 4, "text-anchor": "end" }, String(v)));
  for (const v of niceTicks(x0, x1, narrow ? 5 : 8)) svg.append(s("text", { class: "tick", x: X(v), y: H - m.b + 18, "text-anchor": "middle" }, `${v < 0 ? "−" : ""}${Math.abs(v)}%`));
  svg.append(s("line", { class: "axis", x1: X(0), x2: X(0), y1: m.t, y2: H - m.b }), s("line", { class: "axis", x1: m.l, x2: W - m.r, y1: Y(0), y2: Y(0) }));
  svg.append(s("text", { class: "axis-n", x: W - m.r, y: H - 6, "text-anchor": "end" }, L("sc_x")), s("text", { class: "axis-n", x: 0, y: 14 }, L("sc_y")));
  // equal-P/E lines, labelled where they leave the plot
  const taken = [];
  for (const pe of [10, 20, 40]) {
    const atTop = y1 / pe * 100, end = Math.min(x1, atTop), ey = pe * end / 100;
    svg.append(s("line", { class: "pe", x1: X(0), y1: Y(0), x2: X(end), y2: Y(ey) }));
    const right = end === x1;
    const text = L("sc_line", { x: ctx.lang === "ja" ? `${pe}倍` : pe }), w = textWidth(text, 13) + 4;
    // at the right edge the label sits above its line; at the top, left of it
    const lab = { x: right ? X(end) : X(end) - 10, y: right ? Y(ey) - 7 : Y(ey) + 10 };
    taken.push([lab.x - w, lab.y - 12, lab.x, lab.y + 2]);
    svg.append(s("text", { class: "pe-n", x: lab.x, y: lab.y, "text-anchor": "end" }, text));
  }
  const order = { other: 0, peer: 1, this: 2 };
  const drawn = [...points].sort((a, b) => order[a.role] - order[b.role]);
  const dots = drawn.map((p) => {
    const x = Math.min(Math.max(p.roe * 100, x0), x1), y = Math.min(p.pb, y1), off = x !== p.roe * 100 || y !== p.pb;
    return { ...p, off, x: X(x), y: Y(y), r: p.role === "this" ? 8 : 6 };
  });
  for (const d of dots) taken.push([d.x - d.r, d.y - d.r, d.x + d.r, d.y + d.r]);
  for (const d of dots) {
    svg.append(s("g", { class: `dot ${d.role}`, on: { click: () => d.role !== "this" && ctx.actions.open(d.code) } },
      s("title", null, `${ctx.name(d.code)}: ROE ${ctx.pct(d.roe)}, ${L("pb")} ${ctx.x(d.pb)}`),
      s("circle", { class: "hit", cx: d.x, cy: d.y, r: 13 }), s("circle", { cx: d.x, cy: d.y, r: d.r })));
  }
  // names: this company, its peers, then anyone far from the crowd, where they fit
  const wants = dots.filter((d) => d.role !== "other").reverse().concat(dots.filter((d) => d.role === "other").sort((a, b) => b.pb - a.pb));
  // a peer's name may cover the dot of a company outside the comparison
  const strangers = new Set(taken.slice(-dots.length).filter((_, i) => dots[i].role === "other"));
  for (const d of wants) {
    const name = ctx.short(d.code) + (d.off ? ` (${ctx.pct(d.roe, 0)}, ${ctx.x(d.pb)})` : ""), w = textWidth(name, d.role === "this" ? 14 : 12.5);
    const spots = [[d.x + d.r + 4, d.y + 4, "start"], [d.x - d.r - 4, d.y + 4, "end"], [d.x, d.y - d.r - 5, "middle"], [d.x, d.y + d.r + 14, "middle"],
      [d.x + 3, d.y - d.r - 4, "start"], [d.x - 3, d.y - d.r - 4, "end"], [d.x + 3, d.y + d.r + 12, "start"], [d.x - 3, d.y + d.r + 12, "end"]];
    const passes = d.role === "other" ? [taken] : [taken, null];
    placing: for (const only of passes) for (const [x, y, anchor] of spots) {
      const left = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2, box = [left, y - 9.5, left + w, y + 2];
      if (box[0] < m.l || box[2] > W || box[1] < 0 || box[3] > H - m.b + 2) continue;
      if ((only || taken.filter((t) => !strangers.has(t))).some((t) => box[0] < t[2] + 2 && box[2] > t[0] - 2 && box[1] < t[3] && box[3] > t[1])) continue;
      taken.push(box);
      svg.append(s("text", { class: `name ${d.role}`, x, y, "text-anchor": anchor }, name));
      break placing;
    }
  }
  return svg;
}

/** Rough width in px: a CJK character is as wide as it is tall, a Latin one about half. */
const textWidth = (text, size) => [...text].reduce((w, c) => w + (c.charCodeAt(0) > 0x2e80 ? size : size * 0.56), 0);

function twin(ctx, points) {
  const { L } = ctx;
  return h("details", { class: "twin", "data-k": "twin-sc" }, h("summary", null, L("as_table")),
    h("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": L("sc_title") }, h("table", null,
      h("thead", null, h("tr", null, h("th", { scope: "col" }, L("col_company")), h("th", { scope: "col" }, L("roe")), h("th", { scope: "col" }, L("pb")), h("th", { scope: "col" }, L("pe")))),
      h("tbody", null, [...points].sort((a, b) => b.roe - a.roe).map((p) => h("tr", { class: p.role === "this" ? "this" : null },
        h("th", { scope: "row" }, p.role === "this" ? ctx.name(p.code) : h("a", { href: `#${p.code}` }, ctx.name(p.code))),
        h("td", null, ctx.num(p.code, "roe")), h("td", null, ctx.num(p.code, "pb")), h("td", null, ctx.num(p.code, "pe"))))))));
}
