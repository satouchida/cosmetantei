import { test } from 'node:test';
import assert from 'node:assert';
import { COSMETICS_DATABASE } from '../../src/lib/data/cosmetics-db';
import type { Product } from '../../src/lib/types';
import { clearGatewayEnv, verifiedProduct } from './helpers';

const SUFFIXES = ['なし', '無し', '抜き', '無添加', '含まない', '含まれていない', 'ゼロ', 'を含まない', 'が含まれていない', '不使用', 'フリー', 'free', 'が入っていない', 'が入ってない', 'が入らない'];

test('382. Every Japanese way to write 「without X」 is read the same: the chat gate fallback searches alternatives, and the ingredient is not a positive mention', async () => {
  const { classifyWithHeuristics } = await import('../../src/lib/services/chat-gate');
  const { findIngredientsInText } = await import('../../src/lib/services/chat-replies');
  const { alternativeRequestFromText, isNegatedInText } = await import('../../src/lib/services/alternatives-service');
  const ids = (text: string, includeNegated = false) => findIngredientsInText(text, { includeNegated }).map((k) => k.id);

  for (const s of SUFFIXES) {
    for (const [text, id] of [
      [`フェノキシエタノール${s}`, 'phenoxyethanol'],
      [`エタノール${s}の化粧水`, 'ethanol'],
      [`パラベン${s}乳液`, 'parabens'],
      [`パラベン ${s} 乳液`, 'parabens'],
      // 英字どうしは空白で分かれる（「BGfree」は1つの語）
      [`BG${s === 'free' ? ' free' : s}の化粧水`, 'butylene_glycol'],
    ]) {
      assert.strictEqual(classifyWithHeuristics(text).intent, 'find_alternative', text);
      assert.deepStrictEqual(ids(text), [], text);
      assert.deepStrictEqual(ids(text, true), [id], text);
      assert.deepStrictEqual(alternativeRequestFromText(text)!.known.map((k) => k.id), [id], text);
      assert.strictEqual(isNegatedInText(findIngredientsInText(text, { includeNegated: true })[0], text), true, text);
    }
    // まとまりの言い方
    assert.deepStrictEqual(ids(`アルコール${s}の化粧水`), [], s);
    assert.ok(ids(`アルコール${s}の化粧水`, true).includes('ethanol'), s);
  }
  // 長い名前を否定したとき、その途中の短い名前を拾わない
  assert.deepStrictEqual(ids('グリチルリチン酸2Kなし'), []);
  // 同じ成分が否定でない形でも出てくれば拾う
  assert.deepStrictEqual(ids('エタノールなしとエタノールの違い'), ['ethanol']);

  // 英字の名前
  for (const t of ['無BG', 'alcohol-free', 'butylene glycol なし', 'cetyl alcohol']) assert.deepStrictEqual(ids(t), [], t);
  assert.deepStrictEqual(ids('BG freesia'), ['butylene_glycol']);

  const mixed = 'セラミド配合エタノール無添加の化粧水';
  const [ceramide, ethanol] = ['ceramides', 'ethanol'].map((id) => findIngredientsInText(mixed, { includeNegated: true }).find((k) => k.id === id)!);
  assert.deepStrictEqual([isNegatedInText(ceramide, mixed), isNegatedInText(ethanol, mixed)], [false, true]);
  assert.deepStrictEqual(ids(mixed), ['ceramides']);
  assert.deepStrictEqual(alternativeRequestFromText(mixed)!.known.map((k) => k.id), ['ethanol']);
});

