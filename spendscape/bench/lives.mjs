// A second simulator of households, for the study of "Plan ahead" (docs/PLAN-AHEAD.md). It is written to
// differ from bench/forecast.mjs, whose households the forecast was built on, wherever it can:
//   - days are spent around the payday, not evenly: most right after it, least before the next one;
//   - good and bad stretches last for weeks (a mood that carries over from week to week);
//   - one or two trips a year, booked weeks ahead, during which nothing is bought at home;
//   - electricity follows the season; the rent and some subscriptions go up in January;
//   - bills move with weekends; cash comes in round withdrawals; large amounts have a heavy tail;
//   - school costs in September, gifts in December.
// And lives break, which no method can see coming (`broken`): a job is lost, somebody moves, a child arrives.
// `at` is the month of the break, counted from the first. Everything is made up; there is no real statement in it.
import { mulberry32 } from './gen.mjs';
import { daysFromCivil, daysInMonth, isoDay } from '../src/engine/calendar.js';

export const BREAKS = ['job lost', 'move', 'child'];

export function life(seed, { months, start = 2023 * 12, broken = null, at = -1 }) {
  const rand = mulberry32(seed ^ 0x5bd1e995);
  const between = (lo, hi) => lo + rand() * (hi - lo), whole = (lo, hi) => Math.floor(between(lo, hi + 1)), chance = p => rand() < p;
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const pick = list => list[Math.floor(rand() * list.length)];
  const rows = [];
  const add = (day, description, amount) => { if (amount) rows.push({ date: isoDay(day), description, amount: Math.round(amount * 100) / 100 }); };
  const first = start + whole(0, 11), size = Math.exp(0.35 * normal());
  const payday = pick([1, 25, 28, 30]), rentShare = between(0.25, 0.45), income = 2300 * size;
  let rent = Math.round(income * rentShare / 5) * 5, landlord = 'STANDING ORDER HOFFMANN IMMOBILIEN', power = 'STADTWERKE ENERGIE';
  const weekly = income * between(0.05, 0.1), mood = { value: 0, carry: between(0.5, 0.85), size: between(0.1, 0.25) };
  const shops = ['REWE MARKT', 'ALDI SUED', 'EDEKA', 'DM DROGERIE'], out = ['BAECKEREI MUELLER', 'RESTAURANT LINDE', 'KANTINE', 'BAR ZENTRAL', 'LIEFERANDO'];
  const cash = chance(0.6) ? pick([50, 100, 200]) : 0, tripMonths = new Set([whole(5, 8), ...(chance(0.5) ? [whole(1, 4)] : [])]);
  const subscriptions = Array.from({ length: whole(2, 6) }, (_, k) => ({
    name: `${['STREAMING', 'MOBILFUNK', 'FITNESS', 'ZEITUNG', 'CLOUD', 'VEREIN'][k]} ABO`, day: whole(1, 28), amount: Math.round(between(5, 55)) - 0.01, rises: chance(0.5),
  }));
  const insurance = { month: whole(0, 11), amount: between(250, 800) }, school = chance(0.35) ? between(100, 400) : 0, gifts = between(0.15, 0.5);
  let spending = 1, nursery = 0;
  // money that moves on a weekend moves on the Monday
  const workday = day => { const weekday = (((day + 4) % 7) + 7) % 7; return weekday === 6 ? day + 2 : weekday === 0 ? day + 1 : day; };
  let awayFrom = -1, awayTo = -2, awayRate = 0;
  for (let k = 0; k < months; k++) {
    const ordinal = first + k, year = Math.floor(ordinal / 12), month = ordinal % 12, length = daysInMonth(year, month + 1), zero = daysFromCivil(year, month + 1, 1) - 1;
    const since = broken && k >= at ? k - at : -1;
    if (since === 0 && broken === 'move') {
      rent = Math.round(rent * between(0.75, 1.5) / 5) * 5;
      landlord = 'STANDING ORDER WOHNBAU GENOSSENSCHAFT'; power = 'OEKOSTROM NORD';
      add(zero + whole(1, 10), 'KAUTION WOHNBAU', -rent * 2);
      add(zero + whole(5, 20), 'UMZUG SCHNELL GMBH', -between(400, 1400));
      for (let n = whole(2, 5); n > 0; n--) add(zero + whole(1, length), 'MOEBELHAUS', -between(80, 700));
      shops.splice(0, 2, 'LIDL', 'NETTO');
    }
    if (since === 0 && broken === 'child') {
      for (let n = whole(3, 6); n > 0; n--) add(zero + whole(1, length), 'BABYMARKT', -between(60, 500));
      nursery = between(200, 700);
    }
    if (broken === 'child' && since >= 0) spending = 1.2;
    if (broken === 'job lost' && since >= 0) { spending = Math.max(0.6, 1 - 0.15 * (since + 1)); if (since === 1) subscriptions.splice(2); }
    if (month === 0 && k > 0) { rent = Math.round(rent * between(1, 1.05)); for (const s of subscriptions) if (s.rises && chance(0.6)) s.amount = Math.round(s.amount * between(1.04, 1.2)) - 0.01; }
    if (!(broken === 'job lost' && since >= 0)) add(workday(zero + Math.min(payday, length)), 'GEHALT MUSTERMANN GMBH', income); else add(workday(zero + 28), 'BUNDESAGENTUR', income * 0.6);
    add(workday(zero + 1), landlord, -rent);
    add(workday(zero + 15), power, -income * 0.03 * (1 + 0.45 * Math.cos((2 * Math.PI * month) / 12)) * Math.exp(0.1 * normal()));
    for (const s of subscriptions) add(workday(zero + Math.min(s.day, length)), s.name, -s.amount);
    if (month === insurance.month) { add(zero + whole(1, 12), 'HUK VERSICHERUNG', -insurance.amount); insurance.amount *= between(0.98, 1.08); }
    if (nursery && since >= 6) add(workday(zero + 3), 'KITA SONNENSCHEIN', -nursery);
    if (school && month === 8) for (let n = whole(1, 3); n > 0; n--) add(zero + whole(1, 20), 'SCHULBEDARF', -school * between(0.3, 0.8));
    if (tripMonths.has(month + 1) && !(broken === 'job lost' && since >= 0)) {
      const leaves = zero + whole(3, 18);
      awayFrom = leaves; awayTo = leaves + whole(4, 13); awayRate = income * between(0.02, 0.05);
      add(leaves - whole(20, 70), pick(['LUFTHANSA', 'BAHN', 'BOOKING.COM']), -income * between(0.08, 0.35));
    }
    if (chance(0.12)) add(zero + whole(1, length), pick(['WERKSTATT', 'ZAHNARZT', 'MEDIA MARKT', 'HANDWERKER']), -Math.min(4, 0.06 / (1 - rand()) ** 0.7) * income);
    for (let d = 1; d <= length; d++) {
      const day = zero + d, weekday = (((day + 4) % 7) + 7) % 7;
      if (weekday === 1) mood.value = mood.carry * mood.value + Math.sqrt(1 - mood.carry ** 2) * mood.size * normal();
      if (day >= awayFrom && day <= awayTo) { add(day, pick(['HOTEL', 'TRATTORIA', 'MUSEUM', 'TANKSTELLE']), -awayRate * Math.exp(0.5 * normal())); continue; }
      const sincePay = (((d - payday) % length) + length) % length, purse = 1.25 - (0.5 * sincePay) / length;
      const level = spending * purse * Math.exp(mood.value) * (month === 11 ? 1 + gifts : 1);
      if (weekday === 0) continue;                                   // shops are closed on Sundays
      if (chance(0.35)) add(day, pick(shops), -weekly * 0.45 * level * Math.exp(0.35 * normal()));
      if (chance(0.3)) add(day, pick(out), -weekly * 0.16 * level * Math.exp(0.6 * normal()));
      if (chance(0.05)) add(day, pick(['H&M', 'THALIA', 'OBI', 'AMAZON']), -weekly * 0.7 * level * Math.exp(0.7 * normal()));
      if (cash && chance(0.09 * level)) add(day, 'GELDAUTOMAT SPARKASSE', -cash);
    }
  }
  const from = isoDay(daysFromCivil(Math.floor(first / 12), first % 12 + 1, 1)), to = first + months;
  const end = isoDay(daysFromCivil(Math.floor(to / 12), to % 12 + 1, 1) - 1);
  return { rows: rows.filter(r => r.date >= from && r.date <= end).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), firstMonth: first };
}
