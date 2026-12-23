// Seeded worlds for the learning benchmark: one invented person's merchants, with the true
// category of each, written the way banks write them. English and Spanish, no real data.
//
// A world is drawn in four layers, because they are four different problems:
//   known   a name the word list was written for ("MERCADONA", "FARMACIA RUIZ"): learning can
//           only do harm here;
//   chain   the same brand in several towns or branches ("CONSUM 4521 GIJON"): one
//           correction should be enough for the others;
//   trade   an independent shop whose name says what it is ("PELUQUERIA ANA", "HARBOUR
//           BARBERS"): learnable once the word has been seen, not before;
//   opaque  a name that says nothing ("GARCIA E HIJOS SL", "MARLOWE & FINCH"): nobody can
//           know, and the right answer is to leave it alone.
// How many of each a real statement has is an assumption, not a measurement; the benchmark
// therefore also varies the opaque share.
//
// Every brand, trade word and town belongs to one of two halves, 'dev' or 'test'. The
// threshold in src/engine/learn.js was chosen on 'dev' worlds; the published table uses
// 'test' worlds, whose brands, trades and towns the choice never saw. First names, surnames and the
// filler of shop names are shared: they mean nothing in either half.
//
// No Node APIs in here: the tests import it in the browser too.
import { mulberry32 } from './gen.mjs';

/** Trades: spellings of one trade separated by '|'. A leading ~ puts the name before the word
 *  (English order: "HARBOUR BARBERS"); without it the word comes first ("PELUQUERIA ANA"). */
