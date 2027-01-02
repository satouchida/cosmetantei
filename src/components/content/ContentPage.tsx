import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { LegalLinks } from '@/components/legal/LegalPage';
import { buttonPrimary, buttonSecondary, panel, textLink } from '@/components/ui/design';
import { ingredientQueryName, ingredientQueryPath, SAMPLE_PATH } from '@/lib/campaign-link';
import { breadcrumbJsonLd, type Crumb } from '@/lib/structured-data';
import { InstallPromptCapture } from './InstallPromptCapture';
import { JsonLd } from './JsonLd';

/**
 * 成分図鑑と「コスメ探偵について」のページの体裁。販売ページへのリンク（PR）は置かない（置くなら AFFILIATE_DISCLOSURE と PR の表示が要る）。
 * Link は prefetch しない：一覧には成分の数だけリンクがあり、画面に入るたびに Worker への要求が増えるため
 */
export const ContentPage: React.FC<{
  title: string;
  /** トップからこのページまで（このページを含む） */
  crumbs: readonly Crumb[];
  children: React.ReactNode;
}> = ({ title, crumbs, children }) => (
  <div className="min-h-dvh bg-surface text-ink">
    <JsonLd data={breadcrumbJsonLd(crumbs)} />
    <InstallPromptCapture />
    <header className="border-b border-sand-200 bg-white">
      <div className="max-w-[760px] mx-auto px-4 py-3 flex flex-wrap items-center gap-x-4">
        <Link href="/" prefetch={false} className="min-h-11 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
          <ArrowLeft className="w-4 h-4" aria-hidden />
          コスメ探偵を開く
        </Link>
      </div>
    </header>
    <main className="max-w-[760px] mx-auto px-4 py-6">
      <nav aria-label="パンくずリスト">
        <ol className="flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
          {crumbs.map(({ name, path }, index) => (
            <li key={path} className="inline-flex items-center gap-2">
              {index > 0 && <span aria-hidden>/</span>}
              {index === crumbs.length - 1 ? (
                <span aria-current="page">{name}</span>
              ) : (
                <Link href={path} prefetch={false} className="min-h-11 min-w-11 inline-flex items-center hover:underline">
                  {name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <h1 className="mt-2 text-2xl font-bold text-ink text-balance">{title}</h1>
      {children}
    </main>
    <footer className="border-t border-sand-200 bg-white">
      <div className="max-w-[760px] mx-auto px-4 py-4">
        <nav aria-label="コスメ探偵のページ" className="flex flex-wrap gap-x-4 text-xs text-ink-muted">
          <Link href="/ingredients" prefetch={false} className="inline-flex min-h-11 items-center hover:underline">
            成分図鑑
          </Link>
          <Link href="/about" prefetch={false} className="inline-flex min-h-11 items-center hover:underline">
            コスメ探偵について
          </Link>
        </nav>
        <LegalLinks />
      </div>
    </footer>
  </div>
);

/** 医療上の診断ではないこと。成分のページと「コスメ探偵について」に必ず出す */
export const NonMedicalNotice: React.FC = () => (
  <p className={panel('caution')}>
    このページは化粧品選びの参考情報であり、医療上の診断ではありません。刺激の感じ方には個人差があり、安全性を保証するものでもありません。赤み・かゆみ・ヒリつきなどの異常があるときは、化粧品の使用を中止し、皮膚科専門医にご相談ください。
  </p>
);

/**
 * トップ画面の比較へ誘う囲み。成分のページでは ingredientName を渡し、その成分を入力欄に入れて開くリンク（送信はしない）と、
 * 同意の前でも見られるサンプルの比較へのリンクを出す
 */
export const CompareCallToAction: React.FC<{ ingredientName?: string }> = ({ ingredientName }) => (
  <section aria-labelledby="compare-heading" className={panel('safe', 'roomy')}>
    <h2 id="compare-heading" className="text-base font-bold">
      手持ちのコスメの成分を比べる
    </h2>
    <p className="mt-1">肌荒れしたコスメと、問題なく使えているコスメの全成分を比べて、原因になりうる成分の候補を調べられます。無料・登録不要です。</p>
    {ingredientName ? (
      <>
        <p className="mt-1">「{ingredientQueryName(ingredientName)}」を入力欄に入れて調べるか、サンプルの比較結果を見られます。</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={ingredientQueryPath(ingredientName)} prefetch={false} className={buttonPrimary}>
            この成分を調べる
          </Link>
          <Link href={SAMPLE_PATH} prefetch={false} className={buttonSecondary}>
            サンプルの比較を見る
          </Link>
        </div>
      </>
    ) : (
      <Link href="/" prefetch={false} className={`mt-3 ${buttonPrimary}`}>
        成分を比べてみる
      </Link>
    )}
  </section>
);

/** サイトの中のページへのリンク。standalone：文中でなく単独で並べるとき（タップする高さを取る） */
export const PageLink: React.FC<{ href: string; standalone?: boolean; children: React.ReactNode }> = ({ href, standalone, children }) => (
  <Link href={href} prefetch={false} className={standalone ? `min-h-11 inline-flex items-center ${textLink}` : textLink}>
    {children}
  </Link>
);
