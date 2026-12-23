// The company figures come from Tokyo Comps as one file, copied at development time: the page
// itself never asks another site for anything.
//
//   npm run sync:companies -- --from=../tokyo-comps   check the file there, then copy it here
//   npm run check:companies                           check the committed copy (CI)
//
// Writes data/companies.json byte for byte and data/companies.lock.json with its checksum, so a
// copy edited by hand is noticed. Refuses anything tools/snapshot-rules.mjs objects to, and a
// file older than the one it would replace.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { arg, flag } from './lib.mjs';
import { problems } from './snapshot-rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** The committed copy, or null; throws with every reason if it is not what the lock file says. */
export function check(root = ROOT, options = {}) {
  const file = path.join(root, 'data/companies.json'), lockFile = path.join(root, 'data/companies.lock.json');
  if (!existsSync(file) && !existsSync(lockFile)) return null;
  if (!existsSync(file) || !existsSync(lockFile)) throw new Error('data/companies.json and data/companies.lock.json belong together, and one is missing');
  const bytes = readFileSync(file), lock = JSON.parse(readFileSync(lockFile, 'utf8'));
  const found = problems(bytes.toString('utf8'), options);
  if (sha256(bytes) !== lock.sha256) found.unshift('checksum: the file was changed after it was copied');
  if (found.length) throw new Error(found.join('\n'));
  return JSON.parse(bytes.toString('utf8'));
}

/** Copies the snapshot of the Tokyo Comps checkout `from`; returns a line that says what changed. */
export function sync(from, root = ROOT, options = {}) {
  const source = path.join(from, 'data/snapshot/companies.json');
  if (!existsSync(source)) throw new Error(`${source} does not exist. In Tokyo Comps, run: python -m tools.snapshot`);
  const bytes = readFileSync(source);
  const found = problems(bytes.toString('utf8'), options);
  if (found.length) throw new Error(found.join('\n'));
  const next = JSON.parse(bytes.toString('utf8'));
  const target = path.join(root, 'data/companies.json');
  let before = null;
  if (existsSync(target)) {
    before = JSON.parse(readFileSync(target, 'utf8'));
    if (next.as_of < before.as_of) throw new Error(`the file there is from ${next.as_of}, the one here is newer (${before.as_of})`);
  }
  mkdirSync(path.join(root, 'data'), { recursive: true });
  const put = (name, content) => {
    const to = path.join(root, 'data', name);
    writeFileSync(`${to}.new`, content);
    renameSync(`${to}.new`, to);
  };
  put('companies.json', bytes);
  put('companies.lock.json', `${JSON.stringify({ schema: next.schema, as_of: next.as_of, sha256: sha256(bytes), bytes: bytes.length, from: 'github.com/knowyouareloved/tokyo-comps data/snapshot/companies.json' }, null, 2)}\n`);
  const codes = s => new Set((s?.companies ?? []).map(c => c.code));
  const old = codes(before), now = codes(next);
  const refiled = next.companies.filter(c => before?.companies.some(b => b.code === c.code && b.doc_id !== c.doc_id)).length;
  return `${now.size} companies as of ${next.as_of}, ${bytes.length} bytes: `
    + `${[...now].filter(c => !old.has(c)).length} new, ${[...old].filter(c => !now.has(c)).length} gone, ${refiled} with a newer report`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (flag('check')) {
      const s = check();
      console.log(s ? `data/companies.json is valid: ${s.companies.length} companies as of ${s.as_of}` : 'no company snapshot in data/ yet');
    } else {
      console.log(sync(path.resolve(arg('from', path.join(ROOT, '..', 'tokyo-comps')))));
    }
  } catch (error) {
    console.error(`refused:\n${error.message}`);
    process.exit(1);
  }
}
