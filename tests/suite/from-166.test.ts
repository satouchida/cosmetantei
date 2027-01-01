import test from 'node:test';
import assert from 'node:assert';
import { analyzeProduct } from '../../src/lib/analyzer/ingredient-analyzer';
import { findSafeAlternatives } from '../../src/lib/analyzer/alternative-gate';
import { findMatchingKnownIngredient } from '../../src/lib/analyzer/ingredient-match';
import { COSMETICS_DATABASE, addProductToDynamicCache } from '../../src/lib/data/cosmetics-db';
import { buildAmazonAffiliateUrl } from '../../src/lib/services/amazon-affiliate';
import { Product } from '../../src/lib/types';
import { setGatewayEnv, clearGatewayEnv, verifiedProduct, mockShops, readableCaption, assertCountsAddUp, janCounts, fakeShops, withShopKeys, shopCaption, SHOP_CLEAN_LIST, T207_LIST } from './helpers';

test('166. Sub-kinds: names → kind and sub-kind, the drop and rank rules, the shop keyword and genre per sub-kind (alternative-search-improvements.md Path 1)', async () => {
  const { categoryFromText, subKindFromText, subKindFit, productSubKind, mostCommonSubKind } = await import('../../src/lib/analyzer/product-category');
  const { alternativeGateReason } = await import('../../src/lib/analyzer/alternative-gate');
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { alternativeRequest, alternativeRequestFromText, alternativeRequestFromProduct, alternativeRequestFromRoutine, findAlternatives } =
    await import('../../src/lib/services/alternatives-service');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');

  // 名前 → 種類・下位の種類（'-' は無し）。重なる語は CATEGORY_WORDS・SUB_KIND_WORDS のコメントの順で決まる
  const table: [string, string, string][] = [
    // 洗顔料：メイク落とし / 洗顔
    ['ファンケル マイルドクレンジングオイル', 'cleanser', 'makeup_remover'],
    ['キュレル 潤浸保湿 ジェルメイク落とし', 'cleanser', 'makeup_remover'],
    ['ビフェスタ クレンジングウォーター', 'cleanser', 'makeup_remover'],
    ['クレンジングミルク しっとり', 'cleanser', 'makeup_remover'],
    ['クレンジングバーム 90g', 'cleanser', 'makeup_remover'],
    ['W洗顔不要 クレンジングオイル', 'cleanser', 'makeup_remover'],
    ['洗顔もできるクレンジングジェル', 'cleanser', 'makeup_remover'],
    ['ポイントメイクリムーバー', 'cleanser', 'makeup_remover'],
    ['リップ&アイメイクリムーバー', 'cleanser', 'makeup_remover'],
    ['日焼け止め落とし ジェル', 'cleanser', 'makeup_remover'],
    ['肌ラボ 極潤 クレンジングフォーム', 'cleanser', 'face_wash'],
    ['キュレル 潤浸保湿 泡洗顔料', 'cleanser', 'face_wash'],
    ['メイクも落とせる洗顔料', 'cleanser', 'face_wash'],
    ['無添加 洗顔石けん', 'cleanser', 'face_wash'],
    // クリーム：オールインワン / ハンド / からだ用 / 目元 / 乳液 / ジェル / クリーム
    ['ニベア ハンドクリーム', 'cream', 'hand'],
    ['ハンド&ボディクリーム', 'cream', 'hand'],
    ['ボディミルク 無香料', 'cream', 'body'],
    ['ニベアクリーム 顔・からだ用', 'cream', 'face_cream'],
    ['アイクリーム 15g', 'cream', 'eye'],
    ['目元用クリーム', 'cream', 'eye'],
    ['目元にも使えるオールインワンジェル', 'cream', 'all_in_one'],
    ['オールインワンジェル 化粧水 美容液 乳液 クリーム', 'cream', 'all_in_one'],
    ['オールインワン美容液', 'cream', 'all_in_one'],
    ['キュレル 潤浸保湿 乳液', 'cream', 'milk'],
    ['ミノン アミノモイスト モイストチャージ ミルク', 'cream', 'milk'],
    ['ジェル乳液', 'cream', 'milk'],
    ['保湿ジェル', 'cream', 'gel'],
    ['ジェルクリーム', 'cream', 'gel'],
    ['キュレル 潤浸保湿 フェイスクリーム', 'cream', 'face_cream'],
    ['ナイトクリーム', 'cream', 'face_cream'],
    ['ラ ロッシュ ポゼ トレリアン ダブルリペア フェイスモイスチャライザー', 'cream', '-'],
    // 日焼け止め：下地 / からだ用 / 顔用。顔とからだの両方は無し
    ['UVミルク ボディ用', 'sunscreen', 'body'],
    ['全身用 日焼け止めスプレー', 'sunscreen', 'body'],
    ['顔・からだ用 日焼け止めミルク', 'sunscreen', '-'],
    ['日焼け止め フェイス&ボディ', 'sunscreen', '-'],
    ['顔用 日焼け止めジェル', 'sunscreen', 'face'],
    ['トーンアップUV 下地', 'sunscreen', 'base'],
    ['スキンアクア トーンアップUVエッセンス', 'sunscreen', 'base'],
    ['セザンヌ UVウルトラフィットベースN', 'sunscreen', 'base'],
    ['ウォーターベースの日焼け止め', 'sunscreen', '-'],
    ['ビオレUV アスリズム プロテクトミスト', 'sunscreen', '-'],
    // リップ：リップケア / 口紅
    ['メンソレータム 薬用リップクリーム', 'lip', 'lip_care'],
    ['リップバーム 無香料', 'lip', 'lip_care'],
    ['色付きリップクリーム', 'lip', 'lip_care'],
    ['ティントリップ', 'lip', 'lip_color'],
    ['リップティント', 'lip', 'lip_color'],
    ['色付きリップ', 'lip', 'lip_color'],
    ['リップグロス', 'lip', 'lip_color'],
    ['UVリップ SPF20', 'lip', '-'],
    // パック：シート / 洗い流す
    ['シートマスク 7枚入り', 'mask', 'sheet'],
    ['フェイスパック 30枚', 'mask', 'sheet'],
    ['クレイパック', 'mask', 'wash_off'],
    ['洗い流すパック', 'mask', 'wash_off'],
    ['洗い流し不要 スリーピングパック', 'mask', '-'],
    // 化粧水：ボディローション / 拭き取り
    ['拭き取り化粧水', 'toner', 'wipe_off'],
    ['ふきとり化粧水', 'toner', 'wipe_off'],
    ['ボディローション', 'toner', 'body_lotion'],
    ['ハトムギ化粧水 顔・からだ用', 'toner', '-'],
    ['ミスト化粧水', 'toner', '-'],
    // 種類の語が無い・種類の外（ヘアケア・ボディソープ等は今までどおり種類なし）
    ['ハンドソープ', '-', '-'],
    ['ミノン 全身シャンプー 泡タイプ', '-', '-'],
    // 保存しておく製品（SEED_PRODUCTS）のうち、今まで種類が分からなかった9件
    ['ナチュリエ スキンコンディショナー', 'toner', '-'],
    ['ラ ロッシュ ポゼ トレリアン ダブルリペア フェイスモイスチャライザー', 'cream', '-'],
    ['肌ラボ 極潤 ヒアルロン液', '-', '-'],
    ['イハダ 薬用バーム', '-', '-'],
    ['ヴァセリン オリジナル ピュアスキンジェリー', '-', '-'],
    // ボディソープは洗浄料の下位の種類（オーナーの判断 2026-11-18）
    ['ケアセラ 泡の高保湿ボディウォッシュ', 'cleanser', 'body_wash'],
    ['アベンヌ ウオーター', '-', '-'],
    ['ビオデルマ サンシビオ H2O', '-', '-'],
    ['ミノン アミノモイスト ジェントルウォッシュ ホイップ', '-', '-'],
  ];
  assert.ok(table.length >= 40);
  for (const [name, kind, sub] of table) {
    const k = categoryFromText(name);
    assert.deepStrictEqual([k ?? '-', subKindFromText(k, name) ?? '-'], [kind, sub], name);
  }
  // 保存された種類があれば、その種類の中で名前から読む
  assert.strictEqual(productSubKind({ category: 'cream', name: 'ニベア ボディ 薬用' }), 'body');
  assert.strictEqual(productSubKind({ category: 'other', name: 'ハダ 化粧水' }), undefined);

  // 合うかの決まり：same は先に、unsaid は後に、other は外す
  assert.strictEqual(subKindFit('milk', 'milk'), 'same');
  assert.strictEqual(subKindFit('milk', 'face_cream'), 'other');
  assert.strictEqual(subKindFit('milk', undefined), 'unsaid');
  for (const strict of ['hand', 'body', 'eye', 'lip_scrub', 'lip_color', 'makeup_remover', 'body_lotion', 'wipe_off'] as const) {
    assert.strictEqual(subKindFit(strict, undefined), 'other', strict);
  }
  // 分析した製品に下位の種類が無いとき：ハンド・からだ用・目元・口紅・メイク落とし・ボディソープ・ボディローション・拭き取り化粧水は外し、ほかは今までどおり
  for (const notForUnsaid of ['hand', 'body', 'eye', 'lip_scrub', 'lip_color', 'makeup_remover', 'body_wash', 'body_lotion', 'wipe_off'] as const) {
    assert.strictEqual(subKindFit(undefined, notForUnsaid), 'other', notForUnsaid);
  }
  for (const kept of ['face_wash', 'milk', 'gel', 'face_cream', 'lip_care', 'sheet', undefined] as const) {
    assert.strictEqual(subKindFit(undefined, kept), 'unsaid', String(kept));
  }

  // 保存済みの製品（findSafeAlternatives・確認の理由）：同じ下位の種類を先に、名前で分からないものを後に、別のものは外す
  const saved = (id: string, name: string, category: Product['category'], extra: Partial<Product> = {}) =>
    verifiedProduct({ id: `sub_${id}`, brand: `サブ${id}`, name, category, ingredients: ['水', 'BG', 'グリセリン'], ...extra });
  const pool = [
    saved('cream_plain', 'サブ デイリーケア', 'cream'),
    saved('cream_hand', 'サブ ハンドクリーム', 'cream'),
    saved('cream_milk', 'サブ 乳液', 'cream'),
    // 「やや注意」の成分（フェノキシエタノール）が1つ
    saved('cream_face', 'サブ フェイスクリーム', 'cream', { ingredients: ['水', 'BG', 'グリセリン', 'フェノキシエタノール'] }),
    saved('remover_oil', 'サブ クレンジングオイル', 'cleanser'),
    saved('wash_foam', 'サブ 洗顔フォーム', 'cleanser'),
    saved('cleanser_plain', 'サブ Gentle Cleanser', 'cleanser'),
  ];
  COSMETICS_DATABASE.unshift(...pool);
  try {
    const mine = (ps: Product[]) => ps.map((p) => p.id).filter((id) => id.startsWith('sub_'));
    const why = alternativeGateReason([{ nameJa: '香料' }]);
    const byId = (id: string) => pool.find((p) => p.id === `sub_${id}`)!;
    // 乳液を探す：乳液が先、名前で分からないものが後。ハンド・顔のクリームは外す
    assert.deepStrictEqual(mine(findSafeAlternatives([{ nameJa: '香料' }], [], 1000, { category: 'cream', subKind: 'milk' })), ['sub_cream_milk', 'sub_cream_plain']);
    assert.strictEqual(why(byId('cream_face'), { category: 'cream', subKind: 'milk' }), 'kind');
    // 下位の種類が無い：ハンドクリームだけ外す。「やや注意」の成分が少ないものが先、同じなら名前の順
    assert.deepStrictEqual(mine(findSafeAlternatives([{ nameJa: '香料' }], [], 1000, { category: 'cream' })), ['sub_cream_plain', 'sub_cream_milk', 'sub_cream_face']);
    assert.strictEqual(why(byId('cream_hand'), { category: 'cream' }), 'kind');
    // ハンドクリーム（同じものだけ）
    assert.deepStrictEqual(mine(findSafeAlternatives([{ nameJa: '香料' }], [], 1000, { category: 'cream', subKind: 'hand' })), ['sub_cream_hand']);
    // クレンジングオイル：メイク落としだけ（名前で分からない洗浄料も外す）。洗顔料には、メイク落とし以外
    assert.deepStrictEqual(mine(findSafeAlternatives([{ nameJa: '香料' }], [], 1000, { category: 'cleanser', subKind: 'makeup_remover' })), ['sub_remover_oil']);
    assert.deepStrictEqual(mine(findSafeAlternatives([{ nameJa: '香料' }], [], 1000, { category: 'cleanser', subKind: 'face_wash' })), ['sub_wash_foam'], 'A cleanser that does not say what it washes is not offered');
    // 分析カード（analyzeProduct）も同じ：クレンジングオイルに洗顔料を出さない
    const oil = verifiedProduct({ id: 'sub_analysed_oil', name: 'テスト マイルドクレンジングオイル', category: 'cleanser', ingredients: ['ミネラルオイル', '香料'], ingredientSource: 'web_page', sourceUrl: 'https://www.kao.co.jp/z/' });
    const cardIds = (analyzeProduct(oil).safeAlternatives ?? []).map((p) => p.id);
    assert.ok(!cardIds.includes('sub_wash_foam') && !cardIds.includes('sub_cleanser_plain'), JSON.stringify(cardIds));

    // 比較リスト：肌荒れしたコスメに多い下位の種類（同数なら無し）
    const hand1 = saved('bad_hand1', 'ワル ハンドクリーム', 'cream', { ingredients: ['水', '香料'] });
    const hand2 = saved('bad_hand2', 'ワル2 ハンドクリーム', 'cream');
    const milk1 = saved('bad_milk', 'ワル 乳液', 'cream');
    assert.strictEqual(mostCommonSubKind([hand1, hand2, milk1, saved('bad_toner', 'ワル 拭き取り化粧水', 'toner')], 'cream'), 'hand');
    assert.strictEqual(mostCommonSubKind([hand1, milk1], 'cream'), undefined);
    const routine = { currentlyUsing: [], badProducts: [hand1, hand2, milk1], safeProducts: [] };
    assert.strictEqual(alternativeRequestFromRoutine(routine)?.subKind, 'hand');
    // 文章で種類を言えば、下位の種類も文章から（言わなければ比較リストから）
    assert.deepStrictEqual([alternativeRequest('乳液でおすすめは？', routine)?.category, alternativeRequest('乳液でおすすめは？', routine)?.subKind], ['cream', 'milk']);
    assert.strictEqual(alternativeRequest('💡 原因候補を含まないアイテムは？', routine)?.subKind, 'hand');
    assert.strictEqual(alternativeRequest('化粧水でおすすめは？', routine)?.subKind, undefined);
    assert.deepStrictEqual([alternativeRequestFromText('香料が入っていないハンドクリーム')?.category, alternativeRequestFromText('香料が入っていないハンドクリーム')?.subKind], ['cream', 'hand']);
    assert.strictEqual(alternativeRequestFromText('香料不使用の化粧水')?.subKind, undefined);
    assert.strictEqual(alternativeRequestFromProduct(oil).subKind, 'makeup_remover');
  } finally {
    for (const p of pool) COSMETICS_DATABASE.splice(COSMETICS_DATABASE.findIndex((x) => x.id === p.id), 1);
  }

  // お店：検索語は下位の種類の名前（無ければ種類の名前）と決まった語だけ。ジャンルは確かめた ID だけ（無ければ絞らない）
  // 一覧が同じだと同じ製品として1つにするので、1つずつ成分を変える
  const extras = ['セラミドNP', 'ヒアルロン酸Na', 'トレハロース', 'キサンタンガム'];
  const caption = (i: number) =>
    `説明です。<br>【全成分】<br>水、BG、グリセリン、ベタイン、スクワラン、ペンチレングリコール、${extras[i % extras.length]}、フェノキシエタノール<br>【使用方法】適量`;
  let rakutenNames: string[] = [];
  const requests: URL[] = [];
  const SHOP_ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID', 'RAKUTEN_AFFILIATE_ID'];
  const savedEnv = Object.fromEntries(SHOP_ENV.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const logs: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.hostname === 'openapi.rakuten.co.jp') {
      return Response.json({ items: rakutenNames.map((itemName, i) => ({ itemName, itemCode: `sk:${i}`, itemUrl: `https://item.rakuten.co.jp/sk/${i}/`, availability: 1, itemCaption: caption(i) })) });
    }
    if (url.hostname === 'shopping.yahooapis.jp') return Response.json({ hits: [] });
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;
  try {
    process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
    process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
    process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
    delete process.env.RAKUTEN_AFFILIATE_ID;
    resetSpendCap();
    const search = async (category: Parameters<typeof findShopAlternatives>[0]['category'], subKind: Parameters<typeof findShopAlternatives>[0]['subKind'], terms: string[] = []) => {
      requests.length = 0;
      const result = await findShopAlternatives({ category, subKind, avoid: [{ nameJa: '香料' }], terms, exclude: [], limit: 3 });
      const r = requests.find((u) => u.hostname === 'openapi.rakuten.co.jp')!;
      const y = requests.find((u) => u.hostname === 'shopping.yahooapis.jp')!;
      return { result, sent: [r.searchParams.get('keyword'), r.searchParams.get('genreId'), y.searchParams.get('query'), y.searchParams.get('genre_category_id')] };
    };
    const cases: [Parameters<typeof search>[0], Parameters<typeof search>[1], (string | null)[]][] = [
      ['cleanser', 'makeup_remover', ['クレンジング', '210450', 'クレンジング', '48902']],
      ['cleanser', 'face_wash', ['洗顔料', '405130', '洗顔料', '48903']],
      ['cream', 'milk', ['乳液', '216387', '乳液', '1766']],
      ['cream', 'face_cream', ['クリーム', '216424', 'クリーム', '1753']],
      // 下位の種類のジャンルは、お店の分類で同じ名前のもの（2026-12-07。docs/plans/shop-genre-mapping.md）
      ['cream', 'hand', ['ハンドクリーム', '304759', 'ハンドクリーム', '1844']],
      ['cream', 'body', ['ボディクリーム', '216671', 'ボディクリーム', '5017']],
      ['cream', 'eye', ['アイクリーム', '509843', 'アイクリーム', '5004']],
      ['cream', 'all_in_one', ['オールインワンジェル', '563728', 'オールインワンジェル', '46343']],
      // Yahoo! に保湿ジェルのカテゴリは無い：Yahoo! はジャンルで絞らない
      ['cream', 'gel', ['保湿ジェル', '567440', '保湿ジェル', null]],
      ['lip', 'lip_care', ['リップクリーム', '405206', 'リップクリーム', '5005']],
      // 口紅はリップクリームのジャンルでなく、口紅のジャンルで「口紅」と探す
      ['lip', 'lip_color', ['口紅', '216600', '口紅', '1798']],
      // シートマスク・からだ用の日焼け止めは、種類のジャンルの一部なので種類のジャンルで絞る（2026-11-18 の実測の後）。
      // Yahoo! はシートマスクのカテゴリがパックと別
      ['mask', 'sheet', ['シートマスク', '503020', 'シートマスク', '46345']],
      ['toner', 'body_lotion', ['ボディローション', '216670', 'ボディローション', '1846']],
      ['toner', 'hand', ['ハンドローション', '304759', 'ハンドローション', '1844']],
      ['toner', 'wipe_off', ['拭き取り化粧水', '216307', '拭き取り化粧水', '1764']],
      ['cleanser', 'body_wash', ['ボディソープ', '100962', 'ボディソープ', '46393']],
      ['foundation', 'cushion', ['クッションファンデーション', '568317', 'クッションファンデーション', '48910']],
      ['foundation', 'powder', ['パウダーファンデーション', '405324', 'パウダーファンデーション', '46353']],
      ['foundation', 'serum_foundation', ['美容液ファンデーション', '210457', '美容液ファンデーション', '46351']],
      ['foundation', 'bb_cc', ['BBクリーム', '567445', 'BBクリーム', '46350']],
      ['sunscreen', 'body', ['日焼け止め ボディ', '503054', '日焼け止め ボディ', '46427']],
      ['sunscreen', 'base', ['日焼け止め', '503054', '日焼け止め', '46427']],
      ['toner', undefined, ['化粧水', '216307', '化粧水', '1764']],
    ];
    for (const [category, subKind, sent] of cases) {
      assert.deepStrictEqual((await search(category, subKind)).sent, sent, `${category} ${subKind}`);
    }
    // 決まった語は今までどおり2つまで
    assert.deepStrictEqual((await search('cleanser', 'makeup_remover', ['無香料', 'アルコールフリー'])).sent[0], 'クレンジング 無香料 アルコールフリー');

    // 外す・並べる：乳液を探す。名前で分からないもの（モイスチャライザー）が先に見つかっても、乳液を先に出す
    rakutenNames = ['サブA モイスチャライザー', 'サブB フェイスクリーム', 'サブC ハンドクリーム', 'サブD 乳液 しっとり'];
    const milk = await search('cream', 'milk');
    assert.deepStrictEqual(milk.result.products.map((p) => p.id), ['shoptext_rakuten_sk:3', 'shoptext_rakuten_sk:0']);
    assert.strictEqual(milk.result.counts.dropped.otherKind, 2, 'Another sub-kind counts as another kind');
    // メイク落とし：名前で分からない洗浄料・洗顔料は外す
    rakutenNames = ['サブE Gentle Cleanser', 'サブF 洗顔フォーム', 'サブG クレンジングオイル'];
    const remover = await search('cleanser', 'makeup_remover');
    assert.deepStrictEqual(remover.result.products.map((p) => p.id), ['shoptext_rakuten_sk:2']);
    // 1件しかないので、クレンジングジェルのジャンルでも探す（このモックは同じ商品を返すので、外す数も2回分。テスト 289）
    assert.strictEqual(remover.result.counts.formGenreSearches, 1);
    assert.strictEqual(remover.result.counts.dropped.otherKind, 4);

    // ログの行：kind の次に subKind（決まった語）。商品名は入らない
    console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
    await findAlternatives({ avoid: [{ nameJa: '香料' }], known: [], category: 'cleanser', subKind: 'makeup_remover', excludeIds: COSMETICS_DATABASE.map((p) => p.id) });
    const line = logs.find((l) => l.startsWith('[alternatives] '))!;
    const parsed = JSON.parse(line.slice('[alternatives] '.length));
    assert.deepStrictEqual(Object.keys(parsed).slice(0, 2), ['kind', 'subKind']);
    assert.deepStrictEqual([parsed.kind, parsed.subKind, parsed.shop.dropped.otherKind], ['cleanser', 'makeup_remover', 4]);
    for (const text of [...rakutenNames, 'サブ', 'Gentle', 'クレンジングオイル', '洗顔フォーム']) assert.ok(!line.includes(text), `${text}: ${line}`);
  } finally {
    console.log = originalLog;
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetSpendCap();
  }
});

test('167. Form and use: read from names, rank (never drop) saved and shop candidates, the shop form word (alternative-search-improvements.md Path 2)', async () => {
  const { formFromText, formProfile, formSimilarity, mostCommonForm } = await import('../../src/lib/analyzer/product-form');
  const { findShopAlternatives, shopFormWord } = await import('../../src/lib/services/shop-alternatives');
  const { alternativeRequestFromProduct, alternativeRequestFromRoutine, findAlternatives } = await import('../../src/lib/services/alternatives-service');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');

  // 形（'-' は無し）
  const forms: [string, string][] = [
    ['ビオレUV アスリズム プロテクトミスト', 'mist'],
    ['UVスプレー 全身用', 'mist'],
    ['オイルミスト', 'mist'],
    ['ミスト化粧水', 'mist'],
    ['シートマスク 7枚入り', 'sheet'],
    ['UVスティック', 'stick'],
    ['キュレル 潤浸保湿 泡洗顔料', 'foam'],
    ['ミノン アミノモイスト ジェントルウォッシュ ホイップ', 'foam'],
    ['肌ラボ 極潤 クレンジングフォーム', 'foam'],
    ['クレンジングバーム 90g', 'balm'],
    ['ファンケル マイルドクレンジングオイル', 'oil'],
    ['オイルフリー UVジェル', 'gel'],
    ['ノンオイル 日焼け止め', '-'],
    ['ジェル乳液', 'gel'],
    ['アネッサ パーフェクトUV スキンケアミルク', 'milk'],
    ['キュレル 潤浸保湿 乳液', 'milk'],
    ['パウダー配合 UVミルク', 'milk'],
    ['キュレル 潤浸保湿 フェイスクリーム', 'cream'],
    ['保水クリーム', 'cream'],
    ['UVパウダー', 'powder'],
    ['アベンヌ ウオーター', 'water'],
    ['ビフェスタ クレンジングウォーター', 'water'],
    ['キュレル 潤浸保湿 化粧水 III', '-'],
    ['ウォータープルーフ 日焼け止め', '-'],
    ['ビオレUV アクアリッチ ウォータリーエッセンス', '-'],
  ];
  for (const [name, form] of forms) assert.strictEqual(formFromText(name) ?? '-', form, name);
  // 使う場所と、日焼け止めの SPF・PA・ウォータープルーフ（ほかの種類では読まない）
  assert.deepStrictEqual(formProfile('アネッサ UVジェル フェイス用 ＳＰＦ５０＋ ＰＡ＋＋＋＋ ウォータープルーフ', 'sunscreen'), { form: 'gel', use: 'face', spf: 50, pa: 4, waterproof: true });
  assert.deepStrictEqual(formProfile('UVミルク ボディ用 SPF30 PA+++', 'sunscreen'), { form: 'milk', use: 'body', spf: 30, pa: 3 });
  assert.deepStrictEqual(formProfile('顔・からだ用 日焼け止めミルク', 'sunscreen'), { form: 'milk' });
  assert.deepStrictEqual(formProfile('UVリップ SPF20', 'lip'), {});
  assert.deepStrictEqual(formProfile('やさしい化粧水', 'toner'), {});
  // 近さ：形 → 使う場所 → SPF の帯・PA・ウォータープルーフ。分析した製品に書いていないことは比べない
  const mistFace = formProfile('UVミスト 顔用 SPF50 PA++++', 'sunscreen');
  const score = (name: string) => formSimilarity(mistFace, formProfile(name, 'sunscreen'));
  assert.ok(score('UVスプレー') > score('UVジェル 顔用 SPF50 PA++++ ウォータープルーフ'), 'Form first');
  assert.ok(score('UVジェル 顔用') > score('UVジェル SPF50 PA++++'), 'Then use');
  assert.ok(score('UVジェル SPF50+') > score('UVジェル SPF30'), 'Then the SPF band');
  assert.strictEqual(formSimilarity({}, formProfile('UVスプレー 顔用 SPF50', 'sunscreen')), 0);

  // 保存済みの製品：ミストを分析したら、確認を通ったミストをジェルより先に。形で外すものは無い
  const sun = (id: string, name: string, extra: Partial<Product> = {}) =>
    verifiedProduct({ id: `form_${id}`, brand: `カタチ${id}`, name, category: 'sunscreen', ingredients: ['水', 'BG', 'グリセリン'], ...extra });
  const pool = [
    sun('gel', 'カタチA UVジェル', { fragranceFree: true, alcoholFree: true }),
    sun('milk', 'カタチB UVミルク', { fragranceFree: true, alcoholFree: false }),
    sun('spray', 'カタチC UVスプレー', { fragranceFree: false, alcoholFree: false }),
  ];
  COSMETICS_DATABASE.unshift(...pool);
  try {
    const mine = (ps: Product[]) => ps.map((p) => p.id).filter((id) => id.startsWith('form_'));
    const mistName = 'ビオレUV アスリズム プロテクトミスト';
    const profile = formProfile(mistName, 'sunscreen');
    const ranked = mine(findSafeAlternatives([{ nameJa: '香料' }], [], 1000, { category: 'sunscreen', profile }));
    assert.deepStrictEqual(ranked, ['form_spray', 'form_gel', 'form_milk']);
    // 形が無ければ今までどおり（無香料・アルコールフリーの順）。どちらも同じ製品が通る
    const today = mine(findSafeAlternatives([{ nameJa: '香料' }], [], 1000, { category: 'sunscreen' }));
    assert.deepStrictEqual(today, ['form_gel', 'form_milk', 'form_spray']);
    assert.deepStrictEqual([...ranked].sort(), [...today].sort());
    // 分析カード（analyzeProduct）でも、ミストが先
    const mist = verifiedProduct({ id: 'form_analysed_mist', brand: 'ビオレ', name: mistName, category: 'sunscreen', ingredients: ['水', 'エタノール', '香料'], ingredientSource: 'web_page', sourceUrl: 'https://www.kao.co.jp/m/' });
    const card = mine(analyzeProduct(mist).safeAlternatives ?? []);
    assert.strictEqual(card[0], 'form_spray', JSON.stringify(card));
    // 依頼：分析した製品の名前から形を読む（名前そのものは持たない）。比較リストは肌荒れしたコスメに多い形
    const req = alternativeRequestFromProduct(mist);
    assert.deepStrictEqual(req.profile, { form: 'mist' });
    assert.ok(!JSON.stringify(req.profile).includes('アスリズム'));
    const bads = [sun('bad1', 'ワルA UVスプレー', { ingredients: ['水', '香料'] }), sun('bad2', 'ワルB UVミスト'), sun('bad3', 'ワルC UVジェル')];
    assert.strictEqual(mostCommonForm(bads, 'sunscreen'), 'mist');
    assert.strictEqual(mostCommonForm(bads.slice(1), 'sunscreen'), undefined, 'A tie gives no form');
    assert.deepStrictEqual(alternativeRequestFromRoutine({ currentlyUsing: [], badProducts: bads, safeProducts: [] })?.profile, { form: 'mist' });
  } finally {
    for (const p of pool) COSMETICS_DATABASE.splice(COSMETICS_DATABASE.findIndex((x) => x.id === p.id), 1);
  }

  // 形の語：日焼け止め・洗顔料・クリームだけ。探す名前が形を言っていれば足さない
  assert.strictEqual(shopFormWord('sunscreen', undefined, 'mist'), 'ミスト');
  assert.strictEqual(shopFormWord('cleanser', 'makeup_remover', 'oil'), 'オイル');
  assert.strictEqual(shopFormWord('cleanser', 'face_wash', 'foam'), '泡');
  assert.strictEqual(shopFormWord('cream', 'milk', 'milk'), undefined, '「乳液」already says the form');
  assert.strictEqual(shopFormWord('cream', 'hand', 'gel'), undefined, '「ハンドクリーム」already says the form');
  assert.strictEqual(shopFormWord('toner', undefined, 'mist'), undefined, 'Not a kind where sellers write the form');
  assert.strictEqual(shopFormWord('sunscreen', undefined, undefined), undefined);

  // お店：ミストを探す。検索語は種類の名前と決まった語2つまで（形の語は成分の語の2つ目と入れ替える）。
  // ミストが後で見つかっても、無料の確かめを続けて先に出す。数は本当のまま（checked・shown・notShown）
  const extras = ['セラミドNP', 'ヒアルロン酸Na', 'トレハロース', 'キサンタンガム'];
  const caption = (i: number) =>
    `説明です。<br>【全成分】<br>水、BG、グリセリン、ベタイン、スクワラン、ペンチレングリコール、${extras[i % extras.length]}、フェノキシエタノール<br>【使用方法】適量`;
  const rakutenNames = ['カタチD UVジェル', 'カタチE UVミルク', 'カタチF UVジェル しっとり', 'カタチG UVスプレー', 'カタチH UV 3個セット'];
  const requests: URL[] = [];
  const SHOP_ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID', 'RAKUTEN_AFFILIATE_ID'];
  const savedEnv = Object.fromEntries(SHOP_ENV.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const logs: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.hostname === 'openapi.rakuten.co.jp') {
      return Response.json({ items: rakutenNames.map((itemName, i) => ({ itemName, itemCode: `fm:${i}`, itemUrl: `https://item.rakuten.co.jp/fm/${i}/`, availability: 1, itemCaption: caption(i) })) });
    }
    if (url.hostname === 'shopping.yahooapis.jp') return Response.json({ hits: [] });
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;
  try {
    process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
    process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
    process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
    delete process.env.RAKUTEN_AFFILIATE_ID;
    resetSpendCap();
    const base = { category: 'sunscreen' as const, avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit: 3, allowPaidLookups: true };
    const plain = await findShopAlternatives(base);
    assert.deepStrictEqual(plain.products.map((p) => p.id), ['shoptext_rakuten_fm:0', 'shoptext_rakuten_fm:1', 'shoptext_rakuten_fm:2']);
    assert.deepStrictEqual([plain.counts.checked, plain.counts.notChecked, plain.counts.shown, plain.counts.notShown, plain.counts.paidLookups], [3, 1, 3, 0, 0]);
    const ranked = await findShopAlternatives({ ...base, profile: { form: 'mist' } });
    assert.deepStrictEqual(ranked.products.map((p) => p.id), ['shoptext_rakuten_fm:3', 'shoptext_rakuten_fm:0', 'shoptext_rakuten_fm:1']);
    assert.deepStrictEqual([ranked.counts.checked, ranked.counts.notChecked, ranked.counts.shown, ranked.counts.notShown, ranked.counts.paidLookups], [4, 0, 3, 1, 0]);
    assert.strictEqual(ranked.counts.dropped.notSingle, 1);
    // 同じお店の呼び出しの数（1回ずつ）。JAN コードの調べものは無い
    assert.deepStrictEqual(requests.map((u) => u.hostname).sort(), ['openapi.rakuten.co.jp', 'openapi.rakuten.co.jp', 'shopping.yahooapis.jp', 'shopping.yahooapis.jp']);

    // 依頼から：お店に送るのは「日焼け止め 無香料 ミスト」（アルコールフリーと入れ替え）。ログの terms も同じ
    console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
    requests.length = 0;
    const fragrance = findMatchingKnownIngredient('香料')!;
    const ethanol = findMatchingKnownIngredient('エタノール')!;
    const result = await findAlternatives({
      avoid: [{ nameJa: '香料' }, { nameJa: 'エタノール' }],
      known: [fragrance, ethanol],
      category: 'sunscreen',
      profile: { form: 'mist' },
      excludeIds: COSMETICS_DATABASE.map((p) => p.id),
    });
    assert.strictEqual(requests.find((u) => u.hostname === 'openapi.rakuten.co.jp')!.searchParams.get('keyword'), '日焼け止め 無香料 ミスト');
    assert.strictEqual(requests.find((u) => u.hostname === 'openapi.rakuten.co.jp')!.searchParams.get('genreId'), '503054');
    assert.strictEqual(result.products[0].id, 'shoptext_rakuten_fm:3');
    const line = JSON.parse(logs.find((l) => l.startsWith('[alternatives] '))!.slice('[alternatives] '.length));
    assert.deepStrictEqual([line.terms, line.shop.checked, line.shop.shown, line.shop.notShown], [['無香料', 'ミスト'], 4, 3, 1]);
    for (const text of [...rakutenNames, 'カタチ']) assert.ok(!JSON.stringify(line).includes(text), text);
  } finally {
    console.log = originalLog;
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetSpendCap();
  }
});

