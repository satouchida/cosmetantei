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

test('373. Stitch sync config & price schedule: geminiPriceSchedule exposes active and upcoming steps without mutating GEMINI_PRICES, and configSnapshot extracts governance vars from wrangler.toml with missing-var handling', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { geminiPriceSchedule, UNKNOWN_GEMINI_PRICE } = await import('../../src/lib/server/prices');
  const {
    configSnapshot,
    contextBody,
    findContextId,
    GOVERNANCE_CONFIG_VARS,
    MAX_DATA_BYTES,
    parseWranglerVars,
    STREAM_IDS,
    STREAM_META,
  } = await import('../../scripts/stitch-sync-lib');

  const dec31 = Date.UTC(2026, 11, 31, 23, 58, 28);
  const beforeStep = geminiPriceSchedule('gemini-helium', dec31);
  assert.strictEqual(beforeStep.known, true);
  assert.deepStrictEqual(beforeStep.active, { date: '2000-01-01', input: 1.5, cachedInput: 0.075, output: 7.5 });
  assert.deepStrictEqual(beforeStep.upcoming, [{ date: '2027-01-12', input: 1.875, cachedInput: 0.075, output: 7.5 }]);

  // 返り値を書き換えても、元の単価表には影響しない
  (beforeStep.active as { input: number }).input = 999;
  (beforeStep.upcoming[0] as { input: number }).input = 999;
  const fresh = geminiPriceSchedule('gemini-helium', dec31);
  assert.strictEqual(fresh.active.input, 1.5);
  assert.strictEqual(fresh.upcoming[0].input, 1.875);

  const onStep = geminiPriceSchedule('gemini-helium', Date.UTC(2027, 0, 12, 0, 0, 0));
  assert.strictEqual(onStep.known, true);
  assert.deepStrictEqual(onStep.active, { date: '2027-01-12', input: 1.875, cachedInput: 0.075, output: 7.5 });
  assert.deepStrictEqual(onStep.upcoming, []);

  const unknown = geminiPriceSchedule('gemini-unknown-model', dec31);
  assert.strictEqual(unknown.known, false);
  assert.deepStrictEqual(unknown.active, { date: null, ...UNKNOWN_GEMINI_PRICE });
  assert.deepStrictEqual(unknown.upcoming, []);

  // 本物の wrangler.toml から [vars] だけを読み、運用設定と単価予定をまとめる
  const toml = readFileSync(resolve(__dirname, '../../wrangler.toml'), 'utf8');
  const vars = parseWranglerVars(toml);
  assert.strictEqual(vars.name, undefined, 'top-level keys outside [vars] are ignored');
  const snap = configSnapshot(vars, dec31);
  assert.strictEqual(snap.model, 'gemini-helium');
  assert.deepStrictEqual(snap.missing_vars, []);
  assert.deepStrictEqual(snap.spend_budget, { day: 10, month: 100 });
  assert.strictEqual(snap.vars.TRUSTED_SITES_MODE, 'enforce');
  assert.strictEqual(snap.vars.SPEND_PER_REQUEST_USD, '0.6');
  assert.strictEqual(snap.vars.SPEND_PER_NEW_SESSION_USD, '0.6');
  assert.strictEqual(snap.vars.SPEND_PER_CLIENT_USD, '1.0');
  assert.strictEqual(snap.vars.CHAT_GATE_MODE, 'enforce');
  assert.strictEqual(snap.vars.SEARCH_FILTER_MODE, 'off');
  assert.strictEqual(snap.vars.BRAND_SECOND_OPINION, 'gemini');
  assert.deepStrictEqual(snap.pricing, {
    model: 'gemini-helium',
    known: true,
    unit: 'usd_per_1m_tokens',
    active: { date: '2000-01-01', input: 1.5, cachedInput: 0.075, output: 7.5 },
    upcoming: [{ date: '2027-01-12', input: 1.875, cachedInput: 0.075, output: 7.5 }],
  });

  // 欠けている値・空文字は null と missing_vars に残し、GEMINI_MODEL が無ければ pricing は null
  const partial = configSnapshot({ SPEND_BUDGET_USD: '10/100', TRUSTED_SITES_MODE: '' }, dec31);
  assert.strictEqual(partial.model, null);
  assert.strictEqual(partial.pricing, null);
  assert.deepStrictEqual(partial.spend_budget, { day: 10, month: 100 });
  assert.strictEqual(partial.vars.TRUSTED_SITES_MODE, null);
  assert.ok(partial.missing_vars.includes('GEMINI_MODEL'));
  assert.ok(partial.missing_vars.includes('TRUSTED_SITES_MODE'));
  assert.strictEqual(partial.missing_vars.length, GOVERNANCE_CONFIG_VARS.length - 1);

  // config の context 本文と一覧からの照合
  assert.ok(STREAM_IDS.includes('config'));
  const body = contextBody('config', snap, dec31);
  assert.deepStrictEqual(Object.keys(body).sort(), ['annotations', 'data', 'dataSource', 'description', 'expireTime', 'schema']);
  assert.deepStrictEqual(body.annotations, { app: 'cosmetantei', stream: 'config', generator: 'scripts/stitch-sync.mts' });
  assert.ok(Buffer.byteLength(JSON.stringify(body.data), 'utf8') <= MAX_DATA_BYTES);
  assert.strictEqual(
    findContextId({ success: true, data: { items: [{ id: 'ctx-cfg', dataSource: STREAM_META.config.dataSource }] } }, 'config'),
    'ctx-cfg'
  );
});
