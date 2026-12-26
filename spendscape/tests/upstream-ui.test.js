// The Upstream card's words (src/ui/upstream.js) and the Tokyo demo (src/demo-tokyo.js), without a DOM.
// The snapshot here is SYNTHETIC: the companies and all their figures are made up.
import { test, eq, ok } from './harness.js';
import { ADVICE_LINE, companyFacts, companyYen, ownForecast, reasonText, shownUntil, upstreamView } from '../src/ui/upstream.js';
import { TOKYO_EXPECTED, generateTokyoFiles, tokyoOverrides, tokyoRows } from '../src/demo-tokyo.js';
import { formatMoney, setCurrency, setWholeYen } from '../src/ui/money.js';
import { createEngine } from '../src/engine/engine.js';
import { CATEGORY_NAMES, merchantKey } from '../src/categorize.js';
import { ALIASES } from '../src/engine/company-aliases.js';
import { answerKey, answerParts } from '../src/engine/upstream.js';
import { syntheticSnapshot } from './snapshot-fixture.js';
import { storedCompanies } from '../src/ui/helpers.js';

const q = (lo, hi) => ({ q05: lo * 0.9, q10: lo, q25: lo * 1.05, q50: (lo + hi) / 2, q75: hi * 0.95, q90: hi, q95: hi * 1.1 });
const ranged = (lo, hi) => ({ status: 'ok', method: 'm', horizons: [{ h: 2, fy_end: '2028-02-29', q: q(lo, hi) }, { h: 1, fy_end: '2027-02-28', q: q(lo, hi) }] });
const company = (code, name_en, sector, forecast = {}) => ({
  code, name_en, name_ja: '架空', sector, fy_end: '2026-02-28', filed: '2026-05-25', doc_id: 'S100TEST', standard: 'JGAAP',
  facts: { revenue: 10_700e9, operating_income: 270e9, operating_margin: 0.0252 },
  forecast: { revenue: ranged(10_200e9, 11_900e9), operating_margin: { status: 'none', reason: 'short_history' }, operating_income: { status: 'none', reason: 'short_history' }, ...forecast },
});
const record = (n, inside, years = 5) => ({ 1: { n, inside, years }, 2: { n, inside, years } });
const SNAPSHOT = {
  schema: 'upstream-snapshot@1', synthetic: true, as_of: '2026-06-26', sectors: { shops: { en: 'Retail', ja: '小売' }, rail: { en: 'Railways', ja: '鉄道' } },
  record: { all: { revenue: record(160, 131), operating_margin: record(150, 120), operating_income: record(150, 90) }, shops: { revenue: record(24, 20) }, rail: { revenue: record(12, 12) } },
  companies: [company('0001', 'Made-up Stores', 'shops'), company('0002', 'Made-up Rail', 'rail')],
};
const [STORES, RAIL] = SNAPSHOT.companies;
const none = { status: 'insufficient', reason: 'Fewer than four months.', asOf: null, currentMonth: null, months: [], backtest: null };
const merchant = (name, spent, count, alias) => ({ merchant: name, answer: `${name}\u001f0001\u001f${alias}`, spent, count, by: 'name', alias, rule: null });
const found = (over = {}) => ({
  status: 'ok', snapshot: SNAPSHOT, total: 1000, matched: 400,
  companies: [
    { code: '0002', info: RAIL, spent: 100, count: 1, merchants: [merchant('made up rail', 100, 1, 'RAIL')], forecast: none },
    { code: '0001', info: STORES, spent: 300, count: 3, merchants: [merchant('made up shop', 200, 2, 'SHOP'), merchant('other branch', 100, 1, 'SHOP')], forecast: none },
  ],
  maybe: [{ merchant: 'atm', answer: 'atm\u001f0001\u001f架空', example: '架空銀行 ATM', spent: 5, count: 1, code: '0001', info: STORES, alias: '架空', why: 'a bank line, not a purchase' }],
  ...over,
});
const TODAY = '2026-12-23';
const view = (over, options) => upstreamView(found(over), { today: TODAY, companies: SNAPSHOT.companies, ...options });

