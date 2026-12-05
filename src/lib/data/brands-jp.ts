/**
 * 日本で売られている主なコスメブランド（入力途中の候補で、ブランドから製品を絞り込むため）
 * docs/walkthroughs/2026-10-15-brand-typeahead.md
 * - アプリが書いた一覧。ブランド名は事実なので、JCIA・cosmetic-info.jp などの一覧は写していない
 * - kana: 名前と読みが違うとき（漢字・英字のブランド）の読み。ひらがな・カタカナどちらでもよい（照合で同じになる）
 * - aliases: 英字表記・別の書き方。製品の brand 欄にこれらのどれかがあれば、そのブランドの製品とみなす
 * - maker: 会社名でもあるブランド。brand 欄が「花王 / キュレル」なら、表示はブランドの「キュレル」にする
 * - kanaWholeWord: 読みが普通の語の頭でもある（「スリー」→「スリーピング」）。文章・brand 欄の中の読みは、後ろにカタカナが
 *   続かないときだけ当てる。入力途中の候補（読みで始まるブランド）は今までどおり
 * - 載っていないブランドも、調べた製品のブランド名から候補に出る（src/lib/services/brand-suggest.ts）
 */

export interface BrandEntry {
  name: string;
  kana?: string;
  aliases?: string[];
  maker?: true;
  kanaWholeWord?: true;
}

