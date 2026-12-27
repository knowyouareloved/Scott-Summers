// What "Who is closer?" says while it is being used, in English and Japanese. No native reader has checked the Japanese.
import { yen as plainYen, day } from "../words.js";
import { pointOf } from "./contest.js";

/** contest.json counts in million yen. A loss carries its sign in front of the unit. */
export const yen = (millions, lang) => { const v = Math.round(millions) * 1e6; return v < 0 ? `−${plainYen(-v, lang)}` : v === 0 ? (lang === "ja" ? "0円" : "¥0") : plainYen(v, lang); };
const list = (names, and, comma) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(comma)}${and}${names.at(-1)}`);
const pct = (v) => `${(100 * v).toFixed(v < 0.0995 ? 1 : 0)}%`;

export const WORDS = {
  en: {
    who: { said: "The company", model: "The model", share: "Usual share", rest: "Plain sum" },
    how: { model: { R: "the middle of its range", O: "the middle of a mixture of six" }, share: "first half ÷ its usual share of the year", rest: "first half + the rest of last year" },
    said: { on: (d) => `said on ${day(d, "en")}`, kept: (d) => `, unchanged on ${day(d, "en")}`, up: (d, old) => `raised from ${old} on ${day(d, "en")}`, down: (d, old) => `lowered from ${old} on ${day(d, "en")}`,
      figure: (s, y) => (Number.isFinite(s.value) ? y(s.value) : `${y(s.low)} to ${y(s.high)}`), kinds: { none: "gives no forecast", words: "gives its outlook in words, not in figures", other_period: "gives a figure for another period, not for the full year", withdrawn: "its earlier forecast no longer stands", not_reached: "its release could not be read here", not_used: "read here, but not used: the checks did not clear it" }, unread: "Its own forecast has not been read here yet." },
    year: (d) => `year to ${day(d, "en")}`, pull: "Pull me", slider: "Where the year ends", untouched: "No end chosen yet",
    heads: ["The report is not.", "So is the report."],
    before: "Nobody is closest yet. The annual report is not in.",
    ends: (v) => `If the year ends at ${v},`,
    best: (names, off, part) => `${list(names, " and ", ", ")} ${names.length > 1 ? "are level," : "is closest,"} ${off} off (${part} of last year's figure).`,
    bestRange: (names, miss, part) => `${list(names, " and ", ", ")} ${names.length > 1 ? "score the same" : "scores best"}, ${miss} (${part} of last year's figure). Nought would be perfect.`,
    level: (names) => `${list(names, " and ", ", ")} hit it exactly.`,
    chose: "Nobody has won. You chose this end.",
    out: (v, d) => `It ended at ${v}, reported on ${day(d, "en")}.`, once: "One year of one company says nothing about who forecasts better.",
    rangeNote: "A range pays for its distance and for its width, a single number for its whole distance.",
    ruler: (names) => `A ruler of possible year ends. From the top: ${names.join(", ")}.`, last: "last year",
    apart: (v) => `${pct(v)} apart`, due: (d) => `due by ${day(d, "en")}`, outcome: (v) => `ended at ${v}`, open: (name) => `Show ${name} on the ruler`, strip: (names) => `From low to high: ${names.join(", ")}.`,
    trial: "A rehearsal. The companies' own numbers and the outcomes on this page are made up.",
    lost: "The forecasts did not load. Reload the page to try again.", noProfit: "This company reports no operating profit, so only sales are shown.", outside: (c) => (c.set === "evidence" ? "" : c.why === "next_cohort" ? "This year belongs to the next round of the test. It is shown, not counted." : "This year had ended before the lock, so its result may already have been announced at the stock exchange. It is shown, not counted in the test."), valueText: (v, names) => `${v}: ${list(names, " and ", ", ")} closest`,
  },
  ja: {
    who: { said: "会社予想", model: "モデル", share: "いつもの割合", rest: "足し算" },
    how: { model: { R: "予測の幅の真ん中", O: "六つを混ぜた予測の真ん中" }, share: "上半期 ÷ 1年に占めるいつもの割合", rest: "上半期＋前年の残り" },
    said: { on: (d) => `${day(d, "ja")}公表`, kept: (d) => `、${day(d, "ja")}も変更なし`, up: (d, old) => `${day(d, "ja")}に${old}から上方修正`, down: (d, old) => `${day(d, "ja")}に${old}から下方修正`,
      figure: (s, y) => (Number.isFinite(s.value) ? y(s.value) : `${y(s.low)}〜${y(s.high)}`), kinds: { none: "予想の公表なし", words: "見通しは文章だけで、数字はなし", other_period: "通期ではない期間の予想だけ", withdrawn: "以前の予想は取り下げ", not_reached: "資料をここでは読めず", not_used: "読み取ったものの、確認が済まず使っていません" }, unread: "会社自身の予想は、まだここに読み取っていません。" },
    year: (d) => `${day(d, "ja")}に終わる年度`, pull: "動かす", slider: "1年の終わり", untouched: "まだ選んでいません",
    heads: ["報告書は、まだ。", "報告書も、出た。"],
    before: "いちばん近いのが誰かは、まだ決まっていません。有価証券報告書が出ていないからです。",
    ends: (v) => `もし${v}で終わったら、`,
    best: (names, off, part) => `いちばん近いのは${list(names, "と", "、")}で、差は${off}（前年の${part}）です。`,
    bestRange: (names, miss, part) => `成績がいちばん良いのは${list(names, "と", "、")}で、${miss}（前年の${part}）です。0が満点です。`,
    level: (names) => `${list(names, "と", "、")}と、ぴたりと同じです。`,
    chose: "まだ誰も当てていません。この終わりは、あなたが決めたものです。",
    out: (v, d) => `${v}で終わりました（${day(d, "ja")}提出）。`, once: "1社の1年だけでは、誰の予測が優れているかはわかりません。",
    rangeNote: "幅のある予測は、離れた分と幅の広さの両方が数えられます。一つの数字は、離れた分がそのまま数えられます。",
    ruler: (names) => `1年の終わりの物差し。上から順に、${names.join("、")}。`, last: "前年",
    apart: (v) => `開き${pct(v)}`, due: (d) => `期限 ${day(d, "ja")}`, outcome: (v) => `実績 ${v}`, open: (name) => `${name}を物差しで見る`, strip: (names) => `低いほうから、${names.join("、")}。`,
    trial: "予行演習です。このページの会社予想と実績は、架空の数字です。",
    lost: "予測を読み込めませんでした。ページを読み込み直してください。", noProfit: "この会社は営業利益を開示していないため、売上だけを示します。", outside: (c) => (c.set === "evidence" ? "" : c.why === "next_cohort" ? "この年度は、次の回の試験に入ります。ここには示しますが、数えません。" : "この年度は、固定の前に終わっていました。証券取引所ですでに結果が発表されていたかもしれないため、ここには示しますが、試験には数えません。"), valueText: (v, names) => `${v}：いちばん近いのは${list(names, "と", "、")}`,
  },
};
/** What stands beside the company's number: when it was said, and what it was before. */
export function when(said, w, lang) {
  if (!said) return w.said.unread;
  const point = pointOf;
  if (point(said) === null) return w.said.kinds[said.kind] ?? w.said.unread;
  const day1 = said.since ?? said.on, now = point(said), then = said.before;
  return `${then === undefined ? w.said.on(day1) : (now > then ? w.said.up : w.said.down)(day1, yen(then, lang))}${said.since ? w.said.kept(said.on) : ""}`;
}