test('upstream: the answer names the share, and the part that is not accounted for', () => {
  const v = view();
  eq(v.lead.value, '400');
  eq(v.lead.text, 'of 1000 went to 2 listed companies, 40% of your spending.');
  ok(v.rest.startsWith('The other 60% went to') && v.rest.endsWith('What is asked about below is in it too.'), v.rest);
  ok(!view({ maybe: [] }).rest.includes('asked about'));
  eq(v.bar.map(b => b.share), [0.3, 0.1, 0.6]);
  eq(v.sectors.map(s => [s.name, s.spent, s.companies.length]), [['Retail', '300', 1], ['Railways', '100', 1]], 'largest sector first');
});

test('upstream: every sum opens the rows it is a sum of', () => {
  const v = view(), [stores] = v.sectors[0].companies;
  eq([v.lead.trace.value, v.lead.trace.query], [400, { company: '*', sign: 'out' }]);
  eq([stores.trace.value, stores.trace.query], [300, { company: '0001', sign: 'out' }]);
  eq(stores.merchants.map(m => [m.trace.value, m.trace.query]), [[200, { company: '0001', answer: 'made up shop\u001f0001\u001fSHOP', sign: 'out' }], [100, { company: '0001', answer: 'other branch\u001f0001\u001fSHOP', sign: 'out' }]]);
  eq(v.maybe[0].trace.query, { asked: '0001', answer: 'atm\u001f0001\u001f架空', sign: 'out' });
});

test('upstream: names that are known but have no company figures are said, with their sum and its rows', () => {
  const line = (code, alias, spent) => ({ merchant: alias.toLowerCase(), example: `${alias} 1`, spent, count: 1, code, alias });
  const v = view({ outside: [line('2651', 'ローソン', 30), line('8028', 'FAMILYMART', 20.5), line('2651', 'LAWSON', 9), line('9843', 'ニトリ', 5), line('9999', 'X', 1)] });
  eq([v.beyond.value, v.beyond.names], ['65.5', 'ローソン, FAMILYMART, ニトリ and 1 more']);
  eq(v.beyond.trace.query, { outside: '*', sign: 'out' });
  eq(view({ outside: [line('2651', 'ローソン', 30), line('9843', 'ニトリ', 5)] }).beyond.names, 'ローソン and ニトリ');
  eq(view().beyond, null);
});

test('upstream: two companies under one merchant key: every sum still opens exactly its own rows', () => {
  const snapshot = syntheticSnapshot(), engine = createEngine(), east = snapshot.companies.find(c => c.code === '9020');
  snapshot.companies.push({ ...east, code: '9021', name_en: 'West Japan Railway', name_ja: '西日本旅客鉄道' });
  engine.setSnapshot(snapshot);
  const { results } = engine.ingest([{ name: 'a.csv', text: ['Date,Description,Amount', '2026-01-02,JR東日本 えきねっと,-100', '2026-01-03,JR西日本 e5489,-30',
    '2026-01-04,JR謎 その他,-7', '2026-01-05,イオン銀行 ATM手数料,-5', '2026-01-05,別の銀行 ATM手数料,-9', '2026-01-06,JR九州 切符,-11', '2026-01-07,ローソン 赤坂,-2'].join('\n') }]);
  const v = upstreamView(results.upstream, { today: TODAY, companies: snapshot.companies });
  const traces = [v.lead.trace, v.beyond.trace, ...v.maybe.map(m => m.trace), ...v.sectors.flatMap(s => s.companies).flatMap(c => [c.trace, ...c.merchants.map(m => m.trace)])];
  eq(traces.map(t => t.value), [130, 13, 5, 100, 100, 30, 30]);
  eq(traces.map(t => -engine.rows(t.query, {}).sum), traces.map(t => t.value));
});

test('upstream: a name that is not certain is a question, outside every sum, in the words of the statement', () => {
  const v = view();
  eq([v.maybe[0].name, v.maybe[0].company, v.maybe[0].why], ['架空銀行 ATM', 'Made-up Stores', 'The name has “架空” in it, but: a bank line, not a purchase.']);
  eq(v.lead.trace.value, 400);
  ok(!v.lead.trace.computedAs.includes('架空銀行'), v.lead.trace.computedAs);
});

