import { soundKey } from './name-sound';
import { foldLongVowels, foldSmallVowels, MIN_FOLDED_READING, readingText } from './reading-key';
import { AMBIGUOUS_BRAND_SPELLINGS, BRANDS_JP } from '../data/brands-jp';
import { NAME_ALIASES } from '../data/name-aliases';
import { Product } from '../types';
import { escapeRegExp } from '../utils/regexp';
import { isKindOnlyName } from '../analyzer/kind-only-name';
import { isAlternativeCategory, productSubKind, subKindFromText, type SubKind } from '../analyzer/product-category';

/**
 * 製品名の照合（入力途中の候補表示とチャットの製品検索。docs/walkthroughs/2026-10-15-typeahead.md）
 * 日本語の入力の揺れを吸収する：ひらがな・カタカナ、全角・半角（半角カナを含む）、大文字・小文字、
 * アクセント記号（Curél）、空白・中黒・括弧
 */

export const CATEGORY_SYNONYMS: Record<string, string[]> = {
  lip: ['リップ', '口紅', 'ルージュ', 'ティント', 'リップクリーム', 'リップバーム', 'リップジェル'],
  cleanser: ['洗顔', 'クレンジング', 'ウォッシュ', '石鹸', 'せっけん', 'メイク落とし'],
  toner: ['化粧水', 'ローション', 'トナー', 'スキン'],
  cream: ['クリーム', '乳液', 'ミルク', '保湿クリーム', 'ジェルクリーム'],
  serum: ['美容液', 'セラム', 'エッセンス', 'アンプル'],
  sunscreen: ['日焼け止め', '日やけ止め', 'サンプロテクト', 'uvカット', 'uv'],
  mask: ['パック', 'マスク', 'シートマスク'],
  foundation: ['ファンデーション', 'ファンデ', 'bbクリーム', 'ccクリーム', 'クッションファンデ'],
};

const VU_ROW: Record<string, string> = { ァ: 'バ', ィ: 'ビ', ェ: 'ベ', ォ: 'ボ' };

/** 文字の後に書く濁点・半濁点「゛」「゜」→ 前の文字と結合する濁点・半濁点（NFKC では空白＋結合文字になり、前の文字とつながらない） */
const SPACING_VOICING = /[゛゜]/g;
/** NFKC の後に残った濁点・半濁点：前に付けられる文字が無い（「ア゛」、区切りの後ろの「ﾞ」） */
const LOOSE_VOICING = /[゙゚]/g;

