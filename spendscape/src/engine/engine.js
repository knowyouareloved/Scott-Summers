// The engine: one instance holds one ledger and answers every question the page asks.
//
//   files ─parse→ accepted rows ─dedupe→ ledger ─categorise→ batch ─aggregate→ results
//
// It is synchronous and DOM-free, so the same object runs inside the worker
// (src/worker.js), in-process as the fallback (src/client.js) and under `npm test`.
// Every call that changes the data (ingest, setOverrides, setOverride, setLearning, setCurrency, setDay, reset)
// returns state = { run, results }: `results` is what the dashboard draws, `run` is the
// receipt of how those numbers were produced. What is handed out is frozen, not copied: the
// in-process fallback gives these very objects to the page, and a caller that could write
// to them would be editing the engine's own answers.
//
// Files of one ledger are read consistently. A file whose own rows do not show its date
// order, where its two-digit years stand, its decimal mark, or how its amounts are signed
// (as written, by a "Type" column, or as a card statement; see format-evidence.js and
// sign-rule.js) borrows the answer from files that do show it:
//   - from the decided files with the same header row, if those agree with each other;
//   - for the date order only, otherwise from all decided day/month or month/day files, if
//     those agree (people's banks tend to share a date habit; a year place, a decimal mark
//     or a sign rule is not borrowed across different layouts, where the parser's default is
//     the better guess);
//   - otherwise the parser's default, and the file's receipt says what was assumed.
// "The decided files" means every file imported so far, in this call or an earlier one, so
// the reading of a file depends on the set of files and never on their order. The price:
// when a later import changes how an earlier undecided file is read, that file is read again
// from its kept scan and the ledger is rebuilt from every file's rows. Only a changed reading
// (date order, year place, decimal mark, sign rule) costs a rebuild; when just the wording of
// a note changes ("taken from a.csv and 3 other files"), the receipts are refreshed and nothing is
// merged again. run.reread reports both numbers that matter to the page: how many earlier
// imports were read again and which files now read differently.
//
// What is kept for that, per distinct content: a file is identified by its name and a hash
// of its text, and importing the same content again shares the first import's parsed rows,
// so re-imports add a receipt and nothing else. Descriptions are copied out of the file's
// text, so a decided file does not keep that text alive. Measured in Node 22 with the caller
// having dropped the text, 100,000 rows of 40 characters: the engine holds 53 bytes a row
// with 500 distinct descriptions and about 120 when every description is distinct (the
// parsed file and the ledger each hold the columns). For an undecided file the scan is kept
// too, and with it the text: 164 and 241 bytes a row for the same two files.
// Limitation, stated plainly: a file that is ambiguous and is the only thing imported so far
// is shown under the default (day/month/year, "1,234" = 1234, amounts as written) with a
// note on its receipt, and its numbers change if a later file proves the other reading.
import { scanFile } from './ingest.js';
import { encodingNote } from './decode.js';
import { emptyLedger, mergeFile, repeatFile, textHash } from './ledger.js';
import {
  buildBatch, applyOverride, applyOverrides, cleanOverrides, overrideTarget, columnBytes, countLearned, toRows,
} from './batch.js';
import { readTexts, learnFrom, learnWords, markWords, THRESHOLD } from './learn.js';
import { CATEGORY_NAMES } from '../categorize.js';
import { isoDay, dayOfIso } from './calendar.js';
import {
  kSummarize, kMonthlyByCategory, kByCategory, kTopMerchants, kDailySpend, kUsedCategories, buildFooters, queryRows, wholeOr,
} from './kernels.js';
import { kDetectRecurring, kDetectAnomalies, kBuildInsights, completeMonths } from './detect.js';
import { forecastSpend } from './forecast.js';
import { statementDay } from './statement-day.js';
import { PLAN, planAhead, planRecord, readSpending, seedOf } from './plan.js';
import { readSnapshot, cleanChoices, answerParts, matchDescriptions, upstream, rowMask, explainMerchant } from './upstream.js';

const QUARANTINE_SAMPLE = 100;
const now = () => performance.now();
const round = ms => Math.round(ms * 100) / 100;
const skipped = id => ({ id, rowsIn: 0, rowsOut: 0, ms: 0, skipped: true });

/** Run fn and return [its value, elapsed ms]. */
function timed(fn) {
  const start = now();
  const value = fn();
  return [value, now() - start];
}

/**
 * The insight sentences for results that hold summary, recurring, anomalies and monthly.
 * @param {import('./types.js').Batch} batch
 * @param {Pick<import('./types.js').Results, 'summary' | 'recurring' | 'anomalies' | 'monthly'>} results
 * @param {string} currency
 * @returns {import('./types.js').Insight[]}
 */
function insightsOf(batch, { summary, recurring, anomalies, monthly }, currency) {
  const given = { summary, recurring, anomalies, monthly: completeMonths(batch, monthly) };
  return kBuildInsights(batch, given, { currency });
}

/**
 * What aggregate() keeps of one batch's rows between calls.
 * @typedef {import('./detect.js').DetectMemo & { summary?: import('./types.js').Summary, daily?: Record<string, number>,
 *   footers?: import('./types.js').Footer[], forecast?: import('./types.js').ForecastResult,
 *   statement?: ReturnType<typeof statementDay>, spending?: ReturnType<typeof readSpending>,
 *   plan?: import('./types.js').PlanResult, planRecord?: import('./types.js').PlanRecord,
 *   matches?: ReturnType<typeof matchDescriptions>, upstream?: import('./types.js').Upstream,
 *   own?: Map<string, any> }} AggregateMemo
 */

