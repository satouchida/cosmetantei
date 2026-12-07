/**
 * 楽天市場のジャンルと Yahoo!ショッピングのカテゴリを、コスメの枝だけたどって保存する（調べもの用）。
 * 代わりの商品探しのジャンル（src/lib/services/shop-alternatives.ts の GENRES・SUB_KIND_SEARCH）を、お店の分類と照らすのに使う。
 *
 *   (set -a && source .dev.vars && set +a && npx tsx scripts/dump-shop-genres.mts) [--depth 3] [--only rakuten|yahoo] [--out docs/plans/shop-genres]
 *
 * - 保存するのは ID・名前・階層・親だけ（キー・アプリ ID・URL は保存しない）
 * - 楽天は 1.5秒に1回、Yahoo! は 1.1秒に1回（やり直しも数える。同じアプリ ID の本番の検索に間を残す）。両方を同時にたどる
 * - shop-alternatives.ts に書いた ID は、たどった木に無ければ1件ずつ引いて、どこにあるか（親までの道）を出す
 * - 出すのは数だけ。読むのは <out>.md（字下げの木）、機械で読むのは <out>.json
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 新しい置き場（品物検索と同じホスト）を先に試し、無ければ前の版 */
const RAKUTEN_GENRE_ENDPOINTS = [
  'https://openapi.rakuten.co.jp/ichibagt/api/IchibaGenre/Search/20260401',
  'https://openapi.rakuten.co.jp/ichibagt/api/IchibaGenre/Search/20170711',
  'https://app.rakuten.co.jp/services/api/IchibaGenre/Search/20140222',
];
const YAHOO_CATEGORY_ENDPOINT = 'https://shopping.yahooapis.jp/ShoppingWebService/V1/json/categorySearch';
const RAKUTEN_INTERVAL_MS = 1_500;
const YAHOO_INTERVAL_MS = 1_100;
const RETRIES = 2;
/** コスメの枝の中でも、代わりの商品探しに使わない枝（名前で外す） */
const SKIPPED_BRANCH = /香水|フレグランス|ヘア|ネイル|オーラル|デンタル|歯|美容家電|美容機器|健康|福袋|まつ毛|まつげ|メンズ|ベビー|コンタクト/;

interface GenreNode {
  id: number;
  name: string;
  level: number;
  parentId: number | null;
}

/** 応答の本文、または失敗（status は HTTP の番号。通信の失敗は 0） */
type Fetched = { ok: true; body: unknown } | { ok: false; status: number };

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

/** 前の呼び出し（やり直しも含む）から interval あける関数 */
function pacer(interval: number): () => Promise<void> {
  let last = 0;
  return async () => {
    await wait(Math.max(0, last + interval - Date.now()));
    last = Date.now();
  };
}

/** 429・5xx・通信の失敗は2回までやり直す。失敗は理由（HTTP の番号）だけ出す */
async function getJson(url: URL, headers: Record<string, string>, label: string, pace: () => Promise<void>): Promise<Fetched> {
  let status = 0;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) await wait(3_000 * attempt);
    await pace();
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(8_000) });
      status = res.status;
      if (res.ok) return { ok: true, body: await res.json() };
      await res.body?.cancel().catch(() => {});
      if (res.status !== 429 && res.status < 500) break;
    } catch (err) {
      status = 0;
      console.error(`${label}: ${err instanceof Error ? err.name : 'error'}`);
    }
  }
  if (status) console.error(`${label}: HTTP ${status}`);
  return { ok: false, status };
}

/** 引いた ID が無い（4xx）のか、取れなかったのか */
const missingOrFailed = (status: number) => (status >= 400 && status < 500 && status !== 429 ? '見つからない' : '取得に失敗');

// ---------- 楽天 ----------

/** 20260401 は nameJa・level、前の版は genreName・genreLevel */
interface RakutenGenre {
  genreId?: unknown;
  genreName?: unknown;
  nameJa?: unknown;
  genreLevel?: unknown;
  level?: unknown;
}

const rakutenName = (g: RakutenGenre) => String(g.nameJa ?? g.genreName ?? '');

/** formatVersion=2 は配列の中に直接、1 は { child: … } / { parent: … } */
function rakutenList(list: unknown, wrapper: 'child' | 'parent'): RakutenGenre[] {
  if (!Array.isArray(list)) return [];
  return list.map((x) => ((x as Record<string, unknown>)?.[wrapper] ?? x) as RakutenGenre).filter((g) => g && g.genreId != null);
}

