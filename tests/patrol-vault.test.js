// The vault under attack: what two tabs, a tab closed at the worst moment, a full disk and a
// crafted file can do to a kept ledger. tests/vault.test.js pins the format and the ordinary
// life of a vault; every test here started as a way to lose or misreport something.
//
// Like that suite it runs against the in-memory store, with few key derivation rounds.
import { test, eq, ok } from './harness.js';
import { VaultError, HEADER_BYTES, INDEX_ENTRY_BYTES, MAX_RECORDS, createHeader, readSnapshot } from '../src/vault/container.js';
import { memoryStore, idbStore } from '../src/vault/store.js';
import { createVault, writeSnapshot, openSnapshot } from '../src/vault/vault.js';
import { explain, passphraseProblem, savedWhen } from '../src/vault/words.js';

const PASS = 'correct horse battery staple';
const FAST = { iterations: 1, chunkBytes: 64 };   // a few hundred bytes are several records

const OPS = ['meta', 'ids', 'get', 'put', 'commit', 'discard', 'erase'];   // what a store can be asked

async function codeOf(promise) {
  try { await promise; return 'resolved'; } catch (error) { return error instanceof VaultError ? error.code : `${error?.name}: ${error?.message}`; }
}

/** A state to save: the files named, each several records long. `id` marks the state. */
function stateOf(id, names, settings = { currency: 'EUR', overrides: { netflix: 'Travel' }, learning: true }) {
  return {
    ledger: { rows: names.length, checksum: String(id), totals: { rowsRead: names.length, loaded: names.length, duplicates: 0, quarantined: 0 } },
    settings,
    imports: names.map(name => ({ name, blob: new Blob([`${name} `.repeat(40)]) })),
  };
}

/** Open a store with nothing but the passphrase and read every file: { id, names, settings }. */
async function reopen(store, passphrase = PASS) {
  const saved = await createVault(store, FAST).unlock(passphrase);
  for (const import_ of saved.imports) {
    eq(await (await import_.file()).text(), `${import_.name} `.repeat(40), import_.name);
  }
  return { id: saved.ledger?.checksum, names: saved.imports.map(i => i.name), settings: saved.settings };
}

/** Numbers from a seed (mulberry32), so that a failure can be run again. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// ---------- two tabs ----------

/** The stores to run a two-tab test against: memory, and IndexedDB where there is one. */
const stores = () => [
  ['memory', memoryStore()],
  ...(globalThis.indexedDB ? [['IndexedDB', idbStore({ name: `patrol-${Math.random().toString(36).slice(2)}` })]] : []),
];

test('two tabs: unlocking in one while the other saves does not delete what is being saved', async () => {
  for (const [kind, store] of stores()) {
    const first = createVault(store, FAST);
    await first.create(PASS, stateOf('one', ['march.csv']));
    // Stop the first tab's save after its records are written and before the commit that names them.
    let release;
    const { commit } = store;
    const written = new Promise(reached => {
      store.commit = async change => {
        store.commit = commit;
        await new Promise(resolve => { release = resolve; reached(); });
        return commit(change);
      };
    });
    const save = first.save(stateOf('two', ['march.csv', 'april.csv']));
    await written;
    eq((await createVault(store, FAST).unlock(PASS)).ledger.checksum, 'one', `${kind}: the second tab opens the last save`);
    release();
    eq(await codeOf(save), 'resolved', `${kind}: the first tab's save`);
    eq(await reopen(store).then(r => [r.id, r.names]), ['two', ['march.csv', 'april.csv']], `${kind}: what is kept afterwards`);
    await store.erase();
  }
});

test('two tabs: a save committed while the other tab unlocks is not taken for the leftovers of a dead one', async () => {
  // The other tab commits after each of the reads an unlock makes: header, manifest, list of records.
  for (const op of ['meta', 'get', 'ids']) {
    for (const [kind, store] of stores()) {
      const first = createVault(store, FAST);
      await first.create(PASS, stateOf('one', ['march.csv', 'may.csv']));
      const original = store[op];
      store[op] = async (...args) => {
        store[op] = original;
        const answer = await original(...args);
        await first.save(stateOf('two', ['march.csv', 'april.csv']));   // adds a file and drops one
        return answer;
      };
      const second = createVault(store, FAST);
      const opened = await second.unlock(PASS);
      eq([opened.ledger.checksum, opened.imports.map(i => i.name)], ['two', ['march.csv', 'april.csv']], `${kind}, after ${op}: opened`);
      eq(await second.check(), 'same', `${kind}, after ${op}: the second tab knows which save it read`);
      eq((await reopen(store)).names, ['march.csv', 'april.csv'], `${kind}, after ${op}: kept`);
      await store.erase();
    }
  }
});

