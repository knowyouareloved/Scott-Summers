// Runs cases from..to of one seed and reports each to the parent (tools/fuzz.mjs), which
// kills this process when a case passes its time limit: a hang cannot be caught from inside.
import { caseOf } from './gen.mjs';
import { check } from './checks.mjs';
import { generateDemoFiles } from '../../src/demo.js';
import { generateSampleCSV } from '../../src/sample.js';

const [seed, from, to, long] = process.argv.slice(2).map(Number);
const env = { demos: generateDemoFiles(), statement: generateSampleCSV, long: Boolean(long) };
const size = input => input.files.reduce((sum, file) => sum + (file.bytes ?? file.text).length, 0);

process.on('message', () => {});
let i = from;
async function next() {
  if (i >= to) { process.send({ end: true }); process.disconnect(); return; }
  await new Promise(sent => process.send({ start: i }, sent));
  const began = performance.now();
  let result, input;
  try {
    input = caseOf(seed, i, env);
    result = await check(input);
  } catch (error) {
    result = { bad: [{ rule: 'the fuzzer itself failed', detail: String(error?.stack ?? error) }] };
  }
  const report = { done: i, ms: performance.now() - began, kind: input?.kind ?? '?', made: input?.files?.[0]?.kind ?? '', size: input ? size(input) : 0, ...result };
  await new Promise(sent => process.send(report, sent));
  i++;
  setImmediate(next);
}
next();
