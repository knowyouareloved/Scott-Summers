// Batch: the ledger's columns plus the derived ones every kernel reads.
// Categorisation runs once per distinct description (the dictionary), then fans out to
// rows by code, so its cost follows the number of distinct strings, not the number of rows.
import { CATEGORIES, CATEGORY_NAMES, merchantKey } from '../categorize.js';
import { daysFromCivil, civilFromDay, isoDay, isoMonth } from './calendar.js';

const CODE = new Map(CATEGORY_NAMES.map((name, i) => [name, i]));
const INCOME = /** @type {number} */ (CODE.get('Income'));
const OTHER = /** @type {number} */ (CODE.get('Other'));

/** Category name → code into CATEGORY_NAMES, or -1 for anything that is not a category. */
export const categoryCode = name => CODE.get(name) ?? -1;

// One regex per category instead of keywords.some(includes): same answer, one pass per text.
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const KEYWORD_RE = CATEGORY_NAMES.map(name => {
  const { keywords } = CATEGORIES[name];
  return keywords.length ? new RegExp(keywords.map(escapeRe).join('|')) : null;
});

/** In learnedOfDesc: this description's category does not come from learning. */
export const NOT_LEARNED = 255;

// ---- overrides ----

/**
 * The category code an override map gives a merchant, or -1.
 * Only own entries naming a real category count. (v1 reads overrides[key] straight off a
 * plain object, so a merchant called "constructor" picks up Object.prototype.constructor
 * as its category; that is a v1 bug the engine does not reproduce.)
 */
function overrideCode(overrides, merchant) {
  return overrides && Object.hasOwn(overrides, merchant) ? categoryCode(overrides[merchant]) : -1;
}

/** The code an override to `category` sets: the category's code, or -1 for null or '', which
 * @param {string | null | undefined} category
 * @returns {number}
 *  lift the override. Throws for a name that is not a category. */
export function overrideTarget(category) {
  if (category == null || category === '') return -1;
  const code = categoryCode(category);
  if (code === -1) throw new Error(`Unknown category "${category}".`);
  return code;
}

/**
 * Keep only the entries of an override map the engine will honour.
 * @param {unknown} overrides
 * @returns {import('./types.js').Overrides}
 */
export function cleanOverrides(overrides) {
  const out = {};
  if (!overrides || typeof overrides !== 'object') return out;
  for (const merchant of Object.keys(overrides)) {
    if (categoryCode(overrides[merchant]) !== -1) out[merchant] = overrides[merchant];
  }
  return out;
}

/**
 * Copy the rule or override codes of one description into the effective per-description columns.
 * @param {import('./types.js').Batch} batch
 * @param {number} d
 * @param {number} code
 */
function setDescCodes(batch, d, code) {
  if (code === -1) {
    batch.catNegOfDesc[d] = batch.ruleNegOfDesc[d];
    batch.catPosOfDesc[d] = batch.rulePosOfDesc[d];
    batch.catZeroOfDesc[d] = batch.ruleZeroOfDesc[d];
  } else {
    batch.catNegOfDesc[d] = batch.catPosOfDesc[d] = batch.catZeroOfDesc[d] = code;
  }
}

/**
 * Fan the per-description codes out to the row column; `only` limits it to one merchant.
 * @param {import('./types.js').Batch} batch
 * @param {number} [only]
 */
function fanOut(batch, only = -1) {
  const { n, cents, desc, merchant, cat, catNegOfDesc, catPosOfDesc, catZeroOfDesc } = batch;
  for (let i = 0; i < n; i++) {
    if (only !== -1 && merchant[i] !== only) continue;
    const c = cents[i], d = desc[i];
    cat[i] = c < 0 ? catNegOfDesc[d] : c > 0 ? catPosOfDesc[d] : catZeroOfDesc[d];
  }
}

/** Did learning, and not the word list or a correction, give this description's money out its category? */
const isLearned = (batch, d) => batch.learnedOfDesc[d] !== NOT_LEARNED;

/**
 * How much of the batch learning has filed: { merchants, rows }.
 * @param {import('./types.js').Batch} batch
 * @returns {{ merchants: number, rows: number }}
 */
