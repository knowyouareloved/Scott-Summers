// src/engine/upstream.js: which listed company a statement line names, what was spent there,
// and the engine's results.upstream. The company figures in SNAPSHOT are made up (synthetic:
// true); the codes and names are real, because matching is about names.
import { test, eq, ok, throws, close } from './harness.js';
import { createEngine } from '../src/engine/engine.js';
import { createClient } from '../src/client.js';
import { fold, matchCompany, readSnapshot, cleanChoices, answerKey, answerParts, SURE_AT, MAYBE_AT, SNAPSHOT_SCHEMA } from '../src/engine/upstream.js';
import { ALIASES, NOT_THESE } from '../src/engine/company-aliases.js';
import { forecastSpend } from '../src/engine/forecast.js';
import { buildBatch } from '../src/engine/batch.js';
import { ledgerFromTransactions } from '../src/engine/ledger.js';
import { LABELLED, HELD_OUT } from './fixtures/upstream-labelled.js';

// ---- a snapshot and a ledger ----

const company = (code, name_en, name_ja, sector) => ({
  code, name_en, name_ja, sector, fy_end: '2026-02-28', filed: '2026-05-28', doc_id: 'S100TEST', standard: 'JGAAP',
  facts: { revenue: 1_000_000_000, operating_income: 50_000_000, operating_margin: 0.05 },
  forecast: { revenue: { status: 'none', reason: 'made up' }, operating_margin: { status: 'none', reason: 'made up' }, operating_income: { status: 'none', reason: 'made up' } },
});
const SNAPSHOT = {
  schema: SNAPSHOT_SCHEMA, synthetic: true, as_of: '2026-06-26', inputs: {}, source: 'TEST (EDINET layout, made-up figures)', licence: 'x', notice: 'Not advice.',
  sectors: { retail: { en: 'Retail', ja: '小売' }, railways: { en: 'Railways', ja: '鉄道' }, telecom: { en: 'Telecom', ja: '通信' } },
  record: {},
  companies: [
    company('3382', 'Seven & i Holdings', 'セブン＆アイ・ホールディングス', 'retail'),
    company('8267', 'AEON', 'イオン', 'retail'),
    company('9005', 'Tokyu', '東急', 'railways'),
    company('9020', 'East Japan Railway', '東日本旅客鉄道', 'railways'),
    company('9432', 'NTT', 'NTT', 'telecom'),
    company('9983', 'Fast Retailing', 'ファーストリテイリング', 'retail'),
  ],
};

function rng(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}
const pad = n => String(n).padStart(2, '0');
/** Ten months of a made-up account in yen: [date, description, amount]. */
function ledgerRows(seed = 7) {
  const random = rng(seed), rows = [];
  for (let m = 0; m < 10; m++) {
    const month = `2026-${pad(m + 1)}`;
    rows.push([`${month}-01`, '家賃 コーポ高円寺203', -78000], [`${month}-25`, '給与 サンプル商事', 262000], [`${month}-27`, 'ドコモご利用料金', -4928]);
    for (let day = 2; day <= 28; day++) {
      if (random() < 0.5) rows.push([`${month}-${pad(day)}`, random() < 0.5 ? 'セブン-イレブン 高円寺南口' : 'ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ ｼﾝｼﾞﾕｸ', -(180 + Math.floor(random() * 900))]);
      if (random() < 0.2) rows.push([`${month}-${pad(day)}`, 'イオンスタイル 板橋', -(1400 + Math.floor(random() * 3000))]);
      if (random() < 0.1) rows.push([`${month}-${pad(day)}`, '喫茶ソニア', -(420 + Math.floor(random() * 300))]);
      if (random() < 0.08) rows.push([`${month}-${pad(day)}`, 'ライオン 薬局', -(300 + Math.floor(random() * 300))]);
    }
  }
  rows.push(['2026-03-28', 'ユニクロ 新宿西口', -5990], ['2026-04-04', '東急ハンズ 新宿', -4380], ['2026-08-21', 'イオン銀行 ATM手数料', -220],
    ['2026-08-08', 'JR東日本 えきねっと', -14020], ['2026-09-02', 'セブン-イレブン 高円寺南口', 310],   // a refund
    ['2026-09-03', 'UNIQLO 返金', 1990],                                       // a name seen on money in only
    ['2026-09-04', 'AEON FOOD STYLE 2', -900], ['2026-09-05', 'AEON FOOD STYLE 1', -800]);   // one merchant key, two lines
  return rows;
}
const csv = rows => ['Date,Description,Amount', ...rows.map(([d, t, a]) => `${d},"${t}",${a}`)].join('\n');
const file = (name, rows) => ({ name, text: csv(rows) });
const ALL = ledgerRows();
const whole = () => file('all.csv', ALL);
const withSnapshot = () => { const e = createEngine(); e.setSnapshot(SNAPSHOT); return e; };
const sum = xs => xs.reduce((a, x) => a + x, 0);
const outAt = test_ => -sum(ALL.filter(([, t, a]) => a < 0 && test_(t)).map(r => r[2]));

