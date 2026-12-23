// What the page says about categories learned from corrections: the line beside the switch, and
// the part of the trace sheet that answers "why is this Groceries?". The reasons come from the
// engine's explain(); this module words and draws them.
import { h } from './dom.js';
import { plural, merchantName } from './helpers.js';

/** Corrections listed on each side before the rest is only counted. */
const LISTED = 5;

/** The line beside the switch, from run.learning. */
export function learningText({ on, corrections, merchants, rows }, fmtCount = n => Number(n).toLocaleString()) {
  if (!on) return 'Off: a correction changes that merchant only.';
  if (!corrections) return 'Nothing to learn from yet: when you correct a category, merchants with similar names follow.';
  const yours = corrections === 1 ? 'your correction' : `your ${fmtCount(corrections)} corrections`;
  if (!merchants) return `No other name is close enough to ${yours} yet.`;
  return `${fmtCount(merchants)} ${plural(merchants, 'merchant')} (${fmtCount(rows)} ${plural(rows, 'row')}) ${plural(merchants, 'follows', 'follow')} ${yours}, marked “learned”.`;
}

/** "the word “consum”", "the words “leroy” and “merlin”". */
export function sharedWords(words) {
  const quoted = words.map(word => `“${word}”`);
  const list = quoted.length < 3 ? quoted.join(' and ') : `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}`;
  return `the ${plural(words.length, 'word')} ${list}`;
}

/** "100% alike" is kept for nothing: an exact match counts as 99 (learn.js). */
export const alikeText = likeness => `${Math.max(1, Math.floor(likeness * 100 + 1e-9))}% alike`;

function correctionList(corrections, swatch) {
  const items = corrections.slice(0, LISTED).map(({ merchant, category, likeness, words }) => h('li', 'why-item',
    h('span', 'why-merchant', merchantName(merchant)),
    h('span', 'pill', swatch(category), category),
    h('span', 'why-shared', `shares ${sharedWords(words)} · ${alikeText(likeness)}`)));
  const rest = corrections.length - items.length;
  if (rest > 0) items.push(h('li', 'why-item why-shared', `and ${rest.toLocaleString()} more, less alike`));
  return h('ul', 'why-list', ...items);
}

/**
 * The section of the trace sheet for one learned row.
 *   why        explain()'s answer, with by === 'learned'
 *   categories the names to choose from
 *   swatch     (category) → the dot in its colour
 *   onChoose   (category) → make it the merchant's correction
 */
export function explanation(why, { categories, swatch, onChoose }) {
  const { row, pieces, corrections, withoutLearning } = why;
  const agree = corrections.filter(c => c.category === row.category), differ = corrections.filter(c => c.category !== row.category);
  const text = h('p', 'why-text', ...pieces.map(({ text: part, hit }) => (hit ? h('mark', '', part) : part)));
  text.dir = 'auto';

  const keep = h('button', 'btn ghost small', `Keep ${row.category}`);
  keep.type = 'button';
  keep.addEventListener('click', () => onChoose(row.category));
  const select = h('select');
  select.append(new Option('Another category…', ''), ...categories.filter(c => c !== row.category).map(c => new Option(c, c)));
  select.setAttribute('aria-label', `Another category for ${merchantName(row.merchant)}`);
  select.addEventListener('change', () => { if (select.value) onChoose(select.value); });

  return h('section', 'why',
    h('h3', 'trace-h', `Why ${row.category}`),
    text,
    h('p', 'why-lead', `You have not corrected this merchant. Its name is like ${agree.length === 1 ? 'one' : agree.length.toLocaleString()} you corrected to ${row.category}:`),
    correctionList(agree, swatch),
    differ.length > 0 && h('p', 'why-lead', `${differ.length === 1 ? 'One correction points' : `${differ.length.toLocaleString()} corrections point`} elsewhere and counted against it:`),
    differ.length > 0 && correctionList(differ, swatch),
    h('p', 'why-lead', `Without learning it would be ${withoutLearning}.`),
    h('div', 'why-actions', keep, select),
    h('p', 'why-shared', 'Either choice becomes your correction for this merchant, and similar merchants can follow it.'));
}
