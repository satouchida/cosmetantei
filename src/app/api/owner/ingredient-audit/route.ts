import { crossSiteRejection } from '@/lib/server/api-route';
import { isOwnerRequest } from '@/lib/server/owner';
import { currentFindings } from '@/lib/services/ingredient-audit-daily';

/** 成分の見直しで Gemini が挙げた、まだ確かめていない指摘（運営者のブラウザだけ。有料の呼び出しはしない） */
export async function GET(request: Request): Promise<Response> {
  const rejected = crossSiteRejection(request);
  if (rejected) return rejected;
  if (!(await isOwnerRequest(request))) return Response.json({ error: '先に運営者の鍵を入力してください。' }, { status: 403 });
  return Response.json(await currentFindings(), { headers: { 'Cache-Control': 'no-store' } });
}