const TRADES = {
  Groceries: ['PANADERIA|PANADERIAS|PAN Y BOLLERIA', '~BAKERY|~BAKERIES|~BAKEHOUSE', 'FRUTERIA|FRUTAS|FRUTAS Y VERDURAS', '~GREENGROCERS|~FRUIT & VEG', 'CARNICERIA|CARNICERIAS|CARNICAS', '~BUTCHERS|~BUTCHER',
    'PESCADERIA|PESCADOS', '~FISHMONGERS|~FISHMONGER', 'ULTRAMARINOS|COLMADO', '~DELI|~DELICATESSEN', 'CHARCUTERIA|JAMONERIA', '~CONVENIENCE STORE|~MINI MARKET', 'HERBOLARIO|HERBORISTERIA', '~FARM SHOP|~ORGANICS', 'ALIMENTACION|AUTOSERVICIO', '~WINES|~WINE MERCHANTS'],
  Dining: ['REST.|REST', '~DINER|~BISTRO', 'CERVECERIA|CERVECERIAS', '~BREWERY|~TAPROOM', 'ASADOR|ASADOR DE POLLOS', '~GRILL|~STEAKHOUSE', 'MARISQUERIA|ARROCERIA', '~TAVERN|~ALEHOUSE',
    'HELADERIA|HELADOS', '~GELATO|~ICE CREAM', 'BOCATERIA|BOCADILLOS', '~SANDWICHES|~BAGELS', 'MESON|MESON EL', '~KITCHEN|~CANTEEN', 'CHURRERIA|CHOCOLATERIA', '~NOODLES|~RAMEN BAR', 'SIDRERIA|MARISCOS', '~BAKED POTATOES|~FISH & CHIPS', 'BODEGA|VINOTECA', '~TEA ROOMS|~TEAROOM'],
  Transport: ['GASOLINERA|ESTACION DE SERVICIO|E.S.', '~SERVICE STATION|~PETROL', 'APARCAMIENTO|APARCAMIENTOS', '~CAR PARK|~CAR PARKS', 'AUTOPISTA|AUTOPISTAS|PEAJE', '~TOLL|~TOLLS', 'TALLER|TALLERES|TALLER MECANICO', '~MOTORS|~AUTO REPAIR',
    'NEUMATICOS|NEUMATICO', '~TYRES|~TYRE SERVICE', 'AUTOBUSES|AUTOCARES', '~COACHES|~BUS CO', 'LAVADO DE COCHES|AUTOLAVADO', '~CAR WASH|~HAND CAR WASH'],
  Travel: ['HOSTAL|HOSTALES', '~HOSTEL|~HOSTELS', 'VIAJES|AGENCIA DE VIAJES', '~TRAVEL|~TOURS', 'APARTAMENTOS|APARTAMENTOS TURISTICOS', '~INN|~GUEST HOUSE', 'CASA RURAL|TURISMO RURAL', '~LODGE|~CAMPSITE', 'FERRY|FERRIES', '~CRUISES|~CRUISE LINE'],
  Shopping: ['ZAPATERIA|CALZADOS', '~SHOES|~FOOTWEAR', 'JOYERIA|RELOJERIA', '~JEWELLERS|~JEWELLERY', 'JUGUETERIA|JUGUETES', '~TOYS|~TOY SHOP', 'FERRETERIA|FERRETERIAS', '~HARDWARE|~DIY',
    'MODAS|MODA', '~BOUTIQUE|~CLOTHING', 'FLORISTERIA|FLORES', '~FLORIST|~FLOWERS', 'ELECTRODOMESTICOS|INFORMATICA', '~ELECTRONICS|~COMPUTERS', 'BAZAR|REGALOS', '~GIFTS|~GIFT SHOP', 'PERFUMERIA|PERFUMERIAS', '~PERFUMERY|~COSMETICS', 'MERCERIA|TEJIDOS', '~FABRICS|~HABERDASHERY'],
  Health: ['PELUQUERIA|PELUQUERIAS|PELUQUEROS', '~BARBERS|~BARBER SHOP|~HAIRDRESSERS', 'OPTICA|OPTICAS', '~OPTICIANS|~EYECARE', 'FISIOTERAPIA|FISIOTERAPEUTA', '~PHYSIO|~PHYSIOTHERAPY', 'CENTRO MEDICO|CONSULTA MEDICA', '~SURGERY|~MEDICAL CENTRE',
    'PODOLOGO|PODOLOGIA', '~CHIROPODIST|~PODIATRY', 'ESTETICA|CENTRO DE ESTETICA', '~BEAUTY|~BEAUTY SALON|~NAILS', 'VETERINARIO|CLINICA VETERINARIA', '~VETS|~VETERINARY', 'POLIDEPORTIVO|CENTRO DEPORTIVO', '~YOGA|~PILATES', 'PSICOLOGA|PSICOLOGIA', '~THERAPY|~COUNSELLING'],
  Education: ['LIBRERIA|LIBRERIAS', '~BOOKSHOP|~BOOKSELLERS', 'ACADEMIA|ACADEMIA DE IDIOMAS', '~ACADEMY|~TUTORS', 'AUTOESCUELA|AUTOESCUELAS', '~DRIVING SCHOOL|~DRIVING LESSONS', 'PAPELERIA|COPISTERIA', '~STATIONERS|~STATIONERY', 'CONSERVATORIO|ESCUELA DE MUSICA', '~MUSIC LESSONS|~COLLEGE'],
  Housing: ['INMOBILIARIA|GESTION INMOBILIARIA', '~LETTINGS|~ESTATE AGENTS', 'COMUNIDAD DE PROPIETARIOS|COM. PROP.', '~PROPERTY MANAGEMENT|~PROPERTY MGMT', 'FONTANERIA|FONTANERO', '~PLUMBING|~PLUMBERS', 'MUEBLES|MUEBLERIA', '~FURNITURE|~INTERIORS', 'CERRAJERIA|CERRAJERO', '~LOCKSMITHS|~LOCKSMITH'],
  Utilities: ['AGUAS DE|AGUAS MUNICIPALES', '~ENERGY|~POWER', 'TELECOMUNICACIONES|TELEFONIA', '~BROADBAND|~MOBILE'],
  Subscriptions: ['SUSCRIPCION|SUSCRIPCION REVISTA', '~MAGAZINE|~NEWS DIGITAL', 'CUOTA APP|CUOTA MENSUAL APP', '~CLOUD|~PREMIUM APP'],
  Other: ['CAJERO|REINTEGRO CAJERO', '~ATM|~CASH MACHINE', 'COMISION|COMISIONES', '~BANK FEE|~OVERDRAFT FEE', 'ESTANCO|LOTERIAS', '~TOBACCONIST|~LOTTERY', 'AYUNTAMIENTO DE|TASAS', '~COUNCIL|~CITY COUNCIL', 'FUNDACION|DONATIVO', '~CHARITY|~HOSPICE', 'BIZUM A|ENVIO A', '~PERSONAL PAYMENT|~SENT'],
};

