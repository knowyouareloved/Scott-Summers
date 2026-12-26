// The vault and the snapshot file: src/vault/container.js (format and cryptography),
// src/vault/store.js (where the bytes are kept) and src/vault/vault.js (what is saved, and the
// replay-and-compare that proves a restore). Everything runs against the in-memory store, so
// the same tests pass under Node and in a browser; where the browser has IndexedDB the store
// contract is run against the real thing too.
//
// Passphrase keys are derived with 1,000 rounds here to keep the suite fast. One test uses
// the shipped count and pins it.
import { test, eq, ok } from './harness.js';
import { createEngine } from '../src/engine/engine.js';
import { generateDemoFiles, DEMO_EXPECTED } from '../src/demo.js';
import {
  VaultError, FORMAT_VERSION, ITERATIONS, MAX_ITERATIONS, HEADER_BYTES, HEADER_LAYOUT, MANIFEST_ID, NONCE_BYTES, TAG_BYTES,
  SNAPSHOT_INDEX_OFFSET, INDEX_ENTRY_BYTES,
  createHeader, readHeader, openHeader, rewrapHeader, sealRecord, openRecord, newRecordId, snapshotParts, readSnapshot,
} from '../src/vault/container.js';
import { memoryStore, idbStore, snapshotStore } from '../src/vault/store.js';
import { createVault, writeSnapshot, openSnapshot, compareLedger, ledgerFacts, CHUNK_BYTES } from '../src/vault/vault.js';
import { explain, restoredNotice, byteSize, passphraseProblem } from '../src/vault/words.js';

const FAST = { iterations: 1000 };
const PASS = 'correct horse battery staple';
const utf8 = text => new TextEncoder().encode(text);
const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());

/** The code of the VaultError a promise rejects with; 'resolved' or the foreign error's name otherwise. */
async function codeOf(promise) {
  try { await promise; return 'resolved'; } catch (error) { return error instanceof VaultError ? error.code : `${error?.name}: ${error?.message}`; }
}

/** What the page would ask a vault to save after importing `files` ({ name, text }). */
function stateOf(files, settings = { currency: 'EUR', overrides: {} }) {
  const engine = createEngine();
  const { run } = engine.ingest(files);
  return {
    ledger: ledgerFacts(run), settings,
    imports: files.map(file => ({ name: file.name, blob: new Blob([file.text]) })),
  };
}

/** Replay what a vault handed back through a new engine, as the page does. */
async function replay(saved) {
  const files = [];
  for (const import_ of saved.imports) {
    const file = await import_.file();
    files.push({ name: file.name, text: await file.text() });
  }
  return createEngine().ingest(files).run;
}

/** Every byte a store holds, in one array: what someone reading the disk would have. */
async function everythingIn(store) {
  const meta = await store.meta();
  const parts = [meta.header, utf8(String(meta.tag))];
  for (const id of await store.ids()) parts.push(utf8(String(id)), await store.get(id));
  return bytesOf(new Blob(parts));
}

/** Is `text` readable in `bytes`, as UTF-8 or as UTF-16? */
function readable(bytes, text) {
  const wide = new Uint8Array(new Uint16Array(Array.from(text, c => c.charCodeAt(0))).buffer);
  const latin = Array.from(bytes, b => String.fromCharCode(b)).join('');
  const has = needle => latin.includes(Array.from(needle, b => String.fromCharCode(b)).join(''));
  return has(utf8(text)) || has(wide);
}

/** Open a snapshot and decrypt every file in it, as a restore does. */
async function openAll(blob, passphrase) {
  const saved = await openSnapshot(blob, passphrase);
  for (const import_ of saved.imports) await import_.file();
  return saved;
}

const SMALL = [{ name: 'march.csv', text: 'Date,Description,Amount\n2026-03-01,CAFE NERO,-4.50\n2026-03-02,SALARY ACME,2650.00\n' }];

// ---------- container: header ----------

test('header: 124 bytes laid out as documented, with the shipped iteration count', async () => {
  const { header } = await createHeader(PASS);
  eq(header.length, HEADER_BYTES);
  eq(HEADER_BYTES, 124);
  eq(Array.from(header.subarray(0, 8)), [0x89, 0x53, 0x50, 0x4e, 0x44, 0x0d, 0x0a, 0x1a], 'magic');
  const view = new DataView(header.buffer);
  eq([view.getUint16(8), view.getUint8(10), view.getUint8(11), view.getUint32(12)], [1, 1, 1, 600_000], 'version, kdf, cipher, iterations');
  eq(ITERATIONS, 600_000);
  // the layout table covers the header exactly, without gaps or overlaps
  let offset = 0;
  for (const [at, size] of Object.values(HEADER_LAYOUT)) { eq(at, offset); offset += size; }
  eq(offset, HEADER_BYTES);
  eq(await readHeader(header).then(h => [h.version, h.iterations, h.salt.length]), [FORMAT_VERSION, 600_000, 16]);
  ok(await openHeader(header, PASS), 'the shipped count opens with its passphrase');
});

test('header: a new salt, key nonce and data key every time', async () => {
  const a = (await createHeader(PASS, FAST)).header, b = (await createHeader(PASS, FAST)).header;
  for (const part of ['salt', 'keyNonce', 'wrappedKey']) {
    const [at, size] = HEADER_LAYOUT[part];
    ok(String(a.subarray(at, at + size)) !== String(b.subarray(at, at + size)), `${part} repeats`);
  }
});

test('header: the right passphrase opens it, any other is "wrong-passphrase" and nothing else', async () => {
  const { header } = await createHeader(PASS, FAST);
  ok(await openHeader(header, PASS));
  for (const wrong of ['Correct horse battery staple', `${PASS} `, 'x', 'correct horse battery stapl']) {
    eq(await codeOf(openHeader(header, wrong)), 'wrong-passphrase', JSON.stringify(wrong));
  }
});

test('header: the same passphrase typed with composed or decomposed accents is one passphrase', async () => {
  const { header } = await createHeader('contrase\u00f1a caf\u00e9', FAST);
  ok(await openHeader(header, 'contrasen\u0303a cafe\u0301'));
});

test('header: the data key cannot be exported', async () => {
  const { header, key } = await createHeader(PASS, FAST);
  eq([key.extractable, (await openHeader(header, PASS)).extractable], [false, false]);
  let refused = false;
  try { await crypto.subtle.exportKey('raw', key); } catch { refused = true; }
  ok(refused, 'exportKey gave the key away');
});

test('header: an empty passphrase and an absurd iteration count are refused before any work', async () => {
  for (const bad of ['', null, 42]) {
    let threw = false;
    try { await createHeader(bad, FAST); } catch (error) { threw = error instanceof TypeError; }
    ok(threw, `passphrase ${JSON.stringify(bad)} was accepted`);
  }
  let threw = false;
  try { await createHeader(PASS, { iterations: MAX_ITERATIONS + 1 }); } catch (error) { threw = error instanceof TypeError; }
  ok(threw, 'too many iterations were accepted');
  // the ends of what is accepted: one round is a count, none is not, and neither is half a round
  for (const iterations of [0, -1, 1.5, NaN, '1000']) {
    threw = false;
    try { await createHeader(PASS, { iterations }); } catch (error) { threw = error instanceof TypeError; }
    ok(threw, `${iterations} iterations were accepted`);
  }
  const { header } = await createHeader(PASS, { iterations: 1 });
  eq((await readHeader(header)).iterations, 1);
});

