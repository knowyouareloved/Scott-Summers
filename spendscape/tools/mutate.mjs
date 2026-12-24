// Mutation testing on a seeded sample: how many small deliberate bugs do the unit tests notice?
//
//   npm run mutate -- [--seed=20261221] [--n=500] [--budget=60] [--out=.mutation] [--floor=0]
//                     [--fresh] [--retest] [--browser] [--report]
//
// What it does. StrykerJS's instrumenter lists its standard mutants (a flipped comparison, a
// condition forced true, an emptied string, a removed block, ...) for every file of src/engine
// and src/vault. A sample is drawn from that list, per file in proportion to the file's number
// of mutants (and at least 5 each in a sample of 500), with a seeded generator, so the same tree and seed
// always give the same sample. Each sampled mutant is written into a private copy of the repo
// as a plain source edit, and every suite of tests/suites.js runs against it in one Node
// process that stops at the first failing test. A mutant is
//   killed    when a test fails, which is what `npm test` would report;
//   timeout   when the run takes over five times the unmutated run (counted as detected);
//   survived  when every test passes, and passes again under the unmodified `node tests/run.mjs`;
//   invalid   when the edit is not valid JavaScript (not counted at all).
// The score is detected / (detected + survived), with a 95% Wilson interval: it is a
// measurement on a sample, so compare intervals, not decimals.
//
// The suites run under Node, where there is no IndexedDB: the half of src/vault/store.js that
// talks to it is reached only when the same suites run in a browser (tests/index.html, which
// tests/browser.mjs opens in CI). With --browser a mutant of that file that survives under
// Node is given that run too, in the headless Chrome tests/chrome.mjs finds, and counts as
// killed if a test fails there; the report says how many were. Without the flag, or without a
// Chrome, those mutants simply survive.
//
//   --budget=M   stop starting new mutants after M minutes. The sample is shuffled, so a run
//                cut short is still a random sample; the report says how many ran.
//   --out=DIR    results are appended to DIR/mutation-<seed>-<n>.jsonl as they arrive, and a
//                second run with the same arguments continues where the first stopped. The
//                file records a hash of the mutated sources; if they changed, the run refuses
//                to mix results (use --fresh, which starts the file again).
//   --retest     run again the mutants recorded as survived under other tests than today's
//                (after adding tests). It can be cut short and taken up again like a run.
//   --browser    also run a surviving mutant of a browser-only file in Chrome (see above).
//   --report     print the report of what DIR holds and run nothing.
//   --floor=P    exit 1 if the score is under P percent.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { arg, flag, rng, wilson, percent } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET_DIRS = ['src/engine', 'src/vault'];
// No file goes unsampled: at least this many mutants each, 5 in a full sample of 500 and 1 in
// the small sample a pull request runs.
const minPerFile = size => Math.max(1, Math.min(5, Math.round(size / 100)));
/** Files with code that no Node suite can reach. */
const BROWSER_FILES = new Set(['src/vault/store.js']);
/** Mutators whose replacement is an expression and must keep its place in the precedence. */
const WRAPPED = new Set(['ArithmeticOperator', 'LogicalOperator', 'EqualityOperator', 'BooleanLiteral',
  'UnaryOperator', 'ConditionalExpression']);

const seed = Number(arg('seed', 20261221)), size = Number(arg('n', 500));
const budgetMs = Number(arg('budget', 60)) * 60_000, floor = Number(arg('floor', 0));
const out = path.resolve(ROOT, arg('out', '.mutation'));
const logFile = path.join(out, `mutation-${seed}-${size}.jsonl`);

// ---------- every mutant of every target file ----------

const targets = TARGET_DIRS.flatMap(dir => fs.readdirSync(path.join(ROOT, dir))
  .filter(name => name.endsWith('.js')).sort().map(name => `${dir}/${name}`));
const sources = new Map(targets.map(file => [file, fs.readFileSync(path.join(ROOT, file), 'utf8')]));
const tree = createHash('sha256').update(JSON.stringify([...sources])).digest('hex').slice(0, 16);
// The tests a result was obtained under: a survivor is only as final as the tests it survived.
const testFiles = fs.readdirSync(path.join(ROOT, 'tests')).filter(name => /\.(js|mjs|html)$/.test(name)).sort();
const testsHash = createHash('sha256').update(JSON.stringify(testFiles.map(name => [name, fs.readFileSync(path.join(ROOT, 'tests', name), 'utf8')]))).digest('hex').slice(0, 16);

