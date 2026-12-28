import 'server-only';
/**
 * 製品を調べたときの成分の見直し。成分DBの名前と完全には一致せず、名前の一部・名前の形のルールで評価した成分だけを、
 * 応答を返したあとに Gemini に確かめさせる（「ピロ亜硫酸Na」を洗浄成分と説明する、といった誤りを見つけるため）。
 * どのルールにも当たらない「未評価」の成分は、分析カードがもう Gemini に評価させている（dynamic-ingredient-service.ts）ので聞かない。
 *
 * - **評価は変えない・応答を待たせない。** 合わないところは KV に残し、運営者だけが /owner で見る
 * - 1つの名前は1回だけ。評価か説明が変わったときだけ聞き直す（KV が届く前の1分ほどは、同じ名前をもう一度聞くことがある）
 * - 1日に聞く名前の数は [vars] の INGREDIENT_LOOKUP_CHECKS_PER_DAY（0・未設定なら動かない）。数は KV で数えるので、同時に調べると
 *   少し超えることがある。厳密な上限は全体の予算（SPEND_BUDGET_USD）
 * - 対象は、サーバーが持っている製品だけで、成分もサーバーの写しを使う。利用者が入力・撮影した成分表示は保存しない決まり
 *   （プライバシーポリシー）なので入らない
 * - 費用はサイトの負担。訪問者の1日の上限には数えず、セッションを確かめない単一製品の分析でも動く（ブラウザが選べるのは
 *   サーバーが持つ製品だけで、名前ごとに1回・1日の数までなので、呼び出しを増やせない）
 */
import { knownIngredientByName, labelIngredients } from '../analyzer/ingredient-match';
import { normalizeName } from '../analyzer/ingredient-rules';
import { Finding } from '../ingredient-finding';
import { cacheGetJSONStrict, cachePutJSONStrict, hasSharedCache } from '../server/cache';
import { serverCopy } from '../server/client-products';
import { runAfterResponse } from '../server/cloudflare';
import { utcDay } from '../server/spend-cap-core';
import { withUsageRoute } from '../server/usage';
import { Product } from '../types';
import { isEvaluableIngredientName } from './dynamic-ingredient-service';
import { isGeminiConfigured } from './gemini-client';
import { appLabel, askGemini, AUDIT_BATCH_SIZE, findingsOf, IngredientLabel, labelHash, twoRatingFindings } from './ingredient-audit';
import { AuditState, lookupChecksPerDay, MAX_FINDINGS, STATE_KEY, STATE_TTL_SECONDS, toState } from './ingredient-audit-state';

/** 1つの製品で聞く名前の数の上限（同時に3回の呼び出し）。残りは、次にその製品を調べたとき */
const MAX_NAMES_PER_LOOKUP = 3 * AUDIT_BATCH_SIZE;
/** 応答のあとに続けられるのは約30秒なので、保存の時間を残して打ち切る */
const TIMEOUT_MS = 20_000;
/** 覚えておく名前の数の上限（古い順に忘れる） */
const MAX_NAMES = 5000;

/** 聞いている途中の名前（同じアイソレートで同時に調べたとき、2回聞かない） */
const asking = new Set<string>();

/** 名前の一部・名前の形のルールで評価した成分（成分DBの名前そのもの・未評価は除く） */
export function guessedLabels(product: Pick<Product, 'ingredients' | 'activeIngredientsJa'>): IngredientLabel[] {
  const labels = new Map<string, IngredientLabel>();
  for (const { raw } of labelIngredients(product as Product)) {
    const name = raw.normalize('NFKC').trim();
    if (labels.has(name) || !isEvaluableIngredientName(name) || knownIngredientByName(normalizeName(name))) continue;
    const label = appLabel(name);
    if (label.risk !== 'unknown') labels.set(name, label);
  }
  return [...labels.values()];
}

/** 調べた製品の成分を、応答のあとに確かめる。止めてあれば何もしない */
export function checkAfterLookup(product: Product): void {
  if (lookupChecksPerDay() === 0) return;
  // 利用者の予算・要求の上限と分ける（訪問者の分を使わない）
  void runAfterResponse(withUsageRoute('ingredient_lookup_check', () => checkLookedUpIngredients(product.id))());
}

