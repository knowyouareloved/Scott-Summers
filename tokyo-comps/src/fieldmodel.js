// Everything the football field draws, as plain numbers. Pure, so it can be tested
// without a browser; src/view/field.js only turns it into elements.
import { isNum, impliedPrice, footballField, niceTicks } from "./valuation.js";
import { fragility } from "./fragility.js";

/** One row per method: {method, ok, reason, stats, low, mid, high, marks[], fragile, loo}. */
export function fieldRows(target, peers) {
  return footballField(target, peers).map((row) => {
    const marks = peers.filter((p) => isNum(p?.multiples?.[row.method])).map((p) => {
      const price = impliedPrice(row.method, p.multiples[row.method], target);
      return { code: p.code, multiple: p.multiples[row.method], price, negative: isNum(price) && price <= 0 };
    }).filter((m) => isNum(m.price)).sort((a, b) => a.price - b.price);
    if (!row.ok) return { ...row, marks: [], fragile: null, loo: null };
    // how much hangs on one peer: src/fragility.js tries every peer set there is
    const fragile = fragility(target, peers, row.method), l = fragile.leaveOneOut;
    const loo = l ? { low: Math.max(0, l.lo), high: Math.max(0, l.hi) } : null;
    return { ...row, marks, fragile, loo };
  });
}

/**
 * The price axis. It starts at zero, so distances can be compared, and is wide
 * enough for the bars, today's price and the 52-week range. A lone extreme peer
 * may stretch it by up to 45%; beyond that its mark is pinned to the edge.
 */
export function fieldScale(rows, market = {}, tickTarget = 6) {
  const core = [market.price, market.high_52w, ...rows.filter((r) => r.ok).flatMap((r) => [r.high, r.mid, r.loo?.high])].filter(isNum);
  if (!core.length) return null;
  const need = Math.max(...core);
  const extremes = rows.filter((r) => r.ok).flatMap((r) => r.marks.map((m) => m.price)).filter((v) => v <= need * 1.45);
  const max = Math.max(need, ...extremes) * 1.05;
  return { min: 0, max, ticks: niceTicks(0, max, tickTarget), at: (v) => (Math.min(Math.max(v, 0), max) / max) * 100, beyond: (v) => v > max };
}

/** The method to explain first: profit is the easiest idea, then net assets, then the EV pair. */
export function storyMethod(rows) {
  return ["pe", "pb", "ev_ebitda", "ev_sales"].map((m) => rows.find((r) => r.method === m && r.ok)).find(Boolean) || null;
}
