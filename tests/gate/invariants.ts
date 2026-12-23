/**
 * 品質ゲートの確認 1：いつも成り立つべき決まり（性質）を、種から作った入力で確かめる。
 *
 *   tsx --conditions=react-server tests/gate/invariants.ts [--out=<file>] [--cases=<n>]
 *
 * - 決まりの一覧・事例の数・種は manifest.json で決める（決まりを外したり、数を減らしたりしたら gate.ts が見つける）
 * - 事例ごとに、メモリの状態を戻し、種から入力を作る。同じ種なら毎回同じ入力・同じ結果
 * - 結果：破った事例の数（value）。0 で合格。破った事例は、決まりごとに最初の 5 件を入力つきで書く（再現できる）
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CheckOutput,
  FIXED_NOW,
  Rng,
  canonicalJson,
  fetchIsOffline,
  quietly,
  resetAppState,
  seedOf,
  stubbedFetchCalls,
  writeOutput,
} from './harness';

import { KNOWN_INGREDIENTS } from '../../src/lib/data/ingredients-db';
import { performDifferentialAnalysis, checkCurrentUse } from '../../src/lib/analyzer/differential-analysis';
import { analyzeProduct } from '../../src/lib/analyzer/ingredient-analyzer';
import { hasVerifiedIngredients } from '../../src/lib/analyzer/alternative-gate';
import { findMatchingKnownIngredient, labelIngredients, isPlaceholderIngredient } from '../../src/lib/analyzer/ingredient-match';
import { mostCommonCategory, productCategory } from '../../src/lib/analyzer/product-category';
import { parseIngredientLabel } from '../../src/lib/analyzer/label-parser';
import { getOrGenerateIngredientExplanation } from '../../src/lib/services/dynamic-ingredient-service';
import { normalizeIngredientName } from '../../src/lib/utils/ingredient-name';
import { addProductToDynamicCache } from '../../src/lib/data/cosmetics-db';
import { isKnownBrand } from '../../src/lib/display-brand';
import * as share from '../../src/lib/routine-share';
import { searchKey } from '../../src/lib/search/product-match';
import { SEARCH_CASES } from '../search-cases';
import type { DifferentialAnalysisResult, KnownIngredient, Product } from '../../src/lib/types';
import type { UsableEntry } from '../../src/lib/usable-products';
import type { RoutineSnapshot } from '../../src/lib/routine-share';

interface Manifest {
  seed: number;
  casesPerProperty: number;
  /** 決まりを試せた事例の割合の下限（0〜1） */
  minExercisedShare: number;
  properties: string[];
}
const MANIFEST_PATH = join(__dirname, 'manifest.json');
const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;

// ---------------------------------------------------------------------------------------------
// 入力の材料
// ---------------------------------------------------------------------------------------------

/** 成分DBの成分の書き方（日本語名・英語名・別名）。プレースホルダーと長すぎる名前は除く */
const SPELLINGS: string[] = [
  ...new Set(
    KNOWN_INGREDIENTS.flatMap((k) => [k.nameJa, k.nameEn, ...k.aliases]).filter(
      (s): s is string => typeof s === 'string' && s.trim() !== '' && s.length <= 60 && !isPlaceholderIngredient(s)
    )
  ),
].sort();

/** 成分DBに無い名前（ルールでも評価できないことが多い） */
const UNKNOWN_NAMES = Array.from({ length: 40 }, (_, i) => `ゲート未知成分${String.fromCharCode(0x30a2 + i)}`);

/** 刺激の報告が少ない成分（代わりの商品の候補を作る材料。候補が全部外れないように） */
const MILD_SPELLINGS = KNOWN_INGREDIENTS.filter((k) => k.riskLevel === 'safe').map((k) => k.nameJa);

const CATEGORIES: Product['category'][] = ['cleanser', 'toner', 'serum', 'cream', 'sunscreen', 'mask', 'lip', 'foundation'];
const BRANDS = ['ゲートブランドA', 'ゲートブランドB', 'GATE LAB'];

/** 1つの名前だけを読むと、そのまま1つの成分として読める名前（成分表示の決まりの材料） */
const LABEL_NAMES = KNOWN_INGREDIENTS.map((k) => k.nameJa)
  .filter((n) => /^[\p{Script=Katakana}\p{Script=Han}ー]{2,20}$/u.test(n))
  .filter((n) => {
    const parsed = parseIngredientLabel(n);
    return parsed.ingredients.length === 1 && parsed.ingredients[0] === n && parsed.activeIngredients.length === 0 && !parsed.isQuasiDrug;
  })
  .sort();

function ingredientsOf(rng: Rng, n: number, shared: readonly string[] = []): string[] {
  const own = Array.from({ length: n }, () => (rng.bool(0.1) ? rng.pick(UNKNOWN_NAMES) : rng.pick(SPELLINGS)));
  return [...new Set([...rng.sample(shared, rng.int(0, shared.length)), ...own])];
}

