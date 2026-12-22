// Detection kernels vs. their oracle: the v1 functions in src/analyze.js run on row objects.
// Every comparison is JSON equality (entries, order, rounded numbers, strings), with only
// the kernels' extra lineage fields (`id`, `file` and `line` on anomalies, `ids` on recurring) set aside.
import { test, eq, ok } from './harness.js';
import { loadTransactions } from '../src/csv.js';
import { categorizeAll, merchantKey, CATEGORY_NAMES } from '../src/categorize.js';
import { summarize, monthlyByCategory, detectRecurring, detectAnomalies, buildInsights } from '../src/analyze.js';
import { generateSampleCSV } from '../src/sample.js';
import { kDetectRecurring, kDetectAnomalies, kBuildInsights, completeMonths, medianOf, selectInPlace } from '../src/engine/detect.js';
import { buildBatch, toRows, applyOverride } from '../src/engine/batch.js';
import { kSummarize, kMonthlyByCategory } from '../src/engine/kernels.js';
import { ledgerFromRows, sampleLedger, scaledLedger, OVERRIDE_SETS } from './fixtures.js';

// ---- a contract-shaped batch built from v1 rows, independent of src/engine/batch.js ----

const toDay = date => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86_400_000;
const isoDay = day => new Date(day * 86_400_000).toISOString().slice(0, 10);
const canonical = (a, b) =>
  (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
  (a.description < b.description ? -1 : a.description > b.description ? 1 : 0) ||
  a.amount - b.amount;

/** v1 rows { date, description, amount, merchant, category } → batch. `sort: false` keeps the given order. */
function batchOf(rows, { sort = true } = {}) {
  const txs = sort ? [...rows].sort(canonical) : rows;
  const n = txs.length;
  const batch = {
    n, day: new Int32Array(n), cents: new Float64Array(n), desc: new Uint32Array(n), dict: [],
    merchant: new Uint32Array(n), merchants: [], cat: new Uint8Array(n), months: [], monthStart: null,
    // lineage, as buildBatch carries it: one source file, rows on the lines after its header
    src: new Uint32Array(n), line: Uint32Array.from({ length: n }, (_, i) => i + 2), fileNames: ['batch.csv'],
  };
  const descCode = new Map(), merchantCode = new Map(), starts = [];
  const code = (map, list, s) => {
    if (!map.has(s)) { map.set(s, list.length); list.push(s); }
    return map.get(s);
  };
  txs.forEach((t, i) => {
    batch.day[i] = toDay(t.date);
    batch.cents[i] = Math.round(t.amount * 100);
    batch.desc[i] = code(descCode, batch.dict, t.description);
    batch.merchant[i] = code(merchantCode, batch.merchants, t.merchant);
    batch.cat[i] = CATEGORY_NAMES.indexOf(t.category);
    if (batch.months.at(-1) !== t.date.slice(0, 7)) { batch.months.push(t.date.slice(0, 7)); starts.push(i); }
  });
  batch.monthStart = Uint32Array.from([...starts, n]);
  return batch;
}

/** What toRows(batch) gives v1: the five v1 fields, amount = cents / 100. */
const rowsOf = b => Array.from({ length: b.n }, (_, i) => ({
  date: isoDay(b.day[i]),
  description: b.dict[b.desc[i]],
  amount: b.cents[i] / 100,
  merchant: b.merchants[b.merchant[i]],
  category: CATEGORY_NAMES[b.cat[i]],
}));

const mk = (date, description, amount, category = 'Other') => ({ date, description, amount, merchant: merchantKey(description), category });
const sample = (opts, overrides = {}) => batchOf(categorizeAll(loadTransactions(generateSampleCSV(opts)), overrides));

// The kernels' output minus the lineage fields v1 does not have: `id`/`ids` (row indices)
// and, on anomalies, the `file` and `line` the row was loaded from.
const bare = entries => entries.map(({ id, ids, file, line, ...rest }) => rest);

/** eq() for long lists: on a mismatch, name the first entry that differs instead of printing both lists. */
function same(actual, expected, label) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return;
  const at = actual.findIndex((entry, i) => JSON.stringify(entry) !== JSON.stringify(expected[i]));
  const i = at === -1 ? actual.length : at;
  throw new Error(`${label}: ${actual.length} entries vs v1's ${expected.length}; entry ${i} is ${JSON.stringify(actual[i])}, v1 has ${JSON.stringify(expected[i])}`);
}

/** Run all three kernels and the three v1 functions on the same table and demand equal JSON. */
function checkParity(batch, label, { recurringOpts, anomalyOpts } = {}) {
  const rows = rowsOf(batch);
  const recurring = kDetectRecurring(batch, recurringOpts), v1Recurring = detectRecurring(rows, recurringOpts);
  same(bare(recurring), v1Recurring, `${label}: recurring`);
  const anomalies = kDetectAnomalies(batch, anomalyOpts), v1Anomalies = detectAnomalies(rows, anomalyOpts);
  same(bare(anomalies), v1Anomalies, `${label}: anomalies`);
  const monthly = monthlyByCategory(rows), summary = summarize(rows);
  const insights = kBuildInsights(batch, { summary, recurring, anomalies, monthly });
  const v1Insights = buildInsights(rows, { recurring: v1Recurring, anomalies: v1Anomalies, monthly });
  same(insights, v1Insights, `${label}: insights`);
  checkLineage(batch, rows, recurring, anomalies, label);
  return { rows, recurring, anomalies, insights };
}

/** `ids` / `id` must point at the rows the entry was computed from, and an anomaly's
 *  `file` and `line` must be that row's own. */
