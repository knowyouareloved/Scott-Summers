// The encrypted container: the bytes a saved ledger is made of, in the browser's storage and
// in a `.spendscape` snapshot file alike. This module is the format and the cryptography and
// nothing else: no storage, no DOM, WebCrypto only, so it runs under `npm test` as it does in
// the page. docs/DESIGN.md (section 9) describes the same layout byte by byte and says why.
//
//   passphrase ─PBKDF2-HMAC-SHA-256─► passphrase key ─unwraps─► data key ─AES-256-GCM─► records
//
// The data key is random and encrypts every record. The passphrase key only wraps the data
// key, inside the header, so changing the passphrase rewrites 124 bytes and not the ledger.
// Both keys are non-extractable CryptoKeys: the page can use them and cannot read them, and
// the raw data key is never in a JavaScript value (it is created, wrapped and unwrapped inside
// WebCrypto). The passphrase is turned into bytes, handed to WebCrypto and not kept.
//
// Header, 124 bytes, integers big-endian:
//
//   offset  size  field
//        0     8  magic  89 53 50 4E 44 0D 0A 1A  ("\x89SPND\r\n\x1a")
//        8     2  format version (1)
//       10     1  key derivation (1 = PBKDF2-HMAC-SHA-256)
//       11     1  cipher (1 = AES-256-GCM, 12-byte nonce, 16-byte tag)
//       12     4  PBKDF2 iteration count
//       16    16  salt, random per passphrase
//       32    12  nonce of the wrapped data key
//       44    48  the data key (32 bytes) encrypted under the passphrase key, with its tag;
//                 bytes 0..43 are the additional authenticated data
//       92    32  SHA-256 of bytes 0..91
//
// The last field is not a secret and not a defence: it tells a damaged header from a wrong
// passphrase. Without it both would look the same (the data key fails to unwrap).
//
// A record is nonce (12) ‖ ciphertext ‖ tag (16), encrypted under the data key with the
// record's id (6 bytes) as additional authenticated data, so a record moved to another id
// does not open. Record 0 is the manifest; every other id is random.
//
// A snapshot file is the header, then:
//
//      124     4  record count N
//      128   10N  index, one entry per record: id (6 bytes), length of the record (4 bytes)
//        …        the records, in index order; the first is the manifest (id 0)
//
// and nothing after the last record.

export const FORMAT_VERSION = 1;
/** PBKDF2 rounds for a new header. Stored in the header, so a later version can raise it. */
export const ITERATIONS = 600_000;
/** A header asking for more than this is refused instead of being worked on for minutes. */
export const MAX_ITERATIONS = 10_000_000;
/**
 * A snapshot whose index claims more records than this is refused before its index is read:
 * the file is read before any passphrase is asked for, and an index of four million entries
 * held the page for eight seconds. At 1 MiB a record this is 100 GB.
 */
export const MAX_RECORDS = 100_000;
export const HEADER_BYTES = 124;
export const NONCE_BYTES = 12;
export const TAG_BYTES = 16;
export const MANIFEST_ID = 0;
/** The parts of the header, as [offset, size], for the reader, the docs and the tests. */
export const HEADER_LAYOUT = Object.freeze({
  magic: [0, 8], version: [8, 2], kdf: [10, 1], cipher: [11, 1], iterations: [12, 4],
  salt: [16, 16], keyNonce: [32, 12], wrappedKey: [44, 48], digest: [92, 32],
});
export const SNAPSHOT_INDEX_OFFSET = HEADER_BYTES + 4;
export const INDEX_ENTRY_BYTES = 10;

const MAGIC = Uint8Array.of(0x89, 0x53, 0x50, 0x4e, 0x44, 0x0d, 0x0a, 0x1a);
const KDF_PBKDF2_SHA256 = 1, CIPHER_AES_256_GCM = 1;
const AUTHENTICATED_HEADER_BYTES = 44;   // what the wrapped key is bound to
const DIGEST_OFFSET = 92;
const MAX_RECORD_ID = 2 ** 48 - 1;

/**
 * Every failure this module and its callers report has a code, so the page can say something
 * exact: 'wrong-passphrase', 'damaged', 'newer', 'not-a-snapshot', 'unavailable', and from the
 * vault and its stores 'conflict', 'gone', 'exists', 'full', 'locked', 'unreadable'. One stays inside the
 * vault, which answers it by saving again: 'swept' (store.js).
 */
export class VaultError extends Error {
  constructor(code, message, detail = {}) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
    Object.assign(this, detail);
  }
}

