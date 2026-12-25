// The vault: a ledger kept encrypted in a store (src/vault/store.js), as its sources.
//
// What is saved is each imported file's bytes and the small settings, never a computed
// number. The engine is deterministic, so the files are the ledger: opening a vault hands the
// files back, the page replays them through the engine, and the checksum the engine arrives
// at is compared with the one saved inside the encrypted manifest (compareLedger below).
// A stored format for the columns would have to be migrated with every engine change; the
// files only have to be read again.
//
// Records (container.js says how each is encrypted):
//   record 0, the manifest, JSON:
//     { format, savedAt, ledger: { rows, checksum, totals },
//       settings: { currency, overrides, learning, companies, day, demo },   companies absent: none; learning absent (older saves): on;
//                                                                       demo 'tokyo': the files are the Tokyo demo, the rest is the visitor's own
//       contents: [{ digest, bytes, records: [id, …] }],     one per distinct file content
//       imports:  [{ name, content, made, opened }] }        the files in import order; the day of the file's own date and
//                                                            the day it was first opened, left out where unknown
//   every other record: one chunk (at most CHUNK_BYTES) of one content's bytes.
// A content's digest is the SHA-256 of its chunks' SHA-256 digests. A file imported twice, or
// under two names, is stored once. Record ids are random and never
// reused, and a data record is written once and never changed, so the only record that is
// ever replaced is the manifest, in the same atomic commit that drops the records it stopped
// naming. A save that dies half-way leaves unnamed records, which the next unlock deletes.
// To that unlock, what another tab is in the middle of saving looks the same. So a commit goes
// through only if every record it names is still there (if not, the save writes them again), and
// an unlock deletes nothing once another tab has committed.
import {
  VaultError, MANIFEST_ID, ITERATIONS, createHeader, openHeader, rewrapHeader, sealRecord, openRecord, newRecordId,
} from './container.js';
import { memoryStore, snapshotOf, snapshotStore } from './store.js';

export const MANIFEST_FORMAT = 2;
/**
 * The format a manifest is written in. Format 2 is format 1 with days in it: when each file was made
 * and first opened, and what the person said about it. A version that reads only format 1 would
 * open the rest and drop the days at its next save without a word; the higher number makes it say
 * that a newer version saved this, and touch nothing. Without a day the lower one is written.
 */
const formatOf = ({ settings, imports }) => (settings?.day || imports.some(i => i.made || i.opened) ? 2 : 1);
/**
 * Plaintext bytes per data record. WebCrypto works off the main thread but copies its input
 * on the thread that calls it, so the size of a chunk is the length of a stall: 1 MiB is a
 * millisecond or two (docs/DESIGN.md, section 9, has the measurements).
 */
export const CHUNK_BYTES = 1024 * 1024;
/** How often a save or an unlock starts again because another tab got in its way. */
const TRIES = 5;

/**
 * Let the page run between two chunks: input, painting, timers. Awaiting WebCrypto alone
 * does not do that in Chromium, where a loop of awaited decrypt calls over a 48 MB file ran
 * as one task of 200 to 280 ms. A message to ourselves is a task of its own and is not
 * slowed down the way nested zero-delay timers are.
 */
/** @returns {Promise<void>} */
function pause() {
  if (typeof MessageChannel !== 'function') return new Promise(resolve => setTimeout(resolve, 0));
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); resolve(); };
    port2.postMessage(0);
  });
}

const damaged = what => new VaultError('damaged', `The saved data is damaged: ${what}.`);
const locked = () => new VaultError('locked', 'The vault is locked.');
const changedMeanwhile = () => new VaultError('conflict', 'The saved ledger was changed while it was being read.');
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isCount = value => Number.isInteger(value) && value >= 0;

/** Is this what ledgerFacts writes? The page compares and prints every one of these. */
const areFacts = value => isObject(value) && isCount(value.rows) && typeof value.checksum === 'string' && isObject(value.totals)
  && ['rowsRead', 'loaded', 'duplicates', 'quarantined'].every(k => isCount(value.totals[k]));

/**
 * The manifest a decrypted record 0 holds, or a 'damaged' error if it is not one.
 * @param {Uint8Array} bytes
 * @returns {import('./types.js').Manifest}
 */
