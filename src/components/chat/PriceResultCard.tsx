'use client';

import React from 'react';
import { ApiCredits } from '../ui/ApiCredits';
import { PriceResult } from '@/lib/types';
import { ExternalLink, Tag } from 'lucide-react';
import { PrBadge } from '../ui/PrBadge';
import { badge, buttonPrimary, buttonSecondaryCompact, card, innerCard } from '../ui/design';
import { variantLabel } from '@/lib/search/listing-name';
import { buildCosmeAffiliateUrl } from '@/lib/services/cosme-affiliate';
import { buildQoo10AffiliateUrl } from '@/lib/services/qoo10-affiliate';
import { buildYahooAffiliateUrl } from '@/lib/services/yahoo-search-affiliate';

interface PriceResultCardProps {
  result: PriceResult;
}

/** http(s) のリンクだけを開けるようにする */
function safeHref(url: string): string | undefined {
  return /^https?:\/\//i.test(url) ? url : undefined;
}

/**
 * 楽天市場・Yahoo!ショッピングの API で調べた価格（安い順）。価格は保存せず、調べた時点のものとして表示する
 * - アフィリエイトリンクがあれば「PR」と書く（景品表示法のステルスマーケティング規制）
 * - 楽天・Yahoo! の API で取得した価格を出すときは、各社の決まったクレジットを表示する（そのままの文言で）
 */
