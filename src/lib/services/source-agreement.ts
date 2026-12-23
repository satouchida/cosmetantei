import type { Product } from '../types';
import { SITE_RETAILERS, type SiteRetailer } from '../data/site-groups';
import { isNeverTrustedSource, isTrustedProductSource, sourceHost, trustedSitesMode } from '../data/trusted-sites';
import { ingredientListsAgree, isJapaneseIngredientList, MIN_COMPARED_ITEMS } from '../search/ingredient-agreement';
import { isSameProduct, normalJan } from '../search/product-identity';

/**
 * 信頼しないサイトの全成分表示が、ほかの出典と同じだったかをログに出す（docs/plans/site-trust-from-scratch.md「Plan B」）。
 * 1行：[source-agreement] {"agreement":true|false,"host":"…","basis":"trusted"|"retailer"}。ホスト名と、同じだったかだけ
 * （検索語・商品名・成分は出さない）。scripts/retailer-agreement.mts がお店ごとの一致率にする。共有するかの判定は変えない
 * - basis "trusted"：同じ製品（isSameProduct）の、信頼するサイトのページ
 * - basis "retailer"：同じ JAN コードの製品の、別のお店（SITE_RETAILERS の別のドメイン）のページ
 * - 比べないもの：TRUSTED_SITES_MODE=off、モール・フリマ（NEVER_TRUSTED_DOMAINS）、全成分が少ない・英語の一覧
 */
export function logSourceAgreement(products: readonly Product[], retailers: readonly SiteRetailer[] = SITE_RETAILERS): void {
  if (trustedSitesMode() === 'off') return;
  const comparable = products.filter(isComparable);
  const trusted = comparable.filter(isTrustedProductSource);
  const logged = new Set<string>();
  for (const p of comparable) {
    if (isTrustedProductSource(p) || isNeverTrustedSource(p.sourceUrl)) continue;
    const host = sourceHost(p.sourceUrl);
    if (!host || logged.has(host)) continue;
    const reference = trusted.find((t) => isSameProduct(t, p));
    const basis = reference ? 'trusted' : 'retailer';
    const other = reference ?? otherRetailerCopy(p, host, comparable, retailers);
    if (!other) continue;
    logged.add(host);
    const agreement = ingredientListsAgree(p.ingredients, other.ingredients);
    console.log(`[source-agreement] ${JSON.stringify({ agreement, host, basis })}`);
  }
}

function isComparable(p: Product): boolean {
  return (
    !!p.sourceUrl &&
    Array.isArray(p.ingredients) &&
    p.ingredients.length >= MIN_COMPARED_ITEMS &&
    isJapaneseIngredientList(p.ingredients)
  );
}

const retailerOf = (host: string, retailers: readonly SiteRetailer[]) =>
  retailers.find((r) => host === r.domain || host.endsWith(`.${r.domain}`));

/** 同じ JAN コードの製品の、別のお店のページ（どちらも SITE_RETAILERS のお店のとき） */
function otherRetailerCopy(p: Product, host: string, products: readonly Product[], retailers: readonly SiteRetailer[]): Product | undefined {
  const jan = normalJan(p.barcode);
  const retailer = retailerOf(host, retailers);
  if (!jan || !retailer) return undefined;
  return products.find((q) => {
    const otherHost = sourceHost(q.sourceUrl);
    const other = otherHost ? retailerOf(otherHost, retailers) : undefined;
    return q !== p && !!other && other !== retailer && normalJan(q.barcode) === jan;
  });
}
