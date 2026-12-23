// The engine told things step by step against an engine that starts from nothing.
//
// The engine takes shortcuts: an import that adds nothing skips merging, categorising and
// aggregating, a correction reuses every answer it cannot change, a file's reading is kept
// until another file changes it. A shortcut that is wrong shows an old answer. So this suite
// plays long random sessions (imports of files that are new, known, overlapping, that
// contradict each other's date order, empty or broken; corrections and corrections taken back;
// the learning switch, the currency, reset, a restore) and after every step asks a new engine,
// given only the files and settings that stand at that point, for the same answers. Results,
// receipts, quarantine, rows, explanations and forecast must be equal to the letter. A mistake
// that both engines make would pass that, so the results are also held against the first
// version's functions, run over the rows the engine lists.
//
// A session that fails is cut down to the fewest steps that still fail and printed as data;
// play(steps) runs it again. More of it: PATROL_SESSIONS=2000 PATROL_SEED=7 npm test -- patrol-engine
import { test, eq, ok } from './harness.js';
import { createClient } from '../src/client.js';
import { createEngine } from '../src/engine/engine.js';
import { decodeBytes, readInput } from '../src/engine/decode.js';
import { guardFormula, ledgerCSV } from '../src/ui/helpers.js';
import { buildBatch } from '../src/engine/batch.js';
import { ledgerFromTransactions } from '../src/engine/ledger.js';
import { forecastSpend } from '../src/engine/forecast.js';
import { gregorianMonth } from '../src/engine/detect.js';
import { summarize, monthlyByCategory, byCategory, topMerchants, dailySpend, detectRecurring, detectAnomalies, monthName } from '../src/analyze.js';
import { CATEGORY_NAMES } from '../src/categorize.js';

const env = globalThis.process?.env ?? {};
const SESSIONS = Number(env.PATROL_SESSIONS ?? 60), STEPS = 24, SEED = Number(env.PATROL_SEED ?? 20261223);
const newEngine = () => createEngine({ currentYear: 2026 });

/** A small seeded generator (mulberry32) with the few draws the sessions need. */
function random(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = n => Math.floor(next() * n);
  return { next, int, pick: list => list[int(list.length)], chance: p => next() < p };
}

// ---------- the files a session can import ----------

const SHOPS = ['CONSUM MADRID', 'CONSUM GIJON', 'CONSUM VIGO', 'GOIKO MADRID', 'GOIKO VIGO', 'BAR PEPE', 'NETFLIX.COM 4829***',
  'PELUQUERIA ANA', 'PELUQUERIA LOPEZ', 'SQ *TALLER ROJO', 'PAYPAL *OSLO', 'MERCADONA 12', 'constructor', 'toString', '2024', '',
  'WATERSTONES LEEDS', 'NOMINA ACME', 'REFUND AMAZON', 'Café Ñandú'];
const two = n => String(n).padStart(2, '0');
const DATES = {
  ymd: (y, m, d) => `${y}-${two(m)}-${two(d)}`,
  dmy: (y, m, d) => `${two(d)}/${two(m)}/${y}`,
  mdy: (y, m, d) => `${two(m)}/${two(d)}/${y}`,
  dmy2: (y, m, d) => `${two(d)}/${two(m)}/${two(y % 100)}`,
  ymd2: (y, m, d) => `${two(y % 100)}/${two(m)}/${two(d)}`,
};
const dot = cents => (cents / 100).toFixed(2);
const comma = cents => dot(cents).replace('.', ',');
const whole = cents => `${cents < 0 ? '-' : ''}${1 + Math.abs(cents) % 9},${String(Math.abs(cents) % 1000).padStart(3, '0')}`;   // "1,234": either mark
const LAYOUTS = [
  { head: 'Date,Description,Amount', sep: ',', money: c => [dot(c)] },
  { head: 'Fecha;Concepto;Importe', sep: ';', money: c => [comma(c)] },
  { head: 'Date;Description;Amount', sep: ';', money: c => [whole(c)] },
  { head: 'Date;Description;Debit;Credit', sep: ';', money: c => (c < 0 ? [dot(-c), ''] : ['', dot(c)]) },
  { head: 'Date;Description;Type;Amount', sep: ';', money: c => [c < 0 ? 'DEBIT' : 'CREDIT', dot(Math.abs(c))] },
  { head: 'Date;Description;Type;Amount', sep: ';', money: c => [c < 0 ? 'DEBIT' : 'CREDIT', dot(c)] },
  { head: 'Date;Description;Amount;Status', sep: ';', money: c => [dot(-c), c % 7 ? 'posted' : 'declined'] },
  { head: 'Date,Description,Amount,Currency', sep: ',', money: c => [dot(-c), 'EUR'] },
];
const DAMAGE = ['31/02/2026;x;1', '2026-03-01,"open,-5', 'x', ';;', '2026-13-01,NO MONTH,-3.00', '01/01/2026,ZERO,0.00', '', '"a', '2026-02-02,"two\nlines",-4.10'];