export type LookupCheck = { result: 'off' | 'not_held' | 'nothing_new' | 'daily_limit' | 'unavailable' } | { result: 'ok'; asked: number; answered: number; found: number };

export async function checkLookedUpIngredients(productId: string, now = Date.now()): Promise<LookupCheck> {
  const limit = lookupChecksPerDay();
  if (limit === 0) return { result: 'off' };
  if (!isGeminiConfigured() || (process.env.NODE_ENV === 'production' && !(await hasSharedCache()))) return { result: 'unavailable' };
  const product = serverCopy(productId);
  if (!product) return { result: 'not_held' };
  const guessed = guessedLabels(product).filter((l) => !asking.has(l.name));
  if (guessed.length === 0) return { result: 'nothing_new' };

  const today = utcDay(now);
  const dayKey = `ingredient-lookup-check:day:${today}`;
  const mine: string[] = [];
  try {
    // 読めない・書けないなら、有料の呼び出しをしない（同じ名前を何度も聞かないように）
    const { names } = toState(await cacheGetJSONStrict<unknown>(STATE_KEY));
    const wanted = guessed.filter((l) => names[l.name]?.[0] !== labelHash(l) && !asking.has(l.name)).slice(0, MAX_NAMES_PER_LOOKUP);
    if (wanted.length === 0) return { result: 'nothing_new' };
    for (const { name } of wanted) {
      asking.add(name);
      mine.push(name);
    }
    const used = Number(await cacheGetJSONStrict<unknown>(dayKey)) || 0;
    const toAsk = wanted.slice(0, Math.max(0, limit - used));
    if (toAsk.length === 0) return { result: 'daily_limit' };
    // 呼び出しの前に数える（途中で打ち切られても、数え忘れない）
    await cachePutJSONStrict(dayKey, used + toAsk.length, 2 * 24 * 60 * 60);

    const batches = Array.from({ length: Math.ceil(toAsk.length / AUDIT_BATCH_SIZE) }, (_, i) => toAsk.slice(i * AUDIT_BATCH_SIZE, (i + 1) * AUDIT_BATCH_SIZE));
    const checked: { label: IngredientLabel; findings: Finding[]; inci: string }[] = [];
    await Promise.all(
      batches.map(async (batch) => {
        const answers = await askGemini(batch, { timeoutMs: TIMEOUT_MS });
        // 答えの無い名前は確かめた印を付けない（次に調べたときにまた聞く）
        batch.forEach((label, i) => {
          const answer = answers?.[i];
          if (answer) checked.push({ label, findings: findingsOf(label, answer), inci: answer.inci });
        });
      })
    );
    const fresh = [...checked.flatMap((c) => c.findings), ...twoRatingFindings(checked, appLabel)];
    if (checked.length > 0) await remember(checked.map((c) => c.label), fresh, today);
    const run = { result: 'ok' as const, asked: toAsk.length, answered: checked.length, found: fresh.length };
    // 成分名は出さない（件数だけ）
    console.log(`[ingredient-lookup-check] ${JSON.stringify(run)}`);
    return run;
  } catch (err) {
    console.error('[ingredient-lookup-check] failed:', err instanceof Error ? err.message : err);
    return { result: 'unavailable' };
  } finally {
    for (const name of mine) asking.delete(name);
  }
}

/**
 * 確かめた名前と指摘を、読み直した記録に足す（聞いている間に、ほかの製品の分が書かれているかもしれない）。
 * ほぼ同時に書いて片方が消えても、その名前は確かめた印も消えるので、次に調べたときに聞き直す
 */
async function remember(labels: IngredientLabel[], fresh: Finding[], today: string): Promise<void> {
  const state = toState(await cacheGetJSONStrict<unknown>(STATE_KEY));
  const askedAgain = new Set(labels.map((l) => l.name));
  const names: AuditState['names'] = Object.fromEntries(Object.entries(state.names).filter(([name]) => !askedAgain.has(name)));
  for (const l of labels) names[l.name] = [labelHash(l), today];
  const kept = Object.fromEntries(Object.entries(names).slice(-MAX_NAMES));
  const findings = [...fresh, ...state.findings.filter((f) => !askedAgain.has(f.name))].slice(0, MAX_FINDINGS);
  await cachePutJSONStrict(STATE_KEY, { names: kept, findings } satisfies AuditState, STATE_TTL_SECONDS);
}
