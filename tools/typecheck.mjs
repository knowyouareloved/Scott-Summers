// Type checking without a rewrite: the JSDoc types of the source, checked by the TypeScript
// compiler (tsc --noEmit --checkJs). Nothing is compiled and nothing it reads is shipped.
//
//   npm run typecheck
//
// Two passes, because one setting does not fit both halves of the code:
//   tsconfig.json       src/engine, src/vault and the worker: null and undefined are checked
//                       (strictNullChecks), like every other strict option but the two below.
//   tsconfig.page.json  everything in src/, the page included, without strictNullChecks.
// What is relaxed, and why, is written down in docs/DESIGN.md ("How correctness is checked").
//
// The first version's files (src/analyze.js, charts.js, csv.js, categorize.js, sample.js) are the
// frozen reference and are never edited, so they cannot be annotated. The engine imports them,
// so the compiler reads them and reports what it finds there; those reports are counted and
// printed as one line, and do not fail the run. Every other report does.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FROZEN = new Set(['src/analyze.js', 'src/charts.js', 'src/csv.js', 'src/categorize.js', 'src/sample.js']);
// The compiler's command, as its package.json names it (the package exports no other path).
const requireHere = createRequire(import.meta.url);
const packageFile = requireHere.resolve('typescript/package.json');
const tsc = path.resolve(path.dirname(packageFile), requireHere(packageFile).bin.tsc);

let failed = false;
for (const project of ['tsconfig.json', 'tsconfig.page.json']) {
  const run = spawnSync(process.execPath, [tsc, '-p', project, '--pretty', 'false'], { cwd: ROOT, encoding: 'utf8' });
  if (run.error) throw run.error;
  // One report starts with "path(line,column): error"; indented lines continue the one above.
  const reports = [];
  for (const line of (run.stdout + run.stderr).split('\n')) {
    if (/^\S.*\(\d+,\d+\): error TS\d+/.test(line)) reports.push(line);
    else if (line.trim() && reports.length && /^\s/.test(line)) reports[reports.length - 1] += `\n${line}`;
    else if (line.trim()) reports.push(line);
  }
  const fileOf = report => report.slice(0, report.indexOf('(')).replaceAll('\\', '/');
  const ours = reports.filter(report => !FROZEN.has(fileOf(report)));
  const frozen = reports.length - ours.length;
  for (const report of ours) console.log(report);
  console.log(`${project}: ${ours.length} ${ours.length === 1 ? 'error' : 'errors'}`
    + (frozen ? `; ${frozen} more in the frozen first version, reported and not counted` : ''));
  if (ours.length || (run.status !== 0 && !reports.length)) failed = true;
}
process.exit(failed ? 1 : 0);
