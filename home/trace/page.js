// The walk on a page: one company's file at a time, the number in the yellow follows the station that is being read,
// a day can be moved, and two files can be checked on the spot. What is said and shown comes from walk.js.
import { openCompany, readAddress, address, asOf, figure, speaking } from "./records.js";
import { stations, subject, tale, forms, flat, long } from "./walk.js";
import { WORDS, money } from "./words.js";

const lang = document.documentElement.lang === "ja" ? "ja" : "en", w = WORDS[lang], $ = (id) => document.getElementById(id);
const way = $("way"), root = way.dataset.root, code = way.dataset.code, list = $("stations"), stops = $("stops"), next = $("next"), form = $("pick"), going = $("going");
const [pCode, pFye, pPeriod, pMetric] = ["p-code", "p-fye", "p-period", "p-metric"].map($), put = (part, text) => { way.querySelector(`[data-h="${part}"]`).textContent = text; };
const make = (node) => {
  if (node === null || node === undefined || node === false) return "";
  if (typeof node !== "object") return String(node);
  const [tag, attrs, ...kids] = node, el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) if (v !== null && v !== undefined) el.setAttribute(k, v);
  el.append(...kids.map(make)); return el;
};
const nodes = (node) => flat(node).map(make);
const el = (tag, attrs, ...kids) => make([tag, attrs, ...kids]);

const files = new Map();
const company = (c) => { if (!files.has(c)) files.set(c, fetch(`data/${c}.json`).then((r) => { if (!r.ok) throw new Error(`${c}: ${r.status}`); return r.json(); }).then(openCompany).catch((e) => { files.delete(c); throw e; })); return files.get(c); };
const walks = fetch("walks.json").then((r) => (r.ok ? r.json() : [])).catch(() => []);

let now = null, turn = 0; // now: { co, s, way: [stations], at }
const same = (a, b) => address(a) === address(b);

// ---------- where the reader is ----------
/** The station whose top has passed a line a third down the screen, below the strip on a phone. */
function where() {
  if (!now) return;
  const line = Math.max(innerHeight * 0.38, strip() + 60), at = [...list.querySelectorAll(".station")].findLastIndex((x) => x.getBoundingClientRect().top < line);
  hold(Math.max(0, at));
}
const strip = () => { const r = $("held").getBoundingClientRect(); return r.width > innerWidth * 0.7 ? r.height : 0; };
function hold(at, again = false) {
  if (at === now.at && !again) return;
  now.at = at;
  const { big, small } = now.way[at].held, box = way.querySelector('[data-h="big"]');
  if (box.textContent !== big) { put("big", big); box.dataset.long = long(big); box.classList.remove("new"); void box.offsetWidth; box.classList.add("new"); }
  put("small", small);
  [...stops.children].forEach((li, i) => { const a = li.firstElementChild; if (i === at) a.setAttribute("aria-current", "step"); else a.removeAttribute("aria-current"); });
  const to = now.way[at + 1]; next.hidden = now.way.length < 2; next.textContent = to ? `${w.next}${w.names[to.id]}` : w.restart;
}
function go(id) {
  const s = $(`s-${id}`); if (!s) return;
  s.scrollIntoView({ block: "start" }); s.focus({ preventScroll: true });
}
// The button keeps the focus, so Enter, Enter, Enter goes the whole way; what is reached is said. A name in the list moves the focus there.
next.addEventListener("click", () => { const to = now.way[now.at + 1] ?? now.way[0]; $(`s-${to.id}`).scrollIntoView({ block: "start" }); going.textContent = `${w.names[to.id]}: ${to.held.big}, ${to.held.small}`; });
const all = $("forms");
for (const box of [stops, all]) box.addEventListener("click", (e) => { const a = e.target.closest("a"); if (a) { e.preventDefault(); go(a.hash.slice(3)); } });
let asked = false;
addEventListener("scroll", () => { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; where(); }); } }, { passive: true });
addEventListener("resize", where);

