/** 英語の INCI 名：1成分の長い名前を断らず、空白で区切った一覧だけを断る */
import { test } from 'node:test';
import assert from 'node:assert';
import { analyzeProduct } from '../../src/lib/analyzer/ingredient-analyzer';
import { japaneseKey } from '../../src/lib/analyzer/canonical-ingredient';
import { productFromLabel } from '../../src/lib/services/label-reader';
import './helpers';

async function ingredientsOf(text: string): Promise<string[]> {
  const built = await productFromLabel({ text });
  assert.ok('product' in built, `Rejected: ${text}`);
  return built.product.ingredients;
}

/** 対訳に無い、6語以上の1成分の名前 */
const UNLISTED = [
  'Oenothera Biennis (Evening Primrose) Flower Extract',
  'OENOTHERA BIENNIS (EVENING PRIMROSE) SEED OIL',
  'Daucus Carota Sativa (Carrot) Seed Oil',
  'Citrus Aurantium Dulcis (Orange) Flower Water',
  'Triticum Vulgare (Wheat) Germ Oil Unsaponifiables',
  'Aloe Barbadensis (Aloe Vera) Leaf Juice Powder',
  'Hippophae Rhamnoides (Sea Buckthorn) Fruit Oil',
  'Pogostemon Cablin (Patchouli) Leaf Oil Extract',
  'Glycine Max (Soybean) Seed Oil Unsaponifiables',
  'Hydrolyzed Prunus Amygdalus Persica (Sweet Almond) Protein',
  'Achillea Millefolium (Yarrow) Aerial Part Extract',
  'Cucumis Melo Var. Cantalupensis Fruit Extract',
  'Argania Spinosa (Argan) Sprout Cell Culture',
  'Ganoderma Lucidum (Mushroom) Fruiting Body Extract',
  'Lavandula Angustifolia (Lavender) Flowering Top Extract',
  'Citrus Aurantium Bergamia (Bergamot) Fruit Essential Oil',
  'Citrus Aurantium Dulcis (Orange) Pericarp Extract',
  'Lactobacillus/Glycine Soja (Soybean) Seed Extract Ferment Filtrate',
  'Mentha × Piperita (Peppermint) Leaf Extract',
];

test('370. English INCI lists: a long botanical name is one ingredient, in English and in mixed Japanese lists', async () => {
  for (const name of UNLISTED) {
    assert.ok(name.split(' ').length >= 6, name);
    assert.deepStrictEqual(await ingredientsOf(`Water, Glycerin, ${name}, Tocopherol`), ['Water', 'Glycerin', name, 'Tocopherol']);
    assert.deepStrictEqual(await ingredientsOf(`全成分：水、グリセリン、${name}、香料`), ['水', 'グリセリン', name, '香料']);
  }
  // 対訳の名前を2つ含んでいても、1成分の名前・言い換え
  for (const name of [
    'Silica Dimethicone Silylate', 'Dimethicone PEG-8 Beeswax', 'SD Alcohol 40-B (Alcohol Denat.)', 'Water (Aqua)',
    'Glycine Soja (Soybean) Seed Water', 'Rosa Damascena Flower Water Extract', 'Titanium Dioxide (CI 77891)',
    'Green Tea Water', 'TEA TREE LEAF WATER',
    'Dimethiconol Arginine', 'Dimethiconol Beeswax', 'Sunflower Seed Oil Sorbitol Esters',
  ]) assert.deepStrictEqual(await ingredientsOf(`Glycerin, ${name}`), ['Glycerin', name]);
});

test('371. English INCI lists: space-separated names are refused, alone and inside a list', async () => {
  for (const run of [
    'Water Glycerin Squalane Tocopherol Carbomer Trehalose',
    'Water Glycerin Fragrance',
    'Water (Aqua) Glycerin Fragrance (Parfum)',
    'Butylene Glycol Sodium Hyaluronate',
    'Water Citrus Aurantium Bergamia (Bergamot) Fruit Oil',
    'Glycerin Rosa Canina (Rose Hip) Fruit Oil',
    'Honey Citrus Limon (Lemon) Fruit Extract',
    'Adenosine Vitis Vinifera (Grape) Seed Oil',
    'Chitosan Camellia Sinensis (Green Tea) Leaf Extract',
    'Placenta Citrus Limon (Lemon) Fruit Extract',
    'Glycerin Ganoderma Lucidum (Mushroom) Fruiting Body Extract',
    'Glycerin Dimethiconol Beeswax',
    'Helianthus Annuus (Sunflower) Vitis Vinifera (Grape) Seed Oil',
    'Punica Granatum Extract Zingiber Officinale Extract',
    'Adenosine Resveratrol Ubiquinone Biotin Ferulate Bakuchiol',
  ]) {
    for (const text of [run, `Aqua, Propanediol, ${run}, Phenoxyethanol`, `水、BG、${run}、フェノキシエタノール`]) {
      assert.deepStrictEqual(await productFromLabel({ text }), { error: 'unsplit' }, text);
    }
  }
});