async function listMutants() {
  // The instrumenter is a devDependency and is loaded only here, so --report needs no install.
  const { Instrumenter } = await import('@stryker-mutator/instrumenter');
  const quiet = () => {};
  const logger = { debug: quiet, info: quiet, trace: quiet, warn: console.warn, error: console.error, isDebugEnabled: () => false };
  const options = { plugins: null, excludedMutations: [], ignorers: [], mutator: { plugins: null, excludedMutations: [] } };
  const all = new Map();
  for (const [file, content] of sources) {
    const { mutants } = await new Instrumenter(logger).instrument([{ name: file, mutate: true, content }], options);
    all.set(file, mutants.filter(m => m.status !== 'Ignored').map((m, index) => ({ ...m, file, key: `${file}#${index}` })));
  }
  return all;
}

/** Per file in proportion to its mutants, at least minPerFile(size), then shuffled. */
function drawSample(all) {
  const random = rng(seed);
  const population = [...all.values()].reduce((sum, list) => sum + list.length, 0);
  const sample = [];
  for (const list of all.values()) {
    const take = Math.min(list.length, Math.max(minPerFile(size), Math.round(size * list.length / population)));
    const pool = [...list];
    for (let i = 0; i < take; i++) {
      const j = i + Math.floor(random() * (pool.length - i));
      [pool[i], pool[j]] = [pool[j], pool[i]];
      sample.push(pool[i]);
    }
  }
  for (let i = sample.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [sample[i], sample[j]] = [sample[j], sample[i]];
  }
  return { sample, population };
}

// ---------- the results file ----------

function readLog() {
  if (!fs.existsSync(logFile)) return null;
  const [head, ...rows] = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  // A mutant run twice (--retest) keeps its latest result.
  return { head, rows: [...new Map(rows.map(row => [row.key, row])).values()] };
}

// ---------- the report ----------

function report({ head, rows }) {
  const counted = rows.filter(row => row.status !== 'invalid');
  const count = (list, status) => list.filter(row => row.status === status).length;
  const lines = ['| file | mutants in file | sampled | killed | timeout | survived | score | 95% interval |',
    '|---|---:|---:|---:|---:|---:|---:|---|'];
  let weighted = 0, weight = 0;
  const line = (label, total, list) => {
    const detected = count(list, 'killed') + count(list, 'timeout');
    const [low, high] = wilson(detected, list.length);
    lines.push(`| ${label} | ${total} | ${list.length} | ${count(list, 'killed')} | ${count(list, 'timeout')} | ${count(list, 'survived')} `
      + `| ${percent(detected / list.length)} | ${percent(low)}–${percent(high)} |`);
    return detected / list.length;
  };
  for (const [file, total] of Object.entries(head.population)) {
    const list = counted.filter(row => row.file === file);
    if (!list.length) { lines.push(`| ${file} | ${total} | 0 | | | | | |`); continue; }
    weighted += total * line(file, total, list); weight += total;
  }
  const all = Object.values(head.population).reduce((a, b) => a + b, 0);
  const score = counted.length ? line('**all**', all, counted) : 0;
  console.log(lines.join('\n'));
  const inChrome = rows.filter(row => row.status === 'killed' && row.by.startsWith('in Chrome only')).length;
  console.log(`\nseed ${head.seed}, sources ${head.tree}: ${counted.length} of ${head.sampled} sampled mutants run`
    + (inChrome ? `, ${inChrome} of the killed only by the suites run inside Chrome` : '')
    + `, ${rows.length - counted.length} invalid and not counted`
    + `, weighted by file ${weight ? percent(weighted / weight) : 'n/a'}`
    + `, machine time ${(rows.reduce((sum, row) => sum + row.ms, 0) / 60_000).toFixed(1)} min`);
  const survivors = rows.filter(row => row.status === 'survived')
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || a.col - b.col));
  if (survivors.length) console.log('\nSurvivors:');
  for (const row of survivors) {
    console.log(`\n${row.file}:${row.line}:${row.col} ${row.mutator}\n  line: ${row.source}`
      + `\n  - ${row.original.replace(/\s+/g, ' ')}\n  + ${row.replacement.replace(/\s+/g, ' ')}`);
  }
  return { score, ran: counted.length };
}