/** Chains with branches in many towns that the word list does not know. */
const CHAINS = {
  Groceries: ['CONSUM', 'HIPERCOR', 'AHORRAMAS', 'WAITROSE', 'SAINSBURYS', 'ASDA', 'MORRISONS', 'BONPREU', 'CONDIS', 'GADIS', 'SPAR', 'ICELAND', 'COVIRAN', 'BM', 'FROIZ'],
  Dining: ['100 MONTADITOS', 'GOIKO', 'NANDOS', 'WAGAMAMA', 'PRET A MANGER', 'GREGGS', 'COSTA', 'TELEPIZZA', 'VIPS', 'RODILLA', 'LEON', 'ITSU', 'GINOS', 'LLAOLLAO', 'FIVE GUYS', 'KFC'],
  Transport: ['SHELL', 'BP', 'GALP', 'ESSO', 'BALLENOIL', 'PLENOIL', 'NATIONAL RAIL', 'TFL', 'ALSA', 'AVANZA', 'NORAUTO', 'KWIK FIT', 'EMPARK', 'NCP'],
  Travel: ['PREMIER INN', 'TRAVELODGE', 'IBIS', 'NH COLLECTION', 'PARADORES', 'MELIA', 'EUROPCAR', 'HERTZ', 'TRENITALIA', 'EUROSTAR'],
  Shopping: ['MANGO', 'UNIQLO', 'BERSHKA', 'STRADIVARIUS', 'BOOTS', 'SUPERDRUG', 'ARGOS', 'TK MAXX', 'NEXT', 'SEPHORA', 'TIGER', 'MUJI', 'DRUNI', 'PRIMOR', 'WORTEN', 'CURRYS'],
  Health: ['PUREGYM', 'MCFIT', 'ALTAFIT', 'SPECSAVERS', 'GENERAL OPTICA', 'VITALDENT', 'QUIRONSALUD', 'BUPA', 'ALAIN AFFLELOU', 'NUFFIELD'],
  Education: ['WATERSTONES', 'BLACKWELLS', 'BRITISH COUNCIL', 'KUMON', 'WH SMITH', 'ABACUS'],
  Housing: ['LEROY MERLIN', 'B&Q', 'HOMEBASE', 'MAISONS DU MONDE', 'CONFORAMA', 'BRICOMART', 'DUNELM'],
  Utilities: ['YOIGO', 'OCTOPUS', 'THAMES', 'LOWI'],
  Subscriptions: ['AUDIBLE', 'DAZN', 'DROPBOX', 'STRAVA', 'DUOLINGO', 'FILMIN'],
  Other: ['CORREOS', 'POST OFFICE', 'WESTERN UNION', 'ONCE'],
};

