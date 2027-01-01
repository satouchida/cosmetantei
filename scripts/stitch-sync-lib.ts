/**
 * Stitch Loop への送信（scripts/stitch-sync.mts）の、ネットワークを使わない部分。テスト 324〜326 で確かめる。
 * - 4つの流れ（usage・spend・errors・gate）を、それぞれ Stitch のワークスペースの context 1つにまとめる
 * - 利用者の文章は送らない。もともとログ・利用量の記録に入れていない（src/lib/server/usage.ts）が、
 *   ログの文言は念のため、URL のクエリ・長い数字（バーコードなど）・メールアドレスを伏せ、長さを切る
 */
import { geminiPrice, geminiPriceSchedule, tokenCostMicros, WEB_SEARCH_COST_MICROS, workersAiCostMicros } from '../src/lib/server/prices';

export type StreamId = 'usage' | 'spend' | 'errors' | 'gate' | 'config';
export const STREAM_IDS: readonly StreamId[] = ['usage', 'spend', 'errors', 'gate', 'config'];

/** wrangler.toml [vars] から同期する、秘密ではない運用設定の鍵 */
export const GOVERNANCE_CONFIG_VARS = [
  'GEMINI_MODEL',
  'SPEND_BUDGET_USD',
  'SPEND_PER_CLIENT_USD',
  'SPEND_PER_NEW_SESSION_USD',
  'SPEND_PER_REQUEST_USD',
  'TRUSTED_SITES_MODE',
  'CHAT_GATE_MODE',
  'SEARCH_FILTER_MODE',
  'BRAND_SECOND_OPINION',
] as const;

export type GovernanceConfigVar = (typeof GOVERNANCE_CONFIG_VARS)[number];

/** context の annotations。送り直すとき、同じ流れの context をこれで見つけて上書きする */
export const APP_ANNOTATION = 'cosmetantei';
export const GENERATOR = 'scripts/stitch-sync.mts';

/**
 * 1つの context の data の上限（JSON の UTF-8 のバイト数。日本語は1字3バイト）。stitch には --json の引数で渡すので、
 * Linux の引数1つの上限（128 KiB）より、説明・形・annotations の分（数 KB）を残して小さくする
 */
export const MAX_DATA_BYTES = 100_000;

const utf8Bytes = (text: string) => Buffer.byteLength(text, 'utf8');

/** 送り直さなくなった context が残らないよう、この日数で消えるようにする（毎日送れば延びる） */
export const EXPIRE_DAYS = 14;

/** Analytics Engine の SQL API の1行（cosmetantei_usage。列は src/lib/server/usage.ts の writeDataPoint の blobs・doubles の順） */
export interface UsageRow {
  route: string;
  kind: string;
  task: string;
  model: string;
  outcome: string;
  calls: number;
  prompt_tokens: number;
  output_tokens: number;
  thought_tokens: number;
  cached_tokens: number;
  ms: number;
}

const DIMENSIONS = ['route', 'kind', 'task', 'model', 'outcome'] as const;
const MEASURES = ['calls', 'prompt_tokens', 'output_tokens', 'thought_tokens', 'cached_tokens', 'ms'] as const;

/** 時間の範囲の SQL（Analytics Engine は ISO の時刻の文字列と比べられる） */
export function usageSql(fromIso: string, toIso: string, dimensions: readonly (typeof DIMENSIONS)[number][] = DIMENSIONS): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(fromIso) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(toIso)) {
    throw new Error(`not an ISO UTC time: ${fromIso} / ${toIso}`);
  }
  const blob: Record<(typeof DIMENSIONS)[number], string> = { route: 'blob1', kind: 'blob2', task: 'blob3', model: 'blob4', outcome: 'blob5' };
  const select = dimensions.map((d) => `${blob[d]} AS ${d}`);
  const sums = MEASURES.map((m, i) => `SUM(_sample_interval * double${i + 1}) AS ${m}`);
  return [
    `SELECT ${[...select, ...sums].join(', ')}`,
    'FROM cosmetantei_usage',
    `WHERE timestamp >= toDateTime('${fromIso.slice(0, 19).replace('T', ' ')}') AND timestamp < toDateTime('${toIso.slice(0, 19).replace('T', ' ')}')`,
    `GROUP BY ${dimensions.join(', ')}`,
    'ORDER BY calls DESC',
    'FORMAT JSON',
  ].join('\n');
}

