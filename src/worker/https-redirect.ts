/**
 * Cloudflare のネットワークを通ったリクエストに必ず付くヘッダー。手元の wrangler dev・pnpm preview には付かない
 * （手元では request.url が wrangler.toml の routes のホスト（http://cosmetantei.app）に置き換わるため、
 * ホスト名では手元かどうかを見分けられず、転送すると自分自身への転送を繰り返す）
 */
const CLOUDFLARE_EDGE_HEADER = 'cf-ray';

/**
 * 本番ホストへの http リクエストを https へ 308 Permanent Redirect で転送する。
 * - 308 を使うことで、GET 以外のメソッド・本文を保ったまま転送する
 * - http://www.cosmetantei.app は1回の転送で https://cosmetantei.app にまとめる（二重リダイレクトを避ける）
 * - https のリクエストと、Cloudflare を通っていない手元のリクエストはそのまま通す（null を返す）
 */
export function redirectHttpToHttps(request: Request): Response | null {
  if (!request.headers.has(CLOUDFLARE_EDGE_HEADER)) return null;

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:') return null;

  url.protocol = 'https:';
  // Cloudflare は 8080 などでも http を受けるが、そのポートでは https を受けない
  url.port = '';
  if (url.hostname === 'www.cosmetantei.app') {
    url.hostname = 'cosmetantei.app';
  }
  return Response.redirect(url.toString(), 308);
}
