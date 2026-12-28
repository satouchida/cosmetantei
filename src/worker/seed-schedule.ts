import { SEED_PRODUCTS } from '../lib/data/seed-products';
import { REFRESH_PER_DAY } from '../lib/services/refresh-limits';

/**
 * 毎日の予定の仕事（wrangler.toml の [triggers]）：src/lib/data/seed-products.ts の製品を1つずつ、
 * POST /api/internal/seed で保存する。始める製品は日ごとにずらす（seedStartIndex）。
 * - 自分自身への Service binding（SELF）で呼ぶ：製品ごとに別の呼び出しになり、無料プランの CPU 時間（1回 10ms）と
 *   1回の要求の費用の上限（SPEND_PER_REQUEST_USD）を、製品ごとに使える。ネットワークは通らない
 * - 失敗しても次の製品へ進む。結果は件数だけをログに出す（[seed] の行）
 * 毎日の調べ直し（runRefreshSchedule。別の予定 REFRESH_CRON）：一覧の期限の近い製品を1つずつ、最大 REFRESH_PER_DAY 回
 * 調べ直す（{ refresh: true }。[verified-refresh] の行）。調べる製品が無くなったら（'none'）やめる。
 * 自動の保存と別の予定にするのは、1回の外部への要求の上限（無料プラン 50）に、両方の呼び出しが収まらないため
 */

export interface SeedEnv {
  SELF?: { fetch: (input: string, init?: RequestInit) => Promise<Response> };
  SEED_SECRET?: string;
}

/** ホスト名は使われない（Service binding）。ログで分かるように本番の名前にしておく */
const SEED_URL = 'https://cosmetantei.app/api/internal/seed';

/** 保存できなかった製品として、ログに番号を出す結果（有料の回数が足りない・見つからない・失敗） */
const MISSING_RESULTS = new Set(['paid_limit', 'not_found', 'error', 'invalid']);

/**
 * 製品を呼ぶ順の始まりの、覚えた番号が無いときの代わり（UTC の日ごとに1つずつずらす）。ふだんは、前に有料で調べた製品の次から
 * 始める（サーバーが覚える。seeding.ts seedCursor。docs/plans/seed-coverage.md「Step 1」）
 */
export function seedStartIndex(now: number, count: number): number {
  return count > 0 ? Math.floor(now / 86_400_000) % count : 0;
}

export async function runSeedSchedule(env: SeedEnv, now = Date.now()): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  // 保存できなかった製品の番号（製品名は一覧にあるので出さない。docs/plans/seed-coverage.md「Step 2」）
  const missing: number[] = [];
  const add = (key: string) => {
    counts[key] = (counts[key] ?? 0) + 1;
  };
  const secret = (env.SEED_SECRET || '').trim();
  if (!env.SELF || secret.length < 32) {
    console.warn('[seed] skipped: the SELF service binding or SEED_SECRET (32+ characters) is missing');
    return counts;
  }
  // 始める製品：前に有料で調べた製品の次（サーバーに聞く。1回の呼び出し）。分からなければ日ごとにずらす
  const remembered = await seedStartFromServer(env.SELF, secret);
  const start = remembered !== null ? remembered % SEED_PRODUCTS.length : seedStartIndex(now, SEED_PRODUCTS.length);
  let paidIndex: number | undefined;
  for (let n = 0; n < SEED_PRODUCTS.length; n++) {
    const index = (start + n) % SEED_PRODUCTS.length;
    let result: string;
    try {
      const res = await env.SELF.fetch(SEED_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-seed-secret': secret },
        body: JSON.stringify({ index }),
      });
      const data = (await res.json().catch(() => null)) as { result?: unknown; paid?: unknown } | null;
      if (res.ok && data?.paid === true) paidIndex = index;
      result = res.ok && typeof data?.result === 'string' ? data.result : `http_${res.status}`;
      // 無料プランの CPU 時間の上限（1102）などで止まった製品が分かるように
      if (!res.ok) console.warn(`[seed] index ${index}: HTTP ${res.status}`);
    } catch (err) {
      result = 'error';
      console.warn(`[seed] index ${index}:`, err instanceof Error ? err.message : err);
    }
    add(result);
    if (MISSING_RESULTS.has(result) || result.startsWith('http_')) missing.push(index);
  }
  // paid：その日の有料の調べものを使った製品の番号
  console.log(
    `[seed] ${JSON.stringify({
      ...counts,
      start,
      ...(paidIndex !== undefined && { paid: paidIndex }),
      ...(missing.length > 0 && { missing: missing.sort((a, b) => a - b) }),
    })}`
  );
  return counts;
}

