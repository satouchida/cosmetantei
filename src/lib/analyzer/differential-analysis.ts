import { ProductIdentity } from '../search/product-identity';
import { shownLabels } from '../display-brand';
import { getOrGenerateIngredientExplanation } from '../services/dynamic-ingredient-service';
import { isSampleProduct, withoutSamples } from '../sample-routine';
import { splitCulprits } from '../culprit-groups';
import { hasKnownIngredients, isPlaceholderIngredient } from '../listed-ingredients';
import { ingredientMatchKey } from '../utils/ingredient-name';
import { findPairFindings, PairContext } from './pair-rules';
import { mostCommonCategory, mostCommonSubKind } from './product-category';
import { mostCommonForm } from './product-form';
import { findMatchingKnownIngredient, labelIngredients } from './ingredient-match';
import { findSafeAlternatives } from './alternative-gate';
import {
  CulpritIngredient,
  CurrentUseCheckResult,
  DifferentialAnalysisResult,
  KnownIngredient,
  PairFinding,
  Product,
  RoutineCheckResult,
  UserRoutineState,
} from '../types';

/** 肌荒れしたコスメにだけある成分（原因候補になる前の形） */
interface CulpritCandidate {
  nameJa: string;
  nameEn: string;
  matchedKnown?: KnownIngredient;
  foundInProducts: string[];
}

/**
 * 差分分析（あぶり出し）：
 * 「肌荒れしたコスメ群」に含まれ、「安全に使えるコスメ群」には含まれていない成分を抽出してランク付けする。
 * 成分が分からない製品は比べられないので外し、notComparedProducts に入れる（「差異なし」「比較した」と誤って伝えない）
 */
export function performDifferentialAnalysis(
  registeredBad: Product[],
  registeredSafe: Product[],
  /** 代わりの商品に出さない、ほかに登録した製品。肌荒れした・使えるコスメ（registeredBad・registeredSafe）は必ず除く */
  otherRegistered: readonly ProductIdentity[] = []
): DifferentialAnalysisResult {
  const badProducts = registeredBad.filter(hasKnownIngredients);
  const safeProducts = registeredSafe.filter(hasKnownIngredients);
  const notComparedProducts = [...registeredBad, ...registeredSafe].filter((p) => !hasKnownIngredients(p));
  const skipped = notComparedProducts.length > 0 && { notComparedProducts };

  if (badProducts.length === 0) {
    return {
      badProducts: [],
      safeProducts: [],
      ...skipped,
      culprits: [],
      sharedIngredients: [],
      summaryJa:
        registeredBad.length === 0
          ? '比較する「肌荒れしたコスメ」が指定されていません。'
          : '登録されている「肌荒れしたコスメ」の成分が分からないため、比較できませんでした。パッケージの成分表示を入力して登録し直すと、原因になりうる成分の候補を絞り込めます。',
      adviceJa: [],
      safeAlternatives: [],
    };
  }

  const { safeIngredientIds, safeNormalizedNames } = safeIngredientSets(safeProducts);
  const candidateMap = candidatesAbsentFromSafe(badProducts, safeIngredientIds, safeNormalizedNames);
  // 容疑成分（Culprits）をリスク度と出現回数でランキング
  const culprits = culpritsOf(candidateMap, safeProducts);
  sortByRisk(culprits);
  const { summaryJa, adviceJa } = summaryAndAdvice(culprits, safeProducts, {
    hasRegisteredSafe: registeredSafe.length > 0,
    skippedBad: badProducts.length < registeredBad.length,
  });

  // 肌荒れした製品を一緒に使っていた場合の組み合わせの注意
  const pairFindings = pairFindingsFor(badProducts, 'trouble');

  // あぶり出された疑わしい成分を含まない代替コスメを、肌荒れした製品に多い種類（と、その中の下位の種類）から探す
  // （種類が分からなければ出さない）。登録した製品（肌荒れした・使えるコスメ）は勧めない。
  // 刺激の報告が少ない成分しか残らなければ、避ける成分が無いので「原因候補を含まない商品」として勧めない
  const category = mostCommonCategory(badProducts);
  const safeAlternatives = category && splitCulprits(culprits).candidates.length > 0
    ? findSafeAlternatives(culprits, [...registeredBad, ...registeredSafe, ...otherRegistered], 3, {
        category,
        subKind: mostCommonSubKind(badProducts, category),
        profile: { form: mostCommonForm(badProducts, category) },
      })
    : [];

  return {
    badProducts,
    safeProducts,
    ...skipped,
    culprits: culprits.slice(0, 10),
    ...(pairFindings.length > 0 && { pairFindings }),
    sharedIngredients: Array.from(safeNormalizedNames),
    summaryJa,
    adviceJa,
    safeAlternatives,
  };
}

