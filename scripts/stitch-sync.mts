/**
 * cosmetantei の運用データを Stitch Loop のワークスペースに送る（流れごとに context 1つを上書きする）。
 *
 *   pnpm exec tsx scripts/stitch-sync.mts --dry-run          集めて、stitch の検証（--dry-run）だけ通す。何も送らない
 *   pnpm exec tsx scripts/stitch-sync.mts                    送る（無ければ create context、あれば edit context）
 *   pnpm exec tsx scripts/stitch-sync.mts --only=gate,spend  一部の流れだけ
 *   pnpm exec tsx scripts/stitch-sync.mts --print            送る本文を表示する
 *
 * 流れ（scripts/stitch-sync-lib.ts の STREAM_META）:
 *   usage  直近 24 時間の有料の呼び出し（Analytics Engine の cosmetantei_usage）
 *   spend  今日・今月の見積もりの金額と SPEND_BUDGET_USD の割合（同じデータから）
 *   errors 直近 24 時間の error・warn のログと [trusted-sites] の数（Workers Logs）
 *   gate   gate-report.json（先に pnpm gate を動かす）と tests/evals のラベル付きの組の大きさ
 *   config wrangler.toml [vars] の運用設定（モデル・予算上限・機能フラグ）と prices.ts の単価予定
 *
 * 環境変数:
 *   CLOUDFLARE_API_TOKEN   usage・spend・errors に必要。権限は Account Analytics Read と Workers Observability Read だけ
 *   CLOUDFLARE_ACCOUNT_ID  省略時は wrangler.toml の [vars] の値
 *   STITCH_API_KEY         CI など、stitch login していないとき
 *   STITCH_WORKSPACE       省略時は .stitch.json（stitch config set workspace …。公開リポジトリなので .gitignore に入れている）
 *   GATE_REPORT            gate-report.json の場所（既定はリポジトリの直下）
 *
 * 終了コード: 0 すべて送れた（--dry-run では検証を通った） / 1 どれかの流れが失敗した / 2 引数の誤り
 */
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  configSnapshot,
  contextBody,
  errorSnapshot,
  evalSetSummary,
  findContextId,
  gateSnapshot,
  hasMorePages,
  listContexts,
  type LogEvent,
  parseBudget,
  parseUsageRows,
  parseWranglerVars,
  readStitchAnswer,
  spendSnapshot,
  STREAM_IDS,
  type StreamId,
  usageSnapshot,
  usageSql,
  utcPeriodStarts,
} from './stitch-sync-lib.ts';

const run = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKER_NAME = 'cosmetantei';
const DAY_MS = 86_400_000;
/** stitch find contexts で読む数。続きのページがあり、ある流れの context が見つからなければ create しない */
const CONTEXT_LIST_LIMIT = 1000;

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const known = new Set(['dry-run', 'print', 'only']);
for (const a of args) {
  const name = a.replace(/^--/, '').split('=')[0];
  if (!a.startsWith('--') || !known.has(name)) {
    console.error(`unknown argument: ${a}\nusage: pnpm exec tsx scripts/stitch-sync.mts [--dry-run] [--print] [--only=${STREAM_IDS.join(',')}]`);
    process.exit(2);
  }
}
const dryRun = flag('dry-run');
const only = option('only')?.split(',').map((s) => s.trim()).filter(Boolean);
if (only?.some((s) => !STREAM_IDS.includes(s as StreamId))) {
  console.error(`--only takes ${STREAM_IDS.join(', ')}`);
  process.exit(2);
}
const streams = (only ?? STREAM_IDS) as StreamId[];

/** wrangler.toml の [vars] の値 */
function wranglerVars(): Record<string, string> {
  return parseWranglerVars(readFileSync(join(ROOT, 'wrangler.toml'), 'utf8'));
}

function wranglerVar(name: string): string | undefined {
  return wranglerVars()[name];
}

