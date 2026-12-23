// What a company snapshot must look like before it may be committed here. The format is
// upstream-snapshot@1, written down in Tokyo Comps' docs/SNAPSHOT.md; this is its strict reading,
// used by tools/sync-companies.mjs and CI. (The page's own reader, in src/engine, only has to
// refuse what it cannot use.) No Node imports, so the tests run in the browser too.

export const SCHEMA = 'upstream-snapshot@1';
export const BUDGET = 150_000;
const QUANTILES = ['q10', 'q50', 'q90'];
const TARGETS = ['revenue', 'operating_margin', 'operating_income'];

const isObject = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const isText = x => typeof x === 'string' && x.trim() !== '' && x.length <= 400;
const isNumber = x => typeof x === 'number' && Number.isFinite(x);
const isWhole = x => Number.isSafeInteger(x);
/** A day that exists, as YYYY-MM-DD. */
export const isDay = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x)
  && new Date(`${x}T00:00:00Z`).getTime() > 0 && new Date(`${x}T00:00:00Z`).toISOString().startsWith(x);

/**
 * Everything wrong with a snapshot, as readable lines; an empty list means it may be used.
 * @param {string} text the file as it is
 * @param {{ today?: string }} [options] today as YYYY-MM-DD: a filing from the future is an error
 * @returns {string[]}
 */
