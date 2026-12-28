import 'server-only';
import { Product, UserRoutineState } from '../types';
import { isSampleProduct, withoutSamples } from '../sample-routine';
import { COSMETICS_DATABASE, hydrateVerifiedProducts, isShareable, isStoredSource } from '../data/cosmetics-db';

/**
 * ブラウザから送られた製品（分析・比較・価格のボタン）を、サーバーが持っている製品で置き換える。
 * docs/review/03-other-upgrades.md の「Don't trust product objects from the browser」
 *
 * - サーバーが同じ ID の成分確認済み製品を持っていれば、その製品（名前・成分・出典）を使う。
 *   ブラウザで書き換えた成分・商品名は使わない
 * - 持っていない製品（ユーザーが入力した成分表示、キャッシュが切れた製品など）は、送られたものを使う。
 *   その結果は送った本人への応答にだけ使い、共有のキャッシュ・ほかの人の検索結果・Gemini のプロンプトには入れない
 *   （テスト 71 で確かめる）。例外は、利用者が AI の評価を頼んだ入力・撮影した成分表示の成分名だけ：少ない件数を Gemini に送り、
 *   結果は保存しない（dynamic-ingredient-service.ts の evaluateLabelIngredients。テスト 349）
 * - サーバーのキャッシュから外れた製品（メモリ 500件・KV 300件を超えた古いもの）も、送られたものを使う
 */

/** サーバーが持っている、共有してよい製品（ブラウザの内容は使わない）。無ければ undefined */
export function serverCopy(id: string): Product | undefined {
  const found = COSMETICS_DATABASE.find((p) => p.id === id);
  return found && isStoredSource(found) && isShareable(found) && found.ingredients.length > 0 ? found : undefined;
}

export async function resolveClientProducts(products: Product[]): Promise<Product[]> {
  if (products.length === 0) return products;
  await hydrateVerifiedProducts();
  return products.map((p) => serverCopy(p.id) ?? p);
}

export async function resolveClientProduct(product: Product): Promise<Product> {
  const [resolved] = await resolveClientProducts([product]);
  return resolved;
}

/**
 * 比較リスト。サンプルではない製品が1つでもあれば、サンプル（例の成分）はどのリストからも除く。画面でも除いているが
 * （routineFromLists）、前の版のままのタブや、書き換えた要求からも混ざらないように。サンプルだけなら、例としてそのまま比べる
 */
export async function resolveClientRoutine(routine: UserRoutineState): Promise<UserRoutineState> {
  const lists = [routine.badProducts, routine.safeProducts ?? [], routine.currentlyUsing ?? []];
  const mixed = lists.some((products) => products.some((p) => !isSampleProduct(p)));
  const [badProducts, safeProducts, currentlyUsing] = await Promise.all(
    lists.map((products) => resolveClientProducts(mixed ? withoutSamples(products) : products))
  );
  return { badProducts, safeProducts, currentlyUsing };
}
