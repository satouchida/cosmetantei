/** 比較リストを付けた AI の評価（入力した成分表示の照合と、代わりの商品の絞り込みが、評価のあとも残る）のテスト */
import { test } from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { clearGatewayEnv, setGatewayEnv, verifiedProduct, withCloudflareEnv } from './helpers';
import { COSMETICS_DATABASE } from '../../src/lib/data/cosmetics-db';
import { analyzeProduct } from '../../src/lib/analyzer/ingredient-analyzer';
import type { Product, ProductAnalysisResult, UserRoutineState } from '../../src/lib/types';

const label = (id: string, name: string, ingredients: string[]): Product =>
  verifiedProduct({ id, name, brand: '', category: 'toner', ingredients, ingredientSource: 'user_label' });

const UNRATED = 'アデノシン';
const bad = label('label_t368bad', '肌荒れ化粧水', ['水', '香料', 'フェノキシエタノール']);
const retinol = label('label_t368retinol', 'レチノール美容液', ['水', 'レチノール']);
const routine: UserRoutineState = { badProducts: [bad], safeProducts: [], currentlyUsing: [retinol] };

/** 代わりの商品の候補：原因候補を含む商品・登録した商品・勧めてよい商品 */
const leaky = verifiedProduct({ id: 'obf_t368leaky', name: 'T368 防腐化粧水', category: 'toner', ingredients: ['水', 'グリセリン', 'フェノキシエタノール'] });
const owned = verifiedProduct({ id: 'obf_t368owned', name: 'T368 登録化粧水', category: 'toner', ingredients: ['水', 'グリセリン', 'BG'] });
const clean = verifiedProduct({ id: 'obf_t368clean', name: 'T368 無垢化粧水', category: 'toner', ingredients: ['水', 'グリセリン', 'ベタイン'] });

const ids = (a: ProductAnalysisResult) => a.safeAlternatives?.map((p) => p.id);

/** 候補をこの3つだけにして動かす（ほかの商品が3件の枠を埋めないように） */
async function withPool<T>(pool: Product[], fn: () => Promise<T>): Promise<T> {
  const kept = COSMETICS_DATABASE.splice(0, COSMETICS_DATABASE.length, ...pool);
  try {
    return await fn();
  } finally {
    COSMETICS_DATABASE.splice(0, COSMETICS_DATABASE.length, ...kept);
  }
}

