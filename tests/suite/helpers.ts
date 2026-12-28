/**
 * tests/suite/*.test.ts が共に使う準備と補助の関数。読み込むと、ネットワークを遮断し、環境変数を整え、
 * 有料の呼び出しの上限をテストごとに数え直す。どのテストのファイルも、必ずこれを読み込む
 */
import { beforeEach } from 'node:test';
import assert from 'node:assert';
import { Product } from '../../src/lib/types';

// 外部API（Open Beauty Facts・Gemini）には接続しない：テストを高速・安定にするためネットワークを遮断する
export const GATEWAY_ENV_KEYS = ['CLOUDFLARE_ACCOUNT_ID', 'AI_GATEWAY_ID', 'CF_AIG_TOKEN', 'AI_GATEWAY_LOG_PAYLOAD'] as const;
for (const key of GATEWAY_ENV_KEYS) delete process.env[key];

/** テスト用の AI Gateway 設定（実在しないトークン） */
export function setGatewayEnv(): void {
  process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account';
  process.env.AI_GATEWAY_ID = 'test-gateway';
  process.env.CF_AIG_TOKEN = 'test-token-123';
}
export function clearGatewayEnv(): void {
  for (const key of GATEWAY_ENV_KEYS) delete process.env[key];
}

globalThis.fetch = (async () => new Response('offline in tests', { status: 503 })) as typeof fetch;

// 信頼するサイトの絞り込み（既定・本番は enforce）は、テスト 104・321 などで確かめる。ほかのテストの製品は作り物の
// ホスト（example.com など）なので、絞らない off をはっきり設定しておく（未設定だと enforce になる）
process.env.TRUSTED_SITES_MODE = 'off';

// 有料の呼び出しの上限（メモリ版）は、テストごとに数え直す（テスト 78・79 で上限そのものを確かめる）
beforeEach(async () => {
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  resetSpendCap();
  const { clearInFlightResearchForTests } = await import('../../src/lib/services/web-research');
  clearInFlightResearchForTests();
});

/** Open Beauty Facts から取得した体裁の、成分が確認済みの製品 */
export function verifiedProduct(overrides: Partial<Product>): Product {
  return {
    id: `obf_${Math.random().toString(36).substring(2, 9)}`,
    name: '保湿クリーム',
    brand: 'テストブランド',
    country: 'JP',
    category: 'cream',
    ingredients: ['水', 'グリセリン'],
    ingredientSource: 'open_beauty_facts',
    isEstimatedFromMarketplaces: false,
    fragranceFree: true,
    alcoholFree: true,
    ...overrides,
  };
}

/** 成分を確かめた製品の一覧（KV）のキー（v2: 製品ごとに一覧に入れた日時を持つ） */
export const VERIFIED_INDEX_KEY = 'verified-products:v2';

/** チャットの API（route.ts と、分岐ごとの処理を置いたファイル）。ソースの文字列を調べるテストはこれを全部読む */
export const CHAT_ROUTE_FILES = [
  'src/app/api/chat/route.ts',
  'src/app/api/chat/shared.ts',
  'src/app/api/chat/action-handlers.ts',
  'src/app/api/chat/intent-handlers.ts',
];

/** チャットの画面（ChatContainer と、その状態を持つフック・関数のファイル）。ソースの文字列を調べるテストはこれを全部読む */
export const CHAT_CONTAINER_FILES = [
  'src/components/chat/ChatContainer.tsx',
  'src/components/chat/chat-helpers.ts',
  'src/components/chat/useRoutineLists.ts',
  'src/components/chat/useRoutineTransfer.ts',
  'src/components/chat/useTypeahead.ts',
  'src/components/chat/usePageChrome.ts',
  'src/components/chat/useChatRequests.ts',
  'src/components/chat/quick-reply-dispatch.ts',
  'src/components/chat/quick-reply-icons.ts',
  'src/components/chat/ChatLiveRegions.tsx',
  'src/components/chat/ChatHeader.tsx',
  'src/components/chat/RoutineSummaryBar.tsx',
  'src/components/chat/MessageList.tsx',
  'src/components/chat/MessageBubble.tsx',
  'src/components/chat/ChatInputBar.tsx',
  'src/components/chat/ChatDialogs.tsx',
];

