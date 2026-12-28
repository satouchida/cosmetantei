/** 成分の見直し（Gemini が評価・説明を確かめる。評価は変えない）のテスト */
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { clearGatewayEnv, fakeGeminiText, indexEntries, setGatewayEnv, verifiedProduct, VERIFIED_INDEX_KEY } from './helpers';
import type { AuditAnswer, IngredientLabel } from '../../src/lib/services/ingredient-audit';
import type { Product } from '../../src/lib/types';

const label = (over: Partial<IngredientLabel> = {}): IngredientLabel => ({ name: '成分A', risk: 'safe', category: 'other', text: '説明', source: 'rule', ...over });
const answer = (over: Partial<AuditAnswer> = {}): AuditAnswer => ({ inci: 'Ingredient A', whatJa: '保湿剤', risk: 'safe', textFits: 'yes', whyJa: '', ...over });

interface AskedItem {
  id: number;
  name: string;
  text: string;
}

/** 聞かれた名前ごとに答えを作る、テスト用の Gemini（まとめて聞く形） */
function fakeReviewer(answerFor: (item: AskedItem) => Partial<AuditAnswer>) {
  const asked: AskedItem[] = [];
  const bodies: string[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (!String(url).includes('generateContent')) return new Response('offline in tests', { status: 503 });
    bodies.push(String(init?.body));
    const body = JSON.parse(String(init?.body)) as { contents: { parts: { text: string }[] }[] };
    const items = JSON.parse(body.contents[0].parts[0].text) as AskedItem[];
    asked.push(...items);
    const text = JSON.stringify(items.map((item) => ({ id: item.id, ...answer({ inci: '' }), ...answerFor(item) })));
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
  }) as typeof fetch;
  return { fetchFn, asked, bodies };
}

test('363. Ingredient review: a finding is a text about another ingredient, a hidden risk, an alarm two steps too strong, or two ratings for one substance; one-step differences between mild ratings and "unknown" answers are not findings; a decision hides a finding only while the label is the same', async () => {
  const { findingsOf, labelHash, twoRatingFindings } = await import('../../src/lib/services/ingredient-audit');
  const { openFindings } = await import('../../src/lib/data/ingredient-decisions');
  const kinds = (l: Partial<IngredientLabel>, a: Partial<AuditAnswer>) => findingsOf(label(l), answer(a)).map((f) => f.kind);

  assert.deepStrictEqual(kinds({}, {}), []);
  assert.deepStrictEqual(kinds({}, { textFits: 'no' }), ['wrong_text']);
  assert.deepStrictEqual(kinds({}, { textFits: 'unsure', risk: 'unknown' }), []);
  // 注意が足りない：未評価・軽い評価なのに、注意が要る（2以上）と答えた
  for (const risk of ['unknown', 'safe', 'low_caution'] as const) assert.deepStrictEqual(kinds({ risk }, { risk: 'moderate_irritant' }), ['hidden_risk'], risk);
  assert.deepStrictEqual(kinds({ risk: 'unknown' }, { risk: 'low_caution' }), []);
  assert.deepStrictEqual(kinds({ risk: 'safe' }, { risk: 'low_caution' }), []);
  // 注意が強すぎる：2段以上
  assert.deepStrictEqual(kinds({ risk: 'moderate_irritant' }, { risk: 'safe' }), ['false_alarm']);
  assert.deepStrictEqual(kinds({ risk: 'high_irritant' }, { risk: 'low_caution' }), ['false_alarm']);
  assert.deepStrictEqual(kinds({ risk: 'moderate_irritant' }, { risk: 'low_caution' }), []);
  assert.deepStrictEqual(kinds({ risk: 'high_irritant' }, { risk: 'moderate_irritant' }), []);
  // 使い方に注意の成分（active_caution）と乾燥・刺激リスクは、同じ強さとして比べる
  assert.deepStrictEqual(kinds({ risk: 'active_caution' }, { risk: 'moderate_irritant' }), []);

  // 同じ物質に2つの評価。INCI 名の書き方の違いは無視し、未評価とは比べない
  const [bp4ja, bp4en] = [label({ name: 'オキシベンゾン-4', risk: 'high_irritant' }), label({ name: 'ベンゾフェノン-4', risk: 'low_caution' })];
  const twins = twoRatingFindings([{ label: bp4ja, inci: 'Benzophenone-4' }, { label: bp4en, inci: 'BENZOPHENONE 4' }]);
  assert.deepStrictEqual(twins.map((f) => [f.kind, f.name, f.label]), [['two_ratings', 'オキシベンゾン-4', labelHash(bp4ja)]]);
  assert.ok(twins[0].detailJa.includes('オキシベンゾン-4＝高刺激') && twins[0].detailJa.includes('ベンゾフェノン-4＝軽度の注意'));
  assert.strictEqual(twoRatingFindings([{ label: bp4ja, inci: 'Benzophenone-4' }, { label: label({ name: 'X', risk: 'unknown' }), inci: 'Benzophenone-4' }]).length, 0);
  assert.strictEqual(twoRatingFindings([{ label: bp4ja, inci: '' }, { label: bp4en, inci: '' }]).length, 0);
  // 1つの名前だけを聞いたときも、INCI 名そのものに付く評価と比べる
  assert.strictEqual(twoRatingFindings([{ label: bp4ja, inci: 'Benzophenone-4' }], (name) => label({ name, risk: 'low_caution' })).length, 1);
  assert.strictEqual(twoRatingFindings([{ label: label({ name: 'Glycerin' }), inci: 'glycerin' }], () => assert.fail('The same name is not looked up again')).length, 0);

  // 「このままでよい」と決めた指摘は、評価・説明が同じ間だけ出さない
  const [found] = findingsOf(label(), answer({ textFits: 'no' }));
  const decision = { name: found.name, kind: found.kind, label: found.label, reason: '確かめた', on: '2026-12-28' };
  assert.deepStrictEqual(openFindings([found], [decision]), []);
  const [changed] = findingsOf(label({ text: '別の説明' }), answer({ textFits: 'no' }));
  assert.notStrictEqual(changed.label, found.label);
  assert.deepStrictEqual(openFindings([changed], [decision]), [changed]);
});

