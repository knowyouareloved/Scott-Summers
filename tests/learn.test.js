// Learning from corrections (src/engine/learn.js): what it may change, what it may never
// change, that no order of anything matters, and that every guess can say where it is from.
import { test, eq, ok, throws } from './harness.js';
import { categorize, merchantKey, CATEGORY_NAMES } from '../src/categorize.js';
import { createEngine } from '../src/engine/engine.js';
import { createClient } from '../src/client.js';
import { learnWords, markWords, train, THRESHOLD } from '../src/engine/learn.js';
import { learningText, sharedWords, alikeText } from '../src/ui/learned.js';
import { learnedTrace } from '../src/ui/traces.js';
import { generateWorld, correctionsOf } from '../bench/learn-gen.mjs';
import { generateDemoFiles } from '../src/demo.js';
import { memoryStore } from '../src/vault/store.js';
import { createVault, writeSnapshot, openSnapshot, ledgerFacts, compareLedger } from '../src/vault/vault.js';
import { storedLearning } from '../src/ui/helpers.js';
import { mulberry32 } from '../bench/gen.mjs';

const csv = rows => ['Date,Description,Amount', ...rows.map(([description, amount = -10, date = '2026-01-15']) => `${date},"${description}",${amount.toFixed(2)}`)].join('\n');
const file = (name, rows) => ({ name, text: csv(rows) });
const allRows = engine => engine.rows({}, { limit: 1e6, order: 'asc' }).rows;
const categoryOf = (engine, description) => allRows(engine).find(row => row.description === description).category;
const filed = engine => allRows(engine).map(row => [row.date, row.description, row.amount, row.category, Boolean(row.learned)]);
const shuffled = (list, rand) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** A generated person as bank files (rows spread over a year), and the corrections they make. */
function person(seed, options = {}) {
  const world = generateWorld({ seed, merchants: 150, ...options });
  const rand = mulberry32(seed + 400), rows = [], facts = [];
  for (const { descriptions, truth } of world.merchants) {
    for (const { text, count } of descriptions) {
      facts.push({ key: merchantKey(text), filed: categorize({ description: text, amount: -1 }), truth, count });
      for (let i = 0; i < Math.min(count, 3); i++) {
        const date = `2026-${String(1 + Math.floor(rand() * 9)).padStart(2, '0')}-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`;
        rows.push([text, rand() < 0.05 ? 25 : -(1 + Math.floor(rand() * 90)), date]);
      }
    }
  }
  return { world, rows, corrections: correctionsOf(world, facts, CATEGORY_NAMES, { most: 40 }) };
}

// ---------- words ----------

test('learnWords: what the bank and the card processor add is dropped, the name is kept', () => {
  for (const [description, words] of [
    ['CARD PAYMENT TO WATERSTONES 4286 ON 19 JUN', ['waterstones']],
    ['COMPRA TARJ. *2545 PELUQUERÍA ANA MADRID ES 27/01', ['peluqueria', 'ana']],
    ['SQ *HARBOUR BARBERS LEEDS', ['harbour', 'barbers']],
    ['PAYPAL *STRAVA 35314369001', ['strava']],
    ['PAGO EN 5402XXXXXXXX1234 XXXX PANADERÍA SOL', ['panaderia', 'sol']],
    ["B&Q 1123 O'BRIEN & SONS LTD", ['bq', 'obrien', 'sons', 'ltd']],
    ['CONSUM CONSUM GETAFE', ['consum', 'getafe']],
    ['スーパー 田中', ['スーパー', '田中']],
    ['4829 12/03 *', []],
    ['', []],
  ]) eq(learnWords(description), words, description);
});

test('learnWords: a hostile description costs nothing and breaks nothing', () => {
  ok(learnWords('ab '.repeat(200_000)).length === 1);
  ok(learnWords(`${'x'.repeat(500_000)}`).length <= 1);
  eq(learnWords('A1 '.repeat(1000)), []);
  ok(learnWords('one two three four five six seven eight nine ten').length === 8, 'at most eight words');
  learnWords('\ud800\udc00\ud800 \u202e*\u0000');
});

