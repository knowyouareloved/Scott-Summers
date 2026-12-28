// The words of "Look up a company" that do not change while it is used. No native reader has checked the Japanese.
const N = (v) => v.toLocaleString("en-US");

/** Questions to start from. name: the company in the reader's language; a few have no English name. A test runs every one and looks at what it promises. */
export const QUESTIONS = (lang) => {
  const name = (t = "") => (lang === "ja" ? `${t}name` : `coalesce(${t}name_en, ${t}name)`), industry = lang === "ja" ? "industry_ja" : "industry", ja = lang === "ja";
  return [
    ["margin", ja ? "営業利益率が3年続けて20%を超えた会社" : "Operating margin above 20% three years running",
      `SELECT ${name()} AS company, min(operating_margin) AS lowest, max(operating_margin) AS highest\nFROM years\nWHERE year BETWEEN 2023 AND 2025\nGROUP BY company\nHAVING count(operating_margin) = 3 AND lowest > 0.2\nORDER BY lowest DESC`],
    ["growth", ja ? "前の年度からの売上の伸び" : "Growth of sales on the year before",
      `SELECT ${name("now.")} AS company, before.sales AS sales_2024, now.sales AS sales_2025, now.sales / before.sales - 1 AS growth\nFROM years now\nJOIN years before ON before.edinet = now.edinet AND before.year = now.year - 1\n  AND substr(before.year_end, 6, 2) = substr(now.year_end, 6, 2)\nWHERE now.year = 2025 AND now.months = 12 AND before.months = 12\n  AND now.standard = before.standard\nORDER BY growth DESC`],
    ["again", ja ? "営業利益が、後の報告書で5%を超えて変わった年度" : "Operating income that a later report states more than 5% differently",
      `SELECT ${name()} AS company, year, operating_income_first, operating_income\nFROM years\nWHERE abs(operating_income / operating_income_first - 1) > 0.05\nORDER BY year DESC, company`],
    ["half", ja ? "上半期の売上が1年に占めた割合" : "How much of a year's sales the first half brought",
      `SELECT ${name("y.")} AS company, h.sales AS first_half, y.sales AS whole_year, h.sales / y.sales AS share\nFROM periods y\nJOIN periods h ON h.edinet = y.edinet AND h.year_end = y.year_end\nWHERE y.period = 'FY' AND h.period = 'H1' AND y.year = 2025\nORDER BY share`],
    ["industry", ja ? "業種ごとの会社数と、数字のある会社数" : "Companies by industry, and how many have figures here",
      `SELECT ${industry}, count(*) AS companies, sum(CASE WHEN state = 'held' THEN 1 ELSE 0 END) AS with_figures\nFROM companies\nGROUP BY ${industry}\nORDER BY companies DESC`],
    ["month", ja ? "有価証券報告書が出る月" : "The months in which annual reports arrive",
      `SELECT substr(filed, 6, 2) AS month, count(*) AS annual_reports\nFROM reports\nWHERE kind = 'annual'\nGROUP BY month\nORDER BY month`],
  ];
};

