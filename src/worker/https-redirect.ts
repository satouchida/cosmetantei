/**
 * ローカル開発のホスト名（http のまま通す。pnpm dev・wrangler dev・pnpm preview 用）
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * 本番ホストへの http リクエストを https へ 308 Permanent Redirect で転送する。
 * - 308 を使うことで、GET 以外のメソッド・本文を保ったまま転送する
 * - http://www.cosmetantei.app は1回の転送で https://cosmetantei.app にまとめる（二重リダイレクトを避ける）
 * - https のリクエストやローカル開発ホストはそのまま通す（null を返す）
 */
export function redirectHttpToHttps(request: Request): Response | null {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:') return null;

  const hostname = url.hostname.toLowerCase();
  if (LOCAL_HOSTS.has(hostname)) return null;

  url.protocol = 'https:';
  if (hostname === 'www.cosmetantei.app') {
    url.hostname = 'cosmetantei.app';
  }
  return Response.redirect(url.toString(), 308);
}