function rakutenNode(g: RakutenGenre, parentId: number | null): GenreNode {
  return { id: Number(g.genreId), name: rakutenName(g), level: Number(g.level ?? g.genreLevel ?? 0), parentId };
}

function makeRakuten() {
  const applicationId = process.env.RAKUTEN_APPLICATION_ID ?? '';
  const accessKey = process.env.RAKUTEN_ACCESS_KEY ?? '';
  let origin = 'https://cosmetantei.app';
  try {
    const url = new URL(process.env.RAKUTEN_API_ORIGIN || origin);
    if (url.protocol === 'https:' || url.protocol === 'http:') origin = url.origin;
  } catch {
    // 既定のサイト
  }
  const pace = pacer(RAKUTEN_INTERVAL_MS);
  let endpoint: string | null = null;

  async function call(genreId: number) {
    let status = 0;
    for (const candidate of endpoint ? [endpoint] : RAKUTEN_GENRE_ENDPOINTS) {
      const url = new URL(candidate);
      url.search = new URLSearchParams({ applicationId, genreId: String(genreId), formatVersion: '2' }).toString();
      const got = await getJson(url, { accessKey, Origin: origin }, `rakuten genre ${genreId}`, pace);
      const body = got.ok ? (got.body as Record<string, unknown> | null) : null;
      // 20260401 は { ancestors, genre, siblings, children }、前の版は { parents, current, children }
      if (body && (body.genre || body.current || body.children)) {
        endpoint = candidate;
        const current = (body.genre ?? body.current ?? null) as RakutenGenre | null;
        return {
          ok: true as const,
          body,
          current: current && current.genreId != null ? current : null,
          parents: rakutenList(body.ancestors ?? body.parents, 'parent'),
          children: rakutenList(body.children, 'child'),
        };
      }
      status = got.ok ? 0 : got.status;
      // 前の版に移るのは、この置き場が無い・受け付けない（4xx）ときだけ。通信の失敗で古い版に決めない
      if (endpoint || !(status >= 400 && status < 500)) break;
    }
    return { ok: false as const, status };
  }

  return { configured: !!applicationId && !!accessKey, call, endpoint: () => endpoint };
}

// ---------- Yahoo! ----------

interface YahooCategory {
  Id?: unknown;
  ParentId?: unknown;
  Title?: { Short?: unknown; Name?: unknown } | unknown;
}

/** V1 の JSON は配列でなく { "0": …, "1": …, "_container": … } の形。中の物だけ取り出す */
function yahooValues(x: unknown): YahooCategory[] {
  if (!x || typeof x !== 'object') return [];
  const values = Array.isArray(x) ? x : Object.entries(x).filter(([k]) => !k.startsWith('_')).map(([, v]) => v);
  return values.filter((v): v is YahooCategory => !!v && typeof v === 'object' && (v as YahooCategory).Id != null);
}

