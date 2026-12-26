// Upstream: which listed company is behind a line of the statement, and what was spent there.
//
//   description ─fold→ text ─find names→ candidates ─judge→ sure | maybe | nothing
//   rows ─by description→ companies, sectors, the part that is asked about, the rest
//
// The company figures come from a snapshot file (data/companies.json, format
// upstream-snapshot@1, made by Tokyo Comps and copied here by tools/sync-companies.mjs).
// The names are this repository's own judgement (company-aliases.js). The engine never
// fetches anything: the page hands the snapshot in, and until it does this module costs nothing.
//
// Matching is done once per distinct description, like categorising, and it is conservative
// in a way that can be read off the result:
//   - a name must stand on its own: "イオン" is not found inside "ライオン", "AEON" not inside
//     "PAEONIA" (see `bounded`). Kanji names may touch other kanji ("伊勢丹新宿本店").
//   - the longest name on a line wins, and a longer name that is known to be somebody else
//     (NOT_THESE) takes the line away;
//   - a bank, card or insurance word right beside the name, a short or shared name, a line
//     that names two companies, a name cut short by the export: all of these are `maybe`,
//     listed for the user to answer and left out of every sum until then;
//   - every match carries the name that was found, the rule, and a score. The two
//     thresholds below were set on a labelled list (tests/fixtures/upstream-labelled.js),
//     and the test prints what each other choice would have cost.
// A user's answer is about the lines the card showed with it (answerKey: merchant, company and the
// name found) and wins over the name there. It reaches no other line.
import { ALIASES, NOT_THESE, MONEY_WORDS, TRANSFER_WORDS } from './company-aliases.js';
import { forecastSpend, FORECAST } from './forecast.js';

export const SNAPSHOT_SCHEMA = 'upstream-snapshot@1';
/** A match scoring at least SURE_AT is counted; at least MAYBE_AT, asked about; below, dropped. */
export const SURE_AT = 0.9, MAYBE_AT = 0.5;
const SCORE = { name: 1, place: 0.95, cut: 0.5, shared: 0.7, money: 0.6, abroad: 0.6, two: 0.55 };
const CUT_MIN = 5, CUT_SHARE = 0.7;   // a name cut short needs this many characters and this share of it
const MAX_SNAPSHOT_COMPANIES = 5000;

// ---------- folding text ----------

