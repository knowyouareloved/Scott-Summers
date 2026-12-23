// Human-readable explanations for the pipeline's data-quality flags.
// "note" flags matter to a reader; "tech" flags are about how a number was
// mapped and only show inside the per-company "data notes" disclosure.

export const FLAG_TEXT = {
  en: {
    operating_income_not_presented: "Doesn't report operating income under its IFRS presentation (typical for trading houses), so EBITDA and EV/EBITDA aren't meaningful.",
    operating_income_missing: "Operating income wasn't found in the filing, so EBITDA and EV/EBITDA aren't available.",
    shares_split_adjusted: "Share count adjusted for a stock split after the fiscal year end.",
    d_and_a_includes_impairment: "D&A includes impairment losses (the filing doesn't split them out), so EBITDA is slightly overstated.",
    d_and_a_missing: "Depreciation & amortisation wasn't found, so EBITDA isn't available.",
    debt_leases_only: "Only lease liabilities are reported as debt; the company has little or no borrowing.",
    debt_missing: "Debt wasn't found in the filing, so EV and EV multiples aren't available.",
    ev_missing: "Enterprise value couldn't be computed.",
    ev_non_positive: "Cash exceeds market cap plus debt, so EV is zero or negative and EV multiples aren't meaningful.",
    ev_ebitda_outlier: "EV/EBITDA is unusually high (above 60x): treat with care.",
    ev_sales_outlier: "EV/Sales is unusually high (above 20x): treat with care.",
    revenue_from_summary: "Revenue taken from the filing's summary table (no single revenue line in the income statement).",
    revenue_missing: "Revenue wasn't found in the filing.",
    amendment_used: "Figures come from an amended annual report.",
    price_missing: "No share price was available at the last refresh.",
    shares_outstanding_suspicious: "Share count looks unusual relative to issued shares: treat with care.",
    debt_zero_for_large_company: "No debt found for a large company: treat EV with care.",
    filing_not_found: "No annual report was found on EDINET in the last 400 days.",
    parse_failed: "The filing couldn't be read.",
    operating_income_derived: "Operating income was worked out from other lines of the income statement, because the filing has no line for it.",
    goodwill_amortization_added: "Goodwill amortisation, a cost under Japanese GAAP only, is added back in EBITDA so it compares with IFRS companies.",
    goodwill_amortization_not_added: "Goodwill amortisation isn't added back in EBITDA, because the filing already counts it inside depreciation or doesn't show it separately.",
    operating_leases_excluded: "Lease debt leaves out foreign operating leases: their rent is still a cost in EBITDA, so counting them as debt too would count them twice.",
    leases_from_note: "Lease debt was read from the notes to the accounts, because the balance sheet doesn't show it as a line.",
    leases_inside_debt_line: "Lease debt is inside the company's own debt line and isn't shown apart.",
    leases_not_found: "No lease debt was found in the filing, so debt may be a little low.",
    debt_from_note: "Part of the debt was read from the notes to the accounts.",
    debt_unmapped_line: "The balance sheet has a debt-like line that isn't counted yet: treat EV with care.",
    debt_incomplete: "A debt line worth more than 1% of the total couldn't be placed, so EV isn't shown.",
    debt_possible_double_count: "One debt line may include another: treat EV with care.",
    debt_alias_skipped: "The filing gives one debt line under two names; it is counted once.",
    discontinued_operations_present: "The year includes a business that was sold or spun off, so net profit isn't the profit of what is left.",
    class_shares_present: "The company also has bond-like class shares. They are counted in EV, not in the share count.",
    equity_excludes_class_shares: "Equity leaves out what belongs to class shareholders, so P/B compares ordinary shares with ordinary equity.",
    short_term_investments_from_note: "Short-term investments were read from the notes to the accounts.",
    nci_assumed_zero: "The filing shows no minority interests, so they count as zero.",
    facts_conflict: "The filing gives one of these figures twice with different values: treat with care.",
    parent_only_accounts: "The company files parent-only accounts, not consolidated ones.",
    shares_missing: "The share count wasn't found, so market cap isn't available.",
    treasury_shares_missing: "The company's own holding of its shares wasn't found, so the share count may be a little high.",
    net_income_missing: "Net profit wasn't found in the filing.",
    total_equity_missing: "Equity wasn't found in the filing.",
    cash_missing: "Cash wasn't found in the filing, so EV isn't available.",
    summed: "{what} is the sum of several lines in the filing.",
    from_summary: "{what} taken from the filing's five-year summary table.",
    rejected: "A table in the notes didn't match the balance sheet, so it wasn't used.",
    extras: "Some extra figures used only for the adjusted views (such as goodwill or one-off items) aren't in the data yet.",
    not_fetched: "Added recently: its annual report is read at the next data refresh.",
    price_stale: "The price feed failed at the last refresh, so this is the last price we had. Check its date.",
    splits_unknown: "The backup price source doesn't report stock splits; splits known earlier are applied.",
    differs: "{what} doesn't match a second figure in the same filing: treat with care.",
    via_pattern: "{what} mapped from a company-specific XBRL element.",
  },
  ja: {
    operating_income_not_presented: "IFRSの表示上、営業利益を開示していません（総合商社に多い）。そのためEBITDAとEV/EBITDAは算出しません。",
    operating_income_missing: "書類から営業利益が取得できず、EBITDAとEV/EBITDAは算出できません。",
    shares_split_adjusted: "決算期末後の株式分割に合わせて株式数を調整しています。",
    d_and_a_includes_impairment: "減価償却費に減損損失が含まれており（書類上分離されていない）、EBITDAはやや過大です。",
    d_and_a_missing: "減価償却費が取得できず、EBITDAは算出できません。",
    debt_leases_only: "有利子負債はリース負債のみで、借入はほぼありません。",
    debt_missing: "有利子負債が取得できず、EVとEV倍率は算出できません。",
    ev_missing: "企業価値（EV）を算出できませんでした。",
    ev_non_positive: "現金が時価総額と負債の合計を上回るため、EVがゼロ以下となりEV倍率は意味を持ちません。",
    ev_ebitda_outlier: "EV/EBITDAが異常に高い（60倍超）ため注意してください。",
    ev_sales_outlier: "EV/売上高が異常に高い（20倍超）ため注意してください。",
    revenue_from_summary: "売上高は「主要な経営指標等の推移」から取得（損益計算書に単一の売上科目がないため）。",
    revenue_missing: "書類から売上高が取得できませんでした。",
    amendment_used: "訂正報告書の数値を使用しています。",
    price_missing: "前回更新時に株価を取得できませんでした。",
    shares_outstanding_suspicious: "発行済株式数に対して株式数が不自然です。注意してください。",
    debt_zero_for_large_company: "大企業にもかかわらず有利子負債が見つかりません。EVに注意してください。",
    filing_not_found: "直近400日間にEDINET上の有価証券報告書が見つかりませんでした。",
    parse_failed: "書類を読み取れませんでした。",
    operating_income_derived: "書類に営業利益の行がないため、損益計算書の他の行から計算しました。",
    goodwill_amortization_added: "のれん償却は日本基準だけの費用なので、IFRSの会社と比べられるようEBITDAに足し戻しています。",
    goodwill_amortization_not_added: "のれん償却はEBITDAに足し戻していません。書類で減価償却費に含まれているか、区分されていないためです。",
    operating_leases_excluded: "海外のオペレーティング・リースは負債に含めていません。賃料がEBITDAの費用に残っているため、負債にも入れると二重になります。",
    leases_from_note: "貸借対照表に行がないため、リース負債は注記から読み取りました。",
    leases_inside_debt_line: "リース負債は会社の有利子負債の行に含まれ、区分されていません。",
    leases_not_found: "書類にリース負債が見つからず、負債はやや少なめの可能性があります。",
    debt_from_note: "負債の一部は注記から読み取りました。",
    debt_unmapped_line: "貸借対照表に、まだ集計していない負債らしい行があります。EVに注意してください。",
    debt_incomplete: "全体の1%を超える負債の行を分類できなかったため、EVを表示していません。",
    debt_possible_double_count: "ある負債の行が別の行を含んでいる可能性があります。EVに注意してください。",
    debt_alias_skipped: "同じ負債が2つの名前で記載されているため、1回だけ数えています。",
    discontinued_operations_present: "売却または分離した事業がこの期に含まれるため、純利益は残った事業の利益とは異なります。",
    class_shares_present: "社債に近い種類株式も発行しています。株式数ではなくEVに含めています。",
    equity_excludes_class_shares: "種類株主の持分を除いた自己資本を使い、PBRを普通株式どうしで計算しています。",
    short_term_investments_from_note: "短期投資は注記から読み取りました。",
    nci_assumed_zero: "書類に非支配株主持分がないため、ゼロとしています。",
    facts_conflict: "書類の中で同じ項目に異なる値があります。注意してください。",
    parent_only_accounts: "連結ではなく単体の財務諸表です。",
    shares_missing: "株式数が取得できず、時価総額を算出できません。",
    treasury_shares_missing: "自己株式数が取得できず、株式数はやや多めの可能性があります。",
    net_income_missing: "書類から純利益が取得できませんでした。",
    total_equity_missing: "書類から自己資本が取得できませんでした。",
    cash_missing: "書類から現金が取得できず、EVを算出できません。",
    summed: "{what}は書類の複数の行の合計です。",
    from_summary: "{what}は「主要な経営指標等の推移」から取得しました。",
    rejected: "注記の表が貸借対照表と一致しなかったため、使っていません。",
    extras: "調整後の数え方だけに使う追加項目（のれんや一時的な損益など）の一部は、まだデータにありません。",
    not_fetched: "最近追加した企業です。有価証券報告書は次回のデータ更新時に読み込みます。",
    price_stale: "前回の更新時に株価を取得できなかったため、直近に取得した株価を表示しています。日付をご確認ください。",
    splits_unknown: "予備の株価データには株式分割の情報がないため、これまでに確認した分割のみ反映しています。",
    differs: "{what}が同じ書類の別の数値と一致しません。注意してください。",
    via_pattern: "{what}は企業独自のXBRL要素から取得。",
  },
};

