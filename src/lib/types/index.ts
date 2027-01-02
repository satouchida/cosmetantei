export type CountryOrigin = 'JP' | 'KR' | 'US' | 'EU';

export type IngredientRiskLevel = 
  | 'safe'            // 🟢 刺激の報告が少ない成分
  | 'low_caution'     // 🟡 軽度の注意（個人差あり）
  | 'moderate_irritant'// 🟠 敏感肌には刺激になりやすい
  | 'high_irritant'   // 🔴 高リスクアレルゲン等
  | 'active_caution'  // 🟣 高濃度アクティブ成分（併用・バリア機能低下時に注意）
  | 'unknown';        // ⚪ 未評価（既知DB・推論ルールに該当せず、安全性を判断できない）

export const INGREDIENT_RISK_LEVELS: IngredientRiskLevel[] = [
  'safe',
  'low_caution',
  'moderate_irritant',
  'high_irritant',
  'active_caution',
  'unknown',
];

export type IngredientCategory = 
  | 'fragrance'          // 合成香料
  | 'essential_oil'      // 精油・植物エキス系アレルゲン
  | 'drying_alcohol'     // 乾燥性アルコール・揮発性成分
  | 'sulfate'            // 強力な陰イオン界面活性剤
  | 'preservative'       // 防腐剤・抗菌剤
  | 'uv_filter'          // 紫外線吸収剤
  | 'potent_active'      // レチノール・ピーリング酸・高濃度VC
  | 'soothing'           // 肌を整える成分（CICA、アラントイン等）
  | 'barrier_support'    // うるおいを保つ成分（セラミド、コレステロール等）
  | 'moisturizer'        // 保湿成分（ヒアルロン酸、グリセリン等）
  | 'other';

/**
 * お店の検索語に足す「〇〇フリー」の語の並べる順（検索語は2つまでなので、先のものが残る）
 * - common: お店の商品名によく書かれる語（無香料・アルコールフリー等）
 * - preservative: 防腐剤の語（common を押し出さない）
 * - narrow: 商品名にあまり書かれない語（BGフリー等。ほかの語を押し出さない）
 */
export type ShopSearchPriority = 'common' | 'preservative' | 'narrow';

/** その成分を避けるときの、お店の検索語 */
export interface ShopSearchTerm {
  term: string;
  priority: ShopSearchPriority;
  /**
   * 注意の無い商品が足りないとき、1回だけ代わりに使う広い語。null は語を外す（種類だけで探す）。
   * 無ければ広げない（よく書かれる語）。同じ term の項目は、同じ値にする
   */
  broaderTerm?: string | null;
}

export interface KnownIngredient {
  id: string;
  nameJa: string;
  nameEn: string;
  aliases: string[];
  category: IngredientCategory;
  riskLevel: IngredientRiskLevel;
  reasonJa: string;
  sensitiveSkinAdviceJa: string;
  /** 記述の根拠（規制・安全性評価・論文）。成分DB（ingredients-db.ts）の項目では必須 */
  sources?: ReferenceLink[];
  /** 記述を出典と照合した日（YYYY-MM-DD）。成分DBの項目では必須 */
  reviewedAt?: string;
  /** AI の評価・解説の根拠の種類（AI が書いたもの。id が ai_ の項目だけ） */
  evidenceJa?: string;
  /** お店の検索語。成分DBの項目では必須 */
  shopSearch?: ShopSearchTerm;
}

export interface ReferenceLink {
  title: string;
  url: string;
}