/** The files of one session: rows of one invented account, cut and written in several ways. */
function makeFiles(r) {
  const rows = [];
  const months = 2 + r.int(12);
  for (let m = 0; m < months; m++) {
    const year = 2025 + Math.floor(m / 12), month = 1 + m % 12;
    rows.push([year, month, 3, 'NETFLIX.COM 4829***', -1299], [year, month, 28, 'NOMINA ACME', 265000]);
    for (let k = r.int(9); k > 0; k--) rows.push([year, month, 1 + r.int(r.chance(0.5) ? 12 : 28), r.pick(SHOPS), (r.chance(0.1) ? 1 : -1) * (100 + r.int(9000))]);
    if (r.chance(0.2)) rows.push([year, month, 9, 'BAR PEPE', -250000]);
  }
  const files = [];
  for (let k = 3 + r.int(6); k > 0; k--) {
    const layout = r.pick(LAYOUTS), date = DATES[r.pick(Object.keys(DATES))];
    const from = r.int(rows.length), slice = r.chance(0.3) ? rows : rows.slice(from, from + 1 + r.int(25));
    const kept = r.chance(0.4) ? slice.filter(row => row[2] <= 12) : slice;
    const lines = kept.map(([y, m, d, text, cents]) => [date(y, m, d), text, ...layout.money(cents)].join(layout.sep));
    if (r.chance(0.3)) lines.splice(r.int(lines.length + 1), 0, r.pick(DAMAGE));
    if (r.chance(0.2) && lines.length) lines.push(lines[0]);
    files.push({ name: r.pick(['a.csv', 'b.csv', 'c.csv', 'd.csv']), text: [layout.head, ...lines].join(r.pick(['\n', '\r\n'])) });
  }
  if (files.length > 2) files.push({ name: 'renamed.csv', text: files[0].text }, { ...files[1], text: `${files[1].text}\n` });
  files.push({ name: 'empty.csv', text: '' }, { name: 'header.csv', text: 'Date,Description,Amount\n' }, { name: 'notes.txt', text: 'hello\nworld' }, { name: 'gone.csv' });
  return files;
}

/** One step a person, or the page for them, may take. Every step is plain data. */
function makeStep(r, files) {
  const file = () => r.pick(files);
  const draw = r.next();
  if (draw < 0.40) return ['ingest', Array.from({ length: r.pick([1, 1, 1, 2, 3]) }, file)];
  if (draw < 0.62) return ['correct', r.int(1000), r.pick([...CATEGORY_NAMES, 'Dining', 'Groceries', 'Health', 'Groceries', 'Nonsense'])];
  if (draw < 0.72) return ['lift', r.int(1000)];
  if (draw < 0.77) return ['setOverrides', Object.fromEntries(Array.from({ length: r.int(4) }, () => [r.pick(['consum madrid', 'goiko madrid', 'bar pepe', 'constructor', 'oslo', 'not here', 'proto']), r.pick([...CATEGORY_NAMES, 'Nonsense'])]))];
  if (draw < 0.86) return ['setLearning', r.chance(0.5)];
  if (draw < 0.92) return ['setCurrency', r.pick(['EUR', 'jpy', 'USD', 'nope'])];
  if (draw < 0.95) return ['reset'];
  return ['restore'];
}

