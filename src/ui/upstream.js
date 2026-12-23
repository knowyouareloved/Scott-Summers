// The Upstream card: which listed companies the money went to, by the names in the ledger, and
// what is known and forecast on both sides. Answer first (how much, to how many, and how much is
// not accounted for), then a line per company; a line opens why these payments are that company's,
// your own next month there, and the company's figures with their source. A name that is not
// certain is a question, and is counted only after a yes.
//
// Two forecasts stand side by side here and are about different things: yours, made in the tab
// from your rows, and the company's, made elsewhere from annual reports (docs/DESIGN.md).
// Neither is an input of the other, and the card says so.
//
// upstreamView() is pure: it turns the engine's results.upstream into everything the card prints,
// with the trace spec behind each sum, so the wording is tested in Node (tests/upstream-ui.test.js).
// upstreamCard() is the only function that touches `document`.
import { h, button, chevron, unseen } from './dom.js';
import { plural, merchantName } from './helpers.js';
import { monthYear } from './traces.js';
import { aheadTrace, percentText, likelyOdds, sumOf } from './forecast.js';

const EDINET = 'https://disclosure2.edinet-fsa.go.jp/';
const LEVEL = 0.8;                // what q10 to q90 promises
const BAND = 0.1;                 // a range whose record is further from that is not shown
const LOW = 0.05;                 // and from here on under the promise the card says that it is too narrow
const OWN_RECORD = 20;            // past forecasts a sector needs before its own record is used
const OWN_YEARS = 4;              // and the years they have to come from
const DUE_MONTHS = 3;             // after its year has ended a company has this long to file
const ACTIVE_MONTHS = 6;          // of the last six, how many need a payment there before your own range is shown

// ---------- words and figures ----------

const digits = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 });
/** 8635400000000 → "¥8.64tn", as Tokyo Comps writes it: a company's figure, always in yen whatever the ledger is in. */
export function companyYen(amount) {
  const size = Math.abs(amount), [unit, word] = size >= 999.5e9 ? [1e12, 'tn'] : size >= 999.5e6 ? [1e9, 'bn'] : [1e6, 'm'];
  return `${amount < 0 ? '−' : ''}¥${digits.format(size / unit)}${word}`;
}
const share = value => `${value < 0 ? '−' : ''}${(Math.abs(value) * 100).toFixed(1)}%`;

/** The company figures this card knows, in its order: [key, name, how it is printed].
 *  @type {[string, string, (amount: number) => string][]} */
const FIGURES = [
  ['revenue', 'Sales', companyYen],
  ['operating_income', 'Operating profit', companyYen],
  ['operating_margin', 'Operating margin', share],
];

/** Why there is no forecast of a company's figure, by the reason the snapshot gives. */
const NO_FORECAST = {
  short_history: 'too few comparable years in its reports',
  standard_change: 'it changed its accounting standard, and too few years since then can be compared',
  irregular_period: 'one of its fiscal years is not twelve months long',
  no_operating_income: 'it does not report an operating profit',
  stale: 'a newer annual report should be out by now, and this file does not have it',
  range_failed: 'ranges made this way did not hold often enough when they were tested on past years',
  not_comparable: 'its last years cannot be compared with each other',
  no_base_year: 'its last annual report gives no usable operating margin',
  range_too_wide: 'ranges made this way held more often than they claim when they were tested on past years, so they are wider than they say',
  no_range: 'too few earlier forecasts of this kind to build a range from',
  no_record: 'there is no test of how such a forecast did in the past',
};

/** The last day a forecast for the year ending on `fyEnd` is shown: its report is due after it. */
export function shownUntil(fyEnd) {
  const [year, month] = fyEnd.split('-').map(Number);
  return new Date(Date.UTC(year, month + DUE_MONTHS, 0)).toISOString().slice(0, 10);
}

/** How earlier forecasts of a figure did: the sector's own when they are enough, otherwise all companies'.
 *  `held` is all companies' share, which decides whether a range is shown: a sector's few leave the band by luck. */
