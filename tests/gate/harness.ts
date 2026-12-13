/**
 * 品質ゲート（pnpm gate）の共通部分。テスト 1〜2 の確認（invariants.ts・golden.ts）は、これを最初に読み込む。
 *
 * - 外への通信はしない：fetch はいつも 503 を返す（テストと同じ。有料の呼び出し・ネットワークの状態で結果を変えない）
 * - 時刻と乱数を固定する：Date は FIXED_NOW、Math.random は種から作る（同じ入力なら毎回同じ出力）
 * - Cloudflare のバインディング・AI Gateway の設定は使わない（メモリ版に落ちる）
 * - 結果は --out=<file> に JSON で書く（アプリのログが標準出力に混ざっても読めるように）
 *
 * このファイルは、アプリのモジュールより前に読み込むこと（モジュールの読み込み時に時刻・乱数を使うものがあるため）
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

// 時刻の書き方（toLocaleString など）を、動かす機械の時間帯で変えない
process.env.TZ = 'UTC';

/** 固定する現在時刻（2026-12-01T00:00:00Z） */
export const FIXED_NOW = Date.UTC(2026, 11, 1, 0, 0, 0);

const ENV_KEYS_TO_CLEAR = [
  'CLOUDFLARE_ACCOUNT_ID',
  'AI_GATEWAY_ID',
  'CF_AIG_TOKEN',
  'AI_GATEWAY_LOG_PAYLOAD',
  'TURNSTILE_SITE_KEY',
  'TURNSTILE_SECRET_KEY',
  'SEED_SECRET',
  'RAKUTEN_APPLICATION_ID',
  'RAKUTEN_ACCESS_KEY',
  'YAHOO_CLIENT_ID',
  'CHAT_GATE_MODE',
  'SEARCH_FILTER_MODE',
  'TRUSTED_SITES_MODE',
] as const;
for (const key of ENV_KEYS_TO_CLEAR) delete process.env[key];

/** 外への通信の数（503 を返した数。結果には影響しない。確認の報告に書く） */
export let stubbedFetchCalls = 0;
const offlineFetch = (async () => {
  stubbedFetchCalls++;
  return new Response('offline in gate', { status: 503 });
}) as typeof fetch;
globalThis.fetch = offlineFetch;

/** fetch がゲートの外の通信に置き換えられていないか（アプリが fetch を差し替えたら、確認は無効） */
export function fetchIsOffline(): boolean {
  return globalThis.fetch === offlineFetch;
}

/** 種から作る乱数（mulberry32）。返す関数は [0, 1) */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 文字列から 32 ビットの種を作る（確認の名前・事例の名前ごとに違う種） */
export function seedOf(text: string): number {
  return createHash('sha256').update(text).digest().readUInt32LE(0);
}

let appRandom = seededRandom(1);
Math.random = () => appRandom();

/** アプリの Math.random の種を決め直す（事例ごとに呼ぶ） */
export function reseedAppRandom(seed: number): void {
  appRandom = seededRandom(seed);
}

const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(FIXED_NOW);
    else super(...(args as [number]));
  }
  static now(): number {
    return FIXED_NOW;
  }
}
globalThis.Date = FixedDate as DateConstructor;

/** 乱数のヘルパー（確認の入力を作る） */
export class Rng {
  private readonly next: () => number;
  constructor(seed: number) {
    this.next = seededRandom(seed);
  }
  float(): number {
    return this.next();
  }
  /** min 以上 max 以下の整数 */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  bool(p = 0.5): boolean {
    return this.next() < p;
  }
  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }
  /** 重ならずに n 個（list より多ければ全部） */
  sample<T>(list: readonly T[], n: number): T[] {
    const copy = [...list];
    const out: T[] = [];
    while (out.length < n && copy.length > 0) out.push(copy.splice(Math.floor(this.next() * copy.length), 1)[0]);
    return out;
  }
  shuffle<T>(list: readonly T[]): T[] {
    return this.sample(list, list.length);
  }
}

/** 決まった形の JSON（キーの順をそろえ、undefined を落とす）。出力の比べ合わせと sha256 に使う */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonical(value));
}

function canonical(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
    return value;
  }
  // Date は自分のキーを持たないので、そのままでは {} になり、日時の違いを見落とす
  if (value instanceof Date) return { $date: Number.isNaN(value.getTime()) ? 'invalid' : value.toISOString() };
  if (value instanceof Map) return { $map: [...value.entries()].map(([k, v]) => [canonical(k), canonical(v)]) };
  if (value instanceof Set) return { $set: [...value].map(canonical) };
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : canonical(v)));
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined && typeof v !== 'function') out[key] = canonical(v);
  }
  return out;
}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** アプリのログを止める（事例の間だけ）。確認の結果は --out のファイルに書くので、標準出力は使わない */
export async function quietly<T>(fn: () => Promise<T> | T): Promise<T> {
  const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  const mute = () => {};
  Object.assign(console, { log: mute, info: mute, warn: mute, error: mute, debug: mute });
  try {
    return await fn();
  } finally {
    Object.assign(console, saved);
  }
}

/** 事例ごとに、メモリの状態（キャッシュ・保存した製品・有料の呼び出しの数）を最初に戻す */
export async function resetAppState(seed: number): Promise<void> {
  const [{ clearMemoryCacheForTests }, { COSMETICS_DATABASE, resetVerifiedIndexStateForTests }, { resetSpendCap }] =
    await Promise.all([
      import('../../src/lib/server/cache'),
      import('../../src/lib/data/cosmetics-db'),
      import('../../src/lib/server/spend-cap'),
    ]);
  clearMemoryCacheForTests();
  COSMETICS_DATABASE.length = 0;
  resetVerifiedIndexStateForTests();
  resetSpendCap();
  reseedAppRandom(seed);
}

/** 確認の結果（gate.ts が読む形） */
export interface CheckOutput {
  id: string;
  /** 満たすべき数（violations・mismatches）。0 で合格 */
  value: number;
  detail: Record<string, unknown>;
}

/** --out=<file> を読み、結果を書く。--out が無ければ標準出力に書く */
export function writeOutput(output: CheckOutput): void {
  const arg = process.argv.find((a) => a.startsWith('--out='));
  const text = `${JSON.stringify(output, null, 2)}\n`;
  if (arg) writeFileSync(arg.slice('--out='.length), text);
  else process.stdout.write(text);
}