const damaged = what => new VaultError('damaged', `The saved data is damaged: ${what}.`);

/** WebCrypto, or a VaultError that says why it is missing (plain http, a very old browser). */
function subtle() {
  const api = globalThis.crypto?.subtle;
  if (!api) throw new VaultError('unavailable', 'This page cannot encrypt here: WebCrypto is not available.');
  return api;
}

/**
 * @param {number} n
 * @returns {import('./types.js').Bytes}
 */
export function randomBytes(n) {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

/** A random record id, 1 … 2^48 − 1 (0 is the manifest). */
export function newRecordId() {
  for (;;) {
    const [hi, lo] = new Uint32Array(randomBytes(8).buffer);
    const id = (hi & 0xffff) * 2 ** 32 + lo;
    if (id !== MANIFEST_ID) return id;
  }
}

/** @param {Uint8Array} bytes */
const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
/** @param {import('./types.js').Bytes} bytes  @param {readonly number[]} place  [offset, size] in HEADER_LAYOUT */
const field = (bytes, [offset, size]) => bytes.subarray(offset, offset + size);

function writeId(bytes, offset, id) {
  const v = view(bytes);
  v.setUint16(offset, Math.floor(id / 2 ** 32));
  v.setUint32(offset + 2, id % 2 ** 32);
}
function readId(bytes, offset) {
  const v = view(bytes);
  return v.getUint16(offset) * 2 ** 32 + v.getUint32(offset + 2);
}
function idBytes(id) {
  if (!Number.isInteger(id) || id < 0 || id > MAX_RECORD_ID) throw new TypeError(`Not a record id: ${id}`);
  const bytes = new Uint8Array(6);
  writeId(bytes, 0, id);
  return bytes;
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * The key a passphrase gives with a salt and an iteration count. The passphrase is
 * normalised (NFKC) first, so "é" typed as one key on one keyboard and as "e" plus an accent
 * on another is the same passphrase.
 * @param {string} passphrase
 * @param {import('./types.js').Bytes} salt
 * @param {number} iterations
 */
async function passphraseKey(passphrase, salt, iterations) {
  if (typeof passphrase !== 'string' || passphrase === '') throw new TypeError('A passphrase is needed.');
  const typed = new TextEncoder().encode(passphrase.normalize('NFKC'));
  const base = await subtle().importKey('raw', typed, 'PBKDF2', false, ['deriveKey']);
  typed.fill(0);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'],
  );
}

const wrapParams = header => ({
  name: 'AES-GCM',
  iv: field(header, HEADER_LAYOUT.keyNonce),
  additionalData: header.subarray(0, AUTHENTICATED_HEADER_BYTES),
});

/**
 * A header that wraps `dataKey` (which must be extractable) under a passphrase.
 * @param {CryptoKey} dataKey
 * @param {string} passphrase
 * @param {number} iterations
 * @returns {Promise<import('./types.js').Bytes>}
 */
async function headerFor(dataKey, passphrase, iterations) {
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) {
    throw new TypeError(`Not an iteration count: ${iterations}`);
  }
  const header = new Uint8Array(HEADER_BYTES);
  header.set(MAGIC, 0);
  const v = view(header);
  v.setUint16(HEADER_LAYOUT.version[0], FORMAT_VERSION);
  v.setUint8(HEADER_LAYOUT.kdf[0], KDF_PBKDF2_SHA256);
  v.setUint8(HEADER_LAYOUT.cipher[0], CIPHER_AES_256_GCM);
  v.setUint32(HEADER_LAYOUT.iterations[0], iterations);
  header.set(randomBytes(16), HEADER_LAYOUT.salt[0]);
  header.set(randomBytes(NONCE_BYTES), HEADER_LAYOUT.keyNonce[0]);
  const wrapping = await passphraseKey(passphrase, field(header, HEADER_LAYOUT.salt), iterations);
  const wrapped = await subtle().wrapKey('raw', dataKey, wrapping, wrapParams(header));
  header.set(new Uint8Array(wrapped), HEADER_LAYOUT.wrappedKey[0]);
  const digest = await subtle().digest('SHA-256', header.subarray(0, DIGEST_OFFSET));
  header.set(new Uint8Array(digest), DIGEST_OFFSET);
  return header;
}

/**
 * Check a header's shape and return its public fields. Throws 'not-a-snapshot' when the
 * bytes are something else entirely, 'newer' for a format version this code does not know
 * (checked before anything else in the header is believed: a later format may lay it out
 * differently), and 'damaged' when the header does not match its own digest.
 * @param {import('./types.js').Bytes} bytes
 * @returns {Promise<import('./types.js').HeaderFacts>}
 */