function recordOf(record, sector, figure, ahead) {
  const read = group => { const r = record?.[group]?.[figure]?.[String(ahead)]; return r?.n > 0 && Number.isFinite(r.inside) ? r : null; };
  const own = read(sector), all = read('all');
  const enough = own && ((own.n >= OWN_RECORD && own.years >= OWN_YEARS) || !all);
  const chosen = enough ? own : all;
  return chosen && { n: chosen.n, inside: chosen.inside, years: chosen.years ?? null, who: enough ? 'this sector' : 'all the companies tested', own: Boolean(enough && all), judge: all ?? own, held: (all ?? own).inside / (all ?? own).n };
}

/**
 * One figure of a company, last year's and next year's.
 * → { name, last, next: { range, year, record } | null, none: sentence | '' }
 * As everywhere on this page a range is printed with its record or not at all.
 */
function companyFigure([key, name, print], info, snapshot, today) {
  const value = info.facts?.[key], forecast = info.forecast?.[key];
  const figure = { name, last: value == null ? 'not reported' : print(value), next: null, none: '' };
  const refuse = reason => ({ ...figure, none: typeof reason === 'string' && Object.hasOwn(NO_FORECAST, reason) ? NO_FORECAST[reason] : 'none has been made yet' });
  // "did not hold often enough" with the count that says so, when the file carries it
  const failed = (judge, reason = 'range_failed') => ({ ...figure, none: `${NO_FORECAST[reason]} (${judge.inside} of ${judge.n} held, ${(judge.inside / judge.n * 100).toFixed(1)}%)` });
  if (forecast?.status !== 'ok') {
    const tested = forecast?.reason === 'range_failed' ? recordOf(snapshot.record, info.sector, key, 1) : null;
    return tested && LEVEL - tested.held > BAND + 1e-9 ? failed(tested.judge) : refuse(forecast?.reason);
  }
  const step = [...forecast.horizons].sort((a, b) => a.h - b.h).find(s => today <= shownUntil(s.fy_end));
  if (!step) return refuse('stale');
  const record = recordOf(snapshot.record, info.sector, key, step.h);
  if (!record) return refuse('no_record');
  if (LEVEL - record.held > BAND + 1e-9) return failed(record.judge);
  if (record.held - LEVEL > BAND + 1e-9) return failed(record.judge, 'range_too_wide');
  const over = record.years ? ` over ${record.years} ${plural(record.years, 'year')}` : '';
  return {
    ...figure,
    next: {
      range: [print(step.q.q10), print(step.q.q90)], year: step.fy_end,
      record: `${name.toLowerCase()} ${record.inside} of ${record.n}`, basis: `${record.who}${over}`, low: LEVEL - record.held > LOW + 1e-9,
      overall: record.own ? `${name.toLowerCase()} ${record.judge.inside} of ${record.judge.n} (${(record.held * 100).toFixed(1)}%)` : '',
      // the sector's own count is the one printed, and by itself it would not have passed
      far: record.own && LEVEL - record.inside / record.n > BAND + 1e-9 ? `${name.toLowerCase()} ${record.inside} of ${record.n} (${(record.inside / record.n * 100).toFixed(1)}%)` : '',
    },
  };
}

const listText = names => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/**
 * What to make of ranges that held less often than aimed at: a list of sentences, mostly one or none.
 * Over all companies they ran somewhat short (about 7 in 10 for 8). A sector whose own count is printed
 * and is itself under the 7 in 10 that a range needs to be shown is not "somewhat": the rule set before
 * the test still shows the range, and the card says plainly how far off it was there.
 */
