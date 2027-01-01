import { Product } from './types';

/**
 * 製品カードに出す「出典」（成分表示をどこで確かめたか）。docs/plans/gemini-role-redesign.md の Phase 7
 * - Web ページ: 読み取ったページへのリンク（https のみ）
 * - Open Beauty Facts: 製品ページへのリンク（データベースのライセンスで出典の表示が必要）
 * - パッケージの入力・AI の推定: リンクなし
 * - アプリの収録データ: 出さない
 */
export interface ProductSourceInfo {
  label: string;
  href?: string;
  /** Web 検索で見つけたページから読み取った */
  fromWebSearch: boolean;
}

const OPEN_BEAUTY_FACTS_PRODUCT = 'https://world.openbeautyfacts.org/product/';

function httpsUrl(raw: string | undefined): URL | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return null;
    // URL に埋め込まれた認証情報はリンクに含めない
    u.username = '';
    u.password = '';
    return u;
  } catch {
    return null;
  }
}

export function productSourceInfo(p: Product): ProductSourceInfo | null {
  switch (p.ingredientSource) {
    case 'web_page': {
      const u = httpsUrl(p.sourceUrl);
      return u
        ? { label: u.hostname.replace(/^www\./, ''), href: u.href, fromWebSearch: true }
        : { label: 'Webページ', fromWebSearch: true };
    }
    case 'open_beauty_facts':
      return {
        label: 'Open Beauty Facts',
        href: p.barcode && /^\d{8,14}$/.test(p.barcode) ? `${OPEN_BEAUTY_FACTS_PRODUCT}${p.barcode}` : undefined,
        fromWebSearch: false,
      };
    case 'user_label':
      return { label: 'パッケージの成分表示（入力）', fromWebSearch: false };
    case 'ai_estimate':
      return { label: 'AIによる推定', fromWebSearch: false };
    case 'shop_listing':
      // 商品ページへのリンクは楽天アフィリエイトのリンク（shopLink）のときだけ（楽天の規約）
      return { label: '楽天市場の商品説明', href: httpsUrl(p.shopLink?.href)?.href, fromWebSearch: false };
    case 'shop_yahoo':
      // 素の商品ページ（保存した製品なので、アフィリエイトのリンクは持たない）
      return { label: 'Yahoo!ショッピングの商品説明', href: httpsUrl(p.sourceUrl)?.href, fromWebSearch: false };
    default:
      return null;
  }
}

/**
 * 出典がアフィリエイトのリンクなら、その名前。楽天の商品説明へのリンクだけ（shop-ingredients.ts）。
 * Yahoo! の商品説明（保存した製品）の出典は素の商品ページなので、アフィリエイトではない
 */
export function sponsoredSourceLabel(p: Product): string | null {
  const source = productSourceInfo(p);
  return p.ingredientSource === 'shop_listing' && source?.href ? source.label : null;
}

/**
 * ユーザーが入力・撮影した成分表示の製品か。この見分け方はここだけに書く：
 * 共有のキャッシュに入れない（cosmetics-db の isShareable）・ブラウザに保存しない（current-use の isPersistable）・
 * AI の評価は少ない件数だけで、結果を共有しない（ai-analysis・dynamic-ingredient-service の evaluateLabelIngredients）
 */
export function isUserLabelProduct(p: Product): boolean {
  return p.ingredientSource === 'user_label' || p.id.startsWith('label_');
}

/**
 * お店の商品説明（出品者が書いた文）から成分を読んだ製品か（楽天・Yahoo!）。出典に「販売ページの成分表示」と出し、
 * 代わりの商品には、お店の候補として扱うときだけ使う。ブラウザに保存しない・ファイルに書き出さない（isPersistable）。
 * サーバーの一覧に入れるのは Yahoo! の分だけ（isShopListingProduct の楽天は入れない）
 */
export function isSellerTextProduct(p: Product): boolean {
  return isShopListingProduct(p) || p.ingredientSource === 'shop_yahoo';
}

/** お店の商品説明から成分を読んだ製品の ID の頭（src/lib/services/shop-ingredients.ts） */
export const SHOP_TEXT_ID_PREFIX = 'shoptext_';

/**
 * お店の商品説明から成分を読んだ製品か。楽天の規約（第10条 (9)）で保存できないので、その返答にだけ使う：
 * 共有のキャッシュに入れない（isShareable）・ブラウザに保存しない・QR コードや画像ファイルの中のデータに入れない（isPersistable）。
 * 使えるコスメなら、画像の表面にはブランド名・商品名だけを出す（isSummaryEligible）
 */
export function isShopListingProduct(p: Product): boolean {
  return p.ingredientSource === 'shop_listing' || p.id.startsWith(SHOP_TEXT_ID_PREFIX);
}

/** Yahoo! のストア（store.shopping.yahoo.co.jp/<ストア>/…）。分からなければ null */
export function yahooStore(url: string): string | null {
  try {
    const u = new URL(url);
    // ストアのページだけ（検索・製品ページなどの URL を、ストアとして数えない）
    if (u.hostname !== 'store.shopping.yahoo.co.jp') return null;
    return u.pathname.split('/')[1]?.toLowerCase() || null;
  } catch {
    return null;
  }
}