/** SQL API の応答（FORMAT JSON の data）を、数の列を数にした行にする */
export function parseUsageRows(data: unknown): UsageRow[] {
  const rows = (data as { data?: unknown })?.data;
  if (!Array.isArray(rows)) throw new Error('Analytics Engine answer has no data array');
  return rows.map((r: Record<string, unknown>) => {
    const row = {} as Record<string, string | number>;
    for (const d of DIMENSIONS) row[d] = typeof r[d] === 'string' ? (r[d] as string) : '';
    for (const m of MEASURES) {
      const n = Number(r[m] ?? 0);
      row[m] = Number.isFinite(n) ? n : 0;
    }
    return row as unknown as UsageRow;
  });
}

/**
 * 1行の金額の見積もり（マイクロドル）。spend-cap.ts の精算と同じ単価（src/lib/server/prices.ts）で数える。
 * - capped・cache_hit は有料の呼び出しをしていないので 0
 * - Web 検索は、失敗しても確保した額を返さないので、ok と error を数える
 * - Workers AI は入力トークン数を文字数とみなす（workers-ai.ts の見積もりと同じ）
 */
export function estimateCostMicros(row: UsageRow, now: number): number {
  if (row.outcome === 'capped' || row.outcome === 'cache_hit') return 0;
  if (row.kind === 'gemini') {
    const price = geminiPrice(row.model, now);
    const cached = Math.min(row.prompt_tokens, row.cached_tokens);
    return (
      tokenCostMicros(row.prompt_tokens - cached, price.input) +
      tokenCostMicros(cached, price.cachedInput) +
      tokenCostMicros(row.output_tokens + row.thought_tokens, price.output)
    );
  }
  if (row.kind === 'workers_ai') {
    // 行は呼び出しの合計。表に無いモデルは1回ごとに出力の分を足すので、1回分の見積もりに回数を掛ける
    if (row.calls <= 0) return 0;
    return Math.round(workersAiCostMicros(row.model, row.prompt_tokens / row.calls) * row.calls);
  }
  if (row.kind === 'web_search') {
    const each = WEB_SEARCH_COST_MICROS[row.model as keyof typeof WEB_SEARCH_COST_MICROS];
    return each === undefined ? 0 : Math.round(each * row.calls);
  }
  return 0;
}

const usd = (micros: number) => Math.round(micros) / 1_000_000;

/** estimateCostMicros が単価を知らずに 0 にした行（Gemini・Workers AI の表に無いモデルは高めの単価で数えるので入らない） */
const isUnpriced = (r: UsageRow) =>
  r.kind === 'web_search' && r.outcome !== 'capped' && r.outcome !== 'cache_hit' && !(r.model in WEB_SEARCH_COST_MICROS);

/** usage の流れの data：直近 24 時間の、route・kind・task・model・outcome ごとの合計と見積もりの金額 */
export function usageSnapshot(rows: UsageRow[], window: { from: string; to: string }, now: number) {
  const micros = rows.map((r) => estimateCostMicros(r, now));
  const withCost = rows.map((r, i) => ({ ...r, ms: Math.round(r.ms), est_cost_usd: usd(micros[i]) }));
  return {
    window,
    totals: {
      calls: Math.round(rows.reduce((t, r) => t + r.calls, 0)),
      est_cost_usd: usd(micros.reduce((t, m) => t + m, 0)),
      // 単価の表に無い Web 検索の提供元（0 ドルで数えた呼び出し）。prices.ts に足す合図
      unpriced_calls: Math.round(rows.filter(isUnpriced).reduce((t, r) => t + r.calls, 0)),
    },
    rows: withCost,
  };
}