/**
 * 全成分データの出所
 * - open_beauty_facts: Open Beauty Facts に登録された成分表示
 * - user_label: ユーザーがパッケージから入力した成分表示
 * - web_page: Web 検索で見つけたページ（ブランド公式・販売店）の成分表示を Gemini が読み取ったもの。
 *   読み取ったページの URL を sourceUrl に持つ
 * - ai_estimate: Gemini による推定。おすすめ代替品には使わない
 * - shop_listing: 楽天市場の商品説明（出品者が書いた文）から読み取った成分表示（src/lib/services/shop-ingredients.ts）。
 *   楽天の規約で保存できないので、その返答にだけ使う（共有のキャッシュ・ブラウザの保存・書き出しに入れない）。
 *   確認済みとはしない（代わりの商品に使わない）
 * - shop_yahoo: Yahoo!ショッピングの商品説明（出品者が書いた文）から読み取った成分表示。自動の保存（src/lib/services/seeding.ts）
 *   で、成分を確かめた製品の一覧に保存する（オーナーの判断 2026-10-26）。一覧に入れてから30日まで、出典のリンクと
 *   クレジットを付けて出し、ブラウザの保存・書き出したファイルには入れない（LINEヤフー共通利用規約 8.1・8.3。
 *   オーナーの判断 2026-10-31）。shop_listing と同じく確認済みとはしない（代わりの商品には、お店の候補として扱うときだけ使う）
 */
export type IngredientSource = 'open_beauty_facts' | 'user_label' | 'web_page' | 'ai_estimate' | 'shop_listing' | 'shop_yahoo';

/** お店の商品検索の製品の id の頭（src/lib/services/shop-lineup.ts が付け、候補のカードが見分ける） */
export const SHOP_ID_PREFIX = 'shop_';

export interface Product {
  id: string;
  name: string;
  brand: string;
  country: CountryOrigin;
  category: 'cleanser' | 'toner' | 'serum' | 'cream' | 'sunscreen' | 'mask' | 'lip' | 'foundation' | 'other';
  barcode?: string;
  imageUrl?: string;
  isQuasiDrug?: boolean; // 医薬部外品
  activeIngredientsJa?: string[]; // 医薬部外品の有効成分
  ingredients: string[]; // 全成分リスト（医薬部外品は有効成分以外の「その他の成分」）
  /** 医薬部外品の「他 n成分」（企業秘密として名称が表示されていない成分の数） */
  undisclosedIngredientCount?: number;
  /** 成分表示を読み取った方式の版（label-parser の LABEL_FORMAT）。古い分け方で保存された製品を見分ける */
  labelFormat?: number;
  /** 英語（INCI 名）の全成分表示を日本語の名前に訳したときの元の一覧（ingredient-translate） */
  ingredientsEn?: string[];
  descriptionJa?: string;
  fragranceFree?: boolean;
  alcoholFree?: boolean; // エタノールフリー
  uvAbsorberFree?: boolean; // 紫外線吸収剤フリー（紫外線散乱剤は入っていてもよい）
  amazonSearchUrl?: string; // Amazonアフィリエイトリンク
  isEstimatedFromMarketplaces?: boolean; // Amazon/Sephora/Olive Young/Rakuten等のオンライン情報から補完
  ingredientSource?: IngredientSource;
  /** 製品情報・成分表示の出典ページ（ingredientSource が web_page のとき） */
  sourceUrl?: string;
  /** お店の商品検索の製品の価格（API が返したまま。保存しない）。variant: その価格の商品の本体・詰替用と容量 */
  shopPrice?: { yen: number; taxIncluded: boolean | null; variant?: ListingVariant };
  /** お店の商品検索の製品の商品ページ。アフィリエイト ID が設定されていればアフィリエイトリンク（sponsored） */
  shopLink?: { href: string; sponsored: boolean };
  /**
   * 代わりの商品のうち、香料・精油・アルコールの強い刺激成分（避けると言われていない種類）を含む商品の、その成分の表示名。
   * カードに注意として出す（analyzer/alternative-gate.ts の alternativeCautions）。表示だけに使う
   */
  cautionIngredients?: string[];
  /**
   * shopLink が楽天の出品のとき、同じ商品の Yahoo!ショッピングの出品（JAN コードと名前で確かめたものだけ）。表示だけに使い、
   * 保存しない（docs/plans/alternatives-live-review-2026-11-23.md「Step 6」）
   */
  yahooLink?: { href: string; sponsored: boolean };
  /**
   * false: 信頼するサイト（src/lib/data/trusted-sites.ts）ではないページから読んだ製品。調べた本人にだけ返し、
   * 共有のキャッシュに入れない。画面に「ほかのサイトの情報」と出す（表示だけに使い、サーバーは信用しない）
   */
  sharedSource?: false;
  /**
   * ページに書かれた種類の語（パンくず・JSON-LD の category などから、種類の語だけ。「クレンジング」「口紅」）。名前に種類の語が
   * 無い製品（「サンシビオ H2O」）の種類・下位の種類を読むのに使う（analyzer/product-category.ts kindWords。40文字まで）
   */
  kindText?: string;
  /**
   * 製品名の読み（カタカナ）。Web のページを読んだとき、AI が名前と一緒に返す（「潤浸保湿 乳液」→ ジュンシンホシツ ニュウエキ）。
   * 漢字の名前を、ひらがな・カタカナ・ローマ字の検索で見つけるのに使う（docs/plans/same-phrase-any-script.md「Step 4」。100文字まで）
   */
  nameReading?: string;
  /**
   * 同じ製品の、容量・詰替用の違う写し（別のサイトで調べた「大サイズボトル 300ml」など）。チャットの答えのカードで
   * 選べるようにする（src/lib/search/product-copies.ts）。表示だけに使い、リストに入れる・送る製品には付けない
   */
  sizeVariants?: Product[];
}