/** 比べる成分名（成分リストの代わりに入っている文は除く） */
function comparedNames(product: Product): string[] {
  return labelIngredients(product)
    .map(({ raw }) => raw)
    .filter((raw) => !isPlaceholderIngredient(raw));
}

/** 同じ成分かを比べるキー（成分DBにあれば ID、無ければ比べるための名前。英語・韓国語も日本語にそろえる） */
const ingredientKey = (raw: string): string => findMatchingKnownIngredient(raw)?.id ?? ingredientMatchKey(raw);

/** 安全なコスメに含まれる全成分ID・正規化名（英語・韓国語の名前は日本語にそろえる）のセット */
function safeIngredientSets(safeProducts: Product[]): { safeIngredientIds: Set<string>; safeNormalizedNames: Set<string> } {
  const safeIngredientIds = new Set<string>();
  const safeNormalizedNames = new Set<string>();

  safeProducts.forEach((p) => {
    comparedNames(p).forEach((ing) => {
      const norm = ingredientMatchKey(ing);
      safeNormalizedNames.add(norm);
      const matched = findMatchingKnownIngredient(ing);
      if (matched) {
        safeIngredientIds.add(matched.id);
      }
    });
  });
  return { safeIngredientIds, safeNormalizedNames };
}

/** 肌荒れコスメに含まれる成分の出現頻度と安全コスメ不在判定 */
function candidatesAbsentFromSafe(
  badProducts: Product[],
  safeIngredientIds: Set<string>,
  safeNormalizedNames: Set<string>
): Map<string, CulpritCandidate> {
  const candidateMap = new Map<string, CulpritCandidate>();

  badProducts.forEach((p) => {
    comparedNames(p).forEach((ing) => {
      const norm = ingredientMatchKey(ing);
      const matched = findMatchingKnownIngredient(ing);
      const key = matched ? matched.id : norm;

      // 安全コスメに含まれているか厳密に判定
      const isPresentInSafe =
        (matched && safeIngredientIds.has(matched.id)) ||
        safeNormalizedNames.has(norm);

      if (!isPresentInSafe) {
        if (!candidateMap.has(key)) {
          candidateMap.set(key, {
            nameJa: matched ? matched.nameJa : ing,
            nameEn: matched ? matched.nameEn : ing,
            matchedKnown: matched,
            foundInProducts: [p.name],
          });
        } else {
          const entry = candidateMap.get(key)!;
          if (!entry.foundInProducts.includes(p.name)) {
            entry.foundInProducts.push(p.name);
          }
        }
      }
    });
  });
  return candidateMap;
}

/** 肌荒れしたコスメにだけある成分を、原因候補の形にする */
function culpritsOf(candidateMap: Map<string, CulpritCandidate>, safeProducts: Product[]): CulpritIngredient[] {
  return Array.from(candidateMap.values()).map((c) => {
    const matched = c.matchedKnown;
    // 既知DBに無い成分もルール推論で評価し、単品分析と同じリスク度（未評価を含む）を使う
    const resolved = matched ?? getOrGenerateIngredientExplanation(c.nameJa);
    return {
      nameJa: c.nameJa,
      nameEn: c.nameEn,
      riskLevel: resolved.riskLevel,
      category: resolved.category,
      reasonJa: matched
        ? matched.reasonJa
        : safeProducts.length > 0
          ? '使えているアイテムには入っていない成分です。個人のアレルギー・相性の可能性があります。'
          : resolved.riskLevel !== 'unknown'
            ? // ルールで評価できた成分（水など）に「データがない」と書かない（バッジの段階と食い違う）
              resolved.reasonJa
            : '刺激性のデータがない成分です。問題なく使えるコスメと比較すると、候補かどうかを絞り込めます。',
      foundInProducts: c.foundInProducts,
      absenceConfirmedInSafeCount: safeProducts.length,
    };
  });
}

/** リスク度順に並び替え（high_irritant > moderate_irritant > active_caution > low_caution > safe） */
function sortByRisk(culprits: CulpritIngredient[]): void {
  const priorityOrder = {
    high_irritant: 5,
    moderate_irritant: 4,
    active_caution: 3,
    low_caution: 2,
    unknown: 2,
    safe: 1,
  };

  culprits.sort((a, b) => {
    const pA = priorityOrder[a.riskLevel] || 0;
    const pB = priorityOrder[b.riskLevel] || 0;
    if (pB !== pA) return pB - pA;
    return b.foundInProducts.length - a.foundInProducts.length;
  });
}

