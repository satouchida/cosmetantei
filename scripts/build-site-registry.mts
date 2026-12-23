/**
 * 信頼するサイトの一覧（src/lib/data/site-groups.ts）のドメインを、登録の記録で確かめて src/lib/data/site-registry.json に書く
 * （docs/plans/site-trust-from-scratch.md「Plan A」）。毎月1回と、一覧にドメインを足したときに動かす。
 *
 *   GBIZINFO_API_TOKEN="$(op read 'op://<vault>/<item>/<field>')" npx tsx --conditions=react-server scripts/build-site-registry.mts [--dry-run] [--only kao.co.jp,…]
 *
 * - 読むもの（どれも無料。AI・検索の API は使わない）：JPRS WHOIS（whois.jprs.jp の 43番。.jp のドメインだけ）、
 *   gBizINFO REST API v2（トークンがあるとき。名前から法人番号とホームページ）、各サイトのトップページと robots.txt
 * - トークンは表示も保存もしない。無くても動く（法人番号を調べないだけ）
 * - 書いた JSON の差分（git diff）をオーナーが見て、コミットする。failed のドメインは、確かめ直すまでアプリが信頼しない。
 *   次の確認でも failed のまま（オーナーが確かめて、その記録を消すか直すまで）。WHOIS・gBizINFO が答えなかったときは前の結果のまま
 * - 出典の表示：gBizINFO の情報を使うときは「出典：経済産業省 gBizINFO」（docs に書くときも）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_GROUPS, SITE_RETAILERS } from '../src/lib/data/site-groups';
import type { RegistryEntry, SiteRegistry } from '../src/lib/data/site-registry';
import { assessDomain, type AssessDeps } from './site-trust/assess';
import { decodeWhois, parseHojinInfos, robotsAllows, type Corporation } from './site-trust/records';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY_PATH = resolve(ROOT, 'src/lib/data/site-registry.json');
const GBIZINFO_BASE = 'https://api.info.gbiz.go.jp/hojin/v2/hojin';
const USER_AGENT = 'site-registry-check/1.0';
const TIMEOUT_MS = 15_000;
/** 同じサービスに続けて聞く間（JPRS WHOIS・gBizINFO に負担をかけない） */
const PAUSE_MS = 1500;
/** gBizINFO の検索の1ページの件数（上限 5000）。名前の部分一致なので、会社のグループの名前でも足りる数 */
const SEARCH_LIMIT = 1000;

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const onlyArg = args[args.indexOf('--only') + 1];
const only = args.includes('--only') && onlyArg ? new Set(onlyArg.split(',')) : null;
const token = process.env.GBIZINFO_API_TOKEN?.trim() || null;
// ヘッダーに使えない文字があると fetch のエラーの文に値が入る。値は出さずに止める（op read の失敗の文が入ったときなど）
if (token && !/^[\x21-\x7e]+$/.test(token)) {
  console.error('GBIZINFO_API_TOKEN has characters that cannot be sent in a header. Check the op read command.');
  process.exit(1);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** JPRS WHOIS（decodeWhois：UTF-8、以前の ISO-2022-JP も） */
function whois(domain: string): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const chunks: Buffer[] = [];
    const socket = connect(43, 'whois.jprs.jp');
    socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('JPRS WHOIS timed out')));
    socket.on('connect', () => socket.write(`${domain}\r\n`));
    socket.on('data', (c: Buffer) => chunks.push(c));
    socket.on('end', () => resolvePromise(decodeWhois(Buffer.concat(chunks))));
    socket.on('error', reject);
  });
}

/** 429（使いすぎ）を受けたら、この回はもう gBizINFO に聞かない（利用規約：過度なアクセスをしない）。そのドメインは前の結果が残る */
let rateLimited = false;

/** gBizINFO の答えの法人（見つからなければ空）。URL の末尾に「/」があるとエラーになる（API の説明） */
async function gbizinfo(url: string): Promise<Corporation[]> {
  if (rateLimited) throw new Error('gBizINFO 429 earlier in this run');
  await sleep(PAUSE_MS);
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'X-hojinInfo-api-token': token! },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 404) return [];
  if (res.status === 429) rateLimited = true;
  if (!res.ok) throw new Error(`gBizINFO ${res.status}`);
  return parseHojinInfos(await res.json());
}

/**
 * 法人名の部分一致の検索。exist_flg は「法人活動情報（補助金・調達など）があるか」で、法人が今もあるかではないので付けない。
 * 答えが上限まで来たら、同じ名前の法人がほかにあるかわからないので、見つからなかったことにする
 */
