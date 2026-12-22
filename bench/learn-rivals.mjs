// The methods learn.js was measured against. Each takes what train() takes, the examples made
// from the corrections and the word frequencies of the ledger, and returns the same kind of
// predict(words) → { code, score }, so the benchmark treats all of them alike: each gets its
// own threshold by the same rule on the same worlds. None of this is shipped to the page.
import { CATEGORY_NAMES } from '../src/categorize.js';
import { train } from '../src/engine/learn.js';

const K = CATEGORY_NAMES.length;

/**
 * Multinomial naive Bayes over words, smoothed towards the ledger's own word frequencies, with
 * one more class, "none of these", that every word is as likely under as in the ledger at large.
 */
export function naiveBayes(examples, { frequency }, { smoothing = 30, prior = 30 } = {}) {
  let total = 0;
  for (const count of frequency.values()) total += count;
  const words = Array.from({ length: K }, () => new Map()), size = new Float64Array(K), seen = new Float64Array(K);
  for (const example of examples) {
    seen[example.code]++;
    for (const [word, share] of example.words) {
      words[example.code].set(word, (words[example.code].get(word) ?? 0) + share);
      size[example.code] += share;
    }
  }
  return text => {
    let sum = prior / K, best = 0, most = -1;
    for (let c = 0; c < K; c++) {
      if (!seen[c]) continue;
      let odds = (seen[c] + 1) / (examples.length + K);
      for (const word of text) {
        const usual = ((frequency.get(word) ?? 0) + 0.5) / total;
        odds *= ((words[c].get(word) ?? 0) + smoothing * usual) / (size[c] + smoothing) / usual;
      }
      sum += odds;
      if (odds > most) { most = odds; best = c; }
    }
    return most < 0 ? null : { code: best, score: most / sum };
  };
}

/** The shipped method (learn.js). */
export const nearest = (examples, corpus) => train(examples, corpus).predict;

/** The shipped method with the plain cosine as the likeness instead of its square. */
export function nearestPlain(examples, corpus) {
  const { explain } = train(examples, corpus);
  return text => {
    const doubt = new Float64Array(K).fill(1);
    for (const { code, likeness } of explain(text)) doubt[code] *= 1 - Math.sqrt(likeness);
    let best = 0, odds = 1;
    for (let c = 0; c < K; c++) {
      odds += (1 - doubt[c]) / doubt[c];
      if (doubt[c] < doubt[best]) best = c;
    }
    return doubt[best] === 1 ? null : { code: best, score: (1 - doubt[best]) / doubt[best] / odds };
  };
}

/** The distinct 4- and 5-letter pieces of a word, with its two ends marked. */
function piecesOf(word) {
  const marked = `^${word}$`, pieces = new Set();
  for (const size of [4, 5]) for (let i = 0; i + size <= marked.length; i++) pieces.add(marked.slice(i, i + size));
  return pieces;
}

function toProbabilities(scores) {
  const most = Math.max(...scores);
  let sum = 0;
  for (let c = 0; c < K; c++) sum += scores[c] = Math.exp(scores[c] - most);
  for (let c = 0; c < K; c++) scores[c] /= sum;
  return scores;
}

/**
 * Softmax regression with an L2 penalty and no intercept over the words and their 4- and
 * 5-letter pieces, each text scaled to length 1. Fitted by coordinate steps on the dual,
 * which is strictly convex, until nothing moves.
 */
export function softmax(examples, { frequency, textCount }, { penalty = 0.1 } = {}) {
  const rarity = word => Math.log((textCount + 1) / ((frequency.get(word) ?? 0) + 1));
  const featuresOf = words => {
    const features = new Map(), put = (name, value) => features.set(name, (features.get(name) ?? 0) + value);
    for (const [word, share] of words) {
      const value = share * rarity(word), pieces = piecesOf(word);
      put(word, value);
      for (const piece of pieces) put(`#${piece}`, value / Math.sqrt(pieces.size));
    }
    const length = Math.hypot(...features.values()) || 1;
    return [...features].map(([name, value]) => [name, value / length]);
  };
  const own = examples.map(example => featuresOf(example.words)), holders = new Map();
  own.forEach((features, j) => {
    for (const [name, value] of features) {
      if (!holders.has(name)) holders.set(name, []);
      holders.get(name).push([j, value]);
    }
  });
  const likenessTo = features => {
    const row = new Map();
    for (const [name, value] of features) for (const [j, other] of holders.get(name) ?? []) row.set(j, (row.get(j) ?? 0) + value * other);
    return row;
  };
  const alike = own.map(likenessTo), n = examples.length;
  const force = new Float64Array(n * K), scores = new Float64Array(n * K);
  for (let pass = 0, moved = 1; pass < 200 && moved > 1e-6; pass++) {
    moved = 0;
    for (let j = 0; j < n; j++) {
      const p = toProbabilities(scores.slice(j * K, j * K + K)), step = 1 / (1 + (alike[j].get(j) ?? 0) / (2 * penalty));
      for (let c = 0; c < K; c++) {
        const change = step * (((c === examples[j].code ? 1 : 0) - p[c]) / penalty - force[j * K + c]);
        moved = Math.max(moved, Math.abs(change));
        force[j * K + c] += change;
        for (const [i, likeness] of alike[j]) scores[i * K + c] += change * likeness;
      }
    }
  }
  return text => {
    const row = likenessTo(featuresOf(text.map(word => [word, 1])));
    if (!row.size) return null;
    const total = new Float64Array(K);
    for (const [j, likeness] of row) for (let c = 0; c < K; c++) total[c] += force[j * K + c] * likeness;
    toProbabilities(total);
    let best = 0;
    for (let c = 1; c < K; c++) if (total[c] > total[best]) best = c;
    return { code: best, score: total[best] };
  };
}

/** The shipped method, also given every text the word list has a category for (weak labels). */
export const nearestWithWordList = (examples, corpus, listed) => train([...examples, ...listed], corpus).predict;
