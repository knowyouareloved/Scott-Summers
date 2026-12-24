// src/client.js: the RPC seam between the page and the engine. These tests use a fake engine
// and a fake worker so they pin the client's own promises: ordering, error passing, and
// "fall back to the same engine in-process and replay what the worker had acknowledged".
import { test, eq, ok } from './harness.js';
import { createClient } from '../src/client.js';
import { prestartWorker, takeWorker, missedEvents } from '../src/engine-worker.js';

// A tiny engine with the real one's handle() envelope: it just remembers what it was told.
function fakeEngine(log = []) {
  const state = { files: [], overrides: {}, currency: 'EUR' };
  const snapshot = () => ({ files: [...state.files], overrides: { ...state.overrides }, currency: state.currency });
  const ops = {
    ingest(files) {
      if (files.every(f => f.text === 'BAD')) throw new Error(`cannot read ${files[0].name}`);
      state.files.push(...files.map(f => `${f.name}:${f.text}`));
      return snapshot();
    },
    setOverrides(map) { state.overrides = { ...map }; return snapshot(); },
    setOverride(merchant, category) { state.overrides[merchant] = category; return snapshot(); },
    setCurrency(code) { state.currency = code; return snapshot(); },
    rows(query, page) { return { total: state.files.length, query, page }; },
    quarantine(offset, limit) { return { total: 0, rows: [], offset, limit }; },
    reset() { state.files = []; },
  };
  return {
    handle({ id, op, args }) {
      log.push(op);
      try { return { id, ok: true, result: ops[op](...args) }; } catch (e) { return { id, ok: false, error: e.message }; }
    },
  };
}

// A worker that answers through a fake engine until told to die.
function fakeWorker({ ready = true } = {}) {
  const listeners = { message: [], error: [], messageerror: [] };
  const engine = fakeEngine();
  const emit = (type, event) => listeners[type].forEach(fn => fn(event));
  const worker = {
    posted: [], terminated: false, hold: false,
    addEventListener: (type, fn) => listeners[type].push(fn),
    postMessage(msg) {
      worker.posted.push(msg);
      if (worker.hold) return; // swallow: the reply never comes
      queueMicrotask(() => emit('message', { data: engine.handle(msg) }));
    },
    terminate() { worker.terminated = true; },
    crash(message = 'boom') { emit('error', { message, preventDefault() {} }); },
  };
  if (ready) queueMicrotask(() => emit('message', { data: { ready: true } }));
  return worker;
}
const withWorkerGlobal = async fn => {
  // The client only tries a worker when the platform has one; Node does not.
  const had = 'Worker' in globalThis, before = globalThis.Worker;
  if (!had) globalThis.Worker = function Worker() {};
  try { return await fn(); } finally { if (!had) delete globalThis.Worker; else globalThis.Worker = before; }
};

test('forceSync runs the engine in-process and never builds a worker', async () => {
  let built = 0;
  const client = createClient({ forceSync: true, createWorker: () => { built++; return fakeWorker(); }, loadEngine: async () => fakeEngine() });
  eq(client.mode, 'in-process');
  const state = await client.ingest([{ name: 'a.csv', text: 'A' }]);
  eq(state.files, ['a.csv:A']);
  eq(built, 0);
  eq(client.fallbackReason, null);
});

test('in-process: File-like objects are read with text(), calls resolve in call order', async () => {
  const client = createClient({ forceSync: true, loadEngine: async () => fakeEngine() });
  const slow = { name: 'slow.csv', text: () => new Promise(r => setTimeout(() => r('S'), 15)) };
  const order = [];
  const p1 = client.ingest([slow]).then(s => { order.push('ingest'); return s; });
  const p2 = client.rows({ category: 'Dining' }, { limit: 5 }).then(r => { order.push('rows'); return r; });
  const [state, rows] = await Promise.all([p1, p2]);
  eq(state.files, ['slow.csv:S']);
  eq(rows, { total: 1, query: { category: 'Dining' }, page: { limit: 5 } });
  eq(order, ['ingest', 'rows']);
});

