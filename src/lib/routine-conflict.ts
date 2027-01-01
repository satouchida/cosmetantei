import type { ProductAnalysisResult } from './types';

/**
 * 分析した製品が、比較リストとぶつかるか：肌荒れしたコスメに登録した製品か、比較リストの原因候補を含む製品。
 * 総合判定（overallRiskLevel）が「刺激になりやすい成分なし」でも、販売ページのリンクを出さず、代わりの商品を出す。
 * 組み合わせの注意（pairFindings）だけなら、ぶつかるとは数えない
 */
export function hasRoutineConflict({ routineCheck }: Pick<ProductAnalysisResult, 'routineCheck'>): boolean {
  return !!routineCheck && (routineCheck.registeredAsBad || routineCheck.matchedCulprits.length > 0);
}
