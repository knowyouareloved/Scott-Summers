// Tiny dependency-free SVG chart builders. Each returns an SVGElement.
// Hover tooltips are driven by data-tip attributes, handled once in app.js.

const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs = {}, children = []) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, v);
  for (const c of children) node.append(c);
  return node;
}
const text = (x, y, str, attrs = {}) => { const t = el('text', { x, y, ...attrs }); t.textContent = str; return t; };

function niceMax(v) {
  if (v <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map(m => m * exp).find(m => m >= v);
}

/** What a chart says when there is nothing to draw (never an SVG with an invented scale). */
function emptyState(message) {
  const p = document.createElement('p');
  p.className = 'empty chart-empty';
  p.textContent = message;
  return p;
}

// Month steps a thinned axis may use. All but 4 divide a year, so January keeps its label.
const LABEL_STEPS = [1, 2, 3, 4, 6, 12, 24, 60, 120];
const AXIS_CHAR_PX = 6.2;         // average advance of one character of the 11px axis text

/**
 * The label under each monthly bar ('' = none), thinned to what fits.
 *   slot      width of one bar's slot, in the same units as the font size
 *   labelFor  month → its short name ("Sep"; "juil." in French)
 *   minGap    room one label needs (default: the longest label's width plus a space)
 * Up to 12 months read "Jan Feb Mar"; longer histories print the year on each January
 * and on the first bar, and keep every 2nd, 3rd, 6th... calendar month in between.
 */
export function barLabels(months, { slot = Infinity, labelFor = m => m, minGap } = {}) {
  const years = months.length > 12;
  const names = months.map(m => (years && m.endsWith('-01') ? m.slice(0, 4) : String(labelFor(m))));
  const longest = Math.max(years ? 4 : 0, ...names.map(name => name.length));
  const need = minGap ?? Math.ceil(longest * AXIS_CHAR_PX + 7);
  const step = LABEL_STEPS.find(s => s * slot >= need) ?? LABEL_STEPS.at(-1);
  const index = m => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
  const out = months.map((m, i) => (index(m) % step === 0 ? names[i] : ''));
  if (years) {
    // The first bar says which year the axis starts in, when the next label leaves it room.
    const next = out.findIndex((label, i) => i > 0 && label);
    if (next < 0 || next * slot >= need) out[0] = months[0].slice(0, 4);
  }
  return out;
}

/**
 * The viewBox width for the monthly bars: the width of the box they are drawn in, so one unit
 * is one CSS pixel and the 11px axis text is 11px on a phone, in the narrow column of a small
 * laptop and on a wide screen alike. A box that is not laid out yet (width 0) gets the default.
 */
export function barsWidth(containerWidth, { min = 240, max = 760, fallback = 720 } = {}) {
  if (!(containerWidth > 0)) return fallback;
  return Math.round(Math.min(max, Math.max(min, containerWidth)));
}

/**
 * Stacked monthly bars, `width` units wide (see barsWidth).
 *   fmt       amount → text for a segment's tooltip
 *   fmtTick   amount → text for the value axis
 *   labelFor  month → its name in the tooltip; shortLabelFor → its name under the bar
 */
export function stackedBars(options) {
  const { months, series, colors, fmt, fmtTick = fmt, labelFor, shortLabelFor = labelFor, width = 720 } = options;
  if (!months.length) return emptyState('No months to chart yet.');
  const W = width, H = W < 480 ? 250 : 300, pad = { l: 56, r: 12, t: 12, b: 32 };
  const cats = Object.keys(series).sort((a, b) => series[b].reduce((x, y) => x + y) - series[a].reduce((x, y) => x + y));
  const totals = months.map((_, i) => cats.reduce((a, c) => a + series[c][i], 0));
  const max = niceMax(Math.max(...totals));
  // The left margin grows when the longest axis label ("€50,000") would not fit in it.
  const ticks = [0, 1, 2, 3, 4].map(i => fmtTick((max / 4) * i));
  pad.l = Math.max(pad.l, Math.ceil(Math.max(...ticks.map(t => t.length)) * AXIS_CHAR_PX) + 12);
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const bw = iw / months.length;
  const y = v => pad.t + ih - (v / max) * ih;

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart bars', role: 'img', 'aria-label': 'Monthly spending by category' });
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    svg.append(el('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: 'gridline' }));
    svg.append(text(pad.l - 8, y(v) + 4, ticks[i], { class: 'axis', 'text-anchor': 'end' }));
  }
  const labels = barLabels(months, { slot: bw, labelFor: shortLabelFor });
  months.forEach((m, i) => {
    let acc = 0;
    const x = pad.l + i * bw + bw * 0.18;
    const g = el('g', { class: 'bar' });
    for (const c of cats) {
      const v = series[c][i];
      if (!v) continue;
      g.append(el('rect', {
        x, width: bw * 0.64, y: y(acc + v), height: Math.max(0, y(acc) - y(acc + v)),
        fill: colors[c], 'data-tip': `${labelFor(m)} · ${c}: ${fmt(v)}`, 'data-cat': c, 'data-month': m,
      }));
      acc += v;
    }
    svg.append(g);
    if (labels[i]) svg.append(text(x + bw * 0.32, H - pad.b + 18, labels[i], { class: 'axis', 'text-anchor': 'middle' }));
  });
  return svg;
}

/**
 * The largest font size (px, at most `max`) at which `label` is about `room` px wide.
 * The donut's hole is a fixed size and its total is not: "€5,780,980.12" has to shrink to fit.
 */
export function fitFontSize(label, { max = 20, min = 9, room = 104, charWidth = 0.58 } = {}) {
  const fitted = Math.floor((room / (label.length * charWidth)) * 10) / 10;
  return Math.max(min, Math.min(max, fitted));
}

/** Donut chart of category totals. The centre prints their sum with `fmt`, like every slice. */
export function donut({ entries, colors, fmt, centerLabel }) {
  const S = 220, r = 88, inner = 58, cx = S / 2, cy = S / 2;
  const sum = entries.reduce((a, [, v]) => a + v, 0);
  const total = sum || 1;                          // divisor only: the centre prints the real sum
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'chart donut', role: 'img', 'aria-label': 'Spending by category' });
  let angle = -Math.PI / 2;
  const pt = (rad, a) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
  for (const [name, v] of entries) {
    const sweep = (v / total) * Math.PI * 2;
    const end = angle + Math.min(sweep, Math.PI * 2 - 1e-4);
    const large = sweep > Math.PI ? 1 : 0;
    const [x1, y1] = pt(r, angle), [x2, y2] = pt(r, end), [x3, y3] = pt(inner, end), [x4, y4] = pt(inner, angle);
    svg.append(el('path', {
      d: `M${x1},${y1} A${r},${r} 0 ${large} 1 ${x2},${y2} L${x3},${y3} A${inner},${inner} 0 ${large} 0 ${x4},${y4}Z`,
      fill: colors[name], 'data-tip': `${name}: ${fmt(v)} (${((v / total) * 100).toFixed(1)}%)`, 'data-cat': name,
    }));
    angle += sweep;
  }
  const centre = text(cx, cy - 4, fmt(sum), { class: 'donut-total', 'text-anchor': 'middle' });
  centre.style.fontSize = `${fitFontSize(centre.textContent)}px`;
  svg.append(centre);
  svg.append(text(cx, cy + 16, centerLabel, { class: 'axis', 'text-anchor': 'middle' }));
  return svg;
}

