// Columns: which header is the date, the description and the money.
//
// Two steps, because a header name alone is not enough:
//   mapColumns(headers)            names → candidate columns per role, best first
//   chooseColumns(map, rows, kind) the first rows of the file pick among the candidates
//
// Names. Every header is folded (accents off, lower case, punctuation to spaces) and scored
// per role; the best score wins and ties go to the leftmost column. What the scores encode:
//   - an exact name ("Credit") beats a header that merely contains the word;
//   - money words count as whole words only: "Checkout Ref" and "Routing" hold no "out";
//   - "in" and "out" are money words only as the last word of a header ("Money In",
//     "Paid out"): "Amount in EUR" is an amount, "In Dispute" is nothing;
//   - a header that also says card, number, account, balance, type, date ... is never a money
//     column ("Credit Card", "Card Number", "Value Date", "Outstanding Balance");
//   - "Account Name" is a description only when nothing better exists.
// v1's detectColumns (src/csv.js) takes the first header that contains a keyword, which picks
// "Credit Card" as the credit column and "Value Date" as the amount; tests/ingest.test.js
// shows both answers side by side.
//
// Rows. A well-named column can still be the wrong one: an "Amount" column of words next to
// filled debit/credit columns, a "Memo" that says the same thing on every row, a "Merchant
// Name" that is mostly empty. So the first PROBE_ROWS records are looked at before a money
// column or the description is fixed.
//
// Languages: English and Spanish header names, plus the plain German export
// (Buchungstag;Verwendungszweck;Betrag). Anything else is refused with the headers named.

/** How many data records are looked at before the columns are chosen. */
export const PROBE_ROWS = 32;

const wordSet = list => new Set(list.split('|'));

/** A header or cell reduced to lower-case ASCII words: "Fecha Operación" → "fecha operacion". */
export const fold = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();

// ---- names per role ----------------------------------------------------------------------

const DATE_NAMES = wordSet('date|transaction date|trans date|fecha|fecha operacion|fecha de operacion'
  + '|fecha de la operacion|datum|buchungstag|buchungsdatum|booking date|posting date|posted date'
  + '|date posted|posted|booking');
// The pattern v1 uses, kept so every date header v1 accepts is still accepted.
const DATE_START = /^(transaction\s*)?(date|fecha|datum|posted|booking)/;
const DATE_WORDS = wordSet('date|fecha|datum');

const DESCRIPTION_NAMES = new Map([
  ...scored(6, 'description|descripcion|desc|transaction description|concepto|concept|merchant'
    + '|merchant name|payee|payee name|narrative|verwendungszweck'),
  ...scored(5, 'details|transaction details|detalle|detalles|memo'),
  ...scored(4, 'name'),
]);
const DESCRIPTION_STEM = /^(desc|merchant|payee|concept|detail|narrat|memo)/;
// The pattern v1 uses: the last resort, so a file v1 could map is still mapped.
const DESCRIPTION_ANYWHERE = /(desc|merchant|payee|concept|details|narrative|name|memo)/;
const NOT_A_DESCRIPTION = wordSet('account|acct|card|bank|holder|customer|client|user|branch|file'
  + '|category|type|code|currency|id|number');
// A candidate scoring below this is used only when it is the best one there is; the rows may
// not promote it over a better-named column ("Merchant Category Code" over "Description").
const DESCRIPTION_ALTERNATIVE = 2;

const AMOUNT_WORDS = wordSet('amount|amounts|amt|importe|value|valor|betrag|sum|summe|monto');
const DEBIT_WORDS = wordSet('debit|debits|debito|debitos|withdrawal|withdrawals|withdrawn|outflow'
  + '|cargo|cargos|debe|soll|retiro|retiros|salida|salidas|gasto|gastos|egreso|egresos');
const CREDIT_WORDS = wordSet('credit|credits|credito|creditos|deposit|deposits|inflow|abono|abonos'
  + '|haber|haben|deposito|depositos|entrada|entradas|ingreso|ingresos');
const NOT_MONEY = wordSet('card|number|no|nr|num|id|ref|reference|account|acct|type|tipo|code|limit'
  + '|score|balance|saldo|name|currency|category|rate|status|time');
const NOT_MONEY_ANYWHERE = /card|balance|saldo|number|limit|date/;