function checkLineage(batch, rows, recurring, anomalies, label) {
  for (const r of recurring) {
    const expected = rows.flatMap((t, i) => (t.merchant === r.merchant && t.amount < 0 ? [i] : []));
    eq(r.ids, expected, `${label}: ids of ${r.merchant}`);
    eq(r.ids.length, r.occurrences, `${label}: occurrences of ${r.merchant}`);
    eq(rows[r.ids.at(-1)].date, r.lastDate, `${label}: last charge of ${r.merchant}`);
  }
  for (const a of anomalies) {
    const { id, file, line, score, typical, multiple, ...row } = a;
    eq(row, rows[id], `${label}: anomaly row ${id}`);
    eq([file, line], [batch.fileNames[batch.src[id]], batch.line[id]], `${label}: anomaly lineage ${id}`);
  }
}

// ---- oracle: the sample generator ----

const OVERRIDES = {
  'mercadona madrid': 'Dining', 'netflix': 'Other', 'glovo app order': 'Shopping',
  'iberdrola clientes electric': 'Housing', 'apple store puerta': 'Education', 'dia supermercado': 'Health',
};
const SAMPLE_OPTS = [];
for (let seed = 1; seed <= 48; seed++) {
  SAMPLE_OPTS.push({ seed, months: [12, 6, 18, 3, 24, 9, 4, 14][seed % 8], endDate: ['2026-09-30', '2026-02-28', '2025-12-15', '2024-03-01'][seed % 4] });
}

test('kernels equal v1 on 48 sample seeds (recurring, anomalies, insights)', () => {
  let recurring = 0, anomalies = 0, insights = 0;
  for (const opts of SAMPLE_OPTS) {
    const out = checkParity(sample(opts), `seed ${opts.seed}`);
    recurring += out.recurring.length; anomalies += out.anomalies.length; insights += out.insights.length;
  }
  // Guard against a vacuous pass: the seeds must actually produce detections.
  ok(recurring > 300 && anomalies > 50 && insights > 150, `thin coverage: ${recurring} recurring, ${anomalies} anomalies, ${insights} insights`);
});

test('kernels equal v1 on 48 sample seeds with category overrides', () => {
  let moved = 0;
  for (const opts of SAMPLE_OPTS) {
    const plain = sample(opts), overridden = sample(opts, OVERRIDES);
    for (let i = 0; i < plain.n; i++) if (plain.cat[i] !== overridden.cat[i]) moved++;
    checkParity(overridden, `seed ${opts.seed} + overrides`);
  }
  ok(moved > 1000, `overrides moved only ${moved} rows`);
});

test('kernels equal v1 with non-default options', () => {
  for (const opts of SAMPLE_OPTS.slice(0, 12)) {
    const batch = sample(opts);
    checkParity(batch, `seed ${opts.seed} loose`, {
      recurringOpts: { minOccurrences: 2, maxAmountCv: 0.6 },
      anomalyOpts: { threshold: 2, minSamples: 3, minAmount: 5, minMultiple: 1.5 },
    });
    checkParity(batch, `seed ${opts.seed} strict`, {
      recurringOpts: { minOccurrences: 6, maxAmountCv: 0.01 },
      anomalyOpts: { threshold: 6, minSamples: 12, minAmount: 100, minMultiple: 4 },
    });
    checkParity(batch, `seed ${opts.seed} partial`, { recurringOpts: { minOccurrences: 1 }, anomalyOpts: { minSamples: 1 } });
  }
});

test('the default demo keeps every v1 detection and insight', () => {
  const { recurring, anomalies, insights } = checkParity(sample(), 'demo');
  const names = recurring.map(r => r.merchant);
  for (const expected of ['netflix', 'spotify stockholm', 'basic fit spain']) ok(names.includes(expected), `missing ${expected}`);
  ok(recurring.some(r => r.merchant.startsWith('disney') && !r.active), 'Disney+ should be detected as stopped');
  ok(recurring.find(r => r.merchant === 'netflix').priceChange > 0, 'Netflix price rise');
  ok(anomalies.some(a => a.description.includes('APPLE STORE')), 'Apple Store purchase should be flagged');
  ok(insights.some(i => /^Unusual:/.test(i.text)) && insights.some(i => /recurring charges/.test(i.text)), 'insights');
});

// ---- oracle: a scaled generator built to hit what the sample never does ----

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CADENCE_DAYS = [7, 14, 30, 31, 91, 365];
const SHOP_WORDS = ['MERCADONA', 'CAFE', 'UBER', 'AMAZON', 'FARMACIA', 'HOTEL', 'KIOSKO', 'ZARA', 'BAR', 'TALLER'];

const letters = k => String.fromCharCode(65 + (k % 26), 65 + (Math.floor(k / 26) % 26), 65 + (Math.floor(k / 676) % 26));

/**
 * Exactly `rows` v1 rows over `years` across about `merchants` merchants. Up to a quarter
 * of the merchants (and at most 40% of the rows) are subscriptions on six cadences: many
 * share a price so annual costs tie, some have all-digit names so their merchant keys are
 * array indices, some have a price rise, a wobbling amount, late or skipped charges, or a
 * same-day double charge. The rest is monthly income and ad-hoc spending, skewed towards
 * a few shops, with rare large outliers.
 */
