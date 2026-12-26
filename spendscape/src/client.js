// The page's only door to the engine: promise-based RPC with request ids.
//
// Normally the engine runs in one module worker. If the worker cannot start (old browser,
// blocked module workers, a load error) the client falls back to the *same engine* in-process
// and replays the files and overrides it has seen, so the user loses nothing. The replay reads
// the files again, and a file may have been moved, changed or deleted by then: if it does not
// arrive at the ledger that was last answered, no question is answered from the smaller one.
// `createClient({ forceSync: true })` skips the worker; that also works in Node, for tests.
import { takeWorker, missedEvents } from './engine-worker.js';

const STATE_OPS = new Set(['ingest', 'setOverrides', 'setOverride', 'setLearning', 'setCurrency', 'setSnapshot', 'setCompany', 'setCompanies', 'setDay', 'reset']);
const COMPANY_OPS = new Set(['setCompany', 'setCompanies']);
const OVERRIDE_OPS = new Set(['setOverrides', 'setOverride']);
// How long the worker gets to load its modules before we stop waiting for it.
const READY_TIMEOUT_MS = 8000;
const CLOSED = 'The engine client was closed.';
const LOST = 'The engine stopped and was started again, but the files it read again no longer give the ledger '
  + 'on screen: one was probably moved, changed or deleted since. Choose "New file" and import the files again.';

/** What a state says about its ledger, to compare a replay with; null for an answer that is no state. */
const factsOf = state => (state?.run ? `${state.run.ledger.rows} ${state.run.ledger.checksum} ${state.run.totals.rowsRead}` : null);

// The page's first client gets the worker that index.html started early (src/engine-worker.js).
const defaultWorker = takeWorker;
const defaultEngine = async () => (await import('./engine/engine.js')).createEngine();
// Only the in-process engine reads files on this thread, so their decoder is loaded with it.
const readFile = async f => (await import('./engine/decode.js')).readInput(f);

/**
 * createClient({ forceSync }) → { ingest, setOverrides, setOverride, setLearning, setCurrency, setSnapshot, setCompany,
 *   setCompanies, setDay, rows, explain, explainCompany, plan, planRecord, quarantine, reset, close, mode }
 * Every method returns a Promise of the engine's result. `mode` is 'worker' or 'in-process'.
 * `createWorker` / `loadEngine` / `readyTimeout` exist so tests can inject fakes.
 */