/** wrangler.toml の SPEND_BUDGET_USD（"1日/1か月"）。読めなければ null */
export function parseBudget(text: string | undefined): { day: number; month: number } | null {
  const m = (text ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  return m ? { day: Number(m[1]), month: Number(m[2]) } : null;
}

/** UTC の今日の始まりと今月の始まり（spend-cap.ts と同じ区切り） */
export function utcPeriodStarts(now: number): { day: string; month: string } {
  const d = new Date(now);
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const month = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  return { day: day.toISOString(), month: month.toISOString() };
}

/**
 * spend の流れの data：今日・今月の見積もりの合計と予算の割合、種類ごとの内訳。
 * Durable Object（SPEND_CAP）の数ではなく利用量の記録からの見積もりなので、確保中の額は入らない
 */
export function spendSnapshot(
  day: UsageRow[],
  month: UsageRow[],
  budget: { day: number; month: number } | null,
  now: number,
  tightenAfterShare: number | null
) {
  const period = (rows: UsageRow[], limit: number | undefined) => {
    const byKind: Record<string, { calls: number; capped: number; micros: number }> = {};
    let micros = 0;
    for (const r of rows) {
      const cost = estimateCostMicros(r, now);
      micros += cost;
      const k = (byKind[r.kind] ??= { calls: 0, capped: 0, micros: 0 });
      k.calls += Math.round(r.calls);
      if (r.outcome === 'capped') k.capped += Math.round(r.calls);
      k.micros += cost;
    }
    const spent = usd(micros);
    return {
      est_cost_usd: spent,
      budget_usd: limit ?? null,
      budget_share: limit ? Math.round((spent / limit) * 1000) / 1000 : null,
      by_kind: Object.fromEntries(
        Object.entries(byKind).map(([kind, k]) => [kind, { calls: k.calls, capped: k.capped, est_cost_usd: usd(k.micros) }])
      ),
    };
  };
  const today = period(day, budget?.day);
  return {
    as_of: new Date(now).toISOString(),
    today: {
      ...today,
      // spend-cap.ts：今日の合計が予算のこの割合を超えると、利用者ごとの上限を下げる
      tightened: tightenAfterShare !== null && today.budget_share !== null ? today.budget_share >= tightenAfterShare : null,
    },
    month: period(month, budget?.month),
  };
}

/** Workers Logs の1件（telemetry/query の events.events のうち、使う所だけ） */
export interface LogEvent {
  timestamp?: number;
  $metadata?: { level?: string; message?: string; error?: string; trigger?: string };
  $workers?: { eventType?: string; outcome?: string };
}

/** URL はホストと最初のパスの区切りまでにする（パス・クエリに検索語や商品名が入り得るので） */
function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    const first = u.pathname.split('/')[1] ?? '';
    const rest = u.pathname.length > first.length + 1 || u.search || u.hash;
    return `${u.origin}/${first}${rest ? '/…' : ''}`;
  } catch {
    return '<url>';
  }
}

/**
 * ログの文言から、利用者に結びつき得る部分を伏せ、長さを切る。
 * アプリはログに利用者の文章を出さない（src/lib/server/usage.ts）。これは念のための2重の守り。
 * アプリ自身のログの文言はどれも ASCII なので、ASCII でない文字の並び（商品名・成分名・利用者の文章が混ざったもの）は
 * <text> にする（maskUrl の付ける … は残す）。IP アドレスと、鍵やセッション ID のような長い英数字の並びも伏せる
 */
