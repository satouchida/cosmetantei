/**
 * 有料の呼び出しの上限（全体で厳密に数える）の計算部分。Cloudflare に依存しない
 * - Durable Object（src/worker/spend-cap-object.ts）が、全世界で1つのインスタンスでこれを使う
 * - Durable Object が無い環境（next dev・テスト）では、アイソレートごとのメモリ版が使う
 * - 金額はマイクロドル（1 USD = 1,000,000）の整数で数える
 * docs/walkthroughs/2026-10-14-cost-tracking.md の「Strict cap」と「Budget」
 */

// rakuten_api・yahoo_api はお店の API（無料）。金額は 0 で、1分あたりの件数だけを全体で数える（1秒に1回までの規約）
export const SPEND_BUCKETS = ['web_search', 'gemini', 'workers_ai', 'rakuten_api', 'yahoo_api', 'open_beauty_facts'] as const;
export type SpendBucket = (typeof SPEND_BUCKETS)[number];

export interface SpendLimits {
  /** この種類の呼び出しの、直近60秒の件数 */
  perMinute: number;
  /** 全種類の合計金額の、UTC の1日あたりの上限（マイクロドル） */
  dayMicros: number;
  /** 全種類の合計金額の、UTC の1か月あたりの上限（マイクロドル） */
  monthMicros: number;
  /**
   * 今日の全体の合計がこの金額に達したら、利用者ごとの上限を tightenedPercent % に下げる（多くの IP を使う利用者が
   * 予算を使い切っても、残りを多くの利用者で分けられるように）。無ければ下げない
   */
  tightenAfterMicros?: number;
  /** 下げた後の、利用者ごとの上限の割合（0〜100） */
  tightenedPercent?: number;
}

/**
 * 利用者ごとの1日の上限（全種類の合計金額、UTC）。1回の呼び出しに複数付けられ、どれか1つでも超えれば断る
 * （IP・IPv4 の /24・クラウドの事業者・確認済みのセッション。src/lib/server/spend-cap.ts）
 */
export interface ClientLimit {
  key: string;
  dayMicros: number;
  /** 全体の合計が多くなっても下げない上限（運営者。src/lib/server/owner.ts） */
  fixed?: true;
  /** 上限を下げたときも、これより下にはしない下限（マイクロドル。dayMicros より大きくはならない） */
  tightenedFloorMicros?: number;
}

/** 1回の呼び出しに付けられる利用者の上限の数 */
export const MAX_CLIENT_LIMITS = 4;

/** 呼び出しを数えた日と月（後で実際の金額に直すときに、同じ日・月の合計だけを直す） */
export interface SpendPeriod {
  day: string;
  month: string;
}

export interface SpendDecision {
  allowed: boolean;
  /** 断った理由（client: 利用者ごとの1日の上限 / tightened: 混雑時に下げた利用者ごとの上限） */
  reason?: 'minute' | 'day' | 'month' | 'client' | 'tightened';
  /** この呼び出しを含めた、この種類の直近60秒の件数（断ったときは含めない） */
  minuteCount: number;
  /** この呼び出しを含めた、今日（UTC）の合計金額（断ったときは含めない） */
  dayMicros: number;
  /** この呼び出しを含めた、今月（UTC）の合計金額（断ったときは含めない） */
  monthMicros: number;
  period: SpendPeriod;
}

/** 保存する合計金額 */
export interface SpentTotals {
  day: string;
  dayMicros: number;
  month: string;
  monthMicros: number;
}

/** 保存する値（合計金額または利用者ごとの合計） */
export type SpendStoreValue = SpentTotals | number;

/** 合計金額の保存先（Durable Object のストレージ、またはメモリ） */
export interface SpendStore {
  get(key: string): Promise<SpentTotals | undefined>;
  /** 利用者ごとのその日の合計金額をまとめて読む（キーは clientKey()）。無いキーは Map に含めない */
  getClients(keys: string[]): Promise<Map<string, number>>;
  /** 合計金額と利用者ごとの合計を1回の原子的な書き込みで保存する */
  putBatch(entries: Record<string, SpendStoreValue>): Promise<void>;
  /** 日が変わったときに、keepPrefix で始まらない（前の日の）利用者キーの削除を予約する */
  scheduleCleanup?(keepPrefix: string): Promise<void>;
}

