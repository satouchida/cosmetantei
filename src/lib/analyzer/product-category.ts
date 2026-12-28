import { Product } from '../types';

/**
 * 製品の種類（日焼け止め・化粧水 等）。代わりの商品は同じ種類からだけ選ぶ（docs/plans/alternative-recommendations.md）
 * ブラウザのカードでも使うので、サーバー専用のものは読み込まない
 */

export type AlternativeCategory = Exclude<Product['category'], 'other'>;

export const CATEGORY_LABELS_JA: Readonly<Record<AlternativeCategory, string>> = {
  cleanser: '洗顔料',
  toner: '化粧水',
  serum: '美容液',
  cream: 'クリーム',
  sunscreen: '日焼け止め',
  mask: 'パック',
  lip: 'リップ',
  foundation: 'ファンデーション',
};

/**
 * 文章・製品名に出てくる種類の言葉（先に一致したものを使う）
 * - 日焼け止め落とし・メイクリムーバーは洗顔料（日焼け止め・リップより先に見る。「リップ&アイメイクリムーバー」は洗顔料）
 * - リップが日焼け止め・クリームより先（「リップクリーム UV」はリップ）。カタカナの語の一部（フィリップ・
 *   チューリップ・クリップ）は除く（「ティントリップ」はリップ）。「唇」は「唇が荒れた」のように症状の文に出るので使わない
 * - ファンデーション（BB・CC クリームを含む）がリップ・日焼け止め・クリームより先（「クリームファンデーション」
 *   「UV ファンデ」はファンデーション）。ほかのメイク用品（下地・コンシーラー・おしろい・アイメイク等）は
 *   種類なし（スキンケアを代わりに勧めない）。下地は日焼け止めより後（「UV 下地」は日焼け止め）
 * - 日焼け止めが洗顔料より先（「クレンジング不要の日焼け止め」「洗顔料で落とせる UV ミルク」は日焼け止め）
 * - 「洗顔後の化粧水」は洗顔料ではない
 * - オールインワンはクリーム。洗顔料より後、化粧水・美容液より先（お店の名前は「オールインワンジェル 化粧水 美容液
 *   乳液」のように種類の語を並べる。「オールインワン美容液」も化粧水・美容液・クリームの代わり）
 * - スキンコンディショナーは化粧水、モイスチャライザーはクリーム（ヘア用のコンディショナーは種類なし）
 * - UV は単語のときだけ（Nuvo 等の名前の一部は除く）
 */
/** 髪・頭皮の製品の語 */
const HAIR_WORDS = /ヘア|スカルプ|頭皮/;

/**
 * フェイスパウダーの語。UV・SPF のあるパウダーもメイク用品で、日焼け止めではない（owner 2026-12-03: フェイスパウダーは1つの種類）。
 * 「パウダーバーム」「パウダーローション」のように後ろに続く語があれば、パウダーの製品ではない
 */
const FACE_POWDER = /(フェイス|ルース|プレスト|おしろい|フィニッシュ|フィニッシング)パウダー|おしろい|白粉|(?<![a-z])uv\S{0,8}パウダー(?![ァ-ヴー])|(日焼け止め|サンスクリーン)パウダー(?![ァ-ヴー])/i;