export function sanitizeMessage(text: string, max = 300): string {
  const cleaned = text
    .replace(/https?:\/\/[^\s"'<>]+/g, maskUrl)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b|\b(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{1,4}\b/gi, '<ip>')
    .replace(/[A-Za-z0-9_\-+=]{24,}/g, '<token>')
    .replace(/[^\x00-\x7F…]+/g, '<text>')
    .replace(/\d{8,}/g, '<digits>')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

/** まとめる鍵：数・16進・ハッシュの違いを無視した文言 */
export function messageKey(text: string): string {
  return text
    .replace(/\b[0-9a-f]{8,}\b/gi, '#')
    .replace(/\d+(\.\d+)?/g, 'N')
    .slice(0, 160);
}

/**
 * errors の流れの data：error・warn のログを、文言の形ごとに数える。
 * [trusted-sites] の行（ホスト名と判定だけ）は、信頼するサイトの判定の数として別にまとめる
 */
export function errorSnapshot(events: LogEvent[], trusted: LogEvent[], window: { from: string; to: string }, maxGroups = 100) {
  const groups = new Map<string, { level: string; count: number; first_seen: string; last_seen: string; sample: string; triggers: Set<string> }>();
  for (const e of events) {
    const level = e.$metadata?.level ?? 'unknown';
    const raw = e.$metadata?.message || e.$metadata?.error || '';
    if (!raw) continue;
    const sample = sanitizeMessage(raw);
    const key = `${level}|${messageKey(sample)}`;
    const at = new Date(e.timestamp ?? 0).toISOString();
    const g = groups.get(key);
    if (g) {
      g.count += 1;
      if (at < g.first_seen) g.first_seen = at;
      if (at > g.last_seen) g.last_seen = at;
    } else {
      groups.set(key, { level, count: 1, first_seen: at, last_seen: at, sample, triggers: new Set() });
    }
    // trigger は「POST /api/products/search」のような要求の行。アプリの道はどれも3段までなので、4段目より後とクエリは落とす
    const trigger = e.$metadata?.trigger ?? e.$workers?.eventType;
    if (trigger) {
      const short = trigger.replace(/(\s\/[^/\s?#]*(?:\/[^/\s?#]*){0,2})[^\s]*/, '$1');
      groups.get(key)!.triggers.add(sanitizeMessage(short, 60));
    }
  }
  const sorted = [...groups.values()].sort((a, b) => b.count - a.count || (a.last_seen < b.last_seen ? 1 : -1));

  const sites: Record<string, { trusted: number; untrusted: number }> = {};
  for (const e of trusted) {
    const m = (e.$metadata?.message ?? '').match(/^\[trusted-sites\] (\{.*\})$/);
    if (!m) continue;
    try {
      const v = JSON.parse(m[1]) as { trusted?: unknown; host?: unknown };
      if (typeof v.host !== 'string') continue;
      const s = (sites[v.host] ??= { trusted: 0, untrusted: 0 });
      if (v.trusted === true) s.trusted += 1;
      else s.untrusted += 1;
    } catch {
      // 形の違う行は数えない
    }
  }
  const hosts = Object.entries(sites)
    .map(([host, v]) => ({ host, ...v }))
    .sort((a, b) => b.untrusted + b.trusted - (a.untrusted + a.trusted));

  return {
    window,
    totals: {
      events: events.length,
      error: events.filter((e) => e.$metadata?.level === 'error').length,
      warn: events.filter((e) => e.$metadata?.level === 'warn').length,
      groups: sorted.length,
    },
    groups: sorted.slice(0, maxGroups).map((g) => ({ ...g, triggers: [...g.triggers].sort() })),
    trusted_sites: { lines: trusted.length, hosts: hosts.slice(0, maxGroups) },
  };
}

/** gate-report.json（tests/gate/gate.ts の schema cosmetantei-gate/1）のうち、送る所 */
export function gateSnapshot(report: unknown) {
  const r = report as Record<string, unknown> | null;
  if (!r || r.schema !== 'cosmetantei-gate/1') throw new Error('not a cosmetantei-gate/1 report');
  const checks = Array.isArray(r.checks) ? (r.checks as Record<string, unknown>[]) : [];
  return {
    verdict: r.verdict,
    pass: r.pass,
    complete: r.complete,
    exit_code: r.exit_code,
    commit: r.commit,
    base: r.base,
    duration_ms: r.duration_ms,
    review_required: r.review_required,
    checks: checks.map((c) => ({
      id: c.id,
      pass: c.pass,
      metric: c.metric,
      value: c.value,
      error: c.error ?? null,
      duration_ms: c.duration_ms,
    })),
  };
}

/**
 * tests/evals/*.jsonl のラベル付きの組の大きさ（評価の組が減っていないかを見るため）。
 * 1行が1つのグループ（{group, label, items: [...]}）
 */
export function evalSetSummary(name: string, jsonl: string) {
  const labels: Record<string, number> = {};
  let groups = 0;
  let items = 0;
  let invalid = 0;
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line) as { label?: unknown; items?: unknown };
      const n = Array.isArray(v.items) ? v.items.length : 0;
      const key = typeof v.label === 'string' ? v.label : 'unlabelled';
      groups += 1;
      items += n;
      labels[key] = (labels[key] ?? 0) + n;
    } catch {
      invalid += 1;
    }
  }
  return { name, groups, items, labels, ...(invalid ? { invalid_lines: invalid } : {}) };
}

/** wrangler.toml の [vars] セクションにある KEY = "value" の行を読む */
export function parseWranglerVars(toml: string): Record<string, string> {
  const vars: Record<string, string> = {};
  let inVars = false;
  for (const line of toml.split(/\r?\n/)) {
    const section = line.match(/^\s*\[([^\]]+)\]\s*(?:#.*)?$/);
    if (section) {
      inVars = section[1].trim() === 'vars';
      continue;
    }
    if (!inVars) continue;
    const kv = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"([^"]*)"\s*(?:#.*)?$/);
    if (kv) vars[kv[1]] = kv[2];
  }
  return vars;
}

/**
 * config の流れの data：wrangler.toml [vars] の運用設定（モデル・予算上限・機能フラグ）と、
 * src/lib/server/prices.ts の現在および今後の単価段階（秘密情報は含めない）
 */
export function configSnapshot(vars: Record<string, string | undefined>, now: number) {
  const picked = {} as Record<GovernanceConfigVar, string | null>;
  const missingVars: GovernanceConfigVar[] = [];
  for (const key of GOVERNANCE_CONFIG_VARS) {
    const raw = vars[key]?.trim();
    if (raw) {
      picked[key] = raw;
    } else {
      picked[key] = null;
      missingVars.push(key);
    }
  }
  const model = picked.GEMINI_MODEL;
  const schedule = model ? geminiPriceSchedule(model, now) : null;
  return {
    as_of: new Date(now).toISOString(),
    model,
    pricing: schedule
      ? {
          model: schedule.model,
          known: schedule.known,
          unit: 'usd_per_1m_tokens',
          active: schedule.active,
          upcoming: schedule.upcoming,
        }
      : null,
    spend_budget: parseBudget(picked.SPEND_BUDGET_USD ?? undefined),
    vars: picked,
    missing_vars: missingVars,
  };
}

/**
 * data を MAX_DATA_BYTES に収める。長い配列（rows・groups・hosts・checks）の後ろから削り、truncated に削った数を残す
 */
export function fitData<T extends Record<string, unknown>>(data: T, max = MAX_DATA_BYTES): T & { truncated?: Record<string, number> } {
  const copy = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  const truncated: Record<string, number> = {};
  const arrays = (): { path: string; holder: Record<string, unknown>; key: string }[] => {
    const out: { path: string; holder: Record<string, unknown>; key: string }[] = [];
    const walk = (o: Record<string, unknown>, prefix: string) => {
      for (const [k, v] of Object.entries(o)) {
        if (Array.isArray(v) && v.length > 0) out.push({ path: `${prefix}${k}`, holder: o, key: k });
        else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v as Record<string, unknown>, `${prefix}${k}.`);
      }
    };
    walk(copy, '');
    return out.sort((a, b) => (b.holder[b.key] as unknown[]).length - (a.holder[a.key] as unknown[]).length);
  };
  const size = () => utf8Bytes(JSON.stringify({ ...copy, truncated }));
  while (size() > max) {
    const longest = arrays()[0];
    if (!longest) throw new Error(`data does not fit in ${max} bytes even with every list emptied`);
    const list = longest.holder[longest.key] as unknown[];
    const drop = Math.max(1, Math.ceil(list.length / 4));
    list.splice(list.length - drop, drop);
    truncated[longest.path] = (truncated[longest.path] ?? 0) + drop;
  }
  return (Object.keys(truncated).length ? { ...copy, truncated } : copy) as T & { truncated?: Record<string, number> };
}

/** 流れごとの、Stitch に送る説明（事実だけ）とデータの形 */
export const STREAM_META: Record<StreamId, { dataSource: string; description: string; schema: string }> = {
  usage: {
    dataSource: 'cosmetantei usage records (Workers Analytics Engine)',
    description:
      'Paid-call usage of the cosmetantei app (cosmetantei.app) over the last 24 hours, one row per route, kind, task, model and outcome. ' +
      'kind is gemini, workers_ai or web_search; outcome is ok, error, capped, cache_hit, recitation, blocked or truncated. ' +
      'est_cost_usd is an estimate from token counts at the current prices in src/lib/server/prices.ts (Workers AI is priced from the recorded input tokens with the spend cap\'s per-character formula; calls that errored record no tokens and count as 0 here, although the spend cap reserves for them; web-search providers missing from the price list count as 0 and are counted in unpriced_calls). No user text is recorded.',
    schema:
      '{generated_at, window:{from,to: ISO UTC}, totals:{calls, est_cost_usd, unpriced_calls}, rows:[{route, kind, task, model, outcome, calls, prompt_tokens, output_tokens, thought_tokens, cached_tokens, ms (summed), est_cost_usd}], truncated?: {list: dropped}}',
  },
  spend: {
    dataSource: 'cosmetantei spend estimate (Workers Analytics Engine + SPEND_BUDGET_USD)',
    description:
      'Estimated paid-call spend of the cosmetantei app for the current UTC day and month, against the budget in wrangler.toml (SPEND_BUDGET_USD, day/month in USD). ' +
      'Estimated from usage records, not read from the SPEND_CAP Durable Object, so reservations in flight are not included. ' +
      'tightened says whether today has passed SPEND_TIGHTEN_AFTER_SHARE, after which per-client limits drop to SPEND_TIGHTENED_PERCENT.',
    schema:
      '{generated_at, as_of, today:{est_cost_usd, budget_usd, budget_share, tightened, by_kind:{<kind>:{calls, capped, est_cost_usd}}}, month:{est_cost_usd, budget_usd, budget_share, by_kind}}',
  },
  errors: {
    dataSource: 'cosmetantei Workers Logs (error and warn levels)',
    description:
      'Error and warning log lines of the cosmetantei Worker over the last 24 hours, grouped by message shape (numbers and hashes ignored), with counts and first/last time seen. ' +
      'Messages are cut to 300 characters; URLs are cut to host and first path segment; email addresses, IP addresses, long token-like strings, non-ASCII text (such as Japanese product names) and long digit runs are masked. ' +
      'trusted_sites counts the [trusted-sites] lines (source host and whether it is on the trusted list).',
    schema:
      '{generated_at, window:{from,to}, totals:{events, error, warn, groups, events_in_window, trusted_sites_lines_in_window}, groups:[{level, count, first_seen, last_seen, sample, triggers[]}], trusted_sites:{lines, hosts:[{host, trusted, untrusted}]}, truncated?}',
  },
  gate: {
    dataSource: 'cosmetantei quality gate (pnpm gate) and labelled eval sets',
    description:
      'Latest result of the cosmetantei quality gate (pnpm gate: integrity, typecheck, lint, tests, invariants, golden; each check passes only when its value is 0) on the main branch, ' +
      'plus the size and label counts of the labelled evaluation sets in tests/evals.',
    schema:
      '{generated_at, gate:{verdict, pass, complete, exit_code, commit, base, duration_ms, review_required, checks:[{id, pass, metric, value, error, duration_ms}]}, eval_sets:[{name, groups, items, labels:{<label>: item count}}]}',
  },
  config: {
    dataSource: 'cosmetantei production config (wrangler.toml + prices.ts)',
    description:
      'Non-secret production governance configuration from wrangler.toml [vars] (active Gemini model, spend caps, feature-flag modes) ' +
      'and the active and upcoming Gemini pricing steps from src/lib/server/prices.ts (USD per 1M tokens).',
    schema:
      '{generated_at, as_of, model, pricing:{model, known, unit, active:{date, input, cachedInput, output}, upcoming:[{date, input, cachedInput, output}]}|null, spend_budget:{day, month}|null, vars:{GEMINI_MODEL, SPEND_BUDGET_USD, SPEND_PER_CLIENT_USD, SPEND_PER_NEW_SESSION_USD, SPEND_PER_REQUEST_USD, TRUSTED_SITES_MODE, CHAT_GATE_MODE, SEARCH_FILTER_MODE, BRAND_SECOND_OPINION}, missing_vars:string[]}',
  },
};

/** context の本文（stitch create/edit context --json に渡す形） */
export function contextBody(stream: StreamId, data: Record<string, unknown>, now: number, extraAnnotations: Record<string, string> = {}) {
  const meta = STREAM_META[stream];
  return {
    dataSource: meta.dataSource,
    description: meta.description,
    schema: meta.schema,
    data: fitData({ generated_at: new Date(now).toISOString(), ...data }),
    annotations: { app: APP_ANNOTATION, stream, generator: GENERATOR, ...extraAnnotations },
    expireTime: new Date(now + EXPIRE_DAYS * 86_400_000).toISOString(),
  };
}

/** stitch find contexts --json の答えの一覧。形が分からなければ null（create で重複を作らないよう、呼ぶ側が止める） */
export function listContexts(answer: unknown): unknown[] | null {
  const root = answer as Record<string, unknown> | null;
  const inner = (root?.data ?? root) as Record<string, unknown> | unknown[] | null;
  if (Array.isArray(inner)) return inner;
  for (const key of ['contexts', 'items']) {
    const list = (inner as Record<string, unknown> | null)?.[key];
    if (Array.isArray(list)) return list;
  }
  return null;
}

/**
 * stitch の出力（--format=json）を読む。0 以外で終わった・JSON でない・success: false・error があるときは例外。
 * label は「stitch create context」のような、どの呼び出しかの名前
 */
export function readStitchAnswer(label: string, stdout: string, exitedNonZero: boolean, stderr = ''): unknown {
  let answer: { success?: unknown; error?: { code?: unknown; message?: unknown } } | null = null;
  try {
    answer = JSON.parse(stdout);
  } catch {
    // 下で、終わり方に合わせて例外にする
  }
  if (answer === null || typeof answer !== 'object') {
    throw new Error(`${label}${exitedNonZero ? ' failed' : ''}: output is not JSON: ${(stdout.trim() || stderr).slice(0, 300)}`);
  }
  if (exitedNonZero || answer.success === false || answer.error) {
    throw new Error(`${label}: ${String(answer.error?.code ?? 'exit')} ${String(answer.error?.message ?? stderr).slice(0, 300)}`.trim());
  }
  return answer;
}

/**
 * stitch find contexts の答えに続きがあるか（あれば、見つからなかった流れを create すると重複し得る）。
 * 0.14.1 の答えは {data: {items, returnedCount, isTruncated}}。nextPageToken の形にも備える
 */
export function hasMorePages(answer: unknown): boolean {
  const root = answer as Record<string, unknown> | null;
  const data = root?.data as Record<string, unknown> | null | undefined;
  const inner = data && !Array.isArray(data) ? data : undefined;
  if (inner?.isTruncated === true || root?.isTruncated === true) return true;
  const token = inner?.nextPageToken ?? root?.nextPageToken;
  return typeof token === 'string' && token.length > 0;
}

/**
 * stitch find contexts --json の答えから、この流れの context の ID を探す。
 * 一覧（と get context）の答えには annotations が入らない（0.14.1 で確かめた）ので、流れごとに違う dataSource でも見分ける。
 * STREAM_META の dataSource を変えると、次の回は新しい context を作る（古い方は EXPIRE_DAYS で消える）
 */
export function findContextId(answer: unknown, stream: StreamId): string | null {
  for (const item of listContexts(answer) ?? []) {
    const c = item as { id?: unknown; name?: unknown; dataSource?: unknown; annotations?: Record<string, unknown> };
    const tagged = c.annotations?.app === APP_ANNOTATION && c.annotations?.stream === stream;
    if (!tagged && c.dataSource !== STREAM_META[stream].dataSource) continue;
    if (typeof c.id === 'string' && c.id) return c.id;
    if (typeof c.name === 'string' && c.name) return c.name.split('/').pop() || null;
  }
  return null;
}