/** 利用者ごとの合計のキー（日ごとに分け、前の日の分はまとめて消す） */
export function clientKey(day: string, client: string): string {
  return `client:${day}:${client}`;
}

const MINUTE_MS = 60_000;
const TOTALS_KEY = 'spent';
/** メモリに写しを持つ利用者の数（超えたら最後に使ったのが古い利用者から忘れる。ストレージには残る） */
const MAX_TRACKED_CLIENTS = 20_000;
/** 利用者のキーの長さの上限（「ip:」と IPv6 の /48 など） */
const MAX_CLIENT_KEY_LENGTH = 64;

export function isClientKey(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_CLIENT_KEY_LENGTH;
}

/** 利用者の上限の一覧（数が上限以内で、キーが重ならない） */
export function isClientLimits(v: unknown): v is ClientLimit[] {
  return (
    Array.isArray(v) &&
    v.length <= MAX_CLIENT_LIMITS &&
    // 下げない上限（fixed）は運営者のキーだけ
    v.every(
      (c) =>
        !!c &&
        isClientKey(c.key) &&
        isCount(c.dayMicros) &&
        (c.fixed === undefined || (c.fixed === true && c.key === 'owner')) &&
        (c.tightenedFloorMicros === undefined || isCount(c.tightenedFloorMicros))
    ) &&
    new Set(v.map((c) => c.key)).size === v.length
  );
}

/** 精算で直す利用者のキーの一覧 */
export function isClientKeys(v: unknown): v is string[] {
  return Array.isArray(v) && v.length <= MAX_CLIENT_LIMITS && v.every(isClientKey) && new Set(v).size === v.length;
}

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function utcMonth(now: number): string {
  return new Date(now).toISOString().slice(0, 7);
}

export function isSpendBucket(v: unknown): v is SpendBucket {
  return typeof v === 'string' && (SPEND_BUCKETS as readonly string[]).includes(v);
}

const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

export function isSpendLimits(v: unknown): v is SpendLimits {
  const l = v as SpendLimits;
  return (
    !!l &&
    isCount(l.perMinute) &&
    isCount(l.dayMicros) &&
    isCount(l.monthMicros) &&
    (l.tightenAfterMicros === undefined || isCount(l.tightenAfterMicros)) &&
    (l.tightenedPercent === undefined || (isCount(l.tightenedPercent) && l.tightenedPercent <= 100))
  );
}

export function isSpendPeriod(v: unknown): v is SpendPeriod {
  const p = v as SpendPeriod;
  return !!p && typeof p.day === 'string' && typeof p.month === 'string';
}

/**
 * 呼び出しの前に見積もり金額を確保し、上限内なら使う（失敗した呼び出しも数える）。
 * 呼び出しの後で settle により実際の金額に直す。
 * 同じインスタンスへの依頼は自分で1つずつ処理する（読んで足して書く間に、ほかの依頼を割り込ませない）
 */
export class SpendCounter {
  /** 種類ごとの直近60秒の呼び出し時刻。再起動で消えてよい（1分の上限は短い急増を止めるためのもの） */
  private recent = new Map<SpendBucket, number[]>();

  /**
   * 利用者ごとの今日（UTC）の合計金額の写し（キーは clientKey()）。もとはストレージにあり、使われていない間に
   * Durable Object が止まって写しが消えても、ゆっくり呼び出す利用者の合計がゼロに戻らない
   */
  private clients = new Map<string, number>();
  /** 合計金額の写し（インスタンスの最初の有料呼び出しでストレージから読み、書き込み成功時に更新する） */
  private cachedTotals: SpentTotals | undefined;
  private totalsLoaded = false;
  /** 前の日の利用者の合計の削除を予約した日 */
  private cleanedDay = '';

