/**
 * 代わりの商品探しの1件（既定：クレンジング・香料）を実際のお店で探し、お店の応答をそのまま保存する（調べもの用）。
 * 保存した応答は、キー無しで同じ検索を何度でも再現するのに使う（scripts/replay-shop-case.mts）。
 *
 *   (set -a && source .dev.vars && set +a && npx tsx --conditions=react-server scripts/record-shop-case.mts) \
 *     [--kind cleanser] [--sub makeup_remover|none] [--form balm] [--avoid 香料] [--also-genre 405100,568343] [--out docs/plans/shop-case.json]
 *
 * - --form：製品の形（本番と同じく、形の語を検索語に入れ、形を探しに渡す）
 * - --also-genre：同じ検索語で、楽天のこのジャンルでも探して保存する（比べる用。, で区切って複数）
 *
 * - 保存するのは、お店の応答の本文と、検索語・ジャンル（キー・アプリ ID は保存しない）
 * - 出すのは数だけ
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 保存してよい要求の値（検索語・ジャンル・件数）。キーは入れない */
const KEPT_PARAMS = ['keyword', 'query', 'genreId', 'genre_category_id', 'hits', 'results', 'elements'];

export interface RecordedCall {
  host: string;
  params: Record<string, string>;
  status: number;
  body: string;
}

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  const kind = arg('kind', 'cleanser');
  const subArg = arg('sub', 'makeup_remover');
  const subKind = subArg === 'none' ? '' : subArg;
  const form = arg('form', '');
  const avoid = arg('avoid', '香料');
  const out = resolve(ROOT, arg('out', `docs/plans/shop-case-${kind}-${subKind || 'all'}${form ? `-${form}` : ''}.json`));

  const calls: RecordedCall[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const res = await realFetch(input, init);
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (/rakuten|yahooapis/.test(url.host)) {
      const params = Object.fromEntries([...url.searchParams].filter(([k]) => KEPT_PARAMS.includes(k)));
      calls.push({ host: url.host, params, status: res.status, body: await res.clone().text() });
    }
    return res;
  };

  const apis = await import(`${ROOT}/src/lib/services/shop-apis`);
  if (!apis.isRakutenApiConfigured() && !apis.isYahooApiConfigured()) {
    console.error('お店のキーがありません（.dev.vars を読み込んで実行してください）');
    process.exit(1);
  }
  const { findShopAlternatives, shopFormWord, shopSearchLabel } = await import(`${ROOT}/src/lib/services/shop-alternatives`);
  const { shopTerms } = await import(`${ROOT}/src/lib/services/alternatives-service`);
  const { findMatchingKnownIngredient } = await import(`${ROOT}/src/lib/analyzer/ingredient-match`);
  const { FORM_LABELS_JA } = await import(`${ROOT}/src/lib/analyzer/product-form`);
  if (form && !(form in FORM_LABELS_JA)) throw new Error(`--form ${form} is not a product form (${Object.keys(FORM_LABELS_JA).join(', ')})`);
  const known = findMatchingKnownIngredient(avoid);
  if (!known) throw new Error(`${avoid} is not in the ingredient database`);
  // 本番（alternatives-service の shopWordsFor）と同じく、形の語は成分の語の2つ目と入れ替える
  const ingredientTerms: string[] = shopTerms({ known: [known] });
  const formWord: string | undefined = form ? shopFormWord(kind, subKind || undefined, form) : undefined;
  const input = {
    category: kind,
    ...(subKind && { subKind }),
    ...(form && { profile: { form } }),
    avoid: [{ nameJa: known.nameJa, nameEn: known.nameEn }],
    terms: formWord ? [...ingredientTerms.slice(0, 1), formWord] : ingredientTerms,
    exclude: [],
    limit: 3,
    allowPaidLookups: false,
    shopCallIntervalMs: 1_100,
  };
  const result = await findShopAlternatives(input);
  // 比べるための、同じ検索語の別の楽天のジャンルの応答（前の版のジャンル・形のジャンルなど。--also-genre 405100,568343）
  const alsoGenres = arg('also-genre', '').split(',').map(Number).filter((n) => n > 0);
  for (const genreId of alsoGenres) {
    await new Promise((done) => setTimeout(done, 1_100));
    await apis.rakutenItemSearch([shopSearchLabel(kind, subKind || undefined), ...input.terms].join(' '), { caption: true, genreId });
  }
  writeFileSync(out, JSON.stringify({ recordedAt: new Date().toISOString(), input, calls }, null, 1));
  const { fetched, dropped, checked, shown } = result.counts;
  console.log(JSON.stringify({ out, calls: calls.length, fetched, dropped, checked, shown }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
