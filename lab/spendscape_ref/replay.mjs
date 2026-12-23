// Replays an oracle file (lab/spendscape_ref/oracle.py or fuzz.py) through the forecast of a
// Spendscape checkout and prints every case where the engine and the reference differ.
//
//   node lab/spendscape_ref/replay.mjs /path/to/spendscape /path/to/oracle.json
//
// Exit code 0 when they agree on every call, 1 otherwise.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const [root, file] = process.argv.slice(2);
if (!root || !file) { console.error('usage: node replay.mjs <spendscape checkout> <oracle.json>'); process.exit(2); }
const engine = path => import(pathToFileURL(resolve(root, 'src/engine', path)).href);
const { forecastSpend } = await engine('forecast.js');
const { civilFromDay, daysFromCivil, isoMonth } = await engine('calendar.js');
const oracle = JSON.parse(await readFile(file, 'utf8'));

function batchOf(ledger, upTo, drop) {
  const gone = new Set(drop), keep = [];
  ledger.day.forEach((d, i) => { if ((upTo === null || d <= upTo) && !gone.has(i)) keep.push(i); });
  const day = keep.map(i => ledger.day[i]);
  const months = [], starts = [];
  let nextMonthDay = -Infinity;
  day.forEach((d, i) => {
    if (d < nextMonthDay) return;
    const [year, month] = civilFromDay(d);
    months.push(isoMonth(d));
    starts.push(i);
    nextMonthDay = month === 12 ? daysFromCivil(year + 1, 1, 1) : daysFromCivil(year, month + 1, 1);
  });
  starts.push(day.length);
  return {
    n: day.length, day: Int32Array.from(day), cents: Float64Array.from(keep.map(i => ledger.cents[i])),
    merchant: Uint32Array.from(keep.map(i => ledger.merchant[i])), merchants: ledger.merchants,
    months, monthStart: Uint32Array.from(starts),
  };
}

function firstDifference(actual, expected, path = '') {
  if (actual === expected) return '';
  if (typeof actual !== 'object' || typeof expected !== 'object' || actual === null || expected === null) {
    return `${path || '(root)'}: engine ${JSON.stringify(actual)}, reference ${JSON.stringify(expected)}`;
  }
  for (const key of new Set([...Object.keys(actual), ...Object.keys(expected)])) {
    const found = firstDifference(actual[key], expected[key], Array.isArray(actual) ? `${path}[${key}]` : `${path}.${key}`);
    if (found) return found;
  }
  return '';
}

let calls = 0, differing = 0;
for (const { name, ledger, upTo, drop, calls: list } of oracle.cases) {
  const batch = batchOf(oracle.ledgers[ledger], upTo, drop);
  for (const { opts, expected } of list) {
    calls++;
    const difference = firstDifference(JSON.parse(JSON.stringify(forecastSpend(batch, opts))), expected);
    if (difference) { differing++; console.log(`${name} ${JSON.stringify(opts)}: ${difference}`); }
  }
}
console.log(`${calls} calls replayed, ${differing} differ`);
process.exit(differing ? 1 : 0);