const searches = new Map<string, Corporation[]>();
async function searchCorporations(name: string): Promise<Corporation[]> {
  // 同じ会社のドメインは同じ名前を探す（kao.com・kao-kirei.com は kao.co.jp の組織名）。成功した答えだけ覚える
  const known = searches.get(name);
  if (known) return known;
  const found = await gbizinfo(`${GBIZINFO_BASE}?${new URLSearchParams({ name, limit: String(SEARCH_LIMIT) })}`);
  const usable = found.length >= SEARCH_LIMIT ? [] : found;
  searches.set(name, usable);
  return usable;
}

const robotsCache = new Map<string, string | null>();
async function robots(origin: string): Promise<string | null> {
  if (!robotsCache.has(origin)) {
    try {
      const res = await fetch(`${origin}/robots.txt`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      robotsCache.set(origin, res.ok ? await res.text() : null);
    } catch {
      robotsCache.set(origin, null);
    }
  }
  return robotsCache.get(origin)!;
}

async function open(url: string): Promise<{ finalUrl: string; html: string } | null> {
  try {
    const u = new URL(url);
    if (!robotsAllows(await robots(u.origin), u.pathname)) return null;
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    return { finalUrl: res.url, html: (await res.text()).slice(0, 2_000_000) };
  } catch {
    return null;
  }
}

const today = new Date().toISOString().slice(0, 10);
const previous: SiteRegistry = JSON.parse(readFileSync(REGISTRY_PATH, 'utf8'));
const deps: AssessDeps = {
  whois: async (d) => {
    await sleep(PAUSE_MS);
    return whois(d);
  },
  corporations: token
    ? {
        search: searchCorporations,
        get: async (corporateNumber) => (await gbizinfo(`${GBIZINFO_BASE}/${encodeURIComponent(corporateNumber)}`))[0],
      }
    : null,
  open,
  today,
};

const targets = [
  ...SITE_GROUPS.flatMap((g) => g.domains.map((domain) => ({ domain, group: g.id, groupDomains: g.domains, linkedFrom: g.linkedFrom?.[domain] }))),
  ...SITE_RETAILERS.map((r) => ({ domain: r.domain, group: `retailer:${r.domain}`, groupDomains: [r.domain], linkedFrom: undefined })),
];
const listed = targets.map((t) => t.domain);

console.log(`${targets.length} domains${token ? '' : ' (GBIZINFO_API_TOKEN not set: 法人番号 is not looked up)'}${dryRun ? ' — dry run' : ''}`);
const domains: Record<string, RegistryEntry> = { ...previous.domains };
// 一覧から外したドメインは記録からも外す
for (const d of Object.keys(domains)) if (!listed.includes(d)) delete domains[d];

for (const t of targets) {
  if (only && !only.has(t.domain)) continue;
  let entry: RegistryEntry;
  try {
    entry = await assessDomain({ ...t, listed, previous: previous.domains[t.domain] }, deps);
  } catch (e) {
    // 調べられなかった（WHOIS・gBizINFO の一時的な失敗）：前の結果のまま
    console.log(`  ?  ${t.domain}: ${(e as Error).message} — kept the previous entry`);
    continue;
  }
  domains[t.domain] = entry;
  const mark = entry.status === 'verified' ? 'ok' : entry.status === 'failed' ? 'NG' : '--';
  console.log(`  ${mark} ${t.domain} [${t.group}] ${entry.organization ?? ''}${entry.corporateNumber ? ` ${entry.corporateNumber}` : ''} ${entry.proof ?? ''} ${entry.reason ?? ''}`.trimEnd());
}

// グループごとの組織名（オーナーが、同じ会社のグループか見る）
console.log('\nOrganizations per group:');
for (const g of SITE_GROUPS) {
  const orgs = [...new Set(g.domains.map((d) => domains[d]?.organization).filter(Boolean))];
  console.log(`  ${g.id}: ${orgs.join(' / ') || '(none)'}`);
}
const failed = Object.entries(domains).filter(([, e]) => e.status === 'failed');
console.log(`\n${failed.length} failed${failed.length ? `: ${failed.map(([d]) => d).join(', ')}` : ''}`);

if (!dryRun) {
  const sorted = Object.fromEntries(Object.entries(domains).sort(([a], [b]) => a.localeCompare(b)));
  const next: SiteRegistry = { version: 1, generatedAt: new Date().toISOString(), domains: sorted };
  writeFileSync(REGISTRY_PATH, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Wrote ${REGISTRY_PATH}. Review it with git diff before committing.`);
}
