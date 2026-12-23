import { hostIsDomain, lookAlikeOf } from './records';

/**
 * [source-agreement] のログ（src/lib/services/source-agreement.ts）から、お店ごとの一致率を数える
 * （docs/plans/site-trust-from-scratch.md「Plan B」）。ネットワークは使わない
 */
export interface AgreementLine {
  agreement: boolean;
  host: string;
  basis: 'trusted' | 'retailer';
}

const LINE = /\[source-agreement\]\s?(\{[^{}]*\})/g;

/** 書き出したログ（JSON の配列・1行に1件の JSON・テキスト）の中の [source-agreement] の行。同じイベントは1回だけ */
export function readAgreementLines(fileText: string): AgreementLine[] {
  const events = parseEvents(fileText);
  const seen = new Set<string>();
  const out: AgreementLine[] = [];
  for (const event of events) {
    const key = JSON.stringify(event);
    if (seen.has(key)) continue;
    seen.add(key);
    for (const s of strings(event)) {
      for (const m of s.matchAll(LINE)) {
        try {
          const o = JSON.parse(m[1]) as Partial<AgreementLine>;
          if (typeof o.agreement === 'boolean' && typeof o.host === 'string' && (o.basis === 'trusted' || o.basis === 'retailer')) {
            out.push({ agreement: o.agreement, host: o.host.toLowerCase(), basis: o.basis });
          }
        } catch {
          // 壊れた行は数えない
        }
      }
    }
  }
  return out;
}

function parseEvents(text: string): unknown[] {
  const trimmed = text.trim();
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return trimmed.split(/\r?\n/).map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return line;
      }
    });
  }
}

function strings(value: unknown, depth = 0, out: string[] = []): string[] {
  if (depth > 12) return out;
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, depth + 1, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, depth + 1, out);
  return out;
}

export interface HostRate {
  /** 一覧のお店のドメイン（SITE_RETAILERS）。一覧に無いホストはホスト名のまま */
  site: string;
  listed: boolean;
  total: number;
  agreed: number;
  rate: number;
  /** 一覧のドメインに似せたホスト（そのドメイン）。一覧に入れない */
  lookAlikeOf?: string;
  /** 一致率の基準を満たした（vetted にしてよいか、オーナーが決める） */
  meetsBar: boolean;
}

export interface Bar {
  /** 比べた回数の下限 */
  minProducts: number;
  minRate: number;
}

/**
 * 基準（50回比べて95%以上）。docs/plans/site-trust-from-scratch.md「Decisions for the owner」。ログに製品が入らないので、
 * 数えるのは比べた回数（同じ製品を何度も比べると多く数える）
 */
export const DEFAULT_BAR: Bar = { minProducts: 50, minRate: 0.95 };

export function rateByHost(
  lines: readonly AgreementLine[],
  retailers: readonly string[],
  officialDomains: readonly string[],
  bar: Bar = DEFAULT_BAR
): HostRate[] {
  const counts = new Map<string, { total: number; agreed: number; listed: boolean; lookAlike?: string }>();
  for (const line of lines) {
    const retailer = retailers.find((d) => hostIsDomain(line.host, d));
    const site = retailer ?? line.host;
    const c = counts.get(site) ?? { total: 0, agreed: 0, listed: !!retailer, lookAlike: retailer ? undefined : lookAlikeOf(line.host, [...officialDomains, ...retailers]) };
    c.total++;
    if (line.agreement) c.agreed++;
    counts.set(site, c);
  }
  return [...counts.entries()]
    .map(([site, c]) => {
      const rate = c.agreed / c.total;
      return {
        site,
        listed: c.listed,
        total: c.total,
        agreed: c.agreed,
        rate,
        lookAlikeOf: c.lookAlike,
        meetsBar: !c.lookAlike && c.total >= bar.minProducts && rate >= bar.minRate,
      };
    })
    .sort((a, b) => b.total - a.total || a.site.localeCompare(b.site));
}
