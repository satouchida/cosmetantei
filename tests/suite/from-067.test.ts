import test from 'node:test';
import assert from 'node:assert';
import './helpers';

test('67. Shop prices: Rakuten and Yahoo! APIs when keys are set, affiliate links only when IDs are set', async () => {
  const { researchPrices } = await import('../../src/lib/services/price-service');
  const { shopLink, shopOfUrl } = await import('../../src/lib/services/shops');
  const SHOP_ENV = [
    'RAKUTEN_APPLICATION_ID',
    'RAKUTEN_ACCESS_KEY',
    'RAKUTEN_AFFILIATE_ID',
    'YAHOO_CLIENT_ID',
    'YAHOO_AFFILIATE_LINK_TEMPLATE',
  ];

  // 対象のお店の商品ページだけ
  assert.strictEqual(shopOfUrl('https://item.rakuten.co.jp/rakuten24/4901301000000/'), 'rakuten');
  assert.strictEqual(shopOfUrl('https://search.rakuten.co.jp/search/mall/curel/'), null);
  assert.strictEqual(shopOfUrl('https://store.shopping.yahoo.co.jp/shop/item.html'), 'yahoo');
  assert.strictEqual(shopOfUrl('https://shopping.yahoo.co.jp/search?p=curel'), null);
  assert.strictEqual(shopOfUrl('https://www.cosme.com/products/detail.php?product_id=1'), 'cosme');
  assert.strictEqual(shopOfUrl('https://www.cosme.com/products/ranking.php'), null);
  assert.strictEqual(shopOfUrl('https://item.rakuten.co.jp.evil.example/shop/item/'), null);
  assert.strictEqual(shopOfUrl('http://item.rakuten.co.jp/shop/item/'), null, 'https only');
  assert.strictEqual(shopOfUrl('https://24.rakuten.co.jp/'), null, 'Rakuten 24 top is a listing');
  assert.strictEqual(shopOfUrl('https://www.rakuten.ne.jp/gold/shop/'), null, 'A shop top is a listing');
  assert.strictEqual(shopOfUrl('https://www.rakuten.ne.jp/gold/shop/item.html'), 'rakuten');
  assert.strictEqual(shopOfUrl('https://paypaymall.yahoo.co.jp/store/shop/item/abc/'), 'yahoo');

  const r24 = 'https://item.rakuten.co.jp/rakuten24/curel-lotion/';
  const rShop = 'https://item.rakuten.co.jp/drugshop/curel-lotion/';
  const yShop = 'https://store.shopping.yahoo.co.jp/ystore/curel-lotion.html';
  const requests: { url: URL; headers: Record<string, string> }[] = [];
  const responses: { rakuten: () => Response; yahoo: () => Response } = {
    rakuten: () =>
      Response.json({
        items: [
          { itemName: 'キュレル 潤浸保湿 化粧水 III とてもしっとり 150ml', itemPrice: 1480, itemUrl: rShop, shopName: 'ドラッグショップ', taxFlag: 0, availability: 1 },
          { itemName: 'キュレル 潤浸保湿 化粧水 ×3個', itemPrice: 1300, itemUrl: rShop, shopName: 'ドラッグショップ', taxFlag: 0, availability: 1 },
          { itemName: 'キュレル 潤浸保湿 化粧水 3個セット', itemPrice: 3900, itemUrl: rShop, shopName: 'ドラッグショップ', taxFlag: 0, availability: 1 },
          { itemName: 'キュレル 潤浸保湿 泡洗顔料', itemPrice: 1100, itemUrl: rShop, shopName: 'ドラッグショップ', taxFlag: 0, availability: 1 },
          { itemName: 'キュレル 潤浸保湿 化粧水', itemPrice: 50, itemUrl: rShop, shopName: 'ドラッグショップ', taxFlag: 0, availability: 1 },
          { itemName: 'キュレル 潤浸保湿 化粧水', itemPrice: 900, itemUrl: 'https://evil.example/item', shopName: 'X', taxFlag: 0, availability: 1 },
          { itemName: 'キュレル 潤浸保湿 化粧水 150ml', itemPrice: 1650, itemUrl: r24, shopName: '楽天24', taxFlag: 0, availability: 1 },
        ],
      }),
    yahoo: () =>
      Response.json({
        hits: [
          { name: 'キュレル 潤浸保湿 化粧水 II 150ml', price: 1400, url: yShop, inStock: true, condition: 'new', seller: { name: 'Yストア' }, brand: { name: 'キュレル' }, priceLabel: { taxable: true } },
          { name: 'キュレル 潤浸保湿 化粧水 中古', price: 500, url: yShop, inStock: true, condition: 'used', seller: { name: 'Yストア' } },
        ],
      }),
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
    if (url.hostname === 'openapi.rakuten.co.jp') return responses.rakuten();
    if (url.hostname === 'shopping.yahooapis.jp') return responses.yahoo();
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(' '));
  process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
  process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
  process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
  try {
    // Gemini も Web 検索も無くても、API だけで価格を出せる
    const result = await researchPrices('キュレル 潤浸保湿 化粧水');
    assert.strictEqual(result.status, 'ok');
    assert.deepStrictEqual(
      result.offers.map((o) => [o.marketplace, o.shop, o.priceYen, o.taxIncluded]),
      [
        ['Yahoo!ショッピング', 'Yストア', 1400, true],
        ['楽天市場', 'ドラッグショップ', 1480, true],
        ['楽天市場', '楽天24', 1650, true],
      ]
    );
    assert.deepStrictEqual([...result.credits].sort(), ['rakuten', 'yahoo'], 'Credits for the APIs whose prices are shown');
    assert.ok(result.offers.every((o) => !o.sponsored && o.href === o.sourceUrl), 'No affiliate IDs: plain links');

    // 楽天は全体と楽天24。アクセスキーはヘッダーで送る。検索語は商品名だけ
    const rakutenCalls = requests.filter((r) => r.url.hostname === 'openapi.rakuten.co.jp');
    assert.deepStrictEqual(rakutenCalls.map((r) => r.url.searchParams.get('shopCode')), [null, 'rakuten24']);
    for (const r of rakutenCalls) {
      assert.strictEqual(r.url.searchParams.get('keyword'), 'キュレル 潤浸保湿 化粧水');
      assert.strictEqual(r.headers.accessKey, 'test-rakuten-secret');
      assert.strictEqual(r.headers.Origin, 'https://cosmetantei.app', 'Rakuten refuses calls without the registered Origin');
      assert.ok(!r.url.search.includes('test-rakuten-secret'), 'The access key is not in the URL');
    }
    const yahooCall = requests.find((r) => r.url.hostname === 'shopping.yahooapis.jp')!;
    assert.strictEqual(yahooCall.url.searchParams.get('query'), 'キュレル 潤浸保湿 化粧水');

    // アフィリエイト ID を設定すると、各お店のアフィリエイトリンクになる
    process.env.RAKUTEN_AFFILIATE_ID = '0ea62065.34400275.0ea62066.204f04c0';
    process.env.YAHOO_AFFILIATE_LINK_TEMPLATE = 'https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=2&vc_url={url}';
    const linked = await researchPrices('キュレル 潤浸保湿 化粧水');
    const byShop = Object.fromEntries(linked.offers.map((o) => [o.shop, o]));
    assert.strictEqual(
      byShop['ドラッグショップ'].href,
      `https://hb.afl.rakuten.co.jp/hgc/0ea62065.34400275.0ea62066.204f04c0/?pc=${encodeURIComponent(rShop)}&m=${encodeURIComponent(rShop)}`
    );
    assert.strictEqual(byShop['Yストア'].href, `https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=2&vc_url=${encodeURIComponent(yShop)}`);
    assert.ok(linked.offers.every((o) => o.sponsored));
    const cosmePage = 'https://www.cosme.com/products/detail.php?product_id=1';
    // @cosme SHOPPING はいつもリンクシェアのリンク（公開してよい値。cosme-affiliate.ts。test 299）
    assert.deepStrictEqual(shopLink('cosme', cosmePage), {
      href: `https://click.linksynergy.com/deeplink?id=/wOt58ozHfY&mid=14050&murl=${encodeURIComponent(cosmePage)}`,
      sponsored: true,
    });

    // 設定ミス（http、{url} が無い・2つある、形式の違う楽天 ID）はアフィリエイトリンクにしない
    for (const bad of ['http://ck.example/?u={url}', 'https://ck.example/?u=', 'https://ck.example/?a={url}&b={url}']) {
      process.env.YAHOO_AFFILIATE_LINK_TEMPLATE = bad;
      assert.deepStrictEqual(shopLink('yahoo', yShop), { href: yShop, sponsored: false }, bad);
    }
    process.env.RAKUTEN_AFFILIATE_ID = 'YOUR_RAKUTEN_AFFILIATE_ID';
    assert.deepStrictEqual(shopLink('rakuten', rShop), { href: rShop, sponsored: false });
    process.env.RAKUTEN_AFFILIATE_ID = '../evil';
    assert.deepStrictEqual(shopLink('rakuten', rShop), { href: rShop, sponsored: false });

    // 回数の上限（429）は1回だけやり直す
    const okRakuten = responses.rakuten;
    let limited = 0;
    responses.rakuten = () => (limited++ === 0 ? new Response('', { status: 429 }) : okRakuten());
    const retried = await researchPrices('キュレル 潤浸保湿 化粧水');
    assert.ok(retried.offers.some((o) => o.shop === '楽天24'), 'A 429 is retried once');

    // 比べる語が無い商品名では、どの商品も同じ商品とみなさない
    const { offerMatchesQuery } = await import('../../src/lib/services/price-service');
    assert.ok(!offerMatchesQuery('キュレル', 'キュレル 化粧水', '・ /'));

    // API の失敗は「価格が無い」とは言わない。キーはログに出さない
    responses.rakuten = () => new Response('{"error":"too_many_requests"}', { status: 429 });
    responses.yahoo = () => new Response('', { status: 500 });
    const failed = await researchPrices('キュレル 潤浸保湿 化粧水');
    assert.strictEqual(failed.status, 'unavailable');
    assert.deepStrictEqual(failed.credits, []);
    assert.ok(errors.length > 0);
    assert.ok(!errors.some((e) => /test-rakuten|test-yahoo/.test(e)), 'API keys never reach the logs');

    // 一方だけ失敗して何も見つからなければ、「どちらのお店にも無い」とは言わない
    responses.yahoo = () => Response.json({ hits: [] });
    const partial = await researchPrices('キュレル 潤浸保湿 化粧水');
    assert.strictEqual(partial.status, 'unavailable');
    responses.rakuten = () => Response.json({ items: [] });
    const empty = await researchPrices('キュレル 潤浸保湿 化粧水');
    assert.strictEqual(empty.status, 'ok', 'Both shops answered: nothing found');
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
    for (const key of SHOP_ENV) delete process.env[key];
  }
});
