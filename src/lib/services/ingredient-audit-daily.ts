import 'server-only';
/**
 * 公開中のサイトの成分の見直し（毎日少しずつ）。保存した製品の成分名のうち、人が出典と照合した評価（成分DBの名前と完全に一致）が
 * 無いもの＝名前の一部でDBに当たった・名前の形のルールで決めた・Gemini が評価した・未評価のものを、Gemini に確かめさせる。
 *
 * - **評価は変えない。** 合わないところは KV に残し、運営者だけが /owner で見る
 * - 1日に聞く名前の数は [vars] の INGREDIENT_AUDIT_PER_DAY（0・未設定なら動かない）。1つの名前は1回だけ聞き、評価か説明が
 *   変わったときだけ聞き直す。全体の予算（SPEND_BUDGET_USD）・1分の件数・1回の要求の上限も効く
 * - 対象は、サーバーが持っている製品（Web ページ・Open Beauty Facts・Yahoo! の成分表示）だけ。利用者が入力・撮影した成分表示は
 *   保存していないので入らない
 * - Gemini が付けた評価（ai）も見るが、同じ Gemini が確かめるので、見落としはそのまま残りやすい
 */
import { verifiedIndexEntries } from '../data/cosmetics-db';
import { openFindings } from '../data/ingredient-decisions';
import { isPlaceholderIngredient, knownIngredientByName } from '../analyzer/ingredient-match';
import { normalizeName } from '../analyzer/ingredient-rules';
import { Finding } from '../ingredient-finding';
import { cacheGetJSON, cacheGetJSONStrict, cachePutJSON, cachePutJSONStrict, hasSharedCache } from '../server/cache';
import { utcDay } from '../server/spend-cap-core';
import { isEvaluableIngredientName, sharedEvaluationOf } from './dynamic-ingredient-service';
import { isGeminiConfigured } from './gemini-client';
import { appLabel, askGemini, AUDIT_BATCH_SIZE, AUDIT_VERSION, findingsOf, IngredientLabel, labelHash, toLabel, twoRatingFindings } from './ingredient-audit';

const STATE_KEY = `ingredient-audit:v${AUDIT_VERSION}`;
const STATE_TTL_SECONDS = 180 * 24 * 60 * 60;
/** 設定できる1日の数の上限（1回の要求の上限 SPEND_PER_REQUEST_USD と、60 秒までに始める決まりに収まる数） */
export const MAX_AUDIT_PER_DAY = 100;
/** 1日に評価を計算する名前の数の上限（CPU 時間の上限のため）。残りは次の日 */
const MAX_LABELED_PER_DAY = 300;
/** 確かめ済みの名前のうち、評価が変わっていないかを1日に見る数（古い順） */
const RECHECKED_PER_DAY = 60;
const MAX_FINDINGS = 300;
const CONCURRENCY = 2;

interface AuditState {
  /** 確かめた名前 → [評価の指紋, 確かめた日（UTC）] */
  names: Record<string, [string, string]>;
  findings: Finding[];
}

function toState(raw: unknown): AuditState {
  const v = raw as Partial<AuditState> | null;
  return {
    names: v?.names && typeof v.names === 'object' ? v.names : {},
    findings: Array.isArray(v?.findings) ? v.findings : [],
  };
}

export function auditPerDay(): number {
  const raw = (process.env.INGREDIENT_AUDIT_PER_DAY || '').trim();
  return /^\d{1,4}$/.test(raw) ? Math.min(Number(raw), MAX_AUDIT_PER_DAY) : 0;
}

/** 画面に出る評価（成分DB → ルール → ルールで未評価なら、保存済みの Gemini の評価） */
async function siteLabel(name: string): Promise<IngredientLabel> {
  const label = appLabel(name);
  if (label.source === 'db' || label.risk !== 'unknown') return label;
  const evaluated = await sharedEvaluationOf(name);
  return evaluated && evaluated.riskLevel !== 'unknown' ? toLabel(name, evaluated, 'ai') : label;
}

/** 保存した製品の成分名（新しい製品から。同じ表記は1つ） */
async function storedNames(now: number): Promise<string[]> {
  const entries = (await verifiedIndexEntries(now)).sort((a, b) => b.savedAt - a.savedAt);
  const names = new Set<string>();
  for (const { product } of entries) {
    for (const raw of [...product.ingredients, ...(product.activeIngredientsJa ?? [])]) {
      const name = raw.normalize('NFKC').trim();
      if (isEvaluableIngredientName(name) && !isPlaceholderIngredient(name)) names.add(name);
    }
  }
  return [...names];
}

export type AuditRun = { result: 'off' | 'already_done' | 'unavailable' } | { result: 'ok'; asked: number; answered: number; found: number; left: number };