export function countLearned(batch) {
  const seen = new Uint8Array(batch.merchants.length);
  let merchants = 0, rows = 0;
  for (let i = 0; i < batch.n; i++) {
    if (batch.cents[i] >= 0 || !isLearned(batch, batch.desc[i])) continue;
    rows++;
    if (!seen[batch.merchant[i]]) { seen[batch.merchant[i]] = 1; merchants++; }
  }
  return { merchants, rows };
}

// ---- build ----

// Longest description prefix handed to merchantKey (see buildBatch).
const KEY_INPUT_MAX = 512;

/**
 * ledger (+ overrides: merchant → category) → batch.
 * Equals categorize()/merchantKey() from src/categorize.js row for row:
 *   override wins; else the first category whose keyword appears (Income only for money
 *   in); else Income for money in and Other for money out.
 * @param {import('./types.js').Ledger} ledger
 * @param {import('./types.js').Overrides} [overrides]
 * @returns {import('./types.js').Batch}
 */
export function buildBatch(ledger, overrides = {}) {
  const { n, day, cents, desc, dict, src, line } = ledger;
  const nd = dict.length;

  // 1. Once per distinct description: merchant key + the category the keyword rules give
  //    for each sign. The rule codes are kept so an override can be lifted again later
  //    without touching a string.
  const merchantOfDesc = new Uint32Array(nd);
  const ruleNegOfDesc = new Uint8Array(nd), rulePosOfDesc = new Uint8Array(nd), ruleZeroOfDesc = new Uint8Array(nd);
  const merchants = [], merchantIndex = new Map();
  for (let d = 0; d < nd; d++) {
    const description = dict[d];
    // merchantKey keeps at most three words, but one of its regexes is quadratic on a long
    // run of digits, so a hostile megabyte-long cell could hang the worker. Past KEY_INPUT_MAX
    // characters only the head is given to it (v1 has no such cap; pinned by a test).
    const key = merchantKey(description.length > KEY_INPUT_MAX ? description.slice(0, KEY_INPUT_MAX) : description);
    let m = merchantIndex.get(key);
    if (m === undefined) { m = merchants.length; merchants.push(key); merchantIndex.set(key, m); }
    merchantOfDesc[d] = m;

    const text = ` ${description.toLowerCase()} `;
    let first = -1;                                   // first non-Income category that matches
    for (let k = 0; k < KEYWORD_RE.length; k++) {
      if (k !== INCOME && KEYWORD_RE[k]?.test(text)) { first = k; break; }
    }
    const income = KEYWORD_RE[INCOME]?.test(text) ?? false;     // Income is first in the list, so it wins when allowed
    ruleNegOfDesc[d] = first === -1 ? OTHER : first;
    rulePosOfDesc[d] = income || first === -1 ? INCOME : first;
    ruleZeroOfDesc[d] = income ? INCOME : first === -1 ? OTHER : first;
  }

  // 2. Month partitions: the ledger is sorted by day, so a month is a contiguous row range.
  const months = [], starts = [];
  let nextMonthDay = -Infinity;
  for (let i = 0; i < n; i++) {
    const d = day[i];
    if (i && d < day[i - 1]) throw new Error('buildBatch: the ledger must be sorted by day.');
    if (d < nextMonthDay) continue;
    const [year, month] = civilFromDay(d);
    months.push(isoMonth(d));
    starts.push(i);
    nextMonthDay = month === 12 ? daysFromCivil(year + 1, 1, 1) : daysFromCivil(year, month + 1, 1);
  }
  starts.push(n);

  const batch = {
    n, day, cents, desc, dict, src, line,
    fileNames: (ledger.files ?? []).map(f => f.name),
    merchantOfDesc, merchants, merchantIndex,
    catPosOfDesc: new Uint8Array(nd), catNegOfDesc: new Uint8Array(nd), catZeroOfDesc: new Uint8Array(nd),
    ruleNegOfDesc, rulePosOfDesc, ruleZeroOfDesc,
    learnedOfDesc: new Uint8Array(nd).fill(NOT_LEARNED),   // see applyOverrides
    cat: new Uint8Array(n),
    merchant: new Uint32Array(n),
    months,
    monthStart: Uint32Array.from(starts),
  };

  // 3. Overrides per description, then one fan-out to the rows.
  for (let d = 0; d < nd; d++) setDescCodes(batch, d, overrideCode(overrides, merchants[merchantOfDesc[d]]));
  for (let i = 0; i < n; i++) batch.merchant[i] = merchantOfDesc[desc[i]];
  fanOut(batch);
  return batch;
}

