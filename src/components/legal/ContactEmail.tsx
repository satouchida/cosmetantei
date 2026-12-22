'use client';

import React, { useRef, useState, useSyncExternalStore } from 'react';
import { Check, Copy } from 'lucide-react';
import { bugReportMailto, contactEmail, CONTACT_EMAIL_TEXT } from '@/lib/site';

/**
 * 連絡先のメールアドレスの表示とリンク。収集ボット対策として、サーバーで作る HTML にはアドレスも mailto: も書かず、
 * ブラウザで描画した後に組み立てる（src/lib/site.ts）。JavaScript が無いときは＠を書かない形のまま
 */

const noSubscribe = () => () => {};
/** ブラウザで描画した後なら true（サーバーでの描画と、それに合わせる最初の描画では false） */
function useInBrowser(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  );
}

/** 規約・ポリシーの「お問い合わせ窓口」のアドレス */
export const ContactEmail: React.FC = () => {
  const inBrowser = useInBrowser();
  if (!inBrowser) return <span>{CONTACT_EMAIL_TEXT}</span>;
  const email = contactEmail();
  return <a href={`mailto:${email}`}>{email}</a>;
};

/** 「不具合を報告」：メールを開く。組み立てる前は、利用規約のお問い合わせ窓口へのリンク。ハイドレーション後はコピー・表示も用意 */
export const BugReportLink: React.FC<{ className?: string }> = ({ className }) => {
  const inBrowser = useInBrowser();
  const [revealed, setRevealed] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const inputRef = useRef<HTMLInputElement | null>(null);

  if (!inBrowser) {
    return (
      <a href={inBrowser ? bugReportMailto() : '/terms#contact'} className={className}>
        不具合を報告（メール）
      </a>
    );
  }

  const email = contactEmail();

  const handleCopy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(email);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
      setRevealed(true);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <a href={inBrowser ? bugReportMailto() : '/terms#contact'} className={className}>
        不具合を報告（メール）
      </a>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="inline-flex min-h-11 items-center gap-1 hover:underline text-ink-muted"
      >
        {copyState === 'copied' ? (
          <>
            <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden />
            <span>アドレスをコピーしました</span>
          </>
        ) : (
          <>
            <Copy className="w-3.5 h-3.5" aria-hidden />
            <span>アドレスをコピー</span>
          </>
        )}
      </button>
      <button
        type="button"
        onClick={() => setRevealed((prev) => !prev)}
        aria-expanded={revealed}
        className="inline-flex min-h-11 items-center hover:underline text-ink-muted"
      >
        {revealed ? 'アドレスを隠す' : 'アドレスを表示'}
      </button>
      {revealed && (
        <input
          ref={inputRef}
          type="text"
          readOnly
          size={email.length + 1}
          value={email}
          aria-label="不具合報告用メールアドレス"
          onFocus={(e) => e.currentTarget.select()}
          onClick={(e) => e.currentTarget.select()}
          className="px-2 py-1 rounded-md border border-sand-300 bg-white text-xs text-ink font-mono select-all max-w-full"
        />
      )}
      <span role="status" className="sr-only">
        {copyState === 'copied'
          ? '不具合報告用のメールアドレスをコピーしました'
          : copyState === 'failed'
            ? '自動コピーできませんでした。表示されたメールアドレスを選択してコピーしてください。'
            : ''}
      </span>
    </span>
  );
};
