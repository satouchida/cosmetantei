/**
 * 登録の記録の読み方（docs/plans/site-trust-from-scratch.md「Plan A」）。ネットワークは使わない（読むだけ。テストで確かめる）
 * - JPRS WHOIS（.jp のドメイン）：組織名（.co.jp など）・登録者名（汎用 .jp）
 * - gBizINFO REST API v2 の法人の一覧（"hojin-infos"）
 */

export interface JprsRecord {
  domain?: string;
  /** 組織名（.co.jp・.or.jp など、組織のドメイン） */
  organization?: string;
  /** 登録者名（汎用 .jp） */
  registrant?: string;
  state?: string;
  registered?: string;
  lastUpdate?: string;
}

const JPRS_LABELS: Record<string, keyof JprsRecord> = {
  ドメイン名: 'domain',
  'domain name': 'domain',
  組織名: 'organization',
  organization: 'organization',
  登録者名: 'registrant',
  registrant: 'registrant',
  状態: 'state',
  state: 'state',
  status: 'state',
  登録年月日: 'registered',
  'registered date': 'registered',
  'created on': 'registered',
  最終更新: 'lastUpdate',
  'last update': 'lastUpdate',
};

/**
 * JPRS WHOIS の答え（日本語・英語のどちらの表示でも）。「a. [ドメイン名]  KAO.CO.JP」のような行の、最初に出た値。
 * 見つからなかったドメイン（No match!!）は空
 */
export function parseJprsWhois(text: string): JprsRecord {
  const record: JprsRecord = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:[a-z]\.\s*)?\[([^\]]+)\]\s+(.+?)\s*$/i.exec(line);
    if (!m) continue;
    const key = JPRS_LABELS[m[1].trim().toLowerCase()];
    if (key && record[key] === undefined) record[key] = m[2];
  }
  return record;
}

/**
 * JPRS WHOIS の答えのバイト列を文字にする。いまは UTF-8。以前の ISO-2022-JP（ESC で始まる切り替えがある）も読む
 */
export function decodeWhois(bytes: Uint8Array): string {
  return new TextDecoder(bytes.includes(0x1b) ? 'iso-2022-jp' : 'utf-8').decode(bytes);
}

/** ドメインを持っている組織・人の名前（組織名、なければ登録者名） */
export const whoisHolder = (r: JprsRecord): string | undefined => r.organization ?? r.registrant;

export interface Corporation {
  corporateNumber: string;
  name: string;
  kana?: string;
  nameEn?: string;
  location?: string;
  companyUrl?: string;
  closeDate?: string;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() && v.trim() !== 'Null' ? v.trim() : undefined);

/** gBizINFO の答えの法人（13桁の法人番号と名前があるものだけ） */
export function parseHojinInfos(json: unknown): Corporation[] {
  const list = (json as { 'hojin-infos'?: unknown } | null)?.['hojin-infos'];
  if (!Array.isArray(list)) return [];
  const out: Corporation[] = [];
  for (const item of list) {
    const o = item as Record<string, unknown>;
    const corporateNumber = text(o.corporate_number);
    const name = text(o.name);
    if (!corporateNumber || !/^\d{13}$/.test(corporateNumber) || !name) continue;
    out.push({
      corporateNumber,
      name,
      kana: text(o.kana),
      nameEn: text(o.name_en),
      location: text(o.location),
      companyUrl: text(o.company_url),
      closeDate: text(o.close_date),
    });
  }
  return out;
}

const LEGAL_FORMS = /株式会社|有限会社|合同会社|合名会社|合資会社|一般社団法人|一般財団法人|\(株\)|（株）|㈱|\(有\)|（有）|㈲/g;

