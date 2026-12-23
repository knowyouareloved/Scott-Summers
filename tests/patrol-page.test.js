// Patrol of the forecast and the page: what was found wrong in the numbers and sentences the
// page prints, one test per finding. The part of it that needs a browser is in tests/browser.mjs.
import { test, eq, ok } from './harness.js';
import { parseFile } from '../src/engine/ingest.js';
import { createEngine } from '../src/engine/engine.js';
import { stripModel } from '../src/ui/strip.js';
import { forecastView, monthsList } from '../src/ui/forecast.js';
import { recurringTrace, regularityText, nextText, monthYear, kpiCards } from '../src/ui/traces.js';
import { formatMoney } from '../src/ui/money.js';
import { merchantName, merchantTitle, insightText, insightMerchants, shortMonth, longMonth, monthLabels, futureNotice } from '../src/ui/helpers.js';


test('receipt: a note about one row says "1 row has", not "1 rows have"', () => {
  const file = rows => `Date,Description,Amount,Debit,Credit\n${rows.join('\n')}\n`;
  const plain = ['15/03/2026,A,-3.00,,', '16/03/2026,B,-4.00,,'];
  eq(parseFile('a.csv', file([...plain, '17/03/2026,C,,5.00,'])).format.notes,
    ['1 row has no number under "Amount" and was read from "Debit" and "Credit"']);
  eq(parseFile('a.csv', file([...plain, '17/03/2026,C,,5.00,', '18/03/2026,D,,,6.00'])).format.notes,
    ['2 rows have no number under "Amount" and were read from "Debit" and "Credit"']);
  const two = other => `Date,Description,Amount,Original Amount\n15/03/2026,A,-3.00,-3.00\n16/03/2026,B,-4.00,-4.00\n17/03/2026,C,-5.00,${other}\n`;
  eq(parseFile('a.csv', two('-6.00')).format.notes, ['amounts were read from "Amount"; "Original Amount" holds other numbers on 1 row']);
});

test('strip: one row and one duplicate are said in the singular', () => {
  const e = createEngine();
  const line = 'Date,Description,Amount\n15/03/2026,A,-3.00\n';
  eq(stripModel(e.ingest([{ name: 'a.csv', text: line }]).run).balance.text, '1 row read = 1 loaded + 0 duplicates + 0 quarantined');
  eq(stripModel(e.ingest([{ name: 'b.csv', text: line }]).run).balance.text, '2 rows read = 1 loaded + 1 duplicate + 0 quarantined');
});

const RLO = '\u202e', FSI = '\u2068', PDI = '\u2069';

test('names: a letter after an accented one is not the start of a word', () => {
  eq(['perfumería ana', 'peluquería', 'nómina', 'el corte inglés', 'h&m', 'niño', 'o\'hare', '7eleven', '12345', 'śnieżka'].map(merchantName),
    ['Perfumería Ana', 'Peluquería', 'Nómina', 'El Corte Inglés', 'H&M', 'Niño', 'O\'Hare', '7eleven', '12345', 'Śnieżka']);
});

test('names: a merchant cannot turn round the amount that stands after its name', () => {
  eq(merchantName(`${RLO}4021`), '4021', 'an override character is dropped');
  eq(merchantName('שלום'), `${FSI}שלום${PDI}`, 'a right-to-left name is isolated in its sentence');
  eq(merchantTitle('שלום'), 'שלום', 'and stands alone in the CSV download');
});

/** Twelve ordinary charges and one of 900 at `name`, seen five times before at 20. */
const withUnusual = name => {
  const rows = Array.from({ length: 6 }, (_, k) => `0${k + 1}/03/2026,"${name}",-20.00`);
  return `Date,Description,Amount\n${rows.join('\n')}\n25/03/2026,"${name}",-900.00\n`;
};

test('insights: a merchant is called what the rest of the page calls it, and one without a name is said to have none', () => {
  const sentence = name => {
    const { results } = createEngine().ingest([{ name: 'a.csv', text: withUnusual(name) }]);
    return results.insights.map(i => insightText(i.text, insightMerchants(results))).find(text => text.startsWith('Unusual'));
  };
  ok(sentence('').includes(' at (no merchant name) on 2026-03-25, about 45× '), sentence(''));
  ok(sentence('Perfumería Ana').includes(' at Perfumería Ana on '), sentence('Perfumería Ana'));
  ok(sentence(`${RLO}4021`).includes(' at 4021 on '), sentence(`${RLO}4021`));
  ok(sentence('$& Cañas').includes(' at Cañas on ') || sentence('$& Cañas').includes(' at & Cañas on '), sentence('$& Cañas'));
  eq(insightText(' has gone up by €2.00 since your first charge.', ['']), '(no merchant name) has gone up by €2.00 since your first charge.');
  eq(insightText('PerfumeríA has gone up by €2.00 since your first charge.', ['perfumería']), 'Perfumería has gone up by €2.00 since your first charge.');
});