export function scaledRows({ rows = 5000, seed = 1, merchants = 200, years = 3 } = {}) {
  const rand = mulberry32(seed);
  const int = n => Math.floor(rand() * n);
  const cents = (lo, hi) => Math.round(lo * 100 + rand() * (hi - lo) * 100) / 100;
  const first = toDay('2023-01-01'), span = Math.round(years * 365);
  const out = [];
  const add = (day, description, amount) => { if (day < first + span && amount) out.push({ date: isoDay(day), description, amount }); };

  // One subscription makes about 18 charges a year averaged over the six cadences.
  const subs = Math.max(4, Math.min(Math.round(merchants / 4), Math.floor((rows * 0.4) / (18 * years))));
  for (let s = 0; s < subs; s++) {
    const gap = CADENCE_DAYS[int(CADENCE_DAYS.length)];
    const name = s % 7 === 3 ? String(10 + s * 3) : `SUBSCRIPTION ${letters(s)} SERVICE`;
    const price = [4.99, 9.99, 9.99, 12.5, 29.99, 60][int(6)];
    const style = int(8);   // 0 price rise, 1 wobble, 2 jitter, 3 skips, 4 double charge, 5 stops early, else clean
    const stop = style === 5 ? first + int(span) : Infinity;
    for (let day = first + int(gap), k = 0; day < first + span && day < stop; day += gap, k++) {
      if (style === 3 && rand() < 0.3) continue;
      const amount = style === 0 && k >= 4 ? price + 2 : style === 1 ? cents(price * 0.7, price * 1.3) : price;
      add(style === 2 ? day + int(7) - 3 : day, name, -amount);
      if (style === 4 && rand() < 0.2) add(day, name, -amount);
    }
  }

  const shops = Array.from({ length: Math.max(1, merchants - subs) }, (_, m) => `${SHOP_WORDS[m % SHOP_WORDS.length]} ${letters(m)} LOCAL`);
  for (let day = first; day < first + span; day += 30) add(day + 27, 'NOMINA ACME PAYROLL', 2650);
  out.length = Math.min(out.length, rows);
  while (out.length < rows) {
    const day = first + int(span), shop = shops[Math.floor(rand() * rand() * shops.length)];
    if (rand() < 0.01) add(day, 'BIZUM FROM LAURA', cents(5, 60));
    else add(day, shop, -(rand() < 0.004 ? cents(150, 900) : cents(3, 45)));
  }
  return categorizeAll(out);
}

test('kernels equal v1 on scaled synthetic tables (ties, index-like merchants, doubles)', () => {
  const shapes = [
    { rows: 300, merchants: 20, years: 1 }, { rows: 2000, merchants: 60, years: 2 },
    { rows: 5000, merchants: 200, years: 3 }, { rows: 8000, merchants: 1500, years: 5 },
  ];
  let ties = 0, indexLike = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const shape = shapes[seed % shapes.length];
    const { recurring } = checkParity(batchOf(scaledRows({ ...shape, seed })), `scaled seed ${seed}`);
    ties += recurring.filter((r, i) => i && r.annualCost === recurring[i - 1].annualCost).length;
    indexLike += recurring.filter(r => /^\d+$/.test(r.merchant)).length;
  }
  ok(ties > 20 && indexLike > 10, `the generator should produce ties (${ties}) and index-like merchants (${indexLike})`);
});

test('kernels equal v1 on a 20,000-row table with overrides and loose options', () => {
  const rows = scaledRows({ rows: 20000, merchants: 800, years: 6, seed: 99 });
  const overrides = Object.fromEntries(rows.filter((_, i) => i % 9 === 0).map(t => [t.merchant, CATEGORY_NAMES[t.merchant.length % CATEGORY_NAMES.length]]));
  const batch = batchOf(categorizeAll(rows, overrides));
  checkParity(batch, '20k');
  checkParity(batch, '20k loose', { recurringOpts: { minOccurrences: 2, maxAmountCv: 0.5 }, anomalyOpts: { threshold: 2.5, minSamples: 3 } });
});

// ---- the v1 unit cases from tests/tests.js ----

test('kDetectRecurring finds a monthly subscription and its price rise', () => {
  const batch = batchOf(['01', '02', '03', '04', '05'].map((m, i) => mk(`2026-${m}-07`, 'NETFLIX.COM', i === 4 ? -15.99 : -13.99, 'Subscriptions')));
  const [r] = kDetectRecurring(batch, { maxAmountCv: 0.2 });
  eq([r.merchant, r.category, r.cadence, r.amount, r.annualCost, r.priceChange, r.active], ['netflix', 'Subscriptions', 'monthly', 15.99, 191.88, 2, true]);
  eq([r.occurrences, r.lastDate, r.nextDate, r.ids], [5, '2026-05-07', '2026-06-06', [0, 1, 2, 3, 4]]);
  checkParity(batch, 'netflix');
});

test('kDetectRecurring ignores irregular merchants', () => {
  const batch = batchOf(['2026-01-01', '2026-01-03', '2026-02-20', '2026-02-21'].map(d => mk(d, 'ZARA', -40)));
  eq(kDetectRecurring(batch), []);
  checkParity(batch, 'zara');
});

test('kDetectAnomalies flags a large outlier and names its row', () => {
  const batch = batchOf([12, 15, 9, 14, 11, 13, 10, 148].map((a, i) => mk(`2026-01-${String(i + 1).padStart(2, '0')}`, 'Glovo', -a, 'Dining')));
  const found = kDetectAnomalies(batch);
  eq(found, [{ date: '2026-01-08', description: 'Glovo', amount: -148, merchant: 'glovo', category: 'Dining', id: 7, file: 'batch.csv', line: 9, score: 45.7, typical: 12.5, multiple: 11.8 }]);
  checkParity(batch, 'glovo');
});

// ---- edge cases ----

test('empty batch, a single row and income only give v1\'s (empty) answers', () => {
  const tables = {
    empty: [],
    'one expense': [mk('2026-03-01', 'CAFE COMERCIAL', -4.5, 'Dining')],
    'one income': [mk('2026-03-28', 'NOMINA ACME', 2650, 'Income')],
    'income only': ['01', '02', '03', '04', '05', '06'].map(m => mk(`2026-${m}-28`, 'NOMINA ACME', 2650, 'Income')),
  };
  for (const [label, rows] of Object.entries(tables)) {
    const batch = batchOf(rows);
    eq(kDetectRecurring(batch), [], `${label}: recurring`);
    eq(kDetectAnomalies(batch), [], `${label}: anomalies`);
    checkParity(batch, label);
  }
  // Insights still report what they are handed when the table itself is empty.
  const given = { recurring: [{ merchant: 'netflix', active: true, annualCost: 191.88, priceChange: 2 }], anomalies: [], monthly: { months: [], series: {} } };
  eq(kBuildInsights(batchOf([]), given), buildInsights([], given));
  eq(kBuildInsights(batchOf(tables['income only']), given)[0], { tone: 'good', text: 'You kept 100% of your income (above the common 20% guideline).' });
});