const WHAT = {
  en: { revenue: "Revenue", operating_income: "Operating income", d_and_a: "D&A", debt: "Debt", net_income: "Net income",
        total_equity: "Equity", cash: "Cash", shares: "Share count" },
  ja: { revenue: "売上高", operating_income: "営業利益", d_and_a: "減価償却費", debt: "有利子負債", net_income: "当期純利益",
        total_equity: "純資産", cash: "現金", shares: "株式数" },
};

// Flags a casual reader should see next to the numbers.
const NOTE = new Set([
  "operating_income_not_presented", "operating_income_missing", "shares_split_adjusted",
  "d_and_a_includes_impairment", "d_and_a_missing", "debt_leases_only", "debt_missing",
  "ev_non_positive", "ev_ebitda_outlier", "ev_sales_outlier", "amendment_used", "price_missing",
  "shares_outstanding_suspicious", "debt_zero_for_large_company", "filing_not_found", "parse_failed",
  "revenue_missing", "goodwill_amortization_added", "goodwill_amortization_not_added", "operating_leases_excluded",
  "leases_not_found", "debt_unmapped_line", "debt_incomplete", "debt_possible_double_count", "discontinued_operations_present",
  "class_shares_present", "facts_conflict", "parent_only_accounts", "shares_missing", "net_income_missing",
  "total_equity_missing", "cash_missing", "operating_income_derived", "price_stale", "not_fetched",
]);

