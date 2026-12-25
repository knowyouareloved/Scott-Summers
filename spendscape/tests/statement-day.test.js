// The day a statement was made: where it is read from, when it is believed, and that nothing but the
// forecasts depends on it. Each way a source can be wrong (src/engine/statement-day.js) has a test.
import { test, eq, ok, throws } from './harness.js';
import { daysWritten, claimOf, statementDay, longestSilence } from '../src/engine/statement-day.js';
import { dayOfIso, isoDay } from '../src/engine/calendar.js';
import { createEngine } from '../src/engine/engine.js';
import { createClient } from '../src/client.js';
import { memoryStore } from '../src/vault/store.js';
import { createVault, ledgerFacts } from '../src/vault/vault.js';
import { fileDays, dayText, dayName } from '../src/ui/statement-day.js';
import { storedDay } from '../src/ui/helpers.js';

const D = dayOfIso;
const written = text => daysWritten(text).map(days => days.map(isoDay).join(' or '));

test('statement day: dates are read from names and titles the ways people and banks write them', () => {
  for (const [text, expected] of /** @type {[string, string[]][]} */ ([
    ['cuenta-corriente_2025-10-01_2026-02-14.csv', ['2025-10-01', '2026-02-14']],
    ['movimientos_15-01-2026_20-06-2026.csv', ['2026-01-15', '2026-06-20']],
    ['statement_05-25-2026_09-30-2026.csv', ['2026-05-25', '2026-09-30']],
    ['export_20260614.csv', ['2026-06-14']],
    ['export-20260614123005 (1).csv', ['2026-06-14']],
    ['ACTIVITY_14062026.csv', ['2026-06-14']],
    ['05-06-2026.csv', ['2026-06-05 or 2026-05-06']],
    ['Movimientos del 1 al 14 de junio de 2026', ['2026-06-14']],
    ['Statement date: June 14, 2026', ['2026-06-14']],
    ['Kontoauszug 14.06.2026 10:05', ['2026-06-14']],
    ['明細 2026年6月14日', ['2026-06-14']],
    ['2026_6_4_ledger', ['2026-06-04']],
    // not a day: a month, a version, an account number, a day the calendar does not have
    ['tokyo-demo_2026-06_2026-11.csv', []], ['bank 01-02-03.csv', []], ['account 1234567890.csv', []], ['card 4000 1234.csv', []],
    ['2026-02-30.csv', []], ['statement.csv', []], ['', []], ['99999999.csv', []],
  ])) eq(written(text), expected, `"${text}":`);
});

const file = about => ({ name: 'a.csv', titles: [], lastRow: D('2026-06-12'), made: null, opened: null, ...about, ...(about.made && { made: D(about.made) }), ...(about.opened && { opened: D(about.opened) }) });
const claim = about => { const found = claimOf(file(about)); return found && `${isoDay(found.day)} ${found.source}`; };

test('statement day: the earliest day that is not before the last row, from any source', () => {
  eq(claim({}), null, 'nothing says anything;');
  eq(claim({ made: '2026-06-14' }), '2026-06-14 file');
  // The period of a monthly statement ends before the day it was downloaded.
  eq(claim({ titles: ['Period 01/06/2026 to 13/06/2026', 'Downloaded 02/07/2026'], made: '2026-07-02' }), '2026-06-13 title');
  eq(claim({ name: 'x_2026-06-01_2026-06-13.csv', made: '2026-07-02' }), '2026-06-13 name');
  // The period asked for can end after the day it was asked: nobody has rows of a day to come.
  eq(claim({ name: 'x_2026-06-01_2026-06-30.csv', made: '2026-06-14' }), '2026-06-14 file');
  // A copy made later keeps the name's day; days before the last row, such as an opening date, say nothing.
  eq(claim({ name: 'x_2026-06-14.csv', made: '2026-09-01' }), '2026-06-14 name');
  eq(claim({ titles: ['Account opened 03/02/2019'], made: '2026-06-14' }), '2026-06-14 file');
  // The day it was opened is a limit and never an answer.
  eq(claim({ opened: '2026-06-14' }), null);
  eq(claim({ name: 'x_2026-06-30.csv', opened: '2026-06-14' }), null, 'a day after it was opened;');
  eq(claim({ made: '2026-06-20', opened: '2026-06-14' }), '2026-06-14 file', 'a clock that ran ahead;');
  // "10-06" and "06-10": both are possible only if both lie between the last row and today.
  eq(claim({ lastRow: D('2026-06-05'), name: '10-06-2026.csv', opened: '2026-06-20' }), '2026-06-10 name', 'October has not come yet;');
  eq(claim({ lastRow: D('2026-06-05'), name: '10-06-2026.csv', opened: '2026-12-01' }), null, 'June or October;');
});

