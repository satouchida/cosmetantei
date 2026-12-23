import { createBrowserStore, flushPendingWrites } from './client/browser-store';
import { LEGAL_VERSION } from './site';

/**
 * 利用規約・プライバシーポリシー（Cookie の使用を含む）への同意。サーバーに頼む操作・販売ページ（PR）のリンク・リストの読み込みを
 * 初めて使うときの確認画面（src/components/legal/useConsentGate.tsx）で同意してもらう。トップ画面を見ることと、通信しない
 * サンプルの比較は、同意の前でも使える。
 * この端末のブラウザ（localStorage）に、同意した規約の版だけを保存する。規約を変えて版を上げたら、もう一度確認する。
 * 同意する前は API を呼ばず、Turnstile も読み込まず、セッションの Cookie も発行しない（src/lib/client/api-fetch.ts）。
 * localStorage にも書き込まない（使えるコスメ等はメモリの値で動き、同意したときに保存する。src/lib/client/browser-store.ts）。
 * ほかのタブでサイトデータを消したときは、同意していない状態に戻る（src/lib/client/browser-store.ts）
 */

export const CONSENT_VERSION = LEGAL_VERSION;
export const CONSENT_STORAGE_KEY = 'cosmetantei:consent:v1';

const store = createBrowserStore<boolean>({
  key: CONSENT_STORAGE_KEY,
  parse: (raw) => raw === CONSENT_VERSION,
  serialize: (agreed) => (agreed ? CONSENT_VERSION : ''),
});

export const subscribeConsent = store.subscribe;
export const hasConsented = store.getSnapshot;

/** サーバーでの描画では「まだ分からない」（同意はブラウザにしか無い） */
export function getConsentServerSnapshot(): boolean | null {
  return null;
}

/** 同意を保存し、同意の前に変えて保存を待っていた値（使えるコスメ等）を保存する */
export function giveConsent(): void {
  store.set(true);
  flushPendingWrites();
}

/** テスト用：保存先を読み直す状態に戻す */
export const resetConsentForTests = store.resetForTests;