export const TEXT = {
  en: (f) => ({
    title: "Look up a company, or ask the tables", about: `Which reports ${N(f.companies)} companies in Japan have filed, which of them are held here, and the figures of ${f.held}, each with its report. Ask the tables in SQL, in your browser.`,
    h1: ["Look up a company.", "Or ask all of them."],
    lead: `${N(f.companies)} companies filed reports as listed companies between ${f.from} and ${f.to}. For ${f.held} of them the figures are here as well.`,
    search: "Name, stock number or EDINET code", ask: "Your question, in SQL", run: "Ask", start: "Questions to start from", noscript: "The search and the questions need JavaScript. What follows does not.",
    how: "It is worked out in your browser. Each row of the answer names the reports its figures stand in.",
    here: "What is here", hereCaption: "Reports on EDINET's lists, by kind", heads: ["", "Companies", "Annual", "Half-year", "Quarterly", "Corrections", "Held here"],
    states: { held: "Reports and figures", "not held": "List of reports only", sealed: "Number of reports only" },
    sealed: `The reports of ${N(f.sealed)} companies are kept unread for a test of our forecasts whose rules will be public first. That is why only their number is shown. A rule applied to the code of each company chose them.`,
    notYet: `“Not held” means that nobody here has fetched the report. EDINET shows reports for ten years, so the lists begin on ${f.from}.`,
    tables: "The tables", tableHow: "Money is in yen as filed, a share is a fraction (0.2 is 20%), a day is a text such as '2025-03-31'. What a report does not state is empty, never 0. Every figure is the one in the newest report.",
    say: {
      companies: ["one row per company", "state is 'held', 'not held' or 'sealed'. annual, half_year, quarter and amendment count the reports on EDINET's lists, held the ones here."],
      reports: ["one row per report, without the sealed companies", "kind is 'annual', 'half-year', 'quarter' or 'amendment'. filed is the day it was listed, year_end the end of the fiscal year it belongs to."],
      years: ["one row per company and fiscal year", "year 2025 ends between April 2025 and March 2026. months is 12 unless the closing day was moved; then two years can end in one fiscal year. Compare years of 12 months under one standard; a merger still looks like growth. sales_first and operating_income_first are what the first report on file said."],
      periods: ["one row per company, fiscal year and period", "Each counted from the start of the year: Q1 is three months, H1 six, Q3 nine, FY the year. Do not add them up."],
    },
    size: (rows, mb) => `${N(rows)} rows, ${mb} MB to load`,
    sql: "The part of SQL it knows", sqlText: [
      "One SELECT with DISTINCT, JOIN and LEFT JOIN on equal columns, WHERE, GROUP BY, HAVING, ORDER BY, LIMIT, CASE, IN, BETWEEN, LIKE and IS NULL.",
      `The functions are ${f.functions}. No question inside a question and no OVER.`,
      "5/2 is 2.5, and a division by 0 is empty. Empty values are sorted last. LIKE does not tell capitals from small letters. Rows that tie come in no promised order.",
    ],
    checks: "The program was compared with SQLite and DuckDB on random questions over small invented tables. The comparison is in the code.", code: "How it is made and checked",
  }),
  ja: (f) => ({
    title: "会社を調べる、表に質問する", about: `日本の${N(f.companies)}社がどの報告書を出し、どれを保有しているか。${f.held}社は数字と、そのもとの報告書も。表にはSQLで質問でき、計算はブラウザの中で行います。`,
    h1: ["会社を調べる。", "全社に質問する。"],
    lead: `${f.from}から${f.to}までに上場会社として報告書を出した${N(f.companies)}社です。このうち${f.held}社は数字もあります。`,
    search: "会社名、証券コード、EDINETコード", ask: "質問（SQL）", run: "質問する", start: "質問の例", noscript: "検索と質問にはJavaScriptが必要です。下の内容は、なくても読めます。",
    how: "計算はブラウザの中で行います。答えの各行から、数字の載っている報告書がわかります。",
    here: "ここにあるもの", hereCaption: "EDINETの一覧にある報告書、種類別", heads: ["", "会社数", "有価証券報告書", "半期", "四半期", "訂正", "保有"],
    states: { held: "報告書と数字", "not held": "報告書の一覧のみ", sealed: "報告書の件数のみ" },
    sealed: `${N(f.sealed)}社の報告書は、先に規則を公開して行う予測の試験のために、読まずに残してあります。件数だけを示すのはそのためです。どの会社にするかは、会社のコードに当てはめた規則で決めました。`,
    notYet: `「保有していない」は、まだ取り寄せていないという意味です。EDINETで見られるのは10年分なので、一覧は${f.from}から始まります。`,
    tables: "表", tableHow: "金額は提出されたとおりの円、割合は小数（0.2は20%）、日付は '2025-03-31' のような文字列です。報告書にない値は0ではなく空欄です。数字はどれも、最も新しい報告書の値です。",
    say: {
      companies: ["1社につき1行", "stateは 'held'（数字あり）、'not held'（一覧のみ）、'sealed'（件数のみ）。annual、half_year、quarter、amendmentはEDINETの一覧にある件数、heldは保有している件数です。"],
      reports: ["報告書1件につき1行。件数のみの会社は含まない", "kindは 'annual'（有価証券報告書）、'half-year'（半期）、'quarter'（四半期）、'amendment'（訂正）。filedは一覧に載った日、year_endは属する年度の末日です。"],
      years: ["会社と年度ごとに1行", "year 2025は、2025年4月から2026年3月までに終わる年度です。決算期の変更がなければmonthsは12です。変更があると、一つの年度に2行あることがあります。比べるのは12か月どうし、同じ会計基準どうしにしてください。それでも合併は伸びに見えます。sales_firstとoperating_income_firstは、保有する最初の報告書の値です。"],
      periods: ["会社、年度、期間ごとに1行", "どれも期首からの累計です。Q1は3か月、H1は6か月、Q3は9か月、FYは1年。足し合わせないでください。"],
    },
    size: (rows, mb) => `${N(rows)}行、読み込み${mb} MB`,
    sql: "使えるSQL", sqlText: [
      "SELECTは一つ。DISTINCT、等しい列でのJOINとLEFT JOIN、WHERE、GROUP BY、HAVING、ORDER BY、LIMIT、CASE、IN、BETWEEN、LIKE、IS NULLが使えます。",
      `関数は${f.functions}です。質問の中の質問とOVERは使えません。`,
      "5/2は2.5、0で割ると空欄です。空欄は並べ替えると最後に来ます。LIKEは大文字と小文字、全角と半角を区別しません。同じ値の行の順は決まっていません。",
    ],
    checks: "このプログラムは、小さな架空の表への無作為な質問で、SQLiteおよびDuckDBと比べました。比べ方はコードにあります。", code: "作り方と確かめ方（英語）",
  }),
};