async function cloudflare(path: string, init: { body: string; json: boolean }): Promise<unknown> {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN is not set (Account Analytics Read + Workers Observability Read)');
  const account = process.env.CLOUDFLARE_ACCOUNT_ID || wranglerVar('CLOUDFLARE_ACCOUNT_ID');
  if (!account) throw new Error('CLOUDFLARE_ACCOUNT_ID is not set and not in wrangler.toml');
  // 429・5xx は1回だけ、少し待って送り直す
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': init.json ? 'application/json' : 'text/plain' },
      body: init.body,
      signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 5_000));
      continue;
    }
    if (!res.ok) throw new Error(`Cloudflare ${path} answered ${res.status}: ${text.slice(0, 300)}`);
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`Cloudflare ${path} answered non-JSON: ${text.slice(0, 200)}`);
    }
  }
}

const usageRows = async (from: string, to: string) =>
  parseUsageRows(await cloudflare('analytics_engine/sql', { body: usageSql(from, to), json: false }));

/** Workers Logs の events。count はその範囲に合う件数（limit を超えたかどうかが分かる） */
async function logEvents(from: number, to: number, filters: unknown[], needle?: string): Promise<{ events: LogEvent[]; count: number }> {
  const answer = (await cloudflare('workers/observability/telemetry/query', {
    json: true,
    body: JSON.stringify({
      queryId: `stitch-sync-${needle ? 'needle' : 'levels'}`,
      view: 'events',
      timeframe: { from, to },
      limit: 2000,
      parameters: {
        datasets: [],
        filterCombination: 'and',
        filters: [{ key: '$metadata.service', operation: 'eq', type: 'string', value: WORKER_NAME }, ...filters],
        ...(needle ? { needle: { value: needle, isRegex: false, matchCase: true } } : {}),
      },
    }),
  })) as { success?: boolean; errors?: unknown[]; result?: { events?: { events?: LogEvent[]; count?: number } } };
  if (answer.success === false) throw new Error(`telemetry query failed: ${JSON.stringify(answer.errors).slice(0, 300)}`);
  const events = answer.result?.events?.events ?? [];
  return { events, count: answer.result?.events?.count ?? events.length };
}

async function collect(stream: StreamId, now: number): Promise<Record<string, unknown>> {
  const to = new Date(now).toISOString();
  const from = new Date(now - DAY_MS).toISOString();
  switch (stream) {
    case 'usage':
      return usageSnapshot(await usageRows(from, to), { from, to }, now);
    case 'spend': {
      const starts = utcPeriodStarts(now);
      const [day, month] = await Promise.all([usageRows(starts.day, to), usageRows(starts.month, to)]);
      const share = Number(wranglerVar('SPEND_TIGHTEN_AFTER_SHARE'));
      return spendSnapshot(day, month, parseBudget(wranglerVar('SPEND_BUDGET_USD')), now, Number.isFinite(share) ? share : null);
    }
    case 'errors': {
      const levels = { kind: 'group', filterCombination: 'or', filters: ['error', 'warn'].map((value) => ({ key: '$metadata.level', operation: 'eq', type: 'string', value })) };
      const [bad, trusted] = await Promise.all([logEvents(now - DAY_MS, now, [levels]), logEvents(now - DAY_MS, now, [], '[trusted-sites]')]);
      const snapshot = errorSnapshot(bad.events, trusted.events, { from, to });
      return { ...snapshot, totals: { ...snapshot.totals, events_in_window: bad.count, trusted_sites_lines_in_window: trusted.count } };
    }
    case 'gate': {
      const reportPath = process.env.GATE_REPORT || join(ROOT, 'gate-report.json');
      // 報告が無いときは送らない（前の回の結果を null で上書きしない）
      if (!existsSync(reportPath)) throw new Error(`no gate report at ${reportPath}; run pnpm gate first`);
      const gate = gateSnapshot(JSON.parse(readFileSync(reportPath, 'utf8')));
      const dir = join(ROOT, 'tests/evals');
      const evalSets = readdirSync(dir)
        .filter((f) => f.endsWith('.jsonl'))
        .sort()
        .map((f) => evalSetSummary(basename(f, '.jsonl'), readFileSync(join(dir, f), 'utf8')));
      return { gate, eval_sets: evalSets };
    }
    case 'config':
      return configSnapshot(wranglerVars(), now);
  }
}