/** 1日分。毎日の予定の仕事が1回呼ぶ（src/worker/seed-schedule.ts） */
export async function auditStoredIngredients(now = Date.now()): Promise<AuditRun> {
  const limit = auditPerDay();
  if (limit === 0) return { result: 'off' };
  if (!isGeminiConfigured() || (process.env.NODE_ENV === 'production' && !(await hasSharedCache()))) return { result: 'unavailable' };
  const today = utcDay(now);
  const dayKey = `ingredient-audit:day:${today}`;
  let state: AuditState;
  try {
    // 呼び出しの前に印を付ける（途中で止まっても、同じ日に2回は聞かない）。読めない・書けないなら、有料の呼び出しをしない
    if (await cacheGetJSONStrict<boolean>(dayKey)) return { result: 'already_done' };
    state = toState(await cacheGetJSONStrict<unknown>(STATE_KEY));
    await cachePutJSONStrict(dayKey, true, 2 * 24 * 60 * 60);
  } catch (err) {
    console.error('[ingredient-audit] state unreadable; skipping:', err instanceof Error ? err.message : err);
    return { result: 'unavailable' };
  }

  const stored = await storedNames(now);
  const inUse = new Set(stored);
  // もう無い製品の名前は忘れる
  const names: AuditState['names'] = Object.fromEntries(Object.entries(state.names).filter(([name]) => inUse.has(name)));

  const toAsk: IngredientLabel[] = [];
  // 1. 評価が変わったもの（ルールを直した・Gemini の評価が入れ替わった）
  const oldest = Object.entries(names).sort(([, a], [, b]) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)).slice(0, RECHECKED_PER_DAY);
  for (const [name, [hash]] of oldest) {
    if (toAsk.length >= limit) break;
    const label = await siteLabel(name);
    if (labelHash(label) !== hash) toAsk.push(label);
    else names[name] = [hash, today];
  }
  // 2. まだ確かめていないもの
  const unseen = stored.filter((name) => !(name in names));
  let looked = 0;
  for (const name of unseen) {
    if (toAsk.length >= limit || looked >= MAX_LABELED_PER_DAY) break;
    looked++;
    if (knownIngredientByName(normalizeName(name))) {
      // 成分DBの名前そのもの：人が出典と照合した評価なので聞かない
      names[name] = [labelHash(appLabel(name)), today];
      continue;
    }
    toAsk.push(await siteLabel(name));
  }

  const checked: { label: IngredientLabel; findings: Finding[]; inci: string }[] = [];
  const queue = Array.from({ length: Math.ceil(toAsk.length / AUDIT_BATCH_SIZE) }, (_, i) => toAsk.slice(i * AUDIT_BATCH_SIZE, (i + 1) * AUDIT_BATCH_SIZE));
  let failed = false;
  const worker = async () => {
    for (let batch = queue.shift(); batch && !failed; batch = queue.shift()) {
      const answers = await askGemini(batch);
      // 答えの無い名前は確かめた印を付けない（次の日にまた聞く）
      if (!answers) failed = true;
      else batch.forEach((label, i) => answers[i] && checked.push({ label, findings: findingsOf(label, answers[i]!), inci: answers[i]!.inci }));
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  for (const { label } of checked) names[label.name] = [labelHash(label), today];
  const fresh = [...checked.flatMap((c) => c.findings), ...twoRatingFindings(checked, appLabel)];
  const askedAgain = new Set(checked.map((c) => c.label.name));
  const kept = state.findings.filter((f) => inUse.has(f.name) && !askedAgain.has(f.name));
  await cachePutJSON(STATE_KEY, { names, findings: [...fresh, ...kept].slice(0, MAX_FINDINGS) } satisfies AuditState, STATE_TTL_SECONDS);

  const run = { result: 'ok' as const, asked: toAsk.length, answered: checked.length, found: fresh.length, left: stored.filter((n) => !(n in names)).length };
  // 成分名は出さない（件数だけ）
  console.log(`[ingredient-audit] ${JSON.stringify(run)}`);
  return run;
}

/** 運営者に見せる、まだ確かめていない指摘。評価・説明が変わったもの、「このままでよい」と決めたものは出さない */
export async function currentFindings(): Promise<{ on: boolean; checked: number; findings: Finding[] }> {
  const state = toState(await cacheGetJSON<unknown>(STATE_KEY, { fresh: true }));
  const open: Finding[] = [];
  for (const f of openFindings(state.findings)) if (labelHash(await siteLabel(f.name)) === f.label) open.push(f);
  return { on: auditPerDay() > 0, checked: Object.keys(state.names).length, findings: open };
}
