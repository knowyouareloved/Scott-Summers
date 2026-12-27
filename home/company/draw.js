// The pictures of "Who is closer?" as lists of shapes. page.mjs writes the first ones into the HTML, page.js draws in the browser.

/** One mark for each: a square for the company, a dot for the model, a dashed and a whole line for the two sums. */
export const MARK = {
  said: (x, y, r) => ["rect", { class: "m-said", x: x - r, y: y - r, width: 2 * r, height: 2 * r }],
  model: (x, y, r) => ["circle", { class: "m-model", cx: x, cy: y, r }],
  share: (x, y, r) => ["path", { class: "m-share", d: `M${x} ${y - 1.5 * r}v${3 * r}` }],
  rest: (x, y, r) => ["path", { class: "m-rest", d: `M${x} ${y - 1.5 * r}v${3 * r}` }],
};
export const REACH = 0.12; // the list shows 12% to either side of the point halfway
const W = 400, H = 34;
/** One company's line in the list: the middles around the point halfway between the outer two. */
export function strip(list, { mid }, outcome = null) {
  const X = (v) => W / 2 + Math.max(-1, Math.min(1, (v / mid - 1) / REACH)) * (W / 2 - 10), out = [["path", { class: "axis", d: `M0 ${H / 2}h${W}` }]];
  const at = list.map((v) => X(v.at));
  out.push(["path", { class: "between", d: `M${Math.min(...at).toFixed(1)} ${H / 2}H${Math.max(...at).toFixed(1)}` }]);
  for (const v of list) out.push(MARK[v.id](+X(v.at).toFixed(1), H / 2, 6));
  if (outcome !== null) out.push(["path", { class: "m-end", d: `M${X(outcome).toFixed(1)} 1v${H - 2}` }]);
  return { W, H, shapes: out };
}

/** The ruler. ys: the height of each statement's row on the yellow; x: where the open ground begins; end: null before a pull. */
export function ruler({ W: width, H: height, x, narrow, range, list, ys, cut, lit, end, labels, hide }) {
  const Y = (v) => 16 + ((range[1] - v) / (range[1] - range[0])) * (height - 32), at = x + (narrow ? 44 : (width - x) * 0.3), wide = narrow ? 24 : 40, out = [], n = (v) => v.toFixed(1);
  for (const v of list) {
    const y = ys[v.id], to = Y(v.at), bend = (at - x) * 0.55;
    out.push(["path", { class: `say s-${v.id}${lit.includes(v.id) ? " lit" : ""}`, d: `M${n(x)} ${n(y)}C${n(x + bend)} ${n(y)} ${n(at - bend)} ${n(to)} ${n(at)} ${n(to)}` }]);
  }
  for (const g of cut) {
    const top = Y(g.to), low = Y(g.from), on = lit.length > 0 && g.id === lit.join("+");
    out.push(["rect", { class: `ground${on ? " lit" : ""}`, x: n(at), y: n(top), width: wide, height: n(low - top) }]);
    if (low - top > 26 && !g.id.includes("+") && !(end !== null && Math.abs((top + low) / 2 - Y(end)) < 30)) { const [tag, a] = MARK[g.id](+n(at + wide / 2), +n((top + low) / 2), 5); out.push([tag, { ...a, class: `${a.class}${on ? " on" : ""}` }]); }
  }
  // the model's nineteen points: the year is as likely to end between any two neighbours as between any other two
  const model = list.find((v) => v.id === "model"), r = narrow ? 2.6 : 4, rows = [];
  for (const q of model?.q ?? []) {
    let k = 0; const y = Y(q);
    while (rows[k] !== undefined && rows[k] - y < 2 * r + 0.8) k += 1;
    rows[k] = y; out.push(["circle", { class: "nineteen", cx: n(at + wide + 9 + r + k * (2 * r + 1.5)), cy: n(y), r }]);
  }
  const text = at + wide + 9 + (rows.length + 1) * (2 * r + 1.5) + (narrow ? 6 : 14);
  for (const [v, s] of labels) if (!hide || Math.abs(Y(v) - Y(end)) > 26) out.push(["text", { class: "tick", x: n(text), y: n(Y(v) + 5) }, s]);
  if (end !== null) { const near = list.find((v) => v.id === lit[0]); out.push(["path", { class: "off", d: `M${n(at)} ${n(Y(near.at))}V${n(Y(end))}` }]); }
  return { shapes: out, Y, at: at + wide / 2, text, value: (y) => range[1] - ((y - 16) / (height - 32)) * (range[1] - range[0]) };
}
