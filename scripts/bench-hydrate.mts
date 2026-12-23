/**
 * 保存した製品の読み込み（hydrateVerifiedProducts）の時間を測る。KV は使わない（メモリの層だけ）。ネットワークにはつながない。
 *
 *   pnpm exec tsx --conditions=react-server scripts/bench-hydrate.mts
 *
 * 製品は 1 つ 42 成分（香料・エタノール・高級アルコールの名前も入る）。Open Beauty Facts・Web のページ・Yahoo! を 1/3 ずつ
 * （一覧の OBF の上限 100 件を超えないように）。測るのは 3 通り：
 * - cold: メモリが空のアイソレートで、rememberVerifiedProducts が書いた一覧を読む（新しいアイソレートの最初のリクエスト）
 * - refresh: 同じ一覧を読み込んだ後、5 分の間隔が過ぎてもう一度読む（同じアイソレートの定期の読み直し）
 * - busy: refresh と同じだが、メモリに一覧に無い製品（検索で入った製品）が 200 件ある（キャッシュの上限 500 件近く）
 * - legacy: 印の版（freeOfFormat）を持たない古い一覧を、メモリが空のアイソレートで読む
 * それぞれ 5 回空回しした後の 25 回の中央値（ミリ秒）。
 */
import { performance } from 'node:perf_hooks';
import {
  COSMETICS_DATABASE,
  addProductToDynamicCache,
  hydrateVerifiedProducts,
  rememberVerifiedProducts,
  resetVerifiedIndexStateForTests,
} from '../src/lib/data/cosmetics-db';
import { cachePutJSON, clearMemoryCacheForTests } from '../src/lib/server/cache';
import { LABEL_FORMAT } from '../src/lib/analyzer/label-parser';
import type { Product } from '../src/lib/types';

const SIZES = [50, 100, 200, 300];
const WARMUP = 5;
const RUNS = 25;
const INGREDIENTS_PER_PRODUCT = 42;
const MINUTE = 60_000;
const INDEX_KEY = 'verified-products:v2';

const POOL = [
  '水', 'グリセリン', 'BG', 'DPG', 'ペンチレングリコール', 'プロパンジオール', 'ヒアルロン酸Na', 'セラミドNP', 'セラミドAP',
  'セラミドEOP', 'フィトスフィンゴシン', 'コレステロール', 'スクワラン', 'ホホバ種子油', 'シア脂', 'ミネラルオイル',
  'ジメチコン', 'シクロペンタシロキサン', 'トリエチルヘキサノイン', 'エチルヘキサン酸セチル', 'パルミチン酸エチルヘキシル',
  'セテアリルアルコール', 'ベヘニルアルコール', 'ステアリン酸グリセリル', 'ステアリン酸PEG-100', 'ポリソルベート60',
  'カルボマー', 'キサンタンガム', 'アクリレーツ/アクリル酸アルキル(C10-30)クロスポリマー', '水酸化K', 'クエン酸',
  'クエン酸Na', 'EDTA-2Na', 'トコフェロール', 'アラントイン', 'グリチルリチン酸2K', 'ナイアシンアミド', 'パンテノール',
  'アルブチン', 'アスコルビルグルコシド', 'ツボクサエキス', 'チャ葉エキス', 'カミツレ花エキス', 'ローズマリー葉エキス',
  'ラベンダー油', 'オレンジ果皮油', 'メチルパラベン', 'プロピルパラベン', 'フェノキシエタノール', 'エチルヘキシルグリセリン',
  '1,2-ヘキサンジオール', 'カプリリルグリコール', 'ソルビトール', 'トレハロース', 'ベタイン', 'セリン', 'グリシン', 'アルギニン',
  'PCA-Na', '乳酸Na', 'ダイズ種子エキス', 'コメヌカ油', 'オリーブ果実油', 'マカデミア種子油', 'ミツロウ', 'キャンデリラロウ',
  '酸化チタン', '酸化亜鉛', 'メトキシケイヒ酸エチルヘキシル', 'ジエチルアミノヒドロキシベンゾイル安息香酸ヘキシル',
  'ビスエチルヘキシルオキシフェノールメトキシフェニルトリアジン', 'シリカ', 'タルク', 'マイカ', '酸化鉄', 'ステアリン酸Mg',
];