// ---------- running ----------

/** The unit suites in one process that stops at the first failure. Suites named like the
 *  mutated file run first, then the rest from quickest to slowest. */
const FAST_RUN = `
import { suite, runTests } from './tests/harness.js';
import { SUITES } from './tests/suites.js';
const [first, timesJson] = process.argv.slice(2);
const times = JSON.parse(timesJson || '{}');
const rank = file => (first && file.startsWith(first) ? -1 : times[file] ?? 0);
for (const file of [...SUITES].sort((a, b) => rank(a) - rank(b))) {
  suite(file);
  await import('./tests/' + file);
}
const spent = {};
let last = performance.now();
const { failed, total } = await runTests(line => {
  if (line.startsWith('\\u2717')) { console.log(line.slice(0, 400)); process.exit(1); }
  const name = line.slice(2).split(' \\u203a ')[0], now = performance.now();
  if (line.startsWith('\\u2713')) { spent[name] = (spent[name] ?? 0) + now - last; last = now; }
});
if (!timesJson) console.log('TIMES ' + JSON.stringify(spent));
process.exit(failed || !total ? 1 : 0);
`;

function run(work, args, timeout) {
  const began = Date.now();
  const child = spawnSync(process.execPath, ['--max-old-space-size=2000', ...args],
    { cwd: work, encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 1 << 28 });
  const status = child.error?.code === 'ETIMEDOUT' ? 'timeout' : child.status === 0 ? 'survived' : 'killed';
  const by = (child.stdout ?? '').split('\n').find(line => line.startsWith('\u2717'))
    ?? (child.stderr ?? '').split('\n').find(line => /Error/.test(line)) ?? '';
  return { status, ms: Date.now() - began, by: by.slice(0, 200), stdout: child.stdout ?? '' };
}

/** The unit suites inside a headless Chrome, served from the work copy: exit 0 if all pass. */
const BROWSER_RUN = `
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PREFIX, startServer, findChrome, launch, connect, openPage } from './tests/chrome.mjs';
const bin = await findChrome();
if (!bin) { console.log('NO BROWSER'); process.exit(3); }
const server = await startServer();
const origin = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(path.join(tmpdir(), 'spendscape-mutate-chrome-'));
let code = 1, chrome;
try {
  const launched = await launch(bin, profile);
  chrome = launched.chrome;
  const cdp = await connect(launched.wsUrl);
  const page = await openPage(cdp, origin + PREFIX + 'tests/index.html', origin);
  const title = await page.waitFor('/^[\\u2713\\u2717]/.test(document.title) && document.title', 'the tests in the browser', 120000);
  const report = await page.evaluate("document.getElementById('out').textContent");
  const failed = report.split('\\n').find(line => line.startsWith('\\u2717'));
  if (failed) console.log(failed.slice(0, 300));
  code = title.startsWith('\\u2713') ? 0 : 1;
  cdp.close();
} catch (error) {
  console.log('\\u2717 ' + error.message.split('\\n')[0]);
} finally {
  chrome?.kill();
  server.close();
  server.closeAllConnections?.();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
}
process.exit(code);
`;

/** The suite most likely to notice a change to this file: its namesake. */
const namesake = file => (file.startsWith('src/vault/') ? 'vault' : path.basename(file, '.js'));

