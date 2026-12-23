// Where a vault's bytes are kept. The vault (vault.js) only ever sees this small interface,
// so its logic runs against memory under `npm test`, against IndexedDB in the page and
// against a snapshot file when one is opened:
//
//   meta()            → { header, tag } or null when nothing is saved here
//   ids()             → the ids of the records present (0 is the manifest)
//   get(id)           → one record's bytes, or undefined
//   put(id, bytes)    → write one data record; it means nothing until a commit names it
//   commit(change)    → atomically: check that nobody else committed since `change.expect`
//                       (a tag from meta() or an earlier commit; null = "nothing is saved yet")
//                       and that every record in change.names is present, then write
//                       change.header and change.manifest if given and delete change.remove.
//                       Returns the new tag. Throws 'conflict', 'gone', 'exists', 'swept'.
//   discard(ids, expect) → delete records no manifest names (what an interrupted save left);
//                       with `expect`, only if nobody committed since that tag
//   erase()           → delete everything
//
// Nothing here encrypts or decrypts. What a store holds is what container.js produced: the
// header, the records, and a random tag that changes on every commit (how two tabs notice
// each other). Those are the only things that reach the disk.
import { VaultError, MANIFEST_ID, readSnapshot, snapshotParts, randomBytes } from './container.js';

const newTag = () => Array.from(randomBytes(8), b => b.toString(16).padStart(2, '0')).join('');

const conflict = () => new VaultError('conflict', 'The saved ledger was changed somewhere else since this tab last read it.');
const gone = () => new VaultError('gone', 'Nothing is saved here any more.');
const exists = () => new VaultError('exists', 'A ledger is already saved here.');

const swept = () => new VaultError('swept', 'Another tab cleared away part of this save before it was finished.');

/** Throw unless `found` (the tag in storage, or undefined) is what the caller last saw. */
function checkTag(expect, found) {
  if (expect === null) { if (found !== undefined) throw exists(); return; }
  if (found === undefined) throw gone();
  if (found !== expect) throw conflict();
}

/**
 * A store in memory: the reference implementation the tests run against, and the place a
 * snapshot is assembled before it becomes a file. `limit` (bytes) makes it refuse writes the
 * way a full disk does.
 * @param {{ limit?: number }} [options]
 * @returns {import('./types.js').Store}
 */
export function memoryStore({ limit = Infinity } = {}) {
  /** @type {import('./types.js').Bytes | null} */
  let header = null;
  /** @type {string | undefined} */
  let tag;
  const records = new Map();
  const used = () => [...records.values()].reduce((sum, bytes) => sum + bytes.length, 0);
  const full = () => new VaultError('full', 'There is no room left to save this.');
  return {
    async meta() { return header ? { header, tag: /** @type {string} */ (tag) } : null; },   // a header is never stored without a tag
    async ids() { return [...records.keys()]; },
    async get(id) { return records.get(id); },
    async put(id, bytes) {
      if (used() + bytes.length > limit) throw full();
      records.set(id, bytes);
    },
    async commit({ expect, header: nextHeader, manifest, names = [], remove = [] }) {
      checkTag(expect, tag);
      if (names.some(id => !records.has(id))) throw swept();
      const freed = remove.reduce((sum, id) => sum + (records.get(id)?.length ?? 0), 0) + (records.get(MANIFEST_ID)?.length ?? 0);
      if (manifest && used() - freed + manifest.length > limit) throw full();
      if (nextHeader) header = nextHeader;
      if (manifest) records.set(MANIFEST_ID, manifest);
      for (const id of remove) records.delete(id);
      return (tag = newTag());
    },
    async discard(ids, expect) {
      if (expect !== undefined && expect !== tag) return;
      for (const id of ids) records.delete(id);
    },
    async erase() { header = null; tag = undefined; records.clear(); },
  };
}

/**
 * The bytes of a store as a snapshot file: `new Blob(await snapshotOf(store, order))`.
 * `order` lists the data record ids in the order the manifest names them.
 * @param {import('./types.js').Store} store
 * @param {number[]} order
 */
export async function snapshotOf(store, order) {
  const meta = await store.meta();
  if (!meta) throw gone();
  const records = [];
  for (const id of [MANIFEST_ID, ...order]) records.push({ id, bytes: await store.get(id) });
  return snapshotParts(meta.header, records);
}

/**
 * A snapshot file as a read-only store. Its records are read from the file when asked for.
 * @param {Blob} blob
 * @returns {Promise<import('./types.js').Store>}
 */
export async function snapshotStore(blob) {
  const { header, ids, record } = await readSnapshot(blob);
  const readOnly = async () => { throw new TypeError('A snapshot file is read-only.'); };
  return {
    readOnly: true,
    async meta() { return { header, tag: 'snapshot' }; },
    async ids() { return ids; },
    get: record,
    put: readOnly, commit: readOnly, discard: readOnly, erase: readOnly,
  };
}

