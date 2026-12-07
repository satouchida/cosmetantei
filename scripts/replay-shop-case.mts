/**
 * scripts/record-shop-case.mts で保存したお店の応答で、同じ代わりの商品探しをキー無しで再現する（調べもの用。お店は呼ばない）。
 *
 *   npx tsx --conditions=react-server scripts/replay-shop-case.mts docs/plans/shop-case-cleanser-makeup_remover.json [--root <checkout>]
 *
 * - --root：探しを動かすコードの場所（既定はこのリポジトリ。前の版と比べるときは git worktree の場所）
 * - 数と、楽天の候補ごとに成分表示を読めたか（読めなければ、どこで止まったか）を出す
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RecordedCall } from './record-shop-case.mts';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('usage: replay-shop-case.mts <recorded.json> [--root <checkout>]');
  const root = resolve(arg('root') ?? HERE);
  const { input, calls } = JSON.parse(readFileSync(resolve(file), 'utf8')) as { input: Record<string, unknown>; calls: RecordedCall[] };

  // お店のキーがある体にする（要求は下で止めて、保存した応答を返す）
  process.env.RAKUTEN_APPLICATION_ID = 'replay';
  process.env.RAKUTEN_ACCESS_KEY = 'replay';
  process.env.YAHOO_CLIENT_ID = 'replay';
  const unused = [...calls];
  globalThis.fetch = async (req: string | URL | Request) => {
    const url = new URL(typeof req === 'string' ? req : req instanceof URL ? req.href : req.url);
    const same = (k: string, v: string) => k === 'elements' || url.searchParams.get(k) === v;
    let at = unused.findIndex((c) => c.host === url.host && Object.entries(c.params).every(([k, v]) => same(k, v)));
    // 前の版は検索語の作り方が違うことがある：同じお店の、ジャンルで探した応答を使う（違う語を知らせる）
    if (at < 0) {
      const genre = url.searchParams.get('genreId') ?? url.searchParams.get('genre_category_id');
      at = unused.findIndex((c) => c.host === url.host && genre && (c.params.genreId ?? c.params.genre_category_id) === genre);
      if (at >= 0) {
        const recorded = unused[at].params.keyword ?? unused[at].params.query;
        console.error(`keyword differs: asked 「${url.searchParams.get('keyword') ?? url.searchParams.get('query')}」, recorded 「${recorded}」`);
      }
    }
    if (at < 0) {
      console.error(`no recording for ${url.host} ${url.searchParams.get('keyword') ?? url.searchParams.get('query')}`);
      return new Response('{}', { status: 500 });
    }
    const [call] = unused.splice(at, 1);
    return new Response(call.body, { status: call.status, headers: { 'content-type': 'application/json' } });
  };

  const { findShopAlternatives } = await import(`${root}/src/lib/services/shop-alternatives`);
  const result = await findShopAlternatives({ ...input, shopCallIntervalMs: 0 });
  const { fetched, dropped, checked, notChecked, shown } = result.counts;
  const nonZero = Object.fromEntries(Object.entries(dropped as Record<string, number>).filter(([, n]) => n > 0));
  console.log(JSON.stringify({ root, fetched, dropped: nonZero, checked, notChecked, shown }));
  for (const p of result.products as { name: string }[]) console.log(`  shown: ${p.name.slice(0, 60)}`);

  // 楽天の候補ごとに、説明の成分表示を読めたか
  const ing = await import(`${root}/src/lib/services/shop-ingredients`);
  const search = calls.find((c) => /rakuten/.test(c.host) && c.params.genreId);
  if (!search) return;
  const items = (JSON.parse(search.body).Items ?? JSON.parse(search.body).items ?? []) as Record<string, unknown>[];
  for (const raw of items) {
    const item = (raw.Item ?? raw.item ?? raw) as { itemName?: string; itemCaption?: string };
    const caption = item.itemCaption ?? '';
    const block: string | null = caption ? ing.cutIngredientBlock(caption) : null;
    const label = caption ? await ing.ingredientsFromCaption(caption) : null;
    const why = !caption ? 'noCaption' : !block ? 'noBlock' : !label ? 'blockRejected' : `ok(${label.ingredients.length})`;
    console.log(`  ${why.padEnd(14)} ${String(item.itemName ?? '').slice(0, 50)}`);
  }
}

await main();
