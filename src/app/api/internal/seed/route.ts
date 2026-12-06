import { SEED_PRODUCTS } from '@/lib/data/seed-products';
import { readJsonBody, TOO_LARGE } from '@/lib/server/api-route';
import { sameSecret } from '@/lib/server/signing';
import { withUsageRoute } from '@/lib/server/usage';
import { refreshNextProduct, rememberSeedCursor, seedCursor, seedProduct } from '@/lib/services/seeding';

/**
 * 製品を1つ自動で保存する（毎日の予定の仕事だけが呼ぶ。src/worker/seed-schedule.ts）。
 * - x-seed-secret が SEED_SECRET（wrangler secret）と同じときだけ動く。違う・未設定なら 404（あることを知らせない）
 * - ブラウザの確認（Turnstile）・利用者ごとの予算は通さない（利用者がいない）。全体の予算・1分の件数・1回の要求の
 *   上限（SPEND_PER_REQUEST_USD。Web リサーチ1回とページの読み直しが入る額）は効く。有料の Web リサーチは1日1回まで（調べ直しも別に1回）（src/lib/services/seeding.ts）
 * - 調べるのは src/lib/data/seed-products.ts の何番目か（index）だけ。検索語は外から受け取らない
 * - { refresh: true }：一覧の製品のうち、期限の近いものを1つ調べ直す（refreshNextProduct。どれを調べるかはサーバーが決める）
 * - { start: true }：その日に始める製品の番号（前に有料で調べた製品の次。無ければ null。予定の仕事が最初に聞く）
 */

const NOT_FOUND = () => new Response('Not Found', { status: 404 });
const MAX_BODY_BYTES = 256;

export async function POST(request: Request): Promise<Response> {
  const secret = (process.env.SEED_SECRET || '').trim();
  const given = request.headers.get('x-seed-secret') ?? '';
  if (secret.length < 32 || !(await sameSecret(given, secret))) return NOT_FOUND();

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  const fields =
    body !== TOO_LARGE && body && typeof body === 'object' ? (body as { index?: unknown; refresh?: unknown; start?: unknown }) : {};
  if (fields.start === true) return Response.json({ start: await seedCursor() });
  if (fields.refresh === true) {
    try {
      return Response.json(await withUsageRoute('seed', () => refreshNextProduct())());
    } catch (err) {
      console.error('[verified-refresh] failed:', err instanceof Error ? err.message : err);
      return Response.json({ error: 'failed' }, { status: 500 });
    }
  }
  const index = fields.index;
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= SEED_PRODUCTS.length) {
    return Response.json({ error: 'index' }, { status: 400 });
  }
  try {
    const outcome = await withUsageRoute('seed', () => seedProduct(SEED_PRODUCTS[index]))();
    // 有料で調べた製品の次から、次の日を始める（見つかっても、見つからなくても。要る製品に順に回す）
    if (outcome.paid) await rememberSeedCursor((index + 1) % SEED_PRODUCTS.length);
    return Response.json(outcome);
  } catch (err) {
    // 何番目かだけをログに出す（検索語は一覧にある）
    console.error(`[seed] index ${index} failed:`, err instanceof Error ? err.message : err);
    return Response.json({ error: 'failed' }, { status: 500 });
  }
}