const CATEGORY_WORDS: readonly [RegExp, AlternativeCategory | 'makeup'][] = [
  [/日焼け止め落とし|(?<![a-z])uv(クレンジング|リムーバー)|メイク(アップ)?リムーバー/i, 'cleanser'],
  // ファンデを「落とす」洗浄料（「ファンデまで落とせるクレンジング」）はファンデーションではない
  [/(ファンデ|メイク)\S{0,6}(落と|オフ)/i, 'cleanser'],
  // 髪・頭皮の製品は種類なし（「ヘアミルク」を乳液、「スカルプクレンジング」を洗顔料にしない）
  [HAIR_WORDS, 'makeup'],
  [/(?<![ァ-ヴー])リップ|ティントリップ|マットリップ|口紅|\blips?\b/i, 'lip'],
  [/ファンデ|(?<![a-z])(bb|cc) ?(クリーム|cream)|\bfoundation\b/i, 'foundation'],
  [
    new RegExp(String.raw`コンシーラー|${FACE_POWDER.source}|チーク|アイシャドウ|アイシャドー|マスカラ|アイライナー|アイブロウ|ハイライター|\b(concealer|mascara|eyeliner|eyeshadow|blush)\b`, 'i'),
    'makeup',
  ],
  [/日焼け止め|サンスクリーン|sunscreen|(?<![a-z])uv(?![a-z])/i, 'sunscreen'],
  [/化粧下地|メイク下地|メイクアップベース|コントロールカラー|\bprimer\b/i, 'makeup'],
  [/洗顔(?!後)|クレンジング(?!後)|メイク落とし|ボディソープ|ボディウォッシュ|ボディシャンプー|\bcleanser\b/i, 'cleanser'],
  [/オールインワン/, 'cream'],
  [/化粧水|ローション|トナー|スキンコンディショナー|\btoner\b/i, 'toner'],
  [/美容液|セラム|エッセンス|\bserum\b/i, 'serum'],
  [/クリーム|乳液|ミルク|保湿ジェル|モイスチャライザー/, 'cream'],
  [/パック|シートマスク/, 'mask'],
];

/** 種類の語。メイク用品（ファンデーションを除く）は 'makeup' */
function kindFromText(text: string): AlternativeCategory | 'makeup' | undefined {
  const t = text.normalize('NFKC');
  return CATEGORY_WORDS.find(([pattern]) => pattern.test(t))?.[1];
}

/** 名前がメイク用品・髪の物（チーク・コンシーラー・下地・スカルプ等。代わりの商品の種類には無い） */
export function isMakeupName(name: string): boolean {
  return kindFromText(name) === 'makeup';
}

/** メイク用品・髪の物の語だけをまとめた正規表現（1語ずつ見るとき、種類の語の一覧を毎回すべて回さない） */
const MAKEUP_WORDS = new RegExp(
  CATEGORY_WORDS.filter(([, kind]) => kind === 'makeup')
    .map(([pattern]) => pattern.source)
    .join('|'),
  'i'
);

/**
 * 名前の中のメイク用品の語（「マシュマロフィニッシュパウダー」→「フィニッシュパウダー」、「化粧下地」）。代わりの商品探しで、
 * アプリの種類に無いメイク用品を、文章で頼まれた種類の語と同じに探すのに使う（docs/plans/makeup-and-saved-kinds.md「Step 4」）。無ければ undefined
 */
export function makeupWordIn(name: string): string | undefined {
  const n = name.normalize('NFKC');
  // 髪の物（「ヘアミルク」）はメイク用品の語で探さない（「ヘア」を種類の語にしない）
  if (HAIR_WORDS.test(n)) return undefined;
  const word = MAKEUP_WORDS.exec(n)?.[0];
  if (!word) return undefined;
  // フェイスパウダーはどれも1つの種類で探す（「フィニッシュパウダー」「UVパウダー」→ フェイスパウダー）
  if (FACE_POWDER.test(word)) return 'フェイスパウダー';
  // お店の検索・種類の判定は日本語の語で（「Silk Primer」→ 化粧下地）
  return /^primer$/i.test(word) ? '化粧下地' : word.toLowerCase();
}

/** 化粧下地を言う語（「化粧下地」「下地」「メイクアップベース」「コントロールカラー」「プライマー」） */
export function isPrimerWord(word: string): boolean {
  return /下地|メイクアップベース|コントロールカラー|プライマー|\bprimer\b/i.test(word.normalize('NFKC'));
}

/** メイク用品・髪の物の語を含むか（「フェイスパウダー」「チーク」）。ほかの種類の語かは見ない */
export function hasMakeupWord(word: string): boolean {
  return MAKEUP_WORDS.test(word.normalize('NFKC'));
}

/**
 * 文章にある種類の語の種類すべて（メイク用品・髪の物は 'makeup'）。categoryFromText は一覧の順で1つだけ選ぶので、検索用に
 * 種類の語を並べたお店の商品名（「… マスクパック セラム フェイスパック」）がほかの種類の語も含むかは、こちらで見る
 */
