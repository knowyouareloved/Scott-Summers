// The Tokyo demo: a year of one invented person's account in yen, as two overlapping exports.
// The person, the amounts and the dates are made up. The shops are real and are named the way a
// Japanese card statement names them, because the Upstream card is about finding the listed
// company behind such a name. Nothing here is anybody's real spending, and the page says so.
//
// Everything follows from one seed, so the ledger is the same on every visit and the tests can
// say in advance what an import must report (TOKYO_EXPECTED).

const FROM = '2025-12-01', TO = '2026-11-30';
const SPLIT = { firstEnds: '2026-06-30', secondStarts: '2026-06-01' };   // June is in both files

/** Same generator as src/demo.js. */
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What falls on a fixed day of every month: [day, description, amount(month index)].
 *  @type {[number, string, (month: number) => number][]} */
const MONTHLY = [
  [1, '家賃 コーポ高円寺203', () => -78000],
  [25, '給与 サンプル商事', () => 262000],
  [27, 'ドコモご利用料金', () => -4928],
  [26, 'ソフトバンク光', () => -5720],
  [10, 'NETFLIX.COM', k => (k < 7 ? -1590 : -1890)],
  [12, '東京電力 電気料金', k => -[7900, 9400, 9100, 7200, 5600, 5100, 6300, 8800, 9600, 7700, 5700, 6000][k]],
];
/** Every second month.
 *  @type {[number, string, () => number]} */
const WATER = [20, '水道局 水道料金', () => -4620];

/** What is bought now and then: [chance a day, descriptions, lowest, highest, rounded to].
 *  @type {[number, string[], number, number, number][]} */
const HABITS = [
  [0.52, ['セブン-イレブン 高円寺南口', 'セブン-イレブン 新宿3丁目', 'SEVEN-ELEVEN AKASAKA'], 180, 1100, 1],
  [0.20, ['ファミリーマート 高円寺駅前', 'ローソン 赤坂見附'], 160, 900, 1],
  [0.21, ['イオンスタイル 板橋', 'AEON FOOD STYLE'], 1400, 5200, 1],
  [0.24, ['モバイルSuica チャージ'], 2000, 3000, 1000],
  [0.10, ['STARBUCKS COFFEE 新宿', '喫茶ソニア'], 420, 980, 10],
  [0.09, ['居酒屋 とり吉', 'ラーメン 大勝'], 900, 4800, 10],
  [0.07, ['マツモト理容室', 'クリーニング 白洋'], 900, 4400, 10],
  [0.05, ['AMAZON.CO.JP'], 900, 7800, 1],
  [0.035, ['ユニクロ 新宿西口', 'UNIQLO ONLINE'], 1990, 8980, 10],
  [0.03, ['無印良品 アトレ荻窪'], 690, 6400, 10],
  [0.03, ['ドン・キホーテ 新宿東口'], 780, 5600, 1],
];

/** What happens once: [date, description, amount].
 *  @type {[string, string, number][]} */
const ONCE = [
  ['2025-12-20', '伊勢丹 新宿本店', -13200],
  ['2025-12-29', 'JR東日本 えきねっと', -21560],
  ['2026-03-28', 'ニトリ 環八', -38900],
  ['2026-04-04', '東急ハンズ 新宿', -4380],          // the name of a shop that was sold: a question, not a match
  ['2026-05-02', 'JR東海 新幹線 EX予約', -27700],
  ['2026-08-08', 'JR東日本 えきねっと', -14020],
  ['2026-08-21', 'イオン銀行 ATM手数料', -220],      // carries the group's name, is not its shops
  ['2026-09-14', 'PLAYSTATION NETWORK', -8980],
  ['2026-06-10', '賞与 サンプル商事', 310000],
];

/** The categories this person has already corrected, by description, so that the demo's charts are not
 *  all "Other": the word list knows Spanish and English shops only. Applied to this demo alone.
 *  @type {[string, string[]][]} */
