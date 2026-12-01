import { withoutKindWords } from './product-category';
import { withoutFormWords } from './product-form';

/** カテゴリ名の英単語だけの名前（商品名が無い。「Lotion」「Cream」） */
export const ENGLISH_BARE = /^(lip|lips|serum|toner|cream|lotion|mask|gel|oil|essence|mist|foam|balm|tint)s?$/i;

/** 容量・数の語（「220ml」「50g」「2個」）。名前を見分ける語ではない */
const SIZE_OR_COUNT = /\d+(?:\.\d+)?\s*(?:ml|mg|kg|g|l|枚|個|本|包|袋)(?![a-z])/gi;

/**
 * 製品名が種類・形の語だけか（「ローション」「化粧水 200ml」「クレンジングオイル」「Lotion」）。キュレルのボディ用の
 * 「ローション」のように本当の商品名のこともあるが、名前だけではどのブランドの製品か分からない。名前の検索で、ブランドが
 * 書かれていないときは名前で合わせない（product-match.ts の scoreProduct。docs/plans/name-search-wrong-brand.md）
 */
export function isKindOnlyName(name: string): boolean {
  const t = name.normalize('NFKC').trim();
  if (!t) return false;
  if (ENGLISH_BARE.test(t)) return true;
  // 「洗顔料」は「洗顔」で1語（種類の語は「洗顔」なので、「料」が残らないように）
  const words = t.replace(/洗顔料/g, '洗顔');
  const rest = withoutFormWords(withoutKindWords(words));
  // 種類・形の語が1つも無い名前（「200ml」「★」）は、種類の語だけの名前ではない
  if (rest === words) return false;
  return !/[\p{L}\p{N}]/u.test(rest.replace(SIZE_OR_COUNT, ' '));
}
