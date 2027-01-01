import { test } from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { clearGatewayEnv, setGatewayEnv, verifiedProduct, withCloudflareEnv } from './helpers';
import type { Product } from '../../src/lib/types';

const render = (requests: import('../render-cards').CardRequest[]): string[] =>
  JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'tests/render-cards.tsx'], { input: JSON.stringify(requests), encoding: 'utf8' }));

const prCount = (html: string) => html.split('>PR<').length - 1;

const FIND_BUTTON = '同じ種類で原因候補の成分を含まない商品を探す';
const UV_BUTTON = '🔍 紫外線吸収剤が入っていないコスメを探す';

test('340. uvAbsorberFree: true only for a complete label without UV absorbers (DB entries and 化粧品基準 別表第4), scatterers allowed, undefined when the label is incomplete or estimated', async () => {
  const { freeOfFlags } = await import('../../src/lib/analyzer/free-of');
  const { UV_ABSORBERS, isUvAbsorberName } = await import('../../src/lib/analyzer/uv-absorber');
  const { COSMETIC_STANDARD } = await import('../../src/lib/data/cosmetic-standards-jp');
  const flag = (ingredients: string[], extra: Partial<Product> = {}) => freeOfFlags(verifiedProduct({ ingredients, ...extra })).uvAbsorberFree;

  assert.strictEqual(UV_ABSORBERS.length, 12);
  // 名前の絞り込みで、成分DBの名前・別名と別表第4の名前を1つも落とさない
  for (const k of UV_ABSORBERS) for (const name of [k.nameJa, k.nameEn, ...k.aliases]) assert.strictEqual(flag(['水', name]), false, name);
  for (const e of COSMETIC_STANDARD.filter((x) => x.table.startsWith('別表第4'))) {
    for (const name of e.names) assert.strictEqual(flag(['水', name]), false, name);
  }
  for (const name of ['4-メチルベンジリデンカンフル', 'ジエチルヘキシルブタミドトリアゾン', 'イソアミルp-メトキシケイヒ酸', 'Phenylene Bis-Diphenyltriazine', 'Disodium Phenyl Dibenzimidazole Tetrasulfonate', 'Methoxypropylamino Cyclohexenylidene Ethoxyethylcyanoacetate', 'Menthyl Anthranilate', 'アントラニル酸メンチル', 'TEA-Salicylate', 'サリチル酸TEA']) assert.ok(isUvAbsorberName(name), name);
  // 散乱剤と、名前の似たほかの成分は吸収剤ではない
  for (const name of ['酸化チタン', '酸化亜鉛', 'Titanium Dioxide', 'Zinc Oxide', 'サリチル酸', '安息香酸Na', 'サリチル酸ベンジル', 'シアノコバラミン']) {
    assert.strictEqual(flag(['水', name]), true, name);
  }
  assert.strictEqual(flag([]), undefined);
  assert.strictEqual(flag(['水'], { isEstimatedFromMarketplaces: true }), undefined);
  assert.strictEqual(flag(['水'], { ingredientSource: 'ai_estimate' }), undefined);
  assert.strictEqual(flag(['水'], { undisclosedIngredientCount: 1 }), undefined);
  assert.strictEqual(flag(['水', 'オクトクリレン'], { undisclosedIngredientCount: 1 }), false);

  // 紫外線吸収剤をまとめて避ける探し方でも、成分DBに無い吸収剤の製品を出さない
  const { alternativeGate } = await import('../../src/lib/analyzer/alternative-gate');
  const passes = alternativeGate(UV_ABSORBERS.map((k) => ({ nameJa: k.nameJa, nameEn: k.nameEn })));
  const sun = (name: string) => verifiedProduct({ name: 'UV ミルク', brand: 'キュレル', category: 'sunscreen', ingredients: ['水', name] });
  assert.strictEqual(passes(sun('酸化亜鉛')), true);
  assert.strictEqual(passes(sun('メチレンビスベンゾトリアゾリルテトラメチルブチルフェノール')), false);
});

test('341. UV-free, non-chemical and primer phrases reach the alternative search; 「〜とは」 is an ingredient question; product names stay a product lookup, whatever intent Clef gives', async () => {
  const { classifyWithHeuristics, classifyChatMessage, quickReplyIntent } = await import('../../src/lib/services/chat-gate');
  const { alternativeRequestFromText, typeSearchRequest } = await import('../../src/lib/services/alternatives-service');
  const alternatives = [
    '紫外線吸収剤フリー', 'ノンケミカル', 'ノンケミカルの日焼け止め', '紫外線吸収剤フリー 日焼け止め', 'ノンケミカルの化粧下地',
    '紫外線吸収剤フリー 化粧下地', 'ノンケミカル BBクリーム', '化粧下地 紫外線吸収剤フリー', 'BBクリーム 紫外線吸収剤フリー', 'ノンケミカル プライマー',
    '敏感な肌向けのノンケミカル日焼け止め', '刺激の少ないノンケミカル日焼け止め', '通勤用のノンケミカル日焼け止め',
  ];
  const questions = ['紫外線散乱剤とは', 'ノンケミカルとは', '紫外線吸収剤とは', 'ノンケミカルって何？', 'ノンケミカルの意味を教えて', '紫外線散乱剤の仕組み'];
  const names = ['紫外線予報 ノンケミカルUVクリアミスト', 'アネッサ ノンケミカル', 'キュレル 紫外線吸収剤フリー', '白鳥堂 ノンケミカル', 'フリープラス 化粧水', 'ニベア オイルフリー クリーム'];
  const intent = (m: string) => classifyWithHeuristics(m).intent;
  for (const m of [...alternatives, '香料フリー', 'パラベン不使用']) assert.strictEqual(intent(m), 'find_alternative', m);
  for (const m of questions) assert.strictEqual(intent(m), 'ingredient_question', m);
  for (const m of names) assert.strictEqual(intent(m), 'product_lookup', m);
  assert.strictEqual(intent('ノンケミカルの日焼け止めで肌荒れした'), 'find_cause');
  assert.strictEqual(intent('ノンケミカルの日焼け止め どこで買える'), 'price_inquiry');

  // 語だけで決まる文は、Clef が別の意図を返しても変わらない。製品の名前は Clef の判定のまま
  const clef = (choice: string) => ({
    run: async () => ({
      answers: {
        scope: { type: 'choice', choice: 'in_scope', probabilities: { in_scope: 0.99 } },
        intent: { type: 'choice', choice, probabilities: { [choice]: 0.95 } },
      },
    }),
  });
  const withClef = (choice: string, m: string) => withCloudflareEnv({ AI: clef(choice) }, () => classifyChatMessage(m));
  for (const m of alternatives) {
    const d = await withClef('product_lookup', m);
    assert.deepStrictEqual([d.source, d.intent], ['clef', 'find_alternative'], m);
  }
  for (const m of questions) assert.strictEqual((await withClef('find_alternative', m)).intent, 'ingredient_question', m);
  assert.strictEqual((await withClef('product_lookup', names[0])).intent, 'product_lookup');

  // 依頼の中身：吸収剤10成分を避け、種類は書かれた物。種類が無ければ日焼け止め
  const parsed = (m: string) => {
    const r = alternativeRequestFromText(m)!;
    return [r.known.length, r.category, r.askedItem, r.unknownAvoid];
  };
  assert.deepStrictEqual(parsed('ノンケミカル'), [12, 'sunscreen', undefined, undefined]);
  assert.deepStrictEqual(parsed(UV_BUTTON), [12, 'sunscreen', undefined, undefined]);
  assert.deepStrictEqual(parsed('化粧下地 紫外線吸収剤フリー'), [12, undefined, '化粧下地', undefined]);
  assert.deepStrictEqual(parsed('BBクリーム 紫外線吸収剤フリー'), [12, 'foundation', undefined, undefined]);
  assert.deepStrictEqual(parsed('石鹸で落ちるノンケミカル'), [12, 'sunscreen', undefined, undefined]);

  // 空白で分けて書いた名前を切らない・高級アルコールを「アルコール」と読まない
  assert.strictEqual(alternativeRequestFromText('ミネラル オイル フリー')!.unknownAvoid, undefined);
  assert.deepStrictEqual(alternativeRequestFromText('シリコン は 入っていない')!.unknownAvoid, ['シリコン']);
  assert.strictEqual(alternativeRequestFromText('メイクアップ ベース 香料フリー')!.askedItem, 'メイクアップベース');
  assert.ok(!alternativeRequestFromText('セチル アルコールフリー')?.known.some((k) => k.id === 'ethanol'));
  // 丁寧な質問は Clef の判定に任せる
  for (const m of ['ノンケミカルは肌に優しいですか', '紫外線吸収剤フリーは敏感肌に安全ですか']) {
    assert.strictEqual((await withClef('ingredient_question', m)).intent, 'ingredient_question', m);
  }

  for (const m of [...alternatives, '化粧下地', 'メイクアップベース', '下地を探して']) assert.ok(typeSearchRequest(m, undefined), m);
  for (const m of [...names, '白鳥堂 化粧下地', '紫外線吸収剤とは', 'シャンプー']) assert.strictEqual(typeSearchRequest(m, undefined), null, m);
  assert.strictEqual(quickReplyIntent(UV_BUTTON), 'find_alternative');
  assert.strictEqual(quickReplyIntent('🔍 知らない成分が入っていないコスメを探す'), undefined);
});

