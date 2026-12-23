import type { KnownIngredient, MatchedIngredientSummary } from '../types';

/**
 * 分析結果の成分に付ける、当たった成分の項目（MatchedIngredientSummary）。成分DBの項目をそのまま付けると、出典・別名・照合日と、
 * 上の項目と同じ名前・説明が全成分ぶん送られる（30〜60成分で JSON が4割ほど増える）。サーバーの分析と、ブラウザの
 * 「AIでさらに詳しく調べる」で同じ形にする
 */
export function toMatchedIngredientSummary(matched: KnownIngredient): MatchedIngredientSummary {
  return {
    id: matched.id,
    nameEn: matched.nameEn,
    sensitiveSkinAdviceJa: matched.sensitiveSkinAdviceJa,
    ...(matched.evidenceJa !== undefined && { evidenceJa: matched.evidenceJa }),
  };
}
