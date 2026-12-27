// "Who is closer?" in the browser. The visitor pulls the end of the year; contest.js says who is closest there, draw.js draws it.
import { readContest, pointOf, voices, closest, distance, score, grounds, reach, ticks } from "./contest.js";
import { ruler, MARK } from "./draw.js";
import { WORDS, yen, when } from "./words.js";
import { day } from "../words.js";

const lang = document.documentElement.lang === "ja" ? "ja" : "en", w = WORDS[lang], $ = (id) => document.getElementById(id);
const host = $("contest"), stage = $("stage"), rows = $("voices"), picture = $("ruler"), given = $("given"), ways = $("ways"), NS = "http://www.w3.org/2000/svg";
const svg = ([tag, attrs, text]) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); if (text) el.textContent = text; return el; };
const h = (tag, cls, text = "") => { const el = document.createElement(tag); if (cls) el.className = cls; el.textContent = text; return el; };

const handle = h("div", "handle"), hint = h("span", "pull", w.pull), tag = h("span", "handle-v"), knob = h("span", "knob");
for (const el of [hint, tag, knob]) el.setAttribute("aria-hidden", "true");
for (const [k, v] of Object.entries({ role: "slider", tabindex: "0", "aria-label": w.slider, "aria-orientation": "vertical" })) handle.setAttribute(k, v);
handle.append(hint, tag, knob);

let file, company, figure = "R", way = "middle", end = null, list, range, drawn;
const miss = (v, x) => (way === "range" ? score(v, x, file.levels) : distance(v, x));
const y = (v) => yen(v, lang), part = (v) => `${((100 * v) / Math.abs(company[figure].last)).toFixed(1)}%`;

function statements() {
  const f = company[figure], row = (id, value, note) => {
    const li = h("li"); li.dataset.who = id;
    const mark = svg(["svg", { class: "mark", viewBox: "0 0 16 18", "aria-hidden": "true" }]); mark.append(svg(MARK[id](8, 9, 5)));
    li.append(mark, h("b", "", w.who[id]), " ", h("span", "v", value), " ", h("small", "", note));
    return li;
  };
  const own = f.said, about = { said: when(own, w, lang), model: w.how.model[figure], share: w.how.share, rest: w.how.rest };
  rows.replaceChildren(...list.map((v) => row(v.id, v.id === "said" ? w.said.figure(own, y) : y(v.at), about[v.id])));
  if (!list.some((v) => v.id === "said")) rows.append(row("said", "", about.said));
}
/** How high the ruler may begin: right under the longest sentence that this company, figure and way of comparing can bring. */
function rise() {
  const kept = end, about = host.querySelector(".about"); let low = 0;
  for (const at of [null, range[0], range[1], ...list.map((v) => v.at), ...list.map((v) => (v.at + range[1]) / 2)]) { if (company[figure].outcome === null) end = at; words(); low = Math.max(low, $("chose").getBoundingClientRect().bottom, $("best").getBoundingClientRect().bottom); }
  end = kept; words();
  stage.style.setProperty("--up", `${Math.max(0, Math.round(about.getBoundingClientRect().bottom - low - 14))}px`);
}
function draw() {
  const box = stage.getBoundingClientRect(), W = box.width, H = box.height, x = W / 2, ys = {}, f = company[figure];
  if (!W) return;
  for (const li of rows.children) { const r = li.getBoundingClientRect(); ys[li.dataset.who] = r.top - box.top + r.height / 2; }
  const best = end === null ? { ids: [] } : closest(list, end, miss), narrow = W < 760;
  const labels = ticks(range).map((v) => [v, y(v)]);
  drawn = ruler({ W, H, x, narrow, range, list, ys, cut: grounds(list, range, miss), lit: best.ids, end, labels, hide: end !== null });
  picture.setAttribute("viewBox", `0 0 ${W} ${H}`); picture.replaceChildren(...drawn.shapes.map(svg));
  picture.setAttribute("aria-label", w.ruler(list.map((v) => `${w.who[v.id]} ${y(v.at)}`)));
  for (const li of rows.children) li.classList.toggle("lit", best.ids.includes(li.dataset.who));
  const at = end ?? (range[0] + range[1]) / 2, out = f.outcome;
  handle.style.left = `${drawn.at}px`; handle.style.top = `${drawn.Y(at)}px`;
  handle.classList.toggle("unset", end === null); handle.classList.toggle("fixed", !!out); tag.textContent = end === null ? "" : y(end);
  for (const el of [tag, hint]) el.style.left = `${Math.min(drawn.text, W - el.offsetWidth - 4) - drawn.at + 30}px`; // the widest figures still fit on a small phone
  const names = best.ids.map((id) => w.who[id]);
  for (const [k, v] of Object.entries({ "aria-valuemin": Math.round(range[0]), "aria-valuemax": Math.round(range[1]), "aria-valuenow": Math.round(at), "aria-valuetext": end === null ? w.untouched : w.valueText(y(end), names), "aria-disabled": !!out })) handle.setAttribute(k, v);
  words();
}
function words() {
  const out = company[figure].outcome, best = end === null ? null : closest(list, end, miss), names = best?.ids.map((id) => w.who[id]);
  $("ends").textContent = out ? w.out(y(out.value), out.on) : end === null ? w.before : w.ends(y(end));
  $("best").textContent = end === null ? "" : best.miss < 0.5 ? w.level(names) : (way === "range" ? w.bestRange : w.best)(names, y(best.miss), part(best.miss));
  $("chose").textContent = end === null ? "" : `${way === "range" ? `${w.rangeNote} ` : ""}${out ? w.once : w.chose}`;
}
function show() {
  const f = company[figure], out = f.outcome;
  list = voices(f); range = reach(list, out?.value ?? null); end = out ? out.value : null;
  $("who").textContent = company[lang]; $("year").textContent = w.year(company.fy_end);
  host.toggleAttribute("data-shown", !!out); host.querySelector("h1 span:last-child").textContent = w.heads[out ? 1 : 0];
  statements(); rise(); draw();
}
function choose(code, focus) {
  company = file.companies.find((c) => c.code === code) ?? company;
  $("company").value = company.code;
  const none = !company.O; given.elements.figure[1].disabled = none; $("alone").textContent = [none ? w.noProfit : "", w.outside(company)].filter(Boolean).join(lang === "ja" ? "" : " ");
  if (none && figure === "O") { figure = "R"; given.elements.figure[0].checked = true; }
  show(); days();
  if (focus) { host.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); handle.focus({ preventScroll: true }); $("status").textContent = `${company[lang]}. ${$("ends").textContent}`; }
}
/** The days of this company. The year is twelve months long: the lock takes no other. */
function days() {
  const [Y, M] = new Date(Date.parse(company.fy_end) + 864e5).toISOString().split("-").map(Number), month = (k, back = 0) => new Date(Date.UTC(Y - 1, M - 1 + k, 1 - back)).toISOString().slice(0, 10);
  const at = { start: month(0), said: pointOf(company.R.said) === null ? null : company.R.said.on, half: month(6, 1), made: company.made, locked: file.locked_on, end: company.fy_end, due: company.due };
  const items = [...$("days").children];
  for (const li of items) { const d = at[li.dataset.k]; li.hidden = !d; if (d) { li.firstElementChild.textContent = day(d, lang); li.classList.toggle("done", d <= file.locked_on); } }
  $("days").replaceChildren(...items.sort((a, b) => ((at[a.dataset.k] ?? "") < (at[b.dataset.k] ?? "") ? -1 : 1)));
}

