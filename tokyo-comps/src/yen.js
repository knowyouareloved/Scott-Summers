import { isNum } from "./valuation.js";

/** Yen to three figures: a range that narrows from ¥4.3tn–¥4.6tn to ¥4.41tn–¥4.47tn must not print as one number twice. */
export function yen(v, lang) {
  if (!isNum(v)) return "—";
  const a = Math.abs(v), sign = v < 0 ? "−" : "", [unit, en, ja] = a >= 999.5e9 ? [1e12, "tn", "兆円"] : lang === "ja" ? [1e8, "", "億円"] : a >= 999.5e6 ? [1e9, "bn", ""] : [1e6, "m", ""];
  const n = a / unit, text = n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(n >= 10 ? 1 : 2);
  return lang === "ja" ? `${sign}${text}${ja}` : `${sign}¥${text}${en}`;
}
