/**
 * 成分名の正規化（全角英数を半角に、小文字化、空白・ハイフン・中点・スラッシュ・括弧の除去）。
 * 成分DBとの照合（ingredient-match）・ルールの解説（ingredient-rules）・化粧品基準（jp-standards）で同じものを使う
 */
/**
 * 小麦由来であることの注記（「グリセリン（小麦由来）」）。厚生労働省の2011年の通知
 * （薬食審査発0909第1号）で、成分名のあとにカッコ書きで付ける。成分名の照合では除く
 */
export const WHEAT_ORIGIN_NOTE = /[(（]\s*(?:小麦|コムギ|こむぎ)\s*(?:に)?由来(?:成分)?\s*[)）]/;
const WHEAT_ORIGIN_NOTE_ALL = new RegExp(WHEAT_ORIGIN_NOTE.source, 'g');

/** 小麦由来の成分か（注記がある、または名前に小麦・コムギ・wheat が入る。buckwheat はソバ） */
export function isWheatDerivedName(raw: string): boolean {
  if (WHEAT_ORIGIN_NOTE.test(raw)) return true;
  const n = raw.normalize('NFKC').toLowerCase();
  return /コムギ|小麦|トリティカム|triticum/.test(n) || /(?<!buck)wheat/.test(n.replace(/\s+/g, ''));
}

/**
 * 成分表示の1項目に並んで入っている名前の区切り（「イソドデカン、マイカ」「〜共重合体/イソヘキサデカン/ポリソルベート80」「ポリブテン・マイカ」）。
 * 数字の前のカンマは名前の一部（「1,2-ヘキサンジオール」）
 */
export const LISTED_NAME_SEPARATOR = /[/／、・･]|[,，](?![\d０-９])/;

export function normalizeIngredientName(name: string): string {
  if (!name) return '';
  // 全角英数（ＢＧ・ＤＰＧ など、Web ページの成分表示に多い）を半角にそろえる
  return name
    .normalize('NFKC')
    .replace(WHEAT_ORIGIN_NOTE_ALL, '')
    .trim()
    .toLowerCase()
    .replace(/[\(\)（）]/g, '')
    // ハイフンの仲間（‐ ‑ ‒ – — ― −）も区切りとして外す。「ー」（長音）は名前の一部なので残す
    .replace(/[\s\-_・/\u2010-\u2015\u2212]/g, '');
}

/**
 * よく使われる基剤と主な刺激成分の、英語（INCI）・韓国語の名前 → 日本語の表示名。海外のコスメと日本のコスメで、同じ成分を
 * 同じ成分として比べるため（写真の読み取りでは Gemini が日本語にするが、貼り付けた成分表示はそのまま届く）。
 * 名前の全体が一致するときだけ使う。一般に知られた名前だけを手で書いたもので、JCIA の名称リストからは写さない。
 * 香料・アルコールの行を変えたら、保存した印を付け直すため FREE_OF_FORMAT（analyzer/free-of.ts）を上げる
 */
const CROSS_LANGUAGE_NAMES: readonly (readonly [nameJa: string, foreignNames: readonly string[]])[] = [
  ['水', ['Water', 'Aqua', 'Purified Water', 'Water (Aqua)', 'Aqua (Water)', 'Water/Aqua/Eau', 'Aqua/Water/Eau', '정제수', '물']],
  ['グリセリン', ['Glycerin', 'Glycerine', 'Glycerol', '글리세린', '글리세롤']],
  ['BG', ['Butylene Glycol', '1,3-Butylene Glycol', '부틸렌글라이콜', '부틸렌글리콜', '1,3-부틸렌글라이콜', '1,3-부틸렌글리콜']],
  ['1,2-ヘキサンジオール', ['1,2-Hexanediol', '1,2-헥산다이올', '1,2-헥산디올']],
  ['ジメチコン', ['Dimethicone', '다이메티콘', '디메티콘', '디메치콘']],
  ['カルボマー', ['Carbomer', '카보머']],
  ['キサンタンガム', ['Xanthan Gum', '잔탄검']],
  ['トコフェロール', ['Tocopherol', '토코페롤']],
  ['クエン酸', ['Citric Acid', '시트릭애씨드', '시트릭애시드', '구연산']],
  ['トレハロース', ['Trehalose', '트레할로스', '트레할로오스']],
  ['ナイアシンアミド', ['Niacinamide', '나이아신아마이드', '니아신아마이드']],
  ['変性アルコール', ['Alcohol Denat', 'Alcohol Denat.', 'Denatured Alcohol', '변성알코올']],
  ['エタノール', ['Ethanol', '에탄올', '알코올', '에틸알코올', '에칠알코올']],
  ['イソプロパノール', ['Isopropyl Alcohol', 'Isopropanol', '아이소프로필알코올', '이소프로필알코올']],
  ['香料', ['Fragrance', 'Parfum', 'Fragrance (Parfum)', 'Parfum (Fragrance)', '향료']],
  ['リモネン', ['Limonene', '리모넨']],
  ['リナロール', ['Linalool', '리날룰', '리날로올']],
  ['フェノキシエタノール', ['Phenoxyethanol', '페녹시에탄올']],
];
const JAPANESE_NAME_OF = new Map(
  CROSS_LANGUAGE_NAMES.flatMap(([nameJa, foreignNames]) =>
    foreignNames.map((name) => [normalizeIngredientName(name), normalizeIngredientName(nameJa)] as const)
  )
);

