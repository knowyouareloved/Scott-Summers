// Seeded scale generator for the benchmark and the property tests.
//
// It stretches the idea of src/sample.js (same seeded PRNG, same kind of merchants) to any
// number of rows, in day order like a bank export. The knob that matters is `refShare`:
// the share of card rows that carry a unique reference number. The engine categorises
// once per DISTINCT description, so its cost follows that number, not the row count; a
// benchmark that hides the cardinality of its input says nothing.
//
// No Node APIs in here: the property tests import it in the browser too.

export function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BRANDS = ['MERCADONA', 'CARREFOUR EXPRESS', 'LIDL SUPERMERCADO', 'DIA SUPERMERCADO', 'UBER TRIP HELP.UBER.COM',
  'CABIFY', 'BOLT RIDE', 'STARBUCKS', 'GLOVO APP ORDER', 'TABERNA LA CANTABRA', 'SUSHI YA', 'PIZZA MARZANO',
  'CAFE COMERCIAL', 'AMAZON EU SARL', 'ZARA ESPANA', 'DECATHLON', 'FNAC', 'PRIMARK', 'FARMACIA LICENCIADO ROMERO',
  'REPSOL FUEL', 'RENFE', 'PARKING SABA', 'EL CORTE INGLES', 'MEDIAMARKT', 'IKEA', 'ALDI', 'EROSKI', 'ALCAMPO',
  'BURGER KING', 'MCDONALDS', 'KIOSKO PRENSA', 'FERRETERIA LOPEZ', 'PELUQUERIA ANA', 'LIBRERIA CERVANTES',
  'CASA DEL LIBRO', 'RYANAIR', 'VUELING AIRLINES', 'BOOKING.COM HOTEL', 'AIRBNB', 'CLINIC DENTAL SONRISA'];
const CITIES = ['MADRID', 'BARCELONA', 'VALENCIA', 'SEVILLA', 'BILBAO', 'MALAGA', 'ZARAGOZA', 'GRANADA', 'VIGO', 'GIJON',
  'ALICANTE', 'CORDOBA', 'MURCIA', 'PALMA', 'OVIEDO', 'SANTANDER', 'TOLEDO', 'LEON', 'CADIZ', 'SALAMANCA',
  'BURGOS', 'ALBACETE', 'LOGRONO', 'BADAJOZ', 'HUELVA'];
// [description, price in cents, day of month]
const SUBSCRIPTIONS = [['CARD PAYMENT NETFLIX.COM', 1399, 7], ['SPOTIFY P2B7C9 STOCKHOLM', 1099, 12], ['BASIC-FIT SPAIN GYM MEMBERSHIP', 2999, 2],
  ['ICLOUD STORAGE APPLE.COM/BILL', 299, 18], ['DIGI SPAIN TELECOM FIBRA', 3000, 5], ['DISNEY PLUS SUBSCRIPTION', 999, 21]];
const MERCHANTS = BRANDS.flatMap(b => CITIES.map(c => `${b} ${c}`));

const DAY_MS = 86_400_000;
const END_DAY = Date.UTC(2026, 8, 30);   // every generated statement ends on 2026-09-30, like the sample

/** Fill in the defaults so callers (and BENCH.md) can print exactly what was generated. */
export function generatorParams({ rows = 100_000, years = 10, seed = 42, refShare = 0.2, dirtyShare = 0 } = {}) {
  // One generated "household" writes about 2,200 rows a year (a busy shared account); a bigger table is more households
  // sharing one statement, which is what keeps rent, salary and subscriptions realistic.
  const households = Math.max(1, Math.round(rows / (years * 2200)));
  return { rows, years, seed, refShare, dirtyShare, households, to: '2026-09-30' };
}

/**
 * Walk the statement day by day and call emit(isoDate, description, cents) for each row.
 * Produces about `rows` rows (the fixed monthly lines make the exact count vary slightly).
 */
function walk(params, emit) {
  const { rows, years, seed, refShare, households } = generatorParams(params);
  const rand = mulberry32(seed);
  const days = Math.max(1, Math.round(years * 365.25));
  const start = END_DAY - (days - 1) * DAY_MS;
  const perDay = rows / days;
  // Skewed pick: multiplying two uniforms favours the low indexes, so a few merchants dominate.
  const pickMerchant = () => MERCHANTS[Math.floor(rand() * rand() * MERCHANTS.length)];
  let carry = 0;
  for (let d = 0; d < days; d++) {
    const date = new Date(start + d * DAY_MS);
    const iso = date.toISOString().slice(0, 10);
    const dom = date.getUTCDate();
    let today = 0;
    for (let h = 0; h < households; h++) {
      if (dom === 1) { emit(iso, `TRANSFER RENT - ALQUILER CALLE ${CITIES[h % CITIES.length]} ${h}`, -(70000 + (h % 9) * 5000)); today++; }
      if (dom === 28) { emit(iso, `NOMINA ACME CONSULTING SL PAYROLL ${h}`, 200000 + (h % 13) * 11000); today++; }
      for (const [name, price, day] of SUBSCRIPTIONS) {
        if (dom === day && (h + day) % 3 !== 0) { emit(iso, `${name} ${4000 + h}`, -price); today++; }
      }
    }
    carry += perDay - today;
    while (carry >= 1) {
      carry--;
      let description = pickMerchant();
      const r = rand();
      if (r < refShare) description = `CARD PAYMENT ${description} REF ${Math.floor(rand() * 1e9)}`;   // unique: the cardinality knob
      else if (r < refShare + 0.2) description = `${description} *${1000 + Math.floor(rand() * 40)}`;   // a few card suffixes
      const big = rand() < 0.002;
      const cents = Math.round((big ? 400 + rand() * 1500 : 3 + rand() * rand() * 120) * 100);
      if (rand() < 0.01) emit(iso, 'BIZUM FROM LAURA GARCIA', cents);
      else emit(iso, description, -cents);
    }
  }
}