test('upstream: the reason of a question is one sentence, with one colon and one full stop', () => {
  const engine = createEngine();
  engine.setSnapshot({ ...SNAPSHOT, companies: [company('9020', 'JR East', 'rail'), company('6752', 'Panasonic', 'shops'), company('8267', 'Aeon', 'shops')] });
  const { results } = engine.ingest([{ name: 'a.csv', text: ['Date,Description,Amount', '2026-01-02,モバイルSUICA チャージ,-3000', '2026-01-03,パナソニック,-500',
    '2026-01-04,イオン銀行 ATM,-110', '2026-01-05,AEON 振込,-90'].join('\n') }]);
  const whys = upstreamView(results.upstream, { today: TODAY }).maybe.map(m => m.why);
  eq(whys, [
    'The name has “モバイルSUICA” in it, but: money put on a card, and what it is spent on is not seen here.',
    'The name has “パナソニック” in it, but: the maker, or a shop that sells its goods.',
    'The name has “イオン” in it, but: a bank, card or insurance line, not a purchase.',
    'The name has “AEON” in it, but: money sent to an account, not a purchase.',
  ]);
  // every reason the name table can give
  for (const names of Object.values(ALIASES)) {
    for (const [, why] of names.maybe ?? []) ok(/^[^:?!.]+$/.test(why), `"${why}" would break the sentence "…in it, but: ${why}."`);
  }
});

test('upstream: a match says why, and a correction says that it is yours and can be undone', () => {
  eq(reasonText({ by: 'name', alias: 'SHOP', rule: null }), 'The name has “SHOP” in it.');
  eq(reasonText({ by: 'you' }), 'You said so.');
  const v = view({}, { corrections: { x: { code: null, name: 'X' }, y: { code: '0002', name: 'Y' } } });
  eq(v.corrected.map(c => `${c.name} ${c.says}`), ['X is none of these companies', 'Y is Made-up Rail']);
});

test('upstream: stored company corrections of another shape are dropped', () => {
  const key = merchant => answerKey(merchant, '8267', 'イオン');
  const good = { [key('a')]: { code: '7203', name: 'A' }, [key('b')]: { code: null, name: 'B' }, [key('c')]: { code: '509A', name: 'C' } };
  eq(storedCompanies({ ...good, [key('d')]: '7203', [key('e')]: { code: '72031', name: 'E' }, [key('f')]: { code: '7203' }, [key('g')]: null }), good);
  // an answer of the first days of the card, kept under the merchant alone, is dropped and not widened: the question comes again
  eq(storedCompanies({ atm: { code: '8267', name: 'イオン銀行 ATM手数料' }, jr: { code: null, name: 'JR東日本 えきねっと' }, 'atm\u001f8267': { code: '8267', name: 'x' }, 'atm\u001fAEON\u001fイオン': { code: '8267', name: 'x' } }), {});
  // what the page accepts as a key is what the engine accepts
  for (const k of [key('a'), 'atm', '', 'a\u001f8267\u001f', '\u001f8267\u001fイオン', 'a\u001f8267\u001fb\u001fc', 'a\u001f826\u001fb'])
    eq(Object.keys(storedCompanies({ [k]: { code: null, name: 'n' } })).length === 1, answerParts(k) !== null, JSON.stringify(k));
  eq([null, [], 'x', 3].map(storedCompanies), [{}, {}, {}, {}]);
});

test('upstream: a company figure has its year, its document and its filing date', () => {
  const f = companyFacts(STORES, SNAPSHOT, TODAY);
  eq(f.figures.map(x => x.last), ['¥10.7tn', '¥270bn', '2.5%']);
  eq([f.year, f.nextYear, f.source], ['2026-02-28', '2027-02-28', 'Annual report S100TEST, filed 2026-05-25, JGAAP']);
  eq(companyFacts({ ...STORES, facts: { revenue: 5e9, operating_income: null, operating_margin: null } }, SNAPSHOT, TODAY).figures.map(x => x.last), ['¥5bn', 'not reported', 'not reported']);
  eq([-3.21e9, 999_600_000_000, 4.2e7].map(companyYen), ['−¥3.21bn', '¥1tn', '¥42m']);
});

