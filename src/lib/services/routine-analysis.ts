import 'server-only';
import { ProductAnalysisResult, UserRoutineState } from '../types';
import { checkAgainstRoutine } from '../analyzer/differential-analysis';

/**
 * 分析に比較リストとの照合（routineCheck）を付け、代わりの商品から比較リストの原因候補を含むものを除く
 * （カードの上で、その成分を原因候補と伝えている）。成分表示の分析（chat）と、AI の評価のあとの分析（analyze）が使う。
 * 登録した製品そのものは、分析のときに除く（analyzeProduct の registered）
 */
export function withRoutineCheck(analysis: ProductAnalysisResult, routine: UserRoutineState | undefined): ProductAnalysisResult {
  const routineCheck = checkAgainstRoutine(analysis.product, routine);
  const safeAlternatives = analysis.safeAlternatives?.filter((p) => !checkAgainstRoutine(p, routine)?.matchedCulprits.length);
  return { ...analysis, ...(safeAlternatives && { safeAlternatives }), ...(routineCheck && { routineCheck }) };
}
