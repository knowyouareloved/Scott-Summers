// The company snapshot: what tools/snapshot-rules.mjs lets into data/, and what the copying tool
// refuses. The figures here are invented; no invented figure may ever pass as a committed file.
import { test, eq, ok, throws } from './harness.js';
import { problems, isDay, BUDGET } from '../tools/snapshot-rules.mjs';

const TODAY = '2026-12-23';
const q = { q10: 2, q50: 4, q90: 6 };
const past = { n: 40, companies: 12, years: 4, inside: 31 };
const none = reason => ({ status: 'none', reason });
const company = (code, extra = {}) => ({
  code, name_en: `Test ${code}`, name_ja: `試験${code}`, sector: 'retail', fy_end: '2026-02-28', filed: '2026-05-20',
  doc_id: 'S100ABCD', standard: 'JGAAP',
  facts: { revenue: 1000, operating_income: 50, operating_margin: 0.05 },
  forecast: {
    revenue: { status: 'ok', method: 'rw', horizons: [{ h: 1, fy_end: '2027-02-28', q }, { h: 2, fy_end: '2028-02-29', q }] },
    operating_margin: none('short_history'), operating_income: none('short_history'),
  },
  ...extra,
});
const valid = () => ({
  schema: 'upstream-snapshot@1', synthetic: false, as_of: '2026-05-20', inputs: { panel: 'a'.repeat(64) },
  source: 'Source: EDINET', licence: 'PDL 1.0', notice: 'Not advice', sectors: { retail: { en: 'Retail', ja: '小売' } },
  record: { all: { revenue: { 1: past, 2: past } } }, companies: [company('3382'), company('509A')],
});
/** The complaints about a valid snapshot after one change. */
const after = change => { const s = valid(); change(s); return problems(JSON.stringify(s), { today: TODAY }); };

test('a snapshot in the agreed format has no problems', () => eq(after(() => {}), []));

test('each broken rule is named, and nothing else is', () => {
  const cases = [
    [s => { s.schema = 'upstream-snapshot@2'; }, /^schema: .*@2/],
    [s => { s.synthetic = true; }, /^synthetic: made-up/],
    [s => { delete s.synthetic; }, /synthetic is missing/],
    [s => { s.as_of = '2026-05-21'; }, /newest filing is from 2026-05-20/],
    [s => { s.source = 'somewhere'; }, /must credit EDINET/],
    [s => { s.companies[0].price = 2000; }, /company 3382: price is not in the format/],
    [s => { s.companies[0].aliases = []; }, /aliases is not in the format/],
    [s => { s.companies.reverse(); }, /out of order or twice/],
    [s => { s.companies[1] = s.companies[0]; }, /out of order or twice/],
    [s => { s.companies[0].code = '0101'; }, /not a TSE code/],
    [s => { s.companies[0].sector = 'banks'; }, /unknown sector banks/],
    [s => { s.companies[0].filed = '2026-02-01'; }, /filed after the year has ended/],
    [s => { s.companies[0].filed = '2027-01-01'; s.as_of = '2027-01-01'; }, /filed in the future/],
    [s => { s.companies[0].facts.revenue = 10.5; }, /whole yen above zero/],
    [s => { s.companies[0].facts.operating_margin = 0.5; }, /far from profit \/ revenue/],
    [s => { s.companies[0].facts.operating_margin = null; }, /there together/],
    [s => { s.companies[0].forecast.revenue.horizons[0].q = { ...q, q50: 9 }; }, /out of order/],
    [s => { s.companies[0].forecast.revenue.horizons[0].q = { ...q, q50: null }; }, /not a number/],
    [s => { s.companies[0].forecast.revenue.horizons[1].fy_end = '2029-02-28'; }, /cannot end on 2029/],
    [s => { s.companies[0].forecast.operating_margin = none(''); }, /no forecast and no reason/],
    [s => { s.record.all.revenue[1] = { ...past, inside: 99 }; }, /^record all revenue 1: 99 of 40/],
    [s => { s.record.all.revenue[1] = { ...past, n: 'many' }; }, /whole numbers/],
    [s => { s.record.all.revenue[1] = { ...past, companies: 41 }; }, /cannot be/],
    [s => { s.record.all.revenue[1] = { ...past, miss: 0.1 }; }, /miss is not in the format/],
    [s => { s.record.banks = {}; }, /unknown sector/],
    [s => { s.companies = []; }, /^companies: none/],
  ];
  for (const [change, expected] of cases) {
    const found = after(change);
    ok(found.length === 1 && expected.test(found[0]), `${expected}: ${JSON.stringify(found)}`);
  }
});