test('364. Ingredient review: Gemini gets the names and texts but not the site ratings, an unrated ingredient goes without its stock sentence, and answers are used only when they belong to one name and have the right form', async () => {
  const { appLabel, askGemini } = await import('../../src/lib/services/ingredient-audit');
  const originalFetch = globalThis.fetch;
  setGatewayEnv();
  try {
    const labels = [appLabel('ラウリル硫酸Na'), appLabel('ゲート未知成分'), appLabel('グリセリン')];
    assert.strictEqual(labels[1].risk, 'unknown');
    const { fetchFn, asked, bodies } = fakeReviewer((item) => (item.name === 'ゲート未知成分' ? { textFits: 'unsure', risk: 'unknown', whyJa: '詳しくは https://example.com' } : {}));
    globalThis.fetch = fetchFn;
    const answers = await askGemini(labels);
    assert.deepStrictEqual(asked, [
      { id: 0, name: 'ラウリル硫酸Na', text: labels[0].text },
      { id: 1, name: 'ゲート未知成分', text: '' },
      { id: 2, name: 'グリセリン', text: labels[2].text },
    ]);
    const sent = JSON.parse(bodies[0]) as { contents: unknown };
    assert.ok(!/high_irritant|riskLevel|高刺激/.test(JSON.stringify(sent.contents)), 'The site rating is not sent');
    assert.strictEqual(answers?.length, 3);
    // リンクを含む文は捨てる
    assert.strictEqual(answers?.[1]?.whyJa, '');

    // 答えの無い番号・知らない番号・同じ番号が2つ・形の違う答えは「確かめられなかった」（null）
    const rows = [{ id: 0, ...answer() }, { id: 1, ...answer() }, { id: 1, ...answer({ textFits: 'no' }) }, { id: 2, ...answer(), risk: 'fine' }, { id: 9, ...answer() }];
    globalThis.fetch = fakeGeminiText(JSON.stringify(rows)).fetchFn;
    assert.deepStrictEqual((await askGemini(labels))?.map((a) => a !== null), [true, false, false]);
    globalThis.fetch = fakeGeminiText('[{"id":0', 'MAX_TOKENS').fetchFn;
    assert.strictEqual(await askGemini(labels), null);
    globalThis.fetch = (async () => new Response('', { status: 500 })) as typeof fetch;
    assert.strictEqual(await askGemini(labels), null);
  } finally {
    globalThis.fetch = originalFetch;
    clearGatewayEnv();
  }
});

