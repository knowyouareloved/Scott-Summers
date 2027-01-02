// What "Look up a company" says while it is used, in English and Japanese. No native reader has checked the Japanese.
import { day, yearName, yen } from "../words.js";

const count = (n) => n.toLocaleString("en-US");
const money = (v, lang) => (v < 0 ? "−" : "") + yen(Math.abs(v), lang);
const pct = (v) => `${v < 0 ? "−" : ""}${Math.abs(100 * v).toFixed(1)}%`;
/** A figure of the company's table, short; and the same figure as filed. */
const figure = (column, v, lang) => (column === "employees" ? count(v) : column === "equity_ratio" ? pct(v) : money(v, lang));
const exact = (column, v, lang) => (["equity_ratio", "roe", "operating_margin"].includes(column) ? pct(v) : ["employees", "eps", "bps"].includes(column) ? count(v) : lang === "ja" ? `${count(v)}円` : `¥${count(v)}`);
/** A value of an answer. Whole numbers that can be years have no comma; long fractions are cut to what can be read. */
const value = (v) => (v === true ? "true" : v === false ? "false" : typeof v !== "number" ? v : Number.isInteger(v) ? (v >= 1900 && v < 2100 ? String(v) : count(v)) : v.toLocaleString("en-US", Math.abs(v) >= 100 ? { maximumFractionDigits: 1 } : { maximumSignificantDigits: 4 }));

