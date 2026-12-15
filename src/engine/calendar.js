// Calendar arithmetic on day numbers. A date in the engine is an integer, days since
// 1970-01-01 in the proleptic Gregorian calendar; nothing here touches Date or a time zone.

export const isLeapYear = year => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Days in a month, month 1 to 12. */
export function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** Days since 1970-01-01 for a valid civil date (equals toDay() in analyze.js). */
export function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400), yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** Days since epoch → [year, month 1-12, day 1-31] (Howard Hinnant's civil_from_days). */
export function civilFromDay(dayNumber) {
  const z = dayNumber + 719468;
  const era = Math.floor(z / 146097), dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524)
    - Math.floor(dayOfEra / 146096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shifted = Math.floor((5 * dayOfYear + 2) / 153);          // months counted from March
  const day = dayOfYear - Math.floor((153 * shifted + 2) / 5) + 1;
  const month = shifted < 10 ? shifted + 3 : shifted - 9;
  return [yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day];
}

const pad2 = value => (value < 10 ? '0' : '') + value;

/** Days since epoch → 'YYYY-MM-DD'. */
export function isoDay(dayNumber) {
  const [year, month, day] = civilFromDay(dayNumber);
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

/** Days since epoch → 'YYYY-MM', the key of a month. */
export function isoMonth(dayNumber) {
  const [year, month] = civilFromDay(dayNumber);
  return `${String(year).padStart(4, '0')}-${pad2(month)}`;
}

/**
 * 'YYYY-MM-DD' → days since epoch.
 * NaN for anything that is not a real calendar date ('2026-02-30' does not roll over).
 */
export function dayOfIso(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const year = +date.slice(0, 4), month = +date.slice(5, 7), day = +date.slice(8, 10);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return NaN;
  return daysFromCivil(year, month, day);
}