test('342. Chat replies: a UV-absorber question names all 12 absorbers and offers the group button, and a name search for a UV-free kind shows only checked UV-free products', async () => {
  const { POST } = await import('../../src/app/api/chat/route');
  const { NextRequest } = await import('next/server');
  const { fitsRequestedKind, typeSearchRequest } = await import('../../src/lib/services/alternatives-service');
  const { UV_ABSORBERS } = await import('../../src/lib/analyzer/uv-absorber');
  clearGatewayEnv();
  process.env.CHAT_GATE_MODE = 'off';
  try {
    const ask = async (message: string) => {
      const res = await POST(
        new NextRequest('http://localhost/api/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.42' },
          body: JSON.stringify({ message, routine: { badProducts: [] } }),
        })
      );
      return (await res.json()) as { reply: string; quickReplies: string[] };
    };
    for (const m of ['紫外線吸収剤とは', 'ノンケミカルとは']) {
      const { reply, quickReplies } = await ask(m);
      for (const k of UV_ABSORBERS) assert.ok(reply.includes(k.nameJa), `${m}: ${k.nameJa}`);
      assert.strictEqual(quickReplies[0], UV_BUTTON, m);
    }
    const scatterers = await ask('紫外線散乱剤とは');
    assert.match(scatterers.reply, /酸化チタン.*酸化亜鉛|酸化亜鉛.*酸化チタン/);
    assert.strictEqual(scatterers.quickReplies[0], UV_BUTTON);
    // 1つの成分の質問は、今までどおりその成分のボタン
    assert.strictEqual((await ask('オキシベンゾンは紫外線吸収剤？')).quickReplies[0], '🔍 オキシベンゾン-3が入っていないコスメを探す');
    assert.match((await ask(UV_BUTTON)).reply, /紫外線吸収剤.*日焼け止め/);
    // AI が使えなくても、頼まれた化粧下地をほかの種類に広げない
    assert.match((await ask('紫外線吸収剤フリー 化粧下地')).reply, /紫外線吸収剤.*化粧下地/);
  } finally {
    delete process.env.CHAT_GATE_MODE;
  }

  const primer = (ingredients: string[], name = 'テスト メイクアップベース') => verifiedProduct({ name, category: 'other', ingredients });
  const req = typeSearchRequest('紫外線吸収剤フリー 化粧下地', undefined)!;
  assert.strictEqual(fitsRequestedKind(req, primer(['水', '酸化亜鉛'])), true);
  assert.strictEqual(fitsRequestedKind(req, primer(['水', 'オクトクリレン'])), false);
  assert.strictEqual(fitsRequestedKind(req, primer([])), false);
  assert.strictEqual(fitsRequestedKind(req, primer(['水'], 'テスト コンシーラー')), false);
  assert.strictEqual(fitsRequestedKind(req, primer(['水'], 'テスト 化粧水')), false);
});

test('343. Cards: the alternative-search button shows for primers and other makeup words, and the 紫外線吸収剤フリー badge shows on both cards only when the flag is true', async () => {
  const { analyzeProduct } = await import('../../src/lib/analyzer/ingredient-analyzer');
  const { alternativeRequestFromProduct } = await import('../../src/lib/services/alternatives-service');
  const analysisOf = (name: string) => {
    const product = verifiedProduct({ name, category: 'other', ingredients: ['水', 'オキシベンゾン-3'] });
    return { product, analysis: { ...analyzeProduct(product), safeAlternatives: [] } };
  };
  const primers = ['テスト 化粧下地', 'テスト メイク下地', 'テスト メイクアップベース', 'テスト コントロールカラー', 'Silk Primer'];
  const cards = render([...primers, 'テスト なぞの物'].map((name) => ({ card: 'analysis', props: { analysis: analysisOf(name).analysis }, canFindAlternatives: true })));
  primers.forEach((name, i) => {
    assert.ok(cards[i].includes(FIND_BUTTON), name);
    const req = alternativeRequestFromProduct(analysisOf(name).product);
    assert.ok(req.askedItem && req.known.some((k) => k.id === 'oxybenzone'), name);
  });
  assert.strictEqual(alternativeRequestFromProduct(analysisOf('Silk Primer').product).askedItem, '化粧下地');
  assert.ok(!cards[primers.length].includes(FIND_BUTTON), 'kind unknown');

  const flags = [true, false, undefined];
  const requests = flags.flatMap((uvAbsorberFree) => {
    const products = [verifiedProduct({ uvAbsorberFree })];
    return [{ card: 'suggestion' as const, props: { products } }, { card: 'alternative' as const, props: { products } }];
  });
  assert.deepStrictEqual(render(requests).map((html) => html.includes('紫外線吸収剤フリー')), [true, true, false, false, false, false]);
});

test('344. 「プチプラのノンケミカル」: an item word the AI says is not a product kind falls back to sunscreen, and a primer word stays the asked kind when the AI gives no answer', async () => {
  const { alternativeRequestFromText, resolveUnknownWords } = await import('../../src/lib/services/alternatives-service');
  const originalFetch = globalThis.fetch;
  let answer: number | null = 0.02;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (answer === null || !String(url).endsWith('/decisions')) return new Response('offline in tests', { status: 503 });
    const ids = Object.keys(JSON.parse(String(init?.body)).questions);
    return Response.json({ answers: Object.fromEntries(ids.map((id) => [id, { type: 'noul', noul: answer }])), usage: { total_input_tokens: 1 } });
  }) as typeof fetch;
  const APP_CACHE = { get: async () => null, put: async () => {} };
  setGatewayEnv();
  try {
    await withCloudflareEnv({ APP_CACHE }, async () => {
      const cheap = await resolveUnknownWords(alternativeRequestFromText('プチプラのノンケミカル')!);
      assert.deepStrictEqual([cheap?.category, cheap?.kindWord, cheap?.known.length], ['sunscreen', undefined, 12]);
      answer = null;
      const primer = await resolveUnknownWords(alternativeRequestFromText('ノンケミカルのメイクアップベース')!);
      assert.deepStrictEqual([primer?.category, primer?.kindWord], [undefined, 'メイクアップベース']);
    });
  } finally {
    globalThis.fetch = originalFetch;
    clearGatewayEnv();
  }
});

test('351. Every 別表第4 UV absorber is rated as a UV absorber (never 刺激の報告が少ない), also when its name contains an ester or silicone word; フェルラ酸 stays an antioxidant; scatterers and look-alike names keep their ratings', async () => {
  const { COSMETIC_STANDARD } = await import('../../src/lib/data/cosmetic-standards-jp');
  const { findMatchingKnownIngredient } = await import('../../src/lib/analyzer/ingredient-match');
  const { getOrGenerateIngredientExplanation } = await import('../../src/lib/services/dynamic-ingredient-service');
  const { isUvAbsorberName } = await import('../../src/lib/analyzer/uv-absorber');
  const rate = (name: string) => findMatchingKnownIngredient(name) ?? getOrGenerateIngredientExplanation(name);

  const table = COSMETIC_STANDARD.filter((e) => e.table.startsWith('別表第4'));
  assert.ok(table.length >= 34);
  const tableNames = table.filter((e) => e.nameJa !== 'フェルラ酸').flatMap((e) => e.names);
  // 成分表示の名前（表に名前の無い項目・表と書き方の違う項目・2026-12-28 の実際のサイトで見つけた名前）
  const labelNames = [
    'ジメトキシケイヒ酸エチルヘキサン酸グリセリル', 'トリメトキシケイヒ酸メチルビス(トリメチルシロキシ)シリルイソペンチル', 'ジイソプロピルケイヒ酸メチル',
    'メトキシケイヒ酸イソプロピル', 'オクチルトリアゾン', 'エチルPABA', 'グリセリルPABA', 'Ethyl PABA', 'Methyl Diisopropylcinnamate', 'ジヒドロキシベンゾフェノン',
    'ジメトキシベンジリデンジオキソイミダゾリジンプロピオン酸エチルヘキシル', '1-(3,4-ジメトキシフェニル)-4,4-ジメチル-1,3-ペンタンジオン', '호모살레이트',
  ];
  for (const name of [...tableNames, ...labelNames]) {
    assert.ok(isUvAbsorberName(name), name);
    const { category, riskLevel } = rate(name);
    assert.strictEqual(category, 'uv_filter', name);
    assert.ok(!['safe', 'unknown'].includes(riskLevel), `${name}: ${riskLevel}`);
  }

  assert.deepStrictEqual([rate('フェルラ酸').category, rate('フェルラ酸').riskLevel], ['other', 'safe']);
  for (const name of ['酸化亜鉛', '酸化チタン']) assert.deepStrictEqual([rate(name).category, rate(name).riskLevel], ['uv_filter', 'safe'], name);
  for (const name of ['サリチル酸ベンジル', '安息香酸Na', '安息香酸アルキル(C12-15)', 'エチルヘキサン酸セチル', 'ステアリン酸グリセリル', 'ジメチコン', 'ペンタンジオール']) {
    assert.ok(!isUvAbsorberName(name) && rate(name).category !== 'uv_filter', name);
  }
});

