/**
 * ブラウザ（localStorage）に保存する値を、useSyncExternalStore で読める形にする。
 * 「使えるコスメ」（src/lib/usable-products.ts）と、利用規約への同意（src/lib/consent.ts）、
 * 画像で保存するおすすめの設定（src/lib/client/export-reminder.ts）で使う。
 *
 * - 最初に読むときだけ保存先を読み、その後は同じ値（同じ参照）を返す。変えたときだけ新しい値にする
 * - 保存できない環境（プライベートウィンドウ、サイトデータのブロック、容量不足）では、このページを開いている間だけ
 *   メモリの値で動く。保存に失敗している間は、ほかのタブの変更で上書きしない（メモリにしか無い値を消さない）
 * - ほかのタブで変えた・サイトデータを消した（storage イベントの key が null）ときは、保存された値を読み直す
 * - legacyKey：以前の保存先。新しい保存先に何も無く、以前の保存先に値があれば、最初に読むときにそれを読んで新しい保存先へ
 *   移し、以前の保存先を消す
 * - canPersist：保存してよいか（利用規約・Cookie の使用に同意したか）。だめな間はメモリの値で動き、何も書き込まない。
 *   同意したときに flushPendingWrites で、待っていた値をまとめて保存する（プライバシーポリシー第8条）。
 *   ただし前に同意して保存した値がある（規約の版が変わり、もう一度の同意を待っている）ときは、今まで通り保存する
 *   （削除・クリアが、読み込み直すと元に戻らないように。新しく書き込み始めるのではない）。
 *   ほかのタブで同意したときは、待っていた値より保存された値を使う（次の変更で、ほかのタブの保存を上書きしない）
 */

export interface BrowserStoreOptions<T> {
  key: string;
  /** 保存された文字列を値にする。保存されていない・読めないときは null が渡る */
  parse: (raw: string | null) => T;
  serialize: (value: T) => string;
  /** ほかのタブの変更を、このタブの値に合わせる（省略時は保存された値をそのまま使う） */
  merge?: (stored: T, current: T | null) => T;
  /** 以前の保存先（最初に読むときに移して消す。parse で読める形であること） */
  legacyKey?: string;
  /** 保存してよいか（省略時はいつでも）。false の間に変えた値は、flushPendingWrites まで保存しない */
  canPersist?: () => boolean;
}

export interface BrowserStore<T> {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => T;
  set: (value: T) => void;
  /** テスト用：保存先を読み直す状態に戻す */
  resetForTests: () => void;
}

/** 保存してよくなるのを待っている値の書き込み（保存先ごとに1つ）。flushPendingWrites で書き込む */
const pendingWrites = new Set<() => void>();

/** 保存を待っていた値を書き込む（利用規約・Cookie の使用に同意したとき。src/lib/consent.ts） */
export function flushPendingWrites(): void {
  for (const write of [...pendingWrites]) write();
}

export function createBrowserStore<T>({ key, parse, serialize, merge, legacyKey, canPersist }: BrowserStoreOptions<T>): BrowserStore<T> {
  let memory: T | null = null;
  /** 保存に失敗した（メモリにしか無い値がある）。ほかのタブの値で上書きしない */
  let persistFailed = false;
  const listeners = new Set<() => void>();

  const allowed = () => !canPersist || canPersist();

  /** 保存先にもう値がある（前に同意して保存した）。読めないときは無いものとする */
  function alreadyStored(): boolean {
    try {
      return window.localStorage.getItem(key) !== null;
    } catch {
      return false;
    }
  }

  function write(value: T): void {
    try {
      window.localStorage.setItem(key, serialize(value));
      persistFailed = false;
    } catch {
      // 保存できない環境では、このページを開いている間だけ使う
      persistFailed = true;
    }
  }

  /** 待っていた値（メモリの値）を書き込む */
  function writePending(): void {
    pendingWrites.delete(writePending);
    if (memory !== null) write(memory);
  }

  function readStorage(): T {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null && legacyKey) {
        const legacy = window.localStorage.getItem(legacyKey);
        if (legacy !== null) return migrate(legacy, legacyKey);
      }
      return parse(raw);
    } catch {
      return parse(null);
    }
  }

  /** 以前の保存先の値を新しい保存先へ移す。移せなければ以前の保存先を残す（次に開いたときにまた移す） */
  function migrate(legacy: string, from: string): T {
    const value = parse(legacy);
    // 保存してよくなるまでは移さない（以前の保存先は残し、同意したときに新しい保存先へ書き込む）
    if (!allowed()) {
      pendingWrites.add(writePending);
      return value;
    }
    try {
      window.localStorage.setItem(key, serialize(value));
      window.localStorage.removeItem(from);
    } catch {
      // 保存できない環境では、このページを開いている間だけ使う
    }
    return value;
  }

  function notify(): void {
    for (const listener of listeners) listener();
  }

  function onStorage(event: StorageEvent): void {
    // ほかのタブで同意した後は、待っていた値より保存された値を使う（同意したタブの保存を、このタブの値で上書きしない）
    if (pendingWrites.has(writePending) && allowed()) pendingWrites.delete(writePending);
    // メモリにしか無い値（保存に失敗した・保存を待っている）は、ほかのタブの値で上書きしない
    if ((event.key !== key && event.key !== null) || persistFailed || pendingWrites.has(writePending)) return;
    const stored = readStorage();
    memory = merge ? merge(stored, memory) : stored;
    notify();
  }

  return {
    subscribe(listener) {
      if (listeners.size === 0) window.addEventListener('storage', onStorage);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) window.removeEventListener('storage', onStorage);
      };
    },
    getSnapshot() {
      if (memory === null) memory = readStorage();
      return memory;
    },
    set(value) {
      memory = value;
      if (allowed() || alreadyStored()) {
        pendingWrites.delete(writePending);
        write(value);
      } else {
        pendingWrites.add(writePending);
      }
      notify();
    },
    resetForTests() {
      memory = null;
      persistFailed = false;
      pendingWrites.delete(writePending);
    },
  };
}
