import { Product } from '../types';

/**
 * 全員で共有してよい Web の製品情報の出典（docs/plans/trusted-sites.md）
 * - Web のページから読んだ製品（ID が web_ で始まる）は、ここに載ったサイトのページのときだけ、
 *   共有のキャッシュ（KV の検索結果・メモリ・確認済み製品の一覧・バーコードの結果）に入れ、代わりの商品にも使う
 * - 載っていないサイトの製品は、調べた本人にだけ返す（「ほかのサイトの情報」と表示）
 * - TRUSTED_SITES_MODE: off（今までどおり）/ shadow（今までどおり動き、出典のホスト名と判定だけをログに出す）/
 *   enforce（上のとおり共有を絞る）。既定は off
 * - 判定はホスト名（TRUSTED_PATHS のサイトは URL のパスと問い合わせも）。https で、ドメインそのものか、そのサブドメイン（look-alike の kao.co.jp.evil.example は通さない）
 */

/**
 * ブランドの会社の公式サイト（ドメイン）。会社ごと。src/lib/data/brands-jp.ts のブランドの会社のうち、
 * 公式サイトのドメインを確かめたものだけ。お店（ドラッグストアの通販など）は shadow のログを見て、
 * 全成分を載せているか確かめてから足す
 */
export const TRUSTED_DOMAINS: readonly string[] = [
  // 資生堂（エリクシール・アネッサ・dプログラム・HAKU・マキアージュほか）
  'shiseido.co.jp',
  'ipsa.co.jp',
  'cledepeau-beaute.com',
  // 花王・カネボウ（キュレル・ビオレ・ソフィーナ・エストほか）
  'kao.co.jp',
  'kao.com',
  // 花王の公式ショップ（My Kao Mall。docs/plans/small-data-fixes.md「Step 2」）
  'kao-kirei.com',
  'kanebo-cosmetics.co.jp',
  'nivea.co.jp',
  // コーセー（雪肌精・コスメデコルテ・ヴィセほか）
  'kose.co.jp',
  'decorte.com',
  // ポーラ・オルビスグループ
  'pola.co.jp',
  'orbis.co.jp',
  'decencia.co.jp',
  // ロート製薬（肌ラボ・メラノCC・スキンアクアほか）
  'rohto.co.jp',
  // マンダム・第一三共ヘルスケア（ミノン・トランシーノ）・小林製薬・ライオン・富士フイルム（アスタリフト）・クラシエ（肌美精）
  'mandom.co.jp',
  'daiichisankyo-hc.co.jp',
  'kobayashi.co.jp',
  'lion.co.jp',
  'fujifilm.com',
  'kracie.co.jp',
  // 手頃なスキンケア・メイク
  'meishoku.co.jp',
  'bcl-company.co.jp',
  'lululun.com',
  'yuskin.co.jp',
  'chifure.co.jp',
  'cezanne.co.jp',
  'canmake.com',
  'isehan.co.jp',
  'muji.com',
  'cow-soap.co.jp',
  // 松山油脂（Mマーク・リーフ&ボタニクス。製品は store.matsuyama.co.jp）・イミュ（ナチュリエ）。2026-12-06 に確かめた
  'matsuyama.co.jp',
  'naturie-net.jp',
  // 通販・専門のブランド
  'dhc.co.jp',
  'fancl.co.jp',
  'attenir.co.jp',
  'ci-labo.com',
  'haba.co.jp',
  'etvos.com',
  'shiro-shiro.jp',
  'ayura.co.jp',
  'noevir.co.jp',
  'menard.co.jp',
  'cbon.co.jp',
  'saishunkan.co.jp',
  'albion.co.jp',
  'naris.co.jp',
  // 海外ブランドの日本の公式サイト
  'rmkrmk.com',
  'shuuemura.jp',
  'lancome.jp',
  'esteelauder.jp',
  'clinique.jp',
  'yslb.jp',
  'narscosmetics.jp',
  'maccosmetics.jp',
  'bobbibrown.jp',
  'kiehls.jp',
  'larocheposay.jp',
  'unilever.co.jp',
  // 2026-12-06 に確かめたブランドの公式サイト（docs/plans/trusted-sites.md「Brand domains checked for Package 1.5」）
  // ガルデルマ（セタフィル）・NAOS JAPAN（ビオデルマ）・ピエール ファーブル ジャポン（アベンヌ）・日本ロレアル（メイベリン）
  'cetaphil.jp',
  'bioderma.jp',
  'avene.co.jp',
  'maybelline.co.jp',
  // 化粧品の情報・通販のサイト（製品ページに全成分を載せている。オーナーの判断 2026-11-03）
  'lipscosme.com',
  'cosme.com',
];

/**
 * ドメインの一部のページだけを信頼するサイト。ドメイン（とサブドメイン）のページは、この判定に合う URL のときだけ信頼する。
 * 製品ページだけを信頼し、投稿・まとめ・特集など、ほかのページは信頼しない
 */
export const TRUSTED_PATHS: Readonly<Record<string, (u: URL) => boolean>> = {
  // LIPS：製品・色の製品ページ（投稿・まとめは利用者が書く）
  'lipscosme.com': (u) => /^\/(?:products|product_patterns)\/\d+\/?$/.test(u.pathname),
  // @cosme SHOPPING：商品のページ（products/detail.php?product_id=数字）
  'cosme.com': (u) => u.pathname === '/products/detail.php' && /^\d+$/.test(u.searchParams.get('product_id') ?? ''),
};

/**
 * 載っていても信頼しないホスト（出品者が書く商品ページ・個人の投稿・情報の提供を断っているサイト）。
 * 上の一覧のサブドメインに当たっても、こちらが優先
 */
export const NEVER_TRUSTED_DOMAINS: readonly string[] = [
  'amazon.co.jp',
  'rakuten.co.jp',
  'shopping.yahoo.co.jp',
  'chiebukuro.yahoo.co.jp',
  'mercari.com',
  'cosmetic-info.jp',
  'ameblo.jp',
  'note.com',
];

export type TrustedSitesMode = 'off' | 'shadow' | 'enforce';

export function trustedSitesMode(): TrustedSitesMode {
  const mode = (process.env.TRUSTED_SITES_MODE || '').trim().toLowerCase();
  return mode === 'shadow' || mode === 'enforce' ? mode : 'off';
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

type SourceFields = Pick<Product, 'id'> & Partial<Pick<Product, 'sourceUrl' | 'ingredientSource' | 'sharedSource'>>;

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
  return !isWebPageProduct(p) || trustedSitesMode() !== 'enforce' || isTrustedSource(p.sourceUrl);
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
    console.log(`[trusted-sites] ${JSON.stringify({ trusted: isTrustedSource(p.sourceUrl), host, task })}`);
  }
}