const daily = (from, to, step = 1) => { const days = []; for (let d = D(from); d <= D(to); d += step) days.push(d); return days; };
const decide = (days, files, answer = null) => {
  const found = statementDay({ day: days, n: days.length }, files.map(file), answer && { day: D(answer.day), lastRow: D(answer.lastRow) });
  return found && `${isoDay(found.day)} ${found.source}${found.asked ? ` (asks ${isoDay(found.asked.day)})` : ''}`;
};

test('statement day: a day is believed only if this ledger has been that quiet before', () => {
  const everyDay = daily('2026-01-01', '2026-06-12'), weekly = daily('2026-01-02', '2026-06-12', 7);
  eq(longestSilence(everyDay, everyDay.length), 3, 'three days are believed in any ledger;');
  eq(longestSilence(weekly, weekly.length), 7);
  eq(decide(everyDay, [{ made: '2026-06-15' }]), '2026-06-15 file');
  eq(decide(everyDay, [{ made: '2026-06-16' }]), '2026-06-12 row (asks 2026-06-16)');
  eq(decide(weekly, [{ lastRow: weekly.at(-1), made: '2026-06-18' }]), '2026-06-18 file');
  // An old export opened months later, its date lost on the way: never silently today.
  eq(decide(everyDay, [{ made: '2026-12-25', opened: '2026-12-25' }]), '2026-06-12 row (asks 2026-12-25)');
  // What the export itself says is taken up to a month after the last row, and no further.
  eq(decide(everyDay, [{ name: 'x_2026-06-30.csv', opened: '2026-07-05' }]), '2026-06-30 name');
  eq(decide(everyDay, [{ titles: ['Statement generated 13/07/2026'], made: '2026-12-25' }]), '2026-07-13 title');
  eq(decide(everyDay, [{ titles: ['Statement generated 14/07/2026'], made: '2026-12-25' }]), '2026-06-12 row (asks 2026-07-14)');
  // A hole between two exports is not a quiet stretch.
  const holed = [...daily('2026-01-01', '2026-02-10'), ...daily('2026-05-01', '2026-06-12')];
  eq(longestSilence(holed, holed.length), 3);
  // Silences of years ago do not count.
  eq(longestSilence([D('2024-01-01'), D('2024-01-25'), ...everyDay], everyDay.length + 2), 3);
  eq(decide([], []), null);
  eq(longestSilence([D('2026-06-12')], 1), 3);
});

test('statement day: of several files, only those that reach the last row are asked, and the latest of them counts', () => {
  const days = daily('2026-01-01', '2026-06-12');
  // The older export knows less than the ledger; the same export made again a day later knows more.
  eq(decide(days, [{ lastRow: D('2026-05-30'), made: '2026-06-13' }]), '2026-06-12 row');
  eq(decide(days, [{ made: '2026-06-13' }, { made: '2026-06-14' }, { lastRow: D('2026-05-30'), made: '2026-05-31' }]), '2026-06-14 file');
  eq(decide(days, [{ made: '2026-06-14' }, { made: '2026-06-13' }]), '2026-06-14 file', 'in either order;');
  eq(decide(days, [{ made: '2026-06-13' }, { made: '2026-12-25' }]), '2026-06-13 file', 'a believed day before a doubtful one;');
  eq(decide(days, [{ made: '2026-12-25' }, { made: '2026-08-01' }]), '2026-06-12 row (asks 2026-08-01)');
});

test('statement day: what the person says goes first, for as long as the last row is the one it was said of', () => {
  const days = daily('2026-01-01', '2026-06-12');
  eq(decide(days, [{ made: '2026-12-25' }], { day: '2026-06-20', lastRow: '2026-06-12' }), '2026-06-20 you');
  eq(decide(days, [{ made: '2026-06-14' }], { day: '2026-06-12', lastRow: '2026-06-12' }), '2026-06-12 you', 'also "the last row";');
  eq(decide(days, [{ made: '2026-06-14' }], { day: '2026-06-20', lastRow: '2026-06-10' }), '2026-06-14 file', 'said of an older ledger;');
});

// ---------- in the engine ----------

