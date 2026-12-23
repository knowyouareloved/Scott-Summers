// Fuzzing: generated files against the things that must hold for any file.
//
//   npm run fuzz                      2,000 cases, under a minute: what a pull request runs
//   npm run fuzz -- --long            20,000 cases, with the huge inputs at full size
//   npm run fuzz -- --seed=7 --n=3000
//   npm run fuzz -- --only=1234       one case again, with what it was given
//   npm run fuzz -- --repro=FILE      a saved case again (.fuzz/repros/.../case.json)
//
// Case i of a seed is always the same input (tools/fuzz/gen.mjs). Of every ten cases:
//   4  one or two text files: generated statements in 15 layouts, damaged demo files, noise,
//      huge cells and lines. One file must balance (read = loaded + duplicates + quarantined),
//      load nothing the second time and change nothing, and read a clean row added at its end
//      whatever stands before it; two files must give one ledger in both orders, in one call
//      or two.
//   1  a statement and the same statement with white space round every cell (no-break and
//      ideographic spaces included): one ledger.
//   1  three files of one ledger, lending each other their date order and decimal mark, in all
//      six orders, each in one call and in three: one checksum, one dashboard, one quarantine.
//   2  files as bytes: UTF-8 with and without a mark, UTF-16 both ways, Windows-1252, mixed
//      line ends, then invalid sequences, NULs and cuts. Decoding never throws; what was
//      encoded cleanly is read back as written; the result imports like any text.
//   1  the vault: one to four fuzzed files are sealed, written as a snapshot, opened and
//      replayed. Every file comes back byte for byte and the replay is the saved ledger; one
//      flipped bit anywhere is refused as a VaultError.
//   1  a ledger with months of history, then corrections, the learning switch, the currency
//      and the same file again in a random order. Nothing throws, every forecast is well
//      formed (0 ≤ lo ≤ point ≤ hi, no NaN), and the engine ends equal to a new engine that
//      was given everything from the start.
// What each rule is, exactly, is in tools/fuzz/checks.mjs.
//
// The cases run in a child process. A case that takes longer than --limit-ms (10 s) is a
// hang: the child is killed, the case is recorded and the run goes on with the next one.
//
// A failure is cut down to the smallest input that still breaks the same rule (lines, then
// characters or bytes) and written to .fuzz/repros/seed-S-case-I/: case.json holds the exact
// input (JSON keeps a lone surrogate that a .csv file cannot), the files are there to open,
// and README.txt says which rule broke and how to run it again. The exit code is 1.
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { arg, flag } from './lib.mjs';
import { caseOf } from './fuzz/gen.mjs';
import { check } from './fuzz/checks.mjs';
import { generateDemoFiles } from '../src/demo.js';
import { generateSampleCSV } from '../src/sample.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const long = flag('long');
const seed = Number(arg('seed', 20261221)), n = Number(arg('n', long ? 20000 : 2000));
const limitMs = Number(arg('limit-ms', 10000));
const out = path.resolve(ROOT, arg('out', '.fuzz'));
const env = { demos: generateDemoFiles(), statement: generateSampleCSV, long };
const SHRINK_MS = 30_000, REPROS_PER_RULE = 2;

// ---------- a case to and from a file ----------

const toJson = input => JSON.stringify({ ...input, files: input.files.map(file => (file.bytes ? { ...file, bytes: Buffer.from(file.bytes).toString('base64') } : file)) }, null, 1);
const fromJson = text => {
  const input = JSON.parse(text);
  return { ...input, files: input.files.map(file => (typeof file.bytes === 'string' ? { ...file, bytes: new Uint8Array(Buffer.from(file.bytes, 'base64')) } : file)) };
};
const describe = result => result.bad.map(broken => `  ✗ ${broken.rule}${broken.detail ? `\n      ${String(broken.detail).slice(0, 600)}` : ''}`).join('\n');

// ---------- --only and --repro: one case, in this process ----------