// ---------- what it may change ----------

const BRANCHES = [
  ['CONSUM 4521 VALENCIA'], ['CONSUM 7702 VALENCIA'], ['CONSUM 1190 MADRID'], ['PAGO EN CONSUM 88 ES 12/03'],
  ['WATERSTONES 12 LEEDS'], ['WATERSTONES 77 OXFORD'], ['MERCADONA MADRID'], ['TALLER RUIZ'], ['KINMOBIN SL'],
];

test('one correction files the other branches of the same name, money out only', () => {
  const engine = createEngine();
  engine.ingest([file('a.csv', [...BRANCHES, ['CONSUM 5 BILBAO DEVOLUCION', 12], ['CONSUM 1190 LEON', 12]])]);
  eq(categoryOf(engine, 'CONSUM 1190 MADRID'), 'Other');
  const { run } = engine.setOverride('consum valencia', 'Groceries');
  eq(categoryOf(engine, 'CONSUM 1190 MADRID'), 'Groceries');
  eq(categoryOf(engine, 'PAGO EN CONSUM 88 ES 12/03'), 'Groceries');
  eq(categoryOf(engine, 'CONSUM 1190 LEON'), 'Income', 'money in is not learned');
  eq(['TALLER RUIZ', 'KINMOBIN SL', 'MERCADONA MADRID'].map(d => categoryOf(engine, d)), ['Other', 'Other', 'Groceries']);
  eq(allRows(engine).filter(row => row.learned).map(row => row.description), ['CONSUM 1190 MADRID', 'PAGO EN CONSUM 88 ES 12/03']);
  eq(run.learning, { on: true, corrections: 1, merchants: 2, rows: 2 });
});

test('a word-list category that a correction showed to be wrong is wrong for the other branches too', () => {
  const engine = createEngine();
  engine.ingest([file('a.csv', BRANCHES)]);
  eq(categoryOf(engine, 'WATERSTONES 77 OXFORD'), 'Utilities', 'the word list finds "water" in it;');
  engine.setOverride('waterstones leeds', 'Education');
  eq(categoryOf(engine, 'WATERSTONES 77 OXFORD'), 'Education');
});

test('an explicit correction always wins, also against many that say otherwise', () => {
  const engine = createEngine();
  engine.ingest([file('a.csv', [['GOIKO MADRID'], ['GOIKO BILBAO'], ['GOIKO VIGO'], ['GOIKO LEON'], ['GOIKO LEWES']])]);
  engine.setOverride('goiko madrid', 'Dining');
  eq(['GOIKO VIGO', 'GOIKO LEWES'].map(d => categoryOf(engine, d)), ['Dining', 'Other'], 'Lewes is not on the list of towns: it could be part of a name, so one correction is not enough,');
  for (const town of ['bilbao', 'vigo', 'leon']) engine.setOverride(`goiko ${town}`, 'Dining');
  eq(categoryOf(engine, 'GOIKO LEWES'), 'Dining', 'and four are.');
  engine.setOverride('goiko lewes', 'Travel');
  eq(categoryOf(engine, 'GOIKO LEWES'), 'Travel');
  const [row] = engine.rows({ search: 'lewes' }).rows;
  eq([row.learned, engine.explain(row.id).by], [undefined, 'correction']);
  engine.setOverride('goiko lewes', 'Other');
  eq(categoryOf(engine, 'GOIKO LEWES'), 'Other', 'Other is a correction like any other');
});

