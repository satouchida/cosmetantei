/**
 * 結果のカードを描いて HTML にする（tests/suite の test 328・338 等が別のプロセスで動かす）。
 * テストは --conditions=react-server で動き、そこでは react-dom/server を使えないため。
 * 標準入力：{ card, props }[]（JSON）。標準出力：HTML の配列（JSON）
 */
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DifferentialResultCard } from '../src/components/chat/DifferentialResultCard';
import { IngredientAnalysisCard } from '../src/components/chat/IngredientAnalysisCard';
import { ProductSuggestionCard } from '../src/components/chat/ProductSuggestionCard';

const noop = () => {};
const adds = { onAddToBad: noop, onAddToUsable: noop };

export type CardRequest =
  | { card: 'differential'; props: Pick<React.ComponentProps<typeof DifferentialResultCard>, 'result'> }
  | { card: 'analysis'; props: Pick<React.ComponentProps<typeof IngredientAnalysisCard>, 'analysis'> }
  | { card: 'suggestion'; props: Pick<React.ComponentProps<typeof ProductSuggestionCard>, 'products'> };

function element(r: CardRequest): React.ReactElement {
  switch (r.card) {
    case 'differential':
      return <DifferentialResultCard {...r.props} onExportImage={noop} />;
    case 'analysis':
      return <IngredientAnalysisCard {...r.props} onAddToBadRoutine={noop} onAddToUsableRoutine={noop} onFindAlternatives={noop} />;
    case 'suggestion':
      return <ProductSuggestionCard {...r.props} {...adds} onSelectToAnalyze={noop} />;
  }
}

const requests = JSON.parse(readFileSync(0, 'utf8')) as CardRequest[];
process.stdout.write(JSON.stringify(requests.map((r) => renderToStaticMarkup(element(r)))));