test('record: an id is a whole number that fits its six bytes, and nothing else is sealed', async () => {
  const { key } = await createHeader(PASS, FAST);
  const largest = 2 ** 48 - 1;
  const sealed = await sealRecord(key, largest, utf8('x'));
  eq(await openRecord(key, largest, sealed), utf8('x'));
  for (const id of [2 ** 48, 2 ** 48 + 1, -1, 1.5, NaN, '7']) {
    let threw = false;
    try { await sealRecord(key, id, utf8('x')); } catch (error) { threw = error instanceof TypeError; }
    ok(threw, `record id ${id} was accepted`);
  }
});

test('header: a changed passphrase wraps the same data key under a new salt', async () => {
  const { header, key } = await createHeader(PASS, FAST);
  const record = await sealRecord(key, 7, utf8('rows'));
  const next = await rewrapHeader(header, PASS, 'another passphrase', FAST);
  ok(String(next.subarray(...HEADER_LAYOUT.salt.map((v, i, a) => (i ? a[0] + v : v)))) !== String(header.subarray(16, 32)), 'the salt was kept');
  eq(await codeOf(openHeader(next, PASS)), 'wrong-passphrase', 'the old passphrase still opens it');
  const reopened = await openHeader(next, 'another passphrase');
  eq(new TextDecoder().decode(await openRecord(reopened, 7, record)), 'rows', 'a record sealed before the change');
  eq(await codeOf(rewrapHeader(header, 'not it', 'x', FAST)), 'wrong-passphrase', 'changing without the current passphrase');
});

// ---------- container: records ----------

test('record: round trip, nonce ‖ ciphertext ‖ tag, 28 bytes longer than its plaintext', async () => {
  const { key } = await createHeader(PASS, FAST);
  for (const size of [0, 1, 1000]) {
    const plain = crypto.getRandomValues(new Uint8Array(size));
    const record = await sealRecord(key, 5, plain);
    eq(record.length, size + NONCE_BYTES + TAG_BYTES);
    eq(Array.from(await openRecord(key, 5, record)), Array.from(plain));
  }
});

test('record: the same plaintext sealed twice shares no nonce and no ciphertext', async () => {
  const { key } = await createHeader(PASS, FAST);
  const plain = utf8('2026-03-01,CAFE NERO,-4.50'), a = await sealRecord(key, 5, plain), b = await sealRecord(key, 5, plain);
  ok(String(a.subarray(0, NONCE_BYTES)) !== String(b.subarray(0, NONCE_BYTES)), 'nonce reused');
  ok(String(a.subarray(NONCE_BYTES)) !== String(b.subarray(NONCE_BYTES)), 'ciphertext repeats');
  const nonces = new Set();
  for (let i = 0; i < 200; i++) nonces.add(String((await sealRecord(key, 1, plain)).subarray(0, NONCE_BYTES)));
  eq(nonces.size, 200, 'nonces over 200 records');
});

test('record: it opens under its own id and its own key only', async () => {
  const { key } = await createHeader(PASS, FAST);
  const other = (await createHeader(PASS, FAST)).key;
  const record = await sealRecord(key, 5, utf8('one chunk of a file'));
  eq(await codeOf(openRecord(key, 6, record)), 'damaged', 'moved to another id');
  eq(await codeOf(openRecord(other, 5, record)), 'damaged', 'another vault with the same passphrase');
  eq(await codeOf(openRecord(key, 5, record.subarray(0, 20))), 'damaged', 'cut short');
  eq(await codeOf(openRecord(key, 5, undefined)), 'damaged', 'missing');
});

test('record: changing any single byte of a record is detected', async () => {
  const { key } = await createHeader(PASS, FAST);
  const record = await sealRecord(key, 5, utf8('2026-03-01,CAFE NERO,-4.50'));
  for (let i = 0; i < record.length; i++) {
    const bent = record.slice();
    bent[i] ^= 1 << (i % 8);
    eq(await codeOf(openRecord(key, 5, bent)), 'damaged', `byte ${i}`);
  }
});

test('record ids are random 48-bit numbers and never the manifest id', () => {
  const ids = new Set();
  for (let i = 0; i < 2000; i++) {
    const id = newRecordId();
    ok(Number.isInteger(id) && id > MANIFEST_ID && id < 2 ** 48, `id ${id}`);
    ids.add(id);
  }
  eq(ids.size, 2000);
});

// ---------- the snapshot file ----------

test('snapshot: a ledger survives the round trip, checksum and receipt equal', async () => {
  const files = generateDemoFiles();
  const state = stateOf(files, { currency: 'USD', overrides: { netflix: 'Travel' } });
  const blob = await writeSnapshot(PASS, state, FAST);
  const saved = await openSnapshot(blob, PASS);
  eq(saved.imports.map(i => i.name), files.map(f => f.name), 'file names, in import order');
  eq(saved.settings, { currency: 'USD', overrides: { netflix: 'Travel' } });
  for (const [k, import_] of saved.imports.entries()) {
    eq(await (await import_.file()).text() === files[k].text, true, `${import_.name} is not byte for byte what was saved`);
  }
  const run = await replay(saved);
  const verdict = compareLedger(saved.ledger, run);
  ok(verdict.matches, JSON.stringify(verdict));
  eq(run.ledger.checksum, state.ledger.checksum);
  eq([run.totals.rowsRead, run.totals.loaded, run.totals.duplicates, run.totals.quarantined],
    [DEMO_EXPECTED.rowsRead, DEMO_EXPECTED.loaded, DEMO_EXPECTED.duplicates, DEMO_EXPECTED.quarantined]);
});

test('snapshot: the files replayed in any order give the saved checksum', async () => {
  const saved = await openSnapshot(await writeSnapshot(PASS, stateOf(generateDemoFiles()), FAST), PASS);
  for (const order of [[2, 1, 0], [1, 2, 0]]) {
    const run = await replay({ ...saved, imports: order.map(k => saved.imports[k]) });
    ok(compareLedger(saved.ledger, run).matches, `order ${order}`);
  }
});

test('snapshot: a ledger that is not the saved one is reported as not matching', async () => {
  const saved = await openSnapshot(await writeSnapshot(PASS, stateOf(generateDemoFiles()), FAST), PASS);
  const run = await replay({ ...saved, imports: saved.imports.slice(0, 2) });
  const verdict = compareLedger(saved.ledger, run);
  eq(verdict.matches, false);
  ok(verdict.saved.checksum !== verdict.now.checksum && verdict.saved.rows !== verdict.now.rows);
  // same rows and checksum, another receipt: a quarantined row that is no longer quarantined
  const facts = ledgerFacts(await replay(saved));
  const drifted = { ...facts, totals: { ...facts.totals, quarantined: facts.totals.quarantined - 1, rowsRead: facts.totals.rowsRead - 1 } };
  eq(compareLedger(drifted, await replay(saved)).matches, false, 'totals are part of the comparison');
});