const RE_ENTER_ADVICE = '成分が分からないコスメの成分表示を入力して登録し直すと、もう一度比べられます。';

/**
 * サマリーとアドバイス生成。safeProducts は比べた（成分が分かる）使えるコスメ。
 * hasRegisteredSafe：成分が分からないものも含めて使えるコスメの登録があるか。skippedBad：比べなかった肌荒れしたコスメがあるか
 */
function summaryAndAdvice(
  culprits: CulpritIngredient[],
  safeProducts: Product[],
  { hasRegisteredSafe, skippedBad }: { hasRegisteredSafe: boolean; skippedBad: boolean }
): { summaryJa: string; adviceJa: string[] } {
  let summaryJa = '';
  const adviceJa: string[] = [];

  const { candidates, gentle } = splitCulprits(culprits);
  // 安全なコスメが無いと比較による絞り込みはできないため、そのことを明示する
  const notNarrowed = `${hasRegisteredSafe ? '登録されている使えるコスメの成分が分からない' : '使えるコスメが未登録の'}ため、比較による絞り込みはしていません。`;
  // 肌の手当ての仕方は書かない（医師法第17条。利用規約の第3条と同じ言い方）
  const medicalNotice = '赤みやヒリつきなどがあるときは使用を中止し、皮膚科専門医にご相談ください。';

  if (candidates.length > 0) {
    const top = candidates.slice(0, 3).map((c) => c.nameJa);
    // 全部の名前を挙げたときは「など」を付けない（「「エタノール」など 1 個」としない）
    const named = `「${top.join('、')}」${candidates.length > top.length ? 'など' : 'の'} ${candidates.length} 個`;
    summaryJa =
      safeProducts.length > 0
        ? `使えているアイテムと比較した結果、肌トラブルの要因になった可能性のある成分として${named}${candidates.length > top.length ? 'の成分' : ''}が候補に挙がりました。`
        : `${notNarrowed}肌荒れしたコスメの成分のうち${named}を候補として挙げています。${hasRegisteredSafe ? '成分の分かる' : ''}使えるコスメを追加すると、候補を絞り込めます。`;

    const highRisks = candidates.filter(
      (c) => c.riskLevel === 'high_irritant' || c.riskLevel === 'moderate_irritant'
    );
    if (highRisks.length > 0) {
      adviceJa.push(
        `特に【${highRisks.map((c) => c.nameJa).join('、')}】は敏感肌にとって強い刺激やアレルゲンになりやすい代表的成分です。`
      );
    }

    adviceJa.push(
      '今後のコスメ選びでは、これらの成分を含まない製品（無香料・アルコールフリーなど）を候補にして、初めて使うときは腕の内側などの目立たない部分で試してください。'
    );
    adviceJa.push(medicalNotice);
  } else if (gentle.length > 0) {
    // 残ったのが刺激の報告が少ない成分だけ：原因候補とは呼ばない。まれに合わないことはあるので「原因ではない」とも書かない
    summaryJa =
      (safeProducts.length > 0
        ? '使えているアイテムと比較した結果、刺激になりやすい成分の候補は見つかりませんでした。肌荒れしたコスメだけに入っている成分は、どれも刺激の報告が少ないものです。'
        : `${notNarrowed}肌荒れしたコスメの成分は、どれも刺激の報告が少ないものでした。`) +
      (skippedBad ? '成分が分からない肌荒れしたコスメは比べていないため、原因になりうる成分が残っている可能性があります。' : '');
    adviceJa.push(
      skippedBad
        ? RE_ENTER_ADVICE
        : '刺激の報告が少ない成分でも、体質によってはまれに合わないことがあります。使用量・摩擦・肌のバリア状態の低下・併用による刺激の可能性もあります。'
    );
    adviceJa.push(medicalNotice);
  } else if (skippedBad) {
    // 比べていない肌荒れしたコスメがあるときは「差異なし」「摩擦など」と結論づけない
    summaryJa =
      '成分の分かる肌荒れしたコスメと使えるコスメの間では、顕著な成分の差異が見つかりませんでした。成分が分からない肌荒れしたコスメは比べていないため、原因になりうる成分が残っている可能性があります。';
    adviceJa.push(RE_ENTER_ADVICE);
  } else {
    summaryJa = '肌荒れした製品と使えている製品の間で顕著な成分の差異が見つかりませんでした。';
    adviceJa.push('成分そのものではなく、使用量・摩擦・肌のバリア状態の低下・または併用による刺激の可能性があります。');
  }
  return { summaryJa, adviceJa };
}