  /** 前の依頼の終わり（次の依頼はこの後に始める） */
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private store: SpendStore) {}

  consume(
    bucket: SpendBucket,
    limits: SpendLimits,
    costMicros: number,
    now: number,
    clients: ClientLimit[] = []
  ): Promise<SpendDecision> {
    return this.queue(() => this.consumeOne(bucket, limits, costMicros, now, clients));
  }

  /** 確保した金額を実際の金額に直す（deltaMicros = 実際 − 見積もり）。日・月が変わっていればその合計は直さない */
  settle(deltaMicros: number, period: SpendPeriod, now: number, clients: string[] = []): Promise<SpentTotals> {
    return this.queue(() => this.settleOne(deltaMicros, period, now, clients));
  }

  /** ストレージへの書き込みが失敗したら、メモリ上の写しを破棄して次回ストレージから読み直す */
  private invalidateCache(): void {
    this.totalsLoaded = false;
    this.cachedTotals = undefined;
    this.clients.clear();
    this.cleanedDay = '';
  }

  /** 複数の利用者のその日の合計金額（写し → 未取得分だけまとめてストレージから読む） */
  private async loadClients(clients: string[], day: string): Promise<number[]> {
    if (clients.length === 0) return [];
    const keys = clients.map((c) => clientKey(day, c));
    const missing: string[] = [];
    for (const key of keys) {
      if (!this.clients.has(key) && !missing.includes(key)) missing.push(key);
    }
    if (missing.length > 0) {
      const fetched = await this.store.getClients(missing);
      for (const key of missing) {
        this.remember(key, fetched.get(key) ?? 0);
      }
    }
    return keys.map((key) => this.clients.get(key) ?? 0);
  }

  /** 写しに入れる（Map の順番を「最後に使った順」にし、多すぎれば古いものから忘れる。ストレージには残る） */
  private remember(key: string, micros: number): void {
    this.clients.delete(key);
    this.clients.set(key, micros);
    while (this.clients.size > MAX_TRACKED_CLIENTS) {
      const oldest = this.clients.keys().next().value;
      if (oldest === undefined) break;
      this.clients.delete(oldest);
    }
  }

  /** 日が変わったら、前の日の利用者の合計をメモリから消し、ストレージの削除を予約する（ライブの要求を止めない） */
  private async cleanOldClients(day: string): Promise<void> {
    if (this.cleanedDay === day) return;
    const prefix = clientKey(day, '');
    for (const key of this.clients.keys()) if (!key.startsWith(prefix)) this.clients.delete(key);
    await this.store.scheduleCleanup?.(prefix);
    this.cleanedDay = day;
  }

  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async totals(now: number): Promise<SpentTotals> {
    if (!this.totalsLoaded) {
      this.cachedTotals = await this.store.get(TOTALS_KEY);
      this.totalsLoaded = true;
    }
    const saved = this.cachedTotals;
    const day = utcDay(now);
    const month = utcMonth(now);
    return {
      day,
      dayMicros: saved?.day === day ? saved.dayMicros : 0,
      month,
      monthMicros: saved?.month === month ? saved.monthMicros : 0,
    };
  }

  private async consumeOne(
    bucket: SpendBucket,
    limits: SpendLimits,
    costMicros: number,
    now: number,
    clients: ClientLimit[]
  ): Promise<SpendDecision> {
    const recent = (this.recent.get(bucket) ?? []).filter((t) => now - t < MINUTE_MS);
    this.recent.set(bucket, recent);
    // 金額 0 の呼び出し（お店の API・Open Beauty Facts）は件数だけを数え、ストレージの読み書きをしない
    if (costMicros <= 0) {
      const period = { day: utcDay(now), month: utcMonth(now) };
      if (recent.length >= limits.perMinute) {
        return { allowed: false, reason: 'minute', minuteCount: recent.length, dayMicros: 0, monthMicros: 0, period };
      }
      recent.push(now);
      return { allowed: true, minuteCount: recent.length, dayMicros: 0, monthMicros: 0, period };
    }
    const t = await this.totals(now);
    const period = { day: t.day, month: t.month };
    await this.cleanOldClients(t.day);
    const globalReason =
      recent.length >= limits.perMinute
        ? 'minute'
        : t.dayMicros + costMicros > limits.dayMicros
        ? 'day'
        : t.monthMicros + costMicros > limits.monthMicros
        ? 'month'
        : undefined;
    if (globalReason) {
      return { allowed: false, reason: globalReason, minuteCount: recent.length, dayMicros: t.dayMicros, monthMicros: t.monthMicros, period };
    }
    const used = await this.loadClients(
      clients.map((c) => c.key),
      t.day
    );
    // 全体の合計が多くなったら、利用者ごとの上限を下げる（下限が指定されていれば dayMicros を上限に守る）
    const tightened = limits.tightenAfterMicros !== undefined && t.dayMicros >= limits.tightenAfterMicros;
    const clientLimit = (c: ClientLimit) => {
      if (!tightened || c.fixed) return c.dayMicros;
      const scaled = Math.floor((c.dayMicros * (limits.tightenedPercent ?? 100)) / 100);
      const floor = c.tightenedFloorMicros !== undefined ? Math.min(c.dayMicros, c.tightenedFloorMicros) : 0;
      return Math.max(scaled, floor);
    };
    if (clients.some((c, i) => used[i] + costMicros > clientLimit(c))) {
      const tightenedRefusal = clients.some(
        (c, i) => used[i] + costMicros > clientLimit(c) && used[i] + costMicros <= c.dayMicros
      );
      return {
        allowed: false,
        reason: tightenedRefusal ? 'tightened' : 'client',
        minuteCount: recent.length,
        dayMicros: t.dayMicros,
        monthMicros: t.monthMicros,
        period,
      };
    }
    const next: SpentTotals = { ...t, dayMicros: t.dayMicros + costMicros, monthMicros: t.monthMicros + costMicros };
    const entries: Record<string, SpendStoreValue> = { [TOTALS_KEY]: next };
    const updatedClients: Array<[string, number]> = [];
    for (const [i, c] of clients.entries()) {
      const key = clientKey(t.day, c.key);
      const value = Math.max(0, used[i] + costMicros);
      entries[key] = value;
      updatedClients.push([key, value]);
    }
    try {
      await this.store.putBatch(entries);
    } catch (err) {
      this.invalidateCache();
      throw err;
    }
    this.cachedTotals = next;
    for (const [key, value] of updatedClients) this.remember(key, value);
    recent.push(now);
    return { allowed: true, minuteCount: recent.length, dayMicros: next.dayMicros, monthMicros: next.monthMicros, period };
  }

  private async settleOne(deltaMicros: number, period: SpendPeriod, now: number, clients: string[]): Promise<SpentTotals> {
    const t = await this.totals(now);
    const sameDay = t.day === period.day;
    const used = sameDay ? await this.loadClients(clients, t.day) : [];
    // 確保が取り消された分で合計が負にならないようにする
    const next: SpentTotals = {
      ...t,
      dayMicros: sameDay ? Math.max(0, t.dayMicros + deltaMicros) : t.dayMicros,
      monthMicros: t.month === period.month ? Math.max(0, t.monthMicros + deltaMicros) : t.monthMicros,
    };
    const entries: Record<string, SpendStoreValue> = { [TOTALS_KEY]: next };
    const updatedClients: Array<[string, number]> = [];
    if (sameDay) {
      for (const [i, client] of clients.entries()) {
        const key = clientKey(t.day, client);
        const value = Math.max(0, used[i] + deltaMicros);
        entries[key] = value;
        updatedClients.push([key, value]);
      }
    }
    try {
      await this.store.putBatch(entries);
    } catch (err) {
      this.invalidateCache();
      throw err;
    }
    this.cachedTotals = next;
    for (const [key, value] of updatedClients) this.remember(key, value);
    return next;
  }
}

/** メモリの保存先（Durable Object が無い環境用） */
export class MemorySpendStore implements SpendStore {
  private data = new Map<string, SpentTotals>();
  private clients = new Map<string, number>();

  async get(key: string) {
    return this.data.get(key);
  }

  async getClients(keys: string[]) {
    const result = new Map<string, number>();
    for (const key of keys) {
      const value = this.clients.get(key);
      if (value !== undefined) result.set(key, value);
    }
    return result;
  }

  async putBatch(entries: Record<string, SpendStoreValue>) {
    for (const [key, value] of Object.entries(entries)) {
      if (typeof value === 'number') this.clients.set(key, value);
      else this.data.set(key, value);
    }
  }

  async scheduleCleanup(keepPrefix: string) {
    for (const key of this.clients.keys()) if (!key.startsWith(keepPrefix)) this.clients.delete(key);
  }
}