test('352. One UV absorber is enough for 「注意」 and the summary names 紫外線吸収剤, with or without AI ratings; a stronger headline still wins; labels with only 酸化亜鉛・酸化チタン stay 「刺激になりやすい成分なし」', async () => {
  const { analyzeProduct, unratedIngredientNames } = await import('../../src/lib/analyzer/ingredient-analyzer');
  const { normalizeIngredientName } = await import('../../src/lib/utils/ingredient-name');
  const sun = (...ingredients: string[]) => verifiedProduct({ name: 'テスト UV ミルク', category: 'sunscreen', ingredients });
  const pasted = '水、シクロペンタシロキサン、ホモサレート、グリセリン、BG、フェニルベンズイミダゾールスルホン酸、スクワラン、ヒアルロン酸Na、酸化亜鉛'.split('、');
  const labels = [pasted, ['水', 'グリセリン', 'BG', 'ホモサレート'], ['水', 'グリセリン', 'BG', 't-ブチルメトキシジベンゾイルメタン', 'エチルヘキシルトリアゾン'], ['水', 'グリセリン', 'ジメトキシケイヒ酸エチルヘキサン酸グリセリル']];
  const aiSafe = new Map(pasted.map((name) => [normalizeIngredientName(name), {
    id: 'ai', nameJa: name, nameEn: name, aliases: [], category: 'other' as const, riskLevel: 'safe' as const, reasonJa: '', sensitiveSkinAdviceJa: '',
  }]));
  for (const label of labels) {
    for (const ai of [undefined, aiSafe]) {
      const analysis = analyzeProduct(sun(...label), ai);
      assert.strictEqual(analysis.overallRiskLevel, 'caution', label.join('、'));
      assert.ok(analysis.summaryJa.includes('紫外線吸収剤'), analysis.summaryJa);
      assert.deepStrictEqual(unratedIngredientNames(analysis), [], label.join('、'));
    }
  }

  // 強い判定はそのまま。要約に紫外線吸収剤も書く
  const warning = analyzeProduct(sun('水', 'グリセリン', '香料', 'ホモサレート'));
  assert.strictEqual(warning.overallRiskLevel, 'warning');
  assert.ok(warning.summaryJa.includes('紫外線吸収剤'), warning.summaryJa);

  for (const label of [['水', 'グリセリン', '酸化亜鉛', '酸化チタン'], ['水', 'グリセリン', 'BG', 'フェルラ酸']]) {
    const analysis = analyzeProduct(sun(...label));
    assert.strictEqual(analysis.overallRiskLevel, 'safe', label.join('、'));
    assert.ok(!analysis.summaryJa.includes('紫外線吸収剤'), analysis.summaryJa);
  }
  // ほかの「やや注意」の成分は、これまで通り3つから
  assert.strictEqual(analyzeProduct(sun('水', 'グリセリン', 'BG', 'フェノキシエタノール', 'メチルパラベン')).overallRiskLevel, 'safe');
});

test('353. Alternatives for a product with any UV absorber have no UV absorbers at all (card and button), also when another ingredient is the main reason; products without one keep the old rule', async () => {
  const { analyzeProduct } = await import('../../src/lib/analyzer/ingredient-analyzer');
  const { alternativeAvoidItems, alternativeGate } = await import('../../src/lib/analyzer/alternative-gate');
  const { alternativeRequestFromProduct, avoidedNames, shopTerms } = await import('../../src/lib/services/alternatives-service');
  const { addProductToDynamicCache } = await import('../../src/lib/data/cosmetics-db');
  const add = (id: string, name: string, ingredients: string[]) =>
    addProductToDynamicCache(verifiedProduct({ id: `obf_t353_${id}`, name, brand: 'キュレル', category: 'sunscreen', ingredients })).id;
  const mineral = add('mineral', 'テスト ノンケミカル UV ミルク', ['水', 'BG', '酸化亜鉛', '酸化チタン']);
  // 実際のサイトで勧められていた形：避ける製品とは別の紫外線吸収剤だけが入っている（成分DBにあるもの・無いもの）
  const other = [add('db', 'テスト UV セラム', ['水', 'BG', 'エチルヘキシルトリアゾン']), add('table', 'テスト UV エッセンス', ['水', 'BG', 'トリスビフェニルトリアジン'])];
  const product = (ingredients: string[], category: Product['category'] = 'sunscreen') =>
    verifiedProduct({ id: 'obf_t353_asked', name: category === 'toner' ? 'テスト 化粧水' : 'テスト UV ジェル', brand: 'テスト', category, ingredients });

  // 1つの紫外線吸収剤だけ・ほかの成分（エタノール）が主な理由・名前のルールで見分けた紫外線吸収剤
  for (const extra of [['ホモサレート'], ['エタノール', 'メトキシケイヒ酸エチルヘキシル'], ['オクチルトリアゾン']]) {
    const asked = product(['水', 'グリセリン', ...extra]);
    const analysis = analyzeProduct(asked);
    const ids = (analysis.safeAlternatives ?? []).map((p) => p.id);
    assert.ok(ids.includes(mineral), extra.join('、'));
    assert.ok(!other.some((id) => ids.includes(id)), extra.join('、'));
    const passes = alternativeGate(alternativeAvoidItems(analysis.ingredients));
    for (const name of ['エチルヘキシルトリアゾン', 'トリスビフェニルトリアジン', 'ホモサレート']) assert.strictEqual(passes(product(['水', 'BG', name])), false, name);

    const req = alternativeRequestFromProduct(asked);
    assert.ok(avoidedNames(req).includes('紫外線吸収剤'), avoidedNames(req).join('、'));
    assert.ok(!avoidedNames(req).some((n) => n.startsWith('オキシベンゾン')), 'Ingredients the product does not have are not listed');
    assert.ok(shopTerms(req).includes('ノンケミカル'));
  }

  // 化粧水では、主な理由ではない紫外線吸収剤も避けるが、お店の検索語にはしない
  const toner = alternativeRequestFromProduct(product(['水', 'エタノール', 'メトキシケイヒ酸エチルヘキシル'], 'toner'));
  assert.deepStrictEqual(shopTerms(toner), ['アルコールフリー']);
  assert.deepStrictEqual(avoidedNames(toner), ['紫外線吸収剤', 'エタノール']);

  // 紫外線吸収剤が無ければ、これまで通り理由の成分だけ
  const alcohol = analyzeProduct(product(['水', 'エタノール', '酸化亜鉛', 'フェルラ酸']));
  assert.deepStrictEqual(alternativeAvoidItems(alcohol.ingredients).map((a) => a.nameJa), ['エタノール（エチルアルコール）']);
});