function ingredientsFor(i: number): string[] {
  const list = Array.from({ length: INGREDIENTS_PER_PRODUCT - 2 }, (_, k) => POOL[(i * 7 + k * 3) % POOL.length]);
  const unique = [...new Set(list)];
  while (unique.length < INGREDIENTS_PER_PRODUCT - 2) unique.push(`植物エキス${unique.length}`);
  // 3 つに 1 つは香料、5 つに 1 つはエタノール
  return ['水', ...unique.filter((n) => n !== '水'), i % 3 === 0 ? '香料' : 'BG', i % 5 === 0 ? 'エタノール' : 'グリセリン'];
}

function productFor(i: number): Product {
  const base = {
    name: `ベンチ 保湿化粧水 ${i}`,
    brand: `ベンチブランド${i % 40}`,
    country: 'JP',
    category: 'toner',
    ingredients: ingredientsFor(i),
    isEstimatedFromMarketplaces: false,
  } satisfies Partial<Product>;
  switch (i % 3) {
    case 0:
      return { ...base, id: `obf_bench_${i}`, barcode: `4900000${String(i).padStart(6, '0')}`, ingredientSource: 'open_beauty_facts', labelFormat: LABEL_FORMAT };
    case 1:
      return { ...base, id: `web_bench_${i}`, ingredientSource: 'web_page', sourceUrl: `https://brand${i}.example.jp/item/${i}` };
    default:
      return { ...base, id: `yahoo_bench_${i}`, ingredientSource: 'shop_yahoo', sourceUrl: `https://store.shopping.yahoo.co.jp/store${i}/item${i}.html` };
  }
}

/** 一覧を書き直し、このアイソレートのメモリを空にする */
async function freshIsolate(products: Product[], now: number, legacy: boolean): Promise<void> {
  clearMemoryCacheForTests();
  COSMETICS_DATABASE.length = 0;
  resetVerifiedIndexStateForTests();
  if (legacy) {
    await cachePutJSON(INDEX_KEY, products.map((product) => ({ product, savedAt: now })), 60 * 60);
  } else {
    await cachePutJSON(INDEX_KEY, [], 60 * 60);
    await rememberVerifiedProducts(products, { now });
  }
  COSMETICS_DATABASE.length = 0;
  resetVerifiedIndexStateForTests();
}

async function timed(fn: () => Promise<void>): Promise<number> {
  const start = performance.now();
  await fn();
  return performance.now() - start;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

type Scenario = 'cold' | 'refresh' | 'busy' | 'legacy';
const SEARCHED_IN_MEMORY = 200;

async function measure(n: number, scenario: Scenario): Promise<number> {
  const products = Array.from({ length: n }, (_, i) => productFor(i));
  const samples: number[] = [];
  for (let run = 0; run < WARMUP + RUNS; run++) {
    const now = Date.now();
    await freshIsolate(products, now, scenario === 'legacy');
    let ms: number;
    if (scenario === 'refresh' || scenario === 'busy') {
      await hydrateVerifiedProducts({ now });
      if (scenario === 'busy') {
        for (let i = 0; i < SEARCHED_IN_MEMORY; i++) addProductToDynamicCache(productFor(1000 + i));
      }
      ms = await timed(() => hydrateVerifiedProducts({ now: now + 6 * MINUTE }));
    } else {
      ms = await timed(() => hydrateVerifiedProducts({ now }));
    }
    const expected = n + (scenario === 'busy' ? SEARCHED_IN_MEMORY : 0);
    if (COSMETICS_DATABASE.length !== expected) throw new Error(`expected ${expected} products in memory, got ${COSMETICS_DATABASE.length}`);
    if (run >= WARMUP) samples.push(ms);
  }
  return median(samples);
}

const rows: string[] = [];
for (const scenario of ['cold', 'refresh', 'busy', 'legacy'] as const) {
  for (const n of SIZES) {
    const ms = await measure(n, scenario);
    rows.push(`${scenario.padEnd(8)} N=${String(n).padEnd(4)} median ${ms.toFixed(2)} ms  (${((ms / n) * 1000).toFixed(1)} µs/product)`);
  }
}
console.log(`Node ${process.version}, ${INGREDIENTS_PER_PRODUCT} ingredients per product, median of ${RUNS} runs after ${WARMUP} warm-up runs`);
for (const row of rows) console.log(row);