function lowText(figures) {
  const far = figures.filter(f => f.next.far), low = figures.filter(f => f.next.low && !f.next.far);
  const these = list => (list.length > 1 ? 'these ranges' : 'this range');
  const out = [];
  if (far.length) {
    out.push(`For this sector the ranges held far less often than intended: ${listText(far.map(f => f.next.far))}, where the aim is 8 in 10. `
      + `Over all the companies tested it was ${listText(far.map(f => f.next.overall))}. By a rule set before the test that count decides whether a range is shown, `
      + `because one sector is too few to tell a sound range from a lucky run: so ${far.length > 1 ? 'the ranges are' : 'the range is'} shown, but for this sector do not read ${far.length > 1 ? 'them' : 'it'} as 8 in 10.`);
  }
  if (low.length) {
    const overall = low.map(f => f.next.overall).filter(Boolean);
    const take = `so take ${these(low)} as somewhat too narrow.`;
    // A sector's own count may look fine beside the warning: say which count decides, and why.
    out.push(overall.length
      ? `Over all the companies tested it was ${listText(overall)}. By a rule set before the test that count decides, because one sector is too few to tell a sound range from a lucky run: ${take}`
      : `Fewer held than aimed at, ${take}`);
  }
  return out;
}

/** Everything the opened line says about the company. */
export function companyFacts(info, snapshot, today) {
  const figures = FIGURES.map(figure => companyFigure(figure, info, snapshot, today));
  const once = texts => [...new Set(texts.filter(Boolean))];   // three figures often share a reason
  return {
    year: info.fy_end, figures: figures.map(({ name, last, next }) => ({ name, last, next: next && next.range })),
    nextYear: figures.find(f => f.next)?.next.year ?? null,
    // "…held, for this sector over 6 years: sales 31 of 40, operating margin 30 of 40": one sentence per group tested
    notes: once(figures.map(f => f.next?.basis)).map(basis => `How often such ranges held before, for ${basis}: `
      + `${figures.filter(f => f.next?.basis === basis).map(f => f.next.record).join(', ')}. The aim is 8 in 10.`)
      .concat(lowText(figures.filter(f => f.next))),
    none: once(figures.map(f => f.none)).map(reason => `No forecast of ${listText(figures.filter(f => f.none === reason).map(f => f.name.toLowerCase()))}: ${reason}.`),
    source: `Annual report ${info.doc_id}, filed ${info.filed}, ${info.standard}`,
  };
}

// ---------- your own side ----------

/** The name of a merchant on this card: the statement's own words, one of its descriptions. The key keeps
 *  Latin letters only, and 「イオン銀行 ATM手数料」 has the key "atm". */
const shown = m => m.example || merchantName(m.merchant);

/** "ローソン, ニトリ and 2 more": the known names there are no figures for, one per company, largest first. */
function outsideNames(outside) {
  const names = outside.filter((m, i) => outside.findIndex(other => other.code === m.code) === i).map(m => m.alias);
  const listed = names.slice(0, 3), more = names.length - listed.length;
  return more ? `${listed.join(', ')} and ${more} more` : listed.join(', ').replace(/, ([^,]*)$/, ' and $1');
}

/** Merchants, one per line, for a trace's "computed as". */
function merchantLines(merchants, fmt) {
  const lines = merchants.slice(0, 10).map(m => `    ${shown(m)}: ${fmt(m.spent)}`);
  if (merchants.length > 10) lines.push(`    and ${merchants.length - 10} more`);
  return lines;
}

/**
 * A sum of the card and the rows it is a sum of. The rows are asked for by company, and one line's by its
 * answer key, never by merchant alone: the merchant key "jr" stands for JR East's lines and for JR West's.
 * @param {string} label
 * @param {number} value
 * @param {any[]} merchants
 * @param {{ company: string, answer?: string } | { asked: string, answer: string } | { outside: string }} rows
 * @param {(amount: number) => string} fmt
 */
function spentTrace(label, value, merchants, rows, fmt) {
  return {
    label, value,
    computedAs: ['sum(-amount) where amount < 0 and the statement names one of', ...merchantLines(merchants, fmt)].join('\n'),
    query: { ...rows, sign: 'out' },
  };
}

