// Ledger: every accepted row of every imported file, as one columnar table.
//
// Three properties make re-imports and overlapping exports safe:
//   - Multiset de-dup. A row's key is (day, cents, description). If a key appears k1 times in
//     the ledger and k2 times in a new file, the ledger ends up with max(k1, k2) copies: two
//     identical coffees on one day survive, a second import of the same export adds nothing.
//   - Canonical order by content only: day, then description, then cents. Which file a row
//     came from never affects where it sits, so import order cannot change any result.
//   - An order-preserving dictionary: ledger.dict is sorted, so comparing two description
//     codes is the same as comparing the strings. That makes the merge a plain numeric
//     two-pointer pass and makes the columns themselves identical for any import order.
//     (The price: codes are renumbered when a merge adds descriptions. Nothing may cache them.)
//
// mergeFile never mutates its input; it returns a new ledger and a receipt whose counts
// always balance: rowsRead === loaded + duplicates + quarantined.
import { dayOfIso } from './calendar.js';

const FNV_PRIME = 0x01000193, MURMUR_PRIME = 0x5bd1e995;

/**
 * @returns {import('./types.js').Ledger}
 */
export function emptyLedger() {
  return {
    n: 0,
    day: new Int32Array(0), cents: new Float64Array(0), desc: new Uint32Array(0),
    dict: [],
    src: new Uint32Array(0), line: new Uint32Array(0),
    files: [], quarantine: [], quarantineKeys: new Set(),
    checksum: '',
  };
}

const byString = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Merge the sorted ledger dictionary with a file's dictionary. Returns the new sorted
 *  dictionary and, for both inputs, old code → new code. Linear after sorting the file's. */
function mergeDicts(ledgerDict, fileDict) {
  const order = Array.from(fileDict, (_, i) => i).sort((a, b) => byString(fileDict[a], fileDict[b]));
  const dict = [], fromLedger = new Uint32Array(ledgerDict.length), fromFile = new Uint32Array(fileDict.length);
  let i = 0, j = 0;
  while (i < ledgerDict.length || j < order.length) {
    const a = i < ledgerDict.length ? ledgerDict[i] : null, b = j < order.length ? fileDict[order[j]] : null;
    const cmp = a === null ? 1 : b === null ? -1 : byString(a, b);
    if (cmp <= 0) fromLedger[i++] = dict.length;
    if (cmp >= 0) fromFile[order[j++]] = dict.length;
    dict.push(cmp <= 0 ? a : b);
  }
  return { dict, fromLedger, fromFile };
}

/** Row indices of a file in canonical order (day, description code, cents), ties in line order. */
function canonicalOrder(n, day, code, cents) {
  const compare = (a, b) => day[a] - day[b] || code[a] - code[b] || cents[a] - cents[b];
  const order = new Uint32Array(n);
  let sorted = true;
  for (let i = 0; i < n; i++) {
    order[i] = i;
    if (sorted && i > 0 && compare(i, i - 1) < 0) sorted = false;
  }
  // rows arrive in line order, so "a - b" as the last key keeps identical rows in line order
  if (!sorted) order.sort((a, b) => compare(a, b) || a - b);
  return order;
}

/**
 * A 64-bit hash of a string as two 32-bit lanes with different multipliers (FNV-1a, and a
 * Murmur-style mix seeded with the length). Not cryptographic: it tells contents apart, it
 * does not resist someone constructing a collision.
 * @param {string} text
 * @returns {[number, number]}
 */
export function textHash(text) {
  let a = 0x811c9dc5, b = 0x9747b28c ^ text.length;
  for (let k = 0; k < text.length; k++) {
    const unit = text.charCodeAt(k);
    a = Math.imul(a ^ unit, FNV_PRIME);
    b = Math.imul(b ^ unit, MURMUR_PRIME); b ^= b >>> 15;
  }
  return [a, b];
}

const hex8 = lane => (lane >>> 0).toString(16).padStart(8, '0');

