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
//   mostly valid UTF-8           UTF-8 that was damaged; the damaged bytes become U+FFFD
//   words of Japanese            Shift-JIS, what Japanese banks and card companies write
//   otherwise                    Windows-1252
//
// Windows-1252 is a guess (the bytes cannot say which single-byte encoding they are), and it
// is the right one for Western European exports; a Central European or Cyrillic one would
// show wrong letters in its descriptions and still load its dates and amounts. It is also the
// guess that loses nothing: every byte has a character of its own, so two descriptions that
// differ stay two, where U+FFFD would make them one and de-duplicate their rows. Whatever was
// not read as plain UTF-8 or by a mark is said on the file's receipt (encodingNote).
// Nothing here throws, whatever the bytes are.

/** @typedef {'utf-8' | 'utf-16le' | 'utf-16be' | 'shift_jis' | 'windows-1252'} Encoding */
/**
 * @typedef {object} Decoded
 * @property {string} text
 * @property {Encoding} encoding
 * @property {boolean} marked     a byte order mark said so
 * @property {number} malformed   bytes that are not valid UTF-8, in a file read as UTF-8
 * @property {true} [doubtful]    read as Windows-1252 for want of a better guess: it does not look like it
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

/**
 * Is this Shift-JIS? Valid in it is not enough: "Crédito" and "McDonald’s" in Windows-1252 are
 * too, with an accented letter and the one after it read as one Japanese character. Japanese
 * is written in runs of such characters, and the common ones all start with a byte from 81 to
 * 9F, which Western text has only for a quote, a dash or a euro sign here and there. So most
 * two-byte characters must be of that kind and stand next to another, and three must stand in
 * a row somewhere ("ÉPÉE" as an old Macintosh wrote it is two in a row). A file with nothing but
 * half-width katakana does not pass: its bytes are Western capitals just as well.
 * @param {Uint8Array} bytes
 */
function looksShiftJis(bytes) {
  let twoByte = 0, inRuns = 0, run = 0, longest = 0;
  const n = bytes.length;
  for (let i = 0; i < n; i++) {
    const lead = bytes[i];
    const starts = (lead >= 0x81 && lead <= 0x9f) || (lead >= 0xe0 && lead <= 0xfc);
    if (!starts) {
      if (lead === 0x80 || lead === 0xa0 || lead > 0xfc) return false;
      run = 0;
      continue;
    }
    const trail = i + 1 < n ? bytes[++i] : 0;
    if (trail < 0x40 || trail === 0x7f || trail > 0xfc) return false;
    twoByte++;
    if (lead <= 0x9f) { run++; inRuns += run === 1 ? 0 : run === 2 ? 2 : 1; } else run = 0;
    if (run > longest) longest = run;
  }
  return longest >= 3 && inRuns * 4 >= twoByte * 3;
}

/** The text of a Shift-JIS file, or null if it is not one (or the platform has no decoder for it).
 * @param {Uint8Array} bytes */
function decodeShiftJis(bytes) {
  if (!looksShiftJis(bytes)) return null;
  try { return new TextDecoder('shift_jis', { fatal: true }).decode(bytes); } catch { return null; }
}

/**
 * Signs that a file read as Windows-1252 is something else: a byte that encoding does not
 * have, or four letters in a row beyond ASCII, which no Western language writes.
 * @param {Uint8Array} bytes
 */
function doubtfulWindows1252(bytes) {
  let run = 0;
  for (const b of bytes) {
    if (b === 0x81 || b === 0x8d || b === 0x8f || b === 0x90 || b === 0x9d) return true;
    run = b > 0xa0 ? run + 1 : 0;
    if (run === 4) return true;
  }
  return false;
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
    // Twice as many, because a well-formed sequence is two bytes or more, and pairs of bytes in
    // another encoding are now and then well-formed by chance.
    if (wellFormed > 2 * malformed) {
      return { text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), encoding: 'utf-8', marked: false, malformed };
    }
    const japanese = decodeShiftJis(bytes);
    if (japanese !== null) return { text: japanese, encoding: 'shift_jis', marked: false, malformed: 0 };
    /** @type {Decoded} */
    const guess = { text: decodeWindows1252(bytes), encoding: 'windows-1252', marked: false, malformed: 0 };
    if (doubtfulWindows1252(bytes)) guess.doubtful = true;
    return guess;
  }
}

/**
 * What a file's receipt says about how its bytes were read, or '' when there is nothing to
 * say (UTF-8, or an encoding the file named itself with a mark).
 * @param {Omit<Decoded, 'text'> | null | undefined} decoded
 */
export function encodingNote(decoded) {
  if (!decoded) return '';
  const { encoding, marked, malformed, doubtful } = decoded;
  if (encoding === 'shift_jis') return 'the file is not UTF-8 and was read as Shift-JIS (Japanese)';
  if (doubtful) {
    return 'the file is not UTF-8 and was read as Windows-1252 (Western European), but it looks like another encoding: '
      + 'the letters in its descriptions are probably wrong. Saved as UTF-8 it is read correctly';
  }
  if (encoding === 'windows-1252') {
    return 'the file is not UTF-8 and was read as Windows-1252 (Western European): check the accented letters in its descriptions';
  }
  if (encoding !== 'utf-8' && !marked) return `read as ${encoding === 'utf-16le' ? 'UTF-16' : 'UTF-16 (big-endian)'}: every second byte of the file is zero`;
  if (encoding === 'utf-8' && malformed > 0) {
    return `${malformed === 1 ? '1 byte of the file is' : `${malformed} bytes of the file are`} not valid UTF-8 and ${malformed === 1 ? 'is' : 'are'} shown as \ufffd`;
  }
  return '';
}

const UNREADABLE = 'The file could not be read. It may be a folder, or have been moved, changed or deleted since it was chosen.';

// What people have instead of a CSV, by its first bytes. Read as text, such a file would be
// refused with a line of its binary content for a header.
const NOT_TEXT = [
  { start: [0x50, 0x4b, 0x03, 0x04], what: 'This is not a CSV file but a spreadsheet or a ZIP archive. Open it in Excel, Numbers or LibreOffice and save it as CSV' },
  { start: [0xd0, 0xcf, 0x11, 0xe0], what: 'This is not a CSV file but an old Excel or Office file. Open it in Excel, Numbers or LibreOffice and save it as CSV' },
  { start: [0x25, 0x50, 0x44, 0x46], what: 'This is a PDF, and only CSV files can be read. Look for a CSV export at your bank' },
];

/**
 * What the engine is given for one imported file. A File or Blob is read and decoded here;
 * anything else ({ name, text } already) is handed back as it is. A file the browser cannot read
 * (a dropped folder, a file deleted since), and one that is a spreadsheet or a PDF, comes back without a text and with the reason, so that
 * it gets its line on the receipt and the files beside it still load.
 * @param {any} file
 * @returns {Promise<{ name: string, text?: string, unreadable?: string, decoded?: Omit<Decoded, 'text'> }>}
 */
export async function readInput(file) {
  if (typeof file?.arrayBuffer === 'function') {
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return { name: file.name, unreadable: UNREADABLE }; }
    const other = NOT_TEXT.find(({ start }) => start.every((byte, i) => bytes[i] === byte));
    if (other) return { name: file.name, unreadable: `${other.what}.` };
    const { text, ...decoded } = decodeBytes(bytes);
    return { name: file.name, text, decoded };
  }
  if (typeof file?.text === 'function') return { name: file.name, text: await file.text() };
  return file;
}