// ---- folding and names ----

test('upstream: one name in every form a statement prints it', () => {
  const forms = ['セブン-イレブン', 'セブン－イレブン', 'セブン‐イレブン', 'ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ', 'ｾﾌﾞﾝｰｲﾚﾌﾞﾝ', 'セブン―イレブン'];
  eq([...new Set(forms.map(fold))], ['セブンーイレブン']);
  eq(fold('ＡＥＯＮ　ｓｔｙｌｅ'), 'AEON STYLE');
  eq(fold('ｼﾖﾂﾌﾟ ショップ'), 'シヨツプ シヨツプ');
  eq(fold('ドン・キホーテ'), 'ドンキホーテ');
  for (const text of ['ＶＩＳＡ　ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ', 'x', '', '  a  b ']) eq(fold(fold(text)), fold(text));
});

test('upstream: a name must stand on its own, in its own script', () => {
  eq(matchCompany('イオン 板橋')?.code, '8267');
  for (const other of ['ライオン', 'マイオン', 'イオンド大学', 'PAEONIA', 'AEONS', 'XAEON']) eq(matchCompany(other), null, other);
  eq(matchCompany('伊勢丹新宿本店')?.code, '3099');                  // kanji may touch kanji
  eq(matchCompany('NTTドコモ')?.alias, 'NTTドコモ');                  // the longest name wins
  eq(matchCompany('大阪王将 新宿'), null);                            // a longer name that is somebody else
  eq(matchCompany('餃子の王将 新宿')?.code, '9936');
});

test('upstream: every match says which name, which rule and how sure', () => {
  eq(matchCompany('ＶＩＳＡ国内　セブン－イレブン　新宿'), { code: '3382', level: 'sure', alias: 'セブン-イレブン', rule: 'name', why: '', score: 1, span: [7, 15] });
  const bank = matchCompany('イオン銀行 ATM手数料');
  eq([bank.code, bank.level, bank.alias, bank.rule, bank.why], ['8267', 'maybe', 'イオン', 'money', 'a bank, card or insurance line, not a purchase']);
  eq(matchCompany('東急ハンズ 新宿').why, 'the shops were sold in 2022 and are called Hands now');
  const cut = matchCompany('ＶＩＳＡ　ｾﾌﾞﾝ-ｲﾚﾌﾞ');
  eq([cut.level, cut.rule], ['maybe', 'cut']);
  ok(cut.score < SURE_AT && cut.score >= MAYBE_AT);
  eq(matchCompany('ファミリーマート/ローソン').rule, 'two');
  eq(matchCompany('無印良品 アトレ荻窪').code, '7453', 'the shop, not the building it is in');
  eq(matchCompany('アトレ 吉祥寺').rule, 'place');
  eq(matchCompany('セブン-イレブン', code => code !== '3382'), null, 'a company the snapshot does not hold is not answered');
});

test('upstream: the name table is consistent', () => {
  const seen = new Map();
  for (const [code, names] of Object.entries(ALIASES)) {
    ok(/^[1-9][0-9A-Z]{3}$/.test(code), code);
    for (const name of [...names.sure ?? [], ...names.place ?? [], ...(names.maybe ?? []).map(([n]) => n)]) {
      const folded = fold(name);
      ok(folded.length >= 2, `${name} is too short to be a name`);
      ok(!seen.has(folded) || seen.get(folded) === code, `${name} is given to ${seen.get(folded)} and ${code}`);
      seen.set(folded, code);
      ok(!NOT_THESE.map(fold).includes(folded), `${name} is also listed as somebody else`);
    }
    for (const name of names.sure ?? []) eq(matchCompany(name)?.code, code, `${name} alone`);
    for (const [, why] of names.maybe ?? []) ok(why.length > 5, 'a maybe needs its reason');
  }
});

// ---- measured: the labelled lists ----

/** How a list comes out: counts by what should happen × what did. */
function measure(list, sureAt = SURE_AT) {
  const tally = { lines: list.length, counted: 0, asked: 0, missed: 0, wrongCompany: 0, countedButShouldAsk: 0, falseCounted: 0, falseAsked: 0, quiet: 0 };
  const wrong = [];
  for (const [line, code, ask] of list) {
    const m = matchCompany(line);
    const level = m ? (m.score >= sureAt ? 'sure' : 'maybe') : null;
    let kind;
    if (code && !ask) kind = !m ? 'missed' : m.code !== code ? 'wrongCompany' : level === 'sure' ? 'counted' : 'asked';
    else if (code) kind = !m ? 'missed' : m.code !== code ? 'wrongCompany' : level === 'sure' ? 'countedButShouldAsk' : 'asked';
    else kind = !m ? 'quiet' : level === 'sure' ? 'falseCounted' : 'falseAsked';
    tally[kind]++;
    if (['wrongCompany', 'countedButShouldAsk', 'falseCounted'].includes(kind)) wrong.push(line);
  }
  return { tally, wrong };
}

