import { isKnownGenericTerm } from './brand-check';
import { resolveBrand, SEED_INDEX } from './brand-suggest';

/** 検索語の分け方（挨拶・相談、コスメ以外の検索、一般名詞）。どの検索にも使う */

/**
 * ユーザー入力が「挨拶」や「サービスへの一般的な相談・質問」であるかを判定
 */
export function isGreetingOrConsultation(text: string): boolean {
  if (!text) return false;
  const clean = text.replace(/\u3000/g, ' ').trim().toLowerCase();

  // 単に化粧品名やブランド名が含まれている場合は挨拶ではない
  const hasCosmeticIndicator = /(化粧水|乳液|クリーム|洗顔|美容液|リップ|下地|日焼け止め|バーム|セラム)/i.test(clean);
  if (hasCosmeticIndicator) {
    return false;
  }

  // 挨拶フレーズ
  const greetings = /^(こんにちは|こんばんは|おはよう|はじめまして|初めまして|お疲れ様|おつかれ|hello|hi|hey)[\s!！?？〜~]*$/i;
  if (greetings.test(clean)) return true;

  // 一般的な相談・目的質問フレーズ
  const consultationQuestions =
    /(何ができる|使い方|どう使えばいい|教えて|相談|肌荒れした|肌が荒れた|助けて|どうすればいい|何から始めればいい|ここはどこ|サービス内容)/i;
  if (consultationQuestions.test(clean)) return true;

  return false;
}

/**
 * 挨拶や相談に対する、サービスの目的説明とコスメ名入力促進メッセージ
 */
export function getServicePurposeExplanation(): string {
  return `こんにちは！コスメ探偵へようこそ。

コスメ探偵は、化粧品の全成分から、肌荒れの原因になりうる成分の候補を調べるツールです。肌荒れしたコスメと使えるコスメの全成分を比べて、肌荒れしたコスメにだけ入っている成分（香料、エタノール、一部の防腐剤や紫外線吸収剤など）を候補として絞り込みます。

【使い方】
1. 化粧品名（例：「キュレル 泡洗顔料」「ちふれ 口紅」）を入力するか、バーコードを読み取ります。
2. 商品が表示されたら「肌荒れした」か「使えている」を選んで、比較リストに追加します。
3. 「肌荒れの原因候補を調べる」を押すと、原因候補が表示されます。続けて、その成分を含まない商品（PR）も探せます。

※化粧品選びの参考情報であり、医療上の診断ではありません。肌に異常があるときは皮膚科専門医にご相談ください。

まずは、肌荒れした化粧品名か、お使いのコスメの名前を入力してみてください。下のボタンからも始められます。`;
}

/**
 * 化粧品の製品ではない話題の語（会社・株・求人・芸能・医療・食べ物・サプリ・暗号資産・美容室など）。検索語にも、製品名・ブランド欄にも使う。
 * 製品名にもある語（お店の商品名の「ランキング」「おすすめ」「崩れない」、「皮膚科医監修」「ステロイド不使用」、ブランド欄の「株式会社」）は入れない
 */
const NON_COSMETIC_TOPIC =
  /(株価|配当|年収|会長|社長|役員|歴史|求人|バイト|採用|会社概要|本社|工場|cm\s*(?:女優|俳優|モデル)|芸能人|治し方|原因|食べ物|サプリ|病院|病気|病名|治療|市販薬|処方薬|wiki|wikipedia|リップル|リップス(?![ティクリ])|暗号資産|仮想通貨|ヘアサロン|美容室)/i;

/** 検索の目的の語（買う場所・使い方・比べ方・口コミ・値段・疑問）。検索語だけに使う（お店の商品名にはよくある） */
const SEARCH_INTENT =
  /(誰|どなた|店舗|どこで買える|売ってない|どこに売ってる|取扱店|販売店|売り場|ドラッグストア|薬局|通販|amazon|楽天|ショップ|ストア|公式|メルカリ|フリマ|皮膚科|ステロイド|順番|タイミング|どっち|違い|比較|選び方|塗り方|使い方|使用方法|落とし方|洗い方|朝と夜|塗る順番|口コミ|評判|レビュー|ブログ|アットコスメ|知恵袋|評価|ランキング|おすすめ|人気色|オワコン|ステマ|効果|効かない|効く|荒れる|荒れた|崩れる|毛穴落ち|モロモロ|ブルベ|イエベ|パーソナルカラー|色選び|似てる|ジェネリック|代用|類似|危険性|発がん|副作用|安全性|英語|意味|とは|無料|プレゼント|懸賞|いくら|定価|値段|安く|セール|クーポン|落とし穴|メンズ.*おすすめ|高校生|中学生|小学生|年代|年齢層|どうやって|どれがいい|すみしょう|かずのすけ|youtuber|youtube)/i;