/** Names with a word of the list in them; ~ as in TRADES, = is a brand on its own. */
const KNOWN = {
  Groceries: ['=MERCADONA', 'SUPERMARKET|SUPERMARKETS', '=ALDI', '=EROSKI', '=LIDL', '~GROCERS|~GROCERY', '=ALCAMPO', '=TESCO STORES'],
  Dining: ['RESTAURANTE|RESTAURANT', 'CAFE', '~COFFEE|~COFFEE SHOP', '=GLOVO', '=STARBUCKS', 'PIZZERIA|PIZZA', 'TABERNA|TABERNA LA', '~SUSHI', '=BURGER KING', '=DELIVEROO', '=MCDONALDS', '~PIZZA'],
  Transport: ['PARKING|PARKING PUBLICO', 'TAXI|TAXIS', '~PARKING', '~TAXIS', '=REPSOL', '=CABIFY', '=CEPSA', '=UBER TRIP'],
  Travel: ['HOTEL|HOTELES', '~HOTEL', '=RYANAIR', '=VUELING', '=BOOKING.COM', '=AIRBNB'],
  Shopping: ['=ZARA', '=AMAZON EU', '=PRIMARK', '=DECATHLON', '=EL CORTE INGLES', '=FNAC', '=H&M', '=ALIEXPRESS'],
  Health: ['FARMACIA', '~PHARMACY', 'GYM', '~DENTIST', 'CLINICA DENTAL|CLINICA', '~CLINIC', '~FITNESS', '=SANITAS'],
  Education: ['~BOOKS', '=UDEMY', '=CASA DEL LIBRO', '~SCHOOL'],
  Housing: ['ALQUILER', '=IKEA', '~LANDLORD', '~RENT'],
  Utilities: ['=IBERDROLA', '=VODAFONE', '=ENDESA', '=MOVISTAR', '~ELECTRIC', '~WATER'],
  Subscriptions: ['=NETFLIX.COM', '=SPOTIFY', '=DISNEY PLUS', '=ADOBE', '=PATREON', '=PLAYSTATION'],
  Other: ['~CHARITABLE TRUST', 'BIZUM A'],
};

const TOWNS = ['MADRID', 'LONDON', 'BARCELONA', 'MANCHESTER', 'VALENCIA', 'LEEDS', 'SEVILLA', 'BRISTOL', 'BILBAO', 'GLASGOW', 'ZARAGOZA', 'EDINBURGH', 'MALAGA', 'OXFORD',
  'GIJON', 'CAMBRIDGE', 'VIGO', 'BATH', 'LOGRONO', 'YORK', 'GETAFE', 'CROYDON', 'MOSTOLES', 'READING', 'ALCORCON', 'BRIGHTON', 'POZUELO', 'WIMBLEDON', 'SITGES', 'WHITBY', 'JAVEA', 'KESWICK', 'RONDA', 'LEWES', 'TARIFA', 'MARGATE'];
const PEOPLE = ['ANA', 'LOPEZ', 'GARCIA', 'MARTINEZ', 'LUCIA', 'PEREZ', 'CARMEN', 'SMITH', 'JONES', 'PATEL', 'HUGHES', 'KHAN', 'MURPHY', 'NAVARRO', 'IGLESIAS', 'ROMERO', 'PACO', 'MANOLO', 'ELENA', 'BENNETT', 'OLIVER', 'SOPHIE', 'TORRES', 'VIDAL',
  'GOMEZ', 'RUIZ', 'MORENO', 'SERRANO', 'BLANCO', 'MOLINA', 'ORTEGA', 'DELGADO', 'CASTRO', 'RUBIO', 'MARIN', 'SANZ', 'PILAR', 'ROSA', 'JAVIER', 'MARTA', 'SERGIO', 'INES', 'TAYLOR', 'WILSON', 'EVANS', 'WALKER', 'ROBERTS', 'WRIGHT', 'COOPER', 'MORRIS', 'BAILEY', 'SHARMA', 'AHMED', 'OBRIEN', 'EMMA', 'HARRY', 'GRACE', 'TOM', 'ALICE', 'JACK'];