/**
 * Hex checksum of the canonical content: (day, cents, description text) of every row in
 * order, plus the row count. Lineage is not included. Two lanes again; every step is a
 * bijection of the lane's state, so changing a single value (one cent, one day, one
 * character) always changes the result.
 */
function contentChecksum(n, day, cents, desc, dict) {
  if (n === 0) return '';
  const textA = new Uint32Array(dict.length), textB = new Uint32Array(dict.length);
  for (let code = 0; code < dict.length; code++) [textA[code], textB[code]] = textHash(dict[code]);
  let a = 0x811c9dc5, b = 0x2545f491;
  for (let i = 0; i < n; i++) {
    // cents as two 32-bit halves: |cents| can exceed 2^32
    const low = cents[i] % 4294967296 | 0, high = Math.floor(cents[i] / 4294967296) | 0;
    a = Math.imul(a ^ day[i], FNV_PRIME);
    a = Math.imul(a ^ low, FNV_PRIME);
    a = Math.imul(a ^ high, FNV_PRIME);
    a = Math.imul(a ^ textA[desc[i]], FNV_PRIME);
    b = Math.imul(b ^ textB[desc[i]], MURMUR_PRIME); b ^= b >>> 13;
    b = Math.imul(b ^ low, MURMUR_PRIME);
    b = Math.imul(b ^ high, MURMUR_PRIME);
    b = Math.imul(b ^ day[i], MURMUR_PRIME);
  }
  a = Math.imul(a ^ n, FNV_PRIME); b = Math.imul(b ^ n, MURMUR_PRIME);
  return hex8(a) + hex8(b);
}

/**
 * Merge one parsed file (a FileResult from ingest.js) into the ledger. `identity` says
 * which file this is across imports (the engine passes an id of the content); it defaults to
 * the name, so two merges of a file with one name count as the same file imported twice.
 * Returns { ledger, receipt }: a new ledger, and what happened to every row of the file.
 * @param {import('./types.js').Ledger} ledger
 * @param {import('./types.js').FileResult} file
 * @param {string} [identity]
 * @returns {{ ledger: import('./types.js').Ledger, receipt: import('./types.js').Receipt }}
 */
export function mergeFile(ledger, file, identity = file.name) {
  const fileIndex = ledger.files.length;
  const { dict, fromLedger, fromFile } = mergeDicts(ledger.dict, file.dict);

  // the file's rows, recoded into the merged dictionary and put in canonical order
  const m = file.n, fCode = new Uint32Array(m);
  for (let j = 0; j < m; j++) fCode[j] = fromFile[file.desc[j]];
  const order = canonicalOrder(m, file.day, fCode, file.cents);

  // two-pointer merge. Equal keys pair up one to one (those file rows are duplicates);
  // whatever is left over on either side is kept, which is exactly max(k1, k2) copies.
  const n1 = ledger.n, cap = n1 + m;
  const day = new Int32Array(cap), cents = new Float64Array(cap), desc = new Uint32Array(cap);
  const src = new Uint32Array(cap), line = new Uint32Array(cap);
  let i = 0, j = 0, n = 0, duplicates = 0;
  while (i < n1 || j < m) {
    let cmp;
    if (i === n1) cmp = 1;
    else if (j === m) cmp = -1;
    else {
      const r = order[j];
      cmp = ledger.day[i] - file.day[r] || fromLedger[ledger.desc[i]] - fCode[r] || ledger.cents[i] - file.cents[r];
    }
    if (cmp <= 0) {
      day[n] = ledger.day[i]; cents[n] = ledger.cents[i]; desc[n] = fromLedger[ledger.desc[i]];
      src[n] = ledger.src[i]; line[n] = ledger.line[i];
      i++; n++;
      if (cmp === 0) { j++; duplicates++; }
    } else {
      const r = order[j++];
      day[n] = file.day[r]; cents[n] = file.cents[r]; desc[n] = fCode[r];
      src[n] = fileIndex; line[n] = file.line[r];
      n++;
    }
  }
  const fit = arr => (n === cap ? arr : arr.slice(0, n));   // drop the space reserved for duplicates

  const receipt = {
    file: fileIndex, name: file.name, size: file.bytes,
    rowsRead: file.rowsRead, loaded: m - duplicates, duplicates, quarantined: file.quarantined.length,
    format: file.format,
  };
  // The quarantine is a set, like the ledger: importing the same file again must not list
  // its rejected rows twice. (The receipt still counts them: they were read again.) A row is
  // the same row when it is the same line of the same file with the same verdict.
  let quarantine = ledger.quarantine, quarantineKeys = ledger.quarantineKeys;
  const fresh = [];
  for (const q of file.quarantined) {
    const key = `${identity}\u0000${q.line}\u0000${q.reason}\u0000${q.raw}`;
    if (quarantineKeys.has(key)) continue;
    if (!fresh.length) quarantineKeys = new Set(quarantineKeys);
    quarantineKeys.add(key);
    fresh.push({ file: fileIndex, fileName: file.name, line: q.line, raw: q.raw, reason: q.reason, detail: q.detail });
  }
  if (fresh.length) quarantine = quarantine.concat(fresh);
  const merged = {
    n,
    day: fit(day), cents: fit(cents), desc: fit(desc),
    dict,
    src: fit(src), line: fit(line),
    files: [...ledger.files, receipt],
    quarantine, quarantineKeys,
    checksum: '',
  };
  merged.checksum = contentChecksum(n, merged.day, merged.cents, merged.desc, dict);
  return { ledger: merged, receipt };
}

