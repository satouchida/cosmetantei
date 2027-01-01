import 'server-only';
/**
 * 公開中のサイトの成分の見直しの記録（確かめた名前と指摘）と、その設定。毎日の見直し（ingredient-audit-daily.ts）と、
 * 製品を調べたときの見直し（ingredient-lookup-check.ts）が同じ記録を使う（一方が確かめた名前を、もう一方は聞かない）
 */
import { Finding } from '../ingredient-finding';
import { AUDIT_VERSION } from './ingredient-audit';

export const STATE_KEY = `ingredient-audit:v${AUDIT_VERSION}`;
export const STATE_TTL_SECONDS = 180 * 24 * 60 * 60;
export const MAX_FINDINGS = 300;

/** 毎日の見直しに設定できる1日の数の上限（1回の要求の上限 SPEND_PER_REQUEST_USD と、60 秒までに始める決まりに収まる数） */
export const MAX_AUDIT_PER_DAY = 100;
/** 調べたときの見直しに設定できる1日の数の上限（書き間違いで予算を使い切らない） */
export const MAX_LOOKUP_CHECKS_PER_DAY = 500;

export interface AuditState {
  /** 確かめた名前 → [評価の指紋, 確かめた日（UTC）] */
  names: Record<string, [string, string]>;
  findings: Finding[];
}

export function toState(raw: unknown): AuditState {
  const v = raw as Partial<AuditState> | null;
  return {
    names: v?.names && typeof v.names === 'object' ? v.names : {},
    findings: Array.isArray(v?.findings) ? v.findings : [],
  };
}

function perDay(raw: string | undefined, max: number): number {
  const text = (raw || '').trim();
  return /^\d{1,4}$/.test(text) ? Math.min(Number(text), max) : 0;
}

export const auditPerDay = (): number => perDay(process.env.INGREDIENT_AUDIT_PER_DAY, MAX_AUDIT_PER_DAY);
export const lookupChecksPerDay = (): number => perDay(process.env.INGREDIENT_LOOKUP_CHECKS_PER_DAY, MAX_LOOKUP_CHECKS_PER_DAY);