test('a merchant needs exactly minOccurrences charges, no fewer', () => {
  const charges = n => batchOf(Array.from({ length: n }, (_, i) => mk(`2026-0${i + 1}-12`, 'SPOTIFY P2B7C9 STOCKHOLM', -10.99, 'Subscriptions')));
  eq(kDetectRecurring(charges(2)), []);
  eq(kDetectRecurring(charges(3)).map(r => [r.merchant, r.occurrences, r.cadence, r.confidence]), [['spotify stockholm', 3, 'monthly', 0.5]]);
  eq(kDetectRecurring(charges(3), { minOccurrences: 4 }), []);
  eq(kDetectRecurring(charges(4), { minOccurrences: 4 }).length, 1);
  for (const n of [2, 3, 4]) {
    checkParity(charges(n), `${n} charges`);
    checkParity(charges(n), `${n} charges, min 4`, { recurringOpts: { minOccurrences: 4 } });
  }
});

test('same-day duplicate charges make zero gaps, which do not count as intervals', () => {
  // Four charges, two of them on one day: three gaps (30, 0, 31) of which two count.
  const doubled = batchOf([mk('2026-01-07', 'HBO MAX', -8.99), mk('2026-02-06', 'HBO MAX', -8.99), mk('2026-02-06', 'HBO MAX', -8.99), mk('2026-03-09', 'HBO MAX', -8.99)]);
  eq(kDetectRecurring(doubled).map(r => [r.cadence, r.occurrences, r.ids]), [['monthly', 4, [0, 1, 2, 3]]]);
  checkParity(doubled, 'doubled');
  // Three charges on two days leave one counted gap: below minOccurrences - 1.
  const short = batchOf([mk('2026-01-07', 'HBO MAX', -8.99), mk('2026-01-07', 'HBO MAX', -8.99), mk('2026-02-06', 'HBO MAX', -8.99)]);
  eq(kDetectRecurring(short), []);
  checkParity(short, 'short');
  // Every charge on one day: no gaps at all, whatever minOccurrences says.
  const sameDay = batchOf(Array.from({ length: 5 }, () => mk('2026-01-07', 'HBO MAX', -8.99)));
  eq(kDetectRecurring(sameDay), []);
  for (const minOccurrences of [0, 1, 2, 3]) checkParity(sameDay, `same day, min ${minOccurrences}`, { recurringOpts: { minOccurrences } });
});

test('cadence edges: weekly, quarterly, yearly, half-day medians and stopped charges', () => {
  const every = (gap, n, description, from = '2024-01-05') => Array.from({ length: n }, (_, i) => mk(isoDay(toDay(from) + i * gap), description, -20));
  const rows = [
    ...every(7, 8, 'GYM WEEKLY'), ...every(91, 5, 'MOVISTAR QUARTERLY'), ...every(365, 3, 'AMAZON PRIME ANNUAL'),
    ...every(9, 4, 'NINE DAYS'), ...every(10, 4, 'TEN DAYS'), ...every(35, 4, 'THIRTYFIVE'), ...every(36, 4, 'THIRTYSIX'),
    // gaps 9 and 10 → median 9.5, outside weekly's tolerance by half a day
    mk('2024-01-01', 'HALF DAY', -5), mk('2024-01-10', 'HALF DAY', -5), mk('2024-01-20', 'HALF DAY', -5),
  ];
  const batch = batchOf(rows);
  const found = Object.fromEntries(kDetectRecurring(batch).map(r => [r.merchant, [r.cadence, r.active]]));
  eq(found, {
    'gym weekly': ['weekly', false], 'nine days': ['weekly', false], thirtyfive: ['monthly', false],
    'movistar quarterly': ['quarterly', false], 'amazon prime annual': ['yearly', true],
  });
  checkParity(batch, 'cadences');
});

test('amount variation is cut at maxAmountCv exactly where v1 cuts it', () => {
  // Three charges a, a, b have CV = |b - a| / (sqrt(3) * mean); walk b across the 0.2 line in cents.
  for (let b = 1300; b <= 1500; b++) {
    const batch = batchOf([mk('2026-01-05', 'VARIES', -10), mk('2026-02-05', 'VARIES', -10), mk('2026-03-05', 'VARIES', -b / 100)]);
    eq(bare(kDetectRecurring(batch)), detectRecurring(rowsOf(batch)), `b = ${b}`);
  }
  // With maxAmountCv = 0 only identical amounts pass, and float noise must not leak in.
  for (const amount of [-0.1, -13.99, -1234.56, -0.07]) {
    const batch = batchOf(Array.from({ length: 7 }, (_, i) => mk(`2026-0${i + 1}-05`, 'FIXED', amount)));
    checkParity(batch, `fixed ${amount}`, { recurringOpts: { maxAmountCv: 0 } });
  }
});

test('ties keep v1\'s object-key order: index-like merchant keys first, then first seen', () => {
  // Four subscriptions at the same price, so the stable sort leaves them in group order.
  const names = ['ZETA STREAM', '42', 'ALPHA BOX', '7'];
  const rows = names.flatMap((name, k) => ['01', '02', '03', '04'].map(m => mk(`2026-${m}-${10 + k}`, name, -9.99, 'Subscriptions')));
  const batch = batchOf(rows);
  eq(kDetectRecurring(batch).map(r => r.merchant), ['7', '42', 'zeta stream', 'alpha box']);
  checkParity(batch, 'key order');
});

