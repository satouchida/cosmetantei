import { NextResponse } from 'next/server';
import { searchCosmeticsLive, searchCosmeticsLiveWithCloseMatches } from '@/lib/services/live-cosmetics-service';
import { getServicePurposeExplanation } from '@/lib/services/query-check';
import {
  answerIngredientQuestion,
  askedIngredients,
  askedUvGroups,
  RESEARCH_PENDING_NOTE,
  SEARCH_AGAIN_LABEL,
  summarizeCloseMatches,
  summarizeProductResults,
} from '@/lib/services/chat-replies';
import { alternativeButtonLabel, classifyChatMessage, GATE_REPLIES, UV_ABSORBER_FREE_BUTTON_LABEL } from '@/lib/services/chat-gate';
import {
  AlternativeRequest,
  alternativeQuickReplies,
  alternativeRequest,
  resolveUnknownWords,
  findAlternatives,
  fitsRequestedKind,
  isAvoidanceSearch,
  summarizeAlternatives,
  typeSearchRequest,
} from '@/lib/services/alternatives-service';
import { toPriceSearchQuery } from '@/lib/services/price-service';
import { categoryFromText } from '@/lib/analyzer/product-category';
import { getClientIp } from '@/lib/server/rate-limit';
import { currentSpendLimit } from '@/lib/server/usage';
import { spendLimitMessage } from '@/lib/spend-limit';
import { ChatContext, IntentContext, priceReply, RESEARCH_BUCKETS } from './shared';

/**
 * 3. 自由入力メッセージの判定（チャットゲート）。雑談・指示の書き換え・本人の医療相談は、
 *    商品検索・Gemini を呼ばずに定型文で返す。ボタン操作（文章を含まない）は判定しない
 *    差分分析ボタンは文章を使わない。それ以外は action に関係なく、文章があれば必ず判定する
 */
export async function classifyGate({ action, userText }: ChatContext) {
  return action === 'differential' || !userText ? null : await classifyChatMessage(userText);
}

/** 3. チャットゲートの判定の結果、商品の話ではない文章と、文章のないボタン操作の残り */
export async function gateReply({ gate, action }: IntentContext) {
  if (gate && gate.scope !== 'in_scope') {
    return NextResponse.json(GATE_REPLIES[gate.scope]);
  }
  // 文章のないボタン操作で、上の分岐で処理できなかったもの（読み取れないバーコード等）
  if (!gate && action !== 'differential') {
    return NextResponse.json({
      reply: 'バーコードまたは商品を読み取れませんでした。商品名を入力するか、もう一度スキャンしてください。',
      quickReplies: ['📸 別のバーコードをスキャン', '🔍 商品名で検索する'],
    });
  }
  return null;
}

// 5. 一般テキスト入力（分岐先はチャットゲートの意図判定）

/** A. 挨拶・使い方の質問：定型の説明のみ（商品検索や Gemini は呼ばない） */
export async function greetingReply({ gate }: IntentContext) {
  if (gate?.intent !== 'greeting_or_help') return null;
  return NextResponse.json({
    reply: getServicePurposeExplanation(),
    quickReplies: [
      '🧴 肌荒れしたコスメを入力する',
      '✅ 使えるコスメを入力する',
      '📸 バーコードをスキャンする',
      '🔍 キュレルの泡洗顔を調べる',
    ],
  });
}

/** B. 成分に関する質問：一般的な成分知識の短い解説（関連商品の検索と並行して作る） */
export async function ingredientQuestionReply({ gate, userText }: IntentContext) {
  if (gate?.intent !== 'ingredient_question') return null;
  const [matchedProducts, reply] = await Promise.all([
    searchCosmeticsLive(userText, 6),
    answerIngredientQuestion(userText),
  ]);
  // 成分DBの成分なら、その成分を含まない商品を探すボタンを出す
  // 紫外線吸収剤・散乱剤のまとまりの質問なら、最初の1成分ではなく、紫外線吸収剤のまとまりを避けるボタン
  const [mentioned] = askedIngredients(userText);
  const button = askedUvGroups(userText) ? UV_ABSORBER_FREE_BUTTON_LABEL : mentioned && alternativeButtonLabel(mentioned);
  return NextResponse.json({
    reply,
    productSuggestions: matchedProducts,
    quickReplies: [...(button ? [button] : []), '📸 バーコードをスキャンする'],
  });
}

/** C. 代わりの商品探し（T3）。避ける成分は成分DBの名前か比較の候補成分だけで、検索語に文章を使わない */
export async function findAlternativeReply({ gate, userText, routine }: IntentContext) {
  if (gate?.intent !== 'find_alternative') return null;
  // アプリが知らない語（「シリコン」「下地」）は、成分か種類かを AI で確かめてから使う
  const parsed = alternativeRequest(userText, routine);
  const req = parsed && (await resolveUnknownWords(parsed));
  if (!req) {
    return NextResponse.json({
      reply:
        '避けたい成分（例：香料、エタノール）か、商品の種類（例：化粧水）を入力してください。肌荒れしたコスメを登録して原因候補の成分を絞り込むと、その成分を含まない商品を探せます。',
      quickReplies: ['🧴 肌荒れしたコスメを入力する', '🔍 商品名で検索する'],
    });
  }
  return alternativesResponse(req);
}

/** 避けたい成分を含まない商品を探して返す（代わりの商品探しと、種類だけの依頼で同じ返答） */
async function alternativesResponse(req: AlternativeRequest) {
  const { products, credits, shopCheck } = await findAlternatives(req);
  return NextResponse.json({
    reply: summarizeAlternatives(req, products, shopCheck),
    ...(products.length > 0 && { productSuggestions: products, suggestionKind: 'alternatives', alternativeCredits: credits }),
    quickReplies: alternativeQuickReplies(products, shopCheck, req),
  });
}