export function kindsInText(text: string): Set<AlternativeCategory | 'makeup'> {
  const t = text.normalize('NFKC');
  return new Set(CATEGORY_WORDS.filter(([pattern]) => pattern.test(t)).map(([, kind]) => kind));
}

export function categoryFromText(text: string): AlternativeCategory | undefined {
  const kind = kindFromText(text);
  return kind === 'makeup' ? undefined : kind;
}

export const isAlternativeCategory = (c: string): c is AlternativeCategory => Object.hasOwn(CATEGORY_LABELS_JA, c);

/**
 * 製品の種類。「その他」なら製品名から推し量る（「UV」→ 日焼け止め）。分からなければ undefined
 * 名前がリップ・ファンデーション・メイク用品なら、保存された種類より名前を使う（ページの読み取りで
 * リップクリーム・クリームファンデーションが「クリーム」になることがある）
 */
export function productCategory(product: KindSource): AlternativeCategory | undefined {
  // 成分表示の入力で利用者が選んだ種類は、名前より優先する（選ばなければ「その他」なので、名前から推し量る）
  if (product.ingredientSource === 'user_label' && isAlternativeCategory(product.category)) return product.category;
  const fromName = kindFromText(product.name);
  if (fromName === 'makeup') return undefined;
  if (fromName === 'lip' || fromName === 'foundation') return fromName;
  if (isAlternativeCategory(product.category)) return product.category;
  if (fromName) return fromName;
  // 名前にも保存した種類にも無ければ、ページに書かれた種類の語（kindText）。語ごとに読み、違う種類が混ざれば決めない
  const fromPage = onlyOne(kindTextWords(product.kindText).map(kindFromText));
  return fromPage === 'makeup' ? undefined : fromPage;
}

/** 保存した種類の語（kindText）の語 */
const kindTextWords = (kindText: string | undefined): string[] => (kindText ? kindText.split(' ').filter(Boolean) : []);

/** 値が1種類だけならそれ（「クレンジング・洗顔料」のように違う種類・下位の種類が並べば決めない） */
function onlyOne<T>(values: (T | undefined)[]): T | undefined {
  const found = new Set(values.filter((v): v is T => v !== undefined));
  return found.size === 1 ? [...found][0] : undefined;
}

/**
 * ページに書かれた種類の語（kindText）から、下位の種類。語ごとに読み、違う下位の種類が混ざれば決めない
 * （パンくずの「クレンジング・洗顔料」を、並びの順でメイク落としにしない）
 */
export function subKindFromKindText(kind: AlternativeCategory | undefined, kindText: string | undefined): SubKind | undefined {
  return onlyOne(kindTextWords(kindText).map((w) => subKindFromText(kind, w)));
}

/** 種類を読む製品の項目（kindText はページに書かれた種類の語。無い製品もある） */
export type KindSource = Pick<Product, 'category' | 'name'> & Partial<Pick<Product, 'kindText' | 'ingredientSource'>>;

/** 保存する種類の語の長さの上限 */
export const MAX_KIND_TEXT_LENGTH = 40;

/**
 * ページに書かれた種類の文（パンくず・JSON-LD の category・題名の種類）から、種類と下位の種類の語だけ
 * （「ホーム スキンケア クレンジング・メイク落とし」→「クレンジング メイク落とし」）。製品の Product.kindText にし、
 * 名前に種類の語が無い製品（「サンシビオ H2O」「リップモンスター」）の種類・下位の種類を読む（docs/plans/subkind-from-page.md）。
 * 宣伝の文は入れない。無ければ ''
 */
export function kindWords(text: string): string {
  const words = text.normalize('NFKC').split(/[\s・･/／>＞|｜,、:：]+/).filter((w) => w && w.length <= 20);
  const isKindWord = (w: string) =>
    kindFromText(w) !== undefined || Object.values(SUB_KIND_WORDS).some((list) => list?.some(([pattern]) => pattern.test(w)));
  // 上限で語の途中を切らない（切った語の頭が、別の種類の語として読まれないように）
  let out = '';
  for (const word of new Set(words.filter(isKindWord))) {
    const next = out ? `${out} ${word}` : word;
    if (next.length > MAX_KIND_TEXT_LENGTH) break;
    out = next;
  }
  return out;
}

