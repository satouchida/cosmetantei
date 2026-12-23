import 'server-only';
import { findMatchingKnownIngredient } from '../analyzer/ingredient-match';
import { productIdentityMatchers } from './product-identity-client';

/**
 * サーバーの、同じ製品かの判定（表記の違う同じ製品を1つにまとめる・比較リストに登録した製品を代わりの商品に出さない）。
 * 全成分は成分DBで比べる（「BG」と「ブチレングリコール」、英語と日本語の全成分も同じ成分になる）。
 * 成分DBはブラウザに送らないので、ブラウザは product-identity-client.ts を名前を整えた形で使う（RegisteredProducts.tsx）
 */
export const { isSameProduct, onePerProduct, isRegisteredProduct, registeredMatcher } = productIdentityMatchers(
  (name) => findMatchingKnownIngredient(name)?.id
);
export { normalJan, productIdentityKey, type ProductIdentity } from './product-identity-client';
/** 前からの読み込み先（サーバーの部品・テスト）。ブラウザの部品は name-sound.ts から読む */
export { readsAlike } from './name-sound';
