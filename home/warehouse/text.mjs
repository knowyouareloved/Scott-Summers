// The words of "Look up a company" that do not change while it is used. No native reader has checked the Japanese.
const N = (v) => v.toLocaleString("en-US");

/** Questions to start from. name: the company in the reader's language; a few have no English name. A test runs every one and looks at what it promises. */
export const QUESTIONS = (lang) => {
  const name = (t = "") => (lang === "ja" ? `${t}name` : `coalesce(${t}name_en, ${t}name)`), industry = lang === "ja" ? "industry_ja" : "industry", ja = lang === "ja";
  return [
    ["margin", ja ? "営業利益率が3年続けて20%を超えた会社" : "Companies that kept more than 20% of sales as operating income, three years running",
      `SELECT ${name()} AS company,\n  min(operating_margin) AS lowest, max(operating_margin) AS highest\nFROM years\nWHERE year BETWEEN 2023 AND 2025\nGROUP BY edinet, company\nHAVING count(operating_margin) = 3 AND lowest > 0.2\nORDER BY lowest DESC`],
    ["growth", ja ? "2025年度に売上が最も伸びた会社" : "Which companies' sales grew most in fiscal 2025",
      `SELECT ${name("now.")} AS company,\n  before.sales AS sales_2024, now.sales AS sales_2025,\n  now.sales / before.sales - 1 AS growth\nFROM years now\nJOIN years before ON before.edinet = now.edinet AND before.year = now.year - 1\n  AND substr(before.year_end, 6, 2) = substr(now.year_end, 6, 2)\nWHERE now.year = 2025 AND now.months = 12 AND before.months = 12\n  AND now.standard = before.standard\n  AND before.sales > 0 AND now.sales IS NOT NULL\nORDER BY growth DESC`],
    ["again", ja ? "営業利益が、後の報告書で5%を超えて変わった年度" : "Years whose operating income a later report changed by more than 5%",
      `SELECT ${name()} AS company, year,\n  operating_income_first, operating_income\nFROM years\nWHERE abs(operating_income / operating_income_first - 1) > 0.05\nORDER BY year DESC, company`],
    ["half", ja ? "上半期の売上が1年に占めた割合" : "How much of the year's sales came in the first half",
      `SELECT ${name("y.")} AS company,\n  h.sales AS first_half, y.sales AS whole_year, h.sales / y.sales AS share\nFROM periods y\nJOIN periods h ON h.edinet = y.edinet AND h.year_end = y.year_end\nWHERE y.period = 'FY' AND h.period = 'H1' AND y.year = 2025\n  AND y.sales > 0 AND h.sales IS NOT NULL\nORDER BY share`],
    ["emitters", ja ? "2020年度の排出量が多い会社と、2015年度の排出量" : "The largest emitters of fiscal 2020, and what they emitted in 2015",
      `SELECT ${name("now.")} AS company,\n  before.tonnes AS tonnes_2015, now.tonnes AS tonnes_2020\nFROM emissions now\nJOIN emissions before ON before.edinet = now.edinet\nWHERE now.year = 2020 AND before.year = 2015\nORDER BY tonnes_2020 DESC`],
    ["industry", ja ? "業種ごとの会社数と、数字のある会社数" : "Companies in each industry, and how many have figures here",
      `SELECT ${industry}, count(*) AS companies,\n  sum(CASE WHEN state = 'held' THEN 1 ELSE 0 END) AS with_figures\nFROM companies\nGROUP BY ${industry}\nORDER BY companies DESC`],
    ["month", ja ? "有価証券報告書が出る月" : "The months in which annual reports arrive",
      `SELECT substr(filed, 6, 2) AS month, count(*) AS annual_reports\nFROM reports\nWHERE kind = 'annual'\nGROUP BY month\nORDER BY month`],
  ];
};

/** The number of companies with figures, as a link to the list of them. */
const ALL = (n, of, names) => `<a href="#${encodeURIComponent(`sql=SELECT code, ${names}, industry${names === "name" ? "_ja" : ""}\nFROM companies\nWHERE state = 'held'\nORDER BY code`)}">${n}${of && ` ${of}`}</a>`;

const MINISTRY = (name) => `<a href="https://policies.env.go.jp/earth/ghg-santeikohyo/result.html">${name}</a>`;

