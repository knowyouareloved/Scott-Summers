// The words of "Who is closer?" that do not change while it is used. No native reader has checked the Japanese.
// f.read: how many companies' own forecasts have been read; while it is 0 the page says so and claims nothing about them.
export const TEXT = {
  en: (f) => ({
    title: "Who is closer? Forecasts of a year that is not over", about: `Where will ${f.n} Japanese companies end their year? Addition, a usual share and a model have said it on the record. Pull the end of the year and see who would be closest.`,
    h1: "The forecasts are in.",
    lead: f.read ? `Where will a company's year end? Here is what ${f.read} of ${f.n} Japanese companies have said themselves, beside two pieces of arithmetic and a model, locked on ${f.locked}.` : `Where will each of ${f.n} Japanese companies end its year? Two pieces of arithmetic and a model have said it, locked on ${f.locked}. The company's own forecast belongs beside them. We have not read it yet.`,
    company: "Company", figure: "Figure", figures: ["Sales", "Operating profit"],
    compare: "Compare", ways: ["the middles", "the whole ranges"], nineteen: "The dots are the model's own doubt: the year is as likely to end between any two neighbours as between any other two.",
    noscript: "The ruler needs JavaScript. The figures on the left and the list below do not.",
    days: "What was known, and when", dayWords: { start: "The year begins.", said: "The company publishes its forecast.", half: "The first half ends.", made: "The half-year report is filed. Everything the rules and the model use was public by this day.", locked: "The forecasts are locked. Nobody can change them unnoticed.", end: "The year ends.", due: "The annual report is due. Then the end is no longer yours to choose." },
    fair: f.read ? "The company can see its own orders. The rules and the model see only reports." : "The rules and the model see only reports. A company can also see its own orders.",
    all: "Where they disagree most", allWhy: (few) => `One line for each company's sales, those with the widest gap first. Each line reaches 12% to either side of the point halfway between its outer marks. For ${few} of the ${f.n} the marks lie within 2% of each other: there, hardly any end of the year could tell the forecasts apart.`,
    showAll: `Show all ${f.n}`,
    not: "What this page cannot say", nots: [
      ["Who forecasts better", `One company's year is one throw. ${f.n} companies are not ${f.n} throws either, because they share one economy. The rule that will judge the locked forecasts was written down first, and one year cannot settle it.`],
      f.read ? ["What a company meant", "A company's number may be a forecast, a target or a cautious promise. It need not aim at the middle of what is likely, and companies are expected to change it when things change."] : ["What the companies expect", "Until their own forecasts are read, nothing here says anything about them, not even that they differ."],
    ],
    fold: "For readers who know statistics", folded: [
      "“The middles” compares absolute errors: the company's number, the sums and the median of the model. “The whole ranges” uses the CRPS, twice the mean pinball loss over the 19 locked quantiles. For a single number the CRPS is its absolute error, so a point and a distribution stand on one scale.",
      "Here the CRPS is in yen. The registered test of the locked forecasts scores sales on the logarithm and operating profit as a part of last year's sales, so its order can differ from the ruler's in close cases.",
      "The model is the one named before the lock: the hierarchical regression for sales, the mixture of six for operating profit.",
    ],
    links: { inside: "Inside the forecaster", rule: "The rule, written before the lock", record: "All thirteen forecasts, in Tokyo Comps", sky: "The sky at half-year" },
  }),
  ja: (f) => ({
    title: "いちばん近いのは誰か：まだ終わらない1年の予測", about: `日本の会社${f.n}社の年度は、どこで終わるか。足し算、いつもの割合、モデルの予測はもう記録に残っています。1年の終わりを動かして、誰がいちばん近くなるかを見てください。`,
    h1: "予測は、もう出ている。",
    lead: f.read ? `会社の1年はどこで終わるか。日本の上場企業${f.n}社のうち${f.read}社の会社予想を、${f.locked}に固定した二つの計算とモデルのとなりに並べました。` : `日本の上場企業${f.n}社の1年はどこで終わるか。二つの計算とモデルの予測を、${f.locked}に固定しました。会社自身の予想も並べるべきですが、まだ読み取っていません。`,
    company: "会社", figure: "項目", figures: ["売上高", "営業利益"],
    compare: "比べ方", ways: ["真ん中どうし", "幅全体"], nineteen: "点はモデル自身の迷いです。となり合う二つの点の間で終わる見込みは、どこも同じです。",
    noscript: "物差しにはJavaScriptが必要です。左の数字と下の一覧は、なくても読めます。",
    days: "いつ、何がわかっていたか", dayWords: { start: "年度が始まる。", said: "会社が業績予想を公表。", half: "上半期が終わる。", made: "半期の報告書を提出。計算とモデルが使うのは、この日までに公表されたものだけです。", locked: "予測を固定。気づかれずに変えることはできません。", end: "年度が終わる。", due: "有価証券報告書の期限。そのあとは、終わりを選ぶことはできません。" },
    fair: f.read ? "会社は自社の受注なども見られます。計算とモデルが見るのは報告書だけです。" : "計算とモデルが見るのは報告書だけです。会社は自社の受注なども見られます。",
    all: "予測が最も分かれている会社", allWhy: (few) => `1社の売上高を1行で示し、開きの大きい順に並べました。各行は、両端の印のちょうど中間から左右に12％までを表します。${f.n}社のうち${few}社では、印の開きが2％以内です。そこでは、1年がどう終わっても、予測の差はほとんど見分けられません。`,
    showAll: `${f.n}社すべてを表示`,
    not: "このページではわからないこと", nots: [
      ["誰の予測が優れているか", `1社の1年は、一度きりの勝負です。${f.n}社あっても${f.n}回分にはなりません。同じ景気の中にいるからです。固定した予測を採点する規則は先に書いてあり、1年では決まりません。`],
      f.read ? ["会社がどういうつもりで出したか", "会社予想は、見通しのことも、目標のことも、控えめな約束のこともあります。いちばんありそうな値を狙うとは限らず、状況が変われば修正することが前提です。"] : ["会社がどう見ているか", "会社自身の予想を読み取るまでは、このページは会社の見方について何も述べません。違っているとも言えません。"],
    ],
    fold: "統計に詳しい方へ", folded: [
      "「真ん中どうし」は絶対誤差の比較で、会社予想、二つの計算、モデルの中央値を使います。「幅全体」はCRPS（固定した19個の分位点でのピンボール損失の平均の2倍）です。一つの数字のCRPSは絶対誤差に等しいので、点と分布を同じ尺度で比べられます。",
      "ここでのCRPSは円で計算しています。固定した予測の登録済みの試験では、売上高は対数で、営業利益は前年の売上高に対する割合で採点するため、僅差のときは順番が違うことがあります。",
      "モデルは固定の前に指名したものです。売上高は階層回帰、営業利益は六つの予測の混合です。",
    ],
    links: { inside: "予測の中身", rule: "固定の前に書いた規則（英語）", record: "13通りの予測すべて（Tokyo Comps）", sky: "半年の空" },
  }),
};