// ---------- one session ----------

// What the run says about how it was made, not about what it holds.
const HOW = new Set(['op', 'stages', 'totalMs', 'reread']);
const said = value => JSON.stringify(value, (key, v) => (typeof v === 'number' && !Number.isFinite(v) ? `not finite: ${v}` : v === undefined ? '(undefined)' : v));

/** Everything an engine can be asked, by name. */
function answersOf(engine) {
  const { run, results } = engine.state();
  const all = engine.rows({}, { limit: 1e9, order: 'asc' });
  const answers = Object.fromEntries(Object.entries(results).map(([key, value]) => [`results.${key}`, said(value)]));
  for (const [key, value] of Object.entries(run)) if (!HOW.has(key)) answers[`run.${key}`] = said(value);
  answers.rows = said(all);
  answers.quarantine = said(engine.quarantine(0, 1e9));
  answers.explain = said(all.rows.map(row => engine.explain(row.id)));
  answers.queries = said([
    engine.rows({ category: 'Dining', sign: 'out' }, { limit: 5 }), engine.rows({ search: 'consum' }), engine.rows({ merchant: 'bar pepe', month: '2025-02' }),
    engine.rows({ months: results.forecast?.basis?.months ?? results.monthly.months.slice(-2) }, { limit: 3, order: 'asc' }),
  ]);
  return answers;
}

/** Equal, but for the last bits in which a sum of floats differs from a sum of cents. */
function alike(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return Object.is(a, b) || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  const keys = Object.keys(a).filter(key => a[key] !== undefined);
  return keys.length === Object.keys(b).filter(key => b[key] !== undefined).length && keys.every(key => alike(a[key], b[key]));
}

/** The same results from the first version, which keeps nothing between calls: { name: [ours, theirs] }. */
function firstVersion(engine) {
  const { results } = engine.state();
  // It keeps groups in plain objects, where a merchant called "constructor" is already taken
  // (a known divergence, see kernels.test.js): those get a mark in front, removed again below.
  const rows = engine.rows({}, { limit: 1e9, order: 'asc' }).rows.map(row => (row.merchant in {} ? { ...row, merchant: `~${row.merchant}` } : row));
  const unmarked = value => JSON.parse(JSON.stringify(value).replaceAll('"~', '"'));
  const without = (list, ...keys) => list.map(entry => Object.fromEntries(Object.entries(entry).filter(([key]) => !keys.includes(key))));
  const batch = buildBatch(ledgerFromTransactions(rows));
  return rows.length ? {
    summary: [results.summary, summarize(rows)],
    monthly: [results.monthly, monthlyByCategory(rows)],
    byCategory: [new Map(results.byCategory), new Map(byCategory(rows))].map(map => [...map].sort()),
    daily: [results.daily, dailySpend(rows)],
    topMerchants: [results.topMerchants.map(m => m.total), topMerchants(rows).map(m => m.total)],
    recurring: [without(results.recurring, 'ids'), unmarked(detectRecurring(rows))],
    anomalies: [results.anomalies, without(unmarked(detectAnomalies(rows)), 'learned')],
    forecast: [results.forecast, forecastSpend(batch)],
  } : { summary: [results.summary.count, 0], daily: [results.daily, {}], recurring: [results.recurring, []] };
}

/**
 * Play steps on one engine; after each, compare it with a new one. Returns null, or
 * { at, step, what, got, expected } for the first difference.
 */
