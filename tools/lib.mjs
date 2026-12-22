// Shared by the tools: command-line arguments, a seeded generator, and the interval used
// wherever a rate is reported from a sample.

/** `--name=value` from the command line, or the fallback. */
export const arg = (name, fallback) => {
  const found = process.argv.find(a => a.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
};
/** Whether `--name` was given. */
export const flag = name => process.argv.includes(`--${name}`);

/**
 * mulberry32: a small seeded generator, the one tests/ and bench/ use. Returns a function
 * giving a number in [0, 1), with .int(n), .pick(array) and .chance(p) on it.
 * @param {number} seed
 */
export function rng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  next.int = n => Math.floor(next() * n);
  next.pick = list => list[next.int(list.length)];
  next.chance = p => next() < p;
  return next;
}

/** The 95% Wilson score interval of k successes in n trials, as [low, high] in 0..1. */
export function wilson(k, n) {
  if (n === 0) return [0, 1];
  const z = 1.96, p = k / n, scale = 1 + z * z / n;
  const centre = (p + z * z / (2 * n)) / scale;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / scale;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** 0.8421 → "84.2%". */
export const percent = x => `${(100 * x).toFixed(1)}%`;
