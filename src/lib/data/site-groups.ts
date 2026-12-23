/**
 * 信頼するサイトの元の一覧（docs/plans/site-trust-from-scratch.md「Plan A」「Plan B」）。オーナーが確かめて載せる
 * - SITE_GROUPS：ブランドの会社の公式サイト。会社のグループごとに、公式サイトのドメインとそのグループのブランド（brands-jp.ts の name）。
 *   公式サイトのページは、自分のグループのブランドの製品のときだけ信頼する（ほかのグループの一覧のブランドの製品は信頼しない。
 *   ブランドが一覧に無い製品は、今までどおり信頼する）。乗っ取られた・失効して買われたドメインが、ほかの会社の製品を書き換えないように
 * - SITE_RETAILERS：全成分を載せているお店・化粧品のサイト。製品ページ（productPath）だけを信頼する。vetted: true のサイトだけ。
 *   vetted: false は、ほかの出典との一致率（[trusted-sites] {"agreement"} のログ。scripts/retailer-agreement.mts）を数えるだけ
 * - 法人番号・WHOIS で確かめた結果は site-registry.json（scripts/build-site-registry.mts が書く）。確かめられなかった
 *   （status: failed）ドメインは信頼しない
 */

export interface SiteGroup {
  /** グループの ID（英小文字・ハイフン） */
  id: string;
  /** 会社・グループの名前（読む人のため。照合には使わない） */
  label: string;
  domains: readonly string[];
  /**
   * .jp でないドメインのうち、会社の .jp のサイトからのリンクで確かめるもの（ドメイン → リンクを置いているページ）。
   * build-site-registry.mts がそのページのリンクを見る
   */
  linkedFrom?: Readonly<Record<string, string>>;
  /** このグループのブランド（brands-jp.ts の name のまま）。グループの会社が日本で売っているものだけ */
  brands: readonly string[];
}

