// The words of the game, in English and Japanese. No native reader has checked the Japanese.
export const WORDS = {
  en: {
    round: (i, n) => `Round ${i} of ${n}`, daily: (n) => `Today's ten, no. ${n}`, free: "Ten at random",
    clue: (sector) => `Sector: ${sector}.`, usual: (p) => `In earlier years its first half brought ${p}% of the year's sales.`,
    ask: "Where did its year end?", hidden: "The company and the year stay hidden until you have answered.",
    how: "Last year's sales are 100. Drag the open end of the line, or type a number.",
    pull: "Drag me", slider: "Full-year sales, last year is 100", less: "Less, by half a point", more: "More, by half a point", exact: "Your figure", points: "points",
    says: (v, d) => `${v}, ${d === 0 ? "the same as last year" : `${Math.abs(d).toFixed(1)}% ${d > 0 ? "above" : "below"} last year`}`,
    lock: "Lock it in", start: "Start", half: "Half year", full: "Full year", last: "last year",
    plot: (r) => `Last year: ${r.last.toFixed(1)} after the first half, 100 at the end. This year: ${r.half.toFixed(1)} after the first half.`,
    plotShown: (r) => `This year ended at ${r.full.toFixed(1)}.`,
    ended: (year) => `year to ${year}`, was: (a, b) => `Sales went from ${a} to ${b}.`, at: (v) => `It ended at ${v}.`,
    heard: (name, at, verdict) => `${name}: ${at} ${verdict}.`,
    miss: "How far each one was off", you: "You", sum: "The sum", own: "The usual-share rule",
    sumHow: (r) => `${r.half.toFixed(1)} so far + ${(100 - r.last).toFixed(1)} from the rest of last year`, ownHow: (r) => `${r.half.toFixed(1)} so far ÷ its usual share of the year`, named: (name, v) => `${name}: ${v.toFixed(1)}`,
    whyNot: { odd: "Type a number. Last year's sales are 100.", low: (v) => `It cannot be less than the ${v} already reported.`, high: (v) => `This page takes figures up to ${v}.` },
    low: (v) => `${v} too low`, high: (v) => `${v} too high`, exactly: "exactly right",
    gain: (v) => `${v} points closer than the sum`, loss: (v) => `${v} points further off than the sum`, level: "Level with the sum",
    range: (r) => `On the day of the half-year report the study gave a range too, built to hold 8 times in 10: ${r.low.toFixed(1)} to ${r.high.toFixed(1)}. This one ${r.held ? "held" : "did not hold"}.`,
    source: "Where these figures come from", sources: ([report, filed, annual, annualFiled], day) => `Half-year report ${report}, filed ${day(filed)}. Annual report ${annual}, filed ${day(annualFiled)}. Both from EDINET.`,
    sourceLost: "The list of filings did not load. Press again to retry.",
    next: "Next company", finish: "See the result", total: (v) => `So far: ${v} against the sum`, totalNone: "Your score against the sum starts at 0",
    done: { up: (v) => `You finished ${v} points ahead of the sum.`, down: (v) => `You finished ${v} points behind the sum.`, level: "You finished level with the sum." },
    average: "Average miss in ten rounds, in points",
    ownDone: (t) => (t.ownGain > 0 ? `The usual-share rule finished ${t.ownGain.toFixed(1)} ahead of the sum on the same ten.` : t.ownGain < 0 ? `The usual-share rule finished ${Math.abs(t.ownGain).toFixed(1)} behind the sum on the same ten.` : "The usual-share rule finished level with the sum on the same ten."),
    luck: (need) => `Ten rounds cannot tell skill from luck. On these past cases, a player as good as the usual-share rule would need about ${need} rounds before the lead could be told from chance.`,
    kept: (r) => `On this device you have met ${r.n} ${r.n === 1 ? "company-year" : "company-years"}, ${r.mean > 0 ? `${r.mean.toFixed(1)} points a round ahead of the sum` : r.mean < 0 ? `${Math.abs(r.mean).toFixed(1)} points a round behind the sum` : "level with the sum"}.`,
    forget: "Forget my rounds", forgotten: "Forgotten. Nothing about your rounds is left on this device.",
    share: "Your result as text", copy: "Copy", copied: "Copied", copyFail: "Copying was refused. The text is selected: copy it yourself.",
    shareDaily: (n, date) => `no. ${n}, ${date}`, shareFree: "ten at random",
    shareText: (t, marks, gain, url) => `Beat the sum, ${t}\n${marks}\n${gain} points against the sum over ten half-year reports\n${url}`,
    marks: "○ closer than the sum, × further off, △ level", another: "Ten more at random", back: "Today's ten", go: (n) => `Play the other ${n}`, goDone: "See your result for today",
    lost: "The past cases did not load, so there is no game right now.", retry: "Try again", mark: { "○": "closer than the sum", "×": "further off than the sum", "△": "level with the sum" }, open: "not played yet",
  },
  ja: {
    round: (i, n) => `${n}問中${i}問目`, daily: (n) => `今日の10問 第${n}回`, free: "ランダムな10問",
    clue: (sector) => `業種：${sector}。`, usual: (p) => `これまでの年は、上半期で年間売上の${p}％を占めていました。`,
    ask: "売上は1年でどこまで届いたでしょうか。", hidden: "会社名と年度は、答えたあとに表示します。",
    how: "前年の売上を100とします。線の先を動かすか、数字を入力してください。",
    pull: "動かす", slider: "通期の売上（前年＝100）", less: "0.5減らす", more: "0.5増やす", exact: "あなたの予想", points: "ポイント",
    says: (v, d) => `${v}、${d === 0 ? "前年と同じ" : `前年より${Math.abs(d).toFixed(1)}％${d > 0 ? "多い" : "少ない"}`}`,
    lock: "これで決定", start: "期首", half: "中間", full: "期末", last: "前年",
    plot: (r) => `前年は上半期で${r.last.toFixed(1)}、期末で100。今年は上半期で${r.half.toFixed(1)}。`,
    plotShown: (r) => `今年は${r.full.toFixed(1)}で終わりました。`,
    ended: (year) => `${year}期`, was: (a, b) => `売上は${a}から${b}になりました。`, at: (v) => `結果は${v}でした。`,
    heard: (name, at, verdict) => `${name}。${at}${verdict}。`,
    miss: "それぞれの外れ幅", you: "あなた", sum: "足し算", own: "いつもの割合",
    sumHow: (r) => `今年の上半期${r.half.toFixed(1)}＋前年の下半期${(100 - r.last).toFixed(1)}`, ownHow: (r) => `今年の上半期${r.half.toFixed(1)}÷その会社のいつもの割合`, named: (name, v) => `${name}：${v.toFixed(1)}`,
    whyNot: { odd: "数字を入力してください。前年の売上が100です。", low: (v) => `すでに報告された${v}より小さくはなりません。`, high: (v) => `このページで使えるのは${v}までです。` },
    low: (v) => `${v}低い`, high: (v) => `${v}高い`, exactly: "ぴったり",
    gain: (v) => `足し算より${v}ポイント近い`, loss: (v) => `足し算より${v}ポイント遠い`, level: "足し算と同じ",
    range: (r) => `半期の報告書が出た日に、10回に8回は収まるように作られた予想の幅は${r.low.toFixed(1)}〜${r.high.toFixed(1)}でした。結果は${r.held ? "その中に収まりました" : "その外に出ました"}。`,
    source: "数字の出どころ", sources: ([report, filed, annual, annualFiled], day) => `半期の報告書 ${report}（${day(filed)}提出）、有価証券報告書 ${annual}（${day(annualFiled)}提出）。どちらもEDINET。`,
    sourceLost: "書類の一覧を読み込めませんでした。もう一度押してください。",
    next: "次の会社へ", finish: "結果を見る", total: (v) => `ここまで、足し算に対して${v}`, totalNone: "足し算に対する得点は0から始まります",
    done: { up: (v) => `足し算に${v}ポイント差で勝ちました。`, down: (v) => `足し算に${v}ポイント差で負けました。`, level: "足し算と引き分けでした。" },
    average: "10問の平均の外れ幅（ポイント）",
    ownDone: (t) => (t.ownGain > 0 ? `同じ10問で「いつもの割合」は足し算より${t.ownGain.toFixed(1)}ポイント良い結果でした。` : t.ownGain < 0 ? `同じ10問で「いつもの割合」は足し算より${Math.abs(t.ownGain).toFixed(1)}ポイント悪い結果でした。` : "同じ10問で「いつもの割合」は足し算と同じでした。"),
    luck: (need) => `10問では、実力と運を見分けられません。この過去の事例では、「いつもの割合」と同じくらい上手な人でも、差が偶然でないと言えるまでに約${need}問かかります。`,
    kept: (r) => `この端末でこれまでに${r.n}件に答え、1問あたり${r.mean > 0 ? `足し算より${r.mean.toFixed(1)}ポイント近い` : r.mean < 0 ? `足し算より${Math.abs(r.mean).toFixed(1)}ポイント遠い` : "足し算と同じ"}成績です。`,
    forget: "記録を消す", forgotten: "消しました。この端末に記録は残っていません。",
    share: "結果のテキスト", copy: "コピー", copied: "コピーしました", copyFail: "コピーできませんでした。選択された文字を手でコピーしてください。",
    shareDaily: (n, date) => `第${n}回（${date}）`, shareFree: "ランダムな10問",
    shareText: (t, marks, gain, url) => `足し算に勝てるか ${t}\n${marks}\n半期の報告書10件、足し算に対して${gain}ポイント\n${url}`,
    marks: "○ 足し算より近い、× 遠い、△ 同じ", another: "ランダムにもう10問", back: "今日の10問", go: (n) => `残りの${n}問に答える`, goDone: "今日の結果を見る",
    lost: "過去の事例を読み込めなかったため、いまはゲームができません。", retry: "もう一度試す", mark: { "○": "足し算より近い", "×": "足し算より遠い", "△": "足し算と同じ" }, open: "まだ答えていません",
  },
};
/** 31 Mar 2023; in Japanese 2023年3月31日. */
export const day = (iso, lang) => {
  const [y, m, d] = iso.split("-").map(Number);
  return lang === "ja" ? `${y}年${m}月${d}日` : `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
};
/** A company's fiscal year by its last month: 2023年3月(期). */
export const yearName = (iso, lang) => (lang === "ja" ? `${+iso.slice(0, 4)}年${+iso.slice(5, 7)}月` : day(iso, lang));
/** Yen to three figures. */
export function yen(v, lang) {
  const units = lang === "ja" ? [[1e12, "兆円"], [1e8, "億円"], [1e4, "万円"], [1, "円"]] : [[1e12, "tn"], [1e9, "bn"], [1e6, "m"], [1, ""]];
  const [unit, name] = units.find(([u]) => Math.abs(v) >= 0.9995 * u) ?? units[3], n = v / unit, size = Math.abs(n);
  const text = unit === 1 || size >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(size >= 10 ? 1 : 2);
  return lang === "ja" ? `${text}${name}` : `¥${text}${name}`;
}