/**
 * 分析結果の成分に付ける、当たった成分（成分DB・ルール・AI）の項目。画面で使う項目だけ（名前・説明・評価・分類は
 * AnalyzedIngredient の normalizedJa・reasonJa・riskLevel・category にある）。作るのは toMatchedIngredientSummary
 */
export interface MatchedIngredientSummary {
  /** 成分DBの id。ルールの推論は dyn_、AI は ai_ で始まる */
  id: string;
  nameEn: string;
  sensitiveSkinAdviceJa: string;
  /** AI の評価・解説の根拠の種類（id が ai_ の項目だけ） */
  evidenceJa?: string;
}

export interface AnalyzedIngredient {
  rawName: string;
  normalizedJa: string;
  matchedKnown?: MatchedIngredientSummary;
  riskLevel: IngredientRiskLevel;
  isSuspect: boolean;
  category: IngredientCategory;
  reasonJa?: string;
  /** 医薬部外品の有効成分として表示されている */
  isActive?: boolean;
  /** 日本の化粧品基準（別表）に載っている成分の、配合の禁止・上限（化粧品のみ。医薬部外品には付けない） */
  jpStandard?: { table: string; textJa: string; notAllowedHere: boolean; referenceUrl: string };
  /** 表示指定成分（医薬部外品で名前の表示が義務付けられている成分。平成12年厚生省告示第332号） */
  jpDesignated?: { nameJa: string; textJa: string; references: ReferenceLink[] };
  /** 表示指定成分のため「軽度の注意」で表示している（成分DB・ルールの評価は「刺激の報告が少ない」）。総合判定には数えない */
  raisedForLabel?: true;
  /** 小麦由来の成分（「（小麦由来）」の注記、または名前に小麦・コムギ・wheat が入る） */
  wheatDerived?: boolean;
  /** 成分DBとルールで評価できず、AI が評価した（誤りを含みうる） */
  aiEvaluated?: boolean;
  /** 「AIでさらに詳しく調べる」で AI の解説を付けた（ブラウザだけで付ける） */
  aiExplained?: boolean;
}