test('upstream: a company forecast stands beside its record, or it is not shown and says why', () => {
  const facts = (over, today = TODAY) => companyFacts(company('0001', 'S', 'shops', over), SNAPSHOT, today);
  const one = facts();
  eq(one.figures.map(f => f.next), [['¥10.2tn', '¥11.9tn'], null, null]);
  eq(one.notes, ['How often such ranges held before, for this sector over 5 years: sales 20 of 24. The aim is 8 in 10.']);
  const short = { ...SNAPSHOT, record: { all: { revenue: record(100, 71) } } };
  eq(companyFacts(STORES, short, TODAY).notes.at(-1), 'Fewer held than aimed at, so take this range as somewhat too narrow.');
  short.record.shops = { revenue: record(24, 20) };
  eq(companyFacts(STORES, short, TODAY).notes.at(-1), 'Over all the companies tested it was sales 71 of 100 (71.0%). By a rule set before the test that count decides, because one sector is too few to tell a sound range from a lucky run: so take this range as somewhat too narrow.');
  eq(one.none, ['No forecast of operating profit and operating margin: too few comparable years in its reports.'], 'a shared reason is said once');
  // 90 of 150 held where 8 in 10 should have
  eq(facts({ operating_income: ranged(1, 2) }).none[0], 'No forecast of operating profit: ranges made this way did not hold often enough when they were tested on past years (90 of 150 held, 60.0%).');
  // the file itself may say so: the count is given when the file has it and it is a failing one, otherwise the sentence stands alone
  const said = { operating_income: { status: 'none', reason: 'range_failed' }, operating_margin: { status: 'none', reason: 'range_failed' } };
  eq(facts(said).none, ['No forecast of operating profit: ranges made this way did not hold often enough when they were tested on past years (90 of 150 held, 60.0%).',
    'No forecast of operating margin: ranges made this way did not hold often enough when they were tested on past years.']);
  const bare = companyFacts(STORES, { ...SNAPSHOT, record: {} }, TODAY);
  eq([bare.figures[0].next, bare.notes.length], [null, 0], 'no record, no range');
  ok(bare.none[0].includes('no test'), bare.none[0]);
  ok(companyFacts(RAIL, SNAPSHOT, TODAY).notes[0].includes('all the companies tested'), '12 past forecasts are too few for a sector to stand alone');
});

test('upstream: a sector whose own printed count is under 7 in 10 is told plainly, not as "somewhat too narrow"', () => {
  // all companies pass the rule (71%, 72%), so both ranges are shown; this sector's own record is 40 of 84 and 20 of 24
  const snapshot = { ...SNAPSHOT, record: { all: { revenue: record(100, 71), operating_margin: record(100, 72) }, shops: { revenue: record(84, 40, 7), operating_margin: record(24, 20) } } };
  const both = companyFacts(company('0001', 'S', 'shops', { operating_margin: ranged(0.01, 0.03) }), snapshot, TODAY);
  eq(both.figures.map(f => Boolean(f.next)), [true, false, true], 'the rule is untouched: all companies decide what is shown');
  eq(both.notes, [
    'How often such ranges held before, for this sector over 7 years: sales 40 of 84. The aim is 8 in 10.',
    'How often such ranges held before, for this sector over 5 years: operating margin 20 of 24. The aim is 8 in 10.',
    'For this sector the ranges held far less often than intended: sales 40 of 84 (47.6%), where the aim is 8 in 10. Over all the companies tested it was sales 71 of 100 (71.0%). '
      + 'By a rule set before the test that count decides whether a range is shown, because one sector is too few to tell a sound range from a lucky run: so the range is shown, but for this sector do not read it as 8 in 10.',
    'Over all the companies tested it was operating margin 72 of 100 (72.0%). By a rule set before the test that count decides, because one sector is too few to tell a sound range from a lucky run: so take this range as somewhat too narrow.',
  ]);
  // also when all companies' record is not low at all: the sector's own is still far off
  snapshot.record.all.revenue = record(100, 80);
  const fine = companyFacts(STORES, snapshot, TODAY);
  ok(fine.notes.at(-1).startsWith('For this sector the ranges held far less often than intended: sales 40 of 84 (47.6%)'), fine.notes.at(-1));
  ok(!fine.notes.join(' ').includes('somewhat'), 'nothing calls 40 of 84 somewhat narrow');
  // exactly 7 in 10 is inside the band, and a sector too small to be printed has no sentence of its own
  snapshot.record.shops.revenue = record(20, 14);
  ok(!companyFacts(STORES, snapshot, TODAY).notes.join(' ').includes('far less'));
  snapshot.record.shops.revenue = record(19, 2);
  ok(!companyFacts(STORES, snapshot, TODAY).notes.join(' ').includes('far less'), 'all companies are printed then, and they held');
});