export async function readHeader(bytes) {
  if (!(bytes instanceof Uint8Array)) throw damaged('the header is missing');
  const magic = field(bytes, HEADER_LAYOUT.magic);
  if (bytes.length < MAGIC.length || !sameBytes(magic, MAGIC)) {
    // A file cut off inside its first eight bytes is a damaged snapshot, not a foreign file.
    if (bytes.length > 0 && bytes.length < MAGIC.length && sameBytes(bytes, MAGIC.subarray(0, bytes.length))) {
      throw damaged('it ends inside the header');
    }
    throw new VaultError('not-a-snapshot', 'These bytes are not a Spendscape snapshot.');
  }
  if (bytes.length < HEADER_LAYOUT.version[0] + 2) throw damaged('it ends inside the header');
  const version = view(bytes).getUint16(HEADER_LAYOUT.version[0]);
  if (version > FORMAT_VERSION) {
    throw new VaultError('newer', `Written in format ${version}; this code reads format ${FORMAT_VERSION}.`, { version });
  }
  if (bytes.length < HEADER_BYTES) throw damaged('it ends inside the header');
  const header = bytes.subarray(0, HEADER_BYTES);
  const digest = new Uint8Array(await subtle().digest('SHA-256', header.subarray(0, DIGEST_OFFSET)));
  if (!sameBytes(digest, field(header, HEADER_LAYOUT.digest))) throw damaged('the header does not match its checksum');
  const v = view(header);
  const iterations = v.getUint32(HEADER_LAYOUT.iterations[0]);
  const known = version === FORMAT_VERSION && v.getUint8(HEADER_LAYOUT.kdf[0]) === KDF_PBKDF2_SHA256
    && v.getUint8(HEADER_LAYOUT.cipher[0]) === CIPHER_AES_256_GCM;
  if (!known || iterations < 1 || iterations > MAX_ITERATIONS) throw damaged('the header names settings that do not exist');
  return { version, iterations, salt: field(header, HEADER_LAYOUT.salt) };
}

/**
 * A new random data key and the header that wraps it under `passphrase`.
 * Returns { header, key }; `key` is the non-extractable data key, ready for sealRecord.
 * @param {string} passphrase
 * @param {{ iterations?: number }} [options]
 * @returns {Promise<{ header: import('./types.js').Bytes, key: CryptoKey }>}
 */
export async function createHeader(passphrase, { iterations = ITERATIONS } = {}) {
  /** @type {KeyUsage[]} */
  const usages = ['encrypt', 'decrypt'];
  // Extractable for the length of this function only: WebCrypto can wrap no other kind.
  const fresh = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, usages);
  const header = await headerFor(fresh, passphrase, iterations);
  return { header, key: await unwrap(header, passphrase, false) };
}

/**
 * @param {import('./types.js').Bytes} header
 * @param {string} passphrase
 * @param {boolean} extractable
 * @returns {Promise<CryptoKey>}
 */
async function unwrap(header, passphrase, extractable) {
  const { iterations, salt } = await readHeader(header);
  const wrapping = await passphraseKey(passphrase, salt, iterations);
  try {
    return await subtle().unwrapKey(
      'raw', field(header, HEADER_LAYOUT.wrappedKey), wrapping, wrapParams(header),
      { name: 'AES-GCM' }, extractable, ['encrypt', 'decrypt'],
    );
  } catch {
    // The header matched its digest, so it is as it was written: the passphrase is not the one.
    throw new VaultError('wrong-passphrase', 'That passphrase does not open this.');
  }
}

/** The data key of a header, given its passphrase. Throws 'wrong-passphrase'. */
export const openHeader = (header, passphrase) => unwrap(header, passphrase, false);

/**
 * The same data key under another passphrase: a new header with a new salt. `current` must
 * open the old header (throws 'wrong-passphrase'). No record changes.
 * @param {import('./types.js').Bytes} header
 * @param {string} current
 * @param {string} next
 * @param {{ iterations?: number }} [options]
 * @returns {Promise<import('./types.js').Bytes>}
 */
export async function rewrapHeader(header, current, next, { iterations = ITERATIONS } = {}) {
  return headerFor(await unwrap(header, current, true), next, iterations);
}