test('anomaly baselines: merchant history first, category otherwise, v1\'s MAD fallbacks', () => {
  const day = i => isoDay(toDay('2026-01-01') + i);
  const rows = [
    // identical rent: MAD 0, so the spread falls back to a tenth of the mean
    ...Array.from({ length: 11 }, (_, i) => mk(day(i * 30), 'RENT LANDLORD', -950, 'Housing')), mk(day(331), 'RENT LANDLORD', -2800, 'Housing'),
    // a varying bill is judged against itself, not against its category
    ...[52, 61, 48, 95, 70, 66, 58].map((a, i) => mk(day(3 + i * 30), 'IBERDROLA ELECTRIC', -a, 'Utilities')), mk(day(215), 'IBERDROLA ELECTRIC', -310, 'Utilities'),
    // four charges are too few for a merchant baseline: the category's is used
    ...[8, 9, 7, 240].map((a, i) => mk(day(5 + i), 'SUSHI YA', -a, 'Dining')),
    ...[12, 15, 9, 14, 11, 13, 10].map((a, i) => mk(day(20 + i), 'GLOVO APP', -a, 'Dining')),
    // large but alone in its category: no baseline at all
    mk(day(40), 'UNIVERSITY TUITION', -1800, 'Education'),
    // below minAmount however extreme the score
    ...[1, 1, 1, 1, 1, 15].map((a, i) => mk(day(50 + i), 'KIOSKO', -a, 'Other')),
    mk(day(60), 'NOMINA ACME', 5000, 'Income'),
  ];
  const batch = batchOf(rows);
  const found = kDetectAnomalies(batch);
  // sushi ya: Dining median 11, MAD 2. iberdrola: its own median 63.5, MAD 9. rent: median 950, MAD 0 → mean / 10.
  eq(found.map(a => [a.merchant, a.amount, a.typical, a.score]), [['sushi ya', -240, 11, 77.2], ['iberdrola electric', -310, 63.5, 18.5], ['rent landlord', -2800, 950, 11.3]]);
  checkParity(batch, 'baselines');
  checkParity(batch, 'baselines, min 1', { anomalyOpts: { minSamples: 1, minAmount: 0 } });
});

test('medianOf selects the number a sort would put in the middle: random values, ties, runs, both parities', () => {
  let seed = 20261222;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  const sortedMedian = values => {
    const s = Float64Array.from(values).sort(), mid = s.length >> 1;
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };
  const shapes = [
    n => Array.from({ length: n }, () => Math.round(rand() * 1e6) / 100),      // amounts
    n => Array.from({ length: n }, () => Math.floor(rand() * 3)),             // almost all ties
    n => Array.from({ length: n }, () => 9.99),                               // one value (rent)
    n => Array.from({ length: n }, (_, i) => i),                              // already sorted
    n => Array.from({ length: n }, (_, i) => n - i),                          // reversed
    n => Array.from({ length: n }, (_, i) => (i % 2 ? 1e9 : rand())),         // two clusters
    n => Array.from({ length: n }, (_, i) => (i < n / 2 ? i : n - i)),        // organ pipe
  ];
  let checked = 0;
  for (const shape of shapes) {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 16, 17, 100, 101, 1000, 4097]) {
      const values = shape(n), work = Float64Array.from(values);
      eq(medianOf(work, n), sortedMedian(values), `n = ${n}`);
      eq(Array.from(work).sort((a, b) => a - b), [...values].sort((a, b) => a - b), 'it reorders and loses nothing');
      checked++;
    }
  }
  eq(checked, 98);
  // If the rounds run out (values arranged against the pivot), what is left is sorted: the
  // answer is the same with no rounds at all, with one, and with a few.
  for (const rounds of [0, 1, 2, 5]) {
    for (const shape of shapes) {
      const values = shape(501), work = Float64Array.from(values), k = 250;
      selectInPlace(work, 0, 500, k, rounds);
      eq(work[k], [...values].sort((a, b) => a - b)[k], `rounds = ${rounds}`);
      ok(work.subarray(0, k).every(x => x <= work[k]) && work.subarray(k + 1).every(x => x >= work[k]), 'smaller before, larger after');
    }
  }
  // Only the first `len` values are looked at: the scratch array is longer than most groups.
  const scratch = Float64Array.from([5, 1, 3, 1e12, -1e12]);
  eq([medianOf(scratch, 3), scratch[3], scratch[4]], [3, 1e12, -1e12]);
});

test('anomalies with equal scores stay in row order, as v1\'s stable sort leaves them', () => {
  const rows = [];
  for (let i = 0; i < 12; i++) rows.push(mk(isoDay(toDay('2026-01-01') + i), 'CAFE COMERCIAL', -(10 + (i % 3)), 'Dining'));
  for (const d of ['2026-02-03', '2026-02-01', '2026-02-02']) rows.push(mk(d, 'CAFE COMERCIAL', -90, 'Dining'));
  const batch = batchOf(rows);
  eq(kDetectAnomalies(batch).map(a => [a.id, a.date]), [[12, '2026-02-01'], [13, '2026-02-02'], [14, '2026-02-03']]);
  checkParity(batch, 'score ties');
});