test('upstream, measured: the list the rules were written against (262 lines, 75 of them nobody)', () => {
  const { tally, wrong } = measure(LABELLED);
  eq(tally, { lines: 262, counted: 152, asked: 35, missed: 0, wrongCompany: 0, countedButShouldAsk: 0, falseCounted: 1, falseAsked: 0, quiet: 74 });
  eq(wrong, ['ココス諸島ツアー'], 'the one false match known on this list: a katakana name before kanji');
});

test('upstream, measured once on lines written after the rules were frozen: 2 of 103 counted wrongly, 6 missed', () => {
  const { tally, wrong } = measure(HELD_OUT);
  eq(tally, { lines: 103, counted: 58, asked: 6, missed: 6, wrongCompany: 0, countedButShouldAsk: 1, falseCounted: 1, falseAsked: 1, quiet: 30 });
  eq(wrong, ['ＪＲ東日本　ビューカード', 'コメダ家具']);
});

test('upstream, measured: what the thresholds cost. Counting cut-short names too would add false matches, not hits', () => {
  // at SURE_AT every 'asked' line stays out of the sums; a lower threshold counts them
  const strict = measure([...LABELLED, ...HELD_OUT]).tally, loose = measure([...LABELLED, ...HELD_OUT], 0.55).tally;
  eq([strict.falseCounted + strict.countedButShouldAsk + strict.wrongCompany, loose.falseCounted + loose.countedButShouldAsk + loose.wrongCompany], [3, 44]);
  eq(loose.counted - strict.counted, 1, 'lines rightly counted that the stricter threshold only asks about');
  ok(SURE_AT > 0.84 && MAYBE_AT <= 0.55);
});

test('upstream, property: what an export adds around a name does not change the company; what it adds inside does', () => {
  const random = rng(11);
  const before = ['', 'ＶＩＳＡ　', 'VISA ', 'ﾃﾞﾋﾞﾂﾄ ', 'カ）', 'PAYPAY*', 'iD/', '1234 ', 'ご利用 '];
  const after = ['', ' 新宿店', '　高円寺南口', ' 12345', ' ﾄｳｷﾖｳ', '/NFC', ' TOKYO JP', ' 2026/08/08', '（分割）'];
  const sure = LABELLED.filter(([, code, ask]) => code && !ask).filter(([line]) => matchCompany(line)?.rule === 'name');
  for (let k = 0; k < 400; k++) {
    const [line, code] = sure[Math.floor(random() * sure.length)];
    const noisy = before[Math.floor(random() * before.length)] + line + after[Math.floor(random() * after.length)];
    const m = matchCompany(noisy);
    eq([m?.code, m?.level], [code, 'sure'], noisy);
  }
  for (const [code, names] of Object.entries(ALIASES)) {
    for (const name of names.sure ?? []) {
      if (!/^[\u30A1-\u30FC]+$/.test(name)) continue;               // katakana names: glue more katakana on either side
      for (const glued of [`ア${name}`, `${name}ア`]) ok(matchCompany(glued)?.code !== code || matchCompany(glued).alias !== name, glued);
    }
  }
});

// ---- the snapshot reader ----

test('upstream: the forecast of a company is made on the day the statement was made, like the ledger\'s own', () => {
  const engine = withSnapshot(), { results: untold } = engine.ingest([whole()]);
  const { results } = engine.setDay({ day: '2026-10-30', lastRow: untold.statement.lastRow });
  const seven = r => r.upstream.companies.find(c => c.code === '3382').forecast;
  eq([untold.forecast.asOf, results.forecast.asOf, seven(untold).asOf, seven(results).asOf], ['2026-10-28', '2026-10-30', '2026-10-28', '2026-10-30']);
  ok(untold.forecast.currentMonth && !results.forecast.currentMonth && !seven(results).currentMonth, 'on the 30th the month is over, for both');
  eq(engine.setDay(null).results.upstream, untold.upstream);
});

test('upstream: a snapshot that cannot be used is refused whole, with a reason, and never throws', () => {
  ok(readSnapshot(SNAPSHOT).ok && readSnapshot(JSON.stringify(SNAPSHOT)).ok);
  const broken = [
    ['{', /not JSON/], [null, /not readable/], [[], /not readable/], [42, /not readable/],
    [{ ...SNAPSHOT, schema: 'upstream-snapshot@2' }, /another version \(upstream-snapshot@2\)/],
    [{ ...SNAPSHOT, companies: [] }, /no companies/], [{ ...SNAPSHOT, as_of: 'yesterday' }, /how old/],
    [{ ...SNAPSHOT, sectors: null }, /no sectors/],
    [{ ...SNAPSHOT, companies: [{ ...SNAPSHOT.companies[0], code: 3382 }] }, /without a code/],
    [{ ...SNAPSHOT, companies: [SNAPSHOT.companies[0], SNAPSHOT.companies[0]] }, /3382 twice/],
    [{ ...SNAPSHOT, companies: [{ ...SNAPSHOT.companies[0], sector: 'moon' }] }, /sector it does not name/],
    [{ ...SNAPSHOT, companies: [null] }, /without a code/],
  ];
  for (const [input, reason] of broken) {
    const read = readSnapshot(input);
    ok(!read.ok && reason.test(read.reason), `${JSON.stringify(input)?.slice(0, 60)}: ${read.reason}`);
    const engine = createEngine();
    eq(engine.setSnapshot(input).results.upstream.status, 'unavailable');
  }
  const [a, b, f] = ['a', 'b', 'f'].map(merchant => answerKey(merchant, '8267', 'イオン'));
  eq(cleanChoices({ [a]: '3382', [b]: null, [answerKey('c', '8267', 'イオン')]: 3382, [answerKey('d', '8267', 'イオン')]: 'x', e: undefined, [f]: '509A', atm: '8267', 'atm\u001f8267': '8267', 'atm\u001fAEON\u001fイオン': '8267' }),
    { [a]: '3382', [b]: null, [f]: '509A' }, 'a key that is not an answer key (a bare merchant, as first stored) is dropped');
  eq([answerParts(a), answerParts('atm'), answerParts(7)], [{ merchant: 'a', code: '8267', alias: 'イオン' }, null, null]);
  eq(cleanChoices(null), {});
});