/** いちばん多い値。どれも無い・同数で決まらなければ undefined */
export function mostCommon<T>(values: (T | undefined)[]): T | undefined {
  const counts = new Map<T, number>();
  for (const v of values) if (v !== undefined) counts.set(v, (counts.get(v) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length > 1 && ranked[0][1] === ranked[1][1]) return undefined;
  return ranked[0]?.[0];
}

/** 製品に多い種類（比較の肌荒れしたコスメ等）。どれも分からない・同数で決まらなければ undefined */
export function mostCommonCategory(products: KindSource[]): AlternativeCategory | undefined {
  return mostCommon(products.map(productCategory));
}

/**
 * 代わりの商品探しの、種類の中の分け方（docs/plans/alternative-search-improvements.md「Path 1」）。
 * Product.category は変えず、名前の語から読む（クレンジングオイルに洗顔料を、リップクリームに口紅を出さないため）
 */
export type SubKind =
  | 'makeup_remover'
  | 'face_wash'
  | 'body_wash'
  | 'all_in_one'
  | 'hand'
  | 'body'
  | 'eye'
  | 'milk'
  | 'gel'
  | 'face_cream'
  | 'base'
  | 'face'
  | 'lip_scrub'
  | 'lip_care'
  | 'lip_color'
  | 'sheet'
  | 'wash_off'
  | 'body_lotion'
  | 'wipe_off'
  | 'cushion'
  | 'bb_cc'
  | 'serum_foundation'
  | 'powder';

/**
 * からだ用の語（「ボディ用」「からだ用」「カラダ用」「体用」「全身用」「全身に」）。「からだ」「カラダ」だけは「からだにやさしい」と
 * 書くので入れない。「全身性」は使い方ではない
 */
const BODY_WORDS = 'ボディ|からだ用|カラダ用|体用|全身(?!性|にも)';
/** からだ用の語で、顔の語が無い（改行のある文章でも全体を見る。「顔・からだ用」「フェイス&ボディ」は顔にも使うので、からだ用にしない） */
export const BODY_ONLY = new RegExp(`^(?![\\s\\S]*(顔|フェイス|フェイシャル))[\\s\\S]*(${BODY_WORDS})`);
/** 顔用の語で、からだの語が無い */
export const FACE_ONLY = new RegExp(`^(?![\\s\\S]*(${BODY_WORDS}))[\\s\\S]*(顔用|フェイス|フェイシャル)`);

/**
 * 種類ごとの、下位の種類の語（先に一致したものを使う。どれも無ければ下位の種類なし）
 * - 洗顔料：「クレンジングフォーム」「クレンジングウォッシュ」は洗顔料（泡で洗う洗顔料の名前）。その後はクレンジングの語が
 *   洗顔の語より先（「W洗顔不要のクレンジングオイル」「洗顔もできるクレンジング」はメイク落とし）。「メイクも落とせる洗顔料」は洗顔料
 * - クリーム：オールインワンが最初（「オールインワンジェル」「目元にも使えるオールインワン」）。ハンド → からだ用 → 目元 → 乳液 →
 *   ジェル → クリームの順（「ハンドクリーム」はハンド、「ボディミルク」はからだ用、「ジェル乳液」は乳液、「ジェルクリーム」は
 *   ジェル）。「目元にも」「目元まで」は目元用ではない。「ハンド&ボディ」はハンド
 * - 日焼け止め：下地（下地・トーンアップ・ベース）が最初（「トーンアップ UV 顔用」は下地）。顔とからだの両方に使うものは
 *   下位の種類なし。「ウォーターベース」は下地ではない
 * - リップ：スクラブが最初（使い方が違う）。リップケアの語が口紅の語より先（「色付きリップクリーム」「ティント リップバーム」はリップケア、「色付きリップ」は口紅）
 * - パック：シートが洗い流すものより先（「クレイ シートマスク」はシート）。「洗い流し不要」は洗い流すパックではない
 * - 化粧水：からだ用が拭き取りより先
 * - ファンデーション：形（クッション → BB・CC → パウダー）が先で、美容液は最後（「美容液クッションファンデ」はクッション、
 *   「パウダリーファンデーション 美容液成分配合」はパウダー）。美容液ファンデは形ではなく、美容液の成分を配合したファンデ
 *   なので、探すときは形にかかわらず名前の美容液・セラムで見る（candidateSubKind）。リキッド・クリームの語は下位の種類にしない
 */
/** 美容液ファンデの語（美容液の成分を配合したファンデーション。「美容液ファンデーション」「美容液成分配合」「セラムファンデ」） */
const SERUM_FOUNDATION = /美容液|セラム|\bserum\b/i;

const SUB_KIND_WORDS: Partial<Record<AlternativeCategory, readonly [RegExp, SubKind][]>> = {
  cleanser: [
    // からだを洗うものが最初（「ボディソープ 泡」を洗顔料にしない）
    [/ボディソープ|ボディウォッシュ|ボディシャンプー/, 'body_wash'],
    [/クレンジング(フォーム|ウォッシュ)/, 'face_wash'],
    [/クレンジング|メイク落とし|リムーバー|日焼け止め落とし/, 'makeup_remover'],
    [/洗顔|ウォッシュ|フォーム|石けん|石鹸/, 'face_wash'],
  ],
  cream: [
    [/オールインワン/, 'all_in_one'],
    [/ハンド(?!メイド)/, 'hand'],
    [BODY_ONLY, 'body'],
    [/アイクリーム|アイジェル|目元(?!にも|まで)|目もと(?!にも|まで)/, 'eye'],
    [/乳液|ミルク|エマルジョン|エマルション/, 'milk'],
    [/ジェル|ゲル/, 'gel'],
    // 顔用のバーム（「パウダーバーム」）もクリーム（リップバーム・クレンジングバームは別の種類なので、ここに来ない）
    [/クリーム|バーム/, 'face_cream'],
  ],
  sunscreen: [
    // 「ハンドクリーム UV」は日焼け止めに分かれるが、顔の日焼け止めの代わりにしない
    [/ハンド(?!メイド)/, 'hand'],
    // 英字の名前の「Base」「Primer」も下地（「Uv Ultra Fit Base N」。「water base」は下地ではない。docs/plans/makeup-and-saved-kinds.md「Step 2」）
    [/下地|トーンアップ|(?<!ウォーター|ウオーター)ベース|(?<!water[\s-]?)\bbase\b|\bprimer\b/i, 'base'],
    [BODY_ONLY, 'body'],
    [FACE_ONLY, 'face'],
  ],
  lip: [
    // 角質を落とす物。塗ったままにするリップクリームの代わりにしない（「リップバーム スクラブ」もスクラブ。「ノンスクラブ」は違う）
    [/(?<!ノン)スクラブ(?!不使用|フリー|なし)|\bscrub\b/i, 'lip_scrub'],
    [/リップクリーム|リップバーム|薬用リップ|リップケア|リップトリートメント|リップエッセンス|リップ美容液|リップセラム/, 'lip_care'],
    [/口紅|ルージュ|ティント|グロス|リップカラー|リップスティック|リップライナー|リップペンシル|マットリップ|色付き|色つき/, 'lip_color'],
  ],
  mask: [
    [/シート|枚入り|\d+枚/, 'sheet'],
    [/洗い流す|洗い流し(?!不要)|ウォッシュオフ|クレイ|泥|ピールオフ/, 'wash_off'],
  ],
  foundation: [
    [/クッション|cushion/i, 'cushion'],
    [/(?<![a-z])(bb|cc) ?(クリーム|cream)/i, 'bb_cc'],
    // 「パウダーインリキッド」はパウダーではない
    [/パウダー(?!イン)|パウダリー|プレスト|\bpowder\b/i, 'powder'],
    [SERUM_FOUNDATION, 'serum_foundation'],
  ],
  toner: [
    [/ハンド(?!メイド)/, 'hand'],
    [BODY_ONLY, 'body_lotion'],
    // 「拭き取り不要」は拭き取り化粧水ではない（洗い流すパックの「洗い流し不要」と同じ）
    [/(?:拭き取り|拭きとり|ふきとり|ふき取り)(?!不要|いらず|なし)/, 'wipe_off'],
  ],
};

/**
 * 下位の種類の名前（返答・Web の検索語で、探している物を言う。「クレンジング」を「洗顔料」、「乳液」を「クリーム」と言わない）。
 * 無い下位の種類は種類の名前（kindLabel）
 */
const SUB_KIND_LABELS_JA: Partial<Record<AlternativeCategory, Partial<Record<SubKind, string>>>> = {
  cleanser: { makeup_remover: 'クレンジング', face_wash: '洗顔料', body_wash: 'ボディソープ' },
  cream: {
    all_in_one: 'オールインワン',
    hand: 'ハンドクリーム',
    body: 'ボディクリーム',
    eye: 'アイクリーム',
    milk: '乳液',
    gel: '保湿ジェル',
  },
  sunscreen: { hand: 'ハンド用日焼け止め', base: '日焼け止め下地', body: 'ボディ用日焼け止め', face: '顔用日焼け止め' },
  lip: { lip_scrub: 'リップスクラブ', lip_care: 'リップクリーム', lip_color: '口紅' },
  mask: { sheet: 'シートマスク', wash_off: '洗い流すパック' },
  toner: { hand: 'ハンドローション', body_lotion: 'ボディローション', wipe_off: '拭き取り化粧水' },
  foundation: {
    cushion: 'クッションファンデーション',
    bb_cc: 'BB・CCクリーム',
    serum_foundation: '美容液ファンデーション',
    powder: 'パウダーファンデーション',
  },
};

/**
 * 種類・下位の種類の語を消すための、g 付きの写し。長い語を切らない順：「ファンデーション」（「ファンデ」で消すと「ーション」が
 * 残る）、種類の語（「シートマスク」を下位の種類の「シート」で切らない）、下位の種類の語。文頭から読む BODY_ONLY・FACE_ONLY は、
 * 語の前の名前まで消すので入れない（からだ・顔の語は使う側で消す）
 */
const KIND_WORD_PATTERNS: readonly RegExp[] = [
  /ファンデーション/,
  ...CATEGORY_WORDS.map(([pattern]) => pattern),
  ...Object.values(SUB_KIND_WORDS).flatMap((words) => words.map(([pattern]) => pattern)),
]
  .filter((pattern) => !pattern.source.startsWith('^'))
  .map((pattern) => new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`));

/** 文章（NFKC）から種類・下位の種類の語を空白に置き換える（種類で探す依頼に、商品名らしい語が残るかを見るため） */
export function withoutKindWords(text: string): string {
  return KIND_WORD_PATTERNS.reduce((rest, pattern) => rest.replace(pattern, ' '), text);
}

/** 探している物の名前（下位の種類があればその名前、無ければ種類の名前） */
export function kindLabel(kind: AlternativeCategory, subKind: SubKind | undefined): string {
  return (subKind && SUB_KIND_LABELS_JA[kind]?.[subKind]) || CATEGORY_LABELS_JA[kind];
}

/** 種類の中の、下位の種類（名前・文章から）。種類が無い・語が無ければ undefined */
export function subKindFromText(kind: AlternativeCategory | undefined, text: string): SubKind | undefined {
  if (!kind) return undefined;
  const t = text.normalize('NFKC');
  return SUB_KIND_WORDS[kind]?.find(([pattern]) => pattern.test(t))?.[1];
}

/**
 * 候補の下位の種類を、探している下位の種類と比べるために名前から読む（subKindFit に渡す）。ほとんどは subKindFromText と同じ。
 * 美容液ファンデは形ではなく配合なので、美容液ファンデを探しているときは、名前に美容液・セラムがあれば形にかかわらず
 * 美容液ファンデ（「パウダリーファンデーション 美容液成分配合」「美容液クッションファンデ」も美容液ファンデ）
 */
export function candidateSubKind(wanted: SubKind | undefined, kind: AlternativeCategory | undefined, name: string): SubKind | undefined {
  if (wanted === 'serum_foundation' && kind === 'foundation' && SERUM_FOUNDATION.test(name.normalize('NFKC'))) return wanted;
  return subKindFromText(kind, name);
}

/** 製品の下位の種類（productCategory の種類の中で、名前から） */
export function productSubKind(product: KindSource): SubKind | undefined {
  const kind = productCategory(product);
  // 名前に下位の種類の語が無ければ、ページに書かれた種類の語（「サンシビオ H2O」のページの「クレンジング」）
  return subKindFromText(kind, product.name) ?? subKindFromKindText(kind, product.kindText);
}

/**
 * 肌荒れしたコスメのうち、その種類の製品の半分より多くが同じ下位の種類なら、それ。名前に下位の種類が無い製品も数に入れる
 * （顔のクリーム2つとハンドクリーム1つで、ハンドクリームだけを探さない）
 */
export function mostCommonSubKind(
  products: KindSource[],
  kind: AlternativeCategory | undefined
): SubKind | undefined {
  const subKinds = products.filter((p) => kind && productCategory(p) === kind).map(productSubKind);
  const top = mostCommon(subKinds);
  return top && subKinds.filter((s) => s === top).length * 2 > subKinds.length ? top : undefined;
}

/**
 * 同じ下位の種類の候補しか代わりにならないもの（顔の製品はハンド・からだ・目元・口紅・メイク落とし・洗顔料・ボディソープ・ボディローション・
 * 拭き取り化粧水の代わりにならず、その逆も同じ）。分析した製品がこれなら、名前に下位の種類が無い候補も外す。
 * 拭き取り化粧水はコットンで拭いて汚れを落とす物なので、ふつうの化粧水とは使い方が違う（2026-11-21。ふつうの化粧水を
 * 「拭き取り化粧水」として出していた）
 */
const STRICT_SUB_KINDS: ReadonlySet<SubKind> = new Set([
  'hand',
  'body',
  'eye',
  'lip_scrub',
  'lip_color',
  'makeup_remover',
  'face_wash',
  'body_wash',
  'body_lotion',
  'wipe_off',
  // ファンデーションは形が違うと使い方も仕上がりも違う（「美容液ファンデ」にパウダーを出さない）
  'cushion',
  'bb_cc',
  'serum_foundation',
  'powder',
]);
/** 分析した製品に下位の種類が無いとき（顔のクリーム等として扱う）に外す、候補の下位の種類 */
const NOT_FOR_UNSAID: ReadonlySet<SubKind> = new Set(['hand', 'body', 'eye', 'lip_scrub', 'lip_color', 'makeup_remover', 'body_wash', 'body_lotion', 'wipe_off']);

/**
 * 候補の下位の種類が、分析した製品に合うか。same: 同じ（先に並べる）/ unsaid: 名前で分からない・どちらでもよい（後に並べる）/
 * other: 別の下位の種類（外す）。分析した製品にも候補にも下位の種類が無ければ unsaid（今までどおり）
 * 洗浄料は、名前に洗顔料・メイク落とし・ボディソープのどれかを書いた候補だけ（オーナーの判断 2026-11-18。何を洗うものか
 * 分からない候補は出さない）。分析した製品の名前に無ければ、洗顔料の候補だけ
 */
export function subKindFit(
  wanted: SubKind | undefined,
  candidate: SubKind | undefined,
  kind?: Product['category']
): 'same' | 'unsaid' | 'other' {
  if (kind === 'cleanser' && !candidate) return 'other';
  if (!wanted) return candidate && NOT_FOR_UNSAID.has(candidate) ? 'other' : 'unsaid';
  if (candidate === wanted) return 'same';
  if (candidate) return 'other';
  return STRICT_SUB_KINDS.has(wanted) ? 'other' : 'unsaid';
}