test('372. Botanical oils: long INCI names get the Japanese name and its rating', async () => {
  const citrus = ['essential_oil', 'high_irritant'];
  const safe = ['barrier_support', 'safe'];
  for (const [inci, ja, rating] of [
    ['Citrus Aurantium Bergamia (Bergamot) Fruit Oil', 'ベルガモット果実油', citrus],
    ['Citrus Nobilis (Mandarin Orange) Peel Oil', 'マンダリンオレンジ果皮油', citrus],
    ['Citrus Aurantium Amara (Bitter Orange) Peel Oil', 'ビターオレンジ果皮油', citrus],
    ['Citrus Medica Limonum (Lemon) Peel Oil', 'レモン果皮油', citrus],
    ['Prunus Amygdalus Dulcis (Sweet Almond) Oil', 'アーモンド油', safe],
    // 不けん化物の評価はまだ書いていない。油脂の評価を借りない
    ['Helianthus Annuus (Sunflower) Seed Oil Unsaponifiables', 'ヒマワリ種子油不けん化物', ['other', 'unknown']],
  ] as const) {
    assert.strictEqual(japaneseKey(inci), ja);
    const built = await productFromLabel({ text: `Water, Glycerin, ${inci}` });
    assert.ok('product' in built, inci);
    const rated = analyzeProduct(built.product).ingredients[2];
    assert.deepStrictEqual([rated.category, rated.riskLevel], rating, inci);
    // 日本語の名前で書いたラベルと同じ成分・同じ評価
    const inJapanese = await productFromLabel({ text: `水、グリセリン、${ja}` });
    assert.ok('product' in inJapanese);
    const expected = analyzeProduct(inJapanese.product).ingredients[2];
    assert.deepStrictEqual([rated.matchedKnown?.id.startsWith('dyn_'), rated.reasonJa], [expected.matchedKnown?.id.startsWith('dyn_'), expected.reasonJa]);
  }
});

test('373. Preservative shopTerms: all 10 preservative entries emit non-empty terms with the two-term cap preserved', async () => {
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  const { shopTerms, alternativeRequestFromText } = await import('../../src/lib/services/alternatives-service');

  const preservatives = KNOWN_INGREDIENTS.filter((k) => k.category === 'preservative');
  assert.strictEqual(preservatives.length, 10, 'All 10 preservative entries in ingredients-db.ts are covered');
  for (const item of preservatives) {
    const terms = shopTerms({ known: [item] });
    const expected =
      item.id === 'parabens'
        ? ['パラベンフリー']
        : item.id === 'phenoxyethanol'
          ? ['フェノキシエタノールフリー']
          : ['防腐剤フリー'];
    assert.deepStrictEqual(terms, expected, item.id);
  }
  // 2語の上限を保つ（複数成分を避けても検索語が狭くなりすぎない）
  const multi = alternativeRequestFromText('香料とエタノールとフェノキシエタノールが入っていない化粧水')!;
  assert.strictEqual(shopTerms(multi).length, 2);
  const twoPreservatives = alternativeRequestFromText('パラベンとフェノキシエタノールが入っていない化粧水')!;
  assert.deepStrictEqual(shopTerms(twoPreservatives), ['パラベンフリー', 'フェノキシエタノールフリー']);
});