test('it knows when it does not know: no shared word, one shared word of two, or corrections that disagree', () => {
  const corpus = { frequency: new Map(['peluqueria', 'ana', 'modas', 'lopez', 'consum', 'oliver', 'sol', 'pilar', 'ines', 'rosa', 'emma'].map(word => [word, 5])), textCount: 400 };
  const example = (merchant, category, ...words) => ({ merchant, code: CATEGORY_NAMES.indexOf(category), words: words.map(word => [word, 1]) });
  const score = (examples, ...words) => train(examples, corpus).predict(words)?.score ?? null;
  const ana = example('peluqueria ana', 'Health', 'peluqueria', 'ana');
  eq(score([ana], 'taller', 'ruiz'), null);
  eq(score([], 'peluqueria'), null);
  ok(score([ana], 'modas', 'ana') < THRESHOLD, 'a shared first name is not enough');
  ok(score([ana], 'peluqueria', 'lopez') < THRESHOLD, 'nor is one hairdresser');
  const more = ['sol', 'pilar', 'ines', 'rosa'].map(name => example(`peluqueria ${name}`, 'Health', 'peluqueria', name));
  ok(score([ana, ...more], 'peluqueria', 'lopez') >= THRESHOLD, 'five hairdressers are');
  ok(score([example('consum a', 'Groceries', 'consum')], 'consum') >= THRESHOLD);
  ok(score([example('oliver a', 'Dining', 'oliver'), example('oliver b', 'Health', 'oliver')], 'oliver') < THRESHOLD, 'two Olivers that disagree');
});

test('a key that stands for many shops teaches little: correcting one PayPal row does not refile their namesakes', () => {
  const shops = ['STRAVA', 'FILMIN', 'GOIKO', 'KUMON', 'DUNELM', 'TIGER'];
  const engine = createEngine();
  engine.ingest([file('a.csv', [...shops.map(name => [`PAYPAL *${name}`]), ...shops.map(name => [`${name} SITGES`])])]);
  eq(merchantKey('PAYPAL *STRAVA'), 'paypal', 'the first version gives them all one key,');
  engine.setOverride('paypal', 'Shopping');
  eq(shops.map(name => categoryOf(engine, `${name} SITGES`)), shops.map(() => 'Other'));
});

test('a learned Income is never given to money going out', () => {
  const engine = createEngine();
  engine.ingest([file('a.csv', [['ACMEWORKS GETAFE', 900], ['ACMEWORKS SITGES']])]);
  engine.setOverride('acmeworks getafe', 'Income');
  eq(categoryOf(engine, 'ACMEWORKS SITGES'), 'Other');
});

// ---------- what it may never change ----------

test('without corrections every category is the first version\'s, learning on or off', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const engine = createEngine();
    const before = JSON.stringify(engine.ingest([file('a.csv', person(seed).rows)]).results);
    for (const row of allRows(engine)) eq([row.category, row.learned], [categorize(row), undefined], row.description);
    eq(JSON.stringify(engine.setLearning(false).results), before);
  }
});

test('learning off gives exactly the first version with the same corrections, and on again gives back what was learned', () => {
  let learnedRows = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const { rows, corrections } = person(seed), overrides = Object.fromEntries(corrections);
    const engine = createEngine();
    engine.ingest([file('a.csv', rows)]);
    const on = engine.setOverrides(overrides), was = filed(engine);
    learnedRows += on.run.learning.rows;
    eq(on.run.learning.rows, allRows(engine).filter(row => row.learned).length);
    const off = engine.setLearning(false);
    eq([off.run.op, off.run.learning], ['setLearning', { on: false, corrections: corrections.length, merchants: 0, rows: 0 }]);
    for (const row of allRows(engine)) eq([row.category, row.learned], [categorize(row, overrides), undefined], row.description);
    engine.setLearning(true);
    eq(filed(engine), was);
  }
  ok(learnedRows > 30, `only ${learnedRows} rows were learned, the test shows little`);
});

test('taking the corrections back one by one ends at the word list', () => {
  const { rows, corrections } = person(9), engine = createEngine();
  const before = JSON.stringify(engine.ingest([file('a.csv', rows)]).results);
  ok(JSON.stringify(engine.setOverrides(Object.fromEntries(corrections)).results) !== before);
  let last;
  for (const [merchant] of corrections) last = engine.setOverride(merchant, null);
  eq(JSON.stringify(last.results), before);
  eq(last.run.learning, { on: true, corrections: 0, merchants: 0, rows: 0 });
});

