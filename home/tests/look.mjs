// What every page of the site is held to in a real browser. Runs inside the page.
/** Nothing wider than the page, no words over other words, no control without a hand's width. */
export const layout = () => {
  const bad = [], W = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > W) bad.push(`page is ${document.documentElement.scrollWidth} wide in ${W}`);
  const seen = (el) => el.checkVisibility?.({ visibilityProperty: true }) !== false && el.getClientRects().length > 0 && !getComputedStyle(el).clipPath.startsWith("inset(50%"); // that is the way words are kept for screen readers alone
  for (const el of document.querySelectorAll("a, button, input, select, h3, textarea, p, h1 span, h2, th, td, li, dt, dd, .handle-v, svg text")) {
    if (!seen(el) || el.closest(".vh, .skip, noscript, .scrolls table")) continue; // a table in a box of its own moves sideways inside it
    const r = el.getBoundingClientRect();
    if (r.width && (r.left < -0.5 || r.right > W + 0.5)) bad.push(`off the page: ${el.tagName} ${el.textContent.slice(0, 30)} ${r.left.toFixed(0)}–${r.right.toFixed(0)}`);
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth && !["TEXTAREA", "INPUT"].includes(el.tagName) && getComputedStyle(el).display !== "inline") bad.push(`runs over its box: ${el.tagName} ${el.textContent.slice(0, 30)}`);
  }
  // lines of text by the boxes of their words, so a block that is merely wide does not count
  const boxes = [...document.querySelectorAll(".about p, .clue p, .clue h2, .field text, .handle-v, .pull, .foot p, .controls > *, .held p, .stations p, .stations dt, .stations dd, .stations li, .years li")].filter(seen).flatMap((el) => {
    const range = document.createRange(); range.selectNodeContents(el);
    return [...(el.matches(".controls > *") ? [el.getBoundingClientRect()] : range.getClientRects())].filter((r) => r.width > 1).map((r) => ({ el, l: r.left + 1, r: r.right - 1, t: r.top + r.height * 0.22, b: r.bottom - r.height * 0.22 }));
  });
  const knob = document.querySelector(".knob"); if (knob && seen(knob)) { const r = knob.getBoundingClientRect(); boxes.push({ el: knob, l: r.left, r: r.right, t: r.top, b: r.bottom }); }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], b = boxes[j]; if (a.el !== b.el && a.el.closest(".held") === b.el.closest(".held") /* a strip that stays while the page passes under it */ && !a.el.contains(b.el) && !b.el.contains(a.el) && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) bad.push(`"${(a.el.textContent || a.el.className).slice(0, 25)}" lies over "${(b.el.textContent || b.el.className).slice(0, 25)}"`); }
  return bad;
};
/** The accessibility rules, given their source; without it no rule is run (the tests say so at the end). */
export const rulesWith = (source) => async (p) => { if (!source) return []; await p.evaluate(source); return p.evaluate(async () => (await globalThis.axe.run(document, { resultTypes: ["violations"] })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`)); };
