// Forecast maths for the page. Pure functions: no DOM, no fetch.
//
// Two separate things live here.
//
// 1. The reverse reading (works from comps.json alone). A share price is a bet
//    on future returns on equity. Instead of guessing them and calling the
//    result a value, start from the price and ask what it takes for granted.
//    Residual income with a return on equity that fades towards a long-run
//    level L, leaving a share phi of the gap each year, gives
//
//      P/B = (L - g) / (r - g)  +  phi (ROE - L) / (1 + r - phi (1 + g))
//
//    r = yearly return shareholders require, g = growth of book value.
//    It is linear in L, so it can be solved for L. Derivation in
//    docs/FORECASTS.md; same code in Python: research/forecast/required.py.
//
// 2. Reading data/forecast.json, which exists only once the pipeline has
//    several years of history. Every function takes null and says "nothing".

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** Starting points for the sliders. Conventions, not estimates: the reader is
 *  meant to change them. */
export const DEFAULTS = Object.freeze({ r: 0.08, g: 0.01, phi: 0.6 });
export const LIMITS = Object.freeze({
  r: { min: 0.03, max: 0.15, step: 0.005 },
  g: { min: -0.02, max: 0.04, step: 0.005 },
  phi: { min: 0, max: 0.95, step: 0.05 },
});
const MIN_SPREAD = 0.01; // r - g below one point: the sum of a near-perpetuity explodes

/** Years until half of today's gap to the long-run level is gone. */
export function halfLife(phi) {
  if (!isNum(phi) || phi >= 1) return Infinity;
  return phi <= 0 ? 0 : Math.log(0.5) / Math.log(phi);
}

/** Return on equity in years 0..years when it fades from roe to level. */
export function fadePath(roe, level, phi, years = 10) {
  return Array.from({ length: years + 1 }, (_, t) => ({ year: t, value: level + phi ** t * (roe - level) }));
}

const usableRates = (r, g, phi) => isNum(r) && isNum(g) && isNum(phi) && 1 + g > 0 && r - g >= MIN_SPREAD - 1e-12 && phi > -1 && phi < 1;

/** P/B that a fade path adds up to. roe and level are on opening equity. */
export function pbOfFade(roe, level, { r, g, phi }) {
  if (!usableRates(r, g, phi)) return null;
  return (level - g) / (r - g) + (phi * (roe - level)) / (1 + r - phi * (1 + g));
}

/** The long-run level at which pbOfFade gives back `pb`. */
export function requiredLevel(pb, roe, { r, g, phi }) {
  if (!usableRates(r, g, phi)) return null;
  const longRun = 1 / (r - g), gap = phi / (1 + r - phi * (1 + g));
  return (pb + g * longRun - gap * roe) / (longRun - gap);
}

/** Which long-run return on equity does today's price take for granted?
 *
 *  company   a record of comps.json
 *  options   {r, g, phi}; anything left out comes from DEFAULTS. Pass
 *            `forecast` to use the persistence estimated from the companies'
 *            own history once there is one.
 *
 *  roeNow and roeRequired are both profit over year-end equity, in fractions.
 *  range shows how far the answer moves when r or g is one point lower or
 *  higher and phi anywhere from 0.3 to 0.9: the assumptions matter more than
 *  the maths. */
