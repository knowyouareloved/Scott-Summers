// "When is the total known?" in the browser. The visitor pulls the day; tide.js says what was known on it, draw.js draws it.
import { readTide, on, over } from "./tide.js";
import { picture } from "./draw.js";
import { WORDS, change, spoken } from "./words.js";

const lang = document.documentElement.lang === "ja" ? "ja" : "en", w = WORDS[lang], $ = (id) => document.getElementById(id), NS = "http://www.w3.org/2000/svg";
const host = $("tide"), flow = $("flow"), svg = $("picture"), choose = $("choose"), ways = $("ways"), play = $("play"), calm = matchMedia("(prefers-reduced-motion: reduce)");
const shape = ([tag, attrs, text]) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); if (text) el.textContent = text; return el; };
const h = (cls, text = "") => { const el = document.createElement("span"); el.className = cls; el.textContent = text; return el; };

const handle = document.createElement("div"); handle.className = "handle unset";
for (const [k, v] of Object.entries({ role: "slider", tabindex: "0", "aria-label": w.slider, "aria-orientation": "horizontal" })) handle.setAttribute(k, v);
handle.append(h("pull", w.pull), h("knob")); for (const el of handle.children) el.setAttribute("aria-hidden", "true");

let tide, figure, way, s, day, drawn, running = 0;
const clamp = (v) => Math.max(s.first, Math.min(s.last, Math.round(v)));

function draw() {
  const W = flow.clientWidth, H = flow.clientHeight; if (!W) return;
  drawn = picture({ W, H, edge: parseFloat(getComputedStyle(choose).paddingLeft), s, target: figure, way, day, w });
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.replaceChildren(...drawn.shapes.map(shape)); svg.setAttribute("aria-label", w.picture(s.year, figure));
  handle.style.left = `${drawn.x}px`; handle.style.top = `${drawn.y}px`;
  const d = on(s, day), now = spoken(w, s, figure, way, day, tide.panel_day), end = over(s, day);
  $("who").textContent = now.who; $("small").textContent = now.small; $("says").textContent = now.says; $("more").textContent = now.more.join(lang === "ja" ? "" : " "); $("kept").textContent = w.kept(figure, tide.targets[figure].way);
  const parts = { whole: d.yearPart, half: d.halfPart - d.yearPart, none: 1000 - d.halfPart };
  for (const el of $("bar").children) { el.style.width = `${parts[el.dataset.k] / 10}%`; el.hidden = !parts[el.dataset.k]; }
  for (const li of $("shares").children) li.firstElementChild.textContent = w.part(parts[li.dataset.k]);
  for (const [k, v] of Object.entries({ "aria-valuemin": s.first, "aria-valuemax": s.last, "aria-valuenow": day, "aria-valuetext": end ? w.valueEnd(now.who, change(s.truth, figure)) : w.value(now.who, change(d[way][0], figure), change(d[way][2], figure)) })) handle.setAttribute(k, v);
}
/** Another year keeps the place of the hand in the season, as far as that season goes. */
function pick(say) {
  const kept = s ? (day >= s.last && !s.open ? Infinity : day - s.from) : null;
  figure = choose.elements.figure.value; way = ways.elements.way.value; s = tide.targets[figure].years[choose.elements.year.value];
  day = clamp(s.from + (kept ?? 183)); draw();
  if (say) $("status").textContent = `${w.figure[figure]}, ${w.year(s.year)}. ${$("says").textContent}`;
}
const put = (v) => { stop(); handle.classList.remove("unset"); day = clamp(v); draw(); };
function stop() { if (!running) return; cancelAnimationFrame(running); clearTimeout(running); running = 0; play.textContent = w.play; $("status").textContent = $("says").textContent; }
function run() {
  if (running) return stop();
  if (day >= s.last) day = s.first;
  handle.classList.remove("unset"); play.textContent = w.stop;
  if (calm.matches) { const step = () => { day = clamp(day + 30); draw(); if (day >= s.last) stop(); else running = setTimeout(step, 900); }; running = setTimeout(step, 300); return; }
  // a hidden tab gets no frames: the year waits there and does not leap when the reader comes back
  let at = day, was = performance.now(); const tick = (t) => { at += Math.max(0, Math.min(250, t - was)) / 38; was = t; day = clamp(at); draw(); if (day >= s.last) stop(); else running = requestAnimationFrame(tick); };
  running = requestAnimationFrame(tick);
}

let grip = null;
handle.addEventListener("pointerdown", (e) => { if (e.button > 0) return; e.preventDefault(); handle.focus({ preventScroll: true }); handle.setPointerCapture(e.pointerId); grip = { id: e.pointerId, off: e.clientX - flow.getBoundingClientRect().left - drawn.x }; });
handle.addEventListener("pointermove", (e) => { if (grip?.id === e.pointerId) put(drawn.day(e.clientX - grip.off - flow.getBoundingClientRect().left)); });
for (const e of ["pointerup", "pointercancel"]) handle.addEventListener(e, () => { grip = null; });
svg.addEventListener("click", (e) => put(drawn.day(e.clientX - flow.getBoundingClientRect().left)));
handle.addEventListener("keydown", (e) => {
  const next = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key], far = { PageUp: 30, PageDown: -30 }[e.key];
  if (!next && !far && e.key !== "Home" && e.key !== "End") return;
  e.preventDefault();
  if (next) put((next > 0 ? s.days.find((d) => d.at > day) : s.days.findLast((d) => d.at < day))?.at ?? (next > 0 ? s.last : s.first)); // from one day with a report to the next
  else put(far ? day + far : e.key === "Home" ? s.first : s.last);
});

try {
  const answer = await fetch(new URL("tide.json", import.meta.url));
  if (!answer.ok) throw new Error(`tide.json: ${answer.status}`);
  tide = readTide(await answer.json());
  flow.append(handle); flow.dataset.ready = host.dataset.ready = "";
  for (const el of [choose, ways]) { el.hidden = false; el.addEventListener("submit", (e) => e.preventDefault()); }
  const asked = () => { const y = location.hash.match(/^#(\d{4})$/)?.[1]; if (!tide.targets.R.years[y]) return false; choose.elements.year.value = y; return true; };
  asked(); addEventListener("hashchange", () => { if (asked()) { stop(); pick(true); } });
  choose.addEventListener("change", (e) => { stop(); if (e.target.name === "figure") ways.elements.way.value = tide.targets[choose.elements.figure.value].way; pick(true); });
  ways.addEventListener("change", () => { stop(); pick(true); });
  play.addEventListener("click", run); pick(false);
  new ResizeObserver(draw).observe(flow); document.fonts?.ready.then(draw);
} catch (e) { console.warn(e); $("says").textContent = w.lost; }