function play(steps) {
  const engine = newEngine();
  let imports = [], overrides = {}, learning = true, currency = 'EUR';
  const own = { ...CATEGORY_NAMES.map(name => [name, true]).reduce((o, [k, v]) => ({ ...o, [k]: v }), {}) };
  const fromNothing = () => {
    const other = newEngine();
    other.setLearning(learning);
    other.setOverrides(overrides);
    other.setCurrency(currency);
    if (imports.length) other.ingest(imports);
    return other;
  };
  let handedOut = null;                                // the last state, and what it said when it was given
  for (const [at, [op, ...args]] of steps.entries()) {
    const step = steps[at];
    let error = null, state = null;
    const merchantAt = pick => {
      const { rows } = engine.state().run.ledger;
      return rows ? engine.rows({}, { offset: pick % rows, limit: 1 }).rows[0].merchant : 'consum madrid';
    };
    try {
      if (op === 'ingest') { state = engine.ingest(args[0]); imports = imports.concat(args[0]); }
      else if (op === 'correct') {
        const merchant = merchantAt(args[0]);
        state = engine.setOverride(merchant, args[1]);
        overrides = { ...overrides, [merchant]: args[1] };
      } else if (op === 'lift') {
        const merchant = merchantAt(args[0]);
        state = engine.setOverride(merchant, null);
        overrides = Object.fromEntries(Object.entries(overrides).filter(([key]) => key !== merchant));
      } else if (op === 'setOverrides') {
        state = engine.setOverrides(args[0]);
        overrides = Object.fromEntries(Object.entries(args[0]).filter(([, category]) => own[category]));
      } else if (op === 'setLearning') { state = engine.setLearning(args[0]); learning = args[0]; }
      else if (op === 'setCurrency') { state = engine.setCurrency(args[0]); currency = args[0].toUpperCase(); }
      else if (op === 'reset') { state = engine.reset(); imports = []; }
      else if (op === 'restore') {                     // what unlocking a vault does (src/app.js)
        engine.reset(); engine.setCurrency(currency); engine.setOverrides(overrides); engine.setLearning(learning);
        if (imports.length) state = engine.ingest(imports);
      }
    } catch (e) { error = e; }
    const refusal = /could not be read as text|Could not find|is empty|Unknown category|3-letter currency/;
    if (error && !refusal.test(error.message)) return { at, step, what: 'threw', got: error.stack, expected: 'no exception' };
    if (handedOut && said(handedOut.state) !== handedOut.text) return { at, step, what: 'a state handed out earlier was changed', got: '', expected: '' };
    if (state) handedOut = { state, text: said(state) };
    const got = answersOf(engine), expected = answersOf(fromNothing());
    for (const what of Object.keys(expected)) if (got[what] !== expected[what]) return { at, step, what, got: got[what], expected: expected[what] };
    for (const [what, [ours, theirs]] of Object.entries(firstVersion(engine))) if (!alike(ours, theirs)) return { at, step, what: `${what} against the first version`, got: said(ours), expected: said(theirs) };
  }
  return null;
}

/** The fewest steps, and files, that still fail in the same place. */
function shrink(steps, what) {
  const fails = list => play(list)?.what === what;
  let best = steps.slice(0, play(steps).at + 1);
  for (let again = true; again;) {
    again = false;
    for (let k = best.length - 1; k >= 0; k--) {
      const without = best.filter((_, j) => j !== k);
      if (fails(without)) { best = without; again = true; }
    }
    for (const [k, [op, files]] of best.entries()) {
      if (op !== 'ingest') continue;
      const tries = files.length > 1 ? files.map((_, j) => files.filter((__, i) => i !== j)) : [];
      files.forEach((file, j) => {
        const lines = (file.text ?? '').split('\n');
        for (let l = lines.length - 1; l > 0; l--) tries.push(files.map((f, i) => (i === j ? { ...f, text: lines.filter((_, x) => x !== l).join('\n') } : f)));
      });
      const smaller = tries.map(list => best.map((step, j) => (j === k ? ['ingest', list] : step))).find(fails);
      if (smaller) { best = smaller; again = true; break; }
    }
  }
  return best;
}

function differenceText(failure, steps) {
  const { got, expected } = failure;
  let at = 0;
  while (at < got.length && got[at] === expected[at]) at++;
  const near = text => text.slice(Math.max(0, at - 80), at + 160);
  return `${failure.what} after ${steps.length} steps\n  steps ${JSON.stringify(steps)}\n  got      …${near(got)}\n  expected …${near(expected)}`;
}