const DAY_MS = 86_400_000;
// The calendar is drawn at these sizes in CSS pixels, whatever the period: the SVG gets a
// width and height of its own and the card scrolls sideways when the history is long.
const HEAT = { cell: 14, gap: 3, left: 34, top: 26, monthRoom: 26, yearRoom: 50 };
const dayMs = date => Date.parse(`${date}T00:00:00Z`);

/**
 * Where everything in the calendar goes, for the days `from` to `to` ('YYYY-MM-DD').
 *   startMs   the Monday the first column begins on
 *   weeks     number of columns
 *   width, height   size of the drawing in px; it does not depend on the box it is put in
 *   labels    [{ week, month: 'YYYY-MM', withYear }], one per month on the column of its first
 *             Monday, and one on the first column so that a file of a few days still says
 *             which month it shows. The year is printed on the first label and on each
 *             January once the period spans more than one calendar year.
 * null when the two dates are not a period.
 */
export function heatmapGeometry(from, to) {
  const first = dayMs(from), last = dayMs(to);
  if (Number.isNaN(first) || Number.isNaN(last) || last < first) return null;
  const startMs = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY_MS;   // back to Monday
  const weeks = Math.floor((last - startMs) / DAY_MS / 7) + 1;
  const severalYears = from.slice(0, 4) !== to.slice(0, 4);

  const labels = [];
  for (let week = 0; week < weeks; week++) {
    const monday = new Date(startMs + week * 7 * DAY_MS);
    if (monday.getUTCDate() > 7) continue;         // not the first Monday of its month
    const month = monday.toISOString().slice(0, 7);
    labels.push({ week, month, withYear: severalYears && month.endsWith('-01') });
  }
  // The first column gets a label of its own unless the next one is too close to leave it room:
  // "Feb" is two columns wide, "Feb 2026" three.
  const room = severalYears ? 3 : 2;
  if (!labels.length || labels[0].week >= room) labels.unshift({ week: 0, month: from.slice(0, 7), withYear: false });
  labels[0].withYear = severalYears;

  const step = HEAT.cell + HEAT.gap;
  const lastLabel = labels.at(-1);
  const labelEnd = HEAT.left + lastLabel.week * step + (lastLabel.withYear ? HEAT.yearRoom : HEAT.monthRoom);
  return {
    startMs, weeks, labels,
    width: Math.max(HEAT.left + weeks * step - HEAT.gap, labelEnd),
    height: HEAT.top + 7 * step - HEAT.gap,
  };
}

