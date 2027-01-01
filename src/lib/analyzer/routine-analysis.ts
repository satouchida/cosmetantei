import { hasRoutineConflict } from '../routine-conflict';
import { Product, ProductAnalysisResult, UserRoutineState } from '../types';
import { alternativeAvoidItems, findSafeAlternatives } from './alternative-gate';
import { checkAgainstRoutine, routineCulprits } from './differential-analysis';
import { analyzeProduct } from './ingredient-analyzer';
import { productCategory, productSubKind } from './product-category';
import { formProfile } from './product-form';

/** 比較リスト（サーバーの内容に直したもの）と、そこに登録した製品（代わりの商品に出さない） */
export interface RoutineContext {
  routine?: UserRoutineState;
  registered?: Product[];
}

/**
 * 比較リストとぶつかる製品の代わりの商品。製品の注意の成分と、比較リストの原因候補をすべて避け、登録した製品は出さない。
 * 種類が分からなければ空（カードのボタンで、メイク用品の語から探せる）。
 * 避ける成分が1つも無ければ undefined（刺激の報告が少ない成分だけの肌荒れしたコスメなど。避ける成分が分からないまま
 * 「原因候補の成分を含まない商品」を勧めない。お店の検索・ボタンも出ない）
 */
function alternativesForConflict(analyzed: ProductAnalysisResult, { routine, registered = [] }: RoutineContext): Product[] | undefined {
  const { product, ingredients } = analyzed;
  const avoid = [...alternativeAvoidItems(ingredients), ...routineCulprits(routine)];
  if (avoid.length === 0) return undefined;
  const category = productCategory(product);
  if (!category) return [];
  const listed = [...(routine?.badProducts ?? []), ...(routine?.safeProducts ?? []), ...(routine?.currentlyUsing ?? [])];
  return findSafeAlternatives(avoid, [product, ...registered, ...listed], 3, {
    category,
    subKind: productSubKind(product),
    profile: formProfile(product.name, category),
  });
}

/**
 * 1つの製品の分析と、比較リストとの照合。1つの製品を分析する返答（チャット・AI の評価のあとの分析し直し）は、
 * どれもここを通す（照合の付け忘れを防ぐ）。
 * 比較リストの原因候補を含む商品は、代わりに勧めない（カードの上で、その成分を原因候補と伝えている）。
 * 総合判定では代わりの商品を出さない製品も、比較リストとぶつかれば（hasRoutineConflict）出す
 */
export function analyzeWithRoutine(
  product: Product,
  { routine, registered }: RoutineContext,
  aiEvaluations?: Parameters<typeof analyzeProduct>[1]
): ProductAnalysisResult {
  const analyzed = analyzeProduct(product, aiEvaluations, registered);
  const routineCheck = checkAgainstRoutine(product, routine);
  const alternatives =
    analyzed.safeAlternatives ?? (hasRoutineConflict({ routineCheck }) ? alternativesForConflict(analyzed, { routine, registered }) : undefined);
  const safeAlternatives = alternatives?.filter((p) => !checkAgainstRoutine(p, routine)?.matchedCulprits.length);
  return { ...analyzed, ...(safeAlternatives && { safeAlternatives }), ...(routineCheck && { routineCheck }) };
}