/** 製品をまたぐ組み合わせの注意（成分DB、無ければルールで成分を判定） */
function pairFindingsFor(products: Product[], context: PairContext): PairFinding[] {
  return findPairFindings(
    products,
    comparedNames,
    (raw) => findMatchingKnownIngredient(raw) ?? getOrGenerateIngredientExplanation(raw),
    context
  );
}

/** 今使っている製品の組み合わせチェック（使えるコスメの「組み合わせをチェック」。今も使っている製品だけ） */
export function checkCurrentUse(products: Product[]): CurrentUseCheckResult {
  const unique = [...new Map(products.map((p) => [p.id, p])).values()];
  return {
    // お店の商品は、カードと同じく飾り・検索用の語を外した名前（「… ボディソープ アットコスメ」のアットコスメを出さない）
    productNames: unique.map((p) => shownLabels(p).name.trim() || '名前のない製品'),
    findings: pairFindingsFor(unique, 'current'),
  };
}

/**
 * 比較リストの原因候補すべて（刺激の報告が少ない成分は除く。リスク度の順）。代わりの商品探しで避ける。
 * 差分分析の結果と違い、上位10件で切らず、サンプル（例）の製品は使わない（checkAgainstRoutine と同じ候補）
 */
export function routineCulprits(routine: UserRoutineState | undefined): CulpritIngredient[] {
  const bad = withoutSamples(routine?.badProducts ?? []).filter(hasKnownIngredients);
  const safe = withoutSamples(routine?.safeProducts ?? []).filter(hasKnownIngredients);
  const { safeIngredientIds, safeNormalizedNames } = safeIngredientSets(safe);
  const culprits = culpritsOf(candidatesAbsentFromSafe(bad, safeIngredientIds, safeNormalizedNames), safe);
  sortByRisk(culprits);
  return splitCulprits(culprits).candidates;
}

/** 照合の間だけ分析した製品に付ける名前。同じ名前の製品（「入力した成分表示」など）と取り違えない */
const SCANNED_NAME = '\u0000scanned';

/**
 * 分析した製品（登録していないテスターなど）と比較リストの照合。ルールだけで判定する。
 * - 原因候補：差分分析と同じ候補のうち、この製品にも入っているもの。差分分析の結果は上位10件で切るため、切る前の候補と比べる
 *   （11件目以降と一致しているのに「一致なし」と言わない）
 * - 組み合わせ：今も使っている製品とこの製品のチェックのうち、この製品を含むものだけ
 * サンプル（例）の製品とは比べない（利用者の肌の記録ではない）。比べる製品が登録されていなければ undefined
 */
export function checkAgainstRoutine(product: Product, routine: UserRoutineState | undefined): RoutineCheckResult | undefined {
  if (!routine || !hasKnownIngredients(product)) return undefined;
  const others = (list: Product[] | undefined) => [...new Map((list ?? []).map((p) => [p.id, p])).values()].filter((p) => p.id !== product.id && !isSampleProduct(p));
  const registeredBad = others(routine.badProducts);
  const registeredCurrent = others(routine.currentlyUsing);
  const registeredAsBad = (routine.badProducts ?? []).some((p) => p.id === product.id);
  if (!registeredAsBad && registeredBad.length + registeredCurrent.length === 0) return undefined;

  const bad = registeredBad.filter(hasKnownIngredients);
  const current = registeredCurrent.filter(hasKnownIngredients);
  const safe = withoutSamples(routine.safeProducts ?? []).filter(hasKnownIngredients);

  const { safeIngredientIds, safeNormalizedNames } = safeIngredientSets(safe);
  const scannedKeys = new Set(comparedNames(product).map(ingredientKey));
  const matched = new Map(
    [...candidatesAbsentFromSafe(bad, safeIngredientIds, safeNormalizedNames)].filter(([key]) => scannedKeys.has(key))
  );
  const culprits = culpritsOf(matched, safe);
  sortByRisk(culprits);

  const { findings } = checkCurrentUse([...current, { ...product, name: SCANNED_NAME }]);
  return {
    badCount: bad.length,
    currentCount: current.length,
    notComparedCount: new Set([...registeredBad, ...registeredCurrent].filter((p) => !hasKnownIngredients(p)).map((p) => p.id)).size,
    registeredAsBad,
    narrowed: safe.length > 0,
    matchedCulprits: splitCulprits(culprits).candidates.map(({ nameJa, foundInProducts }) => ({ nameJa, foundInProducts })),
    pairFindings: findings
      .filter((f) => f.products.includes(SCANNED_NAME))
      .map((f) => ({ ...f, products: f.products.filter((name) => name !== SCANNED_NAME) })),
  };
}
