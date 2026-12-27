// The words of "When is the total known?" that do not change while it is used. No native reader has checked the Japanese.
// f: what page.mjs counts from tide.json and from the committed tables; no number is typed here.
export const TEXT = {
  en: (f) => ({
    title: "When is the total known? A year of company reports, day by day", about: `${f.companies} listed Japanese companies report one after another. What can be said about their sales and profits together on each day of the year, and how early in the year?`,
    h1: "When is the total known?",
    lead: `Some ${f.companies} listed Japanese companies report one after another, first their half year, then their whole year. Pull the day: yellow is behind you, and the band is where the total of all of them may end.`,
    noscript: "Pulling the day needs JavaScript. The picture shows the end of December; the tables below hold every year.",
    figure: "Figure", figures: ["Operating profit", "Sales"], year: "Fiscal year", ways: "Companies that have not reported", way: { apart: "stand on their own", hearing: "move with the others" },
    parts: "How much has been reported, measured by last year's sales",
    answer: "Not until June",
    reads: [
      ["November tells most", `Companies with ${f.rush}% of all sales file their first half in November. By the end of the month the range is down from ${f.R.opening} to ${f.R.november} points of last year's sales, and from ${f.O.opening} to ${f.O.november} points of last year's operating profit, on average.`],
      ["Winter tells almost nothing", `From December to May only companies with ${f.winter}% of sales file their whole year. The range hardly moves: ${f.R.may} points for sales, ${f.O.may} for operating profit.`],
      ["June tells the rest", `Most of these companies end their year in March and file in the second half of June. We call the range narrow once it stays within ${f.R.limit} points for sales, or ${f.O.limit} for profit. For profit that came in June in ${f.O.inJune + f.O.atEnd} of ${f.n} years. For sales it came before June in ${f.R.early} years, and in ${f.R.wrong} of those the range then missed on most days.`],
    ],
    narrow: "Narrow is not the same as right",
    narrowText: [
      ["For a whole year at a time", `The band is made to hold the end 8 times in 10. At the end of November it held the sales total in ${f.R.held} of ${f.n} years and the profit total in ${f.O.held}. And it is right or wrong for a whole year at a time: for sales it held what came on ${f.bad.held} of ${f.bad.days.toLocaleString("en")} days in fiscal 2020 to 2022, and on ${f.good.held.toLocaleString("en")} of ${f.good.days.toLocaleString("en")} in the three years after. That is why a thousand days count as three.`],
      ["Should the silent ones move?", `Should a company that is still silent move when the others report good news? We tried both and kept what a rule, written before we looked, told us to keep. For operating profit the silent ones move. For sales they stand on their own, although that band was too narrow so often. It was close: the rule averages yearly ratios, and averaging the scores first would have chosen the other. Switch below the picture and compare.`],
      ["Addition holds its own", `With every first half in, reported halves plus last year's other halves came closer to the profit total than the model's middle: ${f.sums} against ${f.model} points off on average. In June, taking the growth of those that had filed and giving it to the rest was closer for sales: ${f.carried} against ${f.modelJune} on the 20th.`],
    ],
    table: "Every year, in numbers", captions: { R: "Sales, change on last year. The range is meant to hold 8 times in 10.", O: "Operating profit, change on last year. The range is meant to hold 8 times in 10." },
    heads: ["Fiscal year", "When the season opened", "30 November", "31 May", "25 June", "What came", "Narrow from"], to: "to", never: "never before the last report", missed: "missed", wrongThen: "but it missed", sources: `“Missed”: the range did not hold what came. “Narrow from”: the first day after which the range stayed within ${f.R.limit} points for sales, ${f.O.limit} for profit. Fiscal 2019 to 2025 are our workshop: these years were known when the method was made, so they prove nothing about it.`,
    not: "What this page cannot say", nots: [
      ["Whether the method is good", `${f.n} years are ${f.n} totals, however many companies and days stand behind them. Even a perfect 80% range would miss one or two of them.`],
      ["How Japan is doing", `These companies were picked in 2026 among large ones, many with well-known brands. A few are so big that the total behaves as if it had about ${f.worth} members, not ${f.companies}.`],
      ["What the market knew", "A day here is the day a report reached the authority's archive, EDINET. Companies tell the exchange earlier: days earlier for a half year, weeks earlier for a whole one. Somebody who listens there knows the total sooner."],
    ],
    fold: "For readers who know statistics", folded: [
      `Each company's forecast is taken as it was published: a start-of-year forecast until its half-year report, the hierarchical model after it, the figure itself after its annual report. The total is the sum in 4,000 joint draws. Nineteen published points per forecast cut the far tails a little: with the model's own 199 the band at the end of November holds the sales total in ${f.fine} of ${f.n} years, not ${f.R.held}, and both choices stay as they are.`,
      "“Move with the others” gives the half-year news and the last surprise of every company a part shared by the year and one shared by its industry. How large these are is learned from earlier years only; then they are worked out from the reports that are in. In invented markets where that is true, it cuts the CRPS of the total by up to half and its ranges hold.",
      "The choice rests on the interval score of the 80% range of the total, year by year. For sales the mean of the yearly ratios was above 1 and the ratio of the means below 1; the rule had named the first. The variogram score within industries said the opposite of the rule for both figures. Seven years do not settle it.",
      "Companies that moved their year end, changed their accounting standard or left the market are left out of that year. The reports on file in July did not show which ones these would be. The first year in which a company counts its sales in a new way is left out too, but by a date known beforehand.",
    ],
    links: { method: "The method, written before the first table, and all results" },
  }),
  ja: (f) => ({
    title: "合計は、いつわかるのか：会社の報告書でたどる1年", about: `日本の上場企業およそ${f.companies}社が、次々に報告書を出します。その売上高と営業利益の合計について、1年のそれぞれの日に何が言えるか。そして、それは年のどれだけ早い時期か。`,
    h1: "合計は、いつわかるのか。",
    lead: `日本の上場企業およそ${f.companies}社が、まず上半期を、次に通期を、順に報告します。日付を動かしてみてください。黄色はもう過ぎた日々、帯は、すべての会社の合計が行き着きそうな範囲です。`,
    noscript: "日付を動かすにはJavaScriptが必要です。図は12月末の時点です。すべての年度の数字は下の表にあります。",
    figure: "項目", figures: ["営業利益", "売上高"], year: "年度", ways: "まだ報告していない会社は", way: { apart: "会社ごとに独立", hearing: "ほかの会社と一緒に動く" },
    parts: "報告の進み具合（前年の売上高で測った割合）",
    answer: "6月まで、わからない",
    reads: [
      ["11月に、大半がわかる", `売上の${f.rush}％にあたる会社が、11月に上半期の報告書を出します。11月末までに、幅は平均で、売上高が前年の${f.R.opening}ポイントから${f.R.november}ポイントへ、営業利益が前年の${f.O.opening}ポイントから${f.O.november}ポイントへ狭まります。`],
      ["冬は、ほとんど何もわからない", `12月から5月までに通期を提出するのは、売上の${f.winter}％にあたる会社だけです。幅はほぼそのままで、売上高は${f.R.may}ポイント、営業利益は${f.O.may}ポイントです。`],
      ["残りは、6月にわかる", `多くの会社は3月に年度を終え、6月後半に報告書を出します。幅が売上高で${f.R.limit}ポイント、営業利益で${f.O.limit}ポイント以内にとどまるようになった日を「幅が狭まった日」とします。営業利益では、${f.n}年のうち${f.O.inJune + f.O.atEnd}年が6月でした。売上高では${f.R.early}年で6月より前でしたが、そのうち${f.R.wrong}年は、そのあとほとんどの日で外れていました。`],
    ],
    narrow: "狭いことと、正しいことは違う",
    narrowText: [
      ["1年まるごと、当たるか外れるか", `帯は、10回に8回は結果を含むように作っています。11月末に結果を含んでいたのは、売上高の合計で${f.n}年のうち${f.R.held}年、営業利益の合計で${f.O.held}年でした。しかも、当たるときも外れるときも1年まるごとです。売上高の帯が実績を含んでいたのは、2020〜2022年度では${f.bad.days.toLocaleString("en")}日のうち${f.bad.held}日、その後の3年では${f.good.days.toLocaleString("en")}日のうち${f.good.held.toLocaleString("en")}日でした。だから、千日あっても3回分にしかなりません。`],
      ["黙っている会社も動かすか", `ほかの会社が良い報告をしたら、まだ報告していない会社の見込みも上げるべきでしょうか。両方を試し、結果を見る前に書いた規則に従って選びました。営業利益では一緒に動かします。売上高では会社ごとに独立させます。その帯はたびたび狭すぎたのですが、規則がそう決めました。僅差でした。規則は年ごとの比を平均しますが、先に点数を平均していれば、もう一方が選ばれていました。図の下で切り替えて比べられます。`],
      ["足し算は手ごわい", `上半期が出そろった時点では、「今年の上半期＋前年の下半期」のほうが、モデルの真ん中より営業利益の合計に近く、外れは平均で${f.sums}ポイント対${f.model}ポイントでした。6月には、提出済みの会社の伸びを残りの会社に当てはめるほうが、売上高では近くなりました（20日時点で${f.carried}対${f.modelJune}）。`],
    ],
    table: "すべての年度を数字で", captions: { R: "売上高、前年比。幅は10回に8回は結果を含むように作っています。", O: "営業利益、前年比。幅は10回に8回は結果を含むように作っています。" },
    heads: ["年度", "始まりの日", "11月30日", "5月31日", "6月25日", "実績", "幅が狭まった日"], to: "〜", never: "最後の報告書まで、なし", missed: "外れ", wrongThen: "ただし外れ", sources: `「外れ」は、幅が結果を含まなかったことを示します。「幅が狭まった日」は、そのあと幅がずっと売上高で${f.R.limit}ポイント、営業利益で${f.O.limit}ポイント以内だった最初の日です。2019〜2025年度の結果は、方法を作ったときにもう知られていました。この方法の良さを証明するものではありません。`,
    not: "このページではわからないこと", nots: [
      ["この方法が良いかどうか", `会社や日がいくら多くても、${f.n}年は${f.n}個の合計です。完璧な80％の幅でも、そのうち一つか二つは外れます。`],
      ["日本経済の調子", `ここにあるのは、2026年に選んだ、大きくて名の知られた会社が中心です。とても大きな会社が少しあるため、合計は、${f.companies}社ではなく同じ大きさの会社およそ${f.worth}社の合計のようにふるまいます。`],
      ["市場が知っていたこと", "ここでの日付は、報告書がEDINETに提出された日です。会社はそれより早く取引所で発表します。半期なら数日、通期なら数週間早くなります。そちらを見ている人は、もっと早く合計を知ります。"],
    ],
    fold: "統計に詳しい方へ", folded: [
      `各社の予測は公表したときのまま使います。半期の報告書までは期初の予測、そのあとは階層モデル、有価証券報告書のあとは実績そのものです。合計は、4,000回の同時抽出の中で足し合わせます。公表した19点だけを使うので、分布の端が少し切れます。モデル自身の199点を使うと、11月末の売上高の帯が結果を含むのは${f.n}年のうち${f.R.held}年ではなく${f.fine}年になります。二つの選択は変わりません。`,
      "「一緒に動く」では、上半期の知らせと最後の驚きのそれぞれに、年度で共通の部分と業種で共通の部分を持たせます。その大きさは以前の年度だけから学び、共通の部分は、その年に出た報告書から求めます。これが正しい架空の市場では、合計のCRPSが最大で半分ほどになり、幅も正しく結果を含みます。",
      "選択は、合計の80％の幅の区間スコアを年度ごとに比べて決めました。売上高では、年ごとの比の平均が1を上回り、平均どうしの比は1を下回りました。規則が指定していたのは前者です。業種内のバリオグラム・スコアは、どちらの項目でも規則と逆の答えでした。7年では決着しません。",
      "決算期を変えた会社、会計基準を変えた会社、上場をやめた会社は、その年度から除いています。どの会社がそうなるかは、7月までに出ていた報告書からはわかりませんでした。売上の数え方が新しくなった最初の年も除いていますが、こちらは前もって決まっていた日付によるものです。",
    ],
    links: { method: "最初の表より前に書いた方法と、すべての結果（英語）" },
  }),
};