test('upstream: on the real file, no printed sector count under 70% stands beside "somewhat too narrow"', async () => {
  if (typeof process === 'undefined') return;   // the file is read from disk: Node only
  const { readFileSync } = await import('node:fs');
  const real = JSON.parse(readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));
  let far = 0;
  for (const info of real.companies) {
    const facts = companyFacts(info, real, real.as_of);
    for (const note of facts.notes) {
      const printed = [...note.matchAll(/(\d+) of (\d+)/g)].map(m => Number(m[1]) / Number(m[2]));
      if (note.startsWith('How often') && note.includes('this sector') && printed.some(share => share < 0.7)) {
        far++;
        ok(facts.notes.some(n => n.startsWith('For this sector the ranges held far less often than intended')), `${info.code}: ${facts.notes.join(' | ')}`);
      }
    }
  }
  // The file is renewed by a refresh: what holds of it is a rule, not the counts of one day (December 2026: railways 40 of 84).
  const { inside, n } = real.record.railways.operating_margin[1];
  if (inside / n >= 0.7) return;
  ok(far > 0, 'the railways are such a sector');
  const rail = companyFacts(real.companies.find(c => c.sector === 'railways' && c.forecast?.operating_margin?.status === 'ok'), real, real.as_of);
  ok(!rail.notes.some(note => note.includes('somewhat') && note.includes('operating')), rail.notes.join(' | '));
});

test('upstream: on the real file, "no forecast of sales" comes with the count that failed', async () => {
  if (typeof process === 'undefined') return;   // the file is read from disk: Node only
  const { readFileSync } = await import('node:fs');
  const real = JSON.parse(readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));
  const { n, inside } = real.record.all.revenue[1];
  const sentence = `No forecast of sales: ranges made this way did not hold often enough when they were tested on past years (${inside} of ${n} held, ${(inside / n * 100).toFixed(1)}%).`;
  // Seven in ten and more are shown (BAND in src/ui/upstream.js). In December 2026 it was 648 of 942; one good year more can lift it over that.
  const refused = inside / n < 0.7 - 1e-9;
  for (const info of real.companies) ok(companyFacts(info, real, real.as_of).none.includes(sentence) === refused, `${info.code}: ${companyFacts(info, real, real.as_of).none.join(' | ')}`);
});

test('upstream: a range refused because it held too often is not said to have held too seldom', () => {
  const wide = { ...SNAPSHOT, record: { all: { revenue: record(100, 97) } } };
  const facts = companyFacts(STORES, wide, TODAY);
  eq(facts.figures[0].next, null, 'more than 9 in 10 is outside the band too');
  eq(facts.none[0], 'No forecast of sales: ranges made this way held more often than they claim when they were tested on past years, so they are wider than they say (97 of 100 held, 97.0%).');
});

test('upstream: a company forecast expires when the report on its year is due', () => {
  eq(['2027-02-28', '2027-03-31', '2026-12-31', '2027-08-31'].map(shownUntil), ['2027-05-31', '2027-06-30', '2027-03-31', '2027-11-30']);
  const next = today => companyFacts(STORES, SNAPSHOT, today);
  eq([next('2027-05-31').nextYear, next('2027-06-01').nextYear, next('2028-06-01').nextYear], ['2027-02-28', '2028-02-29', null]);
  ok(next('2028-06-01').none.some(t => t.includes('newer annual report')));
});

