import { shopSearchQuery } from './search-link-query';

/**
 * @cosme SHOPPING のアフィリエイトリンク（リンクシェア・ジャパンのリンクビルダー。ディープリンク）。
 * 「Qoo10で探す」と同じく、商品名での検索結果のページへリンクする（PR の表示の中に置く）。価格のカードの
 * @cosme SHOPPING の商品ページも同じ形で包む（shops.ts の shopLink）。
 *
 * リンクは、@cosme SHOPPING のページのアドレスを murl に入れたもの。id はサイトコード、mid は @cosme SHOPPING の
 * 広告主の番号（どちらも公開してよい値。リンクビルダーで作ったリンクと同じ値。オーナー 2026-12-08）。
 * リンクコードに付くインプレッション計測の画像（ad.linksynergy.com）は、ページを表示しただけでリンクシェアに
 * 送信するので使わない（成果の計測には関係しない。リンクシェアの FAQ「リンクコードに関する注意点」）。
 * リンクを開いたときだけ、リンクシェア・@cosme SHOPPING に送信される（プライバシーポリシー第7条2.・同意の画面）。
 */
const DEEPLINK = 'https://click.linksynergy.com/deeplink?id=/wOt58ozHfY&mid=14050&murl=';
/** @cosme SHOPPING の検索結果のページ（name が空）。末尾に検索語を足す */
const COSME_SEARCH = 'https://www.cosme.com/products/list.php?name=';

/** @cosme SHOPPING のページ（商品ページ・検索結果のページ）を、リンクシェアのアフィリエイトリンクで包む */
export function wrapCosmeAffiliateUrl(pageUrl: string): string {
  // ページのアドレスを murl の値としてもう1回エンコードする（リンクシェアが1回戻してから @cosme へ移る）
  return DEEPLINK + encodeURIComponent(pageUrl);
}

/** @cosme SHOPPING の検索結果のページ（サイトの検索欄と同じ形）。検索語が作れないときは null */
export function buildCosmeSearchUrl(brand: string, productName: string): string | null {
  const query = shopSearchQuery(brand, productName);
  return query && COSME_SEARCH + encodeURIComponent(query);
}

/** 商品名・ブランド名から、@cosme SHOPPING の検索結果へのアフィリエイトリンクを作る。検索語が作れないときは null（リンクを出さない） */
export function buildCosmeAffiliateUrl(brand: string, productName: string): string | null {
  const searchUrl = buildCosmeSearchUrl(brand, productName);
  return searchUrl && wrapCosmeAffiliateUrl(searchUrl);
}