const TYPE_NAMES = wordSet('type|tipo|transaction type|trans type|tipo de movimiento|tipo movimiento'
  + '|dr cr|cr dr|debit credit|credit debit|d c|c d|dc|indicator|debit credit indicator'
  + '|credit debit indicator');
// What a cell of the type column may say (folded). Anything else is "does not say".
const TYPE_SAYS_OUT = wordSet('debit|dr|db|d|withdrawal|cargo|debito|out');
const TYPE_SAYS_IN = wordSet('credit|cr|c|deposit|abono|credito|in');

function scored(score, names) { return names.split('|').map(name => [name, score]); }

/** -1 if a cell of the "Type" column says money out, 1 if it says money in, 0 if neither. */
export function typeSign(cell) {
  const said = fold(cell);
  return TYPE_SAYS_OUT.has(said) ? -1 : TYPE_SAYS_IN.has(said) ? 1 : 0;
}

function dateScore(header, folded) {
  if (DATE_NAMES.has(folded)) return 4;
  if (DATE_START.test(folded) || DATE_START.test(header.trim().toLowerCase())) return 3;
  return folded.split(' ').some(word => DATE_WORDS.has(word)) ? 2 : 0;
}

function descriptionScore(header, folded) {
  if (DESCRIPTION_NAMES.has(folded)) return DESCRIPTION_NAMES.get(folded);
  const words = folded.split(' ');
  if (!words.some(word => NOT_A_DESCRIPTION.has(word))) {
    if (words.some(word => DESCRIPTION_STEM.test(word))) return 3;
    if (words.includes('name')) return 2;
  }
  return DESCRIPTION_ANYWHERE.test(header.toLowerCase()) ? 1 : 0;
}

/**
 * { role: 'amount' | 'debit' | 'credit', score } of a header as a money column, or null.
 * The caller has already ruled out date-like headers.
 */
function moneyRole(folded) {
  if (!folded) return null;
  const words = folded.split(' ');
  if (words.some(word => NOT_MONEY.has(word))) return null;
  // "in" and "out" are too common to count anywhere in a header: only as its last word, or
  // when the header is nothing but the pair ("In/Out").
  const last = words[words.length - 1];
  const onlyInOut = words.every(word => word === 'in' || word === 'out');
  const saysOut = last === 'out' || (onlyInOut && words.includes('out'));
  const saysIn = last === 'in' || (onlyInOut && words.includes('in'));
  const debit = saysOut || words.some(word => DEBIT_WORDS.has(word));
  const credit = saysIn || words.some(word => CREDIT_WORDS.has(word));
  const score = words.length === 1 ? 4 : 3;
  if (debit && credit) return { role: 'amount', score: 2 };   // "Debit/Credit": one column, both ways
  if (debit) return { role: 'debit', score };                 // "Debit Amount" is a debit column
  if (credit) return { role: 'credit', score };
  if (words.some(word => AMOUNT_WORDS.has(word))) return { role: 'amount', score };
  if (NOT_MONEY_ANYWHERE.test(folded)) return null;
  if (/debit|withdraw|cargo/.test(folded)) return { role: 'debit', score: 1 };   // "Withdrawals2026"
  if (/credit|deposit|abono/.test(folded)) return { role: 'credit', score: 1 };
  if (/^(amount|importe|betrag)/.test(folded)) return { role: 'amount', score: 1 };
  return null;
}

/**
 * Header cells → the columns a statement needs:
 *   { date, description, descriptions: number[],
 *     amount: number[], debit: number[], credit: number[], type }
 * date is a column index. description is the best-named description column and descriptions
 * the candidates, best first (description itself, then every other header that names a
 * description outright). amount, debit and credit are candidate lists, best first. The lists
 * exist because the rows get a say before one column is chosen (chooseColumns). type is the
 * index of a "Type"/"Tipo" column or -1. Throws when a role has no column at all; the three
 * messages are the ones v1 shows.
 */