test('two tabs: a file deleted by the other tab while this one reads is "changed" or "gone", never "damaged"', async () => {
  // "Damaged" would be answered with the advice to erase a ledger that is perfectly well.
  const store = memoryStore();
  const first = createVault(store, FAST);
  await first.create(PASS, stateOf('one', ['march.csv']));
  const opened = await createVault(store, FAST).unlock(PASS);
  await first.save(stateOf('two', ['april.csv']));
  eq(await codeOf(opened.imports[0].file()), 'conflict');
  const again = await createVault(store, FAST).unlock(PASS);
  await first.erase();
  eq(await codeOf(again.imports[0].file()), 'gone');
});

test('a kept record that has gone missing is written again by a save that needs another attempt', async () => {
  const store = memoryStore();
  const vault = createVault(store, FAST);
  const state = stateOf('one', ['march.csv']);
  await vault.create(PASS, state);
  await store.discard((await store.ids()).filter(id => id !== 0).slice(0, 1));
  eq(await codeOf(createVault(store, FAST).unlock(PASS)), 'damaged');
  await vault.save({ ...state, ledger: { ...state.ledger, checksum: 'two' } });
  eq((await reopen(store)).id, 'two');
});

test('two tabs: 150 random races of save, unlock, passphrase change, erase and create leave a ledger that opens', async () => {
  const seed = 20261223;
  const next = random(seed);
  const pick = list => list[Math.floor(next() * list.length)];
  const NAMES = ['march.csv', 'april.csv', 'may.csv', 'june.csv'];
  let serial = 0;
  const tally = {};
  for (let round = 0; round < 150; round++) {
    const store = memoryStore();
    // Every store call waits its random turn, so the two tabs' steps interleave.
    const slow = () => Object.fromEntries(OPS.map(op => [op, async (...args) => {
      for (let turns = Math.floor(next() * 4); turns > 0; turns--) await new Promise(resolve => { setTimeout(resolve, 0); });
      return store[op](...args);
    }]));
    const tabs = [0, 1].map(() => createVault(slow(), FAST));
    await tabs[0].create(PASS, stateOf(`s${++serial}`, [pick(NAMES)]));
    await tabs[1].unlock(PASS);
    const passphrases = [PASS];
    const act = async tab => {
      const what = pick(['save', 'save', 'save', 'unlock', 'unlock', 'change', 'erase', 'create']);
      const state = stateOf(`s${++serial}`, NAMES.filter(() => next() < 0.6));
      const code = await codeOf({
        save: () => tabs[tab].save(state),
        unlock: () => tabs[tab].unlock(passphrases.at(-1)),
        change: () => {
          const to = `passphrase ${++serial}`;
          passphrases.push(to);
          return tabs[tab].changePassphrase(passphrases.at(-2), to);
        },
        erase: () => (next() < 0.3 ? tabs[tab].erase() : Promise.resolve()),
        create: () => tabs[tab].create(PASS, state),
      }[what]());
      (tally[what] ??= {})[code] = (tally[what][code] ?? 0) + 1;
      ok(!/damaged|swept|Error/.test(code), `seed ${seed}, round ${round}: ${what} in tab ${tab} ended as ${code}`);
    };
    for (let step = 0; step < 3; step++) await Promise.all([act(0), act(1)]);
    if (!await store.meta()) continue;
    let kept = null;
    for (const passphrase of passphrases.reverse()) {
      const code = await codeOf(reopen(store, passphrase).then(found => { kept = found; }));
      ok(code === 'resolved' || code === 'wrong-passphrase', `seed ${seed}, round ${round}: reopening ended as ${code}`);
      if (kept) break;
    }
    ok(kept, `seed ${seed}, round ${round}: no passphrase opens it`);
  }
  ok(tally.save.resolved > 100 && tally.unlock.resolved > 60, `too little happened: ${JSON.stringify(tally)}`);
});