export const SITE_GROUPS: readonly SiteGroup[] = [
  {
    id: 'shiseido',
    label: '資生堂（NARS を含む）',
    // NARS の日本のサイトは資生堂が登録している（JPRS WHOIS の組織名 SHISEIDO CO. LTD。2026-12-21 の確認）
    domains: ['shiseido.co.jp', 'ipsa.co.jp', 'cledepeau-beaute.com', 'narscosmetics.jp'],
    linkedFrom: { 'cledepeau-beaute.com': 'https://www.shiseido.co.jp/' },
    brands: ['資生堂', 'エリクシール', 'アネッサ', 'dプログラム', 'HAKU', 'マキアージュ', 'インテグレート', 'アクアレーベル', 'クレ・ド・ポー ボーテ', 'イプサ', 'ベネフィーク', 'イハダ', 'NARS'],
  },
  {
    id: 'kao',
    label: '花王・カネボウ化粧品・ニベア花王',
    domains: ['kao.co.jp', 'kao.com', 'kao-kirei.com', 'kanebo-cosmetics.co.jp', 'nivea.co.jp'],
    linkedFrom: { 'kao.com': 'https://www.kao.co.jp/', 'kao-kirei.com': 'https://www.kao.co.jp/' },
    brands: ['花王', 'キュレル', 'ビオレ', 'ソフィーナ', 'エスト', 'ニベア', 'カネボウ', 'ルナソル', 'ケイト', 'コフレドール', 'フリープラス', 'スック', 'スイサイ', 'デュウ', 'アリィー', 'エビータ'],
  },
  {
    id: 'kose',
    label: 'コーセー',
    domains: ['kose.co.jp', 'decorte.com'],
    linkedFrom: { 'decorte.com': 'https://www.kose.co.jp/' },
    brands: ['コーセー', '雪肌精', 'コスメデコルテ', 'ジルスチュアート', 'エスプリーク', 'ヴィセ', 'ファシオ', '米肌', 'ONE BY KOSE', 'クリアターン', 'ソフティモ', 'アディクション', 'カルテHD'],
  },
  { id: 'pola-orbis', label: 'ポーラ・オルビスグループ', domains: ['pola.co.jp', 'orbis.co.jp', 'decencia.co.jp'], brands: ['ポーラ', 'オルビス', 'ディセンシア'] },
  { id: 'rohto', label: 'ロート製薬', domains: ['rohto.co.jp'], brands: ['ロート製薬', '肌ラボ', 'メラノCC', 'オバジ', 'エピステーム', 'スキンアクア', 'メンソレータム'] },
  { id: 'mandom', label: 'マンダム', domains: ['mandom.co.jp'], brands: ['ビフェスタ', 'ギャツビー', 'ルシード'] },
  { id: 'daiichisankyo-hc', label: '第一三共ヘルスケア', domains: ['daiichisankyo-hc.co.jp'], brands: ['ミノン', 'トランシーノ'] },
  { id: 'kobayashi', label: '小林製薬', domains: ['kobayashi.co.jp'], brands: ['ケシミン'] },
  { id: 'lion', label: 'ライオン', domains: ['lion.co.jp'], brands: ['ペア', 'ハダカラ'] },
  {
    id: 'fujifilm',
    label: '富士フイルム',
    domains: ['fujifilm.com'],
    linkedFrom: { 'fujifilm.com': 'https://www.fujifilm.co.jp/' },
    brands: ['アスタリフト'],
  },
  { id: 'kracie', label: 'クラシエ', domains: ['kracie.co.jp'], brands: ['肌美精'] },
  { id: 'meishoku', label: '明色化粧品', domains: ['meishoku.co.jp'], brands: ['明色'] },
  // B&Cラボラトリーズ（BCLカンパニー）。以前の bcl-company.co.jp は登録の無いドメインだった（2026-12-21 の確認）
  { id: 'bcl', label: 'B&Cラボラトリーズ（BCLカンパニー）', domains: ['bcl-company.jp'], brands: ['サボリーノ'] },
  { id: 'glide', label: 'グライド・エンタープライズ', domains: ['lululun.com'], brands: ['ルルルン'] },
  { id: 'yuskin', label: 'ユースキン製薬', domains: ['yuskin.co.jp'], brands: ['ユースキン'] },
  { id: 'chifure', label: 'ちふれ化粧品', domains: ['chifure.co.jp'], brands: ['ちふれ'] },
  { id: 'cezanne', label: 'セザンヌ化粧品', domains: ['cezanne.co.jp'], brands: ['セザンヌ'] },
  { id: 'ida-labo', label: '井田ラボラトリーズ', domains: ['canmake.com'], brands: ['キャンメイク'] },
  { id: 'isehan', label: '伊勢半', domains: ['isehan.co.jp'], brands: ['キスミー', 'ヒロインメイク'] },
  { id: 'ryohin', label: '良品計画', domains: ['muji.com'], brands: ['無印良品', '良品計画'] },
  { id: 'cow', label: '牛乳石鹸共進社', domains: ['cow-soap.co.jp'], brands: ['カウブランド'] },
  { id: 'matsuyama', label: '松山油脂', domains: ['matsuyama.co.jp'], brands: ['松山油脂'] },
  { id: 'imju', label: 'イミュ', domains: ['naturie-net.jp'], brands: ['イミュ', 'デジャヴュ', 'オペラ', 'ナチュリエ'] },
  { id: 'dhc', label: 'ディーエイチシー', domains: ['dhc.co.jp'], brands: ['DHC'] },
  { id: 'fancl', label: 'ファンケル', domains: ['fancl.co.jp', 'attenir.co.jp'], brands: ['ファンケル', 'アテニア'] },
  { id: 'ci-labo', label: 'シーズ・ホールディングス', domains: ['ci-labo.com'], brands: ['ドクターシーラボ'] },
  { id: 'haba', label: 'ハーバー研究所', domains: ['haba.co.jp'], brands: ['ハーバー'] },
  { id: 'etvos', label: 'エトヴォス', domains: ['etvos.com'], brands: ['エトヴォス'] },
  { id: 'shiro', label: 'シロ', domains: ['shiro-shiro.jp'], brands: ['SHIRO'] },
  { id: 'ayura', label: 'アユーラ', domains: ['ayura.co.jp'], brands: ['アユーラ'] },
  { id: 'noevir', label: 'ノエビア', domains: ['noevir.co.jp'], brands: ['ノエビア'] },
  { id: 'menard', label: '日本メナード化粧品', domains: ['menard.co.jp'], brands: ['メナード'] },
  { id: 'cbon', label: 'シーボン', domains: ['cbon.co.jp'], brands: ['シーボン'] },
  { id: 'saishunkan', label: '再春館製薬所', domains: ['saishunkan.co.jp'], brands: ['ドモホルンリンクル'] },
  { id: 'albion', label: 'アルビオン', domains: ['albion.co.jp'], brands: ['アルビオン'] },
  { id: 'naris', label: 'ナリス化粧品', domains: ['naris.co.jp'], brands: [] },
  { id: 'equipe', label: 'エキップ（RMK）', domains: ['rmkrmk.com'], brands: ['RMK'] },
  {
    id: 'loreal',
    label: '日本ロレアル',
    // ラ ロッシュ ポゼは laroche-posay.jp（以前の larocheposay.jp は登録の無いドメインだった。2026-12-21 の確認）
    domains: ['shuuemura.jp', 'lancome.jp', 'yslb.jp', 'kiehls.jp', 'laroche-posay.jp', 'maybelline.co.jp'],
    brands: ['シュウ ウエムラ', 'ランコム', 'イヴ・サンローラン', 'キールズ', 'ラ ロッシュ ポゼ', 'メイベリン', 'ロレアル パリ', 'セラヴィ'],
  },
  {
    id: 'elc',
    label: 'ELCジャパン（エスティ ローダー カンパニーズ）',
    domains: ['esteelauder.jp', 'clinique.jp', 'maccosmetics.jp', 'bobbibrown.jp'],
    brands: ['エスティ ローダー', 'クリニーク', 'M・A・C', 'ボビイ ブラウン', 'ドゥ・ラ・メール'],
  },
  { id: 'unilever', label: 'ユニリーバ・ジャパン', domains: ['unilever.co.jp'], brands: ['ユニリーバ', 'ヴァセリン', 'ポンズ', 'ダヴ'] },
  { id: 'galderma', label: 'ガルデルマ', domains: ['cetaphil.jp'], brands: ['セタフィル'] },
  { id: 'naos', label: 'NAOS JAPAN', domains: ['bioderma.jp'], brands: ['ビオデルマ'] },
  { id: 'pierre-fabre', label: 'ピエール ファーブル ジャポン', domains: ['avene.co.jp'], brands: ['アベンヌ'] },
];

export interface SiteRetailer {
  domain: string;
  label: string;
  /** 信頼する製品ページか（URL のパスと問い合わせで見る）。投稿・まとめ・特集・ランキングのページは通さない */
  productPath: (u: URL) => boolean;
  /**
   * true：製品ページを信頼する（全員で共有し、代わりの商品にも使う）。オーナーが、ほかの出典との一致率を見て決める。
   * false：ログで一致率を数えるだけ（調べた本人にだけ返す）
   */
  vetted: boolean;
}

export const SITE_RETAILERS: readonly SiteRetailer[] = [
  // LIPS：製品・色の製品ページ（投稿・まとめは利用者が書く）。オーナーの判断 2026-11-03
  { domain: 'lipscosme.com', label: 'LIPS', productPath: (u) => /^\/(?:products|product_patterns)\/\d+\/?$/.test(u.pathname), vetted: true },
  // @cosme SHOPPING：商品のページ（products/detail.php?product_id=数字）。オーナーの判断 2026-11-03
  {
    domain: 'cosme.com',
    label: '@cosme SHOPPING',
    productPath: (u) => u.pathname === '/products/detail.php' && /^\d+$/.test(u.searchParams.get('product_id') ?? ''),
    vetted: true,
  },
];
