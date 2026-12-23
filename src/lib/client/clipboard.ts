/**
 * 文字をクリップボードへコピーする。できたら true。
 * アプリ内ブラウザ・許可されていないとき・HTTP のページでは書き込めない（false）。そのときは、選んでコピーできる欄を出す
 * （ManualCopyField）
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
