'use client';

import React from 'react';
import { AlertTriangle, Sparkles } from 'lucide-react';
import type { Product } from '@/lib/types';
import { SectionHeading } from './SectionHeading';
import { EmptyState } from './EmptyState';
import { ProductRow } from './ProductRow';
import { ClearButton } from './ClearButton';
import { isSampleProduct } from '@/lib/sample-routine';
import { isNotReloadable, isPersistable, NOT_RELOADABLE_NOTE } from '@/lib/usable-products';
import { shownLabels } from '@/lib/display-brand';
import { symptomComparisons, symptomsOf, type SymptomComparison, type SymptomTag, type SymptomTags } from '@/lib/symptom-tags';
import { SymptomTagChips } from './SymptomTagChips';
import { buttonSecondaryCompact, busyLook } from '../ui/design';

interface BadProductsSectionProps {
  /** 見出しの ID（RoutineSidebar の BAD_SECTION_ID） */
  id: string;
  badProducts: Product[];
  onRemoveBad: (productId: string) => void;
  /** リストをクリアする（確かめるダイアログを開く） */
  onClearBad: () => void;
  /** 「どうなった？」のメモ（この画面の中だけ。src/lib/symptom-tags.ts） */
  symptoms: SymptomTags;
  onToggleSymptom: (productId: string, tag: SymptomTag) => void;
  /** タグを付けた製品だけで原因候補を調べる */
  onRunSymptomComparison: (comparison: SymptomComparison) => void;
  /** 応答を待っている（押しても受け付けず、案内が出る） */
  busy?: boolean;
}

/** 肌荒れしたコスメのリスト（このページを開いている間だけ） */
export const BadProductsSection: React.FC<BadProductsSectionProps> = ({
  id,
  badProducts,
  onRemoveBad,
  onClearBad,
  symptoms,
  onToggleSymptom,
  onRunSymptomComparison,
  busy = false,
}) => {
  const comparisons = symptomComparisons(badProducts, symptoms);
  return (
    <section id={id} className="space-y-2">
      <SectionHeading
        icon={<AlertTriangle className="w-4 h-4 text-rose-600" aria-hidden />}
        title="肌荒れしたコスメ"
        count={badProducts.length}
        countClassName="bg-tint-warning text-rose-700"
      />

      {badProducts.length === 0 ? (
        <EmptyState>チャットでコスメを検索、またはバーコードを読み取って追加</EmptyState>
      ) : (
        <>
          <ul role="list" className="space-y-2">
            {badProducts.map((p) => (
              <li key={p.id}>
                <ProductRow
                  product={p}
                  accentClassName="border-l-rose-600"
                  brandClassName="text-rose-700"
                  onRemove={() => onRemoveBad(p.id)}
                  removeLabel={`「${p.name}」を肌荒れしたコスメから削除`}
                  note={isSampleProduct(p) ? <p className="text-xs text-ink-muted">サンプル（例）の商品です</p> : undefined}
                >
                  {/* サンプルの商品にはメモを付けない */}
                  {!isSampleProduct(p) && (
                    <SymptomTagChips
                      name={shownLabels(p).name}
                      selected={symptomsOf(symptoms, p.id)}
                      onToggle={(tag) => onToggleSymptom(p.id, tag)}
                    />
                  )}
                </ProductRow>
              </li>
            ))}
          </ul>
          {/* タグがリストの一部だけに付いているとき：その製品だけで比べる（送るのは製品だけ。タグは送らない） */}
          {comparisons.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs text-ink-muted">チェックした商品だけで比べることもできます</p>
              {comparisons.map((c) => (
                <button
                  key={c.tag}
                  type="button"
                  onClick={() => onRunSymptomComparison(c)}
                  aria-disabled={busy || undefined}
                  className={`w-full ${buttonSecondaryCompact} ${busyLook}`}
                >
                  <Sparkles className="w-4 h-4 shrink-0" aria-hidden />
                  <span>「{c.label}」の<wbr />商品だけで<wbr />調べる（{c.products.length}点）</span>
                </button>
              ))}
            </div>
          )}
          <p className="text-xs text-ink-muted">
            このリストは保存しません。ページを閉じると消えます。
            {badProducts.some(isPersistable) && '残すときは「リストを画像で保存・共有」で画像に保存すると、次回「保存した画像から読み込む」で続きから使えます。'}
            {badProducts.some(isNotReloadable) && NOT_RELOADABLE_NOTE}
            「どうなった？」のメモは、この画面の中だけで使います（画像に入れず、どこにも送りません）。
          </p>
          <ClearButton onClick={onClearBad}>肌荒れしたコスメのリストをクリア</ClearButton>
        </>
      )}
    </section>
  );
};
