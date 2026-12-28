import { PriceApiCredit, Product, ProductAnalysisResult, UserRoutineState } from '@/lib/types';
import { apiFetch, sessionCookieUnavailable } from '@/lib/client/api-fetch';
import { productCategory } from '@/lib/analyzer/product-category';

/** 自動で探したお店の商品（楽天・Yahoo! の無料の検索だけ。src/app/api/products/alternatives/route.ts） */
export interface AutoAlternatives {
  products: Product[];
  credits: PriceApiCredit[];
}

export const NO_AUTO_ALTERNATIVES: AutoAlternatives = { products: [], credits: [] };
/** 待つ上限。超えたら出さない（カードのボタンで探せる） */
const AUTO_TIMEOUT_MS = 15_000;

/**
 * 代わりの商品の無いカードで、自動でお店を探すか。探すのは、代わりの商品を出す分析（safeAlternatives がある）で1件も無く、
 * 種類が分かるときだけ（化粧下地など、アプリの種類に無い物は AI の判定が要るので、押したときだけ）
 */
export function wantsAutoAlternatives(analysis: ProductAnalysisResult): boolean {
  return analysis.safeAlternatives?.length === 0 && productCategory(analysis.product) !== undefined;
}

/** 1回頼む。失敗・回数の上限・Cookie を持てないブラウザでは、何も出さない（案内も出さない。利用者は押していない） */
export async function fetchAutoAlternatives(product: Product, routine: UserRoutineState | null): Promise<AutoAlternatives> {
  if (sessionCookieUnavailable()) return NO_AUTO_ALTERNATIVES;
  try {
    const res = await apiFetch(
      '/api/products/alternatives',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product, ...(routine && { routine }) }),
      },
      { timeoutMs: AUTO_TIMEOUT_MS }
    );
    if (!res.ok) return NO_AUTO_ALTERNATIVES;
    const data = (await res.json()) as { products?: unknown; credits?: unknown } | null;
    if (!Array.isArray(data?.products)) return NO_AUTO_ALTERNATIVES;
    const credits = Array.isArray(data.credits) ? data.credits.filter((c): c is PriceApiCredit => c === 'rakuten' || c === 'yahoo') : [];
    return { products: data.products as Product[], credits };
  } catch {
    return NO_AUTO_ALTERNATIVES;
  }
}