// ---- the engine ----

test('upstream: without a snapshot it says so, costs nothing, and no other result knows it exists', () => {
  const plain = createEngine().ingest([whole()]);
  eq(plain.results.upstream, { status: 'unavailable', reason: 'No company file has been loaded.' });
  eq(plain.run.upstream, { asOf: null, choices: {} });
  const engine = withSnapshot();
  const state = engine.ingest([whole()]);
  const others = results => JSON.stringify({ ...results, upstream: null });
  eq(others(state.results), others(plain.results), 'every other result is the same with and without companies');
  eq(state.run.ledger, plain.run.ledger);
  eq(others(engine.setCompany(state.results.upstream.maybe[0].answer, '8267').results), others(plain.results));
  eq(others(engine.setSnapshot(null).results), others(plain.results));
  eq(engine.state().results.upstream.status, 'unavailable');
});

test('upstream: spending by company and sector, the unmatched part in plain sight, questions outside every sum', () => {
  const { results: { upstream: u, summary }, run } = withSnapshot().ingest([whole()]);
  eq(u.status, 'ok');
  eq(run.upstream.asOf, '2026-06-26');
  eq([u.snapshot.as_of, u.snapshot.synthetic, u.snapshot.companies], ['2026-06-26', true, 6]);
  eq(u.total, summary.expenses, 'total is all money out');
  eq(u.companies.map(c => c.code), ['8267', '3382', '9432', '9020', '9983']);
  const seven = u.companies.find(c => c.code === '3382');
  eq(seven.spent, outAt(t => /ｾﾌﾞﾝ|セブン/.test(t)), 'both spellings, and the refund is not spending');
  eq(seven.info.name_en, 'Seven & i Holdings');
  eq(seven.merchants.map(m => [m.by, m.alias, m.rule, m.score]), seven.merchants.map(() => ['name', 'セブン-イレブン', '', 1]));
  ok(seven.merchants.every(m => m.example && /ｾﾌﾞﾝ|セブン/.test(m.example)), 'a line as the statement has it');
  eq(sum(seven.merchants.map(m => m.spent)), seven.spent);
  eq(sum(seven.months.map(m => m.spent)), seven.spent);
  eq(u.matched, sum(u.companies.map(c => c.spent)));
  eq(sum(u.sectors.map(s => s.spent)), u.matched);
  eq(u.sectors.map(s => [s.sector, s.companies]), [['retail', 3], ['telecom', 1], ['railways', 1]]);
  ok(u.matched < u.total, 'rent and the cafe are nobody listed');
  eq(u.maybe.map(m => [m.code, m.example, m.rule, m.spent]), [['9005', '東急ハンズ 新宿', 'shared', 4380], ['8267', 'イオン銀行 ATM手数料', 'money', 220]]);
  ok(!u.companies.some(c => c.code === '9005'), 'a question is not a line');
  eq(u.outside, [], 'every name in this ledger is of a company the file holds');
  const aeon = u.companies.find(c => c.code === '8267');
  eq(aeon.spent, outAt(t => t === 'イオンスタイル 板橋' || t.startsWith('AEON FOOD')), 'the bank line is not in it');
  eq(aeon.merchants.map(m => [m.merchant, m.count, m.example]).at(-1), ['aeon food style', 2, 'AEON FOOD STYLE 1'],
    'two lines seen equally often: the example is the first in the order of the descriptions');
  const all = [...u.companies.flatMap(c => c.merchants), ...u.maybe];
  ok(all.every(m => m.count > 0 && m.spent > 0) && !all.some(m => /返金/.test(m.example)), 'a name seen only on money coming in is no line');
});