const FILED = [
  ['Housing', ['家賃 コーポ高円寺203', 'ニトリ 環八']],
  ['Income', ['給与 サンプル商事', '賞与 サンプル商事']],
  ['Utilities', ['ドコモご利用料金', 'ソフトバンク光', '東京電力 電気料金', '水道局 水道料金']],
  ['Groceries', ['セブン-イレブン 高円寺南口', 'セブン-イレブン 新宿3丁目', 'SEVEN-ELEVEN AKASAKA', 'ファミリーマート 高円寺駅前', 'ローソン 赤坂見附', 'イオンスタイル 板橋', 'AEON FOOD STYLE']],
  ['Dining', ['喫茶ソニア', '居酒屋 とり吉', 'ラーメン 大勝']],
  ['Transport', ['モバイルSuica チャージ']],
  ['Travel', ['JR東日本 えきねっと', 'JR東海 新幹線 EX予約']],
  ['Shopping', ['ユニクロ 新宿西口', 'UNIQLO ONLINE', '無印良品 アトレ荻窪', 'ドン・キホーテ 新宿東口', '伊勢丹 新宿本店', '東急ハンズ 新宿']],
];

const DAY = 86_400_000;
const iso = time => new Date(time).toISOString().slice(0, 10);

/** The rows of the ledger, oldest first: { date, description, amount }, whole yen. */
export function tokyoRows(seed = 1964) {
  const rand = mulberry32(seed);
  const rows = [];
  for (let time = Date.parse(FROM), start = new Date(time); time <= Date.parse(TO); time += DAY) {
    const date = iso(time), day = new Date(time).getUTCDate();
    const k = (new Date(time).getUTCFullYear() - start.getUTCFullYear()) * 12 + new Date(time).getUTCMonth() - start.getUTCMonth();
    for (const [on, description, amount] of MONTHLY) if (day === on) rows.push({ date, description, amount: amount(k) });
    if (day === WATER[0] && k % 2 === 1) rows.push({ date, description: WATER[1], amount: WATER[2]() });
    for (const [chance, names, low, high, step] of HABITS) {
      // Three draws every day, taken or not: a change to one habit leaves the others where they were.
      const happens = rand() < chance, name = names[Math.floor(rand() * names.length)], size = rand();
      if (happens) rows.push({ date, description: name, amount: -Math.round((low + size * size * (high - low)) / step) * step });
    }
    for (const [on, description, amount] of ONCE) if (on === date) rows.push({ date, description, amount });
  }
  return rows;
}

const quote = text => `"${text.replaceAll('"', '""')}"`;
const csv = rows => ['Date,Description,Amount', ...rows.map(r => `${r.date},${quote(r.description)},${r.amount}`)].join('\n');

/** The two files, ready for engine.ingest(). */
export function generateTokyoFiles(seed) {
  const rows = tokyoRows(seed);
  return [
    { name: 'tokyo-demo_2025-12_2026-06.csv', text: csv(rows.filter(r => r.date <= SPLIT.firstEnds)) },
    { name: 'tokyo-demo_2026-06_2026-11.csv', text: csv(rows.filter(r => r.date >= SPLIT.secondStarts)) },
  ];
}

/** The corrections that come with it: { merchant key: category }. `keyOf` is merchantKey() of src/categorize.js. */
export const tokyoOverrides = keyOf => Object.fromEntries(FILED.flatMap(([category, names]) => names.map(name => [keyOf(name), category])));

/** What importing the two files must report, from the dates alone. */
export const TOKYO_EXPECTED = (() => {
  const rows = tokyoRows(), twice = rows.filter(r => r.date >= SPLIT.secondStarts && r.date <= SPLIT.firstEnds).length;
  return { rowsRead: rows.length + twice, loaded: rows.length, duplicates: twice, quarantined: 0, from: rows[0].date, to: rows[rows.length - 1].date };
})();