test('property: the same files and the same corrections give the same categories in any order', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const rand = mulberry32(seed), { rows, corrections } = person(seed, { merchants: 90 });
    // Three overlapping slices of one statement.
    const cut = Math.floor(rows.length / 3), files = [
      file('a.csv', rows.slice(0, 2 * cut)), file('b.csv', rows.slice(cut)), file('c.csv', rows.slice(0, cut).concat(rows.slice(2 * cut))),
    ];
    const plain = createEngine();
    const { run: bare } = plain.ingest(files);
    const reference = createEngine();
    reference.ingest(files);
    const expected = reference.setOverrides(Object.fromEntries(corrections));
    ok(expected.run.learning.rows > 0, `seed ${seed}: nothing learned`);
    eq(expected.run.ledger.checksum, bare.ledger.checksum, 'categories are not part of the checksum');
    for (let round = 0; round < 4; round++) {
      const engine = createEngine();
      // Imports (one twice) and corrections in one random sequence; some corrections are wrong
      // at first, or taken back, and learning is switched off and on along the way.
      const steps = shuffled([
        ...shuffled([...files, files[0]], rand).map(f => () => engine.ingest([f])),
        ...corrections.map(([merchant, category]) => () => {
          if (rand() < 0.2) engine.setOverride(merchant, CATEGORY_NAMES[1 + Math.floor(rand() * 11)]);
          if (rand() < 0.1) engine.setOverride(merchant, null);
          return engine.setOverride(merchant, category);
        }),
        () => { engine.setLearning(false); return engine.setLearning(true); },
      ], rand);
      let state;
      for (const step of steps) state = step();
      const label = `seed ${seed}, round ${round}`;
      eq(filed(engine), filed(reference), label);
      // (which of two overlapping files a row is credited to does depend on the order, learning or not)
      const numbers = results => JSON.stringify(results, (key, value) => (key === 'file' || key === 'line' ? undefined : value));
      eq(numbers(state.results), numbers(expected.results), label);
      eq(state.run.learning, expected.run.learning, label);
      eq(state.run.ledger.checksum, expected.run.ledger.checksum, label);
    }
  }
});

test('a correction made before its merchant is imported teaches the same as one made after', () => {
  const early = createEngine(), late = createEngine();
  early.setOverride('consum valencia', 'Groceries');
  early.ingest([file('a.csv', BRANCHES)]);
  late.ingest([file('a.csv', BRANCHES)]);
  late.setOverride('consum valencia', 'Groceries');
  eq(filed(early), filed(late));
  // A merchant that never turns up still teaches, by its key.
  const engine = createEngine();
  engine.setOverride('consum', 'Groceries');
  engine.ingest([file('a.csv', BRANCHES)]);
  eq(categoryOf(engine, 'CONSUM 1190 MADRID'), 'Groceries');
  eq(engine.reset().run.learning, { on: true, corrections: 1, merchants: 0, rows: 0 });
});

// ---------- explanations ----------

