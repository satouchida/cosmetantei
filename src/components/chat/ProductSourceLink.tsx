'use client';

import React from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import { Product } from '@/lib/types';
import { isSellerTextProduct, productSourceInfo, sponsoredSourceLabel } from '@/lib/product-source';
import { badge, cardMetaRow, cardText } from '../ui/design';
import { ApiCredits } from '../ui/ApiCredits';

/** 製品の成分表示の出典（「出典: kao-kirei.com」）。出典が無い製品では何も出さない */
export const ProductSourceLink: React.FC<{ product: Product; className?: string }> = ({ product, className = '' }) => {
  const source = productSourceInfo(product);
  if (!source) return null;
  const translated = (product.ingredientsEn?.length ?? 0) > 0;
  // 楽天の商品説明へのリンクはアフィリエイトのリンク。出典でも PR と見て分かるようにする（ステマ告示）
  const sponsored = sponsoredSourceLabel(product) !== null;
  const sellerText = isSellerTextProduct(product);
  return (
    <div className={className}>
      <div className={`${cardMetaRow} text-xs text-ink-muted`}>
        <span className="flex items-baseline gap-1 min-w-0">
          <span className="shrink-0">出典:</span>
          {source.href ? (
            <a
              href={source.href}
              target="_blank"
              rel={sponsored ? 'sponsored noopener noreferrer nofollow' : 'noopener noreferrer nofollow'}
              // py-2 は -my-2 の分：出典が何行になっても、文字が上下の行に重ならない
              className="flex items-center gap-0.5 min-w-0 min-h-12 py-2 -my-2 text-sage-700 hover:text-sage-900 underline underline-offset-2"
            >
              <span className={cardText}>{source.label}</span>
              <span className="sr-only">（新しいタブで開く）</span>
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <span className={cardText}>{source.label}</span>
          )}
        </span>
        {sponsored && <span className={`shrink-0 ${badge('neutral')}`}>PR</span>}
      </div>
      {translated && <p className="text-xs text-ink-muted">英語の成分表示を、AIで日本語の成分名に置き換えています。</p>}
      {product.ingredientSource === 'shop_yahoo' && (
        <div className="text-xs text-ink-muted">
          <p>販売ページの成分表示です。成分はパッケージで確かめてください。</p>
          <ApiCredits credits={['yahoo']} />
        </div>
      )}
      {product.ingredientSource === 'shop_listing' && (
        <div className="text-xs text-ink-muted">
          <p>販売ページの成分表示です。成分はパッケージで確かめてください。</p>
          {/* Yahoo! と同じクレジットの表示（1行に1つ、行の間を空ける。スニペットのリンクは小さいまま：ApiCredits） */}
          <ApiCredits credits={['rakuten']} />
        </div>
      )}
      {/* 信頼するサイト（src/lib/data/trusted-sites.ts）ではないページ。調べた本人にだけ出している */}
      {product.sharedSource === false && !sellerText && (
        <p className="text-xs text-ink-muted">ほかのサイトの情報です。成分はパッケージで確かめてください。</p>
      )}
    </div>
  );
};

/** Web 検索で見つけたページから読み取った製品の印 */
export const WebSearchBadge: React.FC<{ product: Product }> = ({ product }) => {
  if (!productSourceInfo(product)?.fromWebSearch) return null;
  return (
    <span className={badge('neutral')}>
      <Globe className="w-3 h-3" aria-hidden="true" />
      <span>Web検索</span>
      {/* title はマウスでしか読めないので、説明は読み上げ用の文で渡す */}
      <span className="sr-only">Web検索で見つけたページの全成分表示から読み取りました</span>
    </span>
  );
};