/**
 * Your next month at one company: the Forecast card's method on these payments alone.
 * → { text, range, note, trace } or, when they come too irregularly, { text, range: null, note }
 */
export function ownForecast({ code, forecast, activeOfLast6 }, name, fmt) {
  const irregular = note => ({ text: 'Too irregular to forecast', range: null, note, trace: null });
  if (forecast?.status !== 'ok') return irregular(forecast?.reason ?? 'There are too few months with payments here.');
  // The record of this very forecast: with a month in progress, "next month" is two months past the last complete one.
  const next = forecast.months[0], { monthsAhead, firstLead } = forecast.backtest;
  const { n, inside } = monthsAhead.find(s => s.lead === firstLead) ?? { n: 0, inside: 0 };
  if (activeOfLast6 < ACTIVE_MONTHS) return irregular(`You paid there in ${activeOfLast6} of the last six complete months. A range is shown only where there was a payment in ${ACTIVE_MONTHS === 6 ? 'all six' : `at least ${ACTIVE_MONTHS}`}.`);
  if (forecast.backtest.verdict.holds === false) return irregular('Replayed on earlier months, the likely ranges did not hold, so none is shown.');
  const trace = aheadTrace(forecast, 0, fmt);
  return {
    text: `${monthYear(next.month)}, likely`, range: [fmt(next.lo, 'whole'), fmt(next.hi, 'whole')],
    note: `“Likely” means ${likelyOdds(forecast.level)}. ${n ? `Replayed on ${n} earlier ${plural(n, 'month')} of these payments, the range held ${inside} ${plural(inside, 'time')}.` : 'No earlier month could be replayed yet to test this range.'}`,
    trace: { ...trace, label: `${name}: ${trace.label.replace(/^F/, 'f')}`, query: { ...trace.query, company: code } },
  };
}

/** Why a merchant counts as this company's, as a sentence about its name. */
export const reasonText = m => (m.by === 'you' ? 'You said so.' : `The name has “${m.alias}” in it${m.rule ? ` (${m.rule})` : ''}.`);

// ---------- the view ----------

/**
 * Everything the card prints.
 *   upstream      results.upstream of the engine (src/engine/types.js)
 *   fmt           money as the page prints it
 *   corrections   { answer key: { code | null, name } }, in the order they were made (the engine's answerKey)
 *   demo          the Tokyo demo is open: corrections last as long as it does
 *   companies     every company of the snapshot, for "it is another one"
 *   today         ISO date, for figures that have expired
 * → { ok: false, title, reason, corrected } or { ok: true, lead, rest, bar, sectors, maybe, corrected, asOf, synthetic, choices }
 * @param {any} upstream
 * @param {{ fmt?: (amount: number, style?: string) => string, corrections?: Record<string, { code: string | null, name: string }>, companies?: { code: string, name_en: string, name_ja: string }[], demo?: boolean, today?: string }} [options]
 */
