// The picture of a year, as a list of shapes: the page draws them (play.js), and so does the script that writes
// the still picture for readers without JavaScript (build.mjs). Time runs left to right; the middle is the half year.
// Class "l" is on the reported side, "r" on the side that is still open (styles.css gives each its ink).

/** Where things are. The two sides are equally wide, so the half year stands exactly in the middle. */
export function frame(W, H, m, top) {
  const X = (t) => m.x + t * (W - 2 * m.x), Y = (v) => H - m.b - (v / top) * (H - m.b - m.t);
  return { W, H, m, top, X, Y, at: (y) => ((H - m.b - y) / (H - m.b - m.t)) * top };
}
/** The top of the scale. It is worked out from what the player can see, so it gives nothing away. */
export const roof = (r, ...shown) => Math.max(1.2 * Math.max(100, r.sum), ...shown.map((v) => 1.06 * v));

const line = (cls, f, ...pts) => ["polyline", { class: cls, points: pts.map(([t, v]) => `${f.X(t).toFixed(1)},${f.Y(v).toFixed(1)}`).join(" ") }];
const word = (cls, x, y, text, anchor = "start") => ["text", { class: cls, x: x.toFixed(1), y: y.toFixed(1), "text-anchor": anchor }, text];

/** r: a round of game.js; guess: a number or null; shown: whether the year is known. w: { start, half, full, last }. */
export function shapes(f, r, { guess = null, shown = false, w }) {
  const { X, Y } = f, base = Y(0), out = [];
  const n = (v) => v.toFixed(1);
  // the calendar
  out.push(["line", { class: "l axis", x1: X(0), x2: X(0.5), y1: base, y2: base }], ["line", { class: "r axis", x1: X(0.5), x2: X(1), y1: base, y2: base }]);
  out.push(word("l cal", X(0), base + 20, w.start), word("l cal", X(0.5) - 8, base + 20, w.half, "end"), word("r cal", X(1), base + 20, w.full, "end"));
  if (f.short) out.splice(2, 1); // no room for the word "Start" under a short line, and the least needed
  // last year, whole
  out.push(line("l last", f, [0, 0], [0.5, r.last]), line("r last", f, [0.5, r.last], [1, 100]));
  // this year, up to the half
  out.push(line("l year", f, [0, 0], [0.5, r.half]));
  if (shown) {
    out.push(["line", { class: "r range", x1: X(1), x2: X(1), y1: Y(r.low), y2: Y(r.high) }]);
    out.push(line("r sum", f, [0.5, r.half], [1, r.sum]));
    if (guess !== null) out.push(line("r guess", f, [0.5, r.half], [1, guess]), ["circle", { class: "r guess-dot", cx: X(1), cy: Y(guess), r: 7 }]);
    out.push(line("r year drawn", f, [0.5, r.half], [1, r.full]), ["circle", { class: "r dot", cx: X(1), cy: Y(r.full), r: 6 }]);
  } else if (guess !== null) out.push(line("r guess", f, [0.5, r.half], [1, guess]));
  out.push(["circle", { class: "l dot", cx: X(0.5), cy: Y(r.half), r: 6 }]);
  // the two figures of the first half: the higher one above and left, the lower one below and right, clear of every line
  const now = [r.half, "num", n(r.half)], was = [r.last, "num was", `${w.last} ${n(r.last)}`], [hi, lo] = r.half >= r.last ? [now, was] : [was, now];
  out.push(word(`l ${hi[1]}`, X(0.5) - 12, Y(hi[0]) - 11, hi[2], "end"), word(`r ${lo[1]}`, X(0.5) + 12, Y(lo[0]) + 22, lo[2]));
  // the year ends, in the right margin, at least a line apart
  const ends = [[Y(100), "100", "r num was"]];
  if (shown) ends.push([Y(r.full), n(r.full), "r num"]);
  ends.sort((a, b) => a[0] - b[0]);
  if (ends.length === 2 && ends[1][0] - ends[0][0] < 18) { const mid = (ends[0][0] + ends[1][0]) / 2; ends[0][0] = mid - 9; ends[1][0] = mid + 9; }
  for (const [y, text, cls] of ends) out.push(word(cls, X(1) + (shown ? 14 : 22), y + 6, text));
  return out;
}