export function problems(text, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const found = [];
  const say = (where, what) => { found.push(`${where}: ${what}`); };
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > BUDGET) say('file', `${bytes} bytes, at most ${BUDGET} are allowed`);
  let s;
  try { s = JSON.parse(text); } catch { return [...found, 'file: not JSON']; }
  if (!isObject(s)) return [...found, 'file: not an object'];
  if (s.schema !== SCHEMA) return [...found, `schema: ${JSON.stringify(s.schema)}, expected "${SCHEMA}"`];

  /** Exactly these fields: a missing one breaks the page, an unknown one was never agreed. */
  const fields = (where, object, names) => {
    if (!isObject(object)) { say(where, 'not an object'); return false; }
    for (const name of names) if (!Object.hasOwn(object, name)) say(where, `${name} is missing`);
    for (const name of Object.keys(object)) if (!names.includes(name)) say(where, `${name} is not in the format`);
    return names.every(name => Object.hasOwn(object, name));
  };

  if (!fields('snapshot', s, ['schema', 'synthetic', 'as_of', 'inputs', 'source', 'licence', 'notice', 'sectors', 'record', 'companies'])) return found;
  if (s.synthetic !== false) say('synthetic', 'made-up data may not be committed');
  if (!isDay(s.as_of)) say('as_of', 'not a date');
  if (!isObject(s.inputs) || !Object.values(s.inputs).every(x => /^[0-9a-f]{64}$/.test(x))) say('inputs', 'not a list of SHA-256 sums');
  if (!isText(s.source) || !s.source.includes('EDINET')) say('source', 'must credit EDINET');
  if (!isText(s.licence)) say('licence', 'missing');
  if (!isText(s.notice)) say('notice', 'missing');
  checkRecord();
  if (!isObject(s.sectors) || !Object.values(s.sectors).every(x => isObject(x) && isText(x.en) && isText(x.ja))) {
    say('sectors', 'every sector needs a name in English and Japanese');
    return found;
  }
  if (!Array.isArray(s.companies) || !s.companies.length) return [...found, 'companies: none'];

  let last = '', newest = '';
  for (const c of s.companies) {
    const at = `company ${isObject(c) ? c.code : '?'}`;
    if (!fields(at, c, ['code', 'name_en', 'name_ja', 'sector', 'fy_end', 'filed', 'doc_id', 'standard', 'facts', 'forecast'])) continue;
    if (!/^[1-9][0-9A-Z]{3}$/.test(c.code)) say(at, 'not a TSE code');
    if (!(c.code > last)) say(at, 'out of order or twice');
    last = c.code;
    if (!isText(c.name_en) || !isText(c.name_ja)) say(at, 'a name is missing');
    if (!Object.hasOwn(s.sectors, c.sector)) say(at, `unknown sector ${c.sector}`);
    if (!isDay(c.fy_end) || !isDay(c.filed) || c.filed <= c.fy_end) say(at, 'the report must be filed after the year has ended');
    else if (c.filed > today) say(at, 'filed in the future');
    if (c.filed > newest) newest = c.filed;
    if (!/^S[0-9A-Z]{7}$/.test(c.doc_id)) say(at, 'not an EDINET document id');
    if (!['JGAAP', 'IFRS', 'USGAAP'].includes(c.standard)) say(at, `unknown standard ${c.standard}`);
    checkFacts(at, c.facts);
    if (fields(`${at} forecast`, c.forecast, TARGETS)) for (const t of TARGETS) checkForecast(`${at} ${t}`, c.forecast[t], c, t);
  }
  if (isDay(s.as_of) && s.as_of !== newest) say('as_of', `is ${s.as_of}, the newest filing is from ${newest}`);
  return found;

  function checkFacts(at, f) {
    if (!fields(`${at} facts`, f, ['revenue', 'operating_income', 'operating_margin'])) return;
    if (!isWhole(f.revenue) || f.revenue <= 0) { say(at, 'revenue must be whole yen above zero'); return; }
    if (f.operating_income !== null && !isWhole(f.operating_income)) say(at, 'operating_income must be whole yen or null');
    if ((f.operating_income === null) !== (f.operating_margin === null)) say(at, 'profit and margin must be there together');
    // The margin is the income statement's own, on a revenue that can be narrower than the summary
    // table's (a few shops), so it has to be near profit / revenue, not equal to it.
    else if (f.operating_margin !== null && f.operating_income !== 0) {
      const ratio = f.operating_margin / (f.operating_income / f.revenue);
      if (!(ratio > 0.5 && ratio < 2) && Math.abs(f.operating_margin) > 1e-4) say(at, 'the margin is far from profit / revenue');
    }
  }
  /** record[sector or "all"][target][h]: how often such ranges held. Read by people as "31 of 40 over 4 years". */
  function checkRecord() {
    if (!isObject(s.record)) { say('record', 'not an object'); return; }
    for (const [group, targets] of Object.entries(s.record)) {
      if (group !== 'all' && !Object.hasOwn(s.sectors ?? {}, group)) say(`record ${group}`, 'unknown sector');
      for (const [target, steps] of Object.entries(targets ?? {})) {
        if (!TARGETS.includes(target)) say(`record ${group}`, `unknown target ${target}`);
        for (const [h, r] of Object.entries(steps ?? {})) {
          const at = `record ${group} ${target} ${h}`;
          if (!fields(at, r, ['n', 'companies', 'years', 'inside'])) continue;
          if (![r.n, r.companies, r.years, r.inside].every(isWhole)) say(at, 'must be whole numbers');
          else if (r.companies < 1 || r.companies > r.n || r.n < 1 || r.years < 1 || r.inside < 0 || r.inside > r.n) say(at, `${r.inside} of ${r.n} over ${r.years} years cannot be`);
        }
      }
    }
  }
  function checkForecast(at, f, { fy_end: base }, target) {
    if (f?.status === 'none') {
      if (fields(at, f, ['status', 'reason']) && !isText(f.reason)) say(at, 'no forecast and no reason');
      return;
    }
    if (!fields(at, f, ['status', 'method', 'horizons'])) return;
    if (f.status !== 'ok' || !isText(f.method)) say(at, 'unknown status or no method');
    if (!Array.isArray(f.horizons) || !f.horizons.length) { say(at, 'no horizons'); return; }
    f.horizons.forEach((h, i) => {
      const here = `${at} year ${i + 1}`;
      if (!fields(here, h, ['h', 'fy_end', 'q']) || !fields(here, h.q, QUANTILES)) return;
      if (h.h !== i + 1) say(here, `is marked ${h.h}`);
      // The record of all companies decides whether the page may show a range; a sector's own is extra.
      if (!s.record?.all?.[target]?.[h.h]) say(here, 'a forecast without a record of all companies');
      if (!isDay(h.fy_end) || Number(h.fy_end.slice(0, 4)) !== Number(base.slice(0, 4)) + h.h || h.fy_end.slice(5, 7) !== base.slice(5, 7)) say(here, `cannot end on ${h.fy_end}`);
      const values = QUANTILES.map(q => h.q[q]);
      if (!values.every(isNumber)) say(here, 'a quantile is not a number');
      else if (values.some((v, k) => k > 0 && v < values[k - 1])) say(here, 'the quantiles are out of order');
    });
  }
}
