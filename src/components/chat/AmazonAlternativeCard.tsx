'use client';

import React from 'react';
import { Product } from '@/lib/types';
import { ShoppingBag, ExternalLink, ShieldCheck, JapaneseYen } from 'lucide-react';
import { ProductSourceLink, WebSearchBadge } from './ProductSourceLink';
import { PrBadge, quotedLabels, sourceShopLinks, sponsoredLabels } from '../ui/PrBadge';
import {
  badge,
  buttonPrimaryCompact,
  buttonSecondaryCompact,
  busyLook,
  cardGrid,
  cardGridBox,
  cardMetaRow,
  cardText,
  cardTitleText,
  innerCard,
  panel,
} from '../ui/design';
import { kindLabel, productCategory, productSubKind } from '@/lib/analyzer/product-category';
import { amazonTagFor, buildAmazonAffiliateUrl } from '@/lib/services/amazon-affiliate';
import { buildCosmeAffiliateUrl } from '@/lib/services/cosme-affiliate';
import { buildQoo10AffiliateUrl } from '@/lib/services/qoo10-affiliate';
import { buildYahooAffiliateUrl } from '@/lib/services/yahoo-search-affiliate';
import { isPersistable } from '@/lib/usable-products';
import { listingCardLabels } from '@/lib/display-brand';
import { useUnregisteredProducts } from './RegisteredProducts';
import { CautionIngredientsNote } from './CautionIngredientsNote';

interface AmazonAlternativeCardProps {
  products: Product[];
  /** 楽天・Yahoo! などの価格を調べる（チャットの「楽天・Yahoo!の価格一覧を見る」と同じ） */
  onPriceLookup?: (product: Product) => void;
  busy?: boolean;
}