export function createClient(options = {}) {
  const {
    forceSync = false, createWorker = defaultWorker, loadEngine = defaultEngine, readyTimeout = READY_TIMEOUT_MS,
  } = options;
  let mode = 'in-process';
  let fallbackReason = null;
  let worker = null;
  let engine = null;
  let nextId = 0;
  let watchdog = null;
  let closed = false;
  const pending = new Map();     // id → { id, op, args, resolve, reject }, worker mode only
  let journal = [];              // acknowledged state-changing calls, in order: what a new engine must replay
  let facts = null;              // factsOf() the last state that was answered: what the replay must arrive at
  /** @type {Error | null} */
  let lost = null;               // set when it did not: every call fails with this until a reset
  let chain = Promise.resolve(); // in-process requests run one at a time, in order

  // Remember only what is needed to rebuild the engine's state from nothing.
  function record(op, args, result) {
    if (!STATE_OPS.has(op)) return;
    facts = factsOf(result) ?? facts;
    if (op === 'reset') journal = journal.filter(e => e.op !== 'ingest' && e.op !== 'setDay');   // the ledger is gone, and what was said of it
    if (op === 'setOverrides') journal = journal.filter(e => !OVERRIDE_OPS.has(e.op)); // the map was replaced
    if (op === 'setCurrency' || op === 'setLearning' || op === 'setSnapshot' || op === 'setDay') journal = journal.filter(e => e.op !== op);
    if (op === 'setCompanies') journal = journal.filter(e => !COMPANY_OPS.has(e.op));   // the answers were replaced
    journal.push({ op, args });
  }

  async function runOn(target, op, args) {
    if (op === 'ingest') args = [await Promise.all(args[0].map(readFile)), args[1]];
    const reply = target.handle({ id: 0, op, args });
    if (!reply.ok) throw new Error(reply.error);
    return reply.result;
  }

  /** The in-process engine. Made on first use, and in use only once it has been told everything
   *  the worker had acknowledged: if its modules do not load, the next call tries all of it again. */
  async function localEngine() {
    if (engine) return engine;
    const made = await loadEngine();
    for (const { op, args } of journal) await runOn(made, op, args).catch(() => { /* the facts below will tell */ });
    if (facts !== null && factsOf(await runOn(made, 'state', [])) !== facts) lost = new Error(LOST);
    return engine = made;
  }

  function enqueueLocal(req) {
    chain = chain.then(async () => {
      try {
        if (closed) throw new Error(CLOSED);
        const result = await runOn(await localEngine(), req.op, req.args);
        if (closed) throw new Error(CLOSED);
        if (req.op === 'reset') lost = null;             // the ledger that could not be rebuilt is not wanted any more
        if (lost) throw lost;
        record(req.op, req.args, result);
        req.resolve(result);
      } catch (err) {
        req.reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  function fallBack(reason) {
    if (mode === 'in-process' || closed) return;
    mode = 'in-process';
    fallbackReason = reason;
    clearTimeout(watchdog);
    try { worker?.terminate(); } catch { /* already gone */ }
    worker = null;
    // Rebuild what the worker had acknowledged, then answer everything still waiting, in order.
    const waiting = [...pending.values()].sort((a, b) => a.id - b.id);
    pending.clear();
    chain = chain.then(async () => {
      try { await localEngine(); } catch { /* it did not load: each waiting request tries again and reports it */ }
    });
    for (const req of waiting) enqueueLocal(req);
  }

  function onMessage({ data }) {
    if (!data) return;
    if (data.ready) { clearTimeout(watchdog); return; }
    const req = pending.get(data.id);
    if (!req) return;
    pending.delete(data.id);
    if (data.ok) { record(req.op, req.args, data.result); req.resolve(data.result); }
    else req.reject(new Error(data.error));
  }

  if (!forceSync && typeof Worker !== 'undefined') {
    try {
      worker = createWorker();
      mode = 'worker';
      const on = {
        message: onMessage,
        error(e) {
          e.preventDefault?.();
          fallBack(`worker error: ${e.message || 'failed to load'}`);
        },
        messageerror: () => fallBack('worker message could not be read'),
      };
      for (const [type, handler] of Object.entries(on)) worker.addEventListener(type, handler);
      watchdog = setTimeout(() => fallBack('worker did not start in time'), readyTimeout);
      // A worker started ahead of this client may have said "ready", or failed, already.
      for (const { type, event } of missedEvents(worker)) on[type]?.(event);
    } catch (err) {
      mode = 'in-process';
      fallbackReason = `worker could not be created: ${err.message}`;
      worker = null;
    }
  }

  function call(op, args) {
    return new Promise((resolve, reject) => {
      if (closed) return reject(new Error(CLOSED));
      const req = { id: ++nextId, op, args, resolve, reject };
      if (mode !== 'worker') return enqueueLocal(req);
      pending.set(req.id, req);
      try {
        worker.postMessage({ id: req.id, op, args });
      } catch (err) {
        fallBack(`could not post to the worker: ${err.message}`); // answers req in-process
      }
    });
  }

  return {
    /** `about[k]`: { made, opened }, the date of file k and the day it was first opened, 'YYYY-MM-DD' or null. */
    ingest: (files, about) => call('ingest', about ? [[...files], about] : [[...files]]),
    /** The day the statement was made, as the person says it: { day, lastRow }, or null to take it back. */
    setDay: said => call('setDay', [said ?? null]),
    setOverrides: map => call('setOverrides', [{ ...map }]),
    setOverride: (merchant, category) => call('setOverride', [merchant, category]),
    /** Whether similar merchants follow the corrections (src/engine/learn.js). On unless told otherwise. */
    setLearning: on => call('setLearning', [on]),
    /** Insight sentences are formatted inside the engine, so it has to know the display currency. */
    setCurrency: code => call('setCurrency', [code]),
    /** The company snapshot (the parsed data/companies.json, or its text); null takes it away. */
    setSnapshot: snapshot => call('setSnapshot', [snapshot ?? null]),
    /** The user's answer about the lines of one answer key (results.upstream gives it with every line):
     *  a code, null for "none of them", undefined to take it back. */
    setCompany: (answer, code) => call('setCompany', [answer, code]),
    setCompanies: map => call('setCompanies', [{ ...map }]),
    /** Why each description of a merchant is put with a company, or is not. */
    explainCompany: merchant => call('explainCompany', [merchant]),
    rows: (query = {}, page = {}) => call('rows', [query, page]),
    /** Where the category of one row comes from. */
    explain: id => call('explain', [id]),
    /** The months ahead as simulated futures, with one bill changed if `change` says so (engine.js plan). */
    plan: (change = null) => call('plan', [change]),
    planRecord: () => call('planRecord', []),
    quarantine: (offset = 0, limit = 100) => call('quarantine', [offset, limit]),
    reset: () => call('reset', []),
    /**
     * Stop the worker and drop the engine and everything kept for a replay. For a client made
     * for one job (src/ui/vault.js checks a saved copy in a second engine). Calls still waiting,
     * and calls made afterwards, are rejected.
     */
    close() {
      closed = true;
      clearTimeout(watchdog);
      try { worker?.terminate(); } catch { /* already gone */ }
      worker = null;
      engine = null;
      journal = [];
      for (const req of pending.values()) req.reject(new Error(CLOSED));
      pending.clear();
    },
    get mode() { return mode; },
    /** Why the worker is not in use (null when it is, or when forceSync was asked for). */
    get fallbackReason() { return fallbackReason; },
  };
}