test('explain: a learned row names the corrections, the words and the score, and the score follows from them', () => {
  let explained = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const { rows, corrections } = person(seed), overrides = Object.fromEntries(corrections), engine = createEngine();
    engine.ingest([file('a.csv', rows)]);
    engine.setOverrides(overrides);
    for (const row of allRows(engine)) {
      const why = engine.explain(row.id);
      eq(why.row, row);
      eq(why.by, Object.hasOwn(overrides, row.merchant) ? 'correction' : row.learned ? 'learned' : 'words', row.description);
      if (!row.learned) { eq([why.score, why.corrections], [null, []]); continue; }
      explained++;
      ok(why.score >= THRESHOLD && why.score < 1, `score ${why.score}`);
      eq(why.withoutLearning, categorize(row));
      ok(why.withoutLearning !== row.category);
      const doubt = {};
      let last = 1;
      for (const { merchant, category, likeness, words } of why.corrections) {
        eq(category, overrides[merchant]);
        ok(likeness > 0 && likeness <= last, 'most alike first');
        ok(words.length > 0 && words.every(word => why.words.includes(word)));
        last = likeness;
        doubt[category] = (doubt[category] ?? 1) * (1 - likeness);
      }
      const odds = Object.fromEntries(Object.entries(doubt).map(([category, d]) => [category, (1 - d) / d]));
      const all = Object.values(odds).reduce((a, b) => a + b, 1);
      ok(Math.abs(odds[row.category] / all - why.score) < 1e-6, `${row.description}: ${odds[row.category] / all} and ${why.score}`);
    }
  }
  ok(explained > 30, `only ${explained} rows explained`);
});

test('explain and setLearning through the message form: plain values, junk refused, off after reset stays off', () => {
  const engine = createEngine();
  engine.ingest([file('a.csv', BRANCHES)]);
  engine.setOverride('consum valencia', 'Groceries');
  const [row] = engine.rows({ search: 'pago en consum' }).rows;
  const { result } = engine.handle({ id: 1, op: 'explain', args: [row.id] });
  eq(structuredClone(result), result);
  eq([result.by, result.words, result.corrections.map(({ merchant, category, words }) => ({ merchant, category, words }))],
    ['learned', ['consum'], [{ merchant: 'consum valencia', category: 'Groceries', words: ['consum'] }]]);
  for (const id of [-1, 1e9, 1.5, '0', null, undefined]) eq(engine.explain(id), null);
  throws(() => engine.setLearning('off'), /true or false/);
  engine.setLearning(false);
  eq(engine.reset().run.learning.on, false);
  engine.ingest([file('a.csv', BRANCHES)]);
  eq(categoryOf(engine, 'CONSUM 1190 MADRID'), 'Other');
});

test('markWords: the words are marked where they stand and the description is not changed', () => {
  const marked = (description, words) => {
    const pieces = markWords(description, words);
    eq(pieces.map(p => p.text).join(''), description);
    return pieces.filter(p => p.hit).map(p => p.text);
  };
  eq(marked('SQ *PELUQUERÍA Ana 4821', ['peluqueria']), ['PELUQUERÍA']);
  eq(marked('B&Q LEEDS b&q', ['bq']), ['B&Q', 'b&q']);
  eq(marked('CONSUMO CONSUM', ['consum']), ['CONSUM'], 'whole words only');
  eq(marked('', []), []);
  eq(marked(`${'A '.repeat(5000)}CONSUM`, ['consum']), [], 'past what is compared nothing is marked');
});

test('words of the page: the line beside the switch, the shared words, the sheet', () => {
  const line = learning => learningText(learning, String);
  eq(line({ on: true, corrections: 0, merchants: 0, rows: 0 }), 'Nothing to learn from yet: when you correct a category, merchants with similar names follow.');
  eq(line({ on: true, corrections: 1, merchants: 0, rows: 0 }), 'No other name is close enough to your correction yet.');
  eq(line({ on: true, corrections: 12, merchants: 1, rows: 3 }), '1 merchant (3 rows) follows your 12 corrections, marked “learned”.');
  eq(line({ on: false, corrections: 12, merchants: 0, rows: 0 }), 'Off: a correction changes that merchant only.');
  eq([['a'], ['a', 'b'], ['a', 'b', 'c']].map(sharedWords), ['the word “a”', 'the words “a” and “b”', 'the words “a”, “b” and “c”']);
  eq([0.99, 0.5049, 0.29, 0.0001].map(alikeText), ['99% alike', '50% alike', '29% alike', '1% alike']);
  const spec = learnedTrace({ row: { id: 7, description: ' ', amount: -4.5, category: 'Dining' }, withoutLearning: 'Other', score: 0.7, threshold: 0.66 });
  eq([spec.label, spec.value, spec.query], ['(no description)', -4.5, { ids: [7] }]);
  eq(spec.computedAs, "amount where id = 7\ncategory = 'Dining', learned (score 0.70, used from 0.66)\nwithout learning = 'Other'");
});

