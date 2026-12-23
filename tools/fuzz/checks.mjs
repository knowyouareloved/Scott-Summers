// What must hold for every input tools/fuzz.mjs generates. Each check answers with the rules
// that were broken, [{ rule, detail }], and never throws for anything the engine does: an
// exception the engine lets out is itself a broken rule.
//
// A check takes the input as data ({ kind, files, steps }) and nothing else, so that the same
// function judges a generated case and the pieces the shrinker cuts it down to.
import { createEngine } from '../../src/engine/engine.js';
import { decodeBytes, readInput, utf8Census } from '../../src/engine/decode.js';
import { forecastSpend, FORECAST } from '../../src/engine/forecast.js';
import { buildBatch } from '../../src/engine/batch.js';
import { ledgerFromTransactions } from '../../src/engine/ledger.js';
import { createVault, openSnapshot, compareLedger, ledgerFacts } from '../../src/vault/vault.js';
import { memoryStore } from '../../src/vault/store.js';
import { VaultError } from '../../src/vault/container.js';
import { padCells } from './gen.mjs';
import { CATEGORY_NAMES } from '../../src/categorize.js';

// The two documented refusals of a file: its header row cannot be mapped, or there is none.
const REFUSAL = /Could not find (a date|a description|an amount) column|is empty: there is no header row to read/;
// Which file and line a row was first read from follows the import order by design, so it is
// left out when two import orders are compared. Timings are left out of everything.
const LINEAGE = new Set(['file', 'line', 'id', 'src', 'ids']);
const TIMING = new Set(['ms', 'totalMs']);
const strict = (key, value) => (typeof value === 'number' && !Number.isFinite(value) ? `not finite: ${value}` : value);
const answers = state => JSON.stringify([state.results, state.run.ledger.rows, state.run.ledger.checksum],
  (key, value) => (LINEAGE.has(key) || TIMING.has(key) ? undefined : strict(key, value)));
const fresh = () => createEngine({ currentYear: 2026 });
const balanced = receipt => receipt.rowsRead === receipt.loaded + receipt.duplicates + receipt.quarantined;
const short = error => String(error?.stack ?? error).split('\n').slice(0, 3).join(' ');
const refusedOnly = error => error?.constructor === Error && error.message.split('\n').every(line => REFUSAL.test(line));

/** Import files into a new engine: { engine, state }, { refused } or { threw }. */
function importAll(files, calls = [files]) {
  const engine = fresh();
  try {
    let state;
    for (const call of calls) {
      try { state = engine.ingest(call); } catch (error) { if (!refusedOnly(error)) throw error; }
    }
    return state ? { engine, state } : { refused: true };
  } catch (error) {
    return { threw: short(error) };
  }
}

/** Every finite number in a value, with its path, for "nothing is NaN". */
function nonFinite(value, path = 'results', found = []) {
  if (typeof value === 'number') { if (!Number.isFinite(value)) found.push(`${path} = ${value}`); return found; }
  if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) if (found.length < 3) nonFinite(inner, `${path}.${key}`, found);
  return found;
}

// ---------- one file, and the same file again ----------

