// A file's bytes → its text.
//
// Bank exports are not all UTF-8. Many European banks still write Windows-1252 (one byte per
// character: "é" is E9, "€" is 80), and a spreadsheet's "Unicode text" is UTF-16. Read as
// UTF-8, which is what File.text() does, every such "é" and "€" becomes U+FFFD: a "Débit"
// header is then not found, and "4,50 €" is not an amount. So the bytes are looked at first:
//
//   a byte order mark            decides: UTF-8, UTF-16 little-endian or big-endian
//   every second byte is zero    UTF-16 without a mark (Latin text in UTF-16 looks like that)
//   valid UTF-8                  UTF-8; plain ASCII is this case
//   otherwise                    Windows-1252, unless more of the file's non-ASCII bytes are
//                                well-formed UTF-8 than not: then it is UTF-8 that was damaged,
//                                and the damaged bytes become U+FFFD as before
//
// Windows-1252 is a guess (the bytes cannot say which single-byte encoding they are), and it
// is the right one for Western European exports; a Central European or Cyrillic one would
// show wrong letters in its descriptions and still load its dates and amounts. Whatever was
// not read as plain UTF-8 or by a mark is said on the file's receipt (encodingNote).
// Nothing here throws, whatever the bytes are.

/** @typedef {'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252'} Encoding */
/**
 * @typedef {object} Decoded
 * @property {string} text
 * @property {Encoding} encoding
 * @property {boolean} marked     a byte order mark said so
 * @property {number} malformed   bytes that are not valid UTF-8, in a file read as UTF-8
 */

// How much of the file is looked at to tell UTF-16 without a mark from everything else.
const SNIFF_BYTES = 4096;

/**
 * Bytes at even and at odd positions of the head of the file that are zero. Text in a Latin
 * script written as UTF-16 has a zero in every second byte, and nothing else does.
 * @param {Uint8Array} bytes
 * @returns {Encoding | null}
 */
function utf16WithoutMark(bytes) {
  const n = Math.min(bytes.length, SNIFF_BYTES) & ~1;
  if (n < 4 || bytes.length % 2 !== 0) return null;
  let even = 0, odd = 0;
  for (let i = 0; i < n; i += 2) {
    if (bytes[i] === 0) even++;
    if (bytes[i + 1] === 0) odd++;
  }
  const pairs = n / 2;
  if (odd * 10 >= pairs * 9 && even * 10 <= pairs) return 'utf-16le';
  if (even * 10 >= pairs * 9 && odd * 10 <= pairs) return 'utf-16be';
  return null;
}

/**
 * Count the non-ASCII bytes that are part of a well-formed UTF-8 sequence, and those that
 * are not (the Unicode standard's table of well-formed byte sequences).
 * @param {Uint8Array} bytes
 * @returns {{ wellFormed: number, malformed: number }}
 */
export function utf8Census(bytes) {
  let wellFormed = 0, malformed = 0;
  const n = bytes.length;
  for (let i = 0; i < n;) {
    const lead = bytes[i];
    if (lead < 0x80) { i++; continue; }
    let length = 0, low = 0x80, high = 0xbf;
    if (lead >= 0xc2 && lead <= 0xdf) length = 2;
    else if (lead >= 0xe0 && lead <= 0xef) { length = 3; if (lead === 0xe0) low = 0xa0; else if (lead === 0xed) high = 0x9f; }
    else if (lead >= 0xf0 && lead <= 0xf4) { length = 4; if (lead === 0xf0) low = 0x90; else if (lead === 0xf4) high = 0x8f; }
    let ok = length > 0 && i + length <= n && bytes[i + 1] >= low && bytes[i + 1] <= high;
    for (let k = 2; ok && k < length; k++) ok = bytes[i + k] >= 0x80 && bytes[i + k] <= 0xbf;
    if (ok) { wellFormed += length; i += length; } else { malformed++; i++; }
  }
  return { wellFormed, malformed };
}

// Windows-1252 differs from Latin-1 in 80 to 9F. The five bytes it leaves undefined are
// decoded as the control characters of the same number, as browsers do.
const CP1252_HIGH = '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f'
  + '\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';

/** @param {Uint8Array} bytes */
function decodeWindows1252(bytes) {
  // Written out, because a JavaScript engine built without the full encoding tables (a
  // small-ICU Node) has no TextDecoder for it; the answer is the same where there is one.
  const parts = [];
  const STEP = 8192;
  const codes = new Uint16Array(STEP);
  for (let from = 0; from < bytes.length; from += STEP) {
    const to = Math.min(bytes.length, from + STEP);
    for (let i = from; i < to; i++) {
      const b = bytes[i];
      codes[i - from] = b >= 0x80 && b <= 0x9f ? CP1252_HIGH.charCodeAt(b - 0x80) : b;
    }
    parts.push(String.fromCharCode(...codes.subarray(0, to - from)));
  }
  return parts.join('');
}

