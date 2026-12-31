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
