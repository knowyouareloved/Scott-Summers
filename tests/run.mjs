// Node runner: `node tests/run.mjs` runs every suite; `node tests/run.mjs ingest ledger` runs
// only the suites whose file name contains one of the words.
import { suite, runTests } from './harness.js';
import { SUITES } from './suites.js';

const only = process.argv.slice(2);
for (const file of SUITES) {
  if (only.length && !only.some(word => file.includes(word))) continue;
  suite(file.replace(/(\.test)?\.js$/, ''));
  await import(`./${file}`);
}
const { failed, total } = await runTests();
if (failed || !total) process.exit(1);
