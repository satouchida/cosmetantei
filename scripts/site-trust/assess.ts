import type { RegistryEntry } from '../../src/lib/data/site-registry';
import { corporationSearchName, hostIsDomain, httpsHost, linkedHosts, parseJprsWhois, sameCompanyName, sameCorporation, whoisHolder, type Corporation } from './records';

/**
 * 1つのドメインを登録の記録で確かめる（docs/plans/site-trust-from-scratch.md「Plan A」）。ネットワークは deps を通してだけ使う
 * （テストでは決まった答えを渡す）。結果は site-registry.json の1件
 * - failed にするのは、記録がはっきり合わないときだけ（登録が無い、組織名・法人番号が前の確認と変わった、一覧に無いドメインへ転送される）。
 *   開けなかった・調べられなかったは unproven（一時的な失敗で信頼を外さない）
 */
export interface AssessDeps {
  /** JPRS WHOIS の答え（.jp のドメインだけ聞く） */
  whois(domain: string): Promise<string>;
  /**
   * gBizINFO（REST API v2）。トークンが無ければ null
   * - search: 法人名の部分一致の検索（GET /v2/hojin?name=）。答えに企業ホームページ・閉鎖の日は無い
   * - get: 法人番号で1つの法人を読む（GET /v2/hojin/{corporate_number}）。ホームページ・閉鎖の日がある
   */
  corporations: {
    search(name: string): Promise<Corporation[]>;
    get(corporateNumber: string): Promise<Corporation | undefined>;
  } | null;
  /** https でページを開く（転送を追う）。開けなければ null。robots.txt で断られているページは開かない */
  open(url: string): Promise<{ finalUrl: string; html: string } | null>;
  today: string;
}

export interface DomainToAssess {
  domain: string;
  group: string;
  /** 一覧のすべてのドメイン（.jp のページのリンクで確かめるとき、そのページのドメインを探す） */
  listed: readonly string[];
  /** 同じグループのドメイン（転送先がこの中なら転送してよい。ほかの会社のドメインへの転送は failed） */
  groupDomains?: readonly string[];
  /** .jp でないドメインを確かめる、会社のページ（このページのリンクを見る） */
  linkedFrom?: string;
  previous?: RegistryEntry;
}

const isJp = (domain: string) => /\.jp$/.test(domain);

