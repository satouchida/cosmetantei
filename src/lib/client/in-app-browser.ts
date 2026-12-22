import { useSyncExternalStore } from 'react';
import { encodeShareLink, RoutineSnapshot } from '@/lib/routine-share';
import { isPersistable } from '@/lib/usable-products';

/**
 * アプリ内ブラウザ（Instagram・Threads・LINE・Facebook・iOS/Android の組み込み WebView）の判定と、
 * 外部ブラウザ（Safari・Chrome）へ比較リストを引き継ぐための補助。
 *
 * - サーバー描画（SSR）でも例外を投げない（navigator が無ければ null）
 * - User-Agent 判定はベストエフォート。一致しない環境でも、書き出し・コピーのフォールバックは動く
 * - 閉じる状態は sessionStorage にだけ保持し、新しい localStorage キーは作らない
 */

export type InAppBrowserKind = 'instagram' | 'threads' | 'line' | 'facebook' | 'webview';

export interface InAppBrowserInfo {
  kind: InAppBrowserKind;
  /** 画面に出す短い名前（例：「Instagram」「Threads」「LINE」「Facebook」「アプリ内ブラウザ」） */
  label: string;
  /** 外部ブラウザで開く手順の案内 */
  openExternalHint: string;
}

export const IN_APP_BANNER_DISMISSED_KEY = 'cosmetantei:in-app-banner-dismissed:v1';

function externalHintFor(ua: string): string {
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'メニュー（…）や共有から「Safariで開く」を選んでください。';
  }
  if (/Android/i.test(ua)) {
    return '右上のメニュー（︙）から「Chromeで開く」または「外部ブラウザで開く」を選んでください。';
  }
  return 'メニューからSafariやChromeなどのブラウザで開いてください。';
}

/** User-Agent からアプリ内ブラウザを判定する（SSR では null） */
export function detectInAppBrowser(userAgent?: string): InAppBrowserInfo | null {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (!ua) return null;

  let kind: InAppBrowserKind | null = null;
  let label = 'アプリ内ブラウザ';

  if (/\bBarcelona\b/i.test(ua)) {
    kind = 'threads';
    label = 'Threads';
  } else if (/\bInstagram\b/i.test(ua)) {
    kind = 'instagram';
    label = 'Instagram';
  } else if (/\bLine\//i.test(ua)) {
    kind = 'line';
    label = 'LINE';
  } else if (/\b(FBAN|FBAV)\b/i.test(ua)) {
    kind = 'facebook';
    label = 'Facebook';
  } else if (/Android/i.test(ua) && (/;\s*wv\)/i.test(ua) || /\bVersion\/\d+\.\d+\b/i.test(ua))) {
    kind = 'webview';
  } else if (
    /(iPhone|iPad|iPod)/i.test(ua) &&
    /AppleWebKit/i.test(ua) &&
    !/Safari\//i.test(ua) &&
    !/(CriOS|FxiOS|EdgiOS|OPiOS)/i.test(ua)
  ) {
    kind = 'webview';
  }

  if (!kind) return null;
  return { kind, label, openExternalHint: externalHintFor(ua) };
}

/** アプリ内ブラウザかどうか（SSR では false） */
export function isInAppBrowser(userAgent?: string): boolean {
  return detectInAppBrowser(userAgent) !== null;
}

const noSubscribe = () => () => {};
let cachedUa: string | null = null;
let cachedInfo: InAppBrowserInfo | null = null;

function getClientInAppBrowser(): InAppBrowserInfo | null {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (ua === cachedUa) return cachedInfo;
  cachedUa = ua;
  cachedInfo = detectInAppBrowser(ua);
  return cachedInfo;
}

/** React コンポーネント用：ハイドレーション後にアプリ内ブラウザ情報を返す（SSR では null） */
export function useInAppBrowser(): InAppBrowserInfo | null {
  return useSyncExternalStore(noSubscribe, getClientInAppBrowser, () => null);
}

/** 保存・引き継ぎできる製品（入力した成分表示・お店の商品説明・サンプルを除く）だけを残す */
export function persistableSnapshot(snapshot: RoutineSnapshot): RoutineSnapshot {
  return {
    badProducts: snapshot.badProducts.filter(isPersistable),
    usable: snapshot.usable.filter((e) => !e.sessionOnly && isPersistable(e.product)),
  };
}

export function countPersistableProducts(snapshot: RoutineSnapshot): number {
  const filtered = persistableSnapshot(snapshot);
  return filtered.badProducts.length + filtered.usable.length;
}

export type HandoffLinkResult =
  | { kind: 'empty' }
  | { kind: 'link'; url: string }
  | { kind: 'oversized' };

/** 比較リストを外部ブラウザへ引き継ぐための #r=... リンクを作る（空・上限超過を区別） */
export async function createHandoffLink(snapshot: RoutineSnapshot): Promise<HandoffLinkResult> {
  const filtered = persistableSnapshot(snapshot);
  if (filtered.badProducts.length + filtered.usable.length === 0) {
    return { kind: 'empty' };
  }
  const url = await encodeShareLink(filtered);
  return url ? { kind: 'link', url } : { kind: 'oversized' };
}

/** バナーを閉じた状態（このタブの sessionStorage だけ。localStorage は使わない） */
export function isBannerDismissedInSession(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(IN_APP_BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissBannerInSession(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(IN_APP_BANNER_DISMISSED_KEY, '1');
    }
  } catch {
    // sessionStorage が使えない環境では、この画面の state だけで閉じる
  }
}