/** @param {Uint8Array} bytes  @param {boolean} littleEndian */
function decodeUtf16(bytes, littleEndian) {
  // Code units as they are: a lone surrogate stays one, as it would in a JavaScript string
  // read from anywhere else, and an odd last byte is dropped.
  const units = bytes.length >> 1, parts = [];
  const STEP = 8192;
  const codes = new Uint16Array(STEP);
  for (let from = 0; from < units; from += STEP) {
    const to = Math.min(units, from + STEP);
    for (let u = from; u < to; u++) {
      const a = bytes[2 * u], b = bytes[2 * u + 1];
      codes[u - from] = littleEndian ? a | (b << 8) : (a << 8) | b;
    }
    parts.push(String.fromCharCode(...codes.subarray(0, to - from)));
  }
  return parts.join('');
}

/**
 * The text of a file's bytes, and how it was read. A byte order mark is not part of the text.
 * @param {Uint8Array} bytes
 * @returns {Decoded}
 */
export function decodeBytes(bytes) {
  const n = bytes.length;
  if (n >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const body = bytes.subarray(3);
    return { text: new TextDecoder('utf-8').decode(body), encoding: 'utf-8', marked: true, malformed: utf8Census(body).malformed };
  }
  if (n >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: decodeUtf16(bytes.subarray(2), true), encoding: 'utf-16le', marked: true, malformed: 0 };
  }
  if (n >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: decodeUtf16(bytes.subarray(2), false), encoding: 'utf-16be', marked: true, malformed: 0 };
  }
  const wide = utf16WithoutMark(bytes);
  if (wide) return { text: decodeUtf16(bytes, wide === 'utf-16le'), encoding: wide, marked: false, malformed: 0 };
  try {
    // the usual case, and the fast one: the platform's decoder says the bytes are valid
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), encoding: 'utf-8', marked: false, malformed: 0 };
  } catch {
    const { wellFormed, malformed } = utf8Census(bytes);
    if (wellFormed > malformed) {
      return { text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), encoding: 'utf-8', marked: false, malformed };
    }
    return { text: decodeWindows1252(bytes), encoding: 'windows-1252', marked: false, malformed: 0 };
  }
}

/**
 * What a file's receipt says about how its bytes were read, or '' when there is nothing to
 * say (UTF-8, or an encoding the file named itself with a mark).
 * @param {Pick<Decoded, 'encoding' | 'marked' | 'malformed'> | null | undefined} decoded
 */
export function encodingNote(decoded) {
  if (!decoded) return '';
  const { encoding, marked, malformed } = decoded;
  if (encoding === 'windows-1252') {
    return 'the file is not UTF-8 and was read as Windows-1252 (Western European): check the accented letters in its descriptions';
  }
  if (encoding !== 'utf-8' && !marked) return `read as ${encoding === 'utf-16le' ? 'UTF-16' : 'UTF-16 (big-endian)'}: every second byte of the file is zero`;
  if (encoding === 'utf-8' && malformed > 0) {
    return `${malformed === 1 ? '1 byte of the file is' : `${malformed} bytes of the file are`} not valid UTF-8 and ${malformed === 1 ? 'is' : 'are'} shown as \ufffd`;
  }
  return '';
}

const UNREADABLE = 'The browser could not read it. It may be a folder, or have been moved, changed or deleted since it was chosen.';

/**
 * What the engine is given for one imported file. A File or Blob is read and decoded here;
 * anything else ({ name, text } already) is handed back as it is. A file the browser cannot read
 * (a dropped folder, a file deleted since) comes back without a text and with the reason, so that
 * it gets its line on the receipt and the files beside it still load.
 * @param {any} file
 * @returns {Promise<{ name: string, text?: string, unreadable?: string, decoded?: Pick<Decoded, 'encoding' | 'marked' | 'malformed'> }>}
 */
export async function readInput(file) {
  if (typeof file?.arrayBuffer === 'function') {
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return { name: file.name, unreadable: UNREADABLE }; }
    const { text, encoding, marked, malformed } = decodeBytes(bytes);
    return { name: file.name, text, decoded: { encoding, marked, malformed } };
  }
  if (typeof file?.text === 'function') return { name: file.name, text: await file.text() };
  return file;
}
