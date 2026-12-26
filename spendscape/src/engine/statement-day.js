// The day a statement was made: how far the ledger really reaches.
//
// A forecast of the month in progress has to know which day it is. The last row does not say: an
// export made on the 14th by somebody who last paid for something on the 11th ends on the 11th, and
// the three quiet days are information (docs/DESIGN.md, section 16, measured what ignoring them
// costs). Nothing in a CSV has to say when it was made, so the day is put together from what does,
// and each source can be wrong in its own way:
//
//   the file's own words   a title line ("Period 01/05/2026 to 31/05/2026") or the file's name. They
//                          may name a day that had not come yet when the file was made.
//   the file's date        its last-modified day. Copying, unzipping and some phones replace it with
//                          a later day, and a browser that does not know it says "now". It is never
//                          earlier than the day the file was made, as long as nobody turned a clock back.
//   the day it was opened  later than all of these. Never used as the answer, only as a limit.
//
// Every one of them is a day the rows do not go beyond, so the EARLIEST that is not before the
// file's last row is the best of them: rows cannot be missing up to a day the file was made after,
// and a monthly statement downloaded in the middle of the next month ends with its month.
// Only a file that reaches the ledger's last row is asked. An older or narrower export knows less than the ledger does.
//
// A claim is believed only if the silence it implies, from the last row to that day, is believable. A day that
// whoever made the export wrote into it, in a title or the name, is taken up to a month after the last row. The file's date
// is taken only as far as this ledger has been silent before: an old file opened today, whose date was lost on the way,
// claims months of silence, and is not believed: then the last row counts, as it did before this
// existed, and the claim is handed on as a question (`asked`) for the page to put to the person.
// What the person says goes before everything, for as long as the ledger ends with the same row.
//
// Pure: no clock, no time zone. The days come in as the caller's calendar saw them.
import { daysFromCivil } from './calendar.js';
import { fold } from './columns.js';
import { MONTH_NAMES, isCalendarDay } from './date-cell.js';

export const STATEMENT = Object.freeze({
  QUIET: 3,         // days without a row that are believed in any ledger: a weekend, a slow bank
  HOLE: 31,         // a longer gap between two rows is a hole between exports, not a quiet stretch; the export's own words are believed as far
  LOOK_BACK: 366,   // days before the last row in which the ledger's own silences are looked for
});

// 2026-06-14, 2026_6_14, 2026年6月14日 · 14-06-2026, 14/6/2026, 06.14.2026 · 20260614 or 14062026, also with a
// time of day right behind it · 14 June 2026, 14 de junio de 2026 · June 14, 2026
const DAYS = new RegExp([
  '(?<!\\d)(?<y1>\\d{4})(?<s1>[-_./ ])(?<m1>\\d{1,2})\\k<s1>(?<d1>\\d{1,2})(?!\\d)',
  '(?<!\\d)(?<y2>\\d{4})\\s?年\\s?(?<m2>\\d{1,2})\\s?月\\s?(?<d2>\\d{1,2})\\s?日',
  '(?<!\\d)(?<a3>\\d{1,2})(?<s3>[-_./ ])(?<b3>\\d{1,2})\\k<s3>(?<y3>\\d{4})(?!\\d)',
  '(?<!\\d)(?<c4>\\d{8})(?=(?:\\d{4}|\\d{6})?(?!\\d))',
  '(?<!\\d)(?<d5>\\d{1,2})[-_., ]+(?:de[_ ]+)?(?<n5>\\p{L}{3,12})[-_., ]+(?:de[_ ]+)?(?<y5>\\d{4})(?!\\d)',
  '(?<!\\p{L})(?<n6>\\p{L}{3,12})[-_., ]+(?<d6>\\d{1,2})[-_., ]+(?<y6>\\d{4})(?!\\d)',
].join('|'), 'gu');

/**
 * The days written in a text: for each date found, the day numbers it can mean. One, or two where
 * "05-06-2026" does not say which part is the month. Dates with a two-digit year are not read: in a
 * file's name "01-02-03" is as likely to be a version.
 * @param {string} text
 * @returns {number[][]}
 */
