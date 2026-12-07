import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { AFFILIATE_DISCLOSURE, INSTAGRAM_URL, THREADS_URL } from '@/lib/site';
import { BugReportLink } from './ContactEmail';

/** 利用規約・プライバシーポリシーの見出しと本文の体裁 */
/** revisedOn：最後に改定した日（制定日と同じ、または改定していないページでは渡さない） */
export const LegalPage: React.FC<{ title: string; enactedOn: string; revisedOn?: string; children: React.ReactNode }> = ({
  title,
  enactedOn,
  revisedOn,
  children,
}) => (
  <div className="min-h-dvh bg-surface text-ink">
    <header className="border-b border-sand-200 bg-white">
      <div className="max-w-[760px] mx-auto px-4 py-3 flex items-center gap-3">
        <Link
          href="/"
          className="min-h-11 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden />
          コスメ探偵に戻る
        </Link>
      </div>
    </header>
    <main className="max-w-[760px] mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold text-ink">{title}</h1>
      {/* 日付は1つずつまとめて、入りきらないときは2つ目の日付から次の行に送る（行の途中で日付を切らない。
          文字 200% のスマホで日付1つが幅より長いときだけ、その中で折り返す） */}
      <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-ink-muted">
        <span>制定日：{enactedOn}</span>
        {revisedOn && revisedOn !== enactedOn && <span>最終改定日：{revisedOn}</span>}
      </p>
      <div
        className={[
          'mt-6 space-y-4 text-[0.9375rem] leading-relaxed',
          '[&_h2]:mt-10 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-ink',
          '[&_h3]:mt-6 [&_h3]:font-bold [&_h3]:text-ink',
          '[&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:space-y-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-1',
          '[&_ol_ol]:list-[lower-roman] [&_ol_ol]:mt-2',
          '[&_a]:text-primary [&_a]:underline [&_a]:[overflow-wrap:anywhere]',
          '[&_table]:w-full [&_table]:text-sm [&_th]:text-left [&_th]:align-top [&_td]:align-top',
          '[&_th]:border [&_td]:border [&_th]:border-sand-200 [&_td]:border-sand-200 [&_th]:p-2 [&_td]:p-2 [&_th]:bg-surface-container-low',
        ].join(' ')}
      >
        {children}
      </div>
    </main>
    <footer className="border-t border-sand-200 bg-white">
      <div className="max-w-[760px] mx-auto px-4 py-4">
        <LegalLinks />
        <p className="text-xs text-ink-muted">{AFFILIATE_DISCLOSURE}</p>
      </div>
    </footer>
  </div>
);

/** 表は狭い画面では横にスクロールさせる（ページ全体は横にはみ出さない） */
export const LegalTable: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  // 横にスクロールする部分はキーボードでもスクロールできるよう、フォーカスできる領域にする
  <div
    role="region"
    aria-label="表（横にスクロールできます）"
    tabIndex={0}
    className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-primary"
  >
    <table className="min-w-[880px]">{children}</table>
  </div>
);

/** 外部のページへのリンク（新しいタブで開く） */
export const ExternalLink: React.FC<{ href: string; children?: React.ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children ?? href}
  </a>
);

/**
 * 規約のページへのリンク。openInNewTab なら新しいタブで開く（トップ画面から：同じタブで移ると、保存していない
 * リストと「どうなった？」のメモが、閉じる前の確認なしに消える。アプリの中の移動では beforeunload が起きない）。
 * 規約のページどうしは同じタブで移る
 */
const DocLink: React.FC<{ href: string; openInNewTab: boolean; children: React.ReactNode }> = ({ href, openInNewTab, children }) => {
  const className = 'inline-flex min-h-11 items-center hover:underline';
  return openInNewTab ? (
    <a href={href} target="_blank" rel="noopener" className={className}>
      {children}
      <span className="sr-only">（新しいタブで開く）</span>
    </a>
  ) : (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
};

/**
 * トップ画面と規約のページの下に出す、規約へのリンク（電気通信事業法の外部送信規律：1回の操作で届く位置）と、
 * 不具合の報告（メールを開く。本文はひな形だけ。アドレスはブラウザで組み立てる：ContactEmail.tsx）と、公式の SNS
 * （ただのリンク。押すまで何も読み込まない・送らない）
 */
export const LegalLinks: React.FC<{ className?: string; openInNewTab?: boolean }> = ({ className = '', openInNewTab = false }) => (
  <nav aria-label="規約・お問い合わせ・公式SNS" className={`flex flex-wrap gap-x-4 text-xs text-ink-muted ${className}`}>
    <DocLink href="/terms" openInNewTab={openInNewTab}>
      利用規約
    </DocLink>
    <DocLink href="/privacy" openInNewTab={openInNewTab}>
      プライバシーポリシー（外部送信について）
    </DocLink>
    <BugReportLink className="inline-flex min-h-11 items-center hover:underline" />
    <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
      Instagram
      <span className="sr-only">（新しいタブで開く）</span>
    </a>
    <a href={THREADS_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
      Threads
      <span className="sr-only">（新しいタブで開く）</span>
    </a>
  </nav>
);