const put = (v) => { if (company[figure].outcome) return; end = Math.max(range[0], Math.min(range[1], v)); draw(); };
let grip = null;
handle.addEventListener("pointerdown", (e) => {
  if (e.button > 0) return;
  e.preventDefault(); handle.focus({ preventScroll: true }); handle.setPointerCapture(e.pointerId);
  grip = { id: e.pointerId, off: e.clientY - stage.getBoundingClientRect().top - drawn.Y(end ?? (range[0] + range[1]) / 2) };
});
handle.addEventListener("pointermove", (e) => { if (grip?.id === e.pointerId) put(drawn.value(e.clientY - grip.off - stage.getBoundingClientRect().top)); });
for (const e of ["pointerup", "pointercancel"]) handle.addEventListener(e, () => { grip = null; });
// a tap anywhere on the open side puts the end there; a swipe still scrolls the page
$("open").addEventListener("click", (e) => { const box = stage.getBoundingClientRect(); put(drawn.value(e.clientY - box.top)); });
handle.addEventListener("keydown", (e) => {
  const step = (range[1] - range[0]) / 100, by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
  if (!by && e.key !== "Home" && e.key !== "End") return;
  e.preventDefault();
  put(e.key === "Home" ? range[0] : e.key === "End" ? range[1] : (end ?? (range[0] + range[1]) / 2) + by * step);
});

const FEW = 12, lines = [...$("lines").children];
try {
  const answer = await fetch(new URL("contest.json", import.meta.url));
  if (!answer.ok) throw new Error(`contest.json: ${answer.status}`);
  file = readContest(await answer.json());
  if (file.test) host.prepend(h("p", "trial", w.trial));
  stage.append(handle); host.dataset.ready = "";
  for (const el of [given, ways]) { el.hidden = false; el.addEventListener("submit", (e) => e.preventDefault()); }
  given.addEventListener("change", () => { figure = given.elements.figure.value; choose($("company").value); });
  ways.addEventListener("change", () => { way = ways.elements.way.value; rise(); draw(); });
  for (const [i, li] of lines.entries()) { const b = li.querySelector("button"); b.disabled = false; li.hidden = i >= FEW; b.addEventListener("click", () => { figure = "R"; given.elements.figure[0].checked = true; choose(b.dataset.code, true); }); }
  $("all").hidden = false;
  $("all").addEventListener("click", () => { for (const li of lines) li.hidden = false; $("all").hidden = true; lines[FEW].querySelector("button").focus(); });
  figure = given.elements.figure.value; way = ways.elements.way.value; // a browser that goes back keeps what was chosen
  const asked = () => file.companies.find((c) => c.code === location.hash.slice(1))?.code; // compared as it stands: a damaged address asks for nobody
  choose(asked() ?? ($("company").value || host.dataset.first));
  addEventListener("hashchange", () => { if (asked()) choose(asked()); });
  let wide = 0;
  new ResizeObserver(() => { if (stage.clientWidth !== wide) { wide = stage.clientWidth; rise(); } draw(); }).observe(stage);
  document.fonts?.ready.then(() => { rise(); draw(); });
} catch (e) { console.warn(e); $("ends").textContent = w.lost; }
