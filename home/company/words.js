// What "Who is closer?" says while it is being used, in English and Japanese. No native reader has checked the Japanese.
import { yen as plainYen, day } from "../words.js";

/** contest.json counts in million yen. A loss carries its sign in front of the unit. */
export const yen = (millions, lang) => { const v = Math.round(millions) * 1e6; return v < 0 ? `−${plainYen(-v, lang)}` : v === 0 ? (lang === "ja" ? "0円" : "¥0") : plainYen(v, lang); };
const list = (names, and, comma) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(comma)}${and}${names.at(-1)}`);
const pct = (v) => `${(100 * v).toFixed(v < 0.0995 ? 1 : 0)}%`;

export const WORDS = {
  en: {
    who: { said: "The company", model: "The model", share: "Usual share", rest: "Plain sum" },
    how: { model: { R: "the middle of its range", O: "the middle of a mixture of six" }, share: "first half ÷ its usual share of the year", rest: "first half + the rest of last year" },
    said: { on: (d) => `said on ${day(d, "en")}`, kept: (first, d) => `first said on ${day(first, "en")}, unchanged on ${day(d, "en")}`, up: (d, old) => `raised from ${old} on ${day(d, "en")}`, down: (d, old) => `lowered from ${old} on ${day(d, "en")}`,
      range: (a, b) => `${a} to ${b}`, none: "gives no forecast", unread: "Its own forecast has not been read here yet." },
    year: (d) => `year to ${day(d, "en")}`, pull: "Pull me", slider: "Where the year ends", untouched: "No end chosen yet",
    heads: ["The year is not over.", "This year is over."],
    before: "Nobody is closest yet. The year is not over.",
    ends: (v) => `If the year ends at ${v},`,
    best: (names, off, part) => `${list(names, " and ", ", ")} ${names.length > 1 ? "are level, both" : names[0] === "Plain sum" ? "is closest," : "is closest,"} ${off} off${part ? ` (${part})` : ""}.`,
    level: (names) => `${list(names, " and ", ", ")} hit it exactly.`,
    chose: "Nobody has won. You chose this end.",
    out: (v, d) => `It ended at ${v}, reported on ${day(d, "en")}.`, once: "One year of one company says nothing about who forecasts better.",
    rangeNote: "Counted with its width, so a range pays for being vague. A single number pays its whole distance.",
    ruler: (names) => `A ruler of possible year ends. From the top: ${names.join(", ")}.`, last: "last year",
    apart: (v) => `${pct(v)} apart`, due: (d) => `due by ${day(d, "en")}`, outcome: (v) => `ended at ${v}`, open: (name) => `Show ${name} on the ruler`, strip: (names) => `From low to high: ${names.join(", ")}.`,
    trial: "A rehearsal. The companies' own numbers and the outcomes on this page are made up.",
    lost: "The forecasts did not load. Reload the page to try again.", noProfit: "This company reports no operating profit, so only sales are shown.", valueText: (v, names) => `${v}: ${list(names, " and ", ", ")} closest`,
  },
  ja: {
    who: { said: "会社予想", model: "モデル", share: "いつもの割合", rest: "足し算" },
    how: { model: { R: "予測の幅の真ん中", O: "六つを混ぜた予測の真ん中" }, share: "上半期 ÷ 1年に占めるいつもの割合", rest: "上半期＋前年の残り" },
    said: { on: (d) => `${day(d, "ja")}公表`, kept: (first, d) => `${day(first, "ja")}公表、${day(d, "ja")}も変更なし`, up: (d, old) => `${day(d, "ja")}に${old}から上方修正`, down: (d, old) => `${day(d, "ja")}に${old}から下方修正`,
      range: (a, b) => `${a}〜${b}`, none: "予想の公表なし", unread: "会社自身の予想は、まだここに読み取っていません。" },
    year: (d) => `${day(d, "ja")}に終わる年度`, pull: "動かす", slider: "1年の終わり", untouched: "まだ選んでいません",
    heads: ["1年は、まだ終わっていない。", "この1年は、もう終わった。"],
    before: "いちばん近いのが誰かは、まだ決まっていません。年度の途中です。",
    ends: (v) => `もし${v}で終わったら、`,
    best: (names, off, part) => `いちばん近いのは${list(names, "と", "、")}で、差は${off}${part ? `（${part}）` : ""}です。`,
    level: (names) => `${list(names, "と", "、")}と、ぴたりと同じです。`,
    chose: "まだ誰も当てていません。この終わりは、あなたが決めたものです。",
    out: (v, d) => `${v}で終わりました（${day(d, "ja")}提出）。`, once: "1社の1年だけでは、誰の予測が優れているかはわかりません。",
    rangeNote: "幅の広さも数えています。あいまいな予測ほど損をします。一つの数字は、離れた分がそのまま数えられます。",
    ruler: (names) => `1年の終わりの物差し。上から順に、${names.join("、")}。`, last: "前年",
    apart: (v) => `開き${pct(v)}`, due: (d) => `期限 ${day(d, "ja")}`, outcome: (v) => `実績 ${v}`, open: (name) => `${name}を物差しで見る`, strip: (names) => `低いほうから、${names.join("、")}。`,
    trial: "予行演習です。このページの会社予想と実績は、架空の数字です。",
    lost: "予測を読み込めませんでした。ページを読み込み直してください。", noProfit: "この会社は営業利益を開示していないため、売上だけを示します。", valueText: (v, names) => `${v}：いちばん近いのは${list(names, "と", "、")}`,
  },
};
/** What stands beside the company's number: when it was said, and what it was before. */
export function when(said, w, lang) {
  if (!said) return w.said.unread;
  if (said.none) return w.said.none;
  const point = (s) => s.value ?? (s.low + s.high) / 2;
  if (!said.first || said.first.on === said.on) return w.said.on(said.on);
  if (point(said.first) === point(said)) return w.said.kept(said.first.on, said.on);
  return (point(said) > point(said.first) ? w.said.up : w.said.down)(said.on, yen(point(said.first), lang));
}
