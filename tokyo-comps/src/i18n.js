// Every word on the page, in English and Japanese. tests/i18n.test.mjs checks that
// both languages have the same keys and the same {slots}.
export const STRINGS = {
  en: {
    // chrome
    skip: "Skip to the content", lang_label: "Language", theme: "Switch between light and dark",
    prices_of: "prices of {date}", copy_link: "Copy a link to this view", copied: "Link copied",
    copy_failed: "Couldn't copy. The link is in the address bar.",

    // opening
    h1: "What if {name} were priced like its peers?",
    intro: "Nobody can look up what a company is worth. What you can look up is what the market pays for similar companies. Putting them side by side is called trading comps, and here it is with real annual reports.",
    pick: "Company", not_fetched: "not fetched yet",
    ex_title: "The idea in four lines",
    ex_eps: "Profit per share, last fiscal year", ex_bps: "Net assets per share, last fiscal year",
    ex_metric_ev_ebitda: "Operating profit before depreciation, last fiscal year", ex_metric_ev_sales: "Sales, last fiscal year",
    ex_times_pe: "Years of profit the middle peer costs (P/E)", ex_times_pb: "What the middle peer costs per yen of net assets (P/B)",
    ex_times_ev_ebitda: "Years of it the middle peer costs, debt included (EV/EBITDA)", ex_times_ev_sales: "What the middle peer costs per yen of sales, debt included (EV/Sales)",
    ex_bridge: "Net debt and minority owners, who come first",
    ex_shares: "Shares", ex_total: "One share, at the middle peer's multiple", ex_today: "One share on the market",
    ex_more: "The market pays {ratio} times that.", ex_less: "The market pays {pct} of that.", ex_same: "The market pays about the same.",
    ex_loss: "{name} made a loss last year, so there is no profit to compare. This uses net assets instead.",
    ex_note: "That is one measure and {n} peers. The gap may have good reasons, or the peers may be a poor match. The rest of the page is about telling which.",
    ex_none: "None of the four measures works for this company with these peers. The chart below says why.",
    click_hint: "Underlined numbers open their source: the formula, the line in the annual report and the raw figure.",

    // field
    ff_title: "Four measures, four answers",
    ff_sub: "Each row prices one {name} share with a different measure. A dot is the price at one peer's multiple. The light bar holds the middle half of the peers and the thick tick is the middle one. The yellow line is the price today. Bankers call this chart a football field.",
    peers: "Compared with", peers_hint: "Untick a company and watch the bars move.",
    add_peer: "Add a company", add_peer_none: "choose…", reset_peers: "Back to the default peers",
    ev_ebitda: "EV/EBITDA", ev_sales: "EV/Sales", pe: "P/E", pb: "P/B",
    gloss_ev_ebitda: "whole business ÷ operating profit before depreciation", gloss_ev_sales: "whole business ÷ sales",
    gloss_pe: "share price ÷ profit per share", gloss_pb: "share price ÷ net assets per share",
    "52w": "Past 52 weeks", gloss_52w: "lowest and highest market price", today: "today {price}",
    gap_above: "today is {pct} above", gap_below: "today is {pct} below", gap_same: "today is about there", gap_times: "today is {x} times that",
    lg_dot: "one peer", lg_bar: "middle half of the peers", lg_mid: "middle peer", lg_loo: "where the middle goes if one peer is left out", lg_today: "price today", lg_neg: "below zero: the debt is larger than the business at that multiple",
    skip_too_few_peers: "Needs at least two peers with this multiple.",
    skip_target_metric_missing: "{name}'s figure is missing from the data.",
    skip_target_metric_nonpositive: "{name} made a loss on this measure, so a multiple of it means nothing.",
    skip_target_inputs_missing: "{name}'s debt, cash or share count is missing from the data.",
    skip_implied_equity_negative: "At the middle peer's multiple the business would be worth less than its debt, so nothing is left for the shares. Common when a company lends money to its customers.",
    fr_title: "How much rests on who you compare with",
    alike_title: "How alike this group is",
    as_table: "This chart as a table",
    th_measure: "Measure", th_n: "Peers", th_mid_multiple: "Middle multiple", th_low: "Lower quarter", th_mid: "Middle", th_high: "Upper quarter", th_loo: "Leaving one out",

    // bridge
    br_title: "From the shares to the whole business",
    br_sub: "P/E and P/B look at the shares alone. The two EV measures look at the whole business: whoever bought all of {name} would take on its debt and keep its cash. That total is the enterprise value, EV.",

    b_market_cap: "All the shares, at today's price", b_total_debt: "Debt, leases included", b_non_controlling_interests: "Minority owners of its subsidiaries",
    b_cash: "Cash", b_enterprise_value: "The whole business (EV)",
    ev_switch: "Count EV", view_simple: "all debt, less cash", view_adjusted: "core business only", view_industrial: "core, no finance arm",
    view_simple_note: "Market value plus debt and minority owners, less cash. The quick way, and what most tables show.",
    view_adjusted_note: "Operating profit leaves out what part-owned companies earn, so their value comes out of EV too. Pension shortfalls are owed like debt, and short-term investments are nearly cash. The chart, the table and every peer follow.",
    view_industrial_note: "A finance arm borrows to lend to customers. Its debt, equity, sales and profit come out of both sides, which leaves the main business. The chart, the table and every peer follow.",
    gap_no_arm: "{name} reports no separate finance arm, so nothing more comes out.",
    gap_finance_cash: "The report doesn't say how much of the cash sits in {name}'s finance arm, so all of it is counted.",
    gap_finance_equity: "The report doesn't give the equity of {name}'s finance arm, so it is still inside this EV.",
    gap_finance_equity_estimated: "The equity of {name}'s finance arm is a rough estimate: loans and leased cars less the debt behind them.",
    gap_missing: "Not in the data for {name}, so not adjusted: {list}.", gap_word_associates: "part-owned companies", gap_word_pension: "pensions", gap_word_short_term_investments: "short-term investments",
    b_industrial_debt: "Debt without the finance arm", b_industrial_cash: "Cash without the finance arm", b_finance_equity: "The finance arm itself, at book value", b_equity_method_investments: "Part-owned companies, at book value", b_pension_net: "Pension shortfall", b_preferred_equity: "Class shares that work like bonds", b_short_term_investments: "Short-term investments",
    why_ev_inputs_missing: "Debt, cash or market value is missing.", why_metric_missing: "The report doesn't give enough to separate the finance arm.", why_metric_nonpositive: "Without the finance arm the figure is zero or negative.", why_metric_near_zero: "Without the finance arm EBITDA is under 1% of sales, so a multiple of it means nothing.", why_ev_nonpositive: "In this view EV is zero or negative.",
    br_result: "What that EV means", br_x_ev_ebitda: "{x} times operating profit before depreciation", br_x_ev_sales: "{x} times sales",
    br_peer_mid: "middle peer {x}",
    br_missing: "EV can't be worked out: a figure is missing.",
    care_do: "Take the finance arm out of every EV",
    care_autos: "Carmakers lend money to people who buy cars. The debt behind those loans is in this EV, although its interest already came off the profit, so the same cost counts twice. EV multiples run high and say little about making cars. P/E and P/B are easier to read here.",
    care_trading: "Trading houses hold large stakes in other companies and trade on borrowed money, and most report no operating income. EV multiples are hard to read here. P/E and P/B are easier.",

    // scatter
    sc_title: "Why some peers cost more",
    sc_sub: "A company that earns more on its owners' money usually costs more per yen of it. Across is that return, ROE. Up is the price per yen of net assets, P/B. The straight lines join points with the same P/E.",
    sc_x: "Return on equity (ROE)", sc_y: "P/B", sc_line: "P/E {x}",
    lg_this: "{name}", lg_peers: "its peers", lg_others: "other companies on this site",
    sc_read: "{name} earned {roe} on its owners' money and costs {pb} its net assets.", sc_read_peers: "Its peers' middle is {roe} and {pb}.",
    sc_fit: "Across the {n} companies, differences in ROE go along with {r2} of the differences in P/B. Leave out one company and that share is anywhere from {lo} to {hi}.",
    roe: "ROE",

    // how well it works
    ev_title: "How far off this usually is",
    ev_sub: "Every company here already has a market price, so the method can be tested. Price each one from the others in its sector, then compare with what it really costs.",
    ev_miss: "Typical miss", ev_near: "Within 25% of the real price", ev_times: "{x} times too high or too low", ev_count: "{a} of {n}",
    ev_note: "“Typical” is the middle company: half are closer than this, half are further off. A company whose debt swallows the whole result counts as a miss.",

    // what the price assumes
    ou_title: "What the price takes for granted",
    ou_sub: "A share price rests on profit that hasn't been made yet. Instead of guessing that profit, start from the price and ask what has to be true for it to add up. Move the sliders: the answer depends on them more than on anything else.",
    ou_r: "Return shareholders require, a year", ou_g: "Growth of net assets, a year", ou_phi: "Share of the gap still left a year later",
    ou_reset: "Back to the starting assumptions", ou_now: "last year {v}", ou_long: "long run {v}", ou_peer: "middle peer {v}", ou_range: "{lo} to {hi} under other assumptions",
    ou_x: "years from now", ou_chart: "Return on equity, from last year to the level the price needs",
    fc_title: "A forecast, with its uncertainty", fc_measure: "Forecast of", fc_year: "Fiscal year",
    fc_bands: "The dark band holds half of the outcomes the model expects, the light band 80%. Only the first year ahead has been tested, so the later ones are drawn fainter.",

    // the year ahead: the rest of its words are in words-forward.js, loaded with the section
    nc_title: "This year so far",
    nc_sub: "The year after the last annual report has begun, and the company files reports during it. Each one turns part of the year from a guess into a reported figure. Here is what is reported, what that suggests for the full year, and how often ranges made at the same point of earlier years held.",
    nc_open: "Show this year so far", nc_wait: "Loading this year's reports.", nc_lost: "This year's figures didn't load. Check the connection and try again.", nc_broken: "This year so far can't be shown: the file it comes in is damaged. The rest of this page doesn't use it.",
    // the locked forecasts: the rest of its words are in words-record.js, loaded with the section
    rc_title: "On the record",
    rc_sub: "Forecasts of the year in progress, locked before its annual report existed. Every past year has already been looked at, so doing well on those proves little. A test fails if a locked forecast is changed. Several methods stand side by side, the simple rules first.",
    rc_open: "Show the locked forecasts", rc_wait: "Loading the locked forecasts.", rc_lost: "The locked forecasts didn't load. Check the connection and try again.", rc_broken: "The record can't be shown: the file it comes in is damaged. The rest of this page doesn't use it.",
    fw_title: "What next year may bring",
    fw_sub: "Next year's sales and profit aren't in any report yet, so nobody can look them up. What can be given is a range, and how often ranges made the same way were right before. The second matters as much as the first.",
    fw_open: "Show the forecasts", fw_wait: "Loading the forecasts.", fw_lost: "The forecasts didn't load. Check the connection and try again.", fw_broken: "The forecasts can't be shown: the file they come in is damaged. The rest of this page doesn't use it.",

    // table
    tb_title: "The comps table",
    tb_sub: "{name} is on top and never counts in the statistics. Untick a peer to leave it out.",
    grp: "Columns", grp_multiples: "Multiples", grp_size: "Size", grp_profit: "Profit", grp_filing: "Report",
    col_company: "Company", col_mcap: "Market cap", col_ev: "EV", col_revenue: "Sales", col_ebitda: "EBITDA", col_ni: "Net profit", col_fy: "Year end", col_acct: "Standard",
    stat_max: "Highest", stat_p75: "Upper quarter", stat_median: "Middle", stat_p25: "Lower quarter", stat_min: "Lowest",
    include: "Compare with {name}", sort_by: "Sort by {col}",
    partly: "finance arm only partly disclosed", csv: "Download as CSV", copy_table: "Copy for a spreadsheet", table_copied: "Table copied", not_copied: "Couldn't copy the table",
    nm: "n/m",
    nm_default: "The figure it divides by is zero, negative or missing.", nm_loss: "{name} made a loss or has negative equity on this measure.",

    // trust
    tr_title: "How old and how solid the numbers are",
    tr_age: "The prices are of {date}. The profits, debts and sales are from annual reports, and those years ended {min} to {max} months earlier.",
    tr_age_one: "The prices are of {date}. The profits, debts and sales are from annual reports, and those years ended {min} months earlier.",
    tr_gaap: "They don't all count the same way: {list}.", tr_months: "{n} months",
    th_filed: "Filed", th_notes: "Notes", no_notes: "none",
    tech_notes: "How it was read", notes_n: "{n} notes", notes_1: "1 note",
    q_ok: "checks passed", q_review: "worth a second look", q_problem: "problem found", q_not_fetched: "not fetched yet",
    q_summary: "{passed} of {checked} automatic checks passed for the companies on this page.",

    // method
    me_title: "How it's worked out",
    me_items: [
      ["Enterprise value (EV)", "market cap + debt + minority interests + bond-like class shares − cash. Market cap is the share price times the shares outstanding, without the ones the company holds itself, adjusted for splits since the report."],
      ["Debt", "loans, bonds, commercial paper and leases. A lease stays out when its rent is already deducted before EBITDA, as with US operating leases: counting it again would charge the company twice. Bank deposits aren't counted, although the cash behind them is, so EV runs low for groups that own a bank."],
      ["EBITDA", "operating profit + depreciation and amortisation, cars leased to customers included. Goodwill amortisation, a cost only Japanese GAAP has, is added back where the report shows it on a line of its own."],
      ["P/E and P/B", "on the profit and the equity that belong to the parent company's shareholders."],
      ["Price at a multiple", "the peer's multiple times this company's own figure. For the EV measures, what was added to reach EV comes off again, and what was taken off goes back on, before dividing by the shares."],
      ["Middle, quarters", "median, 25th and 75th percentile of the ticked peers, interpolated in a straight line."],
      ["n/m", "not meaningful: the figure to divide by is zero, negative or missing."],
    ],
    lim_title: "What it can't tell you",
    limits: [
      "It says where a company trades against others. It doesn't say what the company is worth, or what its price will do.",
      "The multiples use last year's figures only, while the market prices the years ahead.",
      "Fiscal years end in different months, and companies report under different standards. Under Japanese GAAP most shop rents aren't debt; under IFRS they are.",
      "Banks and insurers are left out on purpose. Their debt is what they work with, so EV doesn't describe them.",
      "The peer groups were picked by hand. A different group gives a different answer, which is why you can change it.",
    ],
    methods_link: "The full method",

    // trace panel
    t_close: "Close", t_of: "{what}, {name}",
    t_report: "Annual report (有価証券報告書)", t_doc: "Document {id}", t_filed: "filed {date}, year to {fy}", t_edinet: "Search for it on EDINET", t_copy_id: "Copy the document number", t_id_copied: "Document number copied",
    t_unit_yen: "yen", t_unit_shares: "shares", t_unit_times: "times",
    t_price_src: "{provider}, {date}", t_missing: "not in the data", t_peers: "The peers, lowest first", t_middle: "The middle of {n}", t_custom: "the company's own element, not a standard one",
    k_market_cap: "Market cap", k_enterprise_value: "Enterprise value (EV)", k_price: "Share price", k_shares_now: "Shares, counted as today", k_shares_outstanding: "Shares outstanding at year end", k_split_adjustment: "Stock split since then",
    k_revenue: "Sales", k_operating_income: "Operating income", k_d_and_a: "Depreciation and amortisation", k_ebitda: "EBITDA", k_net_income: "Net profit for the parent's shareholders", k_total_equity: "Equity of the parent's shareholders",
    k_cash: "Cash and equivalents", k_total_debt: "Total debt", k_non_controlling_interests: "Minority interests", k_high_52w: "52-week high", k_low_52w: "52-week low",
    k_roe: "Return on equity (ROE)", k_eps: "Profit per share", k_bps: "Net assets per share", k_ev_sales: "EV/Sales", k_ev_ebitda: "EV/EBITDA", k_pe: "P/E", k_pb: "P/B",
    k_stat: "Middle peer's {method}", k_implied: "One share at the middle peer's {method}",
    k_industrial_debt: "Debt without the finance arm", k_industrial_cash: "Cash without the finance arm", k_finance_equity: "Finance arm's equity", k_equity_method_investments: "Investments in associates (equity method)", k_pension_net: "Pension liability, net of plan assets", k_short_term_investments: "Short-term investments",
    k_revenue_group: "Group sales", k_ebitda_group: "Group EBITDA", k_finance_revenue: "Finance arm's sales", k_finance_operating_income: "Finance arm's operating income", k_finance_d_and_a: "Finance arm's depreciation", k_finance_goodwill_amortization: "Finance arm's goodwill amortisation",
    k_goodwill_amortization: "Goodwill amortisation", k_preferred_equity: "Class shares that work like bonds",

    // states and footer
    empty_title: "There are no numbers yet", empty_body: "The monthly run that reads the annual reports hasn't finished yet. The page fills in when it has.",
    error_title: "The data didn't load", error_body: "Check the connection and reload the page. The raw file is data/comps.json.",
    updated: "Now showing {name} against {n} peers.", absent: "The company with the code {code} isn't on this page. You are looking at {name}.",
    foot_built: "Built by Hiroyuki Sen", foot_home: "Part of Scott Summers", foot_code: "Code and data",
    foot_source: "Source: EDINET, Financial Services Agency of Japan (出典：EDINET（金融庁）), processed by this project. Prices: {provider}. Data built on {date}.",
    foot_plain: "The same numbers as a plain page", foot_disclaimer: "For education only. Not investment advice.",
  },

  ja: {
    skip: "本文へ移動", lang_label: "言語", theme: "ライト・ダークを切り替える",
    prices_of: "株価は{date}時点", copy_link: "この表示へのリンクをコピー", copied: "リンクをコピーしました",
    copy_failed: "コピーできませんでした。リンクはアドレス欄にあります。",

    h1: "{name}が同業他社と同じ水準で評価されたら？",
    intro: "会社の「本当の値段」はどこにも載っていません。ただ、よく似た会社に市場がいくら払っているかは調べられます。それと並べて比べるのが類似会社比較（英語では trading comps）です。ここでは実際の有価証券報告書の数字を使います。",
    pick: "会社", not_fetched: "未取得",
    ex_title: "4行でわかる考え方",
    ex_eps: "1株あたり利益（直近の決算期）", ex_bps: "1株あたり純資産（直近の決算期）",
    ex_metric_ev_ebitda: "償却前営業利益（直近の決算期）", ex_metric_ev_sales: "売上高（直近の決算期）",
    ex_times_pe: "真ん中の比較会社の株価は利益の何年分か（PER）", ex_times_pb: "真ん中の比較会社の株価は純資産の何倍か（PBR）",
    ex_times_ev_ebitda: "真ん中の比較会社は負債込みで利益の何年分か（EV/EBITDA）", ex_times_ev_sales: "真ん中の比較会社は負債込みで売上高の何倍か（EV/売上高）",
    ex_bridge: "先に差し引く純有利子負債と非支配株主の持分",
    ex_shares: "株式数", ex_total: "真ん中の比較会社の倍率で見た1株", ex_today: "市場での1株",
    ex_more: "市場の株価はその{ratio}倍です。", ex_less: "市場の株価はその{pct}です。", ex_same: "市場の株価もほぼ同じです。",
    ex_loss: "{name}は直近の決算期が赤字のため、利益では比べられません。ここでは純資産を使います。",
    ex_note: "これは1つの指標と{n}社だけの比較です。差にはもっともな理由があるのかもしれず、比べる相手が合っていないのかもしれません。それを見分けるのがこの先の内容です。",
    ex_none: "この会社とこの比較会社の組み合わせでは、4つの指標のどれも使えません。理由は下の図にあります。",
    click_hint: "下線のある数字を押すと出どころが開きます。計算式、報告書の該当項目、元の値を確認できます。",

    ff_title: "4つの物差し、4つの答え",
    ff_sub: "各行は、別々の指標で見た{name}の1株の値段です。点は比較会社1社の倍率を当てはめた値段、明るい帯は比較会社の真ん中半分、太い線はちょうど真ん中です。黄色の線が現在の株価です。この図は金融の現場でフットボールフィールドと呼ばれます。",
    peers: "比べる相手", peers_hint: "チェックを外すと帯が動きます。",
    add_peer: "会社を追加", add_peer_none: "選ぶ…", reset_peers: "最初の比較会社に戻す",
    ev_ebitda: "EV/EBITDA", ev_sales: "EV/売上高", pe: "PER", pb: "PBR",
    gloss_ev_ebitda: "事業全体の値段 ÷ 償却前営業利益", gloss_ev_sales: "事業全体の値段 ÷ 売上高",
    gloss_pe: "株価 ÷ 1株あたり利益", gloss_pb: "株価 ÷ 1株あたり純資産",
    "52w": "過去52週", gloss_52w: "市場での安値と高値", today: "現在 {price}",
    gap_above: "現在値は{pct}上", gap_below: "現在値は{pct}下", gap_same: "現在値とほぼ同じ", gap_times: "現在値はその{x}倍",
    lg_dot: "比較会社1社", lg_bar: "比較会社の真ん中半分", lg_mid: "真ん中の比較会社", lg_loo: "1社を除いたときに真ん中が動く範囲", lg_today: "現在の株価", lg_neg: "ゼロ未満：その倍率では負債が事業の値段を上回る",
    skip_too_few_peers: "この倍率を持つ比較会社が2社以上必要です。",
    skip_target_metric_missing: "{name}の該当する数値がデータにありません。",
    skip_target_metric_nonpositive: "{name}はこの指標で赤字のため、倍率を掛けても意味がありません。",
    skip_target_inputs_missing: "{name}の負債、現金、または株式数がデータにありません。",
    skip_implied_equity_negative: "真ん中の倍率では事業の値段が負債を下回り、株主の取り分が残りません。顧客にお金を貸す会社でよく起こります。",
    fr_title: "比べる相手にどれだけ左右されるか",
    alike_title: "この会社どうしはどれくらい似ているか",
    as_table: "この図を表で見る",
    th_measure: "指標", th_n: "社数", th_mid_multiple: "倍率の中央値", th_low: "下位25%", th_mid: "中央値", th_high: "上位25%", th_loo: "1社を除いた場合",

    br_title: "株式の値段から事業全体の値段へ",
    br_sub: "PERとPBRは株式だけを見ます。EVを使う2つの指標は事業全体を見ます。{name}をまるごと買う人は、負債を引き受け、現金も手に入れるからです。その合計が企業価値（EV）です。",

    b_market_cap: "全株式の現在の値段（時価総額）", b_total_debt: "有利子負債（リースを含む）", b_non_controlling_interests: "子会社の非支配株主の持分",
    b_cash: "現金", b_enterprise_value: "事業全体の値段（EV）",
    ev_switch: "EVの数え方", view_simple: "負債をすべて含む", view_adjusted: "本業のみ", view_industrial: "本業のみ、金融事業を除く",
    view_simple_note: "時価総額に負債と非支配株主の持分を足し、現金を引きます。手早い方法で、多くの比較表はこの数え方です。",
    view_adjusted_note: "営業利益には持分法適用会社の利益が入らないため、その価値もEVから引きます。年金の積立不足は負債と同じく返すべきもの、短期投資は現金に近いものとして扱います。図、表、すべての比較会社に反映されます。",
    view_industrial_note: "金融事業は顧客に貸すためにお金を借ります。その負債、資本、売上高、利益を両側から除くと、本業だけが残ります。図、表、すべての比較会社に反映されます。",
    gap_no_arm: "{name}は金融事業を区分して開示していないため、これ以上除くものはありません。",
    gap_finance_cash: "{name}の金融事業が持つ現金は報告書からわからないため、すべて含めています。",
    gap_finance_equity: "{name}の金融事業の資本は報告書からわからないため、このEVに含まれたままです。",
    gap_finance_equity_estimated: "{name}の金融事業の資本は大まかな推計です（貸付金とリース車両から、その元手の負債を引いた額）。",
    gap_missing: "{name}のデータにないため調整していない項目：{list}。", gap_word_associates: "持分法適用会社", gap_word_pension: "年金", gap_word_short_term_investments: "短期投資",
    b_industrial_debt: "金融事業を除く負債", b_industrial_cash: "金融事業を除く現金", b_finance_equity: "金融事業そのもの（簿価）", b_equity_method_investments: "持分法適用会社（簿価）", b_pension_net: "年金の積立不足", b_preferred_equity: "社債に近い種類株式", b_short_term_investments: "短期投資",
    why_ev_inputs_missing: "負債、現金、または時価総額がありません。", why_metric_missing: "金融事業を分けるための数値が報告書に足りません。", why_metric_nonpositive: "金融事業を除くと、この数値はゼロ以下です。", why_metric_near_zero: "金融事業を除くとEBITDAは売上高の1%未満で、倍率に意味がありません。", why_ev_nonpositive: "この数え方ではEVがゼロ以下です。",
    br_result: "このEVの意味", br_x_ev_ebitda: "償却前営業利益の{x}", br_x_ev_sales: "売上高の{x}",
    br_peer_mid: "比較会社の真ん中は{x}",
    br_missing: "数値が足りないため、EVを計算できません。",
    care_do: "すべてのEVから金融事業を除く",
    care_autos: "自動車メーカーは車を買う人にお金を貸しています。その元手となる負債の利息はすでに利益から引かれているのに、負債もこのEVに入るため、同じ費用を二重に数えることになります。EVの倍率は高めに出て、車づくりの実力をあまり表しません。ここではPERとPBRの方が読みやすい指標です。",
    care_trading: "総合商社は他社の株式を多く持ち、借入で取引を行い、多くは営業利益を開示していません。EVの倍率は読みにくく、ここではPERとPBRの方が読みやすい指標です。",

    sc_title: "高く評価される会社があるのはなぜか",
    sc_sub: "株主のお金で多く稼ぐ会社ほど、純資産1円あたりの値段は高くなりがちです。横軸はその稼ぐ力（ROE）、縦軸は純資産に対する値段（PBR）です。斜めの線上の会社はPERが同じです。",
    sc_x: "自己資本利益率（ROE）", sc_y: "PBR", sc_line: "PER {x}",
    lg_this: "{name}", lg_peers: "比較会社", lg_others: "このサイトの他の会社",
    sc_read: "{name}のROEは{roe}、PBRは{pb}です。", sc_read_peers: "比較会社の真ん中はROE {roe}、PBR {pb}です。",
    sc_fit: "{n}社全体では、PBRの差のうちROEの差と連動しているのは{r2}です。1社を除くだけで、この割合は{lo}から{hi}まで変わります。",
    roe: "ROE",

    // how well it works
    ev_title: "この方法はどれくらい外れるか",
    ev_sub: "ここにある会社にはすでに市場の株価があるので、方法そのものを試せます。各社を同じ業種の他社から値付けし、実際の株価と比べました。",
    ev_miss: "典型的なずれ", ev_near: "実際の株価の±25%以内", ev_times: "実際の{x}倍、または{x}分の1", ev_count: "{n}社中{a}社",
    ev_note: "「典型的」は真ん中の会社のことで、半分はこれより近く、半分はこれより外れています。負債が大きく株式の値段が残らない会社も、外れとして数えています。",

    // what the price assumes
    ou_title: "この株価は何を前提にしているか",
    ou_sub: "株価は、まだ出ていない利益を織り込んでいます。その利益を当てようとする代わりに、株価から出発して、何が成り立てばつじつまが合うかを逆算します。つまみを動かしてみてください。答えは何よりもこの前提に左右されます。",
    ou_r: "株主が求める年間の収益率", ou_g: "純資産の年間成長率", ou_phi: "長期水準との差が1年後に残る割合",
    ou_reset: "最初の前提に戻す", ou_now: "直近 {v}", ou_long: "長期 {v}", ou_peer: "比較会社の真ん中 {v}", ou_range: "前提を変えると{lo}〜{hi}",
    ou_x: "年後", ou_chart: "直近の期から、株価に見合う水準までのROE",
    fc_title: "幅つきの予測", fc_measure: "予測する項目", fc_year: "年度",
    fc_bands: "濃い帯にはモデルが想定する結果の半分が、薄い帯には80%が入ります。検証できているのは1年先だけなので、その先は薄く描いています。",

    nc_title: "今期ここまで",
    nc_sub: "直近の有価証券報告書の次の年度は、すでに始まっています。会社は期中にも報告書を提出し、そのたびに1年の一部が推測から実績に変わります。ここでは、これまでの実績、そこから計算した通期の数字、そして過去の年度の同じ時点で出した幅がどれだけ当たったかを示します。",
    nc_open: "今期ここまでを表示", nc_wait: "今期の報告を読み込んでいます。", nc_lost: "今期の数字を読み込めませんでした。接続を確認して、もう一度お試しください。", nc_broken: "今期ここまでを表示できません。そのファイルが壊れています。このページのほかの部分は、そのファイルを使っていません。",
    rc_title: "予測の記録",
    rc_sub: "進行中の年度の予測を、有価証券報告書が出る前に固定したものです。過去の年はもうすべて見てしまったので、そこで良い成績を出しても証明にはなりません。固定した予測を変えると、テストが失敗します。単純な方法を先頭に、いくつかの方法を並べています。",
    rc_open: "固定した予測を表示", rc_wait: "固定した予測を読み込んでいます。", rc_lost: "固定した予測を読み込めませんでした。接続を確認して、もう一度お試しください。", rc_broken: "記録を表示できません。そのファイルが壊れています。このページのほかの部分は、そのファイルを使っていません。",
    fw_title: "来期はどうなりそうか",
    fw_sub: "来期の売上高や利益は、まだどの報告書にも載っていません。示せるのは幅と、同じ方法で出した幅が過去にどれだけ当たったかです。後者は前者と同じくらい大切です。",
    fw_open: "予測を表示", fw_wait: "予測を読み込んでいます。", fw_lost: "予測を読み込めませんでした。接続を確認して、もう一度お試しください。", fw_broken: "予測を表示できません。予測のファイルが壊れています。このページのほかの部分は、そのファイルを使っていません。",

    tb_title: "比較表",
    tb_sub: "一番上が{name}で、統計には入りません。チェックを外した比較会社は統計から除かれます。",
    grp: "表示する列", grp_multiples: "倍率", grp_size: "規模", grp_profit: "利益", grp_filing: "報告書",
    col_company: "会社", col_mcap: "時価総額", col_ev: "EV", col_revenue: "売上高", col_ebitda: "EBITDA", col_ni: "純利益", col_fy: "決算期末", col_acct: "会計基準",
    stat_max: "最高", stat_p75: "上位25%", stat_median: "中央値", stat_p25: "下位25%", stat_min: "最低",
    include: "{name}と比べる", sort_by: "{col}で並べ替え",
    partly: "金融事業の開示は一部のみ", csv: "CSVをダウンロード", copy_table: "表計算用にコピー", table_copied: "表をコピーしました", not_copied: "表をコピーできませんでした",
    nm: "n/m",
    nm_default: "割る数がゼロ、マイナス、または欠けています。", nm_loss: "{name}はこの指標で赤字、または自己資本がマイナスです。",

    tr_title: "数字の古さと確かさ",
    tr_age: "株価は{date}時点です。利益、負債、売上高は有価証券報告書の数字で、その決算期末は株価の日より{min}〜{max}か月前です。",
    tr_age_one: "株価は{date}時点です。利益、負債、売上高は有価証券報告書の数字で、その決算期末は株価の日より{min}か月前です。",
    tr_gaap: "会計基準はそろっていません（{list}）。", tr_months: "{n}か月",
    th_filed: "提出日", th_notes: "注記", no_notes: "なし",
    tech_notes: "読み取り方", notes_n: "注記{n}件", notes_1: "注記1件",
    q_ok: "検査に合格", q_review: "要確認", q_problem: "問題あり", q_not_fetched: "未取得",
    q_summary: "このページの会社について、自動検査{checked}件のうち{passed}件に合格しました。",

    me_title: "計算のしかた",
    me_items: [
      ["企業価値（EV）", "時価総額＋有利子負債＋非支配株主持分＋社債に近い種類株式−現金。時価総額は株価×発行済株式数（自己株式を除き、報告書以降の株式分割を反映）。"],
      ["有利子負債", "借入金、社債、コマーシャル・ペーパー、リース負債の合計です。米国のオペレーティング・リースのように、賃料がEBITDAの計算前に引かれているリースは、二重計上になるため含めません。傘下の銀行が預かる預金は負債に数えませんが、銀行が持つ現金はEVから引かれるため、銀行を傘下に持つ企業のEVは低めに出ます。"],
      ["EBITDA", "営業利益＋減価償却費。顧客にリースしている車両の償却費も含みます。日本基準だけの費用であるのれん償却額は、報告書に独立した項目がある場合に足し戻します。"],
      ["PERとPBR", "親会社の株主に帰属する利益と持分で計算します。"],
      ["倍率を当てはめた株価", "比較会社の倍率×この会社の数字。EVの指標では、EVを求めるときに足したものを引き、引いたものを足し戻してから、株式数で割ります。"],
      ["中央値と25%点", "チェックした比較会社の中央値、25パーセンタイル、75パーセンタイル。間は直線で補間します。"],
      ["n/m", "割る数がゼロ、マイナス、または欠けているため算出しないことを示します。"],
    ],
    lim_title: "この表ではわからないこと",
    limits: [
      "他社と比べてどの水準で取引されているかを示すもので、会社の本当の価値や今後の株価を示すものではありません。",
      "倍率には直近の決算期の実績だけを使います。一方、市場は将来を見て値段を付けます。",
      "決算期末の月も会計基準も会社によって異なります。たとえば店舗の賃借は、日本基準では多くが負債になりませんが、IFRSでは負債になります。",
      "銀行と保険会社は意図して外しています。負債そのものが事業の材料なので、EVでは表せません。",
      "比較会社は手作業で選んでいます。相手を変えれば答えも変わるので、自由に入れ替えられるようにしました。",
    ],
    methods_link: "詳しい計算方法（英語）",

    t_close: "閉じる", t_of: "{name}の{what}",
    t_report: "有価証券報告書", t_doc: "書類管理番号 {id}", t_filed: "{date}提出、{fy}期", t_edinet: "EDINETで検索する", t_copy_id: "書類管理番号をコピー", t_id_copied: "書類管理番号をコピーしました",
    t_unit_yen: "円", t_unit_shares: "株", t_unit_times: "倍",
    t_price_src: "{provider}、{date}", t_missing: "データにありません", t_peers: "比較会社（低い順）", t_middle: "{n}社の真ん中", t_custom: "標準ではなく、この会社独自の要素",
    k_market_cap: "時価総額", k_enterprise_value: "企業価値（EV）", k_price: "株価", k_shares_now: "株式数（現在の数え方）", k_shares_outstanding: "期末の発行済株式数（自己株式を除く）", k_split_adjustment: "その後の株式分割",
    k_revenue: "売上高", k_operating_income: "営業利益", k_d_and_a: "減価償却費", k_ebitda: "EBITDA", k_net_income: "親会社株主に帰属する純利益", k_total_equity: "親会社株主に帰属する持分",
    k_cash: "現金及び現金同等物", k_total_debt: "有利子負債", k_non_controlling_interests: "非支配株主持分", k_high_52w: "52週高値", k_low_52w: "52週安値",
    k_roe: "自己資本利益率（ROE）", k_eps: "1株あたり利益", k_bps: "1株あたり純資産", k_ev_sales: "EV/売上高", k_ev_ebitda: "EV/EBITDA", k_pe: "PER", k_pb: "PBR",
    k_stat: "真ん中の比較会社の{method}", k_implied: "真ん中の比較会社の{method}で見た1株",
    k_industrial_debt: "金融事業を除く負債", k_industrial_cash: "金融事業を除く現金", k_finance_equity: "金融事業の資本", k_equity_method_investments: "持分法で会計処理されている投資", k_pension_net: "退職給付に係る負債（純額）", k_short_term_investments: "短期投資",
    k_revenue_group: "連結売上高", k_ebitda_group: "連結EBITDA", k_finance_revenue: "金融事業の売上高", k_finance_operating_income: "金融事業の営業利益", k_finance_d_and_a: "金融事業の減価償却費", k_finance_goodwill_amortization: "金融事業ののれん償却額",
    k_goodwill_amortization: "のれん償却額", k_preferred_equity: "社債に近い種類株式",

    empty_title: "まだ数字がありません", empty_body: "有価証券報告書を読み取る毎月の処理がまだ終わっていません。終わるとこのページに表示されます。",
    error_title: "データを読み込めませんでした", error_body: "接続を確認してページを再読み込みしてください。元のファイルは data/comps.json です。",
    updated: "{name}を{n}社と比べています。", absent: "証券コード{code}の会社は、このページにありません。表示しているのは{name}です。",
    foot_built: "制作：Hiroyuki Sen", foot_home: "Scott Summersの一部", foot_code: "コードとデータ",
    foot_source: "出典：EDINET（金融庁）の情報を加工して作成。株価：{provider}。データ作成日：{date}。",
    foot_plain: "同じ数字をシンプルなページで見る", foot_disclaimer: "教育目的のみ。投資助言ではありません。",
  },
};

/** Words that come with a part of the page loaded later. */
export function addWords(more) {
  for (const lang of Object.keys(more)) Object.assign(STRINGS[lang], more[lang]);
}

export function t(lang, key, vars = {}) {
  const s = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key;
  if (typeof s !== "string") return s;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-04" -> "4 Dec 2026" / "2026年12月4日". Not through Date, so no time zone can move it. */
export function formatDate(iso, lang) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!m) return "—";
  const [, y, mo, d] = m;
  return lang === "ja" ? `${y}年${+mo}月${+d}日` : `${+d} ${MONTHS[mo - 1]} ${y}`;
}

/** Whole months from one ISO date to a later one. */
export function monthsBetween(from, to) {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(from ?? "")), b = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(to ?? ""));
  if (!a || !b) return null;
  // 31 March -> 4 December is 8 months and a few days: rounded to the nearest month
  return Math.max(0, Math.round((b[1] - a[1]) * 12 + (b[2] - a[2]) + (b[3] - a[3]) / 30.4));
}