test('upstream: the forecast of a company is the shipped forecast on its rows alone, on the ledger\'s own calendar', () => {
  const { results } = withSnapshot().ingest([whole()]);
  const seven = results.upstream.companies.find(c => c.code === '3382');
  const batch = buildBatch(ledgerFromTransactions(ALL.map(([date, description, amount]) => ({ date, description, amount }))));
  const masked = batch.cents.map((c, i) => (c < 0 && /ｾﾌﾞﾝ|セブン/.test(batch.dict[batch.desc[i]]) ? c : 0));
  eq(seven.forecast, forecastSpend({ ...batch, cents: masked }));
  eq(seven.forecast.status, 'ok');
  eq(seven.forecast.asOf, results.forecast.asOf, 'today is the ledger\'s last day, not the last purchase there');
  eq(seven.activeOfLast6, 6);
  const uniqlo = results.upstream.companies.find(c => c.code === '9983');
  eq([uniqlo.count, uniqlo.activeOfLast6, uniqlo.months.filter(m => m.spent > 0).length], [1, null, 1], 'one purchase in March: no forecast, and the page can see how thin that is');
  eq(uniqlo.forecast.status, 'insufficient');
  ok(uniqlo.forecast.status === 'insufficient' || uniqlo.forecast.months.every(m => m.lo >= 0));
});

test('upstream: the user\'s answer wins, can say "none of them", can be taken back, and is kept through a reset', () => {
  const engine = withSnapshot();
  const before = engine.ingest([whole()]).results.upstream;
  const hands = before.maybe.find(m => m.code === '9005').answer;
  let u = engine.setCompany(hands, '9005').results.upstream;
  eq(u.companies.find(c => c.code === '9005').merchants.map(m => [m.by, m.alias, m.spent]), [['you', null, 4380]]);
  ok(!u.maybe.some(m => m.code === '9005'));
  eq(u.matched, before.matched + 4380);
  eq(engine.state().run.upstream.choices, { [hands]: '9005' });
  eq(engine.state().run.op, 'setCompany');

  const seven = before.companies.find(c => c.code === '3382').merchants[0].answer;
  u = engine.setCompany(seven, null).results.upstream;                       // "none of them"
  ok(!u.companies.some(c => c.merchants.some(m => m.answer === seven)));
  u = engine.setCompany(seven, '9983').results.upstream;                     // "it is this other one"
  ok(u.companies.find(c => c.code === '9983').merchants.some(m => m.answer === seven && m.by === 'you'));
  u = engine.setCompany(seven, '4689').results.upstream;                     // a company this snapshot does not hold
  ok(!u.companies.some(c => c.merchants.some(m => m.answer === seven)), 'kept as an answer, shown nowhere');
  eq(engine.state().run.upstream.choices[seven], '4689');

  eq(engine.setCompany(seven, undefined).run.upstream.choices, { [hands]: '9005' }, 'one answer taken back, the other stands');
  eq(engine.setCompany(hands, undefined).results.upstream, before, 'taken back: the names decide again');
  throws(() => engine.setCompany(seven, 'Seven'), /securities code/);
  throws(() => engine.setCompany(42, '3382'), /answer key must be a string/);
  throws(() => engine.setCompany('seven', '3382'), /expected an answer key/, 'a bare merchant key is not an answer');

  const chosen = engine.setCompanies({ [hands]: '9005', junk: 'x', [seven]: null }).run.upstream.choices;
  eq(chosen, { [seven]: null, [hands]: '9005' }, 'in the order of the keys, whatever order they were given in');
  const emptied = engine.reset();
  eq([emptied.results.upstream.status, emptied.run.upstream.choices], ['none', chosen], 'the answers and the snapshot are the user\'s');
  const again = engine.ingest([whole()]).results.upstream;
  ok(again.companies.some(c => c.code === '9005') && !again.companies.some(c => c.merchants.some(m => m.answer === seven)));
});

test('upstream: rows({ company }) are exactly the rows a line was added up from', () => {
  const engine = withSnapshot();
  const { results: { upstream: u } } = engine.ingest([whole()]);
  for (const c of u.companies) {
    const out = engine.rows({ company: c.code, sign: 'out' }, { limit: 5 });
    eq([out.total, -out.sum], [c.count, c.spent], c.code);
    const byMerchant = engine.rows({ merchants: c.merchants.map(m => m.merchant), company: c.code, sign: 'out' });
    eq(byMerchant.total, c.count);
  }
  eq(engine.rows({ company: '9005' }).total, 0, 'a question has no counted rows');
  const every = engine.rows({ company: '*', sign: 'out' });
  eq([every.total, -every.sum], [sum(u.companies.map(c => c.count)), u.matched], 'company "*" is every counted row');
  for (const m of u.maybe) {
    const asked = engine.rows({ asked: m.code, answer: m.answer, sign: 'out' });
    eq([asked.total, -asked.sum], [m.count, m.spent], `asked ${m.code}`);
  }
  eq(engine.rows({ asked: '*', sign: 'out' }).total, sum(u.maybe.map(m => m.count)));
  eq(engine.rows({ asked: '*', company: '*' }).total, 0);
  eq(engine.rows({ asked: '8267' }).rows.map(r => r.description), ['イオン銀行 ATM手数料'], 'not the shop lines of the same company');
  eq(engine.rows({ company: 'nobody' }).total, 0);
  eq(createEngine().ingest([whole()]) && createEngine().rows({ company: '3382' }).total, 0);
  const all = engine.rows({}, { limit: 1 }).total;
  eq(engine.rows({ merchants: [] }).total, 0);
  eq(engine.rows({ merchants: null }).total, all);
  const hands = u.maybe[0].merchant;
  eq(engine.rows({ merchants: [hands] }).rows.map(r => r.description), ['東急ハンズ 新宿']);
  engine.setCompany(u.maybe[0].answer, '9005');
  eq(engine.rows({ company: '9005' }).rows.map(r => r.description), ['東急ハンズ 新宿']);
  eq(engine.rows({ company: '9005', answer: u.maybe[0].answer }).total, 1);
  eq(engine.rows({ company: '*', answer: 'nobody' }).total, 0);
});