test('a recurring charge reports its latest category, and cent-sized price changes fall where v1 puts them', () => {
  // Re-categorised half-way through: the last charge decides.
  const moved = batchOf(['01', '02', '03', '04'].map((m, i) => mk(`2026-${m}-12`, 'SPOTIFY P2B7C9 STOCKHOLM', -10.99, i < 2 ? 'Other' : 'Subscriptions')));
  eq(kDetectRecurring(moved).map(r => r.category), ['Subscriptions']);
  checkParity(moved, 'moved');
  // |now - first| > 0.01 is a float comparison: 0.02 - 0.01 is exactly 0.01 (no change),
  // 1.01 - 1 is a hair above it (a change).
  const rise = (from, to) => batchOf(['01', '02', '03', '04'].map((m, i) => mk(`2026-${m}-12`, 'TINY', i < 3 ? -from : -to)));
  eq(kDetectRecurring(rise(0.01, 0.02), { maxAmountCv: 1 })[0].priceChange, 0);
  eq(kDetectRecurring(rise(1, 1.01))[0].priceChange, 0.01);
  for (let c = 1; c <= 300; c++) {
    for (const step of [1, 2]) {
      const batch = rise(c / 100, (c + step) / 100);
      same(bare(kDetectRecurring(batch, { maxAmountCv: 5 })), detectRecurring(rowsOf(batch), { maxAmountCv: 5 }), `${c} + ${step} cents`);
    }
  }
});

test('anomaly cut-offs sit exactly on v1\'s: score strictly above, amount and multiple at least', () => {
  // Seven charges of 8 and one of 20: the multiple is exactly 2.5 and the amount exactly minAmount.
  const batch = batchOf([8, 8, 8, 8, 8, 8, 8, 20].map((a, i) => mk(`2026-01-0${i + 1}`, 'CAFE COMERCIAL', -a, 'Dining')));
  eq(kDetectAnomalies(batch).map(a => [a.amount, a.multiple]), [[-20, 2.5]]);
  eq(kDetectAnomalies(batch, { minAmount: 20.01 }), []);
  eq(kDetectAnomalies(batch, { minMultiple: 2.51 }), []);
  // The MAD is 0 here, so the spread is mean / 10 and the score is this expression to the bit.
  const score = (0.6745 * (20 - 8)) / (((8 * 7 + 20) / 8) * 0.1);
  eq(kDetectAnomalies(batch, { threshold: score }), []);
  eq(kDetectAnomalies(batch, { threshold: score - 1e-9 }).length, 1);
  for (const anomalyOpts of [{}, { minAmount: 20.01 }, { minMultiple: 2.51 }, { threshold: score }, { threshold: score - 1e-9 }]) {
    checkParity(batch, `cut-offs ${JSON.stringify(anomalyOpts)}`, { anomalyOpts });
  }
});

test('a zero-MAD baseline takes its mean in row order, like v1', () => {
  // With most charges identical the spread is mean / 10, and a float mean depends on the
  // order of its additions. The threshold is v1's own score for the largest charge, so
  // that charge is flagged only by a kernel whose mean differs from v1's in the last bit.
  const rand = mulberry32(11);
  const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
  let orderMatters = 0;
  for (let trial = 0; trial < 200; trial++) {
    const base = 1 + Math.floor(rand() * 2000);
    const amounts = [0, 0, 0, 0, 0, ...Array.from({ length: 4 }, () => 1 + Math.floor(rand() * 5000))].map(extra => (base + extra) / 100);
    for (let i = amounts.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [amounts[i], amounts[j]] = [amounts[j], amounts[i]]; }
    const score = xs => (0.6745 * (Math.max(...xs) - base / 100)) / (mean(xs) * 0.1);
    if (score([...amounts].sort((a, b) => a - b)) > score(amounts)) orderMatters++;
    const batch = batchOf(amounts.map((a, i) => mk(isoDay(toDay('2026-01-01') + i), 'RENT LANDLORD', -a, 'Housing')));
    const anomalyOpts = { threshold: score(amounts), minAmount: 0, minMultiple: 0 };
    same(bare(kDetectAnomalies(batch, anomalyOpts)), detectAnomalies(rowsOf(batch), anomalyOpts), `trial ${trial}`);
  }
  ok(orderMatters > 10, `only ${orderMatters} of 200 tables had an order-sensitive mean`);
});

test('insights: every sentence v1 can write comes out the same', () => {
  const KINDS = {
    'kept, good': /^You kept \d+% of your income \(above the common 20% guideline\)\.$/,
    'kept, neutral': /^You kept \d+% of your income\.$/,
    'kept, bad': /^You kept -\d+% of your income \(spending exceeded income\)\.$/,
    recurring: /^\d+ active recurring charges add up to .+ per year\.$/,
    raised: /^.+ has gone up by .+ since your first charge\.$/,
    rose: /^\w+ rose \d+% in \S+ versus your average\.$/,
    fell: /^\w+ fell \d+% in \S+ versus your average\.$/,
    unusual: /^Unusual: .+ at .+ on \d{4}-\d\d-\d\d, about [\d.]+× the usual amount\.$/,
    weekend: /^\d+% of your spending happens on weekends\.$/,
  };
  const seen = new Set();
  const note = out => out.insights.forEach(i => {
    const kind = Object.keys(KINDS).find(k => KINDS[k].test(i.text));
    ok(kind, `unrecognised insight: ${i.text}`);
    seen.add(kind);
  });
  const month = (m, extra = []) => [mk(`2026-${m}-28`, 'NOMINA ACME', 2000, 'Income'), mk(`2026-${m}-01`, 'RENT', -700, 'Housing'), ...extra];
  const food = (m, amount) => mk(`2026-${m}-15`, 'MERCADONA', -amount, 'Groceries');

  // savings above 20%, groceries up sharply in the last month
  note(checkParity(batchOf(['01', '02', '03', '04'].flatMap((m, i) => month(m, [food(m, i === 3 ? 400 : 200)]))), 'rose'));
  // groceries down in the last month
  note(checkParity(batchOf(['01', '02', '03', '04'].flatMap((m, i) => month(m, [food(m, i === 3 ? 80 : 200)]))), 'fell'));
  // kept between 0% and 20%
  note(checkParity(batchOf(['01', '02', '03'].flatMap(m => month(m, [food(m, 1100)]))), 'thin'));
  // spent more than earned
  note(checkParity(batchOf(['01', '02', '03'].flatMap(m => month(m, [food(m, 1900)]))), 'overspent'));
  // no income at all, and everything spent on Saturdays and Sundays (2026-01-03 is a Saturday)
  const weekends = Array.from({ length: 10 }, (_, i) => mk(isoDay(toDay('2026-01-03') + 7 * i + (i % 2)), 'TABERNA', -30, 'Dining'));
  note(checkParity(batchOf(weekends), 'weekends'));
  // 40% is not "more than 40%": two of five equal charges on a weekend
  const twoOfFive = ['2026-01-03', '2026-01-04', '2026-01-05', '2026-01-06', '2026-01-07'].map(d => mk(d, 'TABERNA', -25, 'Dining'));
  eq(checkParity(batchOf(twoOfFive), 'two of five').insights, []);
  // dates before 1970 still land on the right weekday (1969-12-27/28 was a weekend)
  note(checkParity(batchOf(['1969-12-27', '1969-12-28', '1969-12-29'].map(d => mk(d, 'TABERNA', -25, 'Dining'))), 'pre-epoch'));
  // subscriptions, a price rise and an anomaly
  note(checkParity(sample(), 'demo'));

  eq([...seen].sort(), Object.keys(KINDS).sort());
});

