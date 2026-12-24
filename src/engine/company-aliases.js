// Which words on a bank statement mean which listed company.
//
// This table is a judgement, written by hand and kept here (not in the company snapshot,
// which only holds what the annual reports say). Three kinds of entry per company, by its
// securities code:
//
//   sure    the name of the company's own shops or bills. A statement line with it is counted.
//   maybe   a name that is short, or shared, or that the company only partly stands behind.
//           A line with it is asked about and counted only after a yes.
//   place   a building the company runs in which other shops trade (a mall, a station
//           building). Counted when no other company is named on the line.
//
// Only companies a person pays directly are here. Kao or Ajinomoto sell through shops and
// never appear on a statement, so a line with their name is somebody else (a restaurant
// called Lion, for one).
//
// Names are written as a shop writes them; upstream.js folds width, case, half-width kana,
// small kana and dashes before comparing, and tries a hiragana name in katakana too.
// What the table knows of the world is from memory, as of 2026. Where a brand was sold
// (Ito-Yokado and Denny's left Seven & i in 2025; Tokyu Hands left Tokyu in 2022) it is
// absent or under NOT_THESE, and the labelled set in tests/fixtures holds the cases.

/** @typedef {{ sure?: string[], maybe?: [string, string][], place?: string[] }} Names */

