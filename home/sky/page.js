// "The sky at half-year" in the browser: the picture on a canvas, the finding, the zoom and the table. The rules are in sky.js.
import { readSky, summary, view, hold, place, radius, nearest, toward, along, marks, find } from "./sky.js";
import { WORDS } from "./words.js";

const lang = document.documentElement.lang === "ja" ? "ja" : "en", w = WORDS[lang], $ = (id) => document.getElementById(id), calm = matchMedia("(prefers-reduced-motion: reduce)");
const host = $("sky"), map = $("map"), canvas = $("canvas"), pen = canvas.getContext("2d"), years = $("years"), seek = $("seek"), tools = $("tools"), q = $("q"), table = $("table"), link = lang === "ja" ? "ja.html" : "";
const INK = "#0d1b23", STAR = "#e8eff1", FAINT = "#9db0b9", SUN = "#ffd23f", FONT = getComputedStyle(document.body).fontFamily;
const h = (tag, props = {}, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k === "click") el.addEventListener("click", v); else el.setAttribute(k, v); el.append(...kids); return el; };

let sky, year, chosen = null, industry = null, eye = hold({ x: 0.07, y: 0.07, zoom: 1 }), v, before = null, began = 0, frame = 0, playing = 0;
const stars = () => sky.years[year], own = () => (chosen === null ? undefined : stars().find((s) => s.i === chosen));
const small = () => map.clientWidth < 700;