const FILLER = ['SOL', 'CENTRAL', 'PLAZA', 'NUEVA', 'GOLDEN', 'ROYAL', 'GREEN', 'CORNER', 'LA ESQUINA', 'EL RINCON', 'SAN JOSE', 'HARBOUR', 'MARKET ST', 'THE OLD', 'BLUE DOOR', 'RED LION', 'LAS FLORES', 'EL PUERTO', 'STATION', 'LA PAZ', 'NORTE', 'SUR', 'RIVERSIDE', 'HIGH ST', 'EL CARMEN', 'CASA', 'VICTORIA', 'KINGS', 'LUNA', 'MODERNA',
  'EL PRADO', 'LA FUENTE', 'EL MOLINO', 'SAN MIGUEL', 'EL PARQUE', 'AURORA', 'IMPERIAL', 'EUROPA', 'ATLANTICO', 'LA RIBERA', 'WILLOW', 'OAK TREE', 'SILVER', 'ORCHARD', 'MILL LANE', 'BRIDGE', 'CASTLE', 'QUEENS', 'PARKSIDE', 'THE CROWN'];
const SYLLABLES = ['MAR', 'LO', 'VEN', 'TRA', 'KIN', 'SOR', 'BEL', 'DA', 'RUN', 'TEX', 'OLI', 'GAN', 'PRE', 'MO', 'NIX', 'FER', 'LU', 'CAS', 'WEN', 'DOR', 'QUI', 'ZAL', 'HAR', 'BIN'];
const OPAQUE_TAILS = ['SL', 'SA', 'LTD', 'E HIJOS SL', '& CO', 'GROUP', 'SCP', 'CB', '& SONS LTD', 'SERVICIOS SL', 'HOLDINGS', 'XXI SL'];

/** Share of a person's merchants per category, and of the four layers. Assumptions. */
const MIX = { Dining: 24, Shopping: 18, Groceries: 14, Health: 9, Transport: 10, Travel: 6, Education: 4, Housing: 4, Utilities: 2, Subscriptions: 2, Other: 7 };
export const LAYERS = { known: 0.35, chain: 0.2, trade: 0.25, opaque: 0.2 };

const half = (list, side) => list.filter((_, i) => (i % 4 < 2) === (side === 'dev'));   // pairs: es + en of one trade stay together
const alternate = (list, side) => list.filter((_, i) => (i % 2 === 0) === (side === 'dev'));

/** The bank's own noise around a merchant's name. A person has a few banks and processors. */
function describe(rand, name, town, branch) {
  const pick = xs => xs[Math.floor(rand() * xs.length)];
  const digits = n => String(Math.floor(rand() * 10 ** n)).padStart(n, '0');
  const day = String(1 + Math.floor(rand() * 28)).padStart(2, '0'), month = 1 + Math.floor(rand() * 12), mm = String(month).padStart(2, '0');
  const mon = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][month - 1];
  const full = [name, branch && rand() < 0.6 ? branch : '', rand() < 0.75 ? town : ''].filter(Boolean).join(' ');
  switch (Math.floor(rand() * 10)) {
    case 0: return `CARD PAYMENT ${full} ${digits(4)}`;
    case 1: return `COMPRA TARJ. *${digits(4)} ${full}`;
    case 2: return `PAGO EN ${full} ES ${day}/${mm}`;
    case 3: return `CARD PAYMENT TO ${full} ON ${day} ${mon}`;
    case 4: return `${full} REF ${digits(8)}`;
    case 5: return `${name} ${town}`.slice(0, 22).trim();          // cut to the width of a terminal's line
    case 6: return pick([`SQ *${name}`, `SUMUP *${name}`, `ZETTLE_*${name}`, `PAYPAL *${name.replace(/ /g, '')}`]) + (rand() < 0.5 ? ` ${town}` : '');
    case 7: return `CONTACTLESS ${full} GB`;
    default: return full;
  }
}

/**
 * One world: { side, seed, merchants: [{ id, layer, truth, descriptions: [{ text, count }] }] }.
 * `count` is how many charges carry that text (a few merchants take most of them).
 */
