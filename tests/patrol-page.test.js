// Patrol of the forecast and the page: what was found wrong in the numbers and sentences the
// page prints, one test per finding. The part of it that needs a browser is in tests/browser.mjs.
import { test, eq, ok } from './harness.js';
import { parseFile } from '../src/engine/ingest.js';
import { createEngine } from '../src/engine/engine.js';
import { stripModel } from '../src/ui/strip.js';
import { merchantName, merchantTitle, insightText, insightMerchants } from '../src/ui/helpers.js';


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
