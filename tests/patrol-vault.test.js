// The vault under attack: what two tabs, a tab closed at the worst moment, a full disk and a
// crafted file can do to a kept ledger. tests/vault.test.js pins the format and the ordinary
// life of a vault; every test here started as a way to lose or misreport something.
//
// Like that suite it runs against the in-memory store, with few key derivation rounds.
import { test, eq, ok } from './harness.js';
import { VaultError } from '../src/vault/container.js';
import { memoryStore, idbStore } from '../src/vault/store.js';
import { createVault } from '../src/vault/vault.js';

const PASS = 'correct horse battery staple';
const FAST = { iterations: 1, chunkBytes: 64 };   // a few hundred bytes are several records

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
    const slow = () => Object.fromEntries(['meta', 'ids', 'get', 'put', 'commit', 'discard', 'erase'].map(op => [op, async (...args) => {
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