test('insight thresholds follow v1\'s float sums, not exact cents', () => {
  // Income 100.00 and spending of exactly 80.00 in cents is a 20% savings rate on paper.
  // v1 adds the amounts as floats; the kernel must land on the same side of 0.2 as v1 does,
  // whichever side that is, for many ways of splitting the 80.00.
  let good = 0, neutral = 0;
  const rand = mulberry32(7);
  for (let trial = 0; trial < 300; trial++) {
    const rows = [mk('2026-01-28', 'NOMINA ACME', 100, 'Income')];
    let left = 8000;
    for (let i = 0; left > 0; i++) {
      const c = Math.min(left, 1 + Math.floor(rand() * 900));
      rows.push(mk(`2026-01-${String(1 + (i % 27)).padStart(2, '0')}`, `SHOP ${String.fromCharCode(65 + (i % 26))}`, -c / 100));
      left -= c;
    }
    const batch = batchOf(rows);
    const given = { recurring: [], anomalies: [], monthly: monthlyByCategory(rowsOf(batch)) };
    const mine = kBuildInsights(batch, { ...given, summary: summarize(rowsOf(batch)) });
    eq(mine, buildInsights(rowsOf(batch), given), `trial ${trial}`);
    if (mine[0].tone === 'good') good++; else neutral++;
  }
  ok(good > 0 && neutral > 0, `expected v1 to fall on both sides of the 20% line (good ${good}, neutral ${neutral})`);
});

test('a table that is not day-sorted still gets v1\'s answer for that row order', () => {
  const rand = mulberry32(3);
  for (const opts of SAMPLE_OPTS.slice(0, 6)) {
    const rows = categorizeAll(loadTransactions(generateSampleCSV(opts)));
    for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
    checkParity(batchOf(rows, { sort: false }), `shuffled seed ${opts.seed}`);
  }
});

test('deliberate divergence: a merchant called "constructor" breaks v1, not the kernels', () => {
  // v1 groups into plain objects, so groups['constructor'] is Object itself and .push throws.
  const rows = ['01', '02', '03', '04', '05', '06'].map(m => mk(`2026-${m}-09`, 'Constructor', m === '06' ? -400 : -50, 'Housing'));
  let v1Error = '';
  try { detectRecurring(rows); } catch (e) { v1Error = e.message; }
  ok(/push is not a function/.test(v1Error), `v1 was expected to throw, got "${v1Error}"`);
  const batch = batchOf(rows);
  eq(kDetectRecurring(batch, { maxAmountCv: 2 }).map(r => [r.merchant, r.cadence, r.occurrences]), [['constructor', 'monthly', 6]]);
  eq(kDetectAnomalies(batch).map(a => [a.merchant, a.amount, a.typical]), [['constructor', -400, 50]]);
});

// ---- on the engine's own batch: buildBatch() from src/engine/batch.js, v1 on toRows(batch) ----

/**
 * Parity on a real batch, with each side fed the way its pipeline feeds it: the kernels
 * get kSummarize / kMonthlyByCategory, v1 gets its own monthlyByCategory(rows).
 */
function checkEngineParity(batch, label) {
  const rows = toRows(batch);
  const recurring = kDetectRecurring(batch), v1Recurring = detectRecurring(rows);
  same(bare(recurring), v1Recurring, `${label}: recurring`);
  const anomalies = kDetectAnomalies(batch), v1Anomalies = detectAnomalies(rows);
  same(bare(anomalies), bare(v1Anomalies), `${label}: anomalies`);
  eq(anomalies.map(a => a.id), v1Anomalies.map(a => a.id), `${label}: anomaly ids`);
  for (const r of recurring) {
    eq(r.ids, rows.filter(t => t.merchant === r.merchant && t.amount < 0).map(t => t.id), `${label}: ids of ${r.merchant}`);
  }
  const insights = kBuildInsights(batch, { summary: kSummarize(batch), recurring, anomalies, monthly: kMonthlyByCategory(batch) });
  same(insights, buildInsights(rows, { recurring: v1Recurring, anomalies: v1Anomalies, monthly: monthlyByCategory(rows) }), `${label}: insights`);
  return { recurring, anomalies, insights };
}

test('on buildBatch output: kernels equal v1(toRows(batch)) for 48 seeds, with and without overrides', () => {
  let detections = 0;
  for (const opts of SAMPLE_OPTS) {
    const ledger = sampleLedger(opts);
    const plain = checkEngineParity(buildBatch(ledger), `seed ${opts.seed}`);
    const overrides = { ...OVERRIDE_SETS[1 + (opts.seed % (OVERRIDE_SETS.length - 1))], ...(opts.seed % 2 ? OVERRIDES : {}) };
    const moved = checkEngineParity(buildBatch(ledger, overrides), `seed ${opts.seed} + overrides`);
    detections += plain.recurring.length + plain.anomalies.length + moved.recurring.length + moved.anomalies.length;
  }
  ok(detections > 800, `thin coverage: ${detections} detections`);
});