test('one tab: a passphrase changed while a save runs is not mistaken for another tab', async () => {
  const store = memoryStore();
  const { commit } = store;
  store.commit = async change => { await new Promise(resolve => { setTimeout(resolve, 5); }); return commit(change); };
  const vault = createVault(store, FAST);
  await vault.create(PASS, stateOf('one', ['march.csv']));
  for (const [k, order] of ['save first', 'change first'].entries()) {
    const work = [() => vault.save(stateOf(`two ${k}`, ['april.csv'])), () => vault.changePassphrase(k ? 'passphrase 0' : PASS, `passphrase ${k}`)];
    if (k) work.reverse();
    eq(await Promise.all(work.map(start => codeOf(start()))), ['resolved', 'resolved'], order);
    eq((await reopen(store, `passphrase ${k}`)).id, `two ${k}`, order);
  }
});

test('one tab: a save asked for in the instant another one ends is saved, not only promised', async () => {
  const store = memoryStore();
  const { commit } = store;
  const vault = createVault(store, FAST);
  await vault.create(PASS, stateOf('one', ['march.csv']));
  for (let steps = 0; steps < 40; steps++) {
    let late;
    store.commit = async change => {
      store.commit = commit;
      const tag = await commit(change);
      // Ask again a given number of promise steps after the commit: some fall between "nothing
      // more to save" and "no save is running".
      late = (async () => { for (let i = 0; i < steps; i++) await null; await vault.save(stateOf(`late ${steps}`, ['march.csv'])); })();
      return tag;
    };
    await vault.save(stateOf('early', ['march.csv']));
    await late;
    eq((await reopen(store)).id, `late ${steps}`);
  }
});

// ---------- interrupted at every step ----------

/** `store`, except that its call number `at` (from 0) goes wrong as `how` says. */
function failingAt(store, at, how) {
  let calls = 0, stop;
  const stopped = new Promise(resolve => { stop = () => { resolve('interrupted'); return new Promise(() => {}); }; });
  const failing = {};
  for (const op of OPS) {
    failing[op] = async (...args) => {
      const mine = calls++;
      if (how === 'full' && mine === at && (op === 'put' || op === 'commit')) throw new VaultError('full', 'no room');
      if (how === 'closed before' && mine >= at) return stop();   // the tab is gone: nothing answers
      const answer = await store[op](...args);
      if (how === 'closed after' && mine >= at) return stop();
      return answer;
    };
  }
  return { failing, stopped, reached: () => calls > at };
}

test('a tab closed, or a disk full, at any step of create, save, passphrase change and erase leaves the old ledger or the new one', async () => {
  const old = stateOf('old', ['march.csv', 'may.csv']), fresh = stateOf('new', ['march.csv', 'april.csv', 'june.csv']);
  let cases = 0;
  for (const how of ['closed before', 'closed after', 'full']) {
    for (const what of ['create', 'save', 'change', 'erase']) {
      for (let at = 0; ; at++) {
        const store = memoryStore();
        let live = store;   // undisturbed until the operation itself starts
        const vault = createVault(Object.fromEntries(OPS.map(op => [op, (...args) => live[op](...args)])), FAST);
        if (what !== 'create') {
          await createVault(store, FAST).create(PASS, old);
          await vault.unlock(PASS);
        }
        const { failing, stopped, reached } = failingAt(store, at, how);
        live = failing;
        const code = await Promise.race([stopped, codeOf({
          create: () => vault.create(PASS, fresh),
          save: () => vault.save(fresh),
          change: () => vault.changePassphrase(PASS, 'another passphrase'),
          erase: () => vault.erase(),
        }[what]())]);
        const where = `${what}, ${how} at call ${at} (${code})`;
        if (await store.meta()) {
          const found = await reopen(store).catch(error => (error.code === 'wrong-passphrase' ? reopen(store, 'another passphrase') : Promise.reject(new Error(`${where}: ${error.message}`))));
          const allowed = { create: [undefined, 'new'], save: ['old', 'new'], change: ['old'], erase: ['old'] }[what];
          ok(allowed.includes(found.id), `${where}: found ${found.id}`);
          eq(found.settings, fresh.settings, `${where}: the settings`);
          if (code === 'full') eq(found.id, 'old', where);
        } else {
          ok(what === 'create' || what === 'erase', `${where}: nothing is left`);
        }
        cases++;
        if (!reached()) break;
      }
    }
  }
  ok(cases > 60, `${cases} cases`);
});

test('a kept ledger whose first save never finished opens, empty, with the settings that were there before', async () => {
  const store = memoryStore();
  const { put } = store;
  store.put = () => new Promise(() => {});   // the tab is closed while the first file is written
  createVault(store, FAST).create(PASS, stateOf('one', ['march.csv'])).catch(() => {});
  while (!await store.meta()) await new Promise(resolve => { setTimeout(resolve, 1); });
  store.put = put;
  const found = await reopen(store);
  eq(found, { id: undefined, names: [], settings: { currency: 'EUR', overrides: { netflix: 'Travel' }, learning: true } });
});