test(`${SESSIONS} random sessions of ${STEPS} steps: after every step the engine answers like one that starts from nothing`, () => {
  let steps = 0, rows = 0;
  for (let s = 0; s < SESSIONS; s++) {
    const r = random(SEED + s), files = makeFiles(r);
    const session = Array.from({ length: STEPS }, () => makeStep(r, files));
    const failure = play(session);
    if (failure) {
      const least = shrink(session, failure.what);
      throw new Error(`session ${s} of seed ${SEED}: ${differenceText(play(least), least)}`);
    }
    steps += session.length; rows += files.length;
  }
  ok(steps === SESSIONS * STEPS && rows > 0);
});

// ---------- the same engine behind the client, and a worker that dies ----------

/** A worker with the real engine in it, which does what src/worker.js does. crash() ends it as a
 *  browser would: an error event, and no answer to anything still waiting. */
function engineWorker() {
  const listeners = { message: [], error: [], messageerror: [] }, engine = newEngine();
  const emit = (type, event) => listeners[type].forEach(fn => fn(event));
  let queue = Promise.resolve(), dead = false;
  const answer = async msg => {
    let data;
    try {
      const args = msg.op === 'ingest' ? [await Promise.all(msg.args[0].map(readInput))] : msg.args;
      data = structuredClone(engine.handle({ ...msg, args }));
    } catch (error) { data = { id: msg.id, ok: false, error: error.message }; }
    if (!dead) emit('message', { data });
  };
  queueMicrotask(() => emit('message', { data: { ready: true } }));
  return {
    addEventListener: (type, fn) => listeners[type].push(fn),
    postMessage(msg) { queue = queue.then(() => answer(msg)); },
    terminate() { dead = true; },
    crash() { if (!dead) { dead = true; emit('error', { message: 'out of memory', preventDefault() {} }); } },
  };
}
async function withWorkers(fn) {
  const had = 'Worker' in globalThis, before = globalThis.Worker;
  if (!had) globalThis.Worker = /** @type {any} */ (function Worker() {});
  try { return await fn(); } finally { if (had) globalThis.Worker = before; else delete globalThis.Worker; }
}
const workerClient = (options = {}) => {
  const worker = engineWorker();
  return { worker, client: createClient({ createWorker: () => worker, loadEngine: async () => newEngine(), ...options }) };
};
const csvFile = (name, ...rows) => Object.assign(new Blob([['Date,Description,Amount', ...rows].join('\n')]), { name });
const failure = promise => promise.then(() => 'answered', error => error.message);
/** A file on a disk: readable until it is not. */
function diskFile(name, ...rows) {
  const file = { name, gone: false, rows, arrayBuffer: async () => {
    if (file.gone) throw new DOMException('A requested file or directory could not be found at the time an operation was processed.', 'NotFoundError');
    return csvFile(name, ...file.rows).arrayBuffer();
  } };
  return file;
}

test('a worker that dies after a file was deleted or changed: no question is answered from the smaller ledger, until "New file"', () => withWorkers(async () => {
  for (const spoil of [file => { file.gone = true; }, file => { file.rows = ['2026-01-20,COFFEE,-6']; }]) {
    const { worker, client } = workerClient();
    const january = diskFile('jan.csv', '2026-01-20,COFFEE,-5');
    eq((await client.ingest([january])).run.ledger.rows, 1);
    spoil(january);
    worker.crash();
    const february = csvFile('feb.csv', '2026-02-20,TEA,-7');
    for (const ask of [() => client.ingest([february]), () => client.rows(), () => client.setOverride('tea', 'Dining'), () => client.quarantine()]) {
      ok(/no longer give the ledger on screen/.test(await failure(ask())), 'said, not answered');
    }
    // starting over works, and the correction made in between was not lost
    eq((await client.reset()).run.ledger.rows, 0);
    const state = await client.ingest([february]);
    eq([state.run.ledger.rows, state.results.byCategory], [1, [['Dining', 7]]]);
    client.close();
  }
}));

