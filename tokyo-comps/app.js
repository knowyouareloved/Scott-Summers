// tokyo comps: loads the data, keeps one small state object, and redraws the page
// from it. The sums are in src/valuation.js, the sections in src/view/.
import { fieldRows } from "./src/fieldmodel.js";
import { t } from "./src/i18n.js";
import { parseHash, buildHash } from "./src/url.js";
import { hasNumbers } from "./src/trace.js";
import { VIEWS } from "./src/evview.js";
import { h, remember, slideFrom } from "./src/view/dom.js";
import { makeContext } from "./src/view/context.js";
import { opening } from "./src/view/opening.js";
import { field, placeLabels } from "./src/view/field.js";
import { bridge } from "./src/view/bridge.js";
import { scatter } from "./src/view/scatter.js";
import { table, SORT_KEYS } from "./src/view/table.js";
import { ahead, sofar, onrecord } from "./src/view/ahead.js";
import { outlook } from "./src/view/outlook.js";
import { LIMITS } from "./src/forecast.js";
import { evidence } from "./src/view/evidence.js";
import { trust } from "./src/view/trust.js";
import { method, footer } from "./src/view/method.js";
import { openTrace } from "./src/view/tracepanel.js";

// The first company a visitor sees. For Mitsubishi Electric all four measures work,
// with today's price in the middle of them, and none of its own figures needs a
// footnote. A company far from its peers makes a poor first example: read backwards,
// Fast Retailing's price asks for a 64% return on equity, which looks like a fault.
// If it isn't in the data, the first company that is.
const FIRST = "6503";
const SORT = { key: "market_cap", dir: -1 };

const $ = (sel) => document.querySelector(sel);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } },
};
const homeLang = store.get("tc-lang") || ((navigator.language || "").startsWith("ja") ? "ja" : "en");

const state = {
  lang: homeLang, code: null, sector: null, peers: [], defaults: [], sort: { ...SORT }, ev: "simple", group: "multiples",
  universe: null, comps: null, quality: null, likeness: null, forecast: null, forward: null, nowcast: null, assume: null, measure: "roe", extra: null, index: {}, problem: null,
};

