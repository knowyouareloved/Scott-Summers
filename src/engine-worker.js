// The engine's worker, and a head start for it.
//
// Opening the page waits longest for two things that do not depend on each other: the page's
// own modules, and the worker, which loads the engine's modules a second time (a worker has
// its own module map). When the worker is created by src/client.js it starts only after the
// last of the page's modules has arrived, and the page then sits idle while it loads. So
// index.html runs src/prestart.js first: one small module that starts the worker while the
// page's modules are still on their way. The client takes that worker when it is created.
//
// A worker speaks as soon as it is ready and reports a failed load at once, whoever listens.
// What it says before the client has taken it is kept here and handed over with it.

const EVENTS = ['message', 'error', 'messageerror'];
const newWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

let early = null;                    // the worker started ahead of its client, until it is taken
const missed = new WeakMap();        // worker → { heard: [{ type, event }], listeners }, until its client listens

/**
 * Start the engine's worker now, for the first client that asks. Does nothing where there are
 * no workers or one is already waiting; if the worker cannot be created, the client finds
 * that out for itself and falls back. `start` is for tests.
 */
export function prestartWorker(start = newWorker) {
  if (early || typeof Worker === 'undefined') return;
  try {
    const worker = start(), heard = [], listeners = {};
    for (const type of EVENTS) {
      listeners[type] = event => {
        if (type === 'error') event.preventDefault?.();   // the client reports it; not the console
        heard.push({ type, event });
      };
      worker.addEventListener(type, listeners[type]);
    }
    missed.set(worker, { heard, listeners });
    early = worker;
  } catch { /* nothing waits; takeWorker() makes one, and the client handles that failing */ }
}

/** A worker for a client: the one started early, the first time, and a new one after that. */
export function takeWorker() {
  const worker = early ?? newWorker();
  early = null;
  return worker;
}

/**
 * The events a worker fired before its client listened, oldest first: [{ type, event }]. The
 * client calls this right after adding its own listeners and treats each as if it had just
 * arrived. Empty for a worker that was not started early, and empty the second time.
 */
export function missedEvents(worker) {
  const kept = missed.get(worker);
  if (!kept) return [];
  missed.delete(worker);
  for (const type of EVENTS) worker.removeEventListener?.(type, kept.listeners[type]);
  return kept.heard;
}
