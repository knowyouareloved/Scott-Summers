// Does learning from corrections help? `npm run bench:learn`.
//
// Invented people (bench/learn-gen.mjs) have about 400 merchants each and correct k of them.
// Everything is scored on merchants they never corrected, one vote per merchant. The unit that
// is resampled for the 95% intervals is the person, not the merchant, because one person's
// merchants share their corrections.
//
//   accuracy   share of held-out merchants in their true category
//   applied    share of held-out merchants whose category learning changed
//   precision  share of those changes that are right
//
//   (nothing)      the tables on 'test' worlds, then time and memory at 1,000,000 rows
//   -- --calibrate how the threshold in src/engine/learn.js was chosen, on 'dev' worlds
//   -- --no-scale  leave out the million rows
import { generateWorld, correctionsOf, LAYERS } from './learn-gen.mjs';
import { naiveBayes, nearest, nearestPlain, nearestWithWordList, softmax } from './learn-rivals.mjs';
import { generate, mulberry32 } from './gen.mjs';
import { CATEGORY_NAMES } from '../src/categorize.js';
import { createEngine } from '../src/engine/engine.js';
import { ledgerFromTransactions } from '../src/engine/ledger.js';
import { buildBatch } from '../src/engine/batch.js';
import { readTexts, examplesFrom, learnFrom, THRESHOLD } from '../src/engine/learn.js';

const KS = [5, 10, 25, 50, 100];
const DEV_WORLDS = 60, TEST_WORLDS = 60;
const OTHER = CATEGORY_NAMES.indexOf('Other'), INCOME = CATEGORY_NAMES.indexOf('Income');
const pct = (x, digits = 1) => (Number.isFinite(x) ? `${(100 * x).toFixed(digits)}%` : 'n/a');
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);

// ---------- one person ----------

/** A world as the engine sees it: a batch with one charge per description, and the truth. */
function prepare(options, slips) {
  const world = generateWorld(options);
  const truthOf = new Map();
  for (const merchant of world.merchants) for (const { text, count } of merchant.descriptions) truthOf.set(text, { merchant, count });
  const txs = [...truthOf.keys()].map(description => ({ date: '2026-01-01', description, amount: -10 }));
  const batch = buildBatch(ledgerFromTransactions(txs)), read = readTexts(batch.dict);
  const rows = batch.dict.map((text, d) => {
    const { merchant, count } = truthOf.get(text);
    return { d, merchant, key: batch.merchants[batch.merchantOfDesc[d]], filed: CATEGORY_NAMES[batch.ruleNegOfDesc[d]], truth: merchant.truth, count };
  });
  const listed = new Map();   // the texts the word list has a category for, as examples
  for (const { d } of rows) {
    const words = read.texts[read.textOfDesc[d]];
    if (batch.ruleNegOfDesc[d] !== OTHER && words.length) listed.set(read.textOfDesc[d], { merchant: `text ${d}`, code: batch.ruleNegOfDesc[d], words: words.map(word => [word, 1]) });
  }
  return { world, batch, read, rows, listed, corrections: correctionsOf(world, rows, CATEGORY_NAMES, { slips }) };
}

/** The descriptions of merchants nobody corrected, each weighing 1 / (its merchant's descriptions). */
function heldOut(person, overrides) {
  const touched = new Set(person.rows.filter(row => Object.hasOwn(overrides, row.key)).map(row => row.merchant));
  const kept = person.rows.filter(row => !touched.has(row.merchant)), sizes = new Map();
  for (const row of kept) sizes.set(row.merchant, (sizes.get(row.merchant) ?? 0) + 1);
  return kept.map(row => ({ ...row, weight: 1 / sizes.get(row.merchant) }));
}