test('168. Alternatives, review fixes: hair and hand products, lipstick words, a majority for the sub-kind, the clause that names the kind, descriptive form words', async () => {
  const { categoryFromText, productSubKind, mostCommonSubKind, subKindFit, subKindFromText } = await import('../../src/lib/analyzer/product-category');
  const { formFromText } = await import('../../src/lib/analyzer/product-form');
  const { alternativeRequestFromText } = await import('../../src/lib/services/alternatives-service');
  const named = (name: string) => verifiedProduct({ name, category: 'other' });
  const kinds = (name: string) => [categoryFromText(name), productSubKind(named(name))];

  // 髪・頭皮の製品は種類なし（乳液・洗顔料・クリームの代わりに出さない）
  for (const name of ['ヘアミルク しっとり', 'ヘアオイル', 'スカルプクレンジング', '頭皮用 ローション', 'ヘアクリーム']) {
    assert.deepStrictEqual(kinds(name), [undefined, undefined], name);
  }
  // ハンドの製品は、日焼け止め・化粧水に分かれてもハンド（顔の製品の代わりにしない）
  assert.deepStrictEqual(kinds('ハンドクリーム UV SPF30'), ['sunscreen', 'hand']);
  assert.deepStrictEqual(kinds('ハンドローション'), ['toner', 'hand']);
  assert.strictEqual(subKindFit(undefined, 'hand'), 'other');
  assert.strictEqual(subKindFit('face', 'hand'), 'other');
  // 口紅の言い方。リップケアの語が先
  for (const name of ['リップスティック 03', 'リップライナー ローズ', 'マットリップ', 'リップペンシル']) {
    assert.deepStrictEqual(kinds(name), ['lip', 'lip_color'], name);
  }
  assert.deepStrictEqual(kinds('薬用リップクリーム スティック'), ['lip', 'lip_care']);
  assert.strictEqual(subKindFit('lip_care', 'lip_color'), 'other');

  // 下位の種類は、その種類の製品の半分より多いときだけ（名前に無い製品も数に入れる）
  const creams = [named('保湿クリーム'), named('ナイトクリーム'), named('ハンドクリーム')];
  assert.strictEqual(mostCommonSubKind(creams, 'cream'), 'face_cream');
  assert.strictEqual(mostCommonSubKind([named('うるおいクリーム A'), named('ハンドクリーム')], 'cream'), undefined, '1 of 2 is not a majority');
  assert.strictEqual(mostCommonSubKind([named('ハンドクリーム A'), named('ハンドクリーム B'), named('保湿クリーム')], 'cream'), 'hand');
  assert.strictEqual(mostCommonSubKind([named('化粧水 A'), named('化粧水 B'), named('ボディローション')], 'toner'), undefined);

  // 文章：下位の種類と形は、探す種類を書いた部分からだけ読む
  const request = (text: string) => {
    const r = alternativeRequestFromText(text);
    return r && [r.category, r.subKind, r.profile?.form, r.profile?.use];
  };
  assert.deepStrictEqual(request('ボディミルクで荒れたので化粧水で探して'), ['toner', undefined, undefined, undefined]);
  assert.deepStrictEqual(request('ハンドクリームで荒れた。顔用のクリームを探して'), ['cream', 'face_cream', 'cream', 'face']);
  assert.deepStrictEqual(request('ミストの化粧水が合わなかったけど、香料の入っていない化粧水はある？'), ['toner', undefined, undefined, undefined]);
  // 同じ部分に書いてあれば読む（「から」で「からだ用」を切らない。改行があっても全体を見る）
  assert.deepStrictEqual(request('からだ用の日焼け止めを探して'), ['sunscreen', 'body', undefined, 'body']);
  assert.deepStrictEqual(request('香料が入っていないボディクリーム'), ['cream', 'body', 'cream', 'body']);
  assert.strictEqual(subKindFromText('toner', '化粧水\nボディ用'), 'body_lotion');
  assert.strictEqual(subKindFromText('sunscreen', '日焼け止め\n顔・からだ用'), undefined);

  // 形：説明の語は形ではない
  for (const [name, form] of [
    ['スクワランオイル配合 クリーム', 'cream'],
    ['オイルイン 化粧水', undefined],
    ['オイルコントロール ジェル', 'gel'],
    ['耐水 UV ミルク', 'milk'],
    ['撥水 日焼け止め', undefined],
    ['ウォーターフリー バーム', 'balm'],
    ['ウォーターレジスタント UV', undefined],
    ['クレンジングオイル', 'oil'],
    ['クレンジングウォーター', 'water'],
    ['ノンオイル ジェル', 'gel'],
  ] as const) {
    assert.strictEqual(formFromText(name), form, name);
  }
});

test('169. Alternatives for cleansers: a candidate must say face wash, makeup remover or body wash (owner, 2026-11-18)', async () => {
  const { categoryFromText, productSubKind, subKindFit } = await import('../../src/lib/analyzer/product-category');
  const { alternativeGateReason } = await import('../../src/lib/analyzer/alternative-gate');
  const sub = (name: string) => [categoryFromText(name), productSubKind(verifiedProduct({ name, category: 'other' }))];
  // からだを洗うものは、洗浄料のボディソープ
  for (const name of ['ミノン 全身シャンプー ボディソープ', '泡のボディウォッシュ 詰め替え', 'ボディシャンプー しっとり']) {
    assert.deepStrictEqual(sub(name), ['cleanser', 'body_wash'], name);
  }
  assert.deepStrictEqual(sub('ヘア&ボディソープ'), [undefined, undefined], 'Hair products have no kind');
  // 同じ下位の種類だけ。名前に無い候補は、どの洗浄料の代わりにも出さない
  for (const wanted of ['face_wash', 'makeup_remover', 'body_wash', undefined] as const) {
    assert.strictEqual(subKindFit(wanted, undefined, 'cleanser'), 'other', String(wanted));
  }
  assert.strictEqual(subKindFit('face_wash', 'face_wash', 'cleanser'), 'same');
  assert.strictEqual(subKindFit('face_wash', 'makeup_remover', 'cleanser'), 'other');
  assert.strictEqual(subKindFit('body_wash', 'face_wash', 'cleanser'), 'other');
  // 分析した製品の名前に無ければ、洗顔料の候補だけ
  assert.strictEqual(subKindFit(undefined, 'face_wash', 'cleanser'), 'unsaid');
  assert.strictEqual(subKindFit(undefined, 'makeup_remover', 'cleanser'), 'other');
  assert.strictEqual(subKindFit(undefined, 'body_wash', 'cleanser'), 'other');
  // ほかの種類は今までどおり（名前に無い候補は残る）
  assert.strictEqual(subKindFit(undefined, undefined, 'toner'), 'unsaid');
  assert.strictEqual(subKindFit('milk', undefined, 'cream'), 'unsaid');

  // 確認（gate）も同じ：名前に無い洗浄料は「種類」で外れる
  const gate = alternativeGateReason([{ nameJa: '香料' }]);
  const cleanser = (id: string, name: string) =>
    verifiedProduct({ id, name, brand: 'T169', category: 'cleanser', ingredients: ['水', 'グリセリン', 'BG', 'ココイルグリシンK', 'ベタイン', 'クエン酸', 'ヒアルロン酸Na', 'スクワラン'] });
  assert.strictEqual(gate(cleanser('t169_plain', 'T169 マイルドクレンザー'), { category: 'cleanser' }), 'kind');
  assert.strictEqual(gate(cleanser('t169_wash', 'T169 泡洗顔料'), { category: 'cleanser' }), 'ok');
  assert.strictEqual(gate(cleanser('t169_wash', 'T169 泡洗顔料'), { category: 'cleanser', subKind: 'face_wash' }), 'ok');
  assert.strictEqual(gate(cleanser('t169_oil', 'T169 クレンジングオイル'), { category: 'cleanser', subKind: 'face_wash' }), 'kind');
  assert.strictEqual(gate(cleanser('t169_body', 'T169 ボディソープ'), { category: 'cleanser', subKind: 'body_wash' }), 'ok');
  assert.strictEqual(gate(cleanser('t169_body', 'T169 ボディソープ'), { category: 'cleanser' }), 'kind');
});

test('170. Alternatives: candidates with a free ingredient source are checked first; the paid step still gets Yahoo! JAN codes in relevance order; KV reads bounded; counts add up (alternative-search-improvements.md, 2026-11-18 next steps 1 and 5)', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const noList = '説明です。成分はパッケージをご覧ください。';
  const added: string[] = [];
  const saveProduct = (jan: string, name: string, i: number) => {
    const id = `obf_${jan}`;
    added.push(id);
    addProductToDynamicCache({ id, name, brand: name.split(' ')[0], country: 'JP', category: 'toner', barcode: jan, ingredients: ['水', 'BG', 'グリセリン', 'ペンチレングリコール', 'クエン酸', `T170成分${i}`], ingredientSource: 'open_beauty_facts', labelFormat: 2 });
  };
  const state: Parameters<typeof mockShops>[0] = { rakuten: [], yahoo: [] };
  const shops = mockShops(state);
  // Yahoo! の JAN コードで楽天を探す回（テスト 173）も動くので、呼び出しの間隔だけ 0 にする（モックなので待たない）
  const search = (limit = 3, allowPaidLookups = false) =>
    findShopAlternatives({ category: 'toner', avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit, allowPaidLookups, shopCallIntervalMs: 0 });
  try {
    resetSpendCap();
    // A. 読める説明が楽天の後ろの方にだけある。交互に30件だと楽天は15件目までしか読まなかった（0件）。無料の候補を先に読めば3件
    state.rakuten = Array.from({ length: 20 }, (_, i) => ({ name: `ラク${i}号 化粧水`, caption: i >= 17 ? readableCaption(i) : noList }));
    state.yahoo = Array.from({ length: 20 }, (_, i) => ({ name: `ヤフ${i}号 化粧水`, jan: `49017000${String(i).padStart(5, '0')}` }));
    const a = await search();
    assert.deepStrictEqual(a.products.map((p) => p.id), ['shoptext_rakuten_ms:17', 'shoptext_rakuten_ms:18', 'shoptext_rakuten_ms:19']);
    // そろったので、無料の手段の無い Yahoo! の商品は見ない
    assert.deepStrictEqual([a.counts.checked, a.counts.notChecked, a.counts.dropped.noList, a.counts.noListByShop], [20, 20, 17, { rakuten: 17, yahoo: 0 }]);
    assert.strictEqual(shops.requests.filter((u) => u.hostname === 'world.openbeautyfacts.org').length, 0);
    assertCountsAddUp(a.counts, 'A');

    // B. 楽天の説明が無料の確かめの上限（30）を使い切っても、Yahoo! の JAN コードの商品は関連順に有料の調べものに届く。
    //    保存済みの製品に合う Yahoo! の商品は無料なので先に確かめる。有料の調べものは2件まで（増えない）
    state.rakuten = Array.from({ length: 30 }, (_, i) => ({ name: `ラクB${i}号 化粧水`, caption: noList }));
    const jansB = Array.from({ length: 5 }, (_, i) => `49017001${String(i).padStart(5, '0')}`);
    state.yahoo = jansB.map((jan, i) => ({ name: `ヤフB${i}号 化粧水 しっとり`, jan }));
    saveProduct(jansB[0], 'ヤフB0号 化粧水 しっとり', 0);
    state.obf = { [jansB[2]]: { name: 'ヤフB2号 化粧水 しっとり', ingredients: '水、BG、グリセリン、ペンチレングリコール、クエン酸、ヒアルロン酸Na、セラミドNP' } };
    shops.requests.length = 0;
    const b = await search(3, true);
    assert.deepStrictEqual(b.products.map((p) => p.id), [`obf_${jansB[0]}`, `obf_${jansB[2]}`]);
    added.push(`obf_${jansB[2]}`);
    const looked = shops.requests.filter((u) => u.hostname === 'world.openbeautyfacts.org').map((u) => u.pathname);
    assert.deepStrictEqual(looked, [`/api/v2/product/${jansB[1]}.json`, `/api/v2/product/${jansB[2]}.json`], 'The first two unchecked JAN codes, in relevance order');
    assert.strictEqual(b.counts.paidLookups, 2);
    // 無料の確かめは30件まで（楽天の31件目に当たる最後の1件は見ない）。無料の手段の無い Yahoo! の4件は有料の調べものの候補に回す
    assert.deepStrictEqual([b.counts.checked, b.counts.notChecked], [30 + 4, 1]);
    assert.deepStrictEqual(b.counts.noListByShop, { rakuten: 29, yahoo: 3 });
    assert.deepStrictEqual(b.credits, ['yahoo']);
    assertCountsAddUp(b.counts, 'B');

    // B2. 同じ JAN コードの別の出品には、有料の調べものを使わない（2件の枠を重複に使うと、次の製品に届かない）
    const [janX, janY] = ['4901700200001', '4901700200002'];
    state.rakuten = [];
    state.yahoo = [
      { name: 'ヤフD0号 化粧水 しっとり', jan: janX },
      { name: 'ヤフD0号 化粧水 しっとり 別のお店', jan: janX },
      { name: 'ヤフD1号 化粧水 しっとり', jan: janY },
    ];
    state.obf = { [janY]: { name: 'ヤフD1号 化粧水 しっとり', ingredients: '水、BG、グリセリン、ペンチレングリコール、クエン酸、ヒアルロン酸Na、セラミドNP' } };
    shops.requests.length = 0;
    const b2 = await search(3, true);
    added.push(`obf_${janY}`);
    assert.deepStrictEqual(
      shops.requests.filter((u) => u.hostname === 'world.openbeautyfacts.org').map((u) => u.pathname),
      [`/api/v2/product/${janX}.json`, `/api/v2/product/${janY}.json`],
      'The second listing of the same JAN code is not looked up'
    );
    assert.deepStrictEqual(b2.products.map((p) => p.id), [`obf_${janY}`]);
    // D0号は見つからなかったので、その別の出品は重複ではなく成分表示なし（返答で「見つけた商品と同じ製品」と言わない。test 206）
    assert.deepStrictEqual([b2.counts.paidLookups, b2.counts.dropped.duplicate], [2, 0]);
    assertCountsAddUp(b2.counts, 'B2');

    // C. 出す順：同じ近さなら確かめた順ではなく、お店の関連順（交互の並び）。有料の調べもので後から見つかった Yahoo! の1件目が、
    //    楽天の2件目より先
    state.rakuten = [{ name: 'ラクC0号 化粧水', caption: noList }, { name: 'ラクC1号 化粧水', caption: readableCaption(1) }];
    const janC = '4901700200001';
    state.yahoo = [{ name: 'ヤフC0号 化粧水 さっぱり', jan: janC }];
    state.obf = { [janC]: { name: 'ヤフC0号 化粧水 さっぱり', ingredients: '水、BG、グリセリン、ペンチレングリコール、クエン酸、トレハロース、アラントイン' } };
    const c = await search(3, true);
    added.push(`obf_${janC}`);
    assert.deepStrictEqual(c.products.map((p) => p.id), [`obf_${janC}`, 'shoptext_rakuten_ms:1']);
    assert.deepStrictEqual(c.credits, ['rakuten', 'yahoo']);
    assertCountsAddUp(c.counts, 'C');

    // D. 保存済みの製品を KV で読むのは、JAN コードのある商品の先頭30件だけ（31件目より後の保存済みの製品は使わない）
    state.rakuten = [];
    const jansD = Array.from({ length: 35 }, (_, i) => `49017003${String(i).padStart(5, '0')}`);
    state.yahoo = jansD.map((jan, i) => ({ name: `ヤフD${i}号 化粧水`, jan }));
    saveProduct(jansD[29], 'ヤフD29号 化粧水', 29);
    saveProduct(jansD[34], 'ヤフD34号 化粧水', 34);
    const d = await search();
    assert.deepStrictEqual(d.products.map((p) => p.id), [`obf_${jansD[29]}`]);
    assert.deepStrictEqual([d.counts.checked, d.counts.notChecked, d.counts.noListByShop], [35, 0, { rakuten: 0, yahoo: 34 }]);
    assertCountsAddUp(d.counts, 'D');

    // E. Yahoo! が失敗しても数は合う（楽天だけ）
    state.rakuten = Array.from({ length: 6 }, (_, i) => ({ name: `ラクE${i}号 化粧水`, caption: i % 2 ? readableCaption(i) : noList }));
    state.yahoo = null;
    const e = await search();
    assert.deepStrictEqual(e.products.map((p) => p.id), ['shoptext_rakuten_ms:1', 'shoptext_rakuten_ms:3', 'shoptext_rakuten_ms:5']);
    assert.deepStrictEqual([e.counts.fetched, e.counts.noListByShop, e.credits], [{ rakuten: 6, yahoo: 0 }, { rakuten: 3, yahoo: 0 }, ['rakuten']]);
    assertCountsAddUp(e.counts, 'E');

    // F. 名前で落ちる候補・確認で落ちる候補・同じ製品・limit より後の候補が混ざっても数は合う
    state.rakuten = [
      { name: 'ラクF0号 化粧水 2個セット', caption: readableCaption(0) },
      { name: 'ラクF1号 リップクリーム', caption: readableCaption(1) },
      { name: 'ラクF2号 化粧水 しっとり', caption: readableCaption(2, '香料') },
      { name: 'ラクF3号 化粧水 150ml', caption: readableCaption(3) },
      { name: 'ラクF3号 化粧水 300ml', caption: readableCaption(3) },
      ...Array.from({ length: 5 }, (_, i) => ({ name: `ラクF${i + 4}号 化粧水`, caption: readableCaption(i + 4) })),
    ];
    state.yahoo = [{ name: 'ヤフF0号 化粧水' }, { name: 'ヤフF1号 化粧水', jan: '4901700400001' }];
    for (const limit of [1, 3, 30]) {
      const f = await search(limit);
      assert.strictEqual(f.products.length, Math.min(limit, 6), `F limit ${limit}`);
      assertCountsAddUp(f.counts, `F limit ${limit}`);
    }
  } finally {
    shops.restore();
    for (const id of added) {
      const at = COSMETICS_DATABASE.findIndex((p) => p.id === id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
    resetSpendCap();
  }
});

test('171. Sheet masks: a pack of sheets of one mask is one item for the sheet sub-kind; sets, multi-buys and assortments are not; other kinds keep NOT_SINGLE_ITEM (alternative-search-improvements.md, 2026-11-18 next step 3)', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { NOT_SINGLE_ITEM } = await import('../../src/lib/search/listing-name');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const kept = [
    'マスクA シートマスク 7枚入り',
    'マスクB フェイスパック 30枚',
    'マスクC シートマスク 1枚×5袋',
    'マスクD シートマスク (1枚入)×10個',
    'マスクE 3種のセラミド シートマスク 32枚入',
  ];
  const dropped = [
    'マスクF シートマスク 7枚入り 2個セット',
    'マスクG シートマスク 3袋セット',
    'マスクH シートマスク まとめ買い',
    'マスクI シートマスク 福袋',
    'マスクJ シートマスク 5種セット',
    'マスクK シートマスク アソート 10枚',
    'マスクL シートマスク 7枚入り×3袋',
    'マスクM シートマスク 1枚×5袋 2個セット',
    'マスクN シートマスク 詰め合わせ',
    'マスクO シートマスク 1枚×5袋 3セット',
    'マスクP よりどり シートマスク 7枚入り',
    'マスクQ 選べる シートマスク 7枚入り',
  ];
  // NOT_SINGLE_ITEM そのものは変えない（価格・ほかの種類）。袋で数えた1箱にも当たるので、シートマスクの検索だけで外して見る
  assert.ok(NOT_SINGLE_ITEM.test('マスクC シートマスク 1枚×5袋'));
  assert.ok(!NOT_SINGLE_ITEM.test('マスクA シートマスク 7枚入り'), '「枚入り」 was never a set');
  const state: Parameters<typeof mockShops>[0] = { rakuten: [...kept, ...dropped].map((name, i) => ({ name, caption: readableCaption(i) })), yahoo: [] };
  const shops = mockShops(state);
  try {
    resetSpendCap();
    const search = (subKind?: 'sheet') => findShopAlternatives({ category: 'mask', subKind, avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit: 30 });
    const sheet = await search('sheet');
    assert.deepStrictEqual(sheet.products.map((p) => p.name), kept);
    assert.strictEqual(sheet.counts.dropped.notSingle, dropped.length);
    // 下位の種類の無いパックの検索は今までどおり（「1枚×5袋」はセットとして外す。詰め合わせの語は見ない）
    const mask = await search();
    assert.ok(!mask.products.some((p) => p.name.includes('1枚×5袋')));
    assert.ok(mask.products.some((p) => p.name.includes('アソート')));
  } finally {
    shops.restore();
    resetSpendCap();
  }
});

test('172. Body sunscreen: searched in the sunscreen genre; the name must say body (ボディ用, からだ用, カラダ用, 全身), and a face-and-body name is not body-only (alternative-search-improvements.md, 2026-11-18 next step 4)', async () => {
  const { subKindFromText } = await import('../../src/lib/analyzer/product-category');
  const { formProfile } = await import('../../src/lib/analyzer/product-form');
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const body = ['ボディ用 日焼け止めミルク', 'からだ用 UVジェル', 'カラダ用 UVスプレー', '全身に使える 日焼け止め', '全身用 UVミルク', 'ボディUV ローション SPF50+'];
  const notBody = ['顔・からだ用 日焼け止めミルク', 'フェイス&ボディ UV', '肌とからだにやさしい日焼け止め', 'カラダにやさしい UVミルク', 'UVミルク しっとり'];
  for (const name of body) assert.strictEqual(subKindFromText('sunscreen', name), 'body', name);
  for (const name of notBody) assert.notStrictEqual(subKindFromText('sunscreen', name), 'body', name);
  // クリーム・化粧水のからだ用、形の「使う場所」も同じ語
  assert.strictEqual(subKindFromText('cream', '全身保湿クリーム'), 'body');
  assert.strictEqual(subKindFromText('toner', 'カラダ用 ローション'), 'body_lotion');
  assert.strictEqual(formProfile('全身に使える UVミルク', 'sunscreen').use, 'body');
  // 「全身にも使える」は顔の日焼け止めの言い方（からだ用にしない）
  assert.strictEqual(formProfile('SPF50 全身にも使える UVミルク', 'sunscreen').use, undefined);
  assert.strictEqual(formProfile('顔・全身用 UVミルク', 'sunscreen').use, undefined);

  const state: Parameters<typeof mockShops>[0] = { rakuten: [...body, ...notBody].map((name, i) => ({ name, caption: readableCaption(i) })), yahoo: [] };
  const shops = mockShops(state);
  try {
    resetSpendCap();
    const result = await findShopAlternatives({ category: 'sunscreen', subKind: 'body', avoid: [{ nameJa: '香料' }], terms: ['無香料'], exclude: [], limit: 30 });
    const rakutenReq = shops.requests.find((u) => u.hostname === 'openapi.rakuten.co.jp')!;
    const yahooReq = shops.requests.find((u) => u.hostname === 'shopping.yahooapis.jp')!;
    assert.deepStrictEqual(
      [rakutenReq.searchParams.get('keyword'), rakutenReq.searchParams.get('genreId'), yahooReq.searchParams.get('query'), yahooReq.searchParams.get('genre_category_id')],
      ['日焼け止め ボディ 無香料', '503054', '日焼け止め ボディ 無香料', '46427']
    );
    // からだ用は厳しいまま：名前にからだ用と書いていない候補は外す
    assert.deepStrictEqual(result.products.map((p) => p.name), body);
    assert.strictEqual(result.counts.dropped.otherKind, notBody.length);
  } finally {
    shops.restore();
    resetSpendCap();
  }
});

test('173. Alternatives: a Yahoo! item still unchecked is looked up on Rakuten by its JAN code; only the same product (same JAN code, names agree) is used, shown with the Rakuten listing; at most 3 calls in sequence, only while short; not sent to the paid step; only digits sent (alternative-search-improvements.md, Next)', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  // 楽天の出品の説明：読める全成分と、出品者が書いた JAN コード
  const withJan = (i: number, jan: string, extra = '') => `${readableCaption(i, extra)}<br>【JANコード】${jan}`;
  const [j0, j1, j2, j3, j4, j5] = ['4901700500000', '4901700500017', '4901700500024', '4901700500031', '4901700500048', '4901700500055'];
  const state: Parameters<typeof mockShops>[0] = { rakuten: [], yahoo: [] };
  const shops = mockShops(state);
  process.env.RAKUTEN_AFFILIATE_ID = '0a1b2c3d.4e5f6a7b.0a1b2c3e.8c9d0e1f';
  const added: string[] = [];
  const search = (limit = 3, extra: { allowPaidLookups?: boolean; shopCallIntervalMs?: number } = {}) =>
    findShopAlternatives({ category: 'toner', avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit, shopCallIntervalMs: 0, ...extra });
  const rakutenCalls = () => shops.requests.filter((u) => u.hostname === 'openapi.rakuten.co.jp');
  try {
    resetSpendCap();
    // A. 関連順に3回まで。同じ JAN コードで名前の合う出品だけ使う（別の JAN コード・名前の違う出品は使わない）
    state.rakuten = [];
    state.yahoo = [
      { name: 'ヤフA0号 化粧水 しっとり', jan: j0 },
      { name: 'ヤフA1号 化粧水', jan: j1 },
      { name: 'ヤフA2号 化粧水 さっぱり', jan: j2 },
      { name: 'ヤフA3号 化粧水', jan: j3 },
    ];
    state.rakutenByJan = {
      [j0]: [
        // 同じ JAN コードでもセットの出品は使わず、次の出品を見る
        { name: 'ヤフA0号 化粧水 しっとり 3個セット', caption: withJan(0, j0) },
        { name: '【公式】ヤフA0号 化粧水 しっとり 150ml', caption: withJan(0, j0), price: 1480, image: true },
      ],
      // 説明の JAN コードが違う（キーワードが別の所に当たった）
      [j1]: [{ name: 'ヤフA1号 化粧水', caption: withJan(1, '4901700599996') }],
      // JAN コードは同じだが名前が合わない（出品者の書き間違い）
      [j2]: [{ name: 'ベツモノ 化粧水 しっとり', caption: withJan(2, j2) }],
      [j3]: [{ name: 'ヤフA3号 化粧水', caption: withJan(3, j3) }],
    };
    shops.requests.length = 0;
    const a = await search();
    assert.deepStrictEqual(a.products.map((p) => p.id), [`shoptext_rakuten_msj:${j0}-1`]);
    const shown = a.products[0];
    // 表示は楽天の出品：名前はそのまま、写真・価格・アフィリエイトのリンクは楽天。同じ商品の Yahoo! の出品へのリンクも付けるので、
    // クレジットは楽天と Yahoo!（docs/plans/alternatives-live-review-2026-11-23.md「Step 6」）
    assert.strictEqual(shown.name, '【公式】ヤフA0号 化粧水 しっとり 150ml');
    assert.strictEqual(shown.ingredientSource, 'shop_listing');
    assert.ok(shown.shopLink?.sponsored && shown.shopLink.href.startsWith('https://hb.afl.rakuten.co.jp/') && shown.shopLink.href.includes(encodeURIComponent(`https://item.rakuten.co.jp/msj/${j0}-1/`)), JSON.stringify(shown.shopLink));
    assert.deepStrictEqual(shown.shopPrice, { yen: 1480, taxIncluded: true, variant: { refill: false, size: '150mL' } });
    assert.strictEqual(shown.imageUrl, `https://thumbnail.image.rakuten.co.jp/@0_mall/msj/${j0}-1.jpg`);
    assert.ok(shown.yahooLink?.href.includes('store.shopping.yahoo.co.jp'), JSON.stringify(shown.yahooLink));
    assert.deepStrictEqual(a.credits, ['rakuten', 'yahoo']);
    // 楽天を呼んだ順：種類の検索、そして Yahoo! の関連順に3件まで（4件目の j3 は呼ばない）
    assert.deepStrictEqual(rakutenCalls().map((u) => u.searchParams.get('keyword')), ['化粧水', j0, j1, j2]);
    // 同じ JAN コードで使わなかったのは、名前の合わない j2（テスト 175）
    assert.deepStrictEqual(a.counts.janToRakuten, janCounts(3, 2, 1, { name: 1 }));
    // 楽天で見つからなかった3件は、今までどおり成分表示なし（有料の調べものはオフ）
    assert.deepStrictEqual([a.counts.dropped.noList, a.counts.noListByShop, a.counts.paidLookups], [3, { rakuten: 0, yahoo: 3 }, 0]);
    assertCountsAddUp(a.counts, 'A');
    // 楽天に送るのは JAN コードの数字だけ（決まったパラメーターのほか、商品名・ジャンル・利用者の文は送らない）
    for (const u of rakutenCalls().slice(1)) {
      assert.match(u.searchParams.get('keyword')!, /^[0-9]{8,14}$/);
      assert.deepStrictEqual([...u.searchParams.keys()].sort(), ['applicationId', 'availability', 'elements', 'formatVersion', 'hits', 'keyword']);
      assert.ok(!decodeURIComponent(u.href).includes('ヤフ') && !decodeURIComponent(u.href).includes('化粧水'), u.href);
    }

    // A2. 楽天の商品名に JAN コードが書いてあっても同じ商品（説明には JAN コードが無い）。説明に全成分が無ければ使わない
    state.yahoo = [{ name: 'ヤフN0号 化粧水', jan: j4 }, { name: 'ヤフN1号 化粧水', jan: j5 }];
    state.rakutenByJan = {
      [j4]: [{ name: `ヤフN0号 化粧水 JAN:${j4}`, caption: readableCaption(4) }],
      [j5]: [{ name: `ヤフN1号 化粧水 ${j5}`, caption: '説明です。' }],
    };
    const a2 = await search();
    assert.deepStrictEqual(a2.products.map((p) => p.id), [`shoptext_rakuten_msj:${j4}-0`]);
    assert.deepStrictEqual(a2.counts.janToRakuten, janCounts(2, 2, 1, { noList: 1 }));
    assertCountsAddUp(a2.counts, 'A2');

    // B. 楽天で見つけた商品（確認で落ちたものも）は、有料の調べものに回さない。見つからなかった商品だけ、今までどおり関連順に
    state.yahoo = [{ name: 'ヤフB0号 化粧水', jan: j0 }, { name: 'ヤフB1号 化粧水', jan: j1 }, { name: 'ヤフB2号 化粧水', jan: j2 }];
    state.rakutenByJan = {
      [j0]: [{ name: 'ヤフB0号 化粧水', caption: withJan(0, j0) }],
      // 原因候補（香料）を含む → 確認で落ちる（成分は分かったので、有料で調べ直さない）
      [j1]: [{ name: 'ヤフB1号 化粧水', caption: withJan(1, j1, '香料') }],
    };
    const obfList = '水、BG、グリセリン、ペンチレングリコール、クエン酸、ヒアルロン酸Na、セラミドNP';
    state.obf = { [j0]: { name: 'ヤフB0号 化粧水', ingredients: obfList }, [j1]: { name: 'ヤフB1号 化粧水', ingredients: obfList }, [j2]: { name: 'ヤフB2号 化粧水', ingredients: `${obfList}、トレハロース` } };
    shops.requests.length = 0;
    const b = await search(3, { allowPaidLookups: true });
    added.push(`obf_${j2}`);
    assert.deepStrictEqual(shops.requests.filter((u) => u.hostname === 'world.openbeautyfacts.org').map((u) => u.pathname), [`/api/v2/product/${j2}.json`]);
    assert.deepStrictEqual(b.products.map((p) => p.id), [`shoptext_rakuten_msj:${j0}-0`, `obf_${j2}`]);
    assert.deepStrictEqual([b.counts.janToRakuten, b.counts.paidLookups, b.counts.dropped.suspect], [janCounts(3, 2, 2), 1, 1]);
    assert.deepStrictEqual(b.credits, ['rakuten', 'yahoo']);
    assertCountsAddUp(b.counts, 'B');

    // C. もう limit 件そろっていれば楽天を JAN コードで呼ばない。途中でそろえば、そこで止める
    state.rakuten = Array.from({ length: 3 }, (_, i) => ({ name: `ラクC${i}号 化粧水`, caption: readableCaption(i) }));
    state.yahoo = [{ name: 'ヤフC0号 化粧水 しっとり', jan: j0 }, { name: 'ヤフC1号 化粧水', jan: j1 }];
    state.rakutenByJan = { [j0]: [{ name: 'ヤフC0号 化粧水 しっとり', caption: withJan(5, j0) }] };
    shops.requests.length = 0;
    const c = await search(3);
    assert.strictEqual(rakutenCalls().length, 1, 'Only the kind search');
    assert.deepStrictEqual(c.counts.janToRakuten, janCounts(0, 0, 0));
    assertCountsAddUp(c.counts, 'C');
    state.rakuten = [];
    shops.requests.length = 0;
    const c1 = await search(1);
    assert.deepStrictEqual(rakutenCalls().map((u) => u.searchParams.get('keyword')), ['化粧水', j0]);
    assert.deepStrictEqual([c1.products.map((p) => p.id), c1.counts.janToRakuten], [[`shoptext_rakuten_msj:${j0}-0`], janCounts(1, 1, 1)]);
    assertCountsAddUp(c1.counts, 'C limit 1');

    // C2. 楽天で見つけた出品が、無料の確かめで見つけた楽天の出品と同じ商品（名前が同じ。容量違い）なら1つだけ
    state.rakuten = [{ name: 'ラクG号 化粧水 しっとり 300ml', caption: readableCaption(6) }];
    state.yahoo = [{ name: 'ブランドG ラクG号 化粧水 しっとり', jan: j3 }];
    state.rakutenByJan = { [j3]: [{ name: 'ラクG号 化粧水 しっとり 150ml', caption: withJan(8, j3) }] };
    const c2 = await search(3);
    assert.deepStrictEqual(c2.products.map((p) => p.id), ['shoptext_rakuten_ms:0']);
    assert.deepStrictEqual([c2.counts.janToRakuten.found, c2.counts.dropped.duplicate], [1, 1]);
    assertCountsAddUp(c2.counts, 'C2');
    state.rakuten = [];

    // D. 順番に、間をあけて呼ぶ（同時に2つ呼ばない）。楽天が失敗したら、続けて呼ばない
    const timed: { at: number; keyword: string }[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const mocked = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname !== 'openapi.rakuten.co.jp') return mocked(input, init);
      timed.push({ at: Date.now(), keyword: url.searchParams.get('keyword') ?? '' });
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      try {
        await new Promise((r) => setTimeout(r, 5));
        return await mocked(input, init);
      } finally {
        inFlight--;
      }
    }) as typeof fetch;
    // （B で j2 の製品が保存されたので、保存済みの製品に当たらない JAN コードで）
    const jansD = ['4901700500062', '4901700500079', '4901700500086'];
    state.yahoo = jansD.map((jan, i) => ({ name: `ヤフD${i}号 化粧水`, jan }));
    state.rakutenByJan = {};
    const d = await search(3, { shopCallIntervalMs: 40 });
    assert.deepStrictEqual(timed.map((t) => t.keyword), ['化粧水', ...jansD]);
    assert.strictEqual(maxInFlight, 1, 'One Rakuten call at a time');
    for (let i = 1; i < timed.length; i++) assert.ok(timed[i].at - timed[i - 1].at >= 39, `Gap ${timed[i].at - timed[i - 1].at}ms`);
    assert.deepStrictEqual(d.counts.janToRakuten, janCounts(3, 0, 0));
    globalThis.fetch = mocked;
    state.rakutenByJan = { [jansD[0]]: null };
    shops.requests.length = 0;
    const e = await search(3);
    assert.deepStrictEqual(rakutenCalls().map((u) => u.searchParams.get('keyword')), ['化粧水', jansD[0]], 'No more calls after a failed one');
    assert.deepStrictEqual(e.counts.janToRakuten, janCounts(1, 0, 0));
    assertCountsAddUp(e.counts, 'E');
  } finally {
    shops.restore();
    for (const id of added) {
      const at = COSMETICS_DATABASE.findIndex((p) => p.id === id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
    resetSpendCap();
  }
});

