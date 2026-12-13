// Worker shell. The engine does all the work; this file only moves messages, so the same
// engine can run in-process (src/client.js) when a worker is not available.
import { createEngine } from './engine/engine.js';

const engine = createEngine();

// Files arrive as File handles and are read here, off the main thread.
const readFile = async f => (typeof f.text === 'function' ? { name: f.name, text: await f.text() } : f);

async function answer(msg) {
  try {
    if (msg.op === 'ingest') msg = { ...msg, args: [await Promise.all(msg.args[0].map(readFile))] };
    self.postMessage(engine.handle(msg));
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, error: err?.message ?? String(err) });
  }
}

// Reading a file is async, so requests are chained to keep them in arrival order.
let queue = Promise.resolve();
self.onmessage = e => { queue = queue.then(() => answer(e.data)); };

// Tells the client the module graph loaded; until this arrives it may still fall back.
self.postMessage({ ready: true });