// ---------- the client and the vault ----------

test('client: learning can be switched and a row explained through it', async () => {
  const client = createClient({ forceSync: true });
  await client.setOverrides({ 'consum valencia': 'Groceries' });
  eq((await client.ingest([file('a.csv', BRANCHES)])).run.learning.rows, 2);
  const [row] = (await client.rows({ search: '1190' })).rows;
  eq((await client.explain(row.id)).by, 'learned');
  eq((await client.setLearning(false)).run.learning, { on: false, corrections: 1, merchants: 0, rows: 0 });
  client.close();
});

test('vault: a ledger with corrections and learning restores to the same ledger and the same categories, and nothing learned is saved', async () => {
  const { rows, corrections } = person(4), overrides = Object.fromEntries(corrections);
  const files = [...generateDemoFiles(), file('person.csv', rows)];
  const engine = createEngine();
  engine.setOverrides(overrides);
  const { run } = engine.ingest(files);
  ok(run.learning.rows > 0);
  const store = memoryStore(), options = { iterations: 1000 };
  await createVault(store, options).create('correct horse battery', {
    ledger: ledgerFacts(run), settings: { currency: 'EUR', overrides, learning: true }, imports: files.map(f => ({ name: f.name, blob: new Blob([f.text]) })),
  });
  const saved = await createVault(store, options).unlock('correct horse battery');
  eq(Object.keys(saved.settings), ['currency', 'overrides', 'learning']);
  eq(saved.settings.overrides, overrides, 'only what the user corrected is in it');
  const restored = createEngine(), inputs = [];
  for (const import_ of saved.imports) inputs.push({ name: import_.name, text: await (await import_.file()).text() });
  restored.setOverrides(saved.settings.overrides);
  const again = restored.ingest(inputs);
  ok(compareLedger(saved.ledger, again.run).matches);
  eq(filed(restored), filed(engine));
  eq(again.run.learning, run.learning);
});

/** A person's files with enough months for a forecast: the demo's year and their own rows. */
function household(seed) {
  const { rows, corrections } = person(seed);
  // The demo ends on the last day of September; a few of the person's merchants in October give
  // the forecast a month in progress as well.
  const october = rows.slice(0, 12).map(([text], k) => [text, -(5 + k), `2026-10-${String(1 + k).padStart(2, '0')}`]);
  return { files: [...generateDemoFiles(), file('person.csv', rows), file('october.csv', october)], overrides: Object.fromEntries(corrections) };
}

test('the switch is a saved setting: a vault and a snapshot give it back, the replay is the saved ledger either way, and a save without it means on', async () => {
  eq([true, false, undefined, null, 'off', '"off"', 'on', 0, {}].map(storedLearning), [true, false, true, true, false, true, true, true, true]);
  const { files, overrides } = household(4), options = { iterations: 1000 }, pass = 'correct horse battery';
  const checksums = new Set(), categories = {};
  for (const learning of [true, false, undefined]) {
    const engine = createEngine();
    engine.setOverrides(overrides);
    if (learning === false) engine.setLearning(false);
    const { run, results } = engine.ingest(files);
    eq([run.learning.on, run.learning.rows > 0], [learning !== false, learning !== false]);
    const settings = learning === undefined ? { currency: 'EUR', overrides } : { currency: 'EUR', overrides, learning };
    const state = { ledger: ledgerFacts(run), settings, imports: files.map(f => ({ name: f.name, blob: new Blob([f.text]) })) };
    const store = memoryStore();
    await createVault(store, options).create(pass, state);
    const fromVault = await createVault(store, options).unlock(pass);
    const fromFile = await openSnapshot(await writeSnapshot(pass, state, options), pass);
    for (const saved of [fromVault, fromFile]) {
      eq(saved.settings.learning, learning);
      // What the page does with a restore: settings first, then the files in their saved order.
      const restored = createEngine(), inputs = [];
      for (const import_ of saved.imports) inputs.push({ name: import_.name, text: await (await import_.file()).text() });
      restored.setOverrides(saved.settings.overrides);
      restored.setLearning(storedLearning(saved.settings.learning));
      const again = restored.ingest(inputs);
      ok(compareLedger(saved.ledger, again.run).matches, `learning ${learning}: the replay is the saved ledger`);
      eq(again.run.learning, run.learning);
      eq(filed(restored), filed(engine));
      eq(again.results.forecast, results.forecast);
    }
    checksums.add(run.ledger.checksum);
    categories[learning] = JSON.stringify(filed(engine));
  }
  eq(checksums.size, 1, 'the checksum is of the rows, not of their categories');
  ok(categories.true !== categories.false && categories.true === categories.undefined);
});

