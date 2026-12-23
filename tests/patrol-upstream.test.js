// The Upstream card attacked by somebody who did not build it.
//
// Each test here is a fault that was found by trying to break the matcher, the sums, the user's
// answers or the reading of the company file, written down before it was repaired. The company
// figures used are the made-up ones of tests/snapshot-fixture.js; the names are real.
import { test, eq, ok } from './harness.js';
import { createEngine } from '../src/engine/engine.js';
import { fold, matchCompany, readSnapshot } from '../src/engine/upstream.js';
import { upstreamView } from '../src/ui/upstream.js';
import { syntheticSnapshot } from './snapshot-fixture.js';

const csv = rows => ['Date,Description,Amount', ...rows.map(([d, t, a]) => `${d},"${String(t).replaceAll('"', '""')}",${a}`)].join('\n');
const engineWith = (rows, snapshot = syntheticSnapshot()) => {
  const engine = createEngine();
  engine.setSnapshot(snapshot);
  return { engine, ...engine.ingest([{ name: 'a.csv', text: csv(rows) }]) };
};
/**
 * A fault that is known and NOT repaired, because the repair is a design decision that is not the
 * patrol's to take. The body states what should be true and fails today; this wrapper passes while it
 * fails, and fails the day it passes, so that whoever repairs the fault turns it into a plain test.
 */
const knownFault = (name, body) => test(`KNOWN FAULT, EXPECTED TO FAIL: ${name}`, async () => {
  let fails = false;
  try { await body(); } catch { fails = true; }
  ok(fails, 'this known fault is repaired: make this an ordinary test (replace knownFault by test)');
});

const sure = text => { const m = matchCompany(text); return m?.level === 'sure' ? m.code : null; };

