/**
 * 結果のカードを描いて HTML にする（tests/suite の test 328・338 等が別のプロセスで動かす）。
 * テストは --conditions=react-server で動き、そこでは react-dom/server を使えないため。
 * 標準入力：{ card, props }[]（JSON）。標準出力：HTML の配列（JSON）
 */
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AIStatusNotices } from '../src/components/chat/AIStatusNotices';
import { AmazonAlternativeCard } from '../src/components/chat/AmazonAlternativeCard';
import { DifferentialResultCard } from '../src/components/chat/DifferentialResultCard';
import { IngredientAnalysisCard } from '../src/components/chat/IngredientAnalysisCard';
import { IngredientDetailPanel } from '../src/components/chat/IngredientDetailPanel';
import { PriceResultCard } from '../src/components/chat/PriceResultCard';
import { ProductSuggestionCard } from '../src/components/chat/ProductSuggestionCard';

const noop = () => {};
const adds = { onAddToBad: noop, onAddToUsable: noop };

export type CardRequest =
  | { card: 'differential'; props: Pick<React.ComponentProps<typeof DifferentialResultCard>, 'result'> }
  | { card: 'analysis'; props: Pick<React.ComponentProps<typeof IngredientAnalysisCard>, 'analysis'>; canFindAlternatives?: boolean }
  | { card: 'ingredientDetail'; props: Pick<React.ComponentProps<typeof IngredientDetailPanel>, 'selectedIngredient'> }
  | { card: 'aiStatus'; props: Pick<React.ComponentProps<typeof AIStatusNotices>, 'analysis' | 'aiStatus' | 'aiEvaluation'> }
  | { card: 'alternative'; props: Pick<React.ComponentProps<typeof AmazonAlternativeCard>, 'products'> }
  | { card: 'price'; props: React.ComponentProps<typeof PriceResultCard> }
  | { card: 'suggestion'; props: Pick<React.ComponentProps<typeof ProductSuggestionCard>, 'products' | 'isAlternatives' | 'credits'> };

function element(r: CardRequest): React.ReactElement {
  switch (r.card) {
    case 'differential':
      return <DifferentialResultCard {...r.props} onExportImage={noop} />;
    case 'analysis':
      return (
        <IngredientAnalysisCard
          {...r.props}
          onAddToBadRoutine={noop}
          onAddToUsableRoutine={noop}
          onFindAlternatives={r.canFindAlternatives ? noop : undefined}
        />
      );
    case 'ingredientDetail':
      return (
        <IngredientDetailPanel
          {...r.props}
          explainingName={null}
          explainError={null}
          onClose={noop}
          onExplainWithAI={noop}
          detailRef={{ current: null }}
          detailTitleRef={{ current: null }}
        />
      );
    case 'aiStatus':
      return <AIStatusNotices {...r.props} retryAIAnalysis={noop} explainStatus="" />;
    case 'alternative':
      return <AmazonAlternativeCard {...r.props} />;
    case 'price':
      return <PriceResultCard {...r.props} />;
    case 'suggestion':
      return <ProductSuggestionCard {...r.props} {...adds} onSelectToAnalyze={noop} />;
  }
}

const requests = JSON.parse(readFileSync(0, 'utf8')) as CardRequest[];
process.stdout.write(JSON.stringify(requests.map((r) => renderToStaticMarkup(element(r)))));