function parseManifest(bytes) {
  let manifest;
  try { manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw damaged('the manifest cannot be read'); }
  if (!isObject(manifest) || !isCount(manifest.format)) throw damaged('the manifest cannot be read');
  if (manifest.format > MANIFEST_FORMAT) {
    throw new VaultError('newer', `Its manifest is format ${manifest.format}; this code reads format ${MANIFEST_FORMAT}.`, { version: manifest.format });
  }
  const { contents, imports, ledger, settings } = manifest;
  // A vault whose first save never finished has settings and nothing else (see create).
  const begun = ledger === null && Array.isArray(contents) && contents.length === 0;
  const sound = Array.isArray(contents) && Array.isArray(imports) && (begun || areFacts(ledger)) && isObject(settings)
    && contents.every(c => isObject(c) && typeof c.digest === 'string' && isCount(c.bytes)
      && Array.isArray(c.records) && c.records.every(id => Number.isInteger(id) && id > MANIFEST_ID))
    && imports.every(i => isObject(i) && typeof i.name === 'string' && isCount(i.content) && i.content < contents.length
      && [i.made, i.opened].every(day => day === undefined || typeof day === 'string'));
  if (!sound) throw damaged('the manifest is not complete');
  return manifest;
}

const recordIds = manifest => manifest.contents.flatMap(content => content.records);

/**
 * Does the ledger the engine rebuilt equal the one that was saved? `saved` is the manifest's
 * `ledger`, `run` the engine's run after the replay. Equal means the same row count, the same
 * content checksum and the same receipt totals (read = loaded + duplicates + quarantined),
 * which also covers the rows the checksum does not: duplicates and quarantined rows.
 * @param {import('./types.js').SavedLedger | null | undefined} saved
 * @param {import('../engine/types.js').Run} run
 */
export function compareLedger(saved, run) {
  const now = ledgerFacts(run);
  const sameTotals = ['rowsRead', 'loaded', 'duplicates', 'quarantined'].every(k => saved?.totals?.[k] === now.totals[k]);
  return { matches: saved?.rows === now.rows && saved?.checksum === now.checksum && sameTotals, saved, now };
}

/**
 * What a manifest records about a ledger, from an engine run.
 * @param {import('../engine/types.js').Run} run
 * @returns {import('./types.js').SavedLedger}
 */
export function ledgerFacts(run) {
  const { rowsRead, loaded, duplicates, quarantined } = run.totals;
  return { rows: run.ledger.rows, checksum: run.ledger.checksum, totals: { rowsRead, loaded, duplicates, quarantined } };
}

/**
 * createVault(store, { iterations, chunkBytes }) → the vault kept in `store`.
 *
 * A `state` is what the page wants saved:
 *   { ledger, settings: { currency, overrides, learning }, imports: [{ name, blob }] }
 * `blob` is the file as the engine was given it (a File, or any Blob). save(state) makes the
 * store hold exactly that: it reads and encrypts only contents it does not hold yet.
 * @param {import('./types.js').Store} store
 * @param {{ iterations?: number, chunkBytes?: number }} [options]
 */