// Families of flags that share one sentence: suffix -> text key.
const FAMILY = [["_differs_from_summary", "differs"], ["_differs_from_segment_note", "differs"], ["_summed", "summed"], ["_from_summary", "from_summary"], ["_rejected", "rejected"], ["_not_tagged", "extras"], ["_not_in_committed_facts", "extras"]];

function patternWhat(flag) {
  // e.g. revenue_via_pattern, debt_short_term_borrowings_via_pattern
  const base = flag.replace(/_via_pattern$/, "");
  if (base.startsWith("debt_")) return "debt";
  return base;
}

/** Split a company's flags into reader-facing notes and technical notes, as text. */
export function describeFlags(flags, lang = "en") {
  const T = FLAG_TEXT[lang] || FLAG_TEXT.en;
  const W = WHAT[lang] || WHAT.en;
  const set = new Set(flags || []);
  // "not presented" already explains the missing operating income
  if (set.has("operating_income_not_presented")) set.delete("operating_income_missing");
  if (set.has("debt_incomplete")) set.delete("debt_unmapped_line");
  if (set.has("class_shares_present")) set.delete("equity_excludes_class_shares");
  // a missing debt line explains missing EV
  if (set.has("debt_missing")) { set.delete("ev_missing"); set.delete("debt_zero_for_large_company"); }
  const notes = [], tech = [], seenWhat = new Set();
  for (const f of set) {
    if (f.endsWith("_via_pattern")) {
      const w = patternWhat(f);
      if (seenWhat.has(w)) continue;
      seenWhat.add(w);
      tech.push(T.via_pattern.replace("{what}", W[w] || w));
    } else if (!T[f] && FAMILY.some(([end]) => f.endsWith(end))) {
      // one sentence however many figures it is about
      const [end, key] = FAMILY.find(([e]) => f.endsWith(e)), base = f.slice(0, -end.length);
      const line = T[key].replace("{what}", W[base] || base);
      const to = key === "differs" ? notes : tech;
      if (!to.includes(line)) to.push(line);
    } else if (T[f]) {
      (NOTE.has(f) ? notes : tech).push(T[f]);
    } else {
      tech.push(f);
    }
  }
  return { notes, tech };
}

/** The flag that best explains why a given multiple is n/m, as text (or null). */
export function nmFlagReason(flags, multiple, lang = "en") {
  const T = FLAG_TEXT[lang] || FLAG_TEXT.en;
  const set = new Set(flags || []);
  const order = {
    ev_ebitda: ["operating_income_not_presented", "operating_income_missing", "d_and_a_missing", "debt_missing", "debt_incomplete", "cash_missing", "ev_missing", "ev_non_positive", "price_missing"],
    ev_sales: ["revenue_missing", "debt_missing", "debt_incomplete", "cash_missing", "ev_missing", "ev_non_positive", "price_missing"],
    pe: ["price_missing"],
    pb: ["price_missing"],
  }[multiple] || [];
  for (const f of order) if (set.has(f)) return T[f];
  return null;
}