export const BRANDS_JP: BrandEntry[] = [
  // 資生堂
  { name: '資生堂', kana: 'しせいどう', aliases: ['SHISEIDO'], maker: true },
  { name: 'エリクシール', aliases: ['ELIXIR'] },
  { name: 'アネッサ', aliases: ['ANESSA'] },
  { name: 'dプログラム', kana: 'ディープログラム', aliases: ['d program'] },
  { name: 'HAKU', kana: 'ハク' },
  { name: 'マキアージュ', aliases: ['MAQuillAGE'] },
  { name: 'インテグレート', aliases: ['INTEGRATE'] },
  { name: 'アクアレーベル', aliases: ['AQUALABEL'] },
  { name: 'クレ・ド・ポー ボーテ', aliases: ['Clé de Peau Beauté', 'クレドポーボーテ'] },
  { name: 'イプサ', aliases: ['IPSA'] },
  { name: 'ベネフィーク', aliases: ['BENEFIQUE'] },
  { name: '専科', kana: 'せんか', aliases: ['SENKA'] },
  { name: 'イハダ', aliases: ['IHADA'] },
  // 花王・カネボウ
  { name: '花王', kana: 'かおう', aliases: ['Kao'], maker: true },
  { name: 'キュレル', aliases: ['Curel', 'Curél'] },
  { name: 'ビオレ', aliases: ['Biore', 'Bioré'] },
  { name: 'ソフィーナ', aliases: ['SOFINA'] },
  { name: 'エスト', aliases: ['est'] },
  { name: 'ニベア', aliases: ['NIVEA'] }, // バイヤスドルフのブランド。日本ではニベア花王が販売
  // ユニリーバのブランド。brand 欄が会社名（「ユニリーバ・ジャパン・CM」）でも、商品名のヴァセリンを出す
  { name: 'ヴァセリン', aliases: ['Vaseline', 'バセリン'] },
  { name: 'ユニリーバ', aliases: ['Unilever', 'ユニリーバ・ジャパン', 'ユニリーバ・ジャパン・CM'], maker: true },
  // 「肌をうるおす保湿」「M mark」などのシリーズを出している会社。お店の商品名の後ろに書かれることが多い
  { name: '松山油脂', kana: 'まつやまゆし' },
  { name: 'カネボウ', aliases: ['KANEBO'], maker: true },
  { name: 'ルナソル', aliases: ['LUNASOL'] },
  { name: 'ケイト', aliases: ['KATE'] },
  { name: 'コフレドール', aliases: ['COFFRET D\'OR'] },
  { name: 'フリープラス', aliases: ['freeplus'] },
  { name: 'スック', aliases: ['SUQQU'] },
  { name: 'スイサイ', aliases: ['suisai'] },
  { name: 'デュウ', aliases: ['DEW'] },
  { name: 'アリィー', aliases: ['ALLIE'] },
  { name: 'エビータ', aliases: ['EVITA'] },
  // コーセー
  { name: 'コーセー', aliases: ['KOSE', 'KOSÉ'], maker: true },
  { name: '雪肌精', kana: 'せっきせい', aliases: ['SEKKISEI'] },
  { name: 'コスメデコルテ', aliases: ['COSME DECORTE'] },
  { name: 'ジルスチュアート', aliases: ['JILL STUART'] },
  { name: 'エスプリーク', aliases: ['ESPRIQUE'] },
  { name: 'ヴィセ', aliases: ['Visee', 'Visée'] },
  { name: 'ファシオ', aliases: ['FASIO'] },
  { name: '米肌', kana: 'まいはだ', aliases: ['MAIHADA'] },
  { name: 'ONE BY KOSE', kana: 'ワンバイコーセー' },
  { name: 'クリアターン', aliases: ['Clear Turn'] },
  { name: 'ソフティモ', aliases: ['softymo'] },
  { name: 'アディクション', aliases: ['ADDICTION'] },
  { name: 'カルテHD', kana: 'カルテエイチディー', aliases: ['Carté HD'] },
  // ポーラ・オルビス
  { name: 'ポーラ', aliases: ['POLA'], maker: true },
  { name: 'オルビス', aliases: ['ORBIS'] },
  { name: 'ディセンシア', aliases: ['DECENCIA'] },
  // 「スリーピングパック」「スリーブ」を THREE の製品にしない
  { name: 'THREE', kana: 'スリー', kanaWholeWord: true },
  // ロート製薬
  { name: 'ロート製薬', kana: 'ろーとせいやく', aliases: ['ROHTO', 'ロート'], maker: true },
  { name: '肌ラボ', kana: 'はだらぼ', aliases: ['Hada Labo', 'ハダラボ'] },
  { name: 'メラノCC', kana: 'めらのしーしー', aliases: ['Melano CC'] },
  { name: 'オバジ', aliases: ['Obagi'] },
  { name: 'エピステーム', aliases: ['EPISTEME'] },
  { name: 'スキンアクア', aliases: ['SKIN AQUA'] },
  { name: 'メンソレータム', aliases: ['Mentholatum'] },
  // マンダム・常盤薬品・第一三共ヘルスケア・持田ヘルスケア・小林製薬・ライオン・富士フイルムほか
  { name: 'ビフェスタ', aliases: ['Bifesta'] },
  { name: 'ギャツビー', aliases: ['GATSBY'] },
  { name: 'ルシード', aliases: ['LUCIDO'] },
  { name: 'ノブ', aliases: ['NOV'] },
  { name: 'エクセル', aliases: ['excel'] },
  { name: 'なめらか本舗', kana: 'なめらかほんぽ' },
  { name: 'ミノン', aliases: ['MINON'] },
  { name: 'トランシーノ', aliases: ['TRANSINO'] },
  { name: 'コラージュ', aliases: ['Collage'] },
  { name: 'ケシミン', aliases: ['Keshimin'] },
  { name: 'ハダカラ', aliases: ['hadakara'] },
  { name: 'ペア', aliases: ['PAIR'] },
  { name: 'カウブランド', aliases: ['COW BRAND', '牛乳石鹸'] },
  { name: 'アスタリフト', aliases: ['ASTALIFT'] },
  { name: '肌美精', kana: 'はだびせい' },
  { name: '毛穴撫子', kana: 'けあなでしこ' },
  { name: '明色', kana: 'めいしょく', aliases: ['MEISHOKU'] },
  { name: 'サボリーノ', aliases: ['Saborino'] },
  { name: 'ルルルン', aliases: ['LuLuLun'] },
  { name: 'クオリティファースト', aliases: ['QUALITY 1st', 'クオリティ1st'] },
  // 「&」は照合で無視されるので、英字の「&honey」は「honey」という一般語になる。読みと「and honey」だけで照合する
  { name: 'アンドハニー', aliases: ['and honey'] },
  { name: 'ユースキン', aliases: ['Yuskin'] },
  // ファイントゥデイ（「椿」「つばき」は素材の名前でもあるので、ブランドとして載せるのはこの書き方だけ）
  { name: 'TSUBAKI', kana: 'つばき', aliases: ['ツバキ'] },
  // 手頃なメイク・スキンケア
  { name: 'ちふれ', aliases: ['CHIFURE'] },
  { name: 'セザンヌ', aliases: ['CEZANNE'] },
  { name: 'キャンメイク', aliases: ['CANMAKE'] },
  { name: 'キスミー', aliases: ['KISSME'] },
  { name: 'ヒロインメイク', aliases: ['heroine make'] },
  { name: 'イミュ', aliases: ['imju'] },
  { name: 'デジャヴュ', aliases: ['dejavu'] },
  { name: 'オペラ', aliases: ['OPERA'] },
  { name: 'ナチュリエ', aliases: ['naturie'] },
  { name: '無印良品', kana: 'むじるしりょうひん', aliases: ['MUJI'] },
  // 無印良品の会社。brand 欄が「良品計画」の製品は、商品名の「無印良品」で無印良品の製品とわかる（2026-12-02 の live：同じ化粧水が2枚）
  { name: '良品計画', kana: 'りょうひんけいかく', aliases: ['Ryohin Keikaku'], maker: true },
  { name: 'DHC', kana: 'ディーエイチシー' },
  { name: 'ファンケル', aliases: ['FANCL'] },
  { name: 'アテニア', aliases: ['Attenir'] },
  { name: 'ドクターシーラボ', aliases: ['Dr.Ci:Labo', 'Dr.CiLabo'] },
  { name: 'ハーバー', aliases: ['HABA'] },
  { name: 'エトヴォス', aliases: ['ETVOS'] },
  { name: 'MiMC', kana: 'エムアイエムシー' },
  { name: 'ナチュラグラッセ', aliases: ['naturaglacé', 'naturaglace'] },
  { name: 'オンリーミネラル', aliases: ['ONLY MINERALS'] },
  // 楽天の名前は「【to/one】ベース ルミネッセンス トーン | …」（【】は飾りとして外れ、「ベース」がブランドの行になっていた）。
  // 読みの「トーン」は「ルミネッセンス トーン」のような普通の語なので、別名にしない
  { name: 'to/one' },
  // to/one の会社（brand 欄が「マッシュビューティーラボ / to/one」の製品。2026-12-02 の live）
  { name: 'マッシュビューティーラボ', aliases: ['MASH Beauty Lab'], maker: true },
  { name: 'SHIRO', kana: 'シロ' },
  { name: 'アクセーヌ', aliases: ['ACSEINE'] },
  { name: 'プラチナレーベル', aliases: ['Platinum Label'] }, // ドウシシャ。楽天の名前は「CICA シカ … プラチナレーベル ドウシシャ」
  { name: 'アユーラ', aliases: ['AYURA'] },
  { name: '草花木果', kana: 'そうかもっか' },
  { name: 'ノエビア', aliases: ['NOEVIR'] },
  { name: 'メナード', aliases: ['MENARD'] },
  { name: 'シーボン', aliases: ['C\'BON'] },
  { name: 'ドモホルンリンクル', aliases: ['Domohornwrinkle'] },
  { name: 'アルビオン', aliases: ['ALBION'] },
  { name: 'エレガンス', aliases: ['Elégance', 'Elegance'] },
  { name: 'RMK', kana: 'アールエムケー' },
  { name: 'シュウ ウエムラ', aliases: ['shu uemura', 'シュウウエムラ'] },
  { name: 'ポール & ジョー', aliases: ['PAUL & JOE', 'ポールアンドジョー'] },
  { name: 'アナ スイ', aliases: ['ANNA SUI', 'アナスイ'] },
  // 海外ブランド
  { name: 'SK-II', kana: 'エスケーツー', aliases: ['SK2'] },
  { name: 'ディオール', aliases: ['Dior'] },
  { name: 'シャネル', aliases: ['CHANEL'] },
  { name: 'ランコム', aliases: ['LANCOME', 'LANCÔME'] },
  { name: 'エスティ ローダー', aliases: ['Estée Lauder', 'エスティローダー'] },
  { name: 'クリニーク', aliases: ['CLINIQUE'] },
  { name: 'イヴ・サンローラン', aliases: ['Yves Saint Laurent', 'YSL', 'イヴサンローラン'] },
  { name: 'ジバンシイ', aliases: ['GIVENCHY'] },
  { name: 'ゲラン', aliases: ['GUERLAIN'] },
  { name: 'NARS', kana: 'ナーズ' },
  // 「マックスファクター」を M・A・C の製品にしない
  { name: 'M・A・C', kana: 'マック', aliases: ['MAC'], kanaWholeWord: true },
  { name: 'ボビイ ブラウン', aliases: ['BOBBI BROWN', 'ボビイブラウン'] },
  { name: 'ローラ メルシエ', aliases: ['laura mercier', 'ローラメルシエ'] },
  { name: 'ドゥ・ラ・メール', aliases: ['DE LA MER', 'La Mer', 'ドゥラメール'] },
  { name: 'キールズ', aliases: ['Kiehl\'s', 'Kiehls'] },
  { name: 'ロクシタン', aliases: ['L\'OCCITANE', 'LOCCITANE'] },
  { name: 'ジョンマスターオーガニック', aliases: ['john masters organics'] },
  { name: 'ベアミネラル', aliases: ['bareMinerals'] },
  { name: 'アベンヌ', aliases: ['Avène', 'Avene'] },
  { name: 'ラ ロッシュ ポゼ', aliases: ['La Roche-Posay', 'ラロッシュポゼ'] },
  { name: 'ビオデルマ', aliases: ['BIODERMA'] },
  { name: 'セタフィル', aliases: ['Cetaphil'] },
  { name: 'セラヴィ', aliases: ['CeraVe'] },
  { name: 'ニュートロジーナ', aliases: ['Neutrogena'] },
  { name: 'ポンズ', aliases: ['POND\'S', 'PONDS'] },
  { name: 'ダヴ', aliases: ['Dove'] },
  { name: 'メイベリン', aliases: ['MAYBELLINE', 'メイベリン ニューヨーク', 'MAYBELLINE NEW YORK'] },
  { name: 'ロレアル パリ', aliases: ['L\'Oréal Paris', 'LOREAL PARIS', 'ロレアルパリ'] },
  { name: 'レブロン', aliases: ['REVLON'] },
  // 韓国ブランド
  { name: 'イニスフリー', aliases: ['innisfree'] },
  { name: 'ラネージュ', aliases: ['LANEIGE'] },
  { name: 'ドクタージャルト', aliases: ['Dr.Jart+', 'Dr.Jart'] },
  { name: 'COSRX', kana: 'コスアールエックス' },
  { name: 'アヌア', aliases: ['Anua'] },
  { name: 'ラウンドラボ', aliases: ['ROUND LAB'] },
  { name: 'トリデン', aliases: ['Torriden'] },
  { name: 'メディヒール', aliases: ['MEDIHEAL'] },
  { name: 'ミシャ', aliases: ['MISSHA'] },
  { name: 'エチュード', aliases: ['ETUDE', 'エチュードハウス', 'ETUDE HOUSE'] },
  { name: 'rom&nd', kana: 'ロムアンド', aliases: ['romand'] },
  { name: 'クリオ', aliases: ['CLIO'] },
  { name: 'ペリペラ', aliases: ['peripera'] },
  { name: 'VT', kana: 'ブイティー', aliases: ['VT COSMETICS'] },
  { name: 'ダルバ', aliases: ['d\'Alba', 'dAlba'] },
  { name: 'マニョ', aliases: ['ma:nyo', 'manyo'] },
  { name: 'SKIN1004' },
  { name: 'ナンバーズイン', aliases: ['numbuzin'] },
  { name: 'バニラコ', aliases: ['banila co', 'BANILA CO'] },
  { name: 'イッツスキン', aliases: ['It\'s skin', 'Its skin'] },
];

/**
 * 普通の英語の語でもある書き方。検索語の語としては、一覧のブランドに読み替えない（「Morning Dew」の dew を デュウ に、
 * 「repair」の語を ペア にしない）。製品のブランド欄（「DEW」）は今までどおり一覧のブランドとして読む
 */
export const AMBIGUOUS_BRAND_SPELLINGS: readonly string[] = ['est', 'DEW', 'PAIR', 'NOV', 'excel', 'OPERA', 'THREE'];
