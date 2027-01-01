import React from 'react';
import { card, textLink } from '@/components/ui/design';
import { HOME_FAQ } from '@/lib/home-faq';

/**
 * トップ画面の、最初の案内の下に出す説明（比べ方・成分図鑑・よくある質問）。サーバーで描くので、検索エンジンと AI も読める。
 * 会話が始まったら出さない（MessageList）。リンクは新しいタブで開く：同じタブで移ると、保存していないリストが
 * 閉じる前の確認なしに消える（LegalPage.tsx の DocLink と同じ）
 */
export const HomeOverview: React.FC = () => (
  <section aria-labelledby="overview-heading" className={`${card} max-w-[720px] mx-auto p-4 sm:p-5 text-sm leading-relaxed text-ink`}>
    <h2 id="overview-heading" className="text-base font-bold">
      全成分を比べて、原因の候補を絞り込む
    </h2>
    <p className="mt-2">
      コスメ探偵は、化粧品の全成分表示の「違い」に注目するツールです。肌荒れしたコスメに入っていて、問題なく使えているコスメには入っていない成分を取り出し、刺激やアレルギーの報告をもとにした目安の順に並べます。
    </p>
    <ol className="mt-2 list-decimal space-y-1 pl-5">
      <li>肌荒れしたコスメを登録する</li>
      <li>問題なく使えているコスメを登録する</li>
      <li>2つを比べて、原因になりうる成分の候補を確認する</li>
    </ol>
    <ul className="mt-2">
      <li>
        <OverviewLink href="/ingredients">化粧品成分図鑑（刺激の目安と出典）</OverviewLink>
      </li>
      <li>
        <OverviewLink href="/about">コスメ探偵について（比べ方と運営者）</OverviewLink>
      </li>
    </ul>

    <h2 className="mt-3 text-base font-bold">よくある質問</h2>
    <div className="mt-1 divide-y divide-sand-200">
      {HOME_FAQ.map(({ question, answer }) => (
        <details key={question}>
          <summary className="min-h-12 cursor-pointer py-3 font-semibold">{question}</summary>
          <p className="pb-3">{answer}</p>
        </details>
      ))}
    </div>
  </section>
);

const OverviewLink: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener" className={`min-h-11 inline-flex items-center ${textLink}`}>
    {children}
    <span className="sr-only">（新しいタブで開く）</span>
  </a>
);
