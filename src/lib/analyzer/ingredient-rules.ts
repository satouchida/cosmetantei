import { KnownIngredient } from '../types';
import { foldHangulSpelling, hasHangul, normalizeIngredientName } from '../utils/ingredient-name';
import { japaneseNameFor } from './canonical-ingredient';
import { findDesignatedEntry } from './jp-designated';
import { isRatedAsUvAbsorber } from './uv-absorber';

/**
 * 成分名の書き方（接尾辞・骨格・命名規則）から、成分の分類・注意の度合い・解説を決めるルール。
 * 成分DBに無い成分に使う。キャッシュ・通信は使わない（キャッシュと AI の解説は services/dynamic-ingredient-service.ts）
 */

/** 成分名の正規化（成分DBとの照合と同じもの） */
export const normalizeName = normalizeIngredientName;

/** EU で表示が義務付けられている香料アレルゲン（2003年からの26種のうち、成分DBに無いもの） */
const FRAGRANCE_ALLERGENS = [
  'ヘキシルシンナマル',
  'シトロネロール',
  'クマリン',
  'オイゲノール',
  'ファルネソール',
  '安息香酸ベンジル',
  'サリチル酸ベンジル',
  'ケイヒ酸ベンジル',
  'シンナマル',
  'ケイヒアルコール',
  'アミルシンナマル',
  'アミルシンナミルアルコール',
  'アニスアルコール',
  'ヒドロキシシトロネラール',
  'イソメチルイオノン',
  'オークモス',
  'ツリーモス',
  'hexylcinnamal',
  'citronellol',
  'coumarin',
  'eugenol',
  'farnesol',
  'benzylbenzoate',
  'benzylsalicylate',
  'benzylcinnamate',
  'cinnamal',
  'cinnamylalcohol',
  'amylcinnamal',
  'anisealcohol',
  'hydroxycitronellal',
  'isomethylionone',
  'oakmoss',
  'treemoss',
  // 韓国の表示名称（つづりをそろえた形。foldHangulSpelling）
  '시트로넬올',
  '시트로넬롤',
  '쿠마린',
  '유제놀',
  '파네솔',
  '벤질벤조에이트',
  '벤질살리실레이트',
  '벤질신나메이트',
  // 「헥실신남알」「아밀신남알」も含む
  '신남알',
  '신나밀알코올',
  '아니스알코올',
  '히드록시시트로넬알',
  '이소메틸아이오논',
  '참나무이끼',
  '나무이끼',
];

/** 水そのもの（植物の蒸留水・花水は含めない） */
const PLAIN_WATERS = [
  'イオン交換水',
  '精製水',
  '蒸留水',
  '常水',
  '純水',
  '水',
  'purifiedwater',
  'deionizedwater',
  'distilledwater',
  'water',
  'aqua',
  'eau',
  // 水の INCI 名（Aqua）のカタカナ
  'アクア',
  '이온교환수',
  '탈이온수',
  '정제수',
  '증류수',
  '물',
];

/**
 * 水の名前のどれかに含まれる語（どの名前にも、このどれかが入っている）。この語の無い名前からは、どの水の名前も消えない。
 * 水の名前を1つずつ消す処理（下）は、水の名前を含む名前（数は少ない）だけにする
 */
const WATER_WORD = /水|water|aqua|eau|アクア|온천수|심층수|해수|이온교환수|탈이온수|정제수|증류수|물/;
const SEPARATORS_ONLY = /^[,、]*$/;

/** 水そのものの名前だけでできているか（「水（精製水）」「Water/Aqua/Eau」も含む） */
function isPlainWater(norm: string): boolean {
  // 水の語が無ければ、水の名前は1つも消えず、温泉水・深層水・海水・炭酸水でもない（下の判定と同じ結果）
  if (!WATER_WORD.test(norm)) return SEPARATORS_ONLY.test(norm);
  let rest = norm;
  for (const name of PLAIN_WATERS) rest = rest.split(name).join('');
  return rest.replace(/[,、]/g, '') === '' || norm.includes('温泉水') || norm.includes('深層水') || norm === '海水' || norm === '炭酸水' || /온천수$|심층수$|^해수$/.test(norm);
}

/** 保湿剤の多価アルコール（正規化した名前に対して。ここに無いグリコール類は「未評価」） */
const POLYOL_NAME =
  /^(濃)?グリセリン$|^(ジ|ポリ)グリセリン(-?\d+)?$|^glycerin$|^(bg|dpg)$|^(1,?[23])?(ブチレン|ペンチレン|ヘキシレン|ジプロピレン|プロピレン)グリコール$|^(1,?[23])?(butylene|pentylene|hexylene|dipropylene|propylene)glycol$|プロパンジオール|propanediol|ペンタンジオール|pentanediol|ヘキサンジオール|hexanediol|^ポリエチレングリコール\d*$|^polyethyleneglycol\d*$/;

/** 韓国語の多価アルコール（つづりをそろえた形。POLYOL_NAME と同じ範囲で、ほかのグリコール類は「未評価」） */
const POLYOL_NAME_KO =
  /^농?글리세린$|^(디|폴리)글리세린\d*$|^(1,?[23])?(부틸렌|펜틸렌|헥실렌|디프로필렌|프로필렌)글리콜$|^(1,?[2-5])?(메틸)?(프로판|펜탄|헥산)디올$|^폴리에틸렌글리콜\d*$/;

/** 名前に「〜硫酸」とあるが洗浄成分ではないもの：多糖（コンドロイチン硫酸 等）、ビタミンC誘導体、グルコサミン、コレステロールの硫酸エステル */
const NOT_A_SULFATE_CLEANSER = /コンドロイチン|デキストラン|ケラタン|ヘパリン|フコイダン|デルマタン|ヘパラン|アスコルビ[ルン]酸?硫酸|グルコサミン|コレステ(リル|ロール)硫酸/;

/** 天然保湿因子（NMF）にも含まれるアミノ酸・保湿成分（単独の名前のときだけ） */
const NMF_NAMES = [
  'ベタイン',
  'タウリン',
  'アラニン',
  'グリシン',
  'セリン',
  'プロリン',
  'トレオニン',
  'グルタミン酸',
  'グルタミン酸na',
  'アスパラギン酸na',
  'バリン',
  'ロイシン',
  'イソロイシン',
  'フェニルアラニン',
  'チロシン',
  'リシン',
  'リシンhcl',
  // 「HCl」を「HCI」と書く成分表示がある
  'リシンhci',
  'ヒスチジンhcl',
  'ヒスチジンhci',
  'アミノ酸',
  'ヒドロキシプロリン',
  'グリシルグリシン',
  'pcana',
  '乳酸na',
  'betaine',
  'taurine',
  'alanine',
  'glycine',
  'serine',
  'proline',
  'sodiumpca',
  'sodiumlactate',
];

/** 無機の粉体・塩（紫外線散乱剤の酸化チタン・酸化亜鉛は成分DB） */
const MINERAL_NAMES = new Set([
  'シリカ',
  '含水シリカ',
  '無水ケイ酸',
  'マイカ',
  '合成金雲母',
  'タルク',
  '酸化鉄',
  '黄酸化鉄',
  '黒酸化鉄',
  'ベンガラ',
  '酸化セリウム',
  '窒化ホウ素',
  '水酸化al',
  '水酸化アルミニウム',
  '塩化na',
  '塩化ナトリウム',
  '硫酸mg',
  '硫酸マグネシウム',
  '炭酸水素na',
  '炭酸水素ナトリウム',
  'ケイ酸na',
  '塩化ca',
  '塩化カルシウム',
  '塩化k',
  '塩化カリウム',
  '塩化mg',
  '塩化マグネシウム',
  '硫酸ba',
  '炭酸ca',
  '炭酸カルシウム',
  '酸化スズ',
  'アルミナ',
  '合成フルオロフロゴパイト',
  'オキシ塩化ビスマス',
  'ホウケイ酸cana',
  'ホウケイ酸caal',
  'silica',
  'mica',
  'talc',
]);

/** 高級アルコール（セタノール等。エタノールのような乾燥させるアルコールではない） */
const FATTY_ALCOHOL =
  /^(2?オクチルドデカノール|セタノール|セチルアルコール|ステアリルアルコール|セテアリルアルコール|ベヘニルアルコール|バチルアルコール|イソステアリルアルコール|オレイルアルコール|c\d+アルコール|cetylalcohol|stearylalcohol|cetearylalcohol|behenylalcohol)$/;