test('174. Alternatives, Rakuten by JAN code (review): the JAN code in the caption decides, another variant of the line is not the same product, no JAN calls after the first Rakuten search failed', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const withJan = (i: number, jan: string) => `${readableCaption(i)}<br>【JANコード】${jan}`;
  const [k0, k1, k2] = ['4901700600007', '4901700600014', '4901700600021'];
  const state: Parameters<typeof mockShops>[0] = { rakuten: [], yahoo: [] };
  const shops = mockShops(state);
  const search = () => findShopAlternatives({ category: 'toner', avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit: 3, shopCallIntervalMs: 0 });
  const janCalls = () => shops.requests.filter((u) => u.hostname === 'openapi.rakuten.co.jp' && /^[0-9]+$/.test(u.searchParams.get('keyword') ?? ''));
  try {
    resetSpendCap();
    state.yahoo = [
      // 名前に JAN コードがあっても、説明が別の JAN コードを書いていれば使わない
      { name: 'ヨミA 化粧水', jan: k0 },
      // 系列は同じでも型が違う（III・とてもしっとり）出品は使わない
      { name: 'ヨミB 化粧水', jan: k1 },
      // 型の語が同じなら使う
      { name: 'ヨミC 化粧水 II しっとり', jan: k2 },
    ];
    state.rakutenByJan = {
      [k0]: [{ name: `ヨミA 化粧水 ${k0}`, caption: withJan(0, '4901700699997') }],
      [k1]: [{ name: 'ヨミB 化粧水 III とてもしっとり', caption: withJan(1, k1) }],
      [k2]: [{ name: '【公式】ヨミC 化粧水 II しっとり 150ml', caption: withJan(2, k2) }],
    };
    const a = await search();
    assert.deepStrictEqual(a.products.map((p) => p.name), ['【公式】ヨミC 化粧水 II しっとり 150ml']);
    // 説明の JAN コードが違う k0 は同じ JAN コードに数えない。型の違う k1 は variant（テスト 175）
    assert.deepStrictEqual(a.counts.janToRakuten, janCounts(3, 2, 1, { variant: 1 }));

    // 最初の楽天の検索が失敗したら、JAN コードでも呼ばない（Yahoo! の商品は今までどおり成分表示なし）
    state.rakutenFails = true;
    shops.requests.length = 0;
    const b = await search();
    assert.strictEqual(janCalls().length, 0);
    assert.deepStrictEqual(b.counts.janToRakuten, janCounts(0, 0, 0));
    assert.deepStrictEqual(b.products, []);
  } finally {
    shops.restore();
    resetSpendCap();
  }
});

test('175. Alternatives, Rakuten by JAN code: why a same-JAN listing is not used, one reason per Yahoo! item (the furthest check any of its listings reached); the reasons add up (alternative-search-improvements.md, third run)', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  // .mts は tsc の対象外なので、パスを変数にして読み込む
  const scriptPath = '../../scripts/eval-alternatives.mts';
  const { formatTable } = await import(scriptPath);
  const withJan = (i: number, jan: string) => `${readableCaption(i)}<br>【JANコード】${jan}`;
  const [n0, n1, n2, n3, n4, n5, n6, n7, n8] = Array.from({ length: 9 }, (_, i) => `49017008000${String(i).padStart(2, '0')}`);
  const state: Parameters<typeof mockShops>[0] = { rakuten: [], yahoo: [] };
  const shops = mockShops(state);
  const search = () => findShopAlternatives({ category: 'toner', avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit: 3, shopCallIntervalMs: 0 });
  const janCalls = () => shops.requests.filter((u) => u.hostname === 'openapi.rakuten.co.jp' && /^[0-9]+$/.test(u.searchParams.get('keyword') ?? '')).map((u) => u.searchParams.get('keyword'));
  // 恒等式：tried = (tried - sameJan) + 5つの理由 + found（1件を1つにだけ数える）
  const assertJanAddsUp = (j: ReturnType<typeof janCounts>, label: string) => {
    const why = j.why.set + j.why.name + j.why.variant + j.why.noCaption + j.why.noList;
    assert.strictEqual(j.tried, j.tried - j.sameJan + why + j.found, `${label}: ${JSON.stringify(j)}`);
  };
  try {
    resetSpendCap();
    // A. セット / 型の違う出品とセットの出品（いちばん先まで進んだ variant に1回だけ） / 括弧と先頭の店名だけが違う名前
    //    （以前は name。テスト 176 の決まりでは、ブランドが同じで飾りを外した語も同じなので使う）
    state.yahoo = [
      { name: 'ヨミS 化粧水', jan: n0 },
      { name: 'ヨミT 化粧水 しっとり', jan: n1 },
      { name: 'ヨミU 化粧水 (医薬部外品)', jan: n2 },
    ];
    state.rakutenByJan = {
      [n0]: [{ name: 'ヨミS 化粧水 3個セット', caption: withJan(0, n0) }],
      // 最後の出品（セット）ではなく、先まで進んだ出品（型の語が違う）の理由
      [n1]: [{ name: 'ヨミT 化粧水 しっとり 無香料', caption: withJan(1, n1) }, { name: 'ヨミT 化粧水 しっとり 2個セット', caption: withJan(1, n1) }],
      [n2]: [{ name: 'ショップX / ヨミU 化粧水', caption: withJan(2, n2) }],
    };
    shops.requests.length = 0;
    const a = await search();
    assert.deepStrictEqual(a.products.map((p) => p.name), ['ショップX / ヨミU 化粧水']);
    assert.deepStrictEqual(janCalls(), [n0, n1, n2]);
    assert.deepStrictEqual(a.counts.janToRakuten, janCounts(3, 3, 1, { set: 1, variant: 1 }));
    assertJanAddsUp(a.counts.janToRakuten, 'A');
    assertCountsAddUp(a.counts, 'A');

    // B. 説明が無い（名前の JAN コードで同じ） / 説明に全成分が無い / 本当に違う名前（楽天の名前にブランドが無い → 今までの比べ方）。
    //    説明の JAN コードが違う出品は、同じ JAN コードに数えない
    state.yahoo = [
      { name: 'ヨミV 化粧水', jan: n3 },
      { name: 'ヨミW 化粧水', jan: n4 },
      { name: 'ヨミX 化粧水', jan: n5 },
    ];
    state.rakutenByJan = {
      [n3]: [{ name: `ヨミV 化粧水 ${n3}` }],
      [n4]: [{ name: 'ヨミW 化粧水', caption: `説明です。<br>【JANコード】${n4}` }],
      [n5]: [{ name: 'ヨミX 化粧水', caption: withJan(5, '4901700899990') }, { name: 'マッタクベツ 化粧水', caption: withJan(5, n5) }],
    };
    const b = await search();
    assert.deepStrictEqual(b.products, []);
    assert.deepStrictEqual(b.counts.janToRakuten, janCounts(3, 3, 0, { noCaption: 1, noList: 1, name: 1 }));
    assertJanAddsUp(b.counts.janToRakuten, 'B');
    assertCountsAddUp(b.counts, 'B');

    // C. 同じ JAN コードの出品が無い・使えた・呼び出しが失敗した（失敗の1回は tried にだけ数え、そこで止める）
    state.yahoo = [
      { name: 'ヨミY 化粧水', jan: n6 },
      { name: 'ヨミZ 化粧水', jan: n7 },
      { name: 'ヨミQ 化粧水', jan: n8 },
    ];
    state.rakutenByJan = { [n6]: [], [n7]: [{ name: 'ヨミZ 化粧水', caption: withJan(7, n7) }], [n8]: null };
    const c = await search();
    assert.deepStrictEqual(c.products.map((p) => p.id), [`shoptext_rakuten_msj:${n7}-0`]);
    assert.deepStrictEqual(c.counts.janToRakuten, janCounts(3, 1, 1));
    assertJanAddsUp(c.counts.janToRakuten, 'C');
    assertCountsAddUp(c.counts, 'C');

    // 評価の表：janSameJan と janFound の間に5つの理由。数だけ（名前・JAN コードは出さない）
    const table: string = formatTable([{ kind: 'toner', subKind: '', avoid: '香料', terms: [], status: 'ok', counts: a.counts }]);
    const [header, , row] = table.split('\n').map((l) => l.split('|').map((s) => s.trim()).slice(1, -1));
    const cell = (column: string) => row[header.indexOf(column)];
    assert.deepStrictEqual(
      ['janTried', 'janSameJan', 'janSet', 'janName', 'janVariant', 'janNoCaption', 'janNoList', 'janFound'].map(cell),
      ['3', '3', '1', '0', '1', '0', '0', '1']
    );
    assert.ok(!header.includes('janNameLoose'));
    assert.strictEqual(header.indexOf('janSet'), header.indexOf('janSameJan') + 1);
    assert.strictEqual(header.indexOf('janFound'), header.indexOf('janNoList') + 1);
    for (const text of ['ヨミ', 'ショップ', n0, n1, n2]) assert.ok(!table.includes(text), text);
  } finally {
    shops.restore();
    resetSpendCap();
  }
});