export function requiredReturn(company, options = {}) {
  const phiData = options.forecast?.variables?.roe?.parameters?.phi?.p50;
  const assumptions = {
    r: options.r ?? DEFAULTS.r,
    g: options.g ?? DEFAULTS.g,
    phi: options.phi ?? (isNum(phiData) ? Math.min(phiData, LIMITS.phi.max) : DEFAULTS.phi),
  };
  assumptions.phiSource = options.phi != null ? "chosen" : isNum(phiData) ? "estimated" : "assumed";
  const f = company?.financials ?? {}, pb = company?.multiples?.pb;
  const roeNow = isNum(f.net_income) && isNum(f.total_equity) && f.total_equity > 0 ? f.net_income / f.total_equity : null;
  const out = { usable: false, reason: null, pb: isNum(pb) ? pb : null, roeNow, roeRequired: null, range: null, assumptions, caveats: [] };
  if (!usableRates(assumptions.r, assumptions.g, assumptions.phi)) return { ...out, reason: "rates" };
  if (!isNum(pb) || pb <= 0) return { ...out, reason: "no_pb" };
  if (roeNow === null) return { ...out, reason: "no_roe" };

  const solve = (a) => {
    const level = requiredLevel(pb, roeNow * (1 + a.g), a);
    return level === null ? null : level / (1 + a.g);
  };
  const corners = [];
  // one assumption moves at a time, phi with each of them
  for (const [dr, dg] of [[0, 0], [-0.01, 0], [0.01, 0], [0, -0.01], [0, 0.01]]) for (const phi of [0.3, assumptions.phi, 0.9]) {
    const v = solve({ r: assumptions.r + dr, g: assumptions.g + dg, phi });
    if (v !== null) corners.push(v);
  }
  out.usable = true;
  out.roeRequired = solve(assumptions);
  out.range = { low: Math.min(...corners), high: Math.max(...corners) };
  if ((company.flags ?? []).includes("discontinued_operations_present")) out.caveats.push("discontinued");
  if (roeNow < 0) out.caveats.push("loss_year");
  if (pb > 3) out.caveats.push("fast_growth");
  return out;
}

const pct = (v, digits = 1) => `${(Math.abs(v) < 0.05 / 100 && digits === 1 ? 0 : v * 100).toFixed(digits)}%`;
const REASONS = {
  rates: { en: "The return shareholders require has to be at least one point above growth.", ja: "株主が求める収益率は、成長率を1ポイント以上上回る必要があります。" },
  no_pb: { en: "No price-to-book ratio for this company, so there is nothing to read backwards.", ja: "PBRを計算できないため、逆算できません。" },
  no_roe: { en: "Profit or shareholders' equity is missing, so there is nothing to compare with.", ja: "純利益または自己資本のデータがないため、逆算できません。" },
};
const CAVEATS = {
  discontinued: { en: "The latest profit includes a business that was sold or spun off.", ja: "直近の純利益には、売却・分離した事業の損益が含まれます。" },
  loss_year: { en: "The latest year was a loss, so the starting point says little about a normal year.", ja: "直近は赤字のため、平常時の収益力を表す出発点とは言えません。" },
  fast_growth: { en: "A price this far above book value usually rests on many years of fast growth, which one steady growth rate cannot show, so read the number loosely.", ja: "PBRがこれだけ高い場合、株価は長年の高成長を前提にしていることが多く、一定の成長率では表しきれません。数字は目安としてご覧ください。" },
};

/** The reading in a few plain sentences. */
export function requiredReturnText(result, lang, name) {
  const ja = lang === "ja", pick = (t) => t[ja ? "ja" : "en"];
  if (!result.usable) return pick(REASONS[result.reason]);
  const { r, g, phi, phiSource } = result.assumptions;
  const parts = ja
    ? [`${name}のPBRは${result.pb.toFixed(2)}倍です。`,
      `株主が年${pct(r)}の収益率を求め、自己資本が年${pct(g)}ずつ増えると置くと、この株価に見合うのは、ROEが長期的に${pct(result.roeRequired)}前後で落ち着く場合です。`,
      `直近のROEは${pct(result.roeNow)}でした。`,
      `長期水準との差は毎年${Math.round(phi * 100)}%が翌年に残ると${phiSource === "estimated" ? "推定" : "仮定"}しています。`,
      `要求収益率か成長率を上下1ポイント、差の残り方を30〜90%の間で動かすと、答えは${pct(result.range.low)}〜${pct(result.range.high)}の幅で変わります。`,
      "株価が前提としている水準の逆算であり、予想でも評価でもありません。"]
    : [`${name} trades at ${result.pb.toFixed(2)} times book value.`,
      `If shareholders require ${pct(r)} a year and book value grows ${pct(g)} a year, that price adds up when return on equity settles at about ${pct(result.roeRequired)} in the long run.`,
      `In the latest year it was ${pct(result.roeNow)}.`,
      `${phiSource === "estimated" ? "Estimated from past reports" : "Assumed"}: ${Math.round(phi * 100)}% of the gap to the long run is still there a year later.`,
      `Move the required return or the growth rate one point either way, and that share between 30% and 90%, and the answer runs from ${pct(result.range.low)} to ${pct(result.range.high)}.`,
      "This is what the price takes for granted, not a forecast and not a judgement."];
  return [...parts, ...result.caveats.map((c) => pick(CAVEATS[c]))].join(ja ? "" : " ");
}