/** 油性のエステル（エモリエント）。グリセリル・ソルビタン等のエステルは別のルール。酸そのもの（エチルヘキサン酸 等）は除く */
const EMOLLIENT_ESTER =
  /^2?エチルヘキサン酸(?=.)|^イソノナン酸(?=.)|^セバシン酸ジ|^コハク酸ジ|^リンゴ酸ジ|^炭酸ジ|^テトラエチルヘキサン酸(?=.)|^ジカプリン酸|^ジカプリル酸|^ジエチルヘキサン酸|^ネオペンタン酸(?=.)|^安息香酸アルキル|ジリノール酸|^カプリル酸カプリン酸|^エルカ酸オクチルドデシル$|^ジカプリリルエーテル$|^トリベヘニン$|^トリオクタン酸トリメチロールプロパン$/;

/**
 * 脂肪酸とアルコールのエステル油（「ミリスチン酸イソプロピル」「イソステアリン酸イソステアリル」）。アルコールの部分は「〜ル」で終わる。
 * グリコール・ポリオキシル（乳化剤・パール剤）、レチニル（ビタミンA）は含めない。ラウリン酸のエステル（ラウリン酸ヘキシル 等）も、CIR のアルキルエステルの評価の対象
 */
const FATTY_ACID_ALKYL_ESTER = /(?:ラウリン酸|ミリスチン酸|ステアリン酸|パルミチン酸|オレイン酸|ベヘン酸)[2-]*[ァ-ヴー]+(?<!グリコー|ポリオキシ|レチニ)ル$/;
/** 脂肪酸とほかの油性の成分のエステル（「イソステアリン酸水添ヒマシ油」「ヘキサ(ヒドロキシステアリン酸/ステアリン酸/ロジン酸)ジペンタエリスリチル」） */
const FATTY_ACID_OTHER_ESTER = /(?:ステアリン酸|オレイン酸|ロジン酸)(?:水添ヒマシ油|ジペンタエリスリチル)$/;
/** 名前に脂肪酸が入っている、石けんの原料ではない成分（norm は小文字で、かっこ・ハイフン・「/」を除いた名前） */
const FATTY_ACID_IN_NAME = /ミリスチン酸|ステアリン酸|パルミチン酸|ラウリン酸|オレイン酸|ベヘン酸/;
/** 脂肪酸の PEG のエステル（「ステアリン酸PEG-100」「ステアリン酸ポリオキシル40」） */
const PEG_FATTY_ACID_ESTER = /酸(?:peg|ポリエチレングリコール|ポリオキシル|ポリオキシエチレン|ソルベス)/;
/** 脂肪酸のグリコールのエステル（「ジステアリン酸グリコール」「ステアリン酸PG」） */
const GLYCOL_FATTY_ACID_ESTER = /酸(?:エチレン|プロピレン)?グリコール$|酸pg$/;
/** 脂肪酸の金属の塩（「ステアリン酸Mg」）。石けんになるナトリウム・カリウムの塩は含めない */
const METAL_SOAP = /酸(?:mg|zn|ca|al|マグネシウム|亜鉛|カルシウム|アルミニウム)$/;
/** 水に溶けてとろみをつけるセルロース。粒子として使うセルロース・結晶セルロース・酢酸セルロースと、ネイルの皮膜になるニトロセルロースは含めない */
const CELLULOSE_THICKENER = /(?:ヒドロキシエチル|ヒドロキシプロピル|(?<!シ)メチル|(?<!シ)エチル)セルロース|セルロースガム|カルボキシメチルセルロース|(?:hydroxyethyl|hydroxypropyl|methyl|ethyl)cellulose|cellulosegum/;
/** 数字だけの PEG（「PEG-6」）は、ポリエチレングリコールそのもの。「PEG-90M」（分子量が大きい）は含めない */
const PLAIN_PEG = /^peg\d+$/;
/** デンプンの粉（「コーンスターチ」） */
const STARCH_POWDER = /^(コーンスターチ|トウモロコシデンプン|zeamays(corn)?starch|cornstarch)$/;

/** 脂肪酸と糖類のエステル（「パルミチン酸デキストリン」「ステアリン酸イヌリン」）。油をゲル状にする */
const FATTY_ACID_SUGAR_ESTER = /(?:ミリスチン酸|ステアリン酸|パルミチン酸|ベヘン酸).*(?:デキストリン|イヌリン)$/;

/** 植物の種や実の油脂（精油ではないもの） */
const CARRIER_OIL =
  /^(水添)?(シア脂|シアバター|オリーブ果実油|オリーブ油|オリブ油|アルガニアスピノサ核油|アルガンオイル|ヤシ油|パーム油|パーム核油|コメヌカ油|コメ胚芽油|カニナバラ果実油|ローズヒップ油|ヒマワリ種子油|アーモンド油|スイートアーモンド油|アボカド油|コーン油|トウモロコシ油|ツバキ種子油|ツバキ油|ブドウ種子油|カカオ脂|マンゴー種子脂|ダイズ油|メドウフォーム油|ヒマシ油|ゴマ油|サフラワー油|ナタネ油|アンズ核油|モモ核油|ククイナッツ油|月見草油|ツキミソウ種子油|ルリジサ種子油|マカダミア種子油|マカデミア種子油|トウモロコシ胚芽油|ゴマ種子油|アマニ油|プルケネチアボルビリス種子油|スクレロカリアビレア種子油)$/;

/**
 * 精油（葉・花・果皮などから取った香りの油）。成分DBの精油（ラベンダー・ティーツリー・柑橘の果皮油）が先。
 * 部位の無い「〜油」は、精油の植物の名前だけ（ローズヒップ油・ツバキ油などの油脂は CARRIER_OIL）。
 * 「精油」「エッセンシャルオイル」と書いた名前も精油（「ローズマリー精油」。「精油」だけを避ける成分に言われたとき、香りの種類として外せるように）
 */
const ESSENTIAL_OIL = new RegExp(
  '(葉油|花油|果皮油|根油|根茎油|樹皮油|木油|枝油|葉茎油|全草油|花芽油)$|^(ジュニパー|セイヨウネズ)果実油$|^(' +
    [
      'オレンジ', 'レモン', 'ライム', 'ユズ', 'マンダリン', 'ベルガモット', 'グレープフルーツ',
      'ハッカ', 'セイヨウハッカ', 'ペパーミント', 'スペアミント', 'ユーカリ', 'ティートリー', 'ティーツリー', 'ローズ', 'ゼラニウム',
      'ニオイテンジクアオイ', 'ローズマリー', 'レモングラス', 'シトロネラ', 'パルマローザ', 'イランイラン', 'ネロリ',
      'プチグレン', 'ラバンジン', 'クラリセージ', 'セージ', 'タイム', 'マジョラム', 'ローズウッド', 'ビャクダン',
      'サンダルウッド', 'パチュリ', 'ベチバー', 'ニアウリ', 'カユプテ', 'ジュニパー', 'ヒノキ', 'ヒバ', 'ゲットウ',
      'チョウジ', 'クローブ', 'ケイヒ', 'シナモン', 'ウイキョウ', 'カミツレ', 'ミルラ', 'ニュウコウ', 'ニュウコウジュ', 'フランキンセンス', 'オニサルビア',
    ].join('|') +
    ')油$|精油|エッセンシャルオイル',
);

/** 韓国語の植物の油脂（種・核・果実の油）。精油と区別できない「〜오일」は「未評価」に残す */
const CARRIER_OIL_KO =
  /^(히드로제네이티드)?(올리브|해바라기|아르간|호호바|마카다미아|코코넛|코코넛야자|팜|팜커넬|쌀겨|쌀배아|로즈힙|카니나장미|스위트아몬드|아몬드|아보카도|옥수수|옥수수배아|동백|동백나무|포도|망고|대두|콩|메도우폼|피마자|캐스터|참깨|잇꽃|홍화|유채|살구|복숭아|달맞이꽃|보리지|아마|마룰라)(열매|씨|커넬|배아)?(오일|유)$/;
/** 韓国語の精油（葉・花・果皮・根・樹皮などの油、精油の植物の名前の油）。ESSENTIAL_OIL と同じ考え方 */
const ESSENTIAL_OIL_KO =
  /(잎|꽃|껍질|뿌리|뿌리줄기|줄기|가지|목부|나무|전초|꽃봉오리)오일$|에센셜오일|정유$|^(오렌지|레몬|라임|유자|만다린|베르가모트|베르가못|자몽|페퍼민트|스피어민트|유칼립투스|티트리|장미|제라늄|로즈마리|레몬그라스|시트로넬라|팔마로사|일랑일랑|네롤리|라벤더|라반딘|클라리세이지|세이지|타임|마조람|로즈우드|샌달우드|백단|파촐리|베티버|주니퍼|편백|정향|계피|시나몬|회향|캐모마일|몰약|유향)오일$/;