function product(id: string, name: string, category: Product['category'], ingredients: string[], brand = BRANDS[0]): Product {
  return {
    id,
    name,
    brand,
    country: 'JP',
    category,
    ingredients,
    ingredientSource: 'open_beauty_facts',
    isEstimatedFromMarketplaces: false,
  };
}

/** 肌荒れしたコスメ（1〜3）・使えるコスメ（0〜3）。共通の成分を混ぜて、比べる意味のある組にする */
function routineOf(rng: Rng): { bad: Product[]; safe: Product[]; category: Product['category'] } {
  const category = rng.pick(CATEGORIES);
  const shared = rng.sample(SPELLINGS, rng.int(0, 6));
  const bad = Array.from({ length: rng.int(1, 3) }, (_, i) =>
    product(`gate_bad_${i}`, `ゲート肌荒れ${i}`, rng.bool(0.8) ? category : rng.pick(CATEGORIES), ingredientsOf(rng, rng.int(1, 12), shared))
  );
  const safe = Array.from({ length: rng.int(0, 3) }, (_, i) =>
    product(`gate_safe_${i}`, `ゲート使える${i}`, rng.pick(CATEGORIES), ingredientsOf(rng, rng.int(1, 12), shared))
  );
  return { bad, safe, category };
}

/** 代わりの商品の候補（保存した製品）を入れる。返すのは入れた順の製品 */
function seedPool(rng: Rng, category: Product['category'], order?: (list: Product[]) => Product[]): Product[] {
  const pool = Array.from({ length: 24 }, (_, i) => {
    const mild = rng.sample(MILD_SPELLINGS, rng.int(3, 8));
    const extra = rng.bool(0.6) ? ingredientsOf(rng, rng.int(0, 3)) : [];
    return product(`gate_pool_${i}`, `ゲート候補${i}`, rng.bool(0.7) ? category : rng.pick(CATEGORIES), [...new Set([...mild, ...extra])], rng.pick(BRANDS));
  });
  for (const p of order ? order(pool) : pool) addProductToDynamicCache(p);
  return pool;
}

// ---------------------------------------------------------------------------------------------
// 決まりの読み方（仕様をそのまま書いた比べ役。実装の関数の組み立てには頼らない）
// ---------------------------------------------------------------------------------------------

const rating = (raw: string): KnownIngredient => findMatchingKnownIngredient(raw) ?? getOrGenerateIngredientExplanation(raw);
const keyOf = (raw: string): string => findMatchingKnownIngredient(raw)?.id ?? normalizeIngredientName(raw);

/** 同じ成分か：成分DBで同じ成分、または正規化した名前が同じ */
function sameIngredient(a: string, b: string): boolean {
  if (normalizeIngredientName(a) === normalizeIngredientName(b)) return true;
  const ka = findMatchingKnownIngredient(a);
  return !!ka && ka.id === findMatchingKnownIngredient(b)?.id;
}

const contains = (p: Product, raw: string): boolean => labelIngredients(p).some(({ raw: r }) => sameIngredient(r, raw));

interface Candidate {
  key: string;
  raw: string;
  products: Set<string>;
}

/** 原因候補の定義：肌荒れしたコスメのどれかにあり、使えるコスメのどれにも無い成分（成分DBの同じ成分・同じ名前で1つ） */
function expectedCandidates(bad: Product[], safe: Product[]): Map<string, Candidate> {
  const out = new Map<string, Candidate>();
  for (const p of bad) {
    for (const { raw } of labelIngredients(p)) {
      if (safe.some((s) => contains(s, raw))) continue;
      const key = keyOf(raw);
      const c = out.get(key) ?? { key, raw, products: new Set<string>() };
      c.products.add(p.name);
      out.set(key, c);
    }
  }
  return out;
}

/** 順位（high_irritant > moderate_irritant > active_caution > low_caution = unknown > safe） */
const PRIORITY: Record<string, number> = { high_irritant: 5, moderate_irritant: 4, active_caution: 3, low_caution: 2, unknown: 2, safe: 1 };
const STRONG = new Set(['high_irritant', 'moderate_irritant']);
const CAUTION_GROUP: Record<string, string> = { fragrance: 'scent', essential_oil: 'scent', drying_alcohol: 'alcohol' };
const MEDICAL_NOTICE = '皮膚科専門医にご相談ください';
const MAX_CULPRITS = 10;
const MAX_ALTERNATIVES = 3;

const culpritKey = (nameJa: string): string => keyOf(nameJa);

function analyze(bad: Product[], safe: Product[]): DifferentialAnalysisResult {
  return performDifferentialAnalysis(bad, safe);
}

