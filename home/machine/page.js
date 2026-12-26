// "Inside the forecaster": three pictures one can touch. The arithmetic is in model.js, nuts.js and borrow.js, the pictures
// in draw.js, the words in words.js. Every picture is already on the page before this runs (page.mjs drew it).
import { columns, student, stranger, forecast, twenty, at, plainSum, ownShare } from "./model.js";
import { readSlice, luck, move, rhoOf } from "./nuts.js";
import { readBorrow, moved, beliefs, quantile, shareOf } from "./borrow.js";
import { fan, zoom, hill, map, pull, beyond, GRID, SHARES } from "./draw.js";
import { WORDS } from "./words.js";
import { yen, day, yearName } from "../words.js";

const lang = document.documentElement.lang === "ja" ? "ja" : "en", w = WORDS[lang], $ = (id) => document.getElementById(id);
const still = matchMedia("(prefers-reduced-motion: reduce)"), smooth = (t) => t * t * (3 - 2 * t);
const get = async (name) => { const r = await fetch(new URL(name, import.meta.url)); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); };
const paint = (el, W, H, shapes, label) => {
  el.setAttribute("viewBox", `0 0 ${W} ${H}`); el.setAttribute("aria-label", label);
  el.replaceChildren(...shapes.map(([tag, attrs, text]) => { const s = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v); if (text) s.textContent = text; return s; }));
};
/** Shows what only works with JavaScript, once it does. */
const ready = (section) => { for (const el of section.querySelectorAll(".js")) el.hidden = false; };
/** For a screen reader: the state things came to rest in, not every step on the way. */
const settle = (el) => { let timer; return (text) => { clearTimeout(timer); timer = setTimeout(() => { el.textContent = text; }, 700); }; };
/** At most one drawing a frame, however fast the hand is. */
const once = (run) => { let asked = 0; return () => { if (!asked) asked = requestAnimationFrame(() => { asked = 0; run(); }); }; };
/** "1,234.5", "104,5", "0,480", ".5" and "１０４．５" are numbers too. */
const typed = (text) => { const t = text.normalize("NFKC").trim().replace(/^[¥￥]/, ""), plain = /^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(t) ? t.replace(/,/g, "") : t.replace(",", "."); return /^(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : NaN; };

// ---------- 1. twenty possible years ----------
async function years() {
  const host = $("fan"), field = host.querySelector(".field"), picture = $("fan-picture"), slider = $("what-if"), tell = settle($("fan-status")), form = $("given"), pen = document.createElement("canvas").getContext("2d");
  const file = await get("draws.json"), shared = columns(file.columns), cdfs = Array.from(shared.nu, student), known = new Map();
  let company = await get(`company/${host.dataset.first}.json`), sectors = null, half = null, own = false, latest = 0, held = 0;
  const hint = $("hint").textContent, usual16 = $("how-range").textContent;
  const memory = (c) => { if (!known.has(c.code)) known.set(c.code, columns(c.columns)); return known.get(c.code); };
  const asStranger = (name) => { if (!known.has(`sector ${name}`)) known.set(`sector ${name}`, stranger(shared, columns({ c: sectors[name].c, m: sectors[name].m }))); return known.get(`sector ${name}`); };
  const needSectors = async () => { sectors ??= (await get("sectors.json")).sectors; };
  const plain = (v) => (v >= 1000 ? Math.round(v).toLocaleString("en-US") : v >= 10 ? v.toFixed(1) : v.toPrecision(3));

  function show() {
    const forget = $("forget").checked && !own && sectors, money = own ? plain : (v) => yen(v, lang);
    let figures = { last: company.last, lastHalf: company.last_half, half: half ?? company.half }, bad = null;
    if (own) {
      const boxes = ["last", "last-half", "half"].map((k) => $(`own-${k}`)), [last, lastHalf, now] = boxes.map((b) => typed(b.value)), wrong = [!(last > 0), !(lastHalf > 0), !(now > 0)];
      bad = wrong.some(Boolean) ? w.bad.odd : lastHalf >= last ? w.bad.half : null;
      if (!bad) { [last, lastHalf, now].forEach((v, i) => { wrong[i] = v >= 1e15; }); if (wrong.some(Boolean)) bad = w.bad.big; }
      if (bad === w.bad.half) wrong[1] = true;
      boxes.forEach((b, i) => { if (wrong[i]) b.setAttribute("aria-invalid", "true"); else b.removeAttribute("aria-invalid"); });
      figures = { last, lastHalf, half: now };
    }
    host.toggleAttribute("data-bad", !!bad); $("hint").textContent = bad ?? hint;
    if (bad) { $("said").textContent = ""; tell(bad); return; }
    const mine = own ? asStranger($("sector").value) : forget ? asStranger(company.sector) : memory(company), sold = forecast(shared, mine, file.unit, figures, cdfs), ends = twenty(sold), asLocked = !own && !forget && half === null;
    const [low, middle, high] = asLocked ? company.locked : [0.1, 0.5, 0.9].map((q) => at(sold, q)), sum = plainSum(figures), usual = own ? undefined : company.usual_share, share = ownShare(figures, usual);
    if (own) held = 0;
    held = Math.max(held, zoom(ends[0] / middle - 1, ends[19] / middle - 1)); // the scale only grows until another company comes, so that forgetting shows as a change of width
    const W = field.clientWidth, H = field.clientHeight, narrow = W < 700, said = { low: money(low), middle: money(middle), high: money(high), sum: money(sum), own: money(share) };
    const marks = [{ at: high, text: said.high, cls: "r" }, { at: middle, text: said.middle, cls: "r num" }, { at: low, text: said.low, cls: "r" }, { at: sum, text: w.sum, cls: "r sum" }, { at: share, text: W < 360 ? w.ownShort : w.own, cls: "r own" }];
    pen.font = `700 18px ${getComputedStyle(field).fontFamily}`; const label = Math.max(...marks.map((m) => pen.measureText(m.text).width * (m.cls === "r num" ? 1 : narrow ? 13 / 18 : 15 / 18)));
    paint(picture, W, H, fan(W, H, { label, ends, middle, marks, reach: held, narrow, half: [money(figures.half), w.lastHalf(figures.half / figures.lastHalf - 1)] }), w.fan(said));
    $("a-range").textContent = w.to(said.low, said.high); $("a-middle").textContent = said.middle; $("a-sum").textContent = said.sum; $("a-own").textContent = said.own;
    host.toggleAttribute("data-own", own);
    $("who").textContent = own ? w.you : company[lang]; $("when").textContent = own ? "" : w.year(yearName(company.fy_end, lang));
    const words = own ? w.yours($("sector").selectedOptions[0].text) : forget ? w.forgot(company[lang], width(memory(company), figures), (high - low) / middle) : asLocked ? w.locked(day(file.locked_on, lang)) : w.whatIf, moved = figures.half / figures.lastHalf - 1, [fell, rose] = file.usual_change, before = figures.lastHalf / figures.last, [least, most] = file.usual_shape,
      rare = moved < fell || moved > rose ? w.rare(fell, rose) : own && (before < least || before > most) ? w.rareShape(least, most) : "";
    $("said").textContent = words;
    host.toggleAttribute("data-rare", !!rare); $("how-range").textContent = rare || usual16;
    $("reset").hidden = own || half === null;
    if (!own) slider.setAttribute("aria-valuetext", `${money(figures.half)}, ${w.lastHalf(figures.half / figures.lastHalf - 1)}`);
    tell(`${rare} ${words} ${w.fan(said)}`);
  }
  const width = (mine, figures) => { const s = forecast(shared, mine, file.unit, figures, cdfs); return (at(s, 0.9) - at(s, 0.1)) / at(s, 0.5); };
  const later = once(show);
  /** The slider stands on the reported change; the forecast uses the reported yen until somebody moves it. */
  const settleSlider = () => { const real = 100 * (company.half / company.last_half - 1); slider.min = Math.min(-50, Math.floor(real) - 20); slider.max = Math.max(80, Math.ceil(real) + 20); slider.value = real; half = null; };
  slider.addEventListener("input", () => { half = company.last_half * (1 + slider.value / 100); later(); });
  $("reset").addEventListener("click", () => { settleSlider(); show(); slider.focus(); });
  $("forget").addEventListener("change", async () => { try { await needSectors(); show(); } catch (e) { console.warn(e); $("forget").checked = false; $("said").textContent = w.lost; } });
  $("company").addEventListener("change", async (e) => {
    const turn = latest += 1;
    try { const next = await get(`company/${e.target.value}.json`); if (turn !== latest) return; company = next; held = 0; facts(); settleSlider(); show(); } catch (error) { console.warn(error); if (turn === latest) { $("said").textContent = w.lost; e.target.value = company.code; } }
  });
  const facts = () => { const cells = host.querySelectorAll(".facts dd"); [company.last, company.last_half, company.half].forEach((v, i) => { cells[i].textContent = yen(v, lang); }); const link = $("origin"); link.href = link.getAttribute("href").replace(/#.*/, `#${company.code}/${company.fy_end}/H1/sales`); };
  form.addEventListener("change", async (e) => {
    if (e.target.name !== "mode") return;
    const wanted = form.elements.mode.value === "own";
    if (wanted) {
      try { await needSectors(); } catch (error) { console.warn(error); $("said").textContent = w.lost; form.elements.mode.value = "locked"; return; }
      if (form.elements.mode.value !== "own") return; // changed back while the file was on its way
      if (!$("sector").options.length) $("sector").append(...Object.entries(sectors).map(([k, s]) => new Option(s[lang], k)).sort((a, b) => (a.text < b.text ? -1 : 1)));
    }
    own = wanted; held = 0;
    for (const el of host.querySelectorAll("[data-for]")) el.hidden = (el.dataset.for === "own") !== own;
    host.querySelector(".slide").hidden = own; host.querySelector(".forget").hidden = own;
    show();
  });
  $("sector").addEventListener("change", show);
  form.addEventListener("input", (e) => { if (e.target.id.startsWith("own-")) later(); });
  form.addEventListener("submit", (e) => e.preventDefault());
  // a browser that goes back keeps what was chosen
  if ($("company").value !== company.code) $("company").dispatchEvent(new Event("change"));
  $("forget").checked = false; form.elements.mode.value = "locked";
  ready(host); settleSlider(); show(); $("fan-status").textContent = "";
  new ResizeObserver(later).observe(field);
}

// ---------- 2. the map of rules ----------
async function walk() {
  const section = $("walk").closest("section"), ground = $("ground"), picture = $("map-picture"), slice = readSlice(await get("slice.json")), hills = [], LOST = 20, FULL = 1000;
  const corners = { sum: [0.98, 1], carried: [0.98, 0], share: [0.02, 0] }, marks = Object.values(corners);
  let which = 0, corner = "sum", density, ball, stops, trail = null, running = 0, roll = luck((Date.now() % 1e9) + 1), said = "", playing = 0;
  const spot = (s) => [rhoOf(s.q[0]), s.q[1]];
  const bars = () => {
    const kept = stops.slice(LOST); if (kept.length < 40) return null;
    const middle = (k) => { const v = kept.map((p) => p[k]).sort((a, b) => a - b); return [v[Math.floor(0.1 * v.length)], v[Math.floor(0.9 * v.length)]]; };
    return { rho: middle(0), c: middle(1) };
  };
  function draw(shown = Infinity) {
    const S = ground.clientWidth, b = bars();
    let path = null;
    if (trail) {
      const seen = trail.passed.slice(0, shown), back = seen.filter((p) => p.side < 0).reverse(), on = seen.filter((p) => p.side > 0);
      path = { line: [...back.map(spot), trail.from, ...on.map(spot)], passed: seen.map(spot) };
    }
    paint(picture, S, S, map(S, { ...hills[which], stops: stops.slice(LOST), early: stops.slice(0, LOST), path, ball: shown < (trail?.passed.length ?? 0) ? trail.from : spot(ball), bars: b, marks }), w.map(b, stops.length));
    $("walk-said").textContent = said + (b ? ` ${w.stops(stops.length)} ${w.found(b)}` : stops.length > 1 ? ` ${w.stops(stops.length)}` : "");
  }
  const begin = (name = corner) => {
    halt(); corner = name; const [rho, c] = corners[name], q = [Math.log(rho / (1 - rho)), c];
    density = slice.density(slice.settings[which]); hills[which] ??= hill(density);
    ball = { q, ...density(q) }; stops = []; trail = null; said = w.ready(w.rules[name]); draw();
  };
  const push = () => {
    const from = spot(ball), r = move(ball, density, { ...slice.settings[which], maxDepth: slice.max_depth, limit: slice.diverged }, roll);
    ball = r.at; stops.push(spot(ball)); trail = { from, passed: r.passed };
    said = r.diverged && r.stayed ? w.flew : r.stayed ? w.stayed(r.passed.length) : w.pushed(r.passed.length);
    if (beyond(ball.q[1])) said += ` ${w.beyond}`;
  };
  /** Lets the path of the last push grow point by point, then calls `then`. */
  const play = (ms, then) => {
    cancelAnimationFrame(playing); const n = trail.passed.length, whole = Math.min(ms, 90 * n), began = performance.now();
    const step = (now) => { const k = Math.floor(((now - began) / whole) * (n + 1)); if (k <= n) { draw(Math.min(k, n - 0.5)); playing = requestAnimationFrame(step); } else { playing = 0; draw(); then?.(); } };
    playing = requestAnimationFrame(step);
  };
  const halt = () => { cancelAnimationFrame(playing); playing = 0; if (running) { cancelAnimationFrame(running); running = 0; } $("run").textContent = still.matches ? w.runAtOnce : w.run; $("run").setAttribute("aria-pressed", "false"); };
  const tell = settle($("walk-status"));
  $("push").addEventListener("click", () => { halt(); push(); if (still.matches) draw(); else play(700); tell($("walk-said").textContent); });
  $("run").addEventListener("click", () => {
    if (running) { halt(); draw(); tell($("walk-said").textContent); return; }
    halt();
    if (stops.length >= FULL) begin();
    if (still.matches) { for (let k = 0; k < 200; k += 1) push(); trail = null; said = ""; draw(); tell($("walk-said").textContent); return; }
    $("run").textContent = w.stop; $("run").setAttribute("aria-pressed", "true");
    let n = 0, wait = 0;
    const frame = (now) => { // the first pushes can be followed, then it hurries, then it stops by itself
      if (now >= wait) {
        const many = n < 8 ? 1 : n < 40 ? 1 : 3; for (let k = 0; k < many; k += 1) push();
        n += many; wait = now + (n < 8 ? 420 - 40 * n : n < 40 ? 90 : 0); said = ""; draw();
      }
      if (stops.length >= FULL) { halt(); trail = null; draw(); tell($("walk-said").textContent); } else running = requestAnimationFrame(frame);
    };
    running = requestAnimationFrame(frame);
  });
  for (const b of section.querySelectorAll(".corner")) { b.disabled = false; b.addEventListener("click", () => { begin(b.dataset.corner); tell(said); }); }
  for (const r of section.querySelectorAll('[name="reads"]')) { if (r.checked) which = +r.value; r.addEventListener("change", () => { which = +r.value; begin(); }); }
  still.addEventListener("change", halt);
  new IntersectionObserver(([e]) => { if (!e.isIntersecting && running) { halt(); draw(); } }).observe(ground);
  begin(); ready(section);
  new ResizeObserver(once(() => { if (!playing && !running) draw(); })).observe(ground);
}

// ---------- 3. borrowing ----------
async function lean() {
  const section = $("lean").closest("section"), host = $("rows"), picture = $("pull-picture"), file = readBorrow(await get("borrow.json")), all = file.years.length, shares = file.years.map(() => null), tell = settle($("lean-status"));
  const labels = file.years.map((y) => +y.fy_end.slice(0, 4)), odd = labels.indexOf(2024);
  let keep = all, scene, moving = 0;
  const dots = file.years.map((y, i) => {
    const d = document.createElement("div"); d.className = "pull-dot"; d.tabIndex = 0;
    for (const [k, v] of Object.entries({ role: "slider", "aria-label": w.dot(labels[i]), "aria-valuemin": 100 * SHARES.low + 1, "aria-valuemax": 100 * SHARES.high - 1 })) d.setAttribute(k, v);
    const set = (s) => { cancelAnimationFrame(moving); shares[i] = Math.min(SHARES.high - 0.01, Math.max(SHARES.low + 0.01, s)); later(); };
    d.addEventListener("pointerdown", (e) => { if (e.button) return; d.setPointerCapture(e.pointerId); d.dataset.held = ""; });
    d.addEventListener("pointermove", (e) => { if ("held" in d.dataset) set(scene.share(e.clientX - host.getBoundingClientRect().left)); });
    for (const end of ["pointerup", "pointercancel"]) d.addEventListener(end, () => { delete d.dataset.held; });
    d.addEventListener("keydown", (e) => {
      const by = { ArrowRight: 0.005, ArrowUp: 0.005, ArrowLeft: -0.005, ArrowDown: -0.005, PageUp: 0.02, PageDown: -0.02 }[e.key], end = { Home: SHARES.low, End: SHARES.high }[e.key];
      if (by === undefined && end === undefined) return;
      e.preventDefault(); set(end ?? now(i) + by);
    });
    return d;
  });
  const now = (i) => shares[i] ?? shareOf(file.years[i].w);
  function show() {
    const on = (i) => i >= all - keep, h = beliefs(file, moved(file.years, shares).slice(all - keep), GRID), at50 = (v) => quantile(v, GRID, 0.5), W = host.clientWidth;
    const b = { sector: at50(h.sector), alone: h.alone && at50(h.alone), both: [0.1, 0.5, 0.9].map((q) => quantile(h.both, GRID, q)) };
    scene = pull(W, { h, words: w, narrow: W < 560, years: labels.map((y, i) => ({ label: w.label(y), share: now(i), on: on(i) })) });
    const ghosts = scene.spots.flatMap((s, i) => (shares[i] === null ? [] : [["circle", { class: "ghost", cx: scene.X(shareOf(file.years[i].w)), cy: s.y, r: 6 }]]));
    paint(picture, W, scene.height, [...scene.shapes, ...ghosts], w.pull(b));
    dots.forEach((d, i) => { const s = scene.spots[i]; d.style.left = `${s.x}px`; d.style.top = `${s.y}px`; d.hidden = !on(i); d.setAttribute("aria-valuenow", (100 * now(i)).toFixed(1)); d.setAttribute("aria-valuetext", w.pct(now(i))); d.toggleAttribute("data-moved", shares[i] !== null); });
    $("years").textContent = keep; $("fewer").disabled = keep === 0; $("more").disabled = keep === all;
    $("lean-said").textContent = w.belief(b); $("lean-sides").textContent = w.sides(b); tell(`${w.belief(b)} ${w.sides(b)}`);
  }
  const later = once(show);
  /** Carries dots to where they should be, so that one sees what changed. */
  const glide = (goal) => {
    cancelAnimationFrame(moving); const from = labels.map((_, i) => now(i)), to = labels.map((_, i) => goal[i] ?? shareOf(file.years[i].w)), began = performance.now(), end = () => { goal.forEach((v, i) => { shares[i] = v; }); show(); };
    if (still.matches) return end();
    const step = (t) => { const k = Math.min(1, (t - began) / 600); if (k === 1) return end(); to.forEach((v, i) => { if (v !== from[i]) shares[i] = from[i] + (v - from[i]) * smooth(k); }); show(); moving = requestAnimationFrame(step); };
    moving = requestAnimationFrame(step);
  };
  $("fewer").addEventListener("click", () => { keep = Math.max(0, keep - 1); show(); }); $("more").addEventListener("click", () => { keep = Math.min(all, keep + 1); show(); });
  $("odd").addEventListener("click", () => { keep = Math.max(keep, all - odd); glide(shares.map((v, i) => (i === odd ? 0.57 : v))); });
  $("back").addEventListener("click", () => { keep = all; glide(shares.map(() => null)); });
  host.append(...dots); ready(section); show(); $("lean-status").textContent = "";
  new ResizeObserver(later).observe(host);
}

for (const [run, id] of [[years, "fan"], [walk, "walk"], [lean, "lean"]]) run().catch((e) => { // the drawn picture stays, and the page says why it does not move
  console.warn(e); const p = document.createElement("p"); p.setAttribute("role", "alert"); p.textContent = w.lost; p.className = "says";
  if (id === "fan") $("said").replaceChildren(w.lost); else $(id).after(p);
});
