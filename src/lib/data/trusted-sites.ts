import { Product } from '../types';
import { brandGroupOf, officialGroupOf, OFFICIAL_DOMAINS, VETTED_RETAILERS } from './site-registry';

/**
 * 全員で共有してよい Web の製品情報の出典（docs/plans/trusted-sites.md）
 * - Web のページから読んだ製品（ID が web_ で始まる）は、ここに載ったサイトのページのときだけ、
 *   共有のキャッシュ（KV の検索結果・メモリ・確認済み製品の一覧・バーコードの結果）に入れ、代わりの商品にも使う
 * - 載っていないサイトの製品は、調べた本人にだけ返す（「ほかのサイトの情報」と表示）。載っていないサイトだけの結果は保存せず、
 *   10分の印（:untrusted、UNTRUSTED_ONLY_TTL_SECONDS）の間は、同じ検索語・バーコードを調べ直さない（費用を抑える）。その間に
 *   聞かれると、本人でも見つからなかった扱いになる
 * - TRUSTED_SITES_MODE: enforce（上のとおり共有を絞る。既定で、本番もこれ）/ shadow（絞らずに、出典のホスト名と判定だけをログに出す）/
 *   off（絞らず、ログも出さない）。shadow・off は、はっきり設定したときだけ（ローカルでの確認・緊急の切り戻し）。
 *   未設定・空・知らない値は enforce（設定を書き忘れても、信頼しないサイトの製品を共有のキャッシュに入れない）
 * - 判定はホスト名（TRUSTED_PATHS のサイトは URL のパスと問い合わせも）。https で、ドメインそのものか、そのサブドメイン（look-alike の kao.co.jp.evil.example は通さない）
 * - 公式サイトのページは、そのグループのブランドの製品のときだけ信頼する（isTrustedProductSource。site-groups.ts）。
 *   ほかのグループの一覧のブランドの製品は信頼しない（docs/plans/site-trust-from-scratch.md「Plan A」）
 */

/**
 * 信頼するドメイン：ブランドの会社の公式サイト（site-groups.ts の SITE_GROUPS）と、製品ページを信頼するお店（SITE_RETAILERS の
 * vetted）。site-registry.json で確かめられなかった（failed）ドメインは除く
 */
export const TRUSTED_DOMAINS: readonly string[] = [...OFFICIAL_DOMAINS, ...VETTED_RETAILERS.map((r) => r.domain)];

/**
 * ドメインの一部のページだけを信頼するサイト。ドメイン（とサブドメイン）のページは、この判定に合う URL のときだけ信頼する。
 * お店は製品ページだけを信頼し、投稿・まとめ・特集など、ほかのページは信頼しない
 */
export const TRUSTED_PATHS: Readonly<Record<string, (u: URL) => boolean>> = Object.fromEntries(
  VETTED_RETAILERS.map((r) => [r.domain, r.productPath])
);

/**
 * 載っていても信頼しないホスト（出品者が書く商品ページ・個人の投稿・情報の提供を断っているサイト）。
 * 上の一覧のサブドメインに当たっても、こちらが優先。ページも読まない（page-search.ts）
 */
export const NEVER_TRUSTED_DOMAINS: readonly string[] = [
  // モール（お店が書く商品ページ。運営の会社はページを書かない）。Qoo10 は載せない（会社のお店が売る BtoC のモール。
  // オーナーの判断 2026-12-21）：ほかの一覧に無いサイトと同じく、読んで調べた本人にだけ返し、一致率を数える
  'amazon.co.jp',
  'rakuten.co.jp',
  'shopping.yahoo.co.jp',
  'mercari-shops.com',
  // フリマ・オークション（個人が出品する。使いかけ・期限切れ・小分け・偽物・別の版のこともあり、出品の文・写真・成分は
  // その1点のことで、製品のことではない。売れると消える。オーナーの判断 2026-12-21。ラクマは rakuten.co.jp と fril.jp）
  'mercari.com',
  'fril.jp',
  'paypayfleamarket.yahoo.co.jp',
  'auctions.yahoo.co.jp',
  'jmty.jp',
  // 個人の投稿・情報の提供を断っているサイト
  'chiebukuro.yahoo.co.jp',
  'cosmetic-info.jp',
  'ameblo.jp',
  'note.com',
];

export type TrustedSitesMode = 'off' | 'shadow' | 'enforce';

export function trustedSitesMode(): TrustedSitesMode {
  const mode = (process.env.TRUSTED_SITES_MODE || '').trim().toLowerCase();
  return mode === 'shadow' || mode === 'off' ? mode : 'enforce';
}

const matchesDomain = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

/** 出典のホスト名（https のときだけ。小文字、末尾の「.」なし）。URL でなければ null */
export function sourceHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    // 決まったポート以外は、同じホストの別のサービスかもしれないので信頼しない
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return null;
    return parsed.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
}

