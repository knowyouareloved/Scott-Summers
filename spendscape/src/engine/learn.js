// Learning from corrections: a merchant the word list does not know is filed like the
// corrected merchants whose names it resembles. Trained in the tab, on nothing but the
// categories the user has corrected; with no corrections there is nothing here to run.
//
//   description ─learnWords→ words ─┐
//   corrections (merchant → category) ─train→ model ─predict→ { category, score } or nothing
//
// The method is nearest neighbours over words. Every word weighs by how rare it is in the
// ledger. The likeness of a description to a correction is the squared cosine between their
// weighted words: 1 when they say the same, 0 when they share no word. A correction of
// likeness 0.8 counts as an 80% reason for its category; reasons for one category add up the
// way independent chances do, 1 - (1 - a)(1 - b), and reasons for other categories count
// against it. A guess is used from THRESHOLD up. A name that shares nothing with a
// correction gets no guess, so not knowing is the normal case and not a special one.
// docs/DESIGN.md, section 10, has the methods this was measured against and how the
// threshold was chosen; `npm run bench:learn` repeats it.
//
// Everything here is a pure function of the set of corrections and the set of descriptions,
// and corrections are gone through in the order of their merchant keys, so neither the order
// of imports nor the order of corrections can change a category. What is learned is never
// stored: it is derived again from the corrections.
import { CATEGORY_NAMES } from '../categorize.js';
import { categoryCode, NOT_LEARNED } from './batch.js';

const K = CATEGORY_NAMES.length;
const INCOME = categoryCode('Income');

/** The lowest score a guess is used at. Chosen on the benchmark's 'dev' worlds:
 *  `npm run bench:learn -- --calibrate`. */
export const THRESHOLD = 0.66;
/** One correction, however exact the match, is never a certainty: people slip. */
const LIKENESS_MAX = 0.99;
/** Rarity is reckoned as if the ledger had at least this many texts: in a ledger of three
 *  merchants every word is common, and none of them would weigh anything. */
const TEXTS_MIN = 100;

// ---------- words ----------

const INPUT_MAX = 256, WORDS_MAX = 8;
// Said by banks and card processors about every payment, so it says nothing about any of them.
// Company forms (sl, ltd) are kept: they are common, so they weigh little, and they help to
// tell "Oliver Ltd" from "Oliver Bakery".
const BOILERPLATE = new Set((
  'card payment purchase pos compra compras pago pagos tarjeta tarj debit credit contactless ref txn '
  + 'transaction direct transfer transferencia recibo adeudo cargo operacion online www http https com net org io eu '
  + 'es esp gb gbr uk us usa fr de pt '
  + 'jan feb mar apr may jun jul aug sep oct nov dec ene abr ago dic '
  + 'to on at in from the of and for a el la los las un una del al en con por para y e '
  + 'sq sumup zettle iz izettle paypal pp stripe tst sp').split(' '));
// The towns most statements in Spain and Britain mention. A smaller town is only a word that
// turns up beside many merchants; these are frequent enough to be worth knowing in advance.
const TOWNS = new Set((
  'madrid barcelona valencia sevilla zaragoza malaga murcia palma bilbao alicante cordoba valladolid vigo gijon '
  + 'granada oviedo santander salamanca burgos leon cadiz toledo logrono london birmingham manchester glasgow '
  + 'liverpool leeds sheffield edinburgh bristol cardiff leicester nottingham newcastle southampton brighton '
  + 'oxford cambridge york').split(' '));

/**
 * The words of a description that could say what kind of merchant it is, in order, each once:
 * "SQ *PELUQUERÍA ANA 4821 MADRID" → ['peluqueria', 'ana']. Unlike merchantKey(), which the
 * corrections are stored under, this keeps the text after a processor's asterisk.
 */