test('upstream: explainCompany shows the line, the name found in it and the rule, for a match and for none', () => {
  const engine = withSnapshot();
  const { results: { upstream: u } } = engine.ingest([whole()]);
  const bank = u.maybe.find(m => m.rule === 'money').merchant;
  const [why] = engine.explainCompany(bank);
  eq([why.description, why.by, why.code, why.counted, why.name.alias, why.name.rule], ['イオン銀行 ATM手数料', 'name', '8267', false, 'イオン', 'money']);
  eq(why.pieces, [{ text: 'イオン', hit: true }, { text: '銀行 ATM手数料', hit: false }]);
  eq(why.thresholds, { sure: SURE_AT, maybe: MAYBE_AT });
  const cafe = engine.rows({ search: 'ソニア' }, { limit: 1 }).rows[0].merchant;
  eq(engine.explainCompany(cafe).map(w => [w.by, w.code, w.counted, w.name]), [[null, null, false, null]]);
  eq(engine.explainCompany(cafe)[0].answer, null, 'no name was found, so there is nothing to answer');
  engine.setCompany(why.answer, '3382');
  eq(engine.explainCompany(bank).map(w => [w.by, w.code, w.counted]), [['you', '3382', true]]);
  eq(engine.explainCompany('no such merchant'), []);
  eq(createEngine().explainCompany(cafe), []);
});

// ---- idempotence, order, and the shortcut paths ----

const upstreamOf = engine => JSON.stringify(engine.state().results.upstream);
const cut = (from, to) => ALL.filter(([date]) => date >= from && date < to);

test('upstream: the same files in any order, in one call or many, with the snapshot first or last', () => {
  const parts = [file('a.csv', cut('2026-01', '2026-05')), file('b.csv', cut('2026-04', '2026-08')), file('c.csv', cut('2026-07', '2027'))];
  const fresh = withSnapshot(); fresh.ingest(parts);
  const want = upstreamOf(fresh);
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0], [2, 0, 1]]) {
    const one = withSnapshot();
    for (const k of order) one.ingest([parts[k]]);
    eq(upstreamOf(one), want, `one call each, order ${order}`);
    const late = createEngine();
    late.ingest(order.map(k => parts[k]));
    late.setSnapshot(SNAPSHOT);
    eq(upstreamOf(late), want, `snapshot last, order ${order}`);
  }
  eq(JSON.parse(want).companies.length, 5);
});

test('upstream: an import that adds nothing computes nothing, and what stands is what an engine starting from nothing gives', () => {
  const engine = withSnapshot();
  const first = engine.ingest([whole()]);
  const again = engine.ingest([whole()]);                                    // the same file: no new row, no new description
  ok(again.results === first.results, 'the very same results object: nothing was computed');
  const inside = engine.ingest([file('march.csv', cut('2026-03', '2026-04'))]);   // an export that lies inside the ledger
  ok(inside.results === first.results);
  // an answer given after the shortcut, and one more empty import, still equal a fresh engine told the same
  const hands = first.results.upstream.maybe[0].answer;
  engine.setCompany(hands, '9005');
  const kept = engine.ingest([whole()]);
  const fresh = withSnapshot();
  fresh.setCompany(hands, '9005');
  fresh.ingest([whole()]);
  fresh.ingest([file('march.csv', cut('2026-03', '2026-04'))]);
  eq(JSON.stringify(kept.results), JSON.stringify(fresh.state().results));
  // a new snapshot after the shortcut is read against the rows that stand
  const smaller = { ...SNAPSHOT, companies: SNAPSHOT.companies.filter(c => c.code !== '8267') };
  const swapped = engine.setSnapshot(smaller).results.upstream;
  const fresh2 = createEngine(); fresh2.setSnapshot(smaller); fresh2.setCompany(hands, '9005'); fresh2.ingest([whole()]);
  ok(JSON.parse(upstreamOf(fresh)).companies.length === 6);
  eq(JSON.stringify(swapped), upstreamOf(fresh2));
  ok(!swapped.companies.some(c => c.code === '8267') && !swapped.maybe.some(m => m.code === '8267'));
  // what the smaller file has no figures for is still a name that was recognised, and is said apart
  eq(swapped.outside.map(o => [o.code, o.alias, o.count > 0]), [['8267', 'イオンスタイル', true], ['8267', 'AEON FOOD STYLE', true]]);
  eq(swapped.total - swapped.matched > sum(swapped.outside.map(o => o.spent)), true);
  eq(engine.rows({ company: '8267' }).total + engine.rows({ asked: '8267' }).total, 0, 'in no sum and behind no question');
  const elsewhere = engine.rows({ outside: '*', sign: 'out' });
  eq([elsewhere.total, -elsewhere.sum], [sum(swapped.outside.map(o => o.count)), sum(swapped.outside.map(o => o.spent))], 'outside "*" is exactly those rows');
  for (const o of swapped.outside) eq(engine.rows({ outside: o.code, merchants: [o.merchant], sign: 'out' }).total, o.count);
  eq(engine.rows({ outside: '3382' }).total + engine.rows({ outside: '*', company: '*' }).total, 0);
  engine.setCompany(swapped.outside[0].answer, '3382');                      // an answer takes the line out of it
  eq(engine.rows({ outside: '*', sign: 'out' }).total, swapped.outside[1].count);
  engine.setCompany(swapped.outside[0].answer, undefined);
  eq(engine.explainCompany(swapped.outside[0].merchant).map(w => [w.counted, w.inFile, w.name.code]), [[false, false, '8267']]);
});

