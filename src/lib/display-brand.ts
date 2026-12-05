import { labelBrandName, listedBrandName } from './services/brand-suggest';
import { displayListingName, isNotABrandWord, withoutShownSize } from './search/listing-name';
import { readsAlike } from './search/product-identity';
import type { Product } from './types';
import { isShopListingProduct } from './product-source';
import { listedBrandSpellings, searchKey } from './search/product-match';
import { AMBIGUOUS_BRAND_SPELLINGS } from './data/brands-jp';

/** 普通の英語の語でもあるブランドの書き方（est・DEW・PAIR…）。ブランド欄の語を1つずつ見るときは使わない */
const AMBIGUOUS_WORD_KEYS = new Set(AMBIGUOUS_BRAND_SPELLINGS.map(searchKey));

/**
 * UI表示用の安全なブランド名取得（クライアントでも使えるよう、サーバー専用モジュールに依存しない）
 * - 一覧のブランドなら、その名前にそろえる（「Curel」「花王 / キュレル」→「キュレル」）
 * - brand 欄が会社名で、商品名に一覧のブランドがあれば、そのブランド（「花王」の「キュレル ハンドクリーム」→「キュレル」）
 * - 一般名詞や不正ワードが入っていた場合は、商品名の先頭語や安全な表記にフォールバック
 * - isGenericTerm はサーバー側で Gemini 判定キャッシュを参照するために差し込む
 */
/** brand 欄にブランド名がある（空・「ブランド未登録」「ブランド未記載」でない） */
export function isKnownBrand(brand: string | undefined): brand is string {
  return !!brand && brand !== 'ブランド未登録' && brand !== 'ブランド未記載';
}

export function getDisplayBrand(
  brand?: string,
  name?: string,
  isGenericTerm: (term: string) => boolean = () => false
): string {
  if (isKnownBrand(brand) && !isGenericTerm(brand)) {
    return (name && labelBrandName(brand, name)) || listedBrandName(brand) || brand;
  }
  if (name) {
    const firstWord = name.split(/[\s　]+/)[0];
    // 「薬用」「医薬部外品」のような名前の頭の語はブランドではない。次の語にも進まない（「ラメラ美白リンクル」もブランドではない）
    if (firstWord && !isGenericTerm(firstWord) && !isNotABrandWord(firstWord) && firstWord.length >= 2 && firstWord.length <= 12) {
      return firstWord;
    }
  }
  // ブランドが分からなければ、ブランドの行は出さない（「実在コスメ」のような仮の語をブランドに見せない。
  // docs/plans/shop-names-bar-and-placeholder.md「Step 3」）
  return '';
}

/**
 * お店の商品のカードに出すブランドの行と名前（名前は displayListingName）。ブランドが分からなければ、飾りを外した名前の最初の語を
 * ブランドの行に出し、名前からは外す（「「ポイント10倍 11月20〜21日」ANTI-SIGNAL リンクルハンター」の売り文句をブランドにしない）。
 * 価格の横に容量を書く商品（shopPrice.variant.size）は、名前から容量を外す（「(12g)」と「本体 12g」を二重に出さない）
 */
export function listingCardLabels(p: Pick<Product, 'brand' | 'name' | 'shopPrice'>): { brand: string; name: string } {
  const labels = brandAndName(p);
  return { ...labels, name: withoutShownSize(labels.name, p.shopPrice?.variant) };
}

/** listingCardLabels のブランドの行と、ブランドを外した名前 */
function brandAndName(p: Pick<Product, 'brand' | 'name'>): { brand: string; name: string } {
  const cleaned = displayListingName(p.name);
  // 一覧に無いブランドを「英字 読み」で書いた名前（「THE FUTURE ザフューチャー …」）は、英字の語をブランドの行に出し、読みも名前から外す
  // （最初の語だけをブランドにすると「THE」と「FUTURE ザフューチャー …」になる）
  const withReading = isKnownBrand(p.brand) ? null : brandAndReading(cleaned);
  if (withReading) return withReading;
  const brand = getDisplayBrand(p.brand, cleaned);
  // 名前から外すのは、ブランドの行に出したブランド（会社名の brand 欄なら、商品名の中のブランド）
  const fromLabel = isKnownBrand(p.brand) ? labelBrandName(p.brand, cleaned) : null;
  // ブランドの分からない名前で、最初の語を外すと何も残らない（「コモエースEXクリーム」1語）なら、それは名前（ブランドの行は出さない）
  if (!isKnownBrand(p.brand) && cleaned.trim() === brand) return { brand: '', name: cleaned };
  return { brand, name: displayListingName(p.name, fromLabel ?? (isKnownBrand(p.brand) ? p.brand : brand)) };
}

