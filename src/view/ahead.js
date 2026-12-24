// The door to "What next year may bring". That section has code, words and a data file of its own, and
// most visitors look at the multiples first. So it is fetched when a reader gets near it, or
// presses its button, and the first visit stays as light as it was. Until then this stands in its place.
import { h } from "./dom.js";

let part = null, asked = null, near = null;

/** Fetch the section and its data once. A failure can be tried again. */
function load(ctx) {
  asked ??= Promise.all([import("./forward.js"), fetch("data/forecasts.json", { cache: "no-cache" }).then((r) => {
    if (r.ok) return r.json();
    if (r.status === 404) return null; // no forecasts yet: the section says so
    throw new Error(`forecasts: ${r.status}`);
  })]).then(([code, file]) => { ctx.state.forward = file; part = code.forward; }, (e) => { console.warn(e); asked = null; ctx.state.forwardLost = true; });
  return asked;
}

/** The section, or one sentence in its place if drawing it fails (a damaged file that the rules did not
 *  foresee): this is one part of the page, and the page around it must still be drawn. */
export function drawn(draw, ctx) {
  try { return draw(ctx); } catch (e) {
    console.warn(e);
    return h("section", { class: "wrap forward", "aria-labelledby": "fw-h" }, h("div", { class: "split" },
      h("div", { class: "split-text" }, h("h2", { id: "fw-h" }, ctx.L("fw_title")), h("p", null, ctx.L("fw_sub"))),
      h("div", { class: "split-main fw-none" }, h("p", { role: "status" }, ctx.L("fw_broken")))));
  }
}

export function ahead(ctx) {
  near?.disconnect();
  if (part) return drawn(part, ctx);
  const { L, state } = ctx;
  const go = () => { state.forwardLost = false; word.textContent = L("fw_wait"); load(ctx).then(() => {
    if (!section.isConnected) return; // the page was drawn again meanwhile, with the section in it
    const had = section.contains(document.activeElement), now = ahead(ctx);
    section.replaceWith(now);
    if (had) now.querySelector("button, a")?.focus({ preventScroll: true });
  }); };
  const word = h("p", { role: "status" }, state.forwardLost ? L("fw_lost") : "");
  const section = h("section", { class: "wrap forward ahead", "aria-labelledby": "fw-h" }, h("div", { class: "split" },
    h("div", { class: "split-text" }, h("h2", { id: "fw-h" }, L("fw_title")), h("p", null, L("fw_sub"))),
    h("div", { class: "split-main" }, h("button", { type: "button", class: "plain", "data-k": "fw-lead", on: { click: go } }, L("fw_open")), word)));
  if (globalThis.IntersectionObserver && !state.forwardLost) {
    near = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) { near.disconnect(); go(); } }, { rootMargin: "400px 0px" });
    near.observe(section);
  }
  return section;
}