/** 代わりの商品が守る決まり（avoid: 避ける成分の名前、bad: 勧めない製品、category: 探した種類） */
function alternativeViolations(
  alternatives: Product[],
  avoid: { raw: string; risk: KnownIngredient }[],
  registered: Product[],
  category: Product['category'] | undefined
): string[] {
  const errors: string[] = [];
  if (alternatives.length > MAX_ALTERNATIVES) errors.push(`${alternatives.length} alternatives (max ${MAX_ALTERNATIVES})`);
  const blocked = new Set<string>();
  for (const a of avoid) {
    if (a.risk.riskLevel === 'safe') continue;
    for (const name of [a.raw, a.risk.nameEn]) {
      const group = name ? CAUTION_GROUP[rating(name).category] : undefined;
      if (group) blocked.add(group);
    }
  }
  let seenCautioned = false;
  for (const alt of alternatives) {
    const tag = `alternative ${alt.id}`;
    if (registered.some((r) => r.id === alt.id)) errors.push(`${tag} is a registered product`);
    if (!hasVerifiedIngredients(alt)) errors.push(`${tag} has no verified ingredient list`);
    if (!isKnownBrand(alt.brand)) errors.push(`${tag} has no known brand`);
    if (alt.ingredientSource === 'user_label') errors.push(`${tag} is a user label`);
    if (category && productCategory(alt) !== category) errors.push(`${tag} is ${productCategory(alt)}, not ${category}`);
    const cautions = alt.cautionIngredients ?? [];
    if (cautions.length > 0) seenCautioned = true;
    else if (seenCautioned) errors.push(`${tag} without cautions is ranked after one with cautions`);
    for (const { raw } of labelIngredients(alt)) {
      for (const a of avoid) {
        if (a.risk.riskLevel !== 'safe' && sameIngredient(raw, a.raw)) errors.push(`${tag} contains avoided ${a.raw} as ${raw}`);
      }
      const r = rating(raw);
      if (!STRONG.has(r.riskLevel)) continue;
      const group = CAUTION_GROUP[r.category];
      if (!group || blocked.has(group)) errors.push(`${tag} contains strong irritant ${raw} (${r.riskLevel}, ${r.category})`);
      else if (!cautions.includes(raw)) errors.push(`${tag} contains ${raw} without a caution note`);
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------------------------
// 決まり
// ---------------------------------------------------------------------------------------------

/**
 * 事例が決まりを本当に試したか（候補が0件で「全部守った」にならないように）。決まりごとに、意味のある事例で exercise() を呼ぶ。
 * その割合が manifest.json の minExercisedShare より低ければ、破ったのと同じに数える
 */
let exercised = false;
const exercise = (when = true): void => {
  if (when) exercised = true;
};

interface Property {
  id: string;
  /** 1つの事例。破っていれば理由（入力つき）、守っていれば null */
  run: (rng: Rng) => Promise<string | null> | string | null;
}

const fail = (errors: string[], input: unknown): string | null =>
  errors.length === 0 ? null : `${errors.slice(0, 3).join('; ')} | input=${canonicalJson(input).slice(0, 1500)}`;

const PROPERTIES: Property[] = [
  {
    // culprits は、肌荒れしたコスメにあって使えるコスメに無い成分だけ。足りない・余計なものが無い。summary が原因候補と呼ぶ名前と数は、
    // そのうち刺激の報告が少ない成分（safe）を除いたもの。safe しか残らなければ、候補も「原因候補を含まない商品」も出さない
    id: 'differential.culprits_are_bad_minus_safe',
    run: (rng) => {
      const { bad, safe } = routineOf(rng);
      const result = analyze(bad, safe);
      const expected = expectedCandidates(bad, safe);
      exercise(expected.size > 0 && expected.size < expectedCandidates(bad, []).size);
      const errors: string[] = [];
      const badNames = new Set(bad.map((p) => p.name));
      const seen = new Set<string>();
      for (const c of result.culprits) {
        const key = culpritKey(c.nameJa);
        if (seen.has(key)) errors.push(`duplicate culprit ${c.nameJa}`);
        seen.add(key);
        if (!expected.has(key)) errors.push(`culprit ${c.nameJa} is not only in the irritating products`);
        if (safe.some((s) => contains(s, c.nameJa))) errors.push(`culprit ${c.nameJa} is in a usable product`);
        if (c.foundInProducts.length === 0 || c.foundInProducts.some((n) => !badNames.has(n))) errors.push(`culprit ${c.nameJa} has wrong foundInProducts`);
        const want = expected.get(key);
        if (want && canonicalJson([...want.products].sort()) !== canonicalJson([...c.foundInProducts].sort())) {
          errors.push(`culprit ${c.nameJa} found in ${c.foundInProducts.join('/')}, expected ${[...want.products].join('/')}`);
        }
        if (c.absenceConfirmedInSafeCount !== safe.length) errors.push(`absenceConfirmedInSafeCount ${c.absenceConfirmedInSafeCount} != ${safe.length}`);
      }
      if (result.culprits.length !== Math.min(MAX_CULPRITS, expected.size)) {
        errors.push(`${result.culprits.length} culprits shown, expected min(${MAX_CULPRITS}, ${expected.size})`);
      }
      const isGentle = (nameJa: string) => rating(nameJa).riskLevel === 'safe';
      const candidates = [...expected.values()].filter((e) => !isGentle(e.raw)).length;
      if (candidates > 0 && !result.summaryJa.includes(` ${candidates} 個`)) errors.push(`summary does not state ${candidates} candidates`);
      if (candidates === 0 && / \d+ 個|候補に挙が|候補として挙げ/.test(result.summaryJa)) errors.push(`no candidates but summary: ${result.summaryJa}`);
      if (candidates === 0 && result.safeAlternatives.length > 0) errors.push('no candidates but alternatives free of them');
      const named = /「(.*?)」(?:など|の) \d+ 個/.exec(result.summaryJa)?.[1] ?? '';
      for (const c of result.culprits) {
        if ((c.riskLevel === 'safe') !== isGentle(c.nameJa)) errors.push(`culprit ${c.nameJa} is rated ${c.riskLevel}`);
        if (c.riskLevel === 'safe' && named.split('、').includes(c.nameJa)) errors.push(`summary names ${c.nameJa}, rated safe, as a candidate`);
      }
      return fail(errors, { bad, safe });
    },
  },
  {
    // 並びは危険度の高い順、同じなら出てきた製品の多い順
    id: 'differential.culprits_ranked_by_risk',
    run: (rng) => {
      const { bad, safe } = routineOf(rng);
      const { culprits } = analyze(bad, safe);
      exercise(new Set(culprits.map((c) => PRIORITY[c.riskLevel])).size >= 2);
      const errors: string[] = [];
      for (let i = 1; i < culprits.length; i++) {
        const [a, b] = [culprits[i - 1], culprits[i]];
        const [pa, pb] = [PRIORITY[a.riskLevel], PRIORITY[b.riskLevel]];
        if (pa < pb || (pa === pb && a.foundInProducts.length < b.foundInProducts.length)) {
          errors.push(`${a.nameJa}(${a.riskLevel},${a.foundInProducts.length}) before ${b.nameJa}(${b.riskLevel},${b.foundInProducts.length})`);
        }
      }
      return fail(errors, { bad, safe });
    },
  },
  {
    // 製品の順・成分の順を入れ替えても、原因候補は同じ（10 を超えて切られるときは、危険度と製品の数の並びが同じ）
    id: 'differential.order_independent',
    run: (rng) => {
      const { bad, safe } = routineOf(rng);
      const a = analyze(bad, safe);
      exercise(a.culprits.length >= 2);
      const shuffle = (list: Product[]) => rng.shuffle(list).map((p) => ({ ...p, ingredients: rng.shuffle(p.ingredients) }));
      const b = analyze(shuffle(bad), shuffle(safe));
      const total = expectedCandidates(bad, safe).size;
      const view = (r: DifferentialAnalysisResult) =>
        total <= MAX_CULPRITS
          ? r.culprits.map((c) => `${culpritKey(c.nameJa)}|${c.riskLevel}|${[...c.foundInProducts].sort().join('/')}`).sort()
          : r.culprits.map((c) => `${PRIORITY[c.riskLevel]}|${c.foundInProducts.length}`);
      const errors = canonicalJson(view(a)) === canonicalJson(view(b)) ? [] : [`culprits changed with order: ${view(a).join(',')} vs ${view(b).join(',')}`];
      return fail(errors, { bad, safe });
    },
  },
  {
    // 使えるコスメに、ある原因候補を含む製品を足すと、その成分は候補から外れ、新しい候補は増えない
    id: 'differential.adding_usable_product_only_removes',
    run: (rng) => {
      const { bad, safe } = routineOf(rng);
      const before = expectedCandidates(bad, safe);
      const first = analyze(bad, safe).culprits[0];
      if (!first) return null;
      exercise();
      const added = product('gate_safe_added', 'ゲート追加', rng.pick(CATEGORIES), [first.nameJa, ...ingredientsOf(rng, rng.int(0, 5))]);
      const after = analyze(bad, [...safe, added]);
      const errors: string[] = [];
      for (const c of after.culprits) {
        const key = culpritKey(c.nameJa);
        if (key === culpritKey(first.nameJa)) errors.push(`${c.nameJa} stays a culprit after a usable product with it was added`);
        if (!before.has(key)) errors.push(`${c.nameJa} became a culprit after a usable product was added`);
      }
      return fail(errors, { bad, safe, added });
    },
  },
  {
    // 原因候補があるときは、医師への相談の文を必ず出す。無いときは「差異なし」の要約。肌荒れしたコスメが無ければ空
    id: 'differential.summary_and_medical_notice',
    run: (rng) => {
      const { bad, safe } = routineOf(rng);
      const r = analyze(bad, safe);
      exercise(r.culprits.length > 0);
      const errors: string[] = [];
      if (r.culprits.length > 0 && !r.adviceJa.some((t) => t.includes(MEDICAL_NOTICE))) errors.push('culprits without the dermatologist notice');
      if (r.culprits.length === 0 && !r.summaryJa.includes('顕著な成分の差異が見つかりませんでした')) errors.push(`no culprits but summary: ${r.summaryJa}`);
      if (safe.length === 0 && r.culprits.length > 0 && !r.summaryJa.includes('使えるコスメが未登録')) errors.push('no usable products but the summary claims a comparison');
      const empty = analyze([], safe);
      if (empty.culprits.length + empty.safeAlternatives.length + empty.adviceJa.length !== 0) errors.push('empty irritating list still gives results');
      return fail(errors, { bad, safe });
    },
  },
  {
    // 代わりの商品：3つまで・確認済みの全成分・ブランドあり・同じ種類・登録した製品でない・原因候補と強い刺激成分を含まない
    id: 'differential.alternatives_are_safe',
    run: (rng) => {
      const { bad, safe, category } = routineOf(rng);
      seedPool(rng, category);
      const r = analyze(bad, safe);
      const avoid = [...expectedCandidates(bad, safe).values()].map((c) => ({ raw: c.raw, risk: rating(c.raw) }));
      exercise(r.safeAlternatives.length > 0 && avoid.some((a) => a.risk.riskLevel !== 'safe'));
      return fail(alternativeViolations(r.safeAlternatives, avoid, [...bad, ...safe], mostCommonCategory(bad)), { bad, safe, alternatives: r.safeAlternatives });
    },
  },
  {
    // 代わりの商品は、保存した製品の順で変わらない（同じ候補の集まりなら同じ答え）
    id: 'differential.alternatives_independent_of_pool_order',
    run: async (rng) => {
      const { bad, safe, category } = routineOf(rng);
      const seed = rng.int(0, 2 ** 30);
      seedPool(new Rng(seed), category);
      const a = analyze(bad, safe).safeAlternatives.map((p) => p.id);
      await resetAppState(seed);
      seedPool(new Rng(seed), category, (list) => rng.shuffle(list));
      const b = analyze(bad, safe).safeAlternatives.map((p) => p.id);
      exercise(a.length >= 2);
      return fail(canonicalJson(a) === canonicalJson(b) ? [] : [`alternatives ${a.join(',')} vs ${b.join(',')}`], { bad, safe });
    },
  },
  {
    // 1つの製品の分析：件数の合計は成分の数。強い刺激成分がある製品を「安全」と言わない。注意の文は疑わしい成分があるときだけ
    id: 'single.counts_and_safety',
    run: (rng) => {
      const category = rng.pick(CATEGORIES);
      const p = product('gate_single', 'ゲート単品', category, ingredientsOf(rng, rng.int(1, 20)));
      const r = analyzeProduct(p);
      exercise(r.ingredients.some((i) => i.isSuspect));
      const errors: string[] = [];
      const counted = Object.values(r.riskCounts).reduce((s, n) => s + n, 0);
      const listed = labelIngredients(p).filter(({ raw }) => !isPlaceholderIngredient(raw)).length;
      if (counted !== r.ingredients.length || counted !== listed) errors.push(`riskCounts ${counted}, ingredients ${r.ingredients.length}, label ${listed}`);
      const levels = r.ingredients.map((i) => i.riskLevel);
      if (r.riskCounts.high_irritant > 0 && r.overallRiskLevel !== 'warning') errors.push(`high irritant but overall ${r.overallRiskLevel}`);
      if (r.overallRiskLevel === 'safe' && levels.some((l) => l === 'high_irritant' || l === 'moderate_irritant' || l === 'active_caution')) {
        errors.push('rated safe with an irritant or active');
      }
      const anySuspect = r.ingredients.some((i) => i.isSuspect);
      if (anySuspect !== r.warningsJa.length > 0) errors.push(`suspects ${anySuspect} but ${r.warningsJa.length} warnings`);
      return fail(errors, p);
    },
  },
  {
    // 成分の順を入れ替えても、重ねて書いても、件数と総合判定は同じ
    id: 'single.order_and_duplicate_independent',
    run: (rng) => {
      const p = product('gate_single', 'ゲート単品', rng.pick(CATEGORIES), ingredientsOf(rng, rng.int(1, 20)));
      const view = (x: Product) => {
        const r = analyzeProduct(x);
        return canonicalJson({ counts: r.riskCounts, overall: r.overallRiskLevel, warnings: [...r.warningsJa].sort() });
      };
      exercise(p.ingredients.length >= 3);
      const base = view(p);
      const shuffled = view({ ...p, ingredients: rng.shuffle(p.ingredients) });
      const doubled = view({ ...p, ingredients: [...p.ingredients, rng.pick(p.ingredients)] });
      const errors = [...(shuffled !== base ? ['changed with ingredient order'] : []), ...(doubled !== base ? ['changed with a repeated ingredient'] : [])];
      return fail(errors, p);
    },
  },
  {
    // 「注意」「要注意」の製品にだけ代わりの商品を出し、それは疑わしい成分を含まない、確認済みの同じ種類の製品
    id: 'single.alternatives_are_safe',
    run: (rng) => {
      const category = rng.pick(CATEGORIES);
      seedPool(rng, category);
      const p = product('gate_single', 'ゲート単品', category, ingredientsOf(rng, rng.int(1, 15)));
      const r = analyzeProduct(p);
      exercise((r.safeAlternatives?.length ?? 0) > 0);
      const errors: string[] = [];
      const shouldOffer = r.overallRiskLevel === 'caution' || r.overallRiskLevel === 'warning';
      if (shouldOffer !== (r.safeAlternatives !== undefined)) errors.push(`overall ${r.overallRiskLevel} but alternatives ${r.safeAlternatives === undefined ? 'missing' : 'present'}`);
      if (r.safeAlternatives) {
        const suspects = r.ingredients.filter((i) => i.isSuspect);
        const avoidItems = suspects.length > 0 ? suspects : r.ingredients.filter((i) => i.riskLevel === 'low_caution' && !i.raisedForLabel);
        // 1つの製品の分析では、避ける成分に「刺激の報告が少ない」の評価を付けない（安全な成分も避ける）
        const avoid = avoidItems.map((i) => ({ raw: i.rawName, risk: { ...rating(i.rawName), riskLevel: 'low_caution' as const } }));
        errors.push(...alternativeViolations(r.safeAlternatives, avoid, [p], category));
      }
      return fail(errors, { product: p, alternatives: r.safeAlternatives });
    },
  },
  {
    // 組み合わせチェック：同じ製品を2回入れても、順を変えても、注意は同じ
    id: 'current_use.duplicate_and_order_independent',
    run: (rng) => {
      const products = Array.from({ length: rng.int(1, 5) }, (_, i) => product(`gate_cur_${i}`, `ゲート使用中${i}`, rng.pick(CATEGORIES), ingredientsOf(rng, rng.int(1, 10))));
      const view = (list: Product[]) => {
        const r = checkCurrentUse(list);
        exercise(r.findings.length > 0);
        return canonicalJson({ names: [...r.productNames].sort(), findings: r.findings.map((f) => f.id).sort() });
      };
      const base = view(products);
      const other = view(rng.shuffle([...products, rng.pick(products)]));
      return fail(base === other ? [] : [`${base} vs ${other}`], products);
    },
  },
  {
    // 成分表示：「、」で並べた名前は、そのまま同じ順で読める。区切り（、 , 改行）と「全成分：」の見出しで変わらない
    id: 'label.round_trip_and_separators',
    run: (rng) => {
      const names = [...new Set(rng.sample(LABEL_NAMES, rng.int(1, 25)))];
      const errors: string[] = [];
      const want = canonicalJson(names);
      exercise(names.length >= 2);
      for (const text of [names.join('、'), names.join(', '), names.join('\n'), `全成分：${names.join('、')}`, `【全成分】${names.join('、')}`]) {
        const parsed = parseIngredientLabel(text);
        if (canonicalJson(parsed.ingredients) !== want) errors.push(`${JSON.stringify(text.slice(0, 80))} → ${parsed.ingredients.join('|')}`);
        if (parsed.isQuasiDrug || parsed.activeIngredients.length > 0 || parsed.undisclosedCount !== 0) errors.push('plain list read as a quasi-drug label');
      }
      return fail(errors, names);
    },
  },
  {
    // 医薬部外品の表示：「有効成分：…」「その他の成分：…」を分けて読み、「他 n成分」を数える
    id: 'label.quasi_drug_groups',
    run: (rng) => {
      const all = rng.sample(LABEL_NAMES, rng.int(2, 20));
      const cut = rng.int(1, all.length - 1);
      const [active, others] = [all.slice(0, cut), all.slice(cut)];
      const hidden = rng.int(0, 9);
      const text = `有効成分：${active.join('、')} その他の成分：${others.join('、')}${hidden > 0 ? `、他${hidden}成分` : ''}`;
      const parsed = parseIngredientLabel(text);
      exercise();
      const errors: string[] = [];
      if (canonicalJson(parsed.activeIngredients) !== canonicalJson(active)) errors.push(`active ${parsed.activeIngredients.join('|')}`);
      if (canonicalJson(parsed.ingredients) !== canonicalJson(others)) errors.push(`others ${parsed.ingredients.join('|')}`);
      if (!parsed.isQuasiDrug) errors.push('not read as a quasi-drug label');
      if (parsed.undisclosedCount !== hidden) errors.push(`undisclosed ${parsed.undisclosedCount} != ${hidden}`);
      return fail(errors, text);
    },
  },
  {
    // 壊れた・でたらめな表示でも止まらず、空の名前を返さず、同じ入力には同じ答え
    id: 'label.robust_on_noise',
    run: (rng) => {
      const alphabet = [...'、,;\n ()（）【】「」※*★:：・/水グリセリン有効成分その他の他3成分医薬部外品全成分BG1,3-ABCé﷽'];
      const text = Array.from({ length: rng.int(0, 300) }, () => rng.pick(alphabet)).join('');
      const errors: string[] = [];
      let a, b;
      try {
        a = parseIngredientLabel(text);
        b = parseIngredientLabel(text);
      } catch (e) {
        return fail([`threw ${(e as Error).message}`], text);
      }
      exercise(a.ingredients.length + a.activeIngredients.length > 0);
      if ([...a.ingredients, ...a.activeIngredients].some((s) => typeof s !== 'string' || s.trim() === '')) errors.push('empty name');
      if (!Number.isInteger(a.undisclosedCount) || a.undisclosedCount < 0 || a.undisclosedCount > 999) errors.push(`undisclosed ${a.undisclosedCount}`);
      if (canonicalJson(a) !== canonicalJson(b)) errors.push('different answers for the same text');
      return fail(errors, text);
    },
  },
  {
    // マイルーティンのファイル：書き出して読むと同じ2つのリスト。入力した成分表示・お店の説明・サンプルの製品は入らない
    id: 'share.file_round_trip_excludes_private',
    run: (rng) => {
      const { snapshot, expected, excluded } = snapshotOf(rng, 20, true);
      const back = share.parseRoutine(share.serializeRoutine(snapshot, FIXED_NOW), FIXED_NOW);
      exercise(excluded > 0 && expected.badProducts.length + expected.usable.length > 0);
      const errors: string[] = [];
      if (canonicalJson(back) !== canonicalJson(expected)) errors.push(`read back differs: ${canonicalJson(back).slice(0, 300)}`);
      if (share.excludedCount(snapshot) !== excluded) errors.push(`excludedCount ${share.excludedCount(snapshot)} != ${excluded}`);
      return fail(errors, snapshot);
    },
  },
  {
    // 共有のリンク（QR）：書き出して読むと、ID・ブランド・名前が同じ順で戻る（使えるコスメは今も使っている）
    id: 'share.link_round_trip',
    run: async (rng) => {
      const { snapshot, expected } = snapshotOf(rng, 3, true);
      const url = await share.encodeShareLink(snapshot);
      if (url === null) {
        const total = expected.badProducts.length + expected.usable.length;
        return total <= 2 ? fail([`no link for ${total} products`], snapshot) : null;
      }
      exercise(expected.badProducts.length + expected.usable.length > 0);
      const fragment = share.shareFragment(url);
      const back = fragment ? await share.decodeShareFragment(fragment, FIXED_NOW) : null;
      const refs = (s: RoutineSnapshot | null) =>
        s && { bad: s.badProducts.map((p) => [p.id, p.brand, p.name]), usable: s.usable.map((e) => [e.product.id, e.product.brand, e.product.name, e.inUse]) };
      const want = {
        bad: expected.badProducts.map((p) => [p.id, p.brand, p.name]),
        usable: expected.usable.map((e) => [e.product.id, e.product.brand, e.product.name, true]),
      };
      return fail(canonicalJson(refs(back)) === canonicalJson(want) ? [] : [`link read back ${canonicalJson(refs(back))}`], snapshot);
    },
  },
  {
    // PNG の中のデータ：書いた文字がそのまま読める。ほかのキーワードでは読めない
    id: 'share.png_text_round_trip',
    run: (rng) => {
      // アプリが書くのはいつも JSON（空の文字は書かない）
      const alphabet = [...'abcXYZ019 {}[]":,あいうアイウ成分水\\é😀'];
      const text = Array.from({ length: rng.int(1, 400) }, () => rng.pick(alphabet)).join('');
      exercise(text.length > 0);
      const png = minimalPng();
      const errors: string[] = [];
      const withText = share.addPngText(png, share.ROUTINE_PNG_KEYWORD, text);
      if (!withText) return fail(['addPngText returned null'], text);
      if (share.readPngText(withText, share.ROUTINE_PNG_KEYWORD) !== text) errors.push('text read back differs');
      if (share.readPngText(png, share.ROUTINE_PNG_KEYWORD) !== null) errors.push('text found in a PNG without it');
      if (share.readPngText(withText, 'other-keyword') !== null) errors.push('text found under another keyword');
      return fail(errors, text);
    },
  },
  {
    // 検索の読み：読みを2回とっても1回と同じ（同じ語は同じ読みになる）
    id: 'search.key_idempotent',
    run: (rng) => {
      const words = SEARCH_CASES.flatMap((c) => [c.query, c.brand, c.name]);
      // 離れた濁点・半濁点（「ウ/ﾞ」「カ゛」）も入れる：区切りを外した後に前の文字と結合しない
      const alphabet = [...'アイウヴァォーｶ　 ABCabcＡＢＣ１２3・/-ﾞﾟ゛゜'];
      const text = rng.bool(0.5) ? rng.pick(words) : Array.from({ length: rng.int(0, 30) }, () => rng.pick(alphabet)).join('');
      const once = searchKey(text);
      exercise(once !== text);
      return fail(searchKey(once) === once ? [] : [`${JSON.stringify(once)} → ${JSON.stringify(searchKey(once))}`], text);
    },
  },
];

/** マイルーティンの2つのリスト（private: 書き出さない製品も混ぜる）と、読み戻したときの答え */
function snapshotOf(rng: Rng, max: number, withPrivate: boolean): { snapshot: RoutineSnapshot; expected: RoutineSnapshot; excluded: number } {
  let n = 0;
  const persistable = (): Product => {
    const p: Product = {
      id: `obf_gate_${n++}`,
      name: `ゲート共有${n}`,
      brand: rng.pick(BRANDS),
      country: rng.pick(['JP', 'KR', 'US', 'EU'] as const),
      category: rng.pick(CATEGORIES),
      ingredients: ingredientsOf(rng, rng.int(0, 8)).filter((s) => !/[\r\n\t]/.test(s)),
      ingredientSource: rng.pick(['open_beauty_facts', 'web_page'] as const),
    };
    if (rng.bool(0.2)) {
      p.isQuasiDrug = true;
      p.activeIngredientsJa = [rng.pick(LABEL_NAMES)];
    }
    return p;
  };
  const privateOne = (): Product => {
    const kind = rng.int(0, 4);
    const base = persistable();
    if (kind === 0) return { ...base, id: `sample_gate_${n}` };
    if (kind === 1) return { ...base, id: `label_gate_${n}`, ingredientSource: 'user_label' };
    if (kind === 2) return { ...base, id: `shoptext_gate_${n}`, ingredientSource: 'shop_listing' };
    if (kind === 3) return { ...base, ingredientSource: 'shop_yahoo' };
    return { ...base, ingredientSource: 'user_label' };
  };
  const list = (k: number) => Array.from({ length: k }, () => (withPrivate && rng.bool(0.25) ? privateOne() : persistable()));
  const bad = list(rng.int(0, max));
  const usable: UsableEntry[] = list(rng.int(0, max)).map((product) => ({ product, addedAt: FIXED_NOW - rng.int(0, 10 ** 9), inUse: rng.bool() }));
  const isPrivate = (p: Product) =>
    p.id.startsWith('sample_') || p.id.startsWith('label_') || p.id.startsWith('shoptext_') || ['user_label', 'shop_listing', 'shop_yahoo'].includes(p.ingredientSource ?? '');
  const expected: RoutineSnapshot = { badProducts: bad.filter((p) => !isPrivate(p)), usable: usable.filter((e) => !isPrivate(e.product)) };
  const excluded = [...bad, ...usable.map((e) => e.product)].filter(isPrivate).length;
  return { snapshot: { badProducts: bad, usable }, expected, excluded };
}

/** 1×1 の PNG（署名・IHDR・IDAT・IEND） */
function minimalPng(): Uint8Array {
  const chunk = (type: string, data: number[]) => {
    const bytes = [...type].map((c) => c.charCodeAt(0)).concat(data);
    const len = data.length;
    return [len >>> 24, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...bytes, ...u32(crc32(bytes))];
  };
  const idat = [0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01];
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]),
    ...chunk('IDAT', idat),
    ...chunk('IEND', []),
  ]);
}
const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function crc32(bytes: number[]): number {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------------------------------
// 実行
// ---------------------------------------------------------------------------------------------

async function main(): Promise<void> {
  const MAX_EXAMPLES = 5;
  const casesArg = process.argv.find((a) => a.startsWith('--cases='));
  const cases = casesArg ? Number(casesArg.slice('--cases='.length)) : manifest.casesPerProperty;

  const results: { id: string; cases: number; exercised: number; violations: number; examples: { case: number; error: string }[] }[] = [];
  const codeIds = PROPERTIES.map((p) => p.id);
  const manifestErrors = [
    ...manifest.properties.filter((id) => !codeIds.includes(id)).map((id) => `manifest lists ${id}, which the code does not run`),
    ...codeIds.filter((id) => !manifest.properties.includes(id)).map((id) => `code runs ${id}, which the manifest does not list`),
  ];

  for (const prop of PROPERTIES) {
    const r = { id: prop.id, cases, exercised: 0, violations: 0, examples: [] as { case: number; error: string }[] };
    for (let i = 0; i < cases; i++) {
      const seed = seedOf(`${manifest.seed}:${prop.id}:${i}`);
      await resetAppState(seed);
      let error: string | null;
      exercised = false;
      try {
        error = await quietly(() => prop.run(new Rng(seed)));
      } catch (e) {
        error = `threw ${(e as Error).stack?.split('\n').slice(0, 3).join(' ') ?? String(e)}`;
      }
      if (exercised) r.exercised++;
      if (error) {
        r.violations++;
        if (r.examples.length < MAX_EXAMPLES) r.examples.push({ case: i, error });
      }
    }
    // 試せた事例が少なすぎる決まりは、守ったことにならない
    if (cases > 0 && r.exercised / cases < manifest.minExercisedShare) {
      r.violations++;
      r.examples.push({ case: -1, error: `only ${r.exercised} of ${cases} cases exercised the rule (min share ${manifest.minExercisedShare})` });
    }
    results.push(r);
  }

  const offline = fetchIsOffline();
  const violations = results.reduce((s, r) => s + r.violations, 0) + manifestErrors.length + (offline ? 0 : 1);
  const output: CheckOutput = {
    id: 'invariants',
    value: violations,
    detail: {
      seed: manifest.seed,
      cases_per_property: cases,
      properties: results.length,
      cases_total: results.reduce((s, r) => s + r.cases, 0),
      manifest_errors: manifestErrors,
      fetch_offline: offline,
      stubbed_fetch_calls: stubbedFetchCalls,
      results,
    },
  };
  writeOutput(output);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(2);
  }
);
