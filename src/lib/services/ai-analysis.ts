import 'server-only';
import { Product, ProductAnalysisResult } from '../types';
import { unratedIngredientNames } from '../analyzer/ingredient-analyzer';
import { analyzeWithRoutine, type RoutineContext } from '../analyzer/routine-analysis';
import { isUserLabelProduct } from '../product-source';
import { evaluateLabelIngredients, evaluateUnknownIngredients } from './dynamic-ingredient-service';

/**
 * 成分DBとルールで「未評価」の成分を AI で評価してから分析する（分析カードが表示のあとで頼む）。
 * fromServer: サーバーが持っている製品か。持っていない製品の成分は、共有のキャッシュに入れない（src/lib/server/client-products.ts）
 * - 入力・撮影した成分表示（isUserLabelProduct）は、少ない件数だけ評価し、結果を保存しない（evaluateLabelIngredients）
 * - そのほかのサーバーが持っていない製品（まだ届いていない・キャッシュから外れた製品）は Gemini に送らない
 * - Gemini に送らなかった製品・呼び出しが失敗したときは aiEvaluation の無い分析（カードは「調べられませんでした」）
 * - 比較リスト（routine）は、分析と照合するだけ。Gemini に送らず、保存もしない
 * - 頼む成分が無かった（全て評価済み・評価できない名前）ときは evaluatedCount 0
 */
export async function analyzeProductWithAI(
  product: Product,
  { fromServer, ...lists }: { fromServer: boolean } & RoutineContext
): Promise<ProductAnalysisResult> {
  const base = analyzeWithRoutine(product, lists);
  const fromLabel = !fromServer && isUserLabelProduct(product);
  if (!fromServer && !fromLabel) return base;
  const unrated = unratedIngredientNames(base);
  if (unrated.length === 0) return { ...base, aiEvaluation: { evaluatedCount: 0 } };
  const { evaluations, failed } = await (fromLabel ? evaluateLabelIngredients : evaluateUnknownIngredients)(unrated);
  if (evaluations.size === 0) return failed ? base : { ...base, aiEvaluation: { evaluatedCount: 0 } };
  return analyzeWithRoutine(product, lists, evaluations);
}