// ---------- the picture ----------
/** Where a star is at this moment: on its way from the year before, if there was one. */
function moving(now) {
  const t = before ? Math.min(1, (now - began) / 900) : 1, e = t < 1 ? 1 - (1 - t) ** 3 : 1;
  if (t >= 1) before = null;
  return stars().map((s) => { const from = before?.get(s.i); return { ...s, alpha: before && !from ? e : 1, ...(from ? { x: from.x + (s.x - from.x) * e, y: from.y + (s.y - from.y) * e } : {}) }; });
}
function dot(x, y, r, open) { pen.beginPath(); pen.arc(x, y, r, 0, 7); if (open) pen.stroke(); else pen.fill(); }
function text(s, x, y, { align = "left", color = FAINT, size = 14, weight = 400 } = {}) { pen.font = `${weight} ${size}px ${FONT}`; pen.textAlign = align; pen.fillStyle = color; pen.fillText(s, x, y); }
function draw(now = performance.now()) {
  frame = 0;
  const W = map.clientWidth, H = map.clientHeight, dpr = Math.min(devicePixelRatio || 1, 3), open = year === sky.open;
  if (!W || !H) return;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  v = view(W, H, small() ? { left: 16, right: 52, top: 40, bottom: 58 } : { left: 36, right: 84, top: 44, bottom: 60 }, eye);
  pen.setTransform(dpr, 0, 0, dpr, 0, 0); pen.globalAlpha = 1; pen.fillStyle = INK; pen.fillRect(0, 0, W, H);
  // the grid: whole percentages, the bottom and the right edge
  const lo = [v.x(v.pad.left), v.y(H - v.pad.bottom)], hi = [v.x(W - v.pad.right), v.y(v.pad.top)];
  pen.lineWidth = 1; pen.strokeStyle = FAINT;
  for (const [axis, p] of [...marks(lo[0], hi[0], small() ? 5 : 9).map((p) => ["x", p]), ...marks(lo[1], hi[1], 8).map((p) => ["y", p])]) {
    const at = Math.log(1 + p / 100), s = `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`, x = v.X(at), y = v.Y(at);
    pen.globalAlpha = p === 0 ? 0.5 : 0.13; pen.beginPath();
    if (axis === "x") { pen.moveTo(x, v.pad.top - 8); pen.lineTo(x, H - v.pad.bottom + 8); } else { pen.moveTo(v.pad.left - 8, y); pen.lineTo(W - v.pad.right + 8, y); }
    pen.stroke(); pen.globalAlpha = 1;
    if (axis === "x") text(s, x, H - v.pad.bottom + 24, { align: "center" }); else text(s, W - 10, y + 5, { align: "right" });
  }
  text(w.axisX, W - v.pad.right, H - 10, { align: "right" }); text(w.axisY, W - 10, 22, { align: "right" });
  pen.save(); pen.beginPath(); pen.rect(v.pad.left - 14, v.pad.top - 14, W - v.pad.left - v.pad.right + 28, H - v.pad.top - v.pad.bottom + 28); pen.clip();
  pen.setLineDash([2, 7]); pen.lineWidth = 2; pen.strokeStyle = STAR; pen.globalAlpha = 0.75; pen.beginPath(); pen.moveTo(v.X(-3), v.Y(-3)); pen.lineTo(v.X(3), v.Y(3)); pen.stroke(); pen.setLineDash([]);
  // the stars
  const list = moving(now), n = list.length, mark = (s) => (industry === null ? false : sky.companies[s.i].sector === industry), quiet = industry !== null || chosen !== null;
  const room = Math.min(1, (W * H / 6e5) ** 0.35); let out = 0; // a small picture has smaller stars
  for (const pass of [false, true]) for (const s of list) {
    if (mark(s) !== pass || s.i === chosen) continue;
    const p = place(s, v), r = radius(s.size, n, eye.zoom) * room; out += p.out;
    if (p.out && eye.zoom > 1) continue; // only the whole sky keeps the far ones at its edge
    pen.fillStyle = pen.strokeStyle = pass ? SUN : STAR; pen.lineWidth = 1.5;
    if (r > 2.6 && !open && !quiet) { pen.globalAlpha = 0.1 * s.alpha; dot(p.px, p.py, r * 2.1, false); }
    pen.globalAlpha = (pass ? 1 : quiet ? 0.36 : 0.86) * s.alpha * (p.out ? 0.6 : 1); dot(p.px, p.py, r, open);
  }
  pen.restore(); pen.globalAlpha = 1;
  // the middle company, as a cross
  const sum = summary(list), mx = v.X(sum.x), my = v.Y(sum.y);
  if (!quiet && chosen === null && mx > 0 && mx < W && my > 0 && my < H) {
    pen.strokeStyle = SUN; pen.lineWidth = 3; pen.beginPath(); pen.moveTo(mx - 13, my); pen.lineTo(mx + 13, my); pen.moveTo(mx, my - 13); pen.lineTo(mx, my + 13); pen.stroke();
    label(w.middle, mx + 20, my + 24);
  }
  if (chosen !== null) constellation(list, open);
  canvas.dataset.out = out;
  if (before) ask();
}
function label(s, x, y, color = SUN) { pen.font = `700 15px ${FONT}`; const wide = pen.measureText(s).width, at = Math.min(x, v.W - wide - 8); pen.fillStyle = INK; pen.globalAlpha = 0.82; pen.fillRect(at - 5, y - 16, wide + 10, 22); pen.globalAlpha = 1; text(s, at, y, { color, size: 15, weight: 700 }); }
const wide = (s) => { pen.font = `700 15px ${FONT}`; return pen.measureText(s).width; };
/** A company's years, joined up in their order. The year on show is the big one. */
function constellation(list, open) {
  const path = Object.entries(sky.years).map(([y, all]) => [+y, all.find((s) => s.i === chosen)]).filter(([, s]) => s).map(([y, s]) => [y, y === year ? list.find((x) => x.i === chosen) : s]);
  pen.strokeStyle = SUN; pen.lineWidth = 1.5; pen.globalAlpha = 0.65; pen.beginPath();
  for (const [k, [, s]] of path.entries()) { const p = place(s, v); if (k) pen.lineTo(p.px, p.py); else pen.moveTo(p.px, p.py); }
  pen.stroke(); pen.globalAlpha = 1;
  const taken = [], named = path.some(([y]) => y === year) ? year : path.at(-1)?.[0]; // no star this year: the name stands at its last one
  for (const [y, s] of [...path].sort((a, b) => (b[0] === named) - (a[0] === named))) {
    const p = place(s, v), on = y === year; pen.fillStyle = pen.strokeStyle = SUN; pen.lineWidth = 2;
    dot(p.px, p.py, on ? 8 : 4, y === sky.open);
    if (on) { pen.globalAlpha = 0.5; dot(p.px, p.py, 14, true); pen.globalAlpha = 1; }
    const box = [p.px + (on ? 20 : 9), p.py + (on ? 5 : -6)];
    const says = y === named ? `${sky.companies[chosen][lang]} ${y}` : String(y), to = box[0] + wide(says);
    if (taken.some((t) => box[0] < t.to && t.from < to && Math.abs(t.y - box[1]) < 17)) continue; // the year on show came first
    taken.push({ from: box[0], to, y: box[1] }); if (y === named) label(says, ...box); else text(says, ...box, { color: SUN, size: 13 });
  }
}
const ask = () => { frame ||= requestAnimationFrame(draw); };

