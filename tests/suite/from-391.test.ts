import './helpers';
import test from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import type { RenderedPages } from '../render-pages';
import type { CardRequest } from '../render-cards';
import type { AnalyzedIngredient, Product } from '../../src/lib/types';

let rendered: RenderedPages | undefined;
const pages = () =>
  (rendered ??= JSON.parse(
    execFileSync(process.execPath, ['--import', 'tsx', 'tests/render-pages.tsx'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  ) as RenderedPages);
const renderCards = (requests: CardRequest[]): string[] =>
  JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'tests/render-cards.tsx'], { input: JSON.stringify(requests), encoding: 'utf8' }));
const visibleText = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, '\n');
/** 描いた HTML の、トップ画面へのリンクのうち ? の付いたもの */
const campaignHrefs = (html: string) => [...html.matchAll(/href="\/(\?[^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));

/** 一覧のページが検索の部品に渡すのと同じ形 */
async function listedGroups() {
  const { ingredientGroups, labelNames } = await import('../../src/lib/ingredient-pages');
  return ingredientGroups().map((g) => ({ ...g, ingredients: g.ingredients.map((i) => ({ ...i, aliases: labelNames(i) })) }));
}

test('391. Ingredient page CTAs: every page opens / with its own ingredient in the composer, in a form the chat reads as that ingredient, or with the sample', async () => {
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  const { readCampaignLink, ingredientQueryPath, MAX_CAMPAIGN_QUERY_LENGTH } = await import('../../src/lib/campaign-link');
  const { askedIngredients } = await import('../../src/lib/services/chat-replies');
  const { classifyWithHeuristics } = await import('../../src/lib/services/chat-gate');
  for (const { id } of KNOWN_INGREDIENTS) {
    const links = campaignHrefs(pages().html[`/ingredients/${id}`]).map(readCampaignLink);
    assert.strictEqual(links.length, 2, id);
    const [primary, sample] = links;
    assert.ok(primary.query && !primary.sample, id);
    assert.deepStrictEqual(sample, { sample: true, label: false, query: null }, id);
    // 案内の文は、入力欄に入る名前と同じ
    assert.ok(visibleText(pages().html[`/ingredients/${id}`]).replaceAll('\n', '').includes(`「${primary.query}」を入力欄に入れて`), id);
    // 送信したとき、その成分の質問として答える（「ナイアシンアミド（ビタミンB3）」のままだと商品を探す）
    assert.strictEqual(askedIngredients(primary.query)[0]?.id, id, primary.query);
    assert.strictEqual(classifyWithHeuristics(primary.query).intent, 'ingredient_question', primary.query);
  }
  assert.strictEqual(readCampaignLink(ingredientQueryPath('フェノキシエタノール').slice(1)).query, 'フェノキシエタノール');
  assert.strictEqual(readCampaignLink(ingredientQueryPath('ナイアシンアミド（ビタミンB3）').slice(1)).query, 'ナイアシンアミド');
  const long = decodeURIComponent(ingredientQueryPath('𠮷'.repeat(150)).slice('/?q='.length));
  assert.strictEqual([...long].length, MAX_CAMPAIGN_QUERY_LENGTH);
  // 成分の決まっていないページは、これまでどおりトップ画面へ
  for (const path of ['/ingredients', '/about']) assert.deepStrictEqual(campaignHrefs(pages().html[path]), [], path);
});

test('392. Ingredient index: search input, label names in visible text and all ingredients in the static HTML', async () => {
  const { KNOWN_INGREDIENTS } = await import('../../src/lib/data/ingredients-db');
  const html = pages().html['/ingredients'];
  assert.match(html, /<label for="ingredient-search"[^>]*>成分を検索<\/label>/);
  assert.match(html, /<input[^>]*id="ingredient-search"[^>]*type="search"/);
  const list = visibleText(html.slice(html.indexOf('<h2 id="category-')));
  for (const name of ['ニコチン酸アミド', '変性アルコール', 'パラオキシ安息香酸メチル']) assert.ok(list.includes(name), name);
  for (const { id } of KNOWN_INGREDIENTS) assert.ok(html.includes(`href="/ingredients/${id}"`), id);
  assert.strictEqual([...html.matchAll(/<h2 id="category-/g)].length, 11);
});

test('393. Ingredient search: Japanese, English and label names match across kana, width and case; clearing restores everything', async () => {
  const { filterIngredientGroups, listedAliases, withoutPendingRomaji, MAX_LISTED_ALIASES } = await import('../../src/lib/ingredient-search');
  const groups = await listedGroups();
  const found = (query: string) => filterIngredientGroups(groups, query).flatMap((g) => g.ingredients);
  const ids = (query: string) => found(query).map((i) => i.id);

  assert.deepStrictEqual(ids('ニコチン酸アミド'), ['niacinamide']);
  assert.deepStrictEqual(found('ニコチン酸アミド')[0].matchedNames, ['ニコチン酸アミド']);
  assert.deepStrictEqual(ids('変性アルコール'), ['ethanol']);
  for (const query of ['フェノキシエタノール', 'ふぇのきしえたのーる', 'ﾌｪﾉｷｼｴﾀﾉｰﾙ', 'PHENOXYETHANOL', 'ｐｈｅｎｏｘｙ', ' フェノキシ エタノール ', 'フェノキシエタノール'.normalize('NFD')]) {
    assert.ok(ids(query).includes('phenoxyethanol'), query);
  }
  // どの成分も、日本語名・英語名・表示名のどれでも見つかる
  for (const i of groups.flatMap((g) => g.ingredients)) {
    for (const name of [i.nameJa, i.nameEn, ...i.aliases]) assert.ok(ids(name).includes(i.id), `${i.id}: ${name}`);
  }
  // 当たった表示名は、上限の外のものでも行に出す
  const [paraben] = found('パラオキシ安息香酸ブチル');
  assert.ok(listedAliases(paraben, paraben.matchedNames).names.includes('パラオキシ安息香酸ブチル'));
  for (const i of groups.flatMap((g) => g.ingredients)) assert.ok(listedAliases(i).names.length <= MAX_LISTED_ALIASES);

  for (const query of ['', '  ', '-']) assert.strictEqual(filterIngredientGroups(groups, query).length, 11);
  assert.deepStrictEqual(found('存在しない成分'), []);
  // 変換の途中の、かなになっていないローマ字
  assert.strictEqual(withoutPendingRomaji('にこちn'), 'にこち');
  assert.strictEqual(withoutPendingRomaji('ふぇのｋ'), 'ふぇの');
  assert.strictEqual(withoutPendingRomaji('phenoxy'), 'phenoxy');
});

test('394. Profile links in results: only ingredients in the database link to their page, in a new tab', async () => {
  const { performDifferentialAnalysis } = await import('../../src/lib/analyzer/differential-analysis');
  const { analyzeProduct } = await import('../../src/lib/analyzer/ingredient-analyzer');
  const bad: Product = {
    id: 'bad-390', name: 'テスト化粧水', brand: 'テスト', country: 'JP', category: 'toner',
    ingredients: ['水', 'フェノキシエタノール', 'ニコチン酸アミド', '架空植物エキス'],
  };
  const result = performDifferentialAnalysis([bad], []);
  const idOf = (name: string) => result.culprits.find((c) => c.nameJa.startsWith(name))?.ingredientId;
  assert.strictEqual(idOf('フェノキシエタノール'), 'phenoxyethanol');
  assert.strictEqual(idOf('ナイアシンアミド'), 'niacinamide');
  const unmatched = result.culprits.find((c) => c.nameJa === '架空植物エキス');
  assert.ok(unmatched && !('ingredientId' in unmatched));

  const analyzed = analyzeProduct(bad).ingredients;
  const known = analyzed.find((i) => i.rawName === 'フェノキシエタノール')!;
  const withId = (id: string): AnalyzedIngredient => ({ ...known, matchedKnown: { ...known.matchedKnown!, id } });
  const [card, ...panels] = renderCards([
    { card: 'differential', props: { result } },
    ...[known, { ...known, aiExplained: true as const }, withId('dyn_x'), withId('ai_x'), { ...known, matchedKnown: undefined }].map(
      (selectedIngredient): CardRequest => ({ card: 'ingredientDetail', props: { selectedIngredient } })
    ),
  ]);
  const profiles = (html: string) => [...html.matchAll(/<a [^>]*href="\/ingredients\/[^>]*>/g)].map((m) => m[0]);
  const expected = result.culprits.filter((c) => c.ingredientId).length;
  assert.strictEqual(profiles(card).length, expected);
  assert.ok(expected >= 2 && expected < result.culprits.length);
  assert.deepStrictEqual(panels.map((p) => profiles(p).length), [1, 1, 0, 0, 0]);
  for (const a of [...profiles(card), ...profiles(panels[0])]) {
    assert.ok(a.includes('target="_blank"') && a.includes('rel="noopener noreferrer"'), a);
  }
  assert.ok(panels[0].includes('href="/ingredients/phenoxyethanol"') && panels[0].includes('（フェノキシエタノール、新しいタブで開く）'));
});
