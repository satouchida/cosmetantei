'use client';

import { createContext, useContext } from 'react';
import { Product } from '@/lib/types';
import { productIdentityMatchers, type ProductIdentity } from '@/lib/search/product-identity-client';
import { normalizeIngredientName } from '@/lib/utils/ingredient-name';

/**
 * 比較リストに登録した製品（肌荒れした・使えるコスメ）。
 * 代わりの商品のカードに出さない（サーバーでも除くが、AI の評価で分析をやり直したときと、
 * 結果を出した後に登録した製品はサーバーが知らないので、表示のときにも除く）
 */
/**
 * ブラウザでの、同じ製品かの判定。全成分は名前を整えて比べる（成分DBはサーバー専用で、ブラウザに送らない）。
 * そのため、書き方の違う全成分（英語と日本語、「BG」と「ブチレングリコール」、「水」と「精製水」）の、登録した製品と
 * 代わりの商品は、ここでは同じ製品にならず、カードに残る（名前・JAN・ID が同じなら除く）。サーバーは分析のたびに成分DBで除く（registeredMatcher）ので、次の分析からは出ない
 */
const { isRegisteredProduct } = productIdentityMatchers(normalizeIngredientName);

export const RegisteredProductsContext = createContext<readonly ProductIdentity[]>([]);

/** 登録した製品を除いた代わりの商品 */
export function useUnregisteredProducts(products: Product[]): Product[] {
  const registered = useContext(RegisteredProductsContext);
  return registered.length === 0 ? products : products.filter((p) => !isRegisteredProduct(p, registered));
}
