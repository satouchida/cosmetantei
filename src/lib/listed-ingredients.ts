import type { Product } from './types';

/**
 * 成分リストの代わりに入っているプレースホルダー文言（「成分情報は〜より補完」等）か。
 * 成分DBを使わないので、画面のコンポーネントからも読み込める（ブラウザに成分DBを入れない）
 */
export function isPlaceholderIngredient(raw: string): boolean {
  return /成分情報は|取得できませんでした/.test(raw);
}

/**
 * 成分が1つでも分かる製品か（有効成分も数える。「・」のような記号だけの項目は数えない）。分からない製品は比較に使えないので、
 * 2つのリストに登録せず、登録済みのもの（読み込んだ一覧など）は比較から外して名前を伝える
 */
export function hasKnownIngredients(product: Pick<Product, 'ingredients' | 'activeIngredientsJa'>): boolean {
  return [...(product.ingredients ?? []), ...(product.activeIngredientsJa ?? [])].some(
    (raw) => typeof raw === 'string' && /[\p{L}\p{N}]/u.test(raw) && !isPlaceholderIngredient(raw)
  );
}