/** Rent on the 1st and something every other day, from January to `to`. */
const statement = (to, name = 'a.csv', above = '') => {
  const rows = [];
  for (let d = D('2026-01-01'); d <= D(to); d++) {
    if (isoDay(d).endsWith('-01')) rows.push(`${isoDay(d)},RENT LANDLORD,-900.00`);
    if (d % 2 === 0) rows.push(`${isoDay(d)},MERCADONA,-${20 + (d % 7)}.00`);
  }
  return { name, text: `${above}Date,Description,Amount\n${rows.join('\n')}` };
};
const engineWith = (...calls) => { const engine = createEngine({ currentYear: 2026 }); let state; for (const [files, about] of calls) state = engine.ingest(files, about); return { engine, state }; };

test('engine: the forecast is made on the day the file says, and nothing else moves', () => {
  const { state: untold } = engineWith([[statement('2026-06-12')]]);
  const { state: told } = engineWith([[statement('2026-06-12')], [{ made: '2026-06-14', opened: '2026-06-14' }]]);
  eq([untold.results.statement.source, untold.results.forecast.asOf], ['row', '2026-06-12']);
  eq(told.results.statement, { day: '2026-06-14', lastRow: '2026-06-12', silence: 2, quiet: 3, source: 'file', file: 'a.csv', asked: null });
  eq([told.results.forecast.asOf, told.results.forecast.basis.currentMonth.day, told.results.forecast.dayKnown], ['2026-06-14', 14, true]);
  ok(told.results.forecast.currentMonth.everydayRest < untold.results.forecast.currentMonth.everydayRest, 'two quiet days are two days less to come');
  const { forecast: _a, statement: _b, ...rest } = told.results, { forecast: _c, statement: _d, ...same } = untold.results;
  eq(rest, same);
  eq(told.run.ledger.checksum, untold.run.ledger.checksum);
});

test('engine: the title lines above the header are read, and import order does not matter', () => {
  const june = statement('2026-06-12', 'june.csv', 'Account statement;;\nPeriod 01/01/2026 - 13/06/2026;;\n'), may = statement('2026-05-20', 'may.csv');
  const about = { made: '2026-07-20', opened: '2026-07-20' };
  const one = engineWith([[june], [about]], [[may], [about]]).state, other = engineWith([[may], [about]], [[june], [about]]).state;
  eq([one.results.statement.day, one.results.statement.source, one.results.statement.file], ['2026-06-13', 'title', 'june.csv']);
  eq(other.results.statement, one.results.statement);
  eq(other.results.forecast, one.results.forecast);
});

test('engine: the same file again with a later date says that nothing happened until then', () => {
  const a = statement('2026-06-12');
  const { engine, state } = engineWith([[a], [{ made: '2026-06-12' }]]);
  eq(state.results.forecast.asOf, '2026-06-12');
  const again = engine.ingest([a], [{ made: '2026-06-14' }]);
  eq([again.run.stages[1].rowsOut, again.results.forecast.asOf], [0, '2026-06-14']);
  eq(again.results.forecast, engineWith([[a], [{ made: '2026-06-14' }]]).state.results.forecast);
  eq(again.results.recurring, state.results.recurring);
  // and with nothing new to say every answer stands
  ok(engine.ingest([a], [{ made: '2026-06-13' }]).results === again.results, 'results were made again for nothing');
});

test('engine: setDay counts from the day that was said, takes it back, and is forgotten with the ledger or with a newer row', () => {
  const { engine, state } = engineWith([[statement('2026-06-12')], [{ made: '2026-12-25', opened: '2026-12-25' }]]);
  eq([state.results.statement.source, state.results.statement.asked.day, state.results.statement.asked.silence], ['row', '2026-12-25', 196]);
  const said = engine.setDay({ day: '2026-06-15', lastRow: '2026-06-12' });
  eq([said.results.statement.source, said.results.forecast.asOf, said.results.statement.asked], ['you', '2026-06-15', null]);
  eq(engine.setOverride('mercadona', 'Dining').results.forecast, said.results.forecast, 'a category changes no forecast;');
  eq(engine.setDay(null).results.forecast, state.results.forecast);
  engine.setDay({ day: '2026-06-15', lastRow: '2026-06-12' });
  eq(engine.ingest([statement('2026-06-16', 'b.csv')]).results.statement.source, 'row');
  engine.reset();
  engine.setDay({ day: '2026-06-15', lastRow: '2026-06-12' });      // a restore says it before the files are in
  eq(engine.ingest([statement('2026-06-12')]).results.statement.source, 'you');
  engine.reset();
  eq(engine.ingest([statement('2026-06-12')]).results.statement.source, 'row');
  throws(() => engine.setDay({ day: '2026-06-11', lastRow: '2026-06-12' }), /older than its last row/);
  throws(() => engine.setDay({ day: 'today', lastRow: '2026-06-12' }), /expected/);
  throws(() => engine.setDay('2026-06-12'), /expected/);
});