export function generateWorld({ seed = 1, side = 'test', merchants = 400, layers = LAYERS } = {}) {
  const rand = mulberry32(seed * 7919 + (side === 'dev' ? 1 : 2));
  const pick = xs => xs[Math.floor(rand() * xs.length)];
  const skewed = xs => xs[Math.floor(rand() * rand() * xs.length)];
  const shuffled = xs => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const weighted = entries => { let r = rand() * entries.reduce((s, [, w]) => s + w, 0); for (const [key, w] of entries) { r -= w; if (r < 0) return key; } return entries.at(-1)[0]; };
  // Each person has favourites: the order of the lists is theirs, and picks favour the front.
  const towns = shuffled(alternate(TOWNS, side));
  const trades = Object.fromEntries(Object.entries(TRADES).map(([c, list]) => [c, shuffled(half(list, side))]));
  const chains = Object.fromEntries(Object.entries(CHAINS).map(([c, list]) => [c, shuffled(alternate(list, side))]));
  const known = Object.fromEntries(Object.entries(KNOWN).map(([c, list]) => [c, shuffled(alternate(list, side))]));
  const invent = () => `${pick(SYLLABLES)}${pick(SYLLABLES)}${rand() < 0.4 ? pick(SYLLABLES) : ''}`;
  const out = [], seen = new Set();
  while (out.length < merchants) {
    const truth = weighted(Object.entries(MIX)), layer = weighted(Object.entries(layers));
    const town = skewed(towns);
    let name;
    if (layer === 'chain') name = skewed(chains[truth]);
    else if (layer !== 'opaque') {
      const word = pick(skewed((layer === 'known' ? known : trades)[truth]).split('|'));
      const own = rand() < 0.5 ? pick(PEOPLE) : pick(FILLER);
      name = word[0] === '=' ? word.slice(1) : word[0] === '~' ? `${own} ${word.slice(1)}` : `${word} ${own}`;
    } else name = rand() < 0.5 ? `${rand() < 0.5 ? pick(PEOPLE) : invent()} ${pick(OPAQUE_TAILS)}` : [invent(), rand() < 0.5 ? pick(FILLER) : ''].filter(Boolean).join(' ');
    const id = `${name}@${town}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const branch = layer === 'chain' || layer === 'known' ? String(1000 + Math.floor(rand() * 9000)) : '';
    const charges = Math.max(1, Math.round(1 / (0.02 + rand())));   // 1 to 50, mostly 1 or 2
    const texts = new Map();
    for (let i = 0; i < Math.min(charges, 6); i++) {
      const text = describe(rand, name, town, branch);
      texts.set(text, (texts.get(text) ?? 0) + 1);
    }
    const most = texts.keys().next().value;
    texts.set(most, texts.get(most) + Math.max(0, charges - 6));
    out.push({ id, layer, truth, descriptions: [...texts].map(([text, count]) => ({ text, count })) });
  }
  return { side, seed, merchants: out };
}

/**
 * What the invented person does: they look at the merchants with the most charges first and
 * correct the ones filed wrongly, at most `most` of them. One correction in fifty is a slip
 * (a random category). `rows` is [{ key, filed, truth, count }], one per description, `key`
 * being the merchant key a correction is stored under. Returns [[key, category], …] in the
 * order they are made, so the first k are what someone who stops after k has corrected.
 */
export function correctionsOf(world, rows, categories, { most = 100, slips = 0.02 } = {}) {
  const rand = mulberry32(world.seed * 31 + 5);
  const keys = new Map();
  for (const row of rows) {
    const seen = keys.get(row.key) ?? { key: row.key, charges: 0, top: row };
    seen.charges += row.count;
    if (row.count > seen.top.count) seen.top = row;
    keys.set(row.key, seen);
  }
  return [...keys.values()]
    .filter(({ top }) => top.filed !== top.truth)
    .sort((a, b) => b.charges - a.charges || (a.key < b.key ? -1 : 1))
    .slice(0, most)
    .map(({ key, top }) => [key, rand() < slips ? categories[Math.floor(rand() * categories.length)] : top.truth]);
}