test('the forecast reads merchants and amounts, never categories: corrections and learning, on or off, change none of its numbers', () => {
  const { files, overrides } = household(7);
  const plain = createEngine(), plainState = plain.ingest(files), forecast = plainState.results.forecast;
  eq([forecast.status, forecast.months.length], ['ok', 3]);
  ok(forecast.backtest.folds.length > 0 && forecast.currentMonth !== null, 'a forecast with a replay and a month in progress');

  const engine = createEngine();
  const check = (state, what) => {
    eq(state.results.forecast, forecast, what);
    eq(state.run.ledger.checksum, plainState.run.ledger.checksum, what);
  };
  check(engine.ingest(files), 'no corrections');
  const corrected = engine.setOverrides(overrides);
  ok(corrected.run.learning.rows > 0 && JSON.stringify(corrected.results.byCategory) !== JSON.stringify(plainState.results.byCategory), 'the categories did change');
  check(corrected, 'corrections, learning on');
  const off = engine.setLearning(false);
  ok(off.run.learning.rows === 0 && JSON.stringify(off.results.byCategory) !== JSON.stringify(corrected.results.byCategory));
  check(off, 'corrections, learning off');
  const [merchant] = Object.keys(overrides);
  check(engine.setOverride(merchant, null), 'one correction taken back');
  check(engine.setLearning(true), 'learning on again');
  // And in the other order: corrections known before the files arrive.
  const before = createEngine();
  before.setOverrides(overrides);
  check(before.ingest(files), 'corrections first, then the files');
});

// ---------- the benchmark's claim, small ----------

test('on people it has not seen, learning beats the word list and few of its changes are wrong', () => {
  let changed = 0, right = 0, broke = 0;
  for (let seed = 201; seed <= 212; seed++) {
    const world = generateWorld({ seed }), truth = new Map(), facts = [];
    for (const m of world.merchants) for (const { text, count } of m.descriptions) { truth.set(text, m); facts.push({ key: merchantKey(text), filed: categorize({ description: text, amount: -1 }), truth: m.truth, count }); }
    const overrides = Object.fromEntries(correctionsOf(world, facts, CATEGORY_NAMES, { most: 50 }));
    const engine = createEngine();
    engine.setOverrides(overrides);
    engine.ingest([file('a.csv', [...truth.keys()].map(text => [text]))]);
    const touched = new Set([...truth].filter(([text]) => Object.hasOwn(overrides, merchantKey(text))).map(([, m]) => m));
    for (const row of allRows(engine)) {
      const m = truth.get(row.description);
      if (!row.learned || touched.has(m)) continue;
      changed++;
      if (row.category === m.truth) right++;
      if (categorize(row) === m.truth) broke++;
    }
  }
  ok(changed > 150, `only ${changed} changes`);
  ok(right / changed > 0.9, `${right} of ${changed} changes are right`);
  ok(broke < 0.03 * changed, `${broke} of ${changed} changes broke a right category`);
});
