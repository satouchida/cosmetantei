import { NextRequest, NextResponse } from 'next/server';
import { getClientIp, isRateLimited, RATE_LIMIT_MESSAGE_JA } from '@/lib/server/rate-limit';
import { parseLabelImage, readLabelImage, MAX_LABEL_IMAGE_BYTES } from '@/lib/services/label-reader';
import { apiRoute, readJsonBody, TOO_LARGE } from '@/lib/server/api-route';
import { currentSpendLimit } from '@/lib/server/usage';
import { spendLimitMessage } from '@/lib/spend-limit';

/** base64 は元の 4/3 倍。JSON の枠の分を足した上限 */
const MAX_LABEL_REQUEST_BYTES = Math.ceil((MAX_LABEL_IMAGE_BYTES * 4) / 3) + 1024;

/**
 * 成分表示の写真を文字に起こす（海外の成分表示は日本語にし、元の表記も返す）。結果はブラウザでユーザーが確認・修正してから分析する。
 * 写真と結果は保存しない
 */
async function handlePost(request: NextRequest) {
  // Gemini を呼ぶため、AI 系と同じ上限を適用
  if (await isRateLimited('ai', getClientIp(request.headers))) {
    return NextResponse.json({ error: RATE_LIMIT_MESSAGE_JA }, { status: 429 });
  }

  // 1.5MB の写真の base64 と JSON の枠に収まらない本文は、読まずに断る（ブラウザの fetch は長さを必ず送る）
  const declared = Number(request.headers.get('content-length'));
  if (!Number.isFinite(declared) || declared <= 0 || declared > MAX_LABEL_REQUEST_BYTES) {
    return NextResponse.json({ error: '画像が大きすぎます。1.5MB までの写真を選んでください。' }, { status: 413 });
  }
  // 申告された長さを信じず、上限まで読んだところでやめる（長さを偽った大きな本文で、メモリを使わせない）
  const body = await readJsonBody(request, MAX_LABEL_REQUEST_BYTES);
  if (body === TOO_LARGE) {
    return NextResponse.json({ error: '画像が大きすぎます。1.5MB までの写真を選んでください。' }, { status: 413 });
  }
  const image = parseLabelImage((body as { image?: unknown } | null)?.image);
  if (!image) {
    return NextResponse.json(
      { error: '画像を読み込めませんでした。JPEG・PNG・WebP の写真（1.5MB まで）を選んでください。' },
      { status: 400 }
    );
  }

  const result = await readLabelImage(image);
  if ('text' in result) return NextResponse.json(result);
  if (result.error === 'not_found') {
    return NextResponse.json(
      { error: '写真から成分表示を見つけられませんでした。成分表示の部分を大きく、明るく写してください。' },
      { status: 422 }
    );
  }
  // 上限で Gemini を呼べなかったとき（写真の読み取りは上限のあいだ使えない）
  const limit = currentSpendLimit();
  if (limit) {
    return NextResponse.json({ error: spendLimitMessage(limit) }, { status: 429 });
  }
  return NextResponse.json(
    { error: '写真の読み取りが一時的に使えません。成分表示を文字で入力してください。' },
    { status: 503 }
  );
}

/** ほかのサイトからの呼び出しを断り、有料の呼び出しにルート名と利用者を付ける（src/lib/server/api-route.ts） */
export const POST = apiRoute('label_read', handlePost);
