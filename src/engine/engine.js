// The engine: one instance holds one ledger and answers every question the page asks.
//
//   files ─parse→ accepted rows ─dedupe→ ledger ─categorise→ batch ─aggregate→ results
//
// It is synchronous and DOM-free, so the same object runs inside the worker
// (src/worker.js), in-process as the fallback (src/client.js) and under `npm test`.
// Every call that changes the data (ingest, setOverrides, setOverride, setCurrency, reset)
// returns state = { run, results }: `results` is what the dashboard draws, `run` is the
// receipt of how those numbers were produced. What is handed out is frozen, not copied: the
// in-process fallback gives these very objects to the page, and a caller that could write
// to them would be editing the engine's own answers.
//
// Files of one ledger are read consistently. A file whose own rows do not show its date
// order or decimal mark (see ingest.js) borrows them from files that do:
//   - from the decided files with the same header row, if those agree with each other;
//   - for the date order only, otherwise from all decided day/month or month/day files, if
//     those agree (people's banks tend to share a date habit; a decimal mark is not borrowed
//     across different layouts, where the parser's own default is the better guess);
//   - otherwise the parser's default, and the file's receipt says what was assumed.
// "The decided files" means every file imported so far, in this call or an earlier one, so
// the reading of a file depends on the set of files and never on their order. The price:
// when a later import settles (or unsettles) an earlier undecided file, that file is read
// again from its kept scan and the ledger is rebuilt from every file's rows. For that the
// engine keeps each file's parsed rows (about 20 bytes a row on top of the ledger) and, for
// undecided files only, the scan itself (about the size of the file's text).
// Limitation, stated plainly: a file that is ambiguous and is the only thing imported so far
// is shown under the default (day/month/year, "1,234" = 1234) with a note on its receipt,
// and its numbers change if a later file proves the other reading.
import { scanFile } from './ingest.js';
import { emptyLedger, mergeFile } from './ledger.js';
import { buildBatch, applyOverride, applyOverrides, cleanOverrides, categoryCode, columnBytes, isoDay } from './batch.js';
import { kSummarize, kMonthlyByCategory, kByCategory, kTopMerchants, kDailySpend, kUsedCategories, buildFooters, queryRows } from './kernels.js';
import { kDetectRecurring, kDetectAnomalies, kBuildInsights, completeMonths } from './detect.js';
import { setCurrency as setInsightCurrency } from '../analyze.js';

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

/** Every dashboard number, from the columns. */
function aggregate(batch) {
  const summary = kSummarize(batch);
  const monthly = kMonthlyByCategory(batch);
  const recurring = kDetectRecurring(batch);
  const anomalies = kDetectAnomalies(batch);
  return {
    summary,
    monthly,
    byCategory: kByCategory(batch),
    topMerchants: kTopMerchants(batch),
    daily: kDailySpend(batch),
    recurring,
    anomalies,
    insights: kBuildInsights(batch, { summary, recurring, anomalies, monthly: completeMonths(batch, monthly) }),
    footers: buildFooters(batch),
    usedCategories: kUsedCategories(batch),
  };
}

/** A file that could not be read at all still gets a line on the receipt. */
const failedReceipt = (name, size, error) =>
  ({ file: -1, name, size, rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0, format: null, error });

/** Freeze a plain value all the way down, once. Typed arrays are left alone (they cannot be
 *  frozen); nothing that is handed out contains one. */
function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || ArrayBuffer.isView(value) || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const k of Object.keys(value)) deepFreeze(value[k]);
  return value;
}

const headerKey = headers => headers.map(h => h.trim().toLowerCase()).join('\u0001');

/**
 * What an undecided file should borrow, given every file imported so far (see the header
 * comment). Returns the hints for ParsedFile.resolve; an empty object means "use the default".
 */
function hintsFor(entry, all) {
  const hints = {};
  for (const field of ['dateOrder', 'decimal']) {
    if (!entry.needs[field]) continue;
    const decides = e => e !== entry && !e.error && e.evidence[field] !== null && (field !== 'dateOrder' || e.evidence.dateOrder !== 'ymd');
    let pool = all.filter(e => decides(e) && e.key === entry.key);
    if (!pool.length && field === 'dateOrder') pool = all.filter(decides);
    if (!pool.length) continue;
    const values = new Set(pool.map(e => e.evidence[field]));
    if (values.size > 1) { hints[`${field}Conflict`] = true; continue; }
    const names = [...new Set(pool.map(e => e.name))].sort();
    hints[field] = pool[0].evidence[field];
    hints[`${field}From`] = names.length === 1 ? names[0] : `${names[0]} and ${names.length - 1} other ${names.length === 2 ? 'file' : 'files'}`;
  }
  return hints;
}

