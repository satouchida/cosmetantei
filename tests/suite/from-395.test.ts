/** 成分DBの shopSearch から作るお店の検索語と、足りないときに1回だけ広げる検索 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert';
import { assertCountsAddUp } from './helpers';

interface Listing {
  name: string;
  code: string;
  extra?: string;
  jan?: string;
}

const SHOP_ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID', 'RAKUTEN_AFFILIATE_ID', 'SPEND_PER_MINUTE_RAKUTEN_API'];
const savedEnv = Object.fromEntries(SHOP_ENV.map((k) => [k, process.env[k]]));
const originalFetch = globalThis.fetch;
/** 検索語ごとの応答 */
let rakuten: Record<string, Listing[]> = {};
let yahoo: Record<string, Listing[]> = {};
let rakutenFails = false;
const requests: URL[] = [];

/** 楽天に送った検索語（JAN コードの検索は除く） */
const rakutenKeywords = () =>
  requests
    .filter((u) => u.hostname === 'openapi.rakuten.co.jp')
    .map((u) => u.searchParams.get('keyword') ?? '')
    .filter((k) => !/^[0-9]+$/.test(k));

/** BG を含まない全成分 */
const caption = (extra = 'トコフェロール') =>
  `説明です。<br>【全成分】<br>水、グリセリン、ベタイン、スクワラン、ペンチレングリコール、アラントイン、セラミドNP、${extra}<br>【使用方法】適量`;

