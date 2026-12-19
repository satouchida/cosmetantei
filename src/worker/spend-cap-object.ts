import {
  clientKey,
  isClientKeys,
  isClientLimits,
  isSpendBucket,
  isSpendLimits,
  isSpendPeriod,
  SpendCounter,
  SpentTotals,
  utcDay,
} from '../lib/server/spend-cap-core';

/**
 * 有料の呼び出しの上限を数える Durable Object（worker.ts から export する）。
 * 有料の呼び出しは名前 "global" の1つのインスタンスを使い、無料の API（楽天・Yahoo!・Open Beauty Facts）は
 * 種類ごとのインスタンス（rate:*）で1分あたりの件数だけを数える。
 * 1日・1か月の合計金額はストレージに保存し（再起動しても消えない）、直近60秒の件数はメモリに持つ。
 * SpendCounter が依頼を1つずつ処理し、Durable Object の入力ゲートもストレージの読み書きの間の割り込みを防ぐ
 */

export interface DurableObjectStorageLike {
  get<T>(key: string): Promise<T | undefined>;
  get<T>(keys: string[]): Promise<Map<string, T>>;
  put<T>(key: string, value: T): Promise<void>;
  put<T>(entries: Record<string, T>): Promise<void>;
  list<T>(options: { prefix: string; limit: number }): Promise<Map<string, T>>;
  delete(keys: string[]): Promise<number>;
  setAlarm(scheduledTime: number | Date): Promise<void>;
}

/** 前の日の利用者の合計を、1回に消す数（Durable Object の delete は1回 128 キーまで） */
const CLEANUP_BATCH = 128;
/** 前の日の利用者の合計を消す alarm を走らせるまでの待ち時間（ms） */
const CLEANUP_ALARM_DELAY_MS = 1_000;

interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
}

export class SpendCapObject {
  private counter: SpendCounter;
  private storage: DurableObjectStorageLike;

  constructor(state: DurableObjectStateLike) {
    this.storage = state.storage;
    this.counter = new SpendCounter({
      get: (key) => this.storage.get<SpentTotals>(key),
      getClients: (keys) => this.storage.get<number>(keys),
      putBatch: (entries) => this.storage.put(entries),
      scheduleCleanup: () => this.storage.setAlarm(Date.now() + CLEANUP_ALARM_DELAY_MS),
    });
  }

  /** 日が変わった後に予約される alarm。前の日の利用者キーを 128 件ずつ消し、残りがあればもう一度予約する */
  async alarm(): Promise<void> {
    const keepPrefix = clientKey(utcDay(Date.now()), '');
    const listed = await this.storage.list<number>({ prefix: 'client:', limit: CLEANUP_BATCH + 1 });
    const old = [...listed.keys()].filter((key) => !key.startsWith(keepPrefix));
    const batch = old.slice(0, CLEANUP_BATCH);
    if (batch.length > 0) await this.storage.delete(batch);
    if (old.length > CLEANUP_BATCH) {
      await this.storage.setAlarm(Date.now() + CLEANUP_ALARM_DELAY_MS);
    }
  }

  /**
   * POST /consume { bucket, limits, costMicros, clients? } → SpendDecision
   * POST /settle { deltaMicros, period, clients? } → SpentTotals
   * clients は利用者ごとの1日の上限（consume は { key, dayMicros } の一覧、settle はキーの一覧。IP・/24・
   * クラウドの事業者・確認済みのセッション）。有料の呼び出しは、そのどれも超えないときだけ使う
   */
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });
    const path = new URL(request.url).pathname;
    let body: Record<string, unknown>;
    try {
      body = ((await request.json()) ?? {}) as Record<string, unknown>;
    } catch {
      return new Response('bad request', { status: 400 });
    }
    let run: (() => Promise<unknown>) | undefined;
    if (path === '/consume') {
      const { bucket, limits, costMicros, clients } = body;
      if (
        isSpendBucket(bucket) &&
        isSpendLimits(limits) &&
        Number.isSafeInteger(costMicros) &&
        (costMicros as number) >= 0 &&
        (clients === undefined || isClientLimits(clients))
      ) {
        run = () => this.counter.consume(bucket, limits, costMicros as number, Date.now(), clients);
      }
    } else if (path === '/settle') {
      const { deltaMicros, period, clients } = body;
      if (Number.isSafeInteger(deltaMicros) && isSpendPeriod(period) && (clients === undefined || isClientKeys(clients))) {
        run = () => this.counter.settle(deltaMicros as number, period, Date.now(), clients);
      }
    }
    if (!run) return new Response('bad request', { status: 400 });
    try {
      return Response.json(await run());
    } catch (err) {
      // 呼び出し側は 500 を「断る」として扱う。原因はここでしか見えないのでログに出す
      console.error('SpendCapObject storage failure:', err);
      return new Response('storage error', { status: 500 });
    }
  }
}
