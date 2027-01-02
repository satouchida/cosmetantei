'use client';

import React from 'react';
import { ApiCredits } from '../ui/ApiCredits';
import { PriceApiCredit, Product } from '@/lib/types';
import { AlertTriangle, ShieldCheck, Search, ExternalLink } from 'lucide-react';
import { amazonTagFor, buildAmazonAffiliateUrl } from '@/lib/services/amazon-affiliate';
import { buildCosmeAffiliateUrl } from '@/lib/services/cosme-affiliate';
import { buildQoo10AffiliateUrl } from '@/lib/services/qoo10-affiliate';
import { buildYahooAffiliateUrl } from '@/lib/services/yahoo-search-affiliate';
import { listingCardLabels, savedCardLabels } from '@/lib/display-brand';
import { shopPriceVariantLabel } from '@/lib/search/listing-name';
import { hasKnownIngredients } from '@/lib/listed-ingredients';
import { productSourceInfo } from '@/lib/product-source';
import { quasiDrugActives } from '@/lib/quasi-drug';
import { ProductSourceLink, WebSearchBadge } from './ProductSourceLink';
import { CautionIngredientsNote } from './CautionIngredientsNote';
import { SizeOptionPicker } from './SizeOptionPicker';
import { PrBadge, quotedLabels, sourceShopLinks, sponsoredLabels } from '../ui/PrBadge';
import {
  activesLine,
  badge,
  busyLook,
  buttonPrimary,
  buttonSecondary,
  cardGrid,
  cardGridBox,
  cardMetaRow,
  cardText,
  cardTitleText,
  innerCard,
  routineAction,
  routineActionCompact,
  routineActionGrid,
  cardActionsBox,
  textLink,
} from '../ui/design';

interface ProductSuggestionCardProps {
  products: Product[];
  onSelectToAnalyze: (product: Product) => void;
  onAddToBad: (product: Product) => void;
  onAddToUsable: (product: Product) => void;
  /** 原因成分を含まない代わりの商品（見出しと注意書きを変える） */
  isAlternatives?: boolean;
  /** 応答を待っている（押しても受け付けず、案内が出る） */
  busy?: boolean;
  /** お店の商品があるときに表示するクレジット（楽天ウェブサービス・Yahoo! JAPAN） */
  credits?: PriceApiCredit[];
}

/**
 * 出してよい販売ページのリンク：https だけ。楽天のページは楽天アフィリエイトのリンクのときだけ（楽天ウェブサービスの規約。
 * サーバー側でも外しているが、ここでも確かめる）
 */
function showableShopLink(link: Product['shopLink']): link is NonNullable<Product['shopLink']> {
  if (!link) return false;
  try {
    const u = new URL(link.href);
    return u.protocol === 'https:' && (link.sponsored || !/(^|\.)rakuten\.(co|ne)\.jp$/.test(u.hostname));
  } catch {
    return false;
  }
}

/** お店の写真（お店の画像サーバーのものだけがサーバーから届く）。読めなければ出さない */
const ShopPhoto: React.FC<{ src: string }> = ({ src }) => {
  const [failed, setFailed] = React.useState(false);
  if (failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- お店の画像サーバーの写真をそのまま表示する
    <img
      src={src}
      alt=""
      width={64}
      height={64}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-16 h-16 shrink-0 rounded-lg object-contain bg-white border border-sand-200"
    />
  );
};

