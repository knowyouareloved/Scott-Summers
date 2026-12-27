// What "The sky at half-year" says while it is used, in English and Japanese. No native reader has checked the Japanese.
import { change } from "./sky.js";
import { day } from "../words.js";

const pct = (log, digits = 1) => { const v = 100 * change(log), s = Math.abs(v).toFixed(Math.abs(v) >= 99.5 ? 0 : digits); return +s === 0 ? `${s}%` : `${v < 0 ? "−" : "+"}${s}%`; };
const plain = (log) => `${Math.abs(100 * change(log)).toFixed(0)}%`;
const count = (n) => n.toLocaleString("en-US");
export const WORDS = {
  en: {
    pct, year: (y) => `Fiscal ${y}`,
    axisX: "First half grew more →", axisY: "Whole year grew more ↑", diagonal: "went on as it began", middle: "the middle",
    sky: (s, name) => `${name ? `${name}: ` : ""}${count(s.n)} ${s.n === 1 ? "company" : "companies"}. In the middle, the first half changed by ${pct(s.x)} and the whole year by ${pct(s.y)}.`,
    band: (s) => `8 in 10 ended their year between ${plain(s.low)} ${s.low < 0 ? "below" : "above"} and ${plain(s.high)} ${s.high < 0 ? "below" : "above"} where the first half pointed.`,
    open: (d) => `These years were not over when their forecasts were locked on ${day(d, "en")}. Each hollow star stands at the middle of its forecast. Real years will scatter more widely than these.`,
    unread: (n) => (n ? `${count(n)} more companies are counted, not drawn: nobody here has read their figures. They are kept for a test whose rule is written first.` : ""),
    out: (n) => (n ? `${n} ${n === 1 ? "star lies" : "stars lie"} beyond the edge and ${n === 1 ? "waits" : "wait"} there.` : ""),
    picture: (s) => `Map of ${count(s.n)} companies. Across: change of the first half. Up: change of the whole year. The arrow keys go from star to star, Page Down and Page Up through all of them from left to right, plus and minus zoom, Escape lets go.`,
    star: (c, s, open) => `${c.en}: first half ${pct(s.x)}, whole year ${pct(s.y)}${open ? " (forecast)" : ""}`,
    here: (s, name, open) => `${name}. First half: ${pct(s.x)} on last year's. Whole year: ${pct(s.y)}${open ? ", the middle of the model's forecast" : ""}.`,
    notHere: (name, y) => `${name} has no star in fiscal ${y}. Its figures could not be compared, or are not on file.`,
    nobody: (y) => `No company of this industry has a star in fiscal ${y}. Their figures could not be compared, or are not on file.`,
    ownYears: "The yellow line joins its years.", none: "No company matches. Try part of a name, or its four-character code.", found: (n, shown) => (n > shown ? `${shown} of ${n} shown` : `${n} found`),
    play: "Play the years", stop: "Stop", all: "All industries", lost: "The map did not load. The table below still works.",
    companies: "Company", closer: "Show it", openComps: "Open in Tokyo Comps", trial: "A test sky. These companies are made up.",
  },
  ja: {
    pct, year: (y) => `${y}年度`,
    axisX: "上半期の伸びが大きい →", axisY: "通期の伸びが大きい ↑", diagonal: "上半期の勢いのまま", middle: "真ん中",
    sky: (s, name) => `${name ? `${name}：` : ""}${count(s.n)}社。真ん中の値は、上半期が${pct(s.x)}、通期が${pct(s.y)}です。`,
    band: (s) => `10社に8社は、上半期の勢いが示した所より${plain(s.low)}${s.low < 0 ? "下" : "上"}から${plain(s.high)}${s.high < 0 ? "下" : "上"}までの間で1年を終えました。`,
    open: (d) => `この年度は、${day(d, "ja")}に予測を固定したとき、途中でした。中が空いた星は、その予測の真ん中にあります。実際の結果は、これより大きく散らばります。`,
    unread: (n) => (n ? `ほかに${count(n)}社は、数だけを示し、描いていません。ここでは誰もその数字を読んでいません。規則を先に書いた試験のために残してあります。` : ""),
    out: (n) => (n ? `${n}個の星は枠の外にあり、端に置いてあります。` : ""),
    picture: (s) => `${count(s.n)}社の地図。横は上半期の変化、縦は通期の変化。矢印キーで星から星へ、Page DownとPage Upで左から右へ順に、プラスとマイナスで拡大と縮小、Escapeで選択をやめます。`,
    star: (c, s, open) => `${c.ja}：上半期${pct(s.x)}、通期${pct(s.y)}${open ? "（予測）" : ""}`,
    here: (s, name, open) => `${name}。上半期は前年比${pct(s.x)}、通期は${pct(s.y)}${open ? "（モデルの予測の真ん中）" : ""}。`,
    notHere: (name, y) => `${name}の星は、${y}年度にはありません。数字を比べられないか、書類がありません。`,
    nobody: (y) => `${y}年度には、この業種の星がありません。数字を比べられないか、書類がありません。`,
    ownYears: "黄色い線は、この会社の年を順に結んだものです。", none: "該当する会社がありません。名前の一部か、4文字の証券コードで探してください。", found: (n, shown) => (n > shown ? `${n}社のうち${shown}社を表示` : `${n}社`),
    play: "年を順に動かす", stop: "止める", all: "すべての業種", lost: "地図を読み込めませんでした。下の表は使えます。",
    companies: "会社", closer: "地図で見る", openComps: "Tokyo Compsで開く", trial: "試験用の空です。会社はすべて架空です。",
  },
};