/** Every guess a method makes about held-out merchants, whatever its score. */
function guesses(person, k, method) {
  const overrides = Object.fromEntries(person.corrections.slice(0, k));
  const { batch, read } = person, corpus = { frequency: read.frequency, textCount: read.texts.length };
  const predict = method(examplesFrom(overrides, batch, read), corpus, [...person.listed.values()]);
  return heldOut(person, overrides).map(row => {
    const guess = predict(read.texts[read.textOfDesc[row.d]]);
    const usable = guess && guess.code !== INCOME && guess.code !== batch.ruleNegOfDesc[row.d];
    return { ...row, guess: usable ? CATEGORY_NAMES[guess.code] : null, score: usable ? guess.score : 0 };
  });
}

/** The same with the code the page runs: learnFrom(), threshold included. */
function shipped(person, k) {
  const overrides = Object.fromEntries(person.corrections.slice(0, k));
  const { learnedOfDesc } = learnFrom(overrides, person.batch, person.read);
  return heldOut(person, overrides).map(row => {
    const code = learnedOfDesc[row.d];
    return { ...row, guess: CATEGORY_NAMES[code] ?? null, score: code < CATEGORY_NAMES.length ? 1 : 0 };
  });
}

/** Weighted counts over scored rows at a threshold; tallies of several people add up. */
function tally(scored, threshold) {
  const t = { n: 0, before: 0, after: 0, applied: 0, right: 0, broke: 0 };
  for (const { weight, filed, truth, guess, score } of scored) {
    const applied = guess !== null && score >= threshold;
    t.n += weight;
    if (filed === truth) t.before += weight;
    if ((applied ? guess : filed) === truth) t.after += weight;
    if (!applied) continue;
    t.applied += weight;
    if (guess === truth) t.right += weight;
    if (filed === truth) t.broke += weight;
  }
  return t;
}
const add = tallies => Object.fromEntries(Object.keys(tallies[0]).map(key => [key, sum(tallies, t => t[key])]));
const measures = t => ({ before: t.before / t.n, after: t.after / t.n, gain: (t.after - t.before) / t.n, applied: t.applied / t.n, precision: t.right / t.applied, broke: t.broke / t.n });

/** Each measure with its 95% interval, resampling people 2,000 times. */
function withIntervals(tallies) {
  const rand = mulberry32(2026), draws = [];
  for (let b = 0; b < 2000; b++) draws.push(measures(add(tallies.map(() => tallies[Math.floor(rand() * tallies.length)]))));
  return Object.fromEntries(Object.entries(measures(add(tallies))).map(([key, value]) => {
    const sorted = draws.map(d => d[key]).filter(Number.isFinite).sort((a, b) => a - b);
    return [key, { value, low: sorted[Math.floor(0.025 * sorted.length)], high: sorted[Math.floor(0.975 * sorted.length)] }];
  }));
}
const interval = m => `${pct(m.value)} (${(100 * m.low).toFixed(1)} to ${(100 * m.high).toFixed(1)})`;
const points = m => `${m.value >= 0 ? '+' : ''}${(100 * m.value).toFixed(1)} (${(100 * m.low).toFixed(1)} to ${(100 * m.high).toFixed(1)})`;

const people = (side, count, { slips, ...options } = {}) => Array.from({ length: count }, (_, i) => prepare({ seed: i + 1, side, ...options }, slips));

// ---------- the threshold ----------

/**
 * The rule every method's threshold follows: the lowest of 0.05, 0.06, … 0.99 at which at least
 * 96% of the changes are right over all k together, and at least 95% at each k from 10 up.
 * (At k = 5 there are too few changes to say.)
 */
function chooseThreshold(dev, method) {
  const byK = KS.map(k => dev.flatMap(person => guesses(person, k, method)).filter(row => row.guess));
  for (let step = 5; step < 100; step++) {
    const threshold = step / 100, tallies = byK.map(rows => tally(rows, threshold));
    const all = add(tallies);
    if (all.right / all.applied >= 0.96 && tallies.every((t, i) => KS[i] < 10 || t.right / t.applied >= 0.95)) return threshold;
  }
  return null;
}

