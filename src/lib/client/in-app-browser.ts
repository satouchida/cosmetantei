/**
 * アプリ内ブラウザ（Instagram・Threads・LINE・Facebook のアプリの中で開いたページ、ほかのアプリの WebView）の見分け。
 * アプリ内ブラウザでは、閉じる前の確認（beforeunload）が出ず、localStorage も Safari・Chrome とは別になる。
 * User-Agent での見分けは目安：当たらなくても、保存・コピーの代わりの手段はどのブラウザでも出す
 */

export type InAppBrowser = 'instagram' | 'threads' | 'line' | 'facebook' | 'webview';

/** User-Agent から、アプリ内ブラウザの種類（普通のブラウザなら null） */
export function inAppBrowserOf(userAgent: string): InAppBrowser | null {
  // Threads のアプリは「Barcelona」（Instagram の語を含むことがあるので先に見る）
  if (/\bBarcelona\b/.test(userAgent)) return 'threads';
  if (/\bInstagram\b/.test(userAgent)) return 'instagram';
  if (/\bLine\//.test(userAgent)) return 'line';
  if (/\bFB(AN|AV)\//.test(userAgent)) return 'facebook';
  // Android の WebView（「; wv)」）
  if (/\bAndroid\b/.test(userAgent) && /;\s*wv\)/.test(userAgent)) return 'webview';
  // iPhone・iPad の WebView（WKWebView）には「Safari/」が無い。Safari・iOS の Chrome（CriOS）・Firefox（FxiOS）にはある
  if (/\b(iPhone|iPad|iPod)\b/.test(userAgent) && /AppleWebKit\//.test(userAgent) && !/\bSafari\//.test(userAgent)) {
    return 'webview';
  }
  return null;
}

/** 移す先のブラウザの名前（iPhone・iPad は Safari、Android は Chrome） */
export function externalBrowserName(userAgent: string): string {
  if (/\bAndroid\b/.test(userAgent)) return 'Chrome';
  if (/\b(iPhone|iPad|iPod)\b/.test(userAgent)) return 'Safari';
  return 'ブラウザ';
}

/**
 * ホーム画面に追加して開いたとき（standalone）。iPhone ではこのときの User-Agent にも「Safari/」が無いので、
 * WebView と見分けるのに使う（サーバーでの描画では false）
 */
export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  return typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
}

/** このブラウザがアプリ内ブラウザか。ホーム画面に追加したアプリ（standalone）は、User-Agent が WebView に似ていても違う */
export function inAppBrowserNow(): InAppBrowser | null {
  const app = inAppBrowserOf(currentUserAgent());
  return app === 'webview' && isStandaloneDisplay() ? null : app;
}

/** このブラウザの User-Agent（サーバーでの描画では空。例外を出さない） */
export function currentUserAgent(): string {
  return typeof navigator === 'undefined' ? '' : (navigator.userAgent ?? '');
}

/**
 * LINE のアプリ内ブラウザで開いたページを、端末の標準のブラウザで開き直すアドレス（LINE が openExternalBrowser=1 を見て、
 * 外のブラウザで開く）。# の後ろ（リストのデータ）はそのまま：サーバーへは送られない
 */
export function withLineExternalBrowser(url: string): string {
  const u = new URL(url);
  u.searchParams.set('openExternalBrowser', '1');
  return u.toString();
}
