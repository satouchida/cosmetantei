import 'server-only';
import { getClientIp, ipv4Network24 } from './rate-limit';
import { getRequestAsn } from './cloudflare';
import { HOSTING_ASNS } from './hosting-networks';
import { isOwnerRequest } from './owner';
import { checkSession, isNewSession, turnstileConfig } from './session';
import { BudgetClient, currentSpendLimit, markSessionChecked, withUsageRoute } from './usage';
import { SPEND_LIMIT_HEADER } from '@/lib/spend-limit';

/**
 * API ルートの入口（すべての /api/* が通る）。
 * - ほかのサイトのページからの呼び出しを断る。ログインの無いアプリなので、ほかのサイトに訪問者のブラウザから有料の
 *   呼び出しをさせ、訪問者ごとの IP で回数制限をすり抜けられないようにする（サーバーから直接の呼び出しは、
 *   1日あたりの利用者ごとの予算で抑える。src/lib/server/spend-cap.ts）
 *   - ブラウザが付ける Sec-Fetch-Site が same-origin・none 以外なら断る
 *   - Origin がこのサイトでなければ断る。POST の本文は application/json だけ受け付ける（ほかのサイトの JSON の
 *     送信には事前の確認（preflight）が要り、CORS のヘッダーを返さないので届かない）
 * - Turnstile を使う設定なら、確かめたセッションの Cookie が無い呼び出しを断る（src/lib/server/session.ts）。
 *   有料の呼び出しをしないルート（入力途中の商品検索・ルールだけの比較）は requireSession: false で Cookie を見ない。
 *   Cookie を断った人も使える（プライバシーポリシー第8条1項・利用規約第5条3項）。その中で有料の呼び出しをするときは、
 *   先に requirePaidSession で確かめる（確かめないままの有料の呼び出しは spend-cap.ts が断る）
 * - 呼び出した利用者（IP・IPv4 の /24・クラウドの事業者・セッション）を、その中の有料の呼び出しに付ける
 *   （利用者ごとの予算。src/lib/server/spend-cap.ts）
 */

const FORBIDDEN_REPLY = { error: 'このページからの操作だけを受け付けています。' };
const UNSUPPORTED_REPLY = { error: 'リクエストの形式が正しくありません。' };

/** ほかのサイトからの呼び出しなら、断る応答。問題なければ null */
export function crossSiteRejection(request: Request): Response | null {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return Response.json(FORBIDDEN_REPLY, { status: 403 });
  // Sec-Fetch-Site を送らない古いブラウザでも、Origin が付く呼び出しは確かめる（GET も）
  const origin = request.headers.get('origin');
  if (origin && !isSameOrigin(origin, request.url, request.headers.get('host'))) {
    return Response.json(FORBIDDEN_REPLY, { status: 403 });
  }
  if (request.method === 'POST') {
    const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return Response.json(UNSUPPORTED_REPLY, { status: 415 });
  }
  return null;
}

/**
 * Origin がこのサイトか。request.url が利用者の開いた URL と違う形で届く環境（プロキシの後ろ・開発環境の IP での
 * アクセス）もあるので、Host ヘッダー（ほかのサイトのページからは変えられない）とも比べる
 */
function isSameOrigin(origin: string, requestUrl: string, host: string | null): boolean {
  try {
    const from = new URL(origin);
    return from.origin === new URL(requestUrl).origin || (host !== null && from.host === host);
  } catch {
    return false;
  }
}

/**
 * 要求の利用者ごとの予算のキー（IP は必ず。/24 は IPv4 のとき、事業者はクラウドのとき、セッションは確かめたとき）。
 * 発行したばかりのセッションは、同じキーで小さい上限（new_session）にする。運営者のブラウザは運営者の上限（owner）だけ
 */