export interface ProductAnalysisResult {
  product: Product;
  ingredients: AnalyzedIngredient[];
  riskCounts: {
    safe: number;
    low_caution: number;
    moderate_irritant: number;
    high_irritant: number;
    active_caution: number;
    unknown: number;
  };
  overallRiskLevel: 'safe' | 'caution' | 'warning' | 'insufficient_data'; // insufficient_data: 評価できる成分データが不足
  summaryJa: string;
  warningsJa: string[];
  soothingHighlightsJa: string[];
  safeAlternatives?: Product[]; // 刺激成分を含まないおすすめ代替品
  /** 成分表示の読み方の注意（医薬部外品の記載順・非表示の成分） */
  labelNotesJa?: string[];
  /** 日本の化粧品基準で、この種類の化粧品に配合できない成分が表示されている（見出しを「刺激になりやすい成分なし」にしない） */
  outsideJpStandard?: boolean;
  /** 成分表示の読み方の出典（医薬部外品の名称リスト・表示の基本方針） */
  labelReferences?: ReferenceLink[];
  isEstimatedFromMarketplaces?: boolean;
  dataSourceDisclaimer?: string;
  /** 未評価の成分を AI で評価し直した結果（もう一度 AI に頼まない） */
  aiEvaluation?: { evaluatedCount: number };
  /** 比較リストとの照合（1つの製品の分析すべて。比べるリストが無ければ付けない） */
  routineCheck?: RoutineCheckResult;
}

/** 分析した製品と、比較リスト（肌荒れしたコスメの原因候補・今も使っているコスメ）との照合の結果 */
export interface RoutineCheckResult {
  /** 比べた、成分の分かる製品の数（分析した製品そのものは数えない） */
  badCount: number;
  currentCount: number;
  /** 成分が分からず比べられなかった製品の数 */
  notComparedCount: number;
  /** 分析した製品そのものが「肌荒れしたコスメ」に登録されている（「重なりなし」とだけ言わない） */
  registeredAsBad: boolean;
  /** 使えるコスメと比べて原因候補を絞り込んだか */
  narrowed: boolean;
  /** 分析した製品にも入っている原因候補（刺激の報告が少ない成分は入れない） */
  matchedCulprits: { nameJa: string; foundInProducts: string[] }[];
  /** 分析した製品を含む組み合わせの注意だけ。products は分析した製品を除いた相手の製品名 */
  pairFindings: PairFinding[];
}

export interface CulpritIngredient {
  /** 成分DBの id（成分DBの成分だけ。成分図鑑のページへのリンクに使う） */
  ingredientId?: string;
  nameJa: string;
  nameEn: string;
  riskLevel: IngredientRiskLevel;
  category: IngredientCategory;
  reasonJa: string;
  foundInProducts: string[];
  absenceConfirmedInSafeCount: number;
}

/** 製品をまたぐ組み合わせの注意（pair-rules.ts） */
export interface PairFinding {
  id: 'retinoid_with_salicylic' | 'exfoliant_overlap' | 'fragrance_overlap';
  titleJa: string;
  textJa: string;
  /** 当てはまる製品名 */
  products: string[];
  /** 当てはまる成分（成分表示の名前） */
  ingredients: string[];
  sources: ReferenceLink[];
}

/** 今使っている製品の組み合わせチェックの結果 */
export interface CurrentUseCheckResult {
  /** 調べた製品名 */
  productNames: string[];
  findings: PairFinding[];
  /** 3か月以上前に追加した製品の名前（ブラウザが付ける。サーバーは追加した日を知らない） */
  staleProductNames?: string[];
}

export interface DifferentialAnalysisResult {
  /** 比べた肌荒れしたコスメ・使えるコスメ（成分が分かる製品だけ） */
  badProducts: Product[];
  safeProducts: Product[];
  /** 登録されているが、成分が分からないため比べなかった製品（無ければ付けない） */
  notComparedProducts?: Product[];
  /** 肌荒れしたコスメだけに入っている成分（刺激の報告が少ない成分も含む。見せるときは splitCulprits で分ける） */
  culprits: CulpritIngredient[];
  /** 肌荒れした製品を一緒に使っていた場合の、組み合わせの注意 */
  pairFindings?: PairFinding[];
  sharedIngredients: string[];
  summaryJa: string;
  adviceJa: string[];
  safeAlternatives: Product[]; // 原因候補の成分と強い刺激成分を含まない、同じ種類の商品（香料・精油・アルコールは避ける種類だけ外し、ほかは cautionIngredients で注意）
}