test('snapshot: laid out as documented (header, count, index, records, and nothing after)', async () => {
  const blob = await writeSnapshot(PASS, stateOf(SMALL), FAST);
  const bytes = await bytesOf(blob);
  const view = new DataView(bytes.buffer);
  eq(Array.from(bytes.subarray(0, 4)), [0x89, 0x53, 0x50, 0x4e]);
  const count = view.getUint32(HEADER_BYTES);
  eq(count, 2, 'the manifest and one data record');
  eq([view.getUint16(SNAPSHOT_INDEX_OFFSET), view.getUint32(SNAPSHOT_INDEX_OFFSET + 2)], [0, 0], 'the first index entry is the manifest');
  let length = SNAPSHOT_INDEX_OFFSET + INDEX_ENTRY_BYTES * count;
  for (let k = 0; k < count; k++) length += view.getUint32(SNAPSHOT_INDEX_OFFSET + INDEX_ENTRY_BYTES * k + 6);
  eq(length, bytes.length, 'the index accounts for every byte');
  const dataLength = view.getUint32(SNAPSHOT_INDEX_OFFSET + INDEX_ENTRY_BYTES + 6);
  eq(dataLength, SMALL[0].text.length + NONCE_BYTES + TAG_BYTES, 'a data record is its file plus nonce and tag');
});