test('354. A card without alternatives searches the shops by itself: free shop APIs only (one call each, never AI or web), UV-absorber-free products with PR links, within a smaller share of the shop quota, and not for primers', async () => {
  const { analyzeProduct } = await import('../../src/lib/analyzer/ingredient-analyzer');
  const { fetchAutoAlternatives, wantsAutoAlternatives } = await import('../../src/lib/client/auto-alternatives');
  const { POST } = await import('../../src/app/api/products/alternatives/route');
  const { reserveSpend, resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const { NextRequest } = await import('next/server');

  const asked = verifiedProduct({ id: 'obf_t354_asked', name: 'テスト ファンデーション', brand: 'テスト', category: 'foundation', ingredients: ['水', 'グリセリン', 'メトキシケイヒ酸エチルヘキシル'] });
  const analysis = analyzeProduct(asked);
  assert.deepStrictEqual(analysis.safeAlternatives, []);
  assert.strictEqual(wantsAutoAlternatives(analysis), true);
  // 代わりの商品があるカード・代わりの商品を出さない分析・種類の分からない製品（化粧下地）では探さない
  assert.strictEqual(wantsAutoAlternatives({ ...analysis, safeAlternatives: [asked] }), false);
  assert.strictEqual(wantsAutoAlternatives({ ...analysis, safeAlternatives: undefined }), false);
  const primer = verifiedProduct({ id: 'obf_t354_primer', name: 'テスト 化粧下地', brand: 'テスト', category: 'other', ingredients: asked.ingredients });
  assert.strictEqual(wantsAutoAlternatives(analyzeProduct(primer)), false);

  const clean = '水、BG、グリセリン、酸化チタン、酸化亜鉛、スクワラン、ペンチレングリコール、セラミドNP、ヒアルロン酸Na';
  const item = (code: string, name: string, list: string) => ({
    itemName: name, itemCode: `r:${code}`, itemUrl: `https://item.rakuten.co.jp/r/${code}/`, availability: 1, itemPrice: 1980, taxFlag: 0,
    itemCaption: `肌にやさしい商品です。<br>【全成分】<br>${list}<br>【使用方法】適量を手に取り…`,
  });
  const ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID', 'RAKUTEN_AFFILIATE_ID', 'SPEND_BACKGROUND_SHARE', 'TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY', 'SESSION_SECRET'];
  const savedEnv = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  let hosts: string[] = [];
  let sentToShops = '';
  let rakutenStatus = 200;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    hosts.push(url.hostname);
    if (url.hostname === 'openapi.rakuten.co.jp') {
      sentToShops = url.searchParams.get('keyword') ?? '';
      if (rakutenStatus !== 200) return new Response('{}', { status: rakutenStatus });
      return Response.json({ items: [item('1', 'ハダヤサシ ファンデーション', clean), item('2', 'ヒザシ ファンデーション', `${clean}、オクトクリレン`)] });
    }
    // JAN コードだけの商品：押したときは楽天・有料の調べものに進むが、自動の検索では進まない
    if (url.hostname === 'shopping.yahooapis.jp') {
      return Response.json({ hits: [{ name: 'ベツノ ファンデーション', code: 'y_1', url: 'https://store.shopping.yahoo.co.jp/s/y1.html', inStock: true, condition: 'new', brand: { name: 'ベツノ' }, janCode: '4901301354354' }] });
    }
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;
  const post = async (body: unknown) => {
    hosts = [];
    const res = await POST(new NextRequest('http://localhost/api/products/alternatives', {
      method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.54' }, body: JSON.stringify(body),
    }));
    return { status: res.status, data: (await res.json()) as { products: Product[]; credits: string[] } };
  };
  try {
    for (const k of ENV) delete process.env[k];
    process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
    process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
    process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
    process.env.RAKUTEN_AFFILIATE_ID = '0a1b2c3d.4e5f6a7b.0a1b2c3e.8c9d0e1f';
    resetSpendCap();
    // AI・Web 検索が使える設定でも、呼ぶのはお店の API の1回ずつだけ
    setGatewayEnv();
    const found = await post({ product: asked });
    assert.strictEqual(found.status, 200);
    assert.deepStrictEqual([...hosts].sort(), ['openapi.rakuten.co.jp', 'shopping.yahooapis.jp']);
    assert.ok(!sentToShops.includes('テスト'), sentToShops);
    assert.deepStrictEqual(found.data.products.map((p) => p.id), ['shoptext_rakuten_r:1']);
    assert.ok(found.data.products.every((p) => p.uvAbsorberFree && p.shopLink?.sponsored));
    assert.deepStrictEqual(found.data.credits, ['rakuten']);
    // ボタンで探したときと同じカード：「PR」の表示と、sponsored のリンク
    const [html] = render([{ card: 'suggestion', props: { products: found.data.products, isAlternatives: true, credits: ['rakuten'] } }]);
    assert.strictEqual(html.split('<h2').length - 1, found.data.products.length);
    // 見出しに1つ。カードには、楽天の商品説明への出典のリンクと、販売ページ・検索のリンクに1つずつ
    const [heading, ...cards] = html.split('<h2');
    assert.strictEqual(prCount(heading), 1);
    for (const c of cards) assert.strictEqual(prCount(c), 2);
    assert.ok(html.includes('紫外線吸収剤フリー') && html.includes('hb.afl.rakuten.co.jp'));
    for (const [, rel] of html.matchAll(/<a [^>]*href="https:\/\/(?:hb\.afl|www\.amazon)[^"]*"[^>]*rel="([^"]*)"/g)) assert.ok(rel.includes('sponsored'), rel);

    // 種類の分からない製品・形の違う本文では、お店を呼ばない
    assert.deepStrictEqual((await post({ product: primer })).data.products, []);
    assert.deepStrictEqual(hosts, []);
    assert.strictEqual((await post({ product: { name: 'x' } })).status, 400);
    assert.deepStrictEqual(hosts, []);

    // 楽天に回数の上限で断られても、やり直さない
    rakutenStatus = 429;
    assert.deepStrictEqual((await post({ product: asked })).data.products, []);
    assert.strictEqual(hosts.filter((h) => h === 'openapi.rakuten.co.jp').length, 1);
    rakutenStatus = 200;

    // 自動の検索は、1分の枠の半分まで。残りは押した利用者のために空いている
    resetSpendCap();
    for (let i = 0; i < 25; i++) for (const api of ['rakuten_api', 'yahoo_api'] as const) assert.ok(await reserveSpend(api, 0));
    assert.deepStrictEqual((await post({ product: asked })).data.products, []);
    assert.deepStrictEqual(hosts, []);
    assert.ok(await reserveSpend('rakuten_api', 0), 'A visitor who presses the button can still search');

    // 1人（IP）の上限を超えたら、お店を呼ばない
    resetSpendCap();
    const limited = await withCloudflareEnv({ SHOP_RATE_LIMITER: { async limit() { return { success: false }; } } }, () => post({ product: asked }));
    assert.strictEqual(limited.status, 429);
    assert.deepStrictEqual(hosts, []);

    // ブラウザ側：同意の前は送らず、何も出さない
    assert.deepStrictEqual(await fetchAutoAlternatives(asked, null), { products: [], credits: [] });
    assert.deepStrictEqual(hosts, []);
  } finally {
    globalThis.fetch = originalFetch;
    clearGatewayEnv();
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetSpendCap();
  }
});

test('355. 「ノンケミカル」 is left out of mask searches, and of lip searches that already say 「無香料」, where it finds nothing; other lip searches and other kinds keep the word, and the ingredient check still removes UV absorbers', async () => {
  const { alternativeRequestFromProduct, shopTerms } = await import('../../src/lib/services/alternatives-service');
  const { alternativeGate } = await import('../../src/lib/analyzer/alternative-gate');
  const product = (category: Product['category'], name: string, extra: string[] = []) =>
    verifiedProduct({ id: `obf_t355_${name}`, name, brand: 'テスト', category, ingredients: ['スクワラン', 'グリセリン', 'オクトクリレン', ...extra] });
  for (const [category, name, plain] of [['other', 'テスト リップクリーム', ['ノンケミカル']], ['mask', 'テスト シートマスク', []]] as const) {
    const req = alternativeRequestFromProduct(product(category, name));
    assert.deepStrictEqual(shopTerms(req), [...plain], name);
    // 香料・精油を避けるときは、並び順にかかわらず「無香料」だけ
    for (const scent of ['香料', 'ラベンダー油']) {
      assert.deepStrictEqual(shopTerms(alternativeRequestFromProduct(product(category, name, [scent]))), ['無香料'], `${name} ${scent}`);
    }
    const passes = alternativeGate(req.avoid);
    assert.strictEqual(passes(verifiedProduct({ ...product(category, name), id: 'obf_t355_a', ingredients: ['水', 'BG', 'エチルヘキシルトリアゾン'] })), false, name);
    assert.strictEqual(passes(verifiedProduct({ ...product(category, name), id: 'obf_t355_b', ingredients: ['水', 'BG', 'グリセリン'] })), true, name);
  }
  for (const [category, name] of [['sunscreen', 'テスト UV ジェル'], ['foundation', 'テスト ファンデーション']] as const) {
    assert.ok(shopTerms(alternativeRequestFromProduct(product(category, name))).includes('ノンケミカル'), name);
  }
});

test('356. A shop description that says what a product does not contain is never read as its ingredients: 「成分表示に敏感な方、…」 is not a heading, and a list mixed with 「…、エタノール 無添加」 is refused, not trimmed', async () => {
  const { cutIngredientBlock, ingredientsFromCaption } = await import('../../src/lib/services/shop-ingredients');
  const { alternativeCautions } = await import('../../src/lib/analyzer/alternative-gate');
  const list = '水、DPG、グリセリン、トリエチルヘキサノイン、酸化チタン、BG、シア脂、ヒアルロン酸Na、トコフェロール、ユーカリ葉油、カルボマー、水酸化K';
  const claims = '・紫外線吸収剤、合成香料、タール色素、パラベン、鉱物油、エタノール 無添加 ・石けんラク落ち処方 ・ユーカリの香り';
  const names = async (caption: string) => (await ingredientsFromCaption(caption))?.ingredients ?? null;
  const cautions = async (caption: string) => alternativeCautions(verifiedProduct({ ingredients: (await names(caption)) ?? [] }));

  // 実際の出品の形（2026-12-28）：文の中の「成分」から読み始め、宣伝の「合成香料」「エタノール 無添加」を成分にしていた
  const real = `敏感肌の方に向けたシリーズ。成分表示に敏感な方、お子様にもオススメです。${claims} 【原材料・成分】 ${list}【使用方法】適量を手に取り…`;
  assert.deepStrictEqual(await names(real), list.split('、'));
  // 正しい注意（ユーカリ葉油）は残り、宣伝の成分だけが消える
  assert.deepStrictEqual(await cautions(real), ['ユーカリ葉油']);

  // 本当にエタノール・香料を含む商品の注意は、同じ宣伝が前にあっても消えない
  const contains = `${list}、エタノール、香料`;
  assert.deepStrictEqual(await cautions(real.replace(list, contains)), ['ユーカリ葉油', 'エタノール', '香料']);
  assert.deepStrictEqual(await cautions(`全成分：${contains} 内容量 50ml`), ['ユーカリ葉油', 'エタノール', '香料']);

  // 宣伝が一覧に混ざったら、その項目だけを除かず、一覧ごと使わない（その商品は出さない）
  for (const tail of ['、パラベン、エタノール 無添加', '、パラベン、香料不使用', ' ●パラベン、香料、エタノール 不使用']) {
    assert.strictEqual(await names(`全成分：${list}${tail} 内容量 50ml`), null, tail);
  }
  // 一覧ではない所から読み始めて、途中に本当の見出しがあるときも使わない
  assert.strictEqual(cutIngredientBlock(`うるおうシリーズ。成分いろいろ、${claims} 【原材料・成分】${list} 内容量 50ml`), null);
  // 「成分」のすぐあとから始まる本当の一覧は、今までどおり読む
  assert.strictEqual(cutIngredientBlock(`うるおいを与えます。成分${list} 内容量 50ml`), list);
  assert.strictEqual(cutIngredientBlock(`うるおいを与えます。成分はちみつ、${list} 内容量 50ml`), `はちみつ、${list}`);
});

test('357. A lip scrub is no alternative to a lip balm or lip color, and lip scrubs are only offered for a lip scrub', async () => {
  const { categoryFromText, kindLabel, subKindFit, subKindFromText } = await import('../../src/lib/analyzer/product-category');
  const { fitsKind } = await import('../../src/lib/analyzer/alternative-gate');
  const { shopSearchLabel } = await import('../../src/lib/services/shop-alternatives');
  for (const name of ['レブロン キス シュガースクラブ リップ', 'リップスクラブ', 'リップバーム シュガー スクラブ', 'Lip Scrub']) {
    assert.strictEqual(categoryFromText(name), 'lip', name);
    assert.strictEqual(subKindFromText('lip', name), 'lip_scrub', name);
    for (const wanted of ['lip_care', 'lip_color', undefined] as const) {
      assert.strictEqual(fitsKind({ category: 'lip', name }, 'lip', wanted), false, `${name} ${wanted}`);
    }
    assert.strictEqual(fitsKind({ category: 'lip', name }, 'lip', 'lip_scrub'), true, name);
  }
  // 本番で出た名前（2026-12-28）。リップの語が無くても、スクラブと分かる
  assert.strictEqual(fitsKind({ category: 'lip', name: 'レブロン キスシュガースクラブ' }, 'lip', 'lip_care'), false);
  assert.strictEqual(subKindFit('lip_scrub', 'lip_care', 'lip'), 'other');
  assert.strictEqual(subKindFit('lip_scrub', undefined, 'lip'), 'other');
  assert.strictEqual(subKindFromText('lip', 'ノンスクラブ リップクリーム'), 'lip_care');
  // ほかの種類のスクラブ（洗顔料）は今までどおり
  assert.strictEqual(subKindFromText('cleanser', '炭 スクラブ 洗顔'), 'face_wash');
  assert.strictEqual(kindLabel('lip', 'lip_scrub'), 'リップスクラブ');
  assert.strictEqual(shopSearchLabel('lip', 'lip_scrub'), 'リップスクラブ');
});

test('358. In a shop description, 「リモネン(+/-)マイカ」 is two ingredients; a marker at the start of a name and a compound name with 「(+/-)-」 are read as before', async () => {
  const { ingredientsFromCaption } = await import('../../src/lib/services/shop-ingredients');
  const { alternativeCautions, alternativeGate } = await import('../../src/lib/analyzer/alternative-gate');
  const base = ['ヒマシ油', 'スクロース', 'シア脂', 'ミツロウ', 'グリセリン', 'スクワラン', 'トコフェロール'];
  const read = async (tail: string) => (await ingredientsFromCaption(`全成分：${base.join('、')}、${tail} 内容量 3g`))?.ingredients.slice(base.length);
  for (const mark of ['(+/-)', '（＋／－）', '[+/-]', '(+/−)', '(±)', ' (+/-) ']) {
    assert.deepStrictEqual(await read(`リモネン${mark}マイカ、酸化チタン`), ['リモネン', 'マイカ', '酸化チタン'], mark);
  }
  const names = [...base, ...(await read('リモネン(+/-)マイカ'))!];
  assert.deepStrictEqual(alternativeCautions(verifiedProduct({ ingredients: names })), ['リモネン']);
  // くっついて見えなかった2つ目の成分も、避ける成分の確認に入る
  const hidden = [...base, ...(await read('トコフェロール(+/-)オクトクリレン'))!];
  assert.strictEqual(alternativeGate([{ nameJa: 'オクトクリレン' }])(verifiedProduct({ ingredients: hidden })), false);
  // 項目の頭の印・化合物名の一部・終わりの印は、分け方を変えない
  assert.deepStrictEqual(await read('リモネン、(+/-)マイカ、酸化チタン'), ['リモネン', '(+/-)マイカ', '酸化チタン']);
  assert.deepStrictEqual(await read('(+/-)-リモネン、酢酸(±)-α-トコフェロール'), ['(+/-)-リモネン', '酢酸(±)-α-トコフェロール']);
});

test('359. Sulfites and thiosulfates are not explained as sulfate cleansers, and fatty acid esters are not explained as soap; real sulfate cleansers, fatty acids and soaps keep their ratings and texts', async () => {
  const { getOrGenerateIngredientExplanation } = await import('../../src/lib/services/dynamic-ingredient-service');
  const { findMatchingKnownIngredient } = await import('../../src/lib/analyzer/ingredient-match');
  const { analyzeProduct } = await import('../../src/lib/analyzer/ingredient-analyzer');
  const rated = (name: string) => findMatchingKnownIngredient(name) ?? getOrGenerateIngredientExplanation(name);
  const CLEANSER = /陰イオン界面活性剤/;
  const SOAP = /石けんの主原料/;

  // 亜硫酸塩（還元剤）。略した書き方・全角・英語名も同じ成分
  for (const name of ['ピロ亜硫酸Na', 'ピロ亜硫酸Ｎａ', 'ピロ亜硫酸ナトリウム', '亜硫酸Na', '亜硫酸水素Na', 'ピロ亜硫酸K', '無水亜硫酸Na', 'Sodium Metabisulfite', 'Sodium Sulfite']) {
    const k = rated(name);
    assert.deepStrictEqual([k.id, k.category, k.riskLevel], ['sulfites', 'preservative', 'low_caution'], name);
    assert.ok(!CLEANSER.test(k.reasonJa) && /接触アレルギー/.test(k.reasonJa), name);
    assert.ok((k.sources?.length ?? 0) > 0, name);
  }
  // チオ硫酸塩は、かぶれの注意を書かず、評価もしない。別の物（次亜硫酸Na・チオ硫酸金Na・無水硫酸Na）は、どちらの説明にもしない
  for (const name of ['チオ硫酸Na', 'チオ硫酸ナトリウム']) {
    const k = rated(name);
    assert.deepStrictEqual([k.category, k.riskLevel], ['other', 'unknown'], name);
    assert.match(k.reasonJa, /還元剤/);
    assert.ok(!CLEANSER.test(k.reasonJa) && !/接触アレルギー/.test(k.reasonJa), name);
  }
  for (const name of ['次亜硫酸Na', 'チオ硫酸金Na', '無水硫酸Na', '硫酸Na']) {
    assert.notStrictEqual(rated(name).id, 'sulfites', name);
    assert.strictEqual(rated(name).riskLevel, 'unknown', name);
  }
  // 本物の硫酸系・スルホン酸系の洗浄成分は、今までどおり
  for (const [name, risk] of [
    ['ラウリル硫酸Na', 'high_irritant'], ['ラウリル硫酸アンモニウム', 'high_irritant'], ['ラウレス硫酸Na', 'moderate_irritant'],
    ['ココ硫酸Na', 'moderate_irritant'], ['セチル硫酸Na', 'moderate_irritant'], ['ミレス硫酸Na', 'moderate_irritant'],
    ['オレフィン(C14-16)スルホン酸Na', 'moderate_irritant'], ['ドデシルベンゼンスルホン酸Na', 'moderate_irritant'],
  ] as const) {
    assert.deepStrictEqual([rated(name).category, rated(name).riskLevel], ['sulfate', risk], name);
  }

  // 脂肪酸のエステルは、説明だけ変わる（評価は今までどおり）
  for (const name of ['ミリスチン酸イソプロピル', 'パルミチン酸イソプロピル', 'パルミチン酸エチルヘキシル', 'パルミチン酸2-エチルヘキシル', 'イソステアリン酸イソステアリル', 'オレイン酸デシル', 'Isopropyl Myristate']) {
    assert.deepStrictEqual([rated(name).category, rated(name).riskLevel], ['other', 'safe'], name);
    assert.ok(!SOAP.test(rated(name).reasonJa) && /エステル油/.test(rated(name).reasonJa), name);
  }
  for (const name of ['パルミチン酸デキストリン', 'ミリスチン酸デキストリン', 'ステアリン酸イヌリン', '(パルミチン酸/エチルヘキサン酸)デキストリン']) {
    assert.deepStrictEqual([rated(name).category, rated(name).riskLevel], ['other', 'safe'], name);
    assert.ok(!SOAP.test(rated(name).reasonJa) && /ゲル状/.test(rated(name).reasonJa), name);
  }
  // 脂肪酸・石けんは、今までどおり
  for (const name of ['ミリスチン酸', 'ステアリン酸', 'パルミチン酸', 'ミリスチン酸K', 'ステアリン酸K', 'ステアリン酸Na']) {
    assert.ok(SOAP.test(rated(name).reasonJa), name);
    assert.strictEqual(rated(name).riskLevel, 'safe', name);
  }
  assert.deepStrictEqual([rated('ラウリン酸').riskLevel, rated('ラウリン酸K').riskLevel, rated('石ケン素地').riskLevel], ['low_caution', 'low_caution', 'low_caution']);
  // エステルでも、油ではないもの（PEG・グリコール・ビタミンA）は、エステル油と説明しない（ラウリン酸のエステルは 362）
  for (const name of ['ステアリン酸PEG-100', 'ジステアリン酸グリコール', 'パルミチン酸レチニル']) {
    assert.ok(!/エステル油/.test(rated(name).reasonJa), name);
  }

  // カードの判定：香料・エタノールなどの無い製品は、ピロ亜硫酸Na だけで「刺激」にならない
  const card = analyzeProduct(verifiedProduct({ id: 'obf_t359', ingredients: ['水', 'グリセリン', 'ステアリン酸', 'ピロ亜硫酸Na'] }));
  assert.ok(!JSON.stringify(card).includes('陰イオン界面活性剤'));
});

test('360. Known allergens are not hidden: hair dyes, persulfates, benzophenones, rosin esters, betaine salicylate, propolis and unrated 表示指定成分 get a caution (label check 2026-12-28)', async () => {
  const { getOrGenerateIngredientExplanation } = await import('../../src/lib/services/dynamic-ingredient-service');
  const { findMatchingKnownIngredient } = await import('../../src/lib/analyzer/ingredient-match');
  const { analyzeProduct } = await import('../../src/lib/analyzer/ingredient-analyzer');
  const { mildCautionNames } = await import('../../src/lib/caution-reason');
  const { isUvAbsorberName } = await import('../../src/lib/analyzer/uv-absorber');
  const { DESIGNATED_INGREDIENTS } = await import('../../src/lib/data/labeling-designated-jp');
  const rated = (name: string) => findMatchingKnownIngredient(name) ?? getOrGenerateIngredientExplanation(name);
  const check = (id: string, risk: string, names: string[]) => {
    for (const name of names) assert.deepStrictEqual([rated(name).id, rated(name).riskLevel], [id, risk], name);
  };
  // 塩の書き方（前・後ろ・英語）が違っても同じ評価。洗浄成分・フェノキシエタノールにしない
  check('hair_dye_ppd', 'high_irritant', ['パラフェニレンジアミン', '硫酸パラフェニレンジアミン', 'パラフェニレンジアミン硫酸塩', '塩酸パラフェニレンジアミン', 'トルエン-2,5-ジアミン硫酸塩', 'トルエン-2,5-ジアミン', 'p-Phenylenediamine', 'Toluene-2,5-Diamine Sulfate']);
  check('hair_dye_intermediates', 'moderate_irritant', ['2,4-ジアミノフェノキシエタノールHCl', '塩酸2,4-ジアミノフェノキシエタノール', '2,4-Diaminophenoxyethanol HCl', 'パラアミノフェノール', '5-アミノオルトクレゾール硫酸塩', 'N-フェニルパラフェニレンジアミン', "硫酸2,2'-[(4-アミノフェニル)イミノ]ビスエタノール"]);
  check('persulfates', 'moderate_irritant', ['過硫酸アンモニウム', '過硫酸K', '過硫酸ナトリウム', 'Ammonium Persulfate']);
  assert.ok(!/界面活性剤/.test(rated('過硫酸アンモニウム').reasonJa));
  check('phenoxyethanol', 'low_caution', ['フェノキシエタノール', 'Phenoxyethanol']);

  // 同じ紫外線吸収剤は、日本の表示名称と INCI 名で同じ評価
  for (const n of [1, 2, 3, 4, 5, 6, 9]) {
    const [ja, inci, en] = [`オキシベンゾン-${n}`, `ベンゾフェノン-${n}`, `Benzophenone-${n}`].map(rated);
    assert.ok(ja.id === inci.id && inci.id === en.id, `${n}: ${ja.id} ${inci.id} ${en.id}`);
    assert.deepStrictEqual([ja.category, ja.riskLevel], ['uv_filter', 'high_irritant'], String(n));
    assert.ok(isUvAbsorberName(`ベンゾフェノン-${n}`));
  }
  assert.notStrictEqual(rated('オキシベンゾン-4').id, 'oxybenzone');

  check('rosin_esters', 'low_caution', ['ロジン', 'ロジン酸グリセリル', '水添ロジン酸グリセリル', 'Glyceryl Rosinate', 'Glyceryl Hydrogenated Rosinate']);
  for (const name of ['チロシン', 'Tyrosine', 'Acetyl Tyrosine']) assert.notStrictEqual(rated(name).id, 'rosin_esters', name);
  check('betaine_salicylate', 'active_caution', ['サリチル酸ベタイン', 'ベタインサリチル酸', 'Betaine Salicylate']);
  for (const name of ['ラウリルベタイン', 'ココベタイン']) assert.match(rated(name).nameEn, /Mild Surfactant/, name);
  check('propolis', 'low_caution', ['プロポリスエキス', 'プロポリス', 'Propolis Extract']);
  assert.ok(!/植物/.test(rated('プロポリスエキス').reasonJa + rated('プロポリスエキス').sensitiveSkinAdviceJa));

  // 表示指定成分に「未評価」は無い（告示の名前。名前が範囲を表すだけの項目を除く）
  const unrated = DESIGNATED_INGREDIENTS.map((d) => d.nameJa).filter((n) => rated(n).riskLevel === 'unknown');
  assert.ok(unrated.every((n) => /及び|塩類|限る|ホルモン|エステル/.test(n)), unrated.join('、'));
  // 1つでも入っていれば、総合判定は「刺激成分は見当たりませんでした」にならない
  const base = ['水', 'グリセリン', 'BG', 'キサンタンガム'];
  const card = (...extra: string[]) => analyzeProduct(verifiedProduct({ id: `obf_t360_${extra[0] ?? 'base'}`, ingredients: [...base, ...extra] }));
  assert.strictEqual(card().overallRiskLevel, 'safe');
  for (const name of ['ラノリン', 'DMDMヒダントイン', 'イソプロピルメチルフェノール', 'レゾルシン']) {
    const r = card(name);
    assert.strictEqual(r.overallRiskLevel, 'caution', name);
    assert.ok(r.summaryJa.includes('表示指定成分') && !r.summaryJa.includes('見当たりませんでした'), r.summaryJa);
    assert.deepStrictEqual(mildCautionNames(r), [name]);
  }
  assert.strictEqual(card('パラフェニレンジアミン').overallRiskLevel, 'warning');
  // 刺激の報告が少ないと評価済みの表示指定成分（セタノール等）と、評価済みの防腐剤は、今までどおり
  assert.strictEqual(card('セタノール').overallRiskLevel, 'safe');
  for (const name of ['ソルビン酸K', 'ソルビン酸', 'デヒドロ酢酸Na', 'デヒドロ酢酸']) assert.deepStrictEqual([rated(name).category, card(name).overallRiskLevel], ['preservative', 'safe'], name);
});

test('361. Look-alike names are not warned about: other solvents, English citrus extracts, geranylgeraniol, coenzyme Q10 and sulfate esters; the real ones keep their ratings (label check 2026-12-28)', async () => {
  const { getOrGenerateIngredientExplanation } = await import('../../src/lib/services/dynamic-ingredient-service');
  const { findMatchingKnownIngredient } = await import('../../src/lib/analyzer/ingredient-match');
  const rated = (name: string) => findMatchingKnownIngredient(name) ?? getOrGenerateIngredientExplanation(name);
  const seen = (name: string) => [rated(name).category, rated(name).riskLevel];

  assert.deepStrictEqual(seen('フェノキシイソプロパノール'), ['preservative', 'low_caution']);
  assert.strictEqual(rated('ジイソプロパノールアミン').nameEn, rated('TEA').nameEn);
  assert.strictEqual(rated('トリイソプロパノールアミン').nameEn, rated('TEA').nameEn);
  assert.deepStrictEqual(seen('ブトキシエタノール'), ['other', 'unknown']);
  assert.match(rated('ブトキシエタノール').reasonJa, /溶剤/);
  for (const name of ['エタノール', '無水エタノール', '発酵エタノール', '変性アルコール', 'Alcohol Denat.', '30%エタノール水溶液', 'イソプロパノール', 'イソプロピルアルコール', 'Isopropyl Alcohol']) {
    assert.deepStrictEqual(seen(name), ['drying_alcohol', 'moderate_irritant'], name);
  }

  // 英語の柑橘の名前は、日本語の名前と同じ評価。果皮の精油は今までどおり
  for (const [en, ja] of [['Citrus Grandis Seed Extract', 'グレープフルーツ種子エキス'], ['Citrus Limon Fruit Extract', 'レモン果実エキス'], ['Citrus Aurantium Dulcis Peel Extract', 'オレンジ果皮エキス'], ['Citrus Aurantium Dulcis Flower Water', 'オレンジ花水']]) {
    assert.deepStrictEqual(seen(en), seen(ja), en);
  }
  for (const name of ['Citrus Limon Peel Oil', 'Citrus Grandis Peel Oil', 'Citrus Aurantium Dulcis (Orange) Oil', 'オレンジ果皮油']) assert.deepStrictEqual(seen(name), ['essential_oil', 'high_irritant'], name);

  assert.notStrictEqual(rated('ゲラニルゲラニオール').category, 'essential_oil');
  assert.notStrictEqual(rated('Geranylgeraniol').category, 'essential_oil');
  assert.deepStrictEqual(seen('ゲラニオール'), ['essential_oil', 'high_irritant']);

  for (const name of ['Coenzyme Q10', '補酵素Q10', 'コエンザイムQ10', 'ユビデカレノン', 'Ubiquinone']) assert.deepStrictEqual(seen(name), seen('ユビキノン'), name);
  assert.notStrictEqual(rated('酵素処理イソクエルシトリン').category, 'potent_active');
  for (const name of ['パパイン', 'プロテアーゼ', '酵素']) assert.deepStrictEqual(seen(name), ['potent_active', 'active_caution'], name);

  for (const name of ['アスコルビル硫酸2Na', 'アスコルビン酸硫酸2Na', 'グルコサミン硫酸塩', 'コレステリル硫酸Na', 'コレステロール硫酸Na', 'デルマタン硫酸Na', 'ヘパラン硫酸Na']) {
    assert.notStrictEqual(rated(name).category, 'sulfate', name);
  }
  assert.strictEqual(rated('アスコルビル硫酸2Na').nameEn, rated('アスコルビルグルコシド').nameEn);
  for (const name of ['ラウレス硫酸Na', 'ココ硫酸Na', 'セチル硫酸Na', 'ミレス硫酸Na', 'ドデシルベンゼンスルホン酸Na']) assert.deepStrictEqual(seen(name), ['sulfate', 'moderate_irritant'], name);
  assert.deepStrictEqual(seen('ラウリル硫酸Na'), ['sulfate', 'high_irritant']);
});

test('362. Look-alike names get the explanation of what they are: thickeners are not a scrub, fatty acid derivatives are not soap, acylated amino acids and peptides are not cleansers, plant and pseudo-ceramides are not human-type (label check 2026-12-28)', async () => {
  const { getOrGenerateIngredientExplanation } = await import('../../src/lib/services/dynamic-ingredient-service');
  const { findMatchingKnownIngredient } = await import('../../src/lib/analyzer/ingredient-match');
  const rated = (name: string) => findMatchingKnownIngredient(name) ?? getOrGenerateIngredientExplanation(name);
  // [名前, 評価, 説明にある言葉, 説明に無い言葉]
  const expected: [string[], string, RegExp, RegExp][] = [
    [['ヒドロキシエチルセルロース', 'セルロースガム', 'ヒドロキシプロピルメチルセルロース', 'カルボキシメチルセルロースNa', 'Hydroxyethylcellulose', 'Cellulose Gum'], 'safe', /とろみ/, /スクラブ|粒子/],
    [['ステアリン酸PEG-100', 'ジステアリン酸PEG-150', 'PEG-100 Stearate', 'モノステアリン酸ポリエチレングリコール'], 'safe', /水と油を混ぜ/, /石けん/],
    [['ラウリン酸PEG-8'], 'low_caution', /水と油を混ぜ/, /石けん/],
    [['ステアリン酸グリコール', 'ジステアリン酸グリコール', 'ステアリン酸PG'], 'safe', /不透明/, /石けん/],
    [['ステアリン酸Mg', 'ステアリン酸亜鉛', 'ジステアリン酸Al', 'ミリスチン酸Zn'], 'safe', /粉が固まる/, /石けん/],
    [['ラウリン酸亜鉛'], 'low_caution', /粉が固まる/, /石けん/],
    [['ポリヒドロキシステアリン酸'], 'safe', /分散剤/, /石けん/],
    [['ジパルミチン酸ピリドキシン'], 'safe', /ビタミンB6/, /石けん/],
    [['ラウリン酸ヘキシル', 'ラウリン酸メチルヘプチル', 'イソステアリン酸水添ヒマシ油'], 'safe', /エステル油/, /石けん/],
    [['パルミチン酸レチニル', '酢酸レチニル'], 'active_caution', /皮むけ/, /石けん/],
    [['ラウロイルリシン', 'ラウロイルグルタミン酸ジ(フィトステリル/オクチルドデシル)', 'ラウロイルサルコシンイソプロピル'], 'safe', /洗浄成分ではありません/, /泡立ち/],
    [['ミリストイルペンタペプチド-17', 'ミリストイルヘキサペプチド-16'], 'unknown', /ペプチド/, /泡立ち/],
    [['グルコシルセラミド', 'ガラクトシルセラミド'], 'safe', /糖セラミド/, /同じ構造/],
    [['ヘキサデシロキシPGヒドロキシエチルヘキサデカナミド', 'セチルPGヒドロキシエチルパルミタミド', 'セラミド機能成分'], 'safe', /疑似セラミド/, /同じ構造/],
    [['スクロース', 'Sucrose', 'グリセリルグルコシド'], 'safe', /うるおい/, /脂肪酸/],
    [['グリセリルアスコルビン酸', '3-グリセリルアスコルビン酸', 'Glyceryl Ascorbate'], 'low_caution', /ビタミンC誘導体/, /脂肪酸/],
    [['ホホバ種子粉末'], 'low_caution', /スクラブ/, /ヴェール/],
    [['ラウレス-4カルボン酸Na', 'トリデセス-6カルボン酸Na'], 'low_caution', /洗浄成分/, /可溶化剤/],
    [['PEG/PPG-14/7ジメチルエーテル', 'PEG/PPG-9/2ジメチルエーテル'], 'low_caution', /うるおい/, /乳化剤/],
    [['エチル硫酸ラノリン脂肪酸アミノプロピルエチルジメチルアンモニウム', 'クオタニウム-33'], 'unknown', /洗浄成分ではありません/, /脱脂力/],
    [['コーンスターチ', 'トウモロコシデンプン'], 'safe', /デンプンの粉/, /抱え込んで/],
    [['トリエトキシカプリリルシラン'], 'safe', /粉の表面/, /ヴェール/],
    [['ビスブチルジメチコンポリグリセリル-3'], 'safe', /シリコーン系の乳化剤/, /脂肪酸/],
    // 変えないもの
    [['ステアリン酸', 'ステアリン酸Na', 'ミリスチン酸', 'パルミチン酸', 'ステアリン酸TEA'], 'safe', /石けん/, /分散剤/],
    [['ラウリン酸', 'ラウリン酸Na'], 'low_caution', /石けん/, /分散剤/],
    [['結晶セルロース', 'セルロース', 'コンニャク根粉'], 'low_caution', /スクラブ/, /ポリマー/],
    [['ラウロイルグルタミン酸Na', 'ラウロイルメチルアラニンNa', 'ミリストイルグルタミン酸Na', 'ココイルグリシンK'], 'safe', /洗浄成分/, /ではありません/],
    [['ステアレス-2', 'ポリソルベート60', 'PEG-60水添ヒマシ油', 'PEG-10ジメチコン'], 'low_caution', /乳化剤/, /うるおい/],
    [['ステアリン酸グリセリル', 'ステアリン酸スクロース', 'ステアリン酸ソルビタン'], 'safe', /脂肪酸とグリセリン/, /石けん/],
    [['セラミドNP', 'セラミドAP'], 'safe', /同じ構造/, /疑似/],
    [['ホホバ種子油', 'ジメチコン'], 'safe', /ヴェール/, /スクラブ/],
    [['ラウレス硫酸Na', 'ココ硫酸Na', 'ラウレス硫酸アンモニウム'], 'moderate_irritant', /洗浄成分|界面活性剤/, /くしどおり/],
  ];
  for (const [names, risk, has, hasNot] of expected) {
    for (const name of names) {
      const r = rated(name);
      assert.strictEqual(r.riskLevel, risk, name);
      assert.match(r.reasonJa, has, name);
      assert.ok(!hasNot.test(r.reasonJa), `${name}: ${r.reasonJa}`);
    }
  }
  // 「PEG-6」は「ポリエチレングリコール」と同じもの
  assert.strictEqual(rated('PEG-6').reasonJa, rated('ポリエチレングリコール400').reasonJa);
  assert.strictEqual(rated('PEG-32').riskLevel, rated('ポリエチレングリコール400').riskLevel);
  // サリチル酸Na の説明は、酸の上限（0.2%）だけを書かない。英語名も同じ評価
  assert.match(rated('サリチル酸Na').sensitiveSkinAdviceJa, /塩は合計1\.0%/);
  assert.strictEqual(rated('Sodium Salicylate').id, rated('サリチル酸Na').id);
});

test('376. Every card and price row with a rel="sponsored" link has its own PR label, rows and buttons that are not sponsored are outside it, and the PR note names only the sponsored links on screen', () => {
  const product = (id: string, name: string, extra: Partial<Product> = {}) =>
    verifiedProduct({ id: `obf_t373_${id}`, name, brand: 'テスト', category: 'toner', ingredients: ['水', 'グリセリン'], ...extra });
  // 検索語の作れない名前（Amazon の検索だけが出る）
  const noSearch = product('none', '【公式】 500ml', { brand: '' });
  const rakuten = { href: 'https://hb.afl.rakuten.co.jp/x', sponsored: true };
  const yahooPlain = { href: 'https://store.shopping.yahoo.co.jp/x.html', sponsored: false };
  const offer = (shop: string, sponsored: boolean, href = `https://example.com/${shop}`) =>
    ({ shop, marketplace: '楽天市場', productName: 'テスト化粧水', priceYen: 1000, taxIncluded: true, sourceUrl: href, href, sponsored });
  const price = (productQuery: string, amazonUrl: string, offers: ReturnType<typeof offer>[]) =>
    ({ card: 'price' as const, props: { result: { productQuery, status: 'ok' as const, offers, checkedAt: '2026-12-21T00:00:00Z', amazonUrl, credits: [] } } });
  const suggestion = (...products: Product[]) => ({ card: 'suggestion' as const, props: { products, isAlternatives: true } });

  const fromRakutenText = product('r', 'もちもち化粧水', { ingredientSource: 'shop_listing', shopLink: rakuten });
  const [amazon, amazonOnly, all, mixed, sameLabel, source, amazonSource, plainList, prices, plainPrices] = render([
    { card: 'alternative', props: { products: [product('a', 'しっとり化粧水'), product('b', 'さっぱり化粧水'), noSearch] } },
    { card: 'alternative', props: { products: [noSearch] } },
    suggestion(product('a', 'しっとり化粧水', { shopLink: rakuten, yahooLink: { ...yahooPlain, sponsored: true } }), product('b', 'さっぱり化粧水')),
    suggestion(product('a', 'しっとり化粧水', { shopLink: rakuten, yahooLink: yahooPlain })),
    suggestion(product('a', 'しっとり化粧水', { shopLink: rakuten }), product('b', 'さっぱり化粧水', { shopLink: yahooPlain })),
    suggestion(fromRakutenText),
    { card: 'alternative', props: { products: [fromRakutenText] } },
    { card: 'suggestion', props: { products: [product('a', 'しっとり化粧水', { shopLink: rakuten })] } },
    price('しっとり化粧水', 'https://www.amazon.co.jp/s?k=x', [offer('one', true), offer('two', false), offer('three', true), offer('bad', true, 'javascript:0')]),
    price('', '', [offer('two', false)]),
  ]);

  const firstSponsored = (html: string) => html.search(/<a [^>]*rel="[^"]*sponsored/);
  // カードごとに1つ、そのカードの最初のアフィリエイトのリンクより前
  const eachCardLabelled = (html: string, heading: string, count: number) => {
    const cards = html.split(heading).slice(1);
    assert.strictEqual(cards.length, count);
    for (const c of cards) {
      assert.strictEqual(prCount(c), 1);
      assert.ok(firstSponsored(c) > c.indexOf('>PR<'));
    }
    return cards;
  };
  eachCardLabelled(amazon, '<h4', 3);
  eachCardLabelled(all, '<h2', 2);
  // 見出しの「PR」も残す
  for (const [html, mark] of [[amazon, '<h4'], [all, '<h2']]) assert.strictEqual(prCount(html.split(mark)[0]), 1);
  // 楽天の商品説明への出典のリンクには、そのリンクの「PR」もある
  for (const html of [source, amazonSource]) assert.strictEqual(prCount(html), 3);
  // アフィリエイトでない販売ページは「PR」より上
  for (const c of [eachCardLabelled(mixed, '<h2', 1)[0], eachCardLabelled(sameLabel, '<h2', 2)[1]]) {
    const plain = c.indexOf(yahooPlain.href);
    assert.ok(plain > 0 && plain < c.indexOf('>PR<'));
  }
  assert.strictEqual(prCount(plainList), 0);

  // 価格の行：アフィリエイトのリンクの行だけ。下の検索のリンクにも1つ
  const [head, ...rows] = prices.split('<li');
  const last = rows.pop()!.split('</ul>');
  rows.push(last[0]);
  assert.strictEqual(prCount(head), 1);
  assert.deepStrictEqual(rows.map(prCount), [1, 0, 1, 0]);
  assert.deepStrictEqual(rows.map((r) => firstSponsored(r) > 0), [true, false, true, false]);
  assert.strictEqual(prCount(last[1]), 1);
  assert.ok(firstSponsored(last[1]) > last[1].indexOf('>PR<'));
  assert.strictEqual(prCount(plainPrices), 0);
  assert.strictEqual(firstSponsored(plainPrices), -1);

  // 注意書きの名前は、画面にあるアフィリエイトのリンクとちょうど同じ
  const visibleLinks = (html: string) => [...html.matchAll(/<a [^>]*rel="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, rel, inner]) => ({
    sponsored: rel.includes('sponsored'),
    label: inner.replace(/<span class="sr-only">.*?<\/span>/g, '').replace(/<[^>]+>/g, ''),
  }));
  const named = (html: string, mark: string) => [...new RegExp(`${mark}((?:「[^」]*」(?:（[^）]*）)?)+)`).exec(html)![1].replace(/（[^）]*）/g, '').matchAll(/「([^」]*)」/g)].map((m) => m[1]);
  for (const html of [amazon, amazonOnly, all, mixed, sameLabel, source, amazonSource]) {
    const links = visibleLinks(html);
    assert.deepStrictEqual(named(html, 'PR：').sort(), [...new Set(links.filter((l) => l.sponsored).map((l) => l.label))].sort());
    const searches = links.map((l) => l.label).filter((l) => /で探す$|^Amazonで/.test(l));
    assert.deepStrictEqual(named(html, '※').sort(), [...new Set(searches)].sort());
  }
  assert.deepStrictEqual(named(amazonOnly, 'PR：'), ['Amazonで詳細・価格を見る']);
  assert.ok(!named(mixed, 'PR：').includes('Yahoo!ショッピングで見る'));
  // 同じ名前でアフィリエイトでないボタンもあるときは、どちらのことかを書く
  assert.ok(sameLabel.includes('「販売ページを見る」（各商品の「PR」の印より下のボタン）'));
  assert.ok(!all.includes('の印より下'));
  for (const html of [source, amazonSource]) assert.ok(named(html, 'PR：').includes('楽天市場の商品説明'));
});