test('365. Ingredient review: the comparison can find every known mistake of 2026-12-28 for the recorded reason, and stays quiet on the correct labels when Gemini agrees (this says nothing about what Gemini answers)', async () => {
  const { findingsOf, twoRatingFindings } = await import('../../src/lib/services/ingredient-audit');
  type Known = IngredientLabel & { expect: 'flag' | 'ok'; group: string; kinds?: string[] };
  const cases = readFileSync('tests/evals/ingredient-known-mistakes.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Known);
  assert.strictEqual(new Set(cases.map((c) => c.name)).size, cases.length, 'Each name once');
  assert.deepStrictEqual([cases.filter((c) => c.expect === 'flag').length, cases.filter((c) => c.expect === 'ok').length], [44, 70]);
  for (const c of cases) {
    if (c.expect === 'ok') {
      assert.deepStrictEqual(findingsOf(c, answer({ risk: c.risk })), [], c.name);
      continue;
    }
    const possible = [
      ...findingsOf(c, answer({ textFits: 'no', risk: 'high_irritant' })),
      ...findingsOf(c, answer({ risk: 'safe' })),
      ...twoRatingFindings(cases.filter((o) => o.group === c.group).map((l) => ({ label: l, inci: c.group }))),
    ].map((f) => f.kind as string);
    assert.ok(c.kinds?.length && c.kinds.some((k) => possible.includes(k)), `${c.name}: ${c.kinds} / ${possible}`);
  }
});

test('366. Daily ingredient review: off unless INGREDIENT_AUDIT_PER_DAY is set; asks once a day, only about stored products and never about exact database names; each name once until its label changes; ratings stay as they are; only the owner sees the findings', async () => {
  const { auditStoredIngredients, currentFindings } = await import('../../src/lib/services/ingredient-audit-daily');
  const { auditPerDay } = await import('../../src/lib/services/ingredient-audit-state');
  const { getOrGenerateIngredientExplanation } = await import('../../src/lib/services/dynamic-ingredient-service');
  const { cachePutJSON } = await import('../../src/lib/server/cache');
  const { runIngredientAudit } = await import('../../src/worker/seed-schedule');
  const { POST } = await import('../../src/app/api/internal/ingredient-audit/route');
  const { GET } = await import('../../src/app/api/owner/ingredient-audit/route');
  const { createOwnerValue, OWNER_COOKIE } = await import('../../src/lib/server/owner');
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const originalFetch = globalThis.fetch;
  const saved = { per: process.env.INGREDIENT_AUDIT_PER_DAY, secret: process.env.SEED_SECRET, owner: process.env.OWNER_KEY };
  const { fetchFn, asked } = fakeReviewer((item) => (item.name === 'コンニャク根粉T366' ? { textFits: 'no', whatJa: '増粘剤', risk: 'safe' } : {}));
  // グリセリン・香料：成分DBの名前そのもの。ほかは名前の形のルール・未評価
  const names = ['グリセリン', '香料', 'コンニャク根粉T366', 'T366未知成分', 'ステアレス-2'];
  await cachePutJSON(VERIFIED_INDEX_KEY, indexEntries([verifiedProduct({ id: 'obf_t366', ingredients: names })], now), 3600);
  setGatewayEnv();
  globalThis.fetch = fetchFn;
  try {
    delete process.env.INGREDIENT_AUDIT_PER_DAY;
    assert.deepStrictEqual(await auditStoredIngredients(now), { result: 'off' });
    for (const [raw, n] of [['40', 40], ['0', 0], ['-5', 0], ['many', 0], ['5000', 100]] as const) {
      process.env.INGREDIENT_AUDIT_PER_DAY = raw;
      assert.strictEqual(auditPerDay(), n, raw);
    }
    assert.strictEqual(asked.length, 0);

    // 1日の数まで。成分DBの名前は聞かない
    process.env.INGREDIENT_AUDIT_PER_DAY = '2';
    const before = getOrGenerateIngredientExplanation('コンニャク根粉T366');
    assert.deepStrictEqual(await auditStoredIngredients(now), { result: 'ok', asked: 2, answered: 2, found: 1, left: 1 });
    assert.deepStrictEqual(asked.map((a) => a.name), ['コンニャク根粉T366', 'T366未知成分']);
    assert.deepStrictEqual(await auditStoredIngredients(now), { result: 'already_done' });
    // 次の日は残りだけ、その次の日は聞くものが無い
    assert.deepStrictEqual(await auditStoredIngredients(now + DAY), { result: 'ok', asked: 1, answered: 1, found: 0, left: 0 });
    assert.deepStrictEqual(await auditStoredIngredients(now + 2 * DAY), { result: 'ok', asked: 0, answered: 0, found: 0, left: 0 });
    assert.deepStrictEqual(asked.map((a) => a.name), ['コンニャク根粉T366', 'T366未知成分', 'ステアレス-2']);
    // 評価は変わらない。指摘は残っている
    assert.deepStrictEqual(getOrGenerateIngredientExplanation('コンニャク根粉T366'), before);
    const seen = await currentFindings();
    assert.deepStrictEqual([seen.checked, seen.findings.map((f) => [f.kind, f.name])], [5, [['wrong_text', 'コンニャク根粉T366']]]);

    // 呼び出しの失敗：確かめた印を付けず、次の日にまた聞く
    await cachePutJSON(VERIFIED_INDEX_KEY, indexEntries([verifiedProduct({ id: 'obf_t366', ingredients: [...names, 'T366新しい成分'] })], now), 3600);
    globalThis.fetch = (async () => new Response('', { status: 500 })) as typeof fetch;
    assert.deepStrictEqual(await auditStoredIngredients(now + 3 * DAY), { result: 'ok', asked: 1, answered: 0, found: 0, left: 1 });
    globalThis.fetch = fetchFn;
    assert.deepStrictEqual(await auditStoredIngredients(now + 4 * DAY), { result: 'ok', asked: 1, answered: 1, found: 0, left: 0 });

    // 運営者だけが見る
    process.env.OWNER_KEY = 'T366-owner-key-abcdefghijklmnopqrstuvwxyz';
    const get = (cookie?: string) => GET(new Request('https://app.example/api/owner/ingredient-audit', { headers: { 'sec-fetch-site': 'same-origin', ...(cookie && { cookie }) } }));
    assert.strictEqual((await get()).status, 403);
    const res = await get(`${OWNER_COOKIE}=${await createOwnerValue(process.env.OWNER_KEY, Date.now())}`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(((await res.json()) as { findings: unknown[] }).findings.length, 1);

    // 製品が一覧から無くなれば、その成分の指摘も消える
    await cachePutJSON(VERIFIED_INDEX_KEY, indexEntries([verifiedProduct({ id: 'obf_t366b', ingredients: ['水'] })], now), 3600);
    await auditStoredIngredients(now + 5 * DAY);
    assert.deepStrictEqual((await currentFindings()).findings, []);

    // 内部の API は秘密の値があるときだけ。予定の仕事は、設定が 0 なら呼ばない
    process.env.SEED_SECRET = 's'.repeat(40);
    const post = (secret: string) => POST(new Request('https://app.example/api/internal/ingredient-audit', { method: 'POST', headers: { 'x-seed-secret': secret } }));
    assert.strictEqual((await post('wrong')).status, 404);
    process.env.INGREDIENT_AUDIT_PER_DAY = '0';
    assert.deepStrictEqual(await (await post(process.env.SEED_SECRET)).json(), { result: 'off' });
    let calls = 0;
    const SELF = { fetch: async () => (calls++, Response.json({ result: 'ok' })) };
    const env = { SELF, SEED_SECRET: process.env.SEED_SECRET };
    assert.deepStrictEqual([await runIngredientAudit(env), await runIngredientAudit({ ...env, INGREDIENT_AUDIT_PER_DAY: '0' }), calls], ['off', 'off', 0]);
    assert.deepStrictEqual([await runIngredientAudit({ ...env, INGREDIENT_AUDIT_PER_DAY: '40' }), calls], ['ok', 1]);
  } finally {
    globalThis.fetch = originalFetch;
    clearGatewayEnv();
    await cachePutJSON(VERIFIED_INDEX_KEY, [], 60);
    for (const [key, value] of [['INGREDIENT_AUDIT_PER_DAY', saved.per], ['SEED_SECRET', saved.secret], ['OWNER_KEY', saved.owner]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('367. Ingredient review, switches and costs: both parts are off as committed, the pull request job needs the repository variable and never runs for forks, a dry run counts the calls without making one, and a mistyped option stops', async () => {
  const { spawnSync } = await import('node:child_process');
  assert.match(readFileSync('wrangler.toml', 'utf8'), /^INGREDIENT_AUDIT_PER_DAY = "0"$/m);
  const workflow = readFileSync('.github/workflows/ingredient-review.yml', 'utf8');
  assert.ok(workflow.includes("if: vars.INGREDIENT_REVIEW == 'on' && github.event.pull_request.head.repo.full_name == github.repository"));
  assert.ok(!/pull_request_target/.test(workflow), 'The token never meets code from a fork');
  assert.match(workflow, /--max-usd=1\.5$/m);
  const review = (...args: string[]) =>
    spawnSync('node_modules/.bin/tsx', ['--conditions=react-server', 'scripts/review-ingredients.ts', ...args], { encoding: 'utf8', shell: process.platform === 'win32' });
  const dry = review('known', '--dry-run');
  assert.strictEqual(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /114 of 114 names to review with \S+: 12 calls, about \$0\.\d\d/);
  for (const args of [['known', '--dryrun'], ['known', '--max-usd=lots'], ['everything']]) assert.strictEqual(review(...args).status, 2, args.join(' '));
});

/** 調べたときの見直しのテスト：設定・KV の代わりのメモリ・サーバーの製品の一覧を用意し、終わったら戻す */
async function withLookupChecks(perDay: string | undefined, products: Product[], answerFor: (item: AskedItem) => Partial<AuditAnswer>, body: (asked: AskedItem[], setFetch: (fn: typeof fetch) => void) => Promise<void>) {
  const { COSMETICS_DATABASE, addProductToDynamicCache } = await import('../../src/lib/data/cosmetics-db');
  const { clearMemoryCacheForTests } = await import('../../src/lib/server/cache');
  const originalFetch = globalThis.fetch;
  const saved = process.env.INGREDIENT_LOOKUP_CHECKS_PER_DAY;
  const { fetchFn, asked } = fakeReviewer(answerFor);
  clearMemoryCacheForTests();
  products.forEach(addProductToDynamicCache);
  assert.ok(products.every((p) => COSMETICS_DATABASE.some((c) => c.id === p.id)));
  setGatewayEnv();
  globalThis.fetch = fetchFn;
  if (perDay === undefined) delete process.env.INGREDIENT_LOOKUP_CHECKS_PER_DAY;
  else process.env.INGREDIENT_LOOKUP_CHECKS_PER_DAY = perDay;
  try {
    await body(asked, (fn) => (globalThis.fetch = fn));
  } finally {
    globalThis.fetch = originalFetch;
    clearGatewayEnv();
    clearMemoryCacheForTests();
    if (saved === undefined) delete process.env.INGREDIENT_LOOKUP_CHECKS_PER_DAY;
    else process.env.INGREDIENT_LOOKUP_CHECKS_PER_DAY = saved;
  }
}

test('368. Ingredient check on a lookup: only ingredients rated from part of their name are asked about, each once; exact database names, unrated names and typed labels are not; the day limit holds, a failed call is asked again, and ratings stay as they are', async () => {
  const { checkLookedUpIngredients, guessedLabels } = await import('../../src/lib/services/ingredient-lookup-check');
  const { currentFindings } = await import('../../src/lib/services/ingredient-audit-daily');
  const { getOrGenerateIngredientExplanation } = await import('../../src/lib/services/dynamic-ingredient-service');
  const { serverCopy } = await import('../../src/lib/server/client-products');
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();
  // グリセリン・香料：成分DBの名前そのもの。T368未知成分：未評価。ほかは名前から推し量った評価
  const product = verifiedProduct({ id: 'obf_t368', name: 'T368の製品', ingredients: ['グリセリン', '香料', 'T368未知成分', 'コンニャク根粉T368', 'ステアレス-2'] });
  const second = verifiedProduct({ id: 'obf_t368b', name: 'T368の別の製品', ingredients: ['グリセリン', 'ステアレス-2', 'コンニャク根粉T368B', 'コンニャク根粉T368C'] });
  const wrong = (item: AskedItem): Partial<AuditAnswer> => (item.name === 'コンニャク根粉T368' ? { textFits: 'no', whatJa: '増粘剤' } : {});
  await withLookupChecks('3', [product, second], wrong, async (asked, setFetch) => {
    const reviewer = globalThis.fetch;
    assert.deepStrictEqual(guessedLabels(product).map((l) => l.name), ['コンニャク根粉T368', 'ステアレス-2']);
    const before = getOrGenerateIngredientExplanation('コンニャク根粉T368');
    // 同時に2回調べても、1つの名前は1回だけ
    const both = await Promise.all([checkLookedUpIngredients('obf_t368', now), checkLookedUpIngredients('obf_t368', now)]);
    assert.deepStrictEqual(both.map((r) => r.result).sort(), ['nothing_new', 'ok']);
    assert.deepStrictEqual(both.find((r) => r.result === 'ok'), { result: 'ok', asked: 2, answered: 2, found: 1 });
    assert.deepStrictEqual(asked.map((a) => a.name), ['コンニャク根粉T368', 'ステアレス-2']);
    assert.deepStrictEqual(await checkLookedUpIngredients('obf_t368', now), { result: 'nothing_new' });
    // 評価は変わらず、指摘は運営者の一覧に出る
    assert.deepStrictEqual(getOrGenerateIngredientExplanation('コンニャク根粉T368'), before);
    const seen = await currentFindings();
    assert.deepStrictEqual([seen.on, seen.checked, seen.findings.map((f) => [f.kind, f.name])], [true, 2, [['wrong_text', 'コンニャク根粉T368']]]);

    // 1日の数（3）まで。残りは次の日。前の製品の指摘は残る
    assert.deepStrictEqual(await checkLookedUpIngredients('obf_t368b', now), { result: 'ok', asked: 1, answered: 1, found: 0 });
    assert.deepStrictEqual(await checkLookedUpIngredients('obf_t368b', now), { result: 'daily_limit' });
    assert.strictEqual(asked.length, 3);
    // 失敗した呼び出しは確かめた印を付けず、次に調べたときに聞き直す
    setFetch((async () => new Response('', { status: 500 })) as typeof fetch);
    assert.deepStrictEqual(await checkLookedUpIngredients('obf_t368b', now + DAY), { result: 'ok', asked: 1, answered: 0, found: 0 });
    setFetch(reviewer);
    assert.deepStrictEqual(await checkLookedUpIngredients('obf_t368b', now + DAY), { result: 'ok', asked: 1, answered: 1, found: 0 });
    assert.deepStrictEqual(asked.map((a) => a.name).slice(2), ['コンニャク根粉T368B', 'コンニャク根粉T368C']);
    assert.strictEqual((await currentFindings()).findings.length, 1);

    // サーバーが持っていない製品・入力した成分表示は対象外
    assert.deepStrictEqual(await checkLookedUpIngredients('label_t368', now + 2 * DAY), { result: 'not_held' });
    assert.strictEqual(serverCopy('label_t368'), undefined);
  });
});

test('369. Ingredient check on a lookup, switch: off as committed and then no call is made; when on, analysing a stored product asks after the reply, uses the server copy of its ingredients, never those the browser sent, and never a typed label', async () => {
  assert.match(readFileSync('wrangler.toml', 'utf8'), /^INGREDIENT_LOOKUP_CHECKS_PER_DAY = "0"$/m);
  const { lookupChecksPerDay } = await import('../../src/lib/services/ingredient-audit-state');
  const { POST } = await import('../../src/app/api/chat/route');
  const { NextRequest } = await import('next/server');
  const chat = async (body: object) => {
    const res = await POST(new NextRequest('https://app.example/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) }));
    assert.strictEqual(res.status, 200);
    return (await res.json()) as { singleAnalysis?: { analyzedIngredients: unknown[] } };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 200));
  const product = verifiedProduct({ id: 'obf_t369', name: 'T369の製品', ingredients: ['グリセリン', 'コンニャク根粉T369'] });
  const forged = { ...product, ingredients: ['グリセリン', 'コンニャク根粉T369偽'] };
  let off: unknown;
  for (const raw of [undefined, '0', 'many']) {
    await withLookupChecks(raw, [product], () => ({}), async (asked) => {
      assert.strictEqual(lookupChecksPerDay(), 0);
      off = (await chat({ action: 'analyze_single', selectedProduct: product })).singleAnalysis;
      await settle();
      assert.strictEqual(asked.length, 0, String(raw));
    });
  }
  await withLookupChecks('9999', [product], () => ({ textFits: 'no' }), async (asked) => {
    assert.strictEqual(lookupChecksPerDay(), 500);
    const reply = await chat({ action: 'analyze_single', selectedProduct: forged });
    // 訪問者への答えは、止めてあるときと同じ
    assert.deepStrictEqual(reply.singleAnalysis, off);
    await chat({ action: 'analyze_single', selectedProduct: { ...forged, id: 'obf_t369_unknown' } });
    await chat({ action: 'analyze_label', label: { text: '水、グリセリン、コンニャク根粉T369入力' } });
    await settle();
    assert.deepStrictEqual(asked.map((a) => a.name), ['コンニャク根粉T369']);
  });
});
