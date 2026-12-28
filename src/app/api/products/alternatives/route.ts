import { NextRequest, NextResponse } from 'next/server';
import { hydrateVerifiedProducts } from '@/lib/data/cosmetics-db';
import { getClientIp, isRateLimited, RATE_LIMIT_MESSAGE_JA } from '@/lib/server/rate-limit';
import { apiRoute, readJsonBody, TOO_LARGE } from '@/lib/server/api-route';
import { currentClients } from '@/lib/server/usage';
import { isValidProduct, isValidRoutine } from '@/lib/server/validation';
import { resolveClientProduct, resolveClientRoutine } from '@/lib/server/client-products';
import { alternativeRequestFromProduct, findAlternatives } from '@/lib/services/alternatives-service';

/**
 * 代わりの商品が1つも無い分析カードで、自動でお店を探す（利用者はボタンを押していない）。
 * - 楽天・Yahoo! の無料の商品検索を1回ずつだけ。AI・有料の調べもの・Web の検索はしない（findAlternatives の background）
 * - お店に送るのは種類の名前と決まった語だけ（カードのボタンと同じ。商品名・成分表示は送らない）
 * - 楽天・Yahoo! の回数は全員で1分 50 回まで。この検索はその半分まで（SPEND_BACKGROUND_SHARE）で、残りは押した利用者のために空けておく。
 *   1人で使い切らせないよう、IP とセッションのそれぞれでも数える（ブランドの製品一覧と同じ上限）
 * - 結果はサーバーに保存しない
 */
const MAX_BODY_BYTES = 512 * 1024;
const EMPTY = { products: [], credits: [] };

async function handlePost(request: NextRequest) {
  const session = currentClients().find((c) => c.kind === 'session' || c.kind === 'new_session')?.key;
  if (
    (await isRateLimited('shop', getClientIp(request.headers))) ||
    (session !== undefined && (await isRateLimited('shop_session', session)))
  ) {
    return NextResponse.json({ error: RATE_LIMIT_MESSAGE_JA, ...EMPTY }, { status: 429 });
  }
  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (body === TOO_LARGE) return NextResponse.json(EMPTY, { status: 413 });
  const { product: sentProduct, routine: sentRoutine } = (body && typeof body === 'object' ? body : {}) as { product?: unknown; routine?: unknown };
  if (!isValidProduct(sentProduct) || (sentRoutine !== undefined && !isValidRoutine(sentRoutine))) {
    return NextResponse.json(EMPTY, { status: 400 });
  }
  await hydrateVerifiedProducts();
  const product = await resolveClientProduct(sentProduct);
  const routine = sentRoutine && (await resolveClientRoutine(sentRoutine));
  const { products, credits } = await findAlternatives(alternativeRequestFromProduct(product, routine), undefined, { background: true });
  return NextResponse.json({ products, credits }, { headers: { 'Cache-Control': 'no-store' } });
}

export const POST = apiRoute('auto_alternatives', handlePost);