test('insights: nothing kept is 0%, not -0%', () => {
  const text = 'Date,Description,Amount\n01/03/2026,Payroll,1000.00\n15/03/2026,A,-1001.00\n';
  const { results } = createEngine().ingest([{ name: 'a.csv', text }]);
  eq(insightText(results.insights[0].text), 'You kept 0% of your income (spending exceeded income).');
});

const money = (amount, style) => `€${amount.toFixed(style === 'whole' ? 0 : 2)}`;
const cardOf = lines => {
  const { results } = createEngine().ingest([{ name: 'a.csv', text: `Date,Description,Amount\n${lines.join('\n')}\n` }]);
  return { ...results, view: forecastView(results.forecast, { fmt: money }) };
};
/** Eight complete months of 2026 with two trips to the supermarket each, and what `more(month)` adds. */
const eightMonths = more => ['01', '02', '03', '04', '05', '06', '07', '08']
  .flatMap(m => [`2026-${m}-02,LIDL,-100`, `2026-${m}-${m === '02' ? 28 : 30},LIDL,-100`, ...more(m)]);

test('forecast: a bill charged again, or at a new price, in the month in progress is said to have been', () => {
  const { recurring, forecast, view } = cardOf([
    ...eightMonths(m => [`2026-${m}-07,NETFLIX,-10`, ...(m === '08' ? [] : [`2026-${m}-05,BASIC FIT GYM,-20`])]),
    '2026-09-05,BASIC FIT GYM,-20', '2026-09-07,NETFLIX,-12', '2026-09-10,LIDL,-50']);
  eq(recurring.map(r => [r.merchant, r.active]), [['basic fit gym', true], ['netflix', true]], 'the table above calls both active');
  eq([forecast.basis.stopped[0].since, forecast.basis.bills[0].since], [{ month: '2026-09', amount: 20 }, { month: '2026-09', amount: 12 }]);
  const october = view.tiles[1].trace.computedAs.split('\n');
  eq(october.slice(0, 4), [
    'bills due in October 2026, each at its latest amount in a complete month',
    '    Netflix: €10.00; since then €12.00, in 2026-09',
    '  = €10.00',
    '  not counted, because they did not come when they were due: Basic Fit Gym (last in 2026-07, then again in 2026-09)']);
  // Nothing newer: nothing to say.
  const plain = cardOf(eightMonths(m => [`2026-${m}-07,NETFLIX,-10`]));
  eq([plain.forecast.basis.bills[0].since, plain.view.tiles[0].trace.computedAs.split('\n')[1]], [undefined, '    Netflix: €10.00']);
});

test('forecast: the bills a trace does not list are counted and summed, so its lines add up', () => {
  const { view, forecast } = cardOf(eightMonths(m => Array.from({ length: 13 }, (_, k) => `2026-${m}-07,SHOP ${'abcdefghijklm'[k]}x,-${10 + k}.10`)));
  const lines = view.tiles[0].trace.computedAs.split('\n').filter(line => line.startsWith('    '));
  eq([lines.length, lines.at(-1)], [11, '    and 3 more: €33.30']);
  const listed = lines.reduce((sum, line) => sum + Math.round(Number(line.split('€')[1]) * 100), 0);
  eq(listed, Math.round(forecast.months[0].bills * 100));
});

test('forecast: a merchant whose name says how often it charges is not said to be quarterly twice', () => {
  const quarterly = name => cardOf(eightMonths(m => (['02', '05', '08'].includes(m) ? [`2026-${m}-07,${name},-30`] : []))).view.tiles[2];
  eq(quarterly('MOVISTAR QUARTERLY').parts, '€30 bills (with Movistar Quarterly) + €200 everything else');
  ok(quarterly('MOVISTAR QUARTERLY').trace.computedAs.includes('    Movistar Quarterly: €30.00\n'));
  eq(quarterly('MOVISTAR').parts, '€30 bills (with Movistar, quarterly) + €200 everything else');
});

test('forecast: the months behind a median are named without the ones that are missing', () => {
  eq(monthsList(['2026-01', '2026-02', '2026-03']), '2026-01 to 2026-03');
  eq(monthsList(['2025-11', '2025-12', '2026-01', '2026-03', '2026-05', '2026-06']), '2025-11 to 2026-01, 2026-03, 2026-05 and 2026-06');
  eq([monthsList(['2026-01', '2026-02']), monthsList(['2026-01'])], ['2026-01 and 2026-02', '2026-01']);
});

test('forecast: the parts printed on a tile add up to the figure above them', () => {
  const sum = text => [...text.matchAll(/€(\d+(?:\.\d+)?)/g)].reduce((total, [, n]) => total + Number(n), 0);
  let checked = 0;
  for (let cents = 0; cents < 100; cents += 7) {
    const rows = eightMonths(m => [`2026-${m}-07,NETFLIX,-${(90 + cents / 100).toFixed(2)}`, `2026-${m}-20,LIDL,-${(25 + (cents * 3 % 100) / 100).toFixed(2)}`]);
    for (const more of [[], ['2026-09-03,LIDL,-12.34']]) {
      for (const tile of cardOf([...rows, ...more]).view.tiles) {
        const total = sum(tile.value), parts = sum(tile.parts) + sum(tile.note);
        ok(Math.abs(parts - total) <= 0.5 + 1e-9, `${tile.value} is not ${tile.note} ${tile.parts}`);
        checked++;
      }
    }
  }
  eq(checked, 15 * 7);
});