/** D. 価格（T4）。検索語は文章から取り出した商品名だけ。楽天・Yahoo! の API だけで調べ、保存しない */
export async function priceInquiryReply({ gate, userText, request }: IntentContext) {
  if (gate?.intent !== 'price_inquiry') return null;
  const query = toPriceSearchQuery(userText);
  return priceReply(query, getClientIp(request.headers), query ? categoryFromText(query) : undefined);
}

/** 名前の検索で見せる製品の数と、種類で絞る前に取る数 */
const SHOWN_MATCHES = 6;
const TYPE_FILTER_POOL = 18;

/**
 * E. 全入力に対する動的コスメ探索（肌トラブル・カテゴリ・成分・ブランド・製品名など）
 * Web リサーチ（有料）は商品を調べる依頼のときだけ。検索語は商品名だけを取り出して使い、チャット文は送らない
 * 最後の分岐なので、必ず返答する
 */
export async function productSearchReply({ gate, userText, routine }: IntentContext) {
  // 種類で探す依頼（「美容液ファンデ」）は、名前の Web リサーチをしない（見つからなければ種類で探し、そちらで調べる。
  // 有料の調べものを2回しない）。保存した製品の名前は今までどおり先に探す
  const byType = typeSearchRequest(userText, routine);
  // 成分を避ける依頼（「パラベン抜きの乳液」）は、名前で探さない。名前で見つかる製品は、成分が確かめられていない・避けたい成分を
  // 含むことがある。成分DBに無い避けたい語は、成分かを AI で確かめてから使う（代わりの商品探しと同じ）
  const avoidance = byType && isAvoidanceSearch(byType, userText) ? await resolveUnknownWords(byType) : null;
  if (avoidance) return alternativesResponse(avoidance);
  const webResearch = gate?.intent === 'product_lookup' && !byType;
  // 種類だけの依頼では、名前で見つかった製品のうち、その種類の物だけ（「クッションファンデ」に、名前の「ファンデ」で見つかった
  // リキッドファンデを出さない）。絞る前に多めに取る（上位がほかの形で埋まっても、合う製品を落とさない。保存した製品だけの検索）
  const { products: found, closeMatches, researchPending } = await searchCosmeticsLiveWithCloseMatches(
    userText,
    byType ? TYPE_FILTER_POOL : SHOWN_MATCHES,
    { webResearch }
  );
  const matchedProducts = byType ? found.filter((p) => fitsRequestedKind(byType, p)).slice(0, SHOWN_MATCHES) : found;
  // 種類だけの依頼で、その種類の名前の商品が無ければ、その種類の強い刺激成分を含まない商品を探す（「該当する化粧品が
  // 見つかりませんでした」で終わらせない。近い候補は種類で絞っていないので、こちらが先）
  // ここに来る依頼の成分は、含んでほしい成分（「セラミド配合の美容液」）。避ける成分にしない
  const typeRequest = matchedProducts.length === 0 && byType ? await resolveUnknownWords({ ...byType, avoid: [], known: [] }) : null;
  if (typeRequest) return alternativesResponse(typeRequest);

  // Web リサーチを待ち切れず、返答の後も調べている：そう書き、同じ検索をもう一度送るボタンを付ける
  // （2回目は保存した結果を読むだけで、費用はかからない。docs/plans/first-reply-after-research.md）
  const pending = researchPending
    ? { searchAgain: userText, quickReplies: [SEARCH_AGAIN_LABEL, '📸 バーコードで読み取る', '📝 成分表示を入力する'] }
    : null;
  if (pending && matchedProducts.length === 0) {
    return NextResponse.json({ reply: RESEARCH_PENDING_NOTE, ...pending });
  }

  // F. 商品名の入力など。合う商品が無く、検索語にあるブランドの近い製品があれば、答えではなく近い候補として見せる
  if (matchedProducts.length === 0 && closeMatches.length > 0) {
    // 上限で Web を調べられなかったときは、その理由も書く（「見つからなかった」だけにしない）
    const limit = webResearch ? currentSpendLimit(RESEARCH_BUCKETS) : null;
    return NextResponse.json({
      reply: limit ? `${spendLimitMessage(limit)}\n\n${summarizeCloseMatches(closeMatches)}` : summarizeCloseMatches(closeMatches),
      productSuggestions: closeMatches,
      quickReplies: ['🔍 具体的な商品名で再検索', '📸 バーコードをスキャンする', '📝 成分表示を入力する'],
    });
  }
  // 該当する商品が無い場合は Gemini に自由に答えさせず、定型文で返す
  if (matchedProducts.length === 0) {
    const limit = webResearch ? currentSpendLimit(RESEARCH_BUCKETS) : null;
    return NextResponse.json({
      reply: limit
        ? spendLimitMessage(limit)
        : '該当する化粧品が見つかりませんでした。ブランド名と商品名を入力するか、パッケージのバーコードを読み取るか、成分表示を入力してください。',
      quickReplies: ['🔍 具体的な商品名で再検索', '📸 バーコードをスキャンする', '📝 成分表示を入力する'],
    });
  }
  const quickReplies = [
    '🚨 この中のアイテムで肌荒れした',
    '✅ この中のアイテムは問題なく使えた',
    '📸 バーコードで読み取る',
    '🔍 別のキーワードで調べる',
  ];

  return NextResponse.json({
    reply: summarizeProductResults(matchedProducts, !!pending),
    productSuggestions: matchedProducts,
    quickReplies: pending ? [SEARCH_AGAIN_LABEL, ...quickReplies] : quickReplies,
    ...(pending && { searchAgain: pending.searchAgain }),
  });
}
