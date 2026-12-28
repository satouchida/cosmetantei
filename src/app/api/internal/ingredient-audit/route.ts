import { sameSecret } from '@/lib/server/signing';
import { withUsageRoute } from '@/lib/server/usage';
import { auditStoredIngredients } from '@/lib/services/ingredient-audit-daily';

/**
 * 保存した製品の成分の評価を、1日分だけ Gemini に確かめさせる（毎日の予定の仕事だけが呼ぶ。src/worker/seed-schedule.ts）。
 * x-seed-secret が SEED_SECRET と同じときだけ動く。違う・未設定なら 404（あることを知らせない）。本文は読まない
 */
export async function POST(request: Request): Promise<Response> {
  const secret = (process.env.SEED_SECRET || '').trim();
  const given = request.headers.get('x-seed-secret') ?? '';
  if (secret.length < 32 || !(await sameSecret(given, secret))) return new Response('Not Found', { status: 404 });
  try {
    return Response.json(await withUsageRoute('ingredient_audit', () => auditStoredIngredients())());
  } catch (err) {
    console.error('[ingredient-audit] failed:', err instanceof Error ? err.message : err);
    return Response.json({ error: 'failed' }, { status: 500 });
  }
}