/** stitch を動かし、JSON の答えを返す。success: false なら例外 */
async function stitch(argv: string[]): Promise<unknown> {
  const label = `stitch ${argv[0]} ${argv[1]}`;
  try {
    const { stdout } = await run('stitch', [...argv, '--format=json', '--color=never', '--quiet'], { maxBuffer: 64 * 1024 * 1024 });
    return readStitchAnswer(label, stdout, false);
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: unknown };
    // 実行できなかった（E2BIG・ENOENT など）か、0 以外で終わった。
    // e.message はコマンド行（--json= の本文ごと）を含むので、公開の CI のログに出さないよう使わない
    const reason = `${e.code !== undefined ? String(e.code) : 'error'}${e.stderr ? `: ${String(e.stderr).slice(0, 300)}` : ''}`;
    if (typeof e.stdout !== 'string') throw new Error(`${label} could not run: ${reason}`);
    return readStitchAnswer(label, e.stdout, true, reason);
  }
}

/** 本文の項目が、stitch create context --schema の受け付ける項目に入っているか（送る前の確認） */
async function checkAgainstSchema(body: Record<string, unknown>): Promise<void> {
  const schema = (await stitch(['create', 'context', '--schema'])) as { properties?: { body?: { properties?: Record<string, unknown>; required?: string[] } } };
  const accepted = schema.properties?.body?.properties;
  if (!accepted) throw new Error('stitch create context --schema has no body.properties');
  const unknownKeys = Object.keys(body).filter((k) => !(k in accepted));
  const missing = (schema.properties?.body?.required ?? []).filter((k) => !(k in body));
  if (unknownKeys.length || missing.length) throw new Error(`context body does not match the schema: unknown ${unknownKeys.join(',') || '-'}, missing ${missing.join(',') || '-'}`);
}

async function main() {
  const now = Date.now();
  const failures: string[] = [];
  let existing: unknown = null;
  if (!dryRun) {
    try {
      existing = await stitch(['find', 'contexts', `--limit=${CONTEXT_LIST_LIMIT}`]);
      // 一覧が読めないまま create すると、毎日同じ流れの context が増える
      if (listContexts(existing) === null) throw new Error('unrecognised `stitch find contexts` answer; refusing to create duplicates');
    } catch (err) {
      console.error(`could not list contexts: ${(err as Error).message}`);
      process.exit(1);
    }
  }

  for (const stream of streams) {
    try {
      const data = await collect(stream, now);
      const body = contextBody(stream, data, now);
      const size = JSON.stringify(body.data).length;
      if (flag('print')) console.log(JSON.stringify(body, null, 2));
      const bodyArg = `--json=${JSON.stringify(body)}`;
      const id = dryRun ? null : findContextId(existing, stream);
      if (!dryRun && !id && hasMorePages(existing)) {
        throw new Error(`no context for this stream in the first ${CONTEXT_LIST_LIMIT} and the list has more pages; refusing to create a duplicate`);
      }
      // 送る前にも、--dry-run と同じ確認をする（CLI・API の形が変わったら、送る前に止まる）
      await checkAgainstSchema(body);
      await stitch(id ? ['edit', 'context', id, bodyArg, '--dry-run'] : ['create', 'context', bodyArg, '--dry-run']);
      if (dryRun) {
        console.log(`${stream}: valid (${size} chars of data${body.data.truncated ? `, truncated ${JSON.stringify(body.data.truncated)}` : ''}); not sent`);
        continue;
      }
      if (id) {
        await stitch(['edit', 'context', id, bodyArg]);
        console.log(`${stream}: updated context ${id} (${size} chars)`);
      } else {
        const created = (await stitch(['create', 'context', bodyArg])) as { data?: { id?: string; name?: string } };
        console.log(`${stream}: created context ${created.data?.id ?? created.data?.name ?? '(id not in answer)'} (${size} chars)`);
      }
    } catch (err) {
      failures.push(stream);
      console.error(`${stream}: FAILED ${(err as Error).message}`);
    }
  }
  if (failures.length) {
    console.error(`failed: ${failures.join(', ')}`);
    process.exit(1);
  }
}

await main();