export function learnWords(description) {
  const text = description.slice(0, INPUT_MAX).toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').normalize('NFC')
    .replace(/([a-z])&(?=[a-z])/g, '$1');               // b&q, h&m: one word
  const words = [];
  for (const word of text.split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 2 || /\p{N}/u.test(word) || /^x+$/.test(word)) continue;
    if (BOILERPLATE.has(word) || TOWNS.has(word) || words.includes(word)) continue;
    words.push(word);
    if (words.length === WORDS_MAX) break;
  }
  return words;
}

/**
 * A description cut where the words in `marked` stand in it, as [{ text, hit }]: what the page
 * highlights. The texts put together are the description, untouched.
 */
export function markWords(description, marked) {
  const pieces = [], wanted = new Set(marked);
  let from = 0;
  for (const { 0: run, index } of description.slice(0, INPUT_MAX).matchAll(/[\p{L}\p{M}\p{N}&'’]+/gu)) {
    if (!wanted.has(learnWords(run)[0])) continue;
    if (index > from) pieces.push({ text: description.slice(from, index), hit: false });
    pieces.push({ text: run, hit: true });
    from = index + run.length;
  }
  if (from < description.length || !pieces.length) pieces.push({ text: description.slice(from), hit: false });
  return pieces;
}

// ---------- the ledger's side ----------

/**
 * The distinct word lists of a dictionary of descriptions. "CONSUM 4521 GIJON" and "CONSUM
 * 7702 GIJON" are one text, so everything after this runs once per text and not per row.
 * Returns { texts: [[word, …]], textOfDesc, frequency: word → number of texts it is in }.
 */
export function readTexts(dict) {
  const texts = [], index = new Map(), frequency = new Map();
  const textOfDesc = new Uint32Array(dict.length);
  for (let d = 0; d < dict.length; d++) {
    const words = learnWords(dict[d]), key = words.join(' ');
    let t = index.get(key);
    if (t === undefined) {
      t = texts.length;
      index.set(key, t);
      texts.push(words);
      for (const word of words) frequency.set(word, (frequency.get(word) ?? 0) + 1);
    }
    textOfDesc[d] = t;
  }
  return { texts, textOfDesc, frequency };
}

/**
 * What each correction teaches: [{ merchant, code, words: [[word, share], …] }], sorted by
 * merchant. The words are those of the merchant's descriptions in this ledger, each weighted
 * by the share of the merchant's texts it is in, so a key that covers many shops ("paypal")
 * teaches little about any of them. A merchant that is not in the ledger is represented by
 * its key.
 */
export function examplesFrom(overrides, batch, read) {
  const textsOf = new Map();                            // corrected merchant's code → its texts
  for (const merchant of Object.keys(overrides)) {
    const m = batch.merchantIndex.get(merchant);
    if (m !== undefined) textsOf.set(m, new Set());
  }
  const { merchantOfDesc } = batch;
  if (textsOf.size) for (let d = 0; d < merchantOfDesc.length; d++) textsOf.get(merchantOfDesc[d])?.add(read.textOfDesc[d]);
  const examples = [];
  for (const merchant of Object.keys(overrides).sort()) {
    const m = batch.merchantIndex.get(merchant);
    const texts = m === undefined ? [learnWords(merchant)] : [...textsOf.get(m)].map(t => read.texts[t]);
    const count = new Map();
    for (const word of texts.flat()) count.set(word, (count.get(word) ?? 0) + 1);
    if (!count.size) continue;                          // nothing but digits and boilerplate
    const words = [...count.keys()].sort().map(word => [word, count.get(word) / texts.length]);
    examples.push({ merchant, code: categoryCode(overrides[merchant]), words });
  }
  return examples;
}

// ---------- the model ----------

/**
 * The model of a set of examples. `frequency` (word → number of texts it is in) and
 * `textCount` come from readTexts(): how rare a word is, is learned from every description of
 * the ledger, corrected or not. Returns { predict(words), explain(words) }.
 */
export function train(examples, { frequency, textCount }) {
  const texts = Math.max(textCount, TEXTS_MIN);
  const rarity = word => Math.log((texts + 1) / ((frequency.get(word) ?? 0) + 1));
  const lengthOf = weights => Math.sqrt(weights.reduce((sum, w) => sum + w * w, 0)) || 1;

  const holders = new Map();                            // word → [{ j, weight }], the examples that have it
  examples.forEach(({ words }, j) => {
    const weights = words.map(([word, share]) => share * rarity(word)), length = lengthOf(weights);
    words.forEach(([word], w) => {
      if (!holders.has(word)) holders.set(word, []);
      holders.get(word).push({ j, weight: weights[w] / length });
    });
  });

  /** Example → { cosine, words: [the words it shares with the description] }. */
  function resembled(words) {
    const met = new Map();
    if (!words.some(word => holders.has(word))) return met;
    const length = lengthOf(words.map(rarity));
    for (const word of words) {
      for (const { j, weight } of holders.get(word) ?? []) {
        const seen = met.get(j) ?? { cosine: 0, words: [] };
        seen.cosine += weight * rarity(word) / length;
        seen.words.push(word);
        met.set(j, seen);
      }
    }
    return met;
  }
  const likeness = cosine => Math.min(LIKENESS_MAX, cosine * cosine);

  /**
   * The category the corrections suggest for a description's words: { code, score }, or null
   * when it shares no word with any of them. The score is between 0 and 1; whether it is
   * enough is the caller's question (THRESHOLD). It is a score, not a probability.
   */
  function predict(words) {
    const met = resembled(words);
    if (!met.size) return null;
    const doubt = new Float64Array(K).fill(1);
    // By example number, so that the products do not depend on the order of the words.
    for (const j of [...met.keys()].sort((a, b) => a - b)) doubt[examples[j].code] *= 1 - likeness(met.get(j).cosine);
    let best = 0, odds = 1;
    for (let c = 0; c < K; c++) {
      odds += (1 - doubt[c]) / doubt[c];
      if (doubt[c] < doubt[best]) best = c;
    }
    // Rounded, so that the last bits of log(), which browsers may compute differently, do
    // not put one description on two sides of the threshold.
    return { code: best, score: Math.round((1 - doubt[best]) / doubt[best] / odds * 1e9) / 1e9 };
  }

  /** The corrections a guess is made of, most alike first: [{ merchant, code, likeness, words }]. */
  function explain(words) {
    return [...resembled(words)]
      .sort(([a], [b]) => a - b)
      .map(([j, { cosine, words: shared }]) => ({ merchant: examples[j].merchant, code: examples[j].code, likeness: likeness(cosine), words: shared }))
      .sort((a, b) => b.likeness - a.likeness);
  }

  return { predict, explain };
}

// ---------- the engine's side ----------

/**
 * File the descriptions of a batch by what the corrections teach.
 * Returns { model, learnedOfDesc }: per description the category code learning gives it, or
 * NOT_LEARNED where it has nothing to add: the score is under THRESHOLD, the word list says
 * the same, the merchant has a correction of its own (which always wins), or the guess is
 * Income, which like the word list's Income is never given to money going out.
 */
export function learnFrom(overrides, batch, read) {
  const model = train(examplesFrom(overrides, batch, read), { frequency: read.frequency, textCount: read.texts.length });
  const codes = new Uint8Array(read.texts.length).fill(NOT_LEARNED);
  read.texts.forEach((words, t) => {
    const guess = model.predict(words);
    if (guess && guess.score >= THRESHOLD && guess.code !== INCOME) codes[t] = guess.code;
  });
  const { merchantOfDesc, merchants, ruleNegOfDesc } = batch;
  const corrected = Uint8Array.from(merchants, merchant => (Object.hasOwn(overrides, merchant) ? 1 : 0));
  const learnedOfDesc = new Uint8Array(merchantOfDesc.length).fill(NOT_LEARNED);
  for (let d = 0; d < learnedOfDesc.length; d++) {
    const code = codes[read.textOfDesc[d]];
    if (code !== ruleNegOfDesc[d] && !corrected[merchantOfDesc[d]]) learnedOfDesc[d] = code;
  }
  return { model, learnedOfDesc };
}