// ---------- IndexedDB ----------

export const VAULT_DB = 'spendscape-vault';
const RECORDS = 'records';

/** A request's result as a promise. */
const done = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** What went wrong in IndexedDB, as a VaultError: a full disk is its own case. */
function storageError(error) {
  if (error instanceof VaultError) return error;
  if (error?.name === 'QuotaExceededError') return new VaultError('full', 'There is no room left on this device to save this.');
  return new VaultError('unavailable', `This browser would not store the data (${error?.message ?? error?.name ?? 'no reason given'}).`);
}

/**
 * The vault in IndexedDB: one database, one object store, keys 'header', 'tag' and the
 * record ids. A connection is opened per operation and closed after it, so another tab is
 * never kept waiting on this one.
 * @param {{ name?: string, indexedDB?: IDBFactory }} [options]
 * @returns {import('./types.js').Store}
 */
export function idbStore({ name = VAULT_DB, indexedDB = globalThis.indexedDB } = {}) {
  /**
   * Open the database. With create = false a database that does not exist is not created and
   * the answer is null: that is how the page can ask "is a ledger kept here?" on every visit
   * and leave nothing behind. Where the browser can list its databases the list is asked,
   * which touches no storage at all. Where it cannot (Firefox before 126), the database is
   * opened and the upgrade that would create it is aborted; that creates no database, but
   * the browser may set up its empty storage area for the site.
   */
  async function open(create) {
    if (!indexedDB) throw new VaultError('unavailable', 'This browser has no IndexedDB here.');
    if (!create && typeof indexedDB.databases === 'function') {
      let listed;
      try { listed = await indexedDB.databases(); } catch (error) { throw storageError(error); }
      if (!listed.some(db => db.name === name)) return null;
    }
    return new Promise((resolve, reject) => {
      let request, absent = false;
      try { request = indexedDB.open(name, 1); } catch (error) { return reject(storageError(error)); }
      request.onupgradeneeded = () => {
        if (create) request.result.createObjectStore(RECORDS);
        else { absent = true; request.transaction.abort(); }
      };
      request.onblocked = () => {};   // another tab is closing its connection; success follows
      request.onerror = event => {
        event.preventDefault();
        if (absent) resolve(null); else reject(storageError(request.error));
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
    });
  }

  /** Run `work(objectStore)` in one transaction; resolves with its value once it has committed. */
  async function transact(mode, create, work, whenAbsent) {
    const db = await open(create);
    if (!db) return whenAbsent();
    try {
      return await new Promise((resolve, reject) => {
        let tx;
        try { tx = db.transaction(RECORDS, mode); } catch (error) { return reject(storageError(error)); }
        let value, failure = null;
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(storageError(failure ?? tx.error));
        // Work may throw before its first await, as put() does when the connection has been closed.
        (async () => work(tx.objectStore(RECORDS)))().then(
          result => { value = result; },
          error => { failure = error; try { tx.abort(); } catch { /* it already has */ } },
        );
      });
    } finally {
      db.close();
    }
  }

  return {
    meta: () => transact('readonly', false, async records => {
      const [header, tag] = await Promise.all([done(records.get('header')), done(records.get('tag'))]);
      return header ? { header, tag } : null;
    }, () => null),

    ids: () => transact('readonly', false, async records => (
      (await done(records.getAllKeys())).filter(key => typeof key === 'number')
    ), () => []),

    get: id => transact('readonly', false, records => done(records.get(id)), () => undefined),

    put: (id, bytes) => transact('readwrite', false, records => done(records.put(bytes, id)), () => { throw gone(); }),

    commit: ({ expect, header, manifest, names = [], remove = [] }) => transact('readwrite', expect === null, async records => {
      checkTag(expect, await done(records.get('tag')));
      if (names.length) {
        const present = new Set(await done(records.getAllKeys()));
        if (names.some(id => !present.has(id))) throw swept();
      }
      const tag = newTag();
      if (header) records.put(header, 'header');
      if (manifest) records.put(manifest, MANIFEST_ID);
      for (const id of remove) records.delete(id);
      records.put(tag, 'tag');
      return tag;
    }, () => { throw gone(); }),

    discard: (ids, expect) => transact('readwrite', false, async records => {
      if (expect !== undefined && expect !== await done(records.get('tag'))) return;
      for (const id of ids) records.delete(id);
    }, () => {}),

    /** Empty the object store, then delete the database itself, so not even its name is left. */
    async erase() {
      await transact('readwrite', false, records => { records.clear(); }, () => {});
      if (!indexedDB) return;
      await /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(storageError(request.error));
        request.onblocked = () => {};   // every connection closes on versionchange; success follows
      }));
    },
  };
}