test('on buildBatch output: parity holds after applyOverride, on a scaled ledger and on an empty one', () => {
  const batch = buildBatch(sampleLedger());
  const before = JSON.stringify(checkEngineParity(batch, 'demo'));
  applyOverride(batch, 'glovo app order', 'Groceries');
  applyOverride(batch, 'netflix', 'Other');
  const during = checkEngineParity(batch, 'demo, two overrides');
  eq(during.recurring.find(r => r.merchant === 'netflix').category, 'Other');
  eq(during.anomalies.find(a => a.merchant === 'glovo app order').category, 'Groceries');
  applyOverride(batch, 'glovo app order', null);
  applyOverride(batch, 'netflix', null);
  eq(JSON.stringify(checkEngineParity(batch, 'demo, overrides lifted')), before);

  checkEngineParity(buildBatch(scaledLedger({ rows: 20000, seed: 5 })), 'scaled 20k');
  checkEngineParity(buildBatch(ledgerFromRows(scaledRows({ rows: 6000, merchants: 400, seed: 21 }))), 'synthetic 6k');

  const empty = buildBatch(ledgerFromRows([]));
  eq([kDetectRecurring(empty), kDetectAnomalies(empty)], [[], []]);
  checkEngineParity(empty, 'empty');
});

test('a kept memo changes no answer: after each category change the kernels give what they give from nothing, and what v1 gives', () => {
  for (const ledger of [sampleLedger(), scaledLedger({ rows: 8000, seed: 9 })]) {
    const batch = buildBatch(ledger), memo = {};
    const both = () => [kDetectRecurring(batch, undefined, memo), kDetectAnomalies(batch, undefined, memo)];
    const fresh = () => [kDetectRecurring(batch), kDetectAnomalies(batch)];
    eq(both(), fresh(), 'first use');
    const merchants = [...new Set([...kDetectRecurring(batch).map(r => r.merchant), ...kDetectAnomalies(batch).map(a => a.merchant), ...batch.merchants.slice(0, 12)])];
    merchants.forEach((merchant, k) => {
      applyOverride(batch, merchant, CATEGORY_NAMES[1 + (k % (CATEGORY_NAMES.length - 1))]);
      eq(both(), fresh(), `after correcting ${merchant}`);
    });
    checkEngineParity(batch, 'all corrected');     // v1 on the same rows
    eq(both(), fresh());
    for (const merchant of merchants) applyOverride(batch, merchant, null);
    eq(both(), fresh(), 'corrections lifted');
    // What comes back is the caller's to keep: changing it does not reach the memo.
    const [recurring] = both();
    if (recurring.length) { recurring[0].category = 'changed'; recurring[0].ids.length = 0; }
    eq(both(), fresh(), 'after a caller wrote to an answer');
  }
});

// ---- found by review ----
test('completeMonths drops a trailing partial month so the mover insight compares like with like', () => {
  const rows = [];
  for (let m = 1; m <= 9; m++) {
    const mm = String(m).padStart(2, '0');
    rows.push({ date: `2026-${mm}-03`, description: 'RENT LANDLORD', amount: -950 });
    rows.push({ date: `2026-${mm}-28`, description: 'MERCADONA MADRID', amount: m === 9 ? -400 : -200 });
    rows.push({ date: `2026-${mm}-${m === 2 ? 28 : 30}`, description: 'NOMINA ACME', amount: 2650 });
  }
  const full = buildBatch(ledgerFromRows(rows));
  const monthlyFull = kMonthlyByCategory(full);
  eq(completeMonths(full, monthlyFull), monthlyFull, 'a ledger that ends at a month end is left alone;');

  // the same account exported on 2 October: one coffee, no rent yet
  const partial = buildBatch(ledgerFromRows([...rows, { date: '2026-10-02', description: 'STARBUCKS', amount: -4 }]));
  const monthly = kMonthlyByCategory(partial);
  const trimmed = completeMonths(partial, monthly);
  eq(trimmed.months.at(-1), '2026-09');
  eq(Object.values(trimmed.series).every(v => v.length === trimmed.months.length), true);
  const text = m => kBuildInsights(partial, { recurring: [], anomalies: [], monthly: m }).map(i => i.text).join(' | ');
  ok(/Housing fell 100% in October/.test(text(monthly)), `untrimmed: ${text(monthly)}`);
  ok(!/October/.test(text(trimmed)) && /Groceries rose/.test(text(trimmed)), `trimmed: ${text(trimmed)}`);
  eq(completeMonths(buildBatch(ledgerFromRows([])), { months: [], series: {} }), { months: [], series: {} });
});

test('completeMonths: a month is complete when the last row falls in its final three days, in any month length', () => {
  const lastMonthKept = last => {
    const rows = [{ date: `${last.slice(0, 4)}-01-15`, description: 'RENT', amount: -950 }, { date: last, description: 'COFFEE', amount: -4 }];
    const batch = buildBatch(ledgerFromRows(rows));
    return completeMonths(batch, kMonthlyByCategory(batch)).months.at(-1) === last.slice(0, 7);
  };
  // 31 days: the 29th is in, the 28th is out; 30 days: 28th / 27th; February: 26th / 25th, 27th / 26th in a leap year
  eq(['2026-03-29', '2026-03-28', '2026-04-28', '2026-04-27', '2026-02-26', '2026-02-25', '2024-02-27', '2024-02-26']
    .map(lastMonthKept), [true, false, true, false, true, false, true, false]);
});