// ---------- loading ----------
async function json(path, optional = false) {
  try {
    const r = await fetch(path, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return await r.json();
  } catch (e) {
    if (!optional) console.warn(e);
    return null;
  }
}

async function boot() {
  chrome();
  [state.universe, state.comps] = await Promise.all([json("data/universe.json"), json("data/comps.json")]);
  if (!state.universe) return problem("error");
  for (const [id, sector] of Object.entries(state.universe.sectors)) {
    for (const [code, entry] of Object.entries(sector.companies)) state.index[code] = { ...entry, sector: id };
  }
  if (!Object.keys(state.comps?.companies || {}).some(known)) return problem(state.comps ? "empty" : "error");
  readHash(true);
  render();
  absent();
  addEventListener("hashchange", () => {
    const { at } = parseHash(location.hash);
    if (readHash()) { render(); if (!at && scrollY > 400) $("#h1").scrollIntoView(); }
    if (at) goToRecord();
    absent();
  });
  // Smaller files that add to the page: what the EV views need, what the automatic
  // checks said, how alike the peers are, and the return forecasts (forecast.json) once they could
  // be tested. All optional. The forecasts of sales and profit, the year so far and the locked record come with src/view/ahead.js.
  const more = state.comps.schema_version >= 2 ? ["research/bridge", "quality", "peers", "forecast"] : [];
  [state.extra, state.quality, state.likeness, state.forecast] = await Promise.all(more.map((f) => json(`data/${f}.json`, true)));
  if (state.extra || state.quality || state.likeness) render();
  if (parseHash(location.hash).at) goToRecord();
}

/** "#at=record": the sections above it are fetched on demand and would push it down while it is read, so all three come first. */
async function goToRecord() {
  await Promise.all([ahead, sofar, onrecord].map((section) => section.load(ctx)));
  render();
  const title = $("#rc-h");
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
  title.scrollIntoView();
}

/** An address with a company that is not on this page shows another one, so it is said which. The sentence goes when that one does (render). */
let saidOf = null;
function absent() {
  const { code } = parseHash(location.hash);
  if (!code || known(code)) return;
  say(ctx.L("absent", { code, name: ctx.name(state.code) }), false, 9000);
  saidOf = state.code;
}

const known = (code) => hasNumbers(state.comps?.companies?.[code]) && !!state.index[code];
const sectorPeers = (code) => Object.keys(state.universe.sectors[state.index[code].sector].companies).filter((c) => c !== code && known(c));

/** Take the view from the address. Returns whether there is anything new to draw. */
function readHash(first = false) {
  const want = parseHash(location.hash);
  if (!want.code || !known(want.code)) {
    if (!first) return false;
    want.code = known(FIRST) ? FIRST : Object.keys(state.index).find(known);
    delete want.peers;
  }
  if (!first && location.hash === currentHash()) return false;
  open(want.code);
  if (want.peers) state.peers = want.peers.filter((c) => known(c) && c !== want.code);
  if (want.sort && SORT_KEYS.includes(want.sort.key)) state.sort = want.sort;
  if (VIEWS.includes(want.ev)) state.ev = want.ev;
  if (want.assume) state.assume = Object.fromEntries(Object.entries(LIMITS).map(([k, l]) => [k, Math.min(l.max, Math.max(l.min, want.assume[k]))]));
  if (want.lang) state.lang = want.lang;
  return true;
}

function open(code) {
  state.code = code;
  state.sector = state.index[code].sector;
  state.defaults = sectorPeers(code);
  state.peers = [...state.defaults];
}

const currentHash = () => buildHash({ code: state.code, peers: state.peers, sort: state.sort, ev: state.ev, assume: state.assume, lang: state.lang }, { peers: state.defaults, sort: SORT, ev: "simple", lang: homeLang });

// ---------- what a click can do ----------
const resizers = new Set();
const actions = {
  open(code) { open(code); history.pushState(null, "", currentHash()); render(); },
  toggle(code) {
    state.peers = state.peers.includes(code) ? state.peers.filter((c) => c !== code) : [...state.peers, code];
    commit();
  },
  resetPeers() { state.peers = [...state.defaults]; commit(); $('[data-k="adder"]')?.focus(); },
  ev(id) { state.ev = id; commit(); },
  // the sliders redraw their own section, so only the address changes here
  assume(values) { state.assume = values; history.replaceState(null, "", currentHash()); },
  measure(id) { state.measure = id; commit(false); },
  sort(key) { state.sort = { key, dir: state.sort.key === key ? -state.sort.dir : -1 }; commit(false); },
  group(id) { state.group = id; commit(false); },
  trace(spec) { openTrace(ctx, spec); },
  say,
  onResize(fn) { resizers.add(fn); },
};
let ctx = null;

function commit(announce = true) {
  history.replaceState(null, "", currentHash());
  render();
  if (announce) say(ctx.L("updated", { name: ctx.short(state.code), n: ctx.peers.length }), true);
}

/** Speak to screen readers, and show the line for a moment unless it's only for them. */
let hush;
function say(text, quiet = false, ms = 2600) {
  const el = $("#say");
  el.textContent = text;
  el.classList.toggle("vh", quiet);
  clearTimeout(hush);
  if (!quiet) hush = setTimeout(() => { el.textContent = ""; el.classList.add("vh"); }, ms);
}

// ---------- drawing ----------
function render() {
  const app = $("#app"), before = remember(app);
  const focus = document.activeElement?.closest?.("[data-k]")?.dataset.k;
  const opened = new Map([...app.querySelectorAll("details[data-k]")].map((d) => [d.dataset.k, d.open]));
  resizers.clear();
  if (saidOf && saidOf !== state.code) { saidOf = null; say("", true); }
  ctx = makeContext(state, actions);
  const rows = fieldRows(ctx.target, ctx.peers);
  app.replaceChildren(opening(ctx, rows), field(ctx, rows), bridge(ctx), scatter(ctx), ahead(ctx), sofar(ctx), onrecord(ctx), outlook(ctx), table(ctx), evidence(ctx), trust(ctx), method(ctx));
  opened.forEach((isOpen, k) => { const d = app.querySelector(`details[data-k="${CSS.escape(k)}"]`); if (d) d.open = isOpen; });
  // the same number can be on the page twice, once inside a closed table
  if (focus) [...app.querySelectorAll(`[data-k="${CSS.escape(focus)}"]`)].find((el) => el.checkVisibility?.() ?? true)?.focus({ preventScroll: true });
  slideFrom(app, before);
  words();
  document.title = `${ctx.name(state.code)} (${state.code}) | tokyo comps`;
}

function problem(kind) {
  state.problem = kind;
  const L = (k) => t(state.lang, k);
  $("#app").replaceChildren(h("section", { class: "wrap problem" }, h("h1", { id: "h1" }, L(`${kind}_title`)), h("p", null, L(`${kind}_body`))));
  words();
}

// ---------- the frame around it ----------
function words() {
  const L = (k, v) => t(state.lang, k, v);
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = L(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-label]").forEach((el) => { el.setAttribute("aria-label", L(el.dataset.i18nLabel)); });
  document.querySelectorAll("#lang button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === state.lang)));
  const date = ctx?.target?.market?.price_date;
  $("#asof").textContent = date ? L("prices_of", { date: ctx.date(date) }) : "";
  $("#link").hidden = !ctx;
  $("#foot").replaceChildren(...footer(makeContext(state, actions)).filter(Boolean));
}

function chrome() {
  $("#lang").addEventListener("click", (e) => {
    const lang = e.target.closest("button[data-lang]")?.dataset.lang;
    if (!lang || lang === state.lang) return;
    state.lang = lang;
    store.set("tc-lang", lang);
    if (state.code) { history.replaceState(null, "", currentHash()); render(); } else if (state.problem) problem(state.problem); else words();
  });
  $("#theme").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    store.set("tc-theme", next);
  });
  $("#link").addEventListener("click", async () => {
    history.replaceState(null, "", currentHash());
    try { await navigator.clipboard.writeText(location.href); say(t(state.lang, "copied")); } catch { say(t(state.lang, "copy_failed")); }
  });
  const dialog = $("#trace");
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); }); // a click beside the panel
  let queued = 0;
  addEventListener("resize", () => {
    cancelAnimationFrame(queued);
    queued = requestAnimationFrame(() => { const g = $(".grid"); if (g) placeLabels(g); resizers.forEach((fn) => fn()); });
  });
  document.fonts?.ready.then(() => { const g = $(".grid"); if (g) placeLabels(g); });
  words();
}

boot();
