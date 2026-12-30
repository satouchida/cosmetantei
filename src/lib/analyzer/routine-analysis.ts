import { Product, ProductAnalysisResult, UserRoutineState } from '../types';
import { checkAgainstRoutine } from './differential-analysis';
import { analyzeProduct } from './ingredient-analyzer';

/** 比較リスト（サーバーの内容に直したもの）と、そこに登録した製品（代わりの商品に出さない） */
export interface RoutineContext {
  routine?: UserRoutineState;
  registered?: Product[];
}

/**
 * 1つの製品の分析と、比較リストとの照合。1つの製品を分析する返答（チャット・AI の評価のあとの分析し直し）は、
 * どれもここを通す（照合の付け忘れを防ぐ）。
 * 比較リストの原因候補を含む商品は、代わりに勧めない（カードの上で、その成分を原因候補と伝えている）
 */
export function analyzeWithRoutine(
  product: Product,
  { routine, registered }: RoutineContext,
  aiEvaluations?: Parameters<typeof analyzeProduct>[1]
): ProductAnalysisResult {
  const analyzed = analyzeProduct(product, aiEvaluations, registered);
  const routineCheck = checkAgainstRoutine(product, routine);
  const safeAlternatives = analyzed.safeAlternatives?.filter((p) => !checkAgainstRoutine(p, routine)?.matchedCulprits.length);
  return { ...analyzed, ...(safeAlternatives && { safeAlternatives }), ...(routineCheck && { routineCheck }) };
}
