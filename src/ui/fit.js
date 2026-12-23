// Figures that have to fit a space the page cannot make bigger: the donut's total in the hole of
// the ring, and the headline figures in their cards. How wide "€25,365.50" is depends on the font,
// and the page uses the visitor's own (a third wider in one system's than in another's), so the
// text is measured and not estimated from its length.

const HOLE = 55;        // radius the total must stay inside, in the donut's units: the ring starts at 58, with a 2 px line round it
const BASELINE = 4;     // the total's baseline is this far above the centre (src/charts.js)
const LARGEST = 20;     // the total's size when it is short
const SMALLEST = 11;    // below this the total is written short instead

/**
 * The largest font size at which a line of text, centred over a circle's centre, stays inside it.
 * `box` is the text at size 1: { width, ascent }. The upper corners of the box touch the circle
 * first, because the baseline is above the centre.
 */
export function sizeInCircle({ width, ascent }, { radius = HOLE, baseline = BASELINE, largest = LARGEST } = {}) {
  // (width·s / 2)² + (baseline + ascent·s)² = radius², solved for s
  const a = (width / 2) ** 2 + ascent ** 2, b = baseline * ascent, c = baseline ** 2 - radius ** 2;
  const size = a > 0 ? (Math.sqrt(b * b - a * c) - b) / a : largest;
  return Math.min(largest, Math.floor(size * 10) / 10);
}

/**
 * Bold texts in the page's font, measured at size 1: [{ width, ascent }]. Measured off screen,
 * because the dashboard is drawn before it is shown and nothing in a hidden element has a size.
 */
export function measure(texts) {
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position: absolute; visibility: hidden; top: 0; left: 0; width: 0; height: 0; overflow: hidden; white-space: nowrap; font-weight: 700; font-size: 100px';
  const lines = texts.map(text => {
    const line = document.createElement('div'), words = document.createElement('span'), foot = document.createElement('span');
    words.textContent = text;
    foot.style.display = 'inline-block';   // empty, so it stands on the baseline
    line.append(words, foot);
    box.append(line);
    return { words, foot };
  });
  document.body.append(box);
  const sizes = lines.map(({ words, foot }) => {
    const { width, top } = words.getBoundingClientRect();
    return { width: width / 100, ascent: (foot.getBoundingClientRect().bottom - top) / 100 };
  });
  box.remove();
  return sizes;
}

/**
 * Fit the total in the middle of a donut. One too long to be read at the size that fits is
 * written short ("€36.22M"); its name and its tooltip then still say all of it.
 */
export function fitDonutTotal(ring, short) {
  const total = ring.querySelector('.donut-total');
  if (!total) return;
  const exact = total.textContent;
  const [long, brief] = measure([exact, short]).map(box => sizeInCircle(box));
  total.style.fontSize = `${long >= SMALLEST ? long : brief}px`;
  if (long >= SMALLEST) return;
  total.textContent = short;
  total.setAttribute('role', 'img');
  total.setAttribute('aria-label', exact);
  total.dataset.tip = exact;
}

/** Tell the stylesheet how wide each figure is, in its own font size: `.kpi-value` shrinks to its card by it. */
export function fitFigures(nodes) {
  measure(nodes.map(node => node.textContent)).forEach(({ width }, i) => nodes[i].style.setProperty('--ems', width.toFixed(3)));
}
