// Test fixtures: contract-shaped ledgers built straight from v1's loadTransactions(), so
// the batch and the kernels can be tested without the ingest stream (and so a kernel
// failure can never be an ingest bug in disguise).
import { loadTransactions } from '../src/csv.js';
import { generateSampleCSV } from '../src/sample.js';

const DAY_MS = 86_400_000;
const toDay = date => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / DAY_MS;

/**
 * v1 rows [{ date, description, amount }] → a ledger in canonical order
 * (day asc, then description by plain <, then cents asc), one synthetic source file.
 * `line` is the row's position in the input + 2 (line 1 is the header).
 */
export function ledgerFromRows(rows, name = 'fixture.csv') {
  const items = rows.map((r, i) => ({ day: toDay(r.date), cents: Math.round(r.amount * 100), description: r.description, line: i + 2 }));
  items.sort((a, b) =>
    a.day - b.day ||
    (a.description < b.description ? -1 : a.description > b.description ? 1 : 0) ||
    a.cents - b.cents);

  const n = items.length;
  const day = new Int32Array(n), cents = new Float64Array(n), desc = new Uint32Array(n);
  const src = new Uint32Array(n), line = new Uint32Array(n);
  const dict = [], codes = new Map();
  let hash = 0x811c9dc5;                              // FNV-1a over the canonical content, fixture-only
  const mix = text => { for (let k = 0; k < text.length; k++) hash = Math.imul(hash ^ text.charCodeAt(k), 0x01000193); };
  items.forEach((it, i) => {
    let code = codes.get(it.description);
    if (code === undefined) { code = dict.length; dict.push(it.description); codes.set(it.description, code); }
    day[i] = it.day; cents[i] = it.cents; desc[i] = code; line[i] = it.line;
    mix(`${it.day}|${it.cents}|${it.description}\n`);
  });
  const receipt = { file: 0, name, size: 0, rowsRead: n, loaded: n, duplicates: 0, quarantined: 0, format: null };
  return { n, day, cents, desc, dict, src, line, files: [receipt], quarantine: [], quarantineKeys: new Set(), checksum: n ? (hash >>> 0).toString(16).padStart(8, '0') : '' };
}

/** The ledger of one generated sample statement (≈380 rows for the default 12 months). */
export function sampleLedger({ seed = 42, months = 12, endDate = '2026-09-30' } = {}) {
  return ledgerFromRows(loadTransactions(generateSampleCSV({ seed, months, endDate })), `sample-${seed}.csv`);
}

/**
 * A larger ledger with realistic cardinality: `accounts` sample statements laid over the
 * same period, each description suffixed with a branch number. The suffix is dropped by
 * merchantKey(), so descriptions multiply while merchants stay the same, which is what
 * the dictionary is for. ≈380 rows per account-year.
 */
export function scaledLedger({ rows = 100_000, seed = 1, months = 24, branches = 400 } = {}) {
  const out = [];
  for (let account = 0; out.length < rows; account++) {
    const txs = loadTransactions(generateSampleCSV({ seed: seed + account, months }));
    for (const t of txs) {
      if (out.length === rows) break;
      const branch = 1000 + ((account * 7919 + out.length) % branches);
      out.push({ date: t.date, description: `${t.description} ${branch}`, amount: t.amount });
    }
  }
  return ledgerFromRows(out, `scaled-${rows}.csv`);
}

/** A few override maps the oracle tests cycle through (all merchants exist in the sample). */
export const OVERRIDE_SETS = [
  {},
  { 'mercadona madrid': 'Dining', 'glovo app order': 'Groceries' },
  { 'nomina acme consulting': 'Other', 'bizum from laura': 'Shopping', netflix: 'Education', 'not in the data': 'Health' },
  { 'iberdrola clientes electric': 'Income', 'apple store puerta': 'Subscriptions', 'refund amazon eu': 'Travel' },
];
