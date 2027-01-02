'use client';

import React from 'react';
import type { CurrentUseCheckResult, DifferentialAnalysisResult, Product, ProductAnalysisResult } from '@/lib/types';
import { LiveSearchCandidateTray } from '@/components/search/LiveSearchCandidateTray';
import { ProductSuggestionCard } from '@/components/chat/ProductSuggestionCard';
import { IngredientAnalysisCard } from '@/components/chat/IngredientAnalysisCard';
import { AIStatusNotices } from '@/components/chat/AIStatusNotices';
import { AI_NEEDS_COOKIES_MESSAGE } from '@/lib/client/api-fetch';
import { DifferentialResultCard } from '@/components/chat/DifferentialResultCard';
import { CurrentUseResultCard } from '@/components/chat/CurrentUseResultCard';
import { PriceResultCard } from '@/components/chat/PriceResultCard';
import { SpendLimitNotice } from '@/components/chat/SpendLimitNotice';
import { InAppBrowserBanner } from '@/components/chat/InAppBrowserBanner';
import { InstallBanner } from '@/components/chat/InstallBanner';
import { SPEND_LIMIT_REASONS } from '@/lib/spend-limit';
import { AmazonAlternativeCard } from '@/components/chat/AmazonAlternativeCard';
import { RoutineSidebar } from '@/components/routine/RoutineSidebar';
import { RoutineExportDialog } from '@/components/routine/RoutineExportDialog';
import { RoutineImportDialog } from '@/components/routine/RoutineImportDialog';
import { ChoiceDialog } from '@/components/routine/ChoiceDialog';
import { ExportReminderDialog } from '@/components/routine/ExportReminderDialog';
import { LabelInputModal } from '@/components/label/LabelInputModal';
import { BarcodeScannerModal } from '@/components/scanner/BarcodeScannerModal';
import { ConsentDialog } from '@/components/legal/ConsentDialog';
import { CONSENT_REASONS } from '@/components/legal/consent-reasons';
import { withHiddenEmoji } from '@/components/ui/emoji';
import { NO_SYMPTOMS, type SymptomTags } from '@/lib/symptom-tags';
import {
  rakutenListing,
  yahooListing,
  curel,
  usableEntries,
  ihada,
  longJapanese,
  longLatinName,
  melano,
  curelWithSizes,
  noIngredients,
  priceOk,
  priceUnavailable,
  routineProducts,
  salicylicToner,
  shopProducts,
  cautionedAlternative,
  partlySponsoredAlternative,
} from '@/lib/dev/gallery-fixtures';

export interface GalleryResults {
  analysis: ProductAnalysisResult;
  analysisSafe: ProductAnalysisResult;
  analysisLong: ProductAnalysisResult;
  analysisLatin: ProductAnalysisResult;
  analysisLabel: ProductAnalysisResult;
  analysisLabelNoOverlap: ProductAnalysisResult;
  analysisStandard: ProductAnalysisResult;
  analysisNoData: ProductAnalysisResult;
  analysisAI: ProductAnalysisResult;
  differential: DifferentialAnalysisResult;
  differentialBadOnly: DifferentialAnalysisResult;
  differentialNotCompared: DifferentialAnalysisResult;
  differentialSample: DifferentialAnalysisResult;
  currentUse: CurrentUseCheckResult;
}

const noop = () => {};
// 見本の画面を出すたびに変わらないよう、日時は固定する
const NOW = Date.parse('2026-10-21T09:00:00+09:00');
// アプリ内ブラウザの案内の見本：コスメが無い・リンクで移せるコスメがない・リンクに入る・リンクに入りきらない（描画のたびに作り直さない）
const HANDOFF_EMPTY = { badProducts: [], usable: [] };
const HANDOFF_NON_CATALOG = {
  badProducts: [{ ...melano, id: 'label_gallery_handoff', ingredientSource: 'user_label' as const }],
  usable: [{ product: yahooListing, addedAt: NOW, inUse: true }],
};
const HANDOFF_LINK = { badProducts: [melano], usable: [curel, ihada].map((product) => ({ product, addedAt: NOW, inUse: true })) };
const HANDOFF_TOO_LARGE = {
  badProducts: Array.from({ length: 24 }, (_, i) => ({ ...longJapanese, id: `obf_gallery_${i}`, name: `${longJapanese.name} ${i + 1}` })),
  usable: usableEntries(NOW),
};

