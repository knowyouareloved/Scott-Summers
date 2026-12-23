// Company names, long and short. Short ones label the marks in the charts.

// "Corp." stays: SoftBank Corp. and SoftBank Group are two different companies.
const TAIL_EN = /\s+(Motor|Motors|Holdings|Group|Corporation|International|& Co\.)$/;
const TAIL_JA = /(・?インターナショナルホールディングス|\s*ホールディングス|グループ|自動車|製作所)$/;

export function longName(entry, code, lang) {
  return (lang === "ja" ? entry?.name_ja || entry?.name_en : entry?.name_en || entry?.name_ja) || code;
}

/** "Suzuki Motor" -> "Suzuki". `taken` holds long names that must stay apart ("Mitsubishi ..."). */
export function shortName(entry, code, lang, others = []) {
  const cut = (n) => (lang === "ja" ? n.replace(TAIL_JA, "") : n.replace(TAIL_EN, "")) || n;
  const name = longName(entry, code, lang), short = cut(name);
  const clash = others.some((n) => n !== name && (cut(n) === short || n.startsWith(short)));
  return clash ? name : short;
}