const fixed2 = cents => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;

// Malformed rows, one of each kind in turn. Each is wrong under any reading of the file.
const DIRTY_KINDS = ['impossible_date', 'bad_date', 'missing_date', 'bad_amount', 'zero_amount', 'column_count'];
function dirtyLine(kind, iso) {
  switch (kind) {
    case 'impossible_date': return `${iso.slice(0, 4)}-02-30,"TABERNA LA CANTABRA",-18.40`;
    case 'bad_date': return 'PENDING,"CARD AUTHORISATION HOLD",-15.00';
    case 'missing_date': return ',"COMISION MANTENIMIENTO CUENTA",-6.00';
    case 'bad_amount': return `${iso},"CARD AUTHORISATION HOLD",pending`;
    case 'zero_amount': return `${iso},"BALANCE ADJUSTMENT",0.00`;
    default: return `${iso},"STATEMENT SUBTOTAL"`;
  }
}

/**
 * The statement as CSV text plus what is in it:
 * { text, params, rowsRead, good, dirty, dirtyByKind }.
 * Clean ISO layout (`Date,Description,Amount`, every description quoted) like src/sample.js.
 * With `dirtyShare` > 0, that share of rows is followed by a malformed row.
 */
export function generateDetailed(opts = {}) {
  const params = generatorParams(opts);
  const rand = mulberry32(params.seed ^ 0x5eed);   // separate stream: dirt never changes the good rows
  const lines = ['Date,Description,Amount'];
  const dirtyByKind = {};
  let good = 0, dirty = 0;
  walk(params, (iso, description, cents) => {
    lines.push(`${iso},"${description}",${fixed2(cents)}`);
    good++;
    if (params.dirtyShare > 0 && rand() < params.dirtyShare) {
      const kind = DIRTY_KINDS[dirty % DIRTY_KINDS.length];
      lines.push(dirtyLine(kind, iso));
      dirtyByKind[kind] = (dirtyByKind[kind] ?? 0) + 1;
      dirty++;
    }
  });
  return { text: lines.join('\n'), params, rowsRead: good + dirty, good, dirty, dirtyByKind };
}

/** Just the CSV text. */
export const generate = opts => generateDetailed(opts).text;

/** The same statement as row objects { date, description, cents } (for small inputs). */
export function generateRows(opts = {}) {
  const rows = [];
  walk(opts, (date, description, cents) => rows.push({ date, description, cents }));
  return rows;
}

// ---- Writing rows in the formats banks actually use (for the property tests) ----
const quoteField = (text, delimiter, always) =>
  (always || text.includes(delimiter) || /["\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
const grouped = (cents, thousands, decimal) => {
  const abs = Math.abs(cents);
  const units = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, thousands);
  return `${cents < 0 ? '-' : ''}${units}${decimal}${String(abs % 100).padStart(2, '0')}`;
};

export const FORMATS = {
  // ISO dates, comma, signed amount with a decimal point.
  iso: {
    header: 'Date,Description,Amount', delimiter: ',',
    row: (t, q) => `${t.date},${quoteField(t.description, ',', q)},${fixed2(t.cents)}`,
  },
  // Spanish: semicolon, dd/mm/yyyy, 1.234,56.
  es: {
    header: 'Fecha;Concepto;Importe', delimiter: ';',
    row: (t, q) => `${t.date.slice(8, 10)}/${t.date.slice(5, 7)}/${t.date.slice(0, 4)};${quoteField(t.description, ';', q)};${grouped(t.cents, '.', ',')}`,
  },
  // US statement: mm/dd/yyyy, positive amounts in a Debit or a Credit column.
  us: {
    header: 'Transaction Date,Payee,Debit,Credit', delimiter: ',',
    row: (t, q) => `${t.date.slice(5, 7)}/${t.date.slice(8, 10)}/${t.date.slice(0, 4)},${quoteField(t.description, ',', q)},${t.cents < 0 ? fixed2(-t.cents) : ''},${t.cents > 0 ? fixed2(t.cents) : ''}`,
  },
};

/**
 * Write rows [{ date, description, cents }] as CSV text in one of FORMATS.
 * `extraLines` are inserted verbatim: [{ before: rowIndex, raw }] (for malformed rows).
 */
export function formatRows(rows, { format = 'iso', eol = '\n', quoteAll = false, trailingNewline = false, extraLines = [] } = {}) {
  const f = FORMATS[format];
  const lines = [f.header];
  rows.forEach((t, k) => {
    for (const x of extraLines) if (x.before === k) lines.push(x.raw);
    lines.push(f.row(t, quoteAll));
  });
  for (const x of extraLines) if (x.before >= rows.length) lines.push(x.raw);
  return lines.join(eol) + (trailingNewline ? eol : '');
}