function checkOne(file, bad) {
  const add = (rule, detail = '') => bad.push({ rule, detail });
  const one = importAll([file]);
  if (one.threw) { add('an import never throws anything but a documented refusal', one.threw); return null; }
  if (one.refused) return { refused: true };
  const { engine, state } = one, receipt = state.run.files[0];
  if (!balanced(receipt)) add('rows read = loaded + duplicates + quarantined', JSON.stringify(receipt));
  if (state.run.ledger.rows !== receipt.loaded) add('ledger rows = loaded', `${state.run.ledger.rows} and ${receipt.loaded}`);
  const broken = nonFinite(state.results);
  if (broken.length) add('no result is NaN or infinite', broken.join('; '));

  // No quotes and the header on line 1: the rows can be counted without a parser.
  const headers = receipt.format.headers, text = file.text.replace(/^\ufeff/, ''), first = text.split(/[\r\n]/)[0];
  if (!text.includes('"') && first.trimStart().startsWith(headers[0]) && first.includes(headers[1]) && first.includes(headers.at(-1))) {
    const lines = text.split(/\r\n|\n|\r/).slice(1).filter(line => line.replaceAll(receipt.format.delimiter, '').trim() !== '').length;
    if (receipt.rowsRead !== lines) add('rows read = non-blank lines after the header, counted independently', `${receipt.rowsRead} read, ${lines} lines`);
  }
  for (const row of engine.quarantine(0, 1e9).rows) {
    if (!row.reason || !(row.line >= 1) || typeof row.raw !== 'string') { add('a quarantined row has its line, text and reason', JSON.stringify(row).slice(0, 200)); break; }
  }

  let again;
  try { again = engine.ingest([file]); } catch (error) { add('the same file again does not throw', short(error)); }
  if (again) {
    const second = again.run.files[1];
    if (!balanced(second)) add('the same file again: its receipt balances', JSON.stringify(second));
    if (second.loaded !== 0 || second.duplicates !== receipt.loaded) add('the same file again loads nothing', JSON.stringify(second));
    if (answers(again) !== answers(state)) add('the same file again changes no result', `${state.run.ledger.checksum} then ${again.run.ledger.checksum}`);
    if (again.run.quarantine.total !== state.run.quarantine.total) add('the same file again lists no quarantined row twice', `${state.run.quarantine.total} then ${again.run.quarantine.total}`);
  }
  // A clean row added at the end of a plain year-month-day file is always read: nothing
  // before it (an open quote, a NUL, a megabyte of commas) may hide the rest of a file.
  if (headers.join() === 'Date,Description,Amount' && receipt.format.delimiter === ',' && receipt.format.dateOrder === 'ymd' && receipt.format.dateOrderDecided) {
    const longer = importAll([{ name: file.name, text: `${file.text}\n2026-06-15,ZZ SENTINEL 77,-7\n` }]);
    if (longer.threw) add('a file with one more row does not throw', longer.threw);
    else if (longer.refused || longer.engine.rows({ search: 'ZZ SENTINEL 77' }).total !== 1) {
      add('a clean row at the end of a file is loaded, whatever stands before it',
        longer.refused ? 'the file was refused' : JSON.stringify(longer.engine.quarantine(0, 1e9).rows.filter(row => row.raw.includes('SENTINEL')).slice(0, 2)));
    }
  }
  const twice = importAll([file, file]);
  if (twice.threw) add('one file twice in one call does not throw', twice.threw);
  else if (twice.state.run.ledger.checksum !== state.run.ledger.checksum) add('one file twice in one call = once');
  return { state, rows: receipt.rowsRead, loaded: receipt.loaded, reasons: state.run.quarantine.byReason };
}

// ---------- several files, in every order ----------

function permutations(items) {
  if (items.length <= 1) return [items];
  return items.flatMap((item, k) => permutations([...items.slice(0, k), ...items.slice(k + 1)]).map(rest => [item, ...rest]));
}

/** Every order of the files, each in one call and one call per file: one ledger. */
function checkOrders(files, bad, words) {
  const add = (rule, detail = '') => bad.push({ rule, detail });
  const runs = [];
  for (const order of permutations(files)) {
    for (const calls of [[order], order.map(file => [file])]) {
      const run = importAll(order, calls);
      if (run.threw) { add(`${words} do not throw in any order`, `${order.map(file => file.name).join(', ')}: ${run.threw}`); return; }
      runs.push({ ...run, order: `${order.map(file => file.name).join(', ')}${calls.length > 1 ? ' (one call each)' : ''}` });
    }
  }
  if (runs.some(run => run.refused)) {
    if (!runs.every(run => run.refused)) add(`${words} are refused in every order or in none`, runs.filter(run => run.refused).map(run => run.order).join(' | '));
    return;
  }
  const differs = (pick, rule) => {
    const first = pick(runs[0].state), other = runs.find(run => pick(run.state) !== first);
    if (other) add(rule, `${runs[0].order} gives ${String(first).slice(0, 80)}; ${other.order} gives ${String(pick(other.state)).slice(0, 80)}`);
    return Boolean(other);
  };
  if (!differs(state => state.run.ledger.checksum, `${words} give one checksum in every order`)) {
    differs(answers, `${words} give the same dashboard in every order`);
  }
  differs(state => state.run.quarantine.total, `${words} quarantine the same rows in every order`);
  differs(state => JSON.stringify(state.run.totals), `${words} give the same receipt totals in every order`);
  for (const run of runs) if (!run.state.run.files.every(balanced)) { add(`${words}: every receipt balances`, run.order); break; }
}

// ---------- bytes ----------

