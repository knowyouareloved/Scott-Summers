// The vault's data shapes, as JSDoc types. Like src/engine/types.js, nothing here runs and the
// page never downloads it; it is read by `npm run typecheck` and by people. The bytes of the
// container itself are documented in docs/DESIGN.md and at the top of container.js.
export {};

/** @typedef {Uint8Array<ArrayBuffer>} Bytes   bytes in memory of their own, as WebCrypto wants them */

/**
 * What a header says before any passphrase is tried (container.js readHeader).
 * @typedef {object} HeaderFacts
 * @property {number} version
 * @property {number} iterations   PBKDF2 rounds
 * @property {Bytes} salt
 */

/**
 * The parts of a snapshot file that are read without reading its records (container.js readSnapshot).
 * @typedef {object} SnapshotIndex
 * @property {Bytes} header
 * @property {number[]} ids                       record ids in file order, the manifest (0) first
 * @property {(id: number) => Promise<Bytes | undefined>} record   reads one record from the file
 */

/**
 * Where a vault's bytes are kept (store.js): memory, IndexedDB, or a snapshot file read in place.
 * @typedef {object} Store
 * @property {() => Promise<{ header: Bytes, tag: string } | null>} meta
 * @property {() => Promise<number[]>} ids
 * @property {(id: number) => Promise<Bytes | undefined>} get
 * @property {(id: number, bytes: Bytes) => Promise<void>} put
 * @property {(change: { expect: string | null, header?: Bytes, manifest?: Bytes, names?: number[], remove?: number[] }) => Promise<string>} commit
 * @property {(ids: number[], expect?: string) => Promise<void>} discard
 * @property {() => Promise<void>} erase
 * @property {boolean} [readOnly]   a snapshot file: nothing may be written or discarded
 */

/**
 * What a manifest records about the ledger that was saved; the replay must rebuild exactly this.
 * @typedef {object} SavedLedger
 * @property {number} rows
 * @property {string} checksum
 * @property {{ rowsRead: number, loaded: number, duplicates: number, quarantined: number }} totals
 */

/** @typedef {{ currency?: string, overrides?: Record<string, string>, learning?: boolean,
 *   companies?: Record<string, { code: string | null, name: string }>, day?: { day: string, lastRow: string }, demo?: string }} SavedSettings */

/**
 * Record 0, decrypted: what the other records are and what they must add up to.
 * @typedef {object} Manifest
 * @property {number} format
 * @property {string} savedAt                                             ISO date and time
 * @property {SavedLedger | null} ledger                                  null only in a vault just created
 * @property {SavedSettings} settings
 * @property {{ digest: string, bytes: number, records: number[] }[]} contents   each distinct file, once
 * @property {{ name: string, content: number, made?: string, opened?: string }[]} imports                the imports in order, by content index
 */

/**
 * What the page asks the vault to keep.
 * @typedef {object} VaultState
 * @property {SavedLedger} ledger
 * @property {SavedSettings} settings
 * @property {{ name: string, blob: Blob, made?: string | null, opened?: string | null }[]} imports
 */

/**
 * What an unlocked vault gives back for the replay.
 * @typedef {object} Restored
 * @property {string} savedAt
 * @property {SavedLedger | null} ledger
 * @property {SavedSettings} settings
 * @property {{ name: string, bytes: number, made?: string, opened?: string, file: () => Promise<Blob> }[]} imports
 */
