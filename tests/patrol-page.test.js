// Patrol of the forecast and the page: what was found wrong in the numbers and sentences the
// page prints, one test per finding. The part of it that needs a browser is in tests/browser.mjs.
import { test, eq, ok } from './harness.js';
import { parseFile } from '../src/engine/ingest.js';
import { createEngine } from '../src/engine/engine.js';
import { stripModel } from '../src/ui/strip.js';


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
