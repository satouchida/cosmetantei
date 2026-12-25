import { Product } from './types';
import type { UsableEntry } from './usable-products';

/**
 * サンプル（例）の比較に使う製品。成分は使い方を見せるための例で、実際の製品の全成分ではない。
 * 「💡 サンプル（例）で比較を試す」（トップページで比較の結果を作っておき、押しても通信しない）と、
 * 開発用のサイドバーの「テスト用比較データを自動セット」が使う。docs/plans/launch-fixes-and-monetization-ui.md、Package 2.3
 */
export const SAMPLE_MELANO: Product = {
  id: 'sample_melano_cc',
  name: '薬用しみ集中対策 プレミアム美容液',
  brand: 'ロート製薬',
  country: 'JP',
  category: 'serum',
  ingredients: ['アスコルビン酸', 'ピリドキシン塩酸塩', 'アラントイン', 'o-シメン-5-オール', '香料'],
  amazonSearchUrl: 'https://www.amazon.co.jp/s?k=メラノCC+プレミアム美容液&tag=cosmetantei22-22',
  descriptionJa: 'サンプルデータ：ビタミンC高配合美容液',
};
export const SAMPLE_CUREL: Product = {
  id: 'sample_curel_wash',
  name: '潤浸保湿 泡洗顔料',
  brand: 'キュレル',
  country: 'JP',
  category: 'cleanser',
  fragranceFree: true,
  alcoholFree: true,
  ingredients: ['グリチルリチン酸2K', '精製水', 'グリセリン', 'ラウロイルアスパラギン酸Na液'],
  amazonSearchUrl: 'https://www.amazon.co.jp/s?k=キュレル+泡洗顔料&tag=cosmetantei22-22',
  descriptionJa: 'サンプルデータ：セラミドケア洗顔料',
};
export const SAMPLE_IHADA: Product = {
  id: 'sample_ihada_lotion',
  name: '薬用ローション とてもしっとり',
  brand: 'イハダ',
  country: 'JP',
  category: 'toner',
  fragranceFree: true,
  alcoholFree: true,
  ingredients: ['アラントイン', 'グリチルリチン酸ジカリウム', '精製水', '高精製ワセリン'],
  amazonSearchUrl: 'https://www.amazon.co.jp/s?k=イハダ+薬用ローション&tag=cosmetantei22-22',
  descriptionJa: 'サンプルデータ：薬用化粧水',
};

/** サンプルの製品の id の始まり */
const SAMPLE_ID_PREFIX = 'sample_';

export function isSampleProduct(product: Pick<Product, 'id'>): boolean {
  return product.id.startsWith(SAMPLE_ID_PREFIX);
}

/**
 * リストに利用者のコスメがあるか（サンプルではない肌荒れしたコスメ、サンプルではない使えるコスメ）。
 * あればサンプルの比較はリストを変えない（消さない・サンプルと混ぜない）
 */
export function hasOwnProducts(badProducts: readonly Product[], usable: readonly UsableEntry[]): boolean {
  return badProducts.some((p) => !isSampleProduct(p)) || usable.some((e) => !e.sessionOnly && !isSampleProduct(e.product));
}

const isSampleEntry = (e: UsableEntry): boolean => !!e.sessionOnly || isSampleProduct(e.product);

export const withoutSamples = (products: readonly Product[]): Product[] => products.filter((p) => !isSampleProduct(p));
export const withoutSampleEntries = (usable: readonly UsableEntry[]): UsableEntry[] => usable.filter((e) => !isSampleEntry(e));

/**
 * 利用者のコスメが1つでもあれば、2つのリストからサンプルを除く（例の成分を、利用者の比較に混ぜない）。サンプルだけなら
 * そのまま（使い方の例として比べられる）。除くものが無いリストは、同じ配列を返す
 */
export function withoutMixedSamples<B extends readonly Product[], U extends readonly UsableEntry[]>(
  badProducts: B,
  usable: U
): { badProducts: B | Product[]; usable: U | UsableEntry[] } {
  if (!hasOwnProducts(badProducts, usable)) return { badProducts, usable };
  return {
    badProducts: badProducts.some(isSampleProduct) ? withoutSamples(badProducts) : badProducts,
    usable: usable.some(isSampleEntry) ? withoutSampleEntries(usable) : usable,
  };
}

/** 肌荒れしたコスメ・使えるコスメにするサンプル */
export const SAMPLE_BAD: readonly Product[] = [SAMPLE_MELANO];
export const SAMPLE_USABLE: readonly Product[] = [SAMPLE_CUREL, SAMPLE_IHADA];

/** サンプルの吹き出し・比較のカードの最初に書く（利用者の結果でも、表示した商品の評価でもない） */
export const SAMPLE_NOTE = 'これは使い方の例です。あなたの肌の結果ではなく、表示した商品の評価でもありません。';