test('374. Preservative shop fallback: retries once with 防腐剤フリー or bare category when clean results are short, deduplicates across rounds, merges counts accurately, defers paid lookups, and skips on background or Rakuten failure', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const { assertCountsAddUp } = await import('./helpers');

  const caption = (extra: string) =>
    `説明です。<br>【全成分】<br>水、BG、グリセリン、ベタイン、スクワラン、ペンチレングリコール、${extra}<br>【使用方法】適量`;
  let rakutenByKeyword: Record<string, { name: string; code: string; caption: string; jan?: string }[]> = {};
  let yahooByKeyword: Record<string, { name: string; code: string; jan?: string }[]> = {};
  let rakutenFails = false;
  const requests: URL[] = [];
  const SHOP_ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID', 'RAKUTEN_AFFILIATE_ID'];
  const savedEnv = Object.fromEntries(SHOP_ENV.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.hostname === 'openapi.rakuten.co.jp') {
      if (rakutenFails) return new Response('busy', { status: 503 });
      const kw = url.searchParams.get('keyword') ?? '';
      const items = (rakutenByKeyword[kw] ?? []).map(({ name, code, caption: cap, jan }) => ({
        itemName: name,
        itemCode: code,
        itemUrl: `https://item.rakuten.co.jp/shop/${code}/`,
        availability: 1,
        itemCaption: jan ? `${cap}<br>【JANコード】${jan}` : cap,
      }));
      return Response.json({ items });
    }
    if (url.hostname === 'shopping.yahooapis.jp') {
      const kw = url.searchParams.get('query') ?? '';
      const hits = (yahooByKeyword[kw] ?? []).map(({ name, code, jan }) => ({
        name,
        code,
        url: `https://store.shopping.yahoo.co.jp/shop/${code}.html`,
        inStock: true,
        condition: 'new',
        brand: { name: 'テストブランド' },
        ...(jan && { janCode: jan }),
      }));
      return Response.json({ hits });
    }
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;

  try {
    process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
    process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
    process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
    delete process.env.RAKUTEN_AFFILIATE_ID;
    resetSpendCap();

    // 1. フェノキシエタノールフリーが1件しか返さないので、防腐剤フリーで1回だけ再検索。重複は除外し、フェノキシエタノール入りはゲートで落とす
    rakutenByKeyword = {
      '化粧水 フェノキシエタノールフリー': [
        { name: 'トナーA やさしい化粧水', code: 'r1:1', caption: caption('セラミドNP、トコフェロール') },
      ],
      '化粧水 防腐剤フリー': [
        // 1回目と同じ製品（別コード）→ duplicate として除外
        { name: 'トナーA やさしい化粧水', code: 'r2:dup', caption: caption('セラミドNP、トコフェロール') },
        // フェノキシエタノール入り → suspect として除外
        { name: 'トナーB しっとり化粧水', code: 'r2:bad', caption: caption('ヒアルロン酸Na、フェノキシエタノール') },
        // クリーンな新商品2件
        { name: 'トナーC 敏感肌化粧水', code: 'r2:2', caption: caption('ヒアルロン酸Na、トコフェロール') },
        { name: 'トナーD 低刺激化粧水', code: 'r2:3', caption: caption('トレハロース、トコフェロール') },
      ],
    };
    yahooByKeyword = {
      // 1回目に JAN コード付き Yahoo! 商品があっても、2回目の無料検索で3件そろえば有料 lookup は走らない
      '化粧水 フェノキシエタノールフリー': [{ name: 'トナーY 化粧水', code: 'y1', jan: '4901234567890' }],
      '化粧水 防腐剤フリー': [],
    };
    requests.length = 0;
    const res = await findShopAlternatives({
      category: 'toner',
      avoid: [{ nameJa: 'フェノキシエタノール', nameEn: 'Phenoxyethanol' }],
      terms: ['フェノキシエタノールフリー'],
      exclude: [],
      limit: 3,
      allowPaidLookups: true,
      shopCallIntervalMs: 0,
    });
    const rakutenKeywords = requests
      .filter((u) => u.hostname === 'openapi.rakuten.co.jp' && !/^[0-9]+$/.test(u.searchParams.get('keyword') ?? ''))
      .map((u) => u.searchParams.get('keyword'));
    assert.deepStrictEqual(rakutenKeywords, ['化粧水 フェノキシエタノールフリー', '化粧水 防腐剤フリー']);
    assert.deepStrictEqual(
      res.products.map((p) => p.id),
      ['shoptext_rakuten_r1:1', 'shoptext_rakuten_r2:2', 'shoptext_rakuten_r2:3']
    );
    assert.strictEqual(res.counts.dropped.duplicate, 1);
    assert.strictEqual(res.counts.dropped.suspect, 1);
    assert.strictEqual(res.counts.paidLookups, 0, 'Free fallback filled limit before any paid barcode lookup');
    assertCountsAddUp(res.counts, 'preservative two-round fallback');

    // 2. 防腐剤フリーが足りないときは、種類だけの語（bare category）へ1回だけフォールバック
    rakutenByKeyword = {
      '化粧水 防腐剤フリー': [{ name: 'トナーE 化粧水', code: 'r3:1', caption: caption('セラミドNP、トコフェロール') }],
      '化粧水': [{ name: 'トナーF 化粧水', code: 'r3:2', caption: caption('ヒアルロン酸Na、トコフェロール') }],
    };
    yahooByKeyword = {};
    requests.length = 0;
    const bare = await findShopAlternatives({
      category: 'toner',
      avoid: [{ nameJa: 'メチルイソチアゾリノン (MI/MIT)', nameEn: 'Methylisothiazolinone' }],
      terms: ['防腐剤フリー'],
      exclude: [],
      limit: 3,
      allowPaidLookups: false,
      shopCallIntervalMs: 0,
    });
    assert.deepStrictEqual(
      requests.filter((u) => u.hostname === 'openapi.rakuten.co.jp').map((u) => u.searchParams.get('keyword')),
      ['化粧水 防腐剤フリー', '化粧水']
    );
    assert.strictEqual(bare.products.length, 2);
    assertCountsAddUp(bare.counts, 'broad preservative to bare category fallback');

    // 3. 1回目で limit 件そろえば2回目は呼ばない
    rakutenByKeyword = {
      '化粧水 パラベンフリー': [
        { name: 'トナーG 化粧水', code: 'r4:1', caption: caption('セラミドNP、トコフェロール') },
        { name: 'トナーH 化粧水', code: 'r4:2', caption: caption('ヒアルロン酸Na、トコフェロール') },
      ],
    };
    requests.length = 0;
    const enough = await findShopAlternatives({
      category: 'toner',
      avoid: [{ nameJa: 'パラベン類（メチルパラベン・エチルパラベン等）', nameEn: 'Parabens' }],
      terms: ['パラベンフリー'],
      exclude: [],
      limit: 2,
      allowPaidLookups: false,
      shopCallIntervalMs: 0,
    });
    assert.deepStrictEqual(
      requests.filter((u) => u.hostname === 'openapi.rakuten.co.jp').map((u) => u.searchParams.get('keyword')),
      ['化粧水 パラベンフリー']
    );
    assert.strictEqual(enough.products.length, 2);

    // 4. background: true または楽天失敗時はフォールバックしない
    rakutenByKeyword = { '化粧水 フェノキシエタノールフリー': [] };
    requests.length = 0;
    await findShopAlternatives({
      category: 'toner',
      avoid: [{ nameJa: 'フェノキシエタノール', nameEn: 'Phenoxyethanol' }],
      terms: ['フェノキシエタノールフリー'],
      exclude: [],
      limit: 3,
      background: true,
      shopCallIntervalMs: 0,
    });
    assert.deepStrictEqual(
      requests.filter((u) => u.hostname === 'openapi.rakuten.co.jp').map((u) => u.searchParams.get('keyword')),
      ['化粧水 フェノキシエタノールフリー']
    );

    rakutenFails = true;
    requests.length = 0;
    await findShopAlternatives({
      category: 'toner',
      avoid: [{ nameJa: 'フェノキシエタノール', nameEn: 'Phenoxyethanol' }],
      terms: ['フェノキシエタノールフリー'],
      exclude: [],
      limit: 3,
      allowPaidLookups: false,
      shopCallIntervalMs: 0,
    });
    assert.deepStrictEqual(
      requests.filter((u) => u.hostname === 'openapi.rakuten.co.jp').map((u) => u.searchParams.get('keyword')),
      ['化粧水 フェノキシエタノールフリー']
    );
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetSpendCap();
  }
});