/** GitHub-style calendar heatmap of daily spend, at a fixed cell size (see heatmapGeometry). */
export function calendarHeatmap({ daily, from, to, fmt }) {
  const geometry = typeof from === 'string' && typeof to === 'string' ? heatmapGeometry(from, to) : null;
  if (!geometry) return emptyState('No days to show yet.');
  const { startMs, width, height, labels } = geometry;
  const step = HEAT.cell + HEAT.gap;

  // Quantile thresholds so one big purchase doesn't wash out the scale.
  const values = Object.values(daily).sort((a, b) => a - b);
  const q = p => values[Math.floor(p * (values.length - 1))] ?? 0;
  const thresholds = [q(0.25), q(0.5), q(0.75), q(0.92)];
  const level = v => (!v ? 0 : 1 + thresholds.filter(t => v > t).length);

  const svg = el('svg', {
    viewBox: `0 0 ${width} ${height}`, width, height,
    class: 'chart heatmap', role: 'img', 'aria-label': 'Daily spending calendar',
  });
  ['Mon', '', 'Wed', '', 'Fri', '', ''].forEach((name, dow) => {
    if (name) svg.append(text(0, HEAT.top + dow * step + 11, name, { class: 'axis' }));
  });
  for (const label of labels) {
    const date = new Date(`${label.month}-01T00:00:00Z`);
    const format = { month: 'short', timeZone: 'UTC', ...(label.withYear ? { year: 'numeric' } : {}) };
    svg.append(text(HEAT.left + label.week * step, 12, date.toLocaleString(undefined, format), { class: 'axis' }));
  }
  const lastMs = dayMs(to);
  for (let ms = dayMs(from); ms <= lastMs; ms += DAY_MS) {
    const index = Math.round((ms - startMs) / DAY_MS);
    const key = new Date(ms).toISOString().slice(0, 10);
    const v = daily[key] ?? 0;
    svg.append(el('rect', {
      x: HEAT.left + Math.floor(index / 7) * step, y: HEAT.top + (index % 7) * step,
      width: HEAT.cell, height: HEAT.cell, rx: 2,
      class: `heat l${level(v)}`, 'data-tip': `${key}: ${v ? fmt(v) : 'no spending'}`, 'data-date': key,
    }));
  }
  return svg;
}

/** Horizontal bar list (HTML, easier to make accessible than SVG text). */
export function barList(items, { colors, fmt, label }) {
  if (!items.length) return emptyState('No spending to rank yet.');
  const max = Math.max(...items.map(i => i.total), 1);
  const ul = document.createElement('ul');
  ul.className = 'barlist';
  for (const item of items) {
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="barlist-label"></span>
      <span class="barlist-track"><span class="barlist-fill"></span></span>
      <span class="barlist-value"></span>`;
    li.querySelector('.barlist-label').textContent = label(item);
    li.querySelector('.barlist-value').textContent = fmt(item.total);
    const fill = li.querySelector('.barlist-fill');
    fill.style.width = `${(item.total / max) * 100}%`;
    fill.style.background = colors[item.category];
    li.dataset.tip = `${item.count} transaction${item.count === 1 ? '' : 's'} · ${item.category}`;
    li.dataset.merchant = item.merchant;
    ul.append(li);
  }
  return ul;
}