before(() => {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.hostname === 'openapi.rakuten.co.jp') {
      if (rakutenFails) return new Response('busy', { status: 503 });
      const items = (rakuten[url.searchParams.get('keyword') ?? ''] ?? []).map(({ name, code, extra }) => ({
        itemName: name,
        itemCode: code,
        itemUrl: `https://item.rakuten.co.jp/shop/${code}/`,
        availability: 1,
        itemCaption: caption(extra),
      }));
      return Response.json({ items });
    }
    if (url.hostname === 'shopping.yahooapis.jp') {
      const hits = (yahoo[url.searchParams.get('query') ?? ''] ?? []).map(({ name, code, jan }) => ({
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
});

beforeEach(async () => {
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
  process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
  process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
  process.env.SPEND_PER_MINUTE_RAKUTEN_API = '1000';
  delete process.env.RAKUTEN_AFFILIATE_ID;
  rakuten = {};
  yahoo = {};
  rakutenFails = false;
  requests.length = 0;
  resetSpendCap();
});

after(async () => {
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  globalThis.fetch = originalFetch;
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetSpendCap();
});

const known = async (...ids: string[]) => {
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  return ids.map((id) => {
    const item = KNOWN_INGREDIENTS.find((k) => k.id === id);
    assert.ok(item, id);
    return item;
  });
};

test('395. Shop search terms: every ingredient in the database has one, including all 8 moisturizers and niacinamide', async () => {
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  const { shopTerms } = await import('../../src/lib/services/alternatives-service');

  for (const item of KNOWN_INGREDIENTS) assert.deepStrictEqual(shopTerms({ known: [item] }), [item.shopSearch?.term], item.id);

  const moisturizers = KNOWN_INGREDIENTS.filter((k) => k.category === 'moisturizer');
  assert.deepStrictEqual(Object.fromEntries(moisturizers.map((k) => [k.id, shopTerms({ known: [k] })])), {
    propylene_glycol: ['PGフリー'],
    hyaluronic_acid: ['ヒアルロン酸フリー'],
    squalane: ['スクワランフリー'],
    glycerin: ['グリセリンフリー'],
    butylene_glycol: ['BGフリー'],
    isopentyldiol: ['イソペンチルジオールフリー'],
    sodium_pca: ['PCAフリー'],
    ectoine: ['エクトインフリー'],
  });
  assert.deepStrictEqual(shopTerms({ known: await known('niacinamide') }), ['ナイアシンアミドフリー']);
  assert.deepStrictEqual(shopTerms({ known: await known('sodium_lauryl_sulfate', 'sodium_laureth_sulfate') }), ['サルフェートフリー']);

  // 同じ語は、どの成分から来ても同じ広げ方（検索は語だけで広い語を決める）。広い語は、もう一度は広げない決まった語
  const broader = new Map<string, string | null | undefined>();
  for (const { id, shopSearch } of KNOWN_INGREDIENTS) {
    if (broader.has(shopSearch.term)) assert.strictEqual(shopSearch.broaderTerm, broader.get(shopSearch.term), id);
    broader.set(shopSearch.term, shopSearch.broaderTerm);
  }
  for (const term of broader.values()) if (term) assert.ok(broader.has(term), term);
});

test('396. Shop search terms: two at most, common words first, then preservatives, then narrow words (never next to a preservative), whatever order the ingredients come in', async () => {
  const { alternativeRequestFromText, shopTerms } = await import('../../src/lib/services/alternatives-service');

  const all = await known('butylene_glycol', 'parabens', 'ethanol', 'fragrance');
  assert.deepStrictEqual(shopTerms({ known: all }), ['アルコールフリー', '無香料']);
  assert.deepStrictEqual(shopTerms({ known: await known('butylene_glycol', 'fragrance') }), ['無香料', 'BGフリー']);
  // 防腐剤の語があれば、narrow の語は足さない（1回だけの探し直しを、防腐剤フリーへの広げ直しに使う）
  for (const narrow of ['propylene_glycol', 'butylene_glycol', 'glycerin', 'niacinamide']) {
    assert.deepStrictEqual(shopTerms({ known: await known(narrow, 'parabens') }), ['パラベンフリー'], narrow);
    assert.deepStrictEqual(shopTerms({ known: await known(narrow, 'phenoxyethanol') }), ['フェノキシエタノールフリー'], narrow);
  }
  assert.deepStrictEqual(shopTerms({ known: await known('butylene_glycol', 'parabens', 'fragrance') }), ['無香料', 'パラベンフリー']);
  assert.deepStrictEqual(shopTerms({ known: await known('glycerin', 'butylene_glycol', 'niacinamide') }), ['グリセリンフリー', 'BGフリー']);
  // 成分DBに無い語は、書かれた語を先に
  assert.deepStrictEqual(shopTerms({ known: await known('butylene_glycol', 'fragrance'), unknownAvoid: ['シリコン'] }), ['シリコンフリー', '無香料']);
  // 「ノンケミカル」で何も見つからない種類では、空いた分に次の語が入る
  assert.deepStrictEqual(shopTerms({ known: await known('oxybenzone', 'butylene_glycol'), category: 'mask' }), ['BGフリー']);

  // 文章からの依頼でも同じ（低刺激の保湿成分も、書かれれば避ける）
  for (const [text, terms] of [
    ['BGが入っていない化粧水', ['BGフリー']],
    ['グリセリンフリーの化粧水', ['グリセリンフリー']],
    ['PG不使用の化粧水', ['PGフリー']],
    ['ナイアシンアミドが入っていない化粧水', ['ナイアシンアミドフリー']],
    ['香料とBGが入っていない化粧水', ['無香料', 'BGフリー']],
  ] as const) {
    assert.deepStrictEqual(shopTerms(alternativeRequestFromText(text)!), [...terms], text);
  }
});

const TONER = { category: 'toner' as const, exclude: [], limit: 3, allowPaidLookups: true, shopCallIntervalMs: 0 };

test('397. Narrow shop terms: one broader free search before any paid lookup, without duplicates, with the counts of both searches', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');

  const narrow = KNOWN_INGREDIENTS.filter((k) => k.category === 'moisturizer' || k.id === 'niacinamide');
  assert.strictEqual(narrow.length, 9);
  for (const { id, nameJa, nameEn, shopSearch } of narrow) {
    const first = `化粧水 ${shopSearch.term}`;
    rakuten = { [first]: [], 化粧水: [] };
    yahoo = {};
    requests.length = 0;
    await findShopAlternatives({ ...TONER, avoid: [{ nameJa, nameEn }], terms: [shopSearch.term], allowPaidLookups: false });
    assert.deepStrictEqual(rakutenKeywords(), [first, '化粧水'], id);
  }

  const [bg] = await known('butylene_glycol');
  const avoid = [{ nameJa: bg.nameJa, nameEn: bg.nameEn }];
  rakuten = {
    '化粧水 BGフリー': [{ name: 'トナーA やさしい化粧水', code: 'b1:1' }],
    化粧水: [
      { name: 'トナーA やさしい化粧水', code: 'b2:dup' },
      { name: 'トナーB しっとり化粧水', code: 'b2:bad', extra: 'BG、トコフェロール' },
      { name: 'トナーC 敏感肌化粧水', code: 'b2:1', extra: 'ヒアルロン酸Na、トコフェロール' },
      { name: 'トナーD 低刺激化粧水', code: 'b2:2', extra: 'トレハロース、トコフェロール' },
    ],
  };
  yahoo = { '化粧水 BGフリー': [{ name: 'トナーY 化粧水', code: 'y1', jan: '4901234567890' }] };
  requests.length = 0;
  const filled = await findShopAlternatives({ ...TONER, avoid, terms: ['BGフリー'] });
  assert.deepStrictEqual(rakutenKeywords(), ['化粧水 BGフリー', '化粧水']);
  assert.deepStrictEqual(filled.products.map((p) => p.id), ['shoptext_rakuten_b1:1', 'shoptext_rakuten_b2:1', 'shoptext_rakuten_b2:2']);
  assert.deepStrictEqual(
    [filled.counts.fetched, filled.counts.dropped.duplicate, filled.counts.dropped.suspect, filled.counts.paidLookups],
    [{ rakuten: 5, yahoo: 1 }, 1, 1, 0]
  );
  assertCountsAddUp(filled.counts, 'BG broadened');

  // 1回目に確かめた出品を2回目も返したら、確かめ直さず、1件と数える（出す商品も、避ける成分で外した商品も）
  const accepted = { name: 'トナーA やさしい化粧水', code: 'b1:1' };
  const rejected = { name: 'トナーB しっとり化粧水', code: 'b1:bad', extra: 'BG、トコフェロール' };
  rakuten = { '化粧水 BGフリー': [accepted, rejected], 化粧水: [accepted, rejected, { name: 'トナーC 敏感肌化粧水', code: 'b2:1', extra: 'ヒアルロン酸Na' }] };
  yahoo = {};
  const again = await findShopAlternatives({ ...TONER, avoid, terms: ['BGフリー'] });
  assert.deepStrictEqual(again.products.map((p) => p.id), ['shoptext_rakuten_b1:1', 'shoptext_rakuten_b2:1']);
  assert.deepStrictEqual([again.counts.checked, again.counts.dropped.suspect, again.counts.dropped.duplicate], [3, 1, 0]);
  assertCountsAddUp(again.counts, 'same listings in both searches');
  yahoo = { '化粧水 BGフリー': [{ name: 'トナーY 化粧水', code: 'y1', jan: '4901234567890' }] };
  rakuten = { '化粧水 BGフリー': [accepted] };

  // 広げても足りなければ、1回目の JAN コードの商品を調べる（検索はもう増やさない）
  rakuten = { ...rakuten, 化粧水: [] };
  requests.length = 0;
  const short = await findShopAlternatives({ ...TONER, avoid, terms: ['BGフリー'] });
  assert.deepStrictEqual(rakutenKeywords(), ['化粧水 BGフリー', '化粧水']);
  assert.deepStrictEqual([short.products.length, short.counts.paidLookups], [1, 1]);
  assertCountsAddUp(short.counts, 'BG still short');
});

test('398. Broader search keeps the other words, and is skipped when the first search is enough, in the background, or when Rakuten fails', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const avoid = [{ nameJa: 'BG（1,3-ブチレングリコール）', nameEn: 'Butylene Glycol' }];
  const search = async (terms: string[], options: { background?: boolean; limit?: number } = {}) => {
    requests.length = 0;
    await findShopAlternatives({ ...TONER, avoid, terms, allowPaidLookups: false, ...options });
    return rakutenKeywords();
  };

  assert.deepStrictEqual(await search(['無香料', 'BGフリー']), ['化粧水 無香料 BGフリー', '化粧水 無香料']);
  assert.deepStrictEqual(await search(['シリコンフリー', 'BGフリー']), ['化粧水 シリコンフリー BGフリー', '化粧水 シリコンフリー']);
  // 広げられる語はまとめて広げる（1回だけ）
  assert.deepStrictEqual(await search(['グリセリンフリー', 'BGフリー']), ['化粧水 グリセリンフリー BGフリー', '化粧水']);
  // よく書かれる語・成分DBに無い語だけなら広げない
  for (const term of ['無香料', 'アルコールフリー', 'ノンケミカル', '鉱物油フリー', 'シリコンフリー']) {
    assert.deepStrictEqual(await search([term]), [`化粧水 ${term}`], term);
  }

  assert.deepStrictEqual(await search(['BGフリー'], { background: true }), ['化粧水 BGフリー']);
  rakuten = { '化粧水 BGフリー': [{ name: 'トナーA やさしい化粧水', code: 'c1:1' }] };
  assert.deepStrictEqual(await search(['BGフリー'], { limit: 1 }), ['化粧水 BGフリー']);
  rakutenFails = true;
  assert.deepStrictEqual(await search(['BGフリー']), ['化粧水 BGフリー']);
});

test('399. Background search leaves out narrow words (it never searches again), and a pressed search uses them', async () => {
  const { findAlternatives } = await import('../../src/lib/services/alternatives-service');
  const [pg, fragrance] = await known('propylene_glycol', 'fragrance');
  // 保存済みの製品で足りると、お店に聞かない。多めに頼んで、必ずお店に聞かせる
  const request = (...items: (typeof pg)[]) => ({
    avoid: items.map(({ nameJa, nameEn }) => ({ nameJa, nameEn })),
    known: items,
    category: 'toner' as const,
    excludeIds: [],
    allowPaidLookups: false,
  });
  const first = async (items: (typeof pg)[], background: boolean) => {
    requests.length = 0;
    await findAlternatives(request(...items), 500, { background });
    return rakutenKeywords()[0];
  };
  assert.strictEqual(await first([pg], true), '化粧水');
  assert.strictEqual(await first([pg, fragrance], true), '化粧水 無香料');
  assert.strictEqual(await first([pg], false), '化粧水 PGフリー');

  // 防腐剤と narrow の成分を両方避けるとき：「パラベンフリー」で探し、足りなければ「防腐剤フリー」（防腐剤だけのときと同じ検索）
  const [parabens] = await known('parabens');
  await first([parabens, pg], false);
  assert.deepStrictEqual(rakutenKeywords(), ['化粧水 パラベンフリー', '化粧水 防腐剤フリー']);

  // クレンジング（形が分からない・バーム）：探し直しはジェルのジャンルに使うので、1回目のふつうのジャンルには narrow の語を足さない
  const cleansers = async (profile?: { form: 'balm' | 'gel' }) => {
    requests.length = 0;
    await findAlternatives({ ...request(pg), category: 'cleanser', subKind: 'makeup_remover', ...(profile && { profile }) }, 500, { background: false });
    return requests.filter((u) => u.hostname === 'openapi.rakuten.co.jp').map((u) => `${u.searchParams.get('keyword')} ${u.searchParams.get('genreId')}`);
  };
  assert.deepStrictEqual(await cleansers(), ['クレンジング 210450', 'クレンジング 405100']);
  assert.strictEqual((await cleansers({ form: 'balm' }))[0], 'クレンジング バーム 210450');
  // ジェルは2回とも同じジャンルなので、narrow の語を使い、足りなければ外す
  assert.deepStrictEqual(await cleansers({ form: 'gel' }), ['クレンジング PGフリー ジェル 405100', 'クレンジング ジェル 405100']);
});

test('400. Alternatives evaluation script: --campaign checks BG, glycerin, PG and niacinamide in every category', async () => {
  const scriptPath = '../../scripts/eval-alternatives.mts';
  const { CAMPAIGN_SUSPECTS, evaluate } = await import(scriptPath);
  const rows: { kind: string; subKind: string; avoid: string; terms: string[] }[] = await evaluate({ intervalMs: 0, campaign: true });
  assert.strictEqual(rows.length, 8 * CAMPAIGN_SUSPECTS.length);
  assert.ok(rows.every((r) => !r.subKind));
  assert.deepStrictEqual(
    rows.filter((r) => r.kind === 'toner').map((r) => [r.avoid, r.terms]),
    [['BG', ['BGフリー']], ['グリセリン', ['グリセリンフリー']], ['PG', ['PGフリー']], ['ナイアシンアミド', ['ナイアシンアミドフリー']]]
  );
  assert.deepStrictEqual(rakutenKeywords().filter((k) => k.startsWith('化粧水')).slice(0, 2), ['化粧水 BGフリー', '化粧水']);
});