export function createEngine() {
  let ledger, batch, results, files, overrides = {};
  // One entry per imported file, in import order: { name, size, error } for a file that
  // could not be read, otherwise { name, size, key, evidence, needs, scan, applied, result }.
  // `scan` (the ParsedFile) is kept only while the file is undecided; `applied` is the hints
  // its current `result` was read under, as a string.
  let entries;
  let last;                                           // { op, stages, totalMs } of the last pipeline run

  function clear() {
    ledger = emptyLedger();
    batch = buildBatch(ledger, overrides);
    results = deepFreeze(aggregate(batch));
    files = [];
    entries = [];
    last = { op: 'reset', stages: deepFreeze(['parse', 'dedupe', 'categorise', 'aggregate'].map(skipped)), totalMs: 0 };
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
        quarantine: { total: ledger.quarantine.length, byReason, sample: ledger.quarantine.slice(0, QUARANTINE_SAMPLE).map(deepFreeze) },
        totalMs: last.totalMs,
      },
      results,
    };
  }

  /**
   * Parse and merge files into the ledger, then recompute everything.
   * Nothing is committed until every step has succeeded, so a throw leaves the engine
   * exactly as it was. A file whose header cannot be mapped is reported on the receipt
   * (error + zero counts) as long as at least one other file in the call loads.
   */
  function ingest(inputs) {
    if (!Array.isArray(inputs) || !inputs.length) throw new Error('Nothing to import: expected a list of { name, text } files.');
    const start = now();

    // parse: scan the new files, then settle the format of every undecided file, old and new
    const [parsed, parseMs] = timed(() => {
      const fresh = inputs.map(input => {
        const name = String(input?.name ?? 'untitled');
        const text = input?.text;
        try {
          if (typeof text !== 'string') throw new Error('The file could not be read as text.');
          const scan = scanFile(name, text);
          return { name, size: text.length, key: headerKey(scan.headers), evidence: scan.evidence, needs: scan.needs, scan, applied: null, result: null };
        } catch (error) {
          return { name, size: typeof text === 'string' ? text.length : 0, error };
        }
      });
      if (!fresh.some(e => !e.error)) return { fresh };
      const all = entries.concat(fresh);
      let reread = 0;
      for (let k = 0; k < all.length; k++) {
        const e = all[k];
        if (e.error || !e.scan) continue;                     // unreadable, or decided long ago
        const hints = hintsFor(e, all), applied = JSON.stringify(hints);
        if (applied === e.applied) continue;
        if (e.result) reread++;                               // an earlier file reads differently now
        const undecided = e.needs.dateOrder || e.needs.decimal;
        all[k] = { ...e, applied, result: e.scan.resolve(hints), scan: undecided ? e.scan : null };
      }
      return { fresh: all.slice(entries.length), all, reread };
    });
    const good = parsed.fresh.filter(e => !e.error);
    if (!good.length) {
      if (parsed.fresh.length === 1) throw parsed.fresh[0].error;
      throw new Error(parsed.fresh.map(e => `${e.name}: ${e.error.message}`).join('\n'));
    }

    // dedupe: merge the new files, or every file again if an earlier one was re-read
    const [merged, dedupeMs] = timed(() => {
      const rebuilt = parsed.reread > 0;
      let next = rebuilt ? emptyLedger() : ledger;
      const receipts = [];
      for (const e of rebuilt ? parsed.all : parsed.fresh) {
        if (e.error) { receipts.push(deepFreeze(failedReceipt(e.name, e.size, e.error.message))); continue; }
        const { ledger: after, receipt } = mergeFile(next, e.result);
        next = after;
        receipts.push(deepFreeze(receipt));
      }
      return { ledger: next, files: rebuilt ? receipts : files.concat(receipts), receipts: receipts.slice(-parsed.fresh.length) };
    });

    const [nextBatch, categoriseMs] = timed(() => buildBatch(merged.ledger, overrides));
    const [nextResults, aggregateMs] = timed(() => aggregate(nextBatch));

    const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
    const accepted = sum(good, e => e.result.n);
    const stages = [
      { id: 'parse', rowsIn: sum(good, e => e.result.rowsRead), rowsOut: accepted, ms: round(parseMs) },
      { id: 'dedupe', rowsIn: accepted, rowsOut: sum(merged.receipts, r => r.loaded), ms: round(dedupeMs) },
      { id: 'categorise', rowsIn: merged.ledger.n, rowsOut: nextBatch.n, ms: round(categoriseMs), distinct: nextBatch.dict.length },
      { id: 'aggregate', rowsIn: nextBatch.n, rowsOut: nextResults.footers.length, ms: round(aggregateMs) },
    ];
    // Earlier files that were read again because this import settled their format.
    if (parsed.reread) stages[0].reread = parsed.reread;

    ledger = merged.ledger; batch = nextBatch; results = deepFreeze(nextResults);
    files = merged.files; entries = parsed.all;
    last = { op: 'ingest', stages: deepFreeze(stages), totalMs: round(now() - start) };
    return state();
  }

  /** After a category change only the last two stages run; parse and dedupe are marked skipped. */
  function recategorised(op, recategorise, distinct) {
    const start = now();
    const [, categoriseMs] = timed(recategorise);
    const [nextResults, aggregateMs] = timed(() => aggregate(batch));
    results = deepFreeze(nextResults);
    last = {
      op,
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
    return recategorised('setOverrides', () => applyOverrides(batch, overrides), batch.dict.length);
  }

  /** Set one override; a category of null or '' lifts it. `distinct` counts the descriptions rewritten. */
  function setOverride(merchant, category) {
    if (typeof merchant !== 'string') throw new Error('setOverride: merchant must be a string.');
    const lift = category == null || category === '';
    if (!lift && categoryCode(category) === -1) throw new Error(`Unknown category "${category}".`);
    if (lift) delete overrides[merchant]; else overrides[merchant] = category;
    const m = batch.merchantIndex.get(merchant);
    let distinct = 0;
    if (m !== undefined) for (let d = 0; d < batch.merchantOfDesc.length; d++) if (batch.merchantOfDesc[d] === m) distinct++;
    return recategorised('setOverride', () => applyOverride(batch, merchant, category), distinct);
  }

  /**
   * The insight sentences contain formatted money, and the formatter's currency lives in
   * src/analyze.js of whichever realm the engine runs in (the worker never sees the
   * page's setCurrency call). This sets it here and rebuilds the sentences only.
   */
  function setCurrency(code) {
    if (typeof code !== 'string' || !/^[A-Za-z]{3}$/.test(code)) throw new Error(`setCurrency: expected a 3-letter currency code, got "${code}".`);
    setInsightCurrency(code.toUpperCase());
    const { summary, recurring, anomalies, monthly } = results;
    results = deepFreeze({ ...results, insights: kBuildInsights(batch, { summary, recurring, anomalies, monthly: completeMonths(batch, monthly) }) });
    return state();
  }

  /** One page of rows matching a query, see queryRows(). A missing, null or junk query or
   *  page means "no filter" and "the first 50, newest first"; it never throws for that. */
  function rows(query, page) {
    const q = query !== null && typeof query === 'object' ? query : {};
    const p = page !== null && typeof page === 'object' ? page : {};
    const clean = {};
    if (Number.isFinite(p.offset)) clean.offset = Math.max(0, Math.floor(p.offset));
    if (Number.isFinite(p.limit)) clean.limit = Math.max(0, Math.floor(p.limit));
    if (p.order === 'asc' || p.order === 'desc') clean.order = p.order;
    return queryRows(batch, q, clean);
  }

  /** One page of the rows that were refused, in import order. */
  function quarantine(offset = 0, limit = 50) {
    const from = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
    const count = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 50;
    return { total: ledger.quarantine.length, rows: ledger.quarantine.slice(from, from + count).map(deepFreeze) };
  }

  /** Forget the ledger and the file log, and return the (empty) state like every other call
   *  that changes the data. The override map is the user's and is kept. */
  function reset() { clear(); return state(); }

  const ops = { ingest, setOverrides, setOverride, setCurrency, rows, quarantine, reset, state };

  /** Message form for the worker: never throws, always answers with the request's id. */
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
