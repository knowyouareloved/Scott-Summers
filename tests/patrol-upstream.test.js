// The Upstream card attacked by somebody who did not build it.
//
// Each test here is a fault that was found by trying to break the matcher, the sums, the user's
// answers or the reading of the company file, written down before it was repaired. The company
// figures used are the made-up ones of tests/snapshot-fixture.js; the names are real.
import { test, eq, ok } from './harness.js';
import { createEngine } from '../src/engine/engine.js';
import { fold, matchCompany } from '../src/engine/upstream.js';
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
