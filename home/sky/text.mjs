// The words of "The sky at half-year" that do not change while it is used. No native reader has checked the Japanese.
export const TEXT = {
  en: (f) => ({
    title: "The sky at half-year: where companies' years went after a good or a bad start", about: `${f.stars} fiscal years of ${f.n} listed Japanese companies as a map: how the first half changed, how the whole year then changed, and the gap nobody could know.`,
    h1: "They began alike. They did not end alike.",
    lead: "Every star is one company's year. Further right, its first half grew more. Higher up, its whole year did. The half-year report says how far right. How high is still open that day.",
    size: `${f.n} companies so far. The map is built to hold the whole market and is meant to grow.`,
    year: "Fiscal year", industry: "Industry", search: "Find a company", zoomIn: "Zoom in", zoomOut: "Zoom out", whole: "Whole sky", noscript: "The map needs JavaScript. The table below does not.",
    read: "How to read it", reads: [
      ["The band", "Along the dashed line a year goes on as it began. The stars gather around it, and how widely they scatter is what a forecast made at the half year is up against."],
      ["The drift", "Go from 2020 to 2021. The whole sky moves at once, because companies share one economy. That is why a thousand companies in one year are far from a thousand independent tests."],
      ["The size", "A bigger star had more sales the year before. The radius follows the logarithm: ten times the sales adds the same amount each time."],
    ],
    table: "The same sky as a table", caption: (y) => `Fiscal ${y}, by industry`, heads: ["Industry", "Companies", "First half, middle", "Whole year, middle", "8 in 10 ended, measured from where the first half pointed"], short: ["Companies: ", "First half: ", "Whole year: ", "8 in 10: "], to: "to",
    source: `Finished years are the ${f.cases} cases of our second study, sales only, each with both years on one accounting basis. ${f.missing}`, missing: "Fiscal 2021 has the fewest: that spring many companies changed how they count sales, and a year counted in two ways has no star.",
    links: { contest: "Who is closer? The forecasts of the years in progress", cases: "How the cases were chosen", shape: "The shape of a year" },
  }),
  ja: (f) => ({
    title: "半年の空：良い出だし、悪い出だしのあと、会社の1年はどこへ行ったか", about: `日本の上場企業${f.n}社の、${f.stars}年度分の地図。上半期がどう変わり、通期がどう変わったか。そして、半年の時点では誰にもわからなかった差。`,
    h1: "始まりは似ていた。終わりは違った。",
    lead: "星の一つひとつが、ある会社の1年です。右にあるほど上半期の売上が、上にあるほど通期の売上が伸びました。半期の報告書でわかるのは、どれだけ右かまでです。どれだけ上かは、その日にはまだ決まっていません。",
    size: `いまは${f.n}社です。市場全体が入るように作ってあり、これから増やしていくつもりです。`,
    year: "年度", industry: "業種", search: "会社を探す", zoomIn: "拡大", zoomOut: "縮小", whole: "空全体", noscript: "地図にはJavaScriptが必要です。下の表は、なくても読めます。",
    read: "読み方", reads: [
      ["帯", "破線の上では、1年が上半期の勢いのまま続きます。星はその周りに集まります。その散らばりの広さが、半年の時点で行う予測の難しさです。"],
      ["全体の動き", "2020年度から2021年度へ動かしてみてください。空全体がいっぺんに動きます。会社は同じ景気の中にいるからです。だから、同じ年の千社は、互いに独立した千回の試験にはほど遠いのです。"],
      ["大きさ", "大きい星ほど、前年の売上が大きい会社です。半径は対数に従います。売上が10倍になるごとに、同じだけ大きくなります。"],
    ],
    table: "同じ空を表で", caption: (y) => `${y}年度、業種別`, heads: ["業種", "会社数", "上半期（中央）", "通期（中央）", "上半期の勢いが示した所から見た、10社に8社の範囲"], short: ["会社数：", "上半期：", "通期：", "10社に8社："], to: "〜",
    source: `終わった年度は、二つ目の研究の${f.cases}件です。売上だけで、どれも両年が同じ会計基準で比べられます。${f.missing}`, missing: "いちばん少ないのは2021年度です。その春に売上の数え方を変えた会社が多く、二通りに数えた年には星がありません。",
    links: { contest: "いちばん近いのは誰か（進行中の年度の予測）", cases: "事例の選び方（英語）", shape: "1年のかたち" },
  }),
};
