// What the vault costs: `npm run bench:vault` (add `-- --full` for the 1,000,000-row file).
//
// It seals a generated statement into the container (read, hash and encrypt every chunk, write
// the manifest) and opens it again (derive the key, decrypt every chunk), in memory, and
// prints medians. The engine's own time for the same file is printed beside it, because an
// unlock on the page is "open" plus one replay through the engine. Numbers from a browser,
// with IndexedDB and the page around it, are in docs/DESIGN.md (section 9).
import { generate } from './gen.mjs';
import { createEngine } from '../src/engine/engine.js';
import { memoryStore } from '../src/vault/store.js';
import { createVault, ledgerFacts, compareLedger, CHUNK_BYTES } from '../src/vault/vault.js';
import { createHeader, ITERATIONS } from '../src/vault/container.js';

const full = process.argv.includes('--full');
const median = xs => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ms = x => `${Math.round(x).toLocaleString('en-US')} ms`;
const timed = async fn => { const start = performance.now(); const value = await fn(); return [value, performance.now() - start]; };

const derive = [];
for (let i = 0; i < 5; i++) derive.push((await timed(() => createHeader('correct horse battery staple')))[1]);
console.log(`PBKDF2-HMAC-SHA-256, ${ITERATIONS.toLocaleString('en-US')} rounds: ${ms(median(derive))} (median of 5); chunks of ${CHUNK_BYTES / 2 ** 20} MiB\n`);
console.log('| rows | file | records | seal | open | engine replay | restored = saved |');
console.log('|---:|---:|---:|---:|---:|---:|:---|');

for (const rows of full ? [100_000, 1_000_000] : [100_000]) {
  const text = generate({ rows });
  const [{ run }, engineMs] = await timed(async () => createEngine().ingest([{ name: 'statement.csv', text }]));
  const state = { ledger: ledgerFacts(run), settings: { currency: 'EUR', overrides: {} }, imports: [{ name: 'statement.csv', blob: new Blob([text]) }] };
  const reps = rows > 100_000 ? 3 : 5, seal = [], open = [];
  let records = 0, matches = true;
  for (let i = 0; i < reps; i++) {
    const store = memoryStore();
    seal.push((await timed(() => createVault(store).create('correct horse battery staple', state)))[1]);
    const [file, openMs] = await timed(async () => (await createVault(store).unlock('correct horse battery staple')).imports[0].file());
    open.push(openMs);
    records = (await store.ids()).length;
    if (i === 0) matches = compareLedger(state.ledger, createEngine().ingest([{ name: file.name, text: await file.text() }]).run).matches;
  }
  const size = `${(new Blob([text]).size / 1e6).toFixed(1)} MB`;
  console.log(`| ${rows.toLocaleString('en-US')} | ${size} | ${records} | ${ms(median(seal))} | ${ms(median(open))} | ${ms(engineMs)} | ${matches ? 'yes' : 'NO'} |`);
  if (!matches) process.exitCode = 1;
}
console.log('\nseal and open each include one key derivation.');