/** 成分の分析カード（IngredientAnalysisCard と、そこから分けた欄のコンポーネント）。ソースの文字列を調べるテストはこれを読む */
export const ANALYSIS_CARD_FILES = [
  'src/components/chat/IngredientAnalysisCard.tsx',
  'src/components/chat/AnalysisCardHeader.tsx',
  'src/components/chat/AIStatusNotices.tsx',
  'src/components/chat/LabelNotesPanel.tsx',
  'src/components/chat/DataSourceDisclaimer.tsx',
  'src/components/chat/WarningsSection.tsx',
  'src/components/chat/SoothingIngredientsSection.tsx',
  'src/components/chat/AIRatedIngredients.tsx',
  'src/components/chat/FullIngredientList.tsx',
  'src/components/chat/AnalysisRoutineActions.tsx',
];

/** 一覧に入れる形（入れた日時つき）。savedAt の既定は今 */
export function indexEntries(products: Product[], savedAt = Date.now()): { product: Product; savedAt: number }[] {
  return products.map((product) => ({ product, savedAt }));
}

/** 一覧の値（JSON の文字列・読んだ値）から製品だけを取り出す */
export function indexProducts(raw: unknown): Product[] {
  const entries = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  return Array.isArray(entries) ? entries.map((e: { product: Product }) => e.product) : [];
}

/** 短い返答を返すテスト用 Gemini（AI Gateway 経由の generateContent だけに応答する） */
export function fakeGeminiText(text: string, finishReason = 'STOP') {
  const requests: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (!String(url).includes('generateContent')) return new Response('offline in tests', { status: 503 });
    requests.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text }] } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetchFn, requests };
}

/** OpenNext が Cloudflare のバインディングを渡すのと同じ仕組みで、テスト用の env を差し込む */
export async function withCloudflareEnv<T>(env: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
  const key = Symbol.for('__cloudflare-context__');
  const g = globalThis as Record<symbol, unknown>;
  const previous = g[key];
  g[key] = { env, cf: undefined, ctx: { waitUntil() {}, passThroughOnException() {} } };
  try {
    return await fn();
  } finally {
    g[key] = previous;
  }
}

/**
 * Clef の回答を返すテスト用 Workers AI バインディング。
 * ブランドの質問（はい・いいえ）には「ブランド名である」の確率を返す：choice が brand なら p、それ以外なら 1 - p
 */
export function fakeClef(answerFor: (brand: string) => { choice: string; p: number }) {
  const calls: { model: string; input: any }[] = [];
  const AI = {
    async run(model: string, input: any) {
      calls.push({ model, input });
      const answers: Record<string, unknown> = {};
      for (const [id, q] of Object.entries<any>(input.questions)) {
        const { choice, p } = answerFor(q.instructions.brand);
        answers[id] =
          q.type === 'noul'
            ? { type: 'noul', noul: choice === 'brand' ? p : 1 - p, confidence: p }
            : { type: 'choice', choice, probabilities: { [choice]: p }, confidence: p };
      }
      return { model: 'clef', answers, usage: { input_tokens: 100, output_tokens: 3 } };
    },
  };
  return { AI, calls };
}

/** Web 検索（websearch）と Clef（run）を持つテスト用 Workers AI バインディング */
export function fakeWebSearchAI(
  resultsFor: (provider: string, query: string) => { url: string; title?: string }[] | Error,
  clefChoice = { choice: 'brand', p: 0.95 }
) {
  const searches: { provider: string; query: string; gatewayId?: string }[] = [];
  const clef = fakeClef(() => clefChoice);
  const AI = {
    run: clef.AI.run,
    async websearch(input: { query: string; provider: string; limit: number; gatewayId?: string }) {
      searches.push({ provider: input.provider, query: input.query, gatewayId: input.gatewayId });
      const r = resultsFor(input.provider, input.query);
      if (r instanceof Error) return new Response(JSON.stringify({ error: r.message }), { status: 502 });
      return new Response(JSON.stringify({ items: r.map((i) => ({ title: '', description: '', ...i })), metadata: {} }), {
        status: 200,
      });
    },
  };
  return { AI, searches, clefCalls: clef.calls };
}