const SMALL = 'ァィゥェォッャュョヮヵヶ', LARGE = 'アイウエオツヤユヨワカケ';
const DASHES = /[\u2010-\u2015\u2212\uFF0D\uFE63\u30A0-]/g;
// What a reader cannot see must not separate two letters: zero-width and direction marks, the soft hyphen,
// a byte-order mark in the middle of a file, control characters. (Tab and line breaks are spaces, below.)
const UNSEEN = /[\p{Cf}\u0000-\u0008\u000E-\u001F\u007F-\u0084\u0086-\u009F]/gu;
const isKatakana = c => c >= '\u30A1' && c <= '\u30FC';
const isHiragana = c => c >= '\u3041' && c <= '\u3096';
const isKanji = c => (c >= '\u4E00' && c <= '\u9FFF') || c === '々' || (c >= '\u3400' && c <= '\u4DBF');
const isLatin = c => (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9');
/** 'K' katakana, 'H' hiragana, 'C' kanji, 'L' Latin letter or digit, ' ' anything else. */
const kind = c => (c === undefined ? ' ' : isKatakana(c) ? 'K' : isLatin(c) ? 'L' : isKanji(c) ? 'C' : isHiragana(c) ? 'H' : ' ');

/**
 * A description or a name as it is compared: full-width Latin and half-width katakana in
 * their usual form (NFKC), invisible characters gone, upper case, small katakana as large (old systems print ｼﾖﾂﾌﾟ),
 * the middle dot gone, every kind of dash as one, and a dash after katakana as the long
 * vowel mark it stands for (ﾛ-ｿﾝ). Folding twice changes nothing more.
 * @param {string} text
 */
export function fold(text) {
  const wide = String(text).normalize('NFKC').replace(UNSEEN, '').toUpperCase().replace(DASHES, '-').replace(/[・･]/g, '').replace(/\s+/g, ' ');
  let large = '';
  for (const c of wide) {
    const small = SMALL.indexOf(c);
    large += small !== -1 ? LARGE[small] : c;
  }
  large = large.normalize('NFC');          // ヶ + a voicing mark became ケ + mark: one character again
  let out = '';
  for (const c of large) out += c === '-' && out && isKatakana(out[out.length - 1]) ? 'ー' : c;
  return out.trim();
}

/** Kana or kanji anywhere in it, in any width. */
const inJapanese = text => { for (const c of String(text).normalize('NFKC')) { const k = kind(c); if (k === 'K' || k === 'H' || k === 'C') return true; } return false; };

const toKatakana = text => [...text].map(c => (isHiragana(c) ? String.fromCharCode(c.charCodeAt(0) + 0x60) : c)).join('');

// ---------- the names, prepared once ----------

/** @typedef {{ name: string, folded: string, code: string | null, level: 'sure' | 'maybe' | 'place' | 'not', why: string }} Name */

/** @returns {Map<string, Name[]>} names by their first folded character, longest first */
function prepare() {
  /** @type {Map<string, Name>} */
  const byText = new Map();
  const add = (name, code, level, why) => {
    for (const written of new Set([name, toKatakana(name)])) {
      const folded = fold(written);
      if (folded.length < 2 || byText.has(folded)) continue;   // the first entry of a text stands
      byText.set(folded, { name, folded, code, level, why });
    }
  };
  for (const name of NOT_THESE) add(name, null, 'not', '');
  for (const code of Object.keys(ALIASES).sort()) {
    const names = ALIASES[code];
    for (const name of names.sure ?? []) add(name, code, 'sure', '');
    for (const name of names.place ?? []) add(name, code, 'place', 'a building other shops trade in');
    for (const [name, why] of names.maybe ?? []) add(name, code, 'maybe', why);
  }
  const index = new Map();
  for (const entry of byText.values()) {
    const list = index.get(entry.folded[0]);
    if (list) list.push(entry); else index.set(entry.folded[0], [entry]);
  }
  for (const list of index.values()) list.sort((a, b) => b.folded.length - a.folded.length || (a.folded < b.folded ? -1 : 1));
  return index;
}
/** @type {Map<string, Name[]> | null} */
let NAMES = null;
const MONEY = MONEY_WORDS.map(fold), TRANSFER = TRANSFER_WORDS.map(fold);

/** Does text[from, to) stand on its own? Katakana and Latin must not run on into more of the same. */
function bounded(text, from, to) {
  const first = kind(text[from]), last = kind(text[to - 1]);
  const free = k => k === 'C' || k === 'H' || k === ' ';
  return (free(first) || kind(text[from - 1]) !== first) && (free(last) || kind(text[to]) !== last);
}

/** Does a money word start right at text[at]? Then the name before it ends there, whatever the script. */
const moneyAt = (text, at) => MONEY.some(word => text.startsWith(word, at));

/** A money word right before or after text[from, to), a space aside. */
function moneyBeside(text, from, to) {
  if (moneyAt(text, to)) return true;
  const after = text.slice(to).replace(/^ /, ''), before = text.slice(0, from).replace(/ $/, '');
  return MONEY.some(word => (after.startsWith(word) && bounded(` ${after}`, 1, 1 + word.length))
    || (before.endsWith(word) && bounded(`${before} `, before.length - word.length, before.length)));
}

/**
 * @typedef {object} Match
 * @property {string} code      the company
 * @property {'sure' | 'maybe'} level
 * @property {string} alias     the name that was found, as the table writes it
 * @property {string} rule      'name' | 'place' | 'shared' | 'money' | 'two' | 'cut' | 'abroad' (matchDescriptions)
 * @property {string} why       the rule in words ('' for a plain name)
 * @property {number} score
 * @property {[number, number]} span   where in the folded text
 */

/**
 * The company a description names, or null.
 * @param {string} description
 * @param {(code: string) => boolean} [known] which codes may be answered (those of the snapshot)
 * @returns {Match | null}
 */
export function matchCompany(description, known = () => true) {
  const names = NAMES ??= prepare();
  const text = fold(description);
  /** @type {{ entry: Name, from: number, to: number, cut: boolean }[]} */
  const found = [];
  for (let i = 0; i < text.length; i++) {
    const list = names.get(text[i]);
    if (!list) continue;
    for (const entry of list) {
      const to = i + entry.folded.length;
      if (text.startsWith(entry.folded, i)) {
        if (bounded(text, i, to) || (bounded(`${text.slice(0, to)} `, i, to) && moneyAt(text, to))) found.push({ entry, from: i, to, cut: false });
      } else if (entry.level === 'sure' && to > text.length && text.length - i >= Math.max(CUT_MIN, Math.ceil(CUT_SHARE * entry.folded.length))
        && entry.folded.startsWith(text.slice(i)) && bounded(`${text} `, i, text.length)) {
        found.push({ entry, from: i, to: text.length, cut: true });   // the export cut the line inside the name
      }
    }
  }
  // the longest name wins where names overlap; a whole name beats a cut one of the same length
  found.sort((a, b) => (b.to - b.from) - (a.to - a.from) || Number(a.cut) - Number(b.cut) || a.from - b.from);
  const kept = [];
  for (const f of found) if (!kept.some(k => f.from < k.to && k.from < f.to)) kept.push(f);
  let named = kept.filter(f => f.entry.code !== null && known(/** @type {string} */ (f.entry.code)));
  if (!named.length) return null;
  // a whole name beats a guess at a cut one: "… ﾄｳｷﾖｳ" at the end of a line is the city, not half of 東京ガス
  if (named.some(f => !f.cut)) named = named.filter(f => !f.cut);
  // a shop wins over the building it is in
  const shops = named.filter(f => f.entry.level !== 'place');
  const pool = shops.length ? shops : named;
  pool.sort((a, b) => a.from - b.from);
  const best = pool[0], { entry } = best;
  const code = /** @type {string} */ (entry.code);
  const answer = (rule, why, score) => ({
    code, level: /** @type {'sure' | 'maybe'} */ (score >= SURE_AT ? 'sure' : 'maybe'), alias: entry.name, rule, why, score,
    span: /** @type {[number, number]} */ ([best.from, best.to]),
  });
  let result;
  if (new Set(pool.map(f => f.entry.code)).size > 1) result = answer('two', 'the line names two companies', SCORE.two);
  else if (best.cut) result = answer('cut', 'the name is cut short', SCORE.cut + (SURE_AT - SCORE.cut - 0.01) * (best.to - best.from) / entry.folded.length);
  else if (moneyBeside(text, best.from, best.to)) result = answer('money', 'a bank, card or insurance line, not a purchase', SCORE.money);
  else if (TRANSFER.some(word => text.includes(word))) result = answer('money', 'money sent to an account, not a purchase', SCORE.money);
  else if (entry.level === 'maybe') result = answer('shared', entry.why, SCORE.shared);
  else if (entry.level === 'place') result = answer('place', entry.why, SCORE.place);
  else result = answer('name', '', SCORE.name);
  return result.score >= MAYBE_AT ? result : null;
}

// ---------- the snapshot ----------

const isObject = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const isText = x => typeof x === 'string' && x.trim() !== '' && x.length <= MAX_TEXT;
const MAX_TEXT = 400;                    // of a name, as in tools/snapshot-rules.mjs
const MAX_YEN = 1e16, MAX_SHARE = 100;   // ten thousand trillion yen; a margin of 10,000%: beyond these a figure is damage, not a company
const TARGETS = /** @type {const} */ (['revenue', 'operating_income', 'operating_margin']);
/** A day that exists, as YYYY-MM-DD. */
function validDay(x) {
  if (typeof x !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(x)) return false;
  const time = Date.parse(`${x}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(x);
}
const most = target => (target === 'operating_margin' ? MAX_SHARE : MAX_YEN);
const isFigure = (x, target) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= most(target);
const isCount = x => Number.isSafeInteger(x) && x >= 0;

/** What is wrong with the figures of one company, as the end of a sentence, or '' when the card can print them. */
function companyFault(c) {
  if (!validDay(c.fy_end) || !validDay(c.filed)) return 'without the dates of its annual report';
  if (!isText(c.doc_id) || !isText(c.standard)) return 'without the document its figures are from';
  if (c.facts !== undefined && !isObject(c.facts)) return 'with figures that cannot be read';
  for (const target of TARGETS) {
    const value = c.facts?.[target];
    if (value !== null && value !== undefined && !isFigure(value, target)) return 'with a figure that is not a number';
  }
  if (c.forecast !== undefined && !isObject(c.forecast)) return 'with a forecast that cannot be read';
  for (const target of TARGETS) {
    const f = c.forecast?.[target];
    if (f === undefined) continue;
    if (!isObject(f)) return 'with a forecast that cannot be read';
    if (f.status !== 'ok') { if (f.reason !== undefined && typeof f.reason !== 'string') return 'with a forecast that cannot be read'; continue; }
    if (!Array.isArray(f.horizons) || !f.horizons.length || f.horizons.length > 10) return 'with a forecast for no year';
    for (const step of f.horizons) {
      if (!isObject(step) || !isCount(step.h) || step.h < 1 || !validDay(step.fy_end) || !isObject(step.q)) return 'with a forecast that cannot be read';
      if (!isFigure(step.q.q10, target) || !isFigure(step.q.q90, target) || step.q.q10 > step.q.q90) return 'with a forecast range that is not two numbers in order';
    }
  }
  return '';
}

/** Is `record` (group → figure → years ahead → { n, inside, years }) something the card can print as "31 of 40 over 4 years"? */
function recordFault(record) {
  if (record === undefined) return false;
  if (!isObject(record)) return true;
  for (const group of Object.keys(record)) {
    if (!isObject(record[group])) return true;
    for (const figure of Object.keys(record[group])) {
      if (!isObject(record[group][figure])) return true;
      for (const ahead of Object.keys(record[group][figure])) {
        const r = record[group][figure][ahead];
        if (!isObject(r) || !isCount(r.n) || r.n < 1 || !isCount(r.inside) || r.inside > r.n || (r.years !== undefined && r.years !== null && (!isCount(r.years) || r.years < 1))) return true;
      }
    }
  }
  return false;
}

/**
 * Take a snapshot as the page hands it in (the parsed file, or its text) and refuse what
 * cannot be used. The strict reading is tools/snapshot-rules.mjs, at copy time; here the
 * question is only whether the card can be drawn from it without lying: every value the card
 * prints or computes with is of the kind it expects, or the whole file is refused with a reason.
 * A file that passes here may still be wrong; one that fails would have printed "¥NaNm".
 * @param {unknown} input
 * @returns {{ ok: true, snapshot: any, byCode: Map<string, any> } | { ok: false, reason: string }}
 */
export function readSnapshot(input) {
  const refuse = reason => ({ ok: /** @type {const} */ (false), reason });
  let s = /** @type {any} */ (input);
  if (typeof s === 'string') {
    try { s = JSON.parse(s); } catch { return refuse('The company file is not readable (not JSON).'); }
  }
  if (!isObject(s)) return refuse('The company file is not readable.');
  if (s.schema !== SNAPSHOT_SCHEMA) return refuse(`The company file is of another version (${String(s.schema).slice(0, 40)}); this page reads ${SNAPSHOT_SCHEMA}.`);
  if (!Array.isArray(s.companies) || !s.companies.length || s.companies.length > MAX_SNAPSHOT_COMPANIES) return refuse('The company file holds no companies.');
  if (!validDay(s.as_of)) return refuse('The company file does not say how old it is.');
  if (!isObject(s.sectors)) return refuse('The company file names no sectors.');
  if (!Object.keys(s.sectors).every(key => isObject(s.sectors[key]) && isText(s.sectors[key].en))) return refuse('The company file has a sector without a name.');
  if (recordFault(s.record)) return refuse('The company file has a record of past forecasts that cannot be right.');
  const byCode = new Map();
  for (const c of s.companies) {
    if (!isObject(c) || typeof c.code !== 'string' || !/^[0-9][0-9A-Z]{3}$/.test(c.code) || !isText(c.name_en) || !isText(c.name_ja) || !isText(c.sector)) {
      return refuse('The company file has an entry without a code, a name or a sector.');
    }
    if (byCode.has(c.code)) return refuse(`The company file lists ${c.code} twice.`);
    if (!Object.hasOwn(s.sectors, c.sector)) return refuse(`The company file puts ${c.code} in a sector it does not name.`);
    const fault = companyFault(c);
    if (fault) return refuse(`The company file has ${c.code} ${fault}.`);
    byCode.set(c.code, c);
  }
  return { ok: true, snapshot: s, byCode };
}

// ---------- corrections ----------

const CODE = /^[0-9][0-9A-Z]{3}$/;
const SEP = '\u001f';
/**
 * What an answer of the user is kept under: the merchant, the company the name pointed to and the name
 * that was found. An answer is about the lines the card showed with it and about no others. The
 * merchant key alone would be too wide: it keeps Latin letters only, so every "… ATM …" line is the
 * merchant "atm", and JR East and JR Central are both "jr".
 * @param {string} merchant @param {string} code @param {string} alias
 */
export const answerKey = (merchant, code, alias) => `${merchant}${SEP}${code}${SEP}${alias}`;
/** The parts of an answer key, or null for anything else (a bare merchant key of an earlier version). */
export function answerParts(key) {
  if (typeof key !== 'string') return null;
  const parts = key.split(SEP);
  return parts.length === 3 && CODE.test(parts[1]) && parts[2] !== '' ? { merchant: parts[0], code: parts[1], alias: parts[2] } : null;
}
/** The key an answer about this description would have, or null when no name was found in it. */
const keyOf = (merchant, match) => (match ? answerKey(merchant, match.code, match.alias) : null);

/**
 * Keep the entries of a choice map the engine will honour: answer key → a code, or null for
 * "none of them". Codes are kept whether or not today's snapshot knows them. A key that is not an
 * answer key is dropped: an answer of an earlier version, kept by merchant alone, would reach lines
 * its question never showed.
 * @param {unknown} map
 * @returns {Record<string, string | null>}
 */
export function cleanChoices(map) {
  /** @type {Record<string, string | null>} */
  const out = {};
  if (!isObject(map)) return out;
  for (const key of Object.keys(/** @type {object} */ (map)).sort()) {
    const code = /** @type {any} */ (map)[key];
    if (answerParts(key) && (code === null || (typeof code === 'string' && CODE.test(code)))) out[key] = code;
  }
  return out;
}

// ---------- the answer ----------

/**
 * The match of each description of a batch, against the whole name table: whether the
 * snapshot in use holds that company is decided later, so that a name which is recognised
 * but has no figures here (a company that left the exchange) can be told from no name at all.
 */
export function matchDescriptions(batch) {
  const matches = batch.dict.map(description => matchCompany(description));
  // The names are those of shops in Japan. A ledger without one line in Japanese is, as far as can be
  // seen from here, not from Japan, and there MCDONALDS is another company and WORKMAN a plumber: a
  // name that would be counted is asked about instead. One Japanese line anywhere and names count.
  if (batch.dict.some(inJapanese)) return matches;
  return matches.map(match => (match?.level === 'sure'
    ? { ...match, level: /** @type {const} */ ('maybe'), rule: 'abroad', why: 'no line of this ledger is in Japanese, and outside Japan the name can be another company\'s', score: SCORE.abroad }
    : match));
}

const units = cents => cents / 100;
const bySpent = (a, b) => b.spent - a.spent || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * @param {import('./types.js').Batch} batch
 * @param {{ snapshot: any, byCode: Map<string, any> }} read   from readSnapshot
 * @param {Record<string, string | null>} choices           from cleanChoices
 * @param {(Match | null)[]} matches                         from matchDescriptions, for this batch and snapshot
 * @param {Map<string, { rows: string, own: ReturnType<typeof ownSpending> }>} [kept]
 *        per company, its series and forecast from the last call on this batch, with a mark of
 *        which descriptions it was made of: an answer about one merchant then costs one
 *        company's forecast, not everybody's. Filled in here.
 * @param {number | null} [through]   the day the statement was made, when it is known (statement-day.js):
 *        the day every forecast of the page is made on. Another day needs another `kept`.
 * @returns {import('./types.js').Upstream}
 */
export function upstream(batch, { snapshot, byCode }, choices, matches, kept = new Map(), through = null) {
  const { n, cents, desc, merchantOfDesc, merchants, dict } = batch;
  // 1. per description: where its money goes. -1 nowhere, else an index into `targets`.
  /** @type {{ key: string, kind: 'company' | 'maybe' | 'outside', code: string, merchant: string, by: 'name' | 'you', match: Match, answer: string }[]} */
  const targets = [];
  const targetIndex = new Map();
  const targetOfDesc = new Int32Array(dict.length).fill(-1);
  for (let d = 0; d < dict.length; d++) {
    const merchant = merchants[merchantOfDesc[d]];
    const match = matches[d];
    if (!match) continue;
    const answer = /** @type {string} */ (keyOf(merchant, match));
    let kind, code, by = /** @type {'name' | 'you'} */ ('name');
    if (Object.hasOwn(choices, answer)) {
      const chosen = choices[answer];
      if (chosen === null || !byCode.has(chosen)) continue;      // "none of them", or a company this file does not hold
      kind = 'company'; code = chosen; by = 'you';
    } else {
      // a sure name of a company this file has no figures for is kept apart; a doubtful one is not worth a question
      if (!byCode.has(match.code) && match.level !== 'sure') continue;
      kind = !byCode.has(match.code) ? 'outside' : match.level === 'sure' ? 'company' : 'maybe'; code = match.code;
    }
    // one line of the card per answer that could be given: what "Yes" or a menu changes is what the line shows
    const key = `${kind}\u0000${code}\u0000${answer}`;
    let t = targetIndex.get(key);
    if (t === undefined) {
      t = targets.length;
      targets.push({ key, kind: /** @type {'company' | 'maybe' | 'outside'} */ (kind), code, merchant, by, match, answer });
      targetIndex.set(key, t);
    }
    targetOfDesc[d] = t;
  }

  // 2. one pass over the rows: money out per target, and the description most often seen for it
  const spent = new Float64Array(targets.length), count = new Uint32Array(targets.length);
  const rowsOfDesc = new Uint32Array(dict.length);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const out = -cents[i];
    if (!(out > 0)) continue;
    total += out;
    const t = targetOfDesc[desc[i]];
    if (t === -1) continue;
    spent[t] += out; count[t]++; rowsOfDesc[desc[i]]++;
  }
  const example = new Array(targets.length).fill(null);
  const exampleRows = new Uint32Array(targets.length);
  for (let d = 0; d < dict.length; d++) {
    const t = targetOfDesc[d];
    if (t !== -1 && rowsOfDesc[d] > exampleRows[t]) { exampleRows[t] = rowsOfDesc[d]; example[t] = dict[d]; }
  }

  // 3. companies, their merchants, and the questions
  /** @type {Map<string, any>} */
  const companies = new Map();
  const maybe = [], outside = [];
  targets.forEach((target, t) => {
    if (!count[t]) return;                                  // named only on rows of money in
    const line = { merchant: target.merchant, answer: target.answer, spent: units(spent[t]), count: count[t], example: example[t] };
    if (target.kind === 'outside') {
      outside.push({ ...line, code: target.code, alias: target.match.alias, key: `${target.code} ${target.answer}` });
      return;
    }
    if (target.kind === 'maybe') {
      const { match } = target;
      maybe.push({ ...line, code: target.code, info: byCode.get(target.code), alias: match.alias, why: match.why, rule: match.rule, score: match.score, key: `${target.code} ${target.answer}` });
      return;
    }
    let company = companies.get(target.code);
    if (!company) companies.set(target.code, company = { code: target.code, cents: 0, count: 0, merchants: [], targets: [] });
    company.cents += spent[t]; company.count += count[t]; company.targets.push(t);
    company.merchants.push({
      ...line, by: target.by, alias: target.by === 'you' ? null : target.match.alias, rule: target.by === 'you' ? '' : target.match.why, score: target.by === 'you' ? null : target.match.score,
      key: target.answer,
    });
  });

  /** @type {(line: any) => any} */
  const strip = ({ key, ...rest }) => rest;
  const list = [...companies.values()].map(company => {
    const mine = new Uint8Array(targets.length);
    for (const t of company.targets) mine[t] = 1;
    // which descriptions are this company's: their number and two running sums of their codes
    let descriptions = 0, a = 0, b = 0;
    for (let d = 0; d < dict.length; d++) {
      const t = targetOfDesc[d];
      if (t !== -1 && mine[t] === 1) { descriptions++; a = (Math.imul(a, 31) + d + 1) >>> 0; b = (Math.imul(b, 131) + d + 7) >>> 0; }
    }
    const rows = `${descriptions} ${a} ${b}`;
    let before = kept.get(company.code);
    if (before?.rows !== rows) {
      before = { rows, own: ownSpending(batch, i => { const t = targetOfDesc[desc[i]]; return t !== -1 && mine[t] === 1; }, through) };
      kept.set(company.code, before);
    }
    const { own } = before;
    return {
      code: company.code, spent: units(company.cents), count: company.count, info: byCode.get(company.code),
      merchants: company.merchants.sort(bySpent).map(strip),
      ...own, key: company.code,
    };
  }).sort(bySpent).map(strip);

  /** @type {Map<string, { sector: string, cents: number, count: number, companies: number }>} */
  const sectors = new Map();
  for (const company of companies.values()) {
    const sector = byCode.get(company.code).sector;
    const s = sectors.get(sector) ?? { sector, cents: 0, count: 0, companies: 0 };
    s.cents += company.cents; s.count += company.count; s.companies++;
    sectors.set(sector, s);
  }
  let matched = 0;
  for (const company of companies.values()) matched += company.cents;
  return {
    status: list.length || maybe.length || outside.length ? 'ok' : 'none',
    snapshot: {
      as_of: snapshot.as_of, synthetic: snapshot.synthetic === true, source: snapshot.source ?? '', notice: snapshot.notice ?? '',
      licence: snapshot.licence ?? '', sectors: snapshot.sectors, record: snapshot.record ?? {}, companies: snapshot.companies.length,
    },
    total: units(total),
    matched: units(matched),
    companies: list,
    sectors: [...sectors.values()].map(s => ({ sector: s.sector, spent: units(s.cents), count: s.count, companies: s.companies, key: s.sector })).sort(bySpent).map(strip),
    maybe: maybe.sort(bySpent).map(strip),
    outside: outside.sort(bySpent).map(strip),
  };
}

/**
 * The spending of some rows as a series of its own: per month, and forecast. The forecast
 * is the shipped one (forecast.js) on the ledger with every other row's amount set to zero:
 * the calendar, the complete months and "today" (`through`) stay the ledger's, so a month without a
 * purchase is a zero and not a hole, and the replay is of exactly what is shown.
 * `activeOfLast6`: in how many of the months the medians rest on there was any spending
 * (null without a forecast); a series with few of them is too irregular for a range, and
 * the page decides what to show.
 */
function ownSpending(batch, isMine, through) {
  const { n, cents, months: keys, monthStart } = batch;
  const masked = new Float64Array(n);
  const months = keys.map((month, m) => {
    let sum = 0;
    for (let i = monthStart[m]; i < monthStart[m + 1]; i++) {
      if (cents[i] < 0 && isMine(i)) { masked[i] = cents[i]; sum -= cents[i]; }
    }
    return { month, spent: units(sum) };
  });
  const forecast = forecastSpend({ ...batch, cents: masked }, through === null ? undefined : { through });
  let activeOfLast6 = null;
  if (forecast.status === 'ok' && forecast.basis) {
    const basis = new Set(forecast.basis.months.slice(-FORECAST.WINDOW));
    activeOfLast6 = months.filter(m => basis.has(m.month) && m.spent > 0).length;
  }
  return { months, forecast, activeOfLast6 };
}

/**
 * Which descriptions are behind a sum of the answer, for rows(): those counted for the
 * company `code` ('*': for any company), or, with `asked`, those of the questions about
 * `code` ('*': any), or, with `outside`, those of results.upstream.outside. By description and
 * not by merchant, because one merchant key can hold lines of two companies ("jr") or a question
 * beside an unrelated line ("atm"). With `answer`, only the descriptions one answer is about: one
 * line of the card.
 */
export function rowMask(batch, read, choices, matches, code, asked = false, outside = false, answer = null) {
  const { dict, merchants, merchantOfDesc } = batch;
  const mask = new Uint8Array(dict.length);
  const wanted = found => code === '*' || found === code;
  for (let d = 0; d < dict.length; d++) {
    const match = matches[d];
    if (!match) continue;
    const key = /** @type {string} */ (keyOf(merchants[merchantOfDesc[d]], match));
    if (answer !== null && key !== answer) continue;
    if (Object.hasOwn(choices, key)) {
      const chosen = choices[key];
      mask[d] = !asked && !outside && chosen !== null && read.byCode.has(chosen) && wanted(chosen) ? 1 : 0;
    } else if (outside) mask[d] = !read.byCode.has(match.code) && match.level === 'sure' && wanted(match.code) ? 1 : 0;
    else if (read.byCode.has(match.code)) mask[d] = (match.level === 'sure') !== asked && wanted(match.code) ? 1 : 0;
  }
  return mask;
}

/**
 * Why each description of a merchant is, or is not, put with a company: for the page's
 * "why?" and for anyone who doubts a match. Pieces mark the name that was found.
 */
export function explainMerchant(batch, read, choices, matches, merchant) {
  const m = batch.merchantIndex.get(merchant);
  if (m === undefined) return [];
  const out = [];
  for (let d = 0; d < batch.dict.length; d++) {
    if (batch.merchantOfDesc[d] !== m) continue;
    const description = batch.dict[d], match = matches[d];
    const answer = keyOf(merchant, match);
    const chosen = answer !== null && Object.hasOwn(choices, answer) ? choices[answer] : undefined;
    const folded = fold(description);
    const pieces = match
      ? [{ text: folded.slice(0, match.span[0]), hit: false }, { text: folded.slice(match.span[0], match.span[1]), hit: true }, { text: folded.slice(match.span[1]), hit: false }].filter(p => p.text)
      : [{ text: folded, hit: false }];
    out.push({
      description, folded, pieces, answer,
      by: chosen !== undefined ? 'you' : match ? 'name' : null,
      code: chosen !== undefined ? chosen : match?.code ?? null,
      counted: chosen !== undefined ? chosen !== null && read.byCode.has(chosen) : match?.level === 'sure' && read.byCode.has(match.code),
      inFile: chosen !== undefined ? chosen !== null && read.byCode.has(chosen) : match ? read.byCode.has(match.code) : null,
      name: match ? { code: match.code, alias: match.alias, rule: match.rule, why: match.why, score: match.score, level: match.level } : null,
      thresholds: { sure: SURE_AT, maybe: MAYBE_AT },
    });
  }
  return out;
}