/**
 * Encrypt one record: nonce ‖ ciphertext ‖ tag, bound to its id. A fresh nonce every time.
 * @param {CryptoKey} key
 * @param {number} id
 * @param {import('./types.js').Bytes} plaintext
 * @returns {Promise<import('./types.js').Bytes>}
 */
export async function sealRecord(key, id, plaintext) {
  const nonce = randomBytes(NONCE_BYTES);
  const params = { name: 'AES-GCM', iv: nonce, additionalData: idBytes(id) };
  const sealed = new Uint8Array(await subtle().encrypt(params, key, plaintext));
  const record = new Uint8Array(NONCE_BYTES + sealed.length);
  record.set(nonce, 0);
  record.set(sealed, NONCE_BYTES);
  return record;
}

/**
 * Decrypt one record. Anything but the bytes sealRecord wrote for this id is 'damaged'.
 * @param {CryptoKey} key
 * @param {number} id
 * @param {import('./types.js').Bytes | undefined} record
 * @returns {Promise<import('./types.js').Bytes>}
 */
export async function openRecord(key, id, record) {
  if (!(record instanceof Uint8Array) || record.length < NONCE_BYTES + TAG_BYTES) throw damaged('a record is missing or cut short');
  const params = { name: 'AES-GCM', iv: record.subarray(0, NONCE_BYTES), additionalData: idBytes(id) };
  try {
    return new Uint8Array(await subtle().decrypt(params, key, record.subarray(NONCE_BYTES)));
  } catch {
    throw damaged('a record does not decrypt');
  }
}

/**
 * The parts of a snapshot file, for `new Blob(parts)`: the header, the index and the records
 * as they are (already encrypted). `records` is [{ id, bytes }], manifest first.
 * @param {import('./types.js').Bytes} header
 * @param {{ id: number, bytes: import('./types.js').Bytes }[]} records
 * @returns {import('./types.js').Bytes[]}
 */
export function snapshotParts(header, records) {
  if (records[0]?.id !== MANIFEST_ID) throw new TypeError('The manifest must be the first record.');
  const index = new Uint8Array(4 + INDEX_ENTRY_BYTES * records.length);
  view(index).setUint32(0, records.length);
  records.forEach(({ id, bytes }, k) => {
    writeId(index, 4 + INDEX_ENTRY_BYTES * k, id);
    view(index).setUint32(4 + INDEX_ENTRY_BYTES * k + 6, bytes.length);
  });
  return [header, index, ...records.map(record => record.bytes)];
}

const bytesOf = async (blob, from, to) => new Uint8Array(await blob.slice(from, to).arrayBuffer());

/**
 * Read a snapshot file's header and index without reading its records. Returns
 * { header, ids, record(id) }: `record` reads one record's bytes from the file when asked.
 * The structure is checked to the byte: a file that is cut short, has bytes left over, or
 * whose index does not add up is 'damaged'.
 * @param {Blob} blob
 * @returns {Promise<import('./types.js').SnapshotIndex>}
 */
export async function readSnapshot(blob) {
  const head = await bytesOf(blob, 0, SNAPSHOT_INDEX_OFFSET);
  await readHeader(head);
  if (head.length < SNAPSHOT_INDEX_OFFSET) throw damaged('it ends after the header');
  const count = view(head).getUint32(HEADER_BYTES);
  const indexEnd = SNAPSHOT_INDEX_OFFSET + INDEX_ENTRY_BYTES * count;
  if (count < 1 || indexEnd > blob.size) throw damaged('it is shorter than its index says');
  if (count > MAX_RECORDS) throw damaged('its index names more records than any ledger has');
  const index = await bytesOf(blob, SNAPSHOT_INDEX_OFFSET, indexEnd);
  const places = new Map();
  let offset = indexEnd;
  for (let k = 0; k < count; k++) {
    const id = readId(index, INDEX_ENTRY_BYTES * k);
    const length = view(index).getUint32(INDEX_ENTRY_BYTES * k + 6);
    if (places.has(id) || length < NONCE_BYTES + TAG_BYTES) throw damaged('its index is not valid');
    places.set(id, [offset, offset + length]);
    offset += length;
  }
  if (readId(index, 0) !== MANIFEST_ID) throw damaged('its first record is not the manifest');
  if (offset !== blob.size) {
    throw damaged(offset > blob.size ? 'it is cut short' : 'it has bytes after its last record');
  }
  return {
    header: head.subarray(0, HEADER_BYTES),
    ids: [...places.keys()],
    record: async id => (places.has(id) ? bytesOf(blob, ...places.get(id)) : undefined),
  };
}