test('an engine error rejects with its message and the client keeps working', async () => {
  const client = createClient({ forceSync: true, loadEngine: async () => fakeEngine() });
  let message = '';
  await client.ingest([{ name: 'x.csv', text: 'BAD' }]).catch(e => { message = e.message; });
  eq(message, 'cannot read x.csv');
  eq((await client.ingest([{ name: 'b.csv', text: 'B' }])).files, ['b.csv:B']);
});

test('worker mode: requests carry ids and args arrays; replies resolve the right promise', () => withWorkerGlobal(async () => {
  const worker = fakeWorker();
  const client = createClient({ createWorker: () => worker, loadEngine: async () => { throw new Error('must not load in-process'); } });
  eq(client.mode, 'worker');
  const [state, rows] = await Promise.all([client.ingest([{ name: 'a.csv', text: 'A' }]), client.rows({ month: '2026-03' })]);
  eq(state.files, ['a.csv:A']);
  eq(rows.query, { month: '2026-03' });
  eq(worker.posted.map(m => [m.id, m.op]), [[1, 'ingest'], [2, 'rows']]);
  ok(Array.isArray(worker.posted[0].args) && Array.isArray(worker.posted[0].args[0]), 'ingest args are [files]');
  eq(client.mode, 'worker');
}));

test('worker dies: falls back in-process, replays files + overrides + currency, answers what was waiting', () => withWorkerGlobal(async () => {
  const worker = fakeWorker();
  const log = [];
  const client = createClient({ createWorker: () => worker, loadEngine: async () => fakeEngine(log) });
  await client.setOverrides({ netflix: 'Other' });
  await client.setCurrency('JPY');
  await client.ingest([{ name: 'a.csv', text: 'A' }]);
  await client.setOverride('spotify', 'Shopping');
  await client.ingest([{ name: 'b.csv', text: 'B' }]);

  worker.hold = true;                                   // the next request never gets a reply…
  const waiting = client.ingest([{ name: 'c.csv', text: 'C' }]);
  worker.crash('out of memory');                        // …because the worker dies
  const state = await waiting;

  eq(client.mode, 'in-process');
  ok(worker.terminated, 'the dead worker is terminated');
  ok(/out of memory/.test(client.fallbackReason), client.fallbackReason);
  eq(state.files, ['a.csv:A', 'b.csv:B', 'c.csv:C']);
  eq(state.overrides, { netflix: 'Other', spotify: 'Shopping' });
  eq(state.currency, 'JPY');
  // Later calls go to the in-process engine.
  eq((await client.setOverride('dia', 'Groceries')).overrides.dia, 'Groceries');
  eq(log.filter(op => op === 'ingest').length, 3);
}));

test('fallback after reset replays only what is still in the ledger, and keeps overrides', () => withWorkerGlobal(async () => {
  const worker = fakeWorker();
  const client = createClient({ createWorker: () => worker, loadEngine: async () => fakeEngine() });
  await client.ingest([{ name: 'old.csv', text: 'O' }]);
  await client.setOverride('netflix', 'Other');
  await client.reset();
  await client.ingest([{ name: 'new.csv', text: 'N' }]);
  worker.crash();
  const state = await client.setOverride('spotify', 'Other');
  eq(state.files, ['new.csv:N']);
  eq(state.overrides, { netflix: 'Other', spotify: 'Other' });
}));

test('a worker that cannot be constructed, or never starts, falls back', () => withWorkerGlobal(async () => {
  const blocked = createClient({ createWorker: () => { throw new Error('SecurityError'); }, loadEngine: async () => fakeEngine() });
  eq(blocked.mode, 'in-process');
  ok(/SecurityError/.test(blocked.fallbackReason));
  eq((await blocked.ingest([{ name: 'a.csv', text: 'A' }])).files, ['a.csv:A']);

  const silent = fakeWorker({ ready: false });
  silent.hold = true;
  const client = createClient({ createWorker: () => silent, loadEngine: async () => fakeEngine(), readyTimeout: 20 });
  const state = await client.ingest([{ name: 'a.csv', text: 'A' }]);  // answered after the watchdog fires
  eq(client.mode, 'in-process');
  eq(state.files, ['a.csv:A']);
}));