test('patrol: a character nobody can see does not cut a word in two (ラ + zero width + イオン is still Lion)', () => {
  const unseen = ['\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF', '\u00AD', '\u200E', '\u200F', '\u202A', '\u202E', '\u2066', '\u2069', '\u0000', '\u0007', '\u007F'];
  for (const c of unseen) {
    const code = `U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    eq(sure(`ラ${c}イオン`), null, `${code} between ラ and イオン made a shop called Lion count for AEON:`);
    eq(sure(`P${c}AEONIA`), null, `${code} inside PAEONIA:`);
    eq(sure(`イ${c}オ${c}ン`), '8267', `${code} inside the name itself hides it:`);
    eq(sure(`${c}ローソン${c} 赤坂`), '2651', `${code} around a name:`);
    eq(fold(`a${c}b`), 'AB', code);
  }
  eq(sure('ラ イオン'), '8267', 'a space that can be seen still separates');
  eq(fold(fold('ラ\u200Bイ\u00ADオン')), fold('ラ\u200Bイ\u00ADオン'), 'folding twice changes nothing more');
});

const listed = (snapshot, ...codes) => ({ ...snapshot, companies: [...snapshot.companies, ...codes.map((code, k) => ({ ...snapshot.companies[0], code, name_en: `Company ${code}`, doc_id: `S100PT${k}` }))] });

test('patrol: in a ledger without one Japanese line, a Latin name is asked about and not counted (a McDonald\'s in Madrid is not McDonald\'s Japan)', () => {
  const snapshot = listed(syntheticSnapshot(), '2702', '7564', '3197', '4689', '3086');
  const spanish = [['2026-01-02', 'MCDONALDS MADRID', -9.5], ['2026-01-03', 'CARD PAYMENT MCDONALDS GRANADA REF 725450713', -7.2], ['2026-01-04', 'J WORKMAN PLUMBING', -120],
    ['2026-01-05', 'THE SKYLARK PUB', -31], ['2026-01-06', 'YAHOO SMALL BUSINESS', -12], ['2026-01-07', 'HOTEL PARCO DEI PRINCIPI', -210], ['2026-01-08', 'UNIQLO GRAN VIA', -39.9],
    ['2026-01-09', 'MERCADONA', -55], ['2026-01-10', 'PELUQUERIA ANA', -18]];
  const abroad = engineWith(spanish, snapshot), u = abroad.results.upstream;
  eq([u.matched, u.companies.length], [0, 0], `counted in a Spanish ledger: ${u.companies.map(c => `${c.info.name_en} ${c.spent} (${c.merchants.map(m => m.example)})`).join(', ')}`);
  eq(u.maybe.map(m => [m.example, m.code, m.rule]).sort(), [
    ['CARD PAYMENT MCDONALDS GRANADA REF 725450713', '2702', 'abroad'], ['HOTEL PARCO DEI PRINCIPI', '3086', 'abroad'], ['J WORKMAN PLUMBING', '7564', 'abroad'],
    ['MCDONALDS MADRID', '2702', 'abroad'], ['THE SKYLARK PUB', '3197', 'abroad'], ['UNIQLO GRAN VIA', '9983', 'abroad'], ['YAHOO SMALL BUSINESS', '4689', 'abroad'],
  ], 'each is a question; the hairdresser called Ana has no company in this file and is not asked about');
  eq(u.maybe[0].why, 'no line of this ledger is in Japanese, and outside Japan the name can be another company\'s');
  ok(u.maybe.every(m => m.score < 0.9 && m.score >= 0.5), 'below the line for counting');
  eq(abroad.engine.explainCompany('mcdonalds madrid')[0].counted, false);
  eq(-abroad.engine.rows({ asked: '*', sign: 'out' }, {}).sum, 429.6, 'the rows of the questions');
  eq(abroad.engine.rows({ company: '*' }, {}).total, 0);
  // a yes counts it, as for any question
  eq(abroad.engine.setCompany('uniqlo gran via', '9983').results.upstream.matched, 39.9);

  // one line in Japanese and the ledger is taken to be from Japan: names count as they did
  for (const line of ['家賃 コーポ高円寺203', 'ｶ)ｻﾝﾌﾟﾙｼﾖｳｼﾞ', 'ひらがな', 'ＪＲ 切符 東京']) {
    const japan = engineWith([...spanish, ['2026-01-11', line, -1]], snapshot).results.upstream;
    eq(japan.companies.map(c => c.code).sort(), ['2702', '3086', '3197', '4689', '7564', '9983'], line);
  }
  // and nothing else moves: a question stays the question it was, with its own reason
  const both = engineWith([['2026-01-02', 'AEON BANK ATM', -3], ['2026-01-03', 'GU', -5]]).results.upstream;
  eq(both.maybe.map(m => [m.example, m.rule]).sort(), [['AEON BANK ATM', 'money'], ['GU', 'shared']]);
});

// An answer is kept by merchant key (docs/DESIGN.md section 15, "kept like the category corrections"), and the
// key of the first version keeps Latin letters only: every "… ATM …" line is the merchant "atm", JR East and
// JR Central are both "jr", NTT Docomo and NTT Data both "ntt". So "Yes" to the question about one line also
// counts every other line with that key, and "None of these" under one company takes the other company's
// lines away. Repairing it means keeping an answer by something narrower than the merchant key, which
// changes what is stored and what the vault holds: the lead's decision.
knownFault('"Yes" to a question about one line counts only that line\'s rows, not every row with the same merchant key', () => {
  const { engine, results } = engineWith([['2026-01-05', 'イオン銀行 ATM手数料', -220], ['2026-01-05', 'みずほ銀行 ATM 出金', -50000], ['2026-01-06', 'ATM 引出し', -30000]]);
  eq(results.upstream.maybe.map(m => [m.merchant, m.example, m.spent]), [['atm', 'イオン銀行 ATM手数料', 220]]);
  const answered = engine.setCompany('atm', '8267').results.upstream;       // what the "Yes" button sends
  eq(answered.matched, 220, 'two cash withdrawals at other banks are now counted for AEON:');
});

knownFault('"None of these" for one company\'s line leaves the lines of another company alone', () => {
  const { engine, results } = engineWith([['2026-01-02', 'JR東日本 えきねっと', -100], ['2026-01-03', 'JR東海 新幹線', -27700]]);
  eq(results.upstream.companies.map(c => [c.code, c.merchants[0].merchant]), [['9022', 'jr'], ['9020', 'jr']]);
  const answered = engine.setCompany('jr', null).results.upstream;         // the menu under East Japan Railway, "None of these companies"
  eq(answered.companies.map(c => c.code), ['9022'], 'Central Japan Railway went with it:');
});

// ---- a company file that is damaged or hostile ----

const TOKYO = [['2026-01-02', 'セブン-イレブン 高円寺南口', -640], ['2026-01-03', 'イオンスタイル 板橋', -3200], ['2026-01-04', 'JR東日本 えきねっと', -14020],
  ['2026-01-05', 'ユニクロ 新宿西口', -5990], ['2026-01-06', 'ニトリ 環八', -38900], ['2026-01-07', 'ソニーストア 銀座', -9800], ['2026-01-08', 'イオン銀行 ATM手数料', -220]];
/** Everything the card would print for this file, as one text; or the reason the file was refused. */
function cardText(snapshot) {
  const { results } = engineWith(TOKYO, snapshot), u = results.upstream;
  if (u.status === 'unavailable') { ok(typeof u.reason === 'string' && u.reason.length > 10, 'refused without a reason'); return null; }
  const parsed = typeof snapshot === 'string' ? JSON.parse(snapshot) : snapshot;
  const view = upstreamView(u, { companies: parsed.companies, today: '2026-12-23' });
  const words = [];
  JSON.stringify(view, (key, value) => { if (typeof value === 'string') words.push(value); return key === 'trace' ? undefined : value; });
  return words.join('\n');
}
const NONSENSE = /NaN|undefined|Infinity|\[object|function|null/;
const at = (snapshot, path, value) => {
  const copy = JSON.parse(JSON.stringify(snapshot));
  let node = copy;
  for (const key of path.slice(0, -1)) node = node[key];
  if (value === undefined) delete node[path.at(-1)]; else node[path.at(-1)] = value;
  return copy;
};

test('patrol: a damaged company file is refused or drawn, and never draws "NaN", "undefined" or an object', () => {
  const good = syntheticSnapshot();
  ok(!NONSENSE.test(cardText(good)), 'the sound file');
  const seven = good.companies.findIndex(c => c.code === '3382');
  const cases = [
    [['companies', seven, 'facts', 'revenue'], 'a lot'], [['companies', seven, 'facts', 'revenue'], { n: 1 }], [['companies', seven, 'facts', 'operating_margin'], '0.05'],
    [['companies', seven, 'facts', 'operating_income'], [1]], [['companies', seven, 'facts'], 'none'], [['companies', seven, 'facts', 'revenue'], 1e300],
    [['companies', seven, 'fy_end'], 20260228], [['companies', seven, 'fy_end'], '2026-02-31'], [['companies', seven, 'filed'], {}], [['companies', seven, 'filed'], undefined],
    [['companies', seven, 'doc_id'], undefined], [['companies', seven, 'doc_id'], ' '], [['companies', seven, 'standard'], { a: 1 }], [['companies', seven, 'standard'], undefined],
    [['companies', seven, 'forecast'], 'soon'], [['companies', seven, 'forecast', 'revenue'], 'ok'], [['companies', seven, 'forecast', 'revenue', 'horizons'], { h: 1 }],
    [['companies', seven, 'forecast', 'revenue', 'horizons'], 'abc'], [['companies', seven, 'forecast', 'revenue', 'horizons'], [1, 2]], [['companies', seven, 'forecast', 'revenue', 'horizons'], []],
    [['companies', seven, 'forecast', 'revenue', 'horizons', 0], null], [['companies', seven, 'forecast', 'revenue', 'horizons', 0, 'fy_end'], null],
    [['companies', seven, 'forecast', 'revenue', 'horizons', 0, 'fy_end'], ''], [['companies', seven, 'forecast', 'revenue', 'horizons', 0, 'fy_end'], 2027],
    [['companies', seven, 'forecast', 'revenue', 'horizons', 0, 'q'], undefined], [['companies', seven, 'forecast', 'revenue', 'horizons', 0, 'q'], {}],
    [['companies', seven, 'forecast', 'revenue', 'horizons', 0, 'q', 'q10'], 'low'], [['companies', seven, 'forecast', 'revenue', 'horizons', 0, 'q', 'q90'], null],
    [['companies', seven, 'forecast', 'revenue', 'horizons', 0, 'h'], 'next'], [['companies', seven, 'forecast', 'operating_margin'], { status: 'none', reason: 'constructor' }],
    [['companies', seven, 'forecast', 'operating_margin'], { status: 'none', reason: { toString: 1 } }], [['companies', seven, 'forecast', 'operating_margin'], { status: 'none', reason: '__proto__' }],
    [['record', 'all', 'revenue', '1'], { n: '160', inside: '131', years: 6 }], [['record', 'all', 'revenue', '1'], { n: 160, inside: 131, years: 'many' }],
    [['record', 'all', 'revenue', '1'], { n: 160.5, inside: 130.2, years: 6 }], [['record', 'all', 'revenue', '1', 'years'], {}], [['record', 'retail', 'revenue', '1'], { n: 48, inside: 39, years: [6] }],
    [['record', 'all', 'revenue'], 'good'], [['record', 'all'], [1]], [['record'], 'none'], [['record', 'retail'], 7],
    [['sectors', 'retail'], 'Retail'], [['sectors', 'retail', 'en'], { en: 'x' }], [['sectors', 'retail', 'en'], undefined], [['as_of'], '9999-99-99'],
    [['companies', seven, 'name_en'], 'NaN Holdings'],      // a name may be anything; only this one says NaN by itself
  ];
  for (const [path, value] of cases) {
    const where = `${path.join('.')} = ${JSON.stringify(value)}`;
    let text;
    try { text = cardText(at(good, path, value)); } catch (error) { ok(false, `${where}: the card throws "${error.message}"`); }
    if (text !== null && path.at(-1) !== 'name_en') ok(!NONSENSE.test(text), `${where}: the card prints ${text.match(/.{0,50}(NaN|undefined|Infinity|\[object|function|null).{0,30}/)?.[0]}`);
  }
});

test('patrol: a company file cannot claim a record that cannot be (5 of 1, minus 3 of 10, half a forecast)', () => {
  const good = syntheticSnapshot();
  for (const record of [{ n: 1, inside: 5, years: 1 }, { n: 10, inside: -3, years: 2 }, { n: 10, inside: 8, years: 0 }, { n: 10.5, inside: 8, years: 2 }, { n: 1e400, inside: 1, years: 1 }, { n: 0, inside: 0, years: 1 }]) {
    const read = readSnapshot(at(good, ['record', 'all', 'revenue', '1'], record));
    ok(!read.ok && /record/.test(read.reason), `${JSON.stringify(record)}: ${read.ok ? 'accepted' : read.reason}`);
  }
  // and what the real file has is accepted
  ok(readSnapshot(at(good, ['record', 'all', 'revenue', '1'], { n: 942, companies: 136, years: 8, inside: 648 })).ok);
});

test('patrol: markup and prototype keys in a company file are text and plain keys', () => {
  const evil = syntheticSnapshot();
  evil.companies[1].name_en = '<img src=x onerror=alert(1)>';
  evil.companies[1].name_ja = '"><script>alert(1)</script>';
  evil.sectors = JSON.parse('{"__proto__": {"en": "Proto", "ja": "x"}, "constructor": {"en": "C", "ja": "x"}, "retail": {"en": "<b>Retail</b>", "ja": "x"}, "railways": {"en": "R", "ja": "x"}, "telecom": {"en": "T", "ja": "x"}, "electronics": {"en": "E", "ja": "x"}, "utilities": {"en": "U", "ja": "x"}}');
  evil.companies[0].sector = '__proto__';
  evil.companies[2].sector = 'constructor';
  evil.record = JSON.parse('{"__proto__": {"revenue": {"1": {"n": 10, "inside": 8, "years": 5}}}, "all": {"revenue": {"1": {"n": 160, "inside": 131, "years": 6}}}}');
  const text = cardText(JSON.stringify(evil));
  ok(text === null || (text.includes('<img src=x onerror=alert(1)>') && !NONSENSE.test(text)), 'kept as the text it is');
  eq([{}.en, {}.revenue, Object.prototype.hasOwnProperty.call(Object.prototype, 'retail')], [undefined, undefined, false], 'nothing was written onto Object.prototype');
  // a sector that is only inherited is not a sector of the file
  const inherited = syntheticSnapshot();
  inherited.companies[0].sector = 'toString';
  ok(!readSnapshot(inherited).ok);
});