test('the in-process engine that does not load at first is still told everything when it does', () => withWorkers(async () => {
  let tries = 0;
  const { worker, client } = workerClient({ loadEngine: async () => { if (++tries <= 2) throw new Error('Failed to fetch'); return newEngine(); } });
  await client.ingest([csvFile('jan.csv', '2026-01-20,COFFEE,-5')]);
  worker.crash();
  eq(await failure(client.rows()), 'Failed to fetch');
  eq((await client.rows()).total, 1, 'the rows of the file imported before the crash');
  client.close();
}));

test('a file the browser cannot read (a folder, a deleted file) gets its line on the receipt and the others load', () => withWorkers(async () => {
  for (const client of [workerClient().client, createClient({ forceSync: true, loadEngine: async () => newEngine() })]) {
    const folder = diskFile('exports');
    folder.gone = true;
    const { run } = await client.ingest([folder, csvFile('ok.csv', '2026-01-20,COFFEE,-5')]);
    eq([run.ledger.rows, run.files.map(file => file.loaded)], [1, [0, 1]]);
    ok(/The file could not be read. It may be a folder/.test(run.files[0].error), run.files[0].error);
    ok(/The file could not be read. It may be a folder/.test(await failure(client.ingest([folder]))), 'alone it is an error in the same words');
    client.close();
  }
}));

test('close() with the engine in the page: a call that waits is refused, not answered by a new, empty engine', async () => {
  const client = createClient({ forceSync: true, loadEngine: async () => newEngine() });
  await client.ingest([csvFile('jan.csv', '2026-01-20,COFFEE,-5')]);
  const waiting = [failure(client.rows()), failure(client.ingest([csvFile('feb.csv', '2026-02-20,TEA,-7')]))];
  client.close();
  eq(await Promise.all(waiting), ['The engine client was closed.', 'The engine client was closed.']);
});

test('random sessions through the client, the worker dying at any moment: every answer is the one a worker that lived would give', () => withWorkers(async () => {
  const timeless = value => said(value).replace(/"(ms|totalMs)":[\d.]+/g, '');
  for (let s = 0; s < Math.ceil(SESSIONS / 3); s++) {
    const r = random(SEED + 50_000 + s), files = makeFiles(r).map(file => (file.text === undefined ? file : Object.assign(new Blob([file.text]), { name: file.name })));
    const steps = Array.from({ length: 12 }, () => makeStep(r, files)).filter(([op]) => op !== 'restore');
    const died = workerClient(), lived = workerClient(), dies = r.int(steps.length), midway = r.chance(0.5);
    const asked = client => steps.flatMap(([op, ...args], at) => {
      const calls = op === 'correct' ? [client.setOverride('consum madrid', args[1])] : op === 'lift' ? [client.setOverride('consum madrid', null)] : [client[op](...args)];
      if (at % 3 === 0) calls.push(client.rows({}, { limit: 1e9 }), client.quarantine(0, 1e9), client.explain(0));
      return calls;
    }).map(call => call.then(timeless, error => `refused: ${error.message}`));
    const expected = asked(lived.client), got = asked(died.client);
    if (midway) await got[Math.min(dies, got.length - 1)];
    died.worker.crash();
    const [a, b] = [await Promise.all(got), await Promise.all(expected)];
    const at = a.findIndex((text, k) => text !== b[k]);
    ok(at === -1, `session ${s}, answer ${at}: ${a[at]?.slice(0, 300)} instead of ${b[at]?.slice(0, 300)}`);
    eq(died.client.mode, 'in-process');
    died.client.close(); lived.client.close();
  }
}));

// ---------- what a file's bytes are taken for ----------

/** Text → Shift-JIS, by asking the platform's decoder what every one- and two-byte code means. */
const shiftJis = (() => {
  let table = null;
  const decoder = () => { try { return new TextDecoder('shift_jis', { fatal: true }); } catch { return null; } };
  return text => {
    const decode = decoder();
    if (!decode) return null;                            // a Node built without the encoding tables
    if (!table) {
      table = new Map();
      const learn = (...bytes) => { try { const c = decode.decode(Uint8Array.from(bytes)); if (c.length === 1 && !table.has(c)) table.set(c, bytes); } catch { /* no such character */ } };
      for (let a = 0; a < 256; a++) learn(a);
      for (let a = 0x81; a <= 0x9f; a++) for (let b = 0x40; b <= 0xfc; b++) learn(a, b);
      for (let a = 0xe0; a <= 0xfc; a++) for (let b = 0x40; b <= 0xfc; b++) learn(a, b);
    }
    return Uint8Array.from([...text].flatMap(c => table.get(c)));
  };
})();
const statementOf = (...descriptions) => ['Date,Description,Amount', ...descriptions.map((text, k) => `2026-01-${two(10 + k)},${text},-5.00`), ''].join('\n');
const importBytes = async (engine, name, bytes) => engine.ingest([await readInput(Object.assign(new Blob([bytes]), { name }))]);

