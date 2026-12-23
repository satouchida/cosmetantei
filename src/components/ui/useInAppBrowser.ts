'use client';

import { useSyncExternalStore } from 'react';
import { currentUserAgent, externalBrowserName, inAppBrowserNow, type InAppBrowser } from '@/lib/client/in-app-browser';

const noSubscribe = () => () => {};

/** アプリ内ブラウザの種類（普通のブラウザ・サーバーでの描画とそれに合わせる最初の描画では null） */
export function useInAppBrowser(): InAppBrowser | null {
  return useSyncExternalStore(noSubscribe, inAppBrowserNow, () => null);
}


/** 移す先のブラウザの名前（Safari・Chrome。サーバーでの描画では「ブラウザ」） */
export function useExternalBrowserName(): string {
  return useSyncExternalStore(
    noSubscribe,
    () => externalBrowserName(currentUserAgent()),
    () => 'ブラウザ'
  );
}