/**
 * 空白・区切り・句読点で区切った1語が「〜ない」「多い」「モデル」（「化粧水 合わない」「リップ 落ちない？」「刺激 少ない」「ちふれ モデル」）。
 * 語の途中なら製品名（「落ちないリップ」「洗い流さないトリートメント」「限定モデル」）
 */
const STANDALONE_INTENT_WORD =
  /(?:^|[\s\-_・/])(?:[^\s\-_・/?？!！。.、,…]*ない|多い|モデル)(?=[\s\-_・/?？!！。.、,…]|$)/;

/** 末尾の語が肌悩み・検索の単語だけの非製品クエリ（「泡洗顔 角栓」「炭 洗顔 テカリ」） */
const NOISE_SUFFIX = /[\s\-_・/](少ない|多い|すみしょう|かずのすけ|角栓|黒ずみ|いちご鼻|テカリ|皮脂)$/i;

/**
 * 末尾の肌質・肌悩みの語（「炭 洗顔 敏感 肌」「泡洗顔 炭酸泡」）。一覧のブランドで始まる検索は製品を探している
 * （「ミノン 敏感肌」「無印良品 化粧水 敏感肌」）ので、そのときは除かない
 */
const SKIN_CONCERN_SUFFIX = /[\s\-_・/](敏感\s*肌|乾燥\s*肌|脂性\s*肌|混合\s*肌|ニキビ|赤み|炭酸\s*泡|炭酸\s*洗顔|毛穴汚れ)$/i;

/** 単一の抽象語やカテゴリ名単体のみ（例: 「リップ」「洗顔」単体で商品名がないもの） */
const BARE_CATEGORY = /^(リップ|口紅|洗顔|化粧水|乳液|クリーム|美容液|日焼け止め|ファンデーション|コスメ|スキンケア)$/;

const cleanText = (text: string) => text.replace(/\u3000/g, ' ').toLowerCase().trim();

/**
 * 非コスメのGoogle検索クエリ・ノイズワードの判定（検索語に使う）
 */
export function isNonCosmeticSearchQuery(text: string): boolean {
  if (!text) return true;
  const clean = cleanText(text);
  if (NON_COSMETIC_TOPIC.test(clean) || SEARCH_INTENT.test(clean) || STANDALONE_INTENT_WORD.test(clean)) return true;
  if (NOISE_SUFFIX.test(clean)) return true;
  if (SKIN_CONCERN_SUFFIX.test(clean) && !resolveBrand(clean, SEED_INDEX)) return true;
  return BARE_CATEGORY.test(clean);
}

/**
 * 製品名・ブランド欄が製品のものでないか（空・化粧品ではない話題の語・種類の語だけ）。検索の目的の語は見ない：
 * お店の商品名の「ランキング1位」「崩れない」「ブルベ」、ブランド欄の「花王株式会社」は製品のもの
 */
export function isNonCosmeticProductText(text: string): boolean {
  const clean = cleanText(text);
  return !clean || NON_COSMETIC_TOPIC.test(clean) || BARE_CATEGORY.test(clean);
}

/** 製品名に検索の目的の語があるか（口コミ・まとめの記事の題、「通販」「アットコスメ」）。お店の商品名にはよくあるので、お店の商品には使わない */
export function namesSearchIntent(text: string): boolean {
  return SEARCH_INTENT.test(cleanText(text));
}

/**
 * 化粧品の一般名詞であるかの同期判定（語彙チェック＋判定済みブランドのキャッシュ）
 * ブランド判定の本体は brand-check.ts の judgeBrands（非同期）
 */
export function isGenericCosmeticTerm(text: string): boolean {
  return isKnownGenericTerm(text);
}