// ---------- a figure ----------
async function follow(s, { move = false } = {}) {
  const mine = ++turn; list.setAttribute("aria-busy", "true");
  let co, story;
  try { [co, story] = await Promise.all([company(s.code), walks]); } catch (e) { console.warn(e); if (mine === turn) { list.removeAttribute("aria-busy"); lost(s); } return; }
  if (mine !== turn) return;
  story = story.find((x) => same(x, s)) ?? null;
  const made = stations(co, s, { lang, code, story }), me = subject(co, s, lang);
  now = { co, s, story, way: made, at: -1 };
  put("who", me.who); put("what", me.what);
  stops.replaceChildren(...(made.length > 1 ? made : []).map((x) => el("li", null, ["a", { href: `#s-${x.id}` }, w.names[x.id]])));
  all.replaceChildren(...forms(made, w).map(make));
  list.replaceChildren(...(story ? nodes(tale(story, { lang, code })) : []), ...made.map((x) => el("section", { class: "station", id: `s-${x.id}`, tabindex: "-1" }, ["p", { class: "hand" }, `${w.hand}: `, ["b", null, x.held.big], ` ${x.held.small}`], ...x.body.flatMap(flat))));
  list.removeAttribute("aria-busy"); days(); tries(); choose();
  for (const a of document.querySelectorAll("[data-walk]")) if (story?.id === a.dataset.walk) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
  hold(0, true); going.textContent = w.going(`${me.who}, ${me.what}`);
  if (move) { way.scrollIntoView({ block: "start" }); way.tabIndex = -1; way.focus({ preventScroll: true }); }
  where();
}
async function lost(s) {
  if (!now && !same(s, home)) { const mine = turn + 1; await follow(home); if (mine !== turn) return; } // on arrival: the first walk, whole
  going.textContent = w.lost;
  const again = el("button", { type: "button", class: "go" }, w.retry), box = el("div", { id: "lost", role: "alert" }, ["p", null, w.lost]);
  again.addEventListener("click", () => { box.remove(); follow(s); }); box.append(again); notice(box);
}
/** An address that was typed or cut wrongly, or names a company we do not hold. */
const strange = () => notice(el("div", { id: "lost", role: "alert" }, ["p", null, w.strange(location.hash.slice(1, 60), now?.co.name[lang])]));
function notice(box) { $("lost")?.remove(); $("choice").append(box); box.scrollIntoView({ block: "nearest" }); }
/** The four lists say what is being followed; the years are the company's own. */
function choose() {
  $("lost")?.remove();
  const { co, s } = now, years = [...new Set([...Object.keys(co.states), ...[...co.figures.values()].map((f) => f.fye), s.fye])].sort().reverse();
  pFye.replaceChildren(...years.map((y) => el("option", { value: y }, w.day(y))));
  pCode.value = s.code; pFye.value = s.fye; pPeriod.value = s.period; pMetric.value = s.metric;
}
form.hidden = false;
form.addEventListener("submit", (e) => e.preventDefault());
form.addEventListener("change", async (e) => {
  const s = { code: pCode.value, fye: pFye.value, period: pPeriod.value, metric: pMetric.value };
  if (e.target === pCode) {
    let co; try { co = await company(s.code); } catch { return lost({ ...s }); }
    if (pCode.value !== s.code) return; // another choice was made meanwhile
    if (!figure(co, s)) { // the same period of the company's newest year that has it
      const best = [...co.figures.values()].filter((f) => f.metric === s.metric && f.period === s.period).map((f) => f.fye).sort().at(-1);
      if (best) s.fye = best; else Object.assign(s, { fye: Object.keys(co.states).sort().at(-1) });
    }
  }
  history.pushState(null, "", `#${address(s)}`); follow(s);
});
addEventListener("click", (e) => {
  const a = e.target.closest?.('a[href^="#"]'), s = a && readAddress(a.hash); if (!s) return;
  e.preventDefault(); history.pushState(null, "", a.hash); follow(s, { move: true });
});
const home = readAddress(document.querySelector("[data-walk]").hash);
/** The figure an address asks for; null where it asks for none (a place on this page counts as none); undefined where it names nothing we have. */
const codes = new Set([...pCode.options].map((o) => o.value)), wanted = (hash) => { const s = readAddress(hash); return s && codes.has(s.code) ? s : hash.length < 2 || $(hash.slice(1)) ? null : undefined; };
addEventListener("popstate", () => { const s = wanted(location.hash); if (s === undefined) strange(); else if (s || !location.hash) follow(s ?? home); });

