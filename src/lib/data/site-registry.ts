import registry from './site-registry.json';
import { SITE_GROUPS, SITE_RETAILERS, type SiteRetailer } from './site-groups';
import { listedBrandName } from '../services/brand-suggest';

/**
 * site-registry.json（scripts/build-site-registry.mts が書く）の読み方。
 * - verified：登録の記録（JPRS WHOIS の組織名・gBizINFO の法人番号とホームページ）か、確かめた会社のサイトからのリンクで確かめた
 * - unproven：記録では確かめられなかった（.com など）。オーナーが載せたので、今までどおり信頼する
 * - failed：記録が合わない（組織名・法人番号が前の確認と変わった、登録が無い、ほかのドメインへ転送される、https で開けない）。
 *   オーナーが確かめ直すまで信頼しない
 */
export type RegistryStatus = 'verified' | 'unproven' | 'failed';

export interface RegistryEntry {
  group: string;
  status: RegistryStatus;
  /** 確かめた方法（jprs・gbizinfo・link）。failed のときは理由 */
  proof?: string;
  reason?: string;
  organization?: string;
  corporateNumber?: string;
  checked: string;
}

export interface SiteRegistry {
  version: 1;
  generatedAt: string | null;
  domains: Record<string, RegistryEntry>;
}

const REGISTRY = registry as SiteRegistry;

/** 確かめ直すまで信頼しないドメイン */
export function isFailedDomain(domain: string, from: SiteRegistry = REGISTRY): boolean {
  return from.domains[domain]?.status === 'failed';
}

/** 一覧のドメインのうち、記録で failed になっていないもの */
export const withoutFailed = (domains: readonly string[], from: SiteRegistry = REGISTRY): string[] =>
  domains.filter((d) => !isFailedDomain(d, from));

const DOMAIN_GROUP = new Map(SITE_GROUPS.flatMap((g) => g.domains.map((d) => [d, g.id] as const)));
const BRAND_GROUP = new Map(SITE_GROUPS.flatMap((g) => g.brands.map((b) => [b, g.id] as const)));

/** 公式サイトの一覧のドメイン（failed を除く） */
export const OFFICIAL_DOMAINS: readonly string[] = withoutFailed([...DOMAIN_GROUP.keys()]);

/** 製品ページを信頼するお店（vetted で、failed でない） */
export const VETTED_RETAILERS: readonly SiteRetailer[] = SITE_RETAILERS.filter((r) => r.vetted && !isFailedDomain(r.domain));

/** 公式サイトのドメインのグループ（一覧のドメインそのもの） */
export const officialGroupOf = (domain: string): string | undefined => DOMAIN_GROUP.get(domain);

/**
 * 製品のブランド欄が、どのグループのブランドか（brands-jp.ts の一覧のブランドで、SITE_GROUPS に載っているとき）。
 * 一覧に無いブランド・どのグループにも載っていないブランドは undefined
 */
export function brandGroupOf(brandField: string | undefined): string | undefined {
  if (!brandField) return undefined;
  const name = listedBrandName(brandField);
  return name ? BRAND_GROUP.get(name) : undefined;
}