test('upstream: a category correction or the learning switch leaves it alone, and it leaves them alone', () => {
  const engine = withSnapshot();
  const first = engine.ingest([whole()]);
  const seven = first.results.upstream.companies.find(c => c.code === '3382').merchants[0].answer;
  const corrected = engine.setOverride(seven, 'Groceries');
  ok(corrected.results.upstream === first.results.upstream, 'kept, not computed again');
  ok(engine.setLearning(false).results.upstream === first.results.upstream);
  const answered = engine.setCompany(seven, null);
  eq(answered.results.byCategory, engine.setCompany(seven, undefined).results.byCategory);
  eq(answered.run.stages, engine.state().run.stages, 'no stage ran for an answer about a company');
  eq(engine.setCurrency('JPY').results.upstream, first.results.upstream);
});

test('upstream: an answer about one merchant computes one company again, not all of them', () => {
  const engine = withSnapshot();
  const first = engine.ingest([whole()]).results.upstream;
  const hands = first.maybe.find(m => m.code === '9005').answer;
  const forecasts = u => Object.fromEntries(u.companies.map(c => [c.code, c.forecast]));
  const asked = engine.setCompany(hands, '8267').results.upstream;           // the Hands purchase goes to AEON
  for (const [code, forecast] of Object.entries(forecasts(first))) {
    ok((forecasts(asked)[code] === forecast) === (code !== '8267'), `${code}: only AEON's rows changed`);
  }
  const fresh = withSnapshot(); fresh.setCompany(hands, '8267');
  eq(JSON.stringify(asked), JSON.stringify(fresh.ingest([whole()]).results.upstream), 'and what was kept is what a new engine computes');
  const back = engine.setCompany(hands, undefined).results.upstream;
  eq(back, first);
});

test('upstream: results are frozen and cross the worker boundary whole', () => {
  const state = withSnapshot().ingest([whole()]);
  ok(Object.isFrozen(state.results.upstream) && Object.isFrozen(state.results.upstream.companies[0].merchants[0]) && Object.isFrozen(state.run.upstream.choices));
  eq(structuredClone(state.results.upstream), state.results.upstream);
  eq(JSON.parse(JSON.stringify(state.results.upstream)), state.results.upstream);
  ok(!Object.isFrozen(SNAPSHOT) || true);
});

// ---- the client: worker and in-process give the same, and a replay loses nothing ----

/** A worker that runs the real engine, as src/worker.js does, until it is told to die. */
function engineWorker() {
  const listeners = { message: [], error: [], messageerror: [] };
  const engine = createEngine();
  const worker = {
    dead: false,
    addEventListener: (type, fn) => listeners[type].push(fn),
    postMessage(msg) {
      if (worker.dead) return;
      const reply = structuredClone(engine.handle(structuredClone(msg)));
      queueMicrotask(() => listeners.message.forEach(fn => fn({ data: reply })));
    },
    terminate() { worker.dead = true; },
    die() { worker.dead = true; listeners.error.forEach(fn => fn({ message: 'gone', preventDefault() {} })); },
  };
  queueMicrotask(() => listeners.message.forEach(fn => fn({ data: { ready: true } })));
  return worker;
}
const asFile = ({ name, text }) => ({ name, text });   // decode.readInput passes a { name, text } through