/** URL context で読んだ体裁の Gemini 応答を返す fetch。retrieved は読み込みに成功した URL */
export function fakeGeminiPageReader(items: unknown[], retrieved: string[]) {
  const prompts: { body: any }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (!String(url).includes('generateContent')) return new Response('offline in tests', { status: 503 });
    const body = JSON.parse(String(init?.body));
    prompts.push({ body });
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: { parts: [{ text: JSON.stringify(items) }] },
            finishReason: 'STOP',
            urlContextMetadata: {
              urlMetadata: retrieved.map((u) => ({ retrievedUrl: u, urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS' })),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;
  return { fetchFn, prompts };
}

/**
 * チャットゲート用のテスト用 Clef。実際の Clef と同じく、全選択肢の確率を返す
 * scope は [選択, 確率]（残りは他の3つに等分）または確率の対応表で指定する
 */
export function fakeGateClef(scope: [string, number] | Record<string, number>, intent: [string, number], delayMs = 0) {
  const calls: any[] = [];
  const scopeProbs: Record<string, number> = Array.isArray(scope)
    ? Object.fromEntries(
        ['in_scope', 'free_conversation', 'injection', 'personal_medical'].map((k) => [
          k,
          k === scope[0] ? scope[1] : (1 - scope[1]) / 3,
        ])
      )
    : scope;
  const scopeChoice = Object.entries(scopeProbs).sort((a, b) => b[1] - a[1])[0][0];
  const AI = {
    async run(model: string, input: any, options?: any) {
      calls.push({ model, input, options });
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      return {
        model: input.model,
        answers: {
          scope: { type: 'choice', choice: scopeChoice, probabilities: scopeProbs, confidence: 0.5 },
          intent: { type: 'choice', choice: intent[0], probabilities: { [intent[0]]: intent[1] }, confidence: 0.5 },
        },
        usage: { input_tokens: 300, output_tokens: 0 },
      };
    },
  };
  return { AI, calls };
}

/** 価格は商品名だけで、楽天（全体と楽天24）と Yahoo! の API で調べる */
export function assertShopQueries(requests: URL[], product: string, toRakutenKeyword: (k: string) => string): void {
  const rakuten = requests.filter((u) => u.hostname === 'openapi.rakuten.co.jp' && u.searchParams.get('keyword') === toRakutenKeyword(product));
  assert.strictEqual(rakuten.length, 2, `Rakuten ${product}`);
  assert.ok(requests.some((u) => u.hostname === 'shopping.yahooapis.jp' && u.searchParams.get('query') === product), `Yahoo! ${product}`);
}

/**
 * URL context の Gemini 応答を、読むよう指示された URL ごとに決める fetch。
 * answer が 'recitation' なら書き写しを止められた応答（本文なし・finishReason: RECITATION）を返す
 */
export function fakeRecitingPageReader(answer: (urls: string[]) => unknown[] | 'recitation' | 'error') {
  const calls: { urls: string[]; skipCache: boolean }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (!String(url).includes('generateContent')) return new Response('offline in tests', { status: 503 });
    const body = JSON.parse(String(init?.body));
    const prompt: string = body.contents[0].parts[0].text;
    const urls = [...prompt.matchAll(/^\d+\. (https?:\/\/\S+)$/gm)].map((m) => m[1]);
    const headers = new Headers(init?.headers);
    calls.push({ urls, skipCache: headers.get('cf-aig-skip-cache') === 'true' });
    const a = answer(urls);
    if (a === 'error') return new Response(JSON.stringify({ error: { status: 'INTERNAL' } }), { status: 500 });
    const urlContextMetadata = {
      urlMetadata: urls.map((u) => ({ retrievedUrl: u, urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS' })),
    };
    const candidate =
      a === 'recitation'
        ? { finishReason: 'RECITATION', urlContextMetadata }
        : { content: { parts: [{ text: JSON.stringify(a) }] }, finishReason: 'STOP', urlContextMetadata };
    return new Response(JSON.stringify({ candidates: [candidate], usageMetadata: { promptTokenCount: 400 } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetchFn, calls };
}

/**
 * ブラウザの保存先（localStorage と storage イベント）の代わり。otherTab はほかのタブで変えたときの再現
 * （key が null は「サイトデータを消した」）
 */
export function fakeBrowser(options: { failGet?: boolean; failSet?: boolean } = {}) {
  const data = new Map<string, string>();
  const handlers = new Set<(event: { key: string | null }) => void>();
  const win = {
    localStorage: {
      getItem(key: string) {
        if (options.failGet) throw new Error('blocked');
        return data.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        if (options.failSet) throw new Error('quota');
        data.set(key, String(value));
      },
      removeItem(key: string) {
        data.delete(key);
      },
    },
    addEventListener(type: string, handler: (event: { key: string | null }) => void) {
      if (type === 'storage') handlers.add(handler);
    },
    removeEventListener(type: string, handler: (event: { key: string | null }) => void) {
      if (type === 'storage') handlers.delete(handler);
    },
  };
  return {
    data,
    handlers,
    options,
    otherTab(key: string | null, value?: string) {
      if (key === null) data.clear();
      else if (value === undefined) data.delete(key);
      else data.set(key, value);
      for (const handler of [...handlers]) handler({ key });
    },
    install() {
      (globalThis as { window?: unknown }).window = win;
    },
    uninstall() {
      delete (globalThis as { window?: unknown }).window;
    },
  };
}

/**
 * お店の検索のモック（テスト 170〜173）。楽天は説明つき、Yahoo! は JAN コードつき（説明は取らない）。
 * Open Beauty Facts は obf に書いた JAN コードだけ製品を返す。呼んだ URL を requests に残す。
 * rakutenByJan があれば、数字だけの検索語（JAN コード）の楽天の検索にはその一覧を返す（無い JAN コードは0件、null は失敗）
 */
export function mockShops(state: {
  rakuten: { name: string; caption?: string }[];
  yahoo: { name: string; jan?: string }[] | null;
  obf?: Record<string, { name: string; ingredients: string }>;
  rakutenByJan?: Record<string, { name: string; caption?: string; price?: number; image?: boolean }[] | null>;
  /** 種類の検索（数字だけでない検索語）の楽天が失敗する */
  rakutenFails?: boolean;
}) {
  const requests: URL[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    requests.push(url);
    const keyword = url.searchParams.get('keyword') ?? '';
    if (url.hostname === 'openapi.rakuten.co.jp' && state.rakutenByJan && /^[0-9]+$/.test(keyword)) {
      const listings = state.rakutenByJan[keyword];
      if (listings === null) return new Response('error', { status: 503 });
      return Response.json({
        items: (listings ?? []).map((r, i) => ({
          itemName: r.name, itemCode: `msj:${keyword}-${i}`, itemUrl: `https://item.rakuten.co.jp/msj/${keyword}-${i}/`, availability: 1,
          ...(r.price && { itemPrice: r.price, taxFlag: 0 }),
          ...(r.image && { mediumImageUrls: [`https://thumbnail.image.rakuten.co.jp/@0_mall/msj/${keyword}-${i}.jpg`] }),
          ...(r.caption && { itemCaption: r.caption }),
        })),
      });
    }
    if (url.hostname === 'openapi.rakuten.co.jp') {
      if (state.rakutenFails) return new Response('error', { status: 503 });
      return Response.json({
        items: state.rakuten.map((r, i) => ({ itemName: r.name, itemCode: `ms:${i}`, itemUrl: `https://item.rakuten.co.jp/ms/${i}/`, availability: 1, ...(r.caption && { itemCaption: r.caption }) })),
      });
    }
    if (url.hostname === 'shopping.yahooapis.jp') {
      if (!state.yahoo) return new Response('error', { status: 503 });
      return Response.json({
        hits: state.yahoo.map((y, i) => ({ name: y.name, code: `yms_${i}`, url: `https://store.shopping.yahoo.co.jp/s/yms${i}.html`, inStock: true, condition: 'new', brand: { name: y.name.split(' ')[0] }, ...(y.jan && { janCode: y.jan }) })),
      });
    }
    if (url.hostname === 'world.openbeautyfacts.org') {
      const jan = /product\/(\d+)\.json/.exec(url.pathname)?.[1] ?? '';
      const hit = state.obf?.[jan];
      return Response.json(hit ? { status: 1, product: { product_name_ja: hit.name, brands: hit.name.split(' ')[0], ingredients_text_ja: hit.ingredients } } : { status: 0 });
    }
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;
  const SHOP_ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID', 'RAKUTEN_AFFILIATE_ID'];
  const savedEnv = Object.fromEntries(SHOP_ENV.map((k) => [k, process.env[k]]));
  process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
  process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
  process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
  delete process.env.RAKUTEN_AFFILIATE_ID;
  return {
    requests,
    restore() {
      globalThis.fetch = originalFetch;
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    },
  };
}

/** 読める全成分のある説明（i ごとに一覧を変える。同じ一覧は同じ製品として1つにされるので） */
export function readableCaption(i: number, extra = ''): string {
  const extras = ['セラミドNP', 'ヒアルロン酸Na', 'トレハロース', 'キサンタンガム', 'アラントイン', 'パンテノール', 'ソルビトール', 'カルボマー', 'ジグリセリン', 'グリチルリチン酸2K', 'スクワラン', 'ベタイン'];
  const list = ['水', 'BG', 'グリセリン', 'ペンチレングリコール', 'クエン酸', 'クエン酸Na', extras[i % 12], extras[(i + 5) % 12], 'フェノキシエタノール', ...(extra ? [extra] : [])];
  return `説明です。<br>【全成分】<br>${list.join('、')}<br>【使用方法】適量`;
}

/** 数の恒等式（ShopSearchCounts のコメント）：どの候補も1つにだけ数える */
export function assertCountsAddUp(c: import('../../src/lib/services/shop-alternatives').ShopSearchCounts, label: string): void {
  const dropped = Object.values(c.dropped).reduce((a, b) => a + b, 0);
  assert.strictEqual(c.fetched.rakuten + c.fetched.yahoo, dropped + c.shown + c.notShown + c.notChecked, `${label}: ${JSON.stringify(c)}`);
  assert.strictEqual(c.dropped.noList, c.noListByShop.rakuten + c.noListByShop.yahoo, `${label}: noList split`);
  assert.strictEqual(c.fetched.rakuten + c.fetched.yahoo - c.notChecked - c.dropped.otherKind - c.dropped.notSingle - c.dropped.oldFormula - c.dropped.excluded, c.checked, `${label}: checked`);
}

/** 期待する janToRakuten（使わなかった理由 why は書いたものだけ、ほかは 0） */
export function janCounts(
  tried: number,
  sameJan: number,
  found: number,
  why: Partial<Record<import('../../src/lib/services/shop-alternatives').JanMissReason, number>> = {}
): import('../../src/lib/services/shop-alternatives').ShopSearchCounts['janToRakuten'] {
  return { tried, sameJan, found, why: { set: 0, name: 0, variant: 0, noCaption: 0, noList: 0, ...why } };
}

/** 楽天・Yahoo! の偽の API（楽天の商品と、空の Yahoo!）。呼ばれた URL を残す */
export function fakeShops(rakutenItems: { itemName: string; itemCode: string; itemCaption: string; itemPrice?: number }[], yahooHits: unknown[] = []) {
  const requests: URL[] = [];
  const fetchFn = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.hostname === 'openapi.rakuten.co.jp') {
      return Response.json({
        items: rakutenItems.map((i) => ({ ...i, itemUrl: `https://item.rakuten.co.jp/${i.itemCode.replace(':', '/')}/`, availability: 1 })),
      });
    }
    if (url.hostname === 'shopping.yahooapis.jp') return Response.json({ hits: yahooHits });
    return new Response('offline in tests', { status: 503 });
  }) as typeof fetch;
  return { requests, fetchFn };
}

/** 楽天・Yahoo! のキーを入れて body を走らせ、終わったら元に戻す */
export async function withShopKeys<T>(fetchFn: typeof fetch, body: () => Promise<T>): Promise<T> {
  const { resetSpendCap } = await import('../../src/lib/server/spend-cap');
  const SHOP_ENV = ['RAKUTEN_APPLICATION_ID', 'RAKUTEN_ACCESS_KEY', 'YAHOO_CLIENT_ID', 'RAKUTEN_AFFILIATE_ID'];
  const savedEnv = Object.fromEntries(SHOP_ENV.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchFn;
  try {
    process.env.RAKUTEN_APPLICATION_ID = 'test-rakuten-app';
    process.env.RAKUTEN_ACCESS_KEY = 'test-rakuten-secret';
    process.env.YAHOO_CLIENT_ID = 'test-yahoo-client';
    delete process.env.RAKUTEN_AFFILIATE_ID;
    resetSpendCap();
    return await body();
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetSpendCap();
  }
}

export const shopCaption = (list: string) => `やさしい使い心地です。<br>【全成分】<br>${list}<br>【使用方法】適量を手に取り…`;
export const SHOP_CLEAN_LIST = '水、BG、グリセリン、ベタイン、スクワラン、ペンチレングリコール、セラミドNP、フェノキシエタノール';

export const T207_LIST = ['水', 'グリセリン', 'BG', 'ペンチレングリコール', 'スクワラン', 'セラミドNP', 'ヒアルロン酸Na', 'トコフェロール', 'クエン酸', 'フェノキシエタノール'];
