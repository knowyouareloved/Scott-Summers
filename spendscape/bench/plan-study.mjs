// The study of "Plan ahead": do its fans hold, and do its chances mean what they say? ALL OF IT IS SIMULATION.
//
//   node bench/plan-study.mjs --seed=11 --households=1 --n=1800 --out=DIR      (--households=1: see below)
//
// The question, the households, the scores and the bar were written down in docs/PLAN-AHEAD.md before the confirmation
// seed was run, and this script applies that bar. It cuts each made-up ledger at a random day, plans from what was there with the shipped
// code (src/engine/plan.js), and scores the plan against the months that were held back:
//   1. households of bench/forecast.mjs, nine kinds, the simulator the forecast of this page was built on;
//   2. households of bench/lives.mjs, written apart to break its assumptions, half of them with a change of life.
// Beside the plan stand the shipped month forecasts added up, and a plain rule: the median month times the months.
// Writes DIR/<seed>-rows.jsonl (one line per household and horizon, everything a second program needs: tokyo-comps/lab/household/
// plan_check.py) and DIR/<seed>.json, and prints the tables. (bench/forecast.mjs runs a study of its own when it is
// imported; --households=1 makes that one cost nothing, and its output is left out here.)
import { writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { mulberry32 } from './gen.mjs';
import { life, BREAKS } from './lives.mjs';
import { buildBatch } from '../src/engine/batch.js';
import { forecastSpend } from '../src/engine/forecast.js';
import { readSpending, planView, simulate, quantile, PLAN } from '../src/engine/plan.js';
import { ledgerFromRows } from '../tests/fixtures.js';
import { daysFromCivil, daysInMonth, isoDay } from '../src/engine/calendar.js';

const log = console.log;
console.log = () => {};
const { household, SHAPES } = await import('./forecast.mjs');
console.log = log;

const arg = (name, fallback) => { const a = process.argv.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : fallback; };
const SEED = +arg('seed', 11), N = +arg('n', 1800), OUT = arg('out', ''), PATHS = +arg('paths', PLAN.PATHS);
/** Months after the month of the cut; 0 is what is left of that month itself. */
export const LEADS = [0, 1, 3, 6, 11];
const HARD = new Set(['big shift', 'strong trend', 'strong season']);
const MONTHS = Math.max(...LEADS) + 1;

const median = values => { const s = [...values].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const monthKey = ordinal => `${Math.floor(ordinal / 12)}-${String((ordinal % 12) + 1).padStart(2, '0')}`;
const cents = value => Math.round(value * 100) / 100;

const rowsOut = [];
let withoutPlan = 0;

/**
 * Cut one household's rows, plan, and score every lead. `groupAt(lead)` names the group a lead is judged in; `first` is the
 * ordinal of its first month, `before` how many whole months lie before the month of the cut.
 */
function study(k, sim, kind, rows, first, before, rand, groupAt) {
  const cutMonth = first + before, year = Math.floor(cutMonth / 12), month = (cutMonth % 12) + 1, length = daysInMonth(year, month);
  const dayOfMonth = rand() < 0.2 ? length : 1 + Math.floor(rand() * length), day = daysFromCivil(year, month, dayOfMonth), asOf = isoDay(day);
  const past = rows.filter(row => row.date <= asOf), batch = buildBatch(ledgerFromRows(past));
  const spending = readSpending(batch), view = planView(spending, day), shipped = forecastSpend(batch, { through: day, horizon: MONTHS - 1 });
  if (!view.ok || shipped.status !== 'ok') { withoutPlan++; return; }
  const seed = SEED * 1_000_003 + k, plan = simulate(view, { months: view.inProgress ? MONTHS : MONTHS - 1, paths: PATHS, seed });

  // One bill cancelled: a monthly one at a steady price (the page offers no others), chosen by the household's own random numbers.
  const monthly = view.bills.filter(bill => bill.period === 1 && !bill.varies), bill = monthly.length ? monthly[Math.floor(rand() * monthly.length)] : null;
  const without = bill && simulate(view, { months: view.inProgress ? MONTHS : MONTHS - 1, paths: PATHS, seed, change: { code: bill.code, kind: 'cancel' } });

  // The plain rule, from the complete months: the median of the last six, and the spread of the last twelve.
  const spentIn = new Map();
  for (const row of past) if (row.amount < 0) spentIn.set(row.date.slice(0, 7), (spentIn.get(row.date.slice(0, 7)) ?? 0) - row.amount);
  const complete = [];
  for (let m = Math.max(first, view.asOf - 11); m <= view.asOf; m++) complete.push(spentIn.get(monthKey(m)) ?? 0);
  const typical = median(complete.slice(-6)), spread = Math.sqrt(mean(complete.map(v => (v - mean(complete)) ** 2)) * complete.length / (complete.length - 1));
  let usualRest = 0;
  if (view.inProgress) {
    const rests = Array.from({ length: 6 }, (_, j) => monthKey(cutMonth - 1 - j)).filter(key => spentIn.has(key))
      .map(key => -past.reduce((sum, row) => sum + (row.amount < 0 && row.date.startsWith(key) && +row.date.slice(8) > dayOfMonth ? row.amount : 0), 0));
    usualRest = median(rests);
  }
  const later = rows.filter(row => row.amount < 0 && row.date > isoDay(view.start - 1));
  const merchantOf = bill && buildBatch(ledgerFromRows(rows));
  for (const lead of LEADS) {
    const h = view.inProgress ? lead : lead - 1;
    const wanted = rand();                                 // drawn whether or not this lead is scored
    if (h < 0) continue;
    const at = (plan.calendar[h].end - view.start) * PATHS, sorted = plan.total.slice(at, at + PATHS).sort(), until = isoDay(plan.calendar[h].end);
    const truth = -later.reduce((sum, row) => sum + (row.date <= until ? row.amount : 0), 0);
    const now = view.inProgress ? shipped.currentMonth : null, added = end => (now ? now[end] - now.spentSoFar : 0) + shipped.months.slice(0, lead).reduce((sum, m) => sum + m[end], 0);
    const months = lead + (view.inProgress ? (length - dayOfMonth) / length : 0);
    const plain = usualRest + lead * typical, reach = 1.2816 * spread * Math.sqrt(months);
    // An amount somebody might ask about, drawn without looking at the plan.
    const asked = typical * months * (0.7 + 0.7 * wanted), under = sorted.reduce((n, total) => n + (total <= asked * 100 ? 1 : 0), 0);
    let apart = null;
    if (bill && without) {
      const differences = new Float64Array(PATHS);
      for (let p = 0; p < PATHS; p++) differences[p] = plan.total[at + p] - without.total[at + p];
      differences.sort();
      const name = spending.merchants[bill.code], code = merchantOf.merchants.indexOf(name);
      let really = 0;
      for (let i = 0; i < merchantOf.n; i++) if (merchantOf.merchant[i] === code && merchantOf.cents[i] < 0 && merchantOf.day[i] >= view.start && merchantOf.day[i] <= plan.calendar[h].end) really -= merchantOf.cents[i];
      apart = { name, varies: bill.varies, lo: cents(quantile(differences, 0.1) / 100), hi: cents(quantile(differences, 0.9) / 100), truth: cents(really / 100) };
    }
    rowsOut.push({
      k, sim, kind, group: groupAt(lead), lead, before, day: dayOfMonth, months: Math.round(1000 * months) / 1000, typical: cents(typical), truth: cents(truth),
      lo: cents(quantile(sorted, 0.1) / 100), mid: cents(quantile(sorted, 0.5) / 100), hi: cents(quantile(sorted, 0.9) / 100),
      shipped: [added('lo'), added('point'), added('hi')].map(cents), plain: [Math.max(0, plain - reach), plain, plain + reach].map(cents),
      asked: cents(asked), chance: under / PATHS, bill: apart,
    });
  }
}

for (let k = 0; k < N; k++) {
  const rand = mulberry32(SEED * 7919 + k), shape = SHAPES[k % SHAPES.length], before = 4 + Math.floor(rand() * 37);
  const rows = household(SEED * 100_003 + k, { months: before + MONTHS, shape });
  // "big shift": its rent moves for good in the month its life changes. Within the months to come, or in the two
  // before the cut or its own month, nobody can know it yet: counted apart, like the breaks of the second simulator.
  let change = Infinity;
  if (shape === 'big shift') {
    const rents = rows.filter(row => row.description.startsWith('TRANSFER RENT')).map(row => row.amount), at = rents.findIndex((rent, i) => i > 0 && rent !== rents[i - 1]);
    change = at < 0 ? Infinity : at - before;              // in months from the month of the cut
  }
  study(k, 'first', shape, rows, +rows[0].date.slice(0, 4) * 12 + +rows[0].date.slice(5, 7) - 1, before, rand,
    lead => (!HARD.has(shape) ? 'everyday' : change > -3 && change <= lead ? 'unseen' : 'hard'));
}
for (let k = 0; k < N; k++) {
  const rand = mulberry32(SEED * 104_729 + k), before = 4 + Math.floor(rand() * 37), when = ['never', 'never', 'before', 'after'][k % 4];
  const kind = when === 'never' ? null : BREAKS[Math.floor(rand() * BREAKS.length)];
  const at = when === 'before' ? Math.max(1, before - 3 - Math.floor(rand() * 6)) : before + 1 + Math.floor(rand() * 6);
  const { rows, firstMonth } = life(SEED * 200_003 + k, { months: before + MONTHS, broken: kind, at });
  study(N + k, 'second', kind ?? 'undisturbed', rows, firstMonth, before, rand,
    lead => (when === 'never' ? 'second' : when === 'before' ? 'broken before' : lead >= at - before ? 'broken after' : 'second'));
}

// ---------- the scores and the bar (docs/PLAN-AHEAD.md) ----------

export const BAR = { heldFrom: 0.75, heldTo: 0.9, kindFrom: 0.65, partFrom: 0.7, brokenBefore: 0.65, chanceApart: 0.08, chanceAverage: 0.05, chanceCases: 100, missMargin: 1.02, billHeld: 0.75 };
const GROUPS = ['everyday', 'hard', 'second', 'broken before', 'unseen', 'broken after'];
const held = (rows, lo, hi) => mean(rows.map(row => +(row.truth >= lo(row) && row.truth <= hi(row))));
const miss = (rows, point) => mean(rows.map(row => Math.abs(point(row) - row.truth) / row.typical));
/** Gneiting and Raftery's interval score at 80%, per month of the horizon, as a share of a typical month: smaller is better. */
const intervalScore = (rows, lo, hi) => mean(rows.map(row => (hi(row) - lo(row) + 10 * (Math.max(0, lo(row) - row.truth) + Math.max(0, row.truth - hi(row)))) / row.typical / Math.max(1, row.months)));
/** A share of ones with its 95% interval: households drawn again, 2,000 times. At one lead every household is one row. */
const again = mulberry32(SEED ^ 0x2545f491);
function share(ones) {
  if (!ones.length) return { n: 0, share: null, from: null, to: null };
  const p = mean(ones), draws = Array.from({ length: 2000 }, () => { let sum = 0; for (let i = 0; i < ones.length; i++) if (again() < p) sum++; return sum / ones.length; }).sort((a, b) => a - b);
  return { n: ones.length, share: p, from: draws[49], to: draws[1949] };
}
const inside = row => +(row.truth >= row.lo && row.truth <= row.hi);
const summary = { seed: SEED, households: 2 * N, withoutPlan, paths: PATHS, leads: {} };
for (const lead of LEADS) {
  const at = rowsOut.filter(row => row.lead === lead), groups = {};
  for (const group of GROUPS) {
    const rows = at.filter(row => row.group === group);
    if (!rows.length) continue;
    groups[group] = {
      n: rows.length, held: held(rows, r => r.lo, r => r.hi), interval: (({ from, to }) => [from, to])(share(rows.map(inside))), below: mean(rows.map(r => +(r.truth < r.lo))), above: mean(rows.map(r => +(r.truth > r.hi))),
      shippedHeld: held(rows, r => r.shipped[0], r => r.shipped[2]), plainHeld: held(rows, r => r.plain[0], r => r.plain[2]),
      miss: miss(rows, r => r.mid), shippedMiss: miss(rows, r => r.shipped[1]), plainMiss: miss(rows, r => r.plain[1]),
      score: intervalScore(rows, r => r.lo, r => r.hi), shippedScore: intervalScore(rows, r => r.shipped[0], r => r.shipped[2]), plainScore: intervalScore(rows, r => r.plain[0], r => r.plain[2]),
    };
  }
  const chances = {};
  for (const group of ['everyday', 'hard', 'second']) {
    const rows = at.filter(row => row.group === group);
    const fifths = [0, 1, 2, 3, 4].map(f => rows.filter(row => Math.min(4, Math.floor(row.chance * 5)) === f)).map(part => (part.length
      ? { n: part.length, stated: mean(part.map(row => row.chance)), happened: mean(part.map(row => +(row.truth <= row.asked))) } : { n: 0, stated: null, happened: null }));
    chances[group] = { fifths, average: fifths.reduce((sum, f) => sum + (f.n ? (f.n / rows.length) * Math.abs((f.happened ?? 0) - (f.stated ?? 0)) : 0), 0) };
  }
  const bills = at.filter(row => row.bill && ['everyday', 'hard', 'second'].includes(row.group));
  const e = groups.everyday, inBand = group => group.held >= BAR.heldFrom && group.held <= BAR.heldTo;
  const billInside = row => +(row.bill.truth >= row.bill.lo - 0.005 && row.bill.truth <= row.bill.hi + 0.005);
  // A range that is one number is right by construction where the bill cannot move (it is paid already, or not due).
  const point = row => row.bill.hi - row.bill.lo < 0.005, bill = mean(bills.map(billInside));
  const kinds = Object.fromEntries(SHAPES.map(kind => [kind, share(at.filter(row => row.kind === kind && row.group !== 'unseen').map(inside))]));
  const hardWithUnseen = share(at.filter(row => row.group === 'hard' || row.group === 'unseen').map(inside));
  const fellOut = { first: at.filter(row => row.group === 'unseen').length / at.filter(row => row.sim === 'first').length, ofBigShift: at.filter(row => row.group === 'unseen').length / at.filter(row => row.kind === 'big shift').length,
    second: at.filter(row => row.group === 'broken after').length / at.filter(row => row.sim === 'second').length };
  // This month: by the part of it the plan was made in.
  const parts = lead ? null : Object.fromEntries([[1, 10], [11, 20], [21, 31]].map(([from, to]) => [`${from} to ${to === 31 ? 'the end' : to}`, share(at.filter(row => row.group === 'everyday' && row.day >= from && row.day <= to).map(inside))]));
  const bar = {
    a: inBand(e) && inBand(groups.hard) && inBand(groups.second) && Object.values(kinds).every(kind => (kind.share ?? 0) >= BAR.kindFrom)
      && (!parts || Object.values(parts).every(part => (part.share ?? 0) >= BAR.partFrom)),
    b: chances.everyday.average <= BAR.chanceAverage && chances.everyday.fifths.every(f => f.n < BAR.chanceCases || Math.abs((f.happened ?? 0) - (f.stated ?? 0)) <= BAR.chanceApart),
    c: e.miss <= BAR.missMargin * Math.min(e.shippedMiss, e.plainMiss),
    d: e.score <= Math.min(e.shippedScore, e.plainScore),
    e: groups['broken before'].held >= BAR.brokenBefore,
    f: bill >= BAR.billHeld,
  };
  summary.leads[lead] = { groups, kinds, hardWithUnseen, fellOut, ...(parts && { parts }), chances,
    bill: { ...share(bills.map(billInside)), held: bill, points: mean(bills.map(row => +point(row))), without: share(bills.filter(row => !point(row)).map(billInside)) }, bar, passes: Object.values(bar).every(Boolean) };
}

const pct = value => (value === null ? '–' : `${(100 * value).toFixed(1)}%`);
const table = (header, rows) => `${[`| ${header.join(' | ')} |`, `|${header.map((_, i) => (i > 1 ? '---:' : '---')).join('|')}|`, ...rows.map(row => `| ${row.join(' | ')} |`)].join('\n')}\n`;
const name = lead => (lead === 0 ? 'this month' : `${lead} ahead`);
log(`# Plan ahead, seed ${SEED}: ${2 * N} simulated households, ${PATHS} paths each, ${withoutPlan} without a plan\n`);
log(table(['to the end of', 'households', 'n', '80% fan held', 'below / above', 'shipped, added up', 'plain rule', 'miss: plan', 'shipped', 'plain', 'interval score: plan', 'shipped', 'plain'],
  LEADS.flatMap(lead => Object.entries(summary.leads[lead].groups).map(([group, g]) => [name(lead), group, g.n, `**${pct(g.held)}** (${pct(g.interval[0])} to ${pct(g.interval[1])})`, `${pct(g.below)} / ${pct(g.above)}`, pct(g.shippedHeld), pct(g.plainHeld),
    g.miss.toFixed(3), g.shippedMiss.toFixed(3), g.plainMiss.toFixed(3), g.score.toFixed(3), g.shippedScore.toFixed(3), g.plainScore.toFixed(3)]))));
const withInterval = s => (s.n ? `${pct(s.share)} (${pct(s.from)} to ${pct(s.to)}) of ${s.n}` : '–');
log(table(['80% fan held, by kind', ...LEADS.map(name)], [...SHAPES.map(kind => [kind, ...LEADS.map(lead => withInterval(summary.leads[lead].kinds[kind]))]),
  ['the hard kinds with the unseen', ...LEADS.map(lead => withInterval(summary.leads[lead].hardWithUnseen))],
  ['left out as unseen: first simulator (of big shift)', ...LEADS.map(lead => `${pct(summary.leads[lead].fellOut.first)} (${pct(summary.leads[lead].fellOut.ofBigShift)})`)],
  ['left out as broken after: second simulator', ...LEADS.map(lead => pct(summary.leads[lead].fellOut.second))]]));
log(table(['this month, everyday kinds, made on day', '80% fan held'], Object.entries(summary.leads[0].parts ?? {}).map(([days, s]) => [days, withInterval(s)])));
log(table(['one bill cancelled', 'held', 'the range is one number', 'held without those'], LEADS.map(lead => { const { bill } = summary.leads[lead]; return [name(lead), withInterval(bill), pct(bill.points), withInterval(bill.without)]; })));
log(table(['to the end of', 'households', ...['under 20%', '20 to 40%', '40 to 60%', '60 to 80%', 'over 80%'].map(t => `stated ${t}: happened (n)`), 'apart on average'],
  LEADS.flatMap(lead => Object.entries(summary.leads[lead].chances).map(([group, { fifths, average }]) => [name(lead), group, ...fifths.map(f => (f.n ? `${pct(f.stated)} → ${pct(f.happened)} (${f.n})` : '–')), pct(average)]))));
log(table(['to the end of', '', 'a held', 'b chances', 'c middle', 'd score', 'e after a break', 'f one bill', 'passes'],
  LEADS.map(lead => { const { bar, bill, passes } = summary.leads[lead]; return [name(lead), `bill: ${pct(bill.held)} of ${bill.n}`, ...Object.values(bar).map(v => (v ? 'yes' : 'NO')), `**${passes ? 'yes' : 'NO'}**`]; })));
if (OUT) {
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${SEED}-rows.jsonl`);
  writeFileSync(file, '');
  for (let i = 0; i < rowsOut.length; i += 1000) appendFileSync(file, `${rowsOut.slice(i, i + 1000).map(row => JSON.stringify(row)).join('\n')}\n`);
  const code = ['src/engine/plan.js', 'src/engine/forecast.js', 'bench/plan-study.mjs', 'bench/lives.mjs', 'bench/forecast.mjs'];
  const { readFileSync } = await import('node:fs');
  summary.code = Object.fromEntries(code.map(f => [f, createHash('sha256').update(readFileSync(new URL(`../${f}`, import.meta.url))).digest('hex').slice(0, 16)]));
  summary.rows = createHash('sha256').update(readFileSync(file)).digest('hex');
  writeFileSync(path.join(OUT, `${SEED}.json`), `${JSON.stringify(summary, null, 1)}\n`);
}