test('a forecast needs the record of all companies; a sector\'s own does not replace it', () => {
  eq(after(s => { s.record.retail = s.record.all; }), []);
  eq(after(s => { s.record = { retail: s.record.all }; }).length, 4);
  const found = after(s => { delete s.record.all.revenue[2]; });
  eq(found.map(line => line.replace(/^company \w+ /, '')), Array(2).fill('revenue year 2: a forecast without a record of all companies'));
  ok(after(s => { s.record = {}; }).length > 0);
});

test('a margin on the statement\'s own revenue is accepted', () => {
  eq(after(s => { s.companies[0].facts.operating_margin = 0.056; }), []);
});

test('a damaged file gives a complaint, never an exception', () => {
  for (const text of ['', '{', 'null', '[]', '"x"', '{"schema":"upstream-snapshot@1"}']) ok(problems(text).length > 0, text);
  for (const junk of [null, 1, 'x', [], {}]) {
    for (const key of Object.keys(valid())) after(s => { s[key] = junk; });
    for (const key of ['schema', 'as_of', 'source', 'sectors', 'companies']) ok(after(s => { s[key] = junk; }).length > 0, `${key} = ${JSON.stringify(junk)}`);
    ok(after(s => { s.companies[0] = junk; }).length > 0, `a company that is ${JSON.stringify(junk)}`);
    ok(after(s => { s.companies[0].forecast.revenue = junk; }).length > 0, `a forecast that is ${JSON.stringify(junk)}`);
    ok(after(s => { s.companies[0].facts = junk; }).length > 0, `facts that are ${JSON.stringify(junk)}`);
  }
});

test('the size budget counts bytes, not characters', () => {
  const s = valid();
  s.notice = '注'.repeat(390);
  const text = JSON.stringify(s), padded = text + ' '.repeat(BUDGET - new TextEncoder().encode(text).length);
  eq(problems(padded, { today: TODAY }), []);
  ok(/at most/.test(problems(`${padded} `, { today: TODAY })[0]));
});

test('a date has to exist', () => {
  eq(['2024-02-29', '2026-02-29', '2026-13-01', '2026-1-1', 20260101, null].map(isDay), [true, false, false, false, false, false]);
});

// Copying needs a file system: Node only.
if (typeof process !== 'undefined' && process.versions?.node) {
  const { sync, check } = await import('../tools/sync-companies.mjs');
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const folders = () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'snapshot-'));
    const from = path.join(base, 'tokyo'), here = path.join(base, 'here');
    fs.mkdirSync(path.join(from, 'data/snapshot'), { recursive: true });
    fs.mkdirSync(here);
    return { from, here, put: s => fs.writeFileSync(path.join(from, 'data/snapshot/companies.json'), JSON.stringify(s)), done: () => fs.rmSync(base, { recursive: true }) };
  };
  const options = { today: TODAY };

  test('the copy is byte for byte, checks out, and says what changed', () => {
    const { from, here, put, done } = folders();
    try {
      eq(check(here, options), null);
      put(valid());
      ok(/^2 companies as of 2026-05-20.*2 new, 0 gone/.test(sync(from, here, options)));
      eq(check(here, options), valid());
      const later = valid();
      later.companies = [company('3382', { doc_id: 'S100WXYZ', filed: '2026-06-01' })];
      later.as_of = '2026-06-01';
      put(later);
      ok(/0 new, 1 gone, 1 with a newer report/.test(sync(from, here, options)));
      put(valid());
      throws(() => sync(from, here, options), /is newer \(2026-06-01\)/);
      eq(check(here, options), later);
    } finally { done(); }
  });

  test('a refused file leaves the old copy alone, and a hand edit is noticed', () => {
    const { from, here, put, done } = folders();
    try {
      put(valid());
      sync(from, here, options);
      put({ ...valid(), synthetic: true });
      throws(() => sync(from, here, options), /made-up/);
      eq(check(here, options), valid());
      const file = path.join(here, 'data/companies.json');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Test 3382', 'Test 3383'));
      throws(() => check(here, options), /changed after it was copied/);
      fs.rmSync(path.join(here, 'data/companies.lock.json'));
      throws(() => check(here, options), /belong together/);
    } finally { done(); }
  });

  test('the committed snapshot, if there is one, is valid', () => { check(); });
}