test('close() stops the worker, rejects what was waiting and refuses later calls', () => withWorkerGlobal(async () => {
  const worker = fakeWorker();
  let engines = 0;
  const client = createClient({ createWorker: () => worker, loadEngine: async () => { engines++; return fakeEngine(); } });
  await client.ingest([{ name: 'a.csv', text: 'A' }]);
  worker.hold = true;
  const waiting = client.rows().then(() => 'answered', error => error.message);
  client.close();
  eq(worker.terminated, true);
  eq(await waiting, 'The engine client was closed.');
  eq(await client.ingest([{ name: 'b.csv', text: 'B' }]).then(() => 'answered', error => error.message), 'The engine client was closed.');
  worker.crash();   // a late error from the dead worker starts no in-process engine
  await new Promise(resolve => setTimeout(resolve, 5));
  eq(engines, 0);
}));

// ---- the worker started ahead of the client (src/engine-worker.js) ----
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('a worker started early is the first client\'s worker, and its "ready" from before the client existed still counts', () => withWorkerGlobal(async () => {
  const worker = fakeWorker();
  let started = 0;
  prestartWorker(() => { started++; return worker; });
  prestartWorker(() => { started++; return fakeWorker(); });     // one is waiting already: nothing happens
  await tick();                                                  // it says "ready" to nobody
  const client = createClient({ loadEngine: async () => { throw new Error('must not load in-process'); }, readyTimeout: 20 });
  eq([started, client.mode], [1, 'worker']);
  await new Promise(resolve => setTimeout(resolve, 60));          // well past the watchdog
  eq([client.mode, client.fallbackReason, worker.terminated], ['worker', null, false], 'the early "ready" stopped the watchdog');
  eq((await client.ingest([{ name: 'a.csv', text: 'A' }])).files, ['a.csv:A']);
  eq(worker.posted.map(m => m.op), ['ingest']);
  eq(missedEvents(worker), [], 'handed over once');
  client.close();

  // It is given out once: the next one asked for is another worker.
  const second = fakeWorker({ ready: false });
  prestartWorker(() => second);
  ok(takeWorker() === second);
  eq(missedEvents(second), []);
}));

test('a worker that failed before its client took it makes the client fall back at once, not after the watchdog', () => withWorkerGlobal(async () => {
  const worker = fakeWorker({ ready: false });
  prestartWorker(() => worker);
  worker.crash('failed to load');                               // what a failed module load fires at the Worker object
  const started = Date.now();
  const client = createClient({ loadEngine: async () => fakeEngine(), readyTimeout: 5000 });
  eq((await client.ingest([{ name: 'a.csv', text: 'A' }])).files, ['a.csv:A']);
  eq([client.mode, worker.terminated], ['in-process', true]);
  ok(/failed to load/.test(client.fallbackReason), client.fallbackReason);
  ok(Date.now() - started < 2000, 'it did not wait for the watchdog');
  client.close();
}));

test('starting early does nothing where a worker cannot be made; the client then says why itself', () => withWorkerGlobal(async () => {
  prestartWorker(() => { throw new Error('SecurityError'); });
  const client = createClient({ createWorker: () => { throw new Error('SecurityError'); }, loadEngine: async () => fakeEngine() });
  eq(client.mode, 'in-process');
  ok(/SecurityError/.test(client.fallbackReason));
  // nothing was left waiting by the failed start
  const next = fakeWorker({ ready: false });
  prestartWorker(() => next);
  ok(takeWorker() === next);
  client.close();
}));
