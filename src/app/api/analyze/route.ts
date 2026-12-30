import { NextRequest, NextResponse } from 'next/server';
import { analyzeProduct } from '@/lib/analyzer/ingredient-analyzer';
import { performDifferentialAnalysis } from '@/lib/analyzer/differential-analysis';
import { hydrateVerifiedProducts } from '@/lib/data/cosmetics-db';
import { isValidProduct, isValidProductList, isValidRoutine } from '@/lib/server/validation';
import { resolveClientProduct, resolveClientProducts, resolveClientRoutine } from '@/lib/server/client-products';
import { getClientIp, isRateLimited, RATE_LIMIT_MESSAGE_JA } from '@/lib/server/rate-limit';
import { apiRoute, readJsonBody, requirePaidSession, TOO_LARGE } from '@/lib/server/api-route';
import { analyzeProductWithAI } from '@/lib/services/ai-analysis';
import { registeredProducts } from '@/lib/services/alternatives-service';
import { withRoutineCheck } from '@/lib/services/routine-analysis';
import { isUserLabelProduct } from '@/lib/product-source';
import { currentSpendLimit } from '@/lib/server/usage';
import { spendLimitMessage } from '@/lib/spend-limit';

/** 本文の上限（チャットと同じ考え方。src/app/api/chat/route.ts の MAX_CHAT_BODY_BYTES） */
const MAX_ANALYZE_BODY_BYTES = 512 * 1024;

async function handlePost(request: NextRequest) {
  // 成分数×既知DBの計算をするため、回数を制限する（有料の呼び出しは無いので検索と同じ枠）
  if (await isRateLimited('search', getClientIp(request.headers))) {
    return NextResponse.json({ error: RATE_LIMIT_MESSAGE_JA }, { status: 429 });
  }
  try {
    const body = await readJsonBody(request, MAX_ANALYZE_BODY_BYTES);
    if (body === TOO_LARGE) return NextResponse.json({ error: '製品データが大きすぎます' }, { status: 413 });
    if (!body || typeof body !== 'object') return NextResponse.json({ error: '製品データの形式が正しくありません' }, { status: 400 });
    const { product, badProducts, safeProducts, aiEvaluate, routine: sentRoutine } = body as {
      product?: unknown;
      badProducts?: unknown;
      safeProducts?: unknown;
      /** 未評価の成分を AI で評価する（Gemini を呼ぶので AI の回数制限も使う） */
      aiEvaluate?: unknown;
      /** 比較リスト（任意。aiEvaluate のときだけ使う）。照合と代わりの商品の絞り込みだけに使い、Gemini には送らない */
      routine?: unknown;
    };

    // 入力の形式・サイズを検証（成分数×既知DBの計算量になるため上限を設ける）
    if (
      (product !== undefined && !isValidProduct(product)) ||
      (badProducts !== undefined && !isValidProductList(badProducts)) ||
      (safeProducts !== undefined && !isValidProductList(safeProducts)) ||
      (sentRoutine !== undefined && !isValidRoutine(sentRoutine))
    ) {
      return NextResponse.json({ error: '製品データの形式が正しくありません' }, { status: 400 });
    }

    // KV に保存された成分確認済みの製品を読み込み、おすすめ代替品の候補にする
    await hydrateVerifiedProducts();

    // サーバーが持っている製品は、ブラウザから送られた内容ではなくサーバーの内容を使う
    if (product && aiEvaluate === true) {
      // AI の評価だけはブラウザの確認が要る（ルールだけの比較は Cookie なしで使える）
      const unverified = await requirePaidSession(request);
      if (unverified) return unverified;
      // サーバーが持っている製品なら、送られたものとは別のオブジェクトが返る
      let resolved = await resolveClientProduct(product);
      // 別のアイソレートで見つけたばかりの製品は、このアイソレートのメモリにまだ無い。KV を早めに読み直して探す
      if (resolved === product && !isUserLabelProduct(product)) {
        await hydrateVerifiedProducts({ recheck: true });
        resolved = await resolveClientProduct(product);
      }
      const fromServer = resolved !== product;
      const fromLabel = !fromServer && isUserLabelProduct(product);
      // Gemini を呼ぶのはサーバーが持っている製品と入力した成分表示だけなので、AI の回数制限もそのときだけ使う
      if ((fromServer || fromLabel) && (await isRateLimited('ai', getClientIp(request.headers)))) {
        return NextResponse.json({ error: RATE_LIMIT_MESSAGE_JA }, { status: 429 });
      }
      const routine = sentRoutine && (await resolveClientRoutine(sentRoutine));
      const analyzed = await analyzeProductWithAI(resolved, { fromServer, registered: registeredProducts(routine) });
      // AI の評価で危険度と代わりの商品が変わるので、照合と絞り込みはそのあとで行う
      const result = withRoutineCheck(analyzed, routine);
      // 入力した成分表示を1つも評価できず、上限で断られていたら、その理由を返す（頼み直しても同じ）
      const limit = fromLabel && !result.aiEvaluation ? currentSpendLimit() : null;
      if (limit) return NextResponse.json({ error: spendLimitMessage(limit) }, { status: 429 });
      return NextResponse.json({ type: 'single', result });
    }

    if (product) {
      const result = analyzeProduct(await resolveClientProduct(product));
      return NextResponse.json({ type: 'single', result });
    }

    if (badProducts && badProducts.length > 0) {
      const diffResult = performDifferentialAnalysis(
        await resolveClientProducts(badProducts),
        await resolveClientProducts(safeProducts || [])
      );
      return NextResponse.json({ type: 'differential', result: diffResult });
    }

    return NextResponse.json({ error: '分析対象の製品データが不足しています' }, { status: 400 });
  } catch (err) {
    console.error('Analysis error:', err);
    return NextResponse.json({ error: '解析中にエラーが発生しました' }, { status: 500 });
  }
}

/**
 * ほかのサイトからの呼び出しを断り、有料の呼び出しにルート名と利用者を付ける（src/lib/server/api-route.ts）。
 * ルールだけの比較は Cookie を断った人も使えるので、セッションは AI の評価の前にだけ確かめる
 */
export const POST = apiRoute('analyze', handlePost, { requireSession: false });
