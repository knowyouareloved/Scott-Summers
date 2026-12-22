// The page's only door to the engine: promise-based RPC with request ids.
//
// Normally the engine runs in one module worker. If the worker cannot start (old browser,
// blocked module workers, a load error) the client falls back to the *same engine* in-process
// and replays the files and overrides it has seen, so the user loses nothing.
// `createClient({ forceSync: true })` skips the worker; that also works in Node, for tests.
import { takeWorker, missedEvents } from './engine-worker.js';

const STATE_OPS = new Set(['ingest', 'setOverrides', 'setOverride', 'setLearning', 'setCurrency', 'reset']);
const OVERRIDE_OPS = new Set(['setOverrides', 'setOverride']);
// How long the worker gets to load its modules before we stop waiting for it.
const READY_TIMEOUT_MS = 8000;
const CLOSED = 'The engine client was closed.';

// The page's first client gets the worker that index.html started early (src/engine-worker.js).
const defaultWorker = takeWorker;
const defaultEngine = async () => (await import('./engine/engine.js')).createEngine();
// Only the in-process engine reads files on this thread, so their decoder is loaded with it.
const readFile = async f => (await import('./engine/decode.js')).readInput(f);

/**
 * createClient({ forceSync }) → { ingest, setOverrides, setOverride, setLearning, setCurrency, rows, explain, quarantine, reset, close, mode }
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
  let chain = Promise.resolve(); // in-process requests run one at a time, in order

  // Remember only what is needed to rebuild the engine's state from nothing.
  function record(op, args) {
    if (!STATE_OPS.has(op)) return;
    if (op === 'reset') journal = journal.filter(e => e.op !== 'ingest');        // the ledger is gone
    if (op === 'setOverrides') journal = journal.filter(e => !OVERRIDE_OPS.has(e.op)); // the map was replaced
    if (op === 'setCurrency' || op === 'setLearning') journal = journal.filter(e => e.op !== op);
    journal.push({ op, args });
  }

  async function runLocal(op, args) {
    if (op === 'ingest') args = [await Promise.all(args[0].map(readFile))];
    const reply = engine.handle({ id: 0, op, args });
    if (!reply.ok) throw new Error(reply.error);
    return reply.result;
  }

  function enqueueLocal(req) {
    chain = chain.then(async () => {
      try {
        if (!engine) engine = await loadEngine();
        const result = await runLocal(req.op, req.args);
        record(req.op, req.args);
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
    const replay = journal;
    chain = chain.then(async () => {
      try {
        engine = await loadEngine();
        for (const { op, args } of replay) await runLocal(op, args).catch(() => { /* it failed the first time too */ });
      } catch { /* loadEngine failed: each waiting request reports it below */ }
    });
    for (const req of waiting) enqueueLocal(req);
  }

  function onMessage({ data }) {
    if (!data) return;
    if (data.ready) { clearTimeout(watchdog); return; }
    const req = pending.get(data.id);
    if (!req) return;
    pending.delete(data.id);
    if (data.ok) { record(req.op, req.args); req.resolve(data.result); }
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
    ingest: files => call('ingest', [[...files]]),
    setOverrides: map => call('setOverrides', [{ ...map }]),
    setOverride: (merchant, category) => call('setOverride', [merchant, category]),
    /** Whether similar merchants follow the corrections (src/engine/learn.js). On unless told otherwise. */
    setLearning: on => call('setLearning', [on]),
    /** Insight sentences are formatted inside the engine, so it has to know the display currency. */
    setCurrency: code => call('setCurrency', [code]),
    rows: (query = {}, page = {}) => call('rows', [query, page]),
    /** Where the category of one row comes from. */
    explain: id => call('explain', [id]),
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
