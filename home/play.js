// The game on a page. The same code runs in two places: the front page plays the first round of the day in its
// opening, home/play.html plays all ten and then more at random. The rules are in game.js, the picture in plot.js.
import { ROUNDS, KEY, LIMIT, readCases, daily, random, dayNumber, score, total, clamp, minus, mark, signed, readKept, add, record } from "./game.js";
import { frame, roof, shapes } from "./plot.js";
import { WORDS, day, yearName, yen } from "./words.js";

const h = (tag, props, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) if (k === "on") for (const [e, f] of Object.entries(v)) el.addEventListener(e, f); else if (v === true) el.setAttribute(k, ""); else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v);
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
};
/** replaceChildren that leaves out what a condition switched off. */
const fill = (el, ...kids) => el.replaceChildren(...kids.filter(Boolean));
const svg = (list) => list.map(([tag, attrs, text]) => { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); if (text) el.textContent = text; return el; });
/** ○ × △ as drawings: the page's typeface has only a small ×, and the three must weigh the same. */
const SIGN = { "○": "M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z", "×": "M3 3l10 10M13 3 3 13", "△": "M8 3 14 13H2z" };
const sign = (m) => { const [el] = svg([["svg", { viewBox: "0 0 16 16", class: "sign", "aria-hidden": "true" }]]); el.append(...svg([["path", { d: SIGN[m] }]])); return el; };
/** The day by the player's own clock: at midnight everybody gets the next ten where they are. */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const store = {
  read() { try { return localStorage.getItem(KEY); } catch { return null; } },
  /** Whether it was kept. In a private window it is not, and the game goes on. */
  write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* nothing was kept */ } },
};
/** "108,5" and "１０８.５" are numbers too. */
const typed = (text) => { const t = text.normalize("NFKC").replace(",", ".").trim(); return /^\d+(\.\d*)?$/.test(t) ? Number(t) : NaN; };