export const WORDS = {
  en: {
    count, figure: (c, v) => figure(c, v, "en"), exact: (c, v) => exact(c, v, "en"), value, day: (d) => day(d, "en"), year: (d) => yearName(d, "en"),
    found: (n, shown) => (n === 0 ? "No company matches. Try part of the name, or the number." : n > shown ? `${shown} of ${count(n)} shown` : `${n} found`),
    state: { held: "with figures", unchecked: "figures being checked", "not held": "list of reports only", sealed: "number of reports only" },
    company: (c) => `${count(c.annual + c.half_year + c.quarter + c.amendment)} reports filed on EDINET, the first on ${day(c.first_filed, "en")}, the last on ${day(c.last_filed, "en")}. ${c.state === "held" ? `${count(c.held)} have been read here.` : c.state === "unchecked" ? `${count(c.held)} have been read here. Their figures are not shown yet, because our reading of them is still being checked.` : c.state === "sealed" ? "" : "None has been read here yet, so there are no figures."}`,
    others: (s) => `Also listed as ${s}.`,
    sealed: "We leave this company's reports unread on purpose, for a test of our forecasts. Until the rules of that test are public, only their number is shown.",
    heads: { end: "Year to", annual: "Annual", "half-year": "Half-year", quarter: "Quarterly", amendment: "Corrections", sales: "Sales", operating_income: "Operating income", net_income: "Net income", total_assets: "Total assets", equity_ratio: "Equity ratio", employees: "Employees", emissions: "CO₂, tonnes" },
    caption: (figures) => (figures ? "Figures as the newest report states them, then the day each report was filed" : "The day each report was filed"), captionCounts: "Number of reports filed on EDINET", key: "Press an underlined figure or day to see which report it is. Yellow days are reports read here.",
    none: "none", nothing: "none", missing: "not found", notYet: "not yet", noYear: "Year not given",
    kinds: { annual: "Annual report", "half-year": "Half-year report", quarter: "Quarterly report", amendment: "Correction" },
    report: (r) => `${WORDS.en.kinds[r.kind]} ${r.doc}, filed on ${day(r.filed, "en")}, ${r.held ? "read here" : "not read here yet"}.`, only: (d) => `Report ${d}.`,
    stated: (head, v, element) => `${head}: ${v}, under the label ${element}.`, before: (v, doc) => `The first report to state it, ${doc}, said ${v}.`,
    edinet: "Open EDINET and search for the document number", reports: (n) => (n === 1 ? "1 report" : `${count(n)} reports`), reportsHead: "Reports", moreReports: (n) => `and ${count(n)} more. The CSV lists up to 200 a row.`,
    rows: (n, shown) => (n === 0 ? "No row fits." : n > shown ? `${count(n)} rows, the first ${count(shown)} shown.` : n === 1 ? "1 row." : `${count(n)} rows.`),
    answer: "Answer", from: (tables, figures) => `From ${tables.length > 1 ? "the tables" : "the table"} ${tables.join(" and ")}${figures ? ". Money in yen, shares as fractions" : ""}`, census: "Names and numbers of reports come from EDINET's daily lists.",
    tonnes: count, later: "not loaded", fiscal: (y) => `fiscal ${y}`, emitted: (g) => `${count(g.tonnes)} tonnes of CO₂ equivalent, April ${g.year} to March ${g.year + 1}. Row ${count(g.row)} of the ministry's file ${g.file}.`,
    ministry: "Emissions are what the company itself reported to the environment ministry, without its subsidiaries, from April to March. Sales are those of the group, so the two do not belong in one ratio.", empty: "empty", more: "Show more rows", csv: "Download as CSV", working: "Working…", loading: "Loading the tables…", stop: "Stop",
    file: "answer.csv", notFound: (id) => `No company has the code ${id}.`,
    line: (n, s) => (n > 1 ? `Line ${n}: ${s}` : s),
    types: { number: "a number", text: "a text", boolean: "true or false" },
    errors: {
      empty: () => "Write a query first, or pick a question above.", only_select: (a) => `A query begins with SELECT, not “${a.found}”. The tables can be read and not changed.`, one_select: () => "One SELECT per query: subqueries are not supported here.", one_question: () => "One query at a time.",
      long: (a) => `The query is longer than ${count(a.n)} characters.`, deep: () => "The query has too many brackets or operators.", open_quote: () => "A quotation mark is opened and never closed.", character: (a) => `“${a.found}” means nothing here.`, big: (a) => `${a.found} is too long a number to be counted exactly here.`,
      expected: (a) => `${a.wanted} was expected ${a.found ? `before “${a.found}”` : "at the end"}.`, expected_name: (a) => (a.found ? `A name or a value was expected, not “${a.found}”.` : "Something is missing at the end."), left_over: (a) => `“${a.found}” does not fit here.`, whole: (a) => `LIMIT and OFFSET take a whole number, not “${a.found}”.`,
      comma_join: () => "Join two tables with JOIN … ON.", join_equal: (a) => `ON must say which column of ${a.one} equals which column of ${a.two}.`, no_window: () => "OVER is not supported here. Joining a table with itself often does the same.",
      no_table: (a) => `There is no table “${a.name}”. ${a.near ? `Did you mean ${a.near}?` : `There is ${a.have.join(", ")}.`}`, same_table: (a) => `Two tables are called ${a.name}. Give each a name of its own: ${a.name} a JOIN ${a.name} b.`, no_column: (a) => `There is no column “${a.name}”.${a.near ? ` Did you mean ${a.near}?` : " The columns are listed further down, under “The tables”. A text stands in single quotation marks."}`, ambiguous: (a) => `${a.name} is in both tables. Write ${a.one} or ${a.two}.`, no_function: (a) => `There is no function “${a.name}”. ${a.near ? `Did you mean ${a.near}?` : `There is ${a.have.join(", ")}.`}`,
      type: (a) => `${a.op.toUpperCase()} takes ${WORDS.en.types[a.wanted]}, and this is ${WORDS.en.types[a.found]}.`, mixed: (a) => `${a.op.toUpperCase()} compares ${WORDS.en.types[a.one]} with ${WORDS.en.types[a.two]}.`, arguments: (a) => `${a.name} was given the wrong number of values.`,
      aggregate_here: (a) => `${a.name === "GROUP BY" ? "GROUP BY" : `${a.name}()`} cannot count over rows here. A condition on a group goes into HAVING.`, aggregate_twice: (a) => `${a.name}() cannot stand inside another count or sum.`, not_grouped: (a) => `${a.name} can differ within a group. Add it to GROUP BY, or take min(${a.name}).`,
      no_place: (a) => `The answer has no column number ${a.n}.`, distinct_order: () => "With DISTINCT, sort by something that is in the answer.",
      too_many: (a) => `The join makes more than ${count(a.n)} rows. Add a column to ON, such as year_end.`, slow: () => "Stopped after 10 seconds. Ask for less at once.", stopped: () => "Stopped.", lost: () => "The tables did not load. Try again.",
    },
  },
  ja: {
    count, figure: (c, v) => figure(c, v, "ja"), exact: (c, v) => exact(c, v, "ja"), value, day: (d) => day(d, "ja"), year: (d) => yearName(d, "ja"),
    found: (n, shown) => (n === 0 ? "該当する会社がありません。名前の一部か番号で探してください。" : n > shown ? `${count(n)}社のうち${shown}社を表示` : `${n}社`),
    state: { held: "数字あり", unchecked: "数字は確認中", "not held": "報告書の一覧のみ", sealed: "報告書の件数のみ" },
    company: (c) => `EDINETに出した報告書は${count(c.annual + c.half_year + c.quarter + c.amendment)}件。最初は${day(c.first_filed, "ja")}、最後は${day(c.last_filed, "ja")}。${c.state === "held" ? `このうち${count(c.held)}件を読み込みました。` : c.state === "unchecked" ? `このうち${count(c.held)}件を読み込みましたが、読み取りを確認中のため、数字はまだ示していません。` : c.state === "sealed" ? "" : "まだ1件も読み込んでいないため、数字はありません。"}`,
    others: (s) => `ほかの表記：${s}。`,
    sealed: "この会社の報告書は、予測を試すために、わざと読まずに残してあります。試す方法を公開するまでは、件数だけを示します。",
    heads: { end: "決算期", annual: "有価証券報告書", "half-year": "半期", quarter: "四半期", amendment: "訂正", sales: "売上高", operating_income: "営業利益", net_income: "純利益", total_assets: "総資産", equity_ratio: "自己資本比率", employees: "従業員数", emissions: "CO₂排出量（トン）" },
    caption: (figures) => (figures ? "数字は最も新しい報告書の値、右側は各報告書の提出日" : "各報告書の提出日"), captionCounts: "EDINETに出した報告書の件数", key: "下線のある数字や日付を押すと、どの報告書かがわかります。黄色の日付は読み込み済みの報告書です。",
    none: "なし", nothing: "なし", missing: "読み取れず", notYet: "これから", noYear: "期が不明",
    kinds: { annual: "有価証券報告書", "half-year": "半期の報告書", quarter: "四半期報告書", amendment: "訂正報告書" },
    report: (r) => `${WORDS.ja.kinds[r.kind]} ${r.doc}。${day(r.filed, "ja")}提出。${r.held ? "読み込み済み。" : "まだ読み込んでいません。"}`, only: (d) => `報告書 ${d}。`,
    stated: (head, v, element) => `${head}：${v}。項目名は${element}。`, before: (v, doc) => `最初に載せた報告書${doc}では${v}でした。`,
    edinet: "EDINETを開いて書類管理番号で探す", reports: (n) => `${count(n)}件`, reportsHead: "報告書", moreReports: (n) => `ほか${count(n)}件。CSVには1行につき200件まで載ります。`,
    rows: (n, shown) => (n === 0 ? "当てはまる行がありません。" : n > shown ? `${count(n)}行のうち、初めの${count(shown)}行を表示しています。` : `${count(n)}行。`),
    answer: "結果", from: (tables, figures) => `${tables.join("と")}の表から${figures ? "。金額は円、割合は小数" : ""}`, census: "会社名と報告書の件数は、EDINETの日ごとの一覧から取りました。",
    tonnes: count, later: "未収録", fiscal: (y) => `${y}年度`, emitted: (g) => `CO₂換算で${count(g.tonnes)}トン、${g.year}年4月から${g.year + 1}年3月まで。環境省のファイル ${g.file} の${count(g.row)}行目。`,
    ministry: "排出量は、会社が子会社を含めずに環境省へ報告した、4月から3月までの値です。売上高はグループ全体の値なので、二つを割り算しても意味のある比率にはなりません。", empty: "空欄", more: "続きを表示", csv: "CSVで保存", working: "計算しています…", loading: "表を読み込んでいます…", stop: "止める",
    file: "answer.csv", notFound: (id) => `コード${id}の会社はありません。`,
    line: (n, s) => (n > 1 ? `${n}行目：${s}` : s),
    types: { number: "数値", text: "文字列", boolean: "真偽値" },
    errors: {
      empty: () => "SQLを書くか、上の例から選んでください。", only_select: (a) => `SQLはSELECTで始めます（「${a.found}」ではなく）。表は読むだけで、変更はできません。`, one_select: () => "SELECTは一つだけです。副問い合わせは使えません。", one_question: () => "一度に実行できるSQLは一つです。",
      long: (a) => `SQLが${count(a.n)}文字を超えています。`, deep: () => "かっこか演算子が多すぎます。", open_quote: () => "引用符が閉じられていません。", character: (a) => `「${a.found}」は使えません。記号は半角で書いてください。`, big: (a) => `${a.found}は桁が多すぎて、正確に扱えません。`,
      expected: (a) => `${a.found ? `「${a.found}」の前` : "最後"}に${a.wanted}が必要です。`, expected_name: (a) => (a.found ? `ここには名前か値が必要です（「${a.found}」ではなく）。` : "最後に何かが足りません。"), left_over: (a) => `「${a.found}」はここには書けません。`, whole: (a) => `LIMITとOFFSETには整数を書きます（「${a.found}」ではなく）。`,
      comma_join: () => "二つの表は JOIN … ON でつなぎます。", join_equal: (a) => `ONには、${a.one}のどの列が${a.two}のどの列と等しいかを書きます。`, no_window: () => "OVERは使えません。同じ表どうしをJOINすると、多くの場合は同じことができます。",
      no_table: (a) => `「${a.name}」という表はありません。${a.near ? `${a.near}のことでしょうか。` : `あるのは${a.have.join("、")}です。`}`, same_table: (a) => `${a.name}という名前の表が二つあります。${a.name} a JOIN ${a.name} b のように別の名前を付けてください。`, no_column: (a) => `「${a.name}」という列はありません。${a.near ? `${a.near}のことでしょうか。` : "列の名前は、下の「表」にあります。文字列は ' で囲みます。"}`, ambiguous: (a) => `${a.name}は両方の表にあります。${a.one}か${a.two}と書いてください。`, no_function: (a) => `「${a.name}」という関数はありません。${a.near ? `${a.near}のことでしょうか。` : `あるのは${a.have.join("、")}です。`}`,
      type: (a) => `${a.op.toUpperCase()}には${WORDS.ja.types[a.wanted]}が必要ですが、これは${WORDS.ja.types[a.found]}です。`, mixed: (a) => `${a.op.toUpperCase()}で${WORDS.ja.types[a.one]}と${WORDS.ja.types[a.two]}を比べています。`, arguments: (a) => `${a.name}に渡す値の数が違います。`,
      aggregate_here: (a) => `${a.name === "GROUP BY" ? "GROUP BY" : `${a.name}()`}では、ここで行をまとめて数えることはできません。まとまりへの条件はHAVINGに書きます。`, aggregate_twice: (a) => `${a.name}()は、別の集計の中には書けません。`, not_grouped: (a) => `${a.name}は、まとまりの中で値が違うことがあります。GROUP BYに加えるか、min(${a.name})としてください。`,
      no_place: (a) => `答えに${a.n}番目の列はありません。`, distinct_order: () => "DISTINCTのときは、答えにある列で並べ替えてください。",
      too_many: (a) => `JOINの結果が${count(a.n)}行を超えました。ONにyear_endなどの列を加えてください。`, slow: () => "10秒たったので止めました。対象を減らしてください。", stopped: () => "止めました。", lost: () => "表を読み込めませんでした。もう一度試してください。",
    },
  },
};