async function checkBytes(file, bad) {
  const add = (rule, detail = '') => bad.push({ rule, detail });
  let decoded;
  try { decoded = decodeBytes(file.bytes); } catch (error) { add('decoding never throws', short(error)); return null; }
  if (typeof decoded.text !== 'string') { add('decoding gives a string', typeof decoded.text); return null; }
  if (decoded.text.length > file.bytes.length) add('the text is never longer than the bytes', `${decoded.text.length} characters from ${file.bytes.length} bytes`);
  if (decoded.encoding === 'utf-8' && !decoded.marked && decoded.malformed === 0
    && decoded.text !== new TextDecoder('utf-8', { ignoreBOM: true }).decode(file.bytes)) add('valid UTF-8 is read as the platform reads it');
  if (file.bytes.length <= 50_000 && file.bytes.every(byte => byte < 0x80 && byte !== 0) && decoded.text !== String.fromCharCode(...file.bytes)) {
    add('ASCII is read as it is');
  }
  // What a correct reader recovers, where the generator knows it. Windows-1252 bytes that are
  // also well-formed UTF-8 ("Ã©") cannot be told apart by anyone, so they are not asked for.
  if (file.text !== null) {
    const census = utf8Census(file.bytes);
    const ambiguous = file.encoding === 'windows-1252' && census.wellFormed > 0;
    const expected = file.text.replace(/^\ufeff/, '');
    if (!ambiguous && decoded.text.replace(/^\ufeff/, '') !== expected) {
      add(`${file.encoding} is read back as the text that was written`, `read as ${decoded.encoding}: ${JSON.stringify(decoded.text.slice(0, 80))} for ${JSON.stringify(expected.slice(0, 80))}`);
    }
  }
  // ... and the page's own path from a File to the engine.
  let input;
  try { input = await readInput(new Blob([file.bytes])); } catch (error) { add('reading a file never throws', short(error)); return null; }
  return { name: file.name, text: input.text, decoded: input.decoded };
}

// ---------- the vault ----------

const FAST = { iterations: 1, chunkBytes: 257 };   // key stretching is not what is fuzzed here

async function checkVault(files, bad, tamperAt) {
  const add = (rule, detail = '') => bad.push({ rule, detail });
  const blobs = files.map(file => ({ name: file.name, blob: new Blob([file.bytes ?? new TextEncoder().encode(file.text)]) }));
  const read = async list => Promise.all(list.map(async ({ name, blob }) => ({ ...await readInput(blob), name })));
  const before = importAll(await read(blobs));
  if (before.threw) { add('an import never throws anything but a documented refusal', before.threw); return; }
  const run = before.refused ? fresh().state().run : before.state.run;
  const state = { ledger: ledgerFacts(run), settings: { currency: 'EUR', overrides: {}, learning: true }, imports: blobs };
  try {
    const vault = createVault(memoryStore(), FAST);
    await vault.create('correct horse', state);
    const snapshot = new Blob(await vault.snapshot());
    const saved = await openSnapshot(snapshot, 'correct horse');
    const restored = [];
    for (const [k, import_] of saved.imports.entries()) {
      const blob = await import_.file();
      const was = new Uint8Array(await blobs[k].blob.arrayBuffer()), now = new Uint8Array(await blob.arrayBuffer());
      if (was.length !== now.length || was.some((byte, at) => byte !== now[at])) add('a file comes out of the vault byte for byte', `${import_.name}: ${was.length} bytes in, ${now.length} out`);
      restored.push({ name: import_.name, blob });
    }
    const after = importAll(await read(restored));
    if (after.threw) add('the replay of a restored ledger does not throw', after.threw);
    else {
      const verdict = compareLedger(saved.ledger, after.refused ? fresh().state().run : after.state.run);
      if (!verdict.matches) add('the replay rebuilds exactly the ledger that was saved', JSON.stringify(verdict).slice(0, 300));
    }
    // One changed byte anywhere in the file must be noticed, and said as a VaultError.
    const bytes = new Uint8Array(await snapshot.arrayBuffer()), at = tamperAt % bytes.length;
    bytes[at] ^= 1 << (tamperAt % 8);
    try {
      const opened = await openSnapshot(new Blob([bytes]), 'correct horse');
      for (const import_ of opened.imports) await import_.file();
      add('a snapshot with one changed bit does not open', `bit ${tamperAt % 8} of byte ${at} of ${bytes.length}`);
    } catch (error) {
      if (!(error instanceof VaultError)) add('a damaged snapshot is refused as a VaultError', `byte ${at}: ${short(error)}`);
    }
    if ((await openSnapshot(snapshot, 'wrong horse').then(() => 'opened', error => error?.code)) !== 'wrong-passphrase') add('a wrong passphrase is called that');
  } catch (error) {
    add('sealing and opening a ledger does not throw', short(error));
  }
}