test('upstream: your own range is for companies you pay every month, and stands beside its record', () => {
  const forecast = (n, inside, holds = null) => ({
    status: 'ok', reason: undefined, asOf: '2026-11-30', level: 0.8, horizon: 3, currentMonth: null,
    months: [{ month: '2026-12', point: 50, lo: 40, hi: 60, bills: 0, everyday: 50 }],
    basis: { months: ['2026-10', '2026-11'], everyday: 50, bills: [], stopped: [], currentMonth: null },
    backtest: { firstLead: 1, monthsAhead: [{ lead: 1, n, inside }], verdict: { about: 'months', n, inside, holds } },
  });
  const own = (activeOfLast6, ...record) => ownForecast({ forecast: forecast(...record), code: '0001', activeOfLast6 }, 'Made-up Stores', String);
  eq([own(6, 7, 6).range, own(5, 7, 6).range, own(6, 10, 3, false).range], [['40', '60'], null, null]);
  ok(own(5, 7, 6).note.startsWith('You paid there in 5 of the last six complete months.'), own(5, 7, 6).note);
  ok(own(6, 7, 1).note.includes('Replayed on 7 earlier months of these payments, the range held 1 time.'), own(6, 7, 1).note);
  ok(own(6, 0, 0).note.includes('No earlier month could be replayed'));
  eq(own(6, 7, 6).trace.query.company, '0001');
  eq(own(6, 7, 6).trace.label, 'Made-up Stores: forecast for December 2026');
  eq(ownForecast({ forecast: none, activeOfLast6: 0 }, 'S', String), { text: 'Too irregular to forecast', range: null, note: 'Fewer than four months.', trace: null });
});

test('upstream: made-up figures, an unreadable file and a ledger without a listed company all say so', () => {
  ok(view().synthetic);
  eq(upstreamView({ status: 'unavailable', reason: 'The file is of another version.' }).reason, 'The file is of another version.');
  eq(upstreamView(undefined).ok, false);
  const nothing = view({ status: 'none', companies: [], matched: 0, maybe: [] });
  ok(!nothing.ok && nothing.reason.includes('No name in this ledger'));
});

test('upstream: no word of advice, and no arrow between a company and its customer', () => {
  const words = JSON.stringify([view(), ADVICE_LINE]);
  for (const word of [/undervalued/i, /overvalued/i, /\bbuy\b/i, /\bsell\b/i, /\bcheap/i, /price target/i, /invest/i, /recommend/i]) ok(!word.test(words), String(word));
  ok(ADVICE_LINE.includes('not advice') && ADVICE_LINE.includes('was not tested here') && ADVICE_LINE.includes('claims neither'));
});

// ---- the Tokyo demo ----

test('tokyo demo: two overlapping files give the receipt the dates predict, in whole yen', () => {
  const engine = createEngine();
  const { run, results } = engine.ingest(generateTokyoFiles());
  const { rowsRead, loaded, duplicates, quarantined } = TOKYO_EXPECTED;
  eq(run.totals, { rowsRead, loaded, duplicates, quarantined });
  eq([run.ledger.from, run.ledger.to], [TOKYO_EXPECTED.from, TOKYO_EXPECTED.to]);
  ok(duplicates > 20 && loaded > 500, 'an overlap to show');
  ok(tokyoRows().every(r => Number.isInteger(r.amount)));
  eq(results.forecast.status, 'ok');
  eq(tokyoRows(), tokyoRows(), 'the same on every visit');
});

test('tokyo demo: its corrections name real categories and rows that are in it', () => {
  const map = tokyoOverrides(merchantKey), keys = new Set(tokyoRows().map(r => merchantKey(r.description)));
  ok(Object.values(map).every(c => CATEGORY_NAMES.includes(c)));
  eq(Object.keys(map).filter(k => !keys.has(k)), []);
});

test('money: whole yen without ".00" in a ledger of whole yen, and decimals kept where they are', () => {
  try {
    setCurrency('JPY');
    ok(/1,?\.?234[.,]00/.test(formatMoney(1234)), 'as before when nothing is known of the ledger');
    setWholeYen(true);
    ok(!/[.,]00\b/.test(formatMoney(1234)), formatMoney(1234));
    ok(/12[.,]47/.test(formatMoney(12.47)), 'an amount with decimals keeps them');
    ok(/12[.,]00/.test(formatMoney(12, 'exact', 'EUR')), 'other currencies are left alone');
  } finally { setCurrency('EUR'); setWholeYen(false); }
});