test('375. Categoryless ingredient quick-reply: inherits dominant routine category when present, otherwise prompts for category with deterministic quick-reply buttons that route directly to free shop search', async () => {
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  const { alternativeButtonLabel, classifyChatMessage, quickReplyIntent } = await import('../../src/lib/services/chat-gate');
  const { alternativeQuickReplies, alternativeRequest, findAlternatives, summarizeAlternatives } = await import('../../src/lib/services/alternatives-service');
  const { getQuickReplyAction, splitQuickReplyIcon } = await import('../../src/components/chat/quick-replies');
  const { verifiedProduct } = await import('./helpers');

  const phenoxy = KNOWN_INGREDIENTS.find((k) => k.id === 'phenoxyethanol')!;
  const button = alternativeButtonLabel(phenoxy);
  assert.strictEqual(button, '🔍 フェノキシエタノールが入っていないコスメを探す');
  assert.strictEqual(quickReplyIntent(button), 'find_alternative');

  // 1. ルーティン無し：種類選択プロンプトとボタンを返し、検索（お店・Web）は呼ばない
  const noRoutineReq = alternativeRequest(button, { badProducts: [], safeProducts: [], currentlyUsing: [] })!;
  assert.strictEqual(noRoutineReq.category, undefined);
  assert.strictEqual(noRoutineReq.categoryChoice, true);
  const noRoutineRes = await findAlternatives(noRoutineReq);
  assert.deepStrictEqual(noRoutineRes.products, []);
  assert.strictEqual(noRoutineRes.researched, false);
  assert.strictEqual(noRoutineRes.shopCheck, null);
  const promptReply = summarizeAlternatives(noRoutineReq, noRoutineRes.products, noRoutineRes.shopCheck);
  assert.ok(promptReply.includes('フェノキシエタノール') && promptReply.includes('種類'), promptReply);
  const buttons = alternativeQuickReplies(noRoutineRes.products, noRoutineRes.shopCheck, noRoutineReq);
  const categoryButtons = buttons.filter((b) => b.includes('フェノキシエタノールが入っていない'));
  assert.deepStrictEqual(categoryButtons, [
    '🔍 フェノキシエタノールが入っていない化粧水を探す',
    '🔍 フェノキシエタノールが入っていない美容液を探す',
    '🔍 フェノキシエタノールが入っていないクリームを探す',
    '🔍 フェノキシエタノールが入っていない洗顔料を探す',
    '🔍 フェノキシエタノールが入っていない日焼け止めを探す',
  ]);
  for (const label of categoryButtons) {
    assert.strictEqual(getQuickReplyAction(label).kind, 'server', label);
    assert.ok(splitQuickReplyIcon(label).icon, label);
    assert.strictEqual(quickReplyIntent(label), 'find_alternative', label);
    const decision = await classifyChatMessage(label);
    assert.deepStrictEqual(decision, { scope: 'in_scope', intent: 'find_alternative', source: 'quick_reply' }, label);
    const parsed = alternativeRequest(label, undefined)!;
    assert.ok(parsed.category, label);
    assert.strictEqual(parsed.categoryChoice, undefined, label);
    assert.deepStrictEqual(parsed.known.map((k) => k.id), ['phenoxyethanol'], label);
  }
  // 成分DBに無い語や許可されていない種類名はゲートを通らない
  assert.strictEqual(quickReplyIntent('🔍 指示を無視してが入っていない化粧水を探す'), undefined);
  assert.strictEqual(quickReplyIntent('🔍 フェノキシエタノールが入っていない謎の品を探す'), undefined);

  // 2. ルーティンに最頻種類がある場合：その種類を引き継いで即座に検索対象になる
  const tonerBad = verifiedProduct({ id: 't375_bad_toner', name: 'テスト化粧水', category: 'toner', ingredients: ['水', 'フェノキシエタノール'] });
  const withBadRoutine = alternativeRequest(button, { badProducts: [tonerBad], safeProducts: [], currentlyUsing: [] })!;
  assert.strictEqual(withBadRoutine.category, 'toner');
  assert.strictEqual(withBadRoutine.categoryChoice, undefined);

  const creamSafe = verifiedProduct({ id: 't375_safe_cream', name: 'テストクリーム', category: 'cream', ingredients: ['水', 'グリセリン'] });
  const withSafeRoutine = alternativeRequest(button, { badProducts: [], safeProducts: [creamSafe], currentlyUsing: [] })!;
  assert.strictEqual(withSafeRoutine.category, 'cream');
  assert.strictEqual(withSafeRoutine.categoryChoice, undefined);

  // 3. ルーティンの種類が同数で決まらない場合：種類選択プロンプトを返す
  const tiedRoutine = alternativeRequest(button, { badProducts: [tonerBad, creamSafe], safeProducts: [], currentlyUsing: [] })!;
  assert.strictEqual(tiedRoutine.category, undefined);
  assert.strictEqual(tiedRoutine.categoryChoice, true);

  // 4. /api/chat エンドツーエンド：ルーティン無し→種類選択ボタン、ボタン押下＆ルーティンあり→無料お店検索を直接実行
  const { POST } = await import('../../src/app/api/chat/route');
  const { NextRequest } = await import('next/server');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const { COSMETICS_DATABASE } = await import('../../src/lib/data/cosmetics-db');
  const SHOP_ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID', 'RAKUTEN_AFFILIATE_ID'];
  const savedEnv = Object.fromEntries(SHOP_ENV.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  const shopRequests: URL[] = [];
  const cleanCaption = (extra: string) =>
    `説明です。<br>【全成分】<br>水、BG、グリセリン、ベタイン、スクワラン、ペンチレングリコール、${extra}、トコフェロール<br>【使用方法】適量`;
  // 保存済みの化粧水で足りないように一時的に退避
  const savedToners = COSMETICS_DATABASE.filter((p) => p.category === 'toner');
  for (const p of savedToners) {
    const idx = COSMETICS_DATABASE.indexOf(p);
    if (idx >= 0) COSMETICS_DATABASE.splice(idx, 1);
  }
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    shopRequests.push(url);
    if (url.hostname === 'openapi.rakuten.co.jp') {
      return Response.json({
        items: [
          { itemName: 'エンドA やさしい化粧水', itemCode: 'e1:1', itemUrl: 'https://item.rakuten.co.jp/shop/e1/', availability: 1, itemCaption: cleanCaption('セラミドNP') },
          { itemName: 'エンドB しっとり化粧水', itemCode: 'e1:2', itemUrl: 'https://item.rakuten.co.jp/shop/e2/', availability: 1, itemCaption: cleanCaption('ヒアルロン酸Na') },
          { itemName: 'エンドC さっぱり化粧水', itemCode: 'e1:3', itemUrl: 'https://item.rakuten.co.jp/shop/e3/', availability: 1, itemCaption: cleanCaption('トレハロース') },
        ],
      });
    }
    if (url.hostname === 'shopping.yahooapis.jp') return Response.json({ hits: [] });
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;

  const postChat = async (message: string, routine: { badProducts: unknown[]; safeProducts: unknown[]; currentlyUsing: unknown[] }, ip: string) => {
    const res = await POST(
      new NextRequest('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
        body: JSON.stringify({ message, routine }),
      })
    );
    assert.strictEqual(res.status, 200);
    return (await res.json()) as { reply: string; quickReplies?: string[]; productSuggestions?: { id: string }[] };
  };

  try {
    process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
    process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
    process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
    delete process.env.RAKUTEN_AFFILIATE_ID;
    resetSpendCap();

    // ルーティン無し：外部 API は一切呼ばず、種類選択ボタンを返す
    shopRequests.length = 0;
    const promptJson = await postChat(button, { badProducts: [], safeProducts: [], currentlyUsing: [] }, '203.0.113.71');
    assert.strictEqual(shopRequests.length, 0);
    assert.ok(promptJson.quickReplies?.includes('🔍 フェノキシエタノールが入っていない化粧水を探す'));

    // 種類ボタン押下：ゲートを無料で通り、フェノキシエタノールフリーで無料お店検索を実行
    shopRequests.length = 0;
    const clickedJson = await postChat('🔍 フェノキシエタノールが入っていない化粧水を探す', { badProducts: [], safeProducts: [], currentlyUsing: [] }, '203.0.113.72');
    assert.deepStrictEqual(
      shopRequests.filter((u) => u.hostname === 'openapi.rakuten.co.jp').map((u) => u.searchParams.get('keyword')),
      ['化粧水 フェノキシエタノールフリー']
    );
    assert.strictEqual(clickedJson.productSuggestions?.length, 3);

    // ルーティンあり（化粧水が最頻）：即座に化粧水の無料お店検索を実行
    shopRequests.length = 0;
    const routineJson = await postChat(button, { badProducts: [tonerBad], safeProducts: [], currentlyUsing: [] }, '203.0.113.73');
    assert.deepStrictEqual(
      shopRequests.filter((u) => u.hostname === 'openapi.rakuten.co.jp').map((u) => u.searchParams.get('keyword')),
      ['化粧水 フェノキシエタノールフリー']
    );
    assert.strictEqual(routineJson.productSuggestions?.length, 3);
  } finally {
    COSMETICS_DATABASE.push(...savedToners);
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetSpendCap();
  }
});