// ---------- the forecast and learning ----------

const FORECAST_OPTIONS = [undefined, {}, { horizon: 1 }, { horizon: FORECAST.MAX_HORIZON }, { level: 0.5 }, { level: 0.99 },
  { horizon: 0 }, { horizon: 2.5 }, { horizon: '3' }, { level: 0 }, { level: 1 }, { level: NaN }, { horizon: Infinity }, null];

function checkForecastShape(forecast, bad, where) {
  const add = (rule, detail = '') => bad.push({ rule, detail: `${where}: ${detail}` });
  if (forecast?.status !== 'ok' && forecast?.status !== 'insufficient') { add('a forecast is ok or insufficient', JSON.stringify(forecast).slice(0, 120)); return; }
  if (forecast.status === 'insufficient') {
    if (typeof forecast.reason !== 'string' || forecast.reason.length < 10 || forecast.months.length) add('a refused forecast says why and shows no month', JSON.stringify(forecast).slice(0, 160));
    return;
  }
  const broken = nonFinite(forecast, 'forecast');
  if (broken.length) add('no forecast number is NaN or infinite', broken.join('; '));
  for (const month of [...forecast.months, ...(forecast.currentMonth ? [forecast.currentMonth] : [])]) {
    if (!(month.lo >= 0 && month.lo <= month.point && month.point <= month.hi)) add('0 ≤ lo ≤ point ≤ hi', JSON.stringify(month));
  }
  const current = forecast.currentMonth;
  if (current && !(current.lo >= current.spentSoFar - 0.005)) add('the month in progress cannot end under what is already spent', JSON.stringify(current));
  if (forecast.months.length !== forecast.horizon) add('one forecast per month of the horizon', `${forecast.months.length} for ${forecast.horizon}`);
}

function checkHistory({ files, steps }, bad) {
  const add = (rule, detail = '') => bad.push({ rule, detail });
  const one = importAll(files);
  if (one.threw) { add('an import never throws anything but a documented refusal', one.threw); return; }
  if (one.refused) return;
  const { engine } = one;
  let { state } = one;
  checkForecastShape(state.results.forecast, bad, 'after the import');
  // The forecast on its own, with every kind of option, on the rows the engine holds.
  try {
    const rows = engine.rows({}, { limit: 1e9, order: 'asc' }).rows;
    const batch = buildBatch(ledgerFromTransactions(rows));
    for (const options of FORECAST_OPTIONS) checkForecastShape(forecastSpend(batch, options), bad, `forecastSpend(${JSON.stringify(options)})`);
  } catch (error) {
    add('the forecast never throws, whatever its options', short(error));
  }
  // What a person does next. Everything applied is replayed into a second engine at the end.
  const overrides = {};
  let learning = true, currency = 'EUR';
  const imported = [files];
  for (const step of steps) {
    try {
      const rows = state.run.ledger.rows;
      if (step.op === 'override') {
        const query = step.search ? { search: step.search } : {};
        const matching = rows ? engine.rows(query, { limit: 0 }).total : 0;
        const row = matching ? engine.rows(query, { offset: step.pick % matching, limit: 1 }).rows[0] : null;
        const merchant = row ? row.merchant : 'nobody';
        const known = step.category === null || step.category === '' || CATEGORY_NAMES.includes(step.category);
        try {
          state = engine.setOverride(merchant, step.category);
          if (!known) add('a category that does not exist is refused', String(step.category));
          if (step.category) overrides[merchant] = step.category; else delete overrides[merchant];
        } catch (error) {
          if (known || !/^Unknown category/.test(error.message)) throw error;
        }
      } else if (step.op === 'learning') { state = engine.setLearning(step.on); learning = step.on; }
      else if (step.op === 'currency') { state = engine.setCurrency(step.code); currency = step.code.toUpperCase(); }
      else if (step.op === 'again') {
        const file = files[step.file % files.length];
        // a file that was refused the first time is refused again, and that is not a failure
        try { state = engine.ingest([file]); imported.push([file]); } catch (error) { if (!refusedOnly(error)) throw error; }
      }
      else if (rows) {
        const why = engine.explain(step.pick % rows);
        if (!why || !['correction', 'learned', 'words'].includes(why.by)) add('every row can say where its category comes from', JSON.stringify(why).slice(0, 160));
        if (why?.by === 'learned' && !(why.score >= why.threshold && why.corrections.length)) add('a learned category has a score over the threshold and the corrections behind it', JSON.stringify(why).slice(0, 200));
      }
      checkForecastShape(state.results.forecast, bad, `after ${step.op}`);
      const learned = state.run.learning;
      if (!learning && (learned.merchants || learned.rows)) add('with learning off nothing is learned', JSON.stringify(learned));
      if (!Object.keys(overrides).length && (learned.merchants || learned.rows)) add('without a correction nothing is learned', JSON.stringify(learned));
    } catch (error) {
      add('corrections, the learning switch and the currency never throw', `${JSON.stringify(step)}: ${short(error)}`);
      return;
    }
  }
  // An engine that was told everything at once must agree with the one that was told bit by bit.
  try {
    const second = fresh();
    second.setLearning(learning);
    second.setOverrides(overrides);
    second.setCurrency(currency);
    let expected;
    for (const call of imported) expected = second.ingest(call);
    if (answers(expected) !== answers(state)) {
      const a = answers(expected), b = answers(state);
      let at = 0;
      while (a[at] === b[at]) at++;
      add('an engine told step by step equals one told everything from the start', `…${a.slice(Math.max(0, at - 60), at + 60)}… and …${b.slice(Math.max(0, at - 60), at + 60)}…`);
    }
  } catch (error) {
    add('replaying the same steps into a new engine does not throw', short(error));
  }
}