/** 会社名を比べる形（法人の種類・空白・中点・記号を除き、全角半角と大文字小文字をそろえる）。「花王株式会社」と「花王（株）」は同じ */
export function companyNameKey(name: string): string {
  return name
    .normalize('NFKC')
    .replace(LEGAL_FORMS, '')
    .toLowerCase()
    .replace(/[\s・･.,，、'’&＆\-‐－]/g, '');
}

/** gBizINFO の法人名の部分一致検索に渡す名前（法人の種類と空白を除く。「花王 株式会社」→「花王」。WHOIS とは空白の入り方が違うため） */
export const corporationSearchName = (holder: string): string => holder.replace(LEGAL_FORMS, '').replace(/\s+/g, '');

/** 会社名の法人の種類（「（株）」「㈱」は「株式会社」にそろえる）。書いていなければ undefined */
export function legalFormOf(name: string): string | undefined {
  const form = name.normalize('NFKC').match(/株式会社|有限会社|合同会社|合名会社|合資会社|一般社団法人|一般財団法人|\(株\)|㈱|\(有\)|㈲/)?.[0];
  if (form === '(株)' || form === '㈱') return '株式会社';
  if (form === '(有)' || form === '㈲') return '有限会社';
  return form;
}

/** WHOIS の組織名と登記の法人名が同じ会社か（名前が同じで、法人の種類が両方に書いてあれば同じ種類） */
export function sameCorporation(registered: string, holder: string): boolean {
  if (!sameCompanyName(registered, holder)) return false;
  const a = legalFormOf(registered);
  const b = legalFormOf(holder);
  return !a || !b || a === b;
}

export const sameCompanyName = (a: string | undefined, b: string | undefined): boolean =>
  !!a && !!b && !!companyNameKey(a) && companyNameKey(a) === companyNameKey(b);

/** ホスト名が、そのドメインそのものか、そのサブドメインか */
export const hostIsDomain = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

/** URL のホスト名（https のときだけ。小文字） */
export function httpsHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.hostname.toLowerCase().replace(/\.$/, '') : null;
  } catch {
    return null;
  }
}

/** ページの a 要素のリンク先の https のホスト名 */
export function linkedHosts(html: string, baseUrl: string): Set<string> {
  const hosts = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const href = (m[1] ?? m[2] ?? m[3] ?? '').replace(/&amp;/g, '&');
    try {
      const host = httpsHost(new URL(href, baseUrl).href);
      if (host) hosts.add(host);
    } catch {
      // 読めないリンクは数えない
    }
  }
  return hosts;
}

const SUFFIXES = ['co.jp', 'or.jp', 'ne.jp', 'ac.jp', 'go.jp', 'ed.jp', 'jp', 'com', 'net', 'org', 'co', 'info', 'shop', 'store', 'biz'];

/** 登録したドメインの名前の部分（「kao.co.jp」→「kao」、「www.kao-kirei.com」→「kao-kirei」）と、残り（サフィックス） */
function splitDomain(host: string): { label: string; rest: string } | null {
  for (const suffix of SUFFIXES) {
    if (!host.endsWith(`.${suffix}`)) continue;
    const labels = host.slice(0, -suffix.length - 1).split('.');
    const label = labels[labels.length - 1];
    if (label) return { label, rest: suffix };
  }
  return null;
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * 一覧のドメインに似せたホストか（一覧のドメインそのもの・そのサブドメインは似せたものではない）。似せた先のドメインを返す。
 * - 一覧のドメインの後ろに続けたもの（kao.co.jp.evil.example）
 * - 名前の部分が1文字違い・ハイフンの有無だけの違い（kaoo.co.jp・kao-co.jp）、同じ名前で別のサフィックス（kao.jp）
 */
export function lookAlikeOf(host: string, listed: readonly string[]): string | undefined {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (listed.some((d) => hostIsDomain(h, d))) return undefined;
  const mine = splitDomain(h);
  for (const domain of listed) {
    if (h.startsWith(`${domain}.`) || h.includes(`.${domain}.`)) return domain;
    const theirs = splitDomain(domain);
    if (!mine || !theirs) continue;
    const flat = (s: string) => s.replace(/-/g, '');
    const hyphenated = `${theirs.label}-${theirs.rest.split('.')[0]}`;
    if (mine.label === theirs.label || flat(mine.label) === flat(theirs.label) || mine.label === hyphenated) return domain;
    if (theirs.label.length >= 3 && editDistanceAtMostOne(mine.label, theirs.label)) return domain;
  }
  return undefined;
}

/**
 * robots.txt で、すべてのロボット（User-agent: *）に読んでよいと言っているパスか（Disallow・Allow の長い方が勝つ）。
 * robots.txt が無ければ読んでよい
 */
export function robotsAllows(robotsTxt: string | null, path: string): boolean {
  if (!robotsTxt) return true;
  let applies = false;
  let inGroupHeader = false;
  const rules: { allow: boolean; prefix: string }[] = [];
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === 'user-agent') {
      if (!inGroupHeader) applies = false;
      inGroupHeader = true;
      if (value === '*') applies = true;
      continue;
    }
    inGroupHeader = false;
    if (applies && (field === 'disallow' || field === 'allow') && value) rules.push({ allow: field === 'allow', prefix: value });
  }
  const best = rules
    .filter((r) => path.startsWith(r.prefix.replace(/\*$/, '')))
    .sort((a, b) => b.prefix.length - a.prefix.length || Number(b.allow) - Number(a.allow))[0];
  return !best || best.allow;
}