export function upstreamView(upstream, { fmt = String, corrections = {}, companies: known = [], demo = false, today = '' } = {}) {
  const snapshot = upstream?.snapshot;
  if (!upstream || upstream.status === 'unavailable' || !snapshot) {
    return { ok: false, title: 'The company figures are not available.', reason: upstream?.reason ?? 'The file with the company figures could not be read.', corrected: [], maybe: [], choices: [], beyond: null, remembered: '', asOf: null, synthetic: false };
  }
  const names = new Map(known.map(c => [c.code, c]));
  const nameOf = code => names.get(code)?.name_en ?? code;
  const corrected = Object.entries(corrections).map(([answer, { code, name }]) => ({ answer, name, says: code === null ? 'is none of these companies' : `is ${nameOf(code)}` }));
  const maybe = upstream.maybe.map(m => ({
    merchant: m.merchant, answer: m.answer, code: m.code, name: shown(m), company: m.info.name_en, why: `The name has “${m.alias}” in it, but: ${m.why}.`,
    spent: fmt(m.spent, 'tick'), trace: spentTrace(shown(m), m.spent, [m], { asked: m.code, answer: m.answer }, fmt),
  }));
  const choices = known.map(c => ({ code: c.code, name: c.name_en, local: c.name_ja })).sort((a, b) => (a.name < b.name ? -1 : 1));
  const outside = upstream.outside ?? [], outsideSum = sumOf(outside.map(m => m.spent));
  const beyond = outside.length ? {
    value: fmt(outsideSum, 'tick'), names: outsideNames(outside),
    trace: spentTrace('Known names without company figures', outsideSum, outside, { outside: '*' }, fmt),
  } : null;
  const about = { beyond, remembered: demo ? 'Kept while this demo is open.' : 'Remembered with your category corrections.', corrected, maybe, choices, asOf: snapshot.as_of, synthetic: snapshot.synthetic === true };
  if (!upstream.companies.length) {
    return { ok: false, title: 'No listed company found.', reason: 'No name in this ledger is one of the companies on the Tokyo Stock Exchange that this page knows.', ...about };
  }

  const { total, matched, companies } = upstream;
  const part = total > 0 ? matched / total : 0;
  const merchants = companies.flatMap(c => c.merchants);
  const sectors = new Map();
  for (const c of companies) {
    const key = c.info.sector;
    if (!sectors.has(key)) sectors.set(key, { key, name: snapshot.sectors[key]?.en ?? key, spent: 0, companies: [] });
    const sector = sectors.get(key);
    sector.spent = Math.round((sector.spent + c.spent) * 100) / 100;
    sector.companies.push({
      code: c.code, name: c.info.name_en, local: c.info.name_ja,
      spent: fmt(c.spent, 'tick'), count: `${c.count} ${plural(c.count, 'payment')}`,
      trace: spentTrace(c.info.name_en, c.spent, c.merchants, { company: c.code }, fmt),
      own: ownForecast(c, c.info.name_en, fmt),
      facts: companyFacts(c.info, snapshot, today),
      merchants: c.merchants.map(m => ({ merchant: m.merchant, answer: m.answer, name: shown(m), spent: fmt(m.spent, 'tick'), count: m.count, reason: reasonText(m), trace: spentTrace(shown(m), m.spent, [m], { company: c.code, answer: m.answer }, fmt) })),
    });
  }
  const bySize = [...sectors.values()].sort((a, b) => b.spent - a.spent);
  return {
    ok: true, ...about,
    lead: { value: fmt(matched, 'tick'), text: `of ${fmt(total, 'tick')} went to ${companies.length} listed ${plural(companies.length, 'company', 'companies')}, ${percentText(part)} of your spending.`, trace: spentTrace('Spending at listed companies', matched, merchants, { company: '*' }, fmt) },
    rest: `The other ${percentText(1 - part)} went to people, public bodies, companies listed elsewhere or not at all, and names this page does not recognise.${maybe.length ? ' What is asked about below is in it too.' : ''}`,
    bar: [...bySize.map((s, k) => ({ name: s.name, share: total > 0 ? s.spent / total : 0, step: k })), { name: 'Everything else', share: 1 - part, step: null }],
    sectors: bySize.map((s, k) => ({ ...s, step: k, spent: fmt(s.spent, 'tick') })),
  };
}

export const ADVICE_LINE = 'This is where your money went, not advice on where to put it. Whether a company’s figures say what you will spend there, '
  + 'or your spending says anything about its shares, was not tested here, so this page claims neither.';

// ---------- DOM ----------

const range = ([lo, hi]) => h('span', 'up-range', h('span', 'up-whole', lo), ' to ', h('span', 'up-whole', hi));

// Which lines are open, by company: a redraw (a correction, another currency) keeps them.
const open = new Set();

