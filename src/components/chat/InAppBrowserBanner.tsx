'use client';

import React, { useState } from 'react';
import { Copy, ExternalLink, Image as ImageIcon, X } from 'lucide-react';
import type { Product } from '@/lib/types';
import type { UsableEntry } from '@/lib/usable-products';
import {
  countPersistableProducts,
  createHandoffLink,
  dismissBannerInSession,
  type InAppBrowserInfo,
  isBannerDismissedInSession,
  useInAppBrowser,
} from '@/lib/client/in-app-browser';

interface InAppBrowserBannerProps {
  badProducts: Product[];
  usable: UsableEntry[];
  listsKey: string;
  onExportImage: () => void;
  /** モーダルの引き出しが開いているときは操作不可にする */
  inert?: boolean;
  /** ギャラリーやテスト用の上書き */
  browserInfoOverride?: InAppBrowserInfo | null;
}

type HandoffFeedback =
  | { listsKey: string; kind: 'copied'; url: string }
  | { listsKey: string; kind: 'manual'; url: string }
  | { listsKey: string; kind: 'oversized' }
  | { listsKey: string; kind: 'error' };

/**
 * Instagram・Threads・LINE などのアプリ内ブラウザで開いたとき、Safari・Chrome への引き継ぎを案内するバナー。
 * 閉じる状態は sessionStorage とコンポーネント state のみ（localStorage には書かない）。
 */
export const InAppBrowserBanner: React.FC<InAppBrowserBannerProps> = ({
  badProducts,
  usable,
  listsKey,
  onExportImage,
  inert = false,
  browserInfoOverride,
}) => {
  const detected = useInAppBrowser();
  const info = browserInfoOverride !== undefined ? browserInfoOverride : detected;
  const [dismissed, setDismissed] = useState<boolean>(() => (browserInfoOverride ? false : isBannerDismissedInSession()));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<HandoffFeedback | null>(null);

  if (!info || dismissed) return null;

  const persistableCount = countPersistableProducts({ badProducts, usable });
  const activeFeedback = feedback?.listsKey === listsKey ? feedback : null;
  const browserName = info.kind === 'webview' ? 'アプリ内ブラウザ' : `${info.label}のアプリ内ブラウザ`;

  const handleDismiss = () => {
    setDismissed(true);
    if (!browserInfoOverride) dismissBannerInSession();
  };

  const handleTransfer = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await createHandoffLink({ badProducts, usable });
      if (res.kind === 'empty') {
        setFeedback(null);
        return;
      }
      if (res.kind === 'oversized') {
        setFeedback({ listsKey, kind: 'oversized' });
        return;
      }
      try {
        if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(res.url);
        setFeedback({ listsKey, kind: 'copied', url: res.url });
      } catch {
        setFeedback({ listsKey, kind: 'manual', url: res.url });
      }
    } catch {
      setFeedback({ listsKey, kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      inert={inert}
      aria-label="アプリ内ブラウザの案内"
      className="shrink-0 bg-amber-50 border-b border-amber-200 text-amber-950 px-3 py-1.5 sm:px-4"
    >
      <div className="max-w-[960px] mx-auto space-y-1.5">
        <div className="flex items-center gap-2">
          <ExternalLink className="w-4 h-4 shrink-0 text-amber-700" aria-hidden />
          <p className="flex-1 min-w-0 text-xs leading-snug break-words">
            <span className="font-semibold">{browserName}</span>では閉じると比較リストが消えることがあります。
            {persistableCount === 0 && ` ${info.openExternalHint}`}
          </p>

          {persistableCount > 0 && (
            <button
              type="button"
              onClick={() => void handleTransfer()}
              disabled={busy}
              className="shrink-0 min-h-11 px-2.5 rounded-lg bg-white border border-amber-300 text-amber-950 hover:bg-amber-100 active:bg-amber-200 text-xs font-semibold inline-flex items-center gap-1 transition-colors disabled:opacity-60"
            >
              <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden />
              <span>引き継ぎ<wbr />リンク</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="アプリ内ブラウザの案内を閉じる"
            className="shrink-0 -mr-1 min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-amber-900 hover:bg-amber-100 active:bg-amber-200 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>

        <div role="status" className="text-xs leading-snug">
          {activeFeedback?.kind === 'copied' && (
            <p className="text-amber-900">
              引き継ぎリンクをコピーしました。SafariやChromeのアドレス欄に貼り付けて開くと、比較リストを引き継げます。
            </p>
          )}

          {activeFeedback?.kind === 'manual' && (
            <div className="space-y-1 pt-0.5">
              <p className="text-amber-900">
                自動コピーできませんでした。下のURLを選択してコピーし、SafariやChromeで開いてください。
              </p>
              <input
                type="text"
                readOnly
                value={activeFeedback.url}
                aria-label="比較リスト引き継ぎ用URL"
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-xs text-ink font-mono select-all"
              />
            </div>
          )}

          {activeFeedback?.kind === 'oversized' && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <p className="flex-1 min-w-0 text-amber-900">
                登録数が多くリンクに入りきりません。画像で保存して、SafariやChromeで読み込んでください。
              </p>
              <button
                type="button"
                onClick={onExportImage}
                className="shrink-0 min-h-11 px-3 rounded-lg bg-white border border-amber-300 text-amber-950 hover:bg-amber-100 active:bg-amber-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <ImageIcon className="w-3.5 h-3.5 shrink-0" aria-hidden />
                <span>画像で保存する</span>
              </button>
            </div>
          )}

          {activeFeedback?.kind === 'error' && (
            <p className="text-amber-900">
              リンクを作れませんでした。{info.openExternalHint}
            </p>
          )}
        </div>
      </div>
    </aside>
  );
};
