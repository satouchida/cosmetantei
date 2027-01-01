'use client';

import React, { useSyncExternalStore } from 'react';
import { Smartphone } from 'lucide-react';
import { currentUserAgent } from '@/lib/client/in-app-browser';
import {
  getInstallBannerOffServerSnapshot,
  installMethod,
  type InstallMethod,
  isInstallBannerOff,
  promptInstall,
  subscribeInstallBannerOff,
  subscribeInstallMethod,
  turnOffInstallBanner,
} from '@/lib/client/install-prompt';

interface InstallBannerProps {
  /** 比較の結果が出た・コスメを登録した（それまでは出さない） */
  reached: boolean;
  /** 閉じたあとのフォーカスの戻り先 */
  onClosed?: () => void;
  inert?: boolean;
  /** 見本の画面（/dev/gallery）で、追加できないブラウザでも出す */
  forceMethod?: InstallMethod;
}

/** ホーム画面への追加の案内。上のバーの下の小さな帯（会話を隠さない）。出す条件は src/lib/client/install-prompt.ts */
export const InstallBanner: React.FC<InstallBannerProps> = ({ reached, onClosed, inert, forceMethod }) => {
  const detected = useSyncExternalStore(subscribeInstallMethod, installMethod, () => null);
  const off = useSyncExternalStore(subscribeInstallBannerOff, isInstallBannerOff, getInstallBannerOffServerSnapshot);
  const method = forceMethod ?? detected;
  if (!reached || !method || (off && !forceMethod)) return null;

  const isPhone = method === 'ios-safari' || /\bAndroid\b/.test(currentUserAgent());

  return (
    <section
      aria-label="ホーム画面への追加の案内"
      inert={inert}
      className="shrink-0 border-b border-emerald-200 bg-tint-safe text-emerald-950 px-3 sm:px-4 text-sm"
    >
      <div className="flex flex-wrap items-center gap-x-1">
        <p className="flex-1 min-w-[min(100%,12rem)] py-1.5 leading-snug">
          <Smartphone className="inline w-4 h-4 mr-1 align-[-0.15em]" aria-hidden />
          {isPhone ? 'ホーム画面に追加すると、お店でもすぐ開けます。' : 'アプリとして追加すると、次からすぐ開けます。'}
        </p>
        <div className="ml-auto flex items-center gap-1">
          {method === 'prompt' && (
            <button
              type="button"
              onClick={() => void promptInstall().then(onClosed)}
              className="min-h-11 px-2 rounded-lg font-semibold text-sage-800 underline underline-offset-2 hover:bg-emerald-100"
            >
              追加する
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              turnOffInstallBanner();
              onClosed?.();
            }}
            className="min-h-11 px-2 rounded-lg text-emerald-900 hover:bg-emerald-100"
          >
            閉じる
          </button>
        </div>
      </div>
      {method === 'ios-safari' && (
        <div className="pb-2 leading-snug">
          <ol className="list-decimal pl-5">
            <li>共有ボタン（無いときは「…」の中の「共有」）を押す</li>
            <li>「ホーム画面に追加」を選ぶ</li>
          </ol>
          <p className="mt-1 text-xs">いまのリストは、ホーム画面から開いたときに引き継がれないことがあります。</p>
        </div>
      )}
    </section>
  );
};
