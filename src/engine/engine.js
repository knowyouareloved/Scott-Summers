// The engine: one instance holds one ledger and answers every question the page asks.
//
//   files ─parse→ accepted rows ─dedupe→ ledger ─categorise→ batch ─aggregate→ results
//
// It is synchronous and DOM-free, so the same object runs inside the worker
// (src/worker.js), in-process as the fallback (src/client.js) and under `npm test`.
// Every call that changes the data returns state = { run, results }: `results` is what
// the dashboard draws, `run` is the receipt of how those numbers were produced.
import { parseFile } from './ingest.js';
import { emptyLedger, mergeFile } from './ledger.js';
import { buildBatch, applyOverride, applyOverrides, cleanOverrides, categoryCode, columnBytes, isoDay } from './batch.js';
import { kSummarize, kMonthlyByCategory, kByCategory, kTopMerchants, kDailySpend, kUsedCategories, buildFooters, queryRows } from './kernels.js';
import { kDetectRecurring, kDetectAnomalies, kBuildInsights } from './detect.js';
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
    insights: kBuildInsights(batch, { summary, recurring, anomalies, monthly }),
    footers: buildFooters(batch),
    usedCategories: kUsedCategories(batch),
  };
}

/** A file that could not be read at all still gets a line on the receipt. */
const failedReceipt = (name, size, error) =>
  ({ file: -1, name, size, rowsRead: 0, loaded: 0, duplicates: 0, quarantined: 0, format: null, error });

export function createEngine() {
  let ledger, batch, results, files, overrides = {};
  let last;                                           // { op, stages, totalMs } of the last pipeline run

  function clear() {
    ledger = emptyLedger();
    batch = buildBatch(ledger, overrides);
    results = aggregate(batch);
    files = [];
    last = { op: 'reset', stages: ['parse', 'dedupe', 'categorise', 'aggregate'].map(skipped), totalMs: 0 };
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
        quarantine: { total: ledger.quarantine.length, byReason, sample: ledger.quarantine.slice(0, QUARANTINE_SAMPLE) },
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

    const [parsed, parseMs] = timed(() => inputs.map(input => {
      const name = String(input?.name ?? 'untitled');
      const text = input?.text;
      try {
        if (typeof text !== 'string') throw new Error('The file could not be read as text.');
        return { name, size: text.length, result: parseFile(name, text) };
      } catch (error) {
        return { name, size: typeof text === 'string' ? text.length : 0, error };
      }
    }));
    const good = parsed.filter(p => p.result);
    if (!good.length) {
      if (parsed.length === 1) throw parsed[0].error;
      throw new Error(parsed.map(p => `${p.name}: ${p.error.message}`).join('\n'));
    }

    const [merged, dedupeMs] = timed(() => {
      let next = ledger;
      const receipts = [];
      for (const p of parsed) {
        if (p.error) { receipts.push(failedReceipt(p.name, p.size, p.error.message)); continue; }
        const { ledger: after, receipt } = mergeFile(next, p.result);
        next = after;
        receipts.push(receipt);
      }
      return { ledger: next, receipts };
    });

    const [nextBatch, categoriseMs] = timed(() => buildBatch(merged.ledger, overrides));
    const [nextResults, aggregateMs] = timed(() => aggregate(nextBatch));

    const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
    const accepted = sum(good, p => p.result.n);
    const stages = [
      { id: 'parse', rowsIn: sum(good, p => p.result.rowsRead), rowsOut: accepted, ms: round(parseMs) },
      { id: 'dedupe', rowsIn: accepted, rowsOut: sum(merged.receipts, r => r.loaded), ms: round(dedupeMs) },
      { id: 'categorise', rowsIn: merged.ledger.n, rowsOut: nextBatch.n, ms: round(categoriseMs), distinct: nextBatch.dict.length },
      { id: 'aggregate', rowsIn: nextBatch.n, rowsOut: nextResults.footers.length, ms: round(aggregateMs) },
    ];

    ledger = merged.ledger; batch = nextBatch; results = nextResults;
    files.push(...merged.receipts);
    last = { op: 'ingest', stages, totalMs: round(now() - start) };
    return state();
  }

  /** After a category change only the last two stages run; parse and dedupe are marked skipped. */
  function recategorised(op, recategorise, distinct) {
    const start = now();
    const [, categoriseMs] = timed(recategorise);
    const [nextResults, aggregateMs] = timed(() => aggregate(batch));
    results = nextResults;
    last = {
      op,
      stages: [
        skipped('parse'),
        skipped('dedupe'),
        { id: 'categorise', rowsIn: batch.n, rowsOut: batch.n, ms: round(categoriseMs), distinct },
        { id: 'aggregate', rowsIn: batch.n, rowsOut: results.footers.length, ms: round(aggregateMs) },
      ],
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
    results = { ...results, insights: kBuildInsights(batch, { summary, recurring, anomalies, monthly }) };
    return state();
  }

  /** One page of rows matching a query, see queryRows(). */
  const rows = (query, page) => queryRows(batch, query, page);

  /** One page of the rows that were refused, in import order. */
  function quarantine(offset = 0, limit = 50) {
    const from = Math.max(0, offset);
    return { total: ledger.quarantine.length, rows: ledger.quarantine.slice(from, from + Math.max(0, limit)) };
  }

  /** Forget the ledger and the file log. The override map is the user's and is kept. */
  function reset() { clear(); }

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
