// Which day the forecasts are counted from: one line under the forecast that names the day and who
// says so, and one control that changes it. The engine finds the day (src/engine/statement-day.js);
// this module words it, and reads the two days a file brings with it (its own date and today).
//
// dayText() and fileDays() are pure and tested in Node; dayLine() is the only part that draws.
import { h, button } from './dom.js';
import { plural, localDay } from './helpers.js';
import { monthYear } from './traces.js';

/** '2026-06-14' → "14 June 2026": with the month as a word, so that no day can be read as a month. */
export const dayName = iso => `${+iso.slice(8, 10)} ${monthYear(iso.slice(0, 7))}`;
/** "16 Sep 2026", for a card's heading, which has one line on a phone. */
export const shortDayName = iso => dayName(iso).replace(/(\p{L}{3})\p{L}+/u, '$1');

/**
 * What a chosen file says about its age: { made, opened }. `made` is the day its own date shows,
 * null for something without one; `opened` is today. Both on the reader's calendar, and fixed here
 * once: kept with the ledger they stay the days they were, wherever and whenever it is opened again.
 * @param {any} file
 * @param {Date} now
 */
export function fileDays(file, now) {
  const opened = localDay(now), time = file?.lastModified;
  // A clock that was wrong once leaves 1970, or a day that has not come yet: neither says anything.
  const known = Number.isFinite(time) && time > Date.UTC(1990, 0, 1) && localDay(new Date(time)) <= opened;
  return { made: known ? localDay(new Date(time)) : null, opened };
}

const WHO = {
  title: file => `the day in the first lines of ${file}`,
  name: file => `the day in the name of ${file}`,
  file: file => `the date of the file ${file}`,
};
const days = n => `${n} ${plural(n, 'day')}`;

/**
 * The line in words. `ask` is there when a day was not believed: what the page would like to know.
 * @param {import('../engine/types.js').Statement} statement
 * @returns {{ text: string, ask: null | { day: string, text: string, yes: string }, change: string }}
 */
export function dayText({ day, lastRow, silence, quiet, source, file, asked }) {
  const last = silence ? ` The last payment is from ${dayName(lastRow)}: the ${days(silence)} since then ${silence === 1 ? 'counts as a day' : 'count as days'} without one.` : '';
  if (source === 'you') return { text: `The forecast starts from ${dayName(day)}, as you said.${last}`, ask: null, change: 'Change the day' };
  if (source !== 'row') return { text: `The forecast starts from ${dayName(day)}, ${WHO[source](file)}.${last}`, ask: null, change: 'Change the day' };
  if (!asked) {
    return { text: `The forecast starts from the last row, ${dayName(day)}: nothing here says when the statement was made.`, ask: null, change: 'Say which day it was made' };
  }
  const after = `${days(asked.silence)} after its last row.`;
  const doubt = asked.source === 'file'
    ? `${asked.file} is dated ${dayName(asked.day)}, ${after} This ledger was never quiet for more than ${days(quiet)}, so that may only be the day the file was copied or opened.`
    : `${asked.source === 'name' ? `The name of ${asked.file}` : `The first lines of ${asked.file}`} say${asked.source === 'name' ? 's' : ''} ${dayName(asked.day)}, ${after} That may be the end of the period asked for, and not the day it was made.`;
  return {
    text: `The forecast starts from the last row, ${dayName(day)}.`,
    ask: {
      day: asked.day, yes: `It was made on ${dayName(asked.day)}`, text: doubt,
    },
    change: 'Another day',
  };
}

/**
 * dayLine(statement, { today, onDay }) → the line, with its question if there is one, and a small form.
 *   today            the latest day that can be chosen (never before the last row)
 *   onDay(day)       the person's answer: 'YYYY-MM-DD', or null for "decide it from the files again"
 */
export function dayLine(statement, { today, onDay }) {
  const { text, ask, change } = dayText(statement);
  const latest = today > statement.day ? today : statement.day;

  const input = h('input', 'day-input');
  input.type = 'date';
  input.id = 'statementDay';
  input.autocomplete = 'off';   // see index.html: nothing of a ledger goes into the browser's session file
  input.min = statement.lastRow;
  input.max = latest;
  input.value = statement.day;
  input.required = true;
  const label = h('label', 'day-label', 'The statement was made on');
  label.setAttribute('for', input.id);
  const problem = h('p', 'day-problem');
  problem.setAttribute('role', 'alert');
  problem.hidden = true;
  const submit = button('Start from this day', 'btn ghost small');
  submit.type = 'submit';
  const form = h('form', 'day-form', label, input, submit,
    statement.day !== statement.lastRow && button('Start from the last row', 'btn ghost small', () => onDay(statement.lastRow)),
    statement.source === 'you' && button('Take my answer back', 'btn ghost small', () => onDay(null)),
    problem);
  form.noValidate = true;       // the browser's own bubble would not say which days are possible
  form.hidden = true;
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (input.value >= input.min && input.value <= input.max) return onDay(input.value);
    problem.textContent = `Choose a day from ${dayName(input.min)}, the last row, to ${dayName(input.max)}.`;
    problem.hidden = false;
    input.focus();
  });

  const open = button(change, 'day-btn', () => {
    form.hidden = !form.hidden;
    open.setAttribute('aria-expanded', String(!form.hidden));
    if (!form.hidden) input.focus();
  });
  open.setAttribute('aria-expanded', 'false');
  open.dataset.k = 'day';
  const line = h('p', 'day-line', `${text} `, ask && `${ask.text} `,
    ask && button(ask.yes, 'day-btn', () => onDay(ask.day)), ask && ' · ', open);
  return h('div', 'day', line, form);
}