test('a Shift-JIS export is read as Japanese, and says so', async () => {
  // ソ, 表 and ポ hold the byte of a backslash or a pipe
  const names = ['セブンイレブン 渋谷店', 'ソ表ポ|', '東京電力', 'ﾓﾊﾞｲﾙ JR東日本', 'ドン・キホーテ'];
  const bytes = shiftJis(statementOf(...names));
  if (!bytes) return;
  const engine = newEngine(), { run } = await importBytes(engine, 'visa.csv', bytes);
  eq(engine.rows({}, { order: 'asc' }).rows.map(row => row.description), names);
  eq(run.files[0].format.notes, ['the file is not UTF-8 and was read as Shift-JIS (Japanese)']);
});

test('Western text is never taken for Japanese, though its bytes are often valid Shift-JIS', () => {
  const words = ['Cr\xe9dito', 'N\xf3mina', 'McDonald\x92s', '\x93Casa Lola\x94', '\xc9PICERIE', '\xc9P\xc9E', 'M\xfcller', 'Fjallr\xe4ven', '5\x80', '\x96', 'CAF\xc9', '\xd1and\xfa', '\x8cuvre'];
  const older = ['\x83PICERIE', '\x83P\x83E', 'Cr\x82dito', 'M\x81ller', '\x8fR\xd3D\xa3O'];   // Mac Roman, DOS, Windows-1250
  const r = random(SEED);
  for (let k = 0; k < 3000; k++) {
    const list = k % 2 ? words : words.concat(older);
    const text = statementOf(...Array.from({ length: 1 + r.int(5) }, () => `${r.pick(list)} ${r.pick(list)} MADRID`));
    const { encoding } = decodeBytes(Uint8Array.from(text, c => c.charCodeAt(0)));
    ok(encoding !== 'shift_jis', JSON.stringify(text));
  }
});

test('two shops whose names differ only beyond ASCII stay two, whatever the encoding: their rows are not merged as duplicates', async () => {
  // half-width katakana, "denkiya" and "donkiya", in Shift-JIS; and star/moon in GBK
  for (const [one, other] of [['\xc3\xde\xdd\xb7\xc0\xde\xb2', '\xc4\xde\xdd\xb7\xc0\xde\xb2'], ['\xd0\xc7\xb0\xcd\xbf\xcb\xbf\xa7\xb7\xc8', '\xd4\xc2\xb0\xcd\xbf\xcb\xbf\xa7\xb7\xc8']]) {
    const engine = newEngine(), bytes = text => Uint8Array.from(statementOf(text), c => c.charCodeAt(0));
    await importBytes(engine, 'one.csv', bytes(one));
    const { run, results } = await importBytes(engine, 'other.csv', bytes(other));
    eq([run.ledger.rows, results.summary.expenses], [2, 10]);
    ok(/looks like another encoding/.test(run.files[0].format.notes[0]), String(run.files[0].format.notes));
  }
});

test('one file saved in two encodings under one name: each receipt says how its own bytes were read', async () => {
  const text = 'Date,Description,Amount\n2026-01-20,CAF\xc9,-5\n2026-13-20,X,-5\n';
  const versions = { western: Uint8Array.from(text, c => c.charCodeAt(0)), utf8: new TextEncoder().encode(text) };
  for (const order of [['western', 'utf8'], ['utf8', 'western'], ['western', 'utf8', 'western']]) {
    const engine = newEngine();
    for (const version of order) await importBytes(engine, 'a.csv', versions[version]);
    const { run } = engine.state();
    eq(run.files.map(file => file.format.notes.some(note => /read as Windows-1252/.test(note))), order.map(version => version === 'western'), order.join());
    eq([run.ledger.rows, run.quarantine.total], [1, 1], 'one row, and one row set aside, listed once');
  }
});

