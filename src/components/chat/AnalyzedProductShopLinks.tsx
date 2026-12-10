'use client';

import React from 'react';
import { Product } from '@/lib/types';
import { ExternalLink, JapaneseYen } from 'lucide-react';
import { badge, buttonPrimaryCompact, buttonSecondaryCompact, busyLook, panel } from '../ui/design';
import { amazonTagFor, buildAmazonAffiliateUrl } from '@/lib/services/amazon-affiliate';
import { buildCosmeAffiliateUrl } from '@/lib/services/cosme-affiliate';
import { buildQoo10AffiliateUrl } from '@/lib/services/qoo10-affiliate';
import { buildYahooAffiliateUrl } from '@/lib/services/yahoo-search-affiliate';
import { listingCardLabels } from '@/lib/display-brand';

interface AnalyzedProductShopLinksProps {
  product: Product;
  /** 楽天・Yahoo! などの価格を調べる（チャットの「楽天・Yahoo!の価格一覧を見る」と同じ） */
  onPriceLookup?: (product: Product) => void;
  /** 応答を待っている（押しても受け付けず、案内が出る） */
  busy?: boolean;
}

/**
 * 成分の分析で「刺激になりやすい成分なし」だった製品の販売ページ・価格を探すリンク（PR）。
 * 出すかどうかは showsShopLinks（src/lib/analysis-shop-links.ts）で IngredientAnalysisCard が決める。
 * リンクとボタンの並びは、代わりの商品のカード（AmazonAlternativeCard）の1件分と同じ
 */
export const AnalyzedProductShopLinks: React.FC<AnalyzedProductShopLinksProps> = ({ product, onPriceLookup, busy = false }) => {
  // いつもその場で作る（保存された製品のリンクには、前のタグが付いていることがある）
  const amazonUrl = buildAmazonAffiliateUrl(product.brand, product.name, amazonTagFor('safe'));
  const qoo10Url = buildQoo10AffiliateUrl(product.brand, product.name);
  const cosmeUrl = buildCosmeAffiliateUrl(product.brand, product.name);
  const yahooSearchUrl = buildYahooAffiliateUrl(product.brand, product.name);
  const canPrice = !!onPriceLookup;
  // ボタンは2つずつ並べる。数が奇数なら、最後のボタンを広い画面で幅いっぱいにする
  const buttons = [canPrice && 'price', qoo10Url && 'qoo10', cosmeUrl && 'cosme', yahooSearchUrl && 'yahoo'].filter(Boolean);
  const wide = (button: string) => (buttons.length % 2 === 1 && buttons.at(-1) === button ? 'sm:col-span-2' : '');
  // 読み上げの名前は、見えているブランドの行と名前から（【公式】などの飾りを外す）
  const label = listingCardLabels(product);
  const spokenName = `${label.brand} ${label.name}`.trim();

  return (
    <section className={`space-y-2.5 text-ink ${panel('safe')}`}>
      <h3 className="text-[0.9375rem] font-semibold flex flex-wrap items-center gap-1.5">
        {/* 語の途中（「販売ペ／ージ」）で折り返さない */}
        <span className="break-keep">この商品の<wbr />販売ページ・<wbr />価格を探す</span>
        <span className={badge('neutral')}>PR</span>
      </h3>
      <a
        href={amazonUrl}
        target="_blank"
        rel="noopener noreferrer sponsored nofollow"
        className={`w-full ${buttonPrimaryCompact}`}
      >
        <span>Amazonで<wbr />詳細・価格を<wbr />見る</span>
        <ExternalLink className="w-4 h-4" aria-hidden />
        <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
      </a>
      {buttons.length > 0 && (
        // 補助の操作は枠線のボタン。スマホでは縦に1つずつ（半分の幅では「楽天・Yahoo!の価格一覧を見る」が5行になる）、
        // 広い画面では2つずつ横に並べる（奇数なら最後は幅いっぱい）
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {canPrice && (
            <button
              type="button"
              onClick={() => onPriceLookup(product)}
              aria-label={`楽天・Yahoo!の価格一覧を見る（${spokenName}）`}
              aria-disabled={busy || undefined}
              className={`${wide('price')} ${buttonSecondaryCompact} ${busyLook}`}
            >
              <JapaneseYen className="w-4 h-4 shrink-0" aria-hidden />
              <span>楽天・Yahoo!の<wbr />価格一覧を見る</span>
            </button>
          )}
          {qoo10Url && (
            <a
              href={qoo10Url}
              target="_blank"
              rel="noopener noreferrer sponsored nofollow"
              className={`${wide('qoo10')} ${buttonSecondaryCompact}`}
            >
              <span>Qoo10で<wbr />探す</span>
              <ExternalLink className="w-4 h-4 shrink-0" aria-hidden />
              <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
            </a>
          )}
          {cosmeUrl && (
            <a
              href={cosmeUrl}
              target="_blank"
              rel="noopener noreferrer sponsored nofollow"
              className={`${wide('cosme')} ${buttonSecondaryCompact}`}
            >
              <span>@cosmeで<wbr />探す</span>
              <ExternalLink className="w-4 h-4 shrink-0" aria-hidden />
              <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
            </a>
          )}
          {yahooSearchUrl && (
            <a
              href={yahooSearchUrl}
              target="_blank"
              rel="noopener noreferrer sponsored nofollow"
              className={`${wide('yahoo')} ${buttonSecondaryCompact}`}
            >
              <span>Yahoo!ショッピングで<wbr />探す</span>
              <ExternalLink className="w-4 h-4 shrink-0" aria-hidden />
              <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
            </a>
          )}
        </div>
      )}
      <p className="text-xs text-ink-muted">
        PR：「Amazonで詳細・価格を見る」「Qoo10で探す」「@cosmeで探す」「Yahoo!ショッピングで探す」のリンクから購入されると、コスメ探偵が紹介料を受け取ることがあります。<br />
        ※「Amazonで詳細・価格を見る」「Qoo10で探す」「@cosmeで探す」「Yahoo!ショッピングで探す」は商品名での検索結果のページを開きます。別の商品や、成分の違う並行輸入品などが含まれることがあるため、購入前に販売ページ・パッケージの全成分表示をご確認ください。
      </p>
    </section>
  );
};