export function daysWritten(text) {
  const found = [];
  for (const { groups: g } of String(text).matchAll(DAYS)) {
    if (!g) continue;
    /** @type {[number, number, number][]} */
    let readings;
    if (g.y1) readings = [[+g.y1, +g.m1, +g.d1]];
    else if (g.y2) readings = [[+g.y2, +g.m2, +g.d2]];
    else if (g.y3) readings = [[+g.y3, +g.b3, +g.a3], [+g.y3, +g.a3, +g.b3]];
    else if (g.c4) {
      const digits = /** @type {(from: number, to: number) => number} */ ((from, to) => +g.c4.slice(from, to));
      const yearFirst = /** @type {[number, number, number]} */ ([digits(0, 4), digits(4, 6), digits(6, 8)]);
      readings = isCalendarDay(...yearFirst) ? [yearFirst] : [[digits(4, 8), digits(2, 4), digits(0, 2)], [digits(4, 8), digits(0, 2), digits(2, 4)]];
    } else {
      const month = MONTH_NAMES.get(fold(g.n5 ?? g.n6));
      readings = month === undefined ? [] : [[+(g.y5 ?? g.y6), month, +(g.d5 ?? g.d6)]];
    }
    const days = [...new Set(readings.filter(reading => isCalendarDay(...reading)).map(reading => daysFromCivil(...reading)))];
    if (days.length) found.push(days);
  }
  return found;
}

/**
 * What the engine knows about one import.
 * @typedef {object} MadeFile
 * @property {string} name
 * @property {string[]} titles        the lines above its header row
 * @property {number} lastRow         day number of its newest row (-Infinity: it has none)
 * @property {number | null} made     the file's own date, as a day; null when nobody knows it
 * @property {number | null} opened   the day it was first opened here
 */

/** @typedef {{ day: number, source: 'title' | 'name' | 'file', file: string }} Claim */

/**
 * The earliest day one file gives for the end of what it covers, or null when it says nothing.
 * @param {MadeFile} file
 * @returns {Claim | null}
 */
export function claimOf({ name, titles, lastRow, made, opened }) {
  const limit = Math.min(made ?? Infinity, opened ?? Infinity);
  /** @type {Claim | null} */
  let best = null;
  const consider = (day, source) => {
    if (day >= lastRow && day <= limit && (!best || day < best.day)) best = { day, source, file: name };
  };
  const read = (text, source) => {
    for (const days of daysWritten(text)) {
      // "05-06-2026": only if one of the two readings is possible for this file
      const possible = days.filter(day => day >= lastRow && day <= limit);
      if (possible.length === 1) consider(possible[0], source);
    }
  };
  for (const title of titles) read(title, 'title');
  read(name, 'name');
  if (made !== null) consider(Math.min(made, opened ?? made), 'file');
  return best;
}

/** The longest time this ledger has gone without a row, in days, in the year before its last row. */
export function longestSilence(day, n) {
  let longest = /** @type {number} */ (STATEMENT.QUIET);
  for (let i = n - 1; i > 0 && day[n - 1] - day[i - 1] <= STATEMENT.LOOK_BACK; i--) {
    const gap = day[i] - day[i - 1];
    if (gap > longest && gap <= STATEMENT.HOLE) longest = gap;
  }
  return longest;
}

/**
 * How far the ledger reaches, who says so, and what was not believed. Day numbers.
 *   day       the day to count from: at least the last row's
 *   source    'you' | 'title' | 'name' | 'file' | 'row' (nothing better is known: the last row)
 *   file      the name of the file that said it, or null
 *   quiet     the longest silence of this ledger
 *   asked     a claim that was not believed, for the page to ask about, or null
 * null for an empty ledger.
 * @param {{ day: ArrayLike<number>, n: number }} batch
 * @param {MadeFile[]} files
 * @param {{ day: number, lastRow: number } | null} [answer]   what the person said, and the last row it was said of
 */
export function statementDay({ day, n }, files, answer = null) {
  if (!n) return null;
  const lastRow = day[n - 1], quiet = longestSilence(day, n);
  const base = { lastRow, quiet };
  /** @type {Claim | null} */ let believed = null;
  /** @type {Claim | null} */ let asked = null;
  for (const file of files) {
    if (file.lastRow !== lastRow) continue;
    const claim = claimOf(file);
    if (!claim) continue;
    // A later export with the same last row shows that nothing happened until it was made.
    if (claim.day - lastRow <= (claim.source === 'file' ? quiet : STATEMENT.HOLE)) { if (!believed || claim.day > believed.day) believed = claim; }
    else if (!asked || claim.day < asked.day) asked = claim;
  }
  if (answer && answer.lastRow === lastRow && answer.day >= lastRow) return { ...base, day: answer.day, source: 'you', file: null, asked: null };
  if (believed) return { ...base, ...believed, asked: null };
  return { ...base, day: lastRow, source: 'row', file: null, asked };
}