// ---------- the exported CSV in somebody's spreadsheet ----------

/** The cells a spreadsheet makes of a CSV when it splits at `separator`: a quote counts only at
 *  the start of a cell, and control characters are dropped. */
function spreadsheetCells(csv, separator) {
  const cells = [];
  for (let i = 0; i <= csv.length;) {
    let cell = '';
    if (csv[i] === '"') {
      for (i++; i < csv.length && !(csv[i] === '"' && csv[i + 1] !== '"'); i++) { cell += csv[i]; if (csv[i] === '"') i++; }
      i++;
    }
    while (i < csv.length && csv[i] !== separator && csv[i] !== '\n' && csv[i] !== '\r') cell += csv[i++];
    cells.push(cell.replace(/[\0-\x1f]/g, '').trim());
    i++;
  }
  return cells;
}

test('no description becomes a formula in the exported CSV, whichever separator the spreadsheet splits at', () => {
  const r = random(SEED), pieces = ['=1+1', '+1', '-1+1', '@SUM(1)', '\uff1d1', ';', ';', '\t', '\n', '\r', '"', ' ', ',', 'CAFE', "=cmd|'/C calc'!A0", '\0', '\x01', "'", 'x'];
  const texts = ['CAFE;=1+1;x', 'CAFE\t=1+1', '\0=1+1', 'a;"=1+1";b', 'CAFE\n=1+1;x'];
  for (let k = 0; k < 4000; k++) texts.push(Array.from({ length: 1 + r.int(6) }, () => r.pick(pieces)).join(''));
  for (const text of texts) {
    const engine = newEngine();
    engine.ingest([{ name: 'a.csv', text: `Date,Description,Amount\n2026-01-20,"${text.replaceAll('"', '""')}",5` }]);
    const { rows } = engine.rows();
    const csv = ledgerCSV(rows, ['date', 'description', 'merchant', 'amount']);
    for (const separator of [',', ';', '\t']) {
      const live = spreadsheetCells(csv, separator).filter(cell => /^[=+\-@\uff1d]/.test(cell));
      eq(live, [], `${JSON.stringify(text)} split at ${JSON.stringify(separator)}: ${JSON.stringify(csv)}`);
    }
  }
  // an ordinary description is left as it is, and a long one takes no time
  for (const text of ['LIDL; MADRID', 'A - B', 'C&A 1+1', 'x=y', 'ref: -5']) eq(guardFormula(text), text);
  const started = Date.now();
  eq(guardFormula(`x${'\n '.repeat(500_000)}=1`).length, 1_000_004);
  ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
});

test('an amount cell of a hundred thousand letters is refused at once', () => {
  const engine = newEngine(), started = Date.now();
  const { run } = engine.ingest([{ name: 'a.csv', text: `Date,Description,Amount\n2026-01-01,A,${'a'.repeat(100_000)}!5\n2026-01-02,B,US$-5\n` }]);
  eq([run.ledger.rows, run.quarantine.byReason], [1, { bad_amount: 1 }]);
  ok(Date.now() - started < 3000, `${Date.now() - started} ms`);     // 14 seconds before there was a limit
});

test('the month in an insight is one of this calendar in every locale', () => {
  for (let m = 1; m <= 12; m++) eq(gregorianMonth(`2026-${two(m)}`), monthName(`2026-${two(m)}`), 'the first version\'s word');
  eq(gregorianMonth('2026-03', 'fa-IR'), gregorianMonth('2026-03', 'fa-IR-u-ca-gregory'));
  ok(gregorianMonth('2026-03', 'fa-IR') !== new Date('2026-03-01T00:00:00Z').toLocaleString('fa-IR-u-ca-persian', { month: 'long', timeZone: 'UTC' }));
});