function calibrate() {
  const dev = people('dev', DEV_WORLDS);
  console.log(`Precision (and share applied) on ${DEV_WORLDS} 'dev' worlds, by threshold:\n`);
  console.log(`| threshold | ${KS.map(k => `k = ${k}`).join(' | ')} |\n|---:|${KS.map(() => '---:|').join('')}`);
  const byK = KS.map(k => dev.map(person => guesses(person, k, nearest)));
  for (const threshold of [0.3, 0.4, 0.5, 0.6, THRESHOLD, 0.7, 0.8, 0.9]) {
    console.log(`| ${threshold.toFixed(2)} | ${byK.map(persons => { const m = measures(add(persons.map(rows => tally(rows, threshold)))); return `${pct(m.precision)} (${pct(m.applied)})`; }).join(' | ')} |`);
  }
  console.log(`\nThe rule picks ${chooseThreshold(dev, nearest)}; src/engine/learn.js has ${THRESHOLD}.`);
}

// ---------- the tables ----------

function report() {
  const test = people('test', TEST_WORLDS), dev = people('dev', DEV_WORLDS);

  console.log(`## Held-out merchants of ${TEST_WORLDS} people, 95% intervals\n`);
  console.log('| corrections | word list alone | with learning | difference, points | changed by learning | changes that are right |');
  console.log('|---:|---:|---:|---:|---:|---:|');
  for (const k of KS) {
    const m = withIntervals(test.map(person => tally(shipped(person, k), 1)));
    console.log(`| ${k} | ${pct(m.before.value)} | ${pct(m.after.value)} | ${points(m.gain)} | ${interval(m.applied)} | ${interval(m.precision)} |`);
  }

  const at50 = test.map(person => shipped(person, 50)), rows = at50.flat();
  console.log('\n## By what kind of name it is\n');
  console.log('| corrections | names | share of held-out | word list alone | with learning | changed | right |\n|---:|---|---:|---:|---:|---:|---:|');
  for (const [k, scored] of [[50, rows], [100, test.flatMap(person => shipped(person, 100))]]) {
    const total = sum(scored, row => row.weight);
    for (const layer of Object.keys(LAYERS)) {
      const t = tally(scored.filter(row => row.merchant.layer === layer), 1), m = measures(t);
      console.log(`| ${k} | ${layer} | ${pct(t.n / total, 0)} | ${pct(m.before)} | ${pct(m.after)} | ${pct(m.applied)} | ${pct(m.precision)} |`);
    }
  }

  console.log('\n## By category, 50 corrections\n');
  console.log('| category | held-out merchants a person | word list alone | with learning | changes into it, all people | right |\n|---|---:|---:|---:|---:|---:|');
  for (const category of CATEGORY_NAMES) {
    const m = tally(rows.filter(row => row.truth === category), 1);
    const into = withIntervals(at50.map(person => tally(person.filter(row => row.guess === category), 1))), n = sum(rows, row => (row.guess === category ? row.weight : 0));
    if (!m.n) continue;
    console.log(`| ${category} | ${(m.n / TEST_WORLDS).toFixed(1)} | ${pct(m.before / m.n)} | ${pct(m.after / m.n)} | ${n.toFixed(0)} | ${n ? interval(into.precision) : 'n/a'} |`);
  }

  console.log('\n## Methods, each with its own threshold by the same rule on the dev worlds\n');
  console.log(`| method | threshold | ${KS.map(k => `k = ${k}`).join(' | ')} |\n|---|---:|${KS.map(() => '---:|').join('')}`);
  for (const [name, method] of [['naive Bayes', naiveBayes], ['softmax regression', softmax], ['nearest corrections, plain cosine', nearestPlain], ['nearest corrections, squared cosine (shipped)', nearest], ['… also given the word list\'s own rows', nearestWithWordList]]) {
    const threshold = chooseThreshold(dev, method);
    const cells = KS.map(k => {
      if (threshold === null) return 'n/a';
      const m = measures(add(test.map(person => tally(guesses(person, k, method), threshold))));
      return `${m.gain >= 0 ? '+' : ''}${(100 * m.gain).toFixed(1)} (${pct(m.precision, 0)})`;
    });
    console.log(`| ${name} | ${threshold ?? 'none passes'} | ${cells.join(' | ')} |`);
  }
  console.log('\nPoints gained over the word list, and in brackets the share of changes that are right.');

  console.log('\n## If the assumptions are wrong, 50 corrections\n');
  console.log('| world | word list alone | with learning | difference, points | changes that are right |\n|---|---:|---:|---:|---:|');
  const mix = opaque => { const rest = (1 - opaque) / (1 - LAYERS.opaque); return { known: LAYERS.known * rest, chain: LAYERS.chain * rest, trade: LAYERS.trade * rest, opaque }; };
  for (const [name, options] of [['as above', {}], ['10% opaque names instead of 20%', { layers: mix(0.1) }], ['40% opaque names', { layers: mix(0.4) }], ['no slips', { slips: 0 }], ['1 correction in 10 a slip', { slips: 0.1 }], ['150 merchants instead of 400', { merchants: 150 }]]) {
    const m = withIntervals(people('test', TEST_WORLDS, options).map(person => tally(shipped(person, 50), 1)));
    console.log(`| ${name} | ${pct(m.before.value)} | ${pct(m.after.value)} | ${points(m.gain)} | ${interval(m.precision)} |`);
  }
}

