// The only way this site makes elements. Text goes in as text nodes, so a company
// name or a number from comps.json can never turn into markup. tests/site.test.mjs
// checks that nothing on the site builds HTML out of a string.

const SVG = "http://www.w3.org/2000/svg";

function fill(el, props, kids) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "on") for (const [type, fn] of Object.entries(v)) el.addEventListener(type, fn);
    else if (k === "css") for (const [name, val] of Object.entries(v)) el.style.setProperty(name, val);
    else if (k === "data") Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** h("p", {class: "note"}, "text", child, [more]) */
export const h = (tag, props, ...kids) => fill(document.createElement(tag), props, kids);
/** The same for SVG. */
export const s = (tag, props, ...kids) => fill(document.createElementNS(SVG, tag), props, kids);

/** "{a} costs {b}" with nodes for a and b -> a list of text and nodes. */
export function rich(template, slots) {
  return template.split(/(\{\w+\})/).filter(Boolean).map((part) => {
    const key = part.match(/^\{(\w+)\}$/)?.[1];
    return key && key in slots ? slots[key] : part;
  });
}

/** Two or more choices of which one is on. Real radio buttons, so arrow keys work. */
export function segmented({ name, legend, options, value, onChange, hidden = true }) {
  return h("fieldset", { class: "seg" },
    h("legend", { class: hidden ? "vh" : "seg-legend" }, legend),
    options.map((o) => h("label", { class: "seg-o" },
      h("input", { type: "radio", name, value: o.id, checked: o.id === value, "data-k": `${name}-${o.id}`, on: { change: () => onChange(o.id) } }),
      h("span", null, o.label))));
}

/** Slide elements marked data-flip from where they were to where they are now. */
export function remember(root) {
  const seen = new Map();
  root.querySelectorAll("[data-flip]").forEach((el) => {
    const b = el.getBoundingClientRect();
    seen.set(el.dataset.flip, { left: b.left, width: b.width });
  });
  return seen;
}
export function slideFrom(root, before) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  root.querySelectorAll("[data-flip]").forEach((el) => {
    const was = before.get(el.dataset.flip);
    if (!was) return;
    const now = el.getBoundingClientRect();
    const dx = was.left - now.left, sx = el.dataset.stretch && now.width ? was.width / now.width : 1;
    if (Math.abs(dx) < 1 && Math.abs(sx - 1) < 0.01) return;
    el.animate([{ translate: `${dx}px 0`, scale: `${sx} 1` }, { translate: "0 0", scale: "1 1" }], { duration: 380, easing: "cubic-bezier(.2,.7,.2,1)" });
  });
}