/** 韓国語の柑橘の果皮の精油（樹皮の「나무껍질」は除く） */
const CITRUS_OIL_KO = /(오렌지|레몬(?!그라스)|라임|유자|만다린|베르가모트|베르가못|자몽|귤|시트러스).*(오일|정유)$/;

/** 糖・糖アルコール・多糖類の保湿成分 */
const SUGAR_NAMES = new Set([
  'トレハロース',
  'グリコシルトレハロース',
  '加水分解水添デンプン',
  'ソルビトール',
  'ソルビット',
  'マルチトール',
  'エリスリトール',
  'マンニトール',
  'キシリトール',
  'キシリット',
  'イノシトール',
  'マルトデキストリン',
  'デキストリン',
  '異性化糖',
  'スクロース',
  'sucrose',
  'グリセリルグルコシド',
  'glycerylglucoside',
  'αグルカン',
  'αグルカンオリゴサッカリド',
  'ヒドロキシプロピルシクロデキストリン',
  'グルコース',
  'ブドウ糖',
  '乳糖',
  'イヌリン',
  'フルクトオリゴ糖',
  'ソルビット液',
  'グルコシルトレハロース',
  '加水分解デンプン',
  // 多糖類（ヒアルロン酸Na などは成分DB。名前の一部での照合にならないよう、ここで完全一致だけ）
  'ヒアルロン酸',
]);
const SUGAR_PATTERN = /^グリコシルトレハロース|多糖体$|^(ナットウ|ビオサッカリド)ガム\d*$/;

/** タンパク質由来の保湿成分（加水分解コムギは成分DB） */
const PROTEIN_MOISTURIZER = /^(水溶性|加水分解|可溶性|サクシノイルアテロ|アテロ)?(コラーゲン|エラスチン|シルク|プロテオグリカン|コンキオリン|ダイズタンパク)$|^スキムミルク$/;

/** 肌の脂質に近い成分（ステロール・リン脂質・スフィンゴ脂質） */
const SKIN_LIPID =
  /^コレステロール(?!硫酸)|^(フィト|ダイズ)ステロール|フィトスフィンゴシン$|^スフィンゴ脂質$|^(水添)?(リゾ)?レシチン$|^水酸化レシチン$|スフィンゴ糖脂質$|^(水添)?(大豆)?リン脂質$/;

/** 防腐剤・防腐を助ける成分（配合上限は化粧品基準が成分のカードに出す） */
const PRESERVATIVE_NAMES = new Set([
  'クロルフェネシン',
  'フェノキシイソプロパノール',
  'phenoxyisopropanol',
  '安息香酸',
  '安息香酸na',
  '安息香酸ナトリウム',
  '安息香酸塩',
  'カプリリルグリコール',
  'ヒドロキシアセトフェノン',
  'カプリルヒドロキサム酸',
  'アニス酸na',
  'レブリン酸na',
  'デヒドロ酢酸na',
  'ソルビン酸k',
  'chlorphenesin',
  'sodiumbenzoate',
  'caprylylglycol',
]);

/** 防腐剤の酸とその塩（「ソルビン酸」と「ソルビン酸カリウム」を同じ評価にする） */
const PRESERVATIVE_ACID = /^((安息香酸|ソルビン酸|デヒドロ酢酸)(na|k|ナトリウム|カリウム|塩類?)?|benzoicacid|sorbicacid|dehydroaceticacid)$/;

/** 表示指定成分であることだけを理由に「軽度の注意」にした成分の名前（ルール 21c。総合判定は1つでも「注意」にする） */
export const DESIGNATED_RATING_NAME = 'Designated Ingredient (Label Disclosure Required)';

/**
 * Layer 2: 化粧品化学・皮膚科学ルールベース動的推論エンジン
 * 接尾辞、骨格、命名規則から成分の役割・敏感肌向けアドバイス・リスク度を自動推論
 * （成分DB（KNOWN_INGREDIENTS）に一致しない成分だけに使う。DB の成分は出典と照合済み）
 */
export function generateIngredientExplanation(rawName: string): KnownIngredient {
  return withCallerSpelling(ruleTemplate(normalizeName(rawName)), rawName);
}

/**
 * ルールの結果のうち、正規化した名前だけで決まる部分。呼んだ人の表記（nameJa・aliases、どのルールにも当たらない成分の
 * nameEn）は入れない（nameEn が undefined なら、表記をそのまま使う）。表記を入れないので、成分名ごとに全員で使い回せる
 */
export type RuleTemplate = Omit<KnownIngredient, 'nameJa' | 'aliases' | 'nameEn'> & { nameEn: string | undefined };

/** ルールの結果に、呼んだ人の表記を付ける（項目の順は、ルールが返していた順と同じ） */
export function withCallerSpelling({ id, nameEn, ...rest }: RuleTemplate, rawName: string): KnownIngredient {
  return { id, nameJa: rawName, aliases: [rawName], nameEn: nameEn ?? rawName, ...rest };
}

/** Layer 2 のルール本体（norm は normalizeName した名前） */
export function ruleTemplate(norm: string): RuleTemplate {
  const id = `dyn_${norm || 'unknown'}`;
  // 対訳のある英語・韓国語の名前は、日本の表示名称のルールで決める（どの言語でも同じ評価にする）
  const nameJa = japaneseNameFor(norm);
  if (nameJa) {
    const template = ruleTemplate(normalizeName(nameJa));
    if (template.riskLevel !== 'unknown') return { ...template, id };
  }
  return ruleTemplateByForm(hasHangul(norm) ? foldHangulSpelling(norm) : norm, id);
}