export async function assessDomain(target: DomainToAssess, deps: AssessDeps): Promise<RegistryEntry> {
  const { domain, group, previous } = target;
  const base = { group, checked: deps.today };
  // 一度 failed になったドメインは、オーナーが JSON を直す（確かめ直して、記録を消すか書き直す）まで failed のまま
  if (previous?.status === 'failed') return { ...previous, checked: deps.today };
  // 失敗しても、前に確かめた組織名・法人番号（基準）を残す。新しい値は理由にだけ書く（次の確認も同じ基準と比べる）
  const failed = (reason: string): RegistryEntry => ({
    ...base,
    ...(previous?.organization ? { organization: previous.organization } : {}),
    ...(previous?.corporateNumber ? { corporateNumber: previous.corporateNumber } : {}),
    status: 'failed',
    reason,
  });

  const page = (await deps.open(`https://${domain}/`)) ?? (await deps.open(`https://www.${domain}/`));
  const landed = page ? httpsHost(page.finalUrl) : null;
  const sameGroup = target.groupDomains ?? [domain];
  if (page && (!landed || !sameGroup.some((d) => hostIsDomain(landed, d)))) {
    return failed(`転送先が一覧に無い（${landed ?? page.finalUrl}）`);
  }

  if (isJp(domain)) {
    const answer = await deps.whois(domain);
    const record = parseJprsWhois(answer);
    const holder = whoisHolder(record);
    if (!record.domain && !holder) {
      // 「No match」と答えたときだけ登録が無い。空・制限・メンテナンスの答えは調べられなかった（呼び出し側が前の結果を残す）
      if (/no match/i.test(answer)) return failed('JPRS WHOIS に登録が無い');
      throw new Error('JPRS WHOIS の答えが読めない（空・制限・メンテナンスの可能性）');
    }
    if (!holder) return { ...base, status: 'unproven', reason: 'JPRS WHOIS に組織名・登録者名が無い' };
    if (previous?.organization && !sameCompanyName(previous.organization, holder)) {
      return failed(`組織名が変わった（${previous.organization} → ${holder}）`);
    }
    const corporation = await findCorporation(holder, deps);
    if (previous?.corporateNumber && corporation && corporation.corporateNumber !== previous.corporateNumber) {
      return failed(`法人番号が変わった（${previous.corporateNumber} → ${corporation.corporateNumber}）`);
    }
    const urlHost = httpsHost(corporation?.companyUrl) ?? hostOfLooseUrl(corporation?.companyUrl);
    const viaUrl = !!urlHost && hostIsDomain(urlHost, domain);
    return {
      ...base,
      status: 'verified',
      proof: viaUrl ? 'jprs+gbizinfo-url' : corporation ? 'jprs+gbizinfo' : 'jprs',
      organization: holder,
      corporateNumber: corporation?.corporateNumber ?? previous?.corporateNumber,
      ...(page ? {} : { reason: 'ページを開けなかった' }),
    };
  }

  // .jp でないドメイン：会社の .jp のサイトのページに、このドメインへのリンクがあるか
  if (target.linkedFrom) {
    const from = httpsHost(target.linkedFrom);
    const fromDomain = from ? target.listed.find((d) => isJp(d) && hostIsDomain(from, d)) ?? jpRegistered(from) : undefined;
    const linking = fromDomain ? await deps.open(target.linkedFrom) : null;
    if (fromDomain && linking && [...linkedHosts(linking.html, linking.finalUrl)].some((h) => hostIsDomain(h, domain))) {
      const holder = whoisHolder(parseJprsWhois(await deps.whois(fromDomain)));
      if (holder) {
        const corporation = await findCorporation(holder, deps);
        return { ...base, status: 'verified', proof: `link:${target.linkedFrom}`, organization: holder, corporateNumber: corporation?.corporateNumber };
      }
    }
  }
  return { ...base, status: 'unproven', reason: page ? '登録の記録で確かめられない（.jp でない）' : 'ページを開けなかった' };
}

/** 同じ名前の法人の候補を、法人番号で読んで確かめる数の上限（合併・解散した前の会社が同じ名前で残っていることがある） */
const MAX_CANDIDATES = 3;

/**
 * 名前と法人の種類が同じで、登記が閉じていない法人がちょうど1つのときだけ（いくつもあれば決めない）。検索の答えには
 * ホームページと閉鎖の日が無いので、候補を法人番号で読み直す
 */
async function findCorporation(holder: string, deps: AssessDeps): Promise<Corporation | undefined> {
  if (!deps.corporations) return undefined;
  const query = corporationSearchName(holder);
  if (!query) return undefined;
  const found = (await deps.corporations.search(query)).filter((c) => sameCorporation(c.name, holder));
  if (found.length === 0 || found.length > MAX_CANDIDATES) return undefined;
  const open: Corporation[] = [];
  for (const c of found) {
    const detail = await deps.corporations.get(c.corporateNumber);
    if (detail && !detail.closeDate && sameCorporation(detail.name, holder)) open.push(detail);
  }
  return open.length === 1 ? open[0] : undefined;
}

/** 「www.kao.co.jp」「http://…」のように書かれたホームページの URL のホスト名 */
function hostOfLooseUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** ホスト名の、登録した .jp のドメイン（「www.fujifilm.co.jp」→「fujifilm.co.jp」） */
function jpRegistered(host: string): string | undefined {
  const m = /([a-z0-9-]+\.(?:co|or|ne|ac|go|ed)\.jp|[a-z0-9-]+\.jp)$/.exec(host);
  return m?.[1];
}