/** @type {Record<string, Names>} */
export const ALIASES = {
  // convenience stores, supermarkets, drugstores
  3382: { sure: ['セブン-イレブン', 'セブンイレブン', '7-ELEVEN', '7ELEVEN', 'SEVEN-ELEVEN', 'SEVEN ELEVEN', 'セブン&アイ'] },
  2651: { sure: ['ローソン', 'LAWSON', 'ナチュラルローソン', 'ローソンストア100', '成城石井'] },
  8028: { sure: ['ファミリーマート', 'FAMILYMART', 'FAMILY MART'], maybe: [['ファミマ', 'a short name']] },
  8267: {
    sure: ['イオン', 'AEON', 'イオンスタイル', 'AEON STYLE', 'AEON FOOD STYLE', 'イオンフードスタイル', 'マックスバリュ', 'MAXVALU',
      'まいばすけっと', 'ミニストップ', 'MINISTOP', 'ダイエー', 'イオンシネマ', 'イオンネットスーパー', 'イオンリテール'],
    place: ['イオンモール', 'AEON MALL', 'イオンタウン'],
  },
  8194: { sure: ['ライフコーポレーション'], maybe: [['ライフ', 'a common word that other shops carry too']] },
  3038: { sure: ['業務スーパー', '神戸物産'] },
  3088: { sure: ['マツモトキヨシ', 'マツキヨ', 'ココカラファイン', 'MATSUMOTOKIYOSHI', 'MATSUKIYO'] },
  3141: { sure: ['ウエルシア', 'ウェルシア', 'WELCIA'] },
  3391: { sure: ['ツルハドラッグ', 'ツルハ', 'TSURUHA'] },
  9989: { sure: ['サンドラッグ', 'SUNDRUG'] },
  3349: { sure: ['コスモス薬品', 'ドラッグコスモス', 'ディスカウントドラッグコスモス'] },
  7649: { sure: ['スギ薬局', 'スギドラッグ'] },
  // clothing, homes, electronics, department stores
  9983: { sure: ['ユニクロ', 'UNIQLO', 'ジーユー'], maybe: [['GU', 'a name of two letters']] },
  7453: { sure: ['無印良品', 'ムジルシリョウヒン', 'MUJI'] },
  9843: { sure: ['ニトリ', 'NITORI'] },
  7532: { sure: ['ドン・キホーテ', 'ドンキホーテ', 'DON QUIJOTE', 'MEGAドンキ', 'アピタ'], maybe: [['ドンキ', 'a short name']] },
  3099: { sure: ['伊勢丹', '三越', 'イセタン', 'ミツコシ', 'ISETAN', 'MITSUKOSHI'] },
  8233: { sure: ['高島屋', '髙島屋', 'タカシマヤ', 'TAKASHIMAYA'] },
  3086: { sure: ['大丸', '松坂屋', 'DAIMARU'], place: ['パルコ', 'PARCO', 'GINZA SIX'] },
  8227: { sure: ['しまむら', 'ファッションセンターしまむら'] },
  7564: { sure: ['ワークマン', 'WORKMAN'] },
  2670: { sure: ['ABCマート', 'ABC-MART', 'ABC MART', 'エービーシー・マート'] },
  9831: { sure: ['ヤマダ電機', 'ヤマダデンキ', 'YAMADA DENKI'] },
  3048: { sure: ['ビックカメラ', 'BIC CAMERA', 'BICCAMERA', 'ソフマップ'] },
  8282: { sure: ['ケーズデンキ', "K'S DENKI"] },
  2782: { sure: ['セリア'], maybe: [['SERIA', 'a short name that others share']] },
  // phones and internet
  9432: {
    sure: ['NTTドコモ', 'ドコモ', 'DOCOMO', 'NTT東日本', 'NTT西日本', 'NTTファイナンス', 'NTTコミュニケーションズ', 'OCN'],
    maybe: [['NTT', 'a group with many companies']],
  },
  9433: { sure: ['KDDI', 'UQモバイル', 'UQ MOBILE', 'UQ WIMAX'], maybe: [['AU', 'a name of two letters']] },
  9434: { sure: ['ソフトバンク', 'SOFTBANK', 'ワイモバイル', 'Y!MOBILE', 'YMOBILE'] },
  3774: { sure: ['IIJ', 'IIJMIO'] },
  4755: { sure: ['楽天市場', '楽天モバイル', '楽天トラベル', '楽天ブックス', 'RAKUTEN MOBILE', 'RAKUTEN ICHIBA'], maybe: [['楽天', 'the group also runs a bank and a card'], ['RAKUTEN', 'the group also runs a bank and a card']] },
  4385: { sure: ['メルカリ', 'MERCARI'] },
  3092: { sure: ['ZOZOTOWN', 'ZOZO', 'ゾゾタウン'] },
  4689: { sure: ['ヤフー', 'YAHOO', 'YAHOO!', 'LINEヤフー'], maybe: [['LINE', 'a common word']] },
  3064: { sure: ['モノタロウ', 'MONOTARO'] },
  2371: { sure: ['食べログ', '価格.COM', 'カカクコム'] },
  4751: { sure: ['ABEMA', 'サイバーエージェント'] },
  // railways, air, parcels
  9020: {
    sure: ['JR東日本', 'JR EAST', 'えきねっと', 'NEWDAYS', 'ニューデイズ'],
    // A top-up is paid to the railway and spent in shops as much as on trains: asked, not counted.
    maybe: [['SUICA', 'money put on a card, and what it is spent on is not seen here'],
      ['モバイルSUICA', 'money put on a card, and what it is spent on is not seen here'],
      ['MOBILE SUICA', 'money put on a card, and what it is spent on is not seen here']],
    place: ['ルミネ', 'LUMINE', 'アトレ', 'ATRE', 'エキュート'],
  },
  9022: { sure: ['JR東海', 'JR CENTRAL', 'EX予約', 'スマートEX', 'エクスプレス予約'] },
  9021: { sure: ['JR西日本', 'JR WEST'], maybe: [['ICOCA', 'money put on a card, and what it is spent on is not seen here']] },
  9142: { sure: ['JR九州', 'JR KYUSHU'] },
  9005: { sure: ['東急電鉄', '東急ストア', '東急百貨店', '東急バス'], maybe: [['東急', 'several companies carry the name'], ['東急ハンズ', 'the shops were sold in 2022 and are called Hands now']] },
  9042: { sure: ['阪急電鉄', '阪神電気鉄道', '阪急百貨店', '阪神百貨店'], maybe: [['阪急', 'several companies carry the name'], ['阪神', 'several companies carry the name']] },
  9001: { sure: ['東武鉄道', '東武百貨店', '東武ストア'], maybe: [['東武', 'several companies carry the name']] },
  9007: { sure: ['小田急電鉄', '小田急百貨店', '小田急'] },
  9008: { sure: ['京王電鉄', '京王百貨店', '京王ストア'], maybe: [['京王', 'several companies carry the name']] },
  9009: { sure: ['京成電鉄', '京成バス'] },
  9041: { sure: ['近畿日本鉄道', '近鉄百貨店'], maybe: [['近鉄', 'several companies carry the name']] },
  9048: { sure: ['名古屋鉄道', '名鉄百貨店'], maybe: [['名鉄', 'several companies carry the name']] },
  9023: { sure: ['東京メトロ', '東京地下鉄', 'TOKYO METRO'] },
  9202: { sure: ['全日空', '全日本空輸', 'ANA国内線', 'ANA国際線', 'ALL NIPPON AIRWAYS'], maybe: [['ANA', 'a name of three letters']] },
  9201: { sure: ['日本航空', 'JAL国内線', 'JAL国際線', 'JAPAN AIRLINES'], maybe: [['JAL', 'a name of three letters']] },
  9064: { sure: ['ヤマト運輸', 'クロネコヤマト'] },
  9143: { sure: ['佐川急便'] },
  // restaurants and cafes
  7550: { sure: ['すき家', 'スキヤ', 'SUKIYA', 'なか卯', 'はま寿司', 'ココス', 'ビッグボーイ', 'ゼンショー'] },
  3197: { sure: ['ガスト', 'バーミヤン', 'ジョナサン', 'しゃぶ葉', 'すかいらーく', '夢庵', 'SKYLARK'] },
  2702: { sure: ['マクドナルド', "MCDONALD'S", 'MCDONALDS'] },
  3563: { sure: ['スシロー', 'SUSHIRO'] },
  9861: { sure: ['吉野家', 'ヨシノヤ', 'YOSHINOYA', 'はなまるうどん'] },
  7581: { sure: ['サイゼリヤ', 'SAIZERIYA'] },
  3397: { sure: ['丸亀製麺', 'MARUGAME SEIMEN', 'トリドール'] },
  2695: { sure: ['くら寿司', 'クラズシ', 'KURA SUSHI'] },
  3543: { sure: ['コメダ珈琲', 'コメダ', 'KOMEDA'] },
  3087: { sure: ['ドトール', 'DOUTOR', 'エクセルシオール', '洋麺屋五右衛門', '星乃珈琲'] },
  9936: { sure: ['餃子の王将'] },
  8153: { sure: ['モスバーガー', 'MOS BURGER'] },
  7611: { sure: ['日高屋'] },
  // electricity and gas
  9501: { sure: ['東京電力', 'トウキョウデンリョク', 'TEPCO'] },
  9503: { sure: ['関西電力'] },
  9502: { sure: ['中部電力'] },
  9506: { sure: ['東北電力'] },
  9508: { sure: ['九州電力'] },
  9531: { sure: ['東京ガス', '東京瓦斯', 'トウキョウガス', 'TOKYO GAS'] },
  9532: { sure: ['大阪ガス', '大阪瓦斯', 'OSAKA GAS'] },
  // leisure
  4661: { sure: ['東京ディズニーリゾート', '東京ディズニーランド', '東京ディズニーシー', 'TOKYO DISNEY RESORT', 'オリエンタルランド'] },
  7974: { sure: ['任天堂', 'NINTENDO'] },
  9602: { sure: ['TOHOシネマズ', 'TOHO CINEMAS'] },
  4680: { sure: ['ラウンドワン', 'ROUND1', 'ROUND ONE'] },
  9603: { sure: ['エイチ・アイ・エス'], maybe: [['HIS', 'a name of three letters']] },
  // makers with shops or services of their own
  6758: { sure: ['ソニーストア', 'SONY STORE', 'PLAYSTATION', 'プレイステーション'], maybe: [['ソニー', 'the name is also on a bank and an insurer that left the group'], ['SONY', 'the name is also on a bank and an insurer that left the group']] },
  6752: { sure: ['パナソニックストア'], maybe: [['パナソニック', 'the maker, or a shop that sells its goods']] },
};