// ---------- what is said ----------
function say() {
  const s = own(), open = year === sky.open, c = chosen === null ? null : sky.companies[chosen], group = industry === null ? stars() : stars().filter((x) => sky.companies[x.i].sector === industry), name = w.year(year), sum = summary(group);
  canvas.setAttribute("aria-label", ""); map.setAttribute("aria-label", c && s ? w.star(c, s, open) : w.picture(summary(stars())));
  $("name").textContent = c ? c[lang] : industry === null ? name : sky.sectors[industry][lang === "ja" ? 2 : 1];
  $("says").textContent = c ? (s ? w.here(s, name, open) : w.notHere(c[lang], year)) : group.length ? w.sky(sum, industry === null ? "" : name) : w.nobody(year);
  const lost = +canvas.dataset.out || 0;
  $("more").textContent = c ? w.ownYears : [open ? w.open(sky.locked_on) : group.length ? w.band(sum) : "", industry === null && eye.zoom === 1 ? w.out(lost) : "", industry === null ? w.unread(sky.unread) : ""].filter(Boolean).join(" ");
  const links = $("links"); links.hidden = !c || sky.test;
  if (c) links.replaceChildren(h("a", { href: `../../tokyo-comps/#${c.code}${lang === "ja" ? "&lang=ja" : ""}` }, w.openComps));
}
const sectorRow = (tbody) => {
  const k = +tbody.dataset.k, group = stars().filter((s) => sky.companies[s.i].sector === k), sum = summary(group), row = tbody.rows[0], button = row.cells[0].firstElementChild, cells = [String(sum.n), w.pct(sum.x), w.pct(sum.y), `${w.pct(sum.low)} ${table.dataset.to} ${w.pct(sum.high)}`];
  tbody.hidden = !sum.n; if (!sum.n) return;
  cells.forEach((s, i) => { row.cells[i + 1].textContent = s; });
  while (tbody.rows.length > 1) tbody.rows[1].remove();
  if (button.getAttribute("aria-expanded") === "true") tbody.append(...group.sort((a, b) => b.y - b.x - (a.y - a.x) || a.i - b.i).map((s) => { const c = sky.companies[s.i]; return h("tr", { class: "one" }, h("th", { scope: "row" }, h("button", { type: "button", class: "plain", click: () => { choose(c.i); look(); } }, c[lang])), h("td", { class: "no" }), ...[s.x, s.y, s.y - s.x].map((x, i) => h("td", { "data-head": i < 2 ? row.cells[i + 2].dataset.head : "" }, w.pct(x)))); }));
};
function ledger() { $("caption").textContent = $("caption").textContent.replace(/\d{4}/, year); for (const b of table.tBodies) sectorRow(b); }
const look = () => { host.scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" }); map.focus({ preventScroll: true }); };

// ---------- what can be done ----------
function show(y) {
  if (y === year) return;
  before = year && !calm.matches ? new Map(stars().map((s) => [s.i, s])) : null; began = performance.now();
  year = y; host.dataset.year = y; years.elements.year.value = String(y);
  draw(); say(); ledger();
}
function choose(i) { chosen = i; draw(); say(); const s = own(); if (s && eye.zoom > 1 && place(s, v).out) { eye = hold({ ...eye, x: s.x, y: s.y }); draw(); } }
function zoom(by, px = v.W / 2, py = v.H / 2) {
  const x = v.x(px), y = v.y(py), z = Math.max(1, Math.min(24, eye.zoom * by)), k = eye.zoom / z; // the point under the finger stays there
  eye = hold({ x: x + (eye.x - x) * k, y: y + (eye.y - y) * k, zoom: z }); host.classList.toggle("near", eye.zoom > 1); draw(); say();
}
function whole() { eye = hold({ x: 0.07, y: 0.07, zoom: 1 }); host.classList.remove("near"); draw(); say(); }

const fingers = new Map(); let pinch = 0, moved = 0;
const spot = (e) => { const b = map.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
map.addEventListener("pointerdown", (e) => { if (e.button > 0) return; if (!fingers.size) moved = 0; fingers.set(e.pointerId, spot(e)); if (eye.zoom > 1 || fingers.size > 1) for (const id of fingers.keys()) try { map.setPointerCapture(id); } catch { /* the finger has gone */ } });
map.addEventListener("pointermove", (e) => {
  const at = spot(e), was = fingers.get(e.pointerId);
  if (!was) { map.style.cursor = nearest(stars(), v, ...at, 14) ? "pointer" : ""; return; }
  fingers.set(e.pointerId, at); moved += Math.hypot(at[0] - was[0], at[1] - was[1]);
  if (fingers.size === 2) { const [a, b] = [...fingers.values()], far = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(far / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = far; moved = 99; } else if (eye.zoom > 1) { eye = hold({ ...eye, x: eye.x - (v.x(at[0]) - v.x(was[0])), y: eye.y - (v.y(at[1]) - v.y(was[1])) }); ask(); }
});
for (const k of ["pointerup", "pointercancel", "pointerleave"]) map.addEventListener(k, (e) => { fingers.delete(e.pointerId); pinch = 0; });
map.addEventListener("click", (e) => { if (moved > 8) return; const s = nearest(stars(), v, ...spot(e)); choose(s ? s.i : null); });
map.addEventListener("dblclick", (e) => zoom(2, ...spot(e)));
// the wheel belongs to the page; with Ctrl (or two fingers on a trackpad) it belongs to the map
map.addEventListener("wheel", (e) => { if (!e.ctrlKey) return; e.preventDefault(); zoom(Math.exp(-e.deltaY / 200), ...spot(e)); }, { passive: false });
map.addEventListener("keydown", (e) => {
  const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (own() && (e.key === "PageDown" || e.key === "PageUp")) { e.preventDefault(); return choose(along(stars(), own(), e.key === "PageDown" ? 1 : -1).i); }
  if (way) { e.preventDefault(); const s = own(), next = s ? toward(stars(), s, v, way) : nearest(stars(), v, v.W / 2, v.H / 2, Infinity); if (next) choose(next.i); } else if (e.key === "+" || e.key === "=") zoom(1.6); else if (e.key === "-") zoom(1 / 1.6); else if (e.key === "0") whole(); else if (e.key === "Escape") choose(null);
});
const stop = () => { clearInterval(playing); playing = 0; $("play").textContent = w.play; };
$("play").addEventListener("click", () => {
  if (playing) return stop();
  const all = Object.keys(sky.years).map(Number); let k = 0; show(all[0]); $("play").textContent = w.stop;
  playing = setInterval(() => { k += 1; if (k < all.length) show(all[k]); if (k >= all.length - 1) stop(); }, 1900);
});
function hits() {
  const all = find(sky.companies, q.value, Infinity), found = all.slice(0, 8);
  $("hits").replaceChildren(...found.map((c) => h("li", {}, h("button", { type: "button", click: () => { q.value = ""; hits(); choose(c.i); look(); } }, `${c[lang]} `, h("small", {}, c.code)))));
  $("found").textContent = q.value.trim() ? (found.length ? w.found(all.length, found.length) : w.none) : "";
}

try {
  const answer = await fetch(new URL("sky.json", import.meta.url));
  if (!answer.ok) throw new Error(`sky.json: ${answer.status}`);
  sky = readSky(await answer.json());
  if (sky.test) host.prepend(h("p", { class: "trial" }, w.trial));
  for (const el of [map, seek, years, tools]) el.hidden = false;
  for (const [k, x] of Object.entries({ tabindex: "0", role: "application" })) map.setAttribute(k, x);
  canvas.setAttribute("aria-hidden", "true");
  for (const b of table.tBodies) { const th = b.rows[0].cells[0]; th.replaceChildren(h("button", { type: "button", class: "plain", "aria-expanded": "false", click: (e) => { const on = e.target.getAttribute("aria-expanded") !== "true"; e.target.setAttribute("aria-expanded", on); sectorRow(b); } }, th.textContent)); }
  years.addEventListener("change", () => { stop(); show(+years.elements.year.value); });
  $("industry").addEventListener("change", (e) => { industry = e.target.value === "" ? null : +e.target.value; chosen = null; draw(); say(); });
  q.addEventListener("input", hits);
  for (const f of [years, tools]) f.addEventListener("submit", (e) => e.preventDefault());
  seek.addEventListener("submit", (e) => { e.preventDefault(); $("hits").querySelector("button")?.click(); });
  $("in").addEventListener("click", () => zoom(1.6)); $("out").addEventListener("click", () => zoom(1 / 1.6)); $("whole").addEventListener("click", whole);
  // a year, a code or both, compared as they stand: a damaged address asks for nothing
  const asked = () => { const parts = location.hash.slice(1).split(/\/|%2F/i); return { y: Object.keys(sky.years).find((x) => parts.includes(x)), c: sky.companies.find((x) => parts.includes(x.code)) }; };
  if ($("industry").value !== "") industry = +$("industry").value;
  show(+(asked().y ?? years.elements.year.value));
  if (asked().c) choose(asked().c.i);
  addEventListener("hashchange", () => { const { y, c } = asked(); if (y || c) stop(); if (y) show(+y); if (c) choose(c.i); });
  new ResizeObserver(() => draw()).observe(map);
  document.fonts?.ready.then(() => { draw(); say(); });
  host.dataset.ready = "";
} catch (e) { console.warn(e); $("more").textContent = w.lost; }