test('368. /api/analyze with the lists: after the AI ratings the list check stays, alternatives hold no matched culprit and no registered product, the lists never reach Gemini, and requests without lists work as before', async () => {
  const { POST: ANALYZE } = await import('../../src/app/api/analyze/route');
  const { POST: CHAT } = await import('../../src/app/api/chat/route');
  const { NextRequest } = await import('next/server');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const originalFetch = globalThis.fetch;
  const prompts: string[] = [];
  let verdict: Record<string, unknown> = {};
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    prompts.push(String(init?.body));
    const text = JSON.stringify({
      isCosmeticIngredient: true, nameJa: UNRATED, nameEn: 'Adenosine', category: 'other', riskLevel: 'high_irritant',
      reasonJa: '刺激の報告があります。', sensitiveSkinAdviceJa: '様子を見て使ってください。', evidenceJa: 'パッチテストの報告', ...verdict,
    });
    return Response.json({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });
  }) as typeof fetch;
  let ip = 0;
  const call = async (handler: typeof ANALYZE, path: string, body: unknown) => {
    const res = await withCloudflareEnv({}, async () =>
      handler(
        new NextRequest(`http://localhost${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': `198.51.100.${++ip}` },
          body: JSON.stringify(body),
        })
      )
    );
    return { status: res.status, body: await res.json() };
  };
  const evaluate = (product: Product, over: Record<string, unknown> = {}) => call(ANALYZE, '/api/analyze', { product, aiEvaluate: true, ...over });

  setGatewayEnv();
  resetSpendCap();
  try {
    await withPool([leaky, owned, clean], async () => {
      const lists = { ...routine, safeProducts: [owned] };
      // owned は使えるコスメ。水・グリセリン・BG しか無いので、原因候補は変わらない
      const text = `水、グリセリン、香料、フェノキシエタノール、サリチル酸、${UNRATED}`;
      const chat = await call(CHAT, '/api/chat', { action: 'analyze_label', label: { text, category: 'toner' }, routine: lists });
      const initial = chat.body.singleAnalysis as ProductAnalysisResult;
      assert.strictEqual(initial.riskCounts.unknown, 1);
      assert.deepStrictEqual(initial.routineCheck?.matchedCulprits.map((c) => c.nameJa).sort(), ['フェノキシエタノール', '香料'].sort());
      assert.ok(initial.routineCheck!.pairFindings.length > 0);
      assert.deepStrictEqual(ids(initial), ['obf_t368clean']);
      assert.deepStrictEqual(prompts, []);

      // 評価のあとも、照合・代わりの商品は同じ
      const rated = await evaluate(initial.product, { routine: lists });
      assert.strictEqual(rated.status, 200);
      assert.deepStrictEqual(rated.body.result.aiEvaluation, { evaluatedCount: 1 });
      assert.deepStrictEqual(rated.body.result.routineCheck, initial.routineCheck);
      assert.deepStrictEqual(ids(rated.body.result), ['obf_t368clean']);
      assert.strictEqual(prompts.length, 1);
      for (const secret of [bad.name, retinol.name, owned.name, 'フェノキシエタノール', 'レチノール']) assert.ok(!prompts.join().includes(secret), secret);

      // リストの無い要求は今まで通り（照合なし・絞り込みなし）
      const plain = await evaluate(initial.product);
      assert.ok(!('routineCheck' in plain.body.result));
      assert.ok(ids(plain.body.result)!.includes('obf_t368leaky') && ids(plain.body.result)!.includes('obf_t368owned'));

      // 評価で「刺激になりにくい」から注意以上に上がったら、代わりの商品を出し、同じように絞り込む
      const mild = label('label_t368mild', '入力した成分表示', ['水', 'グリセリン', UNRATED]);
      assert.strictEqual(analyzeProduct(mild).safeAlternatives, undefined);
      const raised = (await evaluate(mild, { routine: lists })).body.result as ProductAnalysisResult;
      assert.ok(['caution', 'warning'].includes(raised.overallRiskLevel), raised.overallRiskLevel);
      assert.deepStrictEqual(raised.routineCheck?.matchedCulprits, []);
      // 照合で一致が無くても、代わりの商品は比較リストの原因候補を避ける
      assert.deepStrictEqual(ids(raised), ['obf_t368clean']);

      // 1つも評価できなかったときの応答も、照合と絞り込みをする
      verdict = { isCosmeticIngredient: false };
      const none = (await evaluate(initial.product, { routine: lists })).body.result as ProductAnalysisResult;
      assert.deepStrictEqual(none.aiEvaluation, { evaluatedCount: 0 });
      assert.deepStrictEqual(none.routineCheck, initial.routineCheck);
      assert.deepStrictEqual(ids(none), ['obf_t368clean']);

      // 形の正しくないリストは断る（Gemini を呼ばない）
      prompts.length = 0;
      for (const broken of [null, 'x', {}, { badProducts: 'x' }, { badProducts: [{}] }])
        assert.strictEqual((await evaluate(initial.product, { routine: broken })).status, 400, JSON.stringify(broken));
      assert.deepStrictEqual(prompts, []);
    });
  } finally {
    globalThis.fetch = originalFetch;
    clearGatewayEnv();
    resetSpendCap();
  }
});

test('369. The card sends the current lists with a typed label, shows the rated analysis when it arrives, and keeps the first analysis as it is when no ingredient could be rated', async () => {
  const { withRoutineCheck } = await import('../../src/lib/services/routine-analysis');
  const product = label('label_t369', '入力した成分表示', ['水', '香料', 'フェノキシエタノール', 'サリチル酸', UNRATED]);
  const initial: ProductAnalysisResult = { ...withRoutineCheck(analyzeProduct(product), routine), safeAlternatives: [] };
  assert.ok(initial.routineCheck);
  const rated: ProductAnalysisResult = { ...initial, summaryJa: '評価のあと', safeAlternatives: [clean], aiEvaluation: { evaluatedCount: 1 } };
  // 照合の無い・代わりの商品の違う応答でも、0件なら使わない
  const { routineCheck: _dropped, ...unchecked } = initial;
  const none: ProductAnalysisResult = { ...unchecked, safeAlternatives: [leaky], aiEvaluation: { evaluatedCount: 0 } };
  const shop = { ...unchecked, product: { ...product, id: 'obf_t369', ingredientSource: 'open_beauty_facts' as const } };

  const inputs: import('../drive-ai-analysis').Drive[] = [
    { initial, routine, answer: rated },
    { initial, routine, answer: none },
    { initial, routine: null, answer: rated },
    { initial: shop, routine, answer: rated },
    { initial: unchecked, routine, answer: rated },
    { initial: { ...shop, routineCheck: initial.routineCheck }, routine, answer: rated },
  ];
  const [some, zero, noLists, notLabel, uncheckedLabel, checkedShop] = JSON.parse(
    execFileSync(process.execPath, ['--import', 'tsx', 'tests/drive-ai-analysis.tsx'], { input: JSON.stringify(inputs), encoding: 'utf8' })
  ) as import('../drive-ai-analysis').Driven[];

  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  assert.deepStrictEqual(some.statuses, ['loading', 'idle']);
  assert.deepStrictEqual(some.analysis, plain(rated));
  assert.deepStrictEqual(some.sent, [plain({ product, aiEvaluate: true, routine })]);

  assert.deepStrictEqual(zero.statuses, ['loading', 'idle'], 'Settled, not failed');
  assert.ok(zero.sameObject);
  assert.deepStrictEqual(zero.analysis.routineCheck, plain(initial.routineCheck));
  assert.deepStrictEqual(zero.aiEvaluation, { evaluatedCount: 0 });
  assert.strictEqual(zero.wantsAuto, true, 'The free shop search still runs');

  // 照合がまだ無い成分表示（使えるコスメだけのリストなど）でも、照合の付いた分析でも送る
  for (const { sent } of [uncheckedLabel, checkedShop]) assert.deepStrictEqual(sent.map((b) => b.routine), [plain(routine)]);

  // 画面はいまのリストをカードに渡し、カードは hook に渡す
  assert.match(readFileSync('src/components/chat/ChatContainer.tsx', 'utf8'), /<CurrentRoutineContext\.Provider value=\{currentRoutine\}>/);
  assert.match(readFileSync('src/components/chat/useChatRequests.ts', 'utf8'), /const currentRoutine = useCallback\(\(\) => routineRef\.current, \[\]\);/);
  assert.match(readFileSync('src/components/chat/IngredientAnalysisCard.tsx', 'utf8'), /useContext\(CurrentRoutineContext\);\n.*useAIAnalysis\(initialAnalysis, cardRef, currentRoutine\)/);

  // リストの無いカード・照合をしない製品（検索した商品など）では、リストを送らない
  for (const { sent } of [noLists, notLabel]) assert.deepStrictEqual(sent.map((b) => 'routine' in b), [false]);
});
