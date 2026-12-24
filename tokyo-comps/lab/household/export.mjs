// Writes the simulated households of Spendscape's own forecast study as plain columns, so the
// lab (Python) can study exactly the ledgers `npm run bench:forecast` scores.
//
//   node lab/household/export.mjs <spendscape checkout> <seed> <households> <out.jsonl> --households=1
//
// (The trailing --households=1 is read by bench/forecast.mjs, which runs its own study when it
// is imported; with one household that costs nothing.) Nothing here is new method: household()
// and the rule for where a ledger is cut are Spendscape's (bench/forecast.mjs, studyCases), the
// rows go through its buildBatch, so merchants and categories are the ones the page would show.
//
// One line per household: { k, shape, cut (day number of the ledger's last day as the
// forecast sees it), categories: [name], merchants: [name], day: [], cents: [], merchant: [],
// category: [] } with EVERY row, also those after the cut: the lab needs them as the truth.
import { createWriteStream } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const [root, seedText, countText, out] = process.argv.slice(2);
const seed = +seedText, count = +countText;
const from = path => import(pathToFileURL(resolve(root, path)).href);
const { household, SHAPES } = await from('bench/forecast.mjs');
const { mulberry32 } = await from('bench/gen.mjs');
const { buildBatch } = await from('src/engine/batch.js');
const { ledgerFromRows } = await from('tests/fixtures.js');
const { CATEGORY_NAMES } = await from('src/categorize.js');
const { daysFromCivil } = await from('src/engine/calendar.js');

const daysIn = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();   // month 0-11
const stream = createWriteStream(out);
for (let k = 0; k < count; k++) {
  // The same draws, in the same order, as studyCases(count, seed).
  const rand = mulberry32(seed * 7919 + k);
  const shape = SHAPES[k % SHAPES.length];
  const before = 4 + Math.floor(rand() * 37);
  const rows = household(seed * 100_003 + k, { months: before + 5, shape });
  const start = +rows[0].date.slice(0, 4) * 12 + +rows[0].date.slice(5, 7) - 1;
  const cutMonth = start + before, year = Math.floor(cutMonth / 12), month = cutMonth % 12;
  const length = daysIn(year, month);
  const day = rand() < 0.2 ? length : 1 + Math.floor(rand() * length);
  const batch = buildBatch(ledgerFromRows(rows));
  stream.write(`${JSON.stringify({
    k, shape, cut: daysFromCivil(year, month + 1, day), categories: CATEGORY_NAMES, merchants: batch.merchants,
    day: Array.from(batch.day), cents: Array.from(batch.cents), merchant: Array.from(batch.merchant), category: Array.from(batch.cat),
  })}\n`);
}
await new Promise(done => stream.end(done));
console.error(`${count} households (seed ${seed}) written to ${out}`);