function runMutants(todo, head) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'spendscape-mutate-'));
  try {
    fs.cpSync(ROOT, work, { recursive: true, filter: from => !/(^|[\\/])(\.git|node_modules|\.mutation|\.fuzz)$/.test(from) });
    fs.writeFileSync(path.join(work, 'fast-run.mjs'), FAST_RUN);
    fs.writeFileSync(path.join(work, 'browser-run.mjs'), BROWSER_RUN);
    let chromeWorks = flag('browser');
    if (chromeWorks) {
      // the unmutated copy must pass there too, or nothing a browser says can be believed
      const clean = run(work, ['browser-run.mjs'], 300_000);
      if (clean.status !== 'survived') { console.log(`--browser: not used (${clean.stdout.trim().split('\n').at(-1) || 'the unmutated copy fails in Chrome'})`); chromeWorks = false; }
    }
    const clean = run(work, ['fast-run.mjs'], 300_000);
    if (clean.status !== 'survived') throw new Error(`the unmutated copy fails its tests: ${clean.by}`);
    const times = clean.stdout.split('\n').find(line => line.startsWith('TIMES '))?.slice(6) ?? '{}';
    const limit = Math.max(30_000, clean.ms * 5);
    console.log(`unmutated run ${clean.ms} ms, time limit per mutant ${limit} ms, ${todo.length} mutants to run`);

    const began = Date.now();
    let ran = 0;
    for (const mutant of todo) {
      if (Date.now() - began > budgetMs) { console.log(`time budget reached after ${ran} mutants`); break; }
      const source = sources.get(mutant.file), lines = source.split('\n');
      const offsets = [0];
      for (const text of lines) offsets.push(offsets.at(-1) + text.length + 1);
      const { start, end } = mutant.location;
      const from = offsets[start.line] + start.column, to = offsets[end.line] + end.column;
      const blockLike = mutant.replacement === '' || /^\s*[;{}]/.test(mutant.replacement);
      const replacement = WRAPPED.has(mutant.mutatorName) && !blockLike ? `(${mutant.replacement})` : mutant.replacement;
      const file = path.join(work, mutant.file);
      fs.writeFileSync(file, source.slice(0, from) + replacement + source.slice(to));
      let result;
      const syntax = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
      if (syntax.status !== 0) {
        result = { status: 'invalid', ms: 0, by: syntax.stderr.split('\n').find(line => /Error/.test(line)) ?? '' };
      } else {
        result = run(work, ['fast-run.mjs', namesake(mutant.file), times], limit);
        if (result.status === 'survived') {
          const official = run(work, ['tests/run.mjs'], limit);
          result = official.status === 'survived'
            ? { ...result, ms: result.ms + official.ms }
            : { ...official, by: `official order only: ${official.by}` };
        }
        if (result.status === 'survived' && chromeWorks && BROWSER_FILES.has(mutant.file)) {
          const inChrome = run(work, ['browser-run.mjs'], 300_000);
          if (inChrome.status !== 'survived') result = { status: 'killed', ms: result.ms + inChrome.ms, by: `in Chrome only: ${inChrome.by}` };
          else result.ms += inChrome.ms;
        }
      }
      fs.writeFileSync(file, source);
      fs.appendFileSync(logFile, JSON.stringify({
        key: mutant.key, file: mutant.file, line: start.line + 1, col: start.column, mutator: mutant.mutatorName,
        original: source.slice(from, to).slice(0, 300), replacement: mutant.replacement.slice(0, 300),
        source: lines[start.line].trim().slice(0, 200), status: result.status, ms: result.ms, by: result.by, tests: testsHash,
      }) + '\n');
      ran++;
      if (ran % 25 === 0) console.log(`  ${ran}/${todo.length} after ${((Date.now() - began) / 60_000).toFixed(1)} min`);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return head;
}

// ---------- main ----------

if (flag('report')) {
  const log = readLog();
  if (!log) { console.error(`nothing at ${logFile}`); process.exit(2); }
  report(log);
  process.exit(0);
}

fs.mkdirSync(out, { recursive: true });
if (flag('fresh')) fs.rmSync(logFile, { force: true });
const all = await listMutants();
const { sample, population } = drawSample(all);
let log = readLog();
if (log && log.head.tree !== tree) {
  console.error(`${logFile} holds results for other sources (${log.head.tree}, now ${tree}).\n`
    + 'Give another --out, or --fresh to start this one again.');
  process.exit(2);
}
if (!log) {
  const head = { seed, n: size, tree, sampled: sample.length, total: population,
    population: Object.fromEntries([...all].map(([file, list]) => [file, list.length])) };
  fs.writeFileSync(logFile, JSON.stringify(head) + '\n');
  log = { head, rows: [] };
}
console.log(`${population} mutants in ${all.size} files, ${sample.length} sampled with seed ${seed}`);
const status = new Map(log.rows.map(row => [row.key, row.status]));
const under = new Map(log.rows.map(row => [row.key, row.tests]));
const todo = flag('retest')
  ? sample.filter(mutant => status.get(mutant.key) === 'survived' && under.get(mutant.key) !== testsHash)
  : sample.filter(mutant => !status.has(mutant.key));
if (todo.length) runMutants(todo, log.head);
console.log('');
const { score, ran } = report(readLog());
if (floor && score * 100 < floor) {
  console.error(`\nmutation score ${percent(score)} of ${ran} mutants is under the floor of ${floor}%`);
  process.exit(1);
}