// -- data/forecast.json --------------------------------------------------------

export const MEASURES = Object.freeze({
  roe: { en: "Return on equity", ja: "ROE（自己資本利益率）" },
  net_margin: { en: "Net margin", ja: "純利益率" },
  sales_growth: { en: "Sales growth", ja: "売上成長率" },
  equity_growth: { en: "Growth of shareholders' equity", ja: "自己資本の成長率" },
});

/** Is there a forecast file with something in it? */
export function hasForecast(forecast) {
  return Boolean(forecast?.schema === 1 && forecast.companies && Object.keys(forecast.companies).length);
}

/** Past values and the fan of one measure, ready to draw, or null.
 *  {history: [{year, value}], fan: [{year, p5, p10, p25, p50, p75, p90, p95}], longRun: {p10, p50, p90}} */
export function fanFor(forecast, code, measure) {
  const m = hasForecast(forecast) ? forecast.companies[code]?.[measure] : null;
  if (!m?.history?.length || !m?.fan?.length) return null;
  return { history: m.history, fan: m.fan, longRun: m.long_run ?? null };
}

/** How the fade model did in the backtest against "nothing changes", in words. */
export function accuracyText(forecast, measure, lang) {
  const ja = lang === "ja", e = hasForecast(forecast) ? forecast.variables?.[measure]?.evaluation : null;
  if (!e?.methods?.fade) return ja ? "過去の年度がまだ足りず、予測の精度は検証できていません。" : "There aren't enough past years yet to test these forecasts.";
  const f = e.methods.fade, inside = Math.round(f.coverage["80"] * 100), points = Math.round(Math.abs(f.skill) * 100);
  const years = e.forecast_years;
  const headline = {
    better: ja ? `「前年と同じ」とするだけの予測より、誤差が${points}%小さくなりました。` : `In the backtest its error was ${points}% smaller than simply assuming no change.`,
    worse: ja ? `「前年と同じ」とするだけの予測より、誤差が${points}%大きくなりました。` : `In the backtest its error was ${points}% larger than simply assuming no change.`,
    no_clear_difference: ja ? "「前年と同じ」とするだけの予測と、はっきりした差はありませんでした。" : "In the backtest it did not clearly do better or worse than simply assuming no change.",
  }[f.verdict];
  const rest = ja
    ? [`80%の範囲に実際の値が入ったのは${inside}%です（${e.companies}社、${e.forecasts}件）。`,
      `ただし検証できたのは${years}年分だけです。同じ年の景気や円相場は全社に共通なので、社数が多くても確かさはあまり増えません。`]
    : [`The 80% range held the outcome ${inside}% of the time (${e.forecasts} forecasts, ${e.companies} companies).`,
      `That is a test on only ${years} ${years === 1 ? "year" : "years"}. All companies lived through the same economy and the same yen, so many companies do not make up for few years.`];
  return [headline, ...rest].join(ja ? "" : " ");
}