export const PriceResultCard: React.FC<PriceResultCardProps> = ({ result }) => {
  const checkedAt = new Date(result.checkedAt).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const amazonUrl = safeHref(result.amazonUrl);
  // 価格が見つからなかったときも、ほかのお店の検索結果から探せるように（そのお店の価格が並んでいれば出さない）
  const qoo10Url = buildQoo10AffiliateUrl('', result.productQuery);
  const cosmeUrl = result.offers.some((o) => o.marketplace === '@cosme SHOPPING')
    ? null
    : buildCosmeAffiliateUrl('', result.productQuery);
  const yahooSearchUrl = result.offers.some((o) => o.marketplace === 'Yahoo!ショッピング')
    ? null
    : buildYahooAffiliateUrl('', result.productQuery);
  const searchLinks = [
    amazonUrl && '「Amazonで探す」',
    qoo10Url && '「Qoo10で探す」',
    cosmeUrl && '「@cosmeで探す」',
    yahooSearchUrl && '「Yahoo!ショッピングで探す」',
  ]
    .filter(Boolean)
    .join('');
  const sponsored = result.offers.some((o) => o.sponsored) || !!amazonUrl || !!qoo10Url || !!cosmeUrl || !!yahooSearchUrl;
  // 補助のリンクは2列。数が奇数なら最後のリンクを広い画面で幅いっぱいにする
  const shopSearches = [qoo10Url, cosmeUrl, yahooSearchUrl].filter(Boolean);
  const wideIfLast = (url: string) => (shopSearches.length % 2 === 1 && shopSearches.at(-1) === url ? 'sm:col-span-2' : '');
  const credits = result.credits ?? [];

  return (
    <div className={`my-3 p-4 space-y-3 text-ink ${card}`}>
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 shrink-0 rounded-full bg-primary text-on-primary flex items-center justify-center">
          <Tag className="w-4 h-4" aria-hidden />
        </div>
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-semibold">
            販売価格（{checkedAt}時点）
            {sponsored && <PrBadge className="ml-1.5 align-middle" />}
          </h2>
          <p className="text-xs text-ink-muted">
            {result.offers.length > 0
              ? '楽天市場・Yahoo!ショッピングの商品検索で調べた価格です。購入前に販売ページでご確認ください。'
              : '楽天市場・Yahoo!ショッピングで確認できた価格はありません。'}
          </p>
        </div>
      </div>

      {result.offers.length > 0 && (
        <ul role="list" className="space-y-2">
          {result.offers.map((offer, i) => {
            const href = safeHref(offer.href ?? offer.sourceUrl);
            return (
              <li
                key={`${offer.sourceUrl}-${i}`}
                className={`${innerCard} p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
              >
                <div className="min-w-0">
                  <div className="text-base font-semibold">
                    {offer.priceYen.toLocaleString('ja-JP')}円
                    <span className="ml-1 text-xs font-normal text-ink-muted">
                      {offer.taxIncluded === true ? '税込' : offer.taxIncluded === false ? '税抜' : '税表示なし'}
                    </span>
                    {/* 本体・詰替用と容量（成分が同じなので同じ製品の価格として並べる）。前の処方は成分が違うことがあるので注意の色 */}
                    {offer.variant && (
                      <span className={`ml-1.5 align-middle font-normal ${badge(offer.variant.oldFormula ? 'caution' : 'neutral')}`}>{variantLabel(offer.variant)}</span>
                    )}
                  </div>
                  <div className="text-xs text-ink truncate">{offer.productName}</div>
                  <div className="text-xs text-ink-muted truncate">
                    {offer.marketplace && offer.marketplace !== offer.shop
                      ? `${offer.marketplace}・${offer.shop}`
                      : offer.shop}
                  </div>
                </div>
                {href && (
                  <div className="shrink-0 flex flex-col sm:flex-row sm:items-center gap-2">
                    {/* アフィリエイトのリンクの行だけ。見出しの「PR」が画面の外に出ても、行ごとに分かるように */}
                    {offer.sponsored && <PrBadge className="self-start sm:self-auto" />}
                    <a
                      href={href}
                      target="_blank"
                      rel={offer.sponsored ? 'noopener noreferrer sponsored nofollow' : 'noopener noreferrer nofollow'}
                      className={`w-full sm:w-auto ${buttonSecondaryCompact}`}
                    >
                      <span>{offer.marketplace || 'お店'}で見る</span>
                      <ExternalLink className="w-4 h-4" aria-hidden />
                      <span className="sr-only">（新しいタブで開く）</span>
                    </a>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* 下の検索のリンク（Amazon・Qoo10・@cosme・Yahoo!ショッピング）はどれもアフィリエイト */}
      {searchLinks && (
        <div className="flex">
          <PrBadge />
        </div>
      )}
      {amazonUrl && (
        <a
          href={amazonUrl}
          target="_blank"
          rel="noopener noreferrer sponsored nofollow"
          className={`w-full ${buttonPrimary}`}
        >
          <span>Amazonで探す</span>
          <ExternalLink className="w-4 h-4" aria-hidden />
          <span className="sr-only">（{result.productQuery}、新しいタブで開く）</span>
        </a>
      )}

      {shopSearches.length > 0 && (
        // 補助のリンクは枠線のボタン。スマホでは縦に1つずつ、広い画面では2つずつ横に並べる（奇数なら最後は幅いっぱい）
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {qoo10Url && (
            <a
              href={qoo10Url}
              target="_blank"
              rel="noopener noreferrer sponsored nofollow"
              className={`${wideIfLast(qoo10Url)} ${buttonSecondaryCompact}`}
            >
              <span>Qoo10で<wbr />探す</span>
              <ExternalLink className="w-4 h-4 shrink-0" aria-hidden />
              <span className="sr-only">（{result.productQuery}、新しいタブで開く）</span>
            </a>
          )}
          {cosmeUrl && (
            <a
              href={cosmeUrl}
              target="_blank"
              rel="noopener noreferrer sponsored nofollow"
              className={`${wideIfLast(cosmeUrl)} ${buttonSecondaryCompact}`}
            >
              <span>@cosmeで<wbr />探す</span>
              <ExternalLink className="w-4 h-4 shrink-0" aria-hidden />
              <span className="sr-only">（{result.productQuery}、新しいタブで開く）</span>
            </a>
          )}
          {yahooSearchUrl && (
            <a
              href={yahooSearchUrl}
              target="_blank"
              rel="noopener noreferrer sponsored nofollow"
              className={`${wideIfLast(yahooSearchUrl)} ${buttonSecondaryCompact}`}
            >
              <span>Yahoo!ショッピングで<wbr />探す</span>
              <ExternalLink className="w-4 h-4 shrink-0" aria-hidden />
              <span className="sr-only">（{result.productQuery}、新しいタブで開く）</span>
            </a>
          )}
        </div>
      )}

      {sponsored && (
        <p className="text-xs text-ink-muted">
          PR：このカードのリンクから購入されると、コスメ探偵が紹介料を受け取ることがあります。価格や表示の順番は紹介料に関係ありません。
          {searchLinks && (
            <>
              <br />
              ※{searchLinks}は商品名での検索結果のページを開きます。別の商品や、成分の違う並行輸入品などが含まれることがあるため、購入前に販売ページ・パッケージの全成分表示をご確認ください。
            </>
          )}
        </p>
      )}

      <ApiCredits credits={credits} />
    </div>
  );
};