test('client: an engine that took over is told the days and the answer again', async () => {
  const client = createClient({ forceSync: true });
  await client.ingest([statement('2026-06-12')], [{ made: '2026-06-14' }]);
  eq((await client.setDay({ day: '2026-06-15', lastRow: '2026-06-12' })).results.forecast.asOf, '2026-06-15');
  eq((await client.setDay(null)).results.forecast.asOf, '2026-06-14');
});

// ---------- kept with the ledger ----------

test('vault: a ledger opened weeks later is counted from the day it was made, not from today', async () => {
  const PASS = 'a passphrase for tests', store = memoryStore(), options = { iterations: 1000 };
  const { state } = engineWith([[statement('2026-06-12')], [{ made: '2026-06-14', opened: '2026-06-15' }]]);
  const vault = createVault(store, options), day = { day: '2026-06-13', lastRow: '2026-06-12' };
  const blob = new Blob([statement('2026-06-12').text]);
  await vault.create(PASS, { ledger: ledgerFacts(state.run), settings: { currency: 'EUR', day }, imports: [{ name: 'a.csv', blob, made: '2026-06-14', opened: '2026-06-15' }, { name: 'b.csv', blob, made: null, opened: null }] });
  const saved = await createVault(store, options).unlock(PASS);
  eq(saved.imports.map(({ made, opened }) => [made ?? null, opened ?? null]), [['2026-06-14', '2026-06-15'], [null, null]]);
  eq(storedDay(saved.settings.day), day);
});

test('page: a file\'s own date becomes a day once, and a date nobody can believe is none', () => {
  const now = new Date(2026, 5, 15, 9);
  const dated = time => fileDays({ lastModified: +time }, now);
  eq(dated(new Date(2026, 5, 14, 23, 59)), { made: '2026-06-14', opened: '2026-06-15' }, 'on the reader\'s own calendar;');
  eq(dated(new Date(2026, 5, 16)).made, null, 'a day that has not come;');
  eq(dated(new Date(0)).made, null);
  eq(fileDays({ name: 'x', text: '' }, now), { made: null, opened: '2026-06-15' });
  eq(storedDay({ day: '2026-06-11', lastRow: '2026-06-12' }), null);
  for (const junk of [null, 5, 'x', {}, { day: 1, lastRow: 2 }, { day: '2026-02-30', lastRow: '2026-02-01' }]) eq(storedDay(junk), null);
});

test('page: the line says which day, who says so and what was not believed', () => {
  const base = { day: '2026-06-14', lastRow: '2026-06-12', silence: 2, quiet: 3, source: 'file', file: 'a.csv', asked: null };
  const line = about => dayText(/** @type {any} */ ({ ...base, ...about }));
  eq(line({}).text, `The forecast starts from ${dayName('2026-06-14')}, the date of the file a.csv. The last payment is from ${dayName('2026-06-12')}: the 2 days since then count as days without one.`);
  ok(line({ source: 'name' }).text.includes('the day in the name of a.csv'));
  ok(line({ source: 'title', silence: 1 }).text.includes('the 1 day since then counts as a day without one'));
  ok(line({ source: 'you', silence: 0, day: '2026-06-12' }).text.endsWith('as you said.'));
  eq(line({ source: 'row', silence: 0, day: '2026-06-12', file: null }).ask, null);
  const asked = line({ source: 'row', silence: 0, day: '2026-06-12', file: null, asked: { day: '2026-12-25', silence: 196, source: 'file', file: 'a.csv' } });
  const own = source => line({ source: 'row', silence: 0, day: '2026-06-12', file: null, asked: { day: '2026-08-25', silence: 74, source, file: 'a.csv' } }).ask.text;
  eq(own('name'), `The name of a.csv says ${dayName('2026-08-25')}, 74 days after its last row. That may be the end of the period asked for, and not the day it was made.`);
  ok(own('title').startsWith(`The first lines of a.csv say ${dayName('2026-08-25')}`));
  ok(asked.ask.text.startsWith(`a.csv is dated ${dayName('2026-12-25')}, 196 days after its last row.`) && asked.ask.text.includes('more than 3 days'), asked.ask.text);
});