if (arg('only') !== undefined || arg('repro')) {
  const input = arg('repro') ? fromJson(fs.readFileSync(path.resolve(arg('repro')), 'utf8')) : caseOf(seed, Number(arg('only')), env);
  console.log(`${input.kind}: ${input.files.map(file => `${file.name} (${file.kind}, ${(file.bytes ?? file.text).length} ${file.bytes ? 'bytes' : 'characters'})`).join(', ')}`);
  for (const file of input.files) console.log(`--- ${file.name}\n${file.bytes ? Buffer.from(file.bytes).toString('latin1').slice(0, 1500) : file.text.slice(0, 1500)}`);
  if (input.steps) console.log(`--- steps\n${JSON.stringify(input.steps)}`);
  const result = await check(input);
  console.log(result.bad.length ? describe(result) : 'every rule holds');
  process.exit(result.bad.length ? 1 : 0);
}

// ---------- the run ----------

const stats = { seed, n, long, limitMs, ran: 0, kinds: {}, made: {}, refused: 0, rowsRead: 0, rowsLoaded: 0, reasons: {}, slowest: [], violations: [] };
const child = fileURLToPath(new URL('./fuzz/child.mjs', import.meta.url));
const began = Date.now();
await new Promise(resolve => {
  const launch = from => {
    const worker = fork(child, [seed, from, n, long ? 1 : 0].map(String), { stdio: 'inherit' });
    let at = from, timer, over = false;
    const skip = (rule, detail) => {
      stats.ran++;
      stats.violations.push({ i: at, kind: '?', bad: [{ rule, detail }] });
      if (at + 1 < n) launch(at + 1); else resolve();
    };
    worker.on('message', message => {
      clearTimeout(timer);
      if (message.start !== undefined) {
        at = message.start;
        timer = setTimeout(() => { over = true; worker.kill('SIGKILL'); skip('a case finishes within the time limit', `still running after ${limitMs} ms`); }, limitMs);
        return;
      }
      if (message.end) { over = true; resolve(); return; }
      stats.ran++;
      stats.kinds[message.kind] = (stats.kinds[message.kind] ?? 0) + 1;
      stats.made[message.made] = (stats.made[message.made] ?? 0) + 1;
      if (message.refused) stats.refused++;
      stats.rowsRead += message.rows ?? 0; stats.rowsLoaded += message.loaded ?? 0;
      for (const [reason, count] of Object.entries(message.reasons ?? {})) stats.reasons[reason] = (stats.reasons[reason] ?? 0) + count;
      stats.slowest.push({ i: message.done, ms: Math.round(message.ms), kind: message.kind, made: message.made, size: message.size });
      stats.slowest = stats.slowest.sort((a, b) => b.ms - a.ms).slice(0, 5);
      if (message.bad.length) stats.violations.push({ i: message.done, kind: message.kind, bad: message.bad });
    });
    worker.on('exit', code => { clearTimeout(timer); if (!over) skip('the process survives the case', `it exited with code ${code}`); });
  };
  launch(0);
});
stats.seconds = Math.round((Date.now() - began) / 1000);

// ---------- failures: the smallest input per broken rule ----------

/** Drop pieces of `parts` while the result still fails: halves first, then smaller runs. */
async function shrinkParts(parts, join, fails) {
  for (let size = parts.length >> 1; size >= 1; size >>= 1) {
    for (let k = 0; k < parts.length;) {
      const less = [...parts.slice(0, k), ...parts.slice(k + size)];
      if (await fails(join(less))) parts = less; else k += size;
    }
  }
  return join(parts);
}
const linesOfText = text => text.split(/(?<=\n|\r(?!\n))/);
function linesOfBytes(bytes) {
  const lines = [];
  let from = 0;
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0x0a) { lines.push(bytes.subarray(from, i + 1)); from = i + 1; }
  if (from < bytes.length) lines.push(bytes.subarray(from));
  return lines;
}
const joinBytes = parts => { const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0)); let at = 0; for (const part of parts) { all.set(part, at); at += part.length; } return all; };