export const ProductSuggestionCard: React.FC<ProductSuggestionCardProps> = ({
  products,
  onSelectToAnalyze,
  onAddToBad,
  onAddToUsable,
  isAlternatives = false,
  busy = false,
  credits = [],
}) => {
  // カードごとに選んだ容量・詰替用（sizeVariants の何番目か。0 は最初に出す写し）
  const [chosenSize, setChosenSize] = React.useState<Record<string, number>>({});
  if (!products || products.length === 0) return null;
  const anyFromWeb = products.some((p) => productSourceInfo(p)?.fromWebSearch);

  // カードに出す写しとお店のリンク。下の注意書きの名前もここから作る
  const cards = products.map((group) => {
    // 同じ製品の容量違いは1枚のカードにまとめてあり、選んだ写しの名前・出典・JAN を出して、その写しをリストに入れる
    const sizeOptions = [group, ...(group.sizeVariants ?? [])];
    const p = sizeOptions[chosenSize[group.id] ?? 0] ?? group;
    const actives = quasiDrugActives(p);
    const shopLink = isAlternatives && showableShopLink(p.shopLink) ? p.shopLink : null;
    const yahooLink = isAlternatives && showableShopLink(p.yahooLink) ? p.yahooLink : null;
    // 同じ商品の Yahoo! の出品もあるときは、どちらのお店かを書く（楽天の出品のときだけ yahooLink がある）
    const storeLinks = [
      shopLink && { ...shopLink, label: yahooLink ? '楽天市場で見る' : '販売ページを見る' },
      yahooLink && { ...yahooLink, label: 'Yahoo!ショッピングで見る' },
    ].filter((l) => l !== null);
    const qoo10Url = isAlternatives ? buildQoo10AffiliateUrl(p.brand, p.name) : null;
    const cosmeUrl = isAlternatives ? buildCosmeAffiliateUrl(p.brand, p.name) : null;
    const yahooSearchUrl = isAlternatives ? buildYahooAffiliateUrl(p.brand, p.name) : null;
    // 代わりの商品はお店の商品名のことがあるので、【公式】などの飾りを外して出す（ブランドの行も飾りを外した名前から）
    const label = isAlternatives ? listingCardLabels(p) : savedCardLabels(p);
    // 読み上げの商品名も見えている名前から（お店の商品名の「ポイント10倍」などを読ませない）
    const spokenName = isAlternatives ? `${label.brand} ${label.name}`.trim() : p.name;
    const searchLabels = [
      'Amazonで探す',
      qoo10Url && 'Qoo10で探す',
      cosmeUrl && '@cosmeで探す',
      yahooSearchUrl && 'Yahoo!ショッピングで探す',
    ].filter((l) => !!l) as string[];
    const searchLinks = searchLabels.map((l) => ({ label: l, sponsored: true }));
    return { group, sizeOptions, p, actives, storeLinks, qoo10Url, cosmeUrl, yahooSearchUrl, searchLinks, label, spokenName };
  });
  const searchLinks = cards.flatMap((c) => c.searchLinks);
  const shownLinks = cards.flatMap((c) => [...sourceShopLinks(c.p), ...c.storeLinks, ...c.searchLinks]);

  return (
    <div className="my-3 space-y-2.5">
      {/* 代わりの商品は販売ページ・Amazon へのアフィリエイトのリンクを含むので、冒頭に「PR」を出す（ステマ規制の運用基準） */}
      <div className="flex items-center gap-1.5">
        <p className="text-sm font-semibold text-ink-muted">
          {isAlternatives ? '避けたい成分を含まないコスメ:' : '該当するコスメ（タップして選択）:'}
        </p>
        {isAlternatives && <PrBadge />}
      </div>
      {isAlternatives && anyFromWeb && (
        <p className="text-xs text-ink-muted leading-relaxed">
          「Web検索」の商品は、Web検索で見つけたページの全成分表示を読み取り、アプリで成分を確かめたものです。出典のページと、購入時のパッケージの表示もご確認ください。
        </p>
      )}
      <div className={cardGridBox}>
        <div className={cardGrid}>
          {cards.map(({ group, sizeOptions, p, actives, storeLinks, qoo10Url, cosmeUrl, yahooSearchUrl, label, spokenName }) => {
            const storeButton = (link: (typeof storeLinks)[number]) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel={link.sponsored ? 'sponsored noopener noreferrer nofollow' : 'noopener noreferrer nofollow'}
                className={`w-full ${buttonSecondary}`}
              >
                <span>{link.label}</span>
                <ExternalLink className="w-4 h-4" aria-hidden />
                <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
              </a>
            );
            return (
              <div
                key={group.id}
                className={`${innerCard} p-3.5 shadow-xs flex flex-col justify-between text-ink`}
              >
                <div>
                  {/* 文字を大きくして写真の横が 6rem より狭くなるときは、名前を写真の下へ送る */}
                  <div className="flex flex-wrap items-start gap-2.5">
                    {isAlternatives && p.imageUrl && <ShopPhoto src={p.imageUrl} />}
                    <div className="min-w-0 grow basis-[6rem]">
                      {label.brand && <div className={`text-xs font-semibold text-sage-700 ${cardText}`}>{label.brand}</div>}
                      <h2 className={`text-[0.9375rem] font-semibold mt-0.5 leading-snug ${cardTitleText}`}>
                        {label.name}
                      </h2>
                      {isAlternatives && p.shopPrice && (
                        <p className="text-sm font-semibold text-ink mt-0.5">
                          ¥{p.shopPrice.yen.toLocaleString('ja-JP')}
                          <span className="ml-1 text-xs font-normal text-ink-muted">
                            （{[p.shopPrice.taxIncluded === true ? '税込' : p.shopPrice.taxIncluded === false ? '税別' : null, '検索時点']
                              .filter(Boolean)
                              .join('・')}）
                          </span>
                          {shopPriceVariantLabel(p.shopPrice.variant) && (
                            <span className={`ml-1.5 align-middle font-normal ${badge('neutral')}`}>{shopPriceVariantLabel(p.shopPrice.variant)}</span>
                          )}
                        </p>
                      )}
                    </div>
                  </div>
                  <ProductSourceLink product={p} className="mt-1" />

                  {/* バッジは名前の下にまとめる（上に置くと、バッジのないカードと隣どうしでブランド名の高さがずれる） */}
                  <div className={`mt-1.5 ${cardMetaRow} empty:hidden`}>
                    <WebSearchBadge product={p} />
                    {p.isQuasiDrug && (
                      <span className={badge('brand')}>医薬部外品</span>
                    )}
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

                  {sizeOptions.length > 1 && (
                    <SizeOptionPicker
                      options={sizeOptions}
                      selected={sizeOptions.indexOf(p)}
                      onSelect={(i) => setChosenSize((prev) => ({ ...prev, [group.id]: i }))}
                      spokenName={spokenName}
                    />
                  )}

                  {isAlternatives && <CautionIngredientsNote names={p.cautionIngredients} className="mt-2" />}

                  {actives.length > 0 && (
                    <div className={`mt-1.5 ${activesLine}`}>
                      <span className="font-semibold">有効成分:</span> {actives.join(', ')}
                    </div>
                  )}

                  {p.barcode && (
                    <div className="mt-2 text-xs text-ink-muted font-mono">
                      JAN:{p.barcode}
                    </div>
                  )}
                </div>

                {/* 代わりの商品：販売ページ（アフィリエイトのリンク）と Amazon の検索 */}
                {isAlternatives && (
                  <div className="mt-3 space-y-1.5">
                    {/* アフィリエイトでない販売ページは「PR」の上に置く。「PR」の下はどれもアフィリエイトのリンク（Amazon の検索はいつもある） */}
                    {storeLinks.filter((l) => !l.sponsored).map(storeButton)}
                    <div className="flex">
                      <PrBadge />
                    </div>
                    {storeLinks.filter((l) => l.sponsored).map(storeButton)}
                    {/* 検索のリンクは横に並べる（狭い画面では折り返す） */}
                    <div className="flex flex-wrap gap-x-4">
                      <a
                        href={buildAmazonAffiliateUrl(p.brand, p.name, amazonTagFor('alt'))}
                        target="_blank"
                        rel="sponsored noopener noreferrer nofollow"
                        className={`inline-flex min-h-12 items-center gap-1 text-sm ${textLink}`}
                      >
                        Amazonで探す
                        <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
                      </a>
                      {qoo10Url && (
                        <a
                          href={qoo10Url}
                          target="_blank"
                          rel="sponsored noopener noreferrer nofollow"
                          className={`inline-flex min-h-12 items-center gap-1 text-sm ${textLink}`}
                        >
                          Qoo10で探す
                          <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
                        </a>
                      )}
                      {cosmeUrl && (
                        <a
                          href={cosmeUrl}
                          target="_blank"
                          rel="sponsored noopener noreferrer nofollow"
                          className={`inline-flex min-h-12 items-center gap-1 text-sm ${textLink}`}
                        >
                          @cosmeで探す
                          <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
                        </a>
                      )}
                      {yahooSearchUrl && (
                        <a
                          href={yahooSearchUrl}
                          target="_blank"
                          rel="sponsored noopener noreferrer nofollow"
                          className={`inline-flex min-h-12 items-center gap-1 text-sm ${textLink}`}
                        >
                          Yahoo!ショッピングで探す
                          <span className="sr-only">（{spokenName}、新しいタブで開く）</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className={`mt-3.5 ${cardActionsBox}`}>
                  <button
                    type="button"
                    onClick={() => onSelectToAnalyze(p)}
                    // 同じ文のボタンが並ぶので、読み上げでは商品名を足す（見えている文は先頭に残す）
                    aria-label={`成分を詳しくチェック（${spokenName}）`}
                    aria-disabled={busy || undefined}
                    className={`w-full ${buttonPrimary} ${busyLook}`}
                  >
                    <Search className="w-4 h-4" aria-hidden />
                    <span>成分を<wbr />詳しく<wbr />チェック</span>
                  </button>
                  {/* 成分の分からない製品はリストに入れない（比較・組み合わせのチェックに使えない） */}
                  {hasKnownIngredients(p) && (
                    <div className={routineActionGrid}>
                      <button
                        type="button"
                        onClick={() => onAddToBad(p)}
                        aria-label={`肌荒れした（${spokenName}）`}
                        className={`${routineActionCompact} ${routineAction.bad}`}
                      >
                        <AlertTriangle className="w-4 h-4" aria-hidden />
                        <span>肌荒れ<wbr />した</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToUsable(p)}
                        aria-label={`使えている（${spokenName}）`}
                        className={`${routineActionCompact} ${routineAction.safe}`}
                      >
                        <ShieldCheck className="w-4 h-4" aria-hidden />
                        <span>使えて<wbr />いる</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {isAlternatives && (
        <p className="text-xs text-ink-muted">
          PR：{sponsoredLabels(shownLinks)}のリンクから購入されると、コスメ探偵が紹介料を受け取ることがあります。価格は検索した時点のものです。<br />
          ※{quotedLabels(searchLinks)}は商品名での検索結果のページを開きます。別の商品や、成分の違う並行輸入品などが含まれることがあるため、購入前に販売ページ・パッケージの全成分表示をご確認ください。
        </p>
      )}
      <ApiCredits credits={credits} />
    </div>
  );
};
