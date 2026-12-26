// The words and shapes of the Plan ahead card (src/ui/plan.js), without a browser: how a typed amount is read, how a chance is
// said, what one changed bill is said to do, and that every figure opens rows that exist. The card itself is tested
// in tests/plan-page.mjs.
import { test, eq, ok } from './harness.js';
import {
  chanceText, cautionText, countAtMost, readAmount, readPrice, periodsOf, roundNear, answerText, changeText, recordText, planTrace, planBillsTrace, planIrregularTrace, planFoldTrace, planMethod, testedText, runningTotal, bandPath, TESTED,
} from '../src/ui/plan.js';
import { traceSummary } from '../src/ui/trace.js';
import { createEngine } from '../src/engine/engine.js';
import { generateSampleCSV } from '../src/sample.js';

const fmt = (amount, style) => (style === 'whole' || style === 'tick' ? `€${Math.round(amount).toLocaleString('en-US')}` : `€${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const engine = createEngine({ currentYear: 2026 });
engine.ingest([{ name: 'mid.csv', text: generateSampleCSV({ seed: 7, months: 18, endDate: '2026-09-17' }) }]);
const plan = /** @type {import('../src/engine/types.js').Plan} */ (engine.plan()), record = engine.planRecord(), periods = periodsOf(plan);

test('plan card: a chance is said in tenths, and never as certain or impossible', () => {
  eq([0, 0.049, 0.05, 0.149, 0.2, 0.349, 0.5, 0.651, 0.9, 0.95, 0.951, 1].map(chanceText), ['less than 1 in 20', 'less than 1 in 20', 'about 1 in 10', 'about 1 in 10', 'about 2 in 10', 'about 3 in 10',
    'about 5 in 10', 'about 7 in 10', 'about 9 in 10', 'about 9 in 10', 'more than 19 in 20', 'more than 19 in 20']);
});

test('plan card: amounts are read the way people write them in Europe, America and Japan', () => {
  for (const [text, amount] of /** @type {[string, number][]} */ ([['1900', 1900], ['1,900', 1900], ['1.900', 1900], ['1.900,50', 1900.5], ['1,900.50', 1900.5], ['1 900', 1900], ['€1,900', 1900], ['1900 EUR', 1900], ['１９００', 1900], ["1'900", 1900],
    ['12,5', 12.5], ['12.50', 12.5], ['0', 0], ['1.234.567', 1234567], ['0,99', 0.99], ['150,000', 150000], ['1234.567', 1234.567], ['0,480', 0.48], ['0.500', 0.5]])) eq(readAmount(text), amount, `"${text}":`);
  for (const text of ['', 'abc', '-5', '1,2.3,4', '12a', '.', ',5', '1e5', '999999999999999']) ok(Number.isNaN(readAmount(text)), `"${text}" was read as ${readAmount(text)}`);
});

test('plan card: the periods are the months the plan reaches, and the whole year where the ledger has it', () => {
  eq(periods.map(p => p.id), ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', 'year']);
  eq([periods[0].label, periods[3].label, periods[7].label], ['in September 2026', 'from September 2026 to December 2026', 'in all of 2026']);
  eq([periods[0].lead, periods[3].lead, periods[7].lead, periods[7].before], [0, 3, 3, plan.yearSoFar?.spent]);
  // A ledger that begins in March does not have its year.
  const late = createEngine({ currentYear: 2026 });
  late.ingest([{ name: 'late.csv', text: generateSampleCSV({ seed: 7, months: 6, endDate: '2026-09-17' }) }]);
  ok(!periodsOf(late.plan()).some(p => p.id === 'year'));
});

test('plan card: the answer counts the futures, and the year adds what it had cost before', () => {
  const at = periods[0], { totals } = plan.ends[0], amount = totals[699] + 0.004;
  eq([countAtMost(totals, totals[699]), countAtMost(totals, -1), countAtMost(totals, Infinity)], [700, 0, 1000]);
  const answer = answerText(plan, at, amount, fmt);
  eq([answer.words, answer.count, answer.share], ['About 7 in 10', 700, 0.7]);
  ok(answer.detail.startsWith('700 of 1,000 futures drawn from your own rows stay at €') && answer.detail.endsWith(`in September 2026, with ${fmt(plan.spentSoFar)} spent already.`), answer.detail);
  ok(answerText(plan, at, 1900.5, fmt).detail.includes('€1,900.50 or less') && answerText(plan, at, 1900, fmt).detail.includes('€1,900 or less'), 'the amount that was typed is the amount that is answered');
  const year = periods[7], before = plan.yearSoFar?.spent ?? 0;
  eq(answerText(plan, year, plan.ends[3].totals[299] + before, fmt).count, 300);
  const passed = answerText(plan, at, plan.spentSoFar - 1, fmt);
  eq([passed.words, passed.share], ['Already passed', 0]);
  eq([answerText(plan, at, NaN, fmt).words, answerText(plan, at, NaN, fmt).share], ['Type an amount', null]);
  ok(answer.likely.startsWith(`Likely ${fmt(plan.ends[0].lo, 'whole')} to ${fmt(plan.ends[0].hi, 'whole')} in September 2026`));
  eq([roundNear(1570), roundNear(96), roundNear(25525), roundNear(7), roundNear(0)], [1600, 96, 26000, 7, 0]);
});

test('plan card: one changed bill is said in money, with the chance before and after', () => {
  const bill = plan.basis.bills.find(b => !b.varies && b.cadence === 'monthly' && b.amount > 5 && b.amount < 50);
  ok(bill);
  if (!bill) return;
  const cancelled = /** @type {import('../src/engine/types.js').Plan} */ (engine.plan({ merchant: bill.merchant, kind: 'cancel' })), amount = plan.ends[3].mid;
  const text = changeText(cancelled, periods[3], amount, fmt);
  ok(/^Without .+, €\d+ less is spent by the end of December 2026/.test(text) && /counted in the same 1,000 futures \(\d+ before, \d+ now\)\.$/.test(text), text);
  ok(countAtMost(cancelled.changed?.ends[3].totals ?? [], amount) >= countAtMost(plan.ends[3].totals, amount), 'less is spent, so no fewer futures stay under');
  const same = /** @type {import('../src/engine/types.js').Plan} */ (engine.plan({ merchant: bill.merchant, kind: 'price', amount: bill.amount }));
  ok(changeText(same, periods[3], amount, fmt).endsWith('costs now. Type another price.'));
  const dearer = /** @type {import('../src/engine/types.js').Plan} */ (engine.plan({ merchant: bill.merchant, kind: 'price', amount: bill.amount + 10 }));
  ok(/ more is spent by the end of December 2026/.test(changeText(dearer, periods[3], amount, fmt)));
  const nothing = { ...cancelled, changed: cancelled.changed && { ...cancelled.changed, ends: cancelled.changed.ends.map(end => ({ ...end, difference: { lo: 0, mid: 0, hi: 0 } })) } };
  ok(changeText(nothing, periods[0], amount, fmt).includes('no charge of it falls due before then'));
  eq(changeText(plan, periods[0], amount, fmt), '');
});

test('plan card: the record says how many, how often, and that few or overlapping plans are weak evidence', () => {
  ok(recordText(null, plan, periods[0]).endsWith('…'));
  const said = recordText(record, plan, periods[3]), lead = record.leads[3];
  ok(said.includes(`made on the same day of ${lead.n} earlier months, for the end of the third month after, the likely range held ${lead.inside} of ${lead.n} times (aim: 8 in 10)`) && said.endsWith('fewer tests than they look.'), said);
  const few = { status: /** @type {const} */ ('ok'), leads: record.leads.map(l => ({ ...l, n: 3, inside: 2, below: 0, above: 1, folds: [] })) };
  ok(recordText(few, plan, periods[0]).endsWith('held 2 of 3 times (aim: 8 in 10); 1 ended above it. That is few to judge by.'));
  ok(recordText({ status: 'ok', leads: record.leads.map(l => ({ ...l, n: 0 })) }, plan, periods[6]).startsWith('No plan this long can be checked'));
});

test('plan card: a short record on this ledger is said beside the chance, with its count and which way it missed', () => {
  const having = (n, inside, above) => ({ status: /** @type {const} */ ('ok'), leads: record.leads.map(l => ({ ...l, n, inside, above, below: n - inside - above, folds: [] })) });
  eq(cautionText(having(7, 4, 3), periods[0]), 'On this ledger such ranges held 4 of 7 times, and mostly missed because more was spent. The chance may be too high.');
  ok(cautionText(having(8, 3, 1), periods[0]).endsWith('because less was spent. The chance may be too low.'));
  ok(cautionText(having(8, 4, 2), periods[0]).endsWith('missed on both sides. The range may be too narrow.'));
  for (const fine of [having(4, 1, 3), having(5, 3, 2), having(10, 8, 2), null]) eq(cautionText(fine, periods[0]), '');
});

test('plan card: every trace asks for rows that exist, and the sums among them are reproduced', () => {
  const read = spec => traceSummary(engine.rows(spec.query, { limit: 5 }), spec.value, { fmtMoney: fmt, note: spec.note, totalRows: 1000 });
  for (const period of periods) {
    const spec = planTrace(plan, period, fmt), seen = read(spec);
    ok(seen.check.kind === 'note' && !seen.count.startsWith('0 '), `${period.id}: ${seen.line}`);
    ok(spec.computedAs.includes(`spent from ${plan.from} to ${plan.asOf}: ${fmt(plan.spentSoFar)}`) && spec.computedAs.endsWith(`the middle one ends at ${fmt(spec.value)}`), spec.computedAs);
  }
  ok(!read(planBillsTrace(plan, fmt)).count.startsWith('0 '));
  if (plan.basis.irregular.rows.length) eq(read(planIrregularTrace(plan, fmt)).check.kind, 'match');
  for (const lead of record.leads) for (const fold of lead.folds) eq(read(planFoldTrace(fold, fold.madeOn, fmt)).check.kind, 'match', `${fold.madeOn} until ${fold.until}:`);
});

test('plan card: the method carries this ledger\'s numbers, and the test says what failed and who was tested', () => {
  const lines = planMethod(plan).join(' ');
  ok(lines.includes('1,000 futures') && lines.includes(`${plan.basis.priceChanges.count} of ${plan.basis.priceChanges.charges} monthly charges`), lines);
  const tested = testedText();
  for (const word of ['made-up households', '11 months ahead did not pass', 'No real bank statement was tested', 'a change of life']) ok(tested.includes(word), word);
  // The figures are those of the confirmation run, as docs/PLAN-AHEAD.md prints them.
  ok(tested.includes('held 79% to 88% of the time') && tested.includes('it held 53% of the time') && tested.includes('in the last two months, 22%'), tested);
  for (const text of [lines, tested]) ok(!/you should|try to|good|bad|warning|overspen/i.test(text), 'no advice and no judgement');
});

test('plan card: the drawing is made of closed bands and a running total', () => {
  eq(runningTotal({ '2026-09-01': 10, '2026-09-03': 2.5 }, '2026-09-01', '2026-09-04', 100), [110, 110, 112.5, 112.5]);
  eq(bandPath(d => d * 10, [0, 1], [2, 3], v => 10 - v), 'M0 8L10 7L10 9L0 10Z');
});

test('plan card: every price that the card reads is one the engine takes', () => {
  const bill = plan.basis.bills.find(b => !b.varies)?.merchant ?? '';
  for (const text of ['0', '12,99', '999999999', '1000000000']) eq(/** @type {any} */ (engine.plan({ merchant: bill, kind: 'price', amount: readPrice(text) })).changed.amount, readPrice(text));
  for (const text of ['1000000001', '5,000,000,000', '99999999999', 'x']) ok(Number.isNaN(readPrice(text)), `"${text}" goes to the engine, which refuses it, and the card is gone at the next redraw`);
});

test('engine: a statement said to be made long after its last row has no plan, because empty months are not cheap months', () => {
  const e = createEngine({ currentYear: 2026 });
  e.ingest([{ name: 'a.csv', text: generateSampleCSV({ seed: 7, months: 12, endDate: '2026-06-12' }) }]);
  const lastRow = e.state().run.ledger.to ?? '', said = day => { e.setDay({ day, lastRow }); return e.plan(); };
  eq(said('2026-07-13').status, 'ok', '31 days, as between two rows;');
  for (const day of ['2026-07-14', '2026-08-20', '2026-09-20', '2027-06-12']) {
    const none = /** @type {any} */ (said(day));
    eq([none.status, none.asOf], ['insufficient', day]);
    ok(none.reason.includes('more than 31 days') && !/undefined|NaN/.test(none.reason), none.reason);
    eq(e.plan({ merchant: 'netflix', kind: 'cancel' }).status, 'insufficient');
    ok(e.planRecord().leads.every(lead => lead.n === 0));
  }
  eq(e.setDay(null) && e.plan().status, 'ok');
});

test('engine: a plan is asked for, kept while the rows and the day stand, and made anew when they do not', () => {
  const e = createEngine({ currentYear: 2026 }), text = generateSampleCSV({ seed: 7, months: 12, endDate: '2026-09-17' });
  eq(e.plan().status, 'insufficient');
  e.ingest([{ name: 'a.csv', text }]);
  const first = e.plan(), kept = e.planRecord();
  e.setOverride('mercadona madrid', 'Dining');
  e.setCurrency('USD');
  ok(e.plan() === first && e.planRecord() === kept, 'made again for a category or a currency');
  ok(Object.isFrozen(first));
  const lastRow = e.state().run.ledger.to ?? '';
  e.setDay({ day: '2026-09-20', lastRow });
  const moved = e.plan();
  eq([first.asOf, moved.asOf], [lastRow, '2026-09-20']);
  eq(e.setDay(null) && e.plan(), first, 'the same rows and day, the same futures;');
  // the message form, as the worker is asked; a mistake is an answer, not a crash
  eq(e.handle({ id: 1, op: 'plan', args: [{ merchant: 'x', kind: 'sell' }] }).ok, false);
  eq(e.handle({ id: 1, op: 'plan', args: [{ merchant: 'x', kind: 'price', amount: -1 }] }).ok, false);
  eq(/** @type {any} */ (e.handle({ id: 1, op: 'plan', args: [{ merchant: 'no such bill', kind: 'cancel' }] })).result.changed, null);
  // two import orders, one ledger, one plan
  const half = text.split('\n'), a = { name: 'a.csv', text: half.slice(0, 250).join('\n') }, b = { name: 'b.csv', text: [half[0], ...half.slice(200)].join('\n') };
  const one = createEngine({ currentYear: 2026 }), two = createEngine({ currentYear: 2026 });
  one.ingest([a]); one.ingest([b]); two.ingest([b]); two.ingest([a]);
  eq(one.plan(), two.plan());
});