// ---------- the day ----------
function days() {
  const box = list.querySelector("[data-day]"); if (!box) return;
  const f = figure(now.co, now.s), n = (iso) => Date.parse(iso) / 864e5, iso = (d) => new Date(d * 864e5).toISOString().slice(0, 10), end = n(now.co.lastDay), start = n(box.dataset.day) - 30;
  const slide = el("input", { type: "range", id: "day", min: start, max: end, step: 1, value: end }), says = el("output", { for: "day" }, w.day(now.co.lastDay));
  slide.setAttribute("aria-valuetext", w.day(now.co.lastDay));
  slide.addEventListener("input", () => {
    const day = iso(+slide.value), known = asOf(f, day), made = stations(now.co, now.s, { lang, code, story: now.story, day }).find((x) => x.id === "said");
    says.textContent = w.day(day); slide.setAttribute("aria-valuetext", `${w.day(day)}: ${known ? money(known.value, lang) : "?"}`);
    const place = $("s-said"), fresh = flat(made.body).map((x) => (Array.isArray(x) ? x : null));
    place.querySelector("table").replaceWith(make(fresh.find((x) => x?.[0] === "table")));
    place.querySelector(".known").replaceChildren(...make(fresh.find((x) => x?.[1]?.class === "known")).childNodes);
    now.way.find((x) => x.id === "said").held = made.held; if (now.way[now.at].id === "said") hold(now.at, true);
  });
  // a mark under the line for each day on which somebody said it
  const marks = document.createElementNS("http://www.w3.org/2000/svg", "svg"); marks.setAttribute("viewBox", "0 0 1000 10"); marks.setAttribute("preserveAspectRatio", "none"); marks.setAttribute("aria-hidden", "true");
  for (const r of speaking(f)) { const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", `M${(((n(r.doc.filed) - start) / (end - start)) * 1000).toFixed(1)} 0v10`); marks.append(p); }
  box.replaceChildren(el("label", { for: "day" }, w.said.move), says, slide, marks);
}

// ---------- two files, checked here ----------
const hex = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
async function unpacked(buffer) {
  const head = new Uint8Array(buffer, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buffer; // the server unpacked it already
  return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
const get = async (path) => { const r = await fetch(root + path); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r; };
function tries() {
  for (const box of list.querySelectorAll("[data-check]")) {
    const kept = box.dataset.check === "kept", say = kept ? w.filing : w.lock, button = el("button", { type: "button", class: "plain" }, say.check), out = el("span", { role: "status" });
    button.addEventListener("click", async () => {
      button.disabled = true; out.textContent = say.checking;
      try {
        if (kept) {
          const file = await (await get(box.dataset.file)).arrayBuffer(), sum = await hex(await unpacked(file));
          out.textContent = sum.startsWith(box.dataset.sum) ? say.same((file.byteLength / 1024).toFixed(1), sum.slice(0, 16)) : say.other(sum.slice(0, 16));
        } else {
          const [file, lock] = await Promise.all([get(box.dataset.file).then((r) => r.arrayBuffer()), get(box.dataset.file.replace("forecasts.csv", "lock.json")).then((r) => r.json())]), sum = await hex(file);
          const line = new TextDecoder().decode(file).split(/\r?\n/)[box.dataset.line - 1];
          out.textContent = sum === lock.forecasts_sha256 && line === box.dataset.text ? say.same(sum.slice(0, 16)) : say.other(sum.slice(0, 16));
        }
      } catch (e) { console.warn(e); out.textContent = say.noCheck; button.disabled = false; return; }
      button.remove();
    });
    box.replaceChildren(button, " ", out);
  }
}

document.documentElement.dataset.walking = "";
const first = wanted(location.hash); await follow(first ?? home, { move: !!first }); if (first === undefined) strange();
document.body.dataset.ready = "";