// ---------- passphrases ----------

test('a new passphrase is counted in the characters a person sees', () => {
  for (const short of ['\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}', '\u{1F600}'.repeat(5), '\u{1F44D}\u{1F3FD}'.repeat(5), 'e\u0301'.repeat(5), 'a\u200Bb\u200Bc\u200Bd\u200Be\u200B!']) {
    ok(/at least 10 characters/.test(passphraseProblem(short, short)), `${JSON.stringify(short)} (${short.length} code units) was accepted`);
  }
  for (const enough of ['abcdefghij', '\u{1F600}'.repeat(10), 'n\u0303'.repeat(10), 'four quiet lamps']) {
    eq(passphraseProblem(enough, enough), '', JSON.stringify(enough));
  }
});

test('a new passphrase may not start or end with a space, and one of nothing but spaces is none', () => {
  for (const bad of ['four quiet lamps ', ' four quiet lamps', 'four quiet lamps\u00A0', ' '.repeat(12), '\u3000'.repeat(12)]) {
    ok(/starts or ends with a space/.test(passphraseProblem(bad, bad)), JSON.stringify(bad));
  }
  ok(/spaces at the ends/.test(explain(new VaultError('wrong-passphrase', ''))), 'the refusal of a wrong one names spaces');
});

test('the two entries of a new passphrase are compared as the key is derived from them', async () => {
  const composed = 'contrase\u00f1a caf\u00e9', decomposed = 'contrasen\u0303a cafe\u0301';
  eq(passphraseProblem(composed, decomposed), '');
  ok(/not the same/.test(passphraseProblem(composed, 'contrasena cafe')));
  // made on a Mac, opened on a phone: with a vault and with a snapshot file, both ways round
  for (const [made, typed] of [[composed, decomposed], [decomposed, composed]]) {
    const store = memoryStore();
    await createVault(store, FAST).create(made, stateOf('one', ['march.csv']));
    eq((await reopen(store, typed)).id, 'one');
    eq((await openSnapshot(await writeSnapshot(made, stateOf('one', ['march.csv']), FAST), typed)).imports.length, 1);
  }
});

// ---------- crafted files ----------

test('a snapshot that claims more records than any ledger has is refused before its index is read', async () => {
  const { header } = await createHeader(PASS, FAST);
  const count = MAX_RECORDS + 1;
  const index = new Uint8Array(4 + INDEX_ENTRY_BYTES * count);
  new DataView(index.buffer).setUint32(0, count);
  const blob = new Blob([header, index]);
  const reads = [];
  const { slice } = blob;
  blob.slice = (from, to) => { reads.push(to - from); return slice.call(blob, from, to); };
  eq(await codeOf(readSnapshot(blob)), 'damaged');
  eq(reads, [HEADER_BYTES + 4], 'only the header and the count were read');
});

test('a store that fails while a file is saved is reported as itself, not as a file that cannot be read', async () => {
  // "Import that file again" is no help when it is the browser's storage that refuses.
  const store = memoryStore();
  const vault = createVault(store, FAST);
  await vault.create(PASS, stateOf('one', ['march.csv']));
  store.put = async () => { throw new Error('the connection was closed'); };
  eq(await codeOf(vault.save(stateOf('two', ['april.csv']))), 'Error: the connection was closed');
  const unreadable = { size: 5, slice: () => ({ arrayBuffer: () => Promise.reject(new Error('NotReadableError')) }) };
  const state = stateOf('three', ['may.csv']);
  eq(await codeOf(vault.save({ ...state, imports: [{ name: 'may.csv', blob: unreadable }] })), 'unreadable');
});

test('words: a save of today is given by its time, any other by its date too', () => {
  const now = new Date(2026, 11, 23, 9, 30);
  eq(savedWhen(new Date(2026, 11, 23, 8, 5), now, 'en-US').replace(/\s/g, ' '), '8:05 AM');
  ok(/^Dec 22, 2026/.test(savedWhen(new Date(2026, 11, 22, 23, 59), now, 'en-US')), 'yesterday');
  ok(/2025/.test(savedWhen(new Date(2025, 11, 23, 8, 5), now, 'en-US')), 'the same day a year ago');
});