/**
 * Names that hold one of the names above and are somebody else. The longest name found on a
 * line wins, so these take the line away from the shorter name inside them.
 */
export const NOT_THESE = [
  'ライオン', '大阪王将', 'ディズニープラス', 'DISNEY+', 'DISNEY PLUS', 'ディズニーストア', 'DISNEY STORE',
  'ライフカード', 'ライフネット', 'ハンズ', '島村楽器', 'シマムラガッキ',
  // ways of paying that carry a company's name: the money went to whoever was paid with them
  'ANA PAY', 'JAL PAY', 'AU PAY', 'AUPAY', 'LINE PAY', 'LINEPAY', 'メルペイ', '楽天ペイ', '楽天EDY', 'PAYPAY',
];

/**
 * Words that, right beside a company's name, say the line is about money and not about a
 * purchase: a bank, a card, an insurer, a loan. Such a line is asked about, never counted.
 */
export const MONEY_WORDS = [
  '銀行', 'バンク', 'BANK', 'カード', 'CARD', 'クレジット', 'ローン', '証券', '保険', '生命', '損保',
  'ファイナンス', 'FINANCE', 'フィナンシャル', 'FINANCIAL', 'ATM', 'ペイ', 'PAY', 'Dカード', 'D払い',
  'ギンコウ', 'ホケン', 'セイメイ', 'ショウケン',     // the same words as old systems print them
];

/** A line with one of these is money sent to an account, whoever's name is on it: asked, never counted. */
export const TRANSFER_WORDS = ['振込', 'フリコミ', '振り込み', '送金'];
