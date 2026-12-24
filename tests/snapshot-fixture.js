// A SYNTHETIC company snapshot for the browser tests, in the format of data/companies.json. The names
// are real, because the Tokyo demo and the name matching are about real shop names; every figure,
// document number and record is made up, `synthetic` is true, and the page prints "Test data" over it.
// tools/snapshot-rules.mjs refuses such a file, so it cannot become data/companies.json.
const SECTORS = { retail: { en: 'Retail', ja: '小売' }, railways: { en: 'Railways', ja: '鉄道' }, telecom: { en: 'Telecom', ja: '通信' }, electronics: { en: 'Electronics', ja: '電機' }, utilities: { en: 'Utilities', ja: '電力・ガス' } };
const COMPANIES = [
  ['3099', 'Isetan Mitsukoshi Holdings', '三越伊勢丹ホールディングス', 'retail'], ['3382', 'Seven & i Holdings', 'セブン＆アイ・ホールディングス', 'retail'],
  ['6758', 'Sony Group', 'ソニーグループ', 'electronics'], ['7453', 'Ryohin Keikaku', '良品計画', 'retail'],
  ['7532', 'Pan Pacific International', 'パン・パシフィック・インターナショナルホールディングス', 'retail'], ['8267', 'AEON', 'イオン', 'retail'],
  ['9005', 'Tokyu', '東急', 'railways'], ['9020', 'East Japan Railway', '東日本旅客鉄道', 'railways'], ['9022', 'Central Japan Railway', '東海旅客鉄道', 'railways'],
  ['9432', 'NTT', 'NTT', 'telecom'], ['9434', 'SoftBank Corp.', 'ソフトバンク', 'telecom'], ['9501', 'Tokyo Electric Power', '東京電力ホールディングス', 'utilities'],
  ['9843', 'Nitori Holdings', 'ニトリホールディングス', 'retail'], ['9983', 'Fast Retailing', 'ファーストリテイリング', 'retail'],
];
const q = (mid, spread) => Object.fromEntries([['q05', -1.6], ['q10', -1.2], ['q25', -0.6], ['q50', 0], ['q75', 0.6], ['q90', 1.2], ['q95', 1.6]].map(([name, k]) => [name, mid + k * spread]));
const none = reason => ({ status: 'none', reason });

export function syntheticSnapshot() {
  const companies = COMPANIES.map(([code, name_en, name_ja, sector], k) => {
    const revenue = (k + 1) * 1_234_000_000_000, margin = 0.02 + k * 0.007, operating_income = Math.round(revenue * margin);
    const range = (mid, spread) => ({ status: 'ok', method: 'made-up', horizons: [1, 2].map(h => ({ h, fy_end: `${2026 + h}-03-31`, q: q(mid, spread * h) })) });
    return {
      code, name_en, name_ja, sector, fy_end: '2026-03-31', filed: '2026-06-25', doc_id: `S100TS${String(k).padStart(2, '0')}`, standard: k % 2 ? 'IFRS' : 'JGAAP',
      facts: k === 4 ? { revenue, operating_income: null, operating_margin: null } : { revenue, operating_income, operating_margin: operating_income / revenue },
      forecast: k === 5 ? { revenue: none('standard_change'), operating_margin: none('standard_change'), operating_income: none('standard_change') }
        : { revenue: range(revenue, revenue * 0.05), operating_margin: k === 4 ? none('no_operating_income') : range(margin, 0.01), operating_income: k === 4 ? none('no_operating_income') : range(operating_income, revenue * 0.011) },
    };
  });
  const held = (n, inside, years) => ({ 1: { n, inside, years }, 2: { n, inside, years } });
  return {
    schema: 'upstream-snapshot@1', synthetic: true, as_of: '2026-06-25', inputs: {}, source: 'Made up for tests. The real file credits EDINET.', licence: 'none', notice: 'Not real figures.', sectors: SECTORS,
    record: { all: { revenue: held(160, 131, 6), operating_margin: held(150, 120, 6), operating_income: held(150, 118, 6) }, retail: { revenue: held(48, 39, 6) } }, companies,
  };
}