/**
 * What mergeFile returns for a file the ledger has merged before, under the same identity and
 * read the same way, without doing the merge: every row is a duplicate (the ledger holds at
 * least as many copies of each as the file does), every rejected row is listed already, and
 * the only thing that grows is the list of receipts. The columns are shared, not copied.
 * @param {import('./types.js').Ledger} ledger
 * @param {import('./types.js').FileResult} file
 * @returns {{ ledger: import('./types.js').Ledger, receipt: import('./types.js').Receipt }}
 */
export function repeatFile(ledger, file) {
  const receipt = {
    file: ledger.files.length, name: file.name, size: file.bytes,
    rowsRead: file.rowsRead, loaded: 0, duplicates: file.n, quarantined: file.quarantined.length,
    format: file.format,
  };
  return { ledger: { ...ledger, files: [...ledger.files, receipt] }, receipt };
}

/** v1 row objects ({ date: 'YYYY-MM-DD', description, amount }) → a ledger with one synthetic
 * @param {{ date: string, description: string, amount: number }[]} txs
 * @param {string} [name]
 * @returns {import('./types.js').Ledger}
 *  file. For tests and benchmarks; "line" is the row's position as if under a header row. */
export function ledgerFromTransactions(txs, name = 'transactions') {
  const n = txs.length;
  const day = new Int32Array(n), cents = new Float64Array(n), desc = new Uint32Array(n), line = new Uint32Array(n);
  const codes = new Map(), dict = [];
  for (let i = 0; i < n; i++) {
    const t = txs[i], date = t.date;
    day[i] = dayOfIso(date);
    cents[i] = Math.round(t.amount * 100);
    let code = codes.get(t.description);
    if (code === undefined) { code = dict.length; codes.set(t.description, code); dict.push(t.description); }
    desc[i] = code; line[i] = i + 2;
  }
  /** @type {import('./types.js').FileResult} */
  const file = {
    name, bytes: 0, rowsRead: n, n, day, cents, desc, dict, line, quarantined: [],
    format: {
      delimiter: ',', dateOrder: 'ymd', decimal: '.', layout: 'amount', headers: ['date', 'description', 'amount'],
      dateOrderDecided: true, decimalDecided: true, notes: [],
    },
  };
  return mergeFile(emptyLedger(), file).ledger;
}