function findKey(x: unknown, key: string, depth = 0): unknown {
  if (!x || typeof x !== 'object' || depth > 6) return undefined;
  const o = x as Record<string, unknown>;
  if (key in o) return o[key];
  for (const v of Object.values(o)) {
    const found = findKey(v, key, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

function yahooName(c: YahooCategory): string {
  const t = c.Title as { Short?: unknown; Name?: unknown } | undefined;
  return String(t?.Short ?? t?.Name ?? '');
}

function makeYahoo() {
  const appid = process.env.YAHOO_CLIENT_ID ?? '';
  const pace = pacer(YAHOO_INTERVAL_MS);

  async function call(categoryId: number) {
    const url = new URL(YAHOO_CATEGORY_ENDPOINT);
    url.search = new URLSearchParams({ appid, category_id: String(categoryId) }).toString();
    const got = await getJson(url, {}, `yahoo category ${categoryId}`, pace);
    const categories = (got.ok ? findKey(got.body, 'Categories') : undefined) as
      | { Current?: YahooCategory; Children?: unknown }
      | undefined;
    const current = categories?.Current;
    if (!current) return { ok: false as const, status: got.ok ? 404 : got.status };
    // Path は Current の中か、その横（Categories の下）
    const rawPath = findKey(current, 'Path') ?? findKey(categories, 'Path');
    const found = yahooValues(findKey(rawPath, 'Category') ?? rawPath);
    const path = found.some((c) => Number(c.Id) === Number(current.Id)) ? found : [...found, current];
    return { ok: true as const, current, path, children: yahooValues(categories.Children) };
  }

  return { configured: !!appid, call };
}

// ---------- たどる ----------

type Lookup = (id: number) => Promise<{ children: { id: number; name: string; level: number }[] } | null>;

interface Walked {
  nodes: Map<number, GenreNode>;
  /** 子を引いた ID（引かなかった枝は md で … を付ける） */
  explored: Set<number>;
  /** 子を引けなかった ID */
  failed: number[];
}

async function walk(root: GenreNode, depth: number, lookup: Lookup): Promise<Walked> {
  const walked: Walked = { nodes: new Map([[root.id, root]]), explored: new Set(), failed: [] };
  let frontier = [root.id];
  for (let d = 0; d < depth && frontier.length; d++) {
    const next: number[] = [];
    for (const id of frontier) {
      const got = await lookup(id);
      if (!got) {
        walked.failed.push(id);
        continue;
      }
      walked.explored.add(id);
      for (const c of got.children) {
        if (walked.nodes.has(c.id)) continue;
        walked.nodes.set(c.id, { id: c.id, name: c.name, level: c.level || root.level + d + 1, parentId: id });
        if (!SKIPPED_BRANCH.test(c.name)) next.push(c.id);
      }
    }
    frontier = next;
  }
  return walked;
}

function tree({ nodes, explored, failed }: Walked, rootId: number, pinned: number[]): string[] {
  const byParent = new Map<number, GenreNode[]>();
  for (const n of nodes.values()) if (n.parentId != null) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n]);
  const line = (n: GenreNode, indent: number) =>
    `${'  '.repeat(indent)}- ${n.name} (${n.id})${failed.includes(n.id) ? '（取得に失敗）' : explored.has(n.id) ? '' : ' …'}${
      pinned.includes(n.id) ? ' ★' : ''
    }`;
  const lines: string[] = [];
  const visit = (id: number, indent: number) => {
    for (const n of byParent.get(id) ?? []) {
      lines.push(line(n, indent));
      visit(n.id, indent + 1);
    }
  };
  const root = nodes.get(rootId);
  if (root) lines.push(line(root, 0));
  visit(rootId, 1);
  return lines;
}

/** shop-alternatives.ts に書いたジャンルの ID（楽天・Yahoo!） */
function pinnedIds(): { rakuten: number[]; yahoo: number[] } {
  const text = readFileSync(resolve(ROOT, 'src/lib/services/shop-alternatives.ts'), 'utf8');
  const ids = (re: RegExp) => [...new Set([...text.matchAll(re)].map((m) => Number(m[1])))];
  return { rakuten: ids(/rakuten:\s*(\d{3,})/g), yahoo: ids(/yahoo:\s*(\d{3,})/g) };
}

interface ShopDump {
  title: string;
  rootId: number;
  walked: Walked;
  pinned: number[];
  /** たどった木の外にある、使っている ID と、その親までの道 */
  paths: Record<number, string>;
}

async function dumpRakuten(depth: number, pinned: number[]): Promise<ShopDump | undefined> {
  const rakuten = makeRakuten();
  if (!rakuten.configured) return undefined;
  const top = await rakuten.call(0);
  const cosme = top.ok ? top.children.find((c) => /コスメ/.test(rakutenName(c))) : undefined;
  if (!cosme) {
    console.error(`rakuten: コスメのジャンルが${top.ok ? '見つかりません' : '取れません'}`);
    // 応答の形を確かめる手がかり（ジャンルの応答にキーは入らない）
    if (top.ok) console.error(JSON.stringify({ keys: Object.keys(top.body ?? {}), children: top.children.slice(0, 3), raw: JSON.stringify(top.body).slice(0, 600) }));
    return undefined;
  }
  const root = rakutenNode(cosme, 0);
  const walked = await walk(root, depth, async (id) => {
    const got = await rakuten.call(id);
    return got.ok ? { children: got.children.map((c) => rakutenNode(c, id)) } : null;
  });
  const paths: Record<number, string> = {};
  for (const id of pinned) {
    if (walked.nodes.has(id)) continue;
    const got = await rakuten.call(id);
    paths[id] =
      got.ok && got.current
        ? [...got.parents, got.current].map((g) => `${rakutenName(g)}(${g.genreId})`).join(' > ')
        : missingOrFailed(got.ok ? 404 : got.status);
  }
  console.log(JSON.stringify({ rakuten: { endpoint: rakuten.endpoint(), nodes: walked.nodes.size, failed: walked.failed.length } }));
  return { title: '楽天市場のジャンル', rootId: root.id, walked, pinned, paths };
}

async function dumpYahoo(depth: number, pinned: number[]): Promise<ShopDump | undefined> {
  const yahoo = makeYahoo();
  if (!yahoo.configured) return undefined;
  const top = await yahoo.call(1);
  const cosme = top.ok ? top.children.find((c) => /コスメ/.test(yahooName(c))) : undefined;
  if (!cosme) {
    console.error(`yahoo: コスメのカテゴリが${top.ok ? '見つかりません' : '取れません'}`);
    return undefined;
  }
  const root: GenreNode = { id: Number(cosme.Id), name: yahooName(cosme), level: top.ok ? top.path.length + 1 : 2, parentId: 1 };
  const walked = await walk(root, depth, async (id) => {
    const got = await yahoo.call(id);
    return got.ok ? { children: got.children.map((c) => ({ id: Number(c.Id), name: yahooName(c), level: got.path.length + 1 })) } : null;
  });
  const paths: Record<number, string> = {};
  for (const id of pinned) {
    if (walked.nodes.has(id)) continue;
    const got = await yahoo.call(id);
    paths[id] = got.ok ? got.path.map((c) => `${yahooName(c)}(${c.Id})`).join(' > ') : missingOrFailed(got.status);
  }
  console.log(JSON.stringify({ yahoo: { nodes: walked.nodes.size, failed: walked.failed.length } }));
  return { title: 'Yahoo!ショッピングのカテゴリ', rootId: root.id, walked, pinned, paths };
}

/** 片方のお店が例外で止まっても、もう片方の結果は残す */
async function settle(name: string, run: () => Promise<ShopDump | undefined>): Promise<ShopDump | undefined> {
  try {
    return await run();
  } catch (err) {
    console.error(`${name}: ${err instanceof Error ? `${err.name}: ${err.message.slice(0, 80)}` : 'error'}`);
    return undefined;
  }
}

async function main() {
  const depth = Number(arg('depth', '3'));
  if (!Number.isInteger(depth) || depth < 1 || depth > 6) {
    console.error('--depth は 1〜6');
    process.exit(1);
  }
  const out = resolve(ROOT, arg('out', `docs/plans/shop-genres${arg('only', '') ? `-${arg('only', '')}` : ''}`));
  if (!process.env.YAHOO_CLIENT_ID && !(process.env.RAKUTEN_APPLICATION_ID && process.env.RAKUTEN_ACCESS_KEY)) {
    console.error('お店のキーがありません（.dev.vars を読み込んで実行してください）');
    process.exit(1);
  }
  const pinned = pinnedIds();
  const only = arg('only', '');
  const dumps = (
    await Promise.all([
      only === 'yahoo' ? undefined : settle('rakuten', () => dumpRakuten(depth, pinned.rakuten)),
      only === 'rakuten' ? undefined : settle('yahoo', () => dumpYahoo(depth, pinned.yahoo)),
    ])
  ).filter((d): d is ShopDump => !!d);

  const lines = [`# 楽天・Yahoo! のコスメの分類（${new Date().toISOString().slice(0, 10)}、${depth} 段まで）`, ''];
  const result: Record<string, unknown> = { recordedAt: new Date().toISOString(), depth };
  for (const d of dumps) {
    lines.push(`## ${d.title}`, '', '（★ は shop-alternatives.ts で使っている ID。… は中をたどらなかった枝）', '');
    lines.push(...tree(d.walked, d.rootId, d.pinned), '');
    const outside = Object.entries(d.paths);
    if (outside.length) {
      lines.push('### たどった木の外にある、使っている ID', '');
      for (const [id, path] of outside) lines.push(`- ${id}: ${path}`);
      lines.push('');
    }
    result[d.title] = { rootId: d.rootId, nodes: [...d.walked.nodes.values()], failed: d.walked.failed, pinnedOutsideWalk: d.paths };
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(`${out}.json`, JSON.stringify(result, null, 1));
  writeFileSync(`${out}.md`, lines.join('\n'));
  console.log(JSON.stringify({ out: [`${out}.json`, `${out}.md`] }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