test('forecast: a ledger of a few euros a month is forecast in cents, an axis never prints a rounded tick', () => {
  const tiny = lines => lines.map(line => line.replace(/-100$/, '-0.20'));
  const [tile] = cardOf(tiny(eightMonths(() => []))).view.tiles;
  eq([tile.value, tile.band.startsWith('likely €0.'), tile.trace.note.includes('Likely between €0.')], ['€0.40', true, true]);
  const tick = amount => formatMoney(amount, 'tick', 'EUR').replace(/[^\d]/g, '');
  eq([0, 2.5, 5, 7.5, 10, 62.5, 1250].map(tick), ['0', '250', '5', '750', '10', '6250', '1250']);
});

test('recurring: how regular a charge is, is a score and never "100% sure"', () => {
  const { recurring } = cardOf(eightMonths(m => [`2026-${m}-07,NETFLIX,-10`]));
  eq([recurring[0].confidence, regularityText(recurring[0])], [1, 'regularity 100/100']);
  ok(recurringTrace(recurring[0]).note.includes('regularity 100/100 is a score, not a probability: the share of the gaps that fit "monthly", '));
});

test('months: a month of the ledger has its Gregorian name, also where the locale has another calendar', () => {
  const months = Array.from({ length: 12 }, (_, k) => `2026-${String(k + 1).padStart(2, '0')}`);
  // Esfand is the twelfth month of the Persian year and most of our March; "mars" is what is meant.
  eq([longMonth('2026-03', 'fa-IR'), shortMonth('2026-03', 'fa-IR'), monthYear('2026-03', 'fa-IR')], ['مارس', 'مارس', 'مارس 2026']);
  const thai = month => longMonth(month, 'th-TH-u-ca-islamic');
  eq(months.map(thai), months.map(month => longMonth(month, 'th-TH')));
  eq(monthYear('2026-03', 'en-GB'), 'March 2026');
});

test('kpis: without income there is no savings rate, not one of 0%', () => {
  const net = lines => kpiCards(cardOf(lines).summary, [], money)[2];
  eq([net(['2026-01-05,LIDL,-5']).value, net(['2026-01-05,LIDL,-5']).sub], ['€-5.00', 'no income to save from']);
  eq(net(['2026-01-05,LIDL,-5', '2026-01-06,PAYROLL,10']).sub, '50.0% savings rate');
});

test('notice: a newest row that is still to come is said, because "today" is that row', () => {
  const run = to => ({ ledger: { to } });
  const now = new Date(2026, 11, 31, 23, 50);
  ok(futureNotice(run('2062-03-04'), now).startsWith('The newest row is dated 2062-03-04, which is still to come.'));
  ok(futureNotice(run('2027-01-02'), now) !== '');
  eq(['2026-12-31', '2027-01-01', '1999-01-01', null].map(to => futureNotice(run(to), now)), ['', '', '', ''], 'today, tomorrow somewhere else, long ago, no rows');
});

test('charts: two months of one name are told apart by their year, others are not given one', () => {
  const label = monthLabels(['2026-01', '2026-02', '2026-03', '2027-03'], 'en');
  eq(['2026-01', '2026-03', '2027-03'].map(label), ['Jan', 'Mar ’26', 'Mar ’27']);
});

test('recurring: a charge whose next date has passed is late, not still expected on it', () => {
  const months = ['01', '02', '03', '04', '05'].map(m => `2026-${m}-07,NETFLIX,-10`);
  const next = last => { const { recurring, summary } = cardOf([...months, last]); return recurring.map(r => nextText(r, summary.to)); };
  eq([next('2026-05-20,LIDL,-3'), next('2026-06-06,LIDL,-3'), next('2026-06-12,LIDL,-3'), next('2026-07-30,LIDL,-3')],
    [['2026-06-06'], ['2026-06-06'], ['2026-06-06, late'], ['—']]);
});

test('forecast: a bill that is late and left out is named beside the figure it is missing from', () => {
  const note = (...bills) => cardOf([...eightMonths(m => bills.map((name, k) => `2026-${m}-01,${name},-${900 - k}`)), '2026-09-12,LIDL,-50']).view.tiles[0].note;
  eq(note('RENT LANDLORD'), '€50.00 spent by the 12th · without Rent Landlord, which is late');
  eq(note('RENT LANDLORD', 'NURSERY'), '€50.00 spent by the 12th · without Rent Landlord and Nursery, which are late');
  eq(note('RENT LANDLORD', 'NURSERY', 'GYM CLUB'), '€50.00 spent by the 12th · without Rent Landlord and 2 other bills, which are late');
  eq(note(), '€50.00 spent by the 12th');
});