/** The smallest version of `input` that still breaks `rule`, within SHRINK_MS. */
async function shrink(input, rule) {
  const until = Date.now() + SHRINK_MS;
  const breaks = async candidate => Date.now() < until && (await check(candidate)).bad.some(broken => broken.rule === rule);
  let best = input;
  const withFile = (k, content) => ({ ...best, files: best.files.map((file, j) => (j !== k ? file : file.bytes ? { ...file, bytes: content, text: null } : { ...file, text: content })) });
  // whole files and steps first
  for (let k = best.files.length - 1; k >= 0 && best.files.length > 1; k--) {
    const fewer = { ...best, files: best.files.filter((_, j) => j !== k) };
    if (await breaks(fewer)) best = fewer;
  }
  if (best.steps) best = { ...best, steps: await shrinkParts(best.steps, steps => steps, steps => breaks({ ...best, steps })) };
  for (let k = 0; k < best.files.length; k++) {
    const file = best.files[k];
    if (file.bytes) {
      let bytes = await shrinkParts(linesOfBytes(file.bytes), joinBytes, content => breaks(withFile(k, content)));
      bytes = await shrinkParts(Array.from(bytes, byte => Uint8Array.of(byte)), joinBytes, content => breaks(withFile(k, content)));
      best = withFile(k, bytes);
    } else {
      let text = await shrinkParts(linesOfText(file.text), parts => parts.join(''), content => breaks(withFile(k, content)));
      text = await shrinkParts([...text], parts => parts.join(''), content => breaks(withFile(k, content)));
      best = withFile(k, text);
    }
  }
  return best;
}

const byRule = new Map();
for (const violation of stats.violations) for (const broken of violation.bad) byRule.set(broken.rule, [...(byRule.get(broken.rule) ?? []), violation.i]);
stats.byRule = Object.fromEntries([...byRule].map(([rule, cases]) => [rule, { cases: cases.length, first: cases.slice(0, 10) }]));

for (const [rule, cases] of byRule) {
  for (const i of cases.slice(0, REPROS_PER_RULE)) {
    const input = caseOf(seed, i, env);
    // A hang or a crash cannot be judged in this process: the input is written as it was made.
    const judged = !/time limit|process survives|fuzzer itself/.test(rule);
    const small = judged ? await shrink(input, rule) : input;
    const dir = path.join(out, 'repros', `seed-${seed}-case-${i}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'case.json'), toJson(small));
    for (const file of small.files) fs.writeFileSync(path.join(dir, path.basename(file.name)), file.bytes ?? file.text);
    const again = judged ? await check(small) : { bad: [{ rule, detail: '' }] };
    const relative = path.relative(ROOT, path.join(dir, 'case.json'));
    fs.writeFileSync(path.join(dir, 'README.txt'), `Seed ${seed}, case ${i} (${small.kind}), cut down to the smallest input that still breaks:\n\n${describe(again)}\n\n`
      + `Again:      npm run fuzz -- --repro=${relative}\nAs made:    npm run fuzz -- --seed=${seed} --only=${i}${long ? ' --long' : ''}\n`);
    console.log(`\ncase ${i} (${small.kind}) → ${path.relative(ROOT, dir)}\n${describe(again)}`);
    for (const file of small.files) console.log(`    ${file.name}: ${JSON.stringify(file.bytes ? Buffer.from(file.bytes).toString('latin1').slice(0, 300) : file.text.slice(0, 300))}`);
  }
}

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, `fuzz-${seed}-${n}.json`), JSON.stringify(stats, null, 1));
const count = value => value.toLocaleString('en-US');
console.log(`\nfuzz: seed ${seed}, ${count(stats.ran)} cases in ${stats.seconds} s`
  + ` (${Object.entries(stats.kinds).map(([kind, cases]) => `${cases} ${kind}`).join(', ')})`);
console.log(`      ${count(stats.rowsRead)} rows read, ${count(stats.rowsLoaded)} loaded, ${stats.refused} files refused by their header;`
  + ` quarantine reasons seen: ${Object.keys(stats.reasons).length} of 9`);
console.log(`      slowest case ${stats.slowest[0]?.ms ?? 0} ms (case ${stats.slowest[0]?.i}, ${stats.slowest[0]?.made})`);
console.log(stats.violations.length
  ? `      ${stats.violations.length} cases broke a rule: ${[...byRule].map(([rule, cases]) => `"${rule}" ×${cases.length}`).join('; ')}`
  : '      0 rules broken, 0 hangs');
process.exit(stats.violations.length ? 1 : 0);