export async function budgetClients(request: Request, sessionId?: string, sessionIssuedAt?: number): Promise<BudgetClient[]> {
  // 運営者のブラウザは、利用者ごとの上限の代わりに運営者の上限だけ（src/lib/server/owner.ts）
  if (await isOwnerRequest(request)) return [{ kind: 'owner', key: 'owner' }];
  const ip = getClientIp(request.headers);
  const clients: BudgetClient[] = [{ kind: 'ip', key: `ip:${ip}` }];
  const network = ipv4Network24(ip);
  if (network) clients.push({ kind: 'network', key: `net:${network}` });
  const asn = await getRequestAsn();
  if (asn !== undefined && HOSTING_ASNS.has(asn)) clients.push({ kind: 'hosting', key: `asn:${asn}` });
  if (sessionId) clients.push(sessionClient(sessionId, sessionIssuedAt));
  return clients;
}

/** セッションの予算のキー（発行したばかりなら、同じキーで小さい上限の new_session） */
function sessionClient(sessionId: string, sessionIssuedAt?: number): BudgetClient {
  const kind = sessionIssuedAt !== undefined && isNewSession(sessionIssuedAt, Date.now()) ? 'new_session' : 'session';
  return { kind, key: `sess:${sessionId}` };
}

/**
 * API ルートの処理を包む（ほかのサイトからの呼び出し・確かめていないブラウザを断り、利用量・利用者ごとの予算に、
 * ルート名と利用者を付ける）。その要求の有料の呼び出しが上限で断られたら、応答に上限の種類のヘッダーを付ける
 * （画面の案内。src/lib/spend-limit.ts）
 */
export function apiRoute<A extends [Request, ...unknown[]]>(
  route: string,
  handler: (...args: A) => Promise<Response>,
  /**
   * requireSession: 確かめたセッションの Cookie を要る（既定。新しいルートは断る側から始める）。
   * false は有料の呼び出しをしないルートだけ。Cookie を読まず、Turnstile も出さない
   */
  { requireSession = true }: { requireSession?: boolean } = {}
) {
  return async (...args: A): Promise<Response> => {
    const request = args[0];
    const rejected = crossSiteRejection(request);
    if (rejected) return rejected;
    const withLimitHeader = async (...a: A) => markSpendLimit(await handler(...a));
    if (!requireSession) {
      const clients = await budgetClients(request);
      // Turnstile を使う設定なら、requirePaidSession で確かめるまで有料の呼び出しを断る（運営者のブラウザは除く）
      const sessionUnchecked = turnstileConfig().state !== 'off' && !clients.some((c) => c.kind === 'owner');
      return withUsageRoute(route, withLimitHeader, clients, { sessionUnchecked })(...args);
    }
    const session = await checkSession(request);
    if (session instanceof Response) return session;
    return withUsageRoute(route, withLimitHeader, await budgetClients(request, session.id, session.issuedAt))(...args);
  };
}

/**
 * requireSession: false のルートの中で、有料の呼び出しの前に呼ぶ。確かめたセッションがあれば null（この要求の
 * 有料の呼び出しにセッションの予算を付ける）。無ければ断る応答（401 とサイトキー。設定が足りなければ 503）
 */
export async function requirePaidSession(request: Request): Promise<Response | null> {
  const session = await checkSession(request);
  if (session instanceof Response) return session;
  markSessionChecked(session.id ? sessionClient(session.id, session.issuedAt) : undefined);
  return null;
}

/** この要求で断られた上限があれば、応答のヘッダーに付ける（要求の中で呼ぶ） */
function markSpendLimit(res: Response): Response {
  const limit = currentSpendLimit();
  if (!limit) return res;
  // fetch で受けた応答などはヘッダーを変えられないので、写しに付ける
  const headers = new Headers(res.headers);
  headers.set(SPEND_LIMIT_HEADER, limit);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export const TOO_LARGE = Symbol('too large');

/**
 * 本文を上限まで読んで JSON にする（Content-Length が無い・偽りの要求でも、上限を超えたら読むのをやめる）。
 * 大きすぎれば TOO_LARGE、JSON でなければ null
 */
export async function readJsonBody(request: Request, maxBytes: number): Promise<unknown | typeof TOO_LARGE> {
  if (Number(request.headers.get('content-length') ?? 0) > maxBytes) return TOO_LARGE;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return TOO_LARGE;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