/** What the engine knows about listed companies: the snapshot as read (or why it was refused;
 *  null while none was handed in) and the user's own answers, answer key → code or null.
 *  @typedef {{ file: ReturnType<typeof readSnapshot> | null, choices: Record<string, string | null> }} CompanyState */

const NO_COMPANY_FILE = deepFreeze({ status: 'unavailable', reason: 'No company file has been loaded.' });

/**
 * Where the money went, by listed company (upstream.js). It reads descriptions, amounts and
 * the user's answers, never a category, so it is kept in the memo like the forecast; without
 * a snapshot it is one constant and costs nothing.
 * @param {import('./types.js').Batch} batch
 * @param {CompanyState} companies
 * @param {AggregateMemo} memo
 * @returns {import('./types.js').Upstream}
 */
function upstreamOf(batch, companies, memo) {
  const { file } = companies;
  if (file === null) return NO_COMPANY_FILE;
  if (file.ok === false) return { status: 'unavailable', reason: file.reason };
  memo.matches ??= matchDescriptions(batch);
  return memo.upstream ??= upstream(batch, file, companies.choices, memo.matches, memo.own ??= new Map(), knownDay(memo.statement));
}

/** The day to forecast from when somebody or something says it, or null: then the last row decides. */
const knownDay = statement => (statement && statement.source !== 'row' ? statement.day : null);

/** results.statement: statementDay()'s answer with its day numbers as dates; null for an empty ledger. */
const statementResult = found => found && {
  day: isoDay(found.day), lastRow: isoDay(found.lastRow), silence: found.day - found.lastRow, quiet: found.quiet, source: found.source, file: found.file,
  asked: found.asked && { day: isoDay(found.asked.day), silence: found.asked.day - found.lastRow, source: found.asked.source, file: found.asked.file },
};

/**
 * Every dashboard number, from the columns, and the forecast made from them.
 *
 * `memo` belongs to one batch's rows. What reads no category is kept in it: the headline sums,
 * the daily totals, the monthly footers, the forecast (it reads merchants and amounts), which
 * charges recur and each merchant's own baseline. A call with the same memo, after a category
 * correction or a turn of the learning switch, computes only what a category can change.
 * `memo.statement` is the day the ledger reaches, put there by the engine: without one the last row decides.
 * @param {import('./types.js').Batch} batch
 * @param {string} currency
 * @param {AggregateMemo} [memo]
 * @param {CompanyState} [companies]
 * @returns {import('./types.js').Results}
 */
function aggregate(batch, currency, memo = {}, companies = { file: null, choices: {} }) {
  memo.summary ??= kSummarize(batch);
  memo.daily ??= kDailySpend(batch);
  memo.footers ??= buildFooters(batch);
  const through = knownDay(memo.statement);
  memo.forecast ??= forecastSpend(batch, through === null ? undefined : { through });
  /** @type {import('./types.js').Results} */
  const results = {
    summary: memo.summary,
    monthly: kMonthlyByCategory(batch),
    byCategory: kByCategory(batch),
    topMerchants: kTopMerchants(batch),
    daily: memo.daily,
    recurring: kDetectRecurring(batch, undefined, memo),
    anomalies: kDetectAnomalies(batch, undefined, memo),
    insights: [],                                     // written below: they read the lines above
    footers: memo.footers,
    usedCategories: kUsedCategories(batch),
    // Where spending is heading, with its own backtest.
    forecast: memo.forecast,
    // The day it was made from, who says so, and a day nobody was sure enough of to use.
    statement: statementResult(memo.statement ?? null),
    // Where the money went, by listed company; 'unavailable' until a snapshot is handed in.
    upstream: upstreamOf(batch, companies, memo),
  };
  results.insights = insightsOf(batch, results, currency);
  return results;
}

/**
 * A file that could not be read at all still gets a line on the receipt.
 * @returns {import('./types.js').Receipt}
 */
const failedReceipt = (name, size, error) =>
  ({ file: -1, name, size, rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0, format: null, error });

/** Freeze a plain value all the way down, once. Typed arrays are left alone (they cannot be
 *  frozen); nothing that is handed out contains one. */