/** チャットの返信の吹き出し（MessageBubble と同じ幅・余白。結果のカードは幅いっぱい。文字が大きいときにアイコンを隠すのも同じ） */
function Bubble({ children, card = true }: { children: React.ReactNode; card?: boolean }) {
  return (
    <div className="@container/msg flex gap-3 justify-start">
      <div className="w-8 h-8 rounded-full bg-primary shrink-0 mt-0.5 @max-[18rem]/msg:hidden" aria-hidden />
      <div
        className={`${card ? 'min-w-0 flex-1 max-w-[720px]' : 'max-w-[88%] sm:max-w-[75%]'} rounded-2xl px-4 @max-[18rem]/msg:px-3 py-3 text-sm leading-relaxed shadow-xs bg-white text-ink rounded-tl-sm border border-sand-200`}
      >
        {children}
      </div>
    </div>
  );
}

const cardHandlers = {
  onSelectToAnalyze: noop,
  onAddToBad: noop,
  onAddToUsable: noop,
};

const sidebarHandlers = {
  onRemoveBad: noop,
  onRemoveUsable: noop,
  onConfirmUsable: noop,
  onSetInUse: noop,
  onClearBad: noop,
  onClearUsable: noop,
  onCheckCurrentUse: noop,
  onRunDifferential: noop,
  symptoms: NO_SYMPTOMS,
  onToggleSymptom: noop,
  onRunSymptomComparison: noop,
  onLoadSample: noop,
  onExportImage: noop,
  onImportImage: noop,
  onClose: noop,
};