/** host: the element with the two grounds. home: the way to the folder of this file. first: play one round only. */
export async function game(host, { home, first = false }) {
  const lang = document.documentElement.lang === "ja" ? "ja" : "en", w = WORDS[lang], part = (n) => host.querySelector(`[data-g="${n}"]`);
  const says = part("clue"), field = part("plot"), foot = part("foot"), bar = part("bar");
  let file;
  const start = async () => {
    const r = await fetch(`${home}cases.json`);
    if (!r.ok) throw new Error(`cases.json: ${r.status}`);
    file = readCases(await r.json());
  };
  try { await start(); } catch (e) {
    console.warn(e);
    if (first) { host.dataset.still = ""; return; } // the front page keeps its still picture
    foot.replaceChildren(h("p", { role: "alert" }, w.lost), h("p", null, h("button", { type: "button", class: "go", on: { click: () => location.reload() } }, w.retry)));
    return;
  }
  host.dataset.playing = "";
  let date = today(), kept = readKept(store.read(), date), free = false, set = daily(file.rounds, date, file.gone), guesses = [...kept.guesses], inStore = true, i, guess, shown, top;
  const live = h("p", { class: "vh", role: "status" });
  host.append(live);

  // ---------- the picture, and the handle on it ----------
  const canvas = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  canvas.setAttribute("role", "img");
  const tag = h("output", { class: "handle-v", "aria-hidden": "true" }), knob = h("span", { class: "knob", "aria-hidden": "true" }), hint = h("span", { class: "pull", "aria-hidden": "true" }, w.pull);
  const handle = h("div", { class: "handle", role: "slider", tabindex: "0", "aria-label": w.slider, "aria-orientation": "vertical", "aria-valuemin": "0", "aria-valuemax": "300" }, hint, tag, knob);
  field.replaceChildren(canvas, handle);
  /** Room at both sides for the widest figure, in whatever typeface the visitor has. */
  const pen = document.createElement("canvas").getContext("2d");
  const side = () => { pen.font = `700 18px ${getComputedStyle(field).fontFamily}`; return Math.ceil(pen.measureText("188.8").width) + 16; };
  let f;
  const draw = () => {
    const r = set[i], W = field.clientWidth || 360, H = field.clientHeight || 300;
    top ??= roof(r);
    f = frame(W, H, { x: Math.max(side(), Math.min(150, W * 0.09)), t: 14, b: 28 }, top); f.short = f.X(0.5) - f.X(0) < 124;
    canvas.setAttribute("viewBox", `0 0 ${W} ${H}`); canvas.setAttribute("width", W); canvas.setAttribute("height", H);
    canvas.setAttribute("aria-label", w.plot(r) + (shown ? ` ${w.plotShown(r)}` : ""));
    canvas.replaceChildren(...svg(shapes(f, r, { guess, shown, w })));
    handle.hidden = shown;
    const at = guess ?? r.half;
    handle.style.left = `${f.X(1)}px`; handle.style.top = `${f.Y(at)}px`;
    handle.classList.toggle("unset", guess === null);
    tag.textContent = guess === null ? "" : guess.toFixed(1);
    handle.setAttribute("aria-valuemin", r.half); handle.setAttribute("aria-valuenow", at); handle.setAttribute("aria-valuetext", w.says(at.toFixed(1), minus(at, 100)));
  };
  let field2 = null, lock = null; // the number box and the button of this round
  const put = (v, from) => {
    if (shown) return;
    guess = clamp(set[i], v);
    if (guess > top * 0.985) top = Math.max(top * 1.25, guess * 1.06); // pulled to the ceiling: there is more room above
    if (from !== field2) { field2.value = guess.toFixed(1); field2.removeAttribute("aria-invalid"); foot.querySelector(".why-not").textContent = ""; }
    lock.disabled = false;
    draw();
  };
  let grip = null;
  handle.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    e.preventDefault(); handle.focus({ preventScroll: true }); handle.setPointerCapture(e.pointerId);
    grip = { id: e.pointerId, off: e.clientY - handle.getBoundingClientRect().top - handle.offsetHeight / 2 };
  });
  handle.addEventListener("pointermove", (e) => { if (grip?.id === e.pointerId) put(Math.min(f.at(e.clientY - grip.off - field.getBoundingClientRect().top), top)); });
  for (const e of ["pointerup", "pointercancel"]) handle.addEventListener(e, () => { grip = null; });
  // a tap anywhere on the open half puts the end there; a swipe there still scrolls the page
  field.addEventListener("click", (e) => {
    const box = field.getBoundingClientRect();
    if (shown || handle.contains(e.target) || e.clientX < box.left + box.width / 2) return;
    put(f.at(e.clientY - box.top));
  });
  handle.addEventListener("keydown", (e) => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (e.key === "Enter") { e.preventDefault(); if (guess !== null) answer(); return; }
    if (!by && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (e.key === "Home") put(set[i].half);
    else if (e.key === "End" || guess === null) put(100); // the first press starts from last year's figure
    else put(guess + (e.shiftKey ? by / 10 : by));
  });
  new ResizeObserver(() => { if (i !== undefined && i < set.length) draw(); }).observe(field);

  // ---------- one round ----------
  const progress = () => {
    if (!bar) return;
    const t = total(set, guesses);
    bar.replaceChildren(h("p", { class: "which" }, free ? w.free : w.daily(dayNumber(date))),
      h("ol", { class: "marks" }, set.map((_, k) => { const m = k < t.n ? mark(t.rounds[k].gain) : ""; return h("li", { "aria-current": k === i ? "step" : null, "aria-label": `${w.round(k + 1, ROUNDS)}: ${m ? w.mark[m] : w.open}` }, m && sign(m)); })),
      i < ROUNDS ? h("p", { class: "so-far" }, t.n ? w.total(signed(t.gain)) : w.totalNone) : "");
    host.toggleAttribute("data-under-way", t.n > 0); // the introduction has been read by then
  };
  const ask = (k, focus) => {
    i = k; guess = null; shown = false; top = undefined;
    const r = set[i];
    delete host.dataset.shown; host.dataset.asking = "";
    fill(says, !first && h("p", { class: "count" }, w.round(i + 1, ROUNDS)), h("p", { class: "sector" }, w.clue(r.sector[lang])), h("p", null, w.usual(r.usual)), h("p", { class: "ask" }, w.ask));
    const why = h("p", { id: "g-why", class: "why-not", role: "status" });
    field2 = h("input", { id: "g-exact", type: "text", inputmode: "decimal", autocomplete: "off", size: "5", maxlength: "6", placeholder: "?", "aria-describedby": "g-why", on: { input: () => {
      const v = typed(field2.value), no = !field2.value.trim() ? "" : Number.isNaN(v) ? w.whyNot.odd : v < r.half ? w.whyNot.low(r.half.toFixed(1)) : v > LIMIT ? w.whyNot.high(LIMIT) : null;
      why.textContent = no ?? ""; field2.setAttribute("aria-invalid", !!no);
      if (no === null) put(v, field2); else { guess = null; lock.disabled = true; draw(); }
    }, change: () => { if (guess !== null) field2.value = guess.toFixed(1); } } });
    lock = h("button", { type: "submit", class: "go", disabled: true }, w.lock);
    const step = (by, sign, label) => h("button", { type: "button", class: "step", "aria-label": label, on: { click: () => put((guess ?? 100) + by) } }, sign);
    foot.replaceChildren(h("form", { class: "controls", novalidate: true, on: { submit: (e) => { e.preventDefault(); if (guess !== null) answer(); } } },
      h("label", { for: "g-exact" }, w.exact), h("span", { class: "dial" }, step(-0.5, "−", w.less), field2, step(0.5, "+", w.more)), lock, why));
    foot.prepend(h("p", { class: "how" }, w.how, lang === "ja" ? "" : " ", w.hidden));
    progress(); draw();
    if (focus) { handle.focus({ preventScroll: true }); see(host); }
  };
  /** Bring the top of the game back when the last round's details had pushed it off the screen. */
  const see = (el) => { const at = el.getBoundingClientRect().top; if (at < 0 || at > innerHeight / 2) el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };

  const answer = () => {
    const r = set[i], s = score(r, guess);
    guesses.push(guess);
    kept = add(inStore ? store.read() : JSON.stringify(kept), { day: date, free, guesses }, r, s.gain);
    inStore = store.write(kept);
    reveal(true);
  };
  const reveal = (now) => {
    const r = set[i], s = score(r, guess);
    shown = true; top = roof(r, r.full, guess, r.high);
    delete host.dataset.asking; host.dataset.shown = now ? "now" : "";
    fill(says, !first && h("p", { class: "count" }, w.round(i + 1, ROUNDS)), h("h2", { class: "who" }, r.name[lang], " ", h("small", null, w.ended(yearName(r.fyEnd, lang)))),
      h("p", { class: "ask" }, w.at(r.full.toFixed(1))), h("p", null, w.was(yen(r.yen.lastFull, lang), yen(r.yen.full, lang))));
    const verdict = s.gain > 0 ? w.gain(s.gain.toFixed(1)) : s.gain < 0 ? w.loss(Math.abs(s.gain).toFixed(1)) : w.level;
    const last = i + 1 >= ROUNDS;
    const next = first ? h("a", { class: "go", href: `${home}${lang === "ja" ? "play.ja.html" : "play.html"}` }, kept.guesses.length >= ROUNDS ? w.goDone : w.go(ROUNDS - kept.guesses.length))
      : h("button", { type: "button", class: "go", on: { click: () => (last ? finish(true) : ask(i + 1, true)) } }, last ? w.finish : w.next);
    foot.replaceChildren(h("div", { class: "after" }, h("p", { class: "verdict" }, sign(mark(s.gain)), " ", verdict), next),
      misses(r, [["you", w.you, null, guess], ["sum", w.sum, w.sumHow(r), r.sum], ["own", w.own, w.ownHow(r), r.own]]),
      h("p", { class: "range-says" }, w.range(r)), source(r));
    progress(); draw();
    if (now) { live.textContent = w.heard(r.name[lang], w.at(r.full.toFixed(1)), verdict); next.focus({ preventScroll: true }); see(says); } // on a phone the controls were pressed below the picture
  };

  /** The line each one has in the picture above. The own-share rule has none there. */
  const key = (cls) => { const [el] = svg([["svg", { viewBox: "0 0 26 12", class: `key ${cls}`, "aria-hidden": "true" }]]); el.append(...svg(cls === "you" ? [["path", { d: "M1 6h14" }], ["circle", { cx: 20, cy: 6, r: 4.5 }]] : cls === "sum" ? [["path", { d: "M1 6h24" }]] : [])); return el; };
  /** Three misses on one scale. The upright line is what happened. */
  const misses = (r, rows) => {
    const most = Math.max(...rows.map(([, , , v]) => Math.abs(minus(v, r.full))), 1);
    return h("table", { class: "misses" }, h("caption", null, w.miss), h("tbody", null, rows.map(([cls, name, how, v]) => {
      const d = minus(v, r.full), i2 = h("i", { class: d < 0 ? "low" : "high" });
      i2.style.width = `${(Math.abs(d) / most) * 50}%`;
      return h("tr", { class: cls }, h("th", { scope: "row" }, key(cls), w.named(name, v), how && h("small", null, how)), h("td", { class: "bar", "aria-hidden": "true" }, h("span", null, i2)), h("td", { class: "off" }, d === 0 ? w.exactly : d < 0 ? w.low(Math.abs(d).toFixed(1)) : w.high(d.toFixed(1))));
    })));
  };
  let filings = null;
  const source = (r) => {
    const out = h("p", { role: "status" }), button = h("button", { type: "button", class: "plain", "aria-expanded": "false", on: { click: async () => {
      try { filings ??= (await (await fetch(`${home}sources.json`)).json()).filings; } catch { out.textContent = w.sourceLost; return; }
      button.setAttribute("aria-expanded", "true"); out.textContent = w.sources(filings[r.index], (d) => day(d, lang));
    } } }, w.source);
    return h("div", { class: "source" }, button, out);
  };

  // ---------- after ten ----------
  const finish = (now) => {
    const t = total(set, guesses), kind = t.gain > 0 ? "up" : t.gain < 0 ? "down" : "level", most = Math.max(t.you, t.sum, t.own, 0.1);
    i = ROUNDS; delete host.dataset.asking; host.dataset.shown = ""; host.dataset.done = "";
    const marks = t.rounds.map((s) => mark(s.gain)).join(""), title = free ? w.shareFree : w.shareDaily(dayNumber(date), day(date, lang));
    const url = document.querySelector("link[rel=canonical]"); // the public address, and nothing about the player in it
    const box = h("textarea", { readonly: true, rows: "6", "aria-label": w.share }), said = h("span", { role: "status" });
    box.value = w.shareText(title, marks, signed(t.gain), url.href);
    const head = h("h2", { class: "who", tabindex: "-1" }, kind === "level" ? w.done.level : w.done[kind](Math.abs(t.gain).toFixed(1)));
    says.replaceChildren(head, h("p", null, w.ownDone(t)));
    field.hidden = true;
    const mine = record(kept);
    fill(foot,
      h("table", { class: "misses mean" }, h("caption", null, w.average), h("tbody", null, [["you", w.you, t.you], ["sum", w.sum, t.sum], ["own", w.own, t.own]].map(([cls, name, v]) => { const b = h("i", { class: "high" }); b.style.width = `${(v / most) * 100}%`; return h("tr", { class: cls }, h("th", { scope: "row" }, name), h("td", { class: "bar", "aria-hidden": "true" }, h("span", null, b)), h("td", { class: "off" }, (v / ROUNDS).toFixed(2))); }))),
      h("p", { class: "luck" }, w.luck(Math.round(file.need / 10) * 10), lang === "ja" ? "" : " ", mine.n > 0 && w.kept(mine)),
      h("div", { class: "after" }, h("button", { type: "button", class: "go", on: { click: () => begin(true) } }, w.another), free && h("button", { type: "button", class: "go second", on: { click: () => begin(false) } }, w.back),
        h("button", { type: "button", class: "plain", on: { click: () => { store.clear(); kept = readKept(null, date); inStore = true; live.textContent = w.forgotten; const p = foot.querySelector(".luck"); p.textContent = `${w.luck(Math.round(file.need / 10) * 10)} ${w.forgotten}`; } } }, w.forget)),
      h("div", { class: "share" }, h("h3", null, w.share), box, h("p", null, h("button", { type: "button", class: "plain", on: { click: async () => { try { await navigator.clipboard.writeText(box.value); said.textContent = w.copied; } catch { box.focus(); box.select(); said.textContent = w.copyFail; } } } }, w.copy), " ", said), h("p", { class: "small" }, w.marks)));
    progress();
    if (now) { head.focus({ preventScroll: true }); see(host); }
  };
  const newDay = () => { date = today(); if (inStore) kept = readKept(store.read(), date); else kept = readKept(JSON.stringify(kept), date); set = daily(file.rounds, date, file.gone); guesses = [...kept.guesses]; };
  const begin = (atRandom) => {
    free = atRandom; delete host.dataset.done; field.hidden = false;
    if (free) { set = random(file.rounds, crypto.getRandomValues(new Uint32Array(1))[0], (id) => id in kept.met); guesses = []; } else {
      newDay();
      if (guesses.length >= ROUNDS) return finish(true);
    }
    ask(guesses.length, true);
  };

  // ---------- where the player left off ----------
  const resume = () => {
    if (first && guesses.length) { i = 0; guess = guesses[0]; reveal(false); }
    else if (guesses.length >= ROUNDS) finish(false);
    else ask(guesses.length, false);
  };
  resume();
  // A page left open overnight: today's ten are another ten now. A set that is under way can be finished.
  const wake = () => {
    if (document.visibilityState !== "visible" || free || today() === date || (guesses.length ? !first && guesses.length < ROUNDS : guess !== null)) return;
    delete host.dataset.done; field.hidden = false; newDay(); resume();
  };
  document.addEventListener("visibilitychange", wake); addEventListener("pageshow", wake);
}
