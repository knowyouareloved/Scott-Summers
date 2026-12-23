// Loaded by index.html ahead of src/app.js, and deliberately tiny: it starts the engine's
// worker while the page's modules are still loading (src/engine-worker.js says why).
// "?engine=sync" asks for the engine on the main thread, so no worker is started for it.
import { prestartWorker } from './engine-worker.js';

if (new URLSearchParams(location.search).get('engine') !== 'sync') prestartWorker();
