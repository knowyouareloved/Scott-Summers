// The picture of a season as a list of shapes: page.js draws them in the browser, page.mjs writes the still one into the HTML.
// Yellow is the time that has passed, with everything filed in it; open ground is what is still to come.
import { on, over } from "./tide.js";

export const REACH = { R: [-1500, 2300], O: [-5000, 7500] };           // hundredths of a percent; the same for every year, so that years can be compared and none gives itself away
const LINES = { R: [-1000, 0, 1000, 2000], O: [-2500, 0, 2500, 5000] }, GUTTER = [48, 72];
const n = (v) => v.toFixed(1);

/** s: a season; day: the hand; w: { change, month, last }; edge: the page's margin. */
export function picture({ W, H, edge, s, target, way, day, w }) {
  const narrow = W < 760, STRIP = narrow ? 62 : 84, base = H - 30, top = 14, [low, high] = REACH[target], floor = base - STRIP, left = edge + GUTTER[narrow ? 0 : 1];
  const X = (at) => left + ((at - s.from) / (s.to - s.from)) * (W - edge - left), Y = (v) => floor - ((Math.max(low, Math.min(high, v)) - low) / (high - low)) * (floor - top), x = X(day), out = [];
  const side = (at) => (X(at) <= x ? "l" : "r");
  const text = (cls, tx, ty, words, anchor = "start") => out.push(["text", { class: cls, x: n(tx), y: n(ty), "text-anchor": anchor }, words]);
  out.push(["rect", { class: "sun", x: 0, y: 0, width: n(over(s, day) ? W : x), height: H }]);
  const across = (cls, y) => { if (x > left) out.push(["path", { class: `l ${cls}`, d: `M${n(left)} ${n(y)}H${n(x)}` }]); if (x < W - edge) out.push(["path", { class: `r ${cls}`, d: `M${n(x)} ${n(y)}H${n(W - edge)}` }]); };
  for (const v of LINES[target]) across(v ? "line" : "line zero", Y(v));
  across("line base", base);
  // each day's reports, as tall as the companies that filed that day are large
  const tall = (part) => Math.min(STRIP - 12, (part / 250) * (STRIP - 12));
  s.days.forEach((d, k) => {
    if (d.at > day) return;
    const before = s.days[k - 1] ?? { halfPart: 0, yearPart: 0 }, half = d.halfPart - before.halfPart, year = d.yearPart - before.yearPart, wide = narrow ? 2 : 4;
    if (half > 0) out.push(["rect", { class: "l half", x: n(X(d.at) - wide / 2), y: n(base - tall(half)), width: wide, height: n(tall(half)) }]);
    if (year > 0) out.push(["rect", { class: "l whole", x: n(X(d.at) - wide / 2), y: n(base - tall(year)), width: wide, height: n(tall(year)) }]);
  });
  // the range so far, in steps: it moves only when somebody files
  const seen = s.days.filter((d) => d.at <= day), ends = [...seen.slice(1).map((d) => d.at), day], now = on(s, day)[way];
  const edgeOf = (k) => seen.map((d, i) => `${n(X(d.at))} ${n(Y(d[way][k]))}L${n(X(ends[i]))} ${n(Y(d[way][k]))}`);
  const back = [...seen].map((d, i) => `${n(X(ends[i]))} ${n(Y(d[way][0]))}L${n(X(d.at))} ${n(Y(d[way][0]))}`).reverse();
  out.push(["path", { class: "l band", d: `M${[...edgeOf(2), ...back].join("L")}z` }], ["path", { class: "l middle", d: `M${edgeOf(1).join("L")}` }]);
  if (over(s, day)) {
    const y = Y(s.truth);
    out.push(["path", { class: "l came", d: `M${n(left)} ${n(y)}H${n(W - edge)}` }], ["circle", { class: "l dot", cx: n(W - edge), cy: n(y), r: 8 }]);
    text("l big", W - edge, s.truth < seen[Math.floor(seen.length * 0.8)][way][1] ? y + 34 : y - 18, w.came(w.change(s.truth, target)), "end"); // on the side away from the range
  } else {
    const flip = W - x < (narrow ? 92 : 130), clear = x + (narrow ? 78 : 104);
    if (!flip && clear < W - edge) for (const k of [0, 2]) out.push(["path", { class: "r ahead", d: `M${n(clear)} ${n(Y(now[k]))}H${n(W - edge)}` }]);
    out.push(["path", { class: "now", d: `M${n(x)} ${n(Y(now[2]) - 1)}V${n(Y(now[0]) + 1)}` }]);
    // three numbers at least a line apart; on the other side of the hand where the open ground is too small for them
    const at = flip ? x - 14 : x + 14, gap = 24, mid = Y(now[1]), ys = [Math.max(mid + gap, Y(now[0]) + 5), mid, Math.min(mid - gap, Y(now[2]) + 5)];
    now.forEach((v, k) => text(`${flip ? "l" : "r"} ${k === 1 ? "big" : "num"}`, at, ys[k] + (k === 1 ? 7 : 5), w.change(v, target), flip ? "end" : "start"));
  }
  for (const v of LINES[target]) text(`l tick`, left - 8, Y(v) + 5, v ? w.change(v, target, 0) : w.last, "end");
  // the month under the hand steps aside
  const months = [[7, 0], [10, 0], [1, 1], [4, 1], [7, 1]];
  for (const [m, after] of months) { const at = Date.UTC(s.year + after, m - 1, 1) / 864e5, mx = Math.min(X(at), W - edge); if (at <= s.to + 1 && Math.abs(mx - x) > (narrow ? 34 : 38)) text(`${over(s, day) ? "l" : side(at)} tick`, mx, H - 9, w.month(m), m === 7 && after && s.to < at + 5 ? "end" : m === 7 && !after ? "start" : "middle"); }
  return { shapes: out, x, y: base, base, day: (px) => Math.round(s.from + ((px - left) / (W - edge - left)) * (s.to - s.from)) };
}
