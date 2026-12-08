import { listingSearchName } from '../search/listing-name';
import { labelBrandName } from './brand-suggest';
import { cleanBrandForSearch, looseSearchKey, placeholderBarcode } from './search-link-query';

/**
 * Amazon アソシエイト・アフィリエイトリンク生成ヘルパー
 * デフォルトタグ: cosmetantei22-22（ストアID。環境変数で上書き可能。NEXT_PUBLIC_ はビルド時に埋め込まれるので、既定値も正しいタグにしておく）
 */
export const AMAZON_AFFILIATE_TAG =
  process.env.NEXT_PUBLIC_AMAZON_AFFILIATE_TAG || 'cosmetantei22-22';

/** PR のリンクを置いた場所：調べたコスメのお店のリンク・代わりの商品のカード・販売価格のカード */
export type AffiliatePlacement = 'safe' | 'alt' | 'price';

/**
 * 置いた場所ごとの Amazon のトラッキングID（アソシエイト・セントラルで作るもの。公開してよい値）。
 * Amazon のレポートで、場所ごとのクリック・売上を分けて見られる（Cookie・利用者の識別子は足さない）。
 * 空の場所は AMAZON_AFFILIATE_TAG。値を入れるときは、プライバシーポリシー第7条2.の Amazon の行にも
 * そのタグを書く（テスト 298）。docs/plans/post-launch-production-and-growth.md の Package 3
 */
export const AMAZON_PLACEMENT_TAGS: Readonly<Record<AffiliatePlacement, string>> = {
  safe: 'cosmesafe-22',
  alt: 'cosmealt-22',
  price: 'cosmeprice-22',
};

/** 置いた場所の Amazon のトラッキングID（未設定なら既定のタグ） */
export function amazonTagFor(placement: AffiliatePlacement): string {
  return AMAZON_PLACEMENT_TAGS[placement] || AMAZON_AFFILIATE_TAG;
}

/**
 * 商品名・ブランド名から Amazon.co.jp アフィリエイト検索URLを生成
 * - お店の商品名の飾り（【公式】「ポイント10倍 11月20〜21日」など）・容量・検索用の語（「崩れにくい 30代 40代 …」）は
 *   検索語に入れない（listingSearchName。Qoo10 の検索と同じ）
 * - 商品名は先頭の MAX_NAME_WORDS 語まで（検索用の語の無い、語を並べただけのお店の商品名でも見つかるように。
 *   保存した製品の名前は 5〜6 語のこともあり、「II」や色番号が落ちないよう Qoo10 の4語より多くする）
 * - brand 欄が会社名で、商品名にブランドがあれば、会社名は入れない（「第一三共ヘルスケア ミノン …」にしない）
 * - 仮のブランド名・仮の名前・会社の種類（株式会社）は入れない（docs/plans/launch-fixes-and-monetization-ui.md、Package 1.5）
 */
const MAX_NAME_WORDS = 6;

export function buildAmazonAffiliateUrl(
  brand: string,
  productName: string,
  tag: string = AMAZON_AFFILIATE_TAG
): string {
  // 名前は NFKC にそろうので、ブランドもそろえてから先頭を比べる（「ＤＨＣ」と「DHC」を重ねない）。仮のブランド名
  // （「ブランド未登録」）・会社の種類（「花王株式会社」の「株式会社」）は入れない（cleanBrandForSearch）。
  // 名前が飾りだけなら、ブランドがあればブランドだけで探す（なければ空の検索にしないよう元の文字で）。
  // 仮の名前（「製品 (JAN: 4901…)」）は名前にしない。ブランドも分からなければ JAN コードで探す
  const brandKey = cleanBrandForSearch(brand);
  const barcode = placeholderBarcode(productName);
  const searchName = barcode === null ? listingSearchName(productName) : '';
  const fallback = brandKey ? '' : barcode || productName.normalize('NFKC').trim();
  const name = (searchName || fallback)
    .split(' ')
    .slice(0, MAX_NAME_WORDS)
    .join(' ');
  // brand 欄が会社名で、飾りを外した名前にブランドがあれば、会社名もブランドも足さない（名前の中にそのブランドの書き方がある）
  const nameHasBrand = looseSearchKey(name).startsWith(looseSearchKey(brandKey)) || (!!name && !!labelBrandName(brand, name));
  const query = brandKey && !nameHasBrand ? `${brandKey} ${name}`.trim() : name;
  const encodedQuery = encodeURIComponent(query);
  return `https://www.amazon.co.jp/s?k=${encodedQuery}&tag=${encodeURIComponent(tag)}`;
}