/**
 * Re-categorise one merchant in place. No string work: the merchant key of every
 * description is already a code, so this rewrites the matching per-description codes and
 * the rows that carry that merchant. A category that is null/'' lifts the override.
 * Returns the same batch.
 * @param {import('./types.js').Batch} batch
 * @param {string} merchant
 * @param {string | null} category
 * @returns {import('./types.js').Batch}
 */
export function applyOverride(batch, merchant, category) {
  const code = overrideTarget(category);
  const m = batch.merchantIndex.get(merchant);
  if (m === undefined) return batch;                    // merchant not in this ledger: nothing to rewrite
  const { merchantOfDesc } = batch;
  for (let d = 0; d < merchantOfDesc.length; d++) {
    if (merchantOfDesc[d] === m) setDescCodes(batch, d, code);
  }
  fanOut(batch, m);
  return batch;
}

/**
 * Replace the whole override map in place (same no-strings rule as applyOverride), and with it
 * what learning adds: `learnedOfDesc` (learn.js) holds a category code or NOT_LEARNED per
 * description, or is null when nothing is learned. A learned category is for money out only,
 * where the word list has to guess too; an override beats it.
 * @param {import('./types.js').Batch} batch
 * @param {import('./types.js').Overrides} overrides
 * @param {Uint8Array | null} [learnedOfDesc]
 * @returns {import('./types.js').Batch}
 */
export function applyOverrides(batch, overrides, learnedOfDesc = null) {
  const { merchantOfDesc, merchants } = batch;
  const codeOfMerchant = new Int16Array(merchants.length);
  for (let m = 0; m < merchants.length; m++) codeOfMerchant[m] = overrideCode(overrides, merchants[m]);
  if (learnedOfDesc) batch.learnedOfDesc.set(learnedOfDesc); else batch.learnedOfDesc.fill(NOT_LEARNED);
  for (let d = 0; d < merchantOfDesc.length; d++) {
    const code = codeOfMerchant[merchantOfDesc[d]];
    setDescCodes(batch, d, code);
    if (code !== -1) batch.learnedOfDesc[d] = NOT_LEARNED;
    else if (isLearned(batch, d)) batch.catNegOfDesc[d] = batch.learnedOfDesc[d];
  }
  fanOut(batch);
  return batch;
}

// ---- rows out ----

/**
 * v1-shaped row objects { date, description, amount, merchant, category } plus lineage
 * { id, file, line }, and `learned: true` on the rows whose category was learned from the
 * user's corrections (the key is absent on every other row). Without ids: every row, in ledger order. This is the only place
 * the engine materialises row objects, and it is meant for one page at a time.
 * @param {import('./types.js').Batch} batch
 * @param {ArrayLike<number>} [ids]
 * @returns {import('./types.js').Row[]}
 */
export function toRows(batch, ids) {
  const { day, cents, desc, dict, merchant, merchants, cat, src, line, fileNames } = batch;
  const count = ids ? ids.length : batch.n;
  const rows = new Array(count);
  let lastDay = NaN, lastDate = '';
  for (let k = 0; k < count; k++) {
    const i = ids ? ids[k] : k;
    if (day[i] !== lastDay) { lastDay = day[i]; lastDate = isoDay(lastDay); }
    rows[k] = {
      date: lastDate,
      description: dict[desc[i]],
      amount: cents[i] / 100,
      merchant: merchants[merchant[i]],
      category: CATEGORY_NAMES[cat[i]],
      id: i,
      file: fileNames[src[i]] ?? '',
      line: line[i],
    };
    if (cents[i] < 0 && isLearned(batch, desc[i])) rows[k].learned = true;
  }
  return rows;
}

/**
 * Bytes held by the batch's typed-array columns (dictionary strings are not counted).
 * @param {import('./types.js').Batch} batch
 * @returns {number}
 */
export function columnBytes(batch) {
  let bytes = 0;
  for (const value of Object.values(batch)) if (ArrayBuffer.isView(value)) bytes += value.byteLength;
  return bytes;
}