/** ブランドに使う英字の語（「THE」「rom&nd」「Dr.Jart+」） */
const LATIN_WORD = /^[a-z0-9&.'+-]+$/i;
/** 読みのカタカナの語 */
const KANA_WORD = /^[ァ-ヺー]{2,}$/;
const MAX_BRAND_WORDS = 3;

/**
 * 名前の先頭の英字の語（3語まで）と、その読みのカタカナの語（「TIRTIR ティルティル …」）。ブランドと、読みの後の名前。
 * 読みの後に名前が無ければ null
 */
function brandAndReading(name: string): { brand: string; name: string } | null {
  const words = name.split(' ');
  for (let n = 1; n <= MAX_BRAND_WORDS && n < words.length - 1; n++) {
    if (!LATIN_WORD.test(words[n - 1])) break;
    const brand = words.slice(0, n).join(' ');
    if (KANA_WORD.test(words[n]) && readsAlike(brand, words[n])) return { brand, name: words.slice(n + 1).join(' ') };
  }
  return null;
}

/**
 * カードのブランドの行（brand 欄があるときだけ getDisplayBrand でそろえる。「花王」の「キュレル …」→ キュレル、
 * 「Curel」→ キュレル）。brand 欄が空・「ブランド未登録」なら、そのまま（商品名の最初の語をブランドにしない）
 */
export function brandLine(p: Pick<Product, 'brand' | 'name'>): string {
  return isKnownBrand(p.brand) ? getDisplayBrand(p.brand, p.name) : p.brand;
}

/**
 * リスト・組み合わせのチェックに出すブランドの行と名前。お店の商品説明から成分を読んだ製品（楽天の商品）は、カードと同じく
 * 飾り・検索用の語を外した名前（listingCardLabels。docs/plans/shop-card-names-day3.md「Step 5」）。保存した名前は変えない
 */
export function shownLabels(p: Product): { brand: string; name: string } {
  return isShopListingProduct(p) ? listingCardLabels(p) : { brand: brandLine(p), name: p.name };
}

/**
 * 「ブランド 商品名」の、ブランドを brandLine にしたもの（「花王」の「キュレル ハンドクリーム」→「キュレル ハンドクリーム」）。
 * 商品名に brand 欄か brandLine のブランドが入っていれば商品名だけ（「Curel」の「Curel フォーム」に「キュレル」を足さない）
 */
export function shownProductLabel(p: Pick<Product, 'brand' | 'name'>): string {
  const brand = brandLine(p);
  if (productLabel(p) === p.name || productLabel({ brand, name: p.name }) === p.name) return p.name;
  return [brand, p.name].filter(Boolean).join(' ');
}

/** 「ブランド 商品名」。商品名にブランド名（「ちふれ化粧品 / ちふれ」のどれか）が入っていれば商品名だけ */
/** ブランドの後の区切り（ここで切れていれば、ブランドの語は終わっている） */
const AFTER_BRAND = /[\s・/|:：]/;
/** 名前の先頭でブランドを探す長さの上限（文字数） */
const MAX_BRAND_PREFIX = 30;

/**
 * カードに出す名前：先頭にブランドが書かれていれば外す（ブランドの行と重ねない。「dプログラム」の行の下の「d プログラム
 * モイストケア ローション EX」→「モイストケア ローション EX」）。ブランドは空白・幅・かなの違いを見ずに比べ（searchKey）、
 * 語の途中では切らない（「ビオレUV …」の「ビオレ」は外さない）。何も残らなければ、そのまま（docs/plans/name-display-day4.md）
 */
export function nameWithoutBrand(brand: string, name: string): string {
  if (!isKnownBrand(brand)) return name;
  // ブランド欄の中の一覧のブランドの、ほかの書き方も（「マンダム LUCIDO」の名前が「ルシード …」で始まる。docs/plans/card-brand-lines.md「Step 2」）。
  // listedBrandSpellings は欄の頭だけを見るので、何語かの欄は語ごとにも見る（「マンダム LUCIDO」の LUCIDO）。普通の英語の語でもある
  // 書き方（「Dr. Pair」の Pair → ペア）は語ごとには見ない
  const words = brand.normalize('NFKC').split(/\s+/).filter(Boolean);
  const singleWords = words.length > 1 ? words.filter((w) => !AMBIGUOUS_WORD_KEYS.has(searchKey(w))) : [];
  const spellings = [brand, ...singleWords].flatMap(listedBrandSpellings);
  const keys = new Set(
    [brand, listedBrandName(brand), getDisplayBrand(brand, name), ...spellings]
      .filter((b): b is string => !!b)
      .map(searchKey)
      .filter((k) => k.length >= 2)
  );
  for (let i = 1; i <= Math.min(name.length, MAX_BRAND_PREFIX); i++) {
    if (i < name.length && !AFTER_BRAND.test(name[i])) continue;
    if (!keys.has(searchKey(name.slice(0, i)))) continue;
    const rest = name.slice(i).replace(/^[\s・/|:：]+/, '');
    return rest || name;
  }
  return name;
}

/** 保存した製品のカードのブランドの行と名前（名前からは、ブランドの行に出したブランドを外す。ブランド欄が空なら名前の最初の語） */
export function savedCardLabels(p: Pick<Product, 'brand' | 'name'>): { brand: string; name: string } {
  const brand = getDisplayBrand(p.brand, p.name);
  return { brand, name: nameWithoutBrand(brand, p.name) };
}

export function productLabel(p: Pick<Product, 'brand' | 'name'>): string {
  const tokens = p.brand.split(/[/／・|,、]/).map((t) => t.trim()).filter((t) => t.length >= 2);
  return tokens.some((t) => p.name.includes(t)) ? p.name : [p.brand, p.name].filter(Boolean).join(' ');
}
