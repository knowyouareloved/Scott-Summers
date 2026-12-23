// How much does "trades below its peers" depend on which peers were picked?
//
// The answer is computed, not estimated: with 5 peers there are 26 possible
// peer sets of two or more, and we simply try them all. Descriptive only: this
// says how stable a comparison is, not whether a share is cheap or dear.

import { impliedPrice, isNum, premium } from "./valuation.js";
import {
  ESTIMATORS, MAX_ENUMERATED, medianInterval, subsetEstimates,
} from "./smallsample.js";

/** Share of peer sets that must agree before we call a result steady. */
export const STEADY_SHARE = 0.9;

/**
 * Fragility of one comparison.
 *
 * `peers` are company objects; `options.multiple(company)` reads the multiple
 * (default: comps.json's), `options.implied(x)` turns a multiple into a share
 * price (default: today's bridge). Pass both to use an adjusted EV view.
 *
 * level:
 *   too_few    fewer than 3 peers have this multiple
 *   not_usable the method gives no positive implied price
 *   flips      leaving out ONE peer puts the share on the other side
 *   fragile    one peer cannot flip it, but over 10% of peer sets do
 *   steady     at least 90% of peer sets agree
 *   unanimous  the share is on the same side of every single peer
 */
export function fragility(target, peers, method, options = {}) {
  const multiple = options.multiple || ((c) => c?.multiples?.[method]);
  const implied = options.implied || ((x) => impliedPrice(method, x, target));
  const estimator = ESTIMATORS[options.estimator || "median"];
  const price = target?.market?.price;
  const used = (peers || []).map((c) => ({ code: c.code, value: multiple(c) })).filter((r) => isNum(r.value));
  const values = used.map((r) => r.value);
  const out = { method, n: values.length, price, level: "too_few" };
  if (values.length < 3) return out;

  const base = estimator(values);
  const mid = implied(base);
  if (!isNum(price) || !isNum(mid) || mid <= 0) return { ...out, level: "not_usable" };

  // An implied price of zero or less still means "the share is above it".
  const side = (x) => (price >= implied(x) ? "above" : "below");
  const baseSide = side(base);
  const loo = used.map((r, i) => {
    const m = estimator(values.filter((_, j) => j !== i));
    return { code: r.code, multiple: m, implied: implied(m), flips: side(m) !== baseSide };
  });
  // Up to 14 peers: every subset. Beyond that, only the leave-one-out sets.
  const sets = values.length <= MAX_ENUMERATED
    ? subsetEstimates(values, { estimator }) : [base, ...loo.map((l) => l.multiple)];
  const same = sets.filter((x) => side(x) === baseSide).length;
  const singles = values.filter((x) => side(x) === baseSide).length;
  const range = medianInterval(values);

  const flippers = loo.filter((l) => l.flips).map((l) => l.code);
  const share = same / sets.length;
  let level = "fragile";
  if (flippers.length) level = "flips";
  else if (singles === values.length) level = "unanimous";
  else if (share >= STEADY_SHARE) level = "steady";

  const looPrices = loo.map((l) => l.implied);
  return {
    ...out, level,
    side: baseSide,
    base: { multiple: base, implied: mid, premium: premium(price, mid) },
    leaveOneOut: { lo: Math.min(...looPrices), hi: Math.max(...looPrices), flippers },
    subsets: { total: sets.length, same, share },
    singles: { same: singles, total: values.length },
    interval: { ...range, loPrice: implied(range.lo), hiPrice: implied(range.hi) },
  };
}

const list = (xs, lang) => (lang === "ja" ? xs.join("、")
  : xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

/**
 * One or two plain sentences for a fragility result.
 * `nameOf(code)` supplies company names in the right language.
 */
export function fragilityText(r, lang = "en", nameOf = (c) => c) {
  const ja = lang === "ja";
  if (r.level === "too_few") {
    return ja ? `この倍率を計算できる比較会社が${r.n}社しかないため、結果が安定しているかは判断できません。`
      : `Only ${r.n} peer${r.n === 1 ? " has" : "s have"} this multiple, too few to say how stable the comparison is.`;
  }
  if (r.level === "not_usable") {
    return ja ? "この指標では株価を計算できないため、結果が安定しているかは判断できません。"
      : "This method gives no usable share price here, so there is nothing to test.";
  }
  const { same, total } = r.subsets;
  const s = r.side === "above";
  const sets = ja ? `${r.n}社から作れる${total}通りの組み合わせのうち${same}通りで同じ結果です。`
    : `${same} of the ${total} peer sets you can form from these ${r.n} companies give the same answer.`;
  const names = list(r.level === "flips" ? r.leaveOneOut.flippers.map(nameOf) : [], lang);
  const first = {
    flips: ja ? `結果は比較会社の選び方次第です。${names}${r.level === "flips" && r.leaveOneOut.flippers.length > 1 ? "のいずれか1社" : ""}を除くだけで、比較会社の水準より${s ? "高かった株価が低い側" : "低かった株価が高い側"}に変わります。`
      : `This depends on who you compare with: leave out ${names} and the share moves from ${s ? "above to below" : "below to above"} its peers.`,
    fragile: ja ? "どの1社を除いても結果は変わりませんが、組み合わせによっては逆になります。"
      : "No single peer changes the answer, but some other peer sets do.",
    steady: ja ? "比較会社の選び方を変えても、結果はほとんど変わりません。"
      : "The answer hardly depends on which peers you pick.",
    unanimous: ja ? `比較会社のどの1社の倍率を当てはめても、いまの株価の方が${s ? "高く" : "低く"}なります。`
      : `The share is ${s ? "above" : "below"} the level implied by every single peer.`,
  }[r.level];
  // Agreement among three companies is weak evidence however unanimous it is.
  const few = r.n > 3 ? "" : ja ? "ただし、比較会社が3社だけでは根拠として弱めです。" : " Three peers is very little to go on, though.";
  return ja ? first + sets + few : `${first} ${sets}${few}`;
}

/** What the peers can say about the true median, in one honest sentence. */
export function intervalText(r, lang = "en") {
  if (!r.interval) return "";
  const pct = (100 * r.interval.coverage).toFixed(0);
  if (r.interval.reached) {
    return lang === "ja" ? `中央値の${pct}%信頼区間を示しています。` : `The range shown is a ${pct}% confidence interval for the median.`;
  }
  return lang === "ja"
    ? `比較会社が${r.n}社では、最小値から最大値までの幅でも信頼度は${pct}%にとどまり、95%信頼区間は作れません。`
    : `With ${r.n} peers even the full range from lowest to highest is only a ${pct}% interval for the median, so no 95% interval exists.`;
}