function figuresTable(facts) {
  const row = (...cells) => h('tr', '', ...cells);
  const th = (text, scope) => { const cell = h('th', '', ...[text].flat()); cell.scope = scope; return cell; };
  const table = h('table', 'up-figures',
    h('thead', '', row(h('td', ''), th(['Year to ', h('span', 'up-whole', facts.year)], 'col'), facts.nextYear && th(['Forecast, year to ', h('span', 'up-whole', facts.nextYear)], 'col'))),
    h('tbody', '', ...facts.figures.map(f => row(th(f.name, 'row'), h('td', '', h('span', 'up-whole', f.last)), facts.nextYear && h('td', '', f.next ? range(f.next) : 'none')))));
  // On a phone the stylesheet stacks the rows, which drops a table's meaning in some browsers.
  table.setAttribute('role', 'table');
  for (const part of table.querySelectorAll('thead, tbody')) part.setAttribute('role', 'rowgroup');
  for (const tr of table.rows) {
    tr.setAttribute('role', 'row');
    for (const cell of tr.cells) cell.setAttribute('role', cell.tagName === 'TD' ? 'cell' : cell.getAttribute('scope') === 'col' ? 'columnheader' : 'rowheader');
  }
  return table;
}

/** What an opened line holds: the reasons with the menu that corrects them, your next month, the company. */
function companyDetails(c, { traceButton, onCorrect, choices }) {
  const why = h('ul', 'up-why', ...c.merchants.map(m => {
    const name = h('span', 'up-merchant', m.name);
    name.dir = 'auto';
    const select = h('select');
    select.autocomplete = 'off';
    select.dataset.k = `choose-${m.answer}`;
    select.setAttribute('aria-label', `Which company is ${m.name}?`);
    select.append(new Option(`This is ${c.name}`, c.code), new Option('None of these companies', ''),
      ...choices.filter(o => o.code !== c.code).map(o => new Option(`It is ${o.name}`, o.code)));
    select.value = c.code;
    select.addEventListener('change', () => onCorrect(m.answer, select.value || null, m.name));
    return h('li', '', name, h('span', 'up-reason muted', m.reason), h('span', 'up-spent', traceButton(m.spent, m.name, () => m.trace)), select);
  }));
  const own = h('p', '', `${c.own.text}${c.own.range ? ' ' : '. '}`, c.own.range && traceButton(range(c.own.range), `${c.name}, your next month`, () => c.own.trace), c.own.range && '. ', h('span', 'muted', c.own.note));
  const link = h('a', '', 'Search on EDINET');
  link.href = EDINET;
  link.rel = 'noopener noreferrer';
  return [
    h('section', '', h('h4', '', 'Why these payments'), why),
    h('section', '', h('h4', '', 'Your next month there'), own),
    h('section', '', h('h4', '', 'The company'), h('div', 'up-scroll', figuresTable(c.facts)),
      ...c.facts.notes.map(text => h('p', 'muted small', text)), ...c.facts.none.map(text => h('p', 'muted small', text)),
      h('p', 'muted small', `${c.facts.source}. `, link)),
  ];
}

function companyLine(c, options) {
  const { traceButton } = options;
  const id = `up-${c.code}`, panel = h('div', 'up-more');
  panel.id = id;
  const toggle = button(h('span', 'up-toggle-text', 'Details'), 'up-toggle', () => {
    if (open.has(c.code)) open.delete(c.code); else open.add(c.code);
    show();
  });
  toggle.append(unseen(` of ${c.name}`), chevron());
  toggle.setAttribute('aria-controls', id);
  toggle.dataset.k = `toggle-${c.code}`;
  // Built when it is first opened: with a hundred companies in every menu, a card of closed lines would
  // carry thousands of options nobody asked for.
  const show = () => {
    if (open.has(c.code) && !panel.childElementCount) panel.append(...companyDetails(c, options));
    panel.hidden = !open.has(c.code);
    toggle.setAttribute('aria-expanded', String(open.has(c.code)));
  };

  const local = h('span', 'up-local', c.local);
  local.lang = 'ja';
  show();
  return h('li', 'up-company',
    h('div', 'up-name', h('strong', '', c.name), ' ', local),
    h('div', 'up-money', traceButton(c.spent, c.name, () => c.trace)),
    h('div', 'up-meta muted', `${c.count} · `, c.own.range ? h('span', '', `${c.own.text} `, range(c.own.range)) : c.own.text.toLowerCase()),
    toggle, panel);
}