// ---------- a million rows ----------

function scale() {
  const rows = 1_000_000, text = generate({ rows });
  const median = xs => [...xs].sort((a, b) => a - b)[xs.length >> 1];
  const heap = () => { if (typeof globalThis.gc !== 'function') return NaN; globalThis.gc(); globalThis.gc(); const m = process.memoryUsage(); return (m.heapUsed + m.arrayBuffers) / 2 ** 20; };
  const stage = state => state.run.stages.find(s => s.id === 'categorise').ms;
  const engine = createEngine();
  const { run } = engine.ingest([{ name: 'statement.csv', text }]);
  const merchants = [], seen = new Set();
  for (let offset = 0; merchants.length < 120; offset += 500) {
    for (const row of engine.rows({ sign: 'out' }, { offset, limit: 500 }).rows) if (!seen.has(row.merchant)) { seen.add(row.merchant); merchants.push(row.merchant); }
  }
  const choose = i => CATEGORY_NAMES[1 + (i * 7) % (CATEGORY_NAMES.length - 1)];
  console.log(`\n## ${run.ledger.rows.toLocaleString('en-US')} rows, ${run.ledger.distinctDescriptions.toLocaleString('en-US')} distinct descriptions, ${run.ledger.distinctMerchants.toLocaleString('en-US')} merchants\n`);
  engine.setLearning(false);
  const off = merchants.slice(110, 115).map((merchant, i) => stage(engine.setOverride(merchant, choose(i))));
  engine.setOverrides({});
  const before = heap();
  engine.setLearning(true);
  const first = stage(engine.setOverride(merchants[0], choose(0)));
  const after = heap();
  console.log(`categorise stage of one correction, learning off: ${median(off).toFixed(0)} ms (median of 5)`);
  console.log(`the first correction with learning on (reads every description once): ${first.toFixed(0)} ms`);
  for (const k of [10, 100]) {
    engine.setOverrides(Object.fromEntries(merchants.slice(0, k).map((merchant, i) => [merchant, choose(i)])));
    const times = merchants.slice(k, k + 5).map((merchant, i) => stage(engine.setOverride(merchant, choose(k + i))));
    console.log(`one more correction after ${k}: ${median(times).toFixed(0)} ms (median of 5)`);
  }
  console.log(`memory kept for learning: ${(after - before).toFixed(1)} MB`);
}

if (process.argv.includes('--calibrate')) calibrate();
else {
  report();
  if (!process.argv.includes('--no-scale')) scale();
}