export const AmazonAlternativeCard: React.FC<AmazonAlternativeCardProps> = ({
  products: suggested,
  onPriceLookup,
  busy = false,
}) => {
  // 比較リストに登録した製品は勧めない
  const products = useUnregisteredProducts(suggested ?? []);
  if (products.length === 0) return null;
  // 「同じ種類」と書くのは、全商品の種類がそろうときだけ（src/lib/analyzer/product-category.ts）
  const categories = new Set(products.map((p) => productCategory(p)));
  const category = categories.size === 1 ? [...categories][0] : undefined;
  // 下位の種類も全商品でそろうときは、その名前（クレンジング・乳液。返答と同じ名前）
  const subKinds = new Set(products.map((p) => productSubKind(p)));
  const subKind = subKinds.size === 1 ? [...subKinds][0] : undefined;
  const sameKind = category ? `同じ種類（${kindLabel(category, subKind)}）で、` : '';
  // 香料・精油・アルコールを含む商品（避ける成分でない種類）は外さず、カードに注意を書いている
  const anyCautions = products.some((p) => (p.cautionIngredients?.length ?? 0) > 0);

  // カードに出すお店のリンク。下の注意書きの名前もここから作る
  const cards = products.map((p) => {
    // いつもその場で作る（保存された製品のリンクには、前のタグが付いていることがある）
    const amazonUrl = buildAmazonAffiliateUrl(p.brand, p.name, amazonTagFor('alt'));
    const qoo10Url = buildQoo10AffiliateUrl(p.brand, p.name);
    const cosmeUrl = buildCosmeAffiliateUrl(p.brand, p.name);
    const yahooSearchUrl = buildYahooAffiliateUrl(p.brand, p.name);
    const labels = [
      'Amazonで詳細・価格を見る',
      qoo10Url && 'Qoo10で探す',
      cosmeUrl && '@cosmeで探す',
      yahooSearchUrl && 'Yahoo!ショッピングで探す',
    ].filter((label) => !!label) as string[];
    return { p, amazonUrl, qoo10Url, cosmeUrl, yahooSearchUrl, links: labels.map((label) => ({ label, sponsored: true })) };
  });
  const searchLinks = cards.flatMap((c) => c.links);
  const shownLinks = [...products.flatMap(sourceShopLinks), ...searchLinks];

  return (
    <section className={`my-3 space-y-3 text-ink ${panel('safe', 'roomy')}`}>
      <div className="flex items-start justify-between">
        <div className="flex items-start gap-2 min-w-0">
          <div className="w-8 h-8 shrink-0 rounded-full bg-primary text-on-primary flex items-center justify-center">
            <ShoppingBag className="w-4 h-4" aria-hidden />
          </div>
          <div className="min-w-0">
            <h3 className="text-[0.9375rem] font-semibold flex flex-wrap items-center gap-1.5">
              <span>原因候補の成分を含まない代わりの商品</span>
              <PrBadge />
            </h3>
            <p className="text-xs text-ink-muted">
              {anyCautions
                ? `${sameKind}原因候補の成分と強い刺激成分を含まず、全成分を確認できた商品です（香料・精油・アルコールを含む商品は、注意を書いて後に並べています）`
                : `${sameKind}原因候補の成分と強い刺激成分を含まず、全成分を確認できた商品です`}
            </p>
          </div>
        </div>
      </div>

      <div className={cardGridBox}>
        <div className={cardGrid}>
          {cards.map(({ p, amazonUrl, qoo10Url, cosmeUrl, yahooSearchUrl }) => {
            // お店の検索のボタンは2つずつ並べる。数が奇数なら最後のボタンを広い画面で幅いっぱいにする
            const shopSearches = [qoo10Url, cosmeUrl, yahooSearchUrl].filter(Boolean);
            const wideIfLast = (url: string) => (shopSearches.length % 2 === 1 && shopSearches.at(-1) === url ? 'sm:col-span-2' : '');
            // サーバーが持っている製品だけ（入力した成分表示・お店の説明から読んだ製品は、サーバーが価格を調べない）
            const canPrice = !!onPriceLookup && isPersistable(p);
            // ブランドの行と名前は、代わりの商品のカードと同じ（会社名の brand 欄なら商品名の中のブランド。名前は【公式】などを外す）
            const label = listingCardLabels(p);
            // 読み上げはブランドの行と飾り（【送料無料】など）を外した名前（AnalyzedProductShopLinks と同じ）
            const spokenName = `${label.brand} ${label.name}`.trim();

            return (
              <div
                key={p.id}
                className={`${innerCard} p-3.5 shadow-xs flex flex-col justify-between`}
              >
                <div>
                  <div className={`${cardMetaRow} justify-between text-xs mb-1`}>
                    <span className={`font-semibold text-sage-700 ${cardText}`}>{label.brand}</span>
                    <div className={cardMetaRow}>
                      <WebSearchBadge product={p} />
                      {p.isQuasiDrug && (
                        <span className={badge('brand')}>医薬部外品</span>
                      )}
                    </div>
                  </div>

                  <h4 className={`text-[0.9375rem] font-semibold leading-snug ${cardTitleText}`}>
                    {/* お店の商品名のことがあるので、【公式】などの飾りを外して出す（リンクと読み上げは元の名前） */}
                    {label.name}
                  </h4>
                  <ProductSourceLink product={p} className="mt-1" />

                  <p className={`text-xs text-ink-muted mt-1 leading-relaxed ${cardText}`}>
                    {p.descriptionJa}
                  </p>

                  <div className="mt-2 flex flex-wrap gap-1">
                    <span className={badge('safe')}>
                      <ShieldCheck className="w-3 h-3" aria-hidden />
                      <span>原因候補の成分を含まない</span>
                    </span>
                    {p.fragranceFree && (
                      <span className={badge('neutral')}>無香料</span>
                    )}
                    {p.alcoholFree && (
                      <span className={badge('neutral')}>アルコールフリー</span>
                    )}
                    {p.uvAbsorberFree && (
                      <span className={badge('neutral')}>紫外線吸収剤フリー</span>
                    )}
                  </div>
                  <CautionIngredientsNote names={p.cautionIngredients} className="mt-2" />
                </div>

                <div className="mt-3 pt-3 border-t border-sand-200">
                  {/* スマホでは見出しの「PR」が画面の外に出るので、カードごとにボタンの上にも出す */}
                  <div className="mb-2 flex">
                    <PrBadge />
                  </div>
                  <a
                    href={amazonUrl}
                    target="_blank"
                    rel="noopener noreferrer sponsored nofollow"
                    // 2列のカードの中なので左右の余白の小さいボタン（文字を大きくした画面でも入るように）
                    className={`w-full ${buttonPrimaryCompact}`}
                  >
                    <span>Amazonで<wbr />詳細・価格を<wbr />見る</span>
                    <ExternalLink className="w-4 h-4" aria-hidden />
                    <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
                  </a>
                  {(canPrice || shopSearches.length > 0) && (
                    // 補助の操作は枠線のボタン。スマホでは縦に1つずつ（半分の幅では1つのボタンが5行になる）。広い画面では
                    // 価格のボタンを上の段に幅いっぱい、Qoo10・@cosme・Yahoo!ショッピングをその下に2つずつ並べる
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {canPrice && (
                        <button
                          type="button"
                          onClick={() => onPriceLookup(p)}
                          aria-label={`楽天・Yahoo!の価格一覧を見る（${spokenName}）`}
                          aria-disabled={busy || undefined}
                          className={`sm:col-span-2 ${buttonSecondaryCompact} ${busyLook}`}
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
                          className={`${wideIfLast(qoo10Url)} ${buttonSecondaryCompact}`}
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
                          className={`${wideIfLast(cosmeUrl)} ${buttonSecondaryCompact}`}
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
                          className={`${wideIfLast(yahooSearchUrl)} ${buttonSecondaryCompact}`}
                        >
                          <span>Yahoo!ショッピングで<wbr />探す</span>
                          <ExternalLink className="w-4 h-4 shrink-0" aria-hidden />
                          <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-ink-muted">
        PR：{sponsoredLabels(shownLinks)}のリンクから購入されると、コスメ探偵が紹介料を受け取ることがあります。<br />
        ※{quotedLabels(searchLinks)}は商品名での検索結果のページを開きます。別の商品や、成分の違う並行輸入品などが含まれることがあるため、購入前に販売ページ・パッケージの全成分表示をご確認ください。
      </p>
    </section>
  );
};