/** 販売ページで確認した価格（T4。楽天・Yahoo! の API だけ。保存しない。price-service.ts） */
export interface PriceOffer {
  /** 販売している店（楽天・Yahoo! の出店者名など） */
  shop: string;
  /** モールの名前（楽天市場・Yahoo!ショッピング） */
  marketplace: string;
  productName: string;
  priceYen: number;
  /** 税込と書かれていれば true、税抜なら false、書かれていなければ null */
  taxIncluded: boolean | null;
  /** 価格を確かめた商品ページ */
  sourceUrl: string;
  /** 開くリンク。アフィリエイト ID が設定されていればアフィリエイトリンク */
  href: string;
  /** href がアフィリエイトリンクか（PR 表示・rel="sponsored"） */
  sponsored: boolean;
  /**
   * 本体・詰替用と容量（成分は同じなので同じ製品の価格として出し、どれの価格かを価格の横に書く）。
   * 本体だけで容量も1つの結果には付けない。前の返答の価格には無い
   */
  variant?: ListingVariant;
}

/** お店の商品の、同じ製品の中の種類（商品名から読む。src/lib/search/listing-name.ts） */
export interface ListingVariant {
  /** 詰替用・つけかえ用・レフィル */
  refill: boolean;
  /** 容量（「180mL」「50g」）。商品名に1つだけ書かれているとき */
  size?: string;
  /** 商品名に容量が2つ以上ある（「40ml / 50ml / 70ml 選択」）。どの容量の価格か分からない（docs/plans/price-sibling-products.md） */
  choice?: boolean;
  /** 前の処方の出品（「旧品」「旧処方」）。成分が今の製品と違うことがあるので、最も安い価格に入れない（docs/plans/old-formula-listings.md） */
  oldFormula?: boolean;
}

/** 価格の取得に使った API（API の利用規約で、表示にクレジットが必要） */
export type PriceApiCredit = 'rakuten' | 'yahoo';

export interface PriceResult {
  productQuery: string;
  /** unavailable: お店の API で調べられなかった（「価格が無い」とは区別する） */
  status: 'ok' | 'unavailable';
  /** 安い順。確認できた価格が無ければ空 */
  offers: PriceOffer[];
  /** 調べた日時（ISO 8601） */
  checkedAt: string;
  amazonUrl: string;
  /** 表示している価格の取得に使った API */
  credits: PriceApiCredit[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  productSuggestions?: Product[];
  /** productSuggestions が、原因成分を含まない代わりの商品 */
  suggestionKind?: 'alternatives';
  /** 代わりの商品にお店の商品があるときに表示するクレジット */
  alternativeCredits?: PriceApiCredit[];
  singleAnalysis?: ProductAnalysisResult;
  differentialAnalysis?: DifferentialAnalysisResult;
  /** differentialAnalysis がサンプル（例）の比較（カードに「サンプル」と書く） */
  sample?: true;
  currentUseCheck?: CurrentUseCheckResult;
  safeAlternatives?: Product[];
  priceResult?: PriceResult;
  quickReplies?: string[];
  /** 「🔄 全成分をもう一度確かめる」で送る検索（返答の後も全成分を調べている商品の検索。docs/plans/first-reply-after-research.md） */
  searchAgain?: string;
  /** 失敗の吹き出し（返答と見分けがつく形で出す） */
  isError?: boolean;
}

export interface UserRoutineState {
  /** 使えるコスメのうち、今も使っている製品（組み合わせチェックに使う。docs/plans/two-lists.md） */
  currentlyUsing: Product[];
  badProducts: Product[];    // 肌荒れしたコスメ
  safeProducts: Product[];   // 使えるコスメ（すべて。以前使っていた製品も）
}