function deepFreeze(value) {
  const plain = value !== null && typeof value === 'object' && !ArrayBuffer.isView(value);
  if (!plain || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return value;
}

const headerKey = headers => headers.map(h => h.trim().toLowerCase()).join('\u0001');

/**
 * Identity of a file's content: its name, its length and a 64-bit hash of its text. Two
 * imports with the same id share one parsed file. The name is part of it because receipts
 * and quarantined rows carry the name. Two different texts with one name, one length and
 * one hash would be taken for the same file; the hash is not built to resist that on purpose.
 */
function contentId(name, text) {
  const [a, b] = textHash(text);
  return `${name}\u0000${text.length}\u0000${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`;
}

/** The questions a file may leave open, and who may answer each for another file. */
const OPEN_QUESTIONS = [
  { field: 'dateOrder', anyHeader: true, decides: e => e.dateOrder === 'dmy' || e.dateOrder === 'mdy' },
  { field: 'yearPlace', anyHeader: false, decides: e => e.yearPlace !== null },
  { field: 'decimal', anyHeader: false, decides: e => e.decimal !== null },
  { field: 'signRule', anyHeader: false, decides: e => e.signRule !== null },
];

/** "a.csv", or "a.csv and 2 other files": the lenders named on a receipt. */
function lenderNames(names) {
  const sorted = [...names].sort();
  if (sorted.length === 1) return sorted[0];
  return `${sorted[0]} and ${sorted.length - 1} other ${sorted.length === 2 ? 'file' : 'files'}`;
}

/**
 * Who can answer each open question, among every distinct file imported so far: per question
 * one pool for all files and one per header row, each holding the answers its files give and
 * their names. Built once per import, so that settling many undecided files does not walk
 * the whole file list again for each of them.
 */
function lenderPools(all) {
  const pools = {};
  for (const { field, decides } of OPEN_QUESTIONS) {
    const anyHeader = { answers: new Set(), names: new Set() }, byHeader = new Map();
    for (const content of all) {
      if (!decides(content.evidence)) continue;
      let sameHeader = byHeader.get(content.key);
      if (!sameHeader) byHeader.set(content.key, sameHeader = { answers: new Set(), names: new Set() });
      for (const pool of [anyHeader, sameHeader]) {
        pool.answers.add(content.evidence[field]);
        pool.names.add(content.name);
      }
    }
    pools[field] = { anyHeader, byHeader };
  }
  return pools;
}

/**
 * What an undecided file should borrow (see the header comment). Returns the hints for
 * ParsedFile.reading and .resolve; an empty object means "use the default". A file never
 * lends to itself: it asks only where its own evidence is null (format-evidence.js).
 */
function hintsFor(content, pools) {
  const hints = {};
  for (const { field, anyHeader } of OPEN_QUESTIONS) {
    if (!content.needs[field]) continue;
    const pool = pools[field].byHeader.get(content.key) ?? (anyHeader ? pools[field].anyHeader : null);
    if (!pool || pool.answers.size === 0) continue;
    if (pool.answers.size > 1) { hints[`${field}Conflict`] = true; continue; }
    [hints[field]] = pool.answers;
    hints[`${field}From`] = pool.label ??= lenderNames(pool.names);
  }
  return hints;
}

/** The part of a reading that decides the rows; the notes are wording on top of it. */
const readingKey = reading =>
  `${reading.dateOrder}|${reading.shortYearFirst}|${reading.decimal}|${reading.signRule}`;

const NO_REREAD = deepFreeze({ count: 0, changed: [] });

/**
 * options: { currentYear } fixes the year that two-digit years are read against (see
 * ingest.js); without it the machine's clock decides. Tests pass it; the page does not.
 * @param {{ currentYear?: number }} [options]
 * @returns {import('./types.js').Engine}
 */
export function createEngine(options) {
  const scanOptions = options && Number.isInteger(options.currentYear) ? { currentYear: options.currentYear } : undefined;
  /** @type {import('./types.js').Ledger} */ let ledger;
  /** @type {import('./types.js').Batch} */ let batch;
  /** @type {import('./types.js').Results} */ let results;
  /** @type {import('./types.js').Receipt[]} */ let files;
  /** @type {import('./types.js').Overrides} */ let overrides = {};
  /** @type {AggregateMemo} */
  let memo;                                           // see aggregate(): replaced with the batch's rows
  // One entry per import, in import order, parallel to `files` (the receipts):
  // { name, size, error } for a file that could not be read, otherwise { name, size, id, made, opened }:
  // the file's own date and the day it was first opened, as day numbers or null (statement-day.js).
  let entries;
  // One parsed file per distinct content, by contentId, shared by every import of it:
  // { name, source, key, evidence, needs, scan, reading, result }. `source` is the content alone,
  // which is what a quarantined row is known by. `scan` (the ParsedFile) is kept
  // only while the file leaves a question open; `reading` is the readingKey its current
  // `result` was read under.
  let contents;
  // Learning from the corrections (learn.js). `learned` belongs to one batch: { read, model },
  // where `read` is the words of its descriptions, kept because no correction changes them.
  // It is null until there is a correction to learn from, so without one nothing is computed
  // and every category is the word list's.
  let learning = true;
  /** @type {{ read: ReturnType<typeof readTexts>, model: ReturnType<typeof learnFrom>['model'] | null } | null} */
  let learned = null;
  let currency = 'EUR';                               // of the insight sentences; survives reset
  // The company snapshot and the user's answers about companies: the user's, like the
  // overrides, so they survive reset. Neither changes a row, a category or any other result.
  /** @type {CompanyState} */
  const companies = { file: null, choices: {} };
  // What the person said about the day the statement was made: about a ledger that ends with this
  // last row and about no other, so it is forgotten with the ledger. Day numbers.
  /** @type {{ day: number, lastRow: number } | null} */
  let answer = null;
  let last;                                           // { op, stages, reread, totalMs } of the last call

  /**
   * Categorise a batch again: the corrections, then what they teach. `read` is the batch's
   * texts if they are known already. Returns the new `learned` for the caller to commit.
   * @param {import('./types.js').Batch} target
   * @param {ReturnType<typeof readTexts> | null} [read]
   * @returns {typeof learned}
   */
  function categorise(target, read = null) {
    if (!learning || !Object.keys(overrides).length) {
      applyOverrides(target, overrides);
      return read ? { read, model: null } : null;
    }
    const texts = read ?? readTexts(target.dict);
    const { model, learnedOfDesc } = learnFrom(overrides, target, texts);
    applyOverrides(target, overrides, learnedOfDesc);
    return { read: texts, model };
  }

  function clear() {
    ledger = emptyLedger();
    batch = buildBatch(ledger, overrides);
    learned = null;
    memo = {};
    results = deepFreeze(aggregate(batch, currency, memo, companies));
    files = [];
    entries = [];
    contents = new Map();
    answer = null;
    const stages = deepFreeze(['parse', 'dedupe', 'categorise', 'aggregate'].map(skipped));
    last = { op: 'reset', stages, reread: NO_REREAD, totalMs: 0 };
  }
  clear();

  function state() {
    const totals = { rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0 };
    for (const f of files) {
      totals.rowsRead += f.rowsRead; totals.loaded += f.loaded;
      totals.duplicates += f.duplicates; totals.quarantined += f.quarantined;
    }
    const byReason = {};
    for (const q of ledger.quarantine) byReason[q.reason] = (byReason[q.reason] ?? 0) + 1;
    const n = batch.n;
    return {
      run: {
        op: last.op,
        files: files.slice(),
        // Counted once per import: a file imported twice adds its rows twice here, so that
        // rowsRead = loaded + duplicates + quarantined holds for every receipt and their sum.
        totals,
        ledger: {
          rows: n,
          from: n ? isoDay(batch.day[0]) : null,
          to: n ? isoDay(batch.day[n - 1]) : null,
          months: batch.months.length,
          checksum: ledger.checksum,
          distinctDescriptions: batch.dict.length,
          distinctMerchants: batch.merchants.length,
          columnBytes: columnBytes(batch),
        },
        stages: last.stages,
        // Learning: is it on, how many corrections it has to learn from, and how many
        // merchants and rows (money out) it has filed differently from the word list.
        learning: { on: learning, corrections: Object.keys(overrides).length, ...countLearned(batch) },
        // Companies: how old the snapshot in use is (null: none, or one that was refused) and the
        // user's answers, answer key → code or null, for the page to keep where it keeps corrections.
        upstream: { asOf: companies.file?.ok ? companies.file.snapshot.as_of : null, choices: deepFreeze(cleanChoices(companies.choices)) },
        // Earlier imports that the last call read again: `count` receipts, and the names of
        // the files whose date order, decimal mark or sign rule changed with it.
        reread: last.reread,
        // The quarantine is a set: `total` counts distinct rows, however often their file
        // was imported (totals.quarantined is the per-import count).
        quarantine: {
          total: ledger.quarantine.length,
          byReason,
          sample: deepFreeze(ledger.quarantine.slice(0, QUARANTINE_SAMPLE)),
        },
        totalMs: last.totalMs,
      },
      results,
    };
  }

  // The newest row of a parsed file, by its result: a re-read file has another result.
  const newestRows = new WeakMap();
  function newestRow(result) {
    let newest = newestRows.get(result);
    if (newest === undefined) {
      newest = -Infinity;
      for (const day of result.day) if (day > newest) newest = day;
      newestRows.set(result, newest);
    }
    return newest;
  }

  /** The day the ledger of `target` reaches, from every import in `imports` read as `known` has them. */
  function dayOf(target, imports, known) {
    return statementDay(target, imports.filter(e => !e.error).map(e => {
      const content = known.get(e.id);
      return { name: e.name, titles: content.titles, lastRow: newestRow(content.result), made: e.made, opened: e.opened };
    }), answer);
  }

  /** Scan one input, or find the parsed file an earlier import of the same content left. */
  function scanInput(input, known, about) {
    const name = String(input?.name ?? 'untitled');
    const text = input?.text;
    try {
      if (typeof text !== 'string') throw new Error(input?.unreadable ?? 'The file could not be read as text.');
      // How the bytes were read is on the receipt, so a file saved again in another encoding
      // under the same name is parsed again, though its text is the same.
      const note = encodingNote(input.decoded), source = contentId(name, text), id = note ? `${source}\u0000${note}` : source;
      if (!known.has(id)) {
        const scan = scanFile(name, text, { ...scanOptions, encodingNote: note });
        const { evidence, needs, titles } = scan;
        known.set(id, { name, source, key: headerKey(scan.headers), titles, evidence, needs, scan, reading: null, result: null });
      }
      const dayOr = iso => { const day = dayOfIso(iso); return Number.isNaN(day) ? null : day; };
      return { name, size: text.length, id, made: dayOr(about?.made), opened: dayOr(about?.opened) };
    } catch (error) {
      return { name, size: typeof text === 'string' ? text.length : 0, error };
    }
  }

  /**
   * Settle how every file with an open question is read, given all the files in `known`,
   * and replace the entries of `known` that change. Returns the ids of files that had been
   * read before and now read differently (`changed`), and of files whose rows stand but
   * whose notes are worded differently (`renoted`).
   */
  function settle(known) {
    const pools = lenderPools([...known.values()]);
    const changed = new Set(), renoted = new Set();
    for (const [id, content] of known) {
      if (!content.scan) continue;                            // every question long answered
      const hints = hintsFor(content, pools);
      const reading = content.scan.reading(hints);
      const key = readingKey(reading);
      if (content.result && key === content.reading) {
        const notes = content.result.format.notes;
        if (notes.length === reading.notes.length && notes.every((note, k) => note === reading.notes[k])) continue;
        const format = { ...content.result.format, notes: reading.notes };
        known.set(id, { ...content, result: { ...content.result, format } });
        renoted.add(id);
        continue;
      }
      if (content.result) changed.add(id);
      const open = OPEN_QUESTIONS.some(question => content.needs[question.field]);
      const result = content.scan.resolve(hints);
      known.set(id, { ...content, reading: key, result, scan: open ? content.scan : null });
    }
    return { changed, renoted };
  }

  /**
   * Parse and merge files into the ledger, then recompute everything.
   * Nothing is committed until every step has succeeded, so a throw leaves the engine
   * exactly as it was. A file whose header cannot be mapped is reported on the receipt
   * (error + zero counts) as long as at least one other file in the call loads.
   *
   * `about[k]` is what the caller knows of inputs[k] beside its text, on its own calendar:
   * { made, opened }, the file's own date and the day it was first opened ('YYYY-MM-DD' or null).
   * They decide which day the forecast is made from (statement-day.js) and nothing else: no row,
   * no sum and no checksum depends on them.
   */
  function ingest(inputs, about = []) {
    if (!Array.isArray(inputs) || !inputs.length) {
      throw new Error('Nothing to import: expected a list of { name, text } files.');
    }
    const start = now();

    // parse: scan the files not seen before, then settle the format of every undecided file
    const [parsed, parseMs] = timed(() => {
      const known = new Map(contents);
      const fresh = inputs.map((input, k) => scanInput(input, known, about?.[k]));
      if (!fresh.some(e => !e.error)) return { fresh };
      const { changed, renoted } = settle(known);
      const earlier = entries.filter(e => changed.has(e.id));
      const reread = {
        count: earlier.length,
        changed: [...new Set(earlier.map(e => e.name))],
      };
      return { fresh, known, renoted, reread };
    });
    const good = parsed.fresh.filter(e => !e.error);
    if (!good.length) {
      if (parsed.fresh.length === 1) throw parsed.fresh[0].error;
      throw new Error(parsed.fresh.map(e => `${e.name}: ${e.error.message}`).join('\n'));
    }
    const resultOf = e => parsed.known.get(e.id).result;

    // dedupe: merge the new files, or every file again if an earlier one reads differently now
    const [merged, dedupeMs] = timed(() => {
      const rebuilt = parsed.reread.count > 0;
      let next = rebuilt ? emptyLedger() : ledger;
      const receipts = [];
      for (const e of rebuilt ? entries.concat(parsed.fresh) : parsed.fresh) {
        if (e.error) { receipts.push(deepFreeze(failedReceipt(e.name, e.size, e.error.message))); continue; }
        // A content that an earlier call merged, and that still reads as it did then, can only
        // add a receipt: the same file chosen again costs no merge.
        const { ledger: after, receipt } = !rebuilt && contents.has(e.id)
          ? repeatFile(next, resultOf(e))
          : mergeFile(next, resultOf(e), parsed.known.get(e.id).source);
        next = after;
        receipts.push(deepFreeze(receipt));
      }
      if (rebuilt) return { ledger: next, files: receipts, receipts: receipts.slice(-parsed.fresh.length) };
      // the rows of the earlier files stand; only receipts whose notes were reworded are replaced
      const earlier = parsed.renoted.size === 0 ? files : files.map((receipt, k) => (
        parsed.renoted.has(entries[k].id) ? deepFreeze({ ...receipt, format: resultOf(entries[k]).format }) : receipt
      ));
      return { ledger: next, files: earlier.concat(receipts), receipts };
    });

    // An import that loaded no row and brought no new description (a file imported again, an
    // export that lies inside the ledger) leaves every row, code and category where it was:
    // the batch and every result stand, and only the file names behind the lineage grow.
    const nothingNew = parsed.reread.count === 0 && merged.ledger.n === ledger.n
      && merged.ledger.dict.length === ledger.dict.length && merged.receipts.every(r => !(r.loaded > 0));
    if (nothingNew && merged.ledger.day !== ledger.day) {
      // The merge made equal columns; keep the ones the batch already reads.
      const { files: nextFiles, quarantine, quarantineKeys } = merged.ledger;
      merged.ledger = { ...ledger, files: nextFiles, quarantine, quarantineKeys };
    }
    const [[nextBatch, nextLearned], categoriseMs] = timed(() => {
      if (nothingNew) return [{ ...batch, fileNames: merged.ledger.files.map(f => f.name) }, learned];
      const built = buildBatch(merged.ledger, overrides);
      return [built, learning && Object.keys(overrides).length ? categorise(built) : null];
    });
    // A file imported again can still say something new: that nothing had happened by a later day.
    const nextStatement = dayOf(nextBatch, entries.concat(parsed.fresh), parsed.known);
    const dayStands = JSON.stringify(nextStatement) === JSON.stringify(memo.statement);
    const nextMemo = !nothingNew ? { statement: nextStatement } : dayStands ? memo : withDay(nextStatement);
    const [nextResults, aggregateMs] = timed(() => (nothingNew && dayStands ? results : aggregate(nextBatch, currency, nextMemo, companies)));

    const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
    const accepted = sum(good, e => resultOf(e).n);
    const stages = [
      { id: 'parse', rowsIn: sum(good, e => resultOf(e).rowsRead), rowsOut: accepted, ms: round(parseMs) },
      { id: 'dedupe', rowsIn: accepted, rowsOut: sum(merged.receipts, r => r.loaded), ms: round(dedupeMs) },
      {
        id: 'categorise', rowsIn: merged.ledger.n, rowsOut: nextBatch.n, ms: round(categoriseMs),
        distinct: nextBatch.dict.length,
      },
      { id: 'aggregate', rowsIn: nextBatch.n, rowsOut: nextResults.footers.length, ms: round(aggregateMs) },
    ];
    if (parsed.reread.count) stages[0].reread = parsed.reread.count;

    ledger = merged.ledger; batch = nextBatch; learned = nextLearned; memo = nextMemo; results = deepFreeze(nextResults);
    files = merged.files; entries = entries.concat(parsed.fresh); contents = parsed.known;
    const reread = deepFreeze(parsed.reread);
    last = { op: 'ingest', stages: deepFreeze(stages), reread, totalMs: round(now() - start) };
    return state();
  }

  /** The memo of the same rows under another day: what is forecast goes, everything else stands. */
  const withDay = statement => ({ ...memo, statement, forecast: undefined, upstream: undefined, own: undefined, plan: undefined, planRecord: undefined });

  /**
   * What the person says about the day the statement was made: { day, lastRow }, both 'YYYY-MM-DD',
   * where lastRow is the day of the last row it was said of; null takes it back. It counts while the
   * ledger ends with that row, whichever comes first, the answer or the files (a restore gives the
   * answer first). Only the forecasts are made again.
   */
  function setDay(said) {
    if (said === null || said === undefined) answer = null;
    else {
      const day = dayOfIso(said.day), lastRow = dayOfIso(said.lastRow);
      if (Number.isNaN(day) || Number.isNaN(lastRow)) throw new Error('setDay: expected { day, lastRow }, both dates like "2026-06-14", or null.');
      if (day < lastRow) throw new Error('setDay: a statement cannot be older than its last row.');
      answer = { day, lastRow };
    }
    memo = withDay(dayOf(batch, entries, contents));
    results = deepFreeze(aggregate(batch, currency, memo, companies));
    last = { ...last, op: 'setDay' };
    return state();
  }

  /** After a category change only the last two stages run; parse and dedupe are marked skipped. */
  function recategorised(op, recategorise, distinct) {
    const start = now();
    const [, categoriseMs] = timed(recategorise);
    const [nextResults, aggregateMs] = timed(() => aggregate(batch, currency, memo, companies));
    results = deepFreeze(nextResults);
    last = {
      op,
      reread: NO_REREAD,
      stages: deepFreeze([
        skipped('parse'),
        skipped('dedupe'),
        { id: 'categorise', rowsIn: batch.n, rowsOut: batch.n, ms: round(categoriseMs), distinct },
        { id: 'aggregate', rowsIn: batch.n, rowsOut: results.footers.length, ms: round(aggregateMs) },
      ]),
      totalMs: round(now() - start),
    };
    return state();
  }

  /** Replace the override map (merchant → category). Entries that do not name a category are dropped. */
  function setOverrides(map) {
    overrides = cleanOverrides(map);
    return recategorised('setOverrides', () => { learned = categorise(batch, learned?.read); }, batch.dict.length);
  }

  /**
   * Set one override; a category of null or '' lifts it. `distinct` counts the merchant's own
   * descriptions. With learning on, other merchants may follow the correction or stop following it.
   */
  function setOverride(merchant, category) {
    if (typeof merchant !== 'string') throw new Error('setOverride: merchant must be a string.');
    if (overrideTarget(category) === -1) delete overrides[merchant]; else overrides[merchant] = category;
    const code = batch.merchantIndex.get(merchant);
    let distinct = 0;
    if (code !== undefined) for (const merchantCode of batch.merchantOfDesc) if (merchantCode === code) distinct++;
    return recategorised('setOverride', () => {
      // One merchant's rows can be rewritten alone only if no other merchant learns from it.
      if (learning) learned = categorise(batch, learned?.read);
      else applyOverride(batch, merchant, category);
    }, distinct);
  }

  /** Turn learning from the corrections on or off. The corrections themselves are not touched. */
  function setLearning(on) {
    if (typeof on !== 'boolean') throw new Error('setLearning: expected true or false.');
    learning = on;
    return recategorised('setLearning', () => { learned = categorise(batch, learned?.read); }, batch.dict.length);
  }

  /**
   * Where the category of one row comes from, or null if there is no such row:
   *   { row, by, withoutLearning, score, threshold, words, pieces, corrections }
   * `row` is the row as rows() gives it. `by` is 'correction', 'learned', or 'words' (the word
   * list, or its default when no word matched). For a learned category `score` is the model's,
   * `withoutLearning` is the category the word list gives, `words` the words of the description
   * that were compared, `pieces` the description with the words that met a correction marked
   * ({ text, hit }), and `corrections` those corrections, most alike first:
   * { merchant, category, likeness, words }.
   * @param {number} id
   * @returns {import('./types.js').Explanation | null}
   */
  function explain(id) {
    if (!Number.isInteger(id) || id < 0 || id >= batch.n) return null;
    const [row] = toRows(batch, [id]);
    /** @type {import('./types.js').Explanation} */
    const base = { row, by: 'words', withoutLearning: row.category, score: null, threshold: THRESHOLD, words: [], pieces: [], corrections: [] };
    if (Object.hasOwn(overrides, row.merchant)) return { ...base, by: 'correction' };
    if (!row.learned) return base;
    // a row is marked learned only by a model, so there is one
    const model = /** @type {NonNullable<NonNullable<typeof learned>['model']>} */ (learned?.model);
    const words = learnWords(row.description), score = model.predict(words)?.score ?? null;
    const corrections = model.explain(words).map(({ code, ...rest }) => ({ ...rest, category: CATEGORY_NAMES[code] }));
    return {
      ...base,
      by: 'learned',
      withoutLearning: CATEGORY_NAMES[batch.ruleNegOfDesc[batch.desc[id]]],
      score,
      words,
      pieces: markWords(row.description, corrections.flatMap(correction => correction.words)),
      corrections,
    };
  }

  /**
   * The insight sentences contain formatted money, and they are written here, possibly in
   * a worker that never sees the page's own currency setting. The currency belongs to this
   * engine (two engines in one realm do not share it); changing it rebuilds the sentences only.
   */
  function setCurrency(code) {
    if (typeof code !== 'string' || !/^[A-Za-z]{3}$/.test(code)) {
      throw new Error(`setCurrency: expected a 3-letter currency code, got "${code}".`);
    }
    currency = code.toUpperCase();
    results = deepFreeze({ ...results, insights: insightsOf(batch, results, currency) });
    last = { ...last, op: 'setCurrency' };
    return state();
  }

  /**
   * The upstream part of the results again, after the snapshot or an answer changed: no row
   * and no other result is touched, and the stages of the last call stand, as for setCurrency.
   */
  function reupstream(op, forgetMatches) {
    memo.upstream = undefined;
    if (forgetMatches) memo.matches = undefined;
    results = deepFreeze({ ...results, upstream: upstreamOf(batch, companies, memo) });
    last = { ...last, op };
    return state();
  }

  /**
   * Hand in the company snapshot (the parsed data/companies.json, or its text), or null to
   * take it away. A file that cannot be used is refused whole: results.upstream then says
   * 'unavailable' and why, and nothing else changes.
   */
  function setSnapshot(input) {
    companies.file = input === null || input === undefined ? null : readSnapshot(input);
    return reupstream('setSnapshot', true);
  }

  /**
   * The user's answer about the lines of one answer key (upstream.js answerKey: merchant, the company
   * the name pointed to, the name found): a code = "it is this company", null = "none of them",
   * undefined = the answer is taken back and the names decide again.
   */
  function setCompany(answer, code) {
    if (typeof answer !== 'string') throw new Error('setCompany: the answer key must be a string.');
    if (code === undefined) delete companies.choices[answer];
    else {
      if (!answerParts(answer)) throw new Error('setCompany: expected an answer key (merchant, company and name found), as results.upstream gives it.');
      const [[, clean] = []] = Object.entries(cleanChoices({ [answer]: code }));
      if (clean === undefined) throw new Error(`setCompany: expected a securities code like "3382", null or undefined, got "${String(code)}".`);
      companies.choices[answer] = clean;
    }
    return reupstream('setCompany', false);
  }

  /** Replace every answer at once (a restore). Entries that are neither a code nor null are dropped. */
  function setCompanies(map) {
    companies.choices = cleanChoices(map);
    return reupstream('setCompanies', false);
  }

  /** Why each description of a merchant is put with a company, or is not (upstream.js explainMerchant). */
  function explainCompany(merchant) {
    const { file } = companies;
    if (!file?.ok || typeof merchant !== 'string') return [];
    memo.matches ??= matchDescriptions(batch);
    return deepFreeze(explainMerchant(batch, file, companies.choices, memo.matches, merchant));
  }

  /** One page of rows matching a query, see queryRows(). A missing, null or junk query or
   *  page means "no filter" and "the first 50, newest first". The one thing that throws is
   *  a `sign` that is neither 'in' nor 'out', on an empty ledger as on a full one.
   *  Three filters are the engine's own: `company` (a code: the rows counted for it in
   *  results.upstream; '*': for any company), `asked` (a code or '*': the rows of the
   *  questions in results.upstream.maybe), `outside` (a code or '*': the rows of
   *  results.upstream.outside) and `merchants` (a list of merchant keys). With one of the first
   *  three, `answer` (an answer key) narrows it to the rows of one line of the card. */
  function rows(query, page) {
    const isObject = value => value !== null && typeof value === 'object';
    const q = isObject(query) ? query : {};
    /** @type {{ descMask?: Uint8Array, merchantMask?: Uint8Array }} */
    const only = {};
    if (typeof q.company === 'string' || typeof q.asked === 'string' || typeof q.outside === 'string') {
      const { file } = companies;
      const mask = only.descMask = new Uint8Array(batch.dict.length);
      if (file?.ok) {
        const matches = memo.matches ??= matchDescriptions(batch);
        const answer = typeof q.answer === 'string' ? q.answer : null;
        const of = (code, asked, outside = false) => rowMask(batch, file, companies.choices, matches, code, asked, outside, answer);
        const counted = typeof q.company === 'string' ? of(q.company, false) : null;
        const questions = typeof q.asked === 'string' ? of(q.asked, true) : null;
        const elsewhere = typeof q.outside === 'string' ? of(q.outside, false, true) : null;
        // two of them given: no row is in two of these groups at once, so the answer is empty, as it should be
        for (let d = 0; d < mask.length; d++) mask[d] = (counted ? counted[d] : 1) & (questions ? questions[d] : 1) & (elsewhere ? elsewhere[d] : 1);
      }
    }
    if (Array.isArray(q.merchants)) {
      only.merchantMask = new Uint8Array(batch.merchants.length);
      for (const merchant of q.merchants) {
        const code = batch.merchantIndex.get(merchant);
        if (code !== undefined) only.merchantMask[code] = 1;
      }
    }
    return queryRows(batch, q, isObject(page) ? page : {}, only);
  }

  /** What a plan is made of beside the rows: the ledger's own checksum as the seed, and the day it reaches. */
  function planOptions() {
    const through = knownDay(memo.statement);
    return { seed: seedOf(ledger.checksum), months: PLAN.MONTHS, spending: memo.spending ??= readSpending(batch), ...(through !== null && { through }) };
  }

  /**
   * plan.js asks for a history without a gap of more than PLAN.HOLE days between two rows. A day that somebody said can lie
   * further than that after the last row: the months between would count as months in which nothing was bought.
   * @returns {import('./types.js').NoPlan | null}
   */
  function silentTooLong() {
    const { statement } = memo;
    if (!statement || statement.day - statement.lastRow <= PLAN.HOLE) return null;
    return {
      status: 'insufficient', asOf: isoDay(statement.day), complete: 0, required: PLAN.MIN_MONTHS,
      reason: `The last row is ${statement.day - statement.lastRow} days older than the statement. After more than ${PLAN.HOLE} days without a row, the ledger does not show what was spent in the meantime.`,
    };
  }

  /**
   * The months ahead as simulated futures (plan.js), with one bill changed if `change` says so: { merchant, kind: 'cancel' } or
   * { merchant, kind: 'price', amount }. Asked for by the page once the dashboard is drawn, so that an import does not wait for
   * it; the plan without a change is kept until the rows or the day change.
   * @param {import('./types.js').PlanChange | null} [change]
   * @returns {import('./types.js').PlanResult}
   */
  function plan(change = null) {
    if (change === null) return memo.plan ??= deepFreeze(silentTooLong() ?? planAhead(batch, planOptions()));
    const { merchant, kind, amount } = change;
    if (typeof merchant !== 'string' || (kind !== 'cancel' && kind !== 'price')) throw new Error('plan: expected a change like { merchant, kind: "cancel" } or { merchant, kind: "price", amount }.');
    if (kind === 'price' && !(typeof amount === 'number' && amount >= 0 && amount <= 1e9)) throw new Error('plan: the new price must be a number, 0 or more.');
    return deepFreeze(silentTooLong() ?? planAhead(batch, { ...planOptions(), change: { merchant, kind, ...(kind === 'price' && { amount }) } }));
  }

  /** How such plans would have done on this ledger's earlier months. Slower than the plan, so it is a question of its own. */
  const planRecordOf = () => memo.planRecord ??= deepFreeze(planRecord(silentTooLong() ? { ...batch, n: 0 } : batch, planOptions()));

  /** One page of the rows that were refused, in import order. */
  function quarantine(offset = 0, limit = 50) {
    const from = wholeOr(offset, 0), count = wholeOr(limit, 50);
    return { total: ledger.quarantine.length, rows: ledger.quarantine.slice(from, from + count).map(deepFreeze) };
  }

  /** Forget the ledger and the file log, and return the (empty) state like every other call
   *  that changes the data. The override map and the learning switch are the user's and are kept. */
  function reset() { clear(); return state(); }

  const ops = {
    ingest, setOverrides, setOverride, setLearning, setCurrency, setSnapshot, setCompany, setCompanies, setDay,
    rows, explain, explainCompany, plan, planRecord: planRecordOf, quarantine, reset, state,
  };

  /**
   * Message form for the worker: never throws, always answers with the request's id.
   * @param {any} msg  whatever arrived: its shape is checked here, field by field, at run time
   * @returns {import('./types.js').EngineReply}
   */
  function handle(msg) {
    const id = msg?.id;
    try {
      const op = msg?.op;
      if (typeof op !== 'string' || !Object.hasOwn(ops, op)) throw new Error(`Unknown engine op "${op}".`);
      const args = msg.args === undefined ? [] : Array.isArray(msg.args) ? msg.args : [msg.args];
      return { id, ok: true, result: ops[op](...args) };
    } catch (err) {
      return { id, ok: false, error: err?.message ?? String(err) };
    }
  }

  return { ...ops, handle };
}