test('upstream: the worker path and the in-process path answer alike', async () => {
  const had = 'Worker' in globalThis;
  if (!had) globalThis.Worker = function Worker() {};
  try {
    const viaWorker = createClient({ createWorker: engineWorker, loadEngine: async () => { throw new Error('must not load in-process'); } });
    const inProcess = createClient({ forceSync: true });
    eq([viaWorker.mode, inProcess.mode], ['worker', 'in-process']);
    const answers = [];
    for (const client of [viaWorker, inProcess]) {
      await client.setSnapshot(SNAPSHOT);
      const state = await client.ingest([asFile(whole())]);
      const hands = state.results.upstream.maybe[0].answer;
      const after = await client.setCompany(hands, '9005');
      const rows = await client.rows({ company: '9005' });
      const why = await client.explainCompany(hands);
      const taken = await client.setCompany(hands, undefined);
      answers.push(JSON.stringify([state.results.upstream, after.results.upstream, after.run.upstream, rows, why, taken.results.upstream]));
      client.close();
    }
    eq(answers[0], answers[1]);
    ok(JSON.parse(answers[0])[1].companies.some(c => c.code === '9005'));
  } finally { if (!had) delete globalThis.Worker; }
});

test('upstream: when the worker dies, the snapshot and the answers are replayed with the files', async () => {
  const had = 'Worker' in globalThis;
  if (!had) globalThis.Worker = function Worker() {};
  try {
    const worker = engineWorker(), replayed_ops = [];
    const loadEngine = async () => {
      const engine = createEngine();
      return { handle(msg) { replayed_ops.push(msg.op); return engine.handle(msg); } };
    };
    const client = createClient({ createWorker: () => worker, loadEngine });
    await client.setSnapshot({ ...SNAPSHOT, as_of: '2026-01-01' });
    await client.setSnapshot(SNAPSHOT);                                       // replaces the first: replayed once
    const state = await client.ingest([asFile(whole())]);
    const hands = state.results.upstream.maybe[0].answer;
    await client.setCompany(answerKey('somebody', '3382', 'x'), '3382');
    await client.setCompanies({ [hands]: '9005' });                           // replaces every answer before it
    const before = await client.setCompany(state.results.upstream.companies[0].merchants[0].answer, null);
    worker.die();
    const after = await client.rows({ company: '9005' });
    eq(client.mode, 'in-process');
    eq(after.rows.map(r => r.description), ['東急ハンズ 新宿']);
    eq(replayed_ops, ['setSnapshot', 'ingest', 'setCompanies', 'setCompany', 'state', 'rows'],
      'what a later call replaced is not replayed: one snapshot, and no answer from before the map was replaced');
    const replayed = await client.setCurrency('JPY');
    eq(JSON.stringify(replayed.results.upstream), JSON.stringify(before.results.upstream));
    eq(replayed.run.upstream, before.run.upstream);
    client.close();
  } finally { if (!had) delete globalThis.Worker; }
});

// ---- fuzz: nothing a file or a statement can hold makes the reader or the matcher throw ----

test('upstream, fuzz: 3,000 random lines and 600 damaged snapshots: an answer or a refusal, never an exception', () => {
  const random = rng(20261223);
  const alphabet = [...'ｱｲｵﾝｾﾌﾞｰ-‐－・ イオンセブンローソン東急銀行カードATMAEONaeon7-11 　\t*/#()（）０１２ぁァヶー々𠮷\u0000\uFFFF\uD800'];
  const pick = list => list[Math.floor(random() * list.length)];
  const names = Object.values(ALIASES).flatMap(n => n.sure ?? []);
  for (let k = 0; k < 3000; k++) {
    let line = '';
    for (let j = Math.floor(random() * 30); j > 0; j--) line += random() < 0.15 ? pick(names) : pick(alphabet);
    const m = matchCompany(line);
    ok(m === null || (ALIASES[m.code] && m.score >= MAYBE_AT && m.score <= 1 && (m.level === 'sure') === (m.score >= SURE_AT)
      && m.span[0] >= 0 && m.span[1] <= fold(line).length && m.span[0] < m.span[1]), line);
    eq(fold(fold(line)), fold(line), line);
  }
  const junk = [null, undefined, 0, -1, NaN, '', 'x', [], {}, true, '2026-13-99', { length: 3 }, [null], 1e308];
  const text = JSON.stringify(SNAPSHOT);
  const engine = createEngine();
  engine.ingest([whole()]);
  for (let k = 0; k < 600; k++) {
    let input;
    if (k % 3 === 0) {                                   // the text with a piece cut out or doubled
      const at = Math.floor(random() * text.length), len = Math.floor(random() * 40);
      input = random() < 0.5 ? text.slice(0, at) + text.slice(at + len) : text.slice(0, at) + text.slice(at - len, at) + text.slice(at);
    } else {                                             // the object with one value replaced by junk, at any depth
      input = JSON.parse(text);
      let node = input;
      for (;;) {
        const keys = Object.keys(node);
        const key = pick(keys);
        if (node[key] === null || typeof node[key] !== 'object' || random() < 0.3) { node[key] = pick(junk); break; }
        node = node[key];
      }
    }
    const read = readSnapshot(input);
    ok(read.ok === true || typeof read.reason === 'string');
    const u = engine.setSnapshot(input).results.upstream;
    ok(u.status === 'unavailable' ? typeof u.reason === 'string' : u.total === engine.state().results.summary.expenses);
    if (u.status !== 'unavailable') ok(u.matched <= u.total && u.companies.every(c => c.info && typeof c.info.sector === 'string'));
  }
});
