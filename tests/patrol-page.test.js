// Patrol of the forecast and the page: what was found wrong in the numbers and sentences the
// page prints, one test per finding. The part of it that needs a browser is in tests/browser.mjs.
import { test, eq, ok } from './harness.js';
import { parseFile } from '../src/engine/ingest.js';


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
