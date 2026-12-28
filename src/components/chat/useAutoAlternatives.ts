'use client';

import { useEffect, useState } from 'react';
import { Product, ProductAnalysisResult } from '@/lib/types';
import { AutoAlternatives, NO_AUTO_ALTERNATIVES, wantsAutoAlternatives } from '@/lib/client/auto-alternatives';

/** 分析ごとに1回だけ（StrictMode で effect が2回動いても、比較リストが変わっても、頼み直さない） */
const autoRequests = new WeakMap<ProductAnalysisResult, Promise<AutoAlternatives>>();

/**
 * 代わりの商品の無いカードで、お店の商品を自動で1回探す。ready: AI の評価を待ち終えたか（評価で代わりの商品が変わることがある）
 */
export function useAutoAlternatives(
  analysis: ProductAnalysisResult,
  ready: boolean,
  find: ((product: Product) => Promise<AutoAlternatives>) | undefined
): AutoAlternatives & { status: 'idle' | 'loading' | 'done' } {
  const [settled, setSettled] = useState<{ source: ProductAnalysisResult; result: AutoAlternatives } | null>(null);
  const wanted = ready && find !== undefined && wantsAutoAlternatives(analysis);

  useEffect(() => {
    if (!wanted || !find) return;
    let cancelled = false;
    let request = autoRequests.get(analysis);
    if (!request) {
      request = find(analysis.product);
      autoRequests.set(analysis, request);
    }
    void request.then((result) => {
      if (!cancelled) setSettled({ source: analysis, result });
    });
    return () => {
      cancelled = true;
    };
  }, [analysis, wanted, find]);

  if (!wanted) return { ...NO_AUTO_ALTERNATIVES, status: 'idle' };
  return settled?.source === analysis ? { ...settled.result, status: 'done' } : { ...NO_AUTO_ALTERNATIVES, status: 'loading' };
}
