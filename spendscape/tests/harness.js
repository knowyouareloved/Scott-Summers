// Zero-dependency test harness shared by every suite.
// Suites import { test, eq, ok, close } and register tests at module load;
// a runner (tests/run.mjs for Node, tests/index.html for the browser) imports the suites and calls runTests().

const tests = [];
let currentSuite = '';

/** Called by the runner before importing a suite so failures can name their file. */
export const suite = name => { currentSuite = name; };

export const test = (name, fn) => tests.push({ suite: currentSuite, name, fn });

// JSON.stringify alone prints NaN and Infinity as null, so a kernel returning NaN where the
// oracle returns null would pass. Non-finite numbers are spelled out instead.
const strict = (key, v) => (typeof v === 'number' && !Number.isFinite(v) ? `\u0000${v}` : v);
export const eq = (actual, expected, msg = '') => {
  const a = JSON.stringify(actual, strict), e = JSON.stringify(expected, strict);
  if (a !== e) throw new Error(`${msg} expected ${e}, got ${a}`);
};
export const ok = (cond, msg = 'assertion failed') => { if (!cond) throw new Error(msg); };
export const close = (a, b, eps = 0.01) => ok(Math.abs(a - b) < eps, `expected ≈${b}, got ${a}`);
export const throws = (fn, re = /./, msg = 'expected an error') => {
  let err = null;
  try { fn(); } catch (e) { err = e; }
  ok(err && re.test(err.message), `${msg}${err ? `, got "${err.message}"` : ''}`);
};

export async function runTests(log = console.log) {
  let passed = 0;
  const failures = [];
  for (const t of tests) {
    const label = t.suite ? `${t.suite} › ${t.name}` : t.name;
    try { await t.fn(); passed++; log(`✓ ${label}`); }
    catch (e) { failures.push(label); log(`✗ ${label}\n    ${e.message}`); }
  }
  log(`\n${passed}/${tests.length} passed`);
  return { passed, failed: failures.length, failures, total: tests.length };
}