test('snapshot: nothing of the ledger is readable in the file', async () => {
  const files = generateDemoFiles();
  const state = stateOf(files, { currency: 'CHF', overrides: { 'el corte ingles': 'Shopping' } });
  const bytes = await bytesOf(await writeSnapshot(PASS, state, FAST));
  // Three letters turn up in encrypted bytes by chance, about once in 2^24 places. A leak is in every file written,
  // chance is not: a short text counts when it is in a second file too, which has a salt and a key of its own.
  const again = await bytesOf(await writeSnapshot(PASS, state, FAST));
  const cells = new Set(files.flatMap(f => f.text.split(/[\r\n,;|\t"]+/)).filter(cell => cell.length >= 5));
  ok(cells.size > 300, `only ${cells.size} cells to look for`);
  const found = [...cells, ...files.map(f => f.name), 'el corte ingles', 'Shopping', 'currency', 'CHF', state.ledger.checksum, PASS]
    .filter(text => readable(bytes, text) && (text.length >= 5 || readable(again, text)));
  eq(found, []);
  ok(readable(utf8(files[0].text), [...cells][0]), 'the search finds a cell in the plain file');
});

test('snapshot: a wrong passphrase, a foreign file and a newer format each have their own code', async () => {
  const bytes = await bytesOf(await writeSnapshot(PASS, stateOf(SMALL), FAST));
  eq(await codeOf(openSnapshot(new Blob([bytes]), 'not the passphrase')), 'wrong-passphrase');
  eq(await codeOf(openSnapshot(new Blob([SMALL[0].text]), PASS)), 'not-a-snapshot');
  eq(await codeOf(openSnapshot(new Blob([]), PASS)), 'not-a-snapshot');
  const newer = bytes.slice();
  newer[9] = 2;
  eq(await codeOf(openSnapshot(new Blob([newer]), PASS)), 'newer');
  let version = 0;
  try { await openSnapshot(new Blob([newer]), PASS); } catch (error) { version = error.version; }
  eq(version, 2, 'the error names the format it found');
  // a newer format is reported even if the rest of its header means nothing to this code
  newer.fill(0xff, 10);
  eq(await codeOf(openSnapshot(new Blob([newer]), PASS)), 'newer');
});

test('snapshot: flipping any single byte of the file is detected, whatever it belongs to', async () => {
  const bytes = await bytesOf(await writeSnapshot(PASS, stateOf(SMALL), FAST));
  const outcomes = {};
  for (let i = 0; i < bytes.length; i++) {
    const bent = bytes.slice();
    bent[i] ^= 1 << (i % 8);
    const code = await codeOf(openAll(new Blob([bent]), PASS));
    // the magic names the file type and the version is read before anything else is trusted
    const expected = i < 8 ? 'not-a-snapshot' : (i === 8 || i === 9) ? 'newer' : 'damaged';
    if (code !== expected) throw new Error(`byte ${i} of ${bytes.length}: expected ${expected}, got ${code}`);
    outcomes[code] = (outcomes[code] ?? 0) + 1;
  }
  eq(outcomes['not-a-snapshot'] + outcomes.newer + outcomes.damaged, bytes.length);
  // every bit of the header, not one per byte
  for (let i = 10; i < HEADER_BYTES; i++) {
    for (let bit = 0; bit < 8; bit++) {
      const bent = bytes.slice();
      bent[i] ^= 1 << bit;
      eq(await codeOf(readHeader(bent)), 'damaged', `header byte ${i} bit ${bit}`);
    }
  }
});

test('snapshot: a file cut short at any length is "damaged", never something else', async () => {
  const bytes = await bytesOf(await writeSnapshot(PASS, stateOf(SMALL), FAST));
  for (let length = 1; length < bytes.length; length++) {
    eq(await codeOf(openAll(new Blob([bytes.subarray(0, length)]), PASS)), 'damaged', `cut to ${length} of ${bytes.length} bytes`);
  }
  eq(await codeOf(openSnapshot(new Blob([bytes, Uint8Array.of(0)]), PASS)), 'damaged', 'one byte too many');
});

test('snapshot: records that are swapped, repeated, dropped or added are detected', async () => {
  const files = [SMALL[0], { name: 'april.csv', text: SMALL[0].text.replaceAll('-03-', '-04-') }];
  const { header, ids, record } = await readSnapshot(await writeSnapshot(PASS, stateOf(files), FAST));
  eq(ids.length, 3);
  const [m, a, b] = await Promise.all(ids.map(async id => ({ id, bytes: await record(id) })));
  const open = records => codeOf(openSnapshot(new Blob(snapshotParts(header, records)), PASS));
  eq(await open([m, a, b]), 'resolved', 'the records as they were');
  // the manifest names its records by id, so order in the file is free; their content is not
  eq(await codeOf(openSnapshot(new Blob(snapshotParts(header, [m, b, a])), PASS).then(s => s.imports[0].file())), 'resolved');
  const swapped = openSnapshot(new Blob(snapshotParts(header, [m, { id: a.id, bytes: b.bytes }, { id: b.id, bytes: a.bytes }])), PASS);
  eq(await codeOf(swapped.then(s => s.imports[0].file())), 'damaged', 'two records under each other\'s id');
  eq(await open([m, a]), 'damaged', 'a record dropped');
  eq(await open([m, a, b, { id: 99, bytes: a.bytes }]), 'damaged', 'a record added');
  eq(await codeOf(readSnapshot(new Blob(snapshotParts(header, [m, a, a])))), 'damaged', 'a record repeated');
  eq(await open([{ id: 0, bytes: a.bytes }, a, b]), 'damaged', 'a data record in the manifest\'s place');
});

test('snapshot: a file of several chunks comes back whole, and its chunks cannot be reordered', async () => {
  const text = `Date,Description,Amount\n${Array.from({ length: 400 }, (_, i) => `2026-01-${String(1 + (i % 28)).padStart(2, '0')},SHOP ${i},-${i}.25`).join('\n')}\n`;
  const state = stateOf([{ name: 'big.csv', text }]);
  const blob = await writeSnapshot(PASS, state, { ...FAST, chunkBytes: 1000 });
  const { header, ids, record } = await readSnapshot(blob);
  eq(ids.length, 1 + Math.ceil(text.length / 1000), 'one record per 1000 bytes, and the manifest');
  const saved = await openSnapshot(blob, PASS);
  eq(await (await saved.imports[0].file()).text() === text, true);
  ok(compareLedger(saved.ledger, await replay(saved)).matches);
  // two chunks exchanged under each other's ids: both are genuine records of this file
  const records = await Promise.all(ids.map(async id => ({ id, bytes: await record(id) })));
  [records[1].bytes, records[2].bytes] = [records[2].bytes, records[1].bytes];
  const bent = await openSnapshot(new Blob(snapshotParts(header, records)), PASS);
  eq(await codeOf(bent.imports[0].file()), 'damaged');
  eq(CHUNK_BYTES, 1024 * 1024, 'the shipped chunk size');
});

// ---------- the vault ----------

/** A vault in memory with the demo in it, and a second handle on the same store. */
async function demoVault(settings) {
  const store = memoryStore();
  const vault = createVault(store, FAST);
  const state = stateOf(generateDemoFiles(), settings);
  await vault.create(PASS, state);
  return { store, vault, state };
}

test('vault: create, then unlock from nothing but the store and the passphrase', async () => {
  const { store, state } = await demoVault({ currency: 'GBP', overrides: { mercadona: 'Groceries' } });
  const later = createVault(store, FAST);
  eq([await later.exists(), later.unlocked], [true, false]);
  const saved = await later.unlock(PASS);
  eq(later.unlocked, true);
  eq(saved.settings, { currency: 'GBP', overrides: { mercadona: 'Groceries' } });
  eq(saved.imports.map(i => [i.name, i.bytes]), state.imports.map(i => [i.name, i.blob.size]));
  ok(compareLedger(saved.ledger, await replay(saved)).matches, 'the replayed ledger is the saved one');
  ok(!Number.isNaN(Date.parse(saved.savedAt)), 'savedAt is a time');
});

test('vault: the forecast is derived, not saved: a restore computes it again from the files, equal to the one before', async () => {
  const files = generateDemoFiles();
  const before = createEngine().ingest(files).results.forecast;
  eq([before.status, before.months.length], ['ok', 3]);
  const { store, state } = await demoVault();
  // What the page hands over to be saved, and what comes back: files, settings and the ledger's
  // identity. No aggregate of any kind is among them.
  eq([Object.keys(state).sort(), Object.keys(state.ledger).sort()], [['imports', 'ledger', 'settings'], ['checksum', 'rows', 'totals']]);
  const fromVault = await createVault(store, FAST).unlock(PASS);
  const fromFile = await openSnapshot(await writeSnapshot(PASS, state, FAST), PASS);
  for (const saved of [fromVault, fromFile]) {
    eq(Object.keys(saved.ledger).sort(), ['checksum', 'rows', 'totals']);
    ok(!/forecast|backtest|everyday/.test(JSON.stringify([Object.keys(saved), saved.ledger, saved.settings])), JSON.stringify(Object.keys(saved)));
    const restored = [];
    for (const import_ of saved.imports) {
      const file = await import_.file();
      restored.push({ name: file.name, text: await file.text() });
    }
    const { run, results } = createEngine().ingest(restored);
    ok(compareLedger(saved.ledger, run).matches, 'the replay is the saved ledger');
    eq(results.forecast, before, 'and its forecast is the forecast');
  }
});

test('vault: what is in storage is the header, a tag and encrypted records, and nothing readable', async () => {
  const files = generateDemoFiles();
  const { store } = await demoVault({ currency: 'JPY', overrides: { 'el corte ingles': 'Shopping' } });
  const bytes = await everythingIn(store);
  const cells = new Set(files.flatMap(f => f.text.split(/[\r\n,;|\t"]+/)).filter(cell => cell.length >= 5));
  const found = [...cells, ...files.map(f => f.name), 'el corte ingles', 'Shopping', 'JPY', 'overrides', 'checksum', PASS]
    .filter(text => readable(bytes, text));
  eq(found, []);
  const meta = await store.meta();
  eq([meta.header.length, typeof meta.tag, /^[0-9a-f]{16}$/.test(meta.tag)], [HEADER_BYTES, 'string', true]);
  eq((await store.ids()).length, 1 + files.length, 'the manifest and one record per file');
});

test('vault: a wrong passphrase leaves it locked and unchanged', async () => {
  const { store } = await demoVault();
  const before = await everythingIn(store);
  const later = createVault(store, FAST);
  eq(await codeOf(later.unlock('guess')), 'wrong-passphrase');
  eq(later.unlocked, false);
  eq(await codeOf(later.save(stateOf(SMALL))), 'locked');
  eq(String(await everythingIn(store)), String(before));
});

test('vault: a save writes only what the store does not hold yet', async () => {
  const { store, vault, state } = await demoVault();
  const puts = [];
  const put = store.put;
  store.put = (id, bytes) => { puts.push(id); return put(id, bytes); };
  // a settings change: the manifest only
  state.settings = { currency: 'USD', overrides: {} };
  await vault.save(state);
  eq(puts.length, 0, 'data records written for a settings change');
  // one more file: one more record
  const more = { name: 'extra.csv', blob: new Blob([SMALL[0].text]) };
  await vault.save({ ...state, imports: [...state.imports, more] });
  eq(puts.length, 1);
  // the same content again, under the same name and under another: stored once
  const again = { name: 'extra.csv', blob: new Blob([SMALL[0].text]) }, renamed = { name: 'copy.csv', blob: new Blob([SMALL[0].text]) };
  await vault.save({ ...state, imports: [...state.imports, more, again, renamed] });
  eq(puts.length, 1, 'identical content was stored twice');
  // the same size and other bytes is another file
  const twin = { name: 'twin.csv', blob: new Blob([SMALL[0].text.replace('CAFE NERO', 'CAFE ZERO')]) };
  await vault.save({ ...state, imports: [...state.imports, more, again, renamed, twin] });
  eq([twin.blob.size, puts.length], [more.blob.size, 2], 'a file of the same size was taken for the same file');
  await vault.save({ ...state, imports: [...state.imports, more, again, renamed] });
  eq((await store.ids()).length, 1 + 3 + 1);
  const saved = await createVault(store, FAST).unlock(PASS);
  eq(saved.imports.map(i => i.name), [...state.imports.map(i => i.name), 'extra.csv', 'extra.csv', 'copy.csv']);
  eq(saved.settings.currency, 'USD');
});

test('vault: files handed back by unlock are not read or stored again by the next save', async () => {
  const { store, state } = await demoVault();
  const vault = createVault(store, FAST);
  const saved = await vault.unlock(PASS);
  const files = await Promise.all(saved.imports.map(i => i.file()));
  let puts = 0, reads = 0;
  const put = store.put;
  store.put = (...args) => { puts++; return put(...args); };
  const imports = files.map(file => ({ name: file.name, blob: file }));
  for (const file of files) file.slice = (...range) => { reads++; return Blob.prototype.slice.apply(file, range); };
  await vault.save({ ...state, imports });
  eq([puts, reads], [0, 0]);
});

test('vault: "New file" empties it, and the records go with the manifest that named them', async () => {
  const { store, vault, state } = await demoVault();
  await vault.save({ ...state, ledger: { rows: 0, checksum: '', totals: { rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0 } }, imports: [] });
  eq(await store.ids(), [MANIFEST_ID]);
  const saved = await createVault(store, FAST).unlock(PASS);
  eq([saved.imports.length, saved.ledger.rows], [0, 0]);
});

test('vault: lock forgets the key; the store still opens with the passphrase', async () => {
  const { store, vault, state } = await demoVault();
  vault.lock();
  eq(vault.unlocked, false);
  eq(await codeOf(vault.save(state)), 'locked');
  eq(await codeOf(vault.changePassphrase(PASS, 'x')), 'locked');
  eq(await codeOf(vault.snapshot()), 'locked');
  ok(await vault.unlock(PASS));
});

test('vault: a file handed back stays the file it was, whatever the vault does afterwards', async () => {
  // What unlock() and contents() return names its files by their place in the manifest of that
  // moment. A later save puts another manifest in the vault, and lock() takes it away.
  const a = { name: 'a.csv', text: 'Date,Description,Amount\n2026-01-05,ALPHA,-1.00\n' };
  const b = { name: 'b.csv', text: 'Date,Description,Amount\n2026-01-06,BRAVO,-2.00\n' };
  const store = memoryStore(), vault = createVault(store, FAST);
  await vault.create(PASS, stateOf([a, b]));
  const first = vault.contents();
  await vault.save(stateOf([b, a]));                       // the same two files, the other way round
  eq(await (await first.imports[0].file()).text(), a.text, 'after a save that reorders the contents;');
  eq(await (await first.imports[1].file()).text(), b.text);
  const second = vault.contents();
  vault.lock();
  eq(await (await second.imports[0].file()).text(), b.text, 'after lock, from what was handed out before it;');
  eq(await codeOf((async () => vault.contents())()), 'locked');
});

test('vault: locking while a save runs ends that save as locked, and the store keeps the save before it', async () => {
  const small = { name: 'a.csv', text: 'Date,Description,Amount\n2026-01-05,ALPHA,-1.00\n' };
  const large = { name: 'c.csv', text: `Date,Description,Amount\n${'2026-01-06,CHARLIE,-2.00\n'.repeat(400)}` };
  const store = memoryStore(), vault = createVault(store, { ...FAST, chunkBytes: 64 });
  await vault.create(PASS, stateOf([small]));
  const held = (await store.ids()).length;
  let puts = 0, lockAt = 3;
  const put = store.put;
  store.put = (...args) => { if (++puts === lockAt) vault.lock(); return put(...args); };
  // not "c.csv can no longer be read", which is what a failure inside the read used to be called
  eq(await codeOf(vault.save(stateOf([small, large]))), 'locked');
  ok(puts >= lockAt && puts < 20, `the save stopped soon after the lock (${puts} records written)`);
  eq((await store.ids()).length, held, 'what the interrupted save wrote is taken back;');
  const saved = await createVault(store, FAST).unlock(PASS);
  eq(saved.imports.map(i => i.name), ['a.csv']);
});

test('vault: changing the passphrase rewrites the header and no record', async () => {
  const { store, vault, state } = await demoVault();
  const recordsBefore = await Promise.all((await store.ids()).map(async id => `${id}:${await store.get(id)}`));
  const headerBefore = String((await store.meta()).header);
  eq(await codeOf(vault.changePassphrase('not the current one', 'next passphrase')), 'wrong-passphrase');
  eq(String((await store.meta()).header), headerBefore, 'a refused change wrote something');
  await vault.changePassphrase(PASS, 'next passphrase');
  ok(String((await store.meta()).header) !== headerBefore);
  eq(await Promise.all((await store.ids()).map(async id => `${id}:${await store.get(id)}`)), recordsBefore);
  // this tab goes on saving with the key it holds
  await vault.save({ ...state, settings: { currency: 'USD', overrides: {} } });
  eq(await codeOf(createVault(store, FAST).unlock(PASS)), 'wrong-passphrase', 'the old passphrase still opens it');
  const saved = await createVault(store, FAST).unlock('next passphrase');
  eq(saved.settings.currency, 'USD');
  ok(compareLedger(saved.ledger, await replay(saved)).matches);
});

test('vault: erase leaves nothing in the store', async () => {
  const { store, vault, state } = await demoVault();
  await vault.erase();
  eq([await store.meta(), await store.ids(), vault.unlocked, await vault.exists()], [null, [], false, false]);
  eq(await codeOf(createVault(store, FAST).unlock(PASS)), 'gone');
  eq(await codeOf(vault.save(state)), 'locked');
});

test('vault: a second vault cannot be created over the first', async () => {
  const { store, state } = await demoVault();
  const before = await everythingIn(store);
  eq(await codeOf(createVault(store, FAST).create('another', state)), 'exists');
  eq(String(await everythingIn(store)), String(before), 'the refused create changed the store');
});

test('vault: two tabs. The one that saves second is told, and overwrites nothing', async () => {
  const { store, vault: first, state } = await demoVault();
  const second = createVault(store, FAST);
  await second.unlock(PASS);
  eq([await first.check(), await second.check()], ['same', 'same']);
  await first.save({ ...state, settings: { currency: 'USD', overrides: {} } });
  eq(await second.check(), 'changed');
  const ids = String(await store.ids());
  const extra = { name: 'extra.csv', blob: new Blob([SMALL[0].text]) };
  eq(await codeOf(second.save({ ...state, imports: [...state.imports, extra] })), 'conflict');
  eq(String(await store.ids()), ids, 'the refused save left records behind');
  eq(await codeOf(second.save(state)), 'conflict', 'and it stays refused until this tab reads the vault again');
  const saved = await createVault(store, FAST).unlock(PASS);
  eq([saved.settings.currency, saved.imports.length], ['USD', 3], 'the first tab\'s save stands');
  // erased in one tab: the other finds out on its next save and holds no key afterwards
  await first.erase();
  eq(await second.check(), 'gone');
  eq(await codeOf(second.save(state)), 'gone');
  eq(second.unlocked, false);
});

test('vault: when storage is full the save fails whole and the last save still opens', async () => {
  const state = stateOf(generateDemoFiles());
  const size = state.imports.reduce((sum, i) => sum + i.blob.size, 0);
  const store = memoryStore({ limit: size + 4000 });
  const vault = createVault(store, FAST);
  await vault.create(PASS, state);
  const ids = String(await store.ids());
  const big = { name: 'big.csv', blob: new Blob([`Date,Description,Amount\n${'2026-05-05,A LONG ROW TO FILL THE DISK,-1.00\n'.repeat(400)}`]) };
  eq(await codeOf(vault.save({ ...state, imports: [...state.imports, big] })), 'full');
  eq(String(await store.ids()), ids, 'a failed save left records behind');
  const saved = await createVault(store, FAST).unlock(PASS);
  ok(compareLedger(saved.ledger, await replay(saved)).matches, 'the last good save');
  // and the vault that hit the limit goes on working once there is room for what it is asked
  await vault.save({ ...state, settings: { currency: 'CHF', overrides: {} } });
  eq((await createVault(store, FAST).unlock(PASS)).settings.currency, 'CHF');
  // a vault that cannot take even its first save is not left behind half-made
  const tiny = memoryStore({ limit: 2000 });
  eq(await codeOf(createVault(tiny, FAST).create(PASS, state)), 'full');
  eq(await tiny.meta(), null);
});

test('vault: records left by a save that died are deleted at the next unlock', async () => {
  const { store } = await demoVault();
  const ids = (await store.ids()).length;
  await store.put(123456, Uint8Array.of(1, 2, 3));   // written, never committed
  await createVault(store, FAST).unlock(PASS);
  eq((await store.ids()).length, ids);
  eq(await store.get(123456), undefined);
});

test('vault: a file that can no longer be read fails the save by name and changes nothing', async () => {
  const { store, vault, state } = await demoVault();
  const before = String(await store.ids());
  const unreadable = { arrayBuffer: async () => { throw new DOMException('gone', 'NotReadableError'); } };
  const lost = { name: 'moved.csv', blob: { size: 2048, slice: () => unreadable } };
  let error = null;
  try { await vault.save({ ...state, imports: [...state.imports, lost] }); } catch (e) { error = e; }
  eq([error?.code, error?.file], ['unreadable', 'moved.csv']);
  eq(String(await store.ids()), before);
});

test('vault: saves asked for while one runs are folded into the last state', async () => {
  const { store, vault, state } = await demoVault();
  let commits = 0;
  const commit = store.commit;
  store.commit = change => { commits++; return commit(change); };
  const currencies = ['USD', 'GBP', 'CHF', 'JPY'];
  await Promise.all(currencies.map(currency => vault.save({ ...state, settings: { currency, overrides: {} } })));
  ok(commits <= 2, `${commits} commits for four saves in one turn`);
  eq((await createVault(store, FAST).unlock(PASS)).settings.currency, 'JPY');
});

test('vault: a vault can be exported as a snapshot that opens with the same passphrase', async () => {
  const { vault, state } = await demoVault();
  const saved = await openSnapshot(new Blob(await vault.snapshot()), PASS);
  eq(saved.ledger.checksum, state.ledger.checksum);
  ok(compareLedger(saved.ledger, await replay(saved)).matches);
});

test('vault: an empty ledger can be kept, and restores as empty', async () => {
  const store = memoryStore();
  const empty = { ledger: { rows: 0, checksum: '', totals: { rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0 } }, settings: { currency: 'EUR', overrides: {} }, imports: [] };
  await createVault(store, FAST).create(PASS, empty);
  const saved = await createVault(store, FAST).unlock(PASS);
  eq([saved.imports, saved.ledger.rows], [[], 0]);
});

test('a snapshot store is read-only', async () => {
  const store = await snapshotStore(await writeSnapshot(PASS, stateOf(SMALL), FAST));
  let refused = 0;
  for (const write of [() => store.put(1, Uint8Array.of(1)), () => store.commit({ expect: 'snapshot' }), () => store.erase(), () => store.discard([1])]) {
    try { await write(); } catch { refused++; }
  }
  eq(refused, 4);
});

// ---------- the store contract, in memory and (in a browser) in IndexedDB ----------

function storeContract(label, make) {
  test(`${label}: nothing is there until a first commit, and asking leaves nothing behind`, async () => {
    const store = make();
    eq([await store.meta(), await store.ids(), await store.get(0)], [null, [], undefined]);
    eq(await codeOf(store.commit({ expect: 'abc', manifest: Uint8Array.of(1) })), 'gone');
    eq(await store.meta(), null);
    await store.erase();
  });

  test(`${label}: commit is guarded by the tag, put and get round-trip bytes, erase removes all`, async () => {
    const store = make();
    try {
      const header = crypto.getRandomValues(new Uint8Array(HEADER_BYTES)), manifest = Uint8Array.of(1, 2, 3);
      const first = await store.commit({ expect: null, header, manifest });
      eq(await codeOf(store.commit({ expect: null, header, manifest })), 'exists');
      const meta = await store.meta();
      eq([String(meta.header), meta.tag], [String(header), first]);
      await store.put(41, Uint8Array.of(4, 1));
      await store.put(42, Uint8Array.of(4, 2));
      eq((await store.ids()).sort((a, b) => a - b), [0, 41, 42]);
      eq(Array.from(await store.get(42)), [4, 2]);
      eq(await codeOf(store.commit({ expect: 'stale', manifest: Uint8Array.of(9) })), 'conflict');
      eq(Array.from(await store.get(0)), [1, 2, 3], 'a refused commit wrote the manifest');
      const second = await store.commit({ expect: first, manifest: Uint8Array.of(9), remove: [41] });
      ok(second !== first, 'the tag did not change');
      eq([(await store.ids()).sort((a, b) => a - b), Array.from(await store.get(0))], [[0, 42], [9]]);
      await store.discard([42, 7]);
      eq(await store.ids(), [0]);
      await store.erase();
      eq([await store.meta(), await store.ids()], [null, []]);
      eq(await codeOf(store.commit({ expect: second, manifest })), 'gone');
    } finally {
      await store.erase();
    }
  });
}

storeContract('memory store', () => memoryStore());
if (globalThis.indexedDB) {
  const name = `spendscape-vault-test-${Math.random().toString(36).slice(2)}`;
  storeContract('IndexedDB store', () => idbStore({ name }));

  test('IndexedDB store: asking whether a vault exists does not create a database, and erase deletes it', async () => {
    const store = idbStore({ name });
    const listed = async () => (indexedDB.databases ? (await indexedDB.databases()).some(db => db.name === name) : null);
    await store.meta();
    await store.ids();
    ok(await listed() !== true, 'a database was created by looking');
    await store.commit({ expect: null, header: new Uint8Array(HEADER_BYTES), manifest: Uint8Array.of(1) });
    ok(await listed() !== false, 'the database is not there after a commit');
    await store.erase();
    ok(await listed() !== true, 'the database is still listed after erase');
  });

  test('IndexedDB store: a whole vault round trip', async () => {
    const store = idbStore({ name });
    try {
      const state = stateOf(generateDemoFiles(), { currency: 'USD', overrides: {} });
      await createVault(store, FAST).create(PASS, state);
      const saved = await createVault(store, FAST).unlock(PASS);
      ok(compareLedger(saved.ledger, await replay(saved)).matches);
    } finally {
      await store.erase();
    }
  });
}

// ---------- wording ----------

// ---- what a mutation run found unguarded (tools/mutate.mjs) ----

/** The message of the VaultError a promise rejects with, or '' if it does not. */
async function messageOf(promise) {
  try { await promise; return ''; } catch (error) { return error instanceof VaultError ? error.message : `not a VaultError: ${error}`; }
}

test('snapshot: the manifest must be the first record of the file, and each kind of damage is named', async () => {
  const files = [SMALL[0], { name: 'april.csv', text: SMALL[0].text.replaceAll('-03-', '-04-') }];
  const bytes = await bytesOf(await writeSnapshot(PASS, stateOf(files), FAST));
  // header, count, then one index entry of 6 + 4 bytes per record, then the records in that order
  const view = new DataView(bytes.buffer), count = view.getUint32(HEADER_BYTES);
  const entries = Array.from({ length: count }, (_, k) => {
    const at = SNAPSHOT_INDEX_OFFSET + INDEX_ENTRY_BYTES * k;
    return { entry: bytes.slice(at, at + INDEX_ENTRY_BYTES), length: view.getUint32(at + 6) };
  });
  let offset = SNAPSHOT_INDEX_OFFSET + INDEX_ENTRY_BYTES * count;
  for (const record of entries) { record.bytes = bytes.slice(offset, offset + record.length); offset += record.length; }
  eq(offset, bytes.length);
  const file = order => new Blob([bytes.subarray(0, SNAPSHOT_INDEX_OFFSET), ...order.map(r => r.entry), ...order.map(r => r.bytes)]);
  const [manifest, first, second] = entries;
  eq(await messageOf(readSnapshot(file([manifest, first, second]))), '', 'put together again as it was;');
  // every record is intact and named in the index; only the manifest is not where a reader starts
  ok(/its first record is not the manifest/.test(await messageOf(readSnapshot(file([first, manifest, second])))));
  eq(await codeOf(openSnapshot(file([first, manifest, second]), PASS)), 'damaged');
  // the sentences a developer reads in the console tell the kinds of damage apart
  ok(/it is cut short/.test(await messageOf(readSnapshot(new Blob([bytes.subarray(0, bytes.length - 1)])))));
  ok(/it has bytes after its last record/.test(await messageOf(readSnapshot(new Blob([bytes, Uint8Array.of(0)])))));
  ok(/it is shorter than its index says/.test(await messageOf(readSnapshot(new Blob([bytes.subarray(0, SNAPSHOT_INDEX_OFFSET + 5)])))));
  // a file that ends where its index ends has an index and no record: cut short, not a short index
  ok(/it is cut short/.test(await messageOf(readSnapshot(new Blob([bytes.subarray(0, SNAPSHOT_INDEX_OFFSET + INDEX_ENTRY_BYTES * count)])))));
  ok(/its index is not valid/.test(await messageOf(readSnapshot(file([manifest, first, first])))));
});

test('vault: a manifest that names record 0 as a file\'s content is damaged, not opened', async () => {
  // Record 0 is the manifest itself. A manifest that lists it among a file's records would have
  // that file decrypt the manifest as its content.
  const store = memoryStore(), { header, key } = await createHeader(PASS, FAST);
  const manifest = content => ({
    format: 1, savedAt: '2026-12-22T00:00:00.000Z', settings: {},
    ledger: { rows: 0, checksum: '', totals: { rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0 } },
    contents: [content], imports: [{ name: 'a.csv', content: 0 }],
  });
  const id = newRecordId();
  await store.put(id, await sealRecord(key, id, utf8('x')));
  const seal = value => sealRecord(key, MANIFEST_ID, utf8(JSON.stringify(value)));
  const tag = await store.commit({ expect: null, header, manifest: await seal(manifest({ digest: 'd', bytes: 1, records: [id] })) });
  eq(await codeOf(createVault(store, FAST).unlock(PASS)), 'resolved', 'the same manifest with a record of its own;');
  await store.commit({ expect: tag, manifest: await seal(manifest({ digest: 'd', bytes: 1, records: [MANIFEST_ID] })) });
  ok(/the manifest is not complete/.test(await messageOf(createVault(store, FAST).unlock(PASS))));
  // every other way a decrypted manifest can be the wrong shape: damaged, and said so, never a TypeError later
  const good = manifest({ digest: 'd', bytes: 1, records: [id] });
  const shapes = [
    [null, /cannot be read/], [[], /cannot be read/], ['text', /cannot be read/], [{ ...good, format: -1 }, /cannot be read/], [{ ...good, format: '1' }, /cannot be read/],
    [{ ...good, contents: null }, /not complete/], [{ ...good, imports: {} }, /not complete/], [{ ...good, ledger: [] }, /not complete/], [{ ...good, settings: null }, /not complete/],
    [{ ...good, contents: [null] }, /not complete/], [{ ...good, contents: [[]] }, /not complete/],
    [{ ...good, contents: [{ digest: 5, bytes: 1, records: [id] }] }, /not complete/], [{ ...good, contents: [{ digest: 'd', bytes: -1, records: [id] }] }, /not complete/],
    [{ ...good, contents: [{ digest: 'd', bytes: 1.5, records: [id] }] }, /not complete/], [{ ...good, contents: [{ digest: 'd', bytes: 1, records: 'x' }] }, /not complete/],
    [{ ...good, contents: [{ digest: 'd', bytes: 1, records: [1.5] }] }, /not complete/],
    [{ ...good, imports: [null] }, /not complete/], [{ ...good, imports: [{ name: 7, content: 0 }] }, /not complete/],
    [{ ...good, imports: [{ name: 'a.csv', content: 0, made: 20260614 }] }, /not complete/], [{ ...good, imports: [{ name: 'a.csv', content: 0, opened: null }] }, /not complete/],
    [{ ...good, imports: [{ name: 'a.csv', content: 1 }] }, /not complete/], [{ ...good, imports: [{ name: 'a.csv', content: -1 }] }, /not complete/],
  ];
  let at = (await store.meta()).tag;
  for (const [shape, words] of shapes) {
    at = await store.commit({ expect: at, manifest: await seal(shape) });
    const message = await messageOf(createVault(store, FAST).unlock(PASS));
    ok(words.test(message), `${JSON.stringify(shape).slice(0, 90)}: ${message}`);
  }
  at = await store.commit({ expect: at, manifest: await seal({ ...good, format: 3 }) });
  eq(await codeOf(createVault(store, FAST).unlock(PASS)), 'newer');
});

test('header: a key derivation or a cipher this code does not know is damage, with the checksum right', async () => {
  const { header } = await createHeader(PASS, FAST);
  const withByte = async (place, value) => {
    const changed = header.slice();
    changed[place[0]] = value;
    changed.set(new Uint8Array(await crypto.subtle.digest('SHA-256', changed.subarray(0, HEADER_LAYOUT.digest[0]))), HEADER_LAYOUT.digest[0]);
    return changed;
  };
  eq((await readHeader(await withByte(HEADER_LAYOUT.kdf, 1))).version, FORMAT_VERSION, 'the same header, digest written again;');
  for (const [place, value] of [[HEADER_LAYOUT.kdf, 2], [HEADER_LAYOUT.kdf, 0], [HEADER_LAYOUT.cipher, 2], [HEADER_LAYOUT.cipher, 0]]) {
    ok(/names settings that do not exist/.test(await messageOf(readHeader(await withByte(place, value)))), `byte ${place[0]} = ${value}`);
  }
});

test('memory store: removing a record that is not there is not an error, and a manifest counts against the limit', async () => {
  const store = memoryStore({ limit: 100 });
  const tag = await store.commit({ expect: null, header: new Uint8Array(HEADER_BYTES), manifest: new Uint8Array(40) });
  await store.put(7, new Uint8Array(50));
  const next = await store.commit({ expect: tag, remove: [7, 12345] });
  eq(await store.ids(), [MANIFEST_ID]);
  // 40 bytes held, all of them the manifest that is replaced: 100 fit, 101 do not
  const after = await store.commit({ expect: next, manifest: new Uint8Array(100) });
  eq(await codeOf(store.commit({ expect: after, manifest: new Uint8Array(101) })), 'full');
  eq((await store.get(MANIFEST_ID)).length, 100, 'the refused manifest replaced nothing;');
  // what a commit removes is room for the manifest it writes
  await store.commit({ expect: after, manifest: new Uint8Array(40) });
  await store.put(8, new Uint8Array(60));
  eq(await codeOf(store.commit({ expect: (await store.meta()).tag, manifest: new Uint8Array(41) })), 'full');
  eq(await codeOf(store.commit({ expect: (await store.meta()).tag, manifest: new Uint8Array(100), remove: [8] })), 'resolved');
});

test('vault: every refusal comes with words of its own', async () => {
  const store = memoryStore(), vault = createVault(store, FAST);
  const messages = [
    await messageOf(vault.unlock(PASS)),                               // nothing saved
    await messageOf(vault.save(stateOf(SMALL))),                       // locked
    await messageOf((async () => vault.contents())()),
    await messageOf(openSnapshot(new Blob([utf8('Date,Description,Amount\n')]), PASS)),
  ];
  await vault.create(PASS, stateOf(SMALL));
  messages.push(await messageOf(createVault(store, FAST).create(PASS, stateOf(SMALL))));   // exists
  messages.push(await messageOf(createVault(store, FAST).unlock('not the passphrase')));
  eq(messages.map(message => /^not a VaultError/.test(message)), Array(6).fill(false));
  for (const message of messages) ok(message.length >= 15 && /\.$/.test(message), JSON.stringify(message));
  eq(new Set(messages).size, 5, 'locked twice, the others each their own;');
  eq(messages[0], 'Nothing is saved here.');
});

test('words: sizes read as people write them, and a failed check names what was checked', () => {
  eq([0, 999, 1000, 1049, 9949, 10_000, 54_321, 999_949].map(byteSize), ['0 B', '999 B', '1.0 kB', '1.0 kB', '9.9 kB', '10 kB', '54 kB', '1000 kB']);
  eq([999_950, 1_250_000, 9_949_999, 10_000_000, 48_000_000].map(byteSize), ['1.0 MB', '1.3 MB', '9.9 MB', '10 MB', '48 MB']);
  const unproven = new VaultError('unproven', '');
  ok(/^The saved copy was opened again as a check .* so it was not kept\./.test(explain(unproven, 'vault')), explain(unproven, 'vault'));
  ok(/^The snapshot was opened again as a check .* so it was not written\./.test(explain(unproven, 'snapshot')), explain(unproven, 'snapshot'));
  eq(passphraseProblem('123456789', '123456789').slice(0, 27), 'Use at least 10 characters.');
  eq(passphraseProblem('1234567890', '1234567890'), '');
  eq(passphraseProblem('1234567890', '1234567891'), 'The two passphrases are not the same.');
});

test('words: every failure has its own plain sentence, and none shows an error object', () => {
  const codes = ['wrong-passphrase', 'damaged', 'newer', 'not-a-snapshot', 'unavailable', 'conflict', 'gone', 'exists', 'full', 'locked', 'unreadable', 'unproven'];
  const sentences = codes.map(code => explain(new VaultError(code, 'internal detail', { version: 3, file: 'bank.csv' }), 'snapshot'));
  eq(new Set(sentences).size, codes.length, 'two failures share a sentence');
  for (const sentence of sentences) ok(sentence.length > 20 && !/internal detail|undefined|\[object|Error/.test(sentence), sentence);
  ok(/does not open/.test(explain(new VaultError('wrong-passphrase', ''), 'vault')));
  ok(/format 3/.test(explain(new VaultError('newer', '', { version: 3 }), 'snapshot')));
  ok(/bank\.csv/.test(explain(new VaultError('unreadable', '', { file: 'bank.csv' }), 'vault')));
  ok(/damaged or incomplete/.test(explain(new VaultError('damaged', ''), 'snapshot')));
  // anything that is not a VaultError is reported as what it is, without a stack
  ok(/could not be finished.*boom/.test(explain(new Error('boom'), 'vault')));
});

test('words: a restore says whether it is the saved ledger, and says so loudly when it is not', () => {
  const saved = { rows: 379, checksum: 'aaaabbbbccccdddd', totals: { rowsRead: 460, loaded: 379, duplicates: 68, quarantined: 13 } };
  const same = restoredNotice({ matches: true, saved, now: saved }, { files: 3, savedAt: '2026-12-21T10:00:00.000Z' });
  eq(same.tone, 'info');
  ok(/^Restored 3 files\. ✓ 379 rows, checksum aaaabbbbccccdddd: identical to what was saved/.test(same.text), same.text);
  const now = { ...saved, rows: 380, checksum: '1111222233334444' };
  const differs = restoredNotice({ matches: false, saved, now }, { files: 3, savedAt: '2026-12-21T10:00:00.000Z' });
  eq(differs.tone, 'error');
  ok(/^⚠ This is not the ledger that was saved\./.test(differs.text) && /379 rows, checksum aaaabbbbccccdddd/.test(differs.text)
    && /380 rows, checksum 1111222233334444/.test(differs.text), differs.text);
});