function screens(r: GalleryResults): { id: string; title: string; layout?: 'chat' | 'full'; render: () => React.ReactNode }[] {
  // 「どうなった？」のメモ：1つ目に1つ、2つ目に2つ、3つ目には無し（リストの一部だけなので、絞って比べるボタンが2つ出る）
  const [first, second] = routineProducts.bad;
  const galleryTags: SymptomTags = new Map([
    [first.id, ['tingle_red']],
    [second.id, ['tingle_red', 'dry_tight']],
  ]);
  const snapshot = {
    badProducts: routineProducts.bad,
    usable: usableEntries(NOW),
  };
  // 入力した成分表示の製品（保存した画像から読み込めない）
  const typedLabel: Product = { ...first, id: 'label_gallery', name: '入力した成分表示', ingredientSource: 'user_label' };
  const typedSnapshot = { ...snapshot, badProducts: [typedLabel] };
  const tray = (props: Partial<React.ComponentProps<typeof LiveSearchCandidateTray>>) => (
    <div className="max-w-[720px] mx-auto">
      <LiveSearchCandidateTray
        query="無印良品"
        candidates={[]}
        isOpen
        onClose={noop}
        onSelectProduct={noop}
        onAddToBad={noop}
        onAddToUsable={noop}
        {...props}
      />
    </div>
  );

  return [
    {
      id: 'tray-shop',
      title: '候補トレイ：お店の商品9件（PR・クレジット）',
      render: () =>
        tray({
          candidates: shopProducts,
          brands: [{ name: '無印良品', kana: 'むじるしりょうひん' }],
          onSelectBrand: noop,
          credits: ['rakuten', 'yahoo'],
        }),
    },
    {
      id: 'tray-db',
      title: '候補トレイ：成分の分かる製品（バッジ・長い名前）',
      render: () =>
        tray({
          query: 'HyaluronicAcidCeramideNiacinamidePanthenolBarrierRepairIntensiveMoisturizingSerum',
          candidates: [melano, longJapanese, longLatinName, curel, noIngredients],
        }),
    },
    {
      id: 'tray-yahoo',
      title: '候補トレイ：Yahoo! の商品説明から成分を読んだ製品（販売ページの成分表示・Yahoo! のクレジット）',
      render: () =>
        tray({
          query: 'キュレル',
          candidates: [yahooListing, curel],
          credits: ['yahoo'],
        }),
    },
    {
      id: 'tray-brands',
      title: '候補トレイ：ブランドだけ',
      render: () =>
        tray({
          query: 'ら',
          brands: [
            { name: 'ラ ロッシュ ポゼ', kana: 'らろっしゅぽぜ' },
            { name: 'ランコム', kana: 'らんこむ' },
            { name: 'SuperLongBrandNameWithoutAnySpacesCosmetics' },
          ],
          onSelectBrand: noop,
        }),
    },
    {
      id: 'chat-text',
      title: 'チャット：長い文・URL・空白のない英字',
      layout: 'chat',
      render: () => (
        <Bubble card={false}>
          <p className="whitespace-pre-wrap">
            {withHiddenEmoji(
              '🔍 「HyaluronicAcidCeramideNiacinamidePanthenolBarrierRepairIntensiveMoisturizingSerum」の成分は、https://example.com/products/very/long/path/to/the/product/page?with=query&and=more&parameters=1 で確認できます。'
            )}
          </p>
        </Bubble>
      ),
    },
    {
      id: 'suggestions',
      title: '製品の候補カード',
      layout: 'chat',
      render: () => (
        <Bubble>
          <ProductSuggestionCard products={[melano, longJapanese, longLatinName, noIngredients]} {...cardHandlers} />
        </Bubble>
      ),
    },
    {
      id: 'suggestions-sizes',
      title: '製品の候補カード（同じ製品の容量・詰替用を選ぶ）',
      layout: 'chat',
      render: () => (
        <Bubble>
          <ProductSuggestionCard products={[curelWithSizes, melano]} {...cardHandlers} />
        </Bubble>
      ),
    },
    {
      id: 'suggestions-shop-listing',
      title: '製品の候補カード（楽天・Yahoo! の商品説明の出典・PR）',
      layout: 'chat',
      render: () => (
        <Bubble>
          <ProductSuggestionCard products={[rakutenListing, yahooListing, melano]} {...cardHandlers} />
        </Bubble>
      ),
    },
    {
      id: 'suggestions-alternatives',
      title: '代わりの商品（お店の商品・PR・クレジット・香料/精油/アルコールの注意）',
      layout: 'chat',
      render: () => (
        <Bubble>
          <ProductSuggestionCard
            products={[...shopProducts.slice(0, 3), partlySponsoredAlternative, cautionedAlternative]}
            isAlternatives
            credits={['rakuten', 'yahoo']}
            {...cardHandlers}
          />
        </Bubble>
      ),
    },
    {
      id: 'analysis',
      title: '成分の分析（医薬部外品）',
      layout: 'chat',
      render: () => (
        <Bubble>
          <IngredientAnalysisCard
            analysis={r.analysis}
            onAddToBadRoutine={noop}
            onAddToUsableRoutine={noop}
            onFindAlternatives={noop}
          />
        </Bubble>
      ),
    },
    {
      id: 'analysis-safe',
      title: '成分の分析（刺激になりやすい成分なし・販売ページのリンク）',
      layout: 'chat',
      render: () => (
        <Bubble>
          <IngredientAnalysisCard
            analysis={r.analysisSafe}
            onAddToBadRoutine={noop}
            onAddToUsableRoutine={noop}
            onFindAlternatives={noop}
            onPriceLookup={noop}
          />
        </Bubble>
      ),
    },
    {
      id: 'analysis-long',
      title: '成分の分析（長い名前・多い成分）',
      layout: 'chat',
      render: () => (
        <div className="space-y-4">
          <Bubble>
            <IngredientAnalysisCard analysis={r.analysisLong} onAddToBadRoutine={noop} onAddToUsableRoutine={noop} />
          </Bubble>
          <Bubble>
            <IngredientAnalysisCard analysis={r.analysisLatin} onAddToBadRoutine={noop} onAddToUsableRoutine={noop} />
          </Bubble>
        </div>
      ),
    },
    {
      id: 'analysis-label',
      title: '成分の分析（入力した成分表示と比較リストの照合）',
      layout: 'chat',
      render: () => (
        <div className="space-y-4">
          {[r.analysisLabel, r.analysisLabelNoOverlap].map((analysis, i) => (
            <Bubble key={i}>
              <IngredientAnalysisCard analysis={analysis} onAddToBadRoutine={noop} onAddToUsableRoutine={noop} onFindAlternatives={noop} />
            </Bubble>
          ))}
        </div>
      ),
    },
    {
      id: 'analysis-standard',
      title: '成分の分析（日本の化粧品基準の注意・表示指定成分）',
      layout: 'chat',
      render: () => (
        <Bubble>
          <IngredientAnalysisCard
            analysis={r.analysisStandard}
            onAddToBadRoutine={noop}
            onAddToUsableRoutine={noop}
            onFindAlternatives={noop}
          />
        </Bubble>
      ),
    },
    {
      id: 'analysis-no-data',
      title: '成分の分析（全成分が見つからなかった製品）',
      layout: 'chat',
      render: () => (
        <Bubble>
          <IngredientAnalysisCard analysis={r.analysisNoData} onAddToBadRoutine={noop} onAddToUsableRoutine={noop} />
        </Bubble>
      ),
    },
    {
      id: 'analysis-ai',
      title: '成分の分析（成分データに無い成分を AI が評価した製品）',
      layout: 'chat',
      render: () => (
        <Bubble>
          <IngredientAnalysisCard analysis={r.analysisAI} onAddToBadRoutine={noop} onAddToUsableRoutine={noop} />
        </Bubble>
      ),
    },
    {
      id: 'analysis-ai-needs-cookies',
      title: 'AI の評価の案内（Cookie を使えないブラウザ）',
      layout: 'chat',
      render: () => (
        <Bubble>
          <div className="space-y-3">
            <AIStatusNotices
              analysis={r.analysisAI}
              aiStatus="failed"
              aiError={AI_NEEDS_COOKIES_MESSAGE}
              aiRejected
              retryAIAnalysis={noop}
              explainStatus=""
            />
          </div>
        </Bubble>
      ),
    },
    {
      id: 'differential',
      title: '成分の比較結果',
      layout: 'chat',
      render: () => (
        <div className="space-y-4">
          <Bubble>
            <DifferentialResultCard result={r.differential} onExportImage={noop} />
          </Bubble>
          <Bubble>
            <DifferentialResultCard result={r.differentialBadOnly} onExportImage={noop} />
          </Bubble>
          <Bubble>
            <DifferentialResultCard result={r.differentialNotCompared} />
          </Bubble>
        </div>
      ),
    },
    {
      id: 'differential-sample',
      title: 'サンプル（例）の比較',
      layout: 'chat',
      render: () => (
        <Bubble>
          <DifferentialResultCard result={r.differentialSample} sample />
        </Bubble>
      ),
    },
    {
      id: 'current-use',
      title: '今使っているコスメの組み合わせ',
      layout: 'chat',
      render: () => (
        <Bubble>
          <CurrentUseResultCard result={{ ...r.currentUse, staleProductNames: [salicylicToner.name] }} />
        </Bubble>
      ),
    },
    {
      id: 'price',
      title: '価格（取れた・取れなかった）',
      layout: 'chat',
      render: () => (
        <div className="space-y-4">
          <Bubble>
            <PriceResultCard result={priceOk} />
          </Bubble>
          <Bubble>
            <PriceResultCard result={priceUnavailable} />
          </Bubble>
        </div>
      ),
    },
    {
      id: 'in-app-browser-banner',
      title: 'アプリ内ブラウザの案内（コスメなし・移せるコスメなし・リンク・入りきらない。「〜に移す」で開く）',
      layout: 'chat',
      render: () => (
        <div className="max-w-[720px] mx-auto flex flex-col gap-4">
          <InAppBrowserBanner forceApp="instagram" snapshot={HANDOFF_EMPTY} onOpenExport={noop} />
          <InAppBrowserBanner forceApp="line" snapshot={HANDOFF_NON_CATALOG} onOpenExport={noop} />
          <InAppBrowserBanner forceApp="line" snapshot={HANDOFF_LINK} onOpenExport={noop} />
          <InAppBrowserBanner forceApp="threads" snapshot={HANDOFF_TOO_LARGE} onOpenExport={noop} />
        </div>
      ),
    },
    {
      id: 'install-banner',
      title: 'ホーム画面への追加の案内（ボタンで追加・iPhone の Safari）',
      layout: 'chat',
      render: () => (
        <div className="max-w-[720px] mx-auto flex flex-col gap-4">
          <InstallBanner reached forceMethod="prompt" />
          <InstallBanner reached forceMethod="ios-safari" snapshot={HANDOFF_LINK} onOpenExport={noop} />
        </div>
      ),
    },
    {
      id: 'spend-limit',
      title: '上限の案内（今月・本日・利用者ごと・混雑・障害）',
      layout: 'chat',
      render: () => (
        <div className="max-w-[720px] mx-auto flex flex-col">
          {SPEND_LIMIT_REASONS.map((reason) => (
            <SpendLimitNotice key={reason} reason={reason} onDismiss={() => {}} />
          ))}
        </div>
      ),
    },
    {
      id: 'amazon-alternatives',
      title: 'Amazon の代わりの商品',
      layout: 'chat',
      render: () => (
        <Bubble>
          <AmazonAlternativeCard
            products={[curel, ihada, longJapanese, { ...cautionedAlternative, cautionIngredients: ['ラベンダー油'] }]}
            onPriceLookup={() => {}}
          />
        </Bubble>
      ),
    },
    {
      id: 'sidebar-empty',
      title: '比較リスト（空）',
      layout: 'full',
      render: () => (
        <div className="h-dvh w-full max-w-[420px] lg:w-80 border-r border-sand-200">
          <RoutineSidebar
            badProducts={[]}
            usable={[]}
            staleIds={new Set()}
            closeButtonRef={{ current: null }}
            {...sidebarHandlers}
          />
        </div>
      ),
    },
    {
      id: 'sidebar-full',
      title: '比較リスト（長い名前・古い追加・どうなった？のメモ）',
      layout: 'full',
      render: () => (
        <div className="h-dvh w-full max-w-[420px] lg:w-80 border-r border-sand-200">
          <RoutineSidebar
            badProducts={snapshot.badProducts}
            usable={snapshot.usable}
            staleIds={new Set([salicylicToner.id])}
            closeButtonRef={{ current: null }}
            {...sidebarHandlers}
            symptoms={galleryTags}
          />
        </div>
      ),
    },
    {
      id: 'dialog-label',
      title: '成分表示の入力',
      layout: 'full',
      render: () => <LabelInputModal isOpen onClose={noop} onSubmit={async () => true} />,
    },
    {
      id: 'dialog-export',
      title: '画像で保存・共有',
      layout: 'full',
      render: () => <RoutineExportDialog snapshot={snapshot} culprits={['香料', 'エタノール', 'o-シメン-5-オール']} onClose={noop} />,
    },
    {
      id: 'dialog-export-typed',
      title: '画像で保存・共有（肌荒れしたコスメが、入力した成分表示だけ）',
      layout: 'full',
      render: () => <RoutineExportDialog snapshot={typedSnapshot} culprits={['香料', 'エタノール']} onClose={noop} />,
    },
    {
      id: 'dialog-import',
      title: '比較リストを読み込む',
      layout: 'full',
      render: () => (
        <RoutineImportDialog snapshot={snapshot} namesOnly={false} hasCurrentLists typedLabelsLost={2} onImport={noop} onClose={noop} />
      ),
    },
    {
      id: 'dialog-list-conflict',
      title: 'もう一方のリストにあるコスメ（移す・削除する）',
      layout: 'full',
      render: () => (
        <ChoiceDialog
          title="使えるコスメに登録されています"
          message={`「${longJapanese.name}」は【使えるコスメ】に登録されています。1つのコスメは、どちらか1つのリストにだけ登録できます。`}
          choices={[
            { label: '肌荒れしたコスメに移す', tone: 'primary', onSelect: noop },
            { label: '使えるコスメから削除', tone: 'secondary', onSelect: noop },
          ]}
          onCancel={noop}
        />
      ),
    },
    {
      id: 'dialog-clear',
      title: 'リストのクリア（確認）',
      layout: 'full',
      render: () => (
        <ChoiceDialog
          warning
          title="使えるコスメのリストをクリア"
          message="使えるコスメ（4点）をリストから削除します。この端末に保存したリストも消え、元に戻せません。"
          choices={[{ label: 'クリアする', tone: 'danger', onSelect: noop }]}
          onCancel={noop}
        />
      ),
    },
    {
      id: 'dialog-export-reminder',
      title: 'リストを画像で保存しませんか？',
      layout: 'full',
      // 一番長い文（読み込める製品と読み込めない製品の両方があるとき）
      render: () => <ExportReminderDialog badProducts={[...snapshot.badProducts, typedLabel]} onExport={noop} onLater={noop} />,
    },
    {
      id: 'dialog-export-reminder-none',
      title: 'リストを画像で保存しませんか？（読み込めない製品だけ）',
      layout: 'full',
      render: () => <ExportReminderDialog badProducts={[typedLabel]} onExport={noop} onLater={noop} />,
    },
    {
      id: 'dialog-consent',
      // サーバーに頼む操作を初めて押したときの確認画面（理由が一番長い。スマホの小さい画面で「同意して利用を始める」まで見えるか）
      title: 'ご利用の前に（同意。検索・分析を押したとき）',
      layout: 'full',
      render: () => <ConsentDialog reason={CONSENT_REASONS.server} onConsent={noop} onCancel={noop} />,
    },
    {
      id: 'scanner',
      title: 'バーコードの読み取り（カメラが無いときの表示）',
      layout: 'full',
      render: () => <BarcodeScannerModal isOpen onClose={noop} onScanSuccess={() => true} />,
    },
  ];
}

export function Gallery({ screen, results }: { screen?: string; results: GalleryResults }) {
  const all = screens(results);
  const current = all.find((s) => s.id === screen);

  if (!current) {
    return (
      <main className="min-h-dvh bg-surface px-4 py-6 max-w-[720px] mx-auto">
        <h1 className="text-lg font-semibold text-ink">画面一覧（開発用）</h1>
        <p className="mt-1 text-sm text-ink-muted">見本のデータで出します（API は呼びません）。</p>
        <ul className="mt-4 space-y-1">
          {all.map((s) => (
            <li key={s.id}>
              <a data-screen={s.id} href={`?screen=${s.id}`} className="inline-flex min-h-11 items-center text-sage-700 underline">
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </main>
    );
  }

  if (current.layout === 'full') return <div data-gallery-screen={current.id}>{current.render()}</div>;
  return (
    <main data-gallery-screen={current.id} className="min-h-dvh bg-surface px-3 py-4 sm:p-6">
      <div className="max-w-[720px] mx-auto space-y-4">{current.render()}</div>
    </main>
  );
}
