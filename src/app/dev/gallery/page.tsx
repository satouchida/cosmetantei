import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { analyzeProduct } from '@/lib/analyzer/ingredient-analyzer';
import { checkAgainstRoutine, checkCurrentUse, performDifferentialAnalysis } from '@/lib/analyzer/differential-analysis';
import {
  aiRatedLotion,
  aiRatings,
  ihada,
  importedCream,
  longJapanese,
  longLatinName,
  melano,
  gentleLotion,
  noIngredientsLotion,
  retinolSerum,
  routineProducts,
  salicylicToner,
} from '@/lib/dev/gallery-fixtures';
import type { Product, ProductAnalysisResult, UserRoutineState } from '@/lib/types';
import { Gallery } from './Gallery';
import { SAMPLE_BAD, SAMPLE_USABLE } from '@/lib/sample-routine';

export const metadata: Metadata = { title: '画面一覧（開発用）', robots: { index: false } };

/** 入力した成分表示（種類を選んだもの）の分析と、比較リストとの照合 */
function labelAnalysis(routine: UserRoutineState): ProductAnalysisResult {
  const product: Product = {
    ...melano,
    id: 'label_gallery_kate',
    name: 'KATE 03',
    brand: '',
    category: 'lip',
    ingredients: [...melano.ingredients, 'サリチル酸', '香料'],
    ingredientSource: 'user_label',
  };
  return { ...analyzeProduct(product), routineCheck: checkAgainstRoutine(product, routine) };
}

/**
 * 開発用：すべての画面を見本のデータで出す（API を呼ばない）。画面の幅ごとの崩れを、目と
 * scripts/check-responsive.mjs で確かめるため。開発（next dev）以外では 404（docs/plans/responsive-design.md）
 */
export default async function GalleryPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // 開発のときだけ開く（production 以外の値で動く環境でも出さない）
  if (process.env.NODE_ENV !== 'development') notFound();
  const { screen } = await searchParams;

  // 分析の結果は、本物の分析（ルールだけで動き、API を呼ばない）で作る。型を変えても見本が古くならない
  const results = {
    analysis: analyzeProduct(melano),
    analysisSafe: analyzeProduct(ihada),
    analysisLong: analyzeProduct(longJapanese),
    analysisLatin: analyzeProduct(longLatinName),
    analysisLabel: labelAnalysis({ badProducts: [melano], safeProducts: [ihada], currentlyUsing: [retinolSerum] }),
    analysisLabelNoOverlap: labelAnalysis({ badProducts: [noIngredientsLotion], safeProducts: [], currentlyUsing: [gentleLotion] }),
    analysisStandard: analyzeProduct(importedCream),
    analysisNoData: analyzeProduct(noIngredientsLotion),
    analysisAI: analyzeProduct(aiRatedLotion, aiRatings),
    differential: performDifferentialAnalysis(routineProducts.bad, routineProducts.safe),
    differentialBadOnly: performDifferentialAnalysis([melano], []),
    differentialNotCompared: performDifferentialAnalysis([gentleLotion, noIngredientsLotion], []),
    differentialSample: performDifferentialAnalysis([...SAMPLE_BAD], [...SAMPLE_USABLE]),
    currentUse: checkCurrentUse([retinolSerum, salicylicToner]),
  };

  return <Gallery screen={typeof screen === 'string' ? screen : undefined} results={results} />;
}
