// Money as the page prints it. The first version's formatter (src/analyze.js) drops the cents
// from 1,000 up, which is fine for an axis and wrong for a transaction: a row of 1,234.56 was
// shown as 1,235, and three rounded KPIs did not subtract. Everything the page prints goes
// through formatMoney() instead, and keeps its cents unless the caller asks otherwise.

export const DEFAULT_CURRENCY = 'EUR';

let currency = DEFAULT_CURRENCY;

/**
 * A currency code read from storage is used only if the selector offers it. Anything else
 * (another site's value, a damaged entry) would make Intl.NumberFormat throw on every figure.
 */
export function validCurrency(code, offered, fallback = DEFAULT_CURRENCY) {
  return typeof code === 'string' && offered.includes(code) ? code : fallback;
}

let wholeYen = false;

/**
 * Yen has no smaller unit. In a ledger whose monthly sums are all whole, whole amounts in yen are
 * printed without ".00"; an amount that does have decimals keeps them, whatever this says.
 */
export function setWholeYen(on) {
  wholeYen = on;
}

/** The currency every later formatMoney() call prints in. The caller validates the code. */
export function setCurrency(code) {
  currency = code;
}

// Building an Intl.NumberFormat is slow next to using one, and a table redraw formats hundreds
// of amounts, so each (currency, style) pair is built once.
const formatters = new Map();
/** @param {string} code  @param {number} digits  @param {'standard' | 'compact'} [notation] */
function formatter(code, digits, notation = 'standard') {
  const key = `${code}/${digits}/${notation}`;
  if (!formatters.has(key)) {
    // "¥" everywhere: outside America and Japan the plain symbol is "JP¥", and a yen ledger is full of it.
    /** @type {Intl.NumberFormatOptions} */
    const options = { style: 'currency', currency: code, notation, currencyDisplay: code === 'JPY' ? 'narrowSymbol' : 'symbol', minimumFractionDigits: digits, maximumFractionDigits: digits };
    formatters.set(key, new Intl.NumberFormat(undefined, options));
  }
  return formatters.get(key);
}

/**
 * amount → "€1,234.56".
 *   'exact'    two decimals, always: a transaction, a sum of transactions, anything a trace can
 *              reproduce. Also in yen: the selector relabels amounts and does not convert them,
 *              so the cents of the file are still there, and one column never mixes ¥2 and ¥12.47.
 *              A ledger in whole yen is the exception: setWholeYen().
 *   'rounded'  an average or an estimate: no cents from 1,000 up.
 *   'whole'    an estimate that would claim too much with cents: a forecast.
 *   'tick'     a value on an axis: without cents when it has none. A scale up to €10 has ticks at
 *              2.50 and 7.50, and "€3" and "€8" beside those lines would be wrong.
 *   'compact'  "€36.22M", where the exact amount has no room and is one step away.
 * @param {number} amount
 * @param {'exact' | 'rounded' | 'whole' | 'tick' | 'compact' | string} [style]
 * @param {string} [code]
 * @returns {string}
 */
export function formatMoney(amount, style = 'exact', code = currency) {
  const value = Number(amount) + 0;   // -0 would print as "-€0.00"
  if (style === 'compact') return formatter(code, 2, 'compact').format(value);
  const without = style === 'whole' || ((style === 'tick' || (wholeYen && code === 'JPY')) && Number.isInteger(value)) || (style === 'rounded' && Math.abs(value) >= 1000);
  const digits = without ? 0 : 2;
  return formatter(code, digits).format(value);
}