/**
 * 信頼しないと決めたホスト（NEVER_TRUSTED_DOMAINS：出品者が書く店のページ・個人の投稿）の URL か。どのモードでも、ここの製品は
 * 共有せず、ページも読まない（docs/plans/never-trusted-sources.md）
 */
export function isNeverTrustedSource(url: string | undefined): boolean {
  // 信頼するかの判定（sourceHost）より広く：http・ポート付きの URL でも、ホストが当たれば信頼しない
  if (!url) return false;
  try {
    return isNeverTrustedHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function isNeverTrustedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return NEVER_TRUSTED_DOMAINS.some((d) => matchesDomain(h, d));
}

/** 共有してよいサイトの URL か（TRUSTED_PATHS のサイトは製品ページか見る） */
export function isTrustedSource(url: string | undefined): boolean {
  const host = sourceHost(url);
  if (!host) return false;
  if (NEVER_TRUSTED_DOMAINS.some((d) => matchesDomain(host, d))) return false;
  if (!TRUSTED_DOMAINS.some((d) => matchesDomain(host, d))) return false;
  const path = Object.entries(TRUSTED_PATHS).find(([d]) => matchesDomain(host, d))?.[1];
  return !path || path(new URL(url!));
}

/** 一覧のドメインのうち、host が当たるもの（そのものか、そのサブドメイン） */
function listedDomainOf(host: string, domains: readonly string[]): string | undefined {
  return domains.find((d) => matchesDomain(host, d));
}

/**
 * 公式サイトのページの製品が、ほかのグループのブランドの製品か（site-groups.ts の SITE_GROUPS）。
 * そのときは信頼しない（乗っ取られた・失効して買われたドメインが、ほかの会社の製品を書き換えないように）。
 * お店・ブランドが一覧に無い製品は当たらない（公式サイトのまま信頼する。新しいブランドのページを止めないため。
 * オーナーの判断 2026-12-21）
 */
export function isOtherGroupsBrand(url: string | undefined, brandField: string | undefined): boolean {
  const host = sourceHost(url);
  if (!host) return false;
  const domain = listedDomainOf(host, OFFICIAL_DOMAINS);
  const group = domain ? officialGroupOf(domain) : undefined;
  const brandGroup = brandGroupOf(brandField);
  return !!group && !!brandGroup && brandGroup !== group;
}

type SourceFields = Pick<Product, 'id'> & Partial<Pick<Product, 'sourceUrl' | 'ingredientSource' | 'sharedSource' | 'brand'>>;

/** 製品の出典を信頼するか（URL が信頼するサイトで、公式サイトなら自分のグループのブランドの製品） */
export function isTrustedProductSource(p: SourceFields): boolean {
  return isTrustedSource(p.sourceUrl) && !isOtherGroupsBrand(p.sourceUrl, p.brand);
}

/**
 * Web のページから読んだ製品か（web-research.ts の toProduct が ID の頭に web_ を付ける）。
 * 出典の URL・web_page の印がある製品も含める（ID の付け方が変わっても、判定から漏らさない）
 */
export function isWebPageProduct(p: SourceFields): boolean {
  return p.id.startsWith('web_') || p.ingredientSource === 'web_page' || !!p.sourceUrl;
}

/** Web 検索で見つけたページを読んで作った製品か（toProduct の ID の頭 web_ と、web_page の印） */
function isReadWebPage(p: SourceFields): boolean {
  return p.id.startsWith('web_') || p.ingredientSource === 'web_page';
}

/**
 * 全員で共有してよい製品か。enforce のときだけ、Web の製品を信頼するサイトのものに絞る。
 * sharedSource: false（サーバーが「共有しない」と決めた製品。出典の URL が後から信頼するサイトに変わっても）は共有しない
 */
export function mayShareWebProduct(p: SourceFields): boolean {
  if (p.sharedSource === false) return false;
  // Web 検索で読んだ出品者の店のページ・個人の投稿は、shadow でも共有しない（楽天の API の商品説明と同じく、確かめた成分表示ではない）。
  // お店の API で作る製品（Yahoo! の商品説明の shop_yahoo。出典は販売ページ）は、それぞれの決まりのまま
  if (isReadWebPage(p) && isNeverTrustedSource(p.sourceUrl)) return false;
  return !isWebPageProduct(p) || trustedSitesMode() !== 'enforce' || isTrustedProductSource(p);
}

/**
 * shadow・enforce のとき、Web の製品の出典の判定をログに出す（ホスト名だけ。検索語・商品名・成分は出さない）。
 * task: どの調べもので見つけたか（research・alternatives・barcode）
 */
export function logSourceTrust(products: SourceFields[], task: string): void {
  if (trustedSitesMode() === 'off') return;
  for (const p of products) {
    if (!isWebPageProduct(p)) continue;
    const host = sourceHost(p.sourceUrl) ?? 'unknown';
    console.log(`[trusted-sites] ${JSON.stringify({ trusted: isTrustedProductSource(p), host, task })}`);
  }
}
