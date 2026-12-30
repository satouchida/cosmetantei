'use client';

import { createContext } from 'react';
import { UserRoutineState } from '@/lib/types';

/**
 * いまの比較リスト（サーバーに送る形）を返す関数。リストが変わっても同じ関数なので、カードは描き直さず、AI の評価も頼み直さない。
 * AI の評価のあとも、比較リストとの照合と代わりの商品の絞り込みを続けるために使う（IngredientAnalysisCard.tsx が useAIAnalysis に渡す）
 */
export const CurrentRoutineContext = createContext<() => UserRoutineState | null>(() => null);
