// The doors to "What next year may bring", "This year so far" and "On the record". Each of those sections has code,
// words and a data file of its own, and most visitors look at the multiples first. So a section is
// fetched when a reader gets near it, or presses its button, and the first visit stays as light as
// it was. Until then a door stands in its place.
import { h } from "./dom.js";

/** The section, or one sentence in its place if drawing it fails (a damaged file that the rules did not
 *  foresee): this is one part of the page, and the page around it must still be drawn. */
export function drawn(draw, ctx, id = "fw") {
  const d = DOORS[id];
  try { return draw(ctx); } catch (e) {
    console.warn(e);
    return frame(ctx, d, "", h("div", { class: "split-main fw-none" }, h("p", { role: "status" }, ctx.L(`${d.id}_broken`))));
  }
}

const frame = (ctx, d, cls, main) => h("section", { class: `wrap ${d.cls}${cls}`, "aria-labelledby": `${d.id}-h` }, h("div", { class: "split" },
  h("div", { class: "split-text" }, h("h2", { id: `${d.id}-h` }, ctx.L(`${d.id}_title`)), h("p", null, ctx.L(`${d.id}_sub`))), main));

/** A data file that may not be there yet: null for "no such file", an error for anything else. */
const optional = (path) => fetch(path, { cache: "no-cache" }).then((r) => {
  // a download that breaks off fails here, and can be tried again; a whole file that is not JSON is damaged
  if (r.ok) return r.text().then((body) => { try { return JSON.parse(body); } catch { return { unreadable: true }; } });
  if (r.status === 404) return null; // nothing made yet: the section says so
  throw new Error(`${path}: ${r.status}`);
});
/** A stylesheet that only this section needs. The policy allows files of this site alone. */
const sheet = (href) => new Promise((done, fail) => document.head.append(h("link", { rel: "stylesheet", href, on: { load: done, error: () => fail(new Error(href)) } })));

/** A section's scripts, all of which must have arrived before the first is imported: Chrome (seen in 153) and
 *  WebKit never fetch again a script whose import failed once, so a failure must happen here, where it leaves no mark. */
const code = (names, section) => Promise.all(names.map((f) => fetch(`src/${f}.js`).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.text(); }))).then(section);

const DOORS = {
  fw: { id: "fw", cls: "forward", key: "forward", lost: "forwardLost", get: () => Promise.all([code(["words-forward", "forward", "view/forwardtrace", "view/forward"], () => import("./forward.js").then((m) => m.forward)), optional("data/forecasts.json")]) },
  nc: { id: "nc", cls: "nowcast", key: "nowcast", lost: "nowcastLost",
    // it says why the section above can show a range for the same year, so it waits for that section's file too
    get: (ctx) => Promise.all([code(["words-nowcast", "nowcast", "yen", "forward", "view/nowcast"], () => import("./nowcast.js").then((m) => m.nowcast)), optional("data/nowcast.json"), sheet("nowcast.css"), ahead.load(ctx)]) },
  // written by arena/score.py; until the first lock there is no such file, and the section says so
  rc: { id: "rc", cls: "onrecord", key: "record", lost: "recordLost", get: () => Promise.all([code(["words-record", "record", "nowcast", "yen", "view/record"], () => import("./record.js").then((m) => m.onrecord)), optional("arena/record/live/page.json"), sheet("record.css")]) },
};

function door(d) {
  let part = null, asked = null, near = null;
  /** Fetch the section and its data once. A failure can be tried again. */
  const load = (ctx) => (asked ??= d.get(ctx).then(([draw, file]) => { ctx.state[d.key] = file; part = draw; }, (e) => { console.warn(e); asked = null; ctx.state[d.lost] = true; }));
  return Object.assign(section, { load });
  function section(ctx) {
    near?.disconnect();
    if (part) return drawn(part, ctx, d.id);
    const { L, state } = ctx;
    const go = () => { state[d.lost] = false; word.textContent = L(`${d.id}_wait`); load(ctx).then(() => {
      if (!el.isConnected) return; // the page was drawn again meanwhile, with the section in it
      const had = el.contains(document.activeElement), now = section(ctx);
      el.replaceWith(now);
      if (had) now.querySelector("button, a")?.focus({ preventScroll: true });
    }); };
    const word = h("p", { role: "status" }, state[d.lost] ? L(`${d.id}_lost`) : "");
    const el = frame(ctx, d, " ahead", h("div", { class: "split-main" }, h("button", { type: "button", class: "plain", "data-k": `${d.id}-lead`, on: { click: go } }, L(`${d.id}_open`)), word));
    if (globalThis.IntersectionObserver && !state[d.lost]) {
      near = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) { near.disconnect(); go(); } }, { rootMargin: "400px 0px" });
      near.observe(el);
    }
    return el;
  };
}

export const ahead = door(DOORS.fw), sofar = door(DOORS.nc), onrecord = door(DOORS.rc);