/** 照合で無視する文字（空白・区切り・括弧）。長音「ー」は意味を変えるので残す */
const IGNORED = /[\s\-−·‐‑–—―_・･/\\,，.．、。'"`「」『』【】()（）[\]［］{}｛｝<>〈〉《》!！?？~〜～&＆:：;；]+/g;

/** 照合用のキー */
export function searchKey(text: string): string {
  if (!text) return '';
  return (
    text
      // 「カ゛」→「ガ」（「ｶﾞ」と同じ）
      .replace(SPACING_VOICING, (c) => (c === '゛' ? '゙' : '゚'))
      // アクセント記号を外す（é → e）。カタカナの濁点（結合文字 U+3099）は残り、NFKC で元に戻る
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      // 全角英数・半角カナ → 半角英数・全角カナ
      .normalize('NFKC')
      // 付ける文字の無い濁点は外す（残すと、区切りを外した後で前の文字と結合し、キーを取り直すと変わる）
      .replace(LOOSE_VOICING, '')
      .toLowerCase()
      // ひらがな → カタカナ（ゔ・ゕ・ゖ を含む）
      .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
      // ヴ の書き方の揺れ（ヴィニル・ビニル）。意味は変わらない
      .replace(/ヴ([ァィェォ])/g, (_, small: string) => VU_ROW[small])
      .replace(/ヴ/g, 'ブ')
      .replace(IGNORED, '')
  );
}

const BARCODE = /^[0-9]{8,14}$/;
const BRAND_ONLY = 50;

/** 種類の語の照合キーと、元の書き方（下位の種類は元の書き方で読む。照合キーはひらがなをカタカナにするので「メイク落トシ」になる） */
const CATEGORY_KEYS: Record<string, { key: string; word: string }[]> = Object.fromEntries(
  Object.entries(CATEGORY_SYNONYMS).map(([category, words]) => [category, words.map((word) => ({ key: searchKey(word), word }))])
);

// ---------- ブランドの書き方・製品名の略し方 ----------

/**
 * 一覧のブランドの書き方（名前・読み・英字表記）の照合キー → そのブランドの照合キー（名前のキー）。
 * forQuery: 検索語の語に使う一覧（普通の英語の語でもある書き方 AMBIGUOUS_BRAND_SPELLINGS を除く）
 */
let brandIndex: { all: Map<string, string>; forQuery: Map<string, string>; spellings: Map<string, string[]> } | null = null;

function buildListedBrandIndex(): NonNullable<typeof brandIndex> {
  const all = new Map<string, string>();
  // ブランドの照合キー → そのブランドの書き方すべて（listedBrandSpellings）
  const spellings = new Map<string, string[]>();
  for (const b of BRANDS_JP) {
    const canonical = searchKey(b.name);
    const written = [b.name, b.kana, ...(b.aliases ?? [])].filter((s): s is string => !!s);
    spellings.set(canonical, [...(spellings.get(canonical) ?? []), ...written]);
    for (const spelling of written) {
      const key = searchKey(spelling);
      if (key && !all.has(key)) all.set(key, canonical);
    }
  }
  const forQuery = new Map(all);
  for (const w of AMBIGUOUS_BRAND_SPELLINGS) forQuery.delete(searchKey(w));
  return { all, forQuery, spellings };
}

function listedBrands(forQuery: boolean): Map<string, string> {
  brandIndex ??= buildListedBrandIndex();
  return forQuery ? brandIndex.forQuery : brandIndex.all;
}

/** 語の並びの頭から、一覧のブランドの最も長い書き方（最大4語）。[ブランドの照合キー, 語の数] */
function leadingBrand(words: string[], forQuery = false): [string, number] | null {
  const index = listedBrands(forQuery);
  for (let n = Math.min(4, words.length); n >= 1; n--) {
    const hit = index.get(searchKey(words.slice(0, n).join(' ')));
    if (hit) return [hit, n];
  }
  return null;
}

/**
 * brand 欄を「/」「,」「、」で分けた部分（「花王 / キュレル」→ 花王, キュレル）。区切りの前後に空白が無く、つなぐと一覧のブランドの
 * 書き方になるところ（「マッシュビューティーラボ / to/one」の to/one）は分けない
 */
export function brandFieldParts(brandField: string): string[] {
  const pieces = brandField.normalize('NFKC').split(/([/／,，、])/);
  const parts = [pieces[0]];
  for (let i = 1; i < pieces.length; i += 2) {
    const before = parts[parts.length - 1];
    const after = pieces[i + 1];
    const joint = `${before.split(/\s/).pop()}${pieces[i]}${after.split(/\s/)[0]}`;
    const listed = !/\s$/.test(before) && !/^\s/.test(after) && listedBrands(false).has(searchKey(joint));
    if (listed) parts[parts.length - 1] = before + pieces[i] + after;
    else parts.push(after);
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** 欄の後ろの読みの括弧（「to/one（トーン）」の「（トーン）」）を除く */
function withoutReadingSuffix(text: string): string {
  return text.replace(/\s*[(（][^()（）]*[)）]\s*$/, '').trim();
}

/**
 * 製品のブランド欄の、一覧のブランドの照合キー（「メイベリン ニューヨーク」「MAYBELLINE NEW YORK」→ メイベリン）。
 * 「花王 / キュレル」は両方。ブランド欄の頭が一覧の書き方のときだけ（語の途中では合わせない）
 */
export function listedBrandKeys(brandField: string): string[] {
  // 「to/one」のように「/」を含む一覧のブランドは、分ける前に欄の全体（後ろの読みの括弧を除く）で見る
  // （分けると「to」「one」になって見つからない）
  const words = withoutReadingSuffix(brandField.normalize('NFKC')).split(/\s+/).filter(Boolean);
  const whole = leadingBrand(words);
  if (whole && whole[1] === words.length) return [whole[0]];
  const keys = new Set<string>();
  for (const part of brandFieldParts(brandField)) {
    const hit = leadingBrand(part.trim().split(/\s+/).filter(Boolean));
    if (hit) keys.add(hit[0]);
  }
  return [...keys];
}

/**
 * 製品のブランド欄の、一覧のブランドの書き方すべて（名前・読み・別の書き方。「Curel」→ キュレル, Curel）。
 * 見つけ方は listedBrandKeys と同じ
 */
export function listedBrandSpellings(brandField: string): string[] {
  const keys = listedBrandKeys(brandField);
  if (keys.length === 0) return [];
  brandIndex ??= buildListedBrandIndex();
  const { spellings } = brandIndex;
  return keys.flatMap((k) => spellings.get(k) ?? []);
}

/**
 * 製品のブランド欄の、その製品のブランドの書き方（listedBrandSpellings と同じ）。会社名（花王）とほかのブランド（キュレル）が
 * 並ぶ欄（「花王 / キュレル」）では、会社名の書き方を除く（会社名だけで、その会社のどのブランドの製品も名指ししない）
 */
export function ownBrandSpellings(brandField: string): string[] {
  const keys = listedBrandKeys(brandField);
  const own = keys.length > 1 ? keys.filter((k) => !makerKeys().names.has(k)) : keys;
  if (own.length === 0) return [];
  brandIndex ??= buildListedBrandIndex();
  const { spellings } = brandIndex;
  return own.flatMap((k) => spellings.get(k) ?? []);
}

/**
 * 検索語の語と、そのうち一覧のブランドの照合キー。一覧のブランドの書き方（続く語を含む）はブランドの照合キーにする
 * （「Maybelline」→ メイベリン）。ブランドは空白で区切った語の頭だけ（「dプログラムのローション」の中は探さない）
 */
function readQueryWords(query: string): { tokens: string[]; brands: string[] } {
  const words = query.normalize('NFKC').split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  const brands: string[] = [];
  for (let i = 0; i < words.length; ) {
    const hit = leadingBrand(words.slice(i), true);
    tokens.push(hit ? hit[0] : searchKey(words[i]));
    if (hit) brands.push(hit[0]);
    i += hit ? hit[1] : 1;
  }
  return { tokens: tokens.filter(Boolean), brands };
}

/** 検索語の語。一覧のブランドの書き方はブランドの照合キーにする */
function brandedTokens(query: string): string[] {
  return readQueryWords(query).tokens;
}

/** 検索語が書いている一覧のブランド（照合キー） */
export function queryListedBrands(query: string): string[] {
  return readQueryWords(query).brands;
}

/** 会社名でもあるブランド（maker）の書き方のキーと、名前のキー。brand 欄・検索語が会社名なら、どのブランドの製品かは分からない */
let makers: { spellings: string[]; names: Set<string> } | null = null;

function makerKeys() {
  makers ??= {
    spellings: BRANDS_JP.filter((b) => b.maker)
      .flatMap((b) => [b.name, b.kana, ...(b.aliases ?? [])])
      .filter((s): s is string => !!s)
      .map(searchKey)
      .filter((k) => k.length >= 2),
    names: new Set(BRANDS_JP.filter((b) => b.maker).map((b) => searchKey(b.name))),
  };
  return makers;
}

/** 会社名の後に付く語（「花王株式会社」「Kao Corporation」「資生堂インターナショナル」） */
const COMPANY_TAIL = /^(?:株式会社|インターナショナル|ジャパン|コーポレーション|製薬|化粧品|corporation|corp|co|ltd|inc|japan|international)/;
/** これより長い会社名のキーは、後に何が続いても会社名（「shiseido…」「ユニリーバ…」） */
const LONG_MAKER_KEY = 5;

/** brand 欄（照合キー）が会社名か。短いキー（「kao」「ロート」）は、そのものか会社名の語が続くときだけ（「kaoru」「ロートレック」ではない） */
function isMakerKey(field: string): boolean {
  return (
    !!field &&
    makerKeys().spellings.some((k) => {
      if (!field.startsWith(k)) return false;
      const rest = field.slice(k.length);
      return rest === '' || k.length >= LONG_MAKER_KEY || COMPANY_TAIL.test(rest);
    })
  );
}

/**
 * 検索語が一覧のブランドを書いていて、そのブランドの製品が合っていれば、ほかのブランドの製品を除く（「dプログラム モイストケア
 * ローション EX」に、名前が検索語に含まれるビューティフルスキンの「モイストケアローション」を出さない。
 * docs/plans/name-search-other-brand.md）。
 * - そのブランドの製品：brand 欄がそのブランド、または製品名にそのブランドがある（花王の「キュレル 潤浸保湿 化粧水」）
 * - brand 欄が会社名（花王・資生堂インターナショナル）の製品は、どのブランドか分からないので残す
 * - ブランドを書いていない検索語、そのブランドの製品が1つも合っていないときは、何も除かない
 */
export function withoutOtherBrands<T extends Product>(products: T[], query: string): T[] {
  const named = queryListedBrands(query);
  // 会社名のブランドを書いた検索語は、その会社のどのブランドの製品も合う（「資生堂 …」に dプログラム）
  if (named.length === 0 || named.some((b) => makerKeys().names.has(b))) return products;
  const ofNamedBrand = (p: T) => {
    const { name, brand, brands } = productKeys(p);
    return named.includes(brand) || brands.some((b) => named.includes(b)) || named.some((b) => name.includes(b));
  };
  if (!products.some(ofNamedBrand)) return products;
  return products.filter((p) => ofNamedBrand(p) || productKeys(p).maker);
}

/** 製品のブランドが検索語にあるか（一覧の別の書き方を含む。「Maybelline」で「メイベリン ニューヨーク」の製品） */
export function queryNamesBrand(product: Product, query: string): boolean {
  const { brand, brands } = productKeys(product);
  const tokens = brandedTokens(query);
  if (brands.some((b) => tokens.includes(b)) || tokens.includes(brand)) return true;
  // 語の途中の一致は、語の途中に当たりにくい長さのブランド名だけ（「リペア」の「ペア」、「repair」の「pair」に合わせない）。
  // 漢字を含むブランド名は2文字から（「花王の化粧水」）
  const minLength = /[\u4e00-\u9fff]/.test(brand) ? 2 : /^[a-z0-9]+$/.test(brand) ? 4 : 3;
  return brand.length >= minLength && searchKey(query).includes(brand);
}


/** 略し方ごとの書き換え（written を語の頭で探す正規表現） */
const NAME_ALIAS_RULES = NAME_ALIASES.map((a) => ({
  brand: searchKey(a.brand),
  pattern: new RegExp(`(^|[\\s【「（(・])${escapeRegExp(a.written.normalize('NFKC'))}${/[a-z]$/i.test(a.written) ? '(?![a-z])' : ''}`, 'gi'),
  readAs: a.readAs.map((r) => r.normalize('NFKC')),
}));

/** 書き換えた形（製品ごとに作り直さない。rankProducts は入力のたびに呼ばれる） */
const aliasCache = new WeakMap<Product, Product[]>();

/** 製品と、ブランドの略し方（src/lib/data/name-aliases.ts）で製品名を書き換えた形。略し方の無いブランドは製品だけ */
export function withNameAliases(p: Product): Product[] {
  let variants = aliasCache.get(p);
  if (!variants) {
    variants = [p];
    const { brand, brands } = productKeys(p);
    const name = p.name.normalize('NFKC');
    const names = new Set([name]);
    for (const rule of NAME_ALIAS_RULES) {
      if (!brands.includes(rule.brand) && !brand.includes(rule.brand)) continue;
      for (const r of rule.readAs) {
        const aliased = name.replace(rule.pattern, (_, before: string) => `${before}${r}`);
        if (!names.has(aliased)) {
          names.add(aliased);
          variants.push({ ...p, name: aliased });
        }
      }
    }
    aliasCache.set(p, variants);
  }
  return variants;
}

/** 製品ごとの照合キー（入力のたびに作り直さない。製品が差し替わればオブジェクトが変わるので作り直す） */
const productKeyCache = new WeakMap<
  Product,
  {
    name: string;
    brand: string;
    full: string;
    brands: string[];
    fulls: string[];
    /** 読みのキー（ローマ字・保存した名前の読みをカタカナにした「ブランド名＋製品名」。fulls と同じものは除く） */
    readings: string[];
    /** readings と fulls の長音をそろえた形（foldLongVowels。語の読みと比べる） */
    foldedReadings: string[];
    /** readings と fulls の小さい母音を大きくした形（foldSmallVowels。カタカナだけの語とも比べる） */
    smallVowelFolded: string[];
    kindOnly: boolean;
    maker: boolean;
  }
>();

function productKeys(p: Product) {
  let keys = productKeyCache.get(p);
  if (!keys) {
    const name = searchKey(p.name);
    const brand = searchKey(p.brand);
    // 一覧のブランドの書き方（名前のキー）でも「ブランド名＋製品名」を作る（英字のブランド欄を「メイベリン」で探せるように）
    const brands = listedBrandKeys(p.brand || '');
    const fulls = [brand + name, ...brands.map((b) => b + name)];
    const readings = productReadings(p, brand, brands, fulls);
    keys = {
      name,
      brand,
      full: brand + name,
      brands,
      fulls,
      readings,
      foldedReadings: [...readings, ...fulls].map(foldLongVowels),
      smallVowelFolded: [...readings, ...fulls].map(foldSmallVowels),
      kindOnly: isKindOnlyName(p.name),
      maker: isMakerKey(brand),
    };
    productKeyCache.set(p, keys);
  }
  return keys;
}

/**
 * 製品の読みのキー（docs/plans/same-phrase-any-script.md「Step 3」）：名前のローマ字をカタカナにした形と、保存した名前の読み
 * （nameReading）。製品の名前の漢字は辞書では読まない（読み込んだ辞書で変わると、キャッシュが合わなくなる。漢字の名前は
 * nameReading で読む）
 */
function productReadings(p: Product, brand: string, brands: string[], fulls: string[]): string[] {
  const names = [readingText(p.name, { kanji: false }), ...(p.nameReading ? [p.nameReading] : [])].map(searchKey).filter(Boolean);
  const out = new Set<string>();
  for (const n of names) for (const b of [brand, ...brands]) out.add(b + n);
  return [...out].filter((r) => !fulls.includes(r));
}

/** 検索語を照合用にしたもの（製品ごとに作り直さない） */
interface PreparedQuery {
  q: string;
  /** ブランドの書き方を一覧の名前にした検索語（「Maybelline マットインク」→ メイベリンマットインク） */
  branded: string;
  digits: string;
  tokens: string[];
  brandedTokens: string[];
  /** 製品がどれも1つのブランドのもので、検索語はブランドを除いた残り（brandProducts・入力途中の候補の製品一覧） */
  brandScoped: boolean;
  /** 語（tokens）の読みのキー（漢字・ローマ字をカタカナにした形）。語と同じなら無い */
  readings: Map<string, string>;
  /** readings の長音をそろえた形（foldLongVowels。MIN_FOLDED_READING 文字以上のものだけ） */
  foldedReadings: Map<string, string>;
  /** 語（読みがあれば読み）の小さい母音を大きくした形（foldSmallVowels。MIN_FOLDED_READING 文字以上のものだけ） */
  smallVowelTokens: Map<string, string>;
}

function prepareQuery(query: string, brandScoped = false): PreparedQuery {
  const brandedWords = brandedTokens(query);
  // 語の読み（「粘膜フェイク」→ ネンマクフェイク、「nenmaku」→ ネンマク）。送りがな（落とし）が辞書の語と合うよう、元の書き方から読む
  const readings = new Map<string, string>();
  const foldedReadings = new Map<string, string>();
  const smallVowelTokens = new Map<string, string>();
  for (const raw of query.split(/[\s　]+/)) {
    const token = searchKey(raw);
    const reading = token && searchKey(readingText(raw));
    const small = token && foldSmallVowels(reading || token);
    if (small.length >= MIN_FOLDED_READING) smallVowelTokens.set(token, small);
    if (!reading || reading === token) continue;
    readings.set(token, reading);
    const folded = foldLongVowels(reading);
    if (folded.length >= MIN_FOLDED_READING) foldedReadings.set(token, folded);
  }
  return {
    readings,
    foldedReadings,
    smallVowelTokens,
    q: searchKey(query),
    branded: brandedWords.join(''),
    digits: query.replace(/[\s\-]/g, ''),
    tokens: query
      .split(/[\s　]+/)
      .map(searchKey)
      .filter(Boolean),
    brandedTokens: brandedWords,
    brandScoped,
  };
}

/** rankProducts の点数（0 は合わない。BRAND_ONLY はブランド名だけの一致） */
function scoreProduct(
  product: Product,
  { q, branded, digits, tokens, brandedTokens, brandScoped, readings: tokenReadings, foldedReadings: foldedTokenReadings, smallVowelTokens }: PreparedQuery
): number {
  const { name, brand, full, brands, fulls, readings, foldedReadings, smallVowelFolded, kindOnly } = productKeys(product);
  const categories = Object.hasOwn(CATEGORY_KEYS, product.category) ? CATEGORY_KEYS[product.category] : [];
  // 種類の語は、その語の下位の種類がこの製品の下位の種類と合うときだけ種類で当てる（「乳液」をフェイスクリームに当てない。
  // 製品の下位の種類が分からなければ今までどおり。docs/plans/name-search-kind-word.md）
  // 語は、書き方の違う同じ語（漢字・ひらがな・カタカナ・ローマ字）でも合う：語の読みが、製品の読み（カタカナの名前・
  // ローマ字・保存した名前の読み）にあるとき（docs/plans/same-phrase-any-script.md「Step 3」）
  // 長音の揺れ（「tokyo」→ トキョ と トーキョー）は、語に読みがあるときだけそろえて比べる（Part 2）
  const byReading = (t: string) => {
    const r = tokenReadings.get(t);
    if (readings.some((f) => f.includes(r ?? t)) || (!!r && fulls.some((f) => f.includes(r)))) return true;
    const folded = foldedTokenReadings.get(t);
    if (folded && foldedReadings.some((f) => f.includes(folded))) return true;
    // 小さい母音の揺れ（「ウォーター」と「ウオーター」）は、カタカナだけの語でもそろえる（長音はそろえない）
    const small = smallVowelTokens.get(t);
    return !!small && smallVowelFolded.some((f) => f.includes(small));
  };
  const inFields = (t: string) =>
    fulls.some((f) => f.includes(t)) || byReading(t) || categories.some((c) => c.key.includes(t) && kindWordFits(product, c.word));

  // Yahoo! の商品説明の製品のバーコードは出品者1人が書いた値なので、バーコードの一致として先頭に出さない
  // （search-barcode-service の matchesOwnBarcode と同じ）
  if (
    BARCODE.test(digits) &&
    product.barcode &&
    product.ingredientSource !== 'shop_yahoo' &&
    product.barcode.replace(/^0+/, '') === digits.replace(/^0+/, '')
  )
    return 1000;
  // 種類の語だけの名前（キュレルの「ローション」）は、検索語にそのブランドがあるとき（ブランドで絞った一覧も）だけ名前で合わせる
  // （「d program ローション」にキュレルの「ローション」を出さない。docs/plans/name-search-wrong-brand.md）
  const byName =
    !kindOnly ||
    brandScoped ||
    (brand.length >= (/^[a-z0-9]+$/.test(brand) ? 3 : 2) && q.includes(brand)) ||
    brands.some((b) => q.includes(b) || brandedTokens.includes(b));
  if (byName && name.startsWith(q)) return 400;
  if (full.startsWith(q) || fulls.some((f) => f.startsWith(branded))) return 350;
  // 1文字の入力（入力し始め）は、名前の先頭だけで照合する
  if (q.length < 2) return 0;
  if (byName && name.includes(q)) return 250;
  if (full.includes(q) || (branded.length >= 2 && fulls.some((f) => f.includes(branded)))) return 200;
  // チャットの文の中に製品名がある（「キュレルの泡洗顔料を調べて」）。短い名前は別の語の一部になりやすいので4文字から
  if (byName && name.length >= 4 && q.includes(name)) return 220;
  if (tokens.every(inFields) || brandedTokens.every(inFields)) return 120;
  // 英字だけで保存した製品を、カタカナの検索語で（「セザンヌ UVウルトラフィットベースN」→「Uv Ultra Fit Base N Spf 36 Pa++」）。
  // 検索語がこの製品のブランドを書いたときだけ（音の近い、ほかのブランドの製品を出さない。docs/plans/makeup-and-saved-kinds.md「Step 3」）
  if (soundsLikeBranded(product, brand, brands, brandedTokens)) return 200;
  // 英字だけの短いブランド名は別の語の一部になりやすいので3文字から
  if (brand.length >= (/^[a-z0-9]+$/.test(brand) ? 3 : 2) && q.includes(brand)) return BRAND_ONLY;
  if (brands.some((b) => brandedTokens.includes(b))) return BRAND_ONLY;
  return 0;
}

/** 種類の語（「乳液」「口紅」）の下位の種類が、製品の下位の種類と食い違わないか */
function kindWordFits(product: Product, word: string): boolean {
  if (!isAlternativeCategory(product.category)) return true;
  const wanted = subKindFromText(product.category, word);
  if (!wanted) return true;
  const own = ownSubKind(product);
  return !own || own === wanted;
}

/** 製品の下位の種類（検索のたびに全製品で読み直さない） */
const subKindCache = new WeakMap<Product, SubKind | undefined>();
function ownSubKind(product: Product): SubKind | undefined {
  if (!subKindCache.has(product)) subKindCache.set(product, productSubKind(product));
  return subKindCache.get(product);
}

/** 音で比べる検索語の音の長さの下限（母音を比べないので、短い語は別の名前とぶつかりやすい） */
const MIN_SOUND_MATCH = 5;
const KANA_TEXT = /[ァ-ヺー]/;

/**
 * 英字だけの製品名が、カタカナで書いた検索語（ブランドを除いた語）の読みで始まるか。製品名にカナがある・検索語にカナが無いときは
 * 比べない（同じ書き方どうしはふつうの照合で足りる）
 */
function soundsLikeName(productName: string, brands: string[], rest: string[], maxExtra = Infinity): boolean {
  const words = rest.join('');
  if (!KANA_TEXT.test(words) || KANA_TEXT.test(productName.normalize('NFKC'))) return false;
  const wanted = soundKey(words);
  if (!wanted || wanted.length < MIN_SOUND_MATCH) return false;
  // 名前の先頭のブランド名（「Torriden Dive In Serum」の Torriden）は除いて比べる
  return [productName, withoutLeadingBrand(productName, brands)].some((n) => {
    const key = soundKey(n);
    return !!key && key.startsWith(wanted) && key.length - wanted.length <= maxExtra;
  });
}

/** 検索語がこの製品のブランドを書き、残りの語の音で英字だけの製品名が始まるか（音の近い、ほかのブランドの製品は合わない） */
function soundsLikeBranded(product: Product, brand: string, brands: string[], brandedTokens: string[], maxExtra = Infinity): boolean {
  return (
    brands.some((b) => brandedTokens.includes(b)) &&
    soundsLikeName(product.name, [brand, ...brands], brandedTokens.filter((t) => !brands.includes(t)), maxExtra)
  );
}

/**
 * 保存済みとみなす、製品名の音が検索語の音より長くてよい数（容量の「340g」ほど）。母音を比べない音の頭だけの一致なので、
 * 短い商品名が同じブランドの長い別の製品（「ハイドレーティング」と「Hydrating Facial Cleanser」）に合わないように
 */
const SAVED_SOUND_EXTRA = 4;
/** 直前の検索語の語（毎日の自動の保存は、同じ検索語で一覧の全製品を調べる） */
let lastQueryTokens: { query: string; tokens: string[] } | null = null;

/**
 * 英字だけで保存した製品が、そのブランドを書いたカタカナの商品名か（rankProducts の音の照合と同じ決まりで、製品名の音の長さが
 * ほぼ同じとき）。毎日の自動の保存が、ページで調べた「CeraVe Moisturizing Cream」を「セラヴィ モイスチャライジングクリーム」と
 * 認める（docs/plans/post-launch-production-and-growth.md「Package 2」）
 */
export function soundsLikeProductName(product: Product, query: string): boolean {
  const { brand, brands } = productKeys(product);
  if (brands.length === 0) return false;
  if (lastQueryTokens?.query !== query) lastQueryTokens = { query, tokens: brandedTokens(query) };
  return soundsLikeBranded(product, brand, brands, lastQueryTokens.tokens, SAVED_SOUND_EXTRA);
}

/** 名前の先頭の語がブランド名（の書き方のどれか）なら、それを除いた名前。無ければそのまま */
function withoutLeadingBrand(productName: string, brands: string[]): string {
  const words = productName.split(/\s+/);
  let key = '';
  for (let i = 0; i < words.length - 1; i++) {
    key += searchKey(words[i]);
    if (brands.includes(key)) return words.slice(i + 1).join(' ');
    if (!brands.some((b) => b.startsWith(key))) break;
  }
  return productName;
}

/**
 * 検索語に合う製品を、よく合う順に返す（合わない製品は除く）
 * 1. バーコードの一致
 * 2. 製品名・「ブランド名＋製品名」が検索語で始まる
 * 3. 製品名・「ブランド名＋製品名」が検索語を含む。検索語（チャットの文）が製品名を含む
 * 4. 空白で区切った語がすべて、ブランド名・製品名・カテゴリ名のどれかに含まれる
 * 5. 検索語がブランド名を含む（同じブランドの製品。ほかに合うものが無いときの候補）
 * 1文字の入力は 1・2 だけ
 * 同じ点数なら、全成分が確認済みの製品を先に
 */
export function rankProducts(
  products: Product[],
  query: string,
  isVerified: (p: Product) => boolean = () => false,
  { brandScoped = false }: { brandScoped?: boolean } = {}
): Product[] {
  const prepared = prepareQuery(query, brandScoped);
  if (!prepared.q) return [];

  const scored: { product: Product; score: number }[] = [];
  for (const product of products) {
    // ブランドの略し方で書き換えた製品名でも比べ、よい方の点数にする
    const score = Math.max(...withNameAliases(product).map((v) => scoreProduct(v, prepared)));
    if (score === 0) continue;
    scored.push({ product, score: score + (isVerified(product) ? 10 : 0) });
  }
  // ブランド名だけの一致は、ほかに合う製品が無いときだけ
  const matched = scored.some((s) => s.score > BRAND_ONLY + 10) ? scored.filter((s) => s.score > BRAND_ONLY + 10) : scored;
  // sort は安定なので、同じ点数なら元の順（新しく調べた製品が先）
  const ranked = matched.sort((a, b) => b.score - a.score).map((s) => s.product);
  // ブランドで絞った一覧は、全部が同じブランドの製品。ほかのブランドで除かない
  return brandScoped ? ranked : withoutOtherBrands(ranked, query);
}

/**
 * 製品が検索語そのものに合うか（rankProducts の 1〜4）。ブランド名だけの一致（同じブランドの別の製品）は合わない。
 * チャットで商品名を調べたときの答えに使う（「マキアージュ ドラマティックエッセンスリキッド」にルージュを出さない）
 */
export function matchesProductWords(product: Product, query: string): boolean {
  const prepared = prepareQuery(query);
  return !!prepared.q && scoreProduct(product, prepared) > BRAND_ONLY;
}

/**
 * 同じ JAN コードの製品を1つにする（別のサイトで調べた同じ製品が、候補に2回出ないように）。
 * 残すのは全成分を確認した最初のもの、無ければ最初のもの。前の方の位置に置く。
 * バーコードの無い製品・違うバーコードの製品はまとめない（詰め替え・リニューアルは JAN が違う。名前だけでは比べない）
 */
export function onePerBarcode(products: Product[], isVerified: (p: Product) => boolean = () => false): Product[] {
  const out: Product[] = [];
  const at = new Map<string, number>();
  for (const p of products) {
    // lookupByBarcode と同じく、数字だけにして先頭の 0 を外して比べる
    const code = (p.barcode ?? '').replace(/[^0-9]/g, '').replace(/^0+/, '');
    const i = code ? at.get(code) : undefined;
    if (i === undefined) {
      if (code) at.set(code, out.length);
      out.push(p);
    } else if (!isVerified(out[i]) && isVerified(p)) {
      out[i] = p;
    }
  }
  return out;
}