export function createVault(store, { iterations = ITERATIONS, chunkBytes = CHUNK_BYTES } = {}) {
  /** @type {CryptoKey | null} */
  let key = null;        // the data key while unlocked: a non-extractable CryptoKey, in memory only
  /** @type {string | null} */
  let tag = null;        // the store's tag at our last read or commit
  /** @type {import('./types.js').Manifest | null} */
  let manifest = null;   // set whenever `key` is
  const digests = new WeakMap();   // Blob → the digest of its content, so a file is read once
  /** @type {Promise<void> | null} */
  let running = null;
  /** @type {import('./types.js').VaultState | null} */
  let wanted = null;
  /** @type {Promise<unknown>} */
  let turn = Promise.resolve();

  /**
   * Run `work` after everything given to this function before it. Two commits of one tab that
   * overlap would both expect the tag they found, and the second would be told, wrongly, that
   * another tab had saved.
   * @template T
   * @param {() => Promise<T>} work
   * @returns {Promise<T>}
   */
  function inTurn(work) {
    const result = turn.then(work);
    turn = result.catch(() => {});
    return result;
  }

  const forget = () => { key = null; tag = null; manifest = null; wanted = null; };

  /** @param {CryptoKey} under  @param {import('./types.js').Manifest} next */
  async function sealManifest(under, next) {
    return sealRecord(under, MANIFEST_ID, new TextEncoder().encode(JSON.stringify(next)));
  }

  /**
   * Read a blob chunk by chunk, handing each chunk to `each`, and name the content by the
   * SHA-256 of its chunks' SHA-256 digests. Nothing larger than a chunk is ever held or
   * handed to WebCrypto: one digest call over a 48 MB file stalled the page for 130 to 190 ms.
   */
  /**
   * @param {{ name: string, blob: Blob }} file
   * @param {((chunk: import('./types.js').Bytes) => Promise<void>) | null} [each]
   */
  async function readChunks({ name, blob }, each = null) {
    const digests = [];
    for (let offset = 0; offset < blob.size; offset += chunkBytes) {
      // Only a failure to read the file is the file's fault; storage and WebCrypto fail as themselves.
      const chunk = await blob.slice(offset, offset + chunkBytes).arrayBuffer().then(
        buffer => new Uint8Array(buffer),
        () => { throw new VaultError('unreadable', `${name} can no longer be read.`, { file: name }); },
      );
      digests.push(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', chunk)));
      if (each) await each(chunk);
      await pause();
    }
    const all = new Uint8Array(32 * digests.length);
    digests.forEach((digest, k) => all.set(digest, 32 * k));
    return hex(await globalThis.crypto.subtle.digest('SHA-256', all));
  }

  /**
   * Make the store hold `state`. Only the caller's queue (save) may run this.
   * @param {import('./types.js').VaultState} state
   */
  async function sync(state) {
    for (let attempt = 1; ; attempt++) {
      try { return await write(state, attempt > 1); } catch (error) {
        if (error?.code !== 'swept' || attempt === TRIES) throw error;
      }
    }
  }

  /**
   * One attempt at sync(). `again` is true after another tab deleted records of the attempt
   * before: then the store is asked what it still holds instead of believing the manifest.
   * @param {import('./types.js').VaultState} state
   * @param {boolean} again
   */
  async function write(state, again) {
    if (!key || !manifest) throw locked();
    // The key this save started under. lock() or erase() while it runs must end it as
    // 'locked', not as a file that "can no longer be read" or a commit against a forgotten tag.
    const using = key, before = manifest;
    const stillOpen = () => { if (key !== using) throw locked(); };
    const present = again ? new Set(await store.ids()) : null;
    const held = new Map(before.contents
      .filter(content => !present || content.records.every(id => present.has(id)))
      .map(content => [content.digest, content]));
    const contents = [], indexOf = new Map(), imports = [], written = [];
    const known = digest => held.has(digest) || indexOf.has(digest);
    try {
      for (const import_ of state.imports) {
        const { blob } = import_;
        let digest = digests.get(blob);
        /** @type {number[]} */
        const records = [];
        if (digest === undefined || !known(digest)) {
          // Only a content of the same size can be this one again. If there is one, the blob is
          // read once to compare digests before anything is written for it.
          const sameSize = [...held.values(), ...contents].some(content => content.bytes === blob.size);
          if (sameSize) digest = await readChunks(import_);
          if (!sameSize || !known(digest)) {
            digest = await readChunks(import_, async chunk => {
              stillOpen();
              const id = newRecordId();
              written.push(id);
              records.push(id);
              await store.put(id, await sealRecord(using, id, chunk));
            });
          }
          digests.set(blob, digest);
        }
        if (!indexOf.has(digest)) {
          indexOf.set(digest, contents.length);
          contents.push(held.get(digest) ?? { digest, bytes: blob.size, records });
        }
        const { made, opened } = import_;
        imports.push({ name: String(import_.name), content: indexOf.get(digest), ...(made && { made }), ...(opened && { opened }) });
      }
      const next = {
        format: formatOf({ settings: state.settings, imports }), savedAt: new Date().toISOString(),
        ledger: state.ledger, settings: state.settings, contents, imports,
      };
      const keep = new Set(recordIds(next));
      const remove = recordIds(before).filter(id => !keep.has(id));
      const sealed = await sealManifest(using, next);
      stillOpen();
      const committed = await store.commit({ expect: tag, manifest: sealed, names: [...keep], remove });
      if (key === using) { tag = committed; manifest = next; }
    } catch (error) {
      // Nothing was committed: the store still holds the last save. Take back what this one wrote.
      await store.discard(written).catch(() => {});
      if (error?.code === 'gone') forget();
      throw error;
    }
  }

  async function drain() {
    try {
      while (wanted) {
        const state = wanted;
        wanted = null;
        await inTurn(() => sync(state));
      }
    } finally {
      // In the same step as the last look at `wanted`: a save asked for any later starts a new run.
      running = null;
    }
  }

  /**
   * @param {import('./types.js').VaultState} state
   * @returns {Promise<void>}
   */
  function save(state) {
    if (!key) return Promise.reject(locked());
    wanted = state;
    return (running ??= drain());
  }

  /**
   * Something did not open. If the store was committed to since `asOf`, that is why, and the
   * page must not say "damaged" (its advice then is to erase): throw 'conflict' or 'gone'
   * instead of `error`.
   * @returns {Promise<never>}
   */
  async function notMoved(asOf, error) {
    const meta = await store.meta();
    if (!meta) throw new VaultError('gone', 'Nothing is saved here any more.');
    if (meta.tag !== asOf) throw changedMeanwhile();
    throw error;
  }

  /**
   * One reading of the store under a passphrase: the key, the manifest and the tag they were
   * read at. Throws 'conflict' when another tab committed while this one read: the parts may
   * then belong to different saves.
   */
  async function read(passphrase) {
    const meta = await store.meta();
    if (!meta) throw new VaultError('gone', 'Nothing is saved here.');
    const opened = await openHeader(meta.header, passphrase);
    let found, unnamed;
    try {
      found = parseManifest(await openRecord(opened, MANIFEST_ID, await store.get(MANIFEST_ID)));
      const named = new Set(recordIds(found)), present = new Set(await store.ids());
      for (const id of named) if (!present.has(id)) throw damaged('a record the manifest names is missing');
      unnamed = [...present].filter(id => id !== MANIFEST_ID && !named.has(id));
      // A snapshot is exactly its manifest's records. In a vault, leftovers are a save that died.
      if (unnamed.length && store.readOnly) throw damaged('it holds records its manifest does not name');
    } catch (error) {
      return notMoved(meta.tag, error);
    }
    if ((await store.meta())?.tag !== meta.tag) return notMoved(meta.tag, changedMeanwhile());
    if (unnamed.length) await store.discard(unnamed, meta.tag).catch(() => {});
    return { opened, found, at: meta.tag };
  }

  /**
   * What an unlocked vault or an opened snapshot hands back.
   * @returns {import('./types.js').Restored}
   */
  function saved() {
    const blobs = new Map();   // content index → Promise<Blob>, so a content is decrypted once
    // What is handed back belongs to the vault as it is now: its key and its manifest. A later
    // save, lock or erase replaces the vault's own, and file() must not then read a content
    // index against a newer manifest, or find none at all.
    const using = key, held = manifest, asOf = tag;
    if (!using || !held) throw locked();
    /** @param {import('./types.js').Manifest['contents'][number]} content */
    const decrypt = async content => {
      // The blob grows by one chunk at a time, with the page given a turn after each: building
      // it from all chunks at once copies the whole file on the calling thread (50 to 80 ms at 48 MB).
      let blob = new Blob([]), bytes = 0;
      for (const id of content.records) {
        const part = await openRecord(using, id, await store.get(id)).catch(error => notMoved(asOf, error));
        bytes += part.length;
        blob = new Blob([blob, part]);
        await pause();
      }
      if (bytes !== content.bytes) throw damaged('a file is not the size it was saved with');
      return blob;
    };
    const blobOf = index => {
      if (!blobs.has(index)) blobs.set(index, decrypt(held.contents[index]));
      return blobs.get(index);
    };
    return {
      savedAt: held.savedAt,
      ledger: held.ledger,
      settings: held.settings,
      /** The files in the order they were imported; file() decrypts one. */
      imports: held.imports.map(({ name, content, made, opened }) => ({
        name, made, opened,
        bytes: held.contents[content].bytes,
        async file() {
          const file = new File([await blobOf(content)], name, { type: 'text/csv' });
          digests.set(file, held.contents[content].digest);
          return file;
        },
      })),
    };
  }

  return {
    get unlocked() { return key !== null; },

    /** Is anything saved in the store? Leaves no trace when nothing is. */
    async exists() { return (await store.meta()) !== null; },

    /**
     * Start a vault under `passphrase` holding `state`. Throws 'exists' if there is one.
     * The settings are in it from the first commit on: once a vault exists the page deletes
     * the readable copy of them, so a tab closed before the files are in must not lose them.
     */
    async create(passphrase, state) {
      const made = await createHeader(passphrase, { iterations });
      key = made.key;
      manifest = { format: formatOf({ settings: state.settings, imports: [] }), savedAt: new Date().toISOString(), ledger: null, settings: state.settings, contents: [], imports: [] };
      try {
        tag = await store.commit({ expect: null, header: made.header, manifest: await sealManifest(made.key, manifest) });
        await save(state);
      } catch (error) {
        // A vault that could not take its first save is not left behind half-made. One that
        // was here before, or that another tab has saved into since, is not ours to delete.
        if (error?.code !== 'exists' && error?.code !== 'conflict') await store.erase().catch(() => {});
        forget();
        throw error;
      }
    },

    /**
     * Open the vault with its passphrase. Returns the saved state: { savedAt, ledger, settings,
     * imports: [{ name, bytes, file() }] }. Throws 'gone', 'wrong-passphrase', 'damaged', 'newer'.
     */
    async unlock(passphrase) {
      for (let attempt = 1; ; attempt++) {
        try {
          const { opened, found, at } = await read(passphrase);
          key = opened; tag = at; manifest = found;
          break;
        } catch (error) {
          if (error?.code !== 'conflict' || attempt === TRIES) throw error;
        }
      }
      return saved();
    },

    /**
     * Make the store hold `state`. Calls made while a save runs are folded into one: the
     * latest state wins, and every caller's promise settles when the store has caught up.
     * Throws 'locked', 'conflict' (another tab saved first), 'gone' (erased elsewhere),
     * 'full', 'unreadable' (a file's bytes can no longer be read).
     */
    save,

    /** What the unlocked vault holds now, in the shape unlock() returns. Throws 'locked'. */
    contents() {
      if (!key) throw locked();
      return saved();
    },

    /** Forget the key. What is in the store stays; only the passphrase opens it again. */
    lock: forget,

    /** Wrap the same data key under a new passphrase. `current` must be right ('wrong-passphrase'). */
    changePassphrase(current, next) {
      return inTurn(async () => {
        if (!key) throw locked();
        const using = key;
        const meta = await store.meta();
        if (!meta) { forget(); throw new VaultError('gone', 'Nothing is saved here any more.'); }
        const header = await rewrapHeader(meta.header, current, next, { iterations });
        if (key !== using) throw locked();
        const committed = await store.commit({ expect: tag, header });
        if (key === using) tag = committed;
      });
    },

    /** Delete everything in the store and forget the key. A save still running ends first. */
    async erase() {
      forget();
      await inTurn(() => store.erase());
    },

    /** Has the store changed under this vault? 'same', 'changed' (another tab saved) or 'gone'. */
    async check() {
      const meta = await store.meta();
      if (!meta) return 'gone';
      return key && meta.tag !== tag ? 'changed' : 'same';
    },

    /** The store's bytes as the parts of a snapshot file. Needs the vault unlocked (for the order). */
    async snapshot() {
      if (!key || !manifest) throw locked();
      return snapshotOf(store, recordIds(manifest));
    },
  };
}

/**
 * A snapshot file of `state` under `passphrase`: a new container with its own salt and its
 * own data key, assembled in memory. Resolves with a Blob.
 */
export async function writeSnapshot(passphrase, state, options) {
  const vault = createVault(memoryStore(), options);
  await vault.create(passphrase, state);
  return new Blob(await vault.snapshot(), { type: 'application/octet-stream' });
}

/**
 * Open a snapshot file. Resolves like unlock(): { savedAt, ledger, settings, imports }.
 * Throws 'not-a-snapshot', 'newer', 'damaged', 'wrong-passphrase'.
 */
export async function openSnapshot(blob, passphrase) {
  return createVault(await snapshotStore(blob)).unlock(passphrase);
}
