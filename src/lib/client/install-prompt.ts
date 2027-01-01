import { createBrowserStore } from './browser-store';
import { currentUserAgent, inAppBrowserOf, isStandaloneDisplay } from './in-app-browser';
import { hasConsented } from '../consent';
import { isSampleProduct } from '../sample-routine';
import type { ChatMessage } from '../types';

/**
 * ホーム画面への追加の案内（InstallBanner.tsx）。比較の結果が出た・コスメを登録したあとにだけ出す。
 * - Chrome・Edge など：beforeinstallprompt をとっておき、ボタンを押したときにブラウザの確認画面を出す
 * - iPhone・iPad の Safari：その仕組みが無いので、共有メニューからの追加のしかたを書く
 * 「閉じる」を選んだことだけを localStorage に保存する（同意の前はメモリだけ。browser-store.ts の canPersist）
 */

/** TypeScript の DOM の型には無い（Chromium だけのイベント） */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallMethod = 'prompt' | 'ios-safari';

export const INSTALL_BANNER_STORAGE_KEY = 'cosmetantei:install-banner:v1';

const dismissal = createBrowserStore<boolean>({
  key: INSTALL_BANNER_STORAGE_KEY,
  canPersist: hasConsented,
  parse: (raw) => raw === 'off',
  serialize: (off) => (off ? 'off' : ''),
});

export const subscribeInstallBannerOff = dismissal.subscribe;
export const isInstallBannerOff = dismissal.getSnapshot;
/** サーバーでの描画では「出さない」（ブラウザで読むまで出さない） */
export const getInstallBannerOffServerSnapshot = (): boolean => true;
export const turnOffInstallBanner = (): void => dismissal.set(true);

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function setDeferred(event: BeforeInstallPromptEvent | null): void {
  deferred = event;
  for (const listener of listeners) listener();
}

/** ブラウザの知らせを待つ。ページを開いてすぐ届くことがあるので、描画を待たずに、このファイルを読んだときに始める */
export function captureInstallPrompt(target: EventTarget): void {
  target.addEventListener('beforeinstallprompt', (event) => {
    // ブラウザが自分で出す案内を止め、比較・登録のあとまで待つ
    event.preventDefault();
    setDeferred(event as BeforeInstallPromptEvent);
  });
  target.addEventListener('appinstalled', () => setDeferred(null));
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') captureInstallPrompt(window);

export function subscribeInstallMethod(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** iPhone・iPad の Safari か（iOS の Chrome などは追加のしかたが違い、アプリ内ブラウザでは追加できない） */
export function isIosSafari(userAgent: string, maxTouchPoints: number): boolean {
  // iPad の Safari は Mac と同じ User-Agent なので、タッチできるかで見分ける（タッチできる Mac は無い）
  const isIos = /\b(iPhone|iPad|iPod)\b/.test(userAgent) || (/\bMacintosh\b/.test(userAgent) && maxTouchPoints > 1);
  if (!isIos || inAppBrowserOf(userAgent)) return false;
  return /\bVersion\/[\d.]+.*\bSafari\//.test(userAgent) && !/\b(CriOS|FxiOS|EdgiOS|OPiOS|OPT|GSA|DuckDuckGo|YJApp\S*)\b/.test(userAgent);
}

/** このブラウザでの追加のしかた（追加できない・もうホーム画面から開いているなら null） */
export function installMethod(): InstallMethod | null {
  if (isStandaloneDisplay()) return null;
  if (deferred) return 'prompt';
  return isIosSafari(currentUserAgent(), navigator.maxTouchPoints ?? 0) ? 'ios-safari' : null;
}

/**
 * 利用者が自分のコスメを比べた結果が出たか。サンプルの比較は数えない。sample の印は「サンプルで比較を試す」の吹き出しだけなので、
 * リストに入れたサンプルをボタンで比べた結果は、比べた製品で見分ける（useRoutineTransfer.ts の画像での保存と同じ）
 */
export function hasComparedOwnProducts(messages: readonly Pick<ChatMessage, 'sample' | 'differentialAnalysis'>[]): boolean {
  return messages.some((m) => !m.sample && m.differentialAnalysis && !m.differentialAnalysis.badProducts.some(isSampleProduct));
}

/** ブラウザの確認画面を出す（ボタンを押したときだけ）。1つの知らせで出せるのは1回だけ。断ったら、もう案内しない */
export async function promptInstall(): Promise<void> {
  const event = deferred;
  if (!event) return;
  // 先に外す：続けて2回押しても、2つ目の確認画面を頼まない（案内もここで消える）
  setDeferred(null);
  try {
    await event.prompt();
    if ((await event.userChoice).outcome === 'dismissed') turnOffInstallBanner();
  } catch {
    // 出せなかったときは、案内を消すだけ（次に開いたときに、ブラウザがまた知らせる）
  }
}

/** テスト用：最初の状態に戻す */
export function resetInstallPromptForTests(): void {
  deferred = null;
  dismissal.resetForTests();
}