/** 名前の形で決めるルール。韓国語の名前は、つづりをそろえた形で渡す */
function ruleTemplateByForm(norm: string, id: string): RuleTemplate {
  const base = { id };

  // 1. 香料アレルゲン（「サリチル酸ベンジル」をサリチル酸と取り違えないよう、ほかのルールより先に見る）
  if (FRAGRANCE_ALLERGENS.some((a) => norm.includes(a))) {
    return {
      ...base,
      nameEn: 'Fragrance Allergen',
      category: 'fragrance',
      riskLevel: 'moderate_irritant',
      reasonJa: '香りづけに使われる成分で、EUでは一定量以上を含む場合に成分名の表示が義務付けられている香料アレルゲンの一つです。',
      sensitiveSkinAdviceJa: '香料でかぶれた経験がある場合は注意が必要です。気になる場合は「無香料」の製品と比べてみてください。',
    };
  }

  // 1b. 成分DBに無い紫外線吸収剤（化粧品基準の別表第4など）。名前にほかの成分の語が入っている（「〜エチルヘキサン酸グリセリル」
  //     「〜トリメチルシロキシ〜」）ので、脂肪酸のエステル・シリコーンなどのルールより先に見る
  if (isRatedAsUvAbsorber(norm)) {
    return {
      ...base,
      nameEn: 'UV Absorber (Organic UV Filter)',
      category: 'uv_filter',
      riskLevel: 'low_caution',
      reasonJa: '紫外線を吸収して、肌や製品に届く量を減らす紫外線吸収剤です。日焼け止めなどに使われます。',
      sensitiveSkinAdviceJa:
        '肌が敏感な時期は刺激を感じることがあります。日焼け止めで赤みやかゆみが出たことがある場合は、紫外線吸収剤を使わない「ノンケミカル」の製品と比べてみてください。',
    };
  }

  // 1c. 「エチル硫酸〜アンモニウム」は、陽イオンの成分とエチル硫酸の塩（クオタニウム-33）。洗浄成分ではない
  if (/^(メチル|エチル)硫酸.+アンモニウム$|^クオタニウム33$|^quaternium33$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Quaternary Ammonium (Hair Conditioning)',
      category: 'other',
      riskLevel: 'unknown',
      reasonJa: '髪の静電気をおさえ、くしどおりをよくするために使われる陽イオンの成分です。名前に「硫酸」とあっても、洗浄成分ではありません。刺激性は評価できていません。',
      sensitiveSkinAdviceJa: '刺激性を判断できないため、気になる場合は、腕の内側などの目立たない部分で試してから使用してください。',
    };
  }

  // 2. 硫酸系・スルホン酸系の洗浄成分（「硫酸Mg」などの塩、「〜スルホン酸」の紫外線吸収剤は含めない）。
  //    「ラウリル硫酸TEA」「ポリオキシエチレンラウリルエーテル硫酸〜」をアルカリ剤・乳化剤のルールより先に判定する
  const isLaurylSulfate = norm.includes('ラウリル硫酸') || norm.includes('laurylsulfate') || norm.includes('라우릴설페이트');
  if (
    isLaurylSulfate ||
    // 日本語名はアルキル基が「硫酸」の前に付く。「硫酸Mg」「硫酸Na」「無水硫酸Na」（塩）や多糖の硫酸エステルは除く。
    // 「亜硫酸」「チオ硫酸」は「硫酸」とは別の物（還元剤。亜硫酸塩は成分DB、チオ硫酸塩は 2b）
    (/(?<!亜|チオ|無水|乾燥)硫酸/.test(norm) && !norm.startsWith('硫酸') && !NOT_A_SULFATE_CLEANSER.test(norm)) ||
    /(lauryl|laureth|myristyl|myreth|cetyl|cetearyl|coco|coceth|pareth|trideceth|tridecyl|decyl|octyl|alkyl|ethylhexyl)(ether)?\d*sulfate/.test(norm) ||
    /(オレフィン|アルキルベンゼン|ドデシルベンゼン).*スルホン酸|(olefin|benzene)sulfonate/.test(norm) ||
    /(라우레스|미리스틸|미레스|세틸|세테아릴|코코|파레스|데실|옥틸|알킬)설페이트|(올레핀|벤젠)설포네이트/.test(norm)
  ) {
    return {
      ...base,
      nameEn: 'Sulfate / Sulfonate Surfactant',
      category: 'sulfate',
      riskLevel: isLaurylSulfate ? 'high_irritant' : 'moderate_irritant',
      reasonJa: '脱脂力と起泡力の強い陰イオン界面活性剤です。皮脂や油分をしっかり落とします。',
      sensitiveSkinAdviceJa: '肌のうるおいを保つ脂質まで洗い流しやすく、乾燥・つっぱり・かゆみの原因になることがあります。敏感肌はアミノ酸系などの洗浄成分の製品と比べてみてください。',
    };
  }

  // 2b. チオ硫酸塩（還元剤）。刺激・かぶれの報告を確かめられる資料が無いので「未評価」のまま、何の成分かだけ書く。
  //     「チオ硫酸金Na」（金のアレルギーを調べる試薬）は別の物なので含めない
  if (/^チオ硫酸(na|ナトリウム|k|カリウム|アンモニウム)$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Thiosulfate (Reducing Agent)',
      category: 'other',
      riskLevel: 'unknown',
      reasonJa: 'ほかの成分を還元するために使われる成分（還元剤）です。名前に「硫酸」とありますが、洗浄成分ではありません。刺激やかぶれについては、確かめられる資料が見つからず、評価できていません。',
      sensitiveSkinAdviceJa: '刺激性を判断できないため、気になる場合は、腕の内側などの目立たない部分で試してから使用してください。',
    };
  }

  // 3. 水・温泉水・基剤
  if (isPlainWater(norm)) {
    return {
      ...base,
      nameEn: 'Water / Aqua',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: '化粧品の大部分（基剤）を構成する水です。他の成分を溶解・均一に保ち、肌に水分を補給します。',
      sensitiveSkinAdviceJa: '水そのものが刺激やアレルギーの原因になることはほとんどありません。',
    };
  }

  // 4. 植物の蒸留水・花水（ローズ水、ハマメリス水など）
  if (
    (norm.endsWith('水') || norm.endsWith('water') || norm.includes('hydrosol') || /(꽃|잎|열매)수$|워터$/.test(norm)) &&
    !/過酸化|アンモニア|peroxide|ammonia/.test(norm)
  ) {
    return {
      ...base,
      nameEn: 'Botanical Water / Hydrosol',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '植物を水蒸気蒸留したときに得られる芳香蒸留水（花水）などで、植物の香りの成分を微量に含みます。',
      sensitiveSkinAdviceJa: '精油と同じ香りの成分を微量に含むため、香料や精油で肌荒れしやすい方は、気にしておくとよいでしょう。',
    };
  }

  // 5. 炭・泥・クレイ・吸着剤
  if (
    // 「炭酸〜」（炭酸水素Na など）は炭ではないため除外
    (norm.includes('炭') && !norm.includes('炭酸')) ||
    norm.includes('クレイ') ||
    norm.includes('カオリン') ||
    norm.includes('ベントナイト') ||
    norm.includes('海シルト') ||
    norm.includes('charcoal') ||
    norm.includes('clay')
  ) {
    return {
      ...base,
      nameEn: 'Charcoal / Mineral Clay',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '微細な多孔質構造を持ち、毛穴の余分な皮脂や汚れ、角栓を物理的に吸着して洗い流す清浄成分です。',
      sensitiveSkinAdviceJa: '皮脂吸着力が比較的高いため、乾燥肌や極度の敏感肌が毎日使うとつっぱり感を感じる場合があります。擦らず優しく洗い流してください。',
    };
  }

  // 5b. ホホバの種を砕いた粉。ホホバ種子油（エモリエント油）ではない
  if (/^ホホバ(種子)?(粉末|末)$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Jojoba Seed Powder (Scrub)',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: 'ホホバの種を砕いた粒子で、古い角質や汚れをこすって落とすスクラブとして使われます。',
      sensitiveSkinAdviceJa: '粒子でこするため、肌荒れ中や、バリア機能が低下している時は、擦りすぎないよう注意が必要です。',
    };
  }

  // 6. セルロース・グルコマンナン・植物性スクラブ（とろみをつけるセルロースは 18）
  if (
    ((norm.includes('セルロース') || norm.includes('cellulose')) && !CELLULOSE_THICKENER.test(norm)) ||
    norm.includes('グルコマンナン') ||
    norm.includes('コンニャク') ||
    norm.includes('scrub')
  ) {
    return {
      ...base,
      nameEn: 'Cellulose / Natural Scrub',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '植物繊維由来のマイルドな粒子で、古い角質や毛穴汚れをやさしく絡め取るスクラブ・テクスチャー調整成分です。',
      sensitiveSkinAdviceJa: '化学合成プラスチックビーズよりも肌当たりは穏やかですが、肌のバリア機能が低下している時は擦りすぎないよう注意が必要です。',
    };
  }

  // 6b. 洗浄成分の「ラウレス-4カルボン酸Na」（乳化剤のラウレス-4 ではない）
  if (/^(ラウレス|トリデセス)\d+(カルボン酸|酢酸)(na|k|ナトリウム|カリウム)$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Ether Carboxylate Surfactant',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '汚れを落とし、泡立ちをよくするために、洗顔料やシャンプーに配合される洗浄成分（界面活性剤）です。',
      sensitiveSkinAdviceJa: '洗い流す製品で使われる成分ですが、肌荒れ中は刺激を感じることがあります。すすぎを十分にしてください。',
    };
  }

  // 6c. PEG と PPG のジメチルエーテル。乳化剤ではない
  if (/^pegppg\d+ジメチルエーテル$|^pegppg\d+dimethylether$/.test(norm)) {
    return {
      ...base,
      nameEn: 'PEG/PPG Dimethyl Ether (Humectant)',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '肌の調子を整え、うるおいを保つ目的や、ほかの成分を溶かす目的で使われる成分です。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分ですが、肌荒れ中は、肌の様子を見ながら使ってください。',
    };
  }

  // 7. 乳化剤（PEG・ポリソルベートなど、エチレンオキシドを付加した非イオン界面活性剤）。数字だけの PEG は 12
  if (
    (/^peg(ppg)?\d/.test(norm) && !PLAIN_PEG.test(norm)) ||
    /ポリソルベート|polysorbate|폴리소르베이트|^poe|ポリオキシエチレン|グルセス|グリセレス/.test(norm) ||
    // 「〜レス-n」「〜テス-n」（ステアレス-2、セテス-15、PPG-30ブテス-30、トリラウレス-4リン酸 等）。ラウレス硫酸Na は先の硫酸系
    /^(ppg\d+)?(ジ|トリ)?(ラウレス|ステアレス|セテス|セテアレス|オレス|ベヘネス|トリデセス|イソステアレス|ブテス|デシルテトラデセス)\d/.test(norm)
  ) {
    return {
      ...base,
      nameEn: 'Nonionic Emulsifier (PEG / Polysorbate)',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '水と油を混ぜ合わせる乳化剤・可溶化剤です。界面活性剤の中では穏やかな部類です。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分ですが、肌荒れ中は洗い流さない製品に多く含まれるとしみることがあります。',
    };
  }

  // 7b. シリコーンにポリグリセリンを付けた乳化剤（「ビスブチルジメチコンポリグリセリル-3」）
  if (/ジメチコンポリグリセリル\d*$|^ポリグリセリル\d+.*ジメチコン$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Silicone Emulsifier (Polyglyceryl Dimethicone)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: '水と油を混ぜ合わせる、シリコーン系の乳化剤です。日焼け止めやファンデーションなどの使用感も整えます。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }

  // 8. 脂肪酸のエステル（グリセリル・ポリグリセリル・ソルビタン・ショ糖）。
  // スクロース・グリセリルグルコシド（保湿成分。20f）とグリセリルアスコルビン酸（8b）は、脂肪酸のエステルではない
  // チオグリコール酸グリセリル等（パーマ液・除毛剤の還元剤。かぶれの原因になる）は脂肪酸エステルではないので「未評価」に残す
  if (
    /ポリグリセリル|グリセリル|グリセリン脂肪酸エステル|ソルビタン|ショ糖|スクロース|glyceryl|sorbitan|sucrose|글리세릴|[솔소]르?비탄|수크로오스/.test(norm) &&
    !/チオグリコ|thioglycol|티오글리콜|メルカプト|mercapto|グリセリルアスコルビン酸|glycerylascorbate/.test(norm) &&
    !SUGAR_NAMES.has(norm)
  ) {
    return {
      ...base,
      nameEn: 'Fatty Acid Ester (Emulsifier / Emollient)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: '脂肪酸とグリセリン・糖などを結合させた成分で、乳化剤や油性のエモリエント成分として使われます。',
      sensitiveSkinAdviceJa: '肌の脂質に近い成分から作られており、通常の配合量では刺激になりにくい成分です。',
    };
  }

  // 8b. 安定型のビタミンC誘導体（アスコルビン酸そのものは成分DB）。脂肪酸（パルミチン酸アスコルビル）・シリコーン（〜シラノールペクチン）・
  //     トコフェリルのルールより先に見る
  if (/アスコルビル|(エチル|グリセリル)アスコルビン酸|glycerylascorbate|アスコルビン酸硫酸/.test(norm)) {
    return {
      ...base,
      nameEn: 'Vitamin C Derivative',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '肌の中でビタミンCとして働くように安定させた成分（ビタミンC誘導体）で、くすみや皮脂のケア・酸化を防ぐ目的で使われます。',
      sensitiveSkinAdviceJa: 'ビタミンCそのものより刺激は少ないですが、濃度の高い製品では、肌荒れ中にピリピリすることがあります。',
    };
  }

  // 9a. 石けん（脂肪酸のカリウム・ナトリウム塩）
  if (/^(カリ)?石ケン素地$|^(カリ)?石けん素地$|^(ヤシ|パーム)(油)?脂肪酸(k|na)$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Soap (Fatty Acid Salt)',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '脂肪酸とアルカリから作られる石けんの成分で、汚れや皮脂を落とします。',
      sensitiveSkinAdviceJa: 'アルカリ性で洗浄力がやや強く、乾燥肌や敏感肌ではつっぱり感の原因になることがあります。',
    };
  }

  // 9b. 脂肪酸のエステル（「ミリスチン酸イソプロピル」「パルミチン酸デキストリン」）。脂肪酸の名前で始まるが、石けんの原料ではない
  if (FATTY_ACID_SUGAR_ESTER.test(norm)) {
    return {
      ...base,
      nameEn: 'Oil Thickener (Fatty Acid Ester of Dextrin / Inulin)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: '油をゲル状にして、とろみや使用感を整える成分です。脂肪酸と、デキストリンなどの糖類を結びつけて作られます。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }
  if (FATTY_ACID_ALKYL_ESTER.test(norm) || FATTY_ACID_OTHER_ESTER.test(norm)) {
    return {
      ...base,
      nameEn: 'Emollient Ester (Fatty Acid Ester)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: '肌をやわらげ、なめらかにする油性の成分（脂肪酸とアルコールを結びつけたエステル油）です。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }

  // 9c. 名前に脂肪酸が入っているが、石けんの原料ではない成分。評価は変えない（ラウリン酸の付くものは「軽度の注意」のまま）
  if (FATTY_ACID_IN_NAME.test(norm)) {
    const isLauric = norm.includes('ラウリン酸');
    const riskLevel = isLauric ? 'low_caution' : 'safe';
    const sensitiveSkinAdviceJa = isLauric
      ? '通常の配合量では刺激になりにくい成分ですが、肌荒れ中は、肌の様子を見ながら使ってください。'
      : '通常の配合量では刺激になりにくい成分です。';
    const notSoap = (nameEn: string, reasonJa: string): RuleTemplate => ({ ...base, nameEn, category: 'other', riskLevel, reasonJa, sensitiveSkinAdviceJa });
    if (PEG_FATTY_ACID_ESTER.test(norm)) {
      return notSoap('PEG Fatty Acid Ester (Nonionic Surfactant)', '脂肪酸とポリエチレングリコール（PEG）を結びつけた界面活性剤です。水と油を混ぜ合わせる目的や、汚れを落とす目的で使われます。');
    }
    if (GLYCOL_FATTY_ACID_ESTER.test(norm)) {
      return notSoap('Glycol Fatty Acid Ester (Opacifier)', '製品を白く不透明にしたり、とろみや肌ざわりを整えたりする成分です。脂肪酸とグリコールを結びつけて作られます。');
    }
    if (METAL_SOAP.test(norm)) {
      return notSoap('Metal Salt of Fatty Acid (Powder Aid)', '粉が固まるのを防いだり、製品のとろみや使用感を整えたりする成分（脂肪酸と金属の塩）です。');
    }
    if (norm === 'ポリヒドロキシステアリン酸') {
      return notSoap('Polyhydroxystearic Acid (Dispersant)', '粉を油の中に均一に散らばらせる成分（分散剤）です。水と油を混ぜ合わせる目的でも使われます。');
    }
    if (/ピリドキシン$/.test(norm)) {
      return notSoap('Vitamin B6 Derivative', 'ビタミンB6に脂肪酸を結びつけた成分で、肌や髪の調子を整える目的で使われます。');
    }
  }

  // 9. 高級脂肪酸（石けん原料・エモリエント）
  if (
    norm.includes('ミリスチン酸') ||
    norm.includes('ステアリン酸') ||
    norm.includes('パルミチン酸') ||
    norm.includes('ラウリン酸') ||
    norm.includes('オレイン酸') ||
    norm.includes('ベヘン酸')
  ) {
    const isLauric = norm.includes('ラウリン酸');
    return {
      ...base,
      nameEn: 'Fatty Acid (Soap Base / Emollient)',
      category: 'other',
      riskLevel: isLauric ? 'low_caution' : 'safe',
      reasonJa: '洗顔料や石けんの主原料となる脂肪酸です。アルカリ剤と反応してクリーミーで濃密な泡を形成し、汚れを落とします。',
      sensitiveSkinAdviceJa: isLauric
        ? 'ラウリン酸は泡立ちに優れますが、肌の脱脂力がやや強く、敏感肌にはつっぱり感の原因になることがあります。'
        : '皮脂膜を構成する脂肪酸に近く刺激性は低めですが、洗い流しを十分に行い肌に残さないことが大切です。',
    };
  }

  // 10. アルカリ剤・中和剤（石けん形成）
  if (
    norm.includes('水酸化k') ||
    norm.includes('水酸化カリウム') ||
    norm.includes('水酸化na') ||
    norm.includes('水酸化ナトリウム') ||
    // TEA（トリエタノールアミン）。「tea tree」などを誤って含めないよう完全一致で判定
    norm === 'tea' ||
    norm === 'triethanolamine' ||
    norm === 'トリエタノールアミン' ||
    // ジイソプロパノールアミン・トリイソプロパノールアミン（TEA と同じアルカリ剤。イソプロパノールではない）
    /^((ジ|トリ)イソプロパノールアミン|(di|tri)isopropanolamine|dipa|tipa)$/.test(norm) ||
    norm.includes('アルギニン') ||
    norm.includes('potassiumhydroxide') ||
    norm.includes('sodiumhydroxide')
  ) {
    return {
      ...base,
      nameEn: 'Alkalizing / Neutralizing Agent',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: 'pH調整剤および脂肪酸とケン化反応を起こして石けんを形成するためのアルカリ成分です。製品中では中和されて存在します。',
      sensitiveSkinAdviceJa: '製品のpHを調整するために配合され、最終製品中では中和されています。まれに肌に合わない場合があります。',
    };
  }

  // 11. 角質をやわらげる酸（AHA・PHA）。塩（グリコール酸アンモニウム等）も含める
  if (
    /^(グリコール酸|マンデル酸|ラクトビオン酸|グルコノラクトン|glycolicacid|mandelicacid|lactobionicacid|gluconolactone)/.test(norm)
  ) {
    return {
      ...base,
      nameEn: 'Exfoliating Acid (AHA / PHA)',
      category: 'potent_active',
      riskLevel: 'active_caution',
      reasonJa: '古い角質どうしの結びつきをゆるめて、ざらつきやくすみをやわらげる酸の成分です。',
      sensitiveSkinAdviceJa: '濃度や使う頻度によっては、赤み・ヒリつき・乾燥の原因になります。肌荒れ中は使用を控え、使うときは紫外線対策をしてください。',
    };
  }
  if (norm === '乳酸' || norm === 'lacticacid' || norm === 'リンゴ酸' || norm === 'malicacid') {
    return {
      ...base,
      nameEn: norm === '乳酸' || norm === 'lacticacid' ? 'Lactic Acid' : 'Malic Acid',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: 'pHを整えるために少量配合されることが多い成分です。量が多い製品では、角質をやわらげる酸（AHA）として働きます。',
      sensitiveSkinAdviceJa: 'pH調整の量では刺激になりにくいですが、角質ケアをうたう製品では肌荒れ中にしみることがあります。',
    };
  }

  // 12. 多価アルコール・高保湿剤（グリセリン、BG、DPG、プロパンジオール等）。
  //     名前を限って判定する（「ジエチレングリコール」「チオグリコール酸〜」などを保湿剤にしない）
  if (norm.includes('エチルヘキシルグリセリン') || norm.includes('ethylhexylglycerin')) {
    return {
      ...base,
      nameEn: 'Ethylhexylglycerin',
      category: 'preservative',
      riskLevel: 'low_caution',
      reasonJa: '保湿のほか、防腐剤の働きを助ける目的で配合される成分です。',
      sensitiveSkinAdviceJa: '刺激になりにくい成分ですが、まれに接触アレルギーの報告があります。',
    };
  }
  if (POLYOL_NAME.test(norm) || PLAIN_PEG.test(norm) || POLYOL_NAME_KO.test(norm)) {
    // PG・DPG（「ポリプロピレングリコール」は対象外）
    const isPropyleneGlycol = norm === 'dpg' || /^(ジ)?プロピレングリコール$|^(di)?propyleneglycol$|^디?프로필렌글리콜$/.test(norm);
    return {
      ...base,
      nameEn: 'Polyol / Humectant Base',
      category: 'moisturizer',
      riskLevel: isPropyleneGlycol ? 'low_caution' : 'safe',
      reasonJa: '角層に水分を抱え込み、うるおいを保つ代表的な多価アルコール系保湿成分です。化粧品のテクスチャーをしっとり整えます。',
      sensitiveSkinAdviceJa: isPropyleneGlycol
        ? 'プロピレングリコール類は、高濃度で配合された場合や肌荒れ中に、しみる・ピリピリするなどの刺激を感じることがあります。'
        : '肌への親和性が高く、刺激性は低いため、乾燥性敏感肌でも使いやすい基本の保湿成分です。',
    };
  }

  // 13. アミドプロピルベタイン（コカミドプロピルベタイン等）
  if (norm.includes('ミドプロピルベタイン') || norm.includes('ミドプロピルヒドロキシスルタイン') || norm.includes('amidopropylbetaine')) {
    return {
      ...base,
      nameEn: 'Amidopropyl Betaine (Amphoteric Surfactant)',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '泡立ちを助け、洗浄成分の刺激をやわらげるためにシャンプーや洗顔料に配合される両性界面活性剤です。',
      sensitiveSkinAdviceJa: '洗浄力は穏やかですが、原料に残る不純物による接触アレルギーの報告があります。洗い流す製品で、すすぎを十分に行えば問題になりにくい成分です。',
    };
  }

  // 14. アミド系・スルホコハク酸系の界面活性剤（コカミドDEA など）
  if (/コカミド|スルホコハク酸|sulfosuccinate|cocamide/.test(norm)) {
    return {
      ...base,
      nameEn: 'Amide / Sulfosuccinate Surfactant',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '泡立ちや洗浄力を高めるために、洗顔料やシャンプーに配合される界面活性剤です。',
      sensitiveSkinAdviceJa: '洗い流す製品で使われる成分ですが、肌荒れ中は刺激を感じることがあります。すすぎを十分にしてください。',
    };
  }

  // 14b. 「ラウロイル」「ミリストイル」の付く、洗浄成分ではないもの
  if (norm === 'ラウロイルリシン') {
    return {
      ...base,
      nameEn: 'Lauroyl Lysine (Conditioning)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: 'アミノ酸（リシン）と脂肪酸を結びつけた成分で、肌や髪の感触や、製品のとろみを整えます。名前に「ラウロイル」とありますが、洗浄成分ではありません。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }
  if (/^ラウロイル(グルタミン酸ジ|サルコシンイソプロピル$)/.test(norm)) {
    return {
      ...base,
      nameEn: 'Amino Acid Ester (Emollient)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: 'アミノ酸に油になじむ成分を結びつけた油性の成分で、肌の調子を整え、うるおいを保つ目的で使われます。名前に「ラウロイル」とありますが、洗浄成分ではありません。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }
  if (/^ミリストイル.*ペプチド\d*$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Myristoyl Peptide (Skin Conditioning)',
      category: 'other',
      riskLevel: 'unknown',
      reasonJa: 'アミノ酸がつながった成分（ペプチド）に脂肪酸を結びつけたもので、肌の調子を整える目的で使われます。洗浄成分ではありません。刺激性は評価できていません。',
      sensitiveSkinAdviceJa: '刺激性を判断できないため、気になる場合は、腕の内側などの目立たない部分で試してから使用してください。',
    };
  }

  // 15. アミノ酸系・ベタイン系のマイルドな界面活性剤
  if (
    norm.includes('ココイル') ||
    norm.includes('ラウロイル') ||
    norm.includes('ミリストイル') ||
    // ステアロイル〜は洗浄成分のものだけ（ステアロイルフィトスフィンゴシンはセラミド、ステアロイル乳酸Naは乳化剤）
    /ステアロイル(メチル)?タウリン|ステアロイルグルタミン酸/.test(norm) ||
    (norm.includes('ベタイン') && norm !== 'ベタイン') ||
    /^ラウリルヒドロキシスルタイン$|^ラウラミノプロピオン酸na$/.test(norm)
  ) {
    return {
      ...base,
      nameEn: 'Mild Surfactant (Betaine / Amino Acid)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: '皮脂を取りすぎにくい、アミノ酸系・両性の比較的穏やかな洗浄成分（界面活性剤）です。キメ細やかな泡立ちを補助します。',
      sensitiveSkinAdviceJa: '硫酸系の洗浄成分よりバリア機能を壊しにくく、乾燥肌や敏感肌の洗顔料・シャンプーに多く使われます。',
    };
  }

  // 15b. アルキルグルコシド（糖から作る非イオンの洗浄成分）
  if (/(デシル|ラウリル|ココ|カプリリル|カプリル|アルキル)グルコシド$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Alkyl Glucoside (Nonionic Surfactant)',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '糖と植物由来のアルコールから作られる、穏やかな洗浄成分（非イオン界面活性剤）です。',
      sensitiveSkinAdviceJa: '刺激は少ない洗浄成分ですが、まれに接触アレルギーの報告があります（デシルグルコシド等）。',
    };
  }

  // 16. アミノ酸・天然保湿因子（ベタイン・タウリン・PCA-Na など）
  if (NMF_NAMES.includes(norm)) {
    return {
      ...base,
      nameEn: 'Amino Acid / Natural Moisturizing Factor',
      category: 'moisturizer',
      riskLevel: 'safe',
      reasonJa: '肌の天然保湿因子（NMF）にも含まれるアミノ酸などの保湿成分で、角層の水分を保ちます。',
      sensitiveSkinAdviceJa: 'もともと肌にある成分に近く、刺激になりにくい保湿成分です。',
    };
  }

  // 16b. トリエトキシカプリリルシラン（粉の表面処理）。油ではない
  if (norm === 'トリエトキシカプリリルシラン') {
    return {
      ...base,
      nameEn: 'Triethoxycaprylylsilane (Powder Coating)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: '顔料や紫外線散乱剤などの粉の表面を包んで、肌に広がりやすくする成分です。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }

  // 17. シリコーン・エモリエント油
  if (
    norm.includes('ジメチコン') ||
    norm.includes('シクロペンタシロキサン') ||
    norm.includes('メチコン') ||
    norm.includes('スクワラン') ||
    norm.includes('ホホバ') ||
    norm.includes('マカデミア') ||
    norm.includes('マカダミア') ||
    norm.includes('ジメチコノール') ||
    /^(馬油|エミュー油|モルティエレラ油)$/.test(norm) ||
    /^c\d+アルカン$/.test(norm) ||
    norm.includes('ミネラルオイル') ||
    norm.includes('ワセリン') ||
    norm.includes('トリエチルヘキサノイン') ||
    // シリコーン（シロキサン・シラン・シルセスキオキサン）
    // 「シロキ」だけで見ない（シロキクラゲはキノコ）
    norm.includes('シロキサン') ||
    // デシロキシ（デシル＋オキシ）はシリコーンではない
    /(?<!デ)シロキシ/.test(norm) ||
    (/シラン$|シラノール/.test(norm) && !norm.includes('オキシラン')) ||
    norm.includes('シルセスキオキサン') ||
    norm.includes('ポリシリコーン') ||
    // 炭化水素・ロウ
    // パラフィンスルホン酸Na などの洗浄成分は除く
    (norm.includes('パラフィン') && !/スルホン酸|硫酸|sulfon/.test(norm)) ||
    norm.includes('マイクロクリスタリンワックス') ||
    norm.includes('合成ワックス') ||
    norm.includes('ポリエチレンワックス') ||
    /^水添ポリ(c\d+)?(イソブテン|デセン|ブテン|オレフィン)|^イソ(ヘキサデカン|ドデカン)$|オレフィンオリゴマー$|^オレフィンc\d+$/.test(norm) ||
    /^(サラシ)?ミツロウ$|^(キャンデリラ|カルナウバ)ロウ$/.test(norm)
  ) {
    return {
      ...base,
      nameEn: 'Emollient / Silicone Oil',
      category: 'barrier_support',
      riskLevel: 'safe',
      reasonJa: '肌表面に薄い保護ヴェールを形成し、水分の蒸発を防いで滑らかな感触を与えるエモリエント・保護成分です。',
      sensitiveSkinAdviceJa: '肌の表面をおおって水分の蒸発を防ぎます。植物由来の油脂・ロウは、まれに肌に合わない場合があります。',
    };
  }

  // 18. 高分子・増粘剤・ポリマー
  if (
    CELLULOSE_THICKENER.test(norm) ||
    norm.includes('カルボマー') ||
    norm.includes('キサンタンガム') ||
    norm.includes('アクリレーツ') ||
    norm.includes('ポリマー') ||
    norm.includes('ペクチン') ||
    norm.includes('アルギン酸') ||
    norm.includes('共重合体') ||
    norm.includes('ポリビニルアルコール') ||
    norm.includes('ポリクオタニウム') ||
    norm === 'pvp' ||
    /^(ポリアクリル酸(na)?|ポリグルタミン酸(na)?|ポリエチレン|ナイロン\d+|ポリ酢酸ビニル|ポリイソプレン|カラギーナン|タマリンドガム|カンテン|プルラン|ヒドロキシプロピルキトサン)$/.test(norm)
  ) {
    return {
      ...base,
      nameEn: 'Thickener / Polymer',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: '化粧水やジェルのとろみ・粘度を安定させ、肌に塗布した際の摩擦を軽減する高分子ポリマーです。',
      sensitiveSkinAdviceJa: '分子量が大きいため角層に浸透しにくく、刺激になりにくい成分とされています。肌に合わないと感じたときは使用を控えてください。',
    };
  }

  // 19. 酵素（プロテアーゼ・パパイン等）
  if (
    norm.includes('パパイン') ||
    norm.includes('プロテアーゼ') ||
    norm.includes('リパーゼ') ||
    norm.includes('スブチリシン') ||
    // 「補酵素Q10」「Coenzyme Q10」（ユビキノン）と、酵素で処理した別の成分（「酵素処理イソクエルシトリン」）は酵素ではない
    (norm.includes('酵素') && !/補酵素|酵素(処理|分解)/.test(norm)) ||
    (norm.includes('enzyme') && !norm.includes('coenzyme'))
  ) {
    return {
      ...base,
      nameEn: 'Enzyme (Exfoliating / Cleansing)',
      category: 'potent_active',
      riskLevel: 'active_caution',
      reasonJa: '古い角質（タンパク質）や過剰な角栓（皮脂）を選択的に分解し、ざらつきやくすみをオフする酵素成分です。',
      sensitiveSkinAdviceJa: '古い角質を分解する性質があるため、肌がデリケートな時期や連日使用すると角層に負担がかかりヒリつきを感じる場合があります。週1〜2回程度を目安に、肌の様子を見ながら使うことが推奨されます。',
    };
  }

  // 20. キレート剤・酸化防止剤・pH調整剤
  if (
    norm.includes('edta') ||
    norm.includes('エチドロン酸') ||
    norm.includes('クエン酸') ||
    norm.includes('トコフェロール') ||
    norm.includes('ビタミンe') ||
    norm.includes('フィチン酸') ||
    norm.includes('エデト酸') ||
    norm.includes('ペンテト酸') ||
    norm === 'bht' ||
    norm === 'ジブチルヒドロキシトルエン' ||
    norm === 'トロメタミン' ||
    norm === 'ampd' ||
    norm === 'コハク酸' ||
    norm === 'リンゴ酸na' ||
    // アミノメチルプロパノール（pH 調整剤）
    norm === 'amp' ||
    norm.includes('トコフェリル') ||
    norm === 'トコトリエノール' ||
    /^(ユビキノン|ユビデカレノン|(コエンザイム|補酵素|coenzyme)q10|ubiquinone|ubidecarenone)$/.test(norm) ||
    norm === 'フェルラ酸' ||
    /^(メタ)?リン酸(水素)?\d?(na|k|ナトリウム|カリウム)$/.test(norm)
  ) {
    return {
      ...base,
      nameEn: 'Chelating / Antioxidant / Buffer',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: '金属イオンを封じ込める・酸化を防ぐ・pHを整えるなどして、製品の品質を保つための成分です。',
      sensitiveSkinAdviceJa: '品質を保つために少量配合される成分で、一般的な配合量では刺激になりにくい成分です。',
    };
  }

  // 20b. 無機の粉体・塩
  if (MINERAL_NAMES.has(norm) || /ヘクトライト$|hectorite$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Mineral Powder / Salt',
      category: 'other',
      // オキシ塩化ビスマス（パール感の粉体）は、敏感な肌でかゆみの報告が多い
      riskLevel: norm === 'オキシ塩化ビスマス' ? 'low_caution' : 'safe',
      reasonJa: '使用感の調整・皮脂の吸着・色づけ・とろみの調整などに使われる、鉱物由来の粉体や塩です。',
      sensitiveSkinAdviceJa:
        norm === 'オキシ塩化ビスマス'
          ? '肌に吸収されにくい粉体ですが、敏感な肌ではかゆみを感じることがあります。'
          : '肌に吸収されにくく、通常の配合量では刺激になりにくい成分です。',
    };
  }

  // 20b2. デンプンの粉
  if (STARCH_POWDER.test(norm)) {
    return {
      ...base,
      nameEn: 'Starch Powder (Absorbent)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: 'トウモロコシのデンプンの粉です。汗や皮脂を吸ったり、粉が固まるのを防いだり、製品のとろみを整えたりします。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }

  // 20c. 高級アルコール
  if (FATTY_ALCOHOL.test(norm)) {
    return {
      ...base,
      nameEn: 'Fatty Alcohol (Emollient / Thickener)',
      category: 'other',
      riskLevel: 'safe',
      reasonJa: 'クリームや乳液の質感を整え、肌をやわらげる油性の成分です。名前に「アルコール」とありますが、エタノールのように肌を乾燥させる成分ではありません。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }

  // 20d. 油性のエステル・植物の油脂
  if (EMOLLIENT_ESTER.test(norm) || CARRIER_OIL.test(norm) || CARRIER_OIL_KO.test(norm)) {
    return {
      ...base,
      nameEn: 'Emollient Ester / Plant Oil',
      category: 'barrier_support',
      riskLevel: 'safe',
      reasonJa: '肌をやわらげ、水分の蒸発を防ぐ油性の成分（エステル油や、植物の種・実の油脂）です。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。植物の油脂は、その植物にアレルギーがある場合は避けてください。',
    };
  }

  // 20e. 精油（香りの成分）
  if (ESSENTIAL_OIL.test(norm) || ESSENTIAL_OIL_KO.test(norm)) {
    // 柑橘の果皮の精油は、成分DBの柑橘系果皮油（high_irritant）とそろえる（表示名の違いで評価を変えない）
    const isCitrus = /果皮油$|^(オレンジ|レモン|ライム|ユズ|マンダリン)(油|精油|エッセンシャルオイル)$|ベルガモット|グレープフルーツ|citrus/.test(norm) || CITRUS_OIL_KO.test(norm);
    return {
      ...base,
      nameEn: 'Essential Oil',
      category: 'essential_oil',
      riskLevel: isCitrus ? 'high_irritant' : 'moderate_irritant',
      reasonJa: '植物の葉・花・果皮などから取った精油で、香りの成分を多く含みます。香料と同じように、かぶれ（接触アレルギー）の原因になることがあります。',
      sensitiveSkinAdviceJa: '香料や精油で肌荒れしたことがある場合は避けてください。柑橘の果皮の精油には、日光に当たると炎症を起こすもの（光毒性）があります。',
    };
  }

  // 20f. 糖・多糖類の保湿成分
  if (SUGAR_NAMES.has(norm) || SUGAR_PATTERN.test(norm)) {
    return {
      ...base,
      nameEn: 'Sugar / Polysaccharide Humectant',
      category: 'moisturizer',
      riskLevel: 'safe',
      reasonJa: '水分を抱え込んで肌のうるおいを保つ、糖や多糖類の保湿成分です。',
      sensitiveSkinAdviceJa: '刺激になりにくい保湿成分です。',
    };
  }

  // 20f2. 蜂蜜（花粉や蜂の産物に由来する成分を含む）
  if (norm === 'ハチミツ' || norm === 'トウミツ') {
    return {
      ...base,
      nameEn: 'Honey',
      category: 'moisturizer',
      riskLevel: 'low_caution',
      reasonJa: '保湿のために配合される蜂蜜です。',
      sensitiveSkinAdviceJa: '花粉や蜂の産物に由来する成分を含むため、蜂蜜・花粉・プロポリスにアレルギーがある方は避けてください。',
    };
  }

  // 20g. タンパク質由来の保湿成分
  if (PROTEIN_MOISTURIZER.test(norm)) {
    return {
      ...base,
      nameEn: 'Protein-Derived Humectant',
      category: 'moisturizer',
      riskLevel: 'low_caution',
      reasonJa: 'コラーゲン・エラスチン・シルクなどのタンパク質から作られた保湿成分です。',
      sensitiveSkinAdviceJa: '刺激になりにくい成分ですが、加水分解したタンパク質は、まれにアレルギーの原因になります（加水分解コムギの例があります）。',
    };
  }

  // 20h. 肌の脂質に近い成分
  if (SKIN_LIPID.test(norm)) {
    return {
      ...base,
      nameEn: 'Skin-Identical Lipid (Sterol / Phospholipid)',
      category: 'barrier_support',
      riskLevel: 'safe',
      reasonJa: 'コレステロール・リン脂質など、肌のバリアを作る脂質に近い成分で、うるおいを保ちます。乳化を助ける目的でも使われます。',
      sensitiveSkinAdviceJa: '肌にもともとある成分に近く、刺激になりにくい成分です。',
    };
  }

  // 20h2. セラミドに似た成分（人の肌にあるセラミドは成分DBの「ヒト型セラミド」）
  if (/^(グルコシル|ガラクトシル)セラミド$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Glycosylceramide (Plant-Type Ceramide)',
      category: 'barrier_support',
      riskLevel: 'safe',
      reasonJa: 'セラミドに糖が結びついた成分（糖セラミド）で、肌のうるおいを保つ目的で使われます。米などの植物から作られるものがあります。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }
  if (/セラミド機能成分|ヘキサデシロキシpg|^セチルpgヒドロキシエチルパルミタミド$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Pseudo-Ceramide (Synthetic)',
      category: 'barrier_support',
      riskLevel: 'safe',
      reasonJa: 'セラミドに似せて作られた成分（疑似セラミド）で、肌のうるおいを保つ目的で使われます。人の肌にあるセラミドとは構造が違います。',
      sensitiveSkinAdviceJa: '通常の配合量では刺激になりにくい成分です。',
    };
  }

  // 20i. 防腐剤・防腐を助ける成分
  if (PRESERVATIVE_NAMES.has(norm) || PRESERVATIVE_ACID.test(norm)) {
    return {
      ...base,
      nameEn: 'Preservative / Preservative Booster',
      category: 'preservative',
      riskLevel: 'low_caution',
      reasonJa: '製品に菌やカビが増えるのを防ぐ成分、またはその働きを助ける成分です。',
      sensitiveSkinAdviceJa: '決められた量の範囲では刺激になりにくい成分ですが、肌荒れ中は刺激を感じることがあります。',
    };
  }

  // 20j. 尿素
  if (norm === '尿素' || norm === 'urea') {
    return {
      ...base,
      nameEn: 'Urea',
      category: 'moisturizer',
      riskLevel: 'low_caution',
      reasonJa: '肌の天然保湿因子（NMF）にも含まれる保湿成分です。濃度が高いと、硬くなった角質をやわらげる働きもあります。',
      sensitiveSkinAdviceJa: '肌荒れ中や傷のある肌では、しみることがあります。',
    };
  }

  // 21. 植物エキス・発酵液
  if (
    norm.includes('エキス') ||
    norm.includes('発酵') ||
    // 酵母・乳酸菌の培養液（ヒト幹細胞の培養液などは植物・発酵由来ではないので含めない）
    /(サッカロミセス|酵母|乳酸桿菌|ラクトバチルス|ビフィズス菌).*培養/.test(norm) ||
    // 柑橘・トウガラシの果汁は除く（成分DBの citrus_juice・capsicum が評価する）。ほかの植物の液汁・葉汁・樹液はこのルールで
    (/(果汁|液汁|葉汁|樹液)\d?$/.test(norm) &&
      !/(レモン|ライム|ユズ|オレンジ|グレープフルーツ|ベルガモット|マンダリン|ミカン|カボス|スダチ|シークワーサー|シークヮーサー|トウガラシ)果汁\d?$/.test(norm)) ||
    norm.includes('タンニン') ||
    norm.includes('extract') ||
    norm.includes('filtrate') ||
    /추출물|발효|여과물/.test(norm)
  ) {
    return {
      ...base,
      nameEn: 'Botanical Extract / Ferment',
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: '保湿や肌を整える目的で配合される、植物・発酵由来の成分です。',
      sensitiveSkinAdviceJa: '天然由来成分ですが、植物固有の成分に対して稀にアレルギー反応を起こす体質の方もいます。初めて使う際は、腕の内側などで試してから使うことをおすすめします。',
    };
  }

  // 21b. ブトキシエタノール（溶剤）。名前に「エタノール」とあるが、アルコールのエタノールではない
  if (/^(2)?(ブトキシエタノール|butoxyethanol)$/.test(norm)) {
    return {
      ...base,
      nameEn: 'Butoxyethanol (Solvent)',
      category: 'other',
      riskLevel: 'unknown',
      reasonJa: '染毛剤やネイル製品などに使われる溶剤です。名前に「エタノール」とありますが、アルコールのエタノールとは別の成分です。刺激性は評価できていません。',
      sensitiveSkinAdviceJa: '刺激性を判断できないため、気になる場合は、腕の内側などの目立たない部分で試してから使用してください。',
    };
  }

  // 21c. ほかのルールに当たらない表示指定成分（告示第332号）。「未評価」のままだと、総合判定が「刺激成分は見当たらない」になっていた
  if (findDesignatedEntry(norm)) {
    return {
      ...base,
      nameEn: DESIGNATED_RATING_NAME,
      category: 'other',
      riskLevel: 'low_caution',
      reasonJa: 'アレルギーなどの皮膚障害を起こすおそれのある製品を避けられるよう、医薬部外品で名前の表示が義務付けられている成分（表示指定成分）です。刺激の強さは、成分ごとには評価できていません。',
      sensitiveSkinAdviceJa: 'この成分で肌に合わなかったことがある場合は、避ける目安にしてください。',
    };
  }

  // 22. 一般フォールバック：どのルールにも該当しない成分は「未評価」とし、安全とは断定しない
  return {
    ...base,
    // 英語名も分からないので、表記をそのまま使う（withCallerSpelling）
    nameEn: undefined,
    category: 'other',
    riskLevel: 'unknown',
    reasonJa: 'この成分はコスメ探偵の成分データに登録がなく、刺激性を評価できていません。',
    sensitiveSkinAdviceJa: '刺激性や肌との相性を判断できないため、気になる場合は「AIでさらに詳しく調べる」で確認するか、腕の内側などの目立たない部分で試してから使用してください。',
  };
}