/** その日に始める製品の番号をサーバーに聞く（前に有料で調べた製品の次）。分からなければ null */
async function seedStartFromServer(self: NonNullable<SeedEnv['SELF']>, secret: string): Promise<number | null> {
  try {
    const res = await self.fetch(SEED_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-seed-secret': secret },
      body: JSON.stringify({ start: true }),
    });
    const data = (await res.json().catch(() => null)) as { start?: unknown } | null;
    return res.ok && Number.isInteger(data?.start) && (data!.start as number) >= 0 ? (data!.start as number) : null;
  } catch {
    return null;
  }
}

/** 毎日の調べ直しの予定（wrangler.toml の [triggers]。自動の保存の30分後） */
export const REFRESH_CRON = '30 18 * * *';

export async function runRefreshSchedule(env: SeedEnv): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const secret = (env.SEED_SECRET || '').trim();
  if (!env.SELF || secret.length < 32) {
    console.warn('[verified-refresh] skipped: the SELF service binding or SEED_SECRET (32+ characters) is missing');
    return counts;
  }
  for (let i = 0; i < REFRESH_PER_DAY; i++) {
    let result: string;
    try {
      const res = await env.SELF.fetch(SEED_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-seed-secret': secret },
        body: JSON.stringify({ refresh: true }),
      });
      const data = (await res.json().catch(() => null)) as { result?: unknown } | null;
      result = res.ok && typeof data?.result === 'string' ? data.result : `http_${res.status}`;
    } catch (err) {
      result = 'error';
      console.warn('[verified-refresh]', err instanceof Error ? err.message : err);
    }
    if (result === 'none') break;
    counts[result] = (counts[result] ?? 0) + 1;
  }
  console.log(`[verified-refresh] ${JSON.stringify(counts)}`);
  return counts;
}

const AUDIT_URL = 'https://cosmetantei.app/api/internal/ingredient-audit';

/**
 * 保存した製品の成分の評価を、1日分だけ Gemini に確かめさせる（src/lib/services/ingredient-audit-daily.ts）。
 * 調べ直しと同じ予定（REFRESH_CRON）で1回呼ぶ。[vars] の INGREDIENT_AUDIT_PER_DAY が 0 なら、呼ばない
 */
export async function runIngredientAudit(env: SeedEnv & { INGREDIENT_AUDIT_PER_DAY?: string }): Promise<string> {
  const secret = (env.SEED_SECRET || '').trim();
  if (!(Number(env.INGREDIENT_AUDIT_PER_DAY) > 0) || !env.SELF || secret.length < 32) return 'off';
  let result: string;
  try {
    const res = await env.SELF.fetch(AUDIT_URL, { method: 'POST', headers: { 'x-seed-secret': secret } });
    const data = (await res.json().catch(() => null)) as { result?: unknown } | null;
    result = res.ok && typeof data?.result === 'string' ? data.result : `http_${res.status}`;
  } catch (err) {
    result = 'error';
    console.warn('[ingredient-audit]', err instanceof Error ? err.message : err);
  }
  if (result !== 'ok') console.warn(`[ingredient-audit] ${result}`);
  return result;
}