export const TEXT = {
  en: (f) => ({
    title: "Look up a company, or query the tables", about: `Which reports ${N(f.companies)} companies in Japan have filed, which of them are held here, and the figures of ${f.held}, each with its report. The tables can be queried in SQL, in your browser.`,
    h1: ["Look up a company.", "Or ask all of them."],
    lead: `All ${N(f.companies)} companies that filed reports on EDINET, Japan's official filing site, as listed companies between ${f.from} and ${f.to}. ${ALL(f.held, "of them", "name_en, name")} have figures here. The others have a list or a count of their reports.`,
    search: "Name, stock number or EDINET code", ask: "Or write your own, in SQL", run: "Run the query", start: "Pick a question", noscript: "The search and the questions need JavaScript. What follows does not.",
    how: "The answer appears below, each row with the reports it comes from. Your browser does the work, and no question is sent anywhere.",
    shown: "For example, Toyota Motor", shownHeads: ["Year to", "Sales", "Operating income"], shownFrom: `The newest year is from annual report ${f.doc}.`, shownMore: "All years and reports of Toyota",
    here: "How much is here", hereCaption: "Reports that EDINET lists, by kind", heads: ["", "Companies", "Annual", "Half-year", "Quarterly", "Corrections", "Read here"],
    states: { held: "Reports and figures", unchecked: "Reports read, figures being checked", "not held": "List of reports only", sealed: "Number of reports only" },
    sealed: `We leave the reports of ${N(f.sealed)} companies unread on purpose. Our forecasts will be tested on them once the rules of that test are public, so until then only the number of their reports is shown. A fixed rule on the company code picked them.${f.sealed === f.listed ? ` That the other group also has ${N(f.listed)} is chance.` : ""}`,
    notYet: `The reports of the ${N(f.listed)} companies with a list only have not been fetched yet. EDINET shows a report for ten years, so the lists begin on ${f.from}.`,
    unchecked: "Where figures are being checked, the reports have been read, but our program has not yet passed every check on companies like these, so it does not show their figures.",
    tables: "The tables", tableHow: "For writing your own query. Money is in yen, a share is a fraction (0.2 is 20%), a day is a text such as '2025-03-31'. What we did not find in a report is empty, never 0. Every figure is the one in the newest report.",
    say: {
      companies: ["one row per company", "state is 'held' (figures here), 'unchecked' (reports read, figures not shown yet), 'not held' (list only) or 'sealed' (left unread). annual, half_year, quarter and amendment count the reports EDINET lists; held counts the ones read here."],
      reports: ["one row per report, without the companies left unread", "kind is 'annual', 'half-year', 'quarter' or 'amendment'. filed is the day it was listed, year_end the end of the fiscal year it belongs to, doc its number at EDINET."],
      years: ["one row per company and fiscal year", "year 2025 ends between April 2025 and March 2026. months is 12 unless the closing day was moved; then two years can end in one fiscal year. Compare years of 12 months under one standard; a merger still looks like growth. sales_first and operating_income_first are what the first report on file said."],
      periods: ["one row per company, fiscal year and period", "Each counted from the start of the year: Q1 is three months, H1 six, Q3 nine, FY the year. Do not add them up."],
      emissions: ["one row per company and fiscal year, where the company had to report", "tonnes of CO₂ equivalent before credits, as reported to the environment ministry by the company alone, without its subsidiaries; year 2020 is April 2020 to March 2021. A company that splits up seems to cut its emissions. file and row say where the figure stands in the ministry's files."],
    },
    size: (rows, mb) => `${N(rows)} rows, ${mb} MB to load`,
    sql: "The part of SQL it knows", sqlText: [
      "One SELECT with DISTINCT, JOIN and LEFT JOIN on equal columns, WHERE, GROUP BY, HAVING, ORDER BY, LIMIT, CASE, IN, BETWEEN, LIKE and IS NULL.",
      `The functions are ${f.functions}. There are no subqueries and no window functions (OVER).`,
      "5/2 is 2.5, and a division by 0 is empty. Empty values are sorted last. LIKE does not tell capitals from small letters. The order of rows that tie is not fixed.",
    ],
    checks: "We checked it against SQLite and DuckDB with random queries on small invented tables.", code: "How it is made and checked",
    ministry: `Emissions: ${MINISTRY("Ministry of the Environment, Japan")}, under the Public Data License 1.0, processed by this project. ${N(f.emitters)} companies, fiscal ${f.gasYears[0]} to ${f.gasYears[1]}.`,
  }),
  ja: (f) => ({
    title: "会社を調べる、まとめて調べる", about: `日本の${N(f.companies)}社がどの報告書を出したか。${f.held}社は数字と、そのもとの報告書も見られます。表はSQLで検索でき、計算はブラウザの中で行います。`,
    h1: ["会社を調べる。", "まとめて調べる。"],
    lead: `${f.from}から${f.to}までに、上場会社としてEDINET（金融庁の開示サイト）に報告書を出した${N(f.companies)}社です。このうち${ALL(`${f.held}社`, "", "name")}は数字もあります。ほかの会社は、報告書の一覧か件数だけです。`,
    search: "会社名、証券コード、EDINETコード", ask: "自分でSQLを書く", run: "実行する", start: "例から選ぶ", noscript: "検索と集計にはJavaScriptが必要です。下の内容は、なくても読めます。",
    how: "結果は下に出ます。各行から、もとの報告書がわかります。計算はブラウザの中で行い、入力した内容はどこにも送りません。",
    shown: "例：トヨタ自動車", shownHeads: ["決算期", "売上高", "営業利益"], shownFrom: `最新の年度は有価証券報告書${f.doc}の値です。`, shownMore: "トヨタの全年度と報告書を見る",
    here: "収録している範囲", hereCaption: "EDINETの一覧にある報告書、種類別", heads: ["", "会社数", "有価証券報告書", "半期", "四半期", "訂正", "読み込み済み"],
    states: { held: "報告書と数字", unchecked: "報告書は読み込み済み、数字は確認中", "not held": "報告書の一覧のみ", sealed: "報告書の件数のみ" },
    sealed: `${N(f.sealed)}社の報告書は、わざと読まずに残してあります。予測を試すためのもので、試す方法を公開してから読みます。それまでは件数だけを示します。どの会社にするかは、会社のコードに当てはめた規則で決めました。${f.sealed === f.listed ? `一覧のみの会社も同じ${N(f.listed)}社ですが、これは偶然です。` : ""}`,
    notYet: `一覧のみの${N(f.listed)}社の報告書は、まだ取り寄せていません。EDINETで見られるのは10年分なので、一覧は${f.from}から始まります。`,
    unchecked: "「数字は確認中」の会社は、報告書を読み込みましたが、読み取りの確認がすべて終わっていないため、数字をまだ示していません。",
    tables: "表", tableHow: "自分でSQLを書くときの説明です。金額は円、割合は小数（0.2は20%）、日付は '2025-03-31' のような文字列です。報告書から読み取れなかった値は、0ではなく空欄です。数字はどれも、最も新しい報告書の値です。",
    say: {
      companies: ["1社につき1行", "stateは 'held'（数字あり）、'unchecked'（読み込み済み、数字は確認中）、'not held'（一覧のみ）、'sealed'（件数のみ）。annual、half_year、quarter、amendmentはEDINETの一覧にある件数、heldは読み込み済みの件数です。"],
      reports: ["報告書1件につき1行。件数のみの会社は含まない", "kindは 'annual'（有価証券報告書）、'half-year'（半期）、'quarter'（四半期）、'amendment'（訂正）。filedは一覧に載った日、year_endは属する年度の末日、docはEDINETの書類管理番号です。"],
      years: ["会社と年度ごとに1行", "year 2025は、2025年4月から2026年3月までに終わる年度です。決算期の変更がなければmonthsは12です。変更があると、一つの年度に2行あることがあります。比べるのは12か月どうし、同じ会計基準どうしにしてください。それでも合併は伸びに見えます。sales_firstとoperating_income_firstは、読み込んだ中で最初の報告書の値です。"],
      periods: ["会社、年度、期間ごとに1行", "どれも期首からの累計です。Q1は3か月、H1は6か月、Q3は9か月、FYは1年。足し合わせないでください。"],
      emissions: ["報告義務のある会社と年度ごとに1行", "tonnesは、会社が子会社を含めずに環境省へ報告した排出量（CO₂換算トン、クレジットなどの調整前）です。year 2020は2020年4月から2021年3月まで。会社が分かれると、排出量が減ったように見えます。fileとrowは、環境省のファイル名と行番号です。"],
    },
    size: (rows, mb) => `${N(rows)}行、読み込み${mb} MB`,
    sql: "使えるSQL", sqlText: [
      "SELECTは一つ。DISTINCT、等しい列でのJOINとLEFT JOIN、WHERE、GROUP BY、HAVING、ORDER BY、LIMIT、CASE、IN、BETWEEN、LIKE、IS NULLが使えます。",
      `関数は${f.functions}です。副問い合わせとウィンドウ関数（OVER）は使えません。`,
      "5/2は2.5、0で割ると空欄です。空欄は並べ替えると最後に来ます。LIKEは大文字と小文字、全角と半角を区別しません。同じ値の行の順は決まっていません。",
    ],
    checks: "小さな架空の表に無作為に作ったSQLを実行し、SQLiteおよびDuckDBの結果と比べて確かめました。", code: "作り方と確かめ方（英語）",
    ministry: `排出量の出典：${MINISTRY("環境省 温室効果ガス排出量 算定・報告・公表制度")}（公共データ利用規約 第1.0版）。本プロジェクトで加工しました。${f.gasYears[0]}年度から${f.gasYears[1]}年度までの${N(f.emitters)}社です。`,
  }),
};