// ---------- one case ----------

/**
 * Judge one case: { kind, files, steps?, tamperAt? } → { bad: [{ rule, detail }], ...counts }.
 * `kind` is 'import' (one or two text files), 'three' (three text files), 'bytes' (files as
 * bytes), 'vault' or 'history'.
 */
export async function check(input) {
  const bad = [];
  const info = { refused: false, rows: 0, loaded: 0, reasons: {} };
  try {
    if (input.kind === 'import') {
      const [a, b] = input.files;
      const one = checkOne(a, bad);
      if (one) Object.assign(info, { refused: Boolean(one.refused), rows: one.rows ?? 0, loaded: one.loaded ?? 0, reasons: one.reasons ?? {} });
      if (b && !bad.length) checkOrders([a, b], bad, 'two files');
    } else if (input.kind === 'twins') {
      const [plain] = input.files;
      const alone = importAll([plain]);
      if (alone.threw) bad.push({ rule: 'an import never throws anything but a documented refusal', detail: alone.threw });
      else if (!alone.refused) {
        const first = alone.state.run.files[0];
        const padded = { name: `padded-${plain.name}`, text: padCells(plain.text, first.format.delimiter, input.padSeed ?? 1) };
        const both = importAll([plain, padded]);
        const second = both.state?.run.files[1];
        if (both.threw || both.refused || both.state.run.ledger.checksum !== alone.state.run.ledger.checksum || second.loaded !== 0 || second.quarantined !== first.quarantined) {
          bad.push({ rule: 'a statement and the same statement with white space round its cells are one ledger',
            detail: both.threw ?? `${JSON.stringify(padded.text.slice(0, 200))}: ${JSON.stringify(both.refused ? 'refused' : [second, both.engine.quarantine(0, 3).rows]).slice(0, 500)}` });
        }
        Object.assign(info, { rows: first.rowsRead, loaded: first.loaded, reasons: alone.state.run.quarantine.byReason });
      }
    } else if (input.kind === 'three') {
      checkOrders(input.files, bad, 'three files');
    } else if (input.kind === 'bytes') {
      const inputs = [];
      for (const file of input.files) { const read = await checkBytes(file, bad); if (read) inputs.push(read); }
      if (inputs.length === input.files.length && !bad.length) {
        const one = checkOne(inputs[0], bad);
        if (one) Object.assign(info, { refused: Boolean(one.refused), rows: one.rows ?? 0, loaded: one.loaded ?? 0, reasons: one.reasons ?? {} });
      }
    } else if (input.kind === 'vault') {
      await checkVault(input.files, bad, input.tamperAt ?? 0);
    } else if (input.kind === 'history') {
      checkHistory(input, bad);
    } else throw new Error(`unknown kind of case: ${input.kind}`);
  } catch (error) {
    bad.push({ rule: 'the check itself failed', detail: short(error) });
  }
  return { bad, ...info };
}
