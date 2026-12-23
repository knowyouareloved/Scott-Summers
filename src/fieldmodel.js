// Everything the football field draws, as plain numbers. Pure, so it can be tested
// without a browser; src/view/field.js only turns it into elements.
import { METHODS, METRIC_FOR, isNum, percentile, impliedPrice, footballField, niceTicks } from "./valuation.js";

/**
 * How far the middle moves if any ONE peer is left out. With four or five peers a
 * median can hang on a single company; this shows how much.
 */
export function leaveOneOut(method, target, peers) {
  const vals = peers.map((p) => p?.multiples?.[method]).filter(isNum);
  if (vals.length < 3) return null; // leaving one of two out leaves a single company
  const mids = vals.map((_, i) => impliedPrice(method, percentile(vals.filter((__, j) => j !== i), 0.5), target)).filter(isNum);
  return mids.length ? { low: Math.max(0, Math.min(...mids)), high: Math.max(0, ...mids) } : null;
}

/** One row per method: {method, ok, reason, stats, low, mid, high, marks[], loo}. */
export function fieldRows(target, peers) {
  return footballField(target, peers).map((row) => {
    const marks = peers.filter((p) => isNum(p?.multiples?.[row.method])).map((p) => {
      const price = impliedPrice(row.method, p.multiples[row.method], target);
      return { code: p.code, multiple: p.multiples[row.method], price, negative: isNum(price) && price <= 0 };
    }).filter((m) => isNum(m.price)).sort((a, b) => a.price - b.price);
    return { ...row, marks: row.ok ? marks : [], loo: row.ok ? leaveOneOut(row.method, target, peers) : null };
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

/** The method whose middle depends most on a single peer, as a share of its own middle. */
export function mostFragile(rows) {
  const w = rows.filter((r) => r.ok && r.loo && r.mid > 0).map((r) => ({ row: r, spread: (r.loo.high - r.loo.low) / r.mid }));
  return w.sort((a, b) => b.spread - a.spread)[0] || null;
}

export { METHODS, METRIC_FOR };