export function mapColumns(headers) {
  const names = headers.map(header => String(header));
  const folded = names.map(fold);
  const scoresOf = (score, taken) => names
    .map((name, column) => ({ column, score: taken.includes(column) ? 0 : score(name, folded[column]) }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.column - b.column);

  const dates = scoresOf(dateScore, []);
  if (!dates.length) throw new Error('Could not find a date column. Expected a header like "Date".');
  const date = dates[0].column;

  const described = scoresOf(descriptionScore, [date]);
  if (!described.length) {
    throw new Error('Could not find a description column (e.g. "Description", "Merchant").');
  }
  const description = described[0].column;
  const descriptions = described
    .filter((entry, rank) => rank === 0 || entry.score >= DESCRIPTION_ALTERNATIVE)
    .map(entry => entry.column);

  const taken = [date, description];
  const moneyScore = role => (name, foldedName) => {
    if (dateScore(name, foldedName) > 0) return 0;            // a date-like header is never money
    const money = moneyRole(foldedName);
    return money && money.role === role ? money.score : 0;
  };
  const columnsOf = role => scoresOf(moneyScore(role), taken).map(entry => entry.column);
  const amount = columnsOf('amount'), debit = columnsOf('debit'), credit = columnsOf('credit');
  if (!amount.length && !debit.length && !credit.length) {
    throw new Error('Could not find an amount column (e.g. "Amount", or "Debit"/"Credit").');
  }
  const types = scoresOf((name, foldedName) => (TYPE_NAMES.has(foldedName) ? 1 : 0), taken);
  return { date, description, descriptions, amount, debit, credit, type: types.length ? types[0].column : -1 };
}

// ---- the rows' say -------------------------------------------------------------------------

/** Among candidate columns, the first one with the highest quality, and that quality (-1: none). */
function bestOf(candidates, quality, except = -1) {
  let column = -1, top = -1;
  for (const candidate of candidates) {
    if (candidate === except) continue;
    const q = quality(candidate);
    if (q > top) { top = q; column = candidate; }
  }
  return { column, quality: top };
}

/**
 * Choose the columns to read, given the header map and the first records of the file.
 *   rows      arrays of cells, only records with the header's column count
 *   cellKind  cell → 1 if it reads as an amount, 0 if it is empty, -1 if it is something else
 * Returns { columns: { date, description, amount, debit, credit, type }, doubtful: number[] }.
 * Either `amount` is a column and debit/credit are -1, or the other way round (one of debit
 * and credit may then be -1 too). `doubtful` lists chosen money columns whose cells are
 * mostly not amounts: nothing better was on offer, and the caller should say so.
 *
 * Money. A candidate is good if it holds amounts, unknown if it is empty so far, and bad if
 * most of its cells are not amounts. A good "Amount" column wins, as in v1; otherwise the
 * debit/credit columns are used if they look better than it.
 *
 * Description. The best-named candidate that the rows do not speak against: a column that
 * varies and is filled on at least half the rows beats one that says the same thing on every
 * row (a constant "Memo"), which beats an empty one. With a single row nothing can vary, so
 * the best-named column that is not empty is kept.
 */
export function chooseColumns(map, rows, cellKind) {
  const moneyQuality = column => {
    let good = 0, bad = 0;
    for (const cells of rows) {
      const kind = cellKind(cells[column]);
      if (kind === 1) good++; else if (kind === -1) bad++;
    }
    return bad > good ? 0 : good > 0 ? 2 : 1;
  };
  const amount = bestOf(map.amount, moneyQuality);
  const debit = bestOf(map.debit, moneyQuality);
  const credit = bestOf(map.credit, moneyQuality, debit.column);
  const amountIsGood = amount.quality === 2;
  const nothingBetter = Math.max(debit.quality, credit.quality) <= amount.quality;
  const single = amount.column !== -1 && (amountIsGood || nothingBetter);

  const money = single ? [amount] : [debit, credit];
  const doubtful = money.filter(m => m.column !== -1 && m.quality === 0).map(m => m.column);
  const type = single ? map.type : -1;

  const used = [map.date, type, ...money.map(m => m.column)];
  const descriptionQuality = column => {
    const values = new Set();
    let filled = 0;
    for (const cells of rows) {
      const value = cells[column].trim();
      if (value) { filled++; values.add(value); }
    }
    if (values.size >= 2 && filled * 2 >= rows.length) return 2;
    return filled > 0 ? 1 : 0;
  };
  const candidates = (map.descriptions ?? [map.description]).filter(column => !used.includes(column));
  const described = bestOf(candidates, descriptionQuality);
  const description = described.column === -1 ? map.description : described.column;

  const columns = single
    ? { date: map.date, description, amount: amount.column, debit: -1, credit: -1, type }
    : { date: map.date, description, amount: -1, debit: debit.column, credit: credit.column, type };
  return { columns, doubtful };
}
