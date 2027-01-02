/**
 * 代わりの商品探しの決まった評価（docs/plans/alternative-search-improvements.md「Path 0」0b）。
 *
 *   RAKUTEN_APPLICATION_ID=… RAKUTEN_ACCESS_KEY=… YAHOO_CLIENT_ID=… \
 *     npx tsx --conditions=react-server scripts/eval-alternatives.mts [--limit N] [--campaign]
 *
 * - 8 種類 × 3 成分（香料・エタノール・フェノキシエタノール）の 24 件。1件ごとに findShopAlternatives を
 *   有料の調べもの無しで呼び、ログ [alternatives] の shop と同じ数を Markdown の表の1行にする
 *   （計画の「Measurements」に日付つきで貼る）
 * - お店のキーは、実行する人の環境変数から読む（片方のお店だけでもよい）。キーが無ければそう言って、何も呼ばずに終わる
 * - 出すのは数と決まった語だけ。キー・商品名・お店の文は出さない
 * - --campaign は、投稿で扱う保湿成分・有効成分（CAMPAIGN_SUSPECTS）を 8 種類で調べる 32 件（下位の種類は調べない）。
 *   数は、足りないときの1段広い語の検索との合計（「〇〇フリー」の語だけの成績ではない）
 * - --limit は1回で探す数。既定の 3 はボタン1回と同じ（そろったら残りは確かめない）。30 にすると全候補を確かめる
 */
import { realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { JanMissReason, ShopSearchCounts } from '../src/lib/services/shop-alternatives';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** よくある原因候補（香料・アルコール・防腐剤） */
export const SUSPECTS = ['香料', 'エタノール', 'フェノキシエタノール'] as const;
/** 投稿で扱う成分と、同じく商品名に「〇〇フリー」とあまり書かれない成分（--campaign） */
export const CAMPAIGN_SUSPECTS = ['BG', 'グリセリン', 'PG', 'ナイアシンアミド'] as const;
const DEFAULT_LIMIT = 3;
/**
 * お店の API は同じアプリで1秒に1回まで（shop-apis.ts の API_INTERVAL_MS）。続けて調べるので、アプリの楽天の1分の上限（50回）も
 * 超えない間隔にする（1.1秒では超え、楽天を呼ばない行ができた。実測 2027-01-02）
 */
const CASE_INTERVAL_MS = 1_300;
const DROP_COLUMNS = ['otherKind', 'notSingle', 'oldFormula', 'excluded', 'noList', 'suspect', 'irritant', 'standard', 'unrated', 'duplicate'] as const;
/** 同じ JAN コードの楽天の出品を使わなかった理由の列（shop-alternatives.ts の JAN_MISS_REASONS と同じ順） */
const JAN_WHY_COLUMNS = [
  ['janSet', 'set'],
  ['janName', 'name'],
  ['janVariant', 'variant'],
  ['janNoCaption', 'noCaption'],
  ['janNoList', 'noList'],
] as const satisfies readonly (readonly [string, JanMissReason])[];

/** 下位の種類ごとの検索（Path 1）を確かめる分。原因候補は香料だけ */
export const SUB_KIND_CASES = [
  ['cleanser', 'makeup_remover'],
  ['cream', 'milk'],
  ['cream', 'hand'],
  ['sunscreen', 'body'],
  ['lip', 'lip_care'],
  ['mask', 'sheet'],
  // お店の分類のジャンルにした下位の種類（2026-12-07。docs/plans/shop-genre-mapping.md）
  ['cream', 'body'],
  ['cream', 'eye'],
  ['cream', 'all_in_one'],
  ['cream', 'gel'],
  ['cleanser', 'body_wash'],
  ['lip', 'lip_color'],
  ['toner', 'body_lotion'],
  ['toner', 'hand'],
  ['foundation', 'cushion'],
  ['foundation', 'powder'],
  ['foundation', 'bb_cc'],
] as const;

export interface EvalRow {
  kind: string;
  /** 下位の種類（無ければ空） */
  subKind: string;
  avoid: string;
  /** お店の検索語に足した決まった語（本番と同じ shopTerms） */
  terms: string[];
  status: 'ok' | 'unavailable';
  counts: ShopSearchCounts;
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** 種類ごとの 24 件と、下位の種類の 17 件（campaign なら、CAMPAIGN_SUSPECTS の 32 件だけ）を順に調べる。お店のキーが無ければ null（何も呼ばない） */
export async function evaluate({ limit = DEFAULT_LIMIT, intervalMs = CASE_INTERVAL_MS, campaign = false } = {}): Promise<EvalRow[] | null> {
  const apis = await import(`${ROOT}/src/lib/services/shop-apis`);
  if (!apis.isRakutenApiConfigured() && !apis.isYahooApiConfigured()) return null;
  const { findShopAlternatives } = await import(`${ROOT}/src/lib/services/shop-alternatives`);
  const { shopTerms } = await import(`${ROOT}/src/lib/services/alternatives-service`);
  const { findMatchingKnownIngredient } = await import(`${ROOT}/src/lib/analyzer/ingredient-match`);
  const { CATEGORY_LABELS_JA } = await import(`${ROOT}/src/lib/analyzer/product-category`);

  const suspects: readonly string[] = campaign ? CAMPAIGN_SUSPECTS : SUSPECTS;
  const cases: [string, string | undefined, string][] = [
    ...Object.keys(CATEGORY_LABELS_JA).flatMap((kind) => suspects.map((avoid): [string, undefined, string] => [kind, undefined, avoid])),
    ...(campaign ? [] : SUB_KIND_CASES).map(([kind, subKind]): [string, string, string] => [kind, subKind, SUSPECTS[0]]),
  ];
  const rows: EvalRow[] = [];
  for (const [kind, subKind, avoid] of cases) {
    if (rows.length > 0) await wait(intervalMs);
    // 本番（alternativeRequestFromText）と同じく、成分DBの項目から避ける名前と検索語を作る
    const known = findMatchingKnownIngredient(avoid);
    if (!known) throw new Error(`${avoid} is not in the ingredient database`);
    const terms: string[] = shopTerms({ known: [known] });
    const result = await findShopAlternatives({
      category: kind,
      ...(subKind && { subKind }),
      avoid: [{ nameJa: known.nameJa, nameEn: known.nameEn }],
      terms,
      exclude: [],
      limit,
      allowPaidLookups: false,
      // Yahoo! の JAN コードで楽天を探す回（無料。有料の調べもの無しでも動く）も、同じ間隔で呼ぶ
      shopCallIntervalMs: intervalMs,
    });
    rows.push({ kind, subKind: subKind ?? '', avoid, terms, status: result.status, counts: result.counts });
  }
  return rows;
}

/** Markdown の表（見出し・行・合計）。数と決まった語だけ */
export function formatTable(rows: EvalRow[]): string {
  // noList の後に、そのお店ごとの内訳（noListRakuten・noListYahoo）。paid の前に、Yahoo! の JAN コードで楽天を探した数
  // （janTried: 楽天を呼んだ回数、janSameJan: 同じ JAN コードの出品があった、janFound: 名前も合い全成分を読めた）。
  // janSameJan と janFound の間に、同じ JAN コードの出品を使わなかった理由（確かめる順。janSameJan = この5つ + janFound）
  const dropColumns = DROP_COLUMNS.flatMap((d) => (d === 'noList' ? [d, 'noListRakuten', 'noListYahoo'] : [d]));
  const janWhyColumns = JAN_WHY_COLUMNS.map(([column]) => column);
  const header = ['kind', 'subKind', 'avoid', 'terms', 'status', 'rakuten', 'yahoo', ...dropColumns, 'checked', 'notChecked', 'notShown', 'janTried', 'janSameJan', ...janWhyColumns, 'janFound', 'paid', 'shown'];
  const numbers = (c: ShopSearchCounts) => [
    c.fetched.rakuten,
    c.fetched.yahoo,
    ...DROP_COLUMNS.flatMap((d) => (d === 'noList' ? [c.dropped.noList, c.noListByShop.rakuten, c.noListByShop.yahoo] : [c.dropped[d]])),
    c.checked,
    c.notChecked,
    c.notShown,
    c.janToRakuten.tried,
    c.janToRakuten.sameJan,
    ...JAN_WHY_COLUMNS.map(([, reason]) => c.janToRakuten.why[reason]),
    c.janToRakuten.found,
    c.paidLookups,
    c.shown,
  ];
  const line = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  const body = rows.map((r) => line([r.kind, r.subKind || '-', r.avoid, r.terms.join(' ') || '-', r.status, ...numbers(r.counts)]));
  const totals = rows.map((r) => numbers(r.counts)).reduce((sum, n) => sum.map((v, i) => v + n[i]), new Array<number>(header.length - 5).fill(0));
  return [line(header), line(header.map(() => '---')), ...body, line(['all', '', '', '', '', ...totals])].join('\n');
}

async function main(): Promise<void> {
  const flags = process.argv.slice(2);
  const limitAt = flags.indexOf('--limit');
  const limit = limitAt >= 0 ? Number(flags[limitAt + 1]) : DEFAULT_LIMIT;
  if (!(Number.isInteger(limit) && limit > 0)) throw new Error('--limit needs a positive integer');
  const campaign = flags.includes('--campaign');
  const rows = await evaluate({ limit, campaign });
  if (!rows) {
    console.log('No shop keys in the environment (RAKUTEN_APPLICATION_ID and RAKUTEN_ACCESS_KEY, or YAHOO_CLIENT_ID); nothing was called.');
    process.exitCode = 1;
    return;
  }
  console.log(`alternatives evaluation ${new Date().toISOString().slice(0, 10)}, limit ${limit}${campaign ? ', campaign ingredients' : ''}, paid lookups off\n`);
  console.log(formatTable(rows));
}

// テストからは evaluate と formatTable だけを読み込む（実行したときだけ main）。
// シンボリックリンク（macOS の /var → /private/var など）から実行しても同じファイルと分かるように実パスで比べる
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1]))).href) await main();
