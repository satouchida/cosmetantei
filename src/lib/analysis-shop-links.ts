import { ProductAnalysisResult } from './types';
import { isPersistable } from './usable-products';

/**
 * 成分の分析のカードに、販売ページ・価格を探すリンク（PR。AnalyzedProductShopLinks）を出すか：刺激になりやすい成分なし・
 * 日本の化粧品基準の中・保存してよい製品（入力した成分表示・お店の説明から読んだ製品は出さない）。
 * docs/plans/launch-fixes-and-monetization-ui.md、Package 2.1
 */
export function showsShopLinks(analysis: ProductAnalysisResult): boolean {
  return analysis.overallRiskLevel === 'safe' && !analysis.outsideJpStandard && isPersistable(analysis.product);
}