test('176. Alternatives, Rakuten by JAN code: a same-JAN listing is used when the brand is the same, the kind agrees and most words are shared (word order, line names, shop prefixes and widths do not matter); variants and sets still are not; the paid step keeps the strict name check (alternative-search-improvements.md, fourth run)', async () => {
  const { findShopAlternatives, sameJanListing, variantMarks } = await import('../../src/lib/services/shop-alternatives');
  const { buildBrandIndex } = await import('../../src/lib/services/brand-suggest');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const brands = buildBrandIndex(COSMETICS_DATABASE);
  type Item = Parameters<typeof sameJanListing>[0];
  const item = (shopId: Item['shopId'], name: string, brand?: string): Item => ({ shopId, code: 'c176', name, brands: brand ? [brand] : [], url: 'https://example.com/176', taxIncluded: null });
  const same = (yahooName: string, rakutenName: string, yahooBrand?: string) => sameJanListing(item('yahoo', yahooName, yahooBrand), item('rakuten', rakutenName), brands);
  // 2b で使う出品か（名前が合い、型・版・数の印も同じ。listingMiss の name・variant の確かめ）
  const usable = (yahooName: string, rakutenName: string, yahooBrand?: string) =>
    same(yahooName, rakutenName, yahooBrand) && variantMarks(yahooName) === variantMarks(rakutenName);

  // A. 同じ商品（JAN コードは合っている前提）。今までの「一方がもう一方を含む」では、どれも合わなかった
  const shouldMatch: [string, string, string?][] = [
    // 語順が違う
    ['ミノン 化粧水 うるおいバリア 薬用 しっとり', 'ミノン 薬用 うるおいバリア 化粧水 しっとり 150ml'],
    // 片方にシリーズ・宣伝の語が足してある（語の少ない方の語は全部ある）
    ['キュレル 潤浸保湿 フェイスクリーム', 'キュレル セラミドケア 潤浸保湿 フェイスクリーム 40g'],
    // 先頭の店名（「店名 | 」）と、公式ショップの飾り。ブランドは別の書き方（ハダラボ）でも同じ
    ['肌ラボ 透明潤 薬用美白 化粧水', 'ハダラボ公式ショップ | 肌ラボ 薬用美白 透明潤 化粧水 170ml'],
    // 半角カナ・全角英字と、【】の飾り
    ['ｵﾙﾋﾞｽ ｱｸﾈｸﾘｱ ﾛｰｼｮﾝ ＥＸ', '【ORBIS】オルビス 薬用 アクネクリア ローション EX 180mL'],
    // 容量が片方だけ・語順が違う
    ['無印良品 薬用 ふっくら肌 化粧水 400ml', '無印良品 化粧水 ふっくら肌 薬用'],
    // Yahoo! の名前にブランドが無い：ブランドの欄（一覧のブランド）を使う
    ['潤いベール 薬用 化粧水 しっとり', 'ちふれ 化粧水 潤いベール 薬用 しっとり 180mL', 'ちふれ'],
    // 一覧に無いブランド：楽天の名前がブランドの欄を含む。[送料無料] の飾り
    ['ソラトモリ 森のめぐみ 化粧水', '[送料無料] 森のめぐみ 化粧水 ソラトモリ 120ml', 'ソラトモリ'],
    // 語の少ない方の4語のうち3語（0.75）がある。肌の種類の語は数えない
    ['アベンヌ ターマルケア 薬用 化粧水 うるおい 低刺激', 'アベンヌ 薬用 ターマルケア 化粧水 うるおい ゆらぎ肌 乾燥 200ml'],
    // 片方にだけ会社名（資生堂）。区切りの無い「ハリつやローション」も種類の語で切る
    ['エリクシール ハリつやローション II', 'エリクシール 資生堂 ローション ハリつや II 170mL'],
    // 括弧の宣伝・詰め替え（成分は同じ）
    ['キュレル 潤浸保湿 化粧水 (医薬部外品)', 'キュレル 化粧水 潤浸保湿 つめかえ用 130ml'],
    // 区切り方の違い（保湿は語に数えないので、片方は「潤浸」だけ）
    ['キュレル 潤浸保湿 化粧水', 'キュレル 潤浸 保湿 化粧水 150ml'],
    // 名前に書いた JAN コード・容量は型の数に数えない。SPF の値は「SPF」が無くても同じ
    ['ミノン 薬用 うるおいバリア 化粧水 JAN:4987107616586', 'ミノン 化粧水 うるおいバリア 薬用 150ml'],
    ['アネッサ パーフェクトUV スキンケアミルク SPF50+ PA++++', 'アネッサ パーフェクトUV スキンケアミルク 50+ PA++++ 60mL'],
    // 「赤ちゃんにも使える」は版の語ではない
    ['キュレル 潤浸保湿 フェイスクリーム', 'キュレル 潤浸保湿 フェイスクリーム 赤ちゃんにも使える 40g'],
  ];
  for (const [y, r, b] of shouldMatch) assert.ok(usable(y, r, b), `should match: ${y} / ${r}`);

  // B. 同じ JAN コードでも使わない
  const mustNot: [string, string, string?][] = [
    // 別のブランド・同じ製品の語
    ['ミノン 薬用 うるおいバリア 化粧水', 'キュレル 薬用 うるおいバリア 化粧水'],
    // ブランドの欄と楽天の名前のブランドが違う
    ['潤いベール 薬用 化粧水', 'キュレル 化粧水 潤いベール 薬用', 'ちふれ'],
    // 同じブランド・同じシリーズの別の製品（化粧水と乳液、クリームとジェル、ジェルとミルク）。今までの比べ方では合っていた
    ['キュレル 潤浸保湿 化粧水', 'キュレル 潤浸保湿 乳液 120ml'],
    ['キュレル 潤浸保湿 クリーム', 'キュレル 潤浸保湿 ジェル'],
    ['アネッサ 日焼け止め パーフェクトUV ジェル', 'アネッサ パーフェクトUV 日焼け止め ミルク'],
    // 4語のうち2語だけ（0.5）
    ['アベンヌ ターマルケア 薬用 化粧水 うるおい 低刺激', 'アベンヌ 薬用 ターマルケア 化粧水 さらさら 皮脂 200ml'],
    // 短い名前で、製品の語が違う
    ['無印良品 化粧水 ふっくら肌', '無印良品 化粧水 すべすべ肌'],
    // 短すぎて比べられない（ブランドと種類だけ / 2文字だけ）のに、もう一方には製品の語がある。今までの比べ方では合っていた
    ['キュレル 化粧水', 'キュレル 皮脂トラブルケア 化粧水 150ml'],
    ['オルビス EX 化粧水', 'オルビス 薬用 美白 化粧水 EX'],
    // どちらにもブランドが無い：語だけでは決めず、今までの比べ方（一方がもう一方を含まない）
    ['うるおい 化粧水 森のしずく', '森のしずく 化粧水 うるおい'],
  ];
  for (const [y, r, b] of mustNot) assert.ok(!same(y, r, b), `must not match: ${y} / ${r}`);
  // 見直し（2026-11-17）：どれも直す前は使っていた。片方にだけある語が違いそのもの（上位版・男性用・限定・ミニ・お試し・香り）、
  // 数だけの違い、2文字のブランドが別の語の中にあるだけ
  const otherVersion: [string, string, string?][] = [
    // 上位版（語の中に付いた「プレミアム」）・一覧に無い語が語の中に付いたもの
    ['肌ラボ 極潤 ヒアルロン液', '肌ラボ 極潤プレミアム ヒアルロン液'],
    ['キュレル 潤浸保湿 化粧水', 'キュレル 潤浸保湿エイジングケア 化粧水'],
    // 語の少ない方の語は全部あるが、もう一方が男性用・限定・ミニ
    ['ミノン 化粧水 うるおいバリア', 'ミノン 薬用 うるおいバリア 化粧水 メンズ 限定 ミニ'],
    ['キュレル 潤浸保湿 化粧水', 'キュレル 潤浸保湿 化粧水 メンズ 150ml'],
    ['キュレル 潤浸保湿 フェイスクリーム', 'キュレル 潤浸保湿 フェイスクリーム 数量限定 40g'],
    ['ミノン 薬用 うるおいバリア 化粧水', 'ミノン 薬用 うるおいバリア 化粧水 ミニサイズ 30ml'],
    ['ミノン 薬用 うるおいバリア 化粧水', 'ミノン 薬用 うるおいバリア 化粧水 お試し'],
    // 香りの違い（4語のうち1語だけ違う）
    ['アベンヌ ターマルケア 薬用 化粧水 うるおい ローズ', 'アベンヌ ターマルケア 薬用 化粧水 うるおい ラベンダー'],
    // 数だけの違い・「SPF」の無い SPF の値・SPF50+ と SPF50
    ['ミノン 化粧水 1', 'ミノン 化粧水 2'],
    ['アネッサ パーフェクトUV スキンケアミルク 50+', 'アネッサ パーフェクトUV スキンケアミルク 35'],
    ['アネッサ パーフェクトUV スキンケアミルク SPF50+', 'アネッサ パーフェクトUV スキンケアミルク SPF50'],
    // 「ペア」は「リペア」の中にあるだけ（ブランドが分からないので今までの比べ方。語順が違うので合わない）
    ['ペア アクネ 薬用 クリーム', 'リペア 薬用 アクネ クリーム'],
  ];
  for (const [y, r, b] of otherVersion) assert.ok(!usable(y, r, b), `other version, must not match: ${y} / ${r}`);
  // ブランドが分からないときの今までの比べ方は、一方がもう一方を含めば合う
  assert.ok(same('うるおい 化粧水 森のしずく', 'うるおい 化粧水 森のしずく 200ml'));

  // C. 検索を通して：語順の違う出品は使う。型の違い（II と III、しっとりとさっぱり）とセットは今までどおり使わない。
  //    名前で外れたもの（別のブランド・短すぎる名前）は name に数える
  const withJan = (i: number, jan: string) => `${readableCaption(i)}<br>【JANコード】${jan}`;
  const [p0, p1, p2, p3, p4, p5, q0, q1] = Array.from({ length: 8 }, (_, i) => `49017009000${String(i).padStart(2, '0')}`);
  const state: Parameters<typeof mockShops>[0] = { rakuten: [], yahoo: [] };
  const shops = mockShops(state);
  const added: string[] = [];
  const search = (allowPaidLookups = false) =>
    findShopAlternatives({ category: 'toner', avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit: 3, shopCallIntervalMs: 0, allowPaidLookups });
  try {
    resetSpendCap();
    // （モックの Yahoo! の商品は、名前の最初の語がブランドの欄）
    state.yahoo = [
      { name: 'ミノン 化粧水 うるおいバリア 薬用', jan: p0 },
      { name: 'キュレル 潤浸保湿 化粧水 II', jan: p1 },
      { name: 'ちふれ 化粧水 しっとり 潤いベール', jan: p2 },
    ];
    state.rakutenByJan = {
      [p0]: [{ name: '【公式】ミノン 薬用 うるおいバリア 化粧水 150ml', caption: withJan(0, p0) }],
      [p1]: [{ name: 'キュレル 化粧水 潤浸保湿 III', caption: withJan(1, p1) }],
      [p2]: [{ name: 'ちふれ 潤いベール 化粧水 さっぱり', caption: withJan(2, p2) }],
    };
    const a = await search();
    assert.deepStrictEqual(a.products.map((p) => p.name), ['【公式】ミノン 薬用 うるおいバリア 化粧水 150ml']);
    assert.deepStrictEqual(a.counts.janToRakuten, janCounts(3, 3, 1, { variant: 2 }));
    assertCountsAddUp(a.counts, 'C1');

    state.yahoo = [
      { name: 'オルビス アクネクリア 化粧水 EX', jan: p3 },
      { name: 'ミノン 薬用 化粧水 アミノバリア', jan: p4 },
      { name: 'キュレル 化粧水', jan: p5 },
    ];
    state.rakutenByJan = {
      [p3]: [{ name: '【まとめ買い】オルビス 薬用 アクネクリア 化粧水 EX 2本セット', caption: withJan(3, p3) }],
      [p4]: [{ name: 'キュレル 薬用 化粧水 アミノバリア', caption: withJan(4, p4) }],
      [p5]: [{ name: 'キュレル 皮脂トラブルケア 化粧水 150ml', caption: withJan(5, p5) }],
    };
    const b = await search();
    assert.deepStrictEqual(b.products, []);
    assert.deepStrictEqual(b.counts.janToRakuten, janCounts(3, 3, 0, { set: 1, name: 2 }));
    assertCountsAddUp(b.counts, 'C2');

    // D. 有料の調べもの（3）は今までどおり sameListing：語順だけが違う製品でも使わない（2b の決まりなら合う組）。
    //    名前がそのまま合う製品は使う。楽天に同じ JAN コードの出品は無い
    const reordered = ['ミノン 化粧水 うるおいバリア 薬用', 'ミノン 薬用 うるおいバリア 化粧水'];
    assert.ok(same(reordered[0], reordered[1]));
    state.yahoo = [{ name: reordered[0], jan: q0 }, { name: 'ミノン 化粧水 アミノリペア 薬用', jan: q1 }];
    state.rakutenByJan = { [q0]: [], [q1]: [] };
    const obfList = '水、BG、グリセリン、ペンチレングリコール、クエン酸、ヒアルロン酸Na、パンテノール';
    state.obf = { [q0]: { name: reordered[1], ingredients: obfList }, [q1]: { name: 'ミノン 化粧水 アミノリペア 薬用', ingredients: `${obfList}、ベタイン` } };
    const d = await search(true);
    added.push(`obf_${q0}`, `obf_${q1}`);
    assert.deepStrictEqual(d.products.map((p) => p.id), [`obf_${q1}`]);
    assert.deepStrictEqual([d.counts.paidLookups, d.counts.dropped.noList, d.counts.janToRakuten], [2, 1, janCounts(2, 0, 0)]);
    assertCountsAddUp(d.counts, 'D');
  } finally {
    shops.restore();
    for (const id of added) {
      const at = COSMETICS_DATABASE.findIndex((p) => p.id === id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
    resetSpendCap();
  }
});

test('177. Alternatives, fewer than 3 shown: the reply says how many shop listings were checked, how many full ingredient lists could be read and how many had an avoided or irritating ingredient (counts only), then points to the label input, which comes first in the quick replies; nothing when 3 are shown, the shops were not asked or nothing was checked (alternative-search-improvements.md Path 8)', async () => {
  const { findAlternatives, alternativeRequestFromText, summarizeAlternatives, shopCheckSummary, explainsShortfall, alternativeQuickReplies } = await import(
    '../../src/lib/services/alternatives-service'
  );
  const { getQuickReplyAction } = await import('../../src/components/chat/quick-replies');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const req = alternativeRequestFromText('香料が入っていない化粧水')!;
  const shop = (i: number) => verifiedProduct({ id: `t177_${i}`, brand: `T177ブランド${i}`, name: `T177 化粧水 ${i}号`, category: 'toner' });
  const first = '「香料」を含まない化粧水は、全成分を確認できた商品の中からは見つかりませんでした。';
  const found = (n: number) => `「香料」を含まない化粧水を${n}件見つけました。全成分を確認でき、これらの成分や強い刺激になりやすい成分が入っていない商品だけを表示しています。`;
  const nextStep = '気になる商品があれば、「📝 成分表示を入力する」からパッケージの全成分表示を入力すると、原因候補の成分が入っていないかを確かめられます。';
  const choose = '商品を選ぶときは、パッケージの全成分表示に「香料」が無いかをご確認ください。';
  const tryLittle = '肌に合うかは人によって違います。初めて使うときは少量から試してください。';

  // A. 0件：最初の文の後、「商品を選ぶときは…」の前。避けた・刺激の成分で外れた数は、1件以上のときだけ
  assert.strictEqual(
    summarizeAlternatives(req, [], { checked: 30, readable: 4, rejected: 2, otherKind: 0, unrated: 0, duplicate: 0 }),
    [first, 'お店の商品30件を確かめましたが、全成分表示を読めたのは4件でした。そのうち2件は、避けたい成分か刺激になりやすい成分を含んでいました。', nextStep, choose].join('\n\n')
  );
  assert.strictEqual(
    summarizeAlternatives(req, [], { checked: 12, readable: 0, rejected: 0, otherKind: 0, unrated: 0, duplicate: 0 }),
    [first, 'お店の商品12件を確かめましたが、全成分表示を読めたのは0件でした。', nextStep, choose].join('\n\n')
  );
  // 1件：「…件見つけました。…」の後、「肌に合うかは…」の前
  assert.strictEqual(
    summarizeAlternatives(req, [shop(1)], { checked: 20, readable: 3, rejected: 0, otherKind: 0, unrated: 0, duplicate: 0 }),
    [found(1), 'お店の商品20件を確かめましたが、全成分表示を読めたのは3件でした。', nextStep, tryLittle].join('\n\n')
  );
  // 2件：全部読めたときは「全成分表示を確かめました」
  assert.strictEqual(
    summarizeAlternatives(req, [shop(1), shop(2)], { checked: 5, readable: 5, rejected: 3, otherKind: 0, unrated: 0, duplicate: 0 }),
    [found(2), 'お店の商品5件の全成分表示を確かめました。そのうち3件は、避けたい成分か刺激になりやすい成分を含んでいました。', nextStep, tryLittle].join('\n\n')
  );
  assert.strictEqual(
    summarizeAlternatives(req, [shop(1), shop(2)], { checked: 7, readable: 7, rejected: 0, otherKind: 0, unrated: 0, duplicate: 0 }),
    [found(2), 'お店の商品7件の全成分表示を確かめました。', nextStep, tryLittle].join('\n\n')
  );
  // 書かない：3件そろった・お店に聞かなかった（null・渡さない）・確かめた候補が無い・種類が分からない
  const three = [shop(1), shop(2), shop(3)];
  assert.strictEqual(summarizeAlternatives(req, three, { checked: 30, readable: 4, rejected: 1, otherKind: 0, unrated: 0, duplicate: 0 }), [found(3), tryLittle].join('\n\n'));
  for (const products of [[], [shop(1)], [shop(1), shop(2)]]) {
    const plain = summarizeAlternatives(req, products);
    assert.ok(!plain.includes('お店の商品') && !plain.includes(nextStep), 'No third argument: unchanged');
    assert.strictEqual(summarizeAlternatives(req, products, null), plain);
    assert.strictEqual(summarizeAlternatives(req, products, { checked: 0, readable: 0, rejected: 0, otherKind: 0, unrated: 0, duplicate: 0 }), plain);
  }
  const unknown = { ...req, unknownKind: true };
  assert.strictEqual(summarizeAlternatives(unknown, [], { checked: 30, readable: 4, rejected: 2, otherKind: 0, unrated: 0, duplicate: 0 }), summarizeAlternatives(unknown, []));
  // 数だけ：表示する商品の名前・ブランドは、理由の文に入らない（「…件見つけました」の段落にも無い）
  const two = summarizeAlternatives(req, [shop(1), shop(2)], { checked: 5, readable: 2, rejected: 1, otherKind: 0, unrated: 0, duplicate: 0 });
  for (const text of ['T177', 'ブランド']) assert.ok(!two.includes(text), `The reply contains "${text}"`);

  // B. ボタン：理由を書いたときだけ、成分表示の入力を先に（ほかは今までどおり）。ブラウザは成分表示の入力を開く
  const usual = ['🔍 別のコスメを調べる', '📸 バーコードをスキャンする'];
  const check = { checked: 9, readable: 2, rejected: 1, otherKind: 0, unrated: 0, duplicate: 0 };
  assert.deepStrictEqual(alternativeQuickReplies([], check), ['📝 成分表示を入力する', ...usual]);
  assert.deepStrictEqual(alternativeQuickReplies([shop(1), shop(2)], check), ['📝 成分表示を入力する', ...usual]);
  assert.deepStrictEqual(alternativeQuickReplies(three, check), usual);
  assert.deepStrictEqual(alternativeQuickReplies([shop(1)], null), usual);
  assert.deepStrictEqual(alternativeQuickReplies([], { checked: 0, readable: 0, rejected: 0, otherKind: 0, unrated: 0, duplicate: 0 }), usual);
  assert.deepStrictEqual([explainsShortfall(2, check), explainsShortfall(3, check), explainsShortfall(0, null), explainsShortfall(0, undefined)], [true, false, false, false]);
  assert.strictEqual(getQuickReplyAction('📝 成分表示を入力する').kind, 'label_input');

  // C. findAlternatives：shopCheck はお店の数（ログの shop）から作る。読めない2件・香料1件・強い刺激成分1件・使える2件
  // （香料・精油・アルコールは注意を付けて出すので、強い刺激成分はほかの種類。テスト 235）
  const noList = '説明です。成分はパッケージをご覧ください。';
  const state: Parameters<typeof mockShops>[0] = {
    rakuten: [
      { name: 'ラク177A号 化粧水', caption: noList },
      { name: 'ラク177B号 化粧水', caption: readableCaption(1) },
      { name: 'ラク177C号 化粧水', caption: readableCaption(2, '香料') },
      { name: 'ラク177D号 化粧水', caption: noList },
      { name: 'ラク177E号 化粧水', caption: readableCaption(4, 'メチルイソチアゾリノン') },
      { name: 'ラク177F号 化粧水', caption: readableCaption(5) },
    ],
    yahoo: [],
  };
  const fragrance = findMatchingKnownIngredient('香料')!;
  const allSaved = COSMETICS_DATABASE.map((p) => p.id);
  const added: string[] = [];
  const shops = mockShops(state);
  const originalLog = console.log;
  const logs: string[] = [];
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  const lastShopLog = () => JSON.parse(logs.filter((l) => l.startsWith('[alternatives] ')).at(-1)!.slice('[alternatives] '.length)).shop;
  try {
    resetSpendCap();
    const toner = { avoid: [{ nameJa: '香料' }], known: [fragrance], category: 'toner' as const, excludeIds: allSaved };
    const result = await findAlternatives(toner);
    assert.deepStrictEqual(result.products.map((p) => p.id), ['shoptext_rakuten_ms:1', 'shoptext_rakuten_ms:5']);
    const counts = lastShopLog();
    assert.deepStrictEqual(result.shopCheck, shopCheckSummary(counts));
    assert.deepStrictEqual(result.shopCheck, { checked: counts.checked, readable: counts.checked - counts.dropped.noList, rejected: counts.dropped.suspect + counts.dropped.irritant + counts.dropped.standard, otherKind: counts.otherKindAfterRead, unrated: counts.dropped.unrated, duplicate: counts.dropped.duplicate });
    assert.deepStrictEqual(result.shopCheck, { checked: 6, readable: 4, rejected: 2, otherKind: 0, unrated: 0, duplicate: 0 });
    assert.deepStrictEqual([counts.dropped.suspect, counts.dropped.irritant, counts.dropped.noList], [1, 1, 2]);
    const reply = summarizeAlternatives({ ...req, ...toner }, result.products, result.shopCheck);
    assert.ok(reply.includes('お店の商品6件を確かめましたが、全成分表示を読めたのは4件でした。そのうち2件は、避けたい成分か刺激になりやすい成分を含んでいました。'), reply);
    for (const item of state.rakuten) assert.ok(!reply.includes(item.name.split(' ')[0]), `The reply contains "${item.name}"`);

    // 種類が分からない・種類が無い（お店に聞かない）・保存済みの製品だけで足りた：null
    assert.strictEqual((await findAlternatives({ ...toner, unknownKind: true })).shopCheck, null);
    assert.strictEqual(lastShopLog(), null);
    const noKind = await findAlternatives({ avoid: [{ nameJa: '香料' }], known: [fragrance], excludeIds: allSaved });
    assert.strictEqual(noKind.shopCheck, null);
    assert.strictEqual(lastShopLog(), null);
    for (const i of [1, 2, 3]) {
      const p = shop(i);
      addProductToDynamicCache({ ...p, ingredients: ['水', 'BG', 'グリセリン', ['ヒアルロン酸Na', 'トレハロース', 'セラミドNP'][i - 1]] });
      added.push(p.id);
    }
    const saved = await findAlternatives(toner);
    assert.deepStrictEqual(saved.products.map((p) => p.id).sort(), ['t177_1', 't177_2', 't177_3']);
    assert.strictEqual(saved.shopCheck, null);
    assert.strictEqual(lastShopLog(), null);
    for (const id of added.splice(0)) {
      const at = COSMETICS_DATABASE.findIndex((p) => p.id === id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }

    // お店のキーが無い：お店には聞いた（null ではない）が、確かめた候補は0件なので理由は書かない
    for (const k of ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID']) delete process.env[k];
    const noShops = await findAlternatives(toner);
    assert.deepStrictEqual(noShops.shopCheck, { checked: 0, readable: 0, rejected: 0, otherKind: 0, unrated: 0, duplicate: 0 });
    assert.ok(!summarizeAlternatives({ ...req, ...toner }, noShops.products, noShops.shopCheck).includes('お店の商品'));
    assert.deepStrictEqual(alternativeQuickReplies(noShops.products, noShops.shopCheck), usual);
  } finally {
    console.log = originalLog;
    shops.restore();
    for (const id of added) {
      const at = COSMETICS_DATABASE.findIndex((p) => p.id === id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
    resetSpendCap();
  }
});

test('178. Same product written in katakana and in English (Open Beauty Facts "torriden dive in serum" and the brand site\'s 「ダイブイン セラム」): one alternative, and a registered product excludes its other spelling; same-script names, other brands, short and kanji names are not merged (live check 2026-11-18)', async () => {
  const { isSameProduct, registeredMatcher } = await import('../../src/lib/search/product-identity');
  const { findAlternatives } = await import('../../src/lib/services/alternatives-service');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const p = (id: string, brand: string, name: string) => ({ id, brand, name });

  // A. 同じ製品：片方だけにカタカナがあり、同じブランドで、ブランドを除いた名前の子音が同じ
  type Named = ReturnType<typeof p> & { ingredients?: string[] };
  const same: [Named, Named][] = [
    [p('a', 'torriden', 'torriden dive in serum'), p('b', 'Torriden', 'ダイブイン セラム')],
    [p('a', 'Torriden', 'トリデン ダイブイン セラム'), p('b', 'torriden', 'dive in serum')],
    [p('a', 'Torriden', 'バランスフル CICA セラム'), p('b', 'torriden', 'balanceful cica serum')],
    [p('a', 'Torriden', 'ダイブイン クレンジングフォーム'), p('b', 'torriden', 'dive in cleansing foam')],
    // -tion はシ、p の前の m はン、容量は比べない、ブランドは語ごとに除く（Dr.・soft の中の of）
    [p('a', 'Torriden', 'ダイブイン ローション'), p('b', 'torriden', 'dive in lotion')],
    [p('a', 'Torriden', 'ダイブイン シャンプー'), p('b', 'torriden', 'dive in shampoo')],
    [p('a', 'Torriden', 'ダイブイン セラム'), p('b', 'torriden', 'dive in serum 50ml')],
    [p('a', 'Dr.Althea', 'ダルシア ビタ セラム'), p('b', 'Dr.Althea', 'dr.althea dalsia vita serum')],
    [p('a', 'Beauty of Joseon', 'ソフト セラム'), p('b', 'beauty of joseon', 'soft serum')],
  ];
  // 別の製品・比べない名前
  const different: [Named, Named][] = [
    [p('a', 'Torriden', 'ダイブイン セラム'), p('b', 'torriden', 'balanceful cica serum')],
    [p('a', 'Torriden', 'ダイブイン セラム'), p('b', 'torriden', 'dive in cream')],
    // 別のブランド
    [p('a', 'Torriden', 'ダイブイン セラム'), p('b', 'isntree', 'dive in serum')],
    // 同じ書き方どうし（英字の母音だけ違う）は、今までどおり名前のキーで比べる
    [p('a', 'x', 'hydra serum'), p('b', 'x', 'hydro serum')],
    // 短すぎる名前・漢字のある名前は比べない
    [p('a', 'Torriden', 'セラム'), p('b', 'torriden', 'serum')],
    [p('a', '肌ラボ', '極潤 ヒアルロン液'), p('b', 'hada labo', 'gokujyun hyaluronic lotion')],
    // 英字の名前の中黒は、カタカナとして数えない（同じ書き方どうし）
    [p('a', 'torriden', 'dive・in serum'), p('b', 'torriden', 'dive in cream')],
  ];
  // 母音だけ違う名前（moist と「ミスト」）は、全成分が食い違えば別の製品。全成分が無ければ名前だけで決める
  const moist = { ...p('a', 'Torriden', 'ミスト セラム'), ingredients: ['水', 'BG', 'グリセリン', 'ナイアシンアミド', 'アスコルビン酸', 'トコフェロール'] };
  const mist = { ...p('b', 'torriden', 'moist serum'), ingredients: ['Water', 'Glycerin', 'Ceramide NP', 'Squalane', 'Panthenol', 'Allantoin'] };
  different.push([moist, mist]);
  assert.ok(isSameProduct(p('a', 'Torriden', 'ミスト セラム'), p('b', 'torriden', 'moist serum')));
  // 実際の2件（Open Beauty Facts の英語の全成分と、公式サイトの日本語の全成分。2026-11-18 の本番）は同じ製品
  const obf = { ...p('obf', 'torriden', 'torriden dive in serum'), ingredients: ['Ingredients(50mL & 20mL) Water', 'Butylene Glycol', 'Glycerin', 'Dipropylene Glycol', '1,2-Hexanediol', 'Polyglyceryl-10 Laurate', 'Propanediol', 'Panthenol', 'Carbomer', 'Allantoin', 'Betaine', 'Tromethamine', 'Sodium Hyaluronate', 'Ethylhexylglycerin', 'Hydrolyzed Hyaluron - ic Acid', 'Xanthan Gum', 'Glyceryl Acrylate/Acrylic Acid Copolymer', 'Malachite Extract', 'Pentylene Glycol', 'PVM/MA Copolymer', 'Sodium Acetylated Hyaluronate', 'Sodium Hyaluro - nate Crosspolymer', 'Hydrolyzed Sodium Hyaluronate', 'Cholesterol', 'Madecassic Acid', 'Madecassoside', 'Trehalose', 'Ceramide NP', 'Beta-Glucan', 'Hamamelis Virginiana Leaf Extract', 'Paeonia Suffruticosa Root Extract', 'Portulaca Oleracea Extract', 'Scutellaria Baicalensis Root Extract'] };
  same.push([
    obf,
    { ...p('web', 'Torriden', 'ダイブイン セラム'), ingredients: ['水', 'BG', 'グリセリン', 'DPG', '1,2-ヘキサンジオール', 'エチルヘキシルグリセリン', 'ヒアルロン酸Na', 'ベタイン', '加水分解ヒアルロン酸', 'トロメタミン', 'アラントイン', 'パンテノール', 'カルボマー', 'ラウリン酸ポリグリセリル-10', '孔雀石抽出物', 'プロパンジオール', 'ペンチレングリコール', '(アクリル酸グリセリル/アクリル酸)コポリマー', '(メチルビニルエーテル/マレイン酸)コポリマー', 'ヒアルロン酸クロスポリマーNa', '加水分解ヒアルロン酸Na', 'アセチルヒアルロン酸Na', 'マデカシン酸', 'コレステロール', 'トレハロース', 'スベリヒユエキス', 'セラミドNP', 'キサンタンガム', 'オウゴン根エキス', 'マデカッソシド', 'ボタンエキス', 'β-グルカン', 'ハマメリス葉エキス'] },
  ]);
  // 版の違いを示すだけの語（NEW・リニューアル）は比べない。本番の「NEW ダイブイン セラム」は成分が3つ増えた同じ製品
  same.push([
    obf,
    { ...p('web_new', 'Torriden', 'NEW ダイブイン セラム'), ingredients: ['水', 'BG', 'グリセリン', 'DPG', '1,2-ヘキサンジオール', 'ラウリン酸ポリグリセリル-10', 'プロパンジオール', 'パンテノール', 'カルボマー', '加水分解ヒアルロン酸', 'アラントイン', 'ベタイン', 'トロメタミン', 'ヒアルロン酸Na', 'エチルヘキシルグリセリン', 'キサンタンガム', '(アクリル酸グリセリル/アクリル酸)コポリマー', '孔雀石抽出物', 'ペンチレングリコール', '(メチルビニルエーテル/マレイン酸)コポリマー', 'アセチルヒアルロン酸Na', 'ヒアルロン酸クロスポリマーNa', '加水分解ヒアルロン酸Na', '2,3-ブタンジオール', 'エクトイン', 'ウラルカンゾウエキス', 'セラミドNP', 'コレステロール', 'マデカシン酸', 'マデカッソシド', 'トレハロース', 'ボタンエキス', 'スベリヒユエキス', 'オウゴン根エキス', 'β-グルカン', 'ハマメリス葉エキス'] },
  ]);
  same.push([p('a', 'Torriden', 'NEW ダイブイン セラム'), p('b', 'Torriden', 'ダイブイン セラム')]);
  same.push([p('a', 'Torriden', '【リニューアル】ダイブイン セラム'), p('b', 'torriden', 'dive in serum')]);
  // 語の一部の new は除かない
  different.push([p('a', 'Torriden', 'newtral serum'), p('b', 'Torriden', 'tral serum')]);
  for (const [a, b] of same) {
    assert.ok(isSameProduct(a, b) && isSameProduct(b, a), `${a.name} / ${b.name}`);
    assert.ok(registeredMatcher([a])(b) && registeredMatcher([b])(a), `registered: ${a.name} / ${b.name}`);
  }
  for (const [a, b] of different) {
    assert.ok(!isSameProduct(a, b) && !isSameProduct(b, a), `${a.name} / ${b.name}`);
    assert.ok(!registeredMatcher([a])(b) && !registeredMatcher([b])(a), `registered: ${a.name} / ${b.name}`);
  }

  // B. findAlternatives：保存済みの同じ製品（カタカナと英字）は1件。登録した製品は、もう片方の書き方でも出さない
  const allSaved = COSMETICS_DATABASE.map((x) => x.id);
  const fragrance = findMatchingKnownIngredient('香料')!;
  // 追加した製品は保存済みの製品の先頭に入る。同じ製品の2つを最後に足して、先頭の3件に両方が来るようにする
  const saved = [
    verifiedProduct({ id: 't178_cica', brand: 'Torriden', name: 'バランスフル CICA トナー', category: 'toner', ingredients: ['水', 'BG', 'グリセリン', 'パンテノール'] }),
    verifiedProduct({ id: 't178_solid', brand: 'Torriden', name: 'ソリッドイン セラミド トナー', category: 'toner', ingredients: ['水', 'BG', 'グリセリン', 'セラミドNP'] }),
    verifiedProduct({ id: 't178_kana', brand: 'Torriden', name: 'ダイブイン トナー', category: 'toner', ingredients: ['水', 'BG', 'グリセリン', 'ヒアルロン酸Na'] }),
    verifiedProduct({ id: 't178_latin', brand: 'torriden', name: 'torriden dive in toner', category: 'toner', ingredients: ['Water', 'Butylene Glycol', 'Glycerin', 'Sodium Hyaluronate'] }),
  ];
  try {
    resetSpendCap();
    for (const x of saved) addProductToDynamicCache(x);
    const toner = { avoid: [{ nameJa: '香料' }], known: [fragrance], category: 'toner' as const, excludeIds: allSaved };
    const ids = (await findAlternatives(toner)).products.map((x) => x.id);
    assert.strictEqual(ids.length, 3, ids.join());
    assert.strictEqual(ids.filter((id) => id === 't178_kana' || id === 't178_latin').length, 1, ids.join());
    const registered = saved[2];
    const withRegistered = await findAlternatives({ ...toner, excludeIds: [...allSaved, registered.id], excludeProducts: [registered] });
    assert.ok(!withRegistered.products.some((x) => x.id === 't178_kana' || x.id === 't178_latin'), withRegistered.products.map((x) => x.id).join());
  } finally {
    for (const x of saved) {
      const at = COSMETICS_DATABASE.findIndex((y) => y.id === x.id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
    resetSpendCap();
  }
});

test('179. Alternatives keep the same order whatever order products were saved in; the Open Beauty Facts free-of flags give no head start; fewer active ingredients (retinol) rank first, then fewer 「やや注意」 ingredients (live 2026-11-18: the cica serum dropped out when two other serums were saved, then a retinol serum ranked above serums with only plant extracts)', async () => {
  const { findSafeAlternatives } = await import('../../src/lib/analyzer/alternative-gate');
  const serum = (id: string, brand: string, name: string, ingredients: string[], extra: Partial<Product> = {}) =>
    // verifiedProduct は印を付けるので、印の無い製品（Web のページの製品）にする
    verifiedProduct({ id: `t179_${id}`, brand, name, category: 'serum', ingredients, fragranceFree: undefined, alcoholFree: undefined, ...extra });
  const pool = [
    serum('obf', 't179 torriden', 'torriden dive in serum', ['Water', 'Glycerin', 'Panthenol']),
    // 無香料・アルコールフリーの印（本番では Open Beauty Facts の製品だけにある）。名前の順では最後の製品に付けて、
    // 印で先に並ぶと順が変わるようにする
    serum('cica', 't179 Torriden', 'バランスフル CICA セラム', ['水', 'グリセリン', 'パンテノール'], { fragranceFree: true, alcoholFree: true }),
    serum('unlabel', 't179 unlabel', 'アンレーベル ラボ R エッセンスN', ['水', 'BG', 'グリセリン']),
    // 「やや注意」の成分（DPG・フェノキシエタノール）が2つ
    serum('nov', 't179 NOV', 'ノブ Ⅲ バリアコンセントレイト', ['水', 'DPG', 'フェノキシエタノール']),
    // アクティブ成分（レチノール）が1つ。成分の数を合わせて数えると、上の製品より先に並んでしまう
    serum('retinol', 't179 retinol', 'エッセンス レチノール', ['水', 'グリセリン', 'パルミチン酸レチノール']),
  ];
  const mine = () =>
    findSafeAlternatives([{ nameJa: '香料' }], [], 1000, { category: 'serum' })
      .map((p) => p.id)
      .filter((id) => id.startsWith('t179_'));
  const orders = [pool, [...pool].reverse(), [pool[3], pool[1], pool[4], pool[0], pool[2]]];
  for (const order of orders) {
    // 新しく保存した製品はメモリの一覧の先頭に入る（addProductToDynamicCache と同じ）
    COSMETICS_DATABASE.unshift(...order);
    try {
      // 「やや注意」の成分が無いものを名前の順（印は順位に使わない）、次に「やや注意」が2つの製品、レチノールの製品は最後。
      // 保存した順に関係しない
      assert.deepStrictEqual(
        mine(),
        ['t179_obf', 't179_unlabel', 't179_cica', 't179_nov', 't179_retinol'],
        order.map((p) => p.id).join()
      );
    } finally {
      for (const p of order) {
        const at = COSMETICS_DATABASE.indexOf(p);
        if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
      }
    }
  }
});

test('180. 無香料・アルコールフリーの印 come from the full ingredient list for every source (web pages and shop listings had none, saved records too): fragrance and ethanol in any spelling clear them, phenoxyethanol and ethanolamines do not, and products without a full list get no badge (live 2026-11-18)', async () => {
  const { freeOfFlags } = await import('../../src/lib/analyzer/free-of');
  const { toProduct } = await import('../../src/lib/services/web-research');
  const { addProductToDynamicCache } = await import('../../src/lib/data/cosmetics-db');
  const page = (id: string, ingredients: string[], extra: { activeIngredients?: string[]; isQuasiDrug?: boolean; undisclosedCount?: number } = {}) =>
    toProduct({
      sourceUrl: `https://example.jp/t180/${id}`,
      brand: 't180',
      name: `t180 ${id}`,
      category: 'serum',
      ingredients,
      activeIngredients: extra.activeIngredients ?? [],
      isQuasiDrug: extra.isQuasiDrug ?? false,
      undisclosedCount: extra.undisclosedCount ?? 0,
    });
  const flags = (p: Product) => ({ fragranceFree: p.fragranceFree, alcoholFree: p.alcoholFree });

  // Web のページの製品に印が付く（これまで無かった）
  assert.deepStrictEqual(flags(await page('plain', ['水', 'BG', 'フェノキシエタノール', 'トリエタノールアミン'])), {
    fragranceFree: true,
    alcoholFree: true,
  });
  assert.deepStrictEqual(flags(await page('scented', ['水', 'エタノール', '香料'])), { fragranceFree: false, alcoholFree: false });
  // 別の書き方（英語・変性アルコール）
  assert.deepStrictEqual(flags(await page('inci', ['Water', 'Alcohol Denat.', 'Parfum'])), { fragranceFree: false, alcoholFree: false });
  assert.strictEqual((await page('denat', ['水', '変性アルコール'])).alcoholFree, false);
  // 医薬部外品の有効成分も見る
  assert.strictEqual((await page('quasi', ['水', 'BG'], { activeIngredients: ['香料'], isQuasiDrug: true })).fragranceFree, false);
  // 全成分の無いページ・AI の推定・成分の取れなかった製品には印を付けない
  assert.deepStrictEqual(flags(await page('empty', [])), { fragranceFree: undefined, alcoholFree: undefined });
  const base = verifiedProduct({ id: 't180_base', ingredients: ['水', 'BG'] });
  assert.deepStrictEqual(freeOfFlags({ ...base, isEstimatedFromMarketplaces: true }), { fragranceFree: undefined, alcoholFree: undefined, uvAbsorberFree: undefined });
  assert.deepStrictEqual(freeOfFlags({ ...base, ingredients: ['成分情報はGoogle検索およびオンラインマーケットプレイスより補完'] }), {
    fragranceFree: undefined,
    alcoholFree: undefined,
    uvAbsorberFree: undefined,
  });

  // 成分DBの「香料」「エタノール」の名前・別名はどれも印を外す（照合する前に名前の語で絞っても漏らさない）
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  for (const [id, key] of [['fragrance', 'fragranceFree'], ['ethanol', 'alcoholFree']] as const) {
    const entry = KNOWN_INGREDIENTS.find((i) => i.id === id);
    assert.ok(entry, id);
    for (const name of [entry.nameJa, entry.nameEn, ...entry.aliases]) {
      assert.strictEqual(freeOfFlags({ ...base, ingredients: ['水', name] })[key], false, `${id}: ${name}`);
    }
  }

  // ほかの書き方（部分一致）。高級アルコール・ベンジルアルコール・エタノールアミンはエタノールではない
  for (const name of ['SDアルコール', 'エチルアルコール', '含水エタノール', 'Ethyl Alcohol', 'SD Alcohol 40-B']) {
    assert.strictEqual(freeOfFlags({ ...base, ingredients: ['水', name] }).alcoholFree, false, name);
  }
  for (const name of ['Fragrance (Parfum)', 'ラベンダー香料', 'FLAVOR', 'フレグランス（パルファム）', 'ローズフレグランス', 'ﾊﾟﾙﾌｧﾑ']) {
    assert.strictEqual(freeOfFlags({ ...base, ingredients: ['水', name] }).fragranceFree, false, name);
  }
  for (const name of ['ベンジルアルコール', 'セテアリルアルコール', 'ステアリルアルコール', 'モノエタノールアミン', 'Cetyl Alcohol']) {
    assert.strictEqual(freeOfFlags({ ...base, ingredients: ['水', name] }).alcoholFree, true, name);
  }
  // 「他 n成分」のある表示：含むことは分かるが、含まないとは言えない
  assert.deepStrictEqual(flags(await page('hidden', ['水', 'BG'], { undisclosedCount: 2 })), { fragranceFree: undefined, alcoholFree: undefined });
  assert.deepStrictEqual(flags(await page('hidden_scented', ['水', '香料'], { undisclosedCount: 2 })), {
    fragranceFree: false,
    alcoholFree: undefined,
  });

  // 印を持たずに保存された製品・違う印で保存された製品は、読み込むときに付け直す（全成分が無くなった製品は印を外す）
  const saved = { ...base, id: 't180_saved', name: 't180 saved', ingredients: ['水', '香料'], fragranceFree: undefined, alcoholFree: undefined };
  const wrong = { ...base, id: 't180_wrong', name: 't180 wrong', ingredients: ['水', 'エタノール'], fragranceFree: true, alcoholFree: true };
  const estimated = { ...base, id: 't180_estimated', name: 't180 estimated', isEstimatedFromMarketplaces: true, fragranceFree: true, alcoholFree: true };
  try {
    assert.deepStrictEqual(flags(addProductToDynamicCache(estimated)), { fragranceFree: undefined, alcoholFree: undefined });
    assert.deepStrictEqual(flags(addProductToDynamicCache(saved)), { fragranceFree: false, alcoholFree: true });
    assert.deepStrictEqual(flags(addProductToDynamicCache(wrong)), { fragranceFree: true, alcoholFree: false });
    assert.strictEqual(COSMETICS_DATABASE.find((p) => p.id === 't180_saved')?.fragranceFree, false);
  } finally {
    for (const id of ['t180_saved', 't180_wrong', 't180_estimated']) {
      const at = COSMETICS_DATABASE.findIndex((p) => p.id === id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
  }
});

test('181. Same product with and without the 「販売名：」 label (live 2026-11-19: naturie-net.jp writes 「ハトムギ化粧水（販売名：ナチュリエ スキンコンディショナー R）」, imju.jp 「ハトムギ化粧水（ナチュリエ スキンコンディショナーR）」): one alternative, and a registered product excludes the other; other products of the line stay separate', async () => {
  const { isSameProduct, registeredMatcher } = await import('../../src/lib/search/product-identity');
  const { findAlternatives } = await import('../../src/lib/services/alternatives-service');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const p = (id: string, name: string, brand = 'ナチュリエ') => ({ id, brand, name });
  const imju = p('a', 'ナチュリエ ハトムギ化粧水（ナチュリエ スキンコンディショナーR）');
  const same = [
    p('b', 'ナチュリエ ハトムギ化粧水（販売名：ナチュリエ スキンコンディショナー R）'),
    p('c', 'ナチュリエ ハトムギ化粧水（販売名:ナチュリエ スキンコンディショナーR）'),
    p('d', 'ナチュリエ ハトムギ化粧水 販売名 ナチュリエ スキンコンディショナーR'),
  ];
  for (const b of same) {
    assert.ok(isSameProduct(imju, b) && isSameProduct(b, imju), b.name);
    assert.ok(registeredMatcher([imju])(b) && registeredMatcher([b])(imju), `registered: ${b.name}`);
  }
  const different = [
    p('e', 'ナチュリエ ハトムギ保湿ジェル（販売名：ナチュリエ スキンコンディショナージェル）'),
    p('f', 'ナチュリエ ハトムギ化粧水（販売名：ナチュリエ スキンコンディショナーR）', 'ちふれ'),
  ];
  for (const b of different) {
    assert.ok(!isSameProduct(imju, b) && !registeredMatcher([imju])(b), `${b.brand} ${b.name}`);
  }

  // findAlternatives：保存済みの2件（同じ全成分）は1件。登録した製品は、もう片方の書き方でも出さない
  const allSaved = COSMETICS_DATABASE.map((x) => x.id);
  const fragrance = findMatchingKnownIngredient('香料')!;
  const ingredients = ['水', 'DPG', 'BG', 'グリセリン', 'ハトムギ種子エキス'];
  const saved = [
    verifiedProduct({ id: 't181_other1', brand: 'ナチュリエ', name: 'ナチュリエ ハトムギ化粧水 ミルク', category: 'toner', ingredients: ['水', 'BG', 'グリセリン', 'スクワラン'] }),
    verifiedProduct({ id: 't181_other2', brand: 'ちふれ', name: 'ちふれ 化粧水 しっとり', category: 'toner', ingredients: ['水', 'BG', 'グリセリン'] }),
    verifiedProduct({ id: 't181_imju', brand: 'ナチュリエ', name: imju.name, category: 'toner', ingredients }),
    verifiedProduct({ id: 't181_official', brand: 'ナチュリエ', name: same[0].name, category: 'toner', ingredients }),
  ];
  try {
    resetSpendCap();
    for (const x of saved) addProductToDynamicCache(x);
    const toner = { avoid: [{ nameJa: '香料' }], known: [fragrance], category: 'toner' as const, excludeIds: allSaved };
    // 4件まで出す（3件だと、同じ製品の2件目が上限で切られ、まとめなくても1件に見える）。保存した4件のうち3件
    const ids = (await findAlternatives(toner, 4)).products.map((x) => x.id);
    assert.strictEqual(ids.length, 3, ids.join());
    assert.strictEqual(ids.filter((id) => id === 't181_imju' || id === 't181_official').length, 1, ids.join());
    const registered = saved[2];
    const withRegistered = await findAlternatives({ ...toner, excludeIds: [...allSaved, registered.id], excludeProducts: [registered] });
    assert.ok(!withRegistered.products.some((x) => x.id === 't181_imju' || x.id === 't181_official'), withRegistered.products.map((x) => x.id).join());
  } finally {
    for (const x of saved) {
      const at = COSMETICS_DATABASE.findIndex((y) => y.id === x.id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
    resetSpendCap();
  }
});

test('182. Set listings (「6個セット」, 「×3本」, まとめ買い) saved from shop pages are not alternatives, as for shop listings (a sheet-mask box counted by bags is still one item); a leading 株式会社 in the brand does not stop the same product matching (live 2026-11-19: m-kirei.com 「株式会社ちふれ化粧品 / ちふれ 保湿化粧水 とてもしっとりタイプ 6個セット …」 shown next to the official record)', async () => {
  const { isSameProduct, registeredMatcher } = await import('../../src/lib/search/product-identity');
  const { findSafeAlternatives } = await import('../../src/lib/analyzer/alternative-gate');
  const { findAlternatives } = await import('../../src/lib/services/alternatives-service');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');

  // A. ブランドの前の会社の種類は比べない
  const official = { id: 'official', brand: 'ちふれ・CHIFURE', name: '保湿化粧水 とてもしっとりタイプ' };
  for (const brand of ['株式会社ちふれ化粧品', '株式会社 ちふれ化粧品', '(株)ちふれ化粧品', '㈱ちふれ化粧品', '有限会社ちふれ']) {
    const shop = { id: 'shop', brand, name: 'ちふれ 保湿化粧水 とてもしっとりタイプ' };
    assert.ok(isSameProduct(shop, official) && isSameProduct(official, shop), brand);
    assert.ok(registeredMatcher([shop])(official) && registeredMatcher([official])(shop), `registered: ${brand}`);
  }
  // 会社の種類だけが同じ、別のブランド。1文字の「有」はブランドの一部
  assert.ok(!isSameProduct({ id: 'a', brand: '株式会社ちふれ化粧品', name: '保湿化粧水' }, { id: 'b', brand: '株式会社コーセー', name: '保湿化粧水' }));
  // （「有」を前から外すと「有田焼」が「田焼」と同じブランドになる）
  assert.ok(!isSameProduct({ id: 'a', brand: '有田焼', name: '保湿化粧水' }, { id: 'b', brand: '田焼', name: '保湿化粧水' }));

  // B. 保存したセット・まとめ売りは勧めない（1個の製品は勧める）
  const allSaved = COSMETICS_DATABASE.map((x) => x.id);
  const fragrance = findMatchingKnownIngredient('香料')!;
  const toner = (id: string, brand: string, name: string, extra: string) =>
    verifiedProduct({ id, brand, name, category: 'toner', ingredients: ['水', 'BG', 'グリセリン', extra] });
  const saved = [
    toner('t182_official', 'ちふれ・CHIFURE', '保湿化粧水 とてもしっとりタイプ', 'ヒアルロン酸Na'),
    toner('t182_single', 'ちふれ', 'ちふれ 化粧水 さっぱりタイプ', 'トレハロース'),
    toner('t182_single2', 'ちふれ', 'ちふれ 化粧水 ノーマルタイプ', 'セラミドNP'),
    toner('t182_set', '株式会社ちふれ化粧品', 'ちふれ 保湿化粧水 とてもしっとりタイプ 6個セット うるおい 保湿 乾燥 ノンアルコール 無香料 無着色 chifure 正規品 ギフト可', 'ヒアルロン酸Na'),
    toner('t182_times', 'ちふれ', 'ちふれ 美白化粧水 W ×3本', 'アルブチン'),
    toner('t182_bulk', 'ちふれ', 'ちふれ アクネケア 化粧水 まとめ買い', 'グリチルリチン酸2K'),
  ];
  const sheetMasks = [
    verifiedProduct({ id: 't182_sheet_box', brand: 'ルルルン', name: 'ルルルン シートマスク 1枚×5袋', category: 'mask', ingredients: ['水', 'BG', 'グリセリン', 'パンテノール'] }),
    verifiedProduct({ id: 't182_sheet_set', brand: 'ルルルン', name: 'ルルルン シートマスク 7枚入り×3袋', category: 'mask', ingredients: ['水', 'BG', 'グリセリン', 'セラミドNP'] }),
  ];
  try {
    resetSpendCap();
    for (const x of [...saved, ...sheetMasks]) addProductToDynamicCache(x);
    // 保存した製品だけを、上限より多く見る（セットが上限で切られて見えないだけにならないように。
    // findAlternatives は3件に足りないとお店・Web に問い合わせるので使わない）
    const avoid = [{ nameJa: '香料' }];
    const ids = findSafeAlternatives(avoid, allSaved, 6, { category: 'toner' }).map((x) => x.id);
    assert.deepStrictEqual([...ids].sort(), ['t182_official', 't182_single', 't182_single2'], ids.join());

    const sheetIds = findSafeAlternatives(avoid, allSaved, 6, { category: 'mask', subKind: 'sheet' }).map((x) => x.id);
    assert.ok(sheetIds.includes('t182_sheet_box'), sheetIds.join());
    assert.ok(!sheetIds.includes('t182_sheet_set'), sheetIds.join());

    // findAlternatives でも、セットの製品は出ない（保存した3件で足りる）
    const shown = (await findAlternatives({ avoid, known: [fragrance], category: 'toner', excludeIds: allSaved })).products.map((x) => x.id);
    assert.deepStrictEqual([...shown].sort(), ['t182_official', 't182_single', 't182_single2'], shown.join());
  } finally {
    for (const x of [...saved, ...sheetMasks]) {
      const at = COSMETICS_DATABASE.findIndex((y) => y.id === x.id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
    resetSpendCap();
  }
});

test('183. Set check reads the whole listing name, 【】 included (「【まとめ買い】」「【2個セット】」 are sets: the shown price and sales page are for several), while notes on a single item (「【サンプル付き】」「おまけ付き」「【まとめ買いでポイント5倍】」) are not; one rule for prices, shop listings and saved alternatives', async () => {
  const { notSingleItem } = await import('../../src/lib/search/listing-name');
  const { findSafeAlternatives } = await import('../../src/lib/analyzer/alternative-gate');
  for (const name of [
    '【まとめ買い】ちふれ 化粧水',
    '【2個セット】ちふれ 化粧水',
    '［3本セット］ちふれ 化粧水',
    '【中古】ちふれ 化粧水',
    '【ふるさと納税】花王 キュレル 潤浸保湿 乳液 120ml',
    'ちふれ 化粧水 まとめ買い',
    'ちふれ 化粧水 サンプル',
    '【サンプル付き】ちふれ 化粧水 2個セット',
    'ちふれ 化粧水 まとめ買いでお得 12本',
    '【まとめ買い対象】ちふれ 化粧水',
  ]) {
    assert.ok(notSingleItem(name, false), name);
  }
  for (const name of [
    'ちふれ 化粧水',
    '【送料無料】ちふれ 化粧水 180ml',
    '【公式】ちふれ 化粧水',
    '【サンプル付き】ちふれ 化粧水',
    '【試供品付】ちふれ 化粧水',
    'ちふれ 化粧水 おまけ付き',
    '【まとめ買いでポイント5倍】ちふれ 化粧水',
    '【まとめ買い割対象】ちふれ 化粧水',
    'ちふれ 化粧水 [01]',
    '【福袋対象外】ちふれ 化粧水',
    '【2個以上で送料無料】ちふれ 化粧水',
    '【3個までメール便】ちふれ 化粧水',
    '【セット割】ちふれ 化粧水',
    'ちふれ 化粧水 サンプル2包付き',
  ]) {
    assert.ok(!notSingleItem(name, false), name);
  }
  // シートマスク：袋で数えた1箱は1個、【】の中の詰め合わせ・まとめ買いは1個ではない
  assert.ok(!notSingleItem('【公式】ルルルン シートマスク 1枚×5袋', true));
  assert.ok(notSingleItem('【まとめ買い】ルルルン シートマスク 7枚入り', true));
  assert.ok(notSingleItem('【3種セット】ルルルン シートマスク 7枚入り', true));
  assert.ok(!notSingleItem('【2セット購入で10%OFF】ルルルン シートマスク 7枚入り', true));
  assert.ok(!notSingleItem('【選べるおまけ付き】ルルルン シートマスク 7枚入り', true));

  // 保存した製品の代わりの商品でも同じ
  const allSaved = COSMETICS_DATABASE.map((x) => x.id);
  const saved = [
    verifiedProduct({ id: 't183_single', brand: 'ちふれ', name: '【サンプル付き】ちふれ 化粧水 しっとり', category: 'toner', ingredients: ['水', 'BG', 'グリセリン', 'トレハロース'] }),
    verifiedProduct({ id: 't183_bulk', brand: 'ちふれ', name: '【まとめ買い】ちふれ アクネケア 化粧水', category: 'toner', ingredients: ['水', 'BG', 'グリセリン', 'グリチルリチン酸2K'] }),
  ];
  try {
    for (const x of saved) addProductToDynamicCache(x);
    const ids = findSafeAlternatives([{ nameJa: '香料' }], allSaved, 6, { category: 'toner' }).map((x) => x.id);
    assert.deepStrictEqual(ids, ['t183_single'], ids.join());
  } finally {
    for (const x of saved) {
      const at = COSMETICS_DATABASE.findIndex((y) => y.id === x.id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
  }

  // お店の候補でも同じ（【まとめ買い】の出品は確かめる前に外す。【サンプル付き】は1個として確かめる）
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const caption = (extra: string) => `説明です。<br>【全成分】<br>水、BG、グリセリン、ベタイン、スクワラン、ペンチレングリコール、${extra}、フェノキシエタノール<br>【使用方法】適量`;
  const listings = [
    ['【まとめ買い】カタチA 化粧水', 'セラミドNP'],
    ['【サンプル付き】カタチB 化粧水', 'ヒアルロン酸Na'],
    ['カタチC 化粧水', 'トレハロース'],
  ];
  const SHOP_ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID', 'RAKUTEN_AFFILIATE_ID'];
  const savedEnv = Object.fromEntries(SHOP_ENV.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === 'openapi.rakuten.co.jp') {
      return Response.json({ items: listings.map(([itemName, extra], i) => ({ itemName, itemCode: `t183:${i}`, itemUrl: `https://item.rakuten.co.jp/t183/${i}/`, availability: 1, itemCaption: caption(extra) })) });
    }
    if (url.hostname === 'shopping.yahooapis.jp') return Response.json({ hits: [] });
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;
  try {
    process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
    process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
    process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
    delete process.env.RAKUTEN_AFFILIATE_ID;
    resetSpendCap();
    const shop = await findShopAlternatives({ category: 'toner', avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit: 3, allowPaidLookups: false });
    assert.deepStrictEqual(shop.products.map((p) => p.id), ['shoptext_rakuten_t183:1', 'shoptext_rakuten_t183:2']);
    assert.strictEqual(shop.counts.dropped.notSingle, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetSpendCap();
  }
});

test('184. Bottle and refill (and sizes) are versions of one product: each price offer says which (本体 180mL, 詰替用 150mL), the cheaper refills no longer take every slot, the reply names the cheapest of each version, a 本体+詰替 bundle is not one item; shop-listing prices carry the version too (live 2026-11-19: ちふれ 保湿化粧水 とてもしっとりタイプ showed only 150mL refills)', async () => {
  const { listingVariant, variantLabel, shopPriceVariantLabel, notSingleItem } = await import('../../src/lib/search/listing-name');
  const { researchPrices, summarizePriceResult } = await import('../../src/lib/services/price-service');

  // A. 商品名から（本番の楽天・Yahoo! の商品名）
  const names: [string, boolean, string | undefined][] = [
    ['ちふれ 保湿化粧水 とてもしっとりタイプ 詰替用(150ml)【ちふれ】[無香料 無着色 ノンアルコール]', true, '150mL'],
    ['「ポイント15倍 11月20〜21日」ちふれ 保湿化粧水 とてもしっとりタイプ 詰替え/とてもしっとり/無香料 150mL 化粧水 アットコスメ _26Nov', true, '150mL'],
    ['ちふれ 保湿化粧水 とてもしっとりタイプ 詰め替え用 CHIFURE 150ml | 化粧水 詰替 保湿 高保湿 スキンケア 無香料', true, '150mL'],
    ['ちふれ化粧品　保湿化粧水 とてもしっとりタイプ 180mL', false, '180mL'],
    ['ちふれ　保湿化粧水　とてもしっとりタイプ　【180mL】(ちふれ)', false, '180mL'],
    ['キュレル 潤浸保湿 泡洗顔料 つめかえ用 130ml', true, '130mL'],
    ['エリクシール リフトモイスト レフィル 50g', true, '50g'],
    ['ちふれ 化粧水 詰替用（本体別売り）', true, undefined],
    // 容量が2つ書かれていれば分からない
    ['ちふれ 化粧水 180ml 詰替150ml', true, undefined],
    ['ちふれ 口紅 549', false, undefined],
    // 数字の区切りの「,」、リットル、「30gx2」
    ['ヘアシャンプー 1,000mL', false, '1000mL'],
    ['ボディソープ 本体 1L', false, '1L'],
    ['フェイスパウダー 30gx2', false, '30g'],
    // 本体の名前で詰替用に触れるだけなら本体。「つけ替え」も詰替用
    ['ちふれ 化粧水 本体 180mL (詰替用は別売り)', false, '180mL'],
    ['詰め替え可能ボトル 300ml', false, '300mL'],
    ['ちふれ 化粧水 詰替対応 本体 180mL', false, '180mL'],
    ['ちふれ 化粧水 つけ替え用 150ml', true, '150mL'],
  ];
  for (const [name, refill, size] of names) {
    assert.deepStrictEqual(listingVariant(name), size ? { refill, size } : { refill }, name);
  }
  assert.strictEqual(variantLabel({ refill: false, size: '180mL' }), '本体 180mL');
  assert.strictEqual(variantLabel({ refill: true }), '詰替用');
  // お店の商品1つの価格の横には、詰替用か容量が分かるときだけ
  assert.strictEqual(shopPriceVariantLabel({ refill: false, size: '180mL' }), '本体 180mL');
  assert.strictEqual(shopPriceVariantLabel({ refill: true, size: '150mL' }), '詰替用 150mL');
  assert.strictEqual(shopPriceVariantLabel({ refill: false }), undefined);
  assert.strictEqual(shopPriceVariantLabel(undefined), undefined);
  // 本体と詰替用を一緒に売るものは1個ではない。「本体別売り」の詰替用は1個
  for (const name of ['ちふれ 化粧水 本体+詰替用', 'ちふれ 化粧水 本体＋つめかえ用', 'ちふれ 化粧水 詰替用&本体', 'ちふれ 化粧水 本体と詰め替え用']) {
    assert.ok(notSingleItem(name, false), name);
  }
  assert.ok(!notSingleItem('ちふれ 化粧水 詰替用（本体別売り）', false));

  // B. 価格：本体と詰替用を両方出す
  const q = 'ちふれ 保湿化粧水 とてもしっとりタイプ';
  const rakuten = (shop: string, name: string, price: number, i: number) => ({ itemName: `${q} ${name}`, itemPrice: price, itemUrl: `https://item.rakuten.co.jp/${shop}/t184-${i}/`, shopName: shop, taxFlag: 0, availability: 1 });
  const yahoo = (shop: string, name: string, price: number, i: number) => ({ name: `${q} ${name}`, price, url: `https://store.shopping.yahoo.co.jp/${shop}/t184-${i}.html`, inStock: true, condition: 'new', seller: { name: shop }, brand: { name: 'ちふれ' }, priceLabel: { taxable: true } });
  const both = {
    rakuten: [
      rakuten('rakuten24', '詰替用(150ml)', 638, 1),
      rakuten('cosme', '詰替え 150mL', 638, 2),
      rakuten('matsukiyo', '180mL', 770, 3),
      rakuten('cosme', '本体', 770, 4),
      rakuten('drug', '本体+詰替用', 1300, 5),
      // 本体の楽天の3件目（同じ種類の同じモールは2件まで）
      rakuten('shop3', '180mL', 760, 6),
    ],
    yahoo: [yahoo('cosmey', '詰替え 150mL', 638, 1), yahoo('beisia', '詰め替え用 150ml', 640, 2), yahoo('kojima', '180mL', 770, 3), yahoo('kokumin', '【180mL】', 772, 4)],
  };
  let current: { rakuten: unknown[]; yahoo: unknown[] } = both;
  const SHOP_ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'RAKUTEN_AFFILIATE_ID', 'YAHOO_CLIENT_ID', 'YAHOO_AFFILIATE_LINK_TEMPLATE'];
  const savedEnv = Object.fromEntries(SHOP_ENV.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === 'openapi.rakuten.co.jp') return Response.json({ items: current.rakuten });
    if (url.hostname === 'shopping.yahooapis.jp') return Response.json({ hits: current.yahoo });
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;
  try {
    for (const k of ['RAKUTEN_AFFILIATE_ID', 'YAHOO_AFFILIATE_LINK_TEMPLATE']) delete process.env[k];
    process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
    process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
    process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
    const shown = (r: Awaited<ReturnType<typeof researchPrices>>) => r.offers.map((o) => [o.shop, o.priceYen, o.variant ? variantLabel(o.variant) : null]);

    const result = await researchPrices(q);
    // 本体が先、種類ごとに安い順。容量の無い「本体」は、本体の容量（180mL）。セットは出ない。
    // 本体の楽天は2件まで（cosme の本体は、楽天の3件目なので出ない）
    assert.deepStrictEqual(shown(result), [
      ['shop3', 760, '本体 180mL'],
      ['matsukiyo', 770, '本体 180mL'],
      ['kojima', 770, '本体 180mL'],
      ['楽天24', 638, '詰替用 150mL'],
      ['cosme', 638, '詰替用 150mL'],
      ['cosmey', 638, '詰替用 150mL'],
    ]);
    const reply = summarizePriceResult(result);
    assert.ok(reply.includes('最も安いのは、本体 180mLは楽天市場のshop3の760円（税込）、詰替用 150mLは楽天市場の楽天24の638円（税込）です。'), reply);

    // C. 本体だけ（容量も1つ）なら、種類は書かない（今までどおり）
    current = { rakuten: [rakuten('matsukiyo', '180mL', 770, 3)], yahoo: [yahoo('kojima', '180mL', 780, 3)] };
    const bottles = await researchPrices(q);
    assert.deepStrictEqual(shown(bottles), [['matsukiyo', 770, null], ['kojima', 780, null]]);
    assert.ok(summarizePriceResult(bottles).includes('が最も安く、770円（税込）です。'), summarizePriceResult(bottles));

    // E. 詰替用の容量違いが本体より多くても、本体は残す（種類は3つまで）
    current = {
      rakuten: [
        rakuten('a', '詰替用 150ml', 600, 11), rakuten('b', '詰替用 150ml', 610, 12), rakuten('c', '詰替用 120ml', 500, 13),
        rakuten('d', '詰替用 120ml', 510, 14), rakuten('e', '詰替用 200ml', 800, 15), rakuten('f', '詰替用 200ml', 810, 16),
        rakuten('g', '詰替用 150ml', 620, 17), rakuten('h', '180mL', 770, 18),
      ],
      yahoo: [],
    };
    const fewBottles = await researchPrices(q);
    const labels = [...new Set(fewBottles.offers.map((o) => variantLabel(o.variant!)))];
    assert.deepStrictEqual(labels, ['本体 180mL', '詰替用 120mL', '詰替用 150mL'], labels.join());

    // D. 詰替用だけなら書く
    current = { rakuten: [rakuten('rakuten24', '詰替用(150ml)', 638, 1)], yahoo: [] };
    const refills = await researchPrices(q);
    assert.deepStrictEqual(shown(refills), [['楽天24', 638, '詰替用 150mL']]);
    assert.ok(summarizePriceResult(refills).includes('638円（税込・詰替用 150mL）です。'), summarizePriceResult(refills));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('185. Alternatives name what was asked for, not the top-level kind: the reply and the web search say クレンジング, ボディソープ, 乳液 (were 洗顔料 and クリーム), the web search adds the shop form word (オイル); when no shown product has the asked-for form, the reply says other forms are shown (forms still only rank) (live 2026-11-20: a cleansing-oil request answered 「洗顔料を2件」 with two gels)', async () => {
  const { alternativeRequestFromText, buildAlternativeQuery, summarizeAlternatives } = await import('../../src/lib/services/alternatives-service');
  const { kindLabel } = await import('../../src/lib/analyzer/product-category');
  const req = (text: string) => alternativeRequestFromText(text)!;
  const product = (name: string, category: Product['category']) => verifiedProduct({ id: `t185_${name}`, name, category });

  // 名前：下位の種類があればその名前、無ければ種類の名前
  assert.strictEqual(kindLabel('cleanser', 'makeup_remover'), 'クレンジング');
  assert.strictEqual(kindLabel('cleanser', 'body_wash'), 'ボディソープ');
  assert.strictEqual(kindLabel('cleanser', undefined), '洗顔料');
  assert.strictEqual(kindLabel('cream', 'milk'), '乳液');
  assert.strictEqual(kindLabel('cream', 'face_cream'), 'クリーム');
  assert.strictEqual(kindLabel('toner', undefined), '化粧水');

  // Web の検索語
  assert.strictEqual(buildAlternativeQuery(req('香料が入っていないクレンジングオイルを探して')), '敏感肌 クレンジング オイル 無香料 全成分');
  assert.strictEqual(buildAlternativeQuery(req('香料が入っていないボディソープを探して')), '敏感肌 ボディソープ 無香料 全成分');
  assert.strictEqual(buildAlternativeQuery(req('香料が入っていない洗顔料を探して')), '敏感肌 洗顔料 無香料 全成分');
  assert.strictEqual(buildAlternativeQuery(req('香料が入っていない乳液を探して')), '敏感肌 乳液 無香料 全成分');
  // Web の検索語はお店の検索と同じ語（「顔用日焼け止め」のように狭めない）。返答は頼まれた物の名前
  const face = req('香料が入っていない顔用の日焼け止めを探して');
  assert.strictEqual(buildAlternativeQuery(face), '敏感肌 日焼け止め 無香料 全成分');
  assert.ok(summarizeAlternatives(face, [product('やさしい UVミルク', 'sunscreen')]).startsWith('「香料」を含まない顔用日焼け止めを'));
  assert.strictEqual(buildAlternativeQuery(req('香料が入っていないボディ用の日焼け止めを探して')), '敏感肌 日焼け止め ボディ 無香料 全成分');

  // 返答：探している物の名前。頼まれた形が無ければ、ほかの形を出していると言う
  const oilReq = req('香料が入っていないクレンジングオイルを探して');
  const gel = product('エムディア クレンジング スピーディークレンジングジェル 130g', 'cleanser');
  const oil = product('マイルド クレンジングオイル', 'cleanser');
  const gelsOnly = summarizeAlternatives(oilReq, [gel]);
  assert.ok(gelsOnly.startsWith('「香料」を含まないクレンジングを1件見つけました。'), gelsOnly);
  assert.ok(gelsOnly.includes('オイルタイプは見つからなかったため、ほかのタイプのクレンジングを表示しています。'), gelsOnly);
  assert.ok(!summarizeAlternatives(oilReq, [gel, oil]).includes('タイプは見つからなかった'));
  // 形を頼んでいない・名前が形を言う（乳液）ときは言わない
  assert.ok(!summarizeAlternatives(req('香料が入っていないクレンジングを探して'), [gel]).includes('タイプは見つからなかった'));
  const milkReply = summarizeAlternatives(req('香料が入っていない乳液を探して'), [product('しっとり 保湿クリーム', 'cream')]);
  assert.ok(milkReply.startsWith('「香料」を含まない乳液を1件見つけました。') && !milkReply.includes('タイプは見つからなかった'), milkReply);
  // 名前が言う形と頼まれた形が違えば言う（「ジェル乳液」を頼んで、ジェルの乳液が無い）
  const gelMilk = summarizeAlternatives(req('香料が入っていないジェル乳液を探して'), [product('しっとり 乳液', 'cream')]);
  assert.ok(gelMilk.includes('ジェルタイプは見つからなかったため、ほかのタイプの乳液を表示しています。'), gelMilk);
  assert.ok(summarizeAlternatives(req('香料が入っていないボディソープを探して'), [product('やさしい ボディソープ', 'cleanser')]).startsWith('「香料」を含まないボディソープを'));
});

test('186. A two-letter katakana brand only counts when it stands alone in a word: 「ダヴ」 (key ダブ) is not in 「ダブル洗顔不要」 or 「ダブルリペア」, 「ペア」 not in 「リペア」, 「SHIRO」 not in 「シロップ」; a listing with no listed brand takes a leading 「〇〇化粧品」 maker; 「＼P10倍／」 sale banners are not part of the name (live 2026-11-21: a ベルマン化粧品 cleansing gel was shown as ダヴ)', async () => {
  const { SEED_INDEX, buildBrandIndex, textHasBrand } = await import('../../src/lib/services/brand-suggest');
  const { brandOf } = await import('../../src/lib/services/shop-alternatives');
  const { displayListingName, makerInListingName, withoutListingNoise } = await import('../../src/lib/search/listing-name');
  const { COSMETICS_DATABASE } = await import('../../src/lib/data/cosmetics-db');
  const brand = (name: string) => SEED_INDEX.find((b) => b.entry.name === name)!;
  const listing = '＼P10倍／【正規取扱品】ベルマン化粧品 ノンルースクイッククレンジング メイク落とし ゲル化粧品 無添加 無鉱物油 無香料 ノンパラベン オーガニック 保存料不使用 ダブル洗顔不要 ジェル ポンプ 化粧落とし 洗顔料';

  // カタカナ2文字のキーは、前後がカタカナでないときだけ
  const cases: [string, string, boolean][] = [
    [listing, 'ダヴ', false],
    ['ラ ロッシュ ポゼ トレリアン ダブルリペア フェイスモイスチャライザー', 'ダヴ', false],
    ['リペア 薬用 アクネ クリーム', 'ペア', false],
    ['ハチミツシロップ 美容液', 'SHIRO', false],
    ['ダヴ ボディウォッシュ', 'ダヴ', true],
    ['ダヴ(Dove) ボディウォッシュ', 'ダヴ', true],
    ['Dove ボディウォッシュ', 'ダヴ', true],
    ['ユニリーバ ダヴ', 'ダヴ', true],
    ['ペア アクネクリーム', 'ペア', true],
    ['ノブ ACアクティブ', 'ノブ', true],
    // ひらがな・かっこ・ハイフンは区切り（searchKey はひらがなをカタカナにし、かっこを消すので、続いたことにしない）
    ['ダヴの石鹸', 'ダヴ', true],
    ['ダヴで洗顔', 'ダヴ', true],
    ['ダヴ(ユニリーバ)', 'ダヴ', true],
    ['【ダヴ】ダブルモイスト', 'ダヴ', true],
    ['ペア-アクネ', 'ペア', true],
    ['ダブー', 'ダヴ', false],
  ];
  for (const [text, name, expected] of cases) assert.strictEqual(textHasBrand(text, brand(name)), expected, `${name} in ${text}`);
  // 製品の brand 欄も同じ照らし方（「ダヴ（ユニリーバ）」は一覧のダヴなので、新しいブランドとして足さない）
  const seeded = buildBrandIndex([verifiedProduct({ id: 't186_dove', brand: 'ダヴ（ユニリーバ）' })]);
  assert.strictEqual(seeded.length, SEED_INDEX.length, seeded.slice(SEED_INDEX.length).map((b) => b.entry.name).join(','));

  // お店の商品のブランド：一覧に無ければ先頭の「〇〇化粧品」（「ゲル化粧品」「オーガニック化粧品」は会社名ではない）
  const item = { shopId: 'rakuten' as const, code: 't186', name: listing, brands: [], url: 'https://item.rakuten.co.jp/x/t186/', taxIncluded: true };
  const brands = buildBrandIndex(COSMETICS_DATABASE);
  assert.strictEqual(brandOf(item, brands), 'ベルマン化粧品');
  // 先頭の会社名が、後ろにある一覧のブランドより先（一覧のブランドならその名前）
  assert.strictEqual(brandOf({ ...item, name: 'ベルマン化粧品 クレンジング ニベア 対応' }, brands), 'ベルマン化粧品');
  assert.strictEqual(brandOf({ ...item, name: 'ちふれ化粧品 化粧水 ノーマルタイプ' }, brands), 'ちふれ');
  assert.strictEqual(makerInListingName('ノンケミカル化粧品 クレンジング'), '');
  assert.strictEqual(makerInListingName('オーガニック化粧品 化粧水'), '');
  assert.strictEqual(makerInListingName('ゲル化粧品 クレンジング'), '');
  assert.strictEqual(makerInListingName('ノンルースクイッククレンジング ベルマン化粧品'), '', 'only the first word');

  // 売り文句（＼…／・P10倍）は名前ではない
  assert.strictEqual(displayListingName('＼P10倍／【正規取扱品】ベルマン化粧品 ノンルースクイッククレンジング メイク落とし', 'ベルマン化粧品'), 'ノンルースクイッククレンジング メイク落とし');
  assert.strictEqual(withoutListingNoise('＼最大20%OFF／ キュレル 化粧水 P5倍 SPF50'), 'キュレル 化粧水 SPF50');
});

test('187. A typed alternatives request (「タール色素を含まないリップを探して」) never suggests a product in the lists either, also when only 使えるコスメ has products (live 2026-11-21: two saved 使えるコスメ lips came back as alternatives)', async () => {
  const { COSMETICS_DATABASE } = await import('../../src/lib/data/cosmetics-db');
  const { findSafeAlternatives } = await import('../../src/lib/analyzer/alternative-gate');
  const { alternativeRequest } = await import('../../src/lib/services/alternatives-service');

  const lip = (id: string, name: string) =>
    verifiedProduct({ id, brand: '資生堂', name, category: 'lip', ingredients: ['ワセリン', 'グリセリン'] });
  const saved = [lip('reg187_more_lip_db', 'モアリップN'), lip('reg187_other_lip_db', 'ほかのリップ')];
  // ほかのテストが保存したリップは、この間だけ外す（除いたかどうかだけを見る）
  const otherLips = COSMETICS_DATABASE.filter((x) => x.category === 'lip');
  for (const p of otherLips) COSMETICS_DATABASE.splice(COSMETICS_DATABASE.indexOf(p), 1);
  COSMETICS_DATABASE.unshift(...saved);
  try {
    const text = 'タール色素を含まないリップを探して';
    // 使えるコスメだけ（肌荒れしたコスメは無い）。同じ製品が別の ID・別の書き方で登録されている
    const usable = lip('reg187_more_lip_client', '資生堂 モアリップ N');
    const routine = { badProducts: [], safeProducts: [usable], currentlyUsing: [] };
    const found = (req: NonNullable<ReturnType<typeof alternativeRequest>>) =>
      findSafeAlternatives(req.avoid, [...req.excludeIds, ...(req.excludeProducts ?? [])], 50, { category: req.category }).map((p) => p.id);

    const req = alternativeRequest(text, routine)!;
    assert.ok(req.known.length > 0, 'タール色素 is read from the text');
    assert.deepStrictEqual(req.excludeIds, ['reg187_more_lip_client']);
    // 今使っているコスメは使えるコスメにも入っている。同じ製品は1つだけ
    const inUse = alternativeRequest(text, { ...routine, currentlyUsing: [usable] })!;
    assert.deepStrictEqual(inUse.excludeIds, ['reg187_more_lip_client']);
    assert.strictEqual(inUse.excludeProducts?.length, 1);
    assert.ok(!found(req).includes('reg187_more_lip_db'), found(req).join());
    assert.ok(found(req).includes('reg187_other_lip_db'), found(req).join());

    // 比較リストが空なら、同じリップを勧めてよい
    const open = alternativeRequest(text, { badProducts: [], safeProducts: [], currentlyUsing: [] })!;
    assert.deepStrictEqual(open.excludeIds, []);
    assert.ok(found(open).includes('reg187_more_lip_db'));

    // 比較リストから作る依頼は今までどおり（同じ ID を2回足さない）
    const bad = verifiedProduct({ id: 'reg187_bad', brand: 'KATE', name: 'リップモンスター', category: 'lip', ingredients: ['ワセリン', '香料'] });
    const fromList = alternativeRequest('原因候補を含まないアイテムは？', { badProducts: [bad], safeProducts: [usable], currentlyUsing: [usable] })!;
    assert.deepStrictEqual(fromList.excludeIds, ['reg187_bad', 'reg187_more_lip_client']);
    assert.strictEqual(fromList.excludeProducts?.length, 2);
  } finally {
    for (const p of saved) {
      const at = COSMETICS_DATABASE.findIndex((x) => x.id === p.id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
    COSMETICS_DATABASE.push(...otherLips);
  }
});

test('188. Shop listings without a brand field take a leading word repeated in 【】 as the brand (not a kind word), so the shown name drops it; the shown name drops a bracketed JAN code and a lone 「本体」; a body cream request names the asked-for form (ボディミルク) (live 2026-11-21: 「ダイアンボタニカル ボディミルク…」 kept the brand, a reply said ボディクリーム for ボディミルク)', async () => {
  const { COSMETICS_DATABASE } = await import('../../src/lib/data/cosmetics-db');
  const { buildBrandIndex } = await import('../../src/lib/services/brand-suggest');
  const { brandOf } = await import('../../src/lib/services/shop-alternatives');
  const { brandTagInListingName, displayListingName } = await import('../../src/lib/search/listing-name');
  const { alternativeRequestFromText, summarizeAlternatives } = await import('../../src/lib/services/alternatives-service');

  // ブランド：先頭の語が【】の中にもある
  const item = (name: string) => ({ shopId: 'rakuten' as const, code: 't188', name, brands: [], url: 'https://item.rakuten.co.jp/x/t188/', taxIncluded: true });
  const brands = buildBrandIndex(COSMETICS_DATABASE);
  const diane = 'ダイアンボタニカル ボディミルク 無香料 詰め替え(400ml)【ダイアンボタニカル】';
  assert.strictEqual(brandOf(item(diane), brands), 'ダイアンボタニカル');
  assert.strictEqual(brandOf(item('麗白 ハトムギ ボディミルク 無香料タイプ(400ml)【麗白】'), brands), '麗白');
  // 【】の中の英字表記は別の書き方。一覧のブランドなら一覧の名前
  assert.strictEqual(brandTagInListingName('アベンヌ 薬用リップケア モイスト(4g)【アベンヌ(Avene)】'), 'アベンヌ');
  assert.strictEqual(brandOf(item('アベンヌ 薬用リップケア モイスト(4g)【アベンヌ(Avene)】'), brands), 'アベンヌ');
  // 【】に無い先頭の語・種類の語はブランドにしない
  assert.strictEqual(brandTagInListingName('しっとり ボディミルク【無香料】'), '');
  assert.strictEqual(brandOf(item('リップクリーム 無香料【リップクリーム】'), brands), '');
  // 品質・容量の語は【】にあってもブランドにしない
  assert.strictEqual(brandTagInListingName('医薬部外品 薬用 ボディミルク【医薬部外品】'), '');
  assert.strictEqual(brandTagInListingName('300ml ボディミルク【300ml】'), '');
  // 「〇〇化粧品」の会社名は今までどおり先
  assert.strictEqual(brandOf(item('ベルマン化粧品 クレンジングジェル【ベルマン】'), brands), 'ベルマン化粧品');

  // 表示する名前：ブランドを外す。かっこの中の JAN コードと1語の「本体」も外す（価格の横に「本体 250mL」と書く）
  assert.strictEqual(displayListingName(diane, 'ダイアンボタニカル'), 'ボディミルク 無香料 詰め替え(400ml)');
  assert.strictEqual(
    displayListingName('ニュートロジーナ　ノルウェーフォーミュラ　　ディープモイスチャー　ボディミルク 250ml 本体　無香料（ 乾燥肌用ボディミルク ）( 4901730160032 )', 'ニュートロジーナ'),
    'ノルウェーフォーミュラ ディープモイスチャー ボディミルク 250ml 無香料( 乾燥肌用ボディミルク )'
  );
  assert.strictEqual(displayListingName('やさしい ローション (JAN:4901234567894) 200ml', ''), 'やさしい ローション 200ml');
  assert.strictEqual(displayListingName('やさしい ローション (JAN:49012345)', ''), 'やさしい ローション');
  // ほかの飾りと並んだ「本体」も外す
  assert.strictEqual(displayListingName('やさしい ボディミルク 本体【公式】', ''), 'やさしい ボディミルク');
  // 語の一部の「本体」・数字だけでないかっこ・「JAN」と書いていない8桁は残す
  assert.strictEqual(displayListingName('本体用 ボトル (2024年限定)', ''), '本体用 ボトル (2024年限定)');
  assert.strictEqual(displayListingName('やさしい ローション (20240101)', ''), 'やさしい ローション (20240101)');

  // 返答の名前：ボディミルクを頼んだら、ミルクの物を出せたときは「ボディミルク」
  const req = alternativeRequestFromText('香料が入っていないボディミルクを探して')!;
  assert.deepStrictEqual([req.category, req.subKind, req.profile?.form], ['cream', 'body', 'milk']);
  const product = (name: string) => verifiedProduct({ id: `t188_${name}`, name, category: 'cream' });
  assert.ok(summarizeAlternatives(req, [product('やさしい ボディミルク')]).startsWith('「香料」を含まないボディミルクを1件'));
  // ミルクの物が無ければ、ボディクリームとして出し、そう言う
  const creamsOnly = summarizeAlternatives(req, [product('やさしい ボディクリーム')]);
  assert.ok(creamsOnly.startsWith('「香料」を含まないボディクリームを1件'), creamsOnly);
  // 頼まれた名前（ボディミルク）と出した物の名前（ボディクリーム）で言う（docs/plans/alternatives-live-review-2026-11-23.md「Step 3」）
  assert.ok(creamsOnly.includes('ボディミルクは見つからなかったため、ボディクリームを表示しています。'), creamsOnly);
  // ミルクとクリームが混ざっていれば、種類の名前（ミルクは出せたので「見つからなかった」とは言わない）
  const mixed = summarizeAlternatives(req, [product('やさしい ボディミルク'), product('やさしい ボディクリーム')]);
  assert.ok(mixed.startsWith('「香料」を含まないボディクリームを2件') && !mixed.includes('タイプは見つからなかった'), mixed);
  // 見つからないときは頼まれた名前
  assert.ok(summarizeAlternatives(req, []).startsWith('「香料」を含まないボディミルクは'));
  // 形を言わない頼み方は今までどおり
  assert.ok(summarizeAlternatives(alternativeRequestFromText('香料が入っていないボディクリームを探して')!, [product('やさしい ボディクリーム')]).startsWith('「香料」を含まないボディクリームを'));
});

test('189. 拭き取り化粧水 needs the same sub-kind both ways (ordinary toners are not offered for it, nor it for them) and the shop searches 拭き取り化粧水; a brand written in the name in another listed spelling (Curel / キュレル) does not make the same product look different (live 2026-11-21: three ordinary toners were answered as 拭き取り化粧水, and one キュレル sheet mask was shown twice)', async () => {
  const { COSMETICS_DATABASE } = await import('../../src/lib/data/cosmetics-db');
  const { findSafeAlternatives } = await import('../../src/lib/analyzer/alternative-gate');
  const { alternativeRequestFromText } = await import('../../src/lib/services/alternatives-service');
  const { shopSearchLabel } = await import('../../src/lib/services/shop-alternatives');
  const { isSameProduct, productIdentityKey } = await import('../../src/lib/search/product-identity');
  const { productCategory } = await import('../../src/lib/analyzer/product-category');

  // 拭き取り化粧水：名前に拭き取りと書いた化粧水だけ。ふつうの化粧水を頼んだら、拭き取り化粧水は出さない
  const toner = (id: string, brand: string, name: string) =>
    verifiedProduct({ id: `t189_${id}`, brand, name, category: 'toner', ingredients: ['水', 'BG', 'グリセリン'] });
  const saved = [
    toner('naturie', 'ナチュリエ', 'ハトムギ化粧水(ナチュリエ スキンコンディショナーR)'),
    toner('chifure', 'ちふれ・CHIFURE', '保湿化粧水 とてもしっとりタイプ'),
    toner('minon', '第一三共ヘルスケア', 'ミノン アミノモイスト モイストチャージ ローション II もっとしっとりタイプ'),
    toner('wipe', 'テスト', 'やさしい 拭き取り化粧水'),
  ];
  // ほかのテストが保存した化粧水（種類の欄が無く、名前で化粧水と分かる物も）は、この間だけ外す
  const otherToners = COSMETICS_DATABASE.filter((x) => productCategory(x) === 'toner');
  for (const p of otherToners) COSMETICS_DATABASE.splice(COSMETICS_DATABASE.indexOf(p), 1);
  COSMETICS_DATABASE.unshift(...saved);
  try {
    const found = (text: string) => {
      const req = alternativeRequestFromText(text)!;
      return findSafeAlternatives(req.avoid, [], 50, { category: req.category, subKind: req.subKind }).map((p) => p.id);
    };
    assert.deepStrictEqual(found('香料が入っていない拭き取り化粧水を探して'), ['t189_wipe']);
    assert.deepStrictEqual(found('香料が入っていない化粧水を探して').sort(), ['t189_chifure', 't189_minon', 't189_naturie']);
  } finally {
    for (const p of saved) {
      const at = COSMETICS_DATABASE.findIndex((x) => x.id === p.id);
      if (at >= 0) COSMETICS_DATABASE.splice(at, 1);
    }
    COSMETICS_DATABASE.push(...otherToners);
  }
  assert.strictEqual(shopSearchLabel('toner', 'wipe_off'), '拭き取り化粧水');
  // 「拭き取り不要」は拭き取り化粧水ではない
  const { subKindFromText } = await import('../../src/lib/analyzer/product-category');
  assert.strictEqual(subKindFromText('toner', '拭き取り不要 オールインワン化粧水'), undefined);
  assert.strictEqual(subKindFromText('toner', 'ふきとり化粧水 200ml'), 'wipe_off');

  // 同じ製品：ブランド欄が「Curel」、名前が「キュレル …」（一覧のキュレルの別の書き方）。JAN コードは違う（改良・入数違い）
  const yahoo = { id: 'a', brand: 'キュレル', name: '潤浸保湿 モイストリペアシートマスク', barcode: '4901301411761' };
  const kao = { id: 'b', brand: 'Curel', name: 'キュレル 潤浸保湿 モイストリペアシートマスク', barcode: '4901301395092' };
  assert.strictEqual(productIdentityKey(kao.brand, kao.name), productIdentityKey(yahoo.brand, yahoo.name));
  assert.ok(isSameProduct(yahoo, kao));
  assert.ok(isSameProduct({ ...yahoo, name: 'キュレル 潤浸保湿 モイストリペアシートマスク' }, kao));
  // 同じブランドの別の製品は別
  assert.ok(!isSameProduct({ id: 'c', brand: 'Curel', name: 'キュレル 潤浸保湿 化粧水 III' }, yahoo));
  // 一覧の書き方を外すのは名前の先頭だけ（語の途中は残す）。一覧に無いブランドは今までどおり
  assert.strictEqual(productIdentityKey('Curel', '潤浸保湿 キュレルの化粧水'), '潤浸保湿キュレルの化粧水');
  assert.strictEqual(productIdentityKey('ダイアンボタニカル', 'ダイアンボタニカル ボディミルク 400ml'), 'ボディミルク');
});

test('190. A katakana brand of three or more letters does not count in the middle of another katakana word: 「エスト」 is not in 「ホワイトクエスト」, but still counts alone, after a maker or kanji, in 【】, and right before its product name (「キュレルモイストリペア」); a brand written in hiragana (ちふれ) and one split across words (ラ・ロッシュ・ポゼ) still count (live 2026-11-21: an ANTI-SIGNAL eye cream was shown as エスト)', async () => {
  const { SEED_INDEX, buildBrandIndex, textHasBrand } = await import('../../src/lib/services/brand-suggest');
  const { brandOf } = await import('../../src/lib/services/shop-alternatives');
  const brand = (name: string) => SEED_INDEX.find((b) => b.entry.name === name)!;
  const listing = '「ポイント10倍 11月20〜21日」ANTI-SIGNAL ホワイトクエスト 本体/無香料 20g アイクリーム アットコスメ';
  const cases: [string, string, boolean][] = [
    [listing, 'エスト', false],
    ['ホワイトクエスト', 'エスト', false],
    ['エスト ザ ローション', 'エスト', true],
    ['コーセー エスト', 'エスト', true],
    ['花王エスト', 'エスト', true],
    ['【エスト】ローション', 'エスト', true],
    ['キュレルモイストリペア アイクリーム', 'キュレル', true],
    ['アイクリーム キュレル', 'キュレル', true],
    ['おすすめのキュレル', 'キュレル', true],
    ['薬用キュレル', 'キュレル', true],
    ['ちふれ化粧水', 'ちふれ', true],
    // ひらがなの後ろは語の頭（searchKey でカタカナになっても、前のカタカナとは数えない）
    ['オススメのちふれ', 'ちふれ', true],
    ['おすすめちふれ', 'ちふれ', true],
    ['ラ・ロッシュ・ポゼ トレリアン', 'ラ ロッシュ ポゼ', true],
    // 空白で区切れば別の語。区切らずにカタカナの語に続けて書いたものは、語の途中と区別できないので当てない
    ['ホワイト エスト', 'エスト', true],
    ['スキンケアキュレル', 'キュレル', false],
  ];
  for (const [text, name, expected] of cases) assert.strictEqual(textHasBrand(text, brand(name)), expected, `${name} in ${text}`);
  // お店の商品のブランドに、名前の途中のエストを使わない
  const item = { shopId: 'rakuten' as const, code: 't190', name: listing, brands: [], url: 'https://item.rakuten.co.jp/x/t190/', taxIncluded: true };
  assert.notStrictEqual(brandOf(item, buildBrandIndex([])), 'エスト');
});

test('191. A 「」 or 『』 holding sale text or a date (「ポイント10倍 11月20〜21日」, 『クーポンで10%OFF』, 「11/20まで」) is listing clutter, but one holding a name (「ちふれ」, 「Coffee」) is kept; a shop card with no known brand takes its brand line from the cleaned name and drops that word from the name (live 2026-11-21: an eye cream showed 「ポイント10倍 as its brand and 「 11月20〜21日」 at the start of its name)', async () => {
  const { displayListingName, withoutListingNoise } = await import('../../src/lib/search/listing-name');
  const { listingCardLabels } = await import('../../src/lib/display-brand');
  const listing = '「ポイント10倍 11月20〜21日」ANTI-SIGNAL リンクルハンター 本体/無香料 20g アイクリーム アットコスメ';

  // 売り文句の「」は、検索語にも表示にも残さない
  assert.strictEqual(withoutListingNoise(listing), 'ANTI-SIGNAL リンクルハンター 本体/無香料 20g アイクリーム アットコスメ');
  // 後ろの「アットコスメ」はクチコミサイトの名前なので表示しない（test 205）
  // 「本体/」も外す（docs/plans/alternatives-live-review-2026-11-23.md「Step 5」）
  assert.strictEqual(displayListingName(listing), 'ANTI-SIGNAL リンクルハンター 無香料 20g アイクリーム');
  assert.strictEqual(displayListingName('『クーポンで10%OFF』ミノン 化粧水'), 'ミノン 化粧水');
  assert.strictEqual(displayListingName('「11/20まで」セザンヌ 化粧水'), 'セザンヌ 化粧水');
  assert.strictEqual(displayListingName('「エントリーで」ミノン 化粧水'), 'ミノン 化粧水');
  // 名前の「」は残す（英語の off・sale は語のときだけ）
  assert.strictEqual(displayListingName('「ちふれ」うるおい 化粧水'), '「ちふれ」うるおい 化粧水');
  assert.strictEqual(displayListingName('「Coffee」スクラブ 洗顔'), '「Coffee」スクラブ 洗顔');
  assert.strictEqual(withoutListingNoise('「Wholesale」ボディソープ'), '「Wholesale」ボディソープ');
  // ポイント・% は売り方の形のときだけ
  assert.strictEqual(displayListingName('「ポイントメイクリムーバー」 ビフェスタ'), '「ポイントメイクリムーバー」 ビフェスタ');
  assert.strictEqual(displayListingName('「ビタミンC 10%配合」 美容液'), '「ビタミンC 10%配合」 美容液');
  assert.strictEqual(displayListingName('「ポイントUP中」ミノン 化粧水'), 'ミノン 化粧水');
  assert.strictEqual(displayListingName('「最大20%OFF」ミノン 化粧水'), 'ミノン 化粧水');

  // ブランドが分からない：飾りを外した名前の最初の語をブランドの行に出し、名前から外す
  assert.deepStrictEqual(listingCardLabels({ brand: '', name: listing }), {
    brand: 'ANTI-SIGNAL',
    name: 'リンクルハンター 無香料 20g アイクリーム',
  });
  // 「ブランド未登録」はブランドが無いのと同じ（最初の語をブランドの行と名前の両方に出さない）
  assert.deepStrictEqual(listingCardLabels({ brand: 'ブランド未登録', name: listing }), {
    brand: 'ANTI-SIGNAL',
    name: 'リンクルハンター 無香料 20g アイクリーム',
  });
  // ブランドが分かる：今までどおり（先頭のブランド名を名前から外す）
  assert.deepStrictEqual(
    listingCardLabels({ brand: 'キュレル', name: '「ポイント10倍 11月20〜21日」キュレル モイストリペア アイクリーム 25g' }),
    { brand: 'キュレル', name: 'モイストリペア アイクリーム 25g' }
  );
});

test('192. A shop card reads out and searches Amazon with the cleaned name, not the shop\'s 「ポイント10倍 11月20〜21日」 (live 2026-11-22: the screen-reader text of every link and button, and the Amazon search, still carried the sale text)', async () => {
  const listing = '「ポイント10倍 11月20〜21日」ANTI-SIGNAL リンクルハンター 本体/無香料 20g アイクリーム アットコスメ';
  const query = (url: string) => new URL(url).searchParams.get('k');
  // Amazon の検索語に売り文句を入れない（Qoo10 と同じ）。ブランドが名前の先頭にあれば重ねない。容量も入れない（test 199）
  assert.strictEqual(query(buildAmazonAffiliateUrl('', listing)), 'ANTI-SIGNAL リンクルハンター 無香料 アイクリーム');
  assert.strictEqual(query(buildAmazonAffiliateUrl('キュレル', '【公式】キュレル モイストリペア アイクリーム')), 'キュレル モイストリペア アイクリーム');
  assert.strictEqual(query(buildAmazonAffiliateUrl('ちふれ', 'リップスティック')), 'ちふれ リップスティック');
  assert.strictEqual(query(buildAmazonAffiliateUrl('ＤＨＣ', 'DHC 薬用リップクリーム')), 'DHC 薬用リップクリーム');
  // 名前が飾りだけなら、ブランドだけで探す（ブランドもなければ元の文字で、空の検索にしない）
  assert.strictEqual(query(buildAmazonAffiliateUrl('テスト', '【公式】')), 'テスト');
  assert.strictEqual(query(buildAmazonAffiliateUrl('', '【公式】')), '【公式】');
  assert.strictEqual(query(buildAmazonAffiliateUrl('', '化粧水')), '化粧水');
  // 読み上げの名前（リンクの隠し文・ボタンの aria-label）は、見えているブランドの行と名前から
  const { readFileSync } = await import('node:fs');
  const card = readFileSync('src/components/chat/ProductSuggestionCard.tsx', 'utf8');
  assert.match(card, /const spokenName = isAlternatives \? `\$\{label\.brand\} \$\{label\.name\}`(\.trim\(\))? : p\.name;/);
  // 販売ページ・Yahoo!ショッピング・Amazon・Qoo10・@cosme・Yahoo!ショッピングの検索のリンク（docs/plans/alternatives-live-review-2026-11-23.md
  // 「Step 6」、docs/plans/yahoo-search-link.md、test 299）
  // 販売ページと Yahoo!ショッピングの出品は同じボタンの部品
  assert.strictEqual((card.match(/（\{spokenName\}、新しいタブで開く）/g) ?? []).length, 5);
  assert.strictEqual((card.match(/aria-label=\{`[^`]*（\$\{spokenName\}）`\}/g) ?? []).length, 3);
  assert.doesNotMatch(card, /sr-only">（\{p\.name\}|aria-label=\{`[^`]*\$\{p\.name\}/);
});

test('193. One product spelled three ways merges when the full ingredient lists match (live 2026-11-22: COSRX snail essence shown three times as "Advanced Snail 96 Mucin Power Essence", 「アドバンスト スネイル96ムチン …、100ml」 and 「アドバンスド スネイル96ムチンパワーエッセンス」), and a company in the brand field (花王, ロート製薬, 第一三共ヘルスケア株式会社) gives way to the brand in the name', async () => {
  const { isSameProduct, registeredMatcher } = await import('../../src/lib/search/product-identity');
  const { getDisplayBrand, listingCardLabels } = await import('../../src/lib/display-brand');
  const { listedBrandName } = await import('../../src/lib/services/brand-suggest');
  // 本番に保存されていた3件の全成分（同じ13成分。「BG」と「ブチレングリコール」のように書き方だけ違う）
  const listA = ['カタツムリ分泌液', 'アラントイン', 'ベタイン', 'パンテノール', 'ヒアルロン酸Na', 'アルギニン', 'エチルヘキサンジオール', 'カルボマー', 'ポリアクリル酸Na', '水', 'BG', '1,2-ヘキサンジオール', 'フェノキシエタノール'];
  const listB = ['カタツムリ分泌液', 'ベタイン', 'ブチレングリコール', '1,2-ヘキサンジオール', 'ポリアクリル酸ナトリウム', 'フェノキシエタノール', 'ヒアルロン酸ナトリウム', 'アラントイン', 'エチルヘキサンジオール', 'カルボマー', 'パンテノール', 'アルギニン', '水'];
  const english = { id: 'web_en', brand: 'COSRX', name: 'Advanced Snail 96 Mucin Power Essence', ingredients: listA };
  const iherb = { id: 'web_iherb', brand: 'CosRx (コスアールエックス)', name: 'アドバンスト スネイル96ムチン パワーエッセンス、100ml', ingredients: listB };
  const cosme = { id: 'web_cosme', brand: 'COSRX', name: 'アドバンスド スネイル96ムチンパワーエッセンス', ingredients: listA };
  // 「mucin」と「ムチン」（s と t）、「アドバンスト」と「アドバンスド」（濁点）は、全成分がほぼ同じなら同じ製品
  for (const [x, y] of [[english, iherb], [english, cosme], [iherb, cosme]]) {
    assert.ok(isSameProduct(x, y), `${x.name} = ${y.name}`);
    assert.ok(isSameProduct(y, x));
    assert.ok(registeredMatcher([x])(y), `registered ${x.name} hides ${y.name}`);
  }
  // 全成分が無い・違う・数字が違う・ブランドが違うときは、表記の揺れでは同じにしない
  assert.ok(!isSameProduct({ ...iherb, ingredients: undefined }, cosme));
  assert.ok(!registeredMatcher([{ ...iherb, ingredients: undefined }])(cosme));
  const otherList = ['水', 'グリセリン', 'BG', 'エタノール', 'カルボマー', '香料', 'メチルパラベン', 'トコフェロール', 'スクワラン', 'セラミドNP', 'ヒアルロン酸Na', 'クエン酸', 'PEG-60水添ヒマシ油'];
  assert.ok(!isSameProduct(iherb, { ...cosme, ingredients: otherList }));
  assert.ok(!isSameProduct(english, { ...cosme, ingredients: otherList }));
  assert.ok(!isSameProduct(cosme, { ...cosme, id: 'web_92', name: 'アドバンスド スネイル92ムチンパワーエッセンス' }));
  assert.ok(!isSameProduct(english, { ...cosme, id: 'web_92', name: 'アドバンスド スネイル92ムチンパワーエッセンス' }));
  assert.ok(!isSameProduct(cosme, { ...cosme, id: 'other', brand: 'ミノン' }));
  // 「I」と「II」は、全成分が同じでも別の製品（英字とカタカナの書き分けでも。ローマ数字は母音だけなので数字にして比べる）
  const lotion1 = { id: 'l1', brand: 'キュレル', name: 'モイストリペア ローション I', ingredients: listA };
  assert.ok(!isSameProduct(lotion1, { ...lotion1, id: 'l2', name: 'モイストリペア ローション II' }));
  assert.ok(!isSameProduct(lotion1, { ...lotion1, id: 'l3', name: 'Moist Repair Lotion II' }));
  assert.ok(!isSameProduct({ ...lotion1, ingredients: undefined }, { id: 'l4', brand: 'キュレル', name: 'Moist Repair Lotion II' }));
  assert.ok(isSameProduct(lotion1, { ...lotion1, id: 'l5', name: 'Moist Repair Lotion I' }));

  // brand 欄が会社名なら、商品名の中のブランドを出す（一覧の会社・「株式会社」「製薬」）。名前からはそのブランドを外す
  assert.strictEqual(getDisplayBrand('花王', 'キュレル ハンドクリーム 50g'), 'キュレル');
  assert.strictEqual(getDisplayBrand('ロート製薬', 'メンソレータム 薬用ハンドベール 乾燥バリアクリーム'), 'メンソレータム');
  assert.strictEqual(getDisplayBrand('第一三共ヘルスケア株式会社', 'ミノン アミノモイスト モイストチャージ ローション'), 'ミノン');
  assert.deepStrictEqual(listingCardLabels({ brand: '花王', name: 'キュレル ハンドクリーム 50g' }), { brand: 'キュレル', name: 'ハンドクリーム 50g' });
  assert.deepStrictEqual(listingCardLabels({ brand: 'ロート製薬', name: 'メンソレータム 薬用ハンドベール' }), { brand: 'メンソレータム', name: '薬用ハンドベール' });
  // 商品名にブランドが無い・会社名でない brand 欄は、これまでどおり
  assert.strictEqual(getDisplayBrand('花王', 'ハンドクリーム'), '花王');
  assert.strictEqual(getDisplayBrand('花王 / キュレル', 'ハンドクリーム'), 'キュレル');
  assert.strictEqual(getDisplayBrand('Kate Somerville', 'KATE ExfoliKate Cleanser'), 'Kate Somerville');
  assert.strictEqual(getDisplayBrand('Carte', '高保湿ハンドクリーム(50g)'), 'Carte');
  // 同じ製品の判定も、会社名の brand 欄を商品名の中のブランドで比べる
  assert.ok(isSameProduct({ id: 'k1', brand: '花王', name: 'キュレル ハンドクリーム 50g' }, { id: 'k2', brand: 'キュレル', name: 'ハンドクリーム' }));
  assert.ok(registeredMatcher([{ id: 'k2', brand: 'キュレル', name: 'ハンドクリーム' }])({ id: 'k1', brand: '花王', name: 'キュレル ハンドクリーム 50g' }));
  assert.ok(!isSameProduct({ id: 'k1', brand: '花王', name: 'ビオレ ハンドクリーム' }, { id: 'k2', brand: 'キュレル', name: 'ハンドクリーム' }));

  // 「名前 (読み)」のブランド欄は、どちらかが一覧のブランドならそのブランド（違うブランドどうしなら決めない）
  assert.strictEqual(listedBrandName('CosRx (コスアールエックス)'), 'COSRX');
  assert.strictEqual(getDisplayBrand('CosRx (コスアールエックス)', 'アドバンスト スネイル96ムチン パワーエッセンス、100ml'), 'COSRX');
  assert.strictEqual(listedBrandName('Curel (ちふれ)'), null);

  // 濁点を除いて比べるのは、長い名前だけ（「バーム」と「パーム」は、全成分が同じでも別の製品）
  const balm = { id: 'balm', brand: 'キュレル', name: 'バーム', ingredients: listA };
  assert.ok(!isSameProduct(balm, { ...balm, id: 'palm', name: 'パーム' }));
  assert.ok(!registeredMatcher([balm])({ ...balm, id: 'palm', name: 'パーム' }));
  // 「(株)〇〇」「〇〇（株）」も会社名
  assert.strictEqual(getDisplayBrand('(株)コーセー', 'カルテHD モイスチュア クリーム'), getDisplayBrand('コーセー', 'カルテHD モイスチュア クリーム'));
  assert.strictEqual(getDisplayBrand('第一三共ヘルスケア（株）', 'ミノン アミノモイスト ローション'), 'ミノン');
  // 会社名の brand 欄で、商品名のブランドが違えば別の製品（名前のキーは同じ「ハンドクリーム」になる）
  const kaoCurel = { id: 'kc', brand: '花王', name: 'キュレル ハンドクリーム' };
  const kaoBiore = { id: 'kb', brand: '花王', name: 'ビオレ ハンドクリーム' };
  assert.ok(!isSameProduct(kaoCurel, kaoBiore));
  // だから、製品を1つにまとめるところは名前のキーだけで比べない（ブランドも比べる isSameProduct）
  const { readFileSync } = await import('node:fs');
  for (const file of ['src/lib/services/alternatives-service.ts', 'src/lib/services/web-research.ts']) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /seen\.has\(key\)|keys\.has\(productIdentityKey/, file);
    assert.match(source, /unique\.some\(\(u\) => isSameProduct\(u, p\)\)/, file);
  }
});

test('194. 「グリセリンフリー」「パラベンフリー」 avoid that ingredient (live 2026-11-22: 「グリセリンフリーの化粧水を探して」 suggested ちふれ 保湿化粧水 with グリセリン 10%), and every card\'s brand line shows the brand, not the company (第一三共ヘルスケア above ミノン on the ingredient-check screen)', async () => {
  const { alternativeRequestFromText } = await import('../../src/lib/services/alternatives-service');
  const { findIngredientsInText } = await import('../../src/lib/services/chat-replies');
  const avoided = (text: string) => alternativeRequestFromText(text)?.avoid.map((a) => a.nameEn ?? a.nameJa) ?? [];
  // カタカナの成分名のすぐ後の「フリー」は、語の終わり（カタカナ語の途中では一致させない決まりの例外）
  assert.deepStrictEqual(avoided('グリセリンフリーの化粧水を探して'), ['Glycerin']);
  assert.ok(avoided('パラベンフリーの化粧水を探して').some((n) => /paraben/i.test(n)));
  // 「酸」・英数字で終わる名前（サリチル酸、ビタミンC）も。「〇〇フリーローション」のように後にカタカナ語が続いてもよい
  assert.ok(avoided('サリチル酸フリーの化粧水').length > 0);
  assert.ok(avoided('ビタミンCフリーの化粧水').length > 0);
  assert.deepStrictEqual(avoided('グリセリンフリーローションを探して'), ['Glycerin']);
  // 「ビタミンC誘導体」「アスコルビン酸グルコシド」は今までどおり別の成分
  assert.ok(!findIngredientsInText('アスコルビン酸グルコシド').some((k) => k.id === 'ascorbic_acid'));
  assert.deepStrictEqual(avoided('グリセリンが入っていない化粧水を探して'), ['Glycerin']);
  // 「セラミド配合でパラベンフリー」は、パラベンだけを避ける
  assert.ok(!avoided('セラミド配合でパラベンフリーの乳液').some((n) => /ceramide/i.test(n)));
  assert.ok(avoided('セラミド配合でパラベンフリーの乳液').some((n) => /paraben/i.test(n)));
  // 含まないという意味なので、ふだんの成分の拾い出しでは拾わない。カタカナ語の途中は今までどおり拾わない
  assert.deepStrictEqual(findIngredientsInText('グリセリンフリー'), []);
  assert.ok(!findIngredientsInText('ジプロピレングリコール').some((k) => k.id === 'propylene_glycol'));

  // カードのブランドの行：brand 欄が会社名なら商品名の中のブランド、一覧の書き方にそろえる。空・未登録はそのまま
  const { brandLine } = await import('../../src/lib/display-brand');
  assert.strictEqual(brandLine({ brand: '第一三共ヘルスケア', name: 'ミノン アミノモイスト モイストチャージ ローション II' }), 'ミノン');
  assert.strictEqual(brandLine({ brand: 'Curel', name: '潤浸保湿 化粧水' }), 'キュレル');
  assert.strictEqual(brandLine({ brand: 'ちふれ・CHIFURE', name: '保湿化粧水 とてもしっとりタイプ' }), 'ちふれ');
  // 「・」を含む一覧のブランドは、一覧の書き方（「ちふれ・CHIFURE」のように分けない）
  assert.strictEqual(brandLine({ brand: 'ラ・ロッシュ・ポゼ', name: 'トレリアン' }), 'ラ ロッシュ ポゼ');
  assert.strictEqual(brandLine({ brand: '', name: 'ハトムギ 化粧水' }), '');
  assert.strictEqual(brandLine({ brand: 'ブランド未登録', name: 'ハトムギ 化粧水' }), 'ブランド未登録');
  // 「ちふれ・CHIFURE」は同じブランドの書き方の並び。別のブランドの並びは決めない
  const { listedBrandName } = await import('../../src/lib/services/brand-suggest');
  assert.strictEqual(listedBrandName('ちふれ・CHIFURE'), 'ちふれ');
  assert.strictEqual(listedBrandName('ちふれ・キュレル'), null);

  // Amazon・Qoo10 の検索語にも会社名を入れない
  const { buildAmazonAffiliateUrl } = await import('../../src/lib/services/amazon-affiliate');
  const { buildQoo10SearchUrl } = await import('../../src/lib/services/qoo10-affiliate');
  const minon = 'ミノン アミノモイスト モイストチャージ ローション II もっとしっとりタイプ';
  assert.strictEqual(new URL(buildAmazonAffiliateUrl('第一三共ヘルスケア', minon)).searchParams.get('k'), minon);
  assert.match(new URL(buildQoo10SearchUrl('第一三共ヘルスケア株式会社', minon)!).searchParams.get('keyword')!, /^ミノン /);
  // 名前のブランドが別の書き方（Curel）なら、一覧の書き方（キュレル）を足さない。会社名でもない brand 欄は今までどおり
  assert.strictEqual(new URL(buildAmazonAffiliateUrl('花王', 'Curel ハンドクリーム')).searchParams.get('k'), 'Curel ハンドクリーム');
  assert.strictEqual(new URL(buildQoo10SearchUrl('花王', 'Curel ハンドクリーム')!).searchParams.get('keyword'), 'Curel ハンドクリーム');
  assert.strictEqual(new URL(buildAmazonAffiliateUrl('花王', 'ハンドクリーム')).searchParams.get('k'), '花王 ハンドクリーム');
  // 比較の結果のリストも：会社名はブランドに、商品名に別の書き方のブランドがあれば重ねない
  const { shownProductLabel } = await import('../../src/lib/display-brand');
  assert.strictEqual(shownProductLabel({ brand: 'Curel', name: 'Curel フォーム' }), 'Curel フォーム');
  assert.strictEqual(shownProductLabel({ brand: '花王', name: 'キュレル ハンドクリーム' }), 'キュレル ハンドクリーム');
  assert.strictEqual(shownProductLabel({ brand: 'Curel', name: '潤浸保湿 化粧水' }), 'キュレル 潤浸保湿 化粧水');
  assert.strictEqual(shownProductLabel({ brand: '', name: 'ハトムギ化粧水' }), 'ハトムギ化粧水');

  // ブランドを出すカードは、どれも brandLine か listingCardLabels を通す（brand 欄をそのまま出さない）
  const { readFileSync } = await import('node:fs');
  const read = (f: string) => readFileSync(f, 'utf8');
  assert.match(read('src/components/chat/AnalysisCardHeader.tsx'), /\{brandLine\(product\)\}/);
  // リストの行は shownLabels（お店の商品は listingCardLabels、ほかは brandLine。docs/plans/shop-card-names-day3.md「Step 5」）
  assert.match(read('src/components/routine/ProductRow.tsx'), /const labels = shownLabels\(product\)[\s\S]*\{labels\.brand\}/);
  assert.strictEqual((read('src/components/chat/DifferentialResultCard.tsx').match(/\{shownProductLabel\(p\)\}/g) ?? []).length, 3);
  for (const f of ['src/components/chat/AnalysisCardHeader.tsx', 'src/components/routine/ProductRow.tsx', 'src/components/chat/DifferentialResultCard.tsx', 'src/components/chat/AmazonAlternativeCard.tsx', 'src/components/search/ShopProductSummary.tsx', 'src/components/chat/ProductSuggestionCard.tsx']) {
    assert.doesNotMatch(read(f), /\{(p|product)\.brand\}/, f);
  }
});

test('195. A 「/」 before the size does not split one product in two (live 2026-11-22: 肌ラボ 極潤ヒアルロン液 shown twice, as 「極潤ヒアルロン液 / 170ml」 from cosme.com and 「極潤ヒアルロン液」 from shop.rohto.co.jp)', async () => {
  const { isSameProduct, productIdentityKey, registeredMatcher } = await import('../../src/lib/search/product-identity');
  const cosme = { id: 'web_cosme', brand: '肌ラボ / HADA LABO', name: '極潤ヒアルロン液 / 170ml' };
  const rohto = { id: 'web_rohto', brand: '肌ラボ', name: '極潤ヒアルロン液' };
  assert.strictEqual(productIdentityKey(cosme.brand, cosme.name), productIdentityKey(rohto.brand, rohto.name));
  assert.ok(isSameProduct(cosme, rohto));
  assert.ok(registeredMatcher([rohto])(cosme));
  // 「/」で分けた別の製品は、今までどおり別（容量だけが違うのではない）
  assert.ok(!isSameProduct({ ...cosme, id: 'x', name: '極潤ヒアルロン液 / ミルク' }, rohto));
  assert.ok(!isSameProduct({ id: 'y', brand: '肌ラボ', name: '極潤 α ハリクリーム' }, rohto));
});

test('196. The name-search list keeps one entry per product, not only per barcode (live 2026-11-22: 「肌ラボ 極潤ヒアルロン液」 listed 「極潤ヒアルロン液 / 170ml」 and 「肌ラボ 極潤ヒアルロン液」, two web pages of one product)', async () => {
  const { onePerProduct } = await import('../../src/lib/search/product-identity');
  const cosme = { id: 'web_cosme', brand: '肌ラボ / HADA LABO', name: '極潤ヒアルロン液 / 170ml', ingredients: [] as string[] };
  const rohto = { id: 'web_rohto', brand: '肌ラボ', name: '肌ラボ 極潤ヒアルロン液', ingredients: ['水', 'BG'] };
  const light = { id: 'shop_light', brand: '肌ラボ', name: '極潤ヒアルロン液 ライトタイプ', ingredients: [] as string[] };
  const refill = { id: 'shop_refill', brand: 'ロート製薬', name: '肌ラボ 極潤 ハリクリーム', ingredients: [] as string[], barcode: '4987241100000' };
  const verified = (p: { ingredients: string[] }) => p.ingredients.length > 0;
  // 同じ製品は最初の位置に1つ。全成分を確かめた方を残す
  assert.deepStrictEqual(onePerProduct([cosme, light, rohto], verified).map((p) => p.id), ['web_rohto', 'shop_light']);
  assert.deepStrictEqual(onePerProduct([rohto, cosme], verified).map((p) => p.id), ['web_rohto']);
  // 別の製品（ライトタイプ・別の製品）は残す。同じ JAN コードは今までどおり1つ
  assert.deepStrictEqual(onePerProduct([light, refill, { ...refill, id: 'shop_refill2', name: '別名' }]).map((p) => p.id), ['shop_light', 'shop_refill']);
  // 上限：残すのは max 件まで。上限より後の、残した製品と同じ製品は置き換えにだけ使う
  assert.deepStrictEqual(onePerProduct([cosme, light, rohto], verified, 1).map((p) => p.id), ['web_rohto']);
  // 置き換えた（全成分を確かめた）製品が、後ろに残した製品と同じなら1つにする（JAN コードで後ろの製品と同じ）
  const noJan = { id: 'a', brand: '肌ラボ', name: '極潤ヒアルロン液', ingredients: [] as string[] };
  const withJan = { id: 'c', brand: 'ハダラボ社', name: '別の書き方の名前', ingredients: [] as string[], barcode: '4987241145959' };
  const verifiedJan = { id: 'p', brand: '肌ラボ', name: '極潤ヒアルロン液 / 170ml', ingredients: ['水'], barcode: '4987241145959' };
  assert.deepStrictEqual(onePerProduct([noJan, withJan, verifiedJan], verified).map((p) => p.id), ['p']);
  // 検索の候補の API は、この判定で1つにする（JAN コードだけで比べない）
  const { readFileSync } = await import('node:fs');
  const route = readFileSync('src/app/api/products/search/route.ts', 'utf8');
  assert.strictEqual((route.match(/onePerProduct\((out|byBrand), isVerified, limit\)/g) ?? []).length, 2);
  assert.doesNotMatch(route, /onePerBarcode/);
});

test('197. 「アルコール」 in a request means every ingredient that dries the skin like ethanol (エタノール, イソプロパノール), but not セチルアルコール or 高級アルコール (live 2026-11-22: 「アルコールフリーの化粧水」 answered 「刺激になりやすい成分を含まない化粧水」 without naming what it avoided)', async () => {
  const { alternativeRequestFromText } = await import('../../src/lib/services/alternatives-service');
  const { findIngredientsInText } = await import('../../src/lib/services/chat-replies');
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  const drying = KNOWN_INGREDIENTS.filter((k) => k.category === 'drying_alcohol').map((k) => k.id).sort();
  assert.deepStrictEqual(drying, ['ethanol', 'isopropanol']);
  const avoided = (text: string) => (alternativeRequestFromText(text)?.known ?? []).map((k) => k.id).sort();
  for (const text of ['アルコールフリーの化粧水', 'アルコールが入っていない化粧水を探して', '無アルコールの化粧水', 'アルコール不使用の化粧水']) {
    assert.deepStrictEqual(avoided(text), drying, text);
  }
  // 「ノンアルコール」も同じ（「無アルコール」と同じく、含まないという意味の前置き）
  assert.deepStrictEqual(avoided('ノンアルコールの化粧水'), drying);
  // ほかの成分と並べても、まとまりの成分は数の上限で落とさない
  assert.deepStrictEqual(avoided('香料とパラベンとアルコールフリーの化粧水'), [...drying, 'fragrance', 'parabens'].sort());
  // 語の途中の「アルコール」（セチルアルコールフリー）で、名前で求めたエタノールを「避けたい」にしない
  const { isNegatedInText } = await import('../../src/lib/services/alternatives-service');
  const ethanol = KNOWN_INGREDIENTS.find((k) => k.id === 'ethanol')!;
  assert.strictEqual(isNegatedInText(ethanol, 'エタノール配合でセチルアルコールフリーの化粧水'), false);
  assert.strictEqual(isNegatedInText(ethanol, 'セラミド配合でアルコールフリーの化粧水'), true);
  // 「セラミド配合でアルコールフリー」は、アルコールだけを避ける（セラミドは求めている）
  assert.deepStrictEqual(avoided('セラミド配合でアルコールフリーの乳液'), drying);
  // 語の途中の「アルコール」は別の成分（乾かさない）。エタノールの名前は今までどおり
  assert.deepStrictEqual(avoided('セチルアルコールが入っていない乳液'), []);
  assert.deepStrictEqual(avoided('高級アルコールフリーの化粧水'), []);
  assert.deepStrictEqual(avoided('エタノールフリーの化粧水'), ['ethanol']);
  // ふだんの拾い出し（成分の質問）でも「アルコール」は同じまとまり。含まないという意味の言い方は拾わない
  assert.deepStrictEqual(findIngredientsInText('アルコールは肌に悪い？').map((k) => k.id).sort(), drying);
  assert.deepStrictEqual(findIngredientsInText('アルコールフリーとは'), []);
  assert.deepStrictEqual(findIngredientsInText('無アルコールの化粧水'), []);
  assert.deepStrictEqual(findIngredientsInText('ノンアルコールの化粧水'), []);
  assert.deepStrictEqual(findIngredientsInText('セチルアルコールって何'), []);
  assert.deepStrictEqual(findIngredientsInText('変性アルコールって何').map((k) => k.id), ['ethanol']);
});

test('198. A request naming only a product type (「美容液ファンデ」) finds that type without strong irritants instead of 「該当する化粧品が見つかりませんでした」, and foundation sub-kinds keep the form asked for (live 2026-11-22)', async () => {
  const { typeSearchRequest } = await import('../../src/lib/services/alternatives-service');
  const { productSubKind, subKindFit, kindLabel } = await import('../../src/lib/analyzer/product-category');
  const { shopSearchLabel } = await import('../../src/lib/services/shop-alternatives');
  const kind = (text: string) => {
    const r = typeSearchRequest(text, undefined);
    return r && { category: r.category, subKind: r.subKind, avoid: r.avoid.length };
  };
  // 種類だけ：その種類（下位の種類も）を探す。避ける成分は無い（強い刺激成分はいつも外す）
  assert.deepStrictEqual(kind('美容液ファンデ'), { category: 'foundation', subKind: 'serum_foundation', avoid: 0 });
  assert.deepStrictEqual(kind('クッションファンデを探して'), { category: 'foundation', subKind: 'cushion', avoid: 0 });
  assert.deepStrictEqual(kind('ファンデーションを探して'), { category: 'foundation', subKind: undefined, avoid: 0 });
  // 成分も書いてあれば、その成分も避ける（「エタノール無添加の化粧水」が名前の検索に来ても、見つからないで終わらせない）
  assert.deepStrictEqual(kind('香料フリーの美容液ファンデ'), { category: 'foundation', subKind: 'serum_foundation', avoid: 1 });
  // ブランドのある文章（一覧のブランドも、保存した製品のブランドも）、長い文章（商品名・文）、種類の無い文章は使わない
  assert.strictEqual(typeSearchRequest('キュレル 美容液ファンデ', undefined), null);
  // 一覧に無いブランドでも、保存した製品のブランドなら（Web で調べて保存した製品）。カタカナのブランドは名前らしい語なので
  // 保存していなくても使わない（テスト 239）。ひらがなのブランドで、保存した製品のブランドを見ることを確かめる
  const { COSMETICS_DATABASE } = await import('../../src/lib/data/cosmetics-db');
  assert.strictEqual(typeSearchRequest('ルミナリエッタ クッションファンデ', undefined), null);
  assert.ok(typeSearchRequest('るみなりえ クッションファンデ', undefined), 'not a brand yet');
  const saved = { id: 'web_test198', brand: 'るみなりえ', name: 'モイスト クッションファンデ', ingredients: ['水'] } as (typeof COSMETICS_DATABASE)[number];
  COSMETICS_DATABASE.push(saved);
  try {
    assert.strictEqual(typeSearchRequest('るみなりえ クッションファンデ', undefined), null);
  } finally {
    COSMETICS_DATABASE.splice(COSMETICS_DATABASE.indexOf(saved), 1);
  }
  assert.strictEqual(typeSearchRequest('ザ・ブランドエックス シンクロフィット クッションファンデーション ベージュ 12g', undefined), null);
  assert.strictEqual(typeSearchRequest('エリクシール', undefined), null);
  // 返答とお店の検索は、頼まれた形の名前で
  assert.strictEqual(kindLabel('foundation', 'serum_foundation'), '美容液ファンデーション');
  assert.strictEqual(shopSearchLabel('foundation', 'serum_foundation'), '美容液ファンデーション');
  // ファンデーションの形（クッション・BB・CC・パウダー）は名前から。美容液だけを書いた物は美容液ファンデ
  const { candidateSubKind } = await import('../../src/lib/analyzer/product-category');
  const sub = (name: string) => productSubKind({ category: 'foundation', name } as never);
  assert.strictEqual(sub('ラスティング 美容液ファンデーション'), 'serum_foundation');
  assert.strictEqual(sub('セラムファンデーション 30ml'), 'serum_foundation');
  assert.strictEqual(sub('パウダリーファンデーション 美容液成分配合'), 'powder');
  assert.strictEqual(sub('美容液クッションファンデ'), 'cushion');
  assert.strictEqual(sub('BBクリーム 美容液成分配合'), 'bb_cc');
  assert.strictEqual(sub('パウダーインリキッドファンデ'), undefined);
  assert.strictEqual(sub('リキッドファンデーション'), undefined);
  // 美容液ファンデは形ではなく、美容液の成分を配合したファンデ（オーナーの判断 2026-11-22）。美容液ファンデを頼んだら、
  // 名前に美容液・セラムがあれば形にかかわらず出す（パウダリー・クッションも）。美容液の語が無い物は出さない
  const fitFor = (wanted: Parameters<typeof subKindFit>[0], name: string) =>
    subKindFit(wanted, candidateSubKind(wanted, 'foundation', name), 'foundation');
  for (const name of ['ラスティング 美容液ファンデーション', 'パウダリーファンデーション 美容液成分配合', '美容液クッションファンデ', 'セラムファンデーション']) {
    assert.strictEqual(fitFor('serum_foundation', name), 'same', name);
  }
  for (const name of ['パウダリーファンデーション', 'クッションファンデ', 'リキッドファンデーション']) {
    assert.strictEqual(fitFor('serum_foundation', name), 'other', name);
  }
  // 形で頼んだら形で（パウダーを頼んだら、美容液成分配合のパウダリーも出す。リキッドの美容液ファンデは出さない）
  assert.strictEqual(fitFor('powder', 'パウダリーファンデーション 美容液成分配合'), 'same');
  assert.strictEqual(fitFor('powder', 'ラスティング 美容液ファンデーション'), 'other');
  assert.strictEqual(fitFor('cushion', '美容液クッションファンデ'), 'same');
  // 代わりの商品の確認も同じ判定（保存した製品から：美容液成分配合のパウダリーは出し、美容液の語の無いパウダリーは出さない）
  const { findSafeAlternatives } = await import('../../src/lib/analyzer/alternative-gate');
  const { COSMETICS_DATABASE: db } = await import('../../src/lib/data/cosmetics-db');
  const { addProductToDynamicCache } = await import('../../src/lib/data/cosmetics-db');
  const ingredients = ['水', 'シクロペンタシロキサン', '酸化チタン', 'グリセリン', 'BG'];
  const serumPowder = addProductToDynamicCache(
    verifiedProduct({ id: 'obf_test198_serum_powder', name: 'テスト パウダリーファンデーション 美容液成分配合', category: 'foundation', ingredients })
  );
  const plainPowder = addProductToDynamicCache(
    verifiedProduct({ id: 'obf_test198_plain_powder', name: 'テスト パウダリーファンデーション', category: 'foundation', ingredients })
  );
  try {
    const found = findSafeAlternatives([], [], Number.MAX_SAFE_INTEGER, { category: 'foundation', subKind: 'serum_foundation' }).map((p) => p.id);
    assert.ok(found.includes(serumPowder.id), 'a powder with serum ingredients is a 美容液ファンデ');
    assert.ok(!found.includes(plainPowder.id), 'a powder without serum ingredients is not');
  } finally {
    for (const p of [serumPowder, plainPowder]) db.splice(db.findIndex((x) => x.id === p.id), 1);
  }
  // 形を言わないファンデーションの依頼は、どの形も出す
  assert.strictEqual(subKindFit(undefined, sub('パウダリーファンデーション'), 'foundation'), 'unsaid');

  // チャット：名前で探して見つからなければ、定型文ではなく種類で探した返答（お店・Web は使えない状態で、保存した製品から）
  const { POST } = await import('../../src/app/api/chat/route');
  const { NextRequest } = await import('next/server');
  const originalFetch = globalThis.fetch;
  const geminiCalls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    if (String(url).includes('generateContent')) geminiCalls.push(String(url));
    return new Response('{}', { status: 503 });
  }) as typeof fetch;
  setGatewayEnv();
  process.env.CHAT_GATE_MODE = 'off';
  try {
    const ask = async (message: string) => {
      const res = await POST(
        new NextRequest('http://localhost/api/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.11' },
          body: JSON.stringify({ message, routine: { badProducts: [] } }),
        })
      );
      return (await res.json()) as { reply: string };
    };
    const typed = await ask('美容液ファンデ');
    assert.doesNotMatch(typed.reply, /該当する化粧品が見つかりませんでした/, typed.reply);
    assert.match(typed.reply, /美容液ファンデーション/, typed.reply);
    // 長い商品名のような入力は、今までどおり見つからなかった返答
    const named = await ask('ザ・ブランドエックス シンクロフィット クッションファンデーション ベージュ 12g');
    assert.match(named.reply, /該当する化粧品が見つかりませんでした/, named.reply);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.CHAT_GATE_MODE;
    clearGatewayEnv();
  }
});

test('199. A shop listing name stops at the first search tag (「崩れにくい 30代 40代 …」), so the Amazon and Qoo10 searches and the card name are the product, not the shop\'s keywords (live 2026-11-22: 「美容液ファンデ」 showed 「… 崩れにくい 30代 40代 50代ファンデ ファンデ紫外線対策 メイク下地 …」 and searched Amazon with all ten words)', async () => {
  const { withoutSearchTags, listingSearchName, displayListingName } = await import('../../src/lib/search/listing-name');
  const { buildQoo10SearchUrl } = await import('../../src/lib/services/qoo10-affiliate');
  const { listingCardLabels } = await import('../../src/lib/display-brand');
  const listing = '美容液ファンデリキッドファンデ素肌感 崩れにくい 30代 40代 50代ファンデ ファンデ紫外線対策 メイク下地 ナチュラル肌ベースメイク 月桃';
  const amazon = (brand: string, name: string) => new URL(buildAmazonAffiliateUrl(brand, name)).searchParams.get('k');
  const qoo10 = (brand: string, name: string) => new URL(buildQoo10SearchUrl(brand, name)!).searchParams.get('keyword');

  // 検索用の語より後ろを外す（Amazon・Qoo10・カードの名前・読み上げの名前が同じ名前になる）
  assert.strictEqual(withoutSearchTags(listing), '美容液ファンデリキッドファンデ素肌感');
  assert.strictEqual(amazon('はたけなう真心', listing), 'はたけなう真心 美容液ファンデリキッドファンデ素肌感');
  assert.strictEqual(qoo10('はたけなう真心', listing), 'はたけなう真心 美容液ファンデリキッドファンデ素肌感');
  assert.deepStrictEqual(listingCardLabels({ brand: 'はたけなう真心', name: listing }), { brand: 'はたけなう真心', name: '美容液ファンデリキッドファンデ素肌感' });
  // ほかの検索用の語：贈り物・順位・送り方・年代の続く語・宣伝によく並ぶ「〇〇対策」
  assert.strictEqual(withoutSearchTags('ハンドクリーム 桜 ギフト プレゼント 母の日'), 'ハンドクリーム 桜');
  assert.strictEqual(withoutSearchTags('UVミルク 楽天1位 日本製'), 'UVミルク');
  assert.strictEqual(withoutSearchTags('ＢＢクリーム ３０代'), 'BBクリーム', 'Full-width input is normalized first');
  assert.strictEqual(withoutSearchTags('クレンジングバーム メール便 送料込'), 'クレンジングバーム');
  assert.strictEqual(withoutSearchTags('BBクリーム 40代50代 カバー'), 'BBクリーム');
  assert.strictEqual(withoutSearchTags('日焼け止め UV対策 毛穴対策'), '日焼け止め');
  // 先頭の検索用の語も外す。すべてが検索用の語なら、そのまま（空の名前にしない）
  assert.strictEqual(withoutSearchTags('ギフト プレゼント キュレル ハンドクリーム'), 'キュレル ハンドクリーム');
  assert.strictEqual(withoutSearchTags('ギフト プレゼント'), 'ギフト プレゼント');

  // 名前の語は外さない（保存した製品の名前・seed の名前。2026-11-22 の保存した 98 件で、どれも短くならないことを確かめた）
  for (const name of [
    'メラノCC 薬用しみ集中対策 美容液',
    '化粧水 敏感肌用 高保湿タイプ',
    '敏感肌用 炭 洗顔フォーム',
    'ビオレ メンズ 洗顔',
    'アミノモイスト モイストチャージ ローション II もっとしっとりタイプ',
    'UVイデア XL プロテクショントーンアップ ティント',
    'リップモンスターQ Q03 宮廷の密約',
    '耐久カールマスカラ 01 ブラック',
    'うるおい肌 ボディミルク',
    '国産 馬油 クリーム',
    'ヘアオイル 日本製 椿油',
    '毛穴対策 洗顔料',
    'スカルプ 女性用 育毛剤',
    '時短 ジェル 人気色',
  ]) {
    assert.strictEqual(withoutSearchTags(name), name, name);
  }
  assert.strictEqual(amazon('ミノン', 'アミノモイスト モイストチャージ ローション II もっとしっとりタイプ'), 'ミノン アミノモイスト モイストチャージ ローション II もっとしっとりタイプ');

  // 検索語：括弧・容量・入数・1語の「本体」・1語の区切りも外す。名前は6語まで（語を並べただけのお店の商品名）
  assert.strictEqual(listingSearchName('ナチュリエ ハトムギ化粧水（ナチュリエ スキンコンディショナーR） 500ml'), 'ナチュリエ ハトムギ化粧水');
  assert.strictEqual(listingSearchName('ミノン / MINON アミノモイスト モイストチャージ ミルク / 本体 / 100g / 無香料'), 'ミノン MINON アミノモイスト モイストチャージ ミルク 無香料');
  assert.strictEqual(listingSearchName('ROUND LAB 1025 独島 トナー 200ml/500ml'), 'ROUND LAB 1025 独島 トナー', 'A number alone (a model or shade) stays');
  assert.strictEqual(listingSearchName('フェイスマスク 7枚入り'), 'フェイスマスク', 'No stray 「入り」 after the size');
  assert.strictEqual(
    amazon('ちふれ', 'ちふれ 保湿化粧水 とてもしっとりタイプ 6個セット うるおい 保湿 乾燥 ノンアルコール 無香料 無着色 chifure 正規品 ギフト可'),
    'ちふれ 保湿化粧水 とてもしっとりタイプ うるおい 保湿 乾燥'
  );
  // 表示する名前は容量・括弧を残す（価格の横の「本体 250mL」とは別）。検索用の語だけ外す
  assert.strictEqual(displayListingName('ボディミルク 250ml 無香料 ギフト 30代', ''), 'ボディミルク 250ml 無香料');
});

test('200. 「クッションファンデ」 shows only cushion foundations, a shop card whose name starts 「THE FUTURE ザフューチャー」 shows the brand THE FUTURE, and a cushion listing without 「ファンデ」 is not dropped after its list is read (live 2026-11-22)', async () => {
  // 1. 一覧に無いブランドを「英字 読み」で書いた名前：英字の語をブランドの行に、読みは名前から外す
  const { listingCardLabels } = await import('../../src/lib/display-brand');
  const { readsAlike } = await import('../../src/lib/search/product-identity');
  assert.deepStrictEqual(listingCardLabels({ brand: '', name: 'THE FUTURE ザフューチャー カラーチェンジ BBクリーム 25g' }), { brand: 'THE FUTURE', name: 'カラーチェンジ BBクリーム 25g' });
  assert.deepStrictEqual(listingCardLabels({ brand: '', name: '【公式】TIRTIR ティルティル マスクフィット レッド クッション' }), { brand: 'TIRTIR', name: 'マスクフィット レッド クッション' });
  for (const [latin, kana] of [['ANUA', 'アヌア'], ['CLIO', 'クリオ'], ['ROUND LAB', 'ラウンドラボ'], ['rom&nd', 'ロムアンド'], ['innisfree', 'イニスフリー']]) {
    assert.ok(readsAlike(latin, kana), `${latin} ${kana}`);
  }
  for (const [latin, kana] of [['UV', 'ウォーター'], ['EGF', 'エッセンス'], ['CC', 'クリーム'], ['THE', 'ザフューチャー'], ['THE FUTURE', 'カラーチェンジ']]) {
    assert.ok(!readsAlike(latin, kana), `${latin} ${kana}`);
  }
  // 読みが無ければ今までどおり（最初の語）。brand 欄のある商品は brand 欄のブランド。読みの後に名前が無ければ使わない
  assert.deepStrictEqual(listingCardLabels({ brand: '', name: 'UV ウォーター ミスト' }), { brand: 'UV', name: 'ウォーター ミスト' });
  assert.deepStrictEqual(listingCardLabels({ brand: 'キュレル', name: 'キュレル BBクリーム 明るい肌色' }), { brand: 'キュレル', name: 'BBクリーム 明るい肌色' });
  assert.deepStrictEqual(listingCardLabels({ brand: '', name: 'ANUA アヌア' }), { brand: 'ANUA', name: 'アヌア' });

  // 5. 種類の語が無くても、探している下位の種類の語があれば、その種類（お店の名前の確かめと、読んだ後の確認をそろえる）
  const { fitsKind } = await import('../../src/lib/analyzer/alternative-gate');
  const tirtir = { category: 'other' as const, name: 'TIRTIR マスクフィット レッド クッション' };
  assert.ok(fitsKind(tirtir, 'foundation', 'cushion'));
  assert.ok(!fitsKind(tirtir, 'foundation', undefined), 'Only when the sub-kind asked for is in the name');
  assert.ok(!fitsKind(tirtir, 'foundation', 'bb_cc'));
  assert.ok(!fitsKind({ category: 'foundation', name: 'テスト リキッドファンデーション' }, 'foundation', 'cushion'));
  // 種類を決めるのはクッションだけ（ほかの下位の種類の語は、別の種類の物にも付く）。メイク用品の名前は除く
  assert.ok(!fitsKind({ category: 'other', name: 'やさしい ハンドウォッシュ' }, 'cream', 'hand'), 'A hand wash is not a hand cream');
  assert.ok(!fitsKind({ category: 'other', name: 'さらさら ボディミスト' }, 'cream', 'body'), 'A body mist is not a body cream');
  assert.ok(!fitsKind({ category: 'other', name: 'ふんわり ベビーパウダー' }, 'foundation', 'powder'), 'Baby powder is not a powder foundation');
  assert.ok(!fitsKind({ category: 'other', name: 'ぷるん クッションチーク' }, 'foundation', 'cushion'), 'A cushion cheek is not a cushion foundation');
  // 読めたのに出さなかった商品は、理由ごとに数を書く（成分の理由だけでは、残りの件数が分からない）
  const { shopCheckSummary, summarizeAlternatives, typeSearchRequest } = await import('../../src/lib/services/alternatives-service');
  const counts = { checked: 52, otherKindAfterRead: 1, dropped: { noList: 47, suspect: 0, irritant: 3, standard: 0, unrated: 1, duplicate: 0 } };
  const summary = shopCheckSummary(counts as unknown as Parameters<typeof shopCheckSummary>[0]);
  assert.deepStrictEqual(summary, { checked: 52, readable: 5, rejected: 3, otherKind: 1, unrated: 1, duplicate: 0 });
  const cushion = typeSearchRequest('クッションファンデを探して', undefined)!;
  const reply = summarizeAlternatives(cushion, [], summary);
  assert.match(reply, /全成分表示を読めたのは5件でした。そのうち3件は、避けたい成分か刺激になりやすい成分を含んでいました。1件は、商品名からクッションファンデーションと確かめられませんでした。1件は、確かめられない成分が多く含まれていました。/, reply);

  // 4. 種類だけの依頼：名前で見つかった製品のうち、その種類の物だけ。無ければ種類で探す（リキッドファンデを出さない）
  const { COSMETICS_DATABASE: db, addProductToDynamicCache } = await import('../../src/lib/data/cosmetics-db');
  const ingredients = ['水', 'シクロペンタシロキサン', '酸化チタン', 'グリセリン', 'BG'];
  const liquid = addProductToDynamicCache(verifiedProduct({ id: 'obf_test200_liquid', brand: 'テストニ', name: 'モイスト リキッドファンデーション', category: 'foundation', ingredients }));
  const cushionProduct = addProductToDynamicCache(verifiedProduct({ id: 'obf_test200_cushion', brand: 'テストニ', name: 'モイスト クッションファンデ', category: 'foundation', ingredients }));
  const { POST } = await import('../../src/app/api/chat/route');
  const { NextRequest } = await import('next/server');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('{}', { status: 503 })) as unknown as typeof fetch;
  setGatewayEnv();
  process.env.CHAT_GATE_MODE = 'off';
  try {
    const ask = async (message: string) => {
      const res = await POST(
        new NextRequest('http://localhost/api/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.12' },
          body: JSON.stringify({ message, routine: { badProducts: [] } }),
        })
      );
      return (await res.json()) as { reply: string; productSuggestions?: { id: string }[] };
    };
    const typed = await ask('クッションファンデ');
    const ids = (typed.productSuggestions ?? []).map((p) => p.id);
    assert.ok(!ids.includes(liquid.id), `A liquid foundation is not a cushion foundation: ${typed.reply}`);
    assert.ok(ids.includes(cushionProduct.id), typed.reply);
    // 形を言わないファンデーションの依頼は、どの形も出す
    const any = await ask('ファンデーション');
    const anyIds = (any.productSuggestions ?? []).map((p) => p.id);
    assert.ok(anyIds.includes(liquid.id) && anyIds.includes(cushionProduct.id), any.reply);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.CHAT_GATE_MODE;
    clearGatewayEnv();
    for (const p of [liquid, cushionProduct]) db.splice(db.findIndex((x) => x.id === p.id), 1);
  }
});

test('201. A shop card whose price shows the size (「本体 12g」) drops that size from the name, so 「(12g)」 is not shown twice (live 2026-11-22: 「プロフィニッシュクッション 0 ライトオークル(12g)」 beside 「本体 12g」); without a size beside the price the name keeps it', async () => {
  const { listingVariant, withoutShownSize } = await import('../../src/lib/search/listing-name');
  const { listingCardLabels } = await import('../../src/lib/display-brand');
  const shopPrice = (name: string) => ({ yen: 2970, taxIncluded: true, variant: listingVariant(name) });

  const cushion = 'インテグレート プロフィニッシュクッション 0 ライトオークル(12g)';
  assert.deepStrictEqual(listingCardLabels({ brand: 'インテグレート', name: cushion, shopPrice: shopPrice(cushion) }), {
    brand: 'インテグレート',
    name: 'プロフィニッシュクッション 0 ライトオークル',
  });
  // 詰替用：名前の「詰め替え」は残し、容量だけ外す（価格の横は「詰替用 400mL」）
  const diane = 'ダイアンボタニカル ボディミルク 無香料 詰め替え(400ml)【ダイアンボタニカル】';
  assert.deepStrictEqual(listingCardLabels({ brand: 'ダイアンボタニカル', name: diane, shopPrice: shopPrice(diane) }), {
    brand: 'ダイアンボタニカル',
    name: 'ボディミルク 無香料 詰め替え',
  });
  // かっこに入っていない容量・全角の容量・桁区切り
  assert.strictEqual(withoutShownSize('ボディミルク 250ml 無香料', { refill: false, size: '250mL' }), 'ボディミルク 無香料');
  assert.strictEqual(withoutShownSize('化粧水 1,000ml 大容量', listingVariant('化粧水 1,000ｍｌ 大容量')), '化粧水 大容量');
  assert.strictEqual(withoutShownSize('ローション【180mL】', { refill: false, size: '180mL' }), 'ローション');
  // 容量の前後の書き方（入り・約・内容量・×数）も一緒に外し、重なった区切りは1つにする
  const g12 = { refill: false, size: '12g' };
  assert.strictEqual(withoutShownSize('クッション 01(12g入り)', g12), 'クッション 01');
  assert.strictEqual(withoutShownSize('クッション 約12g 01', g12), 'クッション 01');
  assert.strictEqual(withoutShownSize('クッション 内容量:12g', g12), 'クッション');
  assert.strictEqual(withoutShownSize('クッション 12g×2', g12), 'クッション');
  assert.strictEqual(withoutShownSize('ローション / 180mL / 無香料', { refill: false, size: '180mL' }), 'ローション / 無香料');
  assert.strictEqual(withoutShownSize('ローション / 180mL', { refill: false, size: '180mL' }), 'ローション');
  assert.strictEqual(withoutShownSize('ローション 200ml (200ml)', { refill: false, size: '200mL' }), 'ローション');
  // ほかの数の桁区切り・英数字の語の中の数字は残す
  assert.strictEqual(withoutShownSize('ビタミンC 1,000mg配合 30ml', { refill: false, size: '30mL' }), 'ビタミンC 1,000mg配合');
  assert.strictEqual(withoutShownSize('ローション A10g 30ml', { refill: false, size: '30mL' }), 'ローション A10g');
  // 色番号・SPF などの数字は残す
  assert.strictEqual(withoutShownSize('UVミルク SPF50+ PA++++ 01 (30g)', { refill: false, size: '30g' }), 'UVミルク SPF50+ PA++++ 01');

  // 価格の横に容量が無い（容量が2つ・書いていない・価格が無い）なら、名前の容量を残す
  const twoSizes = 'やさしい ローション 200ml/500ml';
  assert.strictEqual(listingCardLabels({ brand: '', name: twoSizes, shopPrice: shopPrice(twoSizes) }).name, 'ローション 200ml/500ml');
  assert.strictEqual(listingCardLabels({ brand: 'インテグレート', name: cushion }).name, 'プロフィニッシュクッション 0 ライトオークル(12g)');
  assert.strictEqual(withoutShownSize('化粧水 (200ml)', { refill: true }), '化粧水 (200ml)');
  // 名前が容量だけなら元の名前
  assert.strictEqual(withoutShownSize('200ml', { refill: false, size: '200mL' }), '200ml');
});

test('202. Saved products that are not the form or sub-kind asked for don\'t stop the shop search: 「無香料のクレンジングバーム」 asks the shops and shows a shop balm before saved oils; loose saved products still fill a gap without web research (live 2026-11-22: three saved oils, 「バームタイプは見つからなかった」, shops never asked)', async () => {
  const { alternativeRequestFromText, findAlternatives, summarizeAlternatives } = await import('../../src/lib/services/alternatives-service');
  const { formProfile } = await import('../../src/lib/analyzer/product-form');
  const originalLog = console.log;
  const logs: string[] = [];
  const lastLine = () => JSON.parse(logs.filter((l) => l.startsWith('[alternatives] ')).at(-1)!.slice('[alternatives] '.length));
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  // 保存済みの、香料の無いクレンジングオイル3つ（本番の KV にある Web の製品の代わり）と、色の名前のリップ3つ
  const saved = (id: string, name: string, category: Product['category']) =>
    addProductToDynamicCache(verifiedProduct({ id, brand: 'テストセーブ', name, category, ingredients: SHOP_CLEAN_LIST.split('、') }));
  for (const n of ['A', 'B', 'C']) saved(`obf_t202_oil_${n}`, `テストセーブ クレンジングオイル ${n}`, 'cleanser');
  for (const n of ['01', '02', '03']) saved(`obf_t202_lip_${n}`, `テストセーブ リップモンスター ${n}`, 'lip');
  try {
    const balmReq = alternativeRequestFromText('無香料のクレンジングバーム')!;
    assert.strictEqual(balmReq.profile?.form, 'balm');

    // お店に、成分を読めるバームが1つある
    const balm = fakeShops([{ itemName: 'テストバーム クレンジングバーム 90g', itemCode: 'tb:1', itemCaption: shopCaption(SHOP_CLEAN_LIST), itemPrice: 1980 }]);
    const found = await withShopKeys(balm.fetchFn, () => findAlternatives(balmReq));
    const line = lastLine();
    // 保存済みのクレンジングはあるが、バームではない（合う数 0）ので、お店に聞いた
    assert.ok(line.saved >= 3, JSON.stringify(line));
    assert.strictEqual(line.fitting, 0);
    assert.ok(balm.requests.some((u) => u.hostname === 'openapi.rakuten.co.jp'), 'The shops are asked');
    assert.strictEqual(line.answeredBy, 'shop');
    // お店のバームが先、足りない分は保存済みの（バームでない）クレンジングで埋める。Web では探さない
    assert.strictEqual(found.products[0].id, 'shoptext_rakuten_tb:1', JSON.stringify(found.products.map((p) => p.id)));
    assert.strictEqual(found.products.length, 3);
    assert.ok(found.products.slice(1).every((p) => formProfile(p.name, 'cleanser').form !== 'balm'));
    assert.strictEqual(found.researched, false);
    assert.deepStrictEqual(found.credits, ['rakuten']);
    // バームを1つ見つけたので、「バームタイプは見つからなかった」とは言わない
    assert.ok(!summarizeAlternatives(balmReq, found.products, found.shopCheck).includes('バームタイプは見つからなかった'));

    // お店にバームが無くても、保存済みの製品で3件そろえば Web では探さない。成分表示の無い Yahoo! の JAN コードの商品も
    // 有料では調べない（有料の調べものを増やさない）
    const none = fakeShops([], [{ name: 'ナゾバーム クレンジングバーム', code: 'y_nb', url: 'https://store.shopping.yahoo.co.jp/s/nb.html', inStock: true, condition: 'new', brand: { name: 'ナゾ' }, janCode: '4900000000017' }]);
    const loose = await withShopKeys(none.fetchFn, () => findAlternatives(balmReq));
    assert.strictEqual(lastLine().shop.paidLookups, 0, JSON.stringify(lastLine().shop));
    assert.strictEqual(lastLine().shop.fetched.yahoo, 1);
    assert.ok(none.requests.some((u) => u.hostname === 'openapi.rakuten.co.jp'), 'The shops are still asked');
    assert.strictEqual(loose.products.length, 3);
    assert.strictEqual(loose.researched, false);
    assert.strictEqual(lastLine().answeredBy, 'saved');
    assert.deepStrictEqual(loose.credits, []);
    assert.ok(summarizeAlternatives(balmReq, loose.products, loose.shopCheck).includes('バームタイプは見つからなかったため'));

    // 形も下位の種類も頼まれていなければ、今までどおり保存済みの製品で3件そろえばお店に聞かない
    const anyForm = alternativeRequestFromText('無香料のクレンジング')!;
    assert.strictEqual(anyForm.profile?.form, undefined);
    const plain = fakeShops([]);
    const fromSaved = await withShopKeys(plain.fetchFn, () => findAlternatives(anyForm));
    assert.strictEqual(fromSaved.products.length, 3);
    assert.strictEqual(plain.requests.length, 0, 'Saved products answer without the shops');
    assert.strictEqual(lastLine().fitting, lastLine().saved);

    // 下位の種類（リップクリーム）：名前でリップクリームと分からない保存済みの製品は数えない
    const lipReq = alternativeRequestFromText('無香料のリップクリーム')!;
    assert.strictEqual(lipReq.subKind, 'lip_care');
    const lipShop = fakeShops([{ itemName: 'テストリップ 薬用リップクリーム 2g', itemCode: 'tl:1', itemCaption: shopCaption(SHOP_CLEAN_LIST) }]);
    const lips = await withShopKeys(lipShop.fetchFn, () => findAlternatives(lipReq));
    const lipLine = lastLine();
    assert.ok(lipLine.saved > lipLine.fitting, JSON.stringify(lipLine));
    assert.ok(lipLine.fitting < 3);
    assert.ok(lipShop.requests.some((u) => u.hostname === 'openapi.rakuten.co.jp'), 'The shops are asked for リップクリーム');
    // お店のリップクリームを出し、名前でリップクリームと分からない保存済みの製品は、空いた枠にも出さない
    // （docs/plans/alternatives-live-review-2026-11-23.md「Step 2」）
    const lipNames = lips.products.map((p) => p.name);
    assert.ok(lipNames.includes('テストリップ 薬用リップクリーム 2g'), JSON.stringify(lipNames));
    assert.ok(!lipNames.some((n) => n.startsWith('テストセーブ リップモンスター')), JSON.stringify(lipNames));
  } finally {
    console.log = originalLog;
  }
});

test('203. 「ノンケミカル」「ケミカルフリー」「紫外線吸収剤不使用」 avoid the UV absorbers (not 酸化チタン・酸化亜鉛), send ノンケミカル to the shops and say 「紫外線吸収剤」 in the reply; a bare 「ケミカル」 and 「ケミカルピーリング」 avoid nothing (live 2026-11-22: 「ノンケミカルの日焼け止めスティック」 avoided nothing)', async () => {
  const { alternativeRequestFromText, avoidedNames, shopTerms, summarizeAlternatives } = await import('../../src/lib/services/alternatives-service');
  const { findIngredientsInText } = await import('../../src/lib/services/chat-replies');
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  const absorbers = KNOWN_INGREDIENTS.filter((k) => k.category === 'uv_filter' && k.id !== 'titanium_dioxide' && k.id !== 'zinc_oxide').map((k) => k.id).sort();
  assert.ok(absorbers.length >= 5);

  for (const text of ['ノンケミカルの日焼け止めスティック', 'ケミカルフリーの日焼け止め', '紫外線吸収剤不使用の日焼け止め', '紫外線吸収剤が入っていない日焼け止め', '酸化チタン配合のノンケミカル日焼け止め']) {
    const req = alternativeRequestFromText(text)!;
    assert.deepStrictEqual(req.known.map((k) => k.id).sort(), absorbers, text);
    assert.deepStrictEqual(avoidedNames(req), ['紫外線吸収剤'], text);
    assert.deepStrictEqual(shopTerms(req), ['ノンケミカル'], text);
  }
  const stick = alternativeRequestFromText('ノンケミカルの日焼け止めスティック')!;
  assert.ok(summarizeAlternatives(stick, []).startsWith('「紫外線吸収剤」を含まない日焼け止めは'), summarizeAlternatives(stick, []));
  // 香料と一緒：まとまりの名前と、ほかの成分の名前
  assert.deepStrictEqual(avoidedNames(alternativeRequestFromText('ケミカルフリーで無香料の日焼け止め')!), ['紫外線吸収剤', '香料']);
  // まとまりの一部だけ（オキシベンゾンだけ）なら、その成分の名前
  assert.deepStrictEqual(avoidedNames(alternativeRequestFromText('オキシベンゾンが入っていない日焼け止め')!), ['オキシベンゾン-3']);
  // 「ケミカル」だけ・「ケミカルピーリング」は紫外線吸収剤ではない（成分の質問でも拾わない）
  assert.deepStrictEqual(findIngredientsInText('ケミカルの日焼け止めで荒れた', { includeNegated: true }), []);
  assert.deepStrictEqual(findIngredientsInText('ケミカルピーリングフリーの化粧水', { includeNegated: true }), []);
  assert.deepStrictEqual(findIngredientsInText('ノンケミカルって何？'), []);
  // 比較リストの候補成分の書き方（「オキシベンゾン」）でも、まとまりの成分は並べない
  const fromRoutine = {
    ...stick,
    avoid: [...stick.known.map((k) => ({ nameJa: k.id === 'oxybenzone' ? 'オキシベンゾン' : k.nameJa })), { nameJa: '香料' }],
  };
  assert.deepStrictEqual(avoidedNames(fromRoutine), ['紫外線吸収剤', '香料']);
  // アルコールは今までどおり成分を並べる
  assert.deepStrictEqual(avoidedNames(alternativeRequestFromText('アルコールフリーの化粧水')!), ['エタノール', 'イソプロパノール']);

  // 保存済みの日焼け止めから探すと、紫外線吸収剤を含む製品は出さない（酸化チタン・酸化亜鉛は出してよい）
  const base = ['水', 'BG', 'グリセリン', 'ジメチコン', 'シクロペンタシロキサン', 'フェノキシエタノール'];
  addProductToDynamicCache(verifiedProduct({ id: 'obf_t203_mineral', brand: 'テスト', name: 'テスト ミネラルUVミルク', category: 'sunscreen', ingredients: [...base, '酸化チタン', '酸化亜鉛'] }));
  addProductToDynamicCache(verifiedProduct({ id: 'obf_t203_chemical', brand: 'テスト', name: 'テスト UVジェル', category: 'sunscreen', ingredients: [...base, 'メトキシケイヒ酸エチルヘキシル'] }));
  const sunscreens = findSafeAlternatives(stick.avoid, [], 50, { category: 'sunscreen' });
  assert.ok(sunscreens.some((p) => p.id === 'obf_t203_mineral'), JSON.stringify(sunscreens.map((p) => p.id)));
  for (const p of sunscreens) {
    const absorber = p.ingredients.find((i) => absorbers.includes(findMatchingKnownIngredient(i)?.id ?? ''));
    assert.strictEqual(absorber, undefined, `${p.name} has ${absorber}`);
  }
});

test('204. A shop listing name drops the shop\'s tail after the product (the brand again and a stock code, a 楽天 genre name, the kind word repeated), so the card and Amazon/Qoo10 words name the product and two listings of one product show once (live 2026-11-22: the same ヴァセリン lotion twice, 「… 無香料 ヴァセリン ヴアセリンアドバンスムコウ400」 and 「… 無香料 ボディローション・ジェル」)', async () => {
  const { displayListingName, listingSearchName } = await import('../../src/lib/search/listing-name');
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const stockCode = 'ヴァセリン インテンシブケア アドバンスドリペア ボディローション 無香料　400ml ヴァセリン ヴアセリンアドバンスムコウ400';
  const genre = 'ヴァセリン インテンシブケア アドバンスドリペア ボディローション 無香料 400ml ボディローション・ジェル';
  for (const name of [stockCode, genre]) {
    assert.strictEqual(displayListingName(name, 'ヴァセリン'), 'インテンシブケア アドバンスドリペア ボディローション 無香料 400ml', name);
    assert.strictEqual(listingSearchName(name), 'ヴァセリン インテンシブケア アドバンスドリペア ボディローション 無香料', name);
  }
  // 種類の語のくり返し・3つ以上つないだジャンル名
  assert.strictEqual(listingSearchName('ユニリーバ ヴァセリン アドバンスドリペア ボディローション 大容量 400ml 無香料 ボディローション'), 'ユニリーバ ヴァセリン アドバンスドリペア ボディローション 大容量 無香料');
  assert.strictEqual(listingSearchName('ヴァセリン アドバンスド リペア ボディローション 500ml Vaseline ボディーローション・ミルク・トナー'), 'ヴァセリン アドバンスド リペア ボディローション Vaseline');
  // 名前のままのもの：最初の語のすぐ後のくり返し（間に1語）、種類の語の無い名前の「・」、名前の途中の「・」
  assert.strictEqual(listingSearchName('ミノン アミノモイスト ミノン 薬用 化粧水'), 'ミノン アミノモイスト ミノン 薬用 化粧水');
  assert.strictEqual(listingSearchName('ちふれ 化粧水・乳液 セット'), 'ちふれ 化粧水・乳液 セット');
  assert.strictEqual(listingSearchName('テスト ローズ・ラベンダー'), 'テスト ローズ・ラベンダー');
  assert.strictEqual(listingSearchName('キュレル 潤浸保湿 化粧水 III とてもしっとり 150ml'), 'キュレル 潤浸保湿 化粧水 III とてもしっとり');
  // 数字だけの語（色番号）はくり返しても外さない
  assert.strictEqual(listingSearchName('テスト クッション 0 ライトオークル 0'), 'テスト クッション 0 ライトオークル 0');
  // 何も残らなければ元の名前
  assert.strictEqual(listingSearchName('ローション'), 'ローション');

  // 同じ製品の2つの出品（説明の書き方が少し違う）は、1つだけ出す
  const shops = fakeShops([
    { itemName: stockCode, itemCode: 'va:1', itemCaption: shopCaption(SHOP_CLEAN_LIST), itemPrice: 980 },
    { itemName: genre, itemCode: 'va:2', itemCaption: shopCaption(`${SHOP_CLEAN_LIST}、トコフェロール`), itemPrice: 864 },
  ]);
  const result = await withShopKeys(shops.fetchFn, () =>
    findShopAlternatives({ category: 'toner', subKind: 'body_lotion', avoid: [{ nameJa: '香料' }], terms: ['無香料'], exclude: [], limit: 3 })
  );
  assert.deepStrictEqual(result.products.map((p) => p.id), ['shoptext_rakuten_va:1']);
  assert.strictEqual(result.counts.dropped.duplicate, 1);
});

test('205. A shop name drops a sale banner at its start (「BLACK FRIDAYはP2倍+2品同時購入で50円OFFクーポン」), shipping and search-tag brackets (「[★3営業日以内に出荷]」「[リップクリーム 高保湿 無香料]」), 「(国内正規品)」 and a site name after the product (「アットコスメ」), so the card shows the brand and product (live 2026-11-22: brand 「BLACK」, name 「FRIDAYは +2品同時購入で50円OFFクーポン …」)', async () => {
  const { displayListingName, listingSearchName } = await import('../../src/lib/search/listing-name');
  const { listingCardLabels } = await import('../../src/lib/display-brand');
  const card = (name: string) => listingCardLabels({ brand: 'ブランド未登録', name });

  const coupon = 'BLACK FRIDAYはP2倍+2品同時購入で50円OFFクーポン [★3営業日以内に出荷] POHO＋(ポホプラス) UV サン スティックタイプ 日焼け止め 14g (顔・からだ用) (SPF50+ PA++++) (ノンケミカル) (国内正規品)';
  assert.deepStrictEqual(card(coupon), { brand: 'POHO+(ポホプラス)', name: 'UV サン スティックタイプ 日焼け止め 14g (顔・からだ用) (SPF50+ PA++++) (ノンケミカル)' });
  assert.strictEqual(listingSearchName(coupon), 'POHO+ UV サン スティックタイプ 日焼け止め');
  // 「ポイント2倍!」の「!」も残さない。「(メール便L)」も外す
  const points = 'BLACK FRIDAYはポイント2倍! [★3営業日以内に出荷] POHO＋(ポホプラス) UV リップヴァーム 3.5g SPF50+リップ専用日焼け止め (SPF50+ PA++++) (メール便L) (国内正規品)';
  assert.strictEqual(displayListingName(points), 'POHO+(ポホプラス) UV リップヴァーム 3.5g SPF50+リップ専用日焼け止め (SPF50+ PA++++)');
  assert.strictEqual(listingSearchName(points), 'POHO+ UV リップヴァーム SPF50+リップ専用日焼け止め');

  // 3語以上の [] は検索用の語
  assert.strictEqual(displayListingName('アベンヌ 薬用リップケア モイスト リップクリーム 敏感肌用 保湿 無香料 [リップクリーム 高保湿 無香料]', 'アベンヌ'), '薬用リップケア モイスト'); // 種類の名前だけの語から後ろの検索用の語も外す（217）
  assert.strictEqual(
    displayListingName('ヴァセリン インテンシブケア アドバンスドリペア ボディローション 無香料(400ml)【ヴァセリン(Vaseline)】[ワセリン ボディクリーム 保湿 敏感肌 乾燥肌 大容量]', 'ヴァセリン'),
    'インテンシブケア アドバンスドリペア ボディローション 無香料(400ml)'
  );
  // クチコミサイトの名前より後ろは名前ではない
  const atCosme = 'メンソレータム リップベビーナチュラル 無香料 リップクリーム アットコスメ';
  assert.strictEqual(displayListingName(atCosme, 'メンソレータム'), 'リップベビーナチュラル 無香料 リップクリーム');
  assert.strictEqual(listingSearchName(atCosme), 'メンソレータム リップベビーナチュラル 無香料 リップクリーム');
  assert.strictEqual(listingSearchName('テスト 化粧水 @cosme ベストコスメ'), 'テスト 化粧水');

  // 名前のままのもの：色番号の []（1語・2語）、名前の途中のクーポンの語、売り文句だけの名前
  assert.strictEqual(displayListingName('ケイト リップモンスター [01]'), 'ケイト リップモンスター [01]');
  assert.strictEqual(displayListingName('インテグレート ファンデ [01 ライトベージュ]'), 'インテグレート ファンデ [01 ライトベージュ]');
  assert.strictEqual(listingSearchName('キュレル 化粧水 クーポン対象 150ml'), 'キュレル 化粧水 クーポン対象');
  assert.strictEqual(listingSearchName('クーポン 50円OFF'), 'クーポン 50円OFF');
  // 成分の言い方の () は残す
  assert.strictEqual(displayListingName('テスト UVミルク (SPF50+ PA++++)'), 'テスト UVミルク (SPF50+ PA++++)');
  // 色の名前の []：英語の語の中の off・sale、3語でも種類の語の無いもの
  for (const shade of ['[Coffee Brown]', '[Off White]', '[Toffee]', '[N 21 ナチュラルベージュ]', '[01 ピュアベージュ 明るい肌色]', '[SPF50+ PA++++ 14g]']) {
    assert.strictEqual(displayListingName(`テスト リップ ${shade}`), `テスト リップ ${shade}`, shade);
  }
  // 売り方の [] は、語の中ではなく売り方の言い方のときだけ
  assert.strictEqual(displayListingName('テスト リップ [10%OFF]'), 'テスト リップ');
  assert.strictEqual(displayListingName('テスト リップ [SALE]'), 'テスト リップ');
});

test('206. When few alternatives are shown, the reply says how many readable listings were other listings of a product already found (live 2026-11-22: 「全成分表示を読めたのは9件」 with 2 cards and no reason for the other 7)', async () => {
  const { alternativeRequestFromText, summarizeAlternatives } = await import('../../src/lib/services/alternatives-service');
  const req = alternativeRequestFromText('無香料のボディローション')!;
  const shown = [1, 2].map((i) => verifiedProduct({ id: `shoptext_rakuten_d:${i}`, name: `テスト${i} ボディローション 無香料`, category: 'toner', ingredientSource: 'shop_listing' }));
  const reply = summarizeAlternatives(req, shown, { checked: 28, readable: 9, rejected: 0, otherKind: 0, unrated: 0, duplicate: 7 });
  assert.ok(reply.includes('お店の商品28件を確かめましたが、全成分表示を読めたのは9件でした。そのうち7件は、見つけた商品と同じ製品の別の出品でした。'), reply);
  // 理由が複数あれば並べる
  const both = summarizeAlternatives(req, shown, { checked: 28, readable: 9, rejected: 2, otherKind: 0, unrated: 0, duplicate: 5 });
  assert.ok(both.includes('そのうち2件は、避けたい成分か刺激になりやすい成分を含んでいました。5件は、見つけた商品と同じ製品の別の出品でした。'), both);
  // 同じ製品が無ければ今までどおり
  const none = summarizeAlternatives(req, shown, { checked: 28, readable: 2, rejected: 0, otherKind: 0, unrated: 0, duplicate: 0 });
  assert.ok(none.includes('全成分表示を読めたのは2件でした。\n\n'), none);

  // 実際のお店の数：見つけた製品の別の出品だけを重複と数える。説明を読んでいない Yahoo! の商品どうしが同じ JAN コードでも、
  // どちらも見つかっていなければ重複ではない（成分表示なし）
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const yahoo = (code: string) => ({ name: 'ナゾ ボディローション 無香料', code, url: `https://store.shopping.yahoo.co.jp/s/${code}.html`, inStock: true, condition: 'new', brand: { name: 'ナゾ' }, janCode: '4900000000024' });
  const shops = fakeShops(
    [
      { itemName: 'テスト1 ボディローション 無香料 200ml', itemCode: 'd:1', itemCaption: shopCaption(SHOP_CLEAN_LIST) },
      { itemName: '【公式】テスト1 ボディローション 無香料 400ml', itemCode: 'd:2', itemCaption: shopCaption(SHOP_CLEAN_LIST) },
    ],
    [yahoo('y1'), yahoo('y2')]
  );
  const result = await withShopKeys(shops.fetchFn, () =>
    findShopAlternatives({ category: 'toner', subKind: 'body_lotion', avoid: [{ nameJa: '香料' }], terms: ['無香料'], exclude: [], limit: 3, allowPaidLookups: false })
  );
  assert.deepStrictEqual(result.products.map((p) => p.id), ['shoptext_rakuten_d:1']);
  // 楽天の2つ目は見つけた製品の別の出品（容量違い）。Yahoo! の2つは、どちらも見つかっていないので成分表示なし
  assert.strictEqual(result.counts.dropped.duplicate, 1, JSON.stringify(result.counts));
  assert.strictEqual(result.counts.noListByShop.yahoo, 2, JSON.stringify(result.counts));
});

test('207. One product saved under its brand and under the company that makes it is one product when the full lists match and one name contains the other (live 2026-11-23: ミノン 「アミノモイスト モイストチャージ ミルク」 and 第一三共ヘルスケア 「モイストチャージ ミルク」 shown as two alternatives)', async () => {
  const { isSameProduct } = await import('../../src/lib/search/product-identity');
  const brandRecord = { id: 'web_t207_brand', brand: 'ミノン', name: 'ミノン アミノモイスト モイストチャージ ミルク / 本体 / 100g / 無香料', ingredients: T207_LIST };
  const makerRecord = { id: 'web_t207_maker', brand: '第一三共ヘルスケア', name: 'モイストチャージ ミルク', ingredients: T207_LIST };
  assert.ok(isSameProduct(brandRecord, makerRecord));
  assert.ok(isSameProduct(makerRecord, brandRecord));
  // 全成分が違えば別の製品
  assert.ok(!isSameProduct(brandRecord, { ...makerRecord, ingredients: [...T207_LIST.slice(0, 7), 'エタノール', '香料', 'カルボマー'] }));
  // どちらも会社名でないブランド：同じ名前・同じ全成分でも別のブランドの製品
  assert.ok(!isSameProduct({ ...brandRecord, brand: 'テストエー', name: 'テストエー モイストチャージ ミルク' }, { ...makerRecord, brand: 'テストビー', name: 'テストビー モイストチャージ ミルク' }));
  // 含まれる名前が一般的すぎる（「ハンドクリーム」）なら、会社名でも同じにしない
  assert.ok(!isSameProduct({ id: 'a', brand: '花王', name: 'ハンドクリーム', ingredients: T207_LIST }, { id: 'b', brand: 'キュレル', name: 'キュレル 潤浸保湿 ハンドクリーム', ingredients: T207_LIST }));
});

test('208. A product that isn\'t the sub-kind asked for doesn\'t fill an empty slot: for 「アルコールフリーのオールインワンジェル」 a saved petroleum jelly isn\'t shown even when the shops find only one (live 2026-11-23: a saved ヴァセリン ピュアスキンジェリー filled the third slot)', async () => {
  const { alternativeRequestFromText, findAlternatives } = await import('../../src/lib/services/alternatives-service');
  const req = alternativeRequestFromText('アルコールフリーのオールインワンジェル')!;
  assert.deepStrictEqual([req.category, req.subKind], ['cream', 'all_in_one']);
  addProductToDynamicCache(verifiedProduct({ id: 'obf_t208_jelly', brand: 'テストセーブ', name: 'テストセーブ ピュアスキンジェリー', category: 'cream', ingredients: T207_LIST }));
  const shops = fakeShops([{ itemName: 'テストワン オールインワンジェル 100g', itemCode: 'ai:1', itemCaption: shopCaption(SHOP_CLEAN_LIST) }]);
  const originalLog = console.log;
  console.log = () => {};
  try {
    const found = await withShopKeys(shops.fetchFn, () => findAlternatives({ ...req, allowPaidLookups: false }));
    const ids = found.products.map((p) => p.id);
    assert.ok(ids.includes('shoptext_rakuten_ai:1'), JSON.stringify(ids));
    assert.ok(!ids.includes('obf_t208_jelly'), JSON.stringify(ids));
    // 出したのはすべて名前でオールインワンと分かる製品
    for (const p of found.products) assert.match(p.name.normalize('NFKC'), /オールインワン/, p.name);
  } finally {
    console.log = originalLog;
  }
});

test('209. When none of the shown products is the requested body-care form, the reply names what it shows: three ボディミルク for 「ボディクリーム」 say ボディミルク, and mixed forms say ボディケア用品 (live 2026-11-23: 「ボディクリームを3件見つけました」 over three ボディミルク)', async () => {
  const { alternativeRequestFromText, summarizeAlternatives } = await import('../../src/lib/services/alternatives-service');
  const req = alternativeRequestFromText('無香料のボディクリーム')!;
  assert.deepStrictEqual([req.category, req.subKind, req.profile?.form], ['cream', 'body', 'cream']);
  const product = (name: string) => verifiedProduct({ id: `t209_${name}`, name, category: 'cream' });
  const milks = summarizeAlternatives(req, ['テストA ボディミルク', 'テストB ボディミルク', 'テストC ボディミルク'].map(product));
  assert.ok(milks.startsWith('「香料」を含まないボディミルクを3件見つけました。'), milks);
  assert.ok(milks.includes('ボディクリームは見つからなかったため、ボディミルクを表示しています。'), milks);
  const mixed = summarizeAlternatives(req, ['テストA ボディミルク', 'テストB ボディジェル'].map(product));
  assert.ok(mixed.startsWith('「香料」を含まないボディケア用品を2件見つけました。'), mixed);
  assert.ok(mixed.includes('ボディクリームは見つからなかったため、ほかのタイプのボディケア用品を表示しています。'), mixed);
  // クリームがあれば今までどおり
  const creams = summarizeAlternatives(req, ['テストA ボディクリーム', 'テストB ボディミルク'].map(product));
  assert.ok(creams.startsWith('「香料」を含まないボディクリームを2件') && !creams.includes('見つからなかった'), creams);
  // からだ用でない種類は今までどおり（バームが無ければ「バームタイプは見つからなかった」）
  const balm = alternativeRequestFromText('無香料のクレンジングバーム')!;
  const oils = summarizeAlternatives(balm, [verifiedProduct({ id: 't209_oil', name: 'テスト クレンジングオイル', category: 'cleanser' })]);
  assert.ok(oils.includes('バームタイプは見つからなかったため、ほかのタイプのクレンジングを表示しています。'), oils);
});

test('210. Brand lines and names: a company brand field (ユニリーバ・ジャパン・CM) shows the brand in the name (ヴァセリン), a 松山油脂 listing shows 松山油脂 and drops it from the end of the name, 「本体」 between separators goes without leaving 「/ /」, and a list of kinds after the product is cut (live 2026-11-23)', async () => {
  const { listingCardLabels } = await import('../../src/lib/display-brand');
  const { listingSearchName } = await import('../../src/lib/search/listing-name');
  const k = (brand: string, name: string) => new URL(buildAmazonAffiliateUrl(brand, name)).searchParams.get('k');

  assert.deepStrictEqual(listingCardLabels({ brand: 'ユニリーバ・ジャパン・CM', name: 'ヴァセリン オリジナル ピュアスキンジェリー 40g' }), { brand: 'ヴァセリン', name: 'オリジナル ピュアスキンジェリー 40g' });
  assert.strictEqual(k('ユニリーバ・ジャパン・CM', 'ヴァセリン オリジナル ピュアスキンジェリー 40g'), 'ヴァセリン オリジナル ピュアスキンジェリー');
  const matsuyama = '肌をうるおす 保湿乳液 詰替 うるおい スキンケア 乾燥肌 敏感肌 リフィル セラミド 松山油脂';
  assert.deepStrictEqual(listingCardLabels({ brand: '松山油脂', name: matsuyama }), { brand: '松山油脂', name: '肌をうるおす 保湿乳液 詰替 うるおい スキンケア 乾燥肌 敏感肌 リフィル セラミド' });

  // 「本体」：区切りの間・区切りに付いたもの。区切りの重なりと端の区切りを残さない
  assert.deepStrictEqual(listingCardLabels({ brand: 'ミノン', name: 'ミノン アミノモイスト モイストチャージ ミルク / 本体 / 100g / 無香料' }), { brand: 'ミノン', name: 'アミノモイスト モイストチャージ ミルク / 100g / 無香料' });
  assert.deepStrictEqual(listingCardLabels({ brand: '', name: 'ANTI-SIGNAL ホワイトクエスト 本体/無香料 20g アイクリーム' }), { brand: 'ANTI-SIGNAL', name: 'ホワイトクエスト 無香料 20g アイクリーム' });
  assert.strictEqual(listingSearchName('ANTI-SIGNAL ホワイトクエスト 無香料/本体 アイクリーム'), 'ANTI-SIGNAL ホワイトクエスト 無香料 アイクリーム');
  // 空白に挟まれた区切り・数の間の区切り・語の中の「本体」は残す
  assert.deepStrictEqual(listingCardLabels({ brand: '', name: '肌ラボ / 極潤ヒアルロン液 / 170ml' }), { brand: '肌ラボ', name: '極潤ヒアルロン液 / 170ml' });
  assert.deepStrictEqual(listingCardLabels({ brand: 'テスト', name: 'テスト 化粧水 200ml/500ml' }), { brand: 'テスト', name: '化粧水 200ml/500ml' });
  assert.deepStrictEqual(listingCardLabels({ brand: 'テスト', name: 'テスト 本体用 ボトル' }), { brand: 'テスト', name: '本体用 ボトル' });

  // 種類の語が3つ以上続くところから後ろ（効能を並べた語）
  const allInOne = 'ベールアンドコー オールインワンジェル 化粧水 美容液 乳液 クリーム ヒト型セラミド 保湿 界面活性剤フリー 無香料 日本製';
  assert.strictEqual(listingSearchName(allInOne), 'ベールアンドコー オールインワンジェル');
  assert.deepStrictEqual(listingCardLabels({ brand: '', name: allInOne }), { brand: 'ベールアンドコー', name: 'オールインワンジェル' });
  // 種類の語が2つまで・前に種類の語が無いときは残す
  assert.strictEqual(listingSearchName('テスト ジェル 化粧水 美容液'), 'テスト ジェル 化粧水 美容液');
  assert.strictEqual(listingSearchName('化粧水 美容液 乳液 テスト'), '化粧水 美容液 乳液 テスト');
});

test('211. A 楽天 card gets a link to the same item on Yahoo!ショッピング: the Yahoo! item found on 楽天 by its JAN code, or a Yahoo! item whose JAN the 楽天 listing carries and whose name and variant agree; not a set or another variant (request 2026-11-23)', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const jan = '4900000000031';
  const rakuten = [{ itemName: 'テストワン うるおい 化粧水 しっとり 150ml', itemCode: 'tw:1', itemCaption: `${shopCaption(SHOP_CLEAN_LIST)}<br>JANコード：${jan}`, itemPrice: 1650 }];
  const hit = (code: string, name: string, janCode = jan) => ({ name, code, url: `https://store.shopping.yahoo.co.jp/tw/${code}.html`, inStock: true, condition: 'new', brand: { name: 'テストワン' }, janCode });
  const search = (yahooHits: unknown[]) =>
    withShopKeys(fakeShops(rakuten, yahooHits).fetchFn, () =>
      findShopAlternatives({ category: 'toner', avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit: 1, allowPaidLookups: false })
    );

  // セット・別の型（さっぱり）・別の JAN コードは使わず、同じ商品の出品にリンクする
  const linked = await search([
    hit('set', 'テストワン うるおい 化粧水 しっとり 2個セット'),
    hit('other', 'テストワン うるおい 化粧水 さっぱり'),
    hit('jan', 'テストワン うるおい 化粧水 しっとり', '4900000000048'),
    hit('ok', 'テストワン うるおい 化粧水 しっとり'),
  ]);
  assert.deepStrictEqual(linked.products.map((p) => p.id), ['shoptext_rakuten_tw:1']);
  assert.deepStrictEqual(linked.products[0].yahooLink, { href: 'https://store.shopping.yahoo.co.jp/tw/ok.html', sponsored: false });
  assert.deepStrictEqual(linked.credits, ['rakuten', 'yahoo']);
  // 同じ商品が Yahoo! に無ければ、リンクもクレジットも楽天だけ
  const alone = await search([hit('other', 'テストワン うるおい 化粧水 さっぱり')]);
  assert.strictEqual(alone.products[0].yahooLink, undefined);
  assert.deepStrictEqual(alone.credits, ['rakuten']);

  // カード：両方あるときは店の名前のボタン、Yahoo! だけ https を確かめて出す。共有するリストには入れない
  const { readFileSync } = await import('node:fs');
  const card = readFileSync('src/components/chat/ProductSuggestionCard.tsx', 'utf8');
  assert.match(card, /yahooLink \? '楽天市場で見る' : '販売ページを見る'/);
  assert.match(card, /const yahooLink = isAlternatives && showableShopLink\(p\.yahooLink\) \? p\.yahooLink : null;/);
  assert.match(card, /Yahoo!ショッピングで見る/);
  // 端末に保存するとき・書き出すときは、お店のその時だけの情報（価格・販売ページ・Yahoo! の出品）を外す
  const { parseUsable, serializeUsable, withoutShopData } = await import('../../src/lib/usable-products');
  const withShop = verifiedProduct({
    id: 't211_saved',
    shopPrice: { yen: 1650, taxIncluded: true },
    shopLink: { href: 'https://hb.afl.rakuten.co.jp/x', sponsored: true },
    yahooLink: { href: 'https://store.shopping.yahoo.co.jp/x.html', sponsored: false },
  });
  const stripped = withoutShopData(withShop);
  assert.ok(!('shopPrice' in stripped) && !('shopLink' in stripped) && !('yahooLink' in stripped));
  assert.strictEqual(withShop.yahooLink?.href, 'https://store.shopping.yahoo.co.jp/x.html', 'The shown product is not changed');
  const saved = serializeUsable([{ product: withShop, addedAt: 1, inUse: true }]);
  assert.ok(!saved.includes('yahoo') && !saved.includes('rakuten') && !saved.includes('1650'), saved);
  // 前に保存したお店の情報も、読むときに外す
  const old = JSON.stringify([{ product: withShop, addedAt: 1, inUse: true }]);
  assert.ok(!('yahooLink' in parseUsable(old)[0].product) && !('shopLink' in parseUsable(old)[0].product));
  assert.match(readFileSync('src/lib/routine-share.ts', 'utf8'), /const copy = withoutShopData\(p\);/);
  const { isValidProduct } = await import('../../src/lib/product-validation');
  const base = verifiedProduct({ id: 't211' });
  assert.ok(isValidProduct({ ...base, yahooLink: { href: 'https://store.shopping.yahoo.co.jp/x.html', sponsored: true } }));
  assert.ok(!isValidProduct({ ...base, yahooLink: { href: 'javascript:alert(1)', sponsored: false } }));
});

test('212. Review and live fixes for 207–211: a shop listing of a product already shown from the saved pool isn\'t shown again (live 2026-11-23: ミノン milk saved as 「アミノモイスト モイストチャージ ミルク / 本体 / 100g / 無香料」 and on 楽天 as 「ミノンアミノモイストモイストチャージミルク」), a contained name with a different variant mark stays separate, and registeredMatcher agrees with isSameProduct', async () => {
  const { isSameProduct, registeredMatcher, isRegisteredProduct } = await import('../../src/lib/search/product-identity');
  const { alternativeRequestFromText, findAlternatives } = await import('../../src/lib/services/alternatives-service');
  // 同じブランド：全成分が同じで、一方の名前がもう一方を含む（容量・「本体」・「無香料」を足した名前）
  const savedMinon = { id: 'web_t212_minon', brand: 'ミノン / MINON', name: 'アミノモイスト モイストチャージ ミルク / 本体 / 100g / 無香料', ingredients: T207_LIST };
  const shopMinon = { id: 'shoptext_rakuten_t212', brand: 'ミノン', name: 'ミノンアミノモイストモイストチャージミルク', ingredients: T207_LIST };
  assert.ok(isSameProduct(savedMinon, shopMinon));
  // 本番の楽天の商品名（容量・【】・かっこの検索用の語つき。live 2026-11-23、d584c96 の後も2枚出ていた）
  const rakutenName = 'ミノンアミノモイストモイストチャージミルク(100g)【MINON(ミノン)】[敏感肌 乾燥肌 低刺激 アミノ酸 保湿 乳液 濃厚]';
  assert.ok(isSameProduct(savedMinon, { ...shopMinon, name: rakutenName }));
  // 全成分が違えば別
  assert.ok(!isSameProduct(savedMinon, { ...shopMinon, ingredients: [...T207_LIST.slice(0, 7), 'エタノール', '香料', 'カルボマー'] }));
  // 型の印（I・II・数字）が後に続く名前は、全成分が同じでも別の型
  const lotionI = { id: 'l1', brand: 'テストセーブ', name: 'テストセーブ モイストリペア ローション I', ingredients: T207_LIST };
  assert.ok(!isSameProduct(lotionI, { ...lotionI, id: 'l2', name: 'テストセーブ モイストリペア ローション II とてもしっとり' }));
  assert.ok(!isSameProduct({ ...lotionI, name: 'テストセーブ スネイル9 エッセンス' }, { ...lotionI, id: 'l3', name: 'テストセーブ スネイル96 エッセンス' }));
  // 登録した製品の除き方（registeredMatcher）も isSameProduct と同じ（会社名で登録した製品の、ブランドの名前の同じ製品）
  const registeredMaker = { id: 'web_t212_maker', brand: '第一三共ヘルスケア', name: 'モイストチャージ ミルク', ingredients: T207_LIST };
  const brandRecord = { id: 'web_t212_brand', brand: 'ミノン', name: 'ミノン アミノモイスト モイストチャージ ミルク', ingredients: T207_LIST };
  assert.ok(isRegisteredProduct(brandRecord, [registeredMaker]));
  assert.ok(registeredMatcher([registeredMaker])(brandRecord));
  assert.ok(!registeredMatcher([registeredMaker])({ ...brandRecord, ingredients: [...T207_LIST.slice(0, 7), 'エタノール', '香料', 'カルボマー'] }));

  // 代わりの商品：保存済みの製品と同じお店の出品は出さない
  addProductToDynamicCache(verifiedProduct({ ...savedMinon, country: 'JP', category: 'cream', ingredients: SHOP_CLEAN_LIST.split('、') }));
  const req = alternativeRequestFromText('無香料の乳液')!;
  const shops = fakeShops([
    { itemName: 'ミノンアミノモイストモイストチャージミルク(100g)【MINON(ミノン)】[敏感肌 乾燥肌 低刺激 アミノ酸 保湿 乳液 濃厚]', itemCode: 't212:1', itemCaption: shopCaption(SHOP_CLEAN_LIST), itemPrice: 2310 },
  ]);
  const originalLog = console.log;
  console.log = () => {};
  try {
    // 本番と同じ形：保存済みの製品は3つ（乳液と分かるのはミノンだけ。ほかの2つは名前で乳液と分からない）なので、お店に聞き、
    // お店の結果と合わせて3件に届くので Web には進まない（Web の段は同じ製品を除いていた）
    for (const n of ['A', 'B']) addProductToDynamicCache(verifiedProduct({ id: `obf_t212_loose_${n}`, brand: 'テストセーブ', name: `テストセーブ モイストベース ${n}`, category: 'cream', ingredients: SHOP_CLEAN_LIST.split('、') }));
    const keep = new Set(['web_t212_minon', 'obf_t212_loose_A', 'obf_t212_loose_B']);
    const others = COSMETICS_DATABASE.map((p) => p.id).filter((id) => !keep.has(id));
    const found = await withShopKeys(shops.fetchFn, () => findAlternatives({ ...req, excludeIds: others, allowPaidLookups: false }));
    assert.ok(shops.requests.some((u) => u.hostname === 'openapi.rakuten.co.jp'), 'The shops are asked');
    const ids = found.products.map((p) => p.id);
    assert.ok(ids.includes('web_t212_minon'), JSON.stringify(ids));
    assert.ok(!ids.includes('shoptext_rakuten_t212:1'), JSON.stringify(ids));
  } finally {
    console.log = originalLog;
  }
});

test('213. The shop search drops a listing of a saved card\'s product while it is still looking, so another listing can take the slot and the reply counts it as a duplicate (live 2026-11-23 after 8193f7a: 「パラベンフリーの乳液」 showed 2 cards and the dropped ミノン listing was counted nowhere)', async () => {
  const { alternativeRequestFromText, findAlternatives, summarizeAlternatives } = await import('../../src/lib/services/alternatives-service');
  const saved = { id: 'web_t213_minon', brand: 'ミノン / MINON', name: 'アミノモイスト モイストチャージ ミルク / 本体 / 100g / 無香料' };
  addProductToDynamicCache(verifiedProduct({ ...saved, category: 'cream', ingredients: SHOP_CLEAN_LIST.split('、') }));
  for (const n of ['A', 'B']) addProductToDynamicCache(verifiedProduct({ id: `obf_t213_loose_${n}`, brand: 'テストセーブ', name: `テストセーブ モイストベース ${n}`, category: 'cream', ingredients: SHOP_CLEAN_LIST.split('、') }));
  const keep = new Set([saved.id, 'obf_t213_loose_A', 'obf_t213_loose_B']);
  const others = COSMETICS_DATABASE.map((p) => p.id).filter((id) => !keep.has(id));
  const req = { ...alternativeRequestFromText('無香料の乳液')!, excludeIds: others, allowPaidLookups: false };
  const minonListing = { itemName: 'ミノンアミノモイストモイストチャージミルク(100g)【MINON(ミノン)】[敏感肌 乾燥肌 低刺激 アミノ酸 保湿 乳液 濃厚]', itemCode: 't213:1', itemCaption: shopCaption(SHOP_CLEAN_LIST) };
  const other = (i: number, extra: string) => ({ itemName: `テストミルク${i} うるおい 乳液 150ml`, itemCode: `t213:${i}`, itemCaption: shopCaption(`${SHOP_CLEAN_LIST}、${extra}`) });
  const logs: string[] = [];
  const originalLog = console.log;
  console.log = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
  try {
    // ミノンの出品が先に来ても外し、次の出品で2つの枠を埋める
    const full = await withShopKeys(fakeShops([minonListing, other(2, 'トレハロース'), other(3, 'キサンタンガム')]).fetchFn, () => findAlternatives(req));
    assert.deepStrictEqual(full.products.map((p) => p.id), [saved.id, 'shoptext_rakuten_t213:2', 'shoptext_rakuten_t213:3']);
    const line = JSON.parse(logs.filter((l) => l.startsWith('[alternatives] ')).at(-1)!.slice('[alternatives] '.length));
    assert.strictEqual(line.shop.dropped.duplicate, 1, JSON.stringify(line.shop));

    // 足りないときは、返答が外した出品を数える（読めた数と出した数の差を説明する）
    const short = await withShopKeys(fakeShops([minonListing, other(2, 'トレハロース')]).fetchFn, () => findAlternatives(req));
    assert.deepStrictEqual(short.products.map((p) => p.id), [saved.id, 'shoptext_rakuten_t213:2']);
    assert.strictEqual(short.shopCheck?.duplicate, 1);
    const reply = summarizeAlternatives(req, short.products, short.shopCheck);
    assert.ok(reply.includes('1件は、見つけた商品と同じ製品の別の出品でした'), reply);
  } finally {
    console.log = originalLog;
  }
});

test('214. The [alternatives] log counts why a 楽天 card got no Yahoo! link: the 楽天 listing states no JAN, no Yahoo! item has it, or the Yahoo! item is a set, has another name or another variant; linked cards are counted too, and the counts add up', async () => {
  const { findShopAlternatives } = await import('../../src/lib/services/shop-alternatives');
  const jan = (n: number) => `49000000001${String(n).padStart(2, '0')}`;
  const extras = ['トレハロース', 'ヒアルロン酸Na', 'キサンタンガム', 'クエン酸', 'トコフェロール', 'アラントイン'];
  const rakuten = ['エー', 'ビー', 'シー', 'ディー', 'イー', 'エフ'].map((b, i) => ({
    itemName: `テスト${b} うるおい 化粧水${i === 2 ? ' しっとり' : ''} 150ml`,
    itemCode: `y214:${i}`,
    // 1件目は JAN コードを書いていない
    itemCaption: `${shopCaption(`${SHOP_CLEAN_LIST}、${extras[i]}`)}${i === 0 ? '' : `<br>JANコード：${jan(i)}`}`,
  }));
  const hit = (code: string, name: string, janCode: string) => ({ name, code, url: `https://store.shopping.yahoo.co.jp/t/${code}.html`, inStock: true, condition: 'new', brand: { name: name.split(' ')[0] }, janCode });
  const yahooHits = [
    // 2件目（ビー）の JAN コードの商品は無い
    hit('c', 'テストシー うるおい 化粧水 さっぱり', jan(2)),
    hit('d', 'テストディー うるおい 化粧水 2個セット', jan(3)),
    hit('e', 'テストイー モイスト 乳液', jan(4)),
    hit('f', 'テストエフ うるおい 化粧水', jan(5)),
  ];
  const result = await withShopKeys(fakeShops(rakuten, yahooHits).fetchFn, () =>
    findShopAlternatives({ category: 'toner', avoid: [{ nameJa: '香料' }], terms: [], exclude: [], limit: 6, allowPaidLookups: false })
  );
  assert.strictEqual(result.products.length, 6, JSON.stringify(result.products.map((p) => p.id)));
  assert.deepStrictEqual(result.counts.yahooLink, { rakutenShown: 6, linked: 1, why: { noJan: 1, noYahoo: 1, set: 1, name: 1, variant: 1 } });
  assert.deepStrictEqual(result.products.filter((p) => p.yahooLink).map((p) => p.id), ['shoptext_rakuten_y214:5']);
  const { rakutenShown, linked, why } = result.counts.yahooLink;
  assert.strictEqual(rakutenShown, linked + Object.values(why).reduce((a, b) => a + b, 0));
  // 数と決まった語だけ（JAN コード・名前は入らない）
  assert.ok(!JSON.stringify(result.counts).includes('4900000000'));
});

test('215. Alternative cards get a 「Yahoo!ショッピングで探す」 search link like 「Qoo10で探す」: the ValueCommerce MyLink for Yahoo!ショッピング around the search page, the same search words as Qoo10, no impression image, sponsored and inside the PR area, and the privacy policy names the search page (owner 2026-11-23)', async () => {
  const { buildYahooAffiliateUrl, buildYahooSearchUrl, YAHOO_MYLINK_SEARCH } = await import('../../src/lib/services/yahoo-search-affiliate');
  const { buildQoo10SearchUrl } = await import('../../src/lib/services/qoo10-affiliate');
  const { readFileSync } = await import('node:fs');
  const read = (file: string) => readFileSync(file, 'utf8');
  assert.strictEqual(YAHOO_MYLINK_SEARCH, 'https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=3784886&pid=892728177&vc_url=https%3A%2F%2Fshopping.yahoo.co.jp%2Fsearch%3Fp%3D');
  // wrangler.toml の販売ページのリンクと同じ広告（sid・pid）
  assert.ok(read('wrangler.toml').includes('YAHOO_AFFILIATE_LINK_TEMPLATE = "https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=3784886&pid=892728177&vc_url={url}"'));

  // 検索語は Qoo10 と同じ（飾り・容量・検索用の語を外し、先頭の4語。会社名の brand 欄は名前の中のブランド）
  const p = (url: string | null) => new URL(url!).searchParams.get('p');
  const q = (url: string | null) => new URL(url!).searchParams.get('keyword');
  for (const [brand, name] of [
    ['キュレル', '【公式】キュレル 潤浸保湿 化粧水 III とてもしっとり 150ml 送料無料'],
    ['第一三共ヘルスケア株式会社', 'ミノン アミノモイスト モイストチャージ ミルク'],
    ['', 'ミノンアミノモイストモイストチャージミルク(100g)【MINON(ミノン)】[敏感肌 乾燥肌 低刺激 アミノ酸 保湿 乳液 濃厚]'],
  ]) {
    assert.strictEqual(p(buildYahooSearchUrl(brand, name)), q(buildQoo10SearchUrl(brand, name)), name);
  }
  assert.strictEqual(buildYahooSearchUrl('', '化粧水'), 'https://shopping.yahoo.co.jp/search?p=%E5%8C%96%E7%B2%A7%E6%B0%B4');
  // 検索語が作れなければリンクを出さない
  assert.strictEqual(buildYahooAffiliateUrl('ニベア', '【公式】 500ml'), null, 'Name is all decoration');
  assert.strictEqual(buildYahooAffiliateUrl('ニベア', 'ニベア'), null, 'Brand only');
  assert.strictEqual(buildYahooAffiliateUrl('', ''), null, 'Empty');
  assert.strictEqual(buildYahooAffiliateUrl('ブランド未登録', '製品 (JAN: 4901234567894)'), null, 'Placeholder name');
  assert.doesNotThrow(() => buildYahooAffiliateUrl('ブランド', '化粧水 \uD83D'), 'A lone surrogate does not break the card');
  // 商品名で Yahoo! のアドレスに別の項目を足せない。vc_url はもう1回エンコードした検索結果のページ
  const href = buildYahooAffiliateUrl('キュレル', '化粧水 & 乳液 ?x=1#y')!;
  assert.ok(href.startsWith(YAHOO_MYLINK_SEARCH));
  const url = new URL(href);
  assert.strictEqual(url.origin + url.pathname, 'https://ck.jp.ap.valuecommerce.com/servlet/referral');
  assert.strictEqual(url.searchParams.get('vc_url'), buildYahooSearchUrl('キュレル', '化粧水 & 乳液 ?x=1#y'));
  const target = new URL(url.searchParams.get('vc_url')!);
  assert.strictEqual(target.origin + target.pathname, 'https://shopping.yahoo.co.jp/search');
  assert.deepStrictEqual([...target.searchParams.keys()], ['p'], 'The product name cannot add parameters to Yahoo!');
  assert.strictEqual(target.hash, '');

  // 表示しただけで送信する 1×0 画像は使わない。PR の表示のあるカードの中にだけ置き、rel="sponsored"。注意書きに名前を出す
  for (const file of ['src/components/chat/ProductSuggestionCard.tsx', 'src/components/chat/AmazonAlternativeCard.tsx', 'src/lib/services/yahoo-search-affiliate.ts']) {
    assert.ok(!/ad\.jp\.ap\.valuecommerce\.com|<img[^>]*valuecommerce/.test(read(file)), `${file}: no ValueCommerce impression beacon`);
  }
  for (const file of ['src/components/chat/ProductSuggestionCard.tsx', 'src/components/chat/AmazonAlternativeCard.tsx']) {
    const src = read(file);
    assert.match(src, /const yahooSearchUrl = (?:isAlternatives \? )?buildYahooAffiliateUrl\(p\.brand, p\.name\)/, file);
    assert.match(src, /\{yahooSearchUrl && \(\s*<a\s+href=\{yahooSearchUrl\}\s*target="_blank"\s*rel="[^"]*sponsored[^"]*"/, file);
    // 注意書きの名前は、出しているリンクから作る（描いた HTML は test 376 で確かめる）
    assert.ok(src.includes("yahooSearchUrl && 'Yahoo!ショッピングで探す'"), `${file}: the notes name the link`);
    assert.match(src, /※\{quotedLabels\(\w+\)\}は商品名での検索結果のページを開きます。/, `${file}: search-results note`);
    assert.match(src, /PR：\{sponsoredLabels\(\w+\)\}のリンクから購入されると/, `${file}: the PR note`);
  }
  // プライバシーポリシー：バリューコマースの利用目的に Yahoo!ショッピングの検索結果のページ（同意の版は据え置き、最終改定日だけ）
  assert.ok(read('src/app/privacy/page.tsx').includes('Yahoo!ショッピングの販売ページ・検索結果のページおよびQoo10の検索結果のページの提示'));
  const site = await import('../../src/lib/site');
  // この改定の後のプライバシーポリシー改定で、日付はこれより後になりうる
  assert.ok(site.PRIVACY_REVISED >= '2026-11-23');
  // 同意の版は据え置き（後の 2026-12-08-2 の @cosme SHOPPING の改定で上がった。test 299）
  assert.ok(site.LEGAL_VERSION >= '2026-10-30-2');
});