/**
 * upstreamCard(view, { traceButton, onCorrect }) → element
 *   onCorrect(answer key, code | null | undefined, name)   it is this company, none of them, or as it was found
 */
export function upstreamCard(view, { traceButton, onCorrect }) {
  const node = h('div', 'up');
  const beyond = view.beyond && h('p', 'up-rest muted', 'Of that, ', traceButton(view.beyond.value, 'Known names without company figures', () => view.beyond.trace),
    ` went to names this page knows but has no company figures for: ${view.beyond.names}.`);
  if (view.synthetic) node.append(h('p', 'up-flag', h('strong', '', 'Test data. '), 'The company figures below are made up.'));
  if (!view.ok) node.append(h('p', 'up-none', h('strong', '', `${view.title} `), view.reason), ...(beyond ? [beyond] : []));
  else {
    node.append(h('p', 'up-lead', traceButton(view.lead.value, 'Spending at listed companies', () => view.lead.trace), ` ${view.lead.text}`), h('p', 'up-rest muted', view.rest), ...(beyond ? [beyond] : []));
    const bar = h('div', 'up-bar', ...view.bar.map(part => {
      const piece = h('span', part.step === null ? 'is-rest' : `is-${part.step % 5}`);
      piece.style.flexGrow = String(part.share);
      piece.dataset.tip = `${part.name}: ${percentText(part.share)}`;
      return piece;
    }));
    bar.setAttribute('aria-hidden', 'true');   // the sectors under it say the same
    node.append(bar);
  }
  if (view.maybe.length) {
    node.append(h('section', 'up-ask', h('h3', '', 'Is this the same company?'), h('p', 'muted small', 'Not counted above until you say yes.'),
      h('ul', '', ...view.maybe.map(m => {
        const answer = (word, code) => { const b = button(word, 'btn ghost small', () => onCorrect(m.answer, code, m.name)); b.append(unseen(`: ${m.name} ${code ? 'is' : 'is not'} ${m.company}`)); b.dataset.k = `${word}-${m.answer}`; return b; };
        const name = h('strong', '', m.name);
        name.dir = 'auto';
        return h('li', '', h('div', 'up-question', name, ` · `, traceButton(m.spent, m.name, () => m.trace), h('div', 'muted small', `${m.company}? ${m.why}`)), h('div', 'up-answers', answer('Yes', m.code), answer('No', null)));
      }))));
  }
  if (view.ok) {
    for (const sector of view.sectors) {
      node.append(h('section', 'up-sector', h('h3', '', h('i', `up-swatch is-${sector.step % 5}`), sector.name, ' ', h('span', 'muted', sector.spent)),
        h('ul', 'up-companies', ...sector.companies.map(c => companyLine(c, { traceButton, onCorrect, choices: view.choices })))));
    }
  }
  if (view.corrected.length) {
    node.append(h('section', 'up-yours', h('h3', '', 'What you told this card'), h('p', 'muted small', view.remembered),
      h('ul', '', ...view.corrected.map(c => {
        const undo = button('Undo', 'btn ghost small', () => onCorrect(c.answer, undefined));
        undo.append(unseen(`: ${c.name}`));
        undo.dataset.k = `undo-${c.answer}`;
        return h('li', '', h('span', '', h('strong', '', c.name), ` ${c.says}`), undo);
      }))));
  }
  node.append(h('p', 'up-advice small', ADVICE_LINE));
  return node;
}