test('383. Product names and questions with a 「without X」 word do not become an alternative search', async () => {
  const { classifyWithHeuristics } = await import('../../src/lib/services/chat-gate');
  const { answerIngredientQuestion } = await import('../../src/lib/services/chat-replies');
  const { isAvoidanceSearch, typeSearchRequest, unknownAvoidWords } = await import('../../src/lib/services/alternatives-service');
  const intent = (m: string) => classifyWithHeuristics(m).intent;
  for (const m of ['ニベア オイルフリー', 'ニベア エタノールなし', 'フリープラス', 'フリープラス 化粧水', 'ミヨシ 無添加 泡洗顔', 'カウブランド 無添加 メイク落とし', 'ハダモア ゼロ 美容液']) {
    assert.strictEqual(intent(m), 'product_lookup', m);
    assert.strictEqual(typeSearchRequest(m, undefined), null, m);
  }
  for (const m of ['敏感肌 無添加 化粧水', '無添加の化粧水', '毛抜き']) assert.strictEqual(intent(m), 'product_lookup', m);
  for (const m of ['フェノキシエタノールなしとは何ですか', 'フェノキシエタノールなしは安全ですか', 'エタノール無添加って肌にいい？']) {
    assert.strictEqual(intent(m), 'ingredient_question', m);
  }
  // 商品を教えてほしい文は、成分の説明ではなく商品の検索へ（test 384 の道で、含まない商品を探す）
  for (const m of ['パラベン抜きの乳液を教えて', 'パラベン抜きのコスメを教えて']) {
    assert.strictEqual(intent(m), 'product_lookup', m);
    assert.ok(typeSearchRequest(m, undefined), m);
  }
  for (const m of ['エタノール無添加の化粧水は安全ですか', 'パラベンなしの化粧品って肌にいいの？']) assert.strictEqual(intent(m), 'ingredient_question', m);
  // 長い文でも、名前（と有料の Web）で探さない
  const long = '乾燥肌で刺激に弱いので、パラベンなしの保湿できる乳液を教えてください';
  assert.strictEqual(intent(long), 'product_lookup');
  assert.deepStrictEqual(typeSearchRequest(long, undefined)?.known.map((k) => k.id), ['parabens']);
  // 種類の語の後の「無添加」は、前の成分を避ける意味ではない
  for (const m of ['セラミド化粧水 無添加', 'セラミド 化粧水 無添加', 'レチノール美容液 無添加']) {
    assert.strictEqual(intent(m), 'product_lookup', m);
    assert.strictEqual(isAvoidanceSearch(typeSearchRequest(m, undefined)!, m), false, m);
  }
  // 「苦手」は、その成分だけを避ける
  for (const m of ['セラミド配合でエタノールは苦手 美容液', 'エタノール 苦手 化粧水']) {
    const req = typeSearchRequest(m, undefined)!;
    assert.deepStrictEqual([req.known.map((k) => k.id), isAvoidanceSearch(req, m)], [['ethanol'], true], m);
  }
  for (const [m, avoided] of [
    ['アルコールに弱い 化粧水', 'ethanol'], ['エタノール以外の化粧水', 'ethanol'], ['パラベンを除く乳液', 'parabens'],
    ['エタノールが合わない化粧水', 'ethanol'], ['パラベンとエタノールは避けたい化粧水', 'parabens'], ['パラベンとエタノールが化粧水に入っていない', 'parabens'],
  ]) {
    const req = typeSearchRequest(m, undefined)!;
    assert.ok(req.known.some((k) => k.id === avoided) && isAvoidanceSearch(req, m), m);
  }
  // 避けたいのは成分ではない
  for (const m of ['セラミド ダメージケア 美容液', 'セラミドで乾燥を避けたい化粧水', 'セラミド 弱酸性 化粧水']) {
    const req = typeSearchRequest(m, undefined);
    assert.ok(!req || !isAvoidanceSearch(req, m), m);
  }
  assert.strictEqual(typeSearchRequest('桜花堂 化粧水 アルコールフリー', undefined), null);
  assert.deepStrictEqual(unknownAvoidWords('石鹸フリーの洗顔'), ['石鹸']);
  assert.deepStrictEqual(unknownAvoidWords('オイルフリーの乳液'), ['オイル']);
  assert.deepStrictEqual(typeSearchRequest('シリコン 無添加 化粧水', undefined)?.unknownAvoid, ['シリコン']);
  assert.strictEqual(intent('エタノールなしの化粧水で肌荒れした'), 'find_cause');
  clearGatewayEnv();
  assert.match(await answerIngredientQuestion('フェノキシエタノールなしとは何ですか'), /フェノキシエタノール/);
});

test('384. productSearchReply: a search that avoids an ingredient never shows name matches with that ingredient or without checked ingredients; a wanted ingredient still searches by name', async () => {
  const { productSearchReply } = await import('../../src/app/api/chat/intent-handlers');
  type Context = Parameters<typeof productSearchReply>[0];
  const ask = async (userText: string) => {
    const gate = { scope: 'in_scope', intent: 'product_lookup', source: 'clef' };
    const res = await productSearchReply({ gate, userText, routine: undefined } as unknown as Context);
    return (await res.json()) as { reply: string; productSuggestions?: Product[]; suggestionKind?: string };
  };
  const saved = (['なし', '無し', '抜き', '無添加', '含まない', '含まれていない', 'ゼロ'] as const).flatMap((s, i) => [
    verifiedProduct({ id: `t375_bad_${i}`, name: `エタノール${s}の化粧水`, category: 'toner', ingredients: ['水', 'エタノール'] }),
    verifiedProduct({ id: `t375_none_${i}`, name: `エタノール${s}の化粧水 しっとり`, category: 'toner', ingredients: [] }),
    verifiedProduct({ id: `t375_silicone_${i}`, name: `シリコン${s}の化粧水`, category: 'toner', ingredients: ['水', 'ジメチコン'] }),
  ]);
  const wanted = verifiedProduct({ id: 't375_wanted', name: 'セラミド配合の美容液', category: 'serum', ingredients: ['水', 'セラミドNP'] });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('offline in tests', { status: 503 })) as typeof fetch;
  clearGatewayEnv();
  COSMETICS_DATABASE.push(...saved, wanted);
  try {
    for (const s of ['なし', '無し', '抜き', '無添加', '含まない', '含まれていない', 'ゼロ']) {
      for (const text of [`エタノール${s}の化粧水`, `エタノール${s}`, `シリコン${s}の化粧水`]) {
        const { reply, productSuggestions = [] } = await ask(text);
        // エタノールを含まない、成分を確かめた美容液は、種類を書かない依頼の答えに出てよい
        assert.deepStrictEqual(productSuggestions.filter((p) => saved.some((x) => x.id === p.id)).map((p) => p.id), [], text);
        assert.match(reply, /を含まない/, text);
      }
    }
    const byName = await ask('セラミド配合の美容液');
    assert.ok(byName.productSuggestions?.some((p) => p.id === 't375_wanted'));
    assert.strictEqual(byName.suggestionKind, undefined);
    // 名前で見つからなくても、含んでほしい成分を避けた商品を探さない
    assert.doesNotMatch((await ask('レチノール配合の化粧水')).reply, /レチノール/);
  } finally {
    for (const p of [...saved, wanted]) COSMETICS_DATABASE.splice(COSMETICS_DATABASE.indexOf(p), 1);
    globalThis.fetch = originalFetch;
  }
});