/** 名前の後ろの括弧書き（「정제수(Water)」「변성알코올(5%)」）と、配合量（「Niacinamide 4%」「20,000ppm」） */
const TRAILING_NOTE = /\([^()]*\)$/;
const TRAILING_AMOUNT = /[\d.,]{1,10} ?(?:%|ppm|ppb)$/i;
/** これより長い名前は、注記を除いて引き直さない（表の名前はどれも短い） */
const MAX_ANNOTATED_LENGTH = 80;

/**
 * 成分を比べるための名前。normalizeIngredientName した名前で、上の表にある英語・韓国語の名前は日本語の表示名にそろえる。
 * 成分名にだけ使う（商品名・文章の正規化は normalizeIngredientName のまま）
 */
export function ingredientMatchKey(name: string): string {
  const norm = normalizeIngredientName(name);
  const exact = JAPANESE_NAME_OF.get(norm);
  if (exact || name.length > MAX_ANNOTATED_LENGTH) return exact ?? norm;
  // 注記を除いた名前が表にあるときだけ、その成分とする
  const bare = name.normalize('NFKC').trim().replace(TRAILING_NOTE, '').trim().replace(TRAILING_AMOUNT, '');
  return JAPANESE_NAME_OF.get(normalizeIngredientName(bare)) ?? norm;
}

/**
 * 成分名と簡略名（「ポリオキシエチレン〜ナトリウム」と「POE〜Na」）を同じ形にそろえる。完全一致の照合だけに使う。
 * 日本化粧品工業連合会「医薬部外品簡略名作成ガイドライン」(2006) の略号（1.）・元素記号（2.）・漢数字（8-1）・
 * 天然の L 体の「L-」の省略（7-6）による。成分名の一覧（名称リスト）は使わない
 */
const ABBREVIATIONS: [RegExp, string][] = [
  [/ポリオキシエチレン/g, 'poe'],
  [/ポリオキシプロピレン/g, 'pop'],
  [/ポリエチレングリコール/g, 'peg'],
  [/ポリプロピレングリコール/g, 'ppg'],
  [/ジプロピレングリコール/g, 'dpg'],
  [/1,3ブチレングリコール/g, 'bg'],
  [/プロピレングリコール/g, 'pg'],
  [/トリエタノールアミン/g, 'tea'],
  [/ジエタノールアミン/g, 'dea'],
  [/モノエタノールアミン/g, 'mea'],
  [/エチレンジアミンテトラ酢酸/g, 'edta'],
  [/ピロリドンカルボン酸/g, 'pca'],
  [/ジメチルポリシロキサン/g, 'ジメチコン'],
];
const ELEMENTS: [string, string][] = [
  ['リチウム', 'li'],
  ['ナトリウム', 'na'],
  ['カリウム', 'k'],
  ['マグネシウム', 'mg'],
  ['カルシウム', 'ca'],
  ['バリウム', 'ba'],
  ['ジルコニウム', 'zr'],
  ['アルミニウム', 'al'],
  ['亜鉛', 'zn'],
  ['チタン', 'ti'],
  ['クロム', 'cr'],
  ['ビスマス', 'bi'],
  ['コバルト', 'co'],
];
const MULTIPLIERS: Record<string, string> = { モノ: '', ジ: '2', 二: '2', トリ: '3', 三: '3', テトラ: '4', 四: '4' };
const ELEMENT_PATTERN = new RegExp(
  `(モノ|ジ|二|トリ|三|テトラ|四)?(${ELEMENTS.map(([name]) => name).join('|')})`,
  'g'
);
const ELEMENT_SYMBOLS = new Map(ELEMENTS);

export function abbreviateIngredientName(norm: string): string {
  let s = norm.replace(/^l(?=[ァ-ヶ])/, '');
  for (const [pattern, abbr] of ABBREVIATIONS) s = s.replace(pattern, abbr);
  return s.replace(ELEMENT_PATTERN, (_, mult: string | undefined, name: string) => {
    return `${mult ? MULTIPLIERS[mult] : ''}${ELEMENT_SYMBOLS.get(name)}`;
  });
}
