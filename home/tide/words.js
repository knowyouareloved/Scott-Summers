// What "When is the total known?" says while it is being used, in English and Japanese. No native reader has checked the Japanese.
import { day, yen as plain } from "../words.js";
import { iso, on, over, record, width } from "./tide.js";

/** Hundredths of a percent -> "+4.9%". Profit moves so much more that a tenth of a percent would pretend. */
export const change = (v, target, digits = target === "R" ? 1 : 0) => { const t = (Math.abs(v) / 100).toFixed(digits); return `${Number(t) === 0 ? "±" : v > 0 ? "+" : "−"}${t}%`; };
export const points = (v, target) => (v / 100).toFixed(target === "R" ? 1 : 0);
export const yen = (billions, lang) => plain(billions * 1e9, lang);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const WORDS = {
  en: {
    change, month: (m) => MONTHS[m - 1], last: "last year", came: (v) => `${v} came`,
    date: (n) => day(iso(n), "en"), year: (y) => `fiscal ${y}`, pull: "Pull me", slider: "The day",
    figure: { R: "Sales", O: "Operating profit" },
    says: (l, h, t) => `${t === "R" ? "All sales" : "All operating profits"} together: between ${l} and ${h} on last year, 8 times in 10 if the model is right.`,
    ended: (v, t) => `${t === "R" ? "All sales" : "All operating profits"} together came in at ${v} on last year.`,
    reports: (s, d) => `${d.halves} of ${s.companies} companies have filed their first half, ${d.filed} their whole year.`,
    nobody: "No report yet.",
    big: (c) => `The largest to file that day: ${c.en}, ${c.annual ? "its whole year" : "its first half"}.`,
    held: (r) => (r.held === r.days ? `The range held it on every one of the ${r.days} days before.` : r.held === 0 ? `On none of the ${r.days} days before did the range hold it.` : `The range held it on ${r.held} of the ${r.days} days before.`),
    late: (d) => `This season opens on ${d}: until then somebody's last year was still missing.`,
    today: (d) => `A nowcast from the reports public on ${d}. Exploratory, not locked, no investment advice.`,
    kept: (t, way) => `For ${t === "R" ? "sales" : "operating profit"}, the rule we wrote before looking chose “${way === "apart" ? "stand on their own" : "move with the others"}”.`,
    parts: { whole: "whole year filed", half: "first half filed", none: "nothing yet" }, part: (v) => `${Math.round(v / 10)}%`,
    play: "Let the year run", stop: "Stop", lost: "The seasons did not load. Reload the page to try again.",
    value: (d, l, h) => `${d}: between ${l} and ${h}`, valueEnd: (d, v) => `${d}: the last report is in, ${v}`,
    picture: (y, t) => `Fiscal ${y}: how the range for ${t === "R" ? "all sales" : "all operating profits"} narrowed from July to the day chosen.`,
  },
  ja: {
    change, month: (m) => `${m}月`, last: "前年", came: (v) => `実績 ${v}`,
    date: (n) => day(iso(n), "ja"), year: (y) => `${y}年度`, pull: "動かす", slider: "日付",
    figure: { R: "売上高", O: "営業利益" },
    says: (l, h, t) => `すべての会社の${t === "R" ? "売上高" : "営業利益"}の合計は、前年比${l}から${h}の間。モデルが正しければ、10回に8回はこの中に収まります。`,
    ended: (v, t) => `すべての会社の${t === "R" ? "売上高" : "営業利益"}の合計は、前年比${v}でした。`,
    reports: (s, d) => `${s.companies}社のうち、上半期を提出したのは${d.halves}社、通期を提出したのは${d.filed}社です。`,
    nobody: "まだ報告書はありません。",
    big: (c) => `この日に提出した会社のうち、いちばん大きいのは${c.ja}（${c.annual ? "通期" : "上半期"}）です。`,
    held: (r) => (r.held === r.days ? `それまでの${r.days}日間、幅はずっと実績を含んでいました。` : r.held === 0 ? `それまでの${r.days}日間、幅が実績を含んだ日は1日もありませんでした。` : `それまでの${r.days}日間のうち、幅が実績を含んでいたのは${r.held}日でした。`),
    late: (d) => `この年度は${d}から始まります。それまでは、前年の数字がまだそろっていませんでした。`,
    today: (d) => `${d}までに公開された報告書による途中経過の推計です。探索的なもので、固定した予測でも投資助言でもありません。`,
    kept: (t, way) => `${t === "R" ? "売上高" : "営業利益"}では、結果を見る前に書いた規則が「${way === "apart" ? "会社ごとに独立" : "ほかの会社と一緒に動く"}」を選びました。`,
    parts: { whole: "通期を提出", half: "上半期を提出", none: "まだ" }, part: (v) => `${Math.round(v / 10)}％`,
    play: "1年を動かす", stop: "止める", lost: "データを読み込めませんでした。ページを読み込み直してください。",
    value: (d, l, h) => `${d}：${l}から${h}の間`, valueEnd: (d, v) => `${d}：最後の報告書が出て、${v}`,
    picture: (y, t) => `${y}年度：すべての会社の${t === "R" ? "売上高" : "営業利益"}の合計の幅が、7月から選んだ日までにどう狭まったか。`,
  },
};
/** Everything the page says about a day: { who, small, says, more: [sentences] }. */
export function spoken(w, s, target, way, at, panelDay) {
  const d = on(s, at), range = d[way], end = over(s, at);
  const more = end ? [w.held(record(s, way))] : [d.halves + d.filed ? w.reports(s, d) : w.nobody, d.at === at && d.big ? w.big(d.big) : "", at === s.first && s.first > s.from ? w.late(w.date(s.first)) : ""];
  if (s.open) more.push(w.today(w.date(Date.parse(panelDay) / 864e5)));
  return { who: w.date(at), small: w.year(s.year), says: end ? w.ended(change(s.truth, target), target) : w.says(change(range[0], target), change(range[2], target), target), more: more.filter(Boolean), width: width(range) };
}
